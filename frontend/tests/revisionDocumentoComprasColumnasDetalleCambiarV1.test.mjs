import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  columnasDetallePuedenAvanzar,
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

test('las columnas claras quedan resueltas sin pedir aceptaciones repetitivas', () => {
  const preguntas = preguntasColumnasDetalle({
    estructuraColumnasDetalle: [
      { ordenColumna: 1, encabezadoObservado: 'Detalle', semantica: 'DESCRIPCION' },
      { ordenColumna: 2, encabezadoObservado: 'Cantidad', semantica: 'CANTIDAD' },
    ],
    lineas: [],
  })
  assert.equal(preguntas.every((pregunta) => pregunta.resuelta), true)
})

test('el patrón Rojo queda como una única ambigüedad con sugerencia de IVA', () => {
  const preguntas = preguntasColumnasDetalle(datosRojo())
  const pendientes = preguntas.filter((pregunta) => !pregunta.resuelta)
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

test('la pantalla presenta una pregunta simple y el resto en forma compacta', async () => {
  const componente = await readFile(new URL(
    '../src/components/documentos/SESColumnasDetalleRevision.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /Revisá solamente lo que necesita tu decisión/)
  assert.match(componente, /Esta columna necesita revisión/)
  assert.match(componente, /Es IVA \{pregunta\.valoresObservados\[0\]\} %/)
  assert.match(componente, /Otra interpretación/)
  assert.match(componente, /Columnas resueltas/)
  assert.match(componente, /Valores encontrados/)
  assert.doesNotMatch(componente, />Aceptar</)
})
