import { pieFacturaListoParaRegistrar } from './resolucionPieFacturaDocumentoComprasService.js'

// La conciliación económica es información de control: una DIFERENCIA_DOCUMENTAL no impide salir
// de Review. El tratamiento definitivo de la diferencia ocurre al registrar
// (prepararControlDiferenciaTotal / clasificarDiferenciaTotal).
export const documentoComprasListoParaRegistrar = ({ jsonSchemaVersion, datos }) => (
  jsonSchemaVersion !== 'compras_documento_v2'
  || (Array.isArray(datos?.lineas)
    && datos.lineas.every((linea) => linea.tipoLinea !== 'ARTICULO'
      || linea.resolucionEconomica != null)
    && pieFacturaListoParaRegistrar(datos))
)
