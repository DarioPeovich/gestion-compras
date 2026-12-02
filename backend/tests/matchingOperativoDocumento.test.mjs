import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  RESULTADOS_ACTUALIZACION, clasificarRespuestaActualizacion, construirItemActualizacion, crearArticulosProveedoresWebDevService,
} from '../src/services/articulosProveedoresWebDevService.js'
import {
  ESTADOS_ETAPA, ESTADOS_RENGLON_MATCHING, MOTIVOS_PENDIENTE, PACK_COMPRA_RELACION_NUEVA, crearMatchingOperativoDocumentoService,
} from '../src/services/matchingOperativoDocumentoService.js'
import { ReservaDocumentoError, crearReservaTrabajoDocumentoService } from '../src/services/reservaTrabajoDocumentoService.js'
import { crearMatchingOperativoController } from '../src/controllers/matchingOperativo.controller.js'
import { crearExigirReservaEnMutaciones } from '../src/middleware/exigirReservaDocumento.js'
import { crearAlmacenReservasMemoria } from './helpers/almacenesReservaMemoria.mjs'
import { crearWebDevSimulado } from './helpers/webdevArticulosProveedoresSimulado.mjs'

// Matching operativo con persistencia anticipada. TODO con dobles: WebDev simulado (contrato del propietario, sin red), PostgreSQL y archivo
// por factura en memoria, reserva real sobre almacén en memoria. NO se tocó HFSQL, PostgreSQL ni WebDev reales; la concurrencia simultánea real
// del endpoint WebDev sigue sin validarse.
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const DOCUMENTO = '494518be-e219-4cf8-b7bd-a7c4c2ae442c'
const USUARIO = '22222222-2222-4222-8222-222222222222'
const URL_WEBDEV = 'http://windev.test'
const PROVEEDOR_LOCAL = 7
const PROVEEDOR_HFSQL = 83
const RESERVA_FALSA = { token: 'token_falso_000000001', instanciaId: 'pestana_ana_1' }
const RENGLONES = [
  { numeroLinea: 1, codigoProveedor: 'TEST12892', descripcion: 'Queso cremoso' },
  { numeroLinea: 2, codigoProveedor: '0', descripcion: 'Leche entera 1L' },
  { numeroLinea: 3, codigoProveedor: '  ', descripcion: 'Dulce de leche' },
  { numeroLinea: 4, codigoProveedor: null, descripcion: 'Yerba' },
]

const crearDb = ({ aprendizajeCodigo = [], aprendizajeDescripcion = [], fallarCrearCodigo = false } = {}) => {
  const tablas = { codigo: aprendizajeCodigo.map((fila, i) => ({ id: i + 1, proveedor_id: PROVEEDOR_LOCAL, ...fila })), descripcion: aprendizajeDescripcion.map((fila, i) => ({ id: i + 1, proveedor_id: PROVEEDOR_LOCAL, ...fila })) }
  const escrituras = []
  const modelo = (nombre, claveNormalizada) => ({
    findFirst: async ({ where }) => tablas[nombre].find((fila) => fila.proveedor_id === where.proveedor_id && fila[claveNormalizada] === where[claveNormalizada]) ?? null,
    create: async ({ data }) => {
      if (fallarCrearCodigo && nombre === 'codigo') throw new Error('conexión perdida')
      escrituras.push([nombre, 'create'])
      tablas[nombre].push({ id: tablas[nombre].length + 1, ...data })
    },
    update: async ({ where, data }) => {
      escrituras.push([nombre, 'update'])
      Object.assign(tablas[nombre].find((fila) => fila.id === where.id), data)
    },
  })
  const modelos = {
    compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: PROVEEDOR_HFSQL }) },
    compras_articulos_mapeo_codigo_proveedor: modelo('codigo', 'codigo_normalizado'),
    compras_articulos_mapeo_descripcion_proveedor: modelo('descripcion', 'descripcion_normalizada'),
  }
  const db = new Proxy({}, { get: (_, nombre) => { if (!(nombre in modelos)) throw new Error(`acceso no permitido: ${String(nombre)}`); return modelos[nombre] } })
  return { db, tablas, escrituras }
}

const crearPresentacionesFalsas = ({ eventos }) => {
  const guardado = new Map()
  const falsas = {
    guardado,
    fallarProxima: false,
    obtener: async () => ({ renglones: [...guardado.values()] }),
    guardar: async ({ numeroLinea, cuerpo }) => {
      if (falsas.fallarProxima) { falsas.fallarProxima = false; throw new Error('disco lleno') }
      eventos?.push(['factura', numeroLinea])
      guardado.set(numeroLinea, { numeroLinea, estado: cuerpo.confirmado ? 'CONFIRMADO' : 'PENDIENTE', matchingCorrecto: cuerpo.matchingCorrecto, articuloSesId: cuerpo.articuloSesId, modoFacturacion: cuerpo.modoFacturacion, unidadesPorPack: cuerpo.unidadesPorPack, vigencia: { vigente: true } })
    },
  }
  return falsas
}

const montar = ({ relaciones = [], aprendizajeCodigo, aprendizajeDescripcion, fallarCrearCodigo, reservas, renglones = RENGLONES } = {}) => {
  const eventos = []
  const webdevSim = crearWebDevSimulado({ relaciones: relaciones.map((r) => ({ proveedorId: PROVEEDOR_HFSQL, ...r })) })
  const baseFetch = webdevSim.fetchImpl
  webdevSim.fetchImpl = async (url, opciones) => { if (opciones?.method === 'POST') eventos.push(['hfsql']); return baseFetch(url, opciones) }
  const { db, tablas, escrituras } = crearDb({ aprendizajeCodigo, aprendizajeDescripcion, fallarCrearCodigo })
  const presentaciones = crearPresentacionesFalsas({ eventos })
  const clienteWebDev = crearArticulosProveedoresWebDevService({ fetchImpl: (...args) => webdevSim.fetchImpl(...args) })
  const originalCrear = db.compras_articulos_mapeo_codigo_proveedor.create
  db.compras_articulos_mapeo_codigo_proveedor.create = async (args) => { await originalCrear(args); eventos.push(['aprendizaje', 'codigo']) }
  const originalDesc = db.compras_articulos_mapeo_descripcion_proveedor.create
  db.compras_articulos_mapeo_descripcion_proveedor.create = async (args) => { await originalDesc(args); eventos.push(['aprendizaje', 'descripcion']) }
  const servicio = crearMatchingOperativoDocumentoService({
    webdev: clienteWebDev,
    presentaciones,
    contextoService: { obtenerContexto: async () => ({ documento: { id: DOCUMENTO, proveedor: { id: PROVEEDOR_LOCAL } }, matching: renglones }) },
    reservas: reservas ?? { validar: async () => ({}), conReservaVigente: async (_, operacion) => operacion() },
    ahora: () => new Date('2026-11-26T12:00:00.000Z'),
  })
  const base = { db, empresaId: EMPRESA, windevApiUrl: URL_WEBDEV, documentoId: DOCUMENTO }
  return {
    servicio, webdevSim, db, tablas, escrituras, presentaciones, eventos,
    confirmar: (numeroLinea, cuerpo, extra = {}) => servicio.confirmarRenglon({ ...base, numeroLinea, usuarioId: USUARIO, cuerpo, reserva: RESERVA_FALSA, ...extra }),
    reconciliar: (numeroLinea) => servicio.reconciliarRenglon({ ...base, numeroLinea }),
  }
}

// ── Contrato del cliente WebDev ──────────────────────────────────────────────────────────────────────────────────────────────────────────
test('contrato: el elemento sólo lleva codigoProveedor si se actualiza el código, y las validaciones se aplican antes de salir de Node', () => {
  assert.deepEqual(construirItemActualizacion({ articuloId: 12892, proveedorHfsqlId: 83, actualizarCodigo: true, codigoProveedor: 'TEST12892', actualizarPack: true, packCompra: 12 }), {
    articulosID: 12892, proveedoresID: 83, actualizarCodigoProveedor: true, codigoProveedor: 'TEST12892', actualizarPackCompra: true, packCompra: 12,
  })
  const sinCodigo = construirItemActualizacion({ articuloId: 12892, proveedorHfsqlId: 83, actualizarCodigo: false, codigoProveedor: 'IGNORADO', actualizarPack: true, packCompra: 12 })
  assert.deepEqual(sinCodigo, { articulosID: 12892, proveedoresID: 83, actualizarCodigoProveedor: false, actualizarPackCompra: true, packCompra: 12 })
  assert.equal('codigoProveedor' in sinCodigo, false)
  const base = { articuloId: 1, proveedorHfsqlId: 83 }
  for (const invalido of [
    { ...base, actualizarCodigo: false, actualizarPack: false },
    { ...base, actualizarCodigo: true, codigoProveedor: '0' },
    { ...base, actualizarCodigo: true, codigoProveedor: '  ' },
    { ...base, actualizarCodigo: true, codigoProveedor: 'x'.repeat(51) },
    { ...base, actualizarPack: true, packCompra: 0 },
    { ...base, actualizarPack: true, packCompra: -3 },
    { ...base, actualizarPack: true, packCompra: '12' },
    { articuloId: 0, proveedorHfsqlId: 83, actualizarPack: true, packCompra: 1 },
    { ...base, actualizarPack: true, packCompra: 1, reasignacion: { autorizada: true, articuloAnteriorId: 5 } },
    { ...base, actualizarCodigo: true, codigoProveedor: 'A', reasignacion: { autorizada: false, articuloAnteriorId: 5 } },
    { ...base, actualizarCodigo: true, codigoProveedor: 'A', reasignacion: { autorizada: true } },
  ]) assert.throws(() => construirItemActualizacion(invalido), { code: 'SOLICITUD_RELACION_INVALIDA' })
  assert.deepEqual(construirItemActualizacion({ articuloId: 12885, proveedorHfsqlId: 83, actualizarCodigo: true, codigoProveedor: 'TEST12892', actualizarPack: true, packCompra: 24, reasignacion: { autorizada: true, articuloAnteriorId: 12892 } }), {
    articulosID: 12885, proveedoresID: 83, actualizarCodigoProveedor: true, codigoProveedor: 'TEST12892', actualizarPackCompra: true, packCompra: 24, autorizarReasignacionCodigo: true, articuloAnteriorID: 12892,
  })
})

test('contrato: el éxito exige HTTP 200 con ok:true y procesados:1; conflicto, duplicados históricos y error funcional con HTTP 200 no son éxito', () => {
  const clasificar = (status, cuerpo) => clasificarRespuestaActualizacion({ status, cuerpo, articuloSolicitadoId: 12885 })
  assert.deepEqual(clasificar(200, { ok: true, procesados: 1, codigoReasignado: false }), { estado: 'APLICADA', codigoReasignado: false })
  assert.equal(clasificar(200, { ok: true, procesados: 1, codigoReasignado: true }).codigoReasignado, true)
  assert.equal(clasificar(200, { ok: true, procesados: 0 }).estado, RESULTADOS_ACTUALIZACION.INCIERTA)
  assert.equal(clasificar(200, { ok: true }).estado, RESULTADOS_ACTUALIZACION.INCIERTA)
  assert.equal(clasificar(500, { ok: true, procesados: 1 }).estado, RESULTADOS_ACTUALIZACION.INCIERTA)
  assert.equal(clasificar(200, null).estado, RESULTADOS_ACTUALIZACION.INCIERTA)
  assert.deepEqual(clasificar(200, { ok: false, error: 'Pack de compra inválido para el artículo 12892' }), { estado: 'RECHAZADA', error: 'Pack de compra inválido para el artículo 12892' })
  assert.deepEqual(clasificar(200, { conflictoCodigoProveedor: true, codigoProveedor: 'TEST12892', articuloActualID: 12892, articuloSolicitadoID: 12885, ok: false, error: 'Código de proveedor asignado a otro artículo' }), {
    estado: 'CONFLICTO_CODIGO', codigo: 'TEST12892', articuloActualId: 12892, articuloSolicitadoId: 12885, error: 'Código de proveedor asignado a otro artículo',
  })
  assert.deepEqual(clasificar(200, { ok: false, conflictoCodigoProveedor: true, duplicadosHistoricos: true, codigoProveedor: 'TEST12892', cantidadConflictos: 2, error: 'El código está asignado a varios artículos' }), {
    estado: 'DUPLICADOS_HISTORICOS', codigo: 'TEST12892', cantidadConflictos: 2, error: 'El código está asignado a varios artículos',
  })
})

test('contrato: una sola solicitud POST a la ruta del procedimiento con items de un elemento; un fallo de transporte es INCIERTA y no se reintenta', async () => {
  const sim = crearWebDevSimulado({ relaciones: [] })
  const cliente = crearArticulosProveedoresWebDevService({ fetchImpl: sim.fetchImpl })
  const item = construirItemActualizacion({ articuloId: 12892, proveedorHfsqlId: 83, actualizarCodigo: true, codigoProveedor: 'TEST12892', actualizarPack: true, packCompra: 12 })
  assert.deepEqual(await cliente.actualizarRelacion({ windevApiUrl: URL_WEBDEV, item }), { estado: 'APLICADA', codigoReasignado: false })
  assert.equal(sim.posts().length, 1)
  assert.equal(sim.posts()[0].pathname, '/apicompras/articulos-proveedores/actualizar')
  assert.deepEqual(sim.posts()[0].cuerpo, { items: [item] })
  sim.fallaPost = 'PERDIDA_SIN_APLICAR'
  assert.equal((await cliente.actualizarRelacion({ windevApiUrl: URL_WEBDEV, item })).estado, RESULTADOS_ACTUALIZACION.INCIERTA)
  assert.equal(sim.posts().length, 2, 'un intento por llamada, sin reintento automático')
})

// ── Orquestación HFSQL → PostgreSQL → factura ────────────────────────────────────────────────────────────────────────────────────────────
test('confirmar relación inexistente: crea en HFSQL, aprende en PostgreSQL y guarda por factura, en ese orden', async () => {
  const t = montar()
  const resultado = await t.confirmar(1, { articuloId: 12892})
  assert.equal(resultado.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.deepEqual(t.eventos.map(([etapa]) => etapa), ['hfsql', 'aprendizaje', 'factura'])
  assert.deepEqual(t.webdevSim.posts()[0].cuerpo.items[0], { articulosID: 12892, proveedoresID: 83, actualizarCodigoProveedor: true, codigoProveedor: 'TEST12892', actualizarPackCompra: true, packCompra: 1 })
  assert.deepEqual(t.webdevSim.relacion(12892), { proveedorId: 83, articuloId: 12892, codigo: 'TEST12892', pack: 1 }, 'relación NUEVA: PackCompra = 1')
  assert.deepEqual(t.tablas.codigo.map(({ codigo_normalizado, hfsql_articulos_id, confirmado_por }) => [codigo_normalizado, hfsql_articulos_id, confirmado_por]), [['TEST12892', 12892, USUARIO]])
  assert.deepEqual(pick(t.presentaciones.guardado.get(1), ['estado', 'matchingCorrecto', 'articuloSesId', 'modoFacturacion', 'unidadesPorPack']), { estado: 'PENDIENTE', matchingCorrecto: true, articuloSesId: 12892, modoFacturacion: null, unidadesPorPack: null }, 'el artículo confirmado por el operador, sin modo ni unidades')
  assert.deepEqual([resultado.etapas.hfsql.estado, resultado.etapas.aprendizaje.estado, resultado.etapas.factura.estado], [ESTADOS_ETAPA.APLICADA, ESTADOS_ETAPA.APLICADA, ESTADOS_ETAPA.APLICADA])
})

test('relación ya correcta en HFSQL: no se reescribe ni se pregunta por su PackCompra; sólo se completa lo que falta (aprendizaje y factura)', async () => {
  const t = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }] })
  const resultado = await t.confirmar(1, { articuloId: 12892 })
  assert.equal(resultado.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.equal(resultado.etapas.hfsql.estado, ESTADOS_ETAPA.OMITIDA)
  assert.equal(t.webdevSim.posts().length, 0)
  assert.equal('packCompra' in resultado, false, 'el resultado no informa PackCompra')
  assert.equal(t.tablas.codigo.length, 1)
  assert.equal(t.presentaciones.guardado.get(1).articuloSesId, 12892)
  assert.equal(t.webdevSim.relacion(12892).pack, 12, 'conserva su PackCompra')
})

test('reintento idempotente: repetir una confirmación completa no vuelve a escribir en ninguna etapa ni duplica filas', async () => {
  const t = montar()
  await t.confirmar(1, { articuloId: 12892})
  const segunda = await t.confirmar(1, { articuloId: 12892})
  assert.equal(segunda.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.deepEqual([segunda.etapas.hfsql.estado, segunda.etapas.aprendizaje.estado, segunda.etapas.factura.estado], [ESTADOS_ETAPA.OMITIDA, ESTADOS_ETAPA.OMITIDA, ESTADOS_ETAPA.OMITIDA])
  assert.equal(t.webdevSim.posts().length, 1)
  assert.equal(t.webdevSim.filas.length, 1)
  assert.equal(t.tablas.codigo.length, 1)
  assert.equal(t.escrituras.length, 1)
})

test('fallo parcial tras HFSQL: el éxito de HFSQL se conserva, el renglón queda pendiente y el reintento ejecuta sólo PostgreSQL y factura', async () => {
  const t = montar({ fallarCrearCodigo: true })
  const fallido = await t.confirmar(1, { articuloId: 12892})
  assert.equal(fallido.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(fallido.motivo, MOTIVOS_PENDIENTE.ERROR_APRENDIZAJE)
  assert.equal(fallido.etapas.hfsql.estado, ESTADOS_ETAPA.APLICADA)
  assert.equal(t.presentaciones.guardado.size, 0, 'la factura no se toca si una etapa previa falló')
  assert.equal(t.webdevSim.relacion(12892).pack, 1)
  // El reintento: la causa del fallo desaparece (se reemplaza la base por una sana que comparte el mismo HFSQL).
  const sana = crearDb()
  const servicio = crearMatchingOperativoDocumentoService({
    webdev: crearArticulosProveedoresWebDevService({ fetchImpl: t.webdevSim.fetchImpl }), presentaciones: t.presentaciones,
    contextoService: { obtenerContexto: async () => ({ documento: { id: DOCUMENTO, proveedor: { id: PROVEEDOR_LOCAL } }, matching: RENGLONES }) },
    reservas: { validar: async () => ({}), conReservaVigente: async (_, operacion) => operacion() },
  })
  const reintento = await servicio.confirmarRenglon({ db: sana.db, empresaId: EMPRESA, windevApiUrl: URL_WEBDEV, documentoId: DOCUMENTO, numeroLinea: 1, usuarioId: USUARIO, cuerpo: { articuloId: 12892}, reserva: RESERVA_FALSA })
  assert.equal(reintento.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.equal(reintento.etapas.hfsql.estado, ESTADOS_ETAPA.OMITIDA)
  assert.equal(t.webdevSim.posts().length, 1, 'HFSQL no se reescribe')
  assert.equal(sana.tablas.codigo.length, 1)
})

test('fallo en la confirmación por factura: HFSQL y PostgreSQL se conservan y el reintento completa sólo la factura', async () => {
  const t = montar()
  t.presentaciones.fallarProxima = true
  const fallido = await t.confirmar(1, { articuloId: 12892})
  assert.equal(fallido.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(fallido.motivo, MOTIVOS_PENDIENTE.ERROR_FACTURA)
  assert.equal(t.tablas.codigo.length, 1)
  const reintento = await t.confirmar(1, { articuloId: 12892})
  assert.equal(reintento.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.deepEqual([reintento.etapas.hfsql.estado, reintento.etapas.aprendizaje.estado, reintento.etapas.factura.estado], [ESTADOS_ETAPA.OMITIDA, ESTADOS_ETAPA.OMITIDA, ESTADOS_ETAPA.APLICADA])
  assert.equal(t.webdevSim.posts().length, 1)
})

// ── Conflictos y reasignación ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const conTitularDelCodigo = () => montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }] })

test('conflicto de código: se traslada al operador, no modifica nada, no autoriza solo y no ejecuta PostgreSQL ni factura', async () => {
  const t = conTitularDelCodigo()
  const resultado = await t.confirmar(1, { articuloId: 12885})
  assert.equal(resultado.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(resultado.motivo, MOTIVOS_PENDIENTE.CONFLICTO_CODIGO)
  assert.equal(resultado.requiereAutorizacion, true)
  assert.deepEqual(resultado.conflicto, { codigo: 'TEST12892', articuloActualId: 12892, articuloSolicitadoId: 12885 })
  assert.equal(t.webdevSim.posts().length, 1, 'una única solicitud: nunca se reintenta con autorización')
  assert.equal('autorizarReasignacionCodigo' in t.webdevSim.posts()[0].cuerpo.items[0], false)
  assert.deepEqual(t.webdevSim.filas, [{ proveedorId: 83, articuloId: 12892, codigo: 'TEST12892', pack: 12 }])
  assert.equal(t.tablas.codigo.length, 0)
  assert.equal(t.presentaciones.guardado.size, 0)
})

test('reasignación autorizada expresamente: transfiere el código y AMBAS relaciones conservan su PackCompra (sin enviar pack) y completan las etapas', async () => {
  const t = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }, { articuloId: 12885, codigo: '0', pack: 6 }] })
  const conflicto = await t.confirmar(1, { articuloId: 12885 })
  assert.equal(conflicto.motivo, MOTIVOS_PENDIENTE.CONFLICTO_CODIGO)
  const resultado = await t.confirmar(1, { articuloId: 12885, reasignacion: { autorizada: true, articuloAnteriorId: 12892 } })
  assert.equal(resultado.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.equal(resultado.etapas.hfsql.codigoReasignado, true)
  assert.deepEqual(t.webdevSim.posts()[1].cuerpo.items[0], {
    articulosID: 12885, proveedoresID: 83, actualizarCodigoProveedor: true, codigoProveedor: 'TEST12892', actualizarPackCompra: false, autorizarReasignacionCodigo: true, articuloAnteriorID: 12892,
  })
  assert.deepEqual(t.webdevSim.relacion(12892), { proveedorId: 83, articuloId: 12892, codigo: '0', pack: 12 }, 'la relación anterior no se elimina y conserva su Pack')
  assert.deepEqual(t.webdevSim.relacion(12885), { proveedorId: 83, articuloId: 12885, codigo: 'TEST12892', pack: 6 }, 'la relación nueva titular conserva su Pack')
  assert.equal(t.tablas.codigo[0].hfsql_articulos_id, 12885)
})

test('reasignación hacia un artículo SIN relación: la relación se crea con PackCompra = 1 y la anterior conserva el suyo', async () => {
  const t = conTitularDelCodigo()
  const resultado = await t.confirmar(1, { articuloId: 12885, reasignacion: { autorizada: true, articuloAnteriorId: 12892 } })
  assert.equal(resultado.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.deepEqual(t.webdevSim.posts()[0].cuerpo.items[0], {
    articulosID: 12885, proveedoresID: 83, actualizarCodigoProveedor: true, codigoProveedor: 'TEST12892', actualizarPackCompra: true, packCompra: 1, autorizarReasignacionCodigo: true, articuloAnteriorID: 12892,
  })
  assert.deepEqual(t.webdevSim.relacion(12885), { proveedorId: 83, articuloId: 12885, codigo: 'TEST12892', pack: 1 })
  assert.equal(t.webdevSim.relacion(12892).pack, 12)
})

test('reasignación con articuloAnteriorId que ya no es el titular: WebDev devuelve el conflicto nuevamente y no cambia nada', async () => {
  const t = conTitularDelCodigo()
  const resultado = await t.confirmar(1, { articuloId: 12885, reasignacion: { autorizada: true, articuloAnteriorId: 9999 } })
  assert.equal(resultado.motivo, MOTIVOS_PENDIENTE.CONFLICTO_CODIGO)
  assert.equal(resultado.conflicto.articuloActualId, 12892)
  assert.equal(t.webdevSim.relacion(12892).codigo, 'TEST12892')
  assert.equal(t.webdevSim.relacion(12885), null)
  assert.equal(t.tablas.codigo.length, 0)
})

test('reasignación mal formada se rechaza antes de llamar a WebDev', async () => {
  const t = conTitularDelCodigo()
  for (const reasignacion of [{ autorizada: false, articuloAnteriorId: 12892 }, { autorizada: true }, true, 'si']) {
    await assert.rejects(t.confirmar(1, { articuloId: 12885, reasignacion }), { code: 'MATCHING_SOLICITUD_INVALIDA' })
  }
  assert.equal(t.webdevSim.llamadas.length, 0)
})

test('duplicados históricos: queda pendiente, sin ofrecer reasignación ni transferencias masivas', async () => {
  const t = montar({ relaciones: [{ articuloId: 100, codigo: 'TEST12892', pack: 1 }, { articuloId: 101, codigo: 'TEST12892', pack: 1 }] })
  const resultado = await t.confirmar(1, { articuloId: 12892})
  assert.equal(resultado.motivo, MOTIVOS_PENDIENTE.DUPLICADOS_HISTORICOS)
  assert.equal(resultado.requiereAutorizacion, false)
  assert.equal(resultado.conflicto.cantidadConflictos, 2)
  assert.equal(t.webdevSim.filas.length, 2)
  assert.equal(t.tablas.codigo.length, 0)
})

test('HTTP 200 con ok:false (error funcional) no es éxito: no aprende ni guarda por factura', async () => {
  const t = montar()
  const base = t.webdevSim.fetchImpl
  t.webdevSim.fetchImpl = async (url, opciones) => (opciones?.method === 'POST'
    ? { status: 200, ok: true, json: async () => ({ ok: false, error: 'Pack de compra inválido para el artículo 12892' }) }
    : base(url, opciones))
  const resultado = await t.confirmar(1, { articuloId: 12892})
  assert.equal(resultado.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(resultado.motivo, MOTIVOS_PENDIENTE.RECHAZADA_POR_WEBDEV)
  assert.match(resultado.error, /Pack de compra inválido/)
  assert.equal(t.tablas.codigo.length, 0)
  assert.equal(t.presentaciones.guardado.size, 0)
})

// ── Respuestas inciertas: reconciliar contra HFSQL antes de decidir ──────────────────────────────────────────────────────────────────────
test('respuesta perdida DESPUÉS de aplicar: se reconcilia contra HFSQL, no se reintenta el POST y el flujo continúa', async () => {
  const t = montar()
  t.webdevSim.fallaPost = 'PERDIDA_TRAS_APLICAR'
  const resultado = await t.confirmar(1, { articuloId: 12892})
  assert.equal(resultado.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.equal(resultado.etapas.hfsql.estado, ESTADOS_ETAPA.RECONCILIADA)
  assert.equal(t.webdevSim.posts().length, 1)
  assert.equal(t.webdevSim.filas.length, 1)
})

test('HTTP 500 tras aplicar y JSON inválido también se reconcilian como INCIERTA', async () => {
  for (const falla of ['HTTP500_TRAS_APLICAR', 'JSON_INVALIDO']) {
    const t = montar()
    t.webdevSim.fallaPost = falla
    const resultado = await t.confirmar(1, { articuloId: 12892})
    assert.equal(resultado.etapas.hfsql.estado, ESTADOS_ETAPA.RECONCILIADA, falla)
    assert.equal(resultado.estado, ESTADOS_RENGLON_MATCHING.GUARDADO, falla)
  }
})

test('respuesta perdida SIN aplicar: queda pendiente y reintentable; el reintento secuencial no duplica relaciones', async () => {
  const t = montar()
  t.webdevSim.fallaPost = 'PERDIDA_SIN_APLICAR'
  const fallido = await t.confirmar(1, { articuloId: 12892})
  assert.equal(fallido.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(fallido.motivo, MOTIVOS_PENDIENTE.NO_APLICADA)
  assert.equal(fallido.etapas.hfsql.reintentable, true)
  assert.equal(t.webdevSim.filas.length, 0)
  t.webdevSim.fallaPost = null
  assert.equal((await t.confirmar(1, { articuloId: 12892})).estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.equal(t.webdevSim.filas.length, 1)
})

test('respuesta incierta y HFSQL no verificable: no se asume nada (RESULTADO_INCIERTO) y no se escribe en PostgreSQL ni por factura', async () => {
  const t = montar()
  const base = t.webdevSim.fetchImpl
  let postEjecutado = false
  t.webdevSim.fetchImpl = async (url, opciones) => {
    if (opciones?.method === 'POST') { postEjecutado = true; throw new Error('socket hang up') }
    if (postEjecutado) throw new Error('timeout')
    return base(url, opciones)
  }
  const resultado = await t.confirmar(1, { articuloId: 12892})
  assert.equal(resultado.motivo, MOTIVOS_PENDIENTE.RESULTADO_INCIERTO)
  assert.equal(t.tablas.codigo.length, 0)
  assert.equal(t.presentaciones.guardado.size, 0)
})

test('HFSQL no verificable antes de escribir: ningún POST, ninguna etapa posterior', async () => {
  const t = montar()
  t.webdevSim.fallaLectura = true
  const resultado = await t.confirmar(1, { articuloId: 12892})
  assert.equal(resultado.motivo, MOTIVOS_PENDIENTE.HFSQL_NO_VERIFICABLE)
  assert.equal(t.webdevSim.posts().length, 0)
  assert.equal(t.tablas.codigo.length, 0)
})

// ── Código ausente y PackCompra ──
test('código ausente ("0", espacios, null): no se envía codigoProveedor, el aprendizaje es por descripción y la relación nueva se crea con PackCompra 1', async () => {
  for (const numeroLinea of [2, 3, 4]) {
    const t = montar()
    const resultado = await t.confirmar(numeroLinea, { articuloId: 12892 })
    assert.equal(resultado.estado, ESTADOS_RENGLON_MATCHING.GUARDADO, `línea ${numeroLinea}`)
    const item = t.webdevSim.posts()[0].cuerpo.items[0]
    assert.deepEqual(item, { articulosID: 12892, proveedoresID: 83, actualizarCodigoProveedor: false, actualizarPackCompra: true, packCompra: 1 })
    assert.equal(t.tablas.codigo.length, 0)
    assert.equal(t.tablas.descripcion.length, 1)
    assert.equal(t.tablas.descripcion[0].hfsql_articulos_id, 12892)
  }
})

test('PackCompra: una relación NUEVA se crea con PackCompra = 1 y no se pregunta nada al operador', async () => {
  const t = montar()
  const resultado = await t.confirmar(1, { articuloId: 12892 })
  assert.equal(resultado.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.equal(resultado.etapas.hfsql.relacionCreada, true)
  assert.equal(t.webdevSim.relacion(12892).pack, 1)
  assert.equal(PACK_COMPRA_RELACION_NUEVA, 1)
})

test('PackCompra: una relación EXISTENTE lo conserva, cualquiera sea su valor (1, 12, 0, decimal), al actualizar sólo su código: nunca se envía actualizarPackCompra', async () => {
  for (const pack of [1, 12, 0, 2.5, 144]) {
    const t = montar({ relaciones: [{ articuloId: 12892, codigo: '0', pack }] })
    const resultado = await t.confirmar(1, { articuloId: 12892 })
    assert.equal(resultado.estado, ESTADOS_RENGLON_MATCHING.GUARDADO, `pack ${pack}`)
    assert.deepEqual(t.webdevSim.posts()[0].cuerpo.items[0], { articulosID: 12892, proveedoresID: 83, actualizarCodigoProveedor: true, codigoProveedor: 'TEST12892', actualizarPackCompra: false }, `pack ${pack}`)
    assert.equal('packCompra' in t.webdevSim.posts()[0].cuerpo.items[0], false)
    assert.equal(t.webdevSim.relacion(12892).pack, pack, `el PackCompra ${pack} se conservó`)
  }
})

test('PackCompra: una relación existente con el código correcto no genera ninguna llamada de escritura, sea cual sea su PackCompra (0, decimal, negativo)', async () => {
  for (const pack of [0, 2.5, 12, -1]) {
    const t = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack }] })
    const resultado = await t.confirmar(1, { articuloId: 12892 })
    assert.equal(resultado.estado, ESTADOS_RENGLON_MATCHING.GUARDADO, `pack ${pack}`)
    assert.equal(resultado.etapas.hfsql.estado, ESTADOS_ETAPA.OMITIDA)
    assert.equal(t.webdevSim.posts().length, 0)
    assert.equal(t.webdevSim.relacion(12892).pack, pack)
  }
})

test('PackCompra: un cuerpo con packCompra (o cualquier otro campo) se rechaza sin tocar nada: el operador no informa PackCompra', async () => {
  const t = montar()
  for (const cuerpo of [{ articuloId: 12892, packCompra: 12 }, { articuloId: 12892, packCompra: 1 }, { articuloId: 12892, modoFacturacion: 'PACK' }]) {
    await assert.rejects(t.confirmar(1, cuerpo), { code: 'MATCHING_SOLICITUD_INVALIDA' })
  }
  assert.equal(t.webdevSim.llamadas.length, 0)
  assert.equal(t.escrituras.length, 0)
  assert.equal(t.presentaciones.guardado.size, 0)
})

test('etapa por factura: un registro vigente del circuito histórico con el mismo artículo (con su presentación) NO se reescribe; un artículo distinto sí lo reemplaza', async () => {
  const t = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }] })
  t.presentaciones.guardado.set(1, { numeroLinea: 1, estado: 'CONFIRMADO', matchingCorrecto: true, articuloSesId: 12892, modoFacturacion: 'PACK', unidadesPorPack: 12, vigencia: { vigente: true } })
  const resultado = await t.confirmar(1, { articuloId: 12892 })
  assert.equal(resultado.etapas.factura.estado, ESTADOS_ETAPA.OMITIDA)
  assert.deepEqual(pick(t.presentaciones.guardado.get(1), ['estado', 'modoFacturacion', 'unidadesPorPack']), { estado: 'CONFIRMADO', modoFacturacion: 'PACK', unidadesPorPack: 12 })
  const otro = montar()
  otro.presentaciones.guardado.set(1, { numeroLinea: 1, estado: 'CONFIRMADO', matchingCorrecto: true, articuloSesId: 999, modoFacturacion: 'PACK', unidadesPorPack: 12, vigencia: { vigente: true } })
  assert.equal((await otro.confirmar(1, { articuloId: 12892 })).etapas.factura.estado, ESTADOS_ETAPA.APLICADA)
  assert.equal(otro.presentaciones.guardado.get(1).articuloSesId, 12892)
})

test('solicitudes inválidas se rechazan sin tocar nada', async () => {
  const t = montar()
  for (const cuerpo of [{}, { articuloId: 0 }, { articuloId: '12892' }, { articuloId: 1, extra: true }, null]) {
    await assert.rejects(t.confirmar(1, cuerpo), { code: 'MATCHING_SOLICITUD_INVALIDA' })
  }
  await assert.rejects(t.confirmar(99, { articuloId: 1}), { status: 404 })
  assert.equal(t.webdevSim.llamadas.length, 0)
  assert.equal(t.escrituras.length, 0)
})

// ── Reserva exclusiva (B1) ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('reserva perdida: el error de dominio sale desde la sección protegida y no se llama a WebDev ni se escribe nada', async () => {
  const perdida = new ReservaDocumentoError('reserva vencida', 'RESERVA_VENCIDA')
  const t = montar({ reservas: { conReservaVigente: async () => { throw perdida } } })
  await assert.rejects(t.confirmar(1, { articuloId: 12892}), perdida)
  assert.equal(t.webdevSim.llamadas.length, 0)
  assert.equal(t.escrituras.length, 0)
  assert.equal(t.presentaciones.guardado.size, 0)
})

test('con la reserva REAL: un propietario vencido y reemplazado no persiste nada; el vigente sí', async () => {
  const almacen = crearAlmacenReservasMemoria()
  const reservas = crearReservaTrabajoDocumentoService({ obtenerAlmacen: () => almacen, nuevoToken: (() => { let n = 0; return () => `token_valido_${String(++n).padStart(8, '0')}` })() })
  const t = montar({ reservas })
  const baseReserva = { db: t.db, empresaId: EMPRESA, documentoId: DOCUMENTO }
  const ana = await reservas.adquirir({ ...baseReserva, usuarioId: USUARIO, login: 'ana', instanciaId: 'pestana_ana_1', token: null })
  const ok = await t.confirmar(1, { articuloId: 12892}, { reserva: { token: ana.token, instanciaId: 'pestana_ana_1' } })
  assert.equal(ok.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  almacen.reloj.avanzar(31 * 60 * 1000)
  const beto = await reservas.adquirir({ ...baseReserva, usuarioId: '33333333-3333-4333-8333-333333333333', login: 'beto', instanciaId: 'pestana_beto_1', token: null })
  const postsAntes = t.webdevSim.posts().length
  await assert.rejects(t.confirmar(2, { articuloId: 12900}, { reserva: { token: ana.token, instanciaId: 'pestana_ana_1' } }), { code: 'RESERVA_INVALIDA' })
  assert.equal(t.webdevSim.posts().length, postsAntes, 'el propietario reemplazado no llega a HFSQL')
  const delNuevo = await t.confirmar(2, { articuloId: 12900}, { reserva: { token: beto.token, instanciaId: 'pestana_beto_1' } })
  assert.equal(delNuevo.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
})

test('dos confirmaciones simultáneas del mismo renglón se serializan: sólo la primera escribe', async () => {
  const t = montar()
  const [a, b] = await Promise.all([t.confirmar(1, { articuloId: 12892}), t.confirmar(1, { articuloId: 12892})])
  assert.equal(a.etapas.hfsql.estado, ESTADOS_ETAPA.APLICADA)
  assert.equal(b.etapas.hfsql.estado, ESTADOS_ETAPA.OMITIDA)
  assert.equal(t.webdevSim.posts().length, 1)
  assert.equal(t.webdevSim.filas.length, 1)
})

test('dos empresas: cada una usa su propia URL WebDev, su base y su archivo, sin cruzarse', async () => {
  const a = montar()
  const b = montar()
  await Promise.all([a.confirmar(1, { articuloId: 12892}), b.confirmar(1, { articuloId: 555})])
  assert.equal(a.webdevSim.relacion(12892).pack, 1)
  assert.equal(a.webdevSim.relacion(555), null)
  assert.equal(b.webdevSim.relacion(555).pack, 1)
  assert.equal(b.webdevSim.relacion(12892), null)
  assert.equal(a.tablas.codigo[0].hfsql_articulos_id, 12892)
  assert.equal(b.tablas.codigo[0].hfsql_articulos_id, 555)
})

// ── Contrato de consulta por código de proveedor (obtenerArticuloPorCodigoProveedor) ────────────────────────────────────────────────────
const clienteConRespuesta = (cuerpo, status = 200) => crearArticulosProveedoresWebDevService({ fetchImpl: async () => ({ status, ok: status === 200, json: async () => cuerpo }) })
const consultaPorCodigo = (cliente) => cliente.buscarArticulosPorCodigo({ windevApiUrl: URL_WEBDEV, proveedorHfsqlId: 83, codigoProveedor: 'TEST12892' })

test('consulta por código: devuelve todos los artículos del array, sin descartar filas por «relacion_existe» (el procedimiento no lo asigna) y sin duplicar ids', async () => {
  const filas = [
    { articulos_id: 100, descripcion: 'A', artic_proveed_id: 'TEST12892', pack_compra: 6, precio_costo_proveedor: 10 },
    { articulos_id: 101, descripcion: 'B', artic_proveed_id: 'TEST12892', pack_compra: 0, precio_costo_proveedor: 0, relacion_existe: false },
    { articulos_id: 100, descripcion: 'A', artic_proveed_id: 'TEST12892' },
  ]
  assert.deepEqual(await consultaPorCodigo(clienteConRespuesta(filas)), [100, 101])
})

test('consulta por código: un array vacío es ausencia de relaciones; un objeto con «error» o un HTTP/JSON inválido NO lo es (se lanza y no se asume ausencia)', async () => {
  assert.deepEqual(await consultaPorCodigo(clienteConRespuesta([])), [])
  for (const cuerpo of [{ error: 'Error de lectura inicial de HFSQL' }, [{ error: 'falló la consulta' }]]) {
    await assert.rejects(consultaPorCodigo(clienteConRespuesta(cuerpo)), { code: 'WINDEV_LECTURA_FALLIDA' })
  }
  await assert.rejects(consultaPorCodigo(clienteConRespuesta([], 500)), { code: 'WINDEV_LECTURA_FALLIDA' })
  await assert.rejects(consultaPorCodigo(crearArticulosProveedoresWebDevService({ fetchImpl: async () => ({ status: 200, ok: true, json: async () => { throw new SyntaxError('x') } }) })), { code: 'WINDEV_LECTURA_FALLIDA' })
})

test('reconciliación: un objeto «error» en la consulta por código es HFSQL no verificable (no ausencia): el aprendizaje no pasa a candidato ni se acepta como resuelto', async () => {
  const t = montar({ aprendizajeCodigo: [{ codigo_normalizado: 'TEST12892', hfsql_articulos_id: 12892 }] })
  const base = t.webdevSim.fetchImpl
  t.webdevSim.fetchImpl = async (url, opciones) => (/por-proveedor/.test(url) ? { status: 200, ok: true, json: async () => ({ error: 'Error al leer HFSQL' }) } : base(url, opciones))
  const r = await t.reconciliar(1)
  assert.deepEqual([r.estado, r.motivo, r.articuloId], [ESTADOS_RENGLON_MATCHING.PENDIENTE, MOTIVOS_PENDIENTE.HFSQL_NO_VERIFICABLE, null])
  sinEscrituras(t)
})

test('verificación individual: la relación se lee de por-id (relacion_existe), no de la consulta por código', async () => {
  const t = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }] })
  await t.reconciliar(1)
  const rutas = t.webdevSim.llamadas.map(({ pathname }) => pathname)
  assert.ok(rutas.some((ruta) => ruta.endsWith("/por-proveedor/83/TEST12892")))
  assert.ok(rutas.some((ruta) => ruta.endsWith("/por-id/83/12892")))
})

test('B1: la confirmación SIN reserva se rechaza (RESERVA_REQUERIDA) con la exigencia global activada o desactivada, antes de cualquier llamada o escritura', async () => {
  const original = process.env.SES_RESERVA_DOCUMENTO_EXIGIDA
  try {
    // La condición se fija explícitamente: el resultado no depende de la configuración local (.env) del entorno.
    for (const bandera of ['false', 'true']) {
      process.env.SES_RESERVA_DOCUMENTO_EXIGIDA = bandera
      const t = montar()
      for (const reserva of [null, undefined, {}, { token: '' }]) {
        await assert.rejects(t.confirmar(1, { articuloId: 12892}, { reserva }), { code: 'RESERVA_REQUERIDA', status: 409 }, `bandera ${bandera}`)
      }
      assert.equal(t.webdevSim.llamadas.length, 0)
      assert.equal(t.escrituras.length, 0)
      assert.equal(t.presentaciones.guardado.size, 0)
    }
  } finally {
    if (original === undefined) delete process.env.SES_RESERVA_DOCUMENTO_EXIGIDA
    else process.env.SES_RESERVA_DOCUMENTO_EXIGIDA = original
  }
})

test('B1: el guard de la ruta nueva exige el token SIEMPRE (bandera global desactivada) y las lecturas siguen pasando', async () => {
  const guard = crearExigirReservaEnMutaciones({ exigida: () => true, servicio: { validar: async () => assert.fail('sin token no se valida') } })
  const correr = (req) => new Promise((resolve) => guard({ headers: {}, params: { id: DOCUMENTO }, ...req }, {}, resolve))
  const rechazo = await correr({ method: 'POST' })
  assert.equal(rechazo?.code, 'RESERVA_REQUERIDA')
  assert.equal(await correr({ method: 'GET' }), undefined, 'la reconciliación es de sólo lectura')
  const rutas = await readFile(new URL('../src/routes/matchingOperativo.routes.js', import.meta.url), 'utf8')
  assert.ok(rutas.includes('crearExigirReservaEnMutaciones({ exigida: () => true })'))
})

test('B1: mientras la actualización externa HFSQL está en curso nadie puede adquirir la factura (aunque la reserva venza); al terminar, el competidor recién entra', async () => {
  const almacen = crearAlmacenReservasMemoria()
  const reservas = crearReservaTrabajoDocumentoService({ obtenerAlmacen: () => almacen, nuevoToken: (() => { let n = 0; return () => `token_valido_${String(++n).padStart(8, '0')}` })() })
  const t = montar({ reservas })
  const baseReserva = { db: t.db, empresaId: EMPRESA, documentoId: DOCUMENTO }
  const ana = await reservas.adquirir({ ...baseReserva, usuarioId: USUARIO, login: 'ana', instanciaId: 'pestana_ana_1', token: null })
  let liberarPost
  const compuerta = new Promise((resolver) => { liberarPost = resolver })
  const base = t.webdevSim.fetchImpl
  let postIniciado
  const iniciado = new Promise((resolver) => { postIniciado = resolver })
  t.webdevSim.fetchImpl = async (url, opciones) => {
    if (opciones?.method === 'POST') { postIniciado(); await compuerta }
    return base(url, opciones)
  }
  const orden = []
  const confirmacion = t.confirmar(1, { articuloId: 12892}, { reserva: { token: ana.token, instanciaId: 'pestana_ana_1' } }).then((r) => { orden.push('confirmada'); return r })
  await iniciado
  almacen.reloj.avanzar(31 * 60 * 1000) // la reserva de Ana vence mientras WebDev trabaja
  const adquisicion = reservas.adquirir({ ...baseReserva, usuarioId: '33333333-3333-4333-8333-333333333333', login: 'beto', instanciaId: 'pestana_beto_1', token: null }).then((r) => { orden.push('beto'); return r })
  for (let i = 0; i < 20; i += 1) await new Promise((resolver) => setImmediate(resolver))
  assert.deepEqual(orden, [], 'Beto espera: el advisory lock lo retiene la operación HFSQL en curso')
  liberarPost()
  assert.equal((await confirmacion).estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  const beto = await adquisicion
  assert.deepEqual(orden, ['confirmada', 'beto'])
  assert.equal(beto.titular.login, 'beto')
  assert.equal(t.webdevSim.filas.length, 1)
})

// ── Duplicados históricos aun con la relación correcta (B2) y coherencia entre lecturas (B3) ─────────────────────────────────────────────
test('B2: duplicado histórico con la relación seleccionada ya correcta: no se declara confirmado, sin escrituras en ninguna etapa', async () => {
  const t = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }, { articuloId: 100, codigo: 'TEST12892', pack: 1 }] })
  const resultado = await t.confirmar(1, { articuloId: 12892})
  assert.equal(resultado.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(resultado.motivo, MOTIVOS_PENDIENTE.DUPLICADOS_HISTORICOS)
  assert.equal(resultado.requiereAutorizacion, false)
  assert.equal(resultado.conflicto.cantidadConflictos, 1)
  assert.equal(t.webdevSim.posts().length, 0)
  assert.equal(t.escrituras.length, 0)
  assert.equal(t.presentaciones.guardado.size, 0)
})

test('B2: también cuando sólo hace falta actualizar el PackCompra (el código ya coincide, WebDev no lo verificaría) y sin informar PackCompra', async () => {
  const duplicados = [{ articuloId: 12892, codigo: 'TEST12892', pack: 6 }, { articuloId: 100, codigo: 'TEST12892', pack: 1 }, { articuloId: 101, codigo: 'TEST12892', pack: 1 }]
  const solo = montar({ relaciones: duplicados })
  const a = await solo.confirmar(1, { articuloId: 12892})
  assert.equal(a.motivo, MOTIVOS_PENDIENTE.DUPLICADOS_HISTORICOS)
  assert.equal(a.conflicto.cantidadConflictos, 2)
  assert.equal(solo.webdevSim.posts().length, 0)
  assert.equal(solo.webdevSim.relacion(12892).pack, 6, 'HFSQL no se modificó')
  const sinPack = montar({ relaciones: duplicados })
  assert.equal((await sinPack.confirmar(1, { articuloId: 12892 })).motivo, MOTIVOS_PENDIENTE.DUPLICADOS_HISTORICOS)
  assert.equal(sinPack.escrituras.length, 0)
})

test('B2: sin duplicados el renglón se confirma como antes; si la unicidad no puede verificarse o la consulta por código no incluye al artículo, queda pendiente', async () => {
  const limpio = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }] })
  assert.equal((await limpio.confirmar(1, { articuloId: 12892})).estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  const caida = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }] })
  const base = caida.webdevSim.fetchImpl
  caida.webdevSim.fetchImpl = async (url, opciones) => (/por-proveedor/.test(url) ? { status: 200, ok: true, json: async () => ({ error: 'Error al leer HFSQL' }) } : base(url, opciones))
  const r = await caida.confirmar(1, { articuloId: 12892})
  assert.equal(r.motivo, MOTIVOS_PENDIENTE.HFSQL_NO_VERIFICABLE)
  assert.equal(caida.escrituras.length, 0)
  const vacia = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }] })
  const baseVacia = vacia.webdevSim.fetchImpl
  vacia.webdevSim.fetchImpl = async (url, opciones) => (/por-proveedor/.test(url) ? { status: 200, ok: true, json: async () => [] } : baseVacia(url, opciones))
  const incompatible = await vacia.confirmar(1, { articuloId: 12892})
  assert.equal(incompatible.motivo, MOTIVOS_PENDIENTE.LECTURAS_HFSQL_INCOMPATIBLES)
  assert.equal(vacia.escrituras.length, 0)
})

test('B3: si entre la consulta por código y la relación individual el código cambia, el renglón NO se declara RESUELTO', async () => {
  for (const cambio of [{ codigo: 'OTRO999' }, { codigo: '0' }, { eliminar: true }]) {
    const t = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }], aprendizajeCodigo: [{ codigo_normalizado: 'TEST12892', hfsql_articulos_id: 12892 }] })
    const base = t.webdevSim.fetchImpl
    t.webdevSim.fetchImpl = async (url, opciones) => {
      const respuesta = await base(url, opciones)
      if (/por-proveedor/.test(url)) {
        if (cambio.eliminar) t.webdevSim.filas.length = 0
        else t.webdevSim.relacion(12892).codigo = cambio.codigo
      }
      return respuesta
    }
    const r = await t.reconciliar(1)
    assert.notEqual(r.estado, ESTADOS_RENGLON_MATCHING.RESUELTO, JSON.stringify(cambio))
    assert.deepEqual([r.estado, r.motivo, r.origen], [ESTADOS_RENGLON_MATCHING.PENDIENTE, MOTIVOS_PENDIENTE.LECTURAS_HFSQL_INCOMPATIBLES, 'HFSQL_LECTURAS_INCOMPATIBLES'], JSON.stringify(cambio))
    sinEscrituras(t)
  }
})

test('B3: con lecturas coherentes (mismo código, distinto uso de mayúsculas y espacios) sigue siendo RESUELTO', async () => {
  const t = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }], renglones: [{ numeroLinea: 1, codigoProveedor: '  test12892 ', descripcion: 'x' }] })
  const base = t.webdevSim.fetchImpl
  t.webdevSim.fetchImpl = async (url, opciones) => (/por-proveedor/.test(url) ? { status: 200, ok: true, json: async () => [{ articulos_id: 12892 }] } : base(url, opciones))
  assert.equal((await t.reconciliar(1)).estado, ESTADOS_RENGLON_MATCHING.RESUELTO)
})

// ── Gate previo a Terra (Preparación): verificarMatchingCompleto y procesarFactura ───────────────────────────────────────────────────
const CON_CONCEPTO = [
  { numeroLinea: 1, tipoLinea: 'ARTICULO', codigoProveedor: 'TEST12892', descripcion: 'Queso cremoso' },
  { numeroLinea: 2, tipoLinea: 'CONCEPTO', codigoProveedor: null, descripcion: 'Flete' },
  { numeroLinea: 3, tipoLinea: 'ARTICULO', codigoProveedor: '0', descripcion: 'Leche entera 1L' },
]
const verificar = (t) => t.servicio.verificarMatchingCompleto({ db: t.db, empresaId: EMPRESA, windevApiUrl: URL_WEBDEV, documentoId: DOCUMENTO })
const confirmadaConDosRenglones = async () => {
  const t = montar({ renglones: CON_CONCEPTO, relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }, { articuloId: 500, codigo: '0', pack: 6 }] })
  assert.equal((await t.confirmar(1, { articuloId: 12892 })).estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.equal((await t.confirmar(3, { articuloId: 500 })).estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  return t
}

test('gate: con todo renglón obligatorio confirmado y respaldado por HFSQL está completo; el concepto no exige artículo', async () => {
  const t = await confirmadaConDosRenglones()
  assert.deepEqual(await verificar(t), { completo: true, requeridos: 2, pendientes: [] })
})

test('gate: un renglón obligatorio sin confirmación por factura, o con una confirmación no vigente, bloquea', async () => {
  const sin = montar({ renglones: CON_CONCEPTO })
  const r = await verificar(sin)
  assert.equal(r.completo, false)
  assert.deepEqual(r.pendientes.map(({ numeroLinea, motivo }) => [numeroLinea, motivo]), [[1, MOTIVOS_PENDIENTE.SIN_CONFIRMACION], [3, MOTIVOS_PENDIENTE.SIN_CONFIRMACION]])
  const t = await confirmadaConDosRenglones()
  t.presentaciones.guardado.get(1).vigencia = { vigente: false }
  t.presentaciones.guardado.get(3).matchingCorrecto = false
  const b = await verificar(t)
  assert.deepEqual(b.pendientes.map(({ numeroLinea }) => numeroLinea), [1, 3])
  assert.ok(b.pendientes.every(({ motivo }) => motivo === MOTIVOS_PENDIENTE.SIN_CONFIRMACION))
})

test('gate: se verifica contra HFSQL AHORA — código perdido, duplicado histórico o relación inexistente bloquean; un PackCompra distinto o inválido NO bloquea', async () => {
  const pack = await confirmadaConDosRenglones()
  pack.webdevSim.relacion(12892).pack = 24
  pack.webdevSim.relacion(500).pack = 0
  assert.deepEqual(await verificar(pack), { completo: true, requeridos: 2, pendientes: [] }, 'el PackCompra no se compara ni se exige')
  const codigo = await confirmadaConDosRenglones()
  codigo.webdevSim.relacion(12892).codigo = '0'
  assert.deepEqual((await verificar(codigo)).pendientes.map(({ numeroLinea, motivo }) => [numeroLinea, motivo]), [[1, MOTIVOS_PENDIENTE.RELACION_NO_COINCIDE]])
  const duplicado = await confirmadaConDosRenglones()
  duplicado.webdevSim.filas.push({ proveedorId: 83, articuloId: 77, codigo: 'TEST12892', pack: 1 })
  assert.deepEqual((await verificar(duplicado)).pendientes.map(({ numeroLinea, motivo }) => [numeroLinea, motivo]), [[1, MOTIVOS_PENDIENTE.DUPLICADOS_HISTORICOS]])
  const relacion = await confirmadaConDosRenglones()
  relacion.webdevSim.filas.splice(relacion.webdevSim.filas.findIndex((fila) => fila.articuloId === 500), 1)
  assert.deepEqual((await verificar(relacion)).pendientes.map(({ numeroLinea, motivo }) => [numeroLinea, motivo]), [[3, MOTIVOS_PENDIENTE.RELACION_NO_COINCIDE]])
})

test('gate: si HFSQL no puede leerse el renglón queda NO_VERIFICADO (nunca se asume que está bien)', async () => {
  const t = await confirmadaConDosRenglones()
  t.webdevSim.fallaLectura = true
  const r = await verificar(t)
  assert.equal(r.completo, false)
  assert.ok(r.pendientes.length === 2 && r.pendientes.every(({ motivo }) => motivo === MOTIVOS_PENDIENTE.NO_VERIFICADA))
})

test('gate: un registro del circuito histórico (CONFIRMADO con presentación UNIDAD o PACK, cualquier pack) vale igual: se exige el artículo confirmado y la relación en HFSQL, no el pack', async () => {
  const t = montar({ renglones: [CON_CONCEPTO[2]], relaciones: [{ articuloId: 500, codigo: '0', pack: 6 }] })
  for (const presentacion of [{ modoFacturacion: 'UNIDAD', unidadesPorPack: null }, { modoFacturacion: 'PACK', unidadesPorPack: 24 }, { modoFacturacion: null, unidadesPorPack: null }]) {
    t.presentaciones.guardado.set(3, { numeroLinea: 3, estado: 'CONFIRMADO', matchingCorrecto: true, articuloSesId: 500, ...presentacion, vigencia: { vigente: true } })
    assert.equal((await verificar(t)).completo, true, JSON.stringify(presentacion))
  }
  t.webdevSim.filas.length = 0
  assert.equal((await verificar(t)).completo, false, 'sin relación en HFSQL bloquea')
})

const crearRespuesta = () => {
  const res = { statusCode: 200, body: null, status(codigo) { this.statusCode = codigo; return this }, json(cuerpo) { this.body = cuerpo; return this } }
  return res
}
const ejecutarProcesar = async ({ verificacion, laboratorio2 }) => {
  const controlador = crearMatchingOperativoController({
    servicio: { verificarMatchingCompleto: async () => verificacion },
    laboratorio2,
  })
  const res = crearRespuesta()
  let error = null
  await controlador.procesarFactura({
    params: { id: DOCUMENTO }, body: {}, auth: { usuarioId: USUARIO }, reservaDocumento: { token: 'token_valido_00000001', instanciaId: 'pestana_ana_1' },
    prismaEmpresa: {}, contextoEmpresa: { empresaId: EMPRESA, windevApiUrl: URL_WEBDEV },
  }, res, (causa) => { error = causa })
  return { res, error }
}

test('procesar: con pendientes o no verificados responde 409 MATCHING_INCOMPLETO y NO consulta a Terra', async () => {
  let consultas = 0
  const { res } = await ejecutarProcesar({
    verificacion: { completo: false, requeridos: 3, pendientes: [{ numeroLinea: 2, motivo: 'SIN_CONFIRMACION', error: 'x' }] },
    laboratorio2: { consultar: async () => { consultas += 1; return {} } },
  })
  assert.equal(res.statusCode, 409)
  assert.equal(res.body.code, 'MATCHING_INCOMPLETO')
  assert.deepEqual(res.body.pendientes.map(({ numeroLinea }) => numeroLinea), [2])
  assert.equal(consultas, 0)
})

test('procesar: con el matching completo ejecuta la consulta económica EXISTENTE con la familia PROMPT_8.8_SIN_PACK (fija del servidor, sin modelo ni contexto) y bajo la reserva', async () => {
  const llamadas = []
  const { res, error } = await ejecutarProcesar({
    verificacion: { completo: true, requeridos: 3, pendientes: [] },
    laboratorio2: { consultar: async (parametros) => { llamadas.push(parametros); return { ejecucionId: 'e1', estado: 'COMPLETADA' } } },
  })
  assert.equal(error, null)
  assert.equal(llamadas.length, 1)
  assert.deepEqual(llamadas[0].cuerpo, { familia: 'FISCAL_AUTONOMA_SIN_PACK_1' })
  assert.equal(llamadas[0].reserva.token, 'token_valido_00000001')
  assert.equal(llamadas[0].usuarioId, USUARIO)
  assert.deepEqual([res.statusCode, res.body.ok, res.body.ejecucionId], [200, true, 'e1'])
})

test('procesar: la ruta pasa por el guard de reserva siempre exigida y no reemplaza ninguna ruta histórica', async () => {
  const rutas = await readFile(new URL('../src/routes/matchingOperativo.routes.js', import.meta.url), 'utf8')
  assert.ok(rutas.includes("router.post('/documentos/:id/procesar', procesarFactura)"))
  assert.ok(rutas.indexOf("crearExigirReservaEnMutaciones({ exigida: () => true })") < rutas.indexOf("router.post('/documentos/:id/procesar'"))
  const laboratorio2 = await readFile(new URL('../src/routes/laboratorio2.routes.js', import.meta.url), 'utf8')
  assert.equal(laboratorio2.includes('matching-operativo'), false)
})

// ── Reconciliación (matriz 8.1) ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const pick = (objeto, claves) => Object.fromEntries(claves.map((clave) => [clave, objeto?.[clave]]))
const sinEscrituras = (t) => {
  assert.equal(t.webdevSim.posts().length, 0)
  assert.equal(t.escrituras.length, 0)
  assert.equal(t.presentaciones.guardado.size, 0)
}

test('matriz: PostgreSQL y HFSQL identifican el mismo artículo → resolución automática', async () => {
  const t = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }], aprendizajeCodigo: [{ codigo_normalizado: 'TEST12892', hfsql_articulos_id: 12892 }] })
  const r = await t.reconciliar(1)
  assert.deepEqual([r.estado, r.origen, r.articuloId, r.aprendizajePendiente], [ESTADOS_RENGLON_MATCHING.RESUELTO, 'HFSQL_Y_APRENDIZAJE', 12892, false])
  sinEscrituras(t)
})

test('matriz: HFSQL único sin aprendizaje → resuelve y marca el aprendizaje como pendiente de completar', async () => {
  const t = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }] })
  const r = await t.reconciliar(1)
  assert.deepEqual([r.estado, r.origen, r.aprendizajePendiente], [ESTADOS_RENGLON_MATCHING.RESUELTO, 'HFSQL', true])
  sinEscrituras(t)
})

test('matriz: aprendizaje PostgreSQL que HFSQL no reconoce → sólo candidato (requiere confirmación)', async () => {
  const t = montar({ aprendizajeCodigo: [{ codigo_normalizado: 'TEST12892', hfsql_articulos_id: 12892 }] })
  const r = await t.reconciliar(1)
  assert.deepEqual([r.estado, r.origen, r.articuloId], [ESTADOS_RENGLON_MATCHING.CANDIDATO, 'APRENDIZAJE_NO_RESPALDADO_POR_HFSQL', 12892])
  sinEscrituras(t)
})

test('matriz: contradicción → prevalece HFSQL; el aprendizaje se actualiza recién al confirmar', async () => {
  const t = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack: 12 }], aprendizajeCodigo: [{ codigo_normalizado: 'TEST12892', hfsql_articulos_id: 555 }] })
  const r = await t.reconciliar(1)
  assert.deepEqual([r.estado, r.origen, r.articuloId, r.aprendizajePendiente], [ESTADOS_RENGLON_MATCHING.RESUELTO, 'HFSQL_PREVALECE_SOBRE_APRENDIZAJE', 12892, true])
  assert.equal(t.tablas.codigo[0].hfsql_articulos_id, 555, 'la reconciliación no escribe')
  const confirmado = await t.confirmar(1, { articuloId: 12892 })
  assert.equal(confirmado.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.equal(t.tablas.codigo[0].hfsql_articulos_id, 12892)
  assert.equal(t.webdevSim.posts().length, 0, 'la relación HFSQL ya era correcta')
})

test('matriz: varias relaciones en HFSQL → no se resuelve automáticamente, se listan los candidatos', async () => {
  const t = montar({ relaciones: [{ articuloId: 100, codigo: 'TEST12892', pack: 1 }, { articuloId: 101, codigo: 'TEST12892', pack: 1 }], aprendizajeCodigo: [{ codigo_normalizado: 'TEST12892', hfsql_articulos_id: 100 }] })
  const r = await t.reconciliar(1)
  assert.deepEqual([r.estado, r.origen, r.candidatos], [ESTADOS_RENGLON_MATCHING.PENDIENTE, 'HFSQL_MULTIPLE', [100, 101]])
  sinEscrituras(t)
})

test('matriz: la relación HFSQL se acepta con cualquier PackCompra (0, decimal o ausente): resuelve igual', async () => {
  for (const pack of [0, 2.5, 12]) {
    const t = montar({ relaciones: [{ articuloId: 12892, codigo: 'TEST12892', pack }] })
    const r = await t.reconciliar(1)
    assert.deepEqual([r.estado, r.motivo], [ESTADOS_RENGLON_MATCHING.RESUELTO, undefined], `pack ${pack}`)
  }
})

test('matriz: sin código utilizable el aprendizaje por descripción es sólo candidato y se informa su relación', async () => {
  for (const numeroLinea of [2, 3, 4]) {
    const renglon = RENGLONES[numeroLinea - 1]
    const t = montar({ relaciones: [{ articuloId: 12892, codigo: '0', pack: 6 }], aprendizajeDescripcion: [{ descripcion_normalizada: renglon.descripcion.toUpperCase(), hfsql_articulos_id: 12892 }] })
    const r = await t.reconciliar(numeroLinea)
    assert.deepEqual([r.estado, r.origen, r.articuloId, r.codigoUtilizable], [ESTADOS_RENGLON_MATCHING.CANDIDATO, 'APRENDIZAJE_DESCRIPCION', 12892, false], `línea ${numeroLinea}`)
    assert.equal(r.relacion.existe, true)
    assert.equal(t.webdevSim.llamadas.some(({ pathname }) => pathname.includes('por-proveedor')), false, 'sin código no se busca por código')
    sinEscrituras(t)
  }
})

test('matriz: sin evidencia alguna → pendiente; HFSQL caído → pendiente y no verificable (sin aceptar el aprendizaje como resuelto)', async () => {
  const vacia = montar()
  assert.equal((await vacia.reconciliar(1)).origen, 'SIN_EVIDENCIA')
  const caida = montar({ aprendizajeCodigo: [{ codigo_normalizado: 'TEST12892', hfsql_articulos_id: 12892 }] })
  caida.webdevSim.fallaLectura = true
  const r = await caida.reconciliar(1)
  assert.deepEqual([r.estado, r.motivo], [ESTADOS_RENGLON_MATCHING.PENDIENTE, MOTIVOS_PENDIENTE.HFSQL_NO_VERIFICABLE])
})

// ── Alcance y aislamiento ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('alcance: la ruta nueva pasa por el guard de reserva y el servicio no toca registración, OCR, economía ni el caché de artículos', async () => {
  const rutas = await readFile(new URL('../src/routes/matchingOperativo.routes.js', import.meta.url), 'utf8')
  assert.ok(rutas.includes("router.use('/documentos/:id', crearExigirReservaEnMutaciones({ exigida: () => true }))"))
  const servicio = await readFile(new URL('../src/services/matchingOperativoDocumentoService.js', import.meta.url), 'utf8')
  for (const prohibido of [/comprobantes\.controller/, /compras_articulos_cache/, /laboratorio2Service/, /extractor/i, /prompt/i, /openai/i]) {
    assert.equal(prohibido.test(servicio), false, String(prohibido))
  }
  const index = await readFile(new URL('../index.js', import.meta.url), 'utf8')
  assert.match(index, /app\.use\('\/api\/matching-operativo', matchingOperativoRouter\)/)
})
