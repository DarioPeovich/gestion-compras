// Reglas funcionales de «Actualizar precio costo» compartidas por la carga manual de
// NuevoComprobante y por la precarga desde Review OCR. No calcula ni modifica ningún costo.

const ID_CONCEPTO_MANUAL = -99

const aNumero = (valor) => {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0
  if (!valor && valor !== 0) return 0
  const numero = parseFloat(String(valor).replace(',', '.'))
  return Number.isFinite(numero) ? numero : 0
}

// Decide si la línea indicada puede marcarse para actualizar el costo del maestro.
export const evaluarActualizacionCosto = (items, indiceSeleccionado) => {
  const linea = items[indiceSeleccionado]
  const articuloId = Number(linea?.hfsql_articulos_id)
  const precioSeleccionado = aNumero(linea?.precio_costo)

  if (!linea || articuloId === ID_CONCEPTO_MANUAL) {
    return { elegible: false, motivo: 'La línea seleccionada no corresponde a un artículo.' }
  }

  if (precioSeleccionado <= 0) {
    return {
      elegible: false,
      motivo: 'No se puede actualizar el costo desde una línea con precio igual o menor que cero.',
    }
  }

  const preciosPositivos = items
    .filter((item) => Number(item.hfsql_articulos_id) === articuloId)
    .map((item) => aNumero(item.precio_costo))
    .filter((precio) => precio > 0)
  const mayorPrecioPositivo = Math.max(...preciosPositivos)
  const todosIguales = preciosPositivos.every((precio) => precio === preciosPositivos[0])

  if (!todosIguales && !(precioSeleccionado > mayorPrecioPositivo * 0.1)) {
    return {
      elegible: false,
      motivo:
        'El precio seleccionado no supera el 10 % del mayor precio informado para este artículo.',
    }
  }

  return { elegible: true, motivo: null }
}

// Marca inicialmente «Actualizar precio costo» en ítems provenientes de OCR aplicando las
// mismas condiciones que evaluarActualizacionCosto. Por artículo:
//  - si el origen ya marcó una línea, se respeta y no se agrega otra;
//  - se marca como máximo una línea, la primera elegible;
//  - si hay varias elegibles con precios distintos no se decide cuál es el costo vigente:
//    se conserva el comportamiento seguro (ninguna marcada) y lo decide el operador.
// No modifica precios, cantidades ni importes.
export const inicializarActualizacionCosto = (items) => {
  const indicesPorArticulo = new Map()
  items.forEach((item, indice) => {
    const articuloId = Number(item.hfsql_articulos_id)
    if (articuloId === ID_CONCEPTO_MANUAL) return
    if (!indicesPorArticulo.has(articuloId)) indicesPorArticulo.set(articuloId, [])
    indicesPorArticulo.get(articuloId).push(indice)
  })

  const indicesAMarcar = new Set()
  for (const indices of indicesPorArticulo.values()) {
    if (indices.some((indice) => items[indice].actualizar_costo === true)) continue
    const elegibles = indices.filter((indice) => evaluarActualizacionCosto(items, indice).elegible)
    if (elegibles.length === 0) continue
    const precios = new Set(elegibles.map((indice) => aNumero(items[indice].precio_costo)))
    if (precios.size > 1) continue
    indicesAMarcar.add(elegibles[0])
  }

  return items.map((item, indice) => (
    indicesAMarcar.has(indice) ? { ...item, actualizar_costo: true } : item
  ))
}
