import { randomUUID } from 'node:crypto'
import {
  consultarOperacionWinDevParaReconciliacion,
  ejecutarOperacionWinDev,
} from '../services/windevClient.js'
import {
  NumeracionInternaError,
  ValidacionNotaInternaError,
  obtenerSiguienteNumeracionInterna,
  validarDatosNotaInterna,
} from '../services/numeracionInternaService.js'
import {
  CalculoComprobanteComprasError,
  calcularComprobanteCompras,
} from '../services/calculoComprobanteComprasService.js'
import {
  CLASIFICACION_DIFERENCIA_TOTAL,
  clasificarDiferenciaTotal,
  obtenerTotalComprobanteConfirmado,
} from '../services/controlDiferenciaTotalComprasService.js'
import { compararDecimal, restarDecimal, sumarDecimal } from '../utils/decimalCompras.js'
import {
  DocumentosComprasError,
  validarDocumentoId,
} from '../services/documentosComprasService.js'
import { pieFacturaListoParaRegistrar } from '../services/resolucionPieFacturaDocumentoComprasService.js'

// IDs en tributosSubTabla.fic de HFSQL
const TRIBUTO_IVA         = 1
const TRIBUTO_ICL         = 8   // Imp. Combustibles Líquidos (ex-ITC, Ley 27.430)
const TRIBUTO_IDC         = 9   // Imp. Dióxido de Carbono
const TRIBUTO_IMP_INTERNO = 4
const ROL_TRIBUTARIO_IMPUESTO = 1
const TIMEOUT_TRANSACCION_COMPROBANTE_MS = 40000
const TIPOS_NOTA_INTERNA = new Set(['NDInt_Cmp', 'NCInt_Cmp'])
const CODIGO_CONFLICTO_CIERRE_DOCUMENTO = 'DOCUMENTO_CIERRE_CONFLICTO'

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

const revisionDocumentoConfirmada = (datos) => {
  if (!datos || typeof datos !== 'object') return false
  if (datos.tipoDocumento?.estadoResolucion !== 'RESUELTO') return false
  if (datos.proveedorResuelto?.estado !== 'RESUELTO') return false
  if (!Number.isInteger(Number(datos.proveedorResuelto?.proveedorId))
    || Number(datos.proveedorResuelto.proveedorId) <= 0) return false
  if (!Array.isArray(datos.lineas)) return false

  const lineasConfirmadas = datos.lineas.every((linea) => {
    const resolucion = linea?.resolucionArticulo
    if (linea?.tipoLinea === 'CONCEPTO') return resolucion?.estado === 'NO_APLICA'
    return resolucion?.estado === 'RESUELTO'
      && Number.isInteger(Number(resolucion.articuloId))
      && Number(resolucion.articuloId) > 0
  })
  if (!lineasConfirmadas) return false
  return datos.schemaVersion !== 'compras_documento_v2'
    || (datos.lineas.every((linea) => linea.tipoLinea !== 'ARTICULO'
      || linea.resolucionEconomica != null)
      && pieFacturaListoParaRegistrar(datos))
}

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
// Percepciones manuales (vienen en body.percepciones[])
// TRIBUTO_IIBB  = 5  → tributo_id en el array
// TRIBUTO_MUNIC = 7  → tributo_id en el array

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
    await tx.compras_cc_movimientos.deleteMany({
      where: { comprobante_id: comprobanteId },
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
export const reconciliarPendientes = async (req, res, next) => {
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

      if (resultado.estado === 'APLICADA') {
        const resultadoWinDev = resultado.resultado
        const actualizoStock =
          Number(resultadoWinDev?.stockMovId || 0) > 0 ||
          Number(resultadoWinDev?.itemsStockProcesados || 0) > 0

        await db.compras_comprobantes.update({
          where: { id: comprobante.id },
          data: {
            estado_integracion: 'APLICADA',
            fecha_actualizacion_stock: actualizoStock ? new Date() : null,
          },
        })
        resueltos.push({ id: comprobante.id, estado: 'APLICADA' })
        continue
      }

      if (resultado.estado === 'ERROR' || resultado.estado === 'NO_ENCONTRADA') {
        await eliminarComprobantePendiente(db, comprobante.id)
        resueltos.push({ id: comprobante.id, estado: resultado.estado, eliminado: true })
        continue
      }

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
export const registrarComprobante = async (req, res, next) => {
  const db = req.prismaEmpresa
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
    usuario_id,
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
  } = req.body

  if (Object.hasOwn(req.body, 'tributos') && Object.hasOwn(req.body, 'percepciones')) {
    return res.status(400).json({
      ok: false,
      error: 'No se pueden informar simultáneamente tributos y percepciones',
    })
  }

  if (!comprobante_tipo_id || !proveedor_id || !fecha || !usuario_id) {
    return res.status(400).json({
      ok: false,
      error: 'Faltan campos obligatorios: comprobante_tipo_id, proveedor_id, fecha, usuario_id'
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
    const calculo = calcularComprobanteCompras({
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
    if (hayIntegracionWinDev && (!hfsqlTipoId || !proveedorHfsqlId)) {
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

    // ── Transacción principal ─────────────────────────────────────────────
    const resultado = await db.$transaction(async (tx) => {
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
      const totalDocumentalConfirmado = esDocumentoOcrV2
        ? obtenerTotalComprobanteConfirmado(documento.datos_json)
        : totalCalc
      if (esDocumentoOcrV2 && (totalDocumentalConfirmado == null
        || compararDecimal(totalCalc, totalDocumentalConfirmado) !== 0)) {
        throw new CalculoComprobanteComprasError(
          'El Total Final Documental no coincide con el total confirmado en Review.',
        )
      }
      const controlDiferencia = esNotaInterna
        ? null
        : prepararControlDiferenciaTotal({
            calculo,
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
          usuario_id:          Number(usuario_id),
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
        { tributo_id: TRIBUTO_ICL, tributos_roles_id: ROL_TRIBUTARIO_IMPUESTO, importe: totalICL },
        { tributo_id: TRIBUTO_IDC, tributos_roles_id: ROL_TRIBUTARIO_IMPUESTO, importe: totalIDC },
        { tributo_id: TRIBUTO_IMP_INTERNO, tributos_roles_id: ROL_TRIBUTARIO_IMPUESTO, importe: totalImpInt },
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

      // 6. Movimiento cuenta corriente (solo comprobantes fiscales)
      if (esFiscal) {
        const ultimoMov = await tx.compras_cc_movimientos.findFirst({
          where:   { proveedor_id: Number(proveedor_id) },
          orderBy: { id: 'desc' },
        })
        const saldoAnterior = ultimoMov?.saldo_acumulado?.toString?.() ?? '0'
        const debito = factor === 1 ? totalCalc : '0.000000'
        const credito = factor === -1 ? totalCalc : '0.000000'
        const saldoNuevo = restarDecimal(sumarDecimal(saldoAnterior, debito), credito)

        await tx.compras_cc_movimientos.create({
          data: {
            proveedor_id:    Number(proveedor_id),
            comprobante_id:  comprobante.id,
            pago_id:         null,
            fecha:           new Date(fecha),
            debito,
            credito,
            saldo_acumulado: saldoNuevo,
            descripcion:     `${tipo.descrip_abrev} ${String(puntoVentaAsignado).padStart(4,'0')}-${String(numeroAsignado).padStart(8,'0')}`,
          }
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
          usuarioId: Number(usuario_id),
          usuarioNombre: req.body.usuario_nombre || '',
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
              proveedoresID: Number(proveedorHfsqlId),
              impTransfComb: iclUnit,
              impDioxidoCarbono: idcUnit,
              impInternoMonto: impInternoUnit,
              ivaTiposID: Number(i.iva_tipo_id) || 0,
            }
          }),
        }

        integracion = await ejecutarOperacionWinDev({
          windevUrl,
          endpoint: '/apicompras/comprobantes/actualizar-articulos-stock',
          operacionId,
          payload,
        })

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

      return {
        comprobante: comprobanteFinal,
        integracion,
        estadoIntegracion: hayIntegracionWinDev
          ? integracion.estado === 'APLICADA' ? 'APLICADA' : 'PENDIENTE'
          : 'NO_REQUIERE',
      }
    }, { timeout: TIMEOUT_TRANSACCION_COMPROBANTE_MS }) // fin $transaction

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
