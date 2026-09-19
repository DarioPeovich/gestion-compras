import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  CLASIFICACION_DIFERENCIA_TOTAL,
  clasificarDiferenciaTotal,
} from '../src/components/comprobantes/nuevoComprobanteDiferenciaTotal.js'

const clasificar = (totalDocumental, totalCalculado) => clasificarDiferenciaTotal({
  totalDocumental,
  totalCalculado,
})

test('clasifica límites monetarios exactos sin Number', () => {
  assert.equal(clasificar('100.000000', '100.000000').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
  assert.equal(clasificar('100.000000', '99.990000').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
  assert.equal(clasificar('100.000000', '99.950000').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
  assert.equal(clasificar('100.000000', '99.949999').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.REQUIERE_ACEPTACION)
})

test('el uno por ciento es inclusivo y una fracción mayor bloquea', () => {
  assert.equal(clasificar('100.000000', '99.500000').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.REQUIERE_ACEPTACION)
  assert.equal(clasificar('100.000000', '99.000000').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.REQUIERE_ACEPTACION)
  assert.equal(clasificar('100.000000', '98.999999').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.BLOQUEADA)
})

test('usa valor absoluto documental y protege el total cero', () => {
  assert.equal(clasificar('-100.000000', '-99.000000').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.REQUIERE_ACEPTACION)
  assert.equal(clasificar('0.000000', '0.000000').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
  assert.equal(clasificar('0.000000', '0.000001').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.BLOQUEADA)
})

test('Trafigura queda en tolerancia automática', () => {
  assert.deepEqual(clasificar('90205407.170000', '90205407.160000'), {
    clasificacion: CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA,
    diferenciaAbsoluta: '0.010000',
    porcentaje: '0.000000',
  })
})

test('BLOQUEADA abre un diálogo persistente informativo y corta antes del registro', async () => {
  const [comprobante, dialogo] = await Promise.all([
    readFile(new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/ui/feedback/SESConfirmDialog.jsx', import.meta.url), 'utf8'),
  ])

  assert.match(comprobante, /CLASIFICACION_DIFERENCIA_TOTAL\.BLOQUEADA\) \{\s*setBloqueoDiferenciaAbierto\(true\);\s*return;/)
  assert.doesNotMatch(comprobante, /BLOQUEADA\) \{[\s\S]*?showToast\(/)
  assert.match(comprobante, /open=\{bloqueoDiferenciaAbierto\}\s*variant="danger"\s*title="No se puede registrar el comprobante"/)
  assert.match(comprobante, /Total SES: \$ \{fmt3\(totalCalculado\)\}/)
  assert.match(comprobante, /Total Final Documental: \$ \{fmt3\(totalManual\)\}/)
  assert.match(comprobante, /Diferencia: \$ \{fmt3\(controlDiferenciaTotal\?\.diferenciaAbsoluta\)\}/)
  assert.match(comprobante, /Diferencia porcentual: \{fmt3\(controlDiferenciaTotal\?\.porcentaje\)\}%/)
  assert.match(comprobante, /confirmLabel="Entendido"[\s\S]*dismissible=\{false\}[\s\S]*onConfirm=\{\(\) => setBloqueoDiferenciaAbierto\(false\)\}/)
  const dialogoBloqueo = comprobante.slice(
    comprobante.indexOf('open={bloqueoDiferenciaAbierto}'),
    comprobante.indexOf('open={confirmacionDiferenciaAbierta}'),
  )
  assert.doesNotMatch(dialogoBloqueo, /Aceptar|Registrar|Continuar|onCancel/)
  assert.match(dialogo, /if \(event\.key === "Escape" && dismissible && !loading\) onCancel\(\)/)
  assert.match(dialogo, /\{dismissible && \([\s\S]*\{cancelLabel\}/)
  assert.match(dialogo, /variant = "default"[\s\S]*confirmVariant = "primary"/)
  assert.match(dialogo, /isDanger && \([\s\S]*TriangleAlert/)
  assert.match(dialogo, /variant=\{confirmVariant\}/)
})

test('los diálogos destructivos existentes conservan botón danger y apariencia normal', async () => {
  const fuentes = await Promise.all([
    '../src/components/documentos/DocumentosComprasPage.jsx',
    '../src/components/documentos/RevisionDocumentoComprasPage.jsx',
    '../src/components/comprobantes/SESFooterActions.jsx',
  ].map((ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')))

  for (const fuente of fuentes) {
    assert.match(fuente, /<SESConfirmDialog[\s\S]*confirmVariant="danger"/)
    assert.doesNotMatch(fuente, /<SESConfirmDialog[\s\S]*variant="danger"/)
  }
})
