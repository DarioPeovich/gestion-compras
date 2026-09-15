import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { prepararPeriodoFiscal } from '../src/utils/periodoFiscal.js'

const AHORA = new Date(2026, 8, 12)
const preparar = (datos) => prepararPeriodoFiscal({ ahora: AHORA, ...datos })

test('conserva las tres sugerencias recientes y no duplica un período explícito reciente', () => {
  const resultado = preparar({ periodoFiscal: '08/2026', fechaEmision: '2026-06-15' })
  assert.equal(resultado.seleccionado, '08/2026')
  assert.deepEqual(resultado.opciones, ['09/2026', '08/2026', '07/2026'])
  assert.equal(resultado.requiereOperador, false)
})

test('agrega y selecciona un período explícito antiguo válido', () => {
  const resultado = preparar({ periodoFiscal: '05/2026', fechaEmision: '2026-06-15' })
  assert.equal(resultado.seleccionado, '05/2026')
  assert.deepEqual(resultado.opciones, ['09/2026', '08/2026', '07/2026', '05/2026'])
})

test('deriva una fecha reciente cuando no existe período explícito', () => {
  const resultado = preparar({ periodoFiscal: null, fechaEmision: '2026-08-15' })
  assert.equal(resultado.seleccionado, '08/2026')
  assert.deepEqual(resultado.opciones, ['09/2026', '08/2026', '07/2026'])
})

test('Lincoln deriva, agrega y selecciona 06/2026', () => {
  const resultado = preparar({ periodoFiscal: null, fechaEmision: '2026-06-11' })
  assert.equal(resultado.seleccionado, '06/2026')
  assert.deepEqual(resultado.opciones, ['09/2026', '08/2026', '07/2026', '06/2026'])
  assert.equal(resultado.requiereOperador, false)
})

test('deriva correctamente un período que cruza de año', () => {
  const resultado = preparar({ periodoFiscal: null, fechaEmision: '2025-12-15' })
  assert.equal(resultado.seleccionado, '12/2025')
  assert.equal(resultado.opciones.at(-1), '12/2025')
})

test('el período explícito prevalece sobre el mes de emisión', () => {
  assert.equal(preparar({
    periodoFiscal: '05/2026',
    fechaEmision: '2026-06-15',
  }).seleccionado, '05/2026')
})

test('un período explícito inválido no se agrega ni cae a la fecha', () => {
  const resultado = preparar({ periodoFiscal: '5/2026', fechaEmision: '2026-06-15' })
  assert.equal(resultado.seleccionado, '')
  assert.deepEqual(resultado.opciones, ['09/2026', '08/2026', '07/2026'])
  assert.equal(resultado.requiereOperador, true)
})

test('una fecha ausente o imposible sin período requiere operador', () => {
  for (const fechaEmision of [null, 'texto', '2026-02-31']) {
    const resultado = preparar({ periodoFiscal: null, fechaEmision })
    assert.equal(resultado.seleccionado, '')
    assert.equal(resultado.requiereOperador, true)
  }
})

test('el selector incorpora el período seleccionado y continúa limitado a tipos fiscales', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/SESComprobanteSection.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /tipoSeleccionado\?\.cbte_fiscal && \([\s\S]*generarOpcionesPeriodo\(periodoFiscal\)/)
})
