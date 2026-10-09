import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { crearConfiguracionPrecioFuncional } from '../src/components/documentos/revisionDocumentoComprasState.js'
import * as cliente from '../src/utils/descuentosComercialesAbsorbidos.js'
import * as servidor from '../../backend/src/utils/descuentosComercialesAbsorbidos.js'

const articulo = (numeroLinea, cantidad, neto) => ({
  numeroLinea,
  tipoLinea: 'ARTICULO',
  extraido: {
    cantidad,
    netoLinea: neto,
    ivaAlicuota: '21.00',
    valoresEconomicosObservados: [{ ordenColumna: 5, valorObservado: neto, valorDecimal: neto }],
  },
})
const descuento = (numeroLinea, neto) => ({
  numeroLinea,
  tipoLinea: 'CONCEPTO',
  extraido: {
    cantidad: null,
    netoLinea: neto,
    ivaAlicuota: '21.00',
    valoresEconomicosObservados: [{ ordenColumna: 5, valorObservado: neto, valorDecimal: neto }],
  },
})
const documento = () => {
  const datos = {
    schemaVersion: 'compras_documento_v2',
    estructuraColumnasEconomicas: [
      { ordenColumna: 5, encabezadoObservado: 'Precio Neto', semantica: 'NETO_LINEA' },
    ],
    lineas: [
      articulo(1, '6.000', '7376.34'), descuento(2, '-1069.56'),
      articulo(3, '36.000', '22916.16'),
    ],
  }
  return {
    ...datos,
    interpretacionDescuentosConfirmada: {
      version: 1,
      grupos: [cliente.crearGrupoDescuentos(datos, 1, [2], 'IA')],
    },
  }
}

test('el espejo del frontend produce exactamente la misma vista derivada que el backend', () => {
  const datos = documento()
  assert.deepEqual(cliente.aplicarVistaDerivadaDescuentos(datos), servidor.aplicarVistaDerivadaDescuentos(datos))
  assert.deepEqual(
    cliente.reglaPrecioCostoCanonicaDescuentos(cliente.aplicarVistaDerivadaDescuentos(datos)),
    servidor.reglaPrecioCostoCanonicaDescuentos(servidor.aplicarVistaDerivadaDescuentos(datos)),
  )
  assert.equal(cliente.huellaAgrupacionDescuentos(datos, 1, [2]), servidor.huellaAgrupacionDescuentos(datos, 1, [2]))
})

test('la vista derivada del frontend no muta, conserva renglones y deja la celda en positivo', () => {
  const datos = documento()
  const copia = structuredClone(datos)
  const vista = cliente.aplicarVistaDerivadaDescuentos(datos)
  assert.deepEqual(datos, copia)
  assert.equal(vista.datos.lineas.length, 3)
  const celda = (linea) => linea.extraido.valoresEconomicosObservados
    .find((valor) => valor.ordenColumna === vista.columna.ordenColumna)
  assert.equal(celda(vista.datos.lineas[0]).valorDecimal, '1069.560000')
  assert.equal(celda(vista.datos.lineas[2]).valorDecimal, null)
  assert.equal(vista.datos.lineas[0].extraido.netoLinea, '6306.780000')
})

test('la regla canónica es reconocida por la Forma simple de Precio de costo', () => {
  const { regla } = cliente.reglaPrecioCostoCanonicaDescuentos(
    cliente.aplicarVistaDerivadaDescuentos(documento()),
  )
  const configuracion = crearConfiguracionPrecioFuncional(regla)
  assert.equal(configuracion.reconocida, true)
  assert.equal(configuracion.tipoDescuento, 'IMPORTE')
  assert.equal(configuracion.precio.encabezado, 'Precio Neto')
  assert.equal(configuracion.precio.magnitudValor, 'TOTAL_LINEA')
  assert.equal(configuracion.descuento.encabezado, cliente.ENCABEZADO_DESCUENTO_ASOCIADO)
  assert.equal(configuracion.descuento.magnitudValor, 'TOTAL_LINEA')
})

test('sin relación la vista devuelve el mismo documento y no hay regla aplicable', () => {
  const datos = documento()
  delete datos.interpretacionDescuentosConfirmada
  const vista = cliente.aplicarVistaDerivadaDescuentos(datos)
  assert.equal(vista.datos, datos)
  assert.equal(vista.columna, null)
  assert.equal(cliente.reglaPrecioCostoCanonicaDescuentos(vista).aplicable, false)
})

test('huella obsoleta y alícuota incompatible no absorben en el frontend', () => {
  const obsoleta = documento()
  obsoleta.lineas[1].extraido.netoLinea = '-1000.00'
  assert.equal(cliente.evaluarInterpretacionDescuentos(obsoleta).absorbidos.size, 0)
  const incompatible = documento()
  incompatible.lineas[1].extraido.ivaAlicuota = '10.50'
  assert.equal(cliente.evaluarInterpretacionDescuentos(incompatible).absorbidos.size, 0)
})

test('los módulos espejo son idénticos salvo la importación', async () => {
  const [a, b] = await Promise.all([
    readFile(new URL('../src/utils/descuentosComercialesAbsorbidos.js', import.meta.url), 'utf8'),
    readFile(new URL('../../backend/src/utils/descuentosComercialesAbsorbidos.js', import.meta.url), 'utf8'),
  ])
  const sinImportacion = (texto) => texto.replace(/\r\n/g, '\n').split('\n').slice(1).join('\n')
  assert.equal(sinImportacion(a), sinImportacion(b))
})
