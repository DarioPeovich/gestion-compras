import assert from 'node:assert/strict'
import test from 'node:test'

import {
  evaluarEconomiaDocumentoCompras,
  RESOLUCION_ECONOMICA_MOTIVOS as M,
} from '../src/services/evaluadorEconomicoDocumentoComprasService.js'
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

test('esCombustible no booleano produce ambigüedad global', () => {
  for (const es_combustible of [null, undefined, 0, 'false']) {
    const resultado = evaluar({ maestro: { es_combustible, imp_interno_monto: '0' } })
    assert.deepEqual(resultado, {
      estado: 'AMBIGUA', motivo: M.TIPO_ARTICULO_NO_RESUELTO, resolucionEconomica: null,
    })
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
