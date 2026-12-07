import assert from 'node:assert/strict'
import test from 'node:test'

import { crearRegistrarComprobante } from '../src/controllers/comprobantes.controller.js'

// 4.4-C: los destinos tributarios calculados se registran con la configuración de la empresa.
const registrarComprobante = crearRegistrarComprobante({
  cargarCatalogoTributario: async () => ({ tributos: new Set([4, 8, 9]), roles: new Set([1, 2]) }),
  leerDestinosTributarios: async () => new Map([
    ['ICL', { tributoSesId: 8, tributosRolesID: 1 }],
    ['IDC', { tributoSesId: 9, tributosRolesID: 1 }],
    ['IMP_INTERNO', { tributoSesId: 4, tributosRolesID: 1 }],
  ]),
})
import { CLAVES_PROHIBIDAS_PERFIL } from '../src/domain/interpretacionFactura/perfil.js'
import { calcularComprobanteCompras } from '../src/services/calculoComprobanteComprasService.js'
import {
  CLASIFICACION_DIFERENCIA_TOTAL,
  clasificarDiferenciaTotal,
} from '../src/services/controlDiferenciaTotalComprasService.js'
import { evaluarCantidadDocumentoCompras } from '../src/services/evaluadorCantidadDocumentoComprasService.js'
import {
  RESOLUCION_ECONOMICA_MOTIVOS as M,
  evaluarEconomiaDocumentoCompras,
} from '../src/services/evaluadorEconomicoDocumentoComprasService.js'
import { documentoComprasListoParaRegistrar } from '../src/services/listoParaRegistrarDocumentoComprasService.js'
import {
  conceptoRequiereResolucionEconomicaV2,
  conceptoTieneContratoLegacySuficiente,
  confirmarPropuestaEconomica,
  materializarPropuestaEconomicaInequivoca,
  prepararResolucionesEconomicasConMaestros,
} from '../src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import {
  aplicarVistaDerivadaDescuentos,
  crearGrupoDescuentos,
  interpretacionDescuentosEstructuraValida,
  reglaPrecioCostoCanonicaDescuentos,
} from '../src/utils/descuentosComercialesAbsorbidos.js'

// ETAPA 0 — Caracterización del evaluador SES (autoridad de cálculo) y del registro.
// Los fixtures son genéricos: reproducen la ESTRUCTURA económica de casos ya confirmados (precio
// menos impuesto interno; cantidad por presentación; combustible con ITC/IDC por total de línea;
// descuentos en renglones propios) sin proveedores, CUIT ni importes reales. Congelan el
// comportamiento vigente: si una prueba falla, es una regresión, no una expectativa a ajustar.

const columna = (ordenColumna, encabezadoObservado, semantica) => ({
  ordenColumna, encabezadoObservado, semantica, clasificacionSemantica: 'DIRECTA', fundamento: null,
})
const lineaArticulo = ({ cantidad, cantidadSes, valores, netoLinea, numeroLinea = 1 }) => ({
  numeroLinea,
  tipoLinea: 'ARTICULO',
  extraido: {
    cantidad,
    netoLinea,
    valoresEconomicosObservados: valores.map(([ordenColumna, valorDecimal]) => ({
      ordenColumna, valorObservado: valorDecimal, valorDecimal,
    })),
  },
  resolucionCantidad: {
    estado: 'CONFIRMADA', cantidadSesPropuesta: null, cantidadSesConfirmada: cantidadSes, origen: 'OPERADOR', motivo: null,
  },
})
const COL = (encabezado, magnitudValor) => ({ tipo: 'COLUMNA', encabezado, magnitudValor })
const OP = (valor) => ({ tipo: 'OPERADOR', valor })
const expresion = (...tokens) => ({ version: 1, tipo: 'EXPRESION', tokens })
const reglaColumna = (encabezado, magnitud) => ({ version: 1, tipo: 'COLUMNA', encabezado, magnitud })
const NO_COMBUSTIBLE = { es_combustible: false, imp_interno_monto: '0' }
const COMBUSTIBLE = { es_combustible: true, imp_transf_comb: '0', imp_dioxido_carbono: '0' }

// ── Caso "precio menos impuesto interno" (estructura del documento Baidist confirmado) ──
const PRECIO_MENOS_IMP_INT = {
  linea: lineaArticulo({ cantidad: '6', cantidadSes: '6.000000', valores: [[1, '1200.000000'], [2, '200.000000']], netoLinea: '6000.00' }),
  estructura: [columna(1, 'PRECIO', 'PRECIO_UNITARIO_LISTA'), columna(2, 'IMP INT', 'TRIBUTO_LINEA')],
  reglas: {
    PRECIO_COSTO: expresion(COL('PRECIO', 'UNITARIO_DOCUMENTAL'), OP('-'), COL('IMP INT', 'UNITARIO_DOCUMENTAL')),
    IMP_INTERNO: reglaColumna('IMP INT', 'UNITARIO_DOCUMENTAL'),
  },
  maestro: NO_COMBUSTIBLE,
}
// ── Caso "cantidad por presentación" (estructura del documento Maxiconsumo confirmado) ──
const PRESENTACION_UXB = {
  linea: lineaArticulo({ cantidad: '2', cantidadSes: '24.000000', valores: [[1, '454.460000']], netoLinea: '10907.04' }),
  estructura: [columna(1, 'PRECIO', 'PRECIO_UNITARIO_LISTA')],
  reglas: { PRECIO_COSTO: expresion(COL('PRECIO', 'UNITARIO_SES')) },
  maestro: NO_COMBUSTIBLE,
}
// ── Caso "combustible con ITC/IDC por total de línea" (estructura del documento Trafigura confirmado) ──
const COMBUSTIBLE_ITC_IDC = {
  linea: lineaArticulo({
    cantidad: '1000', cantidadSes: '1000.000000', valores: [[1, '1.500000'], [2, '300.000000'], [3, '50.000000']], netoLinea: '1500.00',
  }),
  estructura: [columna(1, 'PRECIO', 'PRECIO_UNITARIO_LISTA'), columna(2, 'ITC', 'TRIBUTO_LINEA'), columna(3, 'IDC', 'TRIBUTO_LINEA')],
  reglas: {
    PRECIO_COSTO: expresion(COL('PRECIO', 'UNITARIO_DOCUMENTAL')),
    ICL: reglaColumna('ITC', 'TOTAL_LINEA'),
    IDC: reglaColumna('IDC', 'TOTAL_LINEA'),
  },
  maestro: COMBUSTIBLE,
}
const evaluar = ({ linea, estructura, reglas, maestro }, semanticaCantidad = 'UNIDADES') => evaluarEconomiaDocumentoCompras({
  linea, estructuraColumnasEconomicas: estructura, reglasEconomicas: reglas, maestroArticulo: maestro, semanticaCantidad,
})

// ═════════════ 1. Precio menos impuesto interno ═════════════
test('precio − imp. interno: la regla confirmada calcula el Precio de costo SES y el impuesto unitario', () => {
  const resultado = evaluar(PRECIO_MENOS_IMP_INT)
  assert.equal(resultado.estado, 'PROPUESTA')
  const { precioCosto, impInterno, ajustePrecisionNeto } = resultado.resolucionEconomica
  assert.equal(precioCosto.valorUnitarioSesPropuesto, '1000.000000')
  assert.equal(precioCosto.origen, 'REGLA_PROVEEDOR')
  assert.equal(impInterno.valorUnitarioSesPropuesto, '200.000000')
  assert.equal(impInterno.magnitudDocumental, 'UNITARIO_DOCUMENTAL')
  assert.equal(ajustePrecisionNeto.valorPropuesto, '0.000000')
  // Sin la resta, la misma evidencia da otro costo: la fórmula confirmada es la que decide.
  const soloPrecio = evaluar({ ...PRECIO_MENOS_IMP_INT, reglas: { ...PRECIO_MENOS_IMP_INT.reglas, PRECIO_COSTO: expresion(COL('PRECIO', 'UNITARIO_DOCUMENTAL')) } })
  assert.equal(soloPrecio.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '1200.000000')
})

test('la confirmación materializa exactamente el valor que calculó SES en valorUnitarioSesConfirmado', () => {
  const propuesta = evaluar(PRECIO_MENOS_IMP_INT)
  const confirmada = materializarPropuestaEconomicaInequivoca(propuesta)
  assert.equal(confirmada.precioCosto.estado, 'CONFIRMADA')
  assert.equal(confirmada.precioCosto.valorUnitarioSesConfirmado, '1000.000000')
  assert.equal(confirmada.impInterno.valorUnitarioSesConfirmado, '200.000000')
})

test('un número ajeno a SES (por ejemplo sugerido por IA) no sustituye el cálculo del evaluador', () => {
  const propuesta = evaluar(PRECIO_MENOS_IMP_INT)
  const confirmada = materializarPropuestaEconomicaInequivoca(propuesta)
  const conPrecio = (cambios) => ({ ...structuredClone(confirmada), precioCosto: { ...confirmada.precioCosto, ...cambios } })
  // Otro valor declarado como si viniera de una fuente no autorizada: se rechaza.
  assert.equal(confirmarPropuestaEconomica({ propuesta, confirmacion: conPrecio({ valorUnitarioSesConfirmado: '950.000000', origen: 'IA' }) }), null)
  // Alterar el valor que SES propuso tampoco es posible.
  assert.equal(confirmarPropuestaEconomica({ propuesta, confirmacion: conPrecio({ valorUnitarioSesPropuesto: '950.000000' }) }), null)
  // Sólo el operador puede corregir explícitamente el valor confirmado (autoridad del operador).
  const operador = confirmarPropuestaEconomica({ propuesta, confirmacion: conPrecio({ valorUnitarioSesConfirmado: '950.000000', origen: 'OPERADOR' }) })
  assert.equal(operador.precioCosto.valorUnitarioSesConfirmado, '950.000000')
  assert.equal(operador.precioCosto.valorUnitarioSesPropuesto, '1000.000000', 'la propuesta de SES queda como evidencia')
})

// ═════════════ 2. Cantidad por presentación ═════════════
test('cantidad documental × unidades por presentación produce la Cantidad SES', () => {
  const cantidad = evaluarCantidadDocumentoCompras({
    cantidadDocumental: '2', semanticaCantidad: 'PRESENTACION', packVenta: '1', unidadesPorPresentacion: '12', relacionProveedorDisponible: false,
  })
  assert.equal(cantidad.estado, 'PROPUESTA')
  assert.equal(cantidad.cantidadSesPropuesta, '24.000000')
  // La alternativa "cantidad impresa sola" da otro resultado: la semántica confirmada decide.
  assert.equal(evaluarCantidadDocumentoCompras({
    cantidadDocumental: '2', semanticaCantidad: 'UNIDADES', packVenta: '1', relacionProveedorDisponible: false,
  }).cantidadSesPropuesta, '2.000000')
})

test('el precio impreso conserva su magnitud UNITARIO_SES y el evaluador no lo divide de nuevo', () => {
  const resultado = evaluar(PRESENTACION_UXB, 'PRESENTACION')
  assert.equal(resultado.estado, 'PROPUESTA')
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '454.460000')
  assert.equal(resultado.resolucionEconomica.ajustePrecisionNeto.valorPropuesto, '0.000000')
  // Con otra magnitud la misma evidencia da otro costo.
  const documental = evaluar({ ...PRESENTACION_UXB, reglas: { PRECIO_COSTO: expresion(COL('PRECIO', 'UNITARIO_DOCUMENTAL')) } }, 'PRESENTACION')
  assert.notEqual(documental.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '454.460000')
})

// ═════════════ 3. Combustible con ITC/IDC ═════════════
test('ITC e IDC por TOTAL_LINEA derivan su valor unitario con la Cantidad SES', () => {
  const resultado = evaluar(COMBUSTIBLE_ITC_IDC)
  assert.equal(resultado.estado, 'PROPUESTA')
  const { precioCosto, icl, idc } = resultado.resolucionEconomica
  assert.equal(precioCosto.valorUnitarioSesPropuesto, '1.500000')
  assert.deepEqual([icl.magnitudDocumental, icl.valorDocumental, icl.valorUnitarioSesPropuesto], ['TOTAL_LINEA', '300.000000', '0.300000'])
  assert.deepEqual([idc.magnitudDocumental, idc.valorDocumental, idc.valorUnitarioSesPropuesto], ['TOTAL_LINEA', '50.000000', '0.050000'])
  assert.equal(Object.hasOwn(resultado.resolucionEconomica, 'impInterno'), false, 'un combustible no lleva impuesto interno propio')
})

test('los IDs tributarios son locales: no viajan en la resolución económica ni pueden ser portables', () => {
  for (const caso of [PRECIO_MENOS_IMP_INT, COMBUSTIBLE_ITC_IDC]) {
    const serializado = JSON.stringify(evaluar(caso))
    assert.doesNotMatch(serializado, /tributoSesId|tributosRolesID|tributosSubTablaID/)
  }
  for (const clave of ['tributoSesId', 'tributosRolesID', 'tributosSubTablaID', 'articuloId', 'proveedorId']) {
    assert.ok(CLAVES_PROHIBIDAS_PERFIL.includes(clave), clave)
  }
})

// ═════════════ 4. Descuentos en renglones propios ═════════════
const MAESTRO_DESCUENTO = {
  alicuota_iva: '21.00', imp_interno_monto: '0', imp_transf_comb: '0', imp_dioxido_carbono: '0', extra: { es_combustible: false },
}
const articuloConNeto = (numeroLinea, articuloId, cantidad, neto) => ({
  numeroLinea,
  tipoLinea: 'ARTICULO',
  extraido: {
    cantidad, netoLinea: neto, ivaAlicuota: '21.00', descripcion: `Artículo ${articuloId}`,
    valoresEconomicosObservados: [{ ordenColumna: 5, valorObservado: neto, valorDecimal: neto }],
  },
  resolucionArticulo: { estado: 'RESUELTO', articuloId, esCombustible: false },
  resolucionCantidad: {
    estado: 'CONFIRMADA', cantidadSesPropuesta: null, cantidadSesConfirmada: Number(cantidad).toFixed(6), origen: 'OPERADOR', motivo: null,
  },
})
const renglonDescuento = (numeroLinea, neto) => ({
  numeroLinea,
  tipoLinea: 'CONCEPTO',
  extraido: {
    cantidad: null, netoLinea: neto, ivaAlicuota: '21.00', descripcion: 'Descuento comercial',
    valoresEconomicosObservados: [{ ordenColumna: 5, valorObservado: neto, valorDecimal: neto }],
  },
  resolucionArticulo: { estado: 'NO_APLICA', articuloId: null },
})
const documentoConDescuentos = () => ({
  schemaVersion: 'compras_documento_v2',
  estructuraColumnasEconomicas: [
    { ordenColumna: 3, encabezadoObservado: '(%IVA)', semantica: 'IVA_ALICUOTA' },
    { ordenColumna: 5, encabezadoObservado: 'Precio Neto', semantica: 'NETO_LINEA' },
  ],
  lineas: [
    articuloConNeto(1, 1001, '6.000', '7376.34'), renglonDescuento(2, '-1069.56'),
    articuloConNeto(3, 1002, '36.000', '22916.16'), renglonDescuento(4, '-2979.00'),
  ],
  totalesExtraidos: { netoGravado: '26243.94', netoNoGravado: null, exento: null, iva: '5511.23', total: '31755.17' },
  tributosGlobalesExtraidos: [],
})
const conAsociaciones = (datos) => ({
  ...datos,
  interpretacionDescuentosConfirmada: {
    version: 1, grupos: [crearGrupoDescuentos(datos, 1, [2], 'IA'), crearGrupoDescuentos(datos, 3, [4], 'IA')],
  },
})
const maestros = new Map([[1001, MAESTRO_DESCUENTO], [1002, MAESTRO_DESCUENTO]])

test('las asociaciones confirmadas absorben los negativos y la regla canónica calcula el costo neto', () => {
  const datos = conAsociaciones(documentoConDescuentos())
  const canonica = reglaPrecioCostoCanonicaDescuentos(aplicarVistaDerivadaDescuentos(datos))
  assert.equal(canonica.aplicable, true)
  const propuestas = prepararResolucionesEconomicasConMaestros({
    datos, reglasEconomicas: { PRECIO_COSTO: canonica.regla }, maestrosPorId: maestros,
  })
  // Sólo los artículos se evalúan: los descuentos absorbidos dejan de ser obligaciones propias.
  assert.deepEqual(propuestas.map((p) => p.numeroLinea), [1, 3])
  assert.deepEqual(propuestas.map((p) => p.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto), ['1051.130000', '553.810000'])
  assert.equal(conceptoRequiereResolucionEconomicaV2(datos.lineas[1], new Set([2, 4])), false)
})

test('sin asociaciones confirmadas los descuentos negativos no pueden confirmarse (comportamiento vigente)', () => {
  const datos = documentoConDescuentos()
  // El contrato legacy de concepto exige cantidad > 0 y neto ≥ 0: un descuento no lo cumple.
  assert.equal(conceptoTieneContratoLegacySuficiente(datos.lineas[1]), false)
  const propuestas = prepararResolucionesEconomicasConMaestros({
    datos, reglasEconomicas: { PRECIO_COSTO: expresion(COL('Precio Neto', 'TOTAL_LINEA')) }, maestrosPorId: maestros,
  })
  const descuentos = propuestas.filter((p) => [2, 4].includes(p.numeroLinea))
  assert.deepEqual(descuentos.map((p) => [p.estado, p.motivo]), [
    ['AMBIGUA', M.CANTIDAD_DOCUMENTAL_INVALIDA], ['AMBIGUA', M.CANTIDAD_DOCUMENTAL_INVALIDA],
  ])
  // Aunque los artículos estén resueltos, el documento no queda listo para registrar.
  const conArticulosResueltos = {
    ...datos,
    lineas: datos.lineas.map((linea) => (linea.tipoLinea === 'ARTICULO' ? { ...linea, resolucionEconomica: {} } : linea)),
  }
  assert.equal(documentoComprasListoParaRegistrar({ jsonSchemaVersion: 'compras_documento_v2', datos: conArticulosResueltos }), false)
})

test('una asociación persistible no admite respuesta, confianza ni razonamiento de la IA', () => {
  const datos = conAsociaciones(documentoConDescuentos())
  assert.equal(interpretacionDescuentosEstructuraValida(datos.interpretacionDescuentosConfirmada), true)
  for (const extra of [{ respuesta: {} }, { confianza: 'ALTA' }, { razonamiento: 'x' }]) {
    const grupos = datos.interpretacionDescuentosConfirmada.grupos.map((grupo, i) => (i === 0 ? { ...grupo, ...extra } : grupo))
    assert.equal(interpretacionDescuentosEstructuraValida({ version: 1, grupos }), false, Object.keys(extra)[0])
  }
})

// ═════════════ 6. Backend de registro ═════════════
test('el registro recalcula cada línea: los importes informados no son autoridad', () => {
  const calculo = calcularComprobanteCompras({
    items: [{
      hfsql_articulos_id: 1001, articulo_descrip: 'Artículo', cantidad: 6, precio_costo: 1000, ajuste_precision_neto: '0',
      importe_linea: 1, importe_iva: 9999, alicuota_iva: 21, iva_tipo_id: 5, es_combustible: false,
      icl_unit: 0, idc_unit: 0, imp_interno_monto: 200, importe_imp_interno: 1,
    }],
    tributos: [],
    ivaDetalleManual: [{ iva_tipo_id: 5, alicuota: 21, base_imponible: 6000, importe_iva: 1260 }],
    pieOtros: { icl: 0, idc: 0, imp_interno: 1200 },
    subtotalInformado: 6000,
    totalInformado: 8460,
    usarPieFiscalConfirmado: true,
  })
  const [item] = calculo.itemsCalculados
  assert.deepEqual([item.importe_linea, item.importe_iva, item.importe_imp_interno], ['6000.000000', '1260.000000', '1200.000000'])
  assert.equal(calculo.totalReconstruido, '8460.000000')
})

test('el control de diferencia de total conserva sus umbrales vigentes', () => {
  const clasificar = (totalCalculado) => clasificarDiferenciaTotal({ totalDocumental: '1000.00', totalCalculado }).clasificacion
  assert.equal(clasificar('1000.05'), CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
  assert.equal(clasificar('1005.00'), CLASIFICACION_DIFERENCIA_TOTAL.REQUIERE_ACEPTACION)
  assert.equal(clasificar('1010.00'), CLASIFICACION_DIFERENCIA_TOTAL.REQUIERE_ACEPTACION)
  assert.equal(clasificar('1010.01'), CLASIFICACION_DIFERENCIA_TOTAL.BLOQUEADA)
})

// Documento V2 confirmado en Review (camino RESUELTO) y un Prisma de prueba que sólo compromete las
// escrituras si la transacción termina bien.
const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'
const datosConfirmados = () => ({
  schemaVersion: 'compras_documento_v2',
  resultadoRevision: { version: 1, estado: 'RESUELTO', confirmadoPorOperador: true, motivosContingencia: [] },
  tipoDocumento: { categoriaExtraida: 'FACTURA', letraExtraida: 'A', codigoSesResuelto: 'FacCmp_A', estadoResolucion: 'RESUELTO' },
  proveedorResuelto: { estado: 'RESUELTO', proveedorId: 7 },
  lineas: [{
    numeroLinea: 1,
    tipoLinea: 'ARTICULO',
    extraido: { cantidad: '6', netoLinea: '6000.00' },
    resolucionArticulo: { estado: 'RESUELTO', articuloId: 1001, esCombustible: false },
    resolucionEconomica: { precioCosto: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: '1000.000000' } },
  }],
  totalesExtraidos: { netoGravado: '6000.00', netoNoGravado: null, exento: null, iva: '1260.00', total: '7260.00', tributosTotalesExtraidos: [] },
  tributosGlobalesExtraidos: [],
  ivaExtraido: [{ alicuota: '21.00', baseImponible: '6000.00', importe: '1260.00' }],
  resolucionesPieFactura: ['NETO_GRAVADO', 'IVA_TOTAL', 'TOTAL_COMPROBANTE'].map((conceptoEstructural) => ({
    claveConcepto: `ESTRUCTURAL:${conceptoEstructural}`, tipoResolucion: 'ESTRUCTURAL', conceptoEstructural, tributoSesId: null,
  })),
})
const crearDb = ({ datos = datosConfirmados(), cierreCount = 1 } = {}) => {
  const comprometido = []
  const db = {
    comprometido,
    compras_comprobantes_tipo: {
      findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A', cbte_fiscal: true, factor: 1, hfsql_comprobante_tipo_id: 3 }),
    },
    $transaction: async (callback) => {
      const pendiente = []
      const registrar = (operacion, resultado = {}) => async (args) => { pendiente.push({ operacion, args }); return resultado }
      const tx = {
        compras_documentos: {
          findUnique: async () => ({ id: DOCUMENTO_ID, estado: 'PENDIENTE', proveedor_id: 7, comprobante_id: null, remito_id: null, datos_json: structuredClone(datos) }),
          updateMany: async (args) => { pendiente.push({ operacion: 'documento.updateMany', args }); return { count: cierreCount } },
        },
        compras_comprobantes: {
          create: async (args) => { pendiente.push({ operacion: 'comprobante.create', args }); return { id: 55, ...args.data } },
        },
        compras_comprobantes_detalle: { createMany: registrar('detalle.createMany') },
        compras_comprobantes_iva_detalle: { createMany: registrar('iva.createMany') },
        compras_comprobantes_tributos_detalle: { createMany: registrar('tributos.createMany') },
        compras_remitos_asociados: { createMany: registrar('remitos.createMany') },
        compras_cc_movimientos: { findFirst: async () => null, create: registrar('cc.create') },
      }
      const resultado = await callback(tx)
      comprometido.push(...pendiente)
      return resultado
    },
  }
  return db
}
const cuerpo = (cambios = {}) => ({
  comprobante_tipo_id: 1, proveedor_id: 7, punto_venta: 1, numero_comprobante: 123, fecha: '2026-10-01', fecha_vto: '2026-10-31',
  periodo_fiscal: '10/2026', subtotal: 6000, total: 7260, usuario_id: 1, usuario_nombre: 'Operador', modo_ingreso: 'detallado',
  items: [{
    hfsql_articulos_id: 1001, articulo_codigo: null, articulo_descrip: 'Artículo SES', cantidad: 6, precio_costo: 1000,
    ajuste_precision_neto: '0.000000', importe_linea: 1, iva_tipo_id: '5', alicuota_iva: 21, importe_iva: 1,
    importe_icl: 0, importe_idc: 0, importe_imp_interno: 0, es_combustible: false, icl_unit: 0, idc_unit: 0,
    imp_interno_monto: 0, actualizar_costo: false, codigo_proveedor: null, actualizar_codigo_proveedor: false,
  }],
  tributos: [],
  iva_detalle_manual: [{ iva_tipo_id: '5', alicuota: 21, base_imponible: 6000, importe_iva: 1260 }],
  pie_otros: { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0 },
  actualizar_stock: false, deposito_id: null, remitos_ids: [], documento_id: DOCUMENTO_ID,
  ...cambios,
})
const registrar = async (db, body) => {
  const salida = { status: null, json: null, error: null }
  const res = { status: (codigo) => { salida.status = codigo; return res }, json: (valor) => { salida.json = valor; return res } }
  await registrarComprobante({
    prismaEmpresa: db, body, contextoEmpresa: { windevApiUrl: null }, auth: { usuarioId: '22222222-2222-4222-8222-222222222222' },
  }, res, (error) => { salida.error = error })
  return salida
}
const operaciones = (db) => db.comprometido.map((item) => item.operacion)

test('registro RESUELTO: recalcula, valida el total de Review y sólo después cierra el documento', async () => {
  const db = crearDb()
  const salida = await registrar(db, cuerpo())
  assert.equal(salida.status, 201, JSON.stringify(salida.json))
  assert.deepEqual(operaciones(db), ['comprobante.create', 'detalle.createMany', 'iva.createMany', 'cc.create', 'documento.updateMany'])
  const detalle = db.comprometido.find((item) => item.operacion === 'detalle.createMany').args.data[0]
  assert.deepEqual([detalle.importe_linea, detalle.importe_iva], ['6000.000000', '1260.000000'], 'importes recalculados')
  const cierre = db.comprometido.find((item) => item.operacion === 'documento.updateMany').args
  assert.equal(cierre.data.estado, 'PROCESADO')
  assert.equal(cierre.data.comprobante_id, 55)
  assert.deepEqual(cierre.where, { id: DOCUMENTO_ID, estado: 'PENDIENTE', comprobante_id: null, remito_id: null })
})

test('un total distinto del confirmado en Review se rechaza aunque provenga de otra fuente', async () => {
  const db = crearDb()
  const salida = await registrar(db, cuerpo({ total: 7300 }))
  assert.equal(salida.status, 400)
  assert.match(salida.json.error, /no coincide con el total confirmado en Review/)
  assert.deepEqual(db.comprometido, [], 'nada se escribe ni se cierra')
})

test('la diferencia de cálculo exige aceptación explícita o bloquea según su magnitud', async () => {
  // El Total SES reconstruido difiere del documental por un impuesto interno informado en el pie.
  const sinAceptar = crearDb()
  const requiere = await registrar(sinAceptar, cuerpo({ pie_otros: { icl: 0, idc: 0, imp_interno: 50, iibb: 0, munic: 0 } }))
  assert.equal(requiere.status, 400)
  assert.match(requiere.json.error, /requiere aceptación explícita/)
  assert.deepEqual(sinAceptar.comprometido, [])

  const aceptada = crearDb()
  const ok = await registrar(aceptada, cuerpo({ pie_otros: { icl: 0, idc: 0, imp_interno: 50, iibb: 0, munic: 0 }, acepta_diferencia_calculo: true }))
  assert.equal(ok.status, 201)
  const cabecera = aceptada.comprometido.find((item) => item.operacion === 'comprobante.create').args.data
  assert.equal(cabecera.diferencia_calculo_abs, '50.000000')
  assert.equal(cabecera.diferencia_aceptada_por_usuario_id, '22222222-2222-4222-8222-222222222222')

  const bloqueada = crearDb()
  const bloqueo = await registrar(bloqueada, cuerpo({ pie_otros: { icl: 0, idc: 0, imp_interno: 100, iibb: 0, munic: 0 }, acepta_diferencia_calculo: true }))
  assert.equal(bloqueo.status, 400)
  assert.match(bloqueo.json.error, /supera el 1%/)
  assert.deepEqual(bloqueada.comprometido, [])
})

test('datos inválidos se rechazan sin escribir y un cierre fallido no deja el documento PROCESADO', async () => {
  for (const cambios of [
    { tributos: [], percepciones: [] },
    { items: [{ ...cuerpo().items[0], es_combustible: undefined }] },
    { items: [{ ...cuerpo().items[0], icl_unit: 5 }] },
  ]) {
    const db = crearDb()
    const salida = await registrar(db, cuerpo(cambios))
    assert.equal(salida.status, 400, JSON.stringify(cambios))
    assert.deepEqual(db.comprometido, [])
  }
  // El documento ya no está pendiente al cerrar: la transacción se revierte completa.
  const conflicto = crearDb({ cierreCount: 0 })
  const salida = await registrar(conflicto, cuerpo())
  assert.equal(salida.status, 409)
  assert.deepEqual(conflicto.comprometido, [])
})

test('sin revisión confirmada en Review el documento no puede registrarse', async () => {
  const datos = datosConfirmados()
  delete datos.lineas[0].resolucionEconomica
  const db = crearDb({ datos })
  const salida = await registrar(db, cuerpo())
  assert.equal(salida.status, 409)
  assert.match(salida.json.error, /La revisión del documento no está confirmada/)
  assert.deepEqual(db.comprometido, [])
})

test('sin «resultadoRevision» un documento V2 no se registra, aunque conserve proveedor, artículos, economía y pie resueltos', async () => {
  const datos = datosConfirmados()
  delete datos.resultadoRevision
  assert.equal(documentoComprasListoParaRegistrar({ jsonSchemaVersion: datos.schemaVersion, datos }), true, 'sin la regla del registro pasaría')
  const db = crearDb({ datos })
  const salida = await registrar(db, cuerpo())
  assert.equal(salida.status, 409)
  assert.equal(salida.json.error, 'La revisión del documento no está confirmada')
  assert.deepEqual(db.comprometido, [])
})
