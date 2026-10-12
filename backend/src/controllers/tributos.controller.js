import { fetchWinDev } from '../services/windevHttp.js'
import {
  cargarCatalogoTributarioEmpresa,
  construirUrlCatalogoTributario,
  rolTributarioValido,
} from '../services/catalogoTributarioEmpresaService.js'
import { describirDestinosTributariosEmpresa } from '../services/destinosTributariosEmpresaService.js'

// =============================================================================
// GET /api/tributos
// Catálogo de tributos de la empresa y el estado de sus destinos tributarios (ICL, IDC, IMP_INTERNO)
// validados contra el catálogo actual. La semántica de cada destino la decide sólo esta
// configuración empresarial; el cliente la consume, nunca la define.
// =============================================================================
export const crearGetTributos = ({
  cargarCatalogoTributario = cargarCatalogoTributarioEmpresa,
} = {}) => async (req, res, next) => {
  try {
    const response = await fetchWinDev(construirUrlCatalogoTributario(
      req.contextoEmpresa.windevApiUrl,
      'tributos',
    ))
    const data = await response.json()
    const destinosTributarios = await describirDestinosTributariosEmpresa({
      db: req.prismaEmpresa,
      cargarCatalogo: () => cargarCatalogoTributario({ windevApiUrl: req.contextoEmpresa.windevApiUrl }),
    })
    res.json({ ok: true, data: data || [], destinosTributarios })
  } catch (error) {
    next(error)
  }
}
export const getTributos = crearGetTributos()

// =============================================================================
// GET /api/tributos-roles
// =============================================================================
export const getTributosRoles = async (req, res, next) => {
  try {
    const response = await fetchWinDev(construirUrlCatalogoTributario(
      req.contextoEmpresa.windevApiUrl,
      'tributos-roles',
    ))
    if (response.ok === false) {
      throw new Error(`WinDev rechazó el catálogo de roles tributarios (HTTP ${response.status})`)
    }
    const data = await response.json()
    if (!Array.isArray(data) || !data.every(rolTributarioValido)) {
      throw new Error('WinDev devolvió un catálogo de roles tributarios inválido')
    }
    res.json({ ok: true, data })
  } catch (error) {
    next(error)
  }
}
