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

test('Fase 2 / Paso 2: "Datos del documento" pertenece a SESIdentificacionDocumento y ya no es un sector inline de la página', async () => {
  const [pagina, componente] = await Promise.all([leerPagina(), leerComponente()])
  // Ya no existe como sector propio de la página entre Interpretación y Artículos.
  assert.doesNotMatch(pagina, /Datos del documento/)
  // Vive dentro de SESIdentificacionDocumento, componiéndose por props (no estado propio).
  assert.match(componente, /Datos del documento/)
  assert.match(pagina, /encabezado=\{encabezado\}/)
  assert.match(pagina, /datosAbiertos=\{datosAbiertos\}/)
  assert.match(pagina, /onAlternarDatosAbiertos=\{alternarDatosAbiertos\}/)
  assert.match(pagina, /onActualizarCampoEncabezado=\{actualizarEncabezado\}/)
  assert.match(pagina, /const alternarDatosAbiertos = \(\) => setDatosAbiertos\(\(abierto\) => !abierto\)/)
})

test('Fase 2 / Paso 2B: "Datos del documento" ya no se renderiza como un SESSection anidado dentro de Identificación', async () => {
  // Corrige el anidamiento "tarjeta dentro de tarjeta": SESIdentificacionDocumento debe seguir
  // teniendo un único SESSection (el exterior, "Identificación"); "Datos del documento" pasa a
  // ser una subsección visual simple, de menor jerarquía, dentro de ese mismo SESSection.
  const componente = await leerComponente()
  assert.equal((componente.match(/<SESSection\b/g) ?? []).length, 1)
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

test('Fase 2 / Paso 2: tipo/proveedor, datos del documento y duplicado permanecen bloqueados por revisionPersistida (comportamiento V1, sin permitirEdicionPersistida)', async () => {
  // Protege por responsabilidad (no por conteo accidental de ocurrencias): cada sector debe
  // quedar anidado dentro de su propio fieldset disabled={bloqueadoPorPersistencia}, que en
  // ausencia de permitirEdicionPersistida equivale exactamente al bloqueo histórico.
  const componente = await leerComponente()
  const protegidoPorRevisionPersistida = (ancla) => {
    const inicioAncla = componente.indexOf(ancla)
    assert.ok(inicioAncla >= 0, `no se encontró "${ancla}" en SESIdentificacionDocumento.jsx`)
    const aperturaGate = componente.lastIndexOf('disabled={bloqueadoPorPersistencia}', inicioAncla)
    assert.ok(aperturaGate >= 0, `"${ancla}" no está precedido por ningún disabled={bloqueadoPorPersistencia}`)
    const cierreGate = componente.indexOf('</fieldset>', aperturaGate)
    assert.ok(
      cierreGate > inicioAncla,
      `"${ancla}" no queda dentro del fieldset disabled={bloqueadoPorPersistencia} más cercano`,
    )
  }
  protegidoPorRevisionPersistida('Tipo de documento')
  protegidoPorRevisionPersistida('Datos del documento')
  protegidoPorRevisionPersistida('Duplicado:')
})

test('Corrección Paso 1: permitirEdicionPersistida habilita Tipo/Proveedor/Datos del documento aun con revisionPersistida=true', async () => {
  const componente = await leerComponente()
  assert.match(componente, /permitirEdicionPersistida = false,/)
  assert.match(
    componente,
    /const bloqueadoPorPersistencia = revisionPersistida && !permitirEdicionPersistida/,
  )
  // Los tres fieldsets dependen exclusivamente de bloqueadoPorPersistencia, nunca directo de
  // revisionPersistida — así permitirEdicionPersistida=true los desbloquea a los tres.
  assert.equal((componente.match(/<fieldset disabled=\{bloqueadoPorPersistencia\}/g) ?? []).length, 3)
  assert.doesNotMatch(componente, /<fieldset disabled=\{revisionPersistida\}/)
})

test('Corrección Paso 1: la página distingue Paso 1 (edición habilitada) de Review V1 transitorio (bloqueo histórico) reutilizando los mismos props/handlers', async () => {
  const pagina = await leerPagina()
  // Una sola función que arma el JSX (nada de handlers ni lógica duplicada).
  assert.equal((pagina.match(/const renderIdentificacion = \(permitirEdicionPersistida\) => \(/g) ?? []).length, 1)
  assert.equal((pagina.match(/<SESIdentificacionDocumento/g) ?? []).length, 1)
  assert.match(pagina, /\{renderIdentificacion\(true\)\}/)
  assert.match(pagina, /\{renderIdentificacion\(false\)\}/)
})

test('Corrección Paso 1: la etiqueta visible es "Tipo de documento", ya no "Tipo documental"', async () => {
  const componente = await leerComponente()
  assert.match(componente, /Tipo de documento/)
  assert.doesNotMatch(componente, /Tipo documental/)
})

test('Wizard Paso 2: título y subtítulo del bloque de identificación quedan actualizados para el Wizard', async () => {
  const componente = await leerComponente()
  assert.match(componente, /title="Encabezado del comprobante"/)
  assert.match(
    componente,
    /subtitle="Revisá los datos interpretados por SES y cambiá solamente lo que sea necesario\."/,
  )
  assert.doesNotMatch(componente, /title="Identificación"/)
  assert.doesNotMatch(componente, /Confirmá tipo y proveedor antes de validar el comprobante/)
})
