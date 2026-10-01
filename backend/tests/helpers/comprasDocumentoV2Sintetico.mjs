import { readFile } from 'node:fs/promises'

const fixturesRoot = new URL('../fixtures/', import.meta.url)

const leer = async (nombre) => JSON.parse(await readFile(new URL(nombre, fixturesRoot), 'utf8'))

const resolucionesIniciales = (linea) => ({
  ...linea,
  resolucionArticulo: {
    estado: linea.tipoLinea === 'CONCEPTO' ? 'NO_APLICA' : 'PENDIENTE',
    articuloId: null,
    codigoSes: null,
    descripcionSes: null,
    esCombustible: null,
    origenMatch: null,
  },
})

export const crearDocumentoV2DesdeFixture = async (
  nombre = 'comprasDocumentoV1.factura.json',
) => {
  const datos = await leer(nombre)
  datos.schemaVersion = 'compras_documento_v2'
  datos.proveedorExtraido = { ...datos.proveedorExtraido, cuitObservado: null }
  datos.estructuraColumnasEconomicas = [{
    ordenColumna: 4,
    encabezadoGrupoObservado: null,
    encabezadoObservado: 'PRECIO UNITARIO',
    semantica: 'PRECIO_UNITARIO_LISTA',
    clasificacionSemantica: 'DIRECTA',
    fundamento: null,
  }]
  datos.estructuraColumnasDetalle = [
    { ordenColumna: 4, encabezadoObservado: 'PRECIO UNITARIO', semantica: 'PRECIO_UNITARIO_LISTA' },
  ]
  datos.lineas = datos.lineas.map((linea) => resolucionesIniciales({
    ...linea,
    extraido: {
      ...linea.extraido,
      importeTotalLinea: null,
      valoresEconomicosObservados: [{
        ordenColumna: 4,
        valorObservado: linea.extraido.precioUnitarioLista,
        valorDecimal: linea.extraido.precioUnitarioLista,
      }],
    },
  }))
  return datos
}

export const crearLincolnV2Sintetico = async () => {
  const datos = await crearDocumentoV2DesdeFixture()
  datos.estructuraColumnasEconomicas = [
    { ordenColumna: 4, encabezadoGrupoObservado: null, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA', clasificacionSemantica: 'DIRECTA', fundamento: null },
    { ordenColumna: 5, encabezadoGrupoObservado: null, encabezadoObservado: 'BONIF.', semantica: 'DESCUENTO_IMPORTE', clasificacionSemantica: 'DIRECTA', fundamento: null },
    { ordenColumna: 6, encabezadoGrupoObservado: null, encabezadoObservado: 'IMP INT', semantica: 'TRIBUTO_LINEA', clasificacionSemantica: 'INFERIDA_DOCUMENTO', fundamento: 'La columna concilia con el total tributario observado.' },
    { ordenColumna: 7, encabezadoGrupoObservado: null, encabezadoObservado: 'PRECIO', semantica: 'IMPORTE_TOTAL_LINEA', clasificacionSemantica: 'INFERIDA_DOCUMENTO', fundamento: 'La columna concilia con el total documental.' },
  ]
  datos.estructuraColumnasDetalle = [
    { ordenColumna: 1, encabezadoObservado: 'CÓDIGO', semantica: 'CODIGO' },
    { ordenColumna: 2, encabezadoObservado: 'CANTIDAD', semantica: 'CANTIDAD' },
    { ordenColumna: 3, encabezadoObservado: 'DESCRIPCIÓN', semantica: 'DESCRIPCION' },
    { ordenColumna: 4, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA' },
    { ordenColumna: 5, encabezadoObservado: 'BONIF.', semantica: 'DESCUENTO_IMPORTE' },
    { ordenColumna: 6, encabezadoObservado: 'IMP INT', semantica: 'TRIBUTO_LINEA' },
    { ordenColumna: 7, encabezadoObservado: 'PRECIO', semantica: 'IMPORTE_TOTAL_LINEA' },
  ]
  const ejemplos = [
    ['1.000', '13307.10', '1996.07', '946.83', '14972.51'],
    ['1.000', '12407.21', null, '426.32', '15811.26'],
    ['0.006', '19689.48', null, '354.47', '6458.21'],
  ]
  datos.lineas = ejemplos.map(([cantidad, precio, descuento, tributo, total], indice) => {
    const linea = structuredClone(datos.lineas[0])
    linea.numeroLinea = indice + 1
    linea.extraido.cantidad = cantidad
    linea.extraido.precioUnitarioLista = precio
    linea.extraido.descuentoImporte = descuento
    linea.extraido.precioUnitarioFinal = null
    linea.extraido.netoLinea = null
    linea.extraido.importeTotalLinea = total
    linea.extraido.tributosExtraidos = [{
      codigoObservado: 'IMP INT',
      descripcionObservada: null,
      baseImponible: null,
      alicuota: null,
      importe: tributo,
    }]
    linea.extraido.valoresEconomicosObservados = [
      { ordenColumna: 4, valorObservado: precio, valorDecimal: precio },
      { ordenColumna: 5, valorObservado: descuento, valorDecimal: descuento },
      { ordenColumna: 6, valorObservado: tributo, valorDecimal: tributo },
      { ordenColumna: 7, valorObservado: total, valorDecimal: total },
    ]
    return linea
  })
  return datos
}

export const crearAmbiguoV2Sintetico = async () => {
  const datos = await crearDocumentoV2DesdeFixture()
  datos.estructuraColumnasEconomicas = [{
    ordenColumna: 4,
    encabezadoGrupoObservado: null,
    encabezadoObservado: 'VALOR',
    semantica: null,
    clasificacionSemantica: 'AMBIGUA',
    fundamento: 'No es posible determinar con seguridad el significado económico de la columna.',
  }]
  datos.estructuraColumnasDetalle = [
    { ordenColumna: 4, encabezadoObservado: 'VALOR', semantica: null },
  ]
  datos.advertencias.push({
    codigo: 'SEMANTICA_ECONOMICA_AMBIGUA',
    campo: 'estructuraColumnasEconomicas[0]',
    mensaje: 'La columna VALOR conserva importes observados sin semántica segura.',
  })
  datos.lineas.forEach((linea, indice) => {
    linea.extraido.precioUnitarioLista = null
    linea.extraido.valoresEconomicosObservados = [{
      ordenColumna: 4,
      valorObservado: indice === 0 ? 'S/CARGO' : '2.000,00',
      valorDecimal: indice === 0 ? null : '2000.00',
    }]
  })
  return datos
}
