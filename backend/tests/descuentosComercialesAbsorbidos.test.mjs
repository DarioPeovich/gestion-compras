import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { evaluarEconomiaDocumentoCompras } from '../src/services/evaluadorEconomicoDocumentoComprasService.js'
import {
  conceptoRequiereResolucionEconomicaV2,
  conciliarEconomiaDocumentoCompras,
  confirmarPropuestaEconomica,
  materializarPropuestaEconomicaInequivoca,
  prepararResolucionesEconomicasConMaestros,
} from '../src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'
import {
  ENCABEZADO_DESCUENTO_ASOCIADO,
  aplicarVistaDerivadaDescuentos,
  crearGrupoDescuentos,
  evaluarInterpretacionDescuentos,
  interpretacionDescuentosEstructuraValida,
  reglaPrecioCostoCanonicaDescuentos,
} from '../src/utils/descuentosComercialesAbsorbidos.js'
import { crearDocumentoV2DesdeFixture } from './helpers/comprasDocumentoV2Sintetico.mjs'

const MAESTRO = {
  alicuota_iva: '21.00', imp_interno_monto: '0', imp_transf_comb: '0', imp_dioxido_carbono: '0',
  extra: { es_combustible: false },
}

const articulo = (numeroLinea, articuloId, cantidad, neto, alicuota = '21.00') => ({
  numeroLinea,
  tipoLinea: 'ARTICULO',
  extraido: {
    cantidad,
    netoLinea: neto,
    ivaAlicuota: alicuota,
    descripcion: `Artículo ${articuloId}`,
    valoresEconomicosObservados: [{ ordenColumna: 5, valorObservado: neto, valorDecimal: neto }],
  },
  resolucionArticulo: { estado: 'RESUELTO', articuloId, esCombustible: false },
  resolucionCantidad: {
    estado: 'CONFIRMADA',
    cantidadSesPropuesta: null,
    cantidadSesConfirmada: Number(cantidad).toFixed(6),
    origen: 'OPERADOR',
    motivo: null,
  },
})
const descuento = (numeroLinea, neto, alicuota = '21.00') => ({
  numeroLinea,
  tipoLinea: 'CONCEPTO',
  extraido: {
    cantidad: null,
    netoLinea: neto,
    ivaAlicuota: alicuota,
    descripcion: 'Descuento comercial',
    valoresEconomicosObservados: [{ ordenColumna: 5, valorObservado: neto, valorDecimal: neto }],
  },
  resolucionArticulo: { estado: 'NO_APLICA', articuloId: null },
})

const documento = (lineas, totales = null) => ({
  schemaVersion: 'compras_documento_v2',
  estructuraColumnasEconomicas: [
    { ordenColumna: 3, encabezadoObservado: '(%IVA)', semantica: 'IVA_ALICUOTA' },
    { ordenColumna: 5, encabezadoObservado: 'Precio Neto', semantica: 'NETO_LINEA' },
  ],
  lineas,
  totalesExtraidos: totales ?? {
    netoGravado: '26243.94', netoNoGravado: null, exento: null, iva: '5511.23', total: '31755.17',
  },
  tributosGlobalesExtraidos: [],
})

// Ocho artículos, cada uno seguido de su descuento comercial: 16 renglones, estructura genérica.
const PARES = [
  ['6.000', '7376.34', '-1069.56'], ['6.000', '7376.34', '-1069.56'],
  ['6.000', '7376.28', '-1069.56'], ['6.000', '7376.34', '-1069.56'],
  ['6.000', '7376.34', '-1069.56'], ['6.000', '7376.28', '-1069.56'],
  ['10.000', '7709.30', '-886.60'], ['36.000', '22916.16', '-2979.00'],
]
const documentoDe16 = () => documento(
  PARES.flatMap(([cantidad, bruto, dto], indice) => [
    articulo(indice * 2 + 1, 1001 + indice, cantidad, bruto),
    descuento(indice * 2 + 2, dto),
  ]),
  { netoGravado: '64600.42', netoNoGravado: null, exento: null, iva: '13566.07', total: '78166.49' },
)
const base = () => documento([
  articulo(1, 1001, '6.000', '7376.34'), descuento(2, '-1069.56'),
  articulo(3, 1002, '36.000', '22916.16'), descuento(4, '-2979.00'),
])

const agrupar = (datos, pares = [[1, [2]], [3, [4]]], origen = 'OPERADOR') => ({
  ...datos,
  interpretacionDescuentosConfirmada: {
    version: 1,
    grupos: pares.map(([art, abs]) => crearGrupoDescuentos(datos, art, abs, origen)),
  },
})
const paresDe16 = () => PARES.map((_, indice) => [indice * 2 + 1, [indice * 2 + 2]])
const maestrosDe = (datos) => new Map(datos.lineas
  .filter((linea) => linea.tipoLinea === 'ARTICULO')
  .map((linea) => [linea.resolucionArticulo.articuloId, MAESTRO]))

const preparar = (datos) => {
  const vista = aplicarVistaDerivadaDescuentos(datos)
  const { regla } = reglaPrecioCostoCanonicaDescuentos(vista)
  return prepararResolucionesEconomicasConMaestros({
    datos, reglasEconomicas: { PRECIO_COSTO: regla }, maestrosPorId: maestrosDe(datos), tiposIva: [],
  })
}

test('la extensión valida su estructura y sin relación no hay absorbidos ni vista derivada', () => {
  const datos = agrupar(base())
  assert.equal(interpretacionDescuentosEstructuraValida(datos.interpretacionDescuentosConfirmada), true)
  assert.equal(interpretacionDescuentosEstructuraValida({ version: 2, grupos: [] }), false)
  assert.equal(interpretacionDescuentosEstructuraValida({ version: 1, grupos: [{}] }), false)
  const sinRelacion = base()
  assert.equal(evaluarInterpretacionDescuentos(sinRelacion).absorbidos.size, 0)
  const vista = aplicarVistaDerivadaDescuentos(sinRelacion)
  assert.equal(vista.datos, sinRelacion)
  assert.equal(vista.columna, null)
  assert.equal(reglaPrecioCostoCanonicaDescuentos(vista).aplicable, false)
})

test('GlobalTerra sintético: 16 renglones, 8 grupos y costo neto del evaluador', () => {
  const datos = agrupar(documentoDe16(), paresDe16(), 'IA')
  assert.equal(datos.lineas.length, 16)
  const evaluacion = evaluarInterpretacionDescuentos(datos)
  assert.equal(evaluacion.grupos.length, 8)
  assert.equal(evaluacion.invalidos.length, 0)
  assert.equal(evaluacion.absorbidos.size, 8)

  const propuestas = preparar(datos)
  assert.deepEqual(propuestas.map((p) => p.numeroLinea), [1, 3, 5, 7, 9, 11, 13, 15])
  assert.ok(propuestas.every((p) => p.estado === 'PROPUESTA'))
  const primera = propuestas[0].resolucionEconomica
  assert.equal(primera.precioCosto.valorUnitarioSesPropuesto, '1051.130000')
  assert.equal(primera.ajustePrecisionNeto.netoDocumental, '6306.780000')
  assert.equal(primera.ajustePrecisionNeto.valorPropuesto, '0.000000')
  assert.equal(propuestas[7].resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '553.810000')
  // El evaluador conserva su origen de regla: no hay un origen ni un camino propio de la IA.
  assert.equal(primera.precioCosto.origen, 'REGLA_PROVEEDOR')
})

test('la vista derivada agrega la celda sintética en positivo y no muta el documento', () => {
  const datos = agrupar(base())
  const copia = structuredClone(datos)
  const vista = aplicarVistaDerivadaDescuentos(datos)
  assert.deepEqual(datos, copia)
  assert.notEqual(vista.datos, datos)
  assert.deepEqual(vista.columna, { encabezado: ENCABEZADO_DESCUENTO_ASOCIADO, ordenColumna: 6 })
  assert.equal(vista.datos.lineas.length, 4)
  const celda = (linea) => linea.extraido.valoresEconomicosObservados.find((v) => v.ordenColumna === 6)
  assert.equal(celda(vista.datos.lineas[0]).valorDecimal, '1069.560000')
  assert.equal(vista.datos.lineas[0].extraido.netoLinea, '6306.780000')
  // El valor observado de la columna NETO_LINEA conserva el bruto impreso.
  assert.equal(
    vista.datos.lineas[0].extraido.valoresEconomicosObservados.find((v) => v.ordenColumna === 5).valorDecimal,
    '7376.34',
  )
  // Los renglones CONCEPTO no reciben celda.
  assert.equal(celda(vista.datos.lineas[1]), undefined)
})

test('un artículo sin descuento recibe una celda vacía que vale cero efectivo', () => {
  const datos = agrupar(base(), [[1, [2]]])
  const vista = aplicarVistaDerivadaDescuentos(datos)
  const celda = vista.datos.lineas[2].extraido.valoresEconomicosObservados.find((v) => v.ordenColumna === 6)
  assert.equal(celda.valorDecimal, null)
  const propuestas = preparar(datos)
  const sinDescuento = propuestas.find((p) => p.numeroLinea === 3)
  assert.equal(sinDescuento.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '636.560000')
  assert.equal(sinDescuento.resolucionEconomica.ajustePrecisionNeto.valorPropuesto, '0.000000')
  // Su descuento sigue siendo una obligación independiente porque no fue asociado.
  assert.ok(propuestas.some((p) => p.numeroLinea === 4 && p.estado === 'AMBIGUA'))
})

test('rechaza agrupaciones que no son descuentos comerciales inequívocos', () => {
  const casos = {
    ARTICULO_INEXISTENTE: (d) => agrupar(d, [[2, [4]]]),
    RENGLON_NO_ES_CONCEPTO: (d) => agrupar(d, [[1, [3]]]),
    RENGLON_INEXISTENTE: (d) => agrupar(d, [[1, [9]]]),
    RENGLON_NO_ES_DESCUENTO: (d) => {
      d.lineas[1].extraido.netoLinea = '1069.56'
      return agrupar(d, [[1, [2]]])
    },
    RENGLON_DUPLICADO: (d) => agrupar(d, [[1, [2]], [3, [2]]]),
    ARTICULO_DUPLICADO: (d) => agrupar(d, [[1, [2]], [1, [4]]]),
    ALICUOTA_INCOMPATIBLE: (d) => {
      d.lineas[1].extraido.ivaAlicuota = '10.50'
      return agrupar(d, [[1, [2]]])
    },
    ARTICULO_SIN_NETO: (d) => {
      d.lineas[0].extraido.netoLinea = null
      return agrupar(d, [[1, [2]]])
    },
  }
  for (const [motivo, construir] of Object.entries(casos)) {
    const datos = construir(base())
    const evaluacion = evaluarInterpretacionDescuentos(datos)
    assert.ok(evaluacion.invalidos.some((grupo) => grupo.motivo === motivo), motivo)
  }
  // La asociación duplicada no absorbe el renglón compartido: el primero la conserva y el segundo no.
  const duplicada = evaluarInterpretacionDescuentos(agrupar(base(), [[1, [2]], [3, [2]]]))
  assert.deepEqual([...duplicada.absorbidos], [2])
  assert.equal(duplicada.invalidos[0].articuloNumeroLinea, 3)
})

test('alícuota incompatible o huella obsoleta no absorben y la vista no se aplica', () => {
  const incompatible = base()
  incompatible.lineas[1].extraido.ivaAlicuota = '10.50'
  const sinAlicuota = agrupar(incompatible, [[1, [2]]])
  assert.equal(evaluarInterpretacionDescuentos(sinAlicuota).absorbidos.size, 0)
  assert.equal(aplicarVistaDerivadaDescuentos(sinAlicuota).columna, null)

  const obsoleta = agrupar(base(), [[1, [2]]])
  obsoleta.lineas = structuredClone(obsoleta.lineas)
  obsoleta.lineas[1].extraido.netoLinea = '-1000.00'
  const evaluacion = evaluarInterpretacionDescuentos(obsoleta)
  assert.ok(evaluacion.invalidos.some((grupo) => grupo.motivo === 'HUELLA_OBSOLETA'))
  assert.equal(evaluacion.absorbidos.size, 0)
  assert.equal(aplicarVistaDerivadaDescuentos(obsoleta).columna, null)

  const articuloCambiado = agrupar(base(), [[1, [2]]])
  articuloCambiado.lineas = structuredClone(articuloCambiado.lineas)
  articuloCambiado.lineas[0].extraido.netoLinea = '7000.00'
  assert.equal(evaluarInterpretacionDescuentos(articuloCambiado).absorbidos.size, 0)
})

test('un encabezado documental igual al sintético falla de forma segura', () => {
  const datos = agrupar(base(), [[1, [2]]])
  datos.estructuraColumnasEconomicas.push({
    ordenColumna: 8, encabezadoObservado: ENCABEZADO_DESCUENTO_ASOCIADO, semantica: null,
  })
  const evaluacion = evaluarInterpretacionDescuentos(datos)
  assert.equal(evaluacion.absorbidos.size, 0)
  assert.equal(evaluacion.invalidos[0].motivo, 'ENCABEZADO_SINTETICO_EN_COLISION')
  assert.equal(aplicarVistaDerivadaDescuentos(datos).columna, null)
})

test('la regla canónica exige una única columna NETO_LINEA y usa TOTAL_LINEA en ambos operandos', () => {
  const vista = aplicarVistaDerivadaDescuentos(agrupar(base()))
  const { aplicable, regla } = reglaPrecioCostoCanonicaDescuentos(vista)
  assert.equal(aplicable, true)
  assert.deepEqual(regla, {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [
      { tipo: 'COLUMNA', encabezado: 'Precio Neto', magnitudValor: 'TOTAL_LINEA' },
      { tipo: 'OPERADOR', valor: '-' },
      { tipo: 'COLUMNA', encabezado: ENCABEZADO_DESCUENTO_ASOCIADO, magnitudValor: 'TOTAL_LINEA' },
    ],
  })

  const sinNeta = agrupar(base())
  sinNeta.estructuraColumnasEconomicas[1].semantica = null
  const ninguna = reglaPrecioCostoCanonicaDescuentos(aplicarVistaDerivadaDescuentos(sinNeta))
  assert.deepEqual([ninguna.aplicable, ninguna.motivo], [false, 'NETO_LINEA_NO_UNICA'])

  const doble = agrupar(base())
  doble.estructuraColumnasEconomicas[0].semantica = 'NETO_LINEA'
  const ambigua = reglaPrecioCostoCanonicaDescuentos(aplicarVistaDerivadaDescuentos(doble))
  assert.equal(ambigua.aplicable, false)
})

test('Precio de costo cero por bonificación total es válido; un neto negativo no', () => {
  const total = documento([articulo(1, 1001, '6.000', '7376.34'), descuento(2, '-7376.34')])
  const cero = preparar(agrupar(total, [[1, [2]]]))[0]
  assert.equal(cero.estado, 'PROPUESTA')
  assert.equal(cero.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '0.000000')
  assert.equal(cero.resolucionEconomica.ajustePrecisionNeto.valorPropuesto, '0.000000')

  const excedido = agrupar(
    documento([articulo(1, 1001, '6.000', '7376.34'), descuento(2, '-7376.35')]),
    [[1, [2]]],
  )
  const evaluacion = evaluarInterpretacionDescuentos(excedido)
  assert.equal(evaluacion.invalidos[0].motivo, 'NETO_DERIVADO_NEGATIVO')
  assert.equal(aplicarVistaDerivadaDescuentos(excedido).columna, null)
})

test('la precisión de seis decimales deja el residuo en el ajuste de precisión', () => {
  const datos = documento([articulo(1, 1001, '7.000', '7376.34'), descuento(2, '-1069.56')])
  const propuesta = preparar(agrupar(datos, [[1, [2]]]))[0]
  assert.equal(propuesta.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '900.968571')
  assert.equal(propuesta.resolucionEconomica.ajustePrecisionNeto.valorPropuesto, '0.000003')
})

test('sin relación el comportamiento es idéntico al actual: precio bruto y descuentos pendientes', () => {
  const datos = base()
  const regla = {
    version: 1, tipo: 'EXPRESION',
    tokens: [{ tipo: 'COLUMNA', encabezado: 'Precio Neto', magnitudValor: 'TOTAL_LINEA' }],
  }
  const propuestas = prepararResolucionesEconomicasConMaestros({
    datos, reglasEconomicas: { PRECIO_COSTO: regla }, maestrosPorId: maestrosDe(datos), tiposIva: [],
  })
  assert.deepEqual(propuestas.map((p) => p.numeroLinea), [1, 2, 3, 4])
  assert.equal(propuestas[0].resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '1229.390000')
  assert.equal(propuestas[1].estado, 'AMBIGUA')
  assert.equal(propuestas[1].motivo, 'CANTIDAD_DOCUMENTAL_INVALIDA')
})

test('los renglones absorbidos dejan de ser obligaciones y la confirmación usa el flujo existente', () => {
  const datos = agrupar(base())
  const { absorbidos } = evaluarInterpretacionDescuentos(datos)
  assert.equal(conceptoRequiereResolucionEconomicaV2(datos.lineas[1]), true)
  assert.equal(conceptoRequiereResolucionEconomicaV2(datos.lineas[1], absorbidos), false)
  // Array#some pasa el índice como segundo argumento: no debe interpretarse como Set.
  assert.equal(datos.lineas.some(conceptoRequiereResolucionEconomicaV2), true)

  const propuesta = preparar(datos)[0]
  const confirmacion = materializarPropuestaEconomicaInequivoca(propuesta)
  assert.notEqual(confirmacion, null)
  assert.notEqual(confirmarPropuestaEconomica({ propuesta, confirmacion }), null)
  // Una confirmación alterada respecto de la propuesta recalculada se rechaza.
  const alterada = structuredClone(confirmacion)
  alterada.precioCosto.valorUnitarioSesConfirmado = '1000.000000'
  assert.equal(confirmarPropuestaEconomica({ propuesta, confirmacion: alterada }), null)
})

const confirmar = (datos) => {
  const copia = structuredClone(datos)
  const propuestas = new Map(preparar(copia).map((p) => [p.numeroLinea, p]))
  for (const linea of copia.lineas) {
    const propuesta = propuestas.get(linea.numeroLinea)
    if (linea.tipoLinea !== 'ARTICULO' || propuesta?.estado !== 'PROPUESTA') continue
    linea.resolucionEconomica = materializarPropuestaEconomicaInequivoca(propuesta)
  }
  return copia
}

test('la conciliación no cuenta dos veces el descuento y cierra el neto documental', () => {
  const agrupada = confirmar(agrupar(documentoDe16(), paresDe16()))
  const conciliacion = conciliarEconomiaDocumentoCompras({ datos: agrupada, maestrosPorId: maestrosDe(agrupada) })
  assert.equal(conciliacion.estado, 'CONCILIADA')
  assert.equal(conciliacion.netoCalculado, '64600.420000')
  assert.equal(conciliacion.netoDocumental, '64600.420000')

  // Mismo costo neto pero con los descuentos otra vez como CONCEPTO: se descontaría dos veces.
  const sinRelacion = structuredClone(agrupada)
  delete sinRelacion.interpretacionDescuentosConfirmada
  const duplicado = conciliarEconomiaDocumentoCompras({ datos: sinRelacion, maestrosPorId: maestrosDe(sinRelacion) })
  assert.equal(duplicado.estado, 'NO_CONCILIADA')
})

test('la vista derivada y sus datos no se aceptan como documento V2 persistido', async () => {
  const datos = await crearDocumentoV2DesdeFixture()
  const valida = {
    version: 1,
    grupos: [{
      articuloNumeroLinea: 1, origen: 'OPERADOR', huella: '1:x@y|2:z@w',
      renglonesAbsorbidos: [{ numeroLinea: 2, rol: 'DESCUENTO_COMERCIAL' }],
    }],
  }
  assert.doesNotThrow(() => validarDocumentoCompras({
    datos: { ...datos, interpretacionDescuentosConfirmada: valida },
    jsonSchemaVersion: 'compras_documento_v2',
  }))
  assert.throws(() => validarDocumentoCompras({
    datos: { ...datos, interpretacionDescuentosConfirmada: { ...valida, version: 9 } },
    jsonSchemaVersion: 'compras_documento_v2',
  }))
  assert.throws(() => validarDocumentoCompras({
    datos: { ...datos, interpretacionDescuentosConfirmada: { ...valida, extra: true } },
    jsonSchemaVersion: 'compras_documento_v2',
  }))
})

test('el evaluador no tiene ningún conocimiento de descuentos absorbidos y su resultado no cambia', async () => {
  const fuente = await readFile(
    new URL('../src/services/evaluadorEconomicoDocumentoComprasService.js', import.meta.url),
    'utf8',
  )
  assert.doesNotMatch(fuente, /descuentoAbsorbido|absorbid|descuentosComerciales/i)
  const datos = base()
  const entrada = {
    linea: datos.lineas[0],
    estructuraColumnasEconomicas: datos.estructuraColumnasEconomicas,
    reglasEconomicas: {
      PRECIO_COSTO: {
        version: 1, tipo: 'EXPRESION',
        tokens: [{ tipo: 'COLUMNA', encabezado: 'Precio Neto', magnitudValor: 'TOTAL_LINEA' }],
      },
    },
    maestroArticulo: { es_combustible: false, alicuota_iva: '21.00', imp_interno_monto: '0' },
  }
  const resultado = evaluarEconomiaDocumentoCompras(entrada)
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '1229.390000')
  assert.equal(resultado.resolucionEconomica.ajustePrecisionNeto.valorPropuesto, '0.000000')
})

test('el módulo del frontend es idéntico salvo su importación (paridad)', async () => {
  const [servidor, cliente] = await Promise.all([
    readFile(new URL('../src/utils/descuentosComercialesAbsorbidos.js', import.meta.url), 'utf8'),
    readFile(new URL('../../frontend/src/utils/descuentosComercialesAbsorbidos.js', import.meta.url), 'utf8'),
  ])
  const sinImportacion = (texto) => texto.replace(/\r\n/g, '\n').split('\n').slice(1).join('\n')
  assert.equal(sinImportacion(cliente), sinImportacion(servidor))
})
