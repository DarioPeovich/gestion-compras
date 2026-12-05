import { DocumentosComprasError } from './documentosComprasService.js'

// Repositorio PostgreSQL del matching operativo por documento (tabla compras_documentos_matching_operativo, cardinalidad 1:1 con
// compras_documentos; Etapa 1 de la consolidación de persistencia operativa, docs/01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md).
//
// Sólo persiste. No resuelve empresas ni abre conexiones: cada operación recibe el cliente PostgreSQL de la empresa YA resuelta por el llamador
// (`db`: Prisma empresarial para leer; `tx`: cliente de la transacción de la reserva para escribir). No conoce HFSQL, el aprendizaje, las reservas ni
// los laboratorios, y NO está conectado todavía al circuito operativo. El `contenido` conserva íntegra la estructura JSON vigente (JSONB); las
// columnas relacionales se DERIVAN de ella para que nunca diverjan. La fecha (`fecha`) la genera el servicio: una única instancia Date por evento
// lógico, usada tanto en las columnas como, si corresponde, en el JSON.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SHA256 = /^[0-9a-f]{64}$/

const invalido = (mensaje) => new DocumentosComprasError(mensaje, 422, 'MATCHING_OPERATIVO_INVALIDO')
const esObjeto = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)

const exigirUuid = (valor, nombre) => {
  const texto = typeof valor === 'string' ? valor.toLowerCase() : ''
  if (!UUID.test(texto)) throw new DocumentosComprasError(`El ID de ${nombre} no es válido`, 400)
  return texto
}

const exigirFecha = (fecha) => {
  if (!(fecha instanceof Date) || Number.isNaN(fecha.getTime())) throw invalido('La fecha del evento no es válida')
  return fecha
}

// Valida la identidad del contenido contra el documento y deriva las columnas relacionales. La semántica del matching (renglones, vigencia,
// invalidaciones) no se valida aquí: pertenece al servicio.
const columnasDe = (documentoId, contenido) => {
  if (!esObjeto(contenido)) throw invalido('El contenido del matching debe ser un objeto')
  const version = contenido.version
  if (typeof version !== 'string' || version.trim() === '' || version !== version.trim() || version.length > 80) {
    throw invalido('El matching no informa una versión de contrato válida')
  }
  if (!esObjeto(contenido.documento) || contenido.documento.documentoId !== documentoId) {
    throw invalido('La identidad documental del matching no coincide con el documento')
  }
  const sha = contenido.documento.pdfSha256
  if (typeof sha !== 'string' || !SHA256.test(sha)) throw invalido('El matching no informa la huella del PDF (SHA-256 hexadecimal en minúsculas)')
  return { version_contrato: version, pdf_sha256: sha }
}

export const matchingOperativoRepositorioPg = Object.freeze({
  // Matching confirmado del documento (estructura JSON tal como se guardó) o null si no existe.
  obtener: async ({ db, documentoId }) => {
    const fila = await db.compras_documentos_matching_operativo.findUnique({ where: { documento_id: exigirUuid(documentoId, 'documento') } })
    return fila == null ? null : fila.contenido_json
  },

  // Crea o reemplaza el matching del documento. `created_at` se conserva en una actualización; `updated_at` es la fecha del evento.
  guardar: async ({ tx, documentoId, contenido, fecha }) => {
    const id = exigirUuid(documentoId, 'documento')
    const instante = exigirFecha(fecha)
    const columnas = columnasDe(id, contenido)
    await tx.compras_documentos_matching_operativo.upsert({
      where: { documento_id: id },
      create: { documento_id: id, ...columnas, contenido_json: contenido, created_at: instante, updated_at: instante },
      update: { ...columnas, contenido_json: contenido, updated_at: instante },
    })
    return contenido
  },
})
