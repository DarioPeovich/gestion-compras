import assert from 'node:assert/strict'
import test from 'node:test'
import express from 'express'

import { consultaLaboratorioIaHabilitada, entornoProductivo, laboratorioIaHabilitado, reviewV2Habilitada } from '../src/config/laboratorioIaConfig.js'
import { consultaIaOperativaHabilitada } from '../src/config/consultaOperativaIaConfig.js'
import documentosComprasRoutes, { RUTAS_REVIEW_V2 } from '../src/routes/documentosCompras.routes.js'
import laboratorio2Routes from '../src/routes/laboratorio2.routes.js'
import laboratorioIaRoutes from '../src/routes/laboratorioIa.routes.js'
import matchingOperativoRoutes from '../src/routes/matchingOperativo.routes.js'

// Etapa 6, protección DEV/PROD. ESTABLE y PILOTO se ejecutan con NODE_ENV=production y nada más los distingue: reciben la misma protección.
// Routers REALES sin sesión: una ruta disponible llega hasta la autenticación (401); una bloqueada responde 404 antes. Sin base, WinDev ni IA.
const DOC = '5003c96d-99a1-4704-b8ba-da925f3c2935'
const SIN_PACK = 'FISCAL_AUTONOMA_SIN_PACK_1'
const BANDERAS = ['SES_LABORATORIO_IA_HABILITADO', 'SES_LABORATORIO_IA_CONSULTA_HABILITADA', 'SES_CONSULTA_IA_OPERATIVA_HABILITADA']
const TODAS_EN_TRUE = Object.fromEntries(BANDERAS.map((nombre) => [nombre, 'true']))

const conEntorno = async (entorno, accion) => {
  const nombres = ['NODE_ENV', ...BANDERAS]
  const anteriores = nombres.map((nombre) => [nombre, process.env[nombre]])
  const fijar = (nombre, valor) => { if (valor === undefined) delete process.env[nombre]; else process.env[nombre] = valor }
  for (const nombre of nombres) fijar(nombre, entorno[nombre])
  const app = express()
  app.use(express.json())
  app.use('/documentos', documentosComprasRoutes)
  app.use('/lab', laboratorioIaRoutes)
  app.use('/lab2', laboratorio2Routes)
  app.use('/matching', matchingOperativoRoutes)
  app.use((error, req, res, next) => res.status(error.status ?? 500).json({ ok: false }))
  const servidor = app.listen(0)
  await new Promise((listo) => servidor.once('listening', listo))
  const base = `http://127.0.0.1:${servidor.address().port}`
  try {
    return await accion(async (metodo, ruta) => (await fetch(base + ruta, { method: metodo })).status)
  } finally {
    servidor.close()
    for (const [nombre, valor] of anteriores) fijar(nombre, valor)
  }
}

// El inventario sale del propio router: una ruta nueva queda cubierta sin tocar esta prueba.
const rutasDe = (prefijo, router) => {
  const rutas = router.stack.filter((capa) => capa.route).flatMap(({ route }) => (
    Object.keys(route.methods).map((metodo) => [metodo.toUpperCase(), `${prefijo}${route.path.replace(':id', DOC).replace(/:[A-Za-z]+/g, '1')}`])
  ))
  return [...new Map(rutas.map((ruta) => [ruta.join(' '), ruta])).values()]
}
const reviewV2 = RUTAS_REVIEW_V2.map(([metodo, ruta]) => [metodo.toUpperCase(), `/documentos${ruta.replace(':id', DOC).replace(/:[A-Za-z]+/g, '1')}`])
const clave = ([metodo, ruta]) => `${metodo} ${ruta}`

// Las únicas rutas de los routers de laboratorio que usa el circuito operativo.
const OPERATIVAS_DE_LABORATORIO = new Set([`GET /lab/documentos/${DOC}/contexto`, `GET /lab2/documentos/${DOC}/entrada`, `GET /lab2/documentos/${DOC}/hidratacion-compacta`])
const experimentalesDeLaboratorio = [...rutasDe('/lab', laboratorioIaRoutes), ...rutasDe('/lab2', laboratorio2Routes)].filter((ruta) => !OPERATIVAS_DE_LABORATORIO.has(clave(ruta)))
const operativas = [
  ['GET', `/lab/documentos/${DOC}/contexto`],
  ['GET', `/lab2/documentos/${DOC}/entrada?familia=${SIN_PACK}`],
  ['GET', `/lab2/documentos/${DOC}/hidratacion-compacta`],
  ...rutasDe('/matching', matchingOperativoRoutes),
  ...rutasDe('/documentos', documentosComprasRoutes).filter((ruta) => !reviewV2.some((otra) => clave(otra) === clave(ruta))),
]

const exigir = async (pedir, rutas, estado) => {
  for (const [metodo, ruta] of rutas) assert.equal(await pedir(metodo, ruta), estado, `${metodo} ${ruta}`)
}

test('inventario: las rutas experimentales y las operativas que se verifican están completas', () => {
  assert.equal(experimentalesDeLaboratorio.length, 20)
  assert.equal(reviewV2.length, 11)
  for (const ruta of ['GET /documentos/' + DOC + '/revision', `POST /documentos/${DOC}/confirmar-revision`, `GET /documentos/${DOC}/lineas/1/candidatos`, `GET /documentos/${DOC}/pdf`]) {
    assert.ok(operativas.some((operativa) => clave(operativa) === ruta), ruta)
  }
})

test('banderas: en producción ninguna habilita lo experimental; la consulta operativa conserva la suya', () => {
  const produccion = { NODE_ENV: 'production', ...TODAS_EN_TRUE }
  assert.equal(entornoProductivo(produccion), true)
  assert.equal(laboratorioIaHabilitado(produccion), false)
  assert.equal(consultaLaboratorioIaHabilitada(produccion), false)
  assert.equal(reviewV2Habilitada(produccion), false)
  assert.equal(consultaIaOperativaHabilitada(produccion), true)
  assert.equal(consultaIaOperativaHabilitada({ ...produccion, SES_CONSULTA_IA_OPERATIVA_HABILITADA: undefined }), false)

  for (const NODE_ENV of [undefined, 'development', 'test']) {
    const desarrollo = { NODE_ENV, ...TODAS_EN_TRUE }
    assert.equal(laboratorioIaHabilitado(desarrollo), true, String(NODE_ENV))
    assert.equal(consultaLaboratorioIaHabilitada(desarrollo), true)
    assert.equal(reviewV2Habilitada({ NODE_ENV }), true, 'Review V2 en desarrollo no depende de banderas')
    assert.equal(laboratorioIaHabilitado({ NODE_ENV }), false)
    assert.equal(consultaLaboratorioIaHabilitada({ NODE_ENV, SES_LABORATORIO_IA_CONSULTA_HABILITADA: 'true' }), false, 'la bandera de consulta sola no alcanza')
    assert.equal(consultaLaboratorioIaHabilitada({ NODE_ENV, SES_LABORATORIO_IA_HABILITADO: 'true' }), false)
  }
})

test('producción con todas las banderas en true: laboratorios y Review V2 responden 404 y el circuito operativo sigue disponible', async () => {
  for (const banderas of [TODAS_EN_TRUE, {}]) {
    await conEntorno({ NODE_ENV: 'production', ...banderas }, async (pedir) => {
      await exigir(pedir, experimentalesDeLaboratorio, 404)
      await exigir(pedir, reviewV2, 404)
      await exigir(pedir, operativas, 401)
    })
  }
})

test('producción: las variantes de URL que Express enruta igual (barra final, mayúsculas, HEAD) también quedan bloqueadas', async () => {
  await conEntorno({ NODE_ENV: 'production', ...TODAS_EN_TRUE }, async (pedir) => {
    for (const [metodo, ruta] of reviewV2) {
      const [, , ...resto] = ruta.split('/')
      await exigir(pedir, [[metodo, `${ruta}/`], [metodo, `/documentos/${resto.join('/').toUpperCase()}`]], 404)
    }
    await exigir(pedir, [['HEAD', `/documentos/${DOC}/mapeos-exactos-proveedor/1`], ['GET', '/lab/DOCUMENTOS/'], ['GET', `/lab2/documentos/${DOC}/EJECUCIONES/`]], 404)
  })
})

test('desarrollo: el laboratorio sigue su bandera y Review V2 está disponible sin ella', async () => {
  await conEntorno({ NODE_ENV: 'development', SES_LABORATORIO_IA_HABILITADO: 'true' }, async (pedir) => {
    await exigir(pedir, [...experimentalesDeLaboratorio, ...reviewV2, ...operativas], 401)
  })
  await conEntorno({}, async (pedir) => {
    await exigir(pedir, experimentalesDeLaboratorio, 404)
    await exigir(pedir, [...reviewV2, ...operativas], 401)
  })
})
