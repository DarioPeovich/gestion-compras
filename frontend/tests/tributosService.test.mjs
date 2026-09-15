import assert from 'node:assert/strict'
import test from 'node:test'

import { suscribirSesionInvalida } from '../src/services/apiClient.js'
import {
  obtenerTributos,
  obtenerTributosRoles,
  TributosServiceError,
} from '../src/services/tributosService.js'

const TRIBUTO = {
  tributosSubTablaID: 5,
  tributosTablaID: 2,
  tributoNombre: 'Ing.Brutos Pcia.Bs.As.',
  tributoNombreAbrev: 'IIBB',
  tributoAfipId: 2,
  tributoTablaDescripcion: 'Impuestos Provinciales',
}

const respuestaJson = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
})

const conFetch = async (fetchImpl, prueba) => {
  const anterior = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    await prueba()
  } finally {
    globalThis.fetch = anterior
  }
}

test('obtiene el catálogo mediante apiClient y devuelve data sin reinterpretar campos', async () => {
  const catalogo = [TRIBUTO, { ...TRIBUTO, tributosSubTablaID: 7, tributoAfipId: null }]
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3000/api/tributos')
    assert.equal(options.credentials, 'include')
    return respuestaJson({ ok: true, data: catalogo })
  }, async () => {
    const resultado = await obtenerTributos()
    assert.deepEqual(resultado, catalogo)
    assert.deepEqual(Object.keys(resultado[0]).sort(), Object.keys(TRIBUTO).sort())
  })
})

test('rechaza errores HTTP conservando mensaje y status', async () => {
  await conFetch(async () => respuestaJson({ ok: false, error: 'WinDev no disponible' }, 502), async () => {
    await assert.rejects(obtenerTributos(), (error) => (
      error instanceof TributosServiceError
      && error.status === 502
      && error.message === 'WinDev no disponible'
    ))
  })
})

test('rechaza wrapper, JSON o elementos de catálogo inválidos', async () => {
  for (const response of [
    respuestaJson({ ok: false, data: [] }),
    respuestaJson({ ok: true, data: {} }),
    respuestaJson({ ok: true, data: [{ ...TRIBUTO, tributoNombre: null }] }),
    new Response('no-json', { status: 200 }),
  ]) {
    await conFetch(async () => response, async () => {
      await assert.rejects(obtenerTributos(), (error) => (
        error instanceof TributosServiceError
        && error.message === 'El servidor devolvió un catálogo de tributos inválido'
      ))
    })
  }
})

test('un 401 conserva la invalidación de sesión centralizada en apiClient', async () => {
  let notificaciones = 0
  const desuscribir = suscribirSesionInvalida(() => { notificaciones += 1 })
  try {
    await conFetch(async () => respuestaJson({ ok: false, error: 'No autenticado' }, 401), async () => {
      await assert.rejects(obtenerTributos(), (error) => error.status === 401)
    })
    assert.equal(notificaciones, 1)
  } finally {
    desuscribir()
  }
})

test('obtiene roles tributarios mediante apiClient sin reinterpretar IDs ni nombres', async () => {
  const roles = [
    { tributosRolesID: 1, nombre: 'Impuesto' },
    { tributosRolesID: 2, nombre: 'Percepcion' },
    { tributosRolesID: 3, nombre: 'Retencion' },
  ]
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3000/api/tributos-roles')
    assert.equal(options.credentials, 'include')
    return respuestaJson({ ok: true, data: roles })
  }, async () => {
    assert.deepEqual(await obtenerTributosRoles(), roles)
  })
})

test('rechaza un catálogo de roles tributarios inválido', async () => {
  await conFetch(async () => respuestaJson({
    ok: true,
    data: [{ tributosRolesID: 0, nombre: 'Impuesto' }],
  }), async () => {
    await assert.rejects(obtenerTributosRoles(), (error) => (
      error instanceof TributosServiceError
      && error.message === 'El servidor devolvió un catálogo de roles tributarios inválido'
    ))
  })
})
