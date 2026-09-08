import { evaluarEconomiaDocumentoCompras } from './evaluadorEconomicoDocumentoComprasService.js'

const DESTINOS = new Set(['PRECIO_COSTO', 'IMP_INTERNO', 'ICL', 'IDC'])
const OPERADORES = new Set(['+', '-', '*', '/'])
const MAGNITUDES = new Set(['UNITARIO', 'TOTAL_LINEA'])

export class ReglasEconomicasTransitoriasError extends Error {
  constructor() {
    super('Las reglas económicas transitorias no son válidas')
    this.name = 'ReglasEconomicasTransitoriasError'
    this.status = 400
  }
}

const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const clavesExactas = (valor, claves) => objetoPlano(valor)
  && Object.keys(valor).sort().join(',') === [...claves].sort().join(',')
const columnaValida = (token) => clavesExactas(token, ['encabezado', 'tipo'])
  && token.tipo === 'COLUMNA'
  && typeof token.encabezado === 'string'
  && token.encabezado.trim().length > 0
const operadorValido = (token) => clavesExactas(token, ['tipo', 'valor'])
  && token.tipo === 'OPERADOR'
  && OPERADORES.has(token.valor)

const precioValido = (regla) => clavesExactas(regla, ['tipo', 'tokens', 'version'])
  && regla.version === 1
  && regla.tipo === 'EXPRESION'
  && Array.isArray(regla.tokens)
  && regla.tokens.length > 0
  && regla.tokens.length % 2 === 1
  && regla.tokens.every((token, indice) => (
    indice % 2 === 0 ? columnaValida(token) : operadorValido(token)
  ))

const tributoValido = (regla) => clavesExactas(
  regla, ['encabezado', 'magnitud', 'tipo', 'version'],
) && regla.version === 1
  && regla.tipo === 'COLUMNA'
  && typeof regla.encabezado === 'string'
  && regla.encabezado.trim().length > 0
  && MAGNITUDES.has(regla.magnitud)

export const validarReglasEconomicasTransitorias = (reglas) => {
  if (!objetoPlano(reglas) || Object.keys(reglas).some((destino) => !DESTINOS.has(destino))) {
    throw new ReglasEconomicasTransitoriasError()
  }
  for (const [destino, regla] of Object.entries(reglas)) {
    const valida = destino === 'PRECIO_COSTO' ? precioValido(regla) : tributoValido(regla)
    if (!valida) throw new ReglasEconomicasTransitoriasError()
  }
  return structuredClone(reglas)
}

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

export const prepararRevisionEconomica = async ({
  db,
  datos,
  proveedorId,
  reglasEconomicasTransitorias = {},
}) => {
  if (datos?.schemaVersion !== 'compras_documento_v2') {
    return { reglasEconomicas: {}, propuestasEconomicas: [] }
  }
  const transitorias = validarReglasEconomicasTransitorias(reglasEconomicasTransitorias)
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
  const reglasEfectivas = { ...reglasEconomicas, ...transitorias }
  const propuestasEconomicas = prepararResolucionesEconomicasConMaestros({
    datos,
    reglasEconomicas: reglasEfectivas,
    maestrosPorId,
  })
  return { reglasEconomicas: reglasEfectivas, propuestasEconomicas }
}

export const prepararResolucionesEconomicas = async (entrada) => {
  const { propuestasEconomicas } = await prepararRevisionEconomica(entrada)
  return propuestasEconomicas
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
