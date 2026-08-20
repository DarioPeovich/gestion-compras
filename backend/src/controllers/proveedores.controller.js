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
