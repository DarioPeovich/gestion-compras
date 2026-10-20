import assert from 'node:assert/strict'
import test from 'node:test'

import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { codigos, conDecisionIA, conRespuesta, decimal2, generarEscenarioPie, impreso2 } from './helpers/generadorPieSintetico.mjs'

// Identidad económica del pie v2 y doble conteo.
// E1: TOTAL_ancla = netoSes (sin IVA ni tributos) + ivaSes + Σ tributos de línea + Σ tributos
//     globales COMPONENTE, cada término una vez. `incluye` no interviene en E1.
// E2: cada componente impreso se explica con SES; `incluye` sólo describe su composición.

const incoherencias = (resultado) => codigos(resultado.verificacionV2.incoherencias)

// Cambia el importe impreso del total y de sus repeticiones (conserva los ids por orden).
const conTotal = (escenario, centavos) => {
  const entrada = structuredClone(escenario.entrada)
  const previos = verificarPieV2(entrada).observaciones
  const claves = Object.entries(escenario.ids).filter(([clave]) => clave === 'total' || clave.startsWith('repeticionTotal:'))
  const ordenes = new Map(claves.map(([, id]) => [previos.find((item) => item.id === id).orden, id]))
  for (const observado of entrada.documento.conceptosPieObservados) {
    if (!ordenes.has(observado.orden)) continue
    observado.valorObservado = impreso2(centavos)
    observado.valorDecimal = decimal2(centavos)
  }
  entrada.documento.totalesExtraidos.total = decimal2(centavos)
  const nuevos = new Map(verificarPieV2(entrada).observaciones.map((item) => [item.orden, item.id]))
  const mapa = new Map([...ordenes].map(([orden, id]) => [id, nuevos.get(orden)]))
  const reemplazar = (valor) => mapa.get(valor) ?? valor
  entrada.decisiones.ia.observaciones = entrada.decisiones.ia.observaciones.map((item) => ({
    ...item,
    id: reemplazar(item.id),
    operacion: item.operacion == null ? null : { ...item.operacion, objetivo: reemplazar(item.operacion.objetivo), sumandos: item.operacion.sumandos.map(reemplazar) },
  }))
  return entrada
}

test('E1: netoSes es neto sin IVA ni tributos y cada tributo registrado se suma una sola vez', () => {
  const escenario = generarEscenarioPie({ tributosLinea: ['IMP_INTERNO', 'ICL'], percepciones: 2 }, 31)
  const resultado = verificarPieV2(escenario.entrada)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', JSON.stringify(resultado.verificacionV2))
  const { e1 } = resultado.identidad
  assert.equal(e1.terminos.netoSes, `${decimal2(escenario.montos.netoSes)}0000`)
  assert.deepEqual(e1.terminos.tributosLinea, {
    IMP_INTERNO: `${decimal2(escenario.montos.tributoLineaTotal.IMP_INTERNO)}0000`,
    ICL: `${decimal2(escenario.montos.tributoLineaTotal.ICL)}0000`,
  })
  assert.equal(e1.terminos.tributosGlobales, `${decimal2(escenario.montos.montosPercepcion[0] + escenario.montos.montosPercepcion[1])}0000`)
  assert.deepEqual(e1.origenTributosGlobales.sort(), [escenario.ids['percepcion:0'], escenario.ids['percepcion:1']].sort())
  assert.equal(e1.resultado, 'EXACTA')
})

test('neto impreso que incluye el impuesto interno: `incluye` lo explica en E2 y E1 lo cuenta una vez', () => {
  const escenario = generarEscenarioPie({ tributosLinea: ['IMP_INTERNO'], netoIncluye: ['IMP_INTERNO'], resumenTributos: false }, 32)
  const resultado = verificarPieV2(escenario.entrada)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', JSON.stringify(resultado.verificacionV2))
  const neto = resultado.identidad.e2.find(({ clave }) => clave === 'NETO_GRAVADO')
  assert.deepEqual(neto.incluye, ['IMP_INTERNO'])
  assert.equal(neto.impreso, `${decimal2(escenario.montos.netoSes + escenario.montos.tributoLineaTotal.IMP_INTERNO)}0000`)
  // En E1 el neto sigue siendo SIN el impuesto interno; el impuesto entra una vez como tributo.
  assert.equal(resultado.identidad.e1.terminos.netoSes, `${decimal2(escenario.montos.netoSes)}0000`)
  assert.equal(resultado.identidad.e1.calculado, resultado.identidad.e1.impreso)
})

test('el total que cuenta dos veces el impuesto incluido en el neto no cierra E1, aunque `incluye` sea correcto', () => {
  const escenario = generarEscenarioPie({ tributosLinea: ['IMP_INTERNO'], netoIncluye: ['IMP_INTERNO'], resumenTributos: false, repeticionesTotal: 0 }, 33)
  const dobleConteo = conTotal(escenario, escenario.montos.total + escenario.montos.tributoLineaTotal.IMP_INTERNO)
  const resultado = verificarPieV2(dobleConteo)
  assert.equal(resultado.verificacionV2.estado, 'NO_APLICABLE')
  assert.ok(incoherencias(resultado).includes('IDENTIDAD_NO_CIERRA'))
})

test('composición mal declarada: neto con impuesto sin `incluye`, o `incluye` sobre un neto que no lo contiene', () => {
  const conImpuesto = generarEscenarioPie({ tributosLinea: ['IMP_INTERNO'], netoIncluye: ['IMP_INTERNO'], resumenTributos: false }, 34)
  const sinIncluye = conDecisionIA(conImpuesto.entrada, conImpuesto.ids.neto, { incluye: [] })
  assert.ok(incoherencias(verificarPieV2(sinIncluye)).includes('COMPONENTE_NO_EXPLICADO'))
  const sinImpuesto = generarEscenarioPie({ tributosLinea: ['IMP_INTERNO'], netoIncluye: [], resumenTributos: false }, 35)
  const incluyeDeMas = conDecisionIA(sinImpuesto.entrada, sinImpuesto.ids.neto, { incluye: ['IMP_INTERNO'] })
  assert.ok(incoherencias(verificarPieV2(incluyeDeMas)).includes('COMPONENTE_NO_EXPLICADO'))
})

test('`incluye` exige un tributo registrado y un único componente por destino', () => {
  const { entrada, ids } = generarEscenarioPie({ tributosLinea: ['ICL'], resumenTributos: false }, 36)
  const noRegistrado = conDecisionIA(entrada, ids.neto, { incluye: ['IDC'] })
  assert.ok(incoherencias(verificarPieV2(noRegistrado)).includes('INCLUYE_DESTINO_NO_REGISTRADO'))
  const otroNeto = conRespuesta(entrada, (ia) => ({
    ...ia,
    observaciones: ia.observaciones.map((item) => (item.id === ids['informativo:0']
      ? { ...item, rol: 'COMPONENTE', concepto: 'NETO_NO_GRAVADO', incluye: ['ICL'] }
      : item.id === ids.neto ? { ...item, incluye: ['ICL'] } : item)),
  }))
  assert.ok(incoherencias(verificarPieV2(otroNeto)).includes('INCLUYE_DUPLICADO'))
})

test('doble conteo: el resumen de tributos de línea como componente global en lugar de control', () => {
  const { entrada, ids } = generarEscenarioPie({}, 37)
  const comoComponente = conDecisionIA(entrada, ids.resumenTributos, {
    rol: 'COMPONENTE', concepto: 'TRIBUTO', operacion: null,
    identidadTributaria: { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-Y' },
  })
  const resultado = verificarPieV2(comoComponente)
  assert.equal(resultado.verificacionV2.estado, 'NO_APLICABLE')
  assert.ok(incoherencias(resultado).includes('IDENTIDAD_NO_CIERRA'))
})

test('doble registro: un tributo global con la clase de un tributo que ya se registra por renglón', () => {
  const { entrada, ids } = generarEscenarioPie({ tributosLinea: ['ICL', 'IDC'] }, 38)
  const comoIcl = conDecisionIA(entrada, ids['percepcion:0'], { identidadTributaria: { clase: 'ICL', impuesto: null, jurisdiccion: null } })
  assert.ok(incoherencias(verificarPieV2(comoIcl)).includes('DOBLE_REGISTRO_TRIBUTO_LINEA'))
})

test('el mismo neto impreso dos veces: dos componentes duplican; componente + control de igualdad no', () => {
  const escenario = generarEscenarioPie({ informativos: 0, repeticionesTotal: 0 }, 39)
  const entrada = structuredClone(escenario.entrada)
  const neto = entrada.documento.conceptosPieObservados.find((item) => item.valorDecimal === decimal2(escenario.montos.netoImpreso))
  entrada.documento.conceptosPieObservados.push({ ...neto, orden: 100, etiquetaObservada: `${neto.etiquetaObservada} bis` })
  const idRepetido = verificarPieV2(entrada).observaciones.find((item) => item.orden === 100).id
  const duplicado = conRespuesta(entrada, (ia) => ({
    ...ia,
    observaciones: [...ia.observaciones, { ...ia.observaciones.find((item) => item.id === escenario.ids.neto), id: idRepetido }],
  }))
  assert.ok(incoherencias(verificarPieV2(duplicado)).includes('COMPONENTE_NO_EXPLICADO'))
  const repeticion = conRespuesta(entrada, (ia) => ({
    ...ia,
    observaciones: [...ia.observaciones, {
      ...ia.observaciones.find((item) => item.id === escenario.ids.neto),
      id: idRepetido, rol: 'CONTROL', operacion: { tipo: 'IGUAL_A_OBSERVACION', objetivo: escenario.ids.neto, sumandos: [], columnas: [] },
    }],
  }))
  assert.equal(verificarPieV2(repeticion).verificacionV2.estado, 'VERIFICADA')
})

test('IVA: por alícuota contra el IVA SES de esa alícuota; sin alícuota sólo como único componente', () => {
  const dos = generarEscenarioPie({ alicuotas: ['21.000000', '10.500000'] }, 40)
  const resultado = verificarPieV2(dos.entrada)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.deepEqual(resultado.identidad.e2.map(({ clave }) => clave).sort(), ['IVA:10.500000', 'IVA:21.000000', 'NETO_GRAVADO'])
  const alicuotaCruzada = conDecisionIA(dos.entrada, dos.ids['iva:21.000000'], { alicuotaIva: '10.500000' })
  assert.ok(incoherencias(verificarPieV2(alicuotaCruzada)).includes('COMPONENTE_NO_EXPLICADO'))
  const mixto = conDecisionIA(dos.entrada, dos.ids['iva:21.000000'], { alicuotaIva: null })
  assert.ok(incoherencias(verificarPieV2(mixto)).includes('IVA_COMPONENTES_MIXTOS'))
  const unico = generarEscenarioPie({ alicuotas: ['21.000000', '10.500000'], desgloseIva: false }, 41)
  assert.equal(verificarPieV2(unico.entrada).verificacionV2.estado, 'VERIFICADA')
})

test('E1 tolera el redondeo documental y registra la diferencia', () => {
  const escenario = generarEscenarioPie({ repeticionesTotal: 0 }, 42)
  const resultado = verificarPieV2(conTotal(escenario, escenario.montos.total + 1))
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', JSON.stringify(resultado.verificacionV2))
  assert.deepEqual([resultado.identidad.e1.resultado, resultado.identidad.e1.diferencia], ['DENTRO_DE_TOLERANCIA', '0.010000'])
})

test('los controles y los informativos no aportan a E1', () => {
  const sin = verificarPieV2(generarEscenarioPie({ resumenTributos: false, repeticionesTotal: 0, informativos: 0 }, 43).entrada)
  const con = verificarPieV2(generarEscenarioPie({ resumenTributos: true, repeticionesTotal: 3, informativos: 4 }, 43).entrada)
  assert.equal(con.verificacionV2.estado, 'VERIFICADA')
  assert.deepEqual(con.identidad.e1.terminos, sin.identidad.e1.terminos)
})
