import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  calcularImportesLineaVisual,
} from '../../frontend/src/components/comprobantes/nuevoComprobanteCalculosVisuales.js'
import {
  completarCampoContingencia,
  crearTributoContingencia,
  esIngresoContingencia,
  seleccionarRolContingencia,
  seleccionarTributoContingencia,
  tributosIngresoContingencia,
  validarIngresoContingencia,
} from '../../frontend/src/components/comprobantes/nuevoComprobanteContingencia.js'
import { prepararDatosInicialesNuevoComprobante } from '../../frontend/src/components/comprobantes/nuevoComprobantePrecarga.js'
import {
  construirPayloadContingencia,
  motivoNoPuedeContinuarEnContingencia,
  resolucionCantidadConfirmadaParaContingencia,
  resumenContingencia,
} from '../../frontend/src/components/documentos/contingenciaRevisionEstado.js'
import {
  DUPLICADO_ESTADOS,
  MAESTRO_ARTICULO_PROVEEDOR_ESTADOS,
  cambiarPackCompraRevision,
  cambiarResolucionConceptoPieFactura,
  construirPayloadConfirmacion,
  crearEstadoDuplicado,
  crearEstadoRevision,
  lineasPackCompraPendiente,
  resolucionCantidadConfirmable,
} from '../../frontend/src/components/documentos/revisionDocumentoComprasState.js'
import { packCompraValido } from '../../frontend/src/services/packCompraArticulo.js'
import {
  aceptarSugerenciaIntegral,
  construirClaveInsumosIntegral,
  construirPayloadInterpretacionIntegral,
  registrarSugerenciaIntegralVigente,
} from '../../frontend/src/components/documentos/sugerenciaIntegralEstado.js'
import { crearPrecargaComprobanteDesdeDocumento } from '../../frontend/src/services/adaptadorDocumentoComprobante.js'
import { crearRegistrarComprobante } from '../src/controllers/comprobantes.controller.js'
import { cargarCatalogoTributarioEmpresa } from '../src/services/catalogoTributarioEmpresaService.js'
import { crearConfirmacionRevisionDocumentoComprasService } from '../src/services/confirmacionRevisionDocumentoComprasService.js'
import { estadoSalidaDocumentoCompras } from '../src/services/listoParaRegistrarDocumentoComprasService.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'
import { CASOS_INTEGRALES } from './helpers/interpretacionIntegralFixtures.mjs'

// ETAPA 3 — Salida CONTINGENCIA desde Review hacia NuevoComprobante, con los módulos reales del
// estado de Review, la confirmación, el adaptador, la precarga de NuevoComprobante y el registro.
// Sin OpenAI real y sin base: las escrituras se simulan en transacciones que sólo comprometen al
// terminar bien.

const DOC = '33333333-3333-4333-8333-333333333333'
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const UPDATED_AT = new Date('2026-10-10T10:00:00.000Z')
const TIPOS_IVA = [{ ivaTiposID: 5, alicuota: 21, descripcion: 'IVA 21%' }]
const TIPO = { id: 1, descripcion: 'Factura Compra A', descrip_abrev: 'FacCmp_A', cbte_fiscal: true }
const PROVEEDOR = { id: 7, razon_social: 'Proveedor SES', cuit: '30715770810' }
const ficha = (id) => ({
  articulos_id: id, descripcion: `Artículo SES ${id}`, cod_barras: null, cod_proveedor: null, cod_ses: String(id),
  pack_cantidad: 1, pack_compra: 1, precio_costo: 500, IvaTiposID: 5, alicuota_iva: 21, es_combustible: false,
  imp_transf_comb: 0, imp_dioxido_carbono: 0, imp_interno_monto: 0,
})
// Catálogo tributario sintético de la empresa activa: IDs arbitrarios, sin semántica por número.
const CATALOGO = {
  tributos: [{ tributosSubTablaID: 31, tributosTablaID: 2, tributoNombre: 'Tributo sintético A', tributoNombreAbrev: 'TSA', tributoAfipId: 2, tributoTablaDescripcion: 'Sintéticos' }],
  roles: [{ tributosRolesID: 2, nombre: 'Rol sintético' }],
}
const CLAVES_IA = /interpretacionIA|sugerenciaIntegral|sugerenciaContextual|respuesta|razonamiento|reasoning|usage|controles|confianza|metadatos/i
const clavesProfundas = (valor, claves = []) => {
  if (Array.isArray(valor)) valor.forEach((item) => clavesProfundas(item, claves))
  else if (valor && typeof valor === 'object') {
    for (const [clave, hijo] of Object.entries(valor)) { claves.push(clave); clavesProfundas(hijo, claves) }
  }
  return claves
}

// Documento: dos artículos con descuentos negativos impresos y una percepción en el pie.
const documentoContingencia = async () => {
  const datos = await CASOS_INTEGRALES.descuentosAsociados.documento()
  datos.tributosGlobalesExtraidos = [{ codigoObservado: 'CONCEPTO PIE A', descripcionObservada: null, baseImponible: null, alicuota: null, importe: '120.00' }]
  datos.totalesExtraidos.total = '31875.17'
  return datos
}

// Review con tipo, proveedor y matching confirmados; sólo el renglón 1 tiene Cantidad SES confirmada.
const estadoReview = (datos, { cantidades = { 1: '6.000000' }, resolverTotal = true } = {}) => {
  let estado = crearEstadoRevision({
    datos,
    sugerencias: { tipo: { tipo: { id: 1, descripAbrev: 'FacCmp_A' } }, proveedor: { proveedor: { id: 7 } }, lineas: [] },
    propuestasEconomicas: [],
    reglasEconomicasProveedor: {},
  })
  estado.tipo.confirmado = true
  estado.proveedor.confirmado = true
  for (const linea of datos.lineas.filter((l) => l.tipoLinea === 'ARTICULO')) {
    const articuloId = ARTICULO_POR_LINEA[linea.numeroLinea]
    Object.assign(estado.lineas[linea.numeroLinea], {
      seleccionado: { articuloId, codigoSes: String(articuloId), descripcion: `Artículo SES ${articuloId}` },
      confirmado: true,
      origenSeleccion: 'BUSQUEDA_MANUAL',
      maestroArticuloProveedor: {
        ...estado.lineas[linea.numeroLinea].maestroArticuloProveedor,
        estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO, proveedorId: 7, articuloId,
        packCantidad: '1', packCompra: null, relacionExiste: false, esCombustible: false,
      },
      resolucionCantidad: cantidades[linea.numeroLinea] == null ? null : {
        estado: 'CONFIRMADA', cantidadSesPropuesta: cantidades[linea.numeroLinea],
        cantidadSesConfirmada: cantidades[linea.numeroLinea], origen: 'EVALUADOR', motivo: null,
      },
    })
  }
  if (resolverTotal) {
    estado = cambiarResolucionConceptoPieFactura(estado, 'ESTRUCTURAL:TOTAL_COMPROBANTE', {
      claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL',
      conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null, tributosRolesID: null,
    })
  }
  return estado
}
const ARTICULO_POR_LINEA = { 1: 105, 3: 106 }
const SIN_DUPLICADO = crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO)

// Transacción de confirmación simulada; registra todo intento de escritura.
const crearDbConfirmacion = (datos) => {
  const comprometido = { documentos: [], mappings: [] }
  const intentos = []
  const prohibido = (nombre) => async () => { intentos.push(nombre); throw new Error(`escritura prohibida: ${nombre}`) }
  const maestros = [105, 106].map((id) => ({
    hfsql_articulos_id: id, descripcion: `Artículo SES ${id}`, imp_interno_monto: '0.000000', alicuota_iva: '21.00', extra: { es_combustible: false },
  }))
  return {
    comprometido,
    intentos,
    compras_articulos_cache: { findMany: async ({ where }) => maestros.filter((m) => where.hfsql_articulos_id.in.includes(m.hfsql_articulos_id)) },
    compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 1 }) },
    $transaction: async (callback) => {
      const pendiente = { documentos: [], mappings: [] }
      const mapping = () => ({
        findFirst: async () => null,
        create: async ({ data }) => { pendiente.mappings.push(data); return { id: 1n, ...data } },
        update: async ({ data }) => ({ id: 1n, ...data }),
      })
      const tx = {
        compras_documentos: {
          findUnique: async () => ({
            id: DOC, estado: 'PENDIENTE', datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: UPDATED_AT,
          }),
          updateMany: async (args) => { pendiente.documentos.push(args); return { count: 1 } },
        },
        compras_comprobantes_tipo: { findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A' }) },
        compras_proveedores: { findFirst: async () => ({ id: 7, cuit: '30715770810' }), update: prohibido('proveedor.update') },
        compras_articulos_cache: { findMany: async ({ where }) => maestros.filter((m) => where.hfsql_articulos_id.in.includes(m.hfsql_articulos_id)) },
        compras_interpretacion_economica_proveedor: { findMany: async () => [], create: prohibido('regla.create'), upsert: prohibido('regla.upsert') },
        compras_perfil_interpretacion_factura: { findFirst: async () => null, create: prohibido('perfil.create'), upsert: prohibido('perfil.upsert'), update: prohibido('perfil.update') },
        compras_tributos_mapeo_proveedor: { findUnique: async () => null, upsert: prohibido('mapeoTributario.upsert') },
        compras_articulos_mapeo_codigo_proveedor: mapping(),
        compras_articulos_mapeo_descripcion_proveedor: mapping(),
        compras_comprobantes: { findFirst: async () => null },
        compras_remitos: { findUnique: async () => null },
      }
      const resultado = await callback(tx)
      comprometido.documentos.push(...pendiente.documentos)
      comprometido.mappings.push(...pendiente.mappings)
      return resultado
    },
  }
}

const confirmar = async ({ datos, payload }) => {
  const db = crearDbConfirmacion(datos)
  const aprendizajes = []
  const consultasCatalogo = []
  const resultado = await crearConfirmacionRevisionDocumentoComprasService({
    ahora: () => new Date('2026-10-10T11:00:00.000Z'),
    cargarTiposIva: async () => TIPOS_IVA,
    aprendizajePerfil: { aprender: async (args) => { aprendizajes.push(args) } },
    cargarCatalogoTributario: async (args) => { consultasCatalogo.push(args); return { tributos: new Set([31]), roles: new Set([1, 2]) } },
  }).confirmarRevision({ db, id: DOC, usuarioId: 'u-1', payload })
  return { resultado, db, aprendizajes, consultasCatalogo, persistido: db.comprometido.documentos[0]?.data.datos_json }
}

const contingencia = async ({ datos, estado, motivos = ['IA_NO_HABILITADA'] }) => confirmar({
  datos,
  payload: construirPayloadContingencia({
    documento: { updatedAt: UPDATED_AT.toISOString() }, estado, duplicado: SIN_DUPLICADO, motivos,
  }),
})

const precarga = (datos, catalogo = CATALOGO) => crearPrecargaComprobanteDesdeDocumento({
  documento: { id: DOC, estado: 'PENDIENTE' },
  datos,
  tiposComprobante: [TIPO],
  tiposIva: TIPOS_IVA,
  proveedor: PROVEEDOR,
  articulosPorId: { 105: ficha(105), 106: ficha(106) },
  tributos: catalogo.tributos, tributosRoles: catalogo.roles,
  generarUid: (linea) => `uid-${linea.numeroLinea}`,
  ahora: new Date(2026, 9, 10),
})

// Lo que hace NuevoComprobante: el operador completa campos; los cálculos son los generales.
const completar = (item, valores) => {
  let actual = item
  for (const [campo, valor] of Object.entries(valores)) {
    actual = { ...completarCampoContingencia(actual, campo, { source: 'event' }), [campo]: valor }
  }
  return { ...actual, ...calcularImportesLineaVisual(actual) }
}
// Lo que hace el editor de tributos en contingencia: el operador elige tributo, rol e importe.
const tributoElegido = ({ tributoId, rolId, importe, catalogo = CATALOGO, uid = '1' }) => {
  let tributo = crearTributoContingencia(uid)
  tributo = seleccionarTributoContingencia(tributo, catalogo, String(tributoId))
  tributo = seleccionarRolContingencia(tributo, catalogo, String(rolId))
  return { ...tributo, importe }
}
const cuerpoRegistro = ({ formulario, items, tributosAdicionales = formulario.tributosAdicionales, pieOtros = {}, total }) => ({
  comprobante_tipo_id: 1, proveedor_id: 7, punto_venta: 1, numero_comprobante: 2, fecha: '2026-08-20', fecha_vto: '2026-09-20',
  periodo_fiscal: '08/2026', subtotal: Number(formulario.ivaFilas[0].base_imponible), total, usuario_id: 1, usuario_nombre: 'Operador',
  modo_ingreso: 'detallado',
  items: items.map((i) => ({
    hfsql_articulos_id: i.hfsql_articulos_id, articulo_codigo: null, articulo_descrip: i.descripcion,
    cantidad: i.cantidad, precio_costo: i.precio_costo, ajuste_precision_neto: i.ajuste_precision_neto,
    importe_linea: Number(i.importe_linea), iva_tipo_id: i.iva_tipo_id, alicuota_iva: i.alicuota_iva, importe_iva: Number(i.importe_iva),
    importe_icl: 0, importe_idc: 0, importe_imp_interno: 0, es_combustible: false, icl_unit: 0, idc_unit: 0,
    imp_interno_monto: i.imp_interno_monto, actualizar_costo: i.actualizar_costo, codigo_proveedor: null, actualizar_codigo_proveedor: false,
  })),
  tributos: tributosIngresoContingencia({ tributosAdicionales }),
  iva_detalle_manual: formulario.ivaFilas.map((f) => ({ iva_tipo_id: f.iva_tipo_id, alicuota: f.alicuota, base_imponible: f.base_imponible, importe_iva: f.importe_iva })),
  pie_otros: { icl: 0, idc: 0, imp_interno: pieOtros.imp_interno ?? 0, iibb: pieOtros.iibb ?? 0, munic: pieOtros.munic ?? 0 },
  actualizar_stock: false, deposito_id: null, remitos_ids: [], documento_id: DOC,
})

const crearDbRegistro = (datos) => {
  const comprometido = []
  return {
    comprometido,
    compras_comprobantes_tipo: { findUnique: async () => ({ ...TIPO, factor: 1, hfsql_comprobante_tipo_id: 3 }) },
    $transaction: async (callback) => {
      const pendiente = []
      const anotar = (operacion, resultado = {}) => async (args) => { pendiente.push({ operacion, args }); return resultado }
      const tx = {
        compras_documentos: {
          findUnique: async () => ({ id: DOC, estado: 'PENDIENTE', proveedor_id: 7, comprobante_id: null, remito_id: null, datos_json: structuredClone(datos) }),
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
// WinDev simulado por empresa: cada origen sirve su propio catálogo. El registro usa el cargador
// real del backend (URL, validación y errores); sólo el transporte HTTP es falso.
const WINDEV_A = 'http://windev-empresa-a.test/'
const WINDEV_B = 'http://windev-empresa-b.test/'
const crearWinDevFalso = (catalogos) => {
  const llamadas = []
  const fetchImpl = async (url) => {
    llamadas.push(url)
    const { origin, pathname } = new URL(url)
    const catalogo = catalogos[`${origin}/`]
    if (typeof catalogo === 'function') return catalogo(pathname)
    if (!catalogo) throw new Error('sin conexión')
    const data = pathname.endsWith('/apicompras/tributos') ? catalogo.tributos
      : pathname.endsWith('/apicompras/tributos-roles') ? catalogo.roles : null
    return { ok: data != null, status: data == null ? 404 : 200, json: async () => data }
  }
  return { fetchImpl, llamadas }
}
const registrar = async (datos, body, {
  windevApiUrl = WINDEV_A,
  catalogos = { [WINDEV_A]: CATALOGO },
  destinosTributarios,
} = {}) => {
  const db = crearDbRegistro(datos)
  const windev = crearWinDevFalso(catalogos)
  const salida = { status: null, json: null, error: null }
  const res = { status: (codigo) => { salida.status = codigo; return res }, json: (valor) => { salida.json = valor; return res } }
  await crearRegistrarComprobante({
    cargarCatalogoTributario: (args) => cargarCatalogoTributarioEmpresa({ ...args, fetchImpl: windev.fetchImpl }),
    ...(destinosTributarios == null ? {} : { leerDestinosTributarios: async () => destinosTributarios }),
  })({
    prismaEmpresa: db, body, contextoEmpresa: { windevApiUrl }, auth: { usuarioId: '22222222-2222-4222-8222-222222222222' },
  }, res, (error) => { salida.error = error })
  return { ...salida, db, llamadasWinDev: windev.llamadas }
}

// ═════════════ activación y persistencia ═════════════
test('elegir contingencia sin IA persiste sólo decisiones seguras y no aprende economía', async () => {
  const datos = await documentoContingencia()
  const estado = estadoReview(datos)
  const { resultado, db, aprendizajes, consultasCatalogo, persistido } = await contingencia({ datos, estado })
  assert.deepEqual(db.intentos, [], 'sin perfil, reglas, mapping tributario ni default de cantidad')
  assert.equal((persistido.resolucionesPieFactura ?? []).some((r) => r.tipoResolucion === 'TRIBUTO_SES'), false)
  assert.deepEqual(consultasCatalogo, [], 'sin TRIBUTO_SES persistido no se consulta el catálogo tributario')
  assert.equal(aprendizajes.length, 0, 'no aprende perfil de una contingencia')
  assert.ok(db.comprometido.mappings.length > 0, 'el matching confirmado sí se aprende')
  assert.deepEqual(persistido.resultadoRevision, {
    version: 1, estado: 'CONTINGENCIA', confirmadoPorOperador: true, motivosContingencia: ['IA_NO_HABILITADA'],
  })
  assert.deepEqual(persistido.lineas.filter((l) => l.tipoLinea === 'ARTICULO').map((l) => [l.numeroLinea, l.resolucionArticulo.articuloId, l.resolucionCantidad?.cantidadSesConfirmada ?? null]),
    [[1, 105, '6.000000'], [3, 106, null]], 'cantidad confirmada se conserva; la no confirmada queda ausente')
  for (const linea of persistido.lineas) assert.equal(Object.hasOwn(linea, 'resolucionEconomica'), false)
  for (const clave of ['interpretacionEconomicaConfirmada', 'interpretacionDescuentosConfirmada']) {
    assert.equal(Object.hasOwn(persistido, clave), false, clave)
  }
  assert.doesNotThrow(() => validarDocumentoCompras({ datos: persistido, jsonSchemaVersion: 'compras_documento_v2' }))
  assert.deepEqual([resultado.documento.listoParaRegistrar, resultado.documento.listoParaCompletarEnIngreso], [false, true])
  assert.deepEqual(estadoSalidaDocumentoCompras({ jsonSchemaVersion: 'compras_documento_v2', datos: persistido }),
    { listoParaRegistrar: false, listoParaCompletarEnIngreso: true })
  assert.deepEqual(clavesProfundas(persistido).filter((clave) => CLAVES_IA.test(clave)), [])
})

test('contingencia: continúa con PackCompra pendiente sin inventarlo y conserva el ya confirmado; NuevoComprobante lo sigue exigiendo', async () => {
  const datos = await documentoContingencia()
  let estado = estadoReview(datos)
  assert.equal(lineasPackCompraPendiente(estado).length, 2, 'ambos artículos tienen el Pack Compra pendiente')
  assert.equal(motivoNoPuedeContinuarEnContingencia(estado, SIN_DUPLICADO), null, 'la contingencia no exige Pack Compra')
  // El operador ya confirmó el Pack del renglón 1 (PACK de 6): se conserva; el pendiente del renglón 3 no se inventa.
  estado = cambiarPackCompraRevision(estado, 1, '6')
  assert.equal(lineasPackCompraPendiente(estado).length, 1)
  assert.equal(motivoNoPuedeContinuarEnContingencia(estado, SIN_DUPLICADO), null)
  const payload = construirPayloadContingencia({ documento: { updatedAt: UPDATED_AT.toISOString() }, estado, duplicado: SIN_DUPLICADO, motivos: ['DECISION_OPERADOR'] })
  const [confirmado, pendiente] = payload.articulosConfirmados
  assert.equal(confirmado.actualizacionArticuloProveedor.usarPackCompra, true)
  assert.equal(confirmado.actualizacionArticuloProveedor.packCompra, '6.000000')
  assert.equal(Object.hasOwn(pendiente.actualizacionArticuloProveedor, 'packCompra'), false, 'sin decisión no viaja ningún Pack Compra')
  assert.equal(Object.hasOwn(pendiente.actualizacionArticuloProveedor, 'usarPackCompra'), false)
  // En NuevoComprobante el Pack pendiente llega nulo y la validación de registro (packCompraValido) lo rechaza.
  const { persistido } = await confirmar({ datos, payload })
  const sinRelacion = (id) => ({ ...ficha(id), pack_compra: null, relacion_existe: false })
  const [primero, segundo] = crearPrecargaComprobanteDesdeDocumento({
    documento: { id: DOC, estado: 'PENDIENTE' }, datos: persistido, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, proveedor: PROVEEDOR,
    articulosPorId: { 105: sinRelacion(105), 106: sinRelacion(106) }, tributos: CATALOGO.tributos, tributosRoles: CATALOGO.roles,
    generarUid: (linea) => `uid-${linea.numeroLinea}`, ahora: new Date(2026, 9, 10),
  }).formulario.items
  assert.equal(primero.packCompra, 6)
  assert.equal(segundo.packCompra, null)
  assert.equal(Object.hasOwn(segundo, 'packCompra'), true, 'la clave existe: NuevoComprobante lo valida')
  assert.equal(packCompraValido(segundo.packCompra), null)
  const ingreso = await readFile(new URL('../../frontend/src/components/comprobantes/NuevoComprobante.jsx', import.meta.url), 'utf8')
  assert.match(ingreso, /validarPackCompra\(errs\)/)
  assert.match(ingreso, /packCompraValido\(item\.packCompra\) == null/)
})

test('la contingencia exige decisión expresa y las condiciones mínimas', async () => {
  const datos = await documentoContingencia()
  const sinTotal = structuredClone(datos)
  sinTotal.totalesExtraidos.total = null
  assert.match(motivoNoPuedeContinuarEnContingencia(estadoReview(sinTotal, { resolverTotal: false }), SIN_DUPLICADO) ?? '', /total impreso/)
  const sinMatching = estadoReview(datos)
  sinMatching.lineas[3].confirmado = false
  assert.match(motivoNoPuedeContinuarEnContingencia(sinMatching, SIN_DUPLICADO), /Asociá cada artículo/)
  assert.equal(motivoNoPuedeContinuarEnContingencia(estadoReview(datos), SIN_DUPLICADO), null)
  // Lista blanca: la economía, las asociaciones o un resultado previo del borrador no viajan.
  const conEconomia = estadoReview(datos)
  conEconomia.datosDraft.interpretacionEconomicaConfirmada = { version: 1 }
  conEconomia.datosDraft.interpretacionDescuentosConfirmada = { version: 1 }
  conEconomia.datosDraft.resultadoRevision = { version: 1, estado: 'RESUELTO', confirmadoPorOperador: true, motivosContingencia: [] }
  conEconomia.datosDraft.lineas[0].resolucionEconomica = { estado: 'CONFIRMADA' }
  const enviado = construirPayloadContingencia({
    documento: { updatedAt: UPDATED_AT.toISOString() }, estado: conEconomia, duplicado: SIN_DUPLICADO, motivos: ['DECISION_OPERADOR', 'DECISION_OPERADOR'],
  })
  for (const clave of ['interpretacionEconomicaConfirmada', 'interpretacionDescuentosConfirmada', 'resultadoRevision']) {
    assert.equal(Object.hasOwn(enviado.datos, clave), false, clave)
  }
  assert.equal(enviado.datos.lineas.some((linea) => Object.hasOwn(linea, 'resolucionEconomica')), false)
  assert.deepEqual(enviado.salidaRevision, { estado: 'CONTINGENCIA', motivosContingencia: ['DECISION_OPERADOR'] })
  assert.equal(Object.hasOwn(enviado, 'reglasEconomicasTransitorias'), false)
  assert.equal(Object.hasOwn(enviado, 'conceptosEconomicosConfirmados'), false)
  // El backend no acepta una salida sin motivos cerrados, ni economía dentro de una contingencia.
  const payload = construirPayloadContingencia({
    documento: { updatedAt: UPDATED_AT.toISOString() }, estado: estadoReview(datos), duplicado: SIN_DUPLICADO, motivos: ['IA_PARCIAL'],
  })
  for (const alterar of [
    (p) => { p.salidaRevision.motivosContingencia = [] },
    (p) => { p.salidaRevision.motivosContingencia = ['OTRO'] },
    (p) => { p.salidaRevision.estado = 'RESUELTO' },
    (p) => { p.reglasEconomicasTransitorias = { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [] } } },
    (p) => { p.articulosConfirmados[0].resolucionEconomica = {} },
  ]) {
    const alterado = structuredClone(payload)
    alterar(alterado)
    await assert.rejects(confirmar({ datos, payload: alterado }), (e) => e.status === 400)
  }
})

test('analizar con IA, recibir PARCIAL o un error no activa contingencia ni modifica el documento', async () => {
  const datos = await documentoContingencia()
  const escrituras = []
  const db = new Proxy({
    compras_documentos: {
      findUnique: async () => ({ id: DOC, estado: 'PENDIENTE', pdf_nombre_original: 'f.pdf', pdf_page_count: 1, datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: UPDATED_AT }),
      updateMany: async () => { escrituras.push('documento') },
    },
    compras_proveedores: { findFirst: async () => ({ id: 7 }) },
    compras_articulos_cache: { findMany: async () => [] },
    compras_tributos_mapeo_proveedor: { findFirst: async () => null },
    compras_interpretacion_economica_proveedor: { findMany: async () => [] },
  }, { get: (o, p) => (p in o ? o[p] : { findFirst: async () => null, findMany: async () => [] }) })
  const estado = estadoReview(datos)
  for (const consultarIA of [
    async () => { throw new Error('caída del proveedor') },
    async () => ({ respuesta: { ...CASOS_INTEGRALES.descuentosAsociados.respuesta(), requiereOperador: true }, metadatos: {} }),
  ]) {
    const servicio = crearRevisionDocumentoComprasService({
      empresaHabilitadaIAIntegral: () => true, registrarIA: () => {}, interpretacionIntegral: { consultarIA },
    })
    const resultado = await servicio.sugerirInterpretacionIntegral({
      db, id: DOC, payload: construirPayloadInterpretacionIntegral(estado), empresaId: EMPRESA, usuarioId: 'u',
    }).catch((error) => error)
    assert.ok(['PARCIAL', 'NO_APLICABLE'].includes(resultado.estado) || resultado.code === 'IA_NO_DISPONIBLE', JSON.stringify({ estado: resultado.estado, code: resultado.code, status: resultado.status, message: resultado.message }))
  }
  assert.deepEqual(escrituras, [])
})

// ═════════════ precarga e ingreso ═════════════
test('la precarga de contingencia deja pendientes en null y no fabrica ítems ni costos', async () => {
  const datos = await documentoContingencia()
  const { persistido } = await contingencia({ datos, estado: estadoReview(datos) })
  const dto = precarga(persistido)
  assert.equal(dto.modo, 'CONTINGENCIA')
  assert.equal(esIngresoContingencia(dto), true)
  const [primero, segundo] = dto.formulario.items
  assert.equal(dto.formulario.items.length, 2, 'sólo los artículos con matching; ningún -99')
  assert.equal(dto.formulario.items.some((item) => item.hfsql_articulos_id === -99), false)
  assert.deepEqual([primero.cantidad, primero.precio_costo, primero.imp_interno_monto], [6, null, null])
  assert.deepEqual([segundo.cantidad, segundo.precio_costo], [null, null], 'nunca cero ni la cantidad OCR (36) ni el precio impreso')
  assert.deepEqual(segundo._pendientesContingencia, ['cantidad', 'precio_costo', 'imp_interno_monto'])
  assert.ok(dto.formulario.items.every((item) => item.actualizar_costo === false))
  assert.equal(primero.importe_linea, null)
  const { renglones, pie } = dto.metadataDocumental.pendientesContingencia
  assert.deepEqual(renglones.map((r) => [r.numeroLinea, r.motivo, r.importeImpreso]), [[2, 'DESCUENTO_SIN_ASOCIAR', '-1069.56'], [4, 'DESCUENTO_SIN_ASOCIAR', '-2979.00']])
  assert.deepEqual(pie.map((p) => [p.claveConcepto, p.motivo]), [['tributosGlobalesExtraidos:0', 'CONCEPTO_PIE_SIN_RESOLVER']])
  assert.equal(dto.formulario.tributosAdicionales.length, 0, 'un tributo sin ID local no se inventa')
  assert.equal(dto.formulario.totalManual, 31875.17)
  // La precarga de NuevoComprobante admite los nulls pendientes sin convertirlos.
  const inicial = prepararDatosInicialesNuevoComprobante({
    datosIniciales: dto, categorias: { Factura: { filtroTipo: () => true } }, tiposTodos: [TIPO], tiposIva: TIPOS_IVA,
  })
  assert.deepEqual(inicial.items.map((item) => [item.cantidad, item.precio_costo]), [[6, null], [null, null]])
})

test('ingreso: no se puede registrar con pendientes; al completar se usan los cálculos normales', async () => {
  const datos = await documentoContingencia()
  const { persistido } = await contingencia({ datos, estado: estadoReview(datos) })
  const dto = precarga(persistido)
  const metadata = dto.metadataDocumental
  const [primero, segundo] = dto.formulario.items
  assert.match(validarIngresoContingencia({ items: dto.formulario.items, metadata, pendientesRevisados: true }), /Completá los datos pendientes de 2 ítems/)
  // Un cambio programático del control no completa el campo.
  assert.deepEqual(completarCampoContingencia(segundo, 'cantidad', { source: 'prop' })._pendientesContingencia, segundo._pendientesContingencia)
  const items = [
    completar(primero, { precio_costo: 1051.13, imp_interno_monto: 0 }),
    completar(segundo, { cantidad: 36, precio_costo: 553.81, imp_interno_monto: 0 }),
  ]
  assert.deepEqual(items.map((item) => [item.importe_linea, item.importe_iva]), [
    ['6306.780000', '1324.423800'], ['19937.160000', '4186.803600'],
  ])
  assert.ok(items.every((item) => item.actualizar_costo === false), 'completar el precio no activa actualizar costo')
  assert.match(validarIngresoContingencia({ items, metadata, pendientesRevisados: false }), /revisaste los renglones/)
  assert.equal(validarIngresoContingencia({ items, metadata, pendientesRevisados: true }), null)
})

test('registro desde contingencia: recalcula, controla la diferencia y procesa el documento; lo inválido no escribe', async () => {
  const datos = await documentoContingencia()
  const { persistido } = await contingencia({ datos, estado: estadoReview(datos) })
  const dto = precarga(persistido)
  const [primero, segundo] = dto.formulario.items
  const items = [
    completar(primero, { precio_costo: 1051.13, imp_interno_monto: 0 }),
    completar(segundo, { cantidad: 36, precio_costo: 553.81, imp_interno_monto: 0 }),
  ]
  const percepcion = tributoElegido({ tributoId: 31, rolId: 2, importe: 120 })
  assert.equal(validarIngresoContingencia({ items, metadata: dto.metadataDocumental, pendientesRevisados: true, tributosAdicionales: [percepcion] }), null)
  const tributosAdicionales = [percepcion]
  const valido = await registrar(persistido, cuerpoRegistro({ formulario: dto.formulario, items, tributosAdicionales, total: 31875.17 }))
  assert.equal(valido.status, 201, JSON.stringify(valido.json ?? valido.error?.message))
  assert.deepEqual(valido.db.comprometido.find((item) => item.operacion === 'tributos.createMany').args.data
    .map((t) => [t.tributo_id, t.tributos_roles_id, t.importe]), [[31, 2, '120.000000']], 'el ID y el rol elegidos en el catálogo activo')
  const operaciones = valido.db.comprometido.map((item) => item.operacion)
  assert.deepEqual(operaciones, ['comprobante.create', 'detalle.createMany', 'iva.createMany', 'tributos.createMany', 'cc.create', 'documento.updateMany'])
  const detalle = valido.db.comprometido.find((item) => item.operacion === 'detalle.createMany').args.data
  assert.deepEqual(detalle.map((d) => d.importe_linea), ['6306.780000', '19937.160000'], 'importes recalculados por el backend')
  assert.equal(valido.db.comprometido.at(-1).args.data.estado, 'PROCESADO')

  const invalidos = {
    'precio pendiente': cuerpoRegistro({ formulario: dto.formulario, items: [items[0], { ...items[1], precio_costo: null }], tributosAdicionales, total: 31875.17 }),
    'cantidad cero': cuerpoRegistro({ formulario: dto.formulario, items: [items[0], { ...items[1], cantidad: 0 }], tributosAdicionales, total: 31875.17 }),
    'tributo sin ID': { ...cuerpoRegistro({ formulario: dto.formulario, items, total: 31875.17 }), tributos: [{ tributo_id: null, tributos_roles_id: 2, importe: 120 }] },
    'tributo sin rol': { ...cuerpoRegistro({ formulario: dto.formulario, items, total: 31875.17 }), tributos: [{ tributo_id: 31, tributos_roles_id: null, importe: 120 }] },
    'tributo en cero': { ...cuerpoRegistro({ formulario: dto.formulario, items, total: 31875.17 }), tributos: [{ tributo_id: 31, tributos_roles_id: 2, importe: 0 }] },
    'pie_otros.iibb positivo': cuerpoRegistro({ formulario: dto.formulario, items, pieOtros: { iibb: 120 }, total: 31875.17 }),
    'pie_otros.munic positivo': cuerpoRegistro({ formulario: dto.formulario, items, pieOtros: { munic: 120 }, total: 31875.17 }),
    'percepciones legadas': (() => {
      const { tributos, ...sinTributos } = cuerpoRegistro({ formulario: dto.formulario, items, tributosAdicionales, total: 31875.17 })
      return { ...sinTributos, percepciones: tributos.map(({ tributo_id, importe }) => ({ tributo_id, importe })) }
    })(),
    // Sin identidad explícita no se detecta "el mismo" tributo; un importe tributario que el total
    // impreso no respalda lo frena el control de diferencia.
    'importe tributario no respaldado por el total impreso': { ...cuerpoRegistro({ formulario: dto.formulario, items, total: 31875.17 }), tributos: [{ tributo_id: 31, tributos_roles_id: 2, importe: 120 }, { tributo_id: 31, tributos_roles_id: 2, importe: 10 }] },
    'total distinto del documental': cuerpoRegistro({ formulario: dto.formulario, items, tributosAdicionales, total: 31900 }),
  }
  const motivos = {
    'precio pendiente': /precio_costo/, 'cantidad cero': /cantidad debe ser mayor que cero/,
    'tributo sin ID': /tributo_id debe ser un entero positivo/, 'tributo sin rol': /tributos_roles_id debe ser un entero positivo/,
    'tributo en cero': /importe debe ser mayor que cero/, 'pie_otros.iibb positivo': /pie_otros.iibb no se admite/,
    'pie_otros.munic positivo': /pie_otros.munic no se admite/, 'percepciones legadas': /tributo y rol del catálogo/,
    'importe tributario no respaldado por el total impreso': /requiere aceptación explícita/, 'total distinto del documental': /no coincide/,
  }
  for (const [nombre, body] of Object.entries(invalidos)) {
    const salida = await registrar(persistido, body)
    assert.equal(salida.status, 400, `${nombre}: ${JSON.stringify(salida.json)}`)
    assert.match(salida.json.error, motivos[nombre], nombre)
    assert.deepEqual(salida.db.comprometido, [], `${nombre}: nada se escribe`)
  }
  // Control de diferencia: un costo incompleto deja el total reconstruido lejos del documental.
  const lejos = [items[0], completar(segundo, { cantidad: 36, precio_costo: 500, imp_interno_monto: 0 })]
  const bloqueado = await registrar(persistido, cuerpoRegistro({ formulario: dto.formulario, items: lejos, tributosAdicionales, total: 31875.17 }))
  assert.equal(bloqueado.status, 400)
  assert.match(bloqueado.json.error, /supera el 1%/)
  assert.deepEqual(bloqueado.db.comprometido, [])
})

test('contingencia con ICL no cero exige la configuración empresarial y no escribe si falta', async () => {
  const datos = await documentoContingencia()
  const { persistido } = await contingencia({ datos, estado: estadoReview(datos) })
  const dto = precarga(persistido)
  const [primero, segundo] = dto.formulario.items
  const items = [
    completar(primero, { precio_costo: 1051.13, imp_interno_monto: 0 }),
    completar(segundo, { cantidad: 36, precio_costo: 553.81, imp_interno_monto: 0 }),
  ]
  items[0] = { ...items[0], es_combustible: true, icl_unit: 1, idc_unit: 0 }
  const body = cuerpoRegistro({
    formulario: dto.formulario,
    items,
    tributosAdicionales: [tributoElegido({ tributoId: 31, rolId: 2, importe: 120 })],
    pieOtros: { imp_interno: 6 },
    total: 31881.17,
  })
  body.pie_otros.icl = 6

  const salida = await registrar(persistido, body, { destinosTributarios: new Map() })
  assert.equal(salida.status, 422)
  assert.equal(salida.json.codigo, 'DESTINOS_TRIBUTARIOS_NO_CONFIGURADOS')
  assert.match(salida.json.error, /destinos tributarios/i)
  assert.deepEqual(salida.db.comprometido, [], 'la validación ocurre antes de toda escritura')
})

test('reabrir contingencia no consulta a la IA ni escribe y muestra el estado de salida', async () => {
  const datos = await documentoContingencia()
  const { persistido } = await contingencia({ datos, estado: estadoReview(datos) })
  const escrituras = []
  const consultas = []
  const db = new Proxy({
    compras_documentos: {
      findUnique: async () => ({ id: DOC, estado: 'PENDIENTE', pdf_nombre_original: 'f.pdf', pdf_page_count: 1, datos_json: structuredClone(persistido), json_schema_version: 'compras_documento_v2', updated_at: UPDATED_AT }),
      updateMany: async () => { escrituras.push('documento') },
    },
  }, { get: (o, p) => (p in o ? o[p] : p === '$queryRaw' ? async () => [] : { findFirst: async () => null, findMany: async () => [] }) })
  const revision = await crearRevisionDocumentoComprasService({
    empresaHabilitadaIAIntegral: () => true, preseleccionar: async () => [], cargarTiposIva: async () => [],
    interpretacionIntegral: { consultarIA: async () => { consultas.push(1) } },
  }).obtenerRevision({ db, id: DOC, empresaId: EMPRESA })
  assert.deepEqual([consultas.length, escrituras.length], [0, 0])
  assert.equal(revision.documento.resultadoRevision.estado, 'CONTINGENCIA')
  assert.deepEqual([revision.documento.listoParaRegistrar, revision.documento.listoParaCompletarEnIngreso], [false, true])
})

test('volver a Review y confirmar RESUELTO reemplaza la contingencia', async () => {
  const caso = CASOS_INTEGRALES.descuentosAsociados
  const datos = await caso.documento()
  const { persistido } = await contingencia({ datos, estado: estadoReview(datos, { cantidades: { 1: '6.000000', 3: '36.000000' } }) })
  // Review reabierta sobre el documento en contingencia: análisis integral aplicado y confirmado.
  const estado = estadoReview(persistido, { cantidades: { 1: '6.000000', 3: '36.000000' } })
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIAIntegral: () => true, registrarIA: () => {}, cargarTiposIva: async () => [],
    interpretacionIntegral: { consultarIA: async () => ({ respuesta: caso.respuesta(), metadatos: {} }) },
  })
  const db = {
    compras_documentos: { findUnique: async () => ({ id: DOC, estado: 'PENDIENTE', datos_json: structuredClone(persistido), json_schema_version: 'compras_documento_v2', updated_at: UPDATED_AT }) },
    compras_proveedores: { findFirst: async () => ({ id: 7 }) },
    compras_articulos_cache: { findMany: async () => caso.maestros },
    compras_tributos_mapeo_proveedor: { findFirst: async () => null },
    compras_interpretacion_economica_proveedor: { findMany: async () => [] },
  }
  const respuesta = await servicio.sugerirInterpretacionIntegral({
    db, id: DOC, payload: construirPayloadInterpretacionIntegral(estado), empresaId: EMPRESA, usuarioId: 'u',
  })
  assert.equal(respuesta.estado, 'APLICABLE_INTEGRAL', JSON.stringify(respuesta.bloqueos))
  const sugerencia = structuredClone(respuesta)
  delete sugerencia.metadatos
  const registrado = registrarSugerenciaIntegralVigente(estado, sugerencia, construirClaveInsumosIntegral(estado, DOC), DOC)
  const sinPack = aceptarSugerenciaIntegral(registrado, undefined, { documentoId: DOC })
  // Recorrido normal: el operador decide el Pack Compra de cada artículo (UNIDADES = 1) antes de confirmar.
  const aplicado = persistido.lineas.filter((l) => l.tipoLinea === 'ARTICULO').reduce((actual, l) => cambiarPackCompraRevision(actual, l.numeroLinea, '1'), sinPack)
  const payload = construirPayloadConfirmacion({ documento: { updatedAt: UPDATED_AT.toISOString() }, estado: aplicado, duplicado: SIN_DUPLICADO })
  const confirmado = await confirmar({ datos: persistido, payload })
  assert.deepEqual(confirmado.persistido.resultadoRevision, { version: 1, estado: 'RESUELTO', confirmadoPorOperador: true, motivosContingencia: [] })
  assert.deepEqual([confirmado.resultado.documento.listoParaRegistrar, confirmado.resultado.documento.listoParaCompletarEnIngreso], [true, false])
  assert.equal(confirmado.aprendizajes.length, 1, 'la salida RESUELTO sí aprende')
})

test('las pantallas distinguen “Listo para registrar” de “Pendiente de completar en ingreso”', async () => {
  const leer = (ruta) => readFile(new URL(`../../frontend/src/components/${ruta}`, import.meta.url), 'utf8')
  const listado = await leer('documentos/DocumentosComprasPage.jsx')
  assert.match(listado, /listoParaCompletarEnIngreso === true && \(\s*<span[^>]*>Pendiente de completar en ingreso<\/span>/)
  assert.match(listado, /listoParaCompletarEnIngreso !== true && \(\s*<span[^>]*>Listo para registrar<\/span>/)
  const review = await leer('documentos/RevisionDocumentoComprasPage.jsx')
  assert.match(review, /Este documento se envió a contingencia/)
  assert.match(review, /await confirmarRevision\(documentoId, payload\)\s*\n\s*setDirty\(false\)\s*\n\s*navigate\(rutaIngresoDocumentoCompras\(documentoId\)\)/,
    'navega al ingreso sólo después de confirmar')
  const nuevo = await leer('comprobantes/NuevoComprobante.jsx')
  assert.match(nuevo, /<SESContingenciaIngreso/)
  assert.match(nuevo, /validarIngresoContingencia\(/)
  const panel = await leer('documentos/SESContinuarContingencia.jsx')
  assert.match(panel, /Continuar en NuevoComprobante/)
  assert.match(panel, /No se actualizarán costos automáticamente/)
})

test('multiempresa: el tributo resuelto viaja con el ID local de su catálogo y otro catálogo no lo reutiliza', async () => {
  // El mismo tributo conceptual tiene IDs distintos en cada empresa; ninguna constante decide nada.
  const catalogoA = CATALOGO
  const catalogoB = {
    tributos: [{ ...CATALOGO.tributos[0], tributosSubTablaID: 47 }],
    roles: [{ tributosRolesID: 2, nombre: 'Rol sintético' }],
  }
  const datos = await documentoContingencia()
  const estado = cambiarResolucionConceptoPieFactura(estadoReview(datos), 'tributosGlobalesExtraidos:0', {
    claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'TRIBUTO_SES',
    conceptoEstructural: null, tributoSesId: 31, tributosRolesID: 2,
  })
  const { persistido, db, aprendizajes } = await contingencia({ datos, estado })
  assert.deepEqual(db.intentos, [], 'la contingencia no aprende el mapeo tributario')
  assert.equal(aprendizajes.length, 0)

  const enA = precarga(persistido, catalogoA)
  assert.deepEqual(enA.formulario.tributosAdicionales.map((t) => [t.tributoSesId, t.tributosRolesID, t.importe]), [[31, 2, '120.00']])
  assert.deepEqual(enA.metadataDocumental.pendientesContingencia.pie, [])
  assert.deepEqual(enA.formulario.pieOtros, { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0 })
  assert.deepEqual(tributosIngresoContingencia({ tributosAdicionales: enA.formulario.tributosAdicionales }),
    [{ tributo_id: 31, tributos_roles_id: 2, importe: 120 }])

  // Con el catálogo de otra empresa el ID 31 no existe: queda pendiente y no se reutiliza.
  const enB = precarga(persistido, catalogoB)
  assert.deepEqual(enB.formulario.tributosAdicionales, [])
  assert.deepEqual(enB.metadataDocumental.pendientesContingencia.pie.map((p) => [p.claveConcepto, p.motivo]),
    [['tributosGlobalesExtraidos:0', 'TRIBUTO_SIN_ID_LOCAL']])
  assert.equal(seleccionarTributoContingencia(crearTributoContingencia('x'), enB.metadataDocumental.catalogoTributario, '31').tributoSesId, null)
  const elegidoB = tributoElegido({ tributoId: 47, rolId: 2, importe: 120, catalogo: catalogoB })
  assert.deepEqual(tributosIngresoContingencia({ tributosAdicionales: [elegidoB] }), [{ tributo_id: 47, tributos_roles_id: 2, importe: 120 }])
})

test('el ingreso manual sin documento conserva los campos históricos y las percepciones legadas', async () => {
  const datos = await documentoContingencia()
  const { persistido } = await contingencia({ datos, estado: estadoReview(datos) })
  const dto = precarga(persistido)
  const [primero, segundo] = dto.formulario.items
  const items = [
    completar(primero, { precio_costo: 1051.13, imp_interno_monto: 0 }),
    completar(segundo, { cantidad: 36, precio_costo: 553.81, imp_interno_monto: 0 }),
  ]
  const { tributos, documento_id, ...base } = cuerpoRegistro({ formulario: dto.formulario, items, pieOtros: { iibb: 120 }, total: 31875.17 })
  assert.deepEqual([tributos, documento_id], [[], DOC])
  const manual = await registrar(persistido, { ...base, percepciones: [{ tributo_id: 31, importe: 120 }] }, { catalogos: {} })
  assert.equal(manual.status, 201, JSON.stringify(manual.json ?? manual.error?.message))
  assert.deepEqual(manual.llamadasWinDev, [], 'el ingreso manual no consulta el catálogo')
  assert.equal(manual.db.comprometido.some((item) => item.operacion === 'documento.updateMany'), false)
  assert.deepEqual(manual.db.comprometido.find((item) => item.operacion === 'tributos.createMany').args.data
    .map((t) => [t.tributo_id, t.tributos_roles_id, t.importe]), [[31, 2, '120.000000']])
})

test('registro multiempresa: el backend valida tributo y rol contra el catálogo actual de la empresa autenticada', async () => {
  const catalogoA = { tributos: [{ ...CATALOGO.tributos[0], tributosSubTablaID: 31 }], roles: [{ tributosRolesID: 2, nombre: 'Rol A' }, { tributosRolesID: 12, nombre: 'Rol A2' }] }
  const catalogoB = { tributos: [{ ...CATALOGO.tributos[0], tributosSubTablaID: 47 }], roles: [{ tributosRolesID: 1, nombre: 'Rol B' }, { tributosRolesID: 18, nombre: 'Rol B2' }] }
  const catalogos = { [WINDEV_A]: catalogoA, [WINDEV_B]: catalogoB }
  const datos = await documentoContingencia()
  const { persistido } = await contingencia({ datos, estado: estadoReview(datos) })
  // La precarga se armó con el catálogo de A: su metadata no es prueba de pertenencia para B.
  const dto = precarga(persistido, catalogoA)
  const [primero, segundo] = dto.formulario.items
  const items = [
    completar(primero, { precio_costo: 1051.13, imp_interno_monto: 0 }),
    completar(segundo, { cantidad: 36, precio_costo: 553.81, imp_interno_monto: 0 }),
  ]
  const con = (tributo_id, tributos_roles_id) => ({
    ...cuerpoRegistro({ formulario: dto.formulario, items, total: 31875.17 }),
    tributos: [{ tributo_id, tributos_roles_id, importe: 120 }],
  })
  const filasTributo = (salida) => salida.db.comprometido.find((item) => item.operacion === 'tributos.createMany')
    .args.data.map((t) => [t.tributo_id, t.tributos_roles_id])

  const enA = await registrar(persistido, con(31, 2), { windevApiUrl: WINDEV_A, catalogos })
  assert.equal(enA.status, 201, JSON.stringify(enA.json))
  assert.deepEqual(filasTributo(enA), [[31, 2]])
  assert.deepEqual(enA.llamadasWinDev, [`${WINDEV_A}apicompras/tributos`, `${WINDEV_A}apicompras/tributos-roles`], 'una carga por catálogo, de la empresa autenticada')

  const enB = await registrar(persistido, con(47, 1), { windevApiUrl: WINDEV_B, catalogos })
  assert.equal(enB.status, 201, JSON.stringify(enB.json))
  assert.deepEqual(filasTributo(enB), [[47, 1]])
  assert.ok(enB.llamadasWinDev.every((url) => url.startsWith(WINDEV_B)))

  const rechazos = [
    [con(31, 2), /tributo_id no existe en el catálogo de tributos de la empresa/, 'el ID de A en B'],
    [con(47, 2), /tributos_roles_id no existe en el catálogo de roles tributarios de la empresa/, 'tributo existente, rol inexistente'],
    [con(31, 1), /tributo_id no existe en el catálogo de tributos de la empresa/, 'rol existente, tributo inexistente'],
    // Un rol presente en el catálogo pero sin semántica en el contrato de cálculo sigue rechazado.
    [con(47, 18), /tributos_roles_id no está soportado/, 'rol del catálogo sin contrato de cálculo'],
  ]
  for (const [body, motivo, caso] of rechazos) {
    const salida = await registrar(persistido, body, { windevApiUrl: WINDEV_B, catalogos })
    assert.equal(salida.status, 400, caso)
    assert.match(salida.json.error, motivo, caso)
    assert.deepEqual(salida.db.comprometido, [], `${caso}: nada se escribe`)
  }
})

test('registro en contingencia con el catálogo tributario caído o inválido: se aborta sin escribir', async () => {
  const datos = await documentoContingencia()
  const { persistido } = await contingencia({ datos, estado: estadoReview(datos) })
  const dto = precarga(persistido)
  const [primero, segundo] = dto.formulario.items
  const items = [
    completar(primero, { precio_costo: 1051.13, imp_interno_monto: 0 }),
    completar(segundo, { cantidad: 36, precio_costo: 553.81, imp_interno_monto: 0 }),
  ]
  const body = cuerpoRegistro({ formulario: dto.formulario, items, tributosAdicionales: [tributoElegido({ tributoId: 31, rolId: 2, importe: 120 })], total: 31875.17 })
  const respuesta = (status, data) => () => ({ ok: status < 400, status, json: async () => data })
  const fallas = {
    'sin URL de WinDev': { windevApiUrl: null, catalogos: {} },
    'WinDev sin conexión': { catalogos: {} },
    'HTTP 500': { catalogos: { [WINDEV_A]: respuesta(500, { error: 'detalle interno' }) } },
    'respuesta no JSON': { catalogos: { [WINDEV_A]: () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x') } }) } },
    'catálogo vacío': { catalogos: { [WINDEV_A]: respuesta(200, []) } },
    'entrada inválida': { catalogos: { [WINDEV_A]: respuesta(200, [{ tributosSubTablaID: 'x' }]) } },
  }
  for (const [caso, opciones] of Object.entries(fallas)) {
    const salida = await registrar(persistido, body, opciones)
    assert.equal(salida.status, 503, caso)
    assert.equal(salida.json.error, 'No se pudo verificar el catálogo tributario de la empresa. Reintentá en unos minutos.', `${caso}: sin detalles internos`)
    assert.deepEqual(salida.db.comprometido, [], `${caso}: cero escrituras; el documento sigue PENDIENTE`)
  }
  // Sin tributos que verificar no se consulta el catálogo.
  const sinTributos = await registrar(persistido, { ...body, tributos: [], total: 31755.17 }, { catalogos: {} })
  assert.deepEqual(sinTributos.llamadasWinDev, [])
  assert.notEqual(sinTributos.status, 503)
})

test('el camino contingencia del registro no compara IDs tributarios fijos', async () => {
  // Se normalizan los saltos de línea: la prueba busca '\n}\n' y no debe depender de CRLF/LF del checkout.
  const fuente = (await readFile(new URL('../src/controllers/comprobantes.controller.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
  const inicioPertenencia = fuente.indexOf('const validarPertenenciaCatalogoTributario')
  const validacion = fuente.slice(fuente.indexOf('const validarTributosContingencia'), fuente.indexOf('\n}\n', inicioPertenencia))
  assert.ok(validacion.length > 0)
  assert.doesNotMatch(validacion, /TRIBUTO_[A-Z_]+|\b[489]\b/)
  const contingencia = fuente.slice(fuente.indexOf('if (esDocumentoOcrV2 && revisionEnContingencia'), fuente.indexOf('// En contingencia la referencia es el total impreso'))
  // 4.4-C: el catálogo se carga antes de la transacción (sin red dentro) y la contingencia lo usa.
  assert.match(contingencia, /validarPertenenciaCatalogoTributario\(\{ tributos: calculo\.tributosCalculados, catalogo: catalogoTributario \}\)/)
  const previo = fuente.slice(fuente.indexOf('// ── Autoridad tributaria'), fuente.indexOf('// ── Transacción principal'))
  assert.match(previo, /cargarCatalogoTributario\(\{ windevApiUrl: req\.contextoEmpresa\?\.windevApiUrl \}\)/)
  assert.doesNotMatch(contingencia, /TRIBUTO_[A-Z_]+|ROL_[A-Z_]+/)
})

// ═════════════ sólo cantidades realmente confirmadas ═════════════
const resolucion = (estado, cantidadSesPropuesta, cantidadSesConfirmada, motivo = null) => ({
  estado, cantidadSesPropuesta, cantidadSesConfirmada, origen: 'EVALUADOR', motivo,
})
const conCantidades = (estado, porLinea) => ({
  ...estado,
  lineas: Object.fromEntries(Object.entries(estado.lineas).map(([numero, linea]) => [
    numero, Object.hasOwn(porLinea, numero) ? { ...linea, resolucionCantidad: porLinea[numero] } : linea,
  ])),
})
const payloadDe = (estado) => construirPayloadContingencia({
  documento: { updatedAt: UPDATED_AT.toISOString() }, estado, duplicado: SIN_DUPLICADO, motivos: ['DECISION_OPERADOR'],
})

test('contingencia: una PROPUESTA no se eleva a confirmada; una CONFIRMADA se conserva exactamente', async () => {
  const datos = await documentoContingencia()
  const confirmada = resolucion('CONFIRMADA', '36.000000', '36.000000')
  const estado = conCantidades(estadoReview(datos), { 1: resolucion('PROPUESTA', '6.000000', null), 3: confirmada })
  const resumen = resumenContingencia(estado)
  assert.deepEqual(resumen.conCantidad.map((f) => [f.numeroLinea, f.cantidadSes]), [[3, '36.000000']])
  assert.deepEqual(resumen.sinCantidad.map((f) => f.numeroLinea), [1], 'la propuesta figura sin cantidad confirmada')
  const payload = payloadDe(estado)
  assert.deepEqual(payload.articulosConfirmados.map((a) => [a.numeroLinea, a.resolucionCantidad]), [[1, null], [3, confirmada]])
  const { persistido } = await confirmar({ datos, payload })
  const lineas = Object.fromEntries(persistido.lineas.map((l) => [l.numeroLinea, l]))
  assert.equal(Object.hasOwn(lineas[1], 'resolucionCantidad'), false)
  assert.deepEqual(lineas[3].resolucionCantidad, confirmada)
  const [uno, tres] = precarga(persistido).formulario.items
  assert.equal(uno.cantidad, null)
  assert.ok(uno._pendientesContingencia.includes('cantidad'), 'la cantidad propuesta queda pendiente en el ingreso')
  assert.equal(tres.cantidad, 36)
  assert.equal(tres._pendientesContingencia.includes('cantidad'), false)
})

test('contingencia: AMBIGUA, ausente o inválida quedan pendientes', async () => {
  const datos = await documentoContingencia()
  const casos = [
    resolucion('AMBIGUA', null, null, 'CANTIDAD_DOCUMENTAL_INVALIDA'),
    null,
    undefined,
    resolucion('CONFIRMADA', '6.000000', 'abc'),
    resolucion('CONFIRMADA', '6.000000', '0.000000'),
    resolucion('CONFIRMADA', '6.000000', null),
    resolucion('PROPUESTA', '6.000000', '6.000000'),
  ]
  for (const caso of casos) {
    assert.equal(resolucionCantidadConfirmadaParaContingencia(caso), null, JSON.stringify(caso))
    const payload = payloadDe(conCantidades(estadoReview(datos), { 1: caso }))
    assert.equal(payload.articulosConfirmados.find((a) => a.numeroLinea === 1).resolucionCantidad, null, JSON.stringify(caso))
  }
  const valida = resolucion('CONFIRMADA', '6.000000', '6.000000')
  const copia = resolucionCantidadConfirmadaParaContingencia(valida)
  assert.deepEqual(copia, valida)
  assert.notEqual(copia, valida, 'devuelve una copia')
})

test('contingencia: la presentación viaja sólo con una cantidad estrictamente confirmada', async () => {
  const datos = await documentoContingencia()
  const presentacion = { estado: 'CONFIRMADA', unidadesPorPresentacion: '6.000000', packVenta: '1.000000', origen: 'OPERADOR' }
  const base = conCantidades(estadoReview(datos), {
    1: resolucion('PROPUESTA', '36.000000', null),
    3: resolucion('CONFIRMADA', '216.000000', '216.000000'),
  })
  const estado = {
    ...base,
    resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: null },
    lineas: {
      ...base.lineas,
      1: { ...base.lineas[1], resolucionPresentacion: presentacion },
      3: { ...base.lineas[3], resolucionPresentacion: presentacion },
    },
  }
  const payload = payloadDe(estado)
  const [uno, tres] = payload.articulosConfirmados
  assert.equal(uno.resolucionCantidad, null)
  assert.equal(Object.hasOwn(uno, 'resolucionPresentacion'), false, 'una presentación con cantidad PROPUESTA no viaja')
  assert.deepEqual(tres.resolucionCantidad, resolucion('CONFIRMADA', '216.000000', '216.000000'))
  assert.deepEqual(tres.resolucionPresentacion, presentacion, 'la presentación confirmada con cantidad CONFIRMADA se conserva')
  const { persistido } = await confirmar({ datos, payload })
  const lineas = Object.fromEntries(persistido.lineas.map((l) => [l.numeroLinea, l]))
  assert.equal(Object.hasOwn(lineas[1], 'resolucionPresentacion'), false)
  assert.deepEqual(lineas[3].resolucionPresentacion, presentacion)
})

test('blindaje: el selector general de Review conserva su semántica', () => {
  // resolucionCantidadConfirmable sigue elevando una PROPUESTA válida (lo usa el camino RESUELTO).
  assert.deepEqual(resolucionCantidadConfirmable(resolucion('PROPUESTA', '6.000000', null)), resolucion('CONFIRMADA', '6.000000', '6.000000'))
  assert.deepEqual(resolucionCantidadConfirmable(resolucion('CONFIRMADA', '6.000000', '6.000000')), resolucion('CONFIRMADA', '6.000000', '6.000000'))
  assert.equal(resolucionCantidadConfirmable(resolucion('AMBIGUA', null, null)), null)
})
