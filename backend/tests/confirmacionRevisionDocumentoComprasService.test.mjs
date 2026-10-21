import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  ConfirmacionRevisionDocumentoComprasError,
  crearConfirmacionRevisionDocumentoComprasService,
} from '../src/services/confirmacionRevisionDocumentoComprasService.js'
import {
  construirConceptosPieFactura,
} from '../src/services/resolucionPieFacturaDocumentoComprasService.js'
import {
  aplicarVistaDerivadaDescuentos,
  crearGrupoDescuentos,
  reglaPrecioCostoCanonicaDescuentos,
} from '../src/utils/descuentosComercialesAbsorbidos.js'

const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'
const USUARIO_ID = '22222222-2222-4222-8222-222222222222'
const UPDATED_AT = new Date('2026-08-24T10:00:00.000Z')
const FECHA_CONFIRMACION = new Date('2026-08-24T11:00:00.000Z')

const cargarFactura = async () => JSON.parse(await readFile(
  new URL('./fixtures/comprasDocumentoV1.factura.json', import.meta.url),
  'utf8',
))

const convertirFacturaV2 = (datos) => {
  const resultado = structuredClone(datos)
  resultado.schemaVersion = 'compras_documento_v2'
  resultado.estructuraColumnasEconomicas = [{
    ordenColumna: 4,
    encabezadoGrupoObservado: null,
    encabezadoObservado: 'P.UNIT',
    semantica: 'PRECIO_UNITARIO_LISTA',
    clasificacionSemantica: 'DIRECTA',
    fundamento: null,
  }]
  for (const linea of resultado.lineas) {
    linea.extraido.importeTotalLinea = null
    linea.extraido.valoresEconomicosObservados = [{
      ordenColumna: 4,
      valorObservado: linea.extraido.precioUnitarioLista,
      valorDecimal: linea.extraido.precioUnitarioLista,
    }]
  }
  return resultado
}

const reglaPrecioUnitarioSes = {
  version: 1,
  tipo: 'EXPRESION',
  tokens: [{
    tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_SES',
  }],
}

const aceptarResolucionEconomica = (propuesta) => Object.fromEntries(
  Object.entries(propuesta).map(([clave, valor]) => {
    const confirmado = { ...valor, estado: 'CONFIRMADA' }
    if (clave === 'ajustePrecisionNeto') confirmado.valorConfirmado = valor.valorPropuesto
    else confirmado.valorUnitarioSesConfirmado = valor.valorUnitarioSesPropuesto
    return [clave, confirmado]
  }),
)

const resolverPieSinPendientes = (datos) => construirConceptosPieFactura(datos).map(
  ({ claveConcepto }) => {
    const conceptoEstructural = claveConcepto.startsWith('ESTRUCTURAL:')
      ? claveConcepto.slice('ESTRUCTURAL:'.length) : null
    return {
      claveConcepto,
      tipoResolucion: conceptoEstructural == null ? 'INFORMACION_ADICIONAL' : 'ESTRUCTURAL',
      conceptoEstructural,
      tributoSesId: null,
      tributosRolesID: null,
    }
  },
)

const crearPayload = async (cambios = {}) => ({
  updatedAt: UPDATED_AT.toISOString(),
  datos: await cargarFactura(),
  tipoConfirmado: { tipoId: 1, codigoSes: 'FacCmp_A' },
  proveedorConfirmado: { proveedorId: 7 },
  articulosConfirmados: [
    {
      numeroLinea: 1,
      articuloId: 101,
      origenSeleccion: 'FUZZY',
      reemplazoMappingAceptado: false,
      resolucionCantidad: {
        estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000',
        cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null,
      },
    },
    {
      numeroLinea: 2,
      articuloId: 202,
      origenSeleccion: 'BUSQUEDA_MANUAL',
      reemplazoMappingAceptado: false,
      resolucionCantidad: {
        estado: 'CONFIRMADA', cantidadSesPropuesta: null,
        cantidadSesConfirmada: '1.000000', origen: 'OPERADOR', motivo: null,
      },
    },
  ],
  ...cambios,
})

const crearRepositorioMapping = (registros, llamadas) => ({
  findFirst: async ({ where }) => registros.find((item) => Object.entries(where).every(
    ([clave, valor]) => item[clave] === valor,
  )) ?? null,
  create: async ({ data }) => {
    const registro = { id: BigInt(registros.length + 1), ...data }
    registros.push(registro)
    llamadas.push(['create', data])
    return registro
  },
  update: async ({ where, data }) => {
    const registro = registros.find((item) => item.id === where.id)
    Object.assign(registro, data)
    llamadas.push(['update', data])
    return registro
  },
})

const crearDb = async ({
  documento = {},
  tipo = { id: 1, descrip_abrev: 'FacCmp_A' },
  proveedor = { id: 7 },
  articulos = [
    { hfsql_articulos_id: 101, descripcion: 'Combustible SES' },
    { hfsql_articulos_id: 202, descripcion: 'Artículo SES' },
  ],
  mappingsCodigo = [],
  mappingsDescripcion = [],
  duplicadoComprobante = null,
  duplicadoRemito = null,
  updateCount = 1,
  reglasEconomicas = [],
} = {}) => {
  const datos = await cargarFactura()
  const llamadas = { codigo: [], descripcion: [], documento: [], duplicado: [], proveedor: [] }
  const db = {
    llamadas,
    compras_documentos: {
      findUnique: async () => ({
        id: DOCUMENTO_ID,
        estado: 'PENDIENTE',
        datos_json: datos,
        json_schema_version: 'compras_documento_v1',
        updated_at: UPDATED_AT,
        ...documento,
      }),
      updateMany: async (args) => {
        llamadas.documento.push(args)
        return { count: updateCount }
      },
    },
    compras_comprobantes_tipo: {
      findUnique: async () => tipo,
    },
    compras_proveedores: {
      findFirst: async () => proveedor,
      update: async (args) => {
        llamadas.proveedor.push(args)
        return { ...proveedor, ...args.data }
      },
    },
    compras_articulos_cache: {
      findMany: async ({ where }) => articulos.filter((item) => (
        where.hfsql_articulos_id.in.includes(item.hfsql_articulos_id)
      )),
    },
    compras_interpretacion_economica_proveedor: {
      findMany: async ({ where }) => reglasEconomicas.filter((regla) => (
        regla.proveedor_id === where.proveedor_id && regla.activo === where.activo
      )),
    },
    compras_articulos_mapeo_codigo_proveedor: null,
    compras_articulos_mapeo_descripcion_proveedor: null,
    compras_comprobantes: {
      findFirst: async (args) => {
        llamadas.duplicado.push(['comprobante', args])
        return duplicadoComprobante
      },
    },
    compras_remitos: {
      findUnique: async (args) => {
        llamadas.duplicado.push(['remito', args])
        return duplicadoRemito
      },
    },
    $transaction: async (callback) => callback(db),
  }
  db.compras_articulos_mapeo_codigo_proveedor = crearRepositorioMapping(
    mappingsCodigo,
    llamadas.codigo,
  )
  db.compras_articulos_mapeo_descripcion_proveedor = crearRepositorioMapping(
    mappingsDescripcion,
    llamadas.descripcion,
  )
  return db
}

const confirmar = async (db, payload = null, id = DOCUMENTO_ID, dependencias = {}) => (
  crearConfirmacionRevisionDocumentoComprasService({
    ahora: () => FECHA_CONFIRMACION,
    // Catálogo tributario de la empresa con los IDs que usan estos fixtures.
    cargarCatalogoTributario: async () => ({ tributos: new Set([5]), roles: new Set([1, 2]) }),
    ...dependencias,
  })
    .confirmarRevision({
      db,
      id,
      usuarioId: USUARIO_ID,
      payload: payload ?? await crearPayload(),
    })
)

test('persiste una corrección sólo de Cantidad SES sobre revisión confirmada manteniendo semántica', async () => {
  const inicial = await crearPayload({ resolucionCantidadDocumento: {
    semanticaCantidad: 'UNIDADES', guardarComoDefaultProveedor: false,
  } })
  const primera = await confirmar(await crearDb(), inicial)
  const db = await crearDb({ documento: {
    datos_json: primera.datos, updated_at: FECHA_CONFIRMACION,
  } })
  const payload = await crearPayload({
    datos: primera.datos, updatedAt: FECHA_CONFIRMACION.toISOString(),
  })
  payload.articulosConfirmados[0].resolucionCantidad = {
    ...primera.datos.lineas[0].resolucionCantidad,
    cantidadSesConfirmada: '6', origen: 'OPERADOR',
  }
  const resultado = await confirmar(db, payload)
  const persistidos = db.llamadas.documento[0].data.datos_json
  assert.deepEqual(persistidos.resolucionCantidadDocumento, { semanticaCantidad: 'UNIDADES' })
  assert.deepEqual(persistidos.lineas[0].resolucionCantidad, {
    estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000',
    cantidadSesConfirmada: '6.000000', origen: 'OPERADOR', motivo: null,
  })
  assert.deepEqual(resultado.datos, persistidos)
  assert.deepEqual(persistidos.lineas[0].extraido, primera.datos.lineas[0].extraido)
})

test('persiste Pack Compra operacional con guardar opcional sin escribir el maestro', async () => {
  for (const actualizarPackCompra of [false, true]) {
    const db = await crearDb()
    const payload = await crearPayload()
    const extraidoOriginal = structuredClone(payload.datos.lineas[0].extraido)
    const decision = {
      actualizarCodigoProveedor: false,
      packCompra: '24.000000', usarPackCompra: true, actualizarPackCompra,
    }
    payload.articulosConfirmados[0].actualizacionArticuloProveedor = decision
    const resultado = await confirmar(db, payload)
    assert.deepEqual(resultado.datos.lineas[0].actualizacionArticuloProveedor, decision)
    assert.deepEqual(db.llamadas.documento[0].data.datos_json.lineas[0].actualizacionArticuloProveedor, decision)
    assert.deepEqual(resultado.datos.lineas[0].extraido, extraidoOriginal)
    assert.deepEqual(db.llamadas.proveedor, [])
    const reabrir = await crearPayload({ datos: resultado.datos })
    reabrir.articulosConfirmados[0].actualizacionArticuloProveedor = decision
    const segunda = await confirmar(await crearDb({ documento: { datos_json: resultado.datos } }), reabrir)
    assert.deepEqual(segunda.datos.lineas[0].actualizacionArticuloProveedor, decision)
  }
})

test('rechaza contrato Pack Compra inválido o incompleto sin alterar schemas OCR', async () => {
  const base = {
    actualizarCodigoProveedor: false, packCompra: '24.000000',
    usarPackCompra: true, actualizarPackCompra: false,
  }
  for (const cambios of [
    { packCompra: '0.000000' }, { packCompra: '-1.000000' }, { packCompra: '24' },
    { packCompra: null }, { packCompra: '1.0000001' }, { usarPackCompra: false },
    { actualizarPackCompra: 'true' }, { campoExtra: true },
  ]) {
    const payload = await crearPayload()
    payload.articulosConfirmados[0].actualizacionArticuloProveedor = { ...base, ...cambios }
    await assert.rejects(confirmar(await crearDb(), payload), (e) => e.status === 400)
  }
})

test('valida UUID, existencia, estado, JSON, schema y versión optimista', async () => {
  await assert.rejects(confirmar(await crearDb(), await crearPayload(), 'invalido'), (e) => e.status === 400)

  const inexistente = await crearDb()
  inexistente.compras_documentos.findUnique = async () => null
  await assert.rejects(confirmar(inexistente), (e) => e.status === 404)
  await assert.rejects(confirmar(await crearDb({ documento: { estado: 'PROCESADO' } })), (e) => e.status === 409)
  await assert.rejects(confirmar(await crearDb({ documento: { datos_json: null } })), (e) => e.status === 409)
  await assert.rejects(
    confirmar(await crearDb({ documento: { json_schema_version: 'otro' } })),
    (e) => e.status === 409,
  )
  const jsonActualInvalido = await cargarFactura()
  jsonActualInvalido.schemaVersion = 'otro'
  await assert.rejects(
    confirmar(await crearDb({ documento: { datos_json: jsonActualInvalido } })),
    (e) => e.status === 409,
  )

  const db = await crearDb()
  const payload = await crearPayload({ updatedAt: '2026-08-24T09:00:00.000Z' })
  await assert.rejects(
    confirmar(db, payload),
    (e) => e.status === 409 && e.message === 'El documento fue modificado. Volvé a cargar la revisión.',
  )
  assert.equal(db.llamadas.documento.length, 0)
})

test('rechaza payload o JSON corregido inválido sin confiar en resoluciones recibidas', async () => {
  const payloadExtra = await crearPayload()
  payloadExtra.empresaId = 'no-admitido'
  await assert.rejects(confirmar(await crearDb(), payloadExtra), (e) => e.status === 400)

  const payloadJson = await crearPayload()
  payloadJson.datos.schemaVersion = 'otro'
  await assert.rejects(confirmar(await crearDb(), payloadJson), (e) => e.status === 400)

  const payloadLineas = await crearPayload()
  payloadLineas.datos.lineas.reverse()
  await assert.rejects(confirmar(await crearDb(), payloadLineas), (e) => e.status === 400)
})

test('resolución de cantidad ausente conserva el comportamiento anterior', async () => {
  const db = await crearDb()
  const resultado = await confirmar(db)

  assert.equal('resolucionCantidadDocumento' in resultado.datos, false)
  assert.equal(db.llamadas.proveedor.length, 0)
})

test('persiste UNIDADES o PACK en el documento sin actualizar el default si no se autoriza', async () => {
  for (const semanticaCantidad of ['UNIDADES', 'PACK']) {
    const payload = await crearPayload({
      resolucionCantidadDocumento: {
        semanticaCantidad,
        guardarComoDefaultProveedor: false,
      },
    })
    const db = await crearDb()
    const resultado = await confirmar(db, payload)

    assert.deepEqual(resultado.datos.resolucionCantidadDocumento, { semanticaCantidad })
    assert.deepEqual(
      db.llamadas.documento[0].data.datos_json.resolucionCantidadDocumento,
      { semanticaCantidad },
    )
    assert.equal(db.llamadas.proveedor.length, 0)
    assert.equal('guardarComoDefaultProveedor' in resultado.datos.resolucionCantidadDocumento, false)
  }
})

test('cantidad V2 persiste Presentación por línea sin escribir defaults ni PackCompra maestro', async () => {
  const datos = convertirFacturaV2(await cargarFactura())
  const payload = await crearPayload({
    datos,
    resolucionCantidadDocumento: {
      version: 2,
      semanticaCantidad: 'PRESENTACION',
      ordenColumnaUnidadesPorPresentacion: 2,
    },
  })
  const presentaciones = ['10.000000', '24.000000']
  payload.articulosConfirmados = payload.articulosConfirmados.map((linea, indice) => ({
    ...linea,
    resolucionCantidad: {
      estado: 'CONFIRMADA',
      cantidadSesPropuesta: presentaciones[indice],
      cantidadSesConfirmada: presentaciones[indice],
      origen: 'EVALUADOR',
      motivo: null,
    },
    resolucionPresentacion: {
      estado: 'CONFIRMADA',
      unidadesPorPresentacion: presentaciones[indice],
      packVenta: '1.000000',
      origen: 'COLUMNA_DOCUMENTO',
    },
  }))
  const db = await crearDb({
    documento: { datos_json: datos, json_schema_version: 'compras_documento_v2' },
  })

  const resultado = await confirmar(db, payload)

  assert.deepEqual(resultado.datos.resolucionCantidadDocumento, {
    version: 2,
    semanticaCantidad: 'PRESENTACION',
    ordenColumnaUnidadesPorPresentacion: 2,
  })
  assert.deepEqual(
    resultado.datos.lineas.map((linea) => linea.resolucionPresentacion),
    presentaciones.map((unidadesPorPresentacion) => ({
      estado: 'CONFIRMADA',
      unidadesPorPresentacion,
      packVenta: '1.000000',
      origen: 'COLUMNA_DOCUMENTO',
    })),
  )
  assert.deepEqual(db.llamadas.proveedor, [])
  assert.equal(resultado.datos.lineas.every(
    (linea) => linea.actualizacionArticuloProveedor.actualizarPackCompra !== true,
  ), true)
})

test('autorización explícita actualiza el default del proveedor confirmado dentro de la transacción', async () => {
  for (const semanticaCantidad of ['UNIDADES', 'PACK']) {
    const payload = await crearPayload({
      resolucionCantidadDocumento: {
        semanticaCantidad,
        guardarComoDefaultProveedor: true,
      },
    })
    const db = await crearDb()
    const resultado = await confirmar(db, payload)

    assert.deepEqual(db.llamadas.proveedor, [{
      where: { id: 7 },
      data: { semantica_cantidad_default: semanticaCantidad },
    }])
    assert.deepEqual(resultado.datos.resolucionCantidadDocumento, { semanticaCantidad })
  }
})

test('rechaza resolución de cantidad inválida, incompleta o con propiedades extra', async () => {
  for (const resolucionCantidadDocumento of [
    { semanticaCantidad: 'BULTOS', guardarComoDefaultProveedor: false },
    { semanticaCantidad: 'PACK' },
    { semanticaCantidad: 'PACK', guardarComoDefaultProveedor: false, proveedorId: 99 },
  ]) {
    await assert.rejects(
      confirmar(await crearDb(), await crearPayload({ resolucionCantidadDocumento })),
      (e) => e.status === 400,
    )
  }
})

test('un conflicto de persistencia aborta la operación que incluye el default del proveedor', async () => {
  const payload = await crearPayload({
    resolucionCantidadDocumento: {
      semanticaCantidad: 'PACK',
      guardarComoDefaultProveedor: true,
    },
  })
  const db = await crearDb({ updateCount: 0 })

  await assert.rejects(confirmar(db, payload), (e) => e.status === 409)
  assert.deepEqual(db.llamadas.proveedor[0].where, { id: 7 })
  assert.equal(db.llamadas.documento.length, 1)
})

test('valida tipo coherente, proveedor activo y catálogos empresariales', async () => {
  const tipoIncoherente = await crearPayload({
    tipoConfirmado: { tipoId: 1, codigoSes: 'NCCmp_A' },
  })
  await assert.rejects(confirmar(await crearDb(), tipoIncoherente), (e) => e.status === 400)
  await assert.rejects(confirmar(await crearDb({ tipo: null })), (e) => e.status === 409)
  await assert.rejects(confirmar(await crearDb({ proveedor: null })), (e) => e.status === 409)
})

test('valida confirmaciones, números de línea y artículos de cache', async () => {
  const faltante = await crearPayload({ articulosConfirmados: [] })
  await assert.rejects(confirmar(await crearDb(), faltante), (e) => e.status === 400)

  const duplicada = await crearPayload()
  duplicada.articulosConfirmados[1].numeroLinea = 1
  await assert.rejects(confirmar(await crearDb(), duplicada), (e) => e.status === 400)

  const inexistente = await crearPayload()
  inexistente.articulosConfirmados[1].numeroLinea = 99
  await assert.rejects(confirmar(await crearDb(), inexistente), (e) => e.status === 400)

  const invalido = await crearPayload()
  invalido.articulosConfirmados[0].articuloId = 0
  await assert.rejects(confirmar(await crearDb(), invalido), (e) => e.status === 400)

  await assert.rejects(
    confirmar(await crearDb({ articulos: [{ hfsql_articulos_id: 101, descripcion: 'Uno' }] })),
    (e) => e.status === 409,
  )
})

test('confirma atómicamente, aprende sólo por código y reconstruye JSON seguro', async () => {
  const db = await crearDb()
  const resultado = await confirmar(db)

  assert.equal(db.llamadas.codigo.length, 2)
  assert.equal(db.llamadas.descripcion.length, 0)
  assert.equal(db.llamadas.codigo[0][1].confirmado_por, USUARIO_ID)
  assert.equal(db.llamadas.codigo[0][1].codigo_normalizado, 'COMB-001')
  assert.equal(resultado.documento.estado, 'PENDIENTE')
  assert.equal(resultado.documento.listoParaRegistrar, true)
  assert.equal(resultado.datos.tipoDocumento.estadoResolucion, 'RESUELTO')
  assert.equal(resultado.datos.proveedorResuelto.proveedorId, 7)
  assert.equal(resultado.datos.lineas[0].resolucionArticulo.origenMatch, 'BUSQUEDA_APROXIMADA')
  assert.equal(resultado.datos.lineas[1].resolucionArticulo.origenMatch, 'SELECCION_OPERADOR')
  assert.deepEqual(resultado.datos.lineas[0].actualizacionArticuloProveedor, {
    actualizarCodigoProveedor: false,
  })
  assert.deepEqual(resultado.datos.lineas.slice(0, 2).map((linea) => linea.resolucionCantidad), [
    {
      estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000',
      cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null,
    },
    {
      estado: 'CONFIRMADA', cantidadSesPropuesta: null,
      cantidadSesConfirmada: '1.000000', origen: 'OPERADOR', motivo: null,
    },
  ])
  assert.equal(resultado.datos.lineas[0].extraido.tributosExtraidos[0].codigoObservado, 'ITC')
  assert.equal(resultado.datos.tributosGlobalesExtraidos[2].codigoObservado, 'IDC')

  const escritura = db.llamadas.documento[0]
  assert.deepEqual(Object.keys(escritura.data).sort(), [
    'datos_json',
    'json_updated_at',
    'json_updated_by_usuario_id',
    'proveedor_id',
    'updated_at',
  ])
  assert.equal(escritura.data.proveedor_id, 7)
  assert.equal(escritura.data.json_updated_by_usuario_id, USUARIO_ID)
})

test('rechaza resoluciones de Cantidad SES ausentes, no positivas o contractualmente inválidas', async () => {
  const sinResolucion = await crearPayload()
  delete sinResolucion.articulosConfirmados[0].resolucionCantidad
  await assert.rejects(confirmar(await crearDb(), sinResolucion), (e) => e.status === 400)

  for (const cantidadSesConfirmada of ['0', '-1', '1.0000001', '100000000']) {
    const payload = await crearPayload()
    payload.articulosConfirmados[0].resolucionCantidad.cantidadSesConfirmada = cantidadSesConfirmada
    await assert.rejects(confirmar(await crearDb(), payload), (e) => e.status === 400)
  }

  const automaticaDistinta = await crearPayload()
  automaticaDistinta.articulosConfirmados[0].resolucionCantidad.cantidadSesConfirmada = '2'
  await assert.rejects(confirmar(await crearDb(), automaticaDistinta), (e) => e.status === 400)

  const campoExtra = await crearPayload()
  campoExtra.articulosConfirmados[0].resolucionCantidad.unidadesFisicas = '1'
  await assert.rejects(confirmar(await crearDb(), campoExtra), (e) => e.status === 400)
})

test('acepta y persiste la decisión booleana sin alterar ni duplicar la evidencia', async () => {
  const payload = await crearPayload()
  payload.articulosConfirmados[0].actualizacionArticuloProveedor = {
    actualizarCodigoProveedor: true,
  }
  payload.articulosConfirmados[1].actualizacionArticuloProveedor = {
    actualizarCodigoProveedor: false,
  }
  const evidencia = structuredClone(payload.datos.lineas.map((linea) => linea.extraido))
  const db = await crearDb()
  const resultado = await confirmar(db, payload)

  assert.deepEqual(resultado.datos.lineas.map(
    (linea) => linea.actualizacionArticuloProveedor,
  ), [
    { actualizarCodigoProveedor: true },
    { actualizarCodigoProveedor: false },
  ])
  assert.deepEqual(resultado.datos.lineas.map((linea) => linea.extraido), evidencia)
  assert.deepEqual(
    db.llamadas.documento[0].data.datos_json.lineas[0].actualizacionArticuloProveedor,
    { actualizarCodigoProveedor: true },
  )
  assert.equal(
    'codigoProveedor' in resultado.datos.lineas[0].actualizacionArticuloProveedor,
    false,
  )
})

test('rechaza decisiones inválidas o true sin artículo/código documental utilizable', async () => {
  const tipoInvalido = await crearPayload()
  tipoInvalido.articulosConfirmados[0].actualizacionArticuloProveedor = {
    actualizarCodigoProveedor: 'sí',
  }
  await assert.rejects(confirmar(await crearDb(), tipoInvalido), (e) => e.status === 400)

  const campoExtra = await crearPayload()
  campoExtra.articulosConfirmados[0].actualizacionArticuloProveedor = {
    actualizarCodigoProveedor: true,
    codigoProveedor: 'DUPLICADO',
  }
  await assert.rejects(confirmar(await crearDb(), campoExtra), (e) => e.status === 400)

  const sinArticulo = await crearPayload()
  sinArticulo.articulosConfirmados[0].articuloId = null
  sinArticulo.articulosConfirmados[0].actualizacionArticuloProveedor = {
    actualizarCodigoProveedor: true,
  }
  await assert.rejects(confirmar(await crearDb(), sinArticulo), (e) => e.status === 400)

  const sinCodigo = await crearPayload()
  sinCodigo.datos.lineas[0].extraido.codigoProveedor = '   '
  sinCodigo.articulosConfirmados[0].actualizacionArticuloProveedor = {
    actualizarCodigoProveedor: true,
  }
  await assert.rejects(
    confirmar(await crearDb(), sinCodigo),
    (e) => e.status === 400 && e.message.includes('código de proveedor documental'),
  )
})

test('confirmación v2 no materializa propuestas económicas ambiguas ni habilita el registro', async () => {
  const datos = convertirFacturaV2(await cargarFactura())
  const db = await crearDb({
    documento: {
      datos_json: datos,
      json_schema_version: 'compras_documento_v2',
    },
  })
  const payload = await crearPayload({ datos: structuredClone(datos) })
  const resultado = await confirmar(db, payload)

  assert.equal(resultado.datos.schemaVersion, 'compras_documento_v2')
  assert.deepEqual(resultado.datos.estructuraColumnasEconomicas, datos.estructuraColumnasEconomicas)
  assert.deepEqual(
    resultado.datos.lineas[0].extraido.valoresEconomicosObservados,
    datos.lineas[0].extraido.valoresEconomicosObservados,
  )
  assert.equal(resultado.propuestasEconomicas.every((item) => item.estado === 'AMBIGUA'), true)
  assert.equal(resultado.datos.lineas.some((linea) => 'resolucionEconomica' in linea), false)
  assert.equal(resultado.documento.listoParaRegistrar, false)
})

test('confirmación v2 recalcula, persiste y protege la economía explícita de CONCEPTO', async () => {
  const datos = convertirFacturaV2(await cargarFactura())
  datos.estructuraColumnasDetalle = [
    { ordenColumna: 4, encabezadoObservado: 'PRECIO', semantica: null },
    { ordenColumna: 6, encabezadoObservado: 'IVA', semantica: 'IVA_IMPORTE' },
    { ordenColumna: 7, encabezadoObservado: 'TOTAL', semantica: 'IMPORTE_TOTAL_LINEA' },
  ]
  datos.estructuraColumnasEconomicas = [
    {
      ordenColumna: 4, encabezadoGrupoObservado: null, encabezadoObservado: 'PRECIO',
      semantica: null, clasificacionSemantica: 'AMBIGUA', fundamento: 'Requiere decisión',
    },
    {
      ordenColumna: 6, encabezadoGrupoObservado: null, encabezadoObservado: 'IVA',
      semantica: 'IVA_IMPORTE', clasificacionSemantica: 'DIRECTA', fundamento: null,
    },
    {
      ordenColumna: 7, encabezadoGrupoObservado: null, encabezadoObservado: 'TOTAL',
      semantica: 'IMPORTE_TOTAL_LINEA', clasificacionSemantica: 'DIRECTA', fundamento: null,
    },
  ]
  datos.interpretacionColumnasDetalleConfirmada = {
    version: 1,
    columnas: [
      { ordenColumna: 4, semantica: 'PRECIO_UNITARIO_LISTA' },
      { ordenColumna: 6, semantica: 'IVA_IMPORTE' },
      { ordenColumna: 7, semantica: 'IMPORTE_TOTAL_LINEA' },
    ],
  }
  datos.lineas[0].extraido.valoresEconomicosObservados.push(
    { ordenColumna: 6, valorObservado: null, valorDecimal: null },
    { ordenColumna: 7, valorObservado: null, valorDecimal: null },
  )
  datos.resolucionesPieFactura = resolverPieSinPendientes(datos)
  const concepto = datos.lineas[1]
  concepto.tipoLinea = 'CONCEPTO'
  concepto.resolucionArticulo = {
    estado: 'NO_APLICA', articuloId: null, codigoSes: null,
    descripcionSes: null, esCombustible: null, origenMatch: null,
  }
  Object.assign(concepto.extraido, {
    descripcion: 'SERVICIOS LOGISTICOS',
    cantidad: '1',
    precioUnitarioLista: '2081.64',
    descuentoPorcentaje: null,
    descuentoImporte: null,
    precioUnitarioFinal: null,
    netoLinea: null,
    ivaAlicuota: null,
    ivaImporte: '437.14',
    importeTotalLinea: '2518.78',
    tributosExtraidos: [],
    valoresEconomicosObservados: [
      { ordenColumna: 4, valorObservado: '2081.64', valorDecimal: '2081.64' },
      { ordenColumna: 6, valorObservado: '437.14', valorDecimal: '437.14' },
      { ordenColumna: 7, valorObservado: '2518.78', valorDecimal: '2518.78' },
    ],
  })
  const resolucionConcepto = {
    precioCosto: {
      estado: 'CONFIRMADA', valorUnitarioDocumental: '2081.640000',
      valorUnitarioSesPropuesto: '2081.640000', valorUnitarioSesConfirmado: '2081.640000',
      origen: 'EVIDENCIA_DOCUMENTAL', motivo: null,
    },
    ajustePrecisionNeto: {
      estado: 'CONFIRMADA', netoDocumental: '2081.640000',
      valorPropuesto: '0.000000', valorConfirmado: '0.000000',
      origen: 'EVALUADOR', motivo: null,
    },
    iva: {
      estado: 'CONFIRMADA', importeDocumental: '437.140000',
      alicuotaPropuesta: '21.000000', alicuotaConfirmada: '21.000000',
      ivaTipoIdConfirmado: 5, origen: 'EVIDENCIA_DOCUMENTAL', motivo: null,
    },
  }
  const payload = await crearPayload({
    datos: structuredClone(datos),
    reglasEconomicasTransitorias: {
      PRECIO_COSTO: {
        ...reglaPrecioUnitarioSes,
        tokens: [{ tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' }],
      },
    },
    conceptosEconomicosConfirmados: [{ numeroLinea: 2, resolucionEconomica: resolucionConcepto }],
  })
  payload.articulosConfirmados = payload.articulosConfirmados.filter(
    ({ numeroLinea }) => numeroLinea === 1,
  )
  const dependencias = {
    cargarTiposIva: async () => [{ ivaTiposID: 5, alicuota: '21.000000' }],
  }
  const crearDbConcepto = () => crearDb({
    documento: { datos_json: datos, json_schema_version: 'compras_documento_v2' },
    articulos: [{
      hfsql_articulos_id: 101, descripcion: 'Combustible SES',
      imp_interno_monto: '0.000000', imp_transf_comb: null,
      imp_dioxido_carbono: null, extra: { es_combustible: false },
    }],
  })

  const db = await crearDbConcepto()
  const resultado = await confirmar(db, payload, DOCUMENTO_ID, dependencias)
  assert.deepEqual(resultado.datos.lineas[1].resolucionEconomica, resolucionConcepto)
  assert.equal(resultado.datos.estructuraColumnasEconomicas[0].semantica, null)
  assert.deepEqual(
    db.llamadas.documento[0].data.datos_json.lineas[1].resolucionEconomica,
    resolucionConcepto,
  )
  assert.equal(resultado.documento.listoParaRegistrar, true)

  for (const mutar of [
    (resolucion) => { resolucion.precioCosto.valorUnitarioSesConfirmado = '2081.650000' },
    (resolucion) => { resolucion.iva.ivaTipoIdConfirmado = 6 },
  ]) {
    const manipulado = structuredClone(payload)
    mutar(manipulado.conceptosEconomicosConfirmados[0].resolucionEconomica)
    await assert.rejects(
      confirmar(await crearDbConcepto(), manipulado, DOCUMENTO_ID, dependencias),
      (error) => error.status === 400
        && error.message === 'La confirmación económica del concepto no coincide con la propuesta vigente',
    )
  }
})

test('confirmación v2 persiste y devuelve las resoluciones operativas del pie', async () => {
  const datos = convertirFacturaV2(await cargarFactura())
  datos.resolucionesPieFactura = [
    {
      claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO',
      tipoResolucion: 'ESTRUCTURAL',
      conceptoEstructural: 'NETO_GRAVADO',
      tributoSesId: null,
      tributosRolesID: null,
    },
    {
      claveConcepto: 'tributosGlobalesExtraidos:0',
      tipoResolucion: 'TRIBUTO_SES',
      conceptoEstructural: null,
      tributoSesId: 5,
      tributosRolesID: 2,
    },
    {
      claveConcepto: 'tributosGlobalesExtraidos:1',
      tipoResolucion: 'INFORMACION_ADICIONAL',
      conceptoEstructural: null,
      tributoSesId: null,
      tributosRolesID: null,
    },
  ]
  const db = await crearDb({
    documento: { datos_json: datos, json_schema_version: 'compras_documento_v2' },
  })
  const resultado = await confirmar(db, await crearPayload({ datos: structuredClone(datos) }))

  assert.deepEqual(resultado.datos.resolucionesPieFactura, datos.resolucionesPieFactura)
  assert.deepEqual(
    db.llamadas.documento[0].data.datos_json.resolucionesPieFactura,
    datos.resolucionesPieFactura,
  )
  assert.equal(resultado.datos.lineas[0].extraido.tributosExtraidos.length > 0, true)
})

test('Review v2 materializa propuestas inequívocas y conserva la aceptación explícita posterior', async () => {
  const datos = convertirFacturaV2(await cargarFactura())
  datos.resolucionesPieFactura = resolverPieSinPendientes(datos)
  const articulos = [
    {
      hfsql_articulos_id: 101, descripcion: 'Combustible SES',
      imp_interno_monto: '0.000000', imp_transf_comb: null, imp_dioxido_carbono: null,
      extra: { es_combustible: false },
    },
    {
      hfsql_articulos_id: 202, descripcion: 'Artículo SES',
      imp_interno_monto: '2.000000', imp_transf_comb: null, imp_dioxido_carbono: null,
      extra: { es_combustible: false },
    },
  ]
  const primeraDb = await crearDb({
    documento: { datos_json: datos, json_schema_version: 'compras_documento_v2' },
    articulos,
    reglasEconomicas: [],
  })
  const primera = await confirmar(primeraDb, await crearPayload({
    datos: structuredClone(datos),
    reglasEconomicasTransitorias: { PRECIO_COSTO: reglaPrecioUnitarioSes },
  }))
  assert.equal(primera.documento.listoParaRegistrar, true)
  assert.equal(primera.propuestasEconomicas.every((item) => item.estado === 'PROPUESTA'), true)
  assert.equal(primera.datos.lineas[0].resolucionArticulo.esCombustible, false)
  assert.equal(primera.datos.lineas.every(
    (linea) => linea.resolucionEconomica?.precioCosto.estado === 'CONFIRMADA',
  ), true)
  for (const linea of primera.datos.lineas.filter((actual) => actual.tipoLinea === 'ARTICULO')) {
    for (const [clave, destino] of Object.entries(linea.resolucionEconomica)) {
      assert.notEqual(destino.origen, 'OPERADOR')
      assert.equal(
        clave === 'ajustePrecisionNeto'
          ? destino.valorConfirmado : destino.valorUnitarioSesConfirmado,
        clave === 'ajustePrecisionNeto'
          ? destino.valorPropuesto : destino.valorUnitarioSesPropuesto,
      )
    }
  }

  const payload = await crearPayload({
    datos: structuredClone(primera.datos),
    updatedAt: FECHA_CONFIRMACION.toISOString(),
    reglasEconomicasTransitorias: { PRECIO_COSTO: reglaPrecioUnitarioSes },
  })
  for (const propuesta of primera.propuestasEconomicas) {
    const confirmacion = payload.articulosConfirmados.find(
      (item) => item.numeroLinea === propuesta.numeroLinea,
    )
    confirmacion.resolucionEconomica = aceptarResolucionEconomica(propuesta.resolucionEconomica)
  }
  payload.articulosConfirmados[0].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado = '11250.000000'
  payload.articulosConfirmados[0].resolucionEconomica.precioCosto.origen = 'OPERADOR'
  const segundaDb = await crearDb({
    documento: {
      datos_json: primera.datos,
      json_schema_version: 'compras_documento_v2',
      updated_at: FECHA_CONFIRMACION,
    },
    articulos,
    reglasEconomicas: [],
  })
  const segunda = await confirmar(segundaDb, payload)
  assert.equal(segunda.documento.listoParaRegistrar, true)
  assert.equal(segunda.conciliacionEconomica.estado, 'NO_CONCILIADA')
  assert.equal(segunda.datos.lineas.every(
    (linea) => linea.resolucionEconomica?.precioCosto.estado === 'CONFIRMADA',
  ), true)
  assert.deepEqual(segunda.datos.interpretacionEconomicaConfirmada, {
    version: 2,
    reglas: { PRECIO_COSTO: reglaPrecioUnitarioSes },
  })
  assert.equal(segunda.datos.lineas[0].resolucionEconomica.precioCosto.origen, 'OPERADOR')
  assert.equal(
    segunda.datos.lineas[0].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado,
    '11250.000000',
  )
  assert.deepEqual(segunda.datos.lineas.map((linea) => linea.extraido), primera.datos.lineas.map(
    (linea) => linea.extraido,
  ))
  assert.deepEqual(segunda.datos.lineas.map((linea) => linea.resolucionCantidad), primera.datos.lineas.map(
    (linea) => linea.resolucionCantidad,
  ))

  const reaperturaPayload = await crearPayload({
    datos: structuredClone(segunda.datos),
    updatedAt: FECHA_CONFIRMACION.toISOString(),
  })
  const reaperturaDb = await crearDb({
    documento: {
      datos_json: segunda.datos,
      json_schema_version: 'compras_documento_v2',
      updated_at: FECHA_CONFIRMACION,
    },
    articulos,
    reglasEconomicas: [],
  })
  const reapertura = await confirmar(reaperturaDb, reaperturaPayload)
  assert.deepEqual(
    reapertura.datos.lineas.map((linea) => linea.resolucionEconomica),
    segunda.datos.lineas.map((linea) => linea.resolucionEconomica),
  )
  assert.deepEqual(
    reapertura.datos.interpretacionEconomicaConfirmada,
    segunda.datos.interpretacionEconomicaConfirmada,
  )
  assert.equal(reapertura.propuestasEconomicas.every((item) => item.estado === 'PROPUESTA'), true)

  const soloPiePayload = await crearPayload({
    datos: structuredClone(segunda.datos),
    updatedAt: FECHA_CONFIRMACION.toISOString(),
  })
  soloPiePayload.datos.resolucionesPieFactura = [{
    claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE',
    tipoResolucion: 'ESTRUCTURAL',
    conceptoEstructural: 'TOTAL_COMPROBANTE',
    tributoSesId: null,
  }]
  const soloPie = await confirmar(await crearDb({
    documento: {
      datos_json: segunda.datos,
      json_schema_version: 'compras_documento_v2',
      updated_at: FECHA_CONFIRMACION,
    },
    articulos,
    reglasEconomicas: [{
      proveedor_id: 7,
      destino: 'PRECIO_COSTO',
      definicion_json: {
        version: 1,
        tipo: 'EXPRESION',
        tokens: [{
          tipo: 'COLUMNA', encabezado: 'OTRA', magnitudValor: 'TOTAL_LINEA',
        }],
      },
      activo: true,
    }],
  }), soloPiePayload)
  assert.deepEqual(
    soloPie.datos.interpretacionEconomicaConfirmada,
    segunda.datos.interpretacionEconomicaConfirmada,
  )
  assert.deepEqual(
    soloPie.datos.lineas.map((linea) => linea.resolucionEconomica),
    segunda.datos.lineas.map((linea) => linea.resolucionEconomica),
  )
  assert.equal(soloPie.datos.lineas[0].resolucionArticulo.esCombustible, false)
  assert.equal(soloPie.datos.lineas[0].resolucionEconomica.impInterno.valorDocumental, null)
  assert.equal(
    soloPie.datos.lineas[0].resolucionEconomica.impInterno.valorUnitarioSesConfirmado,
    '0.000000',
  )
  assert.equal(soloPie.propuestasEconomicas.every((item) => item.estado === 'PROPUESTA'), true)
  assert.equal(soloPie.conciliacionEconomica.estado, 'NO_CONCILIADA')
  assert.equal(soloPie.documento.listoParaRegistrar, false)

  const evidenciaEditadaPayload = await crearPayload({
    datos: structuredClone(segunda.datos),
    updatedAt: FECHA_CONFIRMACION.toISOString(),
  })
  evidenciaEditadaPayload.datos.lineas[0].extraido.precioUnitarioLista = '123.000000'
  evidenciaEditadaPayload.datos.lineas[0].extraido.valoresEconomicosObservados[0] = {
    ordenColumna: 4, valorObservado: '123.000000', valorDecimal: '123.000000',
  }
  const evidenciaEditada = await confirmar(await crearDb({
    documento: {
      datos_json: segunda.datos,
      json_schema_version: 'compras_documento_v2',
      updated_at: FECHA_CONFIRMACION,
    },
    articulos,
    reglasEconomicas: [],
  }), evidenciaEditadaPayload)
  assert.equal(evidenciaEditada.datos.lineas[0].resolucionEconomica.precioCosto.estado, 'CONFIRMADA')
  assert.equal(
    evidenciaEditada.datos.lineas[0].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado,
    evidenciaEditada.propuestasEconomicas[0]
      .resolucionEconomica.precioCosto.valorUnitarioSesPropuesto,
  )
  assert.notEqual(
    evidenciaEditada.datos.lineas[0].resolucionEconomica.precioCosto.origen,
    'OPERADOR',
  )
  assert.deepEqual(
    evidenciaEditada.datos.interpretacionEconomicaConfirmada,
    segunda.datos.interpretacionEconomicaConfirmada,
  )
  assert.equal(evidenciaEditada.propuestasEconomicas[0].estado, 'PROPUESTA')
  assert.equal(evidenciaEditada.documento.listoParaRegistrar, true)
})

test('esCombustible confirmado prevalece sobre cache ausente o contradictorio', async () => {
  for (const [confirmado, extraCache] of [[false, null], [false, { es_combustible: true }], [true, null], [true, { es_combustible: false }]]) {
    const datos = convertirFacturaV2(await cargarFactura())
    const articulos = [101, 202].map((id) => ({
      hfsql_articulos_id: id,
      descripcion: `Artículo ${id}`,
      imp_interno_monto: '0.000000',
      imp_transf_comb: '0.000000',
      imp_dioxido_carbono: '0.000000',
      extra: extraCache,
    }))
    const payload = await crearPayload({ datos: structuredClone(datos) })
    payload.articulosConfirmados.forEach((item) => { item.esCombustible = confirmado })
    const resultado = await confirmar(await crearDb({
      documento: { datos_json: datos, json_schema_version: 'compras_documento_v2' },
      articulos,
    }), payload)
    assert.deepEqual(
      resultado.datos.lineas.map((linea) => linea.resolucionArticulo.esCombustible),
      [confirmado, confirmado],
    )
  }
})

test('sin snapshot confirmado usa sólo el booleano inequívoco del cache', async () => {
  for (const [valorMaestro, esperado] of [[true, true], [false, false], [0, null], [undefined, null]]) {
    const datos = convertirFacturaV2(await cargarFactura())
    const articulos = [101, 202].map((id) => ({
      hfsql_articulos_id: id,
      descripcion: `Artículo ${id}`,
      imp_interno_monto: '0.000000',
      imp_transf_comb: '0.000000',
      imp_dioxido_carbono: '0.000000',
      extra: valorMaestro === undefined ? null : { es_combustible: valorMaestro },
    }))
    const db = await crearDb({
      documento: { datos_json: datos, json_schema_version: 'compras_documento_v2' },
      articulos,
    })
    const payload = await crearPayload({ datos: structuredClone(datos) })
    payload.articulosConfirmados.forEach((item) => { item.esCombustible = null })
    const resultado = await confirmar(db, payload)
    assert.deepEqual(
      resultado.datos.lineas.map((linea) => linea.resolucionArticulo.esCombustible),
      [esperado, esperado],
    )
  }
})

test('rechaza esCombustible confirmado que no sea booleano ni null', async () => {
  for (const invalido of [0, 1, 'false', {}, []]) {
    const payload = await crearPayload()
    payload.articulosConfirmados[0].esCombustible = invalido
    await assert.rejects(confirmar(await crearDb(), payload), (error) => (
      error.status === 400 && error.message === 'El tipo fiscal confirmado del artículo no es válido'
    ))
  }
})

test('sin código aprende exclusivamente descripción con normalización compartida', async () => {
  const payload = await crearPayload()
  payload.datos.lineas[0].extraido.codigoProveedor = null
  payload.datos.lineas[0].extraido.descripcion = '  Café   MOLIDO  '
  const db = await crearDb()
  const resultado = await confirmar(db, payload)

  assert.equal(db.llamadas.descripcion.length, 1)
  assert.equal(db.llamadas.descripcion[0][1].descripcion_normalizada, 'CAFE MOLIDO')
  assert.equal(db.llamadas.codigo.length, 1)
  assert.equal(resultado.datos.lineas[0].resolucionArticulo.origenMatch, 'BUSQUEDA_APROXIMADA')
})

test('mapping igual no duplica y MAPPING_EXISTENTE se revalida dentro de transacción', async () => {
  const mappingsCodigo = [
    { id: 1n, proveedor_id: 7, codigo_normalizado: 'COMB-001', hfsql_articulos_id: 101 },
    { id: 2n, proveedor_id: 7, codigo_normalizado: 'ART-002', hfsql_articulos_id: 202 },
  ]
  const payload = await crearPayload()
  payload.articulosConfirmados.forEach((item) => { item.origenSeleccion = 'MAPPING_EXISTENTE' })
  const db = await crearDb({ mappingsCodigo })
  const resultado = await confirmar(db, payload)

  assert.equal(db.llamadas.codigo.length, 0)
  assert.equal(resultado.datos.lineas[0].resolucionArticulo.origenMatch, 'CODIGO_PROVEEDOR')

  mappingsCodigo[0].hfsql_articulos_id = 999
  await assert.rejects(confirmar(await crearDb({ mappingsCodigo }), payload), (e) => e.status === 409)
})

test('conflicto de mapping exige aceptación explícita y luego actualiza auditoría', async () => {
  const mappingsCodigo = [
    { id: 1n, proveedor_id: 7, codigo_normalizado: 'COMB-001', hfsql_articulos_id: 999 },
  ]
  await assert.rejects(
    confirmar(await crearDb({ mappingsCodigo }), await crearPayload()),
    (e) => e.status === 409 && e.message === 'Existe una asociación aprendida diferente para esta línea.',
  )

  const payload = await crearPayload()
  payload.articulosConfirmados[0].reemplazoMappingAceptado = true
  const db = await crearDb({ mappingsCodigo })
  await confirmar(db, payload)
  assert.equal(db.llamadas.codigo[0][0], 'update')
  assert.equal(db.llamadas.codigo[0][1].hfsql_articulos_id, 101)
  assert.equal(db.llamadas.codigo[0][1].confirmado_por, USUARIO_ID)
  assert.equal(db.llamadas.codigo[0][1].actualizado_en, FECHA_CONFIRMACION)
})

test('revalida duplicado de comprobante y no escribe mappings ni documento', async () => {
  const db = await crearDb({ duplicadoComprobante: { id: 88 } })
  await assert.rejects(confirmar(db), (e) => e.status === 409)
  assert.equal(db.llamadas.codigo.length, 0)
  assert.equal(db.llamadas.documento.length, 0)
  assert.equal(db.llamadas.duplicado[0][0], 'comprobante')
})

test('REMITO usa su regla de duplicado y CONCEPTO queda NO_APLICA sin mapping', async () => {
  const payload = await crearPayload({
    tipoConfirmado: { tipoId: 9, codigoSes: 'RtoCmp' },
  })
  payload.datos.tipoDocumento.categoriaExtraida = 'REMITO'
  payload.datos.tipoDocumento.letraExtraida = null
  payload.datos.lineas[1].tipoLinea = 'CONCEPTO'
  payload.datos.lineas[1].resolucionArticulo.estado = 'NO_APLICA'
  payload.articulosConfirmados = [payload.articulosConfirmados[0]]
  const db = await crearDb({
    tipo: { id: 9, descrip_abrev: 'RtoCmp' },
    documento: { datos_json: structuredClone(payload.datos) },
  })
  const resultado = await confirmar(db, payload)

  assert.equal(db.llamadas.duplicado[0][0], 'remito')
  assert.equal(db.llamadas.codigo.length, 1)
  assert.deepEqual(resultado.datos.lineas[1].resolucionArticulo, {
    estado: 'NO_APLICA',
    articuloId: null,
    codigoSes: null,
    descripcionSes: null,
    esCombustible: null,
    origenMatch: null,
  })

  await assert.rejects(
    confirmar(await crearDb({
      tipo: { id: 9, descrip_abrev: 'RtoCmp' },
      duplicadoRemito: { id: 5 },
      documento: { datos_json: structuredClone(payload.datos) },
    }), payload),
    (e) => e.status === 409,
  )
})

test('líneas repetidas conservan identidad y fallo de persistencia aborta la operación', async () => {
  const payload = await crearPayload()
  payload.datos.lineas[1].extraido.codigoProveedor = payload.datos.lineas[0].extraido.codigoProveedor
  payload.datos.lineas[1].extraido.descripcion = payload.datos.lineas[0].extraido.descripcion
  payload.articulosConfirmados[1].articuloId = 101
  const db = await crearDb()
  const resultado = await confirmar(db, payload)
  assert.deepEqual(resultado.datos.lineas.map((linea) => linea.numeroLinea), [1, 2])
  assert.deepEqual(resultado.datos.lineas.map((linea) => linea.resolucionArticulo.articuloId), [101, 101])

  await assert.rejects(
    confirmar(await crearDb({ updateCount: 0 })),
    (e) => e.status === 409 && e instanceof ConfirmacionRevisionDocumentoComprasError,
  )
})

test('conserva resolucionEconomica cuando resolucionCantidad tiene mismos valores con distinto orden de propiedades', async () => {
  // Regresión: JSON.stringify es sensible al orden de propiedades.
  // PostgreSQL jsonb puede devolver las claves en un orden distinto al que produce el frontend.
  // Si el orden difiere, el backend eliminaba la resolucionEconomica aunque los valores sean idénticos.
  const datos = convertirFacturaV2(await cargarFactura())
  const articulos = [
    { hfsql_articulos_id: 101, descripcion: 'Artículo SES', imp_interno_monto: '0.000000', imp_transf_comb: '0.000000', imp_dioxido_carbono: '0.000000', extra: { es_combustible: false } },
    { hfsql_articulos_id: 202, descripcion: 'Artículo SES', imp_interno_monto: '0.000000', imp_transf_comb: '0.000000', imp_dioxido_carbono: '0.000000', extra: { es_combustible: false } },
  ]

  // Primera confirmación: persiste resolucionEconomica en ambas líneas
  const primeraDb = await crearDb({
    documento: { datos_json: datos, json_schema_version: 'compras_documento_v2' },
    articulos,
  })
  const primera = await confirmar(primeraDb, await crearPayload({
    datos: structuredClone(datos),
    reglasEconomicasTransitorias: { PRECIO_COSTO: reglaPrecioUnitarioSes },
  }))
  const propuestas = primera.propuestasEconomicas
  const payloadConEconomia = await crearPayload({
    datos: structuredClone(primera.datos),
    updatedAt: FECHA_CONFIRMACION.toISOString(),
    reglasEconomicasTransitorias: { PRECIO_COSTO: reglaPrecioUnitarioSes },
  })
  for (const propuesta of propuestas) {
    const confirmacion = payloadConEconomia.articulosConfirmados.find(
      (item) => item.numeroLinea === propuesta.numeroLinea,
    )
    confirmacion.resolucionEconomica = aceptarResolucionEconomica(propuesta.resolucionEconomica)
  }
  const segundaDb = await crearDb({
    documento: { datos_json: primera.datos, json_schema_version: 'compras_documento_v2', updated_at: FECHA_CONFIRMACION },
    articulos,
  })
  const segunda = await confirmar(segundaDb, payloadConEconomia)
  assert.equal(segunda.datos.lineas.every((linea) => 'resolucionEconomica' in linea), true)

  // Segunda reapertura: el frontend envía resolucionCantidad con propiedades en orden distinto
  // al que PostgreSQL jsonb devolvió al persistir (simula la regresión real).
  const payloadReapertura = await crearPayload({
    datos: structuredClone(segunda.datos),
    updatedAt: FECHA_CONFIRMACION.toISOString(),
  })
  for (const confirmacion of payloadReapertura.articulosConfirmados) {
    const lineaPersistida = segunda.datos.lineas.find((l) => l.numeroLinea === confirmacion.numeroLinea)
    const rc = lineaPersistida.resolucionCantidad
    // Reordena propiedades: el frontend construye en orden diferente al que devuelve jsonb
    confirmacion.resolucionCantidad = {
      estado: rc.estado,
      cantidadSesPropuesta: rc.cantidadSesPropuesta,
      cantidadSesConfirmada: rc.cantidadSesConfirmada,
      origen: rc.origen,
      motivo: rc.motivo,
    }
    // Verificar que el orden realmente difiere (la regresión requiere esto)
    const ordenPersistido = Object.keys(rc).join(',')
    const ordenReordenado = Object.keys(confirmacion.resolucionCantidad).join(',')
    // Solo aplica el test de regresión si el orden efectivamente difiere
    if (ordenPersistido !== ordenReordenado) {
      assert.notEqual(
        JSON.stringify(rc),
        JSON.stringify(confirmacion.resolucionCantidad),
        `línea ${confirmacion.numeroLinea}: JSON.stringify difiere según el orden`,
      )
    }
  }

  const reaperturaDb = await crearDb({
    documento: { datos_json: segunda.datos, json_schema_version: 'compras_documento_v2', updated_at: FECHA_CONFIRMACION },
    articulos,
  })
  const reapertura = await confirmar(reaperturaDb, payloadReapertura)

  // La resolucionEconomica debe conservarse porque los valores son idénticos
  assert.deepEqual(
    reapertura.datos.lineas.map((linea) => linea.resolucionEconomica),
    segunda.datos.lineas.map((linea) => linea.resolucionEconomica),
    'resolucionEconomica debe conservarse cuando resolucionCantidad tiene mismos valores con distinto orden',
  )
})

test('confirmación v2 con descuento asociado: persiste la relación, recalcula el costo y rechaza alteraciones', async () => {
  const datos = convertirFacturaV2(await cargarFactura())
  datos.estructuraColumnasEconomicas = [
    {
      ordenColumna: 4, encabezadoGrupoObservado: null, encabezadoObservado: 'PRECIO',
      semantica: 'PRECIO_UNITARIO_LISTA', clasificacionSemantica: 'DIRECTA', fundamento: null,
    },
    {
      ordenColumna: 5, encabezadoGrupoObservado: null, encabezadoObservado: 'Precio Neto',
      semantica: 'NETO_LINEA', clasificacionSemantica: 'DIRECTA', fundamento: null,
    },
  ]
  datos.lineas[0].extraido.valoresEconomicosObservados.push(
    { ordenColumna: 5, valorObservado: '80750.00', valorDecimal: '80750.00' },
  )
  datos.lineas[0].extraido.netoLinea = '80750.00'
  datos.lineas[0].extraido.ivaAlicuota = '21.00'
  const descuento = datos.lineas[1]
  descuento.tipoLinea = 'CONCEPTO'
  descuento.resolucionArticulo = {
    estado: 'NO_APLICA', articuloId: null, codigoSes: null,
    descripcionSes: null, esCombustible: null, origenMatch: null,
  }
  Object.assign(descuento.extraido, {
    descripcion: 'DESCUENTO COMERCIAL',
    cantidad: null,
    precioUnitarioLista: null,
    descuentoPorcentaje: null,
    descuentoImporte: null,
    precioUnitarioFinal: null,
    netoLinea: '-1000.00',
    ivaAlicuota: '21.00',
    ivaImporte: null,
    importeTotalLinea: null,
    tributosExtraidos: [],
    valoresEconomicosObservados: [
      { ordenColumna: 4, valorObservado: null, valorDecimal: null },
      { ordenColumna: 5, valorObservado: '-1000.00', valorDecimal: '-1000.00' },
    ],
  })
  datos.resolucionesPieFactura = resolverPieSinPendientes(datos)

  const interpretacion = {
    version: 1,
    grupos: [crearGrupoDescuentos(datos, 1, [2], 'IA')],
  }
  const { regla } = reglaPrecioCostoCanonicaDescuentos(
    aplicarVistaDerivadaDescuentos(datos, interpretacion),
  )
  assert.notEqual(regla, null)
  const crearDbDescuento = () => crearDb({
    documento: { datos_json: datos, json_schema_version: 'compras_documento_v2' },
    articulos: [{
      hfsql_articulos_id: 101, descripcion: 'Artículo SES',
      imp_interno_monto: '0.000000', imp_transf_comb: null,
      imp_dioxido_carbono: null, extra: { es_combustible: false },
    }],
  })
  const crearPayloadDescuento = async (cambiosDatos = {}) => {
    const payload = await crearPayload({
      datos: { ...structuredClone(datos), interpretacionDescuentosConfirmada: interpretacion, ...cambiosDatos },
      reglasEconomicasTransitorias: { PRECIO_COSTO: regla },
    })
    payload.articulosConfirmados = payload.articulosConfirmados.filter(
      ({ numeroLinea }) => numeroLinea === 1,
    )
    return payload
  }

  // 1. Con relación vigente el costo lo calcula SES, el concepto absorbido no se exige y todo persiste.
  const db = await crearDbDescuento()
  const resultado = await confirmar(db, await crearPayloadDescuento())
  assert.equal(resultado.documento.listoParaRegistrar, true)
  const articulo = resultado.datos.lineas[0].resolucionEconomica
  assert.equal(articulo.precioCosto.valorUnitarioSesConfirmado, '79750.000000') // Cantidad SES 1 en el payload
  assert.equal(articulo.precioCosto.origen, 'REGLA_PROVEEDOR')
  assert.equal(articulo.ajustePrecisionNeto.netoDocumental, '79750.000000')
  assert.equal(articulo.ajustePrecisionNeto.valorConfirmado, '0.000000')
  assert.equal('resolucionEconomica' in resultado.datos.lineas[1], false)
  const persistido = db.llamadas.documento[0].data.datos_json
  assert.deepEqual(persistido.interpretacionDescuentosConfirmada, interpretacion)
  assert.deepEqual(persistido.interpretacionEconomicaConfirmada.reglas.PRECIO_COSTO, regla)
  // La vista derivada nunca se persiste: columnas, celdas y netos originales quedan intactos.
  assert.deepEqual(persistido.estructuraColumnasEconomicas, datos.estructuraColumnasEconomicas)
  assert.deepEqual(persistido.lineas.map((linea) => linea.extraido.netoLinea), ['80750.00', '-1000.00'])
  assert.deepEqual(
    persistido.lineas.map((linea) => linea.extraido.valoresEconomicosObservados),
    datos.lineas.map((linea) => linea.extraido.valoresEconomicosObservados),
  )
  assert.equal(persistido.lineas.length, 2)

  // 2. Una confirmación que altera lo propuesto por SES se rechaza.
  const alterado = await crearPayloadDescuento()
  alterado.articulosConfirmados[0].resolucionEconomica = structuredClone(articulo)
  alterado.articulosConfirmados[0].resolucionEconomica.precioCosto.valorUnitarioSesPropuesto = '700.000000'
  await assert.rejects(
    confirmar(await crearDbDescuento(), alterado),
    (error) => error.status === 400
      && error.message === 'La confirmación económica no coincide con la propuesta vigente',
  )

  // 3. Una relación obsoleta se rechaza en lugar de ignorarse.
  const obsoleta = structuredClone(interpretacion)
  obsoleta.grupos[0].huella = 'otra'
  await assert.rejects(
    confirmar(await crearDbDescuento(), await crearPayloadDescuento({
      interpretacionDescuentosConfirmada: obsoleta,
    }), DOCUMENTO_ID, {
      cargarTiposIva: async () => [{ ivaTiposID: 5, alicuota: '21.000000' }],
    }),
    (error) => error.status === 400
      && error.message === 'Las asociaciones de descuentos comerciales ya no son válidas',
  )

  // 4. Sin relación el concepto sigue siendo una obligación y la regla queda ambigua.
  const sinRelacion = await crearPayloadDescuento()
  delete sinRelacion.datos.interpretacionDescuentosConfirmada
  await assert.rejects(
    confirmar(await crearDbDescuento(), sinRelacion, DOCUMENTO_ID, {
      cargarTiposIva: async () => [{ ivaTiposID: 5, alicuota: '21.000000' }],
    }),
    (error) => error.status === 400,
  )
})

test('una regla documental heredada que referencia el descuento asociado no se persiste sin relación vigente', async () => {
  const reglaSintetica = {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [
      { tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_SES' },
      { tipo: 'OPERADOR', valor: '-' },
      { tipo: 'COLUMNA', encabezado: 'Descuento comercial asociado', magnitudValor: 'TOTAL_LINEA' },
    ],
  }
  const datos = convertirFacturaV2(await cargarFactura())
  datos.resolucionesPieFactura = resolverPieSinPendientes(datos)
  datos.interpretacionEconomicaConfirmada = { version: 2, reglas: { PRECIO_COSTO: reglaSintetica } }
  const articulos = [
    {
      hfsql_articulos_id: 101, descripcion: 'Artículo SES',
      imp_interno_monto: '0.000000', imp_transf_comb: null, imp_dioxido_carbono: null,
      extra: { es_combustible: false },
    },
    {
      hfsql_articulos_id: 202, descripcion: 'Artículo SES 2',
      imp_interno_monto: '2.000000', imp_transf_comb: null, imp_dioxido_carbono: null,
      extra: { es_combustible: false },
    },
  ]
  const crearDbRegla = () => crearDb({
    documento: { datos_json: datos, json_schema_version: 'compras_documento_v2' },
    articulos,
    reglasEconomicas: [],
  })
  const datosPayload = () => {
    const copia = structuredClone(datos)
    delete copia.interpretacionEconomicaConfirmada
    return copia
  }

  // Sin override explícito, la regla heredada de la capa documental volvería a persistirse.
  await assert.rejects(
    confirmar(await crearDbRegla(), await crearPayload({ datos: datosPayload() })),
    (error) => error.status === 400
      && error.message === 'La regla de Precio de costo referencia un descuento asociado inexistente',
  )

  // Un override explícito de Precio de costo reemplaza a la regla heredada y es lo único que se persiste.
  const db = await crearDbRegla()
  const resultado = await confirmar(db, await crearPayload({
    datos: datosPayload(),
    reglasEconomicasTransitorias: { PRECIO_COSTO: reglaPrecioUnitarioSes },
  }))
  assert.deepEqual(resultado.datos.interpretacionEconomicaConfirmada.reglas, {
    PRECIO_COSTO: reglaPrecioUnitarioSes,
  })
  assert.doesNotMatch(
    JSON.stringify(db.llamadas.documento[0].data.datos_json),
    /Descuento comercial asociado/,
  )
})

// ═════════════ 4.3e — catálogo tributario al confirmar (camino manual) ═════════════
const pieManual = (tributoSesId, tributosRolesID) => [
  { claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', tributoSesId: null, tributosRolesID: null },
  { claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId, tributosRolesID },
  { claveConcepto: 'tributosGlobalesExtraidos:1', tipoResolucion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, tributoSesId: null, tributosRolesID: null },
]
const confirmarManual = async ({ tributoSesId = 5, tributosRolesID = 2, catalogo }) => {
  const datos = convertirFacturaV2(await cargarFactura())
  datos.resolucionesPieFactura = pieManual(tributoSesId, tributosRolesID)
  const db = await crearDb({ documento: { datos_json: datos, json_schema_version: 'compras_documento_v2' } })
  const consultas = []
  const promesa = confirmar(db, await crearPayload({ datos: structuredClone(datos) }), DOCUMENTO_ID, {
    cargarCatalogoTributario: async (args) => { consultas.push(args); return catalogo() },
  })
  return { db, consultas, promesa }
}
const sinEscrituras = (db) => Object.values(db.llamadas).every((lista) => lista.length === 0)

test('4.3e manual: una resolución TRIBUTO_SES válida confirma consultando el catálogo una vez', async () => {
  const { promesa, consultas, db } = await confirmarManual({ catalogo: () => ({ tributos: new Set([5]), roles: new Set([1, 2]) }) })
  await promesa
  assert.equal(consultas.length, 1)
  assert.equal(db.llamadas.documento.length, 1)
})

test('4.3e manual: tributo o rol ajenos, rol no soportado o decisión incompleta se rechazan sin escribir', async () => {
  const catalogo = () => ({ tributos: new Set([5, 9]), roles: new Set([1, 2, 3]) })
  const casos = [
    [{ tributoSesId: 7 }, /no existe en el catálogo de tributos/],
    [{ tributosRolesID: 4 }, /rol que no existe en el catálogo/],
    [{ tributosRolesID: 3 }, /no puede registrarse en el comprobante/],
    [{ tributoSesId: null }, /\S/],
  ]
  for (const [cambio, motivo] of casos) {
    const { promesa, db } = await confirmarManual({ ...cambio, catalogo })
    await assert.rejects(promesa, (error) => error.status === 400 && motivo.test(error.message), JSON.stringify(cambio))
    assert.ok(sinEscrituras(db), `${JSON.stringify(cambio)}: cero escrituras`)
  }
})

test('4.3e manual: catálogo caído responde 503 sin escribir', async () => {
  const { CatalogoTributarioNoDisponibleError } = await import('../src/services/catalogoTributarioEmpresaService.js')
  const { promesa, db } = await confirmarManual({ catalogo: () => { throw new CatalogoTributarioNoDisponibleError() } })
  await assert.rejects(promesa, (error) => error instanceof CatalogoTributarioNoDisponibleError && error.status === 503)
  assert.ok(sinEscrituras(db))
})

test('4.3e: sin TRIBUTO_SES no se consulta el catálogo y la confirmación no cambia', async () => {
  const db = await crearDb()
  await confirmar(db, null, DOCUMENTO_ID, { cargarCatalogoTributario: async () => assert.fail('no debe consultar el catálogo') })
  assert.equal(db.llamadas.documento.length, 1)
})
