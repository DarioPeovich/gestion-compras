import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  crearTributoContingencia, seleccionarRolContingencia, seleccionarTributoContingencia, tributosIngresoContingencia,
} from '../../frontend/src/components/comprobantes/nuevoComprobanteContingencia.js'
import {
  CLAVE_TOTAL_COMPROBANTE, MOTIVO_REVISION_LABORATORIO_2, RevisionLabo2Error, confirmacionesCompletas, confirmacionesIniciales,
  construirPayloadConfirmacionLabo2, decisionesTributosPersistidas, proveedorPersistido, resolucionesPieConfirmadas,
  revisadoEnLaboratorio2Persistido, totalImpresoDelDocumento,
} from '../../frontend/src/components/labo2/revisionLabo2Persistencia.js'
import { crearRegistrarComprobante } from '../src/controllers/comprobantes.controller.js'
import { adaptarOcrLivianoADocumentoV2 } from '../src/domain/ocrLiviano/adaptadorDocumentoComprasV2.js'
import { cargarCatalogoTributarioEmpresa } from '../src/services/catalogoTributarioEmpresaService.js'
import { crearConfirmacionRevisionDocumentoComprasService } from '../src/services/confirmacionRevisionDocumentoComprasService.js'
import { invalidarConfirmacionDocumental } from '../src/services/invalidacionConfirmacionDocumentalService.js'
import { estadoSalidaDocumentoCompras } from '../src/services/listoParaRegistrarDocumentoComprasService.js'
import {
  MOTIVOS_CONTINGENCIA, resultadoRevisionValido, revisadoEnLaboratorio2, revisionEnContingencia,
} from '../src/utils/resultadoRevision.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'

// Persistencia de la revisión de Laboratorio 2 con el mecanismo existente de confirmación (salida CONTINGENCIA con el motivo
// LABORATORIO_2), reanudación y registro con el documento asociado. Sin OpenAI, sin base real y sin red: las escrituras ocurren sólo
// en dobles de prueba.

const DOC = '33333333-3333-4333-8333-333333333333'
const USUARIO = '22222222-2222-4222-8222-222222222222'
const T0 = new Date('2026-11-17T10:00:00.000Z')
const PROVEEDOR_ID = 7
const ARTICULO = 105
const CLAVE_PERCEPCION = 'totalesExtraidos.tributosTotalesExtraidos:0'
const CATALOGO = {
  tributos: [{ tributosSubTablaID: 31, tributosTablaID: 2, tributoNombre: 'Tributo sintético A', tributoNombreAbrev: 'TSA', tributoAfipId: 2, tributoTablaDescripcion: 'Sintéticos' }],
  roles: [{ tributosRolesID: 2, nombre: 'Rol sintético' }],
}
const TIPO = { id: 1, descripcion: 'Factura Compra A', descrip_abrev: 'FacCmp_A', cbte_fiscal: true }

const celda = (valor, valorDecimal = null) => ({ valor, valorDecimal })
const conceptoPie = (orden, etiqueta, valor, clase, alicuota = null) => ({ orden, etiqueta, valor, valorDecimal: valor, clase, alicuota })
// Documento OCR liviano sintético: un artículo, una percepción y un total impreso (1.000 + 210 IVA + 50 percepción = 1.260).
const documentoOcr = ({ conTotal = true } = {}) => adaptarOcrLivianoADocumentoV2({
  version: 'OCR_LIVIANO_2',
  proveedor: { razonSocial: 'Proveedor de Prueba S.A.', cuit: '30-71577081-0' },
  comprobante: { categoria: 'FACTURA', letra: 'A', puntoVenta: '0002', numero: '00086372', fechaEmision: '08/09/2026', moneda: null },
  columnas: [{ orden: 1, encabezado: 'CODIGO', grupo: null }, { orden: 2, encabezado: 'DESCRIPCION', grupo: null }, { orden: 3, encabezado: 'CANTIDAD', grupo: null }],
  renglones: [{
    numeroLinea: 1, tipoLinea: 'ARTICULO', codigo: '0012', descripcion: 'AGUA BIDON', unidad: null, cantidad: celda('10,00', '10.00'),
    celdas: [{ orden: 1, ...celda('0012') }, { orden: 2, ...celda('AGUA BIDON') }, { orden: 3, ...celda('10,00', '10.00') }],
  }],
  pie: { conceptos: [
    conceptoPie(1, 'SUBTOTAL', '1000.00', 'SUBTOTAL'),
    conceptoPie(2, 'I.V.A. 21.00 %', '210.00', 'IVA', '21.00 %'),
    conceptoPie(3, 'PERCEPCION IIBB', '50.00', 'PERCEPCION'),
    ...(conTotal ? [conceptoPie(4, 'TOTAL', '1260.00', 'TOTAL')] : []),
  ] },
  advertencias: [],
})

// DTO mínimo de NuevoComprobante (lo que el Review de Laboratorio 2 le entrega a la persistencia) y fuente de la ejecución guardada.
const dto = (decisiones = null) => {
  let tributo = { ...crearTributoContingencia('1'), claveConcepto: CLAVE_PERCEPCION, importe: 50 }
  if (decisiones != null) {
    tributo = seleccionarTributoContingencia(tributo, CATALOGO, decisiones.tributoSesId)
    tributo = seleccionarRolContingencia(tributo, CATALOGO, decisiones.tributosRolesID)
  }
  return {
    proveedor: { proveedorId: PROVEEDOR_ID },
    tipo: { categoria: 'Factura', tipoId: '1', ficha: TIPO },
    formulario: { tributosAdicionales: [tributo] },
  }
}
const fuente = (articuloId = ARTICULO) => ({ entrada: { conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: articuloId, maestro: { esCombustible: false } }] } } })
const todas = () => ({ tipo: true, proveedor: true, total: true })

// Estado del documento y del aprendizaje de matching en memoria; las transacciones sólo comprometen si terminan bien.
const crearEntorno = (datosIniciales, { mapeos = [], articulos = [ARTICULO, 106] } = {}) => {
  const estado = { datos: structuredClone(datosIniciales), updatedAt: T0, jsonUpdatedAt: T0, proveedorId: null, estado: 'PENDIENTE', mapeos: [...mapeos], escrituras: [] }
  const intentos = []
  const prohibido = (nombre) => async () => { intentos.push(nombre); throw new Error(`escritura prohibida: ${nombre}`) }
  const maestros = articulos.map((id) => ({ hfsql_articulos_id: id, descripcion: `Artículo SES ${id}`, imp_interno_monto: '0.000000', alicuota_iva: '21.00', extra: { es_combustible: false } }))
  const mapeo = (modelo) => ({
    findFirst: async ({ where }) => estado.mapeos.find((fila) => fila.modelo === modelo
      && Object.entries(where).every(([clave, valor]) => fila.clave[clave] === valor)) ?? null,
    create: async ({ data }) => { const fila = { id: BigInt(estado.mapeos.length + 1), modelo, clave: data, hfsql_articulos_id: data.hfsql_articulos_id }; estado.mapeos.push(fila); return fila },
    update: async ({ data, where }) => { const fila = estado.mapeos.find((actual) => actual.id === where.id); Object.assign(fila, { hfsql_articulos_id: data.hfsql_articulos_id }); return fila },
  })
  const db = {
    compras_articulos_cache: { findMany: async ({ where }) => maestros.filter((m) => where.hfsql_articulos_id.in.includes(m.hfsql_articulos_id)) },
    compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 1 }) },
    $transaction: async (callback) => {
      const copia = structuredClone({ ...estado, mapeos: estado.mapeos.map((fila) => ({ ...fila, id: String(fila.id) })) })
      const antesMapeos = estado.mapeos.map((fila) => ({ ...fila }))
      const tx = {
        compras_documentos: {
          findUnique: async () => ({ id: DOC, estado: estado.estado, datos_json: structuredClone(estado.datos), json_schema_version: 'compras_documento_v2', updated_at: estado.updatedAt, json_updated_at: estado.jsonUpdatedAt }),
          updateMany: async ({ where, data }) => {
            if (where.updated_at.getTime() !== estado.updatedAt.getTime()) return { count: 0 }
            estado.datos = structuredClone(data.datos_json); estado.proveedorId = data.proveedor_id; estado.updatedAt = data.updated_at; estado.jsonUpdatedAt = data.json_updated_at
            estado.escrituras.push('documento')
            return { count: 1 }
          },
        },
        compras_comprobantes_tipo: { findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A' }) },
        compras_proveedores: { findFirst: async () => ({ id: PROVEEDOR_ID, cuit: '30715770810' }), update: prohibido('proveedor.update') },
        compras_articulos_cache: db.compras_articulos_cache,
        compras_interpretacion_economica_proveedor: { findMany: async () => [], create: prohibido('regla.create'), upsert: prohibido('regla.upsert') },
        compras_perfil_interpretacion_factura: { findFirst: async () => null, create: prohibido('perfil.create'), upsert: prohibido('perfil.upsert'), update: prohibido('perfil.update') },
        compras_tributos_mapeo_proveedor: { findUnique: async () => null, upsert: prohibido('mapeoTributario.upsert') },
        compras_articulos_mapeo_codigo_proveedor: mapeo('codigo'),
        compras_articulos_mapeo_descripcion_proveedor: mapeo('descripcion'),
        compras_comprobantes: { findFirst: async () => null },
        compras_remitos: { findUnique: async () => null },
      }
      try { return await callback(tx) } catch (error) {
        Object.assign(estado, { datos: copia.datos, updatedAt: copia.updatedAt, jsonUpdatedAt: copia.jsonUpdatedAt, proveedorId: copia.proveedorId, escrituras: copia.escrituras })
        estado.mapeos.splice(0, estado.mapeos.length, ...antesMapeos)
        throw error
      }
    },
  }
  return { estado, db, intentos }
}

let reloj = 0
const confirmar = async ({ entorno, payload }) => {
  const aprendizajes = []
  const catalogos = []
  const resultado = await crearConfirmacionRevisionDocumentoComprasService({
    ahora: () => new Date(T0.getTime() + (++reloj) * 60_000),
    cargarTiposIva: async () => [{ ivaTiposID: 5, alicuota: 21, descripcion: 'IVA 21%' }],
    aprendizajePerfil: { aprender: async (args) => { aprendizajes.push(args) } },
    cargarCatalogoTributario: async (args) => { catalogos.push(args); return { tributos: new Set([31]), roles: new Set([1, 2]) } },
  }).confirmarRevision({ db: entorno.db, id: DOC, usuarioId: USUARIO, payload })
  return { resultado, aprendizajes, catalogos }
}
const revisionActual = (entorno) => ({ documento: { updatedAt: entorno.estado.updatedAt.toISOString() }, datos: structuredClone(entorno.estado.datos) })
const payloadDe = ({ entorno, decisiones = { tributoSesId: '31', tributosRolesID: '2' }, articuloId = ARTICULO, confirmaciones = todas() }) => (
  construirPayloadConfirmacionLabo2({ revision: revisionActual(entorno), dto: dto(decisiones), fuente: fuente(articuloId), confirmaciones })
)

// ═════════════ 1. identificación del origen ═════════════
test('LABORATORIO_2 es un motivo válido del contrato existente y sólo identifica el origen', () => {
  assert.ok(MOTIVOS_CONTINGENCIA.includes('LABORATORIO_2'))
  const valido = (motivos) => ({ version: 1, estado: 'CONTINGENCIA', confirmadoPorOperador: true, motivosContingencia: motivos })
  assert.equal(resultadoRevisionValido(valido(['LABORATORIO_2'])), true)
  assert.equal(resultadoRevisionValido(valido(['DECISION_OPERADOR'])), true)
  assert.equal(resultadoRevisionValido(valido(['OTRO'])), false)
  assert.equal(resultadoRevisionValido(valido([])), false, 'CONTINGENCIA sigue exigiendo un motivo')
  assert.equal(resultadoRevisionValido({ ...valido(['LABORATORIO_2']), extra: 1 }), false, 'la forma exacta no cambia')
  const ficticio = (motivos) => ({ resultadoRevision: valido(motivos) })
  assert.equal(revisadoEnLaboratorio2(ficticio(['LABORATORIO_2'])), true)
  assert.equal(revisadoEnLaboratorio2(ficticio(['DECISION_OPERADOR'])), false, 'una contingencia del Wizard V2 no se identifica como Laboratorio 2')
  assert.equal(revisadoEnLaboratorio2(ficticio(['IA_PARCIAL'])), false)
  assert.equal(revisadoEnLaboratorio2({ resultadoRevision: { version: 1, estado: 'RESUELTO', confirmadoPorOperador: true, motivosContingencia: [] } }), false)
  assert.equal(revisadoEnLaboratorio2({}), false)
  assert.equal(revisadoEnLaboratorio2Persistido(ficticio(['LABORATORIO_2'])), true)
  assert.equal(revisadoEnLaboratorio2Persistido(ficticio(['IA_NO_HABILITADA'])), false)
  assert.equal(MOTIVO_REVISION_LABORATORIO_2, 'LABORATORIO_2')
})

// ═════════════ 2-3. confirmación explícita y persistencia ═════════════
test('sin las tres confirmaciones explícitas no se construye ninguna confirmación', () => {
  const entorno = crearEntorno(documentoOcr())
  assert.equal(confirmacionesCompletas(confirmacionesIniciales()), false)
  for (const falta of ['tipo', 'proveedor', 'total']) {
    assert.throws(() => payloadDe({ entorno, confirmaciones: { ...todas(), [falta]: false } }), RevisionLabo2Error)
  }
  assert.equal(confirmacionesCompletas(todas()), true)
  // Sin un total impreso único el total no se puede confirmar ni se inventa uno calculado.
  const sinTotal = crearEntorno(documentoOcr({ conTotal: false }))
  assert.equal(totalImpresoDelDocumento(sinTotal.estado.datos), null)
  assert.throws(() => payloadDe({ entorno: sinTotal }), /total impreso único/)
  assert.equal(totalImpresoDelDocumento(entornoDatos()), '1260.00')
})
const entornoDatos = () => documentoOcr()

test('persiste tipo, proveedor, total, matching y tributos con CONTINGENCIA/LABORATORIO_2 sin economía ni aprendizaje económico', async () => {
  const entorno = crearEntorno(documentoOcr())
  const { payload, noPersistidos } = payloadDe({ entorno })
  assert.deepEqual(noPersistidos, [])
  assert.deepEqual(payload.salidaRevision, { estado: 'CONTINGENCIA', motivosContingencia: ['LABORATORIO_2'] })
  assert.equal(payload.articulosConfirmados[0].resolucionCantidad, null, 'la cantidad no se confirma en Review: la aporta Laboratorio 2')
  const { resultado, aprendizajes } = await confirmar({ entorno, payload })
  assert.deepEqual(entorno.intentos, [], 'sin reglas, perfiles ni mapeos tributarios')
  assert.equal(aprendizajes.length, 0, 'no se aprende perfil económico')
  const persistido = entorno.estado.datos
  assert.deepEqual(persistido.resultadoRevision, { version: 1, estado: 'CONTINGENCIA', confirmadoPorOperador: true, motivosContingencia: ['LABORATORIO_2'] })
  assert.equal(persistido.tipoDocumento.codigoSesResuelto, 'FacCmp_A')
  assert.deepEqual(persistido.proveedorResuelto, { estado: 'RESUELTO', proveedorId: PROVEEDOR_ID })
  assert.equal(entorno.estado.proveedorId, PROVEEDOR_ID)
  assert.deepEqual(persistido.lineas[0].resolucionArticulo.articuloId, ARTICULO)
  assert.equal(persistido.lineas[0].resolucionArticulo.estado, 'RESUELTO')
  assert.equal(Object.hasOwn(persistido.lineas[0], 'resolucionEconomica'), false)
  assert.equal(Object.hasOwn(persistido, 'interpretacionEconomicaConfirmada'), false)
  assert.equal(totalImpresoDelDocumento(persistido), '1260.00')
  const total = persistido.resolucionesPieFactura.find((r) => r.claveConcepto === CLAVE_TOTAL_COMPROBANTE)
  assert.deepEqual(total, { claveConcepto: CLAVE_TOTAL_COMPROBANTE, tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null })
  assert.deepEqual(persistido.resolucionesPieFactura.find((r) => r.claveConcepto === CLAVE_PERCEPCION),
    { claveConcepto: CLAVE_PERCEPCION, tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 31, tributosRolesID: 2 })
  assert.doesNotThrow(() => validarDocumentoCompras({ datos: persistido, jsonSchemaVersion: 'compras_documento_v2' }))
  assert.deepEqual([resultado.documento.listoParaRegistrar, resultado.documento.listoParaCompletarEnIngreso], [false, true])
  assert.deepEqual(estadoSalidaDocumentoCompras({ jsonSchemaVersion: 'compras_documento_v2', datos: persistido }), { listoParaRegistrar: false, listoParaCompletarEnIngreso: true })
  assert.equal(revisadoEnLaboratorio2(persistido), true)
  // El matching confirmado sí se aprende (decisión aprobada); es el mismo mecanismo de siempre, sin reglas económicas.
  assert.equal(entorno.estado.mapeos.length, 1)
  assert.equal(entorno.estado.mapeos[0].hfsql_articulos_id, ARTICULO)
})

// ═════════════ 4-5. reanudación y reconfirmación ═════════════
test('reanudar no pierde las decisiones de tributo y del total ya confirmadas', async () => {
  const entorno = crearEntorno(documentoOcr())
  await confirmar({ entorno, payload: payloadDe({ entorno }).payload })
  const persistido = entorno.estado.datos
  assert.deepEqual(decisionesTributosPersistidas(persistido), { [CLAVE_PERCEPCION]: { tributoSesId: '31', tributosRolesID: '2' } })
  assert.equal(proveedorPersistido(persistido), PROVEEDOR_ID)
  assert.equal(revisadoEnLaboratorio2Persistido(persistido), true)
  // Una resolución incompleta o de una clave que ya no existe en el pie no se reanuda.
  const incompleta = structuredClone(persistido)
  incompleta.resolucionesPieFactura = [{ claveConcepto: CLAVE_PERCEPCION, tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 31 },
    { claveConcepto: 'tributosGlobalesExtraidos:9', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 31, tributosRolesID: 2 }]
  assert.deepEqual(decisionesTributosPersistidas(incompleta), {})
  assert.equal(proveedorPersistido({ proveedorResuelto: { estado: 'PENDIENTE', proveedorId: null } }), null)
})

test('Etapa 7: un documento con indicadores históricos de Review V2 se confirma con la revisión nueva y queda para completar en ingreso', async () => {
  for (const [estado, motivosContingencia] of [['RESUELTO', []], ['CONTINGENCIA', ['DECISION_OPERADOR']]]) {
    const historico = { ...documentoOcr(), resultadoRevision: { version: 1, estado, confirmadoPorOperador: true, motivosContingencia } }
    const entorno = crearEntorno(historico)
    await confirmar({ entorno, payload: payloadDe({ entorno }).payload })
    assert.equal(revisadoEnLaboratorio2(entorno.estado.datos), true, estado)
    assert.deepEqual(estadoSalidaDocumentoCompras({ jsonSchemaVersion: 'compras_documento_v2', datos: entorno.estado.datos }),
      { listoParaRegistrar: false, listoParaCompletarEnIngreso: true }, estado)
    assert.deepEqual(entorno.intentos, [], 'sin escrituras ajenas a la revisión')
  }
})

test('reconfirmar un documento ya confirmado en Laboratorio 2 no genera conflicto y conserva las decisiones', async () => {
  const entorno = crearEntorno(documentoOcr())
  await confirmar({ entorno, payload: payloadDe({ entorno }).payload })
  const primera = structuredClone(entorno.estado.datos)
  // Reanudación: el Review rehace la confirmación sobre el documento ya confirmado, con las decisiones persistidas.
  const decisiones = decisionesTributosPersistidas(primera)[CLAVE_PERCEPCION]
  const { payload } = payloadDe({ entorno, decisiones })
  assert.equal(payload.articulosConfirmados[0].origenSeleccion, 'BUSQUEDA_MANUAL', 'la selección del operador (sin mapeo aprendido previo) se reconfirma sin conflicto')
  const { resultado } = await confirmar({ entorno, payload })
  assert.equal(entorno.estado.mapeos.length, 1, 'el mapeo aprendido no se duplica')
  const segunda = entorno.estado.datos
  assert.deepEqual(segunda.resultadoRevision, primera.resultadoRevision)
  assert.deepEqual(segunda.resolucionesPieFactura, primera.resolucionesPieFactura)
  assert.deepEqual(segunda.lineas[0].resolucionArticulo.articuloId, ARTICULO)
  assert.equal(resultado.documento.listoParaCompletarEnIngreso, true)
  assert.equal(entorno.estado.escrituras.length, 2)
  // Y una tercera vez (el mapeo ya existe con el mismo artículo).
  await confirmar({ entorno, payload: payloadDe({ entorno, decisiones }).payload })
  assert.equal(entorno.estado.mapeos.length, 1)
})

test('un documento que ya traía un mapeo aprendido del mismo artículo se reconfirma como MAPPING_EXISTENTE', async () => {
  const datos = documentoOcr()
  datos.lineas[0].resolucionArticulo = { estado: 'RESUELTO', articuloId: ARTICULO, codigoSes: String(ARTICULO), descripcionSes: 'Artículo SES', esCombustible: false, origenMatch: 'CODIGO_PROVEEDOR' }
  const entorno = crearEntorno(datos, { mapeos: [{ id: 1n, modelo: 'codigo', clave: { proveedor_id: PROVEEDOR_ID, codigo_normalizado: '0012' }, hfsql_articulos_id: ARTICULO }] })
  const { payload } = payloadDe({ entorno })
  assert.equal(payload.articulosConfirmados[0].origenSeleccion, 'MAPPING_EXISTENTE')
  await confirmar({ entorno, payload })
  assert.equal(entorno.estado.mapeos.length, 1)
})

test('cambiar un artículo ya aprendido no se acepta en silencio: el servidor informa el conflicto y no escribe nada', async () => {
  const entorno = crearEntorno(documentoOcr())
  await confirmar({ entorno, payload: payloadDe({ entorno }).payload })
  const antes = structuredClone(entorno.estado.datos)
  const { payload } = payloadDe({ entorno, articuloId: 106 })
  assert.equal(payload.articulosConfirmados[0].reemplazoMappingAceptado, false)
  await assert.rejects(confirmar({ entorno, payload }), (error) => error.status === 409 && /asociación aprendida diferente/.test(error.message))
  assert.deepEqual(entorno.estado.datos, antes)
  assert.equal(entorno.estado.mapeos[0].hfsql_articulos_id, ARTICULO)
})

test('una versión desactualizada del documento se rechaza sin pisar lo confirmado', async () => {
  const entorno = crearEntorno(documentoOcr())
  const { payload } = payloadDe({ entorno })
  await confirmar({ entorno, payload })
  await assert.rejects(confirmar({ entorno, payload }), (error) => error.status === 409)
})

test('no se persiste lo que no corresponde: tributos incompletos, claves sin concepto y economía', () => {
  const datos = documentoOcr()
  const incompleto = resolucionesPieConfirmadas({ datos, tributosAdicionales: [{ claveConcepto: CLAVE_PERCEPCION, tributoSesId: 31, tributosRolesID: null }] })
  assert.deepEqual(incompleto.resoluciones.map((r) => r.claveConcepto), [CLAVE_TOTAL_COMPROBANTE], 'sólo el total: el tributo sin rol no se inventa')
  const residual = resolucionesPieConfirmadas({ datos, tributosAdicionales: [{ claveConcepto: 'labo2:residual-pie', tributoSesId: 31, tributosRolesID: 2 }] })
  assert.deepEqual(residual.noPersistidos, ['labo2:residual-pie'])
  assert.deepEqual(residual.resoluciones.map((r) => r.claveConcepto), [CLAVE_TOTAL_COMPROBANTE])
  const entorno = crearEntorno(documentoOcr())
  const conEconomia = revisionActual(entorno)
  conEconomia.datos.interpretacionEconomicaConfirmada = { version: 1 }
  conEconomia.datos.lineas[0].resolucionEconomica = { estado: 'CONFIRMADA' }
  const { payload } = construirPayloadConfirmacionLabo2({ revision: conEconomia, dto: dto(), fuente: fuente(), confirmaciones: todas() })
  assert.equal(Object.hasOwn(payload.datos, 'interpretacionEconomicaConfirmada'), false)
  assert.equal(Object.hasOwn(payload.datos.lineas[0], 'resolucionEconomica'), false)
})

// ═════════════ el registro con documento_id sigue exigiendo todos sus controles ═════════════
const crearDbRegistro = (entorno) => {
  const comprometido = []
  return {
    comprometido,
    compras_comprobantes_tipo: { findUnique: async () => ({ ...TIPO, factor: 1, hfsql_comprobante_tipo_id: 3 }) },
    $transaction: async (callback) => {
      const pendiente = []
      const anotar = (operacion, resultado = {}) => async (args) => { pendiente.push({ operacion, args }); return resultado }
      const tx = {
        compras_documentos: {
          findUnique: async () => ({ id: DOC, estado: entorno.estado.estado, proveedor_id: entorno.estado.proveedorId, comprobante_id: null, remito_id: null, datos_json: structuredClone(entorno.estado.datos) }),
          updateMany: async (args) => { pendiente.push({ operacion: 'documento.updateMany', args }); return { count: 1 } },
        },
        compras_comprobantes: { create: async (args) => { pendiente.push({ operacion: 'comprobante.create', args }); return { id: 55, ...args.data } } },
        compras_comprobantes_detalle: { createMany: anotar('detalle.createMany') },
        compras_comprobantes_iva_detalle: { createMany: anotar('iva.createMany') },
        compras_comprobantes_tributos_detalle: { createMany: anotar('tributos.createMany') },
        compras_remitos_asociados: { createMany: anotar('remitos.createMany') },
        compras_cc_movimientos: { findFirst: async () => null, create: anotar('cc.create') },
      }
      const resultado = await callback(tx)
      comprometido.push(...pendiente)
      return resultado
    },
  }
}
const registrar = async (entorno, body) => {
  const db = crearDbRegistro(entorno)
  const salida = { status: null, json: null, error: null }
  const res = { status: (codigo) => { salida.status = codigo; return res }, json: (valor) => { salida.json = valor; return res } }
  await crearRegistrarComprobante({
    cargarCatalogoTributario: (args) => cargarCatalogoTributarioEmpresa({
      ...args,
      fetchImpl: async (url) => ({ ok: true, status: 200, json: async () => (new URL(url).pathname.endsWith('/apicompras/tributos') ? CATALOGO.tributos : CATALOGO.roles) }),
    }),
  })({ prismaEmpresa: db, body, contextoEmpresa: { windevApiUrl: 'http://windev.test/' }, auth: { usuarioId: USUARIO } }, res, (error) => { salida.error = error })
  return { ...salida, db }
}
const cuerpoRegistro = ({ total = 1260, documentoId = DOC } = {}) => {
  let tributo = crearTributoContingencia('1')
  tributo = seleccionarTributoContingencia(tributo, CATALOGO, '31')
  tributo = seleccionarRolContingencia(tributo, CATALOGO, '2')
  return {
    comprobante_tipo_id: 1, proveedor_id: PROVEEDOR_ID, punto_venta: 2, numero_comprobante: 86372, fecha: '2026-09-08', fecha_vto: '2026-09-08',
    periodo_fiscal: '09/2026', subtotal: 1000, total, usuario_id: 1, usuario_nombre: 'Operador', modo_ingreso: 'detallado',
    items: [{
      hfsql_articulos_id: ARTICULO, articulo_codigo: null, articulo_descrip: 'Artículo SES', cantidad: 10, precio_costo: 100, ajuste_precision_neto: '0.000000',
      importe_linea: 1000, iva_tipo_id: 5, alicuota_iva: 21, importe_iva: 210, importe_icl: 0, importe_idc: 0, importe_imp_interno: 0,
      es_combustible: false, icl_unit: 0, idc_unit: 0, imp_interno_monto: 0, actualizar_costo: false, codigo_proveedor: null, actualizar_codigo_proveedor: false,
    }],
    tributos: tributosIngresoContingencia({ tributosAdicionales: [{ ...tributo, importe: 50 }] }),
    iva_detalle_manual: [{ iva_tipo_id: 5, alicuota: 21, base_imponible: 1000, importe_iva: 210 }],
    pie_otros: { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0 },
    actualizar_stock: false, deposito_id: null, remitos_ids: [], ...(documentoId == null ? {} : { documento_id: documentoId }),
  }
}

test('el backend registra con el documento asociado: cierra el documento y no pierde el vínculo con el comprobante', async () => {
  const entorno = crearEntorno(documentoOcr())
  await confirmar({ entorno, payload: payloadDe({ entorno }).payload })
  const { status, error, json, db } = await registrar(entorno, cuerpoRegistro())
  assert.equal(error, null, error?.message)
  assert.ok(status === 201 || status === 200, `estado ${status}: ${JSON.stringify(json)}`)
  const cierre = db.comprometido.find((op) => op.operacion === 'documento.updateMany')
  assert.equal(cierre.args.data.estado, 'PROCESADO')
  assert.equal(cierre.args.data.comprobante_id, 55, 'queda la asociación entre la factura OCR y el comprobante')
  assert.equal(db.comprometido.some((op) => op.operacion === 'comprobante.create'), true)
})

test('los controles del registro no se debilitan: sin confirmación, otro total o otro proveedor se rechaza sin escribir', async () => {
  // Sin confirmar la revisión del documento.
  const sinConfirmar = crearEntorno(documentoOcr())
  const a = await registrar(sinConfirmar, cuerpoRegistro())
  assert.equal(a.db.comprometido.length, 0)
  assert.ok(a.status === 409 || a.error != null, 'el documento sin revisión confirmada no se registra')
  // Total distinto del total documental confirmado.
  const entorno = crearEntorno(documentoOcr())
  await confirmar({ entorno, payload: payloadDe({ entorno }).payload })
  const b = await registrar(entorno, cuerpoRegistro({ total: 1261 }))
  assert.equal(b.db.comprometido.length, 0)
  assert.ok(b.status === 400 || b.status === 409 || b.status === 422 || b.error != null, `estado ${b.status}`)
  // Proveedor distinto del del documento.
  const c = await registrar(entorno, { ...cuerpoRegistro(), proveedor_id: 99 })
  assert.equal(c.db.comprometido.length, 0)
  assert.ok(c.status === 409 || c.error != null)
  assert.equal(entorno.estado.estado, 'PENDIENTE')
})

test('revisionEnContingencia sigue gobernando la rama del registro: un documento de Laboratorio 2 la activa', async () => {
  const entorno = crearEntorno(documentoOcr())
  await confirmar({ entorno, payload: payloadDe({ entorno }).payload })
  assert.equal(revisionEnContingencia(entorno.estado.datos), true)
})

// ═════════════ salida real de OCR_LIVIANO_2 (sólo lectura; se omite si no está en este equipo) ═════════════
const cargarExtraccionReal = async (prefijo) => {
  const raiz = path.join(homedir(), '.ses-compras', 'experimentos', 'ocr-liviano-terra')
  let carpetas
  try { carpetas = (await readdir(raiz)).filter((nombre) => nombre.startsWith(`${prefijo}-`)).sort().reverse() } catch { return null }
  for (const carpeta of carpetas) {
    try {
      const json = JSON.parse(await readFile(path.join(raiz, carpeta, 'extraccion.json'), 'utf8'))
      if (json.version === 'OCR_LIVIANO_2') return json
    } catch { /* siguiente */ }
  }
  return null
}

test('con la salida real de OCR_LIVIANO_2 (Rojo, 18 renglones) se confirma, se reanuda y se reconfirma sin conflicto', async (t) => {
  const json = await cargarExtraccionReal('rojo')
  if (json == null) { t.skip('no hay una extracción OCR_LIVIANO_2 de Rojo guardada en este equipo'); return }
  const datos = adaptarOcrLivianoADocumentoV2(json)
  const articulos = datos.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO').map((linea, i) => [linea.numeroLinea, 3000 + i])
  assert.equal(articulos.length, 18)
  const entorno = crearEntorno(datos, { articulos: articulos.map(([, id]) => id) })
  const fuenteReal = { entrada: { conocidoPorSes: { articulosPorRenglon: articulos.map(([numeroLinea, articuloSesId]) => ({ numeroLinea, articuloSesId, maestro: { esCombustible: false } })) } } }
  const dtoReal = { proveedor: { proveedorId: PROVEEDOR_ID }, tipo: { categoria: 'Factura', tipoId: '1', ficha: TIPO }, formulario: { tributosAdicionales: [] } }
  const totalImpreso = datos.totalesExtraidos.total
  assert.equal(totalImpresoDelDocumento(datos), totalImpreso)
  const armar = () => construirPayloadConfirmacionLabo2({ revision: revisionActual(entorno), dto: dtoReal, fuente: fuenteReal, confirmaciones: todas() })
  await confirmar({ entorno, payload: armar().payload })
  const persistido = entorno.estado.datos
  assert.equal(persistido.lineas.filter((l) => l.resolucionArticulo.estado === 'RESUELTO').length, 18)
  assert.equal(persistido.lineas.filter((l) => l.tipoLinea === 'CONCEPTO').every((l) => l.resolucionArticulo.estado === 'NO_APLICA'), true)
  assert.equal(totalImpresoDelDocumento(persistido), totalImpreso)
  assert.equal(revisadoEnLaboratorio2(persistido), true)
  assert.equal(entorno.estado.mapeos.length > 0, true)
  const mapeos = entorno.estado.mapeos.length
  await confirmar({ entorno, payload: armar().payload })
  assert.equal(entorno.estado.mapeos.length, mapeos, 'la reconfirmación no duplica los mapeos aprendidos')
  assert.deepEqual(entorno.intentos, [])
})

// ═════════════ nueva confirmación económica: la documental anterior queda sin efecto ═════════════
// Cliente de la transacción que confirma el Review operativo, sobre el mismo estado del documento.
const invalidar = (entorno) => invalidarConfirmacionDocumental({
  documentoId: DOC, usuarioId: USUARIO, fecha: new Date(T0.getTime() + (++reloj) * 60_000),
  tx: {
    compras_documentos: {
      updateMany: async ({ data }) => {
        if (entorno.estado.estado !== 'PENDIENTE') return { count: 0 }
        if (data.datos_json) entorno.estado.datos = structuredClone(data.datos_json)
        if (data.updated_at) entorno.estado.updatedAt = data.updated_at
        if (data.json_updated_at) entorno.estado.jsonUpdatedAt = data.json_updated_at
        return { count: 1 }
      },
      findUnique: async () => ({ datos_json: structuredClone(entorno.estado.datos) }),
    },
  },
})
const salidaDe = (entorno) => estadoSalidaDocumentoCompras({ jsonSchemaVersion: 'compras_documento_v2', datos: entorno.estado.datos })

test('si falla la confirmación documental posterior no queda habilitada la anterior: no se registra y se retoma desde Revisión', async () => {
  const entorno = crearEntorno(documentoOcr())
  await confirmar({ entorno, payload: payloadDe({ entorno }).payload })
  assert.equal(salidaDe(entorno).listoParaCompletarEnIngreso, true)
  const confirmados = structuredClone(entorno.estado.datos)
  const enVuelo = payloadDe({ entorno }).payload

  await invalidar(entorno)
  const { resultadoRevision, ...resto } = confirmados
  assert.ok(resultadoRevision)
  assert.deepEqual(entorno.estado.datos, resto, 'sólo se quita la marca de confirmación')
  assert.deepEqual(salidaDe(entorno), { listoParaRegistrar: false, listoParaCompletarEnIngreso: false })
  assert.equal(revisadoEnLaboratorio2(entorno.estado.datos), false)
  const rechazado = await registrar(entorno, cuerpoRegistro())
  assert.equal(rechazado.status, 409, JSON.stringify(rechazado.json))
  assert.equal(rechazado.json.error, 'La revisión del documento no está confirmada')
  assert.deepEqual(rechazado.db.comprometido, [])

  // Una confirmación documental armada con la versión anterior no la restituye.
  await assert.rejects(() => confirmar({ entorno, payload: enVuelo }), { status: 409 })
  assert.deepEqual(entorno.estado.datos, resto)

  // Reanudación: la confirmación documental sobre la versión vigente la vuelve a habilitar.
  await confirmar({ entorno, payload: payloadDe({ entorno }).payload })
  assert.equal(salidaDe(entorno).listoParaCompletarEnIngreso, true)
  const registrado = await registrar(entorno, cuerpoRegistro())
  assert.ok(registrado.status === 201 || registrado.status === 200, JSON.stringify(registrado.json))
})

test('primera confirmación económica: no hay nada que anular; sólo cambia la versión del documento. Un documento procesado no se toca', async () => {
  const entorno = crearEntorno(documentoOcr())
  const antes = structuredClone(entorno.estado.datos)
  await invalidar(entorno)
  assert.deepEqual(entorno.estado.datos, antes)
  assert.notEqual(entorno.estado.updatedAt.getTime(), T0.getTime())
  await confirmar({ entorno, payload: payloadDe({ entorno }).payload })
  assert.equal(salidaDe(entorno).listoParaCompletarEnIngreso, true)

  entorno.estado.estado = 'PROCESADO'
  const procesado = structuredClone(entorno.estado)
  await invalidar(entorno)
  assert.deepEqual(entorno.estado, procesado)
})
