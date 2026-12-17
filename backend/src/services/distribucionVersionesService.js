import { leerDireccionesInstancias } from '../central/instancias.js'
import prismaGlobal from '../config/prismaGlobal.js'
import { VERSION_BACKEND } from '../config/versionBackend.js'
import { estadoMantenimiento, ESTADOS_MANTENIMIENTO } from './mantenimientoEmpresaService.js'
import { consultarEstadoInstancia, motivoNoIncorporable, tomarDistribucion, trasladarEmpresa, verificarBaseActualizada } from './trasladoEmpresaService.js'

// Ciclo de distribución de una versión comercial (documento 10, sección 20.9, 4B). Todo el estado vive en ses_instancias: versión registrada,
// versión aprobada, empresa piloto y roles. No actualiza empresas por su cuenta: la distribución encadena trasladarEmpresa, de a una.
// Sin `ejecutar`, cada operación hace las mismas comprobaciones y sólo informa.
export class ErrorDistribucion extends Error {}

const CAMPOS_EMPRESA = { id: true, razonSocial: true, postgresDatabase: true, activa: true, instanciaId: true, mantenimientoBloqueoDesde: true, mantenimientoListoEn: true }
const listarEmpresas = (db) => db.sesEmpresa.findMany({ select: CAMPOS_EMPRESA, orderBy: { razonSocial: 'asc' } })

const leerInstancias = async (db) => {
  const filas = await db.sesInstancia.findMany({ orderBy: { id: 'asc' } })
  const piloto = filas.find((f) => f.rol === 'PILOTO')
  const estable = filas.find((f) => f.rol === 'ESTABLE')
  if (!piloto || !estable) throw new ErrorDistribucion('ses_instancias debe tener una instancia ESTABLE y una PILOTO.')
  return { filas, piloto, estable }
}

// La versión que la instancia está ejecutando ahora, informada por ella misma.
const versionEnEjecucion = async (id, { env, consultarInstancia }) => {
  const direccion = leerDireccionesInstancias(env)[id]
  if (!direccion) throw new ErrorDistribucion(`Falta la dirección de la instancia ${id} (SES_INSTANCIA_${id}_URL).`)
  let estado
  try {
    estado = await consultarInstancia(direccion)
  } catch (error) {
    throw new ErrorDistribucion(`La instancia ${id} no responde (${error.cause?.code ?? error.message}).`)
  }
  if (estado?.ok !== true || estado.instancia !== id || !estado.version) throw new ErrorDistribucion(`La dirección de la instancia ${id} no respondió como esa instancia.`)
  return estado.version
}

// La versión PILOTO registrada tiene que ser la que se ejecuta y la de este comando (sus migraciones son las que se verifican).
const exigirVersionPiloto = async (piloto, { env, consultarInstancia, version }) => {
  const enEjecucion = await versionEnEjecucion(piloto.id, { env, consultarInstancia })
  if (piloto.version !== enEjecucion) throw new ErrorDistribucion(`La instancia ${piloto.id} ejecuta «${enEjecucion}» y está registrada «${piloto.version ?? '-'}»: registrar las versiones.`)
  if (version !== enEjecucion) throw new ErrorDistribucion(`Este comando es de la versión «${version}»: ejecutarlo con la imagen de la versión PILOTO («${enEjecucion}»).`)
}

export const consultarDistribucion = async ({ db = prismaGlobal } = {}) => {
  const { filas } = await leerInstancias(db)
  const empresas = await listarEmpresas(db)
  return {
    instancias: filas.map(({ id, rol, version, versionAprobada, empresaPilotoId, pilotoIniciadoEn }) => ({ id, rol, version, versionAprobada, empresaPilotoId, pilotoIniciadoEn })),
    empresas: empresas.map((e) => ({ id: e.id, razonSocial: e.razonSocial, activa: e.activa, instanciaId: e.instanciaId, mantenimiento: estadoMantenimiento(e).estado })),
  }
}

export const registrarVersiones = async ({ instanciaId, ejecutar = false } = {}, { env = process.env, db = prismaGlobal, consultarInstancia = consultarEstadoInstancia } = {}) => {
  const { filas } = await leerInstancias(db)
  const pedida = instanciaId == null ? null : String(instanciaId).toUpperCase()
  const elegidas = filas.filter((f) => pedida == null || f.id === pedida)
  if (elegidas.length === 0) throw new ErrorDistribucion('La instancia debe ser A o B (--instancia).')
  const cambios = []
  for (const fila of elegidas) {
    const version = await versionEnEjecucion(fila.id, { env, consultarInstancia })
    cambios.push({ instanciaId: fila.id, rol: fila.rol, anterior: fila.version, version, aprobacionRetirada: version !== fila.version && fila.versionAprobada != null })
  }
  if (ejecutar) {
    await db.$transaction(cambios.filter((c) => c.version !== c.anterior).map((c) => db.sesInstancia.update({
      // Una versión distinta (por ejemplo, corregida) necesita su propia aprobación.
      where: { id: c.instanciaId }, data: { version: c.version, versionAprobada: null, updatedAt: new Date() },
    })))
  }
  return { modo: ejecutar ? 'EXECUTE' : 'PLAN', instancias: cambios }
}

export const seleccionarPiloto = async ({ empresaId, ejecutar = false }, { db = prismaGlobal } = {}) => {
  const { piloto, estable } = await leerInstancias(db)
  const empresa = (await listarEmpresas(db)).find((e) => e.id === empresaId)
  if (!empresa) throw new ErrorDistribucion('Empresa no encontrada (--empresa <id>).')
  const informe = { modo: ejecutar ? 'EXECUTE' : 'PLAN', instanciaPiloto: piloto.id, empresaPiloto: empresa.razonSocial }
  if (piloto.empresaPilotoId === empresa.id) return informe
  if (piloto.pilotoIniciadoEn != null) throw new ErrorDistribucion('La actualización de la empresa piloto ya empezó: no se puede sustituir.')
  if (!empresa.activa) throw new ErrorDistribucion('La empresa piloto tiene que estar activa.')
  if (empresa.instanciaId !== estable.id) throw new ErrorDistribucion(`La empresa piloto se elige entre las de la instancia ESTABLE (${estable.id}).`)
  if (ejecutar) {
    const { count } = await db.sesInstancia.updateMany({ where: { id: piloto.id, pilotoIniciadoEn: null }, data: { empresaPilotoId: empresa.id, updatedAt: new Date() } })
    if (count !== 1) throw new ErrorDistribucion('La distribución cambió: volvé a consultarla.')
  }
  return informe
}

export const aprobarVersion = async (
  { version: pedida, ejecutar = false },
  { rutaBackend, env = process.env, db = prismaGlobal, version = VERSION_BACKEND, consultarInstancia = consultarEstadoInstancia, verificar = verificarBaseActualizada } = {},
) => {
  const { piloto } = await leerInstancias(db)
  if (!pedida || pedida !== piloto.version) throw new ErrorDistribucion(`Indicar con --version la versión exacta registrada en PILOTO («${piloto.version ?? '-'}»).`)
  await exigirVersionPiloto(piloto, { env, consultarInstancia, version })
  const empresa = (await listarEmpresas(db)).find((e) => e.id === piloto.empresaPilotoId)
  if (!empresa || !empresa.activa || empresa.instanciaId !== piloto.id || empresa.mantenimientoBloqueoDesde != null) {
    throw new ErrorDistribucion('Para aprobar, la empresa piloto tiene que estar actualizada en PILOTO, activa y habilitada.')
  }
  await verificar(empresa.postgresDatabase, { rutaBackend })
  if (ejecutar) {
    const { count } = await db.sesInstancia.updateMany({ where: { id: piloto.id, version: pedida, rol: 'PILOTO' }, data: { versionAprobada: pedida, updatedAt: new Date() } })
    if (count !== 1) throw new ErrorDistribucion('La distribución cambió: volvé a consultarla.')
  }
  return { modo: ejecutar ? 'EXECUTE' : 'PLAN', instanciaPiloto: piloto.id, versionAprobada: pedida }
}

export const suspenderDistribucion = async ({ ejecutar = false } = {}, { db = prismaGlobal } = {}) => {
  const { piloto } = await leerInstancias(db)
  if (ejecutar) await db.sesInstancia.update({ where: { id: piloto.id }, data: { versionAprobada: null, updatedAt: new Date() } })
  return { modo: ejecutar ? 'EXECUTE' : 'PLAN', instanciaPiloto: piloto.id, versionQueEstabaAprobada: piloto.versionAprobada }
}

// Empresas elegidas (--empresa, en el orden pedido) o todas las activas que falten, una por vez. Antes de tocar ninguna se exige que todas estén
// confirmadas para mantenimiento y puedan incorporarse. Ante el primer fallo se interrumpe; las ya trasladadas quedan como están.
export const distribuir = async (
  { empresaIds = [], todas = false, ejecutar = false },
  { rutaBackend, env = process.env, db = prismaGlobal, version = VERSION_BACKEND, trasladar = trasladarEmpresa, ...dependencias } = {},
) => {
  if (todas === (empresaIds.length > 0)) throw new ErrorDistribucion('Indicar --empresa <id> (una o varias) o --todas.')
  const { piloto } = await leerInstancias(db)
  const empresas = await listarEmpresas(db)
  const elegidas = todas
    ? empresas.filter((e) => e.activa && e.instanciaId !== piloto.id)
    : [...new Set(empresaIds)].map((id) => {
      const empresa = empresas.find((e) => e.id === id)
      if (!empresa) throw new ErrorDistribucion(`Empresa no encontrada: ${id}`)
      return empresa
    })
  if (elegidas.length === 0) throw new ErrorDistribucion('No queda ninguna empresa activa por distribuir.')
  const impedimentos = elegidas.flatMap((e) => {
    if (!e.activa) return [`${e.razonSocial}: está inactiva (queda fuera de la distribución)`]
    if (e.instanciaId === piloto.id) return [`${e.razonSocial}: ya está en PILOTO`]
    const { estado } = estadoMantenimiento(e)
    if (estado !== ESTADOS_MANTENIMIENTO.LISTO) return [`${e.razonSocial}: no está confirmada para mantenimiento (${estado})`]
    const motivo = motivoNoIncorporable(piloto, e.id, version)
    return motivo ? [`${e.razonSocial}: ${motivo}`] : []
  })
  if (impedimentos.length > 0) throw new ErrorDistribucion(`No se actualizó ninguna empresa.\n${impedimentos.join('\n')}`)

  const informe = { modo: ejecutar ? 'EXECUTE' : 'PLAN', instanciaDestino: piloto.id, version, trasladadas: [], pendientes: elegidas.map((e) => e.razonSocial) }
  if (!ejecutar) return { ...informe, estado: 'PLAN' }
  for (const empresa of elegidas) {
    try {
      const { respaldo } = await trasladar(
        { database: empresa.postgresDatabase, instanciaId: piloto.id, ejecutar: true, confirmaBase: empresa.postgresDatabase },
        { rutaBackend, env, db, version, ...dependencias },
      )
      informe.pendientes.shift()
      informe.trasladadas.push({ empresa: empresa.razonSocial, respaldo })
    } catch (error) {
      informe.pendientes.shift()
      return {
        ...informe, estado: 'INTERRUMPIDA', distribucionSuspendida: error.distribucionSuspendida === true,
        fallida: { empresa: empresa.razonSocial, error: error.message, respaldo: error.respaldo ?? null },
      }
    }
  }
  return { ...informe, estado: 'COMPLETA', siguientePaso: 'Habilitar desde SES Central las empresas trasladadas.' }
}

// PILOTO pasa a ser ESTABLE y la anterior queda como PILOTO, disponible para la próxima versión. No reinstala ni mueve empresas.
export const promover = async (
  { ejecutar = false } = {},
  { rutaBackend, env = process.env, db = prismaGlobal, version = VERSION_BACKEND, consultarInstancia = consultarEstadoInstancia, verificar = verificarBaseActualizada } = {},
) => {
  const procedimiento = async (tx) => {
    if (ejecutar && !(await tomarDistribucion(tx))) throw new ErrorDistribucion('Hay una actualización hacia PILOTO en curso.')
    const { piloto, estable } = await leerInstancias(tx)
    await exigirVersionPiloto(piloto, { env, consultarInstancia, version })
    if (piloto.versionAprobada !== piloto.version) throw new ErrorDistribucion('La versión PILOTO no está aprobada para distribución.')
    const activas = (await listarEmpresas(tx)).filter((e) => e.activa)
    const impedimentos = []
    for (const empresa of activas) {
      if (empresa.instanciaId !== piloto.id) impedimentos.push(`${empresa.razonSocial}: todavía está en ${empresa.instanciaId}`)
      else if (empresa.mantenimientoBloqueoDesde != null) impedimentos.push(`${empresa.razonSocial}: sigue en mantenimiento`)
      else {
        try {
          await verificar(empresa.postgresDatabase, { rutaBackend })
        } catch (error) {
          impedimentos.push(`${empresa.razonSocial}: ${error.message}`)
        }
      }
    }
    if (impedimentos.length > 0) throw new ErrorDistribucion(`No se promovió la versión.\n${impedimentos.join('\n')}`)
    if (ejecutar) {
      const limpio = { versionAprobada: null, empresaPilotoId: null, pilotoIniciadoEn: null, updatedAt: new Date() }
      await tx.sesInstancia.update({ where: { id: piloto.id }, data: { ...limpio, rol: 'ESTABLE' } })
      await tx.sesInstancia.update({ where: { id: estable.id }, data: { ...limpio, rol: 'PILOTO' } })
    }
    return { modo: ejecutar ? 'EXECUTE' : 'PLAN', version, estable: piloto.id, piloto: estable.id, empresasActivasVerificadas: activas.length }
  }
  return ejecutar ? db.$transaction(procedimiento, { maxWait: 10_000, timeout: 30 * 60_000 }) : procedimiento(db)
}
