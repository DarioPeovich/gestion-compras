// Lectura de la actualización de SES Central (documento 10, sección 21.9, 6D.3): resultado, impedimentos, candidatas y aviso de reconexión.
import assert from 'node:assert/strict'
import test from 'node:test'

import { avisoReconexion, candidatasCentral, impedimentoCentral, presentarActualizacionCentral } from '../src/components/admin/estadoCentral.js'

const infra = (cambios = {}) => ({
  ejecutor: { configurado: true, disponible: true, protocolo: 5 },
  central: { version: 'v1' },
  instancias: [{ id: 'A', rol: 'ESTABLE', empresasActivas: 2, distribucionEnCurso: false }, { id: 'B', rol: 'PILOTO', empresasActivas: 0, distribucionEnCurso: false }],
  ...cambios,
})

test('distingue los cuatro desenlaces a partir del estado que guarda el ejecutor', () => {
  assert.deepEqual(presentarActualizacionCentral({ estado: 'EN_CURSO' }), { tono: 'curso', titulo: 'Actualización de SES Central en curso' })
  assert.equal(presentarActualizacionCentral({ estado: 'COMPLETADA' }).tono, 'exito')
  assert.deepEqual(presentarActualizacionCentral({ estado: 'FALLIDA', pasos: [{ texto: 'Verificando SES Central' }] }), { tono: 'recuperada', titulo: 'No se actualizó: no se modificó SES Central' })
  assert.deepEqual(presentarActualizacionCentral({ estado: 'FALLIDA', pasos: [{ texto: 'Recuperando la versión anterior' }] }), { tono: 'recuperada', titulo: 'No se actualizó: se recuperó la versión anterior' })
  assert.deepEqual(presentarActualizacionCentral({ estado: 'REQUIERE_INTERVENCION' }), { tono: 'intervencion', titulo: 'La actualización de SES Central requiere intervención' })
  assert.equal(presentarActualizacionCentral(null).tono, 'intervencion', 'sin estado reconocible no se afirma que salió bien')
})

test('impedimentos: sin datos, ejecutor ausente o anterior a protocolo 5, operación en curso, distribución y empresas en PILOTO', () => {
  assert.equal(impedimentoCentral(infra(), null), '')
  assert.equal(impedimentoCentral(infra(), { estado: 'COMPLETADA' }), '')
  assert.match(impedimentoCentral(null, null), /Consultando/)
  assert.match(impedimentoCentral(infra({ ejecutor: { configurado: true, disponible: false, protocolo: null } }), null), /ejecutor del servidor no está disponible/)
  assert.match(impedimentoCentral(infra({ ejecutor: { configurado: false, disponible: false, protocolo: null } }), null), /ejecutor del servidor no está disponible/)
  for (const protocolo of [4, null, undefined]) {
    assert.match(impedimentoCentral(infra({ ejecutor: { configurado: true, disponible: true, protocolo } }), null), /anterior a esta función/, String(protocolo))
  }
  assert.match(impedimentoCentral(infra(), { estado: 'EN_CURSO' }), /en curso/)
  const conDistribucion = infra({ instancias: [{ id: 'A', rol: 'ESTABLE' }, { id: 'B', rol: 'PILOTO', empresasActivas: 0, distribucionEnCurso: true }] })
  assert.match(impedimentoCentral(conDistribucion, null), /evaluación o distribución de versión en curso/)
  const conEmpresas = infra({ instancias: [{ id: 'A', rol: 'ESTABLE' }, { id: 'B', rol: 'PILOTO', empresasActivas: 1, distribucionEnCurso: false }] })
  assert.match(impedimentoCentral(conEmpresas, null), /instancia B \(PILOTO\) tiene empresas activas/)
})

test('no se ofrece la versión que ya ejecuta SES Central', () => {
  const publicadas = [{ version: 'v1' }, { version: 'v2' }, { version: 'v3' }]
  assert.deepEqual(candidatasCentral(publicadas, 'v1').map((v) => v.version), ['v2', 'v3'])
  assert.deepEqual(candidatasCentral(null, 'v1'), [])
  assert.equal(candidatasCentral(publicadas, null).length, 3)
})

test('la falta de respuesta durante la actualización se explica como esperada sólo con la operación en curso', () => {
  assert.match(avisoReconexion({ estado: 'EN_CURSO' }, true), /es lo esperado/)
  assert.match(avisoReconexion({ estado: 'EN_CURSO' }, true), /no hace falta repetir el pedido/)
  assert.equal(avisoReconexion({ estado: 'EN_CURSO' }, false), '')
  assert.equal(avisoReconexion({ estado: 'COMPLETADA' }, true), '')
  assert.equal(avisoReconexion(null, true), '')
})
