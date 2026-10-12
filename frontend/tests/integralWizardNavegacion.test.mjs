import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  ACCIONES_INTEGRAL_COLUMNAS,
  MENSAJE_DESVIO_COLUMNAS_PENDIENTES,
  accionIntegralEnColumnas,
  avanceBloqueadoPorDesvio,
  desvioCorrespondenciaVigente,
} from '../src/components/documentos/navegacionIntegralWizard.js'
import {
  DUPLICADO_ESTADOS,
  MAESTRO_ARTICULO_PROVEEDOR_ESTADOS,
  crearEstadoDuplicado,
} from '../src/components/documentos/revisionDocumentoComprasState.js'
import { construirPayloadInterpretacionIntegral } from '../src/components/documentos/sugerenciaIntegralEstado.js'

// MICROCIERRE 4.1 — IA integral accesible desde el Paso 2 (columnas del detalle) sin que el operador
// decida antes las columnas económicas. El flujo con la verificación SES real está en
// backend/tests/integralWizardColumnas.test.mjs.

const congelar = (valor) => {
  if (valor && typeof valor === 'object') {
    Object.values(valor).forEach(congelar)
    Object.freeze(valor)
  }
  return valor
}
const lineaArticulo = (numeroLinea, articuloId) => ({
  tipoLinea: 'ARTICULO',
  seleccionado: articuloId == null ? null : { articuloId, codigoSes: String(articuloId), descripcion: `A${articuloId}` },
  confirmado: articuloId != null,
  origenSeleccion: articuloId == null ? null : 'BUSQUEDA_MANUAL',
  maestroArticuloProveedor: articuloId == null ? { estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.IDLE }
    : { estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO, proveedorId: 7, articuloId, packCantidad: '1', packCompra: null, relacionExiste: false, esCombustible: true },
  numeroLinea,
})
const estadoBase = ({ articulo = 104, verificada = true, tipo = true, proveedor = true } = {}) => congelar({
  datosDraft: {
    schemaVersion: 'compras_documento_v2',
    verificacionDocumental: { confirmada: verificada },
    lineas: [{ numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: {}, resolucionArticulo: { estado: 'PENDIENTE' } }],
  },
  tipo: { seleccionado: { id: 1, descripAbrev: 'FacCmp_A' }, confirmado: tipo },
  proveedor: { seleccionado: { id: 7 }, confirmado: proveedor },
  lineas: { 1: lineaArticulo(1, articulo) },
})
const SIN_DUPLICADO = crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO)

test('paso 2: con matching completo e IA habilitada se ofrece analizar sin decidir columnas', () => {
  assert.equal(accionIntegralEnColumnas({ iaIntegralHabilitada: true, estado: estadoBase(), duplicado: SIN_DUPLICADO }), ACCIONES_INTEGRAL_COLUMNAS.ANALIZAR)
})

test('paso 2: con matching incompleto no se analiza; se ofrece asociar artículos', () => {
  const estado = estadoBase({ articulo: null })
  assert.equal(accionIntegralEnColumnas({ iaIntegralHabilitada: true, estado, duplicado: SIN_DUPLICADO }), ACCIONES_INTEGRAL_COLUMNAS.ASOCIAR_ARTICULOS)
})

test('sin IA integral o sin encabezado resuelto no hay acción ni navegación especial', () => {
  const casos = [
    { iaIntegralHabilitada: false, estado: estadoBase(), duplicado: SIN_DUPLICADO },
    { iaIntegralHabilitada: undefined, estado: estadoBase(), duplicado: SIN_DUPLICADO },
    { iaIntegralHabilitada: true, estado: estadoBase({ verificada: false }), duplicado: SIN_DUPLICADO },
    { iaIntegralHabilitada: true, estado: estadoBase({ tipo: false }), duplicado: SIN_DUPLICADO },
    { iaIntegralHabilitada: true, estado: estadoBase({ proveedor: false }), duplicado: SIN_DUPLICADO },
    { iaIntegralHabilitada: true, estado: estadoBase(), duplicado: crearEstadoDuplicado() },
    { iaIntegralHabilitada: true, estado: estadoBase(), duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.DUPLICADO) },
  ]
  for (const caso of casos) assert.equal(accionIntegralEnColumnas(caso), null, JSON.stringify({ ...caso, estado: undefined }))
  // Sin desvío (IA deshabilitada nunca lo activa) Correspondencia no cambia su gate.
  assert.equal(avanceBloqueadoPorDesvio({ pasoActual: 'CORRESPONDENCIA_ARTICULOS', desvio: false, columnasResueltas: false }), false)
})

test('el desvío es transitorio: no cambia el estado de Review ni el payload integral', () => {
  const estado = estadoBase()
  const antes = JSON.stringify(estado)
  const payload = JSON.stringify(construirPayloadInterpretacionIntegral(estado))
  accionIntegralEnColumnas({ iaIntegralHabilitada: true, estado, duplicado: SIN_DUPLICADO })
  desvioCorrespondenciaVigente({ desvio: true, columnasResueltas: false })
  avanceBloqueadoPorDesvio({ pasoActual: 'CORRESPONDENCIA_ARTICULOS', desvio: true, columnasResueltas: false })
  assert.equal(JSON.stringify(estado), antes)
  assert.equal(JSON.stringify(construirPayloadInterpretacionIntegral(estado)), payload)
  assert.equal(Object.hasOwn(estado.datosDraft, 'interpretacionColumnasDetalleConfirmada'), false)
})

test('con el desvío vigente Correspondencia no avanza mientras las columnas sigan pendientes', () => {
  assert.equal(avanceBloqueadoPorDesvio({ pasoActual: 'CORRESPONDENCIA_ARTICULOS', desvio: true, columnasResueltas: false }), true)
  assert.equal(avanceBloqueadoPorDesvio({ pasoActual: 'CORRESPONDENCIA_ARTICULOS', desvio: true, columnasResueltas: true }), false, 'aplicada la propuesta, rigen los gates normales')
  assert.equal(avanceBloqueadoPorDesvio({ pasoActual: 'COLUMNAS_DETALLE', desvio: true, columnasResueltas: false }), false)
  assert.equal(desvioCorrespondenciaVigente({ desvio: true, columnasResueltas: true }), false)
  assert.match(MENSAJE_DESVIO_COLUMNAS_PENDIENTES, /columnas del detalle siguen pendientes/)
})

test('cableado: la acción integral del Paso 2 es navegación y el gate de columnas no se relaja', async () => {
  const leer = (ruta) => readFile(new URL(`../src/components/documentos/${ruta}`, import.meta.url), 'utf8')
  const pagina = await leer('RevisionDocumentoComprasPage.jsx')
  // Estado transitorio de página, inicial en false y reiniciado al recargar la revisión.
  assert.match(pagina, /const \[desvioCorrespondenciaIntegral, setDesvioCorrespondenciaIntegral\] = useState\(false\)/)
  assert.match(pagina, /setDocumento\(resultado\.documento\)\s*\n\s*setDesvioCorrespondenciaIntegral\(false\)/)
  // Ir a asociar artículos sólo navega: no toca el estado de Review.
  assert.match(pagina, /const asociarArticulosParaIntegral = \(\) => \{\s*setDesvioCorrespondenciaIntegral\(true\)\s*cambiarPasoWizard\('CORRESPONDENCIA_ARTICULOS'\)\s*\}/)
  assert.doesNotMatch(pagina, /setEstado\([^)]*desvio/i)
  // El Paso 2 ofrece el panel integral o la acción de asociar, según el matching.
  assert.match(pagina, /accionIntegralColumnas === ACCIONES_INTEGRAL_COLUMNAS\.ANALIZAR && panelInterpretacionIntegral\(true\)/)
  assert.match(pagina, /Asociar artículos antes del análisis con IA/)
  // El gate de columnas sigue siendo el mismo predicado; el desvío sólo agrega un bloqueo.
  assert.match(pagina, /const pasoWizardPuedeAvanzar = !avanceBloqueadoDesvio && \(\s*\(pasoWizardActual !== 'ENCABEZADO' \|\| encabezadoPuedeAvanzar\)\s*&& \(pasoWizardActual !== 'COLUMNAS_DETALLE' \|\| columnasDetallePuedenAvanzarValor\)/)
  // Aplicar una propuesta integral termina el desvío.
  assert.match(pagina, /reglasEconomicas: siguiente\.reglasEconomicas,\s*\}\)\)\s*setDesvioCorrespondenciaIntegral\(false\)/)
  // En Correspondencia el panel integral sigue montado como antes.
  assert.match(pagina, /\{iaIntegralHabilitada && \(\s*<SESInterpretacionIntegralIA/)
  const estadoReview = await leer('revisionDocumentoComprasState.js')
  assert.match(estadoReview, /export const columnasDetallePuedenAvanzar = \(datos, decisiones = \{\}\) => \(\s*preguntasColumnasDetalle\(datos, decisiones\)\.every\(\s*\(pregunta\) => !pregunta\.requiereDecision \|\| pregunta\.resuelta,\s*\)\s*\)/)
})
