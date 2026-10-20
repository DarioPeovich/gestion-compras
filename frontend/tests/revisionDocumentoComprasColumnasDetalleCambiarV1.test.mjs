import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  columnasDetallePuedenAvanzar,
  OPCIONES_SEMANTICA_COLUMNA_DETALLE,
  preguntasColumnasDetalle,
  reinterpretarColumnaDetalle,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const datosRojo = () => ({
  estructuraColumnasDetalle: [
    { ordenColumna: 1, encabezadoObservado: 'Detalle', semantica: 'DESCRIPCION' },
    { ordenColumna: 2, encabezadoObservado: '%Dto.', semantica: 'DESCUENTO_PORCENTAJE' },
    { ordenColumna: 3, encabezadoObservado: 'Cantidad', semantica: 'CANTIDAD' },
  ],
  estructuraColumnasEconomicas: [{
    ordenColumna: 2,
    encabezadoObservado: '%Dto.',
    encabezadoGrupoObservado: null,
    semantica: 'DESCUENTO_PORCENTAJE',
    clasificacionSemantica: 'DIRECTA',
    fundamento: null,
  }],
  ivaExtraido: [{ alicuota: '21.00', baseImponible: '100', importe: '21' }],
  lineas: [1, 2].map((numeroLinea) => ({
    numeroLinea,
    tipoLinea: 'ARTICULO',
    extraido: {
      descuentoPorcentaje: '21.00',
      ivaAlicuota: null,
      valoresEconomicosObservados: [{
        ordenColumna: 2,
        valorObservado: '21.00',
        valorDecimal: '21.00',
      }],
    },
  })),
})

test('las columnas claras quedan como propuestas no confirmadas y no bloquean', () => {
  const preguntas = preguntasColumnasDetalle({
    estructuraColumnasDetalle: [
      { ordenColumna: 1, encabezadoObservado: 'Detalle', semantica: 'DESCRIPCION' },
      { ordenColumna: 2, encabezadoObservado: 'Cantidad', semantica: 'CANTIDAD' },
    ],
    lineas: [],
  })
  assert.equal(preguntas.every((pregunta) => pregunta.resuelta === false), true)
  assert.equal(preguntas.every((pregunta) => pregunta.requiereDecision === false), true)
  assert.equal(columnasDetallePuedenAvanzar({
    estructuraColumnasDetalle: [
      { ordenColumna: 1, encabezadoObservado: 'Detalle', semantica: 'DESCRIPCION' },
      { ordenColumna: 2, encabezadoObservado: 'Cantidad', semantica: 'CANTIDAD' },
    ],
    lineas: [],
  }), true)
})

test('el patrón Rojo queda como una única ambigüedad con sugerencia de IVA', () => {
  const preguntas = preguntasColumnasDetalle(datosRojo())
  const pendientes = preguntas.filter(
    (pregunta) => pregunta.requiereDecision && !pregunta.resuelta,
  )
  assert.equal(pendientes.length, 1)
  assert.equal(pendientes[0].encabezado, 'Valor sin título')
  assert.equal(pendientes[0].sugerencia, 'IVA_ALICUOTA')
  assert.deepEqual(pendientes[0].valoresObservados, ['21.00'])
  assert.equal(columnasDetallePuedenAvanzar(datosRojo()), false)
})

test('confirmar IVA reclasifica la evidencia y todas las líneas', () => {
  const original = datosRojo()
  const actualizado = reinterpretarColumnaDetalle(original, 2, 'IVA_ALICUOTA')
  assert.equal(actualizado.estructuraColumnasDetalle[1].semantica, 'IVA_ALICUOTA')
  assert.equal(actualizado.estructuraColumnasEconomicas[0].semantica, 'IVA_ALICUOTA')
  assert.equal(actualizado.lineas.every((linea) => linea.extraido.ivaAlicuota === '21.00'), true)
  assert.equal(actualizado.lineas.every((linea) => linea.extraido.descuentoPorcentaje === null), true)
  assert.equal(preguntasColumnasDetalle(actualizado)[1].encabezado, 'Valor sin título')
  assert.equal(original.lineas[0].extraido.descuentoPorcentaje, '21.00')
})

test('No utilizar conserva la evidencia, limpia la proyección y persiste la decisión', () => {
  const actualizado = reinterpretarColumnaDetalle(datosRojo(), 2, 'NO_APLICA')
  assert.equal(actualizado.estructuraColumnasDetalle[1].semantica, null)
  assert.equal(actualizado.estructuraColumnasEconomicas[0].semantica, null)
  assert.equal(actualizado.estructuraColumnasEconomicas[0].clasificacionSemantica, 'AMBIGUA')
  assert.equal(actualizado.lineas[0].extraido.descuentoPorcentaje, null)
  assert.equal(actualizado.lineas[0].extraido.valoresEconomicosObservados[0].valorDecimal, '21.00')
  const preguntaReabierta = preguntasColumnasDetalle(actualizado)[1]
  assert.equal(preguntaReabierta.semantica, 'NO_APLICA')
  assert.equal(preguntaReabierta.resuelta, true)
  assert.equal(preguntaReabierta.encabezado, 'Valor sin título')
})

test('una columna realmente sin título se conserva y se muestra al operador', () => {
  const [pregunta] = preguntasColumnasDetalle({
    estructuraColumnasDetalle: [{ ordenColumna: 4, encabezadoObservado: null, semantica: null }],
    lineas: [],
  })
  assert.equal(pregunta.encabezado, 'Columna sin título')
  assert.equal(pregunta.resuelta, false)
})

test('el selector ofrece Unidades por Presentación con la semántica existente', () => {
  assert.deepEqual(
    OPCIONES_SEMANTICA_COLUMNA_DETALLE.find(
      (opcion) => opcion.semantica === 'UNIDADES_POR_PRESENTACION',
    ),
    {
      semantica: 'UNIDADES_POR_PRESENTACION',
      etiqueta: 'Unidades por Presentación (Pack)',
    },
  )
})

test('el selector expone un solo precio unitario y oculta la distinción económica interna', () => {
  assert.deepEqual(
    OPCIONES_SEMANTICA_COLUMNA_DETALLE.filter(
      (opcion) => opcion.semantica === 'PRECIO_UNITARIO_LISTA'
        || opcion.semantica === 'PRECIO_UNITARIO_FINAL',
    ),
    [{ semantica: 'PRECIO_UNITARIO_LISTA', etiqueta: 'Precio unitario' }],
  )
})

test('la pantalla presenta una pregunta simple y el resto en forma compacta', async () => {
  const componente = await readFile(new URL(
    '../src/components/documentos/SESColumnasDetalleRevision.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /Confirmá solamente lo que necesita una decisión económica/)
  assert.match(componente, /Esta columna necesita revisión/)
  assert.match(componente, /Es IVA \{pregunta\.valoresObservados\[0\]\} %/)
  assert.match(componente, /Ver opciones/)
  assert.doesNotMatch(componente, /Otra interpretación/)
  assert.match(componente, /Propuestas OCR — no confirmadas/)
  assert.match(componente, /Columnas confirmadas/)
  assert.match(componente, /Valores encontrados/)
  assert.match(componente, /Precio unitario significa importe por cada unidad facturada/)
  assert.match(componente, /semantica === 'PRECIO_UNITARIO_FINAL' \? 'PRECIO_UNITARIO_LISTA'/)
  assert.doesNotMatch(componente, />Aceptar</)
})
