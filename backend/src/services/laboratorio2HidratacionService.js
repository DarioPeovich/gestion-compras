import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import { prepararAB, RAIZ_RESULTADOS_AB } from '../../scripts/experimentos/abTerraLunaLincoln.mjs'
import { prepararBaidist, RAIZ_RESULTADOS_BAIDIST } from '../../scripts/experimentos/abTerraLunaBaidist.mjs'
import { prepararTrafigura, RAIZ_RESULTADOS_TRAFIGURA } from '../../scripts/experimentos/abTerraLunaTrafigura.mjs'
import { analizarPieFiscal, VERSION_RESPUESTA_COMPACTA_2 } from '../domain/laboratorioIa/contratoCompacta2.js'
import { VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1, verificarResultadoFiscal } from '../domain/laboratorioIa/contratoFiscalCompleto.js'
import { VERSION_INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalCompleto.js'
import { VERSION_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalObjetivos.js'
import { VERSION_INSTRUCCIONES_IMAGEN_DIRECTA } from '../domain/laboratorioIa/contratoImagenDirecta.js'
import { VERSION_RESPUESTA_FISCAL_CLASIFICADO_1, comoFiscalExperimental1, verificarClasificacionRenglones } from '../domain/laboratorioIa/contratoFiscalClasificado.js'
import { VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalClasificado.js'
import { VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, comoFiscalClasificado1, verificarAlternativasCantidad } from '../domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalIncertidumbre.js'
import { VERSION_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalModalidad.js'
import { VERSION_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa.js'
import { VERSION_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa2.js'
import { VERSION_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalOrientativa3.js'
import { VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 } from '../domain/laboratorioIa/promptsLaboratorio2FiscalAutonoma.js'
import { VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK } from '../domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPack.js'
import { DocumentosComprasError } from './documentosComprasService.js'

const VERSION_RESPUESTA = 'LABORATORIO_2_RESPUESTA_COMPACTA_1'

const CASOS = Object.freeze({
  '266c09b3-2748-409e-a7cb-b85ddfcd247d': Object.freeze({
    nombre: 'Lincoln A 0004-00254179', preparar: prepararAB, raiz: RAIZ_RESULTADOS_AB,
  }),
  'ed646cdc-6ef0-4bc6-b1b0-74fed8740bc3': Object.freeze({
    nombre: 'Baidist A 0013-00044198', preparar: prepararBaidist, raiz: RAIZ_RESULTADOS_BAIDIST,
  }),
  'd2479e39-43bd-458f-859c-63dede2833dd': Object.freeze({
    nombre: 'Trafigura/Puma A 01111-00197635', preparar: prepararTrafigura, raiz: RAIZ_RESULTADOS_TRAFIGURA,
  }),
})

const leerJson = async (ruta) => JSON.parse(await readFile(ruta, 'utf8'))

const ejecucionesGuardadas = async (raiz) => (await readdir(raiz, { withFileTypes: true }))
  .filter((entrada) => entrada.isDirectory() && entrada.name.startsWith('ejecucion-'))
  .map((entrada) => entrada.name)
  .sort()
  .reverse()

const cargarUltimaExitosa = async ({ raiz, pdfSha256 }) => {
  for (const nombre of await ejecucionesGuardadas(raiz)) {
    const directorio = path.join(raiz, nombre)
    let metricas
    let respuesta
    try {
      [metricas, respuesta] = await Promise.all([
        leerJson(path.join(directorio, 'metricas.json')),
        leerJson(path.join(directorio, 'respuesta.json')),
      ])
    } catch {
      continue
    }
    if (metricas.estado !== 'COMPLETADA'
      || metricas.estructura?.valida !== true
      || metricas.estructura?.cobertura?.completa !== true
      || metricas.modeloUtilizado !== 'gpt-6.1-terra'
      || metricas.razonamientoUtilizado !== 'low'
      || metricas.pdfSha256 !== pdfSha256
      || respuesta.version !== VERSION_RESPUESTA) continue
    return { ejecucionId: nombre, metricas, respuesta }
  }
  throw new DocumentosComprasError(
    'No existe una ejecución guardada y completa de COMPACTA_1 con Terra Low para este documento',
    404,
    'LABO2_HIDRATACION_SIN_EJECUCION',
  )
}

export const cargarFuenteHidratacionLaboratorio2 = async ({ documentoId, pdfSha256 = null }) => {
  const caso = CASOS[documentoId]
  if (caso == null) {
    throw new DocumentosComprasError(
      'La prueba de hidratación sólo está disponible para Lincoln, Baidist y Trafigura/Puma',
      404,
      CODIGO_CASO_NO_ADMITIDO,
    )
  }

  const preparado = await caso.preparar()
  if (preparado.entrada?.confirmadoPorOperador?.documentoId !== documentoId) {
    throw new DocumentosComprasError('La entrada guardada pertenece a otro documento', 409, 'LABO2_HIDRATACION_IDENTIDAD_INVALIDA')
  }
  if (pdfSha256 != null && preparado.pdf.sha256 !== String(pdfSha256).toLowerCase()) {
    throw new DocumentosComprasError('El PDF actual no coincide con la ejecución guardada', 409, 'LABO2_HIDRATACION_PDF_MODIFICADO')
  }

  const ejecucion = await cargarUltimaExitosa({ raiz: caso.raiz, pdfSha256: preparado.pdf.sha256 })
  return {
    caso: caso.nombre,
    documentoId,
    pdfSha256: preparado.pdf.sha256,
    ejecucionId: ejecucion.ejecucionId,
    entrada: preparado.entrada,
    respuesta: ejecucion.respuesta,
    metricas: {
      modelo: ejecucion.metricas.modeloUtilizado,
      razonamiento: ejecucion.metricas.razonamientoUtilizado,
      estado: ejecucion.metricas.estado,
    },
  }
}

// La evidencia que se envía a la IA (construirEvidenciaIntegral) omite a propósito la clasificación de cada renglón (ARTICULO / CONCEPTO),
// de modo que una ejecución guardada por la pantalla no la trae. El adaptador hacia NuevoComprobante sí la necesita para materializar un
// «Otro concepto» (-99). Esta función la restablece SOLO desde la clasificación que SES ya tiene en el documento (`tipoLinea`), nunca la
// infiere por ausencia de artículo, descripción, proveedor o importe, y sólo sobre el renglón cuya evidencia impresa es EXACTAMENTE la de la
// ejecución. No toca la respuesta de la IA ni lo guardado: devuelve una fuente nueva.
//  - CONCEPTO: la evidencia debe coincidir (si no, la ejecución quedó desactualizada) y el renglón no puede tener artículo SES ni Pack Compra.
//  - ARTICULO: se informa la clasificación sólo si la evidencia coincide, para que un artículo sin asociación se siga rechazando.
//  - Un renglón que ya trae clasificación, o sin `tipoLinea` conocido en el documento, no cambia.
const evidenciaDelRenglon = (renglon) => JSON.stringify({
  numeroLinea: renglon.numeroLinea,
  descripcionImpresa: renglon.descripcionImpresa ?? null,
  unidadImpresa: renglon.unidadImpresa ?? null,
  cantidadImpresa: renglon.cantidadImpresa ?? null,
  celdas: (renglon.celdas ?? []).map((celda) => ({ ordenColumna: celda.ordenColumna, valorImpreso: celda.valorImpreso ?? null, valorNumerico: celda.valorNumerico ?? null })),
})

export const restablecerClasificacionRenglones = ({ fuente, contexto }) => {
  const renglones = fuente?.entrada?.observadoEnDocumento?.renglones
  if (!Array.isArray(renglones) || renglones.every((renglon) => renglon.clasificacion != null)) return fuente
  const tipos = new Map((contexto?.matching ?? []).filter((renglon) => renglon.tipoLinea === 'CONCEPTO' || renglon.tipoLinea === 'ARTICULO').map((renglon) => [renglon.numeroLinea, renglon.tipoLinea]))
  const actuales = new Map((contexto?.evidencia?.renglones ?? []).map((renglon) => [renglon.numeroLinea, renglon]))
  if (tipos.size === 0 || actuales.size === 0) return fuente
  const conArticulo = new Set((fuente.entrada.conocidoPorSes?.articulosPorRenglon ?? []).filter((item) => item.articuloSesId != null).map((item) => item.numeroLinea))
  const confirmados = new Set((fuente.entrada.confirmadoPorOperador?.renglones ?? []).map((item) => item.numeroLinea))
  const clasificados = renglones.map((renglon) => {
    const tipo = tipos.get(renglon.numeroLinea)
    if (renglon.clasificacion != null || tipo == null) return renglon
    const actual = actuales.get(renglon.numeroLinea)
    const coincide = actual != null && evidenciaDelRenglon(actual) === evidenciaDelRenglon(renglon)
    if (tipo === 'ARTICULO') return coincide ? { ...renglon, clasificacion: 'ARTICULO' } : renglon
    if (!coincide) {
      throw new DocumentosComprasError(
        `La evidencia impresa del renglón ${renglon.numeroLinea} (concepto) ya no coincide con la de la interpretación guardada (${fuente.ejecucionId}): volvé a consultar en Laboratorio 2.`,
        409,
        'LABO2_EJECUCION_DESACTUALIZADA',
      )
    }
    if (conArticulo.has(renglon.numeroLinea) || confirmados.has(renglon.numeroLinea)) {
      throw new DocumentosComprasError(
        `El renglón ${renglon.numeroLinea} está clasificado como concepto en el documento pero la interpretación guardada (${fuente.ejecucionId}) le asocia un artículo SES o un Pack Compra: no se inventa un artículo para un concepto.`,
        409,
        'LABO2_CLASIFICACION_INCONSISTENTE',
      )
    }
    return { ...renglon, clasificacion: 'CONCEPTO' }
  })
  return { ...fuente, entrada: { ...fuente.entrada, observadoEnDocumento: { ...fuente.entrada.observadoEnDocumento, renglones: clasificados } } }
}

export const CASOS_HIDRATACION_LABORATORIO_2 = CASOS
export const CODIGO_CASO_NO_ADMITIDO = 'LABO2_HIDRATACION_CASO_NO_ADMITIDO'

// Ejecuciones guardadas por la pantalla de Laboratorio 2 (almacén `ejecuciones`). Dos familias, cada una con su contrato:
//  - COMPACTA_2 + PROMPT_7_VOCABULARIO (la vigente): lleva además el pie fiscal estructurado. Se devuelve tal como la guardó la
//    consulta, junto con el contexto comercial informado y la verificación SES (estructura guardada y análisis del pie), que se
//    mantienen APARTE de la respuesta original de la IA: la verificación sólo informa, no corrige ningún valor.
//  - COMPACTA_1 + PROMPT_3 / PROMPT_5 / PROMPT_6 (históricas, PROMPT_2 no se acepta): siguen siendo compatibles.
// Siempre con Terra Low, COMPLETADA, estructura válida, cobertura completa y mismo PDF. Reutiliza la entrada y la respuesta tal como se
// guardaron: no consulta a la IA, no prepara de nuevo y no escribe.
export const PROMPT_COMPACTA_2 = 'LABORATORIO_2_PROMPT_7_VOCABULARIO'
// FISCAL_EXPERIMENTAL_1: COMPACTA_2 + fiscalLinea + resultadoFiscal (la IA entrega la interpretación fiscal completa; SES la verifica y la transporta).
export const PROMPT_FISCAL_EXPERIMENTAL_1 = VERSION_INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1
// Familias cuya respuesta lleva el pie fiscal estructurado (la vigente de un documento es la más reciente de cualquiera de ellas).
export const FAMILIAS_PIE_FISCAL = Object.freeze(['COMPACTA_2', 'FISCAL_EXPERIMENTAL_1', 'FISCAL_CLASIFICADO_1', 'FISCAL_INCERTIDUMBRE_1', 'FISCAL_MODALIDAD_1', 'FISCAL_ORIENTATIVA_1', 'FISCAL_ORIENTATIVA_2', 'FISCAL_ORIENTATIVA_3', 'FISCAL_AUTONOMA_1', 'FISCAL_AUTONOMA_SIN_PACK_1'])
export const esFamiliaPieFiscal = (familia) => FAMILIAS_PIE_FISCAL.includes(familia)
const PROMPTS_COMPACTA_1 = ['LABORATORIO_2_PROMPT_3', 'LABORATORIO_2_PROMPT_5', 'LABORATORIO_2_PROMPT_6']

export const familiaDeEjecucion = (registro) => familiaDe(registro)

const familiaDe = (registro) => {
  const prompt = registro.versiones?.instrucciones
  const esquema = registro.versiones?.esquema
  if (prompt === PROMPT_COMPACTA_2 && esquema === VERSION_RESPUESTA_COMPACTA_2) return 'COMPACTA_2'
  // Las dos variantes del prompt fiscal responden con el mismo contrato: se hidratan, verifican y revisan igual; el prompt queda identificado en la ejecución.
  if ((prompt === PROMPT_FISCAL_EXPERIMENTAL_1 || prompt === VERSION_INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1 || prompt === VERSION_INSTRUCCIONES_IMAGEN_DIRECTA) && esquema === VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1) return 'FISCAL_EXPERIMENTAL_1'
  // PROMPT_8.1 tiene su propio contrato (tipoRenglon y numeroLineaOrigen): se identifica aparte para que cada ejecución muestre qué versión la produjo.
  if (prompt === VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1 && esquema === VERSION_RESPUESTA_FISCAL_CLASIFICADO_1) return 'FISCAL_CLASIFICADO_1'
  // PROMPT_8.2: contrato propio (alternativasCantidad sobre el de 8.1).
  if (prompt === VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 && esquema === VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1) return 'FISCAL_INCERTIDUMBRE_1'
  // PROMPT_8.4 (experimental): mismo contrato que PROMPT_8.2, con la modalidad documental confirmada; se identifica aparte por su prompt.
  if (prompt === VERSION_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1 && esquema === VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1) return 'FISCAL_MODALIDAD_1'
  // PROMPT_8.5 (experimental): mismo contrato que PROMPT_8.2, con la modalidad como contexto orientativo; se identifica aparte por su prompt.
  if (prompt === VERSION_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1 && esquema === VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1) return 'FISCAL_ORIENTATIVA_1'
  // PROMPT_8.6 (experimental): mismo contrato que PROMPT_8.2, derivado de 8.5; se identifica aparte por su prompt.
  if (prompt === VERSION_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2 && esquema === VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1) return 'FISCAL_ORIENTATIVA_2'
  // PROMPT_8.7 (experimental): mismo contrato que PROMPT_8.2, derivado de 8.6 con el costo de referencia; se identifica aparte por su prompt.
  if (prompt === VERSION_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3 && esquema === VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1) return 'FISCAL_ORIENTATIVA_3'
  // PROMPT_8.8 (experimental): mismo contrato que PROMPT_8.2, derivado de 8.7 sin orientación de modalidad; se identifica aparte por su prompt.
  if (prompt === VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 && esquema === VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1) return 'FISCAL_AUTONOMA_1'
  // PROMPT_8.8_SIN_PACK (circuito operativo): mismo contrato que PROMPT_8.2; la entrada no lleva PackCompra.
  if (prompt === VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK && esquema === VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1) return 'FISCAL_AUTONOMA_SIN_PACK_1'
  if (PROMPTS_COMPACTA_1.includes(prompt) && esquema === VERSION_RESPUESTA) return 'COMPACTA_1'
  return null
}

// Verificación de SES de una respuesta con pie fiscal. Cada familia tiene su propio verificador económico. COMPACTA_2 verifica el pie por apariciones
// (analizarPieFiscal). FISCAL_EXPERIMENTAL_1 NO lo ejecuta: el pie final lo entrega la IA en resultadoFiscal y su coherencia (netos, IVA, impuestos
// internos, percepciones y total) la verifica sólo verificarResultadoFiscal, sin corregirlo. La estructura (cobertura, identidad, referencias) es la
// misma para todas. Las familias con alternativas de cantidad verifican sobre la forma de 8.1 (sin alternativasCantidad, sin alterar la respuesta) y
// además las alternativas declaradas por Terra. La revisión operativa la usa también sobre la respuesta con las correcciones del operador.
const FAMILIAS_CON_ALTERNATIVAS = ['FISCAL_INCERTIDUMBRE_1', 'FISCAL_MODALIDAD_1', 'FISCAL_ORIENTATIVA_1', 'FISCAL_ORIENTATIVA_2', 'FISCAL_ORIENTATIVA_3', 'FISCAL_AUTONOMA_1', 'FISCAL_AUTONOMA_SIN_PACK_1']
export const verificarRespuestaPieFiscal = ({ familia, json, estructura }) => {
  if (familia === 'FISCAL_EXPERIMENTAL_1') return { estructura, fiscalCompleto: verificarResultadoFiscal({ json }) }
  if (FAMILIAS_CON_ALTERNATIVAS.includes(familia)) {
    const comoClasificado = comoFiscalClasificado1(json)
    return { estructura, fiscalCompleto: verificarResultadoFiscal({ json: comoFiscalExperimental1(comoClasificado) }), clasificacion: verificarClasificacionRenglones({ json: comoClasificado }), alternativas: verificarAlternativasCantidad({ json }) }
  }
  // Mismo verificador fiscal (sobre la forma de FISCAL_EXPERIMENTAL_1) y verificación de las referencias estructuradas.
  if (familia === 'FISCAL_CLASIFICADO_1') return { estructura, fiscalCompleto: verificarResultadoFiscal({ json: comoFiscalExperimental1(json) }), clasificacion: verificarClasificacionRenglones({ json }) }
  return { estructura, pieFiscal: analizarPieFiscal({ json }) }
}

const FUENTE_SIN_EJECUCION = () => new DocumentosComprasError(
  'No existe una ejecución guardada y completa de COMPACTA_1 o COMPACTA_2 con Terra Low para este documento',
  404,
  'LABO2_HIDRATACION_SIN_EJECUCION',
)

// `familia` (circuito operativo): sólo cuentan las ejecuciones de esa familia; las de otras no la desplazan, no la reemplazan ni se usan en su lugar.
// Sin `familia` rige la selección de los circuitos históricos y experimentales.
export const cargarFuenteDesdeEjecucionesGuardadas = async ({ ejecuciones, empresaId, documentoId, pdfSha256, soloCompacta2 = false, familia: soloFamilia = null }) => {
  if (pdfSha256 == null) {
    throw new DocumentosComprasError('El documento no informa la huella de su PDF', 409, 'LABO2_HIDRATACION_PDF_MODIFICADO')
  }
  const pdf = String(pdfSha256).toLowerCase()
  const mismoPdf = (registro) => String(registro.versiones?.pdfSha256 ?? '').toLowerCase() === pdf
  const esValida = (registro) => registro.estado === 'COMPLETADA'
    && registro.estructura?.valida === true
    && registro.estructura?.cobertura?.completa === true
    && registro.respuestaOriginal?.json?.version === registro.versiones?.esquema
    && registro.metricas?.modeloUtilizado === 'gpt-6.1-terra'
    && registro.metricas?.razonamientoUtilizado === 'low'
    && mismoPdf(registro)
    && registro.entrada?.confirmadoPorOperador?.documentoId === documentoId
  const registros = await ejecuciones.listar({ empresaId, documentoId })
  // Una ejecución COMPACTA_2 completada de este PDF es la interpretación vigente: si no es utilizable se informa, NUNCA se la
  // reemplaza en silencio por una anterior (COMPACTA_1 histórica u otra COMPACTA_2).
  const admitida = (registro) => (soloFamilia == null ? esFamiliaPieFiscal(familiaDe(registro)) : familiaDe(registro) === soloFamilia)
  const vigente = registros.find((registro) => registro.estado === 'COMPLETADA' && admitida(registro) && mismoPdf(registro))
  let registro = null
  if (vigente != null) {
    if (!esValida(vigente)) {
      throw new DocumentosComprasError(
        `La última ejecución COMPACTA_2 de este documento (${vigente.ejecucionId}) no es utilizable (estructura inválida, cobertura incompleta o modelo distinto): no se reemplaza por una anterior. Volvé a consultar en Laboratorio 2.`,
        409,
        'LABO2_HIDRATACION_EJECUCION_NO_UTILIZABLE',
      )
    }
    registro = vigente
  } else if (soloCompacta2) {
    return null
  } else if (soloFamilia != null) {
    throw FUENTE_SIN_EJECUCION()
  } else {
    registro = registros.find((candidata) => familiaDe(candidata) === 'COMPACTA_1' && esValida(candidata)) ?? null
  }
  if (registro == null) throw FUENTE_SIN_EJECUCION()
  const familia = familiaDe(registro)
  const esCompacta2 = esFamiliaPieFiscal(familia)
  return {
    caso: `${registro.documento?.proveedorImpreso?.razonSocial ?? 'Documento'} ${registro.documento?.id ?? documentoId}`,
    documentoId,
    pdfSha256: pdf,
    ejecucionId: registro.ejecucionId,
    entrada: registro.entrada,
    respuesta: registro.respuestaOriginal.json,
    metricas: { modelo: registro.metricas.modeloUtilizado, razonamiento: registro.metricas.razonamientoUtilizado, estado: registro.estado },
    contrato: {
      familia: esCompacta2 ? familia : 'COMPACTA_1',
      prompt: registro.versiones?.instrucciones ?? null,
      esquema: registro.versiones?.esquema ?? null,
      huellaInstrucciones: registro.versiones?.instruccionesSha256 ?? null,
      huellaEsquema: registro.versiones?.esquemaSha256 ?? null,
    },
    contextoComercial: registro.contextoComercial ?? null,
    versiones: registro.versiones ?? null,
    // Confirmación del operador en Review, ligada a ESTA ejecución (null si todavía no la confirmó). La respuesta original no se toca.
    confirmacionReview: registro.confirmacionReview ?? null,
    // Verificación de SES (aparte de la respuesta de la IA, que no se toca). Sólo COMPACTA_2 y posteriores tienen pie fiscal que analizar.
    verificacionSes: esCompacta2 ? verificarRespuestaPieFiscal({ familia, json: registro.respuestaOriginal.json, estructura: registro.estructura }) : null,
  }
}
