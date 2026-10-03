import { fetchWinDev } from './windevHttp.js'

const PROCESO = 'proveedores'
const FRESCURA_PREDETERMINADA_MINUTOS = 10
const TIMEOUT_PREDETERMINADO_MS = 20000

const sincronizacionesEnCurso = new Map()

const obtenerEnteroPositivo = (valor, predeterminado) => {
  const numero = Number(valor)
  return Number.isFinite(numero) && numero > 0 ? numero : predeterminado
}

export const obtenerFrescuraProveedoresMs = () =>
  obtenerEnteroPositivo(
    process.env.PROVEEDORES_SYNC_FRESCURA_MINUTOS,
    FRESCURA_PREDETERMINADA_MINUTOS
  ) * 60 * 1000

const obtenerTimeoutProveedoresMs = () =>
  obtenerEnteroPositivo(process.env.PROVEEDORES_SYNC_TIMEOUT_MS, TIMEOUT_PREDETERMINADO_MS)

const obtenerWinDevApi = (windevApiUrl) => {
  if (typeof windevApiUrl !== 'string' || windevApiUrl.trim() === '') {
    throw new Error('windevApiUrl empresarial no está configurada')
  }

  let base
  try {
    base = new URL(windevApiUrl)
  } catch {
    throw new Error('windevApiUrl empresarial no tiene un formato válido')
  }

  if (base.protocol !== 'http:' && base.protocol !== 'https:') {
    throw new Error('windevApiUrl empresarial debe utilizar HTTP o HTTPS')
  }

  base.pathname = `${base.pathname.replace(/\/+$/, '')}/apicompras`
  return base
}

export const formatearFechaHFSQL = (fecha) => {
  const pad = (numero) => String(numero).padStart(2, '0')
  return (
    fecha.getFullYear() +
    pad(fecha.getMonth() + 1) +
    pad(fecha.getDate()) +
    pad(fecha.getHours()) +
    pad(fecha.getMinutes()) +
    pad(fecha.getSeconds())
  )
}

const fetchConTimeout = async (url, fetchImpl) => {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), obtenerTimeoutProveedoresMs())
  try {
    return await fetchImpl(url, { signal: controller.signal })
  } finally {
    clearTimeout(timeoutId)
  }
}

const actualizarStatus = (db, cambios) =>
  db.compras_sync_status.upsert({
    where: { proceso: PROCESO },
    update: { ...cambios, actualizado_en: new Date() },
    create: { proceso: PROCESO, ...cambios, actualizado_en: new Date() },
  })

const sincronizar = async ({ db, windevApiUrl, fetchImpl }) => {
  const iniciadoEn = new Date()
  const agregado = await db.compras_proveedores.aggregate({
    _count: { _all: true },
    _max: { updated_at_hfsql: true },
  })
  const cacheVacia = agregado._count._all === 0
  const desde = cacheVacia || !agregado._max.updated_at_hfsql
    ? ''
    : formatearFechaHFSQL(agregado._max.updated_at_hfsql)

  await actualizarStatus(db, {
    estado: 'en_progreso',
    iniciado_en: iniciadoEn,
    cursor_actual: desde || null,
    registros_procesados: 0,
    ultimo_error: null,
  })

  try {
    const url = obtenerWinDevApi(windevApiUrl)
    url.pathname = `${url.pathname}/proveedores/sync/${desde}`
    const response = await fetchConTimeout(url.toString(), fetchImpl)
    if (!response.ok) {
      throw new Error(`Error al llamar a WinDev API (HTTP ${response.status})`)
    }

    const proveedores = await response.json()
    if (!Array.isArray(proveedores)) {
      throw new Error('WinDev devolvió un formato inválido para proveedores')
    }

    for (const proveedor of proveedores) {
      const data = {
        razon_social: proveedor.razon_social.trim(),
        cuit: proveedor.cuit_nro == null ? null : String(proveedor.cuit_nro),
        direccion: proveedor.direccion ? proveedor.direccion.trim() : null,
        email: proveedor.email ? proveedor.email.trim() : null,
        telefono: proveedor.telefono ? proveedor.telefono.trim() : null,
        updated_at_hfsql: new Date(proveedor.fecha_modificacion),
      }
      await db.compras_proveedores.upsert({
        where: { hfsql_proveedores_id: proveedor.hfsql_proveedores_id },
        update: data,
        create: {
          hfsql_proveedores_id: proveedor.hfsql_proveedores_id,
          ...data,
        },
      })
    }

    const finalizadoEn = new Date()
    await actualizarStatus(db, {
      estado: 'completo',
      cursor_actual: desde || null,
      total_estimado: proveedores.length,
      registros_procesados: proveedores.length,
      finalizado_en: finalizadoEn,
      ultimo_error: null,
    })

    return {
      sincronizados: proveedores.length,
      tipo: cacheVacia ? 'completa' : 'incremental',
      desde: desde || null,
    }
  } catch (error) {
    await actualizarStatus(db, {
      estado: 'error',
      ultimo_error: error.message,
    })
    throw error
  }
}

export const sincronizarProveedores = async ({
  db,
  windevApiUrl,
  postgresDatabase,
  fetchImpl = fetchWinDev,
} = {}) => {
  if (!db) throw new Error('Prisma empresarial no está disponible')
  if (typeof postgresDatabase !== 'string' || postgresDatabase === '') {
    throw new Error('postgresDatabase empresarial no está configurada')
  }

  const sincronizacionExistente = sincronizacionesEnCurso.get(postgresDatabase)
  if (sincronizacionExistente) return sincronizacionExistente

  const sincronizacion = sincronizar({ db, windevApiUrl, fetchImpl }).finally(() => {
    if (sincronizacionesEnCurso.get(postgresDatabase) === sincronizacion) {
      sincronizacionesEnCurso.delete(postgresDatabase)
    }
  })
  sincronizacionesEnCurso.set(postgresDatabase, sincronizacion)
  return sincronizacion
}

export const asegurarProveedoresActualizados = async ({
  db,
  windevApiUrl,
  postgresDatabase,
  fetchImpl = fetchWinDev,
  ahora = new Date(),
} = {}) => {
  if (!db) throw new Error('Prisma empresarial no está disponible')

  const [cantidad, status] = await Promise.all([
    db.compras_proveedores.count(),
    db.compras_sync_status.findUnique({ where: { proceso: PROCESO } }),
  ])
  const ultimaSincronizacionExitosa = status?.finalizado_en
  const cacheVigente =
    cantidad > 0 &&
    ultimaSincronizacionExitosa &&
    ahora.getTime() - ultimaSincronizacionExitosa.getTime() < obtenerFrescuraProveedoresMs()

  if (cacheVigente) {
    return { sincronizado: false, motivo: 'cache_vigente' }
  }

  try {
    return {
      sincronizado: true,
      ...(await sincronizarProveedores({
        db,
        windevApiUrl,
        postgresDatabase,
        fetchImpl,
      })),
    }
  } catch (error) {
    return {
      sincronizado: false,
      usandoCacheAnterior: true,
      error,
    }
  }
}
