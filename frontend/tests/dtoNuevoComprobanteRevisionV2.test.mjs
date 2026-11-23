import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  confirmarConOperador,
  confirmarConPerfil,
  crearEmpresa,
  factura,
} from '../../backend/tests/helpers/revisionPieV2Flujo.mjs'
import { AdaptadorDocumentoComprobanteError, crearPrecargaComprobanteDesdeDocumento } from '../src/services/adaptadorDocumentoComprobante.js'
import { crearDtoNuevoComprobanteDesdeRevisionV2 } from '../src/services/adaptadorRevisionV2Comprobante.js'
import { prepararPrecargaDocumentoComprobante } from '../src/services/precargaDocumentoComprobanteService.js'
import { prepararDatosInicialesNuevoComprobante } from '../src/components/comprobantes/nuevoComprobantePrecarga.js'
import { detalleErrorIngresoDocumento } from '../src/components/documentos/ingresoDocumentoComprasState.js'
import { inicializarActualizacionCosto } from '../src/utils/actualizacionCostoComprobante.js'

// Review V2 confirmado → DTO de hidratación que NuevoComprobante ya consume. Los documentos son los
// que produce el flujo REAL del backend (preparación y confirmación R2, con la IA simulada y contada); el
// DTO se arma con el adaptador V2 sin compatibilidad V1 y se hidrata con el normalizador de
// NuevoComprobante (su lógica no cambia).

const DOCUMENTO = Object.freeze({ id: '88888888-8888-4888-8888-888888888888', estado: 'PENDIENTE' })
const TIPOS_COMPROBANTE = Object.freeze([{ id: 1, descrip_abrev: 'FacCmp_A' }])
const TIPOS_IVA = Object.freeze([{ ivaTiposID: 5, alicuota: 21, descripcion: 'IVA 21%' }])
const PROVEEDOR = Object.freeze({ id: 7, razon_social: 'Proveedor SES', cuit: '30715770810' })
const ficha = (id) => ({
  articulos_id: id, descripcion: `Artículo SES ${id}`, cod_barras: `779${id}`, cod_proveedor: `P-${id}`, cod_ses: String(id),
  pack_cantidad: 1, pack_compra: 1, precio_costo: 500, IvaTiposID: 5, alicuota_iva: 21, es_combustible: false,
  imp_transf_comb: 0, imp_dioxido_carbono: 0, imp_interno_monto: 0,
})
const ARTICULOS_POR_ID = Object.freeze({ 101: ficha(101), 202: ficha(202) })
const tributoCatalogo = (id, nombre) => ({
  tributosSubTablaID: id, tributosTablaID: 1, tributoNombre: nombre, tributoNombreAbrev: nombre.slice(0, 6), tributoAfipId: id, tributoTablaDescripcion: 'Percepciones',
})
const TRIBUTOS = Object.freeze([tributoCatalogo(55, 'Percepción IIBB Buenos Aires'), tributoCatalogo(56, 'Percepción IVA')])
const ROLES = Object.freeze([{ tributosRolesID: 1, nombre: 'Impuesto' }, { tributosRolesID: 2, nombre: 'Percepción' }])
const CATEGORIAS = Object.freeze({ Factura: { filtroTipo: (tipo) => tipo.descrip_abrev.startsWith('FacCmp_') } })
const TIPOS_TODOS = Object.freeze([{ id: 1, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }])
const AHORA = new Date('2026-10-19T12:00:00.000Z')

const parametros = (datos) => ({
  documento: DOCUMENTO, datos, tiposComprobante: TIPOS_COMPROBANTE, tiposIva: TIPOS_IVA, proveedor: PROVEEDOR,
  articulosPorId: ARTICULOS_POR_ID, tributos: [...TRIBUTOS], tributosRoles: [...ROLES], destinosTributarios: null, ahora: AHORA,
})
const dtoDe = (datos) => crearDtoNuevoComprobanteDesdeRevisionV2(parametros(datos))
const hidratar = (dto) => prepararDatosInicialesNuevoComprobante({ datosIniciales: dto, categorias: CATEGORIAS, tiposTodos: TIPOS_TODOS, tiposIva: TIPOS_IVA })
const vigente = (final) => final.interpretacionPieV2.vigente.resultado
const valorDe = (final, etiqueta) => Number(vigente(final).observaciones.find(({ etiquetaImpresa }) => etiquetaImpresa === etiqueta).valorNumerico)
const rechazo = (accion, codigo) => assert.throws(accion, (error) => error instanceof AdaptadorDocumentoComprobanteError && error.codigo === codigo)

test('A. documento V2 confirmado y completo: DTO vigente, sin materialización V1, hidratable por NuevoComprobante', async () => {
  const datos = await factura({ netos: [80750, 20000], percepcion: 1000 })
  const { final, ia } = await confirmarConOperador({ datos })
  assert.equal(ia.llamadas.length, 0)
  assert.equal(Object.hasOwn(final, 'resolucionesPieFactura'), false)
  const dto = dtoDe(final)
  assert.deepEqual(Object.keys(dto), ['origen', 'documentoId', 'tipo', 'proveedor', 'formulario', 'metadataDocumental', 'advertencias'])
  const { formulario } = dto
  assert.deepEqual([formulario.categoria, formulario.tipoId, formulario.proveedorId, formulario.modoIngreso], ['Factura', '1', '7', 'detallado'])
  assert.equal(formulario.items.length, 2)
  assert.deepEqual(formulario.ivaFilas.map(({ alicuota, base_imponible: base, importe_iva: importe, iva_tipo_id: tipo }) => [alicuota, base, importe, tipo]),
    [[21, valorDe(final, 'SUBTOTAL'), valorDe(final, 'IVA 21%'), '5']])
  assert.deepEqual(formulario.tributosAdicionales.map(({ tributoSesId, tributosRolesID, importe }) => [tributoSesId, tributosRolesID, Number(importe)]),
    [[55, 2, valorDe(final, 'PERC IIBB')]])
  assert.equal(formulario.totalManual, valorDe(final, 'TOTAL'))
  assert.deepEqual(formulario.pieFiscalOrigen, { iva: true, icl: false, idc: false, imp_interno: false })
  assert.equal(dto.metadataDocumental.schemaVersion, 'compras_documento_v2')
  assert.equal(dto.metadataDocumental.origenPie, 'PIE_V2_VIGENTE')
  // NuevoComprobante lo hidrata con su normalizador actual.
  const hidratado = hidratar(dto)
  assert.equal(hidratado.items.length, 2)
  assert.equal(hidratado.totalManual, valorDe(final, 'TOTAL'))
})

test('PackCompra por Pie V2: primera vinculación llega pendiente; el confirmado en Review viaja y se hidrata sin pisarse', async () => {
  const datos = await factura({ netos: [80750, 20000], percepcion: 1000 })
  const { final } = await confirmarConOperador({ datos })
  const sinRelacion = (id) => ({ ...ficha(id), relacion_existe: false, pack_compra: null, artic_proveed_id: null })
  const articulos = { 101: sinRelacion(101), 202: sinRelacion(202) }
  const armar = (decision) => crearDtoNuevoComprobanteDesdeRevisionV2({
    ...parametros({
      ...final,
      lineas: final.lineas.map((linea) => (linea.tipoLinea === 'ARTICULO' && decision
        ? { ...linea, actualizacionArticuloProveedor: decision }
        : linea)),
    }),
    articulosPorId: articulos,
  })

  const pendiente = armar(null).formulario.items
  assert.ok(pendiente.length > 0)
  for (const item of pendiente) {
    assert.equal(item.packCompra, null, 'no se atribuye ni se propone un PackCompra')
    assert.equal(item.actualizarPackCompra, false)
  }

  const dto = armar({ actualizarCodigoProveedor: false, usarPackCompra: true, packCompra: '6.000000' })
  for (const item of dto.formulario.items) {
    assert.equal(item.packCompra, 6)
    assert.equal(item.actualizarPackCompra, true)
  }
  const hidratado = hidratar(dto)
  for (const item of hidratado.items) {
    assert.equal(item.packCompra, 6)
    assert.equal(item.actualizarPackCompra, true)
  }
})

test('B. pie V2 confirmado: neto, IVA, percepciones IIBB e IVA y total llegan al DTO aunque la proyección V1 posicional falle', async () => {
  const datos = await factura({ netos: [80750, 20000], percepcion: 1000, percepcionIva: 503.75, proyeccionLegacyExtra: 1503.75 })
  const { final, ia } = await confirmarConOperador({ datos })
  assert.equal(ia.llamadas.length, 0, 'no se llama a la IA')
  assert.equal(vigente(final).compatibilidadV1.materializada, false)
  assert.ok(vigente(final).compatibilidadV1.motivos.some(({ codigo }) => codigo === 'POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA'))
  const { formulario } = dtoDe(final)
  assert.deepEqual(formulario.referenciasEstructurales.map(({ conceptoEstructural, importe }) => [conceptoEstructural, Number(importe)]), [
    ['NETO_GRAVADO', valorDe(final, 'SUBTOTAL')],
    ['IVA_TOTAL', valorDe(final, 'IVA 21%')],
    ['TOTAL_COMPROBANTE', valorDe(final, 'TOTAL')],
  ])
  assert.deepEqual(formulario.ivaFilas.map(({ importe_iva: importe }) => importe), [valorDe(final, 'IVA 21%')])
  assert.deepEqual(formulario.tributosAdicionales.map(({ tributoSesId, importe, tributoNombre }) => [tributoSesId, Number(importe), tributoNombre]).sort(), [
    [55, valorDe(final, 'PERC IIBB'), 'Percepción IIBB Buenos Aires'],
    [56, valorDe(final, 'PERC IVA'), 'Percepción IVA'],
  ])
  assert.equal(formulario.totalManual, valorDe(final, 'TOTAL'))
  // El importe legacy sin correspondencia nunca llega al comprobante.
  assert.equal(JSON.stringify(formulario).includes('1503.75'), false)
  hidratar(dtoDe(final))
})

test('C. artículo repetido: dos renglones del mismo artículo SES llegan separados y Act.Precio queda a decisión del operador', async () => {
  // Mismo artículo facturado en dos renglones con precios distintos (p. ej. bonificación comercial).
  const datos = await factura({ netos: [80750, 20000], percepcion: 1000, preciosLista: [850, 790] })
  const { final } = await confirmarConOperador({ datos, articulos: [101, 101] })
  const { formulario } = dtoDe(final)
  assert.equal(formulario.items.length, 2, 'no se consolidan')
  assert.deepEqual(formulario.items.map(({ hfsql_articulos_id: id }) => id), [101, 101])
  assert.equal(new Set(formulario.items.map(({ _uid }) => _uid)).size, 2)
  const [primero, segundo] = formulario.items
  assert.notEqual(primero.precio_costo, segundo.precio_costo, 'cada renglón conserva su propio precio')
  for (const [item, linea] of [[primero, final.lineas[0]], [segundo, final.lineas[1]]]) {
    assert.equal(item.precio_costo, Number(linea.resolucionEconomica.precioCosto.valorUnitarioSesConfirmado))
    assert.equal(item.cantidad, Number(linea.resolucionCantidad.cantidadSesConfirmada))
    assert.equal(item.ajuste_precision_neto, linea.resolucionEconomica.ajustePrecisionNeto.valorConfirmado)
  }
  assert.deepEqual(formulario.items.map(({ actualizar_costo: marcado }) => marcado), [false, false], 'ninguna línea se elige automáticamente')
  assert.equal(hidratar(dtoDe(final)).items.length, 2)
  // La selección inicial es exactamente la regla vigente de NuevoComprobante (el adaptador no agrega
  // ninguna): con un precio simbólico (≤ 10 % del mayor) sólo el otro renglón es elegible.
  const conSimbolico = await confirmarConOperador({ datos: await factura({ netos: [80750, 20000], percepcion: 1000, preciosLista: [850, 10000] }), articulos: [101, 101] })
  const items = dtoDe(conSimbolico.final).formulario.items
  assert.deepEqual(items.map(({ actualizar_costo: marcado }) => marcado),
    inicializarActualizacionCosto(items.map((item) => ({ ...item, actualizar_costo: false }))).map(({ actualizar_costo: marcado }) => marcado))
})

test('D. perfil compatible: la segunda factura se completa desde el perfil, sin IA, y su DTO lleva sus propios importes', async () => {
  const empresa = crearEmpresa()
  await confirmarConOperador({ empresa, datos: await factura({ netos: [80750, 20000], percepcion: 1000 }) })
  const segunda = await factura({ netos: [96900, 23500], percepcion: 1830.4 })
  const { preparacion, final, ia } = await confirmarConPerfil({ empresa, datos: segunda })
  assert.equal(ia.llamadas.length, 0)
  assert.equal(preparacion.perfil.estado, 'APLICADO')
  assert.ok(vigente(final).observaciones.filter(({ material }) => material).every(({ decision }) => decision.origen === 'PERFIL_LOCAL'))
  const { formulario } = dtoDe(final)
  assert.equal(formulario.totalManual, valorDe(final, 'TOTAL'))
  assert.deepEqual(formulario.tributosAdicionales.map(({ importe }) => Number(importe)), [1830.4])
  assert.deepEqual(formulario.ivaFilas.map(({ base_imponible: base }) => base), [120400])
  hidratar(dtoDe(final))
})

test('E. documento incompleto o sin pie V2 válido: motivos V2 claros, nada se inventa y nunca cae a V1', async () => {
  const datos = await factura({ netos: [80750, 20000], percepcion: 1000 })
  const { final } = await confirmarConOperador({ datos })
  // Vigente alterado (ya no verificado): el adaptador V2 lo rechaza con un motivo propio.
  const alterado = structuredClone(final)
  alterado.interpretacionPieV2.vigente.resultado.verificacionV2.estado = 'CON_PENDIENTES'
  rechazo(() => dtoDe(alterado), 'PIE_V2_NO_CONFIRMADO')
  // Sin pie V2 vigente, el adaptador V2 no adivina.
  const sinPie = structuredClone(final)
  delete sinPie.interpretacionPieV2
  rechazo(() => dtoDe(sinPie), 'PIE_V2_NO_CONFIRMADO')
  // Un tributo global sin resolución local en el catálogo actual: no se inventa un ID.
  rechazo(() => crearDtoNuevoComprobanteDesdeRevisionV2({ ...parametros(final), tributos: [TRIBUTOS[1]] }), 'TRIBUTO_SES_NO_REPRESENTABLE')
  // El adaptador histórico nunca interpreta un documento con pie V2 vigente (ni aunque traiga resoluciones V1).
  const conV1 = { ...structuredClone(final), resolucionesPieFactura: vigente(final).compatibilidadV1.resolucionesPieFactura }
  rechazo(() => crearPrecargaComprobanteDesdeDocumento(parametros(conV1)), 'PIE_V2_REQUIERE_ADAPTADOR_V2')
  // El ingreso explica el motivo y a dónde volver.
  let capturado
  try { dtoDe(alterado) } catch (error) { capturado = error }
  const detalle = detalleErrorIngresoDocumento(capturado)
  assert.equal(detalle.accionRevision, 'Revisar totales del comprobante')
  assert.match(detalle.ayuda, /Totales del comprobante/)
})

test('F. regresión: con la compatibilidad V1 materializable, el DTO V2 es el mismo que producía la precarga vigente', async () => {
  const datos = await factura({ netos: [80750, 20000], percepcion: 1000 })
  const { final } = await confirmarConOperador({ datos })
  assert.equal(vigente(final).compatibilidadV1.materializada, true)
  const v2 = dtoDe(final)
  // La precarga histórica, alimentada con la proyección V1 que antes se persistía.
  const historico = { ...structuredClone(final), resolucionesPieFactura: vigente(final).compatibilidadV1.resolucionesPieFactura }
  delete historico.interpretacionPieV2
  const v1 = crearPrecargaComprobanteDesdeDocumento(parametros(historico))
  const { formulario: a } = v2
  const { formulario: b } = v1
  for (const campo of ['categoria', 'tipoId', 'proveedorId', 'puntoVenta', 'nroComprobante', 'fecha', 'fechaVto', 'periodoFiscal', 'modoIngreso',
    'items', 'ivaFilas', 'pieOtros', 'pieFiscalOrigen', 'totalManual', 'motivo', 'actualizarStock', 'sucursalId', 'depositoId']) {
    assert.deepEqual(a[campo], b[campo], campo)
  }
  const tributo = ({ tributoSesId, tributosSubTablaID, tributosRolesID, rolNombre, importe, tributosTablaID, tributoNombre, representadoEnLineas }) => ({
    tributoSesId, tributosSubTablaID, tributosRolesID, rolNombre, importe: Number(importe), tributosTablaID, tributoNombre, representadoEnLineas,
  })
  assert.deepEqual(a.tributosAdicionales.map(tributo), b.tributosAdicionales.map(tributo))
  const referencia = ({ conceptoEstructural, importe }) => [conceptoEstructural, Number(importe)]
  assert.deepEqual(a.referenciasEstructurales.map(referencia), b.referenciasEstructurales.map(referencia))
  assert.deepEqual(Object.keys(v2.metadataDocumental).filter((clave) => !['origenPie'].includes(clave)), Object.keys(v1.metadataDocumental))
  assert.deepEqual(hidratar(v2).items, hidratar(v1).items)
})

test('el ingreso usa el adaptador V2 para documentos con pie V2 vigente (sin pasar por V1)', async () => {
  const datos = await factura({ netos: [80750, 20000], percepcion: 1000, proyeccionLegacyExtra: 1503.75 })
  const { final } = await confirmarConOperador({ datos })
  const dto = await prepararPrecargaDocumentoComprobante(DOCUMENTO.id, {
    cargarRevision: async () => ({ documento: DOCUMENTO, datos: structuredClone(final) }),
    cargarTiposComprobante: async () => [...TIPOS_COMPROBANTE],
    cargarTiposIva: async () => [...TIPOS_IVA],
    cargarTributos: async () => Object.assign([...TRIBUTOS], { destinosTributarios: null }),
    cargarTributosRoles: async () => [...ROLES],
    cargarProveedorPorId: async () => ({ ...PROVEEDOR }),
    cargarArticuloPorId: async ({ articuloId }) => ficha(articuloId),
    generarUid: (linea) => `uid-${linea.numeroLinea}`,
    obtenerAhora: () => AHORA,
  })
  assert.equal(dto.metadataDocumental.origenPie, 'PIE_V2_VIGENTE')
  assert.equal(dto.formulario.totalManual, valorDe(final, 'TOTAL'))
  const servicio = await readFile(new URL('../src/services/precargaDocumentoComprobanteService.js', import.meta.url), 'utf8')
  assert.match(servicio, /tienePieV2Vigente\(revision\.datos\)\s*\?\s*crearDtoNuevoComprobanteDesdeRevisionV2/)
})

test('evidencia OCR de columnas distinta de la interpretación confirmada (perfil): Review confirma, el DTO se arma y NuevoComprobante hidrata', async () => {
  const empresa = crearEmpresa()
  await confirmarConOperador({ empresa, datos: await factura({ netos: [80750, 20000], percepcion: 1000, ocrDiferente: true }) })
  const segunda = await factura({ netos: [96900, 23500], percepcion: 1830.4, ocrDiferente: true })
  const { final, ia } = await confirmarConPerfil({ empresa, datos: segunda })
  assert.equal(ia.llamadas.length, 0)
  assert.deepEqual(final.estructuraColumnasDetalle, segunda.estructuraColumnasDetalle, 'la evidencia OCR se conserva')
  assert.notDeepEqual(final.estructuraColumnasDetalle.map(({ semantica }) => semantica ?? 'NO_APLICA'),
    final.interpretacionColumnasDetalleConfirmada.columnas.map(({ semantica }) => semantica))
  const dto = dtoDe(final)
  assert.equal(dto.formulario.totalManual, valorDe(final, 'TOTAL'))
  assert.equal(hidratar(dto).items.length, 2)
})
