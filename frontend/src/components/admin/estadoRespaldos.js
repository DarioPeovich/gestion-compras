import { fechaHora24 } from './formatoFecha.js'

// Reglas de presentación de los respaldos (documento 10, sección 21.7, 6D.1). Las reglas de fondo (empresa activa, instantánea, PDF) viven en el servidor: acá sólo se decide qué ofrecer y cómo mostrar lo que informa.

export const formatearTamano = (bytes) => {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  const unidades = ['KB', 'MB', 'GB']
  let valor = bytes / 1024
  let i = 0
  while (valor >= 1024 && i < unidades.length - 1) { valor /= 1024; i += 1 }
  return `${valor >= 100 ? Math.round(valor) : valor.toFixed(1).replace('.', ',')} ${unidades[i]}`
}

export const formatearFecha = fechaHora24

export const FILTRO_TODOS = 'todos'
export const FILTRO_GLOBAL = 'global'

// Qué respaldos se ofrecen en el filtro: «Todos», «ses_global» y cada empresa que tiene alguno.
export const opcionesFiltro = (respaldos) => {
  const empresas = [...new Set(respaldos.filter((r) => r.tipo === 'empresa' && r.empresa).map((r) => r.empresa))].sort((a, b) => a.localeCompare(b, 'es'))
  return [{ valor: FILTRO_TODOS, texto: 'Todos los respaldos' }, { valor: FILTRO_GLOBAL, texto: 'ses_global' }, ...empresas.map((e) => ({ valor: `empresa:${e}`, texto: e }))]
}

export const filtrarRespaldos = (respaldos, filtro) => {
  if (filtro === FILTRO_GLOBAL) return respaldos.filter((r) => r.tipo === 'global')
  if (filtro.startsWith('empresa:')) return respaldos.filter((r) => r.tipo === 'empresa' && r.empresa === filtro.slice('empresa:'.length))
  return respaldos
}

// La base que figura en la lista: sin manifiesto (respaldos anteriores) no se conoce.
export const describirRespaldo = (respaldo) => ({
  ...respaldo,
  origen: respaldo.tipo === 'global' ? 'ses_global' : (respaldo.empresa ?? 'Sin manifiesto'),
  baseTexto: respaldo.base ?? '—',
})

// Las empresas activas del catálogo existente, por razón social: cada una se respalda en caliente, sin mantenimiento (el servidor exige que esté activa).
export const empresasRespaldables = (empresas) => (empresas ?? []).filter((e) => e.activa).sort((a, b) => a.razonSocial.localeCompare(b.razonSocial, 'es'))

export const presentarRespaldo = (operacion) => {
  switch (operacion?.estado) {
    case 'EN_CURSO': return { tono: 'curso', titulo: 'Respaldo en curso' }
    case 'COMPLETADA': return { tono: 'exito', titulo: 'Respaldo completado' }
    case 'FALLIDA': return { tono: 'recuperada', titulo: 'No se realizó el respaldo: no se generó ningún archivo' }
    default: return { tono: 'intervencion', titulo: 'El respaldo requiere intervención' }
  }
}
