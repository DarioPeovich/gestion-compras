import { createHash } from 'node:crypto'
import { join } from 'node:path'

import { directorioResultadosLaboratorioIa } from '../config/laboratorioIaConfig.js'
import {
  escribirGuardado, leerGuardado, registrarRenglon, validarEntradaRenglon, VERSION_MATCHING_PRESENTACIONES,
} from '../../scripts/experimentos/matchingPresentacionesIntegral5.js'
import { DocumentosComprasError } from './documentosComprasService.js'
import laboratorioIaService from './laboratorioIaService.js'
import { matchingOperativoRepositorioPg } from './matchingOperativoRepositorioPg.js'

// Laboratorio IA — confirmación de la presentación documental (UNIDAD / PACK) de cada renglón con artículo SES.
// Reutiliza tal cual la lógica de INTEGRAL_5 (matchingPresentacionesIntegral5.js): validación del renglón, registro y
// lectura/escritura del JSON de confirmaciones. Las decisiones se guardan en un archivo por factura junto a las ejecuciones
// experimentales (<directorio>/<empresaId>/<documentoId>/presentaciones-matching.json), fuera de PostgreSQL y de HFSQL; el
// nombre no es un UUID, así que el listado de ejecuciones lo ignora. No consulta a la IA, no modifica datos maestros ni el
// matching productivo, no extrae packs de descripciones y no interpreta los datos maestros como confirmación.
//
// Vigencia de una confirmación (dos condiciones, ambas persistentes):
//  - Evidencia del renglón: cada registro guarda la huella (`evidenciaRenglonSha256`) de la evidencia documental del renglón
//    (celdas OCR y lectura del matching: código, descripción, cantidad, unidad). Si la huella actual difiere, o el registro
//    no tiene huella (confirmaciones anteriores), no vale: queda pendiente y hay que confirmar de nuevo.
//  - Artículo SES: cuando el operador cambia el artículo de un renglón, la pantalla lo informa (registrarCambioArticulo) y
//    la confirmación pasa de `renglones` a `invalidadas`, donde se conserva como evidencia histórica. Volver al artículo
//    original NO la reactiva: exige una confirmación nueva y explícita.

export const ARCHIVO_PRESENTACIONES_LABORATORIO_IA = 'presentaciones-matching.json'
export const MOTIVOS_INVALIDACION = Object.freeze({
  ARTICULO_CAMBIADO: 'ARTICULO_CAMBIADO',
  EVIDENCIA_CAMBIADA: 'EVIDENCIA_CAMBIADA',
  REEMPLAZADA_POR_REVISION: 'REEMPLAZADA_POR_REVISION',
})

// Traspaso desde la Revisión documental (experimental). `origen: 'REVISION'` nunca reemplaza en silencio un renglón CONFIRMADO: exige
// `reemplazarConfirmada: true` y, si lo reemplaza, la confirmación anterior se conserva en el historial. `packCompraConfirmadoRevision`
// es el Pack Compra que el operador confirmó en la Revisión para esta ejecución experimental; es un dato distinto del maestro HFSQL y
// nunca se completa desde él.
export const CODIGO_CONFIRMACION_EXISTENTE = 'CONFIRMACION_EXISTENTE'
const PACK_COMPRA_MAXIMO = 99_999_999
const normalizarPackCompraRevision = (valor) => {
  if (valor === undefined) return undefined
  if (valor === null) return null
  if (typeof valor !== 'string' || !/^\d+(\.\d{1,6})?$/.test(valor.trim()) || !(Number(valor) > 0) || Number(valor) > PACK_COMPRA_MAXIMO) {
    throw new DocumentosComprasError('«packCompraConfirmadoRevision» debe ser un decimal positivo', 400, 'PACK_COMPRA_REVISION_INVALIDO')
  }
  const [entera, fraccion = ''] = valor.trim().split('.')
  return `${entera.replace(/^0+(?=\d)/, '')}.${fraccion.padEnd(6, '0')}`
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const exigirUuid = (valor, nombre) => {
  const texto = typeof valor === 'string' ? valor.toLowerCase() : ''
  if (!UUID.test(texto)) throw new DocumentosComprasError(`El ID de ${nombre} no es válido`, 400)
  return texto
}

const descripcionDe = (documento) => {
  const { comprobante, proveedor } = documento
  const numero = comprobante?.puntoVenta != null && comprobante?.numero != null
    ? `${String(comprobante.puntoVenta).padStart(4, '0')}-${String(comprobante.numero).padStart(8, '0')}` : null
  return [proveedor?.razonSocial ?? proveedor?.razonSocialImpresa, comprobante?.categoria, comprobante?.letra, numero].filter(Boolean).join(' ')
}

// Identidad documental con la forma de INTEGRAL_5; sin ejecución de origen: la confirmación pertenece a la factura.
const identidadDe = (documento) => {
  if (typeof documento?.pdfSha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(documento.pdfSha256)) {
    throw new DocumentosComprasError('El documento no tiene registrado el hash de su PDF: no se pueden vincular confirmaciones a la factura exacta', 422, 'DOCUMENTO_SIN_HASH')
  }
  return {
    documentoId: documento.id,
    pdfSha256: documento.pdfSha256.toLowerCase(),
    ejecucionOrigen: null,
    ejecucionSha256: null,
    descripcion: descripcionDe(documento),
  }
}

const canonico = (valor) => {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(',')}]`
  if (valor != null && typeof valor === 'object') return `{${Object.keys(valor).sort().map((clave) => `${JSON.stringify(clave)}:${canonico(valor[clave])}`).join(',')}}`
  return JSON.stringify(valor === undefined ? null : valor)
}

// Huella de la evidencia documental de UN renglón: lo que el laboratorio muestra del documento (evidencia OCR del renglón
// y su lectura de matching, sin el artículo SES, que se controla aparte). Mismo documento + PDF + línea + artículo con otra
// evidencia dan otra huella.
export const huellaEvidenciaRenglon = ({ evidencia, matching }, numeroLinea) => {
  const lectura = matching.find((item) => item.numeroLinea === numeroLinea)
  const ocr = (evidencia?.renglones ?? []).find((item) => item.numeroLinea === numeroLinea) ?? null
  return createHash('sha256').update(canonico({
    numeroLinea,
    ocr,
    lectura: lectura == null ? null : {
      tipoLinea: lectura.tipoLinea ?? null,
      descripcion: lectura.descripcion ?? null,
      codigoProveedor: lectura.codigoProveedor ?? null,
      unidad: lectura.unidad ?? null,
      cantidad: lectura.cantidad ?? null,
    },
  })).digest('hex')
}

// Vigencia por evidencia de un registro guardado (el artículo se resuelve con los cambios informados).
const vigenciaDe = (registro, huellaActual) => {
  if (huellaActual == null) return { vigente: false, motivo: 'RENGLON_INEXISTENTE' }
  if (registro.evidenciaRenglonSha256 == null) return { vigente: false, motivo: 'SIN_HUELLA_DE_EVIDENCIA' }
  return registro.evidenciaRenglonSha256 === huellaActual ? { vigente: true, motivo: null } : { vigente: false, motivo: MOTIVOS_INVALIDACION.EVIDENCIA_CAMBIADA }
}

const archivar = (guardado, registro, motivo, articuloSesIdNuevo, ahora) => ({
  ...guardado,
  renglones: guardado.renglones.filter((item) => item.numeroLinea !== registro.numeroLinea),
  invalidadas: [...(guardado.invalidadas ?? []), { ...registro, invalidadaEn: ahora.toISOString(), motivoInvalidacion: motivo, articuloSesIdNuevo }],
})

// Almacén de las confirmaciones en archivos JSON (circuito experimental de los laboratorios). Interfaz común con el almacén PostgreSQL operativo:
//  - `clave`: identifica la unidad que se serializa dentro del proceso.
//  - `leer`: devuelve el contenido guardado o uno vacío con la identidad dada.
//  - `escribir`: persiste el contenido completo (`fecha` es la instancia única del evento lógico).
export const crearAlmacenPresentacionesArchivo = ({ obtenerDirectorio = directorioResultadosLaboratorioIa } = {}) => {
  const rutaArchivo = (empresaId, documentoId) => join(obtenerDirectorio(), exigirUuid(empresaId, 'empresa'), exigirUuid(documentoId, 'documento'), ARCHIVO_PRESENTACIONES_LABORATORIO_IA)
  return {
    clave: ({ empresaId, documentoId }) => rutaArchivo(empresaId, documentoId),
    leer: async ({ empresaId, documentoId, identidad }) => {
      try {
        return await leerGuardado(rutaArchivo(empresaId, documentoId), identidad)
      } catch (error) {
        if (error instanceof SyntaxError) throw new DocumentosComprasError('El archivo de confirmaciones de presentación está dañado', 500, 'PRESENTACIONES_DANADAS')
        throw new DocumentosComprasError(
          /otro documento/.test(error.message) ? 'Las confirmaciones guardadas pertenecen a otro documento o a otro PDF' : 'El archivo de confirmaciones de presentación no es válido',
          409,
          'PRESENTACIONES_NO_VALIDAS',
        )
      }
    },
    escribir: ({ empresaId, documentoId, guardado }) => escribirGuardado(rutaArchivo(empresaId, documentoId), guardado),
  }
}

// Almacén PostgreSQL del matching operativo por documento (Etapa 2 de la consolidación, docs/01-Backend/11-…). Sin archivos, sin respaldo en archivos ni
// doble escritura. La lectura usa el cliente de la empresa (`db`, o `tx` dentro de la sección protegida por la reserva); la escritura EXIGE `tx`, el cliente
// de la transacción que posee el advisory lock de la reserva: nunca el Prisma exterior.
export const crearAlmacenPresentacionesPg = ({ repositorio = matchingOperativoRepositorioPg } = {}) => ({
  clave: ({ empresaId, documentoId }) => `pg:${exigirUuid(empresaId, 'empresa')}:${exigirUuid(documentoId, 'documento')}`,
  leer: async ({ db, tx, documentoId, identidad }) => {
    const contenido = await repositorio.obtener({ db: tx ?? db, documentoId })
    if (contenido == null) return { version: VERSION_MATCHING_PRESENTACIONES, documento: identidad, renglones: [] }
    if (contenido.version !== VERSION_MATCHING_PRESENTACIONES) {
      throw new DocumentosComprasError('El matching guardado del documento no es válido', 409, 'PRESENTACIONES_NO_VALIDAS')
    }
    if (contenido.documento?.documentoId !== identidad.documentoId || contenido.documento?.pdfSha256 !== identidad.pdfSha256) {
      throw new DocumentosComprasError('Las confirmaciones guardadas pertenecen a otro documento o a otro PDF', 409, 'PRESENTACIONES_NO_VALIDAS')
    }
    return contenido
  },
  escribir: async ({ tx, documentoId, guardado, fecha }) => {
    if (tx == null) throw new DocumentosComprasError('La escritura del matching operativo requiere la transacción protegida por la reserva', 500, 'MATCHING_SIN_TRANSACCION')
    await repositorio.guardar({ tx, documentoId, contenido: guardado, fecha })
  },
})

export const crearLaboratorioIaPresentacionesService = ({
  contextoService = laboratorioIaService,
  obtenerDirectorio = directorioResultadosLaboratorioIa,
  almacen = crearAlmacenPresentacionesArchivo({ obtenerDirectorio }),
  ahora = () => new Date(),
} = {}) => {
  // Escrituras serializadas por unidad de almacenamiento dentro del proceso.
  const colas = new Map()
  const enCola = (clave, operacion) => {
    const previa = colas.get(clave) ?? Promise.resolve()
    const actual = previa.catch(() => {}).then(operacion)
    colas.set(clave, actual)
    return actual.finally(() => { if (colas.get(clave) === actual) colas.delete(clave) })
  }

  // Renglón del documento y artículo informado (el que el operador ve en pantalla; puede ser una corrección local).
  const resolverRenglon = (contexto, numeroLinea, cuerpo) => {
    const linea = Number(numeroLinea)
    const renglonDocumento = Number.isSafeInteger(linea) ? contexto.matching.find((item) => item.numeroLinea === linea) : null
    if (renglonDocumento == null) throw new DocumentosComprasError('El renglón no existe en el documento', 404)
    if (cuerpo == null || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) throw new DocumentosComprasError('El cuerpo debe ser un objeto', 400)
    const { articuloSesId = null } = cuerpo
    if (articuloSesId !== null && !(Number.isSafeInteger(articuloSesId) && articuloSesId > 0)) throw new DocumentosComprasError('«articuloSesId» debe ser un entero mayor que cero', 400)
    return {
      numeroLinea: linea,
      codigoImpreso: renglonDocumento.codigoProveedor ?? null,
      matching: articuloSesId === null ? null : { articuloSesId },
    }
  }

  return {
    // Confirmaciones guardadas de la factura (sólo lectura). Cada registro trae su vigencia por evidencia; las invalidadas
    // se devuelven aparte como historial. Recuperarlas no requiere confirmar de nuevo.
    obtener: async ({ db, id, empresaId }) => {
      const contexto = await contextoService.obtenerContexto({ db, id })
      const identidad = identidadDe(contexto.documento)
      const guardado = await almacen.leer({ db, empresaId, documentoId: contexto.documento.id, identidad })
      const existe = (numeroLinea) => contexto.matching.some((item) => item.numeroLinea === numeroLinea)
      return {
        documento: identidad,
        renglones: guardado.renglones.map((registro) => ({
          ...registro,
          vigencia: vigenciaDe(registro, existe(registro.numeroLinea) ? huellaEvidenciaRenglon(contexto, registro.numeroLinea) : null),
        })),
        invalidadas: guardado.invalidadas ?? [],
        actualizadoEn: guardado.actualizadoEn ?? null,
      }
    },

    // Guarda la decisión de UN renglón, atada al artículo y a la evidencia actuales. Si ya había una confirmación de otro
    // artículo o de otra evidencia, ésta se conserva como invalidada antes de registrar la nueva.
    // `tx`: cliente de la transacción protegida por la reserva; lo exige el almacén PostgreSQL operativo y lo ignora el de archivos.
    guardar: async ({ db, tx = null, id, empresaId, numeroLinea, cuerpo }) => {
      const contexto = await contextoService.obtenerContexto({ db, id })
      const identidad = identidadDe(contexto.documento)
      const renglon = resolverRenglon(contexto, numeroLinea, cuerpo)
      const validada = validarEntradaRenglon(cuerpo, renglon)
      if (validada.error) throw new DocumentosComprasError(validada.error, 400, 'PRESENTACION_INVALIDA')
      const packRevision = normalizarPackCompraRevision(cuerpo.packCompraConfirmadoRevision)
      if (cuerpo.origen !== undefined && cuerpo.origen !== 'REVISION') throw new DocumentosComprasError('«origen» sólo admite REVISION', 400, 'PRESENTACION_INVALIDA')
      const desdeRevision = cuerpo.origen === 'REVISION'
      const huella = huellaEvidenciaRenglon(contexto, renglon.numeroLinea)

      const documentoId = contexto.documento.id
      return enCola(almacen.clave({ empresaId, documentoId }), async () => {
        const fecha = ahora() // una única instancia por evento lógico: la usan el historial, el registro y la columna de PostgreSQL
        const actual = await almacen.leer({ db, tx, empresaId, documentoId, identidad })
        const previo = actual.renglones.find((item) => item.numeroLinea === renglon.numeroLinea)
        const articuloNuevo = renglon.matching?.articuloSesId ?? null
        // Protección en el servidor: la Revisión no pisa una confirmación del laboratorio sin una orden explícita.
        const reemplazaConfirmada = desdeRevision && previo?.estado === 'CONFIRMADO'
        if (reemplazaConfirmada && cuerpo.reemplazarConfirmada !== true) {
          throw new DocumentosComprasError(
            `El renglón ${renglon.numeroLinea} ya tiene una presentación CONFIRMADA en el laboratorio: confirmá explícitamente el reemplazo para sustituirla.`,
            409,
            CODIGO_CONFIRMACION_EXISTENTE,
          )
        }
        const base = previo == null || (!reemplazaConfirmada && previo.articuloSesId === articuloNuevo && previo.evidenciaRenglonSha256 === huella)
          ? actual
          : archivar(actual, previo, reemplazaConfirmada ? MOTIVOS_INVALIDACION.REEMPLAZADA_POR_REVISION : previo.articuloSesId !== articuloNuevo ? MOTIVOS_INVALIDACION.ARTICULO_CAMBIADO : MOTIVOS_INVALIDACION.EVIDENCIA_CAMBIADA, articuloNuevo, fecha)
        // El Pack Compra de la Revisión se conserva al reconfirmar el mismo artículo desde el laboratorio, y se pierde si el artículo cambió.
        const packFinal = packRevision !== undefined ? packRevision
          : (previo != null && !reemplazaConfirmada && previo.articuloSesId === articuloNuevo ? previo.packCompraConfirmadoRevision ?? null : null)
        const registrado = registrarRenglon({ guardado: base, renglon, valor: validada.valor, ahora: fecha })
        const guardado = {
          ...registrado,
          renglones: registrado.renglones.map((item) => (item.numeroLinea === renglon.numeroLinea ? { ...item, evidenciaRenglonSha256: huella, ...(packFinal != null ? { packCompraConfirmadoRevision: packFinal } : {}) } : item)),
        }
        await almacen.escribir({ tx, empresaId, documentoId, guardado, fecha })
        const registro = guardado.renglones.find((item) => item.numeroLinea === renglon.numeroLinea)
        return { documento: identidad, registro: { ...registro, vigencia: { vigente: true, motivo: null } }, invalidadas: guardado.invalidadas ?? [] }
      })
    },

    // La pantalla informa que el artículo SES de un renglón cambió (o se deshizo la corrección). Si había una confirmación de
    // otro artículo, pasa al historial de invalidadas y no vuelve a valer aunque se regrese al artículo original. No modifica
    // el matching productivo: sólo registra el hecho en el archivo del laboratorio.
    registrarCambioArticulo: async ({ db, tx = null, id, empresaId, numeroLinea, cuerpo }) => {
      const contexto = await contextoService.obtenerContexto({ db, id })
      const identidad = identidadDe(contexto.documento)
      const renglon = resolverRenglon(contexto, numeroLinea, cuerpo)
      const articuloNuevo = renglon.matching?.articuloSesId ?? null
      const documentoId = contexto.documento.id
      return enCola(almacen.clave({ empresaId, documentoId }), async () => {
        const fecha = ahora()
        const actual = await almacen.leer({ db, tx, empresaId, documentoId, identidad })
        const previo = actual.renglones.find((item) => item.numeroLinea === renglon.numeroLinea)
        if (previo == null || previo.articuloSesId === articuloNuevo) return { documento: identidad, invalidada: false, invalidadas: actual.invalidadas ?? [] }
        const guardado = { ...archivar(actual, previo, MOTIVOS_INVALIDACION.ARTICULO_CAMBIADO, articuloNuevo, fecha), actualizadoEn: fecha.toISOString() }
        await almacen.escribir({ tx, empresaId, documentoId, guardado, fecha })
        return { documento: identidad, invalidada: true, invalidadas: guardado.invalidadas }
      })
    },
  }
}

// Instancia EXPERIMENTAL (archivos JSON de los laboratorios).
const laboratorioIaPresentacionesService = crearLaboratorioIaPresentacionesService()
export default laboratorioIaPresentacionesService

// Instancia OPERATIVA (PostgreSQL de la empresa): matching confirmado por documento del circuito operativo. La usan sólo los consumidores operativos.
export const presentacionesOperativasService = crearLaboratorioIaPresentacionesService({ almacen: crearAlmacenPresentacionesPg() })
