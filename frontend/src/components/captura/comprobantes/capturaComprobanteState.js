export const MAX_PAGINAS_CAPTURA = 10

export const ESTADO_ENVIO_CAPTURA = Object.freeze({
  CAPTURANDO: 'CAPTURANDO',
  ENVIANDO: 'ENVIANDO',
  EXITO: 'EXITO',
  ERROR: 'ERROR',
})

let secuenciaIdLocal = 0

// Identificador efímero para páginas locales; no es apto para persistencia ni seguridad.
export const generarIdLocalCaptura = ({
  cryptoImpl = globalThis.crypto,
  ahora = Date.now,
  aleatorio = Math.random,
} = {}) => {
  if (typeof cryptoImpl?.randomUUID === 'function') return cryptoImpl.randomUUID()

  secuenciaIdLocal += 1
  return [
    'captura',
    ahora().toString(36),
    secuenciaIdLocal.toString(36),
    aleatorio().toString(36).slice(2, 10),
  ].join('-')
}

export const crearPreviewCaptura = (file, crearObjectUrl = URL.createObjectURL) => crearObjectUrl(file)

export const liberarPreviewCaptura = (previewUrl, revocarObjectUrl = URL.revokeObjectURL) => {
  revocarObjectUrl(previewUrl)
}

export const liberarPreviewsCaptura = (paginas, revocarObjectUrl = URL.revokeObjectURL) => {
  paginas.forEach((pagina) => liberarPreviewCaptura(pagina.previewUrl, revocarObjectUrl))
}

export const reiniciarPaginasCaptura = (paginas, revocarObjectUrl = URL.revokeObjectURL) => {
  liberarPreviewsCaptura(paginas, revocarObjectUrl)
  return []
}

export const reservarEnvioCaptura = (control) => {
  if (control.current) return false
  control.current = true
  return true
}

export const liberarEnvioCaptura = (control) => {
  control.current = false
}

export const ejecutarEnvioCaptura = async ({ paginas, enviar, onEstado }) => {
  onEstado(ESTADO_ENVIO_CAPTURA.ENVIANDO)

  try {
    const documento = await enviar(paginas)
    onEstado(ESTADO_ENVIO_CAPTURA.EXITO)
    return documento
  } catch (error) {
    onEstado(ESTADO_ENVIO_CAPTURA.ERROR)
    throw error
  }
}

export const validarArchivoCaptura = (file) => (
  file.type && !file.type.startsWith('image/')
    ? 'El archivo seleccionado no es una imagen.'
    : null
)

export const crearPaginaCaptura = ({ file, previewUrl, idLocal = generarIdLocalCaptura() }) => ({
  idLocal,
  file,
  previewUrl,
  rotationQuarterTurns: 0,
  dimensiones: null,
})

export const agregarPaginaCaptura = (paginas, pagina) => {
  if (paginas.length >= MAX_PAGINAS_CAPTURA) return paginas
  return [...paginas, pagina]
}

export const reemplazarPaginaCaptura = (paginas, idLocal, { file, previewUrl }) => paginas.map(
  (pagina) => pagina.idLocal === idLocal
    ? {
        ...pagina,
        file,
        previewUrl,
        rotationQuarterTurns: 0,
        dimensiones: null,
      }
    : pagina,
)

export const eliminarPaginaCaptura = (paginas, idLocal) => paginas.filter(
  (pagina) => pagina.idLocal !== idLocal,
)

export const moverPaginaCaptura = (paginas, indice, desplazamiento) => {
  const destino = indice + desplazamiento
  if (indice < 0 || indice >= paginas.length || destino < 0 || destino >= paginas.length) {
    return paginas
  }

  const resultado = [...paginas]
  const paginaDestino = resultado[destino]
  resultado[destino] = resultado[indice]
  resultado[indice] = paginaDestino
  return resultado
}

export const girarPaginaCaptura = (paginas, idLocal) => paginas.map(
  (pagina) => pagina.idLocal === idLocal
    ? { ...pagina, rotationQuarterTurns: (pagina.rotationQuarterTurns + 1) % 4 }
    : pagina,
)

export const registrarDimensionesCaptura = (paginas, idLocal, ancho, alto) => paginas.map(
  (pagina) => pagina.idLocal === idLocal && pagina.dimensiones === null
    ? { ...pagina, dimensiones: { ancho, alto } }
    : pagina,
)

export const registrarDimensionesNoDisponibles = (paginas, idLocal) => paginas.map(
  (pagina) => pagina.idLocal === idLocal && pagina.dimensiones === null
    ? { ...pagina, dimensiones: false }
    : pagina,
)
