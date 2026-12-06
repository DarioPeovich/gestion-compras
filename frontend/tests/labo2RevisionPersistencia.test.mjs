import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'


// Integración operativa de Laboratorio 2: enrutamiento de la bandeja y pantalla de confirmación del Review. Sin red ni IA. La lógica de
// persistencia (payload, reanudación, reconfirmación y registro) se prueba contra los servicios reales en backend/tests/
// laboratorio2RevisionConfirmada.test.mjs.

const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
const ID = '33333333-3333-4333-8333-333333333333'
const base = `/documentos-compras/${ID}`

// La navegación desde la bandeja se prueba en bandejaCircuitoOperativo.test.mjs.

test('Review: tipo, proveedor y total se confirman explícitamente y recién entonces se confirma la interpretación EXPERIMENTAL (sin efectos productivos)', async () => {
  const pantalla = await leer('../src/components/labo2/Labo2ReviewPage.jsx')
  for (const texto of ['Confirmo el tipo de comprobante', 'Confirmo el proveedor', 'Confirmo el total documental']) assert.ok(pantalla.includes(texto), texto)
  assert.match(pantalla, /!confirmacionesCompletas\(confirmaciones\)/, 'el botón exige las tres confirmaciones')
  // El recorrido de Laboratorio 2 termina en la confirmación experimental (archivo del laboratorio): nada productivo ni NuevoComprobante.
  const cuerpo = pantalla.slice(pantalla.indexOf('const confirmarYContinuar'), pantalla.indexOf('const totalDocumento'))
  assert.match(cuerpo, /await confirmarInterpretacionLabo2\(documentoId, estado\.fuente\.ejecucionId/)
  for (const productivo of ['confirmarRevision', 'construirPayloadConfirmacionLabo2', 'navigate(']) assert.ok(!cuerpo.includes(productivo), `la confirmación experimental no usa ${productivo}`)
  assert.match(pantalla, /Confirmar interpretación \(experimental\)/)
  assert.doesNotMatch(pantalla, /Confirmar y continuar a NuevoComprobante|labo-2\/ingreso/, 'no continúa al Ingreso experimental')
  assert.doesNotMatch(pantalla, /const continuar = /, 'no queda un camino que continúe sin confirmar')
  // Reanuda con el proveedor y las decisiones ya confirmadas.
  assert.match(pantalla, /decisionesTributosPersistidas\(leida\.datos\)/)
  assert.match(pantalla, /proveedorPersistido\(leida\.datos\)/)
})

test('Ingreso: sin el estado del Review (recarga o reanudación) recupera proveedor y decisiones persistidas', async () => {
  const pagina = await leer('../src/components/labo2/IngresoLabo2ComprobantePage.jsx')
  assert.match(pagina, /obtenerRevision\(documentoId\)/)
  assert.match(pagina, /decisionesTributosPersistidas\(leida\.datos\)/)
  assert.match(pagina, /decisionesReview != null\) return decisionesReview/, 'el estado del Review tiene prioridad')
})

test('la persistencia no usa el Wizard V2 ni agrega economía: reutiliza confirmar-revision en CONTINGENCIA', async () => {
  const modulo = await leer('../src/components/labo2/revisionLabo2Persistencia.js')
  assert.doesNotMatch(modulo, /revisionDocumentoComprasState|RevisionDocumentoComprasPage|contingenciaRevisionEstado/)
  assert.match(modulo, /salidaRevision: \{ estado: 'CONTINGENCIA', motivosContingencia: \[MOTIVO_REVISION_LABORATORIO_2\] \}/)
  assert.match(modulo, /resolucionCantidad: null/)
  const pantalla = await leer('../src/components/labo2/Labo2ReviewPage.jsx')
  // Sólo lee el documento (reanudación): ya no importa la confirmación productiva común.
  assert.match(pantalla, /import \{ obtenerRevision \} from '\.\.\/\.\.\/services\/documentosComprasService\.js'/)
  assert.doesNotMatch(pantalla, /confirmarRevision/)
})

test('Review: un importe pendiente se clasifica como otro tributo SES o como IVA del comprobante, por decisión explícita del operador', async () => {
  const pantalla = await leer('../src/components/labo2/Labo2ReviewPage.jsx')
  assert.match(pantalla, /IVA del comprobante/)
  assert.match(pantalla, /Otro tributo SES/)
  assert.match(pantalla, /aria-label="Alícuota de IVA del importe del pie"/)
  assert.match(pantalla, /onIva=\{\(clave, alicuota\) => setDecisiones\(\(actual\) => elegirIvaDecision\(actual, clave, alicuota\)\)\}/)
  assert.match(pantalla, /original=\{estado\.dto\}/, 'las decisiones se pueden revisar o deshacer')
  // Ninguna clasificación se toma sola: la alícuota la elige el operador al marcar «IVA del comprobante».
  assert.doesNotMatch(pantalla, /elegirIvaDecision\([^)]*(?:residual|27102)/)
  // La clasificación como IVA tampoco se guarda en el documento: el aviso la incluye.
  assert.match(pantalla, /\.\.\.Object\.keys\(decisiones\.iva \?\? \{\}\)/)
  const ingreso = await leer('../src/components/labo2/IngresoLabo2ComprobantePage.jsx')
  assert.match(ingreso, /aplicarDecisionesReviewLabo2\(estado\.dto, decisiones\)/, 'NuevoComprobante recibe la misma decisión aplicada')
})
