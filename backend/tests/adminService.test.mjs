import assert from 'node:assert/strict'
import test from 'node:test'

import argon2 from 'argon2'

import { crearEmpresa, crearUsuario } from '../src/services/adminService.js'

const EMPRESA_ID = '22222222-2222-4222-8222-222222222222'
const EMPRESA_DATOS = {
  razonSocial: '  Empresa de Prueba SA  ',
  cuit: '20-12345678-6',
  postgresDatabase: '  compras_prueba  ',
  windevApiUrl: 'https://windev.empresa.test/',
}
const USUARIO_DATOS = {
  login: '  Administrador  ',
  password: 'clave-segura-de-prueba',
  empresaId: EMPRESA_ID,
  rol: 'ADMIN_EMPRESA',
}

const prismaError = (code) => Object.assign(new Error('Error Prisma simulado'), { code })

const crearDbEmpresa = ({ existente = null, errorCreate = null } = {}) => {
  const llamadas = { create: [], findFirst: [] }
  return {
    llamadas,
    sesEmpresa: {
      findFirst: async (args) => {
        llamadas.findFirst.push(args)
        return existente
      },
      create: async (args) => {
        llamadas.create.push(args)
        if (errorCreate) throw errorCreate
        return {
          id: EMPRESA_ID,
          ...args.data,
        }
      },
    },
  }
}

const crearDbUsuario = ({
  usuarioExistente = null,
  empresa = { id: EMPRESA_ID, activa: true },
  errorCreate = null,
} = {}) => {
  const llamadas = { create: [], findFirst: [], findUnique: [] }
  return {
    llamadas,
    sesUsuario: {
      findFirst: async (args) => {
        llamadas.findFirst.push(args)
        return usuarioExistente
      },
      create: async (args) => {
        llamadas.create.push(args)
        if (errorCreate) throw errorCreate
        return {
          id: '11111111-1111-4111-8111-111111111111',
          login: args.data.login,
          empresaId: args.data.empresaId,
          rol: args.data.rol,
          activo: args.data.activo,
        }
      },
    },
    sesEmpresa: {
      findUnique: async (args) => {
        llamadas.findUnique.push(args)
        return empresa
      },
    },
  }
}

test('crea empresa normalizada sin health-check', async () => {
  const db = crearDbEmpresa()
  const fetchAnterior = globalThis.fetch
  let fetchEjecutado = false
  globalThis.fetch = async () => { fetchEjecutado = true }
  try {
    const empresa = await crearEmpresa(EMPRESA_DATOS, { db })
    assert.deepEqual(empresa, {
      id: EMPRESA_ID,
      razonSocial: 'Empresa de Prueba SA',
      cuit: '20123456786',
      postgresDatabase: 'compras_prueba',
      windevApiUrl: 'https://windev.empresa.test',
      activa: true,
    })
    assert.equal(fetchEjecutado, false)
    assert.equal(db.llamadas.create.length, 1)
  } finally {
    globalThis.fetch = fetchAnterior
  }
})

test('empresa rechaza campos adicionales', async () => {
  await assert.rejects(
    crearEmpresa({ ...EMPRESA_DATOS, activa: false }, { db: crearDbEmpresa() }),
    (error) => error.status === 400,
  )
})

test('empresa rechaza CUIT con formato o verificador inválido', async () => {
  for (const cuit of ['2012345678', '20-12345678-0']) {
    await assert.rejects(
      crearEmpresa({ ...EMPRESA_DATOS, cuit }, { db: crearDbEmpresa() }),
      (error) => error.status === 400,
    )
  }
})

test('empresa informa CUIT duplicado', async () => {
  await assert.rejects(
    crearEmpresa(EMPRESA_DATOS, {
      db: crearDbEmpresa({ existente: { cuit: '20123456786' } }),
    }),
    (error) => error.status === 409 && error.message.includes('CUIT'),
  )
})

test('empresa rechaza postgresDatabase inválida', async () => {
  await assert.rejects(
    crearEmpresa({ ...EMPRESA_DATOS, postgresDatabase: 'base-con-guion' }, {
      db: crearDbEmpresa(),
    }),
    (error) => error.status === 400,
  )
})

test('empresa informa postgresDatabase duplicada', async () => {
  await assert.rejects(
    crearEmpresa(EMPRESA_DATOS, {
      db: crearDbEmpresa({ existente: { postgresDatabase: 'compras_prueba' } }),
    }),
    (error) => error.status === 409 && error.message.includes('PostgreSQL'),
  )
})

test('empresa traduce carrera P2002 a 409', async () => {
  await assert.rejects(
    crearEmpresa(EMPRESA_DATOS, {
      db: crearDbEmpresa({ errorCreate: prismaError('P2002') }),
    }),
    (error) => error.status === 409,
  )
})

test('empresa rechaza URL WinDev inválida o con credenciales', async () => {
  for (const windevApiUrl of ['no-es-url', 'ftp://servidor', 'https://user:pass@servidor']) {
    await assert.rejects(
      crearEmpresa({ ...EMPRESA_DATOS, windevApiUrl }, { db: crearDbEmpresa() }),
      (error) => error.status === 400,
    )
  }
})

test('empresa rechaza query en windevApiUrl', async () => {
  await assert.rejects(
    crearEmpresa({
      ...EMPRESA_DATOS,
      windevApiUrl: 'https://windev.empresa.test/api?empresa=1',
    }, { db: crearDbEmpresa() }),
    (error) => error.status === 400 && error.message.includes('query ni fragment'),
  )
})

test('empresa rechaza fragment en windevApiUrl', async () => {
  await assert.rejects(
    crearEmpresa({
      ...EMPRESA_DATOS,
      windevApiUrl: 'https://windev.empresa.test/api#seccion',
    }, { db: crearDbEmpresa() }),
    (error) => error.status === 400 && error.message.includes('query ni fragment'),
  )
})

test('empresa conserva path base y elimina su slash final', async () => {
  const empresa = await crearEmpresa({
    ...EMPRESA_DATOS,
    windevApiUrl: 'https://windev.empresa.test/api/',
  }, { db: crearDbEmpresa() })
  assert.equal(empresa.windevApiUrl, 'https://windev.empresa.test/api')
})

test('crea ADMIN_EMPRESA con hash Argon2id y proyección no sensible', async () => {
  const db = crearDbUsuario()
  const usuario = await crearUsuario(USUARIO_DATOS, { db })
  const datosPersistidos = db.llamadas.create[0].data

  assert.equal(usuario.login, 'Administrador')
  assert.equal(usuario.rol, 'ADMIN_EMPRESA')
  assert.match(datosPersistidos.passwordHash, /^\$argon2id\$/)
  assert.notEqual(datosPersistidos.passwordHash, USUARIO_DATOS.password)
  assert.equal(await argon2.verify(datosPersistidos.passwordHash, USUARIO_DATOS.password), true)
  assert.equal('password' in usuario, false)
  assert.equal('passwordHash' in usuario, false)
})

test('crea usuario con rol USUARIO', async () => {
  const usuario = await crearUsuario(
    { ...USUARIO_DATOS, rol: 'USUARIO' },
    { db: crearDbUsuario() },
  )
  assert.equal(usuario.rol, 'USUARIO')
})

test('usuario rechaza campos adicionales', async () => {
  await assert.rejects(
    crearUsuario({ ...USUARIO_DATOS, activo: true }, { db: crearDbUsuario() }),
    (error) => error.status === 400,
  )
})

test('usuario rechaza explícitamente passwordHash adicional', async () => {
  await assert.rejects(
    crearUsuario({ ...USUARIO_DATOS, passwordHash: 'hash-no-admitido' }, {
      db: crearDbUsuario(),
    }),
    (error) => error.status === 400,
  )
})

test('usuario rechaza ADMIN_SES y roles desconocidos', async () => {
  for (const rol of ['ADMIN_SES', 'DESCONOCIDO']) {
    await assert.rejects(
      crearUsuario({ ...USUARIO_DATOS, rol }, { db: crearDbUsuario() }),
      (error) => error.status === 400,
    )
  }
})

test('usuario informa login duplicado sin generar hash', async () => {
  const db = crearDbUsuario({ usuarioExistente: { id: 'existente' } })
  await assert.rejects(
    crearUsuario(USUARIO_DATOS, { db }),
    (error) => error.status === 409,
  )
  assert.equal(db.llamadas.findUnique.length, 0)
  assert.equal(db.llamadas.create.length, 0)
})

test('usuario normaliza trim y consulta login case-insensitive', async () => {
  for (const login of ['Admin', 'admin', ' Admin ', 'ADMIN']) {
    const db = crearDbUsuario({ usuarioExistente: { id: 'existente' } })
    await assert.rejects(
      crearUsuario({ ...USUARIO_DATOS, login }, { db }),
      (error) => error.status === 409,
    )
    assert.deepEqual(db.llamadas.findFirst[0].where, {
      login: { equals: login.trim(), mode: 'insensitive' },
    })
    assert.equal(db.llamadas.findUnique.length, 0)
    assert.equal(db.llamadas.create.length, 0)
  }
})

test('usuario traduce carrera de login P2002 a 409', async () => {
  await assert.rejects(
    crearUsuario(USUARIO_DATOS, {
      db: crearDbUsuario({ errorCreate: prismaError('P2002') }),
    }),
    (error) => error.status === 409,
  )
})

test('usuario traduce P2003 de empresa concurrentemente inexistente a 404', async () => {
  await assert.rejects(
    crearUsuario(USUARIO_DATOS, {
      db: crearDbUsuario({ errorCreate: prismaError('P2003') }),
    }),
    (error) => error.status === 404 && error.message === 'Empresa no encontrada',
  )
})

test('usuario informa empresa inexistente', async () => {
  await assert.rejects(
    crearUsuario(USUARIO_DATOS, { db: crearDbUsuario({ empresa: null }) }),
    (error) => error.status === 404,
  )
})

test('usuario informa empresa inactiva', async () => {
  await assert.rejects(
    crearUsuario(USUARIO_DATOS, {
      db: crearDbUsuario({ empresa: { id: EMPRESA_ID, activa: false } }),
    }),
    (error) => error.status === 409,
  )
})

test('usuario rechaza password corta', async () => {
  await assert.rejects(
    crearUsuario({ ...USUARIO_DATOS, password: 'corta' }, { db: crearDbUsuario() }),
    (error) => error.status === 400,
  )
})

test('usuario rechaza empresaId inválido', async () => {
  await assert.rejects(
    crearUsuario({ ...USUARIO_DATOS, empresaId: 'empresa' }, { db: crearDbUsuario() }),
    (error) => error.status === 400,
  )
})
