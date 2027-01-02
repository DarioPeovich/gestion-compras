import { consultarComposicionSaldos, consultarHistorialCuentaCorriente } from '../services/cuentaCorrienteService.js'
import { interpretarId } from '../services/detalleComprobanteService.js'
import { ConsultaComprobantesError, interpretarConsulta } from '../services/listadoComprobantesService.js'
import { asegurarProveedoresActualizados } from '../services/proveedoresSyncService.js'
import {
  buscarProveedoresEnCache,
  MINIMO_BUSQUEDA_PROVEEDORES,
} from '../services/proveedoresBusquedaService.js'

export const getProveedores = async (req, res, next) => {
  try {
    const resultadoSync = await asegurarProveedoresActualizados({
      db: req.prismaEmpresa,
      windevApiUrl: req.contextoEmpresa.windevApiUrl,
      postgresDatabase: req.contextoEmpresa.postgresDatabase,
    })
    if (resultadoSync.usandoCacheAnterior) {
      console.error(
        `[proveedores] No se pudo actualizar la cache de ${req.contextoEmpresa.postgresDatabase}; se utilizará el estado local`,
      )
    }

    const proveedores = await req.prismaEmpresa.compras_proveedores.findMany({
      orderBy: { razon_social: 'asc' }
    })
    res.json({ ok: true, data: proveedores })
  } catch (error) {
    next(error)
  }
}

export const getProveedorById = async (req, res, next) => {
  try {
    const { id } = req.params
    const proveedor = await req.prismaEmpresa.compras_proveedores.findUnique({
      where: { id: parseInt(id) }
    })
    if (!proveedor) {
      const err = new Error('Proveedor no encontrado')
      err.status = 404
      return next(err)
    }
    res.json({ ok: true, data: proveedor })
  } catch (error) {
    next(error)
  }
}

export const createProveedor = async (req, res, next) => {
  try {
    const proveedor = await req.prismaEmpresa.compras_proveedores.create({
      data: req.body
    })
    res.status(201).json({ ok: true, data: proveedor })
  } catch (error) {
    next(error)
  }
}

export const updateProveedor = async (req, res, next) => {
  try {
    const { id } = req.params
    const proveedor = await req.prismaEmpresa.compras_proveedores.update({
      where: { id: parseInt(id) },
      data: req.body
    })
    res.json({ ok: true, data: proveedor })
  } catch (error) {
    next(error)
  }
}

export const buscarProveedores = async (req, res, next) => {
  try {
    const consulta = String(req.query.q ?? '').trim()
    if (consulta.length < MINIMO_BUSQUEDA_PROVEEDORES) {
      return res.status(400).json({
        ok: false,
        error: `La búsqueda debe contener al menos ${MINIMO_BUSQUEDA_PROVEEDORES} caracteres`,
      })
    }

    const resultadoSync = await asegurarProveedoresActualizados({
      db: req.prismaEmpresa,
      windevApiUrl: req.contextoEmpresa.windevApiUrl,
      postgresDatabase: req.contextoEmpresa.postgresDatabase,
    })
    if (resultadoSync.usandoCacheAnterior) {
      console.error(
        `[proveedores] No se pudo actualizar la cache de ${req.contextoEmpresa.postgresDatabase} para la búsqueda; se utilizará el estado local`,
      )
    }

    const proveedores = await buscarProveedoresEnCache(req.prismaEmpresa, consulta)
    res.json({ ok: true, data: proveedores })
  } catch (error) {
    next(error)
  }
}

// Cuenta Corriente (documento 14, sección 30): sólo lectura del maestro local y de la empresa autenticada, sin sincronizar con Gestión Ventas.
export const buscarProveedoresCuentaCorriente = async (req, res, next) => {
  try {
    const consulta = String(req.query.q ?? '').trim()
    if (consulta.length < MINIMO_BUSQUEDA_PROVEEDORES) {
      return res.status(400).json({ ok: false, error: `La búsqueda debe contener al menos ${MINIMO_BUSQUEDA_PROVEEDORES} caracteres` })
    }
    res.json({ ok: true, data: await buscarProveedoresEnCache(req.prismaEmpresa, consulta, { conHistorial: true }) })
  } catch (error) {
    next(error)
  }
}

export const obtenerComposicionSaldos = async (req, res, next) => {
  try {
    const id = interpretarId(req.params.id, 'El proveedor solicitado no es válido.')
    const data = await consultarComposicionSaldos(req.prismaEmpresa, id)
    if (!data) return res.status(404).json({ ok: false, error: 'El proveedor no está disponible.' })
    res.json({ ok: true, data })
  } catch (error) {
    if (error instanceof ConsultaComprobantesError) return res.status(error.status).json({ ok: false, error: error.message })
    next(error)
  }
}

export const obtenerHistorialCuentaCorriente = async (req, res, next) => {
  try {
    const id = interpretarId(req.params.id, 'El proveedor solicitado no es válido.')
    // Las fechas se validan con las mismas reglas que el listado de Comprobantes; sin ellas es todo el historial.
    const { desde, hasta } = interpretarConsulta({ desde: req.query.desde, hasta: req.query.hasta })
    const data = await consultarHistorialCuentaCorriente(req.prismaEmpresa, id, { desde, hasta })
    if (!data) return res.status(404).json({ ok: false, error: 'El proveedor no está disponible.' })
    res.json({ ok: true, data })
  } catch (error) {
    if (error instanceof ConsultaComprobantesError) return res.status(error.status).json({ ok: false, error: error.message })
    next(error)
  }
}
