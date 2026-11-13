import { proveedoresService } from './api.js'
import apiClient from './apiClient.js'
import { articulosService } from './articulosService.js'
import {
  AdaptadorDocumentoComprobanteError,
  cargarContextoSesDocumento,
  crearPrecargaComprobanteDesdeDocumento,
  tienePieV2Vigente,
  validarDocumentoResueltoParaPrecarga,
} from './adaptadorDocumentoComprobante.js'
import { crearDtoNuevoComprobanteDesdeRevisionV2 } from './adaptadorRevisionV2Comprobante.js'
import { obtenerRevision } from './documentosComprasService.js'
import { obtenerCatalogoTributarioConDestinos, obtenerTributosRoles } from './tributosService.js'

export class PrecargaDocumentoComprobanteError extends Error {
  constructor(codigo, message, causa = null) {
    super(message)
    this.name = 'PrecargaDocumentoComprobanteError'
    this.codigo = codigo
    this.causa = causa
  }
}
const errorFuncional = (codigo, message, causa) => (
  new PrecargaDocumentoComprobanteError(codigo, message, causa)
)

const leerCatalogo = async (path, mensaje) => {
  const response = await apiClient(path)
  if (!response.ok) throw new Error(mensaje)
  const data = await response.json()
  if (!Array.isArray(data?.data)) throw new Error(mensaje)
  return data.data
}

const cargarTiposComprobanteReal = () => leerCatalogo(
  '/comprobantes/tipos',
  'No se pudo cargar el catálogo de tipos de comprobante',
)

export const obtenerTiposIva = () => leerCatalogo(
  '/iva-tipos',
  'No se pudo cargar el catálogo de IVA',
)

const normalizarFichaArticulo = (respuesta, articuloId) => {
  const contenido = respuesta?.data ?? respuesta
  const lista = Array.isArray(contenido) ? contenido : contenido ? [contenido] : []
  const coincidencias = lista.filter((articulo) => Number(articulo?.articulos_id) === articuloId)
  if (coincidencias.length !== 1) throw new Error('La ficha SES del artículo no es única')
  return coincidencias[0]
}

const listaDeFichas = (respuesta) => {
  const contenido = respuesta?.data ?? respuesta
  return Array.isArray(contenido) ? contenido : contenido ? [contenido] : []
}

// Misma regla que Review: el Pack Compra vive en la relación proveedor-artículo, que sólo aparece al consultar con el
// proveedor del comprobante. Si esa consulta no devuelve ficha (primera vinculación) se usa la ficha general
// (proveedor 0) declarando `relacion_existe:false` y sin Pack Compra maestro. Un error de red/servidor se propaga:
// nunca se interpreta como relación inexistente.
export const cargarArticuloConFallbackRelacion = async (buscarPorId, { proveedorId, articuloId }) => {
  const especifica = await buscarPorId(articuloId, proveedorId)
  if (listaDeFichas(especifica).length > 0) return normalizarFichaArticulo(especifica, articuloId)
  const general = normalizarFichaArticulo(await buscarPorId(articuloId, 0), articuloId)
  return { ...general, relacion_existe: false, pack_compra: null, artic_proveed_id: null }
}

const cargarArticuloReal = (identidad) => cargarArticuloConFallbackRelacion(
  (articuloId, proveedorId) => articulosService.buscarPorId(articuloId, proveedorId),
  identidad,
)

const uidRuntime = () => globalThis.crypto.randomUUID()

const DEPENDENCIAS_REALES = Object.freeze({
  cargarRevision: obtenerRevision,
  cargarTiposComprobante: cargarTiposComprobanteReal,
  cargarTiposIva: obtenerTiposIva,
  cargarTributos: obtenerCatalogoTributarioConDestinos,
  cargarTributosRoles: obtenerTributosRoles,
  cargarProveedorPorId: proveedoresService.getById,
  cargarArticuloPorId: cargarArticuloReal,
  generarUid: uidRuntime,
  obtenerAhora: () => new Date(),
})

const cargarCatalogoSeguro = async (cargador, codigo, mensaje) => {
  try {
    const catalogo = await cargador()
    if (!Array.isArray(catalogo) || catalogo.length === 0) throw new Error('Catálogo vacío')
    return catalogo
  } catch (cause) {
    throw errorFuncional(codigo, mensaje, cause)
  }
}

export const prepararPrecargaDocumentoComprobante = async (
  documentoId,
  dependencias = {},
) => {
  if (typeof documentoId !== 'string' || documentoId.trim() === '') {
    throw errorFuncional('DOCUMENTO_ID_INVALIDO', 'El identificador del documento no es válido')
  }
  const deps = { ...DEPENDENCIAS_REALES, ...dependencias }

  let revision
  try {
    revision = await deps.cargarRevision(documentoId)
  } catch (cause) {
    throw errorFuncional('DOCUMENTO_NO_CARGABLE', 'No se pudo cargar la revisión documental', cause)
  }
  if (!revision?.documento || !revision?.datos) {
    throw errorFuncional('DOCUMENTO_NO_CARGABLE', 'La revisión documental no tiene un contrato válido')
  }
  if (revision.documento.estado !== 'PENDIENTE') {
    throw errorFuncional('DOCUMENTO_NO_RESUELTO', 'El documento no está pendiente de registración')
  }
  try {
    validarDocumentoResueltoParaPrecarga(revision.datos)
  } catch (cause) {
    if (cause instanceof AdaptadorDocumentoComprobanteError) throw cause
    throw errorFuncional('DOCUMENTO_NO_RESUELTO', 'La revisión documental no está completamente resuelta', cause)
  }

  const [tiposComprobante, tiposIva, catalogoTributario, tributosRoles] = await Promise.all([
    cargarCatalogoSeguro(
      deps.cargarTiposComprobante,
      'TIPO_NO_CARGABLE',
      'No se pudo cargar el catálogo de tipos de comprobante',
    ),
    cargarCatalogoSeguro(
      deps.cargarTiposIva,
      'IVA_NO_CARGABLE',
      'No se pudo cargar el catálogo de IVA',
    ),
    revision.datos.schemaVersion === 'compras_documento_v2'
      ? cargarCatalogoSeguro(
          async () => {
            // El cargador real devuelve el catálogo con los destinos tributarios validados por el
            // backend; un cargador que sólo entrega la lista no aporta destinos configurados.
            const catalogo = await deps.cargarTributos()
            return Array.isArray(catalogo) ? catalogo : Object.assign(catalogo?.tributos ?? [], {
              destinosTributarios: catalogo?.destinosTributarios ?? null,
            })
          },
          'TRIBUTOS_NO_CARGABLES',
          'No se pudo cargar el catálogo SES de tributos',
        )
      : Promise.resolve([]),
    revision.datos.schemaVersion === 'compras_documento_v2'
      ? cargarCatalogoSeguro(
          deps.cargarTributosRoles,
          'ROLES_TRIBUTARIOS_NO_CARGABLES',
          'No se pudo cargar el catálogo SES de roles tributarios',
        )
      : Promise.resolve([]),
  ])

  const cargarProveedorSeguro = async (proveedorId) => {
    try {
      return await deps.cargarProveedorPorId(proveedorId)
    } catch (cause) {
      throw errorFuncional('PROVEEDOR_NO_CARGABLE', 'No se pudo cargar la ficha SES del proveedor', cause)
    }
  }
  const cargarArticuloSeguro = async (identidad) => {
    try {
      return await deps.cargarArticuloPorId(identidad)
    } catch (cause) {
      throw errorFuncional('ARTICULO_NO_CARGABLE', 'No se pudo cargar una ficha SES de artículo', cause)
    }
  }

  let contexto
  try {
    contexto = await cargarContextoSesDocumento({
      datos: revision.datos,
      cargarProveedorPorId: cargarProveedorSeguro,
      cargarArticuloPorId: cargarArticuloSeguro,
    })
  } catch (cause) {
    if (
      cause instanceof AdaptadorDocumentoComprobanteError
      || cause instanceof PrecargaDocumentoComprobanteError
    ) throw cause
    throw errorFuncional('ADAPTACION_INVALIDA', 'No se pudo enriquecer el documento con datos SES', cause)
  }

  // Review V2 confirmado (pie V2 vigente) → DTO directo desde el resultado V2; si no, la precarga
  // histórica. Mismo contrato de hidratación para NuevoComprobante en ambos casos.
  const crearDto = tienePieV2Vigente(revision.datos) ? crearDtoNuevoComprobanteDesdeRevisionV2 : crearPrecargaComprobanteDesdeDocumento
  try {
    return crearDto({
      documento: revision.documento,
      datos: revision.datos,
      tiposComprobante,
      tiposIva,
      proveedor: contexto.proveedor,
      articulosPorId: contexto.articulosPorId,
      tributos: [...catalogoTributario],
      tributosRoles,
      destinosTributarios: catalogoTributario.destinosTributarios ?? null,
      generarUid: deps.generarUid,
      ahora: deps.obtenerAhora(),
    })
  } catch (cause) {
    if (cause instanceof AdaptadorDocumentoComprobanteError) throw cause
    throw errorFuncional('ADAPTACION_INVALIDA', 'No se pudo construir la precarga del comprobante', cause)
  }
}
