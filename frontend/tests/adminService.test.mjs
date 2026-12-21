import assert from 'node:assert/strict'
import test from 'node:test'

import {
  actualizarCentral,
  actualizarEmpresa,
  actualizarUsuario,
  AdminServiceError,
  cambiarEstadoEmpresa,
  cambiarEstadoUsuario,
  crearEmpresa,
  consultarActualizacionCentral,
  crearUsuario,
  listarEmpresas,
  listarUsuarios,
  obtenerEmpresa,
  obtenerUsuario,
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

const USUARIO = {
  id: 'usuario-1',
  login: 'Admin',
  empresaId: 'empresa-1',
  rol: 'ADMIN_EMPRESA',
  activo: true,
  empresa: { id: 'empresa-1', razonSocial: 'Empresa Uno' },
}

const DATOS_USUARIO = {
  login: USUARIO.login,
  password: 'secreto-seguro',
  empresaId: USUARIO.empresaId,
  rol: USUARIO.rol,
}

const EDICION_USUARIO = {
  login: USUARIO.login,
  empresaId: USUARIO.empresaId,
  rol: USUARIO.rol,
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
    assert.equal(url, 'http://localhost:3001/api/admin/empresas')
    assert.equal(options.credentials, 'include')
    assert.equal(options.method, undefined)
    return respuestaJson({ ok: true, empresas: [EMPRESA] })
  }, async () => {
    assert.deepEqual(await listarEmpresas(), [EMPRESA])
  })
})

test('obtenerEmpresa solicita el id y devuelve la empresa', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/admin/empresas/empresa-1')
    assert.equal(options.credentials, 'include')
    return respuestaJson({ ok: true, empresa: EMPRESA })
  }, async () => {
    assert.deepEqual(await obtenerEmpresa('empresa-1'), EMPRESA)
  })
})

test('crearEmpresa envía el payload estricto mediante POST', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/admin/empresas')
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
    assert.equal(url, 'http://localhost:3001/api/admin/empresas/empresa-1')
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
    assert.equal(url, 'http://localhost:3001/api/admin/empresas/empresa-1/estado')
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

test('listarUsuarios usa apiClient y devuelve usuarios empresariales', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/admin/usuarios')
    assert.equal(options.credentials, 'include')
    assert.equal(options.method, undefined)
    return respuestaJson({ ok: true, usuarios: [USUARIO] })
  }, async () => {
    assert.deepEqual(await listarUsuarios(), [USUARIO])
  })
})

test('obtenerUsuario solicita el id y devuelve el usuario', async () => {
  await conFetch(async (url) => {
    assert.equal(url, 'http://localhost:3001/api/admin/usuarios/usuario-1')
    return respuestaJson({ ok: true, usuario: USUARIO })
  }, async () => {
    assert.deepEqual(await obtenerUsuario('usuario-1'), USUARIO)
  })
})

test('crearUsuario incluye password exclusivamente en el POST', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/admin/usuarios')
    assert.equal(options.method, 'POST')
    assert.deepEqual(JSON.parse(options.body), DATOS_USUARIO)
    return respuestaJson({ ok: true, usuario: USUARIO }, 201)
  }, async () => {
    assert.deepEqual(await crearUsuario(DATOS_USUARIO), USUARIO)
  })
})

test('actualizarUsuario usa PUT sin password ni activo', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/admin/usuarios/usuario-1')
    assert.equal(options.method, 'PUT')
    const body = JSON.parse(options.body)
    assert.deepEqual(body, EDICION_USUARIO)
    assert.equal('password' in body, false)
    assert.equal('activo' in body, false)
    return respuestaJson({ ok: true, usuario: USUARIO })
  }, async () => {
    assert.deepEqual(await actualizarUsuario('usuario-1', EDICION_USUARIO), USUARIO)
  })
})

test('cambiarEstadoUsuario envía exclusivamente activo mediante PATCH', async () => {
  const inactivo = { ...USUARIO, activo: false }
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/admin/usuarios/usuario-1/estado')
    assert.equal(options.method, 'PATCH')
    assert.deepEqual(JSON.parse(options.body), { activo: false })
    return respuestaJson({ ok: true, usuario: inactivo })
  }, async () => {
    assert.deepEqual(await cambiarEstadoUsuario('usuario-1', false), inactivo)
  })
})

test('un error de usuario conserva status y mensaje funcional', async () => {
  await conFetch(
    async () => respuestaJson({ ok: false, error: 'El login ya está registrado' }, 409),
    async () => {
      await assert.rejects(
        crearUsuario(DATOS_USUARIO),
        (error) => error instanceof AdminServiceError
          && error.status === 409
          && error.message === 'El login ya está registrado',
      )
    },
  )
})

test('la actualización de SES Central consulta su operación y envía sólo versión y digest', async () => {
  const digest = `sha256:${'a'.repeat(64)}`
  const llamadas = []
  await conFetch(async (url, options) => {
    llamadas.push([url, options.method ?? 'GET', options.body ? JSON.parse(options.body) : null])
    return respuestaJson({ ok: true, operacion: { id: 'op-1', tipo: 'central', estado: 'EN_CURSO' } })
  }, async () => {
    assert.deepEqual(await consultarActualizacionCentral(), { id: 'op-1', tipo: 'central', estado: 'EN_CURSO' })
    assert.deepEqual(await actualizarCentral({ version: 'v2', digest, otra: 'cosa' }), { id: 'op-1', tipo: 'central', estado: 'EN_CURSO' })
  })
  assert.deepEqual(llamadas, [
    ['http://localhost:3001/api/admin/central/operacion', 'GET', null],
    ['http://localhost:3001/api/admin/central/actualizacion', 'POST', { version: 'v2', digest }],
  ])
})

test('un rechazo del servidor al actualizar SES Central conserva el mensaje y el estado', async () => {
  await conFetch(async () => respuestaJson({ ok: false, error: 'SES Central se está actualizando.' }, 503), async () => {
    await assert.rejects(actualizarCentral({ version: 'v2', digest: 'sha256:x' }), (error) => error instanceof AdminServiceError && error.status === 503 && /actualizando/.test(error.message))
  })
})
