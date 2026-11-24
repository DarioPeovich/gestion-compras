// Laboratorio 2 (experimental): lógica pura del matching + Pack Compra por renglón. El Pack Compra no se propone ni se deduce:
// el operador elige UNIDADES (1) o PACK (N positivo). La presentación documental UNIDAD / PACK no se pide acá.

const DECIMAL = /^\d+(\.\d{1,6})?$/
export const packCanonicoLabo2 = (valor) => {
  const texto = String(valor ?? '').trim().replace(',', '.')
  if (!DECIMAL.test(texto) || !(Number(texto) > 0) || Number(texto) > 99_999_999) return null
  const [entera, fraccion = ''] = texto.split('.')
  return `${entera.replace(/^0+(?=\d)/, '')}.${fraccion.padEnd(6, '0')}`
}

// Estado inicial del control a partir de lo guardado para el MISMO artículo.
export const borradorPackDesdeRegistro = (registro, articuloId) => {
  if (registro == null || articuloId == null || registro.articuloSesId !== articuloId) return { modo: '', unidades: '' }
  const canonico = packCanonicoLabo2(registro.packCompraConfirmadoRevision)
  if (canonico == null) return { modo: '', unidades: '' }
  if (canonico === '1.000000') return { modo: 'UNIDADES', unidades: '' }
  return { modo: 'PACK', unidades: String(Number(canonico)) }
}

// Cuerpo para el guardado experimental, o un error legible. Borrador (confirmado:false): el modo documental queda desconocido.
export const construirGuardadoLabo2 = ({ articuloId, modo, unidades }) => {
  if (articuloId == null) return { error: 'El renglón no tiene artículo SES' }
  let pack
  if (modo === 'UNIDADES') pack = '1.000000'
  else if (modo === 'PACK') {
    pack = packCanonicoLabo2(unidades)
    if (pack == null) return { error: 'Indicá las unidades por pack (un número mayor que cero)' }
  } else return { error: 'Elegí Unidades o Pack' }
  return {
    cuerpo: {
      articuloSesId: articuloId,
      origen: 'REVISION',
      confirmado: false,
      matchingCorrecto: true,
      modoFacturacion: null,
      unidadesPorPack: null,
      packCompraConfirmadoRevision: pack,
    },
  }
}

// Modo de facturación documental: «¿Cómo expresa esta factura las cantidades de los artículos?». Sin valor predeterminado.
export const OPCIONES_MODO_DOCUMENTAL = Object.freeze([
  { valor: 'UNIDADES', etiqueta: 'Unidades', ayuda: 'Las cantidades impresas representan unidades físicas.' },
  { valor: 'PACKS', etiqueta: 'Packs', ayuda: 'Las cantidades impresas representan presentaciones de compra (se usa el Pack Compra confirmado de cada artículo).' },
  { valor: 'MIXTO', etiqueta: 'Mixto', ayuda: 'Se define individualmente para cada artículo.' },
])

// Cuerpo para guardar la selección general. Cambiar de modo parte de cero en MIXTO: los renglones no se heredan de otra elección.
export const construirGuardadoModoGeneral = (general) => (
  OPCIONES_MODO_DOCUMENTAL.some((opcion) => opcion.valor === general) ? { cuerpo: { general, renglones: {} } } : { error: 'Elegí cómo expresa la factura las cantidades' }
)

// Cuerpo para fijar UNIDAD o PACK en un renglón de un modo MIXTO, conservando lo ya elegido en los demás.
export const construirGuardadoModoRenglon = (modoActual, numeroLinea, valor) => {
  if (modoActual?.general !== 'MIXTO') return { error: 'La definición por renglón sólo existe en el modo Mixto' }
  if (!['UNIDAD', 'PACK'].includes(valor)) return { error: 'Elegí Unidad o Pack' }
  return { cuerpo: { general: 'MIXTO', renglones: { ...(modoActual.renglones ?? {}), [String(numeroLinea)]: valor } } }
}

// Estado de lectura del modo documental guardado, según el servidor (null = sin confirmar).
export const resumenModoDocumental = (modo, renglonesRequeridos = []) => {
  if (modo?.general == null) return { confirmado: false, pendientes: renglonesRequeridos.length }
  if (modo.general !== 'MIXTO') return { confirmado: true, pendientes: 0 }
  const pendientes = renglonesRequeridos.filter((numeroLinea) => !['UNIDAD', 'PACK'].includes(modo.renglones?.[String(numeroLinea)])).length
  return { confirmado: pendientes === 0, pendientes }
}

// Selector manual de modelo y razonamiento. El catálogo (modelos y niveles admitidos) lo informa el servidor en la preparación;
// acá sólo se resuelve la selección vigente: lo elegido por el operador si sigue siendo válido, o la predeterminada.
export const nivelesDe = (datos, modelo) => {
  const entrada = datos?.modelosDisponibles?.find((item) => item.modelo === modelo)
  return (entrada?.niveles ?? []).map((nivel) => ({ nivel, verificado: entrada.verificados.includes(nivel) }))
}
export const seleccionDe = (datos, modeloElegido, razonamientoElegido) => {
  if (datos?.modelosDisponibles == null || datos.seleccionPredeterminada == null) return null
  const modelo = datos.modelosDisponibles.some((item) => item.modelo === modeloElegido) ? modeloElegido : datos.seleccionPredeterminada.modelo
  const niveles = nivelesDe(datos, modelo).map(({ nivel }) => nivel)
  const razonamiento = niveles.includes(razonamientoElegido)
    ? razonamientoElegido
    : (modelo === datos.seleccionPredeterminada.modelo ? datos.seleccionPredeterminada.razonamiento : niveles[0])
  return { modelo, razonamiento }
}

export const etiquetaPack =(valor) => {
  const canonico = packCanonicoLabo2(valor)
  return canonico == null ? null : (canonico === '1.000000' ? 'Unidades (1)' : `Pack ×${Number(canonico)}`)
}

// Candidato del fuzzy de Review V2 ({ articuloId, codigoSes, descripcion }) → artículo local con la forma de una selección manual.
// Sólo adapta la forma: no confirma nada ni propone un Pack Compra.
export const articuloDesdeCandidato = (candidato) => {
  const articuloId = Number(candidato?.articuloId)
  if (!Number.isSafeInteger(articuloId) || articuloId <= 0) return null
  return {
    articuloId,
    codigoSes: String(candidato.codigoSes ?? articuloId),
    descripcionSes: typeof candidato.descripcion === 'string' ? candidato.descripcion : null,
  }
}

// Interpretaciones que se pueden ejecutar desde Laboratorio 2. La habitual (predeterminada) desde el 24/11/2026 es «Fiscal autónoma con costo de referencia SES» (PROMPT_8.8);
// PROMPT_8.2 (la habitual anterior), PROMPT_8, PROMPT_8.1, COMPACTA_2 y las variantes 8.4 a 8.7 siguen seleccionables para comparación y diagnóstico. El servidor valida la
// elección (lista cerrada) y guarda cada ejecución identificando su familia.
export const FAMILIA_COMPACTA_2 = 'COMPACTA_2'
export const FAMILIA_FISCAL_EXPERIMENTAL = 'FISCAL_EXPERIMENTAL_1'
export const FAMILIA_FISCAL_OBJETIVOS = 'FISCAL_OBJETIVOS_1'
// PROMPT_8.1: PROMPT_8 + clasificación explícita de cada renglón (tipoRenglon) y vínculo de cada percepción con su renglón (numeroLineaOrigen).
export const FAMILIA_FISCAL_CLASIFICADO = 'FISCAL_CLASIFICADO_1'
// PROMPT_8.2: PROMPT_8.1 + alternativas de cantidad (unidades físicas frente a packs) cuando Terra no puede determinarlo; el operador elige en Review. Habitual hasta el 24/11/2026.
export const FAMILIA_FISCAL_INCERTIDUMBRE = 'FISCAL_INCERTIDUMBRE_1'
// PROMPT_8.4 (EXPERIMENTAL): PROMPT_8.2 + la modalidad documental (Unidades / Packs / Mixto) que el operador confirma antes de consultar. No es la habitual.
export const FAMILIA_FISCAL_MODALIDAD = 'FISCAL_MODALIDAD_1'
// PROMPT_8.5 (EXPERIMENTAL): PROMPT_8.2 + la misma selección de modalidad, pero como contexto comercial ORIENTATIVO (no como dato dado). No es la habitual.
export const FAMILIA_FISCAL_ORIENTATIVA = 'FISCAL_ORIENTATIVA_1'
// PROMPT_8.6 (EXPERIMENTAL): PROMPT_8.5 con el bloque de alternativasCantidad sustituido. No es la habitual.
export const FAMILIA_FISCAL_ORIENTATIVA_2 = 'FISCAL_ORIENTATIVA_2'
// PROMPT_8.7 (EXPERIMENTAL): PROMPT_8.6 + el precio de costo unitario de referencia de SES en los datos maestros. No es la habitual.
export const FAMILIA_FISCAL_ORIENTATIVA_3 = 'FISCAL_ORIENTATIVA_3'
// PROMPT_8.8: PROMPT_8.7 sin ninguna orientación de modalidad documental (no se pide Unidades/Packs/Mixto) y con el costo de referencia de SES. Habitual desde el 24/11/2026.
export const FAMILIA_FISCAL_AUTONOMA = 'FISCAL_AUTONOMA_1'
// Habitual: PROMPT_8.8. Los prompts anteriores (8.2, PROMPT_8, 8.1, COMPACTA_2, el experimental y las variantes 8.4 a 8.7) siguen seleccionables para comparación y diagnóstico.
export const FAMILIA_HABITUAL = FAMILIA_FISCAL_AUTONOMA
export const OPCIONES_INTERPRETACION = Object.freeze([
  Object.freeze({ valor: FAMILIA_FISCAL_AUTONOMA, etiqueta: 'Fiscal autónoma con costo de referencia SES (PROMPT_8.8, habitual)', ayuda: 'Interpretación habitual: renglones, IVA e impuestos de cada renglón, pie económico final, clasificación de renglones y percepciones. Terra interpreta las cantidades físicas con el documento, los artículos vinculados, el Pack Compra confirmado y el costo de referencia de SES, sin que indiques si la factura viene en Unidades, Packs o Mixto. Si no puede determinar la cantidad de un artículo, lo declara y elegís en Review.' }),
  Object.freeze({ valor: FAMILIA_FISCAL_INCERTIDUMBRE, etiqueta: 'Fiscal con incertidumbre de cantidad (PROMPT_8.2, anterior)', ayuda: 'Interpretación habitual anterior, conservada para comparación: igual que la habitual pero sin el costo de referencia de SES. Si Terra no puede determinar si la cantidad de un artículo son unidades físicas o packs, lo declara y el operador elige en Review.' }),
  Object.freeze({ valor: FAMILIA_FISCAL_OBJETIVOS, etiqueta: 'Fiscal completo por objetivos (PROMPT_8, anterior)', ayuda: 'Interpretación anterior, conservada para comparación: renglones, IVA e impuestos de cada renglón y pie económico final.' }),
  Object.freeze({ valor: FAMILIA_COMPACTA_2, etiqueta: 'COMPACTA_2 (alternativa anterior)', ayuda: 'Interpretación anterior: renglones y pie fiscal estructurado.' }),
  Object.freeze({ valor: FAMILIA_FISCAL_EXPERIMENTAL, etiqueta: 'Fiscal completo (experimental)', ayuda: 'Mismo resultado que PROMPT_8, con un prompt que expresa procedimientos en lugar de objetivos. Sólo para prueba.' }),
  Object.freeze({ valor: FAMILIA_FISCAL_CLASIFICADO, etiqueta: 'Fiscal clasificado (PROMPT_8.1)', ayuda: 'Igual que PROMPT_8, y además Terra clasifica cada renglón (artículo, concepto comercial o percepción) y vincula cada percepción con su renglón.' }),
  Object.freeze({ valor: FAMILIA_FISCAL_MODALIDAD, etiqueta: 'Fiscal con modalidad documental (PROMPT_8.4, experimental)', ayuda: 'Como PROMPT_8.2, pero antes de consultar confirmás cómo expresa la factura sus cantidades (Unidades, Packs o Mixto) y esa modalidad viaja a la IA junto con el Pack Compra de cada artículo. Terra conserva la posibilidad de declarar una incertidumbre real.' }),
  Object.freeze({ valor: FAMILIA_FISCAL_ORIENTATIVA, etiqueta: 'Fiscal con modalidad orientativa (PROMPT_8.5, experimental)', ayuda: 'Como PROMPT_8.2, pero antes de consultar elegís cómo expresa la factura sus cantidades (Unidades, Packs o Mixto) y esa elección viaja a la IA sólo como contexto comercial orientativo: la evidencia del documento decide y Terra conserva su libertad de interpretación y la posibilidad de declarar una incertidumbre real.' }),
  Object.freeze({ valor: FAMILIA_FISCAL_ORIENTATIVA_2, etiqueta: 'Fiscal con modalidad orientativa y alternativas reformuladas (PROMPT_8.6, experimental)', ayuda: 'Como PROMPT_8.5 (la elección de modalidad viaja sólo como contexto orientativo), pero con una instrucción más acotada para declarar alternativas de cantidad: sólo cuando Terra no logra resolver la cantidad física con toda la evidencia y el contexto disponibles.' }),
  Object.freeze({ valor: FAMILIA_FISCAL_ORIENTATIVA_3, etiqueta: 'Fiscal con modalidad orientativa y costo de referencia SES (PROMPT_8.7, experimental)', ayuda: 'Como PROMPT_8.6, y además Terra recibe el precio de costo unitario de referencia de SES de cada artículo (leído de HFSQL) como información orientativa para discernir la cantidad física; no condiciona el costo que interpreta del documento.' }),
])
export const interpretacionElegida = (valor) => (OPCIONES_INTERPRETACION.some((opcion) => opcion.valor === valor) ? valor : FAMILIA_HABITUAL)
export const esInterpretacionExperimental = (valor) => valor === FAMILIA_FISCAL_EXPERIMENTAL
export const etiquetaInterpretacion = (valor) => OPCIONES_INTERPRETACION.find((opcion) => opcion.valor === valor)?.etiqueta ?? null
// Etiqueta de la familia de una ejecución guardada, según el prompt con que se hizo (las anteriores se muestran como estaban). Sólo las
// experimentales llevan marca; la habitual (PROMPT_8.8), PROMPT_8.2 y COMPACTA_2 se identifican por el nombre del prompt.
export const etiquetaInterpretacionDePrompt = (prompt) => {
  if (typeof prompt !== 'string') return null
  if (prompt.includes('IMAGEN_DIRECTA')) return 'Fiscal completo · imagen directa (experimental)'
  if (prompt.includes('PROMPT_8_8')) return 'Fiscal autónoma con costo de referencia SES (PROMPT_8.8)'
  if (prompt.includes('PROMPT_8_7')) return 'Fiscal con modalidad orientativa y costo de referencia SES (PROMPT_8.7, experimental)'
  if (prompt.includes('PROMPT_8_6')) return 'Fiscal con modalidad orientativa y alternativas reformuladas (PROMPT_8.6, experimental)'
  if (prompt.includes('PROMPT_8_5')) return 'Fiscal con modalidad orientativa (PROMPT_8.5, experimental)'
  if (prompt.includes('PROMPT_8_4')) return 'Fiscal con modalidad documental (PROMPT_8.4, experimental)'
  if (prompt.includes('PROMPT_8_2')) return 'Fiscal con incertidumbre de cantidad (PROMPT_8.2)'
  if (prompt.includes('PROMPT_8_1')) return 'Fiscal clasificado (PROMPT_8.1)'
  return prompt.includes('FISCAL_EXPERIMENTAL_1') ? 'Fiscal completo (experimental)' : null
}
