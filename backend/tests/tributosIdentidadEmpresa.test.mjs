import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'

import { JURISDICCIONES_PORTABLES } from '../src/domain/interpretacionPie/contratoPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { claseRolTributarioCalculo, rolTributarioSoportadoPorCalculo } from '../src/services/calculoComprobanteComprasService.js'
import { CatalogoTributarioNoDisponibleError } from '../src/services/catalogoTributarioEmpresaService.js'
import {
  ConfiguracionTributariaPortableError,
  construirConfiguracionTributariaPortable,
  construirSnapshotCatalogoTributario,
  desactivarConfiguracionTributariaPortableEmpresa,
  guardarConfiguracionTributariaPortableEmpresa,
  obtenerConfiguracionTributariaPortableEmpresa,
} from '../src/services/tributosIdentidadEmpresaService.js'
import { generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'

// R1 — tabla aditiva de identidad tributaria portable y su servicio (sin rutas, sin datos iniciales).

const MIGRACION = new URL('../prisma/migrations/20261016000000_tributos_identidad_empresa/migration.sql', import.meta.url)
const USUARIO = '22222222-2222-4222-8222-222222222222'
const FECHA = new Date('2026-10-16T17:00:00.000Z')
const ANTES = new Date('2026-10-01T09:00:00.000Z')
const catalogo = () => ({ tributos: new Set([12, 31, 44]), roles: new Set([1, 2, 3, 9]) })

test('migración: tabla, restricciones e índices exactos; sin filas, sin empresa_id, sin FK ni migración de mapeos', async () => {
  const sql = await readFile(MIGRACION, 'utf8')
  const codigo = sql.split('\n').filter((linea) => !linea.trim().startsWith('--')).join('\n')
  assert.match(codigo, /CREATE TABLE "compras_tributos_identidad_empresa"/)
  for (const columna of ['"id" SERIAL NOT NULL', '"clase" VARCHAR(20) NOT NULL', '"impuesto" VARCHAR(20),', '"jurisdiccion" VARCHAR(4),',
    '"tributo_ses_id" INTEGER NOT NULL', '"tributos_roles_id" INTEGER NOT NULL', '"activo" BOOLEAN NOT NULL DEFAULT true',
    '"actualizado_por_usuario_id" UUID,', '"created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP', '"updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP']) {
    assert.ok(codigo.includes(columna), columna)
  }
  assert.match(codigo, /CHECK \("clase" = 'PERCEPCION'\)/)
  assert.match(codigo, /"impuesto" IS NOT NULL AND "impuesto" IN \('IVA', 'IIBB', 'GANANCIAS'\)/)
  assert.match(codigo, /"impuesto" IN \('IVA', 'GANANCIAS'\) AND "jurisdiccion" IS NULL/)
  const jurisdicciones = [...codigo.matchAll(/'(AR-[A-Z])'/g)].map(([, valor]) => valor)
  assert.deepEqual(jurisdicciones, JURISDICCIONES_PORTABLES, 'IIBB exige exactamente las jurisdicciones del contrato')
  assert.match(codigo, /CHECK \("tributo_ses_id" > 0\)/)
  assert.match(codigo, /CHECK \("tributos_roles_id" > 0\)/)
  assert.match(codigo, /CREATE UNIQUE INDEX "uq_tributos_identidad_empresa_activa"\s+ON "compras_tributos_identidad_empresa" \("clase", COALESCE\("impuesto", '-'\), COALESCE\("jurisdiccion", '-'\)\)\s+WHERE "activo";/)
  assert.match(codigo, /CREATE INDEX "ix_tributos_identidad_empresa_activo"\s+ON "compras_tributos_identidad_empresa" \("activo"\);/)
  assert.doesNotMatch(codigo, /INSERT|UPDATE |DELETE|REFERENCES|FOREIGN KEY|empresa_id|mapeo_proveedor|DROP|ALTER TABLE/i)
})

test('migración: es la única nueva y la previa no cambia', async () => {
  const carpetas = (await readdir(new URL('../prisma/migrations/', import.meta.url))).filter((nombre) => /^\d{14}_/.test(nombre)).sort()
  // Posición relativa: migraciones posteriores (p. ej. la reserva de trabajo de la Etapa 1 de las interfaces operativas) no la desplazan ni la alteran.
  const posicion = carpetas.indexOf('20261016000000_tributos_identidad_empresa')
  assert.ok(posicion > 0, 'la migración existe')
  assert.equal(carpetas[posicion - 1], '20261011000000_tributos_destino_empresa')
})

test('modelo Prisma: campos y tipos esperados, sin relaciones ni empresa_id', async () => {
  const esquema = await readFile(new URL('../prisma/schema.prisma', import.meta.url), 'utf8')
  const modelo = /model compras_tributos_identidad_empresa \{([\s\S]*?)\n\}/.exec(esquema)?.[1]
  assert.ok(modelo, 'existe el modelo')
  for (const campo of [/id\s+Int\s+@id @default\(autoincrement\(\)\)/, /clase\s+String\s+@db\.VarChar\(20\)/, /impuesto\s+String\?\s+@db\.VarChar\(20\)/,
    /jurisdiccion\s+String\?\s+@db\.VarChar\(4\)/, /tributo_ses_id\s+Int\n/, /tributos_roles_id\s+Int\n/, /activo\s+Boolean\s+@default\(true\)/,
    /actualizado_por_usuario_id\s+String\?\s+@db\.Uuid/, /created_at\s+DateTime\s+@default\(now\(\)\) @db\.Timestamptz\(6\)/,
    /updated_at\s+DateTime\s+@default\(now\(\)\) @db\.Timestamptz\(6\)/, /@@index\(\[activo\], map: "ix_tributos_identidad_empresa_activo"\)/]) {
    assert.match(modelo, campo)
  }
  assert.doesNotMatch(modelo, /@relation|empresa_id/)
})

test('claseRolTributarioCalculo: clases de las constantes vigentes y null para un rol desconocido', async () => {
  assert.deepEqual([1, 2, 3, 4, 0, null].map(claseRolTributarioCalculo), ['IMPUESTO', 'PERCEPCION', 'RETENCION', null, null, null])
  assert.deepEqual([1, 2, 3].map(rolTributarioSoportadoPorCalculo), [true, true, false], 'el contrato vigente no cambia')
  const calculo = await readFile(new URL('../src/services/calculoComprobanteComprasService.js', import.meta.url), 'utf8')
  assert.match(calculo, /new Map\(\[\[ROL_IMPUESTO, 'IMPUESTO'\], \[ROL_PERCEPCION, 'PERCEPCION'\], \[ROL_RETENCION, 'RETENCION'\]\]\)/)
  // Ningún archivo nuevo repite IDs de rol: la clase sólo sale de claseRolTributarioCalculo.
  for (const ruta of ['../src/services/tributosIdentidadEmpresaService.js', '../src/services/pieV2DocumentoService.js', '../src/domain/interpretacionPie/persistenciaPieV2.js']) {
    const fuente = await readFile(new URL(ruta, import.meta.url), 'utf8')
    assert.doesNotMatch(fuente, /ROL_[A-Z]+\s*=|(?:tributosRolesID|tributos_roles_id|rolId)\s*===?\s*\d/, ruta)
  }
})

test('snapshot del catálogo: tributos existentes y sólo roles conocidos por el cálculo, con su clase', () => {
  assert.deepEqual(construirSnapshotCatalogoTributario({ tributos: new Set([44, 12, 0]), roles: new Set([9, 2, 1, 3]) }), {
    tributos: [12, 44],
    roles: [{ tributosRolesID: 1, clase: 'IMPUESTO' }, { tributosRolesID: 2, clase: 'PERCEPCION' }, { tributosRolesID: 3, clase: 'RETENCION' }],
  })
})

const crearDb = ({ identidades = [], destinos = [] } = {}) => {
  const llamadas = []
  const tabla = {
    findMany: async ({ where }) => identidades.filter((fila) => where?.activo == null || fila.activo === where.activo),
    findFirst: async ({ where }) => identidades.find((fila) => fila.activo && fila.clase === where.clase && fila.impuesto === where.impuesto && fila.jurisdiccion === where.jurisdiccion) ?? null,
    updateMany: async (args) => {
      llamadas.push(['updateMany', args])
      const fila = identidades.find((item) => item.id === args.where.id && item.activo === args.where.activo && item.updated_at.getTime() === args.where.updated_at.getTime())
      if (fila) Object.assign(fila, args.data)
      return { count: fila ? 1 : 0 }
    },
    create: async (args) => { llamadas.push(['create', args]); const fila = { id: 100 + identidades.length, ...args.data }; identidades.push(fila); return fila },
    delete: async () => assert.fail('nunca se borra'),
    deleteMany: async () => assert.fail('nunca se borra'),
  }
  const db = {
    llamadas,
    compras_tributos_identidad_empresa: tabla,
    compras_tributos_destino_empresa: { findMany: async () => destinos },
    $transaction: async (callback) => { llamadas.push(['transaccion']); return callback(db) },
  }
  return db
}
const fila = (id, impuesto, jurisdiccion, tributo, rol = 2, activo = true) => ({
  id, clase: 'PERCEPCION', impuesto, jurisdiccion, tributo_ses_id: tributo, tributos_roles_id: rol, activo, updated_at: ANTES,
})

test('configuración portable: percepciones y destinos combinados en el contrato de P1, con su origen', async () => {
  const db = crearDb({
    identidades: [fila(1, 'IIBB', 'AR-B', 12), fila(2, 'IVA', null, 44), fila(3, 'GANANCIAS', null, 31, 2, false)],
    destinos: [{ id: 7, destino: 'ICL', tributo_ses_id: 31, tributos_roles_id: 1, updated_at: ANTES }],
  })
  const { configuracionTributos, catalogoTributario, entradas } = await obtenerConfiguracionTributariaPortableEmpresa({ db, cargarCatalogo: async () => catalogo() })
  assert.deepEqual(configuracionTributos, [
    { identidadTributaria: { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' }, tributoSesId: 12, tributosRolesID: 2, origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id: 1, updatedAt: ANTES.toISOString() } },
    { identidadTributaria: { clase: 'PERCEPCION', impuesto: 'IVA', jurisdiccion: null }, tributoSesId: 44, tributosRolesID: 2, origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id: 2, updatedAt: ANTES.toISOString() } },
    { identidadTributaria: { clase: 'ICL', impuesto: null, jurisdiccion: null }, tributoSesId: 31, tributosRolesID: 1, origenConfiguracion: { fuente: 'DESTINO_EMPRESA', id: 7, updatedAt: ANTES.toISOString() } },
  ])
  assert.equal(entradas.length, 3, 'las inactivas no participan')
  assert.deepEqual(catalogoTributario.tributos, [12, 31, 44])
  // Alimenta a P1 tal cual: la percepción IIBB AR-B se resuelve con la configuración de la empresa.
  const { entrada, ids } = generarEscenarioPie({}, 501)
  const conServicio = { ...structuredClone(entrada), configuracionTributos, catalogoTributario }
  const resultado = verificarPieV2(conServicio)
  const tributo = resultado.tributosGlobales.find(({ id }) => id === ids['percepcion:0'])
  assert.deepEqual([tributo.estado, tributo.tributoSesId, tributo.configuracion.fuente], ['RESUELTO', 12, 'IDENTIDAD_EMPRESA'])
})

test('al usar: catálogo ausente, tributo inexistente o rol incompatible dejan la configuración fuera', async () => {
  const db = crearDb({
    identidades: [fila(1, 'IIBB', 'AR-B', 12), fila(2, 'IVA', null, 99), fila(3, 'GANANCIAS', null, 44, 1)],
    destinos: [{ id: 7, destino: 'IDC', tributo_ses_id: 31, tributos_roles_id: 2, updated_at: ANTES }],
  })
  const sinCatalogo = await obtenerConfiguracionTributariaPortableEmpresa({ db, cargarCatalogo: async () => { throw new CatalogoTributarioNoDisponibleError() } })
  assert.deepEqual([sinCatalogo.catalogoTributario, sinCatalogo.configuracionTributos], [null, []])
  assert.ok(sinCatalogo.entradas.every(({ estado }) => estado === 'NO_VERIFICABLE'))
  const conCatalogo = await obtenerConfiguracionTributariaPortableEmpresa({ db, cargarCatalogo: async () => catalogo() })
  assert.deepEqual(conCatalogo.entradas.map(({ estado }) => estado), ['CONFIGURADO', 'INVALIDO', 'INVALIDO', 'INVALIDO'],
    'IVA con tributo inexistente; Ganancias con rol de impuesto; IDC con rol de percepción')
  assert.equal(conCatalogo.configuracionTributos.length, 1)
})

test('una fila guardada fuera de las reglas es configuración inválida, nunca se descarta en silencio', async () => {
  for (const invalida of [{ ...fila(1, 'IIBB', null, 12) }, { ...fila(1, 'IVA', 'AR-B', 12) }, { ...fila(1, 'IVA', null, 12), clase: 'TASA' }]) {
    await assert.rejects(obtenerConfiguracionTributariaPortableEmpresa({ db: crearDb({ identidades: [invalida] }), cargarCatalogo: async () => catalogo() }),
      (error) => error instanceof ConfiguracionTributariaPortableError && error.code === 'CONFIGURACION_TRIBUTARIA_INVALIDA')
  }
  await assert.rejects(obtenerConfiguracionTributariaPortableEmpresa({
    db: crearDb({ destinos: [{ id: 1, destino: 'ICL', tributo_ses_id: 1, tributos_roles_id: 1 }, { id: 2, destino: 'ICL', tributo_ses_id: 2, tributos_roles_id: 1 }] }),
    cargarCatalogo: async () => catalogo(),
  }), (error) => error.code === 'CONFIGURACION_TRIBUTARIA_INVALIDA')
})

const guardar = (db, cambios = {}) => guardarConfiguracionTributariaPortableEmpresa({
  db, cargarCatalogo: async () => catalogo(), usuarioId: USUARIO, fecha: FECHA,
  identidadTributaria: { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' }, tributoSesId: 12, tributosRolesID: 2, ...cambios,
})
const codigoError = async (promesa) => { try { await promesa } catch (error) { return error.code ?? error.name } assert.fail('se esperaba un error') }

test('guardar: identidades no configurables (TASA, OTRO, IIBB sin jurisdicción, IVA con jurisdicción) se rechazan', async () => {
  for (const identidadTributaria of [
    { clase: 'TASA', impuesto: null, jurisdiccion: 'AR-B' }, { clase: 'OTRO', impuesto: null, jurisdiccion: null },
    { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: null }, { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-I' },
    { clase: 'PERCEPCION', impuesto: 'IVA', jurisdiccion: 'AR-B' }, { clase: 'PERCEPCION', impuesto: 'OTRO', jurisdiccion: null },
    { clase: 'ICL', impuesto: null, jurisdiccion: null },
  ]) {
    const db = crearDb()
    assert.equal(await codigoError(guardar(db, { identidadTributaria })), 'IDENTIDAD_NO_CONFIGURABLE', JSON.stringify(identidadTributaria))
    assert.equal(db.llamadas.length, 0)
  }
})

test('guardar: valida contra el catálogo antes de la transacción (tributo, rol y clase de percepción)', async () => {
  assert.equal(await codigoError(guardar(crearDb(), { tributoSesId: 999 })), 'TRIBUTO_LOCAL_INEXISTENTE')
  assert.equal(await codigoError(guardar(crearDb(), { tributosRolesID: 8 })), 'ROL_LOCAL_INEXISTENTE')
  assert.equal(await codigoError(guardar(crearDb(), { tributosRolesID: 1 })), 'ROL_INCOMPATIBLE_CON_IDENTIDAD')
  assert.equal(await codigoError(guardar(crearDb(), { tributosRolesID: 9 })), 'ROL_INCOMPATIBLE_CON_IDENTIDAD', 'rol desconocido para el cálculo')
  assert.equal(await codigoError(guardar(crearDb(), { tributoSesId: 0 })), 'IDS_LOCALES_INVALIDOS')
  const sinCatalogo = crearDb()
  assert.equal(await codigoError(guardarConfiguracionTributariaPortableEmpresa({
    db: sinCatalogo, cargarCatalogo: async () => { throw new CatalogoTributarioNoDisponibleError() },
    identidadTributaria: { clase: 'PERCEPCION', impuesto: 'IVA', jurisdiccion: null }, tributoSesId: 12, tributosRolesID: 2,
  })), 'CatalogoTributarioNoDisponibleError')
  assert.equal(sinCatalogo.llamadas.length, 0, 'sin catálogo no se abre la transacción')
})

test('guardar: crea, reemplaza (desactivar + insertar en una transacción), no cambia lo igual y controla la versión', async () => {
  const vacia = crearDb()
  assert.deepEqual(await guardar(vacia), { estado: 'CREADA', id: 100 })
  assert.deepEqual(vacia.llamadas.map(([tipo]) => tipo), ['transaccion', 'create'])

  const existente = crearDb({ identidades: [fila(5, 'IIBB', 'AR-B', 44)] })
  assert.deepEqual(await guardar(existente, { versionEsperada: ANTES.toISOString() }), { estado: 'REEMPLAZADA', id: 101 })
  assert.deepEqual(existente.llamadas.map(([tipo]) => tipo), ['transaccion', 'updateMany', 'create'])
  const [, desactivar] = existente.llamadas[1]
  assert.deepEqual(desactivar.where, { id: 5, activo: true, updated_at: ANTES })
  assert.deepEqual(desactivar.data, { activo: false, updated_at: FECHA, actualizado_por_usuario_id: USUARIO })

  const igual = crearDb({ identidades: [fila(5, 'IIBB', 'AR-B', 12)] })
  assert.deepEqual(await guardar(igual, { versionEsperada: ANTES.toISOString() }), { estado: 'SIN_CAMBIOS', id: 5 })
  assert.equal(await codigoError(guardar(crearDb({ identidades: [fila(5, 'IIBB', 'AR-B', 44)] }))), 'CONFIGURACION_MODIFICADA', 'versión esperada distinta')
  assert.equal(await codigoError(guardar(crearDb(), { versionEsperada: ANTES.toISOString() })), 'CONFIGURACION_MODIFICADA', 'esperaba una vigente que no existe')
  const carrera = crearDb()
  carrera.compras_tributos_identidad_empresa.create = async () => { throw Object.assign(new Error('unique'), { code: 'P2002' }) }
  assert.equal(await codigoError(guardar(carrera)), 'CONFIGURACION_MODIFICADA')
})

test('desactivar: nunca borra y controla la versión', async () => {
  const db = crearDb({ identidades: [fila(5, 'IVA', null, 44)] })
  assert.deepEqual(await desactivarConfiguracionTributariaPortableEmpresa({ db, id: 5, usuarioId: USUARIO, versionEsperada: ANTES.toISOString(), fecha: FECHA }), { id: 5, activo: false })
  assert.equal(await codigoError(desactivarConfiguracionTributariaPortableEmpresa({ db, id: 5, usuarioId: USUARIO, versionEsperada: ANTES.toISOString(), fecha: FECHA })), 'CONFIGURACION_MODIFICADA')
  const fuente = await readFile(new URL('../src/services/tributosIdentidadEmpresaService.js', import.meta.url), 'utf8')
  assert.doesNotMatch(fuente, /\.delete(Many)?\(|compras_tributos_mapeo_proveedor\./)
})

test('conversión pura: destinos de línea como clases portables; sin texto ni proveedor', () => {
  const salida = construirConfiguracionTributariaPortable({
    identidades: [],
    destinos: [{ id: 1, destino: 'IMP_INTERNO', tributoSesId: 3, tributosRolesID: 1, updatedAt: null }, { id: 2, destino: 'IDC', tributoSesId: 4, tributosRolesID: 1, updatedAt: null }],
  })
  assert.deepEqual(salida.map(({ identidadTributaria }) => identidadTributaria.clase), ['IMPUESTO_INTERNO', 'IDC'])
  assert.doesNotMatch(JSON.stringify(salida), /proveedor|concepto|etiqueta/i)
})
