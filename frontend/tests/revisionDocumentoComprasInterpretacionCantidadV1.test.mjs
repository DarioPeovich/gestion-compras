import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// Fase 2 / Bloque 2 / Paso 3: protege la primera UX semántica de Cantidad dentro de
// SESInterpretacionDocumento.jsx. El proyecto no tiene React Testing Library ni jsdom;
// se sigue el mismo estilo de caracterización por texto fuente que el resto de la suite.
// Las aserciones apuntan a la estructura de las dos ramas (sin resolución / con resolución)
// y a que los valores internos (semanticaCantidad, origen) nunca se interpolen crudos en JSX,
// en vez de a la posición visual exacta.

const leerComponente = () => readFile(new URL(
  '../src/components/documentos/SESInterpretacionDocumento.jsx', import.meta.url,
), 'utf8')

const leerPagina = () => readFile(new URL(
  '../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url,
), 'utf8')

test('Paso 3 / sin resolución: existe la pregunta humana y las dos opciones', async () => {
  const componente = await leerComponente()
  assert.match(componente, /const tieneResolucion = resolucionCantidadDocumento != null/)
  assert.match(componente, /const mostrarOpciones = !tieneResolucion \|\| edicionCantidadAbierta === true/)
  assert.match(componente, /¿Qué representa el valor de la columna Cantidad\?/)
  assert.match(componente, /UNIDADES: 'Unidades'/)
  assert.match(componente, /PACK: 'Packs o presentaciones de compra'/)
})

test('Paso 3 / con resolución: existe rama de resumen reconocido con acción Cambiar', async () => {
  const componente = await leerComponente()
  assert.match(componente, /SES interpreta la cantidad como:/)
  assert.match(componente, /onClick=\{onAbrirEdicionCantidad\}/)
  assert.match(componente, />\s*Cambiar\s*</)
})

test('Paso 3 / origen DEFAULT_PROVEEDOR: mensaje humano sin exponer el nombre técnico', async () => {
  const componente = await leerComponente()
  // DEFAULT_PROVEEDOR existe sólo como clave de comparación/mapeo, nunca como texto renderizado.
  assert.match(componente, /DEFAULT_PROVEEDOR: 'Según lo usual con este proveedor\.'/)
  assert.doesNotMatch(componente, />\s*DEFAULT_PROVEEDOR\s*</)
})

test('Paso 3 / origen OPERADOR: mensaje humano sin exponer el nombre técnico', async () => {
  const componente = await leerComponente()
  assert.match(componente, /OPERADOR: 'Según lo indicaste\.'/)
  assert.doesNotMatch(componente, />\s*OPERADOR\s*</)
})

test('Paso 3 / origen DOCUMENTO_PERSISTIDO: resumen sin explicar implementación interna', async () => {
  const componente = await leerComponente()
  // No existe ninguna rama de mensaje para DOCUMENTO_PERSISTIDO: cae al resumen simple.
  assert.doesNotMatch(componente, /DOCUMENTO_PERSISTIDO/)
})

test('Paso 3 / la selección y el aprendizaje siguen usando los handlers de dominio existentes', async () => {
  const componente = await leerComponente()
  assert.match(componente, /onCambiarSemanticaCantidad\(valor\)/)
  assert.match(componente, /onChange=\{\(event\) => onCambiarRecordarSemanticaCantidad\(event\.target\.checked\)\}/)
  const pagina = await leerPagina()
  assert.match(pagina, /onCambiarSemanticaCantidad=\{cambiarSemanticaCantidad\}/)
  assert.match(pagina, /onCambiarRecordarSemanticaCantidad=\{cambiarRecordarSemanticaCantidad\}/)
})

test('Paso 3 / no se renderizan crudos los valores internos de dominio', async () => {
  const componente = await leerComponente()
  // semanticaCantidad y origen sólo deben leerse a través de las tablas de etiquetas humanas,
  // nunca interpolados directamente como texto visible.
  assert.doesNotMatch(componente, /\{resolucionCantidadDocumento\??\.semanticaCantidad\}/)
  assert.doesNotMatch(componente, /\{resolucionCantidadDocumento\??\.origen\}/)
  assert.doesNotMatch(componente, />\s*semanticaCantidad\s*</)
  assert.doesNotMatch(componente, />\s*resolucionCantidadDocumento\s*</)
  assert.doesNotMatch(componente, /Evaluator/)
})

test('Paso 3 / el estado de edición es exclusivamente de UI en la página, sin hooks nuevos en el componente', async () => {
  const componente = await leerComponente()
  assert.doesNotMatch(componente, /\buseState\b/)
  assert.doesNotMatch(componente, /\buseEffect\b/)
  assert.doesNotMatch(componente, /\buseRef\b/)
  assert.doesNotMatch(componente, /\bfetch\(/)
  assert.doesNotMatch(componente, /from '\.\.\/\.\.\/services\//)

  const pagina = await leerPagina()
  assert.match(pagina, /const \[edicionCantidadAbierta, setEdicionCantidadAbierta\] = useState\(false\)/)
  assert.match(pagina, /const abrirEdicionCantidad = \(\) => setEdicionCantidadAbierta\(true\)/)
  assert.match(pagina, /const cerrarEdicionCantidad = \(\) => setEdicionCantidadAbierta\(false\)/)
  assert.match(pagina, /edicionCantidadAbierta=\{edicionCantidadAbierta\}/)
  assert.match(pagina, /onAbrirEdicionCantidad=\{abrirEdicionCantidad\}/)
  assert.match(pagina, /onCerrarEdicionCantidad=\{cerrarEdicionCantidad\}/)
})

test('Paso 3 / no se introduce ningún gate revisionPersistida nuevo alrededor de la cantidad', async () => {
  const componente = await leerComponente()
  assert.doesNotMatch(componente, /revisionPersistida/)
})
