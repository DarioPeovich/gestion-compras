import assert from 'node:assert/strict'
import test from 'node:test'

import { avanceEmpresas, puedeActualizar, resumirCiclo } from '../src/components/admin/estadoDistribucion.js'

// Documento 10, secciones 21.5 y 21.6: las acciones habilitadas siguen al estado que informa el servidor.
test('el ciclo habilita sólo lo que corresponde en cada punto', () => {
  const piloto = { id: 'B', rol: 'PILOTO', version: 'v2', versionAprobada: null, empresaPilotoId: null, pilotoIniciadoEn: null }
  const alfa = { id: '1', razonSocial: 'Alfa', activa: true, instanciaId: 'A' }
  const beta = { id: '2', razonSocial: 'Beta', activa: true, instanciaId: 'A' }
  const mantenimientos = {}
  const ciclo = () => resumirCiclo(
    { instancias: [{ id: 'A', rol: 'ESTABLE', version: 'v1' }, piloto], empresas: [alfa, beta] },
    [alfa, beta].map((e) => ({ empresaId: e.id, razonSocial: e.razonSocial, estado: mantenimientos[e.id] ?? 'NINGUNO', peticiones: [] })),
  )

  assert.equal(ciclo().permitido.elegirPiloto, true)
  piloto.empresaPilotoId = '1'
  assert.equal(puedeActualizar(ciclo(), ciclo().activas[0]), false, 'sin confirmar el mantenimiento no se actualiza')
  mantenimientos[1] = 'LISTO'
  assert.equal(puedeActualizar(ciclo(), ciclo().activas[0]), true, 'la piloto no necesita aprobación')

  Object.assign(alfa, { instanciaId: 'B' })
  piloto.pilotoIniciadoEn = '2026-12-17T10:00:00Z'
  assert.deepEqual([ciclo().permitido.elegirPiloto, ciclo().permitido.aprobar], [false, false], 'habilitar primero')
  delete mantenimientos[1]
  assert.equal(ciclo().permitido.aprobar, true)
  assert.deepEqual([ciclo().incorporadas.length, ciclo().restantes.length], [0, 1])

  mantenimientos[2] = 'LISTO'
  assert.equal(puedeActualizar(ciclo(), ciclo().activas[1]), false, 'sin aprobación no entra otra empresa')
  piloto.versionAprobada = 'v2'
  assert.deepEqual([ciclo().permitido.todas, ciclo().permitido.suspender, ciclo().permitido.promover], [true, true, false])

  Object.assign(beta, { instanciaId: 'B' })
  assert.deepEqual(ciclo().porHabilitar.map((e) => e.id), ['2'])
  delete mantenimientos[2]
  assert.equal(ciclo().permitido.promover, true)
})

test('el resultado por empresa sale del informe del servidor, con el respaldo previo de cada una', () => {
  const operacion = {
    estado: 'REQUIERE_INTERVENCION',
    empresas: [{ id: '1', razonSocial: 'Alfa' }, { id: '2', razonSocial: 'Beta' }, { id: '3', razonSocial: 'Gama' }],
    informe: { trasladadas: [{ empresa: 'Alfa', respaldo: '/datos/respaldos/alfa.dump' }], fallida: { empresa: 'Beta', respaldo: 'r' }, pendientes: ['Gama'] },
  }
  const avance = avanceEmpresas(operacion, null)
  assert.deepEqual(avance.map((e) => e.situacion), ['Actualizada', 'Falló', 'Pendiente'])
  assert.deepEqual(avance.map((e) => e.respaldo), ['/datos/respaldos/alfa.dump', 'r', undefined])
})
