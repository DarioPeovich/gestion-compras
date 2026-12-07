import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  articuloDesdeBusqueda,
  articuloEfectivo,
  corregirMatchingLocal,
  datosMaestrosDesdeFicha,
  descartarCorreccionLocal,
  laboratorioIaHabilitado,
} from '../src/components/laboratorioIa/laboratorioIaEstado.js'
import { DESCONOCIDO, etiquetaComprobante, siNo, valorOVacio } from '../src/components/laboratorioIa/laboratorioIaPresentacion.js'
import { listarDocumentosLaboratorio, obtenerContextoLaboratorio } from '../src/services/laboratorioIaService.js'

// Laboratorio IA (Etapa 1): habilitación, correcciones locales de matching, datos maestros y cliente
// de sólo lectura. Respuestas simuladas.

const DOC = '11111111-1111-4111-8111-111111111111'
const conMatching = { numeroLinea: 1, resolucionArticulo: { estado: 'RESUELTO', articuloId: 501, codigoSes: '501', descripcionSes: 'NAFTA SUPER' } }
const sinMatching = { numeroLinea: 2, resolucionArticulo: { estado: 'PENDIENTE', articuloId: null, codigoSes: null, descripcionSes: null } }

test('habilitación: sólo en desarrollo; en producción ni la bandera explícita lo habilita', () => {
  assert.equal(laboratorioIaHabilitado({ DEV: true }), true)
  assert.equal(laboratorioIaHabilitado({ DEV: false }), false)
  assert.equal(laboratorioIaHabilitado({ DEV: false, VITE_LABORATORIO_IA_HABILITADO: 'true' }), false)
  assert.equal(laboratorioIaHabilitado({ DEV: false, VITE_LABORATORIO_IA_HABILITADO: '1' }), false)
  assert.equal(laboratorioIaHabilitado(undefined), false)
})

test('matching: artículo con y sin asociación en el documento', () => {
  assert.deepEqual(articuloEfectivo(conMatching, {}), { articuloId: 501, codigoSes: '501', descripcionSes: 'NAFTA SUPER', origen: 'DOCUMENTO' })
  assert.equal(articuloEfectivo(sinMatching, {}), null)
})

test('corrección local: reemplaza o asocia sólo en el estado de la pantalla, y se puede deshacer', () => {
  const elegido = articuloDesdeBusqueda({ articulos_id: 777, descripcion: ' GASOIL ', precio_costo: 123 })
  assert.deepEqual(elegido, { articuloId: 777, codigoSes: '777', descripcionSes: 'GASOIL' }, 'sin precio de costo')
  const original = Object.freeze({})
  const corregidas = corregirMatchingLocal(original, 2, elegido)
  assert.deepEqual(original, {}, 'no muta el estado anterior')
  assert.equal(articuloEfectivo(sinMatching, corregidas).origen, 'CORRECCION_LOCAL')
  const reemplazo = corregirMatchingLocal(corregidas, 1, elegido)
  assert.equal(articuloEfectivo(conMatching, reemplazo).articuloId, 777)
  assert.equal(conMatching.resolucionArticulo.articuloId, 501, 'el matching del documento no cambia')
  assert.deepEqual(descartarCorreccionLocal(reemplazo, 1), corregidas)
  assert.equal(articuloDesdeBusqueda({ articulos_id: 'x' }), null)
  assert.equal(corregirMatchingLocal(corregidas, 3, null), corregidas)
})

test('datos maestros: lo que no informa la ficha es desconocido y el costo no se toma', () => {
  const maestro = datosMaestrosDesdeFicha([{
    articulos_id: 501, alicuota_iva: '21.00', es_combustible: true, pack_cantidad: 12, pack_compra: null, relacion_existe: false, precio_costo: 999,
  }])
  assert.deepEqual(maestro, {
    alicuotaIva: '21.00', esCombustible: true, rubro: null, subrubro: null, packVenta: 12, packCompra: null, relacionProveedor: false, codigoProveedor: null,
  })
  assert.doesNotMatch(JSON.stringify(maestro), /999/)
  assert.equal(datosMaestrosDesdeFicha(null), null)
  assert.equal(datosMaestrosDesdeFicha({ alicuota_iva: '10.5' }).esCombustible, null)
  assert.deepEqual([valorOVacio(null), valorOVacio(''), siNo(null), siNo(false)], [DESCONOCIDO, DESCONOCIDO, DESCONOCIDO, 'No'])
  assert.equal(etiquetaComprobante({ categoria: 'FACTURA', letra: 'A', puntoVenta: 12, numero: 34567 }), 'FACTURA A 0012-00034567')
  assert.equal(etiquetaComprobante({}), DESCONOCIDO)
})

test('cliente: sólo GET a los endpoints del laboratorio; 404 del listado = laboratorio deshabilitado', async () => {
  const anterior = globalThis.fetch
  const solicitudes = []
  try {
    globalThis.fetch = async (url, opciones = {}) => {
      solicitudes.push([String(url), opciones.method ?? 'GET'])
      if (String(url).endsWith('/laboratorio-ia/documentos')) return new Response(JSON.stringify({ ok: true, documentos: [{ id: DOC }] }), { status: 200 })
      return new Response(JSON.stringify({ ok: true, documento: { id: DOC }, evidencia: null, ocrV2: false, matching: [] }), { status: 200 })
    }
    assert.deepEqual(await listarDocumentosLaboratorio(), [{ id: DOC }])
    assert.deepEqual(await obtenerContextoLaboratorio(DOC), { documento: { id: DOC }, evidencia: null, ocrV2: false, matching: [] })
    assert.deepEqual(solicitudes.map(([url, metodo]) => [url.replace(/^.*\/api/, ''), metodo]), [
      ['/laboratorio-ia/documentos', 'GET'], [`/laboratorio-ia/documentos/${DOC}/contexto`, 'GET'],
    ])
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, error: 'No encontrado' }), { status: 404 })
    await assert.rejects(listarDocumentosLaboratorio(), /no está habilitado/)
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, error: 'Documento no encontrado' }), { status: 404 })
    await assert.rejects(obtenerContextoLaboratorio(DOC), /Documento no encontrado/)
  } finally {
    globalThis.fetch = anterior
  }
})

test('pantallas: no usan la carga de Review ni servicios de escritura; la bandeja conserva sus acciones', async () => {
  const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
  const [pagina, selector, bandeja] = await Promise.all([
    leer('../src/components/laboratorioIa/LaboratorioIaPage.jsx'),
    leer('../src/components/laboratorioIa/LaboratorioIaSelectorPage.jsx'),
    leer('../src/components/documentos/DocumentosComprasPage.jsx'),
  ])
  for (const fuente of [pagina, selector]) {
    assert.doesNotMatch(fuente, /obtenerRevision|confirmarRevision|RevisionDocumentoComprasPage|subirDocumento|extraerDocumento|eliminarDocumento|interpretarEtapaIA|method:/)
  }
  // El PDF y la búsqueda de artículos reutilizan los lectores existentes.
  assert.match(pagina, /import \{ obtenerPdf \} from '..\/..\/services\/documentosComprasService'/)
  assert.match(pagina, /mostrarCosto=\{false\}/)
  for (const accion of ['Registrar en Compras', 'Completar ingreso', 'Eliminar', 'Ver', 'Subir documento']) assert.match(bandeja, new RegExp(accion))
  assert.match(bandeja, /laboratorioIaHabilitado\(\) && \(/)
  assert.match(bandeja, /listarPendientes\(\)/, 'la bandeja sigue listando sólo pendientes')
})
