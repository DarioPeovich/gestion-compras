import assert from 'node:assert/strict'
import test from 'node:test'

import {
  detalleErrorIngresoDocumento,
  mensajeErrorIngresoDocumento,
  mensajesAdvertenciasPrecarga,
  puedeContinuarIngresoDocumento,
  revisionDocumentalPersistida,
  rutaIngresoDocumentoCompras,
  rutaRevisionDocumentoCompras,
} from '../src/components/documentos/ingresoDocumentoComprasState.js'

const datosResueltos = () => ({
  tipoDocumento: { estadoResolucion: 'RESUELTO', codigoSesResuelto: 'FacCmp_A' },
  proveedorResuelto: { estado: 'RESUELTO', proveedorId: 20 },
  lineas: [
    { tipoLinea: 'ARTICULO', resolucionArticulo: { estado: 'RESUELTO', articuloId: 6 } },
    { tipoLinea: 'CONCEPTO', resolucionArticulo: { estado: 'NO_APLICA', articuloId: null } },
  ],
})

test('construye rutas persistentes usando exclusivamente documentoId', () => {
  assert.equal(rutaIngresoDocumentoCompras('abc 123'), '/documentos-compras/abc%20123/ingresar')
  assert.equal(rutaRevisionDocumentoCompras('abc 123'), '/documentos-compras/abc%20123/revisar')
})

test('reconoce revisión persistida completa y pendiente después de F5', () => {
  assert.equal(revisionDocumentalPersistida({
    documento: { estado: 'PENDIENTE' },
    datos: datosResueltos(),
  }), true)
})

test('no considera persistida una revisión incompleta o un documento procesado', () => {
  const incompleta = datosResueltos()
  incompleta.lineas[0].resolucionArticulo = { estado: 'PENDIENTE', articuloId: null }
  assert.equal(revisionDocumentalPersistida({ documento: { estado: 'PENDIENTE' }, datos: incompleta }), false)
  assert.equal(revisionDocumentalPersistida({ documento: { estado: 'PROCESADO' }, datos: datosResueltos() }), false)
})

test('sólo permite continuar con revisión persistida, completa, limpia y pendiente', () => {
  const base = {
    documento: { estado: 'PENDIENTE', listoParaRegistrar: true },
    revisionPersistida: true,
    dirty: false,
    progreso: { completa: true },
  }
  assert.equal(puedeContinuarIngresoDocumento(base), true)
  assert.equal(puedeContinuarIngresoDocumento({ ...base, revisionPersistida: false }), false)
  assert.equal(puedeContinuarIngresoDocumento({ ...base, dirty: true }), false)
  assert.equal(puedeContinuarIngresoDocumento({
    ...base, documento: { estado: 'PENDIENTE', listoParaRegistrar: false },
  }), false)
  assert.equal(puedeContinuarIngresoDocumento({ ...base, progreso: { completa: false } }), false)
  assert.equal(puedeContinuarIngresoDocumento({ ...base, documento: { estado: 'PROCESADO' } }), false)
})

test('presenta error funcional seguro y conserva warnings con mensaje', () => {
  assert.equal(mensajeErrorIngresoDocumento(new Error('Proveedor no disponible')), 'Proveedor no disponible')
  assert.equal(mensajeErrorIngresoDocumento({}), 'No se pudo preparar el comprobante desde el documento.')
  assert.deepEqual(mensajesAdvertenciasPrecarga({
    advertencias: [
      { codigo: 'TECNICO', mensaje: 'Revisar período fiscal.' },
      { codigo: 'TECNICO_OTRA_LINEA', mensaje: 'Revisar período fiscal.' },
      { codigo: 'SIN_MENSAJE' },
    ],
  }), ['Revisar período fiscal.'])
})

test('un error de moneda explica dónde corregirlo', () => {
  assert.deepEqual(detalleErrorIngresoDocumento({
    codigo: 'MONEDA_NO_SOPORTADA',
    message: 'La moneda SUG no está soportada por el formulario actual',
  }), {
    mensaje: 'La moneda SUG no está soportada por el formulario actual',
    accionRevision: 'Corregir moneda en revisión',
    ayuda: 'En el paso Encabezado, abrí “Editar datos”, corregí Moneda y confirmá nuevamente la interpretación.',
  })
})
