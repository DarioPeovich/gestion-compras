// Lectura de la actualización de SES Central (documento 10, sección 21.9, 6D.3): resultado, impedimentos y aviso de reconexión.
import assert from 'node:assert/strict'
import test from 'node:test'

import { avisoReconexion, impedimentoCentral, presentarActualizacionCentral, requiereRecarga } from '../src/components/admin/estadoCentral.js'

const infra = (cambios = {}) => ({
  ejecutor: { configurado: true, disponible: true, protocolo: 6 },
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

test('impedimentos: sin datos, ejecutor ausente o anterior a protocolo 6, operación en curso, distribución y empresas en PILOTO', () => {
  assert.equal(impedimentoCentral(infra(), null), '')
  assert.equal(impedimentoCentral(infra(), { estado: 'COMPLETADA' }), '')
  assert.match(impedimentoCentral(null, null), /Consultando/)
  assert.match(impedimentoCentral(infra({ ejecutor: { configurado: true, disponible: false, protocolo: null } }), null), /ejecutor del servidor no está disponible/)
  assert.match(impedimentoCentral(infra({ ejecutor: { configurado: false, disponible: false, protocolo: null } }), null), /ejecutor del servidor no está disponible/)
  for (const protocolo of [5, null, undefined]) {
    assert.match(impedimentoCentral(infra({ ejecutor: { configurado: true, disponible: true, protocolo } }), null), /anterior a esta función/, String(protocolo))
  }
  assert.match(impedimentoCentral(infra(), { estado: 'EN_CURSO' }), /en curso/)
  const conDistribucion = infra({ instancias: [{ id: 'A', rol: 'ESTABLE' }, { id: 'B', rol: 'PILOTO', empresasActivas: 0, distribucionEnCurso: true }] })
  assert.match(impedimentoCentral(conDistribucion, null), /evaluación o distribución de versión en curso/)
  const conEmpresas = infra({ instancias: [{ id: 'A', rol: 'ESTABLE' }, { id: 'B', rol: 'PILOTO', empresasActivas: 1, distribucionEnCurso: false }] })
  assert.match(impedimentoCentral(conEmpresas, null), /instancia B \(PILOTO\) tiene empresas activas/)
})

test('la falta de respuesta durante la actualización se explica como esperada sólo con la operación en curso', () => {
  assert.match(avisoReconexion({ estado: 'EN_CURSO' }, true), /es lo esperado/)
  assert.match(avisoReconexion({ estado: 'EN_CURSO' }, true), /no hace falta repetir el pedido/)
  assert.equal(avisoReconexion({ estado: 'EN_CURSO' }, false), '')
  assert.equal(avisoReconexion({ estado: 'COMPLETADA' }, true), '')
  assert.equal(avisoReconexion(null, true), '')
})

test('pide recargar sólo si la pantalla cargada no es la que corre en el servidor', () => {
  const completada = { estado: 'COMPLETADA', version: 'v2' }
  assert.equal(requiereRecarga(completada, 'v1', 'v2'), true, 'frontend anterior a la actualización')
  assert.equal(requiereRecarga(completada, 'v2', 'v2'), false, 'ya recargada: queda sólo el resultado histórico')
  assert.equal(requiereRecarga(completada, 'v3', 'v3'), false, 'instalación posterior con la pantalla al día')
  assert.equal(requiereRecarga(completada, 'v2', 'v3'), true, 'instalación posterior con la pantalla atrasada')
  // Sin el dato de infraestructura todavía: se usa provisionalmente el destino de la operación.
  assert.equal(requiereRecarga(completada, 'v1', null), true)
  assert.equal(requiereRecarga(completada, 'v2', null), false)
  // Compilación sin identidad: no se puede comparar y se mantiene la indicación.
  for (const sinIdentidad of [undefined, '']) assert.equal(requiereRecarga(completada, sinIdentidad, 'v2'), true)
  for (const estado of ['EN_CURSO', 'FALLIDA', 'REQUIERE_INTERVENCION']) {
    assert.equal(requiereRecarga({ estado, version: 'v2' }, 'v1', 'v2'), false, estado)
    assert.equal(requiereRecarga({ estado, version: 'v2' }, undefined, null), false, estado)
  }
  assert.equal(requiereRecarga(null, 'v1', 'v2'), false)
})
