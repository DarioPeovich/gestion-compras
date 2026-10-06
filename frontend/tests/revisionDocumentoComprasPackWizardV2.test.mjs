import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  cantidadDocumentoVisible,
  packsCompraPuedenAvanzar,
  PASOS_WIZARD_REVISION,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

test('las cantidades canónicas se formatean sólo para la vista en español', () => {
  const casos = [
    ['10.000000', '10'],
    ['24.000000', '24'],
    ['10.500000', '10,5'],
    ['2.250000', '2,25'],
    ['1.234500', '1,2345'],
  ]
  for (const [valorInterno, visible] of casos) {
    const original = valorInterno
    assert.equal(cantidadDocumentoVisible(valorInterno), visible)
    assert.equal(valorInterno, original)
  }
})

test('la composición por artículo reemplaza la decisión binaria global', () => {
  assert.ok(PASOS_WIZARD_REVISION.includes('PACK_COMPRA_ARTICULOS'))
  assert.ok(!PASOS_WIZARD_REVISION.includes('INTERPRETACION_CANTIDAD'))
})

test('Paso 3.3 exige un Pack Compra válido para cada artículo', () => {
  const estado = {
    datosDraft: { lineas: [{ numeroLinea: 1, tipoLinea: 'ARTICULO' }] },
    lineas: {
      1: {
        actualizacionArticuloProveedor: { usarPackCompra: true, packCompra: '' },
        maestroArticuloProveedor: { relacionExiste: false },
      },
    },
    resolucionCantidadDocumento: { semanticaCantidad: 'PACK' },
  }
  assert.equal(packsCompraPuedenAvanzar(estado), false)
  assert.equal(packsCompraPuedenAvanzar({
    ...estado,
    lineas: {
      1: {
        ...estado.lineas[1],
        actualizacionArticuloProveedor: { usarPackCompra: true, packCompra: '6' },
      },
    },
  }), true)
})

test('la composición conserva legacy y ofrece la resolución nueva compacta', async () => {
  const componente = await readFile(new URL(
    '../src/components/documentos/SESComposicionArticulosWizard.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /datos\.lineas\.filter\(\(linea\) => linea\.tipoLinea === 'ARTICULO'\)/)
  assert.match(componente, /obtenerPackCompraEfectivo\(estadoLinea\)/)
  assert.match(componente, /¿Qué representa la Cantidad impresa\?/)
  assert.match(componente, /Otra forma de expresar la cantidad/)
  assert.match(componente, /obtenerResolucionPresentacionEfectiva/)
  assert.match(componente, /cantidadDocumentoVisible\(linea\.extraido\.cantidad\)/)
  assert.match(componente, /cantidadDocumentoVisible\(\s*presentacion\.unidadesPorPresentacion/)
  assert.match(componente, /1 presentación contiene/)
  assert.doesNotMatch(componente, /Precio de Costo|\bIVA\b|pie fiscal|economía/i)

  const resumen = await readFile(new URL(
    '../src/components/documentos/SESResumenInterpretacionWizard.jsx', import.meta.url,
  ), 'utf8')
  assert.match(resumen, /cantidadDocumentoVisible\(linea\.extraido\?\.cantidad\)/)
  assert.match(resumen, /cantidadDocumentoVisible\(\s*presentacion\?\.unidadesPorPresentacion/)
  assert.match(resumen, /cantidadDocumentoVisible\(estadoLinea\?\.resolucionCantidad/)
})
