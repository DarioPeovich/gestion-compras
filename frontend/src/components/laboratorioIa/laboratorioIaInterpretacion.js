import { articuloEfectivo } from './laboratorioIaEstado.js'

// Laboratorio IA — Etapa 2: estado LOCAL de la interpretación integral. El matching que se envía y las
// decisiones del operador (aceptar o corregir cada valor) viven sólo en la pantalla: nada se persiste.

// Matching efectivo (documento + correcciones locales) que se envía a la IA.
export const matchingParaConsulta = (matching, correcciones) => matching.map((renglon) => ({
  numeroLinea: renglon.numeroLinea,
  articuloId: articuloEfectivo(renglon, correcciones)?.articuloId ?? null,
}))
export const firmaMatching = (lista) => JSON.stringify(lista)

// Valores por renglón que el operador acepta o corrige.
export const CAMPOS_DECISION = Object.freeze([
  ['cantidadSes', 'Cantidad SES'],
  ['precioCostoUnitarioSes', 'Costo unitario SES'],
  ['netoLinea', 'Neto'],
  ['ivaAlicuota', 'IVA %'],
  ['ivaImporte', 'IVA'],
  ['impuestoInterno', 'Imp. interno'],
  ['icl', 'ICL'],
  ['idc', 'IDC'],
])
export const ETIQUETAS_ESTADO_COMPONENTE = Object.freeze({ NO_APLICA: 'No aplica', NO_DETERMINABLE: 'No determinable' })

const PATRON_DECIMAL = /^-?\d+(\.\d+)?$/
export const normalizarDecimalOperador = (texto) => {
  const limpio = String(texto ?? '').trim().replace(',', '.')
  return PATRON_DECIMAL.test(limpio) ? limpio : null
}

const conDecision = (decisiones, numeroLinea, campo, decision) => ({
  ...decisiones,
  [numeroLinea]: { ...(decisiones[numeroLinea] ?? {}), [campo]: decision },
})

// Aceptar conserva el valor (o el estado) propuesto por la IA.
export const aceptarValor = (decisiones, renglon, campo) => conDecision(decisiones, renglon.numeroLinea, campo, {
  estado: 'ACEPTADO', valor: renglon[campo]?.valor ?? null, estadoComponente: renglon[campo]?.estado ?? null,
})

// Corregir reemplaza el valor por uno del operador (texto decimal). Un valor inválido no se registra.
export const corregirValor = (decisiones, numeroLinea, campo, texto) => {
  const valor = normalizarDecimalOperador(texto)
  return valor == null ? decisiones : conDecision(decisiones, numeroLinea, campo, { estado: 'CORREGIDO', valor, estadoComponente: 'DETERMINADO' })
}

export const descartarDecision = (decisiones, numeroLinea, campo) => ({
  ...decisiones,
  [numeroLinea]: Object.fromEntries(Object.entries(decisiones[numeroLinea] ?? {}).filter(([clave]) => clave !== campo)),
})

// Acepta los valores del renglón que el operador todavía no decidió (no pisa correcciones).
export const aceptarRenglon = (decisiones, renglon) => CAMPOS_DECISION.reduce(
  (actual, [campo]) => (actual[renglon.numeroLinea]?.[campo] != null ? actual : aceptarValor(actual, renglon, campo)),
  decisiones,
)

export const decisionDe = (decisiones, numeroLinea, campo) => decisiones?.[numeroLinea]?.[campo] ?? null

export const resumenDecisiones = (respuesta, decisiones) => {
  const resumen = { aceptados: 0, corregidos: 0, pendientes: 0 }
  for (const renglon of respuesta?.renglones ?? []) {
    for (const [campo] of CAMPOS_DECISION) {
      const decision = decisionDe(decisiones, renglon.numeroLinea, campo)
      if (decision?.estado === 'ACEPTADO') resumen.aceptados += 1
      else if (decision?.estado === 'CORREGIDO') resumen.corregidos += 1
      else resumen.pendientes += 1
    }
  }
  return resumen
}

// Resultado más grave de un conjunto de comprobaciones del verificador SES.
const GRAVEDAD = ['DISCREPANCIA', 'ADVERTENCIA', 'NO_VERIFICABLE', 'REDONDEO', 'OK']
export const peorResultado = (comprobaciones = []) => GRAVEDAD.find((resultado) => comprobaciones.some((item) => item.resultado === resultado)) ?? null
export const ETIQUETAS_RESULTADO = Object.freeze({
  OK: ['Correcto', 'success'],
  REDONDEO: ['Redondeo', 'info'],
  ADVERTENCIA: ['Advertencia', 'warning'],
  NO_VERIFICABLE: ['No verificable', 'default'],
  DISCREPANCIA: ['Discrepancia', 'danger'],
})

// Matching con el que se ejecutó una interpretación guardada (tal como figura en su entrada).
export const matchingDeEntrada = (entrada) => (entrada?.conocidoPorSes?.articulosPorRenglon ?? [])
  .map(({ numeroLinea, articuloSesId }) => ({ numeroLinea, articuloId: articuloSesId ?? null }))
