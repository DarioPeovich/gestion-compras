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

// Etapa 4 de la consolidación de persistencia operativa (docs/01-Backend/11-…): Review y selección transaccional sobre ejecuciones económicas operativas en PostgreSQL REAL con reservas reales
// (advisory lock, `tx`) y OpenAI simulado (nunca se consulta a la IA real). Opt-in:
//   $env:SES_PARAMETROS_PG_REAL='1'; node --env-file=.env --test tests/persistenciaOperativaReviewPostgresReal.test.mjs
// Crean y destruyen SÓLO dos bases descartables (ses_review_op_a y ses_review_op_b); nunca tocan compras_dev, compras_e2e ni otra base.

const HABILITADO = process.env.SES_PARAMETROS_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const RAIZ = join(import.meta.dirname, '..')
const BASES = Object.freeze({ a: 'ses_review_op_a', b: 'ses_review_op_b' })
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
    assert.match(nombre, /^ses_review_op_[ab]$/)
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${nombre}"`)
    migrar(nombre)
  }
  dbs.a = clienteDe(BASES.a)
  dbs.b = clienteDe(BASES.b)
  dirResultados = mkdtempSync(join(tmpdir(), 'ses-review-op-'))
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
const armar = (db, { crear = async () => respuestaValida(), alResponder = async () => {}, ejecucionesOperativas, laboratorio = false } = {}) => {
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
    consultaHabilitada: () => false, laboratorioHabilitado: () => laboratorio, ahora: () => Date.parse('2026-12-06T12:00:00.000Z'), consultaOperativaHabilitada: () => true, cargarDatosOcr: async () => null, precios: () => null,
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

const DECISIONES = { tributos: {}, iva: {}, totalCalculadoConfirmado: true }
const reservaDe = (r) => ({ token: r.token, instanciaId: r.instanciaId })
const confirmar = ({ ctx }, reserva, ejecucionId, cuerpo = { decisiones: DECISIONES, proveedorId: 7 }) => ctx.servicio.confirmarRevision({ ...base(ctx.db), ejecucionId, usuarioId: USUARIO, cuerpo, reserva, operativa: true })
const filaDe = (db, ejecucionId) => db.compras_ejecuciones_economicas_operativas.findUnique({ where: { ejecucion_id: ejecucionId } })
const hidratar = ({ ctx }) => ctx.servicio.fuenteHidratacion({ db: ctx.db, id: DOCUMENTO_ID, empresaId: EMPRESA, familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK })

pg('confirmar: la confirmación se guarda en el JSONB de la ejecución; sigue COMPLETADA y las columnas y el contenido previo no cambian; la hidratación la recupera', async () => {
  const e = await preparar(dbs.a)
  const { ejecucionId } = await consultar(e, e.reserva)
  const antes = await filaDe(dbs.a, ejecucionId)
  const resultado = await confirmar(e, e.reserva, ejecucionId)
  assert.equal(resultado.ejecucionId, ejecucionId)
  const despues = await filaDe(dbs.a, ejecucionId)
  assert.equal(despues.estado, 'COMPLETADA')
  assert.deepEqual([despues.familia, despues.pdf_sha256, despues.prompt_version, despues.esquema_version, despues.created_at], [antes.familia, antes.pdf_sha256, antes.prompt_version, antes.esquema_version, antes.created_at])
  const { confirmacionReview, actualizadaEn, ...resto } = despues.contenido_json
  const { confirmacionReview: _c, actualizadaEn: _a, ...restoAntes } = antes.contenido_json
  assert.deepEqual(resto, restoAntes, 'respuesta original, solicitud, métricas y demás contenido previo, idénticos')
  assert.equal(confirmacionReview.proveedorId, 7)
  assert.equal(confirmacionReview.vinculo.pdfSha256, PDF_FACTURA_SHA256)
  assert.equal((await hidratar(e)).confirmacionReview.confirmadaEn, confirmacionReview.confirmadaEn)
  assert.ok(sinArchivos())
})

pg('selección: INICIADA y FALLIDA más recientes no desplazan a la última COMPLETADA; una anterior no se confirma; la fecha de actualización no cambia la vigente', async () => {
  const modo = { cae: false, pierdeReserva: false }
  const e = await preparar(dbs.a, { crear: async () => {
    if (modo.cae) throw new Error('caída de Terra')
    if (modo.pierdeReserva) await dbs.a.$executeRawUnsafe('DELETE FROM compras_reservas_documento')
    return respuestaValida()
  } })
  const primera = await consultar(e, e.reserva)
  const segunda = await consultar(e, e.reserva)
  modo.cae = true
  await assert.rejects(consultar(e, e.reserva))
  modo.cae = false; modo.pierdeReserva = true
  await assert.rejects(consultar(e, e.reserva), (error) => error.code === 'LABO2_RESERVA_PERDIDA')
  assert.deepEqual(await estados(dbs.a), ['COMPLETADA', 'COMPLETADA', 'FALLIDA', 'INICIADA'])
  const nueva = await e.ctx.reservas.adquirir({ db: dbs.a, empresaId: EMPRESA, documentoId: DOCUMENTO_ID, usuarioId: USUARIO, login: 'ana', instanciaId: 'pestana_ana_1' })
  const reserva = reservaDe(nueva)
  await assert.rejects(confirmar(e, reserva, primera.ejecucionId), (error) => error.code === 'LABO2_EJECUCION_DESACTUALIZADA' && error.status === 409)
  assert.equal((await filaDe(dbs.a, primera.ejecucionId)).contenido_json.confirmacionReview ?? null, null)
  assert.equal((await confirmar(e, reserva, segunda.ejecucionId)).ejecucionId, segunda.ejecucionId)
  // La confirmación actualizó updated_at de la segunda, pero la vigente se decide por created_at: sigue siendo la misma.
  assert.equal((await hidratar(e)).ejecucionId, segunda.ejecucionId)
})

pg('la última COMPLETADA inválida produce el error y no se usa una anterior', async () => {
  const e = await preparar(dbs.a)
  await consultar(e, e.reserva)
  const segunda = await consultar(e, e.reserva)
  await dbs.a.$executeRawUnsafe("UPDATE compras_ejecuciones_economicas_operativas SET contenido_json = jsonb_set(contenido_json, '{estructura,valida}', 'false') WHERE ejecucion_id = $1::uuid", segunda.ejecucionId)
  await assert.rejects(confirmar(e, e.reserva, segunda.ejecucionId), (error) => error.code === 'LABO2_HIDRATACION_EJECUCION_NO_UTILIZABLE')
  await assert.rejects(hidratar(e), (error) => error.code === 'LABO2_HIDRATACION_EJECUCION_NO_UTILIZABLE')
})

pg('multioperador: con la reserva perdida o reemplazada la confirmación no escribe; el nuevo titular confirma; dos confirmaciones simultáneas del titular se serializan', async () => {
  const e = await preparar(dbs.a)
  const { ejecucionId } = await consultar(e, e.reserva)
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_reservas_documento')
  await assert.rejects(confirmar(e, e.reserva, ejecucionId))
  const beto = await e.ctx.reservas.adquirir({ db: dbs.a, empresaId: EMPRESA, documentoId: DOCUMENTO_ID, usuarioId: '33333333-3333-4333-8333-333333333333', login: 'beto', instanciaId: 'pestana_beto_1' })
  await assert.rejects(confirmar(e, e.reserva, ejecucionId))
  assert.equal((await filaDe(dbs.a, ejecucionId)).contenido_json.confirmacionReview ?? null, null)
  const [r1, r2] = await Promise.all([
    confirmar(e, reservaDe(beto), ejecucionId, { decisiones: { ...DECISIONES, totalCalculadoConfirmado: true }, proveedorId: 7 }),
    confirmar(e, reservaDe(beto), ejecucionId, { decisiones: { ...DECISIONES, totalCalculadoConfirmado: false }, proveedorId: 7 }),
  ])
  assert.equal(r1.ejecucionId, r2.ejecucionId)
  const final = (await filaDe(dbs.a, ejecucionId)).contenido_json
  assert.equal(final.estado, 'COMPLETADA')
  assert.ok([true, false].includes(final.confirmacionReview.decisiones.totalCalculadoConfirmado))
})

const instalarTriggerReview = async (db) => {
  await db.$executeRawUnsafe("CREATE OR REPLACE FUNCTION ses_prueba_rechazar_review() RETURNS trigger AS $$ BEGIN IF NEW.contenido_json ? 'confirmacionReview' THEN RAISE EXCEPTION 'rechazo de prueba'; END IF; RETURN NULL; END $$ LANGUAGE plpgsql")
  await db.$executeRawUnsafe('CREATE CONSTRAINT TRIGGER ses_prueba_rechazo_review AFTER UPDATE ON compras_ejecuciones_economicas_operativas DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ses_prueba_rechazar_review()')
}

pg('commit de la confirmación revertido (trigger diferido, Prisma 5.22): no se informa éxito, la ejecución sigue COMPLETADA sin confirmación y la hidratación no la ve', async () => {
  const e = await preparar(dbs.b)
  const { ejecucionId } = await consultar(e, e.reserva)
  await instalarTriggerReview(dbs.b)
  try {
    await assert.rejects(confirmar(e, e.reserva, ejecucionId))
  } finally { await dbs.b.$executeRawUnsafe('DROP TRIGGER IF EXISTS ses_prueba_rechazo_review ON compras_ejecuciones_economicas_operativas') }
  const fila = await filaDe(dbs.b, ejecucionId)
  assert.equal(fila.estado, 'COMPLETADA')
  assert.equal(fila.contenido_json.confirmacionReview ?? null, null)
  assert.equal((await hidratar(e)).confirmacionReview, null)
})

pg('falla sólo la relectura posterior al commit: error al llamador y la ejecución con su confirmación queda íntegra', async () => {
  const real = crearEjecucionesEconomicasOperativasRepositorioPg({ familiaDeEjecucion, esFamiliaOperativa: (familia) => familia === FAMILIA_FISCAL_AUTONOMA_SIN_PACK })
  let confirmada = false
  const repo = {
    ...real,
    actualizar: async (datos) => { const r = await real.actualizar(datos); if (r.confirmacionReview != null) confirmada = true; return r },
    obtener: async (datos) => { if (confirmada) throw new Error('fallo de lectura posterior al commit'); return real.obtener(datos) },
  }
  const e = await preparar(dbs.a, { ejecucionesOperativas: repo })
  const { ejecucionId } = await consultar(e, e.reserva)
  await assert.rejects(confirmar(e, e.reserva, ejecucionId), /fallo de lectura/)
  const fila = await filaDe(dbs.a, ejecucionId)
  assert.equal(fila.estado, 'COMPLETADA')
  assert.ok(fila.contenido_json.respuestaOriginal.json && fila.contenido_json.confirmacionReview)
})

pg('REGRESIÓN: confirmación previa, nuevas decisiones, MISMA marca temporal y rollback silencioso (trigger diferido): no se informa éxito con la anterior y ésta permanece íntegra', async () => {
  const e = await preparar(dbs.b)
  const { ejecucionId } = await consultar(e, e.reserva)
  await confirmar(e, e.reserva, ejecucionId, { decisiones: { ...DECISIONES, totalCalculadoConfirmado: true }, proveedorId: 7 })
  const previa = (await filaDe(dbs.b, ejecucionId)).contenido_json.confirmacionReview
  // El disparador revierte únicamente la nueva confirmación (la que declara totalCalculadoConfirmado = false).
  await dbs.b.$executeRawUnsafe("CREATE OR REPLACE FUNCTION ses_prueba_rechazar_nueva() RETURNS trigger AS $$ BEGIN IF NEW.contenido_json #>> '{confirmacionReview,decisiones,totalCalculadoConfirmado}' = 'false' THEN RAISE EXCEPTION 'rechazo de prueba'; END IF; RETURN NULL; END $$ LANGUAGE plpgsql")
  await dbs.b.$executeRawUnsafe('CREATE CONSTRAINT TRIGGER ses_prueba_rechazo_nueva AFTER UPDATE ON compras_ejecuciones_economicas_operativas DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ses_prueba_rechazar_nueva()')
  try {
    await assert.rejects(confirmar(e, e.reserva, ejecucionId, { decisiones: { ...DECISIONES, totalCalculadoConfirmado: false }, proveedorId: 7 }))
  } finally { await dbs.b.$executeRawUnsafe('DROP TRIGGER IF EXISTS ses_prueba_rechazo_nueva ON compras_ejecuciones_economicas_operativas') }
  const despues = (await filaDe(dbs.b, ejecucionId)).contenido_json
  assert.deepEqual(despues.confirmacionReview, previa, 'la confirmación anterior permanece íntegra (true)')
  assert.equal(despues.estado, 'COMPLETADA')
})

pg('aislamiento multiempresa: la confirmación de una base no existe ni modifica la otra', async () => {
  await limpiar(dbs.a)
  await limpiar(dbs.b)
  const e = await preparar(dbs.a)
  const { ejecucionId } = await consultar(e, e.reserva)
  await confirmar(e, e.reserva, ejecucionId)
  assert.equal(await dbs.b.compras_ejecuciones_economicas_operativas.count(), 0)
  const b = await preparar(dbs.b)
  await assert.rejects(confirmar(b, b.reserva, ejecucionId))
  assert.equal(await dbs.b.compras_ejecuciones_economicas_operativas.count(), 0)
})

pg('FRONTERA: una confirmación EXPERIMENTAL con el UUID de una ejecución operativa y reserva válida no modifica PostgreSQL; la operativa, sí', async () => {
  const e = await preparar(dbs.a, { laboratorio: true })
  const { ejecucionId } = await consultar(e, e.reserva)
  const antes = await filaDe(dbs.a, ejecucionId)
  // Sin el indicador que fija el controlador operativo, el servicio nunca toca las ejecuciones operativas.
  await assert.rejects(e.ctx.servicio.confirmarRevision({ ...base(e.ctx.db), ejecucionId, usuarioId: USUARIO, cuerpo: { decisiones: DECISIONES, operativa: true }, reserva: e.reserva }))
  assert.deepEqual((await filaDe(dbs.a, ejecucionId)).contenido_json, antes.contenido_json)
  assert.ok((await confirmar(e, e.reserva, ejecucionId)).confirmacionReview)
})



// ═════════════ la confirmación económica anula la confirmación documental anterior en la MISMA transacción ═════════════
const MARCA = { version: 1, estado: 'CONTINGENCIA', confirmadoPorOperador: true, motivosContingencia: ['LABORATORIO_2'] }
const DOCUMENTALES = { schemaVersion: 'compras_documento_v2', otro: { se: 'conserva' } }
const VERSION_PREVIA = new Date('2026-12-01T00:00:00.000Z')
const marcar = (db) => db.compras_documentos.update({
  where: { id: DOCUMENTO_ID },
  data: { datos_json: { ...DOCUMENTALES, resultadoRevision: MARCA }, json_schema_version: 'compras_documento_v2', json_updated_at: VERSION_PREVIA, json_updated_by_usuario_id: USUARIO, updated_at: VERSION_PREVIA },
})
const documentoDe = (db) => db.compras_documentos.findUnique({ where: { id: DOCUMENTO_ID }, select: { datos_json: true, updated_at: true } })
const confirmacionDe = async (db, ejecucionId) => (await filaDe(db, ejecucionId)).contenido_json.confirmacionReview ?? null

pg('anula la confirmación documental al confirmar y al reconfirmar; cambia la versión, de modo que una confirmación documental en vuelo no entra', async () => {
  const e = await preparar(dbs.a)
  const { ejecucionId } = await consultar(e, e.reserva)
  for (const vez of ['primera', 'reconfirmación']) {
    await marcar(dbs.a)
    await confirmar(e, e.reserva, ejecucionId)
    const documento = await documentoDe(dbs.a)
    assert.deepEqual(documento.datos_json, DOCUMENTALES, vez)
    assert.notEqual(documento.updated_at.getTime(), VERSION_PREVIA.getTime(), vez)
    const enVuelo = await dbs.a.compras_documentos.updateMany({ where: { id: DOCUMENTO_ID, updated_at: VERSION_PREVIA }, data: { datos_json: { ...DOCUMENTALES, resultadoRevision: MARCA } } })
    assert.equal(enVuelo.count, 0, vez)
  }
  // Sin confirmación documental previa los datos no cambian.
  await confirmar(e, e.reserva, ejecucionId)
  assert.deepEqual((await documentoDe(dbs.a)).datos_json, DOCUMENTALES)
})

pg('atomicidad: si falla la anulación del documento tampoco queda la confirmación económica', async () => {
  const e = await preparar(dbs.b)
  const { ejecucionId } = await consultar(e, e.reserva)
  await marcar(dbs.b)
  await dbs.b.$executeRawUnsafe("CREATE OR REPLACE FUNCTION ses_prueba_rechazar_documento() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NOT (NEW.datos_json ? 'resultadoRevision') THEN RAISE EXCEPTION 'rechazo de prueba'; END IF; RETURN NEW; END $$")
  await dbs.b.$executeRawUnsafe('CREATE TRIGGER ses_prueba_rechazo_documento BEFORE UPDATE ON compras_documentos FOR EACH ROW EXECUTE FUNCTION ses_prueba_rechazar_documento()')
  try {
    await assert.rejects(confirmar(e, e.reserva, ejecucionId))
  } finally { await dbs.b.$executeRawUnsafe('DROP TRIGGER IF EXISTS ses_prueba_rechazo_documento ON compras_documentos') }
  assert.equal(await confirmacionDe(dbs.b, ejecucionId), null)
  assert.deepEqual(await documentoDe(dbs.b), { datos_json: { ...DOCUMENTALES, resultadoRevision: MARCA }, updated_at: VERSION_PREVIA })
})

pg('atomicidad: commit revertido o reserva perdida dejan intacta la confirmación documental', async () => {
  const e = await preparar(dbs.b)
  const { ejecucionId } = await consultar(e, e.reserva)
  await marcar(dbs.b)
  const intacto = { datos_json: { ...DOCUMENTALES, resultadoRevision: MARCA }, updated_at: VERSION_PREVIA }
  await dbs.b.$executeRawUnsafe("CREATE OR REPLACE FUNCTION ses_prueba_rechazar_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'rechazo diferido de prueba'; END $$")
  await dbs.b.$executeRawUnsafe('CREATE CONSTRAINT TRIGGER ses_prueba_rechazo_commit AFTER UPDATE ON compras_documentos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ses_prueba_rechazar_commit()')
  try {
    await assert.rejects(confirmar(e, e.reserva, ejecucionId))
  } finally { await dbs.b.$executeRawUnsafe('DROP TRIGGER IF EXISTS ses_prueba_rechazo_commit ON compras_documentos') }
  assert.equal(await confirmacionDe(dbs.b, ejecucionId), null)
  assert.deepEqual(await documentoDe(dbs.b), intacto)
  await dbs.b.$executeRawUnsafe('DELETE FROM compras_reservas_documento')
  await assert.rejects(confirmar(e, e.reserva, ejecucionId))
  assert.deepEqual(await documentoDe(dbs.b), intacto)
})

pg('concurrencia: una confirmación documental que se está escribiendo termina antes y queda anulada igual', async () => {
  const e = await preparar(dbs.a)
  const { ejecucionId } = await consultar(e, e.reserva)
  let soltar
  const retenida = new Promise((resolver) => { soltar = resolver })
  let escrita
  const escribiendo = new Promise((resolver) => { escrita = resolver })
  const documental = dbs.a.$transaction(async (tx) => {
    await tx.compras_documentos.update({ where: { id: DOCUMENTO_ID }, data: { datos_json: { ...DOCUMENTALES, resultadoRevision: MARCA }, json_schema_version: 'compras_documento_v2', json_updated_at: VERSION_PREVIA, json_updated_by_usuario_id: USUARIO } })
    escrita()
    await retenida
  }, { timeout: 10000 })
  await escribiendo
  let terminada = false
  const economica = confirmar(e, e.reserva, ejecucionId).then(() => { terminada = true })
  await new Promise((resolver) => setTimeout(resolver, 1000))
  assert.equal(terminada, false, 'espera el bloqueo de la fila del documento')
  soltar()
  await Promise.all([documental, economica])
  assert.deepEqual((await documentoDe(dbs.a)).datos_json, DOCUMENTALES)
})
