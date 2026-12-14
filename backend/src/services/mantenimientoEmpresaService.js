// Mantenimiento por empresa (documento 10, secciones 7, 8 y 19). General para cualquier módulo: no clasifica operaciones ni controla pantallas.
//
// - El estado vive en ses_empresas (sobrevive a un reinicio): sin mantenimiento, AVISO, BLOQUEADO y LISTO.
// - Las peticiones en curso se registran EN MEMORIA, por proceso (hay una sola instancia de Node). El registro de cada petición es anterior a la
//   evaluación del estado: toda petición admitida antes del bloqueo está registrada cuando el Supervisor comprueba que no queda ninguna.
// - Una petición termina cuando el backend RESPONDE (res.end), no cuando se corta la conexión: el manejador sigue trabajando aunque el cliente se
//   haya ido. Sólo una respuesta ya iniciada que se transmite (descarga) termina también al cerrarse la conexión.
import prismaGlobal from '../config/prismaGlobal.js'
import { desconectarPrismaEmpresa, obtenerPrismaEmpresa } from '../config/prismaEmpresaManager.js'

export const AVISOS_MINUTOS = Object.freeze([5, 10])
export const CODIGO_MANTENIMIENTO = 'EMPRESA_EN_MANTENIMIENTO'
export const ESTADOS_MANTENIMIENTO = Object.freeze({ NINGUNO: 'NINGUNO', AVISO: 'AVISO', BLOQUEADO: 'BLOQUEADO', LISTO: 'LISTO' })
export const MENSAJE_EN_MANTENIMIENTO = 'La empresa está en mantenimiento. Intentá nuevamente cuando el Supervisor lo informe.'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export class MantenimientoError extends Error {
  constructor(message, status = 409, { code = 'MANTENIMIENTO_NO_PERMITIDO', detalle } = {}) {
    super(message)
    this.name = 'MantenimientoError'
    this.status = status
    this.code = code
    this.detalle = detalle
  }
}

export const errorEnMantenimiento = (status = 503) => new MantenimientoError(MENSAJE_EN_MANTENIMIENTO, status, { code: CODIGO_MANTENIMIENTO })

export const estadoMantenimiento = (empresa, ahora = new Date()) => {
  const desde = empresa?.mantenimientoBloqueoDesde
  if (desde == null) return { estado: ESTADOS_MANTENIMIENTO.NINGUNO, segundosRestantes: null }
  const restante = new Date(desde).getTime() - ahora.getTime()
  if (restante > 0) return { estado: ESTADOS_MANTENIMIENTO.AVISO, segundosRestantes: Math.ceil(restante / 1000) }
  return { estado: empresa.mantenimientoListoEn == null ? ESTADOS_MANTENIMIENTO.BLOQUEADO : ESTADOS_MANTENIMIENTO.LISTO, segundosRestantes: 0 }
}

export const bloqueaPeticiones = (empresa, ahora = new Date()) => {
  const { estado } = estadoMantenimiento(empresa, ahora)
  return estado === ESTADOS_MANTENIMIENTO.BLOQUEADO || estado === ESTADOS_MANTENIMIENTO.LISTO
}

export const crearRegistroPeticiones = ({ ahora = () => new Date() } = {}) => {
  const porEmpresa = new Map()
  const REGISTRO = Symbol('peticionEnCurso')

  const registrar = (req, res, empresaId) => {
    if (req[REGISTRO]) return req[REGISTRO]
    const peticiones = porEmpresa.get(empresaId) ?? new Set()
    porEmpresa.set(empresaId, peticiones)
    const peticion = {
      usuarioId: req.auth?.usuarioId ?? null,
      login: req.auth?.login ?? null,
      nombre: [req.auth?.nombre, req.auth?.apellido].filter(Boolean).join(' ') || null,
      metodo: req.method,
      ruta: String(req.originalUrl ?? '').split('?')[0],
      inicio: ahora(),
    }
    peticiones.add(peticion)
    const liberar = () => { peticiones.delete(peticion) }
    req[REGISTRO] = liberar

    if (typeof res?.end === 'function') {
      const finalizar = res.end
      res.end = function end(...args) {
        liberar()
        return finalizar.apply(this, args)
      }
      res.once?.('close', () => { if (res.headersSent) liberar() })
    }
    return liberar
  }

  const contar = (empresaId) => porEmpresa.get(empresaId)?.size ?? 0

  const listar = (empresaId) => {
    const actual = ahora().getTime()
    return [...(porEmpresa.get(empresaId) ?? [])]
      .map(({ inicio, ...peticion }) => ({ ...peticion, inicio: inicio.toISOString(), segundos: Math.floor((actual - inicio.getTime()) / 1000) }))
      .sort((a, b) => b.segundos - a.segundos)
  }

  return { registrar, contar, listar }
}

export const registroPeticiones = crearRegistroPeticiones()

const CAMPOS = { id: true, razonSocial: true, postgresDatabase: true, activa: true, mantenimientoBloqueoDesde: true, mantenimientoListoEn: true }

export const crearServicioMantenimiento = ({
  db = prismaGlobal,
  registro = registroPeticiones,
  obtenerPrisma = obtenerPrismaEmpresa,
  desconectar = desconectarPrismaEmpresa,
  ahora = () => new Date(),
} = {}) => {
  const buscar = async (empresaId) => {
    if (typeof empresaId !== 'string' || !UUID.test(empresaId)) throw new MantenimientoError('Empresa no encontrada', 404)
    const empresa = await db.sesEmpresa.findUnique({ where: { id: empresaId }, select: CAMPOS })
    if (!empresa) throw new MantenimientoError('Empresa no encontrada', 404)
    return empresa
  }

  const validarAviso = (avisoMinutos) => {
    if (!AVISOS_MINUTOS.includes(avisoMinutos)) throw new MantenimientoError('El aviso debe ser de 5 o 10 minutos', 400)
    return new Date(ahora().getTime() + avisoMinutos * 60_000)
  }

  // Las peticiones sólo se informan de una empresa en mantenimiento: no hay observación permanente de la actividad de los operadores.
  const vista = (empresa) => {
    const { estado, segundosRestantes } = estadoMantenimiento(empresa, ahora())
    return {
      empresaId: empresa.id,
      razonSocial: empresa.razonSocial,
      activa: empresa.activa,
      estado,
      segundosRestantes,
      listoEn: empresa.mantenimientoListoEn ?? null,
      peticiones: estado === ESTADOS_MANTENIMIENTO.NINGUNO ? [] : registro.listar(empresa.id),
    }
  }

  const consultar = async (empresaId) => vista(await buscar(empresaId))

  const listar = async () => (await db.sesEmpresa.findMany({ select: CAMPOS, orderBy: { razonSocial: 'asc' } })).map(vista)

  const anunciar = async (empresaId, { avisoMinutos } = {}) => {
    const bloqueoDesde = validarAviso(avisoMinutos)
    const empresa = await buscar(empresaId)
    if (empresa.activa !== true) throw new MantenimientoError('La empresa está inactiva')
    const { count } = await db.sesEmpresa.updateMany({
      where: { id: empresa.id, mantenimientoBloqueoDesde: null },
      data: { mantenimientoBloqueoDesde: bloqueoDesde, mantenimientoListoEn: null },
    })
    if (count !== 1) throw new MantenimientoError('La empresa ya tiene un mantenimiento anunciado')
    return consultar(empresa.id)
  }

  // Cambio de versión con una sola instancia: el mantenimiento alcanza a todas las empresas activas (las ya anunciadas conservan su hora).
  const anunciarTodas = async ({ avisoMinutos } = {}) => {
    const bloqueoDesde = validarAviso(avisoMinutos)
    const { count } = await db.sesEmpresa.updateMany({
      where: { activa: true, mantenimientoBloqueoDesde: null },
      data: { mantenimientoBloqueoDesde: bloqueoDesde, mantenimientoListoEn: null },
    })
    return { anunciadas: count, empresas: await listar() }
  }

  const confirmar = async (empresaId) => {
    const empresa = await buscar(empresaId)
    const { estado } = estadoMantenimiento(empresa, ahora())
    if (estado === ESTADOS_MANTENIMIENTO.NINGUNO) throw new MantenimientoError('La empresa no tiene un mantenimiento anunciado')
    if (estado === ESTADOS_MANTENIMIENTO.AVISO) throw new MantenimientoError('El plazo de aviso todavía no venció')
    if (registro.contar(empresa.id) > 0) {
      throw new MantenimientoError('Hay peticiones en ejecución: la empresa todavía no está disponible para mantenimiento', 409, {
        code: 'PETICIONES_EN_CURSO', detalle: { peticiones: registro.listar(empresa.id) },
      })
    }
    // Con la empresa bloqueada no entran peticiones nuevas: se liberan sus conexiones para que los scripts puedan operar la base.
    await desconectar(empresa.postgresDatabase)
    const { count } = await db.sesEmpresa.updateMany({
      where: { id: empresa.id, mantenimientoBloqueoDesde: empresa.mantenimientoBloqueoDesde },
      data: { mantenimientoListoEn: ahora() },
    })
    if (count !== 1) throw new MantenimientoError('El mantenimiento cambió mientras se confirmaba: volvé a consultar su estado')
    return consultar(empresa.id)
  }

  // Cancelar: sólo antes de confirmar. No cierra sesiones ni toca reservas.
  const cancelar = async (empresaId) => {
    const empresa = await buscar(empresaId)
    const { count } = await db.sesEmpresa.updateMany({
      where: { id: empresa.id, mantenimientoBloqueoDesde: { not: null }, mantenimientoListoEn: null },
      data: { mantenimientoBloqueoDesde: null },
    })
    if (count !== 1) {
      throw new MantenimientoError(empresa.mantenimientoListoEn == null
        ? 'La empresa no tiene un mantenimiento anunciado'
        : 'El mantenimiento ya fue confirmado: corresponde habilitar la empresa')
    }
    return consultar(empresa.id)
  }

  // Habilitar: libera las reservas de factura y revoca las sesiones de la empresa. Si las reservas no se pueden liberar, sigue bloqueada.
  // Todo ocurre con la fila de la empresa tomada: la primera operación exige que el ciclo siga siendo el leído, así que una segunda habilitación
  // espera, no encuentra el ciclo y no toca nada. Hasta confirmar la transacción la empresa continúa bloqueada y no admite un anuncio nuevo.
  const habilitar = async (empresaId) => {
    const empresa = await buscar(empresaId)
    if (empresa.mantenimientoListoEn == null) throw new MantenimientoError('Sólo se habilita una empresa confirmada para mantenimiento')
    const resultado = await db.$transaction(async (tx) => {
      const { count } = await tx.sesEmpresa.updateMany({
        where: { id: empresa.id, mantenimientoBloqueoDesde: empresa.mantenimientoBloqueoDesde, mantenimientoListoEn: empresa.mantenimientoListoEn },
        data: { mantenimientoBloqueoDesde: null, mantenimientoListoEn: null },
      })
      if (count !== 1) throw new MantenimientoError('La empresa ya fue habilitada o su mantenimiento cambió: volvé a consultar su estado')
      // Corte tomado del reloj de la base de la empresa (el mismo que fecha las reservas): aunque el borrado se demorara, no alcanza reservas
      // posteriores. La revocación va antes del borrado para que éste no se ejecute si la transacción ya venció.
      const prismaEmpresa = obtenerPrisma(empresa.postgresDatabase)
      const [{ corte }] = await prismaEmpresa.$queryRaw`SELECT clock_timestamp() AS corte`
      const { count: sesionesRevocadas } = await tx.sesSesion.updateMany({ where: { empresaId: empresa.id, revokedAt: null }, data: { revokedAt: ahora() } })
      const { count: reservasLiberadas } = await prismaEmpresa.compras_reservas_documento.deleteMany({ where: { adquirida_en: { lte: corte } } })
      return { sesionesRevocadas, reservasLiberadas }
    }, { maxWait: 10_000, timeout: 30_000 })
    return { ...(await consultar(empresa.id)), ...resultado }
  }

  return { listar, consultar, anunciar, anunciarTodas, confirmar, cancelar, habilitar }
}
