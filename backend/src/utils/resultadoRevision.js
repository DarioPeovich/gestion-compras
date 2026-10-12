import { construirConceptosPieFactura, importeDecimalPieRepresentable } from './pieFacturaDocumentoCompras.js'

// Salida confirmada de Review (contrato general dentro de datos_json):
//
//   datos.resultadoRevision = {
//     version: 1,
//     estado: 'RESUELTO' | 'CONTINGENCIA',
//     confirmadoPorOperador: true,
//     motivosContingencia: [ ...MOTIVOS_CONTINGENCIA ],   // vacío para RESUELTO
//   }
//
// RESUELTO: interpretación completa verificada por SES; el documento puede estar listo para
// registrar. CONTINGENCIA: el operador decidió continuar en NuevoComprobante con la interpretación
// económica incompleta; Review conserva sólo decisiones seguras y el documento queda listo para
// completar en ingreso, nunca listo para registrar. Lo escribe únicamente la confirmación del
// backend; documentos anteriores a este contrato no lo tienen y conservan su comportamiento.

export const ESTADOS_RESULTADO_REVISION = Object.freeze({
  RESUELTO: 'RESUELTO',
  CONTINGENCIA: 'CONTINGENCIA',
})

export const MOTIVOS_CONTINGENCIA = Object.freeze([
  'IA_NO_HABILITADA',
  'IA_NO_DISPONIBLE',
  'IA_PARCIAL',
  'IA_NO_APLICABLE',
  'DECISION_OPERADOR',
])

const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const clavesExactas = (valor, claves) => objetoPlano(valor)
  && Object.keys(valor).sort().join(',') === [...claves].sort().join(',')

export const resultadoRevisionValido = (resultado) => clavesExactas(
  resultado, ['confirmadoPorOperador', 'estado', 'motivosContingencia', 'version'],
)
  && resultado.version === 1
  && resultado.confirmadoPorOperador === true
  && Array.isArray(resultado.motivosContingencia)
  && resultado.motivosContingencia.every((motivo) => MOTIVOS_CONTINGENCIA.includes(motivo))
  && new Set(resultado.motivosContingencia).size === resultado.motivosContingencia.length
  && (resultado.estado === ESTADOS_RESULTADO_REVISION.RESUELTO
    ? resultado.motivosContingencia.length === 0
    : resultado.estado === ESTADOS_RESULTADO_REVISION.CONTINGENCIA && resultado.motivosContingencia.length > 0)

export const crearResultadoRevision = (estado, motivosContingencia = []) => ({
  version: 1,
  estado,
  confirmadoPorOperador: true,
  motivosContingencia: [...motivosContingencia],
})

export const revisionEnContingencia = (datos) => (
  datos?.resultadoRevision?.estado === ESTADOS_RESULTADO_REVISION.CONTINGENCIA
  && datos.resultadoRevision.confirmadoPorOperador === true
)

// Total impreso del comprobante confirmado por el operador como concepto estructural canónico.
// Es la referencia documental del control de diferencia; no exige el resto del pie resuelto.
export const totalDocumentalConfirmado = (datos) => {
  const total = construirConceptosPieFactura(datos)
    .find((concepto) => concepto.claveConcepto === 'ESTRUCTURAL:TOTAL_COMPROBANTE')
  const resolucion = total?.resolucion
  const resolucionesTotal = (Array.isArray(datos?.resolucionesPieFactura) ? datos.resolucionesPieFactura : [])
    .filter((actual) => actual?.conceptoEstructural === 'TOTAL_COMPROBANTE')
  return total != null
    && importeDecimalPieRepresentable(total.importe)
    && resolucion?.tipoResolucion === 'ESTRUCTURAL'
    && resolucion.conceptoEstructural === 'TOTAL_COMPROBANTE'
    && resolucion.tributoSesId === null
    && resolucionesTotal.length === 1
    ? String(total.importe)
    : null
}
