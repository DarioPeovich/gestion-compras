import { decimalDesde } from '../../utils/decimalCompras.js'
import { VERSIONES_PIE_SEPARADO, VERSION_RESPUESTA_LABORATORIO_IA_ANTERIOR } from './contratoInterpretacionIntegral.js'

// Laboratorio IA — lectura versionada del pie fiscal interpretado (pura, sin I/O). Lleva las dos
// versiones del contrato de respuesta a UNA misma estructura de lectura para el verificador:
//   conceptos           identidad fiscal, por claveConcepto (la del OCR);
//   apariciones         líneas observadas del pie, por orden, que pueden REPRESENTAR un concepto;
//   informacionAdicional leyendas del PDF sin orden ni importe;
//   noResueltos         ítems de una respuesta anterior cuya referencia no se pudo demostrar.
//
// INTEGRAL_2 e INTEGRAL_3 (mismo pie) se leen tal cual. INTEGRAL_1 usaba una sola colección identificada por `orden`, ambigua entre
// aparición y concepto: sólo se la lee por evidencia exacta, nunca por posición. Un ítem queda vinculado
// únicamente si (a) su orden y su importe coinciden con los de una aparición, o (b) su etiqueta y su
// importe coinciden con los de una única aparición, o (c) con los de un único concepto del OCR. Si no hay
// evidencia suficiente o hay más de una opción, el ítem es «no resuelto»: no se inventa la asociación.
// La respuesta original nunca se modifica; la lectura sólo describe cómo la interpretó este verificador.

export const ADAPTADOR_PIE_RESPUESTA_ANTERIOR = 'LECTURA_PIE_INTEGRAL_1'
export const CRITERIO_ADAPTADOR_PIE = 'Respuesta del contrato anterior: cada ítem se vinculó sólo por evidencia exacta (orden e importe de una aparición, '
  + 'o etiqueta e importe de una única aparición o de un único concepto); lo que no se pudo demostrar quedó sin resolver. '
  + 'El tratamiento se dedujo de la clasificación y de distribuidoEnRenglones.'

const D = (valor) => decimalDesde(valor)
const igualesImporte = (a, b) => a != null && b != null && D(a).eq(D(b))

// Etiqueta normalizada para comparar: minúsculas, espacios colapsados y sin los dos puntos finales.
export const normalizarEtiqueta = (etiqueta) => (etiqueta == null
  ? null
  : String(etiqueta).replace(/\s+/g, ' ').trim().replace(/:$/, '').trim().toLowerCase())

// Formas con las que la IA puede nombrar un concepto del OCR: su descripción, su código o ambos.
export const etiquetasDeConcepto = (concepto) => {
  const descripcion = normalizarEtiqueta(concepto.descripcionImpresa)
  const codigo = normalizarEtiqueta(concepto.codigoImpreso)
  return [descripcion, codigo, descripcion && codigo ? `${codigo} — ${descripcion}` : null].filter((item) => item != null)
}

const ESTRUCTURALES_RESUMEN = new Set(['TOTAL', 'SUBTOTAL_NETO'])
const ESTRUCTURALES_RENGLONES = new Set(['NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO', 'IVA'])

const tratamientoAnterior = (clasificacion, distribuidoEnRenglones) => {
  if (distribuidoEnRenglones) return 'DISTRIBUIDO_EN_RENGLONES'
  if (ESTRUCTURALES_RESUMEN.has(clasificacion)) return 'RESUMEN_DE_CONCEPTOS'
  if (ESTRUCTURALES_RENGLONES.has(clasificacion)) return 'DISTRIBUIDO_EN_RENGLONES'
  if (clasificacion === 'INFORMATIVO' || clasificacion === 'NO_DETERMINABLE') return 'INFORMATIVO'
  return 'CARGO_INDEPENDIENTE'
}

const leerRespuestaAnterior = (entrada, respuesta) => {
  const { apariciones: aparicionesOcr, conceptos: conceptosOcr } = entrada.observadoEnDocumento.pie
  const lectura = { conceptos: [], apariciones: [], informacionAdicional: [], noResueltos: [], vinculos: [] }
  for (const item of respuesta.pie.conceptos) {
    const etiqueta = normalizarEtiqueta(item.etiquetaImpresa)
    const base = {
      etiquetaImpresa: item.etiquetaImpresa,
      importe: item.importe,
      clasificacion: item.clasificacion,
      tratamiento: tratamientoAnterior(item.clasificacion, item.distribuidoEnRenglones),
      resumeConceptos: [],
      explicacion: item.explicacion,
    }
    const registrar = (vinculo, referencia, criterio) => lectura.vinculos.push({ ordenRespuesta: item.orden, etiquetaImpresa: item.etiquetaImpresa, importe: item.importe, vinculo, referencia, criterio })
    const noResuelto = (motivo) => {
      lectura.noResueltos.push({ ordenRespuesta: item.orden, etiquetaImpresa: item.etiquetaImpresa, importe: item.importe, clasificacion: base.clasificacion, tratamiento: base.tratamiento, motivo })
      registrar('SIN_VINCULO', null, motivo)
    }

    const mismoOrden = aparicionesOcr.find((aparicion) => aparicion.orden === item.orden)
    if (item.importe == null) {
      if (mismoOrden != null && mismoOrden.valorNumerico == null && (etiqueta == null || normalizarEtiqueta(mismoOrden.etiquetaImpresa) === etiqueta)) {
        lectura.apariciones.push({ orden: mismoOrden.orden, claveConcepto: null, ...base })
        registrar('APARICION', mismoOrden.orden, 'orden y ausencia de importe coinciden con la aparición')
      } else if (item.clasificacion === 'INFORMATIVO' && item.etiquetaImpresa != null) {
        lectura.informacionAdicional.push({ texto: item.etiquetaImpresa, explicacion: item.explicacion })
        registrar('INFORMACION_ADICIONAL', null, 'leyenda sin importe ni aparición equivalente en el OCR')
      } else {
        noResuelto('el ítem no tiene importe ni una aparición equivalente en el OCR')
      }
      continue
    }

    if (mismoOrden != null && igualesImporte(mismoOrden.valorNumerico, item.importe)) {
      lectura.apariciones.push({ orden: mismoOrden.orden, claveConcepto: null, ...base })
      registrar('APARICION', mismoOrden.orden, 'orden e importe coinciden con la aparición')
      continue
    }
    const porEtiqueta = etiqueta == null ? [] : aparicionesOcr.filter((aparicion) => normalizarEtiqueta(aparicion.etiquetaImpresa) === etiqueta && igualesImporte(aparicion.valorNumerico, item.importe))
    const porConcepto = etiqueta == null ? [] : conceptosOcr.filter((concepto) => etiquetasDeConcepto(concepto).includes(etiqueta) && igualesImporte(concepto.importe, item.importe))
    if (porEtiqueta.length + porConcepto.length === 1) {
      if (porEtiqueta.length === 1) {
        lectura.apariciones.push({ orden: porEtiqueta[0].orden, claveConcepto: null, ...base })
        registrar('APARICION', porEtiqueta[0].orden, 'etiqueta e importe coinciden con una única aparición')
      } else {
        lectura.conceptos.push({ claveConcepto: porConcepto[0].claveConcepto, ...base, alicuotaIva: item.alicuotaIva })
        registrar('CONCEPTO', porConcepto[0].claveConcepto, 'etiqueta e importe coinciden con un único concepto')
      }
      continue
    }
    noResuelto(porEtiqueta.length + porConcepto.length > 1
      ? 'etiqueta e importe coinciden con más de una aparición o concepto del OCR'
      : `el orden ${item.orden} y la etiqueta no coinciden con el importe de ninguna aparición ni concepto del OCR`)
  }
  return lectura
}

const leerRespuestaVigente = (respuesta) => ({
  conceptos: respuesta.pie.conceptos.map((concepto) => ({ ...concepto })),
  apariciones: respuesta.pie.apariciones.map((aparicion) => ({ ...aparicion })),
  informacionAdicional: respuesta.pie.informacionAdicional.map((item) => ({ ...item })),
  noResueltos: [],
  vinculos: [],
})

// Devuelve la lectura del pie y su procedencia. Una versión desconocida se lee como respuesta sin pie
// interpretable (el verificador lo informa; en la práctica la valida el esquema antes de llegar aquí).
export const leerPieFiscal = ({ entrada, respuesta }) => {
  if (respuesta.version === VERSION_RESPUESTA_LABORATORIO_IA_ANTERIOR) {
    return {
      contrato: respuesta.version,
      compatibilidad: { adaptador: ADAPTADOR_PIE_RESPUESTA_ANTERIOR, criterio: CRITERIO_ADAPTADOR_PIE },
      ...leerRespuestaAnterior(entrada, respuesta),
    }
  }
  if (VERSIONES_PIE_SEPARADO.includes(respuesta.version)) {
    return { contrato: respuesta.version, compatibilidad: null, ...leerRespuestaVigente(respuesta) }
  }
  return { contrato: respuesta.version ?? null, compatibilidad: null, conceptos: [], apariciones: [], informacionAdicional: [], noResueltos: [], vinculos: [] }
}
