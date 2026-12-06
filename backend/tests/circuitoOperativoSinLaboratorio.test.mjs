import assert from 'node:assert/strict'
import test from 'node:test'
import express from 'express'

import laboratorio2Routes from '../src/routes/laboratorio2.routes.js'
import laboratorioIaRoutes from '../src/routes/laboratorioIa.routes.js'
import matchingOperativoRoutes from '../src/routes/matchingOperativo.routes.js'

// Routers REALES sin sesión: una ruta disponible llega hasta la autenticación (401); una experimental sin la bandera responde 404 antes.
// No hay base, WinDev ni IA: ninguna petición pasa de la autenticación.
const DOC = '5003c96d-99a1-4704-b8ba-da925f3c2935'
const SIN_PACK = 'FISCAL_AUTONOMA_SIN_PACK_1'

const conServidor = async (bandera, accion) => {
  const anterior = process.env.SES_LABORATORIO_IA_HABILITADO
  if (bandera == null) delete process.env.SES_LABORATORIO_IA_HABILITADO
  else process.env.SES_LABORATORIO_IA_HABILITADO = bandera
  const app = express()
  app.use(express.json())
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
    if (anterior === undefined) delete process.env.SES_LABORATORIO_IA_HABILITADO
    else process.env.SES_LABORATORIO_IA_HABILITADO = anterior
  }
}

const OPERATIVAS = [
  ['GET', `/lab/documentos/${DOC}/contexto`],
  // El matching confirmado del documento (PostgreSQL) se lee por el router operativo; la ruta del laboratorio (archivos) es exclusivamente experimental.
  ['GET', `/matching/documentos/${DOC}/presentaciones`],
  ['GET', `/lab2/documentos/${DOC}/entrada?familia=${SIN_PACK}`],
  ['GET', `/lab2/documentos/${DOC}/hidratacion-compacta`],
  // La confirmación del Review operativo vive en el router del matching operativo (el origen operativo lo fija su controlador).
  ['PUT', `/matching/documentos/${DOC}/ejecuciones/${DOC}/confirmacion-review`],
  ['POST', `/matching/documentos/${DOC}/revision`],
  ['POST', `/matching/documentos/${DOC}/procesar`],
]
const EXPERIMENTALES = [
  ['GET', '/lab/documentos'],
  ['GET', `/lab/documentos/${DOC}/presentaciones`],
  ['PUT', `/lab/documentos/${DOC}/presentaciones/1`],
  ['POST', `/lab/documentos/${DOC}/interpretacion-integral`],
  ['GET', `/lab/documentos/${DOC}/ejecuciones`],
  ['GET', `/lab2/documentos/${DOC}/entrada`],
  ['GET', `/lab2/documentos/${DOC}/entrada?familia=COMPACTA_2`],
  ['POST', `/lab2/documentos/${DOC}/consulta`],
  ['GET', `/lab2/documentos/${DOC}/ejecuciones`],
  ['PUT', `/lab2/documentos/${DOC}/modo-documental`],
  // La ruta compartida de confirmación del Laboratorio 2 es exclusivamente experimental.
  ['PUT', `/lab2/documentos/${DOC}/ejecuciones/${DOC}/confirmacion-review`],
  ['POST', '/lab2/imagen-directa'],
]

test('sin la bandera del laboratorio: el circuito operativo está disponible y las herramientas experimentales no', async () => {
  for (const bandera of [null, 'false']) {
    await conServidor(bandera, async (pedir) => {
      for (const [metodo, ruta] of OPERATIVAS) assert.equal(await pedir(metodo, ruta), 401, `${metodo} ${ruta}`)
      for (const [metodo, ruta] of EXPERIMENTALES) assert.equal(await pedir(metodo, ruta), 404, `${metodo} ${ruta}`)
    })
  }
})

test('con la bandera, todo sigue disponible detrás de la autenticación', async () => {
  await conServidor('true', async (pedir) => {
    for (const [metodo, ruta] of [...OPERATIVAS, ...EXPERIMENTALES]) assert.equal(await pedir(metodo, ruta), 401, `${metodo} ${ruta}`)
  })
})
