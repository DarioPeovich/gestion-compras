import assert from 'node:assert/strict'
import test from 'node:test'

import {
  VERSIONES_RESPUESTA_ADMITIDAS,
  validarRespuestaLaboratorioIa,
} from '../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { verificarInterpretacionLaboratorioIa } from '../src/domain/laboratorioIa/verificadorInterpretacionIntegral.js'
import { K, entradaPieFiscal, respuestaPieFiscal, respuestaPieFiscalAnterior } from './helpers/laboratorioIaPieFiscal.mjs'
import { entradaWinerod, respuestaWinerod, respuestaWinerodAnterior } from './helpers/laboratorioIaWinerod.mjs'

// Laboratorio IA — pie fiscal con dos identidades: conceptos (claveConcepto) y apariciones (orden). Facturas
// sintéticas: la entrada de «pieFiscal» tiene 8 conceptos y 7 apariciones con órdenes que no se corresponden.

const verificar = (respuesta, entrada = entradaPieFiscal()) => verificarInterpretacionLaboratorioIa({ entrada, respuesta })
const todas = (verificacion) => [...verificacion.global, ...verificacion.renglones.flatMap(({ comprobaciones }) => comprobaciones)]
const resultados = (verificacion, codigo) => todas(verificacion).filter((item) => item.codigo === codigo).map(({ resultado }) => resultado)
const con = (verificacion, resultado) => todas(verificacion).filter((item) => item.resultado === resultado)
const concepto = (respuesta, clave) => respuesta.pie.conceptos.find((item) => item.claveConcepto === clave)
const aparicion = (respuesta, orden) => respuesta.pie.apariciones.find((item) => item.orden === orden)

test('contrato nuevo: conceptos y apariciones con identidades y órdenes distintos verifican sin falsas discrepancias', () => {
  const entrada = entradaPieFiscal()
  assert.notEqual(entrada.observadoEnDocumento.pie.conceptos.length, entrada.observadoEnDocumento.pie.apariciones.length)
  const respuesta = respuestaPieFiscal()
  assert.deepEqual(validarRespuestaLaboratorioIa(respuesta), { valida: true, errores: [] })
  const copia = structuredClone(respuesta)
  const verificacion = verificar(respuesta, entrada)
  assert.deepEqual(respuesta, copia, 'la respuesta de la IA no se modifica')
  assert.equal(verificacion.version, 'LABORATORIO_IA_VERIFICACION_4')
  assert.deepEqual(con(verificacion, 'DISCREPANCIA'), [])
  assert.deepEqual(con(verificacion, 'ADVERTENCIA'), [])
  assert.deepEqual(con(verificacion, 'NO_VERIFICABLE'), [])
  assert.equal(verificacion.estado, 'SIN_DISCREPANCIAS')
  // Cada colección se compara con su propia evidencia.
  assert.equal(resultados(verificacion, 'PIE_CONCEPTO').length, 8)
  assert.equal(resultados(verificacion, 'PIE_APARICION').length, 7)
  assert.deepEqual(resultados(verificacion, 'PIE_VINCULO'), ['OK', 'OK', 'OK'])
  assert.deepEqual(verificacion.lecturaPie.compatibilidad, null)
  assert.equal(verificacion.lecturaPie.contrato, 'LABORATORIO_IA_INTEGRAL_2')
})

test('resumen de conceptos: «otras percepciones» = ICL + IDC se comprueba y no se suma como cargo', () => {
  const verificacion = verificar(respuestaPieFiscal())
  const resumenes = todas(verificacion).filter(({ codigo }) => codigo === 'PIE_RESUMEN')
  assert.equal(resumenes.length, 3)
  assert.ok(resumenes.every(({ resultado }) => resultado === 'OK'))
  assert.deepEqual(resultados(verificacion, 'SUMA_ICL'), ['OK'])
  assert.deepEqual(resultados(verificacion, 'SUMA_IDC'), ['OK'])
  // Una única percepción independiente (3.000): el total cierra sin sumar nada dos veces.
  assert.deepEqual(resultados(verificacion, 'PERCEPCION_GLOBAL'), ['OK', 'OK'])
  const total = verificacion.global.find(({ codigo }) => codigo === 'TOTAL')
  assert.deepEqual([total.resultado, total.esperado, total.informado], ['OK', '136000.000000', '136000.000000'])
})

test('resumen con redondeo: el resumen impreso difiere en un centavo de la suma de sus conceptos', () => {
  const entrada = entradaPieFiscal()
  const pie = entrada.observadoEnDocumento.pie
  pie.conceptos.find((item) => item.claveConcepto === K.otrasPercepciones).importe = '11999.99'
  pie.apariciones[4].valorNumerico = '11999.99'
  const respuesta = respuestaPieFiscal()
  concepto(respuesta, K.otrasPercepciones).importe = '11999.99'
  aparicion(respuesta, 5).importe = '11999.99'
  const verificacion = verificar(respuesta, entrada)
  assert.deepEqual(resultados(verificacion, 'PIE_RESUMEN').sort(), ['OK', 'OK', 'REDONDEO'])
  assert.deepEqual(con(verificacion, 'DISCREPANCIA'), [])
})

test('resumen mal declarado como cargo independiente: se advierte la doble contabilización y el total no cierra', () => {
  const respuesta = respuestaPieFiscal()
  concepto(respuesta, K.otrasPercepciones).tratamiento = 'CARGO_INDEPENDIENTE'
  concepto(respuesta, K.otrasPercepciones).resumeConceptos = []
  const verificacion = verificar(respuesta)
  assert.deepEqual(resultados(verificacion, 'PIE_RESUMEN_COMO_CARGO'), ['ADVERTENCIA'])
  assert.match(verificacion.global.find(({ codigo }) => codigo === 'PIE_RESUMEN_COMO_CARGO').detalle, /ICL \+ IDC/)
  const total = verificacion.global.find(({ codigo }) => codigo === 'TOTAL')
  assert.equal(total.resultado, 'DISCREPANCIA')
  assert.equal(total.diferencia, '12000.000000')
})

test('dos representaciones del mismo tributo como cargos independientes: advertencia y total que no cierra', () => {
  const respuesta = respuestaPieFiscal()
  const total = concepto(respuesta, K.ingresosBrutosTotal)
  total.tratamiento = 'CARGO_INDEPENDIENTE'
  total.resumeConceptos = []
  const verificacion = verificar(respuesta)
  assert.deepEqual(resultados(verificacion, 'PIE_DUPLICADO_POSIBLE'), ['ADVERTENCIA'])
  assert.equal(verificacion.global.find(({ codigo }) => codigo === 'TOTAL').diferencia, '3000.000000')
})

test('conceptos repetidos: una clave dos veces es contradicción; dos conceptos con la misma etiqueta no', () => {
  const respuesta = respuestaPieFiscal()
  assert.equal(new Set(respuesta.pie.conceptos.filter((item) => item.etiquetaImpresa.startsWith('ICL')).map((item) => item.etiquetaImpresa)).size, 1,
    'dos conceptos ICL con la misma etiqueta e importes distintos son legítimos')
  assert.deepEqual(con(verificar(respuesta), 'DISCREPANCIA'), [])

  respuesta.pie.conceptos.push({ ...concepto(respuesta, K.idc) })
  const verificacion = verificar(respuesta)
  assert.deepEqual(resultados(verificacion, 'PIE_CONCEPTO_DUPLICADO'), ['DISCREPANCIA'])
  assert.deepEqual(resultados(verificacion, 'TOTAL'), ['NO_VERIFICABLE'])

  const apariciones = respuestaPieFiscal()
  apariciones.pie.apariciones.push({ ...aparicion(apariciones, 1) })
  assert.deepEqual(resultados(verificar(apariciones), 'PIE_APARICION_DUPLICADA'), ['DISCREPANCIA'])
})

test('percepción global legítima: se suma una sola vez y nunca se distribuye', () => {
  const verificacion = verificar(respuestaWinerod(), entradaWinerod())
  const total = verificacion.global.find(({ codigo }) => codigo === 'TOTAL')
  assert.deepEqual([total.resultado, total.esperado], ['REDONDEO', '253382.470000'])
  assert.deepEqual(resultados(verificacion, 'PERCEPCION_GLOBAL'), ['OK', 'OK'])
  assert.deepEqual(con(verificacion, 'DISCREPANCIA'), [])
  assert.deepEqual(con(verificacion, 'ADVERTENCIA'), [])
})

test('apariciones y conceptos del OCR sin interpretar: advertencia, sin inventar un vínculo', () => {
  const respuesta = respuestaPieFiscal()
  respuesta.pie.apariciones = respuesta.pie.apariciones.filter((item) => item.orden !== 2)
  respuesta.pie.conceptos = respuesta.pie.conceptos.filter((item) => item.claveConcepto !== K.ingresosBrutosTotal)
  respuesta.pie.apariciones = respuesta.pie.apariciones.filter((item) => item.orden !== 6)
  const verificacion = verificar(respuesta)
  assert.deepEqual(resultados(verificacion, 'PIE_APARICION_OMITIDA'), ['ADVERTENCIA', 'ADVERTENCIA'])
  assert.deepEqual(resultados(verificacion, 'PIE_CONCEPTO_OMITIDO'), ['ADVERTENCIA'])
  assert.deepEqual(con(verificacion, 'DISCREPANCIA'), [])
})

test('leyendas sólo presentes en el PDF: se conservan como evidencia adicional, sin orden ni efecto en la verificación', () => {
  const sin = verificar(respuestaPieFiscal())
  const respuesta = respuestaPieFiscal()
  respuesta.pie.informacionAdicional = [{ texto: 'Leyenda que sólo figura en el PDF', explicacion: 'no está en el OCR' }]
  assert.deepEqual(validarRespuestaLaboratorioIa(respuesta), { valida: true, errores: [] })
  const verificacion = verificar(respuesta)
  assert.deepEqual(verificacion.lecturaPie.informacionAdicional, respuesta.pie.informacionAdicional)
  assert.equal('orden' in verificacion.lecturaPie.informacionAdicional[0], false)
  assert.deepEqual([verificacion.estado, verificacion.resumen], [sin.estado, sin.resumen])
})

test('referencias inexistentes: concepto, aparición, vínculo y resumen; el total pasa a no verificable', () => {
  const casos = [
    ['PIE_CONCEPTO_REFERENCIA', (r) => { concepto(r, K.percepcion).claveConcepto = 'tributosGlobalesExtraidos:99' }],
    ['PIE_APARICION_REFERENCIA', (r) => { aparicion(r, 1).orden = 99 }],
    ['PIE_VINCULO_REFERENCIA', (r) => { aparicion(r, 4).claveConcepto = 'inexistente' }],
    ['PIE_RESUMEN_REFERENCIA', (r) => { concepto(r, K.otrasPercepciones).resumeConceptos = [K.icl1, 'inexistente'] }],
  ]
  for (const [codigo, alterar] of casos) {
    const respuesta = respuestaPieFiscal()
    alterar(respuesta)
    const verificacion = verificar(respuesta)
    assert.deepEqual(resultados(verificacion, codigo), ['DISCREPANCIA'], codigo)
    assert.deepEqual(resultados(verificacion, 'TOTAL'), ['NO_VERIFICABLE'], codigo)
  }
})

test('vínculos contradictorios: representar sin concepto, concepto sin representar, importe y clasificación distintos', () => {
  const sinConcepto = respuestaPieFiscal()
  aparicion(sinConcepto, 4).claveConcepto = null
  assert.deepEqual(resultados(verificar(sinConcepto), 'PIE_VINCULO_CONTRADICTORIO'), ['DISCREPANCIA'])

  const sinTratamiento = respuestaPieFiscal()
  aparicion(sinTratamiento, 1).claveConcepto = K.iva
  assert.deepEqual(resultados(verificar(sinTratamiento), 'PIE_VINCULO_CONTRADICTORIO'), ['DISCREPANCIA'])

  // La aparición representa a un concepto con otro importe impreso (más de un centavo de diferencia).
  const entrada = entradaPieFiscal()
  entrada.observadoEnDocumento.pie.apariciones[3].valorNumerico = '21005.00'
  const importe = respuestaPieFiscal()
  aparicion(importe, 4).importe = '21005.00'
  assert.deepEqual(resultados(verificar(importe, entrada), 'PIE_VINCULO').sort(), ['DISCREPANCIA', 'OK', 'OK'])

  const clasificacion = respuestaPieFiscal()
  aparicion(clasificacion, 4).clasificacion = 'OTRO_TRIBUTO'
  assert.deepEqual(resultados(verificar(clasificacion), 'PIE_VINCULO_CLASIFICACION'), ['DISCREPANCIA'])
})

test('importes de la IA distintos de la evidencia, y etiquetas distintas, se informan', () => {
  const respuesta = respuestaPieFiscal()
  concepto(respuesta, K.percepcion).importe = '3100.00'
  aparicion(respuesta, 7).importe = '1.00'
  aparicion(respuesta, 1).etiquetaImpresa = 'Otra etiqueta'
  const verificacion = verificar(respuesta)
  assert.deepEqual(resultados(verificacion, 'PIE_CONCEPTO').filter((item) => item === 'DISCREPANCIA'), ['DISCREPANCIA'])
  assert.deepEqual(resultados(verificacion, 'PIE_APARICION').filter((item) => item === 'DISCREPANCIA'), ['DISCREPANCIA'])
  assert.deepEqual(resultados(verificacion, 'PIE_ETIQUETA'), ['ADVERTENCIA'])
})

test('resúmenes inválidos: suma que no cierra, ciclo, sin origen y tratamiento que no corresponde', () => {
  const suma = respuestaPieFiscal()
  concepto(suma, K.otrasPercepciones).resumeConceptos = [K.icl1, K.idc]
  assert.deepEqual(resultados(verificar(suma), 'PIE_RESUMEN').sort(), ['DISCREPANCIA', 'OK', 'OK'])

  const ciclo = respuestaPieFiscal()
  concepto(ciclo, K.otrasPercepciones).resumeConceptos = [K.ingresosBrutosTotal]
  concepto(ciclo, K.ingresosBrutosTotal).resumeConceptos = [K.otrasPercepciones]
  const verificacionCiclo = verificar(ciclo)
  assert.deepEqual(resultados(verificacionCiclo, 'PIE_RESUMEN_CICLO'), ['DISCREPANCIA', 'DISCREPANCIA'])
  assert.deepEqual(resultados(verificacionCiclo, 'TOTAL'), ['NO_VERIFICABLE'])

  const sinOrigen = respuestaPieFiscal()
  concepto(sinOrigen, K.otrasPercepciones).resumeConceptos = []
  const verificacionSinOrigen = verificar(sinOrigen)
  assert.deepEqual(resultados(verificacionSinOrigen, 'PIE_RESUMEN').sort(), ['NO_VERIFICABLE', 'OK', 'OK'])
  assert.equal(verificacionSinOrigen.estado, 'PARCIAL')

  const sinTratamiento = respuestaPieFiscal()
  concepto(sinTratamiento, K.percepcion).resumeConceptos = [K.icl1]
  assert.deepEqual(resultados(verificar(sinTratamiento), 'PIE_RESUMEN').filter((item) => item === 'DISCREPANCIA'), ['DISCREPANCIA'])

  const informativo = respuestaPieFiscal()
  concepto(informativo, K.icl1).tratamiento = 'INFORMATIVO'
  concepto(informativo, K.icl1).clasificacion = 'INFORMATIVO'
  assert.ok(resultados(verificar(informativo), 'PIE_RESUMEN').includes('ADVERTENCIA'), 'resume un concepto que la IA trata como informativo')
})

test('tratamiento incoherente con la clasificación', () => {
  const total = respuestaPieFiscal()
  aparicion(total, 7).tratamiento = 'CARGO_INDEPENDIENTE'
  const verificacion = verificar(total)
  assert.deepEqual(resultados(verificacion, 'PIE_TRATAMIENTO'), ['DISCREPANCIA'])
  assert.equal(verificacion.global.find(({ codigo }) => codigo === 'TOTAL').resultado, 'DISCREPANCIA')

  const informativo = respuestaPieFiscal()
  aparicion(informativo, 2).clasificacion = 'INFORMATIVO'
  assert.deepEqual(resultados(verificar(informativo), 'PIE_TRATAMIENTO'), ['DISCREPANCIA'])

  const distribuida = respuestaPieFiscal()
  concepto(distribuida, K.percepcion).tratamiento = 'DISTRIBUIDO_EN_RENGLONES'
  assert.ok(resultados(verificar(distribuida), 'PERCEPCION_GLOBAL').includes('DISCREPANCIA'))
})

test('ICL/IDC duplicados: un cargo independiente cuando los renglones ya los llevan se advierte', () => {
  const respuesta = respuestaPieFiscal()
  concepto(respuesta, K.icl1).tratamiento = 'CARGO_INDEPENDIENTE'
  const verificacion = verificar(respuesta)
  assert.deepEqual(resultados(verificacion, 'PIE_ICL_DUPLICADO'), ['ADVERTENCIA'])
  assert.equal(verificacion.global.find(({ codigo }) => codigo === 'TOTAL').resultado, 'DISCREPANCIA')
})

// ── Compatibilidad con respuestas del contrato anterior (INTEGRAL_1) ──

test('compatibilidad: una respuesta anterior inequívoca se lee por evidencia exacta, con su procedencia', () => {
  assert.deepEqual(VERSIONES_RESPUESTA_ADMITIDAS, ['LABORATORIO_IA_INTEGRAL_3', 'LABORATORIO_IA_INTEGRAL_2', 'LABORATORIO_IA_INTEGRAL_1'])
  const anterior = respuestaWinerodAnterior()
  assert.deepEqual(validarRespuestaLaboratorioIa(anterior), { valida: true, errores: [] })
  const copia = structuredClone(anterior)
  const verificacion = verificar(anterior, entradaWinerod())
  assert.deepEqual(anterior, copia, 'la respuesta original no se modifica')
  const vigente = verificar(respuestaWinerod(), entradaWinerod())
  // Mismo resultado económico; el contrato vigente suma las 6 comprobaciones de los 3 conceptos y sus 3 vínculos.
  assert.deepEqual({ ...vigente.resumen, ok: vigente.resumen.ok - 6 }, verificacion.resumen)
  assert.equal(verificacion.lecturaPie.contrato, 'LABORATORIO_IA_INTEGRAL_1')
  assert.equal(verificacion.lecturaPie.compatibilidad.adaptador, 'LECTURA_PIE_INTEGRAL_1')
  assert.equal(verificacion.lecturaPie.vinculos.length, 6)
  assert.ok(verificacion.lecturaPie.vinculos.every(({ vinculo }) => vinculo === 'APARICION'))
  assert.deepEqual(verificacion.lecturaPie.noResueltos, [])
})

test('compatibilidad: un ítem anterior que admite dos lecturas queda NO_VERIFICABLE y no se inventa el vínculo', () => {
  const anterior = respuestaPieFiscalAnterior()
  assert.deepEqual(validarRespuestaLaboratorioIa(anterior), { valida: true, errores: [] })
  const verificacion = verificar(anterior)
  // Sin falsas discrepancias por emparejamiento posicional.
  assert.deepEqual(con(verificacion, 'DISCREPANCIA'), [])
  const ambiguos = verificacion.lecturaPie.noResueltos.map(({ etiquetaImpresa }) => etiquetaImpresa)
  assert.deepEqual(ambiguos, ['IVA Resp. Inscrip:', 'Importe total de otras percepciones:', 'Importe total de ingresos brutos:'])
  assert.deepEqual(resultados(verificacion, 'PIE_COMPATIBILIDAD'), ['NO_VERIFICABLE', 'NO_VERIFICABLE', 'NO_VERIFICABLE'])
  assert.deepEqual(resultados(verificacion, 'TOTAL'), ['NO_VERIFICABLE'])
  assert.equal(verificacion.estado, 'PARCIAL')
  // Lo demostrable sí se vincula: los tributos con el concepto del OCR, los totales con su aparición.
  const vinculos = Object.fromEntries(verificacion.lecturaPie.vinculos.map((item) => [item.etiquetaImpresa, [item.vinculo, item.referencia]]))
  assert.deepEqual(vinculos['IDC — Impuesto al Dioxido de Carbono'], ['CONCEPTO', K.idc])
  assert.deepEqual(vinculos['Importe total neto gravado:'], ['APARICION', 1])
  assert.deepEqual(vinculos['Importe total factura:'], ['APARICION', 7])
  assert.deepEqual(verificacion.lecturaPie.informacionAdicional.map(({ texto }) => texto), ['Leyenda impresa sólo en el PDF'])
})

test('compatibilidad: un resumen que la respuesta anterior trató como cargo se advierte aunque no se pueda vincular', () => {
  const verificacion = verificar(respuestaPieFiscalAnterior())
  const advertencias = resultados(verificacion, 'PIE_RESUMEN_COMO_CARGO')
  assert.deepEqual(advertencias, ['ADVERTENCIA'], 'otras percepciones (12.000) = ICL + IDC de los renglones')
  assert.match(verificacion.global.find(({ codigo }) => codigo === 'PIE_RESUMEN_COMO_CARGO').detalle, /referencia sin resolver/)
  assert.deepEqual(resultados(verificacion, 'PIE_DUPLICADO_POSIBLE'), ['ADVERTENCIA'], 'ingresos brutos repite la percepción del pie')
})

test('compatibilidad: ítems sin evidencia o con orden inexistente no se vinculan por posición', () => {
  const anterior = respuestaPieFiscalAnterior()
  anterior.pie.conceptos[5].importe = '1.00' // ni el orden ni la etiqueta coinciden con ese importe
  const verificacion = verificar(anterior)
  assert.ok(verificacion.lecturaPie.noResueltos.some(({ ordenRespuesta, motivo }) => ordenRespuesta === 6 && /no coinciden/.test(motivo)))
  assert.deepEqual(con(verificacion, 'DISCREPANCIA'), [])
})

test('contrato: una versión desconocida o un pie mezclado no son válidos', () => {
  assert.equal(validarRespuestaLaboratorioIa({ ...respuestaPieFiscal(), version: 'LABORATORIO_IA_INTEGRAL_3' }).valida, false)
  assert.equal(validarRespuestaLaboratorioIa({ ...respuestaPieFiscal(), version: 'LABORATORIO_IA_INTEGRAL_1' }).valida, false)
  assert.equal(validarRespuestaLaboratorioIa({ ...respuestaPieFiscalAnterior(), version: 'LABORATORIO_IA_INTEGRAL_2' }).valida, false)
  assert.equal(validarRespuestaLaboratorioIa(null).valida, false)
  const sinTratamiento = respuestaPieFiscal()
  delete sinTratamiento.pie.conceptos[0].tratamiento
  assert.equal(validarRespuestaLaboratorioIa(sinTratamiento).valida, false)
  const tratamientoInventado = respuestaPieFiscal()
  tratamientoInventado.pie.conceptos[0].tratamiento = 'REPRESENTA_CONCEPTO' // sólo una aparición puede representar
  assert.equal(validarRespuestaLaboratorioIa(tratamientoInventado).valida, false)
})

// ── Total del comprobante y resumeConceptos ──
// resumeConceptos relaciona conceptos fiscales entre sí. El total incluye netos sin claveConcepto: lo
// concilia el control TOTAL, nunca la suma de una lista parcial de conceptos.

const conTotalParcial = (respuesta = respuestaPieFiscal()) => {
  aparicion(respuesta, 7).resumeConceptos = [K.icl1, K.icl2, K.idc, K.iva, K.percepcion]
  return respuesta
}
const total = (verificacion) => verificacion.global.find(({ codigo }) => codigo === 'TOTAL')
const delTotal = (verificacion) => todas(verificacion).filter(({ referencias }) => referencias?.includes('aparicion:7'))

test('total con neto, IVA y percepciones: se verifica por renglones + cargos aunque los conceptos fiscales no cubran el neto', () => {
  const verificacion = verificar(conTotalParcial())
  assert.deepEqual([total(verificacion).resultado, total(verificacion).esperado], ['OK', '136000.000000'])
  assert.equal(verificacion.estado, 'SIN_DISCREPANCIAS')
})

test('referencias parciales en el TOTAL: sin falsa discrepancia PIE_RESUMEN; se conservan como observación', () => {
  const respuesta = conTotalParcial()
  const copia = structuredClone(respuesta)
  const verificacion = verificar(respuesta)
  assert.deepEqual(respuesta, copia, 'la respuesta no se modifica')
  assert.deepEqual(delTotal(verificacion).map(({ codigo, resultado }) => [codigo, resultado]), [['PIE_APARICION', 'OK']])
  assert.deepEqual(con(verificacion, 'DISCREPANCIA'), [])
  const [observacion] = verificacion.lecturaPie.observaciones
  assert.deepEqual(observacion.referencias, ['aparicion:7'])
  assert.deepEqual(observacion.resumeConceptos, [K.icl1, K.icl2, K.idc, K.iva, K.percepcion])
  assert.match(observacion.detalle, /no son una descomposición completa del total/)
  assert.deepEqual(verificar(respuestaPieFiscal()).lecturaPie.observaciones, [], 'sin referencias no hay observación')
})

test('un total documental incorrecto sigue siendo una discrepancia real', () => {
  const entrada = entradaPieFiscal()
  entrada.observadoEnDocumento.pie.totales.total = '136500.00'
  entrada.observadoEnDocumento.pie.apariciones[6].valorNumerico = '136500.00'
  const respuesta = conTotalParcial()
  aparicion(respuesta, 7).importe = '136500.00'
  const verificacion = verificar(respuesta, entrada)
  assert.deepEqual([total(verificacion).resultado, total(verificacion).diferencia], ['DISCREPANCIA', '-500.000000'])
  assert.equal(verificacion.estado, 'CON_DISCREPANCIAS')
})

test('resúmenes fiscales incorrectos siguen fallando: IVA e ICL + IDC', () => {
  for (const [clave, orden, importe] of [[K.ivaTotal, 4, '21500.00'], [K.otrasPercepciones, 5, '12500.00']]) {
    const entrada = entradaPieFiscal()
    entrada.observadoEnDocumento.pie.conceptos.find((item) => item.claveConcepto === clave).importe = importe
    entrada.observadoEnDocumento.pie.apariciones[orden - 1].valorNumerico = importe
    const respuesta = conTotalParcial()
    concepto(respuesta, clave).importe = importe
    aparicion(respuesta, orden).importe = importe
    const fallas = todas(verificar(respuesta, entrada)).filter(({ codigo, resultado }) => codigo === 'PIE_RESUMEN' && resultado === 'DISCREPANCIA')
    assert.equal(fallas.length, 1, clave)
    assert.deepEqual(fallas[0].referencias, [`concepto:${clave}`])
  }
})

test('con el total con referencias parciales siguen detectándose duplicaciones, referencias inexistentes y ciclos', () => {
  const duplicado = conTotalParcial()
  concepto(duplicado, K.ingresosBrutosTotal).tratamiento = 'CARGO_INDEPENDIENTE'
  concepto(duplicado, K.ingresosBrutosTotal).resumeConceptos = []
  assert.deepEqual(resultados(verificar(duplicado), 'PIE_DUPLICADO_POSIBLE'), ['ADVERTENCIA'])

  const inexistente = conTotalParcial()
  aparicion(inexistente, 7).resumeConceptos.push('inexistente')
  const verificacionInexistente = verificar(inexistente)
  assert.deepEqual(resultados(verificacionInexistente, 'PIE_RESUMEN_REFERENCIA'), ['DISCREPANCIA'])
  assert.deepEqual(resultados(verificacionInexistente, 'TOTAL'), ['NO_VERIFICABLE'])

  const ciclo = conTotalParcial()
  concepto(ciclo, K.otrasPercepciones).resumeConceptos = [K.ingresosBrutosTotal]
  concepto(ciclo, K.ingresosBrutosTotal).resumeConceptos = [K.otrasPercepciones]
  assert.deepEqual(resultados(verificar(ciclo), 'PIE_RESUMEN_CICLO'), ['DISCREPANCIA', 'DISCREPANCIA'])
})

test('compatibilidad: las respuestas del contrato anterior no cambian con el alcance de resumeConceptos', () => {
  for (const [respuesta, entrada] of [[respuestaWinerodAnterior(), entradaWinerod()], [respuestaPieFiscalAnterior(), entradaPieFiscal()]]) {
    const verificacion = verificar(respuesta, entrada)
    assert.deepEqual(verificacion.lecturaPie.observaciones, [])
    assert.deepEqual(con(verificacion, 'DISCREPANCIA'), [])
  }
})
