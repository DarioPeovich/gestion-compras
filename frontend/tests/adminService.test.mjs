import assert from 'node:assert/strict'
import test from 'node:test'

import {
  actualizarEmpresa,
  AdminServiceError,
  cambiarEstadoEmpresa,
  crearEmpresa,
  listarEmpresas,
  obtenerEmpresa,
} from '../src/services/adminService.js'

const EMPRESA = {
  id: 'empresa-1',
  razonSocial: 'Empresa Uno',
  cuit: '30665855127',
  postgresDatabase: 'compras_dev',
  windevApiUrl: 'http://localhost',
  activa: true,
}

const DATOS_EMPRESA = {
  razonSocial: EMPRESA.razonSocial,
  cuit: EMPRESA.cuit,
  postgresDatabase: EMPRESA.postgresDatabase,
  windevApiUrl: EMPRESA.windevApiUrl,
}

const conFetch = async (fetchImpl, prueba) => {
  const fetchAnterior = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    await prueba()
  } finally {
    globalThis.fetch = fetchAnterior
  }
}

const respuestaJson = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
})

test('listarEmpresas usa apiClient y devuelve empresas', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3000/api/admin/empresas')
    assert.equal(options.credentials, 'include')
    assert.equal(options.method, undefined)
    return respuestaJson({ ok: true, empresas: [EMPRESA] })
  }, async () => {
    assert.deepEqual(await listarEmpresas(), [EMPRESA])
  })
})

test('obtenerEmpresa solicita el id y devuelve la empresa', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3000/api/admin/empresas/empresa-1')
    assert.equal(options.credentials, 'include')
    return respuestaJson({ ok: true, empresa: EMPRESA })
  }, async () => {
    assert.deepEqual(await obtenerEmpresa('empresa-1'), EMPRESA)
  })
})

test('crearEmpresa envía el payload estricto mediante POST', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3000/api/admin/empresas')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.get('Content-Type'), 'application/json')
    assert.deepEqual(JSON.parse(options.body), DATOS_EMPRESA)
    return respuestaJson({ ok: true, empresa: EMPRESA }, 201)
  }, async () => {
    assert.deepEqual(await crearEmpresa(DATOS_EMPRESA), EMPRESA)
  })
})

test('actualizarEmpresa envía el payload estricto mediante PUT', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3000/api/admin/empresas/empresa-1')
    assert.equal(options.method, 'PUT')
    assert.deepEqual(JSON.parse(options.body), DATOS_EMPRESA)
    return respuestaJson({ ok: true, empresa: EMPRESA })
  }, async () => {
    assert.deepEqual(await actualizarEmpresa('empresa-1', DATOS_EMPRESA), EMPRESA)
  })
})

test('cambiarEstadoEmpresa envía exclusivamente activa mediante PATCH', async () => {
  const inactiva = { ...EMPRESA, activa: false }
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3000/api/admin/empresas/empresa-1/estado')
    assert.equal(options.method, 'PATCH')
    assert.deepEqual(JSON.parse(options.body), { activa: false })
    return respuestaJson({ ok: true, empresa: inactiva })
  }, async () => {
    assert.deepEqual(await cambiarEstadoEmpresa('empresa-1', false), inactiva)
  })
})

test('un error HTTP conserva status y mensaje funcional', async () => {
  await conFetch(
    async () => respuestaJson({ ok: false, error: 'El CUIT ya está registrado' }, 409),
    async () => {
      await assert.rejects(
        crearEmpresa(DATOS_EMPRESA),
        (error) => error instanceof AdminServiceError
          && error.status === 409
          && error.message === 'El CUIT ya está registrado',
      )
    },
  )
})

test('una respuesta no JSON produce un error seguro', async () => {
  await conFetch(
    async () => new Response('error interno', { status: 500 }),
    async () => {
      await assert.rejects(
        listarEmpresas(),
        (error) => error instanceof AdminServiceError
          && error.status === 500
          && error.message === 'El servidor devolvió una respuesta inválida.',
      )
    },
  )
})
