import { randomUUID } from 'node:crypto'

import { DocumentosComprasError } from './documentosComprasService.js'

// Repositorio PostgreSQL de las ejecuciones económicas operativas (tabla compras_ejecuciones_economicas_operativas, cardinalidad 1:N con
// compras_documentos; Etapa 1 de la consolidación de persistencia operativa, docs/01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md).
//
// Conserva las operaciones conceptuales del almacén en archivos (`crear`, `obtener`, `listar`, `actualizar`) para reutilizar la hidratación y las proyecciones
// actuales, y agrega `obtenerVigente`. No resuelve empresas ni abre conexiones: cada operación recibe el cliente PostgreSQL de la empresa YA resuelta por
// el llamador (`db` para leer, `tx` —cliente de la transacción de la reserva— para escribir). No usa archivos, no conoce los laboratorios ni las reservas
// y NO está conectado todavía al circuito operativo.
//
// El registro completo (solicitud, respuestas, versiones, métricas, costos, errores, decisiones y `confirmacionReview`) vive en `contenido_json`; las
// columnas relacionales se DERIVAN de él (identidad, huella del PDF, versiones, familia, estado) y las restricciones de la base verifican que coincidan.
// Estados del circuito operativo: INICIADA, COMPLETADA y FALLIDA (REVISADA pertenece sólo al laboratorio histórico). Una instancia Date por evento lógico:
// la misma se usa en la columna y en el JSON (`creadaEn` / `actualizadaEn`).
//
// La semántica la valida el código, no el SQL: la familia se RECALCULA con `familiaDeEjecucion` (prompt + esquema) y debe ser una familia habilitada
// como operativa en la versión desplegada (`esFamiliaOperativa`). Ambas funciones se reciben por parámetro para que el repositorio no dependa de los
// laboratorios; sin ellas la fábrica falla (cerrado), nunca se asume una familia.

export const VERSION_REGISTRO_EJECUCION_OPERATIVA = 'LABORATORIO_IA_EJECUCION_1'
export const ESTADOS_EJECUCION_OPERATIVA = Object.freeze(['INICIADA', 'COMPLETADA', 'FALLIDA'])

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SHA256 = /^[0-9a-f]{64}$/

const invalido = (mensaje) => new DocumentosComprasError(mensaje, 422, 'EJECUCION_OPERATIVA_INVALIDA')
const noEncontrada = () => new DocumentosComprasError('Ejecución no encontrada', 404)
const esObjeto = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)

const exigirUuid = (valor, nombre) => {
  const texto = typeof valor === 'string' ? valor.toLowerCase() : ''
  if (!UUID.test(texto)) throw new DocumentosComprasError(`El ID de ${nombre} no es válido`, 400)
  return texto
}

const textoNoVacio = (valor, nombre, maximo) => {
  if (typeof valor !== 'string' || valor.trim() === '' || valor !== valor.trim() || valor.length > maximo) throw invalido(`${nombre} no es válido`)
  return valor
}

export const crearEjecucionesEconomicasOperativasRepositorioPg = ({
  familiaDeEjecucion,
  esFamiliaOperativa,
  ahora = () => new Date(),
  nuevoId = randomUUID,
} = {}) => {
  if (typeof familiaDeEjecucion !== 'function' || typeof esFamiliaOperativa !== 'function') {
    throw new Error('El repositorio de ejecuciones operativas requiere familiaDeEjecucion y esFamiliaOperativa')
  }

  const exigirFecha = (fecha) => {
    if (!(fecha instanceof Date) || Number.isNaN(fecha.getTime())) throw invalido('La fecha del evento no es válida')
    return fecha
  }

  // Valida el registro completo y deriva las columnas relacionales. Rechaza toda inconsistencia ANTES de persistir.
  const columnasDe = (registro, { empresaId } = {}) => {
    if (!esObjeto(registro)) throw invalido('El registro de la ejecución debe ser un objeto')
    const ejecucionId = exigirUuid(registro.ejecucionId, 'ejecución')
    if (registro.ejecucionId !== ejecucionId) throw invalido('El ID de la ejecución debe estar en minúsculas')
    const documentoId = exigirUuid(registro.documento?.id, 'documento')
    if (registro.documento.id !== documentoId) throw invalido('El ID del documento debe estar en minúsculas')
    if (empresaId != null && registro.empresaId !== empresaId) throw invalido('La empresa del registro no coincide con la empresa del contexto')
    // La huella autoritativa es versiones.pdfSha256 (la que usan la selección y la hidratación); documento.pdf.sha256 debe coincidir con ella.
    const sha = registro.versiones?.pdfSha256
    if (typeof sha !== 'string' || !SHA256.test(sha)) throw invalido('La ejecución no informa la huella del PDF en versiones.pdfSha256 (SHA-256 hexadecimal en minúsculas)')
    if (registro.documento?.pdf?.sha256 !== sha) throw invalido('La huella del PDF de versiones.pdfSha256 no coincide con documento.pdf.sha256')
    if (!ESTADOS_EJECUCION_OPERATIVA.includes(registro.estado)) throw invalido('El estado de la ejecución no pertenece al circuito operativo')
    const promptVersion = textoNoVacio(registro.versiones?.instrucciones, 'La versión del prompt', 120)
    const esquemaVersion = textoNoVacio(registro.versiones?.esquema, 'La versión del esquema', 120)
    const familia = familiaDeEjecucion(registro)
    if (typeof familia !== 'string' || familia === '') throw invalido('La combinación de prompt y esquema no corresponde a ninguna familia conocida')
    if (!esFamiliaOperativa(familia)) throw invalido('La familia de la ejecución no está habilitada como operativa')
    return {
      ejecucion_id: ejecucionId,
      documento_id: documentoId,
      version_registro: textoNoVacio(registro.version, 'La versión del registro', 80),
      familia,
      estado: registro.estado,
      pdf_sha256: sha,
      prompt_version: promptVersion,
      esquema_version: esquemaVersion,
    }
  }

  const exigirFechasDelRegistro = (registro, creada, actualizada) => {
    if (registro.creadaEn !== creada.toISOString() || registro.actualizadaEn !== actualizada.toISOString()) {
      throw invalido('Las fechas del registro no coinciden con las del evento')
    }
  }

  const registroDe = (fila, { empresaId, documentoId }) => {
    const registro = fila.contenido_json
    // Defensa: el contenido debe corresponder a la empresa del contexto y al documento solicitado.
    if (registro?.empresaId !== empresaId || fila.documento_id !== documentoId) throw noEncontrada()
    return registro
  }

  return {
    // Registro INICIADA, antes de consultar a la IA. Dentro de la transacción protegida por la reserva (`tx`).
    crear: async ({ tx, empresaId, usuarioId, documento, contenido }) => {
      const empresa = exigirUuid(empresaId, 'empresa')
      const documentoId = exigirUuid(documento?.id, 'documento')
      const fecha = exigirFecha(ahora())
      const iso = fecha.toISOString()
      // Los campos cuya autoridad es del repositorio van DESPUÉS de `contenido`: éste no puede sustituirlos (ni con valores sintácticamente válidos).
      const registro = {
        ...contenido,
        version: VERSION_REGISTRO_EJECUCION_OPERATIVA,
        ejecucionId: nuevoId(),
        estado: 'INICIADA',
        creadaEn: iso,
        actualizadaEn: iso,
        empresaId: empresa,
        usuarioId: typeof usuarioId === 'string' ? usuarioId : null,
        documento: { ...documento, id: documentoId },
        respuestaOriginal: null,
        validacion: null,
        verificacion: null,
        metricas: null,
        error: null,
        decisiones: {},
        revision: null,
      }
      const columnas = columnasDe(registro, { empresaId: empresa })
      await tx.compras_ejecuciones_economicas_operativas.create({
        data: { ...columnas, contenido_json: registro, created_at: fecha, updated_at: fecha },
      })
      return registro
    },

    // Combina cambios sobre la ejecución existente (nunca crea otra). Bloquea la fila para evitar actualizaciones perdidas.
    actualizar: async ({ tx, empresaId, documentoId, ejecucionId, cambios }) => {
      const empresa = exigirUuid(empresaId, 'empresa')
      const documento = exigirUuid(documentoId, 'documento')
      const id = exigirUuid(ejecucionId, 'ejecución')
      await tx.$queryRaw`SELECT 1 FROM compras_ejecuciones_economicas_operativas WHERE ejecucion_id = ${id}::uuid FOR UPDATE`
      const fila = await tx.compras_ejecuciones_economicas_operativas.findUnique({ where: { ejecucion_id: id } })
      if (fila == null) throw noEncontrada()
      const actual = registroDe(fila, { empresaId: empresa, documentoId: documento })
      const fecha = exigirFecha(ahora())
      const siguiente = { ...actual, ...cambios(actual), actualizadaEn: fecha.toISOString() }
      const columnas = columnasDe(siguiente, { empresaId: empresa })
      if (columnas.ejecucion_id !== id || columnas.documento_id !== documento) throw invalido('La actualización no puede cambiar la identidad de la ejecución')
      exigirFechasDelRegistro(siguiente, fila.created_at, fecha)
      const { ejecucion_id: _e, documento_id: _d, ...modificables } = columnas
      await tx.compras_ejecuciones_economicas_operativas.update({
        where: { ejecucion_id: id },
        data: { ...modificables, contenido_json: siguiente, updated_at: fecha },
      })
      return siguiente
    },

    obtener: async ({ db, empresaId, documentoId, ejecucionId }) => {
      const empresa = exigirUuid(empresaId, 'empresa')
      const documento = exigirUuid(documentoId, 'documento')
      const fila = await db.compras_ejecuciones_economicas_operativas.findUnique({ where: { ejecucion_id: exigirUuid(ejecucionId, 'ejecución') } })
      if (fila == null) throw noEncontrada()
      return registroDe(fila, { empresaId: empresa, documentoId: documento })
    },

    // Todas las ejecuciones del documento (incluidas INICIADA y FALLIDA), de la más reciente a la más antigua por `created_at`.
    listar: async ({ db, empresaId, documentoId }) => {
      const empresa = exigirUuid(empresaId, 'empresa')
      const documento = exigirUuid(documentoId, 'documento')
      const filas = await db.compras_ejecuciones_economicas_operativas.findMany({ where: { documento_id: documento }, orderBy: { created_at: 'desc' } })
      return filas.filter((fila) => fila.contenido_json?.empresaId === empresa).map((fila) => fila.contenido_json)
    },

    // Ejecución VIGENTE: la COMPLETADA más reciente (por `created_at`; no `updated_at`) de la familia y el PDF del documento, o null. Sólo SELECCIONA: no
    // valida el contenido y no retrocede a otra ejecución si resulta inválida (esa verificación posterior es del servicio). Ante fechas iguales no hay
    // segunda clave de orden: se conserva deliberadamente la ausencia de desempate.
    obtenerVigente: async ({ db, empresaId, documentoId, familia, pdfSha256 }) => {
      const empresa = exigirUuid(empresaId, 'empresa')
      const documento = exigirUuid(documentoId, 'documento')
      const fila = await db.compras_ejecuciones_economicas_operativas.findFirst({
        where: { documento_id: documento, familia, pdf_sha256: pdfSha256, estado: 'COMPLETADA' },
        orderBy: { created_at: 'desc' },
      })
      return fila == null ? null : registroDe(fila, { empresaId: empresa, documentoId: documento })
    },
  }
}
