import assert from 'node:assert/strict'
import test from 'node:test'

import { validarAplicacionPieV2, validarResultadoPieV2 } from '../src/domain/interpretacionPie/esquemaResultadoPieV2.js'
import { decidirAplicacionAutomaticaPieV2, verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { conDecisionIA, conRespuesta, generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'

// El resultado completo de verificarPieV2 (y la decisión de aplicabilidad) se valida con un esquema
// estricto y sobrevive a la serialización sin pérdida: es lo que se persistirá, sin una segunda
// representación.

const conSelecciones = (entrada, selecciones) => {
  const copia = structuredClone(entrada)
  copia.decisiones.resolucionesTributariasOperador = selecciones
  return copia
}

const casos = () => {
  const base = generarEscenarioPie({ sinImporte: 2, informativos: 2, percepciones: 2 }, 301)
  const { entrada, ids } = base
  const tasa = conDecisionIA(entrada, ids['percepcion:0'], { identidadTributaria: { clase: 'TASA', impuesto: null, jurisdiccion: 'AR-B' } })
  const sinDetalle = structuredClone(entrada)
  delete sinDetalle.detalle.tolerancias
  const duplicado = structuredClone(entrada)
  duplicado.detalle.columnas.push({ ...duplicado.detalle.columnas[0] })
  const sinObservaciones = structuredClone(entrada)
  sinObservaciones.documento.conceptosPieObservados = []
  return {
    verificada: entrada,
    tasaConSeleccion: conSelecciones(tasa, [{ id: ids['percepcion:0'], tributoSesId: 31, tributosRolesID: 1 }]),
    tasaPendiente: tasa,
    seleccionesInvalidas: conSelecciones(entrada, [{ id: 'x', tributoSesId: 0, tributosRolesID: -1 }, { id: ids.neto, tributoSesId: 31, tributosRolesID: 1 }]),
    incoherente: conDecisionIA(entrada, ids.total, { rol: 'COMPONENTE', concepto: 'NETO_NO_GRAVADO' }),
    conAmbiguedad: conRespuesta(entrada, (ia) => ({ ...ia, ambiguedades: [{ ids: [ids.neto], descripcion: 'duda sintética' }] })),
    sinIA: (() => { const copia = structuredClone(entrada); copia.decisiones.ia = null; return copia })(),
    entradaInvalida: sinDetalle,
    detalleDuplicado: duplicado,
    sinObservaciones,
  }
}

test('round-trip: resultado real → esquema → JSON → parseo → esquema, sin pérdida', () => {
  for (const [nombre, entrada] of Object.entries(casos())) {
    const resultado = verificarPieV2(entrada)
    const primera = validarResultadoPieV2(resultado)
    assert.equal(primera.valido, true, `${nombre}: ${primera.errores.join('; ')}`)
    const reconstruido = JSON.parse(JSON.stringify(resultado))
    assert.deepEqual(reconstruido, resultado, `${nombre}: la serialización no pierde información`)
    assert.equal(validarResultadoPieV2(reconstruido).valido, true, nombre)
    const aplicacion = decidirAplicacionAutomaticaPieV2({ resultado, huellaPropuesta: resultado.huellaInsumos ?? null })
    assert.equal(validarAplicacionPieV2(aplicacion).valido, true, `${nombre}: ${validarAplicacionPieV2(aplicacion).errores.join('; ')}`)
    assert.deepEqual(JSON.parse(JSON.stringify(aplicacion)), aplicacion)
  }
})

test('se persisten TODAS las observaciones, también sin importe o sólo textuales, con su decisión SES', () => {
  const { entrada } = generarEscenarioPie({ sinImporte: 3 }, 302)
  const conCero = structuredClone(entrada)
  conCero.documento.conceptosPieObservados.push({ orden: 90, etiquetaObservada: 'Zz', valorObservado: '0,00', valorDecimal: '0.00', semantica: null })
  const resultado = JSON.parse(JSON.stringify(verificarPieV2(conCero)))
  assert.equal(validarResultadoPieV2(resultado).valido, true)
  assert.equal(resultado.observaciones.length, conCero.documento.conceptosPieObservados.length)
  const sinImporte = resultado.observaciones.filter(({ material }) => !material)
  assert.equal(sinImporte.length, 4)
  assert.ok(sinImporte.some(({ valorNoNumerico }) => valorNoNumerico), 'incluye texto no numérico')
  assert.ok(sinImporte.some(({ valorNumerico }) => valorNumerico === '0.000000'), 'incluye importe cero')
  assert.ok(sinImporte.every(({ decision, verificacion }) => decision.origen === 'SES_ESTRUCTURAL' && verificacion === null))
})

test('el resultado conserva fuentes, configuración usada, selecciones y diagnósticos', () => {
  const { tasaConSeleccion, verificada, seleccionesInvalidas } = casos()
  const conSeleccion = verificarPieV2(tasaConSeleccion)
  assert.ok(conSeleccion.tributosGlobales.some(({ fuente }) => fuente === 'OPERADOR'))
  assert.ok(conSeleccion.tributosGlobales.some(({ fuente, configuracion }) => fuente === 'CONFIGURACION' && configuracion.fuente === 'IDENTIDAD_EMPRESA'))
  assert.deepEqual(conSeleccion.seleccionesTributarias.map(({ estado }) => estado), ['APLICADA'])
  const invalidas = verificarPieV2(seleccionesInvalidas)
  assert.equal(invalidas.verificacionV2.estado, 'NO_APLICABLE')
  assert.deepEqual(invalidas.seleccionesTributarias.map(({ estado }) => estado), ['INVALIDA', 'INVALIDA'])
  assert.match(verificarPieV2(verificada).huellaInsumos, /^[0-9a-f]{64}$/)
})

test('el esquema es estricto: rechaza campos de más, faltantes o valores fuera de vocabulario', () => {
  const resultado = verificarPieV2(casos().tasaConSeleccion)
  const variantes = [
    { ...resultado, extra: 1 },
    (({ seleccionesTributarias: _s, ...resto }) => resto)(resultado),
    { ...resultado, tributosGlobales: resultado.tributosGlobales.map((item) => ({ ...item, fuente: 'DETERMINISTICO' })) },
    { ...resultado, observaciones: resultado.observaciones.map((item) => ({ ...item, decision: item.decision && { ...item.decision, origen: 'MODELO' } })) },
    { ...resultado, observaciones: resultado.observaciones.slice(0, 1).map((item) => ({ ...item, valorNumerico: '12.5' })) },
    { ...resultado, version: 'PIE_V2_RESULTADO_2' },
  ]
  for (const variante of variantes) assert.equal(validarResultadoPieV2(variante).valido, false)
})
