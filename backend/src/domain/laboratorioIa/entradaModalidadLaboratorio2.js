import { enriquecerEntradaCompacta2 } from './contratoCompacta2.js'
import { MODOS_RENGLON } from './modoDocumentalLaboratorio2.js'

// Laboratorio 2 — entrada de la variante EXPERIMENTAL con modalidad documental confirmada (PROMPT_8.4, familia FISCAL_MODALIDAD_1). Lógica pura (sin I/O, sin IA, sin
// economía). Principios:
//  1. La modalidad que el operador confirmó antes de consultar (UNIDAD o PACK por renglón; UNIDADES, PACKS o MIXTO en general) viaja a la IA en
//     confirmadoPorOperador.renglones[].modoFacturacion / unidadesPorPackConfirmadas, tal como en el circuito original (PROMPT_5/6). UNIDAD no lleva unidades por pack;
//     PACK lleva las del Pack Compra confirmado del artículo.
//  2. El Pack Compra sigue siendo un dato INDEPENDIENTE (packCompraConfirmadoRevision): no se mezcla con la modalidad.
//  3. Sin instrucciones contradictorias: la entrada NO lleva sugerenciasSES (la sugerencia «PRESENTACION × N» derivada del Pack Compra podría oponerse a la modalidad
//     confirmada) ni modalidadHabitualProveedor (contexto comercial anterior): la modalidad confirmada es la única señal de modalidad.

// Entrada de preparación (con confirmadoPorOperador ya resuelto por renglón) → entrada que recibe la IA. No muta la original.
export const construirEntradaConModalidadLaboratorio2 = ({ entrada, datos }) => {
  const enriquecida = enriquecerEntradaCompacta2({ entrada, datos })
  const renglones = enriquecida.confirmadoPorOperador?.renglones
  if (!Array.isArray(renglones) || renglones.length === 0) throw new Error('La entrada con modalidad exige renglones confirmados')
  for (const renglon of renglones) {
    if (!MODOS_RENGLON.includes(renglon.modoFacturacion)) throw new Error(`El renglón ${renglon.numeroLinea} no tiene una modalidad confirmada (UNIDAD o PACK)`)
    const incoherente = renglon.modoFacturacion === 'UNIDAD' ? renglon.unidadesPorPackConfirmadas != null : renglon.unidadesPorPackConfirmadas == null
    if (incoherente) throw new Error(`El renglón ${renglon.numeroLinea} tiene una modalidad y unas unidades por pack contradictorias`)
  }
  const salida = structuredClone(enriquecida)
  delete salida.sugerenciasSES
  delete salida.modalidadHabitualProveedor
  return salida
}

// Señales de modalidad presentes en una entrada: sirve para comprobar que no hay más de una fuente (o ninguna) de modalidad.
export const fuentesDeModalidad = (entrada) => {
  const fuentes = []
  const renglones = entrada?.confirmadoPorOperador?.renglones ?? []
  if (renglones.some((renglon) => renglon.modoFacturacion != null)) fuentes.push('CONFIRMADA_POR_OPERADOR')
  if (entrada?.sugerenciasSES != null) fuentes.push('SUGERENCIAS_SES')
  if (entrada?.sugerenciasSES?.modalidadHabitualProveedor != null || entrada?.modalidadHabitualProveedor != null) fuentes.push('MODALIDAD_HABITUAL_PROVEEDOR')
  return fuentes
}

const mismasUnidades = (a, b) => (a == null && b == null) || (a != null && b != null && Number(a) === Number(b))

export const CODIGO_MODALIDAD_CAMBIADA = 'MODALIDAD_CAMBIADA'
export const CODIGO_MODALIDAD_PENDIENTE = 'MODALIDAD_PENDIENTE'

// Vigencia: la interpretación se hizo con una modalidad por renglón; si hoy la confirmada es otra (o ya no hay una), deja de corresponder.
//  usados:   renglones que recibió la IA (entrada.confirmadoPorOperador.renglones).
//  actuales: Map(numeroLinea → { modoFacturacion, unidadesPorPackConfirmadas }) con la modalidad confirmada HOY (sin entradas si está pendiente).
export const motivosModalidadDesactualizada = ({ usados, actuales }) => {
  const motivos = []
  for (const usado of usados ?? []) {
    const actual = actuales.get(usado.numeroLinea)
    if (actual == null) motivos.push({ numeroLinea: usado.numeroLinea, codigo: CODIGO_MODALIDAD_PENDIENTE })
    else if (actual.modoFacturacion !== usado.modoFacturacion || !mismasUnidades(actual.unidadesPorPackConfirmadas, usado.unidadesPorPackConfirmadas)) {
      motivos.push({ numeroLinea: usado.numeroLinea, codigo: CODIGO_MODALIDAD_CAMBIADA })
    }
  }
  return motivos
}
