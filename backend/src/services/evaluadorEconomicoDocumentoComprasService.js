import { decimalAString6, decimalDesde } from '../utils/decimalCompras.js'

export const RESOLUCION_ECONOMICA_ESTADOS = Object.freeze({
  PROPUESTA: 'PROPUESTA',
  AMBIGUA: 'AMBIGUA',
})

export const RESOLUCION_ECONOMICA_MOTIVOS = Object.freeze({
  REGLA_PRECIO_AUSENTE: 'REGLA_PRECIO_AUSENTE',
  COLUMNA_NO_ENCONTRADA: 'COLUMNA_NO_ENCONTRADA',
  COLUMNA_DUPLICADA: 'COLUMNA_DUPLICADA',
  VALOR_DOCUMENTAL_NO_DISPONIBLE: 'VALOR_DOCUMENTAL_NO_DISPONIBLE',
  EXPRESION_INVALIDA: 'EXPRESION_INVALIDA',
  DIVISION_POR_CERO: 'DIVISION_POR_CERO',
  RESULTADO_NEGATIVO: 'RESULTADO_NEGATIVO',
  CANTIDAD_DOCUMENTAL_INVALIDA: 'CANTIDAD_DOCUMENTAL_INVALIDA',
  PACK_COMPRA_NO_DISPONIBLE: 'PACK_COMPRA_NO_DISPONIBLE',
  CANTIDAD_SES_NO_CONFIRMADA: 'CANTIDAD_SES_NO_CONFIRMADA',
  TIPO_ARTICULO_NO_RESUELTO: 'TIPO_ARTICULO_NO_RESUELTO',
  VALOR_MAESTRO_NO_DISPONIBLE: 'VALOR_MAESTRO_NO_DISPONIBLE',
  EVIDENCIA_CONCEPTO_INSUFICIENTE: 'EVIDENCIA_CONCEPTO_INSUFICIENTE',
  EVIDENCIA_CONCEPTO_AMBIGUA: 'EVIDENCIA_CONCEPTO_AMBIGUA',
  TRIBUTO_CONCEPTO_NO_SOPORTADO: 'TRIBUTO_CONCEPTO_NO_SOPORTADO',
  IVA_CONCEPTO_NO_RESOLUBLE: 'IVA_CONCEPTO_NO_RESOLUBLE',
  TOTAL_CONCEPTO_NO_CONCILIA: 'TOTAL_CONCEPTO_NO_CONCILIA',
})

const { PROPUESTA, AMBIGUA } = RESOLUCION_ECONOMICA_ESTADOS
const M = RESOLUCION_ECONOMICA_MOTIVOS
const OPERADORES = new Set(['+', '-', '*', '/'])
const MAGNITUDES_PRECIO = new Set([
  'UNITARIO', 'UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'UNITARIO_PRESENTACION', 'TOTAL_LINEA',
])
const MAGNITUDES_TRIBUTO = new Set([
  'UNITARIO', 'UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'TOTAL_LINEA',
])

const decimalPositivo = (valor) => {
  try {
    const decimal = decimalDesde(valor)
    return decimal.greaterThan(0) ? decimal : null
  } catch {
    return null
  }
}

const decimalNoNegativo = (valor) => {
  try {
    const decimal = decimalDesde(valor)
    return decimal.greaterThanOrEqualTo(0) ? decimal : null
  } catch {
    return null
  }
}

const escalaDecimal = (valor) => {
  const coincidencia = /^[+-]?\d+(?:\.(\d+))?$/.exec(String(valor ?? '').trim())
  return coincidencia == null ? null : (coincidencia[1]?.length ?? 0)
}

export const resolverCantidadDocumentalEconomica = ({ linea, semanticaCantidad }) => {
  const cantidadSes = decimalPositivo(linea?.resolucionCantidad?.cantidadSesConfirmada)
  if (cantidadSes === null) return { motivo: M.CANTIDAD_SES_NO_CONFIRMADA }
  if (semanticaCantidad === 'PACK') {
    const actualizacion = linea?.actualizacionArticuloProveedor
    const packCompra = actualizacion?.usarPackCompra === true
      ? decimalPositivo(actualizacion.packCompra)
      : null
    return packCompra === null
      ? { motivo: M.PACK_COMPRA_NO_DISPONIBLE }
      : { valor: cantidadSes.dividedBy(packCompra) }
  }
  const cantidadDocumental = decimalPositivo(linea?.extraido?.cantidad)
  return cantidadDocumental === null
    ? { motivo: M.CANTIDAD_DOCUMENTAL_INVALIDA }
    : { valor: cantidadDocumental }
}

const clavesExactas = (valor, claves) => valor != null
  && typeof valor === 'object'
  && !Array.isArray(valor)
  && Object.keys(valor).sort().join(',') === [...claves].sort().join(',')

const ambiguedadGlobal = (motivo) => ({
  estado: AMBIGUA,
  motivo,
  resolucionEconomica: null,
})

const precioAmbiguo = (motivo) => ({
  estado: AMBIGUA,
  valorUnitarioDocumental: null,
  valorUnitarioSesPropuesto: null,
  valorUnitarioSesConfirmado: null,
  origen: 'REGLA_PROVEEDOR',
  motivo,
})

const tributoAmbiguo = ({ motivo, origen, magnitudDocumental = null }) => ({
  estado: AMBIGUA,
  valorDocumental: null,
  magnitudDocumental,
  valorUnitarioSesPropuesto: null,
  valorUnitarioSesConfirmado: null,
  origen,
  motivo,
})

const ajusteAmbiguo = (motivo, netoDocumental = null) => ({
  estado: AMBIGUA,
  netoDocumental,
  valorPropuesto: null,
  valorConfirmado: null,
  origen: 'EVALUADOR',
  motivo,
})

const SEMANTICAS_DESCUENTO = new Set(['DESCUENTO_IMPORTE', 'DESCUENTO_PORCENTAJE'])

const buscarValorColumna = ({ encabezado, estructuraColumnasEconomicas, linea }) => {
  const coincidencias = estructuraColumnasEconomicas.filter(
    (columna) => columna?.encabezadoObservado === encabezado,
  )
  if (coincidencias.length === 0) return { motivo: M.COLUMNA_NO_ENCONTRADA }
  if (coincidencias.length > 1) return { motivo: M.COLUMNA_DUPLICADA }

  const valores = linea?.extraido?.valoresEconomicosObservados?.filter(
    (valor) => valor?.ordenColumna === coincidencias[0].ordenColumna,
  ) ?? []
  if (valores.length !== 1 || valores[0].valorDecimal == null) {
    // Una columna identificada sin ambigüedad (una sola coincidencia) como bonificación o
    // descuento, con la celda vacía en esta línea puntual, significa que esta línea no tiene
    // bonificación — no que falte el dato. No se generaliza a otras semánticas: por ejemplo,
    // Precio de Costo vacío sigue siendo VALOR_DOCUMENTAL_NO_DISPONIBLE.
    if (SEMANTICAS_DESCUENTO.has(coincidencias[0].semantica)) {
      return { valor: decimalDesde('0') }
    }
    return { motivo: M.VALOR_DOCUMENTAL_NO_DISPONIBLE }
  }
  try {
    return { valor: decimalDesde(valores[0].valorDecimal, encabezado) }
  } catch {
    return { motivo: M.VALOR_DOCUMENTAL_NO_DISPONIBLE }
  }
}

const tokenColumnaValido = (token) => (
  clavesExactas(token, ['encabezado', 'tipo'])
  || clavesExactas(token, ['encabezado', 'magnitudValor', 'tipo'])
)
  && token.tipo === 'COLUMNA'
  && typeof token.encabezado === 'string'
  && token.encabezado.length > 0
  && (token.magnitudValor === undefined || MAGNITUDES_PRECIO.has(token.magnitudValor))

const tokenColumnaEscalarValido = (token) => clavesExactas(token, ['encabezado', 'tipo'])
  && token.tipo === 'COLUMNA_ESCALAR'
  && typeof token.encabezado === 'string'
  && token.encabezado.length > 0

const tokenConstanteValido = (token) => {
  if (!clavesExactas(token, ['tipo', 'valor'])
    || token.tipo !== 'CONSTANTE'
    || typeof token.valor !== 'string') return false
  try {
    decimalDesde(token.valor, 'constante')
    return true
  } catch {
    return false
  }
}

const tokenOperadorValido = (token) => clavesExactas(token, ['tipo', 'valor'])
  && token.tipo === 'OPERADOR'
  && OPERADORES.has(token.valor)

const tokenParentesisValido = (token) => clavesExactas(token, ['tipo', 'valor'])
  && token.tipo === 'PARENTESIS'
  && ['(', ')'].includes(token.valor)

const normalizarValorATotalLinea = ({
  valor, magnitud, cantidadDocumentalEconomica, cantidadSes, resolucionPresentacion,
}) => {
  if (magnitud === 'UNITARIO_SES') return valor.times(cantidadSes)
  if (magnitud === 'UNITARIO_PRESENTACION') {
    const unidades = decimalPositivo(resolucionPresentacion?.unidadesPorPresentacion)
    const packVenta = decimalPositivo(resolucionPresentacion?.packVenta)
    if (unidades === null || packVenta === null) return null
    return valor.times(packVenta).dividedBy(unidades).times(cantidadSes)
  }
  if (['UNITARIO', 'UNITARIO_DOCUMENTAL'].includes(magnitud)) {
    return valor.times(cantidadDocumentalEconomica)
  }
  return valor
}

const evaluarOperando = ({
  token, estructuraColumnasEconomicas, linea, cantidadDocumentalEconomica, cantidadSes,
  resolucionPresentacion,
}) => {
  if (tokenColumnaValido(token)) {
    const columna = buscarValorColumna({
      encabezado: token.encabezado, estructuraColumnasEconomicas, linea,
    })
    if (columna.motivo) return columna
    const valor = normalizarValorATotalLinea({
        valor: columna.valor,
        magnitud: token.magnitudValor ?? 'UNITARIO_DOCUMENTAL',
        cantidadDocumentalEconomica,
        cantidadSes,
        resolucionPresentacion,
      })
    return valor === null ? { motivo: M.PACK_COMPRA_NO_DISPONIBLE } : { valor }
  }
  if (tokenColumnaEscalarValido(token)) {
    return buscarValorColumna({
      encabezado: token.encabezado, estructuraColumnasEconomicas, linea,
    })
  }
  if (tokenConstanteValido(token)) {
    return { valor: decimalDesde(token.valor, 'constante') }
  }
  return { motivo: M.EXPRESION_INVALIDA }
}

const evaluarExpresionPrecio = ({
  regla, estructuraColumnasEconomicas, linea, cantidadDocumentalEconomica, cantidadSes,
  resolucionPresentacion,
}) => {
  if (!clavesExactas(regla, ['tipo', 'tokens', 'version'])
    || regla.version !== 1
    || regla.tipo !== 'EXPRESION'
    || !Array.isArray(regla.tokens)
    || regla.tokens.length === 0) {
    return { motivo: M.EXPRESION_INVALIDA }
  }

  const salida = []
  const operadores = []
  const precedencia = { '+': 1, '-': 1, '*': 2, '/': 2 }
  let esperaOperando = true
  for (const token of regla.tokens) {
    if (esperaOperando && (tokenColumnaValido(token)
      || tokenColumnaEscalarValido(token) || tokenConstanteValido(token))) {
      salida.push(token)
      esperaOperando = false
      continue
    }
    if (esperaOperando && tokenParentesisValido(token) && token.valor === '(') {
      operadores.push(token.valor)
      continue
    }
    if (!esperaOperando && tokenOperadorValido(token)) {
      while (operadores.length > 0 && operadores.at(-1) !== '('
        && precedencia[operadores.at(-1)] >= precedencia[token.valor]) {
        salida.push(operadores.pop())
      }
      operadores.push(token.valor)
      esperaOperando = true
      continue
    }
    if (!esperaOperando && tokenParentesisValido(token) && token.valor === ')') {
      while (operadores.length > 0 && operadores.at(-1) !== '(') salida.push(operadores.pop())
      if (operadores.pop() !== '(') return { motivo: M.EXPRESION_INVALIDA }
      continue
    }
    return { motivo: M.EXPRESION_INVALIDA }
  }
  if (esperaOperando) return { motivo: M.EXPRESION_INVALIDA }
  while (operadores.length > 0) {
    const operador = operadores.pop()
    if (operador === '(') return { motivo: M.EXPRESION_INVALIDA }
    salida.push(operador)
  }

  const pila = []
  for (const elemento of salida) {
    if (typeof elemento !== 'string') {
      const operando = evaluarOperando({
        token: elemento,
        estructuraColumnasEconomicas,
        linea,
        cantidadDocumentalEconomica,
        cantidadSes,
        resolucionPresentacion,
      })
      if (operando.motivo) return operando
      pila.push(operando.valor)
      continue
    }
    if (pila.length < 2) return { motivo: M.EXPRESION_INVALIDA }
    const derecha = pila.pop()
    const izquierda = pila.pop()
    if (elemento === '/' && derecha.isZero()) return { motivo: M.DIVISION_POR_CERO }
    if (elemento === '+') pila.push(izquierda.plus(derecha))
    else if (elemento === '-') pila.push(izquierda.minus(derecha))
    else if (elemento === '*') pila.push(izquierda.times(derecha))
    else pila.push(izquierda.dividedBy(derecha))
  }
  return pila.length === 1 ? { valor: pila[0] } : { motivo: M.EXPRESION_INVALIDA }
}

const evaluarPrecioCosto = ({
  regla, estructuraColumnasEconomicas, linea, cantidadDocumentalEconomica, cantidadSes,
  resolucionPresentacion,
}) => {
  if (regla == null) return precioAmbiguo(M.REGLA_PRECIO_AUSENTE)
  const evaluacion = evaluarExpresionPrecio({
    regla, estructuraColumnasEconomicas, linea, cantidadDocumentalEconomica, cantidadSes,
    resolucionPresentacion,
  })
  if (evaluacion.motivo) return precioAmbiguo(evaluacion.motivo)
  if (evaluacion.valor.isNegative()) return precioAmbiguo(M.RESULTADO_NEGATIVO)

  const valorUnitarioDocumental = decimalAString6(
    evaluacion.valor.dividedBy(cantidadDocumentalEconomica),
  )
  const valorUnitarioSesPropuesto = decimalAString6(evaluacion.valor.dividedBy(cantidadSes))
  return {
    estado: PROPUESTA,
    valorUnitarioDocumental,
    valorUnitarioSesPropuesto,
    valorUnitarioSesConfirmado: null,
    origen: 'REGLA_PROVEEDOR',
    motivo: null,
  }
}

const reglaTributoValida = (regla) => clavesExactas(
  regla, ['encabezado', 'magnitud', 'tipo', 'version'],
) && regla.version === 1
  && regla.tipo === 'COLUMNA'
  && typeof regla.encabezado === 'string'
  && regla.encabezado.length > 0
  && MAGNITUDES_TRIBUTO.has(regla.magnitud)

const evaluarTributo = ({
  regla, campoMaestro, estructuraColumnasEconomicas, linea, maestroArticulo,
  cantidadDocumental, cantidadSes,
}) => {
  if (regla == null) {
    const valorMaestro = decimalNoNegativo(maestroArticulo?.[campoMaestro])
    if (valorMaestro === null) {
      return tributoAmbiguo({ motivo: M.VALOR_MAESTRO_NO_DISPONIBLE, origen: 'MAESTRO_SES' })
    }
    const propuesta = decimalAString6(valorMaestro)
    return {
      estado: PROPUESTA,
      valorDocumental: null,
      magnitudDocumental: null,
      valorUnitarioSesPropuesto: propuesta,
      valorUnitarioSesConfirmado: null,
      origen: 'MAESTRO_SES',
      motivo: null,
    }
  }

  if (!reglaTributoValida(regla)) {
    return tributoAmbiguo({ motivo: M.EXPRESION_INVALIDA, origen: 'REGLA_PROVEEDOR' })
  }
  const evaluacion = buscarValorColumna({
    encabezado: regla.encabezado, estructuraColumnasEconomicas, linea,
  })
  if (evaluacion.motivo) {
    return tributoAmbiguo({
      motivo: evaluacion.motivo,
      origen: 'REGLA_PROVEEDOR',
      magnitudDocumental: regla.magnitud,
    })
  }
  if (evaluacion.valor.isNegative()) {
    return tributoAmbiguo({
      motivo: M.RESULTADO_NEGATIVO,
      origen: 'REGLA_PROVEEDOR',
      magnitudDocumental: regla.magnitud,
    })
  }

  const totalLinea = normalizarValorATotalLinea({
    valor: evaluacion.valor,
    magnitud: regla.magnitud,
    cantidadDocumentalEconomica: cantidadDocumental,
    cantidadSes,
  })
  const valorSes = totalLinea.dividedBy(cantidadSes)
  return {
    estado: PROPUESTA,
    valorDocumental: decimalAString6(evaluacion.valor),
    magnitudDocumental: regla.magnitud,
    valorUnitarioSesPropuesto: decimalAString6(valorSes),
    valorUnitarioSesConfirmado: null,
    origen: 'REGLA_PROVEEDOR',
    motivo: null,
  }
}

const buscarNetoDocumental = ({ estructuraColumnasEconomicas, linea }) => {
  const directo = decimalNoNegativo(linea?.extraido?.netoLinea)
  if (directo !== null) return directo

  const columnas = estructuraColumnasEconomicas.filter(
    (columna) => columna?.semantica === 'NETO_LINEA',
  )
  if (columnas.length !== 1) return null
  const valores = linea?.extraido?.valoresEconomicosObservados?.filter(
    (valor) => valor?.ordenColumna === columnas[0].ordenColumna,
  ) ?? []
  if (valores.length !== 1) return null
  return decimalNoNegativo(valores[0].valorDecimal)
}

const evaluarAjustePrecisionNeto = ({
  precioCosto, estructuraColumnasEconomicas, linea, cantidadSes,
}) => {
  const neto = buscarNetoDocumental({ estructuraColumnasEconomicas, linea })
  const netoDocumental = neto === null ? null : decimalAString6(neto)
  if (precioCosto.estado !== PROPUESTA) return ajusteAmbiguo(precioCosto.motivo, netoDocumental)

  const ajuste = neto === null
    ? decimalDesde(0)
    : neto.minus(
        cantidadSes.times(decimalDesde(precioCosto.valorUnitarioSesPropuesto)),
      )
  return {
    estado: PROPUESTA,
    netoDocumental,
    valorPropuesto: decimalAString6(ajuste),
    valorConfirmado: null,
    origen: 'EVALUADOR',
    motivo: null,
  }
}

const resolverEstadoGlobal = (resolucionEconomica) => {
  const ambiguo = Object.values(resolucionEconomica).find((destino) => destino.estado === AMBIGUA)
  return {
    estado: ambiguo ? AMBIGUA : PROPUESTA,
    motivo: ambiguo?.motivo ?? null,
    resolucionEconomica,
  }
}

const buscarValorSemanticaConcepto = ({
  semantica, estructuraColumnasEconomicas, linea, opcional = false,
}) => {
  const semanticas = Array.isArray(semantica) ? semantica : [semantica]
  const columnas = estructuraColumnasEconomicas.filter(
    (columna) => semanticas.includes(columna?.semantica),
  )
  if (columnas.length === 0 && opcional) return { valor: null, literal: null }
  if (columnas.length !== 1) return { motivo: M.EVIDENCIA_CONCEPTO_AMBIGUA }
  const valores = linea?.extraido?.valoresEconomicosObservados?.filter(
    (valor) => valor?.ordenColumna === columnas[0].ordenColumna,
  ) ?? []
  if (valores.length !== 1 || valores[0].valorDecimal == null) {
    return opcional
      ? { valor: null, literal: null }
      : { motivo: M.EVIDENCIA_CONCEPTO_INSUFICIENTE }
  }
  const valor = decimalNoNegativo(valores[0].valorDecimal)
  return valor === null
    ? { motivo: M.EVIDENCIA_CONCEPTO_INSUFICIENTE }
    : { valor, literal: String(valores[0].valorDecimal) }
}

const conceptoTieneTributoMaterial = ({ estructuraColumnasEconomicas, linea }) => {
  const ordenesTributo = new Set(estructuraColumnasEconomicas
    .filter((columna) => columna?.semantica === 'TRIBUTO_LINEA')
    .map((columna) => columna.ordenColumna))
  const valoresColumna = (linea?.extraido?.valoresEconomicosObservados ?? [])
    .filter((valor) => ordenesTributo.has(valor?.ordenColumna))
    .map((valor) => decimalNoNegativo(valor?.valorDecimal))
    .filter((valor) => valor !== null)
  // La clasificación vigente de columnas es la autoridad. `tributosExtraidos` conserva evidencia
  // OCR y puede contener importes que la interpretación confirmó con otra semántica (por ejemplo,
  // IVA_IMPORTE); no puede volver a clasificarlos como tributo por fuera de su columna.
  return valoresColumna.some((valor) => !valor.isZero())
}

const conceptoTieneDescuentoMaterial = ({ estructuraColumnasEconomicas, linea }) => {
  const ordenes = new Set(estructuraColumnasEconomicas
    .filter((columna) => ['DESCUENTO_IMPORTE', 'DESCUENTO_PORCENTAJE'].includes(
      columna?.semantica,
    ))
    .map((columna) => columna.ordenColumna))
  return (linea?.extraido?.valoresEconomicosObservados ?? [])
    .filter((valor) => ordenes.has(valor?.ordenColumna))
    .map((valor) => decimalNoNegativo(valor?.valorDecimal))
    .filter((valor) => valor !== null)
    .some((valor) => !valor.isZero())
}

const normalizarCatalogoIva = (tiposIva) => (Array.isArray(tiposIva) ? tiposIva : [])
  .map((tipo) => {
    const ivaTipoId = Number(tipo?.ivaTiposID)
    const alicuota = decimalNoNegativo(tipo?.alicuota)
    return Number.isSafeInteger(ivaTipoId) && ivaTipoId > 0 && alicuota !== null
      ? { ivaTipoId, alicuota }
      : null
  })
  .filter(Boolean)

const resolverTipoIvaConcepto = ({
  base, ivaImporte, ivaLiteral, alicuotaDocumental, tiposIva,
}) => {
  const catalogo = normalizarCatalogoIva(tiposIva)
  if (catalogo.length === 0) return null
  const escalaIva = escalaDecimal(ivaLiteral)
  if (escalaIva === null) return null
  const candidatos = catalogo.filter(({ alicuota }) => {
    if (alicuotaDocumental !== null && !alicuota.equals(alicuotaDocumental)) return false
    return base.times(alicuota).dividedBy(100).toDecimalPlaces(escalaIva).equals(ivaImporte)
  })
  return candidatos.length === 1 ? candidatos[0] : null
}

// Concepto con una alícuota de IVA DECIDIDA por el operador (por ejemplo, al aplicar una propuesta
// de IA). SES la verifica contra el catálogo y contra toda la evidencia impresa disponible (alícuota,
// importe de IVA, total, neto o precio del renglón) y calcula los importes. Si el documento imprime
// una alícuota distinta o un IVA que la alícuota no explica, la decisión no se acepta.
const evaluarConceptoConIvaDecidido = ({ linea, estructuraColumnasEconomicas, tiposIva, alicuotaIvaDecidida }) => {
  const cantidad = decimalPositivo(linea.extraido.cantidad)
  if (cantidad === null) return ambiguedadGlobal(M.CANTIDAD_DOCUMENTAL_INVALIDA)
  if (conceptoTieneTributoMaterial({ estructuraColumnasEconomicas, linea })) {
    return ambiguedadGlobal(M.TRIBUTO_CONCEPTO_NO_SOPORTADO)
  }
  if (conceptoTieneDescuentoMaterial({ estructuraColumnasEconomicas, linea })) {
    return ambiguedadGlobal(M.EVIDENCIA_CONCEPTO_AMBIGUA)
  }
  const decidida = decimalNoNegativo(alicuotaIvaDecidida)
  if (decidida === null) return ambiguedadGlobal(M.IVA_CONCEPTO_NO_RESOLUBLE)
  const opcional = (semantica) => buscarValorSemanticaConcepto({ semantica, estructuraColumnasEconomicas, linea, opcional: true })
  const precio = opcional(['PRECIO_UNITARIO_LISTA', 'PRECIO_UNITARIO_FINAL'])
  const iva = opcional('IVA_IMPORTE')
  const total = opcional('IMPORTE_TOTAL_LINEA')
  const neto = opcional('NETO_LINEA')
  const alicuota = opcional('IVA_ALICUOTA')
  const evidencia = [precio, iva, total, neto, alicuota].find((valor) => valor.motivo)
  if (evidencia) return ambiguedadGlobal(evidencia.motivo)
  if (alicuota.valor !== null && !alicuota.valor.equals(decidida)) return ambiguedadGlobal(M.IVA_CONCEPTO_NO_RESOLUBLE)
  const candidatos = normalizarCatalogoIva(tiposIva).filter((tipo) => tipo.alicuota.equals(decidida))
  if (candidatos.length !== 1) return ambiguedadGlobal(M.IVA_CONCEPTO_NO_RESOLUBLE)

  let netoDocumental
  if (total.valor !== null && iva.valor !== null) netoDocumental = total.valor.minus(iva.valor)
  else if (neto.valor !== null) netoDocumental = neto.valor
  else if (precio.valor !== null) netoDocumental = cantidad.times(precio.valor)
  else return ambiguedadGlobal(M.EVIDENCIA_CONCEPTO_INSUFICIENTE)
  if (netoDocumental.isNegative()) return ambiguedadGlobal(M.TOTAL_CONCEPTO_NO_CONCILIA)

  let ivaImporte
  if (iva.valor !== null) {
    const escala = escalaDecimal(iva.literal)
    if (escala === null || !netoDocumental.times(decidida).dividedBy(100).toDecimalPlaces(escala).equals(iva.valor)) {
      return ambiguedadGlobal(M.IVA_CONCEPTO_NO_RESOLUBLE)
    }
    ivaImporte = iva.valor
  } else {
    ivaImporte = netoDocumental.times(decidida).dividedBy(100).toDecimalPlaces(2)
  }
  if (total.valor !== null && iva.valor === null
    && netoDocumental.plus(ivaImporte).minus(total.valor).abs().greaterThan('0.010000')) {
    return ambiguedadGlobal(M.TOTAL_CONCEPTO_NO_CONCILIA)
  }
  const precioUnitario = precio.valor ?? netoDocumental.dividedBy(cantidad).toDecimalPlaces(6)
  const ajuste = netoDocumental.minus(cantidad.times(precioUnitario))
  if (ajuste.abs().greaterThan('0.010000')) return ambiguedadGlobal(M.TOTAL_CONCEPTO_NO_CONCILIA)

  return {
    estado: PROPUESTA,
    motivo: null,
    resolucionEconomica: {
      precioCosto: {
        estado: PROPUESTA,
        valorUnitarioDocumental: decimalAString6(precioUnitario),
        valorUnitarioSesPropuesto: decimalAString6(precioUnitario),
        valorUnitarioSesConfirmado: null,
        origen: 'EVIDENCIA_DOCUMENTAL',
        motivo: null,
      },
      ajustePrecisionNeto: {
        estado: PROPUESTA,
        netoDocumental: decimalAString6(netoDocumental),
        valorPropuesto: decimalAString6(ajuste),
        valorConfirmado: null,
        origen: 'EVALUADOR',
        motivo: null,
      },
      iva: {
        estado: PROPUESTA,
        importeDocumental: decimalAString6(ivaImporte),
        alicuotaPropuesta: decimalAString6(decidida),
        alicuotaConfirmada: null,
        ivaTipoIdConfirmado: candidatos[0].ivaTipoId,
        origen: 'OPERADOR',
        motivo: null,
      },
    },
  }
}

export const evaluarEconomiaConceptoDocumentoCompras = ({
  linea,
  estructuraColumnasEconomicas,
  tiposIva = [],
  alicuotaIvaDecidida = null,
}) => {
  if (alicuotaIvaDecidida != null && linea?.tipoLinea === 'CONCEPTO'
    && Array.isArray(estructuraColumnasEconomicas)
    && Array.isArray(linea?.extraido?.valoresEconomicosObservados)) {
    return evaluarConceptoConIvaDecidido({ linea, estructuraColumnasEconomicas, tiposIva, alicuotaIvaDecidida })
  }
  if (linea?.tipoLinea !== 'CONCEPTO'
    || !Array.isArray(estructuraColumnasEconomicas)
    || !Array.isArray(linea?.extraido?.valoresEconomicosObservados)) {
    return ambiguedadGlobal(M.EVIDENCIA_CONCEPTO_INSUFICIENTE)
  }
  const cantidad = decimalPositivo(linea.extraido.cantidad)
  if (cantidad === null) return ambiguedadGlobal(M.CANTIDAD_DOCUMENTAL_INVALIDA)
  if (conceptoTieneTributoMaterial({ estructuraColumnasEconomicas, linea })) {
    return ambiguedadGlobal(M.TRIBUTO_CONCEPTO_NO_SOPORTADO)
  }
  if (conceptoTieneDescuentoMaterial({ estructuraColumnasEconomicas, linea })) {
    return ambiguedadGlobal(M.EVIDENCIA_CONCEPTO_AMBIGUA)
  }

  const precio = buscarValorSemanticaConcepto({
    semantica: ['PRECIO_UNITARIO_LISTA', 'PRECIO_UNITARIO_FINAL'],
    estructuraColumnasEconomicas,
    linea,
  })
  const iva = buscarValorSemanticaConcepto({
    semantica: 'IVA_IMPORTE', estructuraColumnasEconomicas, linea,
  })
  const total = buscarValorSemanticaConcepto({
    semantica: 'IMPORTE_TOTAL_LINEA', estructuraColumnasEconomicas, linea,
  })
  const alicuota = buscarValorSemanticaConcepto({
    semantica: 'IVA_ALICUOTA', estructuraColumnasEconomicas, linea, opcional: true,
  })
  const evidencia = [precio, iva, total, alicuota].find((valor) => valor.motivo)
  if (evidencia) return ambiguedadGlobal(evidencia.motivo)

  const netoDocumental = total.valor.minus(iva.valor)
  if (netoDocumental.isNegative()) return ambiguedadGlobal(M.TOTAL_CONCEPTO_NO_CONCILIA)
  const netoCalculado = cantidad.times(precio.valor)
  const ajuste = netoDocumental.minus(netoCalculado)
  if (ajuste.abs().greaterThan('0.010000')) {
    return ambiguedadGlobal(M.TOTAL_CONCEPTO_NO_CONCILIA)
  }
  const tipoIva = resolverTipoIvaConcepto({
    base: netoDocumental,
    ivaImporte: iva.valor,
    ivaLiteral: iva.literal,
    alicuotaDocumental: alicuota.valor,
    tiposIva,
  })
  if (tipoIva === null) return ambiguedadGlobal(M.IVA_CONCEPTO_NO_RESOLUBLE)

  return {
    estado: PROPUESTA,
    motivo: null,
    resolucionEconomica: {
      precioCosto: {
        estado: PROPUESTA,
        valorUnitarioDocumental: decimalAString6(precio.valor),
        valorUnitarioSesPropuesto: decimalAString6(precio.valor),
        valorUnitarioSesConfirmado: null,
        origen: 'EVIDENCIA_DOCUMENTAL',
        motivo: null,
      },
      ajustePrecisionNeto: {
        estado: PROPUESTA,
        netoDocumental: decimalAString6(netoDocumental),
        valorPropuesto: decimalAString6(ajuste),
        valorConfirmado: null,
        origen: 'EVALUADOR',
        motivo: null,
      },
      iva: {
        estado: PROPUESTA,
        importeDocumental: decimalAString6(iva.valor),
        alicuotaPropuesta: decimalAString6(tipoIva.alicuota),
        alicuotaConfirmada: null,
        ivaTipoIdConfirmado: tipoIva.ivaTipoId,
        origen: 'EVIDENCIA_DOCUMENTAL',
        motivo: null,
      },
    },
  }
}

export const evaluarEconomiaDocumentoCompras = ({
  linea,
  estructuraColumnasEconomicas,
  reglasEconomicas = {},
  maestroArticulo,
  semanticaCantidad,
}) => {
  const resolucionCantidad = linea?.resolucionCantidad
  if (resolucionCantidad?.estado !== 'CONFIRMADA') {
    return ambiguedadGlobal(M.CANTIDAD_SES_NO_CONFIRMADA)
  }
  const cantidadSes = decimalPositivo(resolucionCantidad.cantidadSesConfirmada)
  if (cantidadSes === null) return ambiguedadGlobal(M.CANTIDAD_SES_NO_CONFIRMADA)
  const cantidadDocumental = resolverCantidadDocumentalEconomica({ linea, semanticaCantidad })
  if (cantidadDocumental.motivo) return ambiguedadGlobal(cantidadDocumental.motivo)
  const cantidadDocumentalEconomica = cantidadDocumental.valor
  if (!Array.isArray(estructuraColumnasEconomicas)
    || !Array.isArray(linea?.extraido?.valoresEconomicosObservados)
    || linea?.tipoLinea !== 'ARTICULO') {
    return ambiguedadGlobal(M.TIPO_ARTICULO_NO_RESUELTO)
  }

  const reglas = reglasEconomicas ?? {}
  const precioCosto = evaluarPrecioCosto({
    regla: reglas.PRECIO_COSTO,
    estructuraColumnasEconomicas,
    linea,
    cantidadDocumentalEconomica,
    cantidadSes,
    resolucionPresentacion: linea.resolucionPresentacion,
  })
  const resolucionEconomica = { precioCosto }

  if (typeof maestroArticulo?.es_combustible !== 'boolean') {
    resolucionEconomica.ajustePrecisionNeto = evaluarAjustePrecisionNeto({
      precioCosto,
      estructuraColumnasEconomicas,
      linea,
      cantidadSes,
    })
    return {
      estado: AMBIGUA,
      motivo: M.TIPO_ARTICULO_NO_RESUELTO,
      resolucionEconomica,
    }
  }

  if (maestroArticulo.es_combustible) {
    resolucionEconomica.icl = evaluarTributo({
      regla: reglas.ICL,
      campoMaestro: 'imp_transf_comb',
      estructuraColumnasEconomicas,
      linea,
      maestroArticulo,
      cantidadDocumental: cantidadDocumentalEconomica,
      cantidadSes,
    })
    resolucionEconomica.idc = evaluarTributo({
      regla: reglas.IDC,
      campoMaestro: 'imp_dioxido_carbono',
      estructuraColumnasEconomicas,
      linea,
      maestroArticulo,
      cantidadDocumental: cantidadDocumentalEconomica,
      cantidadSes,
    })
  } else {
    resolucionEconomica.impInterno = evaluarTributo({
      regla: reglas.IMP_INTERNO,
      campoMaestro: 'imp_interno_monto',
      estructuraColumnasEconomicas,
      linea,
      maestroArticulo,
      cantidadDocumental: cantidadDocumentalEconomica,
      cantidadSes,
    })
  }

  resolucionEconomica.ajustePrecisionNeto = evaluarAjustePrecisionNeto({
    precioCosto,
    estructuraColumnasEconomicas,
    linea,
    cantidadSes,
  })
  return resolverEstadoGlobal(resolucionEconomica)
}

export default Object.freeze({
  evaluarEconomia: evaluarEconomiaDocumentoCompras,
  evaluarEconomiaConcepto: evaluarEconomiaConceptoDocumentoCompras,
})
