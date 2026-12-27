import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, rmdirSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'

import {
  ARTICULOS, CLAVE_PRUEBA, PROVEEDOR, RAIZ_BACKEND, adquirirReserva, confirmarFactura, crearCliente, crearEntorno, cuerpoRegistro, liberarReserva,
  prepararFactura,
} from './helpers/entornoE2E.mjs'
import { consultarCuentaCorriente } from '../src/services/cuentaCorrienteService.js'
import { generarPasswordHash } from '../src/utils/password.js'

// Etapa 8 de la consolidación de persistencia operativa (docs/01-Backend/11-…): validación integral. Backend REAL en dos procesos (modo producción),
// PostgreSQL REAL con bases descartables (ses_e2e8_*), WinDev/HFSQL y OpenAI SIMULADOS. Nunca toca compras_dev, compras_e2e ni otra base. Opt-in:
//   $env:SES_PARAMETROS_PG_REAL='1'; node --env-file=.env --test tests/consolidacionE2EPostgresReal.test.mjs
// Usa los puertos locales 3911, 3912 y 3913.

const HABILITADO = process.env.SES_PARAMETROS_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const pg = (nombre, fn) => test(nombre, { skip: !HABILITADO && 'requiere SES_PARAMETROS_PG_REAL=1 y DATABASE_URL', timeout: 180_000 }, fn)
// Último commit anterior a la persistencia operativa en PostgreSQL (padre de la Etapa 1).
const VERSION_ANTERIOR = '7c817dd'
// Último commit anterior a la columna del operador (compras_comprobantes/compras_remitos.creado_por_usuario_id).
const VERSION_SIN_OPERADOR = '6cd7885'

let entorno
let a // cliente de la empresa A (por defecto contra el primer proceso)
let b // cliente de la empresa B (contra el segundo proceso)

before(async () => {
  if (!HABILITADO) return
  entorno = await crearEntorno()
  a = await crearCliente(entorno.backends[0], 'operador-a')
  b = await crearCliente(entorno.backends[1], 'operador-b')
}, { timeout: 180_000 })

after(async () => { if (HABILITADO) await entorno.detener() })

const contarIa = (formato) => entorno.simulado.llamadas.filter((l) => l.servicio === 'openai' && (formato == null || l.formato === formato)).length
const operacionesStock = () => entorno.simulado.llamadas.filter((l) => l.ruta.endsWith('/actualizar-articulos-stock'))
const comprobantesDe = (db, documentoId) => db.compras_documentos.findUnique({ where: { id: documentoId } })
const registrar = async (cliente, factura, { db = entorno.dbs.a, en, conStock } = {}) => cliente.pedir('POST', '/comprobantes/registrar', {
  reserva: factura.reserva, en, cuerpo: await cuerpoRegistro(db, factura.documentoId, { conStock }),
})
const totales = async (db) => ({ comprobantes: await db.compras_comprobantes.count() })

pg('circuito completo repartido entre dos procesos: OCR, Preparación, Terra, Review, ingreso y registración con integración WinDev', async () => {
  const antes = { ia: contarIa(), stock: operacionesStock().length }
  const factura = await prepararFactura(entorno, a)
  await confirmarFactura(entorno, a, factura, { en: entorno.backends[1] })

  const hidratacion = await a.pedir('GET', `/laboratorio-2/documentos/${factura.documentoId}/hidratacion-compacta?familia=FISCAL_AUTONOMA_SIN_PACK_1`)
  assert.equal(hidratacion.status, 200, hidratacion.texto)
  assert.ok(hidratacion.texto.includes(factura.ejecucionId))

  const r = await registrar(a, factura)
  assert.equal(r.status, 201, r.texto)
  assert.equal(r.json.estadoIntegracion, 'APLICADA')

  const documento = await comprobantesDe(entorno.dbs.a, factura.documentoId)
  assert.equal(documento.estado, 'PROCESADO')
  const id = documento.comprobante_id
  const c = await entorno.dbs.a.compras_comprobantes.findUnique({
    where: { id }, include: { compras_comprobantes_detalle: { orderBy: { id: 'asc' } }, compras_comprobantes_iva_detalle: true, compras_comprobantes_tributos_detalle: { orderBy: { tributo_id: 'asc' } } },
  })
  assert.deepEqual([c.total, c.subtotal, c.saldo].map(Number), [2530, 2000, 2530])
  assert.ok(c.fecha_actualizacion_stock)
  assert.deepEqual(c.compras_comprobantes_detalle.map((d) => [d.hfsql_articulos_id, Number(d.cantidad), Number(d.precio_costo), Number(d.importe_imp_interno)]), [[7001, 10, 100, 0], [7002, 5, 200, 50], [7003, 2, 0, 0]])
  assert.deepEqual(c.compras_comprobantes_iva_detalle.map((i) => [Number(i.base_imponible), Number(i.importe_iva)]), [[2000, 420]])
  assert.deepEqual(c.compras_comprobantes_tributos_detalle.map((t) => [t.tributo_id, t.tributos_roles_id, Number(t.importe)]), [[5, 1, 50], [6, 2, 60]])
  const cc = await consultarCuentaCorriente(entorno.dbs.a, c.proveedor_id)
  assert.deepEqual(cc.movimientos.filter((m) => m.id === id).map((m) => [Number(m.debito), Number(m.credito)]), [[2530, 0]])
  assert.equal(cc.coinciden, true)
  assert.equal(await entorno.dbs.a.compras_reservas_documento.count({ where: { documento_id: factura.documentoId } }), 0, 'la reserva se libera al registrar')

  const envio = operacionesStock().slice(antes.stock)
  assert.equal(envio.length, 1)
  assert.equal(envio[0].cuerpo.operacionID, c.operacion_id)
  assert.equal(envio[0].cuerpo.actualizarStock, true)
  assert.deepEqual(envio[0].cuerpo.items.map((i) => [i.articulosID, i.cantidad, i.precioCosto, i.actualizarCosto]), [[7001, 10, 100, true], [7002, 5, 200, true], [7003, 2, 0, false]])
  assert.equal(contarIa() - antes.ia, 2, 'una llamada de OCR y una de Terra')

  const repetido = await a.pedir('POST', '/comprobantes/registrar', { cuerpo: await cuerpoRegistro(entorno.dbs.a, factura.documentoId) })
  assert.ok(repetido.status >= 400 && repetido.status < 500, repetido.texto)
  assert.equal(operacionesStock().length - antes.stock, 1, 'un documento procesado no vuelve a integrarse')
})

pg('dos procesos registran a la vez la misma factura: un solo comprobante y una sola operación WinDev', async () => {
  const factura = await prepararFactura(entorno, a)
  await confirmarFactura(entorno, a, factura)
  const antes = { ...(await totales(entorno.dbs.a)), stock: operacionesStock().length }
  const respuestas = await Promise.all(entorno.backends.map((en) => registrar(a, factura, { en })))
  assert.deepEqual(respuestas.map((r) => r.status === 201).sort(), [false, true], respuestas.map((r) => `${r.status} ${r.texto}`).join(' | '))
  assert.ok(respuestas.every((r) => r.status < 500), respuestas.map((r) => r.texto).join(' | '))
  assert.deepEqual(await totales(entorno.dbs.a), { comprobantes: antes.comprobantes + 1 })
  assert.equal(operacionesStock().length - antes.stock, 1)
})

pg('dos procesos: la reserva tomada en uno rige en el otro', async () => {
  const factura = await prepararFactura(entorno, a, { procesar: false })
  const otra = await a.pedir('POST', `/reservas-documento/${factura.documentoId}`, { cuerpo: { instanciaId: 'otra-pestana-0002' }, en: entorno.backends[1] })
  assert.equal(otra.status, 409, otra.texto)
  const sinReserva = await a.pedir('POST', `/matching-operativo/documentos/${factura.documentoId}/procesar`, { cuerpo: {}, en: entorno.backends[1] })
  assert.ok(sinReserva.status >= 400 && sinReserva.status < 500, sinReserva.texto)
})

pg('dos empresas: cada una opera sólo su base y no alcanza los documentos de la otra', async () => {
  const antesA = await totales(entorno.dbs.a)
  const deB = await prepararFactura(entorno, b)
  await confirmarFactura(entorno, b, deB, { db: entorno.dbs.b })
  for (const ruta of [`/documentos-compras/${deB.documentoId}`, `/documentos-compras/${deB.documentoId}/pdf`, `/matching-operativo/documentos/${deB.documentoId}/presentaciones`]) {
    const ajeno = await a.pedir('GET', ruta)
    assert.equal(ajeno.status, 404, `${ruta}: ${ajeno.status}`)
  }
  const registroAjeno = await a.pedir('POST', '/comprobantes/registrar', { cuerpo: await cuerpoRegistro(entorno.dbs.b, deB.documentoId) })
  assert.ok(registroAjeno.status >= 400 && registroAjeno.status < 500, registroAjeno.texto)
  const r = await registrar(b, deB, { db: entorno.dbs.b })
  assert.equal(r.status, 201, r.texto)
  assert.deepEqual(await totales(entorno.dbs.a), antesA)
  assert.deepEqual(await totales(entorno.dbs.b), { comprobantes: 1 })
  assert.ok(operacionesStock().at(-1).ruta.startsWith('/b/'), 'la integración usa el WinDev de la empresa')
  // El cuerpo envía «Operador»: llega a WinDev el usuario vinculado de la sesión y queda el UUID del que registró.
  assert.equal(operacionesStock().at(-1).cuerpo.usuarioNombre, 'E2E, Operador b')
  const registrante = await b.pedir('GET', '/auth/me')
  assert.equal(registrante.status, 200, registrante.texto)
  const { procesado_por_usuario_id: procesadoPor } = await entorno.dbs.b.compras_documentos.findUnique({ where: { id: deB.documentoId } })
  assert.ok(registrante.texto.includes(procesadoPor))
  assert.equal(await entorno.dbs.a.compras_ejecuciones_economicas_operativas.count({ where: { documento_id: deB.documentoId } }), 0)
})

pg('fallo de Terra: no queda confirmable ni registrable; el reintento completa el circuito y no hay transacción abierta durante la espera', async () => {
  const factura = await prepararFactura(entorno, a, { procesar: false })
  const procesar = () => a.pedir('POST', `/matching-operativo/documentos/${factura.documentoId}/procesar`, { reserva: factura.reserva, cuerpo: {} })
  entorno.simulado.fallaTerra = true
  const fallo = await procesar()
  entorno.simulado.fallaTerra = false
  assert.ok(fallo.status >= 500, fallo.texto)
  const estados = async () => (await entorno.dbs.a.compras_ejecuciones_economicas_operativas.findMany({ where: { documento_id: factura.documentoId }, orderBy: { created_at: 'asc' } })).map((e) => e.estado)
  assert.deepEqual(await estados(), ['FALLIDA'])

  let abiertas = null
  entorno.simulado.alConsultarTerra = async () => {
    const [fila] = await entorno.admin.$queryRawUnsafe(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = 'ses_e2e8_a' AND state LIKE 'idle in transaction%'`)
    abiertas = fila.n
  }
  const reintento = await procesar()
  entorno.simulado.alConsultarTerra = null
  assert.equal(reintento.status, 200, reintento.texto)
  assert.equal(abiertas, 0)
  assert.deepEqual(await estados(), ['FALLIDA', 'COMPLETADA'])
})

pg('confirmación parcial: sin la confirmación documental no se registra, tampoco al reconfirmar sólo la económica', async () => {
  const factura = await prepararFactura(entorno, a)
  const antes = await totales(entorno.dbs.a)
  const rechazar = async () => {
    const r = await registrar(a, factura)
    assert.equal(r.status, 409, r.texto)
    assert.deepEqual(await totales(entorno.dbs.a), antes)
  }
  await confirmarFactura(entorno, a, factura, { documental: false })
  await rechazar()
  await confirmarFactura(entorno, a, factura)
  await confirmarFactura(entorno, a, factura, { documental: false })
  await rechazar()
  await confirmarFactura(entorno, a, factura)
  assert.equal((await registrar(a, factura)).status, 201)
})

pg('WinDev rechaza la integración: no queda ningún efecto en PostgreSQL, la reserva se conserva y el reintento registra', async () => {
  const factura = await prepararFactura(entorno, a)
  await confirmarFactura(entorno, a, factura)
  const antes = await totales(entorno.dbs.a)
  entorno.simulado.modoStock = 'ERROR'
  const r = await registrar(a, factura)
  entorno.simulado.modoStock = 'APLICADA'
  assert.equal(r.status, 502, r.texto)
  assert.deepEqual(await totales(entorno.dbs.a), antes)
  assert.equal((await comprobantesDe(entorno.dbs.a, factura.documentoId)).estado, 'PENDIENTE')
  assert.equal(await entorno.dbs.a.compras_reservas_documento.count({ where: { documento_id: factura.documentoId } }), 1)
  const reintento = await registrar(a, factura)
  assert.equal(reintento.status, 201, reintento.texto)
  assert.ok(readdirSync(entorno.directorios.logs).length > 0, 'el rechazo queda en el log de integración')
})

pg('respuesta de WinDev perdida: queda PENDIENTE de integración y la reconciliación (otro proceso) lo anula y devuelve la factura para registrarla', async () => {
  const factura = await prepararFactura(entorno, a)
  await confirmarFactura(entorno, a, factura)
  const antes = await totales(entorno.dbs.a)
  entorno.simulado.modoStock = 'SIN_RESPUESTA'
  const r = await registrar(a, factura)
  entorno.simulado.modoStock = 'APLICADA'
  assert.equal(r.status, 202, r.texto)
  assert.equal(r.json.estadoIntegracion, 'PENDIENTE')
  assert.deepEqual(await totales(entorno.dbs.a), { comprobantes: antes.comprobantes + 1 })

  const reconciliacion = await a.pedir('GET', '/comprobantes/reconciliar-pendientes', { en: entorno.backends[1] })
  assert.equal(reconciliacion.status, 200, reconciliacion.texto)
  assert.deepEqual(await totales(entorno.dbs.a), antes)
  assert.equal((await comprobantesDe(entorno.dbs.a, factura.documentoId)).estado, 'PENDIENTE')

  factura.reserva = await adquirirReserva(a, factura.documentoId)
  const nuevo = await registrar(a, factura)
  assert.equal(nuevo.status, 201, nuevo.texto)
})

pg('reinicio de ambos procesos: la factura confirmada se reanuda desde PostgreSQL sin repetir OCR ni Terra y se registra', async () => {
  const factura = await prepararFactura(entorno, a)
  await confirmarFactura(entorno, a, factura)
  await liberarReserva(a, factura.documentoId, factura.reserva)
  for (const puerto of entorno.puertosBackend) await entorno.detenerBackend(puerto)
  for (const puerto of entorno.puertosBackend) await entorno.iniciarBackend(puerto)
  const antes = contarIa()
  factura.reserva = await adquirirReserva(a, factura.documentoId, 'pestana-nueva-0003')
  const hidratacion = await a.pedir('GET', `/laboratorio-2/documentos/${factura.documentoId}/hidratacion-compacta?familia=FISCAL_AUTONOMA_SIN_PACK_1`)
  assert.equal(hidratacion.status, 200, hidratacion.texto)
  assert.ok(hidratacion.texto.includes(factura.ejecucionId) && hidratacion.texto.includes('confirmacionReview'))
  assert.equal((await registrar(a, factura, { conStock: false })).status, 201)
  assert.equal(contarIa(), antes)
})

pg('producción: rutas experimentales cerradas aun con sus banderas encendidas y ningún archivo experimental escrito en todo el circuito', async () => {
  const factura = await prepararFactura(entorno, a)
  const id = factura.documentoId
  const experimentales = [
    ['GET', '/laboratorio-ia/documentos'], ['GET', `/laboratorio-ia/documentos/${id}`], ['POST', `/laboratorio-2/documentos/${id}/consulta`],
    ['GET', `/laboratorio-2/documentos/${id}/ejecuciones`], ['PUT', `/laboratorio-2/documentos/${id}/ejecuciones/${factura.ejecucionId}/confirmacion-review`],
    ['PUT', `/laboratorio-2/documentos/${id}/modo-documental`], ['POST', '/laboratorio-2/imagen-directa'],
    ['POST', '/documentos-compras/evaluar-cantidad'], ['POST', `/documentos-compras/${id}/interpretar-etapa`], ['POST', `/documentos-compras/${id}/sugerir-interpretacion-integral`],
    ['POST', `/documentos-compras/${id}/evaluar-economia-revision`], ['PATCH', `/documentos-compras/${id}/verificacion-documental`], ['POST', `/documentos-compras/${id}/pie-v2/preparar`],
  ]
  const antes = contarIa()
  for (const [metodo, ruta] of experimentales) {
    const r = await a.pedir(metodo, ruta, { reserva: factura.reserva, ...(metodo === 'GET' ? {} : { cuerpo: {} }) })
    assert.equal(r.status, 404, `${metodo} ${ruta}: ${r.status} ${r.texto.slice(0, 200)}`)
  }
  assert.equal(contarIa(), antes)
  assert.deepEqual(readdirSync(entorno.directorios.laboratorio, { recursive: true }), [])
})

// ───────────────────────── migración aditiva y coexistencia de versiones ─────────────────────────
// Los binarios históricos todavía usan compras_cc_movimientos: se prueban sobre la cadena anterior a su retiro y con un cliente empresarial generado
// desde su propio esquema.
const MIGRACION_RETIRO_CC = '20261227000000_retiro_compras_cc_movimientos'
const cadenaAnteriorAlRetiro = (destino) => {
  cpSync(join(RAIZ_BACKEND, 'prisma'), destino, { recursive: true })
  for (const m of readdirSync(join(destino, 'migrations'), { withFileTypes: true })) {
    if (m.isDirectory() && m.name >= MIGRACION_RETIRO_CC) rmSync(join(destino, 'migrations', m.name), { recursive: true })
  }
  return join(destino, 'schema.prisma')
}
// Dependencias actuales por un enlace en el nivel superior; en backend/node_modules sólo el cliente propio, que tiene prioridad al resolverse.
const prepararDependencias = (anterior, enlace) => {
  symlinkSync(join(RAIZ_BACKEND, 'node_modules'), enlace, 'junction')
  cpSync(join(RAIZ_BACKEND, 'node_modules', '@prisma', 'client'), join(anterior, 'backend', 'node_modules', '@prisma', 'client'), { recursive: true })
  const r = spawnSync(process.execPath, [join(RAIZ_BACKEND, 'node_modules', 'prisma', 'build', 'index.js'), 'generate', '--schema', join('prisma', 'schema.prisma')], { cwd: join(anterior, 'backend'), encoding: 'utf8' })
  assert.equal(r.status, 0, `prisma generate de la versión anterior falló: ${r.stdout} ${r.stderr}`)
  cpSync(join(RAIZ_BACKEND, 'generated'), join(anterior, 'backend', 'generated'), { recursive: true })
}
pg('coexistencia controlada: la versión anterior sigue operando al aplicar la migración aditiva; la nueva falla cerrada sin las tablas y funciona con ellas', async () => {
  const anterior = mkdtempSync(join(tmpdir(), 'ses-e2e8-anterior-'))
  const enlace = join(anterior, 'node_modules')
  const BASE = 'ses_e2e8_coexistencia'
  let db
  try {
    execFileSync('git', ['archive', '--format=tar', '-o', join(anterior, 'v.tar'), VERSION_ANTERIOR, 'backend/index.js', 'backend/package.json', 'backend/src', 'backend/prisma', 'backend/scripts'], { cwd: join(RAIZ_BACKEND, '..') })
    const tar = spawnSync('tar', ['-xf', 'v.tar'], { cwd: anterior })
    assert.equal(tar.status, 0, String(tar.stderr))
    // Dependencias y cliente global actuales; el código propio y el cliente empresarial son los de la versión anterior.
    prepararDependencias(anterior, enlace)

    await entorno.crearBase(BASE)
    entorno.migrar(BASE, { schema: join(anterior, 'backend', 'prisma', 'schema.prisma') })
    db = new PrismaClient({ datasources: { db: { url: entorno.urlDe(BASE) } } })
    const tablasNuevas = async () => (await db.$queryRawUnsafe(`SELECT table_name FROM information_schema.tables WHERE table_name IN ('compras_documentos_matching_operativo', 'compras_ejecuciones_economicas_operativas')`)).length
    assert.equal(await tablasNuevas(), 0)

    // La empresa A pasa a usar la base de coexistencia (con la semilla mínima).
    for (const tabla of ['compras_parametros', 'compras_proveedores', 'compras_tributos_destino_empresa']) {
      for (const fila of await entorno.dbs.a[tabla].findMany()) await db[tabla].upsert({ where: tabla === 'compras_parametros' ? { clave: fila.clave } : { id: fila.id }, create: fila, update: fila })
    }
    await entorno.global.sesEmpresa.update({ where: { id: entorno.empresas.a.id }, data: { postgresDatabase: BASE } })
    const [viejo, nuevo] = entorno.puertosBackend
    for (const puerto of entorno.puertosBackend) await entorno.detenerBackend(puerto)
    await entorno.iniciarBackend(viejo, { raiz: join(anterior, 'backend') })
    await entorno.iniciarBackend(nuevo)

    const enViejo = await crearCliente(`http://localhost:${viejo}`, 'operador-a')
    const enNuevo = `http://localhost:${nuevo}`
    const deVersionVieja = await prepararFactura(entorno, enViejo)

    // Nueva sin las tablas: falla cerrada (no consulta a Terra, no recurre a archivos).
    const antesIa = contarIa()
    const cerrada = await enViejo.pedir('POST', `/matching-operativo/documentos/${deVersionVieja.documentoId}/procesar`, { reserva: deVersionVieja.reserva, cuerpo: {}, en: enNuevo })
    assert.ok(cerrada.status >= 500, `${cerrada.status} ${cerrada.texto}`)
    assert.equal(contarIa(), antesIa)

    const huella = async () => JSON.stringify([
      await db.compras_documentos.findMany({ orderBy: { id: 'asc' } }), await db.compras_proveedores.findMany(), await db.compras_parametros.findMany({ orderBy: { clave: 'asc' } }),
    ], (_, v) => (typeof v === 'bigint' ? String(v) : v))
    const antes = await huella()
    entorno.migrar(BASE, { schema: cadenaAnteriorAlRetiro(join(anterior, 'cadena')) })
    assert.equal(await tablasNuevas(), 2)
    assert.equal(await huella(), antes, 'la migración aditiva no modifica filas existentes')

    // La versión anterior, sin reiniciarse, completa un circuito hasta la registración después de la migración.
    const despues = await prepararFactura(entorno, enViejo)
    // La versión anterior confirmaba el Review por la ruta del Laboratorio 2 (la ruta operativa propia nació en la Etapa 4).
    await confirmarFactura(entorno, enViejo, despues, { db, circuito: 'laboratorio-2' })
    const registroViejo = await registrar(enViejo, despues, { db })
    assert.equal(registroViejo.status, 201, registroViejo.texto)
    assert.equal(await db.compras_ejecuciones_economicas_operativas.count(), 0, 'la versión anterior ignora las tablas nuevas')

    // Y la versión nueva, en paralelo sobre la misma base, opera con PostgreSQL.
    const nuevaCliente = await crearCliente(enNuevo, 'operador-a')
    const deVersionNueva = await prepararFactura(entorno, nuevaCliente)
    await confirmarFactura(entorno, nuevaCliente, deVersionNueva, { db })
    assert.equal((await registrar(nuevaCliente, deVersionNueva, { db })).status, 201)
    assert.equal(await db.compras_ejecuciones_economicas_operativas.count(), 1)
  } finally {
    for (const puerto of entorno.puertosBackend) await entorno.detenerBackend(puerto)
    await entorno.global.sesEmpresa.update({ where: { id: entorno.empresas.a.id }, data: { postgresDatabase: 'ses_e2e8_a' } })
    await db?.$disconnect()
    await entorno.borrarBase(BASE)
    try { rmdirSync(enlace) } catch { /* no se llegó a crear */ } // quita sólo el enlace, nunca su contenido
    rmSync(anterior, { recursive: true, force: true })
  }
})

// ───────────────────────── operador de la registración (documento 12, etapa I1) ─────────────────────────
const envios = (sufijo) => entorno.simulado.llamadas.filter((l) => l.servicio === 'windev' && l.ruta.endsWith(sufijo))
const enviosRemito = () => envios('/apicompras/stock/actualizar')
const cuerpoRemito = (numero, extra = {}) => ({
  proveedor_id: PROVEEDOR.id, punto_venta: 9, numero_remito: numero, fecha: '2026-12-01', deposito_id: 1, actualizar_stock: true,
  items: [{ hfsql_articulos_id: 7001, articulo_codigo: ARTICULOS[7001].codBarras, articulo_descrip: ARTICULOS[7001].descripcion, cantidad: 1 }],
  ...extra,
})
// Alta manual: el mismo cuerpo de la registración, sin documento de origen.
const cuerpoManual = async (numero, extra = {}) => ({
  ...(await cuerpoRegistro({ compras_documentos: { findUnique: async () => ({ datos_json: { encabezado: { numero } } }) } }, null)),
  documento_id: null,
  ...extra,
})
const levantarBackends = async () => {
  for (const puerto of entorno.puertosBackend) if (!entorno.procesos.has(puerto)) await entorno.iniciarBackend(puerto)
}
const idDeUsuario = async (login) => (await entorno.global.sesUsuario.findFirst({ where: { login } })).id

pg('operador: el UUID guardado sale de la sesión en alta manual, desde documento y remito, para dos usuarios y aunque el cuerpo declare otro', async () => {
  await levantarBackends()
  const passwordHash = await generarPasswordHash(CLAVE_PRUEBA)
  const nuevo = await entorno.global.sesUsuario.create({ data: { login: 'segundo-a', passwordHash, empresaId: entorno.empresas.a.id, rol: 'USUARIO', windevUserId: 2, apellido: 'E2E', nombre: 'Segundo' } })
  entorno.simulado.vinculos.a.push(nuevo.id)
  const segundo = await crearCliente(entorno.backends[0], 'segundo-a')
  const usuarios = [[[1, 'E2E, Operador a'], a, await idDeUsuario('operador-a')], [[2, 'E2E, Segundo'], segundo, await idDeUsuario('segundo-a')]]

  for (const [indice, [operador, cliente, usuarioId]] of usuarios.entries()) {
    const [numero] = operador
    const [, , ajeno] = usuarios[1 - indice]
    const suplantado = { usuario_id: 999, usuarioId: ajeno, usuario_nombre: 'Suplantado', usuarioNombre: 'Suplantado', creado_por_usuario_id: ajeno }
    const verificarEnvio = (envio) => assert.deepEqual([envio.cuerpo.usuarioId, envio.cuerpo.usuarioNombre], operador)

    const manual = await cliente.pedir('POST', '/comprobantes/registrar', { cuerpo: await cuerpoManual(700001 + indice, suplantado) })
    assert.equal(manual.status, 201, manual.texto)
    const deManual = await entorno.dbs.a.compras_comprobantes.findFirst({ where: { numero_comprobante: 700001 + indice } })
    assert.deepEqual([deManual.creado_por_usuario_id, deManual.usuario_id], [usuarioId, numero])
    verificarEnvio(envios('/actualizar-articulos-stock').at(-1))

    const factura = await prepararFactura(entorno, cliente)
    await confirmarFactura(entorno, cliente, factura)
    const desdeDocumento = await cliente.pedir('POST', '/comprobantes/registrar', {
      reserva: factura.reserva, cuerpo: { ...(await cuerpoRegistro(entorno.dbs.a, factura.documentoId)), ...suplantado },
    })
    assert.equal(desdeDocumento.status, 201, desdeDocumento.texto)
    const documento = await comprobantesDe(entorno.dbs.a, factura.documentoId)
    const deDocumento = await entorno.dbs.a.compras_comprobantes.findUnique({ where: { id: documento.comprobante_id } })
    assert.deepEqual([deDocumento.creado_por_usuario_id, deDocumento.usuario_id, documento.procesado_por_usuario_id], [usuarioId, numero, usuarioId])
    verificarEnvio(envios('/actualizar-articulos-stock').at(-1))

    const remito = await cliente.pedir('POST', '/remitos/registrar', { cuerpo: cuerpoRemito(500 + indice, suplantado) })
    assert.equal(remito.status, 201, remito.texto)
    const fila = await entorno.dbs.a.compras_remitos.findUnique({ where: { id: remito.json.data.id } })
    assert.deepEqual([fila.creado_por_usuario_id, fila.usuario_id, fila.stock_actualizado], [usuarioId, numero, true])
    verificarEnvio(enviosRemito().at(-1))
  }
})

pg('operador: sin sesión y con ADMIN_SES no se registra nada ni se llama a WinDev', async () => {
  await levantarBackends()
  const passwordHash = await generarPasswordHash(CLAVE_PRUEBA)
  await entorno.global.sesUsuario.create({ data: { login: 'admin-ses', passwordHash, rol: 'ADMIN_SES' } })
  const admin = await crearCliente(entorno.backends[0], 'admin-ses')
  const estado = async () => ({ ...(await totales(entorno.dbs.a)), remitos: await entorno.dbs.a.compras_remitos.count(), windev: entorno.simulado.llamadas.filter((l) => l.metodo === 'POST').length })
  const antes = await estado()
  for (const [ruta, cuerpo] of [['/comprobantes/registrar', await cuerpoManual(700100)], ['/remitos/registrar', cuerpoRemito(600)]]) {
    const deAdmin = await admin.pedir('POST', ruta, { cuerpo })
    assert.equal(deAdmin.status, 403, `${ruta}: ${deAdmin.status} ${deAdmin.texto}`)
    const sinSesion = await fetch(`${entorno.backends[0]}/api${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })
    assert.equal(sinSesion.status, 401, ruta)
  }
  assert.deepEqual(await estado(), antes)
})

pg('operador: la migración deja las filas históricas intactas en NULL, la versión anterior sigue registrando y la nueva falla cerrada sin la columna', async () => {
  const anterior = mkdtempSync(join(tmpdir(), 'ses-e2e8-sin-operador-'))
  const enlace = join(anterior, 'node_modules')
  const BASE = 'ses_e2e8_historico'
  let db
  try {
    execFileSync('git', ['archive', '--format=tar', '-o', join(anterior, 'v.tar'), VERSION_SIN_OPERADOR, 'backend/index.js', 'backend/package.json', 'backend/src', 'backend/prisma', 'backend/scripts'], { cwd: join(RAIZ_BACKEND, '..') })
    const tar = spawnSync('tar', ['-xf', 'v.tar'], { cwd: anterior })
    assert.equal(tar.status, 0, String(tar.stderr))
    prepararDependencias(anterior, enlace)

    await entorno.crearBase(BASE)
    entorno.migrar(BASE, { schema: join(anterior, 'backend', 'prisma', 'schema.prisma') })
    db = new PrismaClient({ datasources: { db: { url: entorno.urlDe(BASE) } } })
    for (const tabla of ['compras_parametros', 'compras_proveedores', 'compras_tributos_destino_empresa']) {
      for (const fila of await entorno.dbs.a[tabla].findMany()) await db[tabla].upsert({ where: tabla === 'compras_parametros' ? { clave: fila.clave } : { id: fila.id }, create: fila, update: fila })
    }
    // Filas históricas anteriores a la columna, escritas por SQL (el cliente Prisma actual ya la conoce).
    await db.$executeRawUnsafe(`INSERT INTO compras_comprobantes (comprobante_tipo_id, proveedor_id, punto_venta, numero_comprobante, fecha, fecha_vto, periodo_fiscal, subtotal, total, saldo, usuario_id)
      VALUES (1, ${PROVEEDOR.id}, 4, 800001, '2026-10-01', '2026-10-01', '10/2026', 100, 121, 121, 1)`)
    await db.$executeRawUnsafe(`INSERT INTO compras_remitos (proveedor_id, punto_venta, numero_remito, fecha, deposito_id, estado, stock_actualizado, usuario_id)
      VALUES (${PROVEEDOR.id}, 9, 800, '2026-10-01', 1, 'CONFIRMADO', false, 1)`)
    const filas = async () => {
      const salida = {}
      for (const tabla of ['compras_comprobantes', 'compras_remitos']) salida[tabla] = (await db.$queryRawUnsafe(`SELECT to_jsonb(t) AS fila FROM ${tabla} t ORDER BY id`)).map((r) => r.fila)
      return salida
    }

    await entorno.global.sesEmpresa.update({ where: { id: entorno.empresas.a.id }, data: { postgresDatabase: BASE } })
    const [viejo, nuevo] = entorno.puertosBackend
    for (const puerto of entorno.puertosBackend) await entorno.detenerBackend(puerto)
    await entorno.iniciarBackend(viejo, { raiz: join(anterior, 'backend') })
    await entorno.iniciarBackend(nuevo)
    const enViejo = await crearCliente(`http://localhost:${viejo}`, 'operador-a')
    const enNuevo = await crearCliente(`http://localhost:${nuevo}`, 'operador-a')

    const antes = await filas()
    const llamadasAntes = entorno.simulado.llamadas.filter((l) => l.metodo === 'POST').length
    for (const [ruta, cuerpo] of [['/comprobantes/registrar', await cuerpoManual(800002)], ['/remitos/registrar', cuerpoRemito(801)]]) {
      const cerrada = await enNuevo.pedir('POST', ruta, { cuerpo })
      assert.equal(cerrada.status, 500, `${ruta}: ${cerrada.status} ${cerrada.texto}`)
    }
    assert.deepEqual(await filas(), antes)
    assert.equal(entorno.simulado.llamadas.filter((l) => l.metodo === 'POST').length, llamadasAntes, 'sin la columna no se llega a WinDev')

    const salida = entorno.migrar(BASE, { schema: cadenaAnteriorAlRetiro(join(anterior, 'cadena')) })
    assert.match(salida, /20261207000000_operador_registro_comprobantes_remitos/)
    assert.deepEqual(await filas(), Object.fromEntries(Object.entries(antes).map(([tabla, lista]) => [tabla, lista.map((f) => ({ ...f, creado_por_usuario_id: null }))])))
    const columnas = await db.$queryRawUnsafe(`SELECT table_name, data_type, is_nullable, column_default FROM information_schema.columns
      WHERE column_name = 'creado_por_usuario_id' AND table_name IN ('compras_comprobantes', 'compras_remitos') ORDER BY table_name`)
    assert.deepEqual(columnas, ['compras_comprobantes', 'compras_remitos'].map((table_name) => ({ table_name, data_type: 'uuid', is_nullable: 'YES', column_default: null })))

    const operador = await idDeUsuario('operador-a')
    for (const [cliente, numero, esperado] of [[enViejo, 800003, null], [enNuevo, 800004, operador]]) {
      // Cada versión recibe lo que envía su propio frontend: la anterior exigía usuario_id y usuario_nombre en el cuerpo.
      const operadorDelCuerpo = cliente === enViejo ? { usuario_id: 1, usuario_nombre: 'Operador' } : {}
      const comprobante = await cliente.pedir('POST', '/comprobantes/registrar', { cuerpo: await cuerpoManual(numero) })
      assert.equal(comprobante.status, 201, comprobante.texto)
      assert.equal((await db.compras_comprobantes.findFirst({ where: { numero_comprobante: numero } })).creado_por_usuario_id, esperado)
      const remito = await cliente.pedir('POST', '/remitos/registrar', { cuerpo: cuerpoRemito(numero, operadorDelCuerpo) })
      assert.equal(remito.status, 201, remito.texto)
      assert.equal((await db.compras_remitos.findUnique({ where: { id: remito.json.data.id } })).creado_por_usuario_id, esperado)
    }
    // El frontend nuevo ya no envía esos campos: contra el backend anterior se rechaza (el backend se actualiza antes que el frontend).
    for (const [ruta, cuerpo] of [['/comprobantes/registrar', await cuerpoManual(800005, { usuario_id: undefined, usuario_nombre: undefined })], ['/remitos/registrar', cuerpoRemito(802)]]) {
      const rechazo = await enViejo.pedir('POST', ruta, { cuerpo })
      assert.equal(rechazo.status, 400, `${ruta}: ${rechazo.status} ${rechazo.texto}`)
    }
    // La versión nueva sigue reconociendo la fila histórica.
    const repetido = await enNuevo.pedir('POST', '/remitos/registrar', { cuerpo: cuerpoRemito(800) })
    assert.equal(repetido.status, 409, repetido.texto)
  } finally {
    for (const puerto of entorno.puertosBackend) await entorno.detenerBackend(puerto)
    await entorno.global.sesEmpresa.update({ where: { id: entorno.empresas.a.id }, data: { postgresDatabase: 'ses_e2e8_a' } })
    await db?.$disconnect()
    await entorno.borrarBase(BASE)
    try { rmdirSync(enlace) } catch { /* no se llegó a crear */ } // quita sólo el enlace, nunca su contenido
    rmSync(anterior, { recursive: true, force: true })
  }
})
