import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { crearLaboratorioIaPresentacionesService } from '../../backend/src/services/laboratorioIaPresentacionesService.js'
import { DOCUMENTO_ID, contextoFactura } from '../../backend/tests/helpers/laboratorioIaFactura.mjs'
import { evaluarTraspasoLaboratorio, trasladarAlLaboratorio } from '../src/components/documentos/recorridoExperimentalLaboratorio.js'
import { crearEstadoActualizacionArticuloProveedor } from '../src/components/documentos/revisionDocumentoComprasState.js'
import { aplicarRestauraciones, hidratarCorrecciones, seleccionarRestauraciones } from '../src/components/laboratorioIa/hidratacionMatching.js'
import { articuloEfectivo } from '../src/components/laboratorioIa/laboratorioIaEstado.js'
import { estadoPresentacion, registrosPorLinea } from '../src/components/laboratorioIa/laboratorioIaPresentaciones.js'

// Circuito Lincoln: 11 artículos confirmados en Review con su Pack Compra → traspaso al almacén del laboratorio como
// PENDIENTE → lectura del almacén → hidratación de la sección C. Usa el almacenamiento real (servicio de presentaciones sobre
// un directorio temporal) y las funciones reales de traspaso e hidratación; sin red, sin HFSQL y sin IA.

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const LINEAS = Array.from({ length: 11 }, (_, i) => i + 1)
const articuloDe = (numeroLinea) => 9000 + numeroLinea
const packDe = (numeroLinea) => (numeroLinea % 2 === 0 ? '6.000000' : '1.000000')

// Documento del laboratorio con 11 renglones de artículo SIN asociación productiva (el matching vive sólo en Review).
const contextoLincoln = ({ articuloProductivo = {}, evidenciaAlterada = false } = {}) => {
  const base = contextoFactura()
  const molde = base.evidencia.renglones.find((r) => r.numeroLinea === 2)
  base.evidencia.renglones = LINEAS.map((numeroLinea) => ({
    ...structuredClone(molde), numeroLinea, descripcionImpresa: `ARTICULO ${numeroLinea}`,
    cantidadImpresa: evidenciaAlterada && numeroLinea === 1 ? '999' : molde.cantidadImpresa,
  }))
  base.matching = LINEAS.map((numeroLinea) => ({
    numeroLinea,
    tipoLinea: 'ARTICULO',
    descripcion: `ARTICULO ${numeroLinea}`,
    codigoProveedor: `C${numeroLinea}`,
    unidad: null,
    cantidad: molde.cantidadImpresa,
    resolucionArticulo: articuloProductivo[numeroLinea] == null
      ? { estado: 'PENDIENTE', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null }
      : { estado: 'RESUELTO', articuloId: articuloProductivo[numeroLinea], codigoSes: String(articuloProductivo[numeroLinea]), descripcionSes: 'PRODUCTIVO', esCombustible: false, origenMatch: 'SELECCION_OPERADOR' },
  }))
  return base
}

const crearServicio = ({ dir, contexto = contextoLincoln }) => crearLaboratorioIaPresentacionesService({
  contextoService: { obtenerContexto: async () => contexto() },
  obtenerDirectorio: () => dir,
  ahora: () => new Date('2026-11-10T12:00:00.000Z'),
})
const api = (servicio) => ({
  guardar: (documentoId, numeroLinea, cuerpo) => servicio.guardar({ db: {}, id: documentoId, empresaId: EMPRESA, numeroLinea, cuerpo }),
  obtener: (documentoId) => servicio.obtener({ db: {}, id: documentoId, empresaId: EMPRESA }),
})

// Estado de Review con los 11 artículos confirmados y su Pack Compra operativo.
const estadoReview = () => ({
  datosDraft: {
    schemaVersion: 'compras_documento_v2',
    lineas: LINEAS.map((numeroLinea) => ({ numeroLinea, tipoLinea: 'ARTICULO', extraido: { descripcion: `ARTICULO ${numeroLinea}` } })),
  },
  tipo: { confirmado: true, seleccionado: { id: 10, descripAbrev: 'FacCmp_A' } },
  proveedor: { confirmado: true, seleccionado: { id: 149 } },
  lineas: Object.fromEntries(LINEAS.map((numeroLinea) => [numeroLinea, {
    tipoLinea: 'ARTICULO',
    confirmado: true,
    seleccionado: { articuloId: articuloDe(numeroLinea), descripcion: `Art ${numeroLinea}` },
    origenSeleccion: 'BUSQUEDA_MANUAL',
    maestroArticuloProveedor: { relacionExiste: true, packCompra: packDe(numeroLinea) },
    actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
  }])),
  resolucionCantidadDocumento: null,
})

const fichas = Object.fromEntries(LINEAS.map((n) => [articuloDe(n), { articulos_id: articuloDe(n), descripcion: `SES ${articuloDe(n)}`, cod_ses: String(articuloDe(n)) }]))
const buscarPorId = async (articuloId) => ({ data: fichas[articuloId] == null ? [] : [fichas[articuloId]] })

const hidratar = async (servicio, contexto) => {
  const guardadas = await api(servicio).obtener(DOCUMENTO_ID)
  const registros = registrosPorLinea(guardadas.renglones)
  const { restauradas, omitidos } = await hidratarCorrecciones({ matching: contexto.matching, registros, buscarPorId, proveedorId: 7 })
  const correcciones = aplicarRestauraciones({}, restauradas)
  return { registros, restauradas, omitidos, correcciones }
}

test('circuito Lincoln: 11 artículos asociados y 0 presentaciones documentales confirmadas tras el traspaso', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lab-ia-puente-hidratacion-'))
  const servicio = crearServicio({ dir })
  const traspaso = evaluarTraspasoLaboratorio(estadoReview())
  assert.equal(traspaso.listo, true)
  assert.equal(traspaso.decisiones.length, 11)

  const { enviadas, conflictos } = await trasladarAlLaboratorio({
    documentoId: DOCUMENTO_ID,
    decisiones: traspaso.decisiones,
    guardarPresentacion: api(servicio).guardar,
    obtenerPresentaciones: api(servicio).obtener,
  })
  assert.deepEqual([enviadas, conflictos], [11, []])

  // Lectura del almacén (nueva instancia: como al reabrir el laboratorio) e hidratación de la sección C.
  const contexto = contextoLincoln()
  const { registros, restauradas, omitidos, correcciones } = await hidratar(crearServicio({ dir }), contexto)
  assert.deepEqual(omitidos, [])
  assert.equal(Object.keys(restauradas).length, 11)
  const asociados = contexto.matching.map((renglon) => articuloEfectivo(renglon, correcciones))
  assert.equal(asociados.filter((articulo) => articulo != null).length, 11, '11 artículos SES asociados en la sección C')
  contexto.matching.forEach((renglon, indice) => assert.equal(asociados[indice].articuloId, articuloDe(renglon.numeroLinea)))

  // Presentaciones documentales: ninguna confirmada, sin modalidad ni unidades inferidas del Pack Compra.
  const estados = contexto.matching.map((renglon) => estadoPresentacion(registros[renglon.numeroLinea], articuloDe(renglon.numeroLinea)))
  assert.equal(estados.filter((e) => e.estado === 'CONFIRMADO').length, 0)
  assert.ok(estados.every((e) => e.estado === 'PENDIENTE' && e.modoFacturacion === null && e.unidadesPorPack === null && e.matchingCorrecto === true))
  assert.ok(Object.values(registros).every((r) => r.estado === 'PENDIENTE' && r.packCompraConfirmadoRevision === packDe(r.numeroLinea)))
})

test('un PENDIENTE sin Pack Compra del traspaso (borrador del laboratorio) no se restaura automáticamente', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lab-ia-puente-hidratacion-'))
  const servicio = crearServicio({ dir })
  await api(servicio).guardar(DOCUMENTO_ID, 1, {
    articuloSesId: articuloDe(1), confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null,
  })
  const { restauradas, omitidos } = await hidratar(servicio, contextoLincoln())
  assert.deepEqual(restauradas, {})
  assert.deepEqual(omitidos, [{ numeroLinea: 1, motivo: 'NO_CONFIRMADA' }])
})

test('un PENDIENTE del traspaso sin matching verificado, con evidencia cambiada o contradictorio con el productivo no se restaura', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lab-ia-puente-hidratacion-'))
  const servicio = crearServicio({ dir })
  const traspaso = evaluarTraspasoLaboratorio(estadoReview())
  await trasladarAlLaboratorio({ documentoId: DOCUMENTO_ID, decisiones: traspaso.decisiones, guardarPresentacion: api(servicio).guardar, obtenerPresentaciones: api(servicio).obtener })
  const guardadas = await api(servicio).obtener(DOCUMENTO_ID)
  const registros = registrosPorLinea(guardadas.renglones)
  const matching = contextoLincoln({ articuloProductivo: { 3: 12345 } }).matching

  // Sin matching verificado.
  const sinVerificar = seleccionarRestauraciones({ matching, registros: { ...registros, 2: { ...registros[2], matchingCorrecto: false } } })
  assert.ok(sinVerificar.omitidos.some(({ numeroLinea, motivo }) => numeroLinea === 2 && motivo === 'MATCHING_NO_CONFIRMADO'))
  // Pack Compra inválido: no cuenta como originado en el traspaso.
  for (const invalido of [undefined, null, '0', '0.000000', '-1', 'abc', 6]) {
    const resultado = seleccionarRestauraciones({ matching, registros: { 4: { ...registros[4], packCompraConfirmadoRevision: invalido } } })
    assert.deepEqual(motivos(resultado), ['4:NO_CONFIRMADA'], String(invalido))
  }
  // Contradice el matching productivo del renglón 3.
  const productivo = seleccionarRestauraciones({ matching, registros })
  assert.ok(productivo.omitidos.some(({ numeroLinea, motivo }) => numeroLinea === 3 && motivo === 'CONFLICTO_MATCHING_PRODUCTIVO'))
  assert.equal(productivo.candidatos.length, 10)
  // La evidencia del renglón 1 cambió desde el traspaso: el servidor informa la vigencia perdida.
  const alterado = await hidratar(crearServicio({ dir, contexto: () => contextoLincoln({ evidenciaAlterada: true }) }), contextoLincoln({ evidenciaAlterada: true }))
  assert.ok(alterado.omitidos.some(({ numeroLinea, motivo }) => numeroLinea === 1 && motivo === 'NO_VIGENTE'))
  assert.equal(Object.keys(alterado.restauradas).length, 10)
})

test('los registros CONFIRMADO conservan su comportamiento anterior (con o sin Pack Compra del traspaso)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lab-ia-puente-hidratacion-'))
  const servicio = crearServicio({ dir })
  await api(servicio).guardar(DOCUMENTO_ID, 1, {
    articuloSesId: articuloDe(1), confirmado: true, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: 6,
  })
  const traspaso = evaluarTraspasoLaboratorio(estadoReview())
  const dos = traspaso.decisiones.find(({ numeroLinea }) => numeroLinea === 2)
  await api(servicio).guardar(DOCUMENTO_ID, 2, dos.cuerpo)
  await api(servicio).guardar(DOCUMENTO_ID, 2, { articuloSesId: articuloDe(2), confirmado: true, matchingCorrecto: true, modoFacturacion: 'UNIDAD', unidadesPorPack: null })

  const { registros, restauradas, omitidos } = await hidratar(servicio, contextoLincoln())
  assert.deepEqual(omitidos, [])
  assert.deepEqual(Object.keys(restauradas).sort(), ['1', '2'])
  assert.equal(estadoPresentacion(registros[1], articuloDe(1)).estado, 'CONFIRMADO')
  assert.equal(estadoPresentacion(registros[2], articuloDe(2)).estado, 'CONFIRMADO')
})

const motivos = (resultado) => resultado.omitidos.map(({ numeroLinea, motivo }) => `${numeroLinea}:${motivo}`)
