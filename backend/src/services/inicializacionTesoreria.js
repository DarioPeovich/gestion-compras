// Registros mínimos de Tesorería por empresa (documento 14, sección 18.2). Se identifican por una clave de sistema estable, no por el nombre:
// inicializar sólo crea lo que falta y nunca modifica lo existente. No asigna responsables, no autoriza operadores ni registra fondos.
// El medio de pago predeterminado se habilita sólo al crear la caja: repetir la inicialización no repone uno deshabilitado.
import { medioPredeterminado } from './mediosPago.js'

export const CLAVE_TESORERIA_GENERAL = 'TESORERIA_GENERAL'
export const CLAVE_CAJA_GENERAL = 'CAJA_GENERAL'

const faltantesDe = async (db) => {
  const tesoreria = await db.compras_tesorerias.findUnique({ where: { clave_sistema: CLAVE_TESORERIA_GENERAL }, select: { id: true } })
  const caja = await db.compras_cuentas_financieras.findUnique({ where: { clave_sistema: CLAVE_CAJA_GENERAL }, select: { id: true } })
  return [...(tesoreria ? [] : [CLAVE_TESORERIA_GENERAL]), ...(caja ? [] : [CLAVE_CAJA_GENERAL])]
}

export const verificarTesoreria = async (db) => ({ faltantes: await faltantesDe(db) })

export const inicializarTesoreria = (db) => db.$transaction(async (tx) => {
  const antes = await faltantesDe(tx)
  if (antes.length > 0) {
    // skipDuplicates: si otra ejecución insertó la clave en el intervalo, no se duplica ni se pisa.
    await tx.compras_tesorerias.createMany({ data: [{ nombre: 'Tesorería General', clave_sistema: CLAVE_TESORERIA_GENERAL }], skipDuplicates: true })
    const { id } = await tx.compras_tesorerias.findUnique({ where: { clave_sistema: CLAVE_TESORERIA_GENERAL }, select: { id: true } })
    const { count } = await tx.compras_cuentas_financieras.createMany({
      data: [{ tesoreria_id: id, nombre: 'Caja General', tipo: 'CAJA', moneda: 'ARS', clave_sistema: CLAVE_CAJA_GENERAL }],
      skipDuplicates: true,
    })
    if (count > 0) {
      const caja = await tx.compras_cuentas_financieras.findUnique({ where: { clave_sistema: CLAVE_CAJA_GENERAL }, select: { id: true } })
      await tx.compras_cuentas_medios_pago.createMany({ data: [{ cuenta_id: caja.id, medio: medioPredeterminado('CAJA') }] })
    }
  }
  return { faltantes: await faltantesDe(tx), creados: antes }
})
