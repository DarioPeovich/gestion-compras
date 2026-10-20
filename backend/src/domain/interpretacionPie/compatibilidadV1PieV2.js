import { decimalAString6, decimalDesde } from '../../utils/decimalCompras.js'
import { construirConceptosPieFactura, pieFacturaListoParaRegistrar } from '../../utils/pieFacturaDocumentoCompras.js'
import { escalaImpresa, medioUltimoDigito } from './observacionesPieV2.js'

// Compatibilidad con el contrato v1 del pie (resolucionesPieFactura con claves legacy), calculada
// APARTE de la verificación v2: una interpretación v2 válida nunca se degrada ni se oculta porque
// el contrato anterior no pueda representarla. Sólo se materializa desde una v2 VERIFICADA. La
// semántica verificada de v2 es la autoridad; v1 es sólo una proyección para consumidores heredados.
//
// La correspondencia entre un concepto legacy y la interpretación v2 se usa sólo para escribir las
// resoluciones v1; no es identidad. Exige igualdad exacta de importe con un único término v2 del
// tipo compatible. Cualquier duda → materializada=false con su motivo.
//
// Las colecciones legacy (tributosGlobalesExtraidos y totalesExtraidos.tributosTotalesExtraidos) son
// proyecciones OCR PARALELAS del mismo pie. Dos casos de redundancia se aceptan sólo con prueba
// determinística (P7C-1G); cualquier otro concepto legacy con importe sin correspondencia bloquea:
//   1. Aparición paralela de un tributo v2: varias apariciones corresponden (importe exacto, candidato
//      único) a la MISMA observación tributaria verificada, cada una en una colección distinta. El pie
//      impreso tiene un único cargo de ese importe (si tuviera dos, habría dos candidatos) y la identidad
//      del total, VERIFICADA, lo cuenta una vez: la primera es el TRIBUTO_SES y las demás información
//      adicional. Dos apariciones dentro de una misma colección no son paralelas: siguen bloqueando.
//   2. Desglose de tributos por renglón: existe UN control v2 que demuestra qué representan esos
//      tributos (ver controlDeTributosLinea: CONTROL TRIBUTO SUMA_COLUMNAS, EXACTO o con una diferencia
//      que es sólo la precisión impresa de sus celdas y de su importe, cuyas celdas suman
//      exactamente su valor calculado y éste coincide con los tributos por renglón que SES registra
//      dentro de la incertidumbre exclusiva de reconstruir unitarios a seis decimales), y
//      el conjunto COMPLETO de conceptos de una colección sin ningún término v2 correspondiente (no un
//      subconjunto elegido) está documentalmente cubierto por ese control (evaluarCoberturaDocumentalPieV2).
//      Sin ese control, una suma que se acerque a los tributos del detalle NO alcanza: sigue bloqueando.

const igual = (a, b) => a != null && b != null && decimalDesde(a).equals(decimalDesde(b))
const sinImporte = (importe) => importe == null || decimalDesde(importe).isZero()
const ESTRUCTURAL_POR_CONCEPTO = Object.freeze({
  'ESTRUCTURAL:NETO_GRAVADO': 'NETO_GRAVADO',
  'ESTRUCTURAL:NETO_NO_GRAVADO': 'NETO_NO_GRAVADO',
  'ESTRUCTURAL:EXENTO': 'EXENTO',
  'ESTRUCTURAL:IVA_TOTAL': 'IVA',
})

const estructural = (claveConcepto, conceptoEstructural) => ({
  claveConcepto, conceptoEstructural, tipoResolucion: 'ESTRUCTURAL', tributoSesId: null,
})
const informativa = (claveConcepto) => ({
  claveConcepto, conceptoEstructural: null, tipoResolucion: 'INFORMACION_ADICIONAL', tributoSesId: null, tributosRolesID: null,
})
// Colección legacy de una clave posicional ("<colección>:<índice>").
const coleccionDe = (claveConcepto) => claveConcepto.slice(0, claveConcepto.lastIndexOf(':'))
const sumar = (valores) => valores.reduce((total, valor) => total.plus(decimalDesde(valor)), decimalDesde('0'))

// Cobertura DOCUMENTAL (no identidad) de un conjunto de importes legacy por el importe impreso de un
// control: la diferencia entre su suma y el importe del control no supera la incertidumbre de
// representación impresa de esos mismos importes (medio último dígito de la escala de cada importe legacy
// y del importe del control). No usa la tolerancia operativa del detalle ni ninguna acumulada por
// renglones; no cambia ni redondea importes: demuestra que el desglose impreso y el control describen el
// mismo monto dentro de su propia precisión, nunca que dos importes distintos sean iguales.
export const evaluarCoberturaDocumentalPieV2 = ({ importes, control }) => {
  const escala = (importe) => escalaImpresa({ valorImpreso: null, valorDecimal: importe })
  const diferencia = sumar(importes).minus(decimalDesde(control.valorNumerico)).abs()
  const incertidumbre = importes.reduce((total, importe) => total.plus(medioUltimoDigito(escala(importe))), medioUltimoDigito(control.escala))
  return { diferencia: decimalAString6(diferencia), incertidumbre: decimalAString6(incertidumbre), cubre: diferencia.lte(incertidumbre) }
}

// El ÚNICO control v2 que demuestra qué representan los tributos por renglón registrados, o null. Debe:
// ser una observación con importe y decisión válida; CONTROL de concepto TRIBUTO con SUMA_COLUMNAS sobre
// columnas explícitas (sin repetir) de magnitud TOTAL_LINEA; su valor calculado ser exactamente la suma
// de las celdas de esas columnas (todas numéricas) y ese valor corresponder a la suma SES registrada en
// detalle.tributosLinea. Esta última se reconstruye como cantidad × unitario SES de seis decimales: la
// única diferencia admisible es, por cada celda, cantidad × 0,0000005.
// Verificación: EXACTA, o DENTRO_DE_TOLERANCIA sólo si |valorCalculado − importe impreso del control| no
// supera la INCERTIDUMBRE DOCUMENTAL de representación impresa: el medio último dígito impreso de cada
// celda participante más el del importe impreso del control. Se recalcula acá (nunca se toma la
// tolerancia que informó v2) y no incluye la tolerancia operativa del detalle ni ninguna acumulada por
// renglones: así sólo pasa un redondeo de importes impresos, nunca una diferencia mayor.
// Sin control, o con más de uno, no hay prueba.
const controlDeTributosLinea = (materiales, detalle) => {
  const registrados = (detalle?.tributosLinea ?? []).filter(({ importe }) => !decimalDesde(importe).isZero())
  if (registrados.length === 0) return null
  const totalRegistrado = sumar(registrados.map(({ importe }) => importe))
  const magnitudes = new Map((detalle.columnas ?? []).map(({ ordenColumna, magnitud }) => [ordenColumna, magnitud]))
  const resumenCeldas = (columnas) => {
    let total = decimalDesde('0')
    let incertidumbreReconstruccion = decimalDesde('0')
    let incertidumbreImpresa = decimalDesde('0')
    for (const renglon of detalle.renglones ?? []) {
      for (const celda of renglon.celdas ?? []) {
        if (!columnas.includes(celda.ordenColumna)) continue
        if (celda.valorNumerico == null) {
          if (celda.valorImpreso != null) return null
          continue
        }
        if (renglon.cantidadSes == null) return null
        total = total.plus(decimalDesde(celda.valorNumerico))
        incertidumbreReconstruccion = incertidumbreReconstruccion
          .plus(decimalDesde(renglon.cantidadSes).abs().times('0.0000005'))
        incertidumbreImpresa = incertidumbreImpresa
          .plus(medioUltimoDigito(escalaImpresa({ valorImpreso: celda.valorImpreso, valorDecimal: celda.valorNumerico })))
      }
    }
    return { total, incertidumbreReconstruccion, incertidumbreImpresa }
  }
  const candidatos = materiales.filter(({ decision, verificacion, valorNumerico, escala }) => {
    const columnas = decision.operacion?.columnas ?? []
    if (decision.rol !== 'CONTROL' || decision.concepto !== 'TRIBUTO' || decision.operacion?.tipo !== 'SUMA_COLUMNAS') return false
    if (columnas.length === 0 || new Set(columnas).size !== columnas.length) return false
    if (!columnas.every((orden) => magnitudes.get(orden) === 'TOTAL_LINEA')) return false
    if (!['EXACTA', 'DENTRO_DE_TOLERANCIA'].includes(verificacion?.resultado) || verificacion.valorCalculado == null || valorNumerico == null) return false
    const celdas = resumenCeldas(columnas)
    if (celdas == null || !celdas.total.equals(decimalDesde(verificacion.valorCalculado))) return false
    if (celdas.total.minus(totalRegistrado).abs().gt(celdas.incertidumbreReconstruccion)) return false
    // Diferencia con lo impreso: sólo la precisión de representación impresa de celdas y control.
    const incertidumbreDocumental = celdas.incertidumbreImpresa.plus(medioUltimoDigito(escala))
    return celdas.total.minus(decimalDesde(valorNumerico)).abs().lte(incertidumbreDocumental)
  })
  return candidatos.length === 1 ? candidatos[0] : null
}

// ¿El conjunto completo de conceptos sin correspondencia de una colección es el desglose de los tributos
// por renglón, demostrado por su control v2?
const esDesgloseTributosLinea = (conceptos, control) => control != null
  && conceptos.every(({ importe }) => !decimalDesde(importe).isNegative())
  && evaluarCoberturaDocumentalPieV2({ importes: conceptos.map(({ importe }) => importe), control }).cubre

export const materializarCompatibilidadV1 = ({ documento, estadoV2, observaciones, ancla, tributosGlobales, detalle = null }) => {
  if (estadoV2 !== 'VERIFICADA') {
    return { materializada: false, resolucionesPieFactura: null, motivos: [{ codigo: 'V2_NO_VERIFICADA', claveConcepto: null, id: null }] }
  }
  const motivos = []
  const porClave = new Map()
  const materiales = observaciones.filter(({ material }) => material)
  const sumaComponentes = (concepto) => {
    const delConcepto = materiales.filter(({ decision }) => decision.rol === 'COMPONENTE' && decision.concepto === concepto)
    return delConcepto.length === 0 ? null : delConcepto.reduce((total, { valorNumerico }) => total.plus(valorNumerico), decimalDesde('0')).toString()
  }
  const reclamados = new Map()
  const sinCorrespondencia = new Map()
  const tributoPorId = new Map(tributosGlobales.map((tributo) => [tributo.id, tributo]))

  const conceptos = construirConceptosPieFactura({ ...documento, resolucionesPieFactura: [] })
  for (const concepto of conceptos) {
    const { claveConcepto, importe } = concepto
    if (claveConcepto === 'ESTRUCTURAL:TOTAL_COMPROBANTE') {
      if (igual(importe, ancla.valorNumerico)) porClave.set(claveConcepto, estructural(claveConcepto, 'TOTAL_COMPROBANTE'))
      else motivos.push({ codigo: 'TOTAL_LEGACY_DISCREPANTE', claveConcepto, id: null })
      continue
    }
    if (Object.hasOwn(ESTRUCTURAL_POR_CONCEPTO, claveConcepto)) {
      if (sinImporte(importe) || igual(importe, sumaComponentes(ESTRUCTURAL_POR_CONCEPTO[claveConcepto]))) {
        porClave.set(claveConcepto, estructural(claveConcepto, claveConcepto.slice('ESTRUCTURAL:'.length)))
      } else {
        motivos.push({ codigo: 'ESTRUCTURAL_LEGACY_NO_CORROBORADO', claveConcepto, id: null })
      }
      continue
    }
    if (sinImporte(importe)) continue
    // Concepto posicional legacy: un único término v2 con el mismo importe. Las repeticiones
    // declaradas (IGUAL_A_OBSERVACION) se identifican con su objetivo.
    const candidatos = new Set(materiales
      .filter(({ valorNumerico }) => igual(valorNumerico, importe))
      .map(({ id, decision }) => (decision.rol === 'CONTROL' && decision.operacion?.tipo === 'IGUAL_A_OBSERVACION'
        && materiales.some((otro) => otro.id === decision.operacion.objetivo && igual(otro.valorNumerico, importe))
        ? decision.operacion.objetivo : id)))
    if (candidatos.size === 0) {
      // Sin ningún término v2: puede ser parte de un desglose ya cubierto (se decide con la colección).
      const coleccion = coleccionDe(claveConcepto)
      sinCorrespondencia.set(coleccion, [...(sinCorrespondencia.get(coleccion) ?? []), concepto])
      continue
    }
    if (candidatos.size > 1) {
      motivos.push({ codigo: 'POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA', claveConcepto, id: null })
      continue
    }
    const [id] = candidatos
    const observacion = materiales.find((item) => item.id === id)
    if (observacion.decision.rol === 'COMPONENTE' && observacion.decision.concepto === 'TRIBUTO') {
      reclamados.set(id, [...(reclamados.get(id) ?? []), claveConcepto])
      continue
    }
    // Un control, un informativo o un componente estructural: en v1 no se registra como cargo.
    porClave.set(claveConcepto, informativa(claveConcepto))
  }

  // Conceptos sin correspondencia: sólo el desglose completo de los tributos por renglón, demostrado por
  // su control v2, es informativo.
  const control = controlDeTributosLinea(materiales, detalle)
  for (const lista of sinCorrespondencia.values()) {
    if (esDesgloseTributosLinea(lista, control)) {
      for (const { claveConcepto } of lista) porClave.set(claveConcepto, informativa(claveConcepto))
    } else {
      for (const { claveConcepto } of lista) motivos.push({ codigo: 'POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA', claveConcepto, id: null })
    }
  }

  // Un TRIBUTO_SES por tributo v2; sus apariciones paralelas (otra colección) son información adicional.
  for (const tributo of tributosGlobales) {
    const claves = reclamados.get(tributo.id) ?? []
    if (claves.length === 0) {
      motivos.push({ codigo: 'TRIBUTO_SIN_CONCEPTO_LEGACY', claveConcepto: null, id: tributo.id })
      continue
    }
    if (new Set(claves.map(coleccionDe)).size !== claves.length) {
      motivos.push({ codigo: 'TRIBUTO_LEGACY_DUPLICADO', claveConcepto: claves[1], id: tributo.id })
      continue
    }
    if (tributoPorId.get(tributo.id)?.estado !== 'RESUELTO') {
      for (const claveConcepto of claves) motivos.push({ codigo: 'TRIBUTO_SIN_RESOLUCION', claveConcepto, id: null })
      continue
    }
    const [principal, ...paralelas] = claves
    porClave.set(principal, {
      claveConcepto: principal, conceptoEstructural: null, tipoResolucion: 'TRIBUTO_SES',
      tributoSesId: tributo.tributoSesId, tributosRolesID: tributo.tributosRolesID,
    })
    for (const claveConcepto of paralelas) porClave.set(claveConcepto, informativa(claveConcepto))
  }

  // En el orden de los conceptos legacy.
  const resoluciones = conceptos.filter(({ claveConcepto }) => porClave.has(claveConcepto)).map(({ claveConcepto }) => porClave.get(claveConcepto))
  if (motivos.length === 0 && !pieFacturaListoParaRegistrar({ ...documento, resolucionesPieFactura: resoluciones })) {
    motivos.push({ codigo: 'V1_NO_LISTO_PARA_REGISTRAR', claveConcepto: null, id: null })
  }
  return motivos.length === 0
    ? { materializada: true, resolucionesPieFactura: resoluciones, motivos: [] }
    : { materializada: false, resolucionesPieFactura: null, motivos }
}
