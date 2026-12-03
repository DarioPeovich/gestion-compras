import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  confirmarCargaDesdeDocumento,
  solicitarCargaDesdeDocumento,
} from '../src/components/comprobantes/nuevoComprobanteDesdeDocumento.js'

test('un formulario vacío navega directamente una sola vez', () => {
  let navegaciones = 0
  let confirmaciones = 0

  solicitarCargaDesdeDocumento({
    tieneDatosIngresados: false,
    onDesdeDocumento: () => { navegaciones += 1 },
    onRequiereConfirmacion: () => { confirmaciones += 1 },
  })

  assert.equal(navegaciones, 1)
  assert.equal(confirmaciones, 0)
})

test('un formulario con datos exige confirmación antes de navegar', () => {
  let navegaciones = 0
  let confirmaciones = 0

  solicitarCargaDesdeDocumento({
    tieneDatosIngresados: true,
    onDesdeDocumento: () => { navegaciones += 1 },
    onRequiereConfirmacion: () => { confirmaciones += 1 },
  })

  assert.equal(navegaciones, 0)
  assert.equal(confirmaciones, 1)
})

test('confirmar el descarte navega exactamente una vez', () => {
  let navegaciones = 0

  confirmarCargaDesdeDocumento(() => { navegaciones += 1 })

  assert.equal(navegaciones, 1)
})

test('sin callback no navega ni solicita confirmación', () => {
  let confirmaciones = 0

  solicitarCargaDesdeDocumento({
    tieneDatosIngresados: true,
    onRequiereConfirmacion: () => { confirmaciones += 1 },
  })

  assert.equal(confirmaciones, 0)
})

test('NuevoComprobante muestra Importar PDF sólo cuando recibe el callback', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url),
    'utf8',
  )

  assert.match(source, /typeof onDesdeDocumento === "function"[\s\S]*¿Tenés el comprobante en PDF\?[\s\S]*Importalo para precargar automáticamente los datos de la compra\.[\s\S]*Importar PDF/)
  assert.match(source, /title="Importar PDF"/)
  assert.match(source, /onCancel=\{\(\) => setConfirmacionDesdeDocumentoAbierta\(false\)\}/)
})

test('sólo el contenedor manual conecta la ruta documental', async () => {
  const router = await readFile(
    new URL('../src/router/AppRouter.jsx', import.meta.url),
    'utf8',
  )
  const ingreso = await readFile(
    new URL('../src/components/documentos/IngresoDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )

  assert.match(router, /onDesdeDocumento=\{ocrHabilitado \? \(\) => navigate\('\/documentos-compras', \{[\s\S]*state: \{ origen: ORIGEN_NUEVO_COMPROBANTE \}/)
  assert.doesNotMatch(ingreso, /onDesdeDocumento=/)
})

test('la ruta directa reutiliza las verificaciones y cancelar vuelve al listado', async () => {
  const router = await readFile(
    new URL('../src/router/AppRouter.jsx', import.meta.url),
    'utf8',
  )
  const layout = await readFile(
    new URL('../src/components/ui/layout/SESLayout.jsx', import.meta.url),
    'utf8',
  )

  assert.match(router, /useEffect\(\(\) => \{[\s\S]*window\.setTimeout\(verificarPendientes, 0\)[\s\S]*window\.clearTimeout\(verificacionId\)/)
  assert.match(router, /path="\/comprobantes\/nuevo"[\s\S]*<ComprobantesPage iniciarAlta/)
  assert.match(router, /const volverALista = \(\) => \{\s*setModo\('lista'\)\s*if \(iniciarAlta\) \{\s*navigate\('\/comprobantes'\)\s*\}\s*\}/)
  assert.match(router, /<NuevoComprobante[\s\S]*onCancelar=\{volverALista\}/)
  assert.match(layout, /label: "Nuevo comprobante", to: "\/comprobantes\/nuevo"[\s\S]*end: true/)
  assert.match(layout, /label: "Comprobantes", to: "\/comprobantes"[\s\S]*end: true/)
  assert.match(layout, /end=\{item\.end\}/)
})
