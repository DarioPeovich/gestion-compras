import assert from 'node:assert/strict'
import test from 'node:test'

import {
  evaluarEconomiaConceptoDocumentoCompras,
  evaluarEconomiaDocumentoCompras,
  RESOLUCION_ECONOMICA_MOTIVOS as M,
} from '../src/services/evaluadorEconomicoDocumentoComprasService.js'
import { decimalDesde } from '../src/utils/decimalCompras.js'
import { crearLincolnV2Sintetico } from './helpers/comprasDocumentoV2Sintetico.mjs'

const columna = (ordenColumna, encabezadoObservado, semantica = null) => ({
  ordenColumna,
  encabezadoObservado,
  semantica,
  clasificacionSemantica: semantica == null ? 'AMBIGUA' : 'DIRECTA',
})

const crearLinea = ({ cantidad = '1', valores = [], netoLinea = null } = {}) => ({
  numeroLinea: 1,
  tipoLinea: 'ARTICULO',
  extraido: {
    cantidad,
    netoLinea,
    importeTotalLinea: '999999.000000',
    valoresEconomicosObservados: valores.map(([ordenColumna, valorDecimal]) => ({
      ordenColumna,
      valorObservado: valorDecimal,
      valorDecimal,
    })),
  },
  resolucionCantidad: {
    estado: 'CONFIRMADA',
    cantidadSesPropuesta: null,
    cantidadSesConfirmada: '1.000000',
    origen: 'OPERADOR',
    motivo: null,
  },
})

const reglaPrecio = (...encabezadosYOperadores) => ({
  version: 1,
  tipo: 'EXPRESION',
  tokens: encabezadosYOperadores.map((valor, indice) => indice % 2 === 0
    ? { tipo: 'COLUMNA', encabezado: valor }
    : { tipo: 'OPERADOR', valor }),
})

const reglaTributo = (encabezado, magnitud = 'UNITARIO') => ({
  version: 1,
  tipo: 'COLUMNA',
  encabezado,
  magnitud,
})

const reglaPrecioConMagnitudes = (...tokens) => ({
  version: 1,
  tipo: 'EXPRESION',
  tokens: tokens.map((token) => typeof token === 'string'
    ? { tipo: 'OPERADOR', valor: token }
    : { tipo: 'COLUMNA', ...token }),
})

const reglaPrecioConTokens = (tokens) => ({ version: 1, tipo: 'EXPRESION', tokens })
const operando = (encabezado) => ({ tipo: 'COLUMNA', encabezado })
const operador = (valor) => ({ tipo: 'OPERADOR', valor })
const parentesis = (valor) => ({ tipo: 'PARENTESIS', valor })

const evaluar = ({
  linea = crearLinea({ valores: [[1, '100']] }),
  estructura = [columna(1, 'PRECIO')],
  reglas = { PRECIO_COSTO: reglaPrecio('PRECIO') },
  maestro = { es_combustible: false, imp_interno_monto: '0' },
} = {}) => evaluarEconomiaDocumentoCompras({
  linea,
  estructuraColumnasEconomicas: estructura,
  reglasEconomicas: reglas,
  maestroArticulo: maestro,
})

const conceptoBaidist = ({ total = '2518.78', impuestoInterno = '0.00' } = {}) => ({
  numeroLinea: 1,
  tipoLinea: 'CONCEPTO',
  extraido: {
    descripcion: 'SERVICIOS LOGISTICOS',
    cantidad: '1',
    precioUnitarioFinal: null,
    netoLinea: null,
    tributosExtraidos: [{ importe: impuestoInterno }],
    valoresEconomicosObservados: [
      [1, '2081.64'], [2, '437.14'], [3, impuestoInterno], [4, total],
    ].map(([ordenColumna, valorDecimal]) => ({
      ordenColumna, valorObservado: valorDecimal, valorDecimal,
    })),
  },
})

const estructuraBaidist = [
  columna(1, 'PRECIO', 'PRECIO_UNITARIO_LISTA'),
  columna(2, 'IVA', 'IVA_IMPORTE'),
  columna(3, 'IMP INT', 'TRIBUTO_LINEA'),
  columna(4, 'TOTAL', 'IMPORTE_TOTAL_LINEA'),
]

const tiposIva = [
  { ivaTiposID: 3, alicuota: '10.5' },
  { ivaTiposID: 5, alicuota: '21' },
]

test('Baidist propone economía documental inequívoca para SERVICIOS LOGISTICOS', () => {
  const resultado = evaluarEconomiaConceptoDocumentoCompras({
    linea: conceptoBaidist(),
    estructuraColumnasEconomicas: estructuraBaidist,
    tiposIva,
  })

  assert.equal(resultado.estado, 'PROPUESTA')
  assert.deepEqual(resultado.resolucionEconomica, {
    precioCosto: {
      estado: 'PROPUESTA', valorUnitarioDocumental: '2081.640000',
      valorUnitarioSesPropuesto: '2081.640000', valorUnitarioSesConfirmado: null,
      origen: 'EVIDENCIA_DOCUMENTAL', motivo: null,
    },
    ajustePrecisionNeto: {
      estado: 'PROPUESTA', netoDocumental: '2081.640000',
      valorPropuesto: '0.000000', valorConfirmado: null,
      origen: 'EVALUADOR', motivo: null,
    },
    iva: {
      estado: 'PROPUESTA', importeDocumental: '437.140000',
      alicuotaPropuesta: '21.000000', alicuotaConfirmada: null,
      ivaTipoIdConfirmado: 5, origen: 'EVIDENCIA_DOCUMENTAL', motivo: null,
    },
  })
})

test('CONCEPTO acepta un único precio final y rechaza lista + final simultáneos', () => {
  const precioFinal = estructuraBaidist.map((actual) => actual.ordenColumna === 1
    ? { ...actual, semantica: 'PRECIO_UNITARIO_FINAL' }
    : actual)
  const resuelto = evaluarEconomiaConceptoDocumentoCompras({
    linea: conceptoBaidist(), estructuraColumnasEconomicas: precioFinal, tiposIva,
  })
  assert.equal(resuelto.estado, 'PROPUESTA')
  assert.equal(resuelto.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '2081.640000')

  const duplicado = evaluarEconomiaConceptoDocumentoCompras({
    linea: conceptoBaidist(),
    estructuraColumnasEconomicas: [
      ...estructuraBaidist,
      columna(5, 'PRECIO FINAL', 'PRECIO_UNITARIO_FINAL'),
    ],
    tiposIva,
  })
  assert.equal(duplicado.estado, 'AMBIGUA')
  assert.equal(duplicado.motivo, M.EVIDENCIA_CONCEPTO_AMBIGUA)
})

test('CONCEPTO no acepta tributo material y un tributo cero no bloquea', () => {
  const cero = evaluarEconomiaConceptoDocumentoCompras({
    linea: conceptoBaidist(), estructuraColumnasEconomicas: estructuraBaidist, tiposIva,
  })
  assert.equal(cero.estado, 'PROPUESTA')

  const material = evaluarEconomiaConceptoDocumentoCompras({
    linea: conceptoBaidist({ impuestoInterno: '1.00' }),
    estructuraColumnasEconomicas: estructuraBaidist,
    tiposIva,
  })
  assert.equal(material.estado, 'AMBIGUA')
  assert.equal(material.motivo, M.TRIBUTO_CONCEPTO_NO_SOPORTADO)
})

test('CONCEPTO ignora un tributo OCR residual cuya columna vigente es IVA', () => {
  const linea = conceptoBaidist()
  linea.extraido.tributosExtraidos = [
    {
      importe: '437.14', alicuota: null, baseImponible: null,
      codigoObservado: 'IVA', descripcionObservada: null,
    },
    {
      importe: '0.00', alicuota: null, baseImponible: null,
      codigoObservado: 'IMP INT', descripcionObservada: null,
    },
  ]
  const resultado = evaluarEconomiaConceptoDocumentoCompras({
    linea, estructuraColumnasEconomicas: estructuraBaidist, tiposIva,
  })
  assert.equal(resultado.estado, 'PROPUESTA')
  assert.equal(resultado.resolucionEconomica.iva.alicuotaPropuesta, '21.000000')
})

test('CONCEPTO con total que no cierra permanece ambiguo', () => {
  const resultado = evaluarEconomiaConceptoDocumentoCompras({
    linea: conceptoBaidist({ total: '2600.00' }),
    estructuraColumnasEconomicas: estructuraBaidist,
    tiposIva,
  })
  assert.equal(resultado.estado, 'AMBIGUA')
  assert.equal(resultado.motivo, M.TOTAL_CONCEPTO_NO_CONCILIA)
})

test('Lincoln propone P.Unit - Bonif., Imp.Interno unitario y ajuste cero sin neto', async () => {
  const documento = await crearLincolnV2Sintetico()
  const linea = documento.lineas[0]
  linea.resolucionCantidad = {
    estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000',
    cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null,
  }
  const resultado = evaluarEconomiaDocumentoCompras({
    linea,
    estructuraColumnasEconomicas: documento.estructuraColumnasEconomicas,
    reglasEconomicas: {
      PRECIO_COSTO: reglaPrecio('P.UNIT', '-', 'BONIF.'),
      IMP_INTERNO: reglaTributo('IMP INT'),
    },
    maestroArticulo: { es_combustible: false, imp_interno_monto: '999' },
  })

  assert.equal(resultado.estado, 'PROPUESTA')
  assert.deepEqual(resultado.resolucionEconomica.precioCosto, {
    estado: 'PROPUESTA',
    valorUnitarioDocumental: '11311.030000',
    valorUnitarioSesPropuesto: '11311.030000',
    valorUnitarioSesConfirmado: null,
    origen: 'REGLA_PROVEEDOR',
    motivo: null,
  })
  assert.deepEqual(resultado.resolucionEconomica.impInterno, {
    estado: 'PROPUESTA',
    valorDocumental: '946.830000',
    magnitudDocumental: 'UNITARIO',
    valorUnitarioSesPropuesto: '946.830000',
    valorUnitarioSesConfirmado: null,
    origen: 'REGLA_PROVEEDOR',
    motivo: null,
  })
  assert.deepEqual(resultado.resolucionEconomica.ajustePrecisionNeto, {
    estado: 'PROPUESTA', netoDocumental: null, valorPropuesto: '0.000000',
    valorConfirmado: null, origen: 'EVALUADOR', motivo: null,
  })
  assert.equal('icl' in resultado.resolucionEconomica, false)
  assert.equal('idc' in resultado.resolucionEconomica, false)
})

test('Lincoln convierte exactamente 526, 5072 y 7035 a unidades SES con BONIF cero explícito', async () => {
  const documento = await crearLincolnV2Sintetico()
  const cantidadesSes = ['6.000000', '12.000000', '6.000000']
  const preciosEsperados = ['1885.171667', '1033.934167', '19.689480']
  const impuestosEsperados = ['157.805000', '35.526667', '0.354470']

  documento.lineas.forEach((linea, indice) => {
    if (linea.extraido.descuentoImporte == null) {
      linea.extraido.descuentoImporte = '0'
      linea.extraido.valoresEconomicosObservados[1] = {
        ordenColumna: 5, valorObservado: '0', valorDecimal: '0',
      }
    }
    linea.resolucionCantidad = {
      estado: 'CONFIRMADA', cantidadSesPropuesta: cantidadesSes[indice],
      cantidadSesConfirmada: cantidadesSes[indice], origen: 'EVALUADOR', motivo: null,
    }
    const resultado = evaluarEconomiaDocumentoCompras({
      linea,
      estructuraColumnasEconomicas: documento.estructuraColumnasEconomicas,
      reglasEconomicas: {
        PRECIO_COSTO: reglaPrecio('P.UNIT', '-', 'BONIF.'),
        IMP_INTERNO: reglaTributo('IMP INT'),
      },
      maestroArticulo: { es_combustible: false, imp_interno_monto: '999' },
    })
    assert.equal(resultado.estado, 'PROPUESTA')
    assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto,
      preciosEsperados[indice])
    assert.equal(resultado.resolucionEconomica.impInterno.valorUnitarioSesPropuesto,
      impuestosEsperados[indice])
    assert.equal(linea.extraido.precioUnitarioFinal, null)
  })
})

test('1+5. columna de descuento identificada sin ambigüedad con celda vacía se evalúa como 0 (ausencia de bonificación) y la expresión completa propone', () => {
  const resultado = evaluar({
    linea: crearLinea({ valores: [[1, '100']] }), // BONIF. (orden 2) no observado en esta línea
    estructura: [
      columna(1, 'P.UNIT', 'PRECIO_UNITARIO_LISTA'),
      columna(2, 'BONIF.', 'DESCUENTO_IMPORTE'),
    ],
    reglas: { PRECIO_COSTO: reglaPrecio('P.UNIT', '-', 'BONIF.') },
  })
  assert.equal(resultado.estado, 'PROPUESTA')
  assert.equal(resultado.resolucionEconomica.precioCosto.estado, 'PROPUESTA')
  assert.equal(resultado.resolucionEconomica.precioCosto.motivo, null)
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioDocumental, '100.000000')
})

test('2. columna de Precio de Costo con celda vacía sigue AMBIGUA por VALOR_DOCUMENTAL_NO_DISPONIBLE — el 0 no se generaliza', () => {
  const resultado = evaluar({
    linea: crearLinea({ valores: [] }),
    estructura: [columna(1, 'P.UNIT', 'PRECIO_UNITARIO_LISTA')],
    reglas: { PRECIO_COSTO: reglaPrecio('P.UNIT') },
  })
  assert.equal(resultado.estado, 'AMBIGUA')
  assert.equal(resultado.resolucionEconomica.precioCosto.motivo, M.VALOR_DOCUMENTAL_NO_DISPONIBLE)
})

test('3. columna de descuento con valor real conserva ese valor, no se fuerza a 0', () => {
  const resultado = evaluar({
    linea: crearLinea({ valores: [[1, '100'], [2, '15']] }),
    estructura: [
      columna(1, 'P.UNIT', 'PRECIO_UNITARIO_LISTA'),
      columna(2, 'BONIF.', 'DESCUENTO_IMPORTE'),
    ],
    reglas: { PRECIO_COSTO: reglaPrecio('P.UNIT', '-', 'BONIF.') },
  })
  assert.equal(resultado.estado, 'PROPUESTA')
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioDocumental, '85.000000')
})

test('4a. columna de descuento inexistente en la estructura no se convierte a 0 (sigue COLUMNA_NO_ENCONTRADA)', () => {
  const resultado = evaluar({
    linea: crearLinea({ valores: [[1, '100']] }),
    estructura: [columna(1, 'P.UNIT', 'PRECIO_UNITARIO_LISTA')],
    reglas: { PRECIO_COSTO: reglaPrecio('P.UNIT', '-', 'BONIF.') },
  })
  assert.equal(resultado.estado, 'AMBIGUA')
  assert.equal(resultado.resolucionEconomica.precioCosto.motivo, M.COLUMNA_NO_ENCONTRADA)
})

test('4b. columna con semántica ambigua (no descuento) y celda vacía no se convierte a 0', () => {
  const resultado = evaluar({
    linea: crearLinea({ valores: [[1, '100']] }),
    estructura: [
      columna(1, 'P.UNIT', 'PRECIO_UNITARIO_LISTA'),
      columna(2, 'VALOR'), // semantica null -> clasificacionSemantica AMBIGUA, no es descuento
    ],
    reglas: { PRECIO_COSTO: reglaPrecio('P.UNIT', '-', 'VALOR') },
  })
  assert.equal(resultado.estado, 'AMBIGUA')
  assert.equal(resultado.resolucionEconomica.precioCosto.motivo, M.VALOR_DOCUMENTAL_NO_DISPONIBLE)
})

test('4c. columna de descuento duplicada no se convierte a 0 (sigue COLUMNA_DUPLICADA)', () => {
  const resultado = evaluar({
    linea: crearLinea({ valores: [[1, '100']] }),
    estructura: [
      columna(1, 'P.UNIT', 'PRECIO_UNITARIO_LISTA'),
      columna(2, 'BONIF.', 'DESCUENTO_IMPORTE'),
      columna(3, 'BONIF.', 'DESCUENTO_IMPORTE'),
    ],
    reglas: { PRECIO_COSTO: reglaPrecio('P.UNIT', '-', 'BONIF.') },
  })
  assert.equal(resultado.estado, 'AMBIGUA')
  assert.equal(resultado.resolucionEconomica.precioCosto.motivo, M.COLUMNA_DUPLICADA)
})

test('columna de descuento por porcentaje con celda vacía también se evalúa como 0', () => {
  const resultado = evaluar({
    linea: crearLinea({ valores: [[1, '100']] }),
    estructura: [
      columna(1, 'P.UNIT', 'PRECIO_UNITARIO_LISTA'),
      columna(2, 'DESC %', 'DESCUENTO_PORCENTAJE'),
    ],
    reglas: { PRECIO_COSTO: reglaPrecio('P.UNIT', '-', 'DESC %') },
  })
  assert.equal(resultado.estado, 'PROPUESTA')
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioDocumental, '100.000000')
})

test('expresión de una columna redondea HALF_UP a seis al convertir QD/QS', () => {
  const linea = crearLinea({ cantidad: '1', valores: [[1, '100']] })
  linea.resolucionCantidad.cantidadSesConfirmada = '3.000000'
  const resultado = evaluar({ linea })
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '33.333333')

  const borde = evaluar({ linea: crearLinea({ valores: [[1, '1.0000005']] }) })
  assert.equal(borde.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '1.000001')
})

test('respeta precedencia estándar y asociatividad izquierda dentro de cada nivel', () => {
  const casos = [
    { valores: ['10', '2', '3'], expresion: ['A', '-', 'B', '*', 'C'], esperado: '4.000000' },
    { valores: ['20', '4', '3'], expresion: ['A', '/', 'B', '+', 'C'], esperado: '8.000000' },
    { valores: ['10', '2', '3'], expresion: ['A', '-', 'B', '+', 'C'], esperado: '11.000000' },
    { valores: ['12', '2', '3'], expresion: ['A', '*', 'B', '/', 'C'], esperado: '8.000000' },
  ]
  const estructura = [columna(1, 'A'), columna(2, 'B'), columna(3, 'C')]
  for (const caso of casos) {
    const linea = crearLinea({
      valores: caso.valores.map((valor, indice) => [indice + 1, valor]),
    })
    const resultado = evaluar({
      linea,
      estructura,
      reglas: { PRECIO_COSTO: reglaPrecio(...caso.expresion) },
    })
    assert.equal(
      resultado.resolucionEconomica.precioCosto.valorUnitarioDocumental,
      caso.esperado,
    )
  }
})

test('los paréntesis V1 cambian la precedencia y admiten agrupación anidada', () => {
  const estructura = [columna(1, 'A'), columna(2, 'B'), columna(3, 'C')]
  const linea = crearLinea({ valores: [[1, '2'], [2, '3'], [3, '4']] })
  const sinAgrupar = evaluar({
    linea,
    estructura,
    reglas: { PRECIO_COSTO: reglaPrecio('A', '+', 'B', '*', 'C') },
  })
  const agrupada = evaluar({
    linea,
    estructura,
    reglas: { PRECIO_COSTO: reglaPrecioConTokens([
      parentesis('('), operando('A'), operador('+'), operando('B'), parentesis(')'),
      operador('*'), operando('C'),
    ]) },
  })
  const anidada = evaluar({
    linea,
    estructura,
    reglas: { PRECIO_COSTO: reglaPrecioConTokens([
      parentesis('('), parentesis('('), operando('A'), operador('+'), operando('B'),
      parentesis(')'), operador('*'), operando('C'), parentesis(')'),
    ]) },
  })
  assert.equal(sinAgrupar.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '14.000000')
  assert.equal(agrupada.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '20.000000')
  assert.equal(anidada.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '20.000000')
})

test('rechaza estructura inválida con paréntesis, operadores u operandos mal ubicados', () => {
  const invalidas = [
    [parentesis('('), operando('A')],
    [operando('A'), parentesis(')')],
    [parentesis('('), parentesis(')')],
    [operando('A'), operador('+'), operador('*'), operando('B')],
    [operando('A'), operando('B')],
    [operando('A'), operador('+')],
    [{ tipo: 'DESCONOCIDO', valor: 'A' }],
  ]
  for (const tokens of invalidas) {
    const resultado = evaluar({ reglas: { PRECIO_COSTO: reglaPrecioConTokens(tokens) } })
    assert.equal(resultado.resolucionEconomica.precioCosto.motivo, M.EXPRESION_INVALIDA)
  }
})

test('rechaza expresión inválida y división por cero', () => {
  const estructura = [columna(1, 'A'), columna(2, 'CERO')]
  const linea = crearLinea({ valores: [[1, '10'], [2, '0']] })
  const invalida = evaluar({
    linea, estructura, reglas: { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [] } },
  })
  assert.equal(invalida.resolucionEconomica.precioCosto.motivo, M.EXPRESION_INVALIDA)
  const division = evaluar({
    linea, estructura, reglas: { PRECIO_COSTO: reglaPrecio('A', '/', 'CERO') },
  })
  assert.equal(division.resolucionEconomica.precioCosto.motivo, M.DIVISION_POR_CERO)
})

test('distingue columna ausente, duplicada y celda sin valorDecimal', () => {
  const casos = [
    { estructura: [columna(1, 'OTRA')], valores: [[1, '10']], motivo: M.COLUMNA_NO_ENCONTRADA },
    { estructura: [columna(1, 'PRECIO'), columna(2, 'PRECIO')], valores: [[1, '10'], [2, '20']], motivo: M.COLUMNA_DUPLICADA },
    { estructura: [columna(1, 'PRECIO')], valores: [[1, null]], motivo: M.VALOR_DOCUMENTAL_NO_DISPONIBLE },
  ]
  for (const caso of casos) {
    const resultado = evaluar({
      estructura: caso.estructura,
      linea: crearLinea({ valores: caso.valores }),
    })
    assert.equal(resultado.resolucionEconomica.precioCosto.motivo, caso.motivo)
  }
})

test('requiere cantidad documental positiva y Cantidad SES confirmada positiva', () => {
  for (const cantidad of [null, '', 'abc', '0', '-1']) {
    assert.equal(evaluar({ linea: crearLinea({ cantidad, valores: [[1, '100']] }) }).motivo,
      M.CANTIDAD_DOCUMENTAL_INVALIDA)
  }
  for (const cambiar of [
    (linea) => { delete linea.resolucionCantidad },
    (linea) => { linea.resolucionCantidad.estado = 'PROPUESTA' },
    (linea) => { linea.resolucionCantidad.cantidadSesConfirmada = '0' },
  ]) {
    const linea = crearLinea({ valores: [[1, '100']] })
    cambiar(linea)
    assert.equal(evaluar({ linea }).motivo, M.CANTIDAD_SES_NO_CONFIRMADA)
  }
})

test('precio sin regla y resultado negativo quedan ambiguos', () => {
  assert.equal(evaluar({ reglas: {} }).resolucionEconomica.precioCosto.motivo,
    M.REGLA_PRECIO_AUSENTE)
  const resultado = evaluar({
    linea: crearLinea({ valores: [[1, '10'], [2, '20']] }),
    estructura: [columna(1, 'A'), columna(2, 'B')],
    reglas: { PRECIO_COSTO: reglaPrecio('A', '-', 'B') },
  })
  assert.equal(resultado.resolucionEconomica.precioCosto.motivo, M.RESULTADO_NEGATIVO)
})

test('QD=2 y QS=4 convierte precio y tributo UNITARIO sin usar packs', () => {
  const linea = crearLinea({ cantidad: '2', valores: [[1, '100'], [2, '10']] })
  linea.resolucionCantidad.cantidadSesConfirmada = '4.000000'
  const resultado = evaluar({
    linea,
    estructura: [columna(1, 'PRECIO'), columna(2, 'IMP')],
    reglas: {
      PRECIO_COSTO: reglaPrecio('PRECIO'),
      IMP_INTERNO: reglaTributo('IMP', 'UNITARIO'),
    },
  })
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '50.000000')
  assert.equal(resultado.resolucionEconomica.impInterno.valorUnitarioSesPropuesto, '5.000000')
})

test('TOTAL_LINEA divide exclusivamente por Cantidad SES', () => {
  const linea = crearLinea({ cantidad: '2', valores: [[1, '100'], [2, '12'], [3, '10']] })
  linea.resolucionCantidad.cantidadSesConfirmada = '4.000000'
  const resultado = evaluar({
    linea,
    estructura: [columna(1, 'PRECIO'), columna(2, 'IDC'), columna(3, 'ICL')],
    reglas: {
      PRECIO_COSTO: reglaPrecio('PRECIO'),
      ICL: reglaTributo('ICL', 'UNITARIO'),
      IDC: reglaTributo('IDC', 'TOTAL_LINEA'),
    },
    maestro: { es_combustible: true, imp_transf_comb: '90', imp_dioxido_carbono: '80' },
  })
  assert.equal(resultado.resolucionEconomica.icl.valorUnitarioSesPropuesto, '5.000000')
  assert.equal(resultado.resolucionEconomica.idc.valorUnitarioSesPropuesto, '3.000000')
  assert.equal('impInterno' in resultado.resolucionEconomica, false)
})

test('Trafigura convierte ITC e IDC TOTAL_LINEA a unitarios SES sin reinterpretar otras magnitudes', () => {
  const casos = [
    {
      cantidad: '7005.000000', itc: '1854370.61', idc: '211354.86',
      iclUnitario: '264.721001', idcUnitario: '30.172000',
    },
    {
      cantidad: '28727.000000', itc: '7604640.17', idc: '866751.04',
      iclUnitario: '264.721000', idcUnitario: '30.172000',
    },
    {
      cantidad: '10040.000000', itc: '3308661.92', idc: '202677.48',
      iclUnitario: '329.548000', idcUnitario: '20.187000',
    },
  ]

  for (const caso of casos) {
    const linea = crearLinea({
      cantidad: caso.cantidad,
      valores: [[1, '100'], [2, caso.itc], [3, caso.idc]],
    })
    linea.resolucionCantidad.cantidadSesConfirmada = caso.cantidad
    const resultado = evaluar({
      linea,
      estructura: [columna(1, 'PRECIO'), columna(2, 'ITC'), columna(3, 'IDC')],
      reglas: {
        PRECIO_COSTO: reglaPrecio('PRECIO'),
        ICL: reglaTributo('ITC', 'TOTAL_LINEA'),
        IDC: reglaTributo('IDC', 'TOTAL_LINEA'),
      },
      maestro: { es_combustible: true, imp_transf_comb: '0', imp_dioxido_carbono: '0' },
    })

    assert.equal(resultado.estado, 'PROPUESTA')
    assert.equal(resultado.resolucionEconomica.icl.magnitudDocumental, 'TOTAL_LINEA')
    assert.equal(resultado.resolucionEconomica.icl.valorDocumental, decimalDesde(caso.itc).toFixed(6))
    assert.equal(resultado.resolucionEconomica.icl.valorUnitarioSesPropuesto, caso.iclUnitario)
    assert.equal(resultado.resolucionEconomica.idc.magnitudDocumental, 'TOTAL_LINEA')
    assert.equal(resultado.resolucionEconomica.idc.valorUnitarioSesPropuesto, caso.idcUnitario)
  }
})

test('no combustible usa fallback maestro sólo cuando no hay regla', () => {
  const resultado = evaluar({ maestro: { es_combustible: false, imp_interno_monto: '12.5' } })
  assert.deepEqual(resultado.resolucionEconomica.impInterno, {
    estado: 'PROPUESTA', valorDocumental: null, magnitudDocumental: null,
    valorUnitarioSesPropuesto: '12.500000', valorUnitarioSesConfirmado: null,
    origen: 'MAESTRO_SES', motivo: null,
  })
  assert.equal(evaluar({ maestro: { es_combustible: false } })
    .resolucionEconomica.impInterno.motivo, M.VALOR_MAESTRO_NO_DISPONIBLE)
})

test('cero documental explícito tiene prioridad sobre el maestro', () => {
  const resultado = evaluar({
    linea: crearLinea({ valores: [[1, '100'], [2, '0.000000']] }),
    estructura: [columna(1, 'PRECIO'), columna(2, 'IMP')],
    reglas: { PRECIO_COSTO: reglaPrecio('PRECIO'), IMP_INTERNO: reglaTributo('IMP') },
    maestro: { es_combustible: false, imp_interno_monto: '99' },
  })
  assert.equal(resultado.resolucionEconomica.impInterno.valorDocumental, '0.000000')
  assert.equal(resultado.resolucionEconomica.impInterno.valorUnitarioSesPropuesto, '0.000000')
  assert.equal(resultado.resolucionEconomica.impInterno.origen, 'REGLA_PROVEEDOR')
})

test('combustible resuelve sólo ICL/IDC y admite fallback maestro real', () => {
  const resultado = evaluar({
    maestro: { es_combustible: true, imp_transf_comb: '4.5', imp_dioxido_carbono: 2 },
  })
  assert.equal(resultado.resolucionEconomica.icl.valorUnitarioSesPropuesto, '4.500000')
  assert.equal(resultado.resolucionEconomica.idc.valorUnitarioSesPropuesto, '2.000000')
  assert.equal('impInterno' in resultado.resolucionEconomica, false)
})

test('esCombustible no booleano conserva el precio calculable y deja pendiente sólo el tipo fiscal', () => {
  for (const es_combustible of [null, undefined, 0, 'false']) {
    const resultado = evaluar({ maestro: { es_combustible, imp_interno_monto: '0' } })
    assert.equal(resultado.estado, 'AMBIGUA')
    assert.equal(resultado.motivo, M.TIPO_ARTICULO_NO_RESUELTO)
    assert.equal(resultado.resolucionEconomica.precioCosto.estado, 'PROPUESTA')
    assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '100.000000')
  }
})

test('NETO_LINEA explícito calcula ajustes positivo y negativo', () => {
  for (const [netoLinea, esperado] of [['101', '1.000000'], ['99', '-1.000000']]) {
    const resultado = evaluar({ linea: crearLinea({ netoLinea, valores: [[1, '100']] }) })
    assert.equal(resultado.resolucionEconomica.ajustePrecisionNeto.netoDocumental,
      `${netoLinea}.000000`)
    assert.equal(resultado.resolucionEconomica.ajustePrecisionNeto.valorPropuesto, esperado)
  }
})

test('obtiene NETO_LINEA desde estructura sólo cuando es inequívoco', () => {
  const resultado = evaluar({
    linea: crearLinea({ valores: [[1, '100'], [2, '101']] }),
    estructura: [columna(1, 'PRECIO'), columna(2, 'NETO', 'NETO_LINEA')],
  })
  assert.equal(resultado.resolucionEconomica.ajustePrecisionNeto.netoDocumental, '101.000000')
  assert.equal(resultado.resolucionEconomica.ajustePrecisionNeto.valorPropuesto, '1.000000')
})

test('ausencia de NETO_LINEA produce ajuste cero y nunca usa IMPORTE_TOTAL_LINEA', () => {
  const resultado = evaluar({
    linea: crearLinea({ valores: [[1, '100'], [2, '999999']] }),
    estructura: [columna(1, 'PRECIO'), columna(2, 'TOTAL', 'IMPORTE_TOTAL_LINEA')],
  })
  assert.equal(resultado.resolucionEconomica.ajustePrecisionNeto.netoDocumental, null)
  assert.equal(resultado.resolucionEconomica.ajustePrecisionNeto.valorPropuesto, '0.000000')
})

test('normaliza operandos mixtos a total de línea antes de calcular el precio SES', () => {
  const linea = crearLinea({
    cantidad: '2.000',
    valores: [[1, '32018.31'], [2, '3201.83'], [3, '8313.22']],
  })
  linea.resolucionCantidad.cantidadSesConfirmada = '48.000000'
  linea.actualizacionArticuloProveedor = {
    actualizarCodigoProveedor: false,
    packCompra: '24.000000',
    usarPackCompra: true,
    actualizarPackCompra: false,
  }
  const resultado = evaluarEconomiaDocumentoCompras({
    linea,
    estructuraColumnasEconomicas: [
      columna(1, 'P.UNIT'), columna(2, 'BONIF.'), columna(3, 'IMP INT'),
    ],
    reglasEconomicas: {
      PRECIO_COSTO: reglaPrecioConMagnitudes(
        { encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' },
        '-',
        { encabezado: 'BONIF.', magnitudValor: 'TOTAL_LINEA' },
      ),
      IMP_INTERNO: reglaTributo('IMP INT', 'TOTAL_LINEA'),
    },
    maestroArticulo: { es_combustible: false, imp_interno_monto: '0' },
    semanticaCantidad: 'PACK',
  })

  assert.equal(resultado.estado, 'PROPUESTA')
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioDocumental, '30417.395000')
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '1267.391458')
  assert.equal(resultado.resolucionEconomica.impInterno.valorUnitarioSesPropuesto, '173.192083')
  assert.equal(linea.extraido.valoresEconomicosObservados[1].valorDecimal, '3201.83')
})

test('PACK reutiliza cantidad SES y PackCompra operacional para la magnitud económica', () => {
  const linea = crearLinea({ cantidad: '0.006', valores: [[1, '19689.48'], [2, '0']] })
  linea.resolucionCantidad.cantidadSesConfirmada = '6.000000'
  linea.actualizacionArticuloProveedor = {
    actualizarCodigoProveedor: true,
    packCompra: '24.000000',
    usarPackCompra: true,
    actualizarPackCompra: false,
  }
  const reglas = {
    PRECIO_COSTO: reglaPrecioConMagnitudes(
      { encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' },
      '-',
      { encabezado: 'BONIF.', magnitudValor: 'TOTAL_LINEA' },
    ),
  }
  const resultado = evaluarEconomiaDocumentoCompras({
    linea,
    estructuraColumnasEconomicas: [columna(1, 'P.UNIT'), columna(2, 'BONIF.')],
    reglasEconomicas: reglas,
    maestroArticulo: { es_combustible: false, imp_interno_monto: '0' },
    semanticaCantidad: 'PACK',
  })
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioDocumental, '19689.480000')
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '820.395000')

  const sinPack = structuredClone(linea)
  delete sinPack.actualizacionArticuloProveedor
  assert.equal(evaluarEconomiaDocumentoCompras({
    linea: sinPack,
    estructuraColumnasEconomicas: [columna(1, 'P.UNIT'), columna(2, 'BONIF.')],
    reglasEconomicas: reglas,
    maestroArticulo: { es_combustible: false, imp_interno_monto: '0' },
    semanticaCantidad: 'PACK',
  }).motivo, M.PACK_COMPRA_NO_DISPONIBLE)
})

test('distingue unitario documental, por artículo y total de línea con PACK', () => {
  const crearCaso = (valor, magnitudValor) => {
    const linea = crearLinea({
      cantidad: '2',
      valores: [[1, valor]],
      netoLinea: '108100.32',
    })
    linea.resolucionCantidad.cantidadSesConfirmada = '48.000000'
    linea.actualizacionArticuloProveedor = {
      actualizarCodigoProveedor: false,
      packCompra: '24.000000',
      usarPackCompra: true,
      actualizarPackCompra: false,
    }
    return evaluarEconomiaDocumentoCompras({
      linea,
      estructuraColumnasEconomicas: [columna(1, 'PRECIO')],
      reglasEconomicas: {
        PRECIO_COSTO: reglaPrecioConMagnitudes({ encabezado: 'PRECIO', magnitudValor }),
      },
      maestroArticulo: { es_combustible: false, imp_interno_monto: '0' },
      semanticaCantidad: 'PACK',
    })
  }

  const documental = crearCaso('2252.09', 'UNITARIO_DOCUMENTAL')
  assert.equal(documental.resolucionEconomica.precioCosto.valorUnitarioDocumental, '2252.090000')
  assert.equal(documental.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '93.837083')

  const porArticulo = crearCaso('2252.09', 'UNITARIO_SES')
  assert.equal(porArticulo.resolucionEconomica.precioCosto.valorUnitarioDocumental, '54050.160000')
  assert.equal(porArticulo.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '2252.090000')
  assert.equal(porArticulo.resolucionEconomica.ajustePrecisionNeto.valorPropuesto, '0.000000')

  const totalLinea = crearCaso('108100.32', 'TOTAL_LINEA')
  assert.equal(totalLinea.resolucionEconomica.precioCosto.valorUnitarioDocumental, '54050.160000')
  assert.equal(totalLinea.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '2252.090000')
})

test('PRESENTACION desacopla precio por unidad y precio por Presentación (Pack)', () => {
  const crearCaso = (
    valor, magnitudValor, packVenta = '1.000000', unidadesPorPresentacion = '10.000000',
  ) => {
    const linea = crearLinea({ cantidad: '1', valores: [[1, valor]] })
    linea.resolucionCantidad.cantidadSesConfirmada = decimalDesde(
      unidadesPorPresentacion,
    ).dividedBy(packVenta).toFixed(6)
    linea.resolucionPresentacion = {
      estado: 'CONFIRMADA',
      unidadesPorPresentacion,
      packVenta,
      origen: 'COLUMNA_DOCUMENTO',
    }
    return evaluarEconomiaDocumentoCompras({
      linea,
      estructuraColumnasEconomicas: [columna(1, 'PRECIO')],
      reglasEconomicas: {
        PRECIO_COSTO: reglaPrecioConMagnitudes({ encabezado: 'PRECIO', magnitudValor }),
      },
      maestroArticulo: { es_combustible: false, imp_interno_monto: '0' },
      semanticaCantidad: 'PRESENTACION',
    })
  }

  assert.equal(
    crearCaso('2727.19', 'UNITARIO_SES')
      .resolucionEconomica.precioCosto.valorUnitarioSesPropuesto,
    '2727.190000',
  )
  assert.equal(
    crearCaso('2727.19', 'UNITARIO_SES', '1.000000', '24.000000')
      .resolucionEconomica.precioCosto.valorUnitarioSesPropuesto,
    '2727.190000',
  )
  assert.equal(
    crearCaso('27271.90', 'UNITARIO_PRESENTACION')
      .resolucionEconomica.precioCosto.valorUnitarioSesPropuesto,
    '2727.190000',
  )
  assert.equal(
    crearCaso('500', 'UNITARIO_PRESENTACION', '2.000000')
      .resolucionEconomica.precioCosto.valorUnitarioSesPropuesto,
    '100.000000',
  )
})

test('Maxiconsumo conserva los tres precios UNITARIO_SES al variar UxB', () => {
  const casos = [
    ['2727.19', '10.000000'],
    ['454.46', '24.000000'],
    ['1487.52', '10.000000'],
  ]
  for (const [precio, unidadesPorPresentacion] of casos) {
    const linea = crearLinea({ cantidad: '1', valores: [[1, precio]] })
    linea.resolucionCantidad.cantidadSesConfirmada = unidadesPorPresentacion
    linea.resolucionPresentacion = {
      estado: 'CONFIRMADA',
      unidadesPorPresentacion,
      packVenta: '1.000000',
      origen: 'COLUMNA_DOCUMENTO',
    }
    const resultado = evaluarEconomiaDocumentoCompras({
      linea,
      estructuraColumnasEconomicas: [columna(1, 'PRECIO')],
      reglasEconomicas: {
        PRECIO_COSTO: reglaPrecioConMagnitudes({
          encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES',
        }),
      },
      maestroArticulo: { es_combustible: false, imp_interno_monto: '0' },
      semanticaCantidad: 'PRESENTACION',
    })
    assert.equal(
      resultado.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto,
      `${precio}0000`,
    )
  }
})

test('tributo UNITARIO_SES conserva directamente el valor por artículo', () => {
  const linea = crearLinea({ cantidad: '2', valores: [[1, '2252.09'], [2, '10.5']] })
  linea.resolucionCantidad.cantidadSesConfirmada = '48.000000'
  linea.actualizacionArticuloProveedor = {
    actualizarCodigoProveedor: false,
    packCompra: '24.000000',
    usarPackCompra: true,
    actualizarPackCompra: false,
  }
  const resultado = evaluarEconomiaDocumentoCompras({
    linea,
    estructuraColumnasEconomicas: [columna(1, 'PRECIO'), columna(2, 'IMP INT')],
    reglasEconomicas: {
      PRECIO_COSTO: reglaPrecioConMagnitudes({
        encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES',
      }),
      IMP_INTERNO: reglaTributo('IMP INT', 'UNITARIO_SES'),
    },
    maestroArticulo: { es_combustible: false, imp_interno_monto: '0' },
    semanticaCantidad: 'PACK',
  })

  assert.equal(resultado.resolucionEconomica.impInterno.valorUnitarioSesPropuesto, '10.500000')
})

test('COLUMNA_ESCALAR conserva DTO=4 sin multiplicarlo por cantidades', () => {
  const reglaEscalar = {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [{ tipo: 'COLUMNA_ESCALAR', encabezado: 'DTO' }],
  }
  const unidad = evaluar({
    linea: crearLinea({ valores: [[1, '4']] }),
    estructura: [columna(1, 'DTO')],
    reglas: { PRECIO_COSTO: reglaEscalar },
  })
  assert.equal(unidad.resolucionEconomica.precioCosto.valorUnitarioDocumental, '4.000000')

  const cantidadesDistintas = crearLinea({ cantidad: '2', valores: [[1, '4']] })
  cantidadesDistintas.resolucionCantidad.cantidadSesConfirmada = '48.000000'
  const resultado = evaluar({
    linea: cantidadesDistintas,
    estructura: [columna(1, 'DTO')],
    reglas: { PRECIO_COSTO: reglaEscalar },
  })
  assert.equal(
    decimalDesde(resultado.resolucionEconomica.precioCosto.valorUnitarioDocumental)
      .times(2).toString(),
    '4',
  )
})

test('CONSTANTE evalúa Decimal(100) y rechaza valores inválidos', () => {
  const constante = evaluar({
    reglas: {
      PRECIO_COSTO: {
        version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'CONSTANTE', valor: '100' }],
      },
    },
  })
  assert.equal(constante.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '100.000000')

  for (const valor of ['NaN', 'Infinity', 'cien']) {
    const invalida = evaluar({
      reglas: {
        PRECIO_COSTO: {
          version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'CONSTANTE', valor }],
        },
      },
    })
    assert.equal(invalida.resolucionEconomica.precioCosto.motivo, M.EXPRESION_INVALIDA)
  }
})

test('WINEROD aplica PRECIO por artículo menos DTO porcentual sin redondeo prematuro', () => {
  const linea = crearLinea({
    cantidad: '2',
    valores: [[1, '2252.09'], [2, '4']],
  })
  linea.resolucionCantidad.cantidadSesConfirmada = '48.000000'
  linea.actualizacionArticuloProveedor = {
    actualizarCodigoProveedor: false,
    packCompra: '24.000000',
    usarPackCompra: true,
    actualizarPackCompra: false,
  }
  const resultado = evaluarEconomiaDocumentoCompras({
    linea,
    estructuraColumnasEconomicas: [columna(1, 'PRECIO'), columna(2, 'DTO')],
    reglasEconomicas: {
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
    },
    maestroArticulo: { es_combustible: false, imp_interno_monto: '0' },
    semanticaCantidad: 'PACK',
  })

  const precio = resultado.resolucionEconomica.precioCosto
  assert.equal(precio.valorUnitarioDocumental, '51888.153600')
  assert.equal(precio.valorUnitarioSesPropuesto, '2162.006400')
  assert.equal(decimalDesde(precio.valorUnitarioSesPropuesto).times(48).toString(), '103776.3072')
})

test('división por CONSTANTE cero continúa siendo rechazada', () => {
  const resultado = evaluar({
    reglas: {
      PRECIO_COSTO: {
        version: 1,
        tipo: 'EXPRESION',
        tokens: [
          { tipo: 'COLUMNA', encabezado: 'PRECIO' },
          { tipo: 'OPERADOR', valor: '/' },
          { tipo: 'CONSTANTE', valor: '0' },
        ],
      },
    },
  })
  assert.equal(resultado.resolucionEconomica.precioCosto.motivo, M.DIVISION_POR_CERO)
})
