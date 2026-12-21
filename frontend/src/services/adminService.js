import apiClient from './apiClient.js'

export class AdminServiceError extends Error {
  constructor(message, { status = null } = {}) {
    super(message)
    this.name = 'AdminServiceError'
    this.status = status
  }
}

const leerRespuesta = async (response) => {
  let data
  try {
    data = await response.json()
  } catch {
    throw new AdminServiceError('El servidor devolvió una respuesta inválida.', {
      status: response.status,
    })
  }

  if (!response.ok || data?.ok !== true) {
    const mensaje = typeof data?.error === 'string' && data.error.trim()
      ? data.error
      : 'No fue posible completar la operación.'
    throw new AdminServiceError(mensaje, { status: response.status })
  }

  return data
}

const enviarJson = (path, method, body) => apiClient(path, {
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export const consultarInfraestructura = async () => leerRespuesta(await apiClient('/admin/infraestructura'))

// Versiones publicadas de cada componente, con el canal del servidor (21.9): { canal, versiones: [{ version, digest, tipo }] }, de la más nueva a la más vieja.
export const buscarVersiones = async () => await leerRespuesta(await apiClient('/admin/versiones'))
export const buscarVersionesCentral = async () => await leerRespuesta(await apiClient('/admin/versiones/central'))

export const consultarInstalacion = async () => (await leerRespuesta(await apiClient('/admin/instalacion'))).operacion

export const instalarVersion = async ({ version, digest }) => (await leerRespuesta(await enviarJson('/admin/instalacion', 'POST', { version, digest }))).operacion

// Actualización de SES Central (documento 10, sección 21.9, 6D.3). Su operación tiene registro propio en el ejecutor. `{ version, digest }`: una versión publicada.
export const consultarActualizacionCentral = async () => (await leerRespuesta(await apiClient('/admin/central/operacion'))).operacion

export const actualizarCentral = async ({ version, digest }) => (await leerRespuesta(await enviarJson('/admin/central/actualizacion', 'POST', { version, digest }))).operacion

// Circuito de distribución (documento 10, sección 21.5). El estado de la operación es el mismo de la instalación.
export const consultarDistribucion = async () => leerRespuesta(await apiClient('/admin/distribucion'))

export const operarDistribucion = async (pedido) => (await leerRespuesta(await enviarJson('/admin/distribucion', 'POST', pedido))).operacion

// Respaldos (documento 10, sección 21.7, 6D.1). La última operación de respaldo es independiente de la de instalación y distribución.
export const listarRespaldos = async () => leerRespuesta(await apiClient('/admin/respaldos'))

export const consultarRespaldo = async () => (await leerRespuesta(await apiClient('/admin/respaldos/operacion'))).operacion

// `pedido`: { empresa: <id> } o { global: true }.
export const pedirRespaldo = async (pedido) => (await leerRespuesta(await enviarJson('/admin/respaldos', 'POST', pedido))).operacion

// Restauración de una empresa (documento 10, sección 21.8, 6D.2). `pedido`: { empresa: <id>, archivo: <nombre del respaldo> }. Misma operación única de respaldos.
export const pedirRestauracion = async (pedido) => (await leerRespuesta(await enviarJson('/admin/respaldos/restauracion', 'POST', pedido))).operacion

export const listarEmpresas = async () => {
  const data = await leerRespuesta(await apiClient('/admin/empresas'))
  return data.empresas
}

export const obtenerEmpresa = async (id) => {
  const data = await leerRespuesta(await apiClient(`/admin/empresas/${id}`))
  return data.empresa
}

export const crearEmpresa = async (datos) => {
  const data = await leerRespuesta(await enviarJson('/admin/empresas', 'POST', datos))
  return data.empresa
}

export const actualizarEmpresa = async (id, datos) => {
  const data = await leerRespuesta(await enviarJson(`/admin/empresas/${id}`, 'PUT', datos))
  return data.empresa
}

export const cambiarEstadoEmpresa = async (id, activa) => {
  const data = await leerRespuesta(await enviarJson(
    `/admin/empresas/${id}/estado`,
    'PATCH',
    { activa },
  ))
  return data.empresa
}

export const listarUsuarios = async () => {
  const data = await leerRespuesta(await apiClient('/admin/usuarios'))
  return data.usuarios
}

export const obtenerUsuario = async (id) => {
  const data = await leerRespuesta(await apiClient(`/admin/usuarios/${id}`))
  return data.usuario
}

export const crearUsuario = async (datos) => {
  const data = await leerRespuesta(await enviarJson('/admin/usuarios', 'POST', datos))
  // `aviso`: el usuario se creó inactivo porque el vínculo con WinDev no se completó.
  return data.aviso ? { ...data.usuario, aviso: data.aviso } : data.usuario
}

export const listarUsuariosWinDev = async (empresaId) => {
  const data = await leerRespuesta(await apiClient(`/admin/empresas/${empresaId}/usuarios-windev`))
  return data.usuarios
}

export const vincularUsuario = async (id, windevUserId) => {
  const data = await leerRespuesta(await enviarJson(`/admin/usuarios/${id}/vinculo`, 'PUT', { windevUserId }))
  return data.usuario
}

export const desvincularUsuario = async (id) => {
  const data = await leerRespuesta(await apiClient(`/admin/usuarios/${id}/vinculo`, { method: 'DELETE' }))
  return data.usuario
}

export const actualizarUsuario = async (id, datos) => {
  const data = await leerRespuesta(await enviarJson(`/admin/usuarios/${id}`, 'PUT', datos))
  return data.usuario
}

export const cambiarEstadoUsuario = async (id, activo) => {
  const data = await leerRespuesta(await enviarJson(
    `/admin/usuarios/${id}/estado`,
    'PATCH',
    { activo },
  ))
  return data.usuario
}

// Mantenimiento por empresa (documento 10, sección 19).
const RUTAS_MANTENIMIENTO = {
  anunciar: ['POST', ''],
  confirmar: ['POST', '/confirmar'],
  habilitar: ['POST', '/habilitar'],
  cancelar: ['DELETE', ''],
}

export const listarMantenimientos = async () => {
  const data = await leerRespuesta(await apiClient('/admin/mantenimiento'))
  return data.empresas
}

export const anunciarMantenimientoATodas = async (avisoMinutos) => (
  leerRespuesta(await enviarJson('/admin/mantenimiento', 'POST', { avisoMinutos }))
)

export const accionMantenimiento = async (empresaId, accion, datos = {}) => {
  const [metodo, sufijo] = RUTAS_MANTENIMIENTO[accion]
  const data = await leerRespuesta(await enviarJson(`/admin/mantenimiento/${empresaId}${sufijo}`, metodo, datos))
  return data.empresa
}
