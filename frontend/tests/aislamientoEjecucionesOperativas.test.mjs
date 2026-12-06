import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 } from '../../backend/src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonoma.js'
import { CATALOGOS, EMPRESA_SIMULADA, ESCENARIOS, contextoDe, crearEstadoSimulado, fichaDe } from '../simulador/escenario.mjs'
import { FAMILIA_OPERATIVA, resolverRutaDocumento } from '../src/components/labo2/rutaRegistroDocumento.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'
import { decisionesIniciales, elegirCantidadDecision, elegirRolDecision, elegirTributoDecision } from '../src/components/labo2/labo2ReviewEstado.js'
import { construirCuerpoConfirmacionEjecucion, motivoIngresoBloqueado } from '../src/components/labo2/revisionLabo2Persistencia.js'

// Servicio REAL de Laboratorio 2 con datos ficticios (sin red, bases, WinDev ni OpenAI). La ejecución «experimental» es una copia de la operativa
// guardada como otra familia (PROMPT_8.8 con PackCompra) y posterior en el tiempo.
const ESCENARIO = ESCENARIOS.mercaderia
const ID = ESCENARIO.id
const base = `/documentos-compras/${ID}`

const armar = (opciones) => crearEstadoSimulado({ directorio: mkdtempSync(join(tmpdir(), 'aislamiento-')), ...opciones })
// Las ejecuciones OPERATIVAS viven en PostgreSQL (repositorio en memoria del simulador); las experimentales, en el almacén de archivos (`t.ejecuciones`).
const registros = (t) => t.ejecucionesOperativas.listar({ db: t.parametros(ID).db, empresaId: EMPRESA_SIMULADA, documentoId: ID })
const experimentales = (t) => t.ejecuciones.listar({ empresaId: EMPRESA_SIMULADA, documentoId: ID })

const agregarExperimental = async (t, modelo) => {
  await new Promise((listo) => setTimeout(listo, 5))
  const creada = await t.ejecuciones.crear({
    empresaId: EMPRESA_SIMULADA, usuarioId: modelo.usuarioId ?? '22222222-2222-4222-8222-222222222222', documento: modelo.documento,
    contenido: { versiones: { ...modelo.versiones, instrucciones: VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 }, entrada: modelo.entrada },
  })
  await t.ejecuciones.actualizar({
    empresaId: EMPRESA_SIMULADA, documentoId: ID, ejecucionId: creada.ejecucionId,
    cambios: () => ({ estado: 'COMPLETADA', respuestaOriginal: modelo.respuestaOriginal, estructura: modelo.estructura, metricas: modelo.metricas }),
  })
  return creada.ejecucionId
}

const operativa = (t) => t.servicio.fuenteHidratacion({ ...t.parametros(ID), familia: FAMILIA_OPERATIVA })
const destino = async (t, confirmado) => (await resolverRutaDocumento(
  { id: ID, listoParaRegistrar: false, listoParaCompletarEnIngreso: confirmado, revisadoEnLaboratorio2: confirmado },
  { obtenerFuente: (_id, familia) => t.servicio.fuenteHidratacion({ ...t.parametros(ID), familia }), laboratorioHabilitado: true },
)).ruta

const confirmar = async (t, ejecucionId) => {
  const fuente = await t.revision(ID)
  const dto = crearDtoNuevoComprobanteDesdeLaboratorio2({
    fuente, documento: contextoDe(ESCENARIO).documento, proveedor: CATALOGOS.proveedor,
    articulosPorId: Object.fromEntries(fuente.entrada.conocidoPorSes.articulosPorRenglon.map((a) => [a.articuloSesId, fichaDe(a.articuloSesId)])),
    tiposComprobante: CATALOGOS.tiposComprobante, tiposIva: CATALOGOS.tiposIva, tributos: CATALOGOS.tributos, tributosRoles: CATALOGOS.roles,
  })
  const clave = dto.formulario.tributosAdicionales[0].claveConcepto
  const decisiones = elegirRolDecision(elegirTributoDecision(elegirCantidadDecision(decisionesIniciales(), 3, 'PACKS', '48'), clave, '11'), clave, '1')
  return t.confirmar(ID, ejecucionId, construirCuerpoConfirmacionEjecucion({ decisiones, proveedorId: 7 }))
}

test('operativa seguida de una experimental: se sigue revisando la operativa; el circuito histórico ve la suya', async () => {
  const t = await armar()
  const [original] = await registros(t)
  const experimental = await agregarExperimental(t, original)
  assert.equal((await experimentales(t))[0].ejecucionId, experimental, 'la experimental es la última guardada en su propio almacén')
  assert.deepEqual((await registros(t)).map(({ ejecucionId }) => ejecucionId), [original.ejecucionId], 'la experimental no aparece entre las operativas')

  assert.equal((await operativa(t)).ejecucionId, original.ejecucionId)
  assert.equal((await t.revision(ID)).ejecucionId, original.ejecucionId)
  assert.equal(await destino(t, false), `${base}/revision-factura`)
  // Sin familia rige la selección de siempre: toma la experimental y le aplica SU criterio (acá, con PackCompra, que el simulador no tiene).
  await assert.rejects(t.servicio.fuenteHidratacion(t.parametros(ID)), (error) => error.message.includes(experimental))
})

test('operativa confirmada seguida de una experimental: la confirmación se conserva, se hidrata y se puede volver a confirmar', async () => {
  const t = await armar()
  const [original] = await registros(t)
  await confirmar(t, original.ejecucionId)
  const confirmacion = (await operativa(t)).confirmacionReview
  await agregarExperimental(t, original)

  assert.equal(await destino(t, true), `${base}/ingreso-factura`)
  const ingreso = await t.revision(ID)
  assert.equal(ingreso.ejecucionId, original.ejecucionId)
  assert.deepEqual(ingreso.confirmacionReview, confirmacion)
  assert.equal(motivoIngresoBloqueado(ingreso), null)
  assert.deepEqual((await operativa(t)).confirmacionReview, confirmacion)

  const reconfirmada = await confirmar(t, original.ejecucionId)
  assert.equal(reconfirmada.ejecucionId, original.ejecucionId)
})

test('operativa desactualizada por un cambio de vinculación: no la sustituye ninguna otra, aunque la experimental use el artículo nuevo', async () => {
  const t = await armar()
  const [original] = await registros(t)
  await confirmar(t, original.ejecucionId)
  t.asociaciones.get(ID).set(1, 102)
  const posterior = structuredClone(original)
  posterior.entrada.confirmadoPorOperador.renglones[0].articuloSesId = 102
  await agregarExperimental(t, posterior)

  await assert.rejects(operativa(t), { status: 409, code: 'LABO2_EJECUCION_DESACTUALIZADA' })
  await assert.rejects(t.revision(ID), { status: 409, code: 'LABO2_EJECUCION_DESACTUALIZADA' })
  await assert.rejects(confirmar(t, original.ejecucionId), { status: 409 })
  assert.equal(await destino(t, true), `${base}/preparacion-factura`)
  assert.equal(await destino(t, false), `${base}/preparacion-factura`)
})

test('sin ejecución operativa: ni la experimental ocupa su lugar', async () => {
  const modelo = (await registros(await armar()))[0]
  const t = await armar({ procesados: false })
  for (const conExperimental of [false, true]) {
    if (conExperimental) await agregarExperimental(t, modelo)
    await assert.rejects(operativa(t), { status: 404, code: 'LABO2_HIDRATACION_SIN_EJECUCION' })
    await assert.rejects(t.revision(ID), { status: 409, code: 'REVISION_SIN_EJECUCION' })
    assert.equal(await destino(t, false), `${base}/preparacion-factura`)
  }
  await assert.rejects(t.servicio.fuenteHidratacion({ ...t.parametros(ID), familia: 'COMPACTA_2' }), { status: 400, code: 'FAMILIA_NO_ADMITIDA' })
})
