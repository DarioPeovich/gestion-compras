import assert from 'node:assert/strict'
import test from 'node:test'

import { proyectarInterpretacionIntegral } from '../src/domain/interpretacionFactura/propuestaIntegral.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import { construirDocumentoIntegral } from './helpers/interpretacionIntegralFixtures.mjs'

// MICROCIERRE 4.2 — En la copia proyectada de una propuesta integral, el neto y el total de cada
// artículo salen sólo de la columna que la propuesta clasificó NETO_LINEA o IMPORTE_TOTAL_LINEA:
// ningún valor que el OCR había puesto bajo otra clasificación sobrevive para la conciliación.

const DOC = '33333333-3333-4333-8333-333333333333'

// Un artículo: 2 × 100 = 200 de neto, IVA 21 % = 42; columna 5 con el total impreso del renglón.
// El OCR dejó valores canónicos que no corresponden a ninguna columna (999 y 888).
const documento = async ({ totalLinea = '242.00' } = {}) => {
  const datos = await construirDocumentoIntegral({
    columnas: [
      { orden: 1, encabezado: 'COL A', economica: false, semanticaOcr: 'CANTIDAD' },
      { orden: 2, encabezado: 'COL B', economica: false, semanticaOcr: 'DESCRIPCION' },
      { orden: 3, encabezado: 'COL C', economica: true, semanticaOcr: 'PRECIO_UNITARIO_FINAL' },
      { orden: 4, encabezado: 'COL D', economica: true, semanticaOcr: 'IMPORTE_TOTAL_LINEA' },
      { orden: 5, encabezado: 'COL E', economica: true, semanticaOcr: 'NETO_LINEA' },
    ],
    lineas: [{
      numeroLinea: 1, tipo: 'ARTICULO', descripcion: 'Producto P', cantidad: '2', neto: '999.00',
      celdas: { 1: '2', 2: 'Producto P', 3: '100.00', 4: '200.00', 5: totalLinea },
    }],
    neto: '200.00', iva: '42.00', total: '242.00',
  })
  datos.lineas[0].extraido.importeTotalLinea = '888.00'
  return datos
}
const respuesta = (semanticas) => ({
  estado: 'RESUELTO', requiereOperador: false, ambiguedades: [], controles: [],
  columnas: [
    { ordenColumna: 1, semantica: 'CANTIDAD' }, { ordenColumna: 2, semantica: 'DESCRIPCION' },
    { ordenColumna: 3, semantica: 'PRECIO_UNITARIO_FINAL' },
    { ordenColumna: 4, semantica: semanticas[4] }, { ordenColumna: 5, semantica: semanticas[5] },
  ],
  cantidad: { semantica: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
  renglones: [{ numeroLinea: 1, rol: 'ARTICULO', articuloAsociado: null }],
  reglas: {
    precioCosto: { estado: 'PROPUESTA', tokens: [{ tipo: 'COLUMNA', ordenColumna: 3, magnitud: 'UNITARIO_DOCUMENTAL' }] },
    impInterno: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
    icl: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
    idc: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
  },
  pie: { conceptos: [], apariciones: [] },
})
const proyectar = (datos, semanticas) => {
  const proyeccion = proyectarInterpretacionIntegral({ datos, respuesta: respuesta(semanticas) })
  const { netoLinea, importeTotalLinea } = proyeccion.datosProyectados.lineas[0].extraido
  return { netoLinea, importeTotalLinea, codigos: proyeccion.pendientes.map((item) => item.codigo) }
}

test('sólo NETO_LINEA: proyecta el neto de su columna y limpia el total', async () => {
  const r = proyectar(await documento(), { 4: 'NETO_LINEA', 5: 'NO_APLICA' })
  assert.deepEqual([r.netoLinea, r.importeTotalLinea], ['200.00', null], 'el neto no queda como total bruto')
})

test('sólo IMPORTE_TOTAL_LINEA: proyecta el total de su columna y limpia el neto', async () => {
  const r = proyectar(await documento(), { 4: 'NO_APLICA', 5: 'IMPORTE_TOTAL_LINEA' })
  assert.deepEqual([r.netoLinea, r.importeTotalLinea], [null, '242.00'])
})

test('ambas columnas: cada campo desde su propia columna, aunque el OCR las tuviera cruzadas', async () => {
  const r = proyectar(await documento(), { 4: 'NETO_LINEA', 5: 'IMPORTE_TOTAL_LINEA' })
  assert.deepEqual([r.netoLinea, r.importeTotalLinea], ['200.00', '242.00'])
})

test('ninguna: ambos campos quedan en null; los valores OCR previos no sobreviven', async () => {
  const datos = await documento()
  assert.deepEqual([datos.lineas[0].extraido.netoLinea, datos.lineas[0].extraido.importeTotalLinea], ['999.00', '888.00'])
  const r = proyectar(datos, { 4: 'NO_APLICA', 5: 'NO_APLICA' })
  assert.deepEqual([r.netoLinea, r.importeTotalLinea], [null, null])
})

test('duplicidad independiente: dos netos o dos totales bloquean', async () => {
  const netos = proyectar(await documento(), { 4: 'NETO_LINEA', 5: 'NETO_LINEA' })
  assert.ok(netos.codigos.includes('NETO_LINEA_NO_UNICA'))
  assert.equal(netos.netoLinea, null)
  const totales = proyectar(await documento(), { 4: 'IMPORTE_TOTAL_LINEA', 5: 'IMPORTE_TOTAL_LINEA' })
  assert.ok(totales.codigos.includes('IMPORTE_TOTAL_LINEA_NO_UNICA'))
  assert.equal(totales.importeTotalLinea, null)
  assert.equal(totales.codigos.includes('NETO_LINEA_NO_UNICA'), false, 'cada unicidad se evalúa por separado')
})

test('inmutabilidad: el documento original y la respuesta no cambian', async () => {
  const datos = await documento()
  const respuestaIA = respuesta({ 4: 'NETO_LINEA', 5: 'IMPORTE_TOTAL_LINEA' })
  const [antesDatos, antesRespuesta] = [JSON.stringify(datos), JSON.stringify(respuestaIA)]
  proyectarInterpretacionIntegral({ datos, respuesta: respuestaIA })
  assert.equal(JSON.stringify(datos), antesDatos)
  assert.equal(JSON.stringify(respuestaIA), antesRespuesta)
})

test('tributosExtraidos se reconstruye sólo desde columnas TRIBUTO_LINEA vigentes', async () => {
  const datos = await documento()
  datos.estructuraColumnasEconomicas.push({
    ordenColumna: 2, encabezadoObservado: 'COL B', semantica: 'TRIBUTO_LINEA', clasificacion: 'DIRECTA', fundamento: null,
  })
  datos.lineas[0].extraido.tributosExtraidos = [{
    importe: '999.00', alicuota: null, baseImponible: null,
    codigoObservado: 'COL E', descripcionObservada: null,
  }]
  const respuestaIA = respuesta({ 4: 'NETO_LINEA', 5: 'IMPORTE_TOTAL_LINEA' })
  respuestaIA.columnas[1].semantica = 'NO_APLICA'
  respuestaIA.columnas[2].semantica = 'TRIBUTO_LINEA'
  const proyectado = proyectarInterpretacionIntegral({ datos, respuesta: respuestaIA }).datosProyectados
  assert.deepEqual(proyectado.lineas[0].extraido.tributosExtraidos, [{
    importe: '100.00', alicuota: null, baseImponible: null,
    codigoObservado: 'COL C', descripcionObservada: null,
  }])
})

// ── Regresión con el servicio real: totalesImpresos sigue controlando un total bruto verdadero ──
// Documento OCR válido con las clasificaciones cruzadas: el OCR tomó la columna 5 como neto y la 4
// como total, con valores coherentes con esas celdas.
const documentoValido = async ({ totalLinea = '242.00' } = {}) => {
  const datos = await documento({ totalLinea })
  datos.lineas[0].extraido.netoLinea = totalLinea
  datos.lineas[0].extraido.importeTotalLinea = '200.00'
  return datos
}
const analizar = async (datos, semanticas) => {
  const maestros = [{ hfsql_articulos_id: 201, imp_interno_monto: '0.000000', imp_transf_comb: null, imp_dioxido_carbono: null, alicuota_iva: '21.00', extra: { es_combustible: false } }]
  const db = {
    compras_documentos: { findUnique: async () => ({ id: DOC, estado: 'PENDIENTE', datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: new Date() }) },
    compras_proveedores: { findFirst: async () => ({ id: 7 }) },
    compras_articulos_cache: { findMany: async () => maestros },
    compras_tributos_mapeo_proveedor: { findFirst: async () => null },
    compras_interpretacion_economica_proveedor: { findMany: async () => [] },
  }
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIA: () => false, empresaHabilitadaIAIntegral: () => true, registrarIA: () => {},
    cargarTiposIva: async () => [], preseleccionar: async () => [],
    interpretacionIntegral: { consultarIA: async () => ({ respuesta: respuesta(semanticas), metadatos: {} }) },
  })
  return servicio.sugerirInterpretacionIntegral({
    db, id: DOC, empresaId: 'e', usuarioId: 'u',
    payload: { proveedorId: 7, articulos: [{ numeroLinea: 1, articuloId: 201, esCombustible: false, packVenta: '1.000000', unidadesPorPresentacion: null }] },
  })
}

test('regresión: con un total bruto verdadero por línea, totalesImpresos sigue detectando diferencias', async () => {
  const coherente = await analizar(await documentoValido(), { 4: 'NETO_LINEA', 5: 'IMPORTE_TOTAL_LINEA' })
  assert.equal(coherente.conciliacionEconomica.comprobaciones.totalesImpresos, true)
  assert.equal(coherente.conciliacionEconomica.sumaTotalesImpresos, '242.000000')
  assert.equal(coherente.bloqueos.some((b) => b.codigo === 'CONCILIACION_NO_CIERRA'), false, JSON.stringify(coherente.bloqueos))

  const incoherente = await analizar(await documentoValido({ totalLinea: '250.00' }), { 4: 'NETO_LINEA', 5: 'IMPORTE_TOTAL_LINEA' })
  assert.equal(incoherente.conciliacionEconomica.comprobaciones.totalesImpresos, false)
  assert.ok(incoherente.bloqueos.some((b) => b.codigo === 'CONCILIACION_NO_CIERRA'))

  // Sólo neto (el caso de la inferencia real): el neto no se compara como total bruto.
  const soloNeto = await analizar(await documentoValido({ totalLinea: '250.00' }), { 4: 'NETO_LINEA', 5: 'NO_APLICA' })
  assert.equal(soloNeto.conciliacionEconomica.sumaTotalesImpresos, null)
  assert.equal(soloNeto.conciliacionEconomica.comprobaciones.totalesImpresos, true)
})

// ═════════════ MICROCIERRE 4.2.1 — también los renglones CONCEPTO ═════════════
// Renglón 1 artículo (2 × 100); renglón 2 descuento/cargo con celdas propias en las columnas 4 y 5.
// El OCR dejó en ambos renglones valores canónicos que no corresponden a ninguna columna.
const documentoConConcepto = async ({ tipos = ['ARTICULO', 'CONCEPTO'], concepto = { 4: '-20.00', 5: '-24.20' } } = {}) => {
  const datos = await construirDocumentoIntegral({
    columnas: [
      { orden: 1, encabezado: 'COL A', economica: false, semanticaOcr: 'CANTIDAD' },
      { orden: 2, encabezado: 'COL B', economica: false, semanticaOcr: 'DESCRIPCION' },
      { orden: 3, encabezado: 'COL C', economica: true, semanticaOcr: 'PRECIO_UNITARIO_FINAL' },
      { orden: 4, encabezado: 'COL D', economica: true, semanticaOcr: 'IMPORTE_TOTAL_LINEA' },
      { orden: 5, encabezado: 'COL E', economica: true, semanticaOcr: 'NETO_LINEA' },
    ],
    lineas: [
      { numeroLinea: 1, tipo: tipos[0], descripcion: 'Producto P', cantidad: '2', neto: '999.00', celdas: { 1: '2', 2: 'Producto P', 3: '100.00', 4: '200.00', 5: '242.00' } },
      { numeroLinea: 2, tipo: tipos[1], descripcion: 'Renglón Q', cantidad: null, neto: '666.00', celdas: { 2: 'Renglón Q', 4: concepto[4], 5: concepto[5] } },
    ],
    neto: '180.00', iva: '37.80', total: '217.80',
  })
  for (const linea of datos.lineas) linea.extraido.importeTotalLinea = '777.00'
  return datos
}
const conRoles = (semanticas, roles) => ({
  ...respuesta(semanticas),
  renglones: roles.map(([numeroLinea, rol, articuloAsociado = null]) => ({ numeroLinea, rol, articuloAsociado })),
})
const proyectarRenglones = (datos, semanticas, roles) => {
  const proyeccion = proyectarInterpretacionIntegral({ datos, respuesta: conRoles(semanticas, roles) })
  return Object.fromEntries(proyeccion.datosProyectados.lineas.map((linea) => [
    linea.numeroLinea, { tipo: linea.tipoLinea, neto: linea.extraido.netoLinea, total: linea.extraido.importeTotalLinea },
  ]))
}

test('CONCEPTO cuyo OCR asignó un total: con la columna como NETO_LINEA se proyecta el neto y el total queda null', async () => {
  const r = proyectarRenglones(await documentoConConcepto(), { 4: 'NETO_LINEA', 5: 'NO_APLICA' }, [[1, 'ARTICULO'], [2, 'CONCEPTO']])
  assert.deepEqual(r[2], { tipo: 'CONCEPTO', neto: '-20.00', total: null })
  assert.deepEqual(r[1], { tipo: 'ARTICULO', neto: '200.00', total: null })
})

test('CONCEPTO con un verdadero IMPORTE_TOTAL_LINEA: el total sale de su columna', async () => {
  const r = proyectarRenglones(await documentoConConcepto(), { 4: 'NETO_LINEA', 5: 'IMPORTE_TOTAL_LINEA' }, [[1, 'ARTICULO'], [2, 'CONCEPTO']])
  assert.deepEqual(r[2], { tipo: 'CONCEPTO', neto: '-20.00', total: '-24.20' })
})

test('descuento negativo representado como CONCEPTO: conserva el signo y toma la columna correcta', async () => {
  const r = proyectarRenglones(await documentoConConcepto(), { 4: 'NETO_LINEA', 5: 'NO_APLICA' }, [[1, 'ARTICULO'], [2, 'DESCUENTO_COMERCIAL', 1]])
  assert.deepEqual(r[2], { tipo: 'CONCEPTO', neto: '-20.00', total: null })
})

test('renglones reclasificados por la IA usan su tipo efectivo en ambos sentidos', async () => {
  const datos = await documentoConConcepto({ tipos: ['ARTICULO', 'CONCEPTO'], concepto: { 4: '50.00', 5: '60.50' } })
  const r = proyectarRenglones(datos, { 4: 'NETO_LINEA', 5: 'IMPORTE_TOTAL_LINEA' }, [[1, 'CONCEPTO'], [2, 'ARTICULO']])
  assert.deepEqual(r[1], { tipo: 'CONCEPTO', neto: '200.00', total: '242.00' }, 'OCR ARTICULO → IA CONCEPTO')
  assert.deepEqual(r[2], { tipo: 'ARTICULO', neto: '50.00', total: '60.50' }, 'OCR CONCEPTO → IA ARTICULO')
  // El documento original conserva su clasificación y sus valores OCR.
  assert.deepEqual(datos.lineas.map((l) => [l.tipoLinea, l.extraido.netoLinea, l.extraido.importeTotalLinea]),
    [['ARTICULO', '999.00', '777.00'], ['CONCEPTO', '666.00', '777.00']])
})

test('inmutabilidad con conceptos: documento original y respuesta intactos', async () => {
  const datos = await documentoConConcepto()
  const respuestaIA = conRoles({ 4: 'NETO_LINEA', 5: 'IMPORTE_TOTAL_LINEA' }, [[1, 'ARTICULO'], [2, 'DESCUENTO_COMERCIAL', 1]])
  const [antesDatos, antesRespuesta] = [JSON.stringify(datos), JSON.stringify(respuestaIA)]
  proyectarInterpretacionIntegral({ datos, respuesta: respuestaIA })
  assert.equal(JSON.stringify(datos), antesDatos)
  assert.equal(JSON.stringify(respuestaIA), antesRespuesta)
})
