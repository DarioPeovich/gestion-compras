import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { crearEjecutorDerivaciones } from '../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import {
  informeReutilizacionMarkdown,
  reconocerPresentacion,
  reutilizarFormulasLaboratorioIa,
} from '../scripts/experimentos/reutilizacionFormulasLaboratorioIa.js'
import { condicion, derivacionPie, derivacionRenglon, operando } from './helpers/laboratorioIaDerivaciones.mjs'

// Laboratorio IA — Experimento 2: reutilización de las fórmulas de una factura de origen (contrato INTEGRAL_3) en
// otra factura del mismo formato, sin OpenAI y sin matching. Facturas sintéticas con la forma de las de un
// proveedor de bebidas real (CANTIDAD en bultos o en notación bultos.unidades, P.UNIT por bulto, BONIF. e IMP INT
// por línea, PRECIO sin derivación); proveedor, descripciones e importes son inventados.

const COLUMNAS = ['CODIGO', 'CANTIDAD', 'DESCRIPCION', 'P.UNIT', 'BONIF.', 'IMP INT', 'PRECIO']
const columnas = (encabezados = COLUMNAS) => encabezados.map((encabezadoImpreso, indice) => ({
  ordenColumna: indice + 1, encabezadoImpreso, encabezadoGrupoImpreso: null, columnaEconomica: ['P.UNIT', 'BONIF.', 'IMP INT', 'PRECIO'].includes(encabezadoImpreso),
}))
const comprobante = (numero, cuit = '30-00000000-9') => ({
  tipo: 'FACTURA', letra: 'A', puntoVenta: 7, numero, fechaEmision: '2026-10-01', moneda: null, proveedorImpreso: { razonSocial: 'BEBIDAS EJEMPLO S.A.', cuit },
})
// [numeroLinea, descripción, cantidad, P.UNIT, BONIF. | null, IMP INT]
const renglonOcr = ([numeroLinea, descripcion, cantidad, unitario, bonificacion, interno], encabezados = COLUMNAS) => {
  const valores = { CODIGO: [`90${numeroLinea}`, null], CANTIDAD: [cantidad, cantidad], DESCRIPCION: [descripcion, null], 'P.UNIT': [unitario, unitario], 'BONIF.': [bonificacion ?? '', bonificacion], DESCUENTO: [bonificacion ?? '', bonificacion], 'IMP INT': [interno, interno], PRECIO: ['1.00', '1.00'] }
  return {
    numeroLinea,
    descripcionImpresa: descripcion,
    unidadImpresa: null,
    cantidadImpresa: cantidad,
    celdas: encabezados.map((encabezado, indice) => ({ ordenColumna: indice + 1, valorImpreso: valores[encabezado][0], valorNumerico: valores[encabezado][1] })),
    codigoImpreso: `90${numeroLinea}`,
  }
}
const pieOcr = ({ subtotal, internos, iva, percepcion, total }) => ({
  totales: { netoGravado: subtotal, netoNoGravado: null, exento: null, iva, total },
  iva: [{ alicuota: null, baseImponible: null, importe: iva }],
  conceptos: [
    { claveConcepto: 'tributosGlobalesExtraidos:0', codigoImpreso: null, descripcionImpresa: 'IMP INTERNOS', importe: internos },
    { claveConcepto: 'tributosGlobalesExtraidos:1', codigoImpreso: 'PER. 9999', descripcionImpresa: null, importe: percepcion },
  ],
  apariciones: [['SUBTOTAL', subtotal], ['IMP INTERNOS', internos], ['IVA INSCRIPTO', iva], ['PER. 9999', percepcion], ['TOTAL', total]]
    .map(([etiquetaImpresa, valor], indice) => ({ orden: indice + 1, etiquetaImpresa, valorImpreso: valor, valorNumerico: valor })),
})

// ── Origen: cinco renglones con las fórmulas que entregó la IA (variantes con y sin redondear incluidas) ──
const ORIGEN = [
  // renglón OCR, presentación (texto, números), declarados: cantidad documental, uxb, cantidad física, costo, neto, IVA, fórmula del costo, ¿neto redondeado?
  { ocr: [1, 'GASEOSA A PET X6 1500CC', '1.000', '7001.00', '700.00', '100.00'], token: 'X6', numeros: ['6'], d: ['1', '6', '6', '1050.166667', '6301.00', '1323.21'], costo: 'redondear(p / u - d / q, dec)', redondeo: true },
  { ocr: [2, 'AGUA B PET X12 500CC', '1.000', '4800.00', '480.00', '0.00'], token: 'X12', numeros: ['12'], d: ['1', '12', '12', '360', '4320', '907.20'], costo: 'p / u - d / q', redondeo: false },
  { ocr: [3, 'SODA C X6 PET1500#', '1.000', '3000.00', null, '0.00'], token: 'X6', numeros: ['6'], d: ['1', '6', '6', '500', '3000', '630.00'], costo: 'p / u', redondeo: false },
  { ocr: [4, 'CERVEZA D 4X6 LAT 473', '1.000', '24000.00', null, '1200.00'], token: '4X6', numeros: ['4', '6'], d: ['1', '24', '24', '1000', '24000', '5040.00'], costo: 'p / u', redondeo: false },
  { ocr: [5, 'CERVEZA D 4X6 LAT 473', '0.018', '24000.00', '1800.00', '900.00'], token: '4X6', numeros: ['4', '6'], d: ['18', '24', '18', '900', '16200.00', '3402.00'], costo: 'redondear(p / u - d / q, dec)', redondeo: true, suelta: true },
]
const PIE_ORIGEN = { subtotal: '53821.00', internos: '2200.00', iva: '11302.41', percepcion: '1614.63', total: '68938.04' }

const columna = (identificador, numeroLinea, ordenColumna, magnitud, valor) => operando(identificador, 'COLUMNA_DOCUMENTAL', { numeroLinea, ordenColumna, textoImpreso: valor }, magnitud, valor)
const derivado = (identificador, numeroLinea, componente, magnitud, valor, ordenDescuento = null) => operando(identificador, 'VALOR_DERIVADO', { numeroLinea, componente, ordenDescuento }, magnitud, valor)
const constante = (identificador, valor) => operando(identificador, 'CONSTANTE', {}, 'FACTOR', valor)
const directo = (componente, identificador, numeroLinea, ordenColumna, magnitud, valor, ordenDescuento = null) => derivacionRenglon(componente, {
  tipo: 'VALOR_DOCUMENTAL', formula: identificador, operandos: [columna(identificador, numeroLinea, ordenColumna, magnitud, valor)],
  condiciones: [condicion('ESTRUCTURAL', `columna ${ordenColumna}`)],
}, ordenDescuento)

const derivacionesOrigen = ({ ocr: [n, , cantidad, unitario, bonificacion, interno], token, numeros, d: [cd, uxb, cs, costo, neto], costo: formulaCosto, redondeo, suelta }) => [
  suelta
    ? derivacionRenglon('cantidadDocumental', {
      formula: 'q * escala', operandos: [columna('q', n, 2, 'CANTIDAD_DOCUMENTAL', cantidad), constante('escala', '1000')],
      condiciones: [condicion('SUPUESTO', 'la parte decimal codifica unidades sueltas')], reutilizacion: 'SOLO_DOCUMENTO_ACTUAL',
    })
    : directo('cantidadDocumental', 'q', n, 2, 'CANTIDAD_DOCUMENTAL', cd),
  derivacionRenglon('unidadesPorBulto', numeros.length === 1
    ? { tipo: 'VALOR_DOCUMENTAL', formula: 'u', operandos: [operando('u', 'DESCRIPCION_DOCUMENTAL', { numeroLinea: n, ordenColumna: 3, textoImpreso: token }, 'UNIDADES_POR_BULTO', numeros[0])], condiciones: [condicion('SEMANTICA', `${token} son unidades`)], reutilizacion: 'SOLO_DOCUMENTO_ACTUAL' }
    : { formula: 'a * b', operandos: ['a', 'b'].map((id, indice) => operando(id, 'DESCRIPCION_DOCUMENTAL', { numeroLinea: n, ordenColumna: 3, textoImpreso: token }, 'FACTOR', numeros[indice])), condiciones: [condicion('SEMANTICA', `${token} son packs`)], reutilizacion: 'SOLO_DOCUMENTO_ACTUAL' }),
  suelta
    ? derivacionRenglon('cantidadSes', { formula: 'q', operandos: [derivado('q', n, 'cantidadDocumental', 'CANTIDAD_DOCUMENTAL', cd)] })
    : derivacionRenglon('cantidadSes', { formula: 'b * u', operandos: [derivado('b', n, 'cantidadDocumental', 'CANTIDAD_DOCUMENTAL', cd), derivado('u', n, 'unidadesPorBulto', 'UNIDADES_POR_BULTO', uxb)] }),
  directo('precioDocumental', 'p', n, 4, 'POR_BULTO', unitario),
  ...(bonificacion == null ? [] : [directo('descuento', 'd', n, 5, 'TOTAL_LINEA', bonificacion, 1)]),
  derivacionRenglon('precioCostoUnitarioSes', {
    formula: formulaCosto,
    operandos: [
      derivado('p', n, 'precioDocumental', 'POR_BULTO', unitario),
      derivado('u', n, 'unidadesPorBulto', 'UNIDADES_POR_BULTO', uxb),
      ...(bonificacion == null ? [] : [derivado('d', n, 'descuento', 'TOTAL_LINEA', bonificacion, 1), derivado('q', n, 'cantidadSes', 'CANTIDAD_SES', cs)]),
      ...(formulaCosto.startsWith('redondear') ? [constante('dec', '6')] : []),
    ],
  }),
  derivacionRenglon('netoLinea', {
    formula: redondeo ? 'redondear(q * c, dec)' : 'q * c',
    operandos: [derivado('q', n, 'cantidadSes', 'CANTIDAD_SES', cs), derivado('c', n, 'precioCostoUnitarioSes', 'UNITARIO_SES', costo), ...(redondeo ? [constante('dec', '2')] : [])],
  }),
  derivacionRenglon('ivaAlicuota', { formula: 't', operandos: [operando('t', 'DATO_MAESTRO_SES', { numeroLinea: n, campoMaestro: 'alicuotaIva' }, 'PORCENTAJE', '21')], reutilizacion: 'SOLO_DOCUMENTO_ACTUAL' }),
  derivacionRenglon('ivaImporte', {
    formula: 'redondear(n * t / cien, dec)',
    operandos: [derivado('n', n, 'netoLinea', 'TOTAL_LINEA', neto), derivado('t', n, 'ivaAlicuota', 'PORCENTAJE', '21'), constante('cien', '100'), constante('dec', '2')],
  }),
  directo('impuestoInterno', 'i', n, 6, 'TOTAL_LINEA', interno),
]
const det = (valor) => ({ estado: 'DETERMINADO', valor })
const respuestaOrigen = () => ({
  version: 'LABORATORIO_IA_INTEGRAL_3',
  estado: 'INTERPRETADA',
  renglones: ORIGEN.map((renglon) => {
    const [n, , , unitario, bonificacion, interno] = renglon.ocr
    const [cd, uxb, cs, costo, neto, iva] = renglon.d
    return {
      numeroLinea: n,
      cantidadDocumental: det(cd), unidadesPorBulto: det(uxb), cantidadSes: det(cs), precioDocumental: det(unitario),
      descuentos: bonificacion == null ? [] : [{ tipo: 'IMPORTE', valor: bonificacion }],
      precioCostoUnitarioSes: det(costo), netoLinea: det(neto), ivaAlicuota: det('21'), ivaImporte: det(iva), impuestoInterno: det(interno),
      derivaciones: derivacionesOrigen(renglon),
    }
  }),
  pie: {
    conceptos: [
      { claveConcepto: 'tributosGlobalesExtraidos:0', etiquetaImpresa: 'IMP INTERNOS', importe: '2200.00', clasificacion: 'IMPUESTO_INTERNO', tratamiento: 'DISTRIBUIDO_EN_RENGLONES' },
      { claveConcepto: 'tributosGlobalesExtraidos:1', etiquetaImpresa: 'PER. 9999', importe: '1614.63', clasificacion: 'PERCEPCION', tratamiento: 'CARGO_INDEPENDIENTE' },
    ],
    derivaciones: [
      derivacionPie('tributosGlobalesExtraidos:0', { tipo: 'VALOR_DOCUMENTAL', formula: 'i', operandos: [operando('i', 'APARICION_PIE', { claveConcepto: 'tributosGlobalesExtraidos:0', ordenAparicion: 2 }, 'IMPORTE_PIE', '2200.00')] }),
      derivacionPie('tributosGlobalesExtraidos:1', { tipo: 'VALOR_DOCUMENTAL', formula: 'p', operandos: [operando('p', 'APARICION_PIE', { claveConcepto: 'tributosGlobalesExtraidos:1', ordenAparicion: 4 }, 'IMPORTE_PIE', '1614.63')] }),
    ],
  },
})
const entradaOrigen = () => ({
  version: 'LABORATORIO_IA_ENTRADA_1',
  observadoEnDocumento: { comprobante: comprobante(100), columnas: columnas(), renglones: ORIGEN.map(({ ocr }) => renglonOcr(ocr)), pie: pieOcr(PIE_ORIGEN) },
  conocidoPorSes: {
    articulosPorRenglon: ORIGEN.map(({ ocr: [numeroLinea] }) => ({
      numeroLinea, articuloSesId: 9100 + numeroLinea, origenAsociacion: 'DOCUMENTO', maestro: { procedencia: 'MAESTRO_SES', disponible: true, alicuotaIva: '21', unidadesPorPackVenta: null, unidadesPorPackCompra: null },
    })),
  },
})

// ── Destino: bultos completos (con y sin bonificación), presentación pegada, una no reconocida (PET6), una sin
// respaldo (X24) y latas sueltas. ──
const DESTINO = [
  [1, 'GASEOSA A PET X6 1500CC', '2.000', '7001.00', '1400.00', '200.00'],
  [2, 'AGUA B PETX12 500CC', '1.000', '4800.00', '480.00', '0.00'],
  [3, 'SODA C PETX6 1500', '1.000', '3001.00', null, '0.00'],
  [4, 'GASEOSA E PET6 500', '2.000', '6000.00', '1200.00', '0.00'],
  [5, 'AGUA F X24 500CC', '1.000', '4800.00', '480.00', '0.00'],
  [6, 'CERVEZA D 4X6 LAT 473', '0.012', '24000.00', '1200.00', '600.00'],
]
const PIE_DESTINO = { subtotal: '45843.00', internos: '800.00', iva: '9627.03', percepcion: '1375.29', total: '57645.32' }
const entradaDestino = ({ encabezados = COLUMNAS, pie = PIE_DESTINO, cuit } = {}) => ({
  version: 'LABORATORIO_IA_ENTRADA_1',
  observadoEnDocumento: { comprobante: comprobante(200, cuit), columnas: columnas(encabezados), renglones: DESTINO.map((renglon) => renglonOcr(renglon, encabezados)), pie: pieOcr(pie) },
  conocidoPorSes: { articulosPorRenglon: DESTINO.map(([numeroLinea]) => ({ numeroLinea, articuloSesId: null, origenAsociacion: null, maestro: null })) },
})

const ejecutar = ({ origen = {}, destino = {} } = {}) => reutilizarFormulasLaboratorioIa({
  origen: { entrada: entradaOrigen(), respuesta: respuestaOrigen(), ...origen },
  destino: { entrada: entradaDestino(), ...destino },
})
const valorDe = (resultado, numeroLinea, componente) => resultado.renglones.find((renglon) => renglon.numeroLinea === numeroLinea).valores.find((item) => item.componente === componente)
const resumen = (resultado) => resultado.renglones.map(({ numeroLinea, valores }) => [numeroLinea, valores.map(({ componente, valor, categoria }) => [componente, valor, categoria])])

test('compatibilidad de formato: mismo proveedor, tipo, punto de venta, columnas y pie; un CUIT o una columna distinta detiene la aplicación', () => {
  const resultado = ejecutar()
  assert.equal(resultado.compatibilidad.compatible, true)
  assert.equal(resultado.aplicado, true)
  const condicion = (clave) => resultado.compatibilidad.condiciones.find((item) => item.clave === clave)
  for (const clave of ['CUIT_PROVEEDOR', 'TIPO_COMPROBANTE', 'PUNTO_DE_VENTA', 'COLUMNA BONIF.', 'MAGNITUD BONIF.', 'ESTRUCTURA DEL PIE']) assert.equal(condicion(clave).resultado, 'CUMPLE', clave)
  assert.match(condicion('COLUMNAS SIN DERIVACION').detalle, /CODIGO, PRECIO/)

  const otroProveedor = ejecutar({ destino: { entrada: entradaDestino({ cuit: '30-11111111-1' }) } })
  assert.equal(otroProveedor.aplicado, false)
  assert.deepEqual(otroProveedor.renglones, [])
  assert.match(otroProveedor.compatibilidad.motivo, /CUIT_PROVEEDOR/)

  const sinBonificacion = ejecutar({ destino: { entrada: entradaDestino({ encabezados: COLUMNAS.map((item) => (item === 'BONIF.' ? 'DESCUENTO' : item)) }) } })
  assert.equal(sinBonificacion.aplicado, false)
  assert.match(sinBonificacion.compatibilidad.motivo, /COLUMNA BONIF\./)
  assert.match(informeReutilizacionMarkdown(sinBonificacion), /Formato incompatible: no se aplicó ninguna regla/)
})

test('reasociación de columnas: con BONIF. e IMP INT en otro orden, las referencias siguen al encabezado y el resultado no cambia', () => {
  const reordenadas = ['CODIGO', 'CANTIDAD', 'DESCRIPCION', 'P.UNIT', 'IMP INT', 'BONIF.', 'PRECIO']
  const resultado = ejecutar({ destino: { entrada: entradaDestino({ encabezados: reordenadas }) } })
  assert.equal(resultado.compatibilidad.mapaColumnas.get(5), 6)
  assert.equal(resultado.compatibilidad.mapaColumnas.get(6), 5)
  assert.match(resultado.compatibilidad.condiciones.find(({ clave }) => clave === 'COLUMNA BONIF.').detalle, /reasociada/)
  assert.deepEqual(resumen(resultado), resumen(ejecutar()))
  assert.equal(valorDe(resultado, 1, 'descuento 1').operandos[0].fuente, 'celda OCR renglón 1, columna 6 (BONIF.)')
})

test('selección de fórmulas: plantillas del origen por rasgos, con la convención de redondeo heredada', () => {
  const resultado = ejecutar()
  assert.deepEqual(resultado.convenciones, { precioCostoUnitarioSes: 6, netoLinea: 2, ivaImporte: 2 })
  // Con y sin redondear(…, 6) final es la misma regla: una sola plantilla de costo con bonificación.
  const costoConBonificacion = resultado.plantillas.find(({ formulasOrigen }) => formulasOrigen.includes('p / u - d / q'))
  assert.deepEqual(costoConBonificacion.formulasOrigen, ['redondear(p / u - d / q, dec)', 'p / u - d / q'])
  assert.deepEqual(costoConBonificacion.lineasOrigen, [1, 2, 5])
  assert.ok(costoConBonificacion.validacion.every(({ estado }) => estado.startsWith('REPRODUCIDO_')))

  const r1 = valorDe(resultado, 1, 'precioCostoUnitarioSes')
  assert.equal(r1.formula, 'redondear(p / u - d / q, dec)')
  assert.equal(r1.valor, '1050.166667')
  assert.equal(valorDe(resultado, 1, 'netoLinea').valor, '12602')
  // Sin bonificación: la fórmula del origen sin descuento, con el redondeo de la convención agregado.
  const r3 = valorDe(resultado, 3, 'precioCostoUnitarioSes')
  assert.equal(r3.formula, 'redondear(p / u, 6)')
  assert.equal(r3.valor, '500.166667')
  assert.equal(valorDe(resultado, 3, 'netoLinea').valor, '3001')
  assert.deepEqual(resultado.renglones.find(({ numeroLinea }) => numeroLinea === 1).similares, [1, 2])
})

test('presentaciones conocidas: los números salen del texto del destino; PETX6 se lee al final de la palabra', () => {
  const respaldadas = [{ token: 'X6', forma: 'X#', numeros: ['6'], lineas: [1] }, { token: 'X12', forma: 'X#', numeros: ['12'], lineas: [2] }, { token: '4X6', forma: '#X#', numeros: ['4', '6'], lineas: [4] }]
  assert.equal(reconocerPresentacion('PEPSI PET X6 1500CC', respaldadas).token, 'X6')
  assert.deepEqual(reconocerPresentacion('POMELO PETX12 1.5L', respaldadas), { estado: 'RECONOCIDA', token: 'X12', forma: 'X#', numeros: ['12'], palabra: 'PETX12', adherida: true, lineasOrigen: [2] })
  assert.equal(reconocerPresentacion('CERVEZA 4X6 LAT', respaldadas).token, '4X6')

  const resultado = ejecutar()
  const r2 = valorDe(resultado, 2, 'unidadesPorBulto')
  assert.equal(r2.valor, '12')
  assert.equal(r2.categoria, 'CALCULADO_CON_REGLA_HEREDADA')
  assert.equal(r2.operandos[0].procedencia, 'INTERPRETADO_DE_TEXTO')
  assert.match(r2.operandos[0].fuente, /«X12» del renglón 2/)
  assert.equal(valorDe(resultado, 2, 'cantidadSes').valor, '12')
})

test('presentaciones desconocidas: PET6 queda condicional y X24 pendiente; el neto se calcula porque no depende de la presentación', () => {
  const respaldadas = [{ token: 'X6', forma: 'X#', numeros: ['6'], lineas: [1] }, { token: 'X12', forma: 'X#', numeros: ['12'], lineas: [2] }]
  assert.deepEqual(reconocerPresentacion('GASEOSA PET6 500', respaldadas), { estado: 'NO_RECONOCIDA', hipotesis: [{ token: 'X6', palabra: 'PET6' }] })
  assert.deepEqual(reconocerPresentacion('AGUA X24 500CC', respaldadas), { estado: 'NO_RESPALDADA', tokens: ['X24'] })
  assert.equal(reconocerPresentacion('MIX X6 X12', respaldadas).estado, 'AMBIGUA')

  const resultado = ejecutar()
  for (const componente of ['unidadesPorBulto', 'cantidadSes', 'precioCostoUnitarioSes']) {
    assert.equal(valorDe(resultado, 4, componente).categoria, 'CALCULADO_CONDICIONAL', componente)
    assert.match(valorDe(resultado, 4, componente).condicional, /«PET6» equivale a X6/)
    assert.equal(valorDe(resultado, 5, componente).categoria, 'NO_DETERMINABLE', componente)
    assert.equal(valorDe(resultado, 5, componente).motivo.codigo, 'PRESENTACION_PENDIENTE')
  }
  assert.equal(valorDe(resultado, 4, 'precioCostoUnitarioSes').valor, '900')
  assert.deepEqual(valorDe(resultado, 4, 'precioCostoUnitarioSes').hipotesis, [{ token: 'X6', valor: '900' }, { token: 'X12', valor: '450' }])
  for (const [numeroLinea, neto] of [[4, '10800'], [5, '4320']]) {
    const valor = valorDe(resultado, numeroLinea, 'netoLinea')
    assert.equal(valor.valor, neto)
    assert.equal(valor.categoria, 'CALCULADO_CON_REGLA_HEREDADA')
    assert.match(valor.invariante, /X6, X12/)
  }
})

test('bultos completos y unidades sueltas: 2.000 no se multiplica por 1000; 0.012 usa q * escala y queda condicional', () => {
  const resultado = ejecutar()
  const bultos = valorDe(resultado, 1, 'cantidadDocumental')
  assert.equal(bultos.formula, 'q')
  assert.equal(bultos.valor, '2')
  assert.equal(bultos.categoria, 'REPRODUCIDO_DESDE_EVIDENCIA')
  assert.equal(valorDe(resultado, 1, 'cantidadSes').valor, '12')

  const sueltas = valorDe(resultado, 6, 'cantidadDocumental')
  assert.equal(sueltas.formula, 'q * escala')
  assert.equal(sueltas.valor, '12')
  assert.equal(sueltas.categoria, 'CALCULADO_CONDICIONAL')
  assert.ok(sueltas.supuestos.some(({ identificador, procedencia }) => identificador === 'escala' && procedencia === 'CONSTANTE_IA'))
  assert.equal(valorDe(resultado, 6, 'unidadesPorBulto').valor, '24')
  for (const [componente, valor] of [['cantidadSes', '12'], ['precioCostoUnitarioSes', '900'], ['netoLinea', '10800']]) {
    assert.equal(valorDe(resultado, 6, componente).valor, valor)
    assert.equal(valorDe(resultado, 6, componente).categoria, 'CALCULADO_CONDICIONAL', componente)
  }
})

test('bonificaciones: con o sin descuento según el OCR; la bonificación es importe total de línea y la conciliación lo respalda', () => {
  const resultado = ejecutar()
  assert.equal(valorDe(resultado, 3, 'descuento 1'), undefined)
  assert.ok(!valorDe(resultado, 3, 'precioCostoUnitarioSes').operandos.some(({ identificador }) => identificador === 'd'))
  // 2 bultos de 7001.00 con 1400.00 de bonificación total: 14002.00 − 1400.00.
  assert.equal(valorDe(resultado, 1, 'netoLinea').valor, '12602')
  assert.equal(valorDe(resultado, 1, 'descuento 1').operandos[0].procedencia, 'FUENTE_DOCUMENTAL')
  // Si fuera por bulto, los renglones 1 y 4 (2 bultos) sumarían 1400.00 + 1200.00 más de bonificación.
  assert.deepEqual(resultado.conciliacion.bonificacion, { renglones: 2, desvioAlternativo: '2600.00' })
})

test('impuestos internos: valor documental por renglón, separado del costo neto y conciliado con el pie', () => {
  const resultado = ejecutar()
  const interno = valorDe(resultado, 1, 'impuestoInterno')
  assert.equal(interno.valor, '200')
  assert.equal(interno.categoria, 'REPRODUCIDO_DESDE_EVIDENCIA')
  assert.ok(!valorDe(resultado, 1, 'precioCostoUnitarioSes').operandos.some(({ valorUsado }) => valorUsado === '200'))
  assert.deepEqual(resultado.conciliacion.impuestosInternos, { calculado: '800', documental: '800.00', diferencia: '0', resultado: 'EXACTA', concepto: 'IMP INTERNOS' })
  assert.deepEqual(resultado.pie.map(({ claveDestino, valor, categoria }) => [claveDestino, valor, categoria]), [
    ['tributosGlobalesExtraidos:0', '800', 'REPRODUCIDO_DESDE_EVIDENCIA'],
    ['tributosGlobalesExtraidos:1', '1375.29', 'REPRODUCIDO_DESDE_EVIDENCIA'],
  ])
})

test('conciliación: diferencias informadas sin alterar documentos ni distribuir centavos; IVA y percepción sólo como control global', () => {
  const exacta = ejecutar().conciliacion
  assert.equal(exacta.subtotal.resultado, 'EXACTA')
  assert.deepEqual(exacta.subtotal.netosCondicionales, [6])
  assert.equal(exacta.totalPie.resultado, 'EXACTA')
  assert.equal(exacta.totalDesdeRenglones.resultado, 'EXACTA')
  assert.equal(exacta.iva.tasaRedondeada, '21')
  assert.equal(exacta.iva.coincide, true)
  assert.equal(exacta.percepciones[0].tasaRedondeada, '3')
  assert.equal(exacta.percepciones[0].tratamiento, 'CARGO_INDEPENDIENTE')

  const pie = { ...PIE_DESTINO, subtotal: '45842.99', total: '57645.31' }
  const conCentavo = ejecutar({ destino: { entrada: entradaDestino({ pie }) } })
  assert.deepEqual([conCentavo.conciliacion.subtotal.diferencia, conCentavo.conciliacion.subtotal.resultado], ['0.01', 'DIFERENCIA_DE_REDONDEO'])
  assert.equal(conCentavo.conciliacion.subtotal.documental, '45842.99')
  assert.deepEqual(resumen(conCentavo), resumen(ejecutar()))
})

test('sin matching: el maestro del destino se descarta y la alícuota por artículo queda rechazada', () => {
  const entrada = entradaDestino()
  entrada.conocidoPorSes.articulosPorRenglon = DESTINO.map(([numeroLinea]) => ({
    numeroLinea, articuloSesId: 9200 + numeroLinea, origenAsociacion: 'DOCUMENTO', maestro: { procedencia: 'MAESTRO_SES', disponible: true, alicuotaIva: '10.5', unidadesPorPackCompra: '6' },
  }))
  const resultado = ejecutar({ destino: { entrada } })
  assert.equal(resultado.descartado.articulosAsociados, DESTINO.length)
  for (const { numeroLinea } of resultado.renglones) {
    assert.equal(valorDe(resultado, numeroLinea, 'ivaAlicuota').motivo.codigo, 'REQUIERE_MATCHING')
    assert.equal(valorDe(resultado, numeroLinea, 'ivaImporte').categoria, 'NO_DETERMINABLE')
  }
  assert.ok(resultado.renglones.flatMap(({ valores }) => valores).every(({ operandos }) => operandos.every(({ procedencia }) => procedencia !== 'FUENTE_MAESTRO')))
  assert.deepEqual(resumen(resultado), resumen(ejecutar()))
})

test('sin respuestas IA en el destino ni valores declarados del origen como operandos', () => {
  const base = resumen(ejecutar())
  // Una respuesta IA del destino se ignora.
  const respuestaDestino = { version: 'LABORATORIO_IA_INTEGRAL_3', renglones: DESTINO.map(([numeroLinea]) => ({ numeroLinea, netoLinea: det('1'), precioCostoUnitarioSes: det('1'), derivaciones: [] })), pie: { derivaciones: [] } }
  const conRespuesta = ejecutar({ destino: { respuesta: respuestaDestino } })
  assert.equal(conRespuesta.descartado.respuestaIa, true)
  assert.deepEqual(resumen(conRespuesta), base)
  // Los valores que la IA declaró en los operandos del origen (salvo constantes y presentaciones) no llegan al destino.
  const envenenada = respuestaOrigen()
  for (const renglon of envenenada.renglones) {
    for (const derivacion of renglon.derivaciones) {
      for (const item of derivacion.operandos) if (!['CONSTANTE', 'DESCRIPCION_DOCUMENTAL'].includes(item.origen)) item.valor = '999999'
    }
  }
  assert.deepEqual(resumen(ejecutar({ origen: { respuesta: envenenada } })), base)
})

test('el ejecutor sin valores declarados calcula sin comparar; el modo por defecto no cambia', () => {
  const respuesta = { version: 'LABORATORIO_IA_INTEGRAL_3', renglones: [{ numeroLinea: 1, derivaciones: [directo('precioDocumental', 'p', 1, 4, 'POR_BULTO', null)] }], pie: { derivaciones: [] } }
  const entrada = entradaDestino()
  const calculado = crearEjecutorDerivaciones({ entrada, respuesta, compararConDeclarado: false }).ejecutarObjetivo({ numeroLinea: 1, componente: 'precioDocumental', ordenDescuento: null })
  assert.deepEqual([calculado.estado, calculado.valorReconstruido, calculado.comparacion, calculado.valorDeclarado], ['CALCULADO_DESDE_FUENTE', '7001', null, null])
  const faltante = crearEjecutorDerivaciones({ entrada, respuesta, compararConDeclarado: false }).ejecutarObjetivo({ numeroLinea: 1, componente: 'netoLinea', ordenDescuento: null })
  assert.equal(faltante.errores[0].codigo, 'DEPENDENCIA_SIN_DERIVACION')
  const comparado = crearEjecutorDerivaciones({ entrada, respuesta }).ejecutarObjetivo({ numeroLinea: 1, componente: 'precioDocumental', ordenDescuento: null })
  assert.equal(comparado.estado, 'NO_REPRODUCIBLE')
  assert.equal(comparado.errores[0].codigo, 'REFERENCIA_INEXISTENTE')
})

const congelar = (valor) => {
  if (valor && typeof valor === 'object') {
    Object.values(valor).forEach(congelar)
    Object.freeze(valor)
  }
  return valor
}
const sha256 = (contenido) => createHash('sha256').update(contenido).digest('hex')
const SCRIPT = fileURLToPath(new URL('../scripts/experimentos/reutilizarFormulasLaboratorioIa.mjs', import.meta.url))

test('no modifica las ejecuciones guardadas: entradas congeladas en memoria y archivos con el mismo SHA-256', async () => {
  const origen = { entrada: entradaOrigen(), respuesta: respuestaOrigen() }
  const destino = { entrada: entradaDestino() }
  const copia = JSON.stringify({ origen, destino })
  reutilizarFormulasLaboratorioIa({ origen: congelar(origen), destino: congelar(destino) })
  assert.equal(JSON.stringify({ origen, destino }), copia)

  const directorio = await mkdtemp(path.join(tmpdir(), 'ses-reutilizacion-'))
  try {
    const rutaOrigen = path.join(directorio, 'ejecucion.json')
    const rutaDestino = path.join(directorio, 'destino.json')
    const rutaInforme = path.join(directorio, 'informe.md')
    await writeFile(rutaOrigen, JSON.stringify({ ejecucionId: 'sintetica', documento: { id: 'doc-origen' }, entrada: entradaOrigen(), respuestaOriginal: { json: respuestaOrigen() }, validacion: { valida: true } }))
    await writeFile(rutaDestino, JSON.stringify({ documentoId: 'doc-destino', entrada: entradaDestino() }))
    const antes = [sha256(await readFile(rutaOrigen)), sha256(await readFile(rutaDestino))]

    const corrida = spawnSync(process.execPath, [SCRIPT, '--origen', rutaOrigen, '--destino', rutaDestino, '--salida', rutaInforme], { encoding: 'utf8' })
    assert.equal(corrida.status, 0, corrida.stderr)
    const informe = await readFile(rutaInforme, 'utf8')
    for (const seccion of ['## A. Compatibilidad documental', '## B. Reutilización por renglón', '## C. Resultados económicos', '## D. Conciliación', '## E. Conclusión']) assert.ok(informe.includes(seccion), seccion)
    assert.match(informe, /Ejecución de origen sin cambios: SHA-256/)

    const sobreEntrada = spawnSync(process.execPath, [SCRIPT, '--origen', rutaOrigen, '--destino', rutaDestino, '--salida', rutaOrigen], { encoding: 'utf8' })
    assert.notEqual(sobreEntrada.status, 0)
    assert.match(sobreEntrada.stderr, /--salida no puede ser un archivo de entrada/)
    assert.deepEqual([sha256(await readFile(rutaOrigen)), sha256(await readFile(rutaDestino))], antes)
  } finally {
    await rm(directorio, { recursive: true, force: true })
  }
})
