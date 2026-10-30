import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { combinarConGuardado } from '../scripts/experimentos/matchingPresentacionesIntegral5.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { ARCHIVO_PRESENTACIONES_LABORATORIO_IA, crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { DOCUMENTO_ID, contextoFactura } from './helpers/laboratorioIaFactura.mjs'

// Laboratorio 1 — confirmación de presentación UNIDAD / PACK por renglón (lógica de INTEGRAL_5 sobre el documento del
// laboratorio). Directorios temporales y contexto simulado: sin base de datos, sin red y sin IA.

const EMPRESA_A = '11111111-1111-4111-8111-111111111111'
const EMPRESA_B = '22222222-2222-4222-8222-222222222222'
const OTRO_DOCUMENTO = '33333333-3333-4333-8333-333333333333'

const directorio = () => mkdtempSync(join(tmpdir(), 'lab-ia-presentaciones-'))
const servicio = ({ dir, contexto = contextoFactura }) => crearLaboratorioIaPresentacionesService({
  contextoService: { obtenerContexto: async () => contexto() },
  obtenerDirectorio: () => dir,
  ahora: () => new Date('2026-10-30T12:00:00.000Z'),
})
const base = (empresaId = EMPRESA_A) => ({ db: {}, id: DOCUMENTO_ID, empresaId })
const decision = (extra = {}) => ({ articuloSesId: 7703, confirmado: true, matchingCorrecto: true, modoFacturacion: 'UNIDAD', unidadesPorPack: null, ...extra })
const archivoDe = (dir, empresaId = EMPRESA_A, documentoId = DOCUMENTO_ID) => join(dir, empresaId, documentoId, ARCHIVO_PRESENTACIONES_LABORATORIO_IA)

test('1. confirma UNIDAD y queda vinculada a la factura exacta, su PDF y el renglón', async () => {
  const dir = directorio()
  const resultado = await servicio({ dir }).guardar({ ...base(), numeroLinea: 2, cuerpo: decision() })
  assert.equal(resultado.registro.estado, 'CONFIRMADO')
  assert.equal(resultado.registro.modoFacturacion, 'UNIDAD')
  assert.equal(resultado.registro.unidadesPorPack, null)
  const guardado = JSON.parse(readFileSync(archivoDe(dir), 'utf8'))
  assert.equal(guardado.version, 'matching_presentaciones_integral_5_v1', 'mismo formato que INTEGRAL_5')
  assert.equal(guardado.documento.documentoId, DOCUMENTO_ID)
  assert.equal(guardado.documento.pdfSha256, contextoFactura().documento.pdfSha256)
  assert.deepEqual(guardado.renglones.map(({ numeroLinea, documentoId, codigoImpreso, articuloSesId, estado }) => ({ numeroLinea, documentoId, codigoImpreso, articuloSesId, estado })),
    [{ numeroLinea: 2, documentoId: DOCUMENTO_ID, codigoImpreso: '10111276', articuloSesId: 7703, estado: 'CONFIRMADO' }])
  assert.equal(guardado.renglones[0].confirmadoEn, '2026-10-30T12:00:00.000Z')
})

test('2. confirma PACK con unidades válidas', async () => {
  const dir = directorio()
  const resultado = await servicio({ dir }).guardar({ ...base(), numeroLinea: 3, cuerpo: decision({ articuloSesId: 7705, modoFacturacion: 'PACK', unidadesPorPack: 12 }) })
  assert.equal(resultado.registro.estado, 'CONFIRMADO')
  assert.equal(resultado.registro.modoFacturacion, 'PACK')
  assert.equal(resultado.registro.unidadesPorPack, 12)
})

test('3. rechaza PACK sin cantidad válida, UNIDAD con unidades, confirmar sin verificar y sin artículo; no escribe nada', async () => {
  const dir = directorio()
  const s = servicio({ dir })
  const rechazos = [
    [decision({ modoFacturacion: 'PACK', unidadesPorPack: null }), /necesita unidades por pack/],
    [decision({ modoFacturacion: 'PACK', unidadesPorPack: 0 }), /entero mayor que cero/],
    [decision({ modoFacturacion: 'PACK', unidadesPorPack: -6 }), /entero mayor que cero/],
    [decision({ modoFacturacion: 'PACK', unidadesPorPack: 1.5 }), /entero mayor que cero/],
    [decision({ modoFacturacion: 'PACK', unidadesPorPack: '6' }), /entero mayor que cero/],
    [decision({ modoFacturacion: 'UNIDAD', unidadesPorPack: 6 }), /sólo corresponden a PACK/],
    [decision({ modoFacturacion: null }), /elegir UNIDAD o PACK/],
    [decision({ modoFacturacion: 'DOCENA' }), /UNIDAD o PACK/],
    [decision({ matchingCorrecto: false }), /verificar que el artículo SES corresponde/],
    [decision({ articuloSesId: null }), /sin artículo SES/],
    [decision({ articuloSesId: 0 }), /«articuloSesId»/],
  ]
  for (const [cuerpo, mensaje] of rechazos) {
    await assert.rejects(s.guardar({ ...base(), numeroLinea: 2, cuerpo }), (error) => error.status === 400 && mensaje.test(error.message), JSON.stringify(cuerpo))
  }
  await assert.rejects(s.guardar({ ...base(), numeroLinea: 99, cuerpo: decision() }), (error) => error.status === 404)
  await assert.rejects(s.guardar({ ...base(), numeroLinea: 2, cuerpo: null }), (error) => error.status === 400)
  assert.equal(existsSync(archivoDe(dir)), false, 'nada inválido se guarda')
  // Un borrador parcial sí se conserva, pero no queda confirmado.
  const borrador = await s.guardar({ ...base(), numeroLinea: 2, cuerpo: decision({ confirmado: false, modoFacturacion: 'PACK', unidadesPorPack: null }) })
  assert.equal(borrador.registro.estado, 'PENDIENTE')
})

test('4. al cambiar el artículo SES la confirmación deja de valer y hay que confirmar de nuevo', async () => {
  const dir = directorio()
  const s = servicio({ dir })
  await s.guardar({ ...base(), numeroLinea: 2, cuerpo: decision({ modoFacturacion: 'PACK', unidadesPorPack: 10 }) })
  const { renglones } = await s.obtener(base())
  const guardado = { renglones }
  const conArticulo = (articuloSesId) => combinarConGuardado([{ numeroLinea: 2, codigoImpreso: '10111276', matching: { articuloSesId } }], guardado)[0]
  assert.equal(conArticulo(7703).estado, 'CONFIRMADO')
  const cambiado = conArticulo(7705)
  assert.equal(cambiado.estado, 'PENDIENTE')
  assert.equal(cambiado.modoFacturacion, null)
  assert.equal(cambiado.unidadesPorPack, null)
  assert.match(cambiado.advertencia, /cambió/)
  // Confirmar con el artículo nuevo reemplaza a la anterior: queda atada al nuevo artículo.
  await s.guardar({ ...base(), numeroLinea: 2, cuerpo: decision({ articuloSesId: 7705, modoFacturacion: 'UNIDAD' }) })
  const despues = (await s.obtener(base())).renglones
  assert.equal(despues.length, 1)
  assert.equal(despues[0].articuloSesId, 7705)
})

test('5. recupera las confirmaciones al reabrir la misma factura, sin confirmar de nuevo', async () => {
  const dir = directorio()
  await servicio({ dir }).guardar({ ...base(), numeroLinea: 2, cuerpo: decision() })
  await servicio({ dir }).guardar({ ...base(), numeroLinea: 3, cuerpo: decision({ articuloSesId: 7705, modoFacturacion: 'PACK', unidadesPorPack: 6 }) })
  const reabierto = await servicio({ dir }).obtener(base())
  assert.deepEqual(reabierto.renglones.map(({ numeroLinea, estado, modoFacturacion, unidadesPorPack }) => ({ numeroLinea, estado, modoFacturacion, unidadesPorPack })), [
    { numeroLinea: 2, estado: 'CONFIRMADO', modoFacturacion: 'UNIDAD', unidadesPorPack: null },
    { numeroLinea: 3, estado: 'CONFIRMADO', modoFacturacion: 'PACK', unidadesPorPack: 6 },
  ])
  // Una factura sin confirmaciones y otra empresa no ven nada.
  assert.deepEqual((await servicio({ dir }).obtener(base(EMPRESA_B))).renglones, [])
  const vacio = directorio()
  assert.deepEqual((await servicio({ dir: vacio }).obtener(base())).renglones, [])
  assert.equal(existsSync(archivoDe(vacio)), false, 'leer no crea el archivo')
})

test('6. rechaza confirmaciones que pertenecen a otro documento o a otro PDF', async () => {
  const dir = directorio()
  await servicio({ dir }).guardar({ ...base(), numeroLinea: 2, cuerpo: decision() })
  // Mismo documento pero el PDF registrado cambió.
  const otroPdf = () => { const c = contextoFactura(); c.documento.pdfSha256 = 'f'.repeat(64); return c }
  await assert.rejects(servicio({ dir, contexto: otroPdf }).obtener(base()), (error) => error.status === 409 && error.code === 'PRESENTACIONES_NO_VALIDAS')
  await assert.rejects(servicio({ dir, contexto: otroPdf }).guardar({ ...base(), numeroLinea: 2, cuerpo: decision() }), (error) => error.status === 409)
  // Archivo de otra factura copiado a la carpeta de ésta.
  mkdirSync(join(dir, EMPRESA_A, OTRO_DOCUMENTO), { recursive: true })
  const ajeno = join(dir, EMPRESA_A, OTRO_DOCUMENTO, ARCHIVO_PRESENTACIONES_LABORATORIO_IA)
  copyFileSync(archivoDe(dir), ajeno)
  const contextoOtro = () => { const c = contextoFactura(); c.documento.id = OTRO_DOCUMENTO; return c }
  await assert.rejects(servicio({ dir, contexto: contextoOtro }).obtener({ ...base(), id: OTRO_DOCUMENTO }), (error) => error.status === 409 && /otro documento/.test(error.message))
  // Sin hash de PDF no hay identidad documental: no se guarda ni se lee.
  const sinHash = () => { const c = contextoFactura(); c.documento.pdfSha256 = null; return c }
  await assert.rejects(servicio({ dir: directorio(), contexto: sinHash }).guardar({ ...base(), numeroLinea: 2, cuerpo: decision() }), (error) => error.status === 422)
  // Un archivo dañado se informa y no se repara.
  const dañado = directorio()
  mkdirSync(join(dañado, EMPRESA_A, DOCUMENTO_ID), { recursive: true })
  writeFileSync(archivoDe(dañado), '{ no es json')
  await assert.rejects(servicio({ dir: dañado }).obtener(base()), (error) => error.status === 500)
  assert.equal(readFileSync(archivoDe(dañado), 'utf8'), '{ no es json')
})

test('7. compatible con las ejecuciones históricas de Laboratorio 1: no las ve ni las altera, y no altera su listado', async () => {
  const dir = directorio()
  const almacen = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir })
  const creada = await almacen.crear({ empresaId: EMPRESA_A, usuarioId: 'u', documento: { id: DOCUMENTO_ID }, contenido: { configuracion: {}, entrada: { x: 1 } } })
  const archivoEjecucion = join(dir, EMPRESA_A, DOCUMENTO_ID, `${creada.ejecucionId}.json`)
  const antes = readFileSync(archivoEjecucion, 'utf8')
  await servicio({ dir }).guardar({ ...base(), numeroLinea: 2, cuerpo: decision() })
  assert.equal(readFileSync(archivoEjecucion, 'utf8'), antes, 'la ejecución guardada no se toca')
  const listadas = await almacen.listar({ empresaId: EMPRESA_A, documentoId: DOCUMENTO_ID })
  assert.deepEqual(listadas.map(({ ejecucionId }) => ejecucionId), [creada.ejecucionId], 'el archivo de presentaciones no es una ejecución')
  assert.deepEqual(readdirSync(join(dir, EMPRESA_A, DOCUMENTO_ID)).sort(), [ARCHIVO_PRESENTACIONES_LABORATORIO_IA, `${creada.ejecucionId}.json`].sort())
})

test('el servicio sólo lee el contexto y escribe el archivo de presentaciones: sin base de datos productiva', async () => {
  const dir = directorio()
  const tocadas = []
  const s = crearLaboratorioIaPresentacionesService({
    contextoService: { obtenerContexto: async ({ db }) => { tocadas.push(db); return contextoFactura() } },
    obtenerDirectorio: () => dir,
  })
  const db = new Proxy({}, { get: (_, tabla) => { throw new Error(`acceso no permitido: ${String(tabla)}`) } })
  await s.guardar({ db, id: DOCUMENTO_ID, empresaId: EMPRESA_A, numeroLinea: 2, cuerpo: decision() })
  await s.obtener({ db, id: DOCUMENTO_ID, empresaId: EMPRESA_A })
  assert.equal(tocadas.length, 2)
})
