// PackCompra pertenece a la relación proveedor-artículo (WinDev/HFSQL), no al maestro general del artículo.
// 0 / vacío / nulo significa PENDIENTE; 1 significa una unidad por presentación. Nunca se propone 1 por omisión:
// sin un valor válido el operador debe indicar cómo factura el proveedor ese artículo (UNIDADES → 1, PACK → N).
// Reglas compartidas por la precarga de NuevoComprobante y el ingreso manual:
// - relación con valor válido: se recupera, se muestra y se conserva si el operador no lo corrige;
// - la escritura en HFSQL es una necesidad técnica derivada de la decisión confirmada y del maestro disponible
//   (crea la relación o difiere del valor vigente); nunca depende de un flag histórico.

export const MODOS_PACK_COMPRA = Object.freeze({ UNIDADES: 'UNIDADES', PACK: 'PACK' })

export const packCompraValido = (valor) => {
  const numero = typeof valor === 'string'
    ? (valor.trim() === '' ? Number.NaN : Number(valor.replace(',', '.')))
    : valor
  return typeof numero === 'number' && Number.isFinite(numero) && numero > 0 ? numero : null
}

// Valor vigente de la relación proveedor-artículo en la ficha, o null si no existe / está pendiente (vacío, nulo, 0).
export const packCompraMaestroDeFicha = (ficha) => (
  ficha?.relacion_existe === false ? null : packCompraValido(ficha?.pack_compra)
)

export const modoPackCompra = (valor) => {
  const pack = packCompraValido(valor)
  if (pack == null) return null
  return pack === 1 ? MODOS_PACK_COMPRA.UNIDADES : MODOS_PACK_COMPRA.PACK
}

// Persiste sólo un valor válido que cree la relación o difiera del vigente.
export const debeActualizarPackCompra = ({ packCompra, packCompraMaestro }) => {
  const valor = packCompraValido(packCompra)
  return valor != null && (packCompraMaestro == null || valor !== packCompraMaestro)
}

const estadoPackCompra = ({ packCompra, packCompraMaestro }) => {
  const valor = packCompraValido(packCompra)
  return {
    packCompra: valor,
    packCompraMaestro,
    actualizarPackCompra: debeActualizarPackCompra({ packCompra: valor, packCompraMaestro }),
    packCompraModo: modoPackCompra(valor),
  }
}

// Estado inicial de un artículo recién vinculado: valor de la relación o PENDIENTE (null), nunca 1 por omisión.
export const estadoInicialPackCompra = (ficha) => {
  const packCompraMaestro = packCompraMaestroDeFicha(ficha)
  return estadoPackCompra({ packCompra: packCompraMaestro, packCompraMaestro })
}

// Decisión confirmada en Review (actualizacionArticuloProveedor) o, si no hay, el valor vigente de la ficha. El flag
// histórico `actualizarPackCompra` no decide: la necesidad de escritura se deriva del valor confirmado y del maestro.
export const packCompraPrecargado = (decision, ficha) => {
  const packCompraMaestro = packCompraMaestroDeFicha(ficha)
  if (decision?.usarPackCompra === true && packCompraValido(decision.packCompra) != null) {
    return estadoPackCompra({ packCompra: decision.packCompra, packCompraMaestro })
  }
  return estadoPackCompra({ packCompra: packCompraMaestro, packCompraMaestro })
}

// Edición del operador sobre un ítem: devuelve los campos de PackCompra a mezclar en el ítem.
export const elegirModoPackCompraItem = (item, modo) => {
  const packCompraMaestro = item.packCompraMaestro ?? null
  if (modo === MODOS_PACK_COMPRA.UNIDADES) {
    return { ...estadoPackCompra({ packCompra: 1, packCompraMaestro }), packCompraModo: MODOS_PACK_COMPRA.UNIDADES }
  }
  const actual = packCompraValido(item.packCompra)
  return {
    ...estadoPackCompra({ packCompra: actual !== 1 ? actual : null, packCompraMaestro }),
    packCompraModo: MODOS_PACK_COMPRA.PACK,
  }
}

export const editarPackCompraItem = (item, valor) => ({
  ...estadoPackCompra({ packCompra: valor, packCompraMaestro: item.packCompraMaestro ?? null }),
  packCompraModo: MODOS_PACK_COMPRA.PACK,
})
