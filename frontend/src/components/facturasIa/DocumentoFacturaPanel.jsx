import { useState } from 'react'
import { Maximize2 } from 'lucide-react'

import SESButton from '../ui/actions/SESButton'
import { etiquetaComprobante, etiquetaProveedor } from '../laboratorioIa/laboratorioIaPresentacion'
import EvidenciaDocumental from './EvidenciaDocumental'
import { construirEvidenciaVista } from './evidenciaDocumentalVista'

// Panel izquierdo compartido por Preparación y Revisión, sólo de consulta: los datos extraídos del comprobante (vista inicial) y el documento original
// (visor nativo del PDF con su navegación y zoom). Ambas vistas quedan montadas, así al alternar no se pierden la página ni el zoom.
// Archivo nuevo: las pantallas históricas (Labo2Page, Labo2ReviewPage) se conservan íntegras y no se editan para extraer componentes.
const VISTAS = [['datos', 'Datos extraídos'], ['original', 'Documento original']]

// La consulta de un comprobante registrado reutiliza el panel con `registrados`: sus propios datos en la primera pestaña y su encabezado.
export default function DocumentoFacturaPanel({ documento, evidencia, cargando = false, pdf, onAmpliar, registrados }) {
  const [elegida, setElegida] = useState(null)
  const vista = registrados ? null : construirEvidenciaVista(documento, evidencia)
  const tituloDatos = registrados ? 'Datos registrados' : VISTAS[0][1]
  // Sin datos con los que armar la vista (y ya sin nada por cargar) se abre el original.
  const activa = elegida ?? (registrados ? 'datos' : (vista != null || cargando ? 'datos' : 'original'))
  const capa = (nombre) => `absolute inset-0 ${activa === nombre ? '' : 'invisible'}`

  return (
    <section className="flex h-full min-h-[24rem] flex-col overflow-hidden rounded-lg border border-slate-200 bg-white" aria-label="Comprobante" data-panel-documento>
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">{registrados?.proveedor ?? (documento ? etiquetaProveedor(documento.proveedor) : 'Comprobante')}</p>
          <p className="truncate text-xs text-slate-600">{registrados?.comprobante ?? (documento ? etiquetaComprobante(documento.comprobante) : 'Cargando…')}</p>
        </div>
        <SESButton variant="ghost" size="sm" onClick={onAmpliar} disabled={!pdf.blobUrl}>
          <Maximize2 className="h-4 w-4" aria-hidden="true" /> Ampliar
        </SESButton>
      </header>

      <div className="flex gap-1 border-b border-slate-200 px-2 py-1" role="tablist" aria-label="Vista del comprobante">
        {VISTAS.map(([nombre, titulo]) => (
          <button
            key={nombre} type="button" role="tab" aria-selected={activa === nombre} onClick={() => setElegida(nombre)}
            className={`cursor-pointer px-3 py-1 text-sm text-blue-700 underline ${activa === nombre ? 'font-bold' : 'font-normal'}`}
          >
            {nombre === 'datos' ? tituloDatos : titulo}
          </button>
        ))}
      </div>

      <div className="relative min-h-0 flex-1 bg-slate-100">
        <div className={`${capa('datos')} overflow-y-auto`} role="tabpanel" aria-label={tituloDatos}>
          {registrados
            ? <div className="min-h-full bg-white p-5">{registrados.contenido}</div>
            : vista != null
              ? <EvidenciaDocumental vista={vista} />
              : <p className="p-4 text-sm text-slate-600">{cargando ? 'Cargando datos…' : 'Este comprobante no tiene datos extraídos para mostrar. Consultá el documento original.'}</p>}
        </div>
        <div className={`${capa('original')} flex items-center justify-center`} role="tabpanel" aria-label="Documento original">
          {pdf.cargando && <p className="text-sm text-slate-600">Cargando PDF…</p>}
          {!pdf.cargando && pdf.error && <p className="px-6 text-center text-sm text-red-700">{pdf.error}</p>}
          {!pdf.cargando && !pdf.error && pdf.blobUrl && <iframe className="h-full w-full border-0" src={pdf.blobUrl} title="PDF original" />}
        </div>
      </div>
    </section>
  )
}
