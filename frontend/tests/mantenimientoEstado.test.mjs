import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { crearMemoria, debeRecargar, estaBloqueado, formatearCuenta, hayMantenimiento } from '../src/components/mantenimiento/mantenimientoEstado.js'
import { apiClient, suscribirMantenimiento } from '../src/services/apiClient.js'

const leer = (ruta) => readFile(new URL(`../src/${ruta}`, import.meta.url), 'utf8')
const datos = (estado, version = '1') => ({ estado, version })

test('estados y cuenta regresiva', () => {
  assert.deepEqual(['NINGUNO', 'AVISO', 'BLOQUEADO', 'LISTO'].map(hayMantenimiento), [false, true, true, true])
  assert.deepEqual(['NINGUNO', 'AVISO', 'BLOQUEADO', 'LISTO'].map(estaBloqueado), [false, false, true, true])
  assert.equal(formatearCuenta(300), '5:00')
  assert.equal(formatearCuenta(61), '1:01')
  assert.equal(formatearCuenta(-3), '0:00')
})

test('recarga al habilitar después de confirmar o al cambiar la versión; una cancelación no recarga', () => {
  const cancelado = crearMemoria()
  for (const estado of ['AVISO', 'BLOQUEADO', 'NINGUNO']) assert.equal(debeRecargar(cancelado, datos(estado)), false)

  const habilitado = crearMemoria()
  debeRecargar(habilitado, datos('LISTO'))
  assert.equal(debeRecargar(habilitado, datos('NINGUNO')), true)

  const actualizado = crearMemoria()
  debeRecargar(actualizado, datos('NINGUNO'))
  assert.equal(debeRecargar(actualizado, datos('NINGUNO', '2')), true)

  const abiertaEnBloqueo = crearMemoria()
  debeRecargar(abiertaEnBloqueo, datos('BLOQUEADO'), { sinParametros: true })
  assert.equal(debeRecargar(abiertaEnBloqueo, datos('NINGUNO'), { sinParametros: true }), true)
})

test('apiClient avisa el rechazo por mantenimiento sin consumir la respuesta; otros 503 no', async (t) => {
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  let avisos = 0
  t.after(suscribirMantenimiento(() => { avisos += 1 }))
  const responder = (code) => { globalThis.fetch = async () => new Response(JSON.stringify({ code }), { status: 503 }) }

  responder('OTRO')
  await apiClient('/x')
  responder('EMPRESA_EN_MANTENIMIENTO')
  const respuesta = await apiClient('/x')
  assert.equal((await respuesta.json()).code, 'EMPRESA_EN_MANTENIMIENTO')
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(avisos, 1)
})

test('el menú se deshabilita, la pérdida de sesión de una empresa recarga y el Supervisor tiene su sección', async () => {
  const layout = await leer('components/ui/layout/SESLayout.jsx')
  assert.equal((layout.match(/<ZonaMenu>/g) ?? []).length, 4)
  assert.match(layout, /inert=\{enMantenimiento\}/)
  assert.match(await leer('components/captura/SESCapturaInicioPage.jsx'), /inert=\{enMantenimiento\}/)
  assert.match(await leer('context/AuthContext.jsx'), /eraDeEmpresa && identidad\?\.estado === ESTADOS_AUTH\.NO_AUTENTICADO\) window\.location\.reload\(\)/)
  assert.match(await leer('components/admin/AdminPage.jsx'), /<MantenimientoAdmin \/>/)
  assert.match(await leer('App.jsx'), /<MantenimientoProvider>/)
})
