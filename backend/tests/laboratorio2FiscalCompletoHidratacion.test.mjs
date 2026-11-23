import assert from 'node:assert/strict'
import test from 'node:test'

import { ESQUEMA_RESPUESTA_COMPACTA_2, HUELLA_ESQUEMA_COMPACTA_2, analizarPieFiscal, huellaEsquemaCompacta2 } from '../src/domain/laboratorioIa/contratoCompacta2.js'
import { verificarResultadoFiscal } from '../src/domain/laboratorioIa/contratoFiscalCompleto.js'
import { cargarFuenteDesdeEjecucionesGuardadas, esFamiliaPieFiscal } from '../src/services/laboratorio2HidratacionService.js'
import { INSTRUCCIONES_PROMPT_7_VOCABULARIO } from '../src/domain/laboratorioIa/promptsLaboratorio2Vocabulario.js'
import { INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalCompleto.js'

// Hidratación de una ejecución guardada FISCAL_EXPERIMENTAL_1 (sin IA, sin escrituras): se reconoce como la interpretación vigente, conserva la
// respuesta tal como se guardó y la verificación SES de la coherencia fiscal informa sin corregir. COMPACTA_2 y su prompt no cambian.
const EMPRESA = '603a6243-4c30-469d-a321-0f06fa0dbe7f'
const DOC = '7f285a0f-8859-4563-8776-64bd92fdcd6a'
const PDF = 'a'.repeat(64)
const importe = (v, origen = 'OBSERVADO') => ({ importe: v, origen })

const fiscalLinea = (iva) => ({ iva: { alicuota: '21', base: '100.00', importe: iva, origen: 'OBSERVADO' }, iclItc: importe(null, 'INCIERTO'), idc: importe(null, 'INCIERTO'), otroImpuestoInterno: importe(null, 'INCIERTO'), evidencia: '' })
const respuestaFiscal = (total = '121.00') => ({
  version: 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1',
  renglones: [{ numeroLinea: 1, articuloSesId: 1, netoLinea: '100.00', impuestoInterno: null, fiscalLinea: fiscalLinea('21.00') }],
  pieFiscal: { totalImpreso: total, origenTotal: 'OBSERVADO', conceptos: [], incertidumbres: [] },
  resultadoFiscal: {
    netos: { gravado: '100.00', noGravado: null, exento: null, sumaNetosRenglones: '100.00', origen: 'OBSERVADO' },
    ivaPorAlicuota: [{ alicuota: '21', base: '100.00', importe: '21.00', origen: 'OBSERVADO', evidencia: '' }],
    impuestosInternos: { iclItc: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' }, idc: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' }, otros: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' } },
    percepciones: [], total: { importe: total, origen: 'OBSERVADO' }, representacionesRepetidas: [],
    conciliacion: { totalComponentes: '121.00', diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
  },
  observaciones: [],
})
const registro = (id, { prompt = 'LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1', esquema = 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1', json = respuestaFiscal() } = {}) => ({
  ejecucionId: id, estado: 'COMPLETADA', creadaEn: `2026-11-19T0${id}:00:00.000Z`, documento: { id: DOC, proveedorImpreso: { razonSocial: 'Proveedor SA' } },
  versiones: { instrucciones: prompt, esquema, pdfSha256: PDF }, estructura: { valida: true, cobertura: { completa: true } },
  metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low' }, entrada: { confirmadoPorOperador: { documentoId: DOC, renglones: [] } },
  respuestaOriginal: { json: { ...json, version: esquema } },
})
const cargar = (registros) => cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones: { listar: async () => registros }, empresaId: EMPRESA, documentoId: DOC, pdfSha256: PDF })

test('una ejecución FISCAL_EXPERIMENTAL_1 guardada se hidrata como interpretación vigente, sin tocar la respuesta', async () => {
  const guardada = registro('2')
  const fuente = await cargar([guardada])
  assert.equal(fuente.contrato.familia, 'FISCAL_EXPERIMENTAL_1')
  assert.equal(fuente.respuesta, guardada.respuestaOriginal.json)
  assert.deepEqual(fuente.verificacionSes.fiscalCompleto.hallazgos, [])
  // Verificadores separados: Fiscal completo no ejecuta analizarPieFiscal (el de COMPACTA_2); conserva el pie de la IA sólo como evidencia en la respuesta.
  assert.equal(fuente.verificacionSes.pieFiscal, undefined)
  assert.ok(fuente.verificacionSes.estructura != null)
  assert.ok(fuente.respuesta.pieFiscal != null)
})

test('COMPACTA_2 conserva su verificación del pie por apariciones y no recibe la del resultado fiscal', async () => {
  const json = { renglones: [], pieFiscal: { totalImpreso: null, origenTotal: 'INCIERTO', conceptos: [], incertidumbres: [] }, observaciones: [] }
  const guardada = registro('1', { prompt: 'LABORATORIO_2_PROMPT_7_VOCABULARIO', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', json })
  const fuente = await cargar([guardada])
  assert.equal(fuente.contrato.familia, 'COMPACTA_2')
  assert.deepEqual(fuente.verificacionSes.pieFiscal, analizarPieFiscal({ json: guardada.respuestaOriginal.json }))
  assert.equal(fuente.verificacionSes.fiscalCompleto, undefined)
})

test('Fiscal completo conserva sus controles propios y una diferencia documental real sin hallazgos heredados', async () => {
  const json = respuestaFiscal('121.00')
  json.resultadoFiscal.conciliacion.diferenciasDocumentales = ['El pie imprime 10.07 y los renglones suman 10.00']
  const fuente = await cargar([registro('2', { json })])
  assert.equal(fuente.verificacionSes.pieFiscal, undefined)
  assert.deepEqual(fuente.verificacionSes.fiscalCompleto.hallazgos, [])
  assert.equal(fuente.verificacionSes.fiscalCompleto.diferencia, '0.00')
  assert.deepEqual(fuente.respuesta.resultadoFiscal.conciliacion.diferenciasDocumentales, ['El pie imprime 10.07 y los renglones suman 10.00'])
  const incoherente = await cargar([registro('2', { json: respuestaFiscal('150.00') })])
  assert.equal(incoherente.verificacionSes.pieFiscal, undefined)
  assert.deepEqual(incoherente.verificacionSes.fiscalCompleto.hallazgos.map((h) => h.codigo), ['FISCAL_TOTAL_NO_CIERRA', 'FISCAL_DIFERENCIA_INFORMADA'])
})

test('la verificación fiscal informa un total que no cierra y no modifica la respuesta', async () => {
  const json = respuestaFiscal('150.00')
  const fuente = await cargar([registro('2', { json })])
  assert.deepEqual(fuente.verificacionSes.fiscalCompleto.hallazgos.map((h) => h.codigo), ['FISCAL_TOTAL_NO_CIERRA', 'FISCAL_DIFERENCIA_INFORMADA'])
  assert.equal(fuente.respuesta.resultadoFiscal.total.importe, '150.00')
  assert.equal(verificarResultadoFiscal({ json }).diferencia, '29.00')
})

test('FISCAL_EXPERIMENTAL_1 es una familia con pie fiscal y una más reciente prevalece sobre una COMPACTA_2 anterior', async () => {
  assert.equal(esFamiliaPieFiscal('FISCAL_EXPERIMENTAL_1'), true)
  assert.equal(esFamiliaPieFiscal('COMPACTA_2'), true)
  assert.equal(esFamiliaPieFiscal('COMPACTA_1'), false)
  const antigua = registro('1', { prompt: 'LABORATORIO_2_PROMPT_7_VOCABULARIO', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', json: { renglones: [], pieFiscal: { conceptos: [], incertidumbres: [] }, observaciones: [] } })
  const fuente = await cargar([registro('2'), antigua])
  assert.equal(fuente.ejecucionId, '2')
  assert.equal(fuente.contrato.familia, 'FISCAL_EXPERIMENTAL_1')
})

test('una combinación de prompt y esquema desconocida no se reconoce y COMPACTA_2 con PROMPT_7_VOCABULARIO sigue igual', async () => {
  await assert.rejects(() => cargar([registro('2', { esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2' })]), /No existe una ejecución guardada/)
  assert.equal(HUELLA_ESQUEMA_COMPACTA_2, huellaEsquemaCompacta2())
  assert.ok(ESQUEMA_RESPUESTA_COMPACTA_2.properties.pieFiscal != null && ESQUEMA_RESPUESTA_COMPACTA_2.properties.resultadoFiscal === undefined)
  assert.ok(INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1.startsWith(INSTRUCCIONES_PROMPT_7_VOCABULARIO))
})
