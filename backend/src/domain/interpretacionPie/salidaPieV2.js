import { importeDecimalPieRepresentable } from '../../utils/pieFacturaDocumentoCompras.js'
import { validarInterpretacionPieV2Persistida } from './persistenciaPieV2.js'

// Salida de un pie v2 CONFIRMADO hacia la registración (dominio puro). Un documento con un vigente v2 se
// lee exclusivamente desde ese resultado verificado: nunca desde resoluciones v1 (resolucionesPieFactura),
// claves posicionales legacy ni la compatibilidad v1 del resultado, que es sólo informativa.

// ¿El documento tiene un pie v2 vigente? Decide el camino aunque el bloque sea inválido: un vigente
// inválido no "cae" a v1, simplemente no es registrable.
export const tienePieV2Vigente = (datos) => datos?.interpretacionPieV2?.vigente != null

// Resultado verificado del vigente, sólo si el bloque persistido es válido (o null).
export const resultadoPieV2Vigente = (datos) => {
  if (!tienePieV2Vigente(datos)) return null
  return validarInterpretacionPieV2Persistida(datos.interpretacionPieV2).valida ? datos.interpretacionPieV2.vigente.resultado : null
}

// Total Final Documental confirmado: el importe de la única observación decidida como TOTAL (el ancla).
export const totalConfirmadoPieV2 = (datos) => {
  const resultado = resultadoPieV2Vigente(datos)
  if (resultado == null) return null
  const anclas = resultado.observaciones
    .filter(({ material, decision, decisionValida }) => material && decisionValida === true && decision?.rol === 'TOTAL')
  return anclas.length === 1 && importeDecimalPieRepresentable(anclas[0].valorNumerico) ? anclas[0].valorNumerico : null
}

export const pieV2ListoParaRegistrar = (datos) => totalConfirmadoPieV2(datos) !== null

// Tributos globales del pie resueltos a su par local (tributo y rol de la empresa).
export const tributosResueltosPieV2 = (resultado) => (resultado?.tributosGlobales ?? [])
  .filter(({ estado }) => estado === 'RESUELTO')
  .map(({ id, tributoSesId, tributosRolesID }) => ({ id, tributoSesId, tributosRolesID }))
