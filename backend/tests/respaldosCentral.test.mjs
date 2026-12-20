// Administración de respaldos desde SES Central (documento 10, sección 21.7, 6D.1). Sin PostgreSQL: los comandos y la base se simulan.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, describe, test } from 'node:test'

import { respaldar } from '../src/services/actualizacionBasesService.js'
import { listarRespaldos, respaldarDesdeCentral } from '../src/services/respaldosCentralService.js'

const RAIZ = resolve(fileURLToPath(import.meta.url), '..', '..')
const TEMP = mkdtempSync(join(tmpdir(), 'ses-resp-central-'))
after(() => rmSync(TEMP, { recursive: true, force: true }))
const identidad = (base) => `${base}|5432|7000`

// Un PostgreSQL falso: informa la identidad, cuenta las conexiones ajenas y «crea» el archivo del dump.
const fakeDb = ({ base, conexiones = 0 }) => ({
  $queryRawUnsafe: async (sql) => (sql.includes('pg_stat_activity') ? [{ n: conexiones }] : sql.includes('pg_control_system') ? [{ token: identidad(base) }] : []),
  $disconnect: async () => {},
})
const comandos = (base) => {
  const llamadas = []
  return {
    llamadas,
    ejecutar: async (comando, argumentos) => {
      llamadas.push([comando, ...argumentos])
      if (argumentos.includes('-At')) return { codigo: 0, salida: `${identidad(base)}\n` }
      const destino = argumentos.indexOf('--file')
      if (destino >= 0) writeFileSync(argumentos[destino + 1], 'dump')
      return { codigo: 0, salida: 'x' }
    },
  }
}
const objetivo = (tipo) => ({
  tipo, database: tipo === 'global' ? 'ses_x' : 'compras_x', url: `postgresql://u:p@localhost:5432/${tipo === 'global' ? 'ses_x' : 'compras_x'}`, esquema: 'x',
  variableUrl: 'X', empresa: tipo === 'global' ? null : { razonSocial: 'Alfa SA', cuit: '20111111112' },
})
const carpetaNueva = (nombre) => { const c = join(TEMP, nombre); mkdirSync(c, { recursive: true }); return c }

describe('control de conexiones del respaldo a pedido', () => {
  test('ses_global se respalda con conexiones activas, porque SES siempre la usa', async () => {
    const carpeta = carpetaNueva('global')
    const { ejecutar } = comandos('ses_x')
    const r = await respaldar({ objetivo: objetivo('global'), carpetaRespaldos: carpeta, rutaBackend: RAIZ, version: 't', conectar: () => fakeDb({ base: 'ses_x', conexiones: 4 }), ejecutarComando: ejecutar })
    assert.deepEqual([r.estado, r.tipo], ['RESPALDADA', 'global'])
    assert.equal(readdirSync(carpeta).filter((n) => n.endsWith('.dump')).length, 1)
  })

  test('la base de una empresa con conexiones activas sigue rechazándose, sin dejar archivos', async () => {
    const carpeta = carpetaNueva('empresa-con-conexiones')
    const { ejecutar } = comandos('compras_x')
    await assert.rejects(
      respaldar({ objetivo: objetivo('empresa'), carpetaRespaldos: carpeta, rutaBackend: RAIZ, version: 't', conectar: () => fakeDb({ base: 'compras_x', conexiones: 2 }), ejecutarComando: ejecutar }),
      /2 conexión\(es\) activa\(s\)/,
    )
    assert.equal(readdirSync(carpeta).length, 0)
  })
})

describe('listar respaldos', () => {
  const carpeta = carpetaNueva('lista')
  const manifiesto = (nombre, extra) => {
    writeFileSync(join(carpeta, nombre), 'dump')
    writeFileSync(join(carpeta, `${nombre}.json`), JSON.stringify({ formato: 1, archivo: nombre, bytes: 4, sha256: 'abc', versionPaquete: 'v1', ...extra }))
  }
  manifiesto('compras_x_20261201T100000Z.dump', { tipo: 'empresa', base: 'compras_x', creadoEn: '2026-12-01T10:00:00.000Z', empresa: { razonSocial: 'Alfa SA', cuit: '20111111112' }, documentos: { archivos: [{}, {}] } })
  manifiesto('ses_x_20261203T100000Z.dump', { tipo: 'global', base: 'ses_x', creadoEn: '2026-12-03T10:00:00.000Z', empresa: null })
  writeFileSync(join(carpeta, 'antiguo.dump'), 'dump')
  writeFileSync(join(carpeta, 'roto_20261202T100000Z.dump'), 'dump')
  writeFileSync(join(carpeta, 'roto_20261202T100000Z.dump.json'), '{no es json')
  mkdirSync(join(carpeta, 'compras_x_20261201T100000Z.dump.documentos'))
  utimesSync(join(carpeta, 'antiguo.dump'), new Date('2020-01-01'), new Date('2020-01-01'))
  utimesSync(join(carpeta, 'roto_20261202T100000Z.dump'), new Date('2026-12-02T10:00:00Z'), new Date('2026-12-02T10:00:00Z'))

  test('muestra empresa, fecha, tamaño y base, del más nuevo al más viejo, con los respaldos sin manifiesto', () => {
    const { respaldos, ilegibles } = listarRespaldos({ carpeta })
    const porNombre = Object.fromEntries(respaldos.map((r) => [r.archivo, r]))
    assert.equal(respaldos.length, 4, 'las carpetas de documentos no son respaldos')
    assert.deepEqual(respaldos[0].archivo, 'ses_x_20261203T100000Z.dump', 'el más nuevo primero')
    assert.deepEqual(
      [porNombre['compras_x_20261201T100000Z.dump'].empresa, porNombre['compras_x_20261201T100000Z.dump'].base, porNombre['compras_x_20261201T100000Z.dump'].bytes, porNombre['compras_x_20261201T100000Z.dump'].documentos],
      ['Alfa SA', 'compras_x', 4, 2],
    )
    assert.deepEqual([porNombre['ses_x_20261203T100000Z.dump'].tipo, porNombre['ses_x_20261203T100000Z.dump'].empresa], ['global', null])
    assert.equal(porNombre['antiguo.dump'].conManifiesto, false)
    assert.equal(porNombre['roto_20261202T100000Z.dump'].conManifiesto, false)
    assert.equal(ilegibles, 1)
    assert.ok(respaldos.every((r) => !r.archivo.includes('/') && !r.archivo.includes('\\')), 'sólo nombres, sin rutas')
  })

  test('un manifiesto de otro archivo no se acepta; no modifica nada', () => {
    const otra = carpetaNueva('lista-otro')
    writeFileSync(join(otra, 'a.dump'), 'dump')
    writeFileSync(join(otra, 'a.dump.json'), JSON.stringify({ archivo: 'b.dump', base: 'x' }))
    const antes = readdirSync(otra)
    assert.equal(listarRespaldos({ carpeta: otra }).respaldos[0].conManifiesto, false)
    assert.deepEqual(readdirSync(otra), antes)
  })

  test('sin carpeta informa el problema', () => {
    assert.throws(() => listarRespaldos({ carpeta: join(TEMP, 'no-existe') }), /no existe/)
    assert.equal(existsSync(join(TEMP, 'no-existe')), false)
  })
})

describe('respaldo a pedido desde SES Central', () => {
  const ID = '00000000-0000-4000-8000-000000000001'
  const empresa = (extra) => ({ id: ID, razonSocial: 'Alfa SA', postgresDatabase: 'compras_x', activa: true, instanciaId: 'B', mantenimientoBloqueoDesde: new Date(0), mantenimientoListoEn: new Date(), ...extra })
  const db = (fila) => ({ sesEmpresa: { findUnique: async () => fila } })
  const llamadas = []
  const ejecutar = async (modo, argv, opciones) => { llamadas.push([modo, ...argv, opciones.enCaliente === true ? 'en-caliente' : 'sin-caliente']); return { codigoSalida: 0, informe: { tipo: 'empresa', base: argv[1], respaldo: `/datos/respaldos/${argv[1]}_1.dump`, sha256: 'abc', documentos: 2 } } }
  const pedir = (extra) => respaldarDesdeCentral({ db: db(empresa()), ejecutar, rutaBackend: RAIZ, env: { SES_GLOBAL_DATABASE_URL: 'postgresql://u:p@h:5432/ses_x' }, ...extra })

  test('una empresa se respalda en caliente, con el procedimiento de respaldar.mjs y sin pedir mantenimiento', async () => {
    llamadas.length = 0
    const r = await pedir({ empresaId: ID })
    assert.deepEqual(llamadas, [['respaldar', '--database', 'compras_x', 'en-caliente']])
    assert.deepEqual([r.empresa, r.instancia, r.archivo, r.documentos], ['Alfa SA', 'B', 'compras_x_1.dump', 2])
  })

  test('el estado de mantenimiento no importa; se rechaza si la empresa está inactiva, no existe o el identificador no es válido', async () => {
    llamadas.length = 0
    for (const estado of [{ mantenimientoBloqueoDesde: null, mantenimientoListoEn: null }, { mantenimientoListoEn: null }, { mantenimientoBloqueoDesde: new Date(Date.now() + 60_000), mantenimientoListoEn: null }]) {
      await pedir({ empresaId: ID, db: db(empresa(estado)) })
    }
    assert.equal(llamadas.length, 3, 'en aviso, bloqueada u operativa se respalda igual')
    llamadas.length = 0
    await assert.rejects(pedir({ empresaId: ID, db: db(empresa({ activa: false })) }), /inactiva/)
    await assert.rejects(pedir({ empresaId: ID, db: db(null) }), /no existe/)
    await assert.rejects(pedir({ empresaId: 'x; rm -rf /' }), /no válido/)
    assert.equal(llamadas.length, 0, 'no se pidió ningún respaldo')
  })

  test('ses_global se respalda sin pedir mantenimiento, y no se admite empresa y global a la vez', async () => {
    llamadas.length = 0
    await pedir({ global: true, db: db(null) })
    assert.deepEqual(llamadas, [['respaldar', '--database', 'ses_x', 'en-caliente']])
    await assert.rejects(pedir({ global: true, empresaId: ID }), /no ambas/)
    await assert.rejects(pedir({}), /no ambas/)
  })

  test('si el procedimiento falla, el error llega tal cual', async () => {
    await assert.rejects(pedir({ empresaId: ID, ejecutar: async () => ({ codigoSalida: 1, error: 'Hay 1 conexión(es) activa(s) a compras_x' }) }), /conexión\(es\) activa/)
  })
})
