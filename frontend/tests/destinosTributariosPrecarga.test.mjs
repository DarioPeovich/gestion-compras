import assert from 'node:assert/strict'
import test from 'node:test'

import { crearPrecargaComprobanteDesdeDocumento } from '../src/services/adaptadorDocumentoComprobante.js'

// 4.4-C — La precarga RESUELTO proyecta ICL, IDC e impuesto interno con la identidad local que la
// empresa configuró para cada destino (validada por el backend). Un ID local no significa un destino:
// dos empresas con IDs distintos producen la misma semántica y el mismo cálculo. Fixtures genéricos.

const configuracion = (icl, idc, impInterno) => ({
  ICL: icl == null ? { estado: 'NO_CONFIGURADO' } : { estado: 'CONFIGURADO', tributoSesId: icl, tributosRolesID: 1 },
  IDC: idc == null ? { estado: 'NO_CONFIGURADO' } : { estado: 'CONFIGURADO', tributoSesId: idc, tributosRolesID: 1 },
  IMP_INTERNO: impInterno == null ? { estado: 'NO_CONFIGURADO' } : { estado: 'CONFIGURADO', tributoSesId: impInterno, tributosRolesID: 1 },
})
const EMPRESA_A = { destinos: configuracion(8, 9, 4), icl: 8, idc: 9, percepcion: 5 }
const EMPRESA_B = { destinos: configuracion(108, 109, 104), icl: 108, idc: 109, percepcion: 105 }

const catalogo = (ids) => ids.map((id) => ({
  tributosSubTablaID: id, tributosTablaID: 1, tributoNombre: `Tributo ${id}`, tributoNombreAbrev: `T${id}`,
  tributoAfipId: 1, tributoTablaDescripcion: 'Tabla',
}))
const ROLES = [{ tributosRolesID: 1, nombre: 'Rol 1' }, { tributosRolesID: 2, nombre: 'Rol 2' }]
const ficha = {
  articulos_id: 501, descripcion: 'Artículo SES 501', cod_barras: '779501', cod_proveedor: 'P-501', cod_ses: '501',
  pack_cantidad: 1, pack_compra: 0, precio_costo: 90, IvaTiposID: 5, alicuota_iva: 21, es_combustible: true,
  imp_transf_comb: 0, imp_dioxido_carbono: 0, imp_interno_monto: 0,
}

// Documento V2 RESUELTO: una línea combustible con ICL e IDC confirmados por SES y un pie con dos
// tributos (los de las líneas) más una percepción, resueltos con los IDs locales de la empresa.
const documento = ({ icl, idc, percepcion }) => {
  const pie = [
    ['tributosGlobalesExtraidos:0', icl, 1, '42.50'],
    ['tributosGlobalesExtraidos:1', idc, 1, '7.50'],
    ['tributosGlobalesExtraidos:2', percepcion, 2, '30.00'],
  ]
  return {
    schemaVersion: 'compras_documento_v2',
    tipoDocumento: { categoriaExtraida: 'FACTURA', letraExtraida: 'A', codigoSesResuelto: 'FacCmp_A', estadoResolucion: 'RESUELTO' },
    proveedorExtraido: { cuit: '30700000001', razonSocial: 'Proveedor genérico' },
    proveedorResuelto: { estado: 'RESUELTO', proveedorId: 77 },
    encabezado: { fechaEmision: '2026-10-02', fechaVencimiento: '2026-10-02', puntoVenta: 1, numero: 10, periodoFiscal: '10/2026', motivo: null, moneda: 'ARS' },
    lineas: [{
      numeroLinea: 1,
      tipoLinea: 'ARTICULO',
      extraido: {
        codigoProveedor: null, descripcion: 'Descripción documental', unidad: 'L', cantidad: '10.000',
        precioUnitarioLista: null, descuentoPorcentaje: null, descuentoImporte: null,
        precioUnitarioFinal: '999.000000', netoLinea: '875.00', ivaAlicuota: '21.00', ivaImporte: '183.75', tributosExtraidos: [],
      },
      resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesPropuesta: '10.000000', cantidadSesConfirmada: '10.000000', origen: 'EVALUADOR', motivo: null },
      resolucionArticulo: { estado: 'RESUELTO', articuloId: 501, codigoSes: '501', descripcionSes: 'Resuelto 501', esCombustible: true, origenMatch: 'SELECCION_OPERADOR' },
      resolucionEconomica: {
        precioCosto: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: '87.500000' },
        icl: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: '4.250000' },
        idc: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: '0.750000' },
        ajustePrecisionNeto: { estado: 'CONFIRMADA', valorConfirmado: '0.000000' },
      },
      actualizacionArticuloProveedor: { actualizarCodigoProveedor: false },
    }],
    ivaExtraido: [{ alicuota: '21.00', baseImponible: '875.00', importe: '183.75' }],
    tributosGlobalesExtraidos: pie.map(([, , , importe], indice) => ({
      codigoObservado: `T${indice}`, descripcionObservada: null, baseImponible: null, alicuota: null, importe,
    })),
    totalesExtraidos: { netoGravado: '875.00', netoNoGravado: null, exento: null, iva: '183.75', tributosTotalesExtraidos: [], total: '1138.75' },
    estructuraColumnasEconomicas: [],
    advertencias: [],
    resultadoRevision: { version: 1, estado: 'RESUELTO', confirmadoPorOperador: true, motivosContingencia: [] },
    resolucionesPieFactura: [
      ...['NETO_GRAVADO', 'IVA_TOTAL', 'TOTAL_COMPROBANTE'].map((conceptoEstructural) => ({
        claveConcepto: `ESTRUCTURAL:${conceptoEstructural}`, tipoResolucion: 'ESTRUCTURAL', conceptoEstructural, tributoSesId: null, tributosRolesID: null,
      })),
      ...pie.map(([claveConcepto, tributoSesId, tributosRolesID]) => ({
        claveConcepto, tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId, tributosRolesID,
      })),
    ],
  }
}
const precargar = ({ datos, destinos, ids }) => crearPrecargaComprobanteDesdeDocumento({
  documento: { id: 'doc-generico', estado: 'PENDIENTE' },
  datos,
  tiposComprobante: [{ id: 10, descripcion: 'Factura Compra A', descrip_abrev: 'FacCmp_A' }],
  tiposIva: [{ ivaTiposID: 5, alicuota: 21, descripcion: 'IVA 21%' }],
  proveedor: { id: 77, razon_social: 'Proveedor SES', cuit: '30700000001' },
  articulosPorId: { 501: ficha },
  tributos: catalogo(ids),
  tributosRoles: ROLES,
  destinosTributarios: destinos,
  generarUid: (linea) => `uid-${linea.numeroLinea}`,
  ahora: new Date(2026, 9, 11),
})
const resumen = (precarga) => ({
  item: (({ precio_costo, cantidad, icl_unit, idc_unit }) => ({ precio_costo, cantidad, icl_unit, idc_unit }))(precarga.formulario.items[0]),
  pieOtros: precarga.formulario.pieOtros,
  pieFiscalOrigen: precarga.formulario.pieFiscalOrigen,
  adicionales: precarga.formulario.tributosAdicionales.map((t) => t.importe),
  total: precarga.formulario.totalManual,
})

test('Empresa A y Empresa B: misma semántica y mismo cálculo con IDs locales distintos', () => {
  const a = precargar({ datos: documento(EMPRESA_A), destinos: EMPRESA_A.destinos, ids: [4, 5, 8, 9] })
  const b = precargar({ datos: documento(EMPRESA_B), destinos: EMPRESA_B.destinos, ids: [104, 105, 108, 109] })
  assert.deepEqual(resumen(a), resumen(b))
  assert.deepEqual(resumen(a), {
    item: { precio_costo: 87.5, cantidad: 10, icl_unit: 4.25, idc_unit: 0.75 },
    pieOtros: { icl: 42.5, idc: 7.5, imp_interno: 0, iibb: 0, munic: 0 },
    pieFiscalOrigen: { iva: true, icl: true, idc: true, imp_interno: false },
    adicionales: ['30.00'],
    total: 1138.75,
  }, 'valor documental del pie por destino; ICL/IDC no se duplican como tributo adicional')
  assert.deepEqual(a.formulario.tributosAdicionales.map((t) => t.tributoSesId), [5], 'la percepción conserva su ID local')
  assert.deepEqual(b.formulario.tributosAdicionales.map((t) => t.tributoSesId), [105])
})

test('intercambio adverso: el ID 8 es otro tributo y el ICL es el 108; el 8 no se trata como ICL', () => {
  const datos = documento({ icl: 108, idc: 109, percepcion: 8 })
  const precarga = precargar({ datos, destinos: configuracion(108, 109, null), ids: [8, 108, 109] })
  assert.equal(precarga.formulario.pieOtros.icl, 42.5)
  assert.deepEqual(precarga.formulario.tributosAdicionales.map((t) => [t.tributoSesId, t.importe]), [[8, '30.00']],
    'el tributo 8 viaja como tributo propio, no como ICL')
})

test('la identidad del destino es la pareja tributo y rol configurada', () => {
  const datos = documento(EMPRESA_A)
  const destinos = { ...EMPRESA_A.destinos, ICL: { estado: 'CONFIGURADO', tributoSesId: 8, tributosRolesID: 2 } }
  const precarga = precargar({ datos, destinos, ids: [4, 5, 8, 9] })
  assert.equal(precarga.formulario.pieOtros.icl, 0, 'tributo 8 con rol 1 no es el ICL configurado como 8/2')
  assert.ok(precarga.formulario.tributosAdicionales.some((t) => t.tributoSesId === 8))
})

test('configuración faltante, inválida o no verificable para un destino no cero: error explícito, nunca un cero inventado', () => {
  for (const estado of [{ estado: 'NO_CONFIGURADO' }, { estado: 'INVALIDO' }, { estado: 'NO_VERIFICABLE' }]) {
    const destinos = { ...EMPRESA_A.destinos, IDC: estado }
    assert.throws(() => precargar({ datos: documento(EMPRESA_A), destinos, ids: [4, 5, 8, 9] }),
      (error) => error.codigo === 'DESTINO_TRIBUTARIO_NO_CONFIGURADO' && error.detalle?.destino === 'IDC', estado.estado)
  }
  assert.throws(() => precargar({ datos: documento(EMPRESA_A), destinos: null, ids: [4, 5, 8, 9] }),
    (error) => error.codigo === 'DESTINO_TRIBUTARIO_NO_CONFIGURADO')
})

test('sin importes de destino en las líneas no se exige configuración', () => {
  const datos = documento({ icl: 8, idc: 9, percepcion: 5 })
  const linea = datos.lineas[0]
  linea.resolucionArticulo.esCombustible = false
  linea.resolucionEconomica = {
    precioCosto: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: '87.500000' },
    impInterno: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: '0.000000' },
    ajustePrecisionNeto: { estado: 'CONFIRMADA', valorConfirmado: '0.000000' },
  }
  const precarga = precargar({ datos, destinos: configuracion(null, null, null), ids: [5, 8, 9] })
  assert.deepEqual(precarga.formulario.pieOtros, { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0 })
  assert.equal(precarga.formulario.tributosAdicionales.length, 3, 'sin destino configurado, cada tributo del pie viaja con su propio ID')
})
