import Decimal from 'decimal.js'
import { fetchWinDev } from './windevHttp.js'

const PROCESO = 'articulos'
const LOTE_IDS = 2000
const TIMEOUT_PREDETERMINADO_MS = 30000
const MAX_RANGOS_VACIOS_CONSECUTIVOS = 1000
const FRESCURA_PREDETERMINADA_MINUTOS = 10
const CAMPOS_MODELADOS = new Set([
  'hfsql_articulos_id', 'descripcion', 'cod_barras', 'precio_costo',
  'utilidad1', 'utilidad2', 'utilidad3', 'utilidad4', 'utilidad5',
  'alicuota_iva', 'imp_interno_tipo', 'imp_interno_alicuota',
  'imp_interno_monto', 'itc', 'idc', 'fecha_actualizacion',
])

const sincronizacionesEnCurso = new Map()

export class ArticulosSyncError extends Error {
  constructor(message, status = 502) {
    super(message)
    this.name = 'ArticulosSyncError'
    this.status = status
  }
}

const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

// Deliberadamente independiente del análogo en proveedoresSyncService.js: misma forma pragmática,
// sin abstracción compartida entre Proveedores y Artículos.
const enteroPositivoConDefault = (valor, predeterminado) => {
  const numero = Number(valor)
  return Number.isFinite(numero) && numero > 0 ? numero : predeterminado
}

export const obtenerFrescuraArticulosMs = () =>
  enteroPositivoConDefault(
    process.env.ARTICULOS_SYNC_FRESCURA_MINUTOS,
    FRESCURA_PREDETERMINADA_MINUTOS,
  ) * 60 * 1000

export const parsearFechaHfsqlNaive = (valor) => {
  if (typeof valor !== 'string') throw new ArticulosSyncError('fecha_actualizacion no es válida')
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?$/.exec(valor)
  if (!match) throw new ArticulosSyncError('fecha_actualizacion no es válida')
  const [, anio, mes, dia, hora, minuto, segundo, milisegundo = '000'] = match
  const fecha = new Date(Date.UTC(
    Number(anio), Number(mes) - 1, Number(dia), Number(hora),
    Number(minuto), Number(segundo), Number(milisegundo),
  ))
  if (
    fecha.getUTCFullYear() !== Number(anio)
    || fecha.getUTCMonth() + 1 !== Number(mes)
    || fecha.getUTCDate() !== Number(dia)
    || fecha.getUTCHours() !== Number(hora)
    || fecha.getUTCMinutes() !== Number(minuto)
    || fecha.getUTCSeconds() !== Number(segundo)
    || fecha.getUTCMilliseconds() !== Number(milisegundo)
  ) throw new ArticulosSyncError('fecha_actualizacion no es válida')
  return fecha
}

export const formatearFechaHfsql = (fecha) => {
  if (!(fecha instanceof Date) || Number.isNaN(fecha.getTime())) {
    throw new ArticulosSyncError('La fecha incremental no es válida')
  }
  const pad = (valor) => String(valor).padStart(2, '0')
  return `${fecha.getUTCFullYear()}${pad(fecha.getUTCMonth() + 1)}${pad(fecha.getUTCDate())}`
    + `${pad(fecha.getUTCHours())}${pad(fecha.getUTCMinutes())}${pad(fecha.getUTCSeconds())}`
}

const decimalNullable = (valor, { precision, scale, campo }) => {
  if (valor == null) return null
  if ((typeof valor !== 'number' && typeof valor !== 'string') || valor === '') {
    throw new ArticulosSyncError(`${campo} no es numérico`)
  }
  if (typeof valor === 'number' && !Number.isFinite(valor)) {
    throw new ArticulosSyncError(`${campo} no es finito`)
  }
  let decimal
  try {
    decimal = new Decimal(valor)
  } catch {
    throw new ArticulosSyncError(`${campo} no es numérico`)
  }
  if (!decimal.isFinite()) throw new ArticulosSyncError(`${campo} no es finito`)
  const redondeado = decimal.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP)
  const maximo = new Decimal(10).pow(precision - scale).minus(new Decimal(10).pow(-scale))
  if (redondeado.abs().greaterThan(maximo)) throw new ArticulosSyncError(`${campo} excede su precisión`)
  return redondeado.toFixed(scale)
}

const enteroNullable = (valor, campo) => {
  if (valor == null) return null
  if (!Number.isSafeInteger(valor)) throw new ArticulosSyncError(`${campo} no es un entero válido`)
  return valor
}

export const mapearArticuloWinDev = (articulo) => {
  if (!articulo || typeof articulo !== 'object' || Array.isArray(articulo)) {
    throw new ArticulosSyncError('WinDev devolvió un artículo inválido')
  }
  if (!enteroPositivo(articulo.hfsql_articulos_id)) {
    throw new ArticulosSyncError('hfsql_articulos_id no es un entero positivo')
  }
  if (typeof articulo.descripcion !== 'string') {
    throw new ArticulosSyncError('descripcion no es válida')
  }
  const descripcion = articulo.descripcion.trim()
  if (!descripcion || descripcion.length > 150) throw new ArticulosSyncError('descripcion no es válida')
  if (articulo.cod_barras != null && typeof articulo.cod_barras !== 'string') {
    throw new ArticulosSyncError('cod_barras no es válido')
  }
  const codBarras = articulo.cod_barras?.trim() || null
  if (codBarras && codBarras.length > 20) throw new ArticulosSyncError('cod_barras excede 20 caracteres')

  const extra = Object.fromEntries(
    Object.entries(articulo).filter(([campo]) => !CAMPOS_MODELADOS.has(campo)),
  )
  return {
    hfsql_articulos_id: articulo.hfsql_articulos_id,
    descripcion,
    cod_barras: codBarras,
    precio_costo: decimalNullable(articulo.precio_costo, { precision: 19, scale: 6, campo: 'precio_costo' }),
    utilidad_lista_1: decimalNullable(articulo.utilidad1, { precision: 6, scale: 2, campo: 'utilidad1' }),
    utilidad_lista_2: decimalNullable(articulo.utilidad2, { precision: 6, scale: 2, campo: 'utilidad2' }),
    utilidad_lista_3: decimalNullable(articulo.utilidad3, { precision: 6, scale: 2, campo: 'utilidad3' }),
    utilidad_lista_4: decimalNullable(articulo.utilidad4, { precision: 6, scale: 2, campo: 'utilidad4' }),
    utilidad_lista_5: decimalNullable(articulo.utilidad5, { precision: 6, scale: 2, campo: 'utilidad5' }),
    alicuota_iva: decimalNullable(articulo.alicuota_iva, { precision: 5, scale: 2, campo: 'alicuota_iva' }),
    imp_interno_tipo: enteroNullable(articulo.imp_interno_tipo, 'imp_interno_tipo'),
    imp_interno_alicuota: decimalNullable(articulo.imp_interno_alicuota, { precision: 6, scale: 2, campo: 'imp_interno_alicuota' }),
    imp_interno_monto: decimalNullable(articulo.imp_interno_monto, { precision: 19, scale: 6, campo: 'imp_interno_monto' }),
    imp_transf_comb: decimalNullable(articulo.itc, { precision: 19, scale: 6, campo: 'itc' }),
    imp_dioxido_carbono: decimalNullable(articulo.idc, { precision: 19, scale: 6, campo: 'idc' }),
    updated_at_hfsql: parsearFechaHfsqlNaive(articulo.fecha_actualizacion),
    extra: Object.keys(extra).length ? extra : null,
  }
}

const obtenerBaseWinDev = (windevApiUrl) => {
  if (typeof windevApiUrl !== 'string' || !windevApiUrl.trim()) {
    throw new ArticulosSyncError('windevApiUrl empresarial no está configurada', 500)
  }
  let url
  try { url = new URL(windevApiUrl) } catch {
    throw new ArticulosSyncError('windevApiUrl empresarial no es válida', 500)
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new ArticulosSyncError('windevApiUrl empresarial no es válida', 500)
  }
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/apicompras/articulos`
  url.search = ''
  url.hash = ''
  return url
}

const fetchJson = async ({ url, fetchImpl, timeoutMs }) => {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let response
    try { response = await fetchImpl(url.toString(), { signal: controller.signal }) } catch (error) {
      if (error?.name === 'AbortError') throw new ArticulosSyncError('Timeout al consultar artículos en WinDev', 504)
      throw new ArticulosSyncError('No se pudo consultar artículos en WinDev')
    }
    if (!response?.ok) throw new ArticulosSyncError(`WinDev respondió HTTP ${response?.status ?? 'inválido'}`)
    try { return await response.json() } catch {
      throw new ArticulosSyncError('WinDev devolvió JSON inválido')
    }
  } finally {
    clearTimeout(timeoutId)
  }
}

const actualizarStatus = (db, cambios) => db.compras_sync_status.upsert({
  where: { proceso: PROCESO },
  update: { ...cambios, actualizado_en: new Date() },
  create: { proceso: PROCESO, ...cambios, actualizado_en: new Date() },
})

const persistirLote = async (db, articulos) => {
  await db.$transaction(async (tx) => {
    for (const data of articulos) {
      await tx.compras_articulos_cache.upsert({
        where: { hfsql_articulos_id: data.hfsql_articulos_id },
        update: data,
        create: data,
      })
    }
  })
}

const sincronizarInicial = async ({ db, base, fetchImpl, timeoutMs, loteIds, maxVacios }) => {
  const countUrl = new URL(base)
  countUrl.pathname = `${base.pathname}/count`
  const count = await fetchJson({ url: countUrl, fetchImpl, timeoutMs })
  if (!count || !Number.isSafeInteger(count.total) || count.total < 0) {
    throw new ArticulosSyncError('WinDev devolvió un count de artículos inválido')
  }

  let desde = 1
  let procesados = 0
  let vaciosConsecutivos = 0
  while (procesados < count.total) {
    const hasta = desde + loteIds - 1
    const loteUrl = new URL(base)
    loteUrl.pathname = `${base.pathname}/inicial/${desde}/${hasta}`
    const recibidos = await fetchJson({ url: loteUrl, fetchImpl, timeoutMs })
    if (!Array.isArray(recibidos)) throw new ArticulosSyncError('WinDev devolvió un lote de artículos inválido')
    const mapeados = recibidos.map(mapearArticuloWinDev)
    if (mapeados.length) {
      vaciosConsecutivos = 0
      await persistirLote(db, mapeados)
      procesados += mapeados.length
    } else {
      vaciosConsecutivos += 1
      if (vaciosConsecutivos >= maxVacios) {
        throw new ArticulosSyncError('No fue posible alcanzar el total informado por WinDev tras múltiples rangos vacíos')
      }
    }
    desde = hasta + 1
    await actualizarStatus(db, { cursor_actual: String(desde), registros_procesados: procesados })
  }
  return { sincronizados: procesados, tipo: 'completa', desde: null }
}

const sincronizarIncremental = async ({ db, base, fetchImpl, timeoutMs, ultimaFecha }) => {
  const desde = formatearFechaHfsql(ultimaFecha)
  const url = new URL(base)
  url.pathname = `${base.pathname}/sync/${desde}`
  const recibidos = await fetchJson({ url, fetchImpl, timeoutMs })
  if (!Array.isArray(recibidos)) throw new ArticulosSyncError('WinDev devolvió un incremental de artículos inválido')
  const mapeados = recibidos.map(mapearArticuloWinDev)
  if (mapeados.length) await persistirLote(db, mapeados)
  await actualizarStatus(db, { cursor_actual: desde, registros_procesados: mapeados.length })
  return { sincronizados: mapeados.length, tipo: 'incremental', desde }
}

const ejecutarSincronizacion = async ({
  db, windevApiUrl, fetchImpl, timeoutMs, loteIds, maxVacios,
}) => {
  const iniciadoEn = new Date()
  await actualizarStatus(db, {
    estado: 'en_progreso', iniciado_en: iniciadoEn, finalizado_en: null,
    cursor_actual: null, registros_procesados: 0, ultimo_error: null,
  })
  try {
    const agregado = await db.compras_articulos_cache.aggregate({
      _count: { _all: true }, _max: { updated_at_hfsql: true },
    })
    const ultimaFecha = agregado?._max?.updated_at_hfsql
    const incremental = agregado?._count?._all > 0
      && ultimaFecha instanceof Date && !Number.isNaN(ultimaFecha.getTime())
    const base = obtenerBaseWinDev(windevApiUrl)
    const resultado = incremental
      ? await sincronizarIncremental({ db, base, fetchImpl, timeoutMs, ultimaFecha })
      : await sincronizarInicial({ db, base, fetchImpl, timeoutMs, loteIds, maxVacios })
    await actualizarStatus(db, {
      estado: 'completo', finalizado_en: new Date(), total_estimado: resultado.sincronizados,
      registros_procesados: resultado.sincronizados, ultimo_error: null,
    })
    return resultado
  } catch (error) {
    await actualizarStatus(db, { estado: 'error', ultimo_error: error.message, finalizado_en: new Date() })
    throw error
  }
}

export const sincronizarArticulos = ({
  db,
  windevApiUrl,
  postgresDatabase,
  fetchImpl = fetchWinDev,
  timeoutMs = TIMEOUT_PREDETERMINADO_MS,
  loteIds = LOTE_IDS,
  maxVacios = MAX_RANGOS_VACIOS_CONSECUTIVOS,
} = {}) => {
  if (!db) throw new ArticulosSyncError('Prisma empresarial no está disponible', 500)
  if (typeof postgresDatabase !== 'string' || !postgresDatabase) {
    throw new ArticulosSyncError('postgresDatabase empresarial no está configurada', 500)
  }
  if (typeof fetchImpl !== 'function') throw new ArticulosSyncError('fetch no está disponible', 500)
  if (!enteroPositivo(loteIds) || !enteroPositivo(maxVacios) || !enteroPositivo(timeoutMs)) {
    throw new ArticulosSyncError('La configuración de sincronización no es válida', 500)
  }

  const existente = sincronizacionesEnCurso.get(postgresDatabase)
  if (existente) return existente
  const sincronizacion = ejecutarSincronizacion({
    db, windevApiUrl, fetchImpl, timeoutMs, loteIds, maxVacios,
  }).finally(() => {
    if (sincronizacionesEnCurso.get(postgresDatabase) === sincronizacion) {
      sincronizacionesEnCurso.delete(postgresDatabase)
    }
  })
  sincronizacionesEnCurso.set(postgresDatabase, sincronizacion)
  return sincronizacion
}

// Frescura bajo demanda al abrir/recargar una revisión (mismo patrón pragmático que
// asegurarProveedoresActualizados en proveedoresSyncService.js, sin abstraerlo en común):
// si el caché está vigente no hace nada; si está vencido o vacío, delega en la
// sincronización ya existente (con su propia coalescencia por postgresDatabase); si WinDev
// falla, nunca lanza — devuelve un estado explícito para seguir sirviendo el caché anterior.
export const asegurarArticulosActualizados = async ({
  db,
  windevApiUrl,
  postgresDatabase,
  fetchImpl = fetchWinDev,
  ahora = new Date(),
} = {}) => {
  if (!db) throw new ArticulosSyncError('Prisma empresarial no está disponible', 500)

  const [cantidad, status] = await Promise.all([
    db.compras_articulos_cache.count(),
    db.compras_sync_status.findUnique({ where: { proceso: PROCESO } }),
  ])
  const ultimaSincronizacionExitosa = status?.finalizado_en
  const cacheVigente = cantidad > 0
    && ultimaSincronizacionExitosa != null
    && ahora.getTime() - ultimaSincronizacionExitosa.getTime() < obtenerFrescuraArticulosMs()

  if (cacheVigente) {
    return { sincronizado: false, motivo: 'cache_vigente' }
  }

  try {
    return {
      sincronizado: true,
      ...(await sincronizarArticulos({ db, windevApiUrl, postgresDatabase, fetchImpl })),
    }
  } catch (error) {
    return {
      sincronizado: false,
      usandoCacheAnterior: true,
      error,
    }
  }
}
