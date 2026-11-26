import assert from 'node:assert/strict'
import test from 'node:test'

import { ENV_RESERVA_DOCUMENTO_EXIGIDA, reservaDocumentoExigida } from '../src/config/reservaDocumentoConfig.js'
import { crearReservaDocumentoController } from '../src/controllers/reservaDocumento.controller.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { crearExigirReservaDocumento, crearExigirReservaEnMutaciones, exigirReservaDocumentoDeCuerpo, exigirReservaEnMutaciones, soloEnMutaciones } from '../src/middleware/exigirReservaDocumento.js'
import comprobantesRouter from '../src/routes/comprobantes.routes.js'
import documentosComprasRouter from '../src/routes/documentosCompras.routes.js'
import laboratorio2Router from '../src/routes/laboratorio2.routes.js'
import laboratorioIaRouter from '../src/routes/laboratorioIa.routes.js'
import reservasDocumentoRouter from '../src/routes/reservasDocumento.routes.js'
import { ReservaDocumentoError } from '../src/services/reservaTrabajoDocumentoService.js'

// Guard común de reserva (middleware), exigencia configurable, controlador de la reserva y cobertura automatizada de las rutas mutantes.
const DOC = '494518be-e219-4cf8-b7bd-a7c4c2ae442c'
const EMPRESA = '11111111-1111-4111-8111-111111111111'

// Completa la petición EN EL MISMO objeto (para poder leer lo que el middleware deja en ella).
const ejecutar = (middleware, req) => new Promise((resolve) => { middleware(Object.assign(req, { prismaEmpresa: req.prismaEmpresa ?? {}, contextoEmpresa: req.contextoEmpresa ?? { empresaId: EMPRESA }, headers: req.headers ?? {} }), {}, (error) => resolve(error)) })
const conReq = (req) => ({ prismaEmpresa: {}, contextoEmpresa: { empresaId: EMPRESA }, headers: {}, ...req })

test('la exigencia está apagada por omisión y sólo se activa con SES_RESERVA_DOCUMENTO_EXIGIDA=true', () => {
  assert.equal(reservaDocumentoExigida({}), false)
  assert.equal(reservaDocumentoExigida({ [ENV_RESERVA_DOCUMENTO_EXIGIDA]: '1' }), false)
  assert.equal(reservaDocumentoExigida({ [ENV_RESERVA_DOCUMENTO_EXIGIDA]: 'true' }), true)
})

test('sin token y sin exigencia la mutación sigue como hasta ahora (no consulta la reserva); con exigencia responde 409 RESERVA_REQUERIDA', async () => {
  let consultas = 0
  const servicio = { validar: async () => { consultas += 1; return {} } }
  const libre = crearExigirReservaDocumento({ servicio, exigida: () => false })
  const req = conReq({ params: { id: DOC } })
  assert.equal(await ejecutar(libre, req), undefined)
  assert.equal(req.reservaDocumento, undefined)
  assert.equal(consultas, 0)
  const exigente = crearExigirReservaDocumento({ servicio, exigida: () => true })
  const error = await ejecutar(exigente, { params: { id: DOC } })
  assert.ok(error instanceof ReservaDocumentoError)
  assert.deepEqual([error.status, error.code], [409, 'RESERVA_REQUERIDA'])
  assert.equal(consultas, 0)
})

test('con token SIEMPRE se valida (esté o no activada la exigencia) y deja la reserva validada en la petición; el error del servicio se propaga', async () => {
  const llamadas = []
  const servicio = {
    validar: async (datos) => {
      llamadas.push(datos)
      if (datos.token === 'token_vencido_000001') throw new ReservaDocumentoError('venció', 'RESERVA_VENCIDA')
      return { documentoId: datos.documentoId, login: 'ana', instanciaId: datos.instanciaId, venceEn: 'x' }
    },
  }
  const middleware = crearExigirReservaDocumento({ servicio, exigida: () => false })
  const req = conReq({ params: { id: DOC }, headers: { 'x-reserva-token': 'token_valido_00000001', 'x-reserva-instancia': 'pestana_ana_1' } })
  assert.equal(await ejecutar(middleware, req), undefined)
  assert.deepEqual(llamadas[0], { db: req.prismaEmpresa, empresaId: EMPRESA, documentoId: DOC, token: 'token_valido_00000001', instanciaId: 'pestana_ana_1' })
  assert.equal(req.reservaDocumento.token, 'token_valido_00000001')
  assert.equal(req.reservaDocumento.instanciaId, 'pestana_ana_1')
  const vencida = await ejecutar(middleware, { params: { id: DOC }, headers: { 'x-reserva-token': 'token_vencido_000001', 'x-reserva-instancia': 'pestana_ana_1' } })
  assert.equal(vencida.code, 'RESERVA_VENCIDA')
})

test('el registro de un comprobante sólo exige la reserva cuando proviene de un documento (documento_id); el alta manual queda ajena', async () => {
  const llamadas = []
  const servicio = { validar: async (datos) => { llamadas.push(datos); return { documentoId: datos.documentoId } } }
  const middleware = crearExigirReservaDocumento({ servicio, exigida: () => true, obtenerDocumentoId: (req) => req.body?.documento_id })
  assert.equal(await ejecutar(middleware, { body: { proveedor_id: 1 } }), undefined, 'alta manual: no requiere reserva ni con exigencia activa')
  assert.equal(llamadas.length, 0)
  assert.equal((await ejecutar(middleware, { body: { documento_id: DOC } })).code, 'RESERVA_REQUERIDA')
  assert.equal(await ejecutar(middleware, { body: { documento_id: DOC }, headers: { 'x-reserva-token': 'token_valido_00000001', 'x-reserva-instancia': 'pestana_ana_1' } }), undefined)
  assert.equal(llamadas[0].documentoId, DOC)
})

test('errorHandler: los errores de reserva responden con código estable y datos mínimos; los demás no cambian', () => {
  const responder = (error) => {
    const res = { codigo: null, cuerpo: null, status(c) { this.codigo = c; return this }, json(c) { this.cuerpo = c; return this } }
    const original = console.error
    console.error = () => {}
    try { errorHandler(error, {}, res, () => {}) } finally { console.error = original }
    return res
  }
  const en_uso = responder(new ReservaDocumentoError('La factura está en uso', 'FACTURA_EN_USO', { detalle: { titular: { login: 'ana' }, adquiridaEn: '2026-11-25T12:00:00.000Z', venceEn: '2026-11-25T12:30:00.000Z' } }))
  assert.equal(en_uso.codigo, 409)
  assert.deepEqual(en_uso.cuerpo, { ok: false, error: 'La factura está en uso', code: 'FACTURA_EN_USO', titular: { login: 'ana' }, adquiridaEn: '2026-11-25T12:00:00.000Z', venceEn: '2026-11-25T12:30:00.000Z' })
  assert.deepEqual(responder(Object.assign(new Error('no existe'), { status: 404 })).cuerpo, { ok: false, error: 'no existe' }, 'sin código para los errores comunes (comportamiento previo)')
  assert.equal(responder(new Error('interno')).cuerpo.error, 'Error interno del servidor')
})

// ── Controlador de la reserva ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const ejecutarEnvuelto = (accion, req) => new Promise((resolve) => {
  const res = { codigo: 200, cuerpo: null, status(c) { this.codigo = c; return this }, json(c) { this.cuerpo = c; resolve({ res: this }); return this } }
  accion(conReq(req), res, (error) => resolve({ error }))
})

test('el controlador toma el titular de la sesión autenticada (no del navegador), verifica que el documento exista y entrega la reserva', async () => {
  const llamadas = []
  const servicio = {
    adquirir: async (datos) => { llamadas.push(['adquirir', datos]); return { token: 't', titular: { login: datos.login } } },
    renovar: async (datos) => { llamadas.push(['renovar', datos]); return { token: datos.token } },
    liberar: async (datos) => { llamadas.push(['liberar', datos]); return { liberada: true } },
    estado: async (datos) => { llamadas.push(['estado', datos]); return { reservada: false } },
  }
  const controlador = crearReservaDocumentoController({ servicio, existeDocumento: async ({ id }) => id === DOC })
  const auth = { usuarioId: '22222222-2222-4222-8222-222222222222', login: 'ana', empresaId: EMPRESA }
  // Aunque el navegador mande un login o un usuario falsos, se ignoran.
  const adquirida = await ejecutarEnvuelto(controlador.adquirir, { auth, params: { id: DOC }, body: { instanciaId: 'pestana_ana_1', login: 'falso', usuarioId: 'falso', token: 'token_previo_0000001' } })
  assert.equal(adquirida.res.cuerpo.reserva.titular.login, 'ana')
  assert.deepEqual(llamadas[0][1], { db: {}, empresaId: EMPRESA, documentoId: DOC, usuarioId: auth.usuarioId, login: 'ana', instanciaId: 'pestana_ana_1', token: 'token_previo_0000001' })
  const inexistente = await ejecutarEnvuelto(controlador.adquirir, { auth, params: { id: '0f5a4d0e-4b0b-4f77-8a4e-0c1d2e3f4a5b' }, body: { instanciaId: 'pestana_ana_1' } })
  assert.equal(inexistente.error.status, 404)
  const renovada = await ejecutarEnvuelto(controlador.renovar, { auth, params: { id: DOC }, headers: { 'x-reserva-token': 'token_valido_00000001', 'x-reserva-instancia': 'pestana_ana_1' } })
  assert.equal(renovada.res.cuerpo.reserva.token, 'token_valido_00000001')
  // navigator.sendBeacon no manda cabeceras: la liberación acepta el token y la instancia en el cuerpo.
  const liberada = await ejecutarEnvuelto(controlador.liberar, { auth, params: { id: DOC }, body: { token: 'token_valido_00000001', instanciaId: 'pestana_ana_1' } })
  assert.deepEqual(liberada.res.cuerpo, { ok: true, liberacion: { liberada: true } })
  assert.deepEqual([llamadas.find(([nombre]) => nombre === 'liberar')[1].token, llamadas.find(([nombre]) => nombre === 'liberar')[1].instanciaId], ['token_valido_00000001', 'pestana_ana_1'])
  const sinCuerpo = await ejecutarEnvuelto(controlador.liberar, { auth, params: { id: DOC } })
  assert.equal(sinCuerpo.res.cuerpo.ok, true)
})

// ── Cobertura automatizada: ninguna ruta mutante de una factura puede ser un bypass ────────────────────────────────────────────────────────
const MUTANTES = new Set(['post', 'put', 'patch', 'delete'])
const UUID_EJEMPLO = '494518be-e219-4cf8-b7bd-a7c4c2ae442c'
const rutas = (router) => router.stack.map((capa, indice) => ({ capa, indice })).filter(({ capa }) => capa.route)
const mutantes = (router) => rutas(router).flatMap(({ capa, indice }) => Object.keys(capa.route.methods).filter((m) => MUTANTES.has(m)).map((metodo) => ({
  clave: `${metodo.toUpperCase()} ${capa.route.path}`,
  // Ruta concreta con valores de ejemplo para los parámetros.
  concreta: capa.route.path.replace(/:(id|ejecucionId|proveedorId)/g, UUID_EJEMPLO).replace(/:numeroLinea/g, '2'),
  indice,
})))
const guardias = (router, guardia) => router.stack.map((capa, indice) => ({ capa, indice })).filter(({ capa }) => !capa.route && capa.handle === guardia)

// Rutas mutantes que la guardia NO alcanza por su ruta (el resto queda cubierto, incluidas las que se agreguen después).
const sinCubrir = (router, guardia) => {
  const montadas = guardias(router, guardia)
  assert.equal(montadas.length, 1, 'la guardia está montada exactamente una vez por router')
  const [{ capa, indice }] = montadas
  const primeraRuta = Math.min(...rutas(router).map((r) => r.indice))
  assert.ok(indice < primeraRuta, 'la guardia se monta ANTES de cualquier ruta (ninguna la puede saltear)')
  return mutantes(router).filter(({ concreta }) => !capa.match(concreta)).map(({ clave }) => clave).sort()
}

test('la guardia de reserva está montada una vez por router, antes de toda ruta, y alcanza a cada mutación con el ID de un documento', () => {
  // Excepciones por ruta: el alta de documentos (todavía no existe el ID).
  assert.deepEqual(sinCubrir(documentosComprasRouter, exigirReservaEnMutaciones), ['POST /'])
  assert.deepEqual(sinCubrir(laboratorioIaRouter, exigirReservaEnMutaciones), [])
  // La subida de «imagen directa» crea el documento (no existe el ID); su composición posterior sí está cubierta.
  assert.deepEqual(sinCubrir(laboratorio2Router, exigirReservaEnMutaciones), ['POST /imagen-directa'])
  assert.deepEqual(sinCubrir(comprobantesRouter, exigirReservaDocumentoDeCuerpo), [])
  // Mutaciones operativas del inventario de la planificación, cubiertas explícitamente.
  const cubiertas = (router, guardia) => new Set(mutantes(router).filter(({ concreta }) => guardias(router, guardia)[0].capa.match(concreta)).map(({ clave }) => clave))
  const docs = cubiertas(documentosComprasRouter, exigirReservaEnMutaciones)
  for (const clave of ['POST /:id/extraer', 'PATCH /:id/verificacion-documental', 'POST /:id/confirmar-revision', 'DELETE /:id', 'POST /:id/pie-v2/preparar', 'POST /:id/interpretar-etapa']) assert.ok(docs.has(clave), clave)
  const ia = cubiertas(laboratorioIaRouter, exigirReservaEnMutaciones)
  for (const clave of ['PUT /documentos/:id/presentaciones/:numeroLinea', 'POST /documentos/:id/presentaciones/:numeroLinea/cambio-articulo', 'POST /documentos/:id/interpretacion-integral', 'PUT /documentos/:id/ejecuciones/:ejecucionId/decisiones']) assert.ok(ia.has(clave), clave)
  const labo2 = cubiertas(laboratorio2Router, exigirReservaEnMutaciones)
  for (const clave of ['PUT /documentos/:id/modo-documental', 'POST /documentos/:id/consulta', 'PUT /documentos/:id/ejecuciones/:ejecucionId/evaluacion', 'PUT /documentos/:id/ejecuciones/:ejecucionId/confirmacion-review', 'POST /documentos/:id/imagen-directa/componer']) assert.ok(labo2.has(clave), clave)
  // Las rutas de la reserva en sí no se protegen con la guardia (la adquieren): están autenticadas y acotadas por empresa.
  assert.equal(guardias(reservasDocumentoRouter, exigirReservaEnMutaciones).length, 0)
  assert.deepEqual(mutantes(reservasDocumentoRouter).map(({ clave }) => clave).sort(), ['POST /:id', 'POST /:id/liberacion', 'PUT /:id/renovacion'])
})

test('la guardia deja pasar las lecturas y los segmentos que no son un documento; exige la reserva en toda mutación de un documento', async () => {
  let validaciones = 0
  const servicio = { validar: async (datos) => { validaciones += 1; return { documentoId: datos.documentoId } } }
  const guardia = crearExigirReservaEnMutaciones({ servicio, exigida: () => true })
  const con = (method, id, headers = {}) => ejecutar(guardia, { method, params: { id }, headers })
  for (const metodo of ['GET', 'HEAD', 'OPTIONS']) assert.equal(await con(metodo, UUID_EJEMPLO), undefined, `${metodo} no exige reserva`)
  for (const id of ['captura-movil', 'evaluar-cantidad', undefined]) assert.equal(await con('POST', id), undefined, `${id}: no es una factura`)
  for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal((await con(metodo, UUID_EJEMPLO)).code, 'RESERVA_REQUERIDA', `${metodo} sin token`)
  assert.equal(validaciones, 0)
  assert.equal(await con('PUT', UUID_EJEMPLO, { 'x-reserva-token': 'token_valido_00000001', 'x-reserva-instancia': 'pestana_ana_1' }), undefined)
  assert.equal(validaciones, 1)
  // La guardia de registro sólo mira el cuerpo, no el segmento de la ruta, y sólo en mutaciones.
  const registro = soloEnMutaciones(crearExigirReservaDocumento({ servicio, exigida: () => true, obtenerDocumentoId: (req) => req.body?.documento_id }), { requiereUuidEnRuta: false })
  assert.equal(await ejecutar(registro, { method: 'POST', body: {} }), undefined, 'alta manual')
  assert.equal((await ejecutar(registro, { method: 'POST', body: { documento_id: UUID_EJEMPLO } })).code, 'RESERVA_REQUERIDA')
  assert.equal(await ejecutar(registro, { method: 'GET', body: { documento_id: UUID_EJEMPLO } }), undefined)
})

test('la guardia nunca deja una ruta de borrador de Review ni de procesamiento especial: sólo existen las rutas de reserva y las históricas', () => {
  const claves = rutas(laboratorio2Router).flatMap(({ capa }) => Object.keys(capa.route.methods).map((m) => `${m.toUpperCase()} ${capa.route.path}`))
  assert.equal(claves.some((clave) => /borrador/.test(clave)), false)
})

test('una mutación con token pero SIN instancia de pestaña no avanza: el servicio de reserva responde 400 y el guard propaga el error', async () => {
  const { crearReservaTrabajoDocumentoService } = await import('../src/services/reservaTrabajoDocumentoService.js')
  const { crearAlmacenReservasMemoria } = await import('./helpers/almacenesReservaMemoria.mjs')
  const almacen = crearAlmacenReservasMemoria()
  const servicio = crearReservaTrabajoDocumentoService({ obtenerAlmacen: () => almacen, nuevoToken: () => 'token_valido_00000001' })
  const reserva = await servicio.adquirir({ db: {}, empresaId: EMPRESA, documentoId: DOC, usuarioId: '22222222-2222-4222-8222-222222222222', login: 'ana', instanciaId: 'pestana_ana_1' })
  const guardia = crearExigirReservaEnMutaciones({ servicio })
  const sinInstancia = await ejecutar(guardia, { method: 'PUT', params: { id: DOC }, headers: { 'x-reserva-token': reserva.token } })
  assert.deepEqual([sinInstancia.code, sinInstancia.status], ['RESERVA_INSTANCIA_INVALIDA', 400])
  const otraInstancia = await ejecutar(guardia, { method: 'PUT', params: { id: DOC }, headers: { 'x-reserva-token': reserva.token, 'x-reserva-instancia': 'pestana_ana_2' } })
  assert.equal(otraInstancia.code, 'RESERVA_INVALIDA')
  const req = { method: 'PUT', params: { id: DOC }, headers: { 'x-reserva-token': reserva.token, 'x-reserva-instancia': 'pestana_ana_1' } }
  assert.equal(await ejecutar(guardia, req), undefined)
  assert.equal(req.reservaDocumento.token, reserva.token, 'la reserva validada queda en la petición para que la use la operación')
})

test('liberar exige token e instancia: sin instancia 400, con la de otra pestaña 409 y la reserva sigue en pie; sólo la propia libera', async () => {
  const { crearReservaTrabajoDocumentoService } = await import('../src/services/reservaTrabajoDocumentoService.js')
  const { crearAlmacenReservasMemoria } = await import('./helpers/almacenesReservaMemoria.mjs')
  const almacen = crearAlmacenReservasMemoria()
  const servicio = crearReservaTrabajoDocumentoService({ obtenerAlmacen: () => almacen })
  const base = { db: {}, empresaId: EMPRESA, documentoId: DOC }
  const ana = await servicio.adquirir({ ...base, usuarioId: '22222222-2222-4222-8222-222222222222', login: 'ana', instanciaId: 'pestana_ana_1' })
  await assert.rejects(servicio.liberar({ ...base, token: ana.token }), (e) => e.code === 'RESERVA_INSTANCIA_INVALIDA' && e.status === 400)
  await assert.rejects(servicio.liberar({ ...base, token: ana.token, instanciaId: 'pestana_ana_2' }), (e) => e.code === 'RESERVA_INVALIDA' && e.status === 409)
  assert.equal((await servicio.estado(base)).reservada, true)
  assert.deepEqual(await servicio.liberar({ ...base, token: ana.token, instanciaId: 'pestana_ana_1' }), { liberada: true })
})
