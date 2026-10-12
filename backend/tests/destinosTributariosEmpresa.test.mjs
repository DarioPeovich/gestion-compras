import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { crearRegistrarComprobante } from '../src/controllers/comprobantes.controller.js'
import { crearGetTributos } from '../src/controllers/tributos.controller.js'
import { CatalogoTributarioNoDisponibleError } from '../src/services/catalogoTributarioEmpresaService.js'
import {
  CODIGOS_DESTINO_TRIBUTARIO,
  DestinoTributarioEmpresaError,
  describirDestinosTributariosEmpresa,
  destinosTributariosRequeridos,
  leerDestinosTributariosEmpresa,
  resolverDestinosTributariosRequeridos,
} from '../src/services/destinosTributariosEmpresaService.js'

// 4.4-C — ICL, IDC e impuesto interno se registran con el tributo y el rol que cada empresa configuró
// para su destino (compras_tributos_destino_empresa). Un ID local nunca significa un destino.

const EMPRESA_A = { ICL: [8, 1], IDC: [9, 1], IMP_INTERNO: [4, 1], otro: 5 }
const EMPRESA_B = { ICL: [108, 1], IDC: [109, 1], IMP_INTERNO: [104, 1], otro: 105 }
const destinosDe = (empresa) => new Map(['ICL', 'IDC', 'IMP_INTERNO'].map((destino) => [
  destino, { tributoSesId: empresa[destino][0], tributosRolesID: empresa[destino][1] },
]))
const catalogoDe = (empresa) => ({
  tributos: new Set([empresa.ICL[0], empresa.IDC[0], empresa.IMP_INTERNO[0], empresa.otro]),
  roles: new Set([1, 2]),
})
const dbConFilas = (filas) => ({ compras_tributos_destino_empresa: { findMany: async () => filas } })

// ═════════════ Servicio ═════════════
test('lectura: una fila por destino; una fila inválida invalida la configuración, nunca se descarta', async () => {
  const destinos = await leerDestinosTributariosEmpresa({ db: dbConFilas([
    { destino: 'ICL', tributo_ses_id: 108, tributos_roles_id: 1 },
    { destino: 'IMP_INTERNO', tributo_ses_id: 104, tributos_roles_id: 1 },
  ]) })
  assert.deepEqual([...destinos], [['ICL', { tributoSesId: 108, tributosRolesID: 1 }], ['IMP_INTERNO', { tributoSesId: 104, tributosRolesID: 1 }]])
  for (const fila of [
    { destino: 'IVA', tributo_ses_id: 1, tributos_roles_id: 1 },
    { destino: 'ICL', tributo_ses_id: 0, tributos_roles_id: 1 },
    { destino: 'ICL', tributo_ses_id: 8, tributos_roles_id: null },
  ]) {
    await assert.rejects(leerDestinosTributariosEmpresa({ db: dbConFilas([fila]) }),
      (error) => error instanceof DestinoTributarioEmpresaError && error.codigo === CODIGOS_DESTINO_TRIBUTARIO.INVALIDO)
  }
})

test('resolución: ausente, incompleta y obsoleta se distinguen; sin importes no se exige nada', () => {
  const catalogo = catalogoDe(EMPRESA_B)
  assert.deepEqual(destinosTributariosRequeridos({ ICL: '0.000000', IDC: 0, IMP_INTERNO: '12.5' }), ['IMP_INTERNO'])
  assert.equal(resolverDestinosTributariosRequeridos({ destinos: new Map(), requeridos: [], catalogo: null }).size, 0)
  const rechaza = (destinos, requeridos, cat, codigo) => assert.throws(
    () => resolverDestinosTributariosRequeridos({ destinos, requeridos, catalogo: cat }),
    (error) => error instanceof DestinoTributarioEmpresaError && error.codigo === codigo && error.status === 422,
  )
  rechaza(new Map(), ['ICL'], catalogo, CODIGOS_DESTINO_TRIBUTARIO.AUSENTE)
  rechaza(new Map([['IDC', { tributoSesId: 109, tributosRolesID: 1 }]]), ['ICL'], catalogo, CODIGOS_DESTINO_TRIBUTARIO.INCOMPLETO)
  for (const obsoleto of [
    { tributoSesId: 999, tributosRolesID: 1 }, // tributo inexistente
    { tributoSesId: 108, tributosRolesID: 7 }, // rol inexistente
  ]) rechaza(new Map([['ICL', obsoleto]]), ['ICL'], catalogo, CODIGOS_DESTINO_TRIBUTARIO.INVALIDO)
  rechaza(new Map([['ICL', { tributoSesId: 108, tributosRolesID: 3 }]]), ['ICL'],
    { ...catalogo, roles: new Set([1, 2, 3]) }, CODIGOS_DESTINO_TRIBUTARIO.INVALIDO) // rol no soportado
})

test('contrato de lectura: estado por destino validado contra el catálogo actual', async () => {
  const db = dbConFilas([
    { destino: 'ICL', tributo_ses_id: 108, tributos_roles_id: 1 },
    { destino: 'IDC', tributo_ses_id: 999, tributos_roles_id: 1 },
  ])
  assert.deepEqual(await describirDestinosTributariosEmpresa({ db, cargarCatalogo: async () => catalogoDe(EMPRESA_B) }), {
    ICL: { estado: 'CONFIGURADO', tributoSesId: 108, tributosRolesID: 1 },
    IDC: { estado: 'INVALIDO' },
    IMP_INTERNO: { estado: 'NO_CONFIGURADO' },
  })
  const caido = await describirDestinosTributariosEmpresa({ db, cargarCatalogo: async () => { throw new CatalogoTributarioNoDisponibleError() } })
  assert.deepEqual(caido.ICL, { estado: 'NO_VERIFICABLE' })
  let consultas = 0
  await describirDestinosTributariosEmpresa({ db: dbConFilas([]), cargarCatalogo: async () => { consultas += 1 } })
  assert.equal(consultas, 0, 'sin configuración no se consulta el catálogo')

  const salida = {}
  const res = { json: (cuerpo) => { salida.cuerpo = cuerpo } }
  const fetchAnterior = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify([{ tributosSubTablaID: 108 }]), { status: 200 })
  try {
    await crearGetTributos({ cargarCatalogoTributario: async () => catalogoDe(EMPRESA_B) })(
      { prismaEmpresa: db, contextoEmpresa: { windevApiUrl: 'http://windev.test/' } }, res, (error) => assert.fail(error))
  } finally {
    globalThis.fetch = fetchAnterior
  }
  assert.equal(salida.cuerpo.ok, true)
  assert.equal(salida.cuerpo.destinosTributarios.ICL.tributoSesId, 108)
})

// ═════════════ Registro ═════════════
// Ingreso con una línea combustible (ICL e IDC) y una no combustible (impuesto interno), más una
// percepción informada con su propio ID local.
const cuerpo = (empresa, cambios = {}) => ({
  comprobante_tipo_id: 1, proveedor_id: 7, punto_venta: 1, numero_comprobante: 123, fecha: '2026-10-01', fecha_vto: '2026-10-31',
  periodo_fiscal: '10/2026', subtotal: 975, total: 1279.75, usuario_id: 1, usuario_nombre: 'Operador', modo_ingreso: 'detallado',
  items: [
    {
      hfsql_articulos_id: 1001, articulo_codigo: null, articulo_descrip: 'Artículo combustible', cantidad: 10, precio_costo: 87.5,
      ajuste_precision_neto: '0.000000', importe_linea: 1, iva_tipo_id: '5', alicuota_iva: 21, importe_iva: 1,
      importe_icl: 0, importe_idc: 0, importe_imp_interno: 0, es_combustible: true, icl_unit: 4.25, idc_unit: 0.75,
      imp_interno_monto: 0, actualizar_costo: false, codigo_proveedor: null, actualizar_codigo_proveedor: false,
    },
    {
      hfsql_articulos_id: 1002, articulo_codigo: null, articulo_descrip: 'Artículo con impuesto interno', cantidad: 2, precio_costo: 50,
      ajuste_precision_neto: '0.000000', importe_linea: 1, iva_tipo_id: '5', alicuota_iva: 21, importe_iva: 1,
      importe_icl: 0, importe_idc: 0, importe_imp_interno: 0, es_combustible: false, icl_unit: 0, idc_unit: 0,
      imp_interno_monto: 10, actualizar_costo: false, codigo_proveedor: null, actualizar_codigo_proveedor: false,
    },
  ],
  tributos: [{ tributo_id: empresa.otro, tributos_roles_id: 2, importe: 30 }],
  iva_detalle_manual: [{ iva_tipo_id: '5', alicuota: 21, base_imponible: 975, importe_iva: 204.75 }],
  // Pie fiscal según el contrato de NuevoComprobante: imp_interno es el agregado de impuestos internos
  // (ICL 42.50 + IDC 7.50 + no combustible 20.00); icl e idc son su desglose. Sin diferencia aceptada.
  pie_otros: { icl: 42.5, idc: 7.5, imp_interno: 70, iibb: 0, munic: 0 },
  actualizar_stock: false, deposito_id: null, remitos_ids: [],
  ...cambios,
})
const crearDb = () => {
  const comprometido = []
  return {
    comprometido,
    compras_comprobantes_tipo: {
      findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A', cbte_fiscal: true, factor: 1, hfsql_comprobante_tipo_id: 3 }),
    },
    $transaction: async (callback) => {
      const pendiente = []
      const registrar = (operacion, resultado = {}) => async (args) => { pendiente.push({ operacion, args }); return resultado }
      const resultado = await callback({
        compras_comprobantes: { create: async (args) => { pendiente.push({ operacion: 'comprobante.create', args }); return { id: 55, ...args.data } } },
        compras_comprobantes_detalle: { createMany: registrar('detalle.createMany') },
        compras_comprobantes_iva_detalle: { createMany: registrar('iva.createMany') },
        compras_comprobantes_tributos_detalle: { createMany: registrar('tributos.createMany') },
        compras_remitos_asociados: { createMany: registrar('remitos.createMany') },
        compras_cc_movimientos: { findFirst: async () => null, create: registrar('cc.create') },
      })
      comprometido.push(...pendiente)
      return resultado
    },
  }
}
const registrar = async ({ empresa, destinos = destinosDe(empresa), catalogo = () => catalogoDe(empresa), body = cuerpo(empresa) }) => {
  const db = crearDb()
  const llamadas = { catalogo: 0 }
  const salida = { status: null, json: null, error: null }
  const res = { status: (codigo) => { salida.status = codigo; return res }, json: (valor) => { salida.json = valor; return res } }
  await crearRegistrarComprobante({
    cargarCatalogoTributario: async () => { llamadas.catalogo += 1; return catalogo() },
    leerDestinosTributarios: async () => destinos,
  })({ prismaEmpresa: db, body, contextoEmpresa: { windevApiUrl: 'http://windev.test/' }, auth: { usuarioId: '22222222-2222-4222-8222-222222222222' } },
    res, (error) => { salida.error = error })
  return { ...salida, db, llamadas }
}
const filasTributos = (db) => (db.comprometido.find((item) => item.operacion === 'tributos.createMany')?.args.data ?? [])
  .map((fila) => [fila.tributo_id, fila.tributos_roles_id, fila.importe])

test('Empresa A y Empresa B: mismo cálculo; cada una registra con sus propios IDs locales', async () => {
  const a = await registrar({ empresa: EMPRESA_A })
  const b = await registrar({ empresa: EMPRESA_B })
  assert.equal(a.status, 201, JSON.stringify(a.json ?? a.error?.message))
  assert.equal(b.status, 201)
  assert.deepEqual(filasTributos(a.db), [[8, 1, '42.500000'], [9, 1, '7.500000'], [4, 1, '70.000000'], [5, 2, '30.000000']])
  assert.deepEqual(filasTributos(b.db), [[108, 1, '42.500000'], [109, 1, '7.500000'], [104, 1, '70.000000'], [105, 2, '30.000000']])
  const cabecera = (r) => r.db.comprometido.find((item) => item.operacion === 'comprobante.create').args.data
  assert.equal(cabecera(a).total, '1279.750000', 'total exacto sin diferencia aceptada')
  assert.equal(cabecera(a).total, cabecera(b).total)
  assert.equal(cabecera(a).diferencia_aceptada_por_usuario_id, null)
  assert.deepEqual(filasTributos(a.db).map(([, rol, importe]) => [rol, importe]), filasTributos(b.db).map(([, rol, importe]) => [rol, importe]),
    'sólo cambian las identidades locales')
  assert.equal(a.llamadas.catalogo, 1, 'el catálogo se carga una vez, antes de la transacción')
})

test('intercambio adverso: el 8 es otro tributo y el ICL es el 108; el 8 no se registra como ICL', async () => {
  const empresa = { ICL: [108, 1], IDC: [109, 1], IMP_INTERNO: [104, 1], otro: 8 }
  const r = await registrar({ empresa })
  assert.equal(r.status, 201)
  assert.deepEqual(filasTributos(r.db), [[108, 1, '42.500000'], [109, 1, '7.500000'], [104, 1, '70.000000'], [8, 2, '30.000000']])
})

test('configuración faltante, incompleta u obsoleta con importe no cero: 422 sin escrituras', async () => {
  const casos = [
    [new Map(), CODIGOS_DESTINO_TRIBUTARIO.AUSENTE],
    [new Map([['ICL', { tributoSesId: 8, tributosRolesID: 1 }]]), CODIGOS_DESTINO_TRIBUTARIO.INCOMPLETO],
    [new Map([...destinosDe(EMPRESA_A), ['IDC', { tributoSesId: 999, tributosRolesID: 1 }]]), CODIGOS_DESTINO_TRIBUTARIO.INVALIDO],
    [new Map([...destinosDe(EMPRESA_A), ['IDC', { tributoSesId: 9, tributosRolesID: 7 }]]), CODIGOS_DESTINO_TRIBUTARIO.INVALIDO],
  ]
  for (const [destinos, codigo] of casos) {
    const r = await registrar({ empresa: EMPRESA_A, destinos })
    assert.equal(r.status, 422, codigo)
    assert.equal(r.json.codigo, codigo)
    assert.match(r.json.error, /destino/i)
    assert.deepEqual(r.db.comprometido, [], 'cero escrituras')
  }
})

test('catálogo no disponible: 503 seguro sin escrituras', async () => {
  const r = await registrar({ empresa: EMPRESA_A, catalogo: () => { throw new CatalogoTributarioNoDisponibleError() } })
  assert.equal(r.status, 503)
  assert.deepEqual(r.db.comprometido, [])
})

test('los tres destinos en cero no exigen configuración ni catálogo', async () => {
  const sinEspeciales = cuerpo(EMPRESA_A, {
    items: cuerpo(EMPRESA_A).items.map((item) => ({ ...item, es_combustible: false, icl_unit: 0, idc_unit: 0, imp_interno_monto: 0 })),
    pie_otros: { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0 },
    total: 1209.75,
  })
  const r = await registrar({ empresa: EMPRESA_A, destinos: new Map(), body: sinEspeciales })
  assert.equal(r.status, 201, JSON.stringify(r.json))
  assert.equal(r.llamadas.catalogo, 0)
  assert.deepEqual(filasTributos(r.db), [[5, 2, '30.000000']])
})

test('un tributo informado con la identidad de un destino calculado se rechaza: no se cuenta dos veces', async () => {
  const body = cuerpo(EMPRESA_B, { tributos: [{ tributo_id: 108, tributos_roles_id: 1, importe: 42.5 }], total: 1322.25 })
  const r = await registrar({ empresa: EMPRESA_B, body })
  assert.equal(r.status, 400)
  assert.deepEqual(r.db.comprometido, [])
})

test('estático: el registro y la precarga V2 no deciden ICL/IDC/impuesto interno por IDs fijos', async () => {
  const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
  const controlador = await leer('../src/controllers/comprobantes.controller.js')
  const adaptador = await leer('../../frontend/src/services/adaptadorDocumentoComprobante.js')
  for (const [nombre, fuente] of [['controlador', controlador], ['adaptador', adaptador]]) {
    assert.doesNotMatch(fuente, /TRIBUTO_(SES_)?(ICL|IDC|IMP_INTERNO)\s*=/, `${nombre}: constante de ID fijo`)
    assert.doesNotMatch(fuente, /(tributoSesId|tributo_id|tributosSubTablaID)\s*===?\s*[489]\b/, `${nombre}: comparación con un ID fijo`)
    assert.doesNotMatch(fuente, /tributo_id:\s*[489]\b/, `${nombre}: fila con un ID fijo`)
  }
  assert.match(controlador, /destinosTributarios\.get\(destino\)\.tributoSesId/)
})
