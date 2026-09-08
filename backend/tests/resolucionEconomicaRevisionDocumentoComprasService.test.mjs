import assert from 'node:assert/strict'
import test from 'node:test'

import {
  confirmarPropuestaEconomica,
  leerReglasEconomicasActivas,
  obtenerEsCombustibleMaestro,
  prepararResolucionesEconomicasConMaestros,
  prepararResolucionesEconomicas,
  validarReglasEconomicasTransitorias,
} from '../src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import { crearLincolnV2Sintetico } from './helpers/comprasDocumentoV2Sintetico.mjs'

const reglaPrecio = {
  version: 1,
  tipo: 'EXPRESION',
  tokens: [
    { tipo: 'COLUMNA', encabezado: 'P.UNIT' },
    { tipo: 'OPERADOR', valor: '-' },
    { tipo: 'COLUMNA', encabezado: 'BONIF.' },
  ],
}
const reglaImpInterno = {
  version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'UNITARIO',
}

const prepararLincoln = async ({ reglas = {
  PRECIO_COSTO: reglaPrecio, IMP_INTERNO: reglaImpInterno,
}, extra = { es_combustible: false } } = {}) => {
  const datos = await crearLincolnV2Sintetico()
  datos.lineas = [datos.lineas[0]]
  datos.lineas[0].resolucionArticulo = {
    estado: 'RESUELTO', articuloId: 7035, codigoSes: '7035',
    descripcionSes: 'Lincoln', esCombustible: extra?.es_combustible ?? null,
    origenMatch: 'SELECCION_OPERADOR',
  }
  datos.lineas[0].resolucionCantidad = {
    estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000',
    cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null,
  }
  const [resultado] = prepararResolucionesEconomicasConMaestros({
    datos,
    reglasEconomicas: reglas,
    maestrosPorId: new Map([[7035, {
      hfsql_articulos_id: 7035, extra, imp_interno_monto: '99.000000',
    }]]),
  })
  return { datos, resultado }
}

const aceptar = (propuesta) => Object.fromEntries(Object.entries(propuesta).map(([clave, valor]) => {
  const confirmado = { ...valor, estado: 'CONFIRMADA' }
  if (clave === 'ajustePrecisionNeto') confirmado.valorConfirmado = valor.valorPropuesto
  else confirmado.valorUnitarioSesConfirmado = valor.valorUnitarioSesPropuesto
  return [clave, confirmado]
}))

test('lee exclusivamente reglas activas y conserva definicion_json por destino', async () => {
  let consulta
  const precio = structuredClone(reglaPrecio)
  const db = { compras_interpretacion_economica_proveedor: { findMany: async (args) => {
    consulta = args
    return [
      { destino: 'PRECIO_COSTO', definicion_json: precio },
      { destino: 'FUERA_V1', definicion_json: { no: 'usar' } },
    ]
  } } }
  const reglas = await leerReglasEconomicasActivas({ db, proveedorId: 149 })
  assert.deepEqual(consulta.where, { proveedor_id: 149, activo: true })
  assert.deepEqual(reglas, { PRECIO_COSTO: precio })
})

test('sin regla PRECIO_COSTO conserva AMBIGUA / REGLA_PRECIO_AUSENTE', async () => {
  const { resultado } = await prepararLincoln({ reglas: {} })
  assert.equal(resultado.estado, 'AMBIGUA')
  assert.equal(resultado.resolucionEconomica.precioCosto.motivo, 'REGLA_PRECIO_AUSENTE')
})

test('Lincoln prepara precio, Imp.Int unitario y ajuste sin alterar evidencia ni cantidad', async () => {
  const { datos, resultado } = await prepararLincoln()
  const extraido = structuredClone(datos.lineas[0].extraido)
  const cantidad = structuredClone(datos.lineas[0].resolucionCantidad)
  assert.equal(resultado.numeroLinea, 1)
  assert.equal(resultado.estado, 'PROPUESTA')
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioDocumental, '11311.030000')
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '11311.030000')
  assert.equal(resultado.resolucionEconomica.impInterno.valorDocumental, '946.830000')
  assert.equal(resultado.resolucionEconomica.impInterno.valorUnitarioSesPropuesto, '946.830000')
  assert.equal(resultado.resolucionEconomica.ajustePrecisionNeto.valorPropuesto, '0.000000')
  assert.deepEqual(datos.lineas[0].extraido, extraido)
  assert.deepEqual(datos.lineas[0].resolucionCantidad, cantidad)
})

test('aceptación automática pasa a CONFIRMADA y override deriva origen OPERADOR', async () => {
  const { resultado } = await prepararLincoln()
  const confirmacion = aceptar(resultado.resolucionEconomica)
  assert.deepEqual(confirmarPropuestaEconomica({ propuesta: resultado, confirmacion }), confirmacion)

  confirmacion.precioCosto.valorUnitarioSesConfirmado = '11250.000000'
  confirmacion.precioCosto.origen = 'OPERADOR'
  confirmacion.impInterno.valorUnitarioSesConfirmado = '900.000000'
  confirmacion.impInterno.origen = 'OPERADOR'
  confirmacion.ajustePrecisionNeto.valorConfirmado = '-1.000000'
  confirmacion.ajustePrecisionNeto.origen = 'OPERADOR'
  assert.deepEqual(confirmarPropuestaEconomica({ propuesta: resultado, confirmacion }), confirmacion)
})

test('rechaza AMBIGUA, evidencia alterada y origen automático con override', async () => {
  const ambigua = await prepararLincoln({ reglas: {} })
  assert.equal(confirmarPropuestaEconomica({
    propuesta: ambigua.resultado, confirmacion: {},
  }), null)

  const { resultado } = await prepararLincoln()
  const alterada = aceptar(resultado.resolucionEconomica)
  alterada.impInterno.valorDocumental = '0.000000'
  assert.equal(confirmarPropuestaEconomica({ propuesta: resultado, confirmacion: alterada }), null)

  const origenIncorrecto = aceptar(resultado.resolucionEconomica)
  origenIncorrecto.precioCosto.valorUnitarioSesConfirmado = '11250.000000'
  assert.equal(confirmarPropuestaEconomica({ propuesta: resultado, confirmacion: origenIncorrecto }), null)
})

test('tributo ausente usa maestro y cero documental explícito conserva REGLA_PROVEEDOR', async () => {
  const maestro = await prepararLincoln({ reglas: { PRECIO_COSTO: reglaPrecio } })
  assert.deepEqual(maestro.resultado.resolucionEconomica.impInterno, {
    estado: 'PROPUESTA', valorDocumental: null, magnitudDocumental: null,
    valorUnitarioSesPropuesto: '99.000000', valorUnitarioSesConfirmado: null,
    origen: 'MAESTRO_SES', motivo: null,
  })

  const cero = await prepararLincoln()
  cero.datos.lineas[0].extraido.valoresEconomicosObservados[2].valorDecimal = '0'
  const [reevaluada] = prepararResolucionesEconomicasConMaestros({
    datos: cero.datos,
    reglasEconomicas: { PRECIO_COSTO: reglaPrecio, IMP_INTERNO: reglaImpInterno },
    maestrosPorId: new Map([[7035, {
      extra: { es_combustible: false }, imp_interno_monto: '99.000000',
    }]]),
  })
  assert.equal(reevaluada.resolucionEconomica.impInterno.valorDocumental, '0.000000')
  assert.equal(reevaluada.resolucionEconomica.impInterno.origen, 'REGLA_PROVEEDOR')
})

test('esCombustible sólo acepta el booleano inequívoco del maestro', () => {
  assert.equal(obtenerEsCombustibleMaestro({ extra: { es_combustible: false } }), false)
  assert.equal(obtenerEsCombustibleMaestro({ extra: { es_combustible: true } }), true)
  assert.equal(obtenerEsCombustibleMaestro({ extra: { es_combustible: 0 } }), null)
  assert.equal(obtenerEsCombustibleMaestro({ extra: null }), null)
})

test('CONCEPTO no recibe propuesta de resolucionEconomica', async () => {
  const { datos } = await prepararLincoln()
  datos.lineas[0].tipoLinea = 'CONCEPTO'
  datos.lineas[0].resolucionArticulo = {
    estado: 'NO_APLICA', articuloId: null, codigoSes: null,
    descripcionSes: null, esCombustible: null, origenMatch: null,
  }
  const propuestas = prepararResolucionesEconomicasConMaestros({
    datos,
    reglasEconomicas: { PRECIO_COSTO: reglaPrecio },
    maestrosPorId: new Map(),
  })
  assert.deepEqual(propuestas, [])
  assert.equal('resolucionEconomica' in datos.lineas[0], false)
})

test('reglas transitorias pisan su destino y conservan otros destinos persistidos', async () => {
  const { datos } = await prepararLincoln()
  const precioPersistido = {
    version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT' }],
  }
  const consultas = []
  const db = {
    compras_interpretacion_economica_proveedor: {
      findMany: async (args) => {
        consultas.push(args)
        return [
          { destino: 'PRECIO_COSTO', definicion_json: precioPersistido },
          { destino: 'IMP_INTERNO', definicion_json: reglaImpInterno },
        ]
      },
    },
    compras_articulos_cache: {
      findMany: async () => [{
        hfsql_articulos_id: 7035,
        extra: { es_combustible: false },
        imp_interno_monto: '99.000000',
        imp_transf_comb: null,
        imp_dioxido_carbono: null,
      }],
    },
  }
  const [resultado] = await prepararResolucionesEconomicas({
    db,
    datos,
    proveedorId: 149,
    reglasEconomicasTransitorias: { PRECIO_COSTO: reglaPrecio },
  })
  assert.equal(consultas.length, 1)
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioDocumental, '11311.030000')
  assert.equal(resultado.resolucionEconomica.impInterno.valorDocumental, '946.830000')
})

test('valida de forma cerrada reglas transitorias de precio y tributos', () => {
  assert.deepEqual(validarReglasEconomicasTransitorias({
    PRECIO_COSTO: reglaPrecio,
    IMP_INTERNO: reglaImpInterno,
    ICL: { ...reglaImpInterno, encabezado: 'ICL' },
    IDC: { ...reglaImpInterno, encabezado: 'IDC', magnitud: 'TOTAL_LINEA' },
  }).PRECIO_COSTO, reglaPrecio)

  const invalidas = [
    null,
    { IVA: reglaImpInterno },
    { PRECIO_COSTO: { ...reglaPrecio, constante: 1 } },
    { PRECIO_COSTO: { ...reglaPrecio, tokens: [reglaPrecio.tokens[0], reglaPrecio.tokens[2]] } },
    { PRECIO_COSTO: { ...reglaPrecio, tokens: [{ tipo: 'CONSTANTE', valor: '1' }] } },
    { IMP_INTERNO: { ...reglaImpInterno, magnitud: 'ALICUOTA' } },
    { ICL: { ...reglaImpInterno, encabezado: '' } },
    { IDC: { ...reglaImpInterno, extra: true } },
  ]
  for (const reglas of invalidas) {
    assert.throws(() => validarReglasEconomicasTransitorias(reglas), /no son válidas/)
  }
})
