import assert from 'node:assert/strict'
import test from 'node:test'

import { validarYNormalizarPerfil, hashCanonicoPerfil } from '../src/domain/interpretacionFactura/perfil.js'
import { InterpretacionFacturaError } from '../src/domain/interpretacionFactura/normalizacion.js'
import {
  PieV2PerfilInvalidoError,
  aplicarPerfilPieV2,
  aprenderPieV2DesdeResultado,
  normalizarSeccionPieV2Perfil,
} from '../src/domain/interpretacionPie/perfilPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'

// Dominio del pie v2 aprendido (puro). Escenarios SINTÉTICOS del generador: etiquetas aleatorias con una
// semilla propia (el "formato" del proveedor: cada etiqueta con el mismo concepto) e importes con otra
// (cada factura). Ningún texto, importe ni posición fija.

const ETIQUETAS = 4242
const factura = (semilla, opciones = {}) => generarEscenarioPie({ semillaEtiquetas: ETIQUETAS, barajar: false, ...opciones }, semilla).entrada
// Otro orden de lectura de la misma evidencia (la identidad de cada observación no depende del orden).
const invertirLectura = (entrada) => {
  const copia = structuredClone(entrada)
  const total = copia.documento.conceptosPieObservados.length
  copia.documento.conceptosPieObservados = copia.documento.conceptosPieObservados
    .map((observado, indice) => ({ ...observado, orden: total - indice }))
    .reverse()
  return copia
}
const sinDecisiones = (entrada) => ({ ...structuredClone(entrada), decisiones: { ia: null, operador: [], resolucionesTributariasOperador: [] } })
// Confirmación del operador: todas las decisiones del generador por el canal del operador.
const confirmada = (entrada) => verificarPieV2({
  ...sinDecisiones(entrada),
  decisiones: {
    ia: null,
    operador: entrada.decisiones.ia.observaciones.map(({ id, explicacion: _explicacion, ...decision }) => ({ id, decision })),
    resolucionesTributariasOperador: [],
  },
})
const columnasDe = (entrada) => entrada.detalle.columnas.map(({ ordenColumna, encabezado }) => ({ ordenColumna, encabezadoObservado: encabezado }))
const aprender = (entrada) => aprenderPieV2DesdeResultado({ resultado: confirmada(entrada), columnas: columnasDe(entrada) })

test('mismo formato, otros importes y otro orden de lectura: el pie aprendido verifica sin IA y con los importes nuevos', () => {
  const primera = factura(1)
  const { pieV2, motivos } = aprender(primera)
  assert.deepEqual(motivos, [])
  assert.ok(pieV2.observaciones.some(({ decision }) => decision.operacion?.tipo === 'SUMA_COLUMNAS'), 'incluye un control por columnas')
  const segunda = invertirLectura(factura(2))
  const aplicacion = aplicarPerfilPieV2({ entrada: sinDecisiones(segunda), seccion: normalizarSeccionPieV2Perfil(pieV2) })
  assert.equal(aplicacion.resultado.verificacionV2.estado, 'VERIFICADA', JSON.stringify(aplicacion.resultado.verificacionV2))
  for (const observacion of aplicacion.resultado.observaciones.filter(({ material }) => material)) {
    assert.equal(observacion.decision.origen, 'PERFIL_LOCAL')
  }
  assert.deepEqual(aplicacion.noAplicadas, [])
  // Ningún importe de la primera factura aparece en lo aprendido.
  const texto = JSON.stringify(pieV2)
  for (const { valorObservado, valorDecimal } of primera.documento.conceptosPieObservados) {
    if (valorDecimal != null && !/^0(?:\.0+)?$/.test(valorDecimal)) assert.equal(texto.includes(valorDecimal), false, valorDecimal)
    if (valorObservado != null && /\d/.test(valorObservado)) assert.equal(texto.includes(valorObservado), false, valorObservado)
  }
  assert.equal(/obs:|ordenColumna|numeroLinea/.test(texto), false)
})

test('una columna reubicada se resuelve por su encabezado (nunca por posición)', () => {
  const { pieV2 } = aprender(factura(1))
  const segunda = sinDecisiones(factura(3))
  // La columna tributaria del control cambia de posición en esta factura.
  const [primeraColumna] = segunda.detalle.columnas
  const nuevaPosicion = 90
  segunda.detalle.columnas = segunda.detalle.columnas.map((columna) => (columna === primeraColumna ? { ...columna, ordenColumna: nuevaPosicion } : columna))
  for (const renglon of segunda.detalle.renglones) {
    renglon.celdas = renglon.celdas.map((celda) => (celda.ordenColumna === primeraColumna.ordenColumna ? { ...celda, ordenColumna: nuevaPosicion } : celda))
      .sort((a, b) => a.ordenColumna - b.ordenColumna)
  }
  segunda.detalle.columnas.sort((a, b) => a.ordenColumna - b.ordenColumna)
  const aplicacion = aplicarPerfilPieV2({ entrada: segunda, seccion: pieV2 })
  assert.equal(aplicacion.resultado.verificacionV2.estado, 'VERIFICADA')
  const control = aplicacion.resultado.observaciones.find(({ decision }) => decision?.operacion?.tipo === 'SUMA_COLUMNAS')
  assert.ok(control.decision.operacion.columnas.includes(nuevaPosicion))
})

test('sin correspondencia inequívoca no se inventa: signo distinto, observación ausente y etiqueta repetida quedan en el residuo', () => {
  const { pieV2 } = aprender(factura(1))
  const entrada = sinDecisiones(factura(4))
  const materiales = entrada.documento.conceptosPieObservados.filter(({ valorDecimal }) => valorDecimal != null && !/^0(?:\.0+)?$/.test(valorDecimal))
  // Otro signo para la primera; la segunda sin etiqueta legible; la tercera repite la etiqueta de la cuarta.
  const [conSigno, sinEtiqueta, repetida, original] = materiales
  conSigno.valorDecimal = `-${conSigno.valorDecimal}`
  conSigno.valorObservado = `-${conSigno.valorObservado}`
  sinEtiqueta.etiquetaObservada = null
  repetida.etiquetaObservada = original.etiquetaObservada
  const aplicacion = aplicarPerfilPieV2({ entrada, seccion: pieV2 })
  const motivos = new Set(aplicacion.noAplicadas.map(({ motivo }) => motivo))
  for (const motivo of ['SIGNO_DISTINTO', 'OBSERVACION_AUSENTE', 'OBSERVACION_AMBIGUA']) assert.ok(motivos.has(motivo), motivo)
  const porEtiqueta = (etiqueta) => aplicacion.resultado.observaciones.filter(({ etiquetaImpresa }) => etiquetaImpresa === etiqueta)
  for (const observacion of [...porEtiqueta(conSigno.etiquetaObservada), ...porEtiqueta(original.etiquetaObservada)]) {
    assert.notEqual(observacion.decision?.origen, 'PERFIL_LOCAL', observacion.etiquetaImpresa)
  }
  assert.equal(aplicacion.resultado.verificacionV2.estado, 'CON_PENDIENTES', 'el residuo queda pendiente; nunca se confirma solo')
})

test('una regla aprendida que no verifica con esta factura se descarta y vuelve al residuo (los controles nunca se relajan)', () => {
  const primera = factura(1)
  const { pieV2 } = aprender(primera)
  // Un perfil alterado declara como TOTAL un componente: dos totales son una incoherencia.
  const alterado = structuredClone(pieV2)
  const componente = alterado.observaciones.find(({ decision }) => decision.rol === 'COMPONENTE' && decision.concepto === 'IVA')
  componente.decision = { ...componente.decision, rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE', alicuotaIva: null }
  const aplicacion = aplicarPerfilPieV2({ entrada: sinDecisiones(factura(5)), seccion: normalizarSeccionPieV2Perfil(alterado) })
  assert.ok(aplicacion.noAplicadas.some(({ motivo }) => motivo === 'NO_VERIFICA'))
  assert.deepEqual(aplicacion.resultado.verificacionV2.incoherencias, [], 'lo que no verifica no queda aplicado')
  assert.ok(aplicacion.aplicadas.length > 0, 'las reglas independientes válidas se conservan')
})

test('precedencia: operador > documento (PERFIL_LOCAL persistido) > perfil', () => {
  const { pieV2 } = aprender(factura(1))
  const entrada = sinDecisiones(factura(6))
  const base = aplicarPerfilPieV2({ entrada, seccion: pieV2 })
  const [primera, segunda] = base.aplicadas
  const decisionDe = (id) => { const { origen: _origen, ...resto } = base.resultado.observaciones.find((item) => item.id === id).decision; return resto }
  const informativa = { rol: 'INFORMATIVO', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null }
  const conOperador = { ...entrada, decisiones: { ...entrada.decisiones, operador: [{ id: primera, decision: informativa }] } }
  const aplicacion = aplicarPerfilPieV2({ entrada: conOperador, seccion: pieV2, persistidas: [{ id: segunda, decision: decisionDe(segunda) }] })
  const origen = (id) => aplicacion.resultado.observaciones.find((item) => item.id === id).decision.origen
  assert.equal(origen(primera), 'OPERADOR')
  assert.equal(origen(segunda), 'PERFIL_LOCAL')
  assert.deepEqual(aplicacion.persistidas, [segunda])
  assert.equal(aplicacion.aplicadas.includes(primera) || aplicacion.aplicadas.includes(segunda), false)
})

test('contrato del perfil: sección estricta, sin IDs locales; un perfil sin pieV2 normaliza y se hashea igual que antes', () => {
  const { pieV2 } = aprender(factura(1))
  const perfilBase = {
    version: 1, categoria: 'FACTURA', proveedor: { cuit: '30715770810' },
    columnas: [{ encabezado: 'Importe', requerida: true, semantica: 'NETO_LINEA' }],
    cantidad: { semantica: 'UNIDADES', columnaUnidadesPorPresentacion: null },
    reglas: {}, asociacionRenglones: { estrategia: 'NINGUNA' }, pie: null,
  }
  const sinSeccion = validarYNormalizarPerfil(perfilBase)
  assert.equal(Object.hasOwn(sinSeccion, 'pieV2'), false)
  assert.equal(hashCanonicoPerfil(validarYNormalizarPerfil({ ...perfilBase, pieV2: null })), hashCanonicoPerfil(sinSeccion))
  const conSeccion = validarYNormalizarPerfil({ ...perfilBase, pieV2 })
  assert.deepEqual(conSeccion.pieV2, normalizarSeccionPieV2Perfil(pieV2))
  assert.notEqual(hashCanonicoPerfil(conSeccion), hashCanonicoPerfil(sinSeccion))
  const rechazos = [
    ['clave extra', (s) => { s.observaciones[0].importe = '100.00' }],
    ['rol pendiente', (s) => { s.observaciones[0].decision.rol = 'PENDIENTE' }],
    ['signo inválido', (s) => { s.observaciones[0].signo = 'CERO' }],
    ['alícuota mal formada', (s) => { s.observaciones.find(({ decision }) => decision.concepto === 'IVA').decision.alicuotaIva = '21' }],
    ['referencia colgante', (s) => { s.observaciones.find(({ decision }) => decision.operacion != null).decision.operacion.objetivo = 'NO EXISTE' }],
    ['etiqueta repetida', (s) => { s.observaciones[1].etiqueta = s.observaciones[0].etiqueta }],
    ['versión', (s) => { s.version = 2 }],
  ]
  for (const [nombre, alterar] of rechazos) {
    const seccion = structuredClone(pieV2)
    alterar(seccion)
    assert.throws(() => normalizarSeccionPieV2Perfil(seccion), PieV2PerfilInvalidoError, nombre)
    assert.throws(() => validarYNormalizarPerfil({ ...perfilBase, pieV2: seccion }), InterpretacionFacturaError, nombre)
  }
  // IDs locales: rechazados por la lista de campos prohibidos del perfil.
  const conIdLocal = structuredClone(pieV2)
  conIdLocal.observaciones[0].decision.identidadTributaria = { clase: 'TASA', impuesto: null, jurisdiccion: null, tributoSesId: 55 }
  assert.throws(() => validarYNormalizarPerfil({ ...perfilBase, pieV2: conIdLocal }), (error) => error.codigo === 'CAMPO_PROHIBIDO')
})
