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
