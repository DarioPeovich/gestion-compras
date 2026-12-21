// Lectura de la actualización de SES Central para la pantalla (documento 10, sección 21.9, 6D.3). Sólo presenta y habilita botones: todas las condiciones las
// vuelve a comprobar el ejecutor en el servidor. El resultado sale de la operación que guarda el ejecutor, nunca de si se perdió la conexión.
export const PROTOCOLO_MINIMO_EJECUTOR = 5

export const presentarActualizacionCentral = (operacion) => {
  switch (operacion?.estado) {
    case 'EN_CURSO': return { tono: 'curso', titulo: 'Actualización de SES Central en curso' }
    case 'COMPLETADA': return { tono: 'exito', titulo: 'SES Central actualizada' }
    case 'FALLIDA':
      // Con ese paso, el ejecutor sólo informa FALLIDA si confirmó la recuperación; si no, «requiere intervención».
      return operacion.pasos?.some((paso) => paso.texto === 'Recuperando la versión anterior')
        ? { tono: 'recuperada', titulo: 'No se actualizó: se recuperó la versión anterior' }
        : { tono: 'recuperada', titulo: 'No se actualizó: no se modificó SES Central' }
    default: return { tono: 'intervencion', titulo: 'La actualización de SES Central requiere intervención' }
  }
}

// Por qué no se puede iniciar ahora (cadena vacía si se puede). `infra`: la consulta de infraestructura.
export const impedimentoCentral = (infra, operacion) => {
  if (!infra) return 'Consultando el estado de SES Central…'
  if (!infra.ejecutor?.configurado || !infra.ejecutor.disponible) return 'El ejecutor del servidor no está disponible: no se puede actualizar SES Central.'
  if (!(infra.ejecutor.protocolo >= PROTOCOLO_MINIMO_EJECUTOR)) return 'El ejecutor instalado en el servidor es anterior a esta función: hay que reinstalarlo antes (ver la guía de instalación, sección 22).'
  if (operacion?.estado === 'EN_CURSO') return 'Hay una actualización de SES Central en curso.'
  const piloto = infra.instancias?.find((i) => i.rol === 'PILOTO')
  if (piloto?.distribucionEnCurso) return 'Hay una evaluación o distribución de versión en curso: finalizarla antes de actualizar SES Central.'
  if (piloto?.empresasActivas > 0) return `La instancia ${piloto.id} (PILOTO) tiene empresas activas: finalizar la distribución antes de actualizar SES Central.`
  return ''
}

// Las versiones publicadas que se pueden elegir: no la que ya ejecuta Central.
export const candidatasCentral = (versiones, versionEnEjecucion) => (versiones ?? []).filter((v) => v.version !== versionEnEjecucion)

// «Esperando reconexión»: durante el reinicio la consulta no responde y eso es esperado. Nunca se reenvía el pedido.
export const avisoReconexion = (operacion, sinConexion) => (operacion?.estado === 'EN_CURSO' && sinConexion
  ? 'SES Central se está reiniciando y esta pantalla no recibe respuesta: es lo esperado. Se reconecta sola y muestra el resultado; no hace falta repetir el pedido.'
  : '')
