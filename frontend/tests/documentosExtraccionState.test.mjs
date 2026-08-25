import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ESTADO_EXTRACCION,
  puedeRegistrarDocumento,
  reservarExtraccion,
  resolverEstadoExtraccion,
} from '../src/components/documentos/documentosExtraccionState.js'

const PENDIENTE = { id: 'documento-1', estado: 'PENDIENTE', tieneJson: false }

test('un documento sin JSON queda disponible para procesamiento manual tras cargar la bandeja', () => {
  assert.equal(resolverEstadoExtraccion(PENDIENTE), ESTADO_EXTRACCION.SIN_EXTRAER)
  assert.equal(puedeRegistrarDocumento(PENDIENTE), false)
})

test('el estado local de extracción y error prevalece sobre el estado persistente', () => {
  assert.equal(
    resolverEstadoExtraccion(PENDIENTE, ESTADO_EXTRACCION.EXTRAYENDO),
    ESTADO_EXTRACCION.EXTRAYENDO,
  )
  assert.equal(
    resolverEstadoExtraccion(PENDIENTE, ESTADO_EXTRACCION.ERROR),
    ESTADO_EXTRACCION.ERROR,
  )
})

test('sólo un documento pendiente con JSON queda listo para registrar', () => {
  const extraido = { ...PENDIENTE, tieneJson: true }
  assert.equal(resolverEstadoExtraccion(extraido), ESTADO_EXTRACCION.LISTO)
  assert.equal(puedeRegistrarDocumento(extraido), true)
  assert.equal(puedeRegistrarDocumento({ ...extraido, estado: 'PROCESADO' }), false)
  assert.equal(
    puedeRegistrarDocumento(extraido, ESTADO_EXTRACCION.EXTRAYENDO),
    false,
  )
})

test('la reserva por documento impide dos extracciones simultáneas del mismo id', () => {
  const enCurso = new Set()
  assert.equal(reservarExtraccion(enCurso, PENDIENTE.id), true)
  assert.equal(reservarExtraccion(enCurso, PENDIENTE.id), false)
  assert.deepEqual([...enCurso], [PENDIENTE.id])
})
