import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, huellaEsquemaFiscalIncertidumbre1,
} from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import {
  CODIGO_MODALIDAD_CAMBIADA, CODIGO_MODALIDAD_PENDIENTE, construirEntradaConModalidadLaboratorio2, fuentesDeModalidad, motivosModalidadDesactualizada,
} from '../src/domain/laboratorioIa/entradaModalidadLaboratorio2.js'
import { construirEntradaOperativaLaboratorio2 } from '../src/domain/laboratorioIa/contextoComercialLaboratorio2.js'
import { confirmacionDocumental } from '../src/domain/laboratorioIa/modoDocumentalLaboratorio2.js'
import { INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalIncertidumbre.js'
import {
  HUELLA_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1, INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1, VERSION_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1,
} from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalModalidad.js'
import { FAMILIAS_PIE_FISCAL } from '../src/services/laboratorio2HidratacionService.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import {
  FAMILIA_FISCAL_MODALIDAD, FAMILIA_HABITUAL_LABORATORIO_2, crearLaboratorio2Service, huellasPromptYEsquema, resolverFamiliaLaboratorio2,
} from '../src/services/laboratorio2Service.js'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// PROMPT_8.4 EXPERIMENTAL (familia FISCAL_MODALIDAD_1): recupera la modalidad documental UNIDADES / PACKS / MIXTO confirmada por el operador antes de consultar, sin tocar
// PROMPT_8.2 ni su contrato. Sin red ni OpenAI real.

const sha = (datos) => createHash('sha256').update(datos).digest('hex')
const PROMPT_8_2 = '723107a37670b03b37d0b1747425f0cf9d09263fd44f9cfa8a3eabda951b27d1'
const ESQUEMA_8_2 = 'e972371019f122e7c4b0a2a48c3dece4d6e934b1cc467aeb4aecc3ae6af01148'
const PROMPT_8_4 = '98ea6c0f32afc4956cd2ebcf56e2e7269f0baf59b6514532d1312497f77770a4'

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const PACKS = { 2: '1.000000', 3: '6.000000', 4: '12.000000', 5: '1.000000', 6: '1.000000' }
const REQUERIDOS = [2, 3, 4, 5, 6]

// ── 1. PROMPT_8.2 y las demás familias permanecen intactos ────────────────────────────────────────────────────────────────────────────────────
test('PROMPT_8.2, su contrato y las huellas de las familias anteriores no cambian; la habitual es PROMPT_8.8 y 8.2 sigue seleccionable', () => {
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1), PROMPT_8_2)
  assert.equal(huellaEsquemaFiscalIncertidumbre1(), ESQUEMA_8_2)
  assert.equal(FAMILIA_HABITUAL_LABORATORIO_2, 'FISCAL_AUTONOMA_1')
  assert.equal(resolverFamiliaLaboratorio2(null), 'FISCAL_AUTONOMA_1')
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_INCERTIDUMBRE_1'), 'FISCAL_INCERTIDUMBRE_1')
  const esperadas = {
    LABORATORIO_2_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1: [PROMPT_8_2, ESQUEMA_8_2],
    LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1: ['4722adc3fc0ab3bbde150bd4a67197bc1f98086c7f2da9e4a1048effea1fa339', '9ef1ba417a2fd733108afae2d8469531c5d3e3bc0c0f59108db20b6285b8898e'],
  }
  for (const [version, [prompt, esquema]] of Object.entries(esperadas)) {
    assert.deepEqual(huellasPromptYEsquema(version), { instruccionesSha256: prompt, esquemaSha256: esquema }, version)
  }
  assert.equal(huellasPromptYEsquema('LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1').instruccionesSha256, '1985220f561683e846f8d4d4d925e04136b6a7621dcb9641698703d409ec6abf')
  assert.equal(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1).includes('modoFacturacion'), false)
})

test('PROMPT_8.4 es una versión independiente derivada del texto exacto de 8.2, con el MISMO contrato, y no es la habitual', () => {
  assert.equal(VERSION_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1, 'LABORATORIO_2_PROMPT_8_4_FISCAL_MODALIDAD_1')
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1, PROMPT_8_4)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1), PROMPT_8_4)
  assert.notEqual(PROMPT_8_4, PROMPT_8_2)
  // Quitando lo agregado se recupera exactamente PROMPT_8.2.
  const recuperado = INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1
    .replace('confirmadoPorOperador (la presentación de compra confirmada por el operador y, cuando no son null, la modalidad de facturación documental que confirmó: es un dato dado)', 'confirmadoPorOperador (la presentación de compra confirmada por el operador: es un dato dado)')
    .replace(/\n- modoFacturacion y unidadesPorPackConfirmadas \(en confirmadoPorOperador\.renglones\)[^\n]*/, '')
  assert.equal(recuperado, INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1)
  // Mismo contrato (ni una coma distinta) y mismas huellas de esquema.
  assert.deepEqual(huellasPromptYEsquema(VERSION_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1), { instruccionesSha256: PROMPT_8_4, esquemaSha256: ESQUEMA_8_2 })
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_MODALIDAD_1'), FAMILIA_FISCAL_MODALIDAD)
  assert.notEqual(FAMILIA_FISCAL_MODALIDAD, FAMILIA_HABITUAL_LABORATORIO_2)
  assert.ok(FAMILIAS_PIE_FISCAL.includes('FISCAL_MODALIDAD_1'))
})

test('el significado de la modalidad en PROMPT_8.4: dato dado, UNIDAD / PACK, Pack Compra independiente, null sin confirmar y la red de incertidumbre intacta, sin reglas por proveedor', () => {
  const agregado = INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1.match(/\n- modoFacturacion y unidadesPorPackConfirmadas \(en confirmadoPorOperador\.renglones\)[^\n]*/)[0]
  assert.match(agregado, /dato dado/)
  assert.match(agregado, /modoFacturacion UNIDAD significa que la cantidad impresa del renglón está expresada en unidades físicas individuales/)
  assert.match(agregado, /modoFacturacion PACK significa que está expresada en presentaciones comerciales de unidadesPorPackConfirmadas unidades físicas/)
  assert.match(agregado, /packCompraConfirmadoRevision es la presentación de compra SES del artículo: un dato independiente/)
  assert.match(agregado, /modoFacturacion null el operador no confirmó la modalidad/)
  // La declaración de incertidumbre se conserva: sólo ante una contradicción real con la modalidad confirmada (o sin modalidad confirmada).
  assert.match(agregado, /salvo que la evidencia del documento contradiga realmente esa modalidad/)
  assert.match(agregado, /declarás las dos alternativas/)
  assert.ok(INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1.includes('alternativasCantidad: null cuando podés determinar'))
  assert.equal(/nanni|giuseppe|lópez|lopez|lincoln|trafigura|baidist|rojo/i.test(agregado), false)
})

// ── 2. Entrada sin instrucciones contradictorias ─────────────────────────────────────────────────────────────────────────────────────────────
const entradaBase = (modos) => ({
  version: 'LABORATORIO_IA_ENTRADA_2',
  confirmadoPorOperador: {
    origen: 'PANTALLA_LABORATORIO_2',
    documentoId: DOCUMENTO_ID,
    modoFacturacionGeneral: 'MIXTO',
    renglones: Object.entries(PACKS).map(([numeroLinea, pack]) => ({
      numeroLinea: Number(numeroLinea), articuloSesId: ARTICULOS[numeroLinea], packCompraConfirmadoRevision: pack,
      ...confirmacionDocumental(modos[numeroLinea], pack),
    })),
  },
  observadoEnDocumento: { comprobante: { numero: '1' }, pie: { apariciones: [] } },
})
const TODAS_UNIDAD = { 2: 'UNIDAD', 3: 'UNIDAD', 4: 'UNIDAD', 5: 'UNIDAD', 6: 'UNIDAD' }
const TODAS_PACK = { 2: 'PACK', 3: 'PACK', 4: 'PACK', 5: 'PACK', 6: 'PACK' }

test('UNIDADES, PACKS y MIXTO transmiten su significado; el Pack Compra viaja aparte y sin sugerencias comerciales contradictorias', () => {
  const unidades = construirEntradaConModalidadLaboratorio2({ entrada: entradaBase(TODAS_UNIDAD), datos: null })
  assert.deepEqual(unidades.confirmadoPorOperador.renglones.map((r) => [r.modoFacturacion, r.unidadesPorPackConfirmadas]), REQUERIDOS.map(() => ['UNIDAD', null]))
  // El Pack Compra sigue siendo un dato independiente (6 y 12 siguen en packCompraConfirmadoRevision aunque la modalidad sea UNIDAD).
  assert.deepEqual(unidades.confirmadoPorOperador.renglones.map((r) => r.packCompraConfirmadoRevision), Object.values(PACKS))

  const packs = construirEntradaConModalidadLaboratorio2({ entrada: entradaBase(TODAS_PACK), datos: null })
  assert.deepEqual(packs.confirmadoPorOperador.renglones.map((r) => [r.modoFacturacion, r.unidadesPorPackConfirmadas]), Object.values(PACKS).map((pack) => ['PACK', pack]))

  const mixto = construirEntradaConModalidadLaboratorio2({ entrada: entradaBase({ ...TODAS_UNIDAD, 3: 'PACK', 4: 'PACK' }), datos: null })
  assert.deepEqual(mixto.confirmadoPorOperador.renglones.map((r) => r.modoFacturacion), ['UNIDAD', 'PACK', 'PACK', 'UNIDAD', 'UNIDAD'])
  assert.deepEqual(mixto.confirmadoPorOperador.renglones.map((r) => r.unidadesPorPackConfirmadas), [null, '6.000000', '12.000000', null, null])

  for (const entrada of [unidades, packs, mixto]) {
    assert.equal(Object.hasOwn(entrada, 'sugerenciasSES'), false, 'sin la sugerencia PRESENTACION × N derivada del Pack Compra')
    assert.equal(Object.hasOwn(entrada, 'modalidadHabitualProveedor'), false)
    assert.deepEqual(fuentesDeModalidad(entrada), ['CONFIRMADA_POR_OPERADOR'], 'una única señal de modalidad')
  }
})

test('contraste: la entrada habitual (8.2) no lleva modalidad confirmada y sí la sugerencia derivada del Pack Compra; la variante no puede mezclar ambas', () => {
  const habitual = construirEntradaOperativaLaboratorio2({ entrada: entradaBase(TODAS_PACK), datos: null })
  assert.deepEqual(fuentesDeModalidad(habitual), ['SUGERENCIAS_SES'])
  assert.deepEqual(habitual.confirmadoPorOperador.renglones.map((r) => r.modoFacturacion), REQUERIDOS.map(() => null))
  assert.ok(habitual.sugerenciasSES.renglones.every((r) => r.modalidadSugerida === 'PRESENTACION'))
  // La construcción de la variante descarta cualquier señal comercial previa aunque la entrada de partida la trajera.
  const conRuido = { ...entradaBase(TODAS_UNIDAD), sugerenciasSES: habitual.sugerenciasSES, modalidadHabitualProveedor: { valor: 'PRESENTACIONES' } }
  assert.deepEqual(fuentesDeModalidad(construirEntradaConModalidadLaboratorio2({ entrada: conRuido, datos: null })), ['CONFIRMADA_POR_OPERADOR'])
})

test('la entrada con modalidad exige una modalidad coherente en cada renglón y no muta la original', () => {
  const sinModo = entradaBase(TODAS_UNIDAD)
  sinModo.confirmadoPorOperador.renglones[1].modoFacturacion = null
  assert.throws(() => construirEntradaConModalidadLaboratorio2({ entrada: sinModo, datos: null }), /no tiene una modalidad confirmada/)
  const contradictoria = entradaBase(TODAS_PACK)
  contradictoria.confirmadoPorOperador.renglones[0].unidadesPorPackConfirmadas = null
  assert.throws(() => construirEntradaConModalidadLaboratorio2({ entrada: contradictoria, datos: null }), /contradictorias/)
  const unidadConPack = entradaBase(TODAS_UNIDAD)
  unidadConPack.confirmadoPorOperador.renglones[0].unidadesPorPackConfirmadas = '6.000000'
  assert.throws(() => construirEntradaConModalidadLaboratorio2({ entrada: unidadConPack, datos: null }), /contradictorias/)
  const original = entradaBase(TODAS_UNIDAD)
  const copia = structuredClone(original)
  construirEntradaConModalidadLaboratorio2({ entrada: original, datos: null })
  assert.deepEqual(original, copia)
})

test('vigencia (puro): un cambio de modalidad o una modalidad ya no confirmada desactivan la interpretación; el mismo valor no', () => {
  const usados = entradaBase({ ...TODAS_UNIDAD, 3: 'PACK' }).confirmadoPorOperador.renglones
  const actualesIguales = new Map(usados.map((r) => [r.numeroLinea, { modoFacturacion: r.modoFacturacion, unidadesPorPackConfirmadas: r.unidadesPorPackConfirmadas }]))
  assert.deepEqual(motivosModalidadDesactualizada({ usados, actuales: actualesIguales }), [])
  const cambiada = new Map(actualesIguales).set(3, { modoFacturacion: 'UNIDAD', unidadesPorPackConfirmadas: null })
  assert.deepEqual(motivosModalidadDesactualizada({ usados, actuales: cambiada }), [{ numeroLinea: 3, codigo: CODIGO_MODALIDAD_CAMBIADA }])
  const sinRenglon = new Map(actualesIguales)
  sinRenglon.delete(2)
  assert.deepEqual(motivosModalidadDesactualizada({ usados, actuales: sinRenglon }), [{ numeroLinea: 2, codigo: CODIGO_MODALIDAD_PENDIENTE }])
  // 6 y 6.000000 son la misma cantidad de unidades por pack.
  const mismoPack = new Map(actualesIguales).set(3, { modoFacturacion: 'PACK', unidadesPorPackConfirmadas: '6' })
  assert.deepEqual(motivosModalidadDesactualizada({ usados, actuales: mismoPack }), [])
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
  // El renglón 1 de la factura de prueba es un concepto comercial sin artículo; los demás son artículos con artículo SES confirmado.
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
const guardarArticulosYPacks = async (presentaciones, packs = PACKS) => {
  for (const numeroLinea of REQUERIDOS) {
    await presentaciones.guardar({
      ...base(), numeroLinea,
      cuerpo: { articuloSesId: ARTICULOS[numeroLinea], origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null, packCompraConfirmadoRevision: packs[numeroLinea] },
    })
  }
}
const preparar = (servicio, familia) => servicio.preparar({ ...base(), familia })
const consultarModalidad = (servicio, cuerpo = {}) => servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_MODALIDAD_1', ...cuerpo }, usuarioId: 'u' })
const guardarModo = (servicio, cuerpo) => servicio.guardarModoDocumental({ ...base(), cuerpo })

test('sin modalidad confirmada no se prepara la entrada ni se consulta a Terra (variante con modalidad)', async () => {
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir: mkdtempSync(join(tmpdir(), 'labo2-modalidad-')), llamadas })
  await guardarArticulosYPacks(presentaciones)
  const preparada = await preparar(servicio, 'FISCAL_MODALIDAD_1')
  assert.equal(preparada.preparada, false)
  assert.deepEqual(preparada.problemas.map((p) => p.codigo), ['MODO_DOCUMENTAL_PENDIENTE'])
  assert.equal(preparada.modoDocumental, null)
  await assert.rejects(consultarModalidad(servicio), (error) => error.code === 'LABO2_ENTRADA_NO_PREPARADA' && /MODO_DOCUMENTAL_PENDIENTE/.test(error.message))
  assert.equal(llamadas.length, 0)
  // MIXTO incompleto: cada renglón sin definir queda pendiente y tampoco se consulta.
  await guardarModo(servicio, { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK' } })
  const incompleta = await preparar(servicio, 'FISCAL_MODALIDAD_1')
  assert.equal(incompleta.preparada, false)
  assert.deepEqual(incompleta.problemas.map((p) => p.numeroLinea), [4, 5, 6])
  await assert.rejects(consultarModalidad(servicio), /LABO2_ENTRADA_NO_PREPARADA|no está preparada/)
  assert.equal(llamadas.length, 0)
})

test('las familias que no usan la modalidad (8.2 y la habitual 8.8) no la piden, no cambian su entrada y no se ven afectadas por la modalidad guardada', async () => {
  const { servicio, presentaciones } = armar({ dir: mkdtempSync(join(tmpdir(), 'labo2-modalidad-')) })
  await guardarArticulosYPacks(presentaciones)
  const antes = await preparar(servicio, 'FISCAL_INCERTIDUMBRE_1')
  assert.equal(antes.preparada, true)
  assert.equal(antes.modoDocumental, null)
  assert.ok(antes.entrada.sugerenciasSES != null, '8.2 conserva su sugerencia derivada del Pack Compra')
  assert.deepEqual(antes.entrada.confirmadoPorOperador.renglones.map((r) => r.modoFacturacion), REQUERIDOS.map(() => null))
  await guardarModo(servicio, { general: 'UNIDADES' })
  const despues = await preparar(servicio, 'FISCAL_INCERTIDUMBRE_1')
  assert.deepEqual(despues.entrada, antes.entrada, 'guardar una modalidad no altera la entrada de 8.2')
  assert.equal(despues.huellas.instruccionesSha256, PROMPT_8_2)
  // La habitual (8.8) tampoco pide la modalidad ni la usa.
  const habitual = await preparar(servicio, null)
  assert.equal(habitual.preparada, true)
  assert.equal(habitual.modoDocumental, null)
  assert.equal(Object.hasOwn(habitual.entrada, 'sugerenciasSES'), false)
})

test('con UNIDADES, PACKS o MIXTO la entrada preparada lleva la modalidad confirmada, el Pack Compra aparte y ninguna sugerencia', async () => {
  const { servicio, presentaciones } = armar({ dir: mkdtempSync(join(tmpdir(), 'labo2-modalidad-')) })
  await guardarArticulosYPacks(presentaciones)
  const resumen = (preparada) => preparada.entrada.confirmadoPorOperador.renglones.map((r) => [r.numeroLinea, r.modoFacturacion, r.unidadesPorPackConfirmadas, r.packCompraConfirmadoRevision])

  await guardarModo(servicio, { general: 'UNIDADES' })
  const unidades = await preparar(servicio, 'FISCAL_MODALIDAD_1')
  assert.equal(unidades.preparada, true)
  assert.deepEqual(unidades.modoDocumental, { general: 'UNIDADES', renglones: {} })
  assert.deepEqual(resumen(unidades), REQUERIDOS.map((n) => [n, 'UNIDAD', null, PACKS[n]]))
  assert.equal(unidades.entrada.confirmadoPorOperador.modoFacturacionGeneral, 'UNIDADES')
  assert.deepEqual(fuentesDeModalidad(unidades.entrada), ['CONFIRMADA_POR_OPERADOR'])
  assert.equal(unidades.huellas.instruccionesSha256, PROMPT_8_4)
  assert.equal(unidades.huellas.esquemaSha256, ESQUEMA_8_2)

  await guardarModo(servicio, { general: 'PACKS' })
  const packs = await preparar(servicio, 'FISCAL_MODALIDAD_1')
  assert.deepEqual(resumen(packs), REQUERIDOS.map((n) => [n, 'PACK', PACKS[n], PACKS[n]]))
  assert.equal(packs.entrada.confirmadoPorOperador.modoFacturacionGeneral, 'PACKS')

  await guardarModo(servicio, { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK', 4: 'PACK', 5: 'UNIDAD', 6: 'UNIDAD' } })
  const mixto = await preparar(servicio, 'FISCAL_MODALIDAD_1')
  assert.deepEqual(resumen(mixto), [[2, 'UNIDAD', null, '1.000000'], [3, 'PACK', '6.000000', '6.000000'], [4, 'PACK', '12.000000', '12.000000'], [5, 'UNIDAD', null, '1.000000'], [6, 'UNIDAD', null, '1.000000']])
  assert.equal(mixto.entrada.confirmadoPorOperador.modoFacturacionGeneral, 'MIXTO')
  for (const preparada of [unidades, packs, mixto]) assert.equal(Object.hasOwn(preparada.entrada, 'sugerenciasSES'), false)
})

test('la consulta envía a Terra el prompt 8.4 con el contrato de 8.2 y exactamente la entrada con modalidad; el contexto comercial queda fuera', async () => {
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir: mkdtempSync(join(tmpdir(), 'labo2-modalidad-')), llamadas })
  await guardarArticulosYPacks(presentaciones)
  await guardarModo(servicio, { general: 'UNIDADES' })
  // El contexto comercial anterior no se admite en este recorrido (sería una segunda señal de modalidad): no hay llamada.
  await assert.rejects(consultarModalidad(servicio, { contextoComercial: { modalidadHabitual: 'PRESENTACIONES' } }), (error) => error.code === 'CONTEXTO_COMERCIAL_NO_ADMITIDO')
  assert.equal(llamadas.length, 0)
  const ejecucion = await consultarModalidad(servicio)
  assert.equal(llamadas.length, 1)
  const solicitud = llamadas[0]
  assert.equal(solicitud.instructions, INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1)
  assert.equal(solicitud.model, 'gpt-6.1-terra')
  assert.equal(solicitud.text.format.schema.properties.version.enum[0], VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1)
  assert.equal(sha(JSON.stringify(solicitud.text.format.schema)), ESQUEMA_8_2)
  const texto = solicitud.input[0].content.find(({ type }) => type === 'input_text').text
  const enviada = JSON.parse(texto.slice(texto.indexOf('{')))
  assert.deepEqual(enviada, ejecucion.entrada, 'lo enviado es lo guardado')
  assert.deepEqual(fuentesDeModalidad(enviada), ['CONFIRMADA_POR_OPERADOR'])
  assert.deepEqual(ejecucion.modoDocumental, { general: 'UNIDADES', renglones: {} })
  assert.equal(ejecucion.versiones.instrucciones, VERSION_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1)
  assert.equal(ejecucion.versiones.instruccionesSha256, PROMPT_8_4)
  assert.equal(ejecucion.versiones.esquemaSha256, ESQUEMA_8_2)
  assert.equal(ejecucion.estructura.valida, true)
})

test('un cambio de modalidad invalida la interpretación anterior; volver a la misma la deja vigente; 8.2 no depende de la modalidad', async () => {
  const { servicio, presentaciones } = armar({ dir: mkdtempSync(join(tmpdir(), 'labo2-modalidad-')) })
  await guardarArticulosYPacks(presentaciones)
  await guardarModo(servicio, { general: 'UNIDADES' })
  const ejecucion = await consultarModalidad(servicio)
  const vigente = await servicio.fuenteHidratacion(base())
  assert.equal(vigente.contrato.familia, 'FISCAL_MODALIDAD_1')
  assert.equal(vigente.ejecucionId, ejecucion.ejecucionId)
  assert.deepEqual(vigente.verificacionSes.alternativas, { consistente: true, hallazgos: [], renglonesConIncertidumbre: [] })
  // Cambia la modalidad: la interpretación hecha con otra deja de corresponder.
  await guardarModo(servicio, { general: 'PACKS' })
  await assert.rejects(servicio.fuenteHidratacion(base()), (error) => error.code === 'LABO2_EJECUCION_DESACTUALIZADA' && /la modalidad documental/.test(error.message) && /MODALIDAD_CAMBIADA/.test(error.message))
  // Un cambio sólo de MIXTO a otra combinación equivalente por renglón no la invalida; uno distinto sí.
  await guardarModo(servicio, { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'UNIDAD', 4: 'UNIDAD', 5: 'UNIDAD', 6: 'UNIDAD' } })
  assert.equal((await servicio.fuenteHidratacion(base())).ejecucionId, ejecucion.ejecucionId, 'mismo resultado por renglón que UNIDADES')
  await guardarModo(servicio, { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK', 4: 'UNIDAD', 5: 'UNIDAD', 6: 'UNIDAD' } })
  await assert.rejects(servicio.fuenteHidratacion(base()), /MODALIDAD_CAMBIADA/)
  // Volver a la modalidad con la que se consultó la deja vigente.
  await guardarModo(servicio, { general: 'UNIDADES' })
  assert.equal((await servicio.fuenteHidratacion(base())).ejecucionId, ejecucion.ejecucionId)
})

test('la ejecución 8.2 (anterior habitual) no se invalida por la modalidad guardada ni la usa', async () => {
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir: mkdtempSync(join(tmpdir(), 'labo2-modalidad-')), llamadas })
  await guardarArticulosYPacks(presentaciones)
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_INCERTIDUMBRE_1' }, usuarioId: 'u' })
  assert.equal(ejecucion.versiones.instrucciones, 'LABORATORIO_2_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1')
  assert.equal(Object.hasOwn(ejecucion, 'modoDocumental'), false)
  assert.equal(llamadas[0].instructions, INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1)
  await guardarModo(servicio, { general: 'PACKS' })
  assert.equal((await servicio.fuenteHidratacion(base())).ejecucionId, ejecucion.ejecucionId)
  await guardarModo(servicio, { general: 'UNIDADES' })
  assert.equal((await servicio.fuenteHidratacion(base())).ejecucionId, ejecucion.ejecucionId)
})

test('las alternativas de incertidumbre siguen funcionando en la variante: se verifican, se informan y Review exige elegir', async () => {
  const { servicio, presentaciones } = armar({
    dir: mkdtempSync(join(tmpdir(), 'labo2-modalidad-')),
    responder: () => respuestaValida({ alternativasEn: [3] }),
  })
  await guardarArticulosYPacks(presentaciones)
  await guardarModo(servicio, { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK', 4: 'PACK', 5: 'UNIDAD', 6: 'UNIDAD' } })
  const ejecucion = await consultarModalidad(servicio)
  assert.equal(ejecucion.estructura.valida, true)
  const fuente = await servicio.fuenteHidratacion(base())
  assert.equal(fuente.contrato.familia, 'FISCAL_MODALIDAD_1')
  assert.deepEqual(fuente.verificacionSes.alternativas.renglonesConIncertidumbre, [3])
  assert.equal(fuente.verificacionSes.alternativas.consistente, true, 'las alternativas cierran con el neto dentro de la tolerancia de redondeo de SES')
  // La confirmación del Review no acepta una cantidad incierta sin una elección que corresponda a una alternativa.
  await assert.rejects(
    servicio.confirmarRevision({ ...base(), usuarioId: 'u', ejecucionId: ejecucion.ejecucionId, cuerpo: { decisiones: {}, proveedorId: null } }),
    (error) => error.code === 'LABO2_CANTIDAD_SIN_ELEGIR' || /Falta elegir la cantidad física/.test(error.message),
  )
})
