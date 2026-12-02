import apiClient from './apiClient.js'

// Administración de parámetros por empresa. Dos clientes sobre el mismo contrato:
//   ADMIN_EMPRESA → /parametros (su propia empresa, sólo los parámetros autorizados);
//   ADMIN_SES     → /admin/empresas/:empresaId/parametros (empresa seleccionada, todos los parámetros).
// El nivel de acceso lo aplica el backend: acá no se decide nada.

export class ParametrosServiceError extends Error {
  constructor(message, { status = null, code = null } = {}) {
    super(message)
    this.name = 'ParametrosServiceError'
    this.status = status
    this.code = code
  }
}

export const CODIGOS_PARAMETROS = Object.freeze({
  MODIFICADO: 'PARAMETRO_MODIFICADO',
  VALOR_INVALIDO: 'PARAMETRO_VALOR_INVALIDO',
})

const leerRespuesta = async (response) => {
  let data
  try {
    data = await response.json()
  } catch {
    throw new ParametrosServiceError('El servidor devolvió una respuesta inválida.', { status: response.status })
  }

  if (!response.ok || data?.ok !== true) {
    const mensaje = typeof data?.error === 'string' && data.error.trim()
      ? data.error
      : 'No fue posible completar la operación.'
    throw new ParametrosServiceError(mensaje, { status: response.status, code: typeof data?.code === 'string' ? data.code : null })
  }
  return data
}

const crearCliente = (base) => ({
  listar: async () => (await leerRespuesta(await apiClient(base))).parametros,
  guardar: async (clave, valor, version) => (await leerRespuesta(await apiClient(`${base}/${encodeURIComponent(clave)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ valor, version }),
  }))).parametro,
})

export const crearClienteParametrosEmpresa = () => crearCliente('/parametros')

export const crearClienteParametrosAdminSes = (empresaId) => crearCliente(`/admin/empresas/${encodeURIComponent(empresaId)}/parametros`)
