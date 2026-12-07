import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Eye, FileText, FlaskConical, LoaderCircle, Trash2, Upload } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import SESBadge from '../ui/feedback/SESBadge'
import SESButton from '../ui/actions/SESButton'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog'
import SESSection from '../ui/layout/SESSection'
import SESTable from '../ui/data/SESTable'
import useSESToast from '../ui/feedback/useSESToast'
import {
  eliminarDocumento,
  extraerDocumento,
  listarPendientes,
  obtenerPdf,
  subirDocumento,
} from '../../services/documentosComprasService'
import PdfPreviewDialog from './PdfPreviewDialog'
import { laboratorioIaHabilitado, reviewV2Habilitada } from '../laboratorioIa/laboratorioIaEstado'
import { resolverRutaDocumento } from '../labo2/rutaRegistroDocumento.js'
import { obtenerFuenteHidratacionLabo2 } from '../../services/laboratorio2Service.js'
import { ejecutarConReserva } from '../../services/accionConReserva.js'
import { registroReservas } from '../../services/reservaDocumentoActual.js'
import {
  etiquetaOrigen,
  formatearBytes,
  formatearFecha,
  presentarDocumento,
} from './documentosPresentacion'
import {
  ESTADO_EXTRACCION,
  puedeRegistrarDocumento,
  reservarExtraccion,
  resolverEstadoExtraccion,
} from './documentosExtraccionState'
import {
  vieneDeNuevoComprobante,
  volverANuevoComprobante,
} from './documentosComprasNavegacion'

const mensajeSeguro = (error, predeterminado) => {
  if ([400, 404, 409].includes(error?.status) && error?.message) {
    return error.message
  }
  return predeterminado
}

export default function DocumentosComprasPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const mostrarVolverANuevoComprobante = vieneDeNuevoComprobante(location.state)
  const { showToast } = useSESToast()
  const inputArchivoRef = useRef(null)
  const blobUrlRef = useRef(null)
  const solicitudPdfRef = useRef(0)
  const extraccionesEnCursoRef = useRef(new Set())
  const continuandoRef = useRef(false)
  const montadaRef = useRef(true)
  const [continuandoId, setContinuandoId] = useState(null)
  const [documentos, setDocumentos] = useState([])
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState('')
  const [archivo, setArchivo] = useState(null)
  const [subiendo, setSubiendo] = useState(false)
  const [documentoVista, setDocumentoVista] = useState(null)
  const [blobUrl, setBlobUrl] = useState(null)
  const [cargandoPdf, setCargandoPdf] = useState(false)
  const [errorPdf, setErrorPdf] = useState('')
  const [documentoEliminar, setDocumentoEliminar] = useState(null)
  const [eliminando, setEliminando] = useState(false)
  const [estadoExtraccionPorId, setEstadoExtraccionPorId] = useState({})

  const cargarDocumentos = useCallback(async () => {
    setCargando(true)
    setErrorCarga('')
    try {
      setDocumentos(await listarPendientes())
    } catch (error) {
      setErrorCarga(mensajeSeguro(error, 'No se pudieron cargar los documentos.'))
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    let vigente = true
    listarPendientes()
      .then((resultado) => { if (vigente) setDocumentos(resultado) })
      .catch((error) => {
        if (vigente) setErrorCarga(mensajeSeguro(error, 'No se pudieron cargar los documentos.'))
      })
      .finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [])

  const liberarBlobUrl = useCallback(() => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current)
      blobUrlRef.current = null
    }
    setBlobUrl(null)
  }, [])

  useEffect(() => () => {
    solicitudPdfRef.current += 1
    if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current)
  }, [])

  const cerrarVista = useCallback(() => {
    solicitudPdfRef.current += 1
    liberarBlobUrl()
    setDocumentoVista(null)
    setCargandoPdf(false)
    setErrorPdf('')
  }, [liberarBlobUrl])

  const abrirVista = async (documento) => {
    solicitudPdfRef.current += 1
    const solicitudActual = solicitudPdfRef.current
    liberarBlobUrl()
    setDocumentoVista(documento)
    setCargandoPdf(true)
    setErrorPdf('')

    try {
      const pdf = await obtenerPdf(documento.id)
      const nuevaUrl = URL.createObjectURL(pdf)
      if (solicitudActual !== solicitudPdfRef.current) {
        URL.revokeObjectURL(nuevaUrl)
        return
      }
      blobUrlRef.current = nuevaUrl
      setBlobUrl(nuevaUrl)
    } catch (error) {
      if (solicitudActual === solicitudPdfRef.current) {
        setErrorPdf(mensajeSeguro(error, 'No se pudo cargar la vista previa del PDF.'))
      }
    } finally {
      if (solicitudActual === solicitudPdfRef.current) setCargandoPdf(false)
    }
  }

  const cancelarArchivo = () => {
    setArchivo(null)
    if (inputArchivoRef.current) inputArchivoRef.current.value = ''
  }

  useEffect(() => {
    montadaRef.current = true
    return () => { montadaRef.current = false }
  }, [])

  // Retomar un documento: se averigua en qué paso quedó (sólo lectura, sin consultar a la IA) y se abre esa pantalla.
  const continuarDocumento = async (documento) => {
    if (continuandoRef.current) return
    continuandoRef.current = true
    setContinuandoId(documento.id)
    try {
      const destino = await resolverRutaDocumento(documento, { obtenerFuente: obtenerFuenteHidratacionLabo2, laboratorioHabilitado: laboratorioIaHabilitado() })
      if (!montadaRef.current) return
      if (destino.ruta) navigate(destino.ruta)
      else showToast({ type: 'error', message: destino.mensaje })
    } finally {
      continuandoRef.current = false
      if (montadaRef.current) setContinuandoId(null)
    }
  }

  const procesarDocumento = useCallback(async (documentoId) => {
    if (!reservarExtraccion(extraccionesEnCursoRef.current, documentoId)) return
    setEstadoExtraccionPorId((actual) => ({
      ...actual,
      [documentoId]: ESTADO_EXTRACCION.EXTRAYENDO,
    }))

    try {
      // Procesar (o reprocesar) modifica el documento: se hace con la reserva tomada.
      const resultado = await ejecutarConReserva(registroReservas, documentoId, () => extraerDocumento(documentoId))
      setDocumentos((actuales) => actuales.map((documento) => (
        documento.id === documentoId
          ? { ...documento, ...resultado.documento, tieneJson: true }
          : documento
      )))
      setEstadoExtraccionPorId((actual) => {
        const siguiente = { ...actual }
        delete siguiente[documentoId]
        return siguiente
      })
      showToast({ type: 'success', message: 'Datos extraídos correctamente.' })
    } catch (error) {
      if (error?.code === 'FACTURA_EN_USO') {
        // No hubo un intento fallido: el documento lo está trabajando otro.
        setEstadoExtraccionPorId((actual) => {
          const siguiente = { ...actual }
          delete siguiente[documentoId]
          return siguiente
        })
        showToast({ type: 'error', message: error.message })
        return
      }
      setEstadoExtraccionPorId((actual) => ({
        ...actual,
        [documentoId]: ESTADO_EXTRACCION.ERROR,
      }))
      showToast({ type: 'error', message: 'No se pudieron extraer los datos.' })
    } finally {
      extraccionesEnCursoRef.current.delete(documentoId)
    }
  }, [showToast])

  const confirmarSubida = async () => {
    if (!archivo || subiendo) return

    setSubiendo(true)
    try {
      const documento = await subirDocumento(archivo)
      cancelarArchivo()
      showToast({ type: 'success', message: 'Documento subido correctamente.' })
      setDocumentos((actuales) => [documento, ...actuales.filter(({ id }) => id !== documento.id)])
      setSubiendo(false)
      void procesarDocumento(documento.id)
    } catch (error) {
      showToast({
        type: 'error',
        message: mensajeSeguro(error, 'No se pudo subir el documento.'),
      })
    } finally {
      setSubiendo(false)
    }
  }

  const confirmarEliminacion = async () => {
    if (!documentoEliminar || eliminando) return

    setEliminando(true)
    try {
      await ejecutarConReserva(registroReservas, documentoEliminar.id, () => eliminarDocumento(documentoEliminar.id))
      setDocumentoEliminar(null)
      showToast({ type: 'success', message: 'Documento eliminado correctamente.' })
      await cargarDocumentos()
    } catch (error) {
      showToast({
        type: 'error',
        message: error?.code === 'FACTURA_EN_USO' ? error.message : mensajeSeguro(error, 'No se pudo eliminar el documento.'),
      })
    } finally {
      setEliminando(false)
    }
  }

  return (
    <SESSection
      title="Documentos de Compras"
      subtitle="Comprobantes pendientes de revisión e ingreso."
      icon={FileText}
      actions={(
        <>
          {mostrarVolverANuevoComprobante && (
            <SESButton variant="secondary" onClick={() => volverANuevoComprobante(navigate)}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Volver a Nuevo comprobante
            </SESButton>
          )}
          <input
            ref={inputArchivoRef}
            className="hidden"
            type="file"
            accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
            disabled={subiendo}
            onChange={(event) => setArchivo(event.target.files?.[0] ?? null)}
          />
          {laboratorioIaHabilitado() && (
            <SESButton variant="secondary" onClick={() => navigate('/documentos-compras/laboratorio-ia')}>
              <FlaskConical className="h-4 w-4" aria-hidden="true" />
              Laboratorio IA
            </SESButton>
          )}
          <SESButton onClick={() => inputArchivoRef.current?.click()} disabled={subiendo}>
            <Upload className="h-4 w-4" />
            Subir documento
          </SESButton>
        </>
      )}
    >
      {archivo && (
        <div className="mb-5 flex flex-col gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-900">{archivo.name}</p>
            <p className="text-xs text-slate-600">{formatearBytes(archivo.size)}</p>
          </div>
          <div className="flex gap-2">
            <SESButton variant="secondary" onClick={cancelarArchivo} disabled={subiendo}>
              Cancelar
            </SESButton>
            <SESButton onClick={confirmarSubida} disabled={subiendo}>
              {subiendo ? 'Subiendo…' : 'Confirmar subida'}
            </SESButton>
          </div>
        </div>
      )}

      {cargando && <p className="py-10 text-center text-sm text-slate-600">Cargando documentos…</p>}

      {!cargando && errorCarga && (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <p className="text-sm text-red-700">{errorCarga}</p>
          <SESButton variant="secondary" onClick={cargarDocumentos}>Reintentar</SESButton>
        </div>
      )}

      {!cargando && !errorCarga && documentos.length === 0 && (
        <div className="py-12 text-center">
          <FileText className="mx-auto mb-3 h-9 w-9 text-slate-400" />
          <p className="font-medium text-slate-700">No hay documentos pendientes.</p>
          <p className="mt-1 text-sm text-slate-500">Subí un PDF, JPG o PNG para comenzar.</p>
        </div>
      )}

      {!cargando && !errorCarga && documentos.length > 0 && (
        <SESTable>
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Documento</th>
              <th className="px-4 py-3 font-semibold">Fecha</th>
              <th className="px-4 py-3 font-semibold">Páginas</th>
              <th className="px-4 py-3 font-semibold">Origen</th>
              <th className="px-4 py-3 font-semibold">Estado</th>
              <th className="px-4 py-3 text-right font-semibold">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {documentos.map((documento) => {
              const estadoExtraccion = resolverEstadoExtraccion(
                documento,
                estadoExtraccionPorId[documento.id],
              )
              const extrayendo = estadoExtraccion === ESTADO_EXTRACCION.EXTRAYENDO
              const listoParaRegistrar = puedeRegistrarDocumento(
                documento,
                estadoExtraccionPorId[documento.id],
              )

              const presentacion = presentarDocumento(documento)

              return (
              <tr key={documento.id} className="text-sm text-slate-700">
                <td className="px-4 py-3">
                  <p className="max-w-xs truncate font-medium text-slate-900" title={presentacion.titulo}>{presentacion.titulo}</p>
                  {presentacion.ocr && <p className="max-w-xs truncate text-xs text-slate-600" title={presentacion.ocr}>{presentacion.ocr}</p>}
                  <p className="text-xs text-slate-500">{formatearBytes(documento.pdfSizeBytes)}</p>
                </td>
                <td className="whitespace-nowrap px-4 py-3">{formatearFecha(documento.createdAt)}</td>
                <td className="px-4 py-3">{documento.pdfPageCount ?? '—'}</td>
                <td className="px-4 py-3">{etiquetaOrigen(documento.origen)}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-col items-start gap-1">
                    <SESBadge variant="warning">Pendiente</SESBadge>
                    {extrayendo && (
                      <span className="inline-flex items-center gap-1 text-xs text-blue-700">
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                        Procesando documento...
                      </span>
                    )}
                    {/* Una revisión en contingencia nunca se informa como lista para registrar. */}
                    {estadoExtraccion === ESTADO_EXTRACCION.LISTO && documento.listoParaCompletarEnIngreso === true && (
                      <span className="text-xs font-medium text-amber-700">Pendiente de completar en ingreso</span>
                    )}
                    {estadoExtraccion === ESTADO_EXTRACCION.LISTO && documento.listoParaCompletarEnIngreso !== true && (
                      <span className="text-xs font-medium text-emerald-700">Listo para registrar</span>
                    )}
                    {estadoExtraccion === ESTADO_EXTRACCION.ERROR && (
                      <span className="text-xs font-medium text-red-700">No se pudieron extraer los datos.</span>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
                    {listoParaRegistrar && documento.listoParaCompletarEnIngreso === true ? (
                      <SESButton
                        size="sm"
                        onClick={() => void continuarDocumento(documento)}
                        disabled={cargandoPdf || eliminando || continuandoId != null}
                      >
                        {continuandoId === documento.id ? 'Abriendo…' : 'Completar ingreso'}
                      </SESButton>
                    ) : listoParaRegistrar ? (
                      <SESButton
                        size="sm"
                        onClick={() => void continuarDocumento(documento)}
                        disabled={cargandoPdf || eliminando || continuandoId != null}
                      >
                        {continuandoId === documento.id ? 'Abriendo…' : 'Registrar en Compras'}
                      </SESButton>
                    ) : !extrayendo && (
                      <SESButton
                        size="sm"
                        onClick={() => void procesarDocumento(documento.id)}
                        disabled={cargandoPdf || eliminando}
                      >
                        {estadoExtraccion === ESTADO_EXTRACCION.ERROR ? 'Reintentar' : 'Procesar'}
                      </SESButton>
                    )}
                    {/* Alternativa voluntaria. No se ofrece sobre lo confirmado en la revisión económica, para no pisarlo. */}
                    {reviewV2Habilitada() && listoParaRegistrar && documento.revisadoEnLaboratorio2 !== true && (
                      <SESButton
                        variant="secondary"
                        size="sm"
                        onClick={() => navigate(`/documentos-compras/${documento.id}/revisar`)}
                        disabled={cargandoPdf || eliminando || continuandoId != null}
                      >
                        Review V2
                      </SESButton>
                    )}
                    <SESButton
                      variant="secondary"
                      size="sm"
                      onClick={() => abrirVista(documento)}
                      disabled={cargandoPdf || eliminando}
                    >
                      <Eye className="h-4 w-4" />
                      Ver
                    </SESButton>
                    <SESButton
                      variant="danger"
                      size="sm"
                      onClick={() => setDocumentoEliminar(documento)}
                      disabled={eliminando || extrayendo}
                    >
                      <Trash2 className="h-4 w-4" />
                      Eliminar
                    </SESButton>
                  </div>
                </td>
              </tr>
              )
            })}
          </tbody>
        </SESTable>
      )}

      <PdfPreviewDialog
        open={Boolean(documentoVista)}
        titulo={presentarDocumento(documentoVista).titulo}
        blobUrl={blobUrl}
        loading={cargandoPdf}
        error={errorPdf}
        onClose={cerrarVista}
      />

      <SESConfirmDialog
        open={Boolean(documentoEliminar)}
        title="Eliminar documento"
        message="¿Eliminar este documento pendiente? El PDF será eliminado y esta acción no se puede deshacer."
        confirmLabel={eliminando ? 'Eliminando…' : 'Eliminar'}
        cancelLabel="Cancelar"
        confirmVariant="danger"
        loading={eliminando}
        onConfirm={confirmarEliminacion}
        onCancel={() => !eliminando && setDocumentoEliminar(null)}
      />
    </SESSection>
  )
}
