import laboratorioIaService from '../services/laboratorioIaService.js'

// Laboratorio IA (experimental): sólo lectura sobre la base de la empresa autenticada.
export const crearLaboratorioIaController = ({ service = laboratorioIaService } = {}) => ({
  listarDocumentos: async (req, res, next) => {
    try {
      res.json({ ok: true, documentos: await service.listarDocumentos({ db: req.prismaEmpresa }) })
    } catch (error) {
      next(error)
    }
  },

  obtenerContexto: async (req, res, next) => {
    try {
      res.json({ ok: true, ...(await service.obtenerContexto({ db: req.prismaEmpresa, id: req.params.id })) })
    } catch (error) {
      next(error)
    }
  },
})

export const { listarDocumentos, obtenerContexto } = crearLaboratorioIaController()
