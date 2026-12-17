// Cómo se destaca el resultado de una instalación (documento 10, sección 21.4). Sólo con lo que informa el servidor.
export const TONOS = {
  curso: 'border-blue-300 bg-blue-50 text-blue-900',
  exito: 'border-green-400 bg-green-50 text-green-900',
  recuperada: 'border-amber-400 bg-amber-50 text-amber-900',
  intervencion: 'border-red-500 bg-red-50 text-red-900',
}

export const presentarInstalacion = (operacion) => {
  switch (operacion?.estado) {
    case 'EN_CURSO': return { tono: 'curso', titulo: 'Instalación en curso' }
    case 'COMPLETADA': return { tono: 'exito', titulo: 'Instalación completada' }
    case 'FALLIDA':
      // Con ese paso, el ejecutor sólo informa FALLIDA si confirmó la recuperación; si no, «requiere intervención».
      return operacion.pasos?.some((paso) => paso.texto === 'Recuperando la versión anterior')
        ? { tono: 'recuperada', titulo: 'No se instaló: se recuperó la versión anterior' }
        : { tono: 'recuperada', titulo: 'No se instaló: no se modificó ninguna instancia' }
    default: return { tono: 'intervencion', titulo: 'La instalación requiere intervención' }
  }
}
