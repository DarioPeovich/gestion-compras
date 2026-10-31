// Laboratorio IA — Etapa 2.3: lectura (sin cálculo) de la evaluación económica INTEGRAL_5 que devuelve el servidor. Todo lo económico
// lo calculó el evaluador existente en el servidor; acá sólo se ubican y se rotulan los datos para mostrarlos. No se reconstruye
// ninguna fórmula ni se recalcula ningún valor.

// Visor propio de INTEGRAL_5: lo habilita el contrato que informa el servidor (nunca se infiere del nombre).
export const esVisorIntegral5 = (contrato) => contrato?.soporte?.visualizacionIntegral5 === true

export const AVISO_VERIFICACION_SES = 'Verificación SES; pendiente de confirmación del operador'

// Identificadores del catálogo de derivaciones: R3.cantidadFisica · R3.descuento.1 · PIE.tributosGlobalesExtraidos:0
export const referenciaDeDerivacion = (id) => {
  const texto = String(id ?? '')
  if (texto.startsWith('PIE.')) return { numeroLinea: null, claveConcepto: texto.slice(4), componente: null, ordenDescuento: null }
  const coincidencia = /^R(\d+)\.(.+)$/.exec(texto)
  if (!coincidencia) return null
  const numeroLinea = Number(coincidencia[1])
  const descuento = /^descuento\.(\d+)$/.exec(coincidencia[2])
  return { numeroLinea, claveConcepto: null, componente: descuento ? 'descuento' : coincidencia[2], ordenDescuento: descuento ? Number(descuento[1]) : null }
}

// La derivación original de la respuesta guardada (fórmula, operandos, condicionJs, datos de la condición), tal cual.
export const derivacionPorId = (respuesta, id) => {
  const referencia = referenciaDeDerivacion(id)
  if (referencia == null || respuesta == null) return null
  if (referencia.claveConcepto != null) return (respuesta.pie?.derivaciones ?? []).find((item) => item.claveConcepto === referencia.claveConcepto) ?? null
  const renglon = (respuesta.renglones ?? []).find((item) => item.numeroLinea === referencia.numeroLinea)
  return (renglon?.derivaciones ?? []).find((item) => item.componente === referencia.componente
    && (referencia.ordenDescuento == null || item.ordenDescuento === referencia.ordenDescuento)) ?? null
}

export const casosDeRenglon = (evaluacion, numeroLinea) => (evaluacion?.casos ?? []).filter((caso) => caso.ambito === `R${numeroLinea}`)
export const casosDelPie = (evaluacion) => (evaluacion?.casos ?? []).filter((caso) => caso.ambito === 'PIE')
export const comparacionDe = (evaluacion, caso) => (evaluacion?.comparacionesIa ?? []).find((item) => item.ambito === caso.ambito && item.destino === caso.destino) ?? null
export const diagnosticosDeRenglon = (evaluacion, numeroLinea) => (evaluacion?.diagnosticosDocumentales ?? []).find((item) => item.numeroLinea === numeroLinea)?.comprobaciones ?? []
export const convertidoDeRenglon = (evaluacion, numeroLinea) => (evaluacion?.conversionSes?.aplicados ?? []).find((item) => item.numeroLinea === numeroLinea) ?? null
export const conciliacionSesDeRenglon = (evaluacion, numeroLinea) => (evaluacion?.conversionSes?.conciliacion ?? []).find((item) => item.numeroLinea === numeroLinea) ?? null

// Variante visual de cada estado que informa el servidor (nada de esto cambia ningún dato).
const VARIANTES = {
  APLICADA: 'success', EXACTO: 'success', PRECISION_INTERMEDIA: 'success', OK: 'success', CONCILIA: 'success', CONVERTIDO: 'success', VERDADERA: 'success', SELECCION_CORRECTA: 'success',
  PENDIENTE: 'warning', SIN_CANDIDATAS: 'warning', NO_COMPARABLE: 'warning', NO_VERIFICABLE: 'warning', FALSA: 'default', ADVERTENCIA: 'warning',
  CONTRADICCION: 'danger', DISCREPANCIA: 'danger', DIFERENCIA: 'danger', NO_CONVERTIBLE: 'danger', ERROR: 'danger', SELECCION_INCORRECTA: 'danger',
  POR_REDONDEO: 'info', REDONDEO: 'info',
}
export const varianteDeEstado = (estado) => VARIANTES[estado] ?? 'default'

// Veredicto del ejecutor genérico de derivaciones al comparar lo declarado por la IA con lo que SES reconstruyó (semántica existente):
// EXACTO · PRECISION_INTERMEDIA (residuo de la división) · POR_REDONDEO (hasta media unidad del último decimal declarado) · DIFERENCIA.
const ETIQUETAS_COMPARACION = {
  EXACTO: 'Coincide', PRECISION_INTERMEDIA: 'Coincide (precisión intermedia)', POR_REDONDEO: 'Redondeo admitido', DIFERENCIA: 'Discrepancia', NO_COMPARABLE: 'No comparable',
}
export const etiquetaComparacion = (resultado) => ETIQUETAS_COMPARACION[resultado] ?? String(resultado ?? 'No comparable')

const ETIQUETAS_DESTINO = {
  cantidadFisica: 'Cantidad física', costoUnitarioFisico: 'Costo unitario físico', netoLinea: 'Neto de línea', unidadesPorBulto: 'Unidades por bulto', ivaImporte: 'IVA',
}
export const etiquetaDestino = (destino) => ETIQUETAS_DESTINO[destino] ?? (String(destino).startsWith('descuento.') ? `Descuento ${String(destino).slice(10)}` : String(destino))

const cuenta = (lista, clave) => lista.reduce((total, item) => ({ ...total, [item[clave]]: (total[item[clave]] ?? 0) + 1 }), {})

// Cifras del resumen global, tal como las informó el evaluador (sólo se cuentan y se agrupan).
export const resumenGlobal = (evaluacion, validacionEstructural) => {
  const comparaciones = evaluacion?.comparacionesIa ?? []
  const aplicados = evaluacion?.conversionSes?.aplicados ?? []
  return {
    validacionEstructural: validacionEstructural ?? null,
    formulas: evaluacion?.matematica?.resumen ?? null,
    noExactas: evaluacion?.matematica?.noExactas ?? [],
    condiciones: evaluacion?.condiciones ?? null,
    seleccion: evaluacion?.seleccion ?? null,
    comparaciones: cuenta(comparaciones, 'resultado'),
    // Sólo la DIFERENCIA del ejecutor es una discrepancia; el redondeo admitido se informa aparte.
    discrepancias: comparaciones.filter(({ resultado }) => resultado === 'DIFERENCIA'),
    redondeos: comparaciones.filter(({ resultado }) => resultado === 'POR_REDONDEO'),
    conciliacionDocumental: evaluacion?.conciliacion ?? null,
    conversion: {
      renglones: aplicados.length,
      convertidos: aplicados.filter(({ cantidadSes, precioCostoUnitarioSes }) => cantidadSes.estado === 'CONVERTIDO' && precioCostoUnitarioSes.estado === 'CONVERTIDO').length,
      packVentaNullComoUno: aplicados.filter(({ packVentaNullComoUno }) => packVentaNullComoUno).length,
      conciliacion: cuenta(evaluacion?.conversionSes?.conciliacion ?? [], 'resultado'),
    },
  }
}
