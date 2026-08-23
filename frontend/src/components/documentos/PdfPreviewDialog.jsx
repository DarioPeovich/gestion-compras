import { useEffect } from 'react'
import { X } from 'lucide-react'
import SESButton from '../ui/actions/SESButton'

export default function PdfPreviewDialog({
  open,
  titulo,
  blobUrl,
  loading,
  error,
  onClose,
}) {
  useEffect(() => {
    if (!open) return undefined

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, open])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-title"
    >
      <div className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <h2 id="pdf-preview-title" className="truncate text-lg font-semibold text-slate-900">
            {titulo}
          </h2>
          <SESButton variant="ghost" size="sm" className="min-h-9 px-2" onClick={onClose} aria-label="Cerrar vista previa">
            <X className="h-5 w-5" />
          </SESButton>
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center bg-slate-100">
          {loading && <p className="text-sm text-slate-600">Cargando PDF…</p>}
          {!loading && error && (
            <p className="max-w-lg px-6 text-center text-sm text-red-700">{error}</p>
          )}
          {!loading && !error && blobUrl && (
            <iframe
              className="h-full w-full border-0"
              src={blobUrl}
              title={`Vista previa de ${titulo}`}
            />
          )}
        </div>

        <div className="flex justify-end border-t border-slate-200 px-5 py-3">
          <SESButton variant="secondary" onClick={onClose}>Cerrar</SESButton>
        </div>
      </div>
    </div>
  )
}
