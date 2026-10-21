import assert from 'node:assert/strict'
import test from 'node:test'

import {
  MAX_INFERENCIAS,
  auditarConsultaContraFormula,
  auditarConsultaGenerica,
  construirPrimeraConsulta,
  construirSegundaConsulta,
  crearGuardaSoloLectura,
  ejecutarCiclo,
  huellasFormula,
} from './autocorreccionEconomiaBaidist.js'

// Pruebas aisladas del experimento (sin API, sin base): guarda de sólo lectura, límites del ciclo y
// ausencia de la fórmula de control en las consultas.

const estado = { evidencia: { documento: { renglones: [{ numeroLinea: 2 }] }, maestros: [], decisionesOperador: {} } }
const sinDiagnosticos = { incoherencias: [], pendientes: [], contradicciones: [], ambiguedades: [] }
const evaluacion = ({ valida = true, estadoVerificacion = 'CON_PENDIENTES', pendientes = 1, hipotesis = 'h1', formula = 'A', conciliada = false } = {}) => ({
  valida,
  estado: valida ? estadoVerificacion : null,
  hipotesis: valida ? hipotesis : null,
  formulaCanonica: valida ? formula : null,
  porRenglon: [],
  conciliacion: { estado: conciliada ? 'CONCILIADA' : 'NO_CONCILIADA' },
  diagnosticos: { ...sinDiagnosticos, pendientes: Array.from({ length: pendientes }, () => ({ codigo: 'CONCILIACION_NO_CIERRA' })) },
})
const consultasFalsas = (respuestas) => {
  const recibidas = []
  const consultar = async (consulta) => {
    recibidas.push(consulta)
    const siguiente = respuestas[recibidas.length - 1]
    if (siguiente instanceof Error) throw siguiente
    return { respuesta: siguiente, usage: null, requestId: `req-${recibidas.length}`, duracionMs: 1, modelo: 'falso' }
  }
  return { recibidas, consultar }
}
const evaluarPorRespuesta = ({ respuesta }) => respuesta

test('la guarda de sólo lectura deja leer y bloquea toda escritura', async () => {
  const cliente = { documento: { findMany: async () => ['ok'], update: async () => 'escrito' }, $transaction: async () => 'tx', $disconnect: async () => {} }
  const guarda = crearGuardaSoloLectura()
  const prisma = guarda.envolver(cliente, 'db')
  assert.deepEqual(await prisma.documento.findMany(), ['ok'])
  assert.throws(() => prisma.documento.update({}), /ESCRITURA_PROHIBIDA/)
  assert.throws(() => prisma.$transaction([]), /ESCRITURA_PROHIBIDA/)
  assert.deepEqual(guarda.intentosEscritura, ['db.documento.update', 'db.$transaction'])
})

test('una propuesta VERIFICADA detiene el ciclo tras una sola inferencia', async () => {
  const { recibidas, consultar } = consultasFalsas([evaluacion({ estadoVerificacion: 'VERIFICADA', pendientes: 0, conciliada: true })])
  const ciclo = await ejecutarCiclo({ estado, consultar, evaluar: evaluarPorRespuesta })
  assert.equal(recibidas.length, 1)
  assert.deepEqual([ciclo.consultasRealizadas, ciclo.detencion], [1, 'VERIFICADA_SIN_DIAGNOSTICOS'])
})

test('un diagnóstico corregible habilita el segundo intento y nunca hay más de dos', async () => {
  const { recibidas, consultar } = consultasFalsas([
    evaluacion({ hipotesis: 'h1', formula: 'A' }),
    evaluacion({ hipotesis: 'h2', formula: 'B', pendientes: 0, estadoVerificacion: 'VERIFICADA', conciliada: true }),
    evaluacion(),
  ])
  const ciclo = await ejecutarCiclo({ estado, consultar, evaluar: evaluarPorRespuesta })
  assert.equal(MAX_INFERENCIAS, 2)
  assert.equal(recibidas.length, 2)
  assert.deepEqual([ciclo.consultasRealizadas, ciclo.detencion, ciclo.comparacion.resultado], [2, 'LIMITE_DE_INFERENCIAS', 'MEJORA'])
})

test('error de transporte en el primer intento detiene sin reintentar', async () => {
  const { recibidas, consultar } = consultasFalsas([new Error('ECONNRESET')])
  const ciclo = await ejecutarCiclo({ estado, consultar, evaluar: evaluarPorRespuesta })
  assert.equal(recibidas.length, 1)
  assert.equal(ciclo.detencion, 'ERROR_TRANSPORTE')
  assert.match(ciclo.intentos[0].errorTransporte.mensaje, /ECONNRESET/)
})

test('respuesta inválida en el primer intento detiene sin segundo intento', async () => {
  const { recibidas, consultar } = consultasFalsas([evaluacion({ valida: false })])
  const ciclo = await ejecutarCiclo({ estado, consultar, evaluar: evaluarPorRespuesta })
  assert.deepEqual([recibidas.length, ciclo.detencion], [1, 'RESPUESTA_INVALIDA'])
})

test('hipótesis canónicamente repetida y falta de mejora se informan como detención', async () => {
  const repetida = consultasFalsas([evaluacion({ hipotesis: 'h1' }), evaluacion({ hipotesis: 'h1' })])
  assert.equal((await ejecutarCiclo({ estado, consultar: repetida.consultar, evaluar: evaluarPorRespuesta })).detencion, 'HIPOTESIS_REPETIDA')
  const sinMejora = consultasFalsas([evaluacion({ hipotesis: 'h1', formula: 'A' }), evaluacion({ hipotesis: 'h2', formula: 'B' })])
  const ciclo = await ejecutarCiclo({ estado, consultar: sinMejora.consultar, evaluar: evaluarPorRespuesta })
  assert.deepEqual([ciclo.detencion, ciclo.comparacion.resultado, ciclo.comparacion.formulaCambio], ['SIN_MEJORA', 'SIN_CAMBIO', true])
})

test('la segunda consulta lleva la propuesta y los diagnósticos, pero ninguna huella de la fórmula de control', () => {
  const regla = {
    tipo: 'EXPRESION',
    tokens: [
      { tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_DOCUMENTAL' },
      { tipo: 'OPERADOR', valor: '-' },
      { tipo: 'COLUMNA', encabezado: 'IMP INT', magnitudValor: 'UNITARIO_DOCUMENTAL' },
    ],
  }
  const huellas = huellasFormula({ regla, columnasPorEncabezado: new Map([['PRECIO', 6], ['IMP INT', 9]]) })
  assert.ok(huellas.includes('PRECIO[UNITARIO_DOCUMENTAL] - IMP INT[UNITARIO_DOCUMENTAL]'))
  const anterior = { precioCosto: { tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', ordenColumna: 10, magnitud: 'TOTAL_LINEA' }] } }
  const primera = construirPrimeraConsulta({ evidencia: estado.evidencia })
  const segunda = construirSegundaConsulta({ evidencia: estado.evidencia, respuestaAnterior: anterior, evaluacionAnterior: evaluacion() })
  assert.ok(segunda.texto.includes(JSON.stringify(anterior)))
  assert.ok(segunda.texto.includes('CONCILIACION_NO_CIERRA'))
  for (const consulta of [primera, segunda]) {
    assert.deepEqual(auditarConsultaContraFormula(consulta, huellas), [])
    assert.deepEqual(auditarConsultaGenerica(consulta), [])
  }
  // La auditoría sí detecta una filtración.
  const contaminada = { ...primera, texto: `${primera.texto} PRECIO[UNITARIO_DOCUMENTAL] - IMP INT[UNITARIO_DOCUMENTAL]` }
  assert.equal(auditarConsultaContraFormula(contaminada, huellas).length, 1)
})
