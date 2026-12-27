import { apiClient } from './apiClient.js'

export class AplicacionNotaCreditoError extends Error {
  constructor(message, { status = null, code = null } = {}) {
    super(message)
    this.name = 'AplicacionNotaCreditoError'
    this.status = status
    this.code = code
  }
}

const pedir = async (ruta, opciones) => {
  const response = await apiClient(`/notas-credito/${ruta}`, opciones)
  const data = await response.json().catch(() => null)
  if (!response.ok || data?.ok !== true) {
    throw new AplicacionNotaCreditoError(data?.error ?? 'No se pudo completar la operación.', { status: response.status, code: data?.code })
  }
  return data
}
const enviar = (ruta, cuerpo) => pedir(ruta, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })
const base = (notaId) => `${encodeURIComponent(notaId)}/aplicaciones`

export const consultarAplicaciones = (notaId, { signal } = {}) => pedir(base(notaId), { signal })
export const aplicarNotaCredito = (notaId, cuerpo) => enviar(base(notaId), cuerpo)
export const revertirAplicacionNotaCredito = (notaId, aplicacionId, cuerpo) => enviar(`${base(notaId)}/${encodeURIComponent(aplicacionId)}/reversion`, cuerpo)
