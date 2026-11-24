import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1,
} from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { construirEntradaOperativaLaboratorio2 } from '../src/domain/laboratorioIa/contextoComercialLaboratorio2.js'
import { fuentesDeModalidad } from '../src/domain/laboratorioIa/entradaModalidadLaboratorio2.js'
import {
  construirEntradaOrientativaLaboratorio2, modalidadUsadaOrientativa, ORIGEN_MODALIDAD_ORIENTATIVA_OPERADOR,
} from '../src/domain/laboratorioIa/entradaOrientativaLaboratorio2.js'
import { confirmacionDocumental } from '../src/domain/laboratorioIa/modoDocumentalLaboratorio2.js'
import { INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalObjetivos.js'
import { INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalIncertidumbre.js'
import { INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalModalidad.js'
import {
  HUELLA_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1, INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1, VERSION_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1,
} from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa.js'
import { FAMILIAS_PIE_FISCAL } from '../src/services/laboratorio2HidratacionService.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import {
  FAMILIA_FISCAL_ORIENTATIVA, FAMILIA_HABITUAL_LABORATORIO_2, crearLaboratorio2Service, huellasPromptYEsquema, resolverFamiliaLaboratorio2,
} from '../src/services/laboratorio2Service.js'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// PROMPT_8.5 EXPERIMENTAL (familia FISCAL_ORIENTATIVA_1): la modalidad UNIDADES / PACKS / MIXTO que elige el operador viaja como contexto comercial ORIENTATIVO por el canal
// histórico de PROMPT_8 (sugerenciasSES.modalidadHabitualProveedor), sin tocar PROMPT_8.2, PROMPT_8.4 ni sus contratos. Sin red ni OpenAI real.

const sha = (datos) => createHash('sha256').update(datos).digest('hex')
const PROMPT_8_2 = '723107a37670b03b37d0b1747425f0cf9d09263fd44f9cfa8a3eabda951b27d1'
const ESQUEMA_8_2 = 'e972371019f122e7c4b0a2a48c3dece4d6e934b1cc467aeb4aecc3ae6af01148'
const PROMPT_8_4 = '98ea6c0f32afc4956cd2ebcf56e2e7269f0baf59b6514532d1312497f77770a4'
const PROMPT_8_5 = 'c5f7387c9c16e0c4a9dfc02c72a6aacdc6a94c4eb2149ff251c4b15cc09572bf'

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const PACKS = { 2: '1.000000', 3: '6.000000', 4: '12.000000', 5: '1.000000', 6: '1.000000' }
const REQUERIDOS = [2, 3, 4, 5, 6]

// ── 1. Texto: derivado de 8.2 con una única precisión, sin tocar 8.2 ni 8.4 ──────────────────────────────────────────────────────────────────
test('PROMPT_8.5 deriva del texto exacto de 8.2 con una única precisión sobre la frase histórica de PROMPT_8; 8.2, 8.4 y 8 no cambian', () => {
  assert.equal(VERSION_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1, 'LABORATORIO_2_PROMPT_8_5_FISCAL_ORIENTATIVA_1')
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1, PROMPT_8_5)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1), PROMPT_8_5)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1), PROMPT_8_2)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1), PROMPT_8_4)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1), '1985220f561683e846f8d4d4d925e04136b6a7621dcb9641698703d409ec6abf')
  // Quitando lo agregado se recupera exactamente PROMPT_8.2.
  const agregado = INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1.match(/\. Entre ellos puede venir la modalidad[^\n]*?alternativasCantidad(?=\.)/)[0]
  assert.equal(INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1.replace(agregado, ''), INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1)
  // Mismo contrato (ni una coma distinta) y mismas huellas de esquema.
  assert.deepEqual(huellasPromptYEsquema(VERSION_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1), { instruccionesSha256: PROMPT_8_5, esquemaSha256: ESQUEMA_8_2 })
  assert.equal(sha(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1)), ESQUEMA_8_2)
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_ORIENTATIVA_1'), FAMILIA_FISCAL_ORIENTATIVA)
  assert.notEqual(FAMILIA_FISCAL_ORIENTATIVA, FAMILIA_HABITUAL_LABORATORIO_2)
  assert.equal(resolverFamiliaLaboratorio2(null), 'FISCAL_AUTONOMA_1')
  assert.ok(FAMILIAS_PIE_FISCAL.includes('FISCAL_ORIENTATIVA_1'))
})

test('el significado en PROMPT_8.5: orientación y no dato dado; sin procedimientos, fórmulas ni reglas por proveedor; la red de alternativas intacta', () => {
  const texto = INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1
  // Se conserva la frase histórica de PROMPT_8 (orientativos, no conclusiones ni órdenes; si la evidencia los contradice, apartate).
  assert.ok(texto.includes('son orientativos, no conclusiones ni órdenes; si la evidencia los contradice, apartate de ellos y explicalo)'))
  const agregado = texto.match(/\. Entre ellos puede venir la modalidad[^\n]*?alternativasCantidad(?=\.)/)[0]
  assert.match(agregado, /orientación comercial para razonar, no una verificación del documento/)
  assert.match(agregado, /la evidencia sigue decidiendo/)
  assert.match(agregado, /rige lo definido para alternativasCantidad/)
  // No se impone ninguna transformación: ninguna instrucción de multiplicar, convertir ni de modalidad como dato dado.
  assert.equal(/multiplic|convert|dato dado|unidadesPorPackConfirmadas/i.test(agregado), false)
  assert.equal(/nanni|giuseppe|lópez|lopez|lincoln|trafigura|baidist|rojo/i.test(agregado), false)
  // Ninguna cláusula de 8.4 (modoFacturacion como dato dado) se heredó.
  assert.equal(texto.includes('modoFacturacion y unidadesPorPackConfirmadas'), false)
  assert.ok(texto.includes('alternativasCantidad: null cuando podés determinar'))
  assert.ok(texto.includes('la presentación de compra confirmada por el operador: es un dato dado'), 'el Pack Compra sigue siendo el dato dado')
})

// ── 2. Entrada: contexto orientativo, coherente y sin segunda señal ─────────────────────────────────────────────────────────────────────────
const entradaBase = (general, modos) => ({
  version: 'LABORATORIO_IA_ENTRADA_2',
  confirmadoPorOperador: {
    origen: 'PANTALLA_LABORATORIO_2',
    documentoId: DOCUMENTO_ID,
    modoFacturacionGeneral: general,
    renglones: Object.entries(PACKS).map(([numeroLinea, pack]) => ({
      numeroLinea: Number(numeroLinea), articuloSesId: ARTICULOS[numeroLinea], packCompraConfirmadoRevision: pack,
      ...confirmacionDocumental(modos[numeroLinea], pack),
    })),
  },
  observadoEnDocumento: { comprobante: { numero: '1' }, pie: { apariciones: [] } },
})
const TODAS_UNIDAD = { 2: 'UNIDAD', 3: 'UNIDAD', 4: 'UNIDAD', 5: 'UNIDAD', 6: 'UNIDAD' }
const TODAS_PACK = { 2: 'PACK', 3: 'PACK', 4: 'PACK', 5: 'PACK', 6: 'PACK' }

test('UNIDADES, PACKS y MIXTO viajan como orientación por el canal histórico; modoFacturacion queda en null y el Pack Compra aparte', () => {
  for (const [general, modos] of [['UNIDADES', TODAS_UNIDAD], ['PACKS', TODAS_PACK], ['MIXTO', { ...TODAS_UNIDAD, 3: 'PACK', 4: 'PACK' }]]) {
    const entrada = construirEntradaOrientativaLaboratorio2({ entrada: entradaBase(general, modos), datos: null })
    // No es una modalidad confirmada: igual que la entrada habitual, confirmadoPorOperador no lleva modo ni modo general.
    assert.deepEqual(entrada.confirmadoPorOperador.renglones.map((r) => [r.modoFacturacion, r.unidadesPorPackConfirmadas]), REQUERIDOS.map(() => [null, null]), general)
    assert.equal(Object.hasOwn(entrada.confirmadoPorOperador, 'modoFacturacionGeneral'), false)
    assert.deepEqual(entrada.confirmadoPorOperador.renglones.map((r) => r.packCompraConfirmadoRevision), Object.values(PACKS), 'el Pack Compra sigue siendo un dato independiente')
    assert.equal(entrada.sugerenciasSES.origen, ORIGEN_MODALIDAD_ORIENTATIVA_OPERADOR)
    assert.equal(entrada.sugerenciasSES.confirmadaPorOperador, false)
    assert.equal(entrada.sugerenciasSES.modalidadHabitualProveedor.confirmadaPorOperador, true)
    assert.deepEqual(fuentesDeModalidad(entrada), ['SUGERENCIAS_SES', 'MODALIDAD_HABITUAL_PROVEEDOR'], 'el canal histórico y ninguna modalidad confirmada')
  }
  const valor = (general, modos) => construirEntradaOrientativaLaboratorio2({ entrada: entradaBase(general, modos), datos: null }).sugerenciasSES.modalidadHabitualProveedor.valor
  assert.equal(valor('UNIDADES', TODAS_UNIDAD), 'UNIDADES_FISICAS')
  assert.equal(valor('PACKS', TODAS_PACK), 'PRESENTACIONES')
  assert.equal(valor('MIXTO', { ...TODAS_UNIDAD, 3: 'PACK' }), 'MIXTO')
})

test('las sugerencias por renglón se derivan de la misma selección y no contradicen el contexto global (la habitual sugiere siempre PRESENTACION × Pack Compra)', () => {
  const unidades = construirEntradaOrientativaLaboratorio2({ entrada: entradaBase('UNIDADES', TODAS_UNIDAD), datos: null })
  // UNIDADES con packs de 6 y 12 en el Pack Compra: no se sugiere ninguna presentación (a diferencia de la entrada habitual).
  assert.deepEqual(unidades.sugerenciasSES.renglones.map((r) => [r.modalidadSugerida, r.unidadesFisicasPorPresentacionSugeridas]), REQUERIDOS.map(() => ['UNIDAD_FISICA', null]))
  const packs = construirEntradaOrientativaLaboratorio2({ entrada: entradaBase('PACKS', TODAS_PACK), datos: null })
  assert.deepEqual(packs.sugerenciasSES.renglones.map((r) => [r.modalidadSugerida, r.unidadesFisicasPorPresentacionSugeridas]), Object.values(PACKS).map((pack) => ['PRESENTACION', pack]))
  const mixto = construirEntradaOrientativaLaboratorio2({ entrada: entradaBase('MIXTO', { ...TODAS_UNIDAD, 3: 'PACK', 4: 'PACK' }), datos: null })
  assert.deepEqual(mixto.sugerenciasSES.renglones.map((r) => [r.numeroLinea, r.modalidadSugerida, r.unidadesFisicasPorPresentacionSugeridas]),
    [[2, 'UNIDAD_FISICA', null], [3, 'PRESENTACION', '6.000000'], [4, 'PRESENTACION', '12.000000'], [5, 'UNIDAD_FISICA', null], [6, 'UNIDAD_FISICA', null]])
  // Contraste: la entrada habitual sugiere PRESENTACION en todos los renglones aunque la factura exprese unidades.
  const habitual = construirEntradaOperativaLaboratorio2({ entrada: entradaBase('UNIDADES', TODAS_UNIDAD), datos: null })
  assert.ok(habitual.sugerenciasSES.renglones.every((r) => r.modalidadSugerida === 'PRESENTACION'))
  // Coherencia por construcción: el valor global y las sugerencias por renglón nunca se oponen.
  assert.ok(unidades.sugerenciasSES.renglones.every((r) => r.modalidadSugerida === 'UNIDAD_FISICA') && unidades.sugerenciasSES.modalidadHabitualProveedor.valor === 'UNIDADES_FISICAS')
  assert.ok(packs.sugerenciasSES.renglones.every((r) => r.modalidadSugerida === 'PRESENTACION') && packs.sugerenciasSES.modalidadHabitualProveedor.valor === 'PRESENTACIONES')
})

test('la entrada orientativa exige una selección coherente y no muta la original; la modalidad usada se lee de la propia entrada', () => {
  const sinGeneral = entradaBase('UNIDADES', TODAS_UNIDAD)
  delete sinGeneral.confirmadoPorOperador.modoFacturacionGeneral
  assert.throws(() => construirEntradaOrientativaLaboratorio2({ entrada: sinGeneral, datos: null }), /modalidad general/)
  const sinModo = entradaBase('UNIDADES', TODAS_UNIDAD)
  sinModo.confirmadoPorOperador.renglones[1].modoFacturacion = null
  assert.throws(() => construirEntradaOrientativaLaboratorio2({ entrada: sinModo, datos: null }), /no tiene una modalidad confirmada/)
  const contradictoria = entradaBase('PACKS', TODAS_PACK)
  contradictoria.confirmadoPorOperador.renglones[0].unidadesPorPackConfirmadas = null
  assert.throws(() => construirEntradaOrientativaLaboratorio2({ entrada: contradictoria, datos: null }), /contradictorias/)
  const original = entradaBase('MIXTO', { ...TODAS_UNIDAD, 3: 'PACK' })
  const copia = structuredClone(original)
  const salida = construirEntradaOrientativaLaboratorio2({ entrada: original, datos: null })
  assert.deepEqual(original, copia)
  assert.deepEqual(modalidadUsadaOrientativa(salida).map((r) => [r.numeroLinea, r.modoFacturacion, r.unidadesPorPackConfirmadas]),
    [[2, 'UNIDAD', null], [3, 'PACK', '6.000000'], [4, 'UNIDAD', null], [5, 'UNIDAD', null], [6, 'UNIDAD', null]])
})

// ── 3. Servicio: sin red, sin base y con OpenAI simulado ─────────────────────────────────────────────────────────────────────────────────────
const dbSoloLectura = () => new Proxy({}, {
  get: (_, tabla) => {
    if (tabla === '$queryRaw') return async () => []
    if (tabla !== 'compras_proveedores') throw new Error(`acceso no permitido: ${String(tabla)}`)
    return { findUnique: async () => ({ hfsql_proveedores_id: 555 }) }
  },
})
const base = () => ({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA, windevApiUrl: 'http://windev.test' })

const cero = { importe: '0', origen: 'INFERIDO' }
const fiscalLinea = { iva: { alicuota: '21', base: '10.00', importe: '2.10', origen: 'OBSERVADO' }, iclItc: cero, idc: cero, otroImpuestoInterno: cero, evidencia: 'x' }
const renglonRespuesta = (numeroLinea, extra = {}) => ({
  numeroLinea, tipoRenglon: 'ARTICULO', articuloSesId: ARTICULOS[numeroLinea], cantidadFisica: '10', costoUnitarioFisico: '1.00', netoLinea: '10.00', impuestoInterno: '0',
  importesDocumentales: [], explicacion: 'x', incertidumbres: [], fiscalLinea, alternativasCantidad: null, ...extra,
})
const ALTERNATIVAS = [
  { interpretacion: 'UNIDADES_FISICAS', cantidadFisica: '10', costoUnitarioFisico: '1.00', explicacion: 'unidades' },
  { interpretacion: 'PACKS', cantidadFisica: '60', costoUnitarioFisico: '0.1666', explicacion: 'packs de 6' },
]
const conceptoPie = (ordenAparicion) => ({
  ordenAparicion, etiqueta: 'concepto', clase: 'SUBTOTAL', alicuota: null, base: null, importe: null, origenImporte: 'INCIERTO', tratamiento: 'NO_REGISTRAR',
  relacionConRenglones: 'SIN_RELACION', importeEnRenglones: null, evidencia: 'x',
})
const respuestaValida = ({ alternativasEn = [] } = {}) => ({
  version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1,
  renglones: [
    renglonRespuesta(1, { tipoRenglon: 'CONCEPTO_COMERCIAL', articuloSesId: null }),
    ...REQUERIDOS.map((numeroLinea) => renglonRespuesta(numeroLinea, alternativasEn.includes(numeroLinea) ? { alternativasCantidad: ALTERNATIVAS } : {})),
  ],
  pieFiscal: { totalImpreso: '60.50', origenTotal: 'OBSERVADO', conceptos: [1, 2, 3, 4, 5, 6].map(conceptoPie), incertidumbres: [] },
  observaciones: [],
  resultadoFiscal: {
    netos: { gravado: '50.00', noGravado: null, exento: null, sumaNetosRenglones: '50.00', origen: 'OBSERVADO' },
    ivaPorAlicuota: [{ alicuota: '21', base: '50.00', importe: '10.50', origen: 'OBSERVADO', evidencia: 'pie' }],
    impuestosInternos: { iclItc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, idc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, otros: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' } },
    percepciones: [],
    total: { importe: '60.50', origen: 'OBSERVADO' },
    representacionesRepetidas: [], conciliacion: { totalComponentes: '60.50', diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
  },
})

const armar = ({ dir, llamadas = [], responder = () => respuestaValida() }) => {
  const contextoService = { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: async () => pdfFactura() }
  const presentaciones = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => dir, ahora: () => new Date('2026-11-12T12:00:00.000Z') })
  const interpretacion = crearLaboratorioIaInterpretacionService({
    contextoService,
    crearCliente: () => { throw new Error('el servicio de preparación no debe consultar a la IA') },
    obtenerConfig: () => { throw new Error('sin configuración') },
    fetchImpl: async (url) => ({ ok: true, json: async () => [{ ...fichaWinDev(Number(String(url).split('/').pop())), pack_compra: 12 }] }),
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir }),
  })
  const cliente = {
    responses: {
      create: async (solicitud) => {
        llamadas.push(structuredClone(solicitud))
        return {
          id: 'resp_sintetica', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' },
          usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
          output_text: JSON.stringify(responder(solicitud)),
        }
      },
    },
    cerrar: async () => {},
  }
  const servicio = crearLaboratorio2Service({
    contextoService,
    presentacionesService: presentaciones,
    interpretacionService: interpretacion,
    crearCliente: () => cliente,
    obtenerConfig: () => ({ apiKey: 'clave-sintetica' }),
    guardaIA: { ejecutar: async (_ctx, accion) => accion() },
    registrarIA: () => {},
    consultaHabilitada: () => true,
    cargarDatosOcr: async () => null,
    precios: () => null,
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') }),
    modosDocumentales: crearModoDocumentalStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') }),
  })
  return { servicio, presentaciones }
}
const guardarArticulosYPacks = async (presentaciones) => {
  for (const numeroLinea of REQUERIDOS) {
    await presentaciones.guardar({
      ...base(), numeroLinea,
      cuerpo: { articuloSesId: ARTICULOS[numeroLinea], origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null, packCompraConfirmadoRevision: PACKS[numeroLinea] },
    })
  }
}
const preparar = (servicio, familia) => servicio.preparar({ ...base(), familia })
const consultarOrientativa = (servicio, cuerpo = {}) => servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_ORIENTATIVA_1', ...cuerpo }, usuarioId: 'u' })
const guardarModo = (servicio, cuerpo) => servicio.guardarModoDocumental({ ...base(), cuerpo })
const nuevo = (extra = {}) => armar({ dir: mkdtempSync(join(tmpdir(), 'labo2-orientativa-')), ...extra })

test('sin selección de modalidad no se prepara la entrada ni se consulta a Terra (variante orientativa); MIXTO incompleto tampoco', async () => {
  const llamadas = []
  const { servicio, presentaciones } = nuevo({ llamadas })
  await guardarArticulosYPacks(presentaciones)
  const preparada = await preparar(servicio, 'FISCAL_ORIENTATIVA_1')
  assert.equal(preparada.preparada, false)
  assert.deepEqual(preparada.problemas.map((p) => p.codigo), ['MODO_DOCUMENTAL_PENDIENTE'])
  await assert.rejects(consultarOrientativa(servicio), (error) => error.code === 'LABO2_ENTRADA_NO_PREPARADA')
  await guardarModo(servicio, { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK' } })
  const incompleta = await preparar(servicio, 'FISCAL_ORIENTATIVA_1')
  assert.deepEqual(incompleta.problemas.map((p) => p.numeroLinea), [4, 5, 6])
  assert.equal(llamadas.length, 0)
})

test('la entrada preparada lleva la selección como orientación (UNIDADES, PACKS, MIXTO) y 8.4 y 8.2 no cambian su entrada', async () => {
  const { servicio, presentaciones } = nuevo()
  await guardarArticulosYPacks(presentaciones)
  await guardarModo(servicio, { general: 'UNIDADES' })
  const unidades = await preparar(servicio, 'FISCAL_ORIENTATIVA_1')
  assert.equal(unidades.preparada, true)
  assert.deepEqual(unidades.modoDocumental, { general: 'UNIDADES', renglones: {} })
  assert.equal(unidades.entrada.sugerenciasSES.modalidadHabitualProveedor.valor, 'UNIDADES_FISICAS')
  assert.deepEqual(unidades.entrada.confirmadoPorOperador.renglones.map((r) => r.modoFacturacion), REQUERIDOS.map(() => null))
  assert.equal(unidades.huellas.instruccionesSha256, PROMPT_8_5)
  assert.equal(unidades.huellas.esquemaSha256, ESQUEMA_8_2)

  await guardarModo(servicio, { general: 'PACKS' })
  const packs = await preparar(servicio, 'FISCAL_ORIENTATIVA_1')
  assert.equal(packs.entrada.sugerenciasSES.modalidadHabitualProveedor.valor, 'PRESENTACIONES')
  assert.deepEqual(packs.entrada.sugerenciasSES.renglones.map((r) => r.unidadesFisicasPorPresentacionSugeridas), Object.values(PACKS))

  await guardarModo(servicio, { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK', 4: 'PACK', 5: 'UNIDAD', 6: 'UNIDAD' } })
  const mixto = await preparar(servicio, 'FISCAL_ORIENTATIVA_1')
  assert.equal(mixto.entrada.sugerenciasSES.modalidadHabitualProveedor.valor, 'MIXTO')
  assert.deepEqual(mixto.entrada.sugerenciasSES.renglones.map((r) => r.modalidadSugerida), ['UNIDAD_FISICA', 'PRESENTACION', 'PRESENTACION', 'UNIDAD_FISICA', 'UNIDAD_FISICA'])

  // La variante 8.4 sigue enviando la modalidad como dato dado y sin sugerencias; la habitual no cambia.
  const confirmada = await preparar(servicio, 'FISCAL_MODALIDAD_1')
  assert.deepEqual(confirmada.entrada.confirmadoPorOperador.renglones.map((r) => r.modoFacturacion), ['UNIDAD', 'PACK', 'PACK', 'UNIDAD', 'UNIDAD'])
  assert.equal(Object.hasOwn(confirmada.entrada, 'sugerenciasSES'), false)
  const habitual = await preparar(servicio, 'FISCAL_INCERTIDUMBRE_1')
  assert.equal(habitual.huellas.instruccionesSha256, PROMPT_8_2)
  assert.ok(habitual.entrada.sugerenciasSES.renglones.every((r) => r.modalidadSugerida === 'PRESENTACION'))
  assert.equal(habitual.entrada.sugerenciasSES.origen !== ORIGEN_MODALIDAD_ORIENTATIVA_OPERADOR, true)
})

test('la consulta envía a Terra el prompt 8.5 con el contrato de 8.2 y exactamente la entrada orientativa; el contexto comercial anterior queda fuera', async () => {
  const llamadas = []
  const { servicio, presentaciones } = nuevo({ llamadas })
  await guardarArticulosYPacks(presentaciones)
  await guardarModo(servicio, { general: 'UNIDADES' })
  await assert.rejects(consultarOrientativa(servicio, { contextoComercial: { modalidadHabitual: 'PRESENTACIONES' } }), (error) => error.code === 'CONTEXTO_COMERCIAL_NO_ADMITIDO')
  assert.equal(llamadas.length, 0)
  const ejecucion = await consultarOrientativa(servicio)
  assert.equal(llamadas.length, 1)
  const solicitud = llamadas[0]
  assert.equal(solicitud.instructions, INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1)
  assert.equal(solicitud.model, 'gpt-6.1-terra')
  assert.equal(sha(JSON.stringify(solicitud.text.format.schema)), ESQUEMA_8_2)
  const texto = solicitud.input[0].content.find(({ type }) => type === 'input_text').text
  const enviada = JSON.parse(texto.slice(texto.indexOf('{')))
  assert.deepEqual(enviada, ejecucion.entrada, 'lo enviado es lo guardado')
  assert.equal(enviada.sugerenciasSES.modalidadHabitualProveedor.valor, 'UNIDADES_FISICAS')
  assert.deepEqual(ejecucion.modoDocumental, { general: 'UNIDADES', renglones: {} })
  assert.equal(ejecucion.versiones.instrucciones, VERSION_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1)
  assert.equal(ejecucion.versiones.instruccionesSha256, PROMPT_8_5)
  assert.equal(ejecucion.estructura.valida, true)
})

test('un cambio de la selección invalida la interpretación orientativa; volver a la misma la deja vigente', async () => {
  const { servicio, presentaciones } = nuevo()
  await guardarArticulosYPacks(presentaciones)
  await guardarModo(servicio, { general: 'UNIDADES' })
  const ejecucion = await consultarOrientativa(servicio)
  const vigente = await servicio.fuenteHidratacion(base())
  assert.equal(vigente.contrato.familia, 'FISCAL_ORIENTATIVA_1')
  assert.equal(vigente.ejecucionId, ejecucion.ejecucionId)
  await guardarModo(servicio, { general: 'PACKS' })
  await assert.rejects(servicio.fuenteHidratacion(base()), (error) => error.code === 'LABO2_EJECUCION_DESACTUALIZADA' && /MODALIDAD_CAMBIADA/.test(error.message))
  await guardarModo(servicio, { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'UNIDAD', 4: 'UNIDAD', 5: 'UNIDAD', 6: 'UNIDAD' } })
  assert.equal((await servicio.fuenteHidratacion(base())).ejecucionId, ejecucion.ejecucionId, 'mismo resultado por renglón que UNIDADES')
  await guardarModo(servicio, { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK', 4: 'UNIDAD', 5: 'UNIDAD', 6: 'UNIDAD' } })
  await assert.rejects(servicio.fuenteHidratacion(base()), /MODALIDAD_CAMBIADA/)
  await guardarModo(servicio, { general: 'UNIDADES' })
  assert.equal((await servicio.fuenteHidratacion(base())).ejecucionId, ejecucion.ejecucionId)
})

test('las alternativas de incertidumbre se conservan: se verifican, se informan y Review exige elegir; la ejecución 8.2 no depende de la selección', async () => {
  const { servicio, presentaciones } = nuevo({ responder: () => respuestaValida({ alternativasEn: [3] }) })
  await guardarArticulosYPacks(presentaciones)
  await guardarModo(servicio, { general: 'PACKS' })
  const ejecucion = await consultarOrientativa(servicio)
  assert.equal(ejecucion.estructura.valida, true)
  const fuente = await servicio.fuenteHidratacion(base())
  assert.equal(fuente.contrato.familia, 'FISCAL_ORIENTATIVA_1')
  assert.deepEqual(fuente.verificacionSes.alternativas.renglonesConIncertidumbre, [3])
  assert.equal(fuente.verificacionSes.alternativas.consistente, true)
  await assert.rejects(
    servicio.confirmarRevision({ ...base(), usuarioId: 'u', ejecucionId: ejecucion.ejecucionId, cuerpo: { decisiones: {}, proveedorId: null } }),
    (error) => error.code === 'LABO2_CANTIDAD_SIN_ELEGIR' || /Falta elegir la cantidad física/.test(error.message),
  )
  // Una ejecución 8.2 habitual en otro documento de trabajo no se ve afectada por la selección guardada.
  const otro = nuevo()
  await guardarArticulosYPacks(otro.presentaciones)
  const habitual = await otro.servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_INCERTIDUMBRE_1' }, usuarioId: 'u' })
  assert.equal(habitual.versiones.instruccionesSha256, PROMPT_8_2)
  assert.equal(Object.hasOwn(habitual, 'modoDocumental'), false)
  await guardarModo(otro.servicio, { general: 'PACKS' })
  assert.equal((await otro.servicio.fuenteHidratacion(base())).ejecucionId, habitual.ejecucionId)
})
