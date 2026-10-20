import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  actualizarVerificacionDocumental,
  verificacionDocumentalConfirmada,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const leerPagina = () => readFile(new URL(
  '../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url,
), 'utf8')

const leerVerificacion = () => readFile(new URL(
  '../src/components/documentos/SESVerificacionDocumental.jsx', import.meta.url,
), 'utf8')

// ── 1. documento no confirmado → Verificación se muestra normalmente ──────────
test('1. documento no confirmado muestra SESVerificacionDocumental', async () => {
  assert.equal(verificacionDocumentalConfirmada({}), false)
  assert.equal(verificacionDocumentalConfirmada({ verificacionDocumental: null }), false)
  assert.equal(verificacionDocumentalConfirmada({ verificacionDocumental: { confirmada: false } }), false)

  const pagina = await leerPagina()
  assert.match(pagina, /!verificacionDocumentalConfirmada\(estado\.datosDraft\)/)
  assert.match(pagina, /<SESVerificacionDocumental/)
})

// ── 2. documento confirmado → entra al Wizard sin repetir Verificación ────────
test('2. documento confirmado entra al Wizard directamente', async () => {
  assert.equal(verificacionDocumentalConfirmada({ verificacionDocumental: { confirmada: true } }), true)

  const pagina = await leerPagina()
  assert.match(
    pagina,
    /verificacionDocumentalConfirmada\(estado\.datosDraft\) && !mostrandoVerificacionConfirmada && \(/
  )
  // El bloque del Wizard aparece DESPUÉS del bloque de Verificación y bajo la condición contraria
  const idxVerificacion = pagina.indexOf('!verificacionDocumentalConfirmada(estado.datosDraft)')
  const idxWizard = pagina.indexOf('Wizard: navegación y pasos, solo cuando la verificación documental está confirmada')
  assert.ok(idxVerificacion < idxWizard, 'el bloque Verificación debe preceder al Wizard')
})

// ── 3. estando confirmado existe la acción "Revisar datos del documento" ───────
test('3. la acción "Revisar datos del documento" existe dentro del bloque del Wizard', async () => {
  const pagina = await leerPagina()
  const idxWizardInicio = pagina.indexOf('Wizard: navegación y pasos, solo cuando la verificación documental está confirmada')
  const idxBoton = pagina.indexOf('Revisar datos del documento')
  assert.ok(idxBoton > idxWizardInicio, '"Revisar datos del documento" debe estar dentro del bloque del Wizard')
  assert.match(pagina, /Revisar datos del documento/)
})

test('3b. con un pie v2 vigente muestra la lectura OCR sin intentar modificar la evidencia', async () => {
  const pagina = await leerPagina()
  const verificacion = await leerVerificacion()
  assert.match(pagina, /if \(pieV2Vigente\) \{\s*setMostrandoVerificacionConfirmada\(true\)\s*return/)
  assert.match(pagina, /soloLectura=\{mostrandoVerificacionConfirmada && verificacionDocumentalConfirmada\(estado\.datosDraft\)\}/)
  assert.match(pagina, /onCerrar=\{\(\) => setMostrandoVerificacionConfirmada\(false\)\}/)
  assert.match(verificacion, /Esta vista no modifica la evidencia ni la interpretación vigente/)
  assert.match(verificacion, /Volver al recorrido/)
})

// ── 4 y 5. al ejecutarla se solicita persistir confirmada=false sin correcciones ──
test('4-5. el handler de reabrir invoca confirmarVerificacion(documentoId, false, null)', async () => {
  const pagina = await leerPagina()
  assert.match(pagina, /confirmarVerificacion\(documentoId, false, null\)/)
})

// ── 6. después del toggle vuelve a ser elegible SESVerificacionDocumental ─────
test('6. actualizarVerificacionDocumental(datos, false) deja confirmada=false', () => {
  const confirmado = { verificacionDocumental: { confirmada: true }, lineas: [] }
  const reabierto = actualizarVerificacionDocumental(confirmado, false)
  assert.equal(verificacionDocumentalConfirmada(reabierto), false)
  // Los datos restantes se conservan
  assert.deepEqual(reabierto.lineas, [])
})

// ── 7. confirmar nuevamente mantiene el comportamiento existente: pasoWizard = 0 ──
test('7. el handler onConfirmar llama setPasoWizard(0) al confirmar', async () => {
  const pagina = await leerPagina()
  assert.match(pagina, /if \(confirmada\) \{\s*setPasoWizard\(0\)/)
})
