import { apiClient } from './apiClient.js'

const pedir = async (ruta, { signal } = {}) => {
  const response = await apiClient(ruta, { signal })
  const data = await response.json().catch(() => null)
  if (!response.ok || data?.ok !== true) throw Object.assign(new Error(data?.error ?? 'No se pudo consultar la Cuenta Corriente.'), { status: response.status })
  return data.data
}

// Todas son de sólo lectura y no sincronizan proveedores.
export const buscarProveedoresCuentaCorriente = (texto, opciones) => pedir(`/proveedores/cuenta-corriente/buscar?q=${encodeURIComponent(texto)}`, opciones)
export const obtenerComposicionSaldos = async (proveedorId, opciones) => {
  const data = await pedir(`/proveedores/${encodeURIComponent(proveedorId)}/cuenta-corriente/composicion`, opciones)
  if (!data?.proveedor || !Array.isArray(data.filas)) throw new Error('No se pudo consultar la Cuenta Corriente.')
  return data
}
export const obtenerHistorial = async (proveedorId, { desde, hasta } = {}, opciones) => {
  const fechas = new URLSearchParams(Object.entries({ desde, hasta }).filter(([, valor]) => valor)).toString()
  const data = await pedir(`/proveedores/${encodeURIComponent(proveedorId)}/cuenta-corriente/historial${fechas && `?${fechas}`}`, opciones)
  if (!data?.proveedor || !Array.isArray(data.filas)) throw new Error('No se pudo consultar la Cuenta Corriente.')
  return data
}
