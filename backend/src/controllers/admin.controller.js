import { crearEmpresa, crearUsuario } from '../services/adminService.js'

export const crearControladoresAdmin = ({
  crearEmpresaImpl = crearEmpresa,
  crearUsuarioImpl = crearUsuario,
} = {}) => ({
  altaEmpresa: async (req, res, next) => {
    try {
      const empresa = await crearEmpresaImpl(req.body)
      res.status(201).json({ ok: true, empresa })
    } catch (error) {
      next(error)
    }
  },
  altaUsuario: async (req, res, next) => {
    try {
      const usuario = await crearUsuarioImpl(req.body)
      res.status(201).json({ ok: true, usuario })
    } catch (error) {
      next(error)
    }
  },
})

export const { altaEmpresa, altaUsuario } = crearControladoresAdmin()
