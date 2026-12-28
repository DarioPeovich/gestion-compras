// Orden de Pago directa y anticipos a proveedores (documento 14, secciones 20 y 21): un medio y una cuenta financiera; el pago directo cancela una
// factura al confirmar y el anticipo queda disponible para aplicarse después. La preparación no persiste nada y cada acto es una sola transacción
// con la identidad, los bloqueos y los controles de Tesorería. Orden de bloqueo: orden existente, factura, cuenta financiera y formulario.
import { Prisma } from '@prisma/client'

import prismaGlobal from '../config/prismaGlobal.js'
import { bloquearFactura, crearExigirPermisos, FACTURA_ELEGIBLE, INCLUIR_FACTURA, limites, numeracion, rotuloDe } from './aplicacionesCuentaCorrienteService.js'
import { crearConfirmacionesConjuntas } from './confirmacionConjuntaService.js'
import { compatible, esMedio, MEDIOS_PAGO } from './mediosPago.js'
import { NumeracionInternaError, obtenerSiguienteNumeracionInterna } from './numeracionInternaService.js'
import { TIPO_CONFIRMACION_CONJUNTA } from './tiposOperacion.js'
import { TesoreriaError } from './tesoreriaAdministracionService.js'
import {
  bloquearCuentas, comoDate, crearNucleoTesoreria, diaDe, exigirAbierta, exigirFecha, exigirSalida, fechaDe, identidadDe, importeDe,
  invalido, numeroId, rechazo, textoDe,
} from './tesoreriaMovimientosService.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ANULACIONES = ['DEVOLUCION_RECIBIDA', 'REGISTRO_ERRONEO']
// Una orden o aplicación nacida de una confirmación conjunta sólo se deshace con todo su acto.
const actoConjunto = (confirmacionId) => rechazo('Pertenece a una confirmación conjunta: se anula completa', 'ACTO_CONJUNTO', 409, { confirmacionId })
const facturaSalida = (f) => ({
  id: f.id, proveedorId: f.proveedor_id, comprobante: rotuloDe(f),
  fecha: diaDe(f.fecha), total: f.total.toFixed(6), ...limites(f.saldo),
})

export const crearServicioOrdenesPago = ({ usuarios = prismaGlobal } = {}) => {
  const { usuarioActivo, exigirOperador, exigirAcceso, operar } = crearNucleoTesoreria({ usuarios })

  const exigirPermisos = crearExigirPermisos(exigirOperador)

  const listarPermisos = async (db) => (await db.compras_ordenes_pago_permisos.findMany({ orderBy: { usuario_id: 'asc' } }))
    .map((p) => ({ usuarioId: p.usuario_id, confeccionar: p.confeccionar, ejecutar: p.ejecutar }))

  // Asigna los dos permisos. Quitar ambos no exige que el usuario siga activo.
  const asignarPermisos = async (db, usuarioId, cuerpo, empresaId) => {
    const { confeccionar, ejecutar } = cuerpo
    if (typeof confeccionar !== 'boolean' || typeof ejecutar !== 'boolean') throw invalido('Se deben informar confeccionar y ejecutar como verdadero o falso')
    if (typeof usuarioId !== 'string' || !UUID.test(usuarioId)) throw invalido('El usuario no existe, está inactivo o no pertenece a la empresa')
    const id = usuarioId.toLowerCase()
    if (!confeccionar && !ejecutar) {
      await db.compras_ordenes_pago_permisos.deleteMany({ where: { usuario_id: id } })
    } else {
      if (!await usuarioActivo(id, empresaId)) throw invalido('El usuario no existe, está inactivo o no pertenece a la empresa')
      const datos = { confeccionar, ejecutar, updated_at: new Date() }
      await db.compras_ordenes_pago_permisos.upsert({ where: { usuario_id: id }, create: { usuario_id: id, ...datos }, update: datos })
    }
    return { usuarioId: id, confeccionar, ejecutar }
  }

  const facturasElegibles = async (db, proveedorId, contexto) => {
    await exigirPermisos(db, contexto, ['confeccionar'])
    const filas = await db.compras_comprobantes.findMany({
      where: { ...FACTURA_ELEGIBLE, proveedor_id: numeroId(proveedorId, 'Proveedor no encontrado'), saldo: { gt: 0 } },
      include: INCLUIR_FACTURA, orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
    })
    return filas.map(facturaSalida)
  }

  const preparar = async (db, facturaId, contexto) => {
    await exigirPermisos(db, contexto, ['confeccionar'])
    const factura = await db.compras_comprobantes.findFirst({
      where: { ...FACTURA_ELEGIBLE, id: numeroId(facturaId, 'Factura no encontrada'), saldo: { gt: 0 } }, include: INCLUIR_FACTURA,
    })
    if (!factura) throw rechazo('La factura no existe o no admite pagos', 'FACTURA_NO_ELEGIBLE')
    return facturaSalida(factura)
  }

  const numerar = async (tx) => {
    const tipo = await tx.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: 'OrdPago' }, select: { id: true } })
    try {
      if (!tipo) throw new NumeracionInternaError('No existe el tipo de comprobante OrdPago')
      return await obtenerSiguienteNumeracionInterna(tx, { puestoEmisionId: null, comprobanteTipoId: tipo.id })
    } catch (error) {
      if (error instanceof NumeracionInternaError) throw new TesoreriaError(error.message, error.statusCode, 'SIN_NUMERACION')
      throw error
    }
  }

  const ordenSalida = (pago, extra) => ({
    id: pago.id, numero: numeracion(pago.punto_venta, pago.numero), estado: pago.estado, proveedorId: pago.proveedor_id, tesoreriaId: pago.tesoreria_id,
    importe: pago.importe_total.toFixed(2), fecha: diaDe(pago.fecha), operadorUsuarioId: pago.operador_usuario_id, ...extra,
  })

  // Una línea de medio de pago: medio del catálogo, cuenta, importe y los datos propios del medio.
  const lineaDe = (datos) => {
    const cuentaId = numeroId(datos?.cuentaId, 'Cuenta no encontrada')
    const medio = datos.medio
    if (!esMedio(medio)) throw invalido('El medio debe ser EFECTIVO o TRANSFERENCIA')
    const sinReferencia = datos.referencia === undefined || datos.referencia === null || datos.referencia === ''
    const referencia = !MEDIOS_PAGO[medio].requiereReferencia && sinReferencia ? null : textoDe(datos.referencia, 'La referencia es obligatoria y admite hasta 100 caracteres')
    if (referencia && referencia.length > 100) throw invalido('La referencia es obligatoria y admite hasta 100 caracteres')
    return { cuentaId, medio, referencia, importe: importeDe(datos.importe) }
  }
  // Datos comunes a toda orden que entrega dinero por un único medio.
  const datosEgreso = (cuerpo) => {
    const tesoreriaId = numeroId(cuerpo.tesoreriaId, 'Tesorería no encontrada')
    return { tesoreriaId, ...lineaDe(cuerpo), fecha: fechaDe(cuerpo.fecha), operacionId: identidadDe(cuerpo.operacionId) }
  }

  // Con la cuenta ya bloqueada: el operador puede usarla, corresponde a la Tesorería y tiene habilitado el medio elegido.
  const exigirCuentaDeEgreso = async (tx, cuenta, { tesoreriaId, medio }, contexto) => {
    await exigirAcceso(tx, [cuenta], contexto)
    if (cuenta.tesoreria_id !== tesoreriaId) throw rechazo('La cuenta no pertenece a la Tesorería elegida', 'CUENTA_DE_OTRA_TESORERIA')
    if (!compatible(medio, cuenta.tipo)) throw invalido('El medio no corresponde al tipo de cuenta')
    if (!await tx.compras_cuentas_medios_pago.count({ where: { cuenta_id: cuenta.id, medio } })) {
      throw rechazo('La cuenta no tiene habilitado el medio de pago elegido', 'MEDIO_NO_HABILITADO', 409, { cuentaId: cuenta.id, medio })
    }
  }
  const exigirEgresoPosible = async (tx, cuenta, { importe, fecha }, confirmado) => {
    await exigirAbierta(tx, cuenta)
    await exigirFecha(tx, cuenta, fecha)
    await exigirSalida(tx, cuenta, importe, confirmado)
  }

  // Numera y guarda la orden con sus líneas de medios. Los egresos los registra quien llama, después de sus propios efectos.
  const crearOrden = async (tx, { proveedorId, tesoreriaId, importe, fecha, operacionId, lineas }, contexto, datos) => {
    const { formularioId, prefijoNro, numero } = await numerar(tx)
    const pago = await tx.compras_pagos.create({
      data: {
        proveedor_id: proveedorId, fecha: comoDate(fecha), importe_total: importe, estado: 'EJECUTADA', tesoreria_id: tesoreriaId,
        formulario_id: BigInt(formularioId), punto_venta: prefijoNro, numero, operador_usuario_id: contexto.usuarioId, operacion_id: operacionId,
        ...datos,
      },
    })
    // Una por una: cada egreso queda vinculado exactamente a su fila.
    const filas = []
    for (const { cuentaId, medio, referencia, importe: parcial } of lineas) {
      filas.push(await tx.compras_pagos_medios.create({ data: { pago_id: pago.id, medio, importe: parcial, referencia, cuenta_id: cuentaId } }))
    }
    return { pago, filas }
  }
  const registrarEgreso = (registrar, cuenta, pago, fila, fecha) => registrar(cuenta, {
    clase: 'EGRESO', sentido: 'SALIDA', importe: fila.importe, fecha_efectiva: fecha,
    concepto: `Orden de Pago ${numeracion(pago.punto_venta, pago.numero)}`, pago_id: pago.id, pago_medio_id: fila.id,
  })

  const confirmar = (db, cuerpo, contexto) => {
    const proveedorId = numeroId(cuerpo.proveedorId, 'Proveedor no encontrado')
    const facturaId = numeroId(cuerpo.facturaId, 'Factura no encontrada')
    const egresoPedido = datosEgreso(cuerpo)
    const { tesoreriaId, cuentaId, medio, referencia, importe, fecha, operacionId } = egresoPedido
    const datos = [proveedorId, facturaId, tesoreriaId, cuentaId, medio, referencia, importe.toFixed(2), fecha]
    const permisos = ['confeccionar', 'ejecutar']
    const alReintentar = (tx) => exigirPermisos(tx, contexto, permisos)

    return operar(db, { operacionId, tipo: 'ORDEN_PAGO', contexto, datos, alReintentar }, async (tx, registrar) => {
      await exigirPermisos(tx, contexto, permisos)
      const factura = await bloquearFactura(tx, facturaId)
      const [cuenta] = await bloquearCuentas(tx, [cuentaId])
      await exigirCuentaDeEgreso(tx, cuenta, egresoPedido, contexto)
      if (!factura || factura.proveedor_id !== proveedorId) throw rechazo('La factura no existe, no es definitiva o no pertenece al proveedor', 'FACTURA_NO_ELEGIBLE')
      if (fecha < diaDe(factura.fecha)) throw rechazo(`La fecha del pago no puede ser anterior a la de la factura (${diaDe(factura.fecha)})`, 'FECHA_ANTERIOR')
      const { maximoPagable } = limites(factura.saldo)
      if (importe.greaterThan(maximoPagable)) {
        throw rechazo('El importe supera el máximo pagable de la factura', 'IMPORTE_EXCEDE_SALDO', 409, limites(factura.saldo))
      }
      await exigirEgresoPosible(tx, cuenta, egresoPedido, cuerpo.confirmarSaldoNegativo)

      const { pago, filas: [fila] } = await crearOrden(tx, { ...egresoPedido, proveedorId, lineas: [egresoPedido] }, contexto, { saldo: 0 })
      const aplicacion = await tx.compras_cc_aplicaciones.create({
        data: { proveedor_id: proveedorId, pago_id: pago.id, factura_id: facturaId, importe, fecha: comoDate(fecha) },
      })
      const { saldo } = await tx.compras_comprobantes.update({ where: { id: facturaId }, data: { saldo: { decrement: importe }, updated_at: new Date() } })
      const egreso = await registrarEgreso(registrar, cuenta, pago, fila, fecha)
      return {
        movimientos: [egreso], cuentas: [cuenta],
        extra: { ordenPago: ordenSalida(pago, { facturaId, cuentaId, medio, referencia, aplicacionId: aplicacion.id, factura: limites(saldo) }) },
      }
    })
  }

  // ── Anticipos ──
  const exigirProveedor = async (db, proveedorId) => {
    const proveedor = await db.compras_proveedores.findUnique({ where: { id: proveedorId }, select: { id: true, razon_social: true } })
    if (!proveedor) throw rechazo('Proveedor no encontrado', 'NO_ENCONTRADO', 404)
    return proveedor
  }

  const prepararAnticipo = async (db, proveedorId, contexto) => {
    await exigirPermisos(db, contexto, ['confeccionar'])
    const { id, razon_social: razonSocial } = await exigirProveedor(db, numeroId(proveedorId, 'Proveedor no encontrado'))
    return { proveedorId: id, razonSocial }
  }

  const anticiposDisponibles = async (db, proveedorId, contexto) => {
    await exigirPermisos(db, contexto, ['confeccionar'])
    const filas = await db.compras_pagos.findMany({
      where: { proveedor_id: numeroId(proveedorId, 'Proveedor no encontrado'), es_anticipo: true, estado: 'EJECUTADA', saldo: { gt: 0 } },
      orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
    })
    return filas.map((p) => ordenSalida(p, { disponible: p.saldo.toFixed(2) }))
  }

  const emitirAnticipo = (db, cuerpo, contexto) => {
    const proveedorId = numeroId(cuerpo.proveedorId, 'Proveedor no encontrado')
    const egresoPedido = datosEgreso(cuerpo)
    const { tesoreriaId, cuentaId, medio, referencia, importe, fecha, operacionId } = egresoPedido
    const datos = [proveedorId, tesoreriaId, cuentaId, medio, referencia, importe.toFixed(2), fecha]
    const permisos = ['confeccionar', 'ejecutar']
    const alReintentar = (tx) => exigirPermisos(tx, contexto, permisos)

    return operar(db, { operacionId, tipo: 'ANTICIPO', contexto, datos, alReintentar }, async (tx, registrar) => {
      await exigirPermisos(tx, contexto, permisos)
      const [cuenta] = await bloquearCuentas(tx, [cuentaId])
      await exigirCuentaDeEgreso(tx, cuenta, egresoPedido, contexto)
      await exigirProveedor(tx, proveedorId)
      await exigirEgresoPosible(tx, cuenta, egresoPedido, cuerpo.confirmarSaldoNegativo)

      const { pago, filas: [fila] } = await crearOrden(tx, { ...egresoPedido, proveedorId, lineas: [egresoPedido] }, contexto, { es_anticipo: true, saldo: importe })
      const egreso = await registrarEgreso(registrar, cuenta, pago, fila, fecha)
      return {
        movimientos: [egreso], cuentas: [cuenta],
        extra: { ordenPago: ordenSalida(pago, { modalidad: 'ANTICIPO', cuentaId, medio, referencia, disponible: pago.saldo.toFixed(2) }) },
      }
    })
  }

  const bloquearOrden = async (tx, id, include) => {
    await tx.$queryRaw`SELECT id FROM compras_pagos WHERE id = ${id} FOR UPDATE`
    return tx.compras_pagos.findUnique({ where: { id }, include })
  }

  const aplicacionSalida = (a, anticipo, factura) => ({
    aplicacion: {
      id: a.id, anticipoId: a.pago_id, facturaId: a.factura_id, importe: a.importe.toFixed(2), fecha: diaDe(a.fecha), operadorUsuarioId: a.operador_usuario_id,
      ...(a.anulada_fecha ? { reversion: { fecha: diaDe(a.anulada_fecha), motivo: a.anulada_motivo, usuarioId: a.anulada_usuario_id } } : {}),
    },
    anticipo: { id: anticipo.id, disponible: anticipo.saldo.toFixed(2) },
    factura: { id: factura.id, ...limites(factura.saldo) },
  })
  // Mueve el mismo importe en los dos saldos (negativo al aplicar, positivo al revertir).
  const ajustarSaldos = async (tx, anticipoId, facturaId, variacion) => [
    await tx.compras_pagos.update({ where: { id: anticipoId }, data: { saldo: { increment: variacion }, updated_at: new Date() } }),
    await tx.compras_comprobantes.update({ where: { id: facturaId }, data: { saldo: { increment: variacion }, updated_at: new Date() } }),
  ]

  // Aplicar y revertir no mueven fondos: sólo exigen un usuario activo con permiso de confeccionar.
  const aplicar = (db, anticipoId, cuerpo, contexto) => {
    const id = numeroId(anticipoId, 'Anticipo no encontrado')
    const facturaId = numeroId(cuerpo.facturaId, 'Factura no encontrada')
    const importe = importeDe(cuerpo.importe)
    const fecha = fechaDe(cuerpo.fecha)
    const operacionId = identidadDe(cuerpo.operacionId)
    const alReintentar = (tx) => exigirPermisos(tx, contexto, ['confeccionar'])

    return operar(db, { operacionId, tipo: 'APLICACION_ANTICIPO', contexto, datos: [id, facturaId, importe.toFixed(2), fecha], alReintentar }, async (tx) => {
      await exigirPermisos(tx, contexto, ['confeccionar'])
      const anticipo = await bloquearOrden(tx, id)
      if (!anticipo?.es_anticipo) throw rechazo('Anticipo no encontrado', 'NO_ENCONTRADO', 404)
      const factura = await bloquearFactura(tx, facturaId)
      if (anticipo.estado !== 'EJECUTADA') throw rechazo('El anticipo está anulado', 'ESTADO_INCOMPATIBLE')
      if (!factura || factura.proveedor_id !== anticipo.proveedor_id) {
        throw rechazo('La factura no existe, no es definitiva o no pertenece al proveedor del anticipo', 'FACTURA_NO_ELEGIBLE')
      }
      for (const [dia, de] of [[diaDe(anticipo.fecha), 'anticipo'], [diaDe(factura.fecha), 'factura']]) {
        if (fecha < dia) throw rechazo(`La fecha de la aplicación no puede ser anterior a la del ${de} (${dia})`, 'FECHA_ANTERIOR')
      }
      const tope = limites(Prisma.Decimal.min(anticipo.saldo, factura.saldo))
      if (importe.greaterThan(tope.maximoPagable)) {
        throw rechazo('El importe supera el máximo aplicable', 'IMPORTE_EXCEDE_SALDO', 409, { maximoAplicable: tope.maximoPagable })
      }
      const aplicacion = await tx.compras_cc_aplicaciones.create({
        data: {
          proveedor_id: anticipo.proveedor_id, pago_id: id, factura_id: facturaId, importe, fecha: comoDate(fecha),
          operador_usuario_id: contexto.usuarioId, operacion_id: operacionId,
        },
      })
      return { movimientos: [], cuentas: [], extra: aplicacionSalida(aplicacion, ...await ajustarSaldos(tx, id, facturaId, importe.negated())) }
    })
  }

  const revertirAplicacion = (db, aplicacionId, cuerpo, contexto) => {
    const id = numeroId(aplicacionId, 'Aplicación no encontrada')
    const fecha = fechaDe(cuerpo.fecha)
    const motivo = textoDe(cuerpo.motivo, 'El motivo es obligatorio y admite hasta 250 caracteres')
    const operacionId = identidadDe(cuerpo.operacionId)
    const alReintentar = (tx) => exigirPermisos(tx, contexto, ['confeccionar'])

    return operar(db, { operacionId, tipo: 'REVERSION_APLICACION_ANTICIPO', contexto, datos: [id, fecha, motivo], alReintentar }, async (tx) => {
      await exigirPermisos(tx, contexto, ['confeccionar'])
      // El anticipo y la factura de una aplicación no cambian: se leen para bloquearlos y el estado se vuelve a leer después.
      const vinculo = await tx.compras_cc_aplicaciones.findUnique({ where: { id }, select: { pago_id: true, factura_id: true, operacion_id: true, operacion: { select: { tipo: true } } } })
      if (!vinculo?.operacion_id || !vinculo.pago_id) throw rechazo('Aplicación de anticipo no encontrada', 'NO_ENCONTRADO', 404)
      if (vinculo.operacion.tipo === TIPO_CONFIRMACION_CONJUNTA) throw actoConjunto(vinculo.operacion_id)
      const anticipo = await bloquearOrden(tx, vinculo.pago_id)
      await tx.$queryRaw`SELECT id FROM compras_comprobantes WHERE id = ${vinculo.factura_id} FOR UPDATE`
      const aplicacion = await tx.compras_cc_aplicaciones.findUnique({ where: { id } })
      if (aplicacion.anulada_fecha) throw rechazo('La aplicación ya fue revertida', 'ESTADO_INCOMPATIBLE')
      if (anticipo.estado !== 'EJECUTADA') throw rechazo('El anticipo está anulado', 'ESTADO_INCOMPATIBLE')
      if (fecha < diaDe(aplicacion.fecha)) throw rechazo(`La fecha no puede ser anterior a la de la aplicación (${diaDe(aplicacion.fecha)})`, 'FECHA_ANTERIOR')

      const revertida = await tx.compras_cc_aplicaciones.update({
        where: { id },
        data: { anulada_fecha: comoDate(fecha), anulada_usuario_id: contexto.usuarioId, anulada_motivo: motivo, anulacion_operacion_id: operacionId },
      })
      return { movimientos: [], cuentas: [], extra: aplicacionSalida(revertida, ...await ajustarSaldos(tx, anticipo.id, aplicacion.factura_id, aplicacion.importe)) }
    })
  }

  const anular = (db, ordenId, cuerpo, contexto) => {
    const id = numeroId(ordenId, 'Orden de Pago no encontrada')
    const fecha = fechaDe(cuerpo.fecha)
    const motivo = textoDe(cuerpo.motivo, 'El motivo es obligatorio y admite hasta 250 caracteres')
    if (!ANULACIONES.includes(cuerpo.tipo)) throw invalido('El tipo de anulación debe ser DEVOLUCION_RECIBIDA o REGISTRO_ERRONEO')
    const operacionId = identidadDe(cuerpo.operacionId)
    const alReintentar = (tx) => exigirPermisos(tx, contexto, ['ejecutar'])

    return operar(db, { operacionId, tipo: 'ANULACION_ORDEN_PAGO', contexto, datos: [id, fecha, cuerpo.tipo, motivo], alReintentar }, async (tx, registrar) => {
      await exigirPermisos(tx, contexto, ['ejecutar'])
      const pago = await bloquearOrden(tx, id, { compras_pagos_medios: true, compras_cc_aplicaciones: true, movimientos: true, operacion: true })
      if (!pago?.estado) throw rechazo('Orden de Pago no encontrada', 'NO_ENCONTRADO', 404)
      if (pago.operacion.tipo === TIPO_CONFIRMACION_CONJUNTA) throw actoConjunto(pago.operacion_id)
      const [medio] = pago.compras_pagos_medios
      // El pago directo restituye su factura; el anticipo sólo se anula libre de aplicaciones y no toca ninguna.
      const aplicacion = pago.es_anticipo ? null : pago.compras_cc_aplicaciones[0]
      if (aplicacion) await tx.$queryRaw`SELECT id FROM compras_comprobantes WHERE id = ${aplicacion.factura_id} FOR UPDATE`
      const [cuenta] = await bloquearCuentas(tx, [medio.cuenta_id])
      await exigirAcceso(tx, [cuenta], contexto)
      if (pago.estado !== 'EJECUTADA') throw rechazo('La Orden de Pago ya está anulada', 'ESTADO_INCOMPATIBLE')
      if (fecha < diaDe(pago.fecha)) throw rechazo(`La fecha no puede ser anterior a la del pago (${diaDe(pago.fecha)})`, 'FECHA_ANTERIOR')
      if (pago.es_anticipo) {
        const aplicaciones = pago.compras_cc_aplicaciones
        if (aplicaciones.some((a) => !a.anulada_fecha)) throw rechazo('El anticipo tiene aplicaciones vigentes: primero se revierten', 'ANTICIPO_APLICADO')
        const liberado = aplicaciones.map((a) => diaDe(a.anulada_fecha)).sort().at(-1)
        if (liberado && fecha < liberado) throw rechazo(`La fecha no puede ser anterior a la última reversión (${liberado})`, 'FECHA_ANTERIOR')
      }
      await exigirFecha(tx, cuenta, fecha)

      const anulada = await tx.compras_pagos.update({
        where: { id },
        data: {
          estado: 'ANULADA', saldo: 0, anulacion_operacion_id: operacionId, anulacion_tipo: cuerpo.tipo, anulacion_fecha: comoDate(fecha),
          anulacion_usuario_id: contexto.usuarioId, anulacion_motivo: motivo, anulado_at: new Date(), updated_at: new Date(),
        },
      })
      let efectos = { modalidad: 'ANTICIPO', disponible: '0.00' }
      if (aplicacion) {
        await tx.compras_cc_aplicaciones.update({ where: { id: aplicacion.id }, data: { anulada_fecha: comoDate(fecha) } })
        const { saldo } = await tx.compras_comprobantes.update({
          where: { id: aplicacion.factura_id }, data: { saldo: { increment: aplicacion.importe }, updated_at: new Date() },
        })
        efectos = { facturaId: aplicacion.factura_id, aplicacionId: aplicacion.id, factura: limites(saldo) }
      }
      const egreso = pago.movimientos.find((m) => m.clase === 'EGRESO')
      const inverso = await registrar(cuenta, {
        clase: 'REVERSION', sentido: 'ENTRADA', importe: egreso.importe, fecha_efectiva: fecha, concepto: motivo,
        pago_id: id, pago_medio_id: egreso.pago_medio_id, movimiento_original_id: egreso.id,
      })
      return {
        movimientos: [inverso], cuentas: [cuenta],
        extra: {
          ordenPago: ordenSalida(anulada, {
            ...efectos, cuentaId: cuenta.id, medio: medio.medio, referencia: medio.referencia,
            anulacion: { tipo: cuerpo.tipo, fecha, motivo, usuarioId: contexto.usuarioId },
          }),
        },
      }
    })
  }

  const conjuntas = crearConfirmacionesConjuntas({
    operar, exigirPermisos, exigirAcceso, lineaDe, exigirCuentaDeEgreso, exigirEgresoPosible, crearOrden, registrarEgreso, ordenSalida,
  })

  return { listarPermisos, asignarPermisos, facturasElegibles, preparar, confirmar, anular, prepararAnticipo, anticiposDisponibles, emitirAnticipo, aplicar, revertirAplicacion, ...conjuntas }
}
