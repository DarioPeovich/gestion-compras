import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const leerPagina = () => readFile(new URL(
  '../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url,
), 'utf8')

const leerComponente = () => readFile(new URL(
  '../src/components/documentos/SESIdentificacionDocumento.jsx', import.meta.url,
), 'utf8')

test('Fase 1 / Bloque 1: la página ya no inlinea el sector de Identificación, lo compone por props', async () => {
  const pagina = await leerPagina()
  assert.doesNotMatch(pagina, /title="Identificación"/)
  assert.match(pagina, /import SESIdentificacionDocumento from '\.\/SESIdentificacionDocumento\.jsx'/)
  assert.match(pagina, /<SESIdentificacionDocumento\b/)
})

test('Fase 1 / Bloque 1: los callbacks pasados al bloque de Identificación invocan exactamente las mismas transiciones de estado que antes de la extracción', async () => {
  const pagina = await leerPagina()
  // Tipo
  assert.match(pagina, /const confirmarTipo = \(\) => \{\s*setEstado\(\(actual\) => \(\{ \.\.\.actual, tipo: \{ \.\.\.actual\.tipo, confirmado: true \} \}\)\)\s*setDirty\(true\)\s*\}/)
  assert.match(pagina, /const cambiarTipo = \(\) => \{\s*setEstado\(cambiarTipoLocal\)\s*setDirty\(true\)\s*\}/)
  // Proveedor
  assert.match(pagina, /const confirmarProveedor = \(\) => \{[\s\S]*?proveedor: \{ \.\.\.actual\.proveedor, confirmado: true \}/)
  assert.match(pagina, /const abrirCambioProveedor = \(\) => \{\s*setEstado\(iniciarCambioProveedorLocal\)\s*setDirty\(true\)\s*setSelectorProveedorAbierto\(\(abierto\) => !abierto\)\s*\}/)
  // Semántica de cantidad (1A) sin modificar su lógica
  assert.match(pagina, /const cambiarSemanticaCantidad = \(valor\) => \{\s*setEstado\(\(actual\) => cambiarSemanticaCantidadDocumento\(actual, valor\)\)\s*setSemanticaCantidadModificada\(true\)\s*setDirty\(true\)\s*\}/)
  assert.match(pagina, /const cambiarRecordarSemanticaCantidad = \(recordar\) => \{\s*setEstado\(\(actual\) => establecerRecordarSemanticaCantidadLocal\(actual, recordar\)\)\s*setSemanticaCantidadModificada\(true\)\s*setDirty\(true\)\s*\}/)
  // Duplicado
  assert.match(pagina, /const reintentarDuplicado = \(\) => setReintentoDuplicado\(\(valor\) => valor \+ 1\)/)
  // Wiring de props hacia el componente extraído
  assert.match(pagina, /onConfirmarTipo=\{confirmarTipo\}/)
  assert.match(pagina, /onCambiarTipo=\{cambiarTipo\}/)
  assert.match(pagina, /onConfirmarProveedor=\{confirmarProveedor\}/)
  assert.match(pagina, /onCambiarProveedor=\{abrirCambioProveedor\}/)
  assert.match(pagina, /onSeleccionarProveedor=\{cambiarProveedor\}/)
  assert.match(pagina, /onCambiarSemanticaCantidad=\{cambiarSemanticaCantidad\}/)
  assert.match(pagina, /onCambiarRecordarSemanticaCantidad=\{cambiarRecordarSemanticaCantidad\}/)
  assert.match(pagina, /onReintentarDuplicado=\{reintentarDuplicado\}/)
})

test('Fase 1 / Bloque 1: SESIdentificacionDocumento es de presentación — no declara estado ni hace fetch propio', async () => {
  const componente = await leerComponente()
  assert.doesNotMatch(componente, /\buseState\b/)
  assert.doesNotMatch(componente, /\buseEffect\b/)
  assert.doesNotMatch(componente, /\buseRef\b/)
  assert.doesNotMatch(componente, /\bfetch\(/)
  assert.doesNotMatch(componente, /from '\.\.\/\.\.\/services\//)
  assert.doesNotMatch(componente, /createContext/)
})

test('Fase 1 / Bloque 1: el gating disabled={revisionPersistida} de tipo/proveedor/duplicado se conserva sin cambios', async () => {
  const componente = await leerComponente()
  assert.equal((componente.match(/disabled=\{revisionPersistida\}/g) ?? []).length, 2)
})
