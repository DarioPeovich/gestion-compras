// Administración del modelo base de Tesorería (documento 14, sección 18): Tesorerías, cuentas financieras, responsable y operadores autorizados.
// `db` es la base de la empresa del contexto autenticado; los usuarios viven en ses_global y se validan contra esa misma empresa.
import prismaGlobal from '../config/prismaGlobal.js'
import { compatible, esMedio, medioPredeterminado, mediosCompatibles, mediosHabilitados } from './mediosPago.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TIPOS_CUENTA = ['CAJA', 'BANCO']
const MONEDA = 'ARS'
const INCLUIR = { cuentas: { orderBy: { id: 'asc' }, include: { medios: true } }, operadores: { orderBy: { usuario_id: 'asc' } } }
// Cada cuenta informa los códigos de medios que admite y los que tiene habilitados.
const cuentaSalida = (c) => ({ ...c, mediosCompatibles: mediosCompatibles(c.tipo), medios: mediosHabilitados(c.tipo, c.medios) })
const salida = (t) => ({ ...t, cuentas: t.cuentas.map(cuentaSalida) })

export class TesoreriaError extends Error {
  constructor(message, status = 400, code, detalle) {
    super(message)
    this.name = 'TesoreriaError'
    this.status = status
    this.code = code
    this.detalle = detalle
  }
}

const identificador = (valor, mensaje) => {
  const numero = Number(valor)
  if (!Number.isInteger(numero) || numero <= 0 || numero > 2147483647) throw new TesoreriaError(mensaje, 404)
  return numero
}
const nombreDe = (valor) => {
  const nombre = typeof valor === 'string' ? valor.trim() : ''
  if (!nombre || nombre.length > 100) throw new TesoreriaError('El nombre es obligatorio y admite hasta 100 caracteres')
  return nombre
}
const sucursalDe = (valor) => {
  if (valor === null) return null
  if (!Number.isInteger(valor) || valor <= 0 || valor > 2147483647) throw new TesoreriaError('La sucursal debe ser un identificador válido o null')
  return valor
}

const exigirTesoreria = async (db, id) => {
  const tesoreria = await db.compras_tesorerias.findUnique({ where: { id: identificador(id, 'Tesorería no encontrada') }, include: INCLUIR })
  if (!tesoreria) throw new TesoreriaError('Tesorería no encontrada', 404)
  return salida(tesoreria)
}
const exigirCuenta = async (db, id, cuentaId) => {
  const where = { id: identificador(cuentaId, 'Cuenta no encontrada'), tesoreria_id: identificador(id, 'Tesorería no encontrada') }
  const cuenta = await db.compras_cuentas_financieras.findFirst({ where, select: { id: true, tipo: true } })
  if (!cuenta) throw new TesoreriaError('Cuenta no encontrada', 404)
  return cuenta
}

export const crearServicioTesoreria = ({ usuarios = prismaGlobal } = {}) => {
  // El mismo rechazo para un usuario inexistente, inactivo o de otra empresa: no revela usuarios ajenos.
  const usuarioDeLaEmpresa = async (usuarioId, empresaId) => {
    const valido = typeof usuarioId === 'string' && UUID.test(usuarioId)
      && await usuarios.sesUsuario.findFirst({ where: { id: usuarioId, empresaId, activo: true }, select: { id: true } })
    if (!valido) throw new TesoreriaError('El usuario no existe, está inactivo o no pertenece a la empresa')
    return valido.id
  }

  const datosTesoreria = async (datos, empresaId) => ({
    ...(datos.nombre !== undefined ? { nombre: nombreDe(datos.nombre) } : {}),
    ...(datos.sucursalId !== undefined ? { sucursal_id: sucursalDe(datos.sucursalId) } : {}),
    ...(datos.responsableUsuarioId !== undefined
      ? { responsable_usuario_id: datos.responsableUsuarioId === null ? null : await usuarioDeLaEmpresa(datos.responsableUsuarioId, empresaId) }
      : {}),
  })

  return {
    listar: async (db) => (await db.compras_tesorerias.findMany({ include: INCLUIR, orderBy: { id: 'asc' } })).map(salida),

    obtener: exigirTesoreria,

    crear: async (db, datos, empresaId) => salida(await db.compras_tesorerias.create({
      data: await datosTesoreria({ ...datos, nombre: datos.nombre ?? '' }, empresaId), include: INCLUIR,
    })),

    actualizar: async (db, id, datos, empresaId) => {
      const { id: tesoreriaId } = await exigirTesoreria(db, id)
      const cambios = await datosTesoreria(datos, empresaId)
      if (Object.keys(cambios).length === 0) throw new TesoreriaError('No se informaron cambios')
      return salida(await db.compras_tesorerias.update({ where: { id: tesoreriaId }, data: { ...cambios, updated_at: new Date() }, include: INCLUIR }))
    },

    crearCuenta: async (db, id, datos) => {
      const { id: tesoreriaId } = await exigirTesoreria(db, id)
      const nombre = nombreDe(datos.nombre)
      if (!TIPOS_CUENTA.includes(datos.tipo)) throw new TesoreriaError('El tipo de cuenta debe ser CAJA o BANCO')
      if ((datos.moneda ?? MONEDA) !== MONEDA) throw new TesoreriaError('La moneda admitida es ARS')
      return cuentaSalida(await db.compras_cuentas_financieras.create({
        data: { tesoreria_id: tesoreriaId, nombre, tipo: datos.tipo, moneda: MONEDA, medios: { create: { medio: medioPredeterminado(datos.tipo) } } },
        include: { medios: true },
      }))
    },

    // Sólo el nombre: tipo, moneda y Tesorería identifican dónde están los fondos y no cambian.
    renombrarCuenta: async (db, id, cuentaId, datos) => {
      const where = { id: identificador(cuentaId, 'Cuenta no encontrada'), tesoreria_id: identificador(id, 'Tesorería no encontrada') }
      const nombre = nombreDe(datos.nombre)
      if (['tipo', 'moneda', 'tesoreriaId'].some((campo) => datos[campo] !== undefined)) throw new TesoreriaError('De una cuenta sólo se puede cambiar el nombre')
      if (!await db.compras_cuentas_financieras.findFirst({ where, select: { id: true } })) throw new TesoreriaError('Cuenta no encontrada', 404)
      return cuentaSalida(await db.compras_cuentas_financieras.update({ where: { id: where.id }, data: { nombre, updated_at: new Date() }, include: { medios: true } }))
    },

    habilitarMedio: async (db, id, cuentaId, medio) => {
      const cuenta = await exigirCuenta(db, id, cuentaId)
      if (!esMedio(medio)) throw new TesoreriaError('El medio de pago no existe')
      if (!compatible(medio, cuenta.tipo)) throw new TesoreriaError('El medio no corresponde al tipo de cuenta')
      await db.compras_cuentas_medios_pago.createMany({ data: [{ cuenta_id: cuenta.id, medio }], skipDuplicates: true })
      return exigirTesoreria(db, id)
    },

    deshabilitarMedio: async (db, id, cuentaId, medio) => {
      const cuenta = await exigirCuenta(db, id, cuentaId)
      const { count } = await db.compras_cuentas_medios_pago.deleteMany({ where: { cuenta_id: cuenta.id, medio } })
      if (count === 0) throw new TesoreriaError('El medio no está habilitado en la cuenta', 404)
      return exigirTesoreria(db, id)
    },

    autorizar: async (db, id, usuarioId, empresaId) => {
      const { id: tesoreriaId } = await exigirTesoreria(db, id)
      const usuario = await usuarioDeLaEmpresa(usuarioId, empresaId)
      await db.compras_tesorerias_operadores.createMany({ data: [{ tesoreria_id: tesoreriaId, usuario_id: usuario }], skipDuplicates: true })
      return exigirTesoreria(db, tesoreriaId)
    },

    // Revocar no exige que el usuario siga activo.
    revocar: async (db, id, usuarioId) => {
      const { id: tesoreriaId } = await exigirTesoreria(db, id)
      if (typeof usuarioId !== 'string' || !UUID.test(usuarioId)) throw new TesoreriaError('Autorización no encontrada', 404)
      const { count } = await db.compras_tesorerias_operadores.deleteMany({ where: { tesoreria_id: tesoreriaId, usuario_id: usuarioId } })
      if (count === 0) throw new TesoreriaError('Autorización no encontrada', 404)
      return exigirTesoreria(db, tesoreriaId)
    },
  }
}
