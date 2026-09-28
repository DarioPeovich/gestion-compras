import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  columnasDetallePuedenAvanzar,
  OPCIONES_SEMANTICA_COLUMNA_DETALLE,
  preguntasColumnasDetalle,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const leerComponente = () => readFile(new URL(
  '../src/components/documentos/SESColumnasDetalleRevision.jsx', import.meta.url,
), 'utf8')

const datosConColumnas = (columnas) => ({ estructuraColumnasDetalle: columnas })

const columnaConPropuestaOcr = { ordenColumna: 2, encabezadoObservado: 'IMPORTE', semantica: 'NETO_LINEA' }
const columnaPendiente = { ordenColumna: 9, encabezadoObservado: 'XXXX', semantica: null }

test('1. wiring: la pantalla renderiza la estructura compacta EN COMPROBANTE / INTERPRETACIÓN SES', async () => {
  const componente = await leerComponente()
  assert.match(componente, /¿Me ayudás a interpretar las columnas del detalle del comprobante\?/)
  assert.match(componente, /¿Qué interpretás para:/)
  assert.match(componente, />En comprobante</)
  assert.match(componente, />Interpretación SES</)
  // Compacto tipo tabla/listado: nada de tarjetas grandes por columna.
  assert.doesNotMatch(componente, /¿Qué representa la columna/)
})

test('1c. wiring: el bloque principal queda centrado y acotado en ancho, sin fijar un ancho rígido', async () => {
  const componente = await leerComponente()
  assert.match(componente, /className="mx-auto max-w-\[9[0-9]{2}px\]"/)
})

test('1d. wiring: "Cambiar" tiene una posición horizontal estable (columna propia), sin encabezado nuevo ni columna de negocio', async () => {
  const componente = await leerComponente()
  // Misma plantilla de grilla en el header y en cada fila: una cuarta columna puramente visual.
  assert.equal((componente.match(/grid-cols-\[1fr_1fr_auto_auto\]/g) ?? []).length, 2)
  // El header sigue con sólo dos títulos; ningún "Acción" ni columna de negocio nueva.
  assert.doesNotMatch(componente, />Acción</)
  const inicioHeader = componente.indexOf('<span>En comprobante</span>')
  const finHeader = componente.indexOf('</div>', inicioHeader)
  const header = componente.slice(inicioHeader, finHeader)
  assert.equal((header.match(/<span/g) ?? []).length, 4)
  // La edición inline ahora ocupa las 3 columnas restantes (interpretación + Cambiar + Aceptar).
  assert.match(componente, /className="col-span-3 flex flex-wrap items-center gap-2"/)
})

test('2. las columnas mantienen el orden físico de estructuraColumnasDetalle', () => {
  const columnas = [
    { ordenColumna: 3, encabezadoObservado: 'PRECIO/UNI', semantica: 'PRECIO_UNITARIO_FINAL' },
    { ordenColumna: 1, encabezadoObservado: 'DESCRIPCIÓN', semantica: 'DESCRIPCION' },
    { ordenColumna: 2, encabezadoObservado: 'CANT/UNI', semantica: 'CANTIDAD' },
  ]
  const preguntas = preguntasColumnasDetalle(datosConColumnas(columnas), {})
  assert.deepEqual(preguntas.map((pregunta) => pregunta.ordenColumna), [1, 2, 3])
})

// Extrae las dos ramas de render mutuamente excluyentes: la de una interpretación ya
// aceptada/aprendida (única acción "Cambiar") y la de una propuesta OCR todavía pendiente de
// aceptación (acción principal "Aceptar" + "Cambiar" chico/secundario al lado). Permite afirmar
// qué aparece en cada una sin falsos positivos por la otra rama.
const ramasDeAccion = async () => {
  const componente = await leerComponente()
  const inicioAceptada = componente.indexOf('pregunta.aceptada || pregunta.aprendida ? (')
  const inicioPendiente = componente.indexOf('{/* Aceptar sigue siendo la acción principal de la fila')
  const fin = componente.indexOf('</div>\n            ))}')
  assert.ok(
    inicioAceptada > -1 && inicioPendiente > inicioAceptada && fin > inicioPendiente,
    'no se encontraron los límites de las ramas de acción',
  )
  return {
    ramaAceptadaOAprendida: componente.slice(inicioAceptada, inicioPendiente),
    ramaPendienteDeAceptacion: componente.slice(inicioPendiente, fin),
  }
}

test('1b. propuesta OCR pendiente muestra Aceptar como acción principal y Cambiar chico/secundario al lado', async () => {
  const [pregunta] = preguntasColumnasDetalle(datosConColumnas([columnaConPropuestaOcr]), {})
  assert.equal(pregunta.semantica, 'NETO_LINEA')
  assert.equal(pregunta.origen, 'OCR')
  assert.equal(pregunta.aceptada, false)
  assert.equal(pregunta.aprendida, false)
  assert.equal(pregunta.resuelta, false)

  const { ramaPendienteDeAceptacion } = await ramasDeAccion()
  assert.match(ramaPendienteDeAceptacion, />\s*Aceptar\s*</)
  assert.match(ramaPendienteDeAceptacion, /onClick=\{\(\) => aceptarPropuesta\(pregunta\)\}/)
  // Cambiar es descubrible (ya no depende de que el texto de la interpretación sea clickeable):
  // es un botón chico/secundario que abre exactamente la misma edición inline existente.
  assert.match(ramaPendienteDeAceptacion, />\s*Cambiar\s*</)
  assert.match(ramaPendienteDeAceptacion, /variant="secondary"[^>]*onClick=\{\(\) => abrirEdicion\(pregunta\)\}/)
  assert.doesNotMatch(ramaPendienteDeAceptacion, /<button\b/)
})

test('2b. después de Aceptar (o de confirmar otra interpretación), la fila muestra Cambiar y NO Aceptar', async () => {
  const decisiones = { [columnaConPropuestaOcr.ordenColumna]: { semantica: columnaConPropuestaOcr.semantica } }
  const aceptada = preguntasColumnasDetalle(datosConColumnas([columnaConPropuestaOcr]), decisiones)[0]
  assert.equal(aceptada.aceptada, true)

  const otraDecision = { [columnaConPropuestaOcr.ordenColumna]: { semantica: 'IMPORTE_TOTAL_LINEA' } }
  const corregida = preguntasColumnasDetalle(datosConColumnas([columnaConPropuestaOcr]), otraDecision)[0]
  assert.equal(corregida.aceptada, true)

  const { ramaAceptadaOAprendida } = await ramasDeAccion()
  assert.match(ramaAceptadaOAprendida, />\s*Cambiar\s*</)
  assert.doesNotMatch(ramaAceptadaOAprendida, />\s*Aceptar\s*</)
})

test('4. sin aceptar todas las propuestas requeridas, no puede avanzar (aunque OCR ya las haya identificado)', () => {
  const datos = datosConColumnas([columnaConPropuestaOcr])
  assert.equal(columnasDetallePuedenAvanzar(datos, {}), false)
})

test('5. Aceptar deja resuelta localmente la interpretación, sin modificar la propuesta OCR original', () => {
  const columnasOriginales = [columnaConPropuestaOcr]
  const datos = datosConColumnas(structuredClone(columnasOriginales))
  const snapshot = structuredClone(datos)

  // Aceptar reutiliza el mismo canal que Cambiar, confirmando el valor que ya propuso OCR.
  const decisiones = { [columnaConPropuestaOcr.ordenColumna]: { semantica: columnaConPropuestaOcr.semantica } }
  const [pregunta] = preguntasColumnasDetalle(datos, decisiones)
  assert.equal(pregunta.semantica, 'NETO_LINEA')
  assert.equal(pregunta.aceptada, true)
  assert.equal(pregunta.resuelta, true)
  assert.equal(columnasDetallePuedenAvanzar(datos, decisiones), true)
  assert.deepEqual(datos, snapshot)
})

test('6. Cambiar + Confirmar deja resuelta localmente la nueva interpretación elegida por el operador', () => {
  const decisiones = { [columnaConPropuestaOcr.ordenColumna]: { semantica: 'IMPORTE_TOTAL_LINEA' } }
  const [pregunta] = preguntasColumnasDetalle(datosConColumnas([columnaConPropuestaOcr]), decisiones)
  assert.equal(pregunta.semantica, 'IMPORTE_TOTAL_LINEA')
  assert.equal(pregunta.origen, 'OPERADOR')
  assert.equal(pregunta.aceptada, true)
  assert.equal(pregunta.resuelta, true)
})

test('7. wiring: cancelar la edición nunca aplica ninguna decisión (la interpretación anterior queda intacta)', async () => {
  const componente = await leerComponente()
  const inicio = componente.indexOf('const cancelarEdicion = () => {')
  const fin = componente.indexOf('}', inicio)
  assert.ok(inicio > -1 && fin > inicio, 'no se encontró cancelarEdicion')
  const cuerpo = componente.slice(inicio, fin)
  assert.doesNotMatch(cuerpo, /onCambiarSemantica/)
  assert.match(cuerpo, /setOrdenColumnaEnEdicion\(null\)/)
})

test('8. wiring: las aceptaciones y decisiones de "Cambiar" viven en la página, no en el componente (sobreviven ida/vuelta entre pasos)', async () => {
  const pagina = await readFile(new URL(
    '../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url,
  ), 'utf8')
  assert.match(
    pagina,
    /const \[columnasDetalleOverrides, setColumnasDetalleOverrides\] = useState\(\{\}\)/,
  )
  assert.match(pagina, /overrides=\{columnasDetalleOverrides\}/)
  assert.match(pagina, /onCambiarSemantica=\{cambiarSemanticaColumnaDetalle\}/)

  const componente = await leerComponente()
  assert.match(componente, /overrides = \{\}/)
  assert.doesNotMatch(componente, /useState\(\{\}\)/) // ninguna decisión confirmada vive en el componente
})

test('9. estructura histórica vacía conserva compatibilidad y puede continuar', () => {
  assert.equal(columnasDetallePuedenAvanzar({}, {}), true)
  assert.equal(columnasDetallePuedenAvanzar(undefined, {}), true)
  assert.equal(columnasDetallePuedenAvanzar(datosConColumnas([]), {}), true)
  assert.deepEqual(preguntasColumnasDetalle({}, {}), [])
})

test('10. wiring: ni Aceptar ni Cambiar llaman a ningún servicio/endpoint backend', async () => {
  const componente = await leerComponente()
  assert.doesNotMatch(componente, /fetch\(/)
  assert.doesNotMatch(componente, /from ['"]\.\.\/\.\.\/services\//)
  assert.doesNotMatch(componente, /await /)

  const inicioAceptar = componente.indexOf('const aceptarPropuesta = ')
  const finAceptar = componente.indexOf('\n', componente.indexOf('=>', inicioAceptar))
  const cuerpoAceptar = componente.slice(inicioAceptar, finAceptar)
  assert.match(cuerpoAceptar, /onCambiarSemantica\(pregunta\.ordenColumna, pregunta\.semantica\)/)

  const inicioConfirmar = componente.indexOf('const confirmarEdicion = ')
  const finConfirmar = componente.indexOf('}', inicioConfirmar)
  const cuerpoConfirmar = componente.slice(inicioConfirmar, finConfirmar)
  assert.match(cuerpoConfirmar, /onCambiarSemantica\(ordenColumna, borrador\)/)
  // Ambas rutas sólo invocan la prop callback (estado local vía la página); ninguna otra llamada.
  assert.equal((cuerpoAceptar.match(/onCambiarSemantica/g) ?? []).length, 1)
  assert.equal((cuerpoConfirmar.match(/onCambiarSemantica/g) ?? []).length, 1)
})

test('extra: las 13 opciones del selector siguen siendo exactamente las semánticas admitidas', () => {
  assert.equal(OPCIONES_SEMANTICA_COLUMNA_DETALLE.length, 13)
})

test('extra: no se muta datos.estructuraColumnasDetalle al aplicar una decisión (Aceptar o Cambiar)', () => {
  const columnasOriginales = [columnaConPropuestaOcr, columnaPendiente]
  const datos = datosConColumnas(structuredClone(columnasOriginales))
  const snapshot = structuredClone(datos)
  preguntasColumnasDetalle(datos, {
    [columnaConPropuestaOcr.ordenColumna]: { semantica: columnaConPropuestaOcr.semantica },
    [columnaPendiente.ordenColumna]: { semantica: 'IVA_ALICUOTA' },
  })
  assert.deepEqual(datos, snapshot)
})
