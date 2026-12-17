import assert from 'node:assert/strict'
import test from 'node:test'

import argon2 from 'argon2'

import {
  actualizarEmpresa,
  actualizarUsuario,
  cambiarEstadoEmpresa,
  cambiarEstadoUsuario,
  crearEmpresa,
  crearUsuario,
  listarEmpresas,
  listarUsuarios,
  obtenerEmpresa,
  obtenerUsuario,
} from '../src/services/adminService.js'

const EMPRESA_ID = '22222222-2222-4222-8222-222222222222'
const OTRA_EMPRESA_ID = '33333333-3333-4333-8333-333333333333'
const USUARIO_ID = '11111111-1111-4111-8111-111111111111'
const SUPERVISOR_ID = '44444444-4444-4444-8444-444444444444'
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
    sesInstancia: { findFirst: async () => ({ id: 'A' }) },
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
      instanciaId: 'A',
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

const EMPRESA_PUBLICA = {
  id: EMPRESA_ID,
  razonSocial: 'Empresa de Prueba SA',
  cuit: '20123456786',
  postgresDatabase: 'compras_prueba',
  windevApiUrl: 'https://windev.empresa.test',
  activa: true,
}
const OTRA_EMPRESA = {
  id: OTRA_EMPRESA_ID,
  razonSocial: 'Otra Empresa SA',
  cuit: '30665855127',
  postgresDatabase: 'compras_otra',
  windevApiUrl: 'https://windev.otra.test',
  activa: false,
}

const crearDbCrudEmpresas = ({ empresas = [EMPRESA_PUBLICA, OTRA_EMPRESA] } = {}) => {
  const registros = empresas.map((empresa) => ({ ...empresa }))
  return { sesEmpresa: {
    findMany: async (args) => {
      assert.deepEqual(args.orderBy, { razonSocial: 'asc' })
      return [...registros].sort((a, b) => a.razonSocial.localeCompare(b.razonSocial))
    },
    findUnique: async ({ where }) => registros.find((empresa) => empresa.id === where.id) ?? null,
    findFirst: async ({ where }) => registros.find((empresa) =>
      empresa.id !== where.id.not &&
      (empresa.cuit === where.OR[0].cuit ||
        empresa.postgresDatabase === where.OR[1].postgresDatabase)) ?? null,
    update: async ({ where, data }) => {
      const empresa = registros.find((item) => item.id === where.id)
      if (!empresa) throw prismaError('P2025')
      Object.assign(empresa, data)
      return { ...empresa }
    },
  } }
}

test('lista empresas activas e inactivas ordenadas por razón social', async () => {
  const empresas = await listarEmpresas({ db: crearDbCrudEmpresas() })
  assert.deepEqual(empresas.map(({ razonSocial, activa }) => ({ razonSocial, activa })), [
    { razonSocial: 'Empresa de Prueba SA', activa: true },
    { razonSocial: 'Otra Empresa SA', activa: false },
  ])
})

test('obtiene empresa y rechaza UUID inválido o inexistente', async () => {
  const db = crearDbCrudEmpresas()
  assert.equal((await obtenerEmpresa(EMPRESA_ID, { db })).id, EMPRESA_ID)
  await assert.rejects(obtenerEmpresa('invalido', { db }), (error) => error.status === 400)
  await assert.rejects(
    obtenerEmpresa('55555555-5555-4555-8555-555555555555', { db }),
    (error) => error.status === 404,
  )
})

test('actualiza empresa permitiendo conservar CUIT y base propios', async () => {
  const db = crearDbCrudEmpresas()
  const actualizada = await actualizarEmpresa(EMPRESA_ID, EMPRESA_DATOS, { db })
  assert.equal(actualizada.id, EMPRESA_ID)
  assert.equal(actualizada.cuit, EMPRESA_PUBLICA.cuit)
  assert.equal(actualizada.postgresDatabase, EMPRESA_PUBLICA.postgresDatabase)
})

test('actualización de empresa rechaza CUIT o base de otra empresa', async () => {
  for (const cambio of [
    { cuit: OTRA_EMPRESA.cuit },
    { postgresDatabase: OTRA_EMPRESA.postgresDatabase },
  ]) {
    await assert.rejects(
      actualizarEmpresa(EMPRESA_ID, { ...EMPRESA_DATOS, ...cambio }, {
        db: crearDbCrudEmpresas(),
      }),
      (error) => error.status === 409,
    )
  }
})

test('actualización de empresa rechaza campos adicionales y recurso inexistente', async () => {
  await assert.rejects(
    actualizarEmpresa(EMPRESA_ID, { ...EMPRESA_DATOS, activa: false }, {
      db: crearDbCrudEmpresas(),
    }),
    (error) => error.status === 400,
  )
  await assert.rejects(
    actualizarEmpresa('55555555-5555-4555-8555-555555555555', EMPRESA_DATOS, {
      db: crearDbCrudEmpresas(),
    }),
    (error) => error.status === 404,
  )
})

test('cambia estado de empresa con boolean y rechaza payload o recurso inválido', async () => {
  const db = crearDbCrudEmpresas()
  assert.equal((await cambiarEstadoEmpresa(EMPRESA_ID, { activa: false }, { db })).activa, false)
  assert.equal((await cambiarEstadoEmpresa(EMPRESA_ID, { activa: true }, { db })).activa, true)
  await assert.rejects(
    cambiarEstadoEmpresa(EMPRESA_ID, { activa: 'false' }, { db }),
    (error) => error.status === 400,
  )
  await assert.rejects(
    cambiarEstadoEmpresa('55555555-5555-4555-8555-555555555555', { activa: false }, { db }),
    (error) => error.status === 404,
  )
})

const USUARIO_PUBLICO = {
  id: USUARIO_ID,
  login: 'Administrador',
  empresaId: EMPRESA_ID,
  rol: 'ADMIN_EMPRESA',
  activo: true,
}
const SUPERVISOR = {
  id: SUPERVISOR_ID,
  login: 'Supervisor',
  empresaId: null,
  rol: 'ADMIN_SES',
  activo: true,
}

const crearDbCrudUsuarios = ({
  usuarios = [USUARIO_PUBLICO, SUPERVISOR],
  empresas = [EMPRESA_PUBLICA, OTRA_EMPRESA],
  sesionesHistoricas = [],
} = {}) => {
  const registrosUsuarios = usuarios.map((usuario) => ({ ...usuario }))
  const registrosEmpresas = empresas.map((empresa) => ({ ...empresa }))
  const registrosSesiones = sesionesHistoricas.map((sesion) => ({ ...sesion }))
  const llamadasUsuarioUpdate = []
  const llamadasSesion = []
  return { sesUsuario: {
    findMany: async ({ where, orderBy }) => {
      assert.deepEqual(where, { rol: { in: ['ADMIN_EMPRESA', 'USUARIO'] } })
      assert.deepEqual(orderBy, { login: 'asc' })
      return registrosUsuarios
        .filter((usuario) => where.rol.in.includes(usuario.rol))
        .map((usuario) => ({
          ...usuario,
          empresa: registrosEmpresas
            .filter((empresa) => empresa.id === usuario.empresaId)
            .map(({ id, razonSocial }) => ({ id, razonSocial }))[0] ?? null,
        }))
    },
    findFirst: async ({ where }) => {
      if (where.login) {
        return registrosUsuarios.find((usuario) =>
          usuario.id !== where.id.not &&
          usuario.login.toLowerCase() === where.login.equals.toLowerCase()) ?? null
      }
      const usuario = registrosUsuarios.find((item) => item.id === where.id)
      if (!usuario || !where.rol.in.includes(usuario.rol)) return null
      return { ...usuario }
    },
    update: async ({ where, data }) => {
      llamadasUsuarioUpdate.push({ where, data })
      const usuario = registrosUsuarios.find((item) => item.id === where.id)
      if (!usuario) throw prismaError('P2025')
      Object.assign(usuario, data)
      return { ...usuario }
    },
  },
  sesEmpresa: {
    findUnique: async ({ where }) => registrosEmpresas.find((empresa) => empresa.id === where.id) ?? null,
  },
  sesSesion: {
    count: async (...args) => { llamadasSesion.push({ operacion: 'count', args }) },
    update: async (...args) => { llamadasSesion.push({ operacion: 'update', args }) },
    updateMany: async (...args) => { llamadasSesion.push({ operacion: 'updateMany', args }) },
    delete: async (...args) => { llamadasSesion.push({ operacion: 'delete', args }) },
    deleteMany: async (...args) => { llamadasSesion.push({ operacion: 'deleteMany', args }) },
  },
  sesionesHistoricas: registrosSesiones,
  llamadasUsuarioUpdate,
  llamadasSesion,
  }
}

test('lista usuarios empresariales con empresa y excluye ADMIN_SES', async () => {
  const usuarios = await listarUsuarios({ db: crearDbCrudUsuarios() })
  assert.equal(usuarios.length, 1)
  assert.equal(usuarios[0].id, USUARIO_ID)
  assert.deepEqual(usuarios[0].empresa, {
    id: EMPRESA_ID,
    razonSocial: EMPRESA_PUBLICA.razonSocial,
  })
  assert.equal(JSON.stringify(usuarios).includes('password'), false)
})

test('obtiene usuario empresarial y trata Supervisor como no administrable', async () => {
  const db = crearDbCrudUsuarios()
  assert.equal((await obtenerUsuario(USUARIO_ID, { db })).id, USUARIO_ID)
  await assert.rejects(obtenerUsuario(SUPERVISOR_ID, { db }), (error) => error.status === 404)
  await assert.rejects(obtenerUsuario('invalido', { db }), (error) => error.status === 400)
})

test('usuario en empresa activa conserva empresa y modifica login y rol', async () => {
  const db = crearDbCrudUsuarios()
  const usuario = await actualizarUsuario(USUARIO_ID, {
    login: ' Administrador ',
    empresaId: EMPRESA_ID,
    rol: 'USUARIO',
  }, { db })
  assert.equal(usuario.login, 'Administrador')
  assert.equal(usuario.rol, 'USUARIO')
})

test('usuario en empresa inactiva conserva empresa y modifica login', async () => {
  const empresaInactiva = { ...EMPRESA_PUBLICA, activa: false }
  const usuario = await actualizarUsuario(USUARIO_ID, {
    login: 'Administrador Renombrado',
    empresaId: EMPRESA_ID,
    rol: 'ADMIN_EMPRESA',
  }, { db: crearDbCrudUsuarios({ empresas: [empresaInactiva, OTRA_EMPRESA] }) })

  assert.equal(usuario.login, 'Administrador Renombrado')
  assert.equal(usuario.empresaId, EMPRESA_ID)
})

test('usuario en empresa inactiva conserva empresa y modifica rol', async () => {
  const empresaInactiva = { ...EMPRESA_PUBLICA, activa: false }
  const usuario = await actualizarUsuario(USUARIO_ID, {
    login: 'Administrador',
    empresaId: EMPRESA_ID,
    rol: 'USUARIO',
  }, { db: crearDbCrudUsuarios({ empresas: [empresaInactiva, OTRA_EMPRESA] }) })

  assert.equal(usuario.rol, 'USUARIO')
  assert.equal(usuario.empresaId, EMPRESA_ID)
})

test('actualiza usuario permitiendo cambio a otra empresa activa', async () => {
  const otraActiva = { ...OTRA_EMPRESA, activa: true }
  const usuario = await actualizarUsuario(USUARIO_ID, {
    login: 'Administrador',
    empresaId: OTRA_EMPRESA_ID,
    rol: 'ADMIN_EMPRESA',
  }, { db: crearDbCrudUsuarios({ empresas: [EMPRESA_PUBLICA, otraActiva] }) })
  assert.equal(usuario.empresaId, OTRA_EMPRESA_ID)
})

test('cambio de empresa no modifica ni consulta sesiones históricas existentes', async () => {
  const otraActiva = { ...OTRA_EMPRESA, activa: true }
  const sesionHistorica = { usuarioId: USUARIO_ID, empresaId: EMPRESA_ID }
  const db = crearDbCrudUsuarios({
    empresas: [EMPRESA_PUBLICA, otraActiva],
    sesionesHistoricas: [sesionHistorica],
  })

  const usuario = await actualizarUsuario(USUARIO_ID, {
    login: 'Administrador',
    empresaId: OTRA_EMPRESA_ID,
    rol: 'ADMIN_EMPRESA',
  }, { db })

  assert.equal(usuario.empresaId, OTRA_EMPRESA_ID)
  assert.equal(db.llamadasUsuarioUpdate.length, 1)
  assert.equal(db.llamadasUsuarioUpdate[0].data.empresaId, OTRA_EMPRESA_ID)
  assert.deepEqual(db.sesionesHistoricas, [sesionHistorica])
  assert.deepEqual(db.llamadasSesion, [])
})

test('cambio de usuario hacia otra empresa inactiva devuelve 409', async () => {
  await assert.rejects(
    actualizarUsuario(USUARIO_ID, {
      login: 'Administrador', empresaId: OTRA_EMPRESA_ID, rol: 'ADMIN_EMPRESA',
    }, { db: crearDbCrudUsuarios() }),
    (error) => error.status === 409,
  )
})

test('cambio de usuario hacia empresa inexistente devuelve 404', async () => {
  await assert.rejects(
    actualizarUsuario(USUARIO_ID, {
      login: 'Administrador',
      empresaId: '55555555-5555-4555-8555-555555555555',
      rol: 'ADMIN_EMPRESA',
    }, { db: crearDbCrudUsuarios() }),
    (error) => error.status === 404,
  )
})

test('misma empresa actual inexistente no oculta la inconsistencia', async () => {
  await assert.rejects(
    actualizarUsuario(USUARIO_ID, {
      login: 'Administrador', empresaId: EMPRESA_ID, rol: 'ADMIN_EMPRESA',
    }, { db: crearDbCrudUsuarios({ empresas: [OTRA_EMPRESA] }) }),
    (error) => error.status === 404,
  )
})

test('actualización de usuario rechaza ADMIN_SES, password adicional y login ajeno', async () => {
  await assert.rejects(
    actualizarUsuario(USUARIO_ID, {
      login: 'Administrador', empresaId: EMPRESA_ID, rol: 'ADMIN_SES',
    }, { db: crearDbCrudUsuarios() }),
    (error) => error.status === 400,
  )
  await assert.rejects(
    actualizarUsuario(USUARIO_ID, {
      login: 'Administrador', empresaId: EMPRESA_ID, rol: 'ADMIN_EMPRESA', password: 'secreto',
    }, { db: crearDbCrudUsuarios() }),
    (error) => error.status === 400,
  )
  const otro = {
    ...USUARIO_PUBLICO,
    id: '55555555-5555-4555-8555-555555555555',
    login: 'OtroLogin',
  }
  await assert.rejects(
    actualizarUsuario(USUARIO_ID, {
      login: ' otrologin ', empresaId: EMPRESA_ID, rol: 'ADMIN_EMPRESA',
    }, { db: crearDbCrudUsuarios({ usuarios: [USUARIO_PUBLICO, otro, SUPERVISOR] }) }),
    (error) => error.status === 409,
  )
})

test('cambia estado de usuario y rechaza operar sobre Supervisor', async () => {
  const db = crearDbCrudUsuarios()
  assert.equal((await cambiarEstadoUsuario(USUARIO_ID, { activo: false }, { db })).activo, false)
  assert.equal((await cambiarEstadoUsuario(USUARIO_ID, { activo: true }, { db })).activo, true)
  await assert.rejects(
    cambiarEstadoUsuario(SUPERVISOR_ID, { activo: false }, { db }),
    (error) => error.status === 404,
  )
  await assert.rejects(
    cambiarEstadoUsuario(USUARIO_ID, { activo: 'false' }, { db }),
    (error) => error.status === 400,
  )
})
