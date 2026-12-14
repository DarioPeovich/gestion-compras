import apiClient from './apiClient.js'

// Estado de mantenimiento de la empresa propia. Un 401 sigue el circuito habitual de sesión inválida.
export const consultarMantenimiento = async () => {
  const response = await apiClient('/mantenimiento')
  if (!response.ok) throw new Error('No se pudo consultar el estado de mantenimiento')
  return response.json()
}
