// Laboratorio 2 — identidad del proveedor durante la hidratación (lógica pura, sin I/O).
//
// La identidad SES del proveedor ya está establecida cuando se prepara y se ejecuta la interpretación: la ejecución guardada la conserva en `documento.proveedorId` y el documento
// puede tener su proveedor PERSISTIDO (compras_documentos.proveedor_id). La hidratación NO debe volver a identificarlo por el CUIT que extrajo el OCR (un CUIT mal leído lo
// descartaría, o peor, lo sustituiría por otro proveedor válido). Reglas:
//  1. La identidad SES establecida (la persistida del documento y la de la ejecución) tiene prioridad sobre el CUIT extraído.
//  2. Sólo cuenta la identidad PERSISTIDA del documento: la que el contexto infiere temporalmente por CUIT (laboratorioIaService, proveedorOrigen INFERIDO_POR_CUIT) no es una
//     identidad establecida y nunca entra en conflicto con la de la ejecución (el servicio sólo pasa acá el id si su procedencia es PERSISTIDO).
//  3. Si el documento y la ejecución informan cada uno un proveedor y son distintos, es una incompatibilidad real: se informa y no se hidrata con ninguno de los dos.
//  4. Sólo cuando no hay ninguna identidad SES establecida rige el CUIT (fallback).
//  La existencia y vigencia del proveedor elegido las valida el servicio contra la base de la empresa.

export const ESTADO_IDENTIDAD_CONFIRMADA = 'CONFIRMADA'
export const ESTADO_IDENTIDAD_INCOMPATIBLE = 'INCOMPATIBLE'
export const ESTADO_IDENTIDAD_SIN_IDENTIDAD = 'SIN_IDENTIDAD'

const idValido = (valor) => (Number.isSafeInteger(Number(valor)) && Number(valor) > 0 && valor !== true ? Number(valor) : null)

// documentoProveedorId: proveedor SES PERSISTIDO hoy en el documento (null si no tiene o sólo hay una inferencia por CUIT); ejecucionProveedorId: el que tenía el documento cuando se hizo la ejecución (null en ejecuciones antiguas
// que no lo guardaron). Devuelve { estado, proveedorId, origen } o, si es incompatible, { estado, documentoProveedorId, ejecucionProveedorId }.
export const resolverIdentidadProveedorLaboratorio2 = ({ documentoProveedorId = null, ejecucionProveedorId = null } = {}) => {
  const documento = idValido(documentoProveedorId)
  const ejecucion = idValido(ejecucionProveedorId)
  if (documento != null && ejecucion != null) {
    return documento === ejecucion
      ? { estado: ESTADO_IDENTIDAD_CONFIRMADA, proveedorId: documento, origen: 'DOCUMENTO_Y_EJECUCION' }
      : { estado: ESTADO_IDENTIDAD_INCOMPATIBLE, documentoProveedorId: documento, ejecucionProveedorId: ejecucion }
  }
  if (ejecucion != null) return { estado: ESTADO_IDENTIDAD_CONFIRMADA, proveedorId: ejecucion, origen: 'EJECUCION' }
  if (documento != null) return { estado: ESTADO_IDENTIDAD_CONFIRMADA, proveedorId: documento, origen: 'DOCUMENTO' }
  return { estado: ESTADO_IDENTIDAD_SIN_IDENTIDAD }
}
