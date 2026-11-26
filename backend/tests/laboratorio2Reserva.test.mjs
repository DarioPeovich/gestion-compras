import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import { crearLaboratorio2Service } from '../src/services/laboratorio2Service.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { ReservaDocumentoError, crearReservaTrabajoDocumentoService } from '../src/services/reservaTrabajoDocumentoService.js'
import { crearAlmacenReservasMemoria } from './helpers/almacenesReservaMemoria.mjs'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// Reserva exclusiva y consulta a Terra (Laboratorio 2, PROMPT_8.8 habitual): una respuesta tardía de un operador que perdió la reserva se descarta.
// Sin red, sin base y con OpenAI simulado (nunca se consulta a la IA real). Almacén de reservas en memoria con el contrato del de PostgreSQL.
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ANA = { usuarioId: '22222222-2222-4222-8222-222222222222', login: 'ana' }
const VENCIMIENTO = 30 * 60 * 1000
const BETO = { usuarioId: '33333333-3333-4333-8333-333333333333', login: 'beto' }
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
const db = dbSoloLectura()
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

// `crear` controla la respuesta de Terra: una función que devuelve una promesa (para tenerla colgada o resolverla a mano).
const armar = ({ crear = async () => respuestaValida(), almacenReservas = crearAlmacenReservasMemoria() } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-reserva-'))
  const ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') })
  const contextoService = { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: async () => pdfFactura() }
  const presentaciones = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => dir, ahora: () => new Date('2026-11-12T12:00:00.000Z') })
  const interpretacion = crearLaboratorioIaInterpretacionService({
    contextoService,
    crearCliente: () => { throw new Error('el servicio de preparación no debe consultar a la IA') },
    obtenerConfig: () => { throw new Error('sin configuración') },
    fetchImpl: async (url) => ({ ok: true, json: async () => [{ ...fichaWinDev(Number(String(url).split('/').pop())), pack_compra: 12, precio_costo: 100, precio_costo_proveedor: 666666.66 }] }),
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir }),
  })
  const llamadas = []
  const cliente = {
    responses: {
      create: async (solicitud) => {
        llamadas.push(structuredClone(solicitud))
        const json = await crear(solicitud)
        return { id: 'resp_sintetica', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }, output_text: JSON.stringify(json) }
      },
    },
    cerrar: async () => {},
  }
  let n = 0
  const reservas = crearReservaTrabajoDocumentoService({
    obtenerAlmacen: () => almacenReservas,
    temporizacion: () => ({ vencimientoMs: VENCIMIENTO }),
    nuevoToken: () => `token_${String(++n).padStart(16, '0')}`,
  })
  const servicio = crearLaboratorio2Service({
    contextoService, presentacionesService: presentaciones, interpretacionService: interpretacion, crearCliente: () => cliente,
    obtenerConfig: () => ({ apiKey: 'clave-sintetica' }), guardaIA: { ejecutar: async (_ctx, accion) => accion() }, registrarIA: () => {},
    consultaHabilitada: () => true, cargarDatosOcr: async () => null, precios: () => null,
    ejecuciones, modosDocumentales: crearModoDocumentalStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') }),
    reservas,
  })
  return { servicio, presentaciones, reservas, ejecuciones, almacenReservas, reloj: almacenReservas.reloj, llamadas }
}
const guardarArticulosYPacks = async (presentaciones) => {
  for (const numeroLinea of REQUERIDOS) {
    await presentaciones.guardar({
      ...base(), numeroLinea,
      cuerpo: { articuloSesId: ARTICULOS[numeroLinea], origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null, packCompraConfirmadoRevision: PACKS[numeroLinea] },
    })
  }
}
const adquirir = (reservas, quien, instanciaId, token = null) => reservas.adquirir({ db, empresaId: EMPRESA, documentoId: DOCUMENTO_ID, ...quien, instanciaId, token })
const reservaDe = (r) => ({ token: r.token, instanciaId: r.instanciaId })
const consultar = (servicio, reserva) => servicio.consultar({ ...base(), cuerpo: {}, usuarioId: ANA.usuarioId, reserva })
const estado = (reservas) => reservas.estado({ db, empresaId: EMPRESA, documentoId: DOCUMENTO_ID })

const estadoEjecuciones = async (ctx) => (await ctx.ejecuciones.listar({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID })).map(({ estado }) => estado)
const perdida = (e) => e.code === 'LABO2_RESERVA_PERDIDA' && e.status === 409

test('sin reserva (pantallas originales, exigencia desactivada) la consulta se comporta como siempre y no toca la reserva', async () => {
  const ctx = armar()
  await guardarArticulosYPacks(ctx.presentaciones)
  const resultado = await ctx.servicio.consultar({ ...base(), cuerpo: {}, usuarioId: ANA.usuarioId })
  assert.equal(resultado.estado, 'COMPLETADA')
  assert.equal(ctx.almacenReservas.transacciones, 0, 'ninguna operación de reserva')
  assert.equal(ctx.llamadas.length, 1)
})

test('con la reserva vigente la consulta se completa, se persiste como COMPLETADA y la reserva no se mantiene artificialmente (no hay marca ni latido de procesamiento)', async () => {
  const ctx = armar()
  await guardarArticulosYPacks(ctx.presentaciones)
  const ana = await adquirir(ctx.reservas, ANA, 'pestana_ana_1')
  const resultado = await consultar(ctx.servicio, reservaDe(ana))
  assert.equal(resultado.estado, 'COMPLETADA')
  assert.equal(resultado.guardada, true)
  assert.deepEqual(await estadoEjecuciones(ctx), ['COMPLETADA'])
  // La fila de reserva sólo tiene los campos de la reserva: no existe ninguna marca de procesamiento.
  assert.deepEqual(Object.keys([...ctx.almacenReservas.filas.values()][0]).sort(), ['adquiridaEn', 'documentoId', 'instanciaId', 'login', 'renovadaEn', 'token', 'usuarioId', 'venceEn', 'version'])
})

test('la reserva vence mientras Terra responde (nadie la tomó): el resultado tardío se DESCARTA, no se persiste ni se publica y se acepta perder la consulta', async () => {
  const ctx = armar({ crear: async () => { ctx.reloj.avanzar(VENCIMIENTO + 1); return respuestaValida() } })
  await guardarArticulosYPacks(ctx.presentaciones)
  const ana = await adquirir(ctx.reservas, ANA, 'pestana_ana_1')
  await assert.rejects(consultar(ctx.servicio, reservaDe(ana)), perdida)
  assert.equal(ctx.llamadas.length, 1, 'Terra respondió una vez (costo asumido)')
  assert.deepEqual(await estadoEjecuciones(ctx), ['INICIADA'], 'la ejecución no se publicó como COMPLETADA')
})

test('la reserva vence y OTRO operador la adquiere mientras Terra responde: el resultado tardío no toca el trabajo del nuevo operador', async () => {
  let beto = null
  const ctx = armar({ crear: async () => {
    ctx.reloj.avanzar(VENCIMIENTO + 1)
    beto = await adquirir(ctx.reservas, BETO, 'pestana_beto_1')
    return respuestaValida()
  } })
  await guardarArticulosYPacks(ctx.presentaciones)
  const ana = await adquirir(ctx.reservas, ANA, 'pestana_ana_1')
  await assert.rejects(consultar(ctx.servicio, reservaDe(ana)), perdida)
  assert.deepEqual(await estadoEjecuciones(ctx), ['INICIADA'], 'nada del operador anterior quedó como interpretación')
  // El nuevo titular conserva intacta su reserva y puede trabajar.
  assert.equal((await ctx.reservas.validar({ db, empresaId: EMPRESA, documentoId: DOCUMENTO_ID, token: beto.token, instanciaId: 'pestana_beto_1' })).login, 'beto')
  // Y la pestaña vencida ya no puede renovar ni validar.
  await assert.rejects(ctx.reservas.renovar({ db, empresaId: EMPRESA, documentoId: DOCUMENTO_ID, token: ana.token, instanciaId: 'pestana_ana_1' }), (e) => e instanceof ReservaDocumentoError && e.code === 'RESERVA_INVALIDA')
})

test('si no se puede verificar la propiedad (base de reservas caída) el resultado se descarta: falla cerrado', async () => {
  const ctx = armar({ crear: async () => { ctx.almacenReservas.fallarProxima = new Error('base de reservas no disponible'); return respuestaValida() } })
  await guardarArticulosYPacks(ctx.presentaciones)
  const ana = await adquirir(ctx.reservas, ANA, 'pestana_ana_1')
  await assert.rejects(consultar(ctx.servicio, reservaDe(ana)), perdida)
  assert.deepEqual(await estadoEjecuciones(ctx), ['INICIADA'])
})

test('no hay carrera entre la validación final de propiedad y la persistencia: un competidor espera a que termine la escritura y recién entonces adquiere', async () => {
  const ctx = armar()
  await guardarArticulosYPacks(ctx.presentaciones)
  const ana = await adquirir(ctx.reservas, ANA, 'pestana_ana_1')
  const eventos = []
  const actualizar = ctx.ejecuciones.actualizar.bind(ctx.ejecuciones)
  let competidor = null
  ctx.ejecuciones.actualizar = async (datos) => {
    const cambio = datos.cambios({})
    if (cambio.estado === 'COMPLETADA') {
      // Con la validación ya hecha y la escritura en curso, la reserva de Ana vence y Beto intenta tomarla: debe quedar detrás de la escritura.
      ctx.reloj.avanzar(VENCIMIENTO + 1)
      competidor = adquirir(ctx.reservas, BETO, 'pestana_beto_1').then((r) => { eventos.push('beto-adquiere'); return r })
      await new Promise((resolver) => setTimeout(resolver, 20))
      eventos.push('escritura-ana')
    }
    return actualizar(datos)
  }
  const resultado = await consultar(ctx.servicio, reservaDe(ana))
  assert.equal(resultado.estado, 'COMPLETADA')
  await competidor
  assert.deepEqual(eventos, ['escritura-ana', 'beto-adquiere'], 'la escritura terminó antes de que otro adquiriera')
})

test('si Terra falla, la ejecución queda FALLIDA sólo cuando la reserva sigue siendo propia', async () => {
  const propia = armar({ crear: async () => { throw new Error('timeout de red') } })
  await guardarArticulosYPacks(propia.presentaciones)
  const ana = await adquirir(propia.reservas, ANA, 'pestana_ana_1')
  await assert.rejects(consultar(propia.servicio, reservaDe(ana)))
  assert.deepEqual(await estadoEjecuciones(propia), ['FALLIDA'])
  const vencida = armar({ crear: async () => { vencida.reloj.avanzar(VENCIMIENTO + 1); throw new Error('timeout de red') } })
  await guardarArticulosYPacks(vencida.presentaciones)
  const ana2 = await adquirir(vencida.reservas, ANA, 'pestana_ana_1')
  await assert.rejects(consultar(vencida.servicio, reservaDe(ana2)))
  assert.deepEqual(await estadoEjecuciones(vencida), ['INICIADA'], 'una reserva perdida no escribe nada')
})
