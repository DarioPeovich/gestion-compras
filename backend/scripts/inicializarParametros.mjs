import { desconectarPrismasEmpresa, obtenerPrismaEmpresa } from '../src/config/prismaEmpresaManager.js'
import { ejecutarInicializacionParametros } from '../src/services/inicializacionParametrosEmpresas.js'

// Envoltura de línea de comandos de la inicialización integral y verificación de parámetros por empresa. La lógica está en
// src/services/inicializacionParametrosEmpresas.js (diseño: docs/01-Backend/09-...).
//
//   node --env-file=.env scripts/inicializarParametros.mjs --database <base>                       (verificación: sólo lectura)
//   node --env-file=.env scripts/inicializarParametros.mjs --database <base> --execute --confirm-database <base>
//   node --env-file=.env scripts/inicializarParametros.mjs --empresas-activas [--execute --confirm-all]
//
// Termina con código 1 si alguna base queda inconsistente o con error.

const listarBasesActivas = async () => {
  const { default: prismaGlobal } = await import('../src/config/prismaGlobal.js')
  try {
    return (await prismaGlobal.sesEmpresa.findMany({ where: { activa: true }, select: { postgresDatabase: true }, orderBy: { postgresDatabase: 'asc' } }))
      .map((empresa) => empresa.postgresDatabase)
  } finally {
    await prismaGlobal.$disconnect()
  }
}

try {
  const { resultados, codigoSalida } = await ejecutarInicializacionParametros(process.argv.slice(2), { obtenerDb: obtenerPrismaEmpresa, listarBasesActivas })
  console.log(JSON.stringify(resultados, null, 2))
  process.exitCode = codigoSalida
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  await desconectarPrismasEmpresa()
}
