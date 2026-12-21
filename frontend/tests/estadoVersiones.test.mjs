// Presentación de las versiones publicadas por componente y canal (documento 10, sección 21.9). El filtrado y el orden los hace el ejecutor del servidor.
import assert from 'node:assert/strict'
import test from 'node:test'

import { buscarVersiones, buscarVersionesCentral } from '../src/services/adminService.js'
import { ofertaDeVersiones, ultimaDe } from '../src/components/admin/estadoVersiones.js'

const oficial = (version) => ({ version, tipo: 'oficial' })
const prueba = (version) => ({ version, tipo: 'prueba' })
// Como las entrega el ejecutor: de la más nueva a la más vieja.
const PRUEBAS = { canal: 'pruebas', versiones: [prueba('central-v1.2.0-prueba.2'), oficial('central-v1.1.0'), prueba('central-v1.1.0-prueba.1'), oficial('central-v1.0.0')] }
const resumen = ({ destacadas, anteriores }) => ({
  destacadas: destacadas.map((d) => [d.tipo, d.publicada?.version ?? null, d.instalada]),
  anteriores: anteriores.map((v) => v.version),
})

test('en pruebas se destacan la última oficial y la última de prueba; el resto queda como anteriores', () => {
  assert.deepEqual(resumen(ofertaDeVersiones(PRUEBAS, 'v1.1.0-prueba-central.1')), {
    destacadas: [['oficial', 'central-v1.1.0', false], ['prueba', 'central-v1.2.0-prueba.2', false]],
    anteriores: ['central-v1.1.0-prueba.1', 'central-v1.0.0'],
  })
})

test('si se ejecuta la última de su clase se informa como instalada y no vuelve a ofrecerse entre las anteriores', () => {
  assert.deepEqual(resumen(ofertaDeVersiones(PRUEBAS, 'central-v1.1.0')).destacadas[0], ['oficial', 'central-v1.1.0', true])
  assert.ok(!ofertaDeVersiones(PRUEBAS, 'central-v1.0.0').anteriores.some((v) => v.version === 'central-v1.0.0'))
})

test('en producción sólo hay clase oficial, y sin publicaciones se informa que todavía no hay ninguna', () => {
  assert.deepEqual(resumen(ofertaDeVersiones({ canal: 'produccion', versiones: [oficial('central-v1.1.0')] }, 'x')).destacadas, [['oficial', 'central-v1.1.0', false]])
  assert.deepEqual(resumen(ofertaDeVersiones({ canal: 'produccion', versiones: [] }, 'x')), { destacadas: [['oficial', null, false]], anteriores: [] })
  assert.deepEqual(resumen(ofertaDeVersiones(null, null)).anteriores, [])
  assert.equal(ultimaDe(null, 'oficial'), null)
})

test('cada pantalla consulta las versiones de su componente y recibe el canal', async (t) => {
  const pedidos = []
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = async (url) => { pedidos.push(String(url)); return Response.json({ ok: true, canal: 'pruebas', versiones: [] }) }
  assert.equal((await buscarVersiones()).canal, 'pruebas')
  assert.deepEqual((await buscarVersionesCentral()).versiones, [])
  assert.ok(pedidos[0].endsWith('/admin/versiones'), pedidos[0])
  assert.ok(pedidos[1].endsWith('/admin/versiones/central'), pedidos[1])
})
