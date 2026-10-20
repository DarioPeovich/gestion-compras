import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { validarPreparacionPieV2 } from '../src/services/documentosComprasService.js'
import {
  ESTADOS_PIE_V2_REVIEW,
  MODOS_IA_PIE_V2,
  crearEstadoPieV2,
  editarDecisionPieV2,
  evaluarConfirmacionPieV2,
  iniciarPreparacionPieV2,
  registrarPreparacionPieV2,
  requiereReverificacionPieV2,
  sincronizarInsumosPieV2,
} from '../src/components/documentos/pieV2ReviewState.js'
import { crearCoordinadorPieV2 } from '../src/components/documentos/pieV2RevisionCoordinador.js'
import { calculoPieV2, filasPieV2, perfilPieV2Vista } from '../src/components/documentos/pieV2RevisionVista.js'
import {
  DOCUMENTO_ID_PIE_V2,
  REFERENCIA_PERFIL_PIE_V2,
  escenarioPieV2,
  preparacionConPerfil,
  preparacionSinIA,
} from './helpers/preparacionPieV2Fixtures.mjs'

// Pie aprendido del proveedor en Review (frontend). Las preparaciones son AUTÉNTICAS: las produce el
// dominio real del backend (aprendizaje portable, proyección sobre la evidencia, P1 y proyección pública).

const REVISION = Object.freeze({ updatedAt: '2026-10-18T09:00:00.000Z', datos: { schemaVersion: 'compras_documento_v2' }, proveedorConfirmado: { proveedorId: 7 } })
const conPreparacion = (preparacion, revision = REVISION) => {
  const { estado, secuencia } = iniciarPreparacionPieV2(crearEstadoPieV2(), { revision })
  return registrarPreparacionPieV2(estado, { secuencia, preparacion })
}
const materiales = (preparacion) => preparacion.observaciones.filter(({ material }) => material).map(({ id }) => id)

// ═══ Contrato público (validación estricta) ═══

test('servicio: la preparación v2 con el bloque perfil se acepta; cualquier incoherencia del bloque se rechaza', () => {
  const { entrada, respuesta } = escenarioPieV2(7)
  const preparacion = preparacionConPerfil({ entrada, respuesta })
  assert.equal(validarPreparacionPieV2(preparacion, DOCUMENTO_ID_PIE_V2), true)
  assert.equal(preparacion.version, 'PIE_V2_PREPARACION_2')
  const alterar = (cambio) => { const copia = structuredClone(preparacion); cambio(copia); return validarPreparacionPieV2(copia, DOCUMENTO_ID_PIE_V2) }
  assert.equal(alterar((copia) => { copia.version = 'PIE_V2_PREPARACION_1' }), false, 'versión anterior')
  assert.equal(alterar((copia) => { delete copia.perfil }), false, 'sin bloque perfil')
  assert.equal(alterar((copia) => { copia.perfil.estado = 'APRENDIDO' }), false, 'estado desconocido')
  assert.equal(alterar((copia) => { copia.perfil.extra = true }), false, 'clave extra')
  assert.equal(alterar((copia) => { copia.perfil.aplicadas.pop() }), false, 'aplicadas distintas de las observaciones PERFIL_LOCAL')
  assert.equal(alterar((copia) => { copia.perfil = { ...copia.perfil, estado: 'INCOMPATIBLE', aplicadas: [], referencia: null } }), false, 'incompatible sin referencia')
  assert.equal(alterar((copia) => { copia.perfil.referencia.revision = 0 }), false, 'referencia inválida')
  assert.equal(alterar((copia) => { copia.perfil.sinResolver = [copia.perfil.aplicadas[0]] }), false, 'APLICADO con algo sin resolver')
  assert.equal(alterar((copia) => { copia.observaciones[0].procedencia = 'PERFIL_REMOTO' }), false, 'procedencia desconocida')
  // Sin perfil: el bloque vacío también es exacto.
  const sinPerfil = preparacionSinIA({ entrada })
  assert.deepEqual(sinPerfil.perfil, { estado: 'SIN_PERFIL', referencia: null, aplicadas: [], sinResolver: [], noAplicadas: [] })
  assert.equal(validarPreparacionPieV2(sinPerfil, DOCUMENTO_ID_PIE_V2), true)
})

// ═══ Estado: lo aprendido nunca pasa a ser del operador ═══

test('estado: con el perfil aplicado no hay decisiones del operador; la confirmación envía la referencia y ninguna decisión', () => {
  const { entrada, respuesta } = escenarioPieV2(7)
  const preparacion = preparacionConPerfil({ entrada, respuesta })
  const estado = conPreparacion(preparacion)
  assert.equal(estado.estado, ESTADOS_PIE_V2_REVIEW.LISTA)
  assert.deepEqual(estado.decisiones, {}, 'lo aprendido no se convierte en decisión del operador ni en precarga')
  const evaluacion = evaluarConfirmacionPieV2(estado, { revision: REVISION })
  assert.equal(evaluacion.puede, true, evaluacion.motivo)
  assert.deepEqual(evaluacion.bloque, {
    huellaInsumos: preparacion.huellaInsumos,
    decisiones: [],
    resolucionesTributariasOperador: [],
    perfil: { ...REFERENCIA_PERFIL_PIE_V2 },
  })
})

test('estado: editar una observación aprendida la vuelve del operador y exige reverificar; sin perfil la referencia es null', () => {
  const { entrada, respuesta } = escenarioPieV2(7)
  const preparacion = preparacionConPerfil({ entrada, respuesta })
  const [id] = preparacion.perfil.aplicadas
  const decision = preparacion.observaciones.find((item) => item.id === id).decision
  const editado = editarDecisionPieV2(conPreparacion(preparacion), id, { ...decision })
  assert.equal(editado.decisiones[id].fuente, 'OPERADOR')
  assert.equal(requiereReverificacionPieV2(editado), true)
  assert.equal(evaluarConfirmacionPieV2(editado).puede, false)
  const operador = respuesta.observaciones.map(({ id: idDecision, explicacion: _explicacion, ...resto }) => ({ id: idDecision, decision: resto }))
  const sinPerfil = conPreparacion(preparacionSinIA({ entrada, operador }))
  const visibles = Object.fromEntries(operador.map(({ id: idDecision, decision: valor }) => [idDecision, { fuente: 'OPERADOR', decision: valor }]))
  const evaluacion = evaluarConfirmacionPieV2({ ...sinPerfil, decisiones: visibles, solicitudPreparada: { ...sinPerfil.solicitudPreparada, decisiones: operador } })
  assert.equal(evaluacion.puede, true, evaluacion.motivo)
  assert.equal(evaluacion.bloque.perfil, null)
})

test('estado: aplicación parcial deja pendiente sólo el residuo; cambiar los insumos (otro proveedor) descarta lo aprendido', () => {
  const { entrada, respuesta } = escenarioPieV2(7)
  const completa = preparacionConPerfil({ entrada, respuesta })
  const preparacion = preparacionConPerfil({ entrada, respuesta, olvidar: [completa.perfil.aplicadas[0]] })
  const estado = conPreparacion(preparacion)
  assert.equal(evaluarConfirmacionPieV2(estado).puede, false)
  const pendientes = filasPieV2(estado).filter(({ pendiente }) => pendiente).map(({ id }) => id)
  assert.deepEqual(pendientes, preparacion.perfil.sinResolver)
  // Otro proveedor: otra revisión → la preparación (y con ella lo aprendido) se descarta.
  const otro = sincronizarInsumosPieV2(estado, { ...REVISION, proveedorConfirmado: { proveedorId: 8 } })
  assert.deepEqual([otro.preparacion, otro.estado, otro.decisiones], [null, ESTADOS_PIE_V2_REVIEW.INACTIVA, {}])
})

// ═══ IA sólo explícita ═══

test('IA: la preparación nunca pide CONSULTAR sola; «Interpretar con IA» la pide una vez y deduplica', async () => {
  const { entrada, respuesta } = escenarioPieV2(7)
  const completa = preparacionConPerfil({ entrada, respuesta })
  const parcial = preparacionConPerfil({ entrada, respuesta, olvidar: [completa.perfil.aplicadas[0]], ia: { estado: 'NO_SOLICITADA', codigo: null, modelo: null, duracionMs: null } })
  const solicitudes = []
  const coordinador = crearCoordinadorPieV2({ preparar: async (solicitud) => { solicitudes.push(solicitud); return structuredClone(parcial) } })
  await coordinador.asegurarPreparacion(REVISION)
  await coordinador.asegurarPreparacion(REVISION)
  assert.deepEqual(solicitudes.map(({ ia }) => ia), [MODOS_IA_PIE_V2.SI_CORRESPONDE], 'el backend decide no consultar con un perfil aplicado')
  await coordinador.aceptarYReverificar(REVISION)
  assert.deepEqual(solicitudes.map(({ ia }) => ia), [MODOS_IA_PIE_V2.SI_CORRESPONDE, MODOS_IA_PIE_V2.NO_CONSULTAR], 'Siguiente reverifica sin IA')
  const [a, b] = [coordinador.interpretarConIA(REVISION), coordinador.interpretarConIA(REVISION)]
  assert.equal(a, b, 'misma petición en curso')
  await a
  assert.deepEqual(solicitudes.at(-1).ia, MODOS_IA_PIE_V2.CONSULTAR)
  assert.equal(solicitudes.length, 3)
})

test('IA explícita: sus precargas sólo cubren el residuo, lo aprendido sigue siendo del perfil y al aceptar se confirma con la referencia', () => {
  const { entrada, respuesta } = escenarioPieV2(7)
  const completa = preparacionConPerfil({ entrada, respuesta })
  const olvidada = completa.perfil.aplicadas[0]
  const preparacion = preparacionConPerfil({ entrada, respuesta, olvidar: [olvidada], conIA: true })
  assert.equal(validarPreparacionPieV2(preparacion, DOCUMENTO_ID_PIE_V2), true)
  assert.equal(preparacion.estado, 'PROPUESTA_VERIFICADA')
  assert.deepEqual(preparacion.decisionesPrecargables.map(({ id }) => id), preparacion.perfil.sinResolver)
  for (const observacion of preparacion.observaciones.filter(({ id, material }) => material && !preparacion.perfil.sinResolver.includes(id))) {
    assert.equal(observacion.procedencia, 'PERFIL_LOCAL')
  }
  const estado = conPreparacion(preparacion)
  assert.deepEqual(Object.values(estado.decisiones).map(({ fuente }) => fuente), preparacion.perfil.sinResolver.map(() => 'PRECARGA'))
  const evaluacion = evaluarConfirmacionPieV2(estado)
  assert.equal(evaluacion.puede, true, evaluacion.motivo)
  assert.deepEqual(evaluacion.bloque.decisiones.map(({ id }) => id), preparacion.perfil.sinResolver, 'sólo lo de la IA viaja como aceptado')
  assert.deepEqual(evaluacion.bloque.perfil, { ...REFERENCIA_PERFIL_PIE_V2 })
})

// ═══ Vista: trazabilidad, cálculos y botón de IA ═══

test('vista: «Perfil aprendido» en cada importe, mensaje del paso y cálculos con los importes de esta factura', () => {
  const { entrada, respuesta } = escenarioPieV2(7)
  const preparacion = preparacionConPerfil({ entrada, respuesta })
  const estado = conPreparacion(preparacion)
  for (const fila of filasPieV2(estado).filter(({ material }) => material)) {
    assert.equal(fila.origen, 'Perfil aprendido')
    assert.equal(fila.pendiente, false)
  }
  const vista = perfilPieV2Vista(estado)
  assert.equal(vista.mensaje, 'Interpretación del pie cargada desde el perfil aprendido del proveedor.')
  assert.deepEqual([vista.aplicado, vista.puedeInterpretarConIA, vista.advertencias], [true, false, []])
  const calculo = calculoPieV2(estado)
  assert.equal(calculo.verificado, true)
  const importes = new Set(preparacion.observaciones.map(({ valorNumerico }) => valorNumerico))
  assert.ok(calculo.renglones.length > 0)
  for (const renglon of calculo.renglones.filter(({ origen }) => origen === 'OBSERVACION')) assert.ok(importes.has(renglon.importe), renglon.concepto)
})

test('vista: con residuo muestra los pendientes concretos y ofrece «Interpretar con IA»; sin perfil o ya ejecutada, no', () => {
  const { entrada, respuesta } = escenarioPieV2(7)
  const completa = preparacionConPerfil({ entrada, respuesta })
  const parcial = preparacionConPerfil({ entrada, respuesta, olvidar: [completa.perfil.aplicadas[0]], ia: { estado: 'NO_SOLICITADA', codigo: null, modelo: null, duracionMs: null } })
  const vista = perfilPieV2Vista(conPreparacion(parcial))
  assert.equal(vista.puedeInterpretarConIA, true)
  assert.match(vista.pendiente, /1 importe/)
  assert.equal(perfilPieV2Vista(conPreparacion(preparacionSinIA({ entrada }))).mensaje, null)
  assert.equal(perfilPieV2Vista(conPreparacion(preparacionSinIA({ entrada }))).puedeInterpretarConIA, false)
  assert.ok(materiales(parcial).length > parcial.perfil.sinResolver.length)
})

test('componente y página: mensaje de procedencia, cálculo visible y la IA sólo como acción explícita', async () => {
  const componente = await readFile(new URL('../src/components/documentos/SESPieV2Revision.jsx', import.meta.url), 'utf8')
  assert.match(componente, /perfilPieV2Vista\(estadoPieV2\)/)
  assert.match(componente, /data-procedencia="PERFIL_LOCAL"/)
  assert.match(componente, /calculoPieV2\(estadoPieV2\)/)
  assert.match(componente, /perfil\.puedeInterpretarConIA && \(\s*<SESButton[^>]*onClick=\{onInterpretarConIA\}[^>]*>Interpretar con IA<\/SESButton>/)
  const pagina = await readFile(new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url), 'utf8')
  assert.match(pagina, /onInterpretarConIA=\{\(\) => \{\s*if \(revisionPieV2\.revision != null\) void coordinadorPieV2\.interpretarConIA\(revisionPieV2\.revision\)/)
  assert.equal(pagina.split('coordinadorPieV2.interpretarConIA(').length, 2, 'una única invocación, ligada al botón')
})
