import assert from 'node:assert/strict'
import test from 'node:test'

import { escrituraPieV2Habilitada } from '../src/config/pieV2Config.js'
import { prepararObservacionesPieV2 } from '../src/domain/interpretacionPie/observacionesPieV2.js'
import { hashCanonicoPerfil } from '../src/domain/interpretacionFactura/perfil.js'
import { crearConfirmacionRevisionDocumentoComprasService } from '../src/services/confirmacionRevisionDocumentoComprasService.js'
import { crearGuardaConcurrenciaIA } from '../src/services/iaContextualOperacion.js'
import { crearAprendizajePerfilInterpretacionFactura } from '../src/services/perfilInterpretacionFacturaLocalService.js'
import {
  crearPreparacionInterpretacionPieV2,
  crearPreparacionRevisionPieV2,
} from '../src/services/preparacionRevisionPieV2Service.js'
import { documentoComprasListoParaRegistrar } from '../src/services/listoParaRegistrarDocumentoComprasService.js'
import { crearRepoMappingTributario, crearRepoPerfiles } from './helpers/repositoriosPerfilEnMemoria.mjs'
import { USUARIO, documentoV2Base } from './helpers/pieV2Persistido.mjs'

// Aprendizaje y reutilización del PIE v2 en el perfil compatible del proveedor. Facturas SINTÉTICAS con
// la forma de las reales (subtotal, IVA, percepción y total impresos; el mismo formato con otros
// importes en cada factura). Nada específico de un proveedor, un texto o un importe: las etiquetas son
// las del fixture genérico y los importes cambian entre facturas. La IA es siempre simulada y se cuentan
// sus llamadas.
//
// Flujo: la primera factura se confirma por R2 con decisiones del operador → el perfil aprende reglas
// portables del pie → la segunda factura (mismo proveedor y estructura, otros importes) se prepara
// aplicando el perfil sobre su propia evidencia, se verifica con P1 y avanza sin IA.

const DOCUMENTO_ID = '88888888-8888-4888-8888-888888888888'
const EMPRESA = '55555555-5555-4555-8555-555555555555'
const UPDATED_AT = new Date('2026-10-19T09:00:00.000Z')
const JSON_UPDATED_AT = new Date('2026-10-19T09:30:00.000Z')
const AHORA = new Date('2026-10-19T12:00:00.000Z')
const ENTORNO = Object.freeze({ SES_PIE_V2_EMPRESAS_HABILITADAS: EMPRESA })
const PROVEEDOR = 7
const CUIT = '30715770810'
const REGLA_PROVEEDOR = Object.freeze({ version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_SES' }] })
const SEMANTICAS = { Código: 'CODIGO', Descripción: 'DESCRIPCION', Cant: 'CANTIDAD', 'P.UNIT': 'PRECIO_UNITARIO_LISTA', Importe: 'NETO_LINEA' }
const CATALOGO = () => ({ tributos: new Set([55, 56, 91]), roles: new Set([1, 2]) })
const IIBB_BA = Object.freeze({ clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' })
// Configuración tributaria LOCAL de cada empresa (los IDs no son portables).
const identidadIIBB = ({ tributo = 55, rol = 2 } = {}) => ({
  id: 9, clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B', tributo_ses_id: tributo, tributos_roles_id: rol, activo: true,
  updated_at: new Date('2026-10-01T00:00:00.000Z'),
})
const ARTICULOS = [
  { hfsql_articulos_id: 101, descripcion: 'Articulo uno', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
  { hfsql_articulos_id: 202, descripcion: 'Articulo dos', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
]

// ── Facturas del mismo formato con importes propios ──
const decimal2 = (valor) => valor.toFixed(2)
const impreso = (valor) => valor.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// `netos`: neto de cada renglón (IVA 21 %). `percepcion`: importe impreso de la percepción (o null).
// `etiquetas` permite variar la estructura del pie (ausencias, duplicados, renombres).
const factura = async ({ netos, percepcion = null, etiquetas = {} } = {}) => {
  const datos = {
    ...(await documentoV2Base()),
    verificacionDocumental: { confirmada: true },
    interpretacionColumnasDetalleConfirmada: {
      version: 1, columnas: Object.keys(SEMANTICAS).map((encabezado, indice) => ({ ordenColumna: indice + 1, semantica: SEMANTICAS[encabezado] })),
    },
  }
  datos.lineas.forEach((linea, indice) => {
    linea.extraido.netoLinea = decimal2(netos[indice])
    linea.extraido.ivaImporte = decimal2(netos[indice] * 0.21)
  })
  const neto = netos.reduce((total, valor) => total + valor, 0)
  const iva = Math.round(neto * 21) / 100
  const total = neto + iva + (percepcion ?? 0)
  const observados = [
    { etiqueta: etiquetas.subtotal ?? 'SUBTOTAL', valor: neto, semantica: 'NETO_GRAVADO' },
    { etiqueta: etiquetas.iva ?? 'IVA 21%', valor: iva, semantica: 'IVA_TOTAL' },
    ...(percepcion == null ? [] : [{ etiqueta: etiquetas.percepcion ?? 'PERC IIBB', valor: percepcion, semantica: null }]),
    { etiqueta: etiquetas.total ?? 'TOTAL', valor: total, semantica: 'TOTAL_COMPROBANTE' },
  ]
  datos.conceptosPieObservados = observados.map(({ etiqueta, valor, semantica }, indice) => ({
    orden: indice + 1, etiquetaObservada: etiqueta, valorObservado: impreso(valor), valorDecimal: decimal2(valor), semantica,
  }))
  datos.totalesExtraidos = { ...datos.totalesExtraidos, netoGravado: decimal2(neto), iva: decimal2(iva), tributosTotalesExtraidos: [], total: decimal2(total) }
  datos.ivaExtraido = [{ alicuota: '21.00', baseImponible: decimal2(neto), importe: decimal2(iva) }]
  datos.tributosGlobalesExtraidos = percepcion == null ? []
    : [{ codigoObservado: null, descripcionObservada: etiquetas.percepcion ?? 'PERC IIBB', baseImponible: null, alicuota: null, importe: decimal2(percepcion) }]
  return datos
}
const PRIMERA = { netos: [80750, 20000], percepcion: 1000 }
const SEGUNDA = { netos: [96900, 23500], percepcion: 1830.4 }

// ── Decisiones del operador (contrato v2) por etiqueta impresa ──
const DECISION = Object.freeze({ rol: 'COMPONENTE', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null })
const POR_ETIQUETA = Object.freeze({
  SUBTOTAL: { concepto: 'NETO_GRAVADO' },
  'IVA 21%': { concepto: 'IVA', alicuotaIva: '21.000000' },
  'PERC IIBB': { concepto: 'TRIBUTO', identidadTributaria: IIBB_BA },
  'PERC IIBB CABA': { concepto: 'TRIBUTO', identidadTributaria: IIBB_BA },
  TOTAL: { rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE' },
})
const observaciones = (datos) => prepararObservacionesPieV2(datos.conceptosPieObservados).observaciones
const idDe = (datos, etiqueta) => observaciones(datos).find(({ etiquetaImpresa }) => etiquetaImpresa === etiqueta).id
const decisionDe = (etiqueta) => structuredClone({ ...DECISION, ...POR_ETIQUETA[etiqueta] })
const decisionesOperador = (datos) => observaciones(datos).map(({ id, etiquetaImpresa }) => ({ id, decision: decisionDe(etiquetaImpresa) }))

// ── Base simulada de UNA empresa: perfiles y mappings persisten entre documentos y servicios ──
const crearEmpresa = ({ identidades = [identidadIIBB()] } = {}) => ({ perfiles: [], mappings: [], identidades })
const crearDb = ({ empresa, datos, bloque = undefined, proveedorId = PROVEEDOR }) => {
  const persistidos = structuredClone(datos)
  if (bloque !== undefined) persistidos.interpretacionPieV2 = structuredClone(bloque)
  const fila = { id: DOCUMENTO_ID, estado: 'PENDIENTE', updated_at: UPDATED_AT, json_updated_at: JSON_UPDATED_AT }
  const escrituras = []
  const modelos = (perfiles, mappings) => ({
    compras_documentos: {
      findUnique: async () => ({ ...fila, datos_json: structuredClone(persistidos), json_schema_version: 'compras_documento_v2' }),
      updateMany: async (args) => { escrituras.push(structuredClone(args)); return { count: 1 } },
    },
    compras_articulos_cache: { findMany: async ({ where }) => ARTICULOS.filter((item) => where.hfsql_articulos_id.in.includes(item.hfsql_articulos_id)) },
    compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 1 }), findFirst: async () => ({ id: proveedorId, cuit: CUIT }), update: async () => ({}) },
    compras_comprobantes_tipo: { findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A' }) },
    compras_interpretacion_economica_proveedor: { findMany: async () => [{ destino: 'PRECIO_COSTO', definicion_json: REGLA_PROVEEDOR }] },
    compras_articulos_mapeo_codigo_proveedor: { findFirst: async () => null, create: async ({ data }) => data, update: async ({ data }) => data },
    compras_articulos_mapeo_descripcion_proveedor: { findFirst: async () => null, create: async ({ data }) => data, update: async ({ data }) => data },
    compras_comprobantes: { findFirst: async () => null },
    compras_remitos: { findUnique: async () => null },
    compras_tributos_identidad_empresa: { findMany: async () => structuredClone(empresa.identidades) },
    compras_tributos_destino_empresa: { findMany: async () => [] },
    compras_perfil_interpretacion_factura: perfiles,
    compras_tributos_mapeo_proveedor: mappings,
  })
  const db = {
    ...modelos(crearRepoPerfiles(empresa.perfiles), crearRepoMappingTributario(empresa.mappings)),
    $transaction: async (callback) => {
      const perfiles = structuredClone(empresa.perfiles)
      const mappings = structuredClone(empresa.mappings)
      const tx = {
        ...modelos(crearRepoPerfiles(perfiles), crearRepoMappingTributario(mappings)),
        $queryRaw: async (strings, ...valores) => structuredClone(empresa.identidades.filter((item) => item.id === valores[0])),
      }
      const resultado = await callback(tx)
      empresa.perfiles.splice(0, empresa.perfiles.length, ...perfiles)
      empresa.mappings.splice(0, empresa.mappings.length, ...mappings)
      return resultado
    },
  }
  return { db, escrituras }
}

const revisionPara = (datos, { proveedorId = PROVEEDOR } = {}) => ({
  updatedAt: UPDATED_AT.toISOString(),
  datos: structuredClone(datos),
  tipoConfirmado: { tipoId: 1, codigoSes: 'FacCmp_A' },
  proveedorConfirmado: { proveedorId },
  resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
  articulosConfirmados: [[1, 101], [2, 202]].map(([numeroLinea, articuloId]) => ({
    numeroLinea, articuloId, origenSeleccion: 'BUSQUEDA_MANUAL', reemplazoMappingAceptado: false, esCombustible: false,
    resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000', cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null },
  })),
})

// ── IA simulada: cuenta llamadas y resuelve el residuo por etiqueta ──
const iaSimulada = () => {
  const llamadas = []
  return {
    llamadas,
    consultarIA: async ({ datos: evidencia }) => {
      llamadas.push(structuredClone(evidencia))
      return {
        respuesta: {
          estado: 'RESUELTO',
          requiereOperador: false,
          observaciones: evidencia.residuo.map((id) => {
            const { etiquetaImpresa } = evidencia.observaciones.find((item) => item.id === id)
            return { id, ...decisionDe(etiquetaImpresa), explicacion: `Relación aritmética de ${etiquetaImpresa}` }
          }),
          ambiguedades: [],
        },
        metadatos: { modelo: 'modelo-simulado', duracionMs: 10 },
      }
    },
  }
}

const preparar = async ({ empresa, datos, bloque, proveedorId = PROVEEDOR, ia = iaSimulada(), decisiones = [], modo = 'SI_CORRESPONDE' }) => {
  const { db } = crearDb({ empresa, datos, bloque, proveedorId })
  const { preparacion } = await crearPreparacionInterpretacionPieV2({
    escrituraPieV2: (empresaId) => escrituraPieV2Habilitada(empresaId, ENTORNO),
    preparacion: crearPreparacionRevisionPieV2({ ahora: () => AHORA, cargarTiposIva: async () => [], cargarCatalogoTributario: async () => CATALOGO() }),
    empresaHabilitadaIA: () => true,
    interpretacionIA: ia,
    guardaIA: crearGuardaConcurrenciaIA({ obtenerMaximo: () => 1 }),
    registrarIA: () => {},
  }).prepararInterpretacionPieV2({
    db, id: DOCUMENTO_ID, empresaId: EMPRESA, usuarioId: USUARIO,
    payload: { revision: revisionPara(datos, { proveedorId }), decisiones, resolucionesTributariasOperador: [], ia: modo },
  })
  return { preparacion, ia }
}

const confirmar = async ({ empresa, datos, bloque, proveedorId = PROVEEDOR, pieV2 }) => {
  const { db, escrituras } = crearDb({ empresa, datos, bloque, proveedorId })
  await crearConfirmacionRevisionDocumentoComprasService({
    ahora: () => AHORA,
    cargarTiposIva: async () => [],
    cargarCatalogoTributario: async () => CATALOGO(),
    aprendizajePerfil: crearAprendizajePerfilInterpretacionFactura({ registrar: () => {} }),
    escrituraPieV2: (empresaId) => escrituraPieV2Habilitada(empresaId, ENTORNO),
  }).confirmarRevision({
    db, id: DOCUMENTO_ID, usuarioId: USUARIO, empresaId: EMPRESA,
    payload: { ...revisionPara(datos, { proveedorId }), pieV2 },
  })
  assert.equal(escrituras.length, 1, 'la confirmación escribe el documento')
  return escrituras[0].data.datos_json
}

// Primera factura confirmada por el operador (aprende el perfil). Devuelve la empresa con el perfil.
const empresaConPrimeraConfirmada = async ({ empresa = crearEmpresa(), primera = PRIMERA } = {}) => {
  const datos = await factura(primera)
  const { preparacion } = await preparar({ empresa, datos, decisiones: decisionesOperador(datos), modo: 'NO_CONSULTAR' })
  assert.equal(preparacion.estado, 'LISTA_PARA_CONFIRMAR', JSON.stringify(preparacion.verificacion))
  const final = await confirmar({
    empresa,
    datos,
    pieV2: {
      huellaInsumos: preparacion.huellaInsumos,
      decisiones: decisionesOperador(datos),
      resolucionesTributariasOperador: [{ id: idDe(datos, 'PERC IIBB'), tributoSesId: 55, tributosRolesID: 2 }],
    },
  })
  return { empresa, datos, final }
}

const perfilPersistido = (empresa) => empresa.perfiles.find((fila) => fila.proveedor_id === PROVEEDOR)
const importesDe = (datos) => datos.conceptosPieObservados.flatMap(({ valorObservado, valorDecimal }) => [valorObservado, valorDecimal])

// ═══ 1. Aprendizaje portable ═══

test('1. al confirmar el pie de la primera factura, el perfil aprende reglas portables del pie (sin importes ni IDs)', async () => {
  const { empresa, datos, final } = await empresaConPrimeraConfirmada()
  assert.ok(final.interpretacionPieV2.vigente, 'el pie v2 confirmado sigue persistido en el documento')
  const perfil = perfilPersistido(empresa)
  assert.ok(perfil, 'el perfil local queda persistido al confirmar Review (sin grabar el comprobante)')
  const { pieV2 } = perfil.perfil_json
  assert.equal(pieV2.version, 1)
  assert.deepEqual(pieV2.observaciones.map(({ etiqueta, signo, decision }) => [etiqueta, signo, decision.rol, decision.concepto]), [
    ['IVA 21%', 'POSITIVO', 'COMPONENTE', 'IVA'],
    ['PERC IIBB', 'POSITIVO', 'COMPONENTE', 'TRIBUTO'],
    ['SUBTOTAL', 'POSITIVO', 'COMPONENTE', 'NETO_GRAVADO'],
    ['TOTAL', 'POSITIVO', 'TOTAL', 'TOTAL_COMPROBANTE'],
  ])
  assert.deepEqual(pieV2.observaciones.find(({ etiqueta }) => etiqueta === 'PERC IIBB').decision.identidadTributaria, IIBB_BA, 'identidad portable')
  const texto = JSON.stringify(pieV2)
  for (const prohibido of [...importesDe(datos), 'obs:', 'tributoSesId', 'tributosRolesID', '"55"', ':55', 'huella', DOCUMENTO_ID, 'explicacion', 'origen']) {
    assert.equal(texto.includes(prohibido), false, `el perfil no contiene ${prohibido}`)
  }
  assert.equal(hashCanonicoPerfil(perfil.perfil_json), perfil.hash_canonico)
})

// ═══ 2, 3, 11. Segunda factura: perfil aplicado, cálculos propios, CERO llamadas a la IA ═══

test('2-3-11. segunda factura compatible (otros importes): aplica el pie aprendido, verifica con sus importes y no llama a la IA', async () => {
  const { empresa, datos: primera } = await empresaConPrimeraConfirmada()
  const segunda = await factura(SEGUNDA)
  const { preparacion, ia } = await preparar({ empresa, datos: segunda })
  assert.equal(ia.llamadas.length, 0, 'cero llamadas al servicio de IA')
  assert.deepEqual(preparacion.ia, { estado: 'NO_REQUERIDA', codigo: null, modelo: null, duracionMs: null })
  assert.equal(preparacion.estado, 'LISTA_PARA_CONFIRMAR', JSON.stringify(preparacion.verificacion))
  assert.equal(preparacion.verificacion.estado, 'VERIFICADA')
  assert.equal(preparacion.confirmable, true)
  assert.deepEqual(preparacion.perfil.estado, 'APLICADO')
  assert.deepEqual(preparacion.perfil.referencia, { perfilId: String(perfilPersistido(empresa).id), revision: perfilPersistido(empresa).revision })
  assert.deepEqual(preparacion.perfil.sinResolver, [])
  for (const observacion of preparacion.observaciones) {
    assert.equal(observacion.procedencia, 'PERFIL_LOCAL', observacion.etiquetaImpresa)
    assert.equal(observacion.requiereAtencion, false)
  }
  assert.deepEqual(preparacion.perfil.aplicadas.sort(), observaciones(segunda).map(({ id }) => id).sort())
  // Los importes son los de la segunda factura; los de la primera nunca aparecen.
  assert.deepEqual(preparacion.observaciones.map(({ valorNumerico }) => Number(valorNumerico)), [120400, 25284, 1830.4, 147514.4])
  const texto = JSON.stringify(preparacion)
  for (const importe of importesDe(primera)) assert.equal(texto.includes(importe), false, `no aparece ${importe} de la primera factura`)
  // La identidad tributaria se resuelve con la configuración local actual (sugerencia, no confirmada).
  assert.deepEqual(preparacion.seleccionesTributariasSugeridas, [{ id: idDe(segunda, 'PERC IIBB'), tributoSesId: 55, tributosRolesID: 2, confirmada: false }])
})

// ═══ 4, 14. Confirmación con el perfil, persistencia y NuevoComprobante ═══

test('4-14. confirmar la segunda factura con el perfil persiste origen PERFIL_LOCAL, recalcula la compatibilidad v1 y queda lista para registrar', async () => {
  const { empresa } = await empresaConPrimeraConfirmada()
  const segunda = await factura(SEGUNDA)
  // Nuevas instancias de servicio (equivalente a recargar el frontend o reiniciar el backend).
  const { preparacion } = await preparar({ empresa, datos: segunda })
  const final = await confirmar({
    empresa,
    datos: segunda,
    pieV2: {
      huellaInsumos: preparacion.huellaInsumos,
      decisiones: [],
      resolucionesTributariasOperador: preparacion.seleccionesTributariasSugeridas.map(({ id, tributoSesId, tributosRolesID }) => ({ id, tributoSesId, tributosRolesID })),
      perfil: preparacion.perfil.referencia,
    },
  })
  const { resultado } = final.interpretacionPieV2.vigente
  for (const observacion of resultado.observaciones) assert.equal(observacion.decision.origen, 'PERFIL_LOCAL', 'no se presenta como del operador')
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  // La compatibilidad v1 (la que consume NuevoComprobante) es la misma que con decisiones del operador.
  const conOperador = await confirmar({
    empresa: crearEmpresa(),
    datos: segunda,
    pieV2: {
      huellaInsumos: preparacion.huellaInsumos,
      decisiones: decisionesOperador(segunda),
      resolucionesTributariasOperador: [{ id: idDe(segunda, 'PERC IIBB'), tributoSesId: 55, tributosRolesID: 2 }],
    },
  })
  assert.deepEqual(final.resolucionesPieFactura, conOperador.resolucionesPieFactura)
  assert.equal(documentoComprasListoParaRegistrar({ jsonSchemaVersion: 'compras_documento_v2', datos: final }), true)
  // La confirmación con el perfil vuelve a alimentarlo (sigue disponible tras recargar).
  assert.ok(perfilPersistido(empresa).perfil_json.pieV2)
})

test('4. un perfil cambiado entre la preparación y la confirmación se rechaza (nunca confirma lo que el operador no vio)', async () => {
  const { empresa } = await empresaConPrimeraConfirmada()
  const segunda = await factura(SEGUNDA)
  const { preparacion } = await preparar({ empresa, datos: segunda })
  await assert.rejects(confirmar({
    empresa,
    datos: segunda,
    pieV2: {
      huellaInsumos: preparacion.huellaInsumos,
      decisiones: [],
      resolucionesTributariasOperador: [{ id: idDe(segunda, 'PERC IIBB'), tributoSesId: 55, tributosRolesID: 2 }],
      perfil: { ...preparacion.perfil.referencia, revision: preparacion.perfil.referencia.revision + 1 },
    },
  }), (error) => error.code === 'PIE_V2_PERFIL_CAMBIO')
  // Sin referencia al perfil, el servidor no aplica decisiones aprendidas: lo no decidido no es confirmable.
  await assert.rejects(confirmar({
    empresa,
    datos: segunda,
    pieV2: { huellaInsumos: preparacion.huellaInsumos, decisiones: [], resolucionesTributariasOperador: [] },
  }), (error) => error.code === 'PIE_V2_NO_CONFIRMABLE')
})

// ═══ 5. Precedencia ═══

test('5. precedencia: la decisión del operador prevalece sobre el perfil; la persistida del documento también', async () => {
  const { empresa } = await empresaConPrimeraConfirmada()
  const segunda = await factura(SEGUNDA)
  // Operador: decide la percepción él mismo (como otro tributo); el perfil no la reemplaza.
  const otra = { ...DECISION, concepto: 'TRIBUTO', identidadTributaria: { clase: 'TASA', impuesto: null, jurisdiccion: null } }
  const { preparacion, ia } = await preparar({ empresa, datos: segunda, decisiones: [{ id: idDe(segunda, 'PERC IIBB'), decision: otra }] })
  const percepcion = preparacion.observaciones.find(({ id }) => id === idDe(segunda, 'PERC IIBB'))
  assert.deepEqual([percepcion.procedencia, percepcion.decision.identidadTributaria.clase], ['OPERADOR', 'TASA'])
  assert.equal(preparacion.perfil.aplicadas.includes(percepcion.id), false)
  assert.equal(ia.llamadas.length, 0)

  // Documento: la segunda factura ya confirmada con el perfil; luego el perfil deja de reconocer el TOTAL.
  const { preparacion: inicial } = await preparar({ empresa, datos: segunda })
  const final = await confirmar({
    empresa,
    datos: segunda,
    pieV2: {
      huellaInsumos: inicial.huellaInsumos,
      decisiones: [],
      resolucionesTributariasOperador: [{ id: idDe(segunda, 'PERC IIBB'), tributoSesId: 55, tributosRolesID: 2 }],
      perfil: inicial.perfil.referencia,
    },
  })
  const fila = perfilPersistido(empresa)
  fila.perfil_json.pieV2.observaciones = fila.perfil_json.pieV2.observaciones.filter(({ etiqueta }) => etiqueta !== 'TOTAL')
  fila.hash_canonico = hashCanonicoPerfil(fila.perfil_json)
  const { preparacion: reabierta, ia: iaReabierta } = await preparar({ empresa, datos: segunda, bloque: final.interpretacionPieV2 })
  const total = reabierta.observaciones.find(({ id }) => id === idDe(segunda, 'TOTAL'))
  assert.deepEqual([total.procedencia, total.decision.rol], ['PERFIL_LOCAL', 'TOTAL'], 'la decisión persistida del documento prevalece')
  assert.equal(reabierta.estado, 'LISTA_PARA_CONFIRMAR')
  assert.equal(iaReabierta.llamadas.length, 0)
})

// ═══ 6, 7, 15. Proveedor distinto, perfil incompatible, perfil sin pie ═══

test('6. otro proveedor no reutiliza el pie aprendido (vuelve al comportamiento sin perfil)', async () => {
  const { empresa } = await empresaConPrimeraConfirmada()
  const segunda = await factura(SEGUNDA)
  const { preparacion, ia } = await preparar({ empresa, datos: segunda, proveedorId: PROVEEDOR + 1 })
  assert.equal(preparacion.perfil.estado, 'SIN_PERFIL')
  assert.equal(preparacion.observaciones.some(({ procedencia }) => procedencia === 'PERFIL_LOCAL'), false)
  assert.equal(ia.llamadas.length, 1, 'sin perfil compatible se conserva la consulta vigente')
})

test('7. un perfil cuya estructura no es compatible no se aplica', async () => {
  const { empresa } = await empresaConPrimeraConfirmada()
  const segunda = await factura(SEGUNDA)
  const fila = perfilPersistido(empresa)
  // La estructura aprendida exige una columna que este documento no tiene.
  fila.perfil_json.columnas = [...fila.perfil_json.columnas, { encabezado: 'BONIF', requerida: true, semantica: 'DESCUENTO_PORCENTAJE' }]
  fila.hash_canonico = hashCanonicoPerfil(fila.perfil_json)
  const { preparacion } = await preparar({ empresa, datos: segunda, modo: 'NO_CONSULTAR' })
  assert.equal(preparacion.perfil.estado, 'INCOMPATIBLE')
  assert.deepEqual(preparacion.perfil.aplicadas, [])
  assert.equal(preparacion.observaciones.some(({ procedencia }) => procedencia === 'PERFIL_LOCAL'), false)
})

test('15. un perfil existente sin pie aprendido sigue funcionando (mismo hash) y no cambia el comportamiento del pie', async () => {
  const { empresa } = await empresaConPrimeraConfirmada()
  const fila = perfilPersistido(empresa)
  delete fila.perfil_json.pieV2
  fila.hash_canonico = hashCanonicoPerfil(fila.perfil_json)
  const segunda = await factura(SEGUNDA)
  const { preparacion, ia } = await preparar({ empresa, datos: segunda })
  assert.equal(preparacion.perfil.estado, 'SIN_PERFIL')
  assert.equal(ia.llamadas.length, 1)
})

// ═══ 8, 9, 10. Ambigüedad, aplicación parcial e IA explícita sobre el residuo ═══

test('8. una coincidencia ambigua no inventa decisiones: conserva las inequívocas y deja sólo el residuo, sin IA automática', async () => {
  const { empresa } = await empresaConPrimeraConfirmada()
  // Dos importes impresos con la misma etiqueta aprendida: ninguno de los dos se decide por el perfil.
  const segunda = await factura({ ...SEGUNDA, etiquetas: { percepcion: 'IVA 21%' } })
  const { preparacion, ia } = await preparar({ empresa, datos: segunda })
  assert.equal(ia.llamadas.length, 0, 'se intentó aplicar un perfil compatible: la IA no se consulta sola')
  assert.equal(preparacion.ia.estado, 'NO_SOLICITADA')
  const ambiguas = preparacion.observaciones.filter(({ etiquetaImpresa }) => etiquetaImpresa === 'IVA 21%')
  assert.equal(ambiguas.length, 2)
  for (const observacion of ambiguas) assert.equal(observacion.decision, null)
  assert.deepEqual(preparacion.perfil.sinResolver.sort(), ambiguas.map(({ id }) => id).sort())
  assert.deepEqual(preparacion.perfil.estado, 'PARCIAL')
  for (const etiqueta of ['SUBTOTAL', 'TOTAL']) {
    assert.equal(preparacion.observaciones.find(({ etiquetaImpresa }) => etiquetaImpresa === etiqueta).procedencia, 'PERFIL_LOCAL')
  }
  assert.equal(preparacion.estado, 'REQUIERE_OPERADOR')
})

test('9-10. perfil parcial: conserva lo válido, deja el residuo; la IA sólo por acción explícita y sólo sobre el residuo', async () => {
  const { empresa } = await empresaConPrimeraConfirmada()
  // Un concepto nuevo que el perfil no aprendió.
  const segunda = await factura({ ...SEGUNDA, etiquetas: { percepcion: 'PERC IIBB CABA' } })
  const nueva = idDe(segunda, 'PERC IIBB CABA')
  const automatica = await preparar({ empresa, datos: segunda })
  assert.equal(automatica.ia.llamadas.length, 0)
  assert.deepEqual([automatica.preparacion.ia.estado, automatica.preparacion.perfil.estado, automatica.preparacion.perfil.sinResolver], ['NO_SOLICITADA', 'PARCIAL', [nueva]])
  // Una reverificación tampoco consulta.
  const reverificada = await preparar({ empresa, datos: segunda, modo: 'NO_CONSULTAR' })
  assert.equal(reverificada.ia.llamadas.length, 0)

  // Acción explícita del operador: «Interpretar con IA».
  const explicita = await preparar({ empresa, datos: segunda, modo: 'CONSULTAR' })
  assert.equal(explicita.ia.llamadas.length, 1)
  const [evidencia] = explicita.ia.llamadas
  assert.deepEqual(evidencia.residuo, [nueva], 'la IA sólo recibe el residuo')
  assert.deepEqual(evidencia.decisionesPerfil.map(({ id }) => id).sort(), observaciones(segunda).filter(({ id }) => id !== nueva).map(({ id }) => id).sort())
  assert.equal(explicita.preparacion.ia.estado, 'EJECUTADA')
  assert.deepEqual(explicita.preparacion.decisionesPrecargables.map(({ id }) => id), [nueva])
  for (const observacion of explicita.preparacion.observaciones.filter(({ id }) => id !== nueva)) {
    assert.equal(observacion.procedencia, 'PERFIL_LOCAL', 'la IA nunca reemplaza lo aprendido')
  }
})

// ═══ 12. IDs tributarios locales ═══

test('12. los IDs tributarios locales no viajan entre empresas: otra empresa resuelve con su configuración', async () => {
  const { empresa } = await empresaConPrimeraConfirmada()
  // Otra empresa con el mismo perfil portable y su propia configuración tributaria.
  const otra = crearEmpresa({ identidades: [identidadIIBB({ tributo: 91, rol: 2 })] })
  otra.perfiles.push(structuredClone(perfilPersistido(empresa)))
  const segunda = await factura(SEGUNDA)
  const { preparacion, ia } = await preparar({ empresa: otra, datos: segunda })
  assert.equal(ia.llamadas.length, 0)
  assert.deepEqual(preparacion.seleccionesTributariasSugeridas, [{ id: idDe(segunda, 'PERC IIBB'), tributoSesId: 91, tributosRolesID: 2, confirmada: false }])
  assert.equal(JSON.stringify(preparacion).includes('"tributoSesId":55'), false)
})
