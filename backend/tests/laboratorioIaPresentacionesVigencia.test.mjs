import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import {
  ARCHIVO_PRESENTACIONES_LABORATORIO_IA, crearLaboratorioIaPresentacionesService, huellaEvidenciaRenglon,
} from '../src/services/laboratorioIaPresentacionesService.js'
import { DOCUMENTO_ID, contextoFactura } from './helpers/laboratorioIaFactura.mjs'

// Laboratorio 1 — vigencia de las confirmaciones de presentación: identidad de la evidencia del renglón e invalidación
// definitiva al cambiar el artículo SES. Directorios temporales y contexto simulado; sin base, red ni IA.

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const A = 7703
const B = 7705
const LINEA = 2

const directorio = () => mkdtempSync(join(tmpdir(), 'lab-ia-vigencia-'))
const archivoDe = (dir) => join(dir, EMPRESA, DOCUMENTO_ID, ARCHIVO_PRESENTACIONES_LABORATORIO_IA)
const base = { db: {}, id: DOCUMENTO_ID, empresaId: EMPRESA }
const servicio = ({ dir, contexto = contextoFactura, ahora = () => new Date('2026-10-30T12:00:00.000Z') }) => crearLaboratorioIaPresentacionesService({
  contextoService: { obtenerContexto: async () => contexto() },
  obtenerDirectorio: () => dir,
  ahora,
})
const decision = (extra = {}) => ({ articuloSesId: A, confirmado: true, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: 6, ...extra })
// Mismo documento, PDF, línea y artículo; cambia sólo la evidencia documental del renglón.
const conEvidenciaDistinta = (cambios) => () => {
  const contexto = contextoFactura()
  Object.assign(contexto.matching.find((item) => item.numeroLinea === LINEA), cambios.matching ?? {})
  if (cambios.celdas) contexto.evidencia.renglones.find((item) => item.numeroLinea === LINEA).celdas[1] = cambios.celdas
  return contexto
}

test('1. el cambio de evidencia con mismo documento, PDF, línea y artículo invalida la confirmación', async () => {
  const dir = directorio()
  await servicio({ dir }).guardar({ ...base, numeroLinea: LINEA, cuerpo: decision() })
  assert.equal((await servicio({ dir }).obtener(base)).renglones[0].vigencia.vigente, true)

  const huella = (contexto) => huellaEvidenciaRenglon(contexto, LINEA)
  const original = huella(contextoFactura())
  assert.notEqual(huella(conEvidenciaDistinta({ matching: { cantidad: '99' } })()), original, 'cantidad leída')
  assert.notEqual(huella(conEvidenciaDistinta({ matching: { descripcion: 'OTRO PRODUCTO' } })()), original, 'descripción leída')
  assert.notEqual(huella(conEvidenciaDistinta({ matching: { codigoProveedor: '999' } })()), original, 'código impreso')
  assert.notEqual(huella(conEvidenciaDistinta({ celdas: { ordenColumna: 2, valorImpreso: '777', valorNumerico: '777' } })()), original, 'celda OCR')
  assert.equal(huella(contextoFactura()), original, 'sin cambios la huella es estable')

  for (const cambios of [{ matching: { cantidad: '99' } }, { celdas: { ordenColumna: 2, valorImpreso: '777', valorNumerico: '777' } }]) {
    const reabierto = await servicio({ dir, contexto: conEvidenciaDistinta(cambios) }).obtener(base)
    assert.deepEqual(reabierto.renglones[0].vigencia, { vigente: false, motivo: 'EVIDENCIA_CAMBIADA' })
    assert.equal(reabierto.renglones[0].articuloSesId, A, 'el artículo es el mismo: sólo cambió la evidencia')
  }
  // Una nueva confirmación explícita sobre la evidencia nueva conserva la anterior como invalidada.
  const nueva = servicio({ dir, contexto: conEvidenciaDistinta({ matching: { cantidad: '99' } }) })
  const guardada = await nueva.guardar({ ...base, numeroLinea: LINEA, cuerpo: decision({ unidadesPorPack: 12 }) })
  assert.equal(guardada.registro.vigencia.vigente, true)
  assert.equal(guardada.registro.unidadesPorPack, 12)
  assert.equal(guardada.invalidadas.length, 1)
  assert.equal(guardada.invalidadas[0].motivoInvalidacion, 'EVIDENCIA_CAMBIADA')
  assert.equal(guardada.invalidadas[0].unidadesPorPack, 6)
})

test('2-5. secuencia A confirmado → B → A: no se reactiva, persiste, queda como historial y admite nueva confirmación', async () => {
  const dir = directorio()
  let reloj = 0
  const ahora = () => new Date(Date.UTC(2026, 9, 30, 12, 0, reloj++))
  await servicio({ dir, ahora }).guardar({ ...base, numeroLinea: LINEA, cuerpo: decision() })
  const confirmada = (await servicio({ dir, ahora }).obtener(base)).renglones[0]

  // A → B
  const aB = await servicio({ dir, ahora }).registrarCambioArticulo({ ...base, numeroLinea: LINEA, cuerpo: { articuloSesId: B } })
  assert.equal(aB.invalidada, true)
  // B → A (se vuelve al artículo original)
  const bA = await servicio({ dir, ahora }).registrarCambioArticulo({ ...base, numeroLinea: LINEA, cuerpo: { articuloSesId: A } })
  assert.equal(bA.invalidada, false, 'no había nada vigente que invalidar')

  // Persistencia tras recargar (instancia nueva): la confirmación de A no está vigente.
  const recargado = await servicio({ dir, ahora }).obtener(base)
  assert.deepEqual(recargado.renglones, [], 'volver a A no reactiva la confirmación')
  // Historial: la decisión invalidada se conserva completa, con su evidencia y el motivo.
  assert.equal(recargado.invalidadas.length, 1)
  const [historica] = recargado.invalidadas
  assert.deepEqual(
    { n: historica.numeroLinea, a: historica.articuloSesId, m: historica.modoFacturacion, u: historica.unidadesPorPack, e: historica.estado, c: historica.confirmadoEn, h: historica.evidenciaRenglonSha256 },
    { n: LINEA, a: A, m: 'PACK', u: 6, e: 'CONFIRMADO', c: confirmada.confirmadoEn, h: confirmada.evidenciaRenglonSha256 },
  )
  assert.equal(historica.motivoInvalidacion, 'ARTICULO_CAMBIADO')
  assert.equal(historica.articuloSesIdNuevo, B)
  assert.ok(historica.invalidadaEn)
  const enDisco = JSON.parse(readFileSync(archivoDe(dir), 'utf8'))
  assert.equal(enDisco.version, 'matching_presentaciones_integral_5_v1')
  assert.deepEqual(enDisco.renglones, [])
  assert.equal(enDisco.invalidadas.length, 1)

  // Nueva confirmación explícita sobre A: vale, y el historial no se pierde.
  const nueva = await servicio({ dir, ahora }).guardar({ ...base, numeroLinea: LINEA, cuerpo: decision({ modoFacturacion: 'UNIDAD', unidadesPorPack: null }) })
  assert.equal(nueva.registro.estado, 'CONFIRMADO')
  assert.equal(nueva.registro.modoFacturacion, 'UNIDAD')
  const final = await servicio({ dir, ahora }).obtener(base)
  assert.equal(final.renglones.length, 1)
  assert.equal(final.renglones[0].vigencia.vigente, true)
  assert.equal(final.invalidadas.length, 1)
  assert.notEqual(final.renglones[0].confirmadoEn, historica.confirmadoEn)
})

test('confirmar otro artículo con una confirmación previa la archiva; un mismo artículo con la misma evidencia sólo la actualiza', async () => {
  const dir = directorio()
  const s = servicio({ dir })
  await s.guardar({ ...base, numeroLinea: LINEA, cuerpo: decision() })
  const mismo = await s.guardar({ ...base, numeroLinea: LINEA, cuerpo: decision({ unidadesPorPack: 8 }) })
  assert.equal(mismo.invalidadas.length, 0, 'editar la decisión del mismo artículo y evidencia no es una invalidación')
  const otro = await s.guardar({ ...base, numeroLinea: LINEA, cuerpo: decision({ articuloSesId: B }) })
  assert.equal(otro.invalidadas.length, 1)
  assert.equal(otro.invalidadas[0].articuloSesId, A)
  assert.equal(otro.invalidadas[0].articuloSesIdNuevo, B)
  assert.equal(otro.registro.articuloSesId, B)
})

test('el cambio de artículo: el mismo artículo no invalida, quedar sin artículo sí, y las entradas inválidas se rechazan', async () => {
  const dir = directorio()
  const s = servicio({ dir })
  await s.guardar({ ...base, numeroLinea: LINEA, cuerpo: decision() })
  assert.equal((await s.registrarCambioArticulo({ ...base, numeroLinea: LINEA, cuerpo: { articuloSesId: A } })).invalidada, false)
  assert.equal((await s.obtener(base)).renglones.length, 1)
  assert.equal((await s.registrarCambioArticulo({ ...base, numeroLinea: LINEA, cuerpo: { articuloSesId: null } })).invalidada, true, 'sin artículo')
  assert.equal((await s.obtener(base)).invalidadas[0].articuloSesIdNuevo, null)
  // Un renglón sin confirmación no escribe nada.
  const vacio = directorio()
  assert.equal((await servicio({ dir: vacio }).registrarCambioArticulo({ ...base, numeroLinea: 3, cuerpo: { articuloSesId: B } })).invalidada, false)
  assert.throws(() => readFileSync(archivoDe(vacio)), /ENOENT/)
  for (const [numeroLinea, cuerpo, estado] of [[99, { articuloSesId: B }, 404], [LINEA, { articuloSesId: 0 }, 400], [LINEA, { articuloSesId: '7' }, 400], [LINEA, null, 400]]) {
    await assert.rejects(s.registrarCambioArticulo({ ...base, numeroLinea, cuerpo }), (error) => error.status === estado)
  }
})

test('6. compatibilidad: una confirmación anterior (sin huella ni historial) se lee, no vale hasta reconfirmar y se conserva al reconfirmar', async () => {
  const dir = directorio()
  const contexto = contextoFactura()
  mkdirSync(join(dir, EMPRESA, DOCUMENTO_ID), { recursive: true })
  const anterior = {
    version: 'matching_presentaciones_integral_5_v1',
    documento: { documentoId: DOCUMENTO_ID, pdfSha256: contexto.documento.pdfSha256, ejecucionOrigen: null, ejecucionSha256: null, descripcion: 'x' },
    actualizadoEn: '2026-10-29T10:00:00.000Z',
    renglones: [{
      documentoId: DOCUMENTO_ID, numeroLinea: LINEA, codigoImpreso: '10111276', articuloSesId: A, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: 6, estado: 'CONFIRMADO', confirmadoEn: '2026-10-29T10:00:00.000Z',
    }],
  }
  writeFileSync(archivoDe(dir), `${JSON.stringify(anterior, null, 2)}\n`)
  const s = servicio({ dir })
  const leido = await s.obtener(base)
  assert.deepEqual(leido.renglones[0].vigencia, { vigente: false, motivo: 'SIN_HUELLA_DE_EVIDENCIA' })
  assert.deepEqual(leido.invalidadas, [])
  assert.equal(leido.renglones[0].unidadesPorPack, 6, 'lo guardado no se altera al leer')
  assert.deepEqual(JSON.parse(readFileSync(archivoDe(dir), 'utf8')), anterior, 'leer no escribe')
  // Reconfirmar la deja vigente y archiva la anterior sin huella como historial.
  const reconfirmada = await s.guardar({ ...base, numeroLinea: LINEA, cuerpo: decision() })
  assert.equal(reconfirmada.registro.vigencia.vigente, true)
  assert.equal(reconfirmada.invalidadas.length, 1)
  assert.equal(reconfirmada.invalidadas[0].motivoInvalidacion, 'EVIDENCIA_CAMBIADA')
  assert.equal(reconfirmada.invalidadas[0].evidenciaRenglonSha256, undefined)
})

test('6. compatibilidad con las ejecuciones guardadas: no se leen ni se tocan al invalidar', async () => {
  const dir = directorio()
  const almacen = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir })
  const creada = await almacen.crear({ empresaId: EMPRESA, usuarioId: 'u', documento: { id: DOCUMENTO_ID }, contenido: { configuracion: {}, entrada: { x: 1 } } })
  const archivoEjecucion = join(dir, EMPRESA, DOCUMENTO_ID, `${creada.ejecucionId}.json`)
  const antes = readFileSync(archivoEjecucion, 'utf8')
  const s = servicio({ dir })
  await s.guardar({ ...base, numeroLinea: LINEA, cuerpo: decision() })
  await s.registrarCambioArticulo({ ...base, numeroLinea: LINEA, cuerpo: { articuloSesId: B } })
  assert.equal(readFileSync(archivoEjecucion, 'utf8'), antes)
  assert.deepEqual((await almacen.listar({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID })).map(({ ejecucionId }) => ejecucionId), [creada.ejecucionId])
})
