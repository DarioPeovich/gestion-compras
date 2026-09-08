import { evaluarEconomiaDocumentoCompras } from './evaluadorEconomicoDocumentoComprasService.js'

const DESTINOS = new Set(['PRECIO_COSTO', 'IMP_INTERNO', 'ICL', 'IDC'])

const articuloIdResuelto = (linea) => {
  const id = linea?.resolucionArticulo?.articuloId
  return linea?.tipoLinea === 'ARTICULO'
    && linea.resolucionArticulo?.estado === 'RESUELTO'
    && Number.isSafeInteger(id)
    && id > 0
    ? id
    : null
}

const proyectarMaestro = (articulo) => ({
  es_combustible: typeof articulo?.extra?.es_combustible === 'boolean'
    ? articulo.extra.es_combustible
    : undefined,
  imp_interno_monto: articulo?.imp_interno_monto,
  imp_transf_comb: articulo?.imp_transf_comb,
  imp_dioxido_carbono: articulo?.imp_dioxido_carbono,
})

export const leerReglasEconomicasActivas = async ({ db, proveedorId }) => {
  const registros = await db.compras_interpretacion_economica_proveedor.findMany({
    where: { proveedor_id: proveedorId, activo: true },
    select: { destino: true, definicion_json: true },
  })
  return Object.fromEntries(registros
    .filter((registro) => DESTINOS.has(registro.destino))
    .map((registro) => [registro.destino, registro.definicion_json]))
}

export const prepararResolucionesEconomicasConMaestros = ({
  datos,
  reglasEconomicas,
  maestrosPorId,
}) => datos.lineas
  .filter((linea) => articuloIdResuelto(linea) != null
    && linea.resolucionCantidad?.estado === 'CONFIRMADA')
  .map((linea) => {
    const articuloId = articuloIdResuelto(linea)
    const maestro = articuloId == null ? null : maestrosPorId.get(articuloId)
    const resultado = evaluarEconomiaDocumentoCompras({
      linea,
      estructuraColumnasEconomicas: datos.estructuraColumnasEconomicas,
      reglasEconomicas,
      maestroArticulo: proyectarMaestro(maestro),
    })
    return { numeroLinea: linea.numeroLinea, ...resultado }
  })

export const prepararResolucionesEconomicas = async ({ db, datos, proveedorId }) => {
  if (datos?.schemaVersion !== 'compras_documento_v2') return []
  const ids = [...new Set(datos.lineas.map(articuloIdResuelto).filter((id) => id != null))]
  const [reglasEconomicas, articulos] = await Promise.all([
    leerReglasEconomicasActivas({ db, proveedorId }),
    ids.length === 0
      ? []
      : db.compras_articulos_cache.findMany({
          where: { hfsql_articulos_id: { in: ids } },
          select: {
            hfsql_articulos_id: true,
            imp_interno_monto: true,
            imp_transf_comb: true,
            imp_dioxido_carbono: true,
            extra: true,
          },
        }),
  ])
  const maestrosPorId = new Map(articulos.map((articulo) => [articulo.hfsql_articulos_id, articulo]))
  return prepararResolucionesEconomicasConMaestros({ datos, reglasEconomicas, maestrosPorId })
}

const iguales = (a, b) => a === b

const confirmarDestino = ({ propuesta, confirmacion, tipo }) => {
  if (propuesta?.estado !== 'PROPUESTA' || confirmacion?.estado !== 'CONFIRMADA') return null
  const esAjuste = tipo === 'ajuste'
  const campoPropuesto = esAjuste ? 'valorPropuesto' : 'valorUnitarioSesPropuesto'
  const campoConfirmado = esAjuste ? 'valorConfirmado' : 'valorUnitarioSesConfirmado'
  const inmutables = esAjuste
    ? ['netoDocumental', 'valorPropuesto']
    : tipo === 'tributo'
      ? ['valorDocumental', 'magnitudDocumental', 'valorUnitarioSesPropuesto']
      : ['valorUnitarioDocumental', 'valorUnitarioSesPropuesto']
  if (inmutables.some((campo) => !iguales(confirmacion[campo], propuesta[campo]))) return null
  if (confirmacion.motivo !== null || typeof confirmacion[campoConfirmado] !== 'string') return null
  const origenEsperado = confirmacion[campoConfirmado] === propuesta[campoPropuesto]
    ? propuesta.origen
    : 'OPERADOR'
  if (confirmacion.origen !== origenEsperado) return null
  return { ...confirmacion }
}

export const confirmarPropuestaEconomica = ({ propuesta, confirmacion }) => {
  if (propuesta?.estado !== 'PROPUESTA' || propuesta.resolucionEconomica == null
    || confirmacion == null || typeof confirmacion !== 'object' || Array.isArray(confirmacion)) return null
  const esperada = propuesta.resolucionEconomica
  const claves = Object.keys(esperada).sort()
  if (Object.keys(confirmacion).sort().join(',') !== claves.join(',')) return null
  const resultado = {}
  for (const clave of claves) {
    const tipo = clave === 'precioCosto' ? 'precio' : clave === 'ajustePrecisionNeto' ? 'ajuste' : 'tributo'
    const confirmado = confirmarDestino({ propuesta: esperada[clave], confirmacion: confirmacion[clave], tipo })
    if (confirmado == null) return null
    resultado[clave] = confirmado
  }
  return resultado
}

export const obtenerEsCombustibleMaestro = (articulo) => (
  typeof articulo?.extra?.es_combustible === 'boolean' ? articulo.extra.es_combustible : null
)

export default Object.freeze({
  prepararResolucionesEconomicas,
  confirmarPropuestaEconomica,
})
