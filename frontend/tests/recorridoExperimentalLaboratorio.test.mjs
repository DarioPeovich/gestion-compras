import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { validarEntradaRenglon } from '../../backend/scripts/experimentos/matchingPresentacionesIntegral5.js'
import {
  evaluarTraspasoLaboratorio,
  navegacionNormalPermitida,
  proponerPackUnoEnRelacionesExistentes,
  rutaLaboratorioIa,
  trasladarAlLaboratorio,
} from '../src/components/documentos/recorridoExperimentalLaboratorio.js'
import {
  PASOS_WIZARD_REVISION,
  cambiarPackCompraRevision,
  columnasDetallePuedenAvanzar,
  crearEstadoActualizacionArticuloProveedor,
  pasosWizardRevision,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

// Recorrido experimental Correspondencia → Pack Compra → Laboratorio IA.

// Una columna sin interpretar (IMP INT) deja bloqueado COLUMNAS_DETALLE en el recorrido operativo.
const datosConColumnaPendiente = () => ({
  schemaVersion: 'compras_documento_v2',
  estructuraColumnasDetalle: [
    { ordenColumna: 1, encabezadoObservado: 'Cant', semantica: 'CANTIDAD' },
    { ordenColumna: 2, encabezadoObservado: 'IMP INT', semantica: 'TRIBUTO_LINEA' },
  ],
  estructuraColumnasEconomicas: [],
  lineas: [
    { numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: { descripcion: 'Nafta Super', cantidad: '10' } },
    { numeroLinea: 2, tipoLinea: 'CONCEPTO', extraido: { descripcion: 'Flete' } },
    { numeroLinea: 3, tipoLinea: 'ARTICULO', extraido: { descripcion: 'Gasoil', cantidad: '5' } },
  ],
})

const linea = (articuloId, maestro = {}, decision = crearEstadoActualizacionArticuloProveedor()) => ({
  tipoLinea: 'ARTICULO',
  confirmado: articuloId != null,
  seleccionado: articuloId == null ? null : { articuloId, descripcion: `Art ${articuloId}` },
  origenSeleccion: 'BUSQUEDA_MANUAL',
  maestroArticuloProveedor: { relacionExiste: true, packCompra: null, ...maestro },
  actualizacionArticuloProveedor: decision,
  resolucionCantidad: null,
})

const crearEstado = (lineas) => ({
  datosDraft: datosConColumnaPendiente(),
  reglasEconomicas: {},
  tipo: { confirmado: true, seleccionado: { id: 10, descripAbrev: 'FacCmp_A' } },
  proveedor: { confirmado: true, seleccionado: { id: 149 } },
  lineas,
  resolucionCantidadDocumento: null,
})

test('acceso experimental: con COLUMNAS_DETALLE sin resolver igual se puede llegar a Laboratorio con matching y Pack resueltos', () => {
  const estado = crearEstado({ 1: linea(501, { packCompra: '1.000000' }), 3: linea(502, { packCompra: '6.000000' }) })
  assert.equal(columnasDetallePuedenAvanzar(estado.datosDraft), false, 'el recorrido operativo sigue bloqueado por la columna')
  const traspaso = evaluarTraspasoLaboratorio(estado)
  assert.equal(traspaso.listo, true)
})

test('bloqueo: sin matching confirmado o con Pack Compra pendiente no hay traspaso', () => {
  const sinMatching = crearEstado({ 1: linea(501, { packCompra: '1.000000' }), 3: linea(null, { packCompra: '6.000000' }) })
  const a = evaluarTraspasoLaboratorio(sinMatching)
  assert.equal(a.listo, false)
  assert.match(a.problemas[0], /artículo SES/)

  for (const maestro of [{ packCompra: 0 }, { packCompra: null }, { relacionExiste: false, packCompra: null }]) {
    const pendiente = crearEstado({ 1: linea(501, { packCompra: '1.000000' }), 3: linea(502, maestro) })
    const b = evaluarTraspasoLaboratorio(pendiente)
    assert.equal(b.listo, false)
    assert.match(b.problemas.join(' '), /por Unidades o por Pack/)
    assert.deepEqual(b.decisiones, [])
  }
})

test('conserva la selección por renglón: número de línea, artículo SES, sin conceptos ni correspondencias nuevas', () => {
  const estado = crearEstado({ 1: linea(501, { packCompra: '1.000000' }), 3: linea(502, { packCompra: '12.000000' }) })
  const { decisiones } = evaluarTraspasoLaboratorio(estado)
  assert.deepEqual(decisiones.map(({ numeroLinea, cuerpo }) => [numeroLinea, cuerpo.articuloSesId]), [[1, 501], [3, 502]])
  assert.equal(decisiones.some(({ numeroLinea }) => numeroLinea === 2), false)
})

test('PackCompra = 6 no implica modo documental PACK ni 1 implica UNIDAD: el modo viaja pendiente', () => {
  const estado = crearEstado({ 1: linea(501, { packCompra: '1.000000' }), 3: linea(502, { packCompra: '6.000000' }) })
  const { decisiones } = evaluarTraspasoLaboratorio(estado)
  for (const { cuerpo } of decisiones) {
    assert.equal(cuerpo.confirmado, false)
    assert.equal(cuerpo.modoFacturacion, null)
    assert.equal(cuerpo.unidadesPorPack, null)
    assert.equal(cuerpo.origen, 'REVISION')
  }
  // El Pack Compra confirmado en la Revisión viaja como dato propio, canónico y distinto del modo documental.
  assert.deepEqual(decisiones.map(({ cuerpo }) => cuerpo.packCompraConfirmadoRevision), ['1.000000', '6.000000'])
  // El validador real del Laboratorio acepta cada borrador para su renglón.
  for (const { cuerpo } of decisiones) {
    assert.ok(validarEntradaRenglon(cuerpo, { matching: { articuloSesId: cuerpo.articuloSesId } }).valor)
  }
})

test('artículos repetidos con Pack Compra contradictorio bloquean el traspaso y muestran los renglones', () => {
  const estado = crearEstado({ 1: linea(501, { packCompra: '6.000000' }), 3: linea(501, { packCompra: '12.000000' }) })
  const traspaso = evaluarTraspasoLaboratorio(estado)
  assert.equal(traspaso.listo, false)
  assert.deepEqual(traspaso.decisiones, [])
  assert.match(traspaso.problemas[0], /artículo SES 501.*renglones 1 \(6\), 3 \(12\)/)
  assert.deepEqual(traspaso.conflictosPack, [{ articuloSesId: 501, renglones: [{ numeroLinea: 1, pack: '6.000000' }, { numeroLinea: 3, pack: '12.000000' }] }])
  // Con el mismo valor (aunque con distinta notación) no hay conflicto.
  assert.equal(evaluarTraspasoLaboratorio(crearEstado({ 1: linea(501, { packCompra: '6' }), 3: linea(501, { packCompra: '6.000000' }) })).listo, true)
})

test('transferencia: no escribe nada si hay una presentación CONFIRMADA sin autorización; con autorización la declara', async () => {
  const estado = crearEstado({ 1: linea(501, { packCompra: '1.000000' }), 3: linea(502, { packCompra: '6.000000' }) })
  const { decisiones } = evaluarTraspasoLaboratorio(estado)
  const llamadas = []
  const guardarPresentacion = async (...args) => { llamadas.push(args) }
  const vacio = async () => ({ renglones: [{ numeroLinea: 1, estado: 'PENDIENTE' }] })
  const conConfirmada = async () => ({ renglones: [{ numeroLinea: 3, estado: 'CONFIRMADO' }] })

  const normal = await trasladarAlLaboratorio({ documentoId: 'doc-1', decisiones, guardarPresentacion, obtenerPresentaciones: vacio })
  assert.deepEqual(normal, { enviadas: 2, conflictos: [] })
  assert.deepEqual(llamadas.map(([documentoId, numeroLinea]) => [documentoId, numeroLinea]), [['doc-1', 1], ['doc-1', 3]])
  assert.ok(llamadas.every(([, , cuerpo]) => cuerpo.reemplazarConfirmada === undefined))

  llamadas.length = 0
  const bloqueado = await trasladarAlLaboratorio({ documentoId: 'doc-1', decisiones, guardarPresentacion, obtenerPresentaciones: conConfirmada })
  assert.deepEqual(bloqueado, { enviadas: 0, conflictos: [3] })
  assert.equal(llamadas.length, 0, 'no se escribió ningún renglón')

  const autorizado = await trasladarAlLaboratorio({ documentoId: 'doc-1', decisiones, guardarPresentacion, obtenerPresentaciones: conConfirmada, reemplazar: true })
  assert.equal(autorizado.enviadas, 2)
  assert.ok(llamadas.every(([, , cuerpo]) => cuerpo.reemplazarConfirmada === true))
})

test('transferencia: se detiene en el primer error del servidor', async () => {
  const estado = crearEstado({ 1: linea(501, { packCompra: '1.000000' }), 3: linea(502, { packCompra: '6.000000' }) })
  const { decisiones } = evaluarTraspasoLaboratorio(estado)
  const fallos = []
  await assert.rejects(trasladarAlLaboratorio({
    documentoId: 'doc-1',
    decisiones,
    obtenerPresentaciones: async () => ({ renglones: [] }),
    guardarPresentacion: async (_d, numeroLinea) => { fallos.push(numeroLinea); throw new Error('sin servidor') },
  }), /sin servidor/)
  assert.deepEqual(fallos, [1])
  assert.equal(rutaLaboratorioIa('doc-1'), '/documentos-compras/doc-1/laboratorio-ia')
})

test('aislamiento: el recorrido experimental no habilita «Siguiente» en Pack Compra ni cambia el Wizard operativo', async () => {
  assert.equal(navegacionNormalPermitida({ recorridoExperimental: true, paso: 'PACK_COMPRA_ARTICULOS' }), false)
  assert.equal(navegacionNormalPermitida({ recorridoExperimental: false, paso: 'PACK_COMPRA_ARTICULOS' }), true)
  assert.equal(navegacionNormalPermitida({ recorridoExperimental: true, paso: 'CORRESPONDENCIA_ARTICULOS' }), true)
  const pagina = await readFile(new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url), 'utf8')
  // El guard forma parte de la condición de avance del Wizard (Siguiente y su atajo); la salida de Pack Compra termina el recorrido.
  assert.match(pagina, /const navegacionNormalHabilitada = navegacionNormalPermitida\(\{ recorridoExperimental, paso: pasoWizardActual \}\)/)
  assert.match(pagina, /const avanceBloqueadoDesvio = !navegacionNormalHabilitada ||/)
  assert.match(pagina, /Volver al recorrido normal/)
  assert.match(pagina, /fueraDePackCompra[\s\S]*setRecorridoExperimental\(false\)/)
})

test('Pack 1 editable sólo en relaciones existentes con Pack vacío; sin relación sigue pendiente', () => {
  const estado = crearEstado({
    1: { ...linea(501, { relacionExiste: true, packCompra: 0 }), tipoLinea: 'ARTICULO' },
    3: { ...linea(502, { relacionExiste: false, packCompra: null }), tipoLinea: 'ARTICULO' },
  })
  const propuesto = proponerPackUnoEnRelacionesExistentes(estado)
  assert.equal(propuesto.lineas[1].actualizacionArticuloProveedor.packCompra, '1')
  assert.equal(propuesto.lineas[3].actualizacionArticuloProveedor.usarPackCompra, undefined)
  assert.equal(evaluarTraspasoLaboratorio(propuesto).listo, false, 'el renglón sin relación sigue exigiendo UNIDADES o PACK')
  // Editable: el operador lo corrige a 6.
  const corregido = cambiarPackCompraRevision(propuesto, 1, '6')
  assert.equal(corregido.lineas[1].actualizacionArticuloProveedor.packCompra, '6')
  // El estado original no se muta.
  assert.equal(estado.lineas[1].actualizacionArticuloProveedor.usarPackCompra, undefined)
})

test('sin escrituras en HFSQL ni registro de comprobantes: el módulo sólo usa el guardado inyectado del Laboratorio', async () => {
  const fuente = await readFile(new URL('../src/components/documentos/recorridoExperimentalLaboratorio.js', import.meta.url), 'utf8')
  const importaciones = [...fuente.matchAll(/from '([^']+)'/g)].map(([, ruta]) => ruta)
  assert.deepEqual(importaciones, ['./revisionDocumentoComprasState.js'])
  assert.doesNotMatch(fuente, /fetch|apiClient|articulosService|comprobantesService|actualizarPackCompra|registrar/i)
  const pagina = await readFile(new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url), 'utf8')
  assert.match(pagina, /guardarPresentacionLaboratorio/)
  // El payload de confirmación no conoce el recorrido experimental.
  const estado = await readFile(new URL('../src/components/documentos/revisionDocumentoComprasState.js', import.meta.url), 'utf8')
  assert.doesNotMatch(estado, /recorridoExperimental/)
})

test('el Wizard V2 original conserva su orden y sus pasos', () => {
  assert.deepEqual(PASOS_WIZARD_REVISION.slice(0, 4), ['ENCABEZADO', 'CORRESPONDENCIA_ARTICULOS', 'COLUMNAS_DETALLE', 'PACK_COMPRA_ARTICULOS'])
  assert.ok(pasosWizardRevision(null).includes('COLUMNAS_DETALLE'))
  assert.ok(pasosWizardRevision(null).indexOf('COLUMNAS_DETALLE') < pasosWizardRevision(null).indexOf('PACK_COMPRA_ARTICULOS'))
})

// ───────── Visualización de Pack Compra en el recorrido experimental ─────────
const conVite = async (prueba) => {
  const { fileURLToPath } = await import('node:url')
  const { createServer } = await import('vite')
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
    return await prueba(servidor)
  } finally {
    await servidor.close()
  }
}

test('modo experimental: se muestran los selectores Pack Compra sin semántica documental previa y sin SelectorSemantica', async () => {
  await conVite(async (servidor) => {
    const { default: React } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { default: Wizard } = await servidor.ssrLoadModule('/src/components/documentos/SESComposicionArticulosWizard.jsx')
    const estado = crearEstado({ 1: linea(501, { packCompra: 0 }), 3: linea(502, { packCompra: '6.000000' }) })
    estado.datosDraft.lineas = estado.datosDraft.lineas.map((l) => ({ ...l, extraido: { ...l.extraido } }))
    const vista = (modoExperimental) => renderToStaticMarkup(React.createElement(Wizard, {
      datos: estado.datosDraft, lineas: estado.lineas, resolucionCantidadDocumento: null, modoExperimental,
      onCambiarSemantica() {}, onCambiarPackCompra() {}, onAceptarPresentacionMaestro() {}, onCambiarPresentacion() {}, onConfirmarCantidad() {},
    }))

    const experimental = vista(true)
    assert.equal((experimental.match(/Cómo factura el proveedor este artículo/g) ?? []).length, 2 * 2, 'un selector por artículo (etiqueta y aria-label)')
    assert.match(experimental, /Nafta Super/)
    assert.match(experimental, /Gasoil/)
    assert.doesNotMatch(experimental, /Qué representa la Cantidad impresa/, 'sin SelectorSemantica')
    assert.doesNotMatch(experimental, /SES: <strong>/, 'sin controles de cantidad documental')

    // Modo normal: comportamiento V2 actual; sin semántica elegida no hay lista de artículos y sí el selector de semántica.
    const normal = vista(false)
    assert.match(normal, /Qué representa la Cantidad impresa/)
    assert.doesNotMatch(normal, /Cómo factura el proveedor este artículo/)
    assert.doesNotMatch(normal, /data-pack-compra-experimental/)
  })
})

test('el panel IA de cantidad no aparece en modo experimental y el Wizard recibe la propiedad', async () => {
  const pagina = await readFile(new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url), 'utf8')
  assert.match(pagina, /modoExperimental=\{recorridoExperimental\}/)
  assert.match(pagina, /\{!recorridoExperimental && estado\.resolucionCantidadDocumento\?\.origen !== RESOLUCION_CANTIDAD_ORIGENES\.PERFIL_LOCAL && panelEtapaIA\('CANTIDAD'\)\}/)
})

test('resolver el Pack Compra desde el selector habilita el traspaso sin semántica documental', () => {
  const estado = crearEstado({ 1: linea(501, { packCompra: 0 }), 3: linea(502, { relacionExiste: false, packCompra: null }) })
  assert.equal(estado.resolucionCantidadDocumento, null)
  assert.equal(evaluarTraspasoLaboratorio(estado).listo, false)
  let actual = cambiarPackCompraRevision(estado, 1, '1') // UNIDADES
  assert.equal(evaluarTraspasoLaboratorio(actual).listo, false, 'queda un artículo pendiente')
  actual = cambiarPackCompraRevision(actual, 3, '6') // PACK × 6
  const traspaso = evaluarTraspasoLaboratorio(actual)
  assert.equal(traspaso.listo, true)
  assert.deepEqual(traspaso.decisiones.map(({ cuerpo }) => [cuerpo.packCompraConfirmadoRevision, cuerpo.modoFacturacion]), [['1.000000', null], ['6.000000', null]])
})
