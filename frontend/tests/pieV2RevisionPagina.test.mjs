import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// P7C-1 — integración del pie v2 en la página de Review (pruebas estáticas: el proyecto no tiene
// infraestructura de DOM). El comportamiento del ciclo de vida se prueba en pieV2RevisionCoordinador.

const fuente = (ruta) => readFile(new URL(`../src/components/documentos/${ruta}`, import.meta.url), 'utf8')
const entre = (texto, desde, hasta) => {
  const inicio = texto.indexOf(desde)
  assert.ok(inicio >= 0, `no se encontró: ${desde}`)
  const fin = texto.indexOf(hasta, inicio + desde.length)
  assert.ok(fin > inicio, `no se encontró: ${hasta}`)
  return texto.slice(inicio, fin)
}
const pagina = await fuente('RevisionDocumentoComprasPage.jsx')
const panel = await fuente('SESPieV2Revision.jsx')
const hook = await fuente('usePieV2Revision.js')

test('la preparación se dispara al estar en TOTALES_COMPROBANTE, sólo con la capacidad y el documento v2', () => {
  assert.match(pagina, /const usaPieV2 = estado != null && usaConfirmacionPieV2\(\{ capacidades: capacidadesRevision, datos: estado\.datosDraft \}\)/)
  assert.match(pagina, /usePieV2Revision\(\{\s*documentoId,\s*habilitado: usaPieV2,\s*enPaso: pasoWizardEnCurso === 'TOTALES_COMPROBANTE',/)
  assert.match(hook, /if \(habilitado && enPaso && revision != null\) void coordinador\.asegurarPreparacion\(revision\)/)
  // El servicio de preparación sólo se llama desde el coordinador (vía el hook), nunca desde la página.
  assert.doesNotMatch(pagina, /prepararInterpretacionPieV2/)
})

test('reapertura: cargarRevision reinicia el pie v2 con el estado persistido y las capacidades', () => {
  const carga = entre(pagina, 'const cargarRevision = useCallback(', '}, [documentoId, coordinadorPieV2])')
  assert.match(carga, /setCapacidadesRevision\(resultado\.capacidades\)/)
  assert.match(carga, /coordinadorPieV2\.reiniciar\(resultado\.estadoPieV2\)/)
})

test('«Siguiente» en el paso v2 acepta y reverifica; sólo avanza si queda lista', () => {
  const avance = entre(pagina, 'const avanzarWizard = async () =>', 'const cambiarPasoWizard')
  const rama = entre(avance, "if (usaPieV2 && pasoWizardActual === 'TOTALES_COMPROBANTE') {", 'setPasoWizard(')
  assert.match(rama, /const lista = await coordinadorPieV2\.aceptarYReverificar\(revisionPieV2\.revision, \{\s*alAceptarPrecargas:/)
  assert.match(rama, /if \(!lista\) \{[\s\S]*?return\s*\}/)
})

test('confirmación: en v2 sólo construirPayloadConfirmacionPieV2; el payload v1 queda para el flujo v1', () => {
  const armado = entre(pagina, 'if (usaPieV2) {', '} catch (error) {')
  const [v2, v1] = armado.split('} else {')
  assert.match(v2, /payload = construirPayloadConfirmacionPieV2\(estadoPieV2, \{ revisionActual: revisionPieV2\.revision \}\)/)
  assert.doesNotMatch(v2, /construirPayloadConfirmacion\(/)
  assert.match(v1, /payload = construirPayloadConfirmacion\(\{ documento, estado, duplicado \}\)/)
  assert.match(pagina, /if \(usaPieV2 && error\?\.status === 409\) coordinadorPieV2\.invalidar\(\)/)
})

test('rama v2 del paso: panel consolidado sin etapa IA del pie v1 ni «aplicar propuesta»', () => {
  const rama = entre(pagina, "{pasoWizardActual === 'TOTALES_COMPROBANTE' && usaPieV2 && (", "{pasoWizardActual === 'TOTALES_COMPROBANTE' && !usaPieV2 && (")
  assert.match(rama, /<SESPieV2Revision/)
  assert.match(rama, /onRecargar=\{\(\) => \{ void cargarRevision\(\) \}\}/)
  assert.match(rama, /onRevisarDetalle=\{\(\) => cambiarPasoWizard\('COLUMNAS_DETALLE'\)\}/)
  assert.match(rama, /void coordinadorPieV2\.reintentar\(revisionPieV2\.revision\)/)
  for (const prohibido of [/panelEtapaIA/, /SESEtapaIA/, /SESInterpretacionPieFactura/, /SESConceptosPieObservados/, /Aplicar propuesta/]) {
    assert.doesNotMatch(rama, prohibido)
  }
  // La IA del pie v2 sólo como acción explícita del operador («Interpretar con IA» → CONSULTAR).
  assert.match(rama, /onInterpretarConIA=\{\(\) => \{\s*if \(revisionPieV2\.revision != null\) void coordinadorPieV2\.interpretarConIA\(revisionPieV2\.revision\)/)
  // RESUMEN con los datos del pie v2 (y el bloque v1 cuando no aplica).
  assert.match(pagina, /pieV2=\{usaPieV2 \? resumenPieV2\(estadoPieV2\) : null\}/)
})

test('panel: NO_APLICABLE explica que la IA no se ejecutó y permite volver al detalle', () => {
  assert.match(panel, /El análisis automático todavía no se ejecutó porque hay datos previos para corregir/)
  assert.match(panel, /presentarMotivosNoAplicablePieV2\(preparacion\)/)
  assert.match(panel, /onClick=\{onRevisarDetalle\}[\s\S]*?Volver a Interpretación del detalle/)
})

test('panel: sin JSON, códigos ni acciones de propuesta; reintento sólo ante una falla reintentable con pendientes; recarga ante conflicto', () => {
  for (const prohibido of [/JSON\.stringify/, /Aplicar propuesta/, /\.codigo\b/, /\.motivos\b/, /explicacion/, /aplicacionAutomatica/]) {
    assert.doesNotMatch(panel, prohibido)
  }
  // «Interpretar con IA» existe sólo como botón explícito, cuando el perfil dejó algo sin resolver.
  assert.equal(panel.split('Interpretar con IA</SESButton>').length, 2)
  assert.match(panel, /\{perfil\.puedeInterpretarConIA && \(\s*<SESButton[^>]*onClick=\{onInterpretarConIA\}[^>]*>Interpretar con IA<\/SESButton>/)
  assert.match(panel, /presentarFallaIAPieV2\(preparacion\?\.ia\)/)
  // Con un perfil aplicado, reintentar el análisis es la misma acción explícita (la IA no se consulta sola).
  assert.match(panel, /\{hayPendientes && fallaIA\.reintentable && \(\s*<SESButton[^>]*onClick=\{perfil\.intentado \? onInterpretarConIA : onReintentar\}>Reintentar análisis<\/SESButton>/)
  assert.match(panel, /ESTADOS_PIE_V2_REVIEW\.CONFLICTO_VERSION[\s\S]*?onClick=\{onRecargar\}>Recargar revisión</)
})

test('panel: los pendientes se diferencian visualmente y los resueltos no se marcan como error', () => {
  assert.match(panel, /const enRojo = fila\.pendiente && \(fila\.decision == null \|\| pendienteTributario == null \|\| tributoPorElegir\)/)
  assert.match(panel, /data-pendiente=\{enRojo \? 'true' : 'false'\}/)
  assert.match(panel, /className=\{enRojo \? 'border-l-4 border-red-500 bg-red-50 px-3 py-2' : 'px-3 py-2'\}/)
  // El selector de una fila pendiente arranca vacío: no se preselecciona la propuesta.
  assert.match(panel, /const actual = fila\.pendiente \? null : opcionDeDecisionPieV2\(fila\.decision\)/)
  // El selector de tributo local aparece sólo para resolucionesTributariasPendientes.
  assert.match(panel, /preparacion\?\.resolucionesTributariasPendientes \?\? \[\]/)
  assert.match(panel, /\{pendienteTributario != null && \(\s*<SelectorTributoLocal/)
  assert.doesNotMatch(panel, /seleccionesTributariasSugeridas/)
})

test('P7C-1E: la copia de evidencia persistida se renueva desde el servidor tras verificar y tras confirmar', () => {
  const refresco = entre(pagina, 'const refrescarEvidenciaPersistida = async () => {', 'const actualizarSugerenciaProveedor')
  // Primero se invalida (falla cerrado) y sólo una lectura del servidor la repone.
  assert.match(refresco, /setEstado\(\(actual\) => actualizarEvidenciaPersistidaPieV2\(actual, null\)\)/)
  assert.match(refresco, /const resultado = await obtenerRevision\(documentoId\)/)
  assert.match(refresco, /actualizarEvidenciaPersistidaPieV2\(actual, resultado\.datos\)/)
  // Tras confirmar o reabrir la Verificación Documental (que reescribe la evidencia en el servidor).
  assert.match(pagina, /await confirmarVerificacion\(documentoId, confirmada, correccionesActuales\)[\s\S]{0,400}void refrescarEvidenciaPersistida\(\)/)
  assert.match(pagina, /await confirmarVerificacion\(documentoId, false, null\)\s*void refrescarEvidenciaPersistida\(\)/)
  // Tras confirmar la revisión: los datos devueltos son los persistidos.
  assert.match(pagina, /\.\.\.actualizarEvidenciaPersistidaPieV2\(actual, resultado\.datos\),\s*datosDraft: resultado\.datos,/)
})
