// Descarga y verificación de la identidad de una imagen publicada (documento 10, secciones 21.4 y 21.9). La usan la instalación en la instancia PILOTO (6B)
// y la actualización de SES Central (6D.3): descarga por digest, identidad OCI (Linux/amd64, versión y revisión), control de la etiqueta local y VERSION.json.
import { IMAGEN } from './ghcr.mjs'
import { ErrorOperacion } from './operaciones.mjs'

export const imagenLocal = async (cli, referencia) => {
  try {
    return JSON.parse(await cli(['image', 'inspect', referencia]))[0]
  } catch {
    return null
  }
}

// Deja la imagen publicada como `ses-compras:<version>` y comprobada. `paso` anota el avance.
export const prepararImagenPublicada = async ({ cli, descargar, registro, version, digest, paso }) => {
  paso('Descargando la imagen')
  await descargar(digest, registro.autorizacionDocker())

  paso('Comprobando la identidad de la imagen')
  const referencia = `${IMAGEN}@${digest}`
  const imagen = await imagenLocal(cli, referencia)
  const etiquetas = imagen?.Config?.Labels ?? {}
  if (!imagen?.RepoDigests?.includes(referencia) || imagen.Os !== 'linux' || imagen.Architecture !== 'amd64' || etiquetas['org.opencontainers.image.version'] !== version) {
    throw new ErrorOperacion('La imagen descargada no corresponde a la versión pedida.')
  }
  // Cambiar adónde apunta un nombre ya usado alteraría la próxima recreación de quien lo usa.
  const previa = await imagenLocal(cli, `ses-compras:${version}`)
  if (previa && previa.Id !== imagen.Id) throw new ErrorOperacion(`Ya existe otra imagen local llamada ses-compras:${version}.`)
  await cli(['tag', referencia, `ses-compras:${version}`])
  const interna = JSON.parse(await cli(['run', '--rm', '--network', 'none', '--entrypoint', 'cat', `ses-compras:${version}`, '/app/VERSION.json']))
  if (interna.version !== version || interna.sinCommit !== false || interna.commit !== etiquetas['org.opencontainers.image.revision']) {
    throw new ErrorOperacion('VERSION.json no corresponde a la versión pedida.')
  }
  return interna
}
