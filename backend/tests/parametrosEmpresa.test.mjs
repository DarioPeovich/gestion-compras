import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import {
  CATALOGO_PARAMETROS,
  CODIGOS_PARAMETROS,
  ParametrosError,
  crearCatalogoParametros,
  validarValorParametro,
} from '../src/domain/parametros/catalogoParametros.js'
import { crearServicioParametros } from '../src/services/parametrosEmpresaService.js'

// Pruebas UNITARIAS con una base en memoria. La semántica real de PostgreSQL (JSONB, ON CONFLICT, concurrencia, aislamiento) se verifica
// en parametrosPostgresReal.test.mjs. Todos los parámetros son FICTICIOS: no se usa el catálogo real.

const base = { nombre: 'Parámetro ficticio', descripcion: 'Sólo para pruebas.', seccion: 'Pruebas', nivelAcceso: 'EMPRESA' }
const DEFINICIONES = [
  { ...base, clave: 'prueba.activo', tipo: 'booleano', valorPredeterminado: true },
  { ...base, clave: 'prueba.cantidad', tipo: 'entero', minimo: 1, maximo: 10, valorPredeterminado: 3 },
  { ...base, clave: 'prueba.tasa', tipo: 'decimal', decimales: 2, minimo: 0, maximo: 100, valorPredeterminado: 21 },
  { ...base, clave: 'prueba.texto', tipo: 'texto', longitudMaxima: 20, valorPredeterminado: 'hola', nivelAcceso: 'SUPERVISOR' },
  { ...base, clave: 'prueba.modo', tipo: 'seleccion', opciones: ['A', 'B'], valorPredeterminado: 'A' },
]
const catalogo = crearCatalogoParametros(DEFINICIONES)

const crearDbMemoria = (filasIniciales = []) => {
  const filas = new Map(filasIniciales.map((fila) => [fila.clave, { ...fila }]))
  const copia = (fila) => ({ ...fila, valor: structuredClone(fila.valor) })
  return {
    filas,
    compras_parametros: {
      findMany: async () => [...filas.values()].sort((a, b) => a.clave.localeCompare(b.clave)).map(copia),
      findUnique: async ({ where }) => (filas.has(where.clave) ? copia(filas.get(where.clave)) : null),
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0
        for (const fila of data) {
          if (filas.has(fila.clave)) { if (skipDuplicates) continue; throw new Error('duplicada') }
          filas.set(fila.clave, structuredClone(fila)); count += 1
        }
        return { count }
      },
      updateMany: async ({ where, data }) => {
        const fila = filas.get(where.clave)
        if (!fila || fila.updated_at.getTime() !== where.updated_at.getTime()) return { count: 0 }
        Object.assign(fila, data)
        return { count: 1 }
      },
    },
  }
}
const crearServicio = (db, extra = {}) => {
  const eventos = []
  return { eventos, servicio: crearServicioParametros({ db, catalogo, registrar: (evento) => eventos.push(evento), ...extra }) }
}
const rechaza = (promesa, codigo) => assert.rejects(promesa, (error) => error instanceof ParametrosError && error.code === codigo)

test('el catálogo real tiene sólo los parámetros funcionales autorizados: IVA predeterminado y habilitación del OCR (ver parametroIvaPredeterminado.test.mjs y ocrHabilitado.test.mjs)', () => {
  assert.equal(CATALOGO_PARAMETROS.definiciones.length, 2)
})

test('validación por tipo: booleano, entero, decimal, texto y selección', () => {
  const v = (clave, valor) => validarValorParametro(catalogo.porClave.get(clave), valor).ok
  assert.equal(v('prueba.activo', false), true)
  assert.equal(v('prueba.activo', 'true'), false)
  assert.equal(v('prueba.cantidad', 10), true)
  assert.equal(v('prueba.cantidad', 11), false)
  assert.equal(v('prueba.cantidad', 2.5), false)
  assert.equal(v('prueba.cantidad', '3'), false)
  assert.equal(v('prueba.tasa', 10.5), true)
  assert.equal(v('prueba.tasa', 10.555), false, 'más decimales que los declarados')
  assert.equal(v('prueba.tasa', Number.NaN), false)
  assert.equal(v('prueba.tasa', Infinity), false)
  assert.equal(v('prueba.tasa', 100.01), false)
  assert.equal(v('prueba.texto', 'x'.repeat(20)), true)
  assert.equal(v('prueba.texto', 'x'.repeat(21)), false)
  assert.equal(v('prueba.texto', 5), false)
  assert.equal(v('prueba.modo', 'B'), true)
  assert.equal(v('prueba.modo', 'C'), false)
  assert.equal(v('prueba.modo', null), false)
})

test('el catálogo rechaza definiciones inválidas: clave duplicada o mal formada, tipo, nivel, opciones y predeterminado', () => {
  const rechazada = (definicion, extra = []) => assert.throws(() => crearCatalogoParametros([...extra, definicion]), (e) => e.code === CODIGOS_PARAMETROS.DEFINICION_INVALIDA)
  const ok = { ...base, clave: 'prueba.ok', tipo: 'booleano', valorPredeterminado: true }
  rechazada(ok, [ok])
  rechazada({ ...ok, clave: 'Mayuscula' })
  rechazada({ ...ok, tipo: 'fecha' })
  rechazada({ ...ok, nivelAcceso: 'TODOS' })
  rechazada({ ...ok, nombre: '' })
  rechazada({ ...ok, valorPredeterminado: 'x' })
  rechazada({ ...ok, tipo: 'seleccion', valorPredeterminado: 'A' })
  rechazada({ ...ok, tipo: 'seleccion', opciones: ['A', 'A'], valorPredeterminado: 'A' })
  rechazada({ ...ok, tipo: 'seleccion', opciones: ['A'], valorPredeterminado: 'B' })
  const { valorPredeterminado, ...sinPredeterminado } = ok
  rechazada(sinPredeterminado)
})

test('inicializar inserta los faltantes con su predeterminado, es idempotente y devuelve el informe', async () => {
  const db = crearDbMemoria()
  const { servicio } = crearServicio(db)
  const primera = await servicio.inicializar()
  assert.deepEqual(primera.creados.sort(), DEFINICIONES.map((d) => d.clave).sort())
  assert.equal(primera.consistente, true)
  assert.equal(db.filas.get('prueba.cantidad').valor, 3)
  assert.equal(db.filas.get('prueba.modo').valor, 'A', 'la selección guarda sólo el valor elegido, no las opciones')
  const foto = JSON.stringify([...db.filas.values()])
  const segunda = await servicio.inicializar()
  assert.deepEqual(segunda.creados, [])
  assert.equal(JSON.stringify([...db.filas.values()]), foto, 'la segunda ejecución no modifica nada')
})

test('inicializar conserva los valores existentes, informa los inválidos sin corregirlos y no borra los obsoletos', async () => {
  const antes = new Date('2026-01-01T00:00:00.000Z')
  const db = crearDbMemoria([
    { clave: 'prueba.cantidad', valor: 7, created_at: antes, updated_at: antes },
    { clave: 'prueba.modo', valor: 'ZZ', created_at: antes, updated_at: antes },
    { clave: 'prueba.vieja', valor: { cualquier: 'cosa' }, created_at: antes, updated_at: antes },
  ])
  const { servicio, eventos } = crearServicio(db)
  const informe = await servicio.inicializar()
  assert.equal(db.filas.get('prueba.cantidad').valor, 7, 'valor válido preservado')
  assert.equal(db.filas.get('prueba.modo').valor, 'ZZ', 'valor inválido NO se sobrescribe')
  assert.deepEqual(db.filas.get('prueba.vieja').valor, { cualquier: 'cosa' }, 'registro obsoleto conservado')
  assert.deepEqual(informe.invalidos.map((i) => i.clave), ['prueba.modo'])
  assert.deepEqual(informe.obsoletos, ['prueba.vieja'])
  assert.equal(informe.consistente, false)
  assert.equal(eventos.some((e) => e.evento === 'PARAMETROS_INCONSISTENTES'), true, 'la inconsistencia se informa por el registro')
  assert.equal(db.filas.get('prueba.cantidad').updated_at.getTime(), antes.getTime(), 'no toca la versión de los existentes')
})

test('incorporar un parámetro nuevo al catálogo sólo requiere reinicializar (sin cambios de esquema)', async () => {
  const db = crearDbMemoria()
  await crearServicio(db).servicio.inicializar()
  const ampliado = crearCatalogoParametros([...DEFINICIONES, { ...base, clave: 'prueba.nuevo', tipo: 'entero', valorPredeterminado: 5 }])
  const servicio = crearServicioParametros({ db, catalogo: ampliado, registrar: () => {} })
  assert.deepEqual((await servicio.verificar()).faltantes, ['prueba.nuevo'])
  assert.deepEqual((await servicio.inicializar()).creados, ['prueba.nuevo'])
  assert.equal(await servicio.obtener('prueba.nuevo'), 5)
})

test('verificar es de sólo lectura y no inicializa', async () => {
  const db = crearDbMemoria()
  const informe = await crearServicio(db).servicio.verificar()
  assert.equal(db.filas.size, 0)
  assert.equal(informe.faltantes.length, DEFINICIONES.length)
  assert.equal(informe.consistente, false)
})

test('obtener NO inicializa ni usa predeterminados: parámetro ausente es un error y se registra', async () => {
  const db = crearDbMemoria()
  const { servicio, eventos } = crearServicio(db)
  await rechaza(servicio.obtener('prueba.activo'), CODIGOS_PARAMETROS.AUSENTE)
  assert.equal(db.filas.size, 0, 'la consulta no realiza altas implícitas')
  assert.equal(eventos[0].evento, 'PARAMETRO_AUSENTE')
})

test('obtener devuelve el valor almacenado, rechaza claves fuera del catálogo y valores almacenados inválidos', async () => {
  const db = crearDbMemoria()
  const { servicio, eventos } = crearServicio(db)
  await servicio.inicializar()
  assert.equal(await servicio.obtener('prueba.texto'), 'hola')
  await rechaza(servicio.obtener('prueba.inexistente'), CODIGOS_PARAMETROS.DESCONOCIDO)
  db.filas.get('prueba.cantidad').valor = 99
  await rechaza(servicio.obtener('prueba.cantidad'), CODIGOS_PARAMETROS.ALMACENADO_INVALIDO)
  assert.equal(db.filas.get('prueba.cantidad').valor, 99, 'la consulta no corrige el valor')
  assert.equal(eventos.at(-1).evento, 'PARAMETRO_ALMACENADO_INVALIDO')
})

test('obtener no oculta una tabla ausente tras valores predeterminados', async () => {
  const db = { compras_parametros: { findUnique: async () => { throw Object.assign(new Error('The table `public.compras_parametros` does not exist'), { code: 'P2021' }) }, findMany: async () => [] } }
  const { servicio, eventos } = crearServicio(db)
  await rechaza(servicio.obtener('prueba.activo'), CODIGOS_PARAMETROS.ALMACEN_NO_DISPONIBLE)
  assert.equal(eventos[0].evento, 'ALMACEN_NO_DISPONIBLE')
})

test('listar entrega definiciones, valor y versión; marca ausentes e inválidos', async () => {
  const db = crearDbMemoria()
  const { servicio } = crearServicio(db)
  assert.equal((await servicio.listar())[0].estado, 'AUSENTE')
  await servicio.inicializar()
  db.filas.get('prueba.modo').valor = 'C'
  const lista = await servicio.listar()
  assert.equal(lista.length, DEFINICIONES.length)
  const modo = lista.find((p) => p.clave === 'prueba.modo')
  assert.equal(modo.estado, 'INVALIDO')
  assert.deepEqual(modo.opciones, ['A', 'B'])
  const texto = lista.find((p) => p.clave === 'prueba.texto')
  assert.equal(texto.nivelAcceso, 'SUPERVISOR')
  assert.equal(texto.estado, 'VALIDO')
  assert.match(texto.version, /^\d{4}-\d{2}-\d{2}T.*Z$/)
})

test('actualizar valida contra el catálogo y exige la versión leída', async () => {
  const db = crearDbMemoria()
  const { servicio } = crearServicio(db)
  await servicio.inicializar()
  const version = (await servicio.listar()).find((p) => p.clave === 'prueba.cantidad').version
  await rechaza(servicio.actualizar('prueba.cantidad', 99, version), CODIGOS_PARAMETROS.VALOR_INVALIDO)
  await rechaza(servicio.actualizar('prueba.cantidad', 5), CODIGOS_PARAMETROS.VERSION_REQUERIDA)
  await rechaza(servicio.actualizar('prueba.cantidad', 5, 'no-es-fecha'), CODIGOS_PARAMETROS.VERSION_REQUERIDA)
  await rechaza(servicio.actualizar('prueba.inexistente', 5, version), CODIGOS_PARAMETROS.DESCONOCIDO)
  assert.equal(db.filas.get('prueba.cantidad').valor, 3, 'ninguna escritura rechazada modificó el valor')
  const resultado = await servicio.actualizar('prueba.cantidad', 5, version)
  assert.equal(resultado.valor, 5)
  assert.equal(await servicio.obtener('prueba.cantidad'), 5)
})

test('control de concurrencia: la segunda escritura con la versión vieja se rechaza (409) y la versión siempre crece', async () => {
  const db = crearDbMemoria()
  const fijo = new Date('2026-12-02T10:00:00.000Z')
  const { servicio } = crearServicio(db, { ahora: () => fijo })
  await servicio.inicializar()
  const v0 = (await servicio.listar())[0].version
  const clave = (await servicio.listar())[0].clave
  const valorNuevo = (clave === 'prueba.activo') ? false : undefined
  assert.equal(clave, 'prueba.activo')
  const a = await servicio.actualizar(clave, valorNuevo, v0)
  assert.ok(new Date(a.version) > new Date(v0), 'aunque el reloj no avance, la versión crece')
  await assert.rejects(servicio.actualizar(clave, true, v0), (error) => error.code === CODIGOS_PARAMETROS.MODIFICADO && error.status === 409)
  assert.equal(db.filas.get(clave).valor, false, 'la escritura obsoleta no pisó la vigente')
})

test('una clave obsoleta no se puede consultar ni modificar, pero su registro permanece', async () => {
  const antes = new Date('2026-01-01T00:00:00.000Z')
  const db = crearDbMemoria([{ clave: 'prueba.vieja', valor: 1, created_at: antes, updated_at: antes }])
  const { servicio } = crearServicio(db)
  await rechaza(servicio.obtener('prueba.vieja'), CODIGOS_PARAMETROS.DESCONOCIDO)
  await rechaza(servicio.actualizar('prueba.vieja', 2, antes.toISOString()), CODIGOS_PARAMETROS.DESCONOCIDO)
  assert.equal(db.filas.get('prueba.vieja').valor, 1)
  assert.equal((await servicio.listar()).some((p) => p.clave === 'prueba.vieja'), false, 'no se muestra')
})

test('la migración sólo crea compras_parametros con cuatro campos y el esquema Prisma coincide; sin parámetros reales sembrados', () => {
  const raiz = join(import.meta.dirname, '..', 'prisma')
  const carpetas = readdirSync(join(raiz, 'migrations')).filter((n) => /parametros/.test(n))
  assert.deepEqual(carpetas, ['20261202000000_parametros_empresa'])
  const sql = readFileSync(join(raiz, 'migrations', carpetas[0], 'migration.sql'), 'utf8')
  assert.equal((sql.match(/CREATE TABLE/g) ?? []).length, 1)
  assert.doesNotMatch(sql.replace(/^--.*$/gm, ''), /INSERT|ALTER TABLE|DROP TABLE|UPDATE /i)
  const columnas = [...sql.matchAll(/^\s+"(\w+)" /gm)].map((m) => m[1])
  assert.deepEqual(columnas, ['clave', 'valor', 'created_at', 'updated_at'])
  assert.match(readFileSync(join(raiz, 'schema.prisma'), 'utf8'), /model compras_parametros \{\s+clave\s+String\s+@id[\s\S]*?valor\s+Json\s+@db\.JsonB[\s\S]*?created_at[\s\S]*?updated_at[\s\S]*?\}/)
})

test('la inicialización es independiente: lógica exportable, envoltura mínima, verificación sin --execute y confirmación para escribir', async () => {
  const raiz = join(import.meta.dirname, '..')
  const logica = readFileSync(join(raiz, 'src', 'services', 'inicializacionParametrosEmpresas.js'), 'utf8')
  assert.ok(logica.includes('opciones.ejecutar ? await servicio.inicializar() : await servicio.verificar()'))
  assert.doesNotMatch(logica, /deleteMany|\.delete\(|DROP |TRUNCATE/i)
  const envoltura = readFileSync(join(raiz, 'scripts', 'inicializarParametros.mjs'), 'utf8')
  assert.ok(envoltura.includes('ejecutarInicializacionParametros(process.argv.slice(2)'))
  assert.doesNotMatch(envoltura, /\.inicializar\(|\.verificar\(|crearServicioParametros/, 'la envoltura no contiene lógica')
  const { ejecutarInicializacionParametros } = await import('../src/services/inicializacionParametrosEmpresas.js')
  const db = crearDbMemoria()
  // La base en memoria sólo tiene parámetros: los registros de Tesorería se prueban en tesoreria.test.mjs.
  const tesoreria = { verificar: async () => ({ faltantes: [] }), inicializar: async () => ({ faltantes: [], creados: [] }) }
  const dependencias = { obtenerDb: () => db, listarBasesActivas: async () => ['empresa_x'], catalogo, registrar: () => {}, tesoreria }
  await assert.rejects(ejecutarInicializacionParametros([], dependencias), /exactamente una opción/)
  await assert.rejects(ejecutarInicializacionParametros(['--database', 'b', '--empresas-activas'], dependencias), /exactamente una opción/)
  await assert.rejects(ejecutarInicializacionParametros(['--database', 'b', '--execute'], dependencias), /--confirm-database/)
  await assert.rejects(ejecutarInicializacionParametros(['--database', 'b', '--execute', '--confirm-database', 'otra'], dependencias), /--confirm-database/)
  await assert.rejects(ejecutarInicializacionParametros(['--empresas-activas', '--execute'], dependencias), /--confirm-all/)
  assert.equal(db.filas.size, 0, 'ninguna combinación rechazada escribió')
  const verificacion = await ejecutarInicializacionParametros(['--database', 'b'], dependencias)
  assert.equal(db.filas.size, 0, 'sin --execute no escribe')
  assert.equal(verificacion.codigoSalida, 1)
})
