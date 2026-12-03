import { Link } from 'react-router-dom'

import { MENSAJE_OCR_NO_HABILITADO, TITULO_OCR_NO_HABILITADO } from './ocrHabilitado.js'
import { useOcrHabilitado } from './useOcrHabilitado.js'

export function OcrNoHabilitado({ destino = '/comprobantes', textoEnlace = 'Ir a Comprobantes' }) {
  return (
    <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm" data-ocr-no-habilitado>
      <h2 className="text-lg font-semibold text-slate-900">{TITULO_OCR_NO_HABILITADO}</h2>
      <p className="mt-3 text-sm text-slate-600">{MENSAJE_OCR_NO_HABILITADO}</p>
      <Link to={destino} className="mt-5 inline-block text-sm font-medium text-blue-700 underline">{textoEnlace}</Link>
    </section>
  )
}

// Envuelve las rutas del circuito OCR: con el OCR deshabilitado (o sin poder saberlo) no monta la pantalla ni dispara ninguna de sus cargas.
export default function RutaOcr({ children, destino, textoEnlace }) {
  return useOcrHabilitado() ? children : <OcrNoHabilitado destino={destino} textoEnlace={textoEnlace} />
}
