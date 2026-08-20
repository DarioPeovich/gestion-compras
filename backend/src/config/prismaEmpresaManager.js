import { PrismaClient } from '@prisma/client'

const prismasPorBase = new Map()
const NOMBRE_BASE_VALIDO = /^[A-Za-z0-9_]+$/
const LONGITUD_MAXIMA_NOMBRE_BASE = 63

const validarPostgresDatabase = (postgresDatabase) => {
  if (
    typeof postgresDatabase !== 'string' ||
    postgresDatabase.length === 0 ||
    postgresDatabase.length > LONGITUD_MAXIMA_NOMBRE_BASE ||
    !NOMBRE_BASE_VALIDO.test(postgresDatabase)
  ) {
    throw new TypeError(
      'postgresDatabase debe contener únicamente letras, números o underscore y tener entre 1 y 63 caracteres',
    )
  }
}

const construirDatabaseUrl = (postgresDatabase) => {
  validarPostgresDatabase(postgresDatabase)

  const databaseUrlBase = process.env.DATABASE_URL
  if (!databaseUrlBase) {
    throw new Error('DATABASE_URL no está configurada')
  }

  let databaseUrl
  try {
    databaseUrl = new URL(databaseUrlBase)
  } catch {
    throw new Error('DATABASE_URL no tiene un formato válido')
  }

  if (databaseUrl.protocol !== 'postgresql:' && databaseUrl.protocol !== 'postgres:') {
    throw new Error('DATABASE_URL debe utilizar PostgreSQL')
  }

  databaseUrl.pathname = `/${postgresDatabase}`
  return databaseUrl.toString()
}

export const obtenerPrismaEmpresa = (postgresDatabase) => {
  validarPostgresDatabase(postgresDatabase)

  const prismaExistente = prismasPorBase.get(postgresDatabase)
  if (prismaExistente) return prismaExistente

  const prismaEmpresa = new PrismaClient({
    datasources: {
      db: {
        url: construirDatabaseUrl(postgresDatabase),
      },
    },
  })

  prismasPorBase.set(postgresDatabase, prismaEmpresa)
  return prismaEmpresa
}

export const desconectarPrismasEmpresa = async () => {
  const prismasEmpresa = [...prismasPorBase.values()]
  prismasPorBase.clear()
  await Promise.all(prismasEmpresa.map((prismaEmpresa) => prismaEmpresa.$disconnect()))
}
