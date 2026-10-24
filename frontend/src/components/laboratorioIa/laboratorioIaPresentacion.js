// Presentación del Laboratorio IA: lo que falta se muestra como «Desconocido», nunca se completa.

export const DESCONOCIDO = 'Desconocido'

export const valorOVacio = (valor) => (valor === null || valor === undefined || valor === '' ? DESCONOCIDO : String(valor))
export const siNo = (valor) => (valor === true ? 'Sí' : valor === false ? 'No' : DESCONOCIDO)

export const etiquetaProveedor = (proveedor) => proveedor?.razonSocial ?? proveedor?.razonSocialImpresa ?? DESCONOCIDO

export const etiquetaComprobante = (comprobante) => {
  const tipo = [comprobante?.categoria, comprobante?.letra].filter(Boolean).join(' ')
  const numero = comprobante?.puntoVenta != null && comprobante?.numero != null
    ? `${String(comprobante.puntoVenta).padStart(4, '0')}-${String(comprobante.numero).padStart(8, '0')}`
    : null
  return [tipo, numero].filter(Boolean).join(' ') || DESCONOCIDO
}
