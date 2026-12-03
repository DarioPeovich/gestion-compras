import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { CATALOGO_PARAMETROS, CLAVE_OCR_HABILITADO as CLAVE, ParametrosError } from '../src/domain/parametros/catalogoParametros.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import exigirOcrDefault, { CODIGOS_OCR, crearExigirOcrHabilitado, exigirOcrEnRegistroConDocumento, exigirOcrSoloSi } from '../src/middleware/exigirOcrHabilitado.js'
import resolverPrismaEmpresa from '../src/middleware/resolverPrismaEmpresa.js'
import comprobantesRouter from '../src/routes/comprobantes.routes.js'
import documentosComprasRouter from '../src/routes/documentosCompras.routes.js'
import laboratorio2Router from '../src/routes/laboratorio2.routes.js'
import laboratorioIaRouter from '../src/routes/laboratorioIa.routes.js'
import { FAMILIA_FISCAL_AUTONOMA_SIN_PACK } from '../src/services/laboratorio2Service.js'
import matchingOperativoRouter from '../src/routes/matchingOperativo.routes.js'
import reservasDocumentoRouter from '../src/routes/reservasDocumento.routes.js'

// Etapa 3.2: habilitación del OCR por empresa (parámetro `ocr.habilitado`). Bases SIMULADAS; no se llama a ningún servicio externo.

const DEFINICION = CATALOGO_PARAMETROS.porClave.get(CLAVE)
const sinRegistro = () => {}

// Base simulada con una única fila (o ninguna) y contador de lecturas.
const dbCon = (fila) => {
  const db = { lecturas: 0, compras_parametros: { findUnique: async () => { db.lecturas += 1; return fila === undefined ? null : { clave: CLAVE, valor: fila } } } }
  return db
}
const dbRota = () => ({ compras_parametros: { findUnique: async () => { throw new Error('conexión caída') } } })
const dbSinTabla = () => ({ compras_parametros: { findUnique: async () => { throw Object.assign(new Error('relation "compras_parametros" does not exist'), { code: 'P2021' }) } } })

const ejecutar = (middleware, req) => new Promise((resolve) => { Promise.resolve(middleware(req, {}, (error) => resolve(error))) })
const respuesta = (error) => {
  const res = { cuerpo: null, status(codigo) { this.codigo = codigo; return this }, json(cuerpo) { this.cuerpo = cuerpo; return this } }
  errorHandler(error, {}, res, () => {})
  return res
}
const exigir = crearExigirOcrHabilitado({ registrar: sinRegistro })

test('definición real: booleano, SUPERVISOR, inicial true, sección «OCR», nombre «Habilitar OCR»', () => {
  assert.equal(CLAVE, 'ocr.habilitado')
  assert.equal(DEFINICION.nombre, 'Habilitar OCR')
  assert.equal(DEFINICION.seccion, 'OCR')
  assert.equal(DEFINICION.tipo, 'booleano')
  assert.equal(DEFINICION.nivelAcceso, 'SUPERVISOR')
  assert.equal(DEFINICION.valorPredeterminado, true)
})

test('habilitado (true): sigue la cadena sin error y lee el parámetro en cada petición', async () => {
  const db = dbCon(true)
  assert.equal(await ejecutar(exigir, { prismaEmpresa: db }), undefined)
  assert.equal(await ejecutar(exigir, { prismaEmpresa: db }), undefined)
  assert.equal(db.lecturas, 2)
})

test('deshabilitado (false): 403 OCR_DESHABILITADO con el contrato público del manejador de errores', async () => {
  const error = await ejecutar(exigir, { prismaEmpresa: dbCon(false) })
  assert.ok(error instanceof ParametrosError)
  const res = respuesta(error)
  assert.equal(res.codigo, 403)
  assert.equal(res.cuerpo.code, CODIGOS_OCR.DESHABILITADO)
  assert.equal(res.cuerpo.ok, false)
})

test('fail-closed: parámetro ausente, valor almacenado inválido, tabla inexistente o base caída → 503 OCR_NO_VERIFICABLE (nunca se asume habilitado)', async () => {
  const casos = [
    ['ausente', dbCon(undefined)],
    ['texto en lugar de booleano', dbCon('true')],
    ['número', dbCon(1)],
    ['null', dbCon(null)],
    ['tabla inexistente', dbSinTabla()],
    ['base caída', dbRota()],
  ]
  for (const [nombre, db] of casos) {
    const error = await ejecutar(exigir, { prismaEmpresa: db })
    assert.ok(error, nombre)
    const res = respuesta(error)
    assert.equal(res.codigo, 503, nombre)
    assert.equal(res.cuerpo.code, CODIGOS_OCR.NO_VERIFICABLE, nombre)
  }
})

test('sin base de empresa en la petición también se bloquea (503), no se deja pasar', async () => {
  const error = await ejecutar(exigir, {})
  assert.equal(respuesta(error).codigo, 503)
})

test('el motivo del bloqueo se registra sin exponerlo al cliente', async () => {
  const eventos = []
  const conRegistro = crearExigirOcrHabilitado({ registrar: (evento) => eventos.push(evento) })
  const error = await ejecutar(conRegistro, { prismaEmpresa: dbRota() })
  assert.equal(eventos.length, 1)
  assert.equal(eventos[0].evento, 'OCR_NO_VERIFICABLE')
  assert.doesNotMatch(JSON.stringify(respuesta(error).cuerpo), /conexión caída/)
})

test('exigirOcrSoloSi: sólo consulta el parámetro cuando la ruta es operativa', async () => {
  const mw = exigirOcrSoloSi((req) => req.path === '/operativa', { registrar: sinRegistro })
  assert.equal(await ejecutar(mw, { path: '/experimental', prismaEmpresa: dbRota() }), undefined)
  assert.equal(respuesta(await ejecutar(mw, { path: '/operativa', prismaEmpresa: dbCon(false) })).codigo, 403)
  assert.equal(await ejecutar(mw, { path: '/operativa', prismaEmpresa: dbCon(true) }), undefined)
})

test('registro: con documento_id exige OCR; el alta manual (sin documento_id o null) no consulta nada', async () => {
  const mw = exigirOcrEnRegistroConDocumento({ registrar: sinRegistro })
  const DOC = '11111111-1111-4111-8111-111111111111'
  assert.equal(respuesta(await ejecutar(mw, { body: { documento_id: DOC }, prismaEmpresa: dbCon(false) })).cuerpo.code, CODIGOS_OCR.DESHABILITADO)
  assert.equal(respuesta(await ejecutar(mw, { body: { documento_id: DOC }, prismaEmpresa: dbRota() })).cuerpo.code, CODIGOS_OCR.NO_VERIFICABLE)
  assert.equal(await ejecutar(mw, { body: { documento_id: DOC }, prismaEmpresa: dbCon(true) }), undefined)
  for (const body of [{}, { documento_id: null }, { documento_id: undefined }, undefined]) {
    assert.equal(await ejecutar(mw, { body, prismaEmpresa: dbRota() }), undefined, 'alta manual: no depende del OCR')
  }
  // Un valor presente pero inválido (p. ej. '') no es alta manual: el controlador lo rechaza; aquí también pasa por la barrera.
  assert.equal(respuesta(await ejecutar(mw, { body: { documento_id: '' }, prismaEmpresa: dbCon(false) })).codigo, 403)
})

// ---- Cobertura real de los routers (se ejecuta la capa que sigue a resolverPrismaEmpresa de cada router) ----

const capaOcr = (router) => {
  const pila = router.stack
  const indice = pila.findIndex((capa) => capa.handle === resolverPrismaEmpresa)
  assert.ok(indice >= 0, 'el router monta resolverPrismaEmpresa')
  return { capa: pila[indice + 1], indice: indice + 1, pila }
}
const peticion = (metodo, ruta, db, extra = {}) => ({ method: metodo, path: ruta, url: ruta, body: {}, query: {}, prismaEmpresa: db, ...extra })
const bloquea = async (capa, req) => respuesta(await ejecutar(capa.handle, req))

test('documentos-compras, matching-operativo y reservas-documento: la capa que sigue a la cadena empresarial es la barrera OCR y cubre cualquier acceso', async () => {
  const DOC = '22222222-2222-4222-8222-222222222222'
  const accesos = [
    ['POST', '/'], ['POST', '/captura-movil'], ['GET', '/'], ['GET', `/${DOC}`], ['GET', `/${DOC}/pdf`], ['POST', `/${DOC}/extraer`],
    ['POST', `/${DOC}/interpretar-etapa`], ['POST', `/${DOC}/pie-v2/preparar`], ['DELETE', `/${DOC}`], ['POST', '/evaluar-cantidad'],
    ['GET', `/documentos/${DOC}/renglones/1/reconciliacion`], ['POST', `/documentos/${DOC}/procesar`], ['POST', `/${DOC}`], ['PUT', `/${DOC}/renovacion`],
  ]
  for (const router of [documentosComprasRouter, matchingOperativoRouter, reservasDocumentoRouter]) {
    const { capa, indice, pila } = capaOcr(router)
    assert.equal(capa.handle, exigirOcrDefault)
    assert.ok(indice <= 4 && pila.slice(0, indice).every((c) => c.name === 'bound dispatch' || c.route === undefined), 'ninguna ruta antecede a la barrera')
    for (const [metodo, ruta] of accesos) {
      assert.equal((await bloquea(capa, peticion(metodo, ruta, dbCon(false)))).cuerpo.code, CODIGOS_OCR.DESHABILITADO, `${metodo} ${ruta}`)
      assert.equal((await bloquea(capa, peticion(metodo, ruta, dbRota()))).cuerpo.code, CODIGOS_OCR.NO_VERIFICABLE, `${metodo} ${ruta}`)
      assert.equal(await ejecutar(capa.handle, peticion(metodo, ruta, dbCon(true))), undefined, `${metodo} ${ruta}`)
    }
  }
})

test('ninguna ruta de los routers OCR se registra antes de la barrera', () => {
  for (const router of [documentosComprasRouter, matchingOperativoRouter, reservasDocumentoRouter, laboratorio2Router, laboratorioIaRouter]) {
    const { indice, pila } = capaOcr(router)
    assert.equal(pila.slice(0, indice + 1).some((capa) => capa.route), false)
  }
})

test('laboratorios: las rutas operativas exigen OCR; las experimentales conservan sólo su bandera (no consultan el parámetro)', async () => {
  const DOC = '33333333-3333-4333-8333-333333333333'
  const EJE = '44444444-4444-4444-8444-444444444444'
  const operativas = {
    lab2: [
      ['GET', `/documentos/${DOC}/entrada`, { query: { familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK } }],
      ['GET', `/documentos/${DOC}/hidratacion-compacta`],
      ['PUT', `/documentos/${DOC}/ejecuciones/${EJE}/confirmacion-review`],
    ],
    labIa: [['GET', `/documentos/${DOC}/contexto`], ['GET', `/documentos/${DOC}/presentaciones`]],
  }
  const experimentales = {
    lab2: [
      ['GET', `/documentos/${DOC}/entrada`], ['POST', `/documentos/${DOC}/consulta`], ['PUT', `/documentos/${DOC}/modo-documental`], ['GET', `/documentos/${DOC}/ejecuciones`],
      ['PUT', `/documentos/${DOC}/ejecuciones/${EJE}/evaluacion`], ['POST', '/imagen-directa'], ['POST', `/documentos/${DOC}/imagen-directa/componer`],
    ],
    labIa: [
      ['GET', '/documentos'], ['PUT', `/documentos/${DOC}/presentaciones/1`], ['POST', `/documentos/${DOC}/entrada-integral`], ['POST', `/documentos/${DOC}/interpretacion-integral`],
      ['GET', `/documentos/${DOC}/ejecuciones`], ['PUT', `/documentos/${DOC}/ejecuciones/${EJE}/decisiones`], ['POST', `/documentos/${DOC}/ejecuciones/${EJE}/reverificacion`],
    ],
  }
  for (const [clave, router] of [['lab2', laboratorio2Router], ['labIa', laboratorioIaRouter]]) {
    const { capa } = capaOcr(router)
    for (const [metodo, ruta, extra] of operativas[clave]) {
      assert.equal((await bloquea(capa, peticion(metodo, ruta, dbCon(false), extra))).cuerpo.code, CODIGOS_OCR.DESHABILITADO, `${clave} ${metodo} ${ruta}`)
      assert.equal((await bloquea(capa, peticion(metodo, ruta, dbRota(), extra))).cuerpo.code, CODIGOS_OCR.NO_VERIFICABLE, `${clave} ${metodo} ${ruta}`)
      assert.equal(await ejecutar(capa.handle, peticion(metodo, ruta, dbCon(true), extra)), undefined)
    }
    for (const [metodo, ruta, extra] of experimentales[clave]) {
      // Con la base caída o el OCR apagado la barrera NO interviene: esas rutas se gobiernan sólo por la bandera experimental.
      assert.equal(await ejecutar(capa.handle, peticion(metodo, ruta, dbRota(), extra)), undefined, `${clave} ${metodo} ${ruta}`)
      assert.equal(await ejecutar(capa.handle, peticion(metodo, ruta, dbCon(false), extra)), undefined, `${clave} ${metodo} ${ruta}`)
    }
  }
})

test('comprobantes: registrar con documento_id pasa por la barrera OCR antes de la reserva; el alta manual no depende del OCR; el resto del router no cambia', async () => {
  const { pila, indice } = capaOcr(comprobantesRouter)
  const barrera = pila[indice]
  const reserva = pila[indice + 1]
  assert.ok(barrera && reserva && !barrera.route && !reserva.route)
  const DOC = '55555555-5555-4555-8555-555555555555'
  assert.equal((await bloquea(barrera, peticion('POST', '/', dbCon(false), { body: { documento_id: DOC } }))).cuerpo.code, CODIGOS_OCR.DESHABILITADO)
  assert.equal((await bloquea(barrera, peticion('POST', '/', dbRota(), { body: { documento_id: DOC } }))).cuerpo.code, CODIGOS_OCR.NO_VERIFICABLE)
  assert.equal(await ejecutar(barrera.handle, peticion('POST', '/', dbRota(), { body: { proveedor_id: 1 } })), undefined)
  assert.equal(await ejecutar(barrera.handle, peticion('POST', '/', dbCon(false), { body: { documento_id: null } })), undefined)
  // Las demás rutas del router (tipos, reconciliar, duplicados) no están detrás de la barrera.
  const rutas = pila.filter((capa) => capa.route).map((capa) => `${Object.keys(capa.route.methods)[0]} ${capa.route.path}`)
  assert.deepEqual(rutas, ['get /tipos', 'get /reconciliar-pendientes', 'get /verificar-duplicado', 'post /registrar'])
})

test('no se tocan las banderas de entorno existentes ni se agrega ninguna nueva', () => {
  const fuente = readFileSync(new URL('../src/middleware/exigirOcrHabilitado.js', import.meta.url), 'utf8')
  assert.doesNotMatch(fuente, /process\.env|SES_[A-Z_]+/)
})

test('laboratorios: las variantes de URL que Express enruta (barra final, mayúsculas) también quedan sujetas a la barrera OCR', async () => {
  const DOC = '66666666-6666-4666-8666-666666666666'
  const EJE = '77777777-7777-4777-8777-777777777777'
  const casos = [
    [laboratorio2Router, 'GET', `/documentos/${DOC}/entrada`, { query: { familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK } }],
    [laboratorio2Router, 'GET', `/documentos/${DOC}/hidratacion-compacta`],
    [laboratorio2Router, 'PUT', `/documentos/${DOC}/ejecuciones/${EJE}/confirmacion-review`],
    [laboratorioIaRouter, 'GET', `/documentos/${DOC}/contexto`],
    [laboratorioIaRouter, 'GET', `/documentos/${DOC}/presentaciones`],
  ]
  for (const [router, metodo, ruta, extra] of casos) {
    const { capa } = capaOcr(router)
    const mayusculas = ruta.replace(/\/([a-z-]+)/g, (_, s) => `/${s.toUpperCase()}`)
    for (const variante of [ruta, `${ruta}/`, mayusculas, `${mayusculas}/`]) {
      assert.equal((await bloquea(capa, peticion(metodo, variante, dbCon(false), extra))).cuerpo?.code, CODIGOS_OCR.DESHABILITADO, `${metodo} ${variante}`)
      assert.equal(await ejecutar(capa.handle, peticion(metodo, variante, dbCon(true), extra)), undefined, `${metodo} ${variante}`)
    }
  }
})
