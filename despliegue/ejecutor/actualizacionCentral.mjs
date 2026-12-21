// Actualización de SES Central desde su propia administración (documento 10, sección 21.9, 6D.3). La controla este ejecutor del anfitrión, que sigue en
// ejecución cuando Central se reinicia: el resultado queda en su registro (central.json) y Central lo consulta al volver.
// Usa lo mismo que el procedimiento manual y que 6B: descarga por digest con la identidad de la imagen (imagen.mjs), SES_CENTRAL_VERSION en .env,
// «docker compose up -d --no-deps ses-central» y el respaldo en caliente de ses_global de 6D.1. No aplica migraciones ni toca instancias, empresas ni bases.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { DIGEST_VALIDO, VERSION_VALIDA } from './ghcr.mjs'
import { imagenLocal, prepararImagenPublicada } from './imagen.mjs'
import { escribirEnElLugar } from './instalacion.mjs'
import {
  argumentosDistribucion, argumentosScript, crearCompose, ErrorOperacion, leerVariable, lineaDe, mensajeDe, PROTOCOLO, verificarPilotoLibre,
} from './operaciones.mjs'
import { exigirVersionAdmitida, leerCanal } from './versiones.mjs'

const VARIABLE = 'SES_CENTRAL_VERSION'
const SERVICIO = 'ses-central'

// Se cambia una sola línea de .env, la de la versión de Central, y nada más.
export const reemplazarVersion = (contenido, version) => {
  const nuevo = contenido.replace(lineaDe(VARIABLE), `${VARIABLE}=${version}`)
  const antes = contenido.split('\n')
  const despues = nuevo.split('\n')
  if (antes.length !== despues.length || antes.filter((linea, i) => linea !== despues[i]).length !== 1) throw new ErrorOperacion(`.env no tiene exactamente una línea ${VARIABLE} para cambiar.`)
  return Buffer.from(nuevo)
}

export const crearActualizadorCentral = ({
  registro, cli, descargar, archivoEnv, directorioEstado, control, admision, respaldarGlobal, consultarCentral,
  esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), plazoCentralMs = 180_000, plazoDrenajeMs = 60_000, plazoConexionMs = 60_000, plazoConfirmacionMs = 5_000, confirmacionMaximaMs = 3_000, escribir = escribirEnElLugar, canal,
}) => {
  // Propia: no pisa la copia de la instalación en la instancia PILOTO (env.anterior).
  const copiaEnv = join(directorioEstado, 'env.central-anterior')
  const compose = crearCompose({ cli, archivoEnv })
  const distribucion = async (imagen, argumentos) => JSON.parse(await compose(argumentosDistribucion(argumentos), { SES_A_VERSION: imagen }))

  const contenedor = async () => {
    const id = (await compose(['ps', '-q', '--all', SERVICIO])).trim()
    return id ? JSON.parse(await cli(['inspect', id]))[0] : null
  }

  const json = (texto) => { try { return JSON.parse(texto) } catch { return null } }

  // El estado que informa la propia Central por su puerto local: ses_global disponible y qué versión ejecuta.
  const estadoCentral = async () => {
    const respuesta = await consultarCentral('/api/status')
    const datos = json(respuesta.cuerpo)
    if (respuesta.status !== 200 || datos?.ok !== true || datos.estado !== 'ACTIVO' || datos.database?.estado !== 'ACTIVA') throw new Error('SES Central no informa un estado correcto (¿ses_global disponible?).')
    return datos
  }

  // La Central que se va a reemplazar: la que indica .env, en ejecución con esa imagen y con su versión informada. Devuelve la versión que informa y el identificador
  // exacto (Id) de la imagen que está ejecutando. `idEsperado` (ya conservado) exige que siga siendo ésa: la etiqueta pudo haberse movido a otra imagen.
  const verificarCentralVigente = async (anterior, idEsperado = null) => {
    const local = await imagenLocal(cli, `ses-compras:${anterior}`)
    if (!local) throw new ErrorOperacion(`No está la imagen de la versión actual (${anterior}): no se podría recuperar.`)
    const actual = await contenedor()
    if (!actual || actual.State?.Status !== 'running') throw new ErrorOperacion('El servicio ses-central no está en ejecución.')
    if (actual.Config?.Image !== `ses-compras:${anterior}`) throw new ErrorOperacion(`ses-central ejecuta ${actual.Config?.Image}, no la versión que indica .env (${anterior}).`)
    if (typeof actual.Image !== 'string' || actual.Image === '') throw new ErrorOperacion('No se pudo identificar la imagen que ejecuta ses-central: no se podría verificar la recuperación.')
    // La imagen que ejecuta tiene que ser la que hoy tiene esa etiqueta (y, si ya se conservó, la misma de siempre): si no, recuperar «la versión anterior» no
    // restablecería lo que estaba funcionando.
    if (local.Id !== actual.Image || (idEsperado && actual.Image !== idEsperado)) throw new ErrorOperacion(`La etiqueta ses-compras:${anterior} no apunta a la imagen que ejecuta ses-central: no se podría recuperar la versión actual.`)
    let datos
    try { datos = await estadoCentral() } catch (error) { throw new ErrorOperacion(error.message) }
    if (typeof datos.version !== 'string' || datos.version === '') throw new ErrorOperacion('La versión de SES Central en ejecución no informa su versión: instalar a mano una versión con la actualización de Central (INSTALACION-DOCKER, sección 22).')
    return { version: datos.version, imagenId: actual.Image }
  }

  const verificarDistribucion = async (imagen) => verificarPilotoLibre(await distribucion(imagen, ['estado']), 'actualizar SES Central')

  // Con la imagen candidata: lo único que corre de ella antes de reemplazar nada. Sólo lee ses_global; nunca migra.
  const prevalidar = async (version) => {
    let informe
    try {
      informe = JSON.parse(await compose(argumentosScript('verificarCentral.mjs'), { SES_A_VERSION: version }, { timeout: 120_000 }))
    } catch (error) {
      const salida = json(error.salida)
      if (typeof salida?.error === 'string') throw new ErrorOperacion(`La versión ${version} no pudo verificar ses_global: ${salida.error}`)
      throw new ErrorOperacion(`La versión ${version} no declara la verificación de actualización de Central (¿es anterior a 6D.3?): no se puede instalar desde acá. ${mensajeDe(error, 300)}`)
    }
    if (informe?.ok !== true || informe.contrato !== 1 || !Array.isArray(informe.protocolosEjecutor) || informe.consultaOperacion !== true) {
      throw new ErrorOperacion(`La versión ${version} no declara un contrato de actualización compatible con este ejecutor.`)
    }
    if (!informe.protocolosEjecutor.includes(PROTOCOLO)) throw new ErrorOperacion(`La versión ${version} no admite el protocolo ${PROTOCOLO} de este ejecutor: actualizar antes el ejecutor del servidor o elegir otra versión.`)
    if (informe.version !== version) throw new ErrorOperacion(`La imagen ${version} informa la versión «${informe.version}».`)
    const migraciones = informe.migraciones
    if (migraciones?.compatible !== true) {
      const partes = [['pendientes', 'le faltan migraciones a ses_global'], ['desconocidas', 'ses_global tiene migraciones que la versión no incluye'], ['fallidas', 'hay migraciones fallidas'], ['distintas', 'hay migraciones con contenido distinto']]
        .filter(([campo]) => migraciones?.[campo]?.length > 0).map(([campo, texto]) => `${texto} (${migraciones[campo].slice(0, 5).join(', ')})`)
      throw new ErrorOperacion(`ses_global no es compatible con la versión ${version}: ${partes.join('; ') || 'no se pudo verificar'}. Esta operación no aplica migraciones: usar el procedimiento manual de actualización global.`)
    }
  }

  // `idExacto`: el Id de imagen que tiene que ejecutar el servicio (la anterior que se conservó al empezar); sin él, el de la etiqueta de `version` hoy.
  const esperarCentral = async (version, idExacto = null) => {
    const esperada = idExacto ? { Id: idExacto } : await imagenLocal(cli, `ses-compras:${version}`)
    const limite = Date.now() + plazoCentralMs
    do {
      const actual = await contenedor()
      if (actual) {
        if (actual.Config?.Image !== `ses-compras:${version}` || (esperada?.Id && actual.Image !== esperada.Id)) throw new Error(idExacto ? `${SERVICIO} no quedó con la misma imagen que ejecutaba antes de actualizar.` : `${SERVICIO} no quedó con la imagen pedida.`)
        if (['exited', 'dead'].includes(actual.State?.Status)) throw new Error(`${SERVICIO} se detuvo al arrancar.`)
        if (actual.State?.Health?.Status === 'unhealthy') throw new Error(`${SERVICIO} arrancó con fallas.`)
        if (actual.State?.Status === 'running' && actual.State?.Health?.Status === 'healthy') return
      }
      await esperar(5_000)
    } while (Date.now() < limite)
    throw new Error(`${SERVICIO} no respondió a tiempo.`)
  }

  // La Central nueva (o la recuperada) debe responder de verdad: ses_global, versión, pantalla servida y conexión con este ejecutor. Un «up» o un contenedor
  // sano no alcanzan.
  const verificarServicio = async (version, desde) => {
    let ultimo = null
    for (let intento = 0; intento < 6; intento += 1) {
      try {
        const datos = await estadoCentral()
        if (datos.version !== version) throw new Error(`SES Central informa la versión «${datos.version}» en lugar de «${version}».`)
        const indice = await consultarCentral('/')
        if (indice.status !== 200 || !/text\/html/i.test(indice.tipo ?? '')) throw new Error('SES Central no sirve su pantalla.')
        const archivo = /(?:src|href)="(\/assets\/[^"]+\.js)"/.exec(indice.cuerpo ?? '')?.[1]
        if (!archivo) throw new Error('La pantalla de SES Central no referencia sus archivos.')
        if ((await consultarCentral(archivo)).status !== 200) throw new Error('SES Central no sirve los archivos de su pantalla.')
        ultimo = null
        break
      } catch (error) {
        ultimo = error
        await esperar(2_000)
      }
    }
    if (ultimo) throw ultimo
    if (!(await admision.esperarConexion({ desde, version, plazoMs: plazoConexionMs }))) throw new Error('SES Central no se conectó con el ejecutor.')
  }

  const ejecutar = async (operacion) => {
    const { version, digest } = operacion
    const { paso, guardar } = control
    let anterior = null
    let versionAnterior = null
    let imagenAnterior = null
    let respaldo = null
    let cambiado = false
    // Se escribe el .env completo y se relee: sin .env completo no se sigue.
    const escribirEnv = (contenido) => {
      escribir(archivoEnv, contenido)
      if (!readFileSync(archivoEnv).equals(contenido)) throw new Error('.env no quedó escrito completo.')
    }
    try {
      paso('Verificando la versión publicada')
      if (await registro.digestDe(version) !== digest) throw new ErrorOperacion('La versión y el digest pedidos no coinciden con lo publicado: buscar de nuevo.')
      // Sin versión propia, Central seguiría a la de A y cambiaría junto con ella.
      anterior = leerVariable(archivoEnv, VARIABLE)
      if (!anterior) throw new ErrorOperacion(`.env debe fijar ${VARIABLE}.`)
      if (anterior === version) throw new ErrorOperacion(`La versión ${version} ya está instalada en SES Central.`)
      operacion.anterior = anterior

      paso('Verificando SES Central y la distribución')
      ;({ version: versionAnterior, imagenId: imagenAnterior } = await verificarCentralVigente(anterior))
      operacion.versionAnterior = versionAnterior
      // El Id exacto de lo que está funcionando: la recuperación sólo es satisfactoria si vuelve a ejecutarse esa misma imagen.
      operacion.imagenAnterior = imagenAnterior
      guardar()
      await verificarDistribucion(anterior)

      await prepararImagenPublicada({ cli, descargar, registro, version, digest, paso })

      paso('Verificando la compatibilidad con ses_global')
      await prevalidar(version)

      paso('Respaldando ses_global')
      // Con la imagen de la Central vigente, como el respaldo a pedido de 6D.1.
      const informeRespaldo = await respaldarGlobal(anterior)
      if (typeof informeRespaldo?.archivo !== 'string' || !/^[0-9a-f]{64}$/.test(informeRespaldo.sha256 ?? '')) throw new ErrorOperacion('El respaldo de ses_global no informó un archivo verificado.')
      operacion.respaldo = { archivo: informeRespaldo.archivo, sha256: informeRespaldo.sha256 }
      guardar()

      paso('Guardando la configuración actual')
      // Copia previa, íntegra y privada (.env contiene contraseñas): de ella se repone si algo falla.
      respaldo = readFileSync(archivoEnv)
      writeFileSync(copiaEnv, respaldo, { mode: 0o600, flush: true })
      operacion.copiaEnv = copiaEnv
      guardar()

      paso('Preparando el reinicio ordenado')
      admision.cerrar(operacion.id)
      if (!(await admision.esperarDrenaje({ plazoMs: plazoDrenajeMs }))) {
        throw new ErrorOperacion('SES Central no terminó a tiempo las peticiones que ya había admitido: no se reinició. Intentar de nuevo en un momento con menos actividad.')
      }

      // Con la admisión cerrada el estado ya no puede cambiar: es la última comprobación antes de reemplazar Central.
      paso('Comprobando otra vez SES Central y la distribución')
      await verificarCentralVigente(anterior, imagenAnterior)
      await verificarDistribucion(anterior)

      // Pasó tiempo desde el drenaje: se exige una confirmación vigente del cierre (y cero peticiones en curso) inmediatamente antes de reemplazar. Si se
      // perdió esa garantía no se reemplaza nada.
      if (!(await admision.esperarCierreConfirmado({ plazoMs: plazoConfirmacionMs, maximoMs: confirmacionMaximaMs }))) {
        throw new ErrorOperacion('SES Central no confirmó, justo antes de reemplazarla, que sigue sin admitir peticiones y sin peticiones en curso: no se reinició. Intentar de nuevo en un momento con menos actividad.')
      }

      paso('Instalando la nueva versión de SES Central')
      const nuevo = reemplazarVersion(respaldo.toString('utf8'), version)
      cambiado = true
      escribirEnv(nuevo)
      const desde = admision.ahora()
      await compose(['up', '-d', '--no-deps', SERVICIO])

      paso('Esperando que SES Central responda')
      await esperarCentral(version)

      paso('Verificando SES Central')
      await verificarServicio(version, desde)

      Object.assign(operacion, { estado: 'COMPLETADA', mensaje: `SES Central actualizada a la versión ${version} (antes ${versionAnterior}) y verificada. Las instancias comerciales no se modificaron.` })
    } catch (error) {
      const causa = error instanceof ErrorOperacion ? error.message : mensajeDe(error, 600)
      if (!cambiado) {
        Object.assign(operacion, { estado: 'FALLIDA', mensaje: `${causa} No se modificó SES Central.` })
      } else {
        try {
          // El archivo actual puede estar dañado: se repone entero, sin leerlo. Antes de anotar el avance, que también escribe en disco.
          escribirEnv(respaldo)
          paso('Recuperando la versión anterior')
          const desde = admision.ahora()
          await compose(['up', '-d', '--no-deps', SERVICIO])
          await esperarCentral(anterior, imagenAnterior)
          await verificarServicio(versionAnterior, desde)
          Object.assign(operacion, { estado: 'FALLIDA', mensaje: `${causa} Se recuperó y verificó la versión anterior (${versionAnterior}) de SES Central, con la misma imagen que ejecutaba antes.` })
        } catch (fallo) {
          Object.assign(operacion, {
            estado: 'REQUIERE_INTERVENCION',
            mensaje: `${causa} Además falló la recuperación: ${fallo instanceof ErrorOperacion ? fallo.message : mensajeDe(fallo, 400)} Revisar el servicio ${SERVICIO}, ${VARIABLE} en .env (anterior: ${anterior}) y, si SES Central no responde, seguir INSTALACION-DOCKER (sección 22). `
              + `Imagen que ejecutaba antes: ${imagenAnterior ?? 'sin identificar'}. Copia previa de .env: ${copiaEnv}. El respaldo de ses_global está en la carpeta de respaldos${operacion.respaldo ? ` (${operacion.respaldo.archivo})` : ''}. ses_global no se restauró.`,
          })
        }
      }
    } finally {
      // Cualquiera sea el resultado, SES Central vuelve a admitir peticiones.
      admision.abrir()
    }
  }

  return {
    consultar: () => control.consultar(),
    iniciar({ version, digest } = {}) {
      if (typeof version !== 'string' || !VERSION_VALIDA.test(version) || typeof digest !== 'string' || !DIGEST_VALIDO.test(digest)) {
        throw new ErrorOperacion('Versión o digest no válidos.', 400)
      }
      exigirVersionAdmitida(version, 'central', leerCanal(canal))
      return control.iniciar({ tipo: 'central', version, digest, anterior: null, versionAnterior: null, imagenAnterior: null, respaldo: null, copiaEnv: null }, ejecutar)
    },
    get terminada() { return control.terminada },
  }
}
