import { ESQUEMA_RESPUESTA_INTEGRAL_5, VERSION_RESPUESTA_INTEGRAL_5 } from '../../scripts/experimentos/contratoIntegral5LaboratorioIa.js'

// Laboratorio IA — INTEGRAL_5: factura SINTÉTICA de tres renglones genéricos y una respuesta con fórmulas y condiciones que son
// FIXTURES TÉCNICOS. Sirven para probar las conexiones (origen PRESENTACION_CONFIRMADA, selección, conversión y criterios);
// no demuestran ninguna capacidad de la IA ni éxito económico alguno y no corresponden a ninguna factura ni proveedor reales.

const ref = (datos = {}) => ({ numeroLinea: null, ordenColumna: null, claveConcepto: null, ordenAparicion: null, campoMaestro: null, campoPresentacion: null, componente: null, ordenDescuento: null, textoImpreso: null, ...datos })
export const operando = (identificador, origen, datos, magnitud, valor) => ({ identificador, origen, referencia: ref(datos), magnitud, valor, unidad: null, descripcion: 'sintético' })
export const dato = (identificador, origen, datos, tipo) => ({ identificador, origen, referencia: ref(datos), tipo, descripcion: 'sintético' })
export const columna = (identificador, ordenColumna, numeroLinea, valor, magnitud = 'OTRA') => operando(identificador, 'COLUMNA_DOCUMENTAL', { numeroLinea, ordenColumna }, magnitud, valor)
export const presentacion = (identificador, valor) => operando(identificador, 'PRESENTACION_CONFIRMADA', { campoPresentacion: 'unidadesPorPackConfirmadas' }, 'UNIDADES_POR_BULTO', valor)
export const modo = dato('m', 'PRESENTACION_CONFIRMADA', { campoPresentacion: 'modoFacturacion' }, 'TEXTO')
export const unidades = dato('u', 'PRESENTACION_CONFIRMADA', { campoPresentacion: 'unidadesPorPackConfirmadas' }, 'NUMERO')
export const derivacion = (componente, formula, operandos, condicionJs, datosCondicion, tipo = 'FORMULA') => ({
  componente, ordenDescuento: null, tipo, formula, operandos, condiciones: [], reutilizacion: 'POTENCIALMENTE_REUTILIZABLE', motivo: 'sintético',
  condicionJs, datosCondicion, explicacionCondicionJs: 'sintético',
})

// Renglón: [numeroLinea, modo, unidades por pack confirmadas, cantidad impresa, precio impreso, total impreso, PackVenta]
export const FILAS = [[1, 'PACK', 6, '2', '60.00', '120.00', null], [2, 'PACK', 12, '1', '144.00', '144.00', '6'], [3, 'UNIDAD', null, '5', '3.50', '17.50', '1']]
const COLUMNAS = ['CODIGO', 'CANTIDAD', 'DESCRIPCION', 'PRECIO', 'TOTAL']

export const entradaSintetica = (filas = FILAS) => ({
  version: 'LABORATORIO_IA_ENTRADA_2',
  observadoEnDocumento: {
    comprobante: {},
    columnas: COLUMNAS.map((encabezadoImpreso, i) => ({ ordenColumna: i + 1, encabezadoImpreso })),
    renglones: filas.map(([numeroLinea, , , cantidad, precio, total]) => ({
      numeroLinea, codigoImpreso: `A${numeroLinea}`, descripcionImpresa: `ARTICULO SINTETICO ${numeroLinea}`, cantidadImpresa: cantidad, unidadImpresa: null,
      celdas: [`A${numeroLinea}`, cantidad, `ARTICULO SINTETICO ${numeroLinea}`, precio, total].map((valorImpreso, i) => ({ ordenColumna: i + 1, valorImpreso, valorNumerico: i === 0 || i === 2 ? null : valorImpreso })),
    })),
    pie: { totales: { netoGravado: '281.50', netoNoGravado: null, exento: null, iva: '59.12', total: '340.62' }, iva: [{ alicuota: '21', baseImponible: '281.50', importe: '59.12' }], conceptos: [], apariciones: [] },
  },
  conocidoPorSes: { articulosPorRenglon: filas.map(([numeroLinea, , , , , , packVenta]) => ({
    numeroLinea, articuloSesId: 100 + numeroLinea, origenAsociacion: 'CORRECCION_OPERADOR',
    maestro: { procedencia: 'MAESTRO_SES', disponible: true, descripcion: `ART ${numeroLinea}`, alicuotaIva: '21', unidadesPorPackVenta: packVenta, unidadesPorPackCompra: '99', relacionConProveedor: false, codigoProveedorEnMaestro: null },
  })) },
  confirmadoPorOperador: { origen: 'PANTALLA_MATCHING_INTEGRAL_5', documentoId: 'doc-sintetico', renglones: filas.map(([numeroLinea, modoFacturacion, unidadesPorPackConfirmadas]) => ({
    numeroLinea, articuloSesId: 100 + numeroLinea, modoFacturacion, unidadesPorPackConfirmadas,
  })) },
})

// Una instancia que usa todos los campos del esquema (arreglos de un elemento, primer valor de cada enumerado).
export const instanciar = (esquema) => {
  if (esquema.enum) return esquema.enum[0]
  const tipos = [].concat(esquema.type)
  if (tipos.includes('object')) return Object.fromEntries(Object.entries(esquema.properties).map(([clave, hijo]) => [clave, instanciar(hijo)]))
  if (tipos.includes('array')) return [instanciar(esquema.items)]
  if (tipos.includes('integer')) return 1
  if (tipos.includes('boolean')) return true
  return esquema.pattern ? '1' : 'x'
}
export const componente = (valor) => ({ estado: 'DETERMINADO', valor, calculo: 'sintético' })

// Las mismas fórmulas y condiciones para cualquier presentación: la presentación se lee del dato confirmado.
export const derivacionesDe = ([numeroLinea, modoFila, packs, cantidad, precio, total]) => {
  const q = columna('q', 2, numeroLinea, cantidad, 'CANTIDAD_DOCUMENTAL')
  const p = columna('p', 4, numeroLinea, precio, 'POR_BULTO')
  const porPack = modoFila === 'PACK'
  return [
    porPack
      ? derivacion('cantidadFisica', 'q * u', [q, presentacion('u', String(packs))], "m === 'PACK' && u !== null && u > 0", [modo, unidades])
      : derivacion('cantidadFisica', 'q', [q], "m === 'UNIDAD'", [modo]),
    porPack
      ? derivacion('costoUnitarioFisico', 'p / u', [p, presentacion('u', String(packs))], "m === 'PACK' && u !== null && u > 0", [modo, unidades])
      : derivacion('costoUnitarioFisico', 'p', [p], "m === 'UNIDAD'", [modo]),
    derivacion('netoLinea', 't', [columna('t', 5, numeroLinea, total, 'TOTAL_LINEA')], 't !== null', [dato('t', 'COLUMNA_DOCUMENTAL', { ordenColumna: 5 }, 'NUMERO')], 'VALOR_DOCUMENTAL'),
  ]
}

export const respuestaSintetica = (ajustar, filas = FILAS) => {
  const respuesta = instanciar(ESQUEMA_RESPUESTA_INTEGRAL_5)
  const plantilla = respuesta.renglones[0]
  respuesta.version = VERSION_RESPUESTA_INTEGRAL_5
  respuesta.renglones = filas.map((fila) => {
    const [numeroLinea, modoFila, packs, cantidad, precio, total] = fila
    const fisica = modoFila === 'PACK' ? String(Number(cantidad) * packs) : cantidad
    const costo = modoFila === 'PACK' ? String(Number(precio) / packs) : precio
    return { ...structuredClone(plantilla), numeroLinea, articuloSesId: 100 + numeroLinea, descuentos: [], cantidadFisica: componente(fisica), costoUnitarioFisico: componente(costo), netoLinea: componente(total), derivaciones: derivacionesDe(fila) }
  })
  respuesta.pie = { ...respuesta.pie, conceptos: [], apariciones: [], informacionAdicional: [], derivaciones: [] }
  ajustar?.(respuesta)
  return respuesta
}
