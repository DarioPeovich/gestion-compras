import {
  actualizarUsuarioEmpresa,
  cambiarEstadoUsuarioEmpresa as cambiarEstadoUsuarioEmpresaService,
  crearUsuarioEmpresa,
  listarUsuariosEmpresa as listarUsuariosEmpresaService,
  obtenerUsuarioEmpresa as obtenerUsuarioEmpresaService,
} from '../services/adminService.js'

const contextoAdministracion = (req) => ({
  empresaId: req.contextoEmpresa.empresaId,
  usuarioAutenticadoId: req.auth.usuarioId,
})

export const crearControladoresUsuariosEmpresa = ({
  listarImpl = listarUsuariosEmpresaService,
  obtenerImpl = obtenerUsuarioEmpresaService,
  crearImpl = crearUsuarioEmpresa,
  actualizarImpl = actualizarUsuarioEmpresa,
  cambiarEstadoImpl = cambiarEstadoUsuarioEmpresaService,
} = {}) => ({
  listar: async (req, res, next) => {
    try {
      res.json({
        ok: true,
        usuarios: await listarImpl(req.contextoEmpresa.empresaId),
      })
    } catch (error) {
      next(error)
    }
  },
  obtener: async (req, res, next) => {
    try {
      res.json({
        ok: true,
        usuario: await obtenerImpl(req.params.id, req.contextoEmpresa.empresaId),
      })
    } catch (error) {
      next(error)
    }
  },
  crear: async (req, res, next) => {
    try {
      const usuario = await crearImpl(req.body, req.contextoEmpresa.empresaId)
      res.status(201).json({ ok: true, usuario })
    } catch (error) {
      next(error)
    }
  },
  actualizar: async (req, res, next) => {
    try {
      const usuario = await actualizarImpl(req.params.id, req.body, contextoAdministracion(req))
      res.json({ ok: true, usuario })
    } catch (error) {
      next(error)
    }
  },
  cambiarEstado: async (req, res, next) => {
    try {
      const usuario = await cambiarEstadoImpl(req.params.id, req.body, contextoAdministracion(req))
      res.json({ ok: true, usuario })
    } catch (error) {
      next(error)
    }
  },
})

export const {
  actualizar,
  cambiarEstado,
  crear,
  listar,
  obtener,
} = crearControladoresUsuariosEmpresa()
