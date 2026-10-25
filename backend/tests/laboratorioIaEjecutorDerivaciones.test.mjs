import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import {
  analizarFormula,
  crearEjecutorDerivaciones,
  cruzarDerivacionesRenglones,
  ejecutarDerivacionesLaboratorioIa,
  ErrorEjecucionDerivacion,
  evaluarFormula,
  trasladarDerivacion,
} from '../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import { condicion, derivacionPie, derivacionRenglon, entradaBebidas, operando, respuestaBebidas } from './helpers/laboratorioIaDerivaciones.mjs'
import { respuestaCorrecta } from './helpers/laboratorioIaFactura.mjs'

// Laboratorio IA — ejecución determinística experimental de las derivaciones (contrato INTEGRAL_3). Sin OpenAI,
// sin base de datos ni red: entradas y respuestas en memoria.

const calcular = (formula, valores) => evaluarFormula(analizarFormula(formula), valores).toFixed()
const rechaza = (accion, codigo) => assert.throws(accion, (error) => error instanceof ErrorEjecucionDerivacion && error.codigo === codigo)

// ── Factura de latas con la forma de una ejecución real del laboratorio (columnas CODIGO, CANTIDAD, DESCRIPCION, P.UNIT por
// bulto, BONIF. e IMP INT por línea, PRECIO). Renglones 10 y 11: latas sueltas en notación bultos.unidades
// (0.018 y 0.006 de un bulto 4X6); renglón 7: un bulto completo. Las fórmulas, identificadores y referencias
// son los que entregó la IA en esa ejecución; códigos, descripciones y artículo son sintéticos.
const LATAS = [
  // numeroLinea, cantidad impresa, P.UNIT, BONIF., IMP INT, PRECIO, cantidad SES, costo, neto, IVA
  [7, '1.000', '32609.82', null, '4294.52', '43752.40', '24', '1358.7425', '32609.82', '6848.06'],
  [10, '0.018', '21554.59', '2263.23', '1183.78', '18423.14', '18', '772.372917', '13902.71', '2919.57'],
  [11, '0.006', '31228.56', '3513.21', '574.85', '5770.51', '6', '715.655', '4293.93', '901.73'],
]
const DESCRIPCION_LATAS = 'GASEOSA COLA 4X6 354CC'
const ref = (datos) => datos
const det = (valor) => ({ estado: 'DETERMINADO', valor, calculo: 'sintético' })

const entradaLatas = () => ({
  version: 'LABORATORIO_IA_ENTRADA_1',
  observadoEnDocumento: {
    columnas: ['CODIGO', 'CANTIDAD', 'DESCRIPCION', 'P.UNIT', 'BONIF.', 'IMP INT', 'PRECIO']
      .map((encabezadoImpreso, indice) => ({ ordenColumna: indice + 1, encabezadoImpreso, encabezadoGrupoImpreso: null, columnaEconomica: indice >= 3 })),
    renglones: LATAS.map(([numeroLinea, cantidad, unitario, bonificacion, impuestoInterno, precio]) => ({
      numeroLinea,
      descripcionImpresa: DESCRIPCION_LATAS,
      unidadImpresa: null,
      cantidadImpresa: cantidad,
      celdas: [['9001', null], [cantidad, cantidad], [DESCRIPCION_LATAS, null], [unitario, unitario], [bonificacion ?? '', bonificacion], [impuestoInterno, impuestoInterno], [precio, precio]]
        .map(([valorImpreso, valorNumerico], indice) => ({ ordenColumna: indice + 1, valorImpreso, valorNumerico })),
    })),
    pie: {
      conceptos: [{ claveConcepto: 'tributosGlobalesExtraidos:0', codigoImpreso: null, descripcionImpresa: 'IMP INTERNOS', importe: '6053.15' }],
      apariciones: [{ orden: 1, etiquetaImpresa: 'IMP INTERNOS', valorImpreso: '6053.15', valorNumerico: '6053.15' }],
    },
  },
  conocidoPorSes: {
    articulosPorRenglon: LATAS.map(([numeroLinea]) => ({
      numeroLinea, articuloSesId: 9035, maestro: { procedencia: 'MAESTRO_SES', disponible: true, alicuotaIva: '21', unidadesPorPackVenta: '1', unidadesPorPackCompra: null },
    })),
  },
})

const derivado = (identificador, numeroLinea, componente, magnitud, valor, ordenDescuento = null) => operando(identificador, 'VALOR_DERIVADO', ref({ numeroLinea, componente, ordenDescuento }), magnitud, valor)
const constante = (identificador, valor) => operando(identificador, 'CONSTANTE', {}, 'FACTOR', valor)

const derivacionesLatas = ([numeroLinea, cantidad, unitario, bonificacion, impuestoInterno, , cantidadSes, costo, neto]) => {
  const suelta = cantidad !== '1.000'
  const columna = (identificador, ordenColumna, magnitud, valor) => operando(identificador, 'COLUMNA_DOCUMENTAL', ref({ numeroLinea, ordenColumna, textoImpreso: valor }), magnitud, valor)
  const directo = (componente, identificador, ordenColumna, magnitud, valor, ordenDescuento = null) => derivacionRenglon(componente, {
    tipo: 'VALOR_DOCUMENTAL', formula: identificador, operandos: [columna(identificador, ordenColumna, magnitud, valor)],
  }, ordenDescuento)
  const costoFormula = bonificacion == null ? 'p / u' : numeroLinea === 10 ? 'redondear(p / u - d / q, dec)' : 'p / u - d / q'
  return [
    suelta
      ? derivacionRenglon('cantidadDocumental', {
        formula: 'q * escala',
        operandos: [columna('q', 2, 'CANTIDAD_DOCUMENTAL', cantidad), constante('escala', '1000')],
        condiciones: [condicion('ESTRUCTURAL', 'cantidad menor que 1 con tres decimales'), condicion('SUPUESTO', 'la parte decimal codifica unidades sueltas')],
        reutilizacion: 'SOLO_DOCUMENTO_ACTUAL',
      })
      : directo('cantidadDocumental', 'q', 2, 'CANTIDAD_DOCUMENTAL', '1'),
    derivacionRenglon('unidadesPorBulto', {
      formula: 'a * b',
      operandos: [
        operando('a', 'DESCRIPCION_DOCUMENTAL', ref({ numeroLinea, ordenColumna: 3, textoImpreso: '4X6' }), 'FACTOR', '4'),
        operando('b', 'DESCRIPCION_DOCUMENTAL', ref({ numeroLinea, ordenColumna: 3, textoImpreso: '4X6' }), 'FACTOR', '6'),
      ],
      condiciones: [condicion('SEMANTICA', '4X6 describe el bulto completo')],
      reutilizacion: 'SOLO_DOCUMENTO_ACTUAL',
    }),
    suelta
      ? derivacionRenglon('cantidadSes', { formula: 'q', operandos: [derivado('q', numeroLinea, 'cantidadDocumental', 'CANTIDAD_DOCUMENTAL', cantidadSes)] })
      : derivacionRenglon('cantidadSes', {
        formula: 'b * u',
        operandos: [derivado('b', numeroLinea, 'cantidadDocumental', 'CANTIDAD_DOCUMENTAL', '1'), derivado('u', numeroLinea, 'unidadesPorBulto', 'UNIDADES_POR_BULTO', '24')],
      }),
    directo('precioDocumental', 'p', 4, 'POR_BULTO', unitario),
    ...(bonificacion == null ? [] : [directo('descuento', 'd', 5, 'TOTAL_LINEA', bonificacion, 1)]),
    derivacionRenglon('precioCostoUnitarioSes', {
      formula: costoFormula,
      operandos: [
        derivado('p', numeroLinea, 'precioDocumental', 'POR_BULTO', unitario),
        derivado('u', numeroLinea, 'unidadesPorBulto', 'UNIDADES_POR_BULTO', '24'),
        ...(bonificacion == null ? [] : [derivado('d', numeroLinea, 'descuento', 'TOTAL_LINEA', bonificacion, 1), derivado('q', numeroLinea, 'cantidadSes', 'CANTIDAD_SES', cantidadSes)]),
        ...(numeroLinea === 10 ? [constante('dec', '6')] : []),
      ],
    }),
    derivacionRenglon('netoLinea', {
      formula: numeroLinea === 10 ? 'redondear(q * c, dec)' : 'q * c',
      operandos: [
        derivado('q', numeroLinea, 'cantidadSes', 'CANTIDAD_SES', cantidadSes),
        derivado('c', numeroLinea, 'precioCostoUnitarioSes', 'UNITARIO_SES', costo),
        ...(numeroLinea === 10 ? [constante('dec', '2')] : []),
      ],
    }),
    derivacionRenglon('ivaAlicuota', { formula: 't', operandos: [operando('t', 'DATO_MAESTRO_SES', ref({ numeroLinea, campoMaestro: 'alicuotaIva' }), 'PORCENTAJE', '21')] }),
    derivacionRenglon('ivaImporte', {
      formula: 'redondear(n * t / cien, dec)',
      operandos: [
        derivado('n', numeroLinea, 'netoLinea', 'TOTAL_LINEA', neto),
        derivado('t', numeroLinea, 'ivaAlicuota', 'PORCENTAJE', '21'),
        constante('cien', '100'),
        constante('dec', '2'),
      ],
    }),
    directo('impuestoInterno', 'i', 6, 'TOTAL_LINEA', impuestoInterno),
  ]
}

const respuestaLatas = () => ({
  version: 'LABORATORIO_IA_INTEGRAL_3',
  renglones: LATAS.map((fila) => {
    const [numeroLinea, cantidad, unitario, bonificacion, impuestoInterno, , cantidadSes, costo, neto, iva] = fila
    return {
      numeroLinea,
      cantidadDocumental: det(cantidad === '1.000' ? '1' : cantidadSes),
      unidadesPorBulto: det('24'),
      cantidadSes: det(cantidadSes),
      precioDocumental: det(unitario),
      descuentos: bonificacion == null ? [] : [{ tipo: 'IMPORTE', valor: bonificacion }],
      precioCostoUnitarioSes: det(costo),
      netoLinea: det(neto),
      ivaAlicuota: det('21'),
      ivaImporte: det(iva),
      impuestoInterno: det(impuestoInterno),
      derivaciones: derivacionesLatas(fila),
    }
  }),
  pie: {
    conceptos: [{ claveConcepto: 'tributosGlobalesExtraidos:0', importe: '6053.15' }],
    derivaciones: [derivacionPie('tributosGlobalesExtraidos:0', {
      tipo: 'VALOR_DOCUMENTAL', formula: 'i', operandos: [operando('i', 'APARICION_PIE', ref({ claveConcepto: 'tributosGlobalesExtraidos:0', ordenAparicion: 1 }), 'IMPORTE_PIE', '6053.15')],
    })],
  },
})

const ejecutarLatas = (respuesta = respuestaLatas(), entrada = entradaLatas()) => ejecutarDerivacionesLaboratorioIa({ entrada, respuesta })
const derivacionDe = (resultado, numeroLinea, componente) => resultado.renglones.find((renglon) => renglon.numeroLinea === numeroLinea)
  .derivaciones.find((item) => item.objetivo.componente === componente)
const codigos = (item) => item.errores.map(({ codigo }) => codigo)

// 1
test('ejecutor: suma, resta, multiplicación, división y paréntesis con precedencia y asociatividad izquierda', () => {
  assert.equal(calcular('a + b * c', { a: '1', b: '2', c: '3' }), '7')
  assert.equal(calcular('(a + b) * c', { a: '1', b: '2', c: '3' }), '9')
  assert.equal(calcular('a - b - c', { a: '10', b: '3', c: '2' }), '5')
  assert.equal(calcular('a / b / c', { a: '12', b: '3', c: '2' }), '2')
  assert.equal(calcular('p / u - d / q', { p: '31228.56', u: '24', d: '3513.21', q: '6' }), '715.655')
  assert.equal(calcular('a + b', { a: '0.1', b: '0.2' }), '0.3', 'Decimal, nunca coma flotante')
})

// 2
test('ejecutor: redondear(x, decimales) con Decimal y ROUND_HALF_UP; sin redondeos intermedios', () => {
  assert.equal(calcular('redondear(x, 2)', { x: '2.345' }), '2.35')
  assert.equal(calcular('redondear(x, 2)', { x: '2.344999' }), '2.34')
  assert.equal(calcular('redondear(x, 2)', { x: '-2.345' }), '-2.35', 'la mitad se aleja del cero')
  assert.equal(calcular('redondear(x, dec)', { x: '772.37291666', dec: '6' }), '772.372917')
  assert.equal(calcular('redondear(x, 0)', { x: '0.5' }), '1')
  // 40 dígitos significativos en las divisiones: el redondeo sólo ocurre en redondear().
  assert.equal(calcular('a / b * b', { a: '1', b: '3' }), `0.${'9'.repeat(40)}`)
  assert.equal(calcular('redondear(a / b * b, 6)', { a: '1', b: '3' }), '1')
  rechaza(() => calcular('redondear(x, dec)', { x: '1', dec: '2.5' }), 'EXPRESION_NO_ADMITIDA')
  rechaza(() => calcular('redondear(x, dec)', { x: '1', dec: '21' }), 'EXPRESION_NO_ADMITIDA')
})

// 3
test('ejecutor: los valores derivados se calculan desde sus dependencias, nunca desde el valor declarado', () => {
  const base = ejecutarLatas()
  const respuesta = respuestaLatas()
  // La IA declara otros valores para los operandos derivados y para la cantidad: no cambian la reconstrucción.
  const renglon10 = respuesta.renglones.find(({ numeroLinea }) => numeroLinea === 10)
  for (const derivacion of renglon10.derivaciones) {
    for (const item of derivacion.operandos) if (item.origen === 'VALOR_DERIVADO' || item.origen === 'COLUMNA_DOCUMENTAL') item.valor = '999'
  }
  const alterada = ejecutarLatas(respuesta)
  const neto = derivacionDe(alterada, 10, 'netoLinea')
  assert.equal(neto.valorReconstruido, derivacionDe(base, 10, 'netoLinea').valorReconstruido)
  assert.equal(neto.estado, 'REPRODUCIDO_CON_SUPUESTOS')
  assert.deepEqual(neto.operandos.map(({ identificador, coincideConIa }) => [identificador, coincideConIa]), [['q', false], ['c', false], ['dec', true]])
  assert.deepEqual(neto.dependencias.map(({ clave }) => clave), ['renglón 10: cantidadSes', 'renglón 10: precioCostoUnitarioSes'])
  // Cambiar la fuente (la celda OCR) sí cambia el resultado: el valor sale de la fuente.
  const entrada = entradaLatas()
  entrada.observadoEnDocumento.renglones.find(({ numeroLinea }) => numeroLinea === 10).celdas[3].valorNumerico = '21554.60'
  const otraFuente = ejecutarLatas(respuestaLatas(), entrada)
  assert.equal(derivacionDe(otraFuente, 10, 'precioDocumental').estado, 'DIFERENCIA')
  assert.equal(derivacionDe(otraFuente, 10, 'precioCostoUnitarioSes').valorReconstruido, '772.373333')
  // Una dependencia sin derivación no se reemplaza por su valor declarado.
  const sinDerivacion = respuestaLatas()
  const renglon = sinDerivacion.renglones.find(({ numeroLinea }) => numeroLinea === 10)
  renglon.derivaciones = renglon.derivaciones.filter(({ componente }) => componente !== 'unidadesPorBulto')
  const costo = derivacionDe(ejecutarLatas(sinDerivacion), 10, 'precioCostoUnitarioSes')
  assert.equal(costo.estado, 'NO_REPRODUCIBLE')
  assert.ok(codigos(costo).includes('DEPENDENCIA_NO_REPRODUCIBLE'))
  const ejecutor = crearEjecutorDerivaciones({ entrada: entradaLatas(), respuesta: sinDerivacion })
  assert.deepEqual(codigos(ejecutor.ejecutarObjetivo({ numeroLinea: 10, componente: 'unidadesPorBulto', ordenDescuento: null })), ['DEPENDENCIA_SIN_DERIVACION'])
})

// 4
test('ejecutor: dependencias circulares y autorreferencias se rechazan sin recursión infinita', () => {
  const respuesta = respuestaLatas()
  const renglon = respuesta.renglones.find(({ numeroLinea }) => numeroLinea === 11)
  const cantidad = renglon.derivaciones.find(({ componente }) => componente === 'cantidadSes')
  cantidad.formula = 'n / c'
  cantidad.operandos = [derivado('n', 11, 'netoLinea', 'TOTAL_LINEA', '4293.93'), derivado('c', 11, 'precioCostoUnitarioSes', 'UNITARIO_SES', '715.655')]
  const resultado = ejecutarLatas(respuesta)
  for (const componente of ['cantidadSes', 'precioCostoUnitarioSes', 'netoLinea', 'ivaImporte']) {
    const item = derivacionDe(resultado, 11, componente)
    assert.equal(item.estado, 'NO_REPRODUCIBLE', componente)
    assert.ok(codigos(item).includes('DEPENDENCIA_CIRCULAR'), componente)
  }
  const ejecutor = crearEjecutorDerivaciones({ entrada: entradaLatas(), respuesta })
  assert.match(ejecutor.ejecutarObjetivo({ numeroLinea: 11, componente: 'cantidadSes', ordenDescuento: null }).errores[0].mensaje,
    /Dependencia circular: renglón 11: cantidadSes → renglón 11: netoLinea → renglón 11: cantidadSes/)
  // El renglón 10 no depende del ciclo y se sigue reproduciendo.
  assert.equal(derivacionDe(resultado, 10, 'ivaImporte').estado, 'REPRODUCIDO_CON_SUPUESTOS')
  // Autorreferencia.
  const propia = respuestaLatas()
  const iva = propia.renglones[0].derivaciones.find(({ componente }) => componente === 'ivaImporte')
  iva.operandos[0] = derivado('n', 7, 'ivaImporte', 'TOTAL_LINEA', '6848.06')
  assert.ok(codigos(derivacionDe(ejecutarLatas(propia), 7, 'ivaImporte')).includes('DEPENDENCIA_CIRCULAR'))
})

// 5
test('ejecutor: referencias inexistentes (celda, renglón, maestro, pie y valor derivado)', () => {
  const casos = [
    [operando('x', 'COLUMNA_DOCUMENTAL', ref({ ordenColumna: 99 }), 'TOTAL_LINEA', '1'), 'REFERENCIA_INEXISTENTE'],
    [operando('x', 'COLUMNA_DOCUMENTAL', ref({ numeroLinea: 99, ordenColumna: 4 }), 'TOTAL_LINEA', '1'), 'REFERENCIA_INEXISTENTE'],
    [operando('x', 'DATO_MAESTRO_SES', ref({ campoMaestro: 'precioLista' }), 'OTRA', '1'), 'REFERENCIA_INEXISTENTE'],
    [operando('x', 'APARICION_PIE', ref({ ordenAparicion: 9 }), 'IMPORTE_PIE', '1'), 'REFERENCIA_INEXISTENTE'],
    [operando('x', 'CONCEPTO_PIE', ref({ claveConcepto: 'tributosGlobalesExtraidos:9' }), 'IMPORTE_PIE', '1'), 'REFERENCIA_INEXISTENTE'],
    [operando('x', 'DESCRIPCION_DOCUMENTAL', ref({ textoImpreso: '6X4' }), 'FACTOR', '6'), 'REFERENCIA_INEXISTENTE'],
    [derivado('x', 10, 'icl', 'TOTAL_LINEA', '1'), 'DEPENDENCIA_NO_REPRODUCIBLE'],
    [operando('x', 'COLUMNA_DOCUMENTAL', ref({ ordenColumna: 1 }), 'TEXTO', '9001'), 'OPERANDO_SIN_VALOR_FUENTE'],
  ]
  const ejecutor = crearEjecutorDerivaciones({ entrada: entradaLatas(), respuesta: respuestaLatas() })
  for (const [item, codigo] of casos) {
    const resultado = ejecutor.ejecutarDerivacion(derivacionRenglon('netoLinea', { formula: 'x', operandos: [item] }), { numeroLinea: 10, componente: 'netoLinea', ordenDescuento: null })
    assert.equal(resultado.estado, 'NO_REPRODUCIBLE', `${item.origen} ${JSON.stringify(item.referencia)}`)
    assert.ok(codigos(resultado).includes(codigo), `${codigo}: ${JSON.stringify(resultado.errores)}`)
  }
  const inexistente = ejecutor.ejecutarDerivacion(derivacionRenglon('icl', { formula: 'i', operandos: [operando('i', 'COLUMNA_DOCUMENTAL', ref({ ordenColumna: 6 }), 'TOTAL_LINEA', '1183.78')] }),
    { numeroLinea: 10, componente: 'icl', ordenDescuento: null })
  assert.ok(codigos(inexistente).includes('REFERENCIA_INEXISTENTE'), 'deriva un valor que la respuesta no tiene')
})

// 6
test('ejecutor: división por cero', () => {
  rechaza(() => calcular('a / b', { a: '1', b: '0' }), 'DIVISION_POR_CERO')
  rechaza(() => calcular('a / (b - c)', { a: '1', b: '2', c: '2' }), 'DIVISION_POR_CERO')
  const entrada = entradaLatas()
  const respuesta = respuestaLatas()
  const costo = respuesta.renglones.find(({ numeroLinea }) => numeroLinea === 10).derivaciones.find(({ componente }) => componente === 'precioCostoUnitarioSes')
  costo.operandos[1] = operando('u', 'COLUMNA_DOCUMENTAL', ref({ ordenColumna: 4 }), 'UNIDADES_POR_BULTO', '24')
  entrada.observadoEnDocumento.renglones.find(({ numeroLinea }) => numeroLinea === 10).celdas[3].valorNumerico = '0'
  const resultado = derivacionDe(ejecutarLatas(respuesta, entrada), 10, 'precioCostoUnitarioSes')
  assert.equal(resultado.estado, 'NO_REPRODUCIBLE')
  assert.deepEqual(codigos(resultado), ['DIVISION_POR_CERO'])
})

// 7
test('ejecutor: identificadores no declarados o declarados dos veces', () => {
  rechaza(() => calcular('a * z', { a: '1' }), 'IDENTIFICADOR_NO_DECLARADO')
  const ejecutor = crearEjecutorDerivaciones({ entrada: entradaLatas(), respuesta: respuestaLatas() })
  const objetivo = { numeroLinea: 10, componente: 'netoLinea', ordenDescuento: null }
  const noDeclarado = ejecutor.ejecutarDerivacion(derivacionRenglon('netoLinea', {
    formula: 'redondear(q * c, dec)', operandos: [derivado('q', 10, 'cantidadSes', 'CANTIDAD_SES', '18'), derivado('c', 10, 'precioCostoUnitarioSes', 'UNITARIO_SES', '772.372917')],
  }), objetivo)
  assert.deepEqual(codigos(noDeclarado), ['IDENTIFICADOR_NO_DECLARADO'])
  assert.match(noDeclarado.errores[0].mensaje, /«dec»/)
  const duplicado = ejecutor.ejecutarDerivacion(derivacionRenglon('netoLinea', {
    formula: 'q * c', operandos: [derivado('q', 10, 'cantidadSes', 'CANTIDAD_SES', '18'), derivado('c', 10, 'precioCostoUnitarioSes', 'UNITARIO_SES', '1'), constante('c', '2')],
  }), objetivo)
  assert.ok(codigos(duplicado).includes('IDENTIFICADOR_DUPLICADO'))
  // Un identificador como «constructor» o «__proto__» es sólo un nombre: no accede a nada.
  rechaza(() => calcular('constructor * __proto__', {}), 'IDENTIFICADOR_NO_DECLARADO')
})

// 8
test('ejecutor: expresiones no admitidas; la fórmula nunca se evalúa como código', async () => {
  const noAdmitidas = [
    'a ** b', 'a % b', 'a ^ b', '-a', 'a * -b', 'a * 100', '(a + b', 'a + b)', 'a b', 'a +', '', '   ', null,
    'Math.max(a, b)', 'max(a, b)', 'redondear(a)', 'redondear(a, 2, 3)', 'redondear(a, 2.5)', 'a; process.exit(1)',
    'a.constructor', '"a"', 'a[0]', 'a ? b : c', 'a = b', 'a == b', 'a && b', '`a`', 'a\nb',
  ]
  for (const formula of noAdmitidas) {
    rechaza(() => analizarFormula(formula), 'EXPRESION_NO_ADMITIDA')
  }
  assert.ok(analizarFormula('redondear(p / u - d / q, dec)'))
  assert.ok(analizarFormula('redondear(n * t / cien, 2)'))
  const fuente = await readFile(new URL('../src/domain/laboratorioIa/ejecutorDerivaciones.js', import.meta.url), 'utf8')
  assert.doesNotMatch(fuente, /\beval\s*\(|new\s+Function|\bFunction\s*\(|\bvm\b|import\s*\(/)
})

test('ejecutor: magnitudes incompatibles cuando el valor referenciado tiene una magnitud inequívoca', () => {
  const ejecutor = crearEjecutorDerivaciones({ entrada: entradaLatas(), respuesta: respuestaLatas() })
  const objetivo = { numeroLinea: 10, componente: 'netoLinea', ordenDescuento: null }
  const ejecutar = (operandos, formula = 'q * c') => ejecutor.ejecutarDerivacion(derivacionRenglon('netoLinea', { formula, operandos }), objetivo)
  const cantidadComoPrecio = ejecutar([derivado('q', 10, 'cantidadSes', 'CANTIDAD_SES', '18'), derivado('c', 10, 'cantidadSes', 'UNITARIO_SES', '18')])
  assert.deepEqual(codigos(cantidadComoPrecio), ['MAGNITUD_INCOMPATIBLE'])
  const alicuotaComoImporte = ejecutar([operando('t', 'DATO_MAESTRO_SES', ref({ campoMaestro: 'alicuotaIva' }), 'TOTAL_LINEA', '21')], 't')
  assert.deepEqual(codigos(alicuotaComoImporte), ['MAGNITUD_INCOMPATIBLE'])
  // Un valor documental (precio) admite varias magnitudes y OTRA no se contrasta.
  assert.equal(ejecutar([derivado('q', 10, 'cantidadSes', 'OTRA', '18'), derivado('c', 10, 'precioDocumental', 'UNITARIO_DOCUMENTAL', '1')]).estado, 'DIFERENCIA')
})

// Prueba principal.
test('ejecutor: renglón de latas sueltas (0.018 de un bulto 4X6) reconstruye toda la cadena de dependencias', () => {
  const resultado = ejecutarLatas()
  const esperado = {
    cantidadDocumental: ['18', 'REPRODUCIDO_CON_SUPUESTOS'],
    unidadesPorBulto: ['24', 'REPRODUCIDO_CON_SUPUESTOS'],
    cantidadSes: ['18', 'REPRODUCIDO_CON_SUPUESTOS'],
    precioDocumental: ['21554.59', 'REPRODUCIDO_DESDE_FUENTE'],
    descuento: ['2263.23', 'REPRODUCIDO_DESDE_FUENTE'],
    precioCostoUnitarioSes: ['772.372917', 'REPRODUCIDO_CON_SUPUESTOS'],
    netoLinea: ['13902.71', 'REPRODUCIDO_CON_SUPUESTOS'],
    ivaAlicuota: ['21', 'REPRODUCIDO_DESDE_FUENTE'],
    ivaImporte: ['2919.57', 'REPRODUCIDO_CON_SUPUESTOS'],
    impuestoInterno: ['1183.78', 'REPRODUCIDO_DESDE_FUENTE'],
  }
  for (const [componente, [valor, estado]] of Object.entries(esperado)) {
    const item = derivacionDe(resultado, 10, componente)
    assert.equal(item.valorReconstruido, valor, componente)
    assert.equal(item.estado, estado, componente)
    assert.equal(item.comparacion.resultado, 'EXACTO', componente)
  }
  const cantidad = derivacionDe(resultado, 10, 'cantidadDocumental')
  assert.deepEqual(cantidad.operandos.map(({ identificador, procedencia, fuente }) => [identificador, procedencia, fuente]), [
    ['q', 'FUENTE_DOCUMENTAL', 'celda OCR renglón 10, columna 2 (CANTIDAD)'],
    ['escala', 'CONSTANTE_IA', 'constante propuesta por la IA'],
  ])
  const presentacion = derivacionDe(resultado, 10, 'unidadesPorBulto')
  assert.deepEqual(presentacion.operandos.map(({ procedencia }) => procedencia), ['INTERPRETADO_DE_TEXTO', 'INTERPRETADO_DE_TEXTO'])
  assert.match(presentacion.operandos[0].nota, /figura en el texto impreso; su significado lo interpreta la IA/)
  const costo = derivacionDe(resultado, 10, 'precioCostoUnitarioSes')
  assert.deepEqual(costo.operandos.map(({ procedencia }) => procedencia), ['CALCULADO', 'CALCULADO', 'CALCULADO', 'CALCULADO', 'CONVENCION'])
  assert.deepEqual(costo.supuestos.map(({ en, identificador }) => `${en}|${identificador}`).sort(), [
    'renglón 10: cantidadDocumental|escala', 'renglón 10: unidadesPorBulto|a', 'renglón 10: unidadesPorBulto|b',
  ])
  const iva = derivacionDe(resultado, 10, 'ivaImporte')
  assert.equal(iva.operandos.find(({ identificador }) => identificador === 'cien').procedencia, 'CONVENCION', '100 de un porcentaje')
  assert.equal(iva.supuestos.length, 3, 'cada supuesto se informa una vez aunque llegue por varios caminos')
  assert.deepEqual(resultado.resumen, {
    evaluadas: 30, REPRODUCIDO_DESDE_FUENTE: 13, REPRODUCIDO_CON_SUPUESTOS: 17, NO_REPRODUCIBLE: 0, DIFERENCIA: 0, exactas: 30, precisionIntermedia: 0, porRedondeo: 0,
  })
})

test('ejecutor: prueba cruzada entre renglones con referencias trasladadas, no números sustituidos', () => {
  const entrada = entradaLatas()
  const respuesta = respuestaLatas()
  const cruzadas = cruzarDerivacionesRenglones({ entrada, respuesta, numeroLineaA: 10, numeroLineaB: 11 })
  const cruce = (desde, componente) => cruzadas.find((item) => item.desde === desde && item.objetivo.componente === componente)
  // Fórmula del costo del 10 con las fuentes del 11: idéntico.
  assert.deepEqual([cruce(10, 'precioCostoUnitarioSes').formula, cruce(10, 'precioCostoUnitarioSes').valorReconstruido, cruce(10, 'precioCostoUnitarioSes').comparacion.resultado],
    ['redondear(p / u - d / q, dec)', '715.655', 'EXACTO'])
  // Fórmula del 11 (sin redondear) con las fuentes del 10: difiere sólo por el redondeo a 6 decimales.
  const inversa = cruce(11, 'precioCostoUnitarioSes')
  assert.equal(inversa.valorReconstruido, '772.3729166666666666666666666666666666667')
  assert.deepEqual([inversa.comparacion.resultado, inversa.comparacion.diferencia, inversa.estado], ['POR_REDONDEO', '-0.0000003333333333333333333333333333333', 'REPRODUCIDO_CON_SUPUESTOS'])
  assert.deepEqual(cruce(11, 'netoLinea').comparacion, { resultado: 'POR_REDONDEO', diferencia: '0.002506', tolerancia: '0.005' })
  // El traslado sólo cambia el renglón de las referencias.
  const original = respuesta.renglones.find(({ numeroLinea }) => numeroLinea === 10).derivaciones.find(({ componente }) => componente === 'precioCostoUnitarioSes')
  const trasladada = trasladarDerivacion(original, { desde: 10, hacia: 11 })
  assert.equal(trasladada.formula, original.formula)
  assert.deepEqual(trasladada.operandos.map(({ identificador, referencia }) => [identificador, referencia.numeroLinea, referencia.componente]),
    original.operandos.map(({ identificador, referencia }) => [identificador, 11, referencia.componente]))
  assert.equal(original.operandos[0].referencia.numeroLinea, 10, 'no muta la derivación original')
  // La notación bultos.unidades aplicada a un bulto completo (1.000) no reproduce su cantidad: la condición importa.
  const bulto = cruzarDerivacionesRenglones({ entrada, respuesta, numeroLineaA: 10, numeroLineaB: 7 })
  const cantidad = bulto.find((item) => item.desde === 10 && item.objetivo.componente === 'cantidadDocumental')
  assert.deepEqual([cantidad.valorReconstruido, cantidad.valorDeclarado, cantidad.estado], ['1000', '1', 'DIFERENCIA'])
})

test('ejecutor: factura de bebidas completa (bonificación del 100 %, percepción del pie, contratos anteriores)', () => {
  const entrada = entradaBebidas()
  const respuesta = respuestaBebidas()
  const copia = JSON.stringify({ entrada, respuesta })
  const resultado = ejecutarDerivacionesLaboratorioIa({ entrada, respuesta })
  assert.equal(JSON.stringify({ entrada, respuesta }), copia, 'no modifica la entrada ni la respuesta')
  assert.equal(resultado.resumen.evaluadas, 39)
  assert.equal(resultado.resumen.NO_REPRODUCIBLE + resultado.resumen.DIFERENCIA, 0)
  const bonificado = derivacionDe(resultado, 2, 'precioCostoUnitarioSes')
  assert.deepEqual([bonificado.valorReconstruido, bonificado.estado], ['0', 'REPRODUCIDO_CON_SUPUESTOS'], 'UXB sale del texto «1X6»')
  // Con las unidades por bulto del maestro, toda la cadena del costo sale de fuentes comprobables.
  assert.equal(derivacionDe(resultado, 1, 'precioCostoUnitarioSes').estado, 'REPRODUCIDO_DESDE_FUENTE')
  assert.equal(derivacionDe(resultado, 2, 'cantidadSes').valorReconstruido, '6', 'la cantidad recibida no se anula')
  assert.equal(derivacionDe(resultado, 1, 'unidadesPorBulto').operandos[0].procedencia, 'FUENTE_MAESTRO')
  const percepcion = resultado.pie.derivaciones.find(({ objetivo }) => objetivo.claveConcepto === 'tributosGlobalesExtraidos:1')
  assert.deepEqual([percepcion.valorReconstruido, percepcion.estado], ['1368', 'REPRODUCIDO_CON_SUPUESTOS'])
  assert.deepEqual(percepcion.operandos.map(({ identificador, procedencia }) => [identificador, procedencia]),
    [['SUBTOTAL', 'FUENTE_DOCUMENTAL'], ['ALICUOTA', 'CONSTANTE_IA'], ['CIEN', 'CONVENCION']])
  assert.equal(ejecutarDerivacionesLaboratorioIa({ entrada, respuesta: respuestaCorrecta() }), null, 'contrato INTEGRAL_2: sin derivaciones')
})

test('ejecutor: residuo de la precisión intermedia, no atribuible al redondeo declarado', () => {
  const ejecutor = crearEjecutorDerivaciones({ entrada: entradaLatas(), respuesta: respuestaLatas() })
  const resultado = ejecutor.ejecutarDerivacion(derivacionRenglon('cantidadSes', {
    formula: 'q / u * u', operandos: [derivado('q', 7, 'cantidadDocumental', 'CANTIDAD_DOCUMENTAL', '1'), constante('u', '3')],
  }), { numeroLinea: 7, componente: 'cantidadDocumental', ordenDescuento: null })
  // 1 / 3 con 40 dígitos significativos, por 3: 0,999… (40 nueves) contra el 1 declarado.
  assert.equal(resultado.valorReconstruido, `0.${'9'.repeat(40)}`)
  assert.deepEqual([resultado.comparacion.resultado, resultado.comparacion.diferencia], ['PRECISION_INTERMEDIA', `-0.${'0'.repeat(39)}1`])
  assert.equal(resultado.estado, 'REPRODUCIDO_CON_SUPUESTOS', 'la constante 3 es un supuesto')
})
