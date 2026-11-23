import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  MODOS_GENERALES, confirmacionDocumental, modoDesdePackCompra, modoGeneralDerivado, resolverModosPorRenglon, validarModoDocumental,
} from '../src/domain/laboratorioIa/modoDocumentalLaboratorio2.js'
import {
  AMPLIACION_PROMPT_3, AMPLIACION_PROMPT_5, INSTRUCCIONES_PROMPT_3, INSTRUCCIONES_PROMPT_5, INSTRUCCIONES_PROMPT_6, PROMPTS_LABORATORIO_2, PROMPT_ACTIVO_LABORATORIO_2,
} from '../src/domain/laboratorioIa/promptsLaboratorio2.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { INSTRUCCIONES_PROMPT_7_VOCABULARIO } from '../src/domain/laboratorioIa/promptsLaboratorio2Vocabulario.js'
import { HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_3, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5, crearLaboratorio2Service } from '../src/services/laboratorio2Service.js'
import { ARCHIVO_MODO_DOCUMENTAL_LABORATORIO_2, crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// Laboratorio 2: confirmación del modo de facturación documental (UNIDADES / PACKS / MIXTO). Sin base, sin red y sin OpenAI.

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const PACKS = { 2: '1.000000', 3: '6.000000', 4: '12.000000', 5: '1.000000', 6: '1.000000' }
const dbSoloLectura = () => new Proxy({}, {
  get: (_, tabla) => {
    if (tabla !== 'compras_proveedores') throw new Error(`acceso no permitido: ${String(tabla)}`)
    return { findUnique: async () => ({ hfsql_proveedores_id: 555 }) }
  },
})
const base = () => ({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA, windevApiUrl: 'http://windev.test' })

const armar = ({ dir, llamadas = [], contexto = contextoFactura }) => {
  const contextoService = { obtenerContexto: async () => contexto(), leerPdfOriginal: async () => pdfFactura() }
  const presentaciones = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => dir, ahora: () => new Date('2026-11-12T12:00:00.000Z') })
  const interpretacion = crearLaboratorioIaInterpretacionService({
    contextoService,
    crearCliente: () => { throw new Error('el servicio de la Etapa 2 no debe consultar a la IA') },
    obtenerConfig: () => { throw new Error('sin configuración') },
    fetchImpl: async (url) => ({ ok: true, json: async () => [{ ...fichaWinDev(Number(String(url).split('/').pop())), pack_compra: 12 }] }),
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir }),
  })
  const cliente = {
    responses: {
      create: async (solicitud) => {
        llamadas.push(solicitud)
        return {
          id: 'resp_sintetica', status: 'completed', model: 'gpt-6-astra',
          usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
          output_text: JSON.stringify({
            version: 'LABORATORIO_2_RESPUESTA_COMPACTA_2',
            renglones: [[1, null], ...Object.entries(ARTICULOS)].map(([numeroLinea, articuloSesId]) => ({
              numeroLinea: Number(numeroLinea), articuloSesId, cantidadFisica: '10', costoUnitarioFisico: '1.00', netoLinea: '10.00', impuestoInterno: null, importesDocumentales: [], explicacion: 'x', incertidumbres: [],
            })),
            pieFiscal: { totalImpreso: null, origenTotal: 'INCIERTO', conceptos: [], incertidumbres: [] },
            observaciones: [],
          }),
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
  for (const numeroLinea of Object.keys(ARTICULOS).map(Number)) {
    await presentaciones.guardar({
      ...base(), numeroLinea,
      cuerpo: { articuloSesId: ARTICULOS[numeroLinea], origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null, packCompraConfirmadoRevision: packs[numeroLinea] },
    })
  }
}
const renglonesEntrada = (preparada) => preparada.entrada.confirmadoPorOperador.renglones
const REQUERIDOS = [2, 3, 4, 5, 6]

// ───────── lógica pura ─────────
test('validación: sin valor predeterminado, sólo UNIDADES, PACKS o MIXTO; MIXTO sólo admite UNIDAD o PACK en renglones requeridos', () => {
  assert.deepEqual(MODOS_GENERALES, ['UNIDADES', 'PACKS', 'MIXTO'])
  for (const invalido of [null, undefined, [], 'UNIDADES', {}, { general: null }, { general: 'unidades' }, { general: 'AMBOS' }]) {
    assert.ok(validarModoDocumental(invalido, REQUERIDOS).error, JSON.stringify(invalido))
  }
  assert.ok(validarModoDocumental({ general: 'UNIDADES', otro: 1 }, REQUERIDOS).error, 'campos extra')
  assert.ok(validarModoDocumental({ general: 'UNIDADES', renglones: { 2: 'PACK' } }, REQUERIDOS).error, 'el detalle por renglón sólo existe en MIXTO')
  assert.ok(validarModoDocumental({ general: 'MIXTO', renglones: { 1: 'UNIDAD' } }, REQUERIDOS).error, 'el renglón 1 no requiere modo')
  assert.ok(validarModoDocumental({ general: 'MIXTO', renglones: { 2: 'UNIDADES' } }, REQUERIDOS).error, 'valor por renglón inválido')
  assert.ok(validarModoDocumental({ general: 'MIXTO', renglones: { '02': 'UNIDAD' } }, REQUERIDOS).error, 'clave no canónica')
  assert.deepEqual(validarModoDocumental({ general: 'UNIDADES' }, REQUERIDOS), { modo: { general: 'UNIDADES', renglones: {} } })
  assert.deepEqual(validarModoDocumental({ general: 'PACKS', renglones: {} }, REQUERIDOS), { modo: { general: 'PACKS', renglones: {} } })
  assert.deepEqual(validarModoDocumental({ general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK' } }, REQUERIDOS), { modo: { general: 'MIXTO', renglones: { 2: 'UNIDAD', 3: 'PACK' } } })
  assert.deepEqual(validarModoDocumental({ general: 'MIXTO' }, REQUERIDOS), { modo: { general: 'MIXTO', renglones: {} } })
})

test('resolución: la selección general se convierte en UNIDAD / PACK concretos por renglón; lo no definido queda pendiente', () => {
  assert.equal(resolverModosPorRenglon(null, REQUERIDOS).pendientes[0].codigo, 'MODO_DOCUMENTAL_PENDIENTE')
  assert.deepEqual([...resolverModosPorRenglon({ general: 'UNIDADES', renglones: {} }, REQUERIDOS).modos.values()], REQUERIDOS.map(() => 'UNIDAD'))
  assert.deepEqual([...resolverModosPorRenglon({ general: 'PACKS', renglones: {} }, REQUERIDOS).modos.values()], REQUERIDOS.map(() => 'PACK'))
  const mixto = resolverModosPorRenglon({ general: 'MIXTO', renglones: { 2: 'UNIDAD', 4: 'PACK' } }, REQUERIDOS)
  assert.deepEqual([...mixto.modos], [[2, 'UNIDAD'], [4, 'PACK']])
  assert.deepEqual(mixto.pendientes.map(({ numeroLinea }) => numeroLinea), [3, 5, 6])
  // Un detalle viejo de MIXTO no se filtra a UNIDADES / PACKS.
  assert.deepEqual([...resolverModosPorRenglon({ general: 'UNIDADES', renglones: { 2: 'PACK' } }, REQUERIDOS).modos.values()], REQUERIDOS.map(() => 'UNIDAD'))
})

test('confirmación por renglón sin contradicciones: UNIDAD no lleva unidades por pack; PACK lleva las del Pack Compra', () => {
  assert.deepEqual(confirmacionDocumental('UNIDAD', '6.000000'), { modoFacturacion: 'UNIDAD', unidadesPorPackConfirmadas: null })
  assert.deepEqual(confirmacionDocumental('PACK', '6.000000'), { modoFacturacion: 'PACK', unidadesPorPackConfirmadas: '6.000000' })
})

// ───────── servicio: el modo se deriva del Pack Compra operativo (ya no hay selección global ni por renglón) ─────────
test('modoDesdePackCompra: siempre PACK (también con pack 1); sin pack válido → null', () => {
  assert.equal(modoDesdePackCompra('1.000000'), 'PACK')
  assert.equal(modoDesdePackCompra('1'), 'PACK')
  assert.equal(modoDesdePackCompra('6.000000'), 'PACK')
  assert.equal(modoDesdePackCompra('18.000000'), 'PACK')
  for (const invalido of [null, undefined, '', '0', '0.000000', '-1', 'abc']) assert.equal(modoDesdePackCompra(invalido), null, String(invalido))
  assert.equal(modoGeneralDerivado(['UNIDAD', 'UNIDAD']), 'UNIDADES')
  assert.equal(modoGeneralDerivado(['PACK', 'PACK']), 'PACKS')
  assert.equal(modoGeneralDerivado(['UNIDAD', 'PACK']), 'MIXTO')
})

test('la entrada se prepara sin pedir ningún modo: cada renglón sale de su Pack Compra operativo', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-modo-'))
  const { servicio, presentaciones } = armar({ dir })
  await guardarArticulosYPacks(presentaciones)
  const preparada = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  assert.equal(preparada.preparada, true)
  assert.deepEqual(preparada.problemas, [])
  assert.equal(preparada.modoDocumental, null, 'ya no existe un modo documental guardado ni seleccionable')
  // El PackCompra NO determina una modalidad documental confirmada: se conserva como dato del artículo y la modalidad queda sin confirmar.
  assert.equal('modoFacturacionGeneral' in preparada.entrada.confirmadoPorOperador, false)
  assert.deepEqual(
    renglonesEntrada(preparada).map(({ numeroLinea, modoFacturacion, unidadesPorPackConfirmadas, packCompraConfirmadoRevision }) => [numeroLinea, modoFacturacion, unidadesPorPackConfirmadas, packCompraConfirmadoRevision]),
    [[2, null, null, '1.000000'], [3, null, null, '6.000000'], [4, null, null, '12.000000'], [5, null, null, '1.000000'], [6, null, null, '1.000000']],
  )
  // No se escribe ningún archivo de modo documental.
  assert.throws(() => readdirSync(join(dir, 'laboratorio-2')), /ENOENT/)
})

test('con pack 1 o pack N la modalidad documental sigue sin confirmar (sólo hay una sugerencia de SES, con su origen)', async () => {
  for (const packs of [{ 2: '1', 3: '1', 4: '1', 5: '1', 6: '1' }, { 2: '6', 3: '6', 4: '12', 5: '6', 6: '6' }]) {
    const dir = mkdtempSync(join(tmpdir(), 'labo2-modo-'))
    const { servicio, presentaciones } = armar({ dir })
    await guardarArticulosYPacks(presentaciones, packs)
    const preparada = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
    assert.equal(renglonesEntrada(preparada).every((renglon) => renglon.modoFacturacion === null && renglon.unidadesPorPackConfirmadas === null), true)
    const { sugerenciasSES } = preparada.entrada
    assert.deepEqual([sugerenciasSES.origen, sugerenciasSES.confirmadaPorOperador, sugerenciasSES.modalidadHabitualProveedor], ['DERIVADA_DEL_PACKCOMPRA_POR_SES', false, null])
    assert.deepEqual(sugerenciasSES.renglones.map((renglon) => renglon.unidadesFisicasPorPresentacionSugeridas), renglonesEntrada(preparada).map((renglon) => renglon.packCompraConfirmadoRevision))
  }
})

test('sin matching o sin Pack Compra confirmado la entrada no se prepara y la consulta no llama a la IA', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-modo-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  for (const numeroLinea of [2, 3, 4, 5]) {
    await presentaciones.guardar({
      ...base(), numeroLinea,
      cuerpo: { articuloSesId: ARTICULOS[numeroLinea], origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null, packCompraConfirmadoRevision: numeroLinea === 4 ? null : PACKS[numeroLinea] },
    })
  }
  const preparada = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  assert.equal(preparada.preparada, false)
  assert.equal(preparada.entrada, null)
  assert.deepEqual(preparada.problemas.map(({ numeroLinea, codigo }) => [numeroLinea, codigo]), [[4, 'PACK_COMPRA_PENDIENTE'], [6, 'SIN_ASOCIACION']])
  await assert.rejects(servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'u' }), (error) => error.code === 'LABO2_ENTRADA_NO_PREPARADA' && error.status === 422)
  assert.equal(llamadas.length, 0)
})

test('la consulta envía a la IA exactamente lo derivado y lo guardado, sin valores contradictorios', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-modo-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarArticulosYPacks(presentaciones)
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'u' })
  assert.equal(llamadas.length, 1)
  const solicitud = llamadas[0]
  assert.equal(solicitud.instructions, INSTRUCCIONES_PROMPT_7_VOCABULARIO)
  assert.equal(ejecucion.versiones.instrucciones, 'LABORATORIO_2_PROMPT_7_VOCABULARIO')
  const texto = solicitud.input[0].content.find(({ type }) => type === 'input_text').text
  const enviada = JSON.parse(texto.slice(texto.indexOf('{')))
  assert.deepEqual(enviada, ejecucion.entrada, 'lo enviado es lo guardado')
  // Nada del PackCompra viaja como modalidad confirmada por el operador.
  for (const renglon of enviada.confirmadoPorOperador.renglones) assert.deepEqual([renglon.modoFacturacion, renglon.unidadesPorPackConfirmadas], [null, null])
})

// ───────── prompt ─────────
test('PROMPT_5 es un contrato coherente: sin las frases heredadas que contradecían el modo confirmado; PROMPT_2 y PROMPT_3 conservan su huella', () => {
  const base = INSTRUCCIONES_PROMPT_5
  // Frases heredadas que hacían decidir a la IA la magnitud de la cantidad: ya no están como regla general.
  for (const heredada of [
    'por sí sola no establece en qué magnitud está expresada la cantidad impresa: eso lo establece la evidencia económica del documento',
    'Se obtiene recién después de validar cantidadFisica de forma independiente',
    'debe ser coherente con la magnitud del precio impreso y con la presentación confirmada',
    'la presentación confirmada por el operador para cada renglón (UNIDAD, o PACK',
  ]) assert.ok(!base.includes(heredada), `quedó la frase heredada: ${heredada}`)
  assert.doesNotMatch(base, /presentación confirmada/, 'ya no se habla de una «presentación confirmada» ambigua')
  // La magnitud confirmada no se duda, y con modo null rige lo anterior.
  assert.ok(base.includes('Con modoFacturacion UNIDAD o PACK la magnitud de la cantidad impresa está confirmada: no la verifiques ni compares interpretaciones alternativas'))
  assert.ok(base.includes('Sólo con modoFacturacion null:'))
  assert.ok(base.includes('esa magnitud no se duda'))
  assert.ok(base.includes('packCompraConfirmadoRevision describe la presentación de compra SES del artículo y no se usa para convertir la cantidad impresa'))
  assert.ok(!AMPLIACION_PROMPT_5.includes('Para decidir la magnitud no se aplica'), 'la regla 3 ya no depende de anular otra sección')
  // La sección de combustibles de PROMPT_3 sigue íntegra y el cierre es la sección del modo documental.
  assert.ok(base.includes(AMPLIACION_PROMPT_3))
  assert.ok(base.endsWith(AMPLIACION_PROMPT_5))
  assert.ok(!INSTRUCCIONES_PROMPT_3.includes('Confirmación del operador del modo'), 'PROMPT_3 no cambió')
  assert.equal(PROMPT_ACTIVO_LABORATORIO_2, 'LABORATORIO_2_PROMPT_6', 'PROMPT_5 se conserva con su huella, pero el activo es PROMPT_6')
  assert.equal(PROMPTS_LABORATORIO_2.LABORATORIO_2_PROMPT_3.sha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_3)
  assert.equal(PROMPTS_LABORATORIO_2.LABORATORIO_2_PROMPT_5.sha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5)
  assert.equal(createHash('sha256').update(INSTRUCCIONES_PROMPT_5).digest('hex'), HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5)
  assert.notEqual(HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_3)
})

test('PROMPT_5 distingue modoFacturacion, unidadesPorPackConfirmadas y packCompraConfirmadoRevision, sin reglas de proveedor ni fórmulas', () => {
  for (const fragmento of [
    'confirmó explícitamente cómo expresa esta factura las cantidades impresas',
    'no la cuestiones, no la reinterpretes',
    'modoFacturacion: UNIDAD o PACK',
    'unidadesPorPackConfirmadas: con PACK',
    'Con UNIDAD es null porque no corresponde; no significa desconocido',
    'packCompraConfirmadoRevision: unidades físicas que contiene una presentación de compra SES del artículo',
    'no determina por sí solo la magnitud de la cantidad impresa',
    'UNIDAD: la cantidad impresa representa unidades físicas',
    'cantidadFisica es la cantidad impresa. No la multipliques ni la dividas por packCompraConfirmadoRevision',
    'PACK: la cantidad impresa representa packs',
    'multiplicada por unidadesPorPackConfirmadas',
    'no devuelvas cantidadFisica ni costoUnitarioFisico en null por dudar entre unidades y packs',
    'informá la discrepancia real',
    'No inventes información faltante',
  ]) assert.ok(AMPLIACION_PROMPT_5.includes(fragmento), fragmento)
  assert.doesNotMatch(AMPLIACION_PROMPT_5, /Trafigura|Puma|Lincoln|Baidist|Maxiconsumo|Mayorista|L[oó]pez|Giuseppe|Nanni|Coca|Pepsi/i)
  assert.doesNotMatch(AMPLIACION_PROMPT_5, /\d[.,]\d|formula:|condicionJs|=>|eval\(/)
  assert.doesNotMatch(AMPLIACION_PROMPT_5, /Pack\s*×?\s*\d|×\s*\d/)
})

test('rutas y aislamiento: un PUT propio, sin tocar Laboratorio 1, la base ni HFSQL', () => {
  const rutas = readFileSync(new URL('../src/routes/laboratorio2.routes.js', import.meta.url), 'utf8')
  assert.match(rutas, /router\.put\('\/documentos\/:id\/modo-documental', guardarModoDocumental\)/)
  for (const archivo of ['../src/services/laboratorio2ModoDocumentalStore.js', '../src/domain/laboratorioIa/modoDocumentalLaboratorio2.js']) {
    const fuente = readFileSync(new URL(archivo, import.meta.url), 'utf8')
    assert.doesNotMatch(fuente, /prisma|fetchWinDev|windev|openai|responses\.create|comprobantes\.controller/i)
  }
  const store = readFileSync(new URL('../src/services/laboratorio2ModoDocumentalStore.js', import.meta.url), 'utf8')
  assert.doesNotMatch(store, /presentaciones-matching|laboratorioIaPresentaciones/)
})

// ───────── Caso de aceptación: factura con 18 renglones y Packs ×6 / ×12 (ejecución real guardada, sólo lectura, sin IA) ─────────
test('aceptación: con la entrada real guardada, UNIDADES resuelve los 18 renglones a UNIDAD sin tocar el Pack Compra ni la evidencia', async (t) => {
  const { homedir } = await import('node:os')
  const ruta = join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f', 'ec34a269-e398-402d-a46b-63c823795abd', '4dbf430a-bf1c-4a4a-9acd-377111973864.json')
  let guardada
  try { guardada = JSON.parse(readFileSync(ruta, 'utf8')) } catch { t.skip('la ejecución real guardada no está en este equipo'); return }
  const renglones = guardada.entrada.confirmadoPorOperador.renglones
  assert.equal(renglones.length, 18)
  const numeros = renglones.map(({ numeroLinea }) => numeroLinea)
  const { modos } = resolverModosPorRenglon({ general: 'UNIDADES', renglones: {} }, numeros)
  const nuevos = renglones.map((renglon) => ({ ...renglon, ...confirmacionDocumental(modos.get(renglon.numeroLinea), renglon.packCompraConfirmadoRevision) }))
  assert.equal(nuevos.every(({ modoFacturacion, unidadesPorPackConfirmadas }) => modoFacturacion === 'UNIDAD' && unidadesPorPackConfirmadas === null), true)
  assert.deepEqual(nuevos.map(({ packCompraConfirmadoRevision }) => packCompraConfirmadoRevision), renglones.map(({ packCompraConfirmadoRevision }) => packCompraConfirmadoRevision))
  assert.equal(nuevos[0].packCompraConfirmadoRevision, '6.000000')
  // Evidencia documental del primer renglón tal como la verá la IA: cantidad 18, precio unitario y neto documentales.
  const primero = guardada.entrada.observadoEnDocumento.renglones[0]
  assert.equal(primero.cantidadImpresa, '18.00')
  assert.deepEqual(primero.celdas.filter(({ ordenColumna }) => [3, 4, 5].includes(ordenColumna)).map(({ valorNumerico }) => valorNumerico), ['18.00', '3115.61', '56081.01'])
  // Con PACKS el mismo Pack Compra pasa a unidades por pack, sin tocar nada más.
  const { modos: enPacks } = resolverModosPorRenglon({ general: 'PACKS', renglones: {} }, numeros)
  const conPacks = renglones.map((renglon) => confirmacionDocumental(enPacks.get(renglon.numeroLinea), renglon.packCompraConfirmadoRevision))
  assert.equal(conPacks.every(({ modoFacturacion }) => modoFacturacion === 'PACK'), true)
  assert.deepEqual(conPacks.map(({ unidadesPorPackConfirmadas }) => unidadesPorPackConfirmadas), renglones.map(({ packCompraConfirmadoRevision }) => packCompraConfirmadoRevision))
})

// ───────── Aceptación Rojo A 0002-00087250 (ejecución exitosa guardada, sólo lectura, sin IA) ─────────
test('aceptación Rojo 87250: los 9 renglones reproducen modos, cantidades y presentaciones de la ejecución exitosa', async (t) => {
  const { homedir } = await import('node:os')
  const ruta = join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f', 'c9441811-6894-45a3-b357-570ed1204eec', '0d148109-2bb5-40f2-b831-476673a6e0d4.json')
  let guardada
  try { guardada = JSON.parse(readFileSync(ruta, 'utf8')) } catch { t.skip('la ejecución real guardada no está en este equipo'); return }
  const renglones = guardada.entrada.confirmadoPorOperador.renglones
  assert.equal(renglones.length, 9)
  const factor = ({ modoFacturacion, unidadesPorPackConfirmadas }) => (modoFacturacion === 'PACK' ? Number(unidadesPorPackConfirmadas) : 1)
  for (const original of renglones) {
    const nuevo = { ...original, ...confirmacionDocumental(modoDesdePackCompra(original.packCompraConfirmadoRevision), original.packCompraConfirmadoRevision) }
    assert.equal(factor(nuevo), factor(original), `renglón ${original.numeroLinea}: misma cantidad física por unidad impresa`)
    assert.equal(nuevo.packCompraConfirmadoRevision, original.packCompraConfirmadoRevision)
    assert.equal(nuevo.articuloSesId, original.articuloSesId)
    assert.deepEqual(nuevo, original, `renglón ${original.numeroLinea}: mismo modo, unidades por pack y presentación que la ejecución exitosa`)
  }
})
