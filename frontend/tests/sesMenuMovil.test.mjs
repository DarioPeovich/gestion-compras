import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const layoutSource = await readFile(
  new URL('../src/components/ui/layout/SESLayout.jsx', import.meta.url),
  'utf8',
)
const topBarSource = await readFile(
  new URL('../src/components/ui/layout/SESTopBar.jsx', import.meta.url),
  'utf8',
)

test('el layout comparte una única definición de navegación entre escritorio y móvil', () => {
  assert.equal((layoutSource.match(/const menuPrincipal =/g) || []).length, 1)
  assert.equal((layoutSource.match(/<EnlacesMenu/g) || []).length, 2)
  assert.match(layoutSource, /to: "\/comprobantes\/nuevo"[\s\S]*end: true/)
  assert.match(layoutSource, /to: "\/comprobantes"[\s\S]*end: true/)
  assert.match(layoutSource, /to: "\/documentos-compras"/)
})

test('el menú móvil se abre desde TopBar y ofrece cierres accesibles', () => {
  assert.match(layoutSource, /menuMovilAbierto &&/)
  assert.match(layoutSource, /onClick=\{cerrarMenuMovil\}/)
  assert.match(layoutSource, /event\.key === "Escape"/)
  assert.match(layoutSource, /\(min-width: 1024px\)/)
  assert.match(layoutSource, /onNavigate=\{cerrarMenuMovil\}/)
  assert.match(layoutSource, /document\.body\.style\.overflow = "hidden"/)
  assert.match(topBarSource, /aria-controls="ses-menu-movil"/)
  assert.match(topBarSource, /aria-expanded=\{menuExpanded\}/)
  assert.match(topBarSource, /onClick=\{onMenuClick\}/)
})
