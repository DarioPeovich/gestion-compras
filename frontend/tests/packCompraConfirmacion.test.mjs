import assert from 'node:assert/strict'
import test from 'node:test'

import {
  construirPayloadContingencia,
  motivoNoPuedeContinuarEnContingencia,
} from '../src/components/documentos/contingenciaRevisionEstado.js'
import {
  DUPLICADO_ESTADOS,
  construirPayloadConfirmacion,
  construirRevisionPreparacionPieV2,
  crearEstadoActualizacionArticuloProveedor,
  crearEstadoDuplicado,
  resolverTotalesEstructuralesClaros,
} from '../src/components/documentos/revisionDocumentoComprasState.js'
import { cargarArticuloConFallbackRelacion } from '../src/services/precargaDocumentoComprobanteService.js'

// PackCompra pendiente (0 / vacío / sin resolver) no puede atravesar ningún camino de confirmación de Review.

const DOCUMENTO = { updatedAt: '2026-10-10T10:00:00.000Z' }
const SIN_DUPLICADO = () => crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO)

const crearDatos = () => resolverTotalesEstructuralesClaros({
  schemaVersion: 'compras_documento_v2',
  verificacionDocumental: { confirmada: true },
  estructuraColumnasDetalle: [
    { ordenColumna: 1, encabezadoObservado: 'Cant', semantica: 'CANTIDAD' },
    { ordenColumna: 2, encabezadoObservado: 'Importe', semantica: 'NETO_LINEA' },
  ],
  estructuraColumnasEconomicas: [],
  conceptosPieObservados: [
    { orden: 1, etiquetaObservada: 'SUBTOTAL', valorObservado: '100.00', valorDecimal: '100.00', semantica: 'NETO_GRAVADO' },
    { orden: 2, etiquetaObservada: 'TOTAL', valorObservado: '121.00', valorDecimal: '121.00', semantica: 'TOTAL_COMPROBANTE' },
  ],
  totalesExtraidos: { netoGravado: '100.00', netoNoGravado: null, exento: null, iva: '21.00', total: '121.00', tributosTotalesExtraidos: [] },
  tributosGlobalesExtraidos: [],
  ivaExtraido: [],
  lineas: [{
    numeroLinea: 1,
    tipoLinea: 'ARTICULO',
    resolucionArticulo: { articuloId: 5072, esCombustible: false },
    extraido: {
      descripcion: 'Aceite 4L',
      cantidad: '1.000',
      valoresColumnasDetalleObservados: [
        { ordenColumna: 1, valorObservado: '1', valorDecimal: '1' },
        { ordenColumna: 2, valorObservado: '100', valorDecimal: '100' },
      ],
      valoresEconomicosObservados: [],
    },
    resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesConfirmada: '1.000000' },
  }],
})

const crearEstado = (maestro = {}, decision = crearEstadoActualizacionArticuloProveedor()) => ({
  datosDraft: crearDatos(),
  reglasEconomicas: {},
  tipo: { confirmado: true, seleccionado: { id: 10, descripAbrev: 'FacCmp_A' } },
  proveedor: { confirmado: true, seleccionado: { id: 149 } },
  lineas: {
    1: {
      tipoLinea: 'ARTICULO',
      confirmado: true,
      seleccionado: { articuloId: 5072, descripcion: 'Aceite 4L' },
      origenSeleccion: 'BUSQUEDA_MANUAL',
      reemplazoMappingAceptado: false,
      maestroArticuloProveedor: { esCombustible: false, relacionExiste: true, packCompra: null, ...maestro },
      actualizacionArticuloProveedor: decision,
      resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesConfirmada: '1.000000' },
    },
  },
  resolucionCantidadDocumento: null,
})

const confirmar = (estado) => construirPayloadConfirmacion({ documento: DOCUMENTO, estado, duplicado: SIN_DUPLICADO() })
const pendiente = /por Unidades o por Pack/

test('constructor común: PackCompra pendiente (0, nulo, sin relación) se rechaza nombrando el artículo', () => {
  for (const maestro of [{ packCompra: 0 }, { packCompra: null }, { packCompra: '' }, { relacionExiste: false, packCompra: null }]) {
    assert.throws(() => confirmar(crearEstado(maestro)), pendiente)
  }
  assert.throws(() => confirmar(crearEstado({ packCompra: 0 })), /Aceite 4L|línea 1/)
})

test('constructor común: PackCompra válido del maestro o decidido por el operador se acepta', () => {
  assert.ok(confirmar(crearEstado({ packCompra: '6.000000' })))
  const decidido = { actualizarCodigoProveedor: false, usarPackCompra: true, packCompra: '1.000000', actualizarPackCompra: true }
  assert.ok(confirmar(crearEstado({ relacionExiste: false, packCompra: null }, decidido)))
  const incompleto = { actualizarCodigoProveedor: false, usarPackCompra: true, packCompra: '', actualizarPackCompra: false }
  assert.throws(() => confirmar(crearEstado({ packCompra: '6.000000' }, incompleto)), pendiente)
})

test('transporte por Pie V2: la preparación y su confirmación comparten la misma precondición', () => {
  assert.throws(
    () => construirRevisionPreparacionPieV2({ documento: DOCUMENTO, estado: crearEstado({ packCompra: 0 }), duplicado: SIN_DUPLICADO() }),
    pendiente,
  )
})

test('CONTINGENCIA: PackCompra pendiente no bloquea la salida ni se inventa un valor (NuevoComprobante lo exige al registrar)', () => {
  const estado = crearEstado({ packCompra: 0 })
  assert.equal(motivoNoPuedeContinuarEnContingencia(estado, SIN_DUPLICADO()), null)
  const payload = construirPayloadContingencia({ documento: DOCUMENTO, estado, duplicado: SIN_DUPLICADO(), motivos: ['DECISION_OPERADOR'] })
  assert.equal(payload.salidaRevision.estado, 'CONTINGENCIA')
  for (const articulo of payload.articulosConfirmados) {
    assert.equal(Object.hasOwn(articulo.actualizacionArticuloProveedor, 'packCompra'), false, 'sin decisión no viaja ningún Pack Compra')
  }
})

test('CONTINGENCIA: PackCompra confirmado se acepta y no se alteran las otras condiciones', () => {
  const estado = crearEstado({ packCompra: '6.000000' })
  assert.equal(motivoNoPuedeContinuarEnContingencia(estado, SIN_DUPLICADO()), null)
  const payload = construirPayloadContingencia({ documento: DOCUMENTO, estado, duplicado: SIN_DUPLICADO(), motivos: ['DECISION_OPERADOR'] })
  assert.equal(payload.salidaRevision.estado, 'CONTINGENCIA')
  // Las otras condiciones siguen aplicando antes que Pack Compra.
  const sinProveedor = crearEstado({ packCompra: 0 })
  sinProveedor.proveedor.confirmado = false
  assert.match(motivoNoPuedeContinuarEnContingencia(sinProveedor, SIN_DUPLICADO()), /Confirmá el tipo de comprobante y el proveedor/)
})

// ───────── Precarga: fallback a la ficha general ─────────
const fichaGeneral = { articulos_id: 5072, descripcion: 'Aceite 4L', pack_compra: 24, cod_proveedor: 'X' }
const respuesta = (data) => ({ ok: true, data })

test('precarga: consulta específica vacía → ficha general con relacion_existe:false y sin PackCompra maestro', async () => {
  const llamadas = []
  const buscarPorId = async (articuloId, proveedorId) => {
    llamadas.push([articuloId, proveedorId])
    return respuesta(proveedorId === 0 ? [fichaGeneral] : [])
  }
  const ficha = await cargarArticuloConFallbackRelacion(buscarPorId, { proveedorId: 20, articuloId: 5072 })
  assert.deepEqual(llamadas, [[5072, 20], [5072, 0]])
  assert.equal(ficha.articulos_id, 5072)
  assert.equal(ficha.relacion_existe, false)
  assert.equal(ficha.pack_compra, null)
  assert.equal(ficha.artic_proveed_id, null)
})

test('precarga: con relación existente no consulta la ficha general y conserva el PackCompra', async () => {
  const llamadas = []
  const buscarPorId = async (articuloId, proveedorId) => {
    llamadas.push(proveedorId)
    return respuesta([{ ...fichaGeneral, pack_compra: 12, relacion_existe: true }])
  }
  const ficha = await cargarArticuloConFallbackRelacion(buscarPorId, { proveedorId: 20, articuloId: 5072 })
  assert.deepEqual(llamadas, [20])
  assert.equal(ficha.pack_compra, 12)
})

test('precarga: un error de red no se trata como relación inexistente (ni específico ni general)', async () => {
  const falla = new Error('Network down')
  await assert.rejects(
    cargarArticuloConFallbackRelacion(async () => { throw falla }, { proveedorId: 20, articuloId: 5072 }),
    /Network down/,
  )
  const llamadas = []
  await assert.rejects(
    cargarArticuloConFallbackRelacion(async (_a, proveedorId) => {
      llamadas.push(proveedorId)
      if (proveedorId === 0) throw falla
      return respuesta([])
    }, { proveedorId: 20, articuloId: 5072 }),
    /Network down/,
  )
  assert.deepEqual(llamadas, [20, 0])
})

test('precarga: sin relación ni ficha general única falla cerrado', async () => {
  await assert.rejects(
    cargarArticuloConFallbackRelacion(async () => respuesta([]), { proveedorId: 20, articuloId: 5072 }),
    /ficha SES del artículo no es única/,
  )
})
