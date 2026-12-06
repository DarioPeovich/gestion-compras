import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createRequire, register } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'

import { crearAlmacenReservasMemoria } from '../../backend/tests/helpers/almacenesReservaMemoria.mjs'
import { FAMILIA_OPERATIVA, resolverRutaDocumento } from '../src/components/labo2/rutaRegistroDocumento.js'
import { decisionesIniciales, elegirCantidadDecision, elegirRolDecision, elegirTributoDecision } from '../src/components/labo2/labo2ReviewEstado.js'
import { construirCuerpoConfirmacionEjecucion } from '../src/components/labo2/revisionLabo2Persistencia.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'

// Routers, controladores, guard de reserva, servicio y errorHandler REALES de Laboratorio 2 con usuarios autenticados. Sólo se sustituyen (hook de carga, sin tocar el
// código de producción) la sesión, la empresa, la base, los datos documentales y el almacén de reservas (en memoria). Sin PostgreSQL, WinDev ni OpenAI.
const express = createRequire(new URL('../../backend/package.json', import.meta.url))('express')
const ENTORNO = ['SES_LABORATORIO_IA_HABILITADO', 'SES_RESERVA_DOCUMENTO_EXIGIDA', 'SES_LAB_RESULTADOS_DIR']
const entornoAnterior = Object.fromEntries(ENTORNO.map((nombre) => [nombre, process.env[nombre]]))
const respaldoFetch = globalThis.fetch

let estado = null
let almacen = null
// Parámetro ocr.habilitado de la empresa simulada (Etapa 3.2): las rutas operativas lo consultan en la base de la empresa. Por omisión habilitado.
let ocrDeLaEmpresa = true
const parametrosDePrueba = { findUnique: async ({ where }) => (where.clave === 'ocr.habilitado' && ocrDeLaEmpresa !== undefined ? { clave: where.clave, valor: ocrDeLaEmpresa } : null) }
const raizTemporal = mkdtempSync(join(tmpdir(), 'lab-deshabilitado-'))
process.env.SES_LAB_RESULTADOS_DIR = raizTemporal

// El hook debe registrarse ANTES de cargar cualquier módulo del backend: por eso todo lo que lo importa (incluido el simulador) se carga dinámicamente después.
let AuthError
let EMPRESA_SIMULADA
let contextoDe
let escenarioDe
let DOC
const base = () => `/documentos-compras/${DOC}`
globalThis.__pruebas = {
  'middleware/autenticarRequest.js': (req, _res, next) => {
    const login = req.headers['x-prueba-usuario']
    if (!login) return next(new AuthError('No autenticado', 401))
    req.auth = { usuarioId: login, login, empresaId: EMPRESA_SIMULADA }
    return next()
  },
  'middleware/resolverContextoEmpresa.js': (req, _res, next) => {
    if (!req.auth) return next(new AuthError('No autenticado', 401))
    req.contextoEmpresa = { empresaId: EMPRESA_SIMULADA, postgresDatabase: 'prueba', windevApiUrl: 'http://127.0.0.1:9' }
    return next()
  },
  'middleware/resolverPrismaEmpresa.js': (req, _res, next) => { req.prismaEmpresa = { ...estado.parametros(DOC).db, almacen, compras_parametros: parametrosDePrueba }; next() },
  'services/laboratorioIaService.js': { obtenerContexto: async ({ id }) => contextoDe(escenarioDe(id)) },
  'services/laboratorioIaPresentacionesService.js': {
    obtener: async ({ id }) => ({
      documento: null,
      renglones: [...estado.asociaciones.get(id)].map(([numeroLinea, articuloSesId]) => ({ numeroLinea, articuloSesId, estado: 'PENDIENTE', matchingCorrecto: true, packCompraConfirmadoRevision: null, vigencia: { vigente: true, motivo: null } })),
    }),
  },
  crearAlmacenReservasPg: (db) => db.almacen,
  tomarReservaEnTransaccionPg: async () => { throw new Error('no se usa en estas pruebas') },
}
// Circuito OPERATIVO (PostgreSQL de la empresa): el matching por documento y las ejecuciones económicas se sustituyen por sus equivalentes en memoria del simulador.
// Las ejecuciones EXPERIMENTALES siguen en el almacén de archivos real (SES_LAB_RESULTADOS_DIR).
globalThis.__pruebas.presentacionesOperativasService = globalThis.__pruebas['services/laboratorioIaPresentacionesService.js']
// El propio repositorio en memoria del simulador se construye con la fábrica real (le inyecta su reloj: `ahora`); el servicio por defecto de los controladores no.
const { crearEjecucionesEconomicasOperativasRepositorioPg: fabricaReal } = await import('../../backend/src/services/ejecucionesEconomicasOperativasRepositorioPg.js?real')
globalThis.__pruebas.crearEjecucionesEconomicasOperativasRepositorioPg = (opciones) => (opciones?.ahora != null ? fabricaReal(opciones) : Object.fromEntries(
  ['crear', 'actualizar', 'obtener', 'listar', 'obtenerVigente'].map((operacion) => [operacion, (parametros) => estado.ejecucionesOperativas[operacion](parametros)]),
))
register('./helpers/redirigirModulos.mjs', import.meta.url)

;({ AuthError } = await import('../../backend/src/services/authService.js'))
const { CATALOGOS, ESCENARIOS, crearEstadoSimulado, fichaDe, ...simulador } = await import('../simulador/escenario.mjs')
;({ EMPRESA_SIMULADA, contextoDe, escenarioDe } = simulador)
DOC = ESCENARIOS.mercaderia.id
const { VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 } = await import('../../backend/src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonoma.js')

const { errorHandler } = await import('../../backend/src/middleware/errorHandler.js')
const { reservaTrabajoDocumentoService } = await import('../../backend/src/services/reservaTrabajoDocumentoService.js')
const laboratorio2Routes = (await import('../../backend/src/routes/laboratorio2.routes.js')).default
const laboratorioIaRoutes = (await import('../../backend/src/routes/laboratorioIa.routes.js')).default
const matchingOperativoRoutes = (await import('../../backend/src/routes/matchingOperativo.routes.js')).default

const app = express()
app.use(express.json())
app.use('/api/laboratorio-2', laboratorio2Routes)
app.use('/api/laboratorio-ia', laboratorioIaRoutes)
app.use('/api/matching-operativo', matchingOperativoRoutes)
app.use(errorHandler)
const servidor = await new Promise((listo) => { const s = app.listen(0, '127.0.0.1', () => listo(s)) })
const destino = `http://127.0.0.1:${servidor.address().port}`
const consolaOriginal = console.error
console.error = () => {}
after(() => {
  globalThis.fetch = respaldoFetch
  console.error = consolaOriginal
  for (const [nombre, valor] of Object.entries(entornoAnterior)) { if (valor === undefined) delete process.env[nombre]; else process.env[nombre] = valor }
  servidor.closeAllConnections()
  servidor.close()
})

// --- Escenarios -------------------------------------------------------------------------------------------------------------------------------------------
const modelo = await (async () => {
  const modeloEstado = await crearEstadoSimulado({ directorio: mkdtempSync(join(tmpdir(), 'lab-modelo-')) })
  return (await modeloEstado.ejecucionesOperativas.listar({ empresaId: EMPRESA_SIMULADA, documentoId: DOC }))[0]
})()

// `operativa`: el documento tiene su ejecución operativa; `experimental`: además (o en su lugar) una ejecución de otra familia, posterior en el tiempo.
const preparar = async ({ operativa = true, experimental = true, laboratorio, exigida }) => {
  const directorio = mkdtempSync(join(raizTemporal, 'caso-'))
  process.env.SES_LAB_RESULTADOS_DIR = directorio
  estado = await crearEstadoSimulado({ directorio: join(directorio, 'laboratorio-2'), procesados: false })
  almacen = crearAlmacenReservasMemoria()
  ocrDeLaEmpresa = true
  if (laboratorio == null) delete process.env.SES_LABORATORIO_IA_HABILITADO; else process.env.SES_LABORATORIO_IA_HABILITADO = String(laboratorio)
  if (exigida == null) delete process.env.SES_RESERVA_DOCUMENTO_EXIGIDA; else process.env.SES_RESERVA_DOCUMENTO_EXIGIDA = String(exigida)
  let operativaId = null
  let experimentalId = null
  if (operativa) operativaId = (await estado.procesar(DOC)).ejecucionId
  if (experimental) {
    await new Promise((listo) => setTimeout(listo, 5))
    const creada = await estado.ejecuciones.crear({
      empresaId: EMPRESA_SIMULADA, usuarioId: '22222222-2222-4222-8222-222222222222', documento: modelo.documento,
      contenido: { versiones: { ...modelo.versiones, instrucciones: VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 }, entrada: modelo.entrada },
    })
    await estado.ejecuciones.actualizar({
      empresaId: EMPRESA_SIMULADA, documentoId: DOC, ejecucionId: creada.ejecucionId,
      cambios: () => ({ estado: 'COMPLETADA', respuestaOriginal: modelo.respuestaOriginal, estructura: modelo.estructura, metricas: modelo.metricas }),
    })
    experimentalId = creada.ejecucionId
  }
  return { operativaId, experimentalId }
}

const adquirir = async (login) => {
  const instanciaId = `pestana_${login}`
  const reserva = await reservaTrabajoDocumentoService.adquirir({ db: { almacen }, empresaId: EMPRESA_SIMULADA, documentoId: DOC, usuarioId: login, login, instanciaId })
  return { 'x-reserva-token': reserva.token, 'x-reserva-instancia': instanciaId }
}

const pedir = async (metodo, ruta, { usuario = 'operador_a', cabeceras = {}, cuerpo } = {}) => {
  const respuesta = await respaldoFetch(destino + ruta, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(usuario == null ? {} : { 'x-prueba-usuario': usuario }), ...cabeceras },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  })
  const texto = await respuesta.text()
  return { status: respuesta.status, cuerpo: texto === '' ? null : JSON.parse(texto) }
}
const hidratacion = (query = '', opciones) => pedir('GET', `/api/laboratorio-2/documentos/${DOC}/hidratacion-compacta${query}`, opciones)
const FAMILIA = `?familia=${FAMILIA_OPERATIVA}`

const cuerpoConfirmacion = async () => {
  const fuente = await estado.revision(DOC)
  const dto = crearDtoNuevoComprobanteDesdeLaboratorio2({
    fuente, documento: contextoDe(ESCENARIOS.mercaderia).documento, proveedor: CATALOGOS.proveedor,
    articulosPorId: Object.fromEntries(fuente.entrada.conocidoPorSes.articulosPorRenglon.map((a) => [a.articuloSesId, fichaDe(a.articuloSesId)])),
    tiposComprobante: CATALOGOS.tiposComprobante, tiposIva: CATALOGOS.tiposIva, tributos: CATALOGOS.tributos, tributosRoles: CATALOGOS.roles,
  })
  const clave = dto.formulario.tributosAdicionales[0].claveConcepto
  const decisiones = elegirRolDecision(elegirTributoDecision(elegirCantidadDecision(decisionesIniciales(), 3, 'PACKS', '48'), clave, '11'), clave, '1')
  return construirCuerpoConfirmacionEjecucion({ decisiones, proveedorId: 7 })
}
// Dos rutas distintas: la operativa (matching-operativo, PostgreSQL) y la experimental del laboratorio (archivos). El origen lo fija la ruta, nunca el identificador.
const RUTA_OPERATIVA = '/api/matching-operativo'
const RUTA_EXPERIMENTAL = '/api/laboratorio-2'
const confirmarPor = (prefijo) => (ejecucionId, opciones) => cuerpoConfirmacion().then((cuerpo) => pedir('PUT', `${prefijo}/documentos/${DOC}/ejecuciones/${ejecucionId}/confirmacion-review`, { cuerpo, ...opciones }))
const confirmar = confirmarPor(RUTA_EXPERIMENTAL)
const confirmarOperativa = confirmarPor(RUTA_OPERATIVA)
// Ejecución OPERATIVA: PostgreSQL (repositorio en memoria del simulador).
const operativaGuardada = (ejecucionId) => estado.ejecucionesOperativas.obtener({ db: estado.parametros(DOC).db, empresaId: EMPRESA_SIMULADA, documentoId: DOC, ejecucionId })
// Ejecución EXPERIMENTAL: archivo JSON del laboratorio.
const archivo = (ejecucionId) => JSON.parse(readFileSync(join(process.env.SES_LAB_RESULTADOS_DIR, 'laboratorio-2', EMPRESA_SIMULADA, DOC, `${ejecucionId}.json`), 'utf8'))
const NO_ENCONTRADO = { ok: false, error: 'No encontrado' }

// --- Con el Laboratorio IA deshabilitado ------------------------------------------------------------------------------------------------------------------
for (const laboratorio of [undefined, 'false']) {
  test(`laboratorio deshabilitado (${laboratorio ?? 'sin definir'}): la lectura devuelve sólo la ejecución operativa, aunque haya una experimental posterior`, async () => {
    const { operativaId, experimentalId } = await preparar({ laboratorio })
    assert.notEqual(operativaId, experimentalId)

    assert.equal((await hidratacion(FAMILIA, { usuario: null })).status, 401, 'sin sesión')
    const operativa = await hidratacion(FAMILIA)
    assert.equal(operativa.status, 200)
    assert.equal(operativa.cuerpo.contrato.familia, FAMILIA_OPERATIVA)
    assert.equal(operativa.cuerpo.ejecucionId, operativaId, 'nunca la experimental')
    // Sin familia es la lectura de los laboratorios (archivos): deshabilitados, no devuelve la experimental NI la sustituye por la operativa de PostgreSQL.
    const sinFamilia = await hidratacion('')
    assert.equal(sinFamilia.status, 404)
    assert.equal(sinFamilia.cuerpo.code, 'LABO2_HIDRATACION_SIN_EJECUCION')
    // La revisión operativa y la bandeja siguen funcionando sin el laboratorio.
    const cabeceras = await adquirir('operador_a')
    const revision = await pedir('POST', `/api/matching-operativo/documentos/${DOC}/revision`, { cabeceras, cuerpo: {} })
    assert.equal(revision.status, 200)
    assert.equal(revision.cuerpo.ejecucionId, operativaId)
    const ruta = await resolverRutaDocumento(
      { id: DOC, tieneJson: true, listoParaRegistrar: false, listoParaCompletarEnIngreso: false, revisadoEnLaboratorio2: false },
      { obtenerFuente: (id, familia) => hidratacion(familia == null ? '' : `?familia=${familia}`).then(({ status, cuerpo }) => { if (status !== 200) throw Object.assign(new Error(cuerpo.error), { status, code: cuerpo.code ?? null }); return cuerpo }), laboratorioHabilitado: false },
    )
    assert.equal(ruta.ruta, `${base()}/revision-factura`)
  })

  test(`laboratorio deshabilitado (${laboratorio ?? 'sin definir'}): sin ejecución operativa no se lee ninguna experimental`, async () => {
    await preparar({ laboratorio, operativa: false })
    for (const query of [FAMILIA, '']) {
      const respuesta = await hidratacion(query)
      assert.equal(respuesta.status, 404, query)
      assert.equal(respuesta.cuerpo.code, 'LABO2_HIDRATACION_SIN_EJECUCION')
    }
    assert.equal((await hidratacion('?familia=COMPACTA_2')).status, 400)
  })

  test(`laboratorio deshabilitado (${laboratorio ?? 'sin definir'}): las herramientas experimentales responden 404 a un usuario autenticado`, async () => {
    const { experimentalId } = await preparar({ laboratorio })
    const rutas = [
      ['GET', `/api/laboratorio-2/documentos/${DOC}/ejecuciones`], ['GET', `/api/laboratorio-2/documentos/${DOC}/ejecuciones/${experimentalId}`],
      ['POST', `/api/laboratorio-2/documentos/${DOC}/consulta`], ['PUT', `/api/laboratorio-2/documentos/${DOC}/ejecuciones/${experimentalId}/evaluacion`],
      ['PUT', `/api/laboratorio-2/documentos/${DOC}/modo-documental`], ['GET', `/api/laboratorio-2/documentos/${DOC}/entrada?familia=COMPACTA_2`],
      ['GET', '/api/laboratorio-ia/documentos'], ['GET', `/api/laboratorio-ia/documentos/${DOC}/ejecuciones`],
    ]
    const cabeceras = await adquirir('operador_a')
    for (const [metodo, ruta] of rutas) {
      const respuesta = await pedir(metodo, ruta, { cabeceras, cuerpo: metodo === 'GET' ? undefined : {} })
      assert.deepEqual([respuesta.status, respuesta.cuerpo], [404, NO_ENCONTRADO], `${metodo} ${ruta}`)
    }
  })

  test(`laboratorio deshabilitado (${laboratorio ?? 'sin definir'}): una ejecución experimental no se confirma, ni con reserva válida`, async () => {
    for (const exigida of [false, true]) {
      const { experimentalId } = await preparar({ laboratorio, exigida })
      const cabeceras = await adquirir('operador_a')
      const antes = archivo(experimentalId)
      const conReserva = await confirmar(experimentalId, { cabeceras })
      assert.deepEqual([conReserva.status, conReserva.cuerpo], [404, NO_ENCONTRADO])
      // Sin reserva: la ruta del laboratorio es exclusivamente experimental y, deshabilitado el laboratorio, ni siquiera llega al guard de reserva (404 antes de autenticar).
      const sinReserva = await confirmar(experimentalId)
      assert.deepEqual([sinReserva.status, sinReserva.cuerpo], [404, NO_ENCONTRADO])
      assert.deepEqual(archivo(experimentalId), antes, 'la ejecución experimental no cambió')
      assert.equal(archivo(experimentalId).confirmacionReview, undefined)
      // Una ejecución inexistente tampoco se confirma.
      assert.equal((await confirmar('11111111-1111-4111-8111-111111111111', { cabeceras })).status, 404)
    }
  })
}

// --- Confirmación de la ejecución operativa y reservas -----------------------------------------------------------------------------------------------------
for (const laboratorio of [undefined, 'true']) {
  for (const exigida of [undefined, true]) {
    test(`confirmar la ejecución operativa (laboratorio ${laboratorio ?? 'sin definir'}, exigencia global ${exigida ?? 'sin definir'}): exige siempre la reserva vigente de quien confirma`, async () => {
      const { operativaId } = await preparar({ laboratorio, exigida })
      assert.equal((await confirmarOperativa(operativaId, { usuario: null })).status, 401)
      const sinReserva = await confirmarOperativa(operativaId)
      assert.equal(sinReserva.status, 409)
      assert.equal(sinReserva.cuerpo.code, 'RESERVA_REQUERIDA')
      assert.equal((await operativaGuardada(operativaId)).confirmacionReview, undefined, 'nada se guardó')

      const titular = await adquirir('operador_a')
      const ajena = await confirmarOperativa(operativaId, { usuario: 'operador_b', cabeceras: { ...titular, 'x-reserva-instancia': 'pestana_operador_b' } })
      assert.equal(ajena.status, 409)
      assert.match(ajena.cuerpo.code, /^RESERVA_/)
      assert.equal((await operativaGuardada(operativaId)).confirmacionReview, undefined, 'una instancia ajena no confirma')

      const propia = await confirmarOperativa(operativaId, { cabeceras: titular })
      assert.equal(propia.status, 200, JSON.stringify(propia.cuerpo))
      assert.equal(propia.cuerpo.ejecucionId, operativaId)
      assert.equal((await operativaGuardada(operativaId)).confirmacionReview.usuarioId, 'operador_a')
      // La ruta del laboratorio es exclusivamente experimental: no confirma una ejecución operativa (aunque el identificador coincida con el de PostgreSQL).
      const porLaboratorio = await confirmar(operativaId, { cabeceras: titular })
      assert.notEqual(porLaboratorio.status, 200, 'la ruta experimental no confirma ejecuciones operativas')
      assert.deepEqual(await operativaGuardada(operativaId).then(({ confirmacionReview }) => confirmacionReview.usuarioId), 'operador_a')
    })
  }
}

// --- Con el Laboratorio IA habilitado ---------------------------------------------------------------------------------------------------------------------
test('laboratorio habilitado: las herramientas experimentales siguen disponibles (la selección sin familia vuelve a ser la de siempre)', async () => {
  const { operativaId, experimentalId } = await preparar({ laboratorio: 'true' })
  const operativa = await hidratacion(FAMILIA)
  assert.equal(operativa.status, 200)
  assert.equal(operativa.cuerpo.ejecucionId, operativaId)
  // Sin familia rige la selección de los circuitos históricos y experimentales: toma la última ejecución, la experimental (que acá no se puede hidratar).
  const sinFamilia = await hidratacion('')
  assert.notEqual(sinFamilia.status, 404)
  assert.match(sinFamilia.cuerpo.error, new RegExp(experimentalId))

  const lista = await pedir('GET', `/api/laboratorio-2/documentos/${DOC}/ejecuciones`)
  assert.equal(lista.status, 200)
  assert.equal((await pedir('GET', `/api/laboratorio-2/documentos/${DOC}/ejecuciones/${experimentalId}`)).status, 200)
  // (La consulta a la IA no se ejercita acá: nunca se llama a Terra en estas pruebas.)
})

test('laboratorio habilitado: confirmar una ejecución experimental llega al servicio (no se bloquea por la bandera) y el resultado lo decide su propia validación', async () => {
  const { experimentalId } = await preparar({ laboratorio: 'true' })
  const respuesta = await confirmar(experimentalId, { cabeceras: await adquirir('operador_a') })
  assert.notDeepEqual([respuesta.status, respuesta.cuerpo], [404, NO_ENCONTRADO])
  assert.notEqual(respuesta.status, 401)
  assert.equal(archivo(experimentalId).confirmacionReview === undefined || respuesta.status === 200, true)
})

// --- OCR por empresa (Etapa 3.2) ----------------------------------------------------------------------------------------------------------------------------
// Mismos routers, guard de reserva y errorHandler REALES. Con ocr.habilitado = false (o imposible de verificar) las rutas operativas se bloquean; las
// experimentales siguen gobernadas sólo por su bandera.
test('OCR deshabilitado: las rutas operativas de los laboratorios y matching-operativo responden 403 OCR_DESHABILITADO, aun con reserva válida', async () => {
  const { operativaId } = await preparar({ laboratorio: 'true' })
  const titular = await adquirir('operador_a')
  ocrDeLaEmpresa = false
  for (const respuesta of [
    await hidratacion(FAMILIA),
    await pedir('GET', `/api/laboratorio-2/documentos/${DOC}/entrada${FAMILIA}`),
    await pedir('GET', `/api/laboratorio-ia/documentos/${DOC}/contexto`),
    await pedir('GET', `${RUTA_OPERATIVA}/documentos/${DOC}/presentaciones`),
    await confirmarOperativa(operativaId, { cabeceras: titular }),
    await pedir('POST', `/api/matching-operativo/documentos/${DOC}/procesar`, { cabeceras: titular, cuerpo: {} }),
    await pedir('GET', `/api/matching-operativo/documentos/${DOC}/renglones/1/reconciliacion`),
  ]) {
    assert.equal(respuesta.status, 403, JSON.stringify(respuesta.cuerpo))
    assert.equal(respuesta.cuerpo.code, 'OCR_DESHABILITADO')
  }
  assert.equal((await operativaGuardada(operativaId)).confirmacionReview, undefined, 'no se confirmó nada')
  // Sin sesión sigue siendo 401 (la autenticación precede a la barrera).
  assert.equal((await hidratacion(FAMILIA, { usuario: null })).status, 401)
})

test('OCR imposible de verificar (parámetro ausente): fail-closed 503 OCR_NO_VERIFICABLE en las rutas operativas', async () => {
  await preparar({ laboratorio: 'true' })
  ocrDeLaEmpresa = undefined
  const respuesta = await hidratacion(FAMILIA)
  assert.equal(respuesta.status, 503)
  assert.equal(respuesta.cuerpo.code, 'OCR_NO_VERIFICABLE')
})

test('OCR deshabilitado: las rutas experimentales no consultan el parámetro (siguen sólo con su bandera) y el estado de lo ya guardado no cambia', async () => {
  const { operativaId, experimentalId } = await preparar({ laboratorio: 'true' })
  const instantanea = async () => JSON.stringify([await operativaGuardada(operativaId), archivo(experimentalId)])
  const antes = await instantanea()
  ocrDeLaEmpresa = false
  // Las presentaciones del laboratorio (archivos) también son experimentales: no consultan el parámetro.
  assert.equal((await pedir('GET', `/api/laboratorio-ia/documentos/${DOC}/presentaciones`)).status, 200)
  const lista = await pedir('GET', `/api/laboratorio-2/documentos/${DOC}/ejecuciones`)
  assert.equal(lista.status, 200)
  assert.equal((await pedir('GET', `/api/laboratorio-2/documentos/${DOC}/ejecuciones/${experimentalId}`)).status, 200)
  // La hidratación compacta es operativa con o sin familia (no depende de la bandera del laboratorio): también la gobierna el parámetro.
  assert.equal((await hidratacion('')).status, 403)
  assert.equal(await instantanea(), antes, 'ninguna ejecución cambió')
  // Rehabilitado, el circuito operativo vuelve sin otra acción.
  ocrDeLaEmpresa = true
  assert.equal((await hidratacion(FAMILIA)).status, 200)
})

// --- Regresión: variantes de URL de las rutas operativas (hallazgo de la auditoría de parametrización) -------------------------------------------------------
// Express 5 enruta con y sin barra final y sin distinguir mayúsculas; toda variante que llegue a un manejador operativo debe pasar por la barrera OCR.
// Una variante que Express no enruta responde con su 404 por defecto (no JSON) y no cuenta.
const crudo = async (metodo, ruta, { cuerpo } = {}) => {
  const respuesta = await respaldoFetch(destino + ruta, {
    method: metodo,
    headers: { 'content-type': 'application/json', 'x-prueba-usuario': 'operador_a' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  })
  const texto = await respuesta.text()
  let json = null
  try { json = JSON.parse(texto) } catch { /* 404 por defecto de Express */ }
  return { status: respuesta.status, json }
}
const ES_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const variantes = (ruta) => {
  const [camino, consulta] = ruta.split('?')
  const cambiarSegmentos = (fn) => camino.split('/').map((s) => (s === '' || ES_ID.test(s) ? s : fn(s))).join('/')
  const mayus = cambiarSegmentos((s) => s.toUpperCase())
  const capital = cambiarSegmentos((s) => s[0].toUpperCase() + s.slice(1))
  return [camino, `${camino}/`, `${camino}//`, mayus, `${mayus}/`, capital, `${capital}/`].map((p) => (consulta ? `${p}?${consulta}` : p))
}

test('OCR deshabilitado con la bandera del laboratorio habilitada: toda variante de URL operativa (barra final, mayúsculas) queda bloqueada', async () => {
  const { operativaId } = await preparar({ laboratorio: 'true' })
  const cuerpo = await cuerpoConfirmacion()
  ocrDeLaEmpresa = false
  const operativas = [
    ['GET', `/api/laboratorio-2/documentos/${DOC}/entrada${FAMILIA}`],
    ['GET', `/api/laboratorio-2/documentos/${DOC}/hidratacion-compacta${FAMILIA}`],
    ['GET', `/api/laboratorio-2/documentos/${DOC}/hidratacion-compacta`],
    ['PUT', `${RUTA_OPERATIVA}/documentos/${DOC}/ejecuciones/${operativaId}/confirmacion-review`, cuerpo],
    ['GET', `/api/laboratorio-ia/documentos/${DOC}/contexto`],
    ['GET', `${RUTA_OPERATIVA}/documentos/${DOC}/presentaciones`],
  ]
  let enrutadas = 0
  const fallas = []
  for (const [metodo, ruta, cuerpoPeticion] of operativas) {
    for (const variante of variantes(ruta)) {
      const { status, json } = await crudo(metodo, variante, { cuerpo: cuerpoPeticion })
      if (json === null) continue // no enrutada por Express
      enrutadas += 1
      if (status !== 403 || json.code !== 'OCR_DESHABILITADO') fallas.push(`${metodo} ${variante.replace(DOC, '<doc>').replace(operativaId, '<ejec>')} -> ${status}`)
    }
  }
  assert.deepEqual(fallas, [], 'variantes que eluden la barrera')
  assert.ok(enrutadas >= operativas.length * 3, `se esperaban al menos las variantes con barra final y en mayúsculas (enrutadas: ${enrutadas})`)
  assert.equal((await operativaGuardada(operativaId)).confirmacionReview, undefined, 'ninguna variante confirmó la ejecución')
})

test('OCR habilitado: las variantes de URL operativas siguen respondiendo como la canónica', async () => {
  const { operativaId } = await preparar({ laboratorio: 'true' })
  for (const ruta of [`/api/laboratorio-2/documentos/${DOC}/hidratacion-compacta${FAMILIA}`, `/api/laboratorio-ia/documentos/${DOC}/contexto`, `${RUTA_OPERATIVA}/documentos/${DOC}/presentaciones`]) {
    const canonica = await crudo('GET', ruta)
    assert.equal(canonica.status, 200, ruta)
    for (const variante of variantes(ruta)) {
      const { status, json } = await crudo('GET', variante)
      if (json === null) continue
      assert.notEqual(json.code, 'OCR_DESHABILITADO', variante)
      assert.equal(status, 200, variante)
    }
  }
  assert.ok(operativaId)
})

test('rutas experimentales: con OCR deshabilitado ninguna variante de URL se bloquea por el parámetro', async () => {
  const { experimentalId } = await preparar({ laboratorio: 'true' })
  ocrDeLaEmpresa = false
  for (const ruta of [`/api/laboratorio-2/documentos/${DOC}/ejecuciones`, `/api/laboratorio-2/documentos/${DOC}/ejecuciones/${experimentalId}`, `/api/laboratorio-ia/documentos`, `/api/laboratorio-ia/documentos/${DOC}/presentaciones`]) {
    for (const variante of variantes(ruta)) {
      const { json } = await crudo('GET', variante)
      assert.notEqual(json?.code, 'OCR_DESHABILITADO', variante)
    }
  }
})
