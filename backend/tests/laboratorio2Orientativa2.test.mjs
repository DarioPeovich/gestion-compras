import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalObjetivos.js'
import { INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalIncertidumbre.js'
import { INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalModalidad.js'
import { INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa.js'
import {
  BLOQUE_ALTERNATIVAS_CANTIDAD_PROMPT_8_6, HUELLA_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2, INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2, VERSION_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2,
} from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa2.js'
import { FAMILIAS_PIE_FISCAL } from '../src/services/laboratorio2HidratacionService.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import {
  FAMILIA_FISCAL_ORIENTATIVA_2, FAMILIA_HABITUAL_LABORATORIO_2, crearLaboratorio2Service, huellasPromptYEsquema, resolverFamiliaLaboratorio2,
} from '../src/services/laboratorio2Service.js'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// PROMPT_8.6 EXPERIMENTAL (familia FISCAL_ORIENTATIVA_2): PROMPT_8.5 con el bloque de alternativasCantidad sustituido por el texto aprobado y nada más. Sin red ni OpenAI real.

const sha = (datos) => createHash('sha256').update(datos).digest('hex')
const PROMPT_8_2 = '723107a37670b03b37d0b1747425f0cf9d09263fd44f9cfa8a3eabda951b27d1'
const ESQUEMA_8_2 = 'e972371019f122e7c4b0a2a48c3dece4d6e934b1cc467aeb4aecc3ae6af01148'
const PROMPT_8_4 = '98ea6c0f32afc4956cd2ebcf56e2e7269f0baf59b6514532d1312497f77770a4'
const PROMPT_8_5 = 'c5f7387c9c16e0c4a9dfc02c72a6aacdc6a94c4eb2149ff251c4b15cc09572bf'
const PROMPT_8_6 = 'c1730897062ccd8e7818dd99316606482543fee8fcbe29588f6a1372b405f143'

const APROBADO = '- alternativasCantidad: null cuando lográs determinar las unidades físicas que se reciben utilizando toda la evidencia disponible y el contexto comercial proporcionado. Si no lográs resolver satisfactoriamente la cantidad física de un renglón ARTICULO, informá las interpretaciones alternativas que consideres válidas, con su cantidadFisica, costoUnitarioFisico y explicacion, conservando los importes documentales. En ese caso, los valores generales del renglón representan tu interpretación más probable y quedan sujetos a confirmación del operador.'

// Bloque que 8.5 heredó de 8.2 (viñeta completa).
const bloqueDe85 = () => {
  const texto = INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1
  const inicio = texto.indexOf('- alternativasCantidad: null cuando podés determinar')
  const finAncla = 'nunca para resolver diferencias de redondeo.'
  return texto.slice(inicio, texto.indexOf(finAncla) + finAncla.length)
}

test('la única diferencia textual entre PROMPT_8.6 y PROMPT_8.5 es la sustitución del bloque de alternativasCantidad por el texto aprobado', () => {
  assert.equal(BLOQUE_ALTERNATIVAS_CANTIDAD_PROMPT_8_6, APROBADO, 'el bloque es el aprobado, carácter por carácter')
  const antiguo = bloqueDe85()
  assert.ok(antiguo.startsWith('- alternativasCantidad: null cuando podés determinar con razonable certeza'))
  assert.ok(antiguo.endsWith('nunca para resolver diferencias de redondeo.'))
  assert.equal(INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1.split(antiguo).length, 2, 'el bloque anterior existe una sola vez en 8.5')
  // Sustituyendo el bloque de 8.5 por el aprobado se obtiene exactamente 8.6, y a la inversa.
  assert.equal(INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1.replace(antiguo, () => APROBADO), INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2)
  assert.equal(INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2.replace(APROBADO, () => antiguo), INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1)
  // Antes y después del bloque el texto es idéntico (comparación por prefijo y sufijo).
  const i = INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1.indexOf(antiguo)
  assert.equal(INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2.slice(0, i), INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1.slice(0, i))
  assert.equal(INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2.slice(i + APROBADO.length), INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1.slice(i + antiguo.length))
  // La orientación comercial de 8.5 sigue intacta.
  assert.ok(INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2.includes('Entre ellos puede venir la modalidad con que el operador anticipa'))
  assert.ok(INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2.includes('la presentación de compra confirmada por el operador: es un dato dado'))
  assert.equal(/nanni|giuseppe|lópez|lopez|lincoln|trafigura|baidist|rojo/i.test(APROBADO), false)
})

test('huellas y versiones: 8.6 es independiente; 8.5, 8.4, 8.2 y 8 no cambian; mismo contrato y no es la habitual', () => {
  assert.equal(VERSION_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2, 'LABORATORIO_2_PROMPT_8_6_FISCAL_ORIENTATIVA_2')
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2, PROMPT_8_6)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2), PROMPT_8_6)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1), PROMPT_8_5)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1), PROMPT_8_4)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1), PROMPT_8_2)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1), '1985220f561683e846f8d4d4d925e04136b6a7621dcb9641698703d409ec6abf')
  assert.equal(sha(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1)), ESQUEMA_8_2)
  assert.deepEqual(huellasPromptYEsquema(VERSION_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2), { instruccionesSha256: PROMPT_8_6, esquemaSha256: ESQUEMA_8_2 })
  assert.deepEqual(huellasPromptYEsquema('LABORATORIO_2_PROMPT_8_5_FISCAL_ORIENTATIVA_1'), { instruccionesSha256: PROMPT_8_5, esquemaSha256: ESQUEMA_8_2 })
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_ORIENTATIVA_2'), FAMILIA_FISCAL_ORIENTATIVA_2)
  assert.equal(resolverFamiliaLaboratorio2(null), 'FISCAL_AUTONOMA_1')
  assert.notEqual(FAMILIA_FISCAL_ORIENTATIVA_2, FAMILIA_HABITUAL_LABORATORIO_2)
  assert.ok(FAMILIAS_PIE_FISCAL.includes('FISCAL_ORIENTATIVA_2'))
})

// ── Servicio: sin red, sin base y con OpenAI simulado ─────────────────────────────────────────────────────────────────────────────────────────
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const PACKS = { 2: '1.000000', 3: '6.000000', 4: '12.000000', 5: '1.000000', 6: '1.000000' }
const REQUERIDOS = [2, 3, 4, 5, 6]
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
          usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }, output_text: JSON.stringify(responder(solicitud)),
        }
      },
    },
    cerrar: async () => {},
  }
  const servicio = crearLaboratorio2Service({
    contextoService, presentacionesService: presentaciones, interpretacionService: interpretacion, crearCliente: () => cliente,
    obtenerConfig: () => ({ apiKey: 'clave-sintetica' }), guardaIA: { ejecutar: async (_ctx, accion) => accion() }, registrarIA: () => {},
    consultaHabilitada: () => true, cargarDatosOcr: async () => null, precios: () => null,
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
const nuevo = (extra = {}) => armar({ dir: mkdtempSync(join(tmpdir(), 'labo2-orientativa2-')), ...extra })
const guardarModo = (servicio, cuerpo) => servicio.guardarModoDocumental({ ...base(), cuerpo })

test('8.6 recibe exactamente la misma entrada que 8.5 y sólo cambia el prompt; sin selección no se prepara ni se consulta', async () => {
  const llamadas = []
  const { servicio, presentaciones } = nuevo({ llamadas })
  await guardarArticulosYPacks(presentaciones)
  const sinSeleccion = await servicio.preparar({ ...base(), familia: 'FISCAL_ORIENTATIVA_2' })
  assert.equal(sinSeleccion.preparada, false)
  await assert.rejects(servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_ORIENTATIVA_2' }, usuarioId: 'u' }), (error) => error.code === 'LABO2_ENTRADA_NO_PREPARADA')
  assert.equal(llamadas.length, 0)
  for (const modo of [{ general: 'UNIDADES' }, { general: 'PACKS' }, { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK', 4: 'PACK', 5: 'UNIDAD', 6: 'UNIDAD' } }]) {
    await guardarModo(servicio, modo)
    const v85 = await servicio.preparar({ ...base(), familia: 'FISCAL_ORIENTATIVA_1' })
    const v86 = await servicio.preparar({ ...base(), familia: 'FISCAL_ORIENTATIVA_2' })
    assert.equal(v86.preparada, true)
    assert.deepEqual(v86.entrada, v85.entrada, `misma entrada que 8.5 (${modo.general})`)
    assert.deepEqual(v86.modoDocumental, v85.modoDocumental)
    assert.equal(v85.huellas.instruccionesSha256, PROMPT_8_5)
    assert.equal(v86.huellas.instruccionesSha256, PROMPT_8_6)
    assert.equal(v86.huellas.esquemaSha256, ESQUEMA_8_2)
  }
})

test('la consulta de 8.6 envía su prompt con el contrato de 8.2; el contexto comercial anterior sigue fuera; vigencia por selección', async () => {
  const llamadas = []
  const { servicio, presentaciones } = nuevo({ llamadas })
  await guardarArticulosYPacks(presentaciones)
  await guardarModo(servicio, { general: 'UNIDADES' })
  await assert.rejects(servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_ORIENTATIVA_2', contextoComercial: { modalidadHabitual: 'PRESENTACIONES' } }, usuarioId: 'u' }), (error) => error.code === 'CONTEXTO_COMERCIAL_NO_ADMITIDO')
  assert.equal(llamadas.length, 0)
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_ORIENTATIVA_2' }, usuarioId: 'u' })
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].instructions, INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2)
  assert.equal(sha(JSON.stringify(llamadas[0].text.format.schema)), ESQUEMA_8_2)
  const texto = llamadas[0].input[0].content.find(({ type }) => type === 'input_text').text
  assert.deepEqual(JSON.parse(texto.slice(texto.indexOf('{'))), ejecucion.entrada)
  assert.equal(ejecucion.versiones.instruccionesSha256, PROMPT_8_6)
  assert.equal(ejecucion.estructura.valida, true)
  const vigente = await servicio.fuenteHidratacion(base())
  assert.equal(vigente.contrato.familia, 'FISCAL_ORIENTATIVA_2')
  assert.equal(vigente.ejecucionId, ejecucion.ejecucionId)
  await guardarModo(servicio, { general: 'PACKS' })
  await assert.rejects(servicio.fuenteHidratacion(base()), /MODALIDAD_CAMBIADA/)
})

test('el mecanismo de incertidumbre se conserva: alternativas verificadas por SES y Review exige elegir; las demás familias no cambian', async () => {
  const { servicio, presentaciones } = nuevo({ responder: () => respuestaValida({ alternativasEn: [3] }) })
  await guardarArticulosYPacks(presentaciones)
  await guardarModo(servicio, { general: 'PACKS' })
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_ORIENTATIVA_2' }, usuarioId: 'u' })
  assert.equal(ejecucion.estructura.valida, true)
  const fuente = await servicio.fuenteHidratacion(base())
  assert.equal(fuente.contrato.familia, 'FISCAL_ORIENTATIVA_2')
  assert.deepEqual(fuente.verificacionSes.alternativas.renglonesConIncertidumbre, [3])
  assert.equal(fuente.verificacionSes.alternativas.consistente, true)
  await assert.rejects(
    servicio.confirmarRevision({ ...base(), usuarioId: 'u', ejecucionId: ejecucion.ejecucionId, cuerpo: { decisiones: {}, proveedorId: null } }),
    (error) => error.code === 'LABO2_CANTIDAD_SIN_ELEGIR' || /Falta elegir la cantidad física/.test(error.message),
  )
  const habitual = await servicio.preparar({ ...base(), familia: 'FISCAL_INCERTIDUMBRE_1' })
  assert.equal(habitual.huellas.instruccionesSha256, PROMPT_8_2)
  assert.ok(habitual.entrada.sugerenciasSES.renglones.every((r) => r.modalidadSugerida === 'PRESENTACION'))
  const confirmada = await servicio.preparar({ ...base(), familia: 'FISCAL_MODALIDAD_1' })
  assert.equal(confirmada.huellas.instruccionesSha256, PROMPT_8_4)
})
