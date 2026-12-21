// Consulta del registro privado de SES (documento 10, sección 21.4). La credencial read:packages se lee del anfitrión y sólo viaja a ghcr.io.
import { readFileSync } from 'node:fs'

// Único repositorio admitido: no se configura desde fuera.
export const REPOSITORIO = 'dariopeovich/ses-compras'
export const IMAGEN = `ghcr.io/${REPOSITORIO}`
export const VERSION_VALIDA = /^(?!latest$)(?!.*-sin-commit$)[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/i
export const DIGEST_VALIDO = /^sha256:[0-9a-f]{64}$/
const MANIFIESTOS = [
  'application/vnd.oci.image.index.v1+json', 'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json', 'application/vnd.docker.distribution.manifest.v2+json',
].join(', ')
const MAXIMO_VERSIONES = 30

export class ErrorRegistro extends Error {}

export const crearRegistro = ({ archivoCredencial, fetchImpl = fetch }) => {
  const credencial = () => {
    let texto
    try {
      texto = readFileSync(archivoCredencial, 'utf8').trim()
    } catch {
      throw new ErrorRegistro('Falta la credencial de lectura del registro en el servidor.')
    }
    const partes = /^([^:\s]+):(\S+)$/.exec(texto)
    if (!partes) throw new ErrorRegistro('La credencial del registro debe ser una línea «usuario:token».')
    return { username: partes[1], password: partes[2] }
  }

  const pedir = async (url, opciones) => {
    let respuesta
    try {
      respuesta = await fetchImpl(url, { ...opciones, redirect: 'error', signal: AbortSignal.timeout(20_000) })
    } catch {
      throw new ErrorRegistro('No se pudo conectar con ghcr.io.')
    }
    if (respuesta.status === 401 || respuesta.status === 403) throw new ErrorRegistro('El registro rechazó la credencial (¿vencida?).')
    if (!respuesta.ok) throw new ErrorRegistro(`El registro respondió HTTP ${respuesta.status}.`)
    return respuesta
  }

  const abrirSesion = async () => {
    const { username, password } = credencial()
    const respuesta = await pedir(`https://ghcr.io/token?service=ghcr.io&scope=repository:${REPOSITORIO}:pull`, {
      headers: { authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` },
    })
    const { token } = await respuesta.json()
    return { authorization: `Bearer ${token}` }
  }

  const digest = async (sesion, version) => {
    const respuesta = await pedir(`https://ghcr.io/v2/${REPOSITORIO}/manifests/${version}`, { method: 'HEAD', headers: { ...sesion, accept: MANIFIESTOS } })
    const valor = respuesta.headers.get('docker-content-digest')
    if (!DIGEST_VALIDO.test(valor ?? '')) throw new ErrorRegistro(`El registro no informó el digest de ${version}.`)
    return valor
  }

  return {
    // `seleccionar` decide qué etiquetas se ofrecen y en qué orden (versiones.mjs); sólo de ésas se pide el digest.
    async listar(seleccionar = (etiquetas) => etiquetas.sort((a, b) => b.localeCompare(a, 'es', { numeric: true })).slice(0, MAXIMO_VERSIONES)) {
      const sesion = await abrirSesion()
      const etiquetas = []
      let ruta = `/v2/${REPOSITORIO}/tags/list?n=100`
      for (let pagina = 0; ruta && pagina < 10; pagina += 1) {
        const respuesta = await pedir(`https://ghcr.io${ruta}`, { headers: sesion })
        etiquetas.push(...((await respuesta.json()).tags ?? []))
        ruta = /^<(\/v2\/[^>]+)>;\s*rel="next"/.exec(respuesta.headers.get('link') ?? '')?.[1] ?? null
      }
      const versiones = seleccionar(etiquetas.filter((e) => VERSION_VALIDA.test(e)))
      return Promise.all(versiones.map(async (version) => ({ version, digest: await digest(sesion, version) })))
    },
    async digestDe(version) {
      return digest(await abrirSesion(), version)
    },
    // Encabezado con el que Docker descarga: la credencial no se guarda en disco.
    autorizacionDocker() {
      // Docker espera base64 para URL con relleno («base64url» de Node lo omite).
      return Buffer.from(JSON.stringify({ ...credencial(), serveraddress: 'ghcr.io' })).toString('base64').replaceAll('+', '-').replaceAll('/', '_')
    },
  }
}
