import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { escrituraPieV2Habilitada } from '../src/config/pieV2Config.js'
import { crearDocumentosComprasController } from '../src/controllers/documentosCompras.controller.js'
import { ERRORES_PIE_V2, PieV2Error } from '../src/domain/interpretacionPie/erroresPieV2.js'
import { prepararObservacionesPieV2 } from '../src/domain/interpretacionPie/observacionesPieV2.js'
import { proyectarPreparacionPieV2 } from '../src/domain/interpretacionPie/preparacionPieV2.js'
import { CatalogoTributarioNoDisponibleError } from '../src/services/catalogoTributarioEmpresaService.js'
import { crearConfirmacionRevisionDocumentoComprasService } from '../src/services/confirmacionRevisionDocumentoComprasService.js'
import {
  crearPreparacionInterpretacionPieV2,
  crearPreparacionRevisionPieV2,
} from '../src/services/preparacionRevisionPieV2Service.js'
import { crearRepoMappingTributario, crearRepoPerfiles } from './helpers/repositoriosPerfilEnMemoria.mjs'
import { USUARIO, documentoV2Base } from './helpers/pieV2Persistido.mjs'

// P7B-1 — POST /:id/pie-v2/preparar: huella vigente y P2 → P1 sin IA ni escrituras, con el armado
// read-only de P7B-0. Documentos, maestros y configuración SINTÉTICOS.

const DOCUMENTO_ID = '99999999-9999-4999-8999-999999999999'
const EMPRESA = '55555555-5555-4555-8555-555555555555'
const UPDATED_AT = new Date('2026-10-17T09:00:00.000Z')
const JSON_UPDATED_AT = new Date('2026-10-17T09:30:00.000Z')
const AHORA = new Date('2026-10-17T12:00:00.000Z')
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
  'PERC IIBB SJ': { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: null },
  TASA: { clase: 'TASA', impuesto: null, jurisdiccion: null },
})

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

// ── Decisiones ──
const DECISION = Object.freeze({ rol: 'COMPONENTE', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null })
const decisionPara = (etiqueta) => {
  if (etiqueta === 'SUBTOTAL') return { ...DECISION, concepto: 'NETO_GRAVADO' }
  if (etiqueta === 'IVA 21%') return { ...DECISION, concepto: 'IVA', alicuotaIva: '21.000000' }
  if (etiqueta === 'TOTAL') return { ...DECISION, rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE' }
  return { ...DECISION, concepto: 'TRIBUTO', identidadTributaria: structuredClone(IDENTIDADES[etiqueta]) }
}
const observaciones = (datos) => prepararObservacionesPieV2(datos.conceptosPieObservados).observaciones
const decisionesPara = (datos) => observaciones(datos).map(({ id, etiquetaImpresa }) => ({ id, decision: decisionPara(etiquetaImpresa) }))
const idDe = (datos, etiqueta) => observaciones(datos).find(({ etiquetaImpresa }) => etiquetaImpresa === etiqueta).id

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
// P7B-1 es la preparación determinística: pide NO_CONSULTAR (P7B-3 cubre la consulta automática).
const solicitudPara = (datos, { decisiones = decisionesPara(datos), resoluciones = [], ia = 'NO_CONSULTAR' } = {}) => ({
  revision: revisionPara(datos), decisiones, resolucionesTributariasOperador: resoluciones, ia,
})

// ── Base sólo lectura (toda escritura, transacción o SQL crudo falla y queda registrado) ──
const LECTURA = new Set(['findUnique', 'findFirst', 'findMany', 'count'])
const crearDb = ({ datos, cambioTrasPrimeraLectura = null, identidades = [IDENTIDAD_IIBB] }) => {
  const registro = { prohibidas: [], lecturasDocumento: 0, lecturasAntesDeHabilitar: 0 }
  const fila = { id: DOCUMENTO_ID, estado: 'PENDIENTE', updated_at: UPDATED_AT, json_updated_at: JSON_UPDATED_AT }
  const articulos = [
    { hfsql_articulos_id: 101, descripcion: 'Articulo uno', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
    { hfsql_articulos_id: 202, descripcion: 'Articulo dos', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
  ]
  const lecturas = {
    compras_documentos: {
      findUnique: async () => {
        registro.lecturasDocumento += 1
        if (fila.eliminado) return null
        const leida = { ...fila, datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2' }
        if (registro.lecturasDocumento === 1 && cambioTrasPrimeraLectura) Object.assign(fila, cambioTrasPrimeraLectura)
        return leida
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
      if (nombre === 'registro') return registro
      if (nombre === 'fila') return fila
      if (typeof nombre !== 'string' || nombre === 'then') return undefined
      if (nombre.startsWith('$')) return () => { registro.prohibidas.push(nombre); throw new Error(`ESCRITURA_PROHIBIDA ${nombre}`) }
      return modelo(nombre)
    },
  })
  return { db, registro, fila, lecturas, articulos }
}

const servicio = ({ entorno = ENTORNO, cargarCatalogoTributario = async () => CATALOGO(), llamadasCatalogo = null } = {}) => (
  crearPreparacionInterpretacionPieV2({
    escrituraPieV2: (empresaId) => escrituraPieV2Habilitada(empresaId, entorno),
    // Una IA que falla si alguien la consulta: P7B-1 nunca la llama.
    empresaHabilitadaIA: () => true,
    interpretacionIA: { consultarIA: async () => assert.fail('P7B-1 nunca consulta a la IA') },
    preparacion: crearPreparacionRevisionPieV2({
      ahora: () => AHORA,
      cargarTiposIva: async () => [],
      cargarCatalogoTributario: async (args) => { llamadasCatalogo?.push(args); return cargarCatalogoTributario(args) },
    }),
  })
)
const preparar = (db, payload, opciones = {}) => servicio(opciones)
  .prepararInterpretacionPieV2({ db, id: DOCUMENTO_ID, payload, empresaId: Object.hasOwn(opciones, 'empresaId') ? opciones.empresaId : EMPRESA, usuarioId: USUARIO })

const rechazo = async (promesa, codigo) => {
  try { await promesa } catch (error) {
    assert.ok(error instanceof PieV2Error, `se esperaba PieV2Error y llegó ${error?.name}: ${error?.message}`)
    assert.deepEqual([error.code, error.status, error.message], [codigo, ERRORES_PIE_V2[codigo].status, ERRORES_PIE_V2[codigo].mensaje])
    return error
  }
  assert.fail(`se esperaba ${codigo}`)
}
const sinEscrituras = ({ registro }) => assert.deepEqual(registro.prohibidas, [], 'ninguna escritura, transacción ni SQL crudo')

// ═══ 1–4. Contrato y habilitación ═══

test('1. payload exacto válido: respuesta cerrada con huella y documento público', async () => {
  const datos = await documentoBase()
  const base = crearDb({ datos })
  const { preparacion } = await preparar(base.db, solicitudPara(datos))
  assert.deepEqual(Object.keys(preparacion), [
    'version', 'persistido', 'documento', 'huellaInsumos', 'estado', 'motivosNoAplicable', 'ia', 'perfil', 'observaciones', 'decisionesPrecargables',
    'resolucionesTributariasPendientes', 'seleccionesTributariasSugeridas', 'verificacion', 'ambiguedades', 'compatibilidadV1',
    'aplicacionAutomatica', 'confirmable', 'confirmableAlAceptar',
  ])
  assert.deepEqual(preparacion.ia, { estado: 'NO_REQUERIDA', codigo: null, modelo: null, duracionMs: null })
  // Sin perfil aprendido del proveedor.
  assert.deepEqual(preparacion.perfil, { estado: 'SIN_PERFIL', referencia: null, aplicadas: [], sinResolver: [], noAplicadas: [] })
  assert.deepEqual([preparacion.version, preparacion.persistido], ['PIE_V2_PREPARACION_2', false])
  assert.deepEqual(preparacion.documento, { id: DOCUMENTO_ID, updatedAt: UPDATED_AT.toISOString() })
  assert.match(preparacion.huellaInsumos, /^[0-9a-f]{64}$/)
  assert.equal(base.registro.lecturasDocumento, 2, 'lectura del armado y segunda lectura de control')
  sinEscrituras(base)
})

test('2. campos faltantes, adicionales o mal formados → 400 PIE_V2_SOLICITUD_INVALIDA sin leer el documento', async () => {
  const datos = await documentoBase()
  const valida = solicitudPara(datos, { resoluciones: [{ id: idDe(datos, 'SUBTOTAL'), tributoSesId: 55, tributosRolesID: 2 }] })
  const variantes = [
    (s) => { delete s.revision }, (s) => { delete s.decisiones }, (s) => { delete s.resolucionesTributariasOperador },
    (s) => { s.extra = 1 }, (s) => { s.huellaInsumos = 'a'.repeat(64) }, (s) => { s.respuestaIA = {} },
    (s) => { s.revision = [] }, (s) => { s.revision = null }, (s) => { s.decisiones = {} },
    (s) => { s.decisiones[0].extra = 1 }, (s) => { s.decisiones[0].decision.origen = 'OPERADOR' },
    (s) => { s.decisiones[0].decision.explicacion = 'x' }, (s) => { s.decisiones[0].id = 'obs:XYZ' },
    (s) => { s.resolucionesTributariasOperador[0].tributoSesId = 0 }, (s) => { s.resolucionesTributariasOperador[0].extra = 1 },
    (s) => { delete s.ia }, (s) => { s.ia = 'SIEMPRE' }, (s) => { s.ia = null },
  ]
  for (const variar of variantes) {
    const solicitud = structuredClone(valida)
    variar(solicitud)
    const base = crearDb({ datos })
    await rechazo(preparar(base.db, solicitud), 'PIE_V2_SOLICITUD_INVALIDA')
    assert.equal(base.registro.lecturasDocumento, 0)
  }
  // `revision` inválida para el contrato compartido de confirmación.
  for (const variar of [(r) => { r.extra = 1 }, (r) => { delete r.tipoConfirmado }, (r) => { r.updatedAt = 'ayer' }, (r) => { r.articulosConfirmados = {} }]) {
    const solicitud = structuredClone(valida)
    variar(solicitud.revision)
    await rechazo(preparar(crearDb({ datos }).db, solicitud), 'PIE_V2_SOLICITUD_INVALIDA')
  }
  await rechazo(servicio().prepararInterpretacionPieV2({ db: crearDb({ datos }).db, id: 'no-uuid', payload: valida, empresaId: EMPRESA }), 'PIE_V2_SOLICITUD_INVALIDA')
})

test('3. revision con pieV2 o con salida de contingencia → rechazo cerrado', async () => {
  const datos = await documentoBase()
  const conPie = solicitudPara(datos)
  conPie.revision.pieV2 = { huellaInsumos: 'a'.repeat(64), decisiones: [], resolucionesTributariasOperador: [] }
  await rechazo(preparar(crearDb({ datos }).db, conPie), 'PIE_V2_SOLICITUD_INVALIDA')
  const contingencia = solicitudPara(datos)
  contingencia.revision.salidaRevision = { estado: 'CONTINGENCIA', motivosContingencia: ['DECISION_OPERADOR'] }
  await rechazo(preparar(crearDb({ datos }).db, contingencia), 'PIE_V2_CONTINGENCIA_NO_PERMITIDA')
})

test('4. bandera apagada: 403 antes de validar, leer el documento o cargar catálogos', async () => {
  const datos = await documentoBase()
  for (const opciones of [{ entorno: {} }, { entorno: { SES_PIE_V2_EMPRESAS_HABILITADAS: '' } }, { empresaId: '66666666-6666-4666-8666-666666666666' }, { empresaId: null }]) {
    const base = crearDb({ datos })
    const llamadasCatalogo = []
    await rechazo(preparar(base.db, { basura: true }, { ...opciones, llamadasCatalogo }), 'PIE_V2_NO_HABILITADO')
    assert.equal(base.registro.lecturasDocumento, 0)
    assert.deepEqual(llamadasCatalogo, [])
    sinEscrituras(base)
  }
})

// ═══ 5–10. Estados y proyección ═══

test('5. P2 no construible: 200 NO_APLICABLE, huella null y motivos cerrados de P2', async () => {
  const datos = { ...(await documentoBase()), verificacionDocumental: { confirmada: false } }
  const { preparacion } = await preparar(crearDb({ datos }).db, solicitudPara(datos))
  assert.deepEqual([preparacion.estado, preparacion.huellaInsumos, preparacion.confirmable], ['NO_APLICABLE', null, false])
  assert.deepEqual(preparacion.motivosNoAplicable, [{ codigo: 'VERIFICACION_DOCUMENTAL_NO_CONFIRMADA', numeroLinea: null }])
  assert.deepEqual(preparacion.observaciones, [])
})

test('6. sin decisiones materiales: REQUIERE_OPERADOR; ninguna decisión inventada', async () => {
  const datos = await documentoBase()
  const { preparacion } = await preparar(crearDb({ datos }).db, solicitudPara(datos, { decisiones: [] }))
  assert.equal(preparacion.estado, 'REQUIERE_OPERADOR')
  assert.match(preparacion.huellaInsumos, /^[0-9a-f]{64}$/)
  for (const observacion of preparacion.observaciones.filter(({ material }) => material)) {
    assert.deepEqual([observacion.decision, observacion.procedencia, observacion.requiereAtencion], [null, null, true])
    assert.ok(observacion.motivos.includes('OBSERVACION_SIN_DECISION'))
  }
  assert.equal(preparacion.verificacion.estado, 'CON_PENDIENTES')
})

test('7. todas las decisiones humanas válidas: LISTA_PARA_CONFIRMAR y confirmable', async () => {
  const datos = await documentoBase()
  const { preparacion } = await preparar(crearDb({ datos }).db, solicitudPara(datos))
  assert.deepEqual([preparacion.estado, preparacion.confirmable, preparacion.verificacion.estado], ['LISTA_PARA_CONFIRMAR', true, 'VERIFICADA'])
  for (const observacion of preparacion.observaciones) {
    assert.equal(observacion.procedencia, 'OPERADOR')
    assert.equal(observacion.requiereAtencion, false)
    assert.equal(Object.hasOwn(observacion.decision, 'origen'), false)
  }
  assert.equal(preparacion.compatibilidadV1.materializada, true)
})

test('8. TASA e IIBB sin jurisdicción: selección local pendiente, nunca sugerida automáticamente', async () => {
  for (const etiqueta of ['TASA', 'PERC IIBB SJ']) {
    const datos = await documentoConTributo(etiqueta)
    const { preparacion } = await preparar(crearDb({ datos }).db, solicitudPara(datos))
    assert.equal(preparacion.estado, 'REQUIERE_OPERADOR', etiqueta)
    assert.deepEqual(preparacion.seleccionesTributariasSugeridas, [], etiqueta)
    assert.deepEqual(preparacion.resolucionesTributariasPendientes, [
      { id: idDe(datos, etiqueta), identidadTributaria: IDENTIDADES[etiqueta], motivo: 'IDENTIDAD_SUBESPECIFICADA' },
    ])
    // La decisión semántica es del operador y válida: lo pendiente es sólo la elección local.
    const tributo = preparacion.observaciones.find(({ id }) => id === idDe(datos, etiqueta))
    assert.deepEqual([tributo.procedencia, tributo.decisionValida, tributo.motivos], ['OPERADOR', true, ['TRIBUTO_IDENTIDAD_SUBESPECIFICADA']])
  }
  // Una identidad semántica pendiente (sin decisión del operador) no es una selección local pendiente.
  const datos = await documentoConTributo('TASA')
  const sinTributo = decisionesPara(datos).filter(({ id }) => id !== idDe(datos, 'TASA'))
  const { preparacion } = await preparar(crearDb({ datos }).db, solicitudPara(datos, { decisiones: sinTributo }))
  assert.deepEqual(preparacion.resolucionesTributariasPendientes, [])
  assert.ok(preparacion.observaciones.find(({ id }) => id === idDe(datos, 'TASA')).motivos.includes('OBSERVACION_SIN_DECISION'))
})

test('9. configuración unívoca: selección sugerida y no confirmada; una selección explícita no se sugiere', async () => {
  const datos = await documentoConTributo('PERC IIBB')
  const { preparacion } = await preparar(crearDb({ datos }).db, solicitudPara(datos))
  assert.equal(preparacion.estado, 'LISTA_PARA_CONFIRMAR')
  assert.deepEqual(preparacion.seleccionesTributariasSugeridas, [{ id: idDe(datos, 'PERC IIBB'), tributoSesId: 55, tributosRolesID: 2, confirmada: false }])
  assert.deepEqual(preparacion.resolucionesTributariasPendientes, [])
  const explicita = await preparar(crearDb({ datos }).db, solicitudPara(datos, {
    resoluciones: [{ id: idDe(datos, 'PERC IIBB'), tributoSesId: 56, tributosRolesID: 2 }],
  }))
  assert.deepEqual(explicita.preparacion.seleccionesTributariasSugeridas, [])
})

test('10. incoherencia y pendiente proyectados desde el endpoint; contradicción y ambigüedad desde la proyección', async () => {
  const datos = await documentoBase()
  const dosTotales = decisionesPara(datos).map((item) => (item.decision.concepto === 'NETO_GRAVADO'
    ? { ...item, decision: { ...DECISION, rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE' } } : item))
  const { preparacion } = await preparar(crearDb({ datos }).db, solicitudPara(datos, { decisiones: dosTotales }))
  assert.deepEqual([preparacion.estado, preparacion.verificacion.estado], ['REQUIERE_OPERADOR', 'NO_APLICABLE'])
  const incoherencia = preparacion.verificacion.incoherencias.find(({ codigo }) => codigo === 'TOTAL_ANCLA')
  assert.deepEqual(Object.keys(incoherencia), ['codigo', 'mensaje', 'ids'])
  for (const id of incoherencia.ids) {
    const observacion = preparacion.observaciones.find((item) => item.id === id)
    assert.deepEqual([observacion.requiereAtencion, observacion.motivos.includes('TOTAL_ANCLA')], [true, true])
  }
  // Contradicciones y ambigüedades sólo surgen con IA (fuera de P7B-1): la proyección pura las expone.
  const observacion = { id: 'obs:0000000000000001', orden: 1, etiquetaImpresa: 'X', valorImpreso: '1', valorNumerico: '1.000000', material: true, decision: { ...DECISION, rol: 'INFORMATIVO', origen: 'OPERADOR' }, decisionValida: true, verificacion: null }
  const resultado = {
    apto: true, huellaInsumos: 'b'.repeat(64), observaciones: [observacion], tributosGlobales: [], seleccionesTributarias: [],
    ambiguedades: [{ ids: [observacion.id], descripcion: 'dos lecturas posibles' }],
    verificacionV2: { estado: 'CON_PENDIENTES', incoherencias: [], pendientes: [{ codigo: 'AMBIGUEDAD_IA', mensaje: 'x', ids: [observacion.id] }], contradicciones: [{ codigo: 'PROPUESTA_DIFIERE_DE_OPERADOR', mensaje: 'y', ids: [observacion.id] }], advertencias: [] },
    compatibilidadV1: { materializada: false, resolucionesPieFactura: null, motivos: [{ codigo: 'V2_NO_VERIFICADA', claveConcepto: null, id: null }] },
  }
  const proyectada = proyectarPreparacionPieV2({ documento: { id: DOCUMENTO_ID, updatedAt: UPDATED_AT.toISOString() }, construccion: { construible: true }, resultado })
  assert.equal(proyectada.estado, 'REQUIERE_OPERADOR')
  assert.deepEqual(proyectada.observaciones[0].motivos, ['AMBIGUEDAD_IA', 'PROPUESTA_DIFIERE_DE_OPERADOR', 'AMBIGUEDAD'])
  assert.deepEqual(proyectada.ambiguedades, resultado.ambiguedades)
  assert.deepEqual(proyectada.compatibilidadV1, { materializada: false, motivos: resultado.compatibilidadV1.motivos })
})

// ═══ 11–13. Concurrencia (segunda lectura) ═══

test('11–13. cambio de json_updated_at, de updated_at, procesado o eliminado durante la preparación → 409 PIE_V2_CONCURRENCIA', async () => {
  const datos = await documentoBase()
  for (const cambio of [
    { json_updated_at: new Date('2026-10-17T10:00:00.000Z') },
    { updated_at: new Date('2026-10-17T10:00:00.000Z') },
    { estado: 'PROCESADO' },
    { eliminado: true },
  ]) {
    const base = crearDb({ datos, cambioTrasPrimeraLectura: cambio })
    await rechazo(preparar(base.db, solicitudPara(datos)), 'PIE_V2_CONCURRENCIA')
    assert.equal(base.registro.lecturasDocumento, 2)
    sinEscrituras(base)
  }
  // Versión del payload ya desactualizada al leer: el mismo código cerrado.
  const desactualizada = solicitudPara(datos)
  desactualizada.revision.updatedAt = '2026-10-16T00:00:00.000Z'
  await rechazo(preparar(crearDb({ datos }).db, desactualizada), 'PIE_V2_CONCURRENCIA')
  // Documento procesado o inexistente desde el inicio: códigos cerrados propios.
  const procesado = crearDb({ datos })
  procesado.fila.estado = 'PROCESADO'
  await rechazo(preparar(procesado.db, solicitudPara(datos)), 'PIE_V2_DOCUMENTO_NO_REVISABLE')
  const inexistente = crearDb({ datos })
  inexistente.fila.eliminado = true
  await rechazo(preparar(inexistente.db, solicitudPara(datos)), 'PIE_V2_DOCUMENTO_NO_ENCONTRADO')
})

// ═══ 14. Huella → R2 ═══

test('14. la huella devuelta confirma por R2 con el mismo revision (sugerencias enviadas como resoluciones explícitas)', async () => {
  const datos = await documentoConTributo('PERC IIBB')
  const solicitud = solicitudPara(datos)
  const { preparacion } = await preparar(crearDb({ datos }).db, solicitud)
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
  const r2 = crearConfirmacionRevisionDocumentoComprasService({
    ahora: () => AHORA, cargarTiposIva: async () => [], cargarCatalogoTributario: async () => CATALOGO(),
    aprendizajePerfil: { aprender: async () => ({ estado: 'NO_APRENDIBLE' }) },
    escrituraPieV2: (empresaId) => escrituraPieV2Habilitada(empresaId, ENTORNO),
  })
  const resoluciones = preparacion.seleccionesTributariasSugeridas.map(({ id, tributoSesId, tributosRolesID }) => ({ id, tributoSesId, tributosRolesID }))
  await r2.confirmarRevision({
    db: { ...tx, $transaction: async (callback) => callback(tx) },
    id: DOCUMENTO_ID, usuarioId: USUARIO, empresaId: EMPRESA,
    payload: { ...solicitud.revision, pieV2: { huellaInsumos: preparacion.huellaInsumos, decisiones: solicitud.decisiones, resolucionesTributariasOperador: resoluciones } },
  })
  const { resultado } = escrituras[0].data.datos_json.interpretacionPieV2.vigente
  assert.equal(resultado.huellaInsumos, preparacion.huellaInsumos)
  assert.deepEqual(resultado.tributosGlobales.map(({ fuente, tributoSesId }) => [fuente, tributoSesId]), [['OPERADOR', 55]], 'lo que vio el operador')
})

// ═══ 15–16. Sin escrituras ni datos internos ═══

test('15. sin escrituras, transacciones ni IA (dinámico y estático)', async () => {
  const datos = await documentoConTributo('PERC IIBB')
  const base = crearDb({ datos })
  await preparar(base.db, solicitudPara(datos))
  sinEscrituras(base)
  const ESCRITURA = /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(|\$executeRaw|\$queryRaw|\$transaction|FOR (UPDATE|SHARE)/
  for (const ruta of ['../src/services/preparacionRevisionPieV2Service.js', '../src/domain/interpretacionPie/preparacionPieV2.js']) {
    const fuente = await readFile(new URL(ruta, import.meta.url), 'utf8')
    assert.doesNotMatch(fuente, ESCRITURA, ruta)
    // Desde P7B-3 la preparación puede usar la IA PROPIA del pie v2; nunca la etapa PIE v1, la
    // integral, la económica, perfiles ni aprendizaje.
    for (const [, modulo] of fuente.matchAll(/from '([^']+)'/g)) {
      assert.doesNotMatch(modulo, /interpretacion(Integral|Contextual|Economica|Etapas)|verificacionEtapas|perfilInterpretacion|aprendizaje/i, `${ruta}: ${modulo}`)
    }
  }
})

test('16. la respuesta pública no expone versión interna, plan de efectos, configuración, catálogo ni mappings', async () => {
  const datos = await documentoConTributo('PERC IIBB')
  const { preparacion } = await preparar(crearDb({ datos }).db, solicitudPara(datos))
  const texto = JSON.stringify(preparacion)
  for (const prohibido of ['json_updated_at', 'jsonUpdatedAt', 'versionDatos', 'versionLeida', 'planEfectos', 'configuracionTributos',
    'catalogoTributario', 'origenConfiguracion', 'IDENTIDAD_EMPRESA', 'DESTINO_EMPRESA', '"configuracion"', 'mapeo', 'resolucionesPieFactura',
    JSON_UPDATED_AT.toISOString(), '30715770810', 'proveedor']) {
    assert.equal(texto.includes(prohibido), false, prohibido)
  }
})

// ═══ Errores de catálogo y configuración; 17. Controlador y ruta ═══

const respuestaHttp = () => {
  const res = { statusCode: 200, cuerpo: null }
  res.status = (codigo) => { res.statusCode = codigo; return res }
  res.json = (cuerpo) => { res.cuerpo = cuerpo; return res }
  return res
}
const requestPara = (body) => ({
  prismaEmpresa: { marca: 'prisma-empresa' }, params: { id: DOCUMENTO_ID }, body, auth: { usuarioId: USUARIO },
  contextoEmpresa: { empresaId: EMPRESA, windevApiUrl: 'http://windev.test', postgresDatabase: 'empresa_test' },
})

test('17. controlador: pasa empresa, usuario, Prisma y windev; ruta registrada junto a descartar', async () => {
  const llamadas = []
  const controller = crearDocumentosComprasController({
    preparacionPieV2Service: { prepararInterpretacionPieV2: async (args) => { llamadas.push(args); return { preparacion: { estado: 'X' } } } },
  })
  const req = requestPara({ a: 1 })
  const res = respuestaHttp()
  await controller.prepararInterpretacionPieV2(req, res, (error) => assert.fail(String(error)))
  assert.deepEqual(llamadas[0], {
    db: req.prismaEmpresa, id: DOCUMENTO_ID, payload: req.body, windevApiUrl: 'http://windev.test', empresaId: EMPRESA, usuarioId: USUARIO,
  })
  assert.deepEqual(res.cuerpo, { ok: true, preparacion: { estado: 'X' } })
  const rutas = await readFile(new URL('../src/routes/documentosCompras.routes.js', import.meta.url), 'utf8')
  assert.match(rutas, /router\.post\('\/:id\/pie-v2\/preparar', prepararInterpretacionPieV2\)/)
  assert.ok(rutas.indexOf("'/:id/pie-v2/preparar'") < rutas.indexOf("router.get('/:id'"))
})

test('errores HTTP cerrados: 403, 409 de concurrencia y de configuración, y el 503 del catálogo', async () => {
  const datos = await documentoBase()
  const casos = [
    [servicio({ entorno: {} }), crearDb({ datos }), 403, 'PIE_V2_NO_HABILITADO'],
    [servicio(), crearDb({ datos, cambioTrasPrimeraLectura: { json_updated_at: new Date('2026-10-17T10:00:00.000Z') } }), 409, 'PIE_V2_CONCURRENCIA'],
    [servicio(), crearDb({ datos, identidades: [IDENTIDAD_IIBB, { ...IDENTIDAD_IIBB, id: 10 }] }), 409, 'CONFIGURACION_TRIBUTARIA_INVALIDA'],
  ]
  for (const [preparacionPieV2Service, base, status, code] of casos) {
    const controller = crearDocumentosComprasController({ preparacionPieV2Service })
    const req = requestPara(solicitudPara(datos))
    req.prismaEmpresa = base.db
    const res = respuestaHttp()
    await controller.prepararInterpretacionPieV2(req, res, (error) => assert.fail(`no debe llegar al middleware genérico: ${error}`))
    assert.deepEqual([res.statusCode, res.cuerpo.ok, res.cuerpo.code], [status, false, code])
    assert.doesNotMatch(res.cuerpo.error, /\d{3,}|AR-|30715770810/)
    sinEscrituras(base)
  }
  const caido = crearDocumentosComprasController({
    preparacionPieV2Service: servicio({ cargarCatalogoTributario: async () => { throw new CatalogoTributarioNoDisponibleError() } }),
  })
  const req = requestPara(solicitudPara(datos))
  const base = crearDb({ datos })
  req.prismaEmpresa = base.db
  const res = respuestaHttp()
  await caido.prepararInterpretacionPieV2(req, res, (error) => assert.fail(String(error)))
  assert.deepEqual([res.statusCode, res.cuerpo], [503, { ok: false, error: new CatalogoTributarioNoDisponibleError().message }])
  assert.equal(base.registro.lecturasDocumento, 0, 'el catálogo falla antes de leer el documento')
})

test('rechazos del armado con mensaje fijo: nunca exponen la evidencia del documento', async () => {
  const datos = await documentoBase()
  const sinArticulos = solicitudPara(datos)
  sinArticulos.revision.articulosConfirmados = sinArticulos.revision.articulosConfirmados.slice(0, 1)
  const error = await rechazo(preparar(crearDb({ datos }).db, sinArticulos), 'PIE_V2_SOLICITUD_INVALIDA')
  assert.doesNotMatch(error.message, /artículo|Combustible|COMB-001/)
})
