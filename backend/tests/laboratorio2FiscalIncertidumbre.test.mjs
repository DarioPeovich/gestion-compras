import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1, VERSION_RESPUESTA_FISCAL_CLASIFICADO_1, huellaEsquemaFiscalClasificado1,
} from '../src/domain/laboratorioIa/contratoFiscalClasificado.js'
import {
  ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, comoFiscalClasificado1, huellaEsquemaFiscalIncertidumbre1,
  motivoDecisionesCantidadInvalidas, revisarEstructuraFiscalIncertidumbre1, toleranciaCantidadPorCosto, verificarAlternativasCantidad,
} from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { validarConfirmacionReview } from '../src/domain/laboratorioIa/confirmacionRevisionLaboratorio2.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalObjetivos.js'
import {
  HUELLA_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1, INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1, VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1,
} from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalClasificado.js'
import {
  HUELLA_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1,
} from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalIncertidumbre.js'
import {
  FAMILIA_FISCAL_CLASIFICADO, FAMILIA_FISCAL_INCERTIDUMBRE, FAMILIA_FISCAL_OBJETIVOS, HUELLA_ESQUEMA_FISCAL_CLASIFICADO_1, HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1,
  HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1,
  huellasPromptYEsquema, resolverFamiliaLaboratorio2,
} from '../src/services/laboratorio2Service.js'
import { cargarFuenteDesdeEjecucionesGuardadas } from '../src/services/laboratorio2HidratacionService.js'

// PROMPT_8.2 (familia FISCAL_INCERTIDUMBRE_1): PROMPT_8.1 y su contrato quedan intactos; el contrato nuevo agrega alternativasCantidad por renglón
// (unidades físicas frente a packs). Sin red ni OpenAI.

const PROMPT_8_1_ESPERADO = '4722adc3fc0ab3bbde150bd4a67197bc1f98086c7f2da9e4a1048effea1fa339'
const ESQUEMA_8_1_ESPERADO = '9ef1ba417a2fd733108afae2d8469531c5d3e3bc0c0f59108db20b6285b8898e'

test('PROMPT_8.1 y su contrato conservan exactamente sus huellas (y PROMPT_8 también)', () => {
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1, PROMPT_8_1_ESPERADO)
  assert.equal(HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1, PROMPT_8_1_ESPERADO)
  assert.equal(huellaEsquemaFiscalClasificado1(), ESQUEMA_8_1_ESPERADO)
  assert.equal(HUELLA_ESQUEMA_FISCAL_CLASIFICADO_1, ESQUEMA_8_1_ESPERADO)
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1, '1985220f561683e846f8d4d4d925e04136b6a7621dcb9641698703d409ec6abf')
  assert.equal(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1).includes('alternativasCantidad'), false)
})

test('PROMPT_8.2 es una versión independiente con huellas propias y registradas en el servicio', () => {
  assert.equal(VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, 'LABORATORIO_2_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1')
  assert.notEqual(HUELLA_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, PROMPT_8_1_ESPERADO)
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1)
  assert.equal(huellaEsquemaFiscalIncertidumbre1(), HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1)
  assert.notEqual(HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1, ESQUEMA_8_1_ESPERADO)
  assert.deepEqual(huellasPromptYEsquema(VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1), {
    instruccionesSha256: HUELLA_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, esquemaSha256: HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1,
  })
  // PROMPT_8.1 sigue disponible y verificable.
  assert.deepEqual(huellasPromptYEsquema(VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1), { instruccionesSha256: PROMPT_8_1_ESPERADO, esquemaSha256: ESQUEMA_8_1_ESPERADO })
})

test('PROMPT_8.2 conserva el texto de PROMPT_8.1 y sólo agrega la versión del contrato y alternativasCantidad, limitada a unidades frente a packs', () => {
  const texto = INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1
  assert.ok(texto.includes(VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1))
  assert.ok(texto.includes('alternativasCantidad') && texto.includes('UNIDADES_FISICAS') && texto.includes('PACKS'))
  const sinAgregados = texto
    .replace(VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, VERSION_RESPUESTA_FISCAL_CLASIFICADO_1)
    .replace(/\n- alternativasCantidad:[^\n]*/, '')
  assert.equal(sinAgregados, INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1)
  // La incertidumbre no se amplía a precios, descuentos ni impuestos, ni hay reglas por proveedor.
  assert.match(texto, /no los precios, descuentos ni impuestos/)
  assert.equal(/nanni|giuseppe|lópez|lopez|lincoln|catálogo|tributosRolesID/i.test(texto.slice(INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1.length - 1)), false)
})

test('la familia FISCAL_INCERTIDUMBRE_1 ya no es la habitual (lo es FISCAL_AUTONOMA_1) pero sigue seleccionable de forma explícita, igual que los prompts anteriores', () => {
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_INCERTIDUMBRE_1'), FAMILIA_FISCAL_INCERTIDUMBRE)
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_CLASIFICADO_1'), FAMILIA_FISCAL_CLASIFICADO)
  assert.equal(resolverFamiliaLaboratorio2(null), 'FISCAL_AUTONOMA_1')
  assert.equal(resolverFamiliaLaboratorio2(''), 'FISCAL_AUTONOMA_1')
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_OBJETIVOS_1'), FAMILIA_FISCAL_OBJETIVOS)
  for (const familia of ['COMPACTA_2', 'FISCAL_EXPERIMENTAL_1']) assert.equal(resolverFamiliaLaboratorio2(familia), familia)
  assert.throws(() => resolverFamiliaLaboratorio2('FISCAL_INCERTIDUMBRE_2'), /no es válida/)
})

// ── Contrato ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const cero = { importe: '0', origen: 'INFERIDO' }
const fiscalLinea = { iva: { alicuota: '21', base: '3341.88', importe: '701.79', origen: 'OBSERVADO' }, iclItc: cero, idc: cero, otroImpuestoInterno: cero, evidencia: 'x' }
const UNIDADES = { interpretacion: 'UNIDADES_FISICAS', cantidadFisica: '18', costoUnitarioFisico: '185.66', explicacion: 'La cantidad impresa son unidades.' }
const PACKS = { interpretacion: 'PACKS', cantidadFisica: '108', costoUnitarioFisico: '30.94', explicacion: 'La cantidad impresa son packs de 6.' }
const articulo = (n = 1, extra = {}) => ({
  numeroLinea: n, tipoRenglon: 'ARTICULO', articuloSesId: n, cantidadFisica: '18', costoUnitarioFisico: '185.66', netoLinea: '3341.88', impuestoInterno: '0',
  importesDocumentales: [], explicacion: 'x', incertidumbres: [], fiscalLinea, alternativasCantidad: null, ...extra,
})
const incierto = (n = 1, alternativas = [UNIDADES, PACKS], extra = {}) => articulo(n, { alternativasCantidad: alternativas, ...extra })
const respuesta = (renglones = [incierto(1)]) => ({
  version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1,
  renglones,
  pieFiscal: { totalImpreso: '4043.67', origenTotal: 'OBSERVADO', conceptos: [], incertidumbres: [] },
  observaciones: [],
  resultadoFiscal: {
    netos: { gravado: '3341.88', noGravado: null, exento: null, sumaNetosRenglones: '3341.88', origen: 'OBSERVADO' },
    ivaPorAlicuota: [{ alicuota: '21', base: '3341.88', importe: '701.79', origen: 'OBSERVADO', evidencia: 'pie' }],
    impuestosInternos: { iclItc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, idc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, otros: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' } },
    percepciones: [],
    total: { importe: '4043.67', origen: 'OBSERVADO' },
    representacionesRepetidas: [], conciliacion: { totalComponentes: '4043.67', diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
  },
})
const codigos = (json) => verificarAlternativasCantidad({ json }).hallazgos.map((h) => h.codigo)

test('el esquema nuevo agrega alternativasCantidad (null o lista) a cada renglón y no altera el de PROMPT_8.1', () => {
  const renglon = ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1.properties.renglones.items
  assert.deepEqual(renglon.properties.alternativasCantidad.type, ['array', 'null'])
  assert.ok(renglon.required.includes('alternativasCantidad'))
  assert.deepEqual(renglon.properties.alternativasCantidad.items.properties.interpretacion.enum, ['UNIDADES_FISICAS', 'PACKS'])
  assert.deepEqual(renglon.properties.alternativasCantidad.items.required, ['interpretacion', 'cantidadFisica', 'costoUnitarioFisico', 'explicacion'])
  assert.equal(renglon.properties.alternativasCantidad.items.additionalProperties, false)
  assert.deepEqual(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1.properties.version.enum, [VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1])
  // Sólo se agrega ese campo: ningún otro (precios, descuentos, impuestos) admite alternativas.
  const quitar = structuredClone(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1)
  delete quitar.properties.renglones.items.properties.alternativasCantidad
  quitar.properties.renglones.items.required = quitar.properties.renglones.items.required.filter((c) => c !== 'alternativasCantidad')
  quitar.properties.version = ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1.properties.version
  assert.deepEqual(quitar, ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1)
  assert.equal(huellaEsquemaFiscalClasificado1(), ESQUEMA_8_1_ESPERADO)
})

test('comoFiscalClasificado1 devuelve la forma de PROMPT_8.1 sin alterar la respuesta original', () => {
  const original = respuesta()
  const copia = structuredClone(original)
  const forma = comoFiscalClasificado1(original)
  assert.deepEqual(original, copia)
  assert.equal(forma.version, VERSION_RESPUESTA_FISCAL_CLASIFICADO_1)
  assert.equal(forma.renglones.some((r) => 'alternativasCantidad' in r), false)
})

test('la estructura rechaza una alternativa con interpretación inválida, sin alternativasCantidad o con campos de más', () => {
  const invalida = respuesta([incierto(1, [{ ...UNIDADES, interpretacion: 'DOCENAS' }, PACKS])])
  assert.equal(revisarEstructuraFiscalIncertidumbre1({ json: invalida, entrada: {} }).valida, false)
  const sin = respuesta([articulo(1)]); delete sin.renglones[0].alternativasCantidad
  assert.equal(revisarEstructuraFiscalIncertidumbre1({ json: sin, entrada: {} }).valida, false)
  const demas = respuesta([incierto(1, [{ ...UNIDADES, neto: '1' }, PACKS])])
  assert.equal(revisarEstructuraFiscalIncertidumbre1({ json: demas, entrada: {} }).valida, false)
  assert.equal(revisarEstructuraFiscalIncertidumbre1({ json: null }).valida, false)
})

// ── Verificación de las alternativas ─────────────────────────────────────────────────────────────────────────────────────────
test('sin incertidumbre no hay nada que verificar: comportamiento habitual de PROMPT_8.1', () => {
  assert.deepEqual(verificarAlternativasCantidad({ json: respuesta([articulo(1)]) }), { consistente: true, hallazgos: [], renglonesConIncertidumbre: [] })
})

test('alternativas coherentes (unidades frente a packs con el mismo neto): consistentes y se informan los renglones inciertos', () => {
  assert.deepEqual(verificarAlternativasCantidad({ json: respuesta([incierto(1), articulo(2)]) }), { consistente: true, hallazgos: [], renglonesConIncertidumbre: [1] })
})

test('la verificación respeta el redondeo: no exige igualdad exacta entre cantidad × costo y el neto', () => {
  // 108 × 30,94 = 3341,52 frente a 3341,88: 0,36 de diferencia, dentro de un centavo más medio centavo por unidad (0,55).
  assert.equal(toleranciaCantidadPorCosto('108').toFixed(2), '0.55')
  assert.deepEqual(codigos(respuesta([incierto(1)])), [])
  // Un centavo de diferencia en una alternativa de pocas unidades también es redondeo legítimo.
  const centavo = incierto(1, [{ ...UNIDADES, cantidadFisica: '1', costoUnitarioFisico: '3341.87' }, { ...PACKS, cantidadFisica: '6', costoUnitarioFisico: '556.98' }], { cantidadFisica: '1' })
  assert.deepEqual(codigos(respuesta([centavo])), [])
})

test('una alternativa que no cierra con el neto (más allá del redondeo) se informa', () => {
  const lejos = incierto(1, [UNIDADES, { ...PACKS, costoUnitarioFisico: '40.00' }])
  assert.deepEqual(codigos(respuesta([lejos])), ['ALTERNATIVA_NO_CIERRA_CON_NETO'])
})

test('alternativas insuficientes, repetidas o sin diferencia de cantidad se informan', () => {
  assert.deepEqual(codigos(respuesta([incierto(1, [UNIDADES])])), ['ALTERNATIVAS_INSUFICIENTES'])
  assert.deepEqual(codigos(respuesta([incierto(1, [UNIDADES, { ...PACKS, interpretacion: 'UNIDADES_FISICAS' }])])), ['ALTERNATIVA_INTERPRETACION_REPETIDA'])
  assert.deepEqual(codigos(respuesta([incierto(1, [UNIDADES, { ...PACKS, cantidadFisica: '18', costoUnitarioFisico: '185.66' }])])), ['ALTERNATIVA_CANTIDAD_REPETIDA'])
})

test('la cantidad general provisional debe ser una de las alternativas, y sólo un artículo con neto puede declarar incertidumbre', () => {
  assert.deepEqual(codigos(respuesta([incierto(1, [UNIDADES, PACKS], { cantidadFisica: '36', costoUnitarioFisico: '92.83' })])), ['CANTIDAD_GENERAL_FUERA_DE_ALTERNATIVAS'])
  assert.deepEqual(codigos(respuesta([incierto(1, [UNIDADES, PACKS], { tipoRenglon: 'CONCEPTO_COMERCIAL', articuloSesId: null })])), ['ALTERNATIVAS_EN_RENGLON_NO_ARTICULO'])
  assert.deepEqual(codigos(respuesta([incierto(1, [UNIDADES, PACKS], { netoLinea: null })])), ['ALTERNATIVAS_SIN_NETO'])
})

// ── Decisiones del operador ───────────────────────────────────────────────────────────────────────────────────────────────
test('la confirmación admite cantidades elegidas, con forma exacta, y sin ellas conserva la forma anterior', () => {
  const sin = validarConfirmacionReview({ decisiones: { tributos: {} } })
  assert.equal('cantidades' in sin.confirmacion.decisiones, false)
  const con = validarConfirmacionReview({ decisiones: { tributos: {}, cantidades: { 1: { interpretacion: 'PACKS', cantidadFisica: '108', extra: 'x' } } } })
  assert.deepEqual(con.confirmacion.decisiones.cantidades, { 1: { interpretacion: 'PACKS', cantidadFisica: '108' } })
  for (const cantidades of [{ 1: { interpretacion: 'DOCENAS', cantidadFisica: '108' } }, { 1: { interpretacion: 'PACKS' } }, { x: { interpretacion: 'PACKS', cantidadFisica: '1' } }, { 0: { interpretacion: 'PACKS', cantidadFisica: '1' } }, []]) {
    assert.ok(validarConfirmacionReview({ decisiones: { tributos: {}, cantidades } }).error, JSON.stringify(cantidades))
  }
})

test('una cantidad incierta no se confirma sin elección que corresponda a una alternativa; y no se acepta elegir donde no hubo incertidumbre', () => {
  const json = respuesta([incierto(1), articulo(2)])
  assert.match(motivoDecisionesCantidadInvalidas({ json, cantidades: undefined }), /Falta elegir la cantidad física del renglón 1/)
  assert.match(motivoDecisionesCantidadInvalidas({ json, cantidades: {} }), /Falta elegir/)
  assert.equal(motivoDecisionesCantidadInvalidas({ json, cantidades: { 1: { interpretacion: 'PACKS', cantidadFisica: '108' } } }), null)
  assert.equal(motivoDecisionesCantidadInvalidas({ json, cantidades: { 1: { interpretacion: 'UNIDADES_FISICAS', cantidadFisica: '18' } } }), null)
  assert.match(motivoDecisionesCantidadInvalidas({ json, cantidades: { 1: { interpretacion: 'PACKS', cantidadFisica: '18' } } }), /no corresponde a ninguna/)
  assert.match(motivoDecisionesCantidadInvalidas({ json, cantidades: { 1: { interpretacion: 'PACKS', cantidadFisica: '108' }, 2: { interpretacion: 'PACKS', cantidadFisica: '1' } } }), /no declaró incertidumbre/)
  assert.equal(motivoDecisionesCantidadInvalidas({ json: respuesta([articulo(1)]), cantidades: undefined }), null)
})

// ── Hidratación guardada: la familia se identifica y se verifica ────────────────────────────────────────────────────────
const EMPRESA = '603a6243-4c30-469d-a321-0f06fa0dbe7f'
const DOC = '6c0d78b9-de31-402e-b8ba-934dfe5e73af'
const PDF = 'b'.repeat(64)
const registro = (json, { prompt = VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, esquema = VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } = {}) => ({
  ejecucionId: 'e1', estado: 'COMPLETADA', creadaEn: '2026-11-22T10:00:00.000Z', documento: { id: DOC, proveedorImpreso: { razonSocial: 'Proveedor SA' } },
  versiones: { instrucciones: prompt, esquema, pdfSha256: PDF }, estructura: { valida: true, cobertura: { completa: true } },
  metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low' }, entrada: { confirmadoPorOperador: { documentoId: DOC, renglones: [] } },
  respuestaOriginal: { json },
})
const cargar = (registros) => cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones: { listar: async () => registros }, empresaId: EMPRESA, documentoId: DOC, pdfSha256: PDF })

test('una ejecución PROMPT_8.2 guardada se identifica como FISCAL_INCERTIDUMBRE_1 y lleva la verificación de alternativas, sin tocar la respuesta', async () => {
  const json = respuesta()
  const fuente = await cargar([registro(json)])
  assert.equal(fuente.contrato.familia, 'FISCAL_INCERTIDUMBRE_1')
  assert.equal(fuente.contrato.prompt, VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1)
  assert.equal(fuente.respuesta, json)
  assert.deepEqual(fuente.verificacionSes.alternativas, { consistente: true, hallazgos: [], renglonesConIncertidumbre: [1] })
  assert.deepEqual(fuente.verificacionSes.clasificacion, { consistente: true, hallazgos: [] })
  assert.ok(fuente.verificacionSes.fiscalCompleto != null)
  const incoherente = await cargar([registro(respuesta([incierto(1, [UNIDADES])]))])
  assert.equal(incoherente.verificacionSes.alternativas.consistente, false)
})

test('una ejecución de PROMPT_8.1 sigue identificándose como FISCAL_CLASIFICADO_1, sin verificación de alternativas', async () => {
  const json = comoFiscalClasificado1(respuesta([articulo(1)]))
  const fuente = await cargar([registro(json, { prompt: VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1, esquema: VERSION_RESPUESTA_FISCAL_CLASIFICADO_1 })])
  assert.equal(fuente.contrato.familia, 'FISCAL_CLASIFICADO_1')
  assert.equal(fuente.verificacionSes.alternativas, undefined)
  assert.ok(fuente.verificacionSes.clasificacion != null)
})

test('una respuesta incompleta o fuera del esquema se conserva y se informa con su cobertura, sin declararla correcta ni fallar', () => {
  const entrada = { confirmadoPorOperador: { renglones: [{ numeroLinea: 1, articuloSesId: 1 }, { numeroLinea: 2, articuloSesId: 2 }] } }
  const incompleta = { version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, renglones: [{ numeroLinea: 2, articuloSesId: 2 }], observaciones: [] }
  const revision = revisarEstructuraFiscalIncertidumbre1({ json: incompleta, entrada })
  assert.equal(revision.valida, false)
  assert.ok(revision.errores.length > 0)
  assert.ok(revision.cobertura != null, 'informa la cobertura que puede calcular')
  assert.equal(revision.cobertura.completa, false)
  assert.doesNotThrow(() => revisarEstructuraFiscalIncertidumbre1({ json: { version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 }, entrada }))
})
