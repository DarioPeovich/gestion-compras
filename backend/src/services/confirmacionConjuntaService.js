// Selección, confirmación y anulación conjunta de varios débitos y créditos de un proveedor (documento 14, sección 24). Los créditos elegidos se
// aplican primero, del más antiguo al más nuevo, sobre los débitos en el mismo orden; lo que falte lo cubre una sola Orden de Pago. Todas las
// aplicaciones del acto comparten su identidad. La orden admite varias líneas de medios de una misma Tesorería (sección 25), con un egreso por
// línea. Orden de bloqueo: pagos (id), comprobantes (id), cuentas financieras (id) y formulario.
import { Prisma } from '@prisma/client'

import { NOTA_ELEGIBLE } from './aplicacionNotasCreditoService.js'
import { rotuloDe } from './aplicacionesCuentaCorrienteService.js'
import { CONDICION_DEFINITIVOS } from './listadoComprobantesService.js'
import {
  bloquearCuentas, comoDate, diaDe, exigirFecha, fechaDe, identidadDe, invalido, numeroId, rechazo, textoDe,
} from './tesoreriaMovimientosService.js'
import { TIPO_CONFIRMACION_CONJUNTA } from './tiposOperacion.js'

const TIPO_ANULACION_CONJUNTA = 'ANULACION_CONJUNTA'
const ANULACIONES = ['DEVOLUCION_RECIBIDA', 'REGISTRO_ERRONEO']
const IMPORTE_EXACTO = /^\d{1,12}(\.\d{1,6})?$/
// El anticipo admite el rango vigente de su importe: hasta 13 cifras enteras.
const IMPORTE_EXACTO_ANTICIPO = /^\d{1,13}(\.\d{1,6})?$/
const CERO = new Prisma.Decimal(0)

const DEBITO_ELEGIBLE = Object.freeze({
  ...CONDICION_DEFINITIVOS,
  compras_comprobantes_tipo: {
    is: { produce: 'D', OR: [{ descrip_abrev: { startsWith: 'FacCmp_' } }, { descrip_abrev: { startsWith: 'NDCmp_' } }, { descrip_abrev: 'NDInt_Cmp' }] },
  },
})
const INCLUIR = { compras_comprobantes_tipo: { select: { descrip_abrev: true, descripcion: true } } }

const tipoDebito = (c) => (c.compras_comprobantes_tipo.descrip_abrev.startsWith('FacCmp_') ? 'FACTURA' : 'NOTA_DEBITO')
const claveDe = (tipo, id) => `${tipo}:${id}`
const suma = (filas) => filas.reduce((total, f) => total.plus(f.importe), CERO)
const enCentavos = (valor) => valor.decimalPlaces() <= 2
const decimales = (tipo) => (tipo === 'ANTICIPO' ? 2 : 6)
// Orden documentado: fecha del comprobante; a igual fecha, las notas antes que los anticipos; después el identificador.
const PRIORIDAD = { FACTURA: 0, NOTA_DEBITO: 0, NOTA_CREDITO: 0, ANTICIPO: 1 }
const enOrden = (a, b) => a.fecha.localeCompare(b.fecha) || PRIORIDAD[a.tipo] - PRIORIDAD[b.tipo] || a.id - b.id

const exactoDe = (valor, mensaje, formato = IMPORTE_EXACTO) => {
  const texto = typeof valor === 'string' ? valor.trim() : ''
  if (!formato.test(texto)) throw invalido(mensaje)
  return new Prisma.Decimal(texto)
}

// ── Entrada ────────────────────────────────────────────────────────────────
// `conSaldo`: al confirmar, cada fila informa además el saldo que el operador revisó.
const filasDe = (lista, tiposAdmitidos, conSaldo) => {
  if (!Array.isArray(lista)) throw invalido('La selección debe informar las listas de débitos y créditos')
  const vistas = new Set()
  return lista.map((fila) => {
    const tipo = fila?.tipo
    if (!tiposAdmitidos.includes(tipo)) throw invalido(`El tipo de cada fila debe ser ${tiposAdmitidos.join(' o ')}`)
    const id = numeroId(fila.id, 'Documento no encontrado')
    // Los débitos comparten la numeración de comprobantes: factura y nota de débito no pueden repetir el identificador.
    const clave = claveDe(tipo === 'ANTICIPO' ? 'ANTICIPO' : 'COMPROBANTE', id)
    if (vistas.has(clave)) throw invalido('La selección repite un documento')
    vistas.add(clave)
    const formato = tipo === 'ANTICIPO' ? IMPORTE_EXACTO_ANTICIPO : IMPORTE_EXACTO
    const importe = exactoDe(fila.importe, 'Cada importe debe ser positivo, con hasta seis decimales', formato)
    if (!importe.greaterThan(0)) throw invalido('Cada importe debe ser positivo, con hasta seis decimales')
    if (tipo === 'ANTICIPO' && !enCentavos(importe)) throw invalido('El importe de un anticipo admite hasta dos decimales')
    if (!conSaldo) return { tipo, id, importe }
    const visto = exactoDe(fila.saldo, 'Se debe informar el saldo revisado de cada fila', formato)
    if (tipo === 'ANTICIPO' && !enCentavos(visto)) throw invalido('El saldo de un anticipo admite hasta dos decimales')
    return { tipo, id, importe, visto }
  })
}

const seleccionDe = (cuerpo, conSaldo) => {
  const proveedorId = numeroId(cuerpo.proveedorId, 'Proveedor no encontrado')
  const debitos = filasDe(cuerpo.debitos, ['FACTURA', 'NOTA_DEBITO'], conSaldo)
  const creditos = filasDe(cuerpo.creditos ?? [], ['NOTA_CREDITO', 'ANTICIPO'], conSaldo)
  if (debitos.length === 0) throw invalido('La selección necesita al menos un débito')
  const totalDebitos = suma(debitos)
  const totalCreditos = suma(creditos)
  if (totalCreditos.greaterThan(totalDebitos)) throw rechazo('Los créditos superan a los débitos seleccionados', 'CREDITOS_SUPERAN_DEBITOS')
  const neto = totalDebitos.minus(totalCreditos)
  if (!enCentavos(neto)) {
    throw rechazo('El importe a pagar no se puede expresar en centavos: revise la selección', 'DISTRIBUCION_NO_REPRESENTABLE', 409, { neto: neto.toFixed(6) })
  }
  return { proveedorId, debitos, creditos, totalDebitos, totalCreditos, neto }
}

// ── Documentos vigentes ────────────────────────────────────────────────────
// Devuelve cada fila pedida con su documento, comprobando que exista, sea elegible y pertenezca al proveedor.
const documentosDe = async (db, { proveedorId, debitos, creditos }) => {
  const comprobantes = async (filas, condicion) => (filas.length === 0 ? [] : db.compras_comprobantes.findMany({
    where: { ...condicion, proveedor_id: proveedorId, id: { in: filas.map((f) => f.id) } }, include: INCLUIR,
  }))
  const notas = creditos.filter((c) => c.tipo === 'NOTA_CREDITO')
  const anticipos = creditos.filter((c) => c.tipo === 'ANTICIPO')
  const porClave = new Map()
  for (const c of await comprobantes(debitos, DEBITO_ELEGIBLE)) porClave.set(claveDe(tipoDebito(c), c.id), c)
  for (const c of await comprobantes(notas, NOTA_ELEGIBLE)) porClave.set(claveDe('NOTA_CREDITO', c.id), c)
  if (anticipos.length > 0) {
    const filas = await db.compras_pagos.findMany({ where: { id: { in: anticipos.map((a) => a.id) }, proveedor_id: proveedorId, es_anticipo: true } })
    for (const p of filas) porClave.set(claveDe('ANTICIPO', p.id), p)
  }
  const completar = (fila) => {
    const documento = porClave.get(claveDe(fila.tipo, fila.id))
    if (!documento) {
      throw rechazo('Un documento de la selección no existe, no es definitivo o no pertenece al proveedor', 'DOCUMENTO_NO_ELEGIBLE', 409, { tipo: fila.tipo, id: fila.id })
    }
    return {
      ...fila, fecha: diaDe(documento.fecha), saldo: documento.saldo,
      comprobante: fila.tipo === 'ANTICIPO' ? rotuloOrden(documento) : rotuloDe(documento),
    }
  }
  return { debitos: debitos.map(completar).sort(enOrden), creditos: creditos.map(completar).sort(enOrden) }
}
const rotuloOrden = (p) => `OrdPago ${String(p.punto_venta).padStart(4, '0')}-${String(p.numero).padStart(8, '0')}`

const exigirImportes = (filas) => {
  for (const f of filas) {
    if (f.importe.greaterThan(f.saldo)) {
      throw rechazo('Un importe supera el saldo disponible', 'IMPORTE_EXCEDE_SALDO', 409, { tipo: f.tipo, id: f.id, saldo: f.saldo.toFixed(decimales(f.tipo)) })
    }
  }
}

// ── Distribución ───────────────────────────────────────────────────────────
// Recibe las filas ya ordenadas. No redondea: si un cruce en centavos (anticipo u orden) no resulta exacto, se rechaza la selección.
export const distribuir = (debitos, creditos) => {
  const pendientes = debitos.map((d) => ({ d, resto: d.importe }))
  const cruces = []
  const cruzar = (origen, origenId, pendiente, importe) => {
    if (origen !== 'NOTA_CREDITO' && !enCentavos(importe)) {
      throw rechazo(
        'La distribución no se puede expresar respetando las precisiones: revise la selección', 'DISTRIBUCION_NO_REPRESENTABLE', 409,
        { origen, origenId, debitoId: pendiente.d.id, importe: importe.toFixed(6) },
      )
    }
    cruces.push({ origen, origenId, debitoTipo: pendiente.d.tipo, debitoId: pendiente.d.id, importe })
    pendiente.resto = pendiente.resto.minus(importe)
  }
  for (const credito of creditos) {
    let disponible = credito.importe
    for (const pendiente of pendientes) {
      if (disponible.isZero()) break
      if (pendiente.resto.isZero()) continue
      const importe = Prisma.Decimal.min(disponible, pendiente.resto)
      cruzar(credito.tipo, credito.id, pendiente, importe)
      disponible = disponible.minus(importe)
    }
  }
  for (const pendiente of pendientes) if (!pendiente.resto.isZero()) cruzar('ORDEN_PAGO', null, pendiente, pendiente.resto)
  return cruces
}

// ── Salida ─────────────────────────────────────────────────────────────────
const cruceSalida = (c) => ({ ...c, importe: c.importe.toFixed(c.origen === 'NOTA_CREDITO' ? 6 : 2) })
const filaPreparada = (f) => ({
  tipo: f.tipo, id: f.id, comprobante: f.comprobante, fecha: f.fecha, saldo: f.saldo.toFixed(decimales(f.tipo)),
  importe: f.importe.toFixed(decimales(f.tipo)), saldoResultante: f.saldo.minus(f.importe).toFixed(decimales(f.tipo)),
})
const totales = ({ totalDebitos, totalCreditos, neto }) => ({ totalDebitos: totalDebitos.toFixed(6), totalCreditos: totalCreditos.toFixed(6), neto: neto.toFixed(2) })

export const crearConfirmacionesConjuntas = ({ operar, exigirPermisos, exigirAcceso, lineaDe, exigirCuentaDeEgreso, exigirEgresoPosible, crearOrden, registrarEgreso, ordenSalida }) => {
  const exigirProveedorDe = async (db, proveedorId) => {
    if (!await db.compras_proveedores.findUnique({ where: { id: proveedorId }, select: { id: true } })) throw rechazo('Proveedor no encontrado', 'NO_ENCONTRADO', 404)
  }

  const pendientesDeProveedor = async (db, proveedorId, contexto) => {
    await exigirPermisos(db, contexto, ['confeccionar'])
    const id = numeroId(proveedorId, 'Proveedor no encontrado')
    await exigirProveedorDe(db, id)
    const consulta = { orderBy: [{ fecha: 'asc' }, { id: 'asc' }], include: INCLUIR }
    const [debitos, notas, anticipos] = await db.$transaction(async (tx) => [
      await tx.compras_comprobantes.findMany({ where: { ...DEBITO_ELEGIBLE, proveedor_id: id, saldo: { gt: 0 } }, ...consulta }),
      await tx.compras_comprobantes.findMany({ where: { ...NOTA_ELEGIBLE, proveedor_id: id, saldo: { gt: 0 } }, ...consulta }),
      await tx.compras_pagos.findMany({ where: { proveedor_id: id, es_anticipo: true, estado: 'EJECUTADA', saldo: { gt: 0 } }, orderBy: consulta.orderBy }),
    ], { isolationLevel: 'RepeatableRead' })
    const comprobante = (tipo, c) => ({
      tipo, id: c.id, comprobante: rotuloDe(c), descripcion: c.compras_comprobantes_tipo.descripcion,
      fecha: diaDe(c.fecha), total: c.total.toFixed(6), saldo: c.saldo.toFixed(6),
    })
    return {
      // El vencimiento es el registrado en el comprobante; sin registro va nulo, no se calcula.
      debitos: debitos.map((c) => ({ ...comprobante(tipoDebito(c), c), vencimiento: c.fecha_vto ? diaDe(c.fecha_vto) : null })),
      creditos: [
        ...notas.map((c) => comprobante('NOTA_CREDITO', c)),
        ...anticipos.map((p) => ({
          tipo: 'ANTICIPO', id: p.id, comprobante: rotuloOrden(p), descripcion: 'Anticipo', fecha: diaDe(p.fecha),
          total: p.importe_total.toFixed(2), saldo: p.saldo.toFixed(2),
        })),
      ].sort(enOrden),
    }
  }

  // Sólo lectura: no reserva, numera ni persiste.
  const prepararConjunta = async (db, cuerpo, contexto) => {
    await exigirPermisos(db, contexto, ['confeccionar'])
    const pedido = seleccionDe(cuerpo, false)
    const { debitos, creditos } = await db.$transaction((tx) => documentosDe(tx, pedido), { isolationLevel: 'RepeatableRead' })
    exigirImportes([...debitos, ...creditos])
    const cruces = distribuir(debitos, creditos)
    return {
      proveedorId: pedido.proveedorId,
      debitos: debitos.map(filaPreparada),
      creditos: creditos.map(filaPreparada),
      cruces: cruces.map(cruceSalida),
      ...totales(pedido),
      fechaMinima: [...debitos, ...creditos].map((f) => f.fecha).sort().at(-1),
    }
  }

  const bloquear = async (tx, pagos, comprobantes) => {
    for (const id of [...new Set(pagos)].sort((a, b) => a - b)) await tx.$queryRaw`SELECT id FROM compras_pagos WHERE id = ${id} FOR UPDATE`
    for (const id of [...new Set(comprobantes)].sort((a, b) => a - b)) await tx.$queryRaw`SELECT id FROM compras_comprobantes WHERE id = ${id} FOR UPDATE`
  }
  // Mueve los saldos individuales: `signo` -1 al confirmar y 1 al anular.
  const ajustarSaldos = async (tx, comprobantes, anticipos, signo) => {
    const saldos = []
    for (const [modelo, filas] of [[tx.compras_comprobantes, comprobantes], [tx.compras_pagos, anticipos]]) {
      for (const f of filas) {
        const { saldo } = await modelo.update({ where: { id: f.id }, data: { saldo: { increment: f.importe.times(signo) }, updated_at: new Date() } })
        saldos.push({ tipo: f.tipo, id: f.id, saldo: saldo.toFixed(decimales(f.tipo)) })
      }
    }
    return saldos
  }

  // Medios del dinero nuevo. `medios` es la lista de líneas; sin ella rige el contrato de un solo medio, cuyo importe es el neto.
  const pagoDe = (cuerpo, neto) => {
    const tesoreriaId = numeroId(cuerpo.tesoreriaId, 'Tesorería no encontrada')
    if (cuerpo.medios === undefined) {
      return { tesoreriaId, unico: true, lineas: [lineaDe({ ...cuerpo, importe: neto.toFixed(2) })], confirmadas: cuerpo.confirmarSaldoNegativo === true }
    }
    if (!Array.isArray(cuerpo.medios) || cuerpo.medios.length === 0) throw invalido('La orden necesita al menos un medio de pago')
    if (['medio', 'cuentaId', 'referencia'].some((campo) => cuerpo[campo] !== undefined)) throw invalido('Se informa la lista de medios o un único medio, no ambos')
    const lineas = cuerpo.medios.map(lineaDe)
    const total = suma(lineas)
    if (!total.equals(neto)) {
      throw rechazo('La suma de los medios no coincide con el importe a pagar', 'MEDIOS_NO_COINCIDEN', 409, { neto: neto.toFixed(2), total: total.toFixed(2) })
    }
    const confirmadas = cuerpo.confirmarSaldosNegativos ?? []
    if (!Array.isArray(confirmadas)) throw invalido('confirmarSaldosNegativos es la lista de cuentas confirmadas')
    return { tesoreriaId, unico: false, lineas, confirmadas: confirmadas.map(Number) }
  }
  // Fondos, apertura y fecha por cuenta, sobre el total de sus líneas. Con varios medios se informan juntas todas las cuentas bancarias a confirmar.
  const exigirFondosDe = async (tx, cuentas, { unico, lineas, confirmadas }, fecha) => {
    const negativas = []
    for (const cuenta of cuentas) {
      const importe = suma(lineas.filter((l) => l.cuentaId === cuenta.id))
      try {
        await exigirEgresoPosible(tx, cuenta, { importe, fecha }, unico ? confirmadas : confirmadas.includes(cuenta.id))
      } catch (error) {
        if (unico || error.code !== 'CONFIRMAR_SALDO_NEGATIVO') throw error
        negativas.push(error.detalle)
      }
    }
    if (negativas.length > 0) {
      throw rechazo('Cuentas bancarias quedarán con saldo negativo: se requiere confirmar cada una', 'CONFIRMAR_SALDO_NEGATIVO', 409, { cuentas: negativas })
    }
  }

  const confirmarConjunta = async (db, cuerpo, contexto) => {
    const pedido = seleccionDe(cuerpo, true)
    const { proveedorId, neto } = pedido
    const hayPago = !neto.isZero()
    // Sin dinero nuevo no se usan medio, cuenta ni Tesorería.
    const dinero = hayPago ? pagoDe(cuerpo, neto) : null
    const fecha = fechaDe(cuerpo.fecha)
    const operacionId = identidadDe(cuerpo.operacionId)
    const huellaDe = (filas) => [...filas].sort((a, b) => a.tipo.localeCompare(b.tipo) || a.id - b.id)
      .map((f) => [f.tipo, f.id, f.importe.toFixed(6), f.visto.toFixed(6)])
    // Con un solo medio se conserva la huella anterior, para recuperar actos ya registrados.
    const huellaDinero = () => {
      const { tesoreriaId, unico, lineas } = dinero
      if (unico) return [tesoreriaId, lineas[0].cuentaId, lineas[0].medio, lineas[0].referencia]
      return [tesoreriaId, lineas.map((l) => JSON.stringify([l.cuentaId, l.medio, l.referencia, l.importe.toFixed(2)])).sort()]
    }
    const datos = [proveedorId, huellaDe(pedido.debitos), huellaDe(pedido.creditos), fecha, hayPago ? huellaDinero() : null]
    const permisos = hayPago ? ['confeccionar', 'ejecutar'] : ['confeccionar']
    const alReintentar = (tx) => exigirPermisos(tx, contexto, permisos)

    return operar(db, { operacionId, tipo: TIPO_CONFIRMACION_CONJUNTA, contexto, datos, alReintentar }, async (tx, registrar) => {
      await exigirPermisos(tx, contexto, permisos)
      const anticiposPedidos = pedido.creditos.filter((c) => c.tipo === 'ANTICIPO').map((c) => c.id)
      const comprobantesPedidos = [...pedido.debitos, ...pedido.creditos.filter((c) => c.tipo === 'NOTA_CREDITO')].map((f) => f.id)
      await bloquear(tx, anticiposPedidos, comprobantesPedidos)
      let cuentas = []
      const cuentaDe = (id) => cuentas.find((c) => c.id === id)
      if (hayPago) {
        cuentas = await bloquearCuentas(tx, [...new Set(dinero.lineas.map((l) => l.cuentaId))].sort((a, b) => a - b))
        for (const l of dinero.lineas) await exigirCuentaDeEgreso(tx, cuentaDe(l.cuentaId), { tesoreriaId: dinero.tesoreriaId, medio: l.medio }, contexto)
      }

      const { debitos, creditos } = await documentosDe(tx, pedido)
      const todas = [...debitos, ...creditos]
      const cambios = todas.filter((f) => !f.saldo.equals(f.visto)).map((f) => ({ tipo: f.tipo, id: f.id, saldo: f.saldo.toFixed(decimales(f.tipo)) }))
      if (cambios.length > 0) throw rechazo('Los saldos cambiaron: revise la selección antes de confirmar', 'SALDOS_CAMBIARON', 409, { cambios })
      exigirImportes(todas)
      const posterior = todas.filter((f) => fecha < f.fecha).sort((a, b) => b.fecha.localeCompare(a.fecha))[0]
      if (posterior) {
        throw rechazo(`La fecha no puede ser anterior a la de ${posterior.comprobante} (${posterior.fecha})`, 'FECHA_ANTERIOR', 409, { tipo: posterior.tipo, id: posterior.id })
      }
      const cruces = distribuir(debitos, creditos)

      let pago, filas
      if (hayPago) {
        await exigirFondosDe(tx, cuentas, dinero, fecha)
        ;({ pago, filas } = await crearOrden(tx, { proveedorId, tesoreriaId: dinero.tesoreriaId, importe: neto, fecha, operacionId, lineas: dinero.lineas }, contexto, { saldo: 0 }))
      }
      const aplicaciones = []
      for (const c of cruces) {
        const { id } = await tx.compras_cc_aplicaciones.create({
          data: {
            proveedor_id: proveedorId, importe: c.importe, fecha: comoDate(fecha), operador_usuario_id: contexto.usuarioId, operacion_id: operacionId,
            ...(c.origen === 'NOTA_CREDITO' ? { nota_credito_id: c.origenId } : { pago_id: c.origen === 'ANTICIPO' ? c.origenId : pago.id }),
            ...(c.debitoTipo === 'FACTURA' ? { factura_id: c.debitoId } : { nota_debito_id: c.debitoId }),
          },
        })
        aplicaciones.push({ id, ...cruceSalida(c) })
      }
      const saldos = await ajustarSaldos(tx, [...debitos, ...creditos.filter((c) => c.tipo === 'NOTA_CREDITO')], creditos.filter((c) => c.tipo === 'ANTICIPO'), -1)
      const movimientos = []
      for (const fila of filas ?? []) movimientos.push(await registrarEgreso(registrar, cuentaDe(fila.cuenta_id), pago, fila, fecha))
      const medios = () => filas.map((f) => ({ id: f.id, medio: f.medio, cuentaId: f.cuenta_id, importe: f.importe.toFixed(2), referencia: f.referencia }))
      return {
        movimientos, cuentas,
        extra: {
          confirmacion: { id: operacionId, proveedorId, fecha, ...totales(pedido), aplicaciones, documentos: saldos },
          ...(hayPago ? {
            ordenPago: ordenSalida(pago, {
              modalidad: 'CONJUNTA',
              ...(dinero.unico ? { cuentaId: filas[0].cuenta_id, medio: filas[0].medio, referencia: filas[0].referencia } : {}),
              medios: medios(),
            }),
          } : {}),
        },
      }
    })
  }

  // Anula todo el acto: aplicaciones, saldos y, si hubo, la orden y su egreso en la cuenta original.
  const anularConjunta = async (db, confirmacionId, cuerpo, contexto) => {
    const id = identidadDe(confirmacionId)
    const fecha = fechaDe(cuerpo.fecha)
    const motivo = textoDe(cuerpo.motivo, 'El motivo es obligatorio y admite hasta 250 caracteres')
    const tipo = cuerpo.tipo ?? null
    const operacionId = identidadDe(cuerpo.operacionId)
    const permisosDe = async (tx) => (await tx.compras_pagos.count({ where: { operacion_id: id } }) > 0 ? ['ejecutar'] : ['confeccionar'])
    const alReintentar = async (tx) => exigirPermisos(tx, contexto, await permisosDe(tx))

    return operar(db, { operacionId, tipo: TIPO_ANULACION_CONJUNTA, contexto, datos: [id, fecha, tipo, motivo], alReintentar }, async (tx, registrar) => {
      const acto = await tx.compras_tesoreria_operaciones.findUnique({ where: { id }, select: { tipo: true } })
      if (acto?.tipo !== TIPO_CONFIRMACION_CONJUNTA) throw rechazo('Confirmación no encontrada', 'NO_ENCONTRADO', 404)
      await exigirPermisos(tx, contexto, await permisosDe(tx))
      const delActo = { where: { operacion_id: id }, orderBy: { id: 'asc' } }
      // Los documentos y la orden del acto no cambian: se leen para bloquearlos y su estado se vuelve a leer después.
      const vinculos = await tx.compras_cc_aplicaciones.findMany(delActo)
      const orden = await tx.compras_pagos.findUnique({ where: { operacion_id: id }, include: { movimientos: { orderBy: { id: 'asc' } } } })
      // Cada egreso se devuelve a la cuenta de la que salió, tenga o no habilitado hoy el medio.
      const egresos = orden ? orden.movimientos.filter((m) => m.clase === 'EGRESO') : []
      if (orden && !ANULACIONES.includes(tipo)) throw invalido('El tipo de anulación debe ser DEVOLUCION_RECIBIDA o REGISTRO_ERRONEO')
      const anticipoDe = (a) => (a.pago_id && a.pago_id !== orden?.id ? a.pago_id : null)
      await bloquear(
        tx, [...vinculos.map(anticipoDe), orden?.id].filter(Boolean),
        vinculos.flatMap((a) => [a.factura_id, a.nota_debito_id, a.nota_credito_id]).filter(Boolean),
      )
      let cuentas = []
      if (orden) {
        cuentas = await bloquearCuentas(tx, [...new Set(egresos.map((m) => m.cuenta_id))].sort((a, b) => a - b))
        await exigirAcceso(tx, cuentas, contexto)
      }
      const aplicaciones = await tx.compras_cc_aplicaciones.findMany(delActo)
      if (aplicaciones.some((a) => a.anulada_fecha)) throw rechazo('La confirmación ya fue anulada', 'ESTADO_INCOMPATIBLE')
      const confirmada = diaDe(aplicaciones[0].fecha)
      if (fecha < confirmada) throw rechazo(`La fecha no puede ser anterior a la de la confirmación (${confirmada})`, 'FECHA_ANTERIOR')
      for (const cuenta of cuentas) await exigirFecha(tx, cuenta, fecha)

      await tx.compras_cc_aplicaciones.updateMany({
        where: { operacion_id: id },
        data: { anulada_fecha: comoDate(fecha), anulada_usuario_id: contexto.usuarioId, anulada_motivo: motivo, anulacion_operacion_id: operacionId },
      })
      const acumulado = new Map()
      const acumular = (tipoDocumento, documentoId, importe) => {
        if (!documentoId) return
        const clave = claveDe(tipoDocumento, documentoId)
        acumulado.set(clave, { tipo: tipoDocumento, id: documentoId, importe: importe.plus(acumulado.get(clave)?.importe ?? CERO) })
      }
      for (const a of aplicaciones) {
        acumular('FACTURA', a.factura_id, a.importe)
        acumular('NOTA_DEBITO', a.nota_debito_id, a.importe)
        acumular('NOTA_CREDITO', a.nota_credito_id, a.importe)
        acumular('ANTICIPO', anticipoDe(a), a.importe)
      }
      const filas = [...acumulado.values()]
      const documentos = await ajustarSaldos(tx, filas.filter((f) => f.tipo !== 'ANTICIPO'), filas.filter((f) => f.tipo === 'ANTICIPO'), 1)

      const movimientos = []
      let anulada
      if (orden) {
        anulada = await tx.compras_pagos.update({
          where: { id: orden.id },
          data: {
            estado: 'ANULADA', saldo: 0, anulacion_operacion_id: operacionId, anulacion_tipo: tipo, anulacion_fecha: comoDate(fecha),
            anulacion_usuario_id: contexto.usuarioId, anulacion_motivo: motivo, anulado_at: new Date(), updated_at: new Date(),
          },
        })
        for (const original of egresos) {
          movimientos.push(await registrar(cuentas.find((c) => c.id === original.cuenta_id), {
            clase: 'REVERSION', sentido: 'ENTRADA', importe: original.importe, fecha_efectiva: fecha, concepto: motivo,
            pago_id: orden.id, pago_medio_id: original.pago_medio_id, movimiento_original_id: original.id,
          }))
        }
      }
      return {
        movimientos, cuentas,
        extra: {
          anulacion: { confirmacionId: id, fecha, motivo, usuarioId: contexto.usuarioId, ...(orden ? { tipo } : {}), documentos },
          ...(anulada ? { ordenPago: ordenSalida(anulada, { modalidad: 'CONJUNTA' }) } : {}),
        },
      }
    })
  }

  return { pendientesDeProveedor, prepararConjunta, confirmarConjunta, anularConjunta }
}
