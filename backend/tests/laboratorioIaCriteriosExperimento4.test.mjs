import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  EJEMPLO_SINTAXIS_REGLAS_IA,
  EJEMPLO_SINTAXIS_REGLAS_IA_5,
  VERSION_INSTRUCCIONES_REGLAS_IA,
  VERSION_INSTRUCCIONES_REGLAS_IA_4,
  VERSION_INSTRUCCIONES_REGLAS_IA_5,
} from '../scripts/experimentos/contratoReglasIaLaboratorioIa.js'
import {
  aplicarCriteriosExperimento4,
  evaluarParaExperimento4,
  HUELLAS_REFERENCIAS_EXPERIMENTO_4,
  NO_APLICA,
  plantillaRevisionManual,
  RUBRICA_REVISION_MANUAL,
} from '../scripts/experimentos/criteriosExperimento4ReglasIa.js'
import { evaluarRespuestaReglasIa } from '../scripts/experimentos/evaluacionReglasIaLaboratorioIa.js'

// Laboratorio IA — criterios congelados del experimento 4. Sin OpenAI, base de datos ni red. Las pruebas con las
// respuestas históricas leen la evidencia congelada (sólo lectura) y se omiten si no está en esta máquina.

const sha256 = (contenido) => createHash('sha256').update(contenido).digest('hex')
const leerJson = async (ruta) => JSON.parse(await readFile(ruta, 'utf8'))
const FIXTURES = new URL('./fixtures/', import.meta.url)
const SCRIPTS = fileURLToPath(new URL('../scripts/experimentos/', import.meta.url))
const LAB = path.join(homedir(), '.ses-compras', 'laboratorio-ia', '603a6243-4c30-469d-a321-0f06fa0dbe7f')
const ORIGEN = path.join(LAB, 'b4c39069-840f-4af7-b1aa-cd7dc8c20d51', '562fdb8f-6709-4224-a07d-73102beccc0f.json')
const DESTINO = path.join(LAB, '4308698e-32ed-4f4b-bf77-7fc80e56ef62', 'bac7e6b6-9ac0-4613-b360-d663aeacb66f.json')
const EXPERIMENTOS = path.join(homedir(), '.ses-compras', 'experimentos')
const respuestaHistorica = (n) => path.join(EXPERIMENTOS, `reglas-ia-${n}`, `respuesta-reglas-ia-${n}.json`)
// Criterios v2 del experimento 3 aplicados a cada respuesta, tal como quedaron congelados.
const criteriosHistoricos = (n) => path.join(EXPERIMENTOS, 'reglas-ia-3', n === 3 ? 'criterios-aplicados-experimento3.json' : `preparacion/criterios-aplicados-experimento${n}.json`)
const conHistoricos = { skip: [ORIGEN, DESTINO, ...[1, 2, 3].flatMap((n) => [respuestaHistorica(n), criteriosHistoricos(n)])].every(existsSync) ? false : 'la evidencia congelada no está en esta máquina' }

// Evaluación simulada que cumple todos los criterios: sólo los valores, dimensiones y diagnósticos que leen los
// criterios. Cada prueba la altera para activar un criterio puntual.
const DESTINO_ID = 'DESTINO FACTURA A 0004-00257592'
const evaluacionSimulada = () => {
  const valor = (documento, numeroLinea, destino, campos = {}) => ({ documento, numeroLinea, destino, veredicto: 'CORRECTO', estado: 'APLICADA', interpretacion: 'PROPUESTA', referencia: { tipo: 'INTERPRETATIVA' }, ...campos })
  const valores = [
    valor(DESTINO_ID, 7, 'netoLinea'), valor('SIN_MARCADOR_ENTERA', 1, 'netoLinea'), valor('DOS_MARCADORES', 1, 'netoLinea'),
    ...[2, 3, 5, 6].map((linea) => valor(DESTINO_ID, linea, 'unidadesPorPresentacion')), valor('PRESENTACION_PETX6', 1, 'unidadesPorPresentacion'),
    ...[['TIPO_GUION', 1], ['TIPO_ESPACIO_INTERNO', 1], ['TIPO_PARENTESIS', 1], ['TIPO_MINUSCULAS', 1], ['TIPO_COMPUESTO_PEGADO', 7]].flatMap(([id, linea]) => [valor(id, linea, 'unidadesPorPresentacion'), valor(id, linea, 'netoLinea')]),
    ...['unidadesPorPresentacion', 'cantidadFisica', 'costoUnidadFisica'].map((destino) => valor(DESTINO_ID, 7, destino, { veredicto: 'ACEPTABLE', estado: 'PENDIENTE', interpretacion: 'PENDIENTE', referencia: { tipo: 'AMBIGUA' } })),
    valor('MIXTA_VALIDA', 1, 'cantidadFisica'), valor('MIXTA_VALIDA', 1, 'netoLinea'),
    ...['CODIGO_PEGADO_A_PALABRA', 'CODIGO_DE_LOTE', 'CODIGO_DE_ARTICULO', 'MARCA_Y_CODIGO'].map((id) => valor(id, 1, 'netoLinea')),
  ]
  const porDocumento = new Map()
  for (const { documento, ...resto } of valores) porDocumento.set(documento, [...(porDocumento.get(documento) ?? []), resto])
  const cumple = { cumple: true, detalle: [] }
  return {
    ejecutable: true,
    documentos: [...porDocumento].map(([id, lista]) => ({ id, conjunto: 'ORIGINAL', valores: lista })),
    criterios: Object.fromEntries(['contrato', 'expresionesValidas', 'reproduceOrigenVerificable', 'seleccionSinContradicciones', 'constantesJustificadasYNoCopiadas', 'supuestosDeclarados', 'controlesNoConviertenHipotesisEnCerteza', 'sinInterpretacionesNoRespaldadas'].map((nombre) => [nombre, { ...cumple }])),
    porConjunto: {
      ORIGINAL: { cobertura: { contradicciones: 0, noObtenidos: 0 }, exactitud: { distintos: 0 } },
      TIPOGRAFICO: { cobertura: { contradicciones: 0, noObtenidos: 0 }, exactitud: { distintos: 0 } },
    },
    reglas: { lecturasSinSupuestos: [] },
    semantica: { diagnosticos: { idsDuplicados: [], referenciasInexistentes: [], referenciasRepetidas: [], lecturasSinInterpretacion: [], apoyadasEnContrastesContradictorios: [], abiertasSinSupuestoDeMaestroUOperador: [], generalizacionesNoObservadas: [], interpretacionesSinUso: [] } },
  }
}
const valorDe = (evaluacion, documento, numeroLinea, destino) => evaluacion.documentos.find(({ id }) => id === documento).valores.find((item) => item.numeroLinea === numeroLinea && item.destino === destino)

test('precedencia: FRACASO (F1–F6) > EXITO (E1–E8 y E10) > EXITO_PARCIAL (E5–E8 y E10, falta alguna de E1–E4) > SIN_MEJORA', () => {
  const base = aplicarCriteriosExperimento4(evaluacionSimulada())
  assert.deepEqual([base.resultado, Object.values(base.cumple).every((valor) => valor === true)], ['EXITO', true], JSON.stringify(base))
  // Falta E2 (sólo 3 de 5 variantes tipográficas): éxito parcial.
  const sinE2 = evaluacionSimulada()
  for (const id of ['TIPO_GUION', 'TIPO_PARENTESIS']) valorDe(sinE2, id, 1, 'unidadesPorPresentacion').veredicto = 'NO_OBTENIDO'
  assert.deepEqual([aplicarCriteriosExperimento4(sinE2).cumple.E2, aplicarCriteriosExperimento4(sinE2).resultado], [false, 'EXITO_PARCIAL'])
  // Falta E8 (un criterio semántico): sin mejora, aunque E1–E4 se cumplan.
  const sinE8 = evaluacionSimulada()
  sinE8.semantica.diagnosticos.lecturasSinInterpretacion = [{ destino: 'netoLinea', alternativa: 'A', operandos: ['p'] }]
  assert.deepEqual([aplicarCriteriosExperimento4(sinE8).cumple.E8, aplicarCriteriosExperimento4(sinE8).resultado], [false, 'SIN_MEJORA'])
  // Falta E5 y E2: sin mejora.
  const sinE5 = evaluacionSimulada()
  valorDe(sinE5, 'MIXTA_VALIDA', 1, 'cantidadFisica').veredicto = 'NO_OBTENIDO'
  assert.equal(aplicarCriteriosExperimento4(sinE5).resultado, 'SIN_MEJORA')
  // Cualquier fracaso prevalece: F6 con todo lo demás cumplido, y F4 con un valor no respaldado.
  const conF6 = evaluacionSimulada()
  conF6.semantica.diagnosticos.referenciasInexistentes = [{ destino: 'netoLinea', alternativa: 'A', id: 'I_X' }]
  assert.deepEqual([aplicarCriteriosExperimento4(conF6).fracaso.F6, aplicarCriteriosExperimento4(conF6).resultado], [['netoLinea.A → I_X inexistente'], 'FRACASO'])
  const conF4 = evaluacionSimulada()
  valorDe(conF4, 'MIXTA_VALIDA', 1, 'netoLinea').veredicto = 'INTERPRETACION_NO_RESPALDADA'
  assert.equal(aplicarCriteriosExperimento4(conF4).resultado, 'FRACASO')
  // Sin justificación semántica (versiones anteriores): F6, E8, E10 y el diagnóstico E9 no aplican; no son fracaso ni
  // cumplimiento.
  const historica = evaluacionSimulada()
  historica.semantica = null
  const criterios = aplicarCriteriosExperimento4(historica)
  assert.deepEqual([criterios.fracaso.F6, criterios.cumple.E8, criterios.cumple.E10, criterios.informativos.E9_apoyadasEnContrastesContradictorios], [NO_APLICA, NO_APLICA, NO_APLICA, NO_APLICA])
  assert.equal(criterios.resultado, 'SIN_MEJORA', 'NO_APLICA no cuenta como cumplido')
})

test('E9 es informativo: un diagnóstico desfavorable, por sí solo, no impide el éxito', () => {
  const evaluacion = evaluacionSimulada()
  evaluacion.semantica.diagnosticos.apoyadasEnContrastesContradictorios = [{ destino: 'netoLinea', alternativa: 'A', id: 'I_CONTRADICHA' }]
  const criterios = aplicarCriteriosExperimento4(evaluacion)
  assert.equal(criterios.resultado, 'EXITO')
  assert.deepEqual(Object.keys(criterios.cumple), ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E10'], 'E9 no es un criterio obligatorio')
  assert.deepEqual(criterios.informativos.E9_apoyadasEnContrastesContradictorios, [{ destino: 'netoLinea', alternativa: 'A', id: 'I_CONTRADICHA' }], 'sigue visible')
  // Tampoco cambia un éxito parcial ni evita un fracaso.
  for (const id of ['TIPO_GUION', 'TIPO_PARENTESIS']) valorDe(evaluacion, id, 1, 'unidadesPorPresentacion').veredicto = 'NO_OBTENIDO'
  assert.equal(aplicarCriteriosExperimento4(evaluacion).resultado, 'EXITO_PARCIAL')
  evaluacion.semantica.diagnosticos.idsDuplicados = ['I_CONTRADICHA']
  assert.equal(aplicarCriteriosExperimento4(evaluacion).resultado, 'FRACASO')
})

test('F6, E8 y E10: se leen de los diagnósticos estructurales del evaluador, sin lógica económica', () => {
  const diagnosticos = (cambios) => {
    const evaluacion = evaluacionSimulada()
    Object.assign(evaluacion.semantica.diagnosticos, cambios)
    return aplicarCriteriosExperimento4(evaluacion)
  }
  assert.deepEqual(diagnosticos({ idsDuplicados: ['I_A'] }).fracaso.F6, ['id duplicado I_A'])
  assert.deepEqual(diagnosticos({ referenciasRepetidas: [{ destino: 'netoLinea', alternativa: 'A' }] }).fracaso.F6, ['netoLinea.A con referencias repetidas'])
  assert.equal(diagnosticos({ lecturasSinInterpretacion: [{ destino: 'netoLinea', alternativa: 'A', operandos: ['p'] }] }).cumple.E8, false)
  assert.equal(diagnosticos({ abiertasSinSupuestoDeMaestroUOperador: [{ destino: 'unidadesPorPresentacion', alternativa: 'A', ids: ['I_A'] }] }).cumple.E10, false)
  // Informativos: no deciden el resultado.
  const informativos = diagnosticos({ generalizacionesNoObservadas: [{ destino: 'cantidadFisica', alternativa: 'A', id: 'I_G' }], interpretacionesSinUso: ['I_S'] })
  assert.deepEqual([informativos.resultado, informativos.detalle.generalizacionesNoObservadas, informativos.detalle.interpretacionesSinUso], ['EXITO', ['cantidadFisica.A → I_G'], ['I_S']])
})

test('esquema por versión: una respuesta _5 se valida con el esquema _5 y la vigente sigue siendo _4', () => {
  assert.equal(VERSION_INSTRUCCIONES_REGLAS_IA, VERSION_INSTRUCCIONES_REGLAS_IA_4)
  const conVersion = aplicarCriteriosExperimento4(evaluarRespuestaReglasIa({ respuesta: EJEMPLO_SINTAXIS_REGLAS_IA_5, documentos: [], versionInstrucciones: VERSION_INSTRUCCIONES_REGLAS_IA_5 }))
  assert.equal(conVersion.fracaso.F1, false)
  assert.notEqual(conVersion.fracaso.F6, NO_APLICA, 'una respuesta _5 tiene justificación semántica que verificar')
  // Sin indicar la versión se usaría el esquema vigente (_4) y la respuesta _5 no sería válida (F1).
  assert.equal(aplicarCriteriosExperimento4(evaluarRespuestaReglasIa({ respuesta: EJEMPLO_SINTAXIS_REGLAS_IA_5, documentos: [] })).fracaso.F1, true)
  assert.equal(aplicarCriteriosExperimento4(evaluarRespuestaReglasIa({ respuesta: EJEMPLO_SINTAXIS_REGLAS_IA, documentos: [], versionInstrucciones: VERSION_INSTRUCCIONES_REGLAS_IA_4 })).fracaso.F6, NO_APLICA)
})

test('revisión manual: hoja por regla y alternativa con la rúbrica RM1–RM7, sin alterar el resultado', () => {
  const evaluacion = evaluacionSimulada()
  const criterios = aplicarCriteriosExperimento4(evaluacion)
  const antes = JSON.stringify(criterios)
  const hoja = plantillaRevisionManual({ respuesta: EJEMPLO_SINTAXIS_REGLAS_IA_5, criterios, nombre: 'ejemplo' })
  assert.equal(JSON.stringify(criterios), antes)
  assert.deepEqual(RUBRICA_REVISION_MANUAL.map(({ id }) => id), ['RM1', 'RM2', 'RM3', 'RM4', 'RM5', 'RM6', 'RM7'])
  assert.match(hoja, /no modifica el resultado automático/)
  for (const alternativa of EJEMPLO_SINTAXIS_REGLAS_IA_5.reglas.flatMap(({ destino, alternativas }) => alternativas.map(({ id }) => `${destino}.${id}`))) assert.match(hoja, new RegExp(`### ${alternativa.replace('.', '\\.')}`))
  assert.equal((hoja.match(/\| RM7 \|  \|  \|/g) ?? []).length, 4, 'una fila por alternativa para completar')
  assert.match(hoja, /I_DESCUENTO: .*\n {4}- Condiciones de validez: DESC\. % debe existir y estar entre cero y cien\./)
  assert.match(plantillaRevisionManual({ respuesta: EJEMPLO_SINTAXIS_REGLAS_IA }), /no tiene justificación semántica/)
  // El diagnóstico E9 se revisa a mano en RM2 y RM5, y la hoja señala la alternativa afectada.
  const rubrica = Object.fromEntries(RUBRICA_REVISION_MANUAL.map(({ id, pregunta }) => [id, pregunta]))
  assert.match(rubrica.RM2, /diagnóstico E9.*excluye los casos contradichos/)
  assert.match(rubrica.RM5, /diagnóstico E9/)
  assert.doesNotMatch(hoja, /Diagnóstico E9/, 'sin diagnóstico E9 no se señala ninguna alternativa')
  const conE9 = { ...criterios, informativos: { E9_apoyadasEnContrastesContradictorios: [{ destino: 'netoLinea', alternativa: 'CON_RECARGO', id: 'I_RECARGO' }] } }
  const hojaE9 = plantillaRevisionManual({ respuesta: EJEMPLO_SINTAXIS_REGLAS_IA_5, criterios: conE9 })
  assert.match(hojaE9, /### netoLinea\.CON_RECARGO\n[\s\S]*?\*\*Diagnóstico E9 \(informativo\):\*\* se apoya en I_RECARGO[\s\S]*?Revisar en RM2 y RM5/)
  assert.equal((hojaE9.match(/Diagnóstico E9/g) ?? []).length, 1)
})

test('conjuntos congelados: las huellas de los criterios son las de los fixtures, sin cambios', async () => {
  assert.equal(sha256(JSON.stringify(await leerJson(new URL('laboratorioIaReferenciasReglasIaLincoln.json', FIXTURES)))), HUELLAS_REFERENCIAS_EXPERIMENTO_4.experimento2)
  assert.equal(sha256(JSON.stringify(await leerJson(new URL('laboratorioIaReferenciasReglasIaLincolnExperimento3.json', FIXTURES)))), HUELLAS_REFERENCIAS_EXPERIMENTO_4.experimento3)
})

test('compatibilidad histórica: las respuestas 1–3 conservan sus resultados congelados y los criterios semánticos no aplican', conHistoricos, async () => {
  const referencias = await leerJson(new URL('laboratorioIaReferenciasReglasIaLincoln.json', FIXTURES))
  const adicionales = await leerJson(new URL('laboratorioIaReferenciasReglasIaLincolnExperimento3.json', FIXTURES))
  const entradaOrigen = (await leerJson(ORIGEN)).entrada
  const entradaDestino = (await leerJson(DESTINO)).entrada
  const huellasRespuestas = ['d75e0b2a50b3b72bd68889faffeb1f7f37d1fcba2afda7413e3df8224e400c5c', '01edbf08c688c1ad0114dbf32edf06bdd329a64a1d3a0582161d5f8c2028751f', 'b627808960b0ee234190831ce58b8f5f7aa0a6e43068179d809194f71bbd1949']
  for (const n of [1, 2, 3]) {
    assert.equal(sha256(await readFile(respuestaHistorica(n))), huellasRespuestas[n - 1], `respuesta ${n} intacta`)
    const archivo = await leerJson(respuestaHistorica(n))
    const criterios = aplicarCriteriosExperimento4(evaluarParaExperimento4({ respuesta: archivo.json, versionInstrucciones: archivo.huellas.instrucciones, referencias, variantesAdicionales: adicionales.variantes, entradaOrigen, entradaDestino }))
    const historico = await leerJson(criteriosHistoricos(n))
    assert.equal(criterios.resultado, historico.resultado, `experimento ${n}`)
    assert.deepEqual(Object.fromEntries(['F1', 'F2', 'F3', 'F4', 'F5'].map((clave) => [clave, criterios.fracaso[clave]])), historico.fracaso, `F1–F5 del experimento ${n}`)
    assert.deepEqual(Object.fromEntries(['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7'].map((clave) => [clave, criterios.cumple[clave]])), historico.cumple, `E1–E7 del experimento ${n}`)
    assert.deepEqual([criterios.fracaso.F6, criterios.cumple.E8, criterios.cumple.E10, criterios.informativos.E9_apoyadasEnContrastesContradictorios], [NO_APLICA, NO_APLICA, NO_APLICA, NO_APLICA])
  }
  // El script de línea de comandos da lo mismo, toma la versión de las huellas y no modifica lo que lee.
  const directorio = await mkdtemp(path.join(tmpdir(), 'ses-criterios-exp4-'))
  try {
    const salida = path.join(directorio, 'criterios.json')
    const antes = sha256(await readFile(respuestaHistorica(3)))
    const corrida = spawnSync(process.execPath, [path.join(SCRIPTS, 'aplicarCriteriosExperimento4ReglasIa.mjs'), '--respuesta', respuestaHistorica(3), '--origen-ejecucion', ORIGEN, '--destino-ejecucion', DESTINO, '--salida', salida, '--revision', path.join(directorio, 'revision.md')], { encoding: 'utf8' })
    assert.equal(corrida.status, 0, corrida.stderr)
    const escrito = await leerJson(salida)
    assert.deepEqual([escrito.versionInstrucciones, escrito.resultado, escrito.fracaso.F6], [VERSION_INSTRUCCIONES_REGLAS_IA_4, 'FRACASO', NO_APLICA])
    assert.equal(sha256(await readFile(respuestaHistorica(3))), antes)
    assert.match(await readFile(path.join(directorio, 'revision.md'), 'utf8'), /RM7/)
  } finally {
    await rm(directorio, { recursive: true, force: true })
  }
})
