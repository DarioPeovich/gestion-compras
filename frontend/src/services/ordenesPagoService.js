import { apiClient } from './apiClient.js'

export class OrdenPagoServiceError extends Error {
  constructor(message, { status = null, code = null, detalle = null } = {}) {
    super(message)
    this.name = 'OrdenPagoServiceError'
    Object.assign(this, { status, code, detalle })
  }
}

const pedir = async (ruta, opciones) => {
  const response = await apiClient(`/ordenes-pago/confirmaciones/${ruta}`, opciones)
  const data = await response.json().catch(() => null)
  if (!response.ok || data?.ok !== true) {
    throw new OrdenPagoServiceError(typeof data?.error === 'string' ? data.error : 'No se pudo completar la operación.', {
      status: response.status, code: data?.code, detalle: data,
    })
  }
  return data
}

// Ambas son de sólo lectura: la preparación no reserva, numera ni registra nada.
export const consultarPendientes = (proveedorId, { signal } = {}) => pedir(`pendientes?proveedorId=${encodeURIComponent(proveedorId)}`, { signal })
export const prepararSeleccion = async (seleccion, { signal } = {}) => (await pedir('preparacion', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(seleccion), signal,
})).preparacion
