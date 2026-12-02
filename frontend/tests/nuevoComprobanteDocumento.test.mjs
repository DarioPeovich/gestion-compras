import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  agregarDocumentoAlPayload,
  completarRegistroExitoso,
  MENSAJE_RESULTADO_INCIERTO,
  RESULTADOS_REGISTRO,
  clasificarRegistro,
  mensajeErrorIntegracion,
  esConflictoCierreDocumento,
} from '../src/components/comprobantes/nuevoComprobanteDocumento.js'

test('el alta manual no agrega documento_id', () => {
  const payload = { proveedor_id: 10 }
  assert.strictEqual(agregarDocumentoAlPayload(payload, null), payload)
  assert.deepEqual(agregarDocumentoAlPayload(payload, '  '), payload)
})

test('el flujo documental agrega únicamente su documento_id', () => {
  const payload = agregarDocumentoAlPayload(
    { proveedor_id: 10 },
    ' 11111111-1111-4111-8111-111111111111 ',
  )
  assert.deepEqual(payload, {
    proveedor_id: 10,
    documento_id: '11111111-1111-4111-8111-111111111111',
  })
})

test('sólo un 409 del flujo documental exige abandonar el formulario', () => {
  const documentoId = '11111111-1111-4111-8111-111111111111'
  assert.equal(
    esConflictoCierreDocumento(409, 'DOCUMENTO_CIERRE_CONFLICTO', documentoId),
    true,
  )
  assert.equal(esConflictoCierreDocumento(409, undefined, documentoId), false)
  assert.equal(
    esConflictoCierreDocumento(400, 'DOCUMENTO_CIERRE_CONFLICTO', documentoId),
    false,
  )
  assert.equal(esConflictoCierreDocumento(409, 'DOCUMENTO_CIERRE_CONFLICTO', null), false)
})

test('un 409 fiscal con documentoId no se clasifica como cierre documental', () => {
  assert.equal(
    esConflictoCierreDocumento(409, undefined, '11111111-1111-4111-8111-111111111111'),
    false,
  )
})

for (const status of [201, 202]) {
  test(`registro documental HTTP ${status} usa onRegistrado sin cancelar`, () => {
    const llamadas = []
    const resultado = { status, registrado: true }
    completarRegistroExitoso({
      resultado,
      onRegistrado: (data) => llamadas.push(['registrado', data]),
      onCancelar: () => llamadas.push(['cancelado']),
    })
    assert.deepEqual(llamadas, [['registrado', resultado]])
  })
}

test('sin onRegistrado conserva la salida legacy por onCancelar', () => {
  const llamadas = []
  completarRegistroExitoso({
    resultado: { status: 201 },
    onCancelar: () => llamadas.push('cancelado'),
  })
  assert.deepEqual(llamadas, ['cancelado'])
})

test('cancelar el formulario sigue usando onCancelar sin involucrar onRegistrado', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /<SESFooterActions\s+[\s\S]*?onCancelar=\{onCancelar\}/)
  assert.doesNotMatch(source, /<SESFooterActions\s+[\s\S]*?onRegistrado=/)
})

test('la diferencia documental usa control explícito y el payload conserva el pie fiscal', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /clasificarDiferenciaTotal/)
  assert.match(source, /acepta_diferencia_calculo: true/)
  assert.match(source, /confirmacionDiferenciaAbierta/)
  assert.match(source, /CLASIFICACION_DIFERENCIA_TOTAL\.BLOQUEADA/)
  assert.match(source, /CLASIFICACION_DIFERENCIA_TOTAL\.REQUIERE_ACEPTACION/)
  assert.match(source, /confirmarSinActualizarStock[\s\S]*continuarConControlDiferencia/)
  assert.match(source, /registrarComprobante\(\{ aceptaDiferenciaCalculo: true \}\)/)
  assert.match(source, /subtotal = toNum\(totalBaseFilas\)/)
  assert.match(source, /total = totalManual/)
  assert.match(source, /calcularDiferenciaVisual\(totalManual, totalCalculado\)/)
})

test('el IVA fiscal es editable en el resumen detallado y simplificado', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/SESResumenSection.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /value=\{f\.importe_iva\}/)
  assert.match(source, /updateIvaFila\(idx, "importe_iva"/)
  assert.match(source, /onValueChange=\{\(v, sourceInfo\)/)
})

test('los callbacks fiscales distinguen eventos del operador de cambios de props', async () => {
  const [formulario, resumen] = await Promise.all([
    readFile(new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/comprobantes/SESResumenSection.jsx', import.meta.url), 'utf8'),
  ])
  assert.match(formulario, /esEdicionFiscalDelOperador\(sourceInfo\)/)
  assert.match(formulario, /ivaFiscalEditadoRef = useRef\(\{ base: false, importe: false \}\)/)
  assert.match(resumen, /actualizarPieFiscal\("icl", v\.floatValue \?\? 0, sourceInfo\)/)
  assert.match(resumen, /actualizarPieFiscal\("idc", v\.floatValue \?\? 0, sourceInfo\)/)
  assert.match(resumen, /actualizarPieFiscal\("imp_interno", v\.floatValue \?\? 0, sourceInfo\)/)
})

test('Simplificado mantiene Total impreso independiente y propone IVA por fila', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /calcularImporteIvaFiscalPropuesto\(/)
  assert.match(source, /total = totalManual/)
  assert.doesNotMatch(source, /setTotalManual\(totalCalculado\)/)
})

test('la UI presenta Total, Total impreso, ayuda y Diferencia', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/SESResumenSection.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, />Total:<\/span>/)
  assert.match(source, /Total impreso:/)
  assert.match(source, /Ingrese el total impreso en la factura\./)
  assert.match(source, /Diferencia: \$ \{fmt3\(diferencia\)\}/)
  assert.doesNotMatch(source, /Suma calculada:/)
  assert.doesNotMatch(source, /Total factura:/)
})

test('Imp. Interno queda read-only únicamente cuando deriva de ICL e IDC', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/SESResumenSection.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /disabled=\{impuestoInternoDerivado\}/)
  assert.match(source, /ErrMsg campo="impInternoFiscal"/)
})

test('el comprobante mixto valida que II no sea menor que ICL más IDC', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /impuestoInternoMixtoEsConsistente\(pieOtros\)/)
  assert.match(source, /errs\.impInternoFiscal = "El Impuesto Interno no puede ser menor que ICL más IDC\."/)
  assert.match(source, /validarImpuestosFiscales\(errs\)/)
})

test('Factura y Nota de Crédito exigen Total impreso sin afectar documentos sin ítems', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /if \(llevaItems\)[\s\S]*?errs\.totalManual = "Ingresá el Total impreso\."/)
  assert.match(source, /if \(esRemito\)[\s\S]*?validarRemito\(errs\)[\s\S]*?return Object\.keys\(errs\)\.length === 0/)
  assert.match(source, /if \(!llevaItems\)[\s\S]*?errs\.importeTotal = "Ingresá el importe total"/)
})

test('IngresoDocumentoComprasPage separa cancelación y registro exitoso', async () => {
  const source = await readFile(
    new URL('../src/components/documentos/IngresoDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /<NuevoComprobante[\s\S]*documentoId=\{idValido\}/)
  assert.match(source, /onCancelar=\{\(\) => navigate\(rutaRevision\)\}/)
  assert.match(source, /onRegistrado=\{\(\) => navigate\('\/documentos-compras'\)\}/)
})

test('OCR v2 muestra Volver a revisión sin cambiar la acción de cancelación', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /schemaVersion === "compras_documento_v2"[\s\S]*?"Volver a revisión"/)
  assert.match(source, /cancelarLabel=/)
  assert.match(source, /onCancelar=\{onCancelar\}/)
})

test('NuevoComprobante registra tributos adicionales con su identidad SES', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /tributosAdicionales\.map\(\(tributo\) =>/)
  assert.match(source, /tributo_id:\s*tributo\.tributoSesId/)
  assert.match(source, /tributos_roles_id:\s*tributo\.tributosRolesID/)
  assert.match(source, /\{ tributos: tributosBody \}/)
  assert.match(source, /\{ percepciones: percepcionesBody \}/)
})

test('NuevoComprobante sólo informa éxito con la integración confirmada y sale ante 409 documental', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /agregarDocumentoAlPayload\(body, documentoId\)/)
  assert.match(source, /const tipoResultado = clasificarRegistro\(\{ status: res\?\.status, data \}\)/)
  assert.match(source, /esConflictoCierreDocumento\(res\.status, data\.codigo, documentoId\).*onCancelar\(\)/)
  assert.match(source, /showToast\([\s\S]*completarRegistroExitoso\(\{ resultado: data, onRegistrado, onCancelar \}\)/)
  assert.doesNotMatch(source, /if \(esOCR\)/)
})

// ── Resultado de la registración e integración con SES Gestión Ventas ──────────────────────────────────────────────────────────────────
test('sólo APLICADA o NO_REQUIERE son éxito; 202 / PENDIENTE es advertencia', () => {
  const { EXITO, PENDIENTE } = RESULTADOS_REGISTRO
  assert.equal(clasificarRegistro({ status: 201, data: { ok: true, estadoIntegracion: 'APLICADA' } }), EXITO)
  assert.equal(clasificarRegistro({ status: 201, data: { ok: true, estadoIntegracion: 'NO_REQUIERE' } }), EXITO)
  assert.equal(clasificarRegistro({ status: 202, data: { ok: true, registrado: true, estadoIntegracion: 'PENDIENTE' } }), PENDIENTE)
  assert.equal(clasificarRegistro({ status: 202, data: { ok: true } }), PENDIENTE)
  assert.equal(clasificarRegistro({ status: 201, data: { ok: true, estadoIntegracion: 'PENDIENTE' } }), PENDIENTE)
})

test('error confirmado de integración, rechazo de validación y resultado incierto se distinguen', () => {
  const { ERROR_INTEGRACION, RECHAZADO, INCIERTO } = RESULTADOS_REGISTRO
  assert.equal(clasificarRegistro({ status: 502, data: { ok: false, estadoIntegracion: 'ERROR' } }), ERROR_INTEGRACION)
  for (const status of [400, 404, 409, 422, 503]) assert.equal(clasificarRegistro({ status, data: { ok: false, error: 'x' } }), RECHAZADO)
  for (const caso of [
    {}, // corte de red: no hubo respuesta
    { status: 201, data: null }, // cuerpo ilegible
    { status: 502, data: null }, // página de error de un intermediario
    { status: 500, data: { ok: false, error: 'Error interno del servidor' } },
    { status: 504, data: { ok: false } },
    { status: 200, data: { cualquier: 'cosa' } },
  ]) assert.equal(clasificarRegistro(caso), INCIERTO, JSON.stringify(caso))
})

test('los mensajes informan causa y operación, y piden verificar antes de reintentar', () => {
  const mensaje = mensajeErrorIntegracion({ error: 'WinDev rechazó la actualización', detalle: 'operacionID es requerido', operacionID: 'abc-123' })
  assert.match(mensaje, /NO se registró/)
  assert.match(mensaje, /Causa: operacionID es requerido/)
  assert.match(mensaje, /Referencia de la operación: abc-123/)
  assert.doesNotMatch(mensajeErrorIntegracion({}), /Causa|Referencia|undefined/)
  assert.match(MENSAJE_RESULTADO_INCIERTO, /verificá si fue registrado/)
})

test('la advertencia de integración pendiente es obligatoria, sin éxito y sin explicar la reconciliación', async () => {
  const source = await readFile(new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url), 'utf8')
  const rama = /if \(tipoResultado === RESULTADOS_REGISTRO\.PENDIENTE\) \{([\s\S]*?)\r?\n      \}\r?\n      showToast/.exec(source)?.[1]
  assert.ok(rama, 'la rama pendiente sale antes del aviso de éxito')
  assert.match(rama, /setIntegracionPendiente\(/)
  assert.match(rama, /return;/)
  assert.doesNotMatch(rama, /showToast|completarRegistroExitoso/)
  const dialogo = /<SESConfirmDialog\s+open=\{integracionPendiente != null\}([\s\S]*?)\/>\s+<SESConfirmDialog/.exec(source)?.[1]
  assert.match(dialogo, /dismissible=\{false\}/)
  assert.match(dialogo, /registrado en Compras, pero no se pudo confirmar su integración con SES Gestión Ventas/)
  assert.match(dialogo, /Los costos y el stock podrían no haberse actualizado/)
  assert.match(dialogo, /No vuelvas a registrar este comprobante\. Comunicate con el responsable del sistema/)
  assert.doesNotMatch(dialogo, /reconcili|WinDev|HFSQL/i)
  assert.match(source, /if \(integracionPendiente\) return;/)
})
