import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  aplicarPropuestaCantidad,
  aplicarPropuestaEconomia,
  aplicarPropuestaPie,
  claveInsumosEtapa,
  construirPayloadEtapa,
  decisionesColumnasDesdePropuesta,
  motivoEtapaNoDisponible,
  registrarResultadoEtapa,
  resultadoEtapaAplicable,
  resultadoEtapaVigente,
} from '../src/components/documentos/iaEtapasEstado.js'
import { marcarRenglonComoArticulo, marcarRenglonComoConcepto } from '../src/components/documentos/clasificacionRenglonOperador.js'
import { construirIvaConceptosEconomia, crearEstadoRevision } from '../src/components/documentos/revisionDocumentoComprasState.js'
import { interpretarEtapaIA } from '../src/services/documentosComprasService.js'

// IA por etapas de Review V2 — estado, contrato del cliente y render, con RESPUESTAS SIMULADAS.
// No prueban la capacidad de inferencia de la IA.

const DOC = '55555555-5555-4555-8555-555555555555'
const columnas = [
  [1, 'CANT', 'CANTIDAD'], [2, 'DESCRIPCION', 'DESCRIPCION'], [3, 'PRECIO', 'PRECIO_UNITARIO_LISTA'],
  [4, 'IMP INT', 'TRIBUTO_LINEA'], [5, 'IMPORTE', 'NETO_LINEA'],
]
const linea = (numeroLinea, descripcion) => ({
  numeroLinea,
  tipoLinea: 'ARTICULO',
  extraido: {
    descripcion, cantidad: '6', codigoProveedor: null, unidad: null,
    valoresColumnasDetalleObservados: columnas.map(([orden]) => ({ ordenColumna: orden, valorObservado: '1', valorDecimal: '1' })),
    valoresEconomicosObservados: columnas.filter(([orden]) => orden >= 3).map(([orden]) => ({ ordenColumna: orden, valorObservado: '1', valorDecimal: '1' })),
  },
  resolucionArticulo: { estado: 'PENDIENTE', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null },
})
const estadoBase = () => ({
  datosDraft: {
    schemaVersion: 'compras_documento_v2',
    verificacionDocumental: { confirmada: true },
    estructuraColumnasDetalle: columnas.map(([ordenColumna, encabezadoObservado, semantica]) => ({ ordenColumna, encabezadoObservado, semantica })),
    estructuraColumnasEconomicas: columnas.filter(([orden]) => orden >= 3).map(([ordenColumna, encabezadoObservado, semantica]) => ({
      ordenColumna, encabezadoObservado, semantica, clasificacionSemantica: 'DIRECTA', fundamento: null,
    })),
    lineas: [linea(1, 'Producto A'), linea(2, 'Servicio de entrega')],
  },
  proveedor: { seleccionado: { id: 7 }, confirmado: true },
  // Huellas de la evidencia de cada renglón: las emite el backend (GET revision).
  huellasEvidencia: { 1: 'a'.repeat(64), 2: 'b'.repeat(64) },
  lineas: Object.fromEntries([1, 2].map((numero) => [numero, {
    tipoLinea: 'ARTICULO',
    seleccionado: { articuloId: 100 + numero, codigoSes: String(100 + numero), descripcion: `Artículo ${numero}` },
    confirmado: true,
    origenSeleccion: 'BUSQUEDA_MANUAL',
    candidatos: [],
    sugerencia: null,
    maestroArticuloProveedor: { estado: 'CARGADO', articuloId: 100 + numero, packCantidad: '1', packCompra: null, relacionExiste: true, esCombustible: false },
    actualizacionArticuloProveedor: {},
    resolucionCantidad: { estado: 'PROPUESTA', cantidadSesPropuesta: '6.000000', cantidadSesConfirmada: null, origen: 'EVALUADOR', motivo: null },
  }])),
  resolucionCantidadDocumento: null,
  reglasEconomicasProveedor: {},
  reglasEconomicasHistoricas: {},
  reglasEconomicasDocumentales: {},
  reglasEconomicasTransitorias: {},
  reglasEconomicas: {},
  propuestasEconomicas: [],
})
const tributoImpInterno = { destino: 'IMP_INTERNO', magnitud: 'UNITARIO_DOCUMENTAL' }
const decisionesCompletas = Object.fromEntries(columnas.map(([orden, , semantica]) => [orden, {
  semantica, ...(semantica === 'TRIBUTO_LINEA' ? { tributo: tributoImpInterno } : {}),
}]))

test('payload: contexto local, conceptos marcados por el operador y decisiones previas según la etapa', () => {
  const estado = marcarRenglonComoConcepto(estadoBase(), 2)
  const columnasEtapa = construirPayloadEtapa(estado, 'COLUMNAS', {})
  assert.deepEqual(columnasEtapa.articulos, [{ numeroLinea: 1, articuloId: 101, esCombustible: false, packVenta: '1.000000', unidadesPorPresentacion: null }])
  assert.deepEqual(columnasEtapa.clasificacionRenglones, [{ numeroLinea: 2, tipoLinea: 'CONCEPTO', huellaEvidencia: 'b'.repeat(64) }])
  assert.equal(columnasEtapa.columnas, null, 'sin columnas decididas todavía')
  assert.equal(columnasEtapa.cantidad, null)

  const cantidad = construirPayloadEtapa(estado, 'CANTIDAD', decisionesCompletas)
  assert.equal(cantidad.columnas.length, 5)
  assert.deepEqual(cantidad.columnas.find((c) => c.ordenColumna === 4).tributo, tributoImpInterno)

  const conCantidad = { ...estado, resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null, origen: 'OPERADOR' } }
  assert.deepEqual(construirPayloadEtapa(conCantidad, 'ECONOMIA', decisionesCompletas).cantidad, {
    semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null, lineas: [{ numeroLinea: 1, cantidadSes: '6.000000' }],
  })
  assert.equal(construirPayloadEtapa(conCantidad, 'PIE', decisionesCompletas).cantidad.lineas.length, 1)
})

test('payload: normaliza a seis decimales una cantidad confirmada manualmente', () => {
  const estado = estadoBase()
  estado.resolucionCantidadDocumento = {
    version: 2,
    semanticaCantidad: 'UNIDADES',
    ordenColumnaUnidadesPorPresentacion: null,
  }
  estado.lineas[1].resolucionCantidad = {
    estado: 'CONFIRMADA',
    cantidadSesPropuesta: null,
    cantidadSesConfirmada: '16',
    origen: 'OPERADOR',
    motivo: null,
  }

  const payload = construirPayloadEtapa(estado, 'PIE', decisionesCompletas)

  assert.equal(payload.cantidad.lineas[0].cantidadSes, '16.000000')
})

test('requisitos: matching completo y etapas anteriores confirmadas', () => {
  const sinAsociar = estadoBase()
  sinAsociar.lineas[1].confirmado = false
  assert.match(motivoEtapaNoDisponible(sinAsociar, 'COLUMNAS'), /Asociá todos los artículos/)
  const estado = estadoBase()
  assert.equal(motivoEtapaNoDisponible(estado, 'COLUMNAS', {}), null)
  assert.match(motivoEtapaNoDisponible(estado, 'CANTIDAD', { 4: { semantica: 'TRIBUTO_LINEA', tributo: null } }), /columnas/)
  assert.equal(motivoEtapaNoDisponible(estado, 'CANTIDAD', decisionesCompletas), null)
  assert.match(motivoEtapaNoDisponible(estado, 'ECONOMIA', decisionesCompletas), /cantidad/)
})

test('vigencia: si cambia una decisión anterior, la propuesta posterior no puede aplicarse', () => {
  const estado = estadoBase()
  const payload = construirPayloadEtapa(estado, 'CANTIDAD', decisionesCompletas)
  const resultado = { etapa: 'CANTIDAD', estado: 'VERIFICADA', propuesta: { resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null } } }
  const registrado = registrarResultadoEtapa(estado, 'CANTIDAD', resultado, claveInsumosEtapa(DOC, payload))
  assert.equal(resultadoEtapaVigente(registrado, 'CANTIDAD', DOC, decisionesCompletas), true)
  const otraColumna = { ...decisionesCompletas, 3: { semantica: 'NETO_LINEA' } }
  assert.equal(resultadoEtapaVigente(registrado, 'CANTIDAD', DOC, otraColumna), false)
  const otroArticulo = structuredClone(registrado)
  otroArticulo.lineas[1].seleccionado.articuloId = 999
  otroArticulo.lineas[1].maestroArticuloProveedor.articuloId = 999
  assert.equal(resultadoEtapaVigente(otroArticulo, 'CANTIDAD', DOC, decisionesCompletas), false)
  assert.equal(resultadoEtapaAplicable({ resultado: { ...resultado, estado: 'NO_APLICABLE', propuesta: null } }), false)
})

test('aplicar columnas: una decisión ya tomada por el operador no se reemplaza; la contradicción se informa', () => {
  const resultado = { propuesta: { columnas: [
    { ordenColumna: 3, semantica: 'PRECIO_UNITARIO_LISTA', tributo: null },
    { ordenColumna: 4, semantica: 'TRIBUTO_LINEA', tributo: { destino: 'IMP_INTERNO', magnitud: null } },
    { ordenColumna: 5, semantica: 'NETO_LINEA', tributo: null },
  ] } }
  const { aplicar, omitidas } = decisionesColumnasDesdePropuesta(resultado, { 3: { semantica: 'NETO_LINEA' }, 5: { semantica: 'NETO_LINEA' } })
  assert.deepEqual(omitidas, [3])
  assert.deepEqual(aplicar, [
    { ordenColumna: 4, semantica: 'TRIBUTO_LINEA', tributo: null },
    { ordenColumna: 5, semantica: 'NETO_LINEA', tributo: null },
  ], 'la magnitud pendiente no se aplica: el operador la decide')
})

test('aplicar cantidad y economía: elige la semántica propuesta y carga reglas sin pisar decisiones del operador', () => {
  const estado = estadoBase()
  const cantidad = { propuesta: { resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null } } }
  const aplicada = aplicarPropuestaCantidad(estado, cantidad)
  assert.equal(aplicada.omitida, false)
  assert.equal(aplicada.estado.resolucionCantidadDocumento.semanticaCantidad, 'UNIDADES')
  const elegidaOtra = { ...estado, resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: null, origen: 'OPERADOR' } }
  assert.equal(aplicarPropuestaCantidad(elegidaOtra, cantidad).omitida, true)

  const regla = { version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_DOCUMENTAL' }] }
  const economia = { propuesta: { reglasEconomicas: { PRECIO_COSTO: regla, IMP_INTERNO: { version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'UNITARIO_DOCUMENTAL' } }, agrupaciones: null, roles: [] } }
  const { estado: conReglas, omitidas } = aplicarPropuestaEconomia(estado, economia)
  assert.deepEqual(omitidas, [])
  assert.deepEqual(conReglas.reglasEconomicasTransitorias.PRECIO_COSTO, regla)
  assert.deepEqual(conReglas.propuestasEconomicas, [], 'SES recalcula al aplicar')
  const operador = { ...estado, reglasEconomicasTransitorias: { IMP_INTERNO: { version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'TOTAL_LINEA' } } }
  const parcial = aplicarPropuestaEconomia(operador, economia)
  assert.deepEqual(parcial.omitidas, ['IMP_INTERNO'])
  assert.equal(parcial.estado.reglasEconomicasTransitorias.IMP_INTERNO.magnitud, 'TOTAL_LINEA')
})

test('aplicar pie: carga resolución y vínculo como una sola propuesta sin pisar una decisión distinta', () => {
  const estado = estadoBase()
  estado.datosDraft.resolucionesPieFactura = []
  estado.datosDraft.interpretacionPieObservadoConfirmada = null
  const resultado = { propuesta: {
    resolucionesPieFactura: [{
      claveConcepto: 'tributosGlobalesExtraidos:0', conceptoEstructural: null,
      tipoResolucion: 'TRIBUTO_SES', tributoSesId: 6, tributosRolesID: 2,
    }],
    interpretacionPieObservadoConfirmada: { version: 1, conceptos: [{
      orden: 4, etiquetaObservada: 'PERC IVA 5329', clasificacion: 'TRIBUTO',
      conceptoEstructural: null, claveConcepto: 'tributosGlobalesExtraidos:0',
    }] },
  } }
  const aplicado = aplicarPropuestaPie(estado, resultado)
  assert.deepEqual(aplicado.omitidas, [])
  assert.equal(aplicado.estado.datosDraft.resolucionesPieFactura[0].tributoSesId, 6)
  assert.equal(aplicado.estado.datosDraft.interpretacionPieObservadoConfirmada.conceptos[0].orden, 4)

  const decidido = structuredClone(estado)
  decidido.datosDraft.resolucionesPieFactura = [{
    claveConcepto: 'tributosGlobalesExtraidos:0', conceptoEstructural: null,
    tipoResolucion: 'INFORMACION_ADICIONAL', tributoSesId: null, tributosRolesID: null,
  }]
  const preservado = aplicarPropuestaPie(decidido, resultado)
  assert.deepEqual(preservado.omitidas, ['tributosGlobalesExtraidos:0'])
  assert.equal(preservado.estado.datosDraft.resolucionesPieFactura[0].tipoResolucion, 'INFORMACION_ADICIONAL')
})

test('IVA de conceptos: aplicar la propuesta es la decisión del operador; no pisa otra decisión y viaja a SES', () => {
  const estado = { ...estadoBase(), ivaConceptosDecididos: { 3: '10.500000' } }
  const economia = { propuesta: { reglasEconomicas: {}, agrupaciones: null, roles: [], ivaConceptos: [
    { numeroLinea: 2, alicuota: '21.000000' },
    { numeroLinea: 3, alicuota: '21.000000' },
  ] } }
  const { estado: aplicado, omitidas } = aplicarPropuestaEconomia(estado, economia)
  assert.deepEqual(omitidas, ['IVA del renglón 3'])
  assert.deepEqual(aplicado.ivaConceptosDecididos, { 2: '21.000000', 3: '10.500000' })
  assert.deepEqual(construirIvaConceptosEconomia(aplicado), [
    { numeroLinea: 2, alicuota: '21.000000' },
    { numeroLinea: 3, alicuota: '10.500000' },
  ])
  assert.deepEqual(construirIvaConceptosEconomia(estadoBase()), [])
})

test('IVA de conceptos: al reabrir se reconstruye sólo la decisión persistida con origen OPERADOR', () => {
  const datos = structuredClone(estadoBase().datosDraft)
  datos.lineas = [
    { ...datos.lineas[0], tipoLinea: 'CONCEPTO', resolucionEconomica: { iva: { origen: 'OPERADOR', alicuotaConfirmada: '21.000000' } } },
    { ...datos.lineas[1], tipoLinea: 'CONCEPTO', resolucionEconomica: { iva: { origen: 'EVIDENCIA_DOCUMENTAL', alicuotaConfirmada: '10.500000' } } },
  ]
  const estado = crearEstadoRevision({ documento: { id: DOC }, datos, sugerencias: { tipo: null, proveedor: null, lineas: [] }, huellasEvidencia: { 1: 'a'.repeat(64) } })
  assert.deepEqual(estado.ivaConceptosDecididos, { 1: '21.000000' })
  assert.deepEqual(estado.huellasEvidencia, { 1: 'a'.repeat(64) })
})

test('cliente: llama al endpoint de la etapa y valida el contrato', async () => {
  const anterior = globalThis.fetch
  const llamadas = []
  const respuesta = { ok: true, etapa: 'COLUMNAS', estado: 'CON_PENDIENTES', estadoIA: 'PARCIAL', propuesta: { columnas: [] }, calculos: null, explicaciones: [], ambiguedades: [], incoherencias: [], pendientes: [{ codigo: 'X', mensaje: 'y' }], contradicciones: [], metadatos: null }
  globalThis.fetch = async (url, opciones) => {
    llamadas.push([String(url), opciones.method, JSON.parse(opciones.body).etapa])
    return new Response(JSON.stringify(respuesta), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    const resultado = await interpretarEtapaIA(DOC, { etapa: 'COLUMNAS' })
    assert.equal(resultado.estado, 'CON_PENDIENTES')
    assert.ok(llamadas[0][0].endsWith(`/documentos-compras/${DOC}/interpretar-etapa`))
    assert.equal(llamadas[0][1], 'POST')
    globalThis.fetch = async () => new Response(JSON.stringify({ ...respuesta, etapa: 'CANTIDAD' }), { status: 200 })
    await assert.rejects(interpretarEtapaIA(DOC, { etapa: 'COLUMNAS' }), /no es válida/)
  } finally {
    globalThis.fetch = anterior
  }
})

test('render: panel de etapa (botón, explicaciones, contradicciones) y matching con conceptos', async () => {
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
    const { default: Panel } = await servidor.ssrLoadModule('/src/components/documentos/SESEtapaIA.jsx')
    const estado = estadoBase()
    const sinResultado = renderToStaticMarkup(React.createElement(Panel, { etapa: 'COLUMNAS', datos: estado.datosDraft, motivoNoDisponible: null }))
    assert.match(sinResultado, /Interpretar con IA/)
    assert.match(sinResultado, /Qué representa cada columna/)
    const resultado = {
      etapa: 'COLUMNAS', estado: 'CON_PENDIENTES', propuesta: { columnas: [{ ordenColumna: 3, semantica: 'PRECIO_UNITARIO_LISTA', tributo: null }] },
      explicaciones: [{ ordenColumna: 3, texto: 'Precio por unidad impresa.' }],
      ambiguedades: [{ referencia: 3, descripcion: 'Podría incluir impuesto interno.' }],
      incoherencias: [], pendientes: [], contradicciones: [{ codigo: 'CONTRADICE_COLUMNA_CONFIRMADA', mensaje: 'Difiere de lo que confirmaste' }],
    }
    const conResultado = renderToStaticMarkup(React.createElement(Panel, { etapa: 'COLUMNAS', datos: estado.datosDraft, registrado: { resultado }, vigente: false }))
    assert.match(conResultado, /PRECIO/)
    assert.match(conResultado, /Precio por unidad impresa\./)
    assert.match(conResultado, /Podría incluir impuesto interno\./)
    assert.match(conResultado, /Contradice decisiones que ya confirmaste/)
    assert.match(conResultado, /ya no puede aplicarse/)
    assert.match(conResultado, /Volver a interpretar/)
    assert.match(conResultado, /<button[^>]*disabled=""[^>]*>Aplicar propuesta/, 'no vigente: no se aplica')

    const { default: Correspondencia } = await servidor.ssrLoadModule('/src/components/documentos/SESCorrespondenciaArticulosRevision.jsx')
    const marcado = marcarRenglonComoConcepto(estado, 2)
    marcado.lineas[1] = { ...marcado.lineas[1], seleccionado: null, confirmado: false, candidatos: [], solicitado: true, cargando: false, error: '' }
    const html = renderToStaticMarkup(React.createElement(Correspondencia, {
      datos: marcado.datosDraft, lineas: marcado.lineas, proveedorSeleccionado: { id: 7 },
      onReabrirArticulo() {}, onConfirmarArticulo() {}, onSeleccionarArticulo() {}, onAlternarBusquedaManual() {},
      onSeleccionarArticuloManual() {}, onMarcarConcepto() {}, onMarcarArticulo() {}, onActualizarBusqueda() {},
    }))
    assert.match(html, /No es un artículo/)
    assert.match(html, /Concepto \(marcado por vos\)/)
    assert.match(html, /Es un artículo/)
    assert.match(html, /Actualizar búsqueda/)
    assert.match(html, /dalo de alta en WinDev/)

    // Concepto del documento → artículo: el OCR no decide; queda pendiente de asociar y puede volver.
    const props = {
      proveedorSeleccionado: { id: 7 },
      onReabrirArticulo() {}, onConfirmarArticulo() {}, onSeleccionarArticulo() {}, onAlternarBusquedaManual() {},
      onSeleccionarArticuloManual() {}, onMarcarConcepto() {}, onMarcarArticulo() {}, onActualizarBusqueda() {},
    }
    const conConcepto = estadoBase()
    conConcepto.datosDraft.lineas[1] = {
      ...conConcepto.datosDraft.lineas[1],
      tipoLinea: 'CONCEPTO',
      resolucionArticulo: { ...conConcepto.datosDraft.lineas[1].resolucionArticulo, estado: 'NO_APLICA' },
    }
    conConcepto.lineas[2] = { ...conConcepto.lineas[2], tipoLinea: 'CONCEPTO', seleccionado: null, confirmado: true }
    const documentoConcepto = renderToStaticMarkup(React.createElement(Correspondencia, {
      ...props, datos: conConcepto.datosDraft, lineas: conConcepto.lineas,
    }))
    assert.match(documentoConcepto, /Concepto según el documento/)
    assert.match(documentoConcepto, /Es un artículo/)
    const comoArticulo = marcarRenglonComoArticulo(conConcepto, 2)
    assert.equal(comoArticulo.lineas[2].confirmado, false, 'no avanza sin asociar el artículo')
    comoArticulo.lineas[2] = { ...comoArticulo.lineas[2], candidatos: [], solicitado: true, cargando: false, error: '' }
    const htmlArticulo = renderToStaticMarkup(React.createElement(Correspondencia, {
      ...props, datos: comoArticulo.datosDraft, lineas: comoArticulo.lineas,
    }))
    assert.match(htmlArticulo, /El documento lo informó como concepto; lo marcaste como artículo\./)
    assert.match(htmlArticulo, /No es un artículo/)
  } finally {
    await servidor.close()
  }
})

test('blindaje: ninguna inferencia por etapa se inicia automáticamente al entrar al paso', async () => {
  const { readFile } = await import('node:fs/promises')
  const pagina = await readFile(new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url), 'utf8')
  const efectos = [...pagina.matchAll(/useEffect\(\(\) => \{([\s\S]*?)\n {2}\}, \[/g)].map((m) => m[1])
  assert.ok(efectos.length > 0)
  assert.equal(efectos.some((cuerpo) => /interpretarConIA|interpretarEtapaIA/.test(cuerpo)), false)
  assert.equal(pagina.match(/interpretarEtapaIA\(/g)?.length, 1, 'una sola llamada, desde el botón')
})
