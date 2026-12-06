import assert from 'node:assert/strict'
import test from 'node:test'

import { VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPack.js'
import { crearLaboratorioIaController } from '../src/controllers/laboratorioIa.controller.js'
import { crearMatchingOperativoController } from '../src/controllers/matchingOperativo.controller.js'
import { crearLaboratorio2Controller } from '../src/controllers/laboratorio2.controller.js'
import { FAMILIA_FISCAL_AUTONOMA_SIN_PACK, crearLaboratorio2Service } from '../src/services/laboratorio2Service.js'
import { crearEjecucionesOperativasEnMemoria } from './helpers/ejecucionesOperativasMemoria.mjs'
import routerLaboratorioIa from '../src/routes/laboratorioIa.routes.js'
import routerLaboratorio2 from '../src/routes/laboratorio2.routes.js'
import routerMatchingOperativo from '../src/routes/matchingOperativo.routes.js'

// Etapa 5 de la consolidación de persistencia operativa: las acciones EXPERIMENTALES (archivos JSON) no leen ni escriben el almacén OPERATIVO (PostgreSQL)
// y el circuito operativo no lee los archivos experimentales. Sin red, sin base y sin IA.
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const DOCUMENTO = 'aaaaaaaa-0000-4000-8000-000000000001'
const EJECUCION = 'bbbbbbbb-0000-4000-8000-000000000002'

const respuesta = () => {
  const r = { cuerpo: null, json: (valor) => { r.cuerpo = valor; return r } }
  return r
}
const peticion = () => ({ prismaEmpresa: { marca: 'db' }, params: { id: DOCUMENTO }, contextoEmpresa: { empresaId: EMPRESA, windevApiUrl: 'http://windev.test' }, auth: { usuarioId: 'u' }, body: {} })
const rutas = (router) => router.stack.filter((capa) => capa.route).map((capa) => `${Object.keys(capa.route.methods)[0].toUpperCase()} ${capa.route.path}`)

// Repositorio operativo ESPÍA: cuenta cada operación, para demostrar que una acción experimental nunca lo toca.
const espiar = (repo) => {
  const llamadas = []
  return { llamadas, repo: Object.fromEntries(Object.entries(repo).map(([nombre, operacion]) => [nombre, (...args) => { llamadas.push(nombre); return operacion(...args) }])) }
}

test('lectura de presentaciones: la ruta operativa lee sólo PostgreSQL y la del laboratorio sólo archivos', async () => {
  const lecturas = []
  const operativo = { obtener: async () => { lecturas.push('pg'); return { documento: null, renglones: [{ numeroLinea: 1 }], invalidadas: [] } } }
  const experimental = { obtener: async () => { lecturas.push('archivos'); return { documento: null, renglones: [{ numeroLinea: 9 }], invalidadas: [] } } }

  const resOperativa = respuesta()
  await crearMatchingOperativoController({ presentaciones: operativo }).obtenerPresentaciones(peticion(), resOperativa, (e) => { throw e })
  assert.deepEqual(resOperativa.cuerpo.renglones, [{ numeroLinea: 1 }])
  assert.deepEqual(lecturas, ['pg'])

  const resExperimental = respuesta()
  await crearLaboratorioIaController({ presentacionesService: experimental }).obtenerPresentaciones(peticion(), resExperimental, (e) => { throw e })
  assert.deepEqual(resExperimental.cuerpo.renglones, [{ numeroLinea: 9 }])
  assert.deepEqual(lecturas, ['pg', 'archivos'])
})

test('lectura de presentaciones: un fallo del almacén operativo se informa y no recurre a los archivos', async () => {
  const lecturas = []
  const error = new Error('PostgreSQL no disponible')
  const errores = []
  const operativo = { obtener: async () => { lecturas.push('pg'); throw error } }
  await crearMatchingOperativoController({ presentaciones: operativo }).obtenerPresentaciones(peticion(), respuesta(), (e) => errores.push(e))
  assert.deepEqual(errores, [error])
  assert.deepEqual(lecturas, ['pg'])
})

test('rutas: el GET de presentaciones y la confirmación del Review operativos cuelgan de matching-operativo; las del laboratorio se conservan', () => {
  assert.ok(rutas(routerMatchingOperativo).includes('GET /documentos/:id/presentaciones'))
  assert.ok(rutas(routerMatchingOperativo).includes('PUT /documentos/:id/ejecuciones/:ejecucionId/confirmacion-review'))
  assert.ok(rutas(routerLaboratorioIa).includes('GET /documentos/:id/presentaciones'), 'la ruta del laboratorio se conserva (experimental)')
  assert.ok(rutas(routerLaboratorio2).includes('PUT /documentos/:id/ejecuciones/:ejecucionId/confirmacion-review'), 'la ruta del laboratorio se conserva (experimental)')
})

test('hidratación sin familia: no sustituye la lectura experimental por la ejecución operativa (laboratorio deshabilitado) ni toca PostgreSQL', async () => {
  const operativas = crearEjecucionesOperativasEnMemoria()
  const espia = espiar(operativas.repo)
  const servicio = crearLaboratorio2Service({ ejecucionesOperativas: espia.repo, laboratorioHabilitado: () => false, ejecuciones: { listar: async () => { throw new Error('no debe leer archivos') } } })
  await assert.rejects(servicio.fuenteHidratacion({ db: {}, id: DOCUMENTO, empresaId: EMPRESA }), { status: 404, code: 'LABO2_HIDRATACION_SIN_EJECUCION' })
  assert.deepEqual(espia.llamadas, [], 'ninguna operación sobre PostgreSQL')
})

test('hidratación sin familia con el laboratorio habilitado: lee sólo archivos; con familia, sólo PostgreSQL', async () => {
  const operativas = crearEjecucionesOperativasEnMemoria()
  const espia = espiar(operativas.repo)
  const archivos = []
  const servicio = crearLaboratorio2Service({
    ejecucionesOperativas: espia.repo,
    laboratorioHabilitado: () => true,
    contextoService: { obtenerContexto: async () => ({ documento: { id: DOCUMENTO, pdfSha256: 'a'.repeat(64) } }) },
    ejecuciones: { listar: async () => { archivos.push('listar'); return [] } },
    cargarFuenteHidratacion: async () => { throw Object.assign(new Error('sin caso'), { code: 'LABO2_HIDRATACION_CASO_NO_ADMITIDO' }) },
  })
  await assert.rejects(servicio.fuenteHidratacion({ db: {}, id: DOCUMENTO, empresaId: EMPRESA }), { code: 'LABO2_HIDRATACION_SIN_EJECUCION' })
  assert.ok(archivos.length > 0, 'leyó el almacén de archivos')
  assert.deepEqual(espia.llamadas, [], 'sin familia nunca consulta PostgreSQL')

  const antes = archivos.length
  await assert.rejects(servicio.fuenteHidratacion({ db: {}, id: DOCUMENTO, empresaId: EMPRESA, familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK }), { code: 'LABO2_HIDRATACION_SIN_EJECUCION' })
  assert.ok(espia.llamadas.includes('listar'), 'con familia consulta PostgreSQL')
  assert.equal(archivos.length, antes, 'con familia no lee archivos')
})

test('acciones experimentales con el UUID de una ejecución operativa: no la leen, no la confirman, no la evalúan y no la modifican', async () => {
  const operativas = crearEjecucionesOperativasEnMemoria({ nuevoId: () => EJECUCION })
  // Ejecución operativa sembrada con el MISMO identificador que se pide por la vía experimental.
  await operativas.repo.crear({
    empresaId: EMPRESA, usuarioId: 'u', documento: { id: DOCUMENTO, pdf: { sha256: 'a'.repeat(64) }, proveedorId: 7 },
    contenido: { versiones: { instrucciones: VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, esquema: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, pdfSha256: 'a'.repeat(64) }, entrada: {} },
  })
  const antes = JSON.stringify([...operativas.memoria.filas.values()])
  const espia = espiar(operativas.repo)
  const noEncontrada = Object.assign(new Error('Ejecución no encontrada'), { status: 404 })
  const archivos = {
    listar: async () => [],
    obtener: async () => { throw noEncontrada },
    actualizar: async () => { throw noEncontrada },
    crear: async () => { throw new Error('no se crea nada') },
  }
  const servicio = crearLaboratorio2Service({ ejecucionesOperativas: espia.repo, ejecuciones: archivos, laboratorioHabilitado: () => true })
  const parametros = { db: {}, id: DOCUMENTO, empresaId: EMPRESA, usuarioId: 'u', ejecucionId: EJECUCION }

  assert.deepEqual(await servicio.listar(parametros), [])
  await assert.rejects(servicio.obtener(parametros), { status: 404 })
  await assert.rejects(servicio.evaluar({ ...parametros, cuerpo: { resultado: 'EXITO' } }), { status: 404 })
  await assert.rejects(servicio.confirmarRevision({ ...parametros, cuerpo: { decisiones: {}, proveedorId: 7 }, reserva: { validadaPorElGuard: true, token: 't' } }))

  assert.deepEqual(espia.llamadas, [], 'ninguna operación experimental pasó por el repositorio operativo')
  assert.equal(JSON.stringify([...operativas.memoria.filas.values()]), antes, 'la ejecución operativa no cambió')
})

test('el controlador del laboratorio no recibe escritores operativos: su confirmación se fija como experimental', async () => {
  const recibidos = []
  const servicio = { confirmarRevision: async (parametros) => { recibidos.push(parametros); return { ejecucionId: EJECUCION } } }
  const req = { ...peticion(), params: { id: DOCUMENTO, ejecucionId: EJECUCION }, body: { operativa: true }, query: { operativa: 'true' }, headers: { 'x-operativa': 'true' } }
  await crearLaboratorio2Controller({ service: servicio }).confirmarRevision(req, respuesta(), (e) => { throw e })
  assert.equal(recibidos[0].operativa, undefined, 'el origen operativo no se deriva de la petición')

  const operativo = []
  await crearMatchingOperativoController({ laboratorio2: { confirmarRevision: async (parametros) => { operativo.push(parametros); return {} } } })
    .confirmarRevision({ ...req, reservaDocumento: { token: 't' } }, respuesta(), (e) => { throw e })
  assert.equal(operativo[0].operativa, true, 'el controlador operativo fija su origen')
})
