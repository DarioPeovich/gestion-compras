import { evaluarInterpretacionDescuentos } from '../utils/descuentosComercialesAbsorbidos.js'
import { revisionEnContingencia, totalDocumentalConfirmado } from '../utils/resultadoRevision.js'
import { pieV2ListoParaRegistrar, tienePieV2Vigente } from '../domain/interpretacionPie/salidaPieV2.js'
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
// (prepararControlDiferenciaTotal / clasificarDiferenciaTotal). Un documento enviado a
// CONTINGENCIA nunca está listo para registrar: su economía se completa en el ingreso.
// Con un pie v2 vigente, el pie listo es exactamente ese resultado verificado (con un total ancla único);
// nunca se recurre a resoluciones v1. Sin vigente rige el camino v1 (Review sin pie v2).
export const documentoComprasListoParaRegistrar = ({ jsonSchemaVersion, datos }) => (
  jsonSchemaVersion !== 'compras_documento_v2'
  || (!revisionEnContingencia(datos)
    && Array.isArray(datos?.lineas)
    && datos.lineas.every((linea) => linea.tipoLinea !== 'ARTICULO'
      || linea.resolucionEconomica != null)
    && datos.lineas.every((linea) => !conceptoRequiereResolucionEconomicaV2(
      linea,
      evaluarInterpretacionDescuentos(datos).absorbidos,
    ) || resolucionConceptoConfirmada(linea))
    && (tienePieV2Vigente(datos) ? pieV2ListoParaRegistrar(datos) : pieFacturaListoParaRegistrar(datos)))
)

// Predicado SEPARADO (nunca alias del anterior): documento V2 cuya Review el operador cerró en
// CONTINGENCIA, con tipo y proveedor resueltos, todos los artículos asociados a un artículo SES,
// los conceptos marcados NO_APLICA y el total impreso confirmado. Con eso la precarga es útil y el
// registro tiene su referencia documental; cantidades, precios y tributos se completan en ingreso.
export const documentoComprasListoParaCompletarEnIngreso = ({ jsonSchemaVersion, datos }) => (
  jsonSchemaVersion === 'compras_documento_v2'
  && revisionEnContingencia(datos)
  && datos.tipoDocumento?.estadoResolucion === 'RESUELTO'
  && typeof datos.tipoDocumento.codigoSesResuelto === 'string'
  && datos.proveedorResuelto?.estado === 'RESUELTO'
  && Number.isSafeInteger(datos.proveedorResuelto.proveedorId)
  && datos.proveedorResuelto.proveedorId > 0
  && Array.isArray(datos.lineas)
  && datos.lineas.length > 0
  && datos.lineas.every((linea) => (linea.tipoLinea === 'CONCEPTO'
    ? linea.resolucionArticulo?.estado === 'NO_APLICA'
    : linea.tipoLinea === 'ARTICULO'
      && linea.resolucionArticulo?.estado === 'RESUELTO'
      && Number.isSafeInteger(linea.resolucionArticulo.articuloId)
      && linea.resolucionArticulo.articuloId > 0))
  && totalDocumentalConfirmado(datos) !== null
)

// Revisión confirmada como lo exige el registro: tipo y proveedor resueltos, artículos asociados
// a un artículo SES y conceptos NO_APLICA. Base común de ambos predicados de salida.
export const revisionConfirmadaConLineasResueltas = (datos) => (
  datos != null && typeof datos === 'object'
  && datos.tipoDocumento?.estadoResolucion === 'RESUELTO'
  && datos.proveedorResuelto?.estado === 'RESUELTO'
  && Number.isInteger(Number(datos.proveedorResuelto?.proveedorId))
  && Number(datos.proveedorResuelto.proveedorId) > 0
  && Array.isArray(datos.lineas)
  && datos.lineas.every((linea) => {
    const resolucion = linea?.resolucionArticulo
    if (linea?.tipoLinea === 'CONCEPTO') return resolucion?.estado === 'NO_APLICA'
    return resolucion?.estado === 'RESUELTO'
      && Number.isInteger(Number(resolucion.articuloId))
      && Number(resolucion.articuloId) > 0
  })
)

// Estado de salida del documento para el listado y el ingreso.
export const estadoSalidaDocumentoCompras = ({ jsonSchemaVersion, datos }) => ({
  listoParaRegistrar: jsonSchemaVersion != null
    && revisionConfirmadaConLineasResueltas(datos)
    && documentoComprasListoParaRegistrar({ jsonSchemaVersion, datos }),
  listoParaCompletarEnIngreso: documentoComprasListoParaCompletarEnIngreso({ jsonSchemaVersion, datos }),
})
