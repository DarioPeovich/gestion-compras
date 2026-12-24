import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { CLAVE_OCR_HABILITADO, filtrarMenuPorOcr, ocrHabilitado } from '../src/components/ocr/ocrHabilitado.js'

// Etapa 3.2: habilitación del OCR por empresa en el frontend. La decisión es fail-closed; el bloqueo efectivo es del backend.

const fuente = (ruta) => readFileSync(new URL(`../src/${ruta}`, import.meta.url), 'utf8')

test('sólo el valor exacto true habilita el OCR; false, ausente, null o un valor no booleano lo bloquean', () => {
  assert.equal(CLAVE_OCR_HABILITADO, 'ocr.habilitado')
  assert.equal(ocrHabilitado({ [CLAVE_OCR_HABILITADO]: true }), true)
  for (const parametros of [{ [CLAVE_OCR_HABILITADO]: false }, {}, null, undefined, { [CLAVE_OCR_HABILITADO]: 'true' }, { [CLAVE_OCR_HABILITADO]: 1 }, { [CLAVE_OCR_HABILITADO]: null }]) {
    assert.equal(ocrHabilitado(parametros), false, JSON.stringify(parametros))
  }
})

test('el menú quita sólo las entradas del circuito OCR cuando no está habilitado y conserva el resto', () => {
  const menu = [
    { label: 'Nuevo comprobante', to: '/comprobantes/nuevo' },
    { label: 'Comprobantes', to: '/comprobantes' },
    { label: 'Importación de comprobantes', to: '/documentos-compras', requiereOcr: true },
    { label: 'Proveedores', to: '/proveedores' },
  ]
  assert.deepEqual(filtrarMenuPorOcr(menu, false).map((i) => i.label), ['Nuevo comprobante', 'Comprobantes', 'Proveedores'])
  assert.deepEqual(filtrarMenuPorOcr(menu, true), menu)
})

test('el menú real marca «Importación de comprobantes» como OCR y es la única entrada afectada', () => {
  const layout = fuente('components/ui/layout/SESLayout.jsx')
  assert.match(layout, /label: "Importación de comprobantes", to: "\/documentos-compras", icon: FileText, requiereOcr: true/)
  assert.equal((layout.match(/requiereOcr/g) ?? []).length, 1)
  assert.match(layout, /filtrarMenuPorOcr\(menuPrincipal, ocrHabilitado\)/)
})

test('las rutas del circuito OCR (bandeja, revisión, ingreso, preparación, revisión e ingreso de factura y captura móvil) quedan detrás de RutaOcr', () => {
  const router = fuente('router/AppRouter.jsx')
  for (const pagina of ['DocumentosComprasPage', 'PreparacionFacturaPage', 'RevisionFacturaPage', 'IngresoFacturaPage', 'CapturaComprobantePage']) {
    assert.match(router, new RegExp(`<RutaOcr[^>]*><${pagina} /></RutaOcr>`), pagina)
  }
  for (const pagina of ['RevisionDocumentoComprasPage', 'IngresoDocumentoComprasPage']) {
    // RutaOcr envuelve a RutaConReserva: con el OCR deshabilitado no se adquiere ninguna reserva.
    assert.match(router, new RegExp(`<RutaOcr><RutaConReserva>\\s*<${pagina} />\\s*</RutaConReserva></RutaOcr>`), pagina)
  }
})

test('las rutas de comprobantes manuales y la consulta no quedan detrás de RutaOcr', () => {
  const router = fuente('router/AppRouter.jsx')
  assert.equal((router.match(/<RutaOcr/g) ?? []).length, 7)
  assert.doesNotMatch(router, /<RutaOcr[^>]*><(NuevoComprobante|ComprobantesPage|ProveedoresList|ArticulosList|ParametrosEmpresaPage)/)
})

test('«Nuevo comprobante» ofrece cargar desde un documento sólo con el OCR habilitado', () => {
  const router = fuente('router/AppRouter.jsx')
  assert.match(router, /const ocrHabilitado = useOcrHabilitado\(\)/)
  assert.match(router, /onDesdeDocumento=\{ocrHabilitado \? \(\) => navigate\('\/documentos-compras'/)
  assert.match(router, /\}\) : undefined\}/)
  // El componente sólo dibuja el botón si recibe la función.
  assert.match(fuente('components/comprobantes/NuevoComprobante.jsx'), /typeof onDesdeDocumento === "function" && \(/)
})

test('la captura móvil no ofrece el comprobante cuando el OCR no está habilitado', () => {
  const inicio = fuente('components/captura/SESCapturaInicioPage.jsx')
  assert.match(inicio, /if \(!ocrHabilitado\) \{/)
  assert.ok(inicio.indexOf('if (!ocrHabilitado)') < inicio.indexOf('<SESCapturaOpcion'))
})

test('los laboratorios experimentales del frontend no cambian', () => {
  const router = fuente('router/AppRouter.jsx')
  for (const pagina of ['LaboratorioIaSelectorPage', 'LaboratorioIaPage', 'Labo2ImagenDirectaPage', 'Labo2Page', 'Labo2ReviewPage', 'IngresoLabo2ComprobantePage']) {
    assert.doesNotMatch(router, new RegExp(`<RutaOcr[^>]*>\\s*<${pagina}`), pagina)
  }
})
