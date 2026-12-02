import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Lock } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'

import SESBadge from '../ui/feedback/SESBadge'
import SESButton from '../ui/actions/SESButton'
import PdfPreviewDialog from '../documentos/PdfPreviewDialog'
import { etiquetaComprobante, etiquetaProveedor } from '../laboratorioIa/laboratorioIaPresentacion'
import { registroReservas } from '../../services/reservaDocumentoActual.js'
import { ESTADOS_RESERVA } from '../../services/reservaDocumentoService.js'
import DocumentoFacturaPanel from './DocumentoFacturaPanel'
import PreparacionRenglon from './PreparacionRenglon'
import {
  FILTROS_RENGLONES, VIGENCIA, filtrarFilas, formatearTranscurrido, motivoProcesarDeshabilitado, resumirFilas, siguientePendiente,
} from './preparacionFacturaEstado'
import usePreparacionFactura from './usePreparacionFactura'
import useReservaDocumento from './useReservaDocumento'

// Preparación de factura (circuito operativo): documento original a la izquierda; a la derecha, la vinculación de artículos, renglón por
// renglón y en el orden del comprobante, con persistencia inmediata en el servidor, y la única acción principal «Procesar factura».
//
// PRESERVACIÓN DELIBERADA: esta pantalla es nueva e independiente. Labo2Page y Labo2ReviewPage (y sus rutas /labo-2…) se conservan íntegras como
// referencia histórica y herramienta de investigación; no se editaron ni se extrajeron componentes de ellas.
const formatearInicio = (iso) => {
  const fecha = iso ? new Date(iso) : null
  return fecha && !Number.isNaN(fecha.getTime()) ? fecha.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : null
}

function EstadoReserva({ reserva, onReintentar, onVolver }) {
  const { estado, titular, adquiridaEn } = reserva
  let titulo = 'Reservando la factura…'
  let detalle = 'Se está reservando la factura para que nadie más la trabaje al mismo tiempo.'
  if (estado === ESTADOS_RESERVA.EN_USO) {
    titulo = 'Factura en uso'
    detalle = `La está trabajando ${titular?.login ?? 'otro operador'}${formatearInicio(adquiridaEn) ? ` desde las ${formatearInicio(adquiridaEn)}` : ''}. Volvé a intentarlo cuando la libere o venza su reserva.`
  } else if (estado === ESTADOS_RESERVA.PERDIDA) {
    titulo = 'Perdiste la reserva de la factura'
    detalle = 'Venció por inactividad o la tomó otro operador. Lo que ya se guardó se conserva; para seguir tenés que volver a reservarla.'
  } else if (estado === ESTADOS_RESERVA.ERROR) {
    titulo = 'No se pudo reservar la factura'
    detalle = reserva.error?.message || 'No se pudo comprobar la reserva. Reintentá en unos instantes.'
  } else if (estado === ESTADOS_RESERVA.LIBERADA) {
    titulo = 'Factura liberada'
    detalle = 'Ya no tenés reservada esta factura.'
  }
  const bloqueada = estado !== ESTADOS_RESERVA.ADQUIRIENDO
  return (
    <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" role="status" data-estado-reserva={estado}>
      <p className="flex items-center gap-2 font-semibold"><Lock className="h-4 w-4" aria-hidden="true" /> {titulo}</p>
      <p>{detalle}</p>
      {bloqueada && (
        <div className="flex flex-wrap gap-2">
          <SESButton variant="secondary" size="sm" onClick={onReintentar}>Intentar reservar de nuevo</SESButton>
          <SESButton variant="ghost" size="sm" onClick={onVolver}>Volver a documentos</SESButton>
        </div>
      )}
    </div>
  )
}

export default function PreparacionFacturaPage() {
  const { documentoId } = useParams()
  const navigate = useNavigate()
  const reserva = useReservaDocumento(documentoId)
  const datos = usePreparacionFactura(documentoId, { activa: reserva.editable })
  const { filas, cargado, preparacion, contexto } = datos
  const [filtro, setFiltro] = useState(FILTROS_RENGLONES.TODOS)
  const [pdfAmpliado, setPdfAmpliado] = useState(false)
  const [proceso, setProceso] = useState({ procesando: false, desde: null, error: '', pendientes: [], resultado: null })
  const [ahora, setAhora] = useState(0)
  const listaRef = useRef(null)
  const resueltosPrevios = useRef(0)

  const procesada = proceso.resultado != null
  const resumen = useMemo(() => resumirFilas(filas), [filas])
  const visibles = useMemo(() => filtrarFilas(filas, filtro), [filas, filtro])
  const motivoDeshabilitado = motivoProcesarDeshabilitado({ editable: reserva.editable, cargado, filas, preparacion, procesando: proceso.procesando, procesada: procesada })
  const controlesBloqueados = !reserva.editable || proceso.procesando || procesada
  const interpretacionVigente = datos.vigencia === VIGENCIA.VIGENTE
  const irARevision = () => navigate(`/documentos-compras/${encodeURIComponent(documentoId)}/revision-factura`)

  // Tiempo transcurrido REAL de la consulta (sin porcentaje ni estimación).
  useEffect(() => {
    if (!proceso.procesando) return undefined
    const intervalo = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(intervalo)
  }, [proceso.procesando])

  // Al resolverse un renglón, el foco pasa al siguiente pendiente sin alterar el orden.
  useEffect(() => {
    if (resumen.resueltos > resueltosPrevios.current) {
      const siguiente = siguientePendiente(filas)
      const nodo = siguiente == null ? null : listaRef.current?.querySelector(`[data-renglon="${siguiente.numeroLinea}"]`)
      nodo?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    }
    resueltosPrevios.current = resumen.resueltos
  }, [resumen.resueltos, filas])

  const confirmar = useCallback((numeroLinea, decision) => {
    reserva.registrarAccion().catch(() => {})
    return datos.guardar(numeroLinea, decision)
  }, [reserva, datos])

  const guardarCodigoBarras = useCallback((articuloId, codigo) => {
    reserva.registrarAccion().catch(() => {})
    return datos.guardarCodigoBarras(articuloId, codigo)
  }, [reserva, datos])

  const procesar = async () => {
    if (proceso.procesando || procesada || datos.procesar.procesada()) return
    reserva.registrarAccion().catch(() => {})
    setProceso({ procesando: true, desde: Date.now(), error: '', pendientes: [], resultado: null })
    setAhora(Date.now())
    try {
      const resultado = await datos.procesar()
      // `null`: la guarda del hook ignoró una invocación duplicada; el estado vigente no se toca.
      if (resultado == null) return
      setProceso({ procesando: false, desde: null, error: '', pendientes: [], resultado })
      irARevision()
    } catch (causa) {
      setProceso({ procesando: false, desde: null, error: causa?.message || 'La factura no se pudo procesar.', pendientes: causa?.pendientes ?? [], resultado: null })
      if (causa?.code === 'MATCHING_INCOMPLETO') void datos.refrescar()
    }
  }

  const salir = async () => {
    await reserva.cancelar().catch(() => {})
    navigate('/documentos-compras')
  }
  const reintentarReserva = () => { registroReservas.adquirir(documentoId).catch(() => {}) }

  return (
    <div className="space-y-3" data-pagina="preparacion-factura">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Preparación de factura</h1>
          <p className="text-xs text-slate-600">Vinculá cada renglón con su artículo SES. Se guarda en el momento.</p>
        </div>
        <SESButton variant="secondary" size="sm" onClick={() => { void salir() }} disabled={proceso.procesando}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Salir y liberar la factura
        </SESButton>
      </div>

      {datos.errorContexto && <p className="text-sm text-red-700" role="alert">{datos.errorContexto}</p>}

      <div className="grid gap-3 lg:h-[calc(100vh-10.5rem)] lg:grid-cols-[minmax(0,42%)_minmax(0,1fr)]">
        <DocumentoFacturaPanel documento={contexto?.documento ?? null} evidencia={contexto?.evidencia ?? null} cargando={contexto == null && !datos.errorContexto} pdf={datos.pdf} onAmpliar={() => setPdfAmpliado(true)} />

        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white" aria-label="Artículos y presentaciones">
          {!reserva.editable ? (
            <div className="p-3"><EstadoReserva reserva={reserva} onReintentar={reintentarReserva} onVolver={() => navigate('/documentos-compras')} /></div>
          ) : (
            <>
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
                <p className="text-sm font-semibold text-slate-900" data-contador>
                  {resumen.resueltos} / {resumen.requeridos} <span className="font-normal text-slate-600">renglones resueltos</span>
                </p>
                <div className="flex gap-1" role="group" aria-label="Filtro de renglones">
                  <SESButton size="sm" variant={filtro === FILTROS_RENGLONES.TODOS ? 'primary' : 'secondary'} onClick={() => setFiltro(FILTROS_RENGLONES.TODOS)}>Todos</SESButton>
                  <SESButton size="sm" variant={filtro === FILTROS_RENGLONES.PENDIENTES ? 'primary' : 'secondary'} onClick={() => setFiltro(FILTROS_RENGLONES.PENDIENTES)}>
                    Solo pendientes{resumen.pendientes > 0 ? ` (${resumen.pendientes})` : ''}
                  </SESButton>
                </div>
              </header>

              <div ref={listaRef} className="min-h-0 flex-1 overflow-y-auto p-3" data-lista-renglones>
                {datos.sincronizacion.cargaFallida && (
                  <p className="mb-2 text-sm text-red-700" role="alert">
                    {datos.sincronizacion.errorCarga} <SESButton variant="secondary" size="sm" onClick={() => datos.reintentarCarga()}>Reintentar</SESButton>
                  </p>
                )}
                {!cargado && !datos.sincronizacion.cargaFallida && <p className="text-sm text-slate-600">Cargando renglones…</p>}
                {cargado && visibles.length === 0 && (
                  <p className="text-sm text-slate-600">{filtro === FILTROS_RENGLONES.PENDIENTES ? 'No quedan renglones pendientes.' : 'La factura no tiene renglones.'}</p>
                )}
                <ul className="space-y-2">
                  {cargado && visibles.map((fila) => (
                    <PreparacionRenglon
                      key={fila.numeroLinea}
                      fila={fila}
                      articulos={datos.articulos}
                      deshabilitado={controlesBloqueados}
                      proveedorId={datos.proveedorId}
                      candidatosDe={datos.candidatosDe}
                      onConfirmar={confirmar}
                      onReintentar={datos.reintentarRenglon}
                      estadoCodigoBarras={datos.codigosBarras[fila.articuloId]}
                      onGuardarCodigoBarras={guardarCodigoBarras}
                    />
                  ))}
                </ul>
              </div>

              <footer className="space-y-2 border-t border-slate-200 px-3 py-2">
                {proceso.procesando && (
                  <p className="text-xs text-slate-700" role="status" data-procesando>
                    Procesando la factura. Puede demorar más de un minuto. Tiempo transcurrido: <strong data-transcurrido>{formatearTranscurrido(ahora - proceso.desde)}</strong>
                  </p>
                )}
                {proceso.error && (
                  <div className="text-xs text-red-700" role="alert" data-error-proceso>
                    <p>{proceso.error}</p>
                    {proceso.pendientes.length > 0 && (
                      <ul className="list-disc pl-5">{proceso.pendientes.map((pendiente) => <li key={pendiente.numeroLinea}>Renglón {pendiente.numeroLinea}: {pendiente.error}</li>)}</ul>
                    )}
                    <p className="text-slate-600">Lo ya guardado se conserva. Podés corregir y volver a procesar.</p>
                  </div>
                )}
                {interpretacionVigente && !proceso.procesando && (
                  <p className="text-xs text-emerald-800" role="status" data-factura-procesada>
                    <SESBadge variant="success" size="sm">Factura procesada</SESBadge> Las vinculaciones no cambiaron: podés volver a la Revisión sin procesar de nuevo.
                  </p>
                )}
                {datos.vigencia === VIGENCIA.DESCONOCIDA && (
                  <p className="text-xs text-red-700" role="alert">
                    No se pudo comprobar si la factura ya está procesada. <button type="button" className="underline" onClick={datos.reintentarVigencia}>Reintentar</button>
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-600" data-motivo-deshabilitado>{motivoDeshabilitado && !proceso.procesando && !interpretacionVigente ? motivoDeshabilitado : ''}</p>
                  {interpretacionVigente ? (
                    <SESButton disabled={controlesBloqueados} onClick={irARevision}>Ir a Revisión</SESButton>
                  ) : (
                    <SESButton disabled={motivoDeshabilitado != null || datos.vigencia !== VIGENCIA.SIN_EJECUCION} onClick={() => { void procesar() }}>
                      {proceso.procesando ? 'Procesando…' : 'Procesar factura'}
                    </SESButton>
                  )}
                </div>
              </footer>
            </>
          )}
        </section>
      </div>

      <PdfPreviewDialog
        open={pdfAmpliado}
        titulo={contexto ? `${etiquetaComprobante(contexto.documento.comprobante)} · ${etiquetaProveedor(contexto.documento.proveedor)}` : 'Documento original'}
        blobUrl={datos.pdf.blobUrl}
        loading={datos.pdf.cargando}
        error={datos.pdf.error}
        onClose={() => setPdfAmpliado(false)}
      />
    </div>
  )
}

