import assert from 'node:assert/strict'
import test from 'node:test'

import { construirEntradaLaboratorioIa } from '../src/domain/laboratorioIa/entradaInterpretacionIntegral.js'
import { verificarInterpretacionLaboratorioIa } from '../src/domain/laboratorioIa/verificadorInterpretacionIntegral.js'
import { contextoFactura, matchingFactura, respuestaCorrecta } from './helpers/laboratorioIaFactura.mjs'
import { entradaWinerod, respuestaWinerod } from './helpers/laboratorioIaWinerod.mjs'

// Laboratorio IA — verificador SES (versión 4): regresiones de los falsos positivos de las ejecuciones
// reales de WINEROD y BAI-EXPORT, magnitudes del precio y semántica insuficiente o contradictoria.
// Puro: sin IA, sin archivos.

const verificar = (respuesta, entrada = entradaWinerod()) => verificarInterpretacionLaboratorioIa({ entrada, respuesta })
const de = (verificacion, codigo, numeroLinea = null) => (numeroLinea == null
  ? verificacion.global
  : verificacion.renglones.find((renglon) => renglon.numeroLinea === numeroLinea).comprobaciones)
  .filter((item) => item.codigo === codigo)
const resultados = (verificacion, codigo, numeroLinea = null) => de(verificacion, codigo, numeroLinea).map(({ resultado }) => resultado)
const unico = (verificacion, codigo, numeroLinea = null) => {
  const lista = de(verificacion, codigo, numeroLinea)
  assert.equal(lista.length, 1, `${codigo} del renglón ${numeroLinea}: ${JSON.stringify(lista)}`)
  return lista[0]
}
const discrepancias = (verificacion) => [...verificacion.global, ...verificacion.renglones.flatMap(({ comprobaciones }) => comprobaciones)]
  .filter(({ resultado }) => resultado === 'DISCREPANCIA')

test('WINEROD: la interpretación real queda sin discrepancias; el verificador es la versión 4', () => {
  const verificacion = verificar(respuestaWinerod())
  assert.equal(verificacion.version, 'LABORATORIO_IA_VERIFICACION_4')
  assert.deepEqual(discrepancias(verificacion), [])
  assert.equal(verificacion.estado, 'SIN_DISCREPANCIAS')
  for (let numeroLinea = 1; numeroLinea <= 11; numeroLinea++) {
    assert.deepEqual(resultados(verificacion, 'PRECIO_DOCUMENTAL', numeroLinea), ['OK'], `renglón ${numeroLinea}`)
    assert.deepEqual(resultados(verificacion, 'CANTIDAD_SES', numeroLinea), ['OK'], `renglón ${numeroLinea}`)
    assert.deepEqual(resultados(verificacion, 'IVA_DOCUMENTAL', numeroLinea), ['OK'], `renglón ${numeroLinea}`)
  }
  assert.match(verificacion.criterioTolerancias, /media unidad de su último decimal/)
})

test('WINEROD HEINEKEN: 1 bulto × 24 unidades; desaparece la discrepancia falsa de $49.938,75', () => {
  const verificacion = verificar(respuestaWinerod())
  const cantidad = unico(verificacion, 'CANTIDAD_SES', 1)
  assert.deepEqual([cantidad.resultado, cantidad.esperado], ['OK', '24.000000'])
  assert.match(cantidad.detalle, /BULT \[3\] 1 × UxB \[4\] 24 \+ UND \[5\] 0/, 'la fórmula sale de las celdas OCR')
  assert.deepEqual(resultados(verificacion, 'CANTIDAD_DOCUMENTAL', 1), ['OK'])
  assert.deepEqual(resultados(verificacion, 'UNIDADES_POR_BULTO', 1), ['OK'])
  // Precio unitario × 24 unidades (no × 1 bulto): 24 × 2.171,25 = 52.110,00.
  const precio = unico(verificacion, 'PRECIO_DOCUMENTAL', 1)
  assert.deepEqual([precio.resultado, precio.esperado, precio.informado], ['OK', '52110.000000', '52110.000000'])
  assert.deepEqual(resultados(verificacion, 'PRECIO_IMPRESO', 1), ['OK'])
  // IVA: coincide con el unitario impreso (24 × 455,96) y difiere $0,06 del 21 % del neto por redondeo.
  const ivaDocumental = unico(verificacion, 'IVA_DOCUMENTAL', 1)
  assert.deepEqual([ivaDocumental.resultado, ivaDocumental.esperado], ['OK', '10943.040000'])
  const iva = unico(verificacion, 'IVA', 1)
  assert.deepEqual([iva.resultado, iva.esperado, iva.diferencia], ['REDONDEO', '10943.100000', '-0.060000'])
  assert.ok(Number(iva.tolerancia) < 0.2 && Number(iva.tolerancia) >= 0.12, `tolerancia ${iva.tolerancia}: 24 × 0,005 + 0,21 × 24 × 0,005`)
  assert.match(iva.criterio, /precisión del IVA/)
  // Impuesto interno total del renglón y subtotal impreso con $0,07 de diferencia por redondeo.
  const interno = unico(verificacion, 'IMPUESTO_INTERNO_DOCUMENTAL', 1)
  assert.deepEqual([interno.resultado, interno.esperado], ['OK', '6134.680000'])
  const subtotal = unico(verificacion, 'SUBTOTAL_IMPRESO', 1)
  assert.deepEqual([subtotal.resultado, subtotal.esperado, subtotal.informado, subtotal.diferencia], ['REDONDEO', '69187.790000', '69187.720000', '-0.070000'])
  // Los demás renglones imprimen impuesto interno cero.
  for (let numeroLinea = 2; numeroLinea <= 11; numeroLinea++) {
    assert.equal(unico(verificacion, 'IMPUESTO_INTERNO_DOCUMENTAL', numeroLinea).esperado, '0.000000')
  }
})

test('WINEROD VILLAVICENCIO 500 ml: 4 × 12 = 48, DTO 5 % ya incluido; reaplicarlo es una discrepancia', () => {
  const verificacion = verificar(respuestaWinerod())
  assert.equal(unico(verificacion, 'CANTIDAD_SES', 2).esperado, '48.000000')
  const precio = unico(verificacion, 'PRECIO_DOCUMENTAL', 2)
  assert.deepEqual([precio.resultado, precio.esperado], ['OK', '44933.280000'])
  assert.match(precio.detalle, /descuento ya incluido en el precio/)
  const iva = unico(verificacion, 'IVA', 2)
  assert.deepEqual([iva.resultado, iva.diferencia], ['REDONDEO', '-0.148800'])
  assert.ok(Number(iva.tolerancia) >= 0.24, '48 unidades × medio centavo del IVA unitario')

  // Si la IA aplicara el 5 % otra vez sobre un precio que ya lo incluye, el neto no cierra con el precio impreso.
  const reaplicado = respuestaWinerod()
  const renglon = reaplicado.renglones[1]
  renglon.precioCostoUnitarioSes.valor = '889.3045'
  renglon.netoLinea.valor = '42686.62'
  const conError = verificar(reaplicado)
  assert.deepEqual(resultados(conError, 'PRECIO_DOCUMENTAL', 2), ['DISCREPANCIA'])
  assert.deepEqual(resultados(conError, 'SUMA_NETO'), ['DISCREPANCIA'])
})

test('WINEROD FULL SPORT: DTO 20 % ya incluido; duplicarlo contradice la columna y no cierra con el subtotal', () => {
  assert.deepEqual(resultados(verificar(respuestaWinerod()), 'PRECIO_DOCUMENTAL', 10), ['OK'])
  const duplicado = respuestaWinerod()
  // La IA declara el precio sin el descuento y lo aplica: contradice a la columna PRECIO (incluye DTO).
  duplicado.renglones[9].precioDocumentalIncluye = []
  duplicado.renglones[9].netoLinea.valor = '4027.97'
  duplicado.renglones[9].precioCostoUnitarioSes.valor = '671.328'
  const verificacion = verificar(duplicado)
  const precio = unico(verificacion, 'PRECIO_DOCUMENTAL', 10)
  assert.equal(precio.resultado, 'NO_VERIFICABLE')
  assert.match(precio.detalle, /Semántica contradictoria/)
  assert.deepEqual(resultados(verificacion, 'SUBTOTAL_IMPRESO', 10), ['DISCREPANCIA'], 'el subtotal impreso ya refleja un solo descuento')
})

test('WINEROD: errores genuinos se conservan (bultos como unidades, IVA equivocado, percepción en el costo)', () => {
  // Leer 1 bulto como 1 unidad.
  const comoBulto = respuestaWinerod()
  Object.assign(comoBulto.renglones[0], {
    cantidadSes: { estado: 'DETERMINADO', valor: '1', calculo: null },
    netoLinea: { estado: 'DETERMINADO', valor: '2171.25', calculo: null },
  })
  let verificacion = verificar(comoBulto)
  assert.deepEqual(resultados(verificacion, 'CANTIDAD_SES', 1), ['DISCREPANCIA'])
  assert.deepEqual(resultados(verificacion, 'PRECIO_DOCUMENTAL', 1), ['DISCREPANCIA'])
  assert.deepEqual(resultados(verificacion, 'SUMA_NETO'), ['DISCREPANCIA'])

  // IVA desplazado $1,00: no lo cubre ninguna tolerancia de redondeo.
  const ivaMal = respuestaWinerod()
  ivaMal.renglones[2].ivaImporte.valor = '7001.80'
  verificacion = verificar(ivaMal)
  assert.deepEqual(resultados(verificacion, 'IVA_DOCUMENTAL', 3), ['DISCREPANCIA'])
  assert.deepEqual(resultados(verificacion, 'IVA', 3), ['DISCREPANCIA'])

  // La percepción de IVA es global: no se distribuye ni integra el costo.
  const distribuida = respuestaWinerod()
  distribuida.pie.conceptos[1].tratamiento = 'DISTRIBUIDO_EN_RENGLONES'
  assert.deepEqual(resultados(verificar(distribuida), 'PERCEPCION_GLOBAL'), ['OK', 'DISCREPANCIA'])
  const enCosto = respuestaWinerod()
  enCosto.renglones[0].netoLinea.valor = '57797.01'
  verificacion = verificar(enCosto)
  assert.deepEqual(resultados(verificacion, 'PRECIO_DOCUMENTAL', 1), ['DISCREPANCIA'])
  assert.deepEqual(resultados(verificacion, 'SUBTOTAL_IMPRESO', 1), ['DISCREPANCIA'])
})

test('WINEROD: totales con tolerancias derivadas de los renglones; percepción global por su importe impreso', () => {
  const verificacion = verificar(respuestaWinerod())
  const neto = unico(verificacion, 'SUMA_NETO')
  assert.deepEqual([neto.resultado, neto.diferencia], ['REDONDEO', '0.150000'])
  // 148 unidades × medio centavo del precio + medio centavo del neto impreso.
  assert.equal(neto.tolerancia, '0.745000')
  const iva = unico(verificacion, 'SUMA_IVA')
  assert.deepEqual([iva.resultado, iva.diferencia], ['REDONDEO', '-0.410000'])
  const total = unico(verificacion, 'TOTAL')
  assert.deepEqual([total.resultado, total.esperado, total.informado], ['REDONDEO', '253382.470000', '253382.210000'])
  assert.deepEqual(resultados(verificacion, 'PERCEPCION_GLOBAL'), ['OK', 'OK'])
  assert.deepEqual(resultados(verificacion, 'SUMA_IMPUESTO_INTERNO'), ['OK'], 'el impuesto interno del pie es el del renglón 1, sin duplicarse')
})

test('semántica insuficiente: bultos y unidades a la vez, o falta UxB → NO_VERIFICABLE, sin asumir conversión', () => {
  const entrada = entradaWinerod()
  entrada.observadoEnDocumento.renglones[0].celdas[4].valorNumerico = '3' // UND distinto de cero con BULT 1
  entrada.observadoEnDocumento.renglones[1].celdas[3].valorNumerico = null // UxB ilegible
  const verificacion = verificar(respuestaWinerod(), entrada)
  for (const numeroLinea of [1, 2]) {
    assert.deepEqual(resultados(verificacion, 'CANTIDAD_SES', numeroLinea), ['NO_VERIFICABLE'], `renglón ${numeroLinea}`)
    assert.deepEqual(resultados(verificacion, 'PRECIO_DOCUMENTAL', numeroLinea), ['NO_VERIFICABLE'], `renglón ${numeroLinea}`)
  }
  assert.match(unico(verificacion, 'CANTIDAD_SES', 1).detalle, /no se sabe si las unidades son sueltas o el total/)
})

// ── Magnitudes del precio en una factura mínima de un renglón ──

const det = (valor) => ({ estado: 'DETERMINADO', valor, calculo: null })
const noAplica = () => ({ estado: 'NO_APLICA', valor: null, calculo: null })
// columnas: [encabezado, semántica, magnitud, valor impreso del renglón].
const facturaDeUnRenglon = (columnas, renglon) => {
  const entrada = {
    version: 'LABORATORIO_IA_ENTRADA_1',
    observadoEnDocumento: {
      comprobante: {},
      columnas: columnas.map(([encabezadoImpreso], indice) => ({ ordenColumna: indice + 1, encabezadoImpreso, encabezadoGrupoImpreso: null, columnaEconomica: true })),
      renglones: [{
        numeroLinea: 1, descripcionImpresa: 'ARTICULO', unidadImpresa: null, cantidadImpresa: null,
        celdas: columnas.map(([, , , valorNumerico], indice) => ({ ordenColumna: indice + 1, valorImpreso: valorNumerico, valorNumerico })),
      }],
      pie: { totales: { netoGravado: null, netoNoGravado: null, exento: null, iva: null, total: null }, iva: [], conceptos: [], apariciones: [] },
    },
    conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 1, origenAsociacion: 'DOCUMENTO', maestro: null }] },
  }
  const respuesta = respuestaWinerod()
  respuesta.interpretacionGeneral.columnas = columnas.map(([, semantica, magnitud], indice) => ({ ordenColumna: indice + 1, semantica, magnitud, incluye: [], descripcion: 'x' }))
  respuesta.renglones = [{
    ...respuestaWinerod().renglones[0],
    numeroLinea: 1, articuloSesId: 1, unidadesPorBulto: noAplica(), precioDocumentalIncluye: [], descuentos: [],
    ivaAlicuota: noAplica(), ivaImporte: noAplica(), impuestoInterno: noAplica(),
    ...renglon,
  }]
  respuesta.pie = { conceptos: [], apariciones: [], informacionAdicional: [] }
  return verificarInterpretacionLaboratorioIa({ entrada, respuesta })
}
const precioDe = (verificacion) => unico(verificacion, 'PRECIO_DOCUMENTAL', 1)

test('magnitud UNITARIO: cantidad × precio unitario', () => {
  const verificacion = facturaDeUnRenglon([['CANT', 'CANTIDAD', 'CANTIDAD', '3'], ['P.UNIT', 'PRECIO_UNITARIO', 'UNITARIO', '500.00']], {
    semanticaCantidadDocumental: 'UNIDADES', cantidadDocumental: det('3'), cantidadSes: det('3'),
    magnitudPrecioDocumental: 'UNITARIO', precioDocumental: det('500.00'), precioCostoUnitarioSes: det('500.00'), netoLinea: det('1500.00'),
  })
  assert.deepEqual([precioDe(verificacion).resultado, precioDe(verificacion).esperado], ['OK', '1500.000000'])
  assert.deepEqual(resultados(verificacion, 'CANTIDAD_SES', 1), ['OK'])
})

test('magnitud POR_BULTO: bultos × precio por bulto; con unidades sueltas no se convierte', () => {
  const columnas = (sueltas) => [['BULT', 'BULTOS', 'CANTIDAD', '2'], ['UxB', 'UNIDADES_POR_BULTO', 'CANTIDAD', '12'], ['UND', 'UNIDADES', 'CANTIDAD', sueltas],
    ['P.BULTO', 'PRECIO_POR_BULTO', 'POR_BULTO', '1200.00']]
  const renglon = {
    semanticaCantidadDocumental: 'BULTOS', cantidadDocumental: det('2'), unidadesPorBulto: det('12'), cantidadSes: det('24'),
    magnitudPrecioDocumental: 'POR_BULTO', precioDocumental: det('1200.00'), precioCostoUnitarioSes: det('100.00'), netoLinea: det('2400.00'),
  }
  const verificacion = facturaDeUnRenglon(columnas('0'), renglon)
  assert.deepEqual([precioDe(verificacion).resultado, precioDe(verificacion).esperado], ['OK', '2400.000000'], '2 bultos × 1.200, no 24 × 1.200')
  assert.deepEqual(resultados(verificacion, 'CANTIDAD_SES', 1), ['OK'])
  const mixto = facturaDeUnRenglon(columnas('3'), renglon)
  assert.equal(precioDe(mixto).resultado, 'NO_VERIFICABLE')
  assert.match(precioDe(mixto).detalle, /exigiría una conversión/)
})

test('magnitud POR_PRESENTACION: presentaciones × precio; sin columna de presentaciones, NO_VERIFICABLE', () => {
  const renglon = {
    semanticaCantidadDocumental: 'PRESENTACIONES', cantidadDocumental: det('3'), cantidadSes: det('18'),
    magnitudPrecioDocumental: 'POR_PRESENTACION', precioDocumental: det('500.00'), precioCostoUnitarioSes: det('83.333333'), netoLinea: det('1500.00'),
  }
  const verificacion = facturaDeUnRenglon([['CANT', 'CANTIDAD', 'CANTIDAD', '3'], ['PRECIO', 'PRECIO_UNITARIO', 'UNITARIO', '500.00']], renglon)
  assert.deepEqual([precioDe(verificacion).resultado, precioDe(verificacion).esperado], ['OK', '1500.000000'])
  assert.deepEqual(resultados(verificacion, 'CANTIDAD_SES', 1), ['NO_VERIFICABLE'], 'las unidades por presentación no están en el documento')
  const sinCantidad = facturaDeUnRenglon([['PRECIO', 'PRECIO_UNITARIO', 'UNITARIO', '500.00']], renglon)
  assert.equal(precioDe(sinCantidad).resultado, 'NO_VERIFICABLE')
})

test('magnitud TOTAL_LINEA: el importe impreso del renglón, sin multiplicar', () => {
  const verificacion = facturaDeUnRenglon([['CANT', 'CANTIDAD', 'CANTIDAD', '3'], ['IMPORTE', 'NETO_LINEA', 'TOTAL_LINEA', '1500.00']], {
    semanticaCantidadDocumental: 'UNIDADES', cantidadDocumental: det('3'), cantidadSes: det('3'),
    magnitudPrecioDocumental: 'TOTAL_LINEA', precioDocumental: det('1500.00'), precioCostoUnitarioSes: det('500.00'), netoLinea: det('1500.00'),
  })
  assert.deepEqual([precioDe(verificacion).resultado, precioDe(verificacion).esperado], ['OK', '1500.000000'])
  assert.deepEqual(resultados(verificacion, 'SUBTOTAL_IMPRESO', 1), ['OK'])
})

test('semántica insuficiente o contradictoria del precio → NO_VERIFICABLE', () => {
  const base = {
    semanticaCantidadDocumental: 'UNIDADES', cantidadDocumental: det('3'), cantidadSes: det('3'),
    precioDocumental: det('500.00'), precioCostoUnitarioSes: det('500.00'), netoLinea: det('1500.00'),
  }
  const otra = facturaDeUnRenglon([['CANT', 'CANTIDAD', 'CANTIDAD', '3'], ['PRECIO', 'PRECIO_UNITARIO', 'UNITARIO', '500.00']], { ...base, magnitudPrecioDocumental: 'OTRA' })
  assert.equal(precioDe(otra).resultado, 'NO_VERIFICABLE')
  // El renglón dice UNITARIO pero el precio está en una columna clasificada por bulto.
  const contradictoria = facturaDeUnRenglon([['CANT', 'CANTIDAD', 'CANTIDAD', '3'], ['P.BULTO', 'PRECIO_POR_BULTO', 'POR_BULTO', '500.00']], { ...base, magnitudPrecioDocumental: 'UNITARIO' })
  assert.equal(precioDe(contradictoria).resultado, 'NO_VERIFICABLE')
  assert.match(precioDe(contradictoria).detalle, /Semántica contradictoria/)
  // Dos columnas clasificadas como unidades: no se elige ninguna.
  const ambigua = facturaDeUnRenglon([['U1', 'UNIDADES', 'CANTIDAD', '3'], ['U2', 'UNIDADES', 'CANTIDAD', '3'], ['PRECIO', 'PRECIO_UNITARIO', 'UNITARIO', '500.00']], { ...base, magnitudPrecioDocumental: 'UNITARIO' })
  assert.equal(precioDe(ambigua).resultado, 'NO_VERIFICABLE')
  assert.deepEqual(resultados(ambigua, 'CANTIDAD_SES', 1), ['NO_VERIFICABLE'])
})

// ── BAI-EXPORT ──

const entradaBai = () => construirEntradaLaboratorioIa({ contexto: contextoFactura(), matching: matchingFactura() })

test('BAI-EXPORT Lucky Strike (SES 7703): cantidades, costo e impuesto interno intactos; IVA por redondeo', () => {
  // Como en la ejecución real: IVA del renglón = unidades × IVA unitario impreso.
  const respuesta = respuestaCorrecta()
  for (const renglon of respuesta.renglones) {
    const unitario = entradaBai().observadoEnDocumento.renglones.find(({ numeroLinea }) => numeroLinea === renglon.numeroLinea).celdas[6].valorNumerico
    renglon.ivaImporte.valor = (Math.round(Number(renglon.cantidadDocumental.valor) * Number(unitario) * 100) / 100).toFixed(2)
  }
  const verificacion = verificarInterpretacionLaboratorioIa({ entrada: entradaBai(), respuesta })
  assert.deepEqual(discrepancias(verificacion), [])
  assert.equal(respuesta.renglones[1].articuloSesId, 7703)
  assert.deepEqual(['CANTIDAD_DOCUMENTAL', 'CANTIDAD_SES', 'NETO_DESDE_COSTO', 'PRECIO_IMPRESO', 'PRECIO_DOCUMENTAL', 'IMPUESTO_INTERNO_DOCUMENTAL', 'IVA_DOCUMENTAL']
    .map((codigo) => resultados(verificacion, codigo, 2)), [['OK'], ['OK'], ['OK'], ['OK'], ['OK'], ['OK'], ['OK']])
  assert.equal(unico(verificacion, 'CANTIDAD_SES', 2).esperado, '10.000000', 'BULT 0 + UND 10')
  assert.equal(unico(verificacion, 'IMPUESTO_INTERNO_DOCUMENTAL', 2).esperado, '36666.200000', '10 × 3.666,62 unitario')
  assert.equal(unico(verificacion, 'PRECIO_DOCUMENTAL', 2).esperado, '47074.900000', '10 × 4.707,49 = neto + impuesto interno incluido')
  // Las diferencias del IVA fiscal de la ejecución real (antes DISCREPANCIA con $0,01 fija) son redondeo.
  for (const [numeroLinea, diferencia] of [[2, '-0.027000'], [3, '0.016000'], [4, '-0.011000'], [5, '0.028000'], [6, '0.017000']]) {
    const iva = unico(verificacion, 'IVA', numeroLinea)
    assert.deepEqual([iva.resultado, iva.diferencia], ['REDONDEO', diferencia], `renglón ${numeroLinea}`)
  }
  assert.deepEqual(resultados(verificacion, 'SUBTOTAL_IMPRESO', 2), ['REDONDEO'])
})

test('BAI-EXPORT: el IVA calculado sobre el neto también es compatible con el IVA unitario impreso', () => {
  const verificacion = verificarInterpretacionLaboratorioIa({ entrada: entradaBai(), respuesta: respuestaCorrecta() })
  assert.equal(verificacion.estado, 'SIN_DISCREPANCIAS')
  // 2.185,83 (21 % del neto) frente a 10 × 218,58 = 2.185,80: dentro de 10 × medio centavo.
  const documental = unico(verificacion, 'IVA_DOCUMENTAL', 2)
  assert.deepEqual([documental.resultado, documental.diferencia, documental.tolerancia], ['REDONDEO', '0.030000', '0.050000'])
})
