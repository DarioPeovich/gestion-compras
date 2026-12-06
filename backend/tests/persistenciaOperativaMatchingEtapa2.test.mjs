import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { crearLaboratorioIaController } from '../src/controllers/laboratorioIa.controller.js'
import { crearMatchingOperativoController } from '../src/controllers/matchingOperativo.controller.js'
import { crearAlmacenPresentacionesPg, crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { crearLaboratorio2Service, FAMILIA_FISCAL_AUTONOMA_SIN_PACK } from '../src/services/laboratorio2Service.js'
import { ESTADOS_ETAPA, ESTADOS_RENGLON_MATCHING, MOTIVOS_PENDIENTE, crearMatchingOperativoDocumentoService } from '../src/services/matchingOperativoDocumentoService.js'
import { ReservaDocumentoError, crearReservaTrabajoDocumentoService } from '../src/services/reservaTrabajoDocumentoService.js'
import { crearArticulosProveedoresWebDevService } from '../src/services/articulosProveedoresWebDevService.js'
import { crearWebDevSimulado } from './helpers/webdevArticulosProveedoresSimulado.mjs'

// Etapa 2 de la consolidación de persistencia operativa (docs/01-Backend/11-…): contrato `conReservaVigente(credenciales, ({ tx }) => …)`, escritura final
// del matching con el `tx` de la reserva, semántica HFSQL → aprendizaje → matching y cableado operativo/experimental. Sin PostgreSQL ni red: dobles.
// Las pruebas sobre PostgreSQL real están en persistenciaOperativaMatchingPostgresReal.test.mjs.

const RAIZ = join(import.meta.dirname, '..')
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const DOCUMENTO = '494518be-e219-4cf8-b7bd-a7c4c2ae442c'
const USUARIO = '22222222-2222-4222-8222-222222222222'
const SHA = 'a'.repeat(64)
const TX = Object.freeze({ nombre: 'cliente-de-la-transaccion-de-la-reserva' })
const RESERVA = { token: 'token_falso_000000001', instanciaId: 'pestana_ana_1' }

// ── Reservas: contrato transaccional ─────────────────────────────────────────────────────────────────────────────────────────────────────
const fila = (extra = {}) => ({
  documentoId: DOCUMENTO, token: RESERVA.token, instanciaId: RESERVA.instanciaId, usuarioId: USUARIO, login: 'ana',
  adquiridaEn: new Date('2026-12-05T10:00:00Z'), renovadaEn: new Date('2026-12-05T10:00:00Z'), venceEn: new Date('2026-12-05T10:30:00Z'), version: 1, ...extra,
})
const almacenConCliente = (filaActual, opciones = {}) => ({
  transaccion: async (_id, operacion) => operacion({
    cliente: 'cliente' in opciones ? opciones.cliente : TX, ahora: async () => new Date('2026-12-05T10:10:00Z'), leer: async () => filaActual, guardar: async () => {}, borrar: async () => {},
  }),
})
const credenciales = { db: {}, empresaId: EMPRESA, documentoId: DOCUMENTO, ...RESERVA }

test('reservas: conReservaVigente entrega el cliente de la transacción que posee el lock como `tx` y devuelve el resultado de la operación', async () => {
  const reservas = crearReservaTrabajoDocumentoService({ obtenerAlmacen: () => almacenConCliente(fila()) })
  let recibido
  const resultado = await reservas.conReservaVigente(credenciales, async (argumento) => { recibido = argumento; return 'listo' })
  assert.equal(resultado, 'listo')
  assert.equal(recibido.tx, TX)
  assert.deepEqual(Object.keys(recibido), ['tx'], 'no se exponen las primitivas internas del almacén')
})

test('reservas: los consumidores que ignoran el argumento siguen funcionando y un almacén sin cliente entrega tx indefinido', async () => {
  const reservas = crearReservaTrabajoDocumentoService({ obtenerAlmacen: () => almacenConCliente(fila(), { cliente: undefined }) })
  assert.equal(await reservas.conReservaVigente(credenciales, () => 'ignora'), 'ignora')
  assert.equal(await reservas.conReservaVigente(credenciales, ({ tx }) => tx), undefined)
})

test('reservas: con la reserva vencida, ajena o inexistente la operación protegida NO se ejecuta', async () => {
  const casos = [
    ['vencida', fila({ venceEn: new Date('2026-12-05T10:05:00Z') }), 'RESERVA_VENCIDA'],
    ['ajena (otro token)', fila({ token: 'otro_token_00000000002' }), 'RESERVA_INVALIDA'],
    ['otra instancia', fila({ instanciaId: 'pestana_beto_1' }), 'RESERVA_INVALIDA'],
    ['inexistente', null, 'RESERVA_VENCIDA'],
  ]
  for (const [descripcion, filaActual, codigo] of casos) {
    const reservas = crearReservaTrabajoDocumentoService({ obtenerAlmacen: () => almacenConCliente(filaActual) })
    let ejecutada = false
    await assert.rejects(reservas.conReservaVigente(credenciales, async () => { ejecutada = true }), (error) => error instanceof ReservaDocumentoError && error.code === codigo, descripcion)
    assert.equal(ejecutada, false, descripcion)
  }
})

// ── Almacén PostgreSQL de presentaciones (matching operativo) ────────────────────────────────────────────────────────────────────────────
const identidad = { documentoId: DOCUMENTO, pdfSha256: SHA, ejecucionOrigen: null, ejecucionSha256: null, descripcion: 'x' }
const repositorioFalso = (contenido = null) => {
  const llamadas = []
  return {
    llamadas,
    obtener: async (args) => { llamadas.push(['obtener', args]); return contenido },
    guardar: async (args) => { llamadas.push(['guardar', args]); return args.contenido },
  }
}

test('almacén PostgreSQL: sin matching guardado devuelve el contenido vacío con la identidad del documento y lee con `tx` si se lo da (dentro de la sección protegida)', async () => {
  const repositorio = repositorioFalso()
  const almacen = crearAlmacenPresentacionesPg({ repositorio })
  const vacio = await almacen.leer({ db: 'DB', documentoId: DOCUMENTO, identidad })
  assert.deepEqual(vacio, { version: 'matching_presentaciones_integral_5_v1', documento: identidad, renglones: [] })
  await almacen.leer({ db: 'DB', tx: TX, documentoId: DOCUMENTO, identidad })
  assert.equal(repositorio.llamadas[0][1].db, 'DB')
  assert.equal(repositorio.llamadas[1][1].db, TX)
})

test('almacén PostgreSQL: versión desconocida u otro documento/PDF → 409 sin devolver contenido ajeno', async () => {
  const valido = { version: 'matching_presentaciones_integral_5_v1', documento: { documentoId: DOCUMENTO, pdfSha256: SHA }, renglones: [] }
  const casos = [
    ['versión', { ...valido, version: 'otra' }],
    ['otro documento', { ...valido, documento: { documentoId: '33333333-3333-4333-8333-333333333333', pdfSha256: SHA } }],
    ['otro PDF', { ...valido, documento: { documentoId: DOCUMENTO, pdfSha256: 'b'.repeat(64) } }],
  ]
  for (const [descripcion, contenido] of casos) {
    const almacen = crearAlmacenPresentacionesPg({ repositorio: repositorioFalso(contenido) })
    await assert.rejects(almacen.leer({ db: 'DB', documentoId: DOCUMENTO, identidad }), (error) => error.status === 409 && error.code === 'PRESENTACIONES_NO_VALIDAS', descripcion)
  }
  const bien = await crearAlmacenPresentacionesPg({ repositorio: repositorioFalso(valido) }).leer({ db: 'DB', documentoId: DOCUMENTO, identidad })
  assert.deepEqual(bien, valido)
})

test('almacén PostgreSQL: la escritura EXIGE `tx` (el Prisma exterior no la sustituye) y entrega al repositorio la misma fecha del evento', async () => {
  const repositorio = repositorioFalso()
  const almacen = crearAlmacenPresentacionesPg({ repositorio })
  const guardado = { version: 'matching_presentaciones_integral_5_v1', documento: identidad, renglones: [] }
  const fecha = new Date('2026-12-05T10:00:00.123Z')
  await assert.rejects(almacen.escribir({ documentoId: DOCUMENTO, guardado, fecha }), (error) => error.code === 'MATCHING_SIN_TRANSACCION')
  await assert.rejects(almacen.escribir({ tx: null, documentoId: DOCUMENTO, guardado, fecha }), (error) => error.code === 'MATCHING_SIN_TRANSACCION')
  assert.equal(repositorio.llamadas.length, 0, 'sin tx no se toca la base')
  await almacen.escribir({ tx: TX, documentoId: DOCUMENTO, guardado, fecha })
  assert.deepEqual(repositorio.llamadas, [['guardar', { tx: TX, documentoId: DOCUMENTO, contenido: guardado, fecha }]])
})

test('presentaciones con almacén PostgreSQL: guardar usa UNA fecha para el historial, el registro, `actualizadoEn` y el repositorio', async () => {
  const contexto = {
    documento: { id: DOCUMENTO, pdfSha256: SHA, proveedor: null, comprobante: null },
    evidencia: { renglones: [] },
    matching: [{ numeroLinea: 1, codigoProveedor: 'X1', descripcion: 'a', tipoLinea: 'ARTICULO' }],
  }
  const repositorio = repositorioFalso()
  let relojes = 0
  const servicio = crearLaboratorioIaPresentacionesService({
    contextoService: { obtenerContexto: async () => contexto },
    almacen: crearAlmacenPresentacionesPg({ repositorio }),
    ahora: () => new Date(Date.UTC(2026, 11, 5, 10, 0, 0, relojes++)),
  })
  await servicio.guardar({ db: 'DB', tx: TX, id: DOCUMENTO, empresaId: EMPRESA, numeroLinea: 1, cuerpo: { articuloSesId: 501, confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null } })
  const [, { tx, contenido, fecha }] = repositorio.llamadas.find(([nombre]) => nombre === 'guardar')
  assert.equal(tx, TX)
  assert.equal(relojes, 1, 'el reloj se consulta una sola vez por evento lógico')
  assert.equal(contenido.actualizadoEn, fecha.toISOString())
  assert.equal(contenido.renglones[0].confirmadoEn, null)
})

// ── Matching operativo: secuencia con tx ─────────────────────────────────────────────────────────────────────────────────────────────────
const RENGLON = { numeroLinea: 1, codigoProveedor: 'TEST501', descripcion: 'Queso', tipoLinea: 'ARTICULO' }
const PROVEEDOR_HFSQL = 83

const montar = ({ guardar, obtener, conReserva, relaciones = [], aprendizajeFalla = false } = {}) => {
  const eventos = []
  const webdev = crearWebDevSimulado({ relaciones: relaciones.map((r) => ({ proveedorId: PROVEEDOR_HFSQL, ...r })) })
  const baseFetch = webdev.fetchImpl
  webdev.fetchImpl = async (url, opciones) => { if (opciones?.method === 'POST') eventos.push('hfsql'); return baseFetch(url, opciones) }
  const guardados = new Map()
  const db = {
    compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: PROVEEDOR_HFSQL }) },
    compras_articulos_mapeo_codigo_proveedor: {
      findFirst: async () => null,
      create: async () => { if (aprendizajeFalla) throw new Error('conexión perdida'); eventos.push('aprendizaje') },
    },
    compras_articulos_mapeo_descripcion_proveedor: { findFirst: async () => null, create: async () => { eventos.push('aprendizaje') } },
  }
  const llamadasGuardar = []
  const presentaciones = {
    obtener: obtener ?? (async () => ({ renglones: [...guardados.values()] })),
    guardar: guardar ?? (async (args) => {
      llamadasGuardar.push(args)
      eventos.push('matching')
      guardados.set(args.numeroLinea, { numeroLinea: args.numeroLinea, matchingCorrecto: true, articuloSesId: args.cuerpo.articuloSesId, vigencia: { vigente: true, motivo: null } })
    }),
  }
  const reservas = { conReservaVigente: conReserva ?? (async (_credenciales, operacion) => operacion({ tx: TX })) }
  const servicio = crearMatchingOperativoDocumentoService({
    webdev: crearArticulosProveedoresWebDevService({ fetchImpl: (...args) => webdev.fetchImpl(...args) }),
    presentaciones,
    contextoService: { obtenerContexto: async () => ({ documento: { id: DOCUMENTO, proveedor: { id: 7 } }, matching: [RENGLON] }) },
    reservas,
    ahora: () => new Date('2026-12-05T10:00:00.000Z'),
  })
  const confirmar = () => servicio.confirmarRenglon({ db, empresaId: EMPRESA, windevApiUrl: 'http://windev.test', documentoId: DOCUMENTO, numeroLinea: 1, usuarioId: USUARIO, reserva: RESERVA, cuerpo: { articuloId: 501 } })
  return { servicio, eventos, llamadasGuardar, confirmar, webdev }
}

test('matching: la escritura final recibe el `tx` de la reserva y el orden es HFSQL → aprendizaje → matching', async () => {
  const e = montar()
  const r = await e.confirmar()
  assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.deepEqual(e.eventos, ['hfsql', 'aprendizaje', 'matching'])
  assert.equal(e.llamadasGuardar[0].tx, TX)
})

test('matching: sin transacción en la sección (reserva sin cliente) el matching no se persiste y se informa PENDIENTE/ERROR_FACTURA', async () => {
  const almacen = crearAlmacenPresentacionesPg({ repositorio: repositorioFalso() })
  const presentaciones = crearLaboratorioIaPresentacionesService({
    contextoService: { obtenerContexto: async () => ({ documento: { id: DOCUMENTO, pdfSha256: SHA }, evidencia: { renglones: [] }, matching: [RENGLON] }) },
    almacen,
  })
  const e = montar({ obtener: (args) => presentaciones.obtener(args), guardar: (args) => presentaciones.guardar(args), conReserva: async (_c, operacion) => operacion({}) })
  const r = await e.confirmar()
  assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(r.motivo, MOTIVOS_PENDIENTE.ERROR_FACTURA)
  assert.equal(r.etapas.hfsql.estado, ESTADOS_ETAPA.APLICADA, 'el efecto de HFSQL se conserva')
  assert.equal(r.etapas.aprendizaje.estado, ESTADOS_ETAPA.APLICADA, 'el aprendizaje se conserva')
})

test('matching: fallo del aprendizaje después de HFSQL → PENDIENTE/ERROR_APRENDIZAJE, sin intentar el matching por documento', async () => {
  const e = montar({ aprendizajeFalla: true })
  const r = await e.confirmar()
  assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(r.motivo, MOTIVOS_PENDIENTE.ERROR_APRENDIZAJE)
  assert.deepEqual(e.eventos, ['hfsql'])
  assert.equal(e.llamadasGuardar.length, 0)
})

test('matching: fallo de la persistencia del matching → PENDIENTE/ERROR_FACTURA; HFSQL y aprendizaje no se revierten; el detalle técnico no se expone', async () => {
  const e = montar({ guardar: async () => { throw new Error('relation "compras_documentos_matching_operativo" does not exist (SELECT secreto)') } })
  const r = await e.confirmar()
  assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(r.motivo, MOTIVOS_PENDIENTE.ERROR_FACTURA)
  assert.deepEqual(e.eventos, ['hfsql', 'aprendizaje'])
  assert.doesNotMatch(JSON.stringify(r), /relation|secreto|SELECT/)
})

test('matching: el commit de la sección falla DESPUÉS de la escritura → PENDIENTE/ERROR_FACTURA (no GUARDADO); HFSQL y aprendizaje se conservan', async () => {
  const e = montar({ conReserva: async (_c, operacion) => { await operacion({ tx: TX }); throw new Error('commit fallido') } })
  const r = await e.confirmar()
  assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(r.motivo, MOTIVOS_PENDIENTE.ERROR_FACTURA)
  assert.equal(r.etapas.factura.estado, ESTADOS_ETAPA.ERROR)
  assert.deepEqual(e.eventos, ['hfsql', 'aprendizaje', 'matching'])
})

test('matching: commit que el cliente no informa como error — si el matching no quedó confirmado al releerlo, no se declara GUARDADO', async () => {
  const e = montar({ obtener: async () => ({ renglones: [] }) })
  const r = await e.confirmar()
  assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(r.motivo, MOTIVOS_PENDIENTE.ERROR_FACTURA)
  assert.equal(r.etapas.factura.estado, ESTADOS_ETAPA.ERROR)
})

test('matching: regresión — la relectura posterior al commit exige vigencia: un matching anterior del mismo artículo con evidencia invalidada no confirma el guardado', async () => {
  const anterior = { numeroLinea: 1, matchingCorrecto: true, articuloSesId: 501, vigencia: { vigente: false, motivo: 'EVIDENCIA_CAMBIADA' } }
  const e = montar({ obtener: async () => ({ renglones: [anterior] }) })
  const r = await e.confirmar()
  assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(r.motivo, MOTIVOS_PENDIENTE.ERROR_FACTURA)
  assert.equal(r.etapas.factura.estado, ESTADOS_ETAPA.ERROR)
})

test('matching: un fallo del cierre cuando la secuencia ya terminó PENDIENTE devuelve ese resultado (no inventa un error de matching)', async () => {
  const e = montar({ aprendizajeFalla: true, conReserva: async (_c, operacion) => { await operacion({ tx: TX }); throw new Error('commit fallido') } })
  const r = await e.confirmar()
  assert.equal(r.motivo, MOTIVOS_PENDIENTE.ERROR_APRENDIZAJE)
})

test('matching: una reserva perdida o vencida sigue siendo su propio error (no se convierte en PENDIENTE) y no hay efectos', async () => {
  for (const codigo of ['RESERVA_VENCIDA', 'RESERVA_INVALIDA']) {
    const e = montar({ conReserva: async () => { throw new ReservaDocumentoError('perdida', codigo) } })
    await assert.rejects(e.confirmar(), (error) => error instanceof ReservaDocumentoError && error.code === codigo)
    assert.deepEqual(e.eventos, [])
  }
})

test('matching: reintento idempotente — el matching ya confirmado no se reescribe (OMITIDA) y no hay verificación espuria', async () => {
  const e = montar({ relaciones: [{ articuloId: 501, codigo: 'TEST501', pack: 1 }] })
  await e.confirmar()
  assert.equal(e.llamadasGuardar.length, 1)
  const otra = await e.confirmar()
  assert.equal(otra.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.equal(otra.etapas.factura.estado, ESTADOS_ETAPA.OMITIDA)
  assert.equal(e.llamadasGuardar.length, 1)
})

// ── Cableado operativo / experimental ────────────────────────────────────────────────────────────────────────────────────────────────────
test('cableado: el servicio de matching operativo usa por defecto la instancia PostgreSQL; la experimental sigue con archivos', () => {
  const origen = readFileSync(join(RAIZ, 'src', 'services', 'matchingOperativoDocumentoService.js'), 'utf8')
  assert.match(origen, /presentaciones = presentacionesOperativasService,/)
  const presentaciones = readFileSync(join(RAIZ, 'src', 'services', 'laboratorioIaPresentacionesService.js'), 'utf8')
  assert.match(presentaciones, /^const laboratorioIaPresentacionesService = crearLaboratorioIaPresentacionesService\(\)$/m)
  assert.match(presentaciones, /presentacionesOperativasService = crearLaboratorioIaPresentacionesService\(\{ almacen: crearAlmacenPresentacionesPg\(\) \}\)/)
  for (const archivo of ['matchingOperativoRepositorioPg.js', 'ejecucionesEconomicasOperativasRepositorioPg.js']) {
    const texto = readFileSync(join(RAIZ, 'src', 'services', archivo), 'utf8')
    const importaciones = [...texto.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1])
    assert.ok(importaciones.every((i) => !/node:fs|laboratorio|reserva|resultadosDir|config/i.test(i)), `${archivo} no depende de archivos, laboratorios ni reservas: ${importaciones}`)
  }
})

test('cableado: la lectura operativa de presentaciones usa PostgreSQL; la ruta del laboratorio (lectura y escrituras), sólo el almacén de archivos', async () => {
  const llamadas = []
  const falso = (nombre) => ({
    obtener: async () => { llamadas.push([nombre, 'obtener']); return { documento: {}, renglones: [], invalidadas: [] } },
    guardar: async () => { llamadas.push([nombre, 'guardar']); return {} },
    registrarCambioArticulo: async () => { llamadas.push([nombre, 'cambio']); return {} },
  })
  const controlador = crearLaboratorioIaController({ presentacionesService: falso('archivos') })
  const operativo = crearMatchingOperativoController({ presentaciones: falso('postgres') })
  const req = { prismaEmpresa: {}, params: { id: DOCUMENTO, numeroLinea: '1' }, body: {}, contextoEmpresa: { empresaId: EMPRESA }, auth: { usuarioId: USUARIO } }
  const res = { json: () => {} }
  await operativo.obtenerPresentaciones(req, res, (error) => { throw error })
  await controlador.obtenerPresentaciones(req, res, (error) => { throw error })
  await controlador.guardarPresentacion(req, res, () => {})
  await controlador.registrarCambioArticulo(req, res, () => {})
  assert.deepEqual(llamadas, [['postgres', 'obtener'], ['archivos', 'obtener'], ['archivos', 'guardar'], ['archivos', 'cambio']])
})

test('cableado: Laboratorio 2 lee el matching de PostgreSQL para la familia operativa y el almacén de archivos para las demás', async () => {
  const llamadas = []
  const falso = (nombre) => ({ obtener: async () => { llamadas.push(nombre); throw Object.assign(new Error('identidad'), { name: 'DocumentosComprasError', status: 409 }) } })
  const contextoService = { obtenerContexto: async () => ({ documento: { id: DOCUMENTO, pdfSha256: SHA }, evidencia: { renglones: [] }, ocrV2: true, matching: [RENGLON] }) }
  const servicio = crearLaboratorio2Service({
    contextoService, presentacionesService: falso('archivos'), presentacionesOperativasService: falso('postgres'), laboratorioHabilitado: () => true,
  })
  const parametros = { db: {}, id: DOCUMENTO, empresaId: EMPRESA, windevApiUrl: 'http://windev.test' }
  await servicio.preparar({ ...parametros, familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK }).catch(() => {})
  await servicio.preparar({ ...parametros, familia: 'FISCAL_AUTONOMA_1' }).catch(() => {})
  assert.deepEqual(llamadas, ['postgres', 'archivos'])
})
