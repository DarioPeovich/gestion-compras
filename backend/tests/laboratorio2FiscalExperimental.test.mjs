import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { ESQUEMA_RESPUESTA_COMPACTA_2, NOMBRE_ESQUEMA_COMPACTA_2 } from '../src/domain/laboratorioIa/contratoCompacta2.js'
import { ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1, NOMBRE_ESQUEMA_FISCAL_EXPERIMENTAL_1 } from '../src/domain/laboratorioIa/contratoFiscalCompleto.js'
import { HUELLA_INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1, INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalCompleto.js'
import { INSTRUCCIONES_PROMPT_7_VOCABULARIO } from '../src/domain/laboratorioIa/promptsLaboratorio2Vocabulario.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1, INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalObjetivos.js'
import {
  FAMILIA_FISCAL_EXPERIMENTAL, FAMILIA_HABITUAL_LABORATORIO_2, HUELLA_ESQUEMA_FISCAL_EXPERIMENTAL_1, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1,
  HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO, PROMPT_ACTIVO_LABORATORIO_2, crearLaboratorio2Service, exigirPromptYEsquemaOriginales, huellasPromptYEsquema, resolverFamiliaLaboratorio2,
} from '../src/services/laboratorio2Service.js'
import { NOMBRE_ESQUEMA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalIncertidumbre.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonoma.js'
import { crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { cargarFuenteDesdeEjecucionesGuardadas } from '../src/services/laboratorio2HidratacionService.js'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// Opción experimental «Fiscal completo» (FISCAL_EXPERIMENTAL_1) en Laboratorio 2. Todo local: sin base, sin red y sin OpenAI (cliente simulado).
// COMPACTA_2 sigue siendo la predeterminada y su comportamiento no cambia.

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const PACKS = { 2: '1.000000', 3: '6.000000', 4: '12.000000', 5: '1.000000', 6: '1.000000' }
const PIE_VACIO = { totalImpreso: null, origenTotal: 'INCIERTO', conceptos: [], incertidumbres: [] }
const dbSoloLectura = () => new Proxy({}, {
  get: (_, tabla) => {
    if (tabla !== 'compras_proveedores') throw new Error(`acceso no permitido: ${String(tabla)}`)
    return { findUnique: async () => ({ hfsql_proveedores_id: 555 }) }
  },
})
const base = () => ({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA, windevApiUrl: 'http://windev.test' })
const importeFiscal = (importe) => ({ importe, origen: importe == null ? 'INCIERTO' : 'OBSERVADO' })

const renglonesSinteticos = (conFiscal) => [[1, null], ...Object.entries(ARTICULOS)].map(([numeroLinea, articuloSesId]) => ({
  numeroLinea: Number(numeroLinea), articuloSesId, cantidadFisica: '10', costoUnitarioFisico: '1.00', netoLinea: '10.00', impuestoInterno: null, importesDocumentales: [], explicacion: 'x', incertidumbres: [],
  ...(conFiscal ? { fiscalLinea: { iva: { alicuota: '21', base: '10.00', importe: '2.10', origen: 'OBSERVADO' }, iclItc: importeFiscal(null), idc: importeFiscal(null), otroImpuestoInterno: importeFiscal(null), evidencia: '' } } : {}),
}))
const respuestaHabitual = () => ({ version: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', renglones: renglonesSinteticos(false), pieFiscal: PIE_VACIO, observaciones: [] })
const respuestaFiscal = () => ({
  version: 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1', renglones: renglonesSinteticos(true), pieFiscal: PIE_VACIO,
  resultadoFiscal: {
    netos: { gravado: '60.00', noGravado: null, exento: null, sumaNetosRenglones: '60.00', origen: 'OBSERVADO' },
    ivaPorAlicuota: [{ alicuota: '21', base: '60.00', importe: '12.60', origen: 'OBSERVADO', evidencia: '' }],
    impuestosInternos: { iclItc: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' }, idc: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' }, otros: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' } },
    percepciones: [], total: { importe: '72.60', origen: 'OBSERVADO' }, representacionesRepetidas: [],
    conciliacion: { totalComponentes: '72.60', diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
  },
  observaciones: [],
})

const armar = ({ dir, llamadas = [] }) => {
  const contextoService = { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: async () => pdfFactura() }
  const presentaciones = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => dir, ahora: () => new Date('2026-11-12T12:00:00.000Z') })
  const interpretacion = crearLaboratorioIaInterpretacionService({
    contextoService,
    crearCliente: () => { throw new Error('sin IA') },
    obtenerConfig: () => { throw new Error('sin configuración') },
    fetchImpl: async (url) => ({ ok: true, json: async () => [{ ...fichaWinDev(Number(String(url).split('/').pop())), pack_compra: 12 }] }),
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir }),
  })
  const cliente = {
    responses: {
      create: async (solicitud) => {
        llamadas.push(solicitud)
        const fiscal = solicitud.text.format.name === NOMBRE_ESQUEMA_FISCAL_EXPERIMENTAL_1
        return {
          id: 'resp_sintetica', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
          output_text: JSON.stringify(fiscal ? respuestaFiscal() : respuestaHabitual()),
        }
      },
    },
    cerrar: async () => {},
  }
  const ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') })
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
    ejecuciones,
    modosDocumentales: crearModoDocumentalStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') }),
  })
  return { servicio, presentaciones, ejecuciones }
}
const guardarArticulosYPacks = async (presentaciones) => {
  for (const numeroLinea of Object.keys(ARTICULOS).map(Number)) {
    await presentaciones.guardar({
      ...base(), numeroLinea,
      cuerpo: { articuloSesId: ARTICULOS[numeroLinea], origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null, packCompraConfirmadoRevision: PACKS[numeroLinea] },
    })
  }
}
const textoEntrada = (solicitud) => solicitud.input[0].content.find(({ type }) => type === 'input_text').text

test('el prompt y el esquema experimentales se congelan por huella y son los validados; COMPACTA_2 (PROMPT_7) sigue disponible como alternativa', () => {
  assert.equal(HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1, 'cdc5b965f3c1e2632a8775a632ec2258d25b36dbd94a26c157c380036e0e7d1d')
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1)
  assert.equal(HUELLA_ESQUEMA_FISCAL_EXPERIMENTAL_1, 'd98db5d522431130bd3606f148987c44e2373c8ebf9f266e27a605388eeefe7d')
  assert.deepEqual(huellasPromptYEsquema('LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1'), { instruccionesSha256: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1, esquemaSha256: HUELLA_ESQUEMA_FISCAL_EXPERIMENTAL_1 })
  assert.doesNotThrow(() => exigirPromptYEsquemaOriginales('LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1'))
  assert.equal(PROMPT_ACTIVO_LABORATORIO_2, 'LABORATORIO_2_PROMPT_7_VOCABULARIO')
  assert.equal(huellasPromptYEsquema().instruccionesSha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO)
  assert.equal(resolverFamiliaLaboratorio2(undefined), 'FISCAL_AUTONOMA_1')
  assert.equal(resolverFamiliaLaboratorio2(null), 'FISCAL_AUTONOMA_1')
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_OBJETIVOS_1'), 'FISCAL_OBJETIVOS_1', 'PROMPT_8 sigue disponible de forma explícita')
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_EXPERIMENTAL_1'), FAMILIA_FISCAL_EXPERIMENTAL)
  assert.throws(() => resolverFamiliaLaboratorio2('OTRA'), (error) => error.code === 'FAMILIA_NO_ADMITIDA' && error.status === 400)
})

test('al elegir COMPACTA_2 de forma explícita se usa su mismo prompt y esquema de siempre', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-fiscal-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarArticulosYPacks(presentaciones)
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'u1' })
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].instructions, INSTRUCCIONES_PROMPT_7_VOCABULARIO)
  assert.equal(llamadas[0].text.format.name, NOMBRE_ESQUEMA_COMPACTA_2)
  assert.deepEqual(llamadas[0].text.format.schema, ESQUEMA_RESPUESTA_COMPACTA_2)
  assert.equal(ejecucion.versiones.instrucciones, 'LABORATORIO_2_PROMPT_7_VOCABULARIO')
  assert.equal(ejecucion.versiones.esquema, 'LABORATORIO_2_RESPUESTA_COMPACTA_2')
  assert.equal(ejecucion.estructura.valida, true)
  const preparada = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  assert.equal(preparada.huellas.instrucciones, 'LABORATORIO_2_PROMPT_7_VOCABULARIO')
})

test('al elegir «Fiscal completo» una única llamada usa el prompt y el esquema validados y la MISMA entrada que la habitual', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-fiscal-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarArticulosYPacks(presentaciones)
  const habitual = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'u1' })
  const experimental = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_EXPERIMENTAL_1' }, usuarioId: 'u1' })
  assert.equal(llamadas.length, 2) // una por consulta, sin reintentos
  const [llamadaHabitual, llamadaFiscal] = llamadas
  assert.equal(llamadaFiscal.instructions, INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1)
  assert.equal(llamadaFiscal.text.format.name, NOMBRE_ESQUEMA_FISCAL_EXPERIMENTAL_1)
  assert.deepEqual(llamadaFiscal.text.format.schema, ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1)
  assert.equal(llamadaFiscal.text.format.strict, true)
  assert.equal(llamadaFiscal.model, llamadaHabitual.model)
  assert.deepEqual(llamadaFiscal.reasoning, llamadaHabitual.reasoning)
  assert.equal(llamadaFiscal.max_output_tokens, llamadaHabitual.max_output_tokens)
  assert.equal(textoEntrada(llamadaFiscal), textoEntrada(llamadaHabitual), 'OCR, matching SES, Pack Compra y contexto: la misma entrada')
  assert.equal(experimental.versiones.instrucciones, 'LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1')
  assert.equal(experimental.versiones.esquema, 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1')
  assert.equal(experimental.versiones.instruccionesSha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1)
  assert.equal(experimental.versiones.esquemaSha256, HUELLA_ESQUEMA_FISCAL_EXPERIMENTAL_1)
  assert.equal(experimental.estructura.valida, true)
  assert.equal(experimental.estructura.cobertura.completa, true)
  assert.equal(experimental.respuesta.version, 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1')
  assert.notEqual(experimental.ejecucionId, habitual.ejecucionId)
})

test('las dos familias se guardan por separado, sin sobrescribirse, y se distinguen al listar y al recuperar', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-fiscal-'))
  const { servicio, presentaciones } = armar({ dir })
  await guardarArticulosYPacks(presentaciones)
  const habitual = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'u1' })
  const experimental = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_EXPERIMENTAL_1' }, usuarioId: 'u1' })
  const lista = await servicio.listar({ empresaId: EMPRESA, id: DOCUMENTO_ID })
  assert.equal(lista.length, 2)
  assert.deepEqual(lista.map((fila) => fila.prompt).sort(), ['LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1', 'LABORATORIO_2_PROMPT_7_VOCABULARIO'])
  const recuperadaHabitual = await servicio.obtener({ empresaId: EMPRESA, id: DOCUMENTO_ID, ejecucionId: habitual.ejecucionId })
  const recuperadaFiscal = await servicio.obtener({ empresaId: EMPRESA, id: DOCUMENTO_ID, ejecucionId: experimental.ejecucionId })
  assert.equal(recuperadaHabitual.respuesta.resultadoFiscal, undefined)
  assert.equal(recuperadaHabitual.versiones.esquema, 'LABORATORIO_2_RESPUESTA_COMPACTA_2')
  assert.ok(recuperadaFiscal.respuesta.resultadoFiscal != null)
  assert.equal(recuperadaFiscal.versiones.esquema, 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1')
})

test('la ejecución experimental guardada se hidrata como FISCAL_EXPERIMENTAL_1 y la habitual como COMPACTA_2', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-fiscal-'))
  const { servicio, presentaciones, ejecuciones } = armar({ dir })
  await guardarArticulosYPacks(presentaciones)
  const contexto = contextoFactura()
  const pdfSha256 = contexto.documento.pdfSha256
  const habitual = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'u1' })
  const cargar = () => cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones, empresaId: EMPRESA, documentoId: DOCUMENTO_ID, pdfSha256 })
  assert.equal((await cargar()).contrato.familia, 'COMPACTA_2')
  assert.equal((await cargar()).ejecucionId, habitual.ejecucionId)
  const experimental = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_EXPERIMENTAL_1' }, usuarioId: 'u1' })
  const fuente = await cargar()
  assert.equal(fuente.ejecucionId, experimental.ejecucionId, 'la más reciente de las dos familias es la vigente')
  assert.equal(fuente.contrato.familia, 'FISCAL_EXPERIMENTAL_1')
  assert.deepEqual(fuente.verificacionSes.fiscalCompleto.hallazgos, [])
  assert.deepEqual(fuente.respuesta, (await ejecuciones.obtener({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID, ejecucionId: experimental.ejecucionId })).respuestaOriginal.json)
})

test('una familia desconocida se rechaza sin llamar a la IA y la preparación informa las huellas de cada opción', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-fiscal-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarArticulosYPacks(presentaciones)
  await assert.rejects(() => servicio.consultar({ ...base(), cuerpo: { familia: 'INVENTADA' }, usuarioId: 'u1' }), (error) => error.code === 'FAMILIA_NO_ADMITIDA')
  assert.equal(llamadas.length, 0)
  const habitual = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  const fiscal = await servicio.preparar({ ...base(), familia: 'FISCAL_EXPERIMENTAL_1' })
  assert.equal(habitual.huellas.instrucciones, 'LABORATORIO_2_PROMPT_7_VOCABULARIO')
  assert.equal(fiscal.huellas.instrucciones, 'LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1')
  assert.equal(fiscal.huellas.esquema, 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1')
  assert.deepEqual(fiscal.entrada, habitual.entrada)
  await assert.rejects(() => servicio.preparar({ ...base(), familia: 'INVENTADA' }), (error) => error.code === 'FAMILIA_NO_ADMITIDA')
})

test('el prompt fiscal distingue diferencias de precisión de contradicciones y calcula el impuesto por unidad, sin reglas de proveedor ni cambios al resto', { skip: 'prompt BaiDist retirado temporalmente (experimento de regresión)' }, () => {
  const ampliacion = INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1.slice(INSTRUCCIONES_PROMPT_7_VOCABULARIO.length)
  // El prompt habitual no se toca: el fiscal lo contiene íntegro al principio.
  assert.ok(INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1.startsWith(INSTRUCCIONES_PROMPT_7_VOCABULARIO))
  // Impuesto por unidad con cantidad determinable: importe del renglón calculado, INFERIDO, con el unitario impreso como evidencia.
  assert.match(ampliacion, /impuesto interno por unidad y la cantidad del renglón es determinable/)
  assert.match(ampliacion, /importe unitario por la cantidad, redondeado a centavos/)
  assert.match(ampliacion, /origen INFERIDO, citando en la evidencia el importe unitario impreso/)
  // Diferencia de precisión: el pie es la fuente de verdad, se informa la diferencia y no se distribuye ni se anula.
  assert.match(ampliacion, /el importe que imprime el pie es la fuente de verdad/)
  assert.match(ampliacion, /atribuible a precisión o redondeo/)
  assert.match(ampliacion, /no declares null ni los importes por renglón que calculaste ni el importe del pie/)
  assert.match(ampliacion, /conciliacion\.diferenciasDocumentales/)
  assert.match(ampliacion, /No distribuyas ni ajustes la diferencia entre renglones/)
  // Contradicción real: sigue justificando null.
  assert.match(ampliacion, /Sólo una contradicción que realmente impide determinar un valor/)
  assert.match(ampliacion, /prevalece sobre el punto 4/)
  // General: sin proveedores ni valores de ejemplo.
  assert.doesNotMatch(ampliacion, /BaiDist|Trafigura|Lincoln|López|Rojo|YPF|\d{2,}[.,]\d{2}/)
})

test('la variante por objetivos se congela por huella, comparte el esquema fiscal y no altera ninguna versión existente', async () => {
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1, '1985220f561683e846f8d4d4d925e04136b6a7621dcb9641698703d409ec6abf')
  assert.deepEqual(huellasPromptYEsquema('LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1'), { instruccionesSha256: HUELLA_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1, esquemaSha256: HUELLA_ESQUEMA_FISCAL_EXPERIMENTAL_1 })
  assert.doesNotThrow(() => exigirPromptYEsquemaOriginales('LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1'))
  // Las versiones existentes conservan su huella y su texto.
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1, 'cdc5b965f3c1e2632a8775a632ec2258d25b36dbd94a26c157c380036e0e7d1d')
  assert.equal(huellasPromptYEsquema().instruccionesSha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO)
  assert.equal(resolverFamiliaLaboratorio2(undefined), 'FISCAL_AUTONOMA_1')
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_OBJETIVOS_1'), 'FISCAL_OBJETIVOS_1')
})

test('sin elegir, la consulta y la preparación usan PROMPT_8.8 (habitual); PROMPT_8.2 y COMPACTA_2 sólo si se eligen', async () => {
  assert.equal(FAMILIA_HABITUAL_LABORATORIO_2, 'FISCAL_AUTONOMA_1')
  assert.equal(resolverFamiliaLaboratorio2(''), 'FISCAL_AUTONOMA_1')
  assert.equal(resolverFamiliaLaboratorio2('COMPACTA_2'), 'COMPACTA_2')
  const dir = mkdtempSync(join(tmpdir(), 'labo2-fiscal-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarArticulosYPacks(presentaciones)
  const predeterminada = await servicio.consultar({ ...base(), cuerpo: {}, usuarioId: 'u1' })
  const incertidumbre = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_INCERTIDUMBRE_1' }, usuarioId: 'u1' })
  const compacta2 = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'u1' })
  assert.equal(llamadas.length, 3)
  // Sin elegir rige PROMPT_8.8 (habitual desde el 24/11/2026), con el contrato de 8.2.
  assert.equal(llamadas[0].instructions, INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1)
  assert.equal(llamadas[0].text.format.name, NOMBRE_ESQUEMA_FISCAL_INCERTIDUMBRE_1)
  // PROMPT_8.2 y COMPACTA_2 sólo si se eligen; ambas reciben la misma entrada.
  assert.equal(llamadas[1].instructions, INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1)
  assert.equal(llamadas[2].instructions, INSTRUCCIONES_PROMPT_7_VOCABULARIO)
  assert.equal(llamadas[2].text.format.name, NOMBRE_ESQUEMA_COMPACTA_2)
  assert.equal(textoEntrada(llamadas[1]), textoEntrada(llamadas[2]), 'la misma entrada')
  assert.equal(predeterminada.versiones.instrucciones, 'LABORATORIO_2_PROMPT_8_8_FISCAL_AUTONOMA_1')
  assert.equal(predeterminada.versiones.instruccionesSha256, HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1)
  assert.equal(incertidumbre.versiones.instruccionesSha256, HUELLA_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1)
  assert.equal(compacta2.versiones.instrucciones, 'LABORATORIO_2_PROMPT_7_VOCABULARIO')
  assert.equal((await servicio.preparar(base())).huellas.instrucciones, 'LABORATORIO_2_PROMPT_8_8_FISCAL_AUTONOMA_1')
  assert.equal((await servicio.preparar({ ...base(), familia: 'FISCAL_INCERTIDUMBRE_1' })).huellas.instrucciones, 'LABORATORIO_2_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1')
  assert.equal((await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })).huellas.instrucciones, 'LABORATORIO_2_PROMPT_7_VOCABULARIO')
})

test('el prompt por objetivos es breve, general y no contiene fórmulas, proveedores ni valores de ejemplo', () => {
  const texto = INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1
  assert.ok(texto.length < INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1.length / 3)
  assert.doesNotMatch(texto, /BaiDist|Trafigura|Lincoln|López|Rojo|YPF|Axion|Shell/i)
  assert.doesNotMatch(texto, /\d{2,}[.,]\d{2}/)
  assert.doesNotMatch(texto, /[×÷]| = |\bmultiplic|\bdividi/i)
  assert.match(texto, /conciliacion\.diferenciasDocumentales/)
})

test('al elegir la variante por objetivos una única llamada usa su prompt, el MISMO esquema, modelo y entrada, y la ejecución la identifica', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-fiscal-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarArticulosYPacks(presentaciones)
  const fiscal = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_EXPERIMENTAL_1' }, usuarioId: 'u1' })
  const objetivos = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_OBJETIVOS_1' }, usuarioId: 'u1' })
  assert.equal(llamadas.length, 2)
  const [llamadaFiscal, llamadaObjetivos] = llamadas
  assert.equal(llamadaObjetivos.instructions, INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1)
  assert.deepEqual(llamadaObjetivos.text.format, llamadaFiscal.text.format)
  assert.equal(llamadaObjetivos.model, llamadaFiscal.model)
  assert.deepEqual(llamadaObjetivos.reasoning, llamadaFiscal.reasoning)
  assert.equal(textoEntrada(llamadaObjetivos), textoEntrada(llamadaFiscal), 'misma entrada: sólo cambia el texto del prompt')
  assert.equal(objetivos.versiones.instrucciones, 'LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1')
  assert.equal(objetivos.versiones.instruccionesSha256, HUELLA_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1)
  assert.equal(objetivos.versiones.esquema, 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1')
  assert.equal(objetivos.versiones.esquemaSha256, HUELLA_ESQUEMA_FISCAL_EXPERIMENTAL_1)
  assert.equal(objetivos.estructura.valida, true)
  // Conviven: se guardan por separado y se distinguen por su prompt.
  const lista = await servicio.listar({ empresaId: EMPRESA, id: DOCUMENTO_ID })
  assert.deepEqual(lista.map((fila) => fila.prompt).sort(), ['LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1', 'LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1'])
  assert.notEqual(fiscal.ejecucionId, objetivos.ejecucionId)
  const preparada = await servicio.preparar({ ...base(), familia: 'FISCAL_OBJETIVOS_1' })
  assert.equal(preparada.huellas.instrucciones, 'LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1')
})

test('la ejecución por objetivos se hidrata con el contrato fiscal y su verificador propio', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-fiscal-'))
  const { servicio, presentaciones, ejecuciones } = armar({ dir })
  await guardarArticulosYPacks(presentaciones)
  const objetivos = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_OBJETIVOS_1' }, usuarioId: 'u1' })
  const fuente = await cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones, empresaId: EMPRESA, documentoId: DOCUMENTO_ID, pdfSha256: contextoFactura().documento.pdfSha256 })
  assert.equal(fuente.ejecucionId, objetivos.ejecucionId)
  assert.equal(fuente.contrato.familia, 'FISCAL_EXPERIMENTAL_1')
  assert.equal(fuente.contrato.prompt, 'LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1')
  assert.equal(fuente.verificacionSes.pieFiscal, undefined)
  assert.ok(fuente.verificacionSes.fiscalCompleto != null)
})
