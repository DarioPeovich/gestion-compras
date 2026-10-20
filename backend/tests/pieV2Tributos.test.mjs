import assert from 'node:assert/strict'
import test from 'node:test'

import { claveTributoPortable, identidadTributariaValida } from '../src/domain/interpretacionPie/tributosPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { codigos, conDecisionIA, generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'

// Tributos globales del pie v2: identidad PORTABLE propuesta por la IA o el operador; SES resuelve
// el ID local sólo con una correspondencia unívoca en la configuración recibida. Nunca por etiqueta.

const tributo = (resultado, id) => resultado.tributosGlobales.find((item) => item.id === id)

test('resolución unívoca con la configuración local de la empresa', () => {
  const { entrada, ids } = generarEscenarioPie({ percepciones: 2 }, 51)
  const resultado = verificarPieV2(entrada)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.deepEqual(
    (({ estado, clave, tributoSesId, tributosRolesID }) => ({ estado, clave, tributoSesId, tributosRolesID }))(tributo(resultado, ids['percepcion:1'])),
    { estado: 'RESUELTO', clave: 'PERCEPCION|IIBB|AR-C', tributoSesId: 101, tributosRolesID: 2 },
  )
})

test('sin correspondencia o con más de una: PENDIENTE, sin elegir', () => {
  const { entrada, ids } = generarEscenarioPie({}, 52)
  const sin = structuredClone(entrada)
  sin.configuracionTributos = []
  const resultadoSin = verificarPieV2(sin)
  assert.equal(resultadoSin.verificacionV2.estado, 'CON_PENDIENTES')
  assert.equal(tributo(resultadoSin, ids['percepcion:0']).motivo, 'SIN_CONFIGURACION')
  assert.equal(tributo(resultadoSin, ids['percepcion:0']).tributoSesId, null)
  const doble = structuredClone(entrada)
  doble.configuracionTributos.push({ ...doble.configuracionTributos[0], tributoSesId: 999 })
  const resultadoDoble = verificarPieV2(doble)
  assert.equal(tributo(resultadoDoble, ids['percepcion:0']).motivo, 'CONFIGURACION_AMBIGUA')
  assert.ok(codigos(resultadoDoble.verificacionV2.pendientes).includes('TRIBUTO_SIN_RESOLUCION_UNIVOCA'))
})

test('identidad OTRO nunca se resuelve sola, aunque la configuración la tenga', () => {
  const { entrada, ids } = generarEscenarioPie({}, 53)
  const otro = conDecisionIA(entrada, ids['percepcion:0'], { identidadTributaria: { clase: 'OTRO', impuesto: null, jurisdiccion: null } })
  otro.configuracionTributos.push({ identidadTributaria: { clase: 'OTRO', impuesto: null, jurisdiccion: null }, tributoSesId: 7, tributosRolesID: 2, origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id: 1, updatedAt: null } })
  const resultado = verificarPieV2(otro)
  assert.equal(tributo(resultado, ids['percepcion:0']).motivo, 'IDENTIDAD_NO_PORTABLE')
  assert.ok(codigos(resultado.verificacionV2.pendientes).includes('TRIBUTO_IDENTIDAD_NO_PORTABLE'))
  const impuestoOtro = conDecisionIA(entrada, ids['percepcion:0'], { identidadTributaria: { clase: 'PERCEPCION', impuesto: 'OTRO', jurisdiccion: null } })
  assert.equal(tributo(verificarPieV2(impuestoOtro), ids['percepcion:0']).estado, 'PENDIENTE')
})

test('identidad portable inválida: incoherencia', () => {
  assert.equal(identidadTributariaValida({ clase: 'PERCEPCION', impuesto: null, jurisdiccion: null }), false)
  assert.equal(identidadTributariaValida({ clase: 'TASA', impuesto: 'IIBB', jurisdiccion: null }), false)
  assert.equal(identidadTributariaValida({ clase: 'TASA', impuesto: null, jurisdiccion: 'AR-B' }), true)
  assert.equal(claveTributoPortable({ clase: 'TASA', impuesto: null, jurisdiccion: null }), 'TASA|-|-')
  const { entrada, ids } = generarEscenarioPie({}, 54)
  const invalida = conDecisionIA(entrada, ids['percepcion:0'], { identidadTributaria: { clase: 'PERCEPCION', impuesto: null, jurisdiccion: 'AR-B' } })
  assert.ok(codigos(verificarPieV2(invalida).verificacionV2.incoherencias).includes('IDENTIDAD_TRIBUTARIA_INVALIDA'))
})

test('la resolución no depende de la etiqueta ni del código impresos: sólo de la identidad portable', () => {
  const a = generarEscenarioPie({}, 55)
  const b = generarEscenarioPie({ semillaEtiquetas: 987654 }, 55)
  const tributosDe = (escenario) => verificarPieV2(escenario.entrada).tributosGlobales
    .map(({ clave, estado, tributoSesId, tributosRolesID, importe }) => ({ clave, estado, tributoSesId, tributosRolesID, importe }))
  assert.notDeepEqual(
    a.entrada.documento.conceptosPieObservados.map(({ etiquetaObservada }) => etiquetaObservada),
    b.entrada.documento.conceptosPieObservados.map(({ etiquetaObservada }) => etiquetaObservada),
  )
  assert.deepEqual(tributosDe(a), tributosDe(b))
  // Misma etiqueta, otra identidad propuesta → otra resolución.
  const otraIdentidad = conDecisionIA(a.entrada, a.ids['percepcion:0'], { identidadTributaria: { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-Z' } })
  assert.equal(tributo(verificarPieV2(otraIdentidad), a.ids['percepcion:0']).motivo, 'SIN_CONFIGURACION')
})

test('TASA subespecificada: PENDIENTE aunque exista exactamente una configuración local, y nunca se aplica sola', async () => {
  const { decidirAplicacionAutomaticaPieV2 } = await import('../src/domain/interpretacionPie/verificadorPieV2.js')
  const { entrada, ids } = generarEscenarioPie({}, 56)
  const tasa = { clase: 'TASA', impuesto: null, jurisdiccion: 'AR-B' }
  const conTasa = conDecisionIA(entrada, ids['percepcion:0'], { identidadTributaria: tasa })
  conTasa.configuracionTributos = [{ identidadTributaria: tasa, tributoSesId: 31, tributosRolesID: 2, origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id: 1, updatedAt: null } }]
  const resultado = verificarPieV2(conTasa)
  assert.deepEqual(
    (({ estado, motivo, tributoSesId }) => ({ estado, motivo, tributoSesId }))(tributo(resultado, ids['percepcion:0'])),
    { estado: 'PENDIENTE', motivo: 'IDENTIDAD_SUBESPECIFICADA', tributoSesId: null },
  )
  assert.equal(resultado.verificacionV2.estado, 'CON_PENDIENTES')
  assert.ok(codigos(resultado.verificacionV2.pendientes).includes('TRIBUTO_IDENTIDAD_SUBESPECIFICADA'))
  assert.equal(decidirAplicacionAutomaticaPieV2({ resultado, huellaPropuesta: resultado.huellaInsumos }).aplicable, false)
  assert.equal(resultado.compatibilidadV1.materializada, false, 'tampoco se materializa en v1')
  // También sin jurisdicción.
  const sinJurisdiccion = conDecisionIA(entrada, ids['percepcion:0'], { identidadTributaria: { clase: 'TASA', impuesto: null, jurisdiccion: null } })
  sinJurisdiccion.configuracionTributos = [{ identidadTributaria: { clase: 'TASA', impuesto: null, jurisdiccion: null }, tributoSesId: 32, tributosRolesID: 2, origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id: 1, updatedAt: null } }]
  assert.equal(tributo(verificarPieV2(sinJurisdiccion), ids['percepcion:0']).estado, 'PENDIENTE')
})

test('PERCEPCION IIBB sin jurisdicción: subespecificada, PENDIENTE aunque haya una única configuración; no se aplica ni materializa', async () => {
  const { decidirAplicacionAutomaticaPieV2 } = await import('../src/domain/interpretacionPie/verificadorPieV2.js')
  const { validarRespuestaIAPieV2 } = await import('../src/domain/interpretacionPie/contratoPieV2.js')
  const { entrada, ids } = generarEscenarioPie({}, 57)
  const sinJurisdiccion = { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: null }
  const variante = conDecisionIA(entrada, ids['percepcion:0'], { identidadTributaria: sinJurisdiccion })
  variante.configuracionTributos = [{ identidadTributaria: sinJurisdiccion, tributoSesId: 41, tributosRolesID: 2, origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id: 1, updatedAt: null } }]
  assert.equal(validarRespuestaIAPieV2(variante.decisiones.ia).valida, true, 'jurisdicción null es válida en el contrato')
  const resultado = verificarPieV2(variante)
  assert.deepEqual(
    (({ estado, motivo, tributoSesId, tributosRolesID }) => ({ estado, motivo, tributoSesId, tributosRolesID }))(tributo(resultado, ids['percepcion:0'])),
    { estado: 'PENDIENTE', motivo: 'IDENTIDAD_SUBESPECIFICADA', tributoSesId: null, tributosRolesID: null },
  )
  assert.equal(resultado.verificacionV2.estado, 'CON_PENDIENTES')
  assert.equal(resultado.verificacionV2.incoherencias.length, 0, 'no es un error de esquema ni una incoherencia')
  const pendiente = resultado.verificacionV2.pendientes.find(({ codigo }) => codigo === 'TRIBUTO_IDENTIDAD_SUBESPECIFICADA')
  assert.match(pendiente.mensaje, /PERCEPCION\|IIBB\|-/)
  assert.doesNotMatch(pendiente.mensaje, /tasa/i, 'el mensaje es genérico')
  assert.equal(decidirAplicacionAutomaticaPieV2({ resultado, huellaPropuesta: resultado.huellaInsumos }).aplicable, false)
  assert.equal(resultado.compatibilidadV1.materializada, false)
})

test('PERCEPCION IIBB con jurisdicción explícita: resolución normal con una única coincidencia', () => {
  const { entrada, ids } = generarEscenarioPie({}, 58)
  const conJurisdiccion = { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' }
  const variante = conDecisionIA(entrada, ids['percepcion:0'], { identidadTributaria: conJurisdiccion })
  variante.configuracionTributos = [{ identidadTributaria: conJurisdiccion, tributoSesId: 42, tributosRolesID: 2, origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id: 1, updatedAt: null } }]
  const resultado = verificarPieV2(variante)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', JSON.stringify(resultado.verificacionV2))
  assert.deepEqual(
    (({ estado, tributoSesId }) => ({ estado, tributoSesId }))(tributo(resultado, ids['percepcion:0'])),
    { estado: 'RESUELTO', tributoSesId: 42 },
  )
})

test('percepciones nacionales (IVA, GANANCIAS) sin jurisdicción: no las bloquea la regla de subespecificación', async () => {
  const { decidirAplicacionAutomaticaPieV2 } = await import('../src/domain/interpretacionPie/verificadorPieV2.js')
  for (const [impuesto, tributoSesId] of [['IVA', 43], ['GANANCIAS', 44]]) {
    const { entrada, ids } = generarEscenarioPie({}, 59)
    const nacional = { clase: 'PERCEPCION', impuesto, jurisdiccion: null }
    const variante = conDecisionIA(entrada, ids['percepcion:0'], { identidadTributaria: nacional })
    variante.configuracionTributos = [{ identidadTributaria: nacional, tributoSesId, tributosRolesID: 2, origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id: 1, updatedAt: null } }]
    const resultado = verificarPieV2(variante)
    assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', `${impuesto} ${JSON.stringify(resultado.verificacionV2)}`)
    assert.deepEqual(
      (({ estado, tributoSesId: id }) => ({ estado, tributoSesId: id }))(tributo(resultado, ids['percepcion:0'])),
      { estado: 'RESUELTO', tributoSesId },
    )
    assert.equal(decidirAplicacionAutomaticaPieV2({ resultado, huellaPropuesta: resultado.huellaInsumos }).aplicable, true)
  }
})
