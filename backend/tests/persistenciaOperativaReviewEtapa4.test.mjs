import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import { FAMILIA_FISCAL_AUTONOMA_SIN_PACK, crearLaboratorio2Service } from '../src/services/laboratorio2Service.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { ReservaDocumentoError, crearReservaTrabajoDocumentoService } from '../src/services/reservaTrabajoDocumentoService.js'
import { crearLaboratorio2Controller } from '../src/controllers/laboratorio2.controller.js'
import { crearMatchingOperativoController } from '../src/controllers/matchingOperativo.controller.js'
import { crearAlmacenReservasMemoria } from './helpers/almacenesReservaMemoria.mjs'
import { crearEjecucionesOperativasEnMemoria } from './helpers/ejecucionesOperativasMemoria.mjs'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// Etapa 4 de la consolidación de persistencia operativa: la confirmación del Review operativo se guarda en la ejecución (PostgreSQL) bajo la reserva y el `tx`
// (aquí con el repositorio REAL sobre un cliente en memoria; las pruebas contra PostgreSQL real están en persistenciaOperativaReviewPostgresReal).
// Sin red, sin base y con OpenAI simulado (nunca se consulta a la IA real).
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ANA = { usuarioId: '22222222-2222-4222-8222-222222222222', login: 'ana' }
const BETO = { usuarioId: '33333333-3333-4333-8333-333333333333', login: 'beto' }
const VENCIMIENTO = 30 * 60 * 1000
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const REQUERIDOS = [2, 3, 4, 5, 6]
const db = new Proxy({}, {
  get: (_, tabla) => {
    if (tabla === '$queryRaw') return async () => []
    if (tabla !== 'compras_proveedores') throw new Error(`acceso no permitido: ${String(tabla)}`)
    return { findUnique: async () => ({ hfsql_proveedores_id: 555 }) }
  },
})
const base = () => ({ db, id: DOCUMENTO_ID, empresaId: EMPRESA, windevApiUrl: 'http://windev.test' })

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


const armar = ({ crear = async () => respuestaValida(), laboratorio = false, nuevoId, archivosExperimentales: archivosInyectados } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-etapa3-'))
  const almacenReservas = crearAlmacenReservasMemoria()
  const operativas = crearEjecucionesOperativasEnMemoria({ nuevoId })
  const contextoService = { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: async () => pdfFactura() }
  const presentaciones = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => dir, ahora: () => new Date('2026-11-12T12:00:00.000Z') })
  const interpretacion = crearLaboratorioIaInterpretacionService({
    contextoService,
    crearCliente: () => { throw new Error('el servicio de preparación no debe consultar a la IA') },
    obtenerConfig: () => { throw new Error('sin configuración') },
    fetchImpl: async (url) => ({ ok: true, json: async () => [{ ...fichaWinDev(Number(String(url).split('/').pop())), pack_compra: 12, precio_costo: 100, precio_costo_proveedor: 666666.66 }] }),
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir }),
  })
  const estadoTerra = { llamadas: [], transaccionesAbiertasAlResponder: null, filasAlResponder: null }
  const cliente = {
    responses: {
      create: async (solicitud) => {
        estadoTerra.llamadas.push(structuredClone(solicitud))
        estadoTerra.transaccionesAbiertasAlResponder = seguimiento.abiertas
        estadoTerra.filasAlResponder = [...operativas.memoria.filas.values()].map((fila) => fila.estado)
        const json = await crear(solicitud)
        return { id: 'resp_sintetica', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }, output_text: JSON.stringify(json) }
      },
    },
    cerrar: async () => {},
  }
  let n = 0
  const reservasReales = crearReservaTrabajoDocumentoService({
    obtenerAlmacen: () => almacenReservas,
    temporizacion: () => ({ vencimientoMs: VENCIMIENTO }),
    nuevoToken: () => `token_${String(++n).padStart(16, '0')}`,
  })
  // Cuenta las secciones transaccionales (conReservaVigente) abiertas: mientras Terra responde no debe haber ninguna.
  const seguimiento = { abiertas: 0, maximo: 0 }
  const reservas = {
    adquirir: (...a) => reservasReales.adquirir(...a),
    validar: (...a) => reservasReales.validar(...a),
    estado: (...a) => reservasReales.estado(...a),
    conReservaVigente: async (credenciales, operacion) => {
      seguimiento.abiertas += 1
      seguimiento.maximo = Math.max(seguimiento.maximo, seguimiento.abiertas)
      try { return await reservasReales.conReservaVigente(credenciales, operacion) } finally { seguimiento.abiertas -= 1 }
    },
  }
  const archivosExperimentales = archivosInyectados ?? crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') })
  const servicio = crearLaboratorio2Service({
    contextoService, presentacionesService: presentaciones, interpretacionService: interpretacion, crearCliente: () => cliente,
    obtenerConfig: () => ({ apiKey: 'clave-sintetica' }), guardaIA: { ejecutar: async (_ctx, accion) => accion() }, registrarIA: () => {},
    consultaHabilitada: () => false, laboratorioHabilitado: () => laboratorio, ahora: () => Date.parse('2026-12-06T12:00:00.000Z'), consultaOperativaHabilitada: () => true, cargarDatosOcr: async () => null, precios: () => null,
    ejecuciones: archivosExperimentales, ejecucionesOperativas: operativas.repo,
    modosDocumentales: crearModoDocumentalStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') }),
    reservas,
  })
  return { servicio, interpretacion, presentaciones, reservas, almacenReservas, reloj: almacenReservas.reloj, estadoTerra, seguimiento, operativas, dir, archivosExperimentales }
}
const PACKS = { 2: '1.000000', 3: '6.000000', 4: '12.000000', 5: '1.000000', 6: '1.000000' }
const guardarArticulos = async (presentaciones, conPacks = false) => {
  for (const numeroLinea of REQUERIDOS) {
    await presentaciones.guardar({
      ...base(), numeroLinea,
      cuerpo: { articuloSesId: ARTICULOS[numeroLinea], origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null, packCompraConfirmadoRevision: conPacks ? PACKS[numeroLinea] : null },
    })
  }
}
const adquirir = (reservas, quien, instanciaId) => reservas.adquirir({ db, empresaId: EMPRESA, documentoId: DOCUMENTO_ID, ...quien, instanciaId, token: null })
const reservaDe = (r) => ({ token: r.token, instanciaId: r.instanciaId })
const consultar = (ctx, reserva) => ctx.servicio.consultar({ ...base(), cuerpo: { familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK }, usuarioId: ANA.usuarioId, reserva, operativa: true })
const estados = async (ctx) => (await ctx.operativas.repo.listar({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID })).map(({ estado }) => estado)
const perdida = (e) => e.code === 'LABO2_RESERVA_PERDIDA' && e.status === 409
const sinArchivos = (ctx) => !existsSync(join(ctx.dir, 'laboratorio-2')) || readdirSync(join(ctx.dir, 'laboratorio-2')).length === 0
const preparado = async (opciones) => {
  const ctx = armar(opciones)
  await guardarArticulos(ctx.presentaciones)
  const ana = await adquirir(ctx.reservas, ANA, 'pestana_ana_1')
  return { ctx, ana }
}


const DECISIONES = { tributos: {}, iva: {}, totalCalculadoConfirmado: true }
const confirmar = (ctx, reserva, ejecucionId, cuerpo = { decisiones: DECISIONES, proveedorId: 7 }) => ctx.servicio.confirmarRevision({ ...base(), ejecucionId, usuarioId: ANA.usuarioId, cuerpo, reserva, operativa: true })
const fila = (ctx, ejecucionId) => ctx.operativas.repo.obtener({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID, ejecucionId })

test('confirmar: la confirmación queda DENTRO de la ejecución operativa (PostgreSQL), sigue COMPLETADA, conserva todo lo previo y la hidratación la devuelve', async () => {
  const { ctx, ana } = await preparado()
  const { ejecucionId } = await consultar(ctx, reservaDe(ana))
  const antes = await fila(ctx, ejecucionId)
  const resultado = await confirmar(ctx, reservaDe(ana), ejecucionId)
  assert.equal(resultado.ejecucionId, ejecucionId)
  assert.equal(resultado.confirmacionReview.proveedorId, 7)
  const despues = await fila(ctx, ejecucionId)
  assert.equal(despues.estado, 'COMPLETADA', 'no hay estado REVISADA')
  const { confirmacionReview, actualizadaEn, ...resto } = despues
  const { confirmacionReview: _c, actualizadaEn: _a, ...restoAntes } = antes
  assert.deepEqual(resto, restoAntes, 'todo el contenido previo (respuesta original, solicitud, métricas…) queda idéntico')
  assert.deepEqual(confirmacionReview, resultado.confirmacionReview)
  assert.equal(confirmacionReview.vinculo.pdfSha256, despues.versiones.pdfSha256)
  assert.equal(ctx.seguimiento.abiertas, 0)
  const fuente = await ctx.servicio.fuenteHidratacion({ db, id: DOCUMENTO_ID, empresaId: EMPRESA, familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK })
  assert.equal(fuente.ejecucionId, ejecucionId)
  assert.deepEqual(fuente.confirmacionReview.decisiones, { tributos: {}, totalCalculadoConfirmado: true }, 'recuperación de la confirmación persistida (normalizada por la validación)')
  assert.ok(sinArchivos(ctx), 'ningún archivo operativo')
})

test('confirmar exige la reserva de la factura y no escribe sin ella', async () => {
  const { ctx, ana } = await preparado()
  const { ejecucionId } = await consultar(ctx, reservaDe(ana))
  await assert.rejects(confirmar(ctx, null, ejecucionId), (e) => e.code === 'RESERVA_REQUERIDA')
  assert.equal((await fila(ctx, ejecucionId)).confirmacionReview ?? null, null)
})

test('una ejecución anterior (no vigente) no se puede confirmar: 409 y no se escribe nada', async () => {
  const { ctx, ana } = await preparado()
  const primera = await consultar(ctx, reservaDe(ana))
  const segunda = await consultar(ctx, reservaDe(ana))
  await assert.rejects(confirmar(ctx, reservaDe(ana), primera.ejecucionId), (e) => e.code === 'LABO2_EJECUCION_DESACTUALIZADA' && e.status === 409)
  assert.equal((await fila(ctx, primera.ejecucionId)).confirmacionReview ?? null, null)
  assert.equal((await confirmar(ctx, reservaDe(ana), segunda.ejecucionId)).ejecucionId, segunda.ejecucionId)
})

test('una ejecución INICIADA o FALLIDA más reciente NO desplaza a la última COMPLETADA, que sigue confirmable', async () => {
  const modo = { cae: false, pierdeReserva: false }
  const { ctx, ana } = await preparado({ crear: async () => {
    if (modo.cae) throw new Error('caída de Terra')
    if (modo.pierdeReserva) ctx.reloj.avanzar(VENCIMIENTO + 1)
    return respuestaValida()
  } })
  const completada = await consultar(ctx, reservaDe(ana))
  modo.cae = true
  await assert.rejects(consultar(ctx, reservaDe(ana)))
  modo.cae = false
  modo.pierdeReserva = true
  await assert.rejects(consultar(ctx, reservaDe(ana)), perdida)
  modo.pierdeReserva = false
  assert.deepEqual(await estados(ctx), ['INICIADA', 'FALLIDA', 'COMPLETADA'], 'la INICIADA y la FALLIDA son más recientes')
  const nueva = await adquirir(ctx.reservas, ANA, 'pestana_ana_1')
  assert.equal((await confirmar(ctx, reservaDe(nueva), completada.ejecucionId)).ejecucionId, completada.ejecucionId)
})

test('la última COMPLETADA inválida produce el error y NO se usa otra anterior (sin fallback); tampoco se confirma una anterior', async () => {
  const { ctx, ana } = await preparado()
  const primera = await consultar(ctx, reservaDe(ana))
  const segunda = await consultar(ctx, reservaDe(ana))
  // La más reciente deja de ser utilizable (estructura inválida).
  const filaDb = ctx.operativas.memoria.filas.get(segunda.ejecucionId)
  filaDb.contenido_json.estructura = { ...filaDb.contenido_json.estructura, valida: false }
  for (const id of [primera.ejecucionId, segunda.ejecucionId]) {
    await assert.rejects(confirmar(ctx, reservaDe(ana), id), (e) => e.code === 'LABO2_HIDRATACION_EJECUCION_NO_UTILIZABLE')
  }
  assert.equal((await fila(ctx, primera.ejecucionId)).confirmacionReview ?? null, null)
})

test('reserva vencida o reemplazada: la confirmación se rechaza y no escribe; el nuevo titular sí puede confirmar', async () => {
  const { ctx, ana } = await preparado()
  const { ejecucionId } = await consultar(ctx, reservaDe(ana))
  ctx.reloj.avanzar(VENCIMIENTO + 1)
  await assert.rejects(confirmar(ctx, reservaDe(ana), ejecucionId), (e) => e instanceof ReservaDocumentoError)
  const beto = await adquirir(ctx.reservas, BETO, 'pestana_beto_1')
  await assert.rejects(confirmar(ctx, reservaDe(ana), ejecucionId), (e) => e instanceof ReservaDocumentoError)
  assert.equal((await fila(ctx, ejecucionId)).confirmacionReview ?? null, null)
  assert.equal((await confirmar(ctx, reservaDe(beto), ejecucionId)).ejecucionId, ejecucionId)
})

test('fallo de escritura: no se informa éxito y la ejecución queda sin confirmación', async () => {
  const { ctx, ana } = await preparado()
  const { ejecucionId } = await consultar(ctx, reservaDe(ana))
  ctx.operativas.memoria.control.fallar = 'update'
  await assert.rejects(confirmar(ctx, reservaDe(ana), ejecucionId), /fallo simulado al actualizar/)
  ctx.operativas.memoria.control.fallar = null
  assert.equal((await fila(ctx, ejecucionId)).confirmacionReview ?? null, null)
})

test('commit revertido en silencio: se detecta releyendo, NO se informa éxito y la hidratación no ve ninguna confirmación', async () => {
  const { ctx, ana } = await preparado()
  const { ejecucionId } = await consultar(ctx, reservaDe(ana))
  ctx.operativas.memoria.control.descartar = 'update'
  await assert.rejects(confirmar(ctx, reservaDe(ana), ejecucionId), (e) => e.code === 'LABO2_CONFIRMACION_NO_PERSISTIDA')
  ctx.operativas.memoria.control.descartar = null
  const fuente = await ctx.servicio.fuenteHidratacion({ db, id: DOCUMENTO_ID, empresaId: EMPRESA, familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK })
  assert.equal(fuente.confirmacionReview, null)
})

test('falla sólo la relectura posterior al commit: error al llamador (no se informa éxito) y la ejecución COMPLETADA con su confirmación queda íntegra', async () => {
  const { ctx, ana } = await preparado()
  const { ejecucionId } = await consultar(ctx, reservaDe(ana))
  const repo = ctx.operativas.repo
  const obtener = repo.obtener
  let confirmada = false
  const actualizar = repo.actualizar
  repo.actualizar = async (datos) => { const r = await actualizar(datos); confirmada = true; return r }
  repo.obtener = async (datos) => { if (confirmada) throw new Error('fallo de lectura posterior al commit'); return obtener(datos) }
  await assert.rejects(confirmar(ctx, reservaDe(ana), ejecucionId), /fallo de lectura/)
  repo.obtener = obtener
  const despues = await fila(ctx, ejecucionId)
  assert.equal(despues.estado, 'COMPLETADA')
  assert.ok(despues.respuestaOriginal.json)
  assert.ok(despues.confirmacionReview)
})

test('la confirmación no modifica otra ejecución de otra empresa: con otra empresa la ejecución no se encuentra', async () => {
  const { ctx, ana } = await preparado()
  const { ejecucionId } = await consultar(ctx, reservaDe(ana))
  await assert.rejects(ctx.servicio.confirmarRevision({ ...base(), empresaId: '55555555-5555-4555-8555-555555555555', ejecucionId, usuarioId: ANA.usuarioId, cuerpo: { decisiones: DECISIONES }, reserva: reservaDe(ana) }))
  assert.equal((await fila(ctx, ejecucionId)).confirmacionReview ?? null, null)
})

test('una ejecución de la familia operativa que sólo existe en ARCHIVOS no es operativa ni confirmable (sin fallback): 404 con el laboratorio deshabilitado y nada se escribe', async () => {
  const { ctx, ana } = await preparado()
  const { ejecucionId } = await consultar(ctx, reservaDe(ana))
  const modelo = await fila(ctx, ejecucionId)
  const enArchivo = await ctx.archivosExperimentales.crear({ empresaId: EMPRESA, usuarioId: ANA.usuarioId, documento: modelo.documento, contenido: { versiones: modelo.versiones } })
  await assert.rejects(confirmarExperimental(ctx, reservaDe(ana), enArchivo.ejecucionId), (e) => e.status === 404)
  const [archivada] = await ctx.archivosExperimentales.listar({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID })
  assert.equal(archivada.confirmacionReview ?? null, null)
  assert.equal((await fila(ctx, ejecucionId)).confirmacionReview ?? null, null)
  await assert.rejects(confirmarExperimental(ctx, reservaDe(ana), '88888888-8888-4888-8888-888888888888'), (e) => e.status === 404)
})

test('re-confirmar conserva las correcciones ya confirmadas cuando el cuerpo no las trae, y el historial de otras ejecuciones queda intacto', async () => {
  const { ctx, ana } = await preparado()
  const primera = await consultar(ctx, reservaDe(ana))
  const segunda = await consultar(ctx, reservaDe(ana))
  await confirmar(ctx, reservaDe(ana), segunda.ejecucionId)
  const otra = await confirmar(ctx, reservaDe(ana), segunda.ejecucionId, { decisiones: { ...DECISIONES, totalCalculadoConfirmado: false }, proveedorId: 7 })
  assert.equal(otra.confirmacionReview.decisiones.totalCalculadoConfirmado, false)
  assert.equal((await fila(ctx, primera.ejecucionId)).confirmacionReview ?? null, null)
  assert.equal((await estados(ctx)).length, 2)
})

test('REGRESIÓN: confirmación previa, nuevas decisiones, MISMA marca temporal y rollback silencioso: no se informa éxito con la confirmación anterior y ésta queda íntegra', async () => {
  const { ctx, ana } = await preparado()
  const { ejecucionId } = await consultar(ctx, reservaDe(ana))
  await confirmar(ctx, reservaDe(ana), ejecucionId, { decisiones: { ...DECISIONES, totalCalculadoConfirmado: true }, proveedorId: 7 })
  const previa = structuredClone((await fila(ctx, ejecucionId)).confirmacionReview)
  ctx.operativas.memoria.control.descartar = 'update'
  await assert.rejects(confirmar(ctx, reservaDe(ana), ejecucionId, { decisiones: { ...DECISIONES, totalCalculadoConfirmado: false }, proveedorId: 7 }), (e) => e.code === 'LABO2_CONFIRMACION_NO_PERSISTIDA')
  ctx.operativas.memoria.control.descartar = null
  assert.deepEqual((await fila(ctx, ejecucionId)).confirmacionReview, previa, 'la confirmación anterior permanece íntegra')
})

// ── Frontera operativa / experimental (corrección de auditoría): el origen lo fija el backend (`operativa` sólo lo establece el controlador operativo).
const confirmarExperimental = (ctx, reserva, ejecucionId, cuerpo = { decisiones: DECISIONES, proveedorId: 7 }) => ctx.servicio.confirmarRevision({ ...base(), ejecucionId, usuarioId: ANA.usuarioId, cuerpo, reserva })
const espiarRepositorio = (ctx) => {
  const llamadas = []
  for (const nombre of ['crear', 'actualizar', 'obtener', 'listar', 'obtenerVigente']) {
    const original = ctx.operativas.repo[nombre]
    ctx.operativas.repo[nombre] = (...a) => { llamadas.push(nombre); return original(...a) }
  }
  return llamadas
}

test('FRONTERA: una confirmación EXPERIMENTAL con el UUID de una ejecución operativa y reserva válida no consulta ni modifica PostgreSQL', async () => {
  const { ctx, ana } = await preparado({ laboratorio: true })
  const { ejecucionId } = await consultar(ctx, reservaDe(ana))
  const antes = structuredClone(await fila(ctx, ejecucionId))
  const llamadas = espiarRepositorio(ctx)
  await assert.rejects(confirmarExperimental(ctx, reservaDe(ana), ejecucionId))
  assert.deepEqual(llamadas, [], 'el circuito experimental no accede a las ejecuciones operativas')
  assert.deepEqual(await fila(ctx, ejecucionId), antes)
})

test('FRONTERA: ningún indicador del cliente (cuerpo) cambia el circuito: «operativa», «familia» y «origen» enviados se ignoran', async () => {
  const { ctx, ana } = await preparado({ laboratorio: true })
  const { ejecucionId } = await consultar(ctx, reservaDe(ana))
  const antes = structuredClone(await fila(ctx, ejecucionId))
  const llamadas = espiarRepositorio(ctx)
  const cuerpo = { decisiones: DECISIONES, proveedorId: 7, operativa: true, familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK, origen: 'OPERATIVO' }
  await assert.rejects(confirmarExperimental(ctx, reservaDe(ana), ejecucionId, cuerpo))
  assert.deepEqual(llamadas, [])
  assert.deepEqual(await fila(ctx, ejecucionId), antes)
})

test('FRONTERA: la confirmación operativa funciona sin disponibilidad del almacenamiento experimental (que ni siquiera se consulta)', async () => {
  const caido = { listar: async () => { throw new Error('almacén experimental no disponible') }, crear: async () => { throw new Error('caído') }, actualizar: async () => { throw new Error('caído') }, obtener: async () => { throw new Error('caído') } }
  const { ctx, ana } = await preparado({ archivosExperimentales: caido })
  const { ejecucionId } = await consultar(ctx, reservaDe(ana))
  assert.equal((await confirmar(ctx, reservaDe(ana), ejecucionId)).ejecucionId, ejecucionId)
  assert.ok((await fila(ctx, ejecucionId)).confirmacionReview)
})

test('FRONTERA: un UUID coincidente en ambos almacenes no altera la separación: la operativa escribe sólo PostgreSQL y la experimental sólo archivos', async () => {
  const COMUN = '77777777-7777-4777-8777-777777777777'
  const dirArchivos = join(mkdtempSync(join(tmpdir(), 'labo2-etapa4-')), 'laboratorio-2')
  const archivos = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dirArchivos, nuevoId: () => COMUN })
  const { ctx, ana } = await preparado({ nuevoId: () => COMUN, archivosExperimentales: archivos })
  const { ejecucionId } = await consultar(ctx, reservaDe(ana))
  assert.equal(ejecucionId, COMUN)
  const modelo = await fila(ctx, COMUN)
  await archivos.crear({ empresaId: EMPRESA, usuarioId: ANA.usuarioId, documento: modelo.documento, contenido: { versiones: modelo.versiones } })
  const archivoAntes = structuredClone((await archivos.listar({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID }))[0])
  // Operativa: escribe PostgreSQL y no toca el archivo homónimo.
  await confirmar(ctx, reservaDe(ana), COMUN)
  assert.ok((await fila(ctx, COMUN)).confirmacionReview)
  assert.deepEqual((await archivos.listar({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID }))[0], archivoAntes)
})

test('FRONTERA: la ruta operativa exige la reserva aun con el laboratorio habilitado y la experimental con el laboratorio deshabilitado responde 404', async () => {
  const habilitado = await preparado({ laboratorio: true })
  const { ejecucionId } = await consultar(habilitado.ctx, reservaDe(habilitado.ana))
  await assert.rejects(confirmar(habilitado.ctx, null, ejecucionId), (e) => e.code === 'RESERVA_REQUERIDA')
  const deshabilitado = await preparado()
  const otra = await consultar(deshabilitado.ctx, reservaDe(deshabilitado.ana))
  await assert.rejects(confirmarExperimental(deshabilitado.ctx, reservaDe(deshabilitado.ana), otra.ejecucionId), (e) => e.status === 404)
})

test('FRONTERA (controladores): el origen lo fija el backend: el controlador operativo siempre envía operativa=true y el experimental jamás, aunque el cliente lo pida', async () => {
  const recibidos = []
  const servicio = { confirmarRevision: async (parametros) => { recibidos.push(parametros); return { ejecucionId: parametros.ejecucionId } } }
  const req = (extra = {}) => ({
    params: { id: DOCUMENTO_ID, ejecucionId: 'e1' }, prismaEmpresa: {}, contextoEmpresa: { empresaId: EMPRESA }, auth: { usuarioId: ANA.usuarioId }, reservaDocumento: { token: 't', instanciaId: 'i' },
    body: { decisiones: DECISIONES, operativa: false, origen: 'EXPERIMENTAL' }, query: { operativa: 'false', origen: 'EXPERIMENTAL' }, headers: { 'x-origen': 'EXPERIMENTAL', 'x-operativa': 'false' }, ...extra,
  })
  const res = () => ({ json() {} })
  await crearMatchingOperativoController({ laboratorio2: servicio }).confirmarRevision(req(), res(), (e) => { throw e })
  await crearLaboratorio2Controller({ service: servicio }).confirmarRevision(req({ body: { decisiones: DECISIONES, operativa: true }, query: { operativa: 'true' }, headers: { 'x-operativa': 'true' } }), res(), (e) => { throw e })
  assert.equal(recibidos[0].operativa, true)
  assert.notEqual(recibidos[1].operativa, true)
})
