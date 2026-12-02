// Qué documento se está TRABAJANDO en una ruta. Todas las pantallas de trabajo de un documento (circuito operativo, Review V2, Laboratorio IA y
// Laboratorio 2) comparten la misma reserva; moverse entre ellas no la libera. La bandeja y el resto de SES no son trabajo sobre un documento.
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const PANTALLAS = '(?:preparacion-factura|revision-factura|ingreso-factura|revisar|ingresar|laboratorio-ia|labo-2(?:/review|/ingreso)?)'
const RUTA_DE_TRABAJO = new RegExp(`^/documentos-compras/(${UUID})/${PANTALLAS}/?$`, 'i')

export const documentoDeTrabajo = (pathname) => RUTA_DE_TRABAJO.exec(String(pathname ?? ''))?.[1] ?? null

// Al cambiar de ruta: el documento que se abandona (si lo hay).
export const documentoAbandonado = (anterior, actual) => {
  const previo = documentoDeTrabajo(anterior)
  return previo != null && previo !== documentoDeTrabajo(actual) ? previo : null
}
