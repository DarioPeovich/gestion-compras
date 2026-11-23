import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1, huellaEsquemaFiscalExperimental1, verificarResultadoFiscal } from '../src/domain/laboratorioIa/contratoFiscalCompleto.js'
import {
  ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1, VERSION_RESPUESTA_FISCAL_CLASIFICADO_1, comoFiscalExperimental1, huellaEsquemaFiscalClasificado1,
  revisarEstructuraFiscalClasificado1, verificarClasificacionRenglones,
} from '../src/domain/laboratorioIa/contratoFiscalClasificado.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1, INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalObjetivos.js'
import {
  HUELLA_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1, INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1, VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1,
} from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalClasificado.js'
import {
  FAMILIA_FISCAL_CLASIFICADO, FAMILIA_FISCAL_OBJETIVOS, HUELLA_ESQUEMA_FISCAL_CLASIFICADO_1, HUELLA_ESQUEMA_FISCAL_EXPERIMENTAL_1,
  HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1,
  huellasPromptYEsquema, resolverFamiliaLaboratorio2,
} from '../src/services/laboratorio2Service.js'
import { cargarFuenteDesdeEjecucionesGuardadas } from '../src/services/laboratorio2HidratacionService.js'

// PROMPT_8.1 (familia FISCAL_CLASIFICADO_1): PROMPT_8 y su contrato quedan intactos; el contrato nuevo agrega tipoRenglon (por renglón) y
// numeroLineaOrigen (por percepción). Sin red ni OpenAI.

const PROMPT_8_ESPERADO = '1985220f561683e846f8d4d4d925e04136b6a7621dcb9641698703d409ec6abf'
const ESQUEMA_8_ESPERADO = 'd98db5d522431130bd3606f148987c44e2373c8ebf9f266e27a605388eeefe7d'

test('PROMPT_8 y su contrato conservan exactamente sus huellas', () => {
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1, PROMPT_8_ESPERADO)
  assert.equal(HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1, PROMPT_8_ESPERADO)
  assert.equal(huellaEsquemaFiscalExperimental1(), ESQUEMA_8_ESPERADO)
  assert.equal(HUELLA_ESQUEMA_FISCAL_EXPERIMENTAL_1, ESQUEMA_8_ESPERADO)
  assert.equal(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1).includes('tipoRenglon'), false)
  assert.equal(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1).includes('numeroLineaOrigen'), false)
})

test('PROMPT_8.1 es una versión independiente con huellas propias y registradas en el servicio', () => {
  assert.equal(VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1, 'LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1')
  assert.notEqual(HUELLA_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1, PROMPT_8_ESPERADO)
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1)
  assert.equal(huellaEsquemaFiscalClasificado1(), HUELLA_ESQUEMA_FISCAL_CLASIFICADO_1)
  assert.notEqual(HUELLA_ESQUEMA_FISCAL_CLASIFICADO_1, ESQUEMA_8_ESPERADO)
  // El servicio verifica prompt y esquema congelados antes de consultar (lanza si no coinciden).
  assert.deepEqual(huellasPromptYEsquema(VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1), {
    instruccionesSha256: HUELLA_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1, esquemaSha256: HUELLA_ESQUEMA_FISCAL_CLASIFICADO_1,
  })
})

test('PROMPT_8.1 conserva el texto de PROMPT_8 y sólo agrega la versión del contrato, tipoRenglon y numeroLineaOrigen', () => {
  const texto = INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1
  assert.ok(texto.includes(VERSION_RESPUESTA_FISCAL_CLASIFICADO_1))
  assert.ok(texto.includes('tipoRenglon') && texto.includes('numeroLineaOrigen'))
  for (const tipo of ['ARTICULO', 'CONCEPTO_COMERCIAL', 'PERCEPCION']) assert.ok(texto.includes(tipo))
  // Quitando lo agregado se recupera PROMPT_8 byte a byte.
  const sinAgregados = texto
    .replace(VERSION_RESPUESTA_FISCAL_CLASIFICADO_1, 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1')
    .replace(/\n- tipoRenglon:[^\n]*/, '')
    .replace(/\n\nCada percepción de resultadoFiscal\.percepciones lleva numeroLineaOrigen:[^\n]*(?=\n\nPie impreso)/, '')
  assert.equal(sinAgregados, INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1)
  // Sin reglas por proveedor ni catálogo tributario SES.
  assert.equal(/nanni|giuseppe|lópez|lincoln|catálogo|tributosRolesID/i.test(texto.slice(INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1.length - 1)), false)
})

test('la familia FISCAL_CLASIFICADO_1 sigue seleccionable de forma explícita; la habitual pasó a PROMPT_8.2', () => {
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_CLASIFICADO_1'), FAMILIA_FISCAL_CLASIFICADO)
  assert.equal(resolverFamiliaLaboratorio2(null), 'FISCAL_INCERTIDUMBRE_1')
  assert.equal(resolverFamiliaLaboratorio2(''), 'FISCAL_INCERTIDUMBRE_1')
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_OBJETIVOS_1'), FAMILIA_FISCAL_OBJETIVOS)
  assert.throws(() => resolverFamiliaLaboratorio2('FISCAL_CLASIFICADO_2'), /no es válida/)
})

// ── Contrato ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const cero = { importe: '0', origen: 'INFERIDO' }
const fiscalLinea = { iva: { alicuota: '21', base: '100.00', importe: '21.00', origen: 'OBSERVADO' }, iclItc: cero, idc: cero, otroImpuestoInterno: cero, evidencia: 'x' }
const articulo = (n = 1) => ({ numeroLinea: n, tipoRenglon: 'ARTICULO', articuloSesId: n, cantidadFisica: '2', costoUnitarioFisico: '50', netoLinea: '100.00', impuestoInterno: '0', importesDocumentales: [], explicacion: 'x', incertidumbres: [], fiscalLinea })
const comercial = (n, neto = '300.00') => ({ numeroLinea: n, tipoRenglon: 'CONCEPTO_COMERCIAL', articuloSesId: null, cantidadFisica: '1', costoUnitarioFisico: neto, netoLinea: neto, impuestoInterno: '0', importesDocumentales: [{ concepto: 'Servicio', columna: 'Neto', valor: neto }], explicacion: 'x', incertidumbres: [], fiscalLinea })
const percepcionRenglon = (n, valor = '3101.24') => ({
  numeroLinea: n, tipoRenglon: 'PERCEPCION', articuloSesId: null, cantidadFisica: null, costoUnitarioFisico: null, netoLinea: null, impuestoInterno: '0',
  importesDocumentales: [{ concepto: 'Percepción IVA', columna: 'Final', valor }], explicacion: 'x', incertidumbres: [],
  fiscalLinea: { iva: { alicuota: null, base: null, importe: null, origen: 'INCIERTO' }, iclItc: cero, idc: cero, otroImpuestoInterno: cero, evidencia: 'x' },
})
const percepcion = (numeroLineaOrigen, importe = '3101.24', etiqueta = 'Percepción IVA') => ({ clase: 'PERCEPCION_IVA', etiqueta, importe, origen: 'OBSERVADO', evidencia: 'x', numeroLineaOrigen })
const respuesta = ({ renglones = [articulo(1), percepcionRenglon(2)], percepciones = [percepcion(2)] } = {}) => ({
  version: VERSION_RESPUESTA_FISCAL_CLASIFICADO_1,
  renglones,
  pieFiscal: { totalImpreso: '3222.24', origenTotal: 'OBSERVADO', conceptos: [], incertidumbres: [] },
  observaciones: [],
  resultadoFiscal: {
    netos: { gravado: '100.00', noGravado: null, exento: null, sumaNetosRenglones: '100.00', origen: 'OBSERVADO' },
    ivaPorAlicuota: [{ alicuota: '21', base: '100.00', importe: '21.00', origen: 'OBSERVADO', evidencia: 'pie' }],
    impuestosInternos: { iclItc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, idc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, otros: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' } },
    percepciones,
    total: { importe: '3222.24', origen: 'OBSERVADO' },
    representacionesRepetidas: [], conciliacion: { totalComponentes: '3222.24', diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
  },
})
const codigos = (json) => verificarClasificacionRenglones({ json }).hallazgos.map((h) => h.codigo)

test('el esquema nuevo exige tipoRenglon (enum cerrado) y numeroLineaOrigen (entero o null) y no altera el esquema de PROMPT_8', () => {
  const renglon = ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1.properties.renglones.items
  assert.deepEqual(renglon.properties.tipoRenglon.enum, ['ARTICULO', 'CONCEPTO_COMERCIAL', 'PERCEPCION'])
  assert.ok(renglon.required.includes('tipoRenglon'))
  const percepcionEsquema = ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1.properties.resultadoFiscal.properties.percepciones.items
  assert.deepEqual(percepcionEsquema.properties.numeroLineaOrigen.type, ['integer', 'null'])
  assert.ok(percepcionEsquema.required.includes('numeroLineaOrigen'))
  assert.deepEqual(ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1.properties.version.enum, [VERSION_RESPUESTA_FISCAL_CLASIFICADO_1])
  assert.equal(huellaEsquemaFiscalExperimental1(), ESQUEMA_8_ESPERADO) // sigue intacto tras construir el nuevo
})

test('comoFiscalExperimental1 devuelve la forma de PROMPT_8 sin alterar la respuesta original', () => {
  const original = respuesta()
  const copia = structuredClone(original)
  const forma = comoFiscalExperimental1(original)
  assert.deepEqual(original, copia)
  assert.equal(forma.renglones.some((r) => 'tipoRenglon' in r), false)
  assert.equal(forma.resultadoFiscal.percepciones.some((p) => 'numeroLineaOrigen' in p), false)
  assert.equal(verificarResultadoFiscal({ json: forma }).hallazgos.length >= 0, true)
})

test('la estructura rechaza un tipoRenglon fuera del enum y un numeroLineaOrigen ausente', () => {
  const invalido = respuesta(); invalido.renglones[0].tipoRenglon = 'TRIBUTO'
  assert.equal(revisarEstructuraFiscalClasificado1({ json: invalido, entrada: {} }).valida, false)
  const sinOrigen = respuesta(); delete sinOrigen.resultadoFiscal.percepciones[0].numeroLineaOrigen
  assert.equal(revisarEstructuraFiscalClasificado1({ json: sinOrigen, entrada: {} }).valida, false)
  assert.equal(revisarEstructuraFiscalClasificado1({ json: null }).valida, false)
})

// ── Verificación de las referencias estructuradas ────────────────────────────────────────────────────────────────────────────────────
test('referencias coherentes: artículo, concepto comercial y percepción en el detalle', () => {
  assert.deepEqual(verificarClasificacionRenglones({ json: respuesta() }), { consistente: true, hallazgos: [] })
  assert.deepEqual(codigos(respuesta({ renglones: [articulo(1), comercial(2), percepcionRenglon(3)], percepciones: [percepcion(3)] })), [])
})

test('percepción sólo en el pie (numeroLineaOrigen null) sin renglón de percepción: coherente', () => {
  assert.deepEqual(codigos(respuesta({ renglones: [articulo(1)], percepciones: [percepcion(null)] })), [])
})

test('percepciones con importes idénticos: cada una se vincula por su numeroLineaOrigen, no por el importe', () => {
  const dos = respuesta({ renglones: [articulo(1), percepcionRenglon(2), percepcionRenglon(3)], percepciones: [percepcion(2, '3101.24', 'A'), percepcion(3, '3101.24', 'B')] })
  assert.deepEqual(codigos(dos), [])
  const repetida = respuesta({ renglones: [articulo(1), percepcionRenglon(2), percepcionRenglon(3)], percepciones: [percepcion(2, '3101.24', 'A'), percepcion(2, '3101.24', 'B')] })
  assert.deepEqual(codigos(repetida).sort(), ['ORIGEN_REPETIDO', 'PERCEPCION_SIN_ORIGEN_EN_RESULTADO'])
  const huerfana = respuesta({ renglones: [articulo(1), percepcionRenglon(2)], percepciones: [percepcion(null)] })
  assert.deepEqual(codigos(huerfana), ['PERCEPCION_SIN_ORIGEN_EN_RESULTADO'])
})

test('representación repetida en detalle y pie: una sola percepción con su renglón de origen', () => {
  const json = respuesta()
  json.resultadoFiscal.representacionesRepetidas = [{ concepto: 'Percepción IVA', importe: '3101.24', etiquetas: ['detalle', 'pie'] }]
  assert.deepEqual(codigos(json), [])
  assert.equal(json.resultadoFiscal.percepciones.length, 1)
})

test('referencias inválidas se informan: inexistente, hacia un no-percepción, importe distinto', () => {
  assert.deepEqual(codigos(respuesta({ percepciones: [percepcion(99)] })).sort(), ['ORIGEN_INEXISTENTE', 'PERCEPCION_SIN_ORIGEN_EN_RESULTADO'])
  assert.deepEqual(codigos(respuesta({ renglones: [articulo(1), comercial(2), percepcionRenglon(3)], percepciones: [percepcion(2), percepcion(3)] })), ['ORIGEN_NO_ES_PERCEPCION'])
  assert.deepEqual(codigos(respuesta({ percepciones: [percepcion(2, '999.00')] })), ['ORIGEN_IMPORTE_DISTINTO'])
})

test('clasificaciones contradictorias se informan: artículo sin artículo SES, tipo no artículo con artículo SES, percepción con valores de artículo', () => {
  const sinArticulo = respuesta({ renglones: [{ ...articulo(1), articuloSesId: null }, percepcionRenglon(2)] })
  assert.deepEqual(codigos(sinArticulo), ['ARTICULO_SIN_ARTICULO_SES'])
  const comercialConArticulo = respuesta({ renglones: [{ ...comercial(1), articuloSesId: 5 }, percepcionRenglon(2)] })
  assert.deepEqual(codigos(comercialConArticulo), ['TIPO_NO_ARTICULO_CON_ARTICULO_SES'])
  const conValores = respuesta({ renglones: [articulo(1), { ...percepcionRenglon(2), netoLinea: '3101.24' }] })
  assert.deepEqual(codigos(conValores), ['PERCEPCION_CON_VALORES_DE_ARTICULO'])
})

test('un concepto comercial (flete, servicio) no se confunde con una percepción aunque comparta importe con una percepción del pie', () => {
  const json = respuesta({ renglones: [articulo(1), comercial(2, '3101.24')], percepciones: [percepcion(null, '3101.24')] })
  assert.deepEqual(codigos(json), [])
})

// ── Hidratación guardada: la familia se identifica y se verifica ──────────────────────────────────────────────────────────────────────
const EMPRESA = '603a6243-4c30-469d-a321-0f06fa0dbe7f'
const DOC = '6c0d78b9-de31-402e-b8ba-934dfe5e73af'
const PDF = 'b'.repeat(64)
const registro = (json, { prompt = VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1, esquema = VERSION_RESPUESTA_FISCAL_CLASIFICADO_1 } = {}) => ({
  ejecucionId: 'e1', estado: 'COMPLETADA', creadaEn: '2026-11-22T10:00:00.000Z', documento: { id: DOC, proveedorImpreso: { razonSocial: 'Proveedor SA' } },
  versiones: { instrucciones: prompt, esquema, pdfSha256: PDF }, estructura: { valida: true, cobertura: { completa: true } },
  metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low' }, entrada: { confirmadoPorOperador: { documentoId: DOC, renglones: [] } },
  respuestaOriginal: { json },
})
const cargar = (registros) => cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones: { listar: async () => registros }, empresaId: EMPRESA, documentoId: DOC, pdfSha256: PDF })

test('una ejecución PROMPT_8.1 guardada se identifica como FISCAL_CLASIFICADO_1 y lleva la verificación de referencias, sin tocar la respuesta', async () => {
  const json = respuesta()
  const fuente = await cargar([registro(json)])
  assert.equal(fuente.contrato.familia, 'FISCAL_CLASIFICADO_1')
  assert.equal(fuente.contrato.prompt, VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1)
  assert.equal(fuente.respuesta, json)
  assert.deepEqual(fuente.verificacionSes.clasificacion, { consistente: true, hallazgos: [] })
  assert.ok(fuente.verificacionSes.fiscalCompleto != null)
  const incoherente = await cargar([registro(respuesta({ percepciones: [percepcion(99)] }))])
  assert.equal(incoherente.verificacionSes.clasificacion.consistente, false)
})

test('una ejecución de PROMPT_8 sigue identificándose como FISCAL_EXPERIMENTAL_1, sin verificación de clasificación', async () => {
  const json = comoFiscalExperimental1(respuesta())
  const fuente = await cargar([registro(json, { prompt: 'LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1', esquema: 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1' })])
  assert.equal(fuente.contrato.familia, 'FISCAL_EXPERIMENTAL_1')
  assert.equal(fuente.contrato.prompt, 'LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1')
  assert.equal(fuente.verificacionSes.clasificacion, undefined)
})

// ── Nanni (ejecución guardada con PROMPT_8, sólo lectura): se deriva una respuesta 8.1 equivalente para comprobar la estructura real ──────
const ARCHIVO = join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2', EMPRESA, DOC, 'e9587626-67c4-4732-8ac6-fb552dad0b19.json')
test('Nanni (derivada de la ejecución guardada): renglones 1–11 artículo, renglón 12 percepción con numeroLineaOrigen 12; la estructura y las referencias son válidas', (t) => {
  if (!existsSync(ARCHIVO)) { t.skip('sin la ejecución guardada de Nanni'); return }
  const guardada = JSON.parse(readFileSync(ARCHIVO, 'utf8'))
  const base = structuredClone(guardada.respuestaOriginal.json)
  const json = {
    ...base, version: VERSION_RESPUESTA_FISCAL_CLASIFICADO_1,
    renglones: base.renglones.map((r) => ({ ...r, tipoRenglon: r.numeroLinea === 12 ? 'PERCEPCION' : 'ARTICULO' })),
    resultadoFiscal: { ...base.resultadoFiscal, percepciones: base.resultadoFiscal.percepciones.map((p) => ({ ...p, numeroLineaOrigen: 12 })) },
  }
  assert.deepEqual(json.renglones.filter((r) => r.tipoRenglon === 'PERCEPCION').map((r) => r.numeroLinea), [12])
  assert.equal(json.resultadoFiscal.percepciones.length, 1)
  assert.equal(json.resultadoFiscal.percepciones[0].importe, '3101.24')
  assert.deepEqual(verificarClasificacionRenglones({ json }), { consistente: true, hallazgos: [] })
  const estructura = revisarEstructuraFiscalClasificado1({ json, entrada: guardada.entrada })
  assert.deepEqual(estructura.errores, [])
  assert.equal(estructura.valida, true)
  assert.equal(estructura.cobertura.completa, true)
})
