import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'

import {
  construirPerfilInterpretacionFacturaDesdeRevisionConfirmada,
  tributosConfirmadosPortables,
} from '../src/domain/interpretacionFactura/aprendizaje.js'
const tributosClave = async (datos) => tributosConfirmadosPortables(datos).tributos[0]?.tributoLogico ?? null
import { CLAVES_PROHIBIDAS_PERFIL, hashCanonicoPerfil } from '../src/domain/interpretacionFactura/perfil.js'
import { ESTADOS_RESOLUCION, crearResolvedorInterpretacionFactura } from '../src/domain/interpretacionFactura/resolvedor.js'
import {
  crearAprendizajePerfilInterpretacionFactura,
  crearFuentePerfilInterpretacionFacturaLocal,
  crearResolutorTributoLogicoLocal,
  guardarPerfilInterpretacionFacturaLocal,
} from '../src/services/perfilInterpretacionFacturaLocalService.js'
import { crearGrupoDescuentos } from '../src/utils/descuentosComercialesAbsorbidos.js'
import {
  CUIT_A,
  PIE_OBSERVADO_BASE,
  articulo,
  concepto,
  confirmarColumnas,
  confirmarDocumento,
  conSemanticaPie,
  crearDocumento,
} from './helpers/interpretacionFacturaFixtures.mjs'
import { crearEmpresa } from './helpers/repositoriosPerfilEnMemoria.mjs'

const COL = (encabezado, magnitudValor = 'UNITARIO_DOCUMENTAL') => ({ tipo: 'COLUMNA', encabezado, magnitudValor })
const OP = (valor) => ({ tipo: 'OPERADOR', valor })
// Reglas efectivas con encabezados REALES (tal como llegan desde la composición de capas vigente).
const REGLAS_EFECTIVAS = {
  PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('Precio  Unit'), OP('-'), COL('Imp Int')] },
  IMP_INTERNO: { version: 1, tipo: 'COLUMNA', encabezado: 'Imp Int', magnitud: 'UNITARIO_DOCUMENTAL' },
}
const TRIBUTO_LOGICO_IIBB = 'E_PERCEPCION_IIBB'
const documentoAprendible = ({ documento = {}, confirmacion = {} } = {}) => confirmarDocumento(
  confirmarColumnas(crearDocumento(documento)),
  confirmacion,
)
const construir = (datos, reglasEconomicas = REGLAS_EFECTIVAS, extra = {}) => (
  construirPerfilInterpretacionFacturaDesdeRevisionConfirmada({
    datos, reglasEconomicas, ...extra,
  })
)
const codigos = (resultado) => resultado.motivos.map((item) => item.codigo)

const aprendizaje = (opciones = {}) => crearAprendizajePerfilInterpretacionFactura({
  registrar: () => {}, ...opciones,
})
const aprender = (servicio, tx, datos, extra = {}) => servicio.aprender({
  tx, datos, jsonSchemaVersion: 'compras_documento_v2', reglasEconomicas: REGLAS_EFECTIVAS,
  proveedorId: 501, cuitProveedor: CUIT_A, documentoId: '33333333-3333-4333-8333-333333333333',
  usuarioId: '22222222-2222-4222-8222-222222222222', fecha: new Date('2026-10-10T10:00:00Z'), ...extra,
})

// ═════════════ Constructor portable ═════════════
test('construye un perfil portable sin IDs, números de línea, posiciones ni valores', async () => {
  const datos = documentoAprendible()
  const original = structuredClone(datos)
  const resultado = await construir(datos)
  assert.equal(resultado.estado, 'APRENDIBLE')
  const { perfil } = resultado
  assert.deepEqual(Object.keys(perfil).sort(), ['asociacionRenglones', 'cantidad', 'categoria', 'columnas', 'pie', 'proveedor', 'reglas', 'version'])
  assert.deepEqual(perfil.proveedor, { cuit: CUIT_A })
  const serializado = JSON.stringify(perfil)
  for (const clave of CLAVES_PROHIBIDAS_PERFIL) assert.equal(serializado.includes(`"${clave}"`), false, clave)
  for (const valor of ['98765.43', '1234.56', '99999.99', '600.00', '6.000000', '100.000000', '"501"', 'SES10', 'Proveedor Generico', 'origen', 'huella']) {
    assert.equal(serializado.includes(valor), false, valor)
  }
  assert.deepEqual(perfil.columnas.map((c) => c.encabezado), [...perfil.columnas.map((c) => c.encabezado)].sort())
  assert.deepEqual(perfil.reglas.PRECIO_COSTO.tokens, [COL('PRECIO UNIT'), OP('-'), COL('IMP INT')])
  assert.deepEqual(perfil.reglas.IMP_INTERNO, { version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'UNITARIO_DOCUMENTAL' })
  assert.deepEqual(perfil.cantidad, { semantica: 'UNIDADES', columnaUnidadesPorPresentacion: null })
  assert.deepEqual(perfil.asociacionRenglones, { estrategia: 'NINGUNA' })
  assert.deepEqual(datos, original, 'no muta el documento')
})

test('las reglas conservan operadores, constantes, magnitudes y destinos: total de línea y descuento porcentual', async () => {
  const totalLinea = await construir(documentoAprendible(), { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('Importe', 'TOTAL_LINEA')] } })
  assert.deepEqual(totalLinea.perfil.reglas, { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('IMPORTE', 'TOTAL_LINEA')] } })
  const porcentual = await construir(documentoAprendible(), {
    PRECIO_COSTO: {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [COL('Precio  Unit'), OP('-'), COL('Precio  Unit'), OP('*'), { tipo: 'COLUMNA_ESCALAR', encabezado: 'Desc %' }, OP('/'), { tipo: 'CONSTANTE', valor: '100' }],
    },
    ICL: { version: 1, tipo: 'COLUMNA', encabezado: 'ICL', magnitud: 'TOTAL_LINEA' },
    IDC: { version: 1, tipo: 'COLUMNA', encabezado: 'IDC', magnitud: 'UNITARIO_SES' },
  })
  assert.deepEqual(porcentual.perfil.reglas.PRECIO_COSTO.tokens.map((t) => t.encabezado ?? t.valor), ['PRECIO UNIT', '-', 'PRECIO UNIT', '*', 'DESC %', '/', '100'])
  assert.equal(porcentual.perfil.reglas.ICL.magnitud, 'TOTAL_LINEA')
  assert.equal(porcentual.perfil.reglas.IDC.magnitud, 'UNITARIO_SES')
  const sinPrecio = await construir(documentoAprendible(), { IMP_INTERNO: REGLAS_EFECTIVAS.IMP_INTERNO })
  assert.deepEqual(codigos(sinPrecio), ['SIN_REGLA_PRECIO_COSTO'])
})

test('la regla efectiva aprendida es la que se recibe, sea del proveedor, del documento o compuesta', async () => {
  // El constructor no distingue la capa: aprende la composición vigente que le entrega la confirmación.
  const proveedor = await construir(documentoAprendible(), { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('Precio  Unit')] } })
  const documento = await construir(documentoAprendible({ confirmacion: { reglasDocumentales: { PRECIO_COSTO: REGLAS_EFECTIVAS.PRECIO_COSTO } } }))
  assert.deepEqual(proveedor.perfil.reglas.PRECIO_COSTO.tokens, [COL('PRECIO UNIT')])
  assert.deepEqual(documento.perfil.reglas.PRECIO_COSTO.tokens, [COL('PRECIO UNIT'), OP('-'), COL('IMP INT')])
})

test('descuento negativo consecutivo aprende la estrategia estructural y la columna sintética', async () => {
  const base = confirmarColumnas(crearDocumento({ renglones: [articulo('6', '600.00'), concepto('-60.00')] }))
  const datos = confirmarDocumento(base, { agrupaciones: { version: 1, grupos: [crearGrupoDescuentos(base, 1, [2], 'IA')] } })
  const resultado = await construir(datos, {
    PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('Importe', 'TOTAL_LINEA'), OP('-'), COL('Descuento comercial asociado', 'TOTAL_LINEA')] },
  })
  assert.equal(resultado.estado, 'APRENDIBLE')
  assert.deepEqual(resultado.perfil.asociacionRenglones, { estrategia: 'DESCUENTO_NEGATIVO_SIGUE_A_ARTICULO' })
  assert.equal(resultado.perfil.reglas.PRECIO_COSTO.tokens[2].encabezado, 'DESCUENTO COMERCIAL ASOCIADO')
  assert.doesNotMatch(JSON.stringify(resultado.perfil), /"IA"|huella|renglonesAbsorbidos/)
})

test('asociaciones confirmadas no generalizables aprenden DESCUENTO_NEGATIVO_ASOCIADO', async () => {
  const base = confirmarColumnas(crearDocumento({ renglones: [articulo('6', '600.00'), articulo('3', '300.00'), concepto('-5.00')] }))
  const datos = confirmarDocumento(base, { agrupaciones: { version: 1, grupos: [crearGrupoDescuentos(base, 1, [3], 'OPERADOR')] } })
  const resultado = await construir(datos)
  assert.equal(resultado.estado, 'APRENDIBLE')
  assert.equal(resultado.perfil.asociacionRenglones.estrategia, 'DESCUENTO_NEGATIVO_ASOCIADO')
})

test('cantidad UNIDADES y PRESENTACION; PACK no es portable', async () => {
  const presentacion = documentoAprendible()
  presentacion.resolucionCantidadDocumento = { version: 2, semanticaCantidad: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: 9 }
  assert.deepEqual((await construir(presentacion)).perfil.cantidad, { semantica: 'PRESENTACION', columnaUnidadesPorPresentacion: 'UXB' })
  const pack = documentoAprendible()
  pack.resolucionCantidadDocumento = { semanticaCantidad: 'PACK' }
  assert.deepEqual(codigos(await construir(pack)), ['CANTIDAD_NO_PORTABLE'])
})

test('pie estructural y tributo traducido a clave lógica; sin traducción no es aprendible', async () => {
  const { perfil } = await construir(documentoAprendible())
  assert.deepEqual(perfil.pie.conceptos, [
    { clasificacion: 'TRIBUTO', etiqueta: 'PERCEPCION IIBB', requerido: false, tributoLogico: TRIBUTO_LOGICO_IIBB },
    { clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', etiqueta: 'SUBTOTAL NETO', requerido: false },
    { clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', etiqueta: 'TOTAL', requerido: true },
  ])
  assert.doesNotMatch(JSON.stringify(perfil), /tributoSesId|tributosRolesID|"31"|:31\b/)
  // Sin evidencia estable (ni código ni etiqueta utilizable) no hay clave portable posible.
  const sinEvidencia = documentoAprendible({
    documento: { tributosGlobales: [{ codigoObservado: '---', descripcionObservada: '***', importe: '1234.56' }] },
  })
  assert.ok(codigos(await construir(sinEvidencia)).includes('TRIBUTO_SIN_CLAVE_LOGICA'))
})

test('la clave tributaria portable prefiere el código documental y nunca usa IDs ni importes', async () => {
  const conCodigo = documentoAprendible({
    documento: { tributosGlobales: [{ codigoObservado: 'iibb-07', descripcionObservada: 'Percepción IIBB', importe: '1234.56' }] },
  })
  const { perfil } = await construir(conCodigo)
  assert.equal(perfil.pie.conceptos.find((c) => c.clasificacion === 'TRIBUTO').tributoLogico, 'C_IIBB_07')
  const largo = documentoAprendible({
    documento: { tributosGlobales: [{ codigoObservado: null, descripcionObservada: 'Percepción ' + 'x'.repeat(90), importe: '1234.56' }] },
  })
  const clave = (await tributosClave(largo))
  assert.match(clave, /^E_H_[0-9A-F]{40}$/)
  assert.equal(clave, await tributosClave(largo), 'determinística')
  assert.doesNotMatch(clave, /31|1234/)
})

test('limitaciones documentales esperables devuelven NO_APRENDIBLE con motivos, sin lanzar', async () => {
  // Documento histórico sin contrato del pie observado: aunque el OCR reconozca la semántica, la
  // asociación etiqueta → concepto no está demostrada.
  const historico = confirmarDocumento(conSemanticaPie(confirmarColumnas(crearDocumento())), { pieObservado: null })
  assert.deepEqual(codigos(await construir(historico)), ['PIE_OBSERVADO_SIN_INTERPRETACION_CONFIRMADA'])
  const otroProveedor = await construir(documentoAprendible(), REGLAS_EFECTIVAS, { cuitProveedor: '30222222229' })
  assert.deepEqual(codigos(otroProveedor), ['CUIT_NO_COINCIDE_CON_PROVEEDOR'])
  const fuera = await construir(documentoAprendible({ documento: { categoria: 'NOTA_CREDITO', codigoSesResuelto: 'NCCmp_A' } }))
  assert.deepEqual(codigos(fuera), ['FUERA_DE_ALCANCE'])
})

// ═════════════ Persistencia local, idempotencia y reemplazo ═════════════
test('la misma confirmación dos veces es idempotente y un perfil distinto reemplaza el único activo', async () => {
  const { db, accesosLegacy } = crearEmpresa()
  const servicio = aprendizaje()
  const primera = await aprender(servicio, db, documentoAprendible())
  assert.equal(primera.estado, 'CREADO')
  const segunda = await aprender(servicio, db, documentoAprendible())
  assert.equal(segunda.estado, 'SIN_CAMBIOS')
  const repo = db.compras_perfil_interpretacion_factura
  assert.equal(repo.filas.length, 1)
  assert.deepEqual(repo.llamadas, ['upsert'])
  assert.equal(repo.filas[0].revision, 1)
  // El mismo conocimiento aprendido desde columnas en otro orden produce el mismo hash.
  const reordenado = documentoAprendible({ documento: { encabezados: [...crearDocumento().estructuraColumnasDetalle.map((c) => c.encabezadoObservado)].reverse() } })
  assert.equal((await aprender(servicio, db, reordenado)).estado, 'SIN_CAMBIOS')

  const distinto = await aprender(servicio, db, documentoAprendible(), {
    reglasEconomicas: { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('Precio  Unit')] } },
  })
  assert.equal(distinto.estado, 'REEMPLAZADO')
  assert.equal(repo.filas.length, 1)
  assert.equal(repo.filas[0].revision, 2)
  assert.deepEqual(repo.filas[0].perfil_json.reglas.PRECIO_COSTO.tokens, [COL('PRECIO UNIT')])
  assert.equal(repo.filas[0].hash_canonico, hashCanonicoPerfil(repo.filas[0].perfil_json))
  // Metadata local fuera del perfil portable.
  assert.equal(repo.filas[0].proveedor_id, 501)
  assert.equal(repo.filas[0].documento_origen_id, '33333333-3333-4333-8333-333333333333')
  assert.equal(Object.hasOwn(repo.filas[0].perfil_json, 'proveedorId'), false)
  // La tabla legacy de reglas no se toca.
  assert.deepEqual(accesosLegacy, [])
})

test('NO_APRENDIBLE no escribe y se reporta internamente sin datos comerciales', async () => {
  const { db } = crearEmpresa()
  const eventos = []
  const servicio = aprendizaje({ registrar: (evento) => eventos.push(evento) })
  const sinColumnas = documentoAprendible()
  delete sinColumnas.interpretacionColumnasDetalleConfirmada
  const resultado = await aprender(servicio, db, sinColumnas)
  assert.equal(resultado.estado, 'NO_APRENDIBLE')
  assert.equal(db.compras_perfil_interpretacion_factura.filas.length, 0)
  assert.deepEqual(eventos, [{
    proveedorId: 501, documentoId: '33333333-3333-4333-8333-333333333333', estado: 'NO_APRENDIBLE',
    motivos: ['COLUMNAS_SIN_INTERPRETACION_CONFIRMADA'], revision: null, mappingsTributarios: ['CREADO'],
  }])
})

test('Facturas A/B/C aprenden; NC, ND, internos, V1 y revisiones incompletas no', async () => {
  for (const letra of ['A', 'B', 'C']) {
    const { db } = crearEmpresa()
    const resultado = await aprender(aprendizaje(), db, documentoAprendible({ documento: { letra, codigoSesResuelto: `FacCmp_${letra}` } }))
    assert.equal(resultado.estado, 'CREADO', letra)
  }
  const casos = [
    [documentoAprendible({ documento: { categoria: 'NOTA_CREDITO', codigoSesResuelto: 'NCCmp_A' } }), {}, 'REVISION_NO_CONFIRMADA'],
    [documentoAprendible({ documento: { categoria: 'NOTA_DEBITO', codigoSesResuelto: 'NDCmp_A' } }), {}, 'REVISION_NO_CONFIRMADA'],
    [documentoAprendible({ documento: { codigoSesResuelto: 'NotaInterna_A' } }), {}, 'REVISION_NO_CONFIRMADA'],
    [documentoAprendible(), { jsonSchemaVersion: 'compras_documento_v1' }, 'VERSION_DOCUMENTO_NO_SOPORTADA'],
  ]
  for (const [datos, extra] of casos) {
    const { db } = crearEmpresa()
    const resultado = await aprender(aprendizaje(), db, datos, extra)
    assert.equal(resultado.estado, 'NO_APRENDIBLE')
    assert.equal(db.compras_perfil_interpretacion_factura.filas.length, 0)
  }
  const incompleta = documentoAprendible()
  incompleta.lineas[0].resolucionEconomica = { precioCosto: { estado: 'CONFIRMADA' } }
  const { db } = crearEmpresa()
  const resultado = await aprender(aprendizaje(), db, incompleta)
  assert.deepEqual(resultado.motivos.map((m) => m.codigo), ['REVISION_NO_CONFIRMADA'])
  assert.equal(db.compras_perfil_interpretacion_factura.filas.length, 0)
})

// ═════════════ Fuente local ═════════════
const resolverCon = (db, datos) => crearResolvedorInterpretacionFactura({
  fuenteDocumento: { obtener: async () => null },
  fuenteLocal: crearFuentePerfilInterpretacionFacturaLocal({ db }),
  dependenciasLocales: {
    obtenerMaestroLinea: async () => ({ packVenta: '1' }),
    resolverTributoLogico: crearResolutorTributoLogicoLocal({ db, proveedorId: 501 }),
  },
}).resolver({ datos })

test('la fuente local recupera el perfil aprendido aunque cambie la firma por una etiqueta opcional', async () => {
  const { db } = crearEmpresa()
  await aprender(aprendizaje(), db, documentoAprendible())
  const nueva = crearDocumento({ pie: [...PIE_OBSERVADO_BASE, ['Observaciones', null]], importes: [10, 20, 30] })
  const resultado = await resolverCon(db, nueva)
  assert.equal(resultado.estado, ESTADOS_RESOLUCION.PERFIL_COMPATIBLE)
  assert.equal(resultado.origen, 'LOCAL')
  assert.equal(resultado.metadata.revision, 1)
  assert.deepEqual(resultado.propuesta.reglasEconomicas.PRECIO_COSTO.tokens, [COL('Precio  Unit'), OP('-'), COL('Imp Int')])
})

test('un perfil persistido corrupto, alterado, inactivo o de otro CUIT nunca se entrega', async () => {
  const fuente = (db) => crearFuentePerfilInterpretacionFacturaLocal({ db })
  const contexto = { cuit: CUIT_A, categoria: 'FACTURA', version: 1, local: { proveedorId: 501 } }
  const alterar = async (mutar) => {
    const { db } = crearEmpresa()
    await aprender(aprendizaje(), db, documentoAprendible())
    mutar(db.compras_perfil_interpretacion_factura.filas[0])
    return fuente(db).obtener(contexto)
  }
  assert.ok(await alterar(() => {}))
  assert.equal(await alterar((fila) => { fila.perfil_json.proveedorId = 501 }), null)
  assert.equal(await alterar((fila) => { fila.perfil_json = { version: 1 } }), null)
  assert.equal(await alterar((fila) => { fila.perfil_json.columnas.find((c) => c.encabezado === 'CODIGO').semantica = 'NO_APLICA' }), null)
  assert.equal(await alterar((fila) => { fila.hash_canonico = '0'.repeat(64) }), null)
  assert.equal(await alterar((fila) => { fila.activo = false }), null)
  assert.equal(await alterar((fila) => { fila.cuit = '30222222229' }), null)
  // Sin identidad local o con otra categoría no hay búsqueda.
  const { db } = crearEmpresa()
  await aprender(aprendizaje(), db, documentoAprendible())
  assert.equal(await fuente(db).obtener({ ...contexto, local: { proveedorId: null } }), null)
  assert.equal(await fuente(db).obtener({ ...contexto, categoria: 'NOTA_CREDITO' }), null)
  assert.throws(() => crearFuentePerfilInterpretacionFacturaLocal({ db: {} }), TypeError)
})

test('la empresa A no puede leer el perfil de la empresa B', async () => {
  const empresaA = crearEmpresa()
  const empresaB = crearEmpresa()
  await aprender(aprendizaje(), empresaB.db, documentoAprendible())
  const contexto = { cuit: CUIT_A, categoria: 'FACTURA', version: 1, local: { proveedorId: 501 } }
  assert.equal(await crearFuentePerfilInterpretacionFacturaLocal({ db: empresaA.db }).obtener(contexto), null)
  assert.ok(await crearFuentePerfilInterpretacionFacturaLocal({ db: empresaB.db }).obtener(contexto))
})

test('sólo la confirmación de Review aprende: ningún otro módulo usa la persistencia de perfiles', async () => {
  const raiz = new URL('../src/', import.meta.url)
  const archivos = []
  const recorrer = async (directorio) => {
    for (const entrada of await readdir(directorio, { withFileTypes: true })) {
      const ruta = new URL(entrada.name + (entrada.isDirectory() ? '/' : ''), directorio)
      if (entrada.isDirectory()) await recorrer(ruta)
      else if (entrada.name.endsWith('.js')) archivos.push(ruta)
    }
  }
  await recorrer(raiz)
  const usuarios = []
  for (const archivo of archivos) {
    const fuente = await readFile(archivo, 'utf8')
    if (/perfilInterpretacionFacturaLocalService|compras_perfil_interpretacion_factura/.test(fuente)) {
      usuarios.push(archivo.pathname.split('/src/')[1])
    }
  }
  assert.deepEqual(usuarios.sort(), [
    'services/confirmacionRevisionDocumentoComprasService.js',
    // GET /revision LEE el perfil local (fuente del resolvedor); nunca aprende ni escribe.
    'services/interpretacionPerfilRevisionService.js',
    'services/perfilInterpretacionFacturaLocalService.js',
    // La preparación y la confirmación del pie v2 LEEN el pie aprendido (misma fuente); nunca escriben.
    'services/perfilPieV2Service.js',
  ])
  // Ni el registro (/ingresar), ni la revisión, ni el análisis contextual aprenden perfiles.
  const confirmacion = await readFile(new URL('services/confirmacionRevisionDocumentoComprasService.js', raiz), 'utf8')
  assert.equal(confirmacion.match(/aprendizajePerfil\.aprender\(/g).length, 1)
  const lectura = await readFile(new URL('services/interpretacionPerfilRevisionService.js', raiz), 'utf8')
  assert.match(lectura, /import \{ crearFuentePerfilInterpretacionFacturaLocal \} from '\.\/perfilInterpretacionFacturaLocalService\.js'/)
  assert.doesNotMatch(lectura, /guardarPerfil|guardarMappings|crearAprendizaje|\.aprender\(|\.upsert\(|\.create\(|\.update\(|\.delete|updateMany|createMany/)
})

test('guardar valida el perfil antes de escribir', async () => {
  const { db } = crearEmpresa()
  await assert.rejects(guardarPerfilInterpretacionFacturaLocal({ db, perfil: { version: 1, proveedorId: 1 }, proveedorId: 501 }))
  assert.equal(db.compras_perfil_interpretacion_factura.filas.length, 0)
})
