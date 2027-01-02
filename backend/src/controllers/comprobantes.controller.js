import { randomUUID } from 'node:crypto'
import {
  consultarOperacionWinDevParaReconciliacion,
  ejecutarOperacionWinDev,
} from '../services/windevClient.js'
import { describirErrorRegistrable, registroIntegracionWinDev } from '../services/integracionWinDevLog.js'
import {
  ERROR_OPERADOR_NO_IDENTIFICADO,
  nombreOperador,
  sesionIdentificaOperador,
} from '../utils/operadorRegistro.js'
import {
  NumeracionInternaError,
  ValidacionNotaInternaError,
  obtenerSiguienteNumeracionInterna,
  validarDatosNotaInterna,
} from '../services/numeracionInternaService.js'
import {
  CalculoComprobanteComprasError,
  calcularComprobanteCompras,
  netoSinIvaNoRepresentado,
} from '../services/calculoComprobanteComprasService.js'
import {
  documentoComprasListoParaCompletarEnIngreso,
  documentoComprasListoParaRegistrar,
  revisionConfirmadaConLineasResueltas,
} from '../services/listoParaRegistrarDocumentoComprasService.js'
import {
  resultadoRevisionValido,
  revisionEnContingencia,
  totalDocumentalConfirmado as totalImpresoConfirmadoEnRevision,
} from '../utils/resultadoRevision.js'
import {
  CLASIFICACION_DIFERENCIA_TOTAL,
  clasificarDiferenciaTotal,
  obtenerTotalComprobanteConfirmado,
} from '../services/controlDiferenciaTotalComprasService.js'
import { compararDecimal, sumarDecimal } from '../utils/decimalCompras.js'
import { reservaTrabajoDocumentoService } from '../services/reservaTrabajoDocumentoService.js'
import documentosComprasService, {
  DocumentosComprasError,
  validarDocumentoId,
} from '../services/documentosComprasService.js'
import { enviarPdfDocumental } from '../utils/respuestaPdf.js'
import {
  CatalogoTributarioNoDisponibleError,
  cargarCatalogoTributarioEmpresa,
} from '../services/catalogoTributarioEmpresaService.js'
import {
  DestinoTributarioEmpresaError,
  destinosTributariosRequeridos,
  leerDestinosTributariosEmpresa,
  resolverDestinosTributariosRequeridos,
} from '../services/destinosTributariosEmpresaService.js'

import { ConsultaComprobantesError, consultarListadoComprobantes } from '../services/listadoComprobantesService.js'
import { buscarDocumentoDeComprobante, consultarDetalleComprobante } from '../services/detalleComprobanteService.js'
import { consultarDetallePago } from '../services/detallePagoService.js'
import { consultarActo, consultarAplicacionesDeComprobante } from '../services/aplicacionesConsultaService.js'

// IDs en tributosSubTabla.fic de HFSQL
const TRIBUTO_IVA         = 1
const TIMEOUT_TRANSACCION_COMPROBANTE_MS = 40000
const TIPOS_NOTA_INTERNA = new Set(['NDInt_Cmp', 'NCInt_Cmp'])
const CODIGO_CONFLICTO_CIERRE_DOCUMENTO = 'DOCUMENTO_CIERRE_CONFLICTO'
const ENDPOINT_ACTUALIZAR_ARTICULOS_STOCK = '/apicompras/comprobantes/actualizar-articulos-stock'

// Diagnóstico de la integración (integracionWinDevLog.js). La empresa sale sólo del contexto autenticado. Nunca altera el resultado de la petición.
const anotarIntegracion = (registro, req, entrada) => {
  try {
    const { empresaId, razonSocial, postgresDatabase } = req.contextoEmpresa ?? {}
    registro.registrar({ empresa: { empresaId, razonSocial, postgresDatabase }, ...entrada })
  } catch {
    // Un fallo del log no cambia la registración, la integración ni la reconciliación.
  }
}

// Qué pasó cuando la registración falló DESPUÉS de haber enviado la operación a WinDev. Un ERROR de WinDev revierte limpiamente; cualquier otro
// fallo puede dejar HFSQL modificado sin comprobante en PostgreSQL.
const incidenteTrasEnvio = (envio, error) => {
  if (error instanceof WinDevIntegrationError) {
    return { evento: 'INTEGRACION_ERROR', critico: false, transaccionPostgresql: 'REVERTIDA' }
  }
  const aplicada = envio.integracion?.estado === 'APLICADA'
  return {
    evento: aplicada ? 'INCIDENTE_APLICADA_SIN_PERSISTIR' : 'INCIDENTE_SIN_CONFIRMAR_Y_SIN_PERSISTIR',
    critico: true,
    transaccionPostgresql: 'NO_CONFIRMADA',
    errorPostgresql: describirErrorRegistrable(error),
  }
}

const datosDeEnvio = (envio) => ({
  operacionId: envio.operacionId,
  endpoint: envio.endpoint,
  comprobante: envio.comprobante,
  estadoIntegracion: envio.integracion?.estado ?? 'SIN_RESPUESTA',
  detalle: envio.integracion?.error ?? null,
  respuesta: envio.integracion?.resultado ?? null,
  payload: envio.payload,
  diagnostico: envio.integracion?.diagnostico ?? null,
})

const obtenerWindevUrlEmpresarial = (windevApiUrl) => {
  if (typeof windevApiUrl !== 'string' || windevApiUrl.trim() === '') {
    throw new Error('windevApiUrl empresarial no configurada')
  }

  let url
  try {
    url = new URL(windevApiUrl)
  } catch {
    throw new Error('windevApiUrl empresarial no tiene un formato válido')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('windevApiUrl empresarial debe utilizar HTTP o HTTPS')
  }
  if (url.search || url.hash) {
    throw new Error('windevApiUrl empresarial no debe incluir query ni fragmento')
  }

  url.pathname = url.pathname.replace(/\/+$/, '')
  return url.toString().replace(/\/$/, '')
}

class WinDevIntegrationError extends Error {
  constructor(message, { detalle, operacionId, resultado }) {
    super(message)
    this.name = 'WinDevIntegrationError'
    this.detalle = detalle
    this.operacionId = operacionId
    this.resultado = resultado
  }
}

class CierreDocumentoError extends Error {
  constructor(message, status = 409) {
    super(message)
    this.name = 'CierreDocumentoError'
    this.status = status
    this.codigo = status === 409 ? CODIGO_CONFLICTO_CIERRE_DOCUMENTO : undefined
  }
}

// Un documento sólo se registra si su Review está confirmada: RESUELTO y listo para registrar, o
// CONTINGENCIA confirmada por el operador y lista para completarse en este ingreso. En contingencia
// la economía viene íntegramente del cuerpo de NuevoComprobante y se recalcula aquí.
// En V2 toda confirmación documental deja «resultadoRevision»: sin ella el documento nunca se confirmó o la anuló una confirmación económica posterior.
const revisionDocumentoConfirmada = (datos) => revisionConfirmadaConLineasResueltas(datos)
  && (datos.schemaVersion !== 'compras_documento_v2' || resultadoRevisionValido(datos.resultadoRevision))
  && (documentoComprasListoParaRegistrar({ jsonSchemaVersion: datos.schemaVersion, datos })
    || documentoComprasListoParaCompletarEnIngreso({ jsonSchemaVersion: datos.schemaVersion, datos }))

const prepararControlDiferenciaTotal = ({
  calculo,
  totalDocumental,
  aceptaDiferencia,
  usuarioId,
}) => {
  if (!calculo.tieneTotalReconstruidoIndependiente) return null

  const control = clasificarDiferenciaTotal({
    totalDocumental,
    totalCalculado: calculo.totalReconstruido,
  })
  if (control.clasificacion === CLASIFICACION_DIFERENCIA_TOTAL.BLOQUEADA) {
    throw new CalculoComprobanteComprasError(
      'La diferencia entre el Total SES y el Total Final Documental supera el 1%. Revisá la composición económica y fiscal antes de registrar.',
    )
  }
  if (control.clasificacion === CLASIFICACION_DIFERENCIA_TOTAL.REQUIERE_ACEPTACION
    && aceptaDiferencia !== true) {
    throw new CalculoComprobanteComprasError(
      'La diferencia entre el Total SES y el Total Final Documental requiere aceptación explícita.',
    )
  }

  const aceptada = control.clasificacion
    === CLASIFICACION_DIFERENCIA_TOTAL.REQUIERE_ACEPTACION
  return {
    totalCalculadoControl: calculo.totalReconstruido,
    diferenciaCalculoAbs: control.diferenciaAbsoluta,
    diferenciaAceptadaPorUsuarioId: aceptada ? usuarioId : null,
    diferenciaAceptadaAt: aceptada ? new Date() : null,
  }
}
// Ingreso que completa una revisión en CONTINGENCIA: los tributos del pie llegan sólo por el canal
// genérico `tributos`, con el ID y el rol del catálogo local de la empresa elegidos o confirmados
// por el operador. Los campos históricos IIBB/Municipal y las percepciones legadas no son fuente
// tributaria aquí (darían un ID supuesto). La pertenencia de cada tributo y rol se verifica contra
// el catálogo que el backend carga para la empresa autenticada; ningún ID se interpreta por su
// número. Una duplicación con los impuestos de línea no tiene identidad explícita que permita
// detectarla: la cubre el control de diferencia contra el total impreso.
const validarTributosContingencia = ({ body, calculo }) => {
  if (Object.hasOwn(body, 'percepciones') || !Array.isArray(body.tributos)) {
    throw new CalculoComprobanteComprasError(
      'En un ingreso en contingencia los tributos deben informarse con su tributo y rol del catálogo',
    )
  }
  for (const campo of ['iibb', 'munic']) {
    const valor = body.pie_otros?.[campo]
    if (valor != null && valor !== '' && Number(valor) !== 0) {
      throw new CalculoComprobanteComprasError(
        `pie_otros.${campo} no se admite en un ingreso en contingencia: informá el tributo del catálogo`,
      )
    }
  }
  calculo.tributosCalculados.forEach((tributo, indice) => {
    if (compararDecimal(tributo.importe, '0') <= 0) {
      throw new CalculoComprobanteComprasError(`tributos[${indice}].importe debe ser mayor que cero`)
    }
  })
}

const validarPertenenciaCatalogoTributario = ({ tributos, catalogo }) => {
  tributos.forEach((tributo, indice) => {
    if (!catalogo.tributos.has(Number(tributo.tributo_id))) {
      throw new CalculoComprobanteComprasError(
        `tributos[${indice}].tributo_id no existe en el catálogo de tributos de la empresa`,
      )
    }
    if (!catalogo.roles.has(Number(tributo.tributos_roles_id))) {
      throw new CalculoComprobanteComprasError(
        `tributos[${indice}].tributos_roles_id no existe en el catálogo de roles tributarios de la empresa`,
      )
    }
  })
}

// Percepciones manuales (vienen en body.percepciones[])
// TRIBUTO_IIBB  = 5  → tributo_id en el array
// TRIBUTO_MUNIC = 7  → tributo_id en el array

// =============================================================================
// GET /api/comprobantes — listado operativo, sólo lectura
// =============================================================================
export const listarComprobantes = async (req, res, next) => {
  try {
    res.json({ ok: true, ...await consultarListadoComprobantes(req.prismaEmpresa, req.query) })
  } catch (error) {
    if (error instanceof ConsultaComprobantesError) {
      return res.status(error.status).json({ ok: false, error: error.message })
    }
    next(error)
  }
}

// GET /api/comprobantes/:id
export const obtenerComprobante = async (req, res, next) => {
  try {
    const data = await consultarDetalleComprobante(req.prismaEmpresa, req.params.id, { empresaId: req.contextoEmpresa.empresaId })
    if (!data) return res.status(404).json({ ok: false, error: 'El comprobante no está disponible.' })
    res.json({ ok: true, data })
  } catch (error) {
    if (error instanceof ConsultaComprobantesError) return res.status(error.status).json({ ok: false, error: error.message })
    next(error)
  }
}

// El contexto de la respuesta identifica la consulta, no autentica peticiones posteriores.
const alcanceDelDetalle = (req) => ({
  sesionId: req.auth.sesionId,
  empresaId: req.contextoEmpresa.empresaId,
  usuarioId: req.auth.usuarioId,
})

// GET /api/comprobantes/pagos/:id (Orden de Pago o anticipo)
export const obtenerPago = async (req, res, next) => {
  try {
    const data = await consultarDetallePago(req.prismaEmpresa, req.params.id, { empresaId: req.contextoEmpresa.empresaId, usuarioId: req.auth.usuarioId })
    if (!data) return res.status(404).json({ ok: false, error: 'El pago no está disponible.' })
    res.json({ ok: true, data: { ...data, alcance: alcanceDelDetalle(req) } })
  } catch (error) {
    if (error instanceof ConsultaComprobantesError) return res.status(error.status).json({ ok: false, error: error.message })
    next(error)
  }
}

// GET /api/comprobantes/:id/aplicaciones y /api/comprobantes/actos/:id (documento 14, sección 29.5). Sólo lectura.
const consultarVinculos = (consultar, noDisponible, incluirAlcance = false) => async (req, res, next) => {
  try {
    const data = await consultar(req.prismaEmpresa, req.params.id, { empresaId: req.contextoEmpresa.empresaId, usuarioId: req.auth.usuarioId })
    if (!data) return res.status(404).json({ ok: false, error: noDisponible })
    res.json({ ok: true, data: incluirAlcance ? { ...data, alcance: alcanceDelDetalle(req) } : data })
  } catch (error) {
    if (error instanceof ConsultaComprobantesError) return res.status(error.status).json({ ok: false, error: error.message })
    next(error)
  }
}
export const obtenerAplicaciones = consultarVinculos(consultarAplicacionesDeComprobante, 'El comprobante no está disponible.')
export const obtenerActo = consultarVinculos(consultarActo, 'El acto no está disponible.', true)

// GET /api/comprobantes/:id/pdf
// Lectura del original archivado: no depende de ocr.habilitado. El documento lo decide el comprobante, nunca la petición.
export const crearAbrirPdfComprobante = ({ service = documentosComprasService } = {}) => async (req, res, next) => {
  try {
    const documentoId = await buscarDocumentoDeComprobante(req.prismaEmpresa, req.params.id)
    if (!documentoId) return res.status(404).json({ ok: false, error: 'El documento original no está disponible.' })
    const pdf = await service.abrirPdf({ db: req.prismaEmpresa, empresaId: req.contextoEmpresa.empresaId, id: documentoId })
    enviarPdfDocumental(res, next, pdf)
  } catch (error) {
    if (error instanceof ConsultaComprobantesError) return res.status(error.status).json({ ok: false, error: error.message })
    next(error)
  }
}
export const abrirPdfComprobante = crearAbrirPdfComprobante()

// =============================================================================
// GET /api/comprobantes/tipos
// =============================================================================
export const getTiposComprobante = async (req, res, next) => {
  try {
    const tipos = await req.prismaEmpresa.compras_comprobantes_tipo.findMany({
      orderBy: { id: 'asc' }
    })
    res.json({ ok: true, data: tipos })
  } catch (error) {
    next(error)
  }
}

// =============================================================================
// GET /api/comprobantes/verificar-duplicado
// Query params: proveedor_id, punto_venta, numero_comprobante, comprobante_tipo_id
// =============================================================================
export const verificarDuplicado = async (req, res, next) => {
  try {
    const { proveedor_id, punto_venta, numero_comprobante, comprobante_tipo_id } = req.query

    if (!proveedor_id || !punto_venta || !numero_comprobante || !comprobante_tipo_id) {
      return res.json({ ok: true, duplicado: false })
    }

    const existente = await req.prismaEmpresa.compras_comprobantes.findFirst({
      where: {
        proveedor_id:        Number(proveedor_id),
        punto_venta:         Number(punto_venta),
        numero_comprobante:  Number(numero_comprobante),
        comprobante_tipo_id: Number(comprobante_tipo_id),
      },
      select: { id: true }
    })

    res.json({ ok: true, duplicado: !!existente, comprobante_id: existente?.id || null })
  } catch (error) {
    next(error)
  }
}

const eliminarComprobantePendiente = async (db, comprobanteId) => {
  await db.$transaction(async (tx) => {
    await tx.compras_documentos.updateMany({
      where: {
        comprobante_id: comprobanteId,
        estado: 'PROCESADO',
      },
      data: {
        estado: 'PENDIENTE',
        comprobante_id: null,
        procesado_at: null,
        procesado_por_usuario_id: null,
        updated_at: new Date(),
      },
    })
    await tx.compras_comprobantes.delete({
      where: {
        id: comprobanteId,
        estado_integracion: 'PENDIENTE',
      },
    })
  })
}

// =============================================================================
// GET /api/comprobantes/reconciliar-pendientes
// =============================================================================
export const crearReconciliarPendientes = ({ registro = registroIntegracionWinDev } = {}) => async (req, res, next) => {
  try {
    const db = req.prismaEmpresa
    const pendientes = await db.compras_comprobantes.findMany({
      where: {
        estado_integracion: 'PENDIENTE',
        operacion_id: { not: null },
      },
      include: {
        compras_proveedores: { select: { razon_social: true } },
        compras_comprobantes_tipo: { select: { descrip_abrev: true } },
      },
      orderBy: { id: 'asc' },
    })

    if (pendientes.length === 0) {
      return res.json({ ok: true, hayPendientes: false, resueltos: [] })
    }

    let windevUrl
    try {
      windevUrl = obtenerWindevUrlEmpresarial(req.contextoEmpresa.windevApiUrl)
    } catch {
      return res.json({
        ok: true,
        hayPendientes: true,
        pendientes: pendientes.map(formatearComprobantePendiente),
        resueltos: [],
      })
    }

    const resueltos = []
    const noResueltos = []

    for (const comprobante of pendientes) {
      const resultado = await consultarOperacionWinDevParaReconciliacion(
        windevUrl,
        comprobante.operacion_id
      )
      const anotar = (entrada) => anotarIntegracion(registro, req, {
        operacionId: comprobante.operacion_id,
        comprobante: {
          id: comprobante.id,
          tipoId: comprobante.comprobante_tipo_id,
          tipo: comprobante.compras_comprobantes_tipo?.descrip_abrev ?? null,
          proveedorId: comprobante.proveedor_id,
          proveedor: comprobante.compras_proveedores?.razon_social ?? null,
          puntoVenta: comprobante.punto_venta,
          numero: comprobante.numero_comprobante,
          fecha: comprobante.fecha,
          total: comprobante.total?.toString?.() ?? null,
        },
        estadoIntegracion: resultado.estado,
        detalle: resultado.error ?? null,
        respuesta: resultado.resultado ?? null,
        diagnostico: resultado.diagnostico ?? null,
        ...entrada,
      })
      const persistir = async (accion) => {
        try {
          await accion()
        } catch (error) {
          anotar({ evento: 'INCIDENTE_RECONCILIACION_SIN_PERSISTIR', critico: true, transaccionPostgresql: 'NO_CONFIRMADA', errorPostgresql: describirErrorRegistrable(error) })
          throw error
        }
      }

      if (resultado.estado === 'APLICADA') {
        const resultadoWinDev = resultado.resultado
        const actualizoStock =
          Number(resultadoWinDev?.stockMovId || 0) > 0 ||
          Number(resultadoWinDev?.itemsStockProcesados || 0) > 0

        await persistir(() => db.compras_comprobantes.update({
          where: { id: comprobante.id },
          data: {
            estado_integracion: 'APLICADA',
            fecha_actualizacion_stock: actualizoStock ? new Date() : null,
          },
        }))
        anotar({ evento: 'RECONCILIACION_APLICADA', transaccionPostgresql: 'CONFIRMADA' })
        resueltos.push({ id: comprobante.id, estado: 'APLICADA' })
        continue
      }

      if (resultado.estado === 'ERROR' || resultado.estado === 'NO_ENCONTRADA') {
        await persistir(() => eliminarComprobantePendiente(db, comprobante.id))
        anotar({ evento: 'RECONCILIACION_COMPROBANTE_ELIMINADO', motivo: resultado.estado, transaccionPostgresql: 'CONFIRMADA' })
        resueltos.push({ id: comprobante.id, estado: resultado.estado, eliminado: true })
        continue
      }

      anotar({ evento: 'RECONCILIACION_SIN_RESOLVER' })
      noResueltos.push(formatearComprobantePendiente(comprobante))
    }

    res.json({
      ok: true,
      hayPendientes: noResueltos.length > 0,
      pendientes: noResueltos,
      resueltos,
    })
  } catch (error) {
    next(error)
  }
}

export const reconciliarPendientes = crearReconciliarPendientes()

const formatearComprobantePendiente = (comprobante) => ({
  id: comprobante.id,
  proveedor: comprobante.compras_proveedores.razon_social,
  tipo: comprobante.compras_comprobantes_tipo.descrip_abrev,
  puntoVenta: comprobante.punto_venta,
  numero: comprobante.numero_comprobante,
  fecha: comprobante.fecha,
  total: comprobante.total,
  operacionID: comprobante.operacion_id,
})

// =============================================================================
// POST /api/comprobantes/registrar
// =============================================================================
// ICL, IDC e impuesto interno calculados desde los ítems se registran con el tributo y el rol que la
// empresa configuró para cada destino (compras_tributos_destino_empresa). Un ID local nunca decide el
// destino. Un tributo informado aparte con la identidad de un destino con importe calculado se
// contaría dos veces: se rechaza.
const validarTributosSinDuplicarDestinos = ({ tributos, destinos }) => {
  for (const tributo of tributos) {
    for (const configuracion of destinos.values()) {
      if (Number(tributo.tributo_id) === configuracion.tributoSesId
        && Number(tributo.tributos_roles_id) === configuracion.tributosRolesID) {
        throw new CalculoComprobanteComprasError(
          'Un tributo informado coincide con un destino tributario ya calculado en los ítems',
        )
      }
    }
  }
}

// PackCompra pertenece a la relación proveedor-artículo (WinDev/HFSQL). Cada renglón puede informar el PackCompra
// operativo (pack_compra) aunque no pida escribirlo; actualizar_pack_compra controla únicamente la escritura en HFSQL.
// 0, vacío o inválido nunca es un PackCompra confirmado. Un mismo artículo no puede informar valores distintos en el
// mismo comprobante, con o sin flag de escritura: no hay regla de prioridad y el operador debe resolverlo.
const PACK_COMPRA_MAXIMO = 99_999_999
const PACK_COMPRA_ERROR = 'pack_compra debe ser un número positivo para informar o actualizar el Pack Compra de un artículo'
const normalizarPackCompra = (valor) => {
  const numero = typeof valor === 'string' ? Number(valor.trim() === '' ? Number.NaN : valor) : valor
  return typeof numero === 'number' && Number.isFinite(numero) && numero > 0 && numero <= PACK_COMPRA_MAXIMO ? numero : null
}
export const validarActualizacionPackCompra = (items) => {
  const porArticulo = new Map()
  for (const item of Array.isArray(items) ? items : []) {
    const actualiza = item?.actualizar_pack_compra === true
    const informado = item?.pack_compra !== undefined && item?.pack_compra !== null
    if (!actualiza && !informado) continue
    const articuloId = Number(item.hfsql_articulos_id)
    const pack = normalizarPackCompra(item.pack_compra)
    if (articuloId === -99) {
      if (actualiza) return PACK_COMPRA_ERROR
      continue
    }
    if (pack == null) return PACK_COMPRA_ERROR
    if (porArticulo.has(articuloId) && porArticulo.get(articuloId) !== pack) {
      return `El artículo ${articuloId} tiene Pack Compra distintos (${porArticulo.get(articuloId)} y ${pack}) en el mismo comprobante: unificá el valor antes de registrar`
    }
    porArticulo.set(articuloId, pack)
  }
  return null
}

export const crearRegistrarComprobante = ({
  cargarCatalogoTributario = cargarCatalogoTributarioEmpresa,
  leerDestinosTributarios = leerDestinosTributariosEmpresa,
  reservas = reservaTrabajoDocumentoService,
  registro = registroIntegracionWinDev,
} = {}) => async (req, res, next) => {
  const db = req.prismaEmpresa
  // Rastro de lo enviado a WinDev, disponible también si la transacción falla.
  let envioWinDev = null
  let transaccionConfirmada = false
  // Reserva exclusiva de la factura (sólo cuando la petición trae el token de reserva; el middleware ya la validó al entrar). Dentro de la transacción
  // principal se toma el advisory lock de la reserva, que se retiene hasta el commit o rollback, y la reserva se libera en el mismo cierre. No altera
  // ninguna regla de registración: sin reserva este bloque no hace nada.
  const reserva = req.reservaDocumento ?? null
  const {
    comprobante_tipo_id,
    proveedor_id,
    punto_venta,
    numero_comprobante,
    fecha,
    fecha_vto,
    subtotal,
    total,
    observaciones,
    items             = [],
    percepciones      = [],
    tributos,
    remitos_ids       = [],
    iva_detalle_manual,      // filas IVA desde el pie (simplificado o ajuste manual)
    pie_otros,               // { icl, idc, imp_interno, iibb, munic }
    modo_ingreso,            // 'detallado' | 'simplificado'
    periodo_fiscal,          // 'MM/YYYY' — período de imputación fiscal
    documento_id,
    acepta_diferencia_calculo,
    netos_fiscales,          // { no_gravado, exento } — importes del pie sin IVA (sólo comprobantes con pie fiscal con netos)
  } = req.body

  if (!sesionIdentificaOperador(req.auth)) {
    return res.status(401).json({ ok: false, error: ERROR_OPERADOR_NO_IDENTIFICADO })
  }

  if (Object.hasOwn(req.body, 'tributos') && Object.hasOwn(req.body, 'percepciones')) {
    return res.status(400).json({
      ok: false,
      error: 'No se pueden informar simultáneamente tributos y percepciones',
    })
  }

  if (!comprobante_tipo_id || !proveedor_id || !fecha) {
    return res.status(400).json({
      ok: false,
      error: 'Faltan campos obligatorios: comprobante_tipo_id, proveedor_id, fecha'
    })
  }

  try {
    const documentoId = documento_id == null ? null : validarDocumentoId(documento_id)
    const tipo = await db.compras_comprobantes_tipo.findUnique({
      where: { id: Number(comprobante_tipo_id) }
    })
    if (!tipo) {
      return res.status(400).json({ ok: false, error: 'Tipo de comprobante no encontrado' })
    }

    const esFiscal    = tipo.cbte_fiscal
    const esNotaInterna = TIPOS_NOTA_INTERNA.has(tipo.descrip_abrev)
    const factor      = tipo.factor
    const hfsqlTipoId = tipo.hfsql_comprobante_tipo_id
    const datosNotaInterna = esNotaInterna
      ? validarDatosNotaInterna({
          proveedorId: proveedor_id,
          fecha,
          motivo: observaciones,
          total,
          items,
        })
      : null
    const actualizarStock = req.body.actualizar_stock === true
    const depositoId = Number(req.body.deposito_id)
    if (actualizarStock && (!Number.isInteger(depositoId) || depositoId <= 0)) {
      return res.status(400).json({
        ok: false,
        error: 'deposito_id es obligatorio y debe ser un entero positivo cuando se actualiza stock',
      })
    }
    for (const item of items) {
      if (item.actualizar_codigo_proveedor !== true) continue
      if (
        Number(item.hfsql_articulos_id) === -99
        || typeof item.codigo_proveedor !== 'string'
        || !item.codigo_proveedor.trim()
      ) {
        return res.status(400).json({
          ok: false,
          error: 'codigo_proveedor es obligatorio para actualizar el código de un artículo',
        })
      }
    }
    const errorPackCompra = validarActualizacionPackCompra(items)
    if (errorPackCompra) return res.status(400).json({ ok: false, error: errorPackCompra })
    // Netos en la cabecera: comprobantes fiscales A con pie (con artículos o simplificado). B, C, notas de débito sin artículos, notas internas y
    // remitos conservan su tratamiento y dejan los campos en NULL.
    const conNetosFiscales = esFiscal === true && tipo.letra === 'A' && !String(tipo.descrip_abrev).startsWith('NDCmp_')
      && (modo_ingreso === 'simplificado' || (modo_ingreso === 'detallado' && items.length > 0))
    const calculo = calcularComprobanteCompras({
      netosFiscales: conNetosFiscales ? (netos_fiscales ?? {}) : null,
      items,
      percepciones,
      tributos,
      ivaDetalleManual: iva_detalle_manual,
      pieOtros: pie_otros,
      subtotalInformado: subtotal,
      totalInformado: total,
      usarPieFiscalConfirmado: modo_ingreso === 'detallado' || modo_ingreso === 'simplificado',
      subtotalIndependiente: modo_ingreso === 'simplificado' && !esNotaInterna,
    })
    const itemsNormalizados = calculo.itemsCalculados

    const itemsReales = itemsNormalizados.filter(i => Number(i.hfsql_articulos_id) !== -99)
    const hayIntegracionWinDev = itemsReales.length > 0 && (
      actualizarStock
      || itemsReales.some(i => i.actualizar_costo === true)
      || itemsReales.some(i => i.actualizar_codigo_proveedor === true)
      || itemsReales.some(i => i.actualizar_pack_compra === true)
    )
    const operacionId = hayIntegracionWinDev ? randomUUID() : null

    let proveedorHfsqlId = null
    if (hayIntegracionWinDev) {
      const proveedor = await db.compras_proveedores.findUnique({
        where: { id: Number(proveedor_id) },
        select: { hfsql_proveedores_id: true },
      })
      proveedorHfsqlId = proveedor?.hfsql_proveedores_id
    }
    let windevUrl = null
    const anotarNoIniciada = (motivo) => anotarIntegracion(registro, req, {
      evento: 'INTEGRACION_NO_INICIADA',
      operacionId,
      detalle: motivo,
      comprobante: { tipoId: Number(comprobante_tipo_id), proveedorId: Number(proveedor_id), puntoVenta: punto_venta, numero: numero_comprobante, documentoId },
      transaccionPostgresql: 'NO_INICIADA',
    })
    if (hayIntegracionWinDev && (!hfsqlTipoId || !proveedorHfsqlId)) {
      anotarNoIniciada('No se encontró la configuración HFSQL del tipo de comprobante o del proveedor')
      return res.status(502).json({
        ok: false,
        error: 'No se pudo iniciar la integración con WinDev',
        detalle: 'No se encontró la configuración HFSQL del tipo de comprobante o del proveedor',
        operacionID: operacionId,
        estadoIntegracion: 'ERROR',
      })
    }
    if (hayIntegracionWinDev) {
      try {
        windevUrl = obtenerWindevUrlEmpresarial(req.contextoEmpresa.windevApiUrl)
      } catch {
        anotarNoIniciada('La API WinDev no está configurada')
        return res.status(502).json({
          ok: false,
          error: 'No se pudo iniciar la integración con WinDev',
          detalle: 'La API WinDev no está configurada',
          operacionID: operacionId,
          estadoIntegracion: 'ERROR',
        })
      }
    }

    const subtotalCalc = calculo.subtotal
    const ivaFilasParaGrabar = calculo.ivaDetalle
    const totalICL = calculo.importe_icl
    const totalIDC = calculo.importe_idc
    const totalImpInt = calculo.importe_imp_interno
    const totalCalc = calculo.total

    // ── Autoridad tributaria, antes de cualquier escritura y fuera de la transacción ──────────
    // Destinos con importe calculado no cero: exigen configuración empresarial vigente. Un ingreso
    // que completa una contingencia valida además sus tributos contra el catálogo actual.
    const requeridos = destinosTributariosRequeridos({ ICL: totalICL, IDC: totalIDC, IMP_INTERNO: totalImpInt })
    const destinosConfigurados = requeridos.length > 0 ? await leerDestinosTributarios({ db }) : new Map()
    if (requeridos.some((destino) => !destinosConfigurados.has(destino))) {
      resolverDestinosTributariosRequeridos({ destinos: destinosConfigurados, requeridos, catalogo: null })
    }
    // Un ingreso desde documento con tributos puede completar una contingencia: su catálogo se carga
    // aquí porque la transacción no abre red.
    const catalogoTributario = requeridos.length > 0 || (documentoId && calculo.tributosCalculados.length > 0)
      ? await cargarCatalogoTributario({ windevApiUrl: req.contextoEmpresa?.windevApiUrl })
      : null
    const destinosTributarios = resolverDestinosTributariosRequeridos({
      destinos: destinosConfigurados, requeridos, catalogo: catalogoTributario,
    })
    validarTributosSinDuplicarDestinos({ tributos: calculo.tributosCalculados, destinos: destinosTributarios })

    // ── Transacción principal ─────────────────────────────────────────────
    const resultado = await db.$transaction(async (tx) => {
      const proteccionReserva = reserva == null
        ? null
        : await reservas.protegerEnTransaccion({ tx, documentoId, token: reserva.token, instanciaId: reserva.instanciaId })
      let documento = null
      if (documentoId) {
        documento = await tx.compras_documentos.findUnique({
          where: { id: documentoId },
          select: {
            id: true,
            estado: true,
            proveedor_id: true,
            comprobante_id: true,
            remito_id: true,
            datos_json: true,
          },
        })
        if (!documento) {
          throw new CierreDocumentoError('Documento de compras no encontrado', 404)
        }
        if (documento.estado !== 'PENDIENTE'
          || documento.comprobante_id != null
          || documento.remito_id != null) {
          throw new CierreDocumentoError('El documento de compras ya fue procesado')
        }
        if (Number(documento.proveedor_id) !== Number(proveedor_id)) {
          throw new CierreDocumentoError('El proveedor del documento no coincide con el comprobante')
        }
        if (!revisionDocumentoConfirmada(documento.datos_json)
          || Number(documento.datos_json.proveedorResuelto.proveedorId) !== Number(proveedor_id)
          || documento.datos_json.tipoDocumento.codigoSesResuelto !== tipo.descrip_abrev) {
          throw new CierreDocumentoError('La revisión del documento no está confirmada')
        }
      }

      const esDocumentoOcrV2 = documento?.datos_json?.schemaVersion === 'compras_documento_v2'
      let calculoControl = calculo
      // Ingreso que completa una revisión en contingencia: la economía viene íntegramente del
      // cuerpo recibido, así que cada ítem debe traer una cantidad positiva y un precio válido (un
      // dato desconocido nunca se registra como cero ni negativo).
      if (esDocumentoOcrV2 && revisionEnContingencia(documento.datos_json)) {
        if (itemsNormalizados.length === 0) {
          throw new CalculoComprobanteComprasError('El ingreso debe contener al menos un ítem')
        }
        itemsNormalizados.forEach((item, indice) => {
          if (compararDecimal(item.cantidad, '0') <= 0) {
            throw new CalculoComprobanteComprasError(`items[${indice}].cantidad debe ser mayor que cero`)
          }
          if (compararDecimal(item.precio_costo, '0') < 0) {
            throw new CalculoComprobanteComprasError(`items[${indice}].precio_costo no puede ser negativo`)
          }
        })
        validarTributosContingencia({ body: req.body, calculo })
        // Autoridad tributaria: el catálogo actual de la empresa autenticada, cargado antes de la
        // transacción y sólo si hay tributos que verificar. Nunca el de la precarga.
        if (calculo.tributosCalculados.length > 0) {
          if (catalogoTributario == null) {
            throw new CierreDocumentoError('El documento de compras cambió durante el registro. Volvé a intentarlo.')
          }
          validarPertenenciaCatalogoTributario({ tributos: calculo.tributosCalculados, catalogo: catalogoTributario })
        }
        // El control de diferencia compara el total impreso con el reconstruido desde los ítems
        // completados (no desde el pie fiscal informado), para que un dato mal completado no pase.
        calculoControl = calcularComprobanteCompras({ items, percepciones, tributos, pieOtros: pie_otros })
        // Lo no gravado o exento que sólo figura en el pie no está en los renglones: se suma una vez al total reconstruido.
        if (calculo.netos != null) {
          calculoControl = {
            ...calculoControl,
            totalReconstruido: sumarDecimal(
              calculoControl.totalReconstruido,
              netoSinIvaNoRepresentado({ netos: calculo.netos, ivaDetalle: calculo.ivaDetalle, itemsCalculados: calculoControl.itemsCalculados }),
            ),
          }
        }
      }
      // En contingencia la referencia es el total impreso confirmado en Review (el resto del pie
      // lo completa el operador en el ingreso); el control de diferencia se aplica igual.
      const totalDocumentalConfirmado = !esDocumentoOcrV2
        ? totalCalc
        : revisionEnContingencia(documento.datos_json)
          ? totalImpresoConfirmadoEnRevision(documento.datos_json)
          : obtenerTotalComprobanteConfirmado(documento.datos_json)
      if (esDocumentoOcrV2 && (totalDocumentalConfirmado == null
        || compararDecimal(totalCalc, totalDocumentalConfirmado) !== 0)) {
        throw new CalculoComprobanteComprasError(
          'El Total Final Documental no coincide con el total confirmado en Review.',
        )
      }
      const controlDiferencia = esNotaInterna
        ? null
        : prepararControlDiferenciaTotal({
            calculo: calculoControl,
            totalDocumental: totalDocumentalConfirmado,
            aceptaDiferencia: acepta_diferencia_calculo,
            usuarioId: req.auth.usuarioId,
          })

      const numeracionInterna = esNotaInterna
        ? await obtenerSiguienteNumeracionInterna(tx, {
            puestoEmisionId: null,
            comprobanteTipoId: Number(comprobante_tipo_id),
          })
        : null
      const puntoVentaAsignado = numeracionInterna?.prefijoNro ?? (Number(punto_venta) || 0)
      const numeroAsignado = numeracionInterna?.numero ?? (Number(numero_comprobante) || 0)

      // 1. Cabecera
      const comprobante = await tx.compras_comprobantes.create({
        data: {
          proveedor_id:        Number(proveedor_id),
          comprobante_tipo_id: Number(comprobante_tipo_id),
          punto_venta:         puntoVentaAsignado,
          numero_comprobante:  numeroAsignado,
          fecha:               new Date(fecha),
          fecha_vto:           fecha_vto ? new Date(fecha_vto) : null,
          periodo_fiscal:      periodo_fiscal || null,
          subtotal:            subtotalCalc,
          ...(calculo.netos ?? {}),
          total:               totalCalc,
          saldo:               totalCalc,
          total_calculado_control: controlDiferencia?.totalCalculadoControl ?? null,
          diferencia_calculo_abs: controlDiferencia?.diferenciaCalculoAbs ?? null,
          diferencia_aceptada_por_usuario_id:
            controlDiferencia?.diferenciaAceptadaPorUsuarioId ?? null,
          diferencia_aceptada_at: controlDiferencia?.diferenciaAceptadaAt ?? null,
          estado:              'CONFIRMADO',
          operacion_id:        operacionId,
          estado_integracion:  hayIntegracionWinDev ? 'PENDIENTE' : 'NO_REQUIERE',
          observaciones:       datosNotaInterna?.motivo ?? (observaciones || null),
          usuario_id:          req.auth.windevUserId,
          creado_por_usuario_id: req.auth.usuarioId,
        }
      })

      // 2. Detalle de líneas
      if (itemsNormalizados.length > 0) {
        await tx.compras_comprobantes_detalle.createMany({
          data: itemsNormalizados.map(i => ({
            comprobante_id:      comprobante.id,
            hfsql_articulos_id:  Number(i.hfsql_articulos_id),
            articulo_codigo:     i.articulo_codigo || null,
            articulo_descrip:    String(i.articulo_descrip),
            // Frontera temporal: Prisma acepta strings y la DB aplica aún sus escalas históricas.
            cantidad:            i.cantidad,
            precio_costo:        i.precio_costo,
            ajuste_precision_neto: i.ajuste_precision_neto,
            importe_linea:       i.importe_linea,
            alicuota_iva:        i.alicuota_iva,
            importe_iva:         i.importe_iva,
            importe_icl:         i.importe_icl,
            importe_idc:         i.importe_idc,
            importe_imp_interno: i.importe_imp_interno,
          }))
        })
      }

      // 3. IVA detalle por alícuota
      if (ivaFilasParaGrabar.length > 0) {
        await tx.compras_comprobantes_iva_detalle.createMany({
          data: ivaFilasParaGrabar.map(f => ({
            comprobante_id: comprobante.id,
            iva_tipo_id:    f.iva_tipo_id || TRIBUTO_IVA,
            alicuota:       f.alicuota,
            base_imponible: f.base_imponible,
            importe_iva:    f.importe_iva,
          }))
        })
      }

      // 4. Tributos calculados por línea + tributos documentales/manuales
      const tributoRows = [
        ...[['ICL', totalICL], ['IDC', totalIDC], ['IMP_INTERNO', totalImpInt]]
          .filter(([destino]) => destinosTributarios.has(destino))
          .map(([destino, importe]) => ({
            tributo_id: destinosTributarios.get(destino).tributoSesId,
            tributos_roles_id: destinosTributarios.get(destino).tributosRolesID,
            importe,
          })),
        ...calculo.tributosCalculados
          .filter(p => compararDecimal(p.importe, '0') > 0)
          .map(p => ({
            tributo_id: Number(p.tributo_id),
            tributos_roles_id: p.tributos_roles_id,
            importe: p.importe,
          })),
      ].filter(r => compararDecimal(r.importe, '0') > 0)

      if (tributoRows.length > 0) {
        await tx.compras_comprobantes_tributos_detalle.createMany({
          data: tributoRows.map(r => ({
            comprobante_id: comprobante.id,
            tributo_id:     r.tributo_id,
            tributos_roles_id: r.tributos_roles_id,
            base_imponible: null,
            importe:        r.importe,
          }))
        })
      }

      // 5. Remitos asociados
      if (remitos_ids.length > 0) {
        await tx.compras_remitos_asociados.createMany({
          data: remitos_ids.map(rid => ({
            comprobante_id: comprobante.id,
            remito_id:      Number(rid),
          }))
        })
      }

      let integracion = null
      let comprobanteFinal = comprobante

      if (hayIntegracionWinDev) {
        const payload = {
          operacionID: operacionId,
          tipoOperacion: 'ACTUALIZAR_ARTICULOS_STOCK',
          tipoEntidad: 'COMPROBANTE_COMPRA',
          entidadID: comprobante.id,
          comprobanteTipoId: hfsqlTipoId,
          depositoId: actualizarStock ? depositoId : 0,
          factor,
          usuarioId: req.auth.windevUserId,
          usuarioNombre: nombreOperador(req.auth),
          observaciones: observaciones || `${tipo.descrip_abrev} ${String(puntoVentaAsignado).padStart(4,'0')}-${String(numeroAsignado).padStart(8,'0')}`,
          puntoVenta: puntoVentaAsignado,
          nroComprobante: numeroAsignado,
          actualizarStock,
          items: itemsReales.map(i => {
            const cantidad = Number(i.cantidad) || 1
            const esCombustible = i.es_combustible === true
            const iclUnit = esCombustible ? Number(i.icl_unit || 0) : 0
            const idcUnit = esCombustible ? Number(i.idc_unit || 0) : 0
            const impInternoUnit = esCombustible
              ? iclUnit + idcUnit
              : Number(i.imp_interno_monto || 0)

            return {
              articulosID: Number(i.hfsql_articulos_id),
              descripcion: String(i.articulo_descrip),
              cantidad: Number(i.cantidad),
              precioCosto: Number(i.precio_costo),
              actualizarCosto: i.actualizar_costo === true,
              codigoProveedor: i.codigo_proveedor,
              actualizarCodigoProveedor: i.actualizar_codigo_proveedor === true,
              actualizarPackCompra: i.actualizar_pack_compra === true,
              packCompra: i.actualizar_pack_compra === true ? normalizarPackCompra(i.pack_compra) : 0,
              proveedoresID: Number(proveedorHfsqlId),
              impTransfComb: iclUnit,
              impDioxidoCarbono: idcUnit,
              impInternoMonto: impInternoUnit,
              ivaTiposID: Number(i.iva_tipo_id) || 0,
            }
          }),
        }

        envioWinDev = {
          operacionId,
          endpoint: ENDPOINT_ACTUALIZAR_ARTICULOS_STOCK,
          payload,
          comprobante: {
            id: comprobante.id,
            tipoId: Number(comprobante_tipo_id),
            tipo: tipo.descrip_abrev,
            proveedorId: Number(proveedor_id),
            puntoVenta: puntoVentaAsignado,
            numero: numeroAsignado,
            total: totalCalc,
            documentoId,
          },
          integracion: null,
        }
        integracion = await ejecutarOperacionWinDev({
          windevUrl,
          endpoint: ENDPOINT_ACTUALIZAR_ARTICULOS_STOCK,
          operacionId,
          payload,
        })
        envioWinDev.integracion = integracion

        if (integracion.estado === 'ERROR') {
          throw new WinDevIntegrationError(
            'WinDev rechazó la actualización de artículos y stock',
            {
              detalle: integracion.error,
              operacionId,
              resultado: integracion.resultado,
            }
          )
        }

        if (integracion.estado === 'APLICADA') {
          comprobanteFinal = await tx.compras_comprobantes.update({
            where: { id: comprobante.id },
            data: {
              estado_integracion: 'APLICADA',
              fecha_actualizacion_stock: actualizarStock ? new Date() : null,
            },
          })
        }
      }

      if (documentoId) {
        const cierre = await tx.compras_documentos.updateMany({
          where: {
            id: documentoId,
            estado: 'PENDIENTE',
            comprobante_id: null,
            remito_id: null,
          },
          data: {
            estado: 'PROCESADO',
            comprobante_id: comprobante.id,
            procesado_at: new Date(),
            procesado_por_usuario_id: req.auth.usuarioId,
            updated_at: new Date(),
          },
        })
        if (cierre.count !== 1) {
          throw new CierreDocumentoError('El documento de compras fue procesado por otra operación')
        }
      }

      await proteccionReserva?.liberar() // dentro del cierre satisfactorio: si la transacción se revierte, la reserva se conserva

      return {
        comprobante: comprobanteFinal,
        integracion,
        estadoIntegracion: hayIntegracionWinDev
          ? integracion.estado === 'APLICADA' ? 'APLICADA' : 'PENDIENTE'
          : 'NO_REQUIERE',
      }
    }, { timeout: TIMEOUT_TRANSACCION_COMPROBANTE_MS }) // fin $transaction
    transaccionConfirmada = true
    if (envioWinDev != null && resultado.estadoIntegracion === 'PENDIENTE') {
      anotarIntegracion(registro, req, {
        evento: 'INTEGRACION_PENDIENTE',
        transaccionPostgresql: 'CONFIRMADA',
        ...datosDeEnvio(envioWinDev),
      })
    }

    // ── Respuesta ─────────────────────────────────────────────────────────
    const comprobanteRespuesta = {
      id: resultado.comprobante.id,
      comprobante_tipo: tipo.descrip_abrev,
      total: Number(totalCalc),
      saldo: Number(totalCalc),
      estado: 'CONFIRMADO',
    }
    const datosRespuestaNotaInterna = esNotaInterna
      ? {
          comprobanteId: resultado.comprobante.id,
          puntoVenta: resultado.comprobante.punto_venta,
          numeroComprobante: resultado.comprobante.numero_comprobante,
          numeroFormateado: `${String(resultado.comprobante.punto_venta).padStart(4, '0')}-${String(resultado.comprobante.numero_comprobante).padStart(8, '0')}`,
        }
      : {}

    if (resultado.estadoIntegracion === 'PENDIENTE') {
      return res.status(202).json({
        ok: true,
        registrado: true,
        comprobante: comprobanteRespuesta,
        ...datosRespuestaNotaInterna,
        operacionID: operacionId,
        estadoIntegracion: 'PENDIENTE',
        mensaje: 'El comprobante fue registrado, pero la integración no pudo confirmarse',
      })
    }

    res.status(201).json({
      ok: true,
      comprobante: comprobanteRespuesta,
      ...datosRespuestaNotaInterna,
      operacionID: operacionId || undefined,
      estadoIntegracion: resultado.estadoIntegracion,
      resultadoIntegracion: resultado.integracion?.resultado,
    })

  } catch (error) {
    if (envioWinDev != null && !transaccionConfirmada) {
      anotarIntegracion(registro, req, { ...incidenteTrasEnvio(envioWinDev, error), ...datosDeEnvio(envioWinDev) })
    }
    if (error instanceof CierreDocumentoError) {
      return res.status(error.status).json({
        ok: false,
        error: error.message,
        ...(error.codigo ? { codigo: error.codigo } : {}),
      })
    }

    if (error instanceof DocumentosComprasError) {
      return res.status(error.status).json({
        ok: false,
        error: error.message,
      })
    }

    if (error instanceof CatalogoTributarioNoDisponibleError) {
      return res.status(error.status).json({ ok: false, error: error.message })
    }

    if (error instanceof DestinoTributarioEmpresaError) {
      return res.status(error.status).json({ ok: false, error: error.message, codigo: error.codigo })
    }

    if (error instanceof CalculoComprobanteComprasError) {
      return res.status(error.status).json({
        ok: false,
        error: error.message,
      })
    }

    if (error instanceof ValidacionNotaInternaError) {
      return res.status(error.statusCode).json({
        ok: false,
        error: error.message,
      })
    }

    if (error instanceof NumeracionInternaError) {
      return res.status(error.statusCode).json({
        ok: false,
        error: error.message,
      })
    }

    if (error instanceof WinDevIntegrationError) {
      return res.status(502).json({
        ok: false,
        error: error.message,
        detalle: error.detalle,
        estadoIntegracion: 'ERROR',
        operacionID: error.operacionId,
        resultadoIntegracion: error.resultado,
      })
    }

    if (error.code === 'P2002') {
      return res.status(409).json({
        ok:    false,
        error: 'Comprobante duplicado (mismo proveedor, punto de venta y número)'
      })
    }
    next(error)
  }
}

export const registrarComprobante = crearRegistrarComprobante()
