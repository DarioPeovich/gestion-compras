import { evaluarInterpretacionDescuentos } from '../../utils/descuentosComercialesAbsorbidos.js'

// Proyección de presentación (sin React) de la sugerencia contextual y de la interpretación ya
// confirmada. Los importes y costos que se muestran como resultado provienen siempre de las
// verificaciones y de las propuestas calculadas por SES; los valores crudos de la IA no se usan.

const lineaPorNumero = (datos, numeroLinea) => (
  (datos?.lineas ?? []).find((linea) => linea.numeroLinea === numeroLinea) ?? null
)

const descuentoVisible = (datos, numeroLinea) => {
  const linea = lineaPorNumero(datos, numeroLinea)
  return {
    numeroLinea,
    descripcion: linea?.extraido?.descripcion ?? null,
    importe: linea?.extraido?.netoLinea ?? null,
  }
}

const costoUnitarioSes = (propuestas, articuloNumeroLinea) => {
  const propuesta = (propuestas ?? []).find((actual) => actual.numeroLinea === articuloNumeroLinea)
  const precio = propuesta?.resolucionEconomica?.precioCosto
  return propuesta?.estado === 'PROPUESTA' && precio?.estado === 'PROPUESTA'
    ? precio.valorUnitarioSesPropuesto
    : null
}

// Filas del panel de revisión de una sugerencia. Para una sugerencia aplicable las asociaciones se
// proyectan desde `interpretacionDescuentos`, que es exactamente lo que se aplicará, y los netos
// derivados salen del evaluador compartido de descuentos; la verificación sólo aporta diagnósticos.
// Para un diagnóstico no aplicable se describen los grupos que SES verificó o rechazó.
export const resumirSugerencia = ({ sugerencia, datos }) => {
  const interpretacion = sugerencia?.interpretacionDescuentos
  if (interpretacion != null) {
    const evaluacion = evaluarInterpretacionDescuentos(datos, interpretacion)
    return interpretacion.grupos.map((grupo, indice) => {
      const evaluado = evaluacion.grupos[indice]
      const valido = evaluado?.valido === true
      return {
        articuloNumeroLinea: grupo.articuloNumeroLinea,
        articuloDescripcion: lineaPorNumero(datos, grupo.articuloNumeroLinea)?.extraido?.descripcion ?? null,
        descuentos: grupo.renglonesAbsorbidos.map(({ numeroLinea }) => descuentoVisible(datos, numeroLinea)),
        verificadaPorSes: valido,
        motivos: valido ? [] : [evaluado?.motivo ?? 'NO_VERIFICABLE'],
        netoDerivado: valido ? evaluado.netoDerivado : null,
        costoUnitarioSes: valido
          ? costoUnitarioSes(sugerencia.propuestasEconomicas, grupo.articuloNumeroLinea)
          : null,
      }
    })
  }
  return (sugerencia?.verificacion?.grupos ?? []).map((grupo) => ({
    articuloNumeroLinea: grupo.articuloNumeroLinea,
    articuloDescripcion: lineaPorNumero(datos, grupo.articuloNumeroLinea)?.extraido?.descripcion ?? null,
    descuentos: (grupo.renglonesAbsorbidos ?? []).map((numero) => descuentoVisible(datos, numero)),
    verificadaPorSes: grupo.valido === true,
    motivos: grupo.motivos ?? [],
    netoDerivado: null,
    costoUnitarioSes: null,
  }))
}

// Resumen de la interpretación de descuentos ya confirmada en el borrador.
export const resumirInterpretacionConfirmada = (datos) => {
  const interpretacion = datos?.interpretacionDescuentosConfirmada
  if (interpretacion == null) return null
  const evaluacion = evaluarInterpretacionDescuentos(datos)
  return {
    vigente: evaluacion.invalidos.length === 0 && evaluacion.grupos.length > 0,
    grupos: (interpretacion.grupos ?? []).map((grupo, indice) => ({
      articuloNumeroLinea: grupo.articuloNumeroLinea,
      articuloDescripcion: lineaPorNumero(datos, grupo.articuloNumeroLinea)?.extraido?.descripcion ?? null,
      origen: grupo.origen,
      descuentos: (grupo.renglonesAbsorbidos ?? []).map(({ numeroLinea }) => descuentoVisible(datos, numeroLinea)),
      valido: evaluacion.grupos[indice]?.valido === true,
      motivo: evaluacion.grupos[indice]?.motivo ?? null,
    })),
  }
}
