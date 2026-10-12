import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { crearControladorSugerenciaContextual } from '../src/components/documentos/sugerenciaContextualFlujo.js'
import {
  construirPayloadInterpretacionIntegral,
  descartarSugerenciaIntegral,
  puedeAnalizarFacturaIntegral,
  registrarSugerenciaIntegral,
  registrarSugerenciaIntegralVigente,
} from '../src/components/documentos/sugerenciaIntegralEstado.js'
import { resumirSugerenciaIntegral } from '../src/components/documentos/sugerenciaIntegralVista.js'
import {
  sugerirInterpretacionIntegral,
  validarRespuestaSugerenciaIntegral,
} from '../src/services/documentosComprasService.js'

// ETAPA 2 — Interpretación integral en Review (lado frontend): cliente HTTP, controlador, vista y
// acoplamiento de la pantalla. El flujo completo con el backend real está en
// backend/tests/interpretacionIntegralReview.test.mjs.

const DOC = '11111111-1111-4111-8111-111111111111'
const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')

const respuestaIntegral = (extra = {}) => ({
  estado: 'APLICABLE_INTEGRAL',
  aplicable: true,
  requiereOperador: false,
  propuesta: {
    origen: 'IA', confirmada: false, pendientes: [],
    columnasDetalle: [{ ordenColumna: 1, semantica: 'CANTIDAD' }, { ordenColumna: 2, semantica: 'NO_APLICA' }],
    resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
    reglasEconomicas: {
      PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_DOCUMENTAL' }] },
      IMP_INTERNO: { version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'UNITARIO_DOCUMENTAL' },
    },
    lineas: [{ numeroLinea: 1, cantidadSes: '6.000000', presentacion: null }],
    agrupaciones: { version: 1, grupos: [{ articuloNumeroLinea: 1, renglonesAbsorbidos: [{ numeroLinea: 2, rol: 'DESCUENTO_COMERCIAL' }], origen: 'IA', huella: 'h' }] },
    resolucionesPie: [],
  },
  clasificacionRenglones: [
    { numeroLinea: 1, rol: 'ARTICULO', tipoLinea: 'ARTICULO', tipoLineaDocumental: 'ARTICULO', huellaEvidencia: 'a'.repeat(64), articuloAsociado: null },
    { numeroLinea: 2, rol: 'DESCUENTO_COMERCIAL', tipoLinea: 'CONCEPTO', tipoLineaDocumental: 'ARTICULO', huellaEvidencia: 'b'.repeat(64), articuloAsociado: 1 },
  ],
  interpretacionPieObservado: { version: 1, conceptos: [{ orden: 1, etiquetaObservada: 'SUBTOTAL', clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO' }] },
  propuestasEconomicas: [{
    numeroLinea: 1, estado: 'PROPUESTA', motivo: null,
    resolucionEconomica: { precioCosto: { estado: 'PROPUESTA', valorUnitarioSesPropuesto: '1000.000000' } },
  }],
  conciliacionEconomica: { estado: 'CONCILIADA' },
  obligacionesPendientes: [],
  bloqueos: [],
  advertencias: [{ codigo: 'CLASIFICACION_RENGLON_CORREGIDA', mensaje: 'Reclasificado', renglones: [2] }],
  metadatos: { modelo: 'gpt-6-astra', razonamiento: 'xhigh', duracionMs: 3 },
  ...extra,
})

const conFetch = async (fetchImpl, prueba) => {
  const anterior = globalThis.fetch
  globalThis.fetch = fetchImpl
  try { await prueba() } finally { globalThis.fetch = anterior }
}
const respuestaJson = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), {
  status, headers: { 'Content-Type': 'application/json' },
})

test('el cliente envía sólo datos locales, valida el contrato y descarta metadatos del proveedor de IA', async () => {
  const pedidos = []
  const payload = { proveedorId: 7, articulos: [] }
  await conFetch(async (url, opciones) => {
    pedidos.push({ url, metodo: opciones.method, cuerpo: JSON.parse(opciones.body) })
    return respuestaJson({ ok: true, ...respuestaIntegral() })
  }, async () => {
    const sugerencia = await sugerirInterpretacionIntegral(DOC, payload)
    assert.equal(sugerencia.estado, 'APLICABLE_INTEGRAL')
    assert.equal(Object.hasOwn(sugerencia, 'ok'), false)
    assert.equal(Object.hasOwn(sugerencia, 'metadatos'), false)
  })
  assert.equal(pedidos.length, 1, 'una única llamada')
  assert.equal(pedidos[0].url, `http://localhost:3000/api/documentos-compras/${DOC}/sugerir-interpretacion-integral`)
  assert.equal(pedidos[0].metodo, 'POST')
  assert.deepEqual(pedidos[0].cuerpo, payload)
})

test('una respuesta que no cumple el contrato integral se rechaza', async () => {
  assert.equal(validarRespuestaSugerenciaIntegral(respuestaIntegral()), true)
  for (const invalida of [
    respuestaIntegral({ estado: 'OTRO' }),
    respuestaIntegral({ aplicable: 'true' }),
    respuestaIntegral({ bloqueos: [{ codigo: 'X', mensaje: 'x', renglones: [] }] }),
    respuestaIntegral({ requiereOperador: true }),
    respuestaIntegral({ estado: 'PARCIAL' }),
    respuestaIntegral({ estado: 'NO_APLICABLE', aplicable: false }),
    respuestaIntegral({ clasificacionRenglones: [{ numeroLinea: 1, tipoLinea: 'OTRO' }] }),
    { ...respuestaIntegral(), propuesta: { ...respuestaIntegral().propuesta, confirmada: true } },
  ]) {
    assert.equal(validarRespuestaSugerenciaIntegral(invalida), false)
  }
  assert.equal(validarRespuestaSugerenciaIntegral(respuestaIntegral({
    estado: 'NO_APLICABLE', aplicable: false, requiereOperador: true, propuesta: null,
    bloqueos: [{ codigo: 'RESPUESTA_IA_INVALIDA', mensaje: 'x', renglones: [] }],
  })), true)
  await conFetch(async () => respuestaJson({ ok: true, ...respuestaIntegral({ estado: 'OTRO' }) }), async () => {
    await assert.rejects(sugerirInterpretacionIntegral(DOC, {}), /no es válida/)
  })
})

test('el controlador registra sólo APLICABLE_INTEGRAL y muestra PARCIAL o NO_APLICABLE como diagnóstico', async () => {
  for (const [respuesta, registra] of [
    [respuestaIntegral(), true],
    [respuestaIntegral({ estado: 'PARCIAL', aplicable: false, requiereOperador: true }), false],
    [respuestaIntegral({ estado: 'NO_APLICABLE', aplicable: false, propuesta: null }), false],
  ]) {
    const registradas = []
    const cambios = []
    const controlador = crearControladorSugerenciaContextual({
      solicitar: async () => respuesta,
      obtenerClaveVigente: () => 'clave',
      esRegistrable: (r) => r.estado === 'APLICABLE_INTEGRAL' && r.aplicable === true,
      alRegistrar: (r) => registradas.push(r),
      alCambio: (cambio) => cambios.push(cambio),
    })
    await controlador.iniciar()
    assert.equal(registradas.length, registra ? 1 : 0)
    assert.equal(cambios.some((c) => c.diagnostico === respuesta), !registra)
  }
})

test('registrar, descartar o rechazar una propuesta no aplicable no tocan el estado de Review', () => {
  const estado = { datosDraft: { schemaVersion: 'compras_documento_v2', lineas: [] }, lineas: {}, reglasEconomicas: { X: 1 } }
  const copia = structuredClone(estado)
  const registrado = registrarSugerenciaIntegral(estado, respuestaIntegral())
  assert.deepEqual({ ...registrado, sugerenciaIntegral: undefined }, { ...copia, sugerenciaIntegral: undefined })
  assert.deepEqual(descartarSugerenciaIntegral(registrado), copia)
  assert.equal(registrarSugerenciaIntegralVigente(estado, respuestaIntegral({ estado: 'PARCIAL', aplicable: false }), 'x', DOC), estado)
  assert.deepEqual(estado, copia)
})

test('el análisis requiere verificación, proveedor y maestros cargados; el payload no lleva interpretaciones', () => {
  const base = {
    datosDraft: { schemaVersion: 'compras_documento_v2', verificacionDocumental: { confirmada: true }, lineas: [{ numeroLinea: 1, tipoLinea: 'ARTICULO' }] },
    proveedor: { seleccionado: { id: 7 } },
    lineas: {
      1: {
        tipoLinea: 'ARTICULO',
        seleccionado: { articuloId: 101 },
        maestroArticuloProveedor: { estado: 'CARGADO', proveedorId: 7, articuloId: 101, packCantidad: '6', packCompra: '24', relacionExiste: true, esCombustible: false },
        actualizacionArticuloProveedor: {},
      },
    },
  }
  assert.equal(puedeAnalizarFacturaIntegral(base), true)
  assert.deepEqual(construirPayloadInterpretacionIntegral(base), {
    proveedorId: 7,
    articulos: [{ numeroLinea: 1, articuloId: 101, esCombustible: false, packVenta: '6.000000', unidadesPorPresentacion: '24.000000' }],
  })
  assert.equal(puedeAnalizarFacturaIntegral({ ...base, datosDraft: { ...base.datosDraft, verificacionDocumental: { confirmada: false } } }), false)
  const cargando = structuredClone(base)
  cargando.lineas[1].maestroArticuloProveedor.estado = 'CARGANDO'
  assert.equal(puedeAnalizarFacturaIntegral(cargando), false)
})

test('la vista resume sólo decisiones estructuradas y cálculos de SES', () => {
  const datos = {
    estructuraColumnasDetalle: [{ ordenColumna: 1, encabezadoObservado: 'CANT' }, { ordenColumna: 2, encabezadoObservado: 'X' }],
    lineas: [{ numeroLinea: 1, extraido: { descripcion: 'Producto' } }, { numeroLinea: 2, extraido: { descripcion: 'Bonif.' } }],
  }
  const resumen = resumirSugerenciaIntegral({ sugerencia: respuestaIntegral(), datos })
  assert.deepEqual(resumen.renglones.map((r) => [r.numeroLinea, r.rol, r.reclasificado, r.descuentoDe, r.cantidadSes, r.costoUnitarioSes]), [
    [1, 'Artículo', false, null, '6.000000', '1000.000000'],
    [2, 'Descuento comercial', true, 1, null, null],
  ])
  assert.match(resumen.precioCosto, /PRECIO/)
  assert.equal(resumen.impuestosLinea.length, 1)
  assert.deepEqual(resumen.pie, [{ orden: 1, etiqueta: 'SUBTOTAL', decision: 'Neto gravado' }])
  assert.equal(resumen.columnas[1].semantica, 'No participa')
  assert.doesNotMatch(JSON.stringify(resumen), /gpt-6|xhigh|metadatos|razonamiento/)
})

test('Review ofrece la acción integral sólo con su capacidad y nunca la dispara un efecto', async () => {
  const pagina = await leer('../src/components/documentos/RevisionDocumentoComprasPage.jsx')
  assert.match(pagina, /\{iaIntegralHabilitada && \(\s*<SESInterpretacionIntegralIA/)
  assert.match(pagina, /onAnalizar=\{asistenciaIntegral\.analizar\}/)
  assert.doesNotMatch(pagina, /asistenciaIntegral\.analizar\(\)/)
  // La acción de descuentos no convive con la integral; sin ella conserva su comportamiento.
  assert.match(pagina, /iaHabilitada=\{iaDescuentosHabilitada && !iaIntegralHabilitada\}/)
  const servicio = await leer('../src/services/documentosComprasService.js')
  assert.match(servicio, /interpretacionIntegralIA: data\.capacidades\?\.interpretacionIntegralIA === true/)
  const hook = await leer('../src/components/documentos/useSugerenciaIntegral.js')
  assert.equal(hook.match(/sugerirInterpretacionIntegral\(/g)?.length, 1)
  // El controlador compartido hace una única llamada por acción y no reintenta.
  assert.match(hook, /crearControladorSugerenciaContextual\(/)
  assert.doesNotMatch(hook, /setInterval|iniciar\(\)\.catch\(\(\) => \{[^}]*iniciar/)
  const panel = await leer('../src/components/documentos/SESInterpretacionIntegralIA.jsx')
  for (const texto of ['Analizar factura con IA', 'Analizando…', 'Propuesta integral lista', 'Aplicar interpretación', 'Descartar', 'No se modificó la revisión']) {
    assert.ok(panel.includes(texto), texto)
  }
  // Para PARCIAL y NO_APLICABLE no hay botón Aplicar: sólo existe en el bloque de la propuesta lista.
  assert.equal(panel.match(/onClick=\{onAplicar\}/g)?.length, 1)
})
