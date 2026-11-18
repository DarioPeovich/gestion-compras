import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { rutaRegistroDocumento } from '../src/components/labo2/rutaRegistroDocumento.js'

// Integración operativa de Laboratorio 2: enrutamiento de la bandeja y pantalla de confirmación del Review. Sin red ni IA. La lógica de
// persistencia (payload, reanudación, reconfirmación y registro) se prueba contra los servicios reales en backend/tests/
// laboratorio2RevisionConfirmada.test.mjs.

const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
const ID = '33333333-3333-4333-8333-333333333333'
const base = `/documentos-compras/${ID}`

test('bandeja: con Laboratorio 2 habilitado el botón habitual abre el circuito nuevo y no el Wizard V2', () => {
  const habilitado = { laboratorio2Habilitado: true }
  assert.equal(rutaRegistroDocumento({ id: ID, listoParaCompletarEnIngreso: false }, habilitado), `${base}/labo-2`)
  assert.equal(rutaRegistroDocumento({ id: ID }, habilitado), `${base}/labo-2`)
})

test('bandeja: un documento revisado en Laboratorio 2 se reanuda en su Review; una contingencia del Wizard V2 no se redirige', () => {
  const habilitado = { laboratorio2Habilitado: true }
  assert.equal(rutaRegistroDocumento({ id: ID, listoParaCompletarEnIngreso: true, revisadoEnLaboratorio2: true }, habilitado), `${base}/labo-2/review`)
  assert.equal(rutaRegistroDocumento({ id: ID, listoParaCompletarEnIngreso: true, revisadoEnLaboratorio2: false }, habilitado), `${base}/ingresar`)
  assert.equal(rutaRegistroDocumento({ id: ID, listoParaCompletarEnIngreso: true }, habilitado), `${base}/ingresar`)
})

test('bandeja: sin el circuito habilitado rige exactamente el comportamiento anterior', () => {
  assert.equal(rutaRegistroDocumento({ id: ID, listoParaCompletarEnIngreso: false }), `${base}/revisar`)
  assert.equal(rutaRegistroDocumento({ id: ID, listoParaCompletarEnIngreso: true, revisadoEnLaboratorio2: true }, { laboratorio2Habilitado: false }), `${base}/ingresar`)
  assert.equal(rutaRegistroDocumento({ id: ID, listoParaCompletarEnIngreso: true }, { laboratorio2Habilitado: false }), `${base}/ingresar`)
})

test('Review: tipo, proveedor y total se confirman explícitamente y recién entonces se persiste y se continúa', async () => {
  const pantalla = await leer('../src/components/labo2/Labo2ReviewPage.jsx')
  for (const texto of ['Confirmo el tipo de comprobante', 'Confirmo el proveedor', 'Confirmo el total documental']) assert.ok(pantalla.includes(texto), texto)
  assert.match(pantalla, /!confirmacionesCompletas\(confirmaciones\)/, 'el botón exige las tres confirmaciones')
  // Orden: relee el documento, arma el payload, confirma en el servidor y recién después navega.
  const cuerpo = pantalla.slice(pantalla.indexOf('const confirmarYContinuar'))
  assert.ok(cuerpo.indexOf('obtenerRevision(documentoId)') < cuerpo.indexOf('construirPayloadConfirmacionLabo2'))
  assert.ok(cuerpo.indexOf('construirPayloadConfirmacionLabo2') < cuerpo.indexOf('await confirmarRevision(documentoId, payload)'))
  assert.ok(cuerpo.indexOf('await confirmarRevision(documentoId, payload)') < cuerpo.indexOf('navigate('))
  assert.match(pantalla, /Confirmar y continuar a NuevoComprobante/)
  assert.doesNotMatch(pantalla, /const continuar = /, 'no queda un camino que continúe sin persistir')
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
  assert.match(pantalla, /import \{ confirmarRevision, obtenerRevision \} from '\.\.\/\.\.\/services\/documentosComprasService\.js'/)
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
