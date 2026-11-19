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

// Interpretaciones que se pueden ejecutar desde Laboratorio 2. La habitual (COMPACTA_2) es la predeterminada; «Fiscal completo» es experimental y
// se elige de manera explícita. El servidor valida la elección (lista cerrada) y guarda cada ejecución identificando su familia.
export const FAMILIA_HABITUAL = 'COMPACTA_2'
export const FAMILIA_FISCAL_EXPERIMENTAL = 'FISCAL_EXPERIMENTAL_1'
export const OPCIONES_INTERPRETACION = Object.freeze([
  Object.freeze({ valor: FAMILIA_HABITUAL, etiqueta: 'Habitual (COMPACTA_2)', ayuda: 'Interpretación habitual: renglones y pie fiscal estructurado.' }),
  Object.freeze({ valor: FAMILIA_FISCAL_EXPERIMENTAL, etiqueta: 'Fiscal completo (experimental)', ayuda: 'Además de los renglones, la IA entrega el IVA y los impuestos de cada renglón y el pie económico final. Sólo para prueba.' }),
])
export const interpretacionElegida = (valor) => (OPCIONES_INTERPRETACION.some((opcion) => opcion.valor === valor) ? valor : FAMILIA_HABITUAL)
export const esInterpretacionExperimental = (valor) => valor === FAMILIA_FISCAL_EXPERIMENTAL
// Etiqueta de la familia de una ejecución guardada, según el prompt con que se hizo (las anteriores se muestran como estaban).
export const etiquetaInterpretacionDePrompt = (prompt) => (typeof prompt === 'string' && prompt.includes('FISCAL_EXPERIMENTAL_1') ? 'Fiscal completo (experimental)' : null)
