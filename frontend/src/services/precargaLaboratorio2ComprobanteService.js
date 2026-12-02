import apiClient from './apiClient.js'
import { proveedoresService } from './api.js'
import { articulosService } from './articulosService.js'
import { obtenerContextoLaboratorio } from './laboratorioIaService.js'
import { obtenerFuenteHidratacionLabo2 } from './laboratorio2Service.js'
import { cargarArticuloConFallbackRelacion, obtenerTiposIva } from './precargaDocumentoComprobanteService.js'
import { obtenerCatalogoTributarioConDestinos, obtenerTributosRoles } from './tributosService.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from './adaptadorLaboratorio2Comprobante.js'

const cargarTiposComprobante = async () => {
  const respuesta = await apiClient('/comprobantes/tipos')
  const datos = await respuesta.json()
  if (!respuesta.ok || !Array.isArray(datos?.data)) throw new Error('No se pudo cargar el catálogo de tipos de comprobante')
  return datos.data
}

const normalizarCatalogoTributos = (catalogo) => (
  Array.isArray(catalogo) ? catalogo : Array.isArray(catalogo?.tributos) ? catalogo.tributos : []
)

export class ProveedorLaboratorio2RequeridoError extends Error {
  constructor(cuit) {
    super(`No se encontró una coincidencia única en SES para el CUIT ${cuit || 'no informado'}. Seleccioná el proveedor.`)
    this.name = 'ProveedorLaboratorio2RequeridoError'
    this.cuit = cuit ?? null
    this.requiereProveedor = true
  }
}

// `fuenteGuardada` (opcional): la fuente COMPACTA_1 ya cargada por quien llama (Review), para no pedirla dos veces.
export const cargarInsumosPrecargaLaboratorio2 = async (documentoId, { proveedorId: proveedorIdOperador = null, fuenteGuardada = null } = {}) => {
  const [fuente, contexto, tiposComprobante, tiposIva, catalogoTributario, tributosRoles] = await Promise.all([
    fuenteGuardada ?? obtenerFuenteHidratacionLabo2(documentoId),
    obtenerContextoLaboratorio(documentoId),
    cargarTiposComprobante(),
    obtenerTiposIva(),
    obtenerCatalogoTributarioConDestinos(),
    obtenerTributosRoles(),
  ])
  const documento = contexto?.documento
  if (documento?.id !== documentoId) throw new Error('El contexto SES no corresponde al documento solicitado')
  const proveedorId = Number(proveedorIdOperador ?? fuente.proveedor?.proveedorId)
  if (!Number.isSafeInteger(proveedorId) || proveedorId <= 0) {
    throw new ProveedorLaboratorio2RequeridoError(fuente.proveedor?.cuit)
  }
  const proveedor = await proveedoresService.getById(proveedorId)
  const idsArticulos = [...new Set((fuente.entrada?.conocidoPorSes?.articulosPorRenglon ?? [])
    .map((item) => item.articuloSesId)
    .filter((id) => Number.isSafeInteger(id) && id > 0))]
  const fichas = await Promise.all(idsArticulos.map(async (articuloId) => [
    articuloId,
    await cargarArticuloConFallbackRelacion(
      (id, idProveedor) => articulosService.buscarPorId(id, idProveedor),
      { proveedorId, articuloId },
    ),
  ]))

  return {
    fuente,
    // Lectura documental (OCR) del contexto, para consulta en la revisión operativa; el adaptador no la usa.
    evidencia: contexto.evidencia ?? null,
    documento,
    proveedor,
    articulosPorId: Object.fromEntries(fichas),
    tiposComprobante,
    tiposIva,
    tributos: normalizarCatalogoTributos(catalogoTributario),
    tributosRoles,
  }
}

export const prepararPrecargaLaboratorio2Comprobante = async (documentoId, opciones) => (
  crearDtoNuevoComprobanteDesdeLaboratorio2(await cargarInsumosPrecargaLaboratorio2(documentoId, opciones))
)
