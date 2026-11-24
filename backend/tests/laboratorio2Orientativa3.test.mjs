import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { maestroDesdeFicha } from '../src/domain/laboratorioIa/entradaInterpretacionIntegral.js'
import { INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalIncertidumbre.js'
import { INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalModalidad.js'
import { INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa.js'
import { INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa2.js'
import {
  HUELLA_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3, INSTRUCCION_COSTO_REFERENCIA_PROMPT_8_7, INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3, VERSION_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3,
} from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa3.js'
import { FAMILIAS_PIE_FISCAL } from '../src/services/laboratorio2HidratacionService.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import {
  FAMILIA_FISCAL_ORIENTATIVA_3, FAMILIA_HABITUAL_LABORATORIO_2, crearLaboratorio2Service, huellasPromptYEsquema, resolverFamiliaLaboratorio2,
} from '../src/services/laboratorio2Service.js'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// PROMPT_8.7 EXPERIMENTAL (familia FISCAL_ORIENTATIVA_3): PROMPT_8.6 + el precio de costo unitario de referencia de SES (ficha viva de WinDev/HFSQL) y una instrucción. Sin red ni OpenAI real.

const sha = (datos) => createHash('sha256').update(datos).digest('hex')
const PROMPT_8_2 = '723107a37670b03b37d0b1747425f0cf9d09263fd44f9cfa8a3eabda951b27d1'
const ESQUEMA_8_2 = 'e972371019f122e7c4b0a2a48c3dece4d6e934b1cc467aeb4aecc3ae6af01148'
const PROMPT_8_4 = '98ea6c0f32afc4956cd2ebcf56e2e7269f0baf59b6514532d1312497f77770a4'
const PROMPT_8_5 = 'c5f7387c9c16e0c4a9dfc02c72a6aacdc6a94c4eb2149ff251c4b15cc09572bf'
const PROMPT_8_6 = 'c1730897062ccd8e7818dd99316606482543fee8fcbe29588f6a1372b405f143'
const PROMPT_8_7 = '0556d3b35349c91766f2e89e4e71a86e90e560d32301415f4f6eeda12b0750a7'
const APROBADA = '- El precio de costo unitario de referencia de SES, cuando está disponible, puede ayudarte a discernir incertidumbres sobre la cantidad física recibida. Es información orientativa y no condiciona el costo que debés interpretar del documento.'

test('la única diferencia textual entre PROMPT_8.7 y PROMPT_8.6 es la instrucción aprobada; las demás versiones no cambian', () => {
  assert.equal(INSTRUCCION_COSTO_REFERENCIA_PROMPT_8_7, APROBADA)
  assert.equal(INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3.split(APROBADA).length, 2)
  // Quitando la instrucción (y su salto de línea) se recupera exactamente PROMPT_8.6; y agregándola a 8.6 se obtiene exactamente 8.7.
  assert.equal(INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3.replace(`\n${APROBADA}`, ''), INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2)
  const ancla = 'rige lo definido para alternativasCantidad.'
  assert.equal(INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2.replace(ancla, () => `${ancla}\n${APROBADA}`), INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3)
  // El bloque de incertidumbre de 8.6 queda intacto.
  assert.ok(INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3.includes('- alternativasCantidad: null cuando lográs determinar las unidades físicas que se reciben utilizando toda la evidencia disponible y el contexto comercial proporcionado.'))
  // Sin fórmulas, porcentajes, tolerancias ni procedimientos de comparación en lo agregado.
  assert.equal(/%|toleranc|comparar|compará|dividir|multiplic|fórmula|relación|ratio/i.test(APROBADA), false)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3), PROMPT_8_7)
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3, PROMPT_8_7)
  assert.equal(VERSION_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3, 'LABORATORIO_2_PROMPT_8_7_FISCAL_ORIENTATIVA_3')
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2), PROMPT_8_6)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1), PROMPT_8_5)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1), PROMPT_8_4)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1), PROMPT_8_2)
  assert.equal(sha(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1)), ESQUEMA_8_2)
  assert.deepEqual(huellasPromptYEsquema(VERSION_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3), { instruccionesSha256: PROMPT_8_7, esquemaSha256: ESQUEMA_8_2 })
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_ORIENTATIVA_3'), FAMILIA_FISCAL_ORIENTATIVA_3)
  assert.notEqual(FAMILIA_FISCAL_ORIENTATIVA_3, FAMILIA_HABITUAL_LABORATORIO_2)
  assert.ok(FAMILIAS_PIE_FISCAL.includes('FISCAL_ORIENTATIVA_3'))
})

test('maestroDesdeFicha: el costo de referencia sólo se agrega cuando se pide; por omisión nunca viaja', () => {
  const ficha = { ...fichaWinDev(7), precio_costo: 2818.5, precio_costo_proveedor: 123 }
  const sin = maestroDesdeFicha(ficha)
  assert.equal(Object.hasOwn(sin, 'precioCostoUnitarioReferenciaSes'), false)
  assert.equal(JSON.stringify(sin).includes('2818'), false)
  const con = maestroDesdeFicha(ficha, { incluirCostoReferencia: true })
  assert.equal(con.precioCostoUnitarioReferenciaSes, '2818.5')
  assert.deepEqual({ ...con, precioCostoUnitarioReferenciaSes: undefined }, { ...sin, precioCostoUnitarioReferenciaSes: undefined }, 'el resto del maestro no cambia')
  // Costo no disponible (0, vacío o ficha ausente): null, sin inventar.
  assert.equal(maestroDesdeFicha({ ...ficha, precio_costo: 0 }, { incluirCostoReferencia: true }).precioCostoUnitarioReferenciaSes, null)
  assert.equal(maestroDesdeFicha({ ...ficha, precio_costo: null }, { incluirCostoReferencia: true }).precioCostoUnitarioReferenciaSes, null)
  assert.deepEqual(maestroDesdeFicha(null, { incluirCostoReferencia: true }), { procedencia: 'MAESTRO_SES', disponible: false })
  // El precio_costo_proveedor y las utilidades no viajan nunca.
  assert.equal(JSON.stringify(con).includes('123'), false)
})

// ── Servicio: sin red, sin base y con OpenAI simulado ─────────────────────────────────────────────────────────────────────────────────────────
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const PACKS = { 2: '1.000000', 3: '6.000000', 4: '12.000000', 5: '1.000000', 6: '1.000000' }
const REQUERIDOS = [2, 3, 4, 5, 6]
// Costos de la ficha viva de WinDev (HFSQL) por artículo; el artículo 12629 sin costo disponible.
const COSTOS_HFSQL = { 7703: 2818, 7705: 1075.5, 7693: 2411.73, 12629: 0, 7706: 1101 }
// db de sólo lectura: cualquier otra tabla (por ejemplo el caché de artículos de PostgreSQL) lanza.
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
    fetchImpl: async (url) => {
      const articuloId = Number(String(url).split('/').pop())
      return { ok: true, json: async () => [{ ...fichaWinDev(articuloId), pack_compra: 12, precio_costo: COSTOS_HFSQL[articuloId] ?? 0, precio_costo_proveedor: 666666.66 }] }
    },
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
const nuevo = (extra = {}) => armar({ dir: mkdtempSync(join(tmpdir(), 'labo2-orientativa3-')), ...extra })
const guardarModo = (servicio, cuerpo) => servicio.guardarModoDocumental({ ...base(), cuerpo })
const preparar = (servicio, familia) => servicio.preparar({ ...base(), familia })
const sinCosto = (entrada) => {
  const copia = structuredClone(entrada)
  for (const r of copia.conocidoPorSes.articulosPorRenglon) if (r.maestro) delete r.maestro.precioCostoUnitarioReferenciaSes
  return copia
}

test('8.7 envía el costo de la ficha viva de HFSQL por renglón (no el caché PostgreSQL) y es la ÚNICA diferencia de la entrada respecto de 8.6 y 8.5', async () => {
  const { servicio, presentaciones } = nuevo()
  await guardarArticulosYPacks(presentaciones)
  for (const modo of [{ general: 'UNIDADES' }, { general: 'PACKS' }, { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK', 4: 'PACK', 5: 'UNIDAD', 6: 'UNIDAD' } }]) {
    await guardarModo(servicio, modo)
    const v85 = await preparar(servicio, 'FISCAL_ORIENTATIVA_1')
    const v86 = await preparar(servicio, 'FISCAL_ORIENTATIVA_2')
    const v87 = await preparar(servicio, 'FISCAL_ORIENTATIVA_3')
    assert.equal(v87.preparada, true)
    // Costos recibidos = costos de la ficha de WinDev (el db de este test lanza ante cualquier acceso al caché de PostgreSQL).
    const recibidos = Object.fromEntries(v87.entrada.conocidoPorSes.articulosPorRenglon.map((r) => [r.numeroLinea, r.maestro?.precioCostoUnitarioReferenciaSes ?? null]))
    assert.deepEqual(recibidos, { 1: null, 2: '2818', 3: '1075.5', 4: '2411.73', 5: null, 6: '1101' })
    for (const n of REQUERIDOS) {
      const articulo = ARTICULOS[n]
      const esperado = COSTOS_HFSQL[articulo] > 0 ? String(COSTOS_HFSQL[articulo]) : null
      assert.equal(recibidos[n], esperado, `renglón ${n}`)
    }
    // Todo lo demás de la entrada es idéntico al de 8.6 y 8.5.
    assert.deepEqual(sinCosto(v87.entrada), v86.entrada)
    assert.deepEqual(sinCosto(v87.entrada), v85.entrada)
    assert.equal(v86.entrada.conocidoPorSes.articulosPorRenglon.some((r) => r.maestro && Object.hasOwn(r.maestro, 'precioCostoUnitarioReferenciaSes')), false)
    assert.equal(JSON.stringify(v86.entrada).includes('666666'), false, 'el costo del proveedor nunca viaja')
    assert.equal(JSON.stringify(v87.entrada).includes('666666'), false)
    assert.equal(v87.huellas.instruccionesSha256, PROMPT_8_7)
    assert.equal(v87.huellas.esquemaSha256, ESQUEMA_8_2)
  }
})

test('las demás familias no reciben nunca el costo: habitual 8.2, 8.4, 8.5 y 8.6 siguen sin él', async () => {
  const { servicio, presentaciones } = nuevo()
  await guardarArticulosYPacks(presentaciones)
  await guardarModo(servicio, { general: 'UNIDADES' })
  for (const familia of ['FISCAL_INCERTIDUMBRE_1', 'FISCAL_MODALIDAD_1', 'FISCAL_ORIENTATIVA_1', 'FISCAL_ORIENTATIVA_2']) {
    const preparada = await preparar(servicio, familia)
    assert.equal(preparada.preparada, true, String(familia))
    const texto = JSON.stringify(preparada.entrada)
    assert.equal(texto.includes('precioCostoUnitarioReferenciaSes'), false, String(familia))
    assert.equal(texto.includes('2818'), false, String(familia))
  }
  assert.equal((await preparar(servicio, 'FISCAL_INCERTIDUMBRE_1')).huellas.instruccionesSha256, PROMPT_8_2)
})

test('la consulta de 8.7 envía su prompt, el contrato de 8.2 y exactamente la entrada con el costo; sin selección de modalidad no se consulta', async () => {
  const llamadas = []
  const { servicio, presentaciones } = nuevo({ llamadas })
  await guardarArticulosYPacks(presentaciones)
  await assert.rejects(servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_ORIENTATIVA_3' }, usuarioId: 'u' }), (error) => error.code === 'LABO2_ENTRADA_NO_PREPARADA')
  assert.equal(llamadas.length, 0)
  await guardarModo(servicio, { general: 'UNIDADES' })
  await assert.rejects(servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_ORIENTATIVA_3', contextoComercial: { modalidadHabitual: 'PRESENTACIONES' } }, usuarioId: 'u' }), (error) => error.code === 'CONTEXTO_COMERCIAL_NO_ADMITIDO')
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_ORIENTATIVA_3' }, usuarioId: 'u' })
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].instructions, INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3)
  assert.equal(sha(JSON.stringify(llamadas[0].text.format.schema)), ESQUEMA_8_2)
  const texto = llamadas[0].input[0].content.find(({ type }) => type === 'input_text').text
  const enviada = JSON.parse(texto.slice(texto.indexOf('{')))
  assert.deepEqual(enviada, ejecucion.entrada, 'lo enviado es lo guardado')
  assert.equal(enviada.conocidoPorSes.articulosPorRenglon.find((r) => r.numeroLinea === 2).maestro.precioCostoUnitarioReferenciaSes, '2818')
  assert.equal(ejecucion.versiones.instruccionesSha256, PROMPT_8_7)
  assert.equal(ejecucion.estructura.valida, true)
  const vigente = await servicio.fuenteHidratacion(base())
  assert.equal(vigente.contrato.familia, 'FISCAL_ORIENTATIVA_3')
  await guardarModo(servicio, { general: 'PACKS' })
  await assert.rejects(servicio.fuenteHidratacion(base()), /MODALIDAD_CAMBIADA/)
})

test('el mecanismo de incertidumbre y las verificaciones SES no cambian en 8.7', async () => {
  const { servicio, presentaciones } = nuevo({ responder: () => respuestaValida({ alternativasEn: [3] }) })
  await guardarArticulosYPacks(presentaciones)
  await guardarModo(servicio, { general: 'PACKS' })
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_ORIENTATIVA_3' }, usuarioId: 'u' })
  const fuente = await servicio.fuenteHidratacion(base())
  assert.equal(fuente.contrato.familia, 'FISCAL_ORIENTATIVA_3')
  assert.deepEqual(fuente.verificacionSes.alternativas.renglonesConIncertidumbre, [3])
  assert.equal(fuente.verificacionSes.alternativas.consistente, true)
  await assert.rejects(
    servicio.confirmarRevision({ ...base(), usuarioId: 'u', ejecucionId: ejecucion.ejecucionId, cuerpo: { decisiones: {}, proveedorId: null } }),
    (error) => error.code === 'LABO2_CANTIDAD_SIN_ELEGIR' || /Falta elegir la cantidad física/.test(error.message),
  )
})
