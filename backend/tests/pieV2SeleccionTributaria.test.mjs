import assert from 'node:assert/strict'
import test from 'node:test'

import { ESQUEMA_RESPUESTA_IA_PIE_V2, validarRespuestaIAPieV2 } from '../src/domain/interpretacionPie/contratoPieV2.js'
import { decidirAplicacionAutomaticaPieV2, verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { codigos, conDecisionIA, configuracionSintetica, generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'

// Selección tributaria LOCAL del operador (P3B-0): canal separado de la decisión semántica, vinculado
// al id estable de la observación, validado contra el catálogo y la clase del rol, con prioridad
// sobre la configuración automática y sin modificar la identidad portable.

const TASA = { clase: 'TASA', impuesto: null, jurisdiccion: 'AR-B' }
const IIBB_SIN_JURISDICCION = { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: null }
const OTRO = { clase: 'OTRO', impuesto: null, jurisdiccion: null }

const escenario = (identidad, semilla = 201) => {
  const generado = generarEscenarioPie({}, semilla)
  return { ...generado, entrada: conDecisionIA(generado.entrada, generado.ids['percepcion:0'], { identidadTributaria: identidad }) }
}
const conSelecciones = (entrada, selecciones) => {
  const copia = structuredClone(entrada)
  copia.decisiones.resolucionesTributariasOperador = selecciones
  return copia
}
const tributo = (resultado, id) => resultado.tributosGlobales.find((item) => item.id === id)
const seleccion = (resultado, id) => resultado.seleccionesTributarias.find((item) => item.id === id)
const incoherencias = (resultado) => codigos(resultado.verificacionV2.incoherencias)
const pendientes = (resultado) => codigos(resultado.verificacionV2.pendientes)

for (const [nombre, identidad, rol] of [['TASA', TASA, 1], ['IIBB sin jurisdicción', IIBB_SIN_JURISDICCION, 2], ['OTRO', OTRO, 2]]) {
  test(`${nombre}: la selección local válida lo resuelve con fuente OPERADOR y conserva la identidad portable`, () => {
    const { entrada, ids } = escenario(identidad)
    const id = ids['percepcion:0']
    const resultado = verificarPieV2(conSelecciones(entrada, [{ id, tributoSesId: 31, tributosRolesID: rol }]))
    assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', JSON.stringify(resultado.verificacionV2))
    assert.deepEqual(
      (({ estado, fuente, tributoSesId, tributosRolesID, identidadTributaria }) => ({ estado, fuente, tributoSesId, tributosRolesID, identidadTributaria }))(tributo(resultado, id)),
      { estado: 'RESUELTO', fuente: 'OPERADOR', tributoSesId: 31, tributosRolesID: rol, identidadTributaria: identidad },
    )
    assert.equal(seleccion(resultado, id).estado, 'APLICADA')
    assert.equal(tributo(resultado, id).clave.startsWith(identidad.clase), true, 'la clave sigue siendo la de la identidad portable')
    assert.equal(resultado.compatibilidadV1.materializada, true)
  })

  test(`${nombre}: sin selección sigue sin resolverse automáticamente, aunque haya configuración coincidente`, () => {
    const { entrada, ids } = escenario(identidad)
    const conConfiguracion = structuredClone(entrada)
    conConfiguracion.configuracionTributos = [configuracionSintetica(identidad, 31, { tributosRolesID: rol })]
    const resultado = verificarPieV2(conConfiguracion)
    assert.equal(tributo(resultado, ids['percepcion:0']).estado, 'PENDIENTE')
    assert.equal(resultado.verificacionV2.estado, 'CON_PENDIENTES')
    assert.equal(decidirAplicacionAutomaticaPieV2({ resultado, huellaPropuesta: resultado.huellaInsumos }).aplicable, false)
  })
}

test('selección con tributo o rol inexistentes en el catálogo: incoherencia y selección INVALIDA', () => {
  const { entrada, ids } = escenario(TASA)
  const id = ids['percepcion:0']
  const tributoInexistente = verificarPieV2(conSelecciones(entrada, [{ id, tributoSesId: 5000, tributosRolesID: 1 }]))
  assert.ok(incoherencias(tributoInexistente).includes('SELECCION_TRIBUTO_INEXISTENTE'))
  assert.equal(seleccion(tributoInexistente, id).estado, 'INVALIDA')
  assert.equal(tributo(tributoInexistente, id).estado, 'PENDIENTE')
  const rolInexistente = verificarPieV2(conSelecciones(entrada, [{ id, tributoSesId: 31, tributosRolesID: 9 }]))
  assert.ok(incoherencias(rolInexistente).includes('SELECCION_ROL_INEXISTENTE'))
})

test('rol incompatible con la clase semántica: percepción con rol de impuesto; retención nunca', () => {
  const { entrada, ids } = escenario({ clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' })
  const id = ids['percepcion:0']
  assert.ok(incoherencias(verificarPieV2(conSelecciones(entrada, [{ id, tributoSesId: 31, tributosRolesID: 1 }]))).includes('SELECCION_ROL_INCOMPATIBLE'))
  const tasa = escenario(TASA)
  assert.ok(incoherencias(verificarPieV2(conSelecciones(tasa.entrada, [{ id: tasa.ids['percepcion:0'], tributoSesId: 31, tributosRolesID: 3 }]))).includes('SELECCION_ROL_INCOMPATIBLE'))
})

test('observación desconocida, selección duplicada o IDs no positivos: incoherencias desde el inicio', () => {
  const { entrada, ids } = escenario(TASA)
  const id = ids['percepcion:0']
  assert.ok(incoherencias(verificarPieV2(conSelecciones(entrada, [{ id: 'obs:ffffffffffffffff', tributoSesId: 31, tributosRolesID: 1 }]))).includes('SELECCION_TRIBUTARIA_ID_DESCONOCIDO'))
  assert.ok(incoherencias(verificarPieV2(conSelecciones(entrada, [{ id: 'cualquiera', tributoSesId: 31, tributosRolesID: 1 }]))).includes('SELECCION_TRIBUTARIA_ID_DESCONOCIDO'))
  const duplicada = verificarPieV2(conSelecciones(entrada, [{ id, tributoSesId: 31, tributosRolesID: 1 }, { id, tributoSesId: 32, tributosRolesID: 1 }]))
  assert.ok(incoherencias(duplicada).includes('SELECCION_TRIBUTARIA_DUPLICADA'))
  assert.equal(tributo(duplicada, id).estado, 'PENDIENTE', 'ninguna de las dos se aplica')
  assert.deepEqual(duplicada.seleccionesTributarias.map(({ estado }) => estado), ['INVALIDA', 'INVALIDA'])
  for (const valores of [[0, 1], [31, -1], [31, 0]]) {
    assert.ok(incoherencias(verificarPieV2(conSelecciones(entrada, [{ id, tributoSesId: valores[0], tributosRolesID: valores[1] }]))).includes('SELECCION_TRIBUTARIA_IDS_INVALIDOS'))
  }
})

test('selección sobre una decisión final no tributaria o sobre una observación sin importe: incoherencia', () => {
  const { entrada, ids } = escenario(TASA)
  const sobreNeto = verificarPieV2(conSelecciones(entrada, [{ id: ids.neto, tributoSesId: 31, tributosRolesID: 1 }]))
  assert.ok(incoherencias(sobreNeto).includes('SELECCION_TRIBUTARIA_SOBRE_NO_TRIBUTO'))
  assert.equal(seleccion(sobreNeto, ids.neto).estado, 'INVALIDA')
  const sinImporte = verificarPieV2(conSelecciones(entrada, [{ id: ids['sinImporte:0'], tributoSesId: 31, tributosRolesID: 1 }]))
  assert.ok(incoherencias(sinImporte).includes('SELECCION_TRIBUTARIA_SOBRE_NO_TRIBUTO'))
})

test('selección anticipada: inactiva hasta que exista la decisión tributaria; después se aplica', () => {
  const { entrada, ids } = escenario(TASA)
  const id = ids['percepcion:0']
  const anticipada = conSelecciones(conDecisionIA(entrada, id, { rol: 'PENDIENTE', concepto: null, identidadTributaria: null }), [{ id, tributoSesId: 31, tributosRolesID: 1 }])
  const incompleta = verificarPieV2(anticipada)
  assert.equal(seleccion(incompleta, id).estado, 'INACTIVA')
  assert.equal(incompleta.verificacionV2.incoherencias.length, 0)
  assert.ok(codigos(incompleta.verificacionV2.advertencias).includes('SELECCION_TRIBUTARIA_INACTIVA'))
  assert.equal(incompleta.tributosGlobales.some((item) => item.id === id), false, 'no resuelve nada sin decisión tributaria')
  const completa = verificarPieV2(conSelecciones(entrada, [{ id, tributoSesId: 31, tributosRolesID: 1 }]))
  assert.equal(seleccion(completa, id).estado, 'APLICADA')

  // Decisión no tributaria mientras otra observación sigue pendiente: inactiva, todavía no incoherente.
  const otraPendiente = conDecisionIA(conSelecciones(entrada, [{ id: ids['informativo:0'], tributoSesId: 31, tributosRolesID: 1 }]), id, { rol: 'PENDIENTE', concepto: null, identidadTributaria: null })
  const parcial = verificarPieV2(otraPendiente)
  assert.equal(seleccion(parcial, ids['informativo:0']).estado, 'INACTIVA')
  assert.equal(incoherencias(parcial).includes('SELECCION_TRIBUTARIA_SOBRE_NO_TRIBUTO'), false)
  const final = verificarPieV2(conSelecciones(entrada, [{ id: ids['informativo:0'], tributoSesId: 31, tributosRolesID: 1 }]))
  assert.ok(incoherencias(final).includes('SELECCION_TRIBUTARIA_SOBRE_NO_TRIBUTO'), 'en el conjunto final es incoherente')
})

test('prioridad del operador sobre la configuración automática, con advertencia y ambos valores para auditoría', () => {
  const { entrada, ids } = generarEscenarioPie({}, 202)
  const id = ids['percepcion:0']
  const resultado = verificarPieV2(conSelecciones(entrada, [{ id, tributoSesId: 555, tributosRolesID: 2 }]))
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  const resuelto = tributo(resultado, id)
  assert.deepEqual([resuelto.fuente, resuelto.tributoSesId], ['OPERADOR', 555])
  assert.deepEqual(resuelto.configuracionAutomatica, {
    tributoSesId: 100, tributosRolesID: 2, origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id: 100, updatedAt: null },
  })
  assert.ok(codigos(resultado.verificacionV2.advertencias).includes('SELECCION_LOCAL_DIFIERE_DE_CONFIGURACION'))
  // Sin selección, la misma observación usa la configuración, con su origen.
  const automatico = tributo(verificarPieV2(entrada), id)
  assert.deepEqual([automatico.fuente, automatico.tributoSesId, automatico.configuracion.fuente], ['CONFIGURACION', 100, 'IDENTIDAD_EMPRESA'])
})

test('la selección no saltea el doble registro con un tributo de línea', () => {
  const { entrada, ids } = escenario({ clase: 'ICL', impuesto: null, jurisdiccion: null })
  const resultado = verificarPieV2(conSelecciones(entrada, [{ id: ids['percepcion:0'], tributoSesId: 31, tributosRolesID: 1 }]))
  assert.ok(incoherencias(resultado).includes('DOBLE_REGISTRO_TRIBUTO_LINEA'))
  assert.equal(seleccion(resultado, ids['percepcion:0']).estado, 'INACTIVA')
})

test('sin catálogo no se verifica ninguna resolución local: queda pendiente', () => {
  const { entrada, ids } = escenario(TASA)
  const sinCatalogo = conSelecciones(entrada, [{ id: ids['percepcion:0'], tributoSesId: 31, tributosRolesID: 1 }])
  sinCatalogo.catalogoTributario = null
  const resultado = verificarPieV2(sinCatalogo)
  assert.ok(pendientes(resultado).includes('TRIBUTO_NO_VERIFICABLE'))
  assert.equal(tributo(resultado, ids['percepcion:0']).estado, 'PENDIENTE')
  const automatico = generarEscenarioPie({}, 203)
  automatico.entrada.catalogoTributario = null
  assert.ok(pendientes(verificarPieV2(automatico.entrada)).includes('TRIBUTO_NO_VERIFICABLE'))
})

test('configuración automática no vigente o con rol incompatible: pendiente, nunca resuelta', () => {
  const { entrada, ids } = generarEscenarioPie({}, 204)
  const noVigente = structuredClone(entrada)
  noVigente.configuracionTributos[0].tributoSesId = 5000
  assert.ok(pendientes(verificarPieV2(noVigente)).includes('CONFIGURACION_TRIBUTARIA_NO_VIGENTE'))
  const rolImpuesto = structuredClone(entrada)
  rolImpuesto.configuracionTributos[0].tributosRolesID = 1
  const resultado = verificarPieV2(rolImpuesto)
  assert.ok(pendientes(resultado).includes('CONFIGURACION_TRIBUTARIA_ROL_INCOMPATIBLE'))
  assert.equal(tributo(resultado, ids['percepcion:0']).estado, 'PENDIENTE')
})

test('la IA nunca recibe ni produce IDs locales: su esquema no los admite', () => {
  const esquema = JSON.stringify(ESQUEMA_RESPUESTA_IA_PIE_V2)
  assert.doesNotMatch(esquema, /tributoSesId|tributosRolesID|resolucionesTributariasOperador|catalogo/)
  const { entrada } = generarEscenarioPie({}, 205)
  const conIds = { ...entrada.decisiones.ia, resolucionesTributariasOperador: [] }
  assert.equal(validarRespuestaIAPieV2(conIds).valida, false)
  const item = { ...entrada.decisiones.ia.observaciones[0], tributoSesId: 31 }
  assert.equal(validarRespuestaIAPieV2({ ...entrada.decisiones.ia, observaciones: [item] }).valida, false)
})
