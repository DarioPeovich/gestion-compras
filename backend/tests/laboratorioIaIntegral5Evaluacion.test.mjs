import test from 'node:test'
import assert from 'node:assert/strict'

import { ESQUEMA_RESPUESTA_INTEGRAL_5, VERSION_RESPUESTA_INTEGRAL_5 } from '../scripts/experimentos/contratoIntegral5LaboratorioIa.js'
import { adaptarParaEjecucionIntegral5, evaluarRespuestaIntegral5, informeIntegral5 } from '../scripts/experimentos/evaluacionIntegral5LaboratorioIa.js'

// Laboratorio IA — INTEGRAL_5: ejecución, condiciones, selección y conversión a magnitudes SES sobre una factura SINTÉTICA
// de tres renglones genéricos. Las fórmulas y condiciones son FIXTURES TÉCNICOS que prueban las conexiones (origen
// PRESENTACION_CONFIRMADA, selección y conversión); no demuestran ninguna capacidad de la IA ni éxito económico alguno, y
// no corresponden a ninguna factura ni proveedor reales.

const ref = (datos = {}) => ({ numeroLinea: null, ordenColumna: null, claveConcepto: null, ordenAparicion: null, campoMaestro: null, campoPresentacion: null, componente: null, ordenDescuento: null, textoImpreso: null, ...datos })
const operando = (identificador, origen, datos, magnitud, valor) => ({ identificador, origen, referencia: ref(datos), magnitud, valor, unidad: null, descripcion: 'sintético' })
const dato = (identificador, origen, datos, tipo) => ({ identificador, origen, referencia: ref(datos), tipo, descripcion: 'sintético' })
const columna = (identificador, ordenColumna, numeroLinea, valor, magnitud = 'OTRA') => operando(identificador, 'COLUMNA_DOCUMENTAL', { numeroLinea, ordenColumna }, magnitud, valor)
const presentacion = (identificador, valor) => operando(identificador, 'PRESENTACION_CONFIRMADA', { campoPresentacion: 'unidadesPorPackConfirmadas' }, 'UNIDADES_POR_BULTO', valor)
const modo = dato('m', 'PRESENTACION_CONFIRMADA', { campoPresentacion: 'modoFacturacion' }, 'TEXTO')
const unidades = dato('u', 'PRESENTACION_CONFIRMADA', { campoPresentacion: 'unidadesPorPackConfirmadas' }, 'NUMERO')
const derivacion = (componente, formula, operandos, condicionJs, datosCondicion, tipo = 'FORMULA') => ({
  componente, ordenDescuento: null, tipo, formula, operandos, condiciones: [], reutilizacion: 'POTENCIALMENTE_REUTILIZABLE', motivo: 'sintético',
  condicionJs, datosCondicion, explicacionCondicionJs: 'sintético',
})

// Renglón: [numeroLinea, modo, unidades por pack confirmadas, cantidad impresa, precio impreso, total impreso, PackVenta]
const FILAS = [[1, 'PACK', 6, '2', '60.00', '120.00', null], [2, 'PACK', 12, '1', '144.00', '144.00', '6'], [3, 'UNIDAD', null, '5', '3.50', '17.50', '1']]
const COLUMNAS = ['CODIGO', 'CANTIDAD', 'DESCRIPCION', 'PRECIO', 'TOTAL']

const entradaSintetica = () => ({
  version: 'LABORATORIO_IA_ENTRADA_2',
  observadoEnDocumento: {
    comprobante: {},
    columnas: COLUMNAS.map((encabezadoImpreso, i) => ({ ordenColumna: i + 1, encabezadoImpreso })),
    renglones: FILAS.map(([numeroLinea, , , cantidad, precio, total]) => ({
      numeroLinea, codigoImpreso: `A${numeroLinea}`, descripcionImpresa: `ARTICULO SINTETICO ${numeroLinea}`, cantidadImpresa: cantidad, unidadImpresa: null,
      celdas: [`A${numeroLinea}`, cantidad, `ARTICULO SINTETICO ${numeroLinea}`, precio, total].map((valorImpreso, i) => ({ ordenColumna: i + 1, valorImpreso, valorNumerico: i === 0 || i === 2 ? null : valorImpreso })),
    })),
    pie: { totales: { netoGravado: '281.50', netoNoGravado: null, exento: null, iva: '59.12', total: '340.62' }, iva: [{ alicuota: '21', baseImponible: '281.50', importe: '59.12' }], conceptos: [], apariciones: [] },
  },
  conocidoPorSes: { articulosPorRenglon: FILAS.map(([numeroLinea, , , , , , packVenta]) => ({
    numeroLinea, articuloSesId: 100 + numeroLinea, origenAsociacion: 'CORRECCION_OPERADOR',
    maestro: { procedencia: 'MAESTRO_SES', disponible: true, descripcion: `ART ${numeroLinea}`, alicuotaIva: '21', unidadesPorPackVenta: packVenta, unidadesPorPackCompra: '99', relacionConProveedor: false, codigoProveedorEnMaestro: null },
  })) },
  confirmadoPorOperador: { origen: 'PANTALLA_MATCHING_INTEGRAL_5', documentoId: 'doc-sintetico', renglones: FILAS.map(([numeroLinea, modoFacturacion, unidadesPorPackConfirmadas]) => ({
    numeroLinea, articuloSesId: 100 + numeroLinea, modoFacturacion, unidadesPorPackConfirmadas,
  })) },
})

// Una instancia que usa todos los campos del esquema (arreglos de un elemento, primer valor de cada enumerado).
const instanciar = (esquema) => {
  if (esquema.enum) return esquema.enum[0]
  const tipos = [].concat(esquema.type)
  if (tipos.includes('object')) return Object.fromEntries(Object.entries(esquema.properties).map(([clave, hijo]) => [clave, instanciar(hijo)]))
  if (tipos.includes('array')) return [instanciar(esquema.items)]
  if (tipos.includes('integer')) return 1
  if (tipos.includes('boolean')) return true
  return esquema.pattern ? '1' : 'x'
}
const componente = (valor) => ({ estado: 'DETERMINADO', valor, calculo: 'sintético' })

const derivacionesDe = ([numeroLinea, modoFila, packs, cantidad, precio, total]) => {
  const q = columna('q', 2, numeroLinea, cantidad, 'CANTIDAD_DOCUMENTAL')
  const p = columna('p', 4, numeroLinea, precio, 'POR_BULTO')
  const porPack = modoFila === 'PACK'
  const sinPacks = [modo]
  return [
    // Cantidad física: la fórmula que corresponde al modo del renglón y la condición que lo distingue.
    porPack
      ? derivacion('cantidadFisica', 'q * u', [q, presentacion('u', String(packs))], "m === 'PACK' && u !== null && u > 0", [modo, unidades])
      : derivacion('cantidadFisica', 'q', [q], "m === 'UNIDAD'", sinPacks),
    porPack
      ? derivacion('costoUnitarioFisico', 'p / u', [p, presentacion('u', String(packs))], "m === 'PACK' && u !== null && u > 0", [modo, unidades])
      : derivacion('costoUnitarioFisico', 'p', [p], "m === 'UNIDAD'", sinPacks),
    derivacion('netoLinea', 't', [columna('t', 5, numeroLinea, total, 'TOTAL_LINEA')], 't !== null', [dato('t', 'COLUMNA_DOCUMENTAL', { ordenColumna: 5 }, 'NUMERO')], 'VALOR_DOCUMENTAL'),
  ]
}

const respuestaSintetica = (ajustar) => {
  const respuesta = instanciar(ESQUEMA_RESPUESTA_INTEGRAL_5)
  const plantilla = respuesta.renglones[0]
  respuesta.version = VERSION_RESPUESTA_INTEGRAL_5
  respuesta.renglones = FILAS.map((fila) => {
    const [numeroLinea, modoFila, packs, cantidad, precio, total] = fila
    const fisica = modoFila === 'PACK' ? String(Number(cantidad) * packs) : cantidad
    const costo = modoFila === 'PACK' ? String(Number(precio) / packs) : precio
    return { ...structuredClone(plantilla), numeroLinea, articuloSesId: 100 + numeroLinea, descuentos: [], cantidadFisica: componente(fisica), costoUnitarioFisico: componente(costo), netoLinea: componente(total), derivaciones: derivacionesDe(fila) }
  })
  respuesta.pie = { ...respuesta.pie, conceptos: [], apariciones: [], informacionAdicional: [], derivaciones: [] }
  ajustar?.(respuesta)
  return respuesta
}

const caso = (evaluacion, ambito, destino) => evaluacion.casos.find((item) => item.ambito === ambito && item.destino === destino)

test('la presentación confirmada llega al maestro de la copia de ejecución, sin mezclarse con PackVenta ni PackCompra', () => {
  const entrada = entradaSintetica()
  const original = structuredClone(entrada)
  const { entradaEjecucion, respuestaEjecucion } = adaptarParaEjecucionIntegral5({ entrada, respuesta: respuestaSintetica() })
  assert.deepEqual(entrada, original, 'la entrada recibida no se modifica')
  const maestros = entradaEjecucion.conocidoPorSes.articulosPorRenglon.map(({ maestro }) => maestro)
  assert.deepEqual(maestros.map((m) => [m.modoFacturacion, m.unidadesPorPackConfirmadas]), [['PACK', 6], ['PACK', 12], ['UNIDAD', null]])
  assert.deepEqual(maestros.map((m) => [m.unidadesPorPackVenta, m.unidadesPorPackCompra]), [[null, '99'], ['6', '99'], ['1', '99']])
  const operandoU = respuestaEjecucion.renglones[0].derivaciones[0].operandos[1]
  assert.deepEqual([operandoU.origen, operandoU.referencia.campoMaestro, 'campoPresentacion' in operandoU.referencia], ['DATO_MAESTRO_SES', 'unidadesPorPackConfirmadas', false])
  assert.ok('cantidadSes' in respuestaEjecucion.renglones[0] && !('cantidadFisica' in respuestaEjecucion.renglones[0]))
  // Una confirmación de otro artículo SES no se usa.
  entrada.confirmadoPorOperador.renglones[0].articuloSesId = 999
  assert.equal(adaptarParaEjecucionIntegral5({ entrada, respuesta: respuestaSintetica() }).entradaEjecucion.conocidoPorSes.articulosPorRenglon[0].maestro.modoFacturacion, null)
})

test('fórmulas y condiciones con la presentación confirmada: una sola fórmula por renglón y valores reproducidos', () => {
  const entrada = entradaSintetica()
  const respuesta = respuestaSintetica()
  const copiaEntrada = structuredClone(entrada)
  const evaluacion = evaluarRespuestaIntegral5({ entrada, respuesta })
  assert.equal(evaluacion.evaluada, true, JSON.stringify(evaluacion.contrato))
  assert.equal(evaluacion.entradasIntactas, true)
  assert.deepEqual(entrada, copiaEntrada)
  assert.equal(evaluacion.condiciones.errores.length, 0, JSON.stringify(evaluacion.condiciones.errores))
  assert.equal(evaluacion.condiciones.rechazadas.length, 0)
  // Cantidad y costo físicos se seleccionan, con la misma fórmula (reutilizada) en los dos renglones por pack.
  for (const ambito of ['R1', 'R2', 'R3']) {
    for (const destino of ['cantidadFisica', 'costoUnitarioFisico', 'netoLinea']) {
      const c = caso(evaluacion, ambito, destino)
      assert.equal(c.clasificacion, 'SELECCION_CORRECTA', `${ambito} ${destino}: ${c.motivo}`)
      assert.equal(c.valorReproducido, true, `${ambito} ${destino}`)
    }
  }
  assert.deepEqual(['R1', 'R2', 'R3'].map((ambito) => caso(evaluacion, ambito, 'cantidadFisica').valor), ['12', '12', '5'])
  assert.deepEqual(['R1', 'R2', 'R3'].map((ambito) => caso(evaluacion, ambito, 'costoUnitarioFisico').valor), ['10', '12', '3.5'])
  assert.equal(caso(evaluacion, 'R1', 'cantidadFisica').derivacionAplicada, 'R1.cantidadFisica')
  assert.equal(caso(evaluacion, 'R2', 'cantidadFisica').derivacionAplicada, 'R1.cantidadFisica', 'la fórmula de R1 se reutiliza en R2 con su propia presentación')
  assert.equal(evaluacion.seleccion.CONTRADICCION, 0)
  assert.equal(evaluacion.seleccion.SELECCION_INCORRECTA, 0)
  assert.equal(evaluacion.presentacion.derivacionesQueUsanLaPresentacion, 6, 'cantidad y costo de cada renglón leen la presentación en la fórmula o en la condición')
  assert.deepEqual(evaluacion.presentacion.presentacionComoConstante, [])
})

test('SES convierte a magnitudes SES con PackVenta (null = 1) y concilia el neto', () => {
  const evaluacion = evaluarRespuestaIntegral5({ entrada: entradaSintetica(), respuesta: respuestaSintetica() })
  const [r1, r2, r3] = evaluacion.conversionSes.aplicados
  assert.deepEqual([r1.packVentaEfectivo, r1.packVentaAsumido, r1.cantidadSes.valor, r1.precioCostoUnitarioSes.valor], ['1', true, '12', '10'])
  assert.deepEqual([r2.packVentaEfectivo, r2.packVentaAsumido, r2.cantidadSes.valor, r2.precioCostoUnitarioSes.valor], ['6', false, '2', '72'])
  assert.deepEqual([r3.packVentaEfectivo, r3.cantidadSes.valor, r3.precioCostoUnitarioSes.valor], ['1', '5', '3.5'])
  assert.deepEqual(evaluacion.conversionSes.conciliacion.map(({ resultado }) => resultado), ['CONCILIA', 'CONCILIA', 'CONCILIA'])
  // PackCompra (99 en el maestro) no interviene en ninguna conversión.
  assert.ok(evaluacion.conversionSes.aplicados.every(({ packVentaEfectivo }) => packVentaEfectivo !== '99'))
  assert.deepEqual(evaluacion.conversionSes.declarados.map(({ cantidadSes }) => cantidadSes.valor), ['12', '2', '5'])
  const informe = informeIntegral5(evaluacion, { respuesta: 'sintetica.json' })
  assert.match(informe, /^# Evaluación del experimento INTEGRAL_5/)
  assert.ok(!informe.includes('INTEGRAL_4'))
  assert.match(informe, /## Conversión a magnitudes SES/)
  assert.match(informe, /PackVenta efectivo asumido \(null = 1\) en 1/)
})

test('detecta condiciones simultáneamente aplicables y sin coincidencias', () => {
  // La condición de la fórmula por unidad (R3) se vuelve verdadera en todos los renglones: en R1 y R2 valen a la vez dos
  // fórmulas distintas y SES informa la contradicción sin elegir una.
  const solapada = respuestaSintetica((respuesta) => {
    const cantidad = respuesta.renglones[2].derivaciones[0]
    cantidad.condicionJs = 'q !== null'
    cantidad.datosCondicion = [dato('q', 'COLUMNA_DOCUMENTAL', { ordenColumna: 2 }, 'NUMERO')]
  })
  const contradiccion = evaluarRespuestaIntegral5({ entrada: entradaSintetica(), respuesta: solapada })
  assert.equal(contradiccion.evaluada, true, JSON.stringify([contradiccion.contrato, contradiccion.catalogo]))
  for (const ambito of ['R1', 'R2']) {
    assert.equal(caso(contradiccion, ambito, 'cantidadFisica').clasificacion, 'CONTRADICCION')
    assert.equal(caso(contradiccion, ambito, 'cantidadFisica').valor, null)
  }
  assert.equal(caso(contradiccion, 'R3', 'cantidadFisica').clasificacion, 'SELECCION_CORRECTA')
  assert.equal(contradiccion.conversionSes.aplicados[0].cantidadSes.estado, 'NO_CONVERTIBLE')
  // Sin presentación confirmada en R1 ninguna condición de R1 vale: queda pendiente (no se inventa una fórmula).
  const sinPresentacion = entradaSintetica()
  sinPresentacion.confirmadoPorOperador.renglones[0] = { numeroLinea: 1, articuloSesId: 101, modoFacturacion: null, unidadesPorPackConfirmadas: null }
  const pendiente = evaluarRespuestaIntegral5({ entrada: sinPresentacion, respuesta: respuestaSintetica() })
  assert.equal(caso(pendiente, 'R1', 'cantidadFisica').clasificacion, 'PENDIENTE')
  assert.equal(pendiente.conversionSes.aplicados[0].cantidadSes.motivo, 'VALOR_FISICO_NO_DISPONIBLE')
  assert.equal(pendiente.conversionSes.conciliacion[0].resultado, 'NO_VERIFICABLE')
  // Una presentación confirmada distinta selecciona otra fórmula (la de PACK en lugar de la de UNIDAD): se informa, no se corrige.
  const otraPresentacion = entradaSintetica()
  otraPresentacion.confirmadoPorOperador.renglones[2] = { numeroLinea: 3, articuloSesId: 103, modoFacturacion: 'PACK', unidadesPorPackConfirmadas: 4 }
  const incorrecta = evaluarRespuestaIntegral5({ entrada: otraPresentacion, respuesta: respuestaSintetica() })
  assert.equal(caso(incorrecta, 'R3', 'cantidadFisica').clasificacion, 'SELECCION_INCORRECTA')
  assert.equal(caso(incorrecta, 'R3', 'cantidadFisica').valor, '20')
})

test('informa, sin corregir, una presentación escrita como constante', () => {
  const respuesta = respuestaSintetica((r) => {
    const fisica = r.renglones[0].derivaciones[0]
    fisica.operandos[1] = operando('u', 'CONSTANTE', {}, 'FACTOR', '6')
  })
  const evaluacion = evaluarRespuestaIntegral5({ entrada: entradaSintetica(), respuesta })
  assert.deepEqual(evaluacion.presentacion.presentacionComoConstante, [{ renglon: 1, componente: 'cantidadFisica', identificador: 'u', valor: '6' }])
  assert.match(informeIntegral5(evaluacion), /R1 cantidadFisica u=6/)
})

test('una respuesta fuera del contrato no se evalúa', () => {
  const entrada = entradaSintetica()
  for (const respuesta of [null, { ...respuestaSintetica(), version: 'LABORATORIO_IA_INTEGRAL_4' }]) {
    const evaluacion = evaluarRespuestaIntegral5({ entrada, respuesta })
    assert.equal(evaluacion.evaluada, false)
    assert.match(informeIntegral5(evaluacion), /No se pudo evaluar/)
  }
})
