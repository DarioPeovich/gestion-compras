import { crearEjecucionesOperativasEnMemoria } from './helpers/ejecucionesOperativasMemoria.mjs'
import assert from 'node:assert/strict'
import { ENV_CONSULTA_IA_OPERATIVA_HABILITADA, consultaIaOperativaHabilitada } from '../src/config/consultaOperativaIaConfig.js'
import { crearLaboratorio2Controller } from '../src/controllers/laboratorio2.controller.js'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { crearMatchingOperativoController } from '../src/controllers/matchingOperativo.controller.js'
import { ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { construirEntradaSinPack } from '../src/domain/laboratorioIa/entradaSinPackLaboratorio2.js'
import { INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonoma.js'
import { INSTRUCCIONES_PROMPT_8_8_SIN_PACK, VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPack.js'
import { crearArticulosProveedoresWebDevService } from '../src/services/articulosProveedoresWebDevService.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { FAMILIA_FISCAL_AUTONOMA, FAMILIA_FISCAL_AUTONOMA_SIN_PACK, crearLaboratorio2Service } from '../src/services/laboratorio2Service.js'
import { crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import { crearMatchingOperativoDocumentoService } from '../src/services/matchingOperativoDocumentoService.js'
import { crearWebDevSimulado } from './helpers/webdevArticulosProveedoresSimulado.mjs'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// INTEGRACIÓN de la Preparación sin PackCompra: el servicio de matching operativo REAL, el almacén por factura REAL (archivo en un directorio temporal), la
// preparación REAL de Laboratorio 2 con la familia PROMPT_8.8_SIN_PACK y el gate REAL, sin los dobles que ocultaban el defecto: antes, la etapa por factura
// guardaba el artículo SIN `packCompraConfirmadoRevision` y Laboratorio 2 respondía «Pack Compra pendiente» (LABO2_ENTRADA_NO_PREPARADA) a pesar de que el gate
// pasaba. Sólo son dobles WebDev (contrato del procedimiento), PostgreSQL (tablas de aprendizaje) y OpenAI. Sin red, sin bases reales.
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const USUARIO = '22222222-2222-4222-8222-222222222222'
const URL_WEBDEV = 'http://windev.test'
const PROVEEDOR_HFSQL = 83
const RESERVA = { token: 'token_falso_000000001', instanciaId: 'pestana_ana_1' }
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const REQUERIDOS = [2, 3, 4, 5, 6]
// Relaciones previas en HFSQL: con el código correcto y pack 12 (línea 2), sin código y pack 0 (línea 3), sin código y pack decimal (línea 6). Las líneas 4 y 5 no tienen relación.
const RELACIONES = [
  { articuloId: 7703, codigo: '10111276', pack: 12 },
  { articuloId: 7705, codigo: '0', pack: 0 },
  { articuloId: 7706, codigo: '0', pack: 2.5 },
]
const CANALES_PACK = /packCompra|unidadesPorPackCompra|unidadesPorPackConfirmadas|modoFacturacion/

const crearDb = () => {
  const tablas = { codigo: [], descripcion: [] }
  const modelo = (nombre, clave) => ({
    findFirst: async ({ where }) => tablas[nombre].find((fila) => fila[clave] === where[clave]) ?? null,
    create: async ({ data }) => { tablas[nombre].push({ id: tablas[nombre].length + 1, ...data }) },
    update: async ({ where, data }) => { Object.assign(tablas[nombre].find((fila) => fila.id === where.id), data) },
  })
  const modelos = {
    compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: PROVEEDOR_HFSQL }) },
    compras_articulos_mapeo_codigo_proveedor: modelo('codigo', 'codigo_normalizado'),
    compras_articulos_mapeo_descripcion_proveedor: modelo('descripcion', 'descripcion_normalizada'),
  }
  return new Proxy({}, { get: (_, nombre) => { if (!(nombre in modelos)) throw new Error(`acceso no permitido: ${String(nombre)}`); return modelos[nombre] } })
}

const armar = ({ extraFicha = {}, operativaHabilitada = true, laboratorioHabilitado = false } = {}) => {
  const clientes = []
  const dir = mkdtempSync(join(tmpdir(), 'preparacion-sin-pack-'))
  const db = crearDb()
  const contextoService = { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: async () => pdfFactura() }
  const presentaciones = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => dir, ahora: () => new Date('2026-11-27T12:00:00.000Z') })
  const webdevSim = crearWebDevSimulado({ relaciones: RELACIONES.map((r) => ({ proveedorId: PROVEEDOR_HFSQL, ...r })) })
  const matching = crearMatchingOperativoDocumentoService({
    webdev: crearArticulosProveedoresWebDevService({ fetchImpl: webdevSim.fetchImpl }),
    presentaciones,
    contextoService,
    reservas: { validar: async () => ({}), conReservaVigente: async (_, operacion) => operacion() },
  })
  const interpretacion = crearLaboratorioIaInterpretacionService({
    contextoService,
    crearCliente: () => { throw new Error('la preparación no debe consultar a la IA') },
    obtenerConfig: () => { throw new Error('sin configuración') },
    // Ficha de WinDev CON PackCompra en el maestro (canal indirecto) y costo de referencia.
    fetchImpl: async (url) => ({ ok: true, json: async () => [{ ...fichaWinDev(Number(String(url).split('/').pop())), pack_compra: 12, precio_costo: 100, precio_costo_proveedor: 666666.66, ...extraFicha }] }),
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir }),
  })
  const llamadas = []
  const cliente = {
    responses: {
      create: async (solicitud) => {
        llamadas.push(structuredClone(solicitud))
        return { id: 'resp_sintetica', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }, output_text: JSON.stringify({ version: 'LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1' }) }
      },
    },
    cerrar: async () => {},
  }
  const operativas = crearEjecucionesOperativasEnMemoria()
  const laboratorio2 = crearLaboratorio2Service({
    contextoService, presentacionesService: presentaciones, interpretacionService: interpretacion, crearCliente: () => { clientes.push(1); return cliente },
    obtenerConfig: () => ({ apiKey: 'clave-sintetica' }), guardaIA: { ejecutar: async (_ctx, accion) => accion() }, registrarIA: () => {},
    consultaHabilitada: () => laboratorioHabilitado, consultaOperativaHabilitada: () => operativaHabilitada, cargarDatosOcr: async () => null, precios: () => null,
    reservas: { conReservaVigente: async (_, operacion) => operacion({ tx: {} }) },
    ejecucionesOperativas: operativas.repo,
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') }),
    modosDocumentales: crearModoDocumentalStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') }),
  })
  const base = { db, empresaId: EMPRESA, windevApiUrl: URL_WEBDEV }
  return {
    db, dir, operativas, presentaciones, webdevSim, matching, laboratorio2, llamadas, clientes,
    confirmar: (numeroLinea, cuerpo = { articuloId: ARTICULOS[numeroLinea] }) => matching.confirmarRenglon({ ...base, documentoId: DOCUMENTO_ID, numeroLinea, usuarioId: USUARIO, cuerpo, reserva: RESERVA }),
    confirmarTodo: async function confirmarTodo() { for (const n of REQUERIDOS) assert.equal((await this.confirmar(n)).estado, 'GUARDADO', `línea ${n}`) },
    preparar: (familia) => laboratorio2.preparar({ ...base, id: DOCUMENTO_ID, familia }),
    gate: () => matching.verificarMatchingCompleto({ ...base, documentoId: DOCUMENTO_ID }),
    base,
  }
}

test('UNA FACTURA QUEDA PREPARADA SIN NINGUNA CONFIRMACIÓN DE PACKCOMPRA: tras confirmar sólo los artículos, el gate pasa y Laboratorio 2 prepara la entrada con PROMPT_8.8_SIN_PACK', async () => {
  const t = armar()
  await t.confirmarTodo()
  assert.deepEqual(await t.gate(), { completo: true, requeridos: 5, pendientes: [] })
  const preparada = await t.preparar(FAMILIA_FISCAL_AUTONOMA_SIN_PACK)
  assert.equal(preparada.preparada, true, JSON.stringify(preparada.problemas))
  assert.deepEqual([preparada.requeridos, preparada.confirmados, preparada.problemas], [5, 5, []])
  const guardadas = await t.presentaciones.obtener({ db: t.db, id: DOCUMENTO_ID, empresaId: EMPRESA })
  assert.equal(guardadas.renglones.length, 5)
  for (const registro of guardadas.renglones) {
    assert.equal(registro.matchingCorrecto, true)
    assert.equal(registro.vigencia.vigente, true)
    assert.equal('packCompraConfirmadoRevision' in registro && registro.packCompraConfirmadoRevision != null, false, 'ningún PackCompra confirmado')
    assert.equal(registro.estado, 'PENDIENTE', 'el «confirmado» de este almacén es el de la presentación, no el del artículo')
  }
})

test('el defecto latente: con la MISMA factura, la familia habitual (que exige Pack Compra) sigue sin prepararse — SIN_PACK es la que hace compatibles el gate y la preparación', async () => {
  const t = armar()
  await t.confirmarTodo()
  const habitual = await t.preparar(undefined)
  assert.equal(habitual.preparada, false, 'la familia histórica conserva su comportamiento: exige el Pack Compra')
  assert.deepEqual([...new Set(habitual.problemas.map(({ codigo }) => codigo))], ['PACK_COMPRA_PENDIENTE'])
  assert.equal(habitual.problemas.length, 5)
  assert.equal((await t.preparar(FAMILIA_FISCAL_AUTONOMA)).preparada, false)
  assert.equal((await t.preparar(FAMILIA_FISCAL_AUTONOMA_SIN_PACK)).preparada, true)
})

test('la entrada a Terra excluye los cuatro canales de PackCompra y es EXACTAMENTE la que produce el constructor consolidado sobre la entrada de PROMPT_8.8 (mismo OCR, matching, descripciones y costo de referencia)', async () => {
  const t = armar()
  await t.confirmarTodo()
  const sinPack = (await t.preparar(FAMILIA_FISCAL_AUTONOMA_SIN_PACK)).entrada
  assert.equal(CANALES_PACK.test(JSON.stringify(sinPack)), false, 'ninguno de los cuatro canales')
  assert.deepEqual(sinPack.confirmadoPorOperador.renglones, REQUERIDOS.map((n) => ({ numeroLinea: n, articuloSesId: ARTICULOS[n] })))
  const conMaestro = sinPack.conocidoPorSes.articulosPorRenglon.filter((articulo) => articulo.maestro != null)
  assert.equal(conMaestro.length, 5)
  for (const articulo of conMaestro) {
    assert.equal('unidadesPorPackCompra' in articulo.maestro, false)
    assert.equal(articulo.maestro.precioCostoUnitarioReferenciaSes, '100', 'costo de referencia SES conservado')
    assert.ok(articulo.maestro.descripcion.startsWith('ARTICULO'))
  }
  // Control: la entrada habitual (con Pack Compra confirmado por el circuito histórico) + el constructor consolidado = la entrada SIN_PACK.
  const historico = armar()
  for (const n of REQUERIDOS) {
    await historico.presentaciones.guardar({ ...historico.base, id: DOCUMENTO_ID, numeroLinea: n, cuerpo: { articuloSesId: ARTICULOS[n], origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null, packCompraConfirmadoRevision: '12.000000' } })
  }
  const habitual = (await historico.preparar(undefined)).entrada
  assert.equal(CANALES_PACK.test(JSON.stringify(habitual)), true, 'la entrada habitual SÍ trae el PackCompra (control)')
  assert.deepEqual(sinPack, construirEntradaSinPack(habitual))
})

test('el código de barras del maestro no viaja a Terra: la entrada es la misma con y sin código en la ficha', async () => {
  const entradaCon = async (extraFicha) => {
    const t = armar({ extraFicha })
    await t.confirmarTodo()
    return (await t.preparar(FAMILIA_FISCAL_AUTONOMA_SIN_PACK)).entrada
  }
  const con = await entradaCon({ cod_barras: '9990000000001' })
  assert.equal(/9990000000001|cod_?barras/i.test(JSON.stringify(con)), false)
  assert.deepEqual(con, await entradaCon({ cod_barras: '' }))
})

test('código de barras: se admite para un artículo guardado en la factura y se rechaza uno ajeno sin llamar a WebDev', async () => {
  const t = armar()
  assert.equal((await t.confirmar(2)).estado, 'GUARDADO')
  const enviadas = []
  const controlador = crearMatchingOperativoController({
    servicio: t.matching, laboratorio2: t.laboratorio2,
    articulos: { incorporarCodigoBarras: async ({ cuerpo }) => { enviadas.push(cuerpo); return { estado: 'INCORPORADO' } } },
  })
  const incorporar = async (articuloId) => {
    const res = { body: null, json(cuerpo) { this.body = cuerpo } }
    let error = null
    await controlador.incorporarCodigoBarras({
      params: { id: DOCUMENTO_ID }, body: { articuloId, codigoBarras: '9990000000001' },
      prismaEmpresa: t.db, contextoEmpresa: { empresaId: EMPRESA, windevApiUrl: URL_WEBDEV },
    }, res, (causa) => { error = causa })
    return { res, error }
  }

  const legitimo = await incorporar(ARTICULOS[2])
  assert.equal(legitimo.error, null, legitimo.error?.message)
  assert.deepEqual(legitimo.res.body, { ok: true, resultado: { estado: 'INCORPORADO' } })

  // Un artículo cualquiera y uno de un renglón de esta factura que todavía no se guardó.
  for (const ajeno of [999999, ARTICULOS[3]]) {
    const rechazo = await incorporar(ajeno)
    assert.deepEqual([rechazo.error?.status, rechazo.error?.code, rechazo.res.body], [422, 'ARTICULO_NO_ASOCIADO_A_FACTURA', null])
  }
  assert.deepEqual(enviadas, [{ articuloId: ARTICULOS[2], codigoBarras: '9990000000001' }])
})

test('procesar de punta a punta: el gate real y la consulta REAL de Laboratorio 2 envían a Terra PROMPT_8.8_SIN_PACK intacto, el esquema vigente y una entrada sin PackCompra', async () => {
  const t = armar()
  await t.confirmarTodo()
  const controlador = crearMatchingOperativoController({ servicio: t.matching, laboratorio2: t.laboratorio2 })
  const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this }, json(b) { this.body = b; return this } }
  let error = null
  await controlador.procesarFactura({
    params: { id: DOCUMENTO_ID }, body: {}, auth: { usuarioId: USUARIO }, reservaDocumento: RESERVA,
    prismaEmpresa: t.db, contextoEmpresa: { empresaId: EMPRESA, windevApiUrl: URL_WEBDEV },
  }, res, (causa) => { error = causa })
  assert.equal(error, null, error?.message)
  assert.equal(res.statusCode, 200)
  assert.equal(t.llamadas.length, 1, 'una única consulta a Terra')
  const [solicitud] = t.llamadas
  assert.equal(solicitud.instructions, INSTRUCCIONES_PROMPT_8_8_SIN_PACK)
  assert.notEqual(solicitud.instructions, INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1)
  assert.deepEqual(solicitud.text.format.schema, ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, 'el contrato de respuesta vigente, sin cambios')
  assert.deepEqual([solicitud.model, solicitud.reasoning, solicitud.store], ['gpt-6.1-terra', { effort: 'low' }, false])
  const texto = solicitud.input[0].content.find(({ type }) => type === 'input_text').text
  assert.equal(CANALES_PACK.test(texto), false)
  assert.ok(texto.includes('"precioCostoUnitarioReferenciaSes":"100"'), 'el costo de referencia viaja')
  assert.ok(texto.includes('CIGARRILLOS A KS 20'), 'el OCR / la descripción documental viajan')
  const ejecucion = res.body
  assert.equal(ejecucion.ok, true)
  assert.equal(ejecucion.versiones.instrucciones, VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK)
})

test('procesar sin todo confirmado: el gate bloquea (409) y NO se consulta a Terra; con la preparación y el gate de acuerdo en cada estado', async () => {
  const t = armar()
  for (const n of [2, 3, 4]) assert.equal((await t.confirmar(n)).estado, 'GUARDADO')
  const gate = await t.gate()
  assert.deepEqual(gate.pendientes.map(({ numeroLinea }) => numeroLinea), [5, 6])
  const preparada = await t.preparar(FAMILIA_FISCAL_AUTONOMA_SIN_PACK)
  assert.equal(preparada.preparada, false)
  assert.deepEqual(preparada.problemas.map(({ numeroLinea }) => numeroLinea), [5, 6], 'el gate y la preparación señalan los mismos renglones')
  const controlador = crearMatchingOperativoController({ servicio: t.matching, laboratorio2: t.laboratorio2 })
  const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this }, json(b) { this.body = b; return this } }
  await controlador.procesarFactura({ params: { id: DOCUMENTO_ID }, body: {}, auth: { usuarioId: USUARIO }, reservaDocumento: null, prismaEmpresa: t.db, contextoEmpresa: { empresaId: EMPRESA, windevApiUrl: URL_WEBDEV } }, res, () => {})
  assert.equal(res.statusCode, 409)
  assert.equal(res.body.code, 'MATCHING_INCOMPLETO')
  assert.equal(t.llamadas.length, 0)
})

test('PackCompra en HFSQL: las relaciones nuevas nacen con 1 y las existentes conservan su valor (12, 0 y decimal), también tras confirmar y reintentar', async () => {
  const t = armar()
  await t.confirmarTodo()
  await t.confirmarTodo() // el reintento no reescribe nada
  const packs = Object.fromEntries(REQUERIDOS.map((n) => [ARTICULOS[n], t.webdevSim.relacion(ARTICULOS[n]).pack]))
  assert.deepEqual(packs, { 7703: 12, 7705: 0, 7693: 1, 12629: 1, 7706: 2.5 })
  assert.equal(t.webdevSim.posts().every(({ cuerpo }) => cuerpo.items[0].actualizarPackCompra === false || cuerpo.items[0].packCompra === 1), true, 'jamás se envía otro PackCompra que el 1 de una relación nueva')
  assert.equal(t.webdevSim.posts().filter(({ cuerpo }) => cuerpo.items[0].actualizarPackCompra === true).length, 2, 'sólo las dos relaciones nuevas inicializan el pack')
})

test('la preparación sin pack no cambia las familias históricas: el resto de las familias sigue exigiendo el Pack Compra y las pantallas históricas no ven una familia nueva', async () => {
  const t = armar()
  await t.confirmarTodo()
  for (const familia of ['FISCAL_AUTONOMA_1', 'FISCAL_ORIENTATIVA_3', 'FISCAL_INCERTIDUMBRE_1', 'COMPACTA_2']) {
    const r = await t.preparar(familia)
    if (familia === 'FISCAL_ORIENTATIVA_3') continue // requiere además la modalidad: sigue como antes
    assert.equal(r.preparada, false, familia)
    assert.equal(r.problemas.some(({ codigo }) => codigo === 'PACK_COMPRA_PENDIENTE'), true, familia)
  }
})

// ── Bandera propia de la consulta operativa (cliente de IA simulado) ──────────────────────────────────────────────────────────────────
const procesarCon = async (t, extra = {}) => {
  const controlador = crearMatchingOperativoController({ servicio: t.matching, laboratorio2: t.laboratorio2 })
  const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this }, json(b) { this.body = b; return this } }
  let error = null
  await controlador.procesarFactura({
    params: { id: DOCUMENTO_ID }, body: {}, auth: { usuarioId: USUARIO }, reservaDocumento: RESERVA,
    prismaEmpresa: t.db, contextoEmpresa: { empresaId: EMPRESA, windevApiUrl: URL_WEBDEV }, ...extra,
  }, res, (causa) => { error = causa })
  return { res, error }
}

test('bandera operativa: apagada por omisión y sólo con el valor exacto true', () => {
  assert.equal(consultaIaOperativaHabilitada({}), false)
  for (const valor of ['', 'false', 'TRUE', '1', 'si']) assert.equal(consultaIaOperativaHabilitada({ [ENV_CONSULTA_IA_OPERATIVA_HABILITADA]: valor }), false, valor)
  assert.equal(consultaIaOperativaHabilitada({ [ENV_CONSULTA_IA_OPERATIVA_HABILITADA]: 'true' }), true)
  assert.equal(consultaIaOperativaHabilitada({ SES_LABORATORIO_IA_HABILITADO: 'true', SES_LABORATORIO_IA_CONSULTA_HABILITADA: 'true' }), false, 'no hereda las del laboratorio')
})

test('operativa apagada y laboratorio encendido: 403 propio, sin crear el cliente de IA', async () => {
  const t = armar({ operativaHabilitada: false, laboratorioHabilitado: true })
  await t.confirmarTodo()
  const { error } = await procesarCon(t, { body: { operativa: false, familia: 'COMPACTA_2' } })
  assert.deepEqual([error?.status, error?.code], [403, 'CONSULTA_OPERATIVA_NO_HABILITADA'])
  assert.deepEqual([t.clientes.length, t.llamadas.length], [0, 0])
})

test('la bandera operativa no habilita consultas experimentales y el cuerpo no puede declararse operativo', async () => {
  const t = armar({ operativaHabilitada: true, laboratorioHabilitado: false })
  await t.confirmarTodo()
  const consulta = (extra) => t.laboratorio2.consultar({ ...t.base, id: DOCUMENTO_ID, usuarioId: USUARIO, reserva: RESERVA, ...extra })
  for (const cuerpo of [{}, { familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK }, { familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK, operativa: true }]) {
    await assert.rejects(consulta({ cuerpo }), { status: 403, message: /del laboratorio/ })
  }
  await assert.rejects(consulta({ cuerpo: { familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK }, operativa: 'true' }), { status: 403, message: /del laboratorio/ })
  await assert.rejects(consulta({ cuerpo: { familia: 'COMPACTA_2' }, operativa: true }), { status: 400, code: 'FAMILIA_NO_ADMITIDA' })
  assert.deepEqual([t.clientes.length, t.llamadas.length], [0, 0])
  // El controlador experimental arma la llamada sin «operativa», venga lo que venga en la petición.
  const recibidos = []
  const experimental = crearLaboratorio2Controller({ service: { consultar: async (parametros) => { recibidos.push(parametros); return {} } } })
  await experimental.consultar({ params: { id: DOCUMENTO_ID }, body: { operativa: true }, query: { operativa: 'true' }, auth: { usuarioId: USUARIO }, prismaEmpresa: t.db, contextoEmpresa: { empresaId: EMPRESA, windevApiUrl: URL_WEBDEV } }, { json: () => {} }, () => {})
  assert.equal(Object.hasOwn(recibidos[0], 'operativa'), false)
})

test('sin reserva no se consulta; con vinculaciones incompletas el gate sigue respondiendo antes que la bandera', async () => {
  const t = armar()
  await t.confirmarTodo()
  const { error } = await procesarCon(t, { reservaDocumento: null })
  assert.deepEqual([error?.status, error?.code], [409, 'RESERVA_REQUERIDA'])
  assert.equal(t.clientes.length, 0)

  const incompleta = armar({ operativaHabilitada: false })
  const { res } = await procesarCon(incompleta)
  assert.deepEqual([res.statusCode, res.body.code], [409, 'MATCHING_INCOMPLETO'])
  assert.equal(incompleta.clientes.length, 0)
})
