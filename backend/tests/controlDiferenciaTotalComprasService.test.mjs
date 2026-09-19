import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CLASIFICACION_DIFERENCIA_TOTAL,
  clasificarDiferenciaTotal,
} from '../src/services/controlDiferenciaTotalComprasService.js'

const clasificar = (totalDocumental, totalCalculado) => clasificarDiferenciaTotal({
  totalDocumental,
  totalCalculado,
})

test('respeta los límites exactos de monto y porcentaje', () => {
  assert.equal(clasificar('100', '100').clasificacion, CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
  assert.equal(clasificar('100', '99.99').clasificacion, CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
  assert.equal(clasificar('100', '99.95').clasificacion, CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
  assert.equal(clasificar('100', '99.949999').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.REQUIERE_ACEPTACION)
  assert.equal(clasificar('100', '99').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.REQUIERE_ACEPTACION)
  assert.equal(clasificar('100', '98.999999').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.BLOQUEADA)
})

test('usa total absoluto, protege cero y conserva la regresión Trafigura', () => {
  assert.equal(clasificar('-100', '-99').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.REQUIERE_ACEPTACION)
  assert.equal(clasificar('0', '0').clasificacion, CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA)
  assert.equal(clasificar('0', '0.000001').clasificacion,
    CLASIFICACION_DIFERENCIA_TOTAL.BLOQUEADA)
  assert.deepEqual(clasificar('90205407.170000', '90205407.160000'), {
    clasificacion: CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA,
    diferenciaAbsoluta: '0.010000',
    porcentaje: '0.000000',
  })
})
