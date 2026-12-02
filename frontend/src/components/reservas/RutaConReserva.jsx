import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'

import AvisoReservaFactura from '../facturasIa/AvisoReservaFactura'
import useReservaDocumento from '../facturasIa/useReservaDocumento'

// Reserva exclusiva para las pantallas que no la toman por sí mismas (Review V2 y su ingreso, Laboratorio IA y Laboratorio 2), sin modificarlas:
//  - la pantalla se monta recién con la reserva tomada (sus cargas y guardados ya salen con ella);
//  - si se pierde, NO se desmonta (no se pierde lo cargado) pero queda inhabilitada hasta recuperarla.
function Protegida({ documentoId, children }) {
  const navigate = useNavigate()
  const reserva = useReservaDocumento(documentoId)
  const [abierta, setAbierta] = useState(false)
  if (reserva.editable && !abierta) setAbierta(true)

  return (
    <div className="space-y-3" data-ruta-con-reserva>
      {!reserva.editable && <AvisoReservaFactura documentoId={documentoId} reserva={reserva} onVolver={() => navigate('/documentos-compras')} />}
      {abierta && (
        <div inert={!reserva.editable} className={reserva.editable ? undefined : 'opacity-60'} data-contenido-protegido>
          {children}
        </div>
      )}
    </div>
  )
}

export default function RutaConReserva({ children }) {
  const { documentoId } = useParams()
  // Otro documento en la misma ruta es otra pantalla: se vuelve a montar desde cero.
  return <Protegida key={documentoId} documentoId={documentoId}>{children}</Protegida>
}
