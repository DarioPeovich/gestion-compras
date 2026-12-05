import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { familiaDeEjecucion } from '../src/services/laboratorio2HidratacionService.js'
import { crearEjecucionesEconomicasOperativasRepositorioPg } from '../src/services/ejecucionesEconomicasOperativasRepositorioPg.js'
import { crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import { FAMILIA_FISCAL_AUTONOMA_SIN_PACK, crearLaboratorio2Service } from '../src/services/laboratorio2Service.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { crearReservaTrabajoDocumentoService } from '../src/services/reservaTrabajoDocumentoService.js'
import { DOCUMENTO_ID, PDF_FACTURA_SHA256, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// Etapa 3 de la consolidación de persistencia operativa (docs/01-Backend/11-…): ejecuciones económicas operativas en PostgreSQL REAL con reservas reales
// (advisory lock, `tx`) y OpenAI simulado (nunca se consulta a la IA real). Opt-in:
//   $env:SES_PARAMETROS_PG_REAL='1'; node --env-file=.env --test tests/persistenciaOperativaEjecucionesPostgresReal.test.mjs
// Crean y destruyen SÓLO dos bases descartables (ses_ejecuciones_op_a y ses_ejecuciones_op_b); nunca tocan compras_dev, compras_e2e ni otra base.

const HABILITADO = process.env.SES_PARAMETROS_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const RAIZ = join(import.meta.dirname, '..')
const BASES = Object.freeze({ a: 'ses_ejecuciones_op_a', b: 'ses_ejecuciones_op_b' })
const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })
const pg = (nombre, fn) => test(nombre, { skip: !HABILITADO && 'requiere SES_PARAMETROS_PG_REAL=1 y DATABASE_URL' }, fn)

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const USUARIO = '99999999-9999-4999-8999-999999999999'
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const REQUERIDOS = [2, 3, 4, 5, 6]

let admin
let dirResultados
const dbs = {}

const migrar = (nombre) => {
  const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'deploy', '--schema', join(RAIZ, 'prisma', 'schema.prisma')], {
    cwd: RAIZ, env: { ...process.env, DATABASE_URL: urlDe(nombre) }, encoding: 'utf8',
  })
  assert.equal(r.status, 0, `migrate deploy sobre ${nombre} falló: ${(r.stdout ?? '').slice(-600)} ${(r.stderr ?? '').slice(-600)}`)
}

const sembrar = async (db) => {
  // El proveedor SES de la factura de prueba (id 7, el de contextoFactura) debe existir para que la hidratación pueda resolver la identidad.
  await db.compras_proveedores.create({ data: { id: 7, hfsql_proveedores_id: 555, razon_social: 'Proveedor de prueba' } })
  return db.compras_documentos.create({
    data: { id: DOCUMENTO_ID, clase: 'COMPROBANTE_COMPRAS', origen: 'PDF_SUBIDO', pdf_storage_key: `pruebas/${DOCUMENTO_ID}.pdf`, pdf_nombre_original: 'f.pdf', pdf_size_bytes: 1n, pdf_sha256: PDF_FACTURA_SHA256, pdf_page_count: 1, creado_por_usuario_id: USUARIO },
  })
}

before(async () => {
  if (!HABILITADO) return
  admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
  for (const nombre of Object.values(BASES)) {
    assert.match(nombre, /^ses_ejecuciones_op_[ab]$/)
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${nombre}"`)
    migrar(nombre)
  }
  dbs.a = clienteDe(BASES.a)
  dbs.b = clienteDe(BASES.b)
  dirResultados = mkdtempSync(join(tmpdir(), 'ses-ejecuciones-op-'))
  process.env.SES_LAB_RESULTADOS_DIR = dirResultados
  await sembrar(dbs.a)
  await sembrar(dbs.b)
})

after(async () => {
  if (!HABILITADO) return
  await Promise.all(Object.values(dbs).map((db) => db.$disconnect()))
  for (const nombre of Object.values(BASES)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
  await admin.$disconnect()
  rmSync(dirResultados, { recursive: true, force: true })
})

const base = (db) => ({ db, id: DOCUMENTO_ID, empresaId: EMPRESA, windevApiUrl: 'http://windev.test' })

const cero = { importe: '0', origen: 'INFERIDO' }
const fiscalLinea = { iva: { alicuota: '21', base: '10.00', importe: '2.10', origen: 'OBSERVADO' }, iclItc: cero, idc: cero, otroImpuestoInterno: cero, evidencia: 'x' }
const renglonRespuesta = (numeroLinea, extra = {}) => ({
  numeroLinea, tipoRenglon: 'ARTICULO', articuloSesId: ARTICULOS[numeroLinea], cantidadFisica: '10', costoUnitarioFisico: '1.00', netoLinea: '10.00', impuestoInterno: '0',
  importesDocumentales: [], explicacion: 'x', incertidumbres: [], fiscalLinea, alternativasCantidad: null, ...extra,
})
const ALTERNATIVAS = [
  { interpretacion: 'UNIDADES_FISICAS', cantidadFisica: '10', costoUnitarioFisico: '1.00', explicacion: 'unidades' },
  { interpretacion: 'PACKS', cantidadFisica: '60', costoUnitarioFisico: '0.1666', explicacion: 'packs de 6' },
]
const conceptoPie = (ordenAparicion) => ({
  ordenAparicion, etiqueta: 'concepto', clase: 'SUBTOTAL', alicuota: null, base: null, importe: null, origenImporte: 'INCIERTO', tratamiento: 'NO_REGISTRAR',
  relacionConRenglones: 'SIN_RELACION', importeEnRenglones: null, evidencia: 'x',
})
const respuestaValida = ({ alternativasEn = [] } = {}) => ({
  version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1,
  renglones: [
    renglonRespuesta(1, { tipoRenglon: 'CONCEPTO_COMERCIAL', articuloSesId: null }),
    ...REQUERIDOS.map((numeroLinea) => renglonRespuesta(numeroLinea, alternativasEn.includes(numeroLinea) ? { alternativasCantidad: ALTERNATIVAS } : {})),
  ],
  pieFiscal: { totalImpreso: '60.50', origenTotal: 'OBSERVADO', conceptos: [1, 2, 3, 4, 5, 6].map(conceptoPie), incertidumbres: [] },
  observaciones: [],
  resultadoFiscal: {
    netos: { gravado: '50.00', noGravado: null, exento: null, sumaNetosRenglones: '50.00', origen: 'OBSERVADO' },
    ivaPorAlicuota: [{ alicuota: '21', base: '50.00', importe: '10.50', origen: 'OBSERVADO', evidencia: 'pie' }],
    impuestosInternos: { iclItc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, idc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, otros: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' } },
    percepciones: [],
    total: { importe: '60.50', origen: 'OBSERVADO' },
    representacionesRepetidas: [], conciliacion: { totalComponentes: '60.50', diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
  },
})


// `crear` controla la respuesta de Terra; `alResponder` corre dentro de la espera a Terra (consulta el estado real de la base en ese instante).
const armar = (db, { crear = async () => respuestaValida(), alResponder = async () => {}, ejecucionesOperativas } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-etapa3-pg-'))
  const contextoService = { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: async () => pdfFactura() }
  const presentaciones = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => dir, ahora: () => new Date('2026-11-12T12:00:00.000Z') })
  const interpretacion = crearLaboratorioIaInterpretacionService({
    contextoService,
    crearCliente: () => { throw new Error('no debe consultar a la IA') },
    obtenerConfig: () => { throw new Error('sin configuración') },
    fetchImpl: async (url) => ({ ok: true, json: async () => [{ ...fichaWinDev(Number(String(url).split('/').pop())), pack_compra: 12, precio_costo: 100, precio_costo_proveedor: 666666.66 }] }),
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir }),
  })
  const estadoTerra = { llamadas: 0 }
  const cliente = {
    responses: {
      create: async () => {
        estadoTerra.llamadas += 1
        await alResponder()
        const json = await crear()
        return { id: 'resp_sintetica', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }, output_text: JSON.stringify(json) }
      },
    },
    cerrar: async () => {},
  }
  const reservas = crearReservaTrabajoDocumentoService()
  const servicio = crearLaboratorio2Service({
    contextoService, presentacionesService: presentaciones, interpretacionService: interpretacion, crearCliente: () => cliente,
    obtenerConfig: () => ({ apiKey: 'clave-sintetica' }), guardaIA: { ejecutar: async (_ctx, accion) => accion() }, registrarIA: () => {},
    consultaHabilitada: () => false, consultaOperativaHabilitada: () => true, cargarDatosOcr: async () => null, precios: () => null,
    modosDocumentales: crearModoDocumentalStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') }),
    reservas,
    ...(ejecucionesOperativas == null ? {} : { ejecucionesOperativas }),
  })
  return { servicio, presentaciones, reservas, estadoTerra, dir, db }
}
const guardarArticulos = async (ctx) => {
  for (const numeroLinea of REQUERIDOS) {
    await ctx.presentaciones.guardar({
      ...base(ctx.db), numeroLinea,
      cuerpo: { articuloSesId: ARTICULOS[numeroLinea], origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null, packCompraConfirmadoRevision: null },
    })
  }
}
const limpiar = async (db) => {
  await db.$executeRawUnsafe('DELETE FROM compras_ejecuciones_economicas_operativas')
  await db.$executeRawUnsafe('DELETE FROM compras_reservas_documento')
}
const preparar = async (db, opciones) => {
  await limpiar(db)
  const ctx = armar(db, opciones)
  await guardarArticulos(ctx)
  const reserva = await ctx.reservas.adquirir({ db, empresaId: EMPRESA, documentoId: DOCUMENTO_ID, usuarioId: USUARIO, login: 'ana', instanciaId: 'pestana_ana_1' })
  return { ctx, reserva: { token: reserva.token, instanciaId: reserva.instanciaId } }
}
const consultar = ({ ctx }, reserva) => ctx.servicio.consultar({ ...base(ctx.db), cuerpo: { familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK }, usuarioId: USUARIO, reserva, operativa: true })
const estados = async (db) => (await db.compras_ejecuciones_economicas_operativas.findMany({ orderBy: { created_at: 'asc' } })).map(({ estado }) => estado)
const sinArchivos = () => readdirSync(dirResultados).length === 0

pg('ciclo real: la INICIADA ya está confirmada y visible desde otra conexión, y no hay NINGUNA transacción abierta mientras se espera a Terra; el resultado queda COMPLETADA', async () => {
  const observado = {}
  const e = await preparar(dbs.a, {
    alResponder: async () => {
      observado.filas = await dbs.a.$queryRawUnsafe('SELECT estado FROM compras_ejecuciones_economicas_operativas')
      observado.abiertas = Number((await dbs.a.$queryRawUnsafe("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND state LIKE 'idle in transaction%'"))[0].n)
    },
  })
  const resultado = await consultar(e, e.reserva)
  assert.deepEqual(observado.filas, [{ estado: 'INICIADA' }])
  assert.equal(observado.abiertas, 0, 'ninguna transacción abierta mientras Terra responde')
  assert.equal(resultado.estado, 'COMPLETADA')
  assert.equal(resultado.guardada, true)
  const [fila] = await dbs.a.compras_ejecuciones_economicas_operativas.findMany()
  assert.equal(fila.estado, 'COMPLETADA')
  assert.equal(fila.familia, FAMILIA_FISCAL_AUTONOMA_SIN_PACK)
  assert.equal(fila.pdf_sha256, PDF_FACTURA_SHA256)
  assert.equal(fila.contenido_json.ejecucionId, resultado.ejecucionId)
  assert.equal(fila.contenido_json.respuestaOriginal.json.version, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1)
  assert.ok(fila.contenido_json.solicitud && fila.contenido_json.metricas && fila.contenido_json.entrada)
  assert.ok(sinArchivos(), 'ningún archivo de resultados')
})

pg('historial: dos consultas dejan dos filas COMPLETADA distintas; la vigente leída desde PostgreSQL es la más reciente', async () => {
  const e = await preparar(dbs.a)
  const primera = await consultar(e, e.reserva)
  const segunda = await consultar(e, e.reserva)
  assert.notEqual(primera.ejecucionId, segunda.ejecucionId)
  assert.deepEqual(await estados(dbs.a), ['COMPLETADA', 'COMPLETADA'])
  const fuente = await e.ctx.servicio.fuenteHidratacion({ db: dbs.a, id: DOCUMENTO_ID, empresaId: EMPRESA, familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK }).catch((error) => error)
  assert.equal(fuente.ejecucionId, segunda.ejecucionId, 'la vigente es la más reciente, leída de PostgreSQL')
})

pg('Terra falla: la ejecución queda FALLIDA con su error persistido', async () => {
  const e = await preparar(dbs.a, { crear: async () => { throw new Error('timeout de red') } })
  await assert.rejects(consultar(e, e.reserva))
  assert.deepEqual(await estados(dbs.a), ['FALLIDA'])
  const [fila] = await dbs.a.compras_ejecuciones_economicas_operativas.findMany()
  assert.ok(fila.contenido_json.error?.codigo)
})

pg('la reserva se pierde mientras Terra responde: el resultado se descarta, la ejecución queda INICIADA y nada se entrega', async () => {
  const e = await preparar(dbs.a, { alResponder: async () => { await dbs.a.$executeRawUnsafe('DELETE FROM compras_reservas_documento') } })
  await assert.rejects(consultar(e, e.reserva), (error) => error.code === 'LABO2_RESERVA_PERDIDA' && error.status === 409)
  assert.deepEqual(await estados(dbs.a), ['INICIADA'])
})

pg('sin reserva vigente al iniciar: no se crea nada y NO se consulta a Terra', async () => {
  const e = await preparar(dbs.a)
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_reservas_documento')
  await assert.rejects(consultar(e, e.reserva))
  assert.equal(e.ctx.estadoTerra.llamadas, 0)
  assert.deepEqual(await estados(dbs.a), [])
})

const instalarTrigger = async (db, evento, estadoExcluido) => {
  await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION ses_prueba_rechazar() RETURNS trigger AS $$ BEGIN IF NEW.estado = '${estadoExcluido}' THEN RAISE EXCEPTION 'rechazo de prueba'; END IF; RETURN NULL; END $$ LANGUAGE plpgsql`)
  await db.$executeRawUnsafe(`CREATE CONSTRAINT TRIGGER ses_prueba_rechazo AFTER ${evento} ON compras_ejecuciones_economicas_operativas DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ses_prueba_rechazar()`)
}
const quitarTrigger = (db) => db.$executeRawUnsafe('DROP TRIGGER IF EXISTS ses_prueba_rechazo ON compras_ejecuciones_economicas_operativas')

pg('el commit de la INICIADA se revierte (trigger diferido): no se consulta a Terra y no queda ninguna fila', async () => {
  const e = await preparar(dbs.b)
  await instalarTrigger(dbs.b, 'INSERT', 'INICIADA')
  try {
    await assert.rejects(consultar(e, e.reserva))
    assert.equal(e.ctx.estadoTerra.llamadas, 0)
    assert.deepEqual(await estados(dbs.b), [])
  } finally { await quitarTrigger(dbs.b) }
})

pg('el commit del RESULTADO se revierte (trigger diferido, anomalía de Prisma 5.22): no se entrega como completo; la ejecución no queda COMPLETADA', async () => {
  const e = await preparar(dbs.b)
  await instalarTrigger(dbs.b, 'UPDATE', 'COMPLETADA')
  try {
    await assert.rejects(consultar(e, e.reserva))
    assert.equal(e.ctx.estadoTerra.llamadas, 1)
    const finales = await estados(dbs.b)
    assert.ok(!finales.includes('COMPLETADA'), `estados: ${finales}`)
    assert.ok(sinArchivos())
  } finally { await quitarTrigger(dbs.b) }
})

pg('REGRESIÓN: COMPLETADA confirmada y falla SÓLO la relectura posterior: error al llamador y la fila COMPLETADA queda intacta (no se pisa con FALLIDA)', async () => {
  const real = crearEjecucionesEconomicasOperativasRepositorioPg({ familiaDeEjecucion, esFamiliaOperativa: (familia) => familia === FAMILIA_FISCAL_AUTONOMA_SIN_PACK })
  let completada = false
  // Repositorio REAL sobre PostgreSQL; sólo la relectura posterior a la COMPLETADA confirmada falla.
  const repo = {
    ...real,
    actualizar: async (datos) => { const r = await real.actualizar(datos); if (r.estado === 'COMPLETADA') completada = true; return r },
    obtener: async (datos) => { if (completada) throw new Error('fallo de lectura posterior al commit'); return real.obtener(datos) },
  }
  const e = await preparar(dbs.a, { ejecucionesOperativas: repo })
  await assert.rejects(consultar(e, e.reserva), (error) => error.code === 'LABO2_RESULTADO_NO_PERSISTIDO')
  const [fila] = await dbs.a.compras_ejecuciones_economicas_operativas.findMany()
  assert.equal(fila.estado, 'COMPLETADA')
  assert.equal(fila.contenido_json.respuestaOriginal.json.version, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1)
  assert.ok(fila.contenido_json.metricas && fila.contenido_json.respuestaProveedor)
  assert.equal(fila.contenido_json.error, null)
})

pg('aislamiento entre empresas: las ejecuciones de una base no existen en la otra', async () => {
  await limpiar(dbs.a)
  await limpiar(dbs.b)
  const e = await preparar(dbs.a)
  await consultar(e, e.reserva)
  assert.deepEqual(await estados(dbs.a), ['COMPLETADA'])
  assert.deepEqual(await estados(dbs.b), [])
})
