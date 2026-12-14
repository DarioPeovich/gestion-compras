// Almacén PostgreSQL de la reserva de trabajo (tabla compras_reservas_documento de la base de la empresa).
//
// `transaccion(documentoId, fn)` abre una transacción, toma un advisory lock transaccional por documento (serializa adquisiciones aun
// cuando todavía no existe la fila) y entrega a `fn` las primitivas leer / guardar / borrar y el reloj DEL SERVIDOR DE BASE DE DATOS.
// Todas las instancias de Node que compartan la base respetan el mismo lock, de modo que la exclusión no depende de la memoria del proceso.

const aFila = (r) => (r == null ? null : {
  documentoId: r.documento_id,
  token: r.token,
  instanciaId: r.instancia_id,
  usuarioId: r.usuario_id,
  login: r.login,
  adquiridaEn: new Date(r.adquirida_en),
  renovadaEn: new Date(r.renovada_en),
  venceEn: new Date(r.vence_en),
  version: Number(r.version),
})

// Primitivas sobre un cliente de transacción ya abierto (el advisory lock ya fue tomado por quien lo entrega).
const primitivas = (tx, documentoId) => ({
  // Cliente de la transacción que posee el advisory lock: para las escrituras protegidas por la reserva (`conReservaVigente` lo entrega como `tx`).
  cliente: tx,
  ahora: async () => new Date((await tx.$queryRaw`SELECT clock_timestamp() AS ahora`)[0].ahora),
  leer: async () => aFila((await tx.$queryRaw`SELECT * FROM compras_reservas_documento WHERE documento_id = ${documentoId}::uuid`)[0]),
  guardar: async (f) => {
    await tx.$executeRaw`
      INSERT INTO compras_reservas_documento (
        documento_id, token, instancia_id, usuario_id, login, adquirida_en, renovada_en, vence_en, version
      ) VALUES (
        ${f.documentoId}::uuid, ${f.token}, ${f.instanciaId}, ${f.usuarioId}::uuid, ${f.login}, ${f.adquiridaEn}::timestamptz, ${f.renovadaEn}::timestamptz, ${f.venceEn}::timestamptz, ${f.version}
      )
      ON CONFLICT (documento_id) DO UPDATE SET
        token = EXCLUDED.token, instancia_id = EXCLUDED.instancia_id, usuario_id = EXCLUDED.usuario_id, login = EXCLUDED.login,
        adquirida_en = EXCLUDED.adquirida_en, renovada_en = EXCLUDED.renovada_en, vence_en = EXCLUDED.vence_en, version = EXCLUDED.version`
  },
  borrar: async () => { await tx.$executeRaw`DELETE FROM compras_reservas_documento WHERE documento_id = ${documentoId}::uuid` },
})
const tomarLock = (tx, documentoId) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`reserva-documento:${documentoId}`}, 0))`

// Cola en memoria por empresa (su cliente Prisma) y documento: las operaciones de un mismo documento esperan su turno ANTES de abrir la transacción, sin
// retener una conexión del pool mientras otra tiene el advisory lock (que se conserva: es el que protege entre procesos). Un fallo no detiene la cola.
// No es reentrante: dentro de una operación no se puede pedir otra del mismo documento (tampoco lo permitía el advisory lock).
const colasPorCliente = new WeakMap()
const enColaDelDocumento = (db, documentoId, operacion) => {
  let colas = colasPorCliente.get(db)
  if (!colas) colasPorCliente.set(db, colas = new Map())
  const actual = (colas.get(documentoId) ?? Promise.resolve()).catch(() => {}).then(operacion)
  colas.set(documentoId, actual)
  return actual.finally(() => { if (colas.get(documentoId) === actual) colas.delete(documentoId) })
}

export const crearAlmacenReservasPg = (db) => ({
  transaccion: (documentoId, operacion) => enColaDelDocumento(db, documentoId, () => db.$transaction(async (tx) => {
    await tomarLock(tx, documentoId)
    return operacion(primitivas(tx, documentoId))
  }, { maxWait: 5000, timeout: 15000 })),
})

// Para una transacción AJENA (la principal de registración): toma el MISMO advisory lock por documento dentro de esa transacción. El lock se
// retiene hasta su COMMIT o ROLLBACK, así nadie puede adquirir ni reemplazar la reserva mientras la operación no termine, y borrar la fila
// (liberar) forma parte de la misma transacción: si la registración se revierte, la reserva se conserva.
export const tomarReservaEnTransaccionPg = async (tx, documentoId) => {
  await tomarLock(tx, documentoId)
  return primitivas(tx, documentoId)
}
