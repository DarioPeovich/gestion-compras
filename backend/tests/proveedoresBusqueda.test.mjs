import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buscarProveedoresEnCache,
  LIMITE_BUSQUEDA_PROVEEDORES,
  MINIMO_BUSQUEDA_PROVEEDORES,
  normalizarCuit,
} from '../src/services/proveedoresBusquedaService.js'

test('normaliza CUIT simple, con guiones y con espacios al mismo valor', () => {
  assert.equal(normalizarCuit('30555320597'), '30555320597')
  assert.equal(normalizarCuit('30-55532059-7'), '30555320597')
  assert.equal(normalizarCuit('30 55532059 7'), '30555320597')
})

test('consulta vacía o demasiado corta no accede a PostgreSQL', async () => {
  let consultas = 0
  const db = { $queryRaw: async () => { consultas++; return [] } }

  assert.deepEqual(await buscarProveedoresEnCache(db, ''), [])
  assert.deepEqual(await buscarProveedoresEnCache(db, 'a'), [])
  assert.equal(consultas, 0)
  assert.equal(MINIMO_BUSQUEDA_PROVEEDORES, 2)
})

test('la consulta parametrizada limita resultados y selecciona sólo los campos del browser', async () => {
  let consulta
  const db = {
    $queryRaw: async (fragmento) => {
      consulta = fragmento
      return [
        { id: 1, razon_social: 'ALBERDI', cuit: '30555320597' },
        { id: 2, razon_social: 'alberdi otro', cuit: '30555320597' },
      ]
    },
  }

  const resultado = await buscarProveedoresEnCache(db, 'AlBeR')
  const sql = consulta.strings.join('?')
  assert.equal(resultado.length, 2)
  assert.match(sql, /activo = TRUE/)
  assert.match(sql, /razon_social ILIKE/)
  assert.match(sql, /regexp_replace/)
  assert.match(sql, /LIMIT/)
  assert.match(sql, /hfsql_proveedores_id/)
  assert.match(sql, /semantica_cantidad_default/)
  assert.doesNotMatch(sql, /contactos/)
  assert.equal(LIMITE_BUSQUEDA_PROVEEDORES, 20)
})

test('la prioridad contempla CUIT exacto válido, comienzo, contenido y CUIT parcial', async () => {
  let consulta
  const db = { $queryRaw: async (fragmento) => { consulta = fragmento; return [] } }
  await buscarProveedoresEnCache(db, '30-55532059-7')

  const sql = consulta.strings.join('?')
  assert.match(sql, /THEN 1/)
  assert.match(sql, /THEN 2/)
  assert.match(sql, /THEN 3/)
  assert.match(sql, /ELSE 4/)
  assert.ok(consulta.values.includes('30555320597'))
})

test('CUIT 0 no se habilita como coincidencia exacta prioritaria', async () => {
  let consultas = 0
  const db = { $queryRaw: async () => { consultas++; return [] } }
  const resultado = await buscarProveedoresEnCache(db, '0')

  assert.deepEqual(resultado, [])
  assert.equal(consultas, 0)
})
