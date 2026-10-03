import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  packsCompraPuedenAvanzar,
  PASOS_WIZARD_REVISION,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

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

test('la composición admite unidad individual o pack y reutiliza el valor efectivo', async () => {
  const componente = await readFile(new URL(
    '../src/components/documentos/SESComposicionArticulosWizard.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /datos\.lineas\.filter\(\(linea\) => linea\.tipoLinea === 'ARTICULO'\)/)
  assert.match(componente, /obtenerPackCompraEfectivo\(estadoLinea\)/)
  assert.match(componente, /Usá 1 cuando el proveedor factura unidades individuales/)
  assert.match(componente, /1 presentación contiene/)
  assert.doesNotMatch(componente, /Precio de Costo|IVA|pie fiscal|economía/i)
})
