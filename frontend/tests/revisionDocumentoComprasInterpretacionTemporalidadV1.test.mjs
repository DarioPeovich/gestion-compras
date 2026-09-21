import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// Fase 2 / Paso 1: caracteriza —sin depender de en qué componente vive
// físicamente el control— que la semántica de cantidad (UNIDADES/PACK y
// "Recordar para este proveedor") se compone desde RevisionDocumentoComprasPage
// SIN quedar condicionada por revisionPersistida, y que se renderiza antes del
// gate histórico de SESInterpretacionEconomica (que sólo existe después de la
// primera confirmación). Esto protege la regla funcional: el operador debe
// poder resolver UNIDADES/PACK en la primera pasada, antes de que exista
// revisionPersistida === true.
//
// Limitación conocida: no hay infraestructura de render real (React Testing
// Library / jsdom) en este proyecto; se sigue el mismo estilo de
// caracterización por texto fuente que el resto de la suite. Por eso las
// aserciones apuntan a la relación estructural entre el wiring y el gate
// histórico, no a la posición exacta dentro de un componente concreto.

const leerPagina = () => readFile(new URL(
  '../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url,
), 'utf8')

test('Fase 2 / Interpretación: la semántica de cantidad se compone antes del gate histórico revisionPersistida', async () => {
  const pagina = await leerPagina()

  // El wiring sigue existiendo y sigue invocando los mismos handlers de página.
  assert.match(pagina, /onCambiarSemanticaCantidad=\{cambiarSemanticaCantidad\}/)
  assert.match(pagina, /onCambiarRecordarSemanticaCantidad=\{cambiarRecordarSemanticaCantidad\}/)

  // El gate histórico de SESInterpretacionEconomica (sólo existe tras la
  // primera confirmación) debe seguir intacto.
  const gateEconomico = pagina.indexOf(
    "estado.datosDraft.schemaVersion === 'compras_documento_v2' && revisionPersistida && (",
  )
  assert.ok(gateEconomico >= 0, 'se esperaba encontrar el gate histórico de SESInterpretacionEconomica sin modificar')

  // El wiring de semántica de cantidad debe aparecer ANTES de ese gate en el
  // texto de la página: hoy porque vive en SESIdentificacionDocumento
  // (compuesto de entrada, sin gate); tras moverlo, porque debe seguir
  // componiéndose antes de ese mismo punto.
  const wiringSemantica = pagina.indexOf('onCambiarSemanticaCantidad={cambiarSemanticaCantidad}')
  assert.ok(
    wiringSemantica >= 0 && wiringSemantica < gateEconomico,
    'la semántica de cantidad debe componerse antes del gate revisionPersistida de SESInterpretacionEconomica',
  )

  // El componente que hoy recibe ese wiring (o el que lo reciba en el futuro)
  // no debe estar envuelto en un guard "revisionPersistida && (".
  assert.doesNotMatch(
    pagina,
    /revisionPersistida\s*&&\s*\(\s*\n?\s*<SES(IdentificacionDocumento|InterpretacionDocumento)\b/,
  )
})

test('Fase 2 / Paso 4: SESInterpretacionEconomica quedó reubicado dentro del bloque Interpretación, antes de Artículos', async () => {
  // Reorganización puramente estructural (sin tocar el componente, sus props ni su gate):
  // SESInterpretacionDocumento -> SESInterpretacionEconomica -> "Artículos y conceptos".
  const pagina = await leerPagina()
  const posicionInterpretacionDocumento = pagina.indexOf('<SESInterpretacionDocumento')
  const posicionInterpretacionEconomica = pagina.indexOf('<SESInterpretacionEconomica')
  const posicionArticulos = pagina.indexOf('title="Artículos y conceptos"')

  assert.ok(posicionInterpretacionDocumento >= 0)
  assert.ok(posicionInterpretacionEconomica >= 0)
  assert.ok(posicionArticulos >= 0)
  assert.ok(posicionInterpretacionDocumento < posicionInterpretacionEconomica)
  assert.ok(posicionInterpretacionEconomica < posicionArticulos)

  // El gate histórico permanece exactamente igual, sólo cambió su posición en el archivo.
  assert.match(
    pagina,
    /estado\.datosDraft\.schemaVersion === 'compras_documento_v2' && revisionPersistida && \(/,
  )
})
