import { useCallback, useEffect, useSyncExternalStore } from 'react'

import { registroReservas } from '../../services/reservaDocumentoActual.js'

// Infraestructura de reserva para el futuro circuito operativo (todavía sin pantallas que la usen). Adquiere la reserva de la factura, la renueva ante
// actividad real del operador (clics, teclas, toques) o una acción operativa explícita (el tráfico HTTP genérico NO renueva), informa titular y momento de adquisición, y expone `editable`: false cuando la factura está en
// uso por otro operador o la reserva se perdió. Las credenciales se conservan en memoria mientras dure el circuito (no se liberan al desmontar una
// pantalla); `cancelar` las libera. Al cerrar o recargar la pestaña se intenta liberar (si no llega, la reserva vence sola a los 30 minutos).
const EVENTOS_ACTIVIDAD = ['pointerdown', 'keydown', 'touchstart']

export const useReservaDocumento = (documentoId, { registro = registroReservas } = {}) => {
  const reserva = useSyncExternalStore(
    useCallback((avisar) => registro.suscribir((id) => { if (id === documentoId) avisar() }), [registro, documentoId]),
    () => registro.obtener(documentoId),
    () => null,
  )

  useEffect(() => {
    if (!documentoId) return undefined
    registro.adquirir(documentoId).catch(() => {})
    const actividad = () => { registro.registrarActividad(documentoId).catch(() => {}) }
    const salir = () => { registro.liberarTodasAlSalir() }
    for (const evento of EVENTOS_ACTIVIDAD) window.addEventListener(evento, actividad, { passive: true })
    window.addEventListener('pagehide', salir)
    return () => {
      for (const evento of EVENTOS_ACTIVIDAD) window.removeEventListener(evento, actividad)
      window.removeEventListener('pagehide', salir)
    }
  }, [registro, documentoId])

  const cancelar = useCallback(() => registro.liberar(documentoId), [registro, documentoId])
  // Acción operativa explícita (p. ej. confirmar un matching, procesar la factura): renueva sin esperar el límite de frecuencia.
  const registrarAccion = useCallback(() => registro.registrarActividad(documentoId, { accion: true }), [registro, documentoId])
  return {
    estado: reserva?.estado ?? null,
    editable: reserva?.editable === true,
    titular: reserva?.titular ?? null,
    adquiridaEn: reserva?.adquiridaEn ?? null,
    venceEn: reserva?.venceEn ?? null,
    error: reserva?.error ?? null,
    cancelar,
    registrarAccion,
  }
}

export default useReservaDocumento
