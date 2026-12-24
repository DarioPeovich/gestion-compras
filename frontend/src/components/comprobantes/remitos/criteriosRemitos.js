import { criteriosIniciales, formatearNumero } from '../listado/listadoComprobantes.js'

export const COLUMNAS_REMITOS = Object.freeze([
  { orden: 'emision', etiqueta: 'Emisión' },
  { orden: 'numero', etiqueta: 'Número' },
  { orden: 'proveedor', etiqueta: 'Proveedor' },
])

export const numeroRemito = ({ punto_venta: puntoVenta, numero_remito: numero }) => formatearNumero(puntoVenta, numero)

// Criterios propios de la pestaña, con las mismas reglas que los de comprobantes: en memoria y para el mismo usuario y empresa.
let recordado = null
export const recordarCriteriosRemitos = (clave, criterios) => { recordado = { clave, criterios } }
export const criteriosRemitosRecordados = (clave, ahora = new Date()) => (
  recordado?.clave === clave ? recordado.criterios : criteriosIniciales(ahora)
)
