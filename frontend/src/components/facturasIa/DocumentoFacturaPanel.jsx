import { Maximize2 } from 'lucide-react'

import SESButton from '../ui/actions/SESButton'
import { etiquetaComprobante, etiquetaProveedor } from '../laboratorioIa/laboratorioIaPresentacion'

// Panel izquierdo del circuito operativo: el documento original visible durante toda la tarea (visor nativo del PDF con su navegación y zoom).
// Identificación mínima de proveedor y comprobante: sin datos de OCR, prompt ni modelo.
// Archivo nuevo: las pantallas históricas (Labo2Page, Labo2ReviewPage) se conservan íntegras y no se editan para extraer componentes.
export default function DocumentoFacturaPanel({ documento, pdf, onAmpliar }) {
  return (
    <section className="flex h-full min-h-[24rem] flex-col overflow-hidden rounded-lg border border-slate-200 bg-white" aria-label="Documento original" data-panel-documento>
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">{documento ? etiquetaProveedor(documento.proveedor) : 'Documento original'}</p>
          <p className="truncate text-xs text-slate-600">{documento ? etiquetaComprobante(documento.comprobante) : 'Cargando…'}</p>
        </div>
        <SESButton variant="ghost" size="sm" onClick={onAmpliar} disabled={!pdf.blobUrl}>
          <Maximize2 className="h-4 w-4" aria-hidden="true" /> Ampliar
        </SESButton>
      </header>
      <div className="flex min-h-0 flex-1 items-center justify-center bg-slate-100">
        {pdf.cargando && <p className="text-sm text-slate-600">Cargando PDF…</p>}
        {!pdf.cargando && pdf.error && <p className="px-6 text-center text-sm text-red-700">{pdf.error}</p>}
        {!pdf.cargando && !pdf.error && pdf.blobUrl && <iframe className="h-full w-full border-0" src={pdf.blobUrl} title="PDF original" />}
      </div>
    </section>
  )
}
