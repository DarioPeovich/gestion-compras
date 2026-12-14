import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { construirRegistroIA } from '../src/services/iaContextualOperacion.js'
import { crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import { FAMILIA_FISCAL_AUTONOMA_SIN_PACK, crearLaboratorio2Service } from '../src/services/laboratorio2Service.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { ReservaDocumentoError, crearReservaTrabajoDocumentoService } from '../src/services/reservaTrabajoDocumentoService.js'
import { crearAlmacenReservasMemoria } from './helpers/almacenesReservaMemoria.mjs'
import { crearEjecucionesOperativasEnMemoria } from './helpers/ejecucionesOperativasMemoria.mjs'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// Etapa 3 de la consolidación de persistencia operativa: las ejecuciones del circuito OPERATIVO (familia sin PackCompra) se persisten con el repositorio
// PostgreSQL (aquí con el repositorio REAL sobre un cliente en memoria; las pruebas contra PostgreSQL real están en persistenciaOperativaEjecucionesPostgresReal).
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


const armar = ({ crear = async () => respuestaValida(), registrarIA = () => {} } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-etapa3-'))
  const almacenReservas = crearAlmacenReservasMemoria()
  const operativas = crearEjecucionesOperativasEnMemoria()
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
        return { id: 'resp_sintetica', _request_id: 'req_sintetico', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }, output_text: JSON.stringify(json) }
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
  const archivosExperimentales = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') })
  const servicio = crearLaboratorio2Service({
    contextoService, presentacionesService: presentaciones, interpretacionService: interpretacion, crearCliente: () => cliente,
    obtenerConfig: () => ({ apiKey: 'clave-sintetica' }), guardaIA: { ejecutar: async (_ctx, accion) => accion() }, registrarIA,
    consultaHabilitada: () => false, consultaOperativaHabilitada: () => true, cargarDatosOcr: async () => null, precios: () => null,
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

test('ciclo completo: INICIADA queda CONFIRMADA en PostgreSQL antes de llamar a Terra, sin transacción abierta mientras Terra responde, y el resultado se entrega ya persistido', async () => {
  const { ctx, ana } = await preparado()
  const resultado = await consultar(ctx, reservaDe(ana))
  assert.equal(ctx.estadoTerra.llamadas.length, 1)
  assert.deepEqual(ctx.estadoTerra.filasAlResponder, ['INICIADA'], 'la ejecución INICIADA ya estaba confirmada cuando Terra fue consultada')
  assert.equal(ctx.estadoTerra.transaccionesAbiertasAlResponder, 0, 'ninguna transacción abierta mientras se espera a Terra')
  assert.equal(ctx.seguimiento.maximo, 1, 'nunca dos secciones transaccionales a la vez')
  assert.equal(resultado.estado, 'COMPLETADA')
  assert.equal(resultado.guardada, true)
  const guardado = await ctx.operativas.repo.obtener({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID, ejecucionId: resultado.ejecucionId })
  assert.equal(guardado.estado, 'COMPLETADA')
  assert.equal(guardado.respuestaOriginal.json.version, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1)
  assert.equal(guardado.versiones.pdfSha256, guardado.documento.pdf.sha256)
  assert.ok(guardado.solicitud && guardado.metricas && guardado.entrada, 'solicitud reproducible, métricas y entrada conservadas')
  assert.ok(sinArchivos(ctx), 'no se escribió ningún archivo (ni experimental ni copia alternativa)')
})

test('el registro de la consulta operativa informa el modelo que respondió, los tokens y el identificador de la petición (nunca el modelo de la IA contextual)', async () => {
  const eventos = []
  const { ctx, ana } = await preparado({ registrarIA: (evento) => eventos.push(construirRegistroIA(evento)) })
  await consultar(ctx, reservaDe(ana))
  assert.equal(eventos.length, 1)
  const { resultado, modelo, requestId, usage } = eventos[0]
  assert.deepEqual({ resultado, modelo, requestId }, { resultado: 'ok', modelo: 'gpt-6.1-terra', requestId: 'req_sintetico' })
  assert.deepEqual(usage, { input_tokens: 10, output_tokens: 5, total_tokens: 15, reasoning_tokens: null })
})

test('si Terra falla sin responder, el registro informa el modelo solicitado y no inventa tokens', async () => {
  const eventos = []
  const { ctx, ana } = await preparado({ crear: async () => { throw new Error('corte sintético') }, registrarIA: (evento) => eventos.push(construirRegistroIA(evento)) })
  await assert.rejects(consultar(ctx, reservaDe(ana)))
  assert.equal(eventos.length, 1)
  assert.deepEqual({ resultado: eventos[0].resultado, modelo: eventos[0].modelo, usage: eventos[0].usage }, { resultado: 'error', modelo: 'gpt-6.1-terra', usage: null })
})

test('si la ejecución INICIADA no se puede persistir, NO se consulta a Terra', async () => {
  const { ctx, ana } = await preparado()
  ctx.operativas.memoria.control.fallar = 'create'
  await assert.rejects(consultar(ctx, reservaDe(ana)), /fallo simulado al crear/)
  assert.equal(ctx.estadoTerra.llamadas.length, 0)
  assert.deepEqual(await estados(ctx), [])
})

test('si el commit de la ejecución INICIADA se revierte en silencio, NO se consulta a Terra (verificación posterior)', async () => {
  const { ctx, ana } = await preparado()
  ctx.operativas.memoria.control.descartar = 'create'
  await assert.rejects(consultar(ctx, reservaDe(ana)), (e) => e.code === 'LABO2_EJECUCION_NO_PERSISTIDA')
  assert.equal(ctx.estadoTerra.llamadas.length, 0)
})

test('sin reserva vigente al iniciar, no se persiste nada y NO se consulta a Terra', async () => {
  const ctx = armar()
  await guardarArticulos(ctx.presentaciones)
  await assert.rejects(consultar(ctx, { token: 'token_inexistente000', instanciaId: 'pestana_x' }), (e) => e instanceof ReservaDocumentoError)
  assert.equal(ctx.estadoTerra.llamadas.length, 0)
  assert.deepEqual(await estados(ctx), [])
})

test('si Terra falla, la ejecución queda FALLIDA con su error y la consulta falla; con la reserva perdida no se escribe nada', async () => {
  const propia = await preparado({ crear: async () => { throw new Error('timeout de red') } })
  await assert.rejects(consultar(propia.ctx, reservaDe(propia.ana)))
  assert.deepEqual(await estados(propia.ctx), ['FALLIDA'])
  const [registro] = await propia.ctx.operativas.repo.listar({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID })
  assert.ok(registro.error?.codigo)
  const vencida = await preparado({ crear: async () => { vencida.ctx.reloj.avanzar(VENCIMIENTO + 1); throw new Error('timeout de red') } })
  await assert.rejects(consultar(vencida.ctx, reservaDe(vencida.ana)))
  assert.deepEqual(await estados(vencida.ctx), ['INICIADA'])
})

test('la reserva vence mientras Terra responde: el resultado se DESCARTA (no se persiste ni se entrega); si otro operador la toma, tampoco toca su trabajo', async () => {
  const vencida = await preparado({ crear: async () => { vencida.ctx.reloj.avanzar(VENCIMIENTO + 1); return respuestaValida() } })
  await assert.rejects(consultar(vencida.ctx, reservaDe(vencida.ana)), perdida)
  assert.deepEqual(await estados(vencida.ctx), ['INICIADA'])
  const reemplazada = await preparado({ crear: async () => { reemplazada.ctx.reloj.avanzar(VENCIMIENTO + 1); await adquirir(reemplazada.ctx.reservas, BETO, 'pestana_beto_1'); return respuestaValida() } })
  await assert.rejects(consultar(reemplazada.ctx, reservaDe(reemplazada.ana)), perdida)
  assert.deepEqual(await estados(reemplazada.ctx), ['INICIADA'])
})

test('Terra responde pero el resultado NO se puede persistir: el procesamiento falla, no se entrega ninguna interpretación revisable y no hay copia en archivos', async () => {
  const { ctx, ana } = await preparado({ crear: async () => { ctx.operativas.memoria.control.fallar = 'update'; return respuestaValida() } })
  await assert.rejects(consultar(ctx, reservaDe(ana)), (e) => e.code === 'LABO2_RESULTADO_NO_PERSISTIDO' && e.status === 500)
  assert.deepEqual(await estados(ctx), ['INICIADA'], 'nunca quedó COMPLETADA')
  assert.ok(sinArchivos(ctx))
})

test('commit del resultado revertido en silencio: se detecta releyendo y el resultado no se entrega como completo', async () => {
  const { ctx, ana } = await preparado({ crear: async () => { ctx.operativas.memoria.control.descartar = 'update'; return respuestaValida() } })
  await assert.rejects(consultar(ctx, reservaDe(ana)), (e) => e.code === 'LABO2_RESULTADO_NO_PERSISTIDO')
  assert.deepEqual(await estados(ctx), ['INICIADA'])
})

test('REGRESIÓN: COMPLETADA persistida y falla SÓLO la relectura posterior al commit: el llamador recibe error, pero la ejecución COMPLETADA se conserva íntegra (no se pisa con FALLIDA)', async () => {
  const { ctx, ana } = await preparado()
  const repo = ctx.operativas.repo
  const actualizar = repo.actualizar
  const obtener = repo.obtener
  let completada = false
  repo.actualizar = async (datos) => { const r = await actualizar(datos); if (r.estado === 'COMPLETADA') completada = true; return r }
  repo.obtener = async (datos) => { if (completada) throw new Error('fallo de lectura posterior al commit'); return obtener(datos) }
  await assert.rejects(consultar(ctx, reservaDe(ana)), (e) => e.code === 'LABO2_RESULTADO_NO_PERSISTIDO')
  repo.obtener = obtener
  const [fila] = await repo.listar({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID })
  assert.equal(fila.estado, 'COMPLETADA')
  assert.equal(fila.respuestaOriginal.json.version, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1)
  assert.ok(fila.respuestaProveedor?.id && fila.metricas && fila.estructura, 'respuesta del proveedor, métricas y estructura intactas')
  assert.equal(fila.error, null)
})

test('un fallo transitorio al persistir el resultado deja la ejecución FALLIDA cuando eso sí es persistible (sin entregar resultado)', async () => {
  let intentos = 0
  const { ctx, ana } = await preparado()
  const original = ctx.operativas.repo.actualizar
  ctx.operativas.repo.actualizar = async (datos) => {
    intentos += 1
    if (intentos === 1) throw new Error('fallo transitorio')
    return original(datos)
  }
  await assert.rejects(consultar(ctx, reservaDe(ana)), (e) => e.code === 'LABO2_RESULTADO_NO_PERSISTIDO')
  assert.deepEqual(await estados(ctx), ['FALLIDA'])
})

test('historial completo: cada consulta crea una ejecución nueva, no se pisan, y la vigente es la COMPLETADA más reciente (la más reciente prevalece)', async () => {
  const { ctx, ana } = await preparado()
  const primera = await consultar(ctx, reservaDe(ana))
  const segunda = await consultar(ctx, reservaDe(ana))
  assert.notEqual(primera.ejecucionId, segunda.ejecucionId)
  assert.deepEqual(await estados(ctx), ['COMPLETADA', 'COMPLETADA'])
  const fuente = await ctx.servicio.fuenteHidratacion({ db, id: DOCUMENTO_ID, empresaId: EMPRESA, familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK }).catch((e) => e)
  // La fuente (si la respuesta de prueba es utilizable) o el error de no utilizable apuntan a la ejecución más reciente, nunca a la primera.
  const idEnMensaje = fuente.ejecucionId ?? fuente.message
  assert.ok(String(idEnMensaje).includes(segunda.ejecucionId), 'la vigente es la más reciente')
})

test('las ejecuciones experimentales siguen en archivos y NO tocan PostgreSQL', async () => {
  const ctx = armar()
  await guardarArticulos(ctx.presentaciones, true)
  const servicio = crearLaboratorio2Service({
    contextoService: { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: async () => pdfFactura() },
    presentacionesService: ctx.presentaciones,
    interpretacionService: ctx.interpretacion,
    crearCliente: () => ({ responses: { create: async () => ({ id: 'r', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, usage: {}, output_text: JSON.stringify(respuestaValida()) }) }, cerrar: async () => {} }),
    obtenerConfig: () => ({ apiKey: 'clave-sintetica' }), guardaIA: { ejecutar: async (_c, accion) => accion() }, registrarIA: () => {},
    consultaHabilitada: () => true, cargarDatosOcr: async () => null, precios: () => null,
    ejecuciones: ctx.archivosExperimentales, ejecucionesOperativas: ctx.operativas.repo,
    modosDocumentales: crearModoDocumentalStore({ obtenerDirectorio: () => join(ctx.dir, 'laboratorio-2') }),
    reservas: ctx.reservas,
  })
  const experimental = await servicio.consultar({ ...base(), cuerpo: {}, usuarioId: ANA.usuarioId })
  assert.equal(experimental.estado, 'COMPLETADA')
  assert.equal((await ctx.archivosExperimentales.listar({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID })).length, 1, 'quedó en archivos')
  assert.deepEqual(await estados(ctx), [], 'nada experimental en la tabla operativa')
  assert.equal(ctx.operativas.memoria.filas.size, 0)
})
