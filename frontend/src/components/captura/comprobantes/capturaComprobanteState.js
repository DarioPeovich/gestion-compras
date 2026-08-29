export const MAX_PAGINAS_CAPTURA = 10

export const crearPreviewCaptura = (file, crearObjectUrl = URL.createObjectURL) => crearObjectUrl(file)

export const liberarPreviewCaptura = (previewUrl, revocarObjectUrl = URL.revokeObjectURL) => {
  revocarObjectUrl(previewUrl)
}

export const liberarPreviewsCaptura = (paginas, revocarObjectUrl = URL.revokeObjectURL) => {
  paginas.forEach((pagina) => liberarPreviewCaptura(pagina.previewUrl, revocarObjectUrl))
}

export const validarArchivoCaptura = (file) => (
  file.type && !file.type.startsWith('image/')
    ? 'El archivo seleccionado no es una imagen.'
    : null
)

export const crearPaginaCaptura = ({ file, previewUrl, idLocal = crypto.randomUUID() }) => ({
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
