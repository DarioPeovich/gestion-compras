import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { crearPrecargaComprobanteDesdeDocumento } from '../src/services/adaptadorDocumentoComprobante.js'
import { conceptoPieSinEfectoEconomico, construirConceptosPieFactura } from '../src/services/conceptosPieFactura.js'
import {
  DUPLICADO_ESTADOS,
  cambiarResolucionConceptoPieFactura,
  construirPayloadConfirmacion,
  crearEstadoActualizacionArticuloProveedor,
  crearEstadoDuplicado,
  mensajePendientePasoWizard,
  resolverTotalesEstructuralesClaros,
  totalesComprobantePuedenAvanzar,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

// 4.3h — Un concepto del pie con importe exactamente cero no es material: no crea obligación, no pide
// decisión, no viaja como resolución y no llega a NuevoComprobante. Un importe material sin decisión
// sigue pendiente. Fixtures genéricos.

const CLAVE_CERO = 'totalesExtraidos.tributosTotalesExtraidos:0'
const CLAVE_MATERIAL = 'totalesExtraidos.tributosTotalesExtraidos:1'

const crearDatos = ({ importeMaterial = null } = {}) => resolverTotalesEstructuralesClaros({
  schemaVersion: 'compras_documento_v2',
  encabezado: { fechaEmision: '2026-10-02', puntoVenta: 1, numero: 10 },
  estructuraColumnasDetalle: [
    { ordenColumna: 1, encabezadoObservado: 'Descripción', semantica: 'DESCRIPCION' },
    { ordenColumna: 2, encabezadoObservado: 'Cant', semantica: 'CANTIDAD' },
    { ordenColumna: 3, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA' },
  ],
  estructuraColumnasEconomicas: [
    { ordenColumna: 3, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA', clasificacionSemantica: 'DIRECTA', fundamento: null },
  ],
  conceptosPieObservados: [
    { orden: 1, etiquetaObservada: 'SUBTOTAL', valorObservado: '100.00', valorDecimal: '100.00', semantica: 'NETO_GRAVADO' },
    { orden: 2, etiquetaObservada: 'TOTAL', valorObservado: '121.00', valorDecimal: '121.00', semantica: 'TOTAL_COMPROBANTE' },
  ],
  totalesExtraidos: {
    netoGravado: '100.00', netoNoGravado: null, exento: null, iva: '21.00', total: '121.00',
    tributosTotalesExtraidos: [
      { codigoObservado: 'TRIBUTO CERO', descripcionObservada: null, importe: '0.00' },
      ...(importeMaterial == null ? [] : [{ codigoObservado: 'TRIBUTO MATERIAL', descripcionObservada: null, importe: importeMaterial }]),
    ],
  },
  tributosGlobalesExtraidos: [],
  ivaExtraido: [],
  lineas: [{
    numeroLinea: 1,
    tipoLinea: 'ARTICULO',
    resolucionArticulo: { articuloId: 501, esCombustible: false },
    extraido: {
      cantidad: '1.000',
      valoresColumnasDetalleObservados: [1, 2, 3].map((ordenColumna) => ({ ordenColumna, valorObservado: '1', valorDecimal: '1' })),
      valoresEconomicosObservados: [{ ordenColumna: 3, valorObservado: '100.00', valorDecimal: '100.00' }],
    },
    resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesConfirmada: '1.000000' },
  }],
})

const crearEstado = (datos) => ({
  datosDraft: datos,
  reglasEconomicas: {},
  propuestasEconomicas: [],
  tipo: { confirmado: true, seleccionado: { id: 10, descripAbrev: 'FacCmp_A' } },
  proveedor: { confirmado: true, seleccionado: { id: 77 } },
  lineas: {
    1: {
      confirmado: true,
      seleccionado: { articuloId: 501 },
      origenSeleccion: 'BUSQUEDA_MANUAL',
      reemplazoMappingAceptado: false,
      maestroArticuloProveedor: { esCombustible: false, relacionExiste: true, packCompra: '1.000000' },
      actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
      resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesConfirmada: '1.000000' },
    },
  },
  resolucionCantidadDocumento: null,
})

const payload = (estado) => construirPayloadConfirmacion({
  documento: { updatedAt: '2026-10-11T10:00:00.000Z' },
  estado,
  duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
})

const renderizar = async (ruta, props) => {
  const { createServer } = await import('vite')
  const { default: React } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: react } = await import('@vitejs/plugin-react')
  const servidor = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false, envDir: false, appType: 'custom', logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
    plugins: [react()],
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    ssr: { external: true },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  try {
    const { default: Componente } = await servidor.ssrLoadModule(ruta)
    return renderToStaticMarkup(React.createElement(Componente, props))
  } finally {
    await servidor.close()
  }
}
// Fragmento renderizado de un concepto del pie, desde su etiqueta hasta el cierre de su bloque.
const fragmento = (html, etiqueta) => {
  const inicio = html.indexOf(`<strong>${etiqueta}</strong>`)
  assert.ok(inicio >= 0, `no se renderizó ${etiqueta}`)
  return html.slice(inicio, html.indexOf('</div>', inicio))
}

test('predicado: sólo un decimal válido exactamente cero y sin resolución carece de efecto económico', () => {
  for (const importe of ['0.00', '0', '0.000000', '-0.00']) {
    assert.equal(conceptoPieSinEfectoEconomico({ importe, resolucion: null }), true, importe)
  }
  for (const importe of ['0.01', '-3.00', null, undefined, '', '  ', 'abc', '1e-9']) {
    assert.equal(conceptoPieSinEfectoEconomico({ importe, resolucion: null }), false, String(importe))
  }
  const resuelto = { tipoResolucion: 'INFORMACION_ADICIONAL' }
  assert.equal(conceptoPieSinEfectoEconomico({ importe: '0.00', resolucion: resuelto }), false, 'una decisión explícita se muestra como tal')
})

test('Review: el cero no pide decisión ni viaja como resolución; el material sin decisión sigue pendiente', () => {
  const sinMaterial = crearEstado(crearDatos())
  const cero = construirConceptosPieFactura(sinMaterial.datosDraft).find((c) => c.claveConcepto === CLAVE_CERO)
  assert.equal(cero.resolucion, null)
  assert.equal(totalesComprobantePuedenAvanzar(sinMaterial.datosDraft), true, 'el cero no bloquea')
  const { datos } = payload(sinMaterial)
  assert.equal(datos.resolucionesPieFactura.some((r) => r.claveConcepto === CLAVE_CERO), false,
    'ni TRIBUTO_SES, ni ESTRUCTURAL, ni INFORMACION_ADICIONAL artificial')

  const conMaterial = crearEstado(crearDatos({ importeMaterial: '4.00' }))
  assert.equal(totalesComprobantePuedenAvanzar(conMaterial.datosDraft), false, 'el material sin decisión bloquea')
  assert.match(mensajePendientePasoWizard({ paso: 'TOTALES_COMPROBANTE', estado: conMaterial }), /TRIBUTO MATERIAL/)
  const resuelto = cambiarResolucionConceptoPieFactura(conMaterial, CLAVE_MATERIAL, {
    claveConcepto: CLAVE_MATERIAL, tipoResolucion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, tributoSesId: null, tributosRolesID: null,
  })
  assert.equal(totalesComprobantePuedenAvanzar(resuelto.datosDraft), true)
})

test('render: el resumen muestra “Sin efecto económico” para el cero y “Pendiente” para el material', async () => {
  const estado = crearEstado(crearDatos({ importeMaterial: '4.00' }))
  const resumen = await renderizar('/src/components/documentos/SESResumenInterpretacionWizard.jsx', { estado, onCambiarPaso() {} })
  const cero = fragmento(resumen, 'TRIBUTO CERO')
  assert.match(cero, /Sin efecto económico/)
  assert.doesNotMatch(cero, /Pendiente/)
  assert.match(fragmento(resumen, 'TRIBUTO MATERIAL'), /Pendiente/)

  const pie = await renderizar('/src/components/documentos/SESInterpretacionPieFactura.jsx', {
    conceptos: construirConceptosPieFactura(estado.datosDraft), tributos: [], onChange() {},
  })
  const articuloCero = pie.slice(pie.indexOf('TRIBUTO CERO'), pie.indexOf('TRIBUTO MATERIAL'))
  assert.doesNotMatch(articuloCero, /Falta indicar|Sin resolver/, 'el paso del pie no exige decisión para el cero')
  assert.match(pie.slice(pie.indexOf('TRIBUTO MATERIAL')), /Sin resolver/)
})

// ── NuevoComprobante: precarga de un artículo V2 confirmado ──
const fichaArticulo = {
  articulos_id: 501, descripcion: 'Artículo SES 501', cod_barras: '779501', cod_proveedor: 'P-501', cod_ses: '501',
  pack_cantidad: 1, pack_compra: 0, precio_costo: 90, IvaTiposID: 5, alicuota_iva: 21, es_combustible: true,
  imp_transf_comb: 0, imp_dioxido_carbono: 0, imp_interno_monto: 0,
}
const documentoResuelto = () => {
  const datos = {
    schemaVersion: 'compras_documento_v2',
    tipoDocumento: { categoriaExtraida: 'FACTURA', letraExtraida: 'A', codigoSesResuelto: 'FacCmp_A', estadoResolucion: 'RESUELTO' },
    proveedorExtraido: { cuit: '30700000001', razonSocial: 'Proveedor genérico' },
    proveedorResuelto: { estado: 'RESUELTO', proveedorId: 77 },
    encabezado: { fechaEmision: '2026-10-02', fechaVencimiento: '2026-10-02', puntoVenta: 1, numero: 10, periodoFiscal: '10/2026', motivo: null, moneda: 'ARS' },
    lineas: [{
      numeroLinea: 1,
      tipoLinea: 'ARTICULO',
      extraido: {
        codigoProveedor: null, descripcion: 'Descripción documental', unidad: 'L', cantidad: '12.000',
        precioUnitarioLista: null, descuentoPorcentaje: null, descuentoImporte: null,
        precioUnitarioFinal: '999.000000', netoLinea: '1000.00', ivaAlicuota: '21.00', ivaImporte: '210.00', tributosExtraidos: [],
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
    tributosGlobalesExtraidos: [],
    totalesExtraidos: {
      netoGravado: '875.00', netoNoGravado: null, exento: null, iva: '183.75',
      tributosTotalesExtraidos: [{ codigoObservado: 'TRIBUTO CERO', descripcionObservada: null, importe: '0.00' }],
      total: '1108.75',
    },
    estructuraColumnasEconomicas: [],
    advertencias: [],
    resultadoRevision: { version: 1, estado: 'RESUELTO', confirmadoPorOperador: true, motivosContingencia: [] },
  }
  datos.resolucionesPieFactura = [['NETO_GRAVADO'], ['IVA_TOTAL'], ['TOTAL_COMPROBANTE']].map(([conceptoEstructural]) => ({
    claveConcepto: `ESTRUCTURAL:${conceptoEstructural}`, tipoResolucion: 'ESTRUCTURAL', conceptoEstructural, tributoSesId: null, tributosRolesID: null,
  }))
  return datos
}

test('precarga RESUELTO: costo, ICL, IDC y cantidad salen de lo confirmado; el cero no llega como -99 ni tributo', () => {
  const datos = documentoResuelto()
  const precarga = crearPrecargaComprobanteDesdeDocumento({
    documento: { id: 'doc-generico', estado: 'PENDIENTE' },
    datos,
    tiposComprobante: [{ id: 10, descripcion: 'Factura Compra A', descrip_abrev: 'FacCmp_A' }],
    tiposIva: [{ ivaTiposID: 5, alicuota: 21, descripcion: 'IVA 21%' }],
    proveedor: { id: 77, razon_social: 'Proveedor SES', cuit: '30700000001' },
    articulosPorId: { 501: fichaArticulo },
    destinosTributarios: {
      ICL: { estado: 'CONFIGURADO', tributoSesId: 108, tributosRolesID: 1 },
      IDC: { estado: 'CONFIGURADO', tributoSesId: 109, tributosRolesID: 1 },
      IMP_INTERNO: { estado: 'NO_CONFIGURADO' },
    },
    generarUid: (linea) => `uid-${linea.numeroLinea}`,
    ahora: new Date(2026, 9, 11),
  })
  const [item, ...resto] = precarga.formulario.items
  assert.equal(resto.length, 0, 'ningún ítem adicional')
  assert.equal(item.hfsql_articulos_id, 501)
  assert.equal(item.precio_costo, 87.5, 'resolucionEconomica.precioCosto.valorUnitarioSesConfirmado, no precioUnitarioFinal 999')
  assert.equal(item.cantidad, 10, 'cantidad SES confirmada, no la impresa 12')
  assert.deepEqual([item.icl_unit, item.idc_unit], [4.25, 0.75])
  assert.equal(precarga.formulario.items.some((i) => Number(i.hfsql_articulos_id) === -99), false)
  assert.deepEqual(precarga.formulario.tributosAdicionales, [])
  assert.deepEqual(precarga.formulario.pieOtros, { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0 })
  assert.equal(precarga.formulario.totalManual, 1108.75)
})
