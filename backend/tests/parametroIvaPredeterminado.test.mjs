import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CATALOGO_PARAMETROS,
  CLAVE_IVA_ALICUOTA_PREDETERMINADA as CLAVE,
  CODIGOS_PARAMETROS as C,
  crearCatalogoParametros,
  esPorcentajeCanonico,
  ORIGENES_OPCIONES,
  ParametrosError,
  validarValorParametro,
} from '../src/domain/parametros/catalogoParametros.js'
import { crearObtenerContextoEmpresa } from '../src/controllers/auth.controller.js'
import { crearControladoresParametros, NIVELES_ADMIN_EMPRESA } from '../src/controllers/parametros.controller.js'
import { canonicalizarPorcentaje, crearResolverOpciones, opcionesIvaAlicuotas } from '../src/services/opcionesParametrosService.js'
import { crearServicioParametros } from '../src/services/parametrosEmpresaService.js'

// Etapa 3.1: parámetro «Alícuota de IVA predeterminada» (selección con opciones del catálogo de IVA de la empresa). Bases y catálogo de IVA SIMULADOS.

const DEFINICION = CATALOGO_PARAMETROS.porClave.get(CLAVE)
const CATALOGO_IVA = [{ ivaTiposID: 7, alicuota: '0.00' }, { ivaTiposID: 8, alicuota: 10.5 }, { ivaTiposID: 9, alicuota: '21.000000' }, { ivaTiposID: 10, alicuota: 21 }, { ivaTiposID: 11, alicuota: 27 }]
const rechaza = (promesa, codigo, status) => assert.rejects(promesa, (error) => error instanceof ParametrosError && error.code === codigo && (status === undefined || error.status === status))

const crearDbMemoria = () => {
  const filas = new Map()
  return {
    filas,
    compras_parametros: {
      findMany: async () => [...filas.values()].map((fila) => ({ ...fila })),
      findUnique: async ({ where }) => (filas.has(where.clave) ? { ...filas.get(where.clave) } : null),
      createMany: async ({ data }) => { for (const fila of data) if (!filas.has(fila.clave)) filas.set(fila.clave, { ...fila }); return { count: data.length } },
      updateMany: async ({ where, data }) => {
        const fila = filas.get(where.clave)
        if (!fila || fila.updated_at.getTime() !== where.updated_at.getTime()) return { count: 0 }
        Object.assign(fila, data)
        return { count: 1 }
      },
    },
  }
}
const servicio = (db, resolverOpciones) => crearServicioParametros({ db, resolverOpciones, registrar: () => {}, ahora: () => new Date('2026-12-03T10:00:00.000Z') })
const conCatalogo = (porcentajes = ['0', '10.5', '21', '27']) => async (origen) => { assert.equal(origen, ORIGENES_OPCIONES.IVA_ALICUOTAS); return porcentajes }

test('definición real: selección con origen IVA_ALICUOTAS, nivel EMPRESA, inicial "21", sección «Ingreso de comprobantes» y sin opciones copiadas en Node', () => {
  assert.equal(CATALOGO_PARAMETROS.definiciones.length, 1)
  assert.equal(DEFINICION.tipo, 'seleccion')
  assert.equal(DEFINICION.origenOpciones, 'IVA_ALICUOTAS')
  assert.equal(DEFINICION.nivelAcceso, 'EMPRESA')
  assert.equal(DEFINICION.valorPredeterminado, '21')
  assert.equal(DEFINICION.seccion, 'Ingreso de comprobantes')
  assert.equal(DEFINICION.nombre, 'Alícuota de IVA predeterminada')
  assert.equal(DEFINICION.opciones, undefined, 'las alícuotas no se duplican en el catálogo de Node')
})

test('validación estática: sólo el formato del porcentaje canónico (no consulta a WinDev)', () => {
  for (const bueno of ['0', '21', '10.5', '2.5', '27', '100', '0.001']) assert.deepEqual(validarValorParametro(DEFINICION, bueno), { ok: true }, bueno)
  for (const malo of ['21.0', '21.00', '021', '', ' 21', '21 ', '-1', '101', '100.5', '1e1', '10,5', '.5', '5.', 21, null, undefined, true]) assert.equal(validarValorParametro(DEFINICION, malo).ok, false, String(malo))
  assert.equal(esPorcentajeCanonico('0.0001'), false, 'a lo sumo tres decimales')
})

test('las definiciones con origen de opciones se validan: origen conocido, sin opciones propias y sólo en la selección', () => {
  const base = { nombre: 'N', descripcion: 'D', seccion: 'S', nivelAcceso: 'EMPRESA' }
  assert.doesNotThrow(() => crearCatalogoParametros([{ ...base, clave: 'p.ok', tipo: 'seleccion', origenOpciones: 'IVA_ALICUOTAS', valorPredeterminado: '21' }]))
  for (const definicion of [
    { ...base, clave: 'p.a', tipo: 'seleccion', origenOpciones: 'OTRO', valorPredeterminado: '21' },
    { ...base, clave: 'p.b', tipo: 'seleccion', origenOpciones: 'IVA_ALICUOTAS', opciones: ['21'], valorPredeterminado: '21' },
    { ...base, clave: 'p.c', tipo: 'texto', origenOpciones: 'IVA_ALICUOTAS', valorPredeterminado: 'x' },
    { ...base, clave: 'p.d', tipo: 'seleccion', origenOpciones: 'IVA_ALICUOTAS', valorPredeterminado: 21 },
  ]) assert.throws(() => crearCatalogoParametros([definicion]), (error) => error.code === C.DEFINICION_INVALIDA, definicion.clave)
})

test('canonicalización del catálogo de IVA: porcentajes en texto canónico, sin duplicados y ordenados numéricamente', () => {
  assert.equal(canonicalizarPorcentaje('21.000000'), '21')
  assert.equal(canonicalizarPorcentaje(10.5), '10.5')
  assert.equal(canonicalizarPorcentaje('0.00'), '0')
  assert.equal(canonicalizarPorcentaje('2.500000'), '2.5')
  for (const mala of [null, undefined, '', 'abc', -1, 101, '1e400', Number.NaN, true]) assert.equal(canonicalizarPorcentaje(mala), null, String(mala))
  assert.deepEqual(opcionesIvaAlicuotas([...CATALOGO_IVA, { alicuota: null }, {}, null]), ['0', '10.5', '21', '27'])
  assert.deepEqual(opcionesIvaAlicuotas([]), [])
})

test('el resolvedor lee el catálogo de IVA de la empresa por su URL; si falla, informa OPCIONES_NO_DISPONIBLES y nunca devuelve una lista propia', async () => {
  let consultada
  const ok = crearResolverOpciones({ windevApiUrl: 'http://empresa.test', obtenerTipos: async ({ windevApiUrl }) => { consultada = windevApiUrl; return CATALOGO_IVA } })
  assert.deepEqual(await ok(ORIGENES_OPCIONES.IVA_ALICUOTAS), ['0', '10.5', '21', '27'])
  assert.equal(consultada, 'http://empresa.test')
  const caido = crearResolverOpciones({ windevApiUrl: 'http://empresa.test', obtenerTipos: async () => { throw new Error('WinDev no responde') }, registrar: () => {} })
  await rechaza(caido(ORIGENES_OPCIONES.IVA_ALICUOTAS), C.OPCIONES_NO_DISPONIBLES, 503)
  await rechaza(ok('DESCONOCIDO'), C.OPCIONES_NO_DISPONIBLES)
})

test('inicializa con "21" y los valores vigentes lo entregan sin consultar el catálogo de IVA', async () => {
  const db = crearDbMemoria()
  let consultas = 0
  const svc = servicio(db, async () => { consultas += 1; return ['21'] })
  await svc.inicializar()
  assert.equal(db.filas.get(CLAVE).valor, '21')
  assert.deepEqual(await svc.valoresVigentes(), { [CLAVE]: '21' })
  assert.equal(consultas, 0)
})

test('valores vigentes: un parámetro ausente o con valor inválido no figura (no se inventa ni se completa)', async () => {
  const db = crearDbMemoria()
  const svc = servicio(db)
  assert.deepEqual(await svc.valoresVigentes(), {}, 'ausente')
  db.filas.set(CLAVE, { clave: CLAVE, valor: 21, created_at: new Date(), updated_at: new Date() })
  assert.deepEqual(await svc.valoresVigentes(), {}, 'inválido (número en lugar de texto canónico)')
  db.filas.get(CLAVE).valor = '21.00'
  assert.deepEqual(await svc.valoresVigentes(), {})
})

test('listar: ofrece las opciones vigentes del catálogo; un valor que ya no existe se informa sin reemplazarse', async () => {
  const db = crearDbMemoria()
  await servicio(db).inicializar()
  const [normal] = await servicio(db, conCatalogo()).listar()
  assert.deepEqual(normal.opciones, ['0', '10.5', '21', '27'])
  assert.equal(normal.valor, '21')
  assert.equal(normal.estado, 'VALIDO')
  assert.equal(normal.fueraDeOpciones, undefined)
  const [sin21] = await servicio(db, conCatalogo(['0', '10.5'])).listar()
  assert.equal(sin21.fueraDeOpciones, true)
  assert.equal(sin21.valor, '21', 'no se sustituye por otra alícuota')
  assert.equal(db.filas.get(CLAVE).valor, '21')
})

test('listar: sin acceso al catálogo de IVA las opciones quedan en null con el código, y el valor guardado se muestra igual', async () => {
  const db = crearDbMemoria()
  await servicio(db).inicializar()
  const caido = async () => { throw new ParametrosError(C.OPCIONES_NO_DISPONIBLES, 'x', 503) }
  for (const resolver of [caido, undefined]) {
    const [parametro] = await servicio(db, resolver).listar()
    assert.equal(parametro.opciones, null)
    assert.equal(parametro.opcionesError, C.OPCIONES_NO_DISPONIBLES)
    assert.equal(parametro.valor, '21')
    assert.equal(parametro.fueraDeOpciones, undefined)
  }
})

test('actualizar: acepta un porcentaje del catálogo; rechaza uno inexistente, mal formado o cuando el catálogo no está disponible', async () => {
  const db = crearDbMemoria()
  await servicio(db).inicializar()
  const version = db.filas.get(CLAVE).updated_at.toISOString()
  await rechaza(servicio(db, conCatalogo()).actualizar(CLAVE, '5', version), C.VALOR_INVALIDO, 422)
  await rechaza(servicio(db, conCatalogo()).actualizar(CLAVE, '10.50', version), C.VALOR_INVALIDO, 422)
  await rechaza(servicio(db, conCatalogo()).actualizar(CLAVE, 10.5, version), C.VALOR_INVALIDO, 422)
  await rechaza(servicio(db, async () => { throw new ParametrosError(C.OPCIONES_NO_DISPONIBLES, 'x', 503) }).actualizar(CLAVE, '10.5', version), C.OPCIONES_NO_DISPONIBLES, 503)
  await rechaza(servicio(db).actualizar(CLAVE, '10.5', version), C.OPCIONES_NO_DISPONIBLES, 503)
  assert.equal(db.filas.get(CLAVE).valor, '21', 'ningún intento fallido modificó el valor')
  const guardado = await servicio(db, conCatalogo()).actualizar(CLAVE, '10.5', version)
  assert.equal(guardado.valor, '10.5')
  assert.equal(db.filas.get(CLAVE).valor, '10.5')
})

test('la cadena real de controladores entrega las opciones y valida contra el catálogo de la empresa de la petición', async () => {
  const db = crearDbMemoria()
  await servicio(db).inicializar()
  const visto = []
  const controladores = crearControladoresParametros({
    niveles: NIVELES_ADMIN_EMPRESA,
    crearServicio: (base, { windevApiUrl }) => { visto.push(windevApiUrl); return servicio(base, conCatalogo()) },
  })
  const req = { prismaEmpresa: db, contextoEmpresa: { windevApiUrl: 'http://empresa.test' } }
  let cuerpo
  await controladores.listar(req, { json: (valor) => { cuerpo = valor } }, (error) => { throw error })
  assert.deepEqual(cuerpo.parametros[0].opciones, ['0', '10.5', '21', '27'])
  await controladores.actualizar({ ...req, params: { clave: CLAVE }, body: { valor: '27', version: db.filas.get(CLAVE).updated_at.toISOString() } }, { json: (valor) => { cuerpo = valor } }, (error) => { throw error })
  assert.equal(cuerpo.parametro.valor, '27')
  assert.deepEqual(visto, ['http://empresa.test', 'http://empresa.test'])
})

test('contexto de la empresa: entrega los valores vigentes; ante cualquier falla no impide ingresar y marca los parámetros como no disponibles', async () => {
  const empresa = { empresaId: 'e1', razonSocial: 'E', cuit: '30', postgresDatabase: 'bd', windevApiUrl: 'http://e.test' }
  const responder = async (manejador) => { let cuerpo; await manejador({ contextoEmpresa: empresa }, { json: (valor) => { cuerpo = valor } }); return cuerpo }
  const ok = await responder(crearObtenerContextoEmpresa({ obtenerPrisma: () => ({}), crearServicio: () => ({ valoresVigentes: async () => ({ [CLAVE]: '21' }) }) }))
  assert.deepEqual(ok.parametros, { [CLAVE]: '21' })
  assert.equal(ok.parametrosError, undefined)
  const sinTabla = await responder(crearObtenerContextoEmpresa({
    obtenerPrisma: () => ({}),
    crearServicio: () => ({ valoresVigentes: async () => { throw new ParametrosError(C.ALMACEN_NO_DISPONIBLE, 'x') } }),
    registrar: () => {},
  }))
  assert.equal(sinTabla.parametros, null)
  assert.equal(sinTabla.parametrosError, C.ALMACEN_NO_DISPONIBLE)
  assert.equal(sinTabla.empresa.id, 'e1')
  const sinBase = await responder(crearObtenerContextoEmpresa({ obtenerPrisma: () => { throw new Error('sin conexión') }, registrar: () => {} }))
  assert.equal(sinBase.parametros, null)
  assert.equal(sinBase.parametrosError, 'PARAMETROS_NO_DISPONIBLES')
})
