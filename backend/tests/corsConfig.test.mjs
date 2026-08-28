import assert from 'node:assert/strict'
import test from 'node:test'

import {
  crearCorsOptions,
  obtenerFrontendOrigins,
} from '../src/config/corsConfig.js'

const evaluarOrigen = (options, origin) => new Promise((resolve) => {
  options.origin(origin, (error, permitido) => resolve({ error, permitido }))
})

test('mantiene compatibilidad con SES_FRONTEND_ORIGIN legacy', () => {
  assert.deepEqual(
    obtenerFrontendOrigins({ SES_FRONTEND_ORIGIN: 'http://localhost:5173' }),
    ['http://localhost:5173'],
  )
})

test('la lista plural es explícita, limpia espacios y elimina duplicados', () => {
  assert.deepEqual(
    obtenerFrontendOrigins({
      SES_FRONTEND_ORIGIN: 'http://legacy:5173',
      SES_FRONTEND_ORIGINS: ' http://localhost:5173, http://pc-ses.test:5173,http://localhost:5173 ',
    }),
    ['http://localhost:5173', 'http://pc-ses.test:5173'],
  )
})

test('permite localhost, LAN configurada y requests sin Origin con credentials', async () => {
  const options = crearCorsOptions({
    SES_FRONTEND_ORIGINS: 'http://localhost:5173,http://pc-ses.test:5173',
  })

  assert.equal(options.credentials, true)
  assert.deepEqual(await evaluarOrigen(options, 'http://localhost:5173'), {
    error: null,
    permitido: true,
  })
  assert.deepEqual(await evaluarOrigen(options, 'http://pc-ses.test:5173'), {
    error: null,
    permitido: true,
  })
  assert.deepEqual(await evaluarOrigen(options, undefined), {
    error: null,
    permitido: true,
  })
})

test('rechaza un origen que no forma parte de la lista', async () => {
  const options = crearCorsOptions({ SES_FRONTEND_ORIGIN: 'http://localhost:5173' })
  const resultado = await evaluarOrigen(options, 'http://no-autorizado.test')

  assert.equal(resultado.permitido, undefined)
  assert.match(resultado.error?.message ?? '', /no autorizado/)
})

test('falla de forma segura sin ninguna configuración de origen', () => {
  assert.throws(
    () => crearCorsOptions({}),
    /SES_FRONTEND_ORIGINS o SES_FRONTEND_ORIGIN no está configurada/,
  )
})
