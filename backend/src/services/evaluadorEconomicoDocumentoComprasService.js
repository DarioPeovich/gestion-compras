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
    || regla.tokens.length === 0
    || regla.tokens.length % 2 === 0) {
    return { motivo: M.EXPRESION_INVALIDA }
  }

  const secuencia = []
  for (let indice = 0; indice < regla.tokens.length; indice += 1) {
    const token = regla.tokens[indice]
    if (indice % 2 === 0) {
      const operando = evaluarOperando({
        token,
        estructuraColumnasEconomicas,
        linea,
        cantidadDocumentalEconomica,
        cantidadSes,
        resolucionPresentacion,
      })
      if (operando.motivo) return operando
      secuencia.push(operando.valor)
    } else {
      if (!tokenOperadorValido(token)) return { motivo: M.EXPRESION_INVALIDA }
      secuencia.push(token.valor)
    }
  }

  const sumaYResta = [secuencia[0]]
  for (let indice = 1; indice < secuencia.length; indice += 2) {
    const operador = secuencia[indice]
    const valor = secuencia[indice + 1]
    if (operador === '*' || operador === '/') {
      if (operador === '/' && valor.isZero()) return { motivo: M.DIVISION_POR_CERO }
      const izquierda = sumaYResta.pop()
      sumaYResta.push(operador === '*' ? izquierda.times(valor) : izquierda.dividedBy(valor))
    } else {
      sumaYResta.push(operador, valor)
    }
  }

  let resultado = sumaYResta[0]
  for (let indice = 1; indice < sumaYResta.length; indice += 2) {
    resultado = sumaYResta[indice] === '+'
      ? resultado.plus(sumaYResta[indice + 1])
      : resultado.minus(sumaYResta[indice + 1])
  }
  return { valor: resultado }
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

export default Object.freeze({ evaluarEconomia: evaluarEconomiaDocumentoCompras })
