import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'
import express from 'express'

import { PrismaClient as PrismaGlobal } from '../generated/prisma-global/index.js'
import { listarComprobantes, obtenerActo, obtenerAplicaciones, obtenerPago } from '../src/controllers/comprobantes.controller.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { crearResolverContextoEmpresa } from '../src/middleware/resolverContextoEmpresa.js'
import { crearResolverPrismaEmpresa } from '../src/middleware/resolverPrismaEmpresa.js'
import comprobantesRouter from '../src/routes/comprobantes.routes.js'
import { consultarActo } from '../src/services/aplicacionesConsultaService.js'
import { buscarProveedoresCuentaCorriente, obtenerComposicionSaldos, obtenerHistorialCuentaCorriente } from '../src/controllers/proveedores.controller.js'
import proveedoresRouter from '../src/routes/proveedores.routes.js'
import { consultarDetallePago } from '../src/services/detallePagoService.js'
import { consultarListadoComprobantes } from '../src/services/listadoComprobantesService.js'
import { crearServicioAplicacionNotasCredito } from '../src/services/aplicacionNotasCreditoService.js'
import { crearServicioOrdenesPago } from '../src/services/ordenesPagoService.js'
import { crearServicioTesoreria } from '../src/services/tesoreriaAdministracionService.js'
import { crearServicioMovimientosTesoreria } from '../src/services/tesoreriaMovimientosService.js'

// Órdenes de Pago y anticipos en Comprobantes (documento 14, sección 29) sobre PostgreSQL REAL, con migrate deploy y los circuitos reales.
// Requiere SES_ORDENPAGO_PG_REAL=1, DATABASE_URL con permiso CREATE DATABASE y el cliente global generado:
//   $env:SES_ORDENPAGO_PG_REAL='1'; node --env-file=.env --test tests/consultaPagos.test.mjs
// Crea y destruye SÓLO las bases descartables ses_consulta_pagos_*.

const HABILITADO = process.env.SES_ORDENPAGO_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const RAIZ = join(import.meta.dirname, '..')
const PRISMA = join(RAIZ, 'prisma')
const BASES = { a: 'ses_consulta_pagos_a', b: 'ses_consulta_pagos_b', global: 'ses_consulta_pagos_global' }
const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })
const pg = (nombre, fn) => test(nombre, { skip: HABILITADO ? false : 'requiere SES_ORDENPAGO_PG_REAL=1 y DATABASE_URL', timeout: 120_000 }, fn)

const dia = (fecha) => new Date(`${fecha}T00:00:00Z`)
let admin, global, db, dbB, ordenes, fondos, servidor, url
const u = {}
const d = {}

const prisma = (argumentos, variables) => {
  const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js'), ...argumentos], { env: { ...process.env, ...variables }, encoding: 'utf8' })
  assert.equal(r.status, 0, `${r.stdout} ${r.stderr}`)
}
const ctx = () => ({ usuarioId: u.ana.id, empresaId: u.ana.empresaId })
const listar = (query = {}, base = db) => consultarListadoComprobantes(base, query)
const detalle = (id, base = db) => consultarDetallePago(base, String(id), { empresaId: u.ana.empresaId, global })
const clave = (fila) => `${fila.tipo} ${fila.numero_comprobante}`

const sembrar = async () => {
  const tipo = async (prefijo) => (await db.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: { startsWith: prefijo } } })).id
  const [factura, nota] = [await tipo('FacCmp_'), await tipo('NCCmp_')]
  await db.compras_formularios.create({ data: { comprobante_tipo_id: await tipo('OrdPago'), prefijo_nro: 3, puesto_emision_id: null } })
  d.proveedor = (await db.compras_proveedores.create({ data: { razon_social: 'Proveedor Uno', cuit: '30-11111111-9' } })).id
  d.otro = (await db.compras_proveedores.create({ data: { razon_social: 'Otro % SA', cuit: '20222222223' } })).id
  let numero = 0
  const comprobante = (total, fecha, comprobanteTipo = factura, proveedor = d.proveedor) => db.compras_comprobantes.create({ data: {
    proveedor_id: proveedor, comprobante_tipo_id: comprobanteTipo, punto_venta: 1, numero_comprobante: ++numero, fecha: dia(fecha), total, saldo: total, usuario_id: 1,
  } })

  const administracion = crearServicioTesoreria({ usuarios: global })
  const tesoreriaId = (await db.compras_tesorerias.create({
    data: { nombre: 'Central', responsable_usuario_id: u.ana.id, operadores: { create: { usuario_id: u.ana.id } } },
  })).id
  const cuenta = async (nombre, tipoCuenta) => {
    const { id } = await administracion.crearCuenta(db, tesoreriaId, { nombre, tipo: tipoCuenta })
    await fondos.registrarApertura(db, id, { operacionId: randomUUID(), saldo: '5000', fecha: '2026-03-01' }, ctx())
    return id
  }
  const caja = await cuenta('Caja', 'CAJA')
  const banco = await cuenta('Banco', 'BANCO')
  const fila = (tipoFila, documento, importe, saldo = importe) => ({ tipo: tipoFila, id: documento.id, importe, saldo })
  const egreso = (extra) => ({ operacionId: randomUUID(), proveedorId: d.proveedor, tesoreriaId, cuentaId: caja, medio: 'EFECTIVO', ...extra })

  // Orden conjunta: un crédito fiscal y dos medios.
  d.factura = await comprobante('300', '2026-03-02')
  d.nota = await comprobante('100', '2026-03-03', nota)
  d.conjunta = (await ordenes.confirmarConjunta(db, {
    operacionId: randomUUID(), proveedorId: d.proveedor, tesoreriaId, fecha: '2026-03-10',
    debitos: [fila('FACTURA', d.factura, '300')], creditos: [fila('NOTA_CREDITO', d.nota, '100')],
    medios: [{ medio: 'TRANSFERENCIA', cuentaId: banco, importe: '120', referencia: 'TRF-9' }, { medio: 'EFECTIVO', cuentaId: caja, importe: '80' }],
  }, ctx())).ordenPago

  // Anticipo aplicado en parte, con una aplicación revertida en su historial.
  d.debito = await comprobante('200', '2026-03-04')
  d.anticipo = (await ordenes.emitirAnticipo(db, egreso({ importe: '150', fecha: '2026-03-11' }), ctx())).ordenPago
  const aplicar = (importe) => ordenes.aplicar(db, d.anticipo.id, { operacionId: randomUUID(), facturaId: d.debito.id, importe, fecha: '2026-03-12' }, ctx())
  const revertida = await aplicar('40')
  await ordenes.revertirAplicacion(db, revertida.aplicacion.id, { operacionId: randomUUID(), fecha: '2026-03-12', motivo: 'mal imputada' }, ctx())
  await aplicar('60.50')

  // Orden directa anulada.
  d.anulada = (await ordenes.confirmar(db, egreso({ facturaId: (await comprobante('90', '2026-03-05')).id, importe: '90', fecha: '2026-03-13' }), ctx())).ordenPago
  await ordenes.anular(db, d.anulada.id, { operacionId: randomUUID(), fecha: '2026-03-14', motivo: 'devolvió el dinero', tipo: 'DEVOLUCION_RECIBIDA' }, ctx())

  // Aplicación con neto cero: no crea orden.
  const saldada = await comprobante('25', '2026-03-06')
  d.saldada = saldada
  d.notaNeto = await comprobante('25', '2026-03-06', nota)
  d.neto = randomUUID()
  await ordenes.confirmarConjunta(db, {
    operacionId: d.neto, proveedorId: d.proveedor, fecha: '2026-03-15',
    debitos: [fila('FACTURA', saldada, '25')], creditos: [fila('NOTA_CREDITO', d.notaNeto, '25')],
  }, ctx())

  // Pago anterior sin estado y una factura de otro proveedor con la misma fecha que la orden conjunta.
  d.historico = await db.compras_pagos.create({ data: { proveedor_id: d.proveedor, importe_total: '999', fecha: dia('2026-03-20'), usuario_id: 1 } })
  await comprobante('10', '2026-03-10', factura, d.otro)
}

before(async () => {
  if (!HABILITADO) return
  admin = clienteDe('postgres')
  for (const base of Object.values(BASES)) {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`)
  }
  for (const base of [BASES.a, BASES.b]) prisma(['migrate', 'deploy', '--schema', join(PRISMA, 'schema.prisma')], { DATABASE_URL: urlDe(base) })
  prisma(['migrate', 'deploy', '--schema', join(PRISMA, 'global', 'schema.prisma')], { SES_GLOBAL_DATABASE_URL: urlDe(BASES.global) })
  db = clienteDe(BASES.a); dbB = clienteDe(BASES.b)
  global = new PrismaGlobal({ datasources: { db: { url: urlDe(BASES.global) } } })
  ordenes = crearServicioOrdenesPago({ usuarios: global })
  fondos = crearServicioMovimientosTesoreria({ usuarios: global })
  for (const [login, base, cuit] of [['ana', BASES.a, '30000000001'], ['lectora', BASES.a, null], ['bruno', BASES.b, '30000000002']]) {
    const empresaId = cuit
      ? (await global.sesEmpresa.create({ data: { razonSocial: base, cuit, postgresDatabase: base, windevApiUrl: 'http://windev.invalid' } })).id
      : u.ana.empresaId
    u[login] = await global.sesUsuario.create({ data: { login, rol: 'USUARIO', empresaId, apellido: login } })
  }
  await ordenes.asignarPermisos(db, u.ana.id, { confeccionar: true, ejecutar: true }, u.ana.empresaId)
  await sembrar()

  // Mismos controladores y orden de rutas que la aplicación; la sesión se simula y la empresa sale de ses_global.
  const app = express()
  const router = express.Router()
  router.use(
    (req, res, next) => { const q = u[req.headers['x-usuario']]; req.auth = { usuarioId: q.id, empresaId: q.empresaId, rol: q.rol, sesionId: 'sesion-' + q.id }; next() },
    crearResolverContextoEmpresa({ db: global, env: {} }),
    crearResolverPrismaEmpresa({ obtenerPrisma: (base) => (base === BASES.a ? db : dbB) }),
  )
  router.get('/', listarComprobantes)
  router.get('/cc/buscar', buscarProveedoresCuentaCorriente)
  router.get('/cc/:id/composicion', obtenerComposicionSaldos)
  router.get('/cc/:id/historial', obtenerHistorialCuentaCorriente)
  router.get('/pagos/:id', obtenerPago)
  router.get('/actos/:id', obtenerActo)
  router.get('/:id/aplicaciones', obtenerAplicaciones)
  app.use('/api/comprobantes', router)
  app.use(errorHandler)
  await new Promise((resolve) => { servidor = app.listen(0, '127.0.0.1', resolve) })
  url = `http://127.0.0.1:${servidor.address().port}/api/comprobantes`
})

after(async () => {
  if (!HABILITADO) return
  servidor?.close()
  await Promise.all([db, dbB, global].map((c) => c?.$disconnect()))
  for (const base of Object.values(BASES)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
  await admin.$disconnect()
})

test('la ruta del detalle de pago está en el router de Comprobantes, detrás de su autenticación y sin permisos propios', () => {
  const ruta = comprobantesRouter.stack.find((capa) => capa.route?.path === '/pagos/:id')
  assert.equal(ruta.route.methods.get, true)
  assert.deepEqual(ruta.route.stack.map((capa) => capa.handle), [obtenerPago])
  for (const [camino, controlador] of [['/actos/:id', obtenerActo], ['/:id/aplicaciones', obtenerAplicaciones]]) {
    const capa = comprobantesRouter.stack.find((c) => c.route?.path === camino)
    assert.deepEqual([capa.route.methods.get, capa.route.stack.map((c) => c.handle)], [true, [controlador]])
  }
})

const ESPERADO = ['Orden de Pago 3', 'Anticipo 2', 'Orden de Pago 1', 'Factura', 'Factura', 'Nota', 'Factura', 'Factura', 'Nota', 'Factura']

pg('lista combinada: orden por fecha, recuento global al paginar, sin neto cero ni pagos sin estado', async () => {
  const r = await listar({ por_pagina: '50' })
  assert.equal(r.paginacion.total, ESPERADO.length)
  assert.deepEqual(r.data.slice(0, 2).map(clave), ['Orden de Pago 3', 'Anticipo 2'])
  assert.deepEqual(r.data.filter((f) => f.origen === 'pago').map((f) => [f.tipo, f.total, f.anulado]),
    [['Orden de Pago', '90', true], ['Anticipo', '150', false], ['Orden de Pago', '200', false]])
  assert.deepEqual(r.data.map((f) => f.fecha), [...r.data.map((f) => f.fecha)].sort().reverse())
  assert.equal(r.data.filter((f) => f.id === d.historico.id && f.total === '999').length, 0)

  for (const orden of ['emision', 'registracion', 'tipo', 'numero', 'proveedor', 'total']) {
    const completa = (await listar({ orden, por_pagina: '50' })).data.map((f) => `${f.origen}:${f.id}`)
    const primera = await listar({ orden })
    assert.deepEqual(primera.paginacion, { pagina: 1, por_pagina: 10, total: 10, total_paginas: 1 })
    assert.deepEqual(primera.data.map((f) => `${f.origen}:${f.id}`), completa.slice(0, 10), orden)
  }
  assert.equal((await listar({ orden: 'total' })).data[0].total, '300')
})

pg('paginación sobre las dos fuentes: cada fila una sola vez y en el orden global', async () => {
  // Con diez filas por página hacen falta más registros: otra base con las dos fuentes intercaladas por fecha.
  const tipo = (await dbB.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: { startsWith: 'FacCmp_' } } })).id
  const { id: proveedor } = await dbB.compras_proveedores.create({ data: { razon_social: 'B' } })
  for (let n = 1; n <= 12; n += 1) {
    await dbB.compras_comprobantes.create({ data: {
      proveedor_id: proveedor, comprobante_tipo_id: tipo, punto_venta: 1, numero_comprobante: n, fecha: dia(`2026-04-${String(2 * n).padStart(2, '0')}`), total: n, usuario_id: 1,
    } })
  }
  const completa = (await listar({ por_pagina: '25' }, dbB)).data.map((f) => f.numero_comprobante)
  const paginas = [await listar({}, dbB), await listar({ pagina: '2' }, dbB)]
  assert.deepEqual(paginas.map((p) => [p.paginacion.total, p.paginacion.total_paginas, p.data.length]), [[12, 2, 10], [12, 2, 2]])
  assert.deepEqual(paginas.flatMap((p) => p.data.map((f) => f.numero_comprobante)), completa)

})

pg('filtros combinados de fecha, proveedor, tipo y número', async () => {
  const claves = async (query) => (await listar({ por_pagina: '50', ...query })).data.map(clave)
  assert.deepEqual(await claves({ tipo_id: 'orden_pago' }), ['Orden de Pago 3', 'Orden de Pago 1'])
  assert.deepEqual(await claves({ tipo_id: 'anticipo' }), ['Anticipo 2'])
  assert.deepEqual(await claves({ tipo_id: 'orden_pago', desde: '2026-03-10', hasta: '2026-03-10', proveedor: 'uno', numero: '3-1' }), ['Orden de Pago 1'])
  assert.deepEqual(await claves({ tipo_id: 'orden_pago', numero: '2' }), [])
  assert.equal((await claves({ desde: '2026-03-10', hasta: '2026-03-10' })).length, 2)
  assert.equal((await claves({ proveedor: '30111111119', desde: '2026-03-10', hasta: '2026-03-10' }))[0], 'Orden de Pago 1')
  assert.equal((await claves({ proveedor: '%' })).length, 1, 'el comodín se busca como texto')
  assert.equal((await claves({ proveedor: 'uno', numero: '00001-00000001' })).length, 1)
  const tipoFactura = String(d.factura.comprobante_tipo_id)
  assert.ok((await listar({ tipo_id: tipoFactura })).data.every((f) => f.origen === 'comprobante'))
})

pg('detalle de una orden conjunta: aplicaciones por operación, medios, cuentas y egresos vinculados', async () => {
  const p = await detalle(d.conjunta.id)
  assert.deepEqual([p.anticipo, p.estado, p.importe, p.disponible, p.punto_venta, p.numero_comprobante], [false, 'EJECUTADA', '200', null, 3, 1])
  assert.deepEqual([p.proveedor.razon_social, p.tesoreria, p.operador], ['Proveedor Uno', 'Central', 'ana'])
  assert.deepEqual(p.medios.map((m) => [m.medio, m.cuenta, m.importe, m.referencia]), [['TRANSFERENCIA', 'Banco', '120', 'TRF-9'], ['EFECTIVO', 'Caja', '80', null]])
  assert.deepEqual(p.aplicaciones.map((a) => [a.credito.tipo_codigo.split('_')[0], a.importe]), [['NCCmp', '100'], ['OrdPago', '200']])
  assert.deepEqual(p.movimientos.map((m) => [m.clase, m.sentido, m.cuenta, m.importe]), [['EGRESO', 'SALIDA', 'Banco', '120'], ['EGRESO', 'SALIDA', 'Caja', '80']])
  assert.equal(p.anulacion, null)
})

pg('detalle de anticipo: original, disponible e historial con su reversión', async () => {
  const p = await detalle(d.anticipo.id)
  assert.deepEqual([p.anticipo, p.importe, p.disponible], [true, '150', '89.5'])
  assert.deepEqual(p.aplicaciones.map((a) => [a.importe, a.reversion?.motivo ?? null, a.reversion?.usuario ?? null]),
    [['40', 'mal imputada', 'ana'], ['60.5', null, null]])
})

pg('detalle de una orden anulada: conserva los datos originales y muestra la anulación', async () => {
  const p = await detalle(d.anulada.id)
  assert.deepEqual([p.estado, p.importe, p.medios.length, p.aplicaciones.length], ['ANULADA', '90', 1, 1])
  assert.deepEqual(p.anulacion, { tipo: 'DEVOLUCION_RECIBIDA', fecha: '2026-03-14', motivo: 'devolvió el dinero', usuario: 'ana' })
  assert.deepEqual(p.movimientos.map((m) => m.clase), ['EGRESO', 'REVERSION'])
})

pg('lectura sin permisos operativos, IDs coincidentes, aislamiento entre empresas y sin escrituras', async () => {
  const pedir = async (quien, ruta) => {
    const r = await fetch(`${url}${ruta}`, { headers: { 'x-usuario': quien } })
    return { status: r.status, ...(await r.json()) }
  }
  const contar = async () => [await db.compras_pagos.count(), await db.compras_cc_aplicaciones.count(), await db.compras_tesoreria_movimientos.count()]
  const antes = await contar()
  assert.equal(await db.compras_ordenes_pago_permisos.count({ where: { usuario_id: u.lectora.id } }), 0)
  assert.equal((await pedir('lectora', '?por_pagina=50')).paginacion.total, 10)
  const orden = await pedir('lectora', `/pagos/${d.conjunta.id}`)
  assert.equal(orden.status, 200)
  assert.equal(orden.data.medios.length, 2)
  assert.deepEqual(orden.data.alcance, { sesionId: 'sesion-' + u.lectora.id, empresaId: u.lectora.empresaId, usuarioId: u.lectora.id })

  // El mismo ID existe en comprobantes y en pagos: cada origen abre lo suyo.
  assert.ok(await db.compras_comprobantes.findUnique({ where: { id: d.conjunta.id } }))
  const filas = (await pedir('lectora', '?por_pagina=50')).data.filter((f) => f.id === d.conjunta.id)
  assert.deepEqual(filas.map((f) => f.origen).sort(), ['comprobante', 'pago'])

  // La otra empresa no ve los pagos, aunque pida el mismo ID.
  assert.equal((await pedir('bruno', `/pagos/${d.conjunta.id}`)).status, 404)
  assert.equal((await pedir('bruno', '?tipo_id=orden_pago')).paginacion.total, 0)
  assert.equal((await pedir('lectora', `/pagos/${d.historico.id}`)).status, 404)
  assert.equal((await pedir('lectora', '/pagos/abc')).status, 400)
  assert.deepEqual(await contar(), antes)
})

// Al final porque agrega filas: con diez por página las dos fuentes se reparten entre dos páginas.
pg('paginación con las dos fuentes mezcladas: cada fila una sola vez, en el orden global', async () => {
  const tipo = d.factura.comprobante_tipo_id
  for (let n = 1; n <= 5; n += 1) {
    await db.compras_comprobantes.create({ data: {
      proveedor_id: d.proveedor, comprobante_tipo_id: tipo, punto_venta: 2, numero_comprobante: n, fecha: dia(`2026-03-${8 + n}`.replace(/-(\d)$/, '-0$1')), total: n, usuario_id: 1,
    } })
  }
  const claves = (r) => r.data.map((f) => `${f.origen}:${f.id}`)
  for (const orden of ['emision', 'registracion', 'tipo', 'numero', 'proveedor', 'total']) {
    const completa = claves(await listar({ orden, por_pagina: '25' }))
    const paginas = [await listar({ orden }), await listar({ orden, pagina: '2' })]
    assert.deepEqual(paginas.map((p) => [p.paginacion.total, p.data.length]), [[15, 10], [15, 5]], orden)
    assert.deepEqual(paginas.flatMap(claves), completa, orden)
    assert.equal(new Set(completa).size, 15, orden)
  }
})

pg('navegación entre comprobantes y actos: neto cero, orden, reversión, vínculo histórico y aislamiento', async () => {
  const tipoNota = d.nota.comprobante_tipo_id
  let numero = 100
  const crear = (total, fecha, comprobanteTipo = d.factura.comprobante_tipo_id) => db.compras_comprobantes.create({ data: {
    proveedor_id: d.proveedor, comprobante_tipo_id: comprobanteTipo, punto_venta: 1, numero_comprobante: ++numero, fecha: dia(fecha), total, saldo: total, usuario_id: 1,
  } })
  // Siembra propia, después de las pruebas del listado para no alterar sus recuentos.
  // Aplicación individual de una nota (servicio que se conserva), revertida; y un vínculo histórico sin identidad.
  const notas = crearServicioAplicacionNotasCredito({ usuarios: global })
  d.individual = await crear('40', '2026-03-07')
  d.notaIndividual = await crear('15', '2026-03-07', tipoNota)
  d.operacionIndividual = randomUUID()
  const hecha = await notas.aplicar(db, d.notaIndividual.id, {
    operacionId: d.operacionIndividual, facturaId: d.individual.id, importe: '15', saldoNota: '15', saldoFactura: '40', fecha: '2026-03-16',
  }, ctx())
  assert.equal((await notas.consultar(db, d.notaIndividual.id, ctx())).aplicaciones[0].revertible, true)
  await notas.revertir(db, d.notaIndividual.id, hecha.aplicacion.id, { operacionId: randomUUID(), fecha: '2026-03-17', motivo: 'factura equivocada' }, ctx())
  d.sinIdentidad = await crear('8', '2026-03-07')
  await db.compras_cc_aplicaciones.create({ data: {
    proveedor_id: d.proveedor, factura_id: d.sinIdentidad.id, nota_credito_id: d.notaIndividual.id, importe: '1', fecha: dia('2026-03-18'), usuario_id: 1,
  } })

  const pedir = async (ruta, quien = 'lectora') => {
    const r = await fetch(`${url}${ruta}`, { headers: { 'x-usuario': quien } })
    return { status: r.status, ...(await r.json()) }
  }
  const de = async (documento) => (await pedir(`/${documento.id}/aplicaciones`)).data
  const acto = { tipo: 'aplicacion', id: d.neto }

  // Los dos comprobantes del neto cero llevan al mismo acto.
  const [porFactura, porNota] = [await de(d.saldada), await de(d.notaNeto)]
  assert.deepEqual([porFactura.map((a) => a.acto), porNota.map((a) => a.acto)], [[acto], [acto]])
  assert.deepEqual([porFactura[0].credito.id, porFactura[0].debito.id], [d.notaNeto.id, d.saldada.id])
  const detalleActo = (await pedir(`/actos/${d.neto}`)).data
  assert.deepEqual([detalleActo.proveedor.razon_social, detalleActo.fecha, detalleActo.estado, detalleActo.importe, detalleActo.aplicaciones.length],
    ['Proveedor Uno', '2026-03-15', 'VIGENTE', '25', 1])
  assert.deepEqual(detalleActo.alcance, { sesionId: 'sesion-' + u.lectora.id, empresaId: u.lectora.empresaId, usuarioId: u.lectora.id })
  assert.deepEqual(Object.keys(detalleActo).sort(), ['accion', 'alcance', 'aplicaciones', 'estado', 'fecha', 'id', 'importe', 'proveedor'], 'sin resultado de idempotencia')
  assert.equal(detalleActo.accion, null, 'sin permisos el acto queda de sólo lectura')

  // Las aplicaciones de una orden conjunta, incluidas las de créditos, llevan a la orden; su operación no es un acto aparte.
  assert.deepEqual((await de(d.factura)).map((a) => a.acto), [{ tipo: 'orden', id: d.conjunta.id }, { tipo: 'orden', id: d.conjunta.id }])
  assert.deepEqual((await de(d.nota)).map((a) => a.acto), [{ tipo: 'orden', id: d.conjunta.id }])
  const { operacion_id: delaOrden } = await db.compras_pagos.findUnique({ where: { id: d.conjunta.id } })
  assert.equal((await pedir(`/actos/${delaOrden}`)).status, 404)

  // Anticipo: el pago identifica el crédito; cada aplicación tiene su propio acto, también la revertida.
  const delAnticipo = await de(d.debito)
  assert.deepEqual(delAnticipo.map((a) => [a.acto.tipo, a.credito.origen, a.credito.id, a.reversion?.motivo ?? null]),
    [['aplicacion', 'pago', d.anticipo.id, 'mal imputada'], ['aplicacion', 'pago', d.anticipo.id, null]])
  assert.notEqual(delAnticipo[0].acto.id, delAnticipo[1].acto.id)
  assert.deepEqual((await detalle(d.anticipo.id)).aplicaciones.map((a) => a.acto), delAnticipo.map((a) => a.acto))

  // Orden directa anterior: se conserva su vínculo.
  assert.deepEqual((await detalle(d.anulada.id)).aplicaciones.map((a) => a.acto), [{ tipo: 'orden', id: d.anulada.id }])

  // Aplicación individual revertida, y un vínculo sin identidad que no inventa acto.
  const historial = await de(d.notaIndividual)
  assert.deepEqual(historial.map((a) => a.acto), [{ tipo: 'aplicacion', id: d.operacionIndividual }, null])
  // Por el servicio, con la base global descartable: el controlador resuelve los nombres contra la global configurada.
  const individual = await consultarActo(db, d.operacionIndividual, { empresaId: u.ana.empresaId, global })
  assert.deepEqual([individual.estado, individual.importe, individual.aplicaciones[0].operador, individual.aplicaciones[0].reversion],
    ['REVERTIDO', '15', 'ana', { fecha: '2026-03-17', motivo: 'factura equivocada', usuario: 'ana' }])

  // La otra empresa no ve el acto ni el historial, aunque use los mismos identificadores.
  assert.equal((await pedir(`/actos/${d.neto}`, 'bruno')).status, 404)
  const ajeno = await pedir(`/${d.saldada.id}/aplicaciones`, 'bruno')
  assert.ok(ajeno.status === 404 || ajeno.data.length === 0)
  assert.equal((await pedir('/actos/abc')).status, 400)
})

pg('composición por HTTP: sin permisos operativos, anticipo con disponible y aislamiento entre empresas', async () => {
  for (const [camino, controlador] of [['/cuenta-corriente/buscar', buscarProveedoresCuentaCorriente], ['/:id/cuenta-corriente/composicion', obtenerComposicionSaldos], ['/:id/cuenta-corriente/historial', obtenerHistorialCuentaCorriente]]) {
    const capa = proveedoresRouter.stack.find((c) => c.route?.path === camino)
    assert.deepEqual([capa.route.methods.get, capa.route.stack.map((c) => c.handle)], [true, [controlador]])
  }
  const pedir = async (ruta, quien = 'lectora') => {
    const r = await fetch(`${url}${ruta}`, { headers: { 'x-usuario': quien } })
    return { status: r.status, ...(await r.json()) }
  }
  assert.equal(await db.compras_ordenes_pago_permisos.count({ where: { usuario_id: u.lectora.id } }), 0)
  const propia = await pedir(`/cc/${d.proveedor}/composicion`)
  assert.equal(propia.status, 200)
  const anticipo = propia.data.filas.find((f) => f.tipo === 'Anticipo')
  assert.deepEqual([anticipo.id, anticipo.importeOriginal, anticipo.haber, anticipo.detalle], [d.anticipo.id, '150.000000', '89.500000', true])
  assert.ok(!propia.data.filas.some((f) => f.tipo === 'Orden de Pago'), 'las órdenes saldadas o anuladas no figuran')

  // El mismo identificador es otro proveedor en la otra empresa: cada una ve sólo lo suyo.
  const ajena = (await pedir(`/cc/${d.proveedor}/composicion`, 'bruno')).data
  assert.equal(ajena.proveedor.razon_social, 'B')
  assert.ok(!ajena.filas.some((f) => f.tipo === 'Anticipo'))
  assert.equal((await pedir('/cc/999999/composicion', 'bruno')).status, 404)
  const historial = await pedir(`/cc/${d.proveedor}/historial`)
  assert.equal(historial.status, 200)
  assert.equal(historial.data.saldoCierre, propia.data.saldoGeneral)
  assert.ok(historial.data.filas.some((f) => f.tipo === 'Anticipo' && f.haber === '150.000000'))
  const otro = (await pedir(`/cc/${d.proveedor}/historial`, 'bruno')).data
  assert.equal(otro.proveedor.razon_social, 'B')
  assert.ok(!otro.filas.some((f) => f.tipo === 'Anticipo'))
  assert.equal((await pedir('/cc/999999/historial')).status, 404)
  for (const consulta of ['desde=2026-13-01', 'desde=2026-02-02&hasta=2026-02-01']) {
    assert.equal((await pedir(`/cc/${d.proveedor}/historial?${consulta}`)).status, 400, consulta)
  }
  assert.deepEqual((await pedir('/cc/buscar?q=Proveedor', 'bruno')).data, [])
  assert.deepEqual((await pedir('/cc/buscar?q=Proveedor')).data.map((p) => p.id), [d.proveedor])
  assert.equal((await pedir('/cc/abc/composicion')).status, 400)
  assert.equal((await pedir('/cc/buscar?q=a')).status, 400)
})

// Usa los registros sembrados y los deshace con la identidad que entrega cada detalle (documento 14, sección 29.7).
pg('acciones desde los detalles: disponibilidad, bloqueos, variaciones y ejecución con la identidad informada', async () => {
  const de = (usuario) => ({ usuarioId: usuario.id, empresaId: usuario.empresaId, global })
  const pago = (id, usuario = u.ana) => consultarDetallePago(db, String(id), de(usuario))
  const acto = (id, usuario = u.ana) => consultarActo(db, id, de(usuario))
  const variaciones = ({ documentos, cuentas }) => [
    documentos.map((x) => `${x.lado} ${x.documento.origen}:${x.documento.id} ${x.importe}`).sort(), cuentas.map((x) => `${x.cuenta} ${x.importe}`).sort(),
  ]
  const saldo = async (documento) => (await db.compras_comprobantes.findUnique({ where: { id: documento.id } })).saldo.toFixed(2)

  // Orden conjunta: se restituyen sus débitos y créditos, y cada cuenta original; la orden misma no recupera crédito.
  const conjunta = await pago(d.conjunta.id)
  assert.match(conjunta.confirmacionId, /^[0-9a-f-]{36}$/)
  assert.equal(conjunta.accion.bloqueo, null)
  assert.deepEqual(variaciones(conjunta.accion.restituciones), [
    [`credito comprobante:${d.nota.id} 100`, `debito comprobante:${d.factura.id} 300`], ['Banco 120', 'Caja 80'],
  ])

  // Anticipo aplicado: bloqueado, conservando el enlace al acto de su aplicación vigente.
  const anticipo = await pago(d.anticipo.id)
  assert.equal(anticipo.confirmacionId, null)
  assert.match(anticipo.accion.bloqueo, /aplicaciones vigentes/)
  assert.deepEqual(variaciones(anticipo.accion.restituciones), [[], ['Caja 150']])
  assert.equal(anticipo.aplicaciones.find((a) => !a.reversion).acto.tipo, 'aplicacion')
  assert.equal((await pago(d.anulada.id)).accion, null, 'una orden anulada no ofrece la acción')

  // Neto cero: sólo documentos.
  const neto = await acto(d.neto)
  assert.deepEqual(variaciones(neto.accion.restituciones), [[`credito comprobante:${d.notaNeto.id} 25`, `debito comprobante:${d.saldada.id} 25`], []])
  assert.equal((await acto(d.operacionIndividual)).accion, null, 'la aplicación individual conserva su circuito')

  // Sin permisos: sólo lectura. Con Confeccionar, sólo el acto sin dinero. Con Ejecutar pero sin autorización en la Tesorería, tampoco.
  assert.deepEqual([(await pago(d.conjunta.id, u.lectora)).accion, (await acto(d.neto, u.lectora)).accion], [null, null])
  await ordenes.asignarPermisos(db, u.lectora.id, { confeccionar: true, ejecutar: false }, u.ana.empresaId)
  assert.equal((await pago(d.conjunta.id, u.lectora)).accion, null)
  assert.equal((await acto(d.neto, u.lectora)).accion.bloqueo, null)
  await ordenes.asignarPermisos(db, u.lectora.id, { confeccionar: false, ejecutar: true }, u.ana.empresaId)
  assert.deepEqual([(await pago(d.conjunta.id, u.lectora)).accion, (await acto(d.neto, u.lectora)).accion], [null, null])
  await ordenes.asignarPermisos(db, u.lectora.id, { confeccionar: false, ejecutar: false }, u.ana.empresaId)

  const { id: tesoreriaId } = await db.compras_tesorerias.findFirst()
  await db.compras_tesorerias.update({ where: { id: tesoreriaId }, data: { responsable_usuario_id: null } })
  assert.match((await pago(d.conjunta.id)).accion.bloqueo, /responsable activo/)
  await db.compras_tesorerias.update({ where: { id: tesoreriaId }, data: { responsable_usuario_id: u.ana.id } })

  // Se ejecutan con lo que informa el detalle y los saldos vuelven según las variaciones anunciadas.
  const pedido = (extra = {}) => ({ operacionId: randomUUID(), fecha: '2026-03-20', motivo: 'desde el detalle', ...extra })
  await ordenes.anularConjunta(db, conjunta.confirmacionId, pedido({ tipo: 'REGISTRO_ERRONEO' }), ctx())
  assert.deepEqual([await saldo(d.factura), await saldo(d.nota)], ['300.00', '100.00'])
  const anulada = await pago(d.conjunta.id)
  assert.deepEqual([anulada.estado, anulada.accion, anulada.confirmacionId, anulada.numero_comprobante],
    ['ANULADA', null, conjunta.confirmacionId, conjunta.numero_comprobante])
  assert.deepEqual(anulada.movimientos.map((m) => m.clase), ['EGRESO', 'EGRESO', 'REVERSION', 'REVERSION'])

  await ordenes.anularConjunta(db, neto.id, pedido(), ctx())
  assert.deepEqual([await saldo(d.saldada), await saldo(d.notaNeto)], ['25.00', '25.00'])
  const revertido = await acto(d.neto)
  assert.deepEqual([revertido.estado, revertido.accion, revertido.aplicaciones[0].reversion.motivo], ['REVERTIDO', null, 'desde el detalle'])

  // El anticipo se libera desde el acto de origen y recién entonces se puede anular.
  const vigente = anticipo.aplicaciones.find((a) => !a.reversion)
  await ordenes.revertirAplicacion(db, vigente.id, { operacionId: randomUUID(), fecha: '2026-03-20', motivo: 'liberar' }, ctx())
  assert.equal((await pago(d.anticipo.id)).accion.bloqueo, null)
  await ordenes.anular(db, d.anticipo.id, pedido({ tipo: 'DEVOLUCION_RECIBIDA' }), ctx())
  assert.deepEqual([(await pago(d.anticipo.id)).disponible, (await pago(d.anticipo.id)).accion], ['0', null])
})
