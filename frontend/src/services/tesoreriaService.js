import { apiClient } from './apiClient.js'

export class TesoreriaServiceError extends Error {
  constructor(message, { status = null, code = null, saldoResultante = null } = {}) {
    super(message)
    this.name = 'TesoreriaServiceError'
    Object.assign(this, { status, code, saldoResultante })
  }
}

const pedir = async (ruta, opciones) => {
  const response = await apiClient(ruta, opciones)
  const data = await response.json().catch(() => null)
  if (!response.ok || data?.ok !== true) {
    throw new TesoreriaServiceError(typeof data?.error === 'string' ? data.error : 'No se pudo completar la operación.', {
      status: response.status, code: data?.code, saldoResultante: data?.saldoResultante,
    })
  }
  return data
}
const enviar = (ruta, method, cuerpo) => pedir(ruta, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })
const id = encodeURIComponent

// ── Configuración (ADMIN_EMPRESA) ──
export const listarTesorerias = async () => (await pedir('/tesorerias')).tesorerias
export const designarResponsable = (tesoreriaId, usuarioId) => enviar(`/tesorerias/${id(tesoreriaId)}`, 'PUT', { responsableUsuarioId: usuarioId })
export const autorizarOperador = (tesoreriaId, usuarioId) => pedir(`/tesorerias/${id(tesoreriaId)}/operadores/${id(usuarioId)}`, { method: 'PUT' })
export const revocarOperador = (tesoreriaId, usuarioId) => pedir(`/tesorerias/${id(tesoreriaId)}/operadores/${id(usuarioId)}`, { method: 'DELETE' })
export const crearCuenta = (tesoreriaId, datos) => enviar(`/tesorerias/${id(tesoreriaId)}/cuentas`, 'POST', datos)
export const renombrarCuenta = (tesoreriaId, cuentaId, nombre) => enviar(`/tesorerias/${id(tesoreriaId)}/cuentas/${id(cuentaId)}`, 'PUT', { nombre })

// ── Movimientos (operadores autorizados) ──
const medioDe = (tesoreriaId, cuentaId, medio) => `/tesorerias/${id(tesoreriaId)}/cuentas/${id(cuentaId)}/medios/${id(medio)}`
export const habilitarMedio = (tesoreriaId, cuentaId, medio) => pedir(medioDe(tesoreriaId, cuentaId, medio), { method: 'PUT' })
export const deshabilitarMedio = (tesoreriaId, cuentaId, medio) => pedir(medioDe(tesoreriaId, cuentaId, medio), { method: 'DELETE' })

export const consultarSaldos = async () => (await pedir('/movimientos-tesoreria/saldos')).cuentas
export const consultarMovimientos = async (cuentaId) => (await pedir(`/movimientos-tesoreria/cuentas/${id(cuentaId)}/movimientos`)).movimientos
const RUTAS = { apertura: 'apertura', ingreso: 'ingresos', egreso: 'egresos' }
export const registrarMovimiento = (tipo, cuentaId, cuerpo) => enviar(`/movimientos-tesoreria/cuentas/${id(cuentaId)}/${RUTAS[tipo]}`, 'POST', cuerpo)
