import assert from 'node:assert/strict'
import test from 'node:test'

import { PieV2Error } from '../src/domain/interpretacionPie/erroresPieV2.js'
import {
  confirmarVigentePieV2,
  construirEntradaVigentePieV2,
  reconstruirDecisionesPieV2,
  superarVigentePieV2,
  validarInterpretacionPieV2Persistida,
  validarResultadoConfirmablePieV2,
} from '../src/domain/interpretacionPie/persistenciaPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'
import { generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'
import {
  FECHA_1, FECHA_2, FECHA_3, NATURALEZA, OTRO_USUARIO, USUARIO, bloqueVigente, documentoV2Base, resultadoConfirmable,
} from './helpers/pieV2Persistido.mjs'

// R1 — persistencia pura del pie v2 y su validación dentro del documento.

const valida = (bloque) => validarInterpretacionPieV2Persistida(bloque).valida
const codigo = (accion) => {
  try { accion() } catch (error) { assert.ok(error instanceof PieV2Error, String(error)); return error.code }
  assert.fail('se esperaba un PieV2Error')
}
const documentoCon = async (bloque) => ({ ...(await documentoV2Base()), interpretacionPieV2: bloque })
const documentoValido = (datos, jsonSchemaVersion = 'compras_documento_v2') => {
  try { validarDocumentoCompras({ datos, jsonSchemaVersion }); return true } catch { return false }
}

test('un documento antiguo sin pie v2 sigue siendo válido', async () => {
  assert.equal(documentoValido(await documentoV2Base()), true)
})

test('bloque vigente válido: conserva el resultado EXACTO de P1 con todas sus observaciones', async () => {
  const resultado = resultadoConfirmable({ sinImporte: 2, informativos: 1 }, 11)
  const bloque = bloqueVigente({ resultado })
  assert.equal(valida(bloque), true, JSON.stringify(validarInterpretacionPieV2Persistida(bloque).errores))
  assert.deepEqual(bloque.vigente.resultado, resultado)
  assert.equal(bloque.vigente.resultado.observaciones.filter(({ material }) => !material).length, 2)
  assert.deepEqual(bloque.vigente.versiones, { contrato: 'PIE_V2_1', resultado: 'PIE_V2_RESULTADO_1', adaptador: 'PIE_V2_ADAPTADOR_1' })
  assert.equal(documentoValido(await documentoCon(bloque)), true)
  assert.equal(documentoValido(await documentoCon(bloque), 'compras_documento_v1'), false, 'sólo V2')
})

test('descarte: el vigente pasa COMPLETO a la historia, sin truncar; vigente null sólo con historia', () => {
  const bloque = bloqueVigente()
  const superado = superarVigentePieV2({ bloque, fecha: FECHA_2, usuarioId: OTRO_USUARIO, motivo: 'DESCARTE_EXPLICITO' })
  assert.equal(superado.vigente, null)
  assert.deepEqual(superado.superados, [{
    ...bloque.vigente, estado: 'SUPERADO', superadoEn: FECHA_2, superadoPorUsuarioId: OTRO_USUARIO, motivo: 'DESCARTE_EXPLICITO',
  }])
  assert.equal(valida(superado), true)
  assert.equal(valida({ version: 1, vigente: null, superados: [] }), false, 'vigente null exige historia')
  assert.equal(codigo(() => superarVigentePieV2({ bloque: superado, fecha: FECHA_3, usuarioId: USUARIO, motivo: 'DESCARTE_EXPLICITO' })), 'PIE_V2_SIN_VIGENTE')
})

test('reconfirmación v2: el vigente anterior pasa a la historia; nunca dos vigentes ni historia truncada', () => {
  const primero = bloqueVigente({ resultado: resultadoConfirmable({}, 12) })
  const segundo = confirmarVigentePieV2({ bloque: primero, resultado: resultadoConfirmable({}, 13), fecha: FECHA_2, usuarioId: USUARIO })
  const tercero = confirmarVigentePieV2({ bloque: segundo, resultado: resultadoConfirmable({}, 14), fecha: FECHA_3, usuarioId: OTRO_USUARIO })
  assert.equal(tercero.superados.length, 2)
  assert.deepEqual(tercero.superados.map(({ motivo, confirmadaEn }) => [motivo, confirmadaEn]), [['RECONFIRMACION_V2', FECHA_1], ['RECONFIRMACION_V2', FECHA_2]])
  assert.equal(tercero.vigente.confirmadaEn, FECHA_3)
  assert.equal(valida(tercero), true)
})

test('resultado no confirmable rechazado: no verificado, con IA o con ambigüedades (sin materialización v1 sí es confirmable)', () => {
  const { entrada, ids } = generarEscenarioPie({}, 15)
  const conIA = verificarPieV2(entrada)
  assert.equal(conIA.verificacionV2.estado, 'VERIFICADA')
  assert.equal(validarResultadoConfirmablePieV2(conIA).valido, false, 'origen IA no comprobable por el servidor')
  const pendiente = structuredClone(entrada)
  pendiente.decisiones.operador = entrada.decisiones.ia.observaciones.map(({ id, explicacion: _e, ...decision }) => ({ id, decision }))
  pendiente.decisiones.ia = null
  pendiente.configuracionTributos = []
  const conPendientes = verificarPieV2(pendiente)
  assert.equal(conPendientes.verificacionV2.estado, 'CON_PENDIENTES')
  assert.equal(codigo(() => construirEntradaVigentePieV2({ resultado: conPendientes, confirmadaEn: FECHA_1, confirmadaPorUsuarioId: USUARIO })), 'PIE_V2_PERSISTIDO_INVALIDO')
  const sinMaterializar = structuredClone(resultadoConfirmable({}, 16))
  sinMaterializar.compatibilidadV1 = { materializada: false, resolucionesPieFactura: null, motivos: [{ codigo: 'X', claveConcepto: null, id: null }] }
  // La compatibilidad v1 es sólo informativa: no materializarla no impide persistir un v2 verificado.
  assert.equal(validarResultadoConfirmablePieV2(sinMaterializar).valido, true)
  const conAmbiguedad = { ...resultadoConfirmable({}, 17), ambiguedades: [{ ids: [ids.neto], descripcion: 'x' }] }
  assert.equal(validarResultadoConfirmablePieV2(conAmbiguedad).valido, false)
  const bloque = bloqueVigente()
  bloque.vigente.resultado = conPendientes
  assert.equal(valida(bloque), false)
})

test('estricto: propiedades extra, versiones, fechas o usuarios incorrectos se rechazan', () => {
  const base = bloqueVigente()
  const superado = superarVigentePieV2({ bloque: base, fecha: FECHA_2, usuarioId: USUARIO, motivo: 'DESCARTE_EXPLICITO' })
  const variantes = [
    { ...base, extra: 1 },
    { ...base, vigente: { ...base.vigente, extra: 1 } },
    { ...base, vigente: { ...base.vigente, resultado: { ...base.vigente.resultado, extra: 1 } } },
    { ...superado, superados: [{ ...superado.superados[0], extra: 1 }] },
    { ...base, version: 2 },
    { ...base, vigente: { ...base.vigente, versiones: { ...base.vigente.versiones, contrato: 'PIE_V2_2' } } },
    { ...base, vigente: { ...base.vigente, versiones: { ...base.vigente.versiones, adaptador: 'OTRO' } } },
    { ...base, vigente: { ...base.vigente, confirmadaEn: '2026-10-16' } },
    { ...base, vigente: { ...base.vigente, confirmadaEn: '2026-02-30T00:00:00.000Z' } },
    { ...base, vigente: { ...base.vigente, confirmadaPorUsuarioId: 'operador' } },
    { ...base, vigente: { ...base.vigente, estado: 'SUPERADO' } },
    { ...superado, superados: [{ ...superado.superados[0], motivo: 'BORRADO' }] },
    { ...superado, superados: [{ ...superado.superados[0], superadoEn: '2026-10-16T11:00:00.000Z' }] },
  ]
  for (const [indice, variante] of variantes.entries()) assert.equal(valida(variante), false, `variante ${indice}`)
  assert.equal(codigo(() => superarVigentePieV2({ bloque: base, fecha: 'ayer', usuarioId: USUARIO, motivo: 'DESCARTE_EXPLICITO' })), 'PIE_V2_PERSISTIDO_INVALIDO')
  assert.equal(codigo(() => superarVigentePieV2({ bloque: base, fecha: FECHA_2, usuarioId: USUARIO, motivo: 'OTRO' })), 'PIE_V2_PERSISTIDO_INVALIDO')
})

test('reapertura: decisiones del operador y selecciones aplicadas del vigente', () => {
  const { entrada, ids } = generarEscenarioPie({}, 18)
  const confirmada = structuredClone(entrada)
  confirmada.decisiones.operador = entrada.decisiones.ia.observaciones.map(({ id, explicacion: _e, ...decision }) => ({ id, decision }))
  confirmada.decisiones.ia = null
  confirmada.decisiones.resolucionesTributariasOperador = [{ id: ids['percepcion:0'], tributoSesId: 555, tributosRolesID: 2 }]
  const resultado = verificarPieV2(confirmada)
  const reabierta = reconstruirDecisionesPieV2(bloqueVigente({ resultado }))
  assert.equal(reabierta.huellaInsumos, resultado.huellaInsumos)
  assert.deepEqual(new Set(reabierta.decisionesOperador.map(({ id }) => id)), new Set(confirmada.decisiones.operador.map(({ id }) => id)))
  assert.deepEqual(reabierta.resolucionesTributariasOperador, [{ id: ids['percepcion:0'], tributoSesId: 555, tributosRolesID: 2 }])
  assert.deepEqual(reconstruirDecisionesPieV2(null), { huellaInsumos: null, decisionesOperador: [], resolucionesTributariasOperador: [] })
})

test('las funciones puras no mutan sus entradas', () => {
  const bloque = bloqueVigente()
  const copia = structuredClone(bloque)
  superarVigentePieV2({ bloque, fecha: FECHA_2, usuarioId: USUARIO, motivo: 'DESCARTE_EXPLICITO' })
  confirmarVigentePieV2({ bloque, resultado: resultadoConfirmable({}, 19), fecha: FECHA_2, usuarioId: USUARIO })
  reconstruirDecisionesPieV2(bloque)
  assert.deepEqual(bloque, copia)
})

test('validador del documento: naturaleza del neto confirmada válida e inválida', async () => {
  const conNaturaleza = async (naturaleza, cambios = {}) => {
    const datos = await documentoV2Base()
    datos.lineas[0] = { ...datos.lineas[0], resolucionNaturalezaNeto: naturaleza, ...cambios }
    return datos
  }
  assert.equal(documentoValido(await conNaturaleza(NATURALEZA)), true)
  assert.equal(documentoValido(await conNaturaleza({ ...NATURALEZA, naturaleza: 'NETO_NO_GRAVADO' })), true)
  const invalidas = [
    { ...NATURALEZA, estado: 'PROPUESTA' },
    (({ estado: _e, ...resto }) => resto)(NATURALEZA),
    { ...NATURALEZA, origen: 'IA' },
    { ...NATURALEZA, naturaleza: 'NETO_GRAVADO' },
    { ...NATURALEZA, huellaEvidencia: 'no-es-sha256' },
    { ...NATURALEZA, extra: 1 },
    null,
  ]
  for (const naturaleza of invalidas) assert.equal(documentoValido(await conNaturaleza(naturaleza)), false, JSON.stringify(naturaleza))
  assert.equal(documentoValido(await conNaturaleza(NATURALEZA), 'compras_documento_v1'), false, 'sólo V2')
})
