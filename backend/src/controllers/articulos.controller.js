import { fetchWinDev } from '../services/windevHttp.js'

const construirUrlArticulos = (windevApiUrl, segmentos) => {
  if (typeof windevApiUrl !== 'string' || windevApiUrl.trim() === '') {
    throw new Error('windevApiUrl empresarial no está configurada')
  }

  let url
  try {
    url = new URL(windevApiUrl)
  } catch {
    throw new Error('windevApiUrl empresarial no tiene un formato válido')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('windevApiUrl empresarial debe utilizar HTTP o HTTPS')
  }

  const rutaBase = url.pathname.replace(/\/+$/, '')
  const rutaArticulos = segmentos.map((segmento) => encodeURIComponent(segmento)).join('/')
  url.pathname = `${rutaBase}/apicompras/articulos/${rutaArticulos}`
  return url.toString()
}

const esperar = (milisegundos) => new Promise((resolve) => setTimeout(resolve, milisegundos))

const contieneArticulo = (data, articuloId) => {
  const articulos = Array.isArray(data) ? data : data ? [data] : []
  return articulos.some(
    (articulo) => Number(articulo?.articulos_id) === Number(articuloId),
  )
}

const consultarFichaGeneral = async (url, articuloId) => {
  const pausas = [0, 50, 150]
  let ultimoError

  for (const pausa of pausas) {
    if (pausa > 0) await esperar(pausa)

    try {
      const response = await fetchWinDev(url)
      if (!response.ok) {
        ultimoError = new Error('Error al llamar a WinDev API')
        continue
      }

      const data = await response.json()
      if (contieneArticulo(data, articuloId)) return data
      ultimoError = new Error('WinDev no devolvió la ficha general solicitada')
    } catch (error) {
      ultimoError = error
    }
  }

  throw ultimoError ?? new Error('Error al llamar a WinDev API')
}

// El navegador envía el ID local (PostgreSQL) del proveedor; WinDev espera el ID HFSQL. Proveedor 0 conserva la búsqueda sobre el
// catálogo general. Devuelve el ID HFSQL, o null si ya respondió el error (la traducción usa el Prisma de la empresa autenticada).
const traducirProveedorAHfsql = async (req, res, proveedorId) => {
  const proveedorLocalId = Number(proveedorId)
  if (!Number.isSafeInteger(proveedorLocalId) || proveedorLocalId < 0) {
    res.status(400).json({ ok: false, error: 'proveedorId debe ser un entero no negativo' })
    return null
  }
  if (proveedorLocalId === 0) return 0

  const proveedor = await req.prismaEmpresa.compras_proveedores.findUnique({
    where: { id: proveedorLocalId },
    select: { hfsql_proveedores_id: true },
  })
  if (!proveedor) {
    res.status(404).json({ ok: false, error: 'Proveedor no encontrado' })
    return null
  }
  const proveedorHfsqlId = Number(proveedor.hfsql_proveedores_id)
  if (!Number.isInteger(proveedorHfsqlId) || proveedorHfsqlId <= 0) {
    res.status(422).json({ ok: false, error: 'El proveedor no tiene un ID HFSQL válido asociado' })
    return null
  }
  return proveedorHfsqlId
}

export const buscarPorCodigoProveedor = async (req, res, next) => {
  try {
    const { proveedorId, codigo } = req.params
    const proveedorHfsqlId = await traducirProveedorAHfsql(req, res, proveedorId)
    if (proveedorHfsqlId == null) return
    const url = construirUrlArticulos(req.contextoEmpresa.windevApiUrl, [
      'por-proveedor',
      proveedorHfsqlId,
      codigo,
    ])

    const response = await fetchWinDev(url)
    if (!response.ok) throw new Error('Error al llamar a WinDev API')

    const data = await response.json()
    res.json({ ok: true, data })
  } catch (error) {
    next(error)
  }
}

export const buscarPorCodigoBarras = async (req, res, next) => {
  try {
    const { proveedorId, codBarras } = req.params
    const proveedorHfsqlId = await traducirProveedorAHfsql(req, res, proveedorId)
    if (proveedorHfsqlId == null) return
    const url = construirUrlArticulos(req.contextoEmpresa.windevApiUrl, [
      'por-codigo-barras',
      proveedorHfsqlId,
      codBarras,
    ])

    const response = await fetchWinDev(url)
    if (!response.ok) throw new Error('Error al llamar a WinDev API')

    const data = await response.json()
    res.json({ ok: true, data })
  } catch (error) {
    next(error)
  }
}

export const buscarPorCodigoSes = async (req, res, next) => {
  try {
    const { proveedorId, articuloId } = req.params
    const articuloSesId = Number(articuloId)

    if (!Number.isSafeInteger(articuloSesId) || articuloSesId <= 0) {
      return res.status(400).json({
        ok: false,
        error: 'articuloId debe ser un entero positivo',
      })
    }

    const proveedorHfsqlId = await traducirProveedorAHfsql(req, res, proveedorId)
    if (proveedorHfsqlId == null) return

    const url = construirUrlArticulos(req.contextoEmpresa.windevApiUrl, [
      'por-codigo-ses',
      proveedorHfsqlId,
      articuloSesId,
    ])
    const response = await fetchWinDev(url)
    if (!response.ok) throw new Error('Error al llamar a WinDev API')

    const data = await response.json()
    if (!Array.isArray(data)) {
      return res.status(502).json({
        ok: false,
        error: 'WinDev devolvió un formato inválido para la búsqueda por Código SES',
      })
    }

    res.json({ ok: true, data })
  } catch (error) {
    next(error)
  }
}

export const buscarPorDescripcion = async (req, res, next) => {
  try {
    const { proveedorId } = req.params
    const { texto } = req.query
    const proveedorHfsqlId = await traducirProveedorAHfsql(req, res, proveedorId)
    if (proveedorHfsqlId == null) return
    const url = construirUrlArticulos(req.contextoEmpresa.windevApiUrl, [
      'por-descripcion',
      proveedorHfsqlId,
      texto,
    ])
    const response = await fetchWinDev(url)
    if (!response.ok) throw new Error('Error al llamar a WinDev API')
    const data = await response.json()
    res.json({ ok: true, data })
  } catch (error) {
    next(error)
  }
}
export const buscarPorId = async (req, res, next) => {
  try {
    const { proveedorId, articuloId } = req.params
    const proveedorLocalId = Number(proveedorId)
    let proveedorHfsqlId = 0

    // Proveedor 0 solicita explícitamente la ficha general. Para cualquier otro valor se
    // conserva el contrato V1: el ID local se traduce al proveedor HFSQL correspondiente.
    if (proveedorLocalId !== 0) {
      const proveedor = await req.prismaEmpresa.compras_proveedores.findUnique({
        where: { id: proveedorLocalId },
        select: { hfsql_proveedores_id: true },
      })
      if (!proveedor) {
        return res.status(404).json({
          ok: false,
          error: 'Proveedor no encontrado',
        })
      }

      proveedorHfsqlId = Number(proveedor.hfsql_proveedores_id)
      if (!Number.isInteger(proveedorHfsqlId) || proveedorHfsqlId <= 0) {
        return res.status(422).json({
          ok: false,
          error: 'El proveedor no tiene un ID HFSQL válido asociado',
        })
      }
    }

    const url = construirUrlArticulos(req.contextoEmpresa.windevApiUrl, [
      'por-id',
      proveedorHfsqlId,
      articuloId,
    ])
    const data = proveedorHfsqlId === 0
      ? await consultarFichaGeneral(url, articuloId)
      : await (async () => {
          const response = await fetchWinDev(url)
          if (!response.ok) throw new Error('Error al llamar a WinDev API')
          return response.json()
        })()
    res.json({ ok: true, data })
  } catch (error) {
    next(error)
  }
}
