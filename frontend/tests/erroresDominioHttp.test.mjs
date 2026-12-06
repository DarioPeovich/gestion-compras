import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { crearLaboratorio2Controller } from '../../backend/src/controllers/laboratorio2.controller.js'
import { crearMatchingOperativoController } from '../../backend/src/controllers/matchingOperativo.controller.js'
import { crearReservaDocumentoController } from '../../backend/src/controllers/reservaDocumento.controller.js'
import { VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 } from '../../backend/src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonoma.js'
import { errorHandler } from '../../backend/src/middleware/errorHandler.js'
import { crearExigirReservaEnMutaciones } from '../../backend/src/middleware/exigirReservaDocumento.js'
import { crearReservaTrabajoDocumentoService } from '../../backend/src/services/reservaTrabajoDocumentoService.js'
import { crearAlmacenReservasMemoria } from '../../backend/tests/helpers/almacenesReservaMemoria.mjs'
import { EMPRESA_SIMULADA, ESCENARIOS, crearEstadoSimulado, responderErrorComoBackend } from '../simulador/escenario.mjs'
import { VIGENCIA, vigenciaDeError } from '../src/components/facturasIa/preparacionFacturaEstado.js'
import { FAMILIA_OPERATIVA, resolverRutaDocumento } from '../src/components/labo2/rutaRegistroDocumento.js'
import apiClient, { API_URL, instalarIntegracionReserva } from '../src/services/apiClient.js'
import { obtenerFuenteHidratacionLabo2 } from '../src/services/laboratorio2Service.js'
import { obtenerRevisionOperativa } from '../src/services/matchingOperativoService.js'
import { CODIGOS_RESERVA, ESTADOS_RESERVA, crearClienteReservaDocumento, crearIntegracionApiClient, crearRegistroReservas } from '../src/services/reservaDocumentoService.js'

// Recorrido completo por HTTP: servicios REALES del navegador → controladores, guard de reserva y errorHandler REALES del backend → servicio REAL de
// Laboratorio 2 con los datos ficticios del simulador y reservas en memoria. Sin bases, red externa, WinDev ni OpenAI.
const express = createRequire(new URL('../../backend/package.json', import.meta.url))('express')

const ID = ESCENARIOS.mercaderia.id
const base = `/documentos-compras/${ID}`
const documentoBandeja = { id: ID, tieneJson: true, listoParaRegistrar: false, listoParaCompletarEnIngreso: false, revisadoEnLaboratorio2: false }
const resolver = () => resolverRutaDocumento(documentoBandeja, { obtenerFuente: obtenerFuenteHidratacionLabo2, laboratorioHabilitado: false })
const rechazoDe = (promesa) => promesa.then(() => assert.fail('se esperaba un rechazo'), (error) => error)

const levantar = async (t, { procesados }) => {
  const estado = await crearEstadoSimulado({ directorio: mkdtempSync(join(tmpdir(), 'errores-http-')), procesados })
  const almacen = crearAlmacenReservasMemoria()
  const reservas = crearReservaTrabajoDocumentoService({ obtenerAlmacen: (db) => db.almacen })
  const db = { ...estado.parametros(ID).db, almacen }

  const laboratorio2 = crearLaboratorio2Controller({ service: estado.servicio })
  const operativo = crearMatchingOperativoController({ laboratorio2: estado.servicio })
  const reserva = crearReservaDocumentoController({ servicio: reservas, existeDocumento: async () => true })

  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    const login = req.headers['x-prueba-operador'] ?? 'operador_a'
    req.auth = { usuarioId: login, login }
    req.contextoEmpresa = { empresaId: EMPRESA_SIMULADA }
    req.prismaEmpresa = db
    next()
  })
  app.get('/api/laboratorio-2/documentos/:id/hidratacion-compacta', laboratorio2.fuenteHidratacion)
  app.post('/api/reservas-documento/:id', reserva.adquirir)
  app.use('/api/matching-operativo/documentos/:id', crearExigirReservaEnMutaciones({ servicio: reservas, exigida: () => true }))
  app.post('/api/matching-operativo/documentos/:id/revision', operativo.revisar)
  app.use(errorHandler)

  const servidor = await new Promise((listo) => { const s = app.listen(0, '127.0.0.1', () => listo(s)) })
  const destino = `http://127.0.0.1:${servidor.address().port}/api`
  const fetchOriginal = globalThis.fetch
  const consoleOriginal = console.error
  const sesion = { operador: 'operador_a', respuestas: [] }
  // Toda petición del cliente va al servidor de la prueba: ninguna puede alcanzar un backend real.
  globalThis.fetch = async (url, opciones = {}) => {
    assert.ok(String(url).startsWith(`${API_URL}/`), `petición inesperada: ${url}`)
    const cabeceras = new Headers(opciones.headers)
    cabeceras.set('x-prueba-operador', sesion.operador)
    const respuesta = await fetchOriginal(String(url).replace(API_URL, destino), { ...opciones, headers: cabeceras })
    sesion.respuestas.push({ status: respuesta.status, cuerpo: await respuesta.clone().json() })
    return respuesta
  }
  console.error = () => {}

  let desinstalar = () => {}
  // Cada operador es una pestaña con su propio registro de reservas.
  const pestana = (operador) => {
    const registro = crearRegistroReservas({ cliente: crearClienteReservaDocumento({ api: apiClient }), programar: () => () => {} })
    return {
      usar: () => {
        desinstalar()
        sesion.operador = operador
        desinstalar = instalarIntegracionReserva(crearIntegracionApiClient(registro))
        return registro
      },
    }
  }

  t.after(async () => {
    desinstalar()
    globalThis.fetch = fetchOriginal
    console.error = consoleOriginal
    servidor.closeAllConnections()
    await new Promise((listo) => servidor.close(listo))
  })

  return { estado, sesion, pestana }
}

// Copia la ejecución operativa como experimental (PROMPT_8.8 con PackCompra) en un documento sin interpretación operativa, como el caso observado.
const agregarSoloExperimental = async (estado) => {
  const modelo = await crearEstadoSimulado({ directorio: mkdtempSync(join(tmpdir(), 'errores-http-modelo-')) })
  // El modelo es la ejecución OPERATIVA del simulador (PostgreSQL en memoria); la copia experimental se guarda en el almacén de archivos.
  const [original] = await modelo.ejecucionesOperativas.listar({ db: modelo.parametros(ID).db, empresaId: EMPRESA_SIMULADA, documentoId: ID })
  const creada = await estado.ejecuciones.crear({
    empresaId: EMPRESA_SIMULADA, usuarioId: '22222222-2222-4222-8222-222222222222', documento: original.documento,
    contenido: { versiones: { ...original.versiones, instrucciones: VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 }, entrada: original.entrada },
  })
  await estado.ejecuciones.actualizar({
    empresaId: EMPRESA_SIMULADA, documentoId: ID, ejecucionId: creada.ejecucionId,
    cambios: () => ({ estado: 'COMPLETADA', respuestaOriginal: original.respuestaOriginal, estructura: original.estructura, metricas: original.metricas }),
  })
}

test('documento sin ejecución operativa: la bandeja recibe el código y lleva a Preparación', async (t) => {
  const { estado, sesion } = await levantar(t, { procesados: false })
  for (const preparar of [async () => {}, () => agregarSoloExperimental(estado)]) {
    await preparar()
    const error = await rechazoDe(obtenerFuenteHidratacionLabo2(ID, FAMILIA_OPERATIVA))
    assert.equal(error.status, 404)
    assert.equal(error.code, 'LABO2_HIDRATACION_SIN_EJECUCION')
    assert.deepEqual(sesion.respuestas.at(-1).cuerpo, { ok: false, error: error.message, code: 'LABO2_HIDRATACION_SIN_EJECUCION' })
    assert.deepEqual(await resolver(), { ruta: `${base}/preparacion-factura` })
  }
})

test('interpretación económica desactualizada: la bandeja lleva a Preparación y no la da por vigente', async (t) => {
  const { estado, pestana } = await levantar(t, { procesados: true })
  assert.deepEqual(await resolver(), { ruta: `${base}/revision-factura` })
  // El operador cambia la vinculación de un renglón: la interpretación guardada deja de corresponder.
  estado.asociaciones.get(ID).set(1, 102)

  const error = await rechazoDe(obtenerFuenteHidratacionLabo2(ID, FAMILIA_OPERATIVA))
  assert.equal(error.status, 409)
  assert.equal(error.code, 'LABO2_EJECUCION_DESACTUALIZADA')
  assert.deepEqual(await resolver(), { ruta: `${base}/preparacion-factura` })

  await pestana('operador_a').usar().adquirir(ID)
  const revision = await rechazoDe(obtenerRevisionOperativa(ID))
  assert.equal(revision.code, 'LABO2_EJECUCION_DESACTUALIZADA')
  assert.equal(vigenciaDeError(revision), VIGENCIA.SIN_EJECUCION)
})

test('Preparación de una factura todavía no procesada: se reconoce sin ejecución y puede procesarse', async (t) => {
  const { pestana } = await levantar(t, { procesados: false })
  await pestana('operador_a').usar().adquirir(ID)
  const error = await rechazoDe(obtenerRevisionOperativa(ID))
  assert.equal(error.status, 409)
  assert.equal(error.code, 'REVISION_SIN_EJECUCION')
  assert.equal(vigenciaDeError(error), VIGENCIA.SIN_EJECUCION)
})

test('documento reservado por otro operador: la bandeja lo deriva a Preparación, que informa al titular', async (t) => {
  const { sesion, pestana } = await levantar(t, { procesados: false })
  const titular = pestana('operador_a')
  const otro = pestana('operador_b')
  assert.equal((await titular.usar().adquirir(ID)).estado, ESTADOS_RESERVA.ACTIVA)

  const registroOtro = otro.usar()
  assert.deepEqual(await resolver(), { ruta: `${base}/preparacion-factura` })
  const reserva = await registroOtro.adquirir(ID)
  assert.equal(reserva.estado, ESTADOS_RESERVA.EN_USO)
  assert.equal(reserva.editable, false)
  assert.equal(reserva.titular.login, 'operador_a')
  assert.equal(sesion.respuestas.at(-1).status, 409)
  assert.equal(sesion.respuestas.at(-1).cuerpo.code, CODIGOS_RESERVA.EN_USO)
})

test('el simulador responde los errores con el mismo contrato que el backend', async (t) => {
  const { estado, sesion } = await levantar(t, { procesados: false })
  await rechazoDe(obtenerFuenteHidratacionLabo2(ID, FAMILIA_OPERATIVA))
  const delSimulador = []
  const enviar = (status, cuerpo) => delSimulador.push({ status, cuerpo })
  responderErrorComoBackend(await rechazoDe(estado.servicio.fuenteHidratacion({ ...estado.parametros(ID), familia: FAMILIA_OPERATIVA })), enviar)
  assert.deepEqual(delSimulador[0], sesion.respuestas.at(-1))
  responderErrorComoBackend(Object.assign(new Error('detalle interno'), { code: 'ENOENT' }), enviar)
  assert.deepEqual(delSimulador[1], { status: 500, cuerpo: { ok: false, error: 'Error interno del servidor' } })
})
