import prismaGlobal from '../config/prismaGlobal.js'
import { CODIGO_COMPRAS_NO_DISPONIBLE, crearLlamadaCompras, respuestaNoDisponible } from './delegacionCompras.js'

// Parámetros y mantenimiento en la instancia de cada empresa (documento 10, sección 20.8): el catálogo de parámetros es de la versión comercial y el
// registro de peticiones en curso vive en el proceso de la instancia que las atiende. SES Central sólo elige a quién preguntar.
const UUID_EN_RUTA = /\/(?:mantenimiento|empresas)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i
const RAIZ_MANTENIMIENTO = /^\/api\/admin\/mantenimiento\/?$/i
export const ESTADO_INSTANCIA_NO_DISPONIBLE = 'NO_DISPONIBLE'

export const crearDelegacionInstancias = ({
  direcciones,
  db = prismaGlobal,
  fetchImpl = fetch,
  tiempoMaximoMs = 30_000,
  registrar = (detalle) => console.error('[central] Instancia de SES Compras no disponible:', detalle),
}) => {
  const llamar = crearLlamadaCompras({ fetchImpl, tiempoMaximoMs })
  const sinInstancia = (instanciaId) => Object.assign(new Error(`La instancia ${instanciaId} no está configurada`), { code: 'INSTANCIA_SIN_DIRECCION' })

  // Devuelve {status, cuerpo}; null si la instancia no responde.
  const intentar = async (instanciaId, req, opciones) => {
    try {
      if (!direcciones[instanciaId]) throw sinInstancia(instanciaId)
      return await llamar(direcciones[instanciaId], req, opciones)
    } catch (error) {
      registrar(`${instanciaId}: ${String(error?.cause?.code ?? error?.code ?? error?.message ?? error)}`)
      return null
    }
  }

  const empresasConInstancia = () => db.sesEmpresa.findMany({ select: { id: true, razonSocial: true, activa: true, instanciaId: true }, orderBy: { razonSocial: 'asc' } })

  // Cada empresa se informa con la fila de SU instancia; si ésta no responde, la empresa figura como no disponible y no oculta a las demás.
  const listar = async (req) => {
    const empresas = await empresasConInstancia()
    const instancias = [...new Set(empresas.map((empresa) => empresa.instanciaId))]
    const respuestas = new Map(await Promise.all(instancias.map(async (id) => [id, await intentar(id, req, { metodo: 'GET', ruta: '/api/admin/mantenimiento' })])))
    // Un 4xx es de la sesión o del pedido y vale para todas; un 5xx es de esa instancia: se la trata como no disponible, igual que si no respondiera.
    const rechazada = [...respuestas.values()].find((r) => r && r.status !== 200 && r.status < 500)
    if (rechazada) return rechazada
    for (const [id, r] of respuestas) if (r && r.status >= 500) { registrar(`${id}: HTTP ${r.status}`); respuestas.set(id, null) }
    if (instancias.length > 0 && [...respuestas.values()].every((r) => r === null)) return null

    const filas = empresas.map((empresa) => {
      const propia = respuestas.get(empresa.instanciaId)?.cuerpo.empresas?.find((fila) => fila.empresaId === empresa.id)
      return { ...(propia ?? {
        empresaId: empresa.id, razonSocial: empresa.razonSocial, activa: empresa.activa, estado: ESTADO_INSTANCIA_NO_DISPONIBLE, segundosRestantes: null, listoEn: null, peticiones: [],
      }), instanciaId: empresa.instanciaId }
    })
    return { status: 200, cuerpo: { ok: true, empresas: filas } }
  }

  // El anuncio general sólo marca filas de ses_global: lo puede hacer cualquier instancia en ejecución; las peticiones en curso se controlan después, por empresa.
  const anunciarTodas = async (req) => {
    const empresas = await empresasConInstancia()
    const instancias = [...new Set(empresas.map((empresa) => empresa.instanciaId))]
    if (instancias.length === 0) return { status: 200, cuerpo: { ok: true, anunciadas: 0, empresas: [] } }
    for (const id of instancias) {
      const respuesta = await intentar(id, req, { cuerpo: req.body })
      if (respuesta === null || respuesta.status >= 500) continue
      if (respuesta.status !== 200) return respuesta
      const lista = await listar(req)
      return lista?.status === 200 ? { status: 200, cuerpo: { ...respuesta.cuerpo, empresas: lista.cuerpo.empresas } } : respuesta
    }
    return null
  }

  const porEmpresa = async (req) => {
    const empresaId = UUID_EN_RUTA.exec(req.originalUrl.split('?')[0])?.[1]
    const empresa = empresaId ? await db.sesEmpresa.findUnique({ where: { id: empresaId }, select: { instanciaId: true } }) : null
    if (!empresa) return { status: 404, cuerpo: { ok: false, error: 'Empresa no encontrada' } }
    return intentar(empresa.instanciaId, req, { cuerpo: req.body })
  }

  return async (req, res, next) => {
    try {
      const ruta = req.originalUrl.split('?')[0]
      const respuesta = RAIZ_MANTENIMIENTO.test(ruta) && req.method === 'GET' ? await listar(req)
        : RAIZ_MANTENIMIENTO.test(ruta) && req.method === 'POST' ? await anunciarTodas(req)
          : await porEmpresa(req)
      if (respuesta === null) return respuestaNoDisponible(res)
      res.status(respuesta.status).json(respuesta.cuerpo)
    } catch (error) {
      next(error)
    }
  }
}

export { CODIGO_COMPRAS_NO_DISPONIBLE }
