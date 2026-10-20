import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { OPENAI_CONTEXTUAL_MODEL } from '../src/config/openaiContextualConfig.js'
import { ETAPAS_IA_REVIEW, OPENAI_ETAPAS_MAX_OUTPUT_TOKENS, OPENAI_ETAPAS_TIMEOUT_MS, OPENAI_ETAPAS_TRANSPORTE_TIMEOUT_MS } from '../src/config/openaiEtapasConfig.js'
import {
  NOMBRE_ESQUEMA_PIE_V2,
  OPENAI_PIE_V2_MAX_OUTPUT_TOKENS,
  OPENAI_PIE_V2_MODEL,
  OPENAI_PIE_V2_REASONING_EFFORT,
  OPENAI_PIE_V2_TIMEOUT_MS,
  OPENAI_PIE_V2_TRANSPORTE_TIMEOUT_MS,
  empresaHabilitadaParaIAPieV2,
} from '../src/config/openaiPieV2Config.js'
import { escrituraPieV2Habilitada } from '../src/config/pieV2Config.js'
import { ESQUEMA_RESPUESTA_IA_PIE_V2 } from '../src/domain/interpretacionPie/contratoPieV2.js'
import { construirEntradaPieV2 } from '../src/domain/interpretacionPie/entrada/entradaPieV2.js'
import { ERRORES_PIE_V2, PieV2Error } from '../src/domain/interpretacionPie/erroresPieV2.js'
import { construirEvidenciaIAPieV2 } from '../src/domain/interpretacionPie/evidenciaIAPieV2.js'
import { prepararObservacionesPieV2 } from '../src/domain/interpretacionPie/observacionesPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { crearConfirmacionRevisionDocumentoComprasService } from '../src/services/confirmacionRevisionDocumentoComprasService.js'
import { CODIGO_ERROR_TIEMPO_AGOTADO, InterpretacionContextualError } from '../src/services/errorInterpretacionContextual.js'
import { crearGuardaConcurrenciaIA } from '../src/services/iaContextualOperacion.js'
import { INSTRUCCIONES_PIE_V2, crearServicioInterpretacionPieV2IA } from '../src/services/interpretacionPieV2IAService.js'
import {
  crearPreparacionInterpretacionPieV2,
  crearPreparacionRevisionPieV2,
} from '../src/services/preparacionRevisionPieV2Service.js'
import { crearRepoMappingTributario, crearRepoPerfiles } from './helpers/repositoriosPerfilEnMemoria.mjs'
import { USUARIO, documentoV2Base } from './helpers/pieV2Persistido.mjs'

// P7B-3 — POST /pie-v2/preparar con UNA consulta automática a la IA del pie v2. Ninguna llamada real:
// la IA y el cliente OpenAI son simulados. Documentos, maestros y configuración SINTÉTICOS.

const DOCUMENTO_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const EMPRESA = '55555555-5555-4555-8555-555555555555'
const UPDATED_AT = new Date('2026-10-18T09:00:00.000Z')
const JSON_UPDATED_AT = new Date('2026-10-18T09:30:00.000Z')
const AHORA = new Date('2026-10-18T12:00:00.000Z')
const ENTORNO = Object.freeze({ SES_PIE_V2_EMPRESAS_HABILITADAS: EMPRESA })
const REGLA_PROVEEDOR = Object.freeze({ version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_SES' }] })
const SEMANTICAS = { Código: 'CODIGO', Descripción: 'DESCRIPCION', Cant: 'CANTIDAD', 'P.UNIT': 'PRECIO_UNITARIO_LISTA', Importe: 'NETO_LINEA' }
const IDENTIDAD_IIBB = Object.freeze({
  id: 9, clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B', tributo_ses_id: 55, tributos_roles_id: 2, activo: true,
  updated_at: new Date('2026-10-01T00:00:00.000Z'),
})
const CATALOGO = () => ({ tributos: new Set([55, 56]), roles: new Set([1, 2]) })
const IDENTIDADES = Object.freeze({
  'PERC IIBB': { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' },
  TASA: { clase: 'TASA', impuesto: null, jurisdiccion: null },
  'PERC IIBB SJ': { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: null },
})
const SECRETOS = Object.freeze({ requestId: 'req_SECRETO_123', usage: { input_tokens: 4242, output_tokens: 777 } })

// ── Documentos ──
const documentoBase = async () => ({
  ...(await documentoV2Base()),
  verificacionDocumental: { confirmada: true },
  interpretacionColumnasDetalleConfirmada: {
    version: 1, columnas: Object.keys(SEMANTICAS).map((encabezado, indice) => ({ ordenColumna: indice + 1, semantica: SEMANTICAS[encabezado] })),
  },
})
const documentoConTributo = async (etiqueta) => {
  const datos = await documentoBase()
  const [subtotal, iva] = datos.conceptosPieObservados
  datos.conceptosPieObservados = [
    subtotal, iva,
    { orden: 3, etiquetaObservada: etiqueta, valorObservado: '1.000,00', valorDecimal: '1000.00', semantica: null },
    { orden: 4, etiquetaObservada: 'TOTAL', valorObservado: '122.907,50', valorDecimal: '122907.50', semantica: 'TOTAL_COMPROBANTE' },
  ]
  datos.totalesExtraidos = { ...datos.totalesExtraidos, total: '122907.50' }
  datos.tributosGlobalesExtraidos = [{ codigoObservado: null, descripcionObservada: etiqueta, baseImponible: null, alicuota: null, importe: '1000.00' }]
  return datos
}

// ── Decisiones (operador o IA) por etiqueta impresa ──
const DECISION = Object.freeze({ rol: 'COMPONENTE', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null })
const decisionPara = (etiqueta) => {
  if (etiqueta === 'SUBTOTAL') return { ...DECISION, concepto: 'NETO_GRAVADO' }
  if (etiqueta === 'IVA 21%') return { ...DECISION, concepto: 'IVA', alicuotaIva: '21.000000' }
  if (etiqueta === 'TOTAL') return { ...DECISION, rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE' }
  return { ...DECISION, concepto: 'TRIBUTO', identidadTributaria: structuredClone(IDENTIDADES[etiqueta]) }
}
const observaciones = (datos) => prepararObservacionesPieV2(datos.conceptosPieObservados).observaciones
const idDe = (datos, etiqueta) => observaciones(datos).find(({ etiquetaImpresa }) => etiquetaImpresa === etiqueta).id
const decisionesPara = (datos, etiquetas = null) => observaciones(datos)
  .filter(({ etiquetaImpresa }) => etiquetas == null || etiquetas.includes(etiquetaImpresa))
  .map(({ id, etiquetaImpresa }) => ({ id, decision: decisionPara(etiquetaImpresa) }))

const revisionPara = (datos) => ({
  updatedAt: UPDATED_AT.toISOString(),
  datos: structuredClone(datos),
  tipoConfirmado: { tipoId: 1, codigoSes: 'FacCmp_A' },
  proveedorConfirmado: { proveedorId: 7 },
  resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
  articulosConfirmados: [[1, 101], [2, 202]].map(([numeroLinea, articuloId]) => ({
    numeroLinea, articuloId, origenSeleccion: 'BUSQUEDA_MANUAL', reemplazoMappingAceptado: false, esCombustible: false,
    resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000', cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null },
  })),
})
const solicitudPara = (datos, { decisiones = [], resoluciones = [], ia = 'SI_CORRESPONDE' } = {}) => ({
  revision: revisionPara(datos), decisiones, resolucionesTributariasOperador: resoluciones, ia,
})

// ── Base sólo lectura (cualquier escritura, transacción o SQL crudo falla y queda registrada) ──
const LECTURA = new Set(['findUnique', 'findFirst', 'findMany', 'count'])
const crearDb = ({ datos, identidades = [IDENTIDAD_IIBB] }) => {
  const registro = { prohibidas: [], lecturasDocumento: 0 }
  const fila = { id: DOCUMENTO_ID, estado: 'PENDIENTE', updated_at: UPDATED_AT, json_updated_at: JSON_UPDATED_AT, eliminado: false }
  const articulos = [
    { hfsql_articulos_id: 101, descripcion: 'Articulo uno', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
    { hfsql_articulos_id: 202, descripcion: 'Articulo dos', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
  ]
  const lecturas = {
    compras_documentos: {
      findUnique: async () => {
        registro.lecturasDocumento += 1
        return fila.eliminado ? null : { ...fila, datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2' }
      },
    },
    compras_articulos_cache: { findMany: async ({ where }) => articulos.filter((item) => where.hfsql_articulos_id.in.includes(item.hfsql_articulos_id)) },
    compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 1 }), findFirst: async () => ({ id: 7, cuit: '30715770810' }) },
    compras_comprobantes_tipo: { findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A' }) },
    compras_interpretacion_economica_proveedor: { findMany: async () => [{ destino: 'PRECIO_COSTO', definicion_json: REGLA_PROVEEDOR }] },
    compras_articulos_mapeo_codigo_proveedor: { findFirst: async () => null },
    compras_articulos_mapeo_descripcion_proveedor: { findFirst: async () => null },
    compras_comprobantes: { findFirst: async () => null },
    compras_remitos: { findUnique: async () => null },
    compras_tributos_identidad_empresa: { findMany: async () => structuredClone(identidades) },
    compras_tributos_destino_empresa: { findMany: async () => [] },
    // Pie aprendido del proveedor (sólo lectura): sin perfil en estos documentos.
    compras_perfil_interpretacion_factura: { findUnique: async () => null },
  }
  const modelo = (nombre) => new Proxy(lecturas[nombre] ?? {}, {
    get: (objetivo, metodo) => {
      if (typeof metodo !== 'string' || metodo === 'then') return undefined
      if (LECTURA.has(metodo) && typeof objetivo[metodo] === 'function') return objetivo[metodo]
      return () => { registro.prohibidas.push(`${nombre}.${metodo}`); throw new Error(`ESCRITURA_PROHIBIDA ${nombre}.${metodo}`) }
    },
  })
  const db = new Proxy({}, {
    get: (_objetivo, nombre) => {
      if (typeof nombre !== 'string' || nombre === 'then') return undefined
      if (nombre.startsWith('$')) return () => { registro.prohibidas.push(nombre); throw new Error(`ESCRITURA_PROHIBIDA ${nombre}`) }
      return modelo(nombre)
    },
  })
  return { db, registro, fila, lecturas }
}

// ── IA simulada (implementa consultarIA({ datos }) como el servicio real) ──
const respuestaPara = (evidencia, { decision = decisionPara, ...extra } = {}) => ({
  estado: 'RESUELTO',
  requiereOperador: false,
  observaciones: evidencia.residuo.map((id) => {
    const { etiquetaImpresa } = evidencia.observaciones.find((item) => item.id === id)
    return { id, ...decision(etiquetaImpresa), explicacion: `Relación aritmética de ${etiquetaImpresa}` }
  }),
  ambiguedades: [],
  ...extra,
})
const iaSimulada = (responder = (evidencia) => respuestaPara(evidencia), { alConsultar = null } = {}) => {
  const llamadas = []
  return {
    llamadas,
    consultarIA: async ({ datos }) => {
      llamadas.push(structuredClone(datos))
      alConsultar?.()
      const respuesta = await responder(datos)
      return { respuesta, metadatos: { modelo: 'gpt-6-astra', razonamiento: 'high', duracionMs: 1234, usage: SECRETOS.usage }, requestIdProveedor: SECRETOS.requestId }
    },
  }
}

const servicio = ({ ia = iaSimulada(), iaHabilitada = true, guardaIA = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 1 }), registros = [] } = {}) => (
  crearPreparacionInterpretacionPieV2({
    escrituraPieV2: (empresaId) => escrituraPieV2Habilitada(empresaId, ENTORNO),
    preparacion: crearPreparacionRevisionPieV2({ ahora: () => AHORA, cargarTiposIva: async () => [], cargarCatalogoTributario: async () => CATALOGO() }),
    empresaHabilitadaIA: () => iaHabilitada,
    interpretacionIA: ia,
    guardaIA,
    registrarIA: (evento) => registros.push(evento),
  })
)
const preparar = (base, payload, opciones = {}) => servicio(opciones)
  .prepararInterpretacionPieV2({ db: base.db, id: DOCUMENTO_ID, payload, empresaId: EMPRESA, usuarioId: USUARIO })

const sinEscrituras = ({ registro }) => assert.deepEqual(registro.prohibidas, [], 'ninguna escritura, transacción ni SQL crudo')
const rechazo = async (promesa, codigo) => {
  try { await promesa } catch (error) {
    assert.ok(error instanceof PieV2Error, `se esperaba PieV2Error y llegó ${error?.name}: ${error?.message}`)
    assert.deepEqual([error.code, error.status], [codigo, ERRORES_PIE_V2[codigo].status])
    return error
  }
  assert.fail(`se esperaba ${codigo}`)
}
const textoSinSecretos = (preparacion) => {
  const texto = JSON.stringify(preparacion)
  for (const prohibido of [SECRETOS.requestId, 'requestId', 'request_id', 'usage', 'input_tokens', '4242', 'razonamiento', 'reasoning',
    'contrasteDocumental', 'residuo', 'decisionesOperador', '"fija"', 'instructions', INSTRUCCIONES_PIE_V2.slice(0, 40), 'requiereOperador',
    'json_updated_at', 'versionDatos', 'planEfectos', 'configuracionTributos', 'catalogoTributario', 'origenConfiguracion', 'mapeo',
    'diagnostico', 'openai', JSON_UPDATED_AT.toISOString()]) {
    assert.equal(texto.includes(prohibido), false, prohibido)
  }
}

// ═══ Contrato del campo ia y casos sin consulta ═══

test('contrato: `ia` admite exactamente SI_CORRESPONDE, NO_CONSULTAR y CONSULTAR (acción explícita)', async () => {
  const datos = await documentoBase()
  for (const modo of ['SI_CORRESPONDE', 'NO_CONSULTAR', 'CONSULTAR']) {
    const { preparacion } = await preparar(crearDb({ datos }), solicitudPara(datos, { decisiones: decisionesPara(datos), ia: modo }))
    assert.equal(preparacion.estado, 'LISTA_PARA_CONFIRMAR')
  }
  for (const modo of [undefined, 'si_corresponde', 'SIEMPRE', true]) {
    const solicitud = solicitudPara(datos, { ia: modo })
    if (modo === undefined) delete solicitud.ia
    await rechazo(preparar(crearDb({ datos }), solicitud), 'PIE_V2_SOLICITUD_INVALIDA')
  }
})

test('sin consulta: NO_APLICABLE, NO_REQUERIDA, OMITIDA, NO_SOLICITADA, NO_HABILITADA y selección local pendiente → cero llamadas', async () => {
  const datos = await documentoBase()
  const tasa = await documentoConTributo('TASA')
  const casos = [
    // P2 no construible.
    { datos: { ...datos, verificacionDocumental: { confirmada: false } }, solicitud: (d) => solicitudPara(d), ia: 'NO_REQUERIDA', estado: 'NO_APLICABLE' },
    // Todo decidido por el operador.
    { datos, solicitud: (d) => solicitudPara(d, { decisiones: decisionesPara(d) }), ia: 'NO_REQUERIDA', estado: 'LISTA_PARA_CONFIRMAR' },
    // Dos totales del operador (incoherencia) con residuo.
    {
      datos,
      solicitud: (d) => solicitudPara(d, { decisiones: [{ id: idDe(d, 'SUBTOTAL'), decision: decisionPara('TOTAL') }, { id: idDe(d, 'TOTAL'), decision: decisionPara('TOTAL') }] }),
      ia: 'OMITIDA', estado: 'REQUIERE_OPERADOR',
    },
    // Residuo, pero el operador pidió no consultar.
    { datos, solicitud: (d) => solicitudPara(d, { ia: 'NO_CONSULTAR' }), ia: 'NO_SOLICITADA', estado: 'REQUIERE_OPERADOR' },
    // Residuo, pero la empresa no tiene la IA habilitada.
    { datos, solicitud: (d) => solicitudPara(d), ia: 'NO_HABILITADA', estado: 'REQUIERE_OPERADOR', iaHabilitada: false },
    // Única pendiente: la selección tributaria local de una TASA ya decidida.
    { datos: tasa, solicitud: (d) => solicitudPara(d, { decisiones: decisionesPara(d) }), ia: 'NO_REQUERIDA', estado: 'REQUIERE_OPERADOR' },
  ]
  for (const caso of casos) {
    const ia = iaSimulada()
    const base = crearDb({ datos: caso.datos })
    const { preparacion } = await preparar(base, caso.solicitud(caso.datos), { ia, iaHabilitada: caso.iaHabilitada ?? true })
    assert.equal(ia.llamadas.length, 0, caso.ia)
    assert.deepEqual([preparacion.ia, preparacion.estado], [{ estado: caso.ia, codigo: null, modelo: null, duracionMs: null }, caso.estado])
    assert.deepEqual(preparacion.decisionesPrecargables, [])
    sinEscrituras(base)
  }
})

// ═══ Consulta automática ═══

test('residuo + SI_CORRESPONDE + empresa habilitada: exactamente una llamada con la evidencia de construirEvidenciaIAPieV2', async () => {
  const datos = await documentoBase()
  const ia = iaSimulada()
  const solicitud = solicitudPara(datos, { decisiones: decisionesPara(datos, ['TOTAL']) })
  await preparar(crearDb({ datos }), solicitud, { ia })
  assert.equal(ia.llamadas.length, 1)
  // Evidencia esperada, reconstruida con el mismo armado read-only y P2/P1.
  const preparada = await crearPreparacionRevisionPieV2({ ahora: () => AHORA, cargarTiposIva: async () => [], cargarCatalogoTributario: async () => CATALOGO() })
    .prepararRevisionPieV2({ db: crearDb({ datos }).db, id: DOCUMENTO_ID, payload: solicitud.revision, usuarioId: USUARIO })
  const { entrada } = construirEntradaPieV2({
    datos: preparada.datosFinales, maestros: preparada.maestrosPieV2, configuracionTributos: preparada.configuracionTributos,
    catalogoTributario: preparada.catalogoTributario, decisionesOperador: solicitud.decisiones, resolucionesTributariasOperador: [],
    respuestaIA: null, contexto: { documentoId: preparada.documentoId, versionDatos: preparada.contextoVersionDatos },
  })
  assert.deepEqual(ia.llamadas[0], construirEvidenciaIAPieV2({ entrada, resultadoSinIA: verificarPieV2(entrada) }))
  assert.deepEqual(ia.llamadas[0].residuo, [idDe(datos, 'SUBTOTAL'), idDe(datos, 'IVA 21%')])
})

test('respuesta verificada → PROPUESTA_VERIFICADA, precargables en forma R2 y round-trip por R2', async () => {
  const datos = await documentoConTributo('PERC IIBB')
  const base = crearDb({ datos })
  const { preparacion } = await preparar(base, solicitudPara(datos))
  assert.equal(preparacion.estado, 'PROPUESTA_VERIFICADA')
  assert.deepEqual(preparacion.ia, { estado: 'EJECUTADA', codigo: null, modelo: 'gpt-6-astra', duracionMs: 1234 })
  assert.deepEqual([preparacion.aplicacionAutomatica, preparacion.confirmable, preparacion.confirmableAlAceptar], [{ aplicable: true, motivos: [] }, false, true])
  assert.equal(preparacion.decisionesPrecargables.length, 4)
  for (const { decision } of preparacion.decisionesPrecargables) {
    assert.deepEqual(Object.keys(decision), ['rol', 'concepto', 'incluye', 'alicuotaIva', 'identidadTributaria', 'operacion'])
  }
  for (const observacion of preparacion.observaciones) {
    assert.deepEqual([observacion.procedencia, observacion.precargable, observacion.requiereAtencion], ['IA', true, false])
    assert.match(observacion.explicacion, /Relación aritmética/)
    assert.equal(Object.hasOwn(observacion.decision, 'origen'), false)
  }
  // Sugerencia local derivada del resultado con IA.
  assert.deepEqual(preparacion.seleccionesTributariasSugeridas, [{ id: idDe(datos, 'PERC IIBB'), tributoSesId: 55, tributosRolesID: 2, confirmada: false }])
  textoSinSecretos(preparacion)
  sinEscrituras(base)

  // Round-trip: el operador acepta lo precargado (y la sugerencia) y confirma por R2.
  const escrituras = []
  const tx = {
    ...crearDb({ datos }).lecturas,
    compras_documentos: {
      findUnique: async () => ({ id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: UPDATED_AT, json_updated_at: JSON_UPDATED_AT }),
      updateMany: async (args) => { escrituras.push(args); return { count: 1 } },
    },
    compras_articulos_mapeo_codigo_proveedor: { findFirst: async () => null, create: async ({ data }) => ({ id: 1, ...data }) },
    compras_perfil_interpretacion_factura: crearRepoPerfiles([]),
    compras_tributos_mapeo_proveedor: crearRepoMappingTributario([]),
  }
  await crearConfirmacionRevisionDocumentoComprasService({
    ahora: () => AHORA, cargarTiposIva: async () => [], cargarCatalogoTributario: async () => CATALOGO(),
    aprendizajePerfil: { aprender: async () => ({ estado: 'NO_APRENDIBLE' }) },
    escrituraPieV2: (empresaId) => escrituraPieV2Habilitada(empresaId, ENTORNO),
  }).confirmarRevision({
    db: { ...tx, $transaction: async (callback) => callback(tx) }, id: DOCUMENTO_ID, usuarioId: USUARIO, empresaId: EMPRESA,
    payload: {
      ...revisionPara(datos),
      pieV2: {
        huellaInsumos: preparacion.huellaInsumos,
        decisiones: preparacion.decisionesPrecargables,
        resolucionesTributariasOperador: preparacion.seleccionesTributariasSugeridas.map(({ id, tributoSesId, tributosRolesID }) => ({ id, tributoSesId, tributosRolesID })),
      },
    },
  })
  const { resultado } = escrituras[0].data.datos_json.interpretacionPieV2.vigente
  assert.equal(resultado.huellaInsumos, preparacion.huellaInsumos)
  for (const observacion of resultado.observaciones) {
    assert.equal(observacion.decision.origen, 'OPERADOR', 'lo aceptado pasa a ser del operador')
    assert.equal(observacion.explicacion, null, 'ninguna explicación de la IA se persiste')
  }
})

test('las decisiones del operador prevalecen y nunca se re-emiten como precargables', async () => {
  const datos = await documentoBase()
  const operador = decisionesPara(datos, ['TOTAL'])
  const { preparacion } = await preparar(crearDb({ datos }), solicitudPara(datos, { decisiones: operador }))
  const total = preparacion.observaciones.find(({ id }) => id === idDe(datos, 'TOTAL'))
  assert.deepEqual([total.procedencia, total.precargable, total.explicacion], ['OPERADOR', false, null])
  assert.equal(preparacion.decisionesPrecargables.some(({ id }) => id === idDe(datos, 'TOTAL')), false)
  assert.equal(preparacion.estado, 'PROPUESTA_VERIFICADA')
})

test('ambigüedad parcial: sólo la precarga segura y REQUIERE_OPERADOR', async () => {
  const datos = await documentoBase()
  const idIva = idDe(datos, 'IVA 21%')
  const ia = iaSimulada((evidencia) => respuestaPara(evidencia, { ambiguedades: [{ ids: [idIva], descripcion: 'dos lecturas posibles' }] }))
  const { preparacion } = await preparar(crearDb({ datos }), solicitudPara(datos), { ia })
  assert.equal(preparacion.estado, 'REQUIERE_OPERADOR')
  assert.deepEqual(preparacion.decisionesPrecargables.map(({ id }) => id).sort(), [idDe(datos, 'SUBTOTAL'), idDe(datos, 'TOTAL')].sort())
  const iva = preparacion.observaciones.find(({ id }) => id === idIva)
  assert.deepEqual([iva.procedencia, iva.precargable, iva.requiereAtencion], ['IA', false, true])
  assert.ok(iva.motivos.includes('AMBIGUEDAD'))
  assert.deepEqual(preparacion.ambiguedades, [{ ids: [idIva], descripcion: 'dos lecturas posibles' }])
})

test('TASA e IIBB sin jurisdicción: decisión semántica precargable y selección local pendiente', async () => {
  for (const etiqueta of ['TASA', 'PERC IIBB SJ']) {
    const datos = await documentoConTributo(etiqueta)
    const { preparacion } = await preparar(crearDb({ datos }), solicitudPara(datos))
    const id = idDe(datos, etiqueta)
    assert.equal(preparacion.estado, 'REQUIERE_OPERADOR', etiqueta)
    assert.deepEqual(preparacion.decisionesPrecargables.find((item) => item.id === id)?.decision.identidadTributaria, IDENTIDADES[etiqueta])
    assert.deepEqual(preparacion.resolucionesTributariasPendientes, [{ id, identidadTributaria: IDENTIDADES[etiqueta], motivo: 'IDENTIDAD_SUBESPECIFICADA' }])
    assert.deepEqual(preparacion.seleccionesTributariasSugeridas, [])
    assert.equal(preparacion.confirmableAlAceptar, false)
  }
})

// ═══ Fallas de la IA: 200 con la preparación determinística intacta ═══

test('respuesta inválida → 200 FALLIDA/IA_RESPUESTA_INVALIDA con la preparación determinística', async () => {
  const datos = await documentoBase()
  const ia = iaSimulada((evidencia) => ({ ...respuestaPara(evidencia), tributoSesId: 55 }))
  const { preparacion } = await preparar(crearDb({ datos }), solicitudPara(datos), { ia })
  assert.deepEqual(preparacion.ia, { estado: 'FALLIDA', codigo: 'IA_RESPUESTA_INVALIDA', modelo: 'gpt-6-astra', duracionMs: 1234 })
  assert.equal(preparacion.estado, 'REQUIERE_OPERADOR')
  assert.match(preparacion.huellaInsumos, /^[0-9a-f]{64}$/)
  assert.deepEqual(preparacion.decisionesPrecargables, [])
  for (const observacion of preparacion.observaciones) assert.deepEqual([observacion.procedencia, observacion.explicacion], [null, null])
  textoSinSecretos(preparacion)
})

test('tiempo agotado, no disponible, análisis en curso y capacidad agotada → 200 FALLIDA con código cerrado y sin diagnóstico', async () => {
  const datos = await documentoBase()
  const conDiagnostico = (error) => Object.assign(error, { diagnostico: { requestId: SECRETOS.requestId, openaiStatus: 500 } })
  const lanzar = (error) => iaSimulada(() => { throw error })
  const saldoAgotado = new InterpretacionContextualError('OPENAI_ERROR', 'detalle interno')
  saldoAgotado.diagnostico = {
    requestId: SECRETOS.requestId,
    openaiType: 'insufficient_quota',
    errorCode: 'credit_balance_exhausted',
  }
  // Guarda ocupada: otro análisis del mismo documento en curso.
  const guardaOcupada = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 5 })
  let liberar
  const enCurso = guardaOcupada.ejecutar({ empresaId: EMPRESA, usuarioId: 'otro', documentoId: DOCUMENTO_ID }, () => new Promise((resolver) => { liberar = resolver }))
  const casos = [
    ['IA_TIEMPO_AGOTADO', { ia: lanzar(conDiagnostico(new InterpretacionContextualError(CODIGO_ERROR_TIEMPO_AGOTADO, 'detalle interno', 504))) }],
    ['IA_SALDO_AGOTADO', { ia: lanzar(saldoAgotado) }],
    ['IA_NO_DISPONIBLE', { ia: lanzar(conDiagnostico(new InterpretacionContextualError('OPENAI_ERROR', 'detalle interno'))) }],
    ['IA_NO_DISPONIBLE', { ia: lanzar(new Error(`fallo con ${SECRETOS.requestId}`)) }],
    ['IA_ANALISIS_EN_CURSO', { guardaIA: guardaOcupada }],
    ['IA_CAPACIDAD_AGOTADA', { guardaIA: crearGuardaConcurrenciaIA({ obtenerMaximo: () => 0 }) }],
  ]
  for (const [codigo, opciones] of casos) {
    const registros = []
    const base = crearDb({ datos })
    const { preparacion } = await preparar(base, solicitudPara(datos), { ...opciones, registros })
    assert.deepEqual(preparacion.ia, { estado: 'FALLIDA', codigo, modelo: null, duracionMs: null }, codigo)
    assert.equal(preparacion.estado, 'REQUIERE_OPERADOR')
    assert.match(preparacion.huellaInsumos, /^[0-9a-f]{64}$/)
    assert.deepEqual(preparacion.decisionesPrecargables, [])
    textoSinSecretos(preparacion)
    assert.equal(JSON.stringify(preparacion).includes('detalle interno'), false)
    // El log seguro se conserva (lista blanca), fuera de la respuesta.
    assert.equal(registros.length, 1)
    sinEscrituras(base)
  }
  liberar()
  await enCurso
})

// ═══ Concurrencia durante la inferencia ═══

test('cambio de json_updated_at, de updated_at, procesado o eliminado durante la IA → 409 sin devolver la propuesta', async () => {
  const datos = await documentoBase()
  for (const cambio of [
    { json_updated_at: new Date('2026-10-18T10:00:00.000Z') },
    { updated_at: new Date('2026-10-18T10:00:00.000Z') },
    { estado: 'PROCESADO' },
    { eliminado: true },
  ]) {
    const base = crearDb({ datos })
    const ia = iaSimulada((evidencia) => respuestaPara(evidencia), { alConsultar: () => Object.assign(base.fila, cambio) })
    await rechazo(preparar(base, solicitudPara(datos), { ia }), 'PIE_V2_CONCURRENCIA')
    assert.equal(ia.llamadas.length, 1)
    assert.equal(base.registro.lecturasDocumento, 2)
    sinEscrituras(base)
  }
})

// ═══ Servicio OpenAI del pie v2 (cliente simulado) y configuración ═══

const clienteSimulado = (respuestaTexto) => {
  const registro = { llamadas: [], opciones: [], cerrado: 0 }
  const eventos = [
    { type: 'response.created', response: { status: 'in_progress' } },
    { type: 'response.completed', response: { status: 'completed', model: 'gpt-6-astra', usage: SECRETOS.usage, output: [{ type: 'message', content: [{ type: 'output_text', text: respuestaTexto }] }] } },
  ]
  const iterador = async function* () { yield* eventos }
  return {
    registro,
    crearCliente: (config) => {
      registro.config = config
      return {
        responses: {
          create: (parametros, opciones) => {
            registro.llamadas.push(parametros)
            registro.opciones.push(opciones)
            return { withResponse: async () => ({ request_id: SECRETOS.requestId, data: Object.assign(iterador(), { controller: { abort: () => {} } }) }) }
          },
        },
        cerrar: async () => { registro.cerrado += 1 },
      }
    },
  }
}

test('solicitud OpenAI: schema estricto propio, store false, stream true, instrucciones y evidencia exacta', async () => {
  const evidencia = { version: 'PIE_V2_EVIDENCIA_IA_2', residuo: ['obs:0000000000000001'] }
  const respuesta = { estado: 'PARCIAL', requiereOperador: true, observaciones: [], ambiguedades: [] }
  const simulado = clienteSimulado(JSON.stringify(respuesta))
  const config = { apiKey: 'sk-falsa', model: OPENAI_PIE_V2_MODEL, reasoningEffort: 'high', maxOutputTokens: 30_000, timeoutMs: 600_000, transporteTimeoutMs: 660_000 }
  const resultado = await crearServicioInterpretacionPieV2IA({ obtenerConfig: () => config, crearCliente: simulado.crearCliente })
    .consultarIA({ datos: evidencia })
  assert.equal(simulado.registro.llamadas.length, 1)
  const [parametros] = simulado.registro.llamadas
  assert.deepEqual(parametros.text, { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_PIE_V2, strict: true, schema: ESQUEMA_RESPUESTA_IA_PIE_V2 } })
  assert.equal(parametros.text.format.schema, ESQUEMA_RESPUESTA_IA_PIE_V2)
  assert.deepEqual([parametros.store, parametros.stream, parametros.model, parametros.reasoning, parametros.max_output_tokens], [false, true, OPENAI_PIE_V2_MODEL, { effort: 'high' }, 30_000])
  assert.equal(parametros.instructions, INSTRUCCIONES_PIE_V2)
  assert.deepEqual(parametros.input, [{ role: 'user', content: [{ type: 'input_text', text: `Evidencia del pie:\n${JSON.stringify(evidencia)}` }] }])
  assert.ok(simulado.registro.opciones[0].signal)
  assert.deepEqual(resultado.respuesta, respuesta)
  assert.equal(simulado.registro.cerrado, 1)
  // Instrucciones: sólo el residuo, operador fijo, sin IDs locales ni proveedores.
  for (const fragmento of ['residuo', 'FIJAS', 'tributoSesId', 'tributosRolesID', 'identidad portable', 'PENDIENTE', 'ambiguedades', 'RESUELTO', 'requiereOperador false', 'conocimiento previo']) {
    assert.ok(INSTRUCCIONES_PIE_V2.includes(fragmento), fragmento)
  }
})

test('P7C-1F: el prompt explicita las formas válidas por rol y la localización de las dudas, sin reglas por proveedor', () => {
  for (const fragmento of [
    // Una decisión por id del residuo.
    'EXACTAMENTE una decisión por cada id del residuo',
    // Formas válidas (las mismas combinaciones que SES acepta como coherentes).
    'COMPONENTE de neto: rol "COMPONENTE"; concepto "NETO_GRAVADO", "NETO_NO_GRAVADO" o "EXENTO"',
    'COMPONENTE de IVA: rol "COMPONENTE"; concepto "IVA"; incluye []',
    'COMPONENTE tributario: rol "COMPONENTE"; concepto "TRIBUTO"; incluye []; alicuotaIva null; identidadTributaria OBLIGATORIA',
    'TOTAL: rol "TOTAL"; concepto "TOTAL_COMPROBANTE"; incluye []; alicuotaIva null; identidadTributaria null; operacion null',
    'CONTROL: rol "CONTROL"', 'operacion OBLIGATORIA',
    'INFORMATIVO: rol "INFORMATIVO"; concepto null; incluye []; alicuotaIva null; identidadTributaria null; operacion null',
    'PENDIENTE: rol "PENDIENTE"; concepto null; incluye []; alicuotaIva null; identidadTributaria null; operacion null',
    'Nunca pongas alicuotaIva fuera de un IVA componente, identidadTributaria fuera de un tributo componente ni operacion fuera de un control',
    // PARCIAL / requiereOperador resumen; las dudas se localizan.
    'no invalida las decisiones inequívocas de los otros ids', 'localizalo', 'ambiguedades con los ids afectados',
    'podés decidirla como TOTAL aunque otra observación tributaria siga pendiente',
    // Selección local ≠ duda semántica; nunca IDs locales.
    'no es una duda sobre la identidad portable', 'Nunca IDs locales',
  ]) {
    assert.ok(INSTRUCCIONES_PIE_V2.includes(fragmento), fragmento)
  }
  assert.doesNotMatch(INSTRUCCIONES_PIE_V2, /trafigura|nanni|globalterra|baidist|maxiconsumo|cuit|razon ?social|proveedorId/i)
})

test('configuración: modelo contextual, razonamiento high, límites de etapas y misma habilitación; no es una etapa', () => {
  assert.equal(OPENAI_PIE_V2_MODEL, OPENAI_CONTEXTUAL_MODEL)
  assert.equal(OPENAI_PIE_V2_REASONING_EFFORT, 'high')
  assert.deepEqual([OPENAI_PIE_V2_MAX_OUTPUT_TOKENS, OPENAI_PIE_V2_TIMEOUT_MS, OPENAI_PIE_V2_TRANSPORTE_TIMEOUT_MS],
    [OPENAI_ETAPAS_MAX_OUTPUT_TOKENS, OPENAI_ETAPAS_TIMEOUT_MS, OPENAI_ETAPAS_TRANSPORTE_TIMEOUT_MS])
  assert.equal(NOMBRE_ESQUEMA_PIE_V2, 'review_pie_v2_1')
  assert.deepEqual(ETAPAS_IA_REVIEW, ['COLUMNAS', 'CANTIDAD', 'ECONOMIA', 'PIE'])
  assert.equal(empresaHabilitadaParaIAPieV2(EMPRESA, { SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS: EMPRESA }), true)
  assert.equal(empresaHabilitadaParaIAPieV2(EMPRESA, {}), false)
})

// ═══ Estáticos: guarda compartida, sin PIE v1, sin escrituras ═══

test('estático: guarda compartida en iaContextualOperacion; sin etapa PIE v1 ni escrituras en el pie v2', async () => {
  const fuente = (ruta) => readFile(new URL(`../src/${ruta}`, import.meta.url), 'utf8')
  const operacion = await fuente('services/iaContextualOperacion.js')
  assert.match(operacion, /export const consultarIAConGuarda = async/)
  const revision = await fuente('services/revisionDocumentoComprasService.js')
  assert.doesNotMatch(revision, /const consultarIAConGuarda = async/)
  assert.match(revision, /consultarIAConGuarda,\n[\s\S]*?\} from '\.\/iaContextualOperacion\.js'/)
  // `responses.create(` es la llamada a OpenAI, no una escritura de base.
  const ESCRITURA = /(?<!responses)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(|\$executeRaw|\$queryRaw|\$transaction/
  for (const ruta of ['services/interpretacionPieV2IAService.js', 'services/preparacionRevisionPieV2Service.js', 'config/openaiPieV2Config.js']) {
    const codigo = await fuente(ruta)
    for (const [, modulo] of codigo.matchAll(/from '([^']+)'/g)) {
      assert.doesNotMatch(modulo, /interpretacionEtapasReview|verificacionEtapasReview|interpretacionIntegral|revisionDocumentoComprasService/, `${ruta}: ${modulo}`)
    }
    assert.doesNotMatch(codigo, /ESQUEMA_ETAPA_PIE|INSTRUCCIONES_ETAPA|ETAPAS_IA_REVIEW|tributosLogicosRespuestaPie|leerTributosLocalesIntegral|compras_tributos_mapeo_proveedor/, ruta)
    assert.doesNotMatch(codigo, ESCRITURA, ruta)
  }
})
