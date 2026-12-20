import assert from 'node:assert/strict'
import test from 'node:test'

import { describirRespaldo, empresasRespaldables, filtrarRespaldos, formatearTamano, opcionesFiltro, presentarRespaldo } from '../src/components/admin/estadoRespaldos.js'

// Documento 10, sección 21.7 (6D.1): qué se ofrece y cómo se muestran los respaldos. Las reglas de fondo las exige el servidor.
const R = (archivo, extra) => ({ archivo, base: 'compras_a', tipo: 'empresa', empresa: 'Alfa SA', creadoEn: '2026-12-01T10:00:00.000Z', bytes: 2048, documentos: 3, conManifiesto: true, ...extra })
const respaldos = [
  R('a1.dump'), R('a2.dump'), R('b1.dump', { base: 'compras_b', empresa: 'Beta SRL' }),
  R('g1.dump', { base: 'ses_global', tipo: 'global', empresa: null, documentos: null }),
  R('viejo.dump', { base: null, tipo: null, empresa: null, conManifiesto: false }),
]

test('el filtro ofrece todos, ses_global y cada empresa con respaldos, y filtra', () => {
  assert.deepEqual(opcionesFiltro(respaldos).map((o) => o.valor), ['todos', 'global', 'empresa:Alfa SA', 'empresa:Beta SRL'])
  assert.deepEqual(filtrarRespaldos(respaldos, 'todos').length, 5)
  assert.deepEqual(filtrarRespaldos(respaldos, 'global').map((r) => r.archivo), ['g1.dump'])
  assert.deepEqual(filtrarRespaldos(respaldos, 'empresa:Alfa SA').map((r) => r.archivo), ['a1.dump', 'a2.dump'])
  assert.deepEqual(filtrarRespaldos(respaldos, 'empresa:Nadie'), [])
})

test('la lista identifica el origen y la base, también sin manifiesto', () => {
  assert.deepEqual([describirRespaldo(respaldos[0]).origen, describirRespaldo(respaldos[0]).baseTexto], ['Alfa SA', 'compras_a'])
  assert.deepEqual([describirRespaldo(respaldos[3]).origen, describirRespaldo(respaldos[3]).baseTexto], ['ses_global', 'ses_global'])
  assert.deepEqual([describirRespaldo(respaldos[4]).origen, describirRespaldo(respaldos[4]).baseTexto], ['Sin manifiesto', '—'])
})

test('tamaños legibles', () => {
  assert.deepEqual([0, 900, 2048, 483 * 1024, 5 * 1024 * 1024, 3 * 1024 ** 3, null, -1].map(formatearTamano), ['0 B', '900 B', '2,0 KB', '483 KB', '5,0 MB', '3,0 GB', '—', '—'])
})

test('se ofrecen las empresas activas del catálogo, por razón social, sin depender de su mantenimiento', () => {
  const catalogo = [{ id: '2', razonSocial: 'Zeta', activa: true }, { id: '3', razonSocial: 'Inactiva', activa: false }, { id: '1', razonSocial: 'alfa', activa: true }]
  assert.deepEqual(empresasRespaldables(catalogo).map((e) => e.id), ['1', '2'])
  assert.deepEqual(empresasRespaldables(undefined), [])
})

test('el resultado del respaldo se destaca según lo que informa el servidor', () => {
  assert.deepEqual(['EN_CURSO', 'COMPLETADA', 'FALLIDA', 'REQUIERE_INTERVENCION', null].map((estado) => presentarRespaldo({ estado })?.tono), ['curso', 'exito', 'recuperada', 'intervencion', 'intervencion'])
})

test('las horas se muestran en 24 horas, con el huso local, también a medianoche y por la tarde', async () => {
  const { fechaHora24, hora24 } = await import('../src/components/admin/formatoFecha.js')
  const tarde = new Date(2026, 11, 20, 15, 4, 9)
  const medianoche = new Date(2026, 11, 20, 0, 5, 7)
  assert.match(fechaHora24(tarde), /15:04:09/)
  assert.match(fechaHora24(medianoche), /(^|\s)00:05:07/)
  assert.equal(hora24(tarde), '15:04:09')
  assert.equal(hora24(medianoche), '00:05:07')
  assert.doesNotMatch(fechaHora24(tarde), /p\.\s?m\.|a\.\s?m\./i)
  assert.deepEqual([fechaHora24('no es fecha'), hora24('no es fecha')], ['—', ''])
})
