const normalizarTexto = (valor) => String(valor ?? '')
  .normalize('NFKD')
  .replace(/\p{M}/gu, '')
  .trim()
  .replace(/\s+/g, ' ')
  .toUpperCase()

export const normalizarCodigoProveedor = normalizarTexto
export const normalizarDescripcionProveedor = normalizarTexto
