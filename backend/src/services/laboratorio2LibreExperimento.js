import { createHash } from 'node:crypto'

import { preciosLaboratorio2 } from '../config/laboratorioIaConfig.js'
import {
  ESQUEMA_RESPUESTA_COMPACTA_2, NOMBRE_ESQUEMA_COMPACTA_2, enriquecerEntradaCompacta2, huellaEsquemaCompacta2,
} from '../domain/laboratorioIa/contratoCompacta2.js'
import { HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE, INSTRUCCIONES_PROMPT_7_LIBRE } from '../domain/laboratorioIa/promptsLaboratorio2Libre.js'
import { contenidoConsultaLaboratorioIa, estimarCostoUsd } from './laboratorioIaInterpretacionService.js'

// Experimento de interpretación económica LIBRE (variante LABORATORIO_2_PROMPT_7_LIBRE + contrato COMPACTA_2 sin cambios). Sólo PREPARA:
// no llama a OpenAI, no lee ni escribe bases de datos y no toca archivos. No integra nada con el circuito operativo.
//
// La entrada de cada caso es la original (misma evidencia documental, mismo matching y mismo PackCompra) con DOS diferencias controladas:
//  1. confirmadoPorOperador ya no declara una modalidad de facturación que el operador no confirmó (modoFacturacion y
//     unidadesPorPackConfirmadas en null, sin modoFacturacionGeneral): se conservan artículo SES y PackCompra confirmados.
//  2. sugerenciasSES: la modalidad que SES deriva del PackCompra de cada artículo, marcada como NO confirmada por el operador. Es la misma
//     derivación que hoy se envía como si fuese una confirmación; aquí se declara su origen y puede ser cuestionada.
export const MODELO_LIBRE = 'gpt-6.1-terra'
export const RAZONAMIENTO_LIBRE = 'low'
export const MAX_SALIDA_LIBRE = 32_000
export const ORIGEN_SUGERENCIA = 'DERIVADA_DEL_PACKCOMPRA_POR_SES'

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')

export const construirSugerenciasSES = (confirmados) => ({
  origen: ORIGEN_SUGERENCIA,
  confirmadaPorOperador: false,
  descripcion: 'SES sugiere la modalidad a partir del PackCompra confirmado de cada artículo. El operador no confirmó la modalidad de facturación de este documento.',
  renglones: confirmados.map((renglon) => ({
    numeroLinea: renglon.numeroLinea, modalidadSugerida: 'PACK', unidadesPorPackSugeridas: renglon.packCompraConfirmadoRevision,
  })),
})

// entrada original → entrada del experimento (no muta la original).
export const construirEntradaLibre = ({ entrada, datos }) => {
  const enriquecida = enriquecerEntradaCompacta2({ entrada, datos })
  const confirmados = enriquecida.confirmadoPorOperador.renglones
  const confirmadoPorOperador = { ...enriquecida.confirmadoPorOperador }
  delete confirmadoPorOperador.modoFacturacionGeneral
  confirmadoPorOperador.renglones = confirmados.map((renglon) => ({ ...renglon, modoFacturacion: null, unidadesPorPackConfirmadas: null }))
  return { ...enriquecida, confirmadoPorOperador, sugerenciasSES: construirSugerenciasSES(confirmados) }
}

export const construirSolicitudLibre = ({ entrada, pdf, seleccion = { model: MODELO_LIBRE, reasoningEffort: RAZONAMIENTO_LIBRE } }) => ({
  model: seleccion.model,
  reasoning: { effort: seleccion.reasoningEffort },
  instructions: INSTRUCCIONES_PROMPT_7_LIBRE,
  input: [{ role: 'user', content: contenidoConsultaLaboratorioIa({ entrada, pdf }) }],
  text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_COMPACTA_2, strict: true, schema: ESQUEMA_RESPUESTA_COMPACTA_2 } },
  max_output_tokens: MAX_SALIDA_LIBRE,
  store: false,
})

// Estimación previa: a los tokens de entrada de una ejecución de referencia con el MISMO documento se suma la diferencia de texto (prompt,
// esquema y entrada) a razón de 4 caracteres por token; la salida se estima por rango sobre la de referencia. Cota orientativa con la tarifa
// configurada, no un costo facturado.
export const estimarCostoLibre = ({ solicitud, referencia, precios = preciosLaboratorio2 }) => {
  const tarifa = precios(solicitud.model)
  const entradaTexto = solicitud.input[0].content.find(({ type }) => type === 'input_text')?.text ?? ''
  const caracteres = solicitud.instructions.length + JSON.stringify(solicitud.text.format.schema).length + entradaTexto.length
  const caracteresReferencia = referencia.instrucciones.length + JSON.stringify(referencia.esquema).length + referencia.entradaTexto.length
  const tokensEntrada = referencia.tokens.entrada + Math.ceil((caracteres - caracteresReferencia) / 4)
  const salida = { minimo: referencia.tokens.salida + referencia.salidaDelta[0], maximo: referencia.tokens.salida + referencia.salidaDelta[1] }
  if (tarifa == null) return { tarifa, tokensEntrada, salida, costoUsd: null }
  return {
    tarifa, tokensEntrada, salida,
    costoUsd: {
      minimo: estimarCostoUsd({ entrada: tokensEntrada, salida: salida.minimo }, tarifa),
      maximo: estimarCostoUsd({ entrada: tokensEntrada, salida: salida.maximo }, tarifa),
    },
  }
}

export const prepararCasoLibre = ({ entrada, datos, pdf, referencia, seleccion }) => {
  const entradaLibre = construirEntradaLibre({ entrada, datos })
  const solicitud = construirSolicitudLibre({ entrada: entradaLibre, pdf, seleccion })
  const revisable = structuredClone(solicitud)
  for (const parte of revisable.input[0].content) if (parte.type === 'input_file') parte.file_data = `[PDF en base64: ${pdf.tamanoBytes ?? pdf.bytes.length} bytes, sha256 ${pdf.sha256}]`
  return {
    entrada: entradaLibre,
    solicitud,
    solicitudRevisable: revisable,
    estimacion: referencia == null ? null : estimarCostoLibre({ solicitud, referencia }),
    huellas: {
      instrucciones: 'LABORATORIO_2_PROMPT_7_LIBRE', instruccionesSha256: HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE,
      esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', esquemaSha256: huellaEsquemaCompacta2(),
      solicitud: sha256(JSON.stringify(revisable)),
    },
  }
}

// Comparación renglón por renglón de dos respuestas (cantidad física, costo unitario, neto e impuesto interno).
export const compararRenglones = (base, nueva) => {
  const campos = ['cantidadFisica', 'costoUnitarioFisico', 'netoLinea', 'impuestoInterno']
  return nueva.renglones.map((renglon) => {
    const anterior = base.renglones.find((otro) => otro.numeroLinea === renglon.numeroLinea)
    const diferencias = Object.fromEntries(campos.filter((campo) => String(anterior?.[campo] ?? null) !== String(renglon[campo] ?? null)).map((campo) => [campo, { antes: anterior?.[campo] ?? null, ahora: renglon[campo] ?? null }]))
    return { numeroLinea: renglon.numeroLinea, igual: Object.keys(diferencias).length === 0, diferencias }
  })
}

// ───────── Prueba cruzada «sábana corta»: contexto comercial confiable sobre la modalidad habitual del proveedor ─────────
// Mismo prompt (LABORATORIO_2_PROMPT_7_LIBRE, sin cambios) y mismo contrato (COMPACTA_2). La única diferencia respecto de la entrada del
// experimento libre es `sugerenciasSES`:
//  - Con una modalidad habitual del proveedor confirmada por el operador, esa es la sugerencia (origen MODALIDAD_HABITUAL_DEL_PROVEEDOR) y se
//    declara su procedencia. Es información comercial para razonar: la modalidad de ESTE documento sigue sin estar confirmada
//    (confirmadaPorOperador: false) y la evidencia documental sigue decidiendo.
//  - Sin ella (modalidadHabitual null) se conserva la sugerencia derivada del PackCompra y se declara explícitamente que no hay modalidad
//    habitual confirmada: no se inventa ninguna.
export const ORIGEN_MODALIDAD_HABITUAL = 'MODALIDAD_HABITUAL_DEL_PROVEEDOR'
export const MODALIDADES_HABITUALES = Object.freeze({ UNIDADES_FISICAS: 'UNIDAD' })

export const construirEntradaCruzada = ({ entrada, datos, contexto }) => {
  const libre = construirEntradaLibre({ entrada, datos })
  if (contexto?.modalidadHabitual == null) {
    return { ...libre, sugerenciasSES: { ...libre.sugerenciasSES, modalidadHabitualProveedor: null } }
  }
  const modalidadSugerida = MODALIDADES_HABITUALES[contexto.modalidadHabitual]
  if (modalidadSugerida == null) throw new Error(`Modalidad habitual desconocida: ${contexto.modalidadHabitual}`)
  return {
    ...libre,
    sugerenciasSES: {
      origen: ORIGEN_MODALIDAD_HABITUAL,
      confirmadaPorOperador: false,
      modalidadHabitualProveedor: {
        valor: contexto.modalidadHabitual,
        confirmadaPorOperador: true,
        procedencia: contexto.procedencia,
        observacion: contexto.observacion,
      },
      descripcion: 'El operador no confirmó la modalidad de facturación de este documento. SES aporta como contexto comercial la modalidad habitual del proveedor, que el operador conoce y confirmó.',
      renglones: libre.confirmadoPorOperador.renglones.map((renglon) => ({ numeroLinea: renglon.numeroLinea, modalidadSugerida, unidadesPorPackSugeridas: null })),
    },
  }
}

export const prepararCasoCruzado = ({ entrada, datos, pdf, contexto, referencia, seleccion }) => {
  const entradaCruzada = construirEntradaCruzada({ entrada, datos, contexto })
  const solicitud = construirSolicitudLibre({ entrada: entradaCruzada, pdf, seleccion })
  const revisable = structuredClone(solicitud)
  for (const parte of revisable.input[0].content) if (parte.type === 'input_file') parte.file_data = `[PDF en base64: ${pdf.tamanoBytes ?? pdf.bytes.length} bytes, sha256 ${pdf.sha256}]`
  return {
    entrada: entradaCruzada,
    solicitud,
    solicitudRevisable: revisable,
    estimacion: referencia == null ? null : estimarCostoLibre({ solicitud, referencia }),
    huellas: {
      instrucciones: 'LABORATORIO_2_PROMPT_7_LIBRE', instruccionesSha256: HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE,
      esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', esquemaSha256: huellaEsquemaCompacta2(),
      solicitud: sha256(JSON.stringify(revisable)),
    },
  }
}

// ───────── Experimento de vocabulario inequívoco (LABORATORIO_2_PROMPT_7_VOCABULARIO) ─────────
// La entrada es la de la prueba cruzada con una única diferencia: los valores de la sugerencia usan el vocabulario nuevo (la modalidad se
// nombra por la magnitud —UNIDAD_FISICA / PRESENTACION— y la cantidad de unidades por presentación se llama
// unidadesFisicasPorPresentacionSugeridas). La procedencia, el origen, los datos confirmados y el orden del JSON no cambian.
import { HUELLA_INSTRUCCIONES_PROMPT_7_VOCABULARIO, INSTRUCCIONES_PROMPT_7_VOCABULARIO } from '../domain/laboratorioIa/promptsLaboratorio2Vocabulario.js'

export const construirEntradaVocabulario = ({ entrada, datos, contexto }) => {
  const cruzada = construirEntradaCruzada({ entrada, datos, contexto })
  const renglones = cruzada.sugerenciasSES.renglones.map((renglon) => ({
    numeroLinea: renglon.numeroLinea,
    modalidadSugerida: renglon.modalidadSugerida === 'UNIDAD' ? 'UNIDAD_FISICA' : 'PRESENTACION',
    unidadesFisicasPorPresentacionSugeridas: renglon.unidadesPorPackSugeridas,
  }))
  return { ...cruzada, sugerenciasSES: { ...cruzada.sugerenciasSES, renglones } }
}

export const prepararCasoVocabulario = ({ entrada, datos, pdf, contexto, referencia, seleccion = { model: MODELO_LIBRE, reasoningEffort: RAZONAMIENTO_LIBRE } }) => {
  const entradaVocabulario = construirEntradaVocabulario({ entrada, datos, contexto })
  const solicitud = { ...construirSolicitudLibre({ entrada: entradaVocabulario, pdf, seleccion }), instructions: INSTRUCCIONES_PROMPT_7_VOCABULARIO }
  const revisable = structuredClone(solicitud)
  for (const parte of revisable.input[0].content) if (parte.type === 'input_file') parte.file_data = `[PDF en base64: ${pdf.tamanoBytes ?? pdf.bytes.length} bytes, sha256 ${pdf.sha256}]`
  return {
    entrada: entradaVocabulario,
    solicitud,
    solicitudRevisable: revisable,
    estimacion: referencia == null ? null : estimarCostoLibre({ solicitud, referencia }),
    huellas: {
      instrucciones: 'LABORATORIO_2_PROMPT_7_VOCABULARIO', instruccionesSha256: HUELLA_INSTRUCCIONES_PROMPT_7_VOCABULARIO,
      esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', esquemaSha256: huellaEsquemaCompacta2(),
      solicitud: sha256(JSON.stringify(revisable)),
    },
  }
}
