import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import test from 'node:test'

import { laboratorioIaHabilitado, reviewV2Habilitada } from '../src/components/laboratorioIa/laboratorioIaEstado.js'

// Visibilidad del Laboratorio IA en el navegador. Es sólo una comodidad de la interfaz: la protección real es la del backend (laboratorioDeshabilitadoHttp.test.mjs).
const SRC = new URL('../src/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const leer = (ruta) => readFileSync(join(SRC, ruta), 'utf8').replace(/\r\n/g, '\n')

test('bandera del frontend: un build de producción nunca muestra el laboratorio; el servidor de desarrollo lo muestra salvo que se lo apague', () => {
  assert.equal(laboratorioIaHabilitado({ DEV: false }), false)
  assert.equal(laboratorioIaHabilitado({ DEV: false, VITE_LABORATORIO_IA_HABILITADO: 'false' }), false)
  assert.equal(laboratorioIaHabilitado({ DEV: false, VITE_LABORATORIO_IA_HABILITADO: '1' }), false)
  assert.equal(laboratorioIaHabilitado({ DEV: false, VITE_LABORATORIO_IA_HABILITADO: 'true' }), false, 'la bandera no habilita nada en producción')
  assert.equal(laboratorioIaHabilitado({ DEV: true }), true)
  assert.equal(laboratorioIaHabilitado({ DEV: true, VITE_LABORATORIO_IA_HABILITADO: 'true' }), true)
  assert.equal(laboratorioIaHabilitado({ DEV: true, VITE_LABORATORIO_IA_HABILITADO: 'false' }), false, 'un «false» explícito lo oculta también en desarrollo')
  assert.equal(laboratorioIaHabilitado(undefined), false)
})

test('Review V2: sólo en desarrollo (sin depender de la bandera del laboratorio): ruta, botón de la bandeja y regreso desde el ingreso', () => {
  assert.equal(reviewV2Habilitada({ DEV: true }), true)
  assert.equal(reviewV2Habilitada({ DEV: true, VITE_LABORATORIO_IA_HABILITADO: 'false' }), true)
  assert.equal(reviewV2Habilitada({ DEV: false }), false)
  assert.equal(reviewV2Habilitada({ DEV: false, VITE_LABORATORIO_IA_HABILITADO: 'true' }), false)
  assert.equal(reviewV2Habilitada(undefined), false)
  assert.match(leer('router/AppRouter.jsx'), /\{reviewV2Habilitada\(\) && \(\s*<Route\s+path="\/documentos-compras\/:documentoId\/revisar"/)
  assert.match(leer('router/AppRouter.jsx'), /\{reviewV2Habilitada\(\) && \(\s*<Route\s+path="\/documentos-compras\/:documentoId\/ingresar"/)
  const bandeja = leer('components/documentos/DocumentosComprasPage.jsx')
  assert.match(bandeja, /\{reviewV2Habilitada\(\) && listoParaRegistrar[^\n]*&& \(\s*<SESButton[^>]*?onClick=\{\(\) => navigate\(`\/documentos-compras\/\$\{documento\.id\}\/revisar`\)\}/)
  assert.equal(bandeja.match(/\/revisar`/g).length, 1)
  const ingreso = leer('components/documentos/IngresoDocumentoComprasPage.jsx')
  assert.match(ingreso, /const rutaRevision = conReviewV2 \? rutaRevisionDocumentoCompras\(idValido\) : '\/documentos-compras'/)
  assert.equal(ingreso.match(/rutaRevisionDocumentoCompras\(/g).length, 1)
  // La etiqueta del regreso dice a dónde lleva: a la bandeja sin Review V2 (en el error y en NuevoComprobante); con Review V2, la de siempre.
  assert.match(ingreso, /conReviewV2 \? estado\.error\?\.accionRevision \|\| 'Volver a revisión' : 'Volver a Importación de comprobantes'/)
  assert.match(ingreso, /cancelarLabel=\{conReviewV2 \? null : 'Volver a Importación de comprobantes'\}/)
  assert.match(leer('components/comprobantes/NuevoComprobante.jsx'), /cancelarLabel=\{cancelarLabel \?\? \(datosIniciales\?\.metadataDocumental\?\.schemaVersion === "compras_documento_v2"\s*\? "Volver a revisión"\s*: "Cancelar"\)\}/)
})

test('rutas: toda ruta experimental depende de la bandera (la URL directa no existe sin ella) y las del circuito operativo no', () => {
  const router = leer('router/AppRouter.jsx')
  const rutas = [...router.matchAll(/(\{laboratorioIaHabilitado\(\) && \(\s*)?<Route\s+path="([^"]+)"/g)].map(([, condicion, ruta]) => ({ ruta, condicionada: condicion != null }))
  const experimental = (ruta) => /laboratorio-ia|\/labo-2|imagen-directa/.test(ruta)
  const experimentales = rutas.filter(({ ruta }) => experimental(ruta))
  assert.deepEqual(experimentales.map(({ ruta }) => ruta).sort(), [
    '/documentos-compras/:documentoId/labo-2', '/documentos-compras/:documentoId/labo-2/ingreso', '/documentos-compras/:documentoId/labo-2/review',
    '/documentos-compras/:documentoId/laboratorio-ia', '/documentos-compras/imagen-directa', '/documentos-compras/laboratorio-ia',
  ])
  for (const { ruta, condicionada } of experimentales) assert.equal(condicionada, true, `${ruta} debe depender de la bandera`)
  for (const ruta of ['/documentos-compras',
    '/documentos-compras/:documentoId/preparacion-factura', '/documentos-compras/:documentoId/revision-factura', '/documentos-compras/:documentoId/ingreso-factura']) {
    const encontrada = rutas.find((r) => r.ruta === ruta)
    assert.ok(encontrada, `falta ${ruta}`)
    assert.equal(encontrada.condicionada, false, `${ruta} no debe depender del laboratorio`)
  }
})

test('bandeja: el botón «Laboratorio IA» depende de la bandera', () => {
  const pagina = leer('components/documentos/DocumentosComprasPage.jsx')
  assert.match(pagina, /\{laboratorioIaHabilitado\(\) && \(\s*<SESButton[^>]*onClick=\{\(\) => navigate\('\/documentos-compras\/laboratorio-ia'\)\}/)
  assert.equal(pagina.match(/navigate\('\/documentos-compras\/laboratorio-ia'\)/g).length, 1)
  // Desde la Etapa 7 el destino del botón habitual no depende del laboratorio.
  assert.doesNotMatch(pagina, /laboratorioHabilitado/)
})

test('Review V2: el recorrido experimental hacia el Laboratorio IA sólo se ofrece con la bandera; el resto de Review V2 no depende de ella', () => {
  const revision = leer('components/documentos/RevisionDocumentoComprasPage.jsx')
  assert.match(revision, /\{laboratorioIaHabilitado\(\) && \(pasoWizardActual === 'CORRESPONDENCIA_ARTICULOS'\s*\|\|[^)]*\)\) && \(\s*<div\s+data-recorrido-experimental/)
  assert.equal(revision.match(/data-recorrido-experimental/g).length, 1)
  // Las acciones que llevan al laboratorio sólo se invocan desde ese bloque.
  assert.equal(revision.match(/iniciarRecorridoExperimental\(|onClick=\{iniciarRecorridoExperimental\}/g).length, 1)
  assert.equal(revision.match(/continuarALaboratorioIa\(false\)/g).length, 1)
  const bloque = revision.slice(revision.indexOf('data-recorrido-experimental'), revision.indexOf('data-recorrido-experimental') + 2500)
  assert.match(bloque, /iniciarRecorridoExperimental/)
  assert.match(bloque, /continuarALaboratorioIa\(false\)/)
})

test('ningún otro componente navega a las herramientas experimentales', () => {
  const permitidos = new Set([
    'router/AppRouter.jsx', 'components/documentos/DocumentosComprasPage.jsx', 'components/documentos/recorridoExperimentalLaboratorio.js',
    'components/documentos/RevisionDocumentoComprasPage.jsx',
  ])
  const recorrer = (dir) => readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre)
    return statSync(ruta).isDirectory() ? recorrer(ruta) : [ruta]
  })
  const experimentales = /^components\/(labo2|laboratorioIa)\//
  const hallazgos = recorrer(SRC)
    .map((ruta) => relative(SRC, ruta).replace(/\\/g, '/'))
    .filter((ruta) => /\.(jsx?|mjs)$/.test(ruta) && !experimentales.test(ruta) && !permitidos.has(ruta) && ruta !== 'components/labo2/rutaRegistroDocumento.js')
    .filter((ruta) => /(navigate|to=|href=|Link)[^\n]*(\/labo-2|\/laboratorio-ia|imagen-directa)/.test(leer(ruta)))
  assert.deepEqual(hallazgos, [])
})
