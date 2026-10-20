import { residuoPieV2 } from './propuestaIAPieV2.js'

// Evidencia para la IA del pie v2 (P7B-2). Pura, determinística y sin mutar sus argumentos. Se
// construye DESDE CERO con una lista blanca explícita a partir de la entrada de P2 y del resultado de
// P1 sin IA: nunca se serializa la entrada para después quitarle campos.
//
// Contiene sólo:
//   observaciones          id, orden, etiqueta e importe impresos, si tiene importe
//   detalle                columnas (orden, encabezado, magnitud), renglones (cantidades y celdas
//                          numéricas), neto, IVA y tributos de línea de SES, tolerancias
//   contrasteDocumental    proyecciones de la extracción, SÓLO para contrastar (nunca autoridad)
//   decisionesOperador     decisiones del operador vigentes en el resultado, FIJAS
//   decisionesPerfil       decisiones aprendidas (PERFIL_LOCAL) válidas en el resultado, FIJAS
//   residuo                ids de las observaciones que la IA debe resolver (sin las fijas)
// Nunca contiene identidad del emisor, encabezado del comprobante, descripciones del detalle,
// contexto (documento o versión de datos), configuración o catálogo tributario, IDs locales, mappings
// ni selecciones tributarias locales.

export const VERSION_EVIDENCIA_IA_PIE_V2 = 'PIE_V2_EVIDENCIA_IA_2'

const texto = (valor) => (typeof valor === 'string' ? valor : null)
const decimal = (valor) => (typeof valor === 'string' ? valor : null)
const entero = (valor) => (Number.isSafeInteger(valor) ? valor : null)
const lista = (valor) => (Array.isArray(valor) ? valor : [])

const tributoObservado = (tributo) => ({
  codigoObservado: texto(tributo?.codigoObservado),
  descripcionObservada: texto(tributo?.descripcionObservada),
  baseImponible: decimal(tributo?.baseImponible),
  alicuota: decimal(tributo?.alicuota),
  importe: decimal(tributo?.importe),
})

const contrasteDocumental = (documento) => {
  const totales = documento?.totalesExtraidos
  return {
    totalesExtraidos: totales == null ? null : {
      netoGravado: decimal(totales.netoGravado),
      netoNoGravado: decimal(totales.netoNoGravado),
      exento: decimal(totales.exento),
      iva: decimal(totales.iva),
      total: decimal(totales.total),
      tributosTotalesExtraidos: lista(totales.tributosTotalesExtraidos).map(tributoObservado),
    },
    ivaExtraido: documento?.ivaExtraido == null ? null : lista(documento.ivaExtraido).map((fila) => ({
      alicuota: decimal(fila?.alicuota),
      baseImponible: decimal(fila?.baseImponible),
      importe: decimal(fila?.importe),
    })),
    tributosGlobalesExtraidos: documento?.tributosGlobalesExtraidos == null ? null : lista(documento.tributosGlobalesExtraidos).map(tributoObservado),
  }
}

const identidad = (valor) => (valor == null ? null : {
  clase: texto(valor.clase), impuesto: texto(valor.impuesto), jurisdiccion: texto(valor.jurisdiccion),
})
const operacion = (valor) => (valor == null ? null : {
  tipo: texto(valor.tipo),
  objetivo: texto(valor.objetivo),
  sumandos: lista(valor.sumandos).filter((id) => typeof id === 'string'),
  columnas: lista(valor.columnas).filter((columna) => Number.isSafeInteger(columna)),
})
// Los seis campos semánticos de una decisión (sin origen, explicación ni nada más).
const decisionSemantica = (decision) => ({
  rol: texto(decision.rol),
  concepto: texto(decision.concepto),
  incluye: lista(decision.incluye).filter((destino) => typeof destino === 'string'),
  alicuotaIva: decimal(decision.alicuotaIva),
  identidadTributaria: identidad(decision.identidadTributaria),
  operacion: operacion(decision.operacion),
})

export const construirEvidenciaIAPieV2 = ({ entrada, resultadoSinIA }) => {
  const detalle = entrada.detalle
  const residuo = residuoPieV2(resultadoSinIA)
  return {
    version: VERSION_EVIDENCIA_IA_PIE_V2,
    observaciones: lista(resultadoSinIA.observaciones).map((observacion) => ({
      id: observacion.id,
      orden: entero(observacion.orden),
      etiquetaImpresa: texto(observacion.etiquetaImpresa),
      valorImpreso: texto(observacion.valorImpreso),
      valorNumerico: decimal(observacion.valorNumerico),
      material: observacion.material === true,
    })),
    detalle: {
      columnas: lista(detalle.columnas).map((columna) => ({
        ordenColumna: entero(columna.ordenColumna),
        encabezado: texto(columna.encabezado),
        magnitud: texto(columna.magnitud),
      })),
      // Sólo cantidades y celdas numéricas (sin el texto impreso de las celdas: descripciones).
      renglones: lista(detalle.renglones).map((renglon) => ({
        numeroLinea: entero(renglon.numeroLinea),
        cantidadDocumental: decimal(renglon.cantidadDocumental),
        cantidadSes: decimal(renglon.cantidadSes),
        celdas: lista(renglon.celdas)
          .filter((celda) => typeof celda.valorNumerico === 'string')
          .map((celda) => ({ ordenColumna: entero(celda.ordenColumna), valorNumerico: celda.valorNumerico })),
      })),
      netoSes: {
        NETO_GRAVADO: decimal(detalle.netoSes?.NETO_GRAVADO),
        NETO_NO_GRAVADO: decimal(detalle.netoSes?.NETO_NO_GRAVADO),
        EXENTO: decimal(detalle.netoSes?.EXENTO),
      },
      ivaSes: lista(detalle.ivaSes).map((fila) => ({ alicuota: decimal(fila.alicuota), importe: decimal(fila.importe) })),
      tributosLinea: lista(detalle.tributosLinea).map((fila) => ({ destino: texto(fila.destino), importe: decimal(fila.importe) })),
      tolerancias: {
        neto: decimal(detalle.tolerancias?.neto),
        iva: decimal(detalle.tolerancias?.iva),
        tributosLinea: decimal(detalle.tolerancias?.tributosLinea),
      },
    },
    contrasteDocumental: contrasteDocumental(entrada.documento),
    // Decisiones del operador vigentes en el resultado: fijas, la IA no las discute ni las reemplaza.
    decisionesOperador: lista(resultadoSinIA.observaciones)
      .filter(({ decision }) => decision?.origen === 'OPERADOR')
      .map(({ id, decision }) => ({ id, fija: true, decision: decisionSemantica(decision) })),
    // Decisiones aprendidas del perfil del proveedor ya verificadas: tampoco se discuten ni se reemplazan.
    decisionesPerfil: lista(resultadoSinIA.observaciones)
      .filter(({ decision, decisionValida }) => decision?.origen === 'PERFIL_LOCAL' && decisionValida === true)
      .map(({ id, decision }) => ({ id, fija: true, decision: decisionSemantica(decision) })),
    residuo,
  }
}
