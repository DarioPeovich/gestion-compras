import assert from 'node:assert/strict'
import test from 'node:test'

import {
  desconectarPrismasEmpresa,
  obtenerPrismaEmpresa,
} from '../src/config/prismaEmpresaManager.js'
import {
  NumeracionInternaError,
  obtenerSiguienteNumeracionInterna,
} from '../src/services/numeracionInternaService.js'

const testDb = process.env.RUN_FORMULARIOS_GENERALES_DB_TESTS === '1'
  ? test
  : test.skip

testDb('formularios generales: migración, unicidad, concurrencia, rollback y aislamiento', async () => {
  const db = obtenerPrismaEmpresa('ses_compras_baseline_test')
  const comprasDev = obtenerPrismaEmpresa('compras_dev')
  const formulariosComprasDevAntes = await comprasDev.compras_formularios.findMany({
    where: { comprobante_tipo_id: { in: [11, 12] } },
    orderBy: { comprobante_tipo_id: 'asc' },
  })
  const generalesIniciales = await db.compras_formularios.findMany({
    where: {
      puesto_emision_id: null,
      comprobante_tipo_id: { in: [11, 12] },
    },
    orderBy: { comprobante_tipo_id: 'asc' },
  })

  assert.deepEqual(
    generalesIniciales.map((formulario) => ({
      tipo: formulario.comprobante_tipo_id,
      puesto: formulario.puesto_emision_id,
      prefijo: formulario.prefijo_nro,
      ultimo: Number(formulario.ultimo_numero),
    })),
    [
      { tipo: 11, puesto: null, prefijo: 1, ultimo: 25 },
      { tipo: 12, puesto: null, prefijo: 2, ultimo: 8 },
    ],
  )

  try {
    await assert.rejects(
      db.compras_formularios.create({
        data: {
          puesto_emision_id: null,
          comprobante_tipo_id: 11,
          prefijo_nro: 3,
        },
      }),
      (error) => error?.code === 'P2002',
    )

    await db.compras_formularios.createMany({
      data: [
        { puesto_emision_id: 1, comprobante_tipo_id: 11, prefijo_nro: 10 },
        { puesto_emision_id: 2, comprobante_tipo_id: 11, prefijo_nro: 20 },
      ],
    })

    const porPuesto = await db.$transaction((tx) =>
      obtenerSiguienteNumeracionInterna(tx, {
        puestoEmisionId: 2,
        comprobanteTipoId: 11,
      }),
    )
    assert.equal(porPuesto.puestoEmisionId, 2)
    assert.equal(porPuesto.prefijoNro, 20)
    assert.equal(porPuesto.numero, 1)

    const nd1 = await db.$transaction((tx) =>
      obtenerSiguienteNumeracionInterna(tx, {
        puestoEmisionId: null,
        comprobanteTipoId: 11,
      }),
    )
    const nc1 = await db.$transaction((tx) =>
      obtenerSiguienteNumeracionInterna(tx, {
        puestoEmisionId: null,
        comprobanteTipoId: 12,
      }),
    )
    assert.deepEqual(
      [nd1.puestoEmisionId, nd1.numero, nc1.puestoEmisionId, nc1.numero],
      [null, 26, null, 9],
    )

    const concurrentes = await Promise.all([
      db.$transaction((tx) => obtenerSiguienteNumeracionInterna(tx, {
        puestoEmisionId: null,
        comprobanteTipoId: 11,
      })),
      db.$transaction((tx) => obtenerSiguienteNumeracionInterna(tx, {
        puestoEmisionId: null,
        comprobanteTipoId: 11,
      })),
    ])
    assert.deepEqual(
      concurrentes.map(({ numero }) => numero).sort((a, b) => a - b),
      [27, 28],
    )

    await assert.rejects(
      db.$transaction(async (tx) => {
        await obtenerSiguienteNumeracionInterna(tx, {
          puestoEmisionId: null,
          comprobanteTipoId: 12,
        })
        throw new Error('ROLLBACK_FORMULARIO_GENERAL')
      }),
      /ROLLBACK_FORMULARIO_GENERAL/,
    )
    const ncTrasRollback = await db.compras_formularios.findFirstOrThrow({
      where: { puesto_emision_id: null, comprobante_tipo_id: 12 },
    })
    assert.equal(Number(ncTrasRollback.ultimo_numero), 9)

    await db.compras_formularios.update({
      where: { id: ncTrasRollback.id },
      data: { activo: false },
    })
    await assert.rejects(
      db.$transaction((tx) => obtenerSiguienteNumeracionInterna(tx, {
        puestoEmisionId: null,
        comprobanteTipoId: 12,
      })),
      (error) => error instanceof NumeracionInternaError && error.statusCode === 409,
    )

    await assert.rejects(
      db.$transaction((tx) => obtenerSiguienteNumeracionInterna(tx, {
        puestoEmisionId: null,
        comprobanteTipoId: 10,
      })),
      (error) => error instanceof NumeracionInternaError && error.statusCode === 409,
    )

    const formulariosComprasDevDespues = await comprasDev.compras_formularios.findMany({
      where: { comprobante_tipo_id: { in: [11, 12] } },
      orderBy: { comprobante_tipo_id: 'asc' },
    })
    assert.deepEqual(formulariosComprasDevDespues, formulariosComprasDevAntes)
  } finally {
    await db.compras_formularios.deleteMany({
      where: {
        puesto_emision_id: { in: [1, 2] },
        comprobante_tipo_id: 11,
      },
    })
    for (const formulario of generalesIniciales) {
      await db.compras_formularios.update({
        where: { id: formulario.id },
        data: {
          ultimo_numero: formulario.ultimo_numero,
          activo: formulario.activo,
        },
      })
    }
  }
})

test.after(async () => {
  await desconectarPrismasEmpresa()
})
