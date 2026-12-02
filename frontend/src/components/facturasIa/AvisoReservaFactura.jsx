import { useEffect, useRef, useState } from 'react'
import { Lock } from 'lucide-react'

import PdfPreviewDialog from '../documentos/PdfPreviewDialog'
import SESButton from '../ui/actions/SESButton'
import { obtenerPdf } from '../../services/documentosComprasService.js'
import { registroReservas } from '../../services/reservaDocumentoActual.js'
import { ESTADOS_RESERVA } from '../../services/reservaDocumentoService.js'

// Estado de la reserva cuando la factura no es editable. Ofrece además consultar el documento original, que es sólo lectura.
function VerOriginal({ documentoId }) {
  const [vista, setVista] = useState(null) // { cargando, blobUrl, error }
  const url = useRef(null)
  const liberarUrl = () => { if (url.current) URL.revokeObjectURL(url.current); url.current = null }
  useEffect(() => liberarUrl, [])
  const abrir = async () => {
    setVista({ cargando: true, blobUrl: null, error: '' })
    try {
      const pdf = await obtenerPdf(documentoId)
      liberarUrl()
      url.current = URL.createObjectURL(pdf)
      setVista({ cargando: false, blobUrl: url.current, error: '' })
    } catch (error) {
      setVista({ cargando: false, blobUrl: null, error: error?.message || 'No se pudo cargar el documento.' })
    }
  }
  return (
    <>
      <SESButton variant="secondary" size="sm" onClick={() => { void abrir() }}>Ver documento original</SESButton>
      <PdfPreviewDialog open={vista != null} titulo="Documento original" blobUrl={vista?.blobUrl ?? null} loading={vista?.cargando === true} error={vista?.error ?? ''} onClose={() => { liberarUrl(); setVista(null) }} />
    </>
  )
}
const TITULOS = {
  [ESTADOS_RESERVA.EN_USO]: 'Factura en uso',
  [ESTADOS_RESERVA.PERDIDA]: 'Perdiste la reserva de la factura',
  [ESTADOS_RESERVA.ERROR]: 'No se pudo reservar la factura',
  [ESTADOS_RESERVA.LIBERADA]: 'Factura liberada',
}

export default function AvisoReservaFactura({ documentoId, reserva, onVolver }) {
  const titulo = TITULOS[reserva.estado] ?? 'Reservando la factura…'
  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status" data-estado-reserva={reserva.estado}>
      <p className="flex items-center gap-2 font-semibold"><Lock className="h-4 w-4" aria-hidden="true" /> {titulo}</p>
      {reserva.estado === ESTADOS_RESERVA.EN_USO && <p>La está trabajando {reserva.titular?.login ?? 'otro operador'}.</p>}
      {reserva.error && <p>{reserva.error.message ?? reserva.error}</p>}
      {TITULOS[reserva.estado] && (
        <div className="flex flex-wrap gap-2">
          <SESButton variant="secondary" size="sm" onClick={() => { registroReservas.adquirir(documentoId).catch(() => {}) }}>Intentar reservar de nuevo</SESButton>
          <VerOriginal documentoId={documentoId} />
          <SESButton variant="ghost" size="sm" onClick={onVolver}>Volver a documentos</SESButton>
        </div>
      )}
    </div>
  )
}
