import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  crearRegistrarComprobante,
  getTiposComprobante,
  reconciliarPendientes,
  registrarComprobante,
  verificarDuplicado,
} from '../src/controllers/comprobantes.controller.js'
import {
  desconectarPrismasEmpresa,
  obtenerPrismaEmpresa,
} from '../src/config/prismaEmpresaManager.js'

const URL_A = 'http://comprobantes-a.test'
const URL_B = 'https://comprobantes-b.test/instalacion'
const DOCUMENTO_ID = '11111111-1111-4111-8111-111111111111'
const USUARIO_ID = '22222222-2222-4222-8222-222222222222'
const SUPLANTADO = '99999999-9999-4999-8999-999999999999'

const datosDocumentoConfirmado = () => ({
  tipoDocumento: { estadoResolucion: 'RESUELTO', codigoSesResuelto: 'FacCmp_A' },
  proveedorResuelto: { estado: 'RESUELTO', proveedorId: 10 },
  lineas: [{
    tipoLinea: 'ARTICULO',
    resolucionArticulo: { estado: 'RESUELTO', articuloId: 500 },
  }],
})

const datosDocumentoV2Confirmado = (total = '24.200000') => {
  const datos = datosDocumentoConfirmado()
  datos.schemaVersion = 'compras_documento_v2'
  datos.resultadoRevision = { version: 1, estado: 'RESUELTO', confirmadoPorOperador: true, motivosContingencia: [] }
  datos.totalesExtraidos = { total, tributosTotalesExtraidos: [] }
  datos.tributosGlobalesExtraidos = []
  datos.ivaExtraido = []
  datos.resolucionesPieFactura = [{
    claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE',
    tipoResolucion: 'ESTRUCTURAL',
    conceptoEstructural: 'TOTAL_COMPROBANTE',
    tributoSesId: null,
    tributosRolesID: null,
  }]
  datos.lineas[0].resolucionEconomica = {}
  return datos
}

const TIPO_FISCAL = {
  id: 1,
  descrip_abrev: 'FacCmp_A',
  cbte_fiscal: true,
  factor: 1,
  hfsql_comprobante_tipo_id: 31,
}

const TIPO_ND_INTERNA = {
  id: 11,
  descrip_abrev: 'NDInt_Cmp',
  cbte_fiscal: false,
  factor: 1,
  hfsql_comprobante_tipo_id: 51,
}

const TIPO_NC_INTERNA = {
  id: 12,
  descrip_abrev: 'NCInt_Cmp',
  cbte_fiscal: false,
  factor: -1,
  hfsql_comprobante_tipo_id: 52,
}

const bodyIntegrado = (cambios = {}) => ({
  comprobante_tipo_id: 1,
  proveedor_id: 10,
  punto_venta: 1,
  numero_comprobante: 100,
  fecha: '2026-08-18',
  fecha_vto: null,
  subtotal: 20,
  total: 24.2,
  observaciones: 'Prueba multiempresa',
  usuario_id: 3,
  usuario_nombre: 'Operador',
  actualizar_stock: true,
  deposito_id: 2,
  modo_ingreso: 'detallado',
  iva_detalle_manual: [{
    iva_tipo_id: 1,
    alicuota: 21,
    base_imponible: 20,
    importe_iva: 4.2,
  }],
  pie_otros: { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0 },
  periodo_fiscal: '08/2026',
  items: [{
    hfsql_articulos_id: 500,
    articulo_codigo: 'ART-500',
    articulo_descrip: 'Artículo 500',
    cantidad: 2,
    precio_costo: 10,
    importe_linea: 20,
    alicuota_iva: 21,
    iva_tipo_id: 1,
    importe_iva: 4.2,
    es_combustible: false,
    icl_unit: 0,
    idc_unit: 0,
    imp_interno_monto: 0,
    importe_icl: 0,
    importe_idc: 0,
    importe_imp_interno: 0,
    actualizar_costo: true,
    codigo_proveedor: null,
    actualizar_codigo_proveedor: false,
  }],
  percepciones: [],
  remitos_ids: [],
  windevApiUrl: URL_B,
  postgresDatabase: 'BD_INYECTADA',
  empresaId: 'empresa-inyectada',
  ...cambios,
})

const crearDb = ({
  nombre,
  tipo = TIPO_FISCAL,
  duplicado = null,
  pendientes = [],
  ultimoNumero = 0,
  documento = null,
  cierreDocumentoCount = 1,
  falloCabecera = null,
} = {}) => {
  const eventos = []
  const comprobanteBase = {
    id: nombre === 'BD_A' ? 101 : 202,
    proveedor_id: 10,
    comprobante_tipo_id: tipo.id,
    punto_venta: 1,
    numero_comprobante: 100,
    total: 24.2,
    saldo: 24.2,
    estado: 'CONFIRMADO',
    operacion_id: null,
    estado_integracion: 'NO_REQUIERE',
  }
  const tx = {
    $queryRaw: async (fragmentos) => {
      const sql = fragmentos.join('?')
      eventos.push(['numeracionSql', sql])
      const numero = /UPDATE public\.compras_formularios/.test(sql)
        ? ultimoNumero + 1
        : ultimoNumero
      return [{
        id: BigInt(tipo.id),
        puesto_emision_id: null,
        comprobante_tipo_id: tipo.id,
        prefijo_nro: tipo.id === 11 ? 1 : 2,
        ultimo_numero: BigInt(numero),
      }]
    },
    compras_comprobantes: {
      create: async ({ data }) => {
        eventos.push(['crearCabecera', data])
        if (falloCabecera) throw falloCabecera
        return { ...comprobanteBase, ...data }
      },
      update: async (args) => {
        eventos.push(['actualizarComprobanteTx', args])
        return { ...comprobanteBase, ...args.data }
      },
      delete: async (args) => eventos.push(['eliminarComprobante', args]),
    },
    compras_comprobantes_detalle: {
      createMany: async (args) => eventos.push(['crearDetalle', args]),
    },
    compras_comprobantes_iva_detalle: {
      createMany: async (args) => eventos.push(['crearIva', args]),
    },
    compras_comprobantes_tributos_detalle: {
      createMany: async (args) => eventos.push(['crearTributos', args]),
    },
    compras_remitos_asociados: {
      createMany: async (args) => eventos.push(['asociarRemitos', args]),
    },
    compras_cc_movimientos: {
      findFirst: async (args) => {
        eventos.push(['buscarUltimoMovimiento', args])
        return { saldo_acumulado: 50 }
      },
      create: async (args) => eventos.push(['crearMovimiento', args]),
      deleteMany: async (args) => eventos.push(['eliminarMovimientos', args]),
    },
    compras_documentos: {
      findUnique: async (args) => {
        eventos.push(['buscarDocumento', args])
        return documento
      },
      updateMany: async (args) => {
        eventos.push(['actualizarDocumento', args])
        return { count: cierreDocumentoCount }
      },
    },
  }

  return {
    nombre,
    eventos,
    compras_comprobantes_tipo: {
      findMany: async (args) => {
        eventos.push(['listarTipos', args])
        return [tipo]
      },
      findUnique: async (args) => {
        eventos.push(['buscarTipo', args])
        return tipo
      },
    },
    compras_comprobantes: {
      findFirst: async (args) => {
        eventos.push(['buscarDuplicado', args])
        return duplicado
      },
      findMany: async (args) => {
        eventos.push(['buscarPendientes', args])
        return pendientes
      },
      update: async (args) => eventos.push(['actualizarComprobante', args]),
    },
    compras_proveedores: {
      findUnique: async (args) => {
        eventos.push(['buscarProveedor', args])
        return { hfsql_proveedores_id: nombre === 'BD_A' ? 7001 : 8002 }
      },
    },
    $transaction: async (callback, opciones) => {
      eventos.push(['transaccion', { nombre, opciones }])
      return callback(tx)
    },
  }
}

const crearRes = () => ({
  statusCode: 200,
  body: undefined,
  status(codigo) {
    this.statusCode = codigo
    return this
  },
  json(body) {
    this.body = body
    return this
  },
})

const ejecutarController = async (controller, opciones) => {
  const {
    db,
    body = {},
    query = {},
    params = {},
    auth = { usuarioId: USUARIO_ID, login: 'operador', windevUserId: 3 },
    fetchImpl = async () => { throw new Error('WinDev no esperado') },
    reservaDocumento,
  } = opciones
  const windevApiUrl = Object.hasOwn(opciones, 'windevApiUrl')
    ? opciones.windevApiUrl
    : URL_A
  const fetchAnterior = globalThis.fetch
  const urls = []
  globalThis.fetch = async (url, options) => {
    urls.push({ url: String(url), options })
    return fetchImpl(url, options)
  }
  const req = {
    prismaEmpresa: db,
    contextoEmpresa: {
      empresaId: opciones.empresaId ?? `empresa-${db.nombre}`,
      postgresDatabase: db.nombre,
      windevApiUrl,
    },
    body,
    query,
    params,
    auth,
    ...(reservaDocumento === undefined ? {} : { reservaDocumento }),
  }
  const res = crearRes()
  let error

  try {
    await controller(req, res, (valor) => { error = valor })
  } finally {
    globalThis.fetch = fetchAnterior
  }
  return { req, res, error, urls }
}

const respuestaWinDev = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

test('todas las rutas usan la cadena multiempresa completa', async () => {
  const rutas = await readFile(
    new URL('../src/routes/comprobantes.routes.js', import.meta.url),
    'utf8',
  )
  assert.match(
    rutas,
    /router\.use\(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa\)/,
  )
  assert.ok(rutas.indexOf('router.use(') < rutas.indexOf('router.get('))
})

test('controlador no usa Prisma monobase, env ni localhost', async () => {
  const controlador = await readFile(
    new URL('../src/controllers/comprobantes.controller.js', import.meta.url),
    'utf8',
  )
  assert.doesNotMatch(controlador, /config\/prisma\.js/)
  assert.doesNotMatch(controlador, /process\.env\.WINDEV_API_URL/)
  assert.doesNotMatch(controlador, /COMPRAS_PUESTO_EMISION_ID/)
  assert.doesNotMatch(controlador, /localhost/)
  assert.match(controlador, /req\.prismaEmpresa/)
  assert.match(controlador, /req\.contextoEmpresa\.windevApiUrl/)
})

test('ND y NC internas usan formularios generales independientes y conservan contrato', async () => {
  const casos = [
    [TIPO_ND_INTERNA, 40, 1, 41],
    [TIPO_NC_INTERNA, 8, 2, 9],
  ]

  for (const [tipo, ultimoNumero, puntoVenta, numeroComprobante] of casos) {
    const db = crearDb({
      nombre: `BD_${tipo.descrip_abrev}`,
      tipo,
      ultimoNumero,
    })
    const resultado = await ejecutarController(registrarComprobante, {
      db,
      windevApiUrl: undefined,
      body: bodyIntegrado({
        comprobante_tipo_id: tipo.id,
        punto_venta: null,
        numero_comprobante: null,
        subtotal: 100,
        total: 100,
        observaciones: 'Ajuste administrativo',
        actualizar_stock: false,
        deposito_id: null,
        modo_ingreso: 'simplificado',
        periodo_fiscal: null,
        items: [],
      }),
    })

    assert.equal(resultado.res.statusCode, 201)
    assert.equal(resultado.res.body.estadoIntegracion, 'NO_REQUIERE')
    assert.equal(resultado.res.body.puntoVenta, puntoVenta)
    assert.equal(resultado.res.body.numeroComprobante, numeroComprobante)
    assert.equal(
      resultado.res.body.numeroFormateado,
      `${String(puntoVenta).padStart(4, '0')}-${String(numeroComprobante).padStart(8, '0')}`,
    )
    assert.equal(resultado.urls.length, 0)
    const cabecera = db.eventos.find(([evento]) => evento === 'crearCabecera')[1]
    assert.equal(cabecera.total_calculado_control, null)
    assert.equal(cabecera.diferencia_calculo_abs, null)
    const consultas = db.eventos
      .filter(([evento]) => evento === 'numeracionSql')
      .map(([, sql]) => sql)
    assert.match(consultas[0], /puesto_emision_id IS NULL/)
    assert.match(consultas[0], /FOR UPDATE/)
    assert.match(consultas[1], /ultimo_numero = ultimo_numero \+ 1/)
    assert.equal(cabecera.punto_venta, puntoVenta)
    assert.equal(cabecera.numero_comprobante, numeroComprobante)
    assert.equal(cabecera.operacion_id, null)
  }
})

test('tipos y duplicados consultan exclusivamente la DB empresarial', async () => {
  const db = crearDb({ nombre: 'BD_A', duplicado: { id: 77 } })
  const tipos = await ejecutarController(getTiposComprobante, { db })
  const duplicado = await ejecutarController(verificarDuplicado, {
    db,
    query: {
      proveedor_id: '10',
      punto_venta: '1',
      numero_comprobante: '100',
      comprobante_tipo_id: '1',
      postgresDatabase: 'BD_B',
      windevApiUrl: URL_B,
    },
  })

  assert.deepEqual(tipos.res.body, { ok: true, data: [TIPO_FISCAL] })
  assert.deepEqual(duplicado.res.body, {
    ok: true,
    duplicado: true,
    comprobante_id: 77,
  })
  assert.ok(db.eventos.some(([tipo]) => tipo === 'listarTipos'))
  assert.ok(db.eventos.some(([tipo]) => tipo === 'buscarDuplicado'))
})

test('Empresa A persiste cabecera/detalles/CC e integra sólo con WinDev A', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    windevApiUrl: URL_A,
    body: bodyIntegrado(),
    query: { windevApiUrl: URL_B, postgresDatabase: 'BD_B' },
    params: { empresaId: 'empresa-b' },
    fetchImpl: async () => respuestaWinDev({
      ok: true,
      estado: 'APLICADA',
      stockMovId: 50,
    }),
  })

  assert.equal(resultado.res.statusCode, 201)
  assert.equal(resultado.res.body.estadoIntegracion, 'APLICADA')
  assert.equal(resultado.urls.length, 1)
  assert.equal(
    resultado.urls[0].url,
    `${URL_A}/apicompras/comprobantes/actualizar-articulos-stock`,
  )
  const cabecera = db.eventos.find(([tipo]) => tipo === 'crearCabecera')[1]
  const payload = JSON.parse(resultado.urls[0].options.body)
  assert.equal(payload.operacionID, cabecera.operacion_id)
  assert.equal(payload.items[0].proveedoresID, 7001)
  assert.equal(payload.items[0].actualizarCosto, true)
  assert.equal(payload.actualizarStock, true)
  assert.ok(db.eventos.some(([tipo]) => tipo === 'crearDetalle'))
  assert.ok(db.eventos.some(([tipo]) => tipo === 'crearIva'))
  assert.ok(db.eventos.some(([tipo]) => tipo === 'crearMovimiento'))
  assert.ok(db.eventos.some(([tipo]) => tipo === 'actualizarComprobanteTx'))
  const transaccion = db.eventos.find(([tipo]) => tipo === 'transaccion')[1]
  assert.equal(transaccion.nombre, 'BD_A')
  assert.equal(transaccion.opciones.timeout, 40000)
})

test('Empresa B alinea Prisma B, proveedor B, operacionID B y WinDev B', async () => {
  const db = crearDb({ nombre: 'BD_B' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    windevApiUrl: URL_B,
    body: bodyIntegrado({ numero_comprobante: 200 }),
    fetchImpl: async () => respuestaWinDev({ ok: true, estado: 'APLICADA' }),
  })
  const payload = JSON.parse(resultado.urls[0].options.body)

  assert.equal(
    resultado.urls[0].url,
    `${URL_B}/apicompras/comprobantes/actualizar-articulos-stock`,
  )
  assert.equal(payload.items[0].proveedoresID, 8002)
  assert.equal(payload.entidadID, 202)
  assert.equal(
    payload.operacionID,
    db.eventos.find(([tipo]) => tipo === 'crearCabecera')[1].operacion_id,
  )
})

test('backend conserva el pie fiscal y recalcula independientemente el detalle', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    windevApiUrl: URL_A,
    body: bodyIntegrado({
      actualizar_stock: false,
      deposito_id: null,
      total: 1003.2,
      subtotal: 999,
      items: [{
        ...bodyIntegrado().items[0],
        importe_linea: 999,
        importe_iva: 999,
        importe_icl: 999,
        importe_idc: 999,
        importe_imp_interno: 999,
        actualizar_costo: false,
      }],
    }),
  })

  assert.equal(resultado.res.statusCode, 201)
  assert.equal(resultado.urls.length, 0)
  assert.equal(resultado.res.body.estadoIntegracion, 'NO_REQUIERE')
  assert.equal(resultado.res.body.comprobante.total, 1003.2)
  assert.equal(typeof resultado.res.body.comprobante.total, 'number')
  const cabecera = db.eventos.find(([evento]) => evento === 'crearCabecera')[1]
  const detalle = db.eventos.find(([evento]) => evento === 'crearDetalle')[1].data[0]
  const iva = db.eventos.find(([evento]) => evento === 'crearIva')[1].data[0]
  assert.equal(cabecera.subtotal, '999.000000')
  assert.equal(cabecera.total, '1003.200000')
  assert.equal(cabecera.saldo, '1003.200000')
  assert.equal(detalle.importe_linea, '20.000000')
  assert.equal(detalle.importe_iva, '4.200000')
  assert.equal(detalle.importe_icl, '0.000000')
  assert.equal(iva.base_imponible, '20.000000')
  assert.equal(iva.importe_iva, '4.200000')
})

// 4.4-C: el impuesto interno calculado se registra con el destino tributario configurado por la empresa.
const registrarConDestinosEmpresaA = crearRegistrarComprobante({
  cargarCatalogoTributario: async () => ({ tributos: new Set([4, 6, 8, 9]), roles: new Set([1, 2]) }),
  leerDestinosTributarios: async () => new Map([['IMP_INTERNO', { tributoSesId: 4, tributosRolesID: 1 }]]),
})

test('WINEROD persiste pie fiscal, detalle operativo y cuenta corriente documental', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const body = bodyIntegrado({
    actualizar_stock: false,
    deposito_id: null,
    subtotal: '213573.10',
    total: '277057.90',
    iva_detalle_manual: [{
      iva_tipo_id: 1,
      alicuota: 21,
      base_imponible: '213573.10',
      importe_iva: '44850.35',
    }],
    pie_otros: { icl: 0, idc: 0, imp_interno: '12227.30', iibb: 0, munic: 0 },
    tributos: [{ tributo_id: 6, tributos_roles_id: 2, importe: '6407.19' }],
    items: [{
      ...bodyIntegrado().items[0],
      cantidad: 48,
      precio_costo: '2162.006233333333',
      imp_interno_monto: '254.70',
      actualizar_costo: false,
    }],
  })
  delete body.percepciones
  const resultado = await ejecutarController(registrarConDestinosEmpresaA, {
    db,
    body,
  })

  assert.equal(resultado.res.statusCode, 201)
  const cabecera = db.eventos.find(([evento]) => evento === 'crearCabecera')[1]
  const detalle = db.eventos.find(([evento]) => evento === 'crearDetalle')[1].data[0]
  const iva = db.eventos.find(([evento]) => evento === 'crearIva')[1].data[0]
  const tributos = db.eventos.find(([evento]) => evento === 'crearTributos')[1].data
  const movimiento = db.eventos.find(([evento]) => evento === 'crearMovimiento')[1].data
  assert.equal(cabecera.subtotal, '213573.100000')
  assert.equal(cabecera.total, '277057.900000')
  assert.equal(cabecera.saldo, '277057.900000')
  assert.equal(iva.importe_iva, '44850.350000')
  assert.equal(tributos.find((fila) => fila.tributo_id === 4).importe, '12227.300000')
  assert.equal(detalle.importe_imp_interno, '12225.600000')
  assert.equal(movimiento.debito, '277057.900000')
  assert.equal(movimiento.credito, '0.000000')
})

test('factura simplificada sin artículos persiste exclusivamente el pie fiscal confirmado', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarConDestinosEmpresaA, {
    db,
    body: bodyIntegrado({
      actualizar_stock: false,
      deposito_id: null,
      modo_ingreso: 'simplificado',
      items: [],
      subtotal: '100.00',
      total: '126.01',
      iva_detalle_manual: [{
        iva_tipo_id: 1,
        alicuota: 21,
        base_imponible: '100.00',
        importe_iva: '21.00',
      }],
      pie_otros: { icl: 0, idc: 0, imp_interno: '5.01', iibb: 0, munic: 0 },
      percepciones: [],
    }),
  })

  assert.equal(resultado.res.statusCode, 201)
  assert.equal(resultado.urls.length, 0)
  assert.equal(db.eventos.some(([evento]) => evento === 'crearDetalle'), false)
  const cabecera = db.eventos.find(([evento]) => evento === 'crearCabecera')[1]
  const iva = db.eventos.find(([evento]) => evento === 'crearIva')[1].data[0]
  const tributos = db.eventos.find(([evento]) => evento === 'crearTributos')[1].data
  const movimiento = db.eventos.find(([evento]) => evento === 'crearMovimiento')[1].data
  assert.equal(cabecera.subtotal, '100.000000')
  assert.equal(cabecera.total, '126.010000')
  assert.equal(cabecera.saldo, '126.010000')
  assert.equal(iva.base_imponible, '100.000000')
  assert.equal(iva.importe_iva, '21.000000')
  assert.equal(tributos.find((fila) => fila.tributo_id === 4).importe, '5.010000')
  assert.equal(movimiento.debito, '126.010000')
  assert.equal(movimiento.credito, '0.000000')
})

test('NC fiscal acredita cuenta corriente por el total documental confirmado', async () => {
  const tipoNc = { ...TIPO_FISCAL, descrip_abrev: 'NCCmp_A', factor: -1 }
  const db = crearDb({ nombre: 'BD_A', tipo: tipoNc })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({
      actualizar_stock: false,
      deposito_id: null,
      total: '24.21',
      items: [{ ...bodyIntegrado().items[0], actualizar_costo: false }],
    }),
  })
  const movimiento = db.eventos.find(([evento]) => evento === 'crearMovimiento')[1].data
  assert.equal(resultado.res.statusCode, 201)
  assert.equal(movimiento.debito, '0.000000')
  assert.equal(movimiento.credito, '24.210000')
})

test('integra código proveedor sin stock ni costo y conserva literalmente su valor', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    windevApiUrl: URL_A,
    body: bodyIntegrado({
      actualizar_stock: false,
      deposito_id: null,
      items: [{
        ...bodyIntegrado().items[0],
        actualizar_costo: false,
        codigo_proveedor: '  Ab-001  ',
        actualizar_codigo_proveedor: true,
      }],
    }),
    fetchImpl: async () => respuestaWinDev({ ok: true, estado: 'APLICADA' }),
  })
  const payload = JSON.parse(resultado.urls[0].options.body)

  assert.equal(resultado.res.statusCode, 201)
  assert.equal(resultado.urls.length, 1)
  assert.equal(payload.actualizarStock, false)
  assert.equal(payload.items[0].actualizarCosto, false)
  assert.equal(payload.items[0].codigoProveedor, '  Ab-001  ')
  assert.equal(payload.items[0].actualizarCodigoProveedor, true)
})

test('rechaza actualización de código sin valor utilizable antes de integrar', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    windevApiUrl: URL_A,
    body: bodyIntegrado({
      actualizar_stock: false,
      deposito_id: null,
      items: [{
        ...bodyIntegrado().items[0],
        actualizar_costo: false,
        codigo_proveedor: '   ',
        actualizar_codigo_proveedor: true,
      }],
    }),
  })

  assert.equal(resultado.res.statusCode, 400)
  assert.match(resultado.res.body.error, /codigo_proveedor es obligatorio/)
  assert.equal(resultado.urls.length, 0)
  assert.equal(db.eventos.some(([evento]) => evento === 'transaccion'), false)
})

test('un concepto sin intención no activa integración WinDev', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    windevApiUrl: URL_A,
    body: bodyIntegrado({
      actualizar_stock: false,
      deposito_id: null,
      items: [{
        ...bodyIntegrado().items[0],
        hfsql_articulos_id: -99,
        articulo_codigo: null,
        articulo_descrip: 'Flete',
        es_combustible: false,
        actualizar_costo: false,
        codigo_proveedor: null,
        actualizar_codigo_proveedor: false,
      }],
    }),
  })

  assert.equal(resultado.res.statusCode, 201)
  assert.equal(resultado.urls.length, 0)
  assert.equal(resultado.res.body.estadoIntegracion, 'NO_REQUIERE')
})

test('Prisma recibe iva_tipo_id entero cuando el contrato HTTP envía string o número', async () => {
  for (const ivaTipoId of ['3', 3]) {
    const db = crearDb({ nombre: 'BD_A' })
    const resultado = await ejecutarController(registrarComprobante, {
      db,
      windevApiUrl: undefined,
      body: bodyIntegrado({
        actualizar_stock: false,
        deposito_id: null,
        items: [{
          ...bodyIntegrado().items[0],
          iva_tipo_id: ivaTipoId,
          actualizar_costo: false,
        }],
        iva_detalle_manual: [{
          iva_tipo_id: ivaTipoId,
          alicuota: 21,
          base_imponible: 20,
          importe_iva: 4.2,
        }],
      }),
    })

    assert.equal(resultado.res.statusCode, 201)
    const iva = db.eventos.find(([evento]) => evento === 'crearIva')[1].data[0]
    assert.equal(iva.iva_tipo_id, 3)
    assert.equal(typeof iva.iva_tipo_id, 'number')
  }
})

test('iva_tipo_id inválido devuelve 400 antes de abrir la transacción', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({
      items: [{ ...bodyIntegrado().items[0], iva_tipo_id: '3.5' }],
    }),
  })

  assert.equal(resultado.res.statusCode, 400)
  assert.match(resultado.res.body.error, /iva_tipo_id debe ser un entero positivo/)
  assert.equal(db.eventos.some(([evento]) => evento === 'transaccion'), false)
})

test('payload económico inválido devuelve 400 sin filtrar detalle técnico', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({
      items: [{ ...bodyIntegrado().items[0], cantidad: '1.234,56' }],
    }),
  })
  assert.equal(resultado.res.statusCode, 400)
  assert.match(resultado.res.body.error, /decimal válido|valores económicos inválidos/)
  assert.equal(resultado.error, undefined)
})

test('frontera Prisma recibe neto Trafigura correcto antes de la escala histórica', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({
      actualizar_stock: false,
      deposito_id: null,
      items: [{
        ...bodyIntegrado().items[0],
        cantidad: 28727,
        precio_costo: 1283.095,
        actualizar_costo: false,
      }],
    }),
  })
  const detalle = db.eventos.find(([evento]) => evento === 'crearDetalle')[1].data[0]
  assert.equal(resultado.res.statusCode, 201)
  assert.equal(detalle.importe_linea, '36859470.065000')
  assert.equal(detalle.importe_iva, '7740488.713650')
})

test('frontera Prisma recibe ajuste y derivados recalculados sin confiar en frontend', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({
      actualizar_stock: false,
      deposito_id: null,
      items: [{
        ...bodyIntegrado().items[0],
        cantidad: 28727,
        precio_costo: 1283.095,
        ajuste_precision_neto: '-8.615000',
        importe_linea: 999,
        importe_iva: 999,
        actualizar_costo: false,
      }],
    }),
  })
  const detalle = db.eventos.find(([evento]) => evento === 'crearDetalle')[1].data[0]
  assert.equal(resultado.res.statusCode, 201)
  assert.equal(detalle.ajuste_precision_neto, '-8.615000')
  assert.equal(detalle.importe_linea, '36859461.450000')
  assert.equal(detalle.importe_iva, '7740486.904500')
})

test('POST no definitivo confirma por GET con la misma URL y operacionID', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  let operacionId
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    windevApiUrl: URL_A,
    body: bodyIntegrado(),
    fetchImpl: async (url, options) => {
      if (options.method === 'POST') {
        operacionId = JSON.parse(options.body).operacionID
        return respuestaWinDev({ ok: true, estado: 'RECIBIDA', operacionID: operacionId })
      }
      return respuestaWinDev({ ok: true, estado: 'APLICADA', operacionID: operacionId })
    },
  })

  assert.equal(resultado.res.statusCode, 201)
  assert.equal(resultado.urls.length, 2)
  assert.equal(
    resultado.urls[1].url,
    `${URL_A}/apicompras/operaciones/${operacionId}`,
  )
})

test('ERROR de WinDev conserva 502 y rollback lógico de la transacción', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    windevApiUrl: URL_A,
    body: bodyIntegrado(),
    fetchImpl: async () => respuestaWinDev({
      ok: false,
      estado: 'ERROR',
      error: 'Operación rechazada',
    }, 422),
  })

  assert.equal(resultado.res.statusCode, 502)
  assert.equal(resultado.res.body.estadoIntegracion, 'ERROR')
  assert.equal(resultado.res.body.detalle, 'Operación rechazada')
  assert.match(resultado.res.body.operacionID, /^[0-9a-f-]{36}$/)
})

test('ERROR de WinDev no alcanza a cerrar el documento asociado', async () => {
  const documento = {
    id: DOCUMENTO_ID, estado: 'PENDIENTE', proveedor_id: 10,
    comprobante_id: null, remito_id: null, datos_json: datosDocumentoConfirmado(),
  }
  const db = crearDb({ nombre: 'BD_A', documento })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({ documento_id: DOCUMENTO_ID }),
    fetchImpl: async () => respuestaWinDev({
      ok: false, estado: 'ERROR', error: 'Operación rechazada',
    }, 422),
  })

  assert.equal(resultado.res.statusCode, 502)
  assert.equal(db.eventos.some(([evento, args]) =>
    evento === 'actualizarDocumento' && args.data.estado === 'PROCESADO'), false)
})

test('operación no confirmable conserva comprobante PENDIENTE y respuesta 202', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const setTimeoutAnterior = globalThis.setTimeout
  globalThis.setTimeout = (callback) => {
    callback()
    return 1
  }

  try {
    const resultado = await ejecutarController(registrarComprobante, {
      db,
      windevApiUrl: URL_A,
      body: bodyIntegrado(),
      fetchImpl: async () => { throw new TypeError('ECONNREFUSED') },
    })
    assert.equal(resultado.res.statusCode, 202)
    assert.equal(resultado.res.body.estadoIntegracion, 'PENDIENTE')
    assert.equal(resultado.res.body.registrado, true)
    assert.equal(resultado.urls.length, 6)
    assert.equal(db.eventos.some(([tipo]) => tipo === 'actualizarComprobanteTx'), false)
  } finally {
    globalThis.setTimeout = setTimeoutAnterior
  }
})

test('respuesta 202 cierra el documento y conserva integración PENDIENTE', async () => {
  const documento = {
    id: DOCUMENTO_ID, estado: 'PENDIENTE', proveedor_id: 10,
    comprobante_id: null, remito_id: null, datos_json: datosDocumentoConfirmado(),
  }
  const db = crearDb({ nombre: 'BD_A', documento })
  const setTimeoutAnterior = globalThis.setTimeout
  globalThis.setTimeout = (callback) => { callback(); return 1 }
  try {
    const resultado = await ejecutarController(registrarComprobante, {
      db,
      body: bodyIntegrado({ documento_id: DOCUMENTO_ID }),
      fetchImpl: async () => { throw new TypeError('ECONNREFUSED') },
    })
    assert.equal(resultado.res.statusCode, 202)
    assert.ok(db.eventos.some(([evento, args]) =>
      evento === 'actualizarDocumento' && args.data.estado === 'PROCESADO'))
  } finally {
    globalThis.setTimeout = setTimeoutAnterior
  }
})

test('sin stock ni costo no llama WinDev y conserva NO_REQUIERE', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    windevApiUrl: undefined,
    body: bodyIntegrado({
      actualizar_stock: false,
      deposito_id: null,
      items: bodyIntegrado().items.map((item) => ({ ...item, actualizar_costo: false })),
    }),
  })

  assert.equal(resultado.res.statusCode, 201)
  assert.equal(resultado.res.body.estadoIntegracion, 'NO_REQUIERE')
  assert.equal(resultado.urls.length, 0)
  assert.equal(db.eventos.find(([tipo]) => tipo === 'crearCabecera')[1].operacion_id, null)
})

test('URL empresarial faltante o inválida devuelve el mismo error 502 sin fallback', async () => {
  const anterior = process.env.WINDEV_API_URL
  process.env.WINDEV_API_URL = 'http://entorno-no-permitido.test'
  try {
    for (const [indice, windevApiUrl] of [undefined, '', 'ftp://empresa.test', 'no-es-url'].entries()) {
      const db = crearDb({ nombre: `BD_INVALIDA_${indice}` })
      const resultado = await ejecutarController(registrarComprobante, {
        db,
        windevApiUrl,
        body: bodyIntegrado(),
      })
      assert.equal(resultado.res.statusCode, 502)
      assert.equal(resultado.res.body.detalle, 'La API WinDev no está configurada')
      assert.equal(resultado.urls.length, 0)
      assert.equal(db.eventos.some(([tipo]) => tipo === 'transaccion'), false)
    }
  } finally {
    if (anterior === undefined) delete process.env.WINDEV_API_URL
    else process.env.WINDEV_API_URL = anterior
  }
})

test('reconciliación usa DB y WinDev empresariales y marca APLICADA', async () => {
  const pendiente = {
    id: 90,
    punto_venta: 1,
    numero_comprobante: 100,
    fecha: new Date('2026-08-18'),
    total: 24.2,
    operacion_id: '11111111-1111-4111-8111-111111111111',
    compras_proveedores: { razon_social: 'Proveedor A' },
    compras_comprobantes_tipo: { descrip_abrev: 'FacCmp_A' },
  }
  const db = crearDb({ nombre: 'BD_A', pendientes: [pendiente] })
  const resultado = await ejecutarController(reconciliarPendientes, {
    db,
    windevApiUrl: URL_A,
    fetchImpl: async () => respuestaWinDev({
      ok: true,
      estado: 'APLICADA',
      operacionID: pendiente.operacion_id,
      stockMovId: 10,
    }),
  })

  assert.equal(resultado.urls[0].url, `${URL_A}/apicompras/operaciones/${pendiente.operacion_id}`)
  assert.deepEqual(resultado.res.body.resueltos, [{ id: 90, estado: 'APLICADA' }])
  assert.ok(db.eventos.some(([tipo]) => tipo === 'actualizarComprobante'))
  assert.equal(db.eventos.some(([tipo]) => tipo === 'actualizarDocumento'), false)
})

test('reconciliación NO_ENCONTRADA libera el documento antes de eliminar el comprobante', async () => {
  const pendiente = {
    id: 92,
    punto_venta: 1,
    numero_comprobante: 102,
    fecha: new Date('2026-08-18'),
    total: 10,
    operacion_id: '33333333-3333-4333-8333-333333333333',
    compras_proveedores: { razon_social: 'Proveedor A' },
    compras_comprobantes_tipo: { descrip_abrev: 'FacCmp_A' },
  }
  const db = crearDb({ nombre: 'BD_A', pendientes: [pendiente] })
  const resultado = await ejecutarController(reconciliarPendientes, {
    db,
    fetchImpl: async () => respuestaWinDev({
      ok: false, estado: 'NO_ENCONTRADA', operacionID: pendiente.operacion_id,
    }),
  })

  assert.equal(resultado.res.body.resueltos[0].estado, 'NO_ENCONTRADA')
  const reapertura = db.eventos.find(([tipo]) => tipo === 'actualizarDocumento')
  const eliminacion = db.eventos.findIndex(([tipo]) => tipo === 'eliminarComprobante')
  assert.equal(reapertura[1].data.procesado_at, null)
  assert.equal(reapertura[1].data.procesado_por_usuario_id, null)
  assert.ok(db.eventos.indexOf(reapertura) < eliminacion)
})

test('reconciliación ERROR elimina comprobante y movimiento en la DB empresarial', async () => {
  const pendiente = {
    id: 91,
    punto_venta: 1,
    numero_comprobante: 101,
    fecha: new Date('2026-08-18'),
    total: 10,
    operacion_id: '22222222-2222-4222-8222-222222222222',
    compras_proveedores: { razon_social: 'Proveedor A' },
    compras_comprobantes_tipo: { descrip_abrev: 'FacCmp_A' },
  }
  const db = crearDb({ nombre: 'BD_A', pendientes: [pendiente] })
  const resultado = await ejecutarController(reconciliarPendientes, {
    db,
    windevApiUrl: URL_A,
    fetchImpl: async () => respuestaWinDev({
      ok: false,
      estado: 'ERROR',
      operacionID: pendiente.operacion_id,
      error: 'Rechazada',
    }),
  })

  assert.deepEqual(resultado.res.body.resueltos, [{
    id: 91,
    estado: 'ERROR',
    eliminado: true,
  }])
  assert.ok(db.eventos.some(([tipo]) => tipo === 'eliminarMovimientos'))
  assert.ok(db.eventos.some(([tipo]) => tipo === 'eliminarComprobante'))
  assert.ok(db.eventos.some(([tipo, args]) =>
    tipo === 'actualizarDocumento'
      && args.data.estado === 'PENDIENTE'
      && args.data.comprobante_id === null))
})

test('registro manual preserva el contrato sin documento_id', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({ actualizar_stock: false, items: [] }),
  })

  assert.equal(resultado.res.statusCode, 201)
  assert.equal(db.eventos.some(([evento]) => evento === 'buscarDocumento'), false)
  assert.equal(db.eventos.some(([evento]) => evento === 'actualizarDocumento'), false)
})

test('control automático persiste snapshot sin aceptación', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({
      total: '24.210000',
      actualizar_stock: false,
      deposito_id: null,
      items: bodyIntegrado().items.map((fila) => ({ ...fila, actualizar_costo: false })),
    }),
  })
  assert.equal(resultado.res.statusCode, 201)
  const cabecera = db.eventos.find(([evento]) => evento === 'crearCabecera')[1]
  assert.equal(cabecera.total, '24.210000')
  assert.equal(cabecera.total_calculado_control, '24.200000')
  assert.equal(cabecera.diferencia_calculo_abs, '0.010000')
  assert.equal(cabecera.diferencia_aceptada_por_usuario_id, null)
  assert.equal(cabecera.diferencia_aceptada_at, null)
})

test('banda intermedia exige aceptación y audita el UUID autenticado', async () => {
  const body = bodyIntegrado({
    total: '24.300000',
    actualizar_stock: false,
    deposito_id: null,
    items: bodyIntegrado().items.map((fila) => ({ ...fila, actualizar_costo: false })),
  })
  const rechazadoDb = crearDb({ nombre: 'BD_A' })
  const rechazado = await ejecutarController(registrarComprobante, { db: rechazadoDb, body })
  assert.equal(rechazado.res.statusCode, 400)
  assert.match(rechazado.res.body.error, /aceptación explícita/)
  assert.equal(rechazadoDb.eventos.some(([evento]) => evento === 'crearCabecera'), false)

  const aceptadoDb = crearDb({ nombre: 'BD_A' })
  const aceptado = await ejecutarController(registrarComprobante, {
    db: aceptadoDb,
    body: { ...body, acepta_diferencia_calculo: true },
  })
  assert.equal(aceptado.res.statusCode, 201)
  const cabecera = aceptadoDb.eventos.find(([evento]) => evento === 'crearCabecera')[1]
  assert.equal(cabecera.diferencia_calculo_abs, '0.100000')
  assert.equal(cabecera.diferencia_aceptada_por_usuario_id, USUARIO_ID)
  assert.ok(cabecera.diferencia_aceptada_at instanceof Date)
})

test('una diferencia mayor al uno por ciento bloquea incluso con aceptación', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({
      total: '25.000000',
      acepta_diferencia_calculo: true,
      actualizar_stock: false,
      deposito_id: null,
      items: bodyIntegrado().items.map((fila) => ({ ...fila, actualizar_costo: false })),
    }),
  })
  assert.equal(resultado.res.statusCode, 400)
  assert.match(resultado.res.body.error, /supera el 1%/)
  assert.equal(db.eventos.some(([evento]) => evento === 'crearCabecera'), false)
})

test('OCR v2 rechaza sustituir por POST el total confirmado en Review', async () => {
  const documento = {
    id: DOCUMENTO_ID, estado: 'PENDIENTE', proveedor_id: 10,
    comprobante_id: null, remito_id: null,
    datos_json: datosDocumentoV2Confirmado('24.200000'),
  }
  const db = crearDb({ nombre: 'BD_A', documento })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({
      documento_id: DOCUMENTO_ID,
      total: '24.210000',
      actualizar_stock: false,
      deposito_id: null,
      items: bodyIntegrado().items.map((fila) => ({ ...fila, actualizar_costo: false })),
    }),
  })
  assert.equal(resultado.res.statusCode, 400)
  assert.match(resultado.res.body.error, /no coincide con el total confirmado en Review/)
  assert.equal(db.eventos.some(([evento]) => evento === 'crearCabecera'), false)
})

test('OCR v2 correcto usa el total confirmado y persiste el control', async () => {
  const documento = {
    id: DOCUMENTO_ID, estado: 'PENDIENTE', proveedor_id: 10,
    comprobante_id: null, remito_id: null,
    datos_json: datosDocumentoV2Confirmado('24.200000'),
  }
  const db = crearDb({ nombre: 'BD_A', documento })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({
      documento_id: DOCUMENTO_ID,
      actualizar_stock: false,
      deposito_id: null,
      items: bodyIntegrado().items.map((fila) => ({ ...fila, actualizar_costo: false })),
    }),
  })
  assert.equal(resultado.res.statusCode, 201)
  const cabecera = db.eventos.find(([evento]) => evento === 'crearCabecera')[1]
  assert.equal(cabecera.total, '24.200000')
  assert.equal(cabecera.total_calculado_control, '24.200000')
  assert.equal(cabecera.diferencia_calculo_abs, '0.000000')
})

test('registración conserva identidad e importe de un tributo SES genérico', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({
      actualizar_stock: false,
      items: [],
      total: '4335.940000',
      percepciones: [{ tributo_id: 6, importe: '4311.740000' }],
    }),
  })

  assert.equal(resultado.res.statusCode, 201)
  const escritura = db.eventos.find(([evento]) => evento === 'crearTributos')[1]
  assert.deepEqual(escritura.data, [{
    comprobante_id: 101,
    tributo_id: 6,
    tributos_roles_id: 2,
    base_imponible: null,
    importe: '4311.740000',
  }])
})

test('registración nueva conserva tributo y rol y rechaza mezclarlo con percepciones', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const body = bodyIntegrado({ actualizar_stock: false, items: [] })
  delete body.percepciones
  body.tributos = [{ tributo_id: 6, tributos_roles_id: 1, importe: '10' }]
  body.total = '34.200000'
  const resultado = await ejecutarController(registrarComprobante, { db, body })
  assert.equal(resultado.res.statusCode, 201)
  const escritura = db.eventos.find(([evento]) => evento === 'crearTributos')[1]
  assert.equal(escritura.data[0].tributos_roles_id, 1)

  const ambos = bodyIntegrado({
    actualizar_stock: false,
    items: [],
    tributos: [{ tributo_id: 6, tributos_roles_id: 1, importe: '10' }],
  })
  const rechazado = await ejecutarController(registrarComprobante, { db, body: ambos })
  assert.equal(rechazado.res.statusCode, 400)
  assert.match(rechazado.res.body.error, /simultáneamente/)
})

test('Prisma agrega rol tributario nullable sin FK al catálogo externo', async () => {
  const [schema, migracion] = await Promise.all([
    readFile(new URL('../prisma/schema.prisma', import.meta.url), 'utf8'),
    readFile(new URL(
      '../prisma/migrations/20260912000000_tributos_roles_comprobante/migration.sql',
      import.meta.url,
    ), 'utf8'),
  ])
  assert.match(schema, /model compras_comprobantes_tributos_detalle[\s\S]*tributos_roles_id\s+Int\?/)
  assert.match(migracion, /ADD COLUMN "tributos_roles_id" INTEGER/)
  assert.doesNotMatch(migracion, /FOREIGN KEY|REFERENCES/i)
})

test('Prisma agrega auditoría nullable de diferencia sin backfill ni FK global', async () => {
  const [schema, migracion] = await Promise.all([
    readFile(new URL('../prisma/schema.prisma', import.meta.url), 'utf8'),
    readFile(new URL(
      '../prisma/migrations/20260918000000_control_diferencia_total_comprobantes/migration.sql',
      import.meta.url,
    ), 'utf8'),
  ])
  assert.match(schema, /total_calculado_control\s+Decimal\?\s+@db\.Decimal\(18, 6\)/)
  assert.match(schema, /diferencia_calculo_abs\s+Decimal\?\s+@db\.Decimal\(18, 6\)/)
  assert.match(schema, /diferencia_aceptada_por_usuario_id\s+String\?\s+@db\.Uuid/)
  assert.match(schema, /diferencia_aceptada_at\s+DateTime\?\s+@db\.Timestamptz\(6\)/)
  assert.match(migracion, /CHECK[\s\S]*diferencia_aceptada_por_usuario_id[\s\S]*diferencia_aceptada_at/)
  assert.doesNotMatch(migracion, /UPDATE|FOREIGN KEY|REFERENCES/i)
})

test('cierra documento confirmado en la misma transacción del comprobante', async () => {
  const documento = {
    id: DOCUMENTO_ID,
    estado: 'PENDIENTE',
    proveedor_id: 10,
    comprobante_id: null,
    remito_id: null,
    datos_json: datosDocumentoConfirmado(),
  }
  const db = crearDb({ nombre: 'BD_A', documento })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({ documento_id: DOCUMENTO_ID, actualizar_stock: false, items: [] }),
  })

  assert.equal(resultado.res.statusCode, 201)
  const cierre = db.eventos.find(([evento, args]) =>
    evento === 'actualizarDocumento' && args.data.estado === 'PROCESADO')
  assert.equal(cierre[1].where.id, DOCUMENTO_ID)
  assert.equal(cierre[1].data.comprobante_id, 101)
  assert.equal(cierre[1].data.procesado_por_usuario_id, USUARIO_ID)
})

for (const caso of [
  ['inexistente', null, 404],
  ['ya procesado', {
    id: DOCUMENTO_ID, estado: 'PROCESADO', proveedor_id: 10,
    comprobante_id: 99, remito_id: null, datos_json: datosDocumentoConfirmado(),
  }, 409],
  ['asociado a remito', {
    id: DOCUMENTO_ID, estado: 'PROCESADO', proveedor_id: 10,
    comprobante_id: null, remito_id: 88, datos_json: datosDocumentoConfirmado(),
  }, 409],
  ['proveedor distinto', {
    id: DOCUMENTO_ID, estado: 'PENDIENTE', proveedor_id: 20,
    comprobante_id: null, remito_id: null, datos_json: datosDocumentoConfirmado(),
  }, 409],
  ['revisión incompleta', {
    id: DOCUMENTO_ID, estado: 'PENDIENTE', proveedor_id: 10,
    comprobante_id: null, remito_id: null, datos_json: {},
  }, 409],
]) {
  test(`rechaza documento ${caso[0]} antes de crear el comprobante`, async () => {
    const db = crearDb({ nombre: 'BD_A', documento: caso[1] })
    const resultado = await ejecutarController(registrarComprobante, {
      db,
      body: bodyIntegrado({ documento_id: DOCUMENTO_ID, actualizar_stock: false, items: [] }),
    })
    assert.equal(resultado.res.statusCode, caso[2])
    assert.equal(db.eventos.some(([evento]) => evento === 'crearCabecera'), false)
  })
}

test('rechaza documento OCR v2 sin Total Final Documental canónico confirmado', async () => {
  const datos = datosDocumentoConfirmado()
  datos.schemaVersion = 'compras_documento_v2'
  datos.totalesExtraidos = { total: '121.00', tributosTotalesExtraidos: [] }
  datos.tributosGlobalesExtraidos = []
  datos.ivaExtraido = []
  datos.resolucionesPieFactura = []
  datos.lineas[0].resolucionEconomica = {}
  const db = crearDb({
    nombre: 'BD_A',
    documento: {
      id: DOCUMENTO_ID,
      estado: 'PENDIENTE',
      proveedor_id: 10,
      comprobante_id: null,
      remito_id: null,
      datos_json: datos,
    },
  })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({ documento_id: DOCUMENTO_ID, actualizar_stock: false, items: [] }),
  })
  assert.equal(resultado.res.statusCode, 409)
  assert.equal(db.eventos.some(([evento]) => evento === 'crearCabecera'), false)
})

test('rechaza UUID documental inválido', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({ documento_id: 'no-es-uuid', actualizar_stock: false, items: [] }),
  })
  assert.equal(resultado.res.statusCode, 400)
  assert.equal(db.eventos.some(([evento]) => evento === 'crearCabecera'), false)
})

test('la actualización condicional protege de doble procesamiento', async () => {
  const documento = {
    id: DOCUMENTO_ID, estado: 'PENDIENTE', proveedor_id: 10,
    comprobante_id: null, remito_id: null, datos_json: datosDocumentoConfirmado(),
  }
  const db = crearDb({ nombre: 'BD_A', documento, cierreDocumentoCount: 0 })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({ documento_id: DOCUMENTO_ID, actualizar_stock: false, items: [] }),
  })
  assert.equal(resultado.res.statusCode, 409)
  assert.match(resultado.res.body.error, /otra operación/)
  assert.equal(resultado.res.body.codigo, 'DOCUMENTO_CIERRE_CONFLICTO')
})

test('duplicado fiscal conserva su 409 sin código de conflicto documental', async () => {
  const documento = {
    id: DOCUMENTO_ID, estado: 'PENDIENTE', proveedor_id: 10,
    comprobante_id: null, remito_id: null, datos_json: datosDocumentoConfirmado(),
  }
  const errorDuplicado = Object.assign(new Error('Unique constraint'), { code: 'P2002' })
  const db = crearDb({ nombre: 'BD_A', documento, falloCabecera: errorDuplicado })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({ documento_id: DOCUMENTO_ID, actualizar_stock: false, items: [] }),
  })
  assert.equal(resultado.res.statusCode, 409)
  assert.equal(
    resultado.res.body.error,
    'Comprobante duplicado (mismo proveedor, punto de venta y número)',
  )
  assert.equal(Object.hasOwn(resultado.res.body, 'codigo'), false)
})

test('un fallo PostgreSQL no ejecuta el cierre documental', async () => {
  const documento = {
    id: DOCUMENTO_ID, estado: 'PENDIENTE', proveedor_id: 10,
    comprobante_id: null, remito_id: null, datos_json: datosDocumentoConfirmado(),
  }
  const db = crearDb({ nombre: 'BD_A', documento, falloCabecera: new Error('DB caída') })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    body: bodyIntegrado({ documento_id: DOCUMENTO_ID, actualizar_stock: false, items: [] }),
  })
  assert.equal(resultado.error?.message, 'DB caída')
  assert.equal(db.eventos.some(([evento]) => evento === 'actualizarDocumento'), false)
})

test('aislamiento PostgreSQL real revierte cabecera, detalle y movimiento CC', async () => {
  const prismaDescartable = obtenerPrismaEmpresa('ses_compras_baseline_test')
  const prismaCompras = obtenerPrismaEmpresa('compras_dev')
  const antesDescartable = await prismaDescartable.compras_comprobantes.count()
  const antesCompras = await prismaCompras.compras_comprobantes.count()
  const tipo = await prismaDescartable.compras_comprobantes_tipo.findFirst({
    where: { cbte_fiscal: true },
  })
  assert.ok(tipo)
  const MARCA = 'ROLLBACK_AISLAMIENTO_COMPROBANTES'

  await assert.rejects(
    prismaDescartable.$transaction(async (tx) => {
      const proveedor = await tx.compras_proveedores.create({
        data: {
          hfsql_proveedores_id: -2147482998,
          razon_social: 'PROVEEDOR TRANSITORIO COMPROBANTE',
        },
      })
      const comprobante = await tx.compras_comprobantes.create({
        data: {
          proveedor_id: proveedor.id,
          comprobante_tipo_id: tipo.id,
          punto_venta: 9998,
          numero_comprobante: 2147479999,
          fecha: new Date('2026-08-18'),
          subtotal: 10,
          total: 12.1,
          saldo: 12.1,
          usuario_id: 1,
          operacion_id: null,
          estado_integracion: 'NO_REQUIERE',
        },
      })
      await tx.$executeRaw`
        INSERT INTO compras_comprobantes_detalle (
          comprobante_id,
          hfsql_articulos_id,
          articulo_descrip,
          cantidad,
          precio_costo,
          importe_linea
        ) VALUES (${comprobante.id}, 1, 'TRANSITORIO', 1, 10, 10)
      `
      await tx.compras_cc_movimientos.create({
        data: {
          proveedor_id: proveedor.id,
          comprobante_id: comprobante.id,
          fecha: new Date('2026-08-18'),
          debito: 12.1,
          credito: 0,
          saldo_acumulado: 12.1,
        },
      })
      assert.equal(await tx.compras_comprobantes.count(), antesDescartable + 1)
      assert.equal(await prismaCompras.compras_comprobantes.count(), antesCompras)
      throw new Error(MARCA)
    }),
    new RegExp(MARCA),
  )

  assert.equal(await prismaDescartable.compras_comprobantes.count(), antesDescartable)
  assert.equal(await prismaCompras.compras_comprobantes.count(), antesCompras)
})

test.after(async () => {
  await desconectarPrismasEmpresa()
})

// ── PackCompra (relación proveedor-artículo) mediante el endpoint WinDev unificado ──────────────────
const itemPack = (cambios = {}) => ({
  ...bodyIntegrado().items[0],
  actualizar_costo: false,
  codigo_proveedor: null,
  actualizar_codigo_proveedor: false,
  ...cambios,
})
const registrarConPack = async (items, { nombre = 'BD_A', windevApiUrl = URL_A } = {}) => {
  const db = crearDb({ nombre })
  const resultado = await ejecutarController(registrarComprobante, {
    db,
    windevApiUrl,
    body: bodyIntegrado({ actualizar_stock: false, deposito_id: null, items }),
    fetchImpl: async () => respuestaWinDev({ ok: true, estado: 'APLICADA' }),
  })
  return { db, resultado, payload: resultado.urls[0] ? JSON.parse(resultado.urls[0].options.body) : null }
}

test('PackCompra: actualización exclusiva activa WinDev sin costo ni stock (primera vinculación con 1)', async () => {
  const { resultado, payload } = await registrarConPack([itemPack({ pack_compra: 1, actualizar_pack_compra: true })])
  assert.equal(resultado.res.statusCode, 201)
  assert.equal(resultado.urls.length, 1)
  assert.equal(payload.actualizarStock, false)
  assert.equal(payload.items[0].actualizarCosto, false)
  assert.equal(payload.items[0].actualizarCodigoProveedor, false)
  assert.equal(payload.items[0].actualizarPackCompra, true)
  assert.equal(payload.items[0].packCompra, 1)
  assert.equal(payload.items[0].proveedoresID, 7001)
  assert.match(payload.operacionID, /^[0-9a-f-]{36}$/)
})

test('PackCompra: primera vinculación con 6 y corrección confirmada de 6 a 12 viajan como número', async () => {
  for (const [valor, esperado] of [[6, 6], ['12', 12], ['12.500000', 12.5]]) {
    const { resultado, payload } = await registrarConPack([itemPack({ pack_compra: valor, actualizar_pack_compra: true })])
    assert.equal(resultado.res.statusCode, 201)
    assert.equal(payload.items[0].packCompra, esperado)
  }
})

test('PackCompra: código proveedor y PackCompra se actualizan juntos en la misma operación', async () => {
  const { resultado, payload } = await registrarConPack([itemPack({
    codigo_proveedor: 'ABC123', actualizar_codigo_proveedor: true, pack_compra: 6, actualizar_pack_compra: true,
  })])
  assert.equal(resultado.urls.length, 1)
  assert.equal(payload.items[0].codigoProveedor, 'ABC123')
  assert.equal(payload.items[0].actualizarCodigoProveedor, true)
  assert.equal(payload.items[0].actualizarPackCompra, true)
  assert.equal(payload.items[0].packCompra, 6)
})

test('PackCompra: una relación existente sin cambios no activa WinDev ni envía actualización', async () => {
  const { resultado } = await registrarConPack([itemPack({ pack_compra: 6, actualizar_pack_compra: false })])
  assert.equal(resultado.res.statusCode, 201)
  assert.equal(resultado.urls.length, 0)
  assert.equal(resultado.res.body.estadoIntegracion, 'NO_REQUIERE')
})

test('PackCompra: con otra actualización y sin pedir pack, no se envía actualizarPackCompra', async () => {
  const { payload } = await registrarConPack([itemPack({ actualizar_costo: true, pack_compra: 6, actualizar_pack_compra: false })])
  assert.equal(payload.items[0].actualizarPackCompra, false)
  assert.equal(payload.items[0].packCompra, 0)
})

test('PackCompra: rechaza valores no positivos, concepto y decisiones contradictorias antes de integrar', async () => {
  const casos = [
    [[itemPack({ pack_compra: 0, actualizar_pack_compra: true })], /pack_compra debe ser/],
    [[itemPack({ pack_compra: -3, actualizar_pack_compra: true })], /pack_compra debe ser/],
    [[itemPack({ pack_compra: '', actualizar_pack_compra: true })], /pack_compra debe ser/],
    [[itemPack({ pack_compra: 'abc', actualizar_pack_compra: true })], /pack_compra debe ser/],
    [[itemPack({ hfsql_articulos_id: -99, pack_compra: 6, actualizar_pack_compra: true })], /pack_compra debe ser/],
    [[itemPack({ pack_compra: 6, actualizar_pack_compra: true }), itemPack({ pack_compra: 12, actualizar_pack_compra: true })], /Pack Compra distintos/],
  ]
  for (const [items, patron] of casos) {
    const { db, resultado } = await registrarConPack(items)
    assert.equal(resultado.res.statusCode, 400)
    assert.match(resultado.res.body.error, patron)
    assert.equal(resultado.urls.length, 0)
    assert.equal(db.eventos.some(([evento]) => evento === 'transaccion'), false)
  }
})

test('PackCompra: la contradicción entre renglones del mismo artículo se rechaza con cualquier combinación de flags', async () => {
  const combinaciones = [
    [{ pack_compra: 12, actualizar_pack_compra: true }, { pack_compra: 6, actualizar_pack_compra: false }],
    [{ pack_compra: 6, actualizar_pack_compra: false }, { pack_compra: 12, actualizar_pack_compra: true }],
    [{ pack_compra: 6, actualizar_pack_compra: false }, { pack_compra: 12, actualizar_pack_compra: false }],
    [{ pack_compra: 12, actualizar_pack_compra: true }, { pack_compra: '6.000000' }],
  ]
  for (const [a, b] of combinaciones) {
    const { db, resultado } = await registrarConPack([itemPack(a), itemPack(b)])
    assert.equal(resultado.res.statusCode, 400)
    assert.match(resultado.res.body.error, /tiene Pack Compra distintos/)
    assert.match(resultado.res.body.error, /unificá/)
    assert.equal(resultado.urls.length, 0)
    assert.equal(db.eventos.some(([evento]) => evento === 'transaccion'), false)
  }
})

test('PackCompra: artículos distintos pueden tener Pack Compra distintos', async () => {
  const { resultado, payload } = await registrarConPack([
    itemPack({ pack_compra: 12, actualizar_pack_compra: true }),
    itemPack({ hfsql_articulos_id: 501, pack_compra: 6, actualizar_pack_compra: false }),
  ])
  assert.equal(resultado.res.statusCode, 201)
  assert.deepEqual(payload.items.map((item) => item.actualizarPackCompra), [true, false])
})

test('PackCompra: mismo valor con flags mixtos se acepta y el flag controla sólo la escritura', async () => {
  const { resultado, payload } = await registrarConPack([
    itemPack({ pack_compra: 6, actualizar_pack_compra: true }),
    itemPack({ pack_compra: '6.000000', actualizar_pack_compra: false }),
    itemPack({ pack_compra: 6 }),
  ])
  assert.equal(resultado.res.statusCode, 201)
  assert.deepEqual(payload.items.map((item) => item.actualizarPackCompra), [true, false, false])
  assert.deepEqual(payload.items.map((item) => item.packCompra), [6, 0, 0])
})

test('PackCompra: el valor operativo 0 o inválido se rechaza aunque no se pida escribir', async () => {
  for (const pack_compra of [0, '0', -1, 'abc', '']) {
    const { resultado } = await registrarConPack([itemPack({ pack_compra, actualizar_pack_compra: false })])
    assert.equal(resultado.res.statusCode, 400)
    assert.match(resultado.res.body.error, /pack_compra debe ser/)
    assert.equal(resultado.urls.length, 0)
  }
})

test('PackCompra: pack_compra null o ausente (cliente sin Pack Compra, notas) conserva el comportamiento previo', async () => {
  for (const cambios of [{ pack_compra: null }, {}]) {
    const { resultado } = await registrarConPack([itemPack({ actualizar_costo: true, ...cambios })])
    assert.equal(resultado.res.statusCode, 201)
    assert.equal(resultado.urls.length, 1)
  }
})

test('PackCompra: el mismo artículo repetido con igual decisión es consistente', async () => {
  const { resultado } = await registrarConPack([
    itemPack({ pack_compra: 6, actualizar_pack_compra: true }),
    itemPack({ pack_compra: '6.000000', actualizar_pack_compra: true }),
  ])
  assert.equal(resultado.res.statusCode, 201)
})

test('PackCompra: traduce el proveedor local a HFSQL de cada empresa y conserva idempotencia (operacionID = cabecera)', async () => {
  for (const [nombre, url, hfsql] of [['BD_A', URL_A, 7001], ['BD_B', URL_B, 8002]]) {
    const { db, resultado, payload } = await registrarConPack(
      [itemPack({ pack_compra: 6, actualizar_pack_compra: true })], { nombre, windevApiUrl: url },
    )
    const cabecera = db.eventos.find(([evento]) => evento === 'crearComprobante')?.[1]?.data
    assert.equal(resultado.res.statusCode, 201)
    assert.equal(payload.items[0].proveedoresID, hfsql)
    if (cabecera?.operacion_id) assert.equal(payload.operacionID, cabecera.operacion_id)
    assert.equal(resultado.urls.length, 1)
  }
})

// ── Reserva exclusiva de la factura en la registración (B1): el advisory lock se toma DENTRO de la transacción principal y se retiene hasta su cierre ──
// Intervención acotada a la coordinación de la reserva; ninguna regla funcional de registración cambia.
const crearReservasFalsas = ({ proteger = async () => {}, eventos = [] } = {}) => {
  const llamadas = []
  return {
    llamadas,
    protegerEnTransaccion: async (datos) => {
      llamadas.push(['proteger', datos])
      eventos.push(['reservaProteger'])
      await proteger(datos)
      return { liberar: async () => { llamadas.push(['liberar']); eventos.push(['reservaLiberar']) } }
    },
  }
}
const documentoDeReserva = () => ({ id: DOCUMENTO_ID, estado: 'PENDIENTE', proveedor_id: 10, comprobante_id: null, remito_id: null, datos_json: datosDocumentoConfirmado() })
const cuerpoDocumento = () => bodyIntegrado({ documento_id: DOCUMENTO_ID })
const RESERVA = { documentoId: DOCUMENTO_ID, token: 'token_valido_00000001', instanciaId: 'pestana_ana_1', usuarioId: USUARIO_ID, login: 'ana' }
const respuestaAplicada = async () => respuestaWinDev({ ok: true, estado: 'APLICADA', stockMovId: 50 })
const perdidaReserva = (codigo = 'RESERVA_VENCIDA') => Object.assign(new Error('reserva perdida'), { name: 'ReservaDocumentoError', code: codigo, status: 409 })
const nombresEventos = (db) => db.eventos.map(([tipo]) => tipo)

test('B1: registrar CON reserva toma el lock dentro de la transacción principal ANTES de toda escritura (con la transacción como cliente) y libera dentro del cierre, tras cerrar el documento', async () => {
  const db = crearDb({ nombre: 'BD_A', documento: documentoDeReserva() })
  const reservas = crearReservasFalsas({ eventos: db.eventos })
  const resultado = await ejecutarController(crearRegistrarComprobante({ reservas }), { db, body: cuerpoDocumento(), reservaDocumento: RESERVA, fetchImpl: respuestaAplicada })
  assert.equal(resultado.res.statusCode, 201)
  assert.equal(resultado.res.body.estadoIntegracion, 'APLICADA')
  assert.equal(resultado.urls.length, 1)
  const [, datos] = reservas.llamadas[0]
  assert.deepEqual([datos.documentoId, datos.token, datos.instanciaId], [DOCUMENTO_ID, RESERVA.token, RESERVA.instanciaId])
  assert.ok(datos.tx != null && datos.tx !== db, 'el lock se toma con el cliente de la transacción, no con la base')
  const eventos = nombresEventos(db)
  const posicion = (nombre) => eventos.indexOf(nombre)
  assert.ok(posicion('transaccion') < posicion('reservaProteger'), 'la protección ocurre dentro de la transacción principal')
  assert.ok(posicion('reservaProteger') < posicion('crearCabecera'), 'antes de cualquier escritura')
  assert.ok(posicion('actualizarDocumento') >= 0 && posicion('actualizarDocumento') < posicion('reservaLiberar'), 'la liberación va después de cerrar el documento')
  assert.equal(eventos.filter((nombre) => nombre === 'reservaLiberar').length, 1)
})

test('B1: con la reserva perdida al abrir la transacción no se escribe nada, no se llama a WinDev y el error de dominio llega al errorHandler', async () => {
  const db = crearDb({ nombre: 'BD_A', documento: documentoDeReserva() })
  const perdida = perdidaReserva('RESERVA_INVALIDA')
  const reservas = crearReservasFalsas({ proteger: async () => { throw perdida }, eventos: db.eventos })
  const resultado = await ejecutarController(crearRegistrarComprobante({ reservas }), { db, body: cuerpoDocumento(), reservaDocumento: RESERVA, fetchImpl: respuestaAplicada })
  assert.equal(resultado.error, perdida)
  assert.equal(resultado.urls.length, 0, 'WinDev no se llamó')
  assert.equal(nombresEventos(db).includes('crearCabecera'), false, 'no se creó ningún comprobante')
  assert.equal(nombresEventos(db).includes('reservaLiberar'), false)
})

test('B1: si la registración falla (WinDev rechaza) la reserva NO se libera: la liberación sólo ocurre en el cierre satisfactorio', async () => {
  const db = crearDb({ nombre: 'BD_A', documento: documentoDeReserva() })
  const reservas = crearReservasFalsas({ eventos: db.eventos })
  const resultado = await ejecutarController(crearRegistrarComprobante({ reservas }), {
    db, body: cuerpoDocumento(), reservaDocumento: RESERVA,
    fetchImpl: async () => respuestaWinDev({ ok: false, estado: 'ERROR', error: 'rechazado' }, 422),
  })
  assert.equal(resultado.res.statusCode, 502)
  assert.equal(nombresEventos(db).includes('reservaLiberar'), false)
})

test('B1: registrar SIN reserva (pantallas originales, exigencia desactivada) no toca la reserva y se comporta como siempre', async () => {
  const db = crearDb({ nombre: 'BD_A', documento: documentoDeReserva() })
  const reservas = crearReservasFalsas({ eventos: db.eventos })
  const resultado = await ejecutarController(crearRegistrarComprobante({ reservas }), { db, body: cuerpoDocumento(), fetchImpl: respuestaAplicada })
  assert.equal(resultado.res.statusCode, 201)
  assert.deepEqual(reservas.llamadas, [])
})

test('B1: la intervención en la registración se limita a la coordinación de la reserva: un único punto de protección y una liberación, ambos dentro de la transacción principal', async () => {
  const fuente = await readFile(new URL('../src/controllers/comprobantes.controller.js', import.meta.url), 'utf8')
  assert.equal((fuente.match(/reservas\.protegerEnTransaccion\(/g) ?? []).length, 1)
  assert.equal((fuente.match(/proteccionReserva\?\.liberar\(\)/g) ?? []).length, 1)
  assert.equal(/reservas\.(validar|liberar)\(/.test(fuente), false, 'ya no hay validación ni liberación fuera de la transacción principal')
  const tx = fuente.indexOf('db.$transaction(async (tx) =>')
  const cierre = fuente.indexOf('fin $transaction')
  for (const marca of ['reservas.protegerEnTransaccion(', 'proteccionReserva?.liberar()']) {
    const posicion = fuente.indexOf(marca)
    assert.ok(posicion > tx && posicion < cierre, `${marca} está dentro de la transacción principal`)
  }
})

// ── Totales fiscales en la cabecera ─────────────────────────────────────────────────────────────────────────────────────────────────
const TIPO_FACTURA_A = { ...TIPO_FISCAL, letra: 'A' }
const itemFiscal = (neto, alicuota, ivaTipo) => ({
  ...bodyIntegrado().items[0], hfsql_articulos_id: -99, cantidad: 1, precio_costo: neto, importe_linea: neto, alicuota_iva: alicuota,
  iva_tipo_id: ivaTipo, importe_iva: Math.round(neto * alicuota) / 100, actualizar_costo: false,
})
const filaIva = (base, alicuota, ivaTipo) => ({ iva_tipo_id: ivaTipo, alicuota, base_imponible: base, importe_iva: Math.round(base * alicuota) / 100 })
const registrarFiscal = async ({ tipo = TIPO_FACTURA_A, ...cambios }) => {
  const db = crearDb({ nombre: 'BD_A', tipo })
  const { res, error } = await ejecutarController(registrarComprobante, {
    db, windevApiUrl: URL_A, body: bodyIntegrado({ actualizar_stock: false, subtotal: 999999, ...cambios }), fetchImpl: async () => respuestaWinDev({ ok: true }),
  })
  const dato = (nombre) => db.eventos.find(([evento]) => evento === nombre)?.[1]
  return { res, error, cabecera: dato('crearCabecera'), iva: dato('crearIva')?.data ?? [] }
}
const netosDe = (cabecera) => ['neto_gravado', 'neto_no_gravado', 'neto_exento', 'iva_total', 'subtotal', 'total'].map((campo) => Number(cabecera[campo]))

const CASOS_FISCALES = [
  ['gravado con 21 % y 10,5 %', {
    items: [itemFiscal(1000, 21, 3), itemFiscal(500, 10.5, 2)], iva_detalle_manual: [filaIva(1000, 21, 3), filaIva(500, 10.5, 2)],
    netos_fiscales: { no_gravado: 0, exento: 0 }, total: 1762.5,
  }, [1500, 0, 0, 262.5, 1500, 1762.5], 2],
  ['exento en un renglón y en el pie: una sola vez', {
    items: [itemFiscal(1000, 21, 3), itemFiscal(300, 0, 1)], iva_detalle_manual: [filaIva(1000, 21, 3)],
    netos_fiscales: { no_gravado: 0, exento: 300 }, total: 1510,
  }, [1000, 0, 300, 210, 1300, 1510], 1],
  ['no gravado sólo en el pie', {
    items: [itemFiscal(1000, 21, 3)], iva_detalle_manual: [filaIva(1000, 21, 3)], netos_fiscales: { no_gravado: 250, exento: 0 }, total: 1460,
  }, [1000, 250, 0, 210, 1250, 1460], 1],
  ['totalmente exento', {
    items: [itemFiscal(800, 0, 1)], iva_detalle_manual: [], netos_fiscales: { no_gravado: 0, exento: 800 }, total: 800,
  }, [0, 0, 800, 0, 800, 800], 0],
  ['base gravada al 0 % identificada en el desglose: se conserva', {
    items: [itemFiscal(1000, 21, 3), itemFiscal(400, 0, 1)], iva_detalle_manual: [filaIva(1000, 21, 3), filaIva(400, 0, 1)],
    netos_fiscales: { no_gravado: 0, exento: 0 }, total: 1610,
  }, [1400, 0, 0, 210, 1400, 1610], 2],
  ['ingreso simplificado mixto', {
    modo_ingreso: 'simplificado', items: [], iva_detalle_manual: [filaIva(1000, 21, 3)], netos_fiscales: { no_gravado: 100, exento: 300 }, total: 1610,
  }, [1000, 100, 300, 210, 1400, 1610], 1],
]
for (const [nombre, cambios, esperado, filas] of CASOS_FISCALES) {
  test(`totales fiscales: ${nombre}`, async () => {
    const { res, error, cabecera, iva } = await registrarFiscal(cambios)
    assert.equal(error, undefined, error?.message)
    assert.ok(res.statusCode < 300, JSON.stringify(res.body))
    assert.deepEqual(netosDe(cabecera), esperado, 'el servidor calcula la cabecera desde el pie y no usa el subtotal del navegador')
    assert.equal(iva.length, filas)
  })
}

test('totales fiscales: B, C, notas de débito y comprobantes sin letra A conservan su tratamiento (campos sin informar)', async () => {
  for (const tipo of [{ ...TIPO_FISCAL, descrip_abrev: 'FacCmp_B', letra: 'B' }, { ...TIPO_FISCAL, descrip_abrev: 'FacCmp_C', letra: 'C' }, TIPO_FISCAL]) {
    const { cabecera, iva } = await registrarFiscal({ tipo, subtotal: 20, total: 24.2, netos_fiscales: { no_gravado: 500, exento: 500 } })
    assert.equal('neto_gravado' in cabecera || 'neto_exento' in cabecera || 'iva_total' in cabecera, false, tipo.descrip_abrev)
    assert.equal(Number(cabecera.subtotal), 20)
    assert.equal(iva.length, 1)
  }
})

// ── Diagnóstico de la integración: qué queda anotado (WebDev simulado) ──────────────────────────────────────────────────────────────────
const { crearReconciliarPendientes } = await import('../src/controllers/comprobantes.controller.js')
const { crearRegistroIntegracionWinDev } = await import('../src/services/integracionWinDevLog.js')

const registroEnMemoria = () => {
  const entradas = []
  return { entradas, registrar: (entrada) => { entradas.push(entrada) } }
}
const sinEsperas = async (accion) => {
  const anterior = globalThis.setTimeout
  globalThis.setTimeout = (callback) => { callback(); return 1 }
  try { return await accion() } finally { globalThis.setTimeout = anterior }
}
// Caso real: HTTP 200 con un rechazo que no informa `estado`, y la operación nunca registrada.
const rechazoSinEstado = async (url, options) => (options?.method === 'POST'
  ? respuestaWinDev({ ok: false, error: 'Sólo se admite un artículo' })
  : respuestaWinDev({ ok: false, encontrada: false, estado: 'NO_ENCONTRADA', operacionID: String(url).split('/').pop() }))
const registrarCon = (registro, opciones) => sinEsperas(() => ejecutarController(crearRegistrarComprobante({ registro }), opciones))

test('integración PENDIENTE: se anota el envío completo, la respuesta, la operación y la transacción confirmada', async () => {
  const registro = registroEnMemoria()
  const resultado = await registrarCon(registro, { db: crearDb({ nombre: 'BD_A' }), body: bodyIntegrado(), fetchImpl: rechazoSinEstado })
  assert.equal(resultado.res.statusCode, 202)
  assert.equal(registro.entradas.length, 1)
  const [entrada] = registro.entradas
  const enviado = JSON.parse(resultado.urls[0].options.body)
  assert.deepEqual(entrada.payload, enviado, 'el JSON anotado es el que se envió')
  assert.deepEqual([entrada.evento, entrada.transaccionPostgresql, entrada.estadoIntegracion], ['INTEGRACION_PENDIENTE', 'CONFIRMADA', 'INCIERTA'])
  assert.equal(entrada.operacionId, enviado.operacionID)
  assert.equal(entrada.comprobante.id, 101)
  assert.equal(entrada.empresa.empresaId, 'empresa-BD_A')
  assert.equal(entrada.diagnostico.envio.httpStatus, 200)
  assert.match(entrada.diagnostico.envio.cuerpo, /Sólo se admite un artículo/)
  assert.equal(entrada.diagnostico.consultas.length, 5)
})

test('ERROR de WinDev: se anota con la transacción revertida y la respuesta HTTP no cambia', async () => {
  const registro = registroEnMemoria()
  const resultado = await registrarCon(registro, {
    db: crearDb({ nombre: 'BD_A' }), body: bodyIntegrado(),
    fetchImpl: async () => respuestaWinDev({ ok: false, estado: 'ERROR', error: 'operacionID es requerido' }),
  })
  assert.equal(resultado.res.statusCode, 502)
  assert.equal(resultado.res.body.detalle, 'operacionID es requerido')
  assert.equal(Object.hasOwn(resultado.res.body, 'diagnostico'), false)
  assert.deepEqual(registro.entradas.map((e) => [e.evento, e.critico, e.transaccionPostgresql]), [['INTEGRACION_ERROR', false, 'REVERTIDA']])
  assert.equal(registro.entradas[0].detalle, 'operacionID es requerido')
})

test('integración APLICADA o no requerida: no se anota nada', async () => {
  const registro = registroEnMemoria()
  const aplicada = await registrarCon(registro, { db: crearDb({ nombre: 'BD_A' }), body: bodyIntegrado(), fetchImpl: async () => respuestaWinDev({ ok: true, estado: 'APLICADA' }) })
  const sinIntegracion = await registrarCon(registro, { db: crearDb({ nombre: 'BD_A' }), body: bodyIntegrado({ actualizar_stock: false, items: [] }) })
  assert.deepEqual([aplicada.res.statusCode, sinIntegracion.res.statusCode], [201, 201])
  assert.equal(registro.entradas.length, 0)
})

test('incidente crítico: WinDev aplicó y PostgreSQL no pudo completar la registración', async () => {
  const registro = registroEnMemoria()
  const documento = { id: DOCUMENTO_ID, estado: 'PENDIENTE', proveedor_id: 10, comprobante_id: null, remito_id: null, datos_json: datosDocumentoConfirmado() }
  const resultado = await registrarCon(registro, {
    db: crearDb({ nombre: 'BD_A', documento, cierreDocumentoCount: 0 }),
    body: bodyIntegrado({ documento_id: DOCUMENTO_ID }),
    fetchImpl: async () => respuestaWinDev({ ok: true, estado: 'APLICADA' }),
  })
  assert.equal(resultado.res.statusCode, 409)
  const [entrada] = registro.entradas
  assert.deepEqual([entrada.evento, entrada.critico, entrada.transaccionPostgresql, entrada.estadoIntegracion],
    ['INCIDENTE_APLICADA_SIN_PERSISTIR', true, 'NO_CONFIRMADA', 'APLICADA'])
  assert.ok(entrada.errorPostgresql.mensaje)
  assert.ok(entrada.payload.items.length > 0)
})

test('un fallo del log no altera el resultado de la registración ni de la integración', async () => {
  const roto = { registrar: () => { throw new Error('disco lleno') } }
  const pendiente = await registrarCon(roto, { db: crearDb({ nombre: 'BD_A' }), body: bodyIntegrado(), fetchImpl: rechazoSinEstado })
  const error = await registrarCon(roto, { db: crearDb({ nombre: 'BD_A' }), body: bodyIntegrado(), fetchImpl: async () => respuestaWinDev({ ok: false, estado: 'ERROR', error: 'x' }) })
  assert.deepEqual([pendiente.res.statusCode, pendiente.res.body.estadoIntegracion, pendiente.error], [202, 'PENDIENTE', undefined])
  assert.deepEqual([error.res.statusCode, error.error], [502, undefined])
})

const comprobantePendiente = (id, operacion) => ({
  id, punto_venta: 1, numero_comprobante: 100 + id, fecha: new Date('2026-08-18'), total: 10, proveedor_id: 10, comprobante_tipo_id: 1,
  operacion_id: operacion, compras_proveedores: { razon_social: 'Proveedor A' }, compras_comprobantes_tipo: { descrip_abrev: 'FacCmp_A' },
})

test('reconciliación: se anota el comprobante eliminado y el motivo, y lo que quedó aplicado', async () => {
  const OPERACION = '22222222-2222-4222-8222-222222222222'
  for (const [estado, evento, motivo] of [
    ['NO_ENCONTRADA', 'RECONCILIACION_COMPROBANTE_ELIMINADO', 'NO_ENCONTRADA'],
    ['ERROR', 'RECONCILIACION_COMPROBANTE_ELIMINADO', 'ERROR'],
    ['APLICADA', 'RECONCILIACION_APLICADA', undefined],
    ['PROCESANDO', 'RECONCILIACION_SIN_RESOLVER', undefined],
  ]) {
    const registro = registroEnMemoria()
    const db = crearDb({ nombre: 'BD_A', pendientes: [comprobantePendiente(91, OPERACION)] })
    const resultado = await sinEsperas(() => ejecutarController(crearReconciliarPendientes({ registro }), {
      db, fetchImpl: async () => respuestaWinDev({ ok: estado === 'APLICADA', estado, operacionID: OPERACION }),
    }))
    assert.equal(resultado.res.body.ok, true)
    const [entrada] = registro.entradas
    assert.deepEqual([registro.entradas.length, entrada.evento, entrada.motivo, entrada.operacionId, entrada.comprobante.id], [1, evento, motivo, OPERACION, 91], estado)
    assert.ok(entrada.diagnostico.consultas.length >= 1)
  }
})

test('multiempresa con archivos reales: cada empresa escribe sólo en su carpeta, con el empresaId del contexto autenticado', async () => {
  const raiz = await mkdtemp(join(tmpdir(), 'ses-log-ctrl-'))
  const A = 'aaaaaaaa-1111-4111-8111-111111111111'
  const B = 'bbbbbbbb-2222-4222-8222-222222222222'
  try {
    const registro = crearRegistroIntegracionWinDev({ obtenerDirectorio: () => raiz, consola: { warn: () => {}, error: () => {} } })
    for (const [empresaId, nombre] of [[A, 'BD_A'], [B, 'BD_B']]) {
      // El cuerpo intenta señalar otra empresa: no tiene ningún efecto sobre la carpeta.
      await registrarCon(registro, { db: crearDb({ nombre }), empresaId, body: bodyIntegrado({ empresaId: B, empresa_id: B }), fetchImpl: rechazoSinEstado })
    }
    assert.deepEqual((await readdir(join(raiz, 'integracion-windev'))).sort(), [A, B])
    for (const [empresaId, ajena, comprobanteId] of [[A, B, 101], [B, A, 202]]) {
      const carpeta = join(raiz, 'integracion-windev', empresaId)
      const [archivo] = await readdir(carpeta)
      const lineas = (await readFile(join(carpeta, archivo), 'utf8')).trim().split('\n').map((linea) => JSON.parse(linea))
      assert.equal(lineas.length, 1)
      assert.deepEqual([lineas[0].empresa.empresaId, lineas[0].comprobante.id], [empresaId, comprobanteId])
      assert.equal(JSON.stringify(lineas[0].empresa).includes(ajena), false)
    }
  } finally {
    await rm(raiz, { recursive: true, force: true })
  }
})

test('operador: dos usuarios quedan identificados por su sesión; el navegador no puede suplantarlo', async () => {
  const operadores = [
    { usuarioId: USUARIO_ID, login: 'ana', windevUserId: 2, apellido: 'Pérez', nombre: 'Ana' },
    { usuarioId: '33333333-3333-4333-8333-333333333333', login: 'bruno', windevUserId: 3, apellido: 'Gómez', nombre: 'Bruno' },
  ]
  for (const auth of operadores) {
    const db = crearDb({ nombre: 'BD_A', documento: {
      id: DOCUMENTO_ID, estado: 'PENDIENTE', proveedor_id: 10,
      comprobante_id: null, remito_id: null, datos_json: datosDocumentoConfirmado(),
    } })
    const resultado = await ejecutarController(registrarComprobante, {
      db,
      auth,
      body: bodyIntegrado({ documento_id: DOCUMENTO_ID, usuario_id: 999, usuario_nombre: 'suplantado', creado_por_usuario_id: SUPLANTADO }),
      fetchImpl: async () => respuestaWinDev({ ok: true, estado: 'APLICADA' }),
    })
    assert.equal(resultado.res.statusCode, 201)
    const enviado = JSON.parse(resultado.urls[0].options.body)
    assert.deepEqual([enviado.usuarioId, enviado.usuarioNombre], [auth.windevUserId, `${auth.apellido}, ${auth.nombre}`])
    const cabecera = db.eventos.find(([tipo]) => tipo === 'crearCabecera')[1]
    assert.deepEqual([cabecera.usuario_id, cabecera.creado_por_usuario_id], [auth.windevUserId, auth.usuarioId])
    const cierre = db.eventos.find(([tipo, args]) => tipo === 'actualizarDocumento' && args.data.estado === 'PROCESADO')[1]
    assert.equal(cierre.data.procesado_por_usuario_id, auth.usuarioId)
  }
})

test('operador: el alta manual guarda el UUID de cada sesión y no el que envía el navegador', async () => {
  for (const usuarioId of [USUARIO_ID, '33333333-3333-4333-8333-333333333333']) {
    const db = crearDb({ nombre: 'BD_A' })
    const resultado = await ejecutarController(registrarComprobante, {
      db,
      auth: { usuarioId, login: 'operador', windevUserId: 3 },
      body: bodyIntegrado({ creado_por_usuario_id: SUPLANTADO, usuarioId: SUPLANTADO }),
      fetchImpl: async () => respuestaWinDev({ ok: true, estado: 'APLICADA' }),
    })
    assert.equal(resultado.res.statusCode, 201)
    assert.equal(db.eventos.find(([tipo]) => tipo === 'crearCabecera')[1].creado_por_usuario_id, usuarioId)
    assert.equal(db.eventos.some(([tipo]) => tipo === 'actualizarDocumento'), false)
  }
})

test('operador: sin identidad en la sesión no se registra ni se llama a WinDev', async () => {
  for (const auth of [null, {}, { login: 'operador' }, { usuarioId: 1, login: 'operador', windevUserId: 3 }, { usuarioId: USUARIO_ID, login: 'operador' }, { usuarioId: USUARIO_ID, login: 'operador', windevUserId: 0 }]) {
    const db = crearDb({ nombre: 'BD_A' })
    const resultado = await ejecutarController(registrarComprobante, {
      db, auth, body: bodyIntegrado({ creado_por_usuario_id: SUPLANTADO }),
    })
    assert.equal(resultado.res.statusCode, 401)
    assert.deepEqual([db.eventos, resultado.urls], [[], []])
  }
})

test('operador: el registro no exige usuario_id en la petición', async () => {
  const { usuario_id: _id, usuario_nombre: _nombre, ...body } = bodyIntegrado()
  const resultado = await ejecutarController(registrarComprobante, {
    db: crearDb({ nombre: 'BD_A' }),
    body,
    fetchImpl: async () => respuestaWinDev({ ok: true, estado: 'APLICADA' }),
  })
  assert.equal(resultado.res.statusCode, 201)
})
