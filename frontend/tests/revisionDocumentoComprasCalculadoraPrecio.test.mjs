import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  agregarTokenFormulaPrecio,
  aplicarEvaluacionEconomicaRevision,
  borrarUltimoTokenFormulaPrecio,
  columnasCalculadoraPrecio,
  construirReglaFormulaPrecio,
  construirReglaPrecioFuncional,
  crearConfiguracionPrecioFuncional,
  descripcionReglaPrecio,
  evaluacionPrecioCostoConfirmable,
  normalizarConstanteFormulaPrecio,
  precioCostoPuedeAvanzar,
  TIPOS_DESCUENTO_PRECIO,
  validarTokensFormulaPrecio,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const columna = (encabezado, magnitudValor = 'UNITARIO_DOCUMENTAL') => ({
  tipo: 'COLUMNA', encabezado, magnitudValor,
})
const operador = (valor) => ({ tipo: 'OPERADOR', valor })
const parentesis = (valor) => ({ tipo: 'PARENTESIS', valor })

test('la calculadora ofrece sólo columnas únicas con valores utilizables en artículos', () => {
  const datos = {
    estructuraColumnasEconomicas: [
      { ordenColumna: 1, encabezadoObservado: 'PRECIO', semantica: 'PRECIO_UNITARIO_FINAL' },
      { ordenColumna: 2, encabezadoObservado: 'IMP INT', semantica: 'TRIBUTO_LINEA' },
      { ordenColumna: 3, encabezadoObservado: 'VACIA', semantica: null },
      { ordenColumna: 4, encabezadoObservado: 'DUP', semantica: null },
      { ordenColumna: 5, encabezadoObservado: 'DUP', semantica: null },
    ],
    lineas: [
      {
        tipoLinea: 'ARTICULO',
        extraido: { valoresEconomicosObservados: [
          { ordenColumna: 1, valorDecimal: '4707.49' },
          { ordenColumna: 2, valorDecimal: '3666.62' },
          { ordenColumna: 3, valorDecimal: null },
          { ordenColumna: 4, valorDecimal: '1' },
          { ordenColumna: 5, valorDecimal: '2' },
        ] },
      },
      {
        tipoLinea: 'CONCEPTO',
        extraido: { valoresEconomicosObservados: [{ ordenColumna: 3, valorDecimal: '99' }] },
      },
    ],
  }
  assert.deepEqual(columnasCalculadoraPrecio(datos).map(({ encabezado }) => encabezado), [
    'PRECIO', 'IMP INT',
  ])
})

test('construye y serializa el caso general PRECIO - IMP INT', () => {
  const tokens = [columna('PRECIO'), operador('-'), columna('IMP INT')]
  const regla = construirReglaFormulaPrecio(tokens)
  assert.equal(validarTokensFormulaPrecio(tokens), true)
  assert.equal(descripcionReglaPrecio(regla),
    'PRECIO (Por unidad impresa) − IMP INT (Por unidad impresa)')
  assert.deepEqual(JSON.parse(JSON.stringify(regla)), regla)
})

test('Número normaliza enteros y decimales y sobrevive el round-trip como CONSTANTE', () => {
  assert.equal(normalizarConstanteFormulaPrecio('100'), '100')
  assert.equal(normalizarConstanteFormulaPrecio('002,50'), '2.50')
  const regla = construirReglaFormulaPrecio([
    columna('PRECIO'), operador('/'),
    { tipo: 'CONSTANTE', valor: normalizarConstanteFormulaPrecio('2,5') },
  ])
  assert.deepEqual(regla.tokens.at(-1), { tipo: 'CONSTANTE', valor: '2.5' })
  assert.throws(() => normalizarConstanteFormulaPrecio('dos'), /número válido/)
})

test('acepta + - * /, agrupación y paréntesis anidados', () => {
  const tokens = [
    parentesis('('), parentesis('('), columna('A'), operador('+'), columna('B'),
    parentesis(')'), operador('*'), columna('C'), parentesis(')'), operador('/'),
    { tipo: 'CONSTANTE', valor: '2' }, operador('-'), columna('D'),
  ]
  assert.equal(validarTokensFormulaPrecio(tokens), true)
  assert.deepEqual(construirReglaFormulaPrecio(tokens).tokens, tokens)
})

test('incorpora columnas y cada operador en orden y Borrar elimina el último elemento', () => {
  let tokens = []
  for (const token of [
    columna('A'), operador('+'), columna('B'), operador('-'), columna('C'),
    operador('*'), columna('D'), operador('/'), columna('E'),
  ]) tokens = agregarTokenFormulaPrecio(tokens, token)
  assert.deepEqual(tokens.map((token) => token.valor ?? token.encabezado), [
    'A', '+', 'B', '-', 'C', '*', 'D', '/', 'E',
  ])
  const borrada = borrarUltimoTokenFormulaPrecio(tokens)
  assert.equal(borrada.at(-1).valor, '/')
  assert.equal(tokens.at(-1).encabezado, 'E')
})

test('permite PRECIO - (PRECIO * BONIF / 100) sin hardcodear la constante', () => {
  const tokens = [
    columna('PRECIO'), operador('-'), parentesis('('), columna('PRECIO'), operador('*'),
    { tipo: 'COLUMNA_ESCALAR', encabezado: 'BONIF' }, operador('/'),
    { tipo: 'CONSTANTE', valor: normalizarConstanteFormulaPrecio('100') }, parentesis(')'),
  ]
  assert.equal(validarTokensFormulaPrecio(tokens), true)
})

test('rechaza desbalance, grupo vacío, operadores u operandos consecutivos e incompletitud', () => {
  const invalidas = [
    [parentesis('('), columna('A')],
    [columna('A'), parentesis(')')],
    [parentesis('('), parentesis(')')],
    [columna('A'), operador('+'), operador('*'), columna('B')],
    [columna('A'), columna('B')],
    [columna('A'), operador('+')],
    [{ tipo: 'DESCONOCIDO', valor: 'A' }],
  ]
  for (const tokens of invalidas) {
    assert.equal(validarTokensFormulaPrecio(tokens), false)
    assert.throws(() => construirReglaFormulaPrecio(tokens), /incompleta|inválido/)
  }
})

test('la Forma simple conserva sus reglas anteriores y la fórmula general no se degrada', () => {
  const simple = construirReglaPrecioFuncional({
    configuracion: {
      reconocida: true,
      tipoDescuento: TIPOS_DESCUENTO_PRECIO.IMPORTE,
      precio: { encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' },
      descuento: { encabezado: 'BONIF', magnitudValor: 'TOTAL_LINEA' },
    },
  })
  assert.deepEqual(simple.tokens, [
    columna('P.UNIT'), operador('-'), columna('BONIF', 'TOTAL_LINEA'),
  ])

  const general = construirReglaFormulaPrecio([
    parentesis('('), columna('A'), operador('+'), columna('B'), parentesis(')'),
    operador('*'), columna('C'),
  ])
  assert.equal(crearConfiguracionPrecioFuncional(general).reconocida, false)
  assert.deepEqual(construirReglaFormulaPrecio(general.tokens), general)
})

test('la UI conserva Forma simple y expone calculadora visual, Número, operadores y Borrar', async () => {
  const [wizard, calculadora] = await Promise.all([
    readFile(new URL('../src/components/documentos/SESBonificacionWizard.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/documentos/SESCalculadoraPrecioCosto.jsx', import.meta.url), 'utf8'),
  ])
  assert.match(wizard, />\s*Forma simple\s*</)
  assert.match(wizard, />\s*Construir fórmula\s*</)
  assert.match(wizard, /<SESCalculadoraPrecioCosto/)
  assert.match(wizard, /setEvaluacionDesactualizada\(true\)/)
  assert.match(wizard, /evaluacionFormulaPendiente\?\.propuestasEconomicas \?\? propuestasEconomicas/)
  assert.match(calculadora, /Precio Costo Unitario SES =/)
  assert.match(calculadora, />\s*Número\s*</)
  assert.match(calculadora, />\s*Borrar\s*</)
  for (const valor of ["valor: '+'", "valor: '-'", "valor: '*'", "valor: '/'"]) {
    assert.ok(calculadora.includes(valor))
  }
  assert.match(calculadora, /valor: '\('/)
  assert.match(calculadora, /valor: '\)'/)
  assert.match(calculadora, /columnas\.map/)
  assert.match(calculadora, /Por unidad impresa/)
})

test('Calcular fórmula conserva una previsualización pendiente sin confirmar automáticamente', async () => {
  const wizard = await readFile(new URL(
    '../src/components/documentos/SESBonificacionWizard.jsx', import.meta.url,
  ), 'utf8')
  assert.match(wizard, /if \(requiereConfirmacion\) \{\s*setEvaluacionFormulaPendiente\(evaluacion\)/)
  assert.match(wizard, /await evaluarReglaPrecio\([\s\S]*?\{ requiereConfirmacion: true \},\s*\)/)
  assert.match(wizard, />\s*Confirmar fórmula\s*</)
  assert.match(wizard, /onClick=\{confirmarFormula\}/)
})

test('la evaluación calculada no abre la compuerta hasta aplicar la confirmación explícita', () => {
  const regla = construirReglaFormulaPrecio([
    columna('PRECIO'), operador('-'), columna('IMP INT'),
  ])
  const propuestasEconomicas = [{
    numeroLinea: 1,
    estado: 'PROPUESTA',
    resolucionEconomica: {
      precioCosto: { estado: 'PROPUESTA', valorUnitarioSesPropuesto: '1040.870000' },
    },
  }]
  const estado = {
    datosDraft: { lineas: [{ numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: {} }] },
    reglasEconomicasProveedor: {},
    reglasEconomicasHistoricas: {},
    reglasEconomicasDocumentales: {},
    reglasEconomicas: {},
    propuestasEconomicas: [],
  }
  const evaluacion = {
    reglasEconomicasTransitorias: { PRECIO_COSTO: regla },
    propuestasEconomicas,
  }

  assert.equal(evaluacionPrecioCostoConfirmable({
    datosDraft: estado.datosDraft,
    propuestasEconomicas,
  }), true)
  assert.equal(evaluacionPrecioCostoConfirmable({
    datosDraft: estado.datosDraft,
    propuestasEconomicas: [{
      ...propuestasEconomicas[0],
      estado: 'AMBIGUA',
    }],
  }), false)
  assert.equal(precioCostoPuedeAvanzar(estado), false)

  const confirmado = aplicarEvaluacionEconomicaRevision(estado, evaluacion)
  assert.equal(precioCostoPuedeAvanzar(confirmado), true)
})

test('el botón de confirmar sólo aparece con cálculo completo y editar invalida el pendiente', async () => {
  const wizard = await readFile(new URL(
    '../src/components/documentos/SESBonificacionWizard.jsx', import.meta.url,
  ), 'utf8')
  assert.match(wizard, /formulaPendienteConfirmable = evaluacionFormulaPendiente != null\s*&& evaluacionPrecioCostoConfirmable/)
  assert.match(wizard, /modo === MODOS_PRECIO\.FORMULA && formulaPendienteConfirmable/)
  assert.match(wizard, /const cambiarFormula = \(tokens\) => \{\s*setTokensFormula\(tokens\)\s*setEvaluacionFormulaPendiente\(null\)/)
  assert.match(wizard, /const cambiarModo = \(siguiente\) => \{[\s\S]*?setEvaluacionFormulaPendiente\(null\)/)
})

test('la Forma simple mantiene la confirmación inmediata existente', async () => {
  const wizard = await readFile(new URL(
    '../src/components/documentos/SESBonificacionWizard.jsx', import.meta.url,
  ), 'utf8')
  assert.match(wizard, /const evaluarConfiguracion = async \(siguiente\) => \{[\s\S]*?await evaluarReglaPrecio\(construirReglaPrecioFuncional/)
  assert.match(wizard, /\} else \{\s*onEvaluacionCompleta\(evaluacion\)/)
})
