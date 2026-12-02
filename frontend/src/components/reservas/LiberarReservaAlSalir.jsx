import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

import { documentoAbandonado } from '../../services/documentoDeTrabajo.js'
import { registroReservas } from '../../services/reservaDocumentoActual.js'

// Salida normal del trabajo sobre un documento (bandeja, menú, atrás del navegador, fin del ingreso): libera su reserva. Las transiciones entre
// pantallas del MISMO documento no la liberan. Si hay una modificación en curso, se libera cuando termina. Un único punto para todos los circuitos.
export default function LiberarReservaAlSalir({ registro = registroReservas }) {
  const { pathname } = useLocation()
  const anterior = useRef(pathname)
  useEffect(() => {
    const abandonado = documentoAbandonado(anterior.current, pathname)
    anterior.current = pathname
    if (abandonado != null) registro.abandonar(abandonado)
  }, [pathname, registro])
  return null
}
