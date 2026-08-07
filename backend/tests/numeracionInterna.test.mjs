import assert from 'node:assert/strict'
import test from 'node:test'

import prisma from '../src/config/prisma.js'
import {
  NumeracionInternaError,
  ValidacionNotaInternaError,
  obtenerPuestoEmisionConfigurado,
  obtenerSiguienteNumeracionInterna,
  validarDatosNotaInterna,
} from '../src/services/numeracionInternaService.js'

test('valida el puesto de emisión configurado', () => {
  const valorAnterior = process.env.COMPRAS_PUESTO_EMISION_ID
  process.env.COMPRAS_PUESTO_EMISION_ID = '1'

  try {
    assert.equal(obtenerPuestoEmisionConfigurado(), 1)
  } finally {
    if (valorAnterior === undefined) delete process.env.COMPRAS_PUESTO_EMISION_ID
    else process.env.COMPRAS_PUESTO_EMISION_ID = valorAnterior
  }
})

test('rechaza una configuración de puesto inválida', () => {
  const valorAnterior = process.env.COMPRAS_PUESTO_EMISION_ID
  process.env.COMPRAS_PUESTO_EMISION_ID = 'abc'

  try {
    assert.throws(
      () => obtenerPuestoEmisionConfigurado(),
      (error) => error instanceof NumeracionInternaError && error.statusCode === 500
    )
  } finally {
    if (valorAnterior === undefined) delete process.env.COMPRAS_PUESTO_EMISION_ID
    else process.env.COMPRAS_PUESTO_EMISION_ID = valorAnterior
  }
})

test('rechaza una configuración de puesto ausente', () => {
  const valorAnterior = process.env.COMPRAS_PUESTO_EMISION_ID
  delete process.env.COMPRAS_PUESTO_EMISION_ID

  try {
    assert.throws(
      () => obtenerPuestoEmisionConfigurado(),
      (error) => error instanceof NumeracionInternaError && error.statusCode === 500
    )
  } finally {
    if (valorAnterior !== undefined) process.env.COMPRAS_PUESTO_EMISION_ID = valorAnterior
  }
})

const datosValidos = {
  proveedorId: 1,
  fecha: '2026-08-07',
  motivo: 'Ajuste interno',
  total: 100,
  items: [],
}

test('valida motivo, total y ausencia de artículos en notas internas', () => {
  const casos = [
    [{ motivo: '' }, 'El motivo es obligatorio'],
    [{ motivo: '   ' }, 'El motivo es obligatorio'],
    [{ total: 0 }, 'El total debe ser mayor que cero'],
    [{ total: -1 }, 'El total debe ser mayor que cero'],
    [{ total: 'no-numérico' }, 'El total debe ser numérico'],
    [{ items: [{ hfsql_articulos_id: 1 }] }, 'Las notas internas no pueden contener artículos'],
  ]

  for (const [cambio, mensaje] of casos) {
    assert.throws(
      () => validarDatosNotaInterna({ ...datosValidos, ...cambio }),
      (error) => error instanceof ValidacionNotaInternaError && error.message === mensaje
    )
  }
})

test('valida proveedor y fecha de notas internas', () => {
  const casos = [
    [{ proveedorId: null }, 'El proveedor es obligatorio'],
    [{ fecha: '' }, 'La fecha es obligatoria y debe ser válida'],
    [{ fecha: '2026-02-30' }, 'La fecha es obligatoria y debe ser válida'],
  ]

  for (const [cambio, mensaje] of casos) {
    assert.throws(
      () => validarDatosNotaInterna({ ...datosValidos, ...cambio }),
      (error) => error instanceof ValidacionNotaInternaError && error.message === mensaje
    )
  }
})

test('normaliza el motivo válido sin alterar el total', () => {
  assert.deepEqual(
    validarDatosNotaInterna({ ...datosValidos, motivo: '  Ajuste interno  ' }),
    { motivo: 'Ajuste interno', total: 100 }
  )
})

test('bloquea e incrementa el formulario antes de devolver la numeración', async () => {
  const respuestas = [
    [{ id: 7n, puesto_emision_id: 1, comprobante_tipo_id: 11, prefijo_nro: 1, ultimo_numero: 40n }],
    [{ id: 7n, puesto_emision_id: 1, comprobante_tipo_id: 11, prefijo_nro: 1, ultimo_numero: 41n }],
  ]
  const consultas = []
  const tx = {
    $queryRaw: async (fragmentos, ...valores) => {
      consultas.push({ sql: fragmentos.join('?'), valores })
      return respuestas.shift()
    },
  }

  const resultado = await obtenerSiguienteNumeracionInterna(tx, {
    puestoEmisionId: 1,
    comprobanteTipoId: 11,
  })

  assert.deepEqual(resultado, {
    formularioId: 7,
    puestoEmisionId: 1,
    comprobanteTipoId: 11,
    prefijoNro: 1,
    numero: 41,
  })
  assert.equal(consultas.length, 2)
  assert.match(consultas[0].sql, /FOR UPDATE/)
  assert.match(consultas[1].sql, /ultimo_numero = ultimo_numero \+ 1/)
})

test('rechaza la numeración cuando no existe un formulario activo', async () => {
  const tx = { $queryRaw: async () => [] }

  await assert.rejects(
    obtenerSiguienteNumeracionInterna(tx, {
      puestoEmisionId: 1,
      comprobanteTipoId: 12,
    }),
    (error) => error instanceof NumeracionInternaError && error.statusCode === 409
  )
})

const testDb = process.env.RUN_NUMERACION_DB_TESTS === '1' ? test : test.skip

testDb('secuencias independientes, concurrencia, rollback y formularios inválidos', async () => {
  const proveedor = await prisma.compras_proveedores.findFirst({ select: { id: true } })
  assert.ok(proveedor, 'La prueba requiere al menos un proveedor')

  const puestoPrueba = 1_800_000_000 + (Date.now() % 100_000_000)
  let prefijoPrueba = 30000 + (Date.now() % 2000)
  while (
    await prisma.compras_comprobantes.count({
      where: {
        proveedor_id: proveedor.id,
        comprobante_tipo_id: { in: [11, 12] },
        punto_venta: prefijoPrueba,
      },
    })
  ) {
    prefijoPrueba += 1
    assert.ok(prefijoPrueba <= 32767, 'No se encontró un prefijo libre para la prueba')
  }

  const comprobantesCreados = []
  const crearComprobantePrueba = async (comprobanteTipoId) =>
    prisma.$transaction(async (tx) => {
      const numeracion = await obtenerSiguienteNumeracionInterna(tx, {
        puestoEmisionId: puestoPrueba,
        comprobanteTipoId,
      })
      const comprobante = await tx.compras_comprobantes.create({
        data: {
          proveedor_id: proveedor.id,
          comprobante_tipo_id: comprobanteTipoId,
          punto_venta: numeracion.prefijoNro,
          numero_comprobante: numeracion.numero,
          fecha: new Date('2026-08-07T00:00:00'),
          subtotal: 1,
          total: 1,
          saldo: 1,
          estado: 'CONFIRMADO',
          observaciones: 'Prueba automática de numeración',
          usuario_id: 1,
          operacion_id: null,
          estado_integracion: 'NO_REQUIERE',
        },
      })
      return { comprobante, numeracion }
    })

  try {
    await prisma.compras_formularios.createMany({
      data: [
        { puesto_emision_id: puestoPrueba, comprobante_tipo_id: 11, prefijo_nro: prefijoPrueba },
        { puesto_emision_id: puestoPrueba, comprobante_tipo_id: 12, prefijo_nro: prefijoPrueba },
      ],
    })

    const nd1 = await crearComprobantePrueba(11)
    const nd2 = await crearComprobantePrueba(11)
    const nc1 = await crearComprobantePrueba(12)
    comprobantesCreados.push(nd1.comprobante.id, nd2.comprobante.id, nc1.comprobante.id)

    assert.deepEqual([nd1.numeracion.numero, nd2.numeracion.numero], [1, 2])
    assert.equal(nc1.numeracion.numero, 1)

    const [ndConcurrente1, ndConcurrente2] = await Promise.all([
      crearComprobantePrueba(11),
      crearComprobantePrueba(11),
    ])
    comprobantesCreados.push(ndConcurrente1.comprobante.id, ndConcurrente2.comprobante.id)
    assert.deepEqual(
      [ndConcurrente1.numeracion.numero, ndConcurrente2.numeracion.numero].sort((a, b) => a - b),
      [3, 4]
    )

    const formularioNd = await prisma.compras_formularios.findUnique({
      where: {
        puesto_emision_id_comprobante_tipo_id: {
          puesto_emision_id: puestoPrueba,
          comprobante_tipo_id: 11,
        },
      },
    })
    assert.equal(Number(formularioNd.ultimo_numero), 4)

    await assert.rejects(
      prisma.$transaction(async (tx) => {
        const numeracion = await obtenerSiguienteNumeracionInterna(tx, {
          puestoEmisionId: puestoPrueba,
          comprobanteTipoId: 12,
        })
        await tx.compras_comprobantes.create({
          data: {
            proveedor_id: proveedor.id,
            comprobante_tipo_id: 12,
            punto_venta: numeracion.prefijoNro,
            numero_comprobante: numeracion.numero,
            fecha: new Date('2026-08-07T00:00:00'),
            subtotal: 1,
            total: 1,
            saldo: 1,
            estado: 'CONFIRMADO',
            observaciones: 'Esta cabecera debe revertirse',
            usuario_id: 1,
            operacion_id: null,
            estado_integracion: 'NO_REQUIERE',
          },
        })
        throw new Error('Falla controlada')
      }),
      /Falla controlada/
    )

    const formularioNcTrasRollback = await prisma.compras_formularios.findUnique({
      where: {
        puesto_emision_id_comprobante_tipo_id: {
          puesto_emision_id: puestoPrueba,
          comprobante_tipo_id: 12,
        },
      },
    })
    assert.equal(Number(formularioNcTrasRollback.ultimo_numero), 1)
    assert.equal(
      await prisma.compras_comprobantes.count({
        where: {
          proveedor_id: proveedor.id,
          comprobante_tipo_id: 12,
          punto_venta: prefijoPrueba,
          numero_comprobante: 2,
        },
      }),
      0
    )

    await prisma.compras_formularios.update({
      where: {
        puesto_emision_id_comprobante_tipo_id: {
          puesto_emision_id: puestoPrueba,
          comprobante_tipo_id: 12,
        },
      },
      data: { activo: false },
    })
    await assert.rejects(
      prisma.$transaction((tx) =>
        obtenerSiguienteNumeracionInterna(tx, {
          puestoEmisionId: puestoPrueba,
          comprobanteTipoId: 12,
        })
      ),
      (error) => error instanceof NumeracionInternaError && error.statusCode === 409
    )
    const formularioNcInactivo = await prisma.compras_formularios.findUnique({
      where: {
        puesto_emision_id_comprobante_tipo_id: {
          puesto_emision_id: puestoPrueba,
          comprobante_tipo_id: 12,
        },
      },
    })
    assert.equal(Number(formularioNcInactivo.ultimo_numero), 1)

    await assert.rejects(
      prisma.$transaction((tx) =>
        obtenerSiguienteNumeracionInterna(tx, {
          puestoEmisionId: puestoPrueba + 1,
          comprobanteTipoId: 11,
        })
      ),
      (error) => error instanceof NumeracionInternaError && error.statusCode === 409
    )
    const formulariosTrasInexistente = await prisma.compras_formularios.findMany({
      where: { puesto_emision_id: puestoPrueba },
      orderBy: { comprobante_tipo_id: 'asc' },
    })
    assert.deepEqual(
      formulariosTrasInexistente.map((formulario) => Number(formulario.ultimo_numero)),
      [4, 1]
    )
  } finally {
    if (comprobantesCreados.length > 0) {
      await prisma.compras_comprobantes.deleteMany({
        where: { id: { in: comprobantesCreados } },
      })
    }
    await prisma.compras_formularios.deleteMany({
      where: { puesto_emision_id: puestoPrueba },
    })
    await prisma.$disconnect()
  }
})
