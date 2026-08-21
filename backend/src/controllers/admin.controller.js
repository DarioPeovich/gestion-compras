import {
  actualizarEmpresa,
  actualizarUsuario,
  cambiarEstadoEmpresa as cambiarEstadoEmpresaService,
  cambiarEstadoUsuario as cambiarEstadoUsuarioService,
  crearEmpresa,
  crearUsuario,
  listarEmpresas as listarEmpresasService,
  listarUsuarios as listarUsuariosService,
  obtenerEmpresa as obtenerEmpresaService,
  obtenerUsuario as obtenerUsuarioService,
} from '../services/adminService.js'

export const crearControladoresAdmin = ({
  crearEmpresaImpl = crearEmpresa,
  crearUsuarioImpl = crearUsuario,
  listarEmpresasImpl = listarEmpresasService,
  obtenerEmpresaImpl = obtenerEmpresaService,
  actualizarEmpresaImpl = actualizarEmpresa,
  cambiarEstadoEmpresaImpl = cambiarEstadoEmpresaService,
  listarUsuariosImpl = listarUsuariosService,
  obtenerUsuarioImpl = obtenerUsuarioService,
  actualizarUsuarioImpl = actualizarUsuario,
  cambiarEstadoUsuarioImpl = cambiarEstadoUsuarioService,
} = {}) => ({
  listarEmpresas: async (req, res, next) => {
    try {
      res.json({ ok: true, empresas: await listarEmpresasImpl() })
    } catch (error) {
      next(error)
    }
  },
  obtenerEmpresa: async (req, res, next) => {
    try {
      res.json({ ok: true, empresa: await obtenerEmpresaImpl(req.params.id) })
    } catch (error) {
      next(error)
    }
  },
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
  editarEmpresa: async (req, res, next) => {
    try {
      const empresa = await actualizarEmpresaImpl(req.params.id, req.body)
      res.json({ ok: true, empresa })
    } catch (error) {
      next(error)
    }
  },
  cambiarEstadoEmpresa: async (req, res, next) => {
    try {
      const empresa = await cambiarEstadoEmpresaImpl(req.params.id, req.body)
      res.json({ ok: true, empresa })
    } catch (error) {
      next(error)
    }
  },
  listarUsuarios: async (req, res, next) => {
    try {
      res.json({ ok: true, usuarios: await listarUsuariosImpl() })
    } catch (error) {
      next(error)
    }
  },
  obtenerUsuario: async (req, res, next) => {
    try {
      res.json({ ok: true, usuario: await obtenerUsuarioImpl(req.params.id) })
    } catch (error) {
      next(error)
    }
  },
  editarUsuario: async (req, res, next) => {
    try {
      const usuario = await actualizarUsuarioImpl(req.params.id, req.body)
      res.json({ ok: true, usuario })
    } catch (error) {
      next(error)
    }
  },
  cambiarEstadoUsuario: async (req, res, next) => {
    try {
      const usuario = await cambiarEstadoUsuarioImpl(req.params.id, req.body)
      res.json({ ok: true, usuario })
    } catch (error) {
      next(error)
    }
  },
})

export const {
  altaEmpresa,
  altaUsuario,
  cambiarEstadoEmpresa,
  cambiarEstadoUsuario,
  editarEmpresa,
  editarUsuario,
  listarEmpresas,
  listarUsuarios,
  obtenerEmpresa,
  obtenerUsuario,
} = crearControladoresAdmin()
