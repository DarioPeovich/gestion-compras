// Aplicación de notas de crédito (fiscales e internas) a facturas del mismo proveedor. Sólo mueve los saldos individuales de los dos
// comprobantes: no hay orden de pago, movimiento de Tesorería ni numeración, y el saldo general de Cuenta Corriente no cambia. Cada acto es una
// transacción que reserva la identidad, bloquea los dos comprobantes en orden de id y recién entonces comprueba vigencia, fechas y saldos.
import { Prisma } from '@prisma/client'

import prismaGlobal from '../config/prismaGlobal.js'
import { actosDe } from './aplicacionesConsultaService.js'
import { bloquearFactura, crearExigirPermisos, FACTURA_ELEGIBLE } from './aplicacionesCuentaCorrienteService.js'
import { nombreRegistrado } from './detalleComprobanteService.js'
import { TIPO_CONFIRMACION_CONJUNTA } from './tiposOperacion.js'
import { CONDICION_DEFINITIVOS } from './listadoComprobantesService.js'
import { comoDate, crearNucleoTesoreria, diaDe, fechaDe, identidadDe, invalido, numeroId, rechazo, textoDe } from './tesoreriaMovimientosService.js'

export const NOTA_ELEGIBLE = Object.freeze({
  ...CONDICION_DEFINITIVOS,
  compras_comprobantes_tipo: { is: { produce: 'C', OR: [{ descrip_abrev: { startsWith: 'NCCmp_' } }, { descrip_abrev: 'NCInt_Cmp' }] } },
})
const INCLUIR = { compras_comprobantes_tipo: { select: { descripcion: true, descrip_abrev: true } } }
const INCLUIR_NOTA = { ...INCLUIR, compras_proveedores: { select: { razon_social: true } } }
// Datos con los que la pantalla arma la misma etiqueta que el detalle del comprobante.
const identificacionDe = (c) => ({
  tipo: c.compras_comprobantes_tipo.descripcion, tipo_codigo: c.compras_comprobantes_tipo.descrip_abrev,
  punto_venta: c.punto_venta, numero_comprobante: c.numero_comprobante,
})
// Los saldos de comprobantes tienen hasta seis decimales: se aplican completos, sin truncar a centavos.
const IMPORTE_EXACTO = /^\d{1,12}(\.\d{1,6})?$/

const exactoDe = (valor, mensaje) => {
  const texto = typeof valor === 'string' ? valor.trim() : ''
  if (!IMPORTE_EXACTO.test(texto)) throw invalido(mensaje)
  return new Prisma.Decimal(texto)
}
const facturaSalida = (f) => ({ id: f.id, ...identificacionDe(f), fecha: diaDe(f.fecha), saldo: f.saldo.toFixed(6) })
const aplicacionSalida = (a) => ({
  id: a.id, notaId: a.nota_credito_id, facturaId: a.factura_id, importe: a.importe.toFixed(6), fecha: diaDe(a.fecha), operadorUsuarioId: a.operador_usuario_id,
  ...(a.anulada_fecha ? { reversion: { fecha: diaDe(a.anulada_fecha), motivo: a.anulada_motivo, usuarioId: a.anulada_usuario_id } } : {}),
})
const efectosSalida = (aplicacion, nota, factura) => ({
  aplicacion: aplicacionSalida(aplicacion),
  nota: { id: nota.id, disponible: nota.saldo.toFixed(6) },
  factura: { id: factura.id, saldo: factura.saldo.toFixed(6) },
})

export const crearServicioAplicacionNotasCredito = ({ usuarios = prismaGlobal } = {}) => {
  const { exigirOperador, operar } = crearNucleoTesoreria({ usuarios })
  const exigirPermisos = crearExigirPermisos(exigirOperador)
  const confeccionar = (db, contexto) => exigirPermisos(db, contexto, ['confeccionar'])

  const puedeConfeccionar = async (db, contexto) => {
    try {
      await confeccionar(db, contexto)
      return true
    } catch (error) {
      if (error.status === 403) return false
      throw error
    }
  }

  // Todo lo que muestran el detalle de la nota y el diálogo. La consulta no exige permiso; aplicar y revertir, sí.
  const consultar = async (db, notaId, contexto) => {
    const id = numeroId(notaId, 'Nota de crédito no encontrada')
    const puedeOperar = await puedeConfeccionar(db, contexto)
    const { nota, facturas, filas } = await db.$transaction(async (tx) => {
      const encontrada = await tx.compras_comprobantes.findFirst({ where: { ...NOTA_ELEGIBLE, id }, include: INCLUIR_NOTA })
      if (!encontrada) throw rechazo('Nota de crédito no encontrada', 'NO_ENCONTRADO', 404)
      return {
        nota: encontrada,
        facturas: puedeOperar && encontrada.saldo.greaterThan(0) ? await tx.compras_comprobantes.findMany({
          where: { ...FACTURA_ELEGIBLE, proveedor_id: encontrada.proveedor_id, saldo: { gt: 0 } },
          include: INCLUIR, orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
        }) : [],
        filas: await tx.compras_cc_aplicaciones.findMany({
          where: { nota_credito_id: id }, orderBy: { id: 'asc' },
          include: { compras_factura: { include: INCLUIR }, compras_nota_debito: { include: INCLUIR }, operacion: { select: { tipo: true } } },
        }),
      }
    }, { isolationLevel: 'RepeatableRead' })

    const actos = await actosDe(db, filas)
    const nombres = new Map()
    for (const usuarioId of new Set(filas.flatMap((a) => [a.operador_usuario_id, a.anulada_usuario_id]).filter(Boolean))) {
      nombres.set(usuarioId, await nombreRegistrado(usuarios, usuarioId, contexto.empresaId))
    }
    return {
      nota: {
        id: nota.id, proveedorId: nota.proveedor_id, proveedor: nota.compras_proveedores.razon_social, ...identificacionDe(nota),
        fecha: diaDe(nota.fecha), disponible: nota.saldo.toFixed(6),
      },
      puedeOperar,
      facturas: facturas.map(facturaSalida),
      aplicaciones: filas.map((a) => {
        const destino = a.compras_factura ?? a.compras_nota_debito
        const base = aplicacionSalida(a)
        return {
          ...base,
          destino: { id: destino.id, ...identificacionDe(destino) },
          operador: nombres.get(a.operador_usuario_id) ?? null,
          acto: actos.get(a.id),
          ...(base.reversion ? { reversion: { ...base.reversion, operador: nombres.get(a.anulada_usuario_id) ?? null } } : {}),
          // Una aplicación anterior a este circuito no tiene identidad de operación: se muestra, pero no se revierte desde acá.
          // La de una confirmación conjunta se anula con todo su acto.
          revertible: puedeOperar && !a.anulada_fecha && Boolean(a.operacion_id) && a.operacion.tipo !== TIPO_CONFIRMACION_CONJUNTA,
        }
      }),
    }
  }

  // Orden estable por id para que dos actos sobre los mismos comprobantes no se crucen.
  const bloquearPar = async (tx, notaId, facturaId) => {
    let nota, factura
    for (const id of [notaId, facturaId].sort((a, b) => a - b)) {
      if (id === notaId) {
        await tx.$queryRaw`SELECT id FROM compras_comprobantes WHERE id = ${id} FOR UPDATE`
        nota = await tx.compras_comprobantes.findFirst({ where: { ...NOTA_ELEGIBLE, id }, include: INCLUIR_NOTA })
      } else {
        factura = await bloquearFactura(tx, id)
      }
    }
    if (!nota) throw rechazo('Nota de crédito no encontrada', 'NO_ENCONTRADO', 404)
    return { nota, factura }
  }
  // Mueve el mismo importe en los dos saldos (negativo al aplicar, positivo al revertir).
  const ajustarSaldos = async (tx, ids, variacion) => {
    const filas = []
    for (const id of ids) filas.push(await tx.compras_comprobantes.update({ where: { id }, data: { saldo: { increment: variacion }, updated_at: new Date() } }))
    return filas
  }

  // `saldoNota` y `saldoFactura` son los que el operador vio al confirmar: si cambiaron, debe revisar la aplicación.
  const aplicar = (db, notaId, cuerpo, contexto) => {
    const id = numeroId(notaId, 'Nota de crédito no encontrada')
    const facturaId = numeroId(cuerpo.facturaId, 'Factura no encontrada')
    const mensaje = 'El importe debe ser positivo, con hasta seis decimales'
    const importe = exactoDe(cuerpo.importe, mensaje)
    if (!importe.greaterThan(0)) throw invalido(mensaje)
    const vistoNota = exactoDe(cuerpo.saldoNota, 'Se debe informar el crédito disponible revisado')
    const vistoFactura = exactoDe(cuerpo.saldoFactura, 'Se debe informar el saldo de factura revisado')
    const fecha = fechaDe(cuerpo.fecha)
    const operacionId = identidadDe(cuerpo.operacionId)
    const datos = [id, facturaId, importe.toFixed(6), fecha, vistoNota.toFixed(6), vistoFactura.toFixed(6)]
    const alReintentar = (tx) => confeccionar(tx, contexto)

    return operar(db, { operacionId, tipo: 'APLICACION_NOTA_CREDITO', contexto, datos, alReintentar }, async (tx) => {
      await confeccionar(tx, contexto)
      if (id === facturaId) throw rechazo('La factura no admite la aplicación', 'FACTURA_NO_ELEGIBLE')
      const { nota, factura } = await bloquearPar(tx, id, facturaId)
      if (!factura || factura.proveedor_id !== nota.proveedor_id) {
        throw rechazo('La factura no existe, no es definitiva o no pertenece al proveedor de la nota', 'FACTURA_NO_ELEGIBLE')
      }
      for (const [dia, de] of [[diaDe(nota.fecha), 'la nota de crédito'], [diaDe(factura.fecha), 'la factura']]) {
        if (fecha < dia) throw rechazo(`La fecha de la aplicación no puede ser anterior a la de ${de} (${dia})`, 'FECHA_ANTERIOR')
      }
      const vigentes = { saldoNota: nota.saldo.toFixed(6), saldoFactura: factura.saldo.toFixed(6) }
      if (!nota.saldo.equals(vistoNota) || !factura.saldo.equals(vistoFactura)) {
        throw rechazo('Los saldos cambiaron: revise la aplicación antes de confirmar', 'SALDOS_CAMBIARON', 409, vigentes)
      }
      const maximo = Prisma.Decimal.min(nota.saldo, factura.saldo)
      if (importe.greaterThan(maximo)) {
        throw rechazo('El importe supera el máximo aplicable', 'IMPORTE_EXCEDE_SALDO', 409, { maximoAplicable: Prisma.Decimal.max(maximo, 0).toFixed(6) })
      }
      const aplicacion = await tx.compras_cc_aplicaciones.create({
        data: {
          proveedor_id: nota.proveedor_id, nota_credito_id: id, factura_id: facturaId, importe, fecha: comoDate(fecha),
          operador_usuario_id: contexto.usuarioId, operacion_id: operacionId,
        },
      })
      return { movimientos: [], cuentas: [], extra: efectosSalida(aplicacion, ...await ajustarSaldos(tx, [id, facturaId], importe.negated())) }
    })
  }

  const revertir = (db, notaId, aplicacionId, cuerpo, contexto) => {
    const id = numeroId(notaId, 'Nota de crédito no encontrada')
    const idAplicacion = numeroId(aplicacionId, 'Aplicación no encontrada')
    const fecha = fechaDe(cuerpo.fecha)
    const motivo = textoDe(cuerpo.motivo, 'El motivo es obligatorio y admite hasta 250 caracteres')
    const operacionId = identidadDe(cuerpo.operacionId)
    const alReintentar = (tx) => confeccionar(tx, contexto)

    return operar(db, { operacionId, tipo: 'REVERSION_APLICACION_NOTA_CREDITO', contexto, datos: [id, idAplicacion, fecha, motivo], alReintentar }, async (tx) => {
      await confeccionar(tx, contexto)
      // La nota y la factura de una aplicación no cambian: se leen para bloquearlas y el estado se vuelve a leer después.
      const vinculo = await tx.compras_cc_aplicaciones.findUnique({ where: { id: idAplicacion } })
      if (vinculo?.nota_credito_id !== id || !vinculo.factura_id || !vinculo.operacion_id) {
        throw rechazo('Aplicación de la nota de crédito no encontrada', 'NO_ENCONTRADO', 404)
      }
      const { tipo } = await tx.compras_tesoreria_operaciones.findUnique({ where: { id: vinculo.operacion_id }, select: { tipo: true } })
      if (tipo === TIPO_CONFIRMACION_CONJUNTA) {
        throw rechazo('Pertenece a una confirmación conjunta: se anula completa', 'ACTO_CONJUNTO', 409, { confirmacionId: vinculo.operacion_id })
      }
      await bloquearPar(tx, id, vinculo.factura_id)
      const aplicacion = await tx.compras_cc_aplicaciones.findUnique({ where: { id: idAplicacion } })
      if (aplicacion.anulada_fecha) throw rechazo('La aplicación ya fue revertida', 'ESTADO_INCOMPATIBLE')
      if (fecha < diaDe(aplicacion.fecha)) throw rechazo(`La fecha no puede ser anterior a la de la aplicación (${diaDe(aplicacion.fecha)})`, 'FECHA_ANTERIOR')

      const revertida = await tx.compras_cc_aplicaciones.update({
        where: { id: idAplicacion },
        data: { anulada_fecha: comoDate(fecha), anulada_usuario_id: contexto.usuarioId, anulada_motivo: motivo, anulacion_operacion_id: operacionId },
      })
      return { movimientos: [], cuentas: [], extra: efectosSalida(revertida, ...await ajustarSaldos(tx, [id, aplicacion.factura_id], aplicacion.importe)) }
    })
  }

  return { consultar, aplicar, revertir }
}
