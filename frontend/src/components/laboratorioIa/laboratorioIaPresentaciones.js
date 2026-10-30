// Laboratorio IA (experimental): confirmación de la presentación documental UNIDAD / PACK de cada renglón. Lógica pura
// del lado de la pantalla; la validación y la vigencia que valen son las del servidor (reutilizan INTEGRAL_5).
// Los datos maestros (PackVenta / PackCompra) son sólo referencia: nunca completan ni confirman la presentación.

export const MODOS_FACTURACION = Object.freeze(['UNIDAD', 'PACK'])

// Motivos por los que una confirmación guardada ya no vale (los informa el servidor).
const ADVERTENCIAS = Object.freeze({
  SIN_HUELLA_DE_EVIDENCIA: 'Esta confirmación es anterior al control de la evidencia del renglón: hay que confirmar la presentación de nuevo',
  EVIDENCIA_CAMBIADA: 'La evidencia documental del renglón cambió desde la última confirmación: hay que confirmar la presentación de nuevo',
  RENGLON_INEXISTENTE: 'El renglón ya no existe en el documento',
})

// Estado de un renglón a partir de lo guardado y del artículo SES que se ve en pantalla. Un registro guardado sólo cuenta
// si confirmó el artículo actual y su evidencia documental sigue vigente (la vigencia la calcula el servidor). Las
// confirmaciones invalidadas por un cambio de artículo ya no están en los registros: volver al artículo anterior no las reactiva.
export const estadoPresentacion = (registro, articuloId) => {
  const actual = articuloId ?? null
  const mismoArticulo = registro != null && actual !== null && registro.articuloSesId === actual
  const evidenciaVigente = registro?.vigencia?.vigente !== false
  const vigente = mismoArticulo && evidenciaVigente
  const confirmado = vigente && registro.estado === 'CONFIRMADO'
  return {
    estado: confirmado ? 'CONFIRMADO' : 'PENDIENTE',
    matchingCorrecto: vigente ? registro.matchingCorrecto === true : false,
    modoFacturacion: vigente ? registro.modoFacturacion : null,
    unidadesPorPack: vigente ? registro.unidadesPorPack : null,
    advertencia: registro == null ? null
      : !mismoArticulo ? 'El artículo SES cambió desde la última confirmación: hay que confirmar la presentación de nuevo'
        : !evidenciaVigente ? (ADVERTENCIAS[registro.vigencia.motivo] ?? 'La confirmación guardada ya no está vigente: hay que confirmar la presentación de nuevo') : null,
  }
}

// Unidades por pack escritas por el operador: sólo enteros positivos; cualquier otra cosa es inválida (null).
export const unidadesDesdeTexto = (texto) => {
  const limpio = String(texto ?? '').trim()
  if (!/^\d+$/.test(limpio)) return null
  const numero = Number(limpio)
  return Number.isSafeInteger(numero) && numero > 0 ? numero : null
}

// Cuerpo para el servidor, o un error legible. `confirmar: false` guarda un borrador sin confirmar.
export const construirDecision = ({ articuloId, matchingCorrecto, modoFacturacion, unidadesTexto, confirmar }) => {
  if (articuloId == null) return { error: 'El renglón no tiene artículo SES' }
  if (modoFacturacion !== null && !MODOS_FACTURACION.includes(modoFacturacion)) return { error: 'Elegí UNIDAD o PACK' }
  const unidades = modoFacturacion === 'PACK' ? unidadesDesdeTexto(unidadesTexto) : null
  if (modoFacturacion === 'PACK' && String(unidadesTexto ?? '').trim() !== '' && unidades === null) return { error: 'Las unidades por pack deben ser un entero mayor que cero' }
  if (confirmar) {
    if (matchingCorrecto !== true) return { error: 'Para confirmar hay que verificar que el artículo SES corresponde' }
    if (modoFacturacion === null) return { error: 'Para confirmar hay que elegir UNIDAD o PACK' }
    if (modoFacturacion === 'PACK' && unidades === null) return { error: 'Un renglón PACK necesita unidades por pack mayores que cero' }
  }
  return { cuerpo: { articuloSesId: articuloId, confirmado: confirmar, matchingCorrecto: matchingCorrecto === true, modoFacturacion, unidadesPorPack: unidades } }
}

// Registros guardados por número de línea.
export const registrosPorLinea = (renglones) => Object.fromEntries((renglones ?? []).map((registro) => [registro.numeroLinea, registro]))

// Confirmaciones invalidadas (historial) por número de línea, de la más antigua a la más reciente.
export const invalidadasPorLinea = (invalidadas) => (invalidadas ?? []).reduce((acumulado, registro) => ({
  ...acumulado, [registro.numeroLinea]: [...(acumulado[registro.numeroLinea] ?? []), registro],
}), {})
