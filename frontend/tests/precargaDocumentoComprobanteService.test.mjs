import assert from 'node:assert/strict'
import test from 'node:test'

import { AdaptadorDocumentoComprobanteError } from '../src/services/adaptadorDocumentoComprobante.js'
import {
  obtenerTiposIva,
  PrecargaDocumentoComprobanteError,
  prepararPrecargaDocumentoComprobante,
} from '../src/services/precargaDocumentoComprobanteService.js'

const tipo = { id: 10, descripcion: 'Factura Compra A', descrip_abrev: 'FacCmp_A' }
const iva = { ivaTiposID: 5, alicuota: 21, descripcion: 'IVA 21%' }
const proveedor = { id: 20, razon_social: 'Proveedor SES', cuit: '30700834979' }
const ficha = (id) => ({
  articulos_id: id,
  descripcion: `Artículo SES ${id}`,
  cod_barras: `779${id}`,
  cod_proveedor: `P-${id}`,
  cod_ses: String(id),
  pack_cantidad: 6,
  pack_compra: 24,
  precio_costo: 700 + id,
  IvaTiposID: 5,
  alicuota_iva: 21,
  es_combustible: true,
  imp_transf_comb: 0,
  imp_dioxido_carbono: 0,
  imp_interno_monto: 0,
})
const tributo = (codigoObservado, importe) => ({
  codigoObservado, descripcionObservada: null,
  baseImponible: null, alicuota: null, importe: String(importe),
})
const extraido = (overrides = {}) => ({
  codigoProveedor: null, descripcion: 'Línea documental', unidad: 'L',
  cantidad: '10', precioUnitarioLista: '100', descuentoPorcentaje: null,
  descuentoImporte: null, precioUnitarioFinal: '100', netoLinea: '1000',
  ivaAlicuota: '21', ivaImporte: '210', tributosExtraidos: [], ...overrides,
})
const articulo = (numeroLinea, articuloId, overrides = {}) => ({
  numeroLinea, tipoLinea: 'ARTICULO', extraido: extraido(overrides),
  resolucionCantidad: {
    estado: 'CONFIRMADA', cantidadSesPropuesta: null,
    cantidadSesConfirmada: `${(overrides.cantidad ?? '10').split('.')[0]}.${((overrides.cantidad ?? '10').split('.')[1] ?? '').padEnd(6, '0')}`,
    origen: 'OPERADOR', motivo: null,
  },
  resolucionArticulo: {
    estado: 'RESUELTO', articuloId, codigoSes: String(articuloId),
    descripcionSes: `Artículo ${articuloId}`, esCombustible: null,
    origenMatch: 'SELECCION_OPERADOR',
  },
})
const concepto = (numeroLinea) => ({
  numeroLinea, tipoLinea: 'CONCEPTO',
  extraido: extraido({ descripcion: 'Flete Zona 5', unidad: null, cantidad: '1', precioUnitarioFinal: '5000' }),
  resolucionArticulo: {
    estado: 'NO_APLICA', articuloId: null, codigoSes: null,
    descripcionSes: null, esCombustible: null, origenMatch: null,
  },
})
const datos = (lineas = [articulo(1, 6)]) => ({
  schemaVersion: 'compras_documento_v1',
  tipoDocumento: {
    categoriaExtraida: 'FACTURA', letraExtraida: 'A',
    codigoSesResuelto: 'FacCmp_A', estadoResolucion: 'RESUELTO',
  },
  proveedorExtraido: { cuit: '30700834979', razonSocial: 'Texto OCR' },
  proveedorResuelto: { estado: 'RESUELTO', proveedorId: 20 },
  encabezado: {
    fechaEmision: '2026-08-20', fechaVencimiento: '2026-09-20', puntoVenta: 1111,
    numero: 197635, periodoFiscal: '08/2026', motivo: null, moneda: 'ARS',
  },
  lineas,
  ivaExtraido: [], tributosGlobalesExtraidos: [],
  totalesExtraidos: {
    netoGravado: '1000', netoNoGravado: null, exento: null, iva: '210',
    tributosTotalesExtraidos: [], total: '1210',
  },
  advertencias: [],
})

const respuestaJson = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
})

const conFetch = async (fetchImpl, prueba) => {
  const anterior = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    await prueba()
  } finally {
    globalThis.fetch = anterior
  }
}

test('la carga reutilizable de IVA entrega siempre el array data del contrato Node', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3000/api/iva-tipos')
    assert.equal(options.credentials, 'include')
    return respuestaJson({ ok: true, data: [iva] })
  }, async () => {
    assert.deepEqual(await obtenerTiposIva(), [iva])
  })
})

test('la carga reutilizable de IVA rechaza data con shape objeto', async () => {
  await conFetch(async () => respuestaJson({ ok: true, data: { ivaTiposID: 5 } }), async () => {
    await assert.rejects(obtenerTiposIva(), /No se pudo cargar el catálogo de IVA/)
  })
})

const crearDependencias = ({ revisionDatos = datos(), fallos = {}, llamadas = null } = {}) => {
  const registro = llamadas ?? {
    revision: [], tipos: 0, iva: 0, tributos: 0, roles: 0,
    proveedores: [], articulos: [], escrituras: [],
  }
  let uid = 0
  return {
    registro,
    dependencias: {
      cargarRevision: async (id) => {
        registro.revision.push(id)
        if (fallos.revision) throw fallos.revision
        return { documento: { id, estado: 'PENDIENTE' }, datos: revisionDatos, sugerencias: {} }
      },
      cargarTiposComprobante: async () => {
        registro.tipos += 1
        if (fallos.tipos) throw fallos.tipos
        return [tipo]
      },
      cargarTiposIva: async () => {
        registro.iva += 1
        if (fallos.iva) throw fallos.iva
        return [iva]
      },
      cargarTributos: async () => {
        registro.tributos += 1
        if (fallos.tributos) throw fallos.tributos
        return [{
          tributosSubTablaID: 5, tributosTablaID: 2, tributoNombre: 'IIBB',
          tributoNombreAbrev: 'IIBB', tributoAfipId: 2,
          tributoTablaDescripcion: 'Impuestos Provinciales',
        }]
      },
      cargarTributosRoles: async () => {
        registro.roles += 1
        if (fallos.roles) throw fallos.roles
        return [{ tributosRolesID: 2, nombre: 'Percepcion' }]
      },
      cargarProveedorPorId: async (id) => {
        registro.proveedores.push(id)
        if (fallos.proveedor) throw fallos.proveedor
        return proveedor
      },
      cargarArticuloPorId: async (identidad) => {
        registro.articulos.push(identidad)
        if (fallos.articulo) throw fallos.articulo
        return ficha(identidad.articuloId)
      },
      generarUid: () => `uid-${++uid}`,
      obtenerAhora: () => new Date(2026, 7, 25),
    },
  }
}

test('rechaza documentoId inválido sin ejecutar lecturas', async () => {
  const { dependencias, registro } = crearDependencias()
  await assert.rejects(
    prepararPrecargaDocumentoComprobante('', dependencias),
    (e) => e instanceof PrecargaDocumentoComprobanteError && e.codigo === 'DOCUMENTO_ID_INVALIDO',
  )
  assert.deepEqual(registro.revision, [])
})

test('documento no resuelto falla antes de cargar catálogos o fichas', async () => {
  const revisionDatos = datos()
  revisionDatos.tipoDocumento.estadoResolucion = 'PENDIENTE'
  const { dependencias, registro } = crearDependencias({ revisionDatos })
  await assert.rejects(
    prepararPrecargaDocumentoComprobante('doc-1', dependencias),
    (e) => e instanceof AdaptadorDocumentoComprobanteError && e.codigo === 'DOCUMENTO_NO_RESUELTO',
  )
  assert.equal(registro.tipos, 0)
  assert.equal(registro.iva, 0)
  assert.deepEqual(registro.proveedores, [])
})

test('orquesta Trafigura sintética mediante lecturas únicas y devuelve DTO directo', async () => {
  const revisionDatos = datos([
    articulo(1, 6, { cantidad: '100', precioUnitarioFinal: '900', tributosExtraidos: [tributo('ITC', 1200), tributo('IDC', 300)] }),
    articulo(2, 3, { cantidad: '50', precioUnitarioFinal: '850', tributosExtraidos: [tributo('ICL', 500), tributo('IDC', 100)] }),
    articulo(3, 1, { cantidad: '25', precioUnitarioFinal: '800', tributosExtraidos: [tributo('ITC', 200), tributo('IDC', 50)] }),
    concepto(4),
  ])
  revisionDatos.totalesExtraidos.total = '190575'
  const { dependencias, registro } = crearDependencias({ revisionDatos })
  const resultado = await prepararPrecargaDocumentoComprobante('doc-trafigura', dependencias)

  assert.deepEqual(registro.revision, ['doc-trafigura'])
  assert.equal(registro.tipos, 1)
  assert.equal(registro.iva, 1)
  assert.deepEqual(registro.proveedores, [20])
  assert.deepEqual(registro.articulos.map((x) => x.articuloId).sort((a, b) => a - b), [1, 3, 6])
  assert.equal(resultado.documentoId, 'doc-trafigura')
  assert.equal(resultado.formulario.items.length, 4)
  assert.deepEqual(resultado.formulario.items.map((x) => x.hfsql_articulos_id), [6, 3, 1, -99])
  assert.equal(resultado.formulario.items[0].pack_cantidad, 6)
  assert.equal(resultado.formulario.items[0].pack_compra, 24)
  assert.equal(resultado.formulario.totalManual, 190575)
  assert.equal(resultado.formulario.actualizarStock, false)
  assert.equal(resultado.formulario.sucursalId, '')
  assert.equal(resultado.formulario.depositoId, '')
  assert.deepEqual(resultado.formulario.items.map((x) => x.actualizar_costo), [true, true, true, false])
})

test('preserva ajuste decimal exacto desde adaptador hasta datosIniciales', async () => {
  const revisionDatos = datos([articulo(1, 6, {
    cantidad: '28727',
    precioUnitarioFinal: '1283.095',
    netoLinea: '36859461.45',
  })])
  const { dependencias } = crearDependencias({ revisionDatos })
  const resultado = await prepararPrecargaDocumentoComprobante('doc-ajuste', dependencias)
  assert.equal(resultado.formulario.items[0].ajuste_precision_neto, '-8.615000')
  assert.equal(typeof resultado.formulario.items[0].ajuste_precision_neto, 'string')
})

test('preserva código documental y decisión durante toda la preparación async', async () => {
  const linea = articulo(1, 6, { codigoProveedor: '  Ab-001  ' })
  linea.actualizacionArticuloProveedor = { actualizarCodigoProveedor: true }
  const { dependencias } = crearDependencias({ revisionDatos: datos([linea]) })
  const resultado = await prepararPrecargaDocumentoComprobante('doc-codigo', dependencias)

  assert.equal(resultado.formulario.items[0].codigoProveedor, '  Ab-001  ')
  assert.equal(resultado.formulario.items[0].actualizarCodigoProveedor, true)
  assert.equal(resultado.formulario.items[0].cod_proveedor, 'P-6')
})

test('deduplica artículo repetido y conserva líneas, cantidades, precios y uid', async () => {
  const revisionDatos = datos([
    articulo(1, 6, { cantidad: '2', precioUnitarioFinal: '100' }),
    articulo(2, 6, { cantidad: '3', precioUnitarioFinal: '200' }),
    articulo(3, 6, { cantidad: '4', precioUnitarioFinal: '300' }),
  ])
  const { dependencias, registro } = crearDependencias({ revisionDatos })
  const resultado = await prepararPrecargaDocumentoComprobante('doc-repetido', dependencias)
  assert.equal(registro.articulos.length, 1)
  assert.equal(resultado.formulario.items.length, 3)
  assert.deepEqual(resultado.formulario.items.map((x) => x.cantidad), [2, 3, 4])
  assert.deepEqual(resultado.formulario.items.map((x) => x.precio_costo), [100, 200, 300])
  assert.equal(new Set(resultado.formulario.items.map((x) => x._uid)).size, 3)
})

for (const caso of [
  ['TIPO_NO_CARGABLE', 'tipos'],
  ['IVA_NO_CARGABLE', 'iva'],
  ['PROVEEDOR_NO_CARGABLE', 'proveedor'],
  ['ARTICULO_NO_CARGABLE', 'articulo'],
]) {
  test(`normaliza fallo read-only como ${caso[0]}`, async () => {
    const { dependencias } = crearDependencias({ fallos: { [caso[1]]: new Error('detalle técnico') } })
    await assert.rejects(
      prepararPrecargaDocumentoComprobante('doc-error', dependencias),
      (e) => e instanceof PrecargaDocumentoComprobanteError
        && e.codigo === caso[0]
        && !e.message.includes('detalle técnico'),
    )
  })
}

test('preserva errores y warnings del adaptador sin reinterpretarlos', async () => {
  const conWarning = datos()
  conWarning.encabezado.fechaEmision = null
  conWarning.encabezado.periodoFiscal = null
  const { dependencias } = crearDependencias({ revisionDatos: conWarning })
  const resultado = await prepararPrecargaDocumentoComprobante('doc-warning', dependencias)
  assert.ok(resultado.advertencias.some((w) => w.codigo === 'PERIODO_FISCAL_REQUIERE_OPERADOR'))

  const moneda = datos()
  moneda.encabezado.moneda = 'USD'
  const invalido = crearDependencias({ revisionDatos: moneda })
  await assert.rejects(
    prepararPrecargaDocumentoComprobante('doc-moneda', invalido.dependencias),
    (e) => e instanceof AdaptadorDocumentoComprobanteError && e.codigo === 'MONEDA_NO_SOPORTADA',
  )
})

test('usa ahora y generarUid inyectables sin mutar la revisión original', async () => {
  const deepFreeze = (valor) => {
    if (valor && typeof valor === 'object' && !Object.isFrozen(valor)) {
      Object.freeze(valor)
      Object.values(valor).forEach(deepFreeze)
    }
    return valor
  }
  const revisionDatos = deepFreeze(datos())
  const { dependencias } = crearDependencias({ revisionDatos })
  const resultado = await prepararPrecargaDocumentoComprobante('doc-frozen', dependencias)
  assert.equal(resultado.formulario.items[0]._uid, 'uid-1')
  assert.equal(resultado.formulario.periodoFiscal, '08/2026')
  assert.equal(revisionDatos.lineas[0].extraido.precioUnitarioFinal, '100')
})

test('sólo invoca cargadores read-only declarados', async () => {
  const llamadas = { revision: [], tipos: 0, iva: 0, proveedores: [], articulos: [], escrituras: [] }
  const { dependencias } = crearDependencias({ llamadas })
  await prepararPrecargaDocumentoComprobante('doc-read-only', dependencias)
  assert.deepEqual(llamadas.escrituras, [])
  assert.deepEqual(Object.keys(dependencias).sort(), [
    'cargarArticuloPorId', 'cargarProveedorPorId', 'cargarRevision',
    'cargarTiposComprobante', 'cargarTiposIva', 'cargarTributos', 'cargarTributosRoles',
    'generarUid', 'obtenerAhora',
  ])
})

test('OCR v2 carga el catálogo tributario empresarial antes de adaptar el pie', async () => {
  const revisionDatos = datos()
  revisionDatos.schemaVersion = 'compras_documento_v2'
  revisionDatos.estructuraColumnasEconomicas = []
  revisionDatos.lineas[0].resolucionArticulo.esCombustible = false
  revisionDatos.lineas[0].resolucionEconomica = {
    precioCosto: {
      estado: 'CONFIRMADA', valorUnitarioDocumental: '100.000000',
      valorUnitarioSesPropuesto: '100.000000', valorUnitarioSesConfirmado: '100.000000',
      origen: 'OPERADOR', motivo: null,
    },
    impInterno: {
      estado: 'CONFIRMADA', valorDocumental: null, magnitudDocumental: null,
      valorUnitarioSesPropuesto: '0.000000', valorUnitarioSesConfirmado: '0.000000',
      origen: 'MAESTRO_SES', motivo: null,
    },
    ajustePrecisionNeto: {
      estado: 'CONFIRMADA', netoDocumental: '1000.000000',
      valorPropuesto: '0.000000', valorConfirmado: '0.000000',
      origen: 'EVALUADOR', motivo: null,
    },
  }
  revisionDatos.resolucionesPieFactura = ['NETO_GRAVADO', 'IVA_TOTAL', 'TOTAL_COMPROBANTE']
    .map((conceptoEstructural) => ({
      claveConcepto: `ESTRUCTURAL:${conceptoEstructural}`,
      tipoResolucion: 'ESTRUCTURAL', conceptoEstructural, tributoSesId: null,
    }))
  const { dependencias, registro } = crearDependencias({ revisionDatos })
  const resultado = await prepararPrecargaDocumentoComprobante('doc-v2', dependencias)
  assert.equal(registro.tributos, 1)
  assert.equal(registro.roles, 1)
  assert.equal(resultado.metadataDocumental.schemaVersion, 'compras_documento_v2')
})
