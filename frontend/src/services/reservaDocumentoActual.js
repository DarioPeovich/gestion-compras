import apiClient, { instalarIntegracionReserva } from './apiClient.js'
import { crearClienteReservaDocumento, crearIntegracionApiClient, crearRegistroReservas } from './reservaDocumentoService.js'

// Reserva de trabajo de ESTA pestaña (singleton) e integración con apiClient. Sólo la importa el circuito operativo (y su hook): las pantallas
// históricas no la importan, de modo que su comportamiento HTTP no cambia. La integración no renueva la reserva (ver crearIntegracionApiClient).
export const cliente = crearClienteReservaDocumento({ api: apiClient })
export const registroReservas = crearRegistroReservas({ cliente })
instalarIntegracionReserva(crearIntegracionApiClient(registroReservas))
export default registroReservas
