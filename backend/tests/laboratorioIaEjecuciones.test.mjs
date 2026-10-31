import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { directorioResultadosLaboratorioIa } from '../src/config/laboratorioIaConfig.js'
import { crearGuardaConcurrenciaIA } from '../src/services/iaContextualOperacion.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { DOCUMENTO_ID, PDF_FACTURA_SHA256, contextoFactura, fichaWinDev, matchingFactura, pdfFactura, respuestaCorrecta } from './helpers/laboratorioIaFactura.mjs'

// Laboratorio IA — persistencia experimental de ejecuciones en archivos JSON (directorios temporales).
// Respuestas de la IA simuladas: ninguna llamada real.

const EMPRESA_A = '11111111-1111-4111-8111-111111111111'
const EMPRESA_B = '22222222-2222-4222-8222-222222222222'
const API_KEY = 'sk-SECRETO-NO-PERSISTIR'

const directorioTemporal = () => mkdtempSync(join(tmpdir(), 'lab-ia-ejecuciones-'))
const archivosJson = (directorio) => readdirSync(directorio, { recursive: true }).filter((nombre) => String(nombre).endsWith('.json'))

// Base de la empresa: sólo la lectura del proveedor local; cualquier otra operación falla.
const dbSoloLectura = () => new Proxy({}, {
  get: (_, tabla) => {
    if (tabla !== 'compras_proveedores') throw new Error(`acceso no permitido: ${String(tabla)}`)
    return { findUnique: async () => ({ hfsql_proveedores_id: 555 }) }
  },
})

const cliente = ({ respuesta = respuestaCorrecta(), texto = null, error = null, llamadas }) => () => ({
  responses: {
    create: async () => {
      llamadas.push(1)
      if (error) throw error
      return {
        status: 'completed', model: 'gpt-6-astra',
        output: [{ type: 'message', content: [{ type: 'output_text', text: texto ?? JSON.stringify(respuesta) }] }],
        usage: { input_tokens: 3000, output_tokens: 9000, total_tokens: 12000, output_tokens_details: { reasoning_tokens: 7000 } },
      }
    },
  },
  cerrar: async () => {},
})

const servicio = ({ directorio, llamadas = [], ...opciones }) => crearLaboratorioIaInterpretacionService({
  contextoService: { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: async () => pdfFactura() },
  obtenerConfig: () => ({ apiKey: API_KEY, model: 'gpt-6-astra', reasoningEffort: 'xhigh', maxOutputTokens: 60000, timeoutMs: 1000, transporteTimeoutMs: 2000 }),
  crearCliente: cliente({ llamadas }),
  fetchImpl: async (url) => ({ ok: true, json: async () => [fichaWinDev(Number(String(url).split('/').pop()))] }),
  guardaIA: crearGuardaConcurrenciaIA({ obtenerMaximo: () => 2 }),
  registrarIA: () => {},
  consultaHabilitada: () => true,
  precios: () => ({ entrada: 2, salida: 8 }),
  ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => directorio }),
  ...opciones,
})
const parametros = (empresaId = EMPRESA_A) => ({
  db: dbSoloLectura(), id: DOCUMENTO_ID, cuerpo: { matching: matchingFactura() }, windevApiUrl: 'http://windev.test', empresaId, usuarioId: 'usuario-1',
})

test('1-2. la ejecución se crea y guarda la respuesta original, la verificación y las métricas', async () => {
  const directorio = directorioTemporal()
  const llamadas = []
  const resultado = await servicio({ directorio, llamadas }).interpretarIntegral3(parametros())
  assert.equal(llamadas.length, 1)
  assert.equal(resultado.guardada, true)
  assert.equal(resultado.estadoEjecucion, 'COMPLETADA')
  const [archivo] = archivosJson(directorio)
  assert.equal(archivo, join(EMPRESA_A, DOCUMENTO_ID, `${resultado.ejecucionId}.json`))
  const registro = JSON.parse(readFileSync(join(directorio, archivo), 'utf8'))
  assert.equal(registro.version, 'LABORATORIO_IA_EJECUCION_1')
  assert.deepEqual([registro.empresaId, registro.usuarioId, registro.documento.id, registro.documento.versionOcr], [EMPRESA_A, 'usuario-1', DOCUMENTO_ID, 'compras_documento_v2'])
  assert.deepEqual(registro.documento.pdf, { nombre: 'factura.pdf', sha256: PDF_FACTURA_SHA256, paginas: 1 }, 'sólo la referencia y el hash del PDF')
  assert.deepEqual(registro.configuracion, { modelo: 'gpt-6-astra', razonamiento: 'xhigh', maxOutputTokens: 60000, timeoutMs: 1000 })
  assert.deepEqual(Object.keys(registro.versiones).sort(), ['entrada', 'esquema', 'esquemaSha256', 'instrucciones', 'instruccionesSha256', 'respuesta'])
  assert.equal(registro.entrada.version, 'LABORATORIO_IA_ENTRADA_1')
  assert.deepEqual(registro.matching[1], { numeroLinea: 2, articuloSesId: 7703, origenAsociacion: 'DOCUMENTO' })
  assert.equal(registro.respuestaOriginal.texto, JSON.stringify(respuestaCorrecta()), 'el texto original exacto')
  assert.deepEqual(registro.respuestaOriginal.json, respuestaCorrecta())
  assert.equal(registro.verificacion.estado, 'SIN_DISCREPANCIAS')
  assert.deepEqual(registro.metricas.tokens, { entrada: 3000, salida: 9000, razonamiento: 7000, total: 12000 })
  assert.equal(registro.metricas.costoEstimadoUsd, 0.078)
  assert.equal(readFileSync(join(directorio, archivo), 'utf8').includes(API_KEY), false, 'sin credenciales')
})

test('1. la ejecución queda INICIADA (con la entrada) antes de que responda la IA', async () => {
  const directorio = directorioTemporal()
  let enCurso = null
  const servicioLento = servicio({
    directorio,
    crearCliente: () => ({
      responses: { create: async () => { enCurso = archivosJson(directorio).map((nombre) => JSON.parse(readFileSync(join(directorio, nombre), 'utf8'))); throw Object.assign(new Error('x'), { status: 500 }) } },
      cerrar: async () => {},
    }),
  })
  await assert.rejects(servicioLento.interpretarIntegral3(parametros()))
  assert.equal(enCurso.length, 1)
  assert.equal(enCurso[0].estado, 'INICIADA')
  assert.equal(enCurso[0].entrada.version, 'LABORATORIO_IA_ENTRADA_1')
})

test('3. un error de la consulta queda guardado como FALLIDA', async () => {
  const directorio = directorioTemporal()
  const llamadas = []
  const fallido = servicio({ directorio, llamadas, crearCliente: cliente({ llamadas, error: Object.assign(new Error('x'), { status: 500 }) }) })
  await assert.rejects(fallido.interpretarIntegral3(parametros()), { code: 'IA_NO_DISPONIBLE' })
  assert.equal(llamadas.length, 1, 'sin reintentos')
  const [ejecucion] = await fallido.listarEjecuciones({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA_A })
  assert.deepEqual([ejecucion.estado, ejecucion.error], ['FALLIDA', 'IA_NO_DISPONIBLE'])
  const recuperada = await fallido.obtenerEjecucion({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA_A, ejecucionId: ejecucion.ejecucionId })
  assert.equal(recuperada.error.mensaje, 'El análisis con IA no está disponible en este momento')

  // Una respuesta pagada que no es JSON se conserva tal cual (no se descarta).
  const textoRoto = servicio({ directorio, crearCliente: cliente({ llamadas, texto: '{"estado": "COMPL' }) })
  const resultado = await textoRoto.interpretarIntegral3(parametros())
  assert.deepEqual([resultado.estadoEjecucion, resultado.validacion.valida, resultado.respuesta], ['COMPLETADA', false, null])
  const archivo = archivosJson(directorio).find((nombre) => nombre.includes(resultado.ejecucionId))
  assert.equal(JSON.parse(readFileSync(join(directorio, archivo), 'utf8')).respuestaOriginal.texto, '{"estado": "COMPL')
})

test('4. recuperación: otra instancia (como al reabrir) devuelve exactamente lo guardado, sin consultar', async () => {
  const directorio = directorioTemporal()
  const original = await servicio({ directorio }).interpretarIntegral3(parametros())
  const llamadas = []
  const reabierto = servicio({ directorio, llamadas })
  const lista = await reabierto.listarEjecuciones({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA_A })
  assert.equal(lista.length, 1)
  assert.deepEqual(lista[0], {
    ejecucionId: original.ejecucionId, estado: 'COMPLETADA', creadaEn: original.creadaEn, actualizadaEn: lista[0].actualizadaEn,
    usuarioId: 'usuario-1', modalidadEntrada: 'PDF_JSON', modelo: 'gpt-6-astra', tokens: { entrada: 3000, salida: 9000, razonamiento: 7000, total: 12000 },
    costoEstimadoUsd: 0.078, duracionMs: lista[0].duracionMs, respuestaValida: true, verificacion: 'SIN_DISCREPANCIAS', error: null, decisiones: 0,
    // La respuesta simulada declara INTEGRAL_2: manda la versión de la respuesta, no la registrada al crear la ejecución.
    contrato: { version: 'LABORATORIO_IA_INTEGRAL_2', nombre: 'INTEGRAL_2', estado: 'HISTORICO' },
  })
  const recuperada = await reabierto.obtenerEjecucion({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA_A, ejecucionId: original.ejecucionId })
  const { guardada: _guardada, ...sinMarca } = original
  // Al leer se agrega (aditivo) la validación estructural de la respuesta contra su contrato; el resto es exactamente lo guardado.
  const { validacionEstructural, ...contratoGuardado } = recuperada.contrato
  assert.deepEqual(validacionEstructural, { valida: true, errores: [] })
  assert.deepEqual({ ...recuperada, contrato: contratoGuardado }, sinMarca)
  assert.equal(llamadas.length, 0, 'recuperar no consulta a la IA')
})

test('5. decisiones del operador: se actualizan en la misma ejecución y pasan a REVISADA', async () => {
  const directorio = directorioTemporal()
  const instancia = servicio({ directorio })
  const { ejecucionId } = await instancia.interpretarIntegral3(parametros())
  const base = { db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA_A, usuarioId: 'usuario-2', ejecucionId }
  const decisiones = {
    2: { netoLinea: { estado: 'ACEPTADO', valor: '10408.70', estadoComponente: 'DETERMINADO' } },
    3: { precioCostoUnitarioSes: { estado: 'CORREGIDO', valor: '1363.045', estadoComponente: 'DETERMINADO' } },
  }
  const revisada = await instancia.guardarDecisiones({ ...base, cuerpo: { decisiones } })
  assert.deepEqual([revisada.estadoEjecucion, revisada.decisiones, revisada.revision.usuarioId], ['REVISADA', decisiones, 'usuario-2'])
  const segunda = { ...decisiones, 4: { icl: { estado: 'ACEPTADO', valor: null, estadoComponente: 'NO_APLICA' } } }
  await instancia.guardarDecisiones({ ...base, cuerpo: { decisiones: segunda } })
  assert.equal(archivosJson(directorio).length, 1, 'la misma ejecución, sin copias')
  const recuperada = await servicio({ directorio }).obtenerEjecucion(base)
  assert.deepEqual(recuperada.decisiones, segunda)
  assert.deepEqual(recuperada.respuesta, respuestaCorrecta(), 'la respuesta original no cambia')
  for (const invalidas of [
    { 99: { netoLinea: { estado: 'ACEPTADO', valor: null, estadoComponente: null } } },
    { 2: { otroCampo: { estado: 'ACEPTADO', valor: null, estadoComponente: null } } },
    { 2: { netoLinea: { estado: 'CORREGIDO', valor: null, estadoComponente: 'DETERMINADO' } } },
    { 2: { netoLinea: { estado: 'CORREGIDO', valor: '1,5', estadoComponente: 'DETERMINADO' } } },
    { 2: { netoLinea: { estado: 'ACEPTADO', valor: '1', estadoComponente: 'DETERMINADO', extra: 1 } } },
  ]) {
    await assert.rejects(instancia.guardarDecisiones({ ...base, cuerpo: { decisiones: invalidas } }), { status: 400 })
  }
})

test('6. separación entre empresas: no se listan ni se leen ejecuciones de otra empresa', async () => {
  const directorio = directorioTemporal()
  const instancia = servicio({ directorio })
  const { ejecucionId } = await instancia.interpretarIntegral3(parametros(EMPRESA_A))
  assert.deepEqual(await instancia.listarEjecuciones({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA_B }), [])
  await assert.rejects(instancia.obtenerEjecucion({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA_B, ejecucionId }), { status: 404 })
  await assert.rejects(instancia.guardarDecisiones({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA_B, ejecucionId, cuerpo: { decisiones: {} } }), { status: 404 })
  // Un archivo copiado a la carpeta de otra empresa tampoco se acepta: el contenido debe coincidir.
  const store = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => directorio })
  const [archivo] = archivosJson(directorio)
  const destino = join(directorio, EMPRESA_B, DOCUMENTO_ID)
  mkdirSync(destino, { recursive: true })
  writeFileSync(join(destino, `${ejecucionId}.json`), readFileSync(join(directorio, archivo)))
  await assert.rejects(store.obtener({ empresaId: EMPRESA_B, documentoId: DOCUMENTO_ID, ejecucionId }), { status: 404 })
  // Ni rutas ni nombres arbitrarios: sólo UUID.
  for (const ejecucionInvalida of ['../../etc/passwd', `${ejecucionId}.json`, 'abc', '..']) {
    await assert.rejects(store.obtener({ empresaId: EMPRESA_A, documentoId: DOCUMENTO_ID, ejecucionId: ejecucionInvalida }), { status: 400 })
  }
  await assert.rejects(store.listar({ empresaId: '../x', documentoId: DOCUMENTO_ID }), { status: 400 })
})

test('7. sin sobrescrituras ni escrituras productivas; ubicación fuera del repositorio', async () => {
  const directorio = directorioTemporal()
  const instancia = servicio({ directorio })
  const primera = await instancia.interpretarIntegral3(parametros())
  const segunda = await instancia.interpretarIntegral3(parametros())
  assert.notEqual(primera.ejecucionId, segunda.ejecucionId)
  assert.equal(archivosJson(directorio).length, 2, 'cada ejecución en su archivo')
  assert.deepEqual(readdirSync(join(directorio, EMPRESA_A, DOCUMENTO_ID)).filter((nombre) => nombre.endsWith('.tmp')), [], 'sin temporales')

  // Un identificador repetido nunca pisa una ejecución existente.
  const fijo = '33333333-3333-4333-8333-333333333333'
  const store = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => directorio, nuevoId: () => fijo })
  const documento = { id: DOCUMENTO_ID }
  await store.crear({ empresaId: EMPRESA_A, usuarioId: 'u', documento, contenido: { marca: 'primera' } })
  await assert.rejects(store.crear({ empresaId: EMPRESA_A, usuarioId: 'u', documento, contenido: { marca: 'segunda' } }))
  assert.equal((await store.obtener({ empresaId: EMPRESA_A, documentoId: DOCUMENTO_ID, ejecucionId: fijo })).marca, 'primera')

  // La base de la empresa sólo se lee (dbSoloLectura falla ante cualquier otra operación) y la
  // configuración rechaza el repositorio y el almacenamiento de documentos.
  assert.throws(() => directorioResultadosLaboratorioIa({ SES_LAB_RESULTADOS_DIR: process.cwd() }), /fuera del repositorio/)
  assert.throws(() => directorioResultadosLaboratorioIa({ SES_LAB_RESULTADOS_DIR: join(directorio, 'docs', 'lab'), SES_DOCUMENT_STORAGE_ROOT: join(directorio, 'docs') }), /almacenamiento/)
  assert.throws(() => directorioResultadosLaboratorioIa({ SES_LAB_RESULTADOS_DIR: 'relativa/lab' }), /absoluta/)
  assert.equal(directorioResultadosLaboratorioIa({ SES_LAB_RESULTADOS_DIR: directorio }), directorio)
})
