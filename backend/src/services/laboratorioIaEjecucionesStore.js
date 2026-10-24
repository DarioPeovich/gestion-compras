import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { directorioResultadosLaboratorioIa } from '../config/laboratorioIaConfig.js'
import { DocumentosComprasError } from './documentosComprasService.js'

// Laboratorio IA — ejecuciones experimentales en archivos JSON (fuera de PostgreSQL y del circuito
// productivo). Un archivo por ejecución: <directorio>/<empresaId>/<documentoId>/<ejecucionId>.json.
// Las tres partes de la ruta son UUID validados y armados por el servidor: el navegador nunca aporta
// nombres ni rutas. Escritura atómica (archivo temporal + rename); la creación falla si el archivo ya
// existe (nunca se sobrescribe otra ejecución) y las actualizaciones de una misma ejecución se
// serializan dentro del proceso.

export const VERSION_EJECUCION_LABORATORIO_IA = 'LABORATORIO_IA_EJECUCION_1'
export const ESTADOS_EJECUCION_LABORATORIO_IA = Object.freeze(['INICIADA', 'COMPLETADA', 'FALLIDA', 'REVISADA'])

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const ARCHIVO = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/

const exigirUuid = (valor, nombre) => {
  const texto = typeof valor === 'string' ? valor.toLowerCase() : ''
  if (!UUID.test(texto)) throw new DocumentosComprasError(`El ID de ${nombre} no es válido`, 400)
  return texto
}

export const crearEjecucionesLaboratorioIaStore = ({
  obtenerDirectorio = directorioResultadosLaboratorioIa,
  ahora = () => new Date(),
  nuevoId = randomUUID,
} = {}) => {
  const carpeta = (empresaId, documentoId) => join(obtenerDirectorio(), exigirUuid(empresaId, 'empresa'), exigirUuid(documentoId, 'documento'))
  const archivo = (empresaId, documentoId, ejecucionId) => join(carpeta(empresaId, documentoId), `${exigirUuid(ejecucionId, 'ejecución')}.json`)

  const escribirAtomico = async (destino, contenido, { exclusivo = false } = {}) => {
    const temporal = `${destino}.${nuevoId()}.tmp`
    await writeFile(temporal, `${JSON.stringify(contenido, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
    try {
      if (exclusivo) {
        // Reserva el nombre: falla si otra ejecución ya lo usa.
        await writeFile(destino, '', { flag: 'wx' })
      }
      await rename(temporal, destino)
    } catch (error) {
      await rm(temporal, { force: true })
      throw error
    }
  }

  const leer = async (ruta) => JSON.parse(await readFile(ruta, 'utf8'))

  // Actualizaciones serializadas por archivo dentro del proceso.
  const colas = new Map()
  const enCola = (clave, operacion) => {
    const previa = colas.get(clave) ?? Promise.resolve()
    const actual = previa.catch(() => {}).then(operacion)
    colas.set(clave, actual)
    return actual.finally(() => { if (colas.get(clave) === actual) colas.delete(clave) })
  }

  const obtener = async ({ empresaId, documentoId, ejecucionId }) => {
    let registro
    try {
      registro = await leer(archivo(empresaId, documentoId, ejecucionId))
    } catch (error) {
      if (error instanceof DocumentosComprasError) throw error
      throw new DocumentosComprasError('Ejecución no encontrada', 404)
    }
    // Defensa: el contenido debe corresponder a la ruta (empresa y documento).
    if (registro?.empresaId !== empresaId.toLowerCase() || registro?.documento?.id !== documentoId.toLowerCase()) {
      throw new DocumentosComprasError('Ejecución no encontrada', 404)
    }
    return registro
  }

  return {
    // Registro INICIADA, antes de consultar a la IA.
    crear: async ({ empresaId, usuarioId, documento, contenido }) => {
      const ejecucionId = nuevoId()
      const fecha = ahora().toISOString()
      const registro = {
        version: VERSION_EJECUCION_LABORATORIO_IA,
        ejecucionId,
        estado: 'INICIADA',
        creadaEn: fecha,
        actualizadaEn: fecha,
        empresaId: exigirUuid(empresaId, 'empresa'),
        usuarioId: typeof usuarioId === 'string' ? usuarioId : null,
        documento: { ...documento, id: exigirUuid(documento.id, 'documento') },
        ...contenido,
        respuestaOriginal: null,
        validacion: null,
        verificacion: null,
        metricas: null,
        error: null,
        decisiones: {},
        revision: null,
      }
      await mkdir(carpeta(empresaId, documento.id), { recursive: true })
      await escribirAtomico(archivo(empresaId, documento.id, ejecucionId), registro, { exclusivo: true })
      return registro
    },

    // Combina cambios sobre la ejecución existente (nunca crea otra).
    actualizar: ({ empresaId, documentoId, ejecucionId, cambios }) => enCola(archivo(empresaId, documentoId, ejecucionId), async () => {
      const actual = await obtener({ empresaId, documentoId, ejecucionId })
      const siguiente = { ...actual, ...cambios(actual), actualizadaEn: ahora().toISOString() }
      await escribirAtomico(archivo(empresaId, documentoId, ejecucionId), siguiente)
      return siguiente
    }),

    obtener,

    // Ejecuciones de un documento de la empresa, de la más reciente a la más antigua. Un archivo
    // ilegible se omite (no se repara ni se borra).
    listar: async ({ empresaId, documentoId }) => {
      let nombres = []
      try {
        nombres = await readdir(carpeta(empresaId, documentoId))
      } catch (error) {
        if (error instanceof DocumentosComprasError) throw error
        return []
      }
      const registros = []
      for (const nombre of nombres) {
        const coincidencia = ARCHIVO.exec(nombre)
        if (!coincidencia) continue
        try {
          registros.push(await obtener({ empresaId, documentoId, ejecucionId: coincidencia[1] }))
        } catch {
          // Se omite.
        }
      }
      return registros.sort((a, b) => (a.creadaEn < b.creadaEn ? 1 : a.creadaEn > b.creadaEn ? -1 : 0))
    },
  }
}
