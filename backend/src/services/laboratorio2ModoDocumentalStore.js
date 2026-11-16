import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { DocumentosComprasError } from './documentosComprasService.js'

// Laboratorio 2 — almacén del modo de facturación documental confirmado por el operador. Un archivo por factura, junto a las
// ejecuciones de Laboratorio 2: <directorio>/<empresaId>/<documentoId>/modo-documental-laboratorio-2.json. Su nombre no es un UUID,
// así que el listado de ejecuciones lo ignora. Es independiente del archivo de presentaciones de Laboratorio 1 (no lo toca).
// La decisión queda atada al PDF: si el PDF del documento es otro, no vale.

export const ARCHIVO_MODO_DOCUMENTAL_LABORATORIO_2 = 'modo-documental-laboratorio-2.json'
export const VERSION_MODO_DOCUMENTAL = 'LABORATORIO_2_MODO_DOCUMENTAL_1'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const exigirUuid = (valor, nombre) => {
  const texto = typeof valor === 'string' ? valor.toLowerCase() : ''
  if (!UUID.test(texto)) throw new DocumentosComprasError(`El ID de ${nombre} no es válido`, 400)
  return texto
}

export const crearModoDocumentalStore = ({ obtenerDirectorio, ahora = () => new Date() }) => {
  const ruta = (empresaId, documentoId) => join(obtenerDirectorio(), exigirUuid(empresaId, 'empresa'), exigirUuid(documentoId, 'documento'), ARCHIVO_MODO_DOCUMENTAL_LABORATORIO_2)
  return {
    // null si no hay decisión guardada o si pertenece a otro PDF.
    leer: async ({ empresaId, documentoId, pdfSha256 }) => {
      let texto
      try {
        texto = await readFile(ruta(empresaId, documentoId), 'utf8')
      } catch (error) {
        if (error?.code === 'ENOENT') return null
        throw error
      }
      let guardado
      try {
        guardado = JSON.parse(texto)
      } catch {
        throw new DocumentosComprasError('El archivo del modo documental está dañado', 500, 'MODO_DOCUMENTAL_DANADO')
      }
      if (guardado?.version !== VERSION_MODO_DOCUMENTAL || guardado.documentoId !== documentoId
        || String(guardado.pdfSha256 ?? '').toLowerCase() !== String(pdfSha256 ?? '').toLowerCase()) return null
      return { general: guardado.general, renglones: guardado.renglones ?? {}, actualizadoEn: guardado.actualizadoEn ?? null }
    },
    guardar: async ({ empresaId, documentoId, pdfSha256, modo }) => {
      const archivo = ruta(empresaId, documentoId)
      const contenido = {
        version: VERSION_MODO_DOCUMENTAL,
        documentoId,
        pdfSha256: String(pdfSha256).toLowerCase(),
        general: modo.general,
        renglones: modo.renglones,
        actualizadoEn: ahora().toISOString(),
      }
      await mkdir(join(archivo, '..'), { recursive: true })
      const temporal = `${archivo}.${process.pid}.tmp`
      try {
        await writeFile(temporal, `${JSON.stringify(contenido, null, 2)}\n`, 'utf8')
        await rename(temporal, archivo)
      } catch (error) {
        await rm(temporal, { force: true }).catch(() => {})
        throw error
      }
      return { general: contenido.general, renglones: contenido.renglones, actualizadoEn: contenido.actualizadoEn }
    },
  }
}
