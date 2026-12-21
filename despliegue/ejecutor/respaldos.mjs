// Administración de respaldos desde SES Central (documento 10, sección 21.7, 6D.1). Las reglas y la copia son las de respaldar.mjs (vía
// respaldarDesdeCentral.mjs); acá sólo se ejecuta una operación por vez y se informa.
// Respaldo en caliente (20/12/2026): la empresa sigue operando; no se anuncia ni cambia su mantenimiento. No borra.
// Restauración de una empresa (documento 10, sección 21.8, 6D.2): la misma operación única, con la acción fija «restaurar» ({empresa, archivo}). Obtiene el
// catálogo de migraciones de la instancia comercial asignada (en ejecución) y corre restaurarDesdeCentral.mjs con la credencial administrativa de PostgreSQL,
// que sólo este ejecutor lee del anfitrión y sólo existe en el entorno de ese contenedor temporal.
import { readFileSync } from 'node:fs'

import { argumentosDistribucion, argumentosScript, crearCompose, ErrorOperacion, leerVariable } from './operaciones.mjs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MEDIA_HORA = 30 * 60_000
// Debe superar el plazo de la transacción de la restauración (4 h, como el traslado): cortarla a la mitad es peor que esperarla.
const PLAZO_RESTAURACION = 4 * 60 * 60_000 + 10 * 60_000
// Sólo un nombre de archivo de la carpeta de respaldos: nunca una ruta.
const NOMBRE_RESPALDO = /^[A-Za-z0-9][A-Za-z0-9_.-]*\.dump$/

// Catálogo fijo y de sólo lectura de las migraciones que ejecuta la instancia: nombre y checksum (SHA-256 de su migration.sql, el mismo que guarda Prisma).
// Se lee del contenedor en marcha, no se infiere de ninguna versión.
const CODIGO_CATALOGO = "const f=require('node:fs'),c=require('node:crypto'),p=require('node:path');const d=p.join(process.cwd(),'prisma','migrations');"
  + "console.log(JSON.stringify(f.readdirSync(d,{withFileTypes:true}).filter((e)=>e.isDirectory()&&f.existsSync(p.join(d,e.name,'migration.sql')))"
  + ".map((e)=>({nombre:e.name,checksum:c.createHash('sha256').update(f.readFileSync(p.join(d,e.name,'migration.sql'))).digest('hex')})).sort((a,b)=>(a.nombre<b.nombre?-1:1))))"

// Los scripts corren en el servicio «mantenimiento» (operaciones.mjs), el único que monta los respaldos.
// «-e NOMBRE» sin valor: Docker Compose toma SES_PG_ADMIN_URL del entorno del propio proceso, así que no figura en ningún argumento.
const argumentosRestauracion = (argumentos) => ['run', '--rm', '--no-deps', '-T', '-e', 'SES_PG_ADMIN_URL', 'mantenimiento', 'node', 'scripts/restaurarDesdeCentral.mjs', ...argumentos]

const validar = (pedido) => {
  const invalido = () => new ErrorOperacion('Pedido no válido.', 400)
  if (!pedido || typeof pedido !== 'object' || Object.keys(pedido).some((c) => !['accion', 'empresa', 'global', 'archivo'].includes(c))) throw invalido()
  const { accion, empresa, global, archivo } = pedido
  if (accion !== 'respaldar' && accion !== 'restaurar') throw invalido()
  if (empresa !== undefined && !(typeof empresa === 'string' && UUID.test(empresa))) throw invalido()
  if (global !== undefined && global !== true) throw invalido()
  if (accion === 'restaurar') {
    // Sólo una empresa y un respaldo: ni ses_global ni rutas.
    if (empresa === undefined || global !== undefined || !(typeof archivo === 'string' && NOMBRE_RESPALDO.test(archivo))) throw invalido()
    return pedido
  }
  if (archivo !== undefined) throw invalido()
  if ((empresa === undefined) === (global === undefined)) throw invalido()
  return pedido
}

// Docker Compose informa por el mismo canal que los errores del script: se quita su avance.
const mensajeDe = (error) => String(error.errores ?? error.message).split('\n')
  .filter((linea) => linea.trim() && !/^\s*(\[\+\]|(Container|Network|Volume|Image)\s)/.test(linea))
  .join('\n').trim().slice(-1500)

export const crearRespaldos = ({ control, cli, archivoEnv, archivoAdmin = null }) => {
  const compose = crearCompose({ cli, archivoEnv })
  // La credencial administrativa de PostgreSQL (archivo privado del anfitrión): se lee sólo al restaurar y nunca sale de este proceso salvo hacia el entorno del contenedor.
  const leerCredencial = () => {
    if (!archivoAdmin) throw new ErrorOperacion('Falta configurar la credencial administrativa de PostgreSQL del ejecutor (INSTALACION-DOCKER, sección 21).')
    let url
    try { url = readFileSync(archivoAdmin, 'utf8').trim() } catch { throw new ErrorOperacion('No se pudo leer la credencial administrativa de PostgreSQL del ejecutor (INSTALACION-DOCKER, sección 21).') }
    if (!/^postgres(ql)?:\/\/\S+$/.test(url)) throw new ErrorOperacion('La credencial administrativa de PostgreSQL del ejecutor no tiene el formato esperado.')
    return url
  }
  // Ningún mensaje ni registro puede llevar la credencial ni su clave.
  const ocultar = (texto, url) => {
    let limpio = String(texto)
    if (!url) return limpio
    const secretos = [url]
    try { const { password } = new URL(url); if (password.length >= 4) secretos.push(password, decodeURIComponent(password)) } catch { /* sin clave identificable */ }
    for (const secreto of secretos) limpio = limpio.split(secreto).join('***')
    return limpio
  }
  const imagenCentral = () => {
    const imagen = leerVariable(archivoEnv, 'SES_CENTRAL_VERSION')
    if (!imagen) throw new ErrorOperacion('.env debe fijar SES_CENTRAL_VERSION.')
    return imagen
  }
  const correr = async (imagen, script, argumentos, opciones) => JSON.parse(await compose(argumentosScript(script, argumentos), { SES_A_VERSION: imagen }, opciones))

  // El catálogo de migraciones de la instancia comercial asignada, tomado de su contenedor en ejecución.
  const catalogoDe = async (imagen, instancia) => {
    if (instancia !== 'A' && instancia !== 'B') throw new ErrorOperacion('La empresa no tiene una instancia comercial asignada.')
    let texto
    try {
      texto = await compose(['exec', '-T', `ses-${instancia.toLowerCase()}`, 'node', '-e', CODIGO_CATALOGO], { SES_A_VERSION: imagen }, { timeout: 60_000 })
    } catch (error) {
      throw new ErrorOperacion(`No se pudo leer las migraciones de la instancia ${instancia}: tiene que estar en ejecución para verificar la compatibilidad. ${mensajeDe(error).slice(-300)}`)
    }
    let catalogo
    try { catalogo = JSON.parse(texto) } catch { catalogo = null }
    if (!Array.isArray(catalogo) || catalogo.length === 0 || catalogo.length > 1000
      || !catalogo.every((m) => m && typeof m.nombre === 'string' && /^[0-9A-Za-z_]+$/.test(m.nombre) && typeof m.checksum === 'string' && /^[0-9a-f]{64}$/.test(m.checksum))) {
      throw new ErrorOperacion(`La instancia ${instancia} no informó un catálogo de migraciones válido.`)
    }
    return catalogo
  }

  const restaurar = (pedido) => async (operacion) => {
    let credencial = null
    try {
      credencial = leerCredencial()
      const imagen = imagenCentral()
      control.paso('Consultando la empresa')
      const estado = JSON.parse(await compose(argumentosDistribucion(['estado']), { SES_A_VERSION: imagen }))
      const empresa = estado.empresas.find((e) => e.id === pedido.empresa)
      if (!empresa) throw new ErrorOperacion('La empresa no existe.')
      Object.assign(operacion, { instancia: empresa.instanciaId, empresa: { id: empresa.id, razonSocial: empresa.razonSocial } })
      control.paso(`Leyendo las migraciones de la instancia ${empresa.instanciaId}`)
      const catalogo = await catalogoDe(imagen, empresa.instanciaId)
      control.paso(`Restaurando ${empresa.razonSocial}`)
      let informe
      // Desde acá el script pudo haber empezado a modificar bases: sólo un informe del propio script distingue un fallo confirmado de un resultado desconocido.
      const desconocido = (motivo) => Object.assign(new ErrorOperacion(motivo), { resultadoDesconocido: true })
      try {
        // Sin otro plazo que el del propio procedimiento: el script informa siempre por la salida estándar, también cuando falla.
        informe = JSON.parse(await compose(argumentosRestauracion(['--empresa', pedido.empresa, '--respaldo', pedido.archivo, '--catalogo', JSON.stringify(catalogo)]),
          { SES_A_VERSION: imagen, SES_PG_ADMIN_URL: credencial }, { timeout: PLAZO_RESTAURACION }))
      } catch (error) {
        let salida = null
        try { salida = JSON.parse(error.salida) } catch { /* sin informe */ }
        if (salida?.ok !== false || typeof salida.error !== 'string') {
          // Sin informe válido (corte, plazo vencido, contenedor caído, salida ilegible): no se sabe qué quedó hecho.
          throw desconocido(`La restauración terminó sin un informe válido: ${mensajeDe(error).slice(-300) || 'sin detalle.'}`)
        }
        const fallo = new ErrorOperacion(salida.error)
        Object.assign(fallo, { confirmacionRetirada: salida.confirmacionRetirada === true, intercambiada: salida.intercambiada === true })
        throw fallo
      }
      // Un código de salida 0 con una salida que no es el informe de una restauración tampoco es un resultado confirmado.
      if (informe?.estado !== 'RESTAURADA' || typeof informe.basePrevia !== 'string') throw desconocido('La restauración terminó con un informe que no es el esperado.')
      operacion.informe = informe
      Object.assign(operacion, {
        estado: 'COMPLETADA',
        mensaje: `Restauración de ${informe.empresa} completada desde ${informe.archivo}. La base anterior quedó conservada como ${informe.basePrevia}. `
          + 'La empresa sigue en mantenimiento: habilitala desde esta pantalla cuando corresponda.',
      })
    } catch (error) {
      const texto = ocultar(error instanceof ErrorOperacion ? error.message : mensajeDe(error), credencial)
      if (error.resultadoDesconocido) {
        operacion.informe = { confirmacionRetirada: null, intercambiada: null, resultadoDesconocido: true }
        Object.assign(operacion, {
          estado: 'REQUIERE_INTERVENCION',
          mensaje: `${texto}\nNo se sabe si la restauración se hizo, quedó a medias o no llegó a empezar. Antes de reintentar o de habilitar la empresa, verificá en PostgreSQL las bases de `
            + 'la empresa (la actual y las «_nueva_» o «_previa_») y que no quede un contenedor de mantenimiento en ejecución. La empresa puede estar bloqueada: no la habilites hasta verificarlo.',
        })
      } else if (error.intercambiada) {
        operacion.informe = { confirmacionRetirada: true, intercambiada: true }
        Object.assign(operacion, {
          estado: 'REQUIERE_INTERVENCION',
          mensaje: `${texto}\nLa base restaurada ya reemplazó a la anterior (conservada como «_previa_» en PostgreSQL). Confirmá de nuevo el mantenimiento de la empresa y habilitala.`,
        })
      } else if (error.confirmacionRetirada) {
        operacion.informe = { confirmacionRetirada: true, intercambiada: false }
        Object.assign(operacion, {
          estado: 'REQUIERE_INTERVENCION',
          mensaje: `${texto}\nLa base original no se modificó. La empresa quedó bloqueada: confirmá de nuevo el mantenimiento para poder habilitarla o intentar otra vez la restauración.`,
        })
      } else {
        Object.assign(operacion, {
          estado: 'FALLIDA',
          mensaje: `${texto}\nNo se modificó nada: la empresa sigue en mantenimiento confirmado. Se puede intentar de nuevo o habilitarla.`,
        })
      }
    }
  }

  const ejecutar = (pedido) => async (operacion) => {
    try {
      const imagen = imagenCentral()
      let argumentos = ['--global']
      if (pedido.empresa) {
        control.paso('Consultando la empresa')
        const estado = JSON.parse(await compose(argumentosDistribucion(['estado']), { SES_A_VERSION: imagen }))
        const empresa = estado.empresas.find((e) => e.id === pedido.empresa)
        if (!empresa) throw new ErrorOperacion('La empresa no existe.')
        // Siempre con la imagen de Central (decisión del 20/12/2026): el script nuevo sólo existe en ella, y el respaldo sólo lee la base de la empresa
        // (pg_dump, _prisma_migrations y los PDF), sin migrar, así que sirve con las bases de cualquier versión comercial. La instancia sólo se informa.
        Object.assign(operacion, { instancia: empresa.instanciaId, empresa: { id: empresa.id, razonSocial: empresa.razonSocial } })
        argumentos = ['--empresa', pedido.empresa]
      }
      control.paso(pedido.global ? 'Respaldando ses_global' : `Respaldando ${operacion.empresa.razonSocial}`)
      const informe = await correr(imagen, 'respaldarDesdeCentral.mjs', argumentos, { timeout: MEDIA_HORA })
      operacion.informe = informe
      Object.assign(operacion, {
        estado: 'COMPLETADA',
        mensaje: pedido.global
          ? `Respaldo de ses_global completado: ${informe.archivo}.`
          : `Respaldo de ${informe.empresa} completado: ${informe.archivo}.`,
      })
    } catch (error) {
      // Un respaldo que falla no deja archivos ni cambia nada (la empresa sigue operando): se puede pedir de nuevo.
      Object.assign(operacion, {
        estado: 'FALLIDA',
        mensaje: `${mensajeDe(error)}\nNo se generó ningún respaldo y no se dejaron archivos de este intento. Se puede intentar de nuevo.`,
      })
    }
  }

  return {
    // La última operación de respaldo, aparte de la de instalación y distribución.
    consultar: () => control.consultar(),
    listar: async () => correr(imagenCentral(), 'listarRespaldos.mjs', [], { timeout: 60_000 }),
    // El mismo respaldo en caliente de ses_global, pero como paso de otra operación (la actualización de SES Central, 6D.3), que ya tiene el bloqueo único del
    // ejecutor: no se registra como operación de respaldo ni toma el bloqueo por segunda vez. `imagen` es la de Central en ese momento.
    respaldarGlobal: async (imagen = imagenCentral()) => correr(imagen, 'respaldarDesdeCentral.mjs', ['--global'], { timeout: MEDIA_HORA }),
    iniciar(pedido) {
      const valido = validar(pedido)
      if (valido.accion === 'restaurar') {
        return control.iniciar({ tipo: 'restauracion', accion: 'restaurar', instancia: null, empresa: null, global: false, archivo: valido.archivo, informe: null }, restaurar(valido))
      }
      return control.iniciar({ tipo: 'respaldo', accion: 'respaldar', instancia: null, empresa: null, global: valido.global === true, informe: null }, ejecutar(valido))
    },
  }
}
