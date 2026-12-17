import { join } from 'node:path'

import { leerDireccionesInstancias } from '../central/instancias.js'
import prismaGlobal from '../config/prismaGlobal.js'
import { construirDatabaseUrl } from '../config/prismaEmpresaManager.js'
import { PROTECCIONES_TRASLADO, VERSION_BACKEND } from '../config/versionBackend.js'
import { validarPostgresDatabase } from '../utils/postgresDatabase.js'
import { conectarBase, ejecutarCLI, leerEstadoMigraciones } from './actualizacionBasesService.js'
import { BLOQUEO_POR_TRASLADO, ESTADOS_MANTENIMIENTO, estadoMantenimiento, tomarEmpresaSinTraslado } from './mantenimientoEmpresaService.js'
import { crearServicioParametros } from './parametrosEmpresaService.js'

// Actualización y traslado de UNA empresa activa a otra instancia comercial (documento 10, sección 20.9, pasos 4 a 7). Se ejecuta con la imagen
// de la versión DESTINO y con la empresa ya confirmada en mantenimiento: respalda, migra e inicializa parámetros (con los procedimientos
// existentes), verifica y cambia la instancia asignada. La empresa sigue bloqueada en todos los casos. Al empezar retira la confirmación de
// mantenimiento y sólo la devuelve si el traslado termina bien: después de cualquier fallo, incluso si el proceso muere, hace falta una nueva
// confirmación del Supervisor, y ninguna habilitación pedida antes o durante el traslado llega a aplicarse. Además, ese mantenimiento ya no se
// puede cancelar (marca persistente BLOQUEO_POR_TRASLADO): la empresa sólo vuelve a operar confirmando y habilitando.
//
// Distribución (4B): una empresa activa sólo entra a la instancia PILOTO si es la piloto elegida o si la versión exacta está aprobada. Una empresa
// inactiva no opera: se actualiza sin mantenimiento, sólo hacia ESTABLE, y se reactiva después desde SES Central.
export class ErrorTraslado extends Error {
  constructor(mensaje, detalle = {}) {
    super(mensaje)
    this.name = 'ErrorTraslado'
    Object.assign(this, detalle)
  }
}

// Las migraciones y los parámetros son los del paquete en ejecución: el destino tiene que estar corriendo exactamente esa versión.
export const consultarEstadoInstancia = async (direccion) => (await fetch(`${direccion}/api/status`, { signal: AbortSignal.timeout(10_000), redirect: 'error' })).json()

// Por qué una empresa activa no puede entrar a la instancia PILOTO con esta versión; null si puede.
export const motivoNoIncorporable = (instancia, empresaId, version) => {
  if (instancia.version !== version) return `La instancia PILOTO ${instancia.id} tiene registrada «${instancia.version ?? '-'}» y este comando es de «${version}»: ejecutarlo con la imagen de la versión destino o registrar las versiones con distribucionVersiones.mjs.`
  if (instancia.empresaPilotoId === empresaId) return null
  if (instancia.empresaPilotoId == null) return 'Todavía no hay empresa piloto: elegirla con distribucionVersiones.mjs.'
  if (instancia.versionAprobada !== version) return `La versión «${version}» no está aprobada para distribución: por ahora sólo se actualiza la empresa piloto.`
  return null
}

// Las incorporaciones a PILOTO son de a una: el cerrojo dura lo que la transacción del traslado.
export const tomarDistribucion = async (tx) => (await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(hashtextextended('ses:distribucion', 0)) AS libre`)[0].libre

export const verificarBaseActualizada = async (database, { rutaBackend }) => {
  const db = conectarBase(construirDatabaseUrl(database))
  try {
    const { pendientes } = await leerEstadoMigraciones(db, join(rutaBackend, 'prisma', 'migrations'))
    if (pendientes.length > 0) throw new ErrorTraslado(`Quedan migraciones pendientes: ${pendientes.join(', ')}.`)
    const parametros = await crearServicioParametros({ db }).verificar()
    if (!parametros.consistente) throw new ErrorTraslado(`Los parámetros no son consistentes (faltantes: ${parametros.faltantes.join(', ') || '-'}; inválidos: ${parametros.invalidos.join(', ') || '-'}).`)
  } finally {
    await db.$disconnect()
  }
}

const CAMPOS = { id: true, razonSocial: true, cuit: true, postgresDatabase: true, activa: true, instanciaId: true, mantenimientoBloqueoDesde: true, mantenimientoListoEn: true }
// La transacción sostiene el cerrojo de la empresa durante el respaldo y las migraciones: admite bases grandes.
const PLAZO_MAXIMO_MS = 4 * 60 * 60_000

export const trasladarEmpresa = async (
  { database, instanciaId, ejecutar = false, confirmaBase },
  {
    rutaBackend, env = process.env, db = prismaGlobal, version = VERSION_BACKEND, consultarInstancia = consultarEstadoInstancia,
    cli = ejecutarCLI, verificar = verificarBaseActualizada,
  } = {},
) => {
  if (!database) throw new ErrorTraslado('Indicá --database <base de la empresa>.')
  validarPostgresDatabase(database)
  const destino = String(instanciaId ?? '').toUpperCase()
  if (destino !== 'A' && destino !== 'B') throw new ErrorTraslado('Indicá la instancia destino con --instancia <A|B>.')
  if (ejecutar && confirmaBase !== database) throw new ErrorTraslado('Para ejecutar, --confirm-database debe coincidir exactamente con --database.')

  const procedimiento = async (tx, avance) => {
    const buscarFila = () => tx.sesEmpresa.findUnique({ where: { postgresDatabase: database }, select: CAMPOS })
    let empresa = await buscarFila()
    if (!empresa) throw new ErrorTraslado(`La base «${database}» no está registrada como empresa en ses_global.`)
    if (ejecutar) {
      // Desde acá no se confirma, no se cancela ni empieza otro traslado de esta empresa. Se vuelve a leer con el cerrojo tomado.
      if (!(await tomarEmpresaSinTraslado(tx, empresa.id))) throw new ErrorTraslado('Hay otro traslado u otra operación de mantenimiento en curso sobre la empresa.')
      empresa = await buscarFila()
    }
    const inactiva = empresa.activa !== true
    const filaDestino = await tx.sesInstancia.findUnique({ where: { id: destino } })
    if (inactiva && filaDestino.rol !== 'ESTABLE') throw new ErrorTraslado('La empresa está inactiva: sólo se actualiza hacia la instancia ESTABLE.')
    if (!inactiva) {
      if (empresa.instanciaId === destino) throw new ErrorTraslado(`La empresa ya está asignada a la instancia ${destino}.`)
      const { estado } = estadoMantenimiento(empresa)
      if (estado !== ESTADOS_MANTENIMIENTO.LISTO) {
        throw new ErrorTraslado(`La empresa no está confirmada para mantenimiento (estado ${estado}): anunciarlo, esperar las peticiones en curso y confirmarlo desde SES Central.`)
      }
    }
    const incorpora = !inactiva && filaDestino.rol === 'PILOTO'
    const esPiloto = filaDestino.empresaPilotoId === empresa.id
    if (incorpora) {
      const motivo = motivoNoIncorporable(filaDestino, empresa.id, version)
      if (motivo) throw new ErrorTraslado(motivo)
      if (ejecutar && !(await tomarDistribucion(tx))) throw new ErrorTraslado('Hay otra actualización hacia PILOTO en curso: la distribución es secuencial.')
    }

    // Antes de comprobar nada más: retirar la confirmación deja sin efecto cualquier habilitación pedida hasta ahora. Se confirma en ses_global
    // de inmediato (fuera de la transacción), de modo que subsiste aunque todo lo demás falle.
    if (ejecutar && !inactiva) {
      const { count } = await db.sesEmpresa.updateMany({
        where: { id: empresa.id, instanciaId: empresa.instanciaId, mantenimientoBloqueoDesde: empresa.mantenimientoBloqueoDesde, mantenimientoListoEn: empresa.mantenimientoListoEn },
        data: { mantenimientoBloqueoDesde: BLOQUEO_POR_TRASLADO, mantenimientoListoEn: null },
      })
      if (count !== 1) throw new ErrorTraslado('La empresa o su mantenimiento cambiaron: volvé a consultar su estado.')
      avance.confirmacionRetirada = true
      empresa = { ...empresa, mantenimientoBloqueoDesde: BLOQUEO_POR_TRASLADO }
      if (incorpora && esPiloto) {
        // Desde que empieza su actualización la piloto no se sustituye, termine como termine.
        const marca = await db.sesInstancia.updateMany({
          where: { id: destino, empresaPilotoId: empresa.id },
          data: { pilotoIniciadoEn: filaDestino.pilotoIniciadoEn ?? new Date(), updatedAt: new Date() },
        })
        if (marca.count !== 1) throw new ErrorTraslado('La empresa piloto cambió: volvé a consultar la distribución.')
      } else if (incorpora) {
        avance.incorporacion = destino
      }
    }

    const direcciones = leerDireccionesInstancias(env)
    // Las dos instancias tienen que estar en ejecución y tener las protecciones de traslado, sea cual sea su versión comercial.
    const exigirInstancia = async (id) => {
      if (!direcciones[id]) throw new ErrorTraslado(`Falta la dirección de la instancia ${id} (SES_INSTANCIA_${id}_URL).`)
      let estadoInstancia
      try {
        estadoInstancia = await consultarInstancia(direcciones[id])
      } catch (error) {
        throw new ErrorTraslado(`La instancia ${id} no responde (${error.cause?.code ?? error.message}): origen y destino tienen que estar en ejecución.`)
      }
      if (estadoInstancia?.ok !== true || (estadoInstancia.instancia !== undefined && estadoInstancia.instancia !== id)) {
        throw new ErrorTraslado(`La dirección de la instancia ${id} no respondió como esa instancia.`)
      }
      if (estadoInstancia.instancia !== id || !(estadoInstancia.proteccionesTraslado >= PROTECCIONES_TRASLADO)) {
        throw new ErrorTraslado(`La instancia ${id} no tiene las protecciones de traslado: actualizarla antes de trasladar.`)
      }
      return estadoInstancia
    }
    await exigirInstancia(empresa.instanciaId)
    const enEjecucion = await exigirInstancia(destino)
    if (enEjecucion.version !== version) {
      throw new ErrorTraslado(`Este comando es de la versión «${version}» y la instancia ${destino} ejecuta «${enEjecucion.version}»: ejecutarlo con la imagen de la versión destino.`)
    }

    const informe = {
      base: database, empresa: empresa.razonSocial, instanciaOrigen: empresa.instanciaId, instanciaDestino: destino, version, modo: ejecutar ? 'EXECUTE' : 'PLAN',
    }
    // La fila leída antes de retirar la confirmación: los procedimientos de actualización siguen viendo el mantenimiento confirmado.
    const buscarEmpresa = async () => ({
      id: empresa.id, razonSocial: empresa.razonSocial, cuit: empresa.cuit,
      mantenimientoBloqueoDesde: empresa.mantenimientoBloqueoDesde, mantenimientoListoEn: empresa.mantenimientoListoEn,
    })
    const mantenimiento = async (modo, argumentos) => {
      const resultado = await cli(modo, ['--database', database, ...argumentos], { rutaBackend, env, buscarEmpresa })
      if (resultado.codigoSalida !== 0) throw new ErrorTraslado(resultado.error, { respaldo: resultado.respaldo ?? informe.respaldo ?? null })
      return resultado.informe
    }

    if (!ejecutar) {
      const plan = await mantenimiento('empresa', [])
      return { ...informe, estado: 'PLAN', migracionesPendientes: plan.migracionesPendientes, parametrosFaltantes: plan.parametrosFaltantes }
    }

    const actualizacion = await mantenimiento('empresa', ['--execute', '--confirm-database', database])
    // La actualización respalda antes de modificar; sin cambios no respalda, y el traslado igualmente lo exige.
    informe.respaldo = actualizacion.respaldo ?? (await mantenimiento('respaldar', [])).respaldo
    avance.respaldo = informe.respaldo
    informe.actualizacion = actualizacion.estado
    informe.migracionesAplicadas = actualizacion.migracionesPendientes ?? []
    informe.parametrosCreados = actualizacion.parametrosCreados ?? []
    try {
      await verificar(database, { rutaBackend })
    } catch (error) {
      throw new ErrorTraslado(`La verificación de la actualización falló: ${error.message}`)
    }

    if (inactiva) {
      const movida = await tx.sesEmpresa.updateMany({ where: { id: empresa.id, activa: false, instanciaId: empresa.instanciaId, postgresDatabase: database }, data: { instanciaId: destino } })
      if (movida.count !== 1) throw new ErrorTraslado('La empresa cambió durante el procedimiento: no se trasladó.')
      return { ...informe, estado: 'TRASLADADA', siguientePaso: 'Reactivar la empresa desde SES Central.' }
    }

    const { count } = await tx.sesEmpresa.updateMany({
      where: {
        id: empresa.id, activa: true, instanciaId: empresa.instanciaId, postgresDatabase: database,
        mantenimientoBloqueoDesde: empresa.mantenimientoBloqueoDesde, mantenimientoListoEn: null,
      },
      // La confirmación vuelve junto con el cambio de instancia: ya sólo la instancia destino puede habilitar.
      data: { instanciaId: destino, mantenimientoListoEn: new Date() },
    })
    if (count !== 1) throw new ErrorTraslado('La empresa o su mantenimiento cambiaron durante el procedimiento: no se trasladó.')
    return { ...informe, estado: 'TRASLADADA', siguientePaso: 'Habilitar la empresa desde SES Central (la atiende la instancia destino).' }
  }

  const avance = {}
  try {
    return await (ejecutar ? db.$transaction((tx) => procedimiento(tx, avance), { maxWait: 10_000, timeout: PLAZO_MAXIMO_MS }) : procedimiento(db, avance))
  } catch (error) {
    error.respaldo ??= avance.respaldo
    error.confirmacionRetirada = avance.confirmacionRetirada === true
    if (avance.incorporacion) {
      // Un fallo durante la distribución suspende las incorporaciones hasta una nueva aprobación. Las ya actualizadas no se tocan.
      try {
        await db.sesInstancia.updateMany({ where: { id: avance.incorporacion }, data: { versionAprobada: null, updatedAt: new Date() } })
        error.distribucionSuspendida = true
      } catch (fallo) {
        console.error('No se pudo suspender la distribución: hacerlo con distribucionVersiones.mjs suspender.', fallo)
      }
    }
    throw error
  }
}
