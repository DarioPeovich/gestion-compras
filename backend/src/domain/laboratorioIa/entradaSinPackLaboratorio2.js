// Laboratorio 2 — entrada de PROMPT_8.8_SIN_PACK (EXPERIMENTAL). Lógica pura (sin I/O, sin IA, sin economía). Parte de la entrada EXACTA de una ejecución de
// PROMPT_8.8 ya guardada (mismo documento, mismo matching, mismo costo de referencia: los maestros posteriores no la alteran) y elimina, sin cambiar nada más,
// el PackCompra que el operador confirmó o que SES conocía de la relación proveedor-artículo:
//   confirmadoPorOperador.renglones[].packCompraConfirmadoRevision        PackCompra confirmado por el operador
//   confirmadoPorOperador.renglones[].unidadesPorPackConfirmadas          derivado del PackCompra (en 8.8 viaja siempre null)
//   confirmadoPorOperador.renglones[].modoFacturacion                     derivado del PackCompra (en 8.8 viaja siempre null)
//   conocidoPorSes.articulosPorRenglon[].maestro.unidadesPorPackCompra    PackCompra de la relación proveedor-artículo en HFSQL (canal indirecto)
// Se CONSERVAN: el documento y su OCR (observadoEnDocumento, con los packs/cajas/presentaciones impresos), el artículo SES de cada renglón (matching), la descripción
// documental y la del artículo SES, el precio de costo de referencia, `unidadesPorPackVenta` (pack de VENTA del artículo: otro dato maestro, no el PackCompra) y el resto.

export const RUTAS_ELIMINADAS = Object.freeze([
  'confirmadoPorOperador.renglones[].packCompraConfirmadoRevision',
  'confirmadoPorOperador.renglones[].unidadesPorPackConfirmadas',
  'confirmadoPorOperador.renglones[].modoFacturacion',
  'conocidoPorSes.articulosPorRenglon[].maestro.unidadesPorPackCompra',
])

// Única clave con «pack» que sobrevive: pack de VENTA del artículo (dato maestro distinto del PackCompra).
export const CLAVES_PACK_PERMITIDAS = Object.freeze(['unidadesPorPackVenta'])

const clonar = (valor) => structuredClone(valor)

// Entrada de PROMPT_8.8 → entrada de PROMPT_8.8_SIN_PACK. No muta la original.
export const construirEntradaSinPack = (entrada) => {
  const salida = clonar(entrada)
  const renglones = salida.confirmadoPorOperador?.renglones
  const articulos = salida.conocidoPorSes?.articulosPorRenglon
  if (!Array.isArray(renglones) || renglones.length === 0) throw new Error('La entrada no tiene renglones confirmados')
  if (!Array.isArray(articulos)) throw new Error('La entrada no tiene artículos SES')
  for (const renglon of renglones) {
    delete renglon.packCompraConfirmadoRevision
    delete renglon.unidadesPorPackConfirmadas
    delete renglon.modoFacturacion
  }
  for (const articulo of articulos) {
    if (articulo.maestro != null && typeof articulo.maestro === 'object') delete articulo.maestro.unidadesPorPackCompra
  }
  return salida
}

const recorrerClaves = (valor, ruta, visitar) => {
  if (Array.isArray(valor)) { valor.forEach((item) => recorrerClaves(item, `${ruta}[]`, visitar)); return }
  if (valor !== null && typeof valor === 'object') {
    for (const [clave, interno] of Object.entries(valor)) { visitar(clave, `${ruta}.${clave}`); recorrerClaves(interno, `${ruta}.${clave}`, visitar) }
  }
}

const iguales = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// Verificación independiente (no usa construirEntradaSinPack): devuelve { ok, hallazgos[] }.
//  1. Ninguna clave con «pack» salvo `unidadesPorPackVenta`, ni «presentacion», ni «modoFacturacion».
//  2. El JSON serializado que viajaría a Terra no contiene los nombres de los campos eliminados.
//  3. Todo lo demás es idéntico a la entrada original: documento/OCR, matching (artículo SES por renglón), descripciones, costo de referencia, etc.
export const auditarEntradaSinPack = ({ original, sinPack }) => {
  const hallazgos = []
  recorrerClaves(sinPack, 'entrada', (clave, ruta) => {
    if (/pack/i.test(clave) && !CLAVES_PACK_PERMITIDAS.includes(clave)) hallazgos.push(`clave con «pack» no permitida: ${ruta}`)
    if (/presentaci/i.test(clave) || clave === 'modoFacturacion') hallazgos.push(`clave de presentación/modalidad no permitida: ${ruta}`)
  })
  const texto = JSON.stringify(sinPack)
  for (const nombre of ['packCompraConfirmadoRevision', 'unidadesPorPackConfirmadas', 'unidadesPorPackCompra', 'modoFacturacion']) {
    if (texto.includes(nombre)) hallazgos.push(`el JSON enviado contiene «${nombre}»`)
  }
  // Mismo contenido salvo las rutas eliminadas.
  const esperado = clonar(original)
  for (const renglon of esperado.confirmadoPorOperador?.renglones ?? []) { delete renglon.packCompraConfirmadoRevision; delete renglon.unidadesPorPackConfirmadas; delete renglon.modoFacturacion }
  for (const articulo of esperado.conocidoPorSes?.articulosPorRenglon ?? []) delete articulo.maestro?.unidadesPorPackCompra
  if (!iguales(esperado, sinPack)) hallazgos.push('la entrada difiere de la original en algo más que los campos de PackCompra')
  if (!iguales(original.observadoEnDocumento, sinPack.observadoEnDocumento)) hallazgos.push('el documento / OCR cambió')
  const costos = (entrada) => entrada.conocidoPorSes.articulosPorRenglon.map((a) => [a.numeroLinea, a.articuloSesId, a.maestro?.precioCostoUnitarioReferenciaSes ?? null, a.maestro?.descripcion ?? null])
  if (!iguales(costos(original), costos(sinPack))) hallazgos.push('cambió el costo de referencia, el artículo SES o su descripción')
  const matching = (entrada) => entrada.confirmadoPorOperador.renglones.map((r) => [r.numeroLinea, r.articuloSesId])
  if (!iguales(matching(original), matching(sinPack))) hallazgos.push('cambió el matching de artículos')
  return { ok: hallazgos.length === 0, hallazgos }
}

// Qué viajaba y ya no viaja, para el informe (por renglón).
export const resumenEliminado = (original) => original.confirmadoPorOperador.renglones.map((renglon) => ({
  numeroLinea: renglon.numeroLinea,
  packCompraConfirmadoRevision: renglon.packCompraConfirmadoRevision ?? null,
  unidadesPorPackCompraMaestro: original.conocidoPorSes.articulosPorRenglon.find((a) => a.numeroLinea === renglon.numeroLinea)?.maestro?.unidadesPorPackCompra ?? null,
}))
