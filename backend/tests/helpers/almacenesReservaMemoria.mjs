// Almacenes EN MEMORIA con el mismo contrato que los de PostgreSQL (almacenReservasDocumentoPg), para probar la lógica
// de reserva sin base de datos. El mutex por documento modela el advisory lock transaccional; el reloj es controlable y único
// (modela el reloj del servidor de base de datos que comparten todas las instancias de Node).

import { crearDocumentosPendientesMemoria } from './documentosPendientesMemoria.mjs'

export const crearRelojServidor = (inicioMs = Date.parse('2026-11-25T12:00:00.000Z')) => {
  const reloj = { ms: inicioMs }
  reloj.avanzar = (ms) => { reloj.ms += ms }
  reloj.ahora = () => new Date(reloj.ms)
  return reloj
}

export const crearAlmacenReservasMemoria = ({ reloj = crearRelojServidor(), filas = new Map(), cliente = crearDocumentosPendientesMemoria().cliente } = {}) => {
  const colas = new Map()
  const almacen = {
    reloj,
    filas,
    transacciones: 0,
    // Falla controlada: la próxima transacción de este documento lanza antes de ejecutar (simula la base caída).
    fallarProxima: null,
    transaccion: (documentoId, operacion) => {
      const previa = colas.get(documentoId) ?? Promise.resolve()
      const actual = previa.catch(() => {}).then(async () => {
        almacen.transacciones += 1
        if (almacen.fallarProxima != null) {
          const error = almacen.fallarProxima
          almacen.fallarProxima = null
          throw error
        }
        // Copia de trabajo: si la operación lanza, no se aplica ninguna escritura (transacción que se revierte).
        let trabajo = filas.has(documentoId) ? structuredClone(filas.get(documentoId)) : null
        const resultado = await operacion({
          cliente,
          ahora: async () => reloj.ahora(),
          leer: async () => (trabajo == null ? null : structuredClone(trabajo)),
          guardar: async (fila) => { trabajo = structuredClone(fila) },
          borrar: async () => { trabajo = null },
        })
        if (trabajo == null) filas.delete(documentoId)
        else filas.set(documentoId, trabajo)
        return resultado
      })
      colas.set(documentoId, actual)
      return actual
    },
    // Para una transacción AJENA (la principal de registración): toma el mismo mutex por documento y lo retiene hasta que esa transacción termine
    // (tx.alTerminar). Las escrituras se aplican al COMMIT y se descartan al ROLLBACK, como en PostgreSQL.
    tomarEnTransaccion: async (tx, documentoId) => {
      const previa = colas.get(documentoId) ?? Promise.resolve()
      let soltar
      const mia = new Promise((resolver) => { soltar = resolver })
      colas.set(documentoId, previa.catch(() => {}).then(() => mia))
      await previa.catch(() => {})
      let trabajo = filas.has(documentoId) ? structuredClone(filas.get(documentoId)) : null
      tx.alTerminar((confirmar) => {
        if (confirmar) { if (trabajo == null) filas.delete(documentoId); else filas.set(documentoId, trabajo) }
        soltar()
      })
      return {
        ahora: async () => reloj.ahora(),
        leer: async () => (trabajo == null ? null : structuredClone(trabajo)),
        guardar: async (fila) => { trabajo = structuredClone(fila) },
        borrar: async () => { trabajo = null },
      }
    },
  }
  return almacen
}

// Transacción ajena simulada: el almacén le registra cómo avisarle el final (commit o rollback).
export const crearTxMemoria = () => {
  let terminar = null
  return { alTerminar: (accion) => { terminar = accion }, commit: () => terminar(true), rollback: () => terminar(false) }
}
