import { isDeepStrictEqual } from 'node:util'
import { Prisma } from '@prisma/client'

import { normalizarCuit } from './proveedoresBusquedaService.js'
import { esCuitArgentinoValido } from '../utils/cuitArgentino.js'
import { validarDocumentoCompras } from '../utils/documentoComprasValidator.js'
import { exigirSinPieV2Vigente, restaurarPieV2Persistido } from '../domain/interpretacionPie/persistenciaPieV2.js'
import {
  normalizarCodigoProveedor,
  normalizarDescripcionProveedor,
} from '../utils/normalizacionArticulosProveedor.js'

export { normalizarCodigoProveedor, normalizarDescripcionProveedor }

export class ResolucionDocumentoComprasError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'ResolucionDocumentoComprasError'
    this.status = status
  }
}

const RESOLUCION_PENDIENTE = Object.freeze({
  estado: 'PENDIENTE',
  articuloId: null,
  codigoSes: null,
  descripcionSes: null,
  esCombustible: null,
  origenMatch: null,
})

const RESOLUCION_NO_APLICA = Object.freeze({
  ...RESOLUCION_PENDIENTE,
  estado: 'NO_APLICA',
})

export const buscarProveedorUnicoPorCuit = async (db, cuit) => {
  if (!esCuitArgentinoValido(cuit)) return null
  const cuitNormalizado = normalizarCuit(cuit)

  const coincidencias = await db.$queryRaw(Prisma.sql`
    SELECT id
    FROM compras_proveedores
    WHERE activo = TRUE
      AND regexp_replace(COALESCE(cuit, ''), '[^0-9]', '', 'g') = ${cuitNormalizado}
    ORDER BY id
    LIMIT 2
  `)

  return coincidencias.length === 1 ? coincidencias[0].id : null
}

export const buscarArticuloMapeado = async ({ db, proveedorId, linea }) => {
  const codigo = linea.extraido.codigoProveedor
  let mapping
  let origenMatch

  if (codigo != null) {
    const codigoNormalizado = normalizarCodigoProveedor(codigo)
    if (!codigoNormalizado) return null
    mapping = await db.compras_articulos_mapeo_codigo_proveedor.findFirst({
      where: { proveedor_id: proveedorId, codigo_normalizado: codigoNormalizado },
      select: { hfsql_articulos_id: true },
    })
    origenMatch = 'CODIGO_PROVEEDOR'
  } else {
    const descripcionNormalizada = normalizarDescripcionProveedor(linea.extraido.descripcion)
    if (!descripcionNormalizada) return null
    mapping = await db.compras_articulos_mapeo_descripcion_proveedor.findFirst({
      where: { proveedor_id: proveedorId, descripcion_normalizada: descripcionNormalizada },
      select: { hfsql_articulos_id: true },
    })
    origenMatch = 'DESCRIPCION_APRENDIDA'
  }

  if (!mapping) return null
  const articulo = await db.compras_articulos_cache.findUnique({
    where: { hfsql_articulos_id: mapping.hfsql_articulos_id },
    select: { hfsql_articulos_id: true, descripcion: true },
  })
  if (!articulo) return null

  return {
    estado: 'RESUELTO',
    articuloId: articulo.hfsql_articulos_id,
    codigoSes: String(articulo.hfsql_articulos_id),
    descripcionSes: articulo.descripcion,
    esCombustible: null,
    origenMatch,
  }
}

export const resolverDatosDocumentoCompras = async ({ db, datos, proveedorIdPreferido = null }) => {
  validarDocumentoCompras({ datos, jsonSchemaVersion: datos?.schemaVersion })
  const proveedorId = Number.isSafeInteger(proveedorIdPreferido) && proveedorIdPreferido > 0
    ? proveedorIdPreferido
    : await buscarProveedorUnicoPorCuit(db, datos.proveedorExtraido.cuit)
  const lineas = []

  for (const linea of datos.lineas) {
    let resolucionArticulo = RESOLUCION_PENDIENTE
    if (linea.tipoLinea === 'CONCEPTO') {
      resolucionArticulo = RESOLUCION_NO_APLICA
    } else if (proveedorId != null) {
      resolucionArticulo = await buscarArticuloMapeado({ db, proveedorId, linea })
        ?? RESOLUCION_PENDIENTE
    }
    lineas.push({ ...linea, resolucionArticulo: { ...resolucionArticulo } })
  }

  const resultado = {
    ...datos,
    proveedorResuelto: proveedorId == null
      ? { estado: 'PENDIENTE', proveedorId: null }
      : { estado: 'RESUELTO', proveedorId },
    lineas,
  }
  validarDocumentoCompras({ datos: resultado, jsonSchemaVersion: resultado.schemaVersion })
  return { datos: resultado, proveedorId }
}

const mismaResolucion = (documento, resultado) =>
  documento.proveedor_id === resultado.proveedorId
  && isDeepStrictEqual(documento.datos_json, resultado.datos)

export const crearResolucionDocumentoComprasService = ({
  ahora = () => new Date(),
  resolverDatos = resolverDatosDocumentoCompras,
} = {}) => ({
  resolverDocumento: async ({ db, documentoId, usuarioId }) => db.$transaction(async (tx) => {
    const documento = await tx.compras_documentos.findUnique({
      where: { id: documentoId },
      select: {
        id: true,
        estado: true,
        datos_json: true,
        json_schema_version: true,
        proveedor_id: true,
        updated_at: true,
        // Token interno de concurrencia (ver confirmación de Review).
        json_updated_at: true,
      },
    })
    if (!documento) throw new ResolucionDocumentoComprasError('Documento no encontrado', 404)
    if (documento.estado !== 'PENDIENTE') {
      throw new ResolucionDocumentoComprasError('Sólo se pueden resolver Documentos pendientes', 409)
    }
    if (documento.datos_json == null) {
      throw new ResolucionDocumentoComprasError('El Documento no tiene una extracción válida', 409)
    }
    // Pie v2: con un vigente (o un bloque inválido) no se modifica nada; sólo la historia puede seguir y
    // se conserva exactamente. Va antes de la validación general para informar el error cerrado.
    const bloquePieV2 = exigirSinPieV2Vigente(documento.datos_json)

    try {
      validarDocumentoCompras({
        datos: documento.datos_json,
        jsonSchemaVersion: documento.json_schema_version,
      })
    } catch {
      throw new ResolucionDocumentoComprasError('El Documento no tiene una extracción válida', 409)
    }

    const resuelto = await resolverDatos({ db: tx, datos: documento.datos_json })
    const resultado = { ...resuelto, datos: restaurarPieV2Persistido(resuelto.datos, bloquePieV2) }
    if (mismaResolucion(documento, resultado)) {
      return { reutilizado: true, documentoId, ...resultado }
    }

    const fecha = ahora()
    const actualizado = await tx.compras_documentos.updateMany({
      where: { id: documentoId, estado: 'PENDIENTE', updated_at: documento.updated_at, json_updated_at: documento.json_updated_at },
      data: {
        datos_json: resultado.datos,
        proveedor_id: resultado.proveedorId,
        json_updated_at: fecha,
        json_updated_by_usuario_id: usuarioId,
        updated_at: fecha,
      },
    })
    if (actualizado.count !== 1) {
      throw new ResolucionDocumentoComprasError('El Documento cambió durante la resolución', 409)
    }
    return { reutilizado: false, documentoId, ...resultado }
  }),
})

const resolucionDocumentoComprasService = crearResolucionDocumentoComprasService()
export default resolucionDocumentoComprasService
