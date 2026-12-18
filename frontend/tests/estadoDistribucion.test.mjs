import assert from 'node:assert/strict'
import test from 'node:test'

import { avanceEmpresas, puedeActualizar, resumirCiclo } from '../src/components/admin/estadoDistribucion.js'

// Documento 10, sección 21.5: el siguiente paso y las acciones habilitadas siguen al estado que informa el servidor.
test('el ciclo orienta cada paso y habilita sólo lo que corresponde', () => {
  const piloto = { id: 'B', rol: 'PILOTO', version: 'v2', versionAprobada: null, empresaPilotoId: null, pilotoIniciadoEn: null }
  const alfa = { id: '1', razonSocial: 'Alfa', activa: true, instanciaId: 'A' }
  const beta = { id: '2', razonSocial: 'Beta', activa: true, instanciaId: 'A' }
  const mantenimientos = {}
  const ciclo = () => resumirCiclo(
    { instancias: [{ id: 'A', rol: 'ESTABLE', version: 'v1' }, piloto], empresas: [alfa, beta] },
    [alfa, beta].map((e) => ({ empresaId: e.id, razonSocial: e.razonSocial, estado: mantenimientos[e.id] ?? 'NINGUNO', peticiones: [] })),
  )
  const paso = () => ciclo().titulo

  assert.equal(paso(), 'Elegir la empresa piloto')
  piloto.empresaPilotoId = '1'
  assert.equal(paso(), 'Anunciar el mantenimiento')
  mantenimientos[1] = 'BLOQUEADO'
  assert.equal(paso(), 'Confirmar el mantenimiento')
  mantenimientos[1] = 'LISTO'
  assert.equal(paso(), 'Actualizar la piloto')
  assert.equal(puedeActualizar(ciclo(), ciclo().activas[0]), true, 'la piloto no necesita aprobación')

  Object.assign(alfa, { instanciaId: 'B' })
  piloto.pilotoIniciadoEn = '2026-12-17T10:00:00Z'
  assert.equal(paso(), 'Habilitar la piloto')
  assert.deepEqual([ciclo().permitido.elegirPiloto, ciclo().permitido.aprobar], [false, false])
  delete mantenimientos[1]
  assert.equal(paso(), 'Validar y aprobar')
  assert.equal(ciclo().permitido.aprobar, true)

  mantenimientos[2] = 'LISTO'
  assert.equal(puedeActualizar(ciclo(), ciclo().activas[1]), false, 'sin aprobación no entra otra empresa')
  piloto.versionAprobada = 'v2'
  assert.equal(paso(), 'Distribuir')
  assert.deepEqual([ciclo().permitido.todas, ciclo().permitido.suspender, ciclo().permitido.promover], [true, true, false])

  Object.assign(beta, { instanciaId: 'B' })
  assert.equal(paso(), 'Habilitar las actualizadas')
  piloto.versionAprobada = null
  assert.equal(paso(), 'Reanudar la distribución')
  piloto.versionAprobada = 'v2'
  delete mantenimientos[2]
  assert.equal(paso(), 'Promover la versión')
  assert.equal(ciclo().permitido.promover, true)
})

test('el resultado por empresa sale del informe del servidor', () => {
  const operacion = {
    estado: 'REQUIERE_INTERVENCION',
    empresas: [{ id: '1', razonSocial: 'Alfa' }, { id: '2', razonSocial: 'Beta' }, { id: '3', razonSocial: 'Gama' }],
    informe: { trasladadas: [{ empresa: 'Alfa' }], fallida: { empresa: 'Beta', respaldo: 'r' }, pendientes: ['Gama'] },
  }
  assert.deepEqual(avanceEmpresas(operacion, null).map((e) => e.situacion), ['Actualizada', 'Falló', 'Pendiente'])
})
