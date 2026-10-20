import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, realpathSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const EXTENSIONES_CODIGO = new Set(['.js', '.mjs', '.cjs'])
const backendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const listarCodigo = (directorio) => readdirSync(directorio, { withFileTypes: true })
  .flatMap((entrada) => {
    const ruta = join(directorio, entrada.name)
    if (entrada.isDirectory()) return listarCodigo(ruta)
    return [...EXTENSIONES_CODIGO].some((extension) => entrada.name.endsWith(extension)) ? [ruta] : []
  })

export const calcularHuellaCodigoBackend = () => {
  const hash = createHash('sha256')
  const archivos = [join(backendRoot, 'index.js'), ...listarCodigo(join(backendRoot, 'src'))]
    .sort((a, b) => a.localeCompare(b))

  for (const archivo of archivos) {
    hash.update(relative(backendRoot, archivo).replaceAll('\\', '/'))
    hash.update('\0')
    hash.update(readFileSync(archivo))
    hash.update('\0')
  }
  return hash.digest('hex').slice(0, 16)
}

const workspace = createHash('sha256')
  .update(realpathSync(backendRoot).replaceAll('\\', '/').toLowerCase())
  .digest('hex')
  .slice(0, 16)

export const backendRuntime = Object.freeze({
  codigo: calcularHuellaCodigoBackend(),
  iniciadoEn: new Date().toISOString(),
  pid: process.pid,
  puerto: Number.parseInt(process.env.PORT ?? '3001', 10),
  workspace,
})

export const informacionRuntimePublica = () => (process.env.NODE_ENV === 'production'
  ? null
  : backendRuntime)
