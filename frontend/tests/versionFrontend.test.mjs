// Una pestaña de otra versión se recarga una sola vez (documento 10, sección 20.8).
import assert from 'node:assert/strict'
import test from 'node:test'

import { recargarSiFrontendIncompatible } from '../src/services/apiClient.js'

const respuesta = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status })
const esperar = () => new Promise((resolve) => setTimeout(resolve, 20))

test('recarga ante FRONTEND_INCOMPATIBLE, sin repetirla en 30 segundos ni ante otros rechazos', async () => {
  const guardado = new Map()
  const almacen = { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, v) }
  let recargas = 0
  let reloj = 1_000_000
  const opciones = { almacen, recargar: () => { recargas += 1 }, ahora: () => reloj }

  recargarSiFrontendIncompatible(respuesta(409, { code: 'PETICIONES_EN_CURSO' }), opciones)
  recargarSiFrontendIncompatible(respuesta(500, { code: 'FRONTEND_INCOMPATIBLE' }), opciones)
  await esperar()
  assert.equal(recargas, 0)

  recargarSiFrontendIncompatible(respuesta(409, { code: 'FRONTEND_INCOMPATIBLE' }), opciones)
  await esperar()
  assert.equal(recargas, 1)
  recargarSiFrontendIncompatible(respuesta(409, { code: 'FRONTEND_INCOMPATIBLE' }), opciones)
  await esperar()
  assert.equal(recargas, 1, 'si la versión sigue sin coincidir, no entra en un ciclo')
  reloj += 31_000
  recargarSiFrontendIncompatible(respuesta(409, { code: 'FRONTEND_INCOMPATIBLE' }), opciones)
  await esperar()
  assert.equal(recargas, 2)
})
