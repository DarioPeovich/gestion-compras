import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'

import { crearDocumentosComprasService } from '../src/services/documentosComprasService.js'
import { ReservaDocumentoError, crearReservaTrabajoDocumentoService } from '../src/services/reservaTrabajoDocumentoService.js'
import { crearAlmacenReservasMemoria, crearTxMemoria } from './helpers/almacenesReservaMemoria.mjs'

// Revalidación de la reserva justo antes de publicar en operaciones largas (extracción OCR y eliminación). Sin base, disco ni IA reales.
const DOC = '494518be-e219-4cf8-b7bd-a7c4c2ae442c'
const MIN = 60_000

const armar = ({ alExtraer, alMoverPdf } = {}) => {
  const almacen = crearAlmacenReservasMemoria()
  const reservas = crearReservaTrabajoDocumentoService({ obtenerAlmacen: () => almacen, tomarEnTransaccion: almacen.tomarEnTransaccion })
  const identidad = { db: {}, empresaId: 'empresa_a', documentoId: DOC }
  const tomar = (login, instanciaId) => reservas.adquirir({ ...identidad, usuarioId: `usuario-${login}`, login, instanciaId })
  const escrituras = []
  const storage = {
    openReadStream: async () => Readable.from([Buffer.from('%PDF-')]),
    moveToTrash: async () => { await alMoverPdf?.(); escrituras.push('pdf-a-papelera'); return 'papelera/1' },
    restoreFromTrash: async () => { escrituras.push('pdf-restaurado') },
    deleteTrash: async () => { escrituras.push('pdf-purgado') },
  }
  const documento = { id: DOC, estado: 'PENDIENTE', pdf_storage_key: 'clave', datos_json: null }
  const db = {
    compras_documentos: {
      findUnique: async () => documento,
      updateMany: async () => { escrituras.push('datos-ocr'); return { count: 1 } },
    },
    $transaction: async (operacion) => {
      const memoria = crearTxMemoria()
      const tx = {
        ...memoria,
        compras_documentos: { findUnique: async () => documento, deleteMany: async () => { escrituras.push('documento-borrado'); return { count: 1 } } },
      }
      let resultado
      try {
        resultado = await operacion(tx)
      } catch (error) {
        memoria.rollback()
        throw error
      }
      memoria.commit()
      return resultado
    },
  }
  const service = crearDocumentosComprasService({
    crearStorage: () => storage,
    extraerDocumentoCompras: async () => { await alExtraer?.(); return { datos: {}, proveedor: 'SIMULADO', modelo: 'simulado' } },
    validarDatosExtraidos: () => ({ proveedorExtraido: {} }),
    reservas,
    logger: { error: () => {} },
  })
  return { service, db, reservas, almacen, tomar, escrituras, identidad }
}
const rechazo = (codigo) => (error) => error instanceof ReservaDocumentoError && error.code === codigo
const comoReserva = (r) => ({ token: r.token, instanciaId: r.instanciaId })

test('extracción OCR: con la reserva vigente publica; si otro la tomó mientras se extraía, no escribe nada', async () => {
  const vigente = armar()
  const propia = await vigente.tomar('ana', 'pestana_ana_00001')
  await vigente.service.extraerPendiente({ db: vigente.db, empresaId: 'empresa_a', usuarioId: 'u', id: DOC, reserva: comoReserva(propia) })
  assert.deepEqual(vigente.escrituras, ['datos-ocr'])

  let t
  t = armar({ alExtraer: async () => { t.almacen.reloj.avanzar(31 * MIN); await t.tomar('beto', 'pestana_beto_0001') } })
  const vencida = await t.tomar('ana', 'pestana_ana_00001')
  await assert.rejects(t.service.extraerPendiente({ db: t.db, empresaId: 'empresa_a', usuarioId: 'u', id: DOC, reserva: comoReserva(vencida) }), rechazo('RESERVA_INVALIDA'))
  assert.deepEqual(t.escrituras, [])
})

test('extracción sin token (exigencia apagada): se comporta como hasta ahora', async () => {
  const t = armar()
  await t.service.extraerPendiente({ db: t.db, empresaId: 'empresa_a', usuarioId: 'u', id: DOC })
  assert.deepEqual(t.escrituras, ['datos-ocr'])
})

test('eliminación: si la reserva se perdió antes del borrado, no borra y restaura el PDF', async () => {
  let t
  t = armar({ alMoverPdf: async () => { t.almacen.reloj.avanzar(31 * MIN); await t.tomar('beto', 'pestana_beto_0001') } })
  const vencida = await t.tomar('ana', 'pestana_ana_00001')
  await assert.rejects(t.service.eliminarPendiente({ db: t.db, empresaId: 'empresa_a', id: DOC, reserva: comoReserva(vencida) }), (error) => error instanceof ReservaDocumentoError)
  assert.deepEqual(t.escrituras, ['pdf-a-papelera', 'pdf-restaurado'])
  assert.equal(t.almacen.filas.get(DOC).login, 'beto', 'la reserva del nuevo operador no se toca')
})

test('eliminación con la reserva vigente: borra el documento y su reserva en el mismo cierre', async () => {
  const t = armar()
  const propia = await t.tomar('ana', 'pestana_ana_00001')
  await t.service.eliminarPendiente({ db: t.db, empresaId: 'empresa_a', id: DOC, reserva: comoReserva(propia) })
  assert.deepEqual(t.escrituras, ['pdf-a-papelera', 'documento-borrado', 'pdf-purgado'])
  assert.equal(t.almacen.filas.has(DOC), false)
})
