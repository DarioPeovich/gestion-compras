import {
  ENCABEZADO_DESCUENTO_ASOCIADO,
  evaluarInterpretacionDescuentos,
} from '../../utils/descuentosComercialesAbsorbidos.js'
import { construirConceptosPieFactura } from '../../utils/pieFacturaDocumentoCompras.js'
import { aplicarVistaDerivadaPie } from './documento.js'
import { InterpretacionFacturaError } from './normalizacion.js'
import { encabezadosReferenciadosPorRegla } from './perfil.js'

// Una propuesta sólo es aceptable si toda referencia concreta existe en el documento: columnas,
// renglones, agrupaciones vigentes, claves de pie y encabezados de las reglas. Vale para cualquier
// origen (DOCUMENTO, LOCAL, GLOBAL o IA).
export const referenciasInexistentesPropuesta = (propuesta, datos) => {
  const errores = []
  const ordenes = new Set((Array.isArray(datos?.estructuraColumnasDetalle) ? datos.estructuraColumnasDetalle : [])
    .map((columna) => columna?.ordenColumna))
  for (const columna of propuesta.columnasDetalle) {
    if (!ordenes.has(columna.ordenColumna)) errores.push(`columnasDetalle:${columna.ordenColumna}`)
  }
  const ordenUnidades = propuesta.resolucionCantidadDocumento?.ordenColumnaUnidadesPorPresentacion
  if (ordenUnidades != null && !ordenes.has(ordenUnidades)) errores.push(`cantidad:${ordenUnidades}`)

  const articulos = new Set((Array.isArray(datos?.lineas) ? datos.lineas : [])
    .filter((linea) => linea?.tipoLinea === 'ARTICULO')
    .map((linea) => linea.numeroLinea))
  for (const linea of propuesta.lineas) {
    if (!articulos.has(linea.numeroLinea)) errores.push(`lineas:${linea.numeroLinea}`)
  }

  const grupos = propuesta.agrupaciones?.grupos ?? []
  if (propuesta.agrupaciones !== null) {
    const evaluacion = evaluarInterpretacionDescuentos(datos, propuesta.agrupaciones)
    for (const invalido of evaluacion.invalidos) {
      errores.push(`agrupaciones:${invalido.articuloNumeroLinea ?? '-'}:${invalido.motivo}`)
    }
  }

  const observados = new Set((Array.isArray(datos?.conceptosPieObservados) ? datos.conceptosPieObservados : [])
    .map((concepto) => concepto?.orden))
  for (const concepto of propuesta.pieObservado) {
    if (!observados.has(concepto.orden)) errores.push(`pieObservado:${concepto.orden}`)
  }
  // Las claves del pie se comparan contra la vista derivada que aplica la propia propuesta.
  const vista = aplicarVistaDerivadaPie(datos, propuesta.pieObservado)
  const claves = new Set(construirConceptosPieFactura(vista).map((concepto) => concepto.claveConcepto))
  for (const resolucion of propuesta.resolucionesPie) {
    if (!claves.has(resolucion.claveConcepto)) errores.push(`resolucionesPie:${resolucion.claveConcepto}`)
  }

  const encabezados = new Set([
    ...(Array.isArray(datos?.estructuraColumnasDetalle) ? datos.estructuraColumnasDetalle : []),
    ...(Array.isArray(datos?.estructuraColumnasEconomicas) ? datos.estructuraColumnasEconomicas : []),
  ].map((columna) => columna?.encabezadoObservado).filter((encabezado) => typeof encabezado === 'string'))
  const descuentoDisponible = grupos.length > 0 || propuesta.pendientes.includes('AGRUPACIONES')
  for (const [destino, regla] of Object.entries(propuesta.reglasEconomicas)) {
    for (const encabezado of encabezadosReferenciadosPorRegla(regla)) {
      const valido = encabezado === ENCABEZADO_DESCUENTO_ASOCIADO ? descuentoDisponible : encabezados.has(encabezado)
      if (!valido) errores.push(`reglasEconomicas.${destino}:${encabezado}`)
    }
  }
  return errores
}

export const exigirReferenciasExistentes = (propuesta, datos) => {
  const errores = referenciasInexistentesPropuesta(propuesta, datos)
  if (errores.length > 0) throw new InterpretacionFacturaError('REFERENCIA_DOCUMENTO_INEXISTENTE', errores)
  return propuesta
}
