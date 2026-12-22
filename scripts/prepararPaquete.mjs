// Prepara el paquete de producción de SES Compras (documento 10, etapa 1A).
//
//   node scripts/prepararPaquete.mjs <carpeta destino> [--sin-commit] [--etiqueta <etiqueta de HEAD>]
//
// Del backend lleva el servidor, Prisma y, de scripts/, sólo lo que éstos necesitan para funcionar (ver seleccionarBackend).
// Toma sólo archivos versionados, compila el frontend en una copia temporal (no toca node_modules ni .env del desarrollo) y escribe
// VERSION.json. --sin-commit incluye cambios y archivos nuevos todavía sin commit y lo marca en la versión: sirve sólo para validar.
// --etiqueta elige la versión y es obligatorio si el commit tiene más de una (SES Compras y SES Central se etiquetan por separado, documento 10, sección 21.9).
// El paquete no lleva configuración, node_modules ni clientes Prisma: se instalan en el destino (despliegue/INSTALACION.md).
import { execFileSync, execSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, posix, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPOSITORIO = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const INCLUIDOS = ['backend', 'frontend', 'despliegue', ':(exclude)backend/tests', ':(exclude)frontend/tests', ':(exclude)frontend/simulador']

const git = (...argumentos) => execFileSync('git', argumentos, { cwd: REPOSITORIO, encoding: 'utf8' }).trim()
const fallar = (mensaje) => { console.error(mensaje); process.exit(1) }

const argumentos = process.argv.slice(2)
const sinCommit = argumentos.includes('--sin-commit')
const posicion = argumentos.indexOf('--etiqueta')
const etiquetaPedida = posicion >= 0 ? argumentos[posicion + 1] : null
const [destinoPedido, ...sobrantes] = argumentos.filter((argumento, i) => argumento !== '--sin-commit' && (posicion < 0 || (i !== posicion && i !== posicion + 1)))
if (!destinoPedido || sobrantes.length || (posicion >= 0 && !etiquetaPedida)) fallar('Uso: node scripts/prepararPaquete.mjs <carpeta destino> [--sin-commit] [--etiqueta <etiqueta de HEAD>]')

const destino = resolve(destinoPedido)
const desdeRepositorio = relative(REPOSITORIO, destino)
if (!desdeRepositorio.startsWith('..') && !isAbsolute(desdeRepositorio)) fallar('La carpeta destino debe estar fuera del repositorio')
if (existsSync(destino) && readdirSync(destino).length) fallar(`La carpeta destino no está vacía: ${destino}`)

// El propio empaquetador define el contenido: con cambios sin commit, la versión tampoco es limpia.
const cambios = git('status', '--porcelain', '--', ...INCLUIDOS, 'scripts/prepararPaquete.mjs')
if (cambios && !sinCommit) fallar(`Hay cambios sin commit; la versión no sería identificable:\n${cambios}`)

const commit = git('rev-parse', 'HEAD')
const etiquetas = git('tag', '--points-at', 'HEAD').split('\n').filter(Boolean)
if (etiquetaPedida && !etiquetas.includes(etiquetaPedida)) fallar(`La etiqueta ${etiquetaPedida} no apunta al commit actual`)
// Con varias no se adivina: la versión queda grabada en la imagen.
if (!etiquetaPedida && etiquetas.length > 1) fallar(`El commit actual tiene varias etiquetas: ${etiquetas.join(', ')}.\nIndicar cuál preparar con --etiqueta <etiqueta>.`)
const etiqueta = etiquetaPedida ?? etiquetas[0] ?? null
const version = `${etiqueta ?? commit.slice(0, 7)}${cambios ? '-sin-commit' : ''}`

const archivos = git('ls-files', '-z', '--cached', ...(sinCommit ? ['--others', '--exclude-standard'] : []), '--', ...INCLUIDOS)
  .split('\0').filter((archivo) => archivo && existsSync(join(REPOSITORIO, archivo)))

// Del backend: el servidor, Prisma, el alta del Supervisor y los scripts de arranque y parámetros, más todo lo que importen o abran
// con new URL('./…', import.meta.url). Así quedan los módulos operativos de scripts/experimentos y no el resto de esa carpeta.
// Un recurso nuevo que se abra de otra forma desde scripts/ debe agregarse a ENTRADAS.
const ENTRADAS = ['backend/index.js', 'backend/central.js', 'backend/scripts/iniciarCentral.mjs', 'backend/scripts/asignarInstancia.mjs', 'backend/scripts/iniciarProduccion.mjs', 'backend/scripts/inicializarParametros.mjs', 'backend/scripts/actualizarEmpresa.mjs', 'backend/scripts/actualizarGlobal.mjs', 'backend/scripts/restaurarBase.mjs', 'backend/scripts/respaldar.mjs', 'backend/scripts/trasladarEmpresa.mjs', 'backend/scripts/distribucionVersiones.mjs', 'backend/scripts/listarRespaldos.mjs', 'backend/scripts/respaldarDesdeCentral.mjs', 'backend/scripts/restaurarDesdeCentral.mjs', 'backend/scripts/verificarCentral.mjs']
const COMPLETOS = ['backend/src/', 'backend/prisma/']
const SUELTOS = ['backend/package.json', 'backend/package-lock.json', 'backend/esquemas_control_global/003_crear_supervisor_inicial.sql']
// Datos de facturas reales para experimentación: el código sólo los carga en desarrollo o por consola. No se incluyen ni se sigue lo que importan.
const EXCLUIDOS = new Set(['backend/scripts/experimentos/casosHidratacionLaboratorio2.mjs', 'backend/scripts/experimentos/identidadLaboratorio2Lincoln.mjs'])
const REFERENCIA = /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+|new URL\(\s*)['"](\.{1,2}\/[^'"]+)['"]/gm

const seleccionarBackend = (disponibles) => {
  const seleccion = new Set([...ENTRADAS, ...SUELTOS, ...[...disponibles].filter((archivo) => COMPLETOS.some((carpeta) => archivo.startsWith(carpeta)))])
  // Un Set se recorre incluyendo lo que se le agrega durante el recorrido.
  for (const archivo of seleccion) {
    if (!disponibles.has(archivo)) fallar(`El paquete necesita un archivo que no está versionado: ${archivo}`)
    if (!/\.m?js$/.test(archivo)) continue
    for (const [, referencia] of readFileSync(join(REPOSITORIO, archivo), 'utf8').matchAll(REFERENCIA)) {
      const requerido = posix.join(posix.dirname(archivo), referencia)
      // generated/ lo crea «prisma generate» al instalar.
      if (!requerido.startsWith('backend/generated/') && !EXCLUIDOS.has(requerido)) seleccion.add(requerido)
    }
  }
  return seleccion
}
const backend = seleccionarBackend(new Set(archivos))

const copiar = (archivo, raiz) => {
  mkdirSync(dirname(join(raiz, archivo)), { recursive: true })
  cpSync(join(REPOSITORIO, archivo), join(raiz, archivo))
}

const compilacion = mkdtempSync(join(tmpdir(), 'ses-compilacion-'))
try {
  for (const archivo of archivos) {
    if (archivo.startsWith('frontend/')) copiar(archivo, compilacion)
    else if (archivo.startsWith('despliegue/')) cpSync(join(REPOSITORIO, archivo), join(destino, archivo.slice('despliegue/'.length)))
  }
  for (const archivo of backend) copiar(archivo, destino)

  // Entorno limpio de variables VITE_ del desarrollo. La API queda en el mismo origen y la compilación, en modo producción.
  const entorno = Object.fromEntries(Object.entries(process.env).filter(([nombre]) => !nombre.startsWith('VITE_') && nombre !== 'NODE_ENV'))
  const ejecutar = (comando, extra = {}) => execSync(comando, { cwd: join(compilacion, 'frontend'), stdio: 'inherit', env: { ...entorno, ...extra } })
  ejecutar('npm ci --include=dev')
  // VITE_SES_VERSION: el frontend la envía en cada petición y el backend de la misma versión sólo atiende a quien la presenta.
  ejecutar('npm run build', { NODE_ENV: 'production', VITE_API_URL: '/compras/api', VITE_SES_VERSION: version })
  // VITE_SES_CENTRAL_VERSION: SES Central la compara con la del servidor para saber si hay que recargar la pantalla. No se envía en las peticiones.
  ejecutar('npm run build:central', { NODE_ENV: 'production', VITE_API_URL: '/api', VITE_SES_CENTRAL_VERSION: version })
  for (const carpeta of ['dist', 'dist-central']) cpSync(join(compilacion, 'frontend', carpeta), join(destino, 'frontend', carpeta), { recursive: true })
} finally {
  rmSync(compilacion, { recursive: true, force: true })
}

writeFileSync(join(destino, 'VERSION.json'), `${JSON.stringify({ producto: 'SES Compras', version, commit, etiqueta, sinCommit: Boolean(cambios), preparado: new Date().toISOString() }, null, 2)}\n`)
console.log(`Paquete ${version} preparado en ${destino}`)
