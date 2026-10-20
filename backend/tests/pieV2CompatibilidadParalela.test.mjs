import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { evaluarCoberturaDocumentalPieV2, materializarCompatibilidadV1 } from '../src/domain/interpretacionPie/compatibilidadV1PieV2.js'
import { prepararObservacionesPieV2 } from '../src/domain/interpretacionPie/observacionesPieV2.js'
import { validarInterpretacionPieV2Persistida } from '../src/domain/interpretacionPie/persistenciaPieV2.js'
import { proyectarPreparacionPieV2 } from '../src/domain/interpretacionPie/preparacionPieV2.js'
import { decidirConsultaIAPieV2 } from '../src/domain/interpretacionPie/propuestaIAPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { confirmarInterpretacionPieV2 } from '../src/services/confirmacionPieV2Service.js'
import { decimalDesde } from '../src/utils/decimalCompras.js'
import { construirConceptosPieFactura, pieFacturaListoParaRegistrar } from '../src/utils/pieFacturaDocumentoCompras.js'
import { generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'
import {
  CONTROL_REAL, DESGLOSE_OCR, IMPORTES_FACTURA_COMBUSTIBLE, RENGLONES_REALES, SELECCION_IIBB, TRIBUTOS_LINEA_REALES, facturaCombustibleReal,
} from './helpers/pieFacturaCombustibleReal.mjs'
import { FECHA_1, USUARIO } from './helpers/pieV2Persistido.mjs'

// P7C-1G — proyección de compatibilidad v2 → v1 con representaciones legacy PARALELAS. La semántica
// verificada de v2 es la autoridad: como máximo un TRIBUTO_SES por tributo v2; una aparición legacy
// redundante sólo es INFORMACION_ADICIONAL con prueba determinística (aparición paralela del mismo
// tributo en otra colección, o desglose completo de los tributos por renglón ya registrados). Datos
// reales de la factura de combustible que motivó la fase.

const GLOBAL = (indice) => `tributosGlobalesExtraidos:${indice}`
const TOTALES = (indice) => `totalesExtraidos.tributosTotalesExtraidos:${indice}`
const porClave = (resultado) => new Map((resultado.compatibilidadV1.resolucionesPieFactura ?? []).map((item) => [item.claveConcepto, item]))
const motivos = (resultado) => resultado.compatibilidadV1.motivos.map(({ codigo, claveConcepto }) => [codigo, claveConcepto])
const tributosSes = (resoluciones) => resoluciones.filter(({ tipoResolucion }) => tipoResolucion === 'TRIBUTO_SES')
const conDocumento = (entrada, cambios) => ({ ...structuredClone(entrada), documento: { ...structuredClone(entrada.documento), ...cambios } })
const tributo = (descripcionObservada, importe) => ({ codigoObservado: null, descripcionObservada, importe })
const conReconstruccionUnitariaReal = (entrada) => {
  const resultado = structuredClone(entrada)
  const cantidades = ['20631.000000', '11995.000000', '7012.000000', '4996.000000']
  resultado.detalle.renglones = resultado.detalle.renglones.map((renglon, indice) => ({
    ...renglon,
    cantidadSes: cantidades[indice],
  }))
  // P2 registra cantidad SES × valor unitario confirmado a seis decimales. Esa reconstrucción
  // conserva la economía, pero no necesariamente reproduce cada total impreso al milésimo.
  resultado.detalle.tributosLinea = [
    { destino: 'ICL', importe: '12917032.671000' },
    { destino: 'IDC', importe: '1177041.905988' },
  ]
  return resultado
}

test('caso real: compatibilidad v1 materializada y lista para registrar (1, 2)', () => {
  const { entrada } = facturaCombustibleReal()
  const resultado = verificarPieV2(entrada)
  assert.deepEqual([resultado.verificacionV2.estado, resultado.identidad.e1.resultado], ['VERIFICADA', 'EXACTA'])
  assert.equal(resultado.compatibilidadV1.materializada, true, JSON.stringify(resultado.compatibilidadV1.motivos))
  assert.deepEqual(resultado.compatibilidadV1.motivos, [])
  assert.equal(pieFacturaListoParaRegistrar({ ...entrada.documento, resolucionesPieFactura: resultado.compatibilidadV1.resolucionesPieFactura }), true)
})

test('caso real: un único TRIBUTO_SES de ingresos brutos (operador, rol percepción); su aparición paralela es informativa (3, 4)', () => {
  const resultado = verificarPieV2(facturaCombustibleReal().entrada)
  const resoluciones = resultado.compatibilidadV1.resolucionesPieFactura
  assert.deepEqual(tributosSes(resoluciones).map(({ claveConcepto, tributoSesId, tributosRolesID }) => [claveConcepto, tributoSesId, tributosRolesID]),
    [[GLOBAL(5), SELECCION_IIBB.tributoSesId, SELECCION_IIBB.tributosRolesID]])
  const resueltos = resultado.tributosGlobales.filter(({ estado }) => estado === 'RESUELTO')
  assert.deepEqual(resueltos.map(({ fuente, tributoSesId, tributosRolesID }) => [fuente, tributoSesId, tributosRolesID]), [['OPERADOR', 55, 2]])
  assert.equal(resultado.compatibilidadV1.resolucionesPieFactura.find(({ claveConcepto }) => claveConcepto === TOTALES(3)).tipoResolucion, 'INFORMACION_ADICIONAL')
})

test('caso real: los cuatro tributos por renglón de la proyección OCR son informativos y el IVA no se duplica (5, 6)', () => {
  const resultado = verificarPieV2(facturaCombustibleReal().entrada)
  const resoluciones = porClave(resultado)
  for (const indice of [0, 1, 2, 3]) {
    assert.deepEqual((({ tipoResolucion, tributoSesId, tributosRolesID }) => ({ tipoResolucion, tributoSesId, tributosRolesID }))(resoluciones.get(GLOBAL(indice))),
      { tipoResolucion: 'INFORMACION_ADICIONAL', tributoSesId: null, tributosRolesID: null }, GLOBAL(indice))
  }
  // IVA: una sola resolución económica (la estructural); sus apariciones OCR son informativas.
  const iva = [...resoluciones.values()].filter(({ conceptoEstructural }) => conceptoEstructural === 'IVA_TOTAL')
  assert.deepEqual(iva.map(({ claveConcepto }) => claveConcepto), ['ESTRUCTURAL:IVA_TOTAL'])
  for (const clave of [GLOBAL(4), TOTALES(0)]) assert.equal(resoluciones.get(clave).tipoResolucion, 'INFORMACION_ADICIONAL', clave)
  assert.equal(tributosSes([...resoluciones.values()]).length, 1)
})

test('caso real: la diferencia documental de un centavo se conserva (importes intactos, sin redondeo) (7)', () => {
  const { entrada, ids, desgloseOcr } = facturaCombustibleReal()
  const original = structuredClone(entrada.documento)
  const resultado = verificarPieV2(entrada)
  assert.deepEqual(entrada.documento, original, 'la evidencia no cambia')
  const importes = new Map(construirConceptosPieFactura(entrada.documento).map(({ claveConcepto, importe }) => [claveConcepto, importe]))
  assert.deepEqual([0, 1, 2, 3].map((indice) => importes.get(GLOBAL(indice))), desgloseOcr)
  const sumaOcr = desgloseOcr.reduce((total, importe) => total.plus(importe), decimalDesde('0'))
  assert.equal(sumaOcr.toFixed(2), '14094074.59')
  assert.equal(importes.get(TOTALES(2)), IMPORTES_FACTURA_COMBUSTIBLE.otrasPercepciones)
  assert.equal(sumaOcr.equals(decimalDesde(IMPORTES_FACTURA_COMBUSTIBLE.otrasPercepciones)), false, 'no se declaran iguales')
  // El control verificado de v2 (contra las celdas del detalle) conserva su propio resultado.
  const control = resultado.observaciones.find(({ id }) => id === ids.otrasPercepciones)
  assert.deepEqual([control.verificacion.resultado, control.verificacion.valorCalculado, control.verificacion.diferencia], ['EXACTA', '14094074.580000', '0.000000'])
})

test('caso real: preparar devuelve LISTA_PARA_CONFIRMAR, confirmable y sin consultar a la IA (8)', () => {
  const { entrada } = facturaCombustibleReal()
  const resultado = verificarPieV2(entrada)
  const consulta = decidirConsultaIAPieV2({ resultadoSinIA: resultado })
  assert.equal(consulta.estado, 'NO_REQUERIDA')
  const preparacion = proyectarPreparacionPieV2({
    documento: { id: '11111111-1111-4111-8111-111111111111', updatedAt: '2026-10-18T09:00:00.000Z' },
    construccion: { construible: true }, resultado, ia: { estado: consulta.estado, codigo: null, modelo: null, duracionMs: null },
  })
  assert.deepEqual([preparacion.estado, preparacion.confirmable, preparacion.ia.estado, preparacion.compatibilidadV1.materializada],
    ['LISTA_PARA_CONFIRMAR', true, 'NO_REQUERIDA', true])
  assert.deepEqual(preparacion.compatibilidadV1.motivos, [])
})

test('caso real: confirmar persiste el pie v2; su proyección v1 (sólo informativa) sigue siendo registrable sin duplicar efectos (9)', () => {
  const { entrada } = facturaCombustibleReal()
  const huellaInsumos = verificarPieV2(entrada).huellaInsumos
  const confirmacion = confirmarInterpretacionPieV2({
    datos: {}, maestros: {}, configuracionTributos: [], catalogoTributario: entrada.catalogoTributario,
    solicitud: { huellaInsumos, decisiones: entrada.decisiones.operador, resolucionesTributariasOperador: entrada.decisiones.resolucionesTributariasOperador },
    contexto: entrada.contexto, fecha: FECHA_1, usuarioId: USUARIO,
    // P2 se reemplaza por la entrada ya construida (las pruebas de R2 hacen lo mismo).
    construirEntrada: ({ decisionesOperador, resolucionesTributariasOperador }) => ({
      construible: true, entrada: { ...structuredClone(entrada), decisiones: { ia: null, operador: decisionesOperador, resolucionesTributariasOperador } },
    }),
  })
  assert.equal(validarInterpretacionPieV2Persistida(confirmacion.interpretacionPieV2).valida, true)
  // La confirmación ya no materializa resoluciones v1 (la salida es el vigente v2); la compatibilidad v1
  // del resultado se conserva como información y sigue siendo una proyección correcta.
  assert.equal(Object.hasOwn(confirmacion, 'resolucionesPieFactura'), false)
  const { resolucionesPieFactura } = confirmacion.resultado.compatibilidadV1
  assert.equal(pieFacturaListoParaRegistrar({ ...entrada.documento, resolucionesPieFactura }), true)
  // Efectos económicos v1: exactamente un cargo tributario (ingresos brutos), una vez.
  const importes = new Map(construirConceptosPieFactura(entrada.documento).map(({ claveConcepto, importe }) => [claveConcepto, importe]))
  const cargos = tributosSes(resolucionesPieFactura).map(({ claveConcepto, tributoSesId }) => [importes.get(claveConcepto), tributoSesId])
  assert.deepEqual(cargos, [[IMPORTES_FACTURA_COMBUSTIBLE.ingresosBrutos, 55]])
})

test('un concepto legacy con importe sin prueba de redundancia sigue bloqueando (10)', () => {
  const { entrada } = facturaCombustibleReal()
  const globales = entrada.documento.tributosGlobalesExtraidos
  const variantes = [
    // Un concepto más sin correspondencia: el conjunto ya no es el desglose de los tributos por renglón.
    ['concepto adicional', conDocumento(entrada, { tributosGlobalesExtraidos: [...globales, tributo('Otro concepto', '1500.00')] })],
    // Un desglose incompleto (falta una parte): no cubre lo registrado.
    ['desglose incompleto', conDocumento(entrada, { tributosGlobalesExtraidos: globales.slice(1) })],
    // Un importe del desglose alterado más allá de la precisión documental.
    ['desglose alterado', conDocumento(entrada, { tributosGlobalesExtraidos: globales.map((item, indice) => (indice === 0 ? { ...item, importe: '834045.60' } : item)) })],
  ]
  for (const [nombre, variante] of variantes) {
    const resultado = verificarPieV2(variante)
    assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', nombre)
    assert.equal(resultado.compatibilidadV1.materializada, false, nombre)
    assert.ok(motivos(resultado).some(([codigo]) => codigo === 'POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA'), nombre)
    assert.equal(resultado.compatibilidadV1.resolucionesPieFactura, null, nombre)
  }
})

test('otro tributo u otra función no se vuelve informativo en silencio (11)', () => {
  const { entrada, ids } = facturaCombustibleReal()
  // Dos apariciones del mismo tributo en UNA colección: no son paralelas (un único cargo impreso).
  const duplicado = conDocumento(entrada, {
    tributosGlobalesExtraidos: [...entrada.documento.tributosGlobalesExtraidos, tributo('Repetido', IMPORTES_FACTURA_COMBUSTIBLE.ingresosBrutos)],
  })
  const conDuplicado = verificarPieV2(duplicado)
  assert.equal(conDuplicado.compatibilidadV1.materializada, false)
  assert.ok(motivos(conDuplicado).some(([codigo]) => codigo === 'TRIBUTO_LEGACY_DUPLICADO'))
  // «Otras percepciones» como tributo GLOBAL (otra función): el desglose OCR ya no está cubierto por
  // tributos por renglón registrados (el detalle no los registra) y sigue bloqueando.
  const comoTributoGlobal = structuredClone(entrada)
  comoTributoGlobal.detalle.columnas = []
  comoTributoGlobal.detalle.renglones = comoTributoGlobal.detalle.renglones.map((renglon) => ({ ...renglon, celdas: [] }))
  comoTributoGlobal.detalle.tributosLinea = []
  comoTributoGlobal.decisiones.operador = comoTributoGlobal.decisiones.operador.map((item) => (item.id === ids.otrasPercepciones
    ? { id: item.id, decision: { rol: 'COMPONENTE', concepto: 'TRIBUTO', incluye: [], alicuotaIva: null, identidadTributaria: { clase: 'PERCEPCION', impuesto: 'OTRO', jurisdiccion: null }, operacion: null } }
    : item))
  comoTributoGlobal.decisiones.resolucionesTributariasOperador.push({ id: ids.otrasPercepciones, tributoSesId: 56, tributosRolesID: 2 })
  const resultado = verificarPieV2(comoTributoGlobal)
  assert.deepEqual([resultado.verificacionV2.estado, resultado.identidad.e1.resultado], ['VERIFICADA', 'EXACTA'])
  assert.equal(resultado.compatibilidadV1.materializada, false)
  assert.deepEqual(motivos(resultado).filter(([codigo]) => codigo === 'POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA').map(([, clave]) => clave), [0, 1, 2, 3].map(GLOBAL))
})

test('observaciones v2 económicamente distintas no se colapsan: cada tributo, su TRIBUTO_SES (12)', () => {
  // Dos percepciones distintas, cada una proyectada en las dos colecciones legacy.
  const { entrada } = generarEscenarioPie({ percepciones: 2, legacyResumen: false }, 61)
  const globales = entrada.documento.tributosGlobalesExtraidos
  const paralelo = conDocumento(entrada, {
    totalesExtraidos: { ...entrada.documento.totalesExtraidos, tributosTotalesExtraidos: globales.map((item, indice) => tributo(`Resumen ${indice}`, item.importe)) },
  })
  const resultado = verificarPieV2(paralelo)
  assert.equal(resultado.compatibilidadV1.materializada, true, JSON.stringify(resultado.compatibilidadV1.motivos))
  const resoluciones = porClave(resultado)
  assert.deepEqual([GLOBAL(0), GLOBAL(1)].map((clave) => resoluciones.get(clave).tipoResolucion), ['TRIBUTO_SES', 'TRIBUTO_SES'])
  assert.notDeepEqual(
    [resoluciones.get(GLOBAL(0)).tributoSesId, resoluciones.get(GLOBAL(1)).tributoSesId].sort(),
    [resoluciones.get(GLOBAL(0)).tributoSesId, resoluciones.get(GLOBAL(0)).tributoSesId],
    'dos tributos locales distintos',
  )
  assert.deepEqual([TOTALES(0), TOTALES(1)].map((clave) => resoluciones.get(clave).tipoResolucion), ['INFORMACION_ADICIONAL', 'INFORMACION_ADICIONAL'])
  // Dos percepciones distintas con el MISMO importe: v1 no puede asignarlas (no se colapsan).
  const iguales = verificarPieV2(generarEscenarioPie({ percepciones: 2, montoPercepcion: 123_456 }, 62).entrada)
  assert.equal(iguales.compatibilidadV1.materializada, false)
  assert.ok(motivos(iguales).some(([codigo]) => codigo === 'POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA'))
})

test('sin excepciones por proveedor ni por nombres de tributos: otros textos, mismo resultado (13)', async () => {
  const real = verificarPieV2(facturaCombustibleReal().entrada).compatibilidadV1.resolucionesPieFactura
  const etiquetas = {
    neto: 'Linea A', iva: 'Linea B', otrasPercepciones: 'Linea C', ingresosBrutos: 'Linea D', total: 'Linea E',
    desglose: ['Q1', 'Q2', 'Q3', 'Q4'], ivaGlobal: 'Q5', iibbGlobal: 'Q6', ivaTotales: 'R1', ivaCero: 'R2', otrasTotales: 'R3', iibbTotales: 'R4',
  }
  const renombrado = verificarPieV2(facturaCombustibleReal({ etiquetas }).entrada)
  assert.equal(renombrado.compatibilidadV1.materializada, true)
  assert.deepEqual(renombrado.compatibilidadV1.resolucionesPieFactura, real)
  const fuente = await readFile(new URL('../src/domain/interpretacionPie/compatibilidadV1PieV2.js', import.meta.url), 'utf8')
  assert.doesNotMatch(fuente, /\b(ITC|IDC|ICL|IMP_INTERNO|IIBB)\b|trafigura|combustible|cuit|proveedorId|descripcionObservada|codigoObservado/i)
})

test('ids del pie real: el helper produce cinco observaciones con importe y ninguna duplicada', () => {
  const { entrada, ids } = facturaCombustibleReal()
  const { observaciones } = prepararObservacionesPieV2(entrada.documento.conceptosPieObservados)
  assert.equal(new Set(Object.values(ids)).size, 5)
  assert.ok(observaciones.every(({ material }) => material))
})

// ═══ Corrección de P7C-1G: cobertura documental sólo con un CONTROL SUMA_COLUMNAS exacto ═══

const conGlobales = (entrada, transformar) => conDocumento(entrada, { tributosGlobalesExtraidos: transformar(structuredClone(entrada.documento.tributosGlobalesExtraidos)) })
const bloqueaDesglose = (resultado) => {
  assert.equal(resultado.compatibilidadV1.materializada, false)
  assert.equal(resultado.compatibilidadV1.resolucionesPieFactura, null)
  return motivos(resultado).filter(([codigo]) => codigo === 'POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA').map(([, clave]) => clave)
}

test('detalle real: totales separados por columna y control SUMA_COLUMNAS [7, 8] EXACTO (corrección 1, 2, 3)', () => {
  const { entrada, ids } = facturaCombustibleReal()
  const sumaColumna = (orden) => entrada.detalle.renglones
    .map(({ celdas }) => celdas.find(({ ordenColumna }) => ordenColumna === orden).valorNumerico)
    .reduce((total, valor) => total.plus(valor), decimalDesde('0'))
  assert.equal(entrada.detalle.renglones.length, RENGLONES_REALES.length)
  assert.equal(sumaColumna(7).toFixed(2), TRIBUTOS_LINEA_REALES.columna7)
  assert.equal(sumaColumna(8).toFixed(2), TRIBUTOS_LINEA_REALES.columna8)
  assert.equal(sumaColumna(7).plus(sumaColumna(8)).toFixed(2), TRIBUTOS_LINEA_REALES.total)
  assert.equal(entrada.detalle.tolerancias.tributosLinea, '0.040000', 'tolerancia operativa real de cuatro renglones')
  const resultado = verificarPieV2(entrada)
  const control = resultado.observaciones.find(({ id }) => id === ids.otrasPercepciones)
  assert.deepEqual(control.decision.operacion, CONTROL_REAL.operacion)
  assert.deepEqual([control.verificacion.resultado, control.verificacion.valorCalculado], ['EXACTA', '14094074.580000'])
  // La proyección OCR sigue sumando 14.094.074,59, sin modificarse.
  assert.deepEqual(entrada.documento.tributosGlobalesExtraidos.slice(0, 4).map(({ importe }) => importe), [...DESGLOSE_OCR])
  assert.equal(DESGLOSE_OCR.reduce((total, importe) => total.plus(importe), decimalDesde('0')).toFixed(2), '14094074.59')
  // El centavo documental queda cubierto y la compatibilidad se materializa.
  assert.equal(resultado.compatibilidadV1.materializada, true, JSON.stringify(resultado.compatibilidadV1.motivos))
})

test('regresión real: el redondeo unitario a seis decimales no invalida el control documental exacto', () => {
  const { entrada } = facturaCombustibleReal()
  const real = conReconstruccionUnitariaReal(entrada)
  const totalRegistrado = real.detalle.tributosLinea.reduce((total, item) => total.plus(item.importe), decimalDesde('0'))
  assert.equal(totalRegistrado.toFixed(6), '14094074.576988')
  assert.equal(decimalDesde(TRIBUTOS_LINEA_REALES.total).minus(totalRegistrado).toFixed(6), '0.003012')

  const resultado = verificarPieV2(real)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.equal(resultado.compatibilidadV1.materializada, true, JSON.stringify(resultado.compatibilidadV1.motivos))
})

test('la incertidumbre de reconstrucción unitaria no encubre una diferencia económica mayor', () => {
  const { entrada } = facturaCombustibleReal()
  const fueraDeLaIncertidumbre = conReconstruccionUnitariaReal(entrada)
  fueraDeLaIncertidumbre.detalle.tributosLinea[0].importe = '12917032.721000'

  const resultado = verificarPieV2(fueraDeLaIncertidumbre)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.deepEqual(bloqueaDesglose(resultado), [0, 1, 2, 3].map(GLOBAL))
})

test('tolerancia documental exacta: incertidumbre de representación impresa (4 × 0,005 + 0,005 = 0,025), nunca la operativa (corrección 7)', () => {
  const control = { valorNumerico: TRIBUTOS_LINEA_REALES.total, escala: 2 }
  const real = evaluarCoberturaDocumentalPieV2({ importes: [...DESGLOSE_OCR], control })
  assert.deepEqual([real.diferencia, real.incertidumbre, real.cubre], ['0.010000', '0.025000', true])
  // +0,05 en un importe legacy: diferencia 0,06 > 0,025 (aunque 0,06 ≤ 0,04 + 0,02 con la operativa).
  const alterado = evaluarCoberturaDocumentalPieV2({ importes: ['834044.65', ...DESGLOSE_OCR.slice(1)], control })
  assert.deepEqual([alterado.diferencia, alterado.incertidumbre, alterado.cubre], ['0.060000', '0.025000', false])
  // Y en el verificador completo, con la tolerancia real de cuatro renglones en el detalle, bloquea.
  const { entrada } = facturaCombustibleReal()
  const resultado = verificarPieV2(conGlobales(entrada, (globales) => globales.map((item, indice) => (indice === 0 ? { ...item, importe: '834044.65' } : item))))
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.deepEqual(bloqueaDesglose(resultado), [0, 1, 2, 3].map(GLOBAL))
})

test('sin un CONTROL SUMA_COLUMNAS verificado, el mismo desglose bloquea aunque se acerque a los tributos del detalle (corrección 4)', () => {
  const informativo = { rol: 'INFORMATIVO', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null }
  const resultado = verificarPieV2(facturaCombustibleReal({ decisionControl: informativo }).entrada)
  assert.deepEqual([resultado.verificacionV2.estado, resultado.identidad.e1.resultado], ['VERIFICADA', 'EXACTA'])
  assert.deepEqual(bloqueaDesglose(resultado), [0, 1, 2, 3].map(GLOBAL))
})

test('un control pendiente o NO_EVALUABLE no cubre el desglose (corrección 5)', () => {
  const pendiente = { rol: 'PENDIENTE', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null }
  const conPendiente = verificarPieV2(facturaCombustibleReal({ decisionControl: pendiente }).entrada)
  assert.equal(conPendiente.verificacionV2.estado, 'CON_PENDIENTES')
  assert.equal(conPendiente.compatibilidadV1.materializada, false)
  const sinMagnitud = [{ ordenColumna: 7, encabezado: 'Columna 7', magnitud: null }, { ordenColumna: 8, encabezado: 'Columna 8', magnitud: null }]
  const noEvaluable = verificarPieV2(facturaCombustibleReal({ columnas: sinMagnitud }).entrada)
  assert.ok(noEvaluable.verificacionV2.pendientes.some(({ codigo }) => codigo === 'CONTROL_NO_EVALUABLE'))
  assert.equal(noEvaluable.compatibilidadV1.materializada, false)
})

// Reemplaza la afirmación anterior de que TODO control DENTRO_DE_TOLERANCIA bloquea: un redondeo
// documental legítimo (diferencia dentro de la precisión impresa de celdas y control) demuestra el
// desglose; una diferencia que la precisión impresa no explica, no. Más casos en
// pieV2CompatibilidadRedondeoControl.test.mjs.
test('control DENTRO_DE_TOLERANCIA: el redondeo documental legítimo cubre el desglose; uno no demostrable bloquea (corrección 5)', () => {
  // Impreso 14.094.074,59 frente a celdas 14.094.074,58: diferencia 0,01 ≤ 8 × 0,005 + 0,005 = 0,045.
  const { entrada, ids } = facturaCombustibleReal({ valorControl: '14094074.59' })
  const legitimo = verificarPieV2(entrada)
  assert.equal(legitimo.observaciones.find(({ id }) => id === ids.otrasPercepciones).verificacion.resultado, 'DENTRO_DE_TOLERANCIA')
  assert.equal(legitimo.verificacionV2.estado, 'VERIFICADA')
  assert.equal(legitimo.compatibilidadV1.materializada, true, JSON.stringify(legitimo.compatibilidadV1.motivos))
  // El mismo control con un importe impreso a 0,05 de sus celdas (> 0,045): no demuestra el desglose
  // aunque la verificación informada lo diera por DENTRO_DE_TOLERANCIA.
  const materiales = legitimo.observaciones.filter(({ decisionValida }) => decisionValida).map((observacion) => (observacion.id === ids.otrasPercepciones
    ? { ...observacion, valorNumerico: '14094074.630000' }
    : observacion))
  const noDemostrable = materializarCompatibilidadV1({
    documento: entrada.documento, estadoV2: 'VERIFICADA', observaciones: materiales,
    ancla: materiales.find(({ decision }) => decision.rol === 'TOTAL'), tributosGlobales: legitimo.tributosGlobales, detalle: entrada.detalle,
  })
  assert.equal(noDemostrable.materializada, false)
  for (const indice of [0, 1, 2, 3]) {
    assert.ok(noDemostrable.motivos.some(({ codigo, claveConcepto }) => codigo === 'POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA' && claveConcepto === GLOBAL(indice)))
  }
})

test('un control sobre otro conjunto de columnas no cubre los tributos registrados (corrección 6)', () => {
  // SUMA_COLUMNAS sólo [7], EXACTO contra su impreso, pero no representa lo registrado (columnas 7 y 8).
  const soloSiete = { ...CONTROL_REAL, operacion: { ...CONTROL_REAL.operacion, columnas: [7] } }
  const { entrada, ids } = facturaCombustibleReal({ decisionControl: soloSiete, valorControl: TRIBUTOS_LINEA_REALES.columna7 })
  const resultado = verificarPieV2(entrada)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.equal(resultado.observaciones.find(({ id }) => id === ids.otrasPercepciones).verificacion.resultado, 'EXACTA')
  assert.deepEqual(bloqueaDesglose(resultado), [0, 1, 2, 3].map(GLOBAL))
})

test('un cargo legacy distinto dentro de la tolerancia operativa del detalle no se vuelve informativo (corrección 8)', () => {
  const { entrada } = facturaCombustibleReal()
  // Un único cargo de 14.094.074,60: a 0,02 de lo registrado (≤ 0,04 operativa), > 0,01 de su incertidumbre.
  const cargo = conGlobales(entrada, (globales) => [tributo('Cargo', '14094074.60'), ...globales.slice(4)])
  const resultado = verificarPieV2(cargo)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.ok(decimalDesde('14094074.60').minus(TRIBUTOS_LINEA_REALES.total).abs().lte(entrada.detalle.tolerancias.tributosLinea))
  assert.deepEqual(bloqueaDesglose(resultado), [GLOBAL(0)])
  assert.equal(evaluarCoberturaDocumentalPieV2({ importes: ['14094074.60'], control: { valorNumerico: TRIBUTOS_LINEA_REALES.total, escala: 2 } }).cubre, false)
})
