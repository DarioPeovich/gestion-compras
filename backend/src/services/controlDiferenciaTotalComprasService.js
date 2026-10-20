import { tienePieV2Vigente, totalConfirmadoPieV2 } from '../domain/interpretacionPie/salidaPieV2.js'
import { decimalAString6, decimalDesde } from '../utils/decimalCompras.js'
import {
  construirConceptosPieFactura,
  pieFacturaListoParaRegistrar,
} from './resolucionPieFacturaDocumentoComprasService.js'

const CLAVE_TOTAL_COMPROBANTE = 'ESTRUCTURAL:TOTAL_COMPROBANTE'

export const CLASIFICACION_DIFERENCIA_TOTAL = Object.freeze({
  AUTOMATICA: 'AUTOMATICA',
  REQUIERE_ACEPTACION: 'REQUIERE_ACEPTACION',
  BLOQUEADA: 'BLOQUEADA',
})

export const clasificarDiferenciaTotal = ({ totalDocumental, totalCalculado }) => {
  const documental = decimalDesde(totalDocumental, 'totalDocumental')
  const calculado = decimalDesde(totalCalculado, 'totalCalculado')
  const diferencia = documental.minus(calculado).abs()
  const documentalAbsoluto = documental.abs()

  if (documentalAbsoluto.isZero()) {
    return {
      clasificacion: diferencia.isZero()
        ? CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA
        : CLASIFICACION_DIFERENCIA_TOTAL.BLOQUEADA,
      diferenciaAbsoluta: decimalAString6(diferencia),
      porcentaje: diferencia.isZero() ? '0.000000' : null,
    }
  }

  if (diferencia.lessThanOrEqualTo('0.050000')) {
    return {
      clasificacion: CLASIFICACION_DIFERENCIA_TOTAL.AUTOMATICA,
      diferenciaAbsoluta: decimalAString6(diferencia),
      porcentaje: documentalAbsoluto.isZero()
        ? '0.000000'
        : decimalAString6(diferencia.dividedBy(documentalAbsoluto).times(100)),
    }
  }

  const bloqueada = diferencia.times(100).greaterThan(documentalAbsoluto)
  return {
    clasificacion: bloqueada
      ? CLASIFICACION_DIFERENCIA_TOTAL.BLOQUEADA
      : CLASIFICACION_DIFERENCIA_TOTAL.REQUIERE_ACEPTACION,
    diferenciaAbsoluta: decimalAString6(diferencia),
    porcentaje: documentalAbsoluto.isZero()
      ? null
      : decimalAString6(diferencia.dividedBy(documentalAbsoluto).times(100)),
  }
}

// Total Final Documental confirmado en Review: con un pie v2 vigente, su ancla verificada (nunca una
// resolución v1); sin vigente, el TOTAL_COMPROBANTE canónico de las resoluciones v1.
export const obtenerTotalComprobanteConfirmado = (datos) => {
  if (tienePieV2Vigente(datos)) return totalConfirmadoPieV2(datos)
  if (!pieFacturaListoParaRegistrar(datos)) return null
  const totalCanonico = construirConceptosPieFactura(datos).find(({ claveConcepto }) => (
    claveConcepto === CLAVE_TOTAL_COMPROBANTE
  ))
  return totalCanonico == null ? null : String(totalCanonico.importe)
}
