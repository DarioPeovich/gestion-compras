import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { construirEntradaAutonomaLaboratorio2 } from '../src/domain/laboratorioIa/entradaAutonomaLaboratorio2.js'
import { construirEntradaOperativaLaboratorio2 } from '../src/domain/laboratorioIa/contextoComercialLaboratorio2.js'
import { confirmacionDocumental } from '../src/domain/laboratorioIa/modoDocumentalLaboratorio2.js'
import { INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalIncertidumbre.js'
import { INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalModalidad.js'
import { INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa.js'
import { INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2, BLOQUE_ALTERNATIVAS_CANTIDAD_PROMPT_8_6 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa2.js'
import { INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3, INSTRUCCION_COSTO_REFERENCIA_PROMPT_8_7 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa3.js'
import {
  HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1,
} from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonoma.js'
import { FAMILIAS_PIE_FISCAL } from '../src/services/laboratorio2HidratacionService.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import {
  FAMILIA_FISCAL_AUTONOMA, FAMILIA_HABITUAL_LABORATORIO_2, crearLaboratorio2Service, huellasPromptYEsquema, resolverFamiliaLaboratorio2,
} from '../src/services/laboratorio2Service.js'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// PROMPT_8.8 EXPERIMENTAL (familia FISCAL_AUTONOMA_1): PROMPT_8.7 sin ninguna orientación de modalidad documental. Sin red ni OpenAI real.

const sha = (datos) => createHash('sha256').update(datos).digest('hex')
const PROMPT_8_2 = '723107a37670b03b37d0b1747425f0cf9d09263fd44f9cfa8a3eabda951b27d1'
const ESQUEMA_8_2 = 'e972371019f122e7c4b0a2a48c3dece4d6e934b1cc467aeb4aecc3ae6af01148'
const PROMPT_8_4 = '98ea6c0f32afc4956cd2ebcf56e2e7269f0baf59b6514532d1312497f77770a4'
const PROMPT_8_5 = 'c5f7387c9c16e0c4a9dfc02c72a6aacdc6a94c4eb2149ff251c4b15cc09572bf'
const PROMPT_8_6 = 'c1730897062ccd8e7818dd99316606482543fee8fcbe29588f6a1372b405f143'
const PROMPT_8_7 = '0556d3b35349c91766f2e89e4e71a86e90e560d32301415f4f6eeda12b0750a7'
const PROMPT_8_8 = '7caaa4aafdc286f82eeec6def7e673bcf54c8560389fba60aceb8ce31ea38932'

// ── 1. Prompt: 8.7 menos la oración de modalidad, y nada más ───────────────────────────────────────────────────────────────────────────────────
// Oración que 8.5 agregó a 8.2 y que 8.8 elimina (reconstruida desde el texto de 8.5, no de 8.8).
const FIN_FRASE = 'rige lo definido para alternativasCantidad'
const oracionDeModalidad = () => {
  const m85 = INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1
  const inicio = m85.indexOf('. Entre ellos puede venir la modalidad')
  return m85.slice(inicio, m85.indexOf(FIN_FRASE, inicio) + FIN_FRASE.length)
}

test('la única diferencia textual entre PROMPT_8.8 y PROMPT_8.7 es la eliminación de la oración de modalidad; 8.7 y las demás versiones no cambian', () => {
  const oracion = oracionDeModalidad()
  assert.match(oracion, /^\. Entre ellos puede venir la modalidad con que el operador anticipa que se expresan las cantidades impresas de este documento/)
  assert.equal(INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3.split(oracion).length, 2, 'la oración existe una sola vez en 8.7')
  // Quitar la oración de 8.7 da exactamente 8.8, y agregarla a 8.8 da exactamente 8.7.
  assert.equal(INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3.replace(oracion, ''), INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1)
  const ancla = 'apartate de ellos y explicalo)'
  assert.equal(INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1.replace(ancla, () => `${ancla}${oracion}`), INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3)
  // Derivación independiente desde PROMPT_8.2: 8.8 = 8.2 + el bloque aprobado de 8.6 + la viñeta aprobada de 8.7 (y nada de la orientación de 8.5).
  const m82 = INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1
  const inicio = m82.indexOf('- alternativasCantidad: null cuando podés determinar')
  const finAncla = 'nunca para resolver diferencias de redondeo.'
  const bloque82 = m82.slice(inicio, m82.indexOf(finAncla) + finAncla.length)
  const conBloque86 = m82.replace(bloque82, () => BLOQUE_ALTERNATIVAS_CANTIDAD_PROMPT_8_6)
  const esperado = conBloque86.replace('apartate de ellos y explicalo).', () => `apartate de ellos y explicalo).\n${INSTRUCCION_COSTO_REFERENCIA_PROMPT_8_7}`)
  assert.equal(INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, esperado, '8.8 = 8.2 con el bloque de 8.6 y la viñeta de 8.7')
  // Ni rastro de la orientación de modalidad; sí el costo de referencia, el bloque de incertidumbre y el Pack Compra como dato dado.
  assert.equal(INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1.includes('Entre ellos puede venir'), false)
  assert.equal(INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1.includes('UNIDADES_FISICAS, PRESENTACIONES o MIXTO'), false)
  assert.ok(INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1.includes(INSTRUCCION_COSTO_REFERENCIA_PROMPT_8_7))
  assert.ok(INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1.includes(BLOQUE_ALTERNATIVAS_CANTIDAD_PROMPT_8_6))
  assert.ok(INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1.includes('la presentación de compra confirmada por el operador: es un dato dado'))
  assert.equal(INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1.includes('modoFacturacion y unidadesPorPackConfirmadas'), false)
  // Huellas: 8.8 nueva; las anteriores intactas.
  assert.equal(VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, 'LABORATORIO_2_PROMPT_8_8_FISCAL_AUTONOMA_1')
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, PROMPT_8_8)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1), PROMPT_8_8)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3), PROMPT_8_7)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2), PROMPT_8_6)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1), PROMPT_8_5)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1), PROMPT_8_4)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1), PROMPT_8_2)
  // Mismo contrato, familia propia y no habitual.
  assert.equal(sha(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1)), ESQUEMA_8_2)
  assert.deepEqual(huellasPromptYEsquema(VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1), { instruccionesSha256: PROMPT_8_8, esquemaSha256: ESQUEMA_8_2 })
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_AUTONOMA_1'), FAMILIA_FISCAL_AUTONOMA)
  // Desde el 24/11/2026 PROMPT_8.8 es la habitual y predeterminada; PROMPT_8.2 sigue seleccionable de forma explícita.
  assert.equal(FAMILIA_FISCAL_AUTONOMA, FAMILIA_HABITUAL_LABORATORIO_2)
  assert.equal(resolverFamiliaLaboratorio2(null), 'FISCAL_AUTONOMA_1')
  assert.equal(resolverFamiliaLaboratorio2(''), 'FISCAL_AUTONOMA_1')
  assert.equal(resolverFamiliaLaboratorio2(undefined), 'FISCAL_AUTONOMA_1')
  assert.equal(resolverFamiliaLaboratorio2('FISCAL_INCERTIDUMBRE_1'), 'FISCAL_INCERTIDUMBRE_1')
  assert.ok(FAMILIAS_PIE_FISCAL.includes('FISCAL_AUTONOMA_1'))
})

// ── 2. Entrada pura: ninguna orientación de modalidad, ni explícita ni derivada del Pack Compra ──────────────────────────────────────────────
const ARTICULOS_E = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const PACKS_E = { 2: '1.000000', 3: '6.000000', 4: '12.000000', 5: '1.000000', 6: '1.000000' }
const entradaConOrientacion = () => {
  const base = {
    version: 'LABORATORIO_IA_ENTRADA_2',
    confirmadoPorOperador: {
      origen: 'PANTALLA_LABORATORIO_2', documentoId: DOCUMENTO_ID, modoFacturacionGeneral: 'MIXTO',
      renglones: Object.entries(PACKS_E).map(([numeroLinea, pack]) => ({
        numeroLinea: Number(numeroLinea), articuloSesId: ARTICULOS_E[numeroLinea], packCompraConfirmadoRevision: pack,
        ...confirmacionDocumental(Number(pack) > 1 ? 'PACK' : 'UNIDAD', pack),
      })),
    },
    observadoEnDocumento: { comprobante: { numero: '1' }, pie: { apariciones: [] } },
  }
  // La entrada de partida trae TODAS las fuentes posibles de orientación: la derivada del Pack Compra (la que usa la habitual) y la habitual del proveedor.
  const habitual = construirEntradaOperativaLaboratorio2({ entrada: base, datos: null, contexto: { modalidadHabitual: 'PRESENTACIONES', observacion: 'x' } })
  return { ...base, sugerenciasSES: habitual.sugerenciasSES, modalidadHabitualProveedor: { valor: 'PRESENTACIONES' } }
}
const PATRON_ORIENTACION = /sugerenciasSES|modalidadHabitual|modoFacturacionGeneral|UNIDAD_FISICA|PRESENTACION|"modoFacturacion":"|unidadesFisicasPorPresentacion|MODALIDAD_|DERIVADA_DEL_PACKCOMPRA/

test('la entrada autónoma descarta toda orientación de modalidad (la del operador y la derivada del Pack Compra) y conserva el Pack Compra como dato independiente', () => {
  const salida = construirEntradaAutonomaLaboratorio2({ entrada: entradaConOrientacion(), datos: null })
  assert.equal(PATRON_ORIENTACION.test(JSON.stringify(salida)), false, 'ninguna señal de modalidad en la entrada')
  assert.equal(PATRON_ORIENTACION.test(JSON.stringify(entradaConOrientacion())), true, 'control: la entrada de partida sí la traía')
  assert.equal(Object.hasOwn(salida, 'sugerenciasSES'), false)
  assert.equal(Object.hasOwn(salida, 'modalidadHabitualProveedor'), false)
  assert.equal(Object.hasOwn(salida.confirmadoPorOperador, 'modoFacturacionGeneral'), false)
  assert.deepEqual(salida.confirmadoPorOperador.renglones.map((r) => [r.modoFacturacion, r.unidadesPorPackConfirmadas]), Object.keys(PACKS_E).map(() => [null, null]))
  // El Pack Compra, el artículo y el orden siguen intactos.
  assert.deepEqual(salida.confirmadoPorOperador.renglones.map((r) => [r.numeroLinea, r.articuloSesId, r.packCompraConfirmadoRevision]),
    Object.entries(PACKS_E).map(([n, pack]) => [Number(n), ARTICULOS_E[n], pack]))
  // No muta la original y exige renglones.
  const original = entradaConOrientacion()
  const copia = structuredClone(original)
  construirEntradaAutonomaLaboratorio2({ entrada: original, datos: null })
  assert.deepEqual(original, copia)
  assert.throws(() => construirEntradaAutonomaLaboratorio2({ entrada: { ...original, confirmadoPorOperador: { ...original.confirmadoPorOperador, renglones: [] } }, datos: null }), /renglones/)
})

// ── 3. Servicio: sin red, sin base y con OpenAI simulado ─────────────────────────────────────────────────────────────────────────────────────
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
const guardarArticulosYPacks = async (presentaciones, packs = PACKS) => {
  for (const numeroLinea of REQUERIDOS) {
    await presentaciones.guardar({
      ...base(), numeroLinea,
      cuerpo: { articuloSesId: ARTICULOS[numeroLinea], origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null, packCompraConfirmadoRevision: packs[numeroLinea] },
    })
  }
}
const nuevo = (extra = {}) => armar({ dir: mkdtempSync(join(tmpdir(), 'labo2-autonoma-')), ...extra })
const guardarModo = (servicio, cuerpo) => servicio.guardarModoDocumental({ ...base(), cuerpo })
const preparar = (servicio, familia) => servicio.preparar({ ...base(), familia })
// Rutas hoja que difieren entre dos estructuras JSON.
const rutasDistintas = (a, b, ruta = '') => {
  if (JSON.stringify(a) === JSON.stringify(b)) return []
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return [ruta || '/']
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((clave) => rutasDistintas(a[clave], b[clave], `${ruta}/${clave}`))
}

test('8.8 se prepara SIN modalidad confirmada (no pide ni lee el archivo de modalidad) y la entrada no lleva orientación alguna, ni siquiera derivada del Pack Compra', async () => {
  const { servicio, presentaciones } = nuevo()
  await guardarArticulosYPacks(presentaciones)
  // Sin ninguna modalidad guardada: 8.7 no se puede preparar; 8.8 sí.
  const v87SinModo = await preparar(servicio, 'FISCAL_ORIENTATIVA_3')
  assert.equal(v87SinModo.preparada, false)
  assert.deepEqual(v87SinModo.problemas.map((p) => p.codigo), ['MODO_DOCUMENTAL_PENDIENTE'])
  const v88 = await preparar(servicio, 'FISCAL_AUTONOMA_1')
  assert.equal(v88.preparada, true)
  assert.deepEqual(v88.problemas, [])
  assert.equal(v88.modoDocumental, null, 'no hay modalidad en esta variante')
  assert.equal(v88.huellas.instruccionesSha256, PROMPT_8_8)
  assert.equal(v88.huellas.esquemaSha256, ESQUEMA_8_2)
  // El Pack Compra de 6 y 12 NO se convierte en sugerencia de presentación.
  assert.equal(PATRON_ORIENTACION.test(JSON.stringify(v88.entrada)), false)
  assert.deepEqual(v88.entrada.confirmadoPorOperador.renglones.map((r) => [r.numeroLinea, r.modoFacturacion, r.unidadesPorPackConfirmadas, r.packCompraConfirmadoRevision]),
    REQUERIDOS.map((n) => [n, null, null, PACKS[n]]))
  // Sigue exigiendo lo demás: sin Pack Compra confirmado no se prepara.
  const vacio = nuevo()
  const sinPack = await preparar(vacio.servicio, 'FISCAL_AUTONOMA_1')
  assert.equal(sinPack.preparada, false)
  assert.ok(sinPack.problemas.every((p) => p.codigo !== 'MODO_DOCUMENTAL_PENDIENTE'))
})

test('la entrada de 8.8 difiere de la de 8.7 ÚNICAMENTE en la ausencia de sugerenciasSES (la orientación); el costo de referencia y todo lo demás coinciden, para UNIDADES, PACKS y MIXTO', async () => {
  const { servicio, presentaciones } = nuevo()
  await guardarArticulosYPacks(presentaciones)
  const v88 = await preparar(servicio, 'FISCAL_AUTONOMA_1')
  for (const modo of [{ general: 'UNIDADES' }, { general: 'PACKS' }, { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK', 4: 'PACK', 5: 'UNIDAD', 6: 'UNIDAD' } }]) {
    await guardarModo(servicio, modo)
    const v87 = await preparar(servicio, 'FISCAL_ORIENTATIVA_3')
    assert.equal(v87.preparada, true)
    assert.deepEqual(rutasDistintas(v87.entrada, v88.entrada), ['/sugerenciasSES'], `sólo la orientación (${modo.general})`)
    const sinOrientacion = structuredClone(v87.entrada)
    delete sinOrientacion.sugerenciasSES
    assert.deepEqual(sinOrientacion, v88.entrada, 'idéntica salvo la orientación')
    // El costo de referencia viaja igual que en 8.7 (ficha viva) y 8.8 no depende de la modalidad guardada.
    const recibidos = Object.fromEntries(v88.entrada.conocidoPorSes.articulosPorRenglon.map((r) => [r.numeroLinea, r.maestro?.precioCostoUnitarioReferenciaSes ?? null]))
    assert.deepEqual(recibidos, { 1: null, 2: '2818', 3: '1075.5', 4: '2411.73', 5: null, 6: '1101' })
    assert.deepEqual((await preparar(servicio, 'FISCAL_AUTONOMA_1')).entrada, v88.entrada, `guardar ${modo.general} no altera la entrada de 8.8`)
  }
  assert.equal(JSON.stringify(v88.entrada).includes('666666'), false, 'el costo de proveedor nunca viaja')
})

test('las demás familias no cambian: 8.7 conserva su orientación y costo, 8.5 y 8.4 su modalidad, y 8.2 sus sugerencias; ninguna recibe el efecto de 8.8', async () => {
  const { servicio, presentaciones } = nuevo()
  await guardarArticulosYPacks(presentaciones)
  await guardarModo(servicio, { general: 'UNIDADES' })
  const v87 = await preparar(servicio, 'FISCAL_ORIENTATIVA_3')
  assert.equal(v87.entrada.sugerenciasSES.modalidadHabitualProveedor.valor, 'UNIDADES_FISICAS')
  assert.equal(v87.entrada.conocidoPorSes.articulosPorRenglon.find((r) => r.numeroLinea === 2).maestro.precioCostoUnitarioReferenciaSes, '2818')
  assert.equal(v87.huellas.instruccionesSha256, PROMPT_8_7)
  const v85 = await preparar(servicio, 'FISCAL_ORIENTATIVA_1')
  assert.equal(v85.huellas.instruccionesSha256, PROMPT_8_5)
  assert.equal(JSON.stringify(v85.entrada).includes('precioCostoUnitarioReferenciaSes'), false)
  const v84 = await preparar(servicio, 'FISCAL_MODALIDAD_1')
  assert.equal(v84.huellas.instruccionesSha256, PROMPT_8_4)
  assert.deepEqual(v84.entrada.confirmadoPorOperador.renglones.map((r) => r.modoFacturacion), REQUERIDOS.map(() => 'UNIDAD'))
  const habitual = await preparar(servicio, 'FISCAL_INCERTIDUMBRE_1') // PROMPT_8.2, que ya no es la predeterminada pero conserva su entrada
  assert.equal(habitual.huellas.instruccionesSha256, PROMPT_8_2)
  assert.ok(habitual.entrada.sugerenciasSES.renglones.every((r) => r.modalidadSugerida === 'PRESENTACION'))
  assert.equal(JSON.stringify(habitual.entrada).includes('precioCostoUnitarioReferenciaSes'), false)
})

test('la consulta de 8.8 envía su prompt, el contrato de 8.2 y exactamente la entrada sin orientación; rechaza el contexto comercial; la modalidad guardada no la invalida', async () => {
  const llamadas = []
  const { servicio, presentaciones } = nuevo({ llamadas })
  await guardarArticulosYPacks(presentaciones)
  await assert.rejects(servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_AUTONOMA_1', contextoComercial: { modalidadHabitual: 'PRESENTACIONES' } }, usuarioId: 'u' }), (error) => error.code === 'CONTEXTO_COMERCIAL_NO_ADMITIDO')
  assert.equal(llamadas.length, 0)
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_AUTONOMA_1' }, usuarioId: 'u' })
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].instructions, INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1)
  assert.equal(llamadas[0].model, 'gpt-6.1-terra')
  assert.equal(sha(JSON.stringify(llamadas[0].text.format.schema)), ESQUEMA_8_2)
  const texto = llamadas[0].input[0].content.find(({ type }) => type === 'input_text').text
  const enviada = JSON.parse(texto.slice(texto.indexOf('{')))
  assert.deepEqual(enviada, ejecucion.entrada, 'lo enviado es lo guardado')
  assert.equal(PATRON_ORIENTACION.test(texto), false, 'el texto enviado a Terra no contiene orientación de modalidad')
  assert.equal(enviada.conocidoPorSes.articulosPorRenglon.find((r) => r.numeroLinea === 3).maestro.precioCostoUnitarioReferenciaSes, '1075.5')
  assert.equal(Object.hasOwn(ejecucion, 'modoDocumental'), false)
  assert.equal(ejecucion.versiones.instruccionesSha256, PROMPT_8_8)
  assert.equal(ejecucion.estructura.valida, true)
  const vigente = await servicio.fuenteHidratacion(base())
  assert.equal(vigente.contrato.familia, 'FISCAL_AUTONOMA_1')
  assert.equal(vigente.ejecucionId, ejecucion.ejecucionId)
  // Guardar una modalidad después no la desactualiza: esta interpretación nunca la usó.
  await guardarModo(servicio, { general: 'PACKS' })
  assert.equal((await servicio.fuenteHidratacion(base())).ejecucionId, ejecucion.ejecucionId)
})

test('el mecanismo de incertidumbre y las verificaciones SES no cambian en 8.8: alternativas verificadas y Review exige elegir', async () => {
  const { servicio, presentaciones } = nuevo({ responder: () => respuestaValida({ alternativasEn: [3] }) })
  await guardarArticulosYPacks(presentaciones)
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'FISCAL_AUTONOMA_1' }, usuarioId: 'u' })
  const fuente = await servicio.fuenteHidratacion(base())
  assert.equal(fuente.contrato.familia, 'FISCAL_AUTONOMA_1')
  assert.deepEqual(fuente.verificacionSes.alternativas.renglonesConIncertidumbre, [3])
  assert.equal(fuente.verificacionSes.alternativas.consistente, true)
  await assert.rejects(
    servicio.confirmarRevision({ ...base(), usuarioId: 'u', ejecucionId: ejecucion.ejecucionId, cuerpo: { decisiones: {}, proveedorId: null } }),
    (error) => error.code === 'LABO2_CANTIDAD_SIN_ELEGIR' || /Falta elegir la cantidad física/.test(error.message),
  )
})

// ── 4. PROMPT_8.8 es la habitual (24/11/2026): sin elegir familia, la preparación y la consulta la usan ───────────────────────────────────────────
test('sin elegir familia la preparación y la consulta usan PROMPT_8.8 (habitual): sin modalidad, con costo de referencia, y el contexto comercial sigue rechazado', async () => {
  const llamadas = []
  const { servicio, presentaciones } = nuevo({ llamadas })
  await guardarArticulosYPacks(presentaciones)
  // Sin ninguna modalidad guardada ni pedida.
  const preparada = await preparar(servicio, undefined)
  assert.equal(preparada.preparada, true)
  assert.equal(preparada.modoDocumental, null)
  assert.equal(preparada.huellas.instruccionesSha256, PROMPT_8_8)
  assert.deepEqual(preparada.entrada, (await preparar(servicio, 'FISCAL_AUTONOMA_1')).entrada, 'sin familia es exactamente la entrada de 8.8')
  assert.equal(PATRON_ORIENTACION.test(JSON.stringify(preparada.entrada)), false)
  assert.equal(preparada.entrada.conocidoPorSes.articulosPorRenglon.find((r) => r.numeroLinea === 2).maestro.precioCostoUnitarioReferenciaSes, '2818')
  // La consulta sin familia (como la envía la pantalla habitual, que además envía la familia explícita) ejecuta PROMPT_8.8 con el contrato de 8.2.
  await assert.rejects(servicio.consultar({ ...base(), cuerpo: { contextoComercial: { modalidadHabitual: 'PRESENTACIONES' } }, usuarioId: 'u' }), (error) => error.code === 'CONTEXTO_COMERCIAL_NO_ADMITIDO')
  assert.equal(llamadas.length, 0)
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: {}, usuarioId: 'u' })
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].instructions, INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1)
  assert.equal(sha(JSON.stringify(llamadas[0].text.format.schema)), ESQUEMA_8_2)
  assert.equal(ejecucion.versiones.instruccionesSha256, PROMPT_8_8)
  assert.equal(Object.hasOwn(ejecucion, 'modoDocumental'), false)
  assert.equal((await servicio.fuenteHidratacion(base())).contrato.familia, 'FISCAL_AUTONOMA_1')
  // Las anteriores siguen seleccionables y la habitual no las reemplaza ni las invalida.
  for (const familia of ['FISCAL_INCERTIDUMBRE_1', 'FISCAL_OBJETIVOS_1', 'COMPACTA_2']) assert.equal(resolverFamiliaLaboratorio2(familia), familia)
})
