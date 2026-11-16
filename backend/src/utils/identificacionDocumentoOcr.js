// Identificación OCR de un documento de compras para el listado: sólo lo que el OCR leyó del comprobante (`datos_json`). No es el
// proveedor ni el tipo confirmados por el operador (eso se resuelve en la Revisión): se presenta como «leído por OCR».
// Función pura: no escribe, no consulta a la IA ni expone el CUIT. Devuelve null si el documento todavía no tiene `datos_json`.

const texto = (valor) => (typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null)
const entero = (valor) => (Number.isSafeInteger(valor) && valor >= 0 ? valor : null)

export const identificacionDocumentoOcr = (datos) => {
  if (datos == null || typeof datos !== 'object' || Array.isArray(datos)) return null
  return {
    categoria: texto(datos.tipoDocumento?.categoriaExtraida),
    letra: texto(datos.tipoDocumento?.letraExtraida),
    razonSocial: texto(datos.proveedorExtraido?.razonSocial),
    puntoVenta: entero(datos.encabezado?.puntoVenta),
    numero: entero(datos.encabezado?.numero),
  }
}
