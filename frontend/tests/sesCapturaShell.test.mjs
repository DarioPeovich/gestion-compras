import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')

const [app, router, login, layout, inicio, opcion, sinEmpresa, noEncontrada, capturaComprobante] = await Promise.all([
  leer('../src/App.jsx'),
  leer('../src/router/AppRouter.jsx'),
  leer('../src/components/auth/LoginPage.jsx'),
  leer('../src/components/captura/SESCapturaLayout.jsx'),
  leer('../src/components/captura/SESCapturaInicioPage.jsx'),
  leer('../src/components/captura/SESCapturaOpcion.jsx'),
  leer('../src/components/captura/SESCapturaSinEmpresaPage.jsx'),
  leer('../src/components/captura/SESCapturaNoEncontradaPage.jsx'),
  leer('../src/components/captura/comprobantes/CapturaComprobantePage.jsx'),
])

test('BrowserRouter envuelve auth y existe una sola vez en la aplicación', () => {
  assert.match(app, /<BrowserRouter[^>]*>[\s\S]*<AuthProvider>[\s\S]*<AppRouter/)
  assert.doesNotMatch(router, /BrowserRouter/)
})

test('el login es único, genérico y no implementa return URL paralelo', () => {
  assert.match(login, /Acceso a SES/)
  assert.doesNotMatch(`${app}${router}${login}`, /returnUrl|localStorage|sessionStorage/)
})

test('la ruta empresarial de captura usa su propio layout y conserva el shell de Compras separado', () => {
  assert.match(router, /path="\/captura"[\s\S]*<SESCapturaLayout>[\s\S]*<SESCapturaInicioPage/)
  assert.match(router, /path="\/captura\/\*"[\s\S]*<SESCapturaNoEncontradaPage/)
  assert.doesNotMatch(inicio, /SESLayout|SESTopBar/)
  assert.match(layout, /empresa\?\.razonSocial/)
  assert.match(layout, /usuario\.login/)
})

test('SES Captura reutiliza cerrarSesion y expone la opción de comprobantes', () => {
  assert.match(layout, /const \{ empresa, usuario, cerrarSesion \} = useAuth\(\)/)
  assert.match(layout, /await cerrarSesion\(\)/)
  assert.match(inicio, /titulo="Comprobante de Compras"/)
  assert.match(inicio, /Fotografiá una factura, nota de crédito u otro comprobante para enviarlo a Compras\./)
  assert.match(inicio, /navigate\('\/captura\/comprobantes\/nueva'\)/)
  assert.match(opcion, /aria-disabled="true"/)
  assert.doesNotMatch(inicio, /Disponible próximamente|disabled/)
})

test('la captura multipágina usa SESCapturaLayout y envía mediante el servicio documental', () => {
  assert.match(router, /path="\/captura\/comprobantes\/nueva"[\s\S]*<SESCapturaLayout>[\s\S]*<CapturaComprobantePage/)
  assert.doesNotMatch(capturaComprobante, /apiClient|fetch\(|FormData|localStorage|sessionStorage|getUserMedia|MediaDevices/)
  assert.match(capturaComprobante, /accept="image\/\*"[\s\S]*capture="environment"/)
  assert.match(capturaComprobante, /crearPreviewCaptura\(file\)/)
  assert.match(capturaComprobante, /liberarPreviewCaptura/)
  assert.match(capturaComprobante, /crearDocumentoDesdeCapturaMovil/)
  assert.match(capturaComprobante, /Enviando comprobante…/)
  assert.match(capturaComprobante, /Comprobante enviado/)
  assert.match(capturaComprobante, /navigate\('\/captura'\)/)
  assert.doesNotMatch(capturaComprobante, /extraerDocumento|\/extraer|NuevoComprobante/)
})

test('ADMIN_SES recibe una explicación sin selector y las rutas desconocidas tienen retorno', () => {
  assert.match(router, /usuario\?\.rol === 'ADMIN_SES'[\s\S]*SESCapturaSinEmpresaPage/)
  assert.match(sinEmpresa, /Supervisor no tiene una empresa operativa/)
  assert.match(sinEmpresa, /to="\/"/)
  assert.doesNotMatch(sinEmpresa, /SESCapturaInicioPage|SESCapturaOpcion/)
  assert.match(noEncontrada, /Página no encontrada/)
  assert.match(noEncontrada, /to="\/captura"/)
})
