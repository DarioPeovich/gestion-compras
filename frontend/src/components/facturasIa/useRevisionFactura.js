import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../../services/adaptadorLaboratorio2Comprobante.js'
import { confirmarRevision, obtenerPdf, obtenerRevision } from '../../services/documentosComprasService.js'
import { confirmarInterpretacionLabo2 } from '../../services/laboratorio2Service.js'
import { obtenerRevisionOperativa } from '../../services/matchingOperativoService.js'
import { ProveedorLaboratorio2RequeridoError, cargarInsumosPrecargaLaboratorio2 } from '../../services/precargaLaboratorio2ComprobanteService.js'
import {
  aplicarDecisionesReviewLabo2, decisionesIniciales, elegirCantidadDecision, elegirIvaDecision, elegirRolDecision, elegirTributoDecision,
  quitarCantidadDecision, quitarIvaDecision,
} from '../labo2/labo2ReviewEstado.js'
import {
  construirCuerpoConfirmacionEjecucion, construirPayloadConfirmacionLabo2, decisionesConfirmadasDeLaEjecucion, decisionesTributosPersistidas,
  proveedorPersistido, revisadoEnLaboratorio2Persistido, totalImpresoDelDocumento,
} from '../labo2/revisionLabo2Persistencia.js'
import { construirCorreccion, guardarBorrador, leerBorrador, olvidarBorrador, quitarCorreccion } from './revisionFacturaEstado.js'

// Estado de la Revisión de factura. Reutiliza la fuente vigente del servidor (ya corregida y verificada), el adaptador de NuevoComprobante, las
// decisiones del Review y la confirmación existente. Las elecciones viven en memoria hasta «Continuar al ingreso».
const INICIAL = { cargando: true, error: null, insumos: null, dto: null, documentoRevision: null }

export default function useRevisionFactura(documentoId, { activa }) {
  const [estado, setEstado] = useState(INICIAL)
  const [decisiones, setDecisiones] = useState(decisionesIniciales)
  const [correcciones, setCorrecciones] = useState({})
  const [proveedorOperador, setProveedorOperador] = useState(null)
  const [intento, setIntento] = useState(0)
  const [ocupado, setOcupado] = useState(false)
  const [pdf, setPdf] = useState({ cargando: true, blobUrl: null, error: '' })
  const solicitud = useRef(0)
  const cargada = useRef(null)
  const descartarCorrecciones = useRef(false)

  useEffect(() => {
    let vigente = true
    let url = null
    obtenerPdf(documentoId)
      .then((blob) => { if (vigente) { url = URL.createObjectURL(blob); setPdf({ cargando: false, blobUrl: url, error: '' }) } })
      .catch((error) => { if (vigente) setPdf({ cargando: false, blobUrl: null, error: error?.message || 'No se pudo cargar el PDF.' }) })
    return () => { vigente = false; if (url) URL.revokeObjectURL(url) }
  }, [documentoId])

  const clave = `${documentoId}:${intento}:${proveedorOperador?.id ?? ''}`
  useEffect(() => {
    // La carga necesita la reserva; si se pierde y se recupera no se vuelve a cargar (no se pierde lo elegido).
    if (!activa || cargada.current === clave) return
    cargada.current = clave
    const actual = ++solicitud.current
    setEstado(INICIAL)
    const cargar = async () => {
      const leida = await obtenerRevision(documentoId).catch(() => null)
      let fuente = await obtenerRevisionOperativa(documentoId, descartarCorrecciones.current ? {} : undefined)
      const borrador = descartarCorrecciones.current ? null : leerBorrador(documentoId, fuente.ejecucionId)
      if (borrador != null && JSON.stringify(borrador.correcciones) !== JSON.stringify(fuente.correcciones)) {
        fuente = await obtenerRevisionOperativa(documentoId, borrador.correcciones)
      }
      descartarCorrecciones.current = false
      const reanuda = leida != null && revisadoEnLaboratorio2Persistido(leida.datos)
      const proveedorId = proveedorOperador?.id ?? borrador?.proveedorId ?? (reanuda ? proveedorPersistido(leida.datos) : null) ?? fuente.confirmacionReview?.proveedorId ?? null
      const insumos = await cargarInsumosPrecargaLaboratorio2(documentoId, { proveedorId, fuenteGuardada: fuente })
      const dto = crearDtoNuevoComprobanteDesdeLaboratorio2(insumos)
      if (actual !== solicitud.current) return
      setCorrecciones(fuente.correcciones ?? {})
      setDecisiones(borrador?.decisiones ?? decisionesConfirmadasDeLaEjecucion(fuente) ?? { ...decisionesIniciales(), tributos: reanuda ? decisionesTributosPersistidas(leida.datos) : {} })
      setEstado({ cargando: false, error: null, insumos, dto, documentoRevision: leida })
    }
    cargar().catch((error) => { if (actual === solicitud.current) setEstado({ ...INICIAL, cargando: false, error }) })
  }, [activa, clave, documentoId, proveedorOperador])

  const { insumos, dto } = estado
  const fuente = insumos?.fuente ?? null
  const ejecucionId = fuente?.ejecucionId ?? null

  useEffect(() => {
    if (ejecucionId != null) guardarBorrador(documentoId, ejecucionId, { decisiones, correcciones, proveedorId: insumos?.proveedor?.id ?? null })
  }, [documentoId, ejecucionId, decisiones, correcciones, insumos])

  // Una corrección sólo se acepta si el servidor la verifica y el ingreso se puede armar con ella; si no, no cambia nada.
  const aplicarCorrecciones = useCallback(async (nuevas, numeroLinea) => {
    setOcupado(true)
    try {
      const corregida = await obtenerRevisionOperativa(documentoId, nuevas)
      if (corregida.ejecucionId !== ejecucionId) throw new Error('La interpretación cambió: volvé a abrir la Revisión.')
      const nuevosInsumos = { ...insumos, fuente: { ...corregida, proveedor: fuente.proveedor } }
      const nuevoDto = crearDtoNuevoComprobanteDesdeLaboratorio2(nuevosInsumos)
      setCorrecciones(corregida.correcciones ?? {})
      if (nuevas[String(numeroLinea)]?.cantidadFisica != null) setDecisiones((actual) => quitarCantidadDecision(actual, numeroLinea))
      setEstado((actual) => ({ ...actual, insumos: nuevosInsumos, dto: nuevoDto }))
      return ''
    } catch (error) {
      return error?.message || 'No se pudo aplicar la corrección.'
    } finally {
      setOcupado(false)
    }
  }, [documentoId, ejecucionId, insumos, fuente])

  const corregir = useCallback((fila, valores) => {
    const resultado = construirCorreccion(correcciones, fila, valores)
    if (resultado.error) return Promise.resolve(resultado.error)
    return aplicarCorrecciones(resultado.correcciones, fila.numeroLinea)
  }, [correcciones, aplicarCorrecciones])
  const descartar = useCallback((numeroLinea) => aplicarCorrecciones(quitarCorreccion(correcciones, numeroLinea), numeroLinea), [correcciones, aplicarCorrecciones])

  const aplicado = useMemo(() => (dto == null ? null : aplicarDecisionesReviewLabo2(dto, decisiones)), [dto, decisiones])
  const totalDocumento = estado.documentoRevision == null ? undefined : totalImpresoDelDocumento(estado.documentoRevision.datos)

  // Confirmación conjunta: un solo gesto confirma tipo, proveedor y total (visibles junto al botón), liga las decisiones y correcciones a la
  // ejecución revisada y confirma el documento con el mecanismo existente. No registra el comprobante.
  const confirmar = async () => {
    setOcupado(true)
    try {
      await confirmarInterpretacionLabo2(documentoId, ejecucionId, {
        ...construirCuerpoConfirmacionEjecucion({ decisiones, proveedorId: dto.proveedor?.proveedorId }), correcciones,
      })
      const vigente = await obtenerRevision(documentoId)
      const { payload } = construirPayloadConfirmacionLabo2({ revision: vigente, dto: aplicado, fuente, confirmaciones: { tipo: true, proveedor: true, total: true } })
      await confirmarRevision(documentoId, payload)
      olvidarBorrador(documentoId, ejecucionId)
    } finally {
      setOcupado(false)
    }
  }

  return {
    cargando: estado.cargando,
    error: estado.error,
    requiereProveedor: estado.error instanceof ProveedorLaboratorio2RequeridoError,
    insumos, fuente, dto, aplicado, decisiones, correcciones, pdf, ocupado, totalDocumento,
    documento: insumos?.documento ?? null,
    elegirProveedor: setProveedorOperador,
    reintentar: () => setIntento((n) => n + 1),
    reintentarSinCorrecciones: () => { descartarCorrecciones.current = true; setIntento((n) => n + 1) },
    elegirCantidad: (numeroLinea, interpretacion, cantidad) => setDecisiones((actual) => elegirCantidadDecision(actual, numeroLinea, interpretacion, cantidad)),
    elegirTributo: (claveConcepto, valor) => setDecisiones((actual) => elegirTributoDecision(actual, claveConcepto, valor)),
    elegirRol: (claveConcepto, valor) => setDecisiones((actual) => elegirRolDecision(actual, claveConcepto, valor)),
    elegirIva: (claveConcepto, alicuota) => setDecisiones((actual) => elegirIvaDecision(actual, claveConcepto, alicuota)),
    quitarIva: (claveConcepto) => setDecisiones((actual) => quitarIvaDecision(actual, claveConcepto)),
    corregir, descartar, confirmar,
  }
}
