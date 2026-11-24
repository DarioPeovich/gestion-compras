import { enriquecerEntradaCompacta2 } from './contratoCompacta2.js'

// Laboratorio 2 — entrada de la variante EXPERIMENTAL sin orientación de modalidad (PROMPT_8.8, familia FISCAL_AUTONOMA_1). Lógica pura (sin I/O, sin IA, sin economía).
// Terra recibe el documento, los artículos vinculados (con su costo de referencia, que agrega la preparación) y el Pack Compra confirmado de cada artículo como dato
// independiente (packCompraConfirmadoRevision). NO recibe ninguna orientación de modalidad documental, ni general ni por renglón, explícita (UNIDADES / PACKS / MIXTO) ni derivada
// automáticamente del Pack Compra:
//  - sin sugerenciasSES (la entrada habitual sugiere «PRESENTACION × Pack Compra» en cada renglón; la orientativa, la selección del operador);
//  - sin modalidadHabitualProveedor;
//  - sin modoFacturacionGeneral, y modoFacturacion / unidadesPorPackConfirmadas en null en cada renglón (la preparación los deriva del Pack Compra para el circuito
//    habitual; acá se descartan siempre, sea cual sea la entrada de partida).
// La estructura es idéntica a la de la variante orientativa (8.7) salvo por la ausencia de sugerenciasSES.

export const CLAVES_ORIENTACION_DE_MODALIDAD = Object.freeze(['sugerenciasSES', 'modalidadHabitualProveedor', 'modoFacturacionGeneral'])

// Entrada de preparación → entrada que recibe la IA. No muta la original.
export const construirEntradaAutonomaLaboratorio2 = ({ entrada, datos }) => {
  const enriquecida = enriquecerEntradaCompacta2({ entrada, datos })
  const renglones = enriquecida.confirmadoPorOperador?.renglones
  if (!Array.isArray(renglones) || renglones.length === 0) throw new Error('La entrada autónoma exige renglones con artículo y Pack Compra confirmados')
  const confirmadoPorOperador = { ...enriquecida.confirmadoPorOperador }
  delete confirmadoPorOperador.modoFacturacionGeneral
  confirmadoPorOperador.renglones = renglones.map((renglon) => ({ ...renglon, modoFacturacion: null, unidadesPorPackConfirmadas: null }))
  const salida = { ...enriquecida, confirmadoPorOperador }
  delete salida.sugerenciasSES
  delete salida.modalidadHabitualProveedor
  return salida
}
