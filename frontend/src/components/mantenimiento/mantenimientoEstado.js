// Reglas puras del aviso de mantenimiento (documento 10, sección 19). El servidor es el que bloquea: acá sólo se informa y se decide recargar.
export const SIN_MANTENIMIENTO = Object.freeze({ estado: 'NINGUNO', segundosRestantes: null })

export const hayMantenimiento = (estado) => estado === 'AVISO' || estado === 'BLOQUEADO' || estado === 'LISTO'
export const estaBloqueado = (estado) => estado === 'BLOQUEADO' || estado === 'LISTO'

export const crearMemoria = () => ({ version: null, vioListo: false, vioMantenimiento: false })

// Devuelve true si la pestaña debe recargarse para no seguir trabajando con un frontend o un contexto anteriores: cambió la versión, se habilitó
// después de un mantenimiento confirmado, o la pestaña se abrió durante el bloqueo (sin parámetros de la empresa) y éste terminó.
export const debeRecargar = (memoria, datos, { sinParametros = false } = {}) => {
  if (memoria.version != null && datos.version != null && datos.version !== memoria.version) return true
  memoria.version = datos.version ?? memoria.version
  if (hayMantenimiento(datos.estado)) {
    memoria.vioMantenimiento = true
    if (datos.estado === 'LISTO') memoria.vioListo = true
    return false
  }
  return memoria.vioListo || (memoria.vioMantenimiento && sinParametros)
}

export const formatearCuenta = (segundos) => {
  const total = Math.max(0, Math.floor(segundos ?? 0))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
