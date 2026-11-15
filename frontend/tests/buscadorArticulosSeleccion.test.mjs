import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { seleccionaUnicoAutomaticamente } from '../src/components/comprobantes/resultadoBusquedaArticulos.js'

const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')

test('descripción: un único resultado no se selecciona solo (se muestra para elegir)', () => {
  assert.equal(seleccionaUnicoAutomaticamente('descripcion', 1), false)
})

test('descripción: varios resultados se muestran y ninguno se selecciona solo', () => {
  for (const cantidad of [2, 3, 50]) assert.equal(seleccionaUnicoAutomaticamente('descripcion', cantidad), false)
})

test('descripción sin resultados: no selecciona nada (se informa «sin resultados» como antes)', () => {
  assert.equal(seleccionaUnicoAutomaticamente('descripcion', 0), false)
})

test('código SES, barras y proveedor conservan la selección automática de un único resultado', () => {
  for (const modo of ['codSes', 'codBarras', 'codProveedor']) {
    assert.equal(seleccionaUnicoAutomaticamente(modo, 1), true)
    assert.equal(seleccionaUnicoAutomaticamente(modo, 0), false)
    assert.equal(seleccionaUnicoAutomaticamente(modo, 2), false)
  }
})

test('el componente compartido usa esa regla; la elección explícita llama a onSeleccionar una sola vez por clic', async () => {
  const fuente = await leer('../src/components/comprobantes/BuscadorArticulos.jsx')
  assert.ok(fuente.includes('if (seleccionaUnicoAutomaticamente(modo, lista.length)) {'))
  assert.doesNotMatch(fuente, /lista\.length === 1/)
  // Un único punto automático (búsqueda) y un único punto explícito (clic en un resultado).
  assert.equal(fuente.split('onSeleccionar(lista[0])').length - 1, 1)
  assert.equal(fuente.split('onSeleccionar(a)').length - 1, 1)
  assert.ok(fuente.includes('setResultados(lista);'))
})

test('consumidores existentes: siguen usando el buscador compartido sin cambios de contrato', async () => {
  for (const ruta of [
    '../src/components/labo2/Labo2Page.jsx',
    '../src/components/laboratorioIa/LaboratorioIaPage.jsx',
    '../src/components/documentos/SESCorrespondenciaArticulosRevision.jsx',
    '../src/components/documentos/SESLineaArticuloRevision.jsx',
    '../src/components/comprobantes/SESItemsRemito.jsx',
    '../src/components/comprobantes/SESItemsFactura.jsx',
  ]) {
    const fuente = await leer(ruta)
    assert.match(fuente, /<BuscadorArticulos/)
    assert.doesNotMatch(fuente, /seleccionaUnicoAutomaticamente/)
  }
})
