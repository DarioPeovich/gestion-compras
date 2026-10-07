import assert from 'node:assert/strict'
import test from 'node:test'

import {
  conciliarEconomiaDocumentoCompras,
  componerReglasEconomicas,
  confirmarPropuestaEconomica,
  derivarToleranciasDocumentalesV1,
  leerReglasEconomicasDocumentales,
  leerReglasEconomicasActivas,
  leerCapasEconomicasDocumentales,
  normalizarReglasEconomicasDocumentales,
  normalizarReglasEconomicasParciales,
  obtenerEsCombustibleMaestro,
  prepararResolucionesEconomicasConMaestros,
  prepararResolucionesEconomicas,
  validarReglasEconomicasTransitorias,
} from '../src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import { decimalAString6, decimalDesde } from '../src/utils/decimalCompras.js'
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

test('procedencia V2 separa documento y snapshot histórico sin heurísticas', () => {
  const datos = {
    proveedorResuelto: { estado: 'RESUELTO', proveedorId: 7 },
    interpretacionEconomicaConfirmada: {
      version: 2,
      reglas: { IMP_INTERNO: reglaImpInterno },
      snapshotHistorico: { proveedorId: 7, reglas: { PRECIO_COSTO: reglaPrecio } },
    },
  }
  const mismoProveedor = leerCapasEconomicasDocumentales(datos, 7)
  assert.deepEqual(mismoProveedor.reglasDocumento,
    normalizarReglasEconomicasParciales({ IMP_INTERNO: reglaImpInterno }))
  assert.deepEqual(mismoProveedor.reglasHistoricas,
    normalizarReglasEconomicasDocumentales({ PRECIO_COSTO: reglaPrecio }))

  const otroProveedor = leerCapasEconomicasDocumentales(datos, 8)
  assert.deepEqual(otroProveedor.reglasDocumento,
    normalizarReglasEconomicasParciales({ IMP_INTERNO: reglaImpInterno }))
  assert.deepEqual(otroProveedor.reglasHistoricas, {})
})

test('documento histórico conserva snapshot con mismo proveedor y lo descarta al cambiar', () => {
  const datos = {
    proveedorResuelto: { estado: 'RESUELTO', proveedorId: 7 },
    interpretacionEconomicaConfirmada: { reglas: { PRECIO_COSTO: reglaPrecio } },
  }
  assert.deepEqual(
    leerCapasEconomicasDocumentales(datos, 7).reglasHistoricas,
    normalizarReglasEconomicasDocumentales({ PRECIO_COSTO: reglaPrecio }),
  )
  assert.deepEqual(leerCapasEconomicasDocumentales(datos, 8).reglasHistoricas, {})
})

test('composición económica conserva precedencia proveedor, histórico, documento y override', () => {
  const resultado = componerReglasEconomicas(
    { PRECIO_COSTO: { ...reglaPrecio, capa: 'PROVEEDOR' }, A: reglaImpInterno },
    { PRECIO_COSTO: { ...reglaPrecio, capa: 'HISTORICO' }, B: reglaImpInterno },
    { PRECIO_COSTO: { ...reglaPrecio, capa: 'DOCUMENTO' }, C: reglaImpInterno },
    { PRECIO_COSTO: { ...reglaPrecio, capa: 'OPERADOR' }, D: reglaImpInterno },
  )
  assert.equal(resultado.PRECIO_COSTO.capa, 'OPERADOR')
  assert.deepEqual(Object.keys(resultado).sort(), ['A', 'B', 'C', 'D', 'PRECIO_COSTO'])
})

test('UNITARIO_SES se recupera de la interpretación persistida sin reinterpretarse', () => {
  const reglas = {
    PRECIO_COSTO: {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [{ tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' }],
    },
    IMP_INTERNO: {
      version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'UNITARIO_SES',
    },
  }

  assert.deepEqual(leerReglasEconomicasDocumentales({
    interpretacionEconomicaConfirmada: { reglas },
  }), reglas)
})

test('COLUMNA_ESCALAR y CONSTANTE sobreviven lectura y canonicalización literalmente', () => {
  const reglas = {
    PRECIO_COSTO: {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [
        { tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' },
        { tipo: 'OPERADOR', valor: '-' },
        { tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' },
        { tipo: 'OPERADOR', valor: '*' },
        { tipo: 'COLUMNA_ESCALAR', encabezado: 'DTO' },
        { tipo: 'OPERADOR', valor: '/' },
        { tipo: 'CONSTANTE', valor: '100' },
      ],
    },
  }
  assert.deepEqual(leerReglasEconomicasDocumentales({
    interpretacionEconomicaConfirmada: { reglas },
  }), reglas)
})

const prepararLincoln = async ({ reglas = {
  PRECIO_COSTO: reglaPrecio, IMP_INTERNO: reglaImpInterno,
}, extra = { es_combustible: false }, esCombustible = extra?.es_combustible ?? null,
articuloId = 7035, maestro = {} } = {}) => {
  const datos = await crearLincolnV2Sintetico()
  datos.lineas = [datos.lineas[0]]
  datos.lineas[0].resolucionArticulo = {
    estado: 'RESUELTO', articuloId, codigoSes: String(articuloId),
    descripcionSes: 'Lincoln', esCombustible,
    origenMatch: 'SELECCION_OPERADOR',
  }
  datos.lineas[0].resolucionCantidad = {
    estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000',
    cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null,
  }
  const [resultado] = prepararResolucionesEconomicasConMaestros({
    datos,
    reglasEconomicas: reglas,
    maestrosPorId: new Map([[articuloId, {
      hfsql_articulos_id: articuloId, extra, imp_interno_monto: '99.000000',
      imp_transf_comb: '10.000000', imp_dioxido_carbono: '5.000000',
      ...maestro,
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

test('Lincoln 526 usa snapshot false con cache ausente y continúa como no combustible', async () => {
  const { resultado } = await prepararLincoln({ articuloId: 526, esCombustible: false, extra: null })
  assert.equal(resultado.estado, 'PROPUESTA')
  assert.equal(resultado.motivo, null)
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '11311.030000')
  assert.equal(resultado.resolucionEconomica.impInterno.valorDocumental, '946.830000')
  assert.equal('icl' in resultado.resolucionEconomica, false)
  assert.equal('idc' in resultado.resolucionEconomica, false)
})

test('snapshot booleano prevalece sobre cache contradictorio y null usa fallback', async () => {
  const noCombustible = await prepararLincoln({
    esCombustible: false,
    extra: { es_combustible: true },
  })
  assert.equal('impInterno' in noCombustible.resultado.resolucionEconomica, true)
  assert.equal('icl' in noCombustible.resultado.resolucionEconomica, false)

  const combustible = await prepararLincoln({
    reglas: { PRECIO_COSTO: reglaPrecio },
    esCombustible: true,
    extra: { es_combustible: false },
  })
  assert.equal(combustible.resultado.estado, 'PROPUESTA')
  assert.equal('impInterno' in combustible.resultado.resolucionEconomica, false)
  assert.equal(combustible.resultado.resolucionEconomica.icl.valorUnitarioSesPropuesto, '10.000000')
  assert.equal(combustible.resultado.resolucionEconomica.idc.valorUnitarioSesPropuesto, '5.000000')

  const fallback = await prepararLincoln({ esCombustible: null, extra: { es_combustible: false } })
  assert.equal('impInterno' in fallback.resultado.resolucionEconomica, true)

  const desconocido = await prepararLincoln({ esCombustible: null, extra: null })
  assert.equal(desconocido.resultado.estado, 'AMBIGUA')
  assert.equal(desconocido.resultado.motivo, 'TIPO_ARTICULO_NO_RESUELTO')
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

test('CONCEPTO sin contrato legacy se evalúa con contrato propio y no hereda resolución de ARTICULO', async () => {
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
  assert.deepEqual(propuestas, [{
    numeroLinea: 1,
    estado: 'AMBIGUA',
    motivo: 'TRIBUTO_CONCEPTO_NO_SOPORTADO',
    resolucionEconomica: null,
  }])
  assert.equal('resolucionEconomica' in datos.lineas[0], false)
})

const conceptoDocumental = ({
  numeroLinea = 1,
  descripcion = 'Flete Zona 5',
  cantidad = '45772',
  precio = '60.400',
  neto = '2764628.80',
  alicuotaIva = '21',
  iva = '580572.05',
  total = '3345200.85',
} = {}) => ({
  numeroLinea,
  tipoLinea: 'CONCEPTO',
  extraido: {
    descripcion,
    cantidad,
    precioUnitarioFinal: precio,
    netoLinea: neto,
    ivaAlicuota: alicuotaIva,
    ivaImporte: iva,
    importeTotalLinea: total,
  },
  resolucionArticulo: {
    estado: 'NO_APLICA', articuloId: null, codigoSes: null,
    descripcionSes: null, esCombustible: null, origenMatch: null,
  },
})

test('CONCEPTO aporta su economía documental sin recibir resolución de ARTICULO', () => {
  const concepto = conceptoDocumental()
  const datos = {
    schemaVersion: 'compras_documento_v2',
    lineas: [concepto],
    totalesExtraidos: {
      netoGravado: '2764628.80', netoNoGravado: '0', exento: '0',
      iva: '580572.05', total: '3345200.85',
    },
    tributosGlobalesExtraidos: [],
    resolucionesPieFactura: [],
  }

  const conciliacion = conciliarEconomiaDocumentoCompras({
    datos,
    maestrosPorId: new Map(),
  })

  assert.equal('resolucionCantidad' in concepto, false)
  assert.equal('resolucionEconomica' in concepto, false)
  assert.equal(conciliacion.netoCalculado, '2764628.800000')
  assert.equal(conciliacion.ivaCalculado, '580572.050000')
  assert.equal(conciliacion.totalCalculado, '3345200.850000')
  assert.equal(conciliacion.sumaTotalesImpresos, '3345200.850000')
  assert.equal(conciliacion.estado, 'CONCILIADA')
})

test('comprobante mixto concilia ARTICULO evaluado y CONCEPTO documental', () => {
  const articulo = {
    numeroLinea: 1,
    tipoLinea: 'ARTICULO',
    extraido: { cantidad: '1', importeTotalLinea: '121.00' },
    resolucionArticulo: {
      estado: 'RESUELTO', articuloId: 10, codigoSes: '10',
      descripcionSes: 'Artículo', esCombustible: false,
      origenMatch: 'SELECCION_OPERADOR',
    },
    resolucionCantidad: {
      estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000',
      cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null,
    },
    resolucionEconomica: {
      precioCosto: {
        estado: 'CONFIRMADA', valorUnitarioSesConfirmado: '100.000000',
      },
      ajustePrecisionNeto: {
        estado: 'CONFIRMADA', valorConfirmado: '0.000000',
      },
    },
  }
  const concepto = conceptoDocumental({
    numeroLinea: 2,
    descripcion: 'SERVICIOS LOGISTICOS',
    cantidad: '1',
    precio: '2081.64',
    neto: '2081.64',
    iva: '437.14',
    total: '2518.78',
  })
  const datos = {
    schemaVersion: 'compras_documento_v2',
    resolucionCantidadDocumento: { semanticaCantidad: 'UNIDADES' },
    lineas: [articulo, concepto],
    totalesExtraidos: {
      netoGravado: '2181.64', netoNoGravado: '0', exento: '0',
      iva: '458.14', total: '2639.78',
    },
    tributosGlobalesExtraidos: [],
    resolucionesPieFactura: [],
  }

  const conciliacion = conciliarEconomiaDocumentoCompras({
    datos,
    maestrosPorId: new Map([[10, { alicuota_iva: '21' }]]),
  })

  assert.equal('resolucionEconomica' in concepto, false)
  assert.equal(conciliacion.netoCalculado, '2181.640000')
  assert.equal(conciliacion.ivaCalculado, '458.140000')
  assert.equal(conciliacion.totalCalculado, '2639.780000')
  assert.equal(conciliacion.sumaTotalesImpresos, '2639.780000')
  assert.deepEqual(conciliacion.comprobaciones, {
    neto: true,
    iva: true,
    tributosLinea: true,
    total: true,
    totalesImpresos: true,
  })
  assert.equal(conciliacion.estado, 'CONCILIADA')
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
    { PRECIO_COSTO: { ...reglaPrecio, tokens: [{ tipo: 'CONSTANTE', valor: 'NaN' }] } },
    { PRECIO_COSTO: { ...reglaPrecio, tokens: [{ tipo: 'COLUMNA_ESCALAR', encabezado: 'DTO', magnitudValor: 'TOTAL_LINEA' }] } },
    { IMP_INTERNO: { ...reglaImpInterno, magnitud: 'ALICUOTA' } },
    { ICL: { ...reglaImpInterno, encabezado: '' } },
    { IDC: { ...reglaImpInterno, extra: true } },
  ]
  for (const reglas of invalidas) {
    assert.throws(() => validarReglasEconomicasTransitorias(reglas), /no son válidas/)
  }
})

test('valida y conserva round-trip de paréntesis dentro de EXPRESION V1', () => {
  const reglaAgrupada = {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [
      { tipo: 'PARENTESIS', valor: '(' },
      { tipo: 'COLUMNA', encabezado: 'A', magnitudValor: 'UNITARIO_DOCUMENTAL' },
      { tipo: 'OPERADOR', valor: '+' },
      { tipo: 'CONSTANTE', valor: '2.5' },
      { tipo: 'PARENTESIS', valor: ')' },
    ],
  }
  const reglas = { PRECIO_COSTO: reglaAgrupada }
  assert.deepEqual(validarReglasEconomicasTransitorias(reglas), reglas)
  assert.deepEqual(normalizarReglasEconomicasDocumentales(reglas), reglas)

  for (const tokens of [
    [{ tipo: 'PARENTESIS', valor: '(' }, { tipo: 'PARENTESIS', valor: ')' }],
    [{ tipo: 'COLUMNA', encabezado: 'A' }, { tipo: 'PARENTESIS', valor: '(' }],
    [{ tipo: 'PARENTESIS', valor: ')' }, { tipo: 'COLUMNA', encabezado: 'A' }],
  ]) {
    assert.throws(() => validarReglasEconomicasTransitorias({
      PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens },
    }), /no son válidas/)
  }
})

const crearCasoConciliacionTotalesImpresos = ({
  totalComprobante = '121',
  totalImpreso = '121',
  percepcion = null,
  rol = 2,
  codigoObservado = 'CONCEPTO GLOBAL',
} = {}) => {
  const tributosGlobalesExtraidos = percepcion == null ? [] : [{
    codigoObservado,
    descripcionObservada: 'Descripción documental irrelevante',
    baseImponible: null,
    alicuota: null,
    importe: percepcion,
  }]
  const resolucionesPieFactura = percepcion == null ? [] : [{
    claveConcepto: 'tributosGlobalesExtraidos:0',
    tipoResolucion: 'TRIBUTO_SES',
    conceptoEstructural: null,
    tributoSesId: 1,
    tributosRolesID: rol,
  }]
  const datos = {
    schemaVersion: 'compras_documento_v2',
    resolucionCantidadDocumento: { semanticaCantidad: 'UNIDADES' },
    totalesExtraidos: {
      netoGravado: '100', netoNoGravado: null, exento: null,
      iva: '21', total: totalComprobante, tributosTotalesExtraidos: [],
    },
    tributosGlobalesExtraidos,
    resolucionesPieFactura,
    lineas: [{
      numeroLinea: 1,
      tipoLinea: 'ARTICULO',
      extraido: { cantidad: '1', importeTotalLinea: totalImpreso },
      resolucionArticulo: { estado: 'RESUELTO', articuloId: 1 },
      resolucionCantidad: {
        estado: 'CONFIRMADA', cantidadSesConfirmada: '1.000000',
      },
      resolucionEconomica: {
        precioCosto: {
          estado: 'CONFIRMADA', valorUnitarioSesConfirmado: '100.000000',
        },
        impInterno: {
          estado: 'CONFIRMADA', valorDocumental: '0.000000',
          magnitudDocumental: 'TOTAL_LINEA', valorUnitarioSesConfirmado: '0.000000',
        },
        ajustePrecisionNeto: { estado: 'CONFIRMADA', valorConfirmado: '0.000000' },
      },
    }],
  }
  return conciliarEconomiaDocumentoCompras({
    datos,
    maestrosPorId: new Map([[1, { alicuota_iva: '21' }]]),
  })
}

test('sin percepciones compara los totales impresos contra el total del comprobante', () => {
  const conciliacion = crearCasoConciliacionTotalesImpresos()
  assert.equal(conciliacion.totalComprobante, '121.000000')
  assert.equal(conciliacion.conceptosGlobalesExcluidosDeLineas, '0.000000')
  assert.equal(conciliacion.totalEsperadoLineas, '121.000000')
  assert.equal(conciliacion.sumaTotalesImpresos, '121.000000')
  assert.equal(conciliacion.diferenciaTotalesImpresos, '0.000000')
  assert.equal(conciliacion.comprobaciones.totalesImpresos, true)
})

test('una percepción global se excluye del total esperado de líneas por su rol', () => {
  const conciliacion = crearCasoConciliacionTotalesImpresos({
    totalComprobante: '126', totalImpreso: '121', percepcion: '5',
    codigoObservado: 'TEXTO SIN LA PALABRA ESPERADA',
  })
  assert.equal(conciliacion.conceptosGlobalesExcluidosDeLineas, '5.000000')
  assert.equal(conciliacion.totalEsperadoLineas, '121.000000')
  assert.equal(conciliacion.diferenciaTotalesImpresos, '0.000000')
  assert.equal(conciliacion.comprobaciones.totalesImpresos, true)
})

test('WINEROD concilia 277057.90 menos percepción 6407.19 contra líneas 270650.71', () => {
  const conciliacion = crearCasoConciliacionTotalesImpresos({
    totalComprobante: '277057.90',
    totalImpreso: '270650.71',
    percepcion: '6407.19',
  })
  assert.equal(conciliacion.totalComprobante, '277057.900000')
  assert.equal(conciliacion.conceptosGlobalesExcluidosDeLineas, '6407.190000')
  assert.equal(conciliacion.totalEsperadoLineas, '270650.710000')
  assert.equal(conciliacion.sumaTotalesImpresos, '270650.710000')
  assert.equal(conciliacion.diferenciaTotalesImpresos, '0.000000')
  assert.equal(conciliacion.comprobaciones.totalesImpresos, true)
})

test('percepción cero no altera el objetivo y otros roles globales no se excluyen', () => {
  const cero = crearCasoConciliacionTotalesImpresos({ percepcion: '0' })
  assert.equal(cero.conceptosGlobalesExcluidosDeLineas, '0.000000')
  assert.equal(cero.totalEsperadoLineas, '121.000000')
  assert.equal(cero.comprobaciones.totalesImpresos, true)

  const impuesto = crearCasoConciliacionTotalesImpresos({
    totalComprobante: '126', totalImpreso: '126', percepcion: '5', rol: 1,
  })
  assert.equal(impuesto.conceptosGlobalesExcluidosDeLineas, '0.000000')
  assert.equal(impuesto.totalEsperadoLineas, '126.000000')
  assert.equal(impuesto.comprobaciones.totalesImpresos, true)
})

const reglaPrecioPorcentajeWinerod = {
  version: 1,
  tipo: 'EXPRESION',
  tokens: [
    { tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' },
    { tipo: 'OPERADOR', valor: '-' },
    { tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' },
    { tipo: 'OPERADOR', valor: '*' },
    { tipo: 'COLUMNA_ESCALAR', encabezado: 'DTO' },
    { tipo: 'OPERADOR', valor: '/' },
    { tipo: 'CONSTANTE', valor: '100' },
  ],
}

const crearWinerodConciliable = () => {
  const casos = [
    [48, '2252.09', '4.00', '2162.006400', '254.700000', '137796.85'],
    [12, '953.59', '5.00', '905.910500', '0.000000', '13153.85'],
    [12, '1207.88', '5.00', '1147.486000', '0.000000', '16661.54'],
    [36, '1366.82', '5.00', '1298.479000', '0.000000', '56561.54'],
    [12, '1207.88', '5.00', '1147.486000', '0.000000', '16661.54'],
    [12, '1207.88', '5.00', '1147.486000', '0.000000', '16661.54'],
    [12, '953.59', '5.00', '905.910500', '0.000000', '13153.85'],
  ]
  const datos = {
    schemaVersion: 'compras_documento_v2',
    resolucionCantidadDocumento: { semanticaCantidad: 'UNIDADES' },
    estructuraColumnasEconomicas: [
      { ordenColumna: 1, encabezadoObservado: 'PRECIO' },
      { ordenColumna: 2, encabezadoObservado: 'DTO' },
    ],
    interpretacionEconomicaConfirmada: {
      reglas: { PRECIO_COSTO: reglaPrecioPorcentajeWinerod },
    },
    totalesExtraidos: {
      netoGravado: '213573.10', netoNoGravado: null, exento: null,
      iva: '44850.35', total: '277057.90', tributosTotalesExtraidos: [],
    },
    tributosGlobalesExtraidos: [
      { codigoObservado: 'P I', descripcionObservada: null, importe: '6407.19' },
    ],
    resolucionesPieFactura: [{
      claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'TRIBUTO_SES',
      conceptoEstructural: null, tributoSesId: 1, tributosRolesID: 2,
    }],
    lineas: casos.map(([cantidad, precio, dto, netoUnitario, impInterno, total], indice) => ({
      numeroLinea: indice + 1,
      tipoLinea: 'ARTICULO',
      extraido: {
        cantidad: String(cantidad),
        importeTotalLinea: total,
        valoresEconomicosObservados: [
          { ordenColumna: 1, valorDecimal: precio },
          { ordenColumna: 2, valorDecimal: dto },
        ],
      },
      resolucionArticulo: { estado: 'RESUELTO', articuloId: indice + 1 },
      resolucionCantidad: {
        estado: 'CONFIRMADA', cantidadSesConfirmada: `${cantidad}.000000`,
      },
      resolucionEconomica: {
        precioCosto: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: netoUnitario },
        impInterno: {
          estado: 'CONFIRMADA', valorDocumental: impInterno,
          magnitudDocumental: 'UNITARIO_SES', valorUnitarioSesConfirmado: impInterno,
        },
        ajustePrecisionNeto: { estado: 'CONFIRMADA', valorConfirmado: '0.000000' },
      },
    })),
  }
  const maestrosPorId = new Map(casos.map((_, indice) => [indice + 1, { alicuota_iva: '21' }]))
  return { datos, maestrosPorId }
}

test('tolerancia V1 deriva escala y cantidad para las tres magnitudes soportadas', () => {
  const crear = ({ magnitudValor, cantidad = '20', cantidadDocumental = '2' }) => {
    const { datos, maestrosPorId } = crearWinerodConciliable()
    datos.lineas = [datos.lineas[0]]
    datos.lineas[0].extraido.cantidad = cantidadDocumental
    datos.lineas[0].resolucionCantidad.cantidadSesConfirmada = cantidad
    datos.lineas[0].extraido.valoresEconomicosObservados[0] = {
      ordenColumna: 1, valorDecimal: '10', valorObservado: '$ 10,00',
    }
    datos.interpretacionEconomicaConfirmada.reglas.PRECIO_COSTO = {
      version: 1, tipo: 'EXPRESION',
      tokens: [{ tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor }],
    }
    return derivarToleranciasDocumentalesV1({ datos, maestrosPorId })
  }
  assert.equal(crear({ magnitudValor: 'UNITARIO_SES' }).neto.toString(), '0.1')
  assert.equal(crear({ magnitudValor: 'UNITARIO_DOCUMENTAL' }).neto.toString(), '0.01')
  assert.equal(crear({ magnitudValor: 'TOTAL_LINEA' }).neto.toString(), '0.005')
})

test('WINEROD deriva tolerancias de neto, IVA y total y concilia naturalmente', () => {
  const { datos, maestrosPorId } = crearWinerodConciliable()
  const conciliacion = conciliarEconomiaDocumentoCompras({ datos, maestrosPorId })
  assert.equal(conciliacion.toleranciaDerivadaAplicada, true)
  assert.equal(conciliacion.toleranciaNeto, '0.686400')
  assert.equal(conciliacion.toleranciaIva, '0.149144')
  assert.equal(conciliacion.toleranciaTotal, '0.905544')
  assert.equal(conciliacion.netoDocumental, '213573.100000')
  assert.equal(conciliacion.netoCalculado, '213572.899200')
  assert.equal(conciliacion.ivaDocumental, '44850.350000')
  assert.equal(conciliacion.ivaCalculado, '44850.308832')
  assert.equal(conciliacion.totalDocumental, '277057.900000')
  assert.equal(conciliacion.totalCalculado, '277057.658032')
  assert.equal(conciliacion.diferenciaTotalesImpresos, '0.000000')
  assert.deepEqual(conciliacion.comprobaciones, {
    neto: true, iva: true, tributosLinea: true, total: true, totalesImpresos: true,
  })
  assert.equal(conciliacion.estado, 'CONCILIADA')
})

test('tolerancia derivada no oculta omitir el descuento', () => {
  const { datos, maestrosPorId } = crearWinerodConciliable()
  datos.lineas[0].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado = '2252.090000'
  const conciliacion = conciliarEconomiaDocumentoCompras({ datos, maestrosPorId })
  assert.equal(conciliacion.toleranciaDerivadaAplicada, true)
  assert.equal(conciliacion.comprobaciones.neto, false)
  assert.equal(conciliacion.estado, 'NO_CONCILIADA')
})

test('regla no soportada conserva la tolerancia estricta por línea', () => {
  const { datos, maestrosPorId } = crearWinerodConciliable()
  datos.interpretacionEconomicaConfirmada.reglas.PRECIO_COSTO = {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [
      { tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' },
      { tipo: 'OPERADOR', valor: '+' },
      { tipo: 'CONSTANTE', valor: '1' },
    ],
  }
  const conciliacion = conciliarEconomiaDocumentoCompras({ datos, maestrosPorId })
  assert.equal(conciliacion.toleranciaDerivadaAplicada, false)
  assert.equal(conciliacion.toleranciaNeto, '0.070000')
  assert.equal(conciliacion.toleranciaIva, '0.070000')
  assert.equal(conciliacion.toleranciaTotal, '0.070000')
})

test('Lincoln concilia magnitudes mixtas, PackCompra y tributos globales sin clasificarlos', async () => {
  const datos = await crearLincolnV2Sintetico()
  const casos = [
    [526, '1.000', '6.000000', '6.000000', '13307.10', '1996.07', '946.83', '14972.51'],
    [527, '1.000', '6.000000', '6.000000', '13307.10', '1996.07', '946.83', '14972.51'],
    [6881, '2.000', '48.000000', '24.000000', '32018.31', '3201.83', '8313.22', '83748.37'],
    [5072, '1.000', '12.000000', '12.000000', '12407.21', '0', '426.32', '15811.26'],
    [7035, '0.006', '6.000000', '24.000000', '19689.48', '0', '354.47', '6458.21'],
    [7102, '1.000', '24.000000', '24.000000', '50515.39', '7577.31', '0', '53243.22'],
  ]
  datos.lineas = casos.map(([
    articuloId, cantidad, cantidadSes, packCompra, precio, bonificacion, impInterno, total,
  ], indice) => ({
    ...structuredClone(datos.lineas[0]),
    numeroLinea: indice + 1,
    extraido: {
      ...structuredClone(datos.lineas[0].extraido),
      cantidad,
      precioUnitarioLista: precio,
      descuentoImporte: bonificacion,
      importeTotalLinea: total,
      valoresEconomicosObservados: [
        { ordenColumna: 4, valorObservado: precio, valorDecimal: precio },
        { ordenColumna: 5, valorObservado: bonificacion, valorDecimal: bonificacion },
        { ordenColumna: 6, valorObservado: impInterno, valorDecimal: impInterno },
        { ordenColumna: 7, valorObservado: total, valorDecimal: total },
      ],
    },
    resolucionArticulo: {
      estado: 'RESUELTO', articuloId, codigoSes: String(articuloId),
      descripcionSes: String(articuloId), esCombustible: false,
      origenMatch: 'SELECCION_OPERADOR',
    },
    resolucionCantidad: {
      estado: 'CONFIRMADA', cantidadSesPropuesta: cantidadSes,
      cantidadSesConfirmada: cantidadSes, origen: 'EVALUADOR', motivo: null,
    },
    actualizacionArticuloProveedor: {
      actualizarCodigoProveedor: false,
      packCompra,
      usarPackCompra: true,
      actualizarPackCompra: false,
    },
  }))
  datos.resolucionCantidadDocumento = { semanticaCantidad: 'PACK' }
  datos.totalesExtraidos = {
    netoGravado: '143724.53', netoNoGravado: null, exento: null,
    iva: '30182.15', tributosTotalesExtraidos: [], total: '189206.09',
  }
  datos.tributosGlobalesExtraidos = [
    { codigoObservado: 'IMP INTERNOS', descripcionObservada: null, baseImponible: null, alicuota: null, importe: '10987.67' },
    { codigoObservado: 'PER. 5329', descripcionObservada: null, baseImponible: null, alicuota: null, importe: '4311.74' },
  ]
  const maestrosPorId = new Map(casos.map(([articuloId]) => [articuloId, {
    hfsql_articulos_id: articuloId,
    extra: { es_combustible: false },
    imp_interno_monto: '0',
    alicuota_iva: '21',
  }]))
  const reglasEconomicas = {
    PRECIO_COSTO: {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [
        { tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' },
        { tipo: 'OPERADOR', valor: '-' },
        { tipo: 'COLUMNA', encabezado: 'BONIF.', magnitudValor: 'TOTAL_LINEA' },
      ],
    },
    IMP_INTERNO: {
      version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'TOTAL_LINEA',
    },
  }
  const reglasEconomicasIncorrectas = {
    PRECIO_COSTO: {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [
        { tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'TOTAL_LINEA' },
      ],
    },
    IMP_INTERNO: {
      version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'TOTAL_LINEA',
    },
  }
  assert.deepEqual(validarReglasEconomicasTransitorias(reglasEconomicas), reglasEconomicas)
  assert.deepEqual(
    validarReglasEconomicasTransitorias(reglasEconomicasIncorrectas),
    reglasEconomicasIncorrectas,
  )

  const datosIncorrectos = structuredClone(datos)
  const propuestas = prepararResolucionesEconomicasConMaestros({
    datos, reglasEconomicas, maestrosPorId,
  })
  for (const linea of datos.lineas) {
    const propuesta = propuestas.find((item) => item.numeroLinea === linea.numeroLinea)
    linea.resolucionEconomica = aceptar(propuesta.resolucionEconomica)
  }

  const conciliacion = conciliarEconomiaDocumentoCompras({ datos, maestrosPorId })
  const propuestasIncorrectas = prepararResolucionesEconomicasConMaestros({
    datos: datosIncorrectos,
    reglasEconomicas: reglasEconomicasIncorrectas,
    maestrosPorId,
  })
  for (const linea of datosIncorrectos.lineas) {
    const propuesta = propuestasIncorrectas.find((item) => item.numeroLinea === linea.numeroLinea)
    linea.resolucionEconomica = aceptar(propuesta.resolucionEconomica)
  }
  const conciliacionIncorrecta = conciliarEconomiaDocumentoCompras({
    datos: datosIncorrectos,
    maestrosPorId,
  })

  const evidenciaPorLinea = (datosHipotesis, propuestasHipotesis) => (
    propuestasHipotesis.map((propuesta) => {
      const linea = datosHipotesis.lineas.find(
        (item) => item.numeroLinea === propuesta.numeroLinea,
      )
      const precio = propuesta.resolucionEconomica.precioCosto
      const ajuste = propuesta.resolucionEconomica.ajustePrecisionNeto
      const netoFormula = decimalDesde(precio.valorUnitarioSesPropuesto)
        .times(decimalDesde(linea.resolucionCantidad.cantidadSesConfirmada))
      return {
        numeroLinea: propuesta.numeroLinea,
        articuloId: linea.resolucionArticulo.articuloId,
        netoDocumental: ajuste.netoDocumental,
        precioUnitarioSesPropuesto: precio.valorUnitarioSesPropuesto,
        netoFormula: decimalAString6(netoFormula),
        ajustePrecisionNeto: ajuste.valorPropuesto,
        ajusteAbsoluto: decimalAString6(decimalDesde(ajuste.valorPropuesto).abs()),
      }
    })
  )
  const evidenciaCorrecta = evidenciaPorLinea(datos, propuestas)
  const evidenciaIncorrecta = evidenciaPorLinea(datosIncorrectos, propuestasIncorrectas)

  console.log('HIPOTESIS CORRECTA', JSON.stringify({
    lineas: evidenciaCorrecta,
    conciliacion,
  }, null, 2))
  console.log('HIPOTESIS INCORRECTA', JSON.stringify({
    lineas: evidenciaIncorrecta,
    conciliacion: conciliacionIncorrecta,
  }, null, 2))

  assert.equal(propuestas.every((propuesta) => propuesta.estado === 'PROPUESTA'), true)
  assert.equal(
    propuestasIncorrectas.every((propuesta) => propuesta.estado === 'PROPUESTA'),
    true,
  )
  assert.equal(evidenciaCorrecta.every((linea) => linea.netoDocumental === null), true)
  assert.equal(evidenciaIncorrecta.every((linea) => linea.netoDocumental === null), true)
  assert.equal(evidenciaCorrecta.every((linea) => linea.ajusteAbsoluto === '0.000000'), true)
  assert.equal(evidenciaIncorrecta.every((linea) => linea.ajusteAbsoluto === '0.000000'), true)
  assert.deepEqual(evidenciaCorrecta.map((linea) => linea.netoFormula), [
    '11311.030002', '11311.030002', '60834.789984',
    '12407.210004', '4922.370000', '42938.080008',
  ])
  assert.deepEqual(evidenciaIncorrecta.map((linea) => linea.netoFormula), [
    '14972.509998', '14972.509998', '83748.369984',
    '15811.260000', '6458.209998', '53243.220000',
  ])
  assert.equal(datos.lineas[2].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado, '1267.391458')
  assert.equal(datos.lineas[4].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado, '820.395000')
  assert.deepEqual(datos.lineas.map((linea) => (
    linea.resolucionEconomica.impInterno.valorUnitarioSesConfirmado
  )), ['157.805000', '157.805000', '173.192083', '35.526667', '59.078333', '0.000000'])
  assert.equal(conciliacion.estado, 'CONCILIADA')
  assert.equal(conciliacion.tributosLineaDocumentales, '10987.670000')
  assert.equal(conciliacion.tributosGlobalesObservados, '15299.410000')
  assert.equal(conciliacion.tributosGlobalesNoDistribuidos, '4311.740000')
  assert.equal(conciliacion.sumaTotalesImpresos, '189206.080000')
  assert.equal(conciliacionIncorrecta.estado, 'NO_CONCILIADA')
  assert.equal(conciliacionIncorrecta.netoCalculado, '189206.079978')
  assert.equal(conciliacionIncorrecta.totalCalculado, '244238.766759')
  assert.deepEqual(conciliacionIncorrecta.comprobaciones, {
    neto: false,
    iva: false,
    tributosLinea: true,
    total: false,
    totalesImpresos: true,
  })

  datos.lineas[2].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado = '1200.000000'
  assert.equal(conciliarEconomiaDocumentoCompras({ datos, maestrosPorId }).estado, 'NO_CONCILIADA')
})
