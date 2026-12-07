import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { FAMILIA_OPERATIVA, resolverRutaDocumento } from '../src/components/labo2/rutaRegistroDocumento.js'

const ID = '5003c96d-99a1-4704-b8ba-da925f3c2935'
const base = `/documentos-compras/${ID}`
const documento = (extra = {}) => ({ id: ID, tieneJson: true, listoParaRegistrar: false, listoParaCompletarEnIngreso: false, revisadoEnLaboratorio2: false, ...extra })
const SIN_CONFIRMAR = documento()
const CONFIRMADO_LAB2 = documento({ listoParaCompletarEnIngreso: true, revisadoEnLaboratorio2: true })
const fuente = (familia, confirmacionReview = null) => ({ contrato: { familia }, confirmacionReview })
const DECISIONES = { confirmadaEn: '2026-12-01T00:00:00.000Z' }
const rechazo = (status, code) => Object.assign(new Error('x'), { status, code })
const SIN_EJECUCION = rechazo(404, 'LABO2_HIDRATACION_SIN_EJECUCION')
const DESACTUALIZADA = rechazo(409, 'LABO2_EJECUCION_DESACTUALIZADA')

// `operativa`: lo que responde la lectura de la familia operativa. La lectura sin familia (archivos de los laboratorios) no debe pedirse nunca.
const resolver = async (doc, operativa) => {
  const consultas = []
  const resultado = await resolverRutaDocumento(doc, {
    obtenerFuente: async (id, familia) => {
      consultas.push(familia)
      if (operativa instanceof Error) throw operativa
      return operativa
    },
  })
  return { ...resultado, consultas }
}

test('matriz del circuito operativo: decide la ejecución operativa y sólo se lee su familia', async () => {
  const casos = [
    ['sin ejecución operativa', SIN_CONFIRMAR, SIN_EJECUCION, 'preparacion-factura'],
    ['interpretación vigente sin confirmar', SIN_CONFIRMAR, fuente(FAMILIA_OPERATIVA), 'revision-factura'],
    ['decisiones guardadas pero documento sin confirmar', SIN_CONFIRMAR, fuente(FAMILIA_OPERATIVA, DECISIONES), 'revision-factura'],
    ['documento confirmado pero la interpretación vigente no tiene decisiones', CONFIRMADO_LAB2, fuente(FAMILIA_OPERATIVA), 'revision-factura'],
    ['revisión nueva confirmada', CONFIRMADO_LAB2, fuente(FAMILIA_OPERATIVA, DECISIONES), 'ingreso-factura'],
    ['desactualizada', SIN_CONFIRMAR, DESACTUALIZADA, 'preparacion-factura'],
    ['desactualizada tras confirmar', CONFIRMADO_LAB2, DESACTUALIZADA, 'preparacion-factura'],
  ]
  for (const [nombre, doc, operativa, destino] of casos) {
    const resultado = await resolver(doc, operativa)
    assert.equal(resultado.ruta, `${base}/${destino}`, nombre)
    assert.deepEqual(resultado.consultas, [FAMILIA_OPERATIVA], nombre)
  }
})

test('Etapa 7: los indicadores históricos no sustituyen a la persistencia operativa', async () => {
  const historicos = [
    ['resuelto por Review V2', documento({ listoParaRegistrar: true })],
    ['contingencia de Review V2', documento({ listoParaCompletarEnIngreso: true })],
    ['confirmado en el Laboratorio 2 histórico', CONFIRMADO_LAB2],
  ]
  for (const [nombre, doc] of historicos) {
    assert.equal((await resolver(doc, SIN_EJECUCION)).ruta, `${base}/preparacion-factura`, `${nombre}: sin ejecución`)
    assert.equal((await resolver(doc, fuente(FAMILIA_OPERATIVA))).ruta, `${base}/revision-factura`, `${nombre}: ejecución sin confirmar`)
    const confirmada = await resolver(doc, fuente(FAMILIA_OPERATIVA, DECISIONES))
    assert.equal(confirmada.ruta, `${base}/${doc === CONFIRMADO_LAB2 ? 'ingreso-factura' : 'revision-factura'}`, `${nombre}: ejecución confirmada`)
    assert.deepEqual(confirmada.consultas, [FAMILIA_OPERATIVA])
  }
})

test('sin poder determinarlo no se adivina el destino', async () => {
  for (const respuesta of [new TypeError('Failed to fetch'), rechazo(500, 'X'), rechazo(401, null), rechazo(404, null), {}, fuente('COMPACTA_2')]) {
    const resultado = await resolver(SIN_CONFIRMAR, respuesta)
    assert.equal(resultado.ruta, null)
    assert.match(resultado.mensaje, /Volvé a intentarlo/)
  }
  assert.equal((await resolver(CONFIRMADO_LAB2, new TypeError('red'))).ruta, null, 'un indicador histórico no suple una lectura fallida')
})

test('bandeja: resuelve sin consultar a la IA ni tomar la reserva, ofrece Review V2 y deja lo experimental condicionado', async () => {
  const pagina = await readFile(new URL('../src/components/documentos/DocumentosComprasPage.jsx', import.meta.url), 'utf8')
  assert.equal((pagina.match(/onClick=\{\(\) => void continuarDocumento\(documento\)\}/g) ?? []).length, 1)
  assert.match(pagina, /resolverRutaDocumento\(documento, \{ obtenerFuente: obtenerFuenteHidratacionLabo2/)
  assert.doesNotMatch(pagina, /consultarLabo2|procesarFacturaOperativa|useReservaDocumento/)
  assert.doesNotMatch(/const continuarDocumento[\s\S]*?const procesarDocumento/.exec(pagina)[0], /ejecutarConReserva|registroReservas/, 'retomar sólo lee')
  assert.match(pagina, /listoParaRegistrar && documento\.revisadoEnLaboratorio2 !== true && \([\s\S]{0,400}\/revisar`\)[\s\S]{0,200}Review V2/)
  assert.match(pagina, /laboratorioIaHabilitado\(\) && \([\s\S]{0,300}Laboratorio IA/)
  const servicio = await readFile(new URL('../src/services/laboratorio2Service.js', import.meta.url), 'utf8')
  assert.match(servicio, /hidratacion-compacta\$\{hayFamilia\(familia\) \? `\?familia=/)
})

test('rutas: el circuito operativo y Review V2 no dependen del Laboratorio IA; lo experimental sigue condicionado', async () => {
  const router = (await readFile(new URL('../src/router/AppRouter.jsx', import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
  const condicionadas = [...router.matchAll(/\{laboratorioIaHabilitado\(\) && \(\n\s*<Route\n\s*path="([^"]+)"/g)].map(([, ruta]) => ruta)
  assert.deepEqual(condicionadas.sort(), [
    '/documentos-compras/:documentoId/labo-2',
    '/documentos-compras/:documentoId/labo-2/ingreso',
    '/documentos-compras/:documentoId/labo-2/review',
    '/documentos-compras/:documentoId/laboratorio-ia',
    '/documentos-compras/imagen-directa',
    '/documentos-compras/laboratorio-ia',
  ])
  for (const ruta of ['preparacion-factura', 'revision-factura', 'ingreso-factura', 'revisar', 'ingresar']) {
    assert.ok(router.includes(`path="/documentos-compras/:documentoId/${ruta}"`), ruta)
  }
})
