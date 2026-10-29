import { constants, readFileSync } from 'node:fs'
import { access, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { jsonCanonico, sha256, verificarCatalogo, verificarCatalogoContraRespuesta } from './catalogoDerivacionesIntegral3.js'
import {
  construirEntradaCondiciones,
  ESQUEMA_CONDICIONES_DERIVACIONES,
  NOMBRE_ESQUEMA_CONDICIONES_DERIVACIONES,
  VERSION_CONDICIONES_DERIVACIONES,
} from './contratoCondicionesDerivaciones.js'

// Laboratorio IA — Paso 2: solicitud para que la IA traduzca las condiciones narrativas de INTEGRAL_3 a condiciones
// ejecutables (LABORATORIO_IA_CONDICIONES_EJECUTABLES_1). AISLADO y puro: arma y huellea la solicitud, pero no la envía
// (eso lo hace, con autorización explícita, consultarCondicionesDerivacionesLaboratorioIa.mjs).
//
// Las instrucciones son el prompt LABORATORIO_IA_PROMPT_CONDICIONES_DERIVACIONES_1 propuesto por Codex, versionado tal
// cual en recursos-laboratorio-ia/. La entrada es la de construirEntradaCondiciones; el esquema, el estricto del
// contrato. La solicitud sólo se arma sobre un catálogo vinculado a la vez a la respuesta histórica y a la huella
// congelada.
//
// Además del catálogo, la IA recibe evidencia documental cruda de la factura de origen (un segundo input_text): el
// encabezado y el orden de la columna de descripción y, por renglón, numeroLinea, descripcionImpresa y el valorImpreso
// de esa columna, tal como figuran en la ejecución histórica. Es lo único que necesita para escribir patrones de texto
// con fundamento. No lleva PDF, otra factura, interpretaciones ni fórmulas.

export const VERSION_INSTRUCCIONES_CONDICIONES = 'LABORATORIO_IA_PROMPT_CONDICIONES_DERIVACIONES_1'
// Se lee con saltos de línea normalizados y sin el salto final, igual que los recursos de las reglas IA.
export const INSTRUCCIONES_CONDICIONES_DERIVACIONES = readFileSync(new URL('./recursos-laboratorio-ia/prompt-condiciones-derivaciones-1.txt', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n').replace(/\n$/, '')
export const ENCABEZADO_ENTRADA_CONDICIONES = 'Catálogo congelado de derivaciones (JSON):'
export const ENCABEZADO_EVIDENCIA_DOCUMENTAL = 'Evidencia documental original de la factura (JSON):'

// Evidencia cruda de la columna de descripción. La columna la declara la respuesta histórica (semantica DESCRIPCION);
// los textos, la ejecución histórica (observadoEnDocumento). Sin una columna declarada, o con varias, no se arma.
export const construirEvidenciaDocumental = ({ respuestaOriginal, observado }) => {
  const declaradas = (respuestaOriginal?.interpretacionGeneral?.columnas ?? []).filter(({ semantica }) => semantica === 'DESCRIPCION')
  if (declaradas.length !== 1) throw new Error(`La respuesta histórica debe declarar exactamente una columna DESCRIPCION (declara ${declaradas.length})`)
  const { ordenColumna } = declaradas[0]
  const columna = (observado?.columnas ?? []).find((item) => item.ordenColumna === ordenColumna)
  if (columna == null) throw new Error(`La ejecución histórica no tiene la columna ${ordenColumna}`)
  const renglones = observado.renglones ?? []
  if (renglones.length === 0) throw new Error('La ejecución histórica no tiene renglones')
  return {
    columnaDescripcion: { ordenColumna, encabezadoImpreso: columna.encabezadoImpreso },
    renglones: renglones.map((renglon) => ({
      numeroLinea: renglon.numeroLinea,
      descripcionImpresa: renglon.descripcionImpresa ?? null,
      valorImpreso: (renglon.celdas ?? []).find((celda) => celda.ordenColumna === ordenColumna)?.valorImpreso ?? null,
    })),
  }
}

// Vincula el catálogo con su origen: debe coincidir con la respuesta histórica Y con la huella congelada externa.
export const verificarCatalogoParaConsulta = ({ catalogo, respuestaOriginal, huellaCongelada }) => {
  const errores = []
  if (respuestaOriginal == null) errores.push('falta la respuesta INTEGRAL_3 histórica')
  else errores.push(...verificarCatalogoContraRespuesta(catalogo, respuestaOriginal).errores)
  if (typeof huellaCongelada !== 'string' || !/^[0-9a-f]{64}$/.test(huellaCongelada)) errores.push('falta la huella congelada del catálogo (64 hexadecimales)')
  else errores.push(...verificarCatalogo(catalogo, { huellaEsperada: huellaCongelada }).errores)
  return { valido: errores.length === 0, errores: [...new Set(errores)] }
}

export const construirSolicitudCondiciones = ({ catalogo, respuestaOriginal, huellaCongelada, observado, config }) => {
  const vinculo = verificarCatalogoParaConsulta({ catalogo, respuestaOriginal, huellaCongelada })
  if (!vinculo.valido) throw new Error(`El catálogo no está vinculado a su origen: ${vinculo.errores.join('; ')}`)
  const entrada = construirEntradaCondiciones(catalogo)
  const evidencia = construirEvidenciaDocumental({ respuestaOriginal, observado })
  return {
    model: config.model,
    reasoning: { effort: config.reasoningEffort },
    instructions: INSTRUCCIONES_CONDICIONES_DERIVACIONES,
    input: [{
      role: 'user',
      content: [
        { type: 'input_text', text: `${ENCABEZADO_ENTRADA_CONDICIONES}\n${JSON.stringify(entrada)}` },
        { type: 'input_text', text: `${ENCABEZADO_EVIDENCIA_DOCUMENTAL}\n${JSON.stringify(evidencia)}` },
      ],
    }],
    text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_CONDICIONES_DERIVACIONES, strict: true, schema: ESQUEMA_CONDICIONES_DERIVACIONES } },
    max_output_tokens: config.maxOutputTokens,
    store: false,
  }
}

// Huellas para registrar exactamente qué recibe la IA. `solicitud` es la huella de la solicitud completa: la que se
// revisa en seco y la que debe confirmarse para ejecutar.
export const huellasSolicitudCondiciones = (solicitud, catalogo) => ({
  instrucciones: solicitud.instructions === INSTRUCCIONES_CONDICIONES_DERIVACIONES ? VERSION_INSTRUCCIONES_CONDICIONES : null,
  instruccionesSha256: sha256(solicitud.instructions),
  esquema: VERSION_CONDICIONES_DERIVACIONES,
  esquemaSha256: sha256(JSON.stringify(solicitud.text.format.schema)),
  entradaSha256: sha256(solicitud.input[0].content[0].text),
  evidenciaSha256: sha256(solicitud.input[0].content[1].text),
  catalogoHuella: catalogo.huella,
  solicitud: sha256(jsonCanonico(solicitud)),
})

// ── Salvaguardas de la ejecución (las usa el script; se prueban aquí, sin red) ──

// La ejecución real exige confirmar la huella de la solicitud revisada en seco: lo que se envía es lo que se revisó.
export const verificarAutorizacionConsulta = ({ ejecutar, confirmacion, huellaSolicitud }) => {
  if (!ejecutar) return { ejecutar: false, error: null }
  if (typeof confirmacion !== 'string' || confirmacion === '') return { ejecutar: false, error: '--ejecutar exige --confirmar-solicitud <huella de la solicitud revisada en seco>' }
  if (confirmacion !== huellaSolicitud) return { ejecutar: false, error: `la huella confirmada (${confirmacion}) no es la de la solicitud actual (${huellaSolicitud}): revisar de nuevo en seco` }
  return { ejecutar: true, error: null }
}

// Comprobaciones previas a cualquier llamada. Devuelve la lista de errores; con alguno, no se llama a la API.
//  - solicitud y respuesta son rutas distintas entre sí y distintas de las evidencias de origen (comparación sin distinguir
//    mayúsculas, como el sistema de archivos de Windows);
//  - ninguna está dentro del repositorio ni existe ya (no se sobrescribe);
//  - el directorio de cada salida existe y es escribible.
// Opciones: sin `salidaRespuesta` (revisión en seco) sólo se comprueba la solicitud; con `solicitudEscrita` la solicitud
// ya fue escrita por este proceso y se admite que exista.
const normal = (ruta) => path.resolve(ruta).toLowerCase()
export const verificarDestinosConsulta = async ({ salidaSolicitud, salidaRespuesta = null, origenes = [], repositorio, solicitudEscrita = false }) => {
  const errores = []
  if (!salidaSolicitud) return ['falta la ruta de la solicitud']
  if (salidaRespuesta != null && normal(salidaSolicitud) === normal(salidaRespuesta)) errores.push('la solicitud y la respuesta no pueden ser el mismo archivo')
  const destinos = [['solicitud', salidaSolicitud], ...(salidaRespuesta == null ? [] : [['respuesta', salidaRespuesta]])]
  for (const [nombre, ruta] of destinos) {
    if (origenes.some((origen) => normal(origen) === normal(ruta))) errores.push(`la ${nombre} no puede ser una evidencia de origen`)
    if (!rutaFueraDelRepositorio(ruta, repositorio)) errores.push(`la ${nombre} (${ruta}) está dentro del repositorio: la evidencia se guarda fuera`)
    if (!(nombre === 'solicitud' && solicitudEscrita) && await access(ruta).then(() => true, () => false)) errores.push(`la ${nombre} (${ruta}) ya existe: no se sobrescribe`)
    const directorio = path.dirname(path.resolve(ruta))
    const escribible = await stat(directorio).then((estado) => estado.isDirectory(), () => false) && await access(directorio, constants.W_OK).then(() => true, () => false)
    if (!escribible) errores.push(`el directorio de la ${nombre} (${directorio}) no existe o no es escribible`)
  }
  return [...new Set(errores)]
}

// Ejecución controlada: reserva la respuesta, hace EXACTAMENTE UNA llamada (el cliente no reintenta) y la completa.
// La reserva es una escritura exclusiva: si falla, no se llama. Antes de la reserva se repiten las comprobaciones
// previas, de modo que ningún error de rutas puede llegar a la API.
export const ejecutarConsultaControlada = async ({ cliente, solicitud, huellas, salidaSolicitud, salidaRespuesta, origenes, repositorio, config, obtenerTexto, ahora = () => Date.now() }) => {
  const errores = salidaRespuesta == null
    ? ['falta la ruta de la respuesta']
    : await verificarDestinosConsulta({ salidaSolicitud, salidaRespuesta, origenes: origenes ?? [], repositorio, solicitudEscrita: true })
  if (errores.length > 0) throw new Error(`Se aborta antes de llamar a la API: ${errores.join('; ')}`)
  await writeFile(salidaRespuesta, JSON.stringify({ estado: 'RESERVADA', huellas }, null, 2), { flag: 'wx' })
  const inicio = ahora()
  try {
    const response = await cliente.responses.create(solicitud)
    const texto = obtenerTexto(response)
    let json = null
    try {
      json = JSON.parse(texto)
    } catch {
      // Se conserva el texto: la evaluación informará que no cumple el contrato.
    }
    await writeFile(salidaRespuesta, JSON.stringify({
      ejecutadaEn: new Date().toISOString(), respuestaId: response.id ?? null, estadoRespuesta: response.status ?? null,
      modelo: response.model ?? config.model, razonamiento: config.reasoningEffort, duracionMs: ahora() - inicio,
      usage: response.usage ?? null, huellas, texto, json,
    }, null, 2))
    return { respuestaId: response.id ?? null }
  } catch (error) {
    // Un error técnico se registra y detiene el proceso: nunca se reintenta automáticamente.
    await writeFile(salidaRespuesta, JSON.stringify({
      ejecutadaEn: new Date().toISOString(), duracionMs: ahora() - inicio, huellas,
      error: { nombre: error?.name ?? null, codigo: error?.code ?? null, estadoHttp: error?.status ?? null, mensaje: String(error?.message ?? error), solicitudId: error?.request_id ?? null },
    }, null, 2))
    throw error
  }
}

// Las salidas son evidencia con datos de una factura real: siempre fuera del repositorio.
export const rutaFueraDelRepositorio = (ruta, repositorio) => {
  const relativa = path.relative(path.resolve(repositorio), path.resolve(ruta))
  return relativa.startsWith('..') || path.isAbsolute(relativa)
}
