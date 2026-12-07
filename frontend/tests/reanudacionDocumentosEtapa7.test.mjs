import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { CATALOGOS, EMPRESA_SIMULADA, ESCENARIOS, contextoDe, crearEstadoSimulado, fichaDe } from '../simulador/escenario.mjs'
import { FAMILIA_OPERATIVA, resolverRutaDocumento } from '../src/components/labo2/rutaRegistroDocumento.js'
import { decisionesIniciales, elegirCantidadDecision, elegirRolDecision, elegirTributoDecision } from '../src/components/labo2/labo2ReviewEstado.js'
import { construirCuerpoConfirmacionEjecucion, decisionesConfirmadasDeLaEjecucion, motivoIngresoBloqueado } from '../src/components/labo2/revisionLabo2Persistencia.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'

// Etapa 7: reanudación de documentos pendientes. Servicio REAL de Laboratorio 2; las ejecuciones operativas en el repositorio real sobre un cliente en
// memoria y las históricas en archivos de un directorio temporal. Sin red, bases, WinDev ni OpenAI.

const ESCENARIO = ESCENARIOS.mercaderia
const ID = ESCENARIO.id
const base = `/documentos-compras/${ID}`

// Indicadores que un documento pendiente puede traer en datos_json, tal como los informa la bandeja.
const bandeja = (extra) => ({ id: ID, tieneJson: true, listoParaRegistrar: false, listoParaCompletarEnIngreso: false, revisadoEnLaboratorio2: false, ...extra })
const SIN_INDICADORES = bandeja()
const CONFIRMADO = bandeja({ listoParaCompletarEnIngreso: true, revisadoEnLaboratorio2: true })
const HISTORICOS = [SIN_INDICADORES, CONFIRMADO, bandeja({ listoParaRegistrar: true }), bandeja({ listoParaCompletarEnIngreso: true })]

const ruta = async (t, documento) => (await resolverRutaDocumento(documento, {
  obtenerFuente: (_id, familia) => t.servicio.fuenteHidratacion({ ...t.parametros(ID), familia }),
})).ruta

const operativas = (t) => t.ejecucionesOperativas.listar({ db: t.parametros(ID).db, empresaId: EMPRESA_SIMULADA, documentoId: ID })

const huellas = (directorio) => readdirSync(directorio, { recursive: true }).map(String).sort()
  .filter((nombre) => statSync(join(directorio, nombre)).isFile())
  .map((nombre) => `${nombre}:${createHash('sha256').update(readFileSync(join(directorio, nombre))).digest('hex')}`)

const decisionesDe = async (t) => {
  const fuente = await t.revision(ID)
  const dto = crearDtoNuevoComprobanteDesdeLaboratorio2({
    fuente, documento: contextoDe(ESCENARIO).documento, proveedor: CATALOGOS.proveedor,
    articulosPorId: Object.fromEntries(fuente.entrada.conocidoPorSes.articulosPorRenglon.map((a) => [a.articuloSesId, fichaDe(a.articuloSesId)])),
    tiposComprobante: CATALOGOS.tiposComprobante, tiposIva: CATALOGOS.tiposIva, tributos: CATALOGOS.tributos, tributosRoles: CATALOGOS.roles,
  })
  const clave = dto.formulario.tributosAdicionales[0].claveConcepto
  return elegirRolDecision(elegirTributoDecision(elegirCantidadDecision(decisionesIniciales(), 3, 'PACKS', '48'), clave, '11'), clave, '1')
}
const confirmar = async (t, ejecucionId) => t.confirmar(ID, ejecucionId, construirCuerpoConfirmacionEjecucion({ decisiones: await decisionesDe(t), proveedorId: 7 }))

// Deja en ARCHIVOS una ejecución de la familia operativa, completa y confirmada, como las que existían antes de la persistencia en PostgreSQL.
const entornoConHistorico = async () => {
  const modelo = (await operativas(await crearEstadoSimulado({ directorio: mkdtempSync(join(tmpdir(), 'etapa7-modelo-')) })))[0]
  const directorio = mkdtempSync(join(tmpdir(), 'etapa7-'))
  const t = await crearEstadoSimulado({ directorio, procesados: false })
  const creada = await t.ejecuciones.crear({
    empresaId: EMPRESA_SIMULADA, usuarioId: '22222222-2222-4222-8222-222222222222', documento: modelo.documento,
    contenido: { versiones: modelo.versiones, entrada: modelo.entrada },
  })
  await t.ejecuciones.actualizar({
    empresaId: EMPRESA_SIMULADA, documentoId: ID, ejecucionId: creada.ejecucionId,
    cambios: () => ({
      estado: 'COMPLETADA', respuestaOriginal: modelo.respuestaOriginal, estructura: modelo.estructura, metricas: modelo.metricas,
      confirmacionReview: { confirmadaEn: '2026-11-30T00:00:00.000Z', decisiones: { tributos: {} }, proveedorId: 7 },
    }),
  })
  return { t, directorio, historicaId: creada.ejecucionId }
}

test('documento histórico sin ejecución en PostgreSQL: vuelve a Preparación aunque tenga indicadores y archivos confirmados', async () => {
  const { t, directorio } = await entornoConHistorico()
  const antes = huellas(directorio)
  assert.ok(antes.length > 0, 'el histórico existe en archivos')
  for (const documento of HISTORICOS) assert.equal(await ruta(t, documento), `${base}/preparacion-factura`, JSON.stringify(documento))
  await assert.rejects(() => t.hidratacion(ID), { status: 404, code: 'LABO2_HIDRATACION_SIN_EJECUCION' })
  await assert.rejects(() => t.revision(ID), { status: 409, code: 'REVISION_SIN_EJECUCION' })
  assert.deepEqual(await operativas(t), [], 'no se migra nada a PostgreSQL')
  assert.deepEqual(huellas(directorio), antes, 'no se modifica, crea ni elimina ningún archivo')
})

test('después recorre consulta, Revisión e ingreso nuevos sin tocar el archivo histórico', async () => {
  const { t, directorio, historicaId } = await entornoConHistorico()
  const antes = huellas(directorio)

  const { ejecucionId } = await t.procesar(ID)
  assert.notEqual(ejecucionId, historicaId)
  assert.equal(await ruta(t, CONFIRMADO), `${base}/revision-factura`, 'el documento confirmado antes no saltea la Revisión nueva')

  await confirmar(t, ejecucionId)
  assert.equal(await ruta(t, SIN_INDICADORES), `${base}/revision-factura`, 'falta la confirmación documental')
  assert.equal(await ruta(t, CONFIRMADO), `${base}/ingreso-factura`)
  assert.deepEqual(huellas(directorio), antes)
})

test('trabajo confirmado: se recupera la misma ejecución con sus decisiones, y los intentos incompletos no la desplazan', async () => {
  const t = await crearEstadoSimulado({ directorio: mkdtempSync(join(tmpdir(), 'etapa7-')) })
  const [{ ejecucionId, documento, versiones, entrada }] = await operativas(t)
  const decisiones = await decisionesDe(t)
  await confirmar(t, ejecucionId)

  const recuperar = async () => {
    assert.equal(await ruta(t, CONFIRMADO), `${base}/ingreso-factura`)
    const fuente = await t.revision(ID)
    assert.equal(fuente.ejecucionId, ejecucionId)
    assert.equal(motivoIngresoBloqueado(fuente), null)
    assert.equal(fuente.confirmacionReview.proveedorId, 7)
    assert.deepEqual(decisionesConfirmadasDeLaEjecucion(fuente).cantidades, decisiones.cantidades)
    assert.deepEqual(decisionesConfirmadasDeLaEjecucion(fuente).tributos, decisiones.tributos)
  }
  await recuperar()

  for (const estado of ['INICIADA', 'FALLIDA']) {
    await new Promise((listo) => setTimeout(listo, 5))
    const nueva = await t.ejecucionesOperativas.crear({ empresaId: EMPRESA_SIMULADA, usuarioId: '22222222-2222-4222-8222-222222222222', documento, contenido: { versiones, entrada } })
    if (estado === 'FALLIDA') await t.ejecucionesOperativas.actualizar({ empresaId: EMPRESA_SIMULADA, documentoId: ID, ejecucionId: nueva.ejecucionId, cambios: () => ({ estado }) })
    await recuperar()
  }
})

test('ejecución vigente más nueva: la confirmación anterior no vale; si no es utilizable no se retrocede a la confirmada', async () => {
  const t = await crearEstadoSimulado({ directorio: mkdtempSync(join(tmpdir(), 'etapa7-')) })
  const [anterior] = await operativas(t)
  await confirmar(t, anterior.ejecucionId)

  await new Promise((listo) => setTimeout(listo, 5))
  const { ejecucionId } = await t.procesar(ID)
  assert.equal(await ruta(t, CONFIRMADO), `${base}/revision-factura`)
  assert.equal((await t.revision(ID)).ejecucionId, ejecucionId)

  await t.ejecucionesOperativas.actualizar({ empresaId: EMPRESA_SIMULADA, documentoId: ID, ejecucionId, cambios: () => ({ estructura: { valida: false, errores: ['x'], cobertura: { completa: false } } }) })
  await assert.rejects(() => t.hidratacion(ID), { code: 'LABO2_HIDRATACION_EJECUCION_NO_UTILIZABLE' })
  assert.equal(await ruta(t, CONFIRMADO), `${base}/preparacion-factura`)
  assert.equal(FAMILIA_OPERATIVA, 'FISCAL_AUTONOMA_SIN_PACK_1')
})

test('confirmar una ejecución anula la confirmación documental anterior; una confirmación rechazada no la toca', async () => {
  const t = await crearEstadoSimulado({ directorio: mkdtempSync(join(tmpdir(), 'etapa7-')) })
  const [anterior] = await operativas(t)
  const marca = { version: 1, estado: 'CONTINGENCIA', confirmadoPorOperador: true, motivosContingencia: ['LABORATORIO_2'] }
  const documentar = () => t.documentos.set(ID, { estado: 'PENDIENTE', datos_json: { otro: 1, resultadoRevision: marca } })

  documentar()
  await new Promise((listo) => setTimeout(listo, 5))
  const { ejecucionId } = await t.procesar(ID)
  await assert.rejects(() => confirmar(t, anterior.ejecucionId), { code: 'LABO2_EJECUCION_DESACTUALIZADA' })
  assert.deepEqual(t.documentos.get(ID).datos_json, { otro: 1, resultadoRevision: marca })

  await confirmar(t, ejecucionId)
  assert.deepEqual(t.documentos.get(ID).datos_json, { otro: 1 })
  // Reconfirmar la misma ejecución también anula la confirmación documental que hubiera.
  documentar()
  await confirmar(t, ejecucionId)
  assert.deepEqual(t.documentos.get(ID).datos_json, { otro: 1 })
})
