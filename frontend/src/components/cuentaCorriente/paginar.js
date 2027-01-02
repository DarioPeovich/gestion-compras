export const FILAS_POR_PAGINA = 25

export const paginar = (filas, pagina) => {
  const paginas = Math.max(1, Math.ceil(filas.length / FILAS_POR_PAGINA))
  const actual = Math.min(Math.max(1, pagina), paginas)
  return { paginas, actual, visibles: filas.slice((actual - 1) * FILAS_POR_PAGINA, actual * FILAS_POR_PAGINA) }
}
