import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

// Ubicación de los logs persistentes de integración. Contienen datos comerciales de cada empresa: viven FUERA del repositorio, del almacenamiento de
// documentos y de cualquier directorio publicado por un servidor web.
//
//   SES_LOG_DIR   ruta absoluta. Por omisión: <home del usuario que ejecuta Node>/.ses-compras/logs
//                 (si Node corre como servicio conviene configurarla: el home es el de la cuenta del servicio).

export const ENV_LOG_DIR = 'SES_LOG_DIR'

const REPOSITORIO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const CARPETAS_PUBLICAS = new Set(['wwwroot', 'htdocs', 'public'])

const contiene = (base, ruta) => {
  const desde = relative(resolve(base), resolve(ruta))
  return desde === '' || (!desde.startsWith(`..${sep}`) && desde !== '..' && !isAbsolute(desde))
}

export class ConfiguracionLogError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ConfiguracionLogError'
    this.code = 'CONFIGURACION_LOG_INVALIDA'
  }
}

export const directorioLogs = (env = process.env) => {
  const configurado = env[ENV_LOG_DIR]?.trim()
  const directorio = configurado ? configurado : join(homedir(), '.ses-compras', 'logs')
  if (!isAbsolute(directorio)) throw new ConfiguracionLogError(`${ENV_LOG_DIR} debe ser una ruta absoluta`)
  const almacenamiento = env.SES_DOCUMENT_STORAGE_ROOT?.trim()
  if (contiene(REPOSITORIO, directorio) || (almacenamiento && (contiene(almacenamiento, directorio) || contiene(directorio, almacenamiento)))) {
    throw new ConfiguracionLogError('Los logs deben estar fuera del repositorio y del almacenamiento de documentos')
  }
  if (resolve(directorio).split(sep).some((parte) => CARPETAS_PUBLICAS.has(parte.toLowerCase()))) {
    throw new ConfiguracionLogError('Los logs no pueden estar en un directorio público')
  }
  return resolve(directorio)
}
