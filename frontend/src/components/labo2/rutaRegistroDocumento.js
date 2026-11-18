// Ruta a la que lleva el botón habitual de la bandeja de Documentos de Compras («Registrar en Compras» / «Completar ingreso»).
// Lógica pura. Con el circuito de Laboratorio 2 habilitado es el flujo habitual de ingreso de facturas OCR; sin él (o para una
// contingencia del Wizard V2, que no se redirige) rige el comportamiento anterior.
//  - Contingencia confirmada en Laboratorio 2 (motivo LABORATORIO_2): se reanuda en su Review, que recupera sus decisiones.
//  - Contingencia de otro origen (Wizard V2): `/ingresar`, sin cambios.
//  - Documento sin revisión confirmada: circuito de Laboratorio 2 (o el Wizard V2 si el circuito no está habilitado).
export const rutaRegistroDocumento = (documento, { laboratorio2Habilitado = false } = {}) => {
  const base = `/documentos-compras/${documento.id}`
  if (documento.listoParaCompletarEnIngreso === true) {
    return laboratorio2Habilitado && documento.revisadoEnLaboratorio2 === true ? `${base}/labo-2/review` : `${base}/ingresar`
  }
  return laboratorio2Habilitado ? `${base}/labo-2` : `${base}/revisar`
}
