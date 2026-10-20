import assert from 'node:assert/strict'
import test from 'node:test'

import {
  marcarRenglonComoArticulo,
  marcarRenglonComoConcepto,
  reclasificarRenglon,
  renglonReclasificadoPorOperador,
} from '../../frontend/src/components/documentos/clasificacionRenglonOperador.js'
import {
  huellaEvidenciaRenglon,
  huellasEvidenciaRenglones,
  motivoClasificacionRenglonesInvalida,
} from '../src/utils/clasificacionRenglonesConfirmada.js'

// Matching (sin IA): reclasificación del renglón por el operador en AMBOS sentidos. La huella de la
// evidencia la emite el backend (sin criptografía propia en el navegador) y el backend la vuelve a
// validar al confirmar.

const linea = (numeroLinea, tipoLinea = 'ARTICULO', cambios = {}) => ({
  numeroLinea,
  tipoLinea,
  extraido: {
    codigoProveedor: `P-${numeroLinea}`,
    descripcion: `Renglón ${numeroLinea} — ñandú «servicio»`,
    unidad: 'UN',
    cantidad: '1.000',
    valoresEconomicosObservados: [{ ordenColumna: 4, valorObservado: '1.234,50', valorDecimal: '1234.50' }],
    valoresColumnasDetalleObservados: [{ ordenColumna: 2, valorObservado: 'x', valorDecimal: null }],
  },
  resolucionArticulo: { estado: tipoLinea === 'ARTICULO' ? 'PENDIENTE' : 'NO_APLICA', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null },
  ...cambios,
})
const datos = () => ({ schemaVersion: 'compras_documento_v2', lineas: [linea(1), linea(2), linea(3, 'CONCEPTO')] })
const estado = () => {
  const persistidos = datos()
  return {
    datosDraft: structuredClone(persistidos),
    huellasEvidencia: huellasEvidenciaRenglones(persistidos),
    lineas: Object.fromEntries([1, 2, 3].map((n) => [n, {
      tipoLinea: n === 3 ? 'CONCEPTO' : 'ARTICULO', sugerencia: n === 3 ? null : { articulo: { articuloId: 50 + n } },
      seleccionado: n === 3 ? null : { articuloId: 50 + n }, confirmado: n === 3, candidatos: [], solicitado: true, cargando: false,
      maestroArticuloProveedor: { estado: 'CARGADO' }, actualizacionArticuloProveedor: {},
    }])),
  }
}

test('el backend emite una huella por renglón, idéntica a la que valida al confirmar', () => {
  const huellas = huellasEvidenciaRenglones(datos())
  assert.deepEqual(Object.keys(huellas).map(Number), [1, 2, 3])
  assert.equal(huellas[2], huellaEvidenciaRenglon(linea(2)))
  assert.match(huellas[1], /^[0-9a-f]{64}$/)
})

test('artículo → concepto: decisión registrada con la huella del backend y aceptada al confirmar', () => {
  const marcado = marcarRenglonComoConcepto(estado(), 2)
  assert.equal(marcado.datosDraft.lineas[1].tipoLinea, 'CONCEPTO')
  assert.equal(marcado.datosDraft.lineas[1].resolucionArticulo.estado, 'NO_APLICA')
  assert.deepEqual(marcado.datosDraft.lineas[1].extraido, linea(2).extraido, 'la evidencia no cambia')
  assert.deepEqual(marcado.datosDraft.clasificacionRenglonesConfirmada.renglones, [
    { numeroLinea: 2, tipoLinea: 'CONCEPTO', tipoLineaDocumental: 'ARTICULO', huellaEvidencia: huellaEvidenciaRenglon(linea(2)), origen: 'OPERADOR' },
  ])
  assert.equal(marcado.lineas[2].confirmado, true)
  assert.equal(motivoClasificacionRenglonesInvalida({ datosPersistidos: datos(), datosConfirmados: marcado.datosDraft }), null)
})

test('concepto → artículo: el OCR no decide definitivamente; el renglón queda pendiente de asociar', () => {
  const marcado = marcarRenglonComoArticulo(estado(), 3)
  assert.equal(marcado.datosDraft.lineas[2].tipoLinea, 'ARTICULO')
  assert.equal(marcado.datosDraft.lineas[2].resolucionArticulo.estado, 'PENDIENTE')
  assert.deepEqual(marcado.datosDraft.clasificacionRenglonesConfirmada.renglones, [
    { numeroLinea: 3, tipoLinea: 'ARTICULO', tipoLineaDocumental: 'CONCEPTO', huellaEvidencia: huellaEvidenciaRenglon(linea(3, 'CONCEPTO')), origen: 'OPERADOR' },
  ])
  assert.equal(marcado.lineas[3].tipoLinea, 'ARTICULO')
  assert.equal(marcado.lineas[3].confirmado, false, 'requiere asociar un artículo')
  assert.equal(marcado.lineas[3].solicitado, false, 'pide sugerencias')
  assert.equal(motivoClasificacionRenglonesInvalida({ datosPersistidos: datos(), datosConfirmados: marcado.datosDraft }), null)
})

test('volver al tipo del documento quita la decisión y restaura exactamente el renglón', () => {
  const ida = marcarRenglonComoConcepto(estado(), 2)
  const vuelta = marcarRenglonComoArticulo(ida, 2)
  assert.deepEqual(vuelta.datosDraft.lineas[1], linea(2))
  assert.equal(Object.hasOwn(vuelta.datosDraft, 'clasificacionRenglonesConfirmada'), false)
  assert.equal(renglonReclasificadoPorOperador(vuelta.datosDraft, 2), false)
  assert.deepEqual(vuelta.lineas[2].seleccionado, { articuloId: 52 }, 'vuelve a la sugerencia original sin confirmar')
  assert.equal(vuelta.lineas[2].confirmado, false)
  const conceptoIdaVuelta = marcarRenglonComoConcepto(marcarRenglonComoArticulo(estado(), 3), 3)
  assert.deepEqual(conceptoIdaVuelta.datosDraft.lineas[2], linea(3, 'CONCEPTO'))
})

test('sin huella emitida por el backend no se reclasifica; evidencia corregida → el backend rechaza', () => {
  const sinHuellas = { ...estado(), huellasEvidencia: {} }
  assert.throws(() => reclasificarRenglon(sinHuellas, 2, 'CONCEPTO'), /evidencia del renglón/)
  const marcado = marcarRenglonComoConcepto(estado(), 2)
  const persistidos = datos()
  persistidos.lineas[1].extraido.descripcion = 'Corregido en Verificación Documental'
  assert.equal(motivoClasificacionRenglonesInvalida({ datosPersistidos: persistidos, datosConfirmados: marcado.datosDraft }), 'HUELLA_OBSOLETA')
})
