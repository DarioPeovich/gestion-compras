import { fetchWinDev } from './windevHttp.js'
import { normalizarCodigoProveedor } from '../utils/normalizacionArticulosProveedor.js'

// Cliente Node del procedimiento WebDev `POST /apicompras/articulos-proveedores/actualizar` y de las lecturas de verificación
// (`GET /apicompras/articulos/por-id/{proveedorId}/{articuloId}` y `.../por-proveedor/{proveedorId}/{codigo}`). El contrato
// vigente está en docs/01-Backend/05-Integracion-Node-WinDev.md. HFSQL es el maestro: este módulo no escribe en PostgreSQL.
//
// Reglas del contrato que este módulo hace cumplir:
//  - un único elemento por solicitud;
//  - HTTP 200 NO basta: el éxito exige `ok: true` y `procesados: 1`;
//  - `codigoProveedor` sólo se envía cuando `actualizarCodigoProveedor` es verdadero; `"0"` representa ausencia de código;
//  - un conflicto de código NO modifica datos y NO se resuelve solo: la reasignación exige autorización expresa y
//    `articuloAnteriorID` igual al `articuloActualID` informado por WebDev;
//  - el endpoint no recibe identificador de operación: ante una respuesta incierta no se reintenta a ciegas, se reconcilia.

export const RUTA_ACTUALIZAR_RELACION = '/apicompras/articulos-proveedores/actualizar'
export const TIMEOUT_ACTUALIZAR_RELACION_MS = 8000
export const LONGITUD_MAXIMA_CODIGO_PROVEEDOR = 50

export const RESULTADOS_ACTUALIZACION = Object.freeze({
  APLICADA: 'APLICADA',
  CONFLICTO_CODIGO: 'CONFLICTO_CODIGO',
  DUPLICADOS_HISTORICOS: 'DUPLICADOS_HISTORICOS',
  RECHAZADA: 'RECHAZADA',
  INCIERTA: 'INCIERTA',
})

export class ArticulosProveedoresWebDevError extends Error {
  constructor(mensaje, codigo, status = 400) {
    super(mensaje)
    this.name = 'ArticulosProveedoresWebDevError'
    this.code = codigo
    this.status = status
  }
}

const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

export const codigoProveedorUtilizable = (codigo) => {
  if (codigo == null) return false
  const normalizado = normalizarCodigoProveedor(codigo)
  return normalizado !== '' && normalizado !== '0'
}

const urlWebDev = (windevApiUrl, ruta) => {
  if (typeof windevApiUrl !== 'string' || windevApiUrl.trim() === '') throw new ArticulosProveedoresWebDevError('windevApiUrl empresarial no está configurada', 'WINDEV_URL_INVALIDA', 500)
  let url
  try {
    url = new URL(windevApiUrl)
  } catch {
    throw new ArticulosProveedoresWebDevError('windevApiUrl empresarial no tiene un formato válido', 'WINDEV_URL_INVALIDA', 500)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ArticulosProveedoresWebDevError('windevApiUrl empresarial debe utilizar HTTP o HTTPS', 'WINDEV_URL_INVALIDA', 500)
  url.pathname = `${url.pathname.replace(/\/+$/, '')}${ruta}`
  return url.toString()
}

// Arma el único elemento de `items`. Valida antes de llamar a WebDev: ninguna solicitud inválida sale de Node.
export const construirItemActualizacion = ({
  articuloId, proveedorHfsqlId, actualizarCodigo = false, codigoProveedor, actualizarPack = false, packCompra,
  reasignacion = null,
}) => {
  const invalido = (mensaje) => { throw new ArticulosProveedoresWebDevError(mensaje, 'SOLICITUD_RELACION_INVALIDA', 400) }
  if (!enteroPositivo(articuloId)) invalido('«articulosID» debe ser un entero mayor que cero')
  if (!enteroPositivo(proveedorHfsqlId)) invalido('«proveedoresID» debe ser un entero mayor que cero')
  if (actualizarCodigo !== true && actualizarPack !== true) invalido('Debe autorizarse la actualización del código de proveedor, del PackCompra o de ambos')
  const item = { articulosID: articuloId, proveedoresID: proveedorHfsqlId, actualizarCodigoProveedor: actualizarCodigo === true }
  if (actualizarCodigo === true) {
    if (typeof codigoProveedor !== 'string' || !codigoProveedorUtilizable(codigoProveedor)) invalido('«codigoProveedor» es obligatorio y no puede ser vacío ni "0" cuando se actualiza el código')
    if (codigoProveedor.length > LONGITUD_MAXIMA_CODIGO_PROVEEDOR) invalido(`«codigoProveedor» admite hasta ${LONGITUD_MAXIMA_CODIGO_PROVEEDOR} caracteres`)
    item.codigoProveedor = codigoProveedor
  }
  item.actualizarPackCompra = actualizarPack === true
  if (actualizarPack === true) {
    if (!enteroPositivo(packCompra)) invalido('«packCompra» debe ser un número entero positivo cuando se actualiza el PackCompra')
    item.packCompra = packCompra
  }
  if (reasignacion != null) {
    if (actualizarCodigo !== true) invalido('Una reasignación sólo corresponde al actualizar el código de proveedor')
    if (reasignacion.autorizada !== true || !enteroPositivo(reasignacion.articuloAnteriorId)) invalido('La reasignación requiere autorización expresa y «articuloAnteriorID» (artículo SES titular actual del código)')
    item.autorizarReasignacionCodigo = true
    item.articuloAnteriorID = reasignacion.articuloAnteriorId
  }
  return item
}

const leerJson = async (response) => {
  try {
    const cuerpo = await response.json()
    return cuerpo != null && typeof cuerpo === 'object' && !Array.isArray(cuerpo) ? cuerpo : null
  } catch {
    return null
  }
}

// Clasifica la respuesta de WebDev. Cualquier cosa que no sea una respuesta funcional inequívoca es INCIERTA: la operación pudo
// haberse aplicado (por ejemplo, un HTTP 500 posterior al commit), así que quien llama debe reconciliar contra HFSQL.
export const clasificarRespuestaActualizacion = ({ status, cuerpo, articuloSolicitadoId }) => {
  if (status !== 200 || cuerpo == null) return { estado: RESULTADOS_ACTUALIZACION.INCIERTA, motivo: status !== 200 ? `HTTP ${status}` : 'Respuesta sin JSON válido' }
  if (cuerpo.ok === true) {
    if (cuerpo.procesados === 1) return { estado: RESULTADOS_ACTUALIZACION.APLICADA, codigoReasignado: cuerpo.codigoReasignado === true }
    return { estado: RESULTADOS_ACTUALIZACION.INCIERTA, motivo: 'ok verdadero con «procesados» distinto de 1' }
  }
  if (cuerpo.ok === false) {
    if (cuerpo.conflictoCodigoProveedor === true) {
      const error = typeof cuerpo.error === 'string' ? cuerpo.error : 'Conflicto de código de proveedor'
      if (cuerpo.duplicadosHistoricos === true) {
        return { estado: RESULTADOS_ACTUALIZACION.DUPLICADOS_HISTORICOS, codigo: cuerpo.codigoProveedor ?? null, cantidadConflictos: Number.isSafeInteger(cuerpo.cantidadConflictos) ? cuerpo.cantidadConflictos : null, error }
      }
      return {
        estado: RESULTADOS_ACTUALIZACION.CONFLICTO_CODIGO,
        codigo: cuerpo.codigoProveedor ?? null,
        articuloActualId: Number.isSafeInteger(cuerpo.articuloActualID) ? cuerpo.articuloActualID : null,
        articuloSolicitadoId: Number.isSafeInteger(cuerpo.articuloSolicitadoID) ? cuerpo.articuloSolicitadoID : articuloSolicitadoId ?? null,
        error,
      }
    }
    return { estado: RESULTADOS_ACTUALIZACION.RECHAZADA, error: typeof cuerpo.error === 'string' && cuerpo.error !== '' ? cuerpo.error : 'WebDev rechazó la actualización' }
  }
  return { estado: RESULTADOS_ACTUALIZACION.INCIERTA, motivo: 'Respuesta sin «ok» booleano' }
}

export const crearArticulosProveedoresWebDevService = ({ fetchImpl = fetchWinDev } = {}) => {
  // Una única solicitud, sin reintentos. Un fallo de transporte o de formato no se interpreta: es INCIERTA.
  const actualizarRelacion = async ({ windevApiUrl, item }) => {
    const url = urlWebDev(windevApiUrl, RUTA_ACTUALIZAR_RELACION)
    let response
    try {
      response = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [item] }) }, { timeoutMs: TIMEOUT_ACTUALIZAR_RELACION_MS })
    } catch (error) {
      return { estado: RESULTADOS_ACTUALIZACION.INCIERTA, motivo: 'Fallo de transporte', detalle: error?.name ?? 'Error' }
    }
    return clasificarRespuestaActualizacion({ status: response.status, cuerpo: await leerJson(response), articuloSolicitadoId: item.articulosID })
  }

  const leerLista = async (url) => {
    let response
    let datos
    try {
      response = await fetchImpl(url)
      if (response.ok) datos = await response.json()
    } catch {
      throw new ArticulosProveedoresWebDevError('No se pudo leer HFSQL a través de WebDev', 'WINDEV_LECTURA_FALLIDA', 502)
    }
    if (!response.ok) throw new ArticulosProveedoresWebDevError(`WebDev respondió HTTP ${response.status}`, 'WINDEV_LECTURA_FALLIDA', 502)
    // WebDev puede devolver un objeto con la propiedad `error` ante un fallo de ejecución o de lectura inicial de HFSQL: no es ausencia de relaciones.
    const conError = (item) => item != null && typeof item === 'object' && !Array.isArray(item) && Object.hasOwn(item, 'error')
    const lista = Array.isArray(datos) ? datos : datos == null ? [] : [datos]
    if (lista.some(conError)) throw new ArticulosProveedoresWebDevError('WebDev informó un error al leer HFSQL', 'WINDEV_LECTURA_FALLIDA', 502)
    return lista
  }

  return {
    actualizarRelacion,

    // Estado real de la relación proveedor-artículo en HFSQL. Falla (lanza) si no se puede verificar: nunca se asume.
    consultarRelacion: async ({ windevApiUrl, proveedorHfsqlId, articuloId }) => {
      const lista = await leerLista(urlWebDev(windevApiUrl, `/apicompras/articulos/por-id/${proveedorHfsqlId}/${articuloId}`))
      const ficha = lista.find((item) => Number(item?.articulos_id) === articuloId)
      if (ficha == null) throw new ArticulosProveedoresWebDevError('WebDev no devolvió la ficha del artículo solicitado', 'WINDEV_FICHA_AUSENTE', 502)
      if (typeof ficha.relacion_existe !== 'boolean') throw new ArticulosProveedoresWebDevError('La ficha no informa «relacion_existe»', 'WINDEV_RELACION_NO_INFORMADA', 502)
      const pack = Number(ficha.pack_compra)
      const codigo = ficha.artic_proveed_id == null ? '' : String(ficha.artic_proveed_id).trim()
      return {
        articuloId,
        descripcion: typeof ficha.descripcion === 'string' ? ficha.descripcion : null,
        existe: ficha.relacion_existe,
        packCompra: Number.isFinite(pack) && pack > 0 ? pack : null,
        codigoProveedor: codigo === '' || codigo === '0' ? null : codigo,
      }
    },

    // Artículos SES relacionados con el proveedor por ese código de proveedor (lectura HFSQL). Lanza si no se puede verificar.
    buscarArticulosPorCodigo: async ({ windevApiUrl, proveedorHfsqlId, codigoProveedor }) => {
      const lista = await leerLista(urlWebDev(windevApiUrl, `/apicompras/articulos/por-proveedor/${proveedorHfsqlId}/${encodeURIComponent(codigoProveedor)}`))
      return [...new Set(lista.map((item) => Number(item?.articulos_id)).filter(enteroPositivo))]
    },
  }
}

export const articulosProveedoresWebDevService = crearArticulosProveedoresWebDevService()
export default articulosProveedoresWebDevService
