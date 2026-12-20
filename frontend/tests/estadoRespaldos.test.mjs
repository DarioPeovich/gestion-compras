import assert from 'node:assert/strict'
import test from 'node:test'

import {
  asuntoOperacion, describirRespaldo, empresaDelRespaldo, empresasRespaldables, estadoActualRestauracion, filtrarRespaldos, formatearTamano, guiaRestauracion, motivoSinRestauracion, opcionesFiltro,
  presentarOperacion, presentarRespaldo, presentarRestauracion,
} from '../src/components/admin/estadoRespaldos.js'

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

// ── Restauración de una empresa (6D.2, documento 10, sección 21.8) ──
const catalogo = [
  { id: 'e1', razonSocial: 'Alfa SA', cuit: '20111111112', postgresDatabase: 'compras_a', activa: true },
  { id: 'e2', razonSocial: 'Beta SRL', cuit: '30222222223', postgresDatabase: 'compras_b', activa: false },
]

test('sólo se ofrece restaurar un respaldo empresarial con manifiesto cuya empresa está activa en el catálogo', () => {
  assert.equal(empresaDelRespaldo(R('a.dump', { cuit: '20111111112' }), catalogo)?.id, 'e1')
  assert.equal(empresaDelRespaldo(R('a.dump'), catalogo)?.id, 'e1', 'sin CUIT en el manifiesto se identifica por la base')
  assert.equal(empresaDelRespaldo(R('a.dump', { cuit: '99999999999' }), catalogo), null, 'otro CUIT')
  assert.equal(empresaDelRespaldo(R('b.dump', { base: 'compras_b', empresa: 'Beta SRL' }), catalogo), null, 'empresa inactiva')
  assert.equal(empresaDelRespaldo(R('c.dump', { base: 'compras_c' }), catalogo), null, 'base sin empresa')
  assert.equal(empresaDelRespaldo(respaldos[3], catalogo), null, 'ses_global')
  assert.equal(empresaDelRespaldo(respaldos[4], catalogo), null, 'sin manifiesto')
  assert.equal(empresaDelRespaldo(R('a.dump'), undefined), null)
})

test('cada respaldo no restaurable explica por qué', () => {
  assert.match(motivoSinRestauracion(respaldos[3], catalogo), /ses_global.*manual/)
  assert.match(motivoSinRestauracion(respaldos[4], catalogo), /Sin manifiesto/)
  assert.match(motivoSinRestauracion(R('b.dump', { base: 'compras_b' }), catalogo), /no está activa/)
  assert.equal(motivoSinRestauracion(R('a.dump'), catalogo), '')
})

test('la guía indica el paso según el mantenimiento y sólo habilita restaurar con la empresa confirmada y sin otra operación', () => {
  assert.deepEqual(['NINGUNO', 'AVISO', 'BLOQUEADO', 'LISTO', 'NO_DISPONIBLE'].map((e) => [guiaRestauracion(e).paso, guiaRestauracion(e).puede]),
    [[1, false], [1, false], [2, false], [3, true], [0, false]])
  assert.equal(guiaRestauracion('LISTO', { enCurso: true }).puede, false)
  assert.equal(guiaRestauracion('LISTO', { restaurada: true }).paso, 4)
  assert.match(guiaRestauracion('LISTO', { restaurada: true }).texto, /habilitala/)
  assert.equal(guiaRestauracion('BLOQUEADO', { restaurada: true }).paso, 2, 'bloqueada de nuevo: hay que confirmar otra vez')
  assert.equal(guiaRestauracion(undefined).puede, false)
})

test('la última operación se presenta según sea un respaldo o una restauración', () => {
  assert.equal(presentarRestauracion({ estado: 'COMPLETADA' }).titulo, 'Restauración completada')
  assert.deepEqual(presentarRestauracion({ estado: 'FALLIDA' }), { tono: 'recuperada', titulo: 'No se realizó la restauración: no se modificó nada' })
  assert.deepEqual(presentarRestauracion({ estado: 'REQUIERE_INTERVENCION' }), { tono: 'intervencion', titulo: 'La restauración requiere intervención' })
  assert.equal(presentarRestauracion({ estado: 'EN_CURSO' }).tono, 'curso')
  assert.equal(presentarOperacion({ tipo: 'restauracion', estado: 'COMPLETADA' }).titulo, 'Restauración completada')
  assert.equal(presentarOperacion({ tipo: 'respaldo', estado: 'COMPLETADA' }).titulo, presentarRespaldo({ estado: 'COMPLETADA' }).titulo)
  assert.equal(asuntoOperacion({ tipo: 'restauracion', empresa: { razonSocial: 'Alfa SA' } }), 'Restauración de Alfa SA')
  assert.equal(asuntoOperacion({ tipo: 'respaldo', global: true }), 'Respaldo de ses_global')
  assert.equal(asuntoOperacion({ tipo: 'respaldo', empresa: { razonSocial: 'Alfa SA' } }), 'Respaldo de Alfa SA')
})

test('estado actual tras una restauración: distingue el resultado histórico del estado real de la empresa', () => {
  const restauracion = { tipo: 'restauracion', estado: 'COMPLETADA', empresa: { id: 'e1', razonSocial: 'Alfa SA' }, mensaje: 'La empresa sigue en mantenimiento: habilitala' }
  // Habilitada: ya no hay nada que habilitar y se dice que opera.
  assert.match(estadoActualRestauracion(restauracion, { estado: 'NINGUNO' }), /^Estado actual: Alfa SA está habilitada y operativa\.$/)
  // Todavía detenida: se indica cómo seguir.
  assert.match(estadoActualRestauracion(restauracion, { estado: 'LISTO' }), /Alfa SA sigue en mantenimiento, detenida\. Habilitala/)
  assert.match(estadoActualRestauracion({ ...restauracion, estado: 'REQUIERE_INTERVENCION' }, { estado: 'BLOQUEADO' }), /bloqueada y todavía no confirmada/)
  assert.match(estadoActualRestauracion(restauracion, { estado: 'AVISO' }), /aviso de mantenimiento en curso y sigue operando/)
  // Sin estado consultable, en curso o sin ser una restauración, no se afirma nada.
  for (const [op, fila] of [[restauracion, null], [restauracion, { estado: 'NO_DISPONIBLE' }], [{ ...restauracion, estado: 'EN_CURSO' }, { estado: 'NINGUNO' }],
    [{ ...restauracion, tipo: 'respaldo' }, { estado: 'NINGUNO' }], [null, { estado: 'NINGUNO' }]]) {
    assert.equal(estadoActualRestauracion(op, fila), '')
  }
})
