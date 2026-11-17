// Laboratorio 2 — modo de facturación documental confirmado por el operador. Lógica pura (sin I/O, sin IA, sin economía).
//
// Pregunta al operador: «¿Cómo expresa esta factura las cantidades de los artículos?»
//   UNIDADES: las cantidades impresas son unidades físicas (todos los renglones).
//   PACKS:    las cantidades impresas son presentaciones de compra (todos los renglones, con el Pack Compra confirmado de cada artículo).
//   MIXTO:    se define renglón por renglón (UNIDAD o PACK).
// La selección general se resuelve en una confirmación concreta por renglón (UNIDAD / PACK) antes de armar la entrada a la IA.
// No hay valor predeterminado: sin selección explícita el modo queda pendiente y la entrada no se prepara.

export const MODOS_GENERALES = Object.freeze(['UNIDADES', 'PACKS', 'MIXTO'])
export const MODOS_RENGLON = Object.freeze(['UNIDAD', 'PACK'])
export const CODIGO_MODO_DOCUMENTAL_PENDIENTE = 'MODO_DOCUMENTAL_PENDIENTE'

const esObjetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)

// Valida el cuerpo del operador contra los renglones que requieren decisión. Devuelve { modo } o { error }.
// En UNIDADES y PACKS el detalle por renglón no se conserva (no aplica); en MIXTO puede quedar incompleto y se informa como pendiente.
export const validarModoDocumental = (cuerpo, numerosRequeridos) => {
  if (!esObjetoPlano(cuerpo)) return { error: 'El cuerpo debe ser un objeto' }
  const extra = Object.keys(cuerpo).filter((clave) => !['general', 'renglones'].includes(clave))
  if (extra.length > 0) return { error: `Campos no admitidos: ${extra.join(', ')}` }
  if (!MODOS_GENERALES.includes(cuerpo.general)) return { error: `«general» debe ser ${MODOS_GENERALES.join(', ')}` }
  if (cuerpo.general !== 'MIXTO') {
    if (cuerpo.renglones != null && !(esObjetoPlano(cuerpo.renglones) && Object.keys(cuerpo.renglones).length === 0)) {
      return { error: `«renglones» sólo se admite con el modo MIXTO` }
    }
    return { modo: { general: cuerpo.general, renglones: {} } }
  }
  if (cuerpo.renglones != null && !esObjetoPlano(cuerpo.renglones)) return { error: '«renglones» debe ser un objeto {numeroLinea: UNIDAD|PACK}' }
  const permitidos = new Set(numerosRequeridos)
  const renglones = {}
  for (const [clave, valor] of Object.entries(cuerpo.renglones ?? {})) {
    const numeroLinea = Number(clave)
    if (!Number.isSafeInteger(numeroLinea) || String(numeroLinea) !== clave || !permitidos.has(numeroLinea)) return { error: `El renglón ${clave} no requiere un modo documental` }
    if (!MODOS_RENGLON.includes(valor)) return { error: `El renglón ${clave} debe ser ${MODOS_RENGLON.join(' o ')}` }
    renglones[clave] = valor
  }
  return { modo: { general: 'MIXTO', renglones } }
}

// Resolución a confirmaciones por renglón. `modo` es lo guardado ({ general, renglones }) o null.
// Devuelve { modos: Map(numeroLinea → UNIDAD|PACK), pendientes: [{ numeroLinea, codigo, mensaje }] }.
export const resolverModosPorRenglon = (modo, numerosRequeridos) => {
  const modos = new Map()
  const pendientes = []
  if (modo == null || !MODOS_GENERALES.includes(modo.general)) {
    pendientes.push({ numeroLinea: null, codigo: CODIGO_MODO_DOCUMENTAL_PENDIENTE, mensaje: 'Confirmá cómo expresa la factura las cantidades (Unidades, Packs o Mixto).' })
    return { modos, pendientes }
  }
  for (const numeroLinea of numerosRequeridos) {
    const resuelto = modo.general === 'UNIDADES' ? 'UNIDAD'
      : modo.general === 'PACKS' ? 'PACK'
        : modo.renglones?.[String(numeroLinea)]
    if (MODOS_RENGLON.includes(resuelto)) modos.set(numeroLinea, resuelto)
    else pendientes.push({ numeroLinea, codigo: CODIGO_MODO_DOCUMENTAL_PENDIENTE, mensaje: 'Elegí si la cantidad impresa de este renglón son unidades o packs.' })
  }
  return { modos, pendientes }
}

// Modo por renglón derivado del Pack Compra operativo ya confirmado (única fuente): siempre PACK con N unidades, también con N = 1.
// Sin pack válido devuelve null (el renglón queda pendiente por PACK_COMPRA_PENDIENTE, no por el modo).
export const modoDesdePackCompra = (packCompraConfirmadoRevision) => {
  const pack = Number(packCompraConfirmadoRevision)
  if (!Number.isFinite(pack) || pack <= 0) return null
  return 'PACK'
}

// Resumen general derivado (sólo informativo, mantiene la forma de la entrada): UNIDADES, PACKS o MIXTO.
export const modoGeneralDerivado = (modosRenglon) => {
  const valores = new Set(modosRenglon)
  if (valores.size === 1) return valores.has('UNIDAD') ? 'UNIDADES' : 'PACKS'
  return 'MIXTO'
}

// Datos que viajan a la IA para un renglón ya confirmado: sin contradicciones. UNIDAD no lleva unidades por pack (null = no
// corresponde); PACK lleva las del Pack Compra confirmado del artículo.
export const confirmacionDocumental = (modoRenglon, packCompraConfirmadoRevision) => ({
  modoFacturacion: modoRenglon,
  unidadesPorPackConfirmadas: modoRenglon === 'PACK' ? packCompraConfirmadoRevision : null,
})
