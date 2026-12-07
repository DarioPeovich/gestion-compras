// Una nueva confirmación económica operativa deja sin efecto la confirmación documental anterior, que correspondía a otras decisiones.
// Corre dentro de la transacción AJENA que persiste la confirmación económica: se aplican las dos cosas o ninguna. La confirmación documental
// posterior vuelve a grabar «resultadoRevision»; sin ella la bandeja lleva a Revisión y el registro rechaza el documento.
//
// «updated_at» cambia siempre, haya o no confirmación anterior: es la versión que exige la confirmación documental, así que una que quedó en vuelo
// con la versión previa se rechaza. La primera escritura toma además el bloqueo de la fila, de modo que la lectura siguiente es la definitiva.
export const invalidarConfirmacionDocumental = async ({ tx, documentoId, usuarioId, fecha }) => {
  const pendiente = await tx.compras_documentos.updateMany({
    where: { id: documentoId, estado: 'PENDIENTE' },
    data: { updated_at: fecha },
  })
  if (pendiente.count !== 1) return

  const { datos_json: datosPrevios } = await tx.compras_documentos.findUnique({
    where: { id: documentoId },
    select: { datos_json: true },
  })
  if (datosPrevios == null || !Object.hasOwn(datosPrevios, 'resultadoRevision')) return

  const datos = { ...datosPrevios }
  delete datos.resultadoRevision
  await tx.compras_documentos.updateMany({
    where: { id: documentoId, estado: 'PENDIENTE' },
    data: {
      datos_json: datos,
      json_updated_at: fecha,
      ...(typeof usuarioId === 'string' ? { json_updated_by_usuario_id: usuarioId } : {}),
    },
  })
}
