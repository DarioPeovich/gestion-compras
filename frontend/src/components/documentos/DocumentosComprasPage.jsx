import { useCallback, useEffect, useRef, useState } from 'react'
import { Eye, FileText, Trash2, Upload } from 'lucide-react'
import SESBadge from '../ui/feedback/SESBadge'
import SESButton from '../ui/actions/SESButton'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog'
import SESSection from '../ui/layout/SESSection'
import SESTable from '../ui/data/SESTable'
import useSESToast from '../ui/feedback/useSESToast'
import {
  eliminarDocumento,
  listarPendientes,
  obtenerPdf,
  subirPdf,
} from '../../services/documentosComprasService'
import PdfPreviewDialog from './PdfPreviewDialog'
import {
  etiquetaOrigen,
  formatearBytes,
  formatearFecha,
  nombreDocumento,
} from './documentosPresentacion'

const mensajeSeguro = (error, predeterminado) => {
  if ([400, 404, 409].includes(error?.status) && error?.message) {
    return error.message
  }
  return predeterminado
}

export default function DocumentosComprasPage() {
  const { showToast } = useSESToast()
  const inputArchivoRef = useRef(null)
  const blobUrlRef = useRef(null)
  const solicitudPdfRef = useRef(0)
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

  const confirmarSubida = async () => {
    if (!archivo || subiendo) return

    setSubiendo(true)
    try {
      await subirPdf(archivo)
      cancelarArchivo()
      showToast({ type: 'success', message: 'Documento subido correctamente.' })
      await cargarDocumentos()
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
      await eliminarDocumento(documentoEliminar.id)
      setDocumentoEliminar(null)
      showToast({ type: 'success', message: 'Documento eliminado correctamente.' })
      await cargarDocumentos()
    } catch (error) {
      showToast({
        type: 'error',
        message: mensajeSeguro(error, 'No se pudo eliminar el documento.'),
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
          <input
            ref={inputArchivoRef}
            className="hidden"
            type="file"
            accept="application/pdf,.pdf"
            disabled={subiendo}
            onChange={(event) => setArchivo(event.target.files?.[0] ?? null)}
          />
          <SESButton onClick={() => inputArchivoRef.current?.click()} disabled={subiendo}>
            <Upload className="h-4 w-4" />
            Subir PDF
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
          <p className="mt-1 text-sm text-slate-500">Subí un PDF para comenzar.</p>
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
            {documentos.map((documento) => (
              <tr key={documento.id} className="text-sm text-slate-700">
                <td className="px-4 py-3">
                  <p className="max-w-xs truncate font-medium text-slate-900">{nombreDocumento(documento)}</p>
                  <p className="text-xs text-slate-500">{formatearBytes(documento.pdfSizeBytes)}</p>
                </td>
                <td className="whitespace-nowrap px-4 py-3">{formatearFecha(documento.createdAt)}</td>
                <td className="px-4 py-3">{documento.pdfPageCount ?? '—'}</td>
                <td className="px-4 py-3">{etiquetaOrigen(documento.origen)}</td>
                <td className="px-4 py-3"><SESBadge variant="warning">Pendiente</SESBadge></td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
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
                      disabled={eliminando}
                    >
                      <Trash2 className="h-4 w-4" />
                      Eliminar
                    </SESButton>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </SESTable>
      )}

      <PdfPreviewDialog
        open={Boolean(documentoVista)}
        titulo={nombreDocumento(documentoVista)}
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
        variant="danger"
        loading={eliminando}
        onConfirm={confirmarEliminacion}
        onCancel={() => !eliminando && setDocumentoEliminar(null)}
      />
    </SESSection>
  )
}
