import { decimalDesde } from '../../utils/decimalCompras.js'
import { COMPONENTES_RENGLON, VERSION_RESPUESTA_LABORATORIO_IA } from './contratoInterpretacionIntegral.js'

// Laboratorio IA — derivaciones económicas (contrato INTEGRAL_3): análisis estructural SES, puro y
// determinístico, de cómo dice la IA que obtuvo cada valor. No ejecuta las fórmulas (no es un motor
// económico), no cambia ningún valor y no participa de la verificación económica: sólo informa si cada
// derivación está completa (identificadores declarados, sin importes incrustados, operandos que remiten a
// datos existentes con el mismo valor) y si declara condiciones que exigen interpretación humana.
// La reutilización es la que propone la IA: una hipótesis, nunca una aprobación de SES.

export const VERSION_ANALISIS_DERIVACIONES = 'LABORATORIO_IA_DERIVACIONES_1'
export const CRITERIO_ANALISIS_DERIVACIONES = 'SES comprueba la estructura de cada derivación y que cada operando remita a un dato '
  + 'existente con el mismo valor. No ejecuta las fórmulas: una derivación completa no está validada ni aprobada para reutilizarse.'

// Estado SES de una derivación.
//  - COMPLETA: fórmula con todos sus identificadores declarados, sin números incrustados y con todos
//    los operandos referenciados coincidentes (o constantes).
//  - CON_OBSERVACIONES: algo de lo anterior falta o no coincide (ver observaciones).
//  - NO_DETERMINADA: la IA declaró que no pudo obtener una fórmula confiable.
export const ESTADOS_DERIVACION = Object.freeze(['COMPLETA', 'CON_OBSERVACIONES', 'NO_DETERMINADA'])
// Contraste de un operando con el dato al que remite.
//  - COINCIDE / DIFIERE: el dato existe y su valor es (o no es) el que usó la IA.
//  - CONSTANTE: factor fijo declarado por la IA (no remite a un dato).
//  - SIN_VALOR_FUENTE: el dato existe pero no tiene un valor con que comparar (p. ej. una celda sin
//    valor numérico OCR leída sólo en el PDF).
//  - REFERENCIA_INEXISTENTE: la referencia no corresponde a ningún dato de la entrada o la respuesta.
//  - NO_VERIFICABLE: origen OTRA o referencia incompleta.
export const CONTRASTES_OPERANDO = Object.freeze(['COINCIDE', 'DIFIERE', 'CONSTANTE', 'SIN_VALOR_FUENTE', 'REFERENCIA_INEXISTENTE', 'NO_VERIFICABLE'])

// Funciones que una fórmula puede invocar. redondear(x, decimales): su segundo argumento es una escala,
// no un importe, y puede escribirse como número.
const FUNCIONES = new Set(['redondear'])
const IDENTIFICADOR = /[A-Za-z_À-ſ][\wÀ-ſ]*/y
const NUMERO = /\d+(?:[.,]\d+)?/y
const ESCALA_REDONDEO = /,\s*\d+\s*\)/g

const decimalONulo = (valor) => {
  if (valor == null || valor === '') return null
  try {
    return decimalDesde(String(valor).replace(',', '.'))
  } catch {
    return null
  }
}
const mismoValor = (a, b) => {
  const x = decimalONulo(a)
  const y = decimalONulo(b)
  if (x != null && y != null) return x.eq(y)
  return String(a).trim().toLowerCase() === String(b).trim().toLowerCase()
}
const normalizarTexto = (valor) => String(valor ?? '').toLowerCase().replace(/\s+/g, ' ').trim()

// Identificadores (sin funciones) y números de una fórmula. Las escalas de redondear no cuentan como números.
export const leerFormula = (formula) => {
  const fuente = String(formula ?? '').replace(ESCALA_REDONDEO, ')')
  const identificadores = []
  const numeros = []
  const funciones = []
  let i = 0
  while (i < fuente.length) {
    IDENTIFICADOR.lastIndex = i
    NUMERO.lastIndex = i
    const identificador = IDENTIFICADOR.exec(fuente)
    if (identificador) {
      i = IDENTIFICADOR.lastIndex
      if (/^\s*\(/.test(fuente.slice(i))) funciones.push(identificador[0])
      else identificadores.push(identificador[0])
      continue
    }
    const numero = NUMERO.exec(fuente)
    if (numero) {
      numeros.push(numero[0])
      i = NUMERO.lastIndex
      continue
    }
    i += 1
  }
  return { identificadores: [...new Set(identificadores)], numeros, funciones: [...new Set(funciones)] }
}

// Contexto de búsqueda de los datos a los que remiten los operandos.
const indices = ({ entrada, respuesta }) => {
  const observado = entrada?.observadoEnDocumento ?? {}
  return {
    documentales: new Map((observado.renglones ?? []).map((renglon) => [renglon.numeroLinea, renglon])),
    conceptosOcr: new Map((observado.pie?.conceptos ?? []).map((concepto) => [concepto.claveConcepto, concepto])),
    aparicionesOcr: new Map((observado.pie?.apariciones ?? []).map((aparicion) => [aparicion.orden, aparicion])),
    maestros: new Map((entrada?.conocidoPorSes?.articulosPorRenglon ?? []).map((item) => [item.numeroLinea, item.maestro])),
    interpretados: new Map((respuesta?.renglones ?? []).map((renglon) => [renglon.numeroLinea, renglon])),
    conceptosIa: new Map((respuesta?.pie?.conceptos ?? []).map((concepto) => [concepto.claveConcepto, concepto])),
  }
}

// Valor interpretado de un objetivo del renglón (componente o descuento por su orden, desde 1).
const valorDelRenglon = (renglon, componente, ordenDescuento) => {
  if (renglon == null) return { existe: false, valor: null }
  if (componente === 'descuento') {
    const descuento = Number.isInteger(ordenDescuento) ? renglon.descuentos?.[ordenDescuento - 1] : null
    return descuento == null ? { existe: false, valor: null } : { existe: true, valor: descuento.valor, estado: 'DETERMINADO' }
  }
  const valor = renglon[componente]
  return valor == null ? { existe: false, valor: null } : { existe: true, valor: valor.valor, estado: valor.estado }
}

const contraste = (estado, valorFuente = null) => ({ estado, valorFuente: valorFuente == null ? null : String(valorFuente) })
const comparar = (valorFuente, valor) => {
  if (valorFuente == null || valorFuente === '') return contraste('SIN_VALOR_FUENTE')
  if (valor == null) return contraste('NO_VERIFICABLE', valorFuente)
  return contraste(mismoValor(valorFuente, valor) ? 'COINCIDE' : 'DIFIERE', valorFuente)
}

// Contrasta un operando con el dato al que remite. `numeroLineaContexto`: el renglón de la derivación
// (un operando de renglón sin numeroLinea se refiere a su propio renglón).
const contrastarOperando = (operando, idx, numeroLineaContexto) => {
  const referencia = operando.referencia ?? {}
  const numeroLinea = referencia.numeroLinea ?? numeroLineaContexto
  switch (operando.origen) {
    case 'CONSTANTE':
      return operando.valor == null ? contraste('NO_VERIFICABLE') : contraste('CONSTANTE')
    case 'COLUMNA_DOCUMENTAL': {
      const renglon = idx.documentales.get(numeroLinea)
      if (renglon == null || referencia.ordenColumna == null) return contraste(renglon == null ? 'REFERENCIA_INEXISTENTE' : 'NO_VERIFICABLE')
      const celda = (renglon.celdas ?? []).find((item) => item.ordenColumna === referencia.ordenColumna)
      if (celda == null) return contraste('REFERENCIA_INEXISTENTE')
      return comparar(celda.valorNumerico, operando.valor)
    }
    case 'DESCRIPCION_DOCUMENTAL': {
      const renglon = idx.documentales.get(numeroLinea)
      if (renglon == null) return contraste('REFERENCIA_INEXISTENTE')
      if (referencia.textoImpreso == null) return contraste('NO_VERIFICABLE')
      const textos = referencia.ordenColumna == null
        ? [renglon.descripcionImpresa, ...(renglon.celdas ?? []).map((celda) => celda.valorImpreso)]
        : [(renglon.celdas ?? []).find((celda) => celda.ordenColumna === referencia.ordenColumna)?.valorImpreso]
      const buscado = normalizarTexto(referencia.textoImpreso)
      return textos.some((item) => item != null && normalizarTexto(item).includes(buscado))
        ? contraste('COINCIDE', referencia.textoImpreso)
        : contraste('REFERENCIA_INEXISTENTE')
    }
    case 'CONCEPTO_PIE': {
      const concepto = idx.conceptosOcr.get(referencia.claveConcepto)
      return concepto == null ? contraste('REFERENCIA_INEXISTENTE') : comparar(concepto.importe, operando.valor)
    }
    case 'APARICION_PIE': {
      const aparicion = idx.aparicionesOcr.get(referencia.ordenAparicion)
      return aparicion == null ? contraste('REFERENCIA_INEXISTENTE') : comparar(aparicion.valorNumerico, operando.valor)
    }
    case 'DATO_MAESTRO_SES': {
      const maestro = idx.maestros.get(numeroLinea)
      if (maestro == null || maestro.disponible !== true || referencia.campoMaestro == null) return contraste('REFERENCIA_INEXISTENTE')
      return comparar(maestro[referencia.campoMaestro], operando.valor)
    }
    case 'VALOR_DERIVADO': {
      if (referencia.componente == null && referencia.claveConcepto != null) {
        const concepto = idx.conceptosIa.get(referencia.claveConcepto)
        return concepto == null ? contraste('REFERENCIA_INEXISTENTE') : comparar(concepto.importe, operando.valor)
      }
      if (referencia.componente == null) return contraste('NO_VERIFICABLE')
      const objetivo = valorDelRenglon(idx.interpretados.get(numeroLinea), referencia.componente, referencia.ordenDescuento)
      return objetivo.existe ? comparar(objetivo.valor, operando.valor) : contraste('REFERENCIA_INEXISTENTE')
    }
    default:
      return contraste('NO_VERIFICABLE')
  }
}

const OBSERVACION_CONTRASTE = Object.freeze({
  DIFIERE: (operando, fuente) => `El operando «${operando.identificador}» usa ${operando.valor}, pero el dato referenciado vale ${fuente}`,
  REFERENCIA_INEXISTENTE: (operando) => `El operando «${operando.identificador}» remite a un dato que no existe en la entrada ni en la respuesta`,
  NO_VERIFICABLE: (operando) => `El operando «${operando.identificador}» no tiene una referencia estructurada suficiente`,
})

// Analiza una derivación: estructura de la fórmula, contraste de operandos y condiciones declaradas.
const analizarDerivacion = (derivacion, { idx, numeroLineaContexto, valorInterpretado, esAutorreferencia }) => {
  const observaciones = []
  const operandos = derivacion.operandos.map((operando) => {
    const resultado = contrastarOperando(operando, idx, numeroLineaContexto)
    const observar = OBSERVACION_CONTRASTE[resultado.estado]
    if (observar) observaciones.push(observar(operando, resultado.valorFuente))
    if (esAutorreferencia(operando)) observaciones.push(`El operando «${operando.identificador}» remite al mismo valor que deriva`)
    return { ...operando, contraste: resultado }
  })
  const declarados = derivacion.operandos.map(({ identificador }) => identificador)
  const repetidos = [...new Set(declarados.filter((item, indice) => declarados.indexOf(item) !== indice))]
  if (repetidos.length > 0) observaciones.push(`Identificadores declarados más de una vez: ${repetidos.join(', ')}`)
  const formula = leerFormula(derivacion.formula)

  if (derivacion.tipo === 'NO_DETERMINADA') {
    if (derivacion.formula != null) observaciones.push('Declarada no determinada, pero incluye una fórmula')
    if (derivacion.motivo.trim() === '') observaciones.push('No explica por qué no pudo determinarse')
  } else {
    if (derivacion.formula == null || derivacion.formula.trim() === '') observaciones.push('No incluye la fórmula')
    const noDeclarados = formula.identificadores.filter((item) => !declarados.includes(item))
    const noUsados = declarados.filter((item) => !formula.identificadores.includes(item))
    const desconocidas = formula.funciones.filter((item) => !FUNCIONES.has(item))
    if (noDeclarados.length > 0) observaciones.push(`La fórmula usa identificadores no declarados: ${noDeclarados.join(', ')}`)
    if (noUsados.length > 0) observaciones.push(`Operandos declarados que la fórmula no usa: ${noUsados.join(', ')}`)
    if (formula.numeros.length > 0) observaciones.push(`La fórmula incluye números fijos (${formula.numeros.join(', ')}): deberían ser operandos`)
    if (desconocidas.length > 0) observaciones.push(`La fórmula usa funciones no previstas: ${desconocidas.join(', ')}`)
    if (derivacion.tipo === 'VALOR_DOCUMENTAL') {
      const [unico] = derivacion.operandos
      if (derivacion.operandos.length !== 1 || String(derivacion.formula ?? '').trim() !== unico.identificador) {
        observaciones.push('Un valor documental directo debe ser exactamente un operando, sin operaciones')
      } else if (unico.valor != null && valorInterpretado != null && !mismoValor(unico.valor, valorInterpretado)) {
        observaciones.push(`El valor documental (${unico.valor}) no es el valor interpretado (${valorInterpretado})`)
      }
    }
  }

  const estado = derivacion.tipo === 'NO_DETERMINADA'
    ? 'NO_DETERMINADA'
    : observaciones.length === 0 ? 'COMPLETA' : 'CON_OBSERVACIONES'
  const requiereInterpretacionHumana = derivacion.tipo === 'NO_DETERMINADA'
    || derivacion.reutilizacion === 'NO_DETERMINADA'
    || derivacion.condiciones.some(({ tipo }) => tipo !== 'ESTRUCTURAL')
  return {
    tipo: derivacion.tipo,
    formula: derivacion.formula,
    valorInterpretado: valorInterpretado ?? null,
    operandos,
    condiciones: derivacion.condiciones,
    reutilizacionPropuesta: derivacion.reutilizacion,
    motivo: derivacion.motivo,
    analisis: { estado, observaciones, requiereInterpretacionHumana },
  }
}

// Valores del renglón que nunca deberían construirse con un importe del pie: un cargo global no es costo del artículo.
const SIN_IMPORTES_DEL_PIE = new Set(['precioCostoUnitarioSes', 'netoLinea'])
const ORIGENES_DEL_PIE = new Set(['CONCEPTO_PIE', 'APARICION_PIE'])

const claveObjetivo = ({ componente, ordenDescuento }) => (componente === 'descuento' ? `descuento:${ordenDescuento}` : componente)

const analizarRenglon = (renglon, idx) => {
  const vistos = new Set()
  const derivaciones = renglon.derivaciones.map((item) => {
    const objetivo = { componente: item.componente, ordenDescuento: item.componente === 'descuento' ? item.ordenDescuento : null }
    const clave = claveObjetivo(objetivo)
    const destino = valorDelRenglon(renglon, item.componente, item.ordenDescuento)
    const analizada = analizarDerivacion(item, {
      idx,
      numeroLineaContexto: renglon.numeroLinea,
      valorInterpretado: destino.valor,
      esAutorreferencia: (operando) => operando.origen === 'VALOR_DERIVADO'
        && (operando.referencia?.numeroLinea ?? renglon.numeroLinea) === renglon.numeroLinea
        && claveObjetivo({ componente: operando.referencia?.componente, ordenDescuento: operando.referencia?.ordenDescuento }) === clave,
    })
    if (SIN_IMPORTES_DEL_PIE.has(item.componente) && item.operandos.some(({ origen, referencia }) => ORIGENES_DEL_PIE.has(origen)
      || (origen === 'VALOR_DERIVADO' && referencia?.componente == null && referencia?.claveConcepto != null))) {
      analizada.analisis.observaciones.push('Usa un importe del pie fiscal: un cargo global del pie no es costo del artículo')
    }
    if (!destino.existe) analizada.analisis.observaciones.push('Deriva un valor que el renglón no tiene')
    else if (destino.estado !== 'DETERMINADO') analizada.analisis.observaciones.push(`Deriva un valor ${destino.estado}`)
    if (vistos.has(clave)) analizada.analisis.observaciones.push('Hay más de una derivación para este valor')
    vistos.add(clave)
    if (analizada.analisis.estado === 'COMPLETA' && analizada.analisis.observaciones.length > 0) analizada.analisis.estado = 'CON_OBSERVACIONES'
    return { objetivo, ...analizada }
  })
  // Cada valor determinado (y cada descuento) debería tener su derivación o una declaración NO_DETERMINADA.
  const esperados = [
    ...COMPONENTES_RENGLON.filter((componente) => renglon[componente]?.estado === 'DETERMINADO'),
    ...renglon.descuentos.map((_, indice) => `descuento:${indice + 1}`),
  ]
  const sinDerivacion = esperados.filter((clave) => !vistos.has(clave))
  return { numeroLinea: renglon.numeroLinea, derivaciones, sinDerivacion }
}

const analizarPie = (respuesta, idx) => {
  const vistos = new Set()
  const derivaciones = respuesta.pie.derivaciones.map((item) => {
    const concepto = idx.conceptosIa.get(item.claveConcepto)
    const analizada = analizarDerivacion(item, {
      idx,
      numeroLineaContexto: null,
      valorInterpretado: concepto?.importe ?? null,
      esAutorreferencia: (operando) => operando.origen === 'VALOR_DERIVADO' && operando.referencia?.componente == null
        && operando.referencia?.claveConcepto === item.claveConcepto,
    })
    if (concepto == null) analizada.analisis.observaciones.push('Deriva un concepto que la respuesta no tiene')
    if (vistos.has(item.claveConcepto)) analizada.analisis.observaciones.push('Hay más de una derivación para este concepto')
    vistos.add(item.claveConcepto)
    if (analizada.analisis.estado === 'COMPLETA' && analizada.analisis.observaciones.length > 0) analizada.analisis.estado = 'CON_OBSERVACIONES'
    return { objetivo: { claveConcepto: item.claveConcepto }, ...analizada }
  })
  const sinDerivacion = respuesta.pie.conceptos
    .filter(({ importe, claveConcepto }) => importe != null && !vistos.has(claveConcepto))
    .map(({ claveConcepto }) => claveConcepto)
  return { derivaciones, sinDerivacion }
}

// Devuelve null para las respuestas sin derivaciones (contratos anteriores).
export const analizarDerivacionesLaboratorioIa = ({ entrada, respuesta }) => {
  if (respuesta?.version !== VERSION_RESPUESTA_LABORATORIO_IA) return null
  const idx = indices({ entrada, respuesta })
  const renglones = respuesta.renglones.map((renglon) => analizarRenglon(renglon, idx))
  const pie = analizarPie(respuesta, idx)
  const todas = [...renglones.flatMap(({ derivaciones }) => derivaciones), ...pie.derivaciones]
  const contar = (condicion) => todas.filter(condicion).length
  return {
    version: VERSION_ANALISIS_DERIVACIONES,
    criterio: CRITERIO_ANALISIS_DERIVACIONES,
    resumen: {
      derivaciones: todas.length,
      completas: contar(({ analisis }) => analisis.estado === 'COMPLETA'),
      conObservaciones: contar(({ analisis }) => analisis.estado === 'CON_OBSERVACIONES'),
      noDeterminadas: contar(({ analisis }) => analisis.estado === 'NO_DETERMINADA'),
      requierenInterpretacionHumana: contar(({ analisis }) => analisis.requiereInterpretacionHumana),
      reutilizablesSegunIa: contar(({ reutilizacionPropuesta }) => reutilizacionPropuesta === 'POTENCIALMENTE_REUTILIZABLE'),
      valoresSinDerivacion: renglones.reduce((total, { sinDerivacion }) => total + sinDerivacion.length, 0) + pie.sinDerivacion.length,
    },
    renglones,
    pie,
  }
}
