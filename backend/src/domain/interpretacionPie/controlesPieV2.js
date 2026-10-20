import { decimalAString6, decimalDesde } from '../../utils/decimalCompras.js'
import { MAGNITUDES_COLUMNA_PIE_V2 } from './contratoPieV2.js'
import { escalaImpresa, medioUltimoDigito } from './observacionesPieV2.js'

// Controles del pie v2: cada CONTROL declara UNA operación verificable sobre evidencia ya
// representada. SES la evalúa con aritmética decimal exacta; un control nunca aporta a la identidad
// económica. Tolerancias:
//   IGUAL_A_OBSERVACION  igualdad exacta (una repetición impresa no tiene redondeo propio)
//   SUMA_OBSERVACIONES   Σ medio último dígito de cada sumando + medio último dígito del observado
//   SUMA_COLUMNAS        Σ medio último dígito de cada celda (× |cantidad| si la magnitud es
//                        unitaria) + medio último dígito del observado
// La diferencia se registra siempre; el documento nunca se corrige.

const ROLES_OPERANDO = new Set(['COMPONENTE', 'TOTAL', 'CONTROL'])

const verificacion = (resultado, { valorCalculado = null, diferencia = null, tolerancia = null, motivo = null } = {}) => ({
  resultado,
  valorCalculado: valorCalculado == null ? null : decimalAString6(valorCalculado),
  diferencia: diferencia == null ? null : decimalAString6(diferencia),
  tolerancia: tolerancia == null ? null : decimalAString6(tolerancia),
  motivo,
})

const noEvaluable = (motivo) => verificacion('NO_EVALUABLE', { motivo })

const cerrar = ({ calculado, observado, tolerancia }) => {
  const diferencia = calculado.minus(observado).abs()
  const resultado = diferencia.isZero() ? 'EXACTA'
    : diferencia.lte(tolerancia) ? 'DENTRO_DE_TOLERANCIA' : 'FUERA_DE_TOLERANCIA'
  return verificacion(resultado, { valorCalculado: calculado, diferencia, tolerancia })
}

const operacionBienFormada = (operacion) => {
  const { tipo, objetivo, sumandos, columnas } = operacion
  const unicos = (lista) => new Set(lista).size === lista.length
  if (tipo === 'IGUAL_A_OBSERVACION') return objetivo != null && sumandos.length === 0 && columnas.length === 0
  if (tipo === 'SUMA_OBSERVACIONES') return objetivo == null && sumandos.length >= 1 && unicos(sumandos) && columnas.length === 0
  if (tipo === 'SUMA_COLUMNAS') return objetivo == null && sumandos.length === 0 && columnas.length >= 1 && unicos(columnas)
  return false
}

const operandosObservacion = (operacion) => (
  operacion.tipo === 'IGUAL_A_OBSERVACION' ? [operacion.objetivo]
    : operacion.tipo === 'SUMA_OBSERVACIONES' ? operacion.sumandos : []
)

// Suma documental de columnas confirmadas sobre los renglones con valor en esa columna.
const sumarColumnas = ({ columnas, detalle, observado }) => {
  const confirmadas = new Map((detalle.columnas ?? []).map((columna) => [columna.ordenColumna, columna]))
  let calculado = decimalDesde('0')
  let tolerancia = medioUltimoDigito(observado.escala)
  for (const ordenColumna of columnas) {
    const columna = confirmadas.get(ordenColumna)
    if (columna == null) return { incoherente: 'COLUMNA_NO_CONFIRMADA', ordenColumna }
    if (!MAGNITUDES_COLUMNA_PIE_V2.includes(columna.magnitud)) return { verificacion: noEvaluable('MAGNITUD_NO_DETERMINADA') }
    for (const renglon of detalle.renglones ?? []) {
      const celda = (renglon.celdas ?? []).find((item) => item.ordenColumna === ordenColumna)
      if (celda == null || (celda.valorNumerico == null && celda.valorImpreso == null)) continue
      if (celda.valorNumerico == null) return { verificacion: noEvaluable('CELDA_NO_NUMERICA') }
      const valor = decimalDesde(celda.valorNumerico)
      const medio = medioUltimoDigito(escalaImpresa({ valorImpreso: celda.valorImpreso, valorDecimal: celda.valorNumerico }))
      if (columna.magnitud === 'TOTAL_LINEA') {
        calculado = calculado.plus(valor)
        tolerancia = tolerancia.plus(medio)
        continue
      }
      const cantidad = columna.magnitud === 'UNITARIO_DOCUMENTAL' ? renglon.cantidadDocumental : renglon.cantidadSes
      if (cantidad == null) return { verificacion: noEvaluable('CANTIDAD_NO_DISPONIBLE') }
      const factor = decimalDesde(cantidad)
      calculado = calculado.plus(valor.times(factor))
      tolerancia = tolerancia.plus(medio.times(factor.abs()))
    }
  }
  return { verificacion: cerrar({ calculado, observado: decimalDesde(observado.valorNumerico), tolerancia }) }
}

// `porId`: Map id → observación con decisión VÁLIDA; `existentes`: todos los ids. Devuelve Map id →
// verificación de cada CONTROL. Informa por `diagnostico` las incoherencias (proposición falsa o
// mal formada) y pendientes (no evaluable con la evidencia disponible).
export const evaluarControlesPieV2 = ({ porId, existentes, detalle, anclaId, diagnostico }) => {
  const controles = [...porId.values()].filter((observacion) => observacion.decision?.rol === 'CONTROL')
  const verificaciones = new Map()
  const aristas = new Map()
  for (const control of controles) {
    const { operacion, concepto } = control.decision
    if (!operacionBienFormada(operacion)) {
      diagnostico.incoherencia('OPERACION_MAL_FORMADA', `El control ${control.id} declara una operación mal formada`, [control.id])
      verificaciones.set(control.id, noEvaluable('OPERACION_MAL_FORMADA'))
      continue
    }
    // Una repetición del total es un control de igualdad contra el ancla.
    if (concepto === 'TOTAL_COMPROBANTE' && !(operacion.tipo === 'IGUAL_A_OBSERVACION' && operacion.objetivo === anclaId)) {
      diagnostico.incoherencia('REPETICION_TOTAL_INVALIDA', `La repetición del total ${control.id} debe ser igual al total ancla`, [control.id])
      verificaciones.set(control.id, noEvaluable('REPETICION_TOTAL_INVALIDA'))
      continue
    }
    const operandos = operandosObservacion(operacion)
    // Un operando sin decisión válida ya figura como pendiente o incoherente: el control espera.
    if (operandos.some((operando) => operando !== control.id && existentes.has(operando) && !porId.has(operando))) {
      verificaciones.set(control.id, noEvaluable('OPERANDO_SIN_DECISION_VALIDA'))
      continue
    }
    let valido = true
    for (const operando of operandos) {
      const objetivo = porId.get(operando)
      if (operando === control.id) {
        diagnostico.incoherencia('AUTORREFERENCIA', `El control ${control.id} se referencia a sí mismo`, [control.id])
        valido = false
      } else if (objetivo == null) {
        diagnostico.incoherencia('OPERANDO_INEXISTENTE', `El control ${control.id} referencia una observación inexistente`, [control.id])
        valido = false
      } else if (!objetivo.material) {
        diagnostico.incoherencia('OPERANDO_SIN_IMPORTE', `El control ${control.id} referencia una observación sin importe`, [control.id, operando])
        valido = false
      } else if (!ROLES_OPERANDO.has(objetivo.decision?.rol)) {
        diagnostico.incoherencia('OPERANDO_NO_ECONOMICO', `El control ${control.id} referencia una observación informativa o pendiente`, [control.id, operando])
        valido = false
      }
    }
    if (!valido) {
      verificaciones.set(control.id, noEvaluable('OPERANDO_INVALIDO'))
      continue
    }
    aristas.set(control.id, operandos.filter((operando) => porId.get(operando).decision.rol === 'CONTROL'))
    if (operacion.tipo === 'SUMA_COLUMNAS') {
      const suma = sumarColumnas({ columnas: operacion.columnas, detalle, observado: control })
      if (suma.incoherente) {
        diagnostico.incoherencia(suma.incoherente, `El control ${control.id} suma la columna ${suma.ordenColumna}, que no está confirmada`, [control.id])
        verificaciones.set(control.id, noEvaluable(suma.incoherente))
      } else {
        verificaciones.set(control.id, suma.verificacion)
      }
      continue
    }
    const calculado = operandos.reduce((total, operando) => total.plus(decimalDesde(porId.get(operando).valorNumerico)), decimalDesde('0'))
    const tolerancia = operacion.tipo === 'IGUAL_A_OBSERVACION'
      ? decimalDesde('0')
      : operandos.reduce((total, operando) => total.plus(medioUltimoDigito(porId.get(operando).escala)), medioUltimoDigito(control.escala))
    verificaciones.set(control.id, cerrar({ calculado, observado: decimalDesde(control.valorNumerico), tolerancia }))
  }

  // Grafo de controles sin ciclos.
  const estado = new Map()
  const visitar = (id) => {
    if (estado.get(id) === 'EN_CURSO') return true
    if (estado.get(id) === 'HECHO') return false
    estado.set(id, 'EN_CURSO')
    const ciclo = (aristas.get(id) ?? []).some(visitar)
    estado.set(id, 'HECHO')
    return ciclo
  }
  for (const id of aristas.keys()) {
    if (estado.has(id)) continue
    if (visitar(id)) diagnostico.incoherencia('CICLO_DE_CONTROLES', 'Los controles del pie forman un ciclo', [id])
  }

  for (const [id, resultado] of verificaciones) {
    if (resultado.resultado === 'FUERA_DE_TOLERANCIA') {
      diagnostico.incoherencia('CONTROL_NO_CIERRA', `El control ${id} no cierra: difiere en ${resultado.diferencia} (tolerancia ${resultado.tolerancia})`, [id])
    } else if (resultado.resultado === 'NO_EVALUABLE' && ['MAGNITUD_NO_DETERMINADA', 'CELDA_NO_NUMERICA', 'CANTIDAD_NO_DISPONIBLE'].includes(resultado.motivo)) {
      diagnostico.pendiente('CONTROL_NO_EVALUABLE', `El control ${id} no puede evaluarse: ${resultado.motivo}`, [id])
    }
  }
  return verificaciones
}
