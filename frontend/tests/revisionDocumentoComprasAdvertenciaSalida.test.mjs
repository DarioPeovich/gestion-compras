import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { registrarAdvertenciaSalidaSinConfirmar } from '../src/components/documentos/revisionDocumentoComprasState.js'

const emitirBeforeunload = (destino) => {
  const evento = new Event('beforeunload', { cancelable: true })
  destino.dispatchEvent(evento)
  return evento
}

test('sin cambios sin confirmar no registra advertencia de salida', () => {
  const destino = new EventTarget()
  const limpiar = registrarAdvertenciaSalidaSinConfirmar({ dirty: false, destino })

  assert.equal(limpiar, undefined)
  assert.equal(emitirBeforeunload(destino).defaultPrevented, false)
})

test('con cambios sin confirmar advierte y la limpieza retira el listener', () => {
  const destino = new EventTarget()
  const limpiar = registrarAdvertenciaSalidaSinConfirmar({ dirty: true, destino })

  const evento = emitirBeforeunload(destino)
  assert.equal(evento.defaultPrevented, true)
  assert.equal(evento.returnValue, false)

  limpiar()
  assert.equal(emitirBeforeunload(destino).defaultPrevented, false)
})

test('Review registra la advertencia como efecto dependiente de dirty', async () => {
  const fuente = await readFile(
    new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )
  assert.match(fuente, /useEffect\(\(\) => registrarAdvertenciaSalidaSinConfirmar\(\{ dirty \}\), \[dirty\]\)/)
})
