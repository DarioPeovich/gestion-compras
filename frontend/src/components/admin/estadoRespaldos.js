import { fechaHora24 } from './formatoFecha.js'

// Reglas de presentación de los respaldos (documento 10, sección 21.7, 6D.1) y de la restauración de una empresa (sección 21.8, 6D.2). Las reglas de fondo
// (empresa activa, instantánea, PDF; identidad e integridad del respaldo, compatibilidad con la instancia, mantenimiento confirmado) viven en el servidor:
// acá sólo se decide qué ofrecer y cómo mostrar lo que informa.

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

// La empresa activa del catálogo a la que pertenece un respaldo empresarial identificable: misma base (y mismo CUIT, si ambos lo informan). Sin ella no se
// ofrece restaurar (el servidor vuelve a comprobar la identidad). `empresas`: las del catálogo, con `postgresDatabase`.
export const empresaDelRespaldo = (respaldo, empresas) => {
  if (respaldo?.tipo !== 'empresa' || !respaldo.conManifiesto || !respaldo.base) return null
  return (empresas ?? []).find((e) => e.activa && e.postgresDatabase === respaldo.base && (!respaldo.cuit || !e.cuit || e.cuit === respaldo.cuit)) ?? null
}

// Por qué un respaldo no se puede restaurar desde la pantalla; '' si se puede.
export const motivoSinRestauracion = (respaldo, empresas) => {
  if (respaldo?.tipo === 'global') return 'ses_global se restaura con el procedimiento manual.'
  if (!respaldo?.conManifiesto || respaldo.tipo !== 'empresa') return 'Sin manifiesto: no se puede identificar.'
  return empresaDelRespaldo(respaldo, empresas) ? '' : 'Su empresa no está activa en el catálogo.'
}

// Qué paso del procedimiento corresponde según el mantenimiento de la empresa, y si ya se puede restaurar. `restaurada`: la última operación fue la restauración
// completada de esta empresa y sigue confirmada: lo que falta es habilitarla.
export const guiaRestauracion = (estado, { enCurso = false, restaurada = false } = {}) => {
  switch (estado) {
    case 'NINGUNO': return { paso: 1, puede: false, texto: 'Anunciá el mantenimiento: sus usuarios reciben el aviso y, al vencer el plazo, se bloquea su ingreso.' }
    case 'AVISO': return { paso: 1, puede: false, texto: 'El aviso está en curso. Cuando venza podrás confirmar el mantenimiento.' }
    case 'BLOQUEADO': return { paso: 2, puede: false, texto: 'La empresa está bloqueada. Confirmá el mantenimiento cuando no queden operaciones en curso.' }
    case 'LISTO': return restaurada
      ? { paso: 4, puede: !enCurso, texto: 'La restauración terminó y la empresa sigue bloqueada. Revisala y habilitala para que vuelva a operar.' }
      : { paso: 3, puede: !enCurso, texto: 'La empresa está lista para el mantenimiento: ya podés restaurar. Después habilitala expresamente para que vuelva a operar.' }
    default: return { paso: 0, puede: false, texto: 'La instancia de la empresa no responde: no se puede operar hasta que vuelva.' }
  }
}

// El estado ACTUAL de la empresa de la última restauración, para distinguirlo del resultado histórico de la operación (que dice «la empresa sigue en
// mantenimiento» aunque después se la haya habilitado). `fila`: su estado de mantenimiento ({ estado }); '' si no corresponde o no se pudo consultar.
export const estadoActualRestauracion = (operacion, fila) => {
  if (operacion?.tipo !== 'restauracion' || operacion.estado === 'EN_CURSO' || !fila) return ''
  const nombre = operacion.empresa?.razonSocial ?? 'La empresa'
  switch (fila.estado) {
    case 'NINGUNO': return `Estado actual: ${nombre} está habilitada y operativa.`
    case 'LISTO': return `Estado actual: ${nombre} sigue en mantenimiento, detenida. Habilitala desde el panel de restauración para que vuelva a operar.`
    case 'BLOQUEADO': return `Estado actual: ${nombre} está bloqueada y todavía no confirmada para mantenimiento.`
    case 'AVISO': return `Estado actual: ${nombre} tiene un aviso de mantenimiento en curso y sigue operando.`
    default: return ''
  }
}

export const presentarRestauracion = (operacion) => {
  switch (operacion?.estado) {
    case 'EN_CURSO': return { tono: 'curso', titulo: 'Restauración en curso' }
    case 'COMPLETADA': return { tono: 'exito', titulo: 'Restauración completada' }
    case 'FALLIDA': return { tono: 'recuperada', titulo: 'No se realizó la restauración: no se modificó nada' }
    default: return { tono: 'intervencion', titulo: 'La restauración requiere intervención' }
  }
}

// La última operación de esta pantalla puede ser un respaldo o una restauración.
export const presentarOperacion = (operacion) => (operacion?.tipo === 'restauracion' ? presentarRestauracion(operacion) : presentarRespaldo(operacion))

export const asuntoOperacion = (operacion) => {
  if (operacion?.tipo === 'restauracion') return `Restauración de ${operacion.empresa?.razonSocial ?? 'una empresa'}`
  return operacion?.global ? 'Respaldo de ses_global' : `Respaldo de ${operacion?.empresa?.razonSocial ?? 'una empresa'}`
}
