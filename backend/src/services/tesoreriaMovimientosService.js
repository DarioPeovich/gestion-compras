// Movimientos de Tesorería (documento 14, sección 19). El saldo se calcula desde los movimientos, que nunca se modifican: se corrige con
// movimientos inversos o compensatorios. Cada acto es una transacción READ COMMITTED que reserva la identidad de la operación, bloquea (la
// transferencia primero y después las cuentas en orden de id) y recién entonces comprueba estado, fechas y saldo.
import { Prisma } from '@prisma/client'

import prismaGlobal from '../config/prismaGlobal.js'
import { mediosHabilitados } from './mediosPago.js'
import { TesoreriaError } from './tesoreriaAdministracionService.js'

const { Decimal } = Prisma
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const IMPORTE = /^\d{1,13}(\.\d{1,2})?$/
const SALDO = /^-?\d{1,13}(\.\d{1,2})?$/
const CERO = new Decimal(0)
const TRANSACCION = { isolationLevel: 'ReadCommitted', maxWait: 10_000, timeout: 20_000 }

export const rechazo = (mensaje, code, status = 409, detalle) => new TesoreriaError(mensaje, status, code, detalle)
export const invalido = (mensaje) => new TesoreriaError(mensaje, 400, 'DATO_INVALIDO')

// ── Entrada ────────────────────────────────────────────────────────────────
export const numeroId = (valor, mensaje) => {
  const numero = Number(valor)
  if (!Number.isInteger(numero) || numero <= 0 || numero > 2147483647) throw rechazo(mensaje, 'NO_ENCONTRADO', 404)
  return numero
}
export const identidadDe = (valor) => {
  if (typeof valor !== 'string' || !UUID.test(valor)) throw invalido('La identidad de la operación (operacionId) debe ser un UUID')
  return valor.toLowerCase()
}
const decimalDe = (valor, patron, mensaje) => {
  const texto = typeof valor === 'number' || typeof valor === 'string' ? String(valor).trim() : ''
  if (!patron.test(texto)) throw invalido(mensaje)
  return new Decimal(texto)
}
export const importeDe = (valor) => {
  const importe = decimalDe(valor, IMPORTE, 'El importe debe ser positivo, con hasta dos decimales')
  if (importe.isZero()) throw invalido('El importe debe ser positivo, con hasta dos decimales')
  return importe
}
const saldoDe = (valor) => decimalDe(valor, SALDO, 'El saldo debe ser un importe con hasta dos decimales')
export const textoDe = (valor, mensaje) => {
  const texto = typeof valor === 'string' ? valor.trim() : ''
  if (!texto || texto.length > 250) throw invalido(mensaje)
  return texto
}
const hoy = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const diaDe = (fecha) => fecha.toISOString().slice(0, 10)
export const fechaDe = (valor) => {
  const fecha = typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor) ? new Date(`${valor}T00:00:00Z`) : null
  if (!fecha || Number.isNaN(fecha.getTime()) || diaDe(fecha) !== valor) throw invalido('La fecha efectiva debe tener el formato AAAA-MM-DD')
  if (valor > hoy()) throw invalido('La fecha efectiva no puede ser futura')
  return valor
}
export const comoDate = (dia) => new Date(`${dia}T00:00:00Z`)

// ── Lectura de movimientos ─────────────────────────────────────────────────
const conSigno = (movimiento) => (movimiento.sentido === 'ENTRADA' ? movimiento.importe : movimiento.importe.negated())
const sentidoDe = (saldo) => (saldo.isNegative() && !saldo.isZero() ? 'SALIDA' : 'ENTRADA')
const inverso = (sentido) => (sentido === 'ENTRADA' ? 'SALIDA' : 'ENTRADA')
const sinReversion = { correcciones: { none: { clase: 'REVERSION' } } }
// Las aperturas reemplazadas antes de operar y sus reversiones no cuentan como operación ni fijan la fecha mínima.
const APERTURA_ANULADA = [
  { clase: 'SALDO_INICIAL', correcciones: { some: { clase: 'REVERSION' } } },
  { clase: 'REVERSION', movimiento_original: { is: { clase: 'SALDO_INICIAL' } } },
]

const saldoCuenta = async (db, cuentaId) => {
  const grupos = await db.compras_tesoreria_movimientos.groupBy({ by: ['sentido'], where: { cuenta_id: cuentaId }, _sum: { importe: true } })
  return grupos.reduce((saldo, g) => (g.sentido === 'ENTRADA' ? saldo.plus(g._sum.importe) : saldo.minus(g._sum.importe)), CERO)
}
const aperturaVigente = (db, cuentaId) => db.compras_tesoreria_movimientos.findFirst({ where: { cuenta_id: cuentaId, clase: 'SALDO_INICIAL', ...sinReversion } })

export const exigirAbierta = async (tx, cuenta) => {
  if (!await aperturaVigente(tx, cuenta.id)) throw rechazo(`La cuenta ${cuenta.id} no tiene saldo inicial registrado`, 'CUENTA_SIN_APERTURA')
}
// Sin inserciones anteriores al último movimiento efectivo (la apertura vigente es el primero).
export const exigirFecha = async (tx, cuenta, fecha) => {
  const { _max } = await tx.compras_tesoreria_movimientos.aggregate({ where: { cuenta_id: cuenta.id, NOT: { OR: APERTURA_ANULADA } }, _max: { fecha_efectiva: true } })
  if (_max.fecha_efectiva && fecha < diaDe(_max.fecha_efectiva)) {
    throw rechazo(`La fecha efectiva no puede ser anterior al último movimiento de la cuenta (${diaDe(_max.fecha_efectiva)})`, 'FECHA_ANTERIOR')
  }
}
// Caja: nunca queda negativa. Banco: requiere confirmación expresa. Se llama con la cuenta ya bloqueada.
const exigirFondos = (cuenta, resultante, confirmado) => {
  if (!resultante.isNegative() || resultante.isZero()) return
  if (cuenta.tipo === 'CAJA') throw rechazo('La caja no tiene saldo suficiente', 'SALDO_INSUFICIENTE', 409, { cuentaId: cuenta.id })
  if (confirmado !== true) {
    throw rechazo('La cuenta bancaria quedará con saldo negativo: se requiere confirmación', 'CONFIRMAR_SALDO_NEGATIVO', 409, { cuentaId: cuenta.id, saldoResultante: resultante.toFixed(2) })
  }
}
export const exigirSalida = async (tx, cuenta, importe, confirmado) => exigirFondos(cuenta, (await saldoCuenta(tx, cuenta.id)).minus(importe), confirmado)

// ── Bloqueos ───────────────────────────────────────────────────────────────
// Devuelve las cuentas en el orden pedido, bloqueadas en orden de id.
export const bloquearCuentas = async (tx, ids) => {
  const porId = new Map()
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) {
    const [cuenta] = await tx.$queryRaw`SELECT id, tesoreria_id, tipo FROM compras_cuentas_financieras WHERE id = ${id} FOR UPDATE`
    if (!cuenta) throw rechazo('Cuenta no encontrada', 'NO_ENCONTRADO', 404)
    porId.set(id, cuenta)
  }
  return ids.map((id) => porId.get(id))
}
const bloquearTransferencia = async (tx, id) => {
  await tx.$queryRaw`SELECT id FROM compras_tesoreria_transferencias WHERE id = ${id} FOR UPDATE`
  const transferencia = await tx.compras_tesoreria_transferencias.findUnique({ where: { id } })
  if (!transferencia) throw rechazo('Transferencia no encontrada', 'NO_ENCONTRADO', 404)
  return transferencia
}

// ── Salida ─────────────────────────────────────────────────────────────────
const movimientoSalida = (m) => ({
  id: m.id, cuentaId: m.cuenta_id, clase: m.clase, sentido: m.sentido, importe: m.importe.toFixed(2), fecha: diaDe(m.fecha_efectiva),
  concepto: m.concepto, usuarioId: m.usuario_id, transferenciaId: m.transferencia_id, movimientoOriginalId: m.movimiento_original_id,
  ...(m.pago_id ? { ordenPagoId: m.pago_id } : {}),
  ...(m.pago_medio_id ? { pagoMedioId: m.pago_medio_id } : {}),
})
const transferenciaSalida = (t) => ({
  id: t.id, origenId: t.origen_id, destinoId: t.destino_id, importe: t.importe.toFixed(2), estado: t.estado, concepto: t.concepto,
  envioFecha: diaDe(t.envio_fecha), envioUsuarioId: t.envio_usuario_id,
  cierreFecha: t.cierre_fecha && diaDe(t.cierre_fecha), cierreUsuarioId: t.cierre_usuario_id,
  reversionFecha: t.reversion_fecha && diaDe(t.reversion_fecha), reversionUsuarioId: t.reversion_usuario_id, reversionMotivo: t.reversion_motivo,
})

// Identidad estable, permisos y transacción compartidos por todo acto que mueve fondos (también la Orden de Pago).
export const crearNucleoTesoreria = ({ usuarios = prismaGlobal } = {}) => {
  const usuarioActivo = async (usuarioId, empresaId) =>
    Boolean(usuarioId && await usuarios.sesUsuario.findFirst({ where: { id: usuarioId, empresaId, activo: true }, select: { id: true } }))

  const exigirOperador = async (usuarioId, empresaId) => {
    if (!await usuarioActivo(usuarioId, empresaId)) throw rechazo('El usuario no puede operar Tesorería', 'SIN_AUTORIZACION', 403)
  }

  // Operador activo y autorizado en cada Tesorería involucrada. Devuelve las Tesorerías comprobadas.
  const exigirAutorizacion = async (tx, cuentas, { usuarioId, empresaId }) => {
    await exigirOperador(usuarioId, empresaId)
    const tesorerias = []
    for (const tesoreriaId of new Set(cuentas.map((c) => c.tesoreria_id))) {
      const tesoreria = await tx.compras_tesorerias.findUnique({
        where: { id: tesoreriaId }, select: { responsable_usuario_id: true, operadores: { where: { usuario_id: usuarioId } } },
      })
      if (tesoreria.operadores.length === 0) throw rechazo('El usuario no está autorizado en la Tesorería de la cuenta', 'SIN_AUTORIZACION', 403)
      tesorerias.push(tesoreria)
    }
    return tesorerias
  }
  // Para ejecutar un acto, además, cada Tesorería necesita un responsable activo.
  const exigirAcceso = async (tx, cuentas, contexto) => {
    for (const { responsable_usuario_id: responsable } of await exigirAutorizacion(tx, cuentas, contexto)) {
      if (!await usuarioActivo(responsable, contexto.empresaId)) throw rechazo('La Tesorería no tiene un responsable activo', 'SIN_RESPONSABLE')
    }
  }

  // La identidad se reserva antes que todo: otro intento con la misma identidad espera al primero y devuelve su resultado guardado. Si el acto se
  // rechaza, la reserva se deshace con la transacción. Las confirmaciones de saldo negativo no integran la huella.
  // `alReintentar` agrega los permisos propios del acto a la autorización en Tesorería.
  const operar = (db, { operacionId, tipo, contexto, datos, alReintentar }, accion) => {
    const huella = JSON.stringify([tipo, contexto.usuarioId, datos])
    return db.$transaction(async (tx) => {
      const nueva = await tx.$executeRaw`INSERT INTO compras_tesoreria_operaciones (id, tipo, usuario_id, huella)
        VALUES (${operacionId}::uuid, ${tipo}, ${contexto.usuarioId}::uuid, ${huella}) ON CONFLICT (id) DO NOTHING`
      if (nueva === 0) {
        const previa = await tx.compras_tesoreria_operaciones.findUnique({ where: { id: operacionId } })
        if (previa.huella !== huella) throw rechazo('La identidad de la operación ya se usó con otros datos', 'OPERACION_REUTILIZADA')
        // Las cuentas con saldo en el resultado son las que el acto exigía autorizar. No se vuelve a mirar el estado ni se ejecuta nada.
        const ids = previa.resultado.saldos.map((s) => s.cuentaId)
        await exigirAutorizacion(tx, await tx.compras_cuentas_financieras.findMany({ where: { id: { in: ids } } }), contexto)
        await alReintentar?.(tx)
        return previa.resultado
      }
      const registrar = (cuenta, datosMovimiento) => tx.compras_tesoreria_movimientos.create({
        data: { operacion_id: operacionId, cuenta_id: cuenta.id, usuario_id: contexto.usuarioId, ...datosMovimiento, fecha_efectiva: comoDate(datosMovimiento.fecha_efectiva) },
      })
      const { movimientos, cuentas, transferencia, extra } = await accion(tx, registrar)
      const resultado = {
        operacionId,
        movimientos: movimientos.map(movimientoSalida),
        ...(transferencia ? { transferencia: transferenciaSalida(transferencia) } : {}),
        ...extra,
        saldos: await Promise.all(cuentas.map(async (c) => ({ cuentaId: c.id, saldo: (await saldoCuenta(tx, c.id)).toFixed(2) }))),
      }
      await tx.compras_tesoreria_operaciones.update({ where: { id: operacionId }, data: { resultado } })
      return resultado
    }, TRANSACCION)
  }

  return { usuarioActivo, exigirOperador, exigirAutorizacion, exigirAcceso, operar }
}

export const crearServicioMovimientosTesoreria = ({ usuarios = prismaGlobal } = {}) => {
  const { exigirOperador, exigirAcceso, operar } = crearNucleoTesoreria({ usuarios })

  const registrarApertura = (db, cuentaId, cuerpo, contexto) => {
    const id = numeroId(cuentaId, 'Cuenta no encontrada')
    const saldo = saldoDe(cuerpo.saldo)
    const fecha = fechaDe(cuerpo.fecha)
    const concepto = textoDe(cuerpo.concepto ?? 'Saldo inicial', 'El concepto admite hasta 250 caracteres')
    const operacionId = identidadDe(cuerpo.operacionId)
    return operar(db, { operacionId, tipo: 'APERTURA', contexto, datos: [id, saldo.toFixed(2), fecha, concepto] }, async (tx, registrar) => {
      const [cuenta] = await bloquearCuentas(tx, [id])
      await exigirAcceso(tx, [cuenta], contexto)
      if (await tx.compras_tesoreria_movimientos.count({ where: { cuenta_id: id } })) throw rechazo('La cuenta ya tiene saldo inicial', 'APERTURA_EXISTENTE')
      if (cuenta.tipo === 'CAJA' && saldo.lessThan(0)) throw invalido('El saldo inicial de una caja no puede ser negativo')
      exigirFondos(cuenta, saldo, cuerpo.confirmarSaldoNegativo)
      const movimiento = await registrar(cuenta, { clase: 'SALDO_INICIAL', sentido: sentidoDe(saldo), importe: saldo.abs(), fecha_efectiva: fecha, concepto })
      return { movimientos: [movimiento], cuentas: [cuenta] }
    })
  }

  // `saldo` es el saldo real correcto a la fecha de corte. Antes de operar, `fecha` es la (nueva) fecha de corte: se revierte y reemplaza la
  // apertura. Después de operar, la apertura no cambia y `fecha` es la del movimiento compensatorio por la diferencia.
  const corregirApertura = (db, cuentaId, cuerpo, contexto) => {
    const id = numeroId(cuentaId, 'Cuenta no encontrada')
    const saldo = saldoDe(cuerpo.saldo)
    const fecha = fechaDe(cuerpo.fecha)
    const motivo = textoDe(cuerpo.motivo, 'El motivo es obligatorio y admite hasta 250 caracteres')
    const operacionId = identidadDe(cuerpo.operacionId)
    return operar(db, { operacionId, tipo: 'CORRECCION_APERTURA', contexto, datos: [id, saldo.toFixed(2), fecha, motivo] }, async (tx, registrar) => {
      const [cuenta] = await bloquearCuentas(tx, [id])
      await exigirAcceso(tx, [cuenta], contexto)
      await exigirAbierta(tx, cuenta)
      if (cuenta.tipo === 'CAJA' && saldo.lessThan(0)) throw invalido('El saldo inicial de una caja no puede ser negativo')
      const apertura = await aperturaVigente(tx, id)
      const operada = await tx.compras_tesoreria_movimientos.count({ where: { cuenta_id: id, NOT: { OR: [{ clase: 'SALDO_INICIAL' }, APERTURA_ANULADA[1]] } } })
      const original = { movimiento_original_id: apertura.id, concepto: motivo }
      if (!operada) {
        if (saldo.equals(conSigno(apertura)) && fecha === diaDe(apertura.fecha_efectiva)) throw invalido('La corrección no cambia el saldo inicial ni su fecha')
        exigirFondos(cuenta, saldo, cuerpo.confirmarSaldoNegativo)
        const reversion = await registrar(cuenta, { ...original, clase: 'REVERSION', sentido: inverso(apertura.sentido), importe: apertura.importe, fecha_efectiva: diaDe(apertura.fecha_efectiva) })
        const reemplazo = await registrar(cuenta, { ...original, clase: 'SALDO_INICIAL', sentido: sentidoDe(saldo), importe: saldo.abs(), fecha_efectiva: fecha })
        return { movimientos: [reversion, reemplazo], cuentas: [cuenta] }
      }
      const compensaciones = await tx.compras_tesoreria_movimientos.findMany({
        where: { cuenta_id: id, movimiento_original_id: apertura.id, clase: { in: ['INGRESO', 'EGRESO'] }, ...sinReversion },
      })
      const diferencia = saldo.minus(compensaciones.reduce((suma, m) => suma.plus(conSigno(m)), conSigno(apertura)))
      if (diferencia.isZero()) throw invalido('La corrección no cambia el saldo inicial')
      await exigirFecha(tx, cuenta, fecha)
      if (diferencia.lessThan(0)) await exigirSalida(tx, cuenta, diferencia.abs(), cuerpo.confirmarSaldoNegativo)
      const compensacion = await registrar(cuenta, {
        ...original, clase: diferencia.lessThan(0) ? 'EGRESO' : 'INGRESO', sentido: sentidoDe(diferencia), importe: diferencia.abs(), fecha_efectiva: fecha,
      })
      return { movimientos: [compensacion], cuentas: [cuenta] }
    })
  }

  const registrarManual = (clase, sentido) => (db, cuentaId, cuerpo, contexto) => {
    const id = numeroId(cuentaId, 'Cuenta no encontrada')
    const importe = importeDe(cuerpo.importe)
    const fecha = fechaDe(cuerpo.fecha)
    const concepto = textoDe(cuerpo.concepto, 'El motivo es obligatorio y admite hasta 250 caracteres')
    const operacionId = identidadDe(cuerpo.operacionId)
    return operar(db, { operacionId, tipo: clase, contexto, datos: [id, importe.toFixed(2), fecha, concepto] }, async (tx, registrar) => {
      const [cuenta] = await bloquearCuentas(tx, [id])
      await exigirAcceso(tx, [cuenta], contexto)
      await exigirAbierta(tx, cuenta)
      await exigirFecha(tx, cuenta, fecha)
      if (sentido === 'SALIDA') await exigirSalida(tx, cuenta, importe, cuerpo.confirmarSaldoNegativo)
      const movimiento = await registrar(cuenta, { clase, sentido, importe, fecha_efectiva: fecha, concepto })
      return { movimientos: [movimiento], cuentas: [cuenta] }
    })
  }

  // Reversión de un ingreso o egreso manual (incluida una compensación de apertura).
  const revertirMovimiento = async (db, movimientoId, cuerpo, contexto) => {
    const id = numeroId(movimientoId, 'Movimiento no encontrado')
    const fecha = fechaDe(cuerpo.fecha)
    const motivo = textoDe(cuerpo.motivo, 'El motivo es obligatorio y admite hasta 250 caracteres')
    const operacionId = identidadDe(cuerpo.operacionId)
    return operar(db, { operacionId, tipo: 'REVERSION_MOVIMIENTO', contexto, datos: [id, fecha, motivo] }, async (tx, registrar) => {
      const original = await tx.compras_tesoreria_movimientos.findUnique({ where: { id } })
      if (!original) throw rechazo('Movimiento no encontrado', 'NO_ENCONTRADO', 404)
      const [cuenta] = await bloquearCuentas(tx, [original.cuenta_id])
      await exigirAcceso(tx, [cuenta], contexto)
      if (!['INGRESO', 'EGRESO'].includes(original.clase)) {
        throw rechazo('Sólo se revierten ingresos y egresos; la apertura se corrige y la transferencia se revierte completa', 'NO_REVERSIBLE')
      }
      if (original.pago_id) throw rechazo('El egreso pertenece a una Orden de Pago: se revierte anulando la orden', 'NO_REVERSIBLE')
      if (await tx.compras_tesoreria_movimientos.count({ where: { movimiento_original_id: id, clase: 'REVERSION' } })) throw rechazo('El movimiento ya fue revertido', 'YA_REVERTIDO')
      await exigirFecha(tx, cuenta, fecha)
      const sentido = inverso(original.sentido)
      if (sentido === 'SALIDA') await exigirSalida(tx, cuenta, original.importe, cuerpo.confirmarSaldoNegativo)
      const movimiento = await registrar(cuenta, { clase: 'REVERSION', sentido, importe: original.importe, fecha_efectiva: fecha, concepto: motivo, movimiento_original_id: id })
      return { movimientos: [movimiento], cuentas: [cuenta] }
    })
  }

  const transferir = (db, cuerpo, contexto) => {
    const origenId = numeroId(cuerpo.origenId, 'Cuenta no encontrada')
    const destinoId = numeroId(cuerpo.destinoId, 'Cuenta no encontrada')
    if (origenId === destinoId) throw invalido('Las cuentas de origen y destino deben ser distintas')
    if (!['INMEDIATA', 'PENDIENTE'].includes(cuerpo.modalidad)) throw invalido('La modalidad debe ser INMEDIATA o PENDIENTE')
    const inmediata = cuerpo.modalidad === 'INMEDIATA'
    const importe = importeDe(cuerpo.importe)
    const fecha = fechaDe(cuerpo.fecha)
    const concepto = textoDe(cuerpo.concepto, 'El motivo es obligatorio y admite hasta 250 caracteres')
    const operacionId = identidadDe(cuerpo.operacionId)
    const datos = [origenId, destinoId, cuerpo.modalidad, importe.toFixed(2), fecha, concepto]
    return operar(db, { operacionId, tipo: 'TRANSFERENCIA', contexto, datos }, async (tx, registrar) => {
      const [origen, destino] = await bloquearCuentas(tx, [origenId, destinoId])
      const afectadas = inmediata ? [origen, destino] : [origen]
      await exigirAcceso(tx, afectadas, contexto)
      await exigirAbierta(tx, origen)
      await exigirAbierta(tx, destino)
      for (const cuenta of afectadas) await exigirFecha(tx, cuenta, fecha)
      await exigirSalida(tx, origen, importe, cuerpo.confirmarSaldoNegativo)
      const transferencia = await tx.compras_tesoreria_transferencias.create({
        data: {
          origen_id: origenId, destino_id: destinoId, importe, concepto, estado: inmediata ? 'RECIBIDA' : 'PENDIENTE',
          envio_fecha: comoDate(fecha), envio_usuario_id: contexto.usuarioId,
          ...(inmediata ? { cierre_fecha: comoDate(fecha), cierre_usuario_id: contexto.usuarioId } : {}),
        },
      })
      const paso = { clase: 'TRANSFERENCIA', importe, fecha_efectiva: fecha, concepto, transferencia_id: transferencia.id }
      const movimientos = [await registrar(origen, { ...paso, sentido: 'SALIDA' })]
      if (inmediata) movimientos.push(await registrar(destino, { ...paso, sentido: 'ENTRADA' }))
      return { movimientos, cuentas: afectadas, transferencia }
    })
  }

  // Recepción (acredita destino) y devolución (acredita origen): resoluciones íntegras y excluyentes de un envío pendiente.
  const resolver = (tipo, estado, extremo) => (db, transferenciaId, cuerpo, contexto) => {
    const id = numeroId(transferenciaId, 'Transferencia no encontrada')
    const fecha = fechaDe(cuerpo.fecha)
    const operacionId = identidadDe(cuerpo.operacionId)
    return operar(db, { operacionId, tipo, contexto, datos: [id, fecha] }, async (tx, registrar) => {
      const transferencia = await bloquearTransferencia(tx, id)
      const [cuenta] = await bloquearCuentas(tx, [transferencia[extremo]])
      await exigirAcceso(tx, [cuenta], contexto)
      if (transferencia.estado !== 'PENDIENTE') throw rechazo(`La transferencia ya no está pendiente (${transferencia.estado})`, 'ESTADO_INCOMPATIBLE')
      if (fecha < diaDe(transferencia.envio_fecha)) throw rechazo(`La fecha efectiva no puede ser anterior a la del envío (${diaDe(transferencia.envio_fecha)})`, 'FECHA_ANTERIOR')
      await exigirFecha(tx, cuenta, fecha)
      const movimiento = await registrar(cuenta, {
        clase: 'TRANSFERENCIA', sentido: 'ENTRADA', importe: transferencia.importe, fecha_efectiva: fecha, concepto: transferencia.concepto, transferencia_id: id,
      })
      const cerrada = await tx.compras_tesoreria_transferencias.update({
        where: { id }, data: { estado, cierre_fecha: comoDate(fecha), cierre_usuario_id: contexto.usuarioId, updated_at: new Date() },
      })
      return { movimientos: [movimiento], cuentas: [cuenta], transferencia: cerrada }
    })
  }

  const revertirTransferencia = (db, transferenciaId, cuerpo, contexto) => {
    const id = numeroId(transferenciaId, 'Transferencia no encontrada')
    const fecha = fechaDe(cuerpo.fecha)
    const motivo = textoDe(cuerpo.motivo, 'El motivo es obligatorio y admite hasta 250 caracteres')
    const operacionId = identidadDe(cuerpo.operacionId)
    return operar(db, { operacionId, tipo: 'REVERSION_TRANSFERENCIA', contexto, datos: [id, fecha, motivo] }, async (tx, registrar) => {
      const transferencia = await bloquearTransferencia(tx, id)
      const [origen, destino] = await bloquearCuentas(tx, [transferencia.origen_id, transferencia.destino_id])
      await exigirAcceso(tx, [origen, destino], contexto)
      if (transferencia.estado !== 'RECIBIDA') throw rechazo(`Sólo se revierte una transferencia recibida (${transferencia.estado})`, 'ESTADO_INCOMPATIBLE')
      await exigirFecha(tx, origen, fecha)
      await exigirFecha(tx, destino, fecha)
      await exigirSalida(tx, destino, transferencia.importe, cuerpo.confirmarSaldoNegativo)
      const originales = await tx.compras_tesoreria_movimientos.findMany({ where: { transferencia_id: id, clase: 'TRANSFERENCIA' } })
      const revertir = (cuenta, sentido) => registrar(cuenta, {
        clase: 'REVERSION', sentido, importe: transferencia.importe, fecha_efectiva: fecha, concepto: motivo, transferencia_id: id,
        movimiento_original_id: originales.find((m) => m.cuenta_id === cuenta.id).id,
      })
      const movimientos = [await revertir(destino, 'SALIDA'), await revertir(origen, 'ENTRADA')]
      const revertida = await tx.compras_tesoreria_transferencias.update({
        where: { id },
        data: { estado: 'REVERTIDA', reversion_fecha: comoDate(fecha), reversion_usuario_id: contexto.usuarioId, reversion_motivo: motivo, updated_at: new Date() },
      })
      return { movimientos, cuentas: [origen, destino], transferencia: revertida }
    })
  }

  // Consultas: sólo las Tesorerías donde el usuario está autorizado.
  const tesoreriasDe = async (db, { usuarioId, empresaId }) => {
    await exigirOperador(usuarioId, empresaId)
    return (await db.compras_tesorerias_operadores.findMany({ where: { usuario_id: usuarioId } })).map((o) => o.tesoreria_id)
  }

  const saldos = async (db, contexto) => {
    const tesorerias = await tesoreriasDe(db, contexto)
    return db.$transaction(async (tx) => {
      const cuentas = await tx.compras_cuentas_financieras.findMany({ where: { tesoreria_id: { in: tesorerias } }, include: { medios: true }, orderBy: { id: 'asc' } })
      const ids = cuentas.map((c) => c.id)
      const nombres = new Map((await tx.compras_tesorerias.findMany({ where: { id: { in: tesorerias } }, select: { id: true, nombre: true } })).map((t) => [t.id, t.nombre]))
      const pendientes = await tx.compras_tesoreria_transferencias.findMany({
        where: { estado: 'PENDIENTE', OR: [{ origen_id: { in: ids } }, { destino_id: { in: ids } }] }, orderBy: { id: 'asc' },
      })
      const filas = []
      for (const c of cuentas) {
        const apertura = await aperturaVigente(tx, c.id)
        filas.push({
          cuentaId: c.id, tesoreriaId: c.tesoreria_id, tesoreriaNombre: nombres.get(c.tesoreria_id), nombre: c.nombre, tipo: c.tipo,
          fechaCorte: apertura ? diaDe(apertura.fecha_efectiva) : null, saldo: apertura ? (await saldoCuenta(tx, c.id)).toFixed(2) : null,
          medios: mediosHabilitados(c.tipo, c.medios),
        })
      }
      return {
        cuentas: filas,
        enTransito: pendientes.reduce((suma, t) => suma.plus(t.importe), CERO).toFixed(2),
        transferenciasPendientes: pendientes.map(transferenciaSalida),
      }
    // Una sola instantánea: el dinero no puede contarse a la vez en una cuenta y en tránsito.
    }, { ...TRANSACCION, isolationLevel: 'RepeatableRead' })
  }

  const movimientosDeCuenta = async (db, cuentaId, contexto) => {
    const id = numeroId(cuentaId, 'Cuenta no encontrada')
    const tesorerias = await tesoreriasDe(db, contexto)
    if (!await db.compras_cuentas_financieras.findFirst({ where: { id, tesoreria_id: { in: tesorerias } }, select: { id: true } })) {
      throw rechazo('Cuenta no encontrada', 'NO_ENCONTRADO', 404)
    }
    // Dentro de una fecha manda el id: se asigna al insertar, siempre con la cuenta bloqueada.
    const filas = await db.compras_tesoreria_movimientos.findMany({ where: { cuenta_id: id }, orderBy: [{ fecha_efectiva: 'asc' }, { id: 'asc' }] })
    return filas.map(movimientoSalida)
  }

  return {
    saldos,
    movimientosDeCuenta,
    registrarApertura,
    corregirApertura,
    registrarIngreso: registrarManual('INGRESO', 'ENTRADA'),
    registrarEgreso: registrarManual('EGRESO', 'SALIDA'),
    revertirMovimiento,
    transferir,
    recibir: resolver('RECEPCION', 'RECIBIDA', 'destino_id'),
    devolver: resolver('DEVOLUCION', 'DEVUELTA', 'origen_id'),
    revertirTransferencia,
  }
}
