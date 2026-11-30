import { DocumentosComprasError } from './documentosComprasService.js'
import { fetchWinDev } from './windevHttp.js'

// Escrituras sobre el MAESTRO de artículos a través de WebDev. El código de barras pertenece al artículo, no a la relación proveedor-artículo
// (que tiene su propio cliente en articulosProveedoresWebDevService.js). Contrato vigente en docs/01-Backend/05-Integracion-Node-WinDev.md.
//
// Reglas del contrato:
//  - HTTP 200 tanto en el éxito como en los rechazos funcionales: se interpreta `ok`;
//  - WebDev no sobrescribe un código existente y repetir el mismo artículo y código devuelve éxito;
//  - una respuesta incierta no se reenvía sola: la pantalla relee la ficha y el operador puede repetir.
// No escribe en PostgreSQL: la caché de artículos se actualiza por la sincronización existente.

export const RUTA_INCORPORAR_CODIGO_BARRAS = '/apicompras/articulos/incorporar-codigo-barras'
export const TIMEOUT_INCORPORAR_CODIGO_BARRAS_MS = 8000
export const LONGITUD_MAXIMA_CODIGO_BARRAS = 15

export const RESULTADOS_CODIGO_BARRAS = Object.freeze({
  INCORPORADO: 'INCORPORADO',
  CONFLICTO: 'CONFLICTO',
  RECHAZADO: 'RECHAZADO',
  INCIERTO: 'INCIERTO',
})

const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const solicitudInvalida = (mensaje) => new DocumentosComprasError(mensaje, 400, 'CODIGO_BARRAS_SOLICITUD_INVALIDA')

const urlWebDev = (windevApiUrl) => {
  let url
  try {
    url = new URL(windevApiUrl)
  } catch {
    throw new DocumentosComprasError('windevApiUrl empresarial no es válida', 500)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new DocumentosComprasError('windevApiUrl empresarial debe utilizar HTTP o HTTPS', 500)
  url.pathname = `${url.pathname.replace(/\/+$/, '')}${RUTA_INCORPORAR_CODIGO_BARRAS}`
  return url.toString()
}

// Valida antes de salir de Node. El código no se recorta a 15: truncarlo guardaría un código distinto del leído.
export const validarSolicitudCodigoBarras = (cuerpo) => {
  if (cuerpo == null || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) throw solicitudInvalida('El cuerpo debe ser un objeto')
  if (Object.keys(cuerpo).some((clave) => clave !== 'articuloId' && clave !== 'codigoBarras')) throw solicitudInvalida('El cuerpo contiene campos no admitidos')
  const { articuloId, codigoBarras } = cuerpo
  if (!enteroPositivo(articuloId)) throw solicitudInvalida('«articuloId» debe ser un entero mayor que cero')
  const codigo = typeof codigoBarras === 'string' ? codigoBarras.trim() : ''
  if (codigo === '' || codigo.length > LONGITUD_MAXIMA_CODIGO_BARRAS) throw solicitudInvalida('Código de barras inválido')
  return { articuloId, codigoBarras: codigo }
}

export const clasificarRespuestaCodigoBarras = ({ status, cuerpo, articuloId, codigoBarras }) => {
  const base = { articuloId, codigoBarras }
  const incierto = { ...base, estado: RESULTADOS_CODIGO_BARRAS.INCIERTO, error: 'SES no confirmó el resultado. Podés volver a intentarlo.' }
  if (status !== 200 || cuerpo == null || typeof cuerpo !== 'object') return incierto
  if (cuerpo.ok === true) {
    const coincide = Number(cuerpo.articulosID) === articuloId && String(cuerpo.codigoBarras ?? '').trim() === codigoBarras
    return coincide ? { ...base, estado: RESULTADOS_CODIGO_BARRAS.INCORPORADO } : incierto
  }
  if (cuerpo.ok !== false) return incierto
  const error = typeof cuerpo.error === 'string' && cuerpo.error.trim() !== '' ? cuerpo.error : 'SES rechazó el código de barras'
  if (cuerpo.conflictoCodigoBarras === true) {
    return {
      ...base,
      estado: RESULTADOS_CODIGO_BARRAS.CONFLICTO,
      error,
      propietario: {
        articuloId: enteroPositivo(Number(cuerpo.articuloActualID)) ? Number(cuerpo.articuloActualID) : null,
        descripcion: typeof cuerpo.descripcionArticuloActual === 'string' ? cuerpo.descripcionArticuloActual : null,
      },
    }
  }
  return { ...base, estado: RESULTADOS_CODIGO_BARRAS.RECHAZADO, error }
}

export const crearArticulosWebDevService = ({ fetchImpl = fetchWinDev } = {}) => ({
  // Una única solicitud, sin reintentos automáticos.
  incorporarCodigoBarras: async ({ windevApiUrl, cuerpo }) => {
    const { articuloId, codigoBarras } = validarSolicitudCodigoBarras(cuerpo)
    const url = urlWebDev(windevApiUrl)
    let status = 0
    let respuesta = null
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ articulosID: articuloId, codigoBarras }),
      }, { timeoutMs: TIMEOUT_INCORPORAR_CODIGO_BARRAS_MS })
      status = response.status
      respuesta = await response.json()
    } catch {
      respuesta = null // fallo de transporte o respuesta sin JSON: el resultado es incierto
    }
    return clasificarRespuestaCodigoBarras({ status, cuerpo: respuesta, articuloId, codigoBarras })
  },
})

export const articulosWebDevService = crearArticulosWebDevService()
export default articulosWebDevService
