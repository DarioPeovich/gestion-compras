import assert from 'node:assert/strict'
import test from 'node:test'

import { construirPerfilInterpretacionFacturaDesdeRevisionConfirmada } from '../src/domain/interpretacionFactura/aprendizaje.js'
import { ESTADOS_COMPATIBILIDAD, evaluarCompatibilidadPerfil } from '../src/domain/interpretacionFactura/compatibilidad.js'
import { hashCanonicoPerfil, validarYNormalizarPerfil } from '../src/domain/interpretacionFactura/perfil.js'
import { ESTADOS_RESOLUCION, crearResolvedorInterpretacionFactura } from '../src/domain/interpretacionFactura/resolvedor.js'
import { crearFuenteInterpretacionDocumentoConfirmado } from '../src/services/fuenteInterpretacionDocumentoConfirmadoService.js'
import { resolverInterpretacionPerfilRevision } from '../src/services/interpretacionPerfilRevisionService.js'
import {
  crearAprendizajePerfilInterpretacionFactura,
  crearFuentePerfilInterpretacionFacturaLocal,
} from '../src/services/perfilInterpretacionFacturaLocalService.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import {
  CUIT_COMBUSTIBLE,
  ENCABEZADOS_COMBUSTIBLE,
  PROVEEDOR_COMBUSTIBLE,
  REGLAS_COMBUSTIBLE,
  primeraFacturaConfirmada,
  segundaFacturaCombustible,
} from './helpers/facturaCombustibleColumnasFixtures.mjs'
import { crearPerfil } from './helpers/interpretacionFacturaFixtures.mjs'
import { crearRepoMappingTributario, crearRepoPerfiles } from './helpers/repositoriosPerfilEnMemoria.mjs'

// Aprendizaje entre facturas con el pie confirmado por v2 (caso real: factura de combustible). El pie
// v2 no puede convertirse en aprendizaje tributario v1, pero eso no debe descartar las secciones
// seguras confirmadas por el operador (columnas, cantidad, reglas y asociación), que se reutilizan en
// la siguiente factura compatible del mismo proveedor por el camino productivo de GET /revision.

const FECHA = new Date('2026-10-19T10:00:00.000Z')
const USUARIO = '22222222-2222-4222-8222-222222222222'

// Aprende como lo hace la confirmación por pie v2 (con la transacción de la empresa en memoria).
const aprenderConPieV2 = async ({ datos = primeraFacturaConfirmada(), perfiles = [], mappings = [] } = {}) => {
  const tx = { compras_perfil_interpretacion_factura: crearRepoPerfiles(perfiles), compras_tributos_mapeo_proveedor: crearRepoMappingTributario(mappings) }
  const eventos = []
  const resultado = await crearAprendizajePerfilInterpretacionFactura({ registrar: (evento) => eventos.push(evento) }).aprender({
    tx, datos, jsonSchemaVersion: 'compras_documento_v2', reglasEconomicas: structuredClone(REGLAS_COMBUSTIBLE),
    proveedorId: PROVEEDOR_COMBUSTIBLE, cuitProveedor: CUIT_COMBUSTIBLE, documentoId: 'doc-1', usuarioId: USUARIO, fecha: FECHA,
    omitirAprendizajeTributarioPieV1: true,
  })
  return { resultado, tx, eventos }
}
// Resolución productiva (fuentes reales sobre la base de la empresa en memoria).
const resolverSegunda = async (datos, perfiles) => resolverInterpretacionPerfilRevision({
  db: { compras_perfil_interpretacion_factura: crearRepoPerfiles(perfiles), compras_tributos_mapeo_proveedor: crearRepoMappingTributario() },
  datos,
  proveedorId: PROVEEDOR_COMBUSTIBLE,
  leerReglasProveedor: async () => structuredClone(REGLAS_COMBUSTIBLE),
})
const columnaPorEncabezado = (interpretacion, encabezado) => interpretacion.columnas.find((columna) => columna.encabezado === encabezado)

test('1. primera confirmación por pie v2 sin perfil activo: aprende columnas, cantidad y reglas; ningún mapping tributario', async () => {
  const { resultado, tx, eventos } = await aprenderConPieV2()
  assert.equal(resultado.estado, 'CREADO', JSON.stringify(eventos))
  assert.deepEqual(resultado.mappingsTributarios, [])
  assert.deepEqual(tx.compras_tributos_mapeo_proveedor.llamadas, [], 'el pie v2 no crea mappings tributarios v1')
  const [fila] = tx.compras_perfil_interpretacion_factura.filas
  const perfil = fila.perfil_json
  // El pie no se aprendió: la sección queda explícitamente ausente (null), nunca vacía ni inventada.
  assert.equal(perfil.pie, null)
  assert.deepEqual(perfil.cantidad, { semantica: 'UNIDADES', columnaUnidadesPorPresentacion: null })
  assert.deepEqual(perfil.columnas.find(({ encabezado }) => encabezado === 'ITC'), { encabezado: 'ITC', requerida: false, semantica: 'TRIBUTO_LINEA' })
  assert.deepEqual(perfil.columnas.find(({ encabezado }) => encabezado === 'IDC'), { encabezado: 'IDC', requerida: false, semantica: 'TRIBUTO_LINEA' })
  assert.deepEqual(perfil.reglas.ICL, { version: 1, tipo: 'COLUMNA', encabezado: 'ITC', magnitud: 'TOTAL_LINEA' })
  assert.deepEqual(perfil.reglas.IDC, { version: 1, tipo: 'COLUMNA', encabezado: 'IDC', magnitud: 'TOTAL_LINEA' })
  assert.equal(fila.hash_canonico, hashCanonicoPerfil(validarYNormalizarPerfil(perfil)))
  // Nada de la factura concreta: importes, cantidades, números de línea ni posiciones.
  const serializado = JSON.stringify(perfil)
  for (const prohibido of ['900000', '120000', '8000.00', '200592', 'numeroLinea', 'ordenColumna', 'tributoSesId']) {
    assert.equal(serializado.includes(prohibido), false, prohibido)
  }
})

test('2. segunda factura del mismo proveedor (otro número, importes, renglones y pie): ITC → ICL e IDC → IDC por TOTAL_LINEA', async () => {
  const { tx } = await aprenderConPieV2()
  const interpretacion = await resolverSegunda(segundaFacturaCombustible(), tx.compras_perfil_interpretacion_factura.filas)
  assert.deepEqual([interpretacion.estado, interpretacion.origen], ['PERFIL_COMPATIBLE', 'LOCAL'])
  assert.deepEqual(columnaPorEncabezado(interpretacion, 'ITC'), {
    ordenColumna: 7, encabezado: 'ITC', semantica: 'TRIBUTO_LINEA', tributo: { destino: 'ICL', magnitud: 'TOTAL_LINEA' },
  })
  assert.deepEqual(columnaPorEncabezado(interpretacion, 'IDC'), {
    ordenColumna: 8, encabezado: 'IDC', semantica: 'TRIBUTO_LINEA', tributo: { destino: 'IDC', magnitud: 'TOTAL_LINEA' },
  })
  assert.equal(interpretacion.columnas.length, ENCABEZADOS_COMBUSTIBLE.length)
  assert.deepEqual(interpretacion.cantidad, { semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null })
  // El pie sigue su flujo v2: nunca se aplica desde el perfil.
  assert.deepEqual(interpretacion.seccionesNoAplicadas, ['PIE'])
  assert.deepEqual(Object.keys(interpretacion.perfil).sort(), ['perfilId', 'revision'])
})

test('3. un encabezado nuevo o una columna operacional faltante impiden aplicar el perfil', async () => {
  const { tx } = await aprenderConPieV2()
  const filas = tx.compras_perfil_interpretacion_factura.filas
  const nueva = await resolverSegunda(segundaFacturaCombustible({ encabezados: [...ENCABEZADOS_COMBUSTIBLE, 'RECARGO'] }), filas)
  assert.deepEqual([nueva.estado, nueva.columnas], ['SIN_PERFIL_COMPATIBLE', []])
  assert.deepEqual(nueva.descartados, [{ origen: 'LOCAL', estado: 'AMBIGUO', motivos: ['COLUMNA_NO_DECLARADA'] }])
  // Falta ITC, que la regla de ICL usa: incompatible (no se aplica ninguna parte del perfil).
  const faltante = await resolverSegunda(segundaFacturaCombustible({ encabezados: ENCABEZADOS_COMBUSTIBLE.filter((e) => e !== 'ITC') }), filas)
  assert.deepEqual([faltante.estado, faltante.columnas], ['SIN_PERFIL_COMPATIBLE', []])
  assert.equal(faltante.descartados[0].estado, 'INCOMPATIBLE')
  assert.ok(faltante.descartados[0].motivos.includes('COLUMNA_REQUERIDA_AUSENTE'))
})

test('4. un encabezado repetido queda ambiguo (nunca se resuelve por posición)', async () => {
  const { tx } = await aprenderConPieV2()
  const repetido = segundaFacturaCombustible({ encabezados: ENCABEZADOS_COMBUSTIBLE.map((e) => (e === 'IDC' ? 'ITC' : e)) })
  const interpretacion = await resolverSegunda(repetido, tx.compras_perfil_interpretacion_factura.filas)
  assert.deepEqual([interpretacion.estado, interpretacion.columnas], ['SIN_PERFIL_COMPATIBLE', []])
  assert.notEqual(interpretacion.descartados[0].estado, 'COMPATIBLE')
  assert.ok(interpretacion.descartados[0].motivos.includes('COLUMNA_AMBIGUA'))
})

test('5. otro CUIT no reutiliza el perfil, aunque coincidan proveedor local y encabezados', async () => {
  const { tx } = await aprenderConPieV2()
  const otro = segundaFacturaCombustible({ cuit: '30222222229' })
  const interpretacion = await resolverSegunda(otro, tx.compras_perfil_interpretacion_factura.filas)
  assert.deepEqual([interpretacion.estado, interpretacion.columnas, interpretacion.descartados], ['SIN_PERFIL_COMPATIBLE', [], []])
})

test('perfil corrupto, inactivo o con hash distinto: nunca se aplica', async () => {
  const { tx } = await aprenderConPieV2()
  const [fila] = tx.compras_perfil_interpretacion_factura.filas
  const variantes = [
    { ...structuredClone(fila), activo: false },
    { ...structuredClone(fila), hash_canonico: 'f'.repeat(64) },
    { ...structuredClone(fila), perfil_json: { ...structuredClone(fila.perfil_json), columnas: 'x' } },
  ]
  for (const variante of variantes) {
    const interpretacion = await resolverSegunda(segundaFacturaCombustible(), [variante])
    assert.deepEqual([interpretacion.estado, interpretacion.columnas], ['SIN_PERFIL_COMPATIBLE', []])
  }
})

test('6. el pie v2 no crea ni modifica mappings tributarios v1, aunque ya existan', async () => {
  const existente = {
    id: 1n, proveedor_id: PROVEEDOR_COMBUSTIBLE, concepto_normalizado: 'PERCEPCION_IIBB', tributo_logico: 'PERCEPCION_IIBB',
    tributos_subtabla_id: 31, tributos_roles_id: 7, activo: true, concepto_original_ultimo: 'Percepción IIBB',
  }
  const { tx, resultado } = await aprenderConPieV2({ mappings: [existente] })
  assert.deepEqual(resultado.mappingsTributarios, [])
  assert.deepEqual(tx.compras_tributos_mapeo_proveedor.llamadas, [])
  assert.deepEqual(tx.compras_tributos_mapeo_proveedor.filas, [existente])
})

test('8. una interpretación confirmada del mismo documento tiene precedencia sobre el perfil', async () => {
  const { tx } = await aprenderConPieV2()
  const confirmada = primeraFacturaConfirmada()
  const interpretacion = await resolverSegunda(confirmada, tx.compras_perfil_interpretacion_factura.filas)
  assert.deepEqual([interpretacion.estado, interpretacion.origen, interpretacion.columnas], ['DOCUMENTO_CONFIRMADO', 'DOCUMENTO', []])
})

test('una segunda confirmación v2 conserva la sección de pie ausente y re-aprende el resto', async () => {
  const { tx } = await aprenderConPieV2()
  const { resultado, tx: segunda } = await aprenderConPieV2({ perfiles: tx.compras_perfil_interpretacion_factura.filas })
  assert.equal(resultado.estado, 'SIN_CAMBIOS')
  assert.equal(segunda.compras_perfil_interpretacion_factura.filas[0].perfil_json.pie, null)
})

test('dominio: el aprendizaje sin pie exige reproducir la estructura del documento; la sección de pie no aprendida no lo bloquea', async () => {
  const datos = primeraFacturaConfirmada()
  const construccion = await construirPerfilInterpretacionFacturaDesdeRevisionConfirmada({
    datos, reglasEconomicas: structuredClone(REGLAS_COMBUSTIBLE), cuitProveedor: CUIT_COMBUSTIBLE, omitirAprendizajeTributarioPieV1: true,
  })
  assert.equal(construccion.estado, 'APRENDIBLE', JSON.stringify(construccion.motivos))
  const compatibilidad = evaluarCompatibilidadPerfil(construccion.perfil, datos)
  assert.equal(compatibilidad.estado, ESTADOS_COMPATIBILIDAD.COMPATIBLE)
  assert.deepEqual(compatibilidad.secciones, {
    estructura: { estado: 'COMPATIBLE', motivos: [] },
    pie: { estado: 'NO_APRENDIDO', motivos: [] },
  })
  // Una columna sin decisión confirmada sigue impidiendo aprender (no se completa desde OCR).
  const parcial = structuredClone(datos)
  parcial.interpretacionColumnasDetalleConfirmada.columnas = parcial.interpretacionColumnasDetalleConfirmada.columnas.slice(1)
  const sinDecision = await construirPerfilInterpretacionFacturaDesdeRevisionConfirmada({
    datos: parcial, reglasEconomicas: structuredClone(REGLAS_COMBUSTIBLE), cuitProveedor: CUIT_COMBUSTIBLE, omitirAprendizajeTributarioPieV1: true,
  })
  assert.equal(sinDecision.estado, 'NO_APRENDIBLE')
})

test('perfil con pie aprendido (v1): un pie incompatible sigue descartándolo salvo que el pie se resuelva aparte', async () => {
  const perfil = crearPerfil()
  const { crearDocumento } = await import('./helpers/interpretacionFacturaFixtures.mjs')
  const datos = crearDocumento({ pie: [['Subtotal neto', '98765.43'], ['Percepción IIBB', '1234.56'], ['Total', '99999.99'], ['Recargo financiero', '30.00']] })
  const compatibilidad = evaluarCompatibilidadPerfil(perfil, datos)
  assert.equal(compatibilidad.estado, ESTADOS_COMPATIBILIDAD.AMBIGUO)
  assert.deepEqual(compatibilidad.secciones.estructura, { estado: 'COMPATIBLE', motivos: [] })
  assert.equal(compatibilidad.secciones.pie.estado, 'AMBIGUO')
  const fuenteLocal = { obtener: async () => ({ perfil, metadata: null }) }
  const resolvedor = crearResolvedorInterpretacionFactura({ fuenteDocumento: { obtener: async () => null }, fuenteLocal })
  assert.equal((await resolvedor.resolver({ datos })).estado, ESTADOS_RESOLUCION.SIN_PERFIL_COMPATIBLE)
  const independiente = await resolvedor.resolver({ datos, pieIndependiente: true })
  assert.equal(independiente.estado, ESTADOS_RESOLUCION.PERFIL_COMPATIBLE)
  assert.deepEqual([independiente.propuesta.resolucionesPie, independiente.propuesta.pieObservado], [[], []])
  assert.ok(independiente.propuesta.pendientes.includes('PIE'))
  assert.deepEqual(independiente.seccionesNoAplicadas, ['PIE'])
})

// Segunda factura como la persiste la extracción (documento v2 válido, proveedor todavía sin resolver:
// GET /revision lo identifica por CUIT exacto) con los encabezados del caso real.
const segundaFacturaPersistida = async () => {
  const { documentoV2Base } = await import('./helpers/pieV2Persistido.mjs')
  const datos = await documentoV2Base()
  datos.proveedorExtraido = { ...datos.proveedorExtraido, cuit: CUIT_COMBUSTIBLE }
  datos.estructuraColumnasDetalle = ENCABEZADOS_COMBUSTIBLE.map((encabezadoObservado, indice) => ({ ordenColumna: indice + 1, encabezadoObservado, semantica: null }))
  for (const linea of datos.lineas) {
    linea.extraido.valoresColumnasDetalleObservados = ENCABEZADOS_COMBUSTIBLE.map((_, indice) => ({ ordenColumna: indice + 1, valorObservado: '1', valorDecimal: '1' }))
  }
  assert.equal(datos.proveedorResuelto.proveedorId, null)
  return datos
}

test('7. GET /revision transporta la interpretación aprendida sin invocar a la IA', async () => {
  const { tx } = await aprenderConPieV2()
  const datos = await segundaFacturaPersistida()
  const prohibida = () => { throw new Error('no debe invocarse la IA') }
  const db = {
    compras_documentos: {
      findUnique: async () => ({
        id: '77777777-7777-4777-8777-777777777777', estado: 'PENDIENTE', pdf_nombre_original: 'factura.pdf', pdf_page_count: 1,
        datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: FECHA,
      }),
    },
    compras_comprobantes_tipo: { findMany: async () => [{ id: 1, descripcion: 'Factura A', descrip_abrev: 'FacCmp_A', letra: 'A', cbte_fiscal: true }] },
    compras_proveedores: {
      findFirst: async () => ({ id: PROVEEDOR_COMBUSTIBLE, razon_social: 'Proveedor de combustibles', cuit: CUIT_COMBUSTIBLE, activo: true }),
      findMany: async () => [],
    },
    compras_articulos_mapeo_codigo_proveedor: { findFirst: async () => null, findMany: async () => [] },
    compras_articulos_mapeo_descripcion_proveedor: { findFirst: async () => null, findMany: async () => [] },
    compras_articulos_cache: { findUnique: async () => null, findMany: async () => [] },
    compras_interpretacion_economica_proveedor: { findMany: async () => [] },
    compras_perfil_interpretacion_factura: crearRepoPerfiles(tx.compras_perfil_interpretacion_factura.filas),
    compras_tributos_mapeo_proveedor: crearRepoMappingTributario(),
    // Identificación del proveedor por CUIT exacto (única consulta cruda de la revisión).
    $queryRaw: async (consulta) => ((consulta?.strings ?? []).join('').includes('FROM compras_proveedores') ? [{ id: PROVEEDOR_COMBUSTIBLE }] : []),
  }
  const revision = await crearRevisionDocumentoComprasService({
    preseleccionar: async () => [], cargarTiposIva: async () => [], empresaHabilitadaIA: () => false,
    interpretacionContextual: { consultar: prohibida, interpretar: prohibida },
    interpretacionIntegral: { consultar: prohibida, interpretar: prohibida },
    interpretacionEtapas: { consultar: prohibida, interpretar: prohibida },
  }).obtenerRevision({ db, id: '77777777-7777-4777-8777-777777777777' })
  const { interpretacionPerfil } = revision
  assert.deepEqual([interpretacionPerfil.estado, interpretacionPerfil.origen], ['PERFIL_COMPATIBLE', 'LOCAL'])
  assert.deepEqual(columnaPorEncabezado(interpretacionPerfil, 'ITC').tributo, { destino: 'ICL', magnitud: 'TOTAL_LINEA' })
  assert.deepEqual(columnaPorEncabezado(interpretacionPerfil, 'IDC').tributo, { destino: 'IDC', magnitud: 'TOTAL_LINEA' })
  // La respuesta no expone el perfil portable ni la propuesta interna.
  assert.equal(JSON.stringify(interpretacionPerfil).includes('reglas'), false)
  assert.equal(Object.hasOwn(interpretacionPerfil, 'propuesta'), false)
})

test('GET /revision sin la tabla de perfiles (o con un error de lectura) informa NO_DISPONIBLE y no aplica nada', async () => {
  const sinTabla = await resolverInterpretacionPerfilRevision({
    db: {}, datos: segundaFacturaCombustible(), proveedorId: PROVEEDOR_COMBUSTIBLE, leerReglasProveedor: async () => ({}),
  })
  assert.deepEqual([sinTabla.estado, sinTabla.columnas], ['NO_DISPONIBLE', []])
  const conError = await resolverInterpretacionPerfilRevision({
    db: { compras_perfil_interpretacion_factura: { findUnique: async () => { throw new Error('base caída') } } },
    datos: segundaFacturaCombustible(), proveedorId: PROVEEDOR_COMBUSTIBLE, leerReglasProveedor: async () => ({}),
    registrar: () => {},
  })
  assert.deepEqual([conError.estado, conError.columnas], ['NO_DISPONIBLE', []])
})

test('la fuente local por sí sola sigue exigiendo proveedor local, CUIT y hash', async () => {
  const { tx } = await aprenderConPieV2()
  const fuente = crearFuentePerfilInterpretacionFacturaLocal({ db: { compras_perfil_interpretacion_factura: crearRepoPerfiles(tx.compras_perfil_interpretacion_factura.filas) } })
  const contexto = { cuit: CUIT_COMBUSTIBLE, categoria: 'FACTURA', version: 1 }
  assert.ok(await fuente.obtener({ ...contexto, local: { proveedorId: PROVEEDOR_COMBUSTIBLE } }))
  assert.equal(await fuente.obtener({ ...contexto, local: { proveedorId: 999 } }), null)
  assert.equal(await fuente.obtener({ ...contexto, cuit: '30222222229', local: { proveedorId: PROVEEDOR_COMBUSTIBLE } }), null)
  // La fuente del documento confirmado no se ve afectada.
  assert.equal(await crearFuenteInterpretacionDocumentoConfirmado({ leerReglasProveedor: async () => ({}) }).obtener({ datos: segundaFacturaCombustible() }), null)
})
