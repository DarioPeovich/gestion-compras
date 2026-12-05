import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { crearArticulosProveedoresWebDevService } from '../src/services/articulosProveedoresWebDevService.js'
import { crearLaboratorioIaPresentacionesService, crearAlmacenPresentacionesPg } from '../src/services/laboratorioIaPresentacionesService.js'
import { ESTADOS_ETAPA, ESTADOS_RENGLON_MATCHING, MOTIVOS_PENDIENTE, crearMatchingOperativoDocumentoService } from '../src/services/matchingOperativoDocumentoService.js'
import { matchingOperativoRepositorioPg } from '../src/services/matchingOperativoRepositorioPg.js'
import { ReservaDocumentoError, crearReservaTrabajoDocumentoService } from '../src/services/reservaTrabajoDocumentoService.js'
import { crearWebDevSimulado } from './helpers/webdevArticulosProveedoresSimulado.mjs'

// Etapa 2 de la consolidación de persistencia operativa (docs/01-Backend/11-…): matching operativo por documento en PostgreSQL REAL, reservas reales
// (advisory lock) y WebDev simulado. Opt-in:
//   $env:SES_PARAMETROS_PG_REAL='1'; node --env-file=.env --test tests/persistenciaOperativaMatchingPostgresReal.test.mjs
// Crean y destruyen SÓLO dos bases descartables (ses_matching_op_a y ses_matching_op_b); nunca tocan compras_dev, compras_e2e ni otra base. No hay
// escrituras en HFSQL ni llamadas a WebDev reales: el contrato de WebDev es un doble. Todos los datos son FICTICIOS.

const HABILITADO = process.env.SES_PARAMETROS_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const RAIZ = join(import.meta.dirname, '..')
const BASES = Object.freeze({ a: 'ses_matching_op_a', b: 'ses_matching_op_b' })
const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })
const pg = (nombre, fn) => test(nombre, { skip: !HABILITADO && 'requiere SES_PARAMETROS_PG_REAL=1 y DATABASE_URL' }, fn)

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const USUARIO = '99999999-9999-4999-8999-999999999999'
const D1 = '22222222-2222-4222-8222-222222222222'
const D2 = '44444444-4444-4444-8444-444444444444'
const SHA = 'a'.repeat(64)
const SHA_OTRO = 'b'.repeat(64)
const URL_WEBDEV = 'http://windev.test'
const PROVEEDOR_HFSQL = 83
const RENGLONES = [
  { numeroLinea: 1, codigoProveedor: 'TEST501', descripcion: 'Queso cremoso', tipoLinea: 'ARTICULO' },
  { numeroLinea: 2, codigoProveedor: 'TEST502', descripcion: 'Leche entera', tipoLinea: 'ARTICULO' },
  { numeroLinea: 3, codigoProveedor: null, descripcion: 'Flete', tipoLinea: 'CONCEPTO' },
]

let admin
let dirResultados
const dbs = {}
const proveedores = {}

const migrar = (nombre) => {
  const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'deploy', '--schema', join(RAIZ, 'prisma', 'schema.prisma')], {
    cwd: RAIZ, env: { ...process.env, DATABASE_URL: urlDe(nombre) }, encoding: 'utf8',
  })
  assert.equal(r.status, 0, `migrate deploy sobre ${nombre} falló: ${(r.stdout ?? '').slice(-600)} ${(r.stderr ?? '').slice(-600)}`)
}

const sembrar = async (db, documentoId = D1, sha = SHA) => {
  const proveedor = await db.compras_proveedores.create({ data: { hfsql_proveedores_id: PROVEEDOR_HFSQL, razon_social: 'Proveedor de prueba' } })
  await db.compras_documentos.create({
    data: { id: documentoId, clase: 'COMPROBANTE_COMPRAS', origen: 'PDF_SUBIDO', pdf_storage_key: `pruebas/${documentoId}.pdf`, pdf_nombre_original: 'f.pdf', pdf_size_bytes: 1n, pdf_sha256: sha, pdf_page_count: 1, creado_por_usuario_id: USUARIO },
  })
  return proveedor.id
}

// Arma el servicio con persistencia REAL del matching, reserva REAL y WebDev simulado. `repositorio` permite inducir fallos de persistencia.
const montar = (db, proveedorId, { repositorio = matchingOperativoRepositorioPg, relaciones = [], documentoId = D1, sha = SHA, evidencia = { renglones: [] } } = {}) => {
  const webdev = crearWebDevSimulado({ relaciones: relaciones.map((r) => ({ proveedorId: PROVEEDOR_HFSQL, ...r })) })
  const eventos = []
  const baseFetch = webdev.fetchImpl
  webdev.fetchImpl = async (url, opciones) => { if (opciones?.method === 'POST') eventos.push('hfsql'); return baseFetch(url, opciones) }
  const estado = { sha, evidencia }
  const contextoService = {
    obtenerContexto: async () => ({
      documento: { id: documentoId, pdfSha256: estado.sha, proveedor: { id: proveedorId }, comprobante: { categoria: 'FACTURA', letra: 'A', puntoVenta: 1, numero: 1 } },
      evidencia: estado.evidencia,
      matching: RENGLONES,
    }),
  }
  const presentaciones = crearLaboratorioIaPresentacionesService({ contextoService, almacen: crearAlmacenPresentacionesPg({ repositorio }) })
  const reservas = crearReservaTrabajoDocumentoService()
  const servicio = crearMatchingOperativoDocumentoService({
    webdev: crearArticulosProveedoresWebDevService({ fetchImpl: (...args) => webdev.fetchImpl(...args) }),
    presentaciones, contextoService, reservas,
  })
  // Cada escenario parte de la factura libre, salvo que la prueba pida competir (`limpiar: false`).
  const adquirir = async ({ limpiar = true, ...extra } = {}) => {
    if (limpiar) await db.$executeRawUnsafe('DELETE FROM compras_reservas_documento WHERE documento_id = $1::uuid', documentoId)
    return reservas.adquirir({ db, empresaId: EMPRESA, documentoId, usuarioId: USUARIO, login: 'ana', instanciaId: 'pestana_ana_1', ...extra })
  }
  const confirmar = (numeroLinea, articuloId, reserva) => servicio.confirmarRenglon({
    db, empresaId: EMPRESA, windevApiUrl: URL_WEBDEV, documentoId, numeroLinea, usuarioId: USUARIO, reserva, cuerpo: { articuloId },
  })
  return { webdev, eventos, estado, presentaciones, reservas, servicio, adquirir, confirmar, contextoService }
}

const matchingEn = (db, documentoId = D1) => db.compras_documentos_matching_operativo.findUnique({ where: { documento_id: documentoId } })
const aprendizajeEn = (db, codigo) => db.compras_articulos_mapeo_codigo_proveedor.findMany({ where: { codigo_normalizado: codigo } })

before(async () => {
  if (!HABILITADO) return
  admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
  for (const nombre of Object.values(BASES)) {
    assert.match(nombre, /^ses_matching_op_[ab]$/)
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${nombre}"`)
    migrar(nombre)
  }
  dbs.a = clienteDe(BASES.a)
  dbs.b = clienteDe(BASES.b)
  // Directorio de resultados experimentales vacío y aislado: cualquier archivo que el circuito operativo escribiera allí quedaría a la vista.
  dirResultados = mkdtempSync(join(tmpdir(), 'ses-matching-op-'))
  process.env.SES_LAB_RESULTADOS_DIR = dirResultados
  proveedores.a = await sembrar(dbs.a)
  proveedores.b = await sembrar(dbs.b)
})

after(async () => {
  if (!HABILITADO) return
  await Promise.all(Object.values(dbs).map((db) => db.$disconnect()))
  for (const nombre of Object.values(BASES)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
  await admin.$disconnect()
  rmSync(dirResultados, { recursive: true, force: true })
})

pg('confirmar: HFSQL → aprendizaje → matching por documento en PostgreSQL con el tx de la reserva; JSONB, identidad y fechas coherentes; sin archivos', async () => {
  const e = montar(dbs.a, proveedores.a)
  const reserva = await e.adquirir()
  const r = await e.confirmar(1, 501, reserva)
  assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.equal(r.etapas.hfsql.estado, ESTADOS_ETAPA.APLICADA)
  assert.equal(r.etapas.aprendizaje.estado, ESTADOS_ETAPA.APLICADA)
  assert.equal(r.etapas.factura.estado, ESTADOS_ETAPA.APLICADA)
  assert.deepEqual(e.eventos, ['hfsql'])
  assert.equal((await aprendizajeEn(dbs.a, 'TEST501'))[0].hfsql_articulos_id, 501)

  const fila = await matchingEn(dbs.a)
  assert.equal(fila.version_contrato, 'matching_presentaciones_integral_5_v1')
  assert.equal(fila.pdf_sha256, SHA)
  assert.equal(fila.contenido_json.documento.documentoId, D1)
  assert.equal(fila.contenido_json.renglones.length, 1)
  assert.equal(fila.contenido_json.renglones[0].articuloSesId, 501)
  assert.equal(fila.contenido_json.renglones[0].matchingCorrecto, true)
  assert.match(fila.contenido_json.renglones[0].evidenciaRenglonSha256, /^[0-9a-f]{64}$/)
  assert.equal(fila.updated_at.toISOString(), fila.contenido_json.actualizadoEn, 'una única fecha por evento lógico')

  const leido = await e.presentaciones.obtener({ db: dbs.a, id: D1, empresaId: EMPRESA })
  assert.equal(leido.renglones[0].vigencia.vigente, true)
  assert.equal(leido.documento.pdfSha256, SHA)
  assert.deepEqual(readdirSync(dirResultados), [], 'el matching operativo no escribe en el directorio de resultados experimentales')
})

pg('confirmar: reintento idempotente (HFSQL, aprendizaje y matching ya aplicados se omiten) y los demás renglones se acumulan en el mismo documento', async () => {
  const e = montar(dbs.a, proveedores.a, { relaciones: [{ articuloId: 501, codigo: 'TEST501', pack: 3 }] })
  const reserva = await e.adquirir()
  const r = await e.confirmar(1, 501, reserva)
  assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.equal(r.etapas.hfsql.estado, ESTADOS_ETAPA.OMITIDA)
  assert.equal(r.etapas.aprendizaje.estado, ESTADOS_ETAPA.OMITIDA)
  assert.equal(r.etapas.factura.estado, ESTADOS_ETAPA.OMITIDA)
  assert.deepEqual(e.eventos, [])
  const antes = (await matchingEn(dbs.a)).updated_at
  await e.confirmar(2, 502, reserva)
  const fila = await matchingEn(dbs.a)
  assert.deepEqual(fila.contenido_json.renglones.map((x) => x.numeroLinea), [1, 2])
  assert.equal(fila.created_at.getTime() <= antes.getTime(), true, 'created_at se conserva')
  assert.equal(fila.updated_at.getTime() >= antes.getTime(), true)
  assert.equal(await dbs.a.compras_documentos_matching_operativo.count(), 1, 'una sola fila por documento')
})

pg('fallo de persistencia del matching (la transacción de la reserva se aborta): HFSQL y aprendizaje se conservan, PENDIENTE/ERROR_FACTURA, el gate sigue bloqueando y el reintento completa sólo lo que falta', async () => {
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_articulos_mapeo_codigo_proveedor')
  const roto = {
    obtener: matchingOperativoRepositorioPg.obtener,
    guardar: async ({ tx }) => { await tx.$queryRawUnsafe('SELECT 1/0') },
  }
  const e = montar(dbs.a, proveedores.a, { repositorio: roto })
  const reserva = await e.adquirir()
  const r = await e.confirmar(1, 501, reserva)
  assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(r.motivo, MOTIVOS_PENDIENTE.ERROR_FACTURA)
  assert.equal(r.etapas.hfsql.estado, ESTADOS_ETAPA.APLICADA)
  assert.equal(r.etapas.aprendizaje.estado, ESTADOS_ETAPA.APLICADA)
  assert.equal(r.etapas.factura.estado, ESTADOS_ETAPA.ERROR)
  assert.doesNotMatch(JSON.stringify(r), /division|SELECT|prisma/i, 'el detalle técnico de la base no se expone')
  assert.equal(e.webdev.relacion(501).codigo, 'TEST501', 'HFSQL conserva el efecto')
  assert.equal((await aprendizajeEn(dbs.a, 'TEST501')).length, 1, 'el aprendizaje ya confirmado no se revierte')
  assert.equal(await matchingEn(dbs.a), null, 'el matching no queda confirmado')
  // Gate previo a Terra: bloqueado mientras el matching no esté confirmado.
  const gate = await e.servicio.verificarMatchingCompleto({ db: dbs.a, empresaId: EMPRESA, windevApiUrl: URL_WEBDEV, documentoId: D1 })
  assert.equal(gate.completo, false)
  assert.deepEqual(gate.pendientes.map((p) => [p.numeroLinea, p.motivo]), [[1, MOTIVOS_PENDIENTE.SIN_CONFIRMACION], [2, MOTIVOS_PENDIENTE.SIN_CONFIRMACION]])
  // La reserva sigue vigente (el lock se liberó y la reserva no se perdió) y el reintento completa sólo lo que faltaba.
  await e.reservas.validar({ db: dbs.a, empresaId: EMPRESA, documentoId: D1, token: reserva.token, instanciaId: reserva.instanciaId })
  const sano = montar(dbs.a, proveedores.a, { relaciones: [{ articuloId: 501, codigo: 'TEST501', pack: 1 }] })
  const reintento = await sano.confirmar(1, 501, reserva)
  assert.equal(reintento.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.deepEqual([reintento.etapas.hfsql.estado, reintento.etapas.aprendizaje.estado, reintento.etapas.factura.estado], [ESTADOS_ETAPA.OMITIDA, ESTADOS_ETAPA.OMITIDA, ESTADOS_ETAPA.APLICADA])
  assert.equal((await matchingEn(dbs.a)).contenido_json.renglones[0].articuloSesId, 501)
})

pg('fallo de aprendizaje después de HFSQL: PENDIENTE/ERROR_APRENDIZAJE, HFSQL conservado y no se intenta el matching por documento', async () => {
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_articulos_mapeo_codigo_proveedor')
  const e = montar(dbs.a, proveedores.a)
  const reserva = await e.adquirir()
  // Aprendizaje inducido a fallar sobre la base real: la restricción de unicidad rechaza la escritura con un cliente que la viola.
  const dbFallida = new Proxy(dbs.a, { get: (objetivo, nombre) => (nombre === 'compras_articulos_mapeo_codigo_proveedor'
    ? { ...objetivo[nombre], findFirst: (args) => objetivo[nombre].findFirst(args), create: async () => { throw new Error('conexión perdida') } }
    : Reflect.get(objetivo, nombre)) })
  const r = await e.servicio.confirmarRenglon({ db: dbFallida, empresaId: EMPRESA, windevApiUrl: URL_WEBDEV, documentoId: D1, numeroLinea: 1, usuarioId: USUARIO, reserva, cuerpo: { articuloId: 501 } })
  assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
  assert.equal(r.motivo, MOTIVOS_PENDIENTE.ERROR_APRENDIZAJE)
  assert.equal(e.webdev.relacion(501).codigo, 'TEST501')
  assert.equal(r.etapas.factura, undefined, 'no se intentó la confirmación por documento')
  assert.equal(await matchingEn(dbs.a), null)
})

pg('fallo REAL del commit de la sección de la reserva: el matching no queda confirmado (PENDIENTE/ERROR_FACTURA), HFSQL y aprendizaje se conservan y el gate sigue bloqueando', async () => {
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_articulos_mapeo_codigo_proveedor')
  // Infraestructura SÓLO de esta prueba (base descartable): una restricción única DIFERIDA que el disparador viola al escribir el matching hace fallar el
  // COMMIT de la transacción de la reserva, no la sentencia de escritura.
  await dbs.a.$executeRawUnsafe('CREATE TABLE ses_prueba_commit (n int, CONSTRAINT ses_prueba_commit_u UNIQUE (n) DEFERRABLE INITIALLY DEFERRED)')
  await dbs.a.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION ses_prueba_falla_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO ses_prueba_commit VALUES (1), (1); RETURN NEW; END $$`)
  await dbs.a.$executeRawUnsafe('CREATE TRIGGER ses_prueba_falla_commit AFTER INSERT OR UPDATE ON compras_documentos_matching_operativo FOR EACH ROW EXECUTE FUNCTION ses_prueba_falla_commit()')
  try {
    const e = montar(dbs.a, proveedores.a)
    const reserva = await e.adquirir()
    const r = await e.confirmar(1, 501, reserva)
    assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
    assert.equal(r.motivo, MOTIVOS_PENDIENTE.ERROR_FACTURA)
    assert.equal(r.etapas.factura.estado, ESTADOS_ETAPA.ERROR)
    assert.equal(r.etapas.hfsql.estado, ESTADOS_ETAPA.APLICADA)
    assert.equal(r.etapas.aprendizaje.estado, ESTADOS_ETAPA.APLICADA)
    assert.equal(await matchingEn(dbs.a), null)
    assert.equal((await aprendizajeEn(dbs.a, 'TEST501')).length, 1)
    const gate = await e.servicio.verificarMatchingCompleto({ db: dbs.a, empresaId: EMPRESA, windevApiUrl: URL_WEBDEV, documentoId: D1 })
    assert.equal(gate.completo, false)
  } finally {
    await dbs.a.$executeRawUnsafe('DROP TRIGGER IF EXISTS ses_prueba_falla_commit ON compras_documentos_matching_operativo')
    await dbs.a.$executeRawUnsafe('DROP FUNCTION IF EXISTS ses_prueba_falla_commit()')
    await dbs.a.$executeRawUnsafe('DROP TABLE IF EXISTS ses_prueba_commit')
  }
  // Retirado el fallo, el reintento completa lo que faltaba.
  const sano = montar(dbs.a, proveedores.a, { relaciones: [{ articuloId: 501, codigo: 'TEST501', pack: 1 }] })
  const reserva = await sano.adquirir()
  const reintento = await sano.confirmar(1, 501, reserva)
  assert.equal(reintento.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.ok(await matchingEn(dbs.a))
})

pg('commit revertido que el cliente de la base NO informa como error: el matching no se declara GUARDADO (verificación posterior al commit)', async () => {
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_articulos_mapeo_codigo_proveedor')
  // Disparador de restricción diferido que lanza una excepción al COMMIT: con este cliente (Prisma 5.22) la transacción se revierte sin lanzar error.
  await dbs.a.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION ses_prueba_falla_silenciosa() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falla inducida al confirmar'; END $$`)
  await dbs.a.$executeRawUnsafe('CREATE CONSTRAINT TRIGGER ses_prueba_falla_silenciosa AFTER INSERT OR UPDATE ON compras_documentos_matching_operativo DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ses_prueba_falla_silenciosa()')
  try {
    const e = montar(dbs.a, proveedores.a)
    const reserva = await e.adquirir()
    const r = await e.confirmar(1, 501, reserva)
    assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
    assert.equal(r.motivo, MOTIVOS_PENDIENTE.ERROR_FACTURA)
    assert.equal(r.etapas.factura.estado, ESTADOS_ETAPA.ERROR)
    assert.equal(await matchingEn(dbs.a), null)
    assert.equal((await aprendizajeEn(dbs.a, 'TEST501')).length, 1, 'el aprendizaje ya confirmado se conserva')
    assert.equal(e.webdev.relacion(501).codigo, 'TEST501', 'HFSQL conserva el efecto')
  } finally {
    await dbs.a.$executeRawUnsafe('DROP TRIGGER IF EXISTS ses_prueba_falla_silenciosa ON compras_documentos_matching_operativo')
    await dbs.a.$executeRawUnsafe('DROP FUNCTION IF EXISTS ses_prueba_falla_silenciosa()')
  }
})

pg('regresión: rollback silencioso con un matching anterior del MISMO artículo y evidencia invalidada → no se declara GUARDADO (la relectura exige vigencia)', async () => {
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_articulos_mapeo_codigo_proveedor')
  const e = montar(dbs.a, proveedores.a)
  const reserva = await e.adquirir()
  assert.equal((await e.confirmar(1, 501, reserva)).estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  // La evidencia del renglón cambia: la confirmación anterior (mismo artículo, matchingCorrecto: true) ya no es vigente.
  e.estado.evidencia = { renglones: [{ numeroLinea: 1, texto: 'otra lectura' }] }
  const previo = (await e.presentaciones.obtener({ db: dbs.a, id: D1, empresaId: EMPRESA })).renglones[0]
  assert.deepEqual([previo.articuloSesId, previo.matchingCorrecto, previo.vigencia.vigente], [501, true, false])
  await dbs.a.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION ses_prueba_falla_silenciosa() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falla inducida al confirmar'; END $$`)
  await dbs.a.$executeRawUnsafe('CREATE CONSTRAINT TRIGGER ses_prueba_falla_silenciosa AFTER INSERT OR UPDATE ON compras_documentos_matching_operativo DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ses_prueba_falla_silenciosa()')
  try {
    const r = await e.confirmar(1, 501, reserva)
    assert.equal(r.estado, ESTADOS_RENGLON_MATCHING.PENDIENTE)
    assert.equal(r.motivo, MOTIVOS_PENDIENTE.ERROR_FACTURA)
    assert.equal(r.etapas.factura.estado, ESTADOS_ETAPA.ERROR)
  } finally {
    await dbs.a.$executeRawUnsafe('DROP TRIGGER IF EXISTS ses_prueba_falla_silenciosa ON compras_documentos_matching_operativo')
    await dbs.a.$executeRawUnsafe('DROP FUNCTION IF EXISTS ses_prueba_falla_silenciosa()')
  }
  // El registro anterior sigue sin vigencia; sin el fallo, el reintento lo reemplaza y sí queda GUARDADO.
  assert.equal((await e.presentaciones.obtener({ db: dbs.a, id: D1, empresaId: EMPRESA })).renglones[0].vigencia.vigente, false)
  assert.equal((await e.confirmar(1, 501, reserva)).estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.equal((await e.presentaciones.obtener({ db: dbs.a, id: D1, empresaId: EMPRESA })).renglones[0].vigencia.vigente, true)
  e.estado.evidencia = { renglones: [] }
})

pg('reserva ausente, ajena, reemplazada o vencida: ninguna escritura (ni HFSQL, ni aprendizaje, ni matching)', async () => {
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_articulos_mapeo_codigo_proveedor')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_reservas_documento')
  const e = montar(dbs.a, proveedores.a)
  const sinEfectos = async () => {
    assert.deepEqual(e.eventos, [])
    assert.equal((await aprendizajeEn(dbs.a, 'TEST501')).length, 0)
    assert.equal(await matchingEn(dbs.a), null)
  }
  await assert.rejects(e.confirmar(1, 501, null), (error) => error instanceof ReservaDocumentoError && error.code === 'RESERVA_REQUERIDA')
  await assert.rejects(e.confirmar(1, 501, { token: 'token_inexistente_000001', instanciaId: 'pestana_ana_1' }), (error) => error.code === 'RESERVA_VENCIDA')
  await sinEfectos()
  // Reemplazada: el operador A pierde la factura cuando vence su reserva y la adquiere B.
  const reservaA = await e.adquirir()
  await dbs.a.$executeRawUnsafe(`UPDATE compras_reservas_documento SET vence_en = now() - interval '1 minute' WHERE documento_id = $1::uuid`, D1)
  await assert.rejects(e.confirmar(1, 501, reservaA), (error) => error.code === 'RESERVA_VENCIDA')
  await sinEfectos()
  const reservaB = await e.adquirir({ limpiar: false, usuarioId: '88888888-8888-4888-8888-888888888888', login: 'beto', instanciaId: 'pestana_beto_1' })
  await assert.rejects(e.confirmar(1, 501, reservaA), (error) => error.code === 'RESERVA_INVALIDA')
  await sinEfectos()
  // El titular vigente sí escribe.
  assert.equal((await e.confirmar(1, 501, reservaB)).estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.ok(await matchingEn(dbs.a))
})

pg('concurrencia: dos renglones del mismo documento confirmados a la vez se serializan por el advisory lock y ninguno se pierde', async () => {
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_articulos_mapeo_codigo_proveedor')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_reservas_documento')
  const e = montar(dbs.a, proveedores.a)
  const reserva = await e.adquirir()
  const [r1, r2] = await Promise.all([e.confirmar(1, 501, reserva), e.confirmar(2, 502, reserva)])
  assert.equal(r1.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  assert.equal(r2.estado, ESTADOS_RENGLON_MATCHING.GUARDADO)
  const fila = await matchingEn(dbs.a)
  assert.deepEqual(fila.contenido_json.renglones.map((x) => [x.numeroLinea, x.articuloSesId]), [[1, 501], [2, 502]])
})

pg('gate previo a Terra: se evalúa contra el matching en PostgreSQL; completo sólo con todos los renglones obligatorios confirmados y respaldados por HFSQL', async () => {
  const e = montar(dbs.a, proveedores.a, { relaciones: [{ articuloId: 501, codigo: 'TEST501', pack: 1 }, { articuloId: 502, codigo: 'TEST502', pack: 1 }] })
  const gate = () => e.servicio.verificarMatchingCompleto({ db: dbs.a, empresaId: EMPRESA, windevApiUrl: URL_WEBDEV, documentoId: D1 })
  const completo = await gate()
  assert.equal(completo.completo, true)
  assert.equal(completo.requeridos, 2)
  // El código de barras sólo se admite para un artículo asociado en el matching guardado (lectura de PostgreSQL).
  const asociado = { db: dbs.a, empresaId: EMPRESA, documentoId: D1 }
  await e.servicio.exigirArticuloAsociado({ ...asociado, articuloId: 501 })
  await assert.rejects(e.servicio.exigirArticuloAsociado({ ...asociado, articuloId: 999 }), (error) => error.code === 'ARTICULO_NO_ASOCIADO_A_FACTURA')
  // Sin el matching confirmado en la tabla no hay gate, aunque HFSQL tenga las relaciones.
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
  const sin = await gate()
  assert.equal(sin.completo, false)
  assert.equal(sin.pendientes.length, 2)
  await assert.rejects(e.servicio.exigirArticuloAsociado({ ...asociado, articuloId: 501 }), (error) => error.code === 'ARTICULO_NO_ASOCIADO_A_FACTURA')
})

pg('identidad, vigencia e invalidaciones: otro PDF → 409; evidencia cambiada → no vigente; cambio de artículo (con tx) archiva la confirmación; sin archivos', async () => {
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_reservas_documento')
  const e = montar(dbs.a, proveedores.a, { relaciones: [{ articuloId: 501, codigo: 'TEST501', pack: 1 }] })
  const reserva = await e.adquirir()
  await e.confirmar(1, 501, reserva)
  const leer = () => e.presentaciones.obtener({ db: dbs.a, id: D1, empresaId: EMPRESA })
  assert.equal((await leer()).renglones[0].vigencia.vigente, true)

  // La evidencia del renglón cambió: la confirmación guardada deja de ser vigente (se conserva el registro).
  e.estado.evidencia = { renglones: [{ numeroLinea: 1, texto: 'otra lectura' }] }
  const cambiada = (await leer()).renglones[0]
  assert.equal(cambiada.vigencia.vigente, false)
  assert.equal(cambiada.vigencia.motivo, 'EVIDENCIA_CAMBIADA')
  e.estado.evidencia = { renglones: [] }

  // El cambio de artículo informado por la pantalla se archiva como invalidada: escritura protegida con `tx`.
  const resultado = await e.reservas.conReservaVigente({ db: dbs.a, empresaId: EMPRESA, documentoId: D1, token: reserva.token, instanciaId: reserva.instanciaId }, ({ tx }) => (
    e.presentaciones.registrarCambioArticulo({ db: dbs.a, tx, id: D1, empresaId: EMPRESA, numeroLinea: 1, cuerpo: { articuloSesId: 777 } })
  ))
  assert.equal(resultado.invalidada, true)
  const luego = await leer()
  assert.equal(luego.renglones.length, 0)
  assert.equal(luego.invalidadas[0].motivoInvalidacion, 'ARTICULO_CAMBIADO')
  assert.equal(luego.invalidadas[0].articuloSesIdNuevo, 777)
  const fila = await matchingEn(dbs.a)
  assert.equal(fila.updated_at.toISOString(), fila.contenido_json.actualizadoEn)

  // El documento ahora tiene otro PDF: las confirmaciones guardadas no le pertenecen.
  e.estado.sha = SHA_OTRO
  await assert.rejects(leer(), (error) => error.status === 409 && error.code === 'PRESENTACIONES_NO_VALIDAS')
  e.estado.sha = SHA
  assert.deepEqual(readdirSync(dirResultados), [])
})

pg('protección transaccional: la escritura final usa el tx de la reserva; un fallo posterior en la misma sección la revierte y sin tx se rechaza', async () => {
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_reservas_documento')
  const e = montar(dbs.a, proveedores.a)
  const reserva = await e.adquirir()
  const credenciales = { db: dbs.a, empresaId: EMPRESA, documentoId: D1, token: reserva.token, instanciaId: reserva.instanciaId }
  const cuerpo = { articuloSesId: 501, confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null }
  // `tx` es el cliente de la transacción (distinto del Prisma exterior) y la escritura participa de ella.
  await assert.rejects(e.reservas.conReservaVigente(credenciales, async ({ tx }) => {
    assert.notEqual(tx, dbs.a)
    await e.presentaciones.guardar({ db: dbs.a, tx, id: D1, empresaId: EMPRESA, numeroLinea: 1, cuerpo })
    assert.ok(await matchingOperativoRepositorioPg.obtener({ db: tx, documentoId: D1 }), 'visible dentro de la transacción')
    assert.equal(await matchingOperativoRepositorioPg.obtener({ db: dbs.a, documentoId: D1 }), null, 'invisible fuera hasta el commit')
    throw new Error('rollback inducido')
  }), /rollback inducido/)
  assert.equal(await matchingEn(dbs.a), null)
  // Sin tx (el Prisma exterior no sustituye a la transacción protegida) se rechaza antes de escribir.
  await assert.rejects(e.presentaciones.guardar({ db: dbs.a, id: D1, empresaId: EMPRESA, numeroLinea: 1, cuerpo }), (error) => error.code === 'MATCHING_SIN_TRANSACCION')
  assert.equal(await matchingEn(dbs.a), null)
  // Los consumidores que ignoran el argumento siguen funcionando.
  assert.equal(await e.reservas.conReservaVigente(credenciales, () => 'ok'), 'ok')
})

pg('aislamiento multiempresa: dos bases con el MISMO UUID de documento no se cruzan en lectura ni escritura del matching operativo', async () => {
  const a = montar(dbs.a, proveedores.a, { relaciones: [{ articuloId: 501, codigo: 'TEST501', pack: 1 }] })
  const b = montar(dbs.b, proveedores.b, { relaciones: [{ articuloId: 502, codigo: 'TEST502', pack: 1 }] })
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_reservas_documento')
  const reservaA = await a.adquirir()
  const reservaB = await b.adquirir()
  await a.confirmar(1, 501, reservaA)
  assert.equal(await matchingEn(dbs.b), null, 'la base B no recibe el matching de A')
  await b.confirmar(2, 502, reservaB)
  const filaA = await matchingEn(dbs.a)
  const filaB = await matchingEn(dbs.b)
  assert.deepEqual(filaA.contenido_json.renglones.map((x) => x.articuloSesId), [501])
  assert.deepEqual(filaB.contenido_json.renglones.map((x) => x.articuloSesId), [502])
  // La reserva de una base no habilita la escritura en la otra.
  await assert.rejects(b.confirmar(2, 502, reservaA), (error) => error instanceof ReservaDocumentoError)
  // Documento distinto en la misma base: independiente.
  await dbs.a.compras_documentos.create({
    data: { id: D2, clase: 'COMPROBANTE_COMPRAS', origen: 'PDF_SUBIDO', pdf_storage_key: `pruebas/${D2}.pdf`, pdf_nombre_original: 'g.pdf', pdf_size_bytes: 1n, pdf_sha256: SHA_OTRO, pdf_page_count: 1, creado_por_usuario_id: USUARIO },
  })
  assert.equal(await matchingOperativoRepositorioPg.obtener({ db: dbs.a, documentoId: D2 }), null)
  assert.deepEqual(readdirSync(dirResultados), [])
})
