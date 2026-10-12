import { validarYNormalizarPropuesta } from '../domain/interpretacionFactura/propuesta.js'
import { evaluarInterpretacionDescuentos } from '../utils/descuentosComercialesAbsorbidos.js'
import {
  resolucionCantidadLineaConfirmada,
  resolucionEconomicaLineaConfirmada,
} from '../utils/documentoComprasValidator.js'
import { documentoComprasListoParaRegistrar } from './listoParaRegistrarDocumentoComprasService.js'
import {
  componerReglasEconomicas,
  leerReglasEconomicasDocumentales,
} from './resolucionEconomicaRevisionDocumentoComprasService.js'

// Adaptador de la "interpretación confirmada del mismo documento" para el resolvedor de
// interpretación de Factura. Usa sólo contratos autoritativos existentes y no infiere
// "confirmado" por la presencia de una regla documental. No escribe nada.
//
// Un documento V2 se considera confirmado sólo si la revisión persistida lo está conforme a los
// contratos actuales (los mismos predicados que valida el documento persistido):
//   - tipo resuelto y proveedor resuelto con ID válido;
//   - cada ARTICULO con artículo RESUELTO e ID válido, Cantidad SES confirmada con valor válido y
//     resolución económica confirmada completa (precio de costo con valor unitario SES, ajuste de
//     precisión y tributos del destino que corresponda);
//   - cada CONCEPTO con resolución de artículo NO_APLICA y, si tiene resolución económica, completa
//     (precio, ajuste e IVA confirmados);
//   - asociaciones de descuentos vigentes;
//   - `documentoComprasListoParaRegistrar`: conceptos que la requieren resueltos y pie listo.
// Las reglas efectivas se componen como en Review: reglas del proveedor (inyectadas) + capas
// documentales del propio documento, por lo que también funciona cuando la regla vigente proviene
// del proveedor y el documento no guarda una regla propia.
//
// leerReglasProveedor({ proveedorId }) -> reglas activas del proveedor (obligatoria; en producción,
// leerReglasEconomicasActivas con el Prisma de la empresa).
const JSON_SCHEMA_V2 = 'compras_documento_v2'
const idPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

const lineaConfirmada = (linea) => {
  if (linea?.tipoLinea === 'ARTICULO') {
    return linea.resolucionArticulo?.estado === 'RESUELTO'
      && idPositivo(linea.resolucionArticulo.articuloId)
      && resolucionCantidadLineaConfirmada(linea.resolucionCantidad)
      && resolucionEconomicaLineaConfirmada(linea)
  }
  if (linea?.tipoLinea === 'CONCEPTO') {
    return linea.resolucionArticulo?.estado === 'NO_APLICA'
      && (linea.resolucionEconomica == null || resolucionEconomicaLineaConfirmada(linea))
  }
  return false
}

export const documentoConfirmadoParaInterpretacion = (datos) => (
  datos?.schemaVersion === JSON_SCHEMA_V2
  && datos.tipoDocumento?.estadoResolucion === 'RESUELTO'
  && datos.proveedorResuelto?.estado === 'RESUELTO'
  && idPositivo(datos.proveedorResuelto.proveedorId)
  && Array.isArray(datos.lineas)
  && datos.lineas.length > 0
  && datos.lineas.every(lineaConfirmada)
  && evaluarInterpretacionDescuentos(datos).invalidos.length === 0
  // Una agrupación con procedencia PERFIL es una propuesta, nunca una decisión confirmada.
  && !(datos.interpretacionDescuentosConfirmada?.grupos ?? []).some((grupo) => grupo.origen === 'PERFIL')
  && documentoComprasListoParaRegistrar({ jsonSchemaVersion: JSON_SCHEMA_V2, datos })
)

const columnasConfirmadas = (datos) => (datos.interpretacionColumnasDetalleConfirmada?.columnas
  ?? (datos.estructuraColumnasDetalle ?? [])
    .filter((columna) => typeof columna.semantica === 'string')
    .map((columna) => ({ ordenColumna: columna.ordenColumna, semantica: columna.semantica })))

export const crearFuenteInterpretacionDocumentoConfirmado = ({ leerReglasProveedor } = {}) => {
  if (typeof leerReglasProveedor !== 'function') {
    throw new TypeError('La fuente del documento confirmado requiere leerReglasProveedor')
  }
  return {
    obtener: async ({ datos }) => {
      if (!documentoConfirmadoParaInterpretacion(datos)) return null
      const proveedorId = datos.proveedorResuelto.proveedorId
      const reglasProveedor = await leerReglasProveedor({ proveedorId })
      const reglasEconomicas = componerReglasEconomicas(
        reglasProveedor ?? {},
        leerReglasEconomicasDocumentales(datos, proveedorId),
      )
      return validarYNormalizarPropuesta({
        version: 1,
        categoria: 'FACTURA',
        origen: 'DOCUMENTO',
        confirmada: false,
        columnasDetalle: structuredClone(columnasConfirmadas(datos)),
        resolucionCantidadDocumento: structuredClone(datos.resolucionCantidadDocumento ?? null),
        reglasEconomicas,
        lineas: datos.lineas
          .filter((linea) => linea.tipoLinea === 'ARTICULO')
          .map((linea) => ({
            numeroLinea: linea.numeroLinea,
            cantidadSes: linea.resolucionCantidad.cantidadSesConfirmada,
            presentacion: linea.resolucionPresentacion == null ? null : {
              unidadesPorPresentacion: linea.resolucionPresentacion.unidadesPorPresentacion,
              packVenta: linea.resolucionPresentacion.packVenta,
              origen: linea.resolucionPresentacion.origen,
            },
          })),
        agrupaciones: structuredClone(datos.interpretacionDescuentosConfirmada ?? null),
        resolucionesPie: structuredClone(datos.resolucionesPieFactura ?? []),
        // El documento confirmado ya persiste la interpretación de su pie.
        pieObservado: [],
        pendientes: [],
        advertencias: [],
        bloqueos: [],
      })
    },
  }
}
