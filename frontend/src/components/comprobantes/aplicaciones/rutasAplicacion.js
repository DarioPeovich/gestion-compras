// Destinos de los enlaces del historial de aplicaciones. Sin identificador registrado no hay ruta.
export const rutaDocumento = (documento) => {
  if (!documento?.id) return null
  return documento.origen === 'pago' ? `/comprobantes/pagos/${documento.id}` : `/comprobantes/${documento.id}`
}

export const rutaActo = (acto) => {
  if (!acto) return null
  return acto.tipo === 'orden' ? `/comprobantes/pagos/${acto.id}` : `/comprobantes/actos/${acto.id}`
}
