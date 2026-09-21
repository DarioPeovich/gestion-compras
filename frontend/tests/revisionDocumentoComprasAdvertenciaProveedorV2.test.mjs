import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { advertenciasProveedorExtraido } from '../src/components/documentos/revisionDocumentoComprasState.js'

test('advertenciasProveedorExtraido extrae sólo el mensaje de advertencias cuyo campo empieza con proveedorExtraido.', () => {
  const datos = {
    advertencias: [
      { codigo: 'OTRO', campo: 'proveedorExtraido.cuit', mensaje: 'El CUIT leído no supera la validación.' },
      { codigo: 'LINEA_PARCIAL', campo: 'lineas[0].extraido.unidad', mensaje: 'La unidad requiere revisión.' },
    ],
  }
  assert.deepEqual(
    advertenciasProveedorExtraido(datos),
    ['El CUIT leído no supera la validación.'],
  )
})

test('advertenciasProveedorExtraido no expone codigo ni campo, sólo el texto', () => {
  const datos = {
    advertencias: [
      { codigo: 'OTRO', campo: 'proveedorExtraido.razonSocial', mensaje: 'La razón social no pudo leerse con seguridad.' },
    ],
  }
  const resultado = advertenciasProveedorExtraido(datos)
  assert.equal(resultado.length, 1)
  assert.equal(typeof resultado[0], 'string')
  assert.doesNotMatch(resultado[0], /OTRO|proveedorExtraido/)
})

test('advertenciasProveedorExtraido devuelve vacío sin advertencias, con array vacío o con datos ausentes', () => {
  assert.deepEqual(advertenciasProveedorExtraido({ advertencias: [] }), [])
  assert.deepEqual(advertenciasProveedorExtraido({}), [])
  assert.deepEqual(advertenciasProveedorExtraido(null), [])
  assert.deepEqual(advertenciasProveedorExtraido({ advertencias: [
    { codigo: 'CAMPO_ILEGIBLE', campo: 'lineas[1].extraido.cantidad', mensaje: 'Cantidad ilegible.' },
  ] }), [])
})

test('C2/proveedor wiring: RevisionDocumentoComprasPage calcula las advertencias y se las pasa a SESIdentificacionDocumento', async () => {
  const pagina = await readFile(new URL(
    '../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url,
  ), 'utf8')
  assert.match(pagina, /import \{\s*advertenciasProveedorExtraido,/)
  assert.match(pagina, /const advertenciasProveedor = advertenciasProveedorExtraido\(estado\.datosDraft\)/)
  assert.match(pagina, /<SESIdentificacionDocumento\b/)
  assert.match(pagina, /advertenciasProveedor=\{advertenciasProveedor\}/)
})

test('C2/proveedor wiring: SESIdentificacionDocumento muestra las advertencias de proveedorExtraido sin exponer código ni campo', async () => {
  // El render del bloque Proveedor vive en SESIdentificacionDocumento.jsx desde la extracción de
  // Fase 1 / Bloque 1; RevisionDocumentoComprasPage sigue calculando el dato (test de arriba).
  const componente = await readFile(new URL(
    '../src/components/documentos/SESIdentificacionDocumento.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /\{advertenciasProveedor\.map\(\(mensaje\) => \(/)
  // No debe renderizar el código interno ni el nombre de campo del JSON directamente.
  assert.doesNotMatch(componente, /advertencia\.codigo/)
  assert.doesNotMatch(componente, /advertencia\.campo/)
})
