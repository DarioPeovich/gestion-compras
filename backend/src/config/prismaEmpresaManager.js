import { PrismaClient } from '@prisma/client'

import { validarPostgresDatabase } from '../utils/postgresDatabase.js'

const prismasPorBase = new Map()

export const construirDatabaseUrl = (postgresDatabase) => {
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

// Libera las conexiones de UNA empresa (mantenimiento). La próxima petición vuelve a crear el cliente.
export const desconectarPrismaEmpresa = async (postgresDatabase) => {
  const prismaEmpresa = prismasPorBase.get(postgresDatabase)
  if (!prismaEmpresa) return
  prismasPorBase.delete(postgresDatabase)
  await prismaEmpresa.$disconnect()
}

export const desconectarPrismasEmpresa = async () => {
  const prismasEmpresa = [...prismasPorBase.values()]
  prismasPorBase.clear()
  await Promise.all(prismasEmpresa.map((prismaEmpresa) => prismaEmpresa.$disconnect()))
}
