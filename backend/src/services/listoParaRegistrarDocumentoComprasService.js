import { evaluarInterpretacionDescuentos } from '../utils/descuentosComercialesAbsorbidos.js'
import { pieFacturaListoParaRegistrar } from './resolucionPieFacturaDocumentoComprasService.js'
import {
  conceptoRequiereResolucionEconomicaV2,
} from './resolucionEconomicaRevisionDocumentoComprasService.js'

const resolucionConceptoConfirmada = (linea) => {
  const resolucion = linea?.resolucionEconomica
  return resolucion?.precioCosto?.estado === 'CONFIRMADA'
    && typeof resolucion.precioCosto.valorUnitarioSesConfirmado === 'string'
    && resolucion.ajustePrecisionNeto?.estado === 'CONFIRMADA'
    && typeof resolucion.ajustePrecisionNeto.valorConfirmado === 'string'
    && resolucion.iva?.estado === 'CONFIRMADA'
    && typeof resolucion.iva.alicuotaConfirmada === 'string'
    && Number.isSafeInteger(resolucion.iva.ivaTipoIdConfirmado)
    && resolucion.iva.ivaTipoIdConfirmado > 0
}

// La conciliación económica es información de control: una DIFERENCIA_DOCUMENTAL no impide salir
// de Review. El tratamiento definitivo de la diferencia ocurre al registrar
// (prepararControlDiferenciaTotal / clasificarDiferenciaTotal).
export const documentoComprasListoParaRegistrar = ({ jsonSchemaVersion, datos }) => (
  jsonSchemaVersion !== 'compras_documento_v2'
  || (Array.isArray(datos?.lineas)
    && datos.lineas.every((linea) => linea.tipoLinea !== 'ARTICULO'
      || linea.resolucionEconomica != null)
    && datos.lineas.every((linea) => !conceptoRequiereResolucionEconomicaV2(
      linea,
      evaluarInterpretacionDescuentos(datos).absorbidos,
    ) || resolucionConceptoConfirmada(linea))
    && pieFacturaListoParaRegistrar(datos))
)
