import { PieV2Error } from '../domain/interpretacionPie/erroresPieV2.js'
import { superarVigentePieV2 } from '../domain/interpretacionPie/persistenciaPieV2.js'
import { validarDocumentoCompras } from '../utils/documentoComprasValidator.js'

// Operaciones de documento sobre el pie v2 que NO dependen de la habilitación de escritura v2 (R1):
// el descarte explícito y auditable del vigente. Nunca borra el bloque ni su historia: el vigente pasa
// completo a `superados` con fecha, usuario y motivo, y todo lo demás del documento se conserva.

const UUID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export class SolicitudPieV2Error extends Error {
  constructor(message, status = 400) {
    super(message)
    this.name = 'SolicitudPieV2Error'
    this.status = status
  }
}

const validarSolicitud = ({ id, payload, usuarioId }) => {
  if (typeof id !== 'string' || !UUID_VALIDO.test(id)) throw new SolicitudPieV2Error('ID de documento inválido')
  if (payload == null || typeof payload !== 'object' || Array.isArray(payload)
    || Object.keys(payload).join(',') !== 'updatedAt' || typeof payload.updatedAt !== 'string') {
    throw new SolicitudPieV2Error('La solicitud de descarte debe informar exactamente la versión del documento (updatedAt)')
  }
  const version = new Date(payload.updatedAt)
  if (Number.isNaN(version.getTime()) || version.toISOString() !== payload.updatedAt) {
    throw new SolicitudPieV2Error('La versión del documento no es válida')
  }
  if (typeof usuarioId !== 'string' || !UUID_VALIDO.test(usuarioId)) throw new SolicitudPieV2Error('Usuario no válido', 401)
  return { documentoId: id.toLowerCase(), version }
}

const documentoValido = (datos, jsonSchemaVersion) => {
  try {
    validarDocumentoCompras({ datos, jsonSchemaVersion })
    return true
  } catch {
    return false
  }
}

export const crearPieV2DocumentoService = ({ ahora = () => new Date() } = {}) => ({
  descartarInterpretacionPieV2: async ({ db, id, payload, usuarioId }) => {
    const { documentoId, version } = validarSolicitud({ id, payload, usuarioId })
    const fecha = ahora()
    return db.$transaction(async (tx) => {
      const documento = await tx.compras_documentos.findUnique({
        where: { id: documentoId },
        select: { id: true, estado: true, datos_json: true, json_schema_version: true, updated_at: true, json_updated_at: true },
      })
      if (!documento) throw new SolicitudPieV2Error('Documento no encontrado', 404)
      if (documento.estado !== 'PENDIENTE') throw new SolicitudPieV2Error('El documento ya fue procesado', 409)
      if (documento.updated_at.getTime() !== version.getTime()) throw new PieV2Error('PIE_V2_CONCURRENCIA')
      if (documento.datos_json == null || !documentoValido(documento.datos_json, documento.json_schema_version)) {
        throw new PieV2Error('PIE_V2_PERSISTIDO_INVALIDO')
      }
      const bloque = documento.datos_json.interpretacionPieV2
      if (bloque == null || bloque.vigente == null) throw new PieV2Error('PIE_V2_SIN_VIGENTE')
      const interpretacionPieV2 = superarVigentePieV2({
        bloque, fecha: fecha.toISOString(), usuarioId, motivo: 'DESCARTE_EXPLICITO',
      })
      // Sólo cambia el bloque v2: resolucionesPieFactura, naturalezas del neto y todo lo demás se conserva.
      const datos = { ...documento.datos_json, interpretacionPieV2 }
      if (!documentoValido(datos, documento.json_schema_version)) throw new PieV2Error('PIE_V2_PERSISTIDO_INVALIDO')
      const actualizado = await tx.compras_documentos.updateMany({
        where: { id: documentoId, estado: 'PENDIENTE', updated_at: documento.updated_at, json_updated_at: documento.json_updated_at },
        data: { datos_json: datos, json_updated_at: fecha, json_updated_by_usuario_id: usuarioId, updated_at: fecha },
      })
      if (actualizado.count !== 1) throw new PieV2Error('PIE_V2_CONCURRENCIA')
      return { documento: { id: documentoId, updatedAt: fecha }, interpretacionPieV2 }
    })
  },
})

const pieV2DocumentoService = crearPieV2DocumentoService()
export default pieV2DocumentoService
