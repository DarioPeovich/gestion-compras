import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPack.js'
import { VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { familiaDeEjecucion } from '../src/services/laboratorio2HidratacionService.js'
import { FAMILIA_FISCAL_AUTONOMA_SIN_PACK } from '../src/services/laboratorio2Service.js'
import { crearEjecucionesEconomicasOperativasRepositorioPg, ESTADOS_EJECUCION_OPERATIVA } from '../src/services/ejecucionesEconomicasOperativasRepositorioPg.js'
import { matchingOperativoRepositorioPg } from '../src/services/matchingOperativoRepositorioPg.js'

// Etapa 1 de la consolidación de persistencia operativa (docs/01-Backend/11-…): validaciones del código, ausencia de conexión con el circuito operativo
// y migración aditiva (análisis estático). Sin PostgreSQL: las pruebas sobre base real están en persistenciaOperativaPostgresReal.test.mjs.

const RAIZ = join(import.meta.dirname, '..')
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const DOCUMENTO = '22222222-2222-4222-8222-222222222222'
const SHA = 'a'.repeat(64)

const txFalso = () => {
  const llamadas = []
  const tabla = (nombre) => new Proxy({}, { get: (_o, metodo) => async (args) => { llamadas.push({ nombre, metodo, args }); return null } })
  return {
    llamadas,
    compras_documentos_matching_operativo: tabla('matching'),
    compras_ejecuciones_economicas_operativas: tabla('ejecuciones'),
    $queryRaw: async () => { llamadas.push({ nombre: 'raw' }); return [] },
  }
}

const repositorio = (extra = {}) => crearEjecucionesEconomicasOperativasRepositorioPg({
  familiaDeEjecucion,
  esFamiliaOperativa: (familia) => familia === FAMILIA_FISCAL_AUTONOMA_SIN_PACK,
  ahora: () => new Date('2026-12-04T10:00:00.123Z'),
  nuevoId: () => '33333333-3333-4333-8333-333333333333',
  ...extra,
})

const documento = (extra = {}) => ({ id: DOCUMENTO, pdf: { sha256: SHA, nombre: 'f.pdf' }, ...extra })
const versiones = (extra = {}) => ({ instrucciones: VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, esquema: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, pdfSha256: SHA, ...extra })
const contenido = (extra = {}) => ({ tipo: 'OPERATIVA', versiones: versiones(), ...extra })

test('ejecuciones: sin familiaDeEjecucion o esFamiliaOperativa la fábrica falla (cerrada, no asume ninguna familia)', () => {
  assert.throws(() => crearEjecucionesEconomicasOperativasRepositorioPg(), /requiere/)
  assert.throws(() => crearEjecucionesEconomicasOperativasRepositorioPg({ familiaDeEjecucion }), /requiere/)
})

test('ejecuciones: crear deriva las columnas del registro y usa UNA sola fecha para la columna y el JSON', async () => {
  const tx = txFalso()
  const registro = await repositorio().crear({ tx, empresaId: EMPRESA, usuarioId: 'u1', documento: documento(), contenido: contenido() })
  assert.equal(registro.estado, 'INICIADA')
  assert.equal(registro.creadaEn, '2026-12-04T10:00:00.123Z')
  assert.equal(registro.actualizadaEn, registro.creadaEn)
  const [{ args }] = tx.llamadas
  assert.deepEqual(
    { ...args.data, contenido_json: undefined, created_at: undefined, updated_at: undefined },
    {
      ejecucion_id: '33333333-3333-4333-8333-333333333333',
      documento_id: DOCUMENTO,
      version_registro: 'LABORATORIO_IA_EJECUCION_1',
      familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK,
      estado: 'INICIADA',
      pdf_sha256: SHA,
      prompt_version: VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK,
      esquema_version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1,
      contenido_json: undefined,
      created_at: undefined,
      updated_at: undefined,
    },
  )
  assert.equal(args.data.created_at.toISOString(), registro.creadaEn)
  assert.equal(args.data.updated_at, args.data.created_at, 'misma instancia Date para el evento')
  assert.equal(args.data.contenido_json, registro)
})

test('ejecuciones: se rechaza antes de persistir toda inconsistencia de identidad, PDF, versión, familia o estado', async () => {
  const casos = [
    ['documento sin UUID', { documento: documento({ id: 'no-uuid' }) }],
    ['documento.pdf.sha256 ausente', { documento: { id: DOCUMENTO, pdf: {} } }],
    ['documento.pdf ausente', { documento: { id: DOCUMENTO } }],
    ['documento.pdf.sha256 nulo', { documento: documento({ pdf: { sha256: null } }) }],
    ['documento.pdf.sha256 en mayúsculas (versiones.pdfSha256 en minúsculas)', { documento: documento({ pdf: { sha256: SHA.toUpperCase() } }) }],
    ['documento.pdf.sha256 corta', { documento: documento({ pdf: { sha256: 'abc' } }) }],
    ['documento.pdf.sha256 es otra huella válida (diverge de versiones.pdfSha256)', { documento: documento({ pdf: { sha256: 'b'.repeat(64) } }) }],
    ['versiones.pdfSha256 ausente', { contenido: { versiones: versiones({ pdfSha256: undefined }) } }],
    ['versiones.pdfSha256 nula', { contenido: { versiones: versiones({ pdfSha256: null }) } }],
    ['versiones.pdfSha256 en mayúsculas', { contenido: { versiones: versiones({ pdfSha256: SHA.toUpperCase() }) }, documento: documento({ pdf: { sha256: SHA.toUpperCase() } }) }],
    ['versiones.pdfSha256 corta', { contenido: { versiones: versiones({ pdfSha256: 'abc' }) }, documento: documento({ pdf: { sha256: 'abc' } }) }],
    ['versiones.pdfSha256 es otra huella válida (diverge de documento.pdf.sha256)', { contenido: { versiones: versiones({ pdfSha256: 'b'.repeat(64) }) } }],
    ['sin versión de prompt', { contenido: { versiones: versiones({ instrucciones: undefined }) } }],
    ['sin versión de esquema', { contenido: { versiones: versiones({ esquema: undefined }) } }],
    ['prompt y esquema que no forman una familia', { contenido: { versiones: versiones({ instrucciones: 'PROMPT_INEXISTENTE' }) } }],
  ]
  for (const [descripcion, parte] of casos) {
    const tx = txFalso()
    await assert.rejects(
      repositorio().crear({ tx, empresaId: EMPRESA, usuarioId: null, documento: documento(), contenido: contenido(), ...parte }),
      (error) => error.status === 422 || error.status === 400,
      descripcion,
    )
    assert.equal(tx.llamadas.length, 0, `${descripcion}: no debe tocar la base`)
  }
})

test('ejecuciones: `contenido` NO puede sustituir los campos cuya autoridad es del repositorio (ni con valores sintácticamente válidos)', async () => {
  const OTRO_UUID = '99999999-9999-4999-8999-999999999999'
  const intento = {
    version: 'OTRA_VERSION_VALIDA',
    ejecucionId: OTRO_UUID,
    estado: 'COMPLETADA',
    creadaEn: '2020-01-01T00:00:00.000Z',
    actualizadaEn: '2021-02-02T00:00:00.000Z',
    empresaId: OTRO_UUID,
    usuarioId: 'otro-usuario',
    documento: { id: OTRO_UUID, pdf: { sha256: 'b'.repeat(64) } },
    respuestaOriginal: { falsa: true },
    validacion: { valida: true },
    verificacion: { ok: true },
    metricas: { x: 1 },
    error: { codigo: 'X' },
    decisiones: { a: 1 },
    revision: { r: 1 },
  }
  const tx = txFalso()
  const registro = await repositorio().crear({ tx, empresaId: EMPRESA, usuarioId: 'u1', documento: documento(), contenido: contenido(intento) })
  assert.equal(registro.version, 'LABORATORIO_IA_EJECUCION_1')
  assert.equal(registro.ejecucionId, '33333333-3333-4333-8333-333333333333')
  assert.equal(registro.estado, 'INICIADA')
  assert.equal(registro.creadaEn, '2026-12-04T10:00:00.123Z')
  assert.equal(registro.actualizadaEn, '2026-12-04T10:00:00.123Z')
  assert.equal(registro.empresaId, EMPRESA)
  assert.equal(registro.usuarioId, 'u1')
  assert.equal(registro.documento.id, DOCUMENTO)
  assert.equal(registro.documento.pdf.sha256, SHA)
  for (const campo of ['respuestaOriginal', 'validacion', 'verificacion', 'metricas', 'error', 'revision']) assert.equal(registro[campo], null, campo)
  assert.deepEqual(registro.decisiones, {})
  const [{ args }] = tx.llamadas
  assert.equal(args.data.estado, 'INICIADA')
  assert.equal(args.data.version_registro, 'LABORATORIO_IA_EJECUCION_1')
  assert.equal(args.data.ejecucion_id, registro.ejecucionId)
  assert.equal(args.data.documento_id, DOCUMENTO)
  assert.equal(args.data.created_at.toISOString(), registro.creadaEn)
  assert.equal(args.data.updated_at.toISOString(), registro.actualizadaEn)
  assert.equal(args.data.pdf_sha256, SHA)
})

test('ejecuciones: una familia no habilitada como operativa se rechaza sin tocar la base', async () => {
  const tx = txFalso()
  await assert.rejects(
    repositorio({ esFamiliaOperativa: () => false }).crear({ tx, empresaId: EMPRESA, usuarioId: null, documento: documento(), contenido: contenido() }),
    (error) => error.status === 422 && /operativa/.test(error.message),
  )
  assert.equal(tx.llamadas.length, 0)
})

test('ejecuciones: los estados del circuito operativo son sólo INICIADA, COMPLETADA y FALLIDA', () => {
  assert.deepEqual([...ESTADOS_EJECUCION_OPERATIVA], ['INICIADA', 'COMPLETADA', 'FALLIDA'])
})

test('matching: se rechaza una identidad, versión o huella inconsistente sin tocar la base', async () => {
  const valido = { version: 'matching_presentaciones_integral_5_v1', documento: { documentoId: DOCUMENTO, pdfSha256: SHA }, renglones: [], invalidadas: [] }
  const casos = [
    ['sin objeto', null],
    ['arreglo', []],
    ['sin versión', { ...valido, version: undefined }],
    ['versión vacía', { ...valido, version: '  ' }],
    ['documento distinto', { ...valido, documento: { documentoId: '44444444-4444-4444-8444-444444444444', pdfSha256: SHA } }],
    ['sin documento', { ...valido, documento: undefined }],
    ['huella en mayúsculas', { ...valido, documento: { documentoId: DOCUMENTO, pdfSha256: SHA.toUpperCase() } }],
    ['sin huella', { ...valido, documento: { documentoId: DOCUMENTO } }],
  ]
  for (const [descripcion, contenidoMatching] of casos) {
    const tx = txFalso()
    await assert.rejects(matchingOperativoRepositorioPg.guardar({ tx, documentoId: DOCUMENTO, contenido: contenidoMatching, fecha: new Date() }), (e) => e.status === 422, descripcion)
    assert.equal(tx.llamadas.length, 0, descripcion)
  }
  await assert.rejects(matchingOperativoRepositorioPg.guardar({ tx: txFalso(), documentoId: DOCUMENTO, contenido: valido, fecha: 'ayer' }), (e) => e.status === 422)
  const tx = txFalso()
  const fecha = new Date('2026-12-04T10:00:00.456Z')
  await matchingOperativoRepositorioPg.guardar({ tx, documentoId: DOCUMENTO.toUpperCase(), contenido: valido, fecha })
  const [{ args }] = tx.llamadas
  assert.equal(args.create.created_at, fecha)
  assert.equal(args.create.updated_at, fecha)
  assert.equal(args.update.created_at, undefined, 'una actualización conserva created_at')
  assert.equal(args.update.updated_at, fecha)
  assert.equal(args.create.version_contrato, valido.version)
})

test('Etapas 1 y 2: el repositorio de ejecuciones sólo lo usa laboratorio2Service (Etapa 3) y el de matching sólo el almacén operativo de presentaciones; ninguno depende de archivos ni de los laboratorios', () => {
  const nuevos = ['matchingOperativoRepositorioPg.js', 'ejecucionesEconomicasOperativasRepositorioPg.js']
  // Etapa 2: único consumidor autorizado del repositorio de matching.
  const consumidorMatching = 'laboratorioIaPresentacionesService.js'
  // Etapa 3: único consumidor autorizado del repositorio de ejecuciones económicas operativas.
  const consumidorEjecuciones = 'laboratorio2Service.js'
  const archivos = []
  const recorrer = (dir) => {
    for (const entrada of readdirSync(dir, { withFileTypes: true })) {
      const ruta = join(dir, entrada.name)
      if (entrada.isDirectory()) recorrer(ruta)
      else if (entrada.name.endsWith('.js')) archivos.push(ruta)
    }
  }
  recorrer(join(RAIZ, 'src'))
  recorrer(join(RAIZ, 'scripts'))
  for (const archivo of archivos) {
    if (nuevos.some((n) => archivo.endsWith(n))) continue
    const texto = readFileSync(archivo, 'utf8')
    for (const nombre of nuevos) {
      if (nombre.startsWith('matchingOperativoRepositorioPg') && archivo.endsWith(consumidorMatching)) continue
      if (nombre.startsWith('ejecucionesEconomicasOperativasRepositorioPg') && archivo.endsWith(consumidorEjecuciones)) continue
      assert.ok(!texto.includes(nombre.replace('.js', '')), `${archivo} no debe importar ${nombre}`)
    }
  }
  for (const nombre of nuevos) {
    const texto = readFileSync(join(RAIZ, 'src', 'services', nombre), 'utf8')
    const importaciones = [...texto.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1])
    assert.ok(importaciones.every((i) => !/node:fs|laboratorio|reserva|resultadosDir|config/i.test(i)), `${nombre}: importaciones ${importaciones.join(', ')}`)
  }
})

test('migración: es ADITIVA (sólo crea las dos tablas nuevas, sus índices y claves foráneas; no altera ni borra nada existente)', () => {
  const sql = readFileSync(join(RAIZ, 'prisma', 'migrations', '20261204000000_persistencia_operativa_postgresql', 'migration.sql'), 'utf8')
  const sentencias = sql.replace(/--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean)
  assert.ok(sentencias.length > 0)
  for (const sentencia of sentencias) {
    assert.match(
      sentencia,
      /^(CREATE TABLE "compras_(documentos_matching_operativo|ejecuciones_economicas_operativas)"|CREATE INDEX "ix_ejecuciones_economicas_operativas_\w+" ON "compras_ejecuciones_economicas_operativas"|ALTER TABLE "compras_(documentos_matching_operativo|ejecuciones_economicas_operativas)" ADD CONSTRAINT)/,
      sentencia.slice(0, 80),
    )
  }
  assert.doesNotMatch(sql.replace(/--.*$/gm, '').replace(/ON DELETE CASCADE ON UPDATE RESTRICT/g, ''), /\b(DROP|DELETE|UPDATE|INSERT|TRUNCATE|RENAME)\b/i)
  // Sin valores literales de versiones de contratos ni de familias.
  assert.doesNotMatch(sql.replace(/--.*$/gm, ''), /LABORATORIO|FISCAL|COMPACTA|matching_presentaciones|PROMPT/)
})
