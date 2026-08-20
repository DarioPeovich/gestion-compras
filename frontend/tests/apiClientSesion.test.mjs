import assert from 'node:assert/strict'
import test from 'node:test'

import apiClient, { suscribirSesionInvalida } from '../src/services/apiClient.js'
import {
  AuthServiceError,
  login,
  obtenerSesion,
  TIPOS_ERROR_AUTH,
} from '../src/services/authService.js'

const conFetch = async (fetchImpl, prueba) => {
  const fetchAnterior = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    await prueba()
  } finally {
    globalThis.fetch = fetchAnterior
  }
}

test('401 empresarial notifica y conserva la Response disponible', async () => {
  let notificaciones = 0
  const desuscribir = suscribirSesionInvalida(() => { notificaciones += 1 })

  try {
    await conFetch(
      async () => new Response(JSON.stringify({ error: 'No autenticado' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
      async () => {
        const response = await apiClient('/proveedores')
        assert.equal(response.status, 401)
        assert.deepEqual(await response.json(), { error: 'No autenticado' })
        assert.equal(notificaciones, 1)
      },
    )
  } finally {
    desuscribir()
  }
})

test('401 con notificación deshabilitada no emite sesión inválida', async () => {
  let notificaciones = 0
  const desuscribir = suscribirSesionInvalida(() => { notificaciones += 1 })

  try {
    await conFetch(
      async (_url, options) => {
        assert.equal('notificarSesionInvalida' in options, false)
        return new Response(null, { status: 401 })
      },
      async () => {
        const response = await apiClient('/auth/login', {
          notificarSesionInvalida: false,
        })
        assert.equal(response.status, 401)
        assert.equal(notificaciones, 0)
      },
    )
  } finally {
    desuscribir()
  }
})

test('403 no emite sesión inválida', async () => {
  let notificaciones = 0
  const desuscribir = suscribirSesionInvalida(() => { notificaciones += 1 })

  try {
    await conFetch(
      async () => new Response(null, { status: 403 }),
      async () => {
        const response = await apiClient('/recurso-restringido')
        assert.equal(response.status, 403)
        assert.equal(notificaciones, 0)
      },
    )
  } finally {
    desuscribir()
  }
})

test('login 401 conserva AuthServiceError sin invalidación global', async () => {
  let notificaciones = 0
  const desuscribir = suscribirSesionInvalida(() => { notificaciones += 1 })

  try {
    await conFetch(
      async (_url, options) => {
        assert.equal('notificarSesionInvalida' in options, false)
        return new Response(JSON.stringify({ error: 'Credenciales inválidas' }), {
          status: 401,
        })
      },
      async () => {
        await assert.rejects(
          login('usuario', 'incorrecta'),
          (error) =>
            error instanceof AuthServiceError &&
            error.tipo === TIPOS_ERROR_AUTH.HTTP &&
            error.status === 401,
        )
        assert.equal(notificaciones, 0)
      },
    )
  } finally {
    desuscribir()
  }
})

test('/me permite revalidar 200 sin notificación global', async () => {
  let notificaciones = 0
  const desuscribir = suscribirSesionInvalida(() => { notificaciones += 1 })

  try {
    await conFetch(
      async (_url, options) => {
        assert.equal('notificarSesionInvalida' in options, false)
        return new Response(JSON.stringify({
          usuario: {
            id: 'usuario-1',
            login: 'Empresa',
            rol: 'USUARIO',
            empresaId: 'empresa-1',
          },
        }), { status: 200 })
      },
      async () => {
        const respuesta = await obtenerSesion({ notificarSesionInvalida: false })
        assert.equal(respuesta.usuario.empresaId, 'empresa-1')
        assert.equal(notificaciones, 0)
      },
    )
  } finally {
    desuscribir()
  }
})

test('/me 401 de revalidación no genera otra señal', async () => {
  let notificaciones = 0
  const desuscribir = suscribirSesionInvalida(() => { notificaciones += 1 })

  try {
    await conFetch(
      async (_url, options) => {
        assert.equal('notificarSesionInvalida' in options, false)
        return new Response(JSON.stringify({ error: 'No autenticado' }), {
          status: 401,
        })
      },
      async () => {
        await assert.rejects(
          obtenerSesion({ notificarSesionInvalida: false }),
          (error) =>
            error instanceof AuthServiceError &&
            error.tipo === TIPOS_ERROR_AUTH.HTTP &&
            error.status === 401,
        )
        assert.equal(notificaciones, 0)
      },
    )
  } finally {
    desuscribir()
  }
})
