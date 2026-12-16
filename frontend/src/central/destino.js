export const RAIZ_COMPRAS = '/compras/'

// A dónde va un usuario de empresa después de ingresar: la pantalla de Compras que había pedido, o su inicio. Sólo rutas propias de Compras.
export const destinoCompras = (busqueda, origen) => {
  const pedido = new URLSearchParams(busqueda).get('destino')
  if (!pedido) return RAIZ_COMPRAS
  try {
    const url = new URL(pedido, origen)
    if (url.origin === origen && url.pathname.startsWith(RAIZ_COMPRAS)) return `${url.pathname}${url.search}${url.hash}`
  } catch {
    // Un destino ilegible se ignora.
  }
  return RAIZ_COMPRAS
}
