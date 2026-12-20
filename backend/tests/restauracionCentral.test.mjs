// Verificaciones de la restauración desde SES Central (documento 10, sección 21.8, 6D.2) con una base simulada. El procedimiento completo, con PostgreSQL
// real, se prueba en restauracionCentralPostgres.test.mjs.
import assert from 'node:assert/strict'
import test from 'node:test'

import { esFalloAutenticacionAdmin, MENSAJE_AUTENTICACION_ADMIN, NOMBRE_RESPALDO, restaurarDesdeCentral, verificarCompatibilidad, verificarReferenciasDocumentales } from '../src/services/restauracionCentralService.js'

const sha = (c) => c.repeat(64)
const CATALOGO = [{ nombre: '20260101000000_a', checksum: sha('a') }, { nombre: '20260102000000_b', checksum: sha('b') }]
const fila = (migration_name, checksum, finished_at = new Date(), rolled_back_at = null) => ({ migration_name, checksum, finished_at, rolled_back_at })
const dbConFilas = (filas) => ({ $queryRawUnsafe: async () => filas })
const buenas = () => [fila('20260101000000_a', sha('a')), fila('20260102000000_b', sha('b'))]

test('compatibilidad: el historial exacto de la instancia es compatible, sin importar el orden de las filas', async () => {
  await verificarCompatibilidad(dbConFilas(buenas()), CATALOGO)
  await verificarCompatibilidad(dbConFilas(buenas().reverse()), CATALOGO)
  // Una migración revertida y resuelta no cuenta como aplicada ni como fallida.
  await verificarCompatibilidad(dbConFilas([...buenas(), fila('20260103000000_revertida', sha('c'), null, new Date())]), CATALOGO)
})

test('compatibilidad: rechaza fallidas, pendientes, desconocidas, de otro contenido y sin historial', async () => {
  const caso = (filas, catalogo = CATALOGO) => verificarCompatibilidad(dbConFilas(filas), catalogo)
  await assert.rejects(caso([...buenas(), fila('20260103000000_x', sha('c'), null, null)]), /migraciones fallidas sin resolver \(20260103000000_x\)/)
  await assert.rejects(caso(buenas().slice(0, 1)), /le faltan migraciones que la instancia exige \(20260102000000_b\)/)
  await assert.rejects(caso([...buenas(), fila('20260103000000_nueva', sha('c'))]), /tiene migraciones que la instancia no incluye \(20260103000000_nueva\)/)
  // Igual cantidad de migraciones, otro nombre.
  await assert.rejects(caso([buenas()[0], fila('20260102000000_otra', sha('b'))]), /no incluye \(20260102000000_otra\).*exige \(20260102000000_b\)/s)
  await assert.rejects(caso([buenas()[0], fila('20260102000000_b', sha('z'))]), /difieren en contenido de las de la instancia asignada \(20260102000000_b\)/)
  await assert.rejects(verificarCompatibilidad({ $queryRawUnsafe: async () => { throw new Error('relation does not exist') } }, CATALOGO), /no tiene el historial de migraciones/)
  for (const malo of [undefined, null, [], 'x', [{ nombre: 'a' }], [{ nombre: 'a', checksum: 'corto' }], [CATALOGO[0], CATALOGO[0]]]) {
    await assert.rejects(verificarCompatibilidad(dbConFilas(buenas()), malo), /No se sustituyó la base/)
  }
})

test('referencias documentales: tienen que ser exactamente las del manifiesto', async () => {
  const doc = (n) => ({ storageKey: `documentos/2026/12/${n}.pdf`, sha256: sha(n) })
  const db = (docs) => ({ $queryRawUnsafe: async (sql) => (sql.includes('to_regclass') ? [{ existe: true }] : docs.map((d) => ({ pdf_storage_key: d.storageKey, pdf_sha256: d.sha256 }))) })
  const manifiesto = (docs) => ({ documentos: { empresaId: 'e', archivos: docs } })
  await verificarReferenciasDocumentales(db([doc('1'), doc('2')]), manifiesto([doc('2'), doc('1')]))
  await verificarReferenciasDocumentales(db([]), manifiesto([]))
  await verificarReferenciasDocumentales(db([]), {}) // respaldo sin documentos de una base sin documentos
  await assert.rejects(verificarReferenciasDocumentales(db([doc('1'), doc('2')]), manifiesto([doc('1')])), /1 sin documento respaldado, 0/)
  await assert.rejects(verificarReferenciasDocumentales(db([doc('1')]), manifiesto([doc('1'), doc('2')])), /0 sin documento respaldado, 1/)
  await assert.rejects(verificarReferenciasDocumentales(db([doc('1')]), manifiesto([{ ...doc('1'), sha256: sha('9') }])), /no coinciden con el manifiesto/)
  await assert.rejects(verificarReferenciasDocumentales(db([doc('1')]), {}), /no coinciden con el manifiesto/)
})

test('el nombre de respaldo sólo puede ser un archivo .dump de la carpeta, nunca una ruta', async () => {
  for (const bueno of ['compras_alfa_20261220T153450Z.dump', 'a.dump', 'compras-alfa.v2_1.dump']) assert.match(bueno, NOMBRE_RESPALDO)
  for (const malo of ['', '.dump', '../a.dump', 'a/b.dump', 'a\\b.dump', '/etc/passwd', 'a.dump.json', 'a.sql', 'a b.dump', '-a.dump']) assert.doesNotMatch(malo, NOMBRE_RESPALDO, malo)
  const base = { catalogo: CATALOGO, env: { SES_BACKUP_DIR: '/respaldos' }, rutaBackend: '/app/backend', db: {}, ejecutar: async () => { throw new Error('no debe ejecutarse') } }
  await assert.rejects(restaurarDesdeCentral({ ...base, empresaId: 'no-es-uuid', archivo: 'a.dump' }), /Identificador de empresa no válido/)
  await assert.rejects(restaurarDesdeCentral({ ...base, empresaId: '11111111-1111-4111-8111-111111111111', archivo: '../a.dump' }), /Nombre de respaldo no válido/)
  await assert.rejects(restaurarDesdeCentral({ ...base, empresaId: '11111111-1111-4111-8111-111111111111', archivo: 'a.dump', env: {} }), /SES_BACKUP_DIR/)
})

test('autenticación administrativa: se reconoce el rechazo del usuario de SES_PG_ADMIN_URL y sólo ése, sin exponer la clave', () => {
  const env = { SES_PG_ADMIN_URL: 'postgresql://ses_admin:Clave-Secreta-9@postgres:5432/postgres' }
  const prisma = (usuario) => Object.assign(new Error(`Authentication failed against database server at \`postgres\`, the provided database credentials for \`${usuario}\` are not valid.`), { code: 'P1000' })
  assert.equal(esFalloAutenticacionAdmin(prisma('ses_admin'), env), true)
  assert.equal(esFalloAutenticacionAdmin(new Error('FATAL: password authentication failed for user "ses_admin"'), env), true)
  assert.equal(esFalloAutenticacionAdmin(Object.assign(new Error('x'), { code: 'P1000' }), { SES_PG_ADMIN_URL: 'sin-url' }), true, 'sin usuario identificable, un P1000 se atribuye a la credencial administrativa')
  // El rechazo del usuario de la base de la empresa u otros errores no se confunden con éste.
  assert.equal(esFalloAutenticacionAdmin(prisma('ses_app'), env), false)
  // Coincidencia exacta del usuario: uno que contiene al administrativo (o lo contiene él) no es el administrativo.
  assert.equal(esFalloAutenticacionAdmin(prisma('ses_admin_app'), env), false)
  assert.equal(esFalloAutenticacionAdmin(prisma('xses_admin'), env), false)
  assert.equal(esFalloAutenticacionAdmin(prisma('SES_ADMIN'), env), false)
  assert.equal(esFalloAutenticacionAdmin(new Error('FATAL: password authentication failed for user "ses_admin_app"'), env), false)
  assert.equal(esFalloAutenticacionAdmin(new Error('Authentication failed: ses_admin mencionado sin ser el usuario del rechazo'), env), false)
  assert.equal(esFalloAutenticacionAdmin(prisma('ses_admin'), { SES_PG_ADMIN_URL: 'postgresql://ses_admin_app:x@postgres/postgres' }), false)
  assert.equal(esFalloAutenticacionAdmin(prisma('ses_admin_app'), { SES_PG_ADMIN_URL: 'postgresql://ses_admin_app:x@postgres/postgres' }), true)
  assert.equal(esFalloAutenticacionAdmin(new Error('connection refused'), env), false)
  assert.equal(esFalloAutenticacionAdmin(null, env), false)
  assert.equal(MENSAJE_AUTENTICACION_ADMIN.includes('Clave-Secreta-9'), false)
  assert.match(MENSAJE_AUTENTICACION_ADMIN, /rechazó la credencial administrativa.*No se sustituyó la base/)
})
