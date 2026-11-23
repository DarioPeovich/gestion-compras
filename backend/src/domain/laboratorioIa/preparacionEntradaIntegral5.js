// Laboratorio IA — Paso 2.1: ¿está lista la entrada INTEGRAL_5 (LABORATORIO_IA_ENTRADA_2)? Lógica pura, sin I/O ni economía.
// Decide, renglón por renglón, si hay una confirmación vigente del operador (matching verificado + presentación UNIDAD / PACK)
// en lo que el servidor guardó (presentaciones-matching.json). Nada de lo que viene del navegador interviene. Si algún renglón
// requerido no cumple, la entrada NO se prepara: nunca se arma una entrada parcial ni se completa con suposiciones.

export const CODIGOS_PREPARACION = Object.freeze({
  IDENTIDAD_DOCUMENTAL_INCOMPATIBLE: 'IDENTIDAD_DOCUMENTAL_INCOMPATIBLE',
  SIN_RENGLONES_ECONOMICOS: 'SIN_RENGLONES_ECONOMICOS',
  MATCHING_PENDIENTE: 'MATCHING_PENDIENTE',
  PRESENTACION_PENDIENTE: 'PRESENTACION_PENDIENTE',
  PRESENTACION_INVALIDA: 'PRESENTACION_INVALIDA',
  CONFIRMACION_INVALIDADA: 'CONFIRMACION_INVALIDADA',
  EVIDENCIA_OCR_MODIFICADA: 'EVIDENCIA_OCR_MODIFICADA',
  EVIDENCIA_OCR_NO_VERIFICABLE: 'EVIDENCIA_OCR_NO_VERIFICABLE',
})

const C = CODIGOS_PREPARACION
const MODOS = ['UNIDAD', 'PACK']
const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

// Renglones económicos requeridos: todos los del documento salvo los conceptos (servicios, percepciones), que no tienen
// artículo SES ni presentación.
export const renglonesRequeridos = (matching) => (matching ?? []).filter((renglon) => renglon.tipoLinea !== 'CONCEPTO')

const MOTIVOS_INVALIDACION = Object.freeze({
  ARTICULO_CAMBIADO: 'se cambió el artículo SES',
  EVIDENCIA_CAMBIADA: 'cambió la evidencia del renglón',
  REEMPLAZADA_POR_REVISION: 'se reemplazó desde la Revisión',
})

// `contexto`: el de laboratorioIaService.obtenerContexto. `presentaciones`: { documento, renglones, invalidadas } de
// laboratorioIaPresentacionesService.obtener (cada registro con su vigencia por evidencia).
// Devuelve { preparada, requeridos, confirmados, problemas: [{ numeroLinea, codigo, mensaje }], confirmaciones, diferenciasConProductivo }.
// El artículo confirmado por el operador (vigente) es el que usa INTEGRAL_5, aunque el matching productivo traiga otro.
export const evaluarPreparacionIntegral5 = ({ contexto, presentaciones }) => {
  const problemas = []
  const confirmaciones = []
  const diferenciasConProductivo = []
  const requeridos = renglonesRequeridos(contexto.matching)
  if (requeridos.length === 0) {
    problemas.push({ numeroLinea: null, codigo: C.SIN_RENGLONES_ECONOMICOS, mensaje: 'El documento no tiene renglones con artículo para confirmar.' })
  }
  const registros = new Map((presentaciones?.renglones ?? []).map((registro) => [registro.numeroLinea, registro]))
  const invalidadas = new Map()
  for (const registro of presentaciones?.invalidadas ?? []) invalidadas.set(registro.numeroLinea, [...(invalidadas.get(registro.numeroLinea) ?? []), registro])

  for (const renglon of requeridos) {
    const { numeroLinea } = renglon
    const problema = (codigo, mensaje) => problemas.push({ numeroLinea, codigo, mensaje })
    const productivo = renglon.resolucionArticulo?.articuloId ?? null
    const registro = registros.get(numeroLinea)

    if (registro == null) {
      const historial = invalidadas.get(numeroLinea) ?? []
      if (historial.length > 0) {
        const ultima = historial[historial.length - 1]
        problema(C.CONFIRMACION_INVALIDADA, `La confirmación anterior se invalidó (${MOTIVOS_INVALIDACION[ultima.motivoInvalidacion] ?? 'ya no vale'}): hay que confirmar la presentación de nuevo.`)
      } else if (productivo === null) {
        problema(C.MATCHING_PENDIENTE, 'El renglón no tiene artículo SES confirmado.')
      } else {
        problema(C.PRESENTACION_PENDIENTE, 'La presentación (UNIDAD / PACK) no está confirmada.')
      }
      continue
    }
    if (registro.documentoId !== contexto.documento.id) { problema(C.IDENTIDAD_DOCUMENTAL_INCOMPATIBLE, 'La confirmación pertenece a otro documento.'); continue }
    if (registro.vigencia?.vigente !== true) {
      if (registro.vigencia?.motivo === 'SIN_HUELLA_DE_EVIDENCIA') {
        problema(C.EVIDENCIA_OCR_NO_VERIFICABLE, 'La confirmación es anterior al control de la evidencia del renglón: no se puede verificar y hay que confirmar de nuevo.')
      } else {
        problema(C.EVIDENCIA_OCR_MODIFICADA, 'La evidencia OCR del renglón cambió desde la confirmación: hay que confirmar de nuevo.')
      }
      continue
    }
    if (!enteroPositivo(registro.articuloSesId) || registro.matchingCorrecto !== true) { problema(C.MATCHING_PENDIENTE, 'El artículo SES del renglón no está confirmado como correcto.'); continue }
    if (registro.estado !== 'CONFIRMADO' || !MODOS.includes(registro.modoFacturacion)) { problema(C.PRESENTACION_PENDIENTE, 'La presentación (UNIDAD / PACK) no está confirmada.'); continue }
    if (registro.modoFacturacion === 'PACK' ? !enteroPositivo(registro.unidadesPorPack) : registro.unidadesPorPack != null) {
      problema(C.PRESENTACION_INVALIDA, 'Las unidades por pack no son válidas para la presentación confirmada.')
      continue
    }
    // La confirmación experimental vigente es autoritativa: un artículo productivo distinto no la invalida. Queda sólo como
    // referencia de diagnóstico, fuera de la entrada.
    if (productivo !== null && productivo !== registro.articuloSesId) {
      diferenciasConProductivo.push({ numeroLinea, articuloProductivoId: productivo, articuloConfirmadoId: registro.articuloSesId })
    }
    confirmaciones.push({
      numeroLinea,
      articuloSesId: registro.articuloSesId,
      modoFacturacion: registro.modoFacturacion,
      unidadesPorPack: registro.modoFacturacion === 'PACK' ? registro.unidadesPorPack : null,
      // Pack Compra confirmado en la Revisión (distinto del maestro HFSQL); sólo si el traspaso lo informó.
      ...(registro.packCompraConfirmadoRevision != null ? { packCompraConfirmadoRevision: registro.packCompraConfirmadoRevision } : {}),
    })
  }
  return { preparada: problemas.length === 0, requeridos: requeridos.length, confirmados: confirmaciones.length, problemas, confirmaciones, diferenciasConProductivo }
}
