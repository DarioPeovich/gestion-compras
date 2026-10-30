// Laboratorio IA — INTEGRAL_5: matching y presentación confirmada por el operador.
//
// Lógica pura y persistencia del JSON de confirmaciones. Reutiliza los datos documentales y el matching artículo–SES de
// la ejecución original (la misma que recibió INTEGRAL_4). No consulta a la IA, a PostgreSQL ni a HFSQL, no usa las
// fórmulas inferidas y no extrae packs de las descripciones: la presentación sólo la declara el operador.
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

export const VERSION_MATCHING_PRESENTACIONES = 'matching_presentaciones_integral_5_v1'
export const MODOS_FACTURACION = Object.freeze(['UNIDAD', 'PACK'])
export const ESTADOS_RENGLON = Object.freeze({ CONFIRMADO: 'CONFIRMADO', PENDIENTE: 'PENDIENTE' })

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const esEnteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

// Renglones del documento tal como los vio la ejecución original, con el matching que el operador ya había corregido en
// Review. Un renglón sin artículo SES queda con matching null: se muestra pendiente, no se inventa.
export function construirRenglonesDocumentales(registro) {
  const documental = registro?.entrada?.observadoEnDocumento?.renglones
  const asociaciones = registro?.entrada?.conocidoPorSes?.articulosPorRenglon
  if (!Array.isArray(documental) || !Array.isArray(asociaciones)) throw new Error('La ejecución no tiene renglones ni asociaciones de artículos')
  const porLinea = new Map(asociaciones.map((asociacion) => [asociacion.numeroLinea, asociacion]))
  return documental.map((renglon) => {
    const asociacion = porLinea.get(renglon.numeroLinea)
    const articuloSesId = Number.isSafeInteger(asociacion?.articuloSesId) ? asociacion.articuloSesId : null
    return {
      numeroLinea: renglon.numeroLinea,
      codigoImpreso: renglon.codigoImpreso ?? null,
      descripcionImpresa: renglon.descripcionImpresa ?? null,
      cantidadImpresa: renglon.cantidadImpresa ?? null,
      matching: articuloSesId == null ? null : {
        articuloSesId,
        origenAsociacion: asociacion.origenAsociacion ?? null,
        descripcionSes: asociacion.maestro?.disponible ? (asociacion.maestro.descripcion ?? null) : null,
      },
    }
  })
}

export function identificarDocumento(registro, sha256Ejecucion) {
  const { documento } = registro
  if (typeof documento?.id !== 'string' || typeof documento?.pdf?.sha256 !== 'string') throw new Error('La ejecución no identifica el documento')
  const { comprobante, proveedorImpreso } = documento
  return {
    documentoId: documento.id,
    pdfSha256: documento.pdf.sha256,
    ejecucionOrigen: registro.ejecucionId ?? null,
    ejecucionSha256: sha256Ejecucion,
    descripcion: [proveedorImpreso?.razonSocial, comprobante?.categoria, comprobante?.letra,
      comprobante?.puntoVenta != null && comprobante?.numero != null
        ? `${String(comprobante.puntoVenta).padStart(4, '0')}-${String(comprobante.numero).padStart(8, '0')}` : null,
    ].filter(Boolean).join(' '),
  }
}

// Valida lo que el operador envía para un renglón. `confirmado: true` exige todo; un borrador (`confirmado: false`)
// conserva lo parcial pero nunca guarda un valor inválido. Devuelve { error } o { valor } ya normalizado.
export function validarEntradaRenglon(entrada, renglon) {
  if (entrada == null || typeof entrada !== 'object' || Array.isArray(entrada)) return { error: 'El cuerpo debe ser un objeto' }
  const { confirmado, matchingCorrecto, modoFacturacion = null, unidadesPorPack = null } = entrada
  if (typeof confirmado !== 'boolean') return { error: '«confirmado» debe ser verdadero o falso' }
  if (typeof matchingCorrecto !== 'boolean') return { error: '«matchingCorrecto» debe ser verdadero o falso' }
  if (modoFacturacion !== null && !MODOS_FACTURACION.includes(modoFacturacion)) return { error: '«modoFacturacion» debe ser UNIDAD o PACK' }
  if (modoFacturacion === 'PACK' && unidadesPorPack !== null && !esEnteroPositivo(unidadesPorPack)) {
    return { error: 'Las unidades por pack deben ser un entero mayor que cero' }
  }
  if (modoFacturacion !== 'PACK' && unidadesPorPack !== null) return { error: 'Las unidades por pack sólo corresponden a PACK' }
  if (confirmado) {
    if (renglon.matching == null) return { error: 'No se puede confirmar un renglón sin artículo SES vinculado' }
    if (!matchingCorrecto) return { error: 'Para confirmar hay que verificar que el artículo SES corresponde' }
    if (modoFacturacion === null) return { error: 'Para confirmar hay que elegir UNIDAD o PACK' }
    if (modoFacturacion === 'PACK' && unidadesPorPack === null) return { error: 'Un renglón PACK necesita unidades por pack mayores que cero' }
  }
  if (matchingCorrecto && renglon.matching == null) return { error: 'No se puede verificar un matching inexistente' }
  return { valor: { confirmado, matchingCorrecto, modoFacturacion, unidadesPorPack: modoFacturacion === 'PACK' ? unidadesPorPack : null } }
}

// Une los renglones documentales con lo guardado. Un registro guardado sólo cuenta si el artículo SES que confirmó sigue
// siendo el actual del renglón; si cambió, queda pendiente y se avisa.
export function combinarConGuardado(renglones, guardado) {
  const porLinea = new Map((guardado?.renglones ?? []).map((registro) => [registro.numeroLinea, registro]))
  return renglones.map((renglon) => {
    const registro = porLinea.get(renglon.numeroLinea) ?? null
    const articuloActual = renglon.matching?.articuloSesId ?? null
    const vigente = registro != null && registro.articuloSesId === articuloActual
    const confirmado = vigente && registro.estado === ESTADOS_RENGLON.CONFIRMADO && articuloActual != null
    return {
      ...renglon,
      matchingCorrecto: vigente ? registro.matchingCorrecto === true : false,
      modoFacturacion: vigente ? registro.modoFacturacion : null,
      unidadesPorPack: vigente ? registro.unidadesPorPack : null,
      estado: confirmado ? ESTADOS_RENGLON.CONFIRMADO : ESTADOS_RENGLON.PENDIENTE,
      confirmadoEn: confirmado ? registro.confirmadoEn : null,
      advertencia: registro != null && !vigente ? 'El artículo SES vinculado cambió desde la última confirmación' : null,
    }
  })
}

export function resumir(renglones) {
  const confirmados = renglones.filter((renglon) => renglon.estado === ESTADOS_RENGLON.CONFIRMADO).length
  const pendientes = renglones.filter((renglon) => renglon.estado !== ESTADOS_RENGLON.CONFIRMADO)
  return { total: renglones.length, confirmados, pendientes: pendientes.length, numerosPendientes: pendientes.map((renglon) => renglon.numeroLinea) }
}

export async function leerGuardado(archivo, documento) {
  let bytes
  try {
    bytes = await readFile(archivo, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return { version: VERSION_MATCHING_PRESENTACIONES, documento, renglones: [] }
    throw error
  }
  const guardado = JSON.parse(bytes)
  if (guardado.version !== VERSION_MATCHING_PRESENTACIONES) throw new Error(`Versión del archivo de confirmaciones desconocida: ${guardado.version}`)
  if (guardado.documento?.documentoId !== documento.documentoId || guardado.documento?.pdfSha256 !== documento.pdfSha256) {
    throw new Error('El archivo de confirmaciones pertenece a otro documento')
  }
  return guardado
}

// Escritura atómica (archivo temporal + rename) para no dejar un JSON a medias si el proceso se corta.
export async function escribirGuardado(archivo, guardado) {
  await mkdir(path.dirname(archivo), { recursive: true })
  const temporal = `${archivo}.${process.pid}.tmp`
  await writeFile(temporal, `${JSON.stringify(guardado, null, 2)}\n`)
  await rename(temporal, archivo)
}

// Registra la entrada validada de un renglón. Devuelve el nuevo contenido del archivo sin tocar el recibido.
export function registrarRenglon({ guardado, renglon, valor, ahora = new Date() }) {
  const registro = {
    documentoId: guardado.documento.documentoId,
    numeroLinea: renglon.numeroLinea,
    codigoImpreso: renglon.codigoImpreso,
    articuloSesId: renglon.matching?.articuloSesId ?? null,
    matchingCorrecto: valor.matchingCorrecto,
    modoFacturacion: valor.modoFacturacion,
    unidadesPorPack: valor.unidadesPorPack,
    estado: valor.confirmado ? ESTADOS_RENGLON.CONFIRMADO : ESTADOS_RENGLON.PENDIENTE,
    confirmadoEn: valor.confirmado ? ahora.toISOString() : null,
  }
  const otros = guardado.renglones.filter((existente) => existente.numeroLinea !== renglon.numeroLinea)
  return {
    ...guardado,
    actualizadoEn: ahora.toISOString(),
    renglones: [...otros, registro].sort((a, b) => a.numeroLinea - b.numeroLinea),
  }
}

export { sha256 }

// ---- API HTTP local -------------------------------------------------------------------------------------------------
// Sólo atiende a 127.0.0.1/localhost. Exige Content-Type: application/json en las escrituras (un formulario o una página
// ajena no puede enviarlo sin preflight, que no se responde) y serializa las escrituras para no pisar el archivo.
const LIMITE_CUERPO_BYTES = 8 * 1024
const HOSTS_PERMITIDOS = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/

const responder = (res, estado, cuerpo, tipo = 'application/json; charset=utf-8') => {
  res.writeHead(estado, { 'Content-Type': tipo, 'Cache-Control': 'no-store', Connection: 'close', 'X-Content-Type-Options': 'nosniff' })
  res.end(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo))
}

const leerCuerpo = (req) => new Promise((resolve, reject) => {
  const partes = []
  let bytes = 0
  req.on('data', (parte) => {
    bytes += parte.length
    if (bytes > LIMITE_CUERPO_BYTES) {
      // Se descarta el resto sin cortar el socket para poder contestar 413; la respuesta cierra la conexión.
      if (bytes - parte.length <= LIMITE_CUERPO_BYTES) reject(Object.assign(new Error('Cuerpo demasiado grande'), { estado: 413 }))
      return
    }
    partes.push(parte)
  })
  req.on('end', () => resolve(Buffer.concat(partes).toString('utf8')))
  req.on('error', reject)
})

export function crearManejadorMatching({ renglones, documento, archivo, pagina, ahora = () => new Date() }) {
  let cola = Promise.resolve()
  const estado = async () => {
    const guardado = await leerGuardado(archivo, documento)
    const combinados = combinarConGuardado(renglones, guardado)
    return { documento, archivo, renglones: combinados, resumen: resumir(combinados) }
  }
  const guardarRenglon = async (numeroLinea, cuerpo) => {
    const renglon = renglones.find((candidato) => candidato.numeroLinea === numeroLinea)
    if (renglon == null) return { estado: 404, cuerpo: { ok: false, error: 'Renglón inexistente' } }
    const validacion = validarEntradaRenglon(cuerpo, renglon)
    if (validacion.error) return { estado: 400, cuerpo: { ok: false, error: validacion.error } }
    const guardado = await leerGuardado(archivo, documento)
    await escribirGuardado(archivo, registrarRenglon({ guardado, renglon, valor: validacion.valor, ahora: ahora() }))
    return { estado: 200, cuerpo: { ok: true, ...(await estado()) } }
  }
  return async (req, res) => {
    try {
      if (!HOSTS_PERMITIDOS.test(req.headers.host ?? '')) return responder(res, 403, { ok: false, error: 'Host no permitido' })
      const { pathname } = new URL(req.url, 'http://localhost')
      if (req.method === 'GET' && pathname === '/') return responder(res, 200, pagina, 'text/html; charset=utf-8')
      if (req.method === 'GET' && pathname === '/api/estado') return responder(res, 200, { ok: true, ...(await estado()) })
      const coincidencia = /^\/api\/renglones\/(\d{1,4})$/.exec(pathname)
      if (req.method === 'PUT' && coincidencia) {
        if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return responder(res, 415, { ok: false, error: 'Se requiere application/json' })
        const texto = await leerCuerpo(req)
        let cuerpo
        try {
          cuerpo = JSON.parse(texto)
        } catch {
          return responder(res, 400, { ok: false, error: 'JSON inválido' })
        }
        const resultado = cola.then(() => guardarRenglon(Number(coincidencia[1]), cuerpo))
        cola = resultado.catch(() => {})
        const { estado: codigo, cuerpo: respuesta } = await resultado
        return responder(res, codigo, respuesta)
      }
      return responder(res, 404, { ok: false, error: 'No encontrado' })
    } catch (error) {
      return responder(res, error.estado ?? 500, { ok: false, error: error.estado ? error.message : 'Error interno al procesar la solicitud' })
    }
  }
}

// ---- Integridad de la ejecución que se abre --------------------------------------------------------------------------
// La pantalla debe abrir exactamente la ejecución que el operador cree abrir. Hay dos fuentes de integridad y se exige UNA:
//  - la solicitud de INTEGRAL_4, que registra la huella de la ejecución que recibió la IA (reproduce el experimento original);
//  - una huella SHA-256 declarada (--ejecucion-sha256), para ejecuciones sin solicitud de INTEGRAL_4 (otra factura).
// En ambos casos se compara con la huella calculada del archivo y cualquier diferencia aborta.
export const FUENTES_INTEGRIDAD = Object.freeze({ SOLICITUD_INTEGRAL_4: 'SOLICITUD_INTEGRAL_4', HUELLA_DECLARADA: 'HUELLA_DECLARADA' })
export function verificarIntegridadEjecucion({ hashEjecucion, solicitudIntegral4 = null, ejecucionSha256 = null }) {
  if ((solicitudIntegral4 == null) === (ejecucionSha256 == null)) {
    return { error: 'Hay que indicar exactamente una fuente de integridad: --solicitud-integral4 o --ejecucion-sha256' }
  }
  if (solicitudIntegral4 != null) {
    return solicitudIntegral4.ejecucionSha256 === hashEjecucion
      ? { fuente: FUENTES_INTEGRIDAD.SOLICITUD_INTEGRAL_4 }
      : { error: 'La ejecución indicada no es la que recibió INTEGRAL_4 (la huella no coincide)' }
  }
  const declarada = String(ejecucionSha256).trim().toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(declarada)) return { error: '--ejecucion-sha256 debe ser una huella SHA-256 de 64 caracteres hexadecimales' }
  return declarada === hashEjecucion
    ? { fuente: FUENTES_INTEGRIDAD.HUELLA_DECLARADA }
    : { error: `La huella de la ejecución (${hashEjecucion}) no coincide con la declarada (${declarada})` }
}
