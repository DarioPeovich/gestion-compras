import { decimalAString6, decimalDesde } from '../../utils/decimalCompras.js'
import { COMPONENTES_RENGLON } from './contratoInterpretacionIntegral.js'
import { etiquetasDeConcepto, leerPieFiscal, normalizarEtiqueta } from './lecturaPieFiscal.js'

// Laboratorio IA — Etapa 2: verificador SES determinístico e independiente de la IA (puro). Recalcula
// con la evidencia del documento y los valores que propuso la IA; nunca corrige la respuesta: informa
// cada comprobación como OK, REDONDEO (diferencia dentro de la tolerancia), DISCREPANCIA,
// NO_VERIFICABLE (faltan datos o la semántica es insuficiente o contradictoria) o ADVERTENCIA
// (contraste con el maestro u omisiones). No usa el evaluador económico de Review como autoridad.
//
// Versión 2: las cantidades, precios, impuestos y subtotales de cada renglón se contrastan con las
// celdas OCR del renglón, ubicadas por la clasificación documental de columnas
// (interpretacionGeneral.columnas): nunca por encabezados ni por proveedor. El multiplicador de un
// importe sale de su magnitud (UNITARIO → unidades, POR_BULTO → bultos, POR_PRESENTACION →
// presentaciones, TOTAL_LINEA → 1); si la semántica no alcanza o se contradice, NO_VERIFICABLE.

export const VERSION_VERIFICACION_LABORATORIO_IA = 'LABORATORIO_IA_VERIFICACION_4'
export const RESULTADOS_COMPROBACION = Object.freeze(['OK', 'REDONDEO', 'DISCREPANCIA', 'NO_VERIFICABLE', 'ADVERTENCIA'])

// Modelo de tolerancias (visible en cada resultado). Todo valor impreso es el redondeo de un valor
// exacto a sus decimales impresos: su incertidumbre es media unidad del último decimal (nunca más de
// medio centavo). Un importe reconstruido como multiplicador × valor impreso hereda multiplicador ×
// esa incertidumbre; una suma, la suma de las incertidumbres de sus términos más la del total impreso;
// el IVA comparado con neto × alícuota, además, alícuota × la incertidumbre del neto. Ninguna
// tolerancia es un porcentaje del importe.
export const CRITERIO_TOLERANCIAS = 'Cada valor impreso tiene una incertidumbre de media unidad de su último decimal (máximo $0,005). '
  + 'Un importe reconstruido como multiplicador × valor impreso tolera multiplicador × esa incertidumbre; una suma, la suma de las '
  + 'incertidumbres de sus términos más la del importe impreso; el IVA fiscal, además, alícuota × la incertidumbre del neto.'

const TOLERANCIA_IMPORTE = decimalDesde('0.01')
const MEDIO_CENTAVO = decimalDesde('0.005')
const ROLES_ECONOMICOS = new Set(['ARTICULO', 'CONCEPTO', 'DESCUENTO', 'BONIFICACION'])
// Clasificaciones estructurales del pie: nunca son un cargo adicional (se derivan de los renglones).
const ESTRUCTURALES_DEL_PIE = new Set(['TOTAL', 'SUBTOTAL_NETO', 'NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO', 'IVA'])
// Clasificaciones del pie para las que los renglones no traen un importe con que comprobar una distribución.
const SIN_COLUMNA_POR_RENGLON = new Set(['OTRO_TRIBUTO', 'DESCUENTO_GLOBAL'])
const COMPONENTE_INCLUIDO = Object.freeze({ IVA: 'ivaImporte', IMPUESTO_INTERNO: 'impuestoInterno', ICL: 'icl', IDC: 'idc' })
// Columnas documentales de impuestos del renglón: [semántica, campo, código, nombre].
const IMPUESTOS_DOCUMENTALES = Object.freeze([
  ['IVA_IMPORTE', 'ivaImporte', 'IVA_DOCUMENTAL', 'IVA'],
  ['IMPUESTO_INTERNO', 'impuestoInterno', 'IMPUESTO_INTERNO_DOCUMENTAL', 'impuesto interno'],
  ['ICL', 'icl', 'ICL_DOCUMENTAL', 'ICL'],
  ['IDC', 'idc', 'IDC_DOCUMENTAL', 'IDC'],
])
// Columnas de precio compatibles con cada magnitud del precio documental del renglón.
const COLUMNAS_PRECIO = Object.freeze({
  UNITARIO: [['PRECIO_UNITARIO', 'UNITARIO']],
  POR_BULTO: [['PRECIO_POR_BULTO', 'POR_BULTO']],
  POR_PRESENTACION: [['PRECIO_UNITARIO', 'UNITARIO']],
  TOTAL_LINEA: [['NETO_LINEA', 'TOTAL_LINEA'], ['TOTAL_LINEA', 'TOTAL_LINEA']],
})
const SEMANTICAS_PRECIO = new Set(['PRECIO_UNITARIO', 'PRECIO_POR_BULTO', 'NETO_LINEA', 'TOTAL_LINEA'])

const D = (valor) => decimalDesde(valor)
const cero = () => D('0')
const sumar = (valores) => valores.reduce((total, valor) => total.plus(valor), cero())
const escala = (valor) => String(valor).split('.')[1]?.length ?? 0
// Incertidumbre de un valor redondeado: media unidad de su último decimal, nunca más de medio centavo
// (un valor sin decimales impresos no se presume menos preciso que el centavo).
const precision = (valor) => D('5').times(D('10').pow(-(Math.max(escala(valor), 2) + 1)))
const seis = (valor) => (valor == null ? null : decimalAString6(valor))
const decimalONulo = (texto) => {
  if (texto == null) return null
  try {
    return D(texto)
  } catch {
    return null
  }
}
const texto = (valor) => valor.toFixed()

const comprobacion = (codigo, resultado, detalle, { esperado = null, informado = null, tolerancia = null, criterio = null } = {}) => ({
  codigo,
  resultado,
  detalle,
  esperado: seis(esperado),
  informado: seis(informado),
  diferencia: esperado == null || informado == null ? null : seis(D(informado).minus(esperado)),
  tolerancia: seis(tolerancia),
  criterio,
})
const comparar = (codigo, detalle, esperado, informado, tolerancia, criterio = null) => {
  const diferencia = D(informado).minus(esperado).abs()
  const resultado = diferencia.isZero() ? 'OK' : diferencia.lte(tolerancia) ? 'REDONDEO' : 'DISCREPANCIA'
  return comprobacion(codigo, resultado, detalle, { esperado, informado, tolerancia, criterio })
}
const noVerificable = (codigo, detalle) => comprobacion(codigo, 'NO_VERIFICABLE', detalle)

const determinado = (componente) => componente?.estado === 'DETERMINADO' && componente.valor != null
const valor = (componente) => D(componente.valor)
// Valor para sumar: DETERMINADO aporta su valor y NO_APLICA aporta cero; NO_DETERMINABLE impide sumar.
const aporte = (componente) => (determinado(componente) ? valor(componente) : componente?.estado === 'NO_APLICA' ? cero() : null)

// ── Clasificación documental de columnas ──

// Columnas clasificadas por la IA. Una columna clasificada dos veces vuelve ambigua su semántica.
const clasificacionDeColumnas = (entrada, respuesta) => {
  const encabezados = new Map(entrada.observadoEnDocumento.columnas.map((columna) => [columna.ordenColumna, columna.encabezadoImpreso]))
  const veces = new Map()
  for (const { ordenColumna } of respuesta.interpretacionGeneral.columnas) veces.set(ordenColumna, (veces.get(ordenColumna) ?? 0) + 1)
  const columnas = new Map()
  const porSemantica = new Map()
  const ambiguas = new Set()
  for (const columna of respuesta.interpretacionGeneral.columnas) {
    if (veces.get(columna.ordenColumna) > 1) {
      ambiguas.add(columna.semantica)
      continue
    }
    columnas.set(columna.ordenColumna, columna)
    porSemantica.set(columna.semantica, [...(porSemantica.get(columna.semantica) ?? []), columna.ordenColumna])
  }
  const nombre = (ordenColumna) => `${encabezados.get(ordenColumna) ?? 'columna'} [${ordenColumna}]`
  return { columnas, porSemantica, ambiguas, nombre }
}

const celdaDe = (renglonOcr, ordenColumna) => {
  const celda = renglonOcr?.celdas?.find((item) => item.ordenColumna === ordenColumna)
  const numero = decimalONulo(celda?.valorNumerico)
  return numero == null ? null : { texto: celda.valorNumerico, valor: numero }
}

// Celda OCR del renglón para una semántica: AUSENTE (ninguna columna), AMBIGUA (más de una),
// SIN_VALOR (la celda no tiene valor numérico) o VALOR.
const celdaSemantica = (clasificacion, renglonOcr, semantica) => {
  const ordenes = clasificacion.porSemantica.get(semantica) ?? []
  if (clasificacion.ambiguas.has(semantica) || ordenes.length > 1) {
    return { estado: 'AMBIGUA', motivo: `más de una columna clasificada como ${semantica}` }
  }
  if (ordenes.length === 0) return { estado: 'AUSENTE', motivo: `ninguna columna clasificada como ${semantica}` }
  const [ordenColumna] = ordenes
  const celda = celdaDe(renglonOcr, ordenColumna)
  if (celda == null) return { estado: 'SIN_VALOR', ordenColumna, motivo: `${clasificacion.nombre(ordenColumna)} sin valor numérico en el OCR` }
  return { estado: 'VALOR', ordenColumna, columna: clasificacion.columnas.get(ordenColumna), ...celda }
}

// Cantidades observadas en las celdas OCR, según las columnas clasificadas. Con bultos, unidades por
// bulto y unidades a la vez, las unidades sólo se derivan cuando una de las dos partes es cero: si
// ambas tienen valor no se sabe si las unidades son sueltas o el total, y no se asume ninguna.
const cantidadesObservadas = (clasificacion, renglonOcr, semanticaCantidad) => {
  const celda = (semantica) => celdaSemantica(clasificacion, renglonOcr, semantica)
  const bultos = celda('BULTOS')
  const porBulto = celda('UNIDADES_POR_BULTO')
  const sueltas = celda('UNIDADES')
  const cantidad = celda('CANTIDAD')
  const dato = (numero, formula) => ({ valor: numero, formula })
  const sinDato = (motivo) => ({ valor: null, motivo })
  const de = (item) => `${clasificacion.nombre(item.ordenColumna)} ${item.texto}`
  let unidades
  let bultosDocumentales
  if (bultos.estado === 'VALOR') {
    const desdeBultos = bultos.valor.isZero()
      ? dato(cero(), `${de(bultos)}`)
      : porBulto.estado === 'VALOR'
        ? dato(bultos.valor.times(porBulto.valor), `${de(bultos)} × ${de(porBulto)}`)
        : sinDato(`hay bultos y falta la cantidad por bulto (${porBulto.motivo})`)
    const unidadesSueltas = sueltas.estado === 'AUSENTE'
      ? dato(cero(), null)
      : sueltas.estado === 'VALOR' ? dato(sueltas.valor, de(sueltas)) : sinDato(sueltas.motivo)
    if (desdeBultos.valor == null) unidades = desdeBultos
    else if (unidadesSueltas.valor == null) unidades = unidadesSueltas
    else if (unidadesSueltas.valor.isZero() || desdeBultos.valor.isZero()) {
      unidades = dato(desdeBultos.valor.plus(unidadesSueltas.valor), [desdeBultos.formula, unidadesSueltas.formula].filter(Boolean).join(' + '))
    } else {
      unidades = sinDato('el renglón tiene bultos y unidades: no se sabe si las unidades son sueltas o el total')
    }
    bultosDocumentales = unidadesSueltas.valor == null
      ? unidadesSueltas
      : unidadesSueltas.valor.isZero()
        ? dato(bultos.valor, de(bultos))
        : sinDato('el renglón tiene bultos y unidades sueltas: un precio por bulto exigiría una conversión')
  } else if (bultos.estado === 'AUSENTE') {
    if (sueltas.estado === 'VALOR') unidades = dato(sueltas.valor, de(sueltas))
    else if (sueltas.estado !== 'AUSENTE') unidades = sinDato(sueltas.motivo)
    else if (cantidad.estado === 'VALOR' && ['UNIDADES', 'PESO', 'VOLUMEN'].includes(semanticaCantidad)) unidades = dato(cantidad.valor, de(cantidad))
    else unidades = sinDato('ninguna columna clasificada expresa las unidades del renglón')
    bultosDocumentales = cantidad.estado === 'VALOR' && semanticaCantidad === 'BULTOS'
      ? dato(cantidad.valor, de(cantidad))
      : sinDato('ninguna columna clasificada expresa los bultos del renglón')
  } else {
    unidades = sinDato(bultos.motivo)
    bultosDocumentales = sinDato(bultos.motivo)
  }
  const presentaciones = cantidad.estado === 'VALOR' && semanticaCantidad === 'PRESENTACIONES'
    ? dato(cantidad.valor, de(cantidad))
    : sinDato('ninguna columna clasificada expresa las presentaciones del renglón')
  return { unidades, bultos: bultosDocumentales, presentaciones, porBulto }
}

// Multiplicador de un importe según su magnitud. Sin semántica suficiente no se asume ninguno.
// Fórmula de un multiplicador para mostrarla dentro de un producto.
const factor = (multiplicador) => (/[×+]/.test(multiplicador.formula) ? `(${multiplicador.formula})` : multiplicador.formula)

const multiplicadorPara = (magnitud, cantidades) => {
  if (magnitud === 'TOTAL_LINEA') return { valor: D('1'), formula: 'importe total del renglón' }
  if (magnitud === 'UNITARIO') return cantidades.unidades
  if (magnitud === 'POR_BULTO') return cantidades.bultos
  if (magnitud === 'POR_PRESENTACION') return cantidades.presentaciones
  return { valor: null, motivo: `magnitud ${magnitud}: no se asume ninguna conversión` }
}

// ── Comprobaciones de un renglón ──

const comprobacionesCantidad = ({ renglon, cantidades }) => {
  const resultado = []
  const observada = {
    BULTOS: cantidades.bultos, UNIDADES: cantidades.unidades, PESO: cantidades.unidades, VOLUMEN: cantidades.unidades,
    PRESENTACIONES: cantidades.presentaciones,
  }[renglon.semanticaCantidadDocumental]
  if (determinado(renglon.cantidadDocumental)) {
    if (observada == null) {
      resultado.push(noVerificable('CANTIDAD_DOCUMENTAL', `Semántica de cantidad ${renglon.semanticaCantidadDocumental}: no se asume ninguna lectura`))
    } else if (observada.valor == null) {
      resultado.push(noVerificable('CANTIDAD_DOCUMENTAL', `Cantidad documental (${renglon.semanticaCantidadDocumental}) no verificable: ${observada.motivo}`))
    } else {
      resultado.push(comparar('CANTIDAD_DOCUMENTAL', `Cantidad documental (${renglon.semanticaCantidadDocumental}) = ${observada.formula}`,
        observada.valor, valor(renglon.cantidadDocumental), cero()))
    }
  }
  if (determinado(renglon.unidadesPorBulto)) {
    const { porBulto } = cantidades
    if (porBulto.estado === 'VALOR') {
      resultado.push(comparar('UNIDADES_POR_BULTO', `Unidades por bulto = ${porBulto.texto} impreso en la columna ${porBulto.ordenColumna}`, porBulto.valor, valor(renglon.unidadesPorBulto), cero()))
    } else {
      resultado.push(noVerificable('UNIDADES_POR_BULTO', `Unidades por bulto no verificables: ${porBulto.motivo}`))
    }
  }
  // Cantidad SES contra las unidades observadas en el documento (no contra el neto propuesto).
  if (determinado(renglon.cantidadSes)) {
    if (cantidades.unidades.valor == null) {
      resultado.push(noVerificable('CANTIDAD_SES', `Unidades documentales no verificables: ${cantidades.unidades.motivo}`))
    } else {
      resultado.push(comparar('CANTIDAD_SES',
        `Cantidad SES = unidades del documento: ${cantidades.unidades.formula} (una conversión a otra unidad SES no es verificable)`,
        cantidades.unidades.valor, valor(renglon.cantidadSes), cero()))
    }
  }
  return resultado
}

// Impuesto del renglón contra su columna impresa: multiplicador (según la magnitud de la columna) ×
// celda OCR. Devuelve la comprobación (o null) y la incertidumbre del importe de la IA.
const impuestoDocumental = ({ renglon, renglonOcr, clasificacion, cantidades, semantica, campo, codigo, nombre }) => {
  const componente = renglon[campo]
  const informado = aporte(componente)
  const relevante = informado == null || !informado.isZero()
  const incertidumbreSinEvidencia = informado == null || informado.isZero() ? cero() : MEDIO_CENTAVO
  const celda = celdaSemantica(clasificacion, renglonOcr, semantica)
  if (celda.estado !== 'VALOR') {
    // Sin columna de IVA no hay nada impreso que contrastar: el IVA se verifica con la alícuota.
    const omitir = !relevante || (celda.estado === 'AUSENTE' && semantica === 'IVA_IMPORTE')
    return {
      comprobacion: omitir ? null : noVerificable(codigo, `El ${nombre} informado no se puede contrastar con el documento: ${celda.motivo}`),
      incertidumbre: incertidumbreSinEvidencia,
    }
  }
  const { magnitud } = celda.columna
  const multiplicador = multiplicadorPara(magnitud, cantidades)
  if (multiplicador.valor == null) {
    return { comprobacion: noVerificable(codigo, `${clasificacion.nombre(celda.ordenColumna)} (${magnitud}): ${multiplicador.motivo}`), incertidumbre: incertidumbreSinEvidencia }
  }
  if (informado == null) {
    return { comprobacion: noVerificable(codigo, `El ${nombre} no está determinado por la IA`), incertidumbre: incertidumbreSinEvidencia }
  }
  const tolerancia = multiplicador.valor.abs().times(precision(celda.texto))
  const detalle = magnitud === 'TOTAL_LINEA'
    ? `${nombre} = ${clasificacion.nombre(celda.ordenColumna)} impreso (total del renglón)`
    : `${nombre} = ${factor(multiplicador)} × ${clasificacion.nombre(celda.ordenColumna)} ${celda.texto} (${magnitud})`
  return {
    comprobacion: comparar(codigo, `${detalle}${componente.estado === 'NO_APLICA' ? '; la IA informa «no aplica»' : ''}`,
      multiplicador.valor.times(celda.valor), informado, tolerancia,
      `${texto(multiplicador.valor)} × ${texto(precision(celda.texto))} (precisión del valor impreso)`),
    incertidumbre: tolerancia,
  }
}

// Componentes de una suma que la IA no determinó; un conjunto vacío permite sumar.
const faltantes = (renglon, campos) => campos.filter((campo) => aporte(renglon[campo]) === null)

const conjunto = (lista) => [...new Set(lista)].sort().join(',')

const comprobacionesRenglon = ({ renglon, renglonOcr, clasificacion, articuloEnviado, maestro }) => {
  const resultado = []
  for (const campo of COMPONENTES_RENGLON) {
    const { estado, valor: valorCampo } = renglon[campo]
    if ((estado === 'DETERMINADO') !== (valorCampo !== null)) {
      resultado.push(comprobacion('CONTRATO_COMPONENTE', 'DISCREPANCIA', `${campo}: estado ${estado} ${valorCampo === null ? 'sin valor' : 'con valor'}`))
    }
  }
  if ((renglon.articuloSesId ?? null) !== (articuloEnviado ?? null)) {
    resultado.push(comprobacion('ARTICULO_SES', 'DISCREPANCIA',
      `La IA informa el artículo ${renglon.articuloSesId ?? 'ninguno'} y SES envió ${articuloEnviado ?? 'ninguno'}`))
  }
  if (!ROLES_ECONOMICOS.has(renglon.rol)) return { comprobaciones: resultado, incertidumbre: null }

  // 1. Cantidades contra las celdas OCR.
  const cantidades = cantidadesObservadas(clasificacion, renglonOcr, renglon.semanticaCantidadDocumental)
  resultado.push(...comprobacionesCantidad({ renglon, cantidades }))

  // 2. Neto = Cantidad SES × precio de costo unitario SES (coherencia interna de la propuesta).
  if (determinado(renglon.cantidadSes) && determinado(renglon.precioCostoUnitarioSes) && determinado(renglon.netoLinea)) {
    const cantidad = valor(renglon.cantidadSes)
    resultado.push(comparar('NETO_DESDE_COSTO', 'Neto de línea = Cantidad SES × precio de costo unitario SES',
      cantidad.times(valor(renglon.precioCostoUnitarioSes)), valor(renglon.netoLinea),
      TOLERANCIA_IMPORTE.plus(cantidad.abs().times(precision(renglon.precioCostoUnitarioSes.valor)))))
  } else {
    resultado.push(noVerificable('NETO_DESDE_COSTO', 'Falta Cantidad SES, precio de costo o neto determinados'))
  }

  // 3. Impuestos del renglón contra sus columnas impresas.
  const incertidumbre = { ivaImporte: cero(), impuestoInterno: cero(), icl: cero(), idc: cero() }
  for (const [semantica, campo, codigo, nombre] of IMPUESTOS_DOCUMENTALES) {
    const { comprobacion: control, incertidumbre: incierto } = impuestoDocumental({
      renglon, renglonOcr, clasificacion, cantidades, semantica, campo, codigo, nombre,
    })
    if (control) resultado.push(control)
    incertidumbre[campo] = incierto
  }

  // 4. Precio documental: celda impresa y multiplicador según su magnitud.
  const magnitud = renglon.magnitudPrecioDocumental
  const incluidos = renglon.precioDocumentalIncluye.filter((componente) => componente !== 'DESCUENTO').map((componente) => COMPONENTE_INCLUIDO[componente])
  const descuentosPropios = renglon.descuentos.filter(({ origen }) => origen === 'COLUMNA' || origen === 'DESCRIPCION')
  const aplicaDescuento = descuentosPropios.some(({ valor: importe }) => !D(importe).isZero())
  let columnaPrecio = null
  let contradiccion = null
  if (determinado(renglon.precioDocumental)) {
    const precio = valor(renglon.precioDocumental)
    const candidatas = [...clasificacion.columnas.values()]
      .filter((columna) => SEMANTICAS_PRECIO.has(columna.semantica) && !clasificacion.ambiguas.has(columna.semantica))
      .map((columna) => ({ columna, celda: celdaDe(renglonOcr, columna.ordenColumna) }))
      .filter(({ celda }) => celda != null)
    const iguales = candidatas.filter(({ celda }) => celda.valor.equals(precio))
    const compatibles = iguales.filter(({ columna }) => (COLUMNAS_PRECIO[magnitud] ?? [])
      .some(([semantica, magnitudColumna]) => columna.semantica === semantica && columna.magnitud === magnitudColumna))
    if (compatibles.length > 0) {
      columnaPrecio = compatibles[0]
      resultado.push(comprobacion('PRECIO_IMPRESO', 'OK', `Precio documental = ${clasificacion.nombre(columnaPrecio.columna.ordenColumna)} impreso`,
        { esperado: columnaPrecio.celda.valor, informado: precio, tolerancia: cero() }))
      // Lo que el precio ya incluye debe coincidir con lo que la columna declara incluir (salvo
      // componentes en cero o sin aplicar, que no cambian el importe).
      const declarados = columnaPrecio.columna.incluye
      const relevantes = (lista) => lista.filter((componente) => (componente === 'DESCUENTO'
        ? aplicaDescuento
        : !(aporte(renglon[COMPONENTE_INCLUIDO[componente]]) ?? D('1')).isZero()))
      if (conjunto(relevantes(renglon.precioDocumentalIncluye)) !== conjunto(relevantes(declarados))) {
        contradiccion = `el renglón dice que el precio incluye [${renglon.precioDocumentalIncluye.join(', ')}] y la columna declara [${declarados.join(', ')}]`
      }
    } else if (iguales.length > 0) {
      const { columna } = iguales[0]
      contradiccion = `el precio está en ${clasificacion.nombre(columna.ordenColumna)}, clasificada ${columna.semantica} (${columna.magnitud}), y el renglón declara magnitud ${magnitud}`
      resultado.push(comprobacion('PRECIO_IMPRESO', 'OK', `Precio documental = ${clasificacion.nombre(columna.ordenColumna)} impreso`,
        { esperado: iguales[0].celda.valor, informado: precio, tolerancia: cero() }))
    } else if (candidatas.length === 1) {
      resultado.push(comparar('PRECIO_IMPRESO', `Precio documental = ${clasificacion.nombre(candidatas[0].columna.ordenColumna)} impreso`,
        candidatas[0].celda.valor, precio, cero()))
    } else if (candidatas.length > 1) {
      resultado.push(comprobacion('PRECIO_IMPRESO', 'DISCREPANCIA', 'El precio documental no coincide con ninguna celda de precio del OCR', { informado: precio }))
    } else {
      resultado.push(noVerificable('PRECIO_IMPRESO', 'Ninguna columna clasificada como precio tiene valor en el OCR'))
    }
  }
  const multiplicador = multiplicadorPara(magnitud, cantidades)
  const aportesIncluidos = incluidos.map((campo) => aporte(renglon[campo]))
  let precioVerificado = null
  if (['OTRA', 'NO_DETERMINABLE'].includes(magnitud)) {
    resultado.push(noVerificable('PRECIO_DOCUMENTAL', `Magnitud del precio ${magnitud}: no se asume ninguna conversión`))
  } else if (contradiccion != null) {
    resultado.push(noVerificable('PRECIO_DOCUMENTAL', `Semántica contradictoria: ${contradiccion}`))
  } else if (multiplicador.valor == null) {
    resultado.push(noVerificable('PRECIO_DOCUMENTAL', `Precio ${magnitud} sin cantidad verificable: ${multiplicador.motivo}`))
  } else if (!determinado(renglon.precioDocumental) || !determinado(renglon.netoLinea) || aportesIncluidos.some((item) => item === null)) {
    resultado.push(noVerificable('PRECIO_DOCUMENTAL', 'Falta precio documental, neto o algún componente incluido'))
  } else {
    const precioTexto = columnaPrecio?.celda.texto ?? renglon.precioDocumental.valor
    let esperado = multiplicador.valor.times(valor(renglon.precioDocumental))
    if (!renglon.precioDocumentalIncluye.includes('DESCUENTO')) {
      for (const descuento of descuentosPropios.filter(({ tipo }) => tipo === 'PORCENTAJE')) {
        esperado = esperado.times(D('1').minus(D(descuento.valor).dividedBy(100)))
      }
      esperado = esperado.minus(sumar(descuentosPropios.filter(({ tipo }) => tipo === 'IMPORTE').map(({ valor: importe }) => D(importe).abs())))
    }
    // Si el resultado exige más decimales que el centavo, el neto informado está redondeado.
    const redondeo = esperado.decimalPlaces() > 2 ? MEDIO_CENTAVO : cero()
    const porPrecio = multiplicador.valor.abs().times(precision(precioTexto))
    precioVerificado = { porPrecio: porPrecio.plus(redondeo), incluidos }
    const tolerancia = sumar([porPrecio, redondeo, ...incluidos.map((campo) => incertidumbre[campo])])
    const descripcionDescuento = descuentosPropios.length === 0 ? ''
      : renglon.precioDocumentalIncluye.includes('DESCUENTO') ? ' (descuento ya incluido en el precio)' : ' con descuentos'
    resultado.push(comparar('PRECIO_DOCUMENTAL',
      `${factor(multiplicador)} × precio impreso ${precioTexto} (${magnitud})${descripcionDescuento} = neto${incluidos.length > 0 ? ` + ${incluidos.join(' + ')}` : ''}`,
      esperado, valor(renglon.netoLinea).plus(sumar(aportesIncluidos)), tolerancia,
      `${texto(multiplicador.valor.abs())} × ${texto(precision(precioTexto))} del precio${redondeo.isZero() ? '' : ' + 0.005 de redondeo'}${incluidos.length > 0 ? ' + incertidumbre de lo incluido' : ''}`))
  }

  // Incertidumbre del neto y de una suma de componentes del renglón. Con el precio verificado, neto +
  // lo que el precio incluye hereda la del precio; si no, la del redondeo del neto.
  const incertidumbreSuma = (campos) => {
    if (precioVerificado == null) {
      return sumar([determinado(renglon.netoLinea) ? MEDIO_CENTAVO : cero(), ...campos.map((campo) => incertidumbre[campo])])
    }
    const { porPrecio, incluidos: enPrecio } = precioVerificado
    return sumar([
      porPrecio,
      ...campos.filter((campo) => !enPrecio.includes(campo)).map((campo) => incertidumbre[campo]),
      ...enPrecio.filter((campo) => !campos.includes(campo)).map((campo) => incertidumbre[campo]),
    ])
  }
  const incertidumbreNeto = incertidumbreSuma([])

  // 5. IVA fiscal = neto × alícuota. Tolera el redondeo del IVA (o el de su valor impreso, multiplicado)
  // más alícuota × la incertidumbre del neto.
  if (renglon.ivaAlicuota.estado === 'NO_APLICA' && renglon.ivaImporte.estado === 'NO_APLICA') {
    resultado.push(comprobacion('IVA', 'OK', 'Sin IVA en el renglón'))
  } else if (determinado(renglon.ivaAlicuota) && determinado(renglon.ivaImporte) && determinado(renglon.netoLinea)) {
    const alicuota = valor(renglon.ivaAlicuota).dividedBy(100)
    const porIva = incertidumbre.ivaImporte.gt(MEDIO_CENTAVO) ? incertidumbre.ivaImporte : MEDIO_CENTAVO
    const tolerancia = porIva.plus(alicuota.abs().times(incertidumbreNeto))
    resultado.push(comparar('IVA', 'IVA fiscal = neto × alícuota / 100',
      valor(renglon.netoLinea).times(alicuota), valor(renglon.ivaImporte), tolerancia,
      `${texto(porIva)} de precisión del IVA + ${texto(alicuota)} × ${texto(incertidumbreNeto)} de incertidumbre del neto`))
    incertidumbre.ivaImporte = tolerancia
  } else {
    resultado.push(noVerificable('IVA', 'Falta alícuota, importe de IVA o neto determinados'))
  }

  // 6. Subtotales impresos del renglón = neto + lo que la columna declara incluir.
  for (const columna of clasificacion.columnas.values()) {
    if (!['TOTAL_LINEA', 'NETO_LINEA'].includes(columna.semantica)) continue
    const codigo = 'SUBTOTAL_IMPRESO'
    const nombreColumna = clasificacion.nombre(columna.ordenColumna)
    const celda = celdaDe(renglonOcr, columna.ordenColumna)
    if (celda == null) continue
    const campos = columna.incluye.filter((componente) => componente !== 'DESCUENTO').map((componente) => COMPONENTE_INCLUIDO[componente])
    if (columna.magnitud !== 'TOTAL_LINEA') {
      resultado.push(noVerificable(codigo, `${nombreColumna} con magnitud ${columna.magnitud}: no se asume ninguna conversión`))
    } else if (aplicaDescuento && !columna.incluye.includes('DESCUENTO') && !renglon.precioDocumentalIncluye.includes('DESCUENTO')) {
      resultado.push(noVerificable(codigo, `${nombreColumna}: no se sabe si es anterior o posterior al descuento del renglón`))
    } else if (faltantes(renglon, ['netoLinea', ...campos]).length > 0) {
      resultado.push(noVerificable(codigo, `${nombreColumna}: falta ${faltantes(renglon, ['netoLinea', ...campos]).join(', ')}`))
    } else {
      resultado.push(comparar(codigo, `${nombreColumna} = neto${campos.length > 0 ? ` + ${campos.join(' + ')}` : ''}`,
        celda.valor, sumar(['netoLinea', ...campos].map((campo) => aporte(renglon[campo]))),
        incertidumbreSuma(campos).plus(precision(celda.texto)), 'incertidumbre de los componentes + la del subtotal impreso'))
    }
  }

  // 7. Contraste con los datos maestros (contexto, no verdad documental).
  if (maestro?.disponible) {
    if (maestro.alicuotaIva != null && determinado(renglon.ivaAlicuota) && !D(maestro.alicuotaIva).equals(valor(renglon.ivaAlicuota))) {
      resultado.push(comprobacion('MAESTRO_IVA', 'ADVERTENCIA', `Alícuota ${renglon.ivaAlicuota.valor} % y el maestro informa ${maestro.alicuotaIva} %`))
    }
    const combustible = ['icl', 'idc'].some((campo) => determinado(renglon[campo]) && !valor(renglon[campo]).isZero())
    if (maestro.esCombustible === false && combustible) {
      resultado.push(comprobacion('MAESTRO_COMBUSTIBLE', 'ADVERTENCIA', 'La IA informa ICL o IDC y el maestro indica que no es combustible'))
    }
    if (maestro.esCombustible === true && !combustible) {
      resultado.push(comprobacion('MAESTRO_COMBUSTIBLE', 'ADVERTENCIA', 'El maestro indica combustible y la IA no informa ICL ni IDC'))
    }
  }
  return {
    comprobaciones: resultado,
    incertidumbre: { netoLinea: incertidumbreNeto, ...incertidumbre, total: incertidumbreSuma(['ivaImporte', 'impuestoInterno', 'icl', 'idc']) },
  }
}

const sumaRenglones = (renglones, campo) => {
  const aportes = renglones.map((renglon) => aporte(renglon[campo]))
  return aportes.some((item) => item === null) ? null : sumar(aportes)
}

export const verificarInterpretacionLaboratorioIa = ({ entrada, respuesta }) => {
  const { renglones: renglonesDocumento, pie } = entrada.observadoEnDocumento
  const articulos = new Map(entrada.conocidoPorSes.articulosPorRenglon.map((item) => [item.numeroLinea, item]))
  const documentales = new Map(renglonesDocumento.map((renglon) => [renglon.numeroLinea, renglon]))
  const clasificacion = clasificacionDeColumnas(entrada, respuesta)
  const global = []

  // Renglones: existencia, duplicados y cobertura del documento.
  const vistos = new Map()
  for (const renglon of respuesta.renglones) vistos.set(renglon.numeroLinea, (vistos.get(renglon.numeroLinea) ?? 0) + 1)
  for (const [numeroLinea, cantidad] of vistos) {
    if (!documentales.has(numeroLinea)) global.push(comprobacion('RENGLON_INEXISTENTE', 'DISCREPANCIA', `El renglón ${numeroLinea} no existe en el documento`))
    if (cantidad > 1) global.push(comprobacion('RENGLON_DUPLICADO', 'DISCREPANCIA', `El renglón ${numeroLinea} figura ${cantidad} veces`))
  }
  for (const numeroLinea of documentales.keys()) {
    if (!vistos.has(numeroLinea)) global.push(comprobacion('RENGLON_OMITIDO', 'ADVERTENCIA', `La IA no interpretó el renglón ${numeroLinea}`))
  }

  const verificados = respuesta.renglones.map((renglon) => ({
    renglon,
    ...comprobacionesRenglon({
      renglon,
      renglonOcr: documentales.get(renglon.numeroLinea) ?? null,
      clasificacion,
      articuloEnviado: articulos.get(renglon.numeroLinea)?.articuloSesId ?? null,
      maestro: articulos.get(renglon.numeroLinea)?.maestro ?? null,
    }),
  }))
  const renglones = verificados.map(({ renglon, comprobaciones }) => ({ numeroLinea: renglon.numeroLinea, comprobaciones }))

  // ── Pie fiscal ──
  // Dos identidades: el concepto (claveConcepto) y la aparición impresa (orden). Cada línea del pie se
  // compara con SU evidencia; una aparición vinculada a un concepto lo representa y no es otro cargo.
  // Sólo cuentan en la registración los conceptos y las apariciones sin vínculo, según su tratamiento.
  const lectura = leerPieFiscal({ entrada, respuesta })
  const vigente = lectura.compatibilidad == null
  const aparicionesOcr = new Map(pie.apariciones.map((aparicion) => [aparicion.orden, aparicion]))
  const conceptosOcr = new Map((pie.conceptos ?? []).map((concepto) => [concepto.claveConcepto, concepto]))
  let pieIncierto = false
  // `referencias` ('concepto:<clave>' / 'aparicion:<orden>') liga una comprobación con las líneas del pie que juzga.
  const empujar = (item, ...referencias) => global.push(referencias.length > 0 ? { ...item, referencias } : item)
  const refConcepto = (clave) => `concepto:${clave}`
  const refAparicion = (orden) => `aparicion:${orden}`
  const refDe = (entidad) => (entidad.tipo === 'CONCEPTO' ? refConcepto(entidad.id) : entidad.tipo === 'APARICION' ? refAparicion(entidad.id) : null)
  const romper = (codigo, detalle, ...referencias) => {
    pieIncierto = true
    empujar(comprobacion(codigo, 'DISCREPANCIA', detalle), ...referencias)
  }
  const nombreOcr = (concepto) => concepto.descripcionImpresa ?? concepto.codigoImpreso ?? concepto.claveConcepto
  const verEtiqueta = (codigo, nombre, etiquetaIa, etiquetasValidas, referencia) => {
    if (etiquetaIa != null && !etiquetasValidas.includes(normalizarEtiqueta(etiquetaIa))) {
      empujar(comprobacion(codigo, 'ADVERTENCIA', `La etiqueta «${etiquetaIa}» de la IA no es la impresa para «${nombre}»`), referencia)
    }
  }

  for (const item of lectura.noResueltos) {
    pieIncierto = true
    empujar(noVerificable('PIE_COMPATIBILIDAD', `Contrato anterior: «${item.etiquetaImpresa ?? item.ordenRespuesta}» (${item.importe ?? 'sin importe'}) no se vinculó con una aparición ni con un concepto del OCR: ${item.motivo}`), `anterior:${item.ordenRespuesta}`)
  }

  const entidades = []
  const conceptosValidos = new Map()
  for (const concepto of lectura.conceptos) {
    const evidencia = conceptosOcr.get(concepto.claveConcepto)
    if (evidencia == null) {
      romper('PIE_CONCEPTO_REFERENCIA', `El concepto «${concepto.claveConcepto}» no existe en la evidencia del documento`, refConcepto(concepto.claveConcepto))
      continue
    }
    if (conceptosValidos.has(concepto.claveConcepto)) {
      romper('PIE_CONCEPTO_DUPLICADO', `El concepto «${nombreOcr(evidencia)}» (${concepto.claveConcepto}) figura más de una vez`, refConcepto(concepto.claveConcepto))
      continue
    }
    conceptosValidos.set(concepto.claveConcepto, { concepto, evidencia })
    if (concepto.importe != null && evidencia.importe != null) {
      empujar(comparar('PIE_CONCEPTO', `Importe del concepto «${nombreOcr(evidencia)}» igual al impreso`, D(evidencia.importe), D(concepto.importe), cero()), refConcepto(concepto.claveConcepto))
    }
    verEtiqueta('PIE_ETIQUETA', nombreOcr(evidencia), concepto.etiquetaImpresa, etiquetasDeConcepto(evidencia), refConcepto(concepto.claveConcepto))
    entidades.push({
      tipo: 'CONCEPTO', id: concepto.claveConcepto, nombre: nombreOcr(evidencia), importe: evidencia.importe ?? null,
      clasificacion: concepto.clasificacion, tratamiento: concepto.tratamiento, resume: concepto.resumeConceptos,
    })
  }

  const aparicionesValidas = new Map()
  for (const aparicion of lectura.apariciones) {
    const evidencia = aparicionesOcr.get(aparicion.orden)
    if (evidencia == null) {
      romper('PIE_APARICION_REFERENCIA', `No hay una aparición impresa con orden ${aparicion.orden}`, refAparicion(aparicion.orden))
      continue
    }
    if (aparicionesValidas.has(aparicion.orden)) {
      romper('PIE_APARICION_DUPLICADA', `La aparición ${aparicion.orden} («${evidencia.etiquetaImpresa ?? aparicion.orden}») figura más de una vez`, refAparicion(aparicion.orden))
      continue
    }
    aparicionesValidas.set(aparicion.orden, aparicion)
    const nombre = evidencia.etiquetaImpresa ?? String(aparicion.orden)
    if (aparicion.importe != null && evidencia.valorNumerico != null) {
      empujar(comparar('PIE_APARICION', `Importe de «${nombre}» igual al impreso`, D(evidencia.valorNumerico), D(aparicion.importe), cero()), refAparicion(aparicion.orden))
    }
    if (vigente) verEtiqueta('PIE_ETIQUETA', nombre, aparicion.etiquetaImpresa, [normalizarEtiqueta(evidencia.etiquetaImpresa)], refAparicion(aparicion.orden))
    if ((aparicion.claveConcepto != null) !== (aparicion.tratamiento === 'REPRESENTA_CONCEPTO')) {
      romper('PIE_VINCULO_CONTRADICTORIO', `La aparición «${nombre}» ${aparicion.claveConcepto == null ? 'declara representar un concepto sin indicar cuál' : 'indica un concepto pero no declara representarlo'}`, refAparicion(aparicion.orden))
      continue
    }
    if (aparicion.claveConcepto == null) {
      entidades.push({
        tipo: 'APARICION', id: String(aparicion.orden), nombre, importe: evidencia.valorNumerico ?? null,
        clasificacion: aparicion.clasificacion, tratamiento: aparicion.tratamiento, resume: aparicion.resumeConceptos,
      })
      continue
    }
    const destino = conceptosValidos.get(aparicion.claveConcepto)
    if (destino == null) {
      romper('PIE_VINCULO_REFERENCIA', `La aparición «${nombre}» representa al concepto «${aparicion.claveConcepto}», que no figura entre los conceptos interpretados`, refAparicion(aparicion.orden))
      continue
    }
    if (evidencia.valorNumerico != null && destino.evidencia.importe != null) {
      empujar(comparar('PIE_VINCULO', `La aparición «${nombre}» y el concepto «${nombreOcr(destino.evidencia)}» que representa tienen el mismo importe`,
        D(destino.evidencia.importe), D(evidencia.valorNumerico), precision(evidencia.valorNumerico).plus(precision(destino.evidencia.importe)),
        'media unidad del último decimal de cada importe impreso'), refAparicion(aparicion.orden), refConcepto(aparicion.claveConcepto))
    }
    if (aparicion.clasificacion !== destino.concepto.clasificacion) {
      empujar(comprobacion('PIE_VINCULO_CLASIFICACION', 'DISCREPANCIA', `La aparición «${nombre}» se clasifica ${aparicion.clasificacion} y el concepto que representa, ${destino.concepto.clasificacion}`), refAparicion(aparicion.orden), refConcepto(aparicion.claveConcepto))
    }
  }

  if (vigente) {
    for (const [clave, evidencia] of conceptosOcr) {
      if (!conceptosValidos.has(clave)) empujar(comprobacion('PIE_CONCEPTO_OMITIDO', 'ADVERTENCIA', `La IA no interpretó el concepto «${nombreOcr(evidencia)}» (${evidencia.importe ?? 'sin importe'})`), refConcepto(clave))
    }
    for (const [orden, evidencia] of aparicionesOcr) {
      if (!aparicionesValidas.has(orden)) empujar(comprobacion('PIE_APARICION_OMITIDA', 'ADVERTENCIA', `La IA no interpretó la aparición «${evidencia.etiquetaImpresa ?? orden}»`), refAparicion(orden))
    }
  }

  // Tratamiento coherente con la clasificación.
  for (const entidad of entidades) {
    if (ESTRUCTURALES_DEL_PIE.has(entidad.clasificacion) && entidad.tratamiento === 'CARGO_INDEPENDIENTE') {
      empujar(comprobacion('PIE_TRATAMIENTO', 'DISCREPANCIA', `«${entidad.nombre}» es ${entidad.clasificacion} y la IA lo trata como cargo independiente`), refDe(entidad))
    } else if (entidad.clasificacion === 'INFORMATIVO' && entidad.tratamiento !== 'INFORMATIVO') {
      empujar(comprobacion('PIE_TRATAMIENTO', 'DISCREPANCIA', `«${entidad.nombre}» se clasifica INFORMATIVO pero su tratamiento es ${entidad.tratamiento}`), refDe(entidad))
    } else if (entidad.tratamiento === 'DISTRIBUIDO_EN_RENGLONES' && SIN_COLUMNA_POR_RENGLON.has(entidad.clasificacion)) {
      empujar(noVerificable('PIE_DISTRIBUIDO', `«${entidad.nombre}» se declara distribuido en los renglones y SES no tiene un importe por renglón para ${entidad.clasificacion}`), refDe(entidad))
    }
  }

  // Resúmenes: lo que resumen debe existir, no formar un ciclo, estar registrado y sumar su importe.
  const resumidos = new Map([...conceptosValidos].map(([clave, { concepto }]) => [clave, concepto.resumeConceptos ?? []]))
  const alcanza = (desde, objetivo, visitados = new Set()) => (resumidos.get(desde) ?? []).some((clave) => clave === objetivo
    || (!visitados.has(clave) && alcanza(clave, objetivo, visitados.add(clave))))
  const observacionesPie = []
  for (const entidad of entidades) {
    const resume = entidad.resume ?? []
    if (entidad.tratamiento !== 'RESUMEN_DE_CONCEPTOS') {
      if (resume.length > 0) empujar(comprobacion('PIE_RESUMEN', 'DISCREPANCIA', `«${entidad.nombre}» indica conceptos resumidos pero su tratamiento es ${entidad.tratamiento}`), refDe(entidad))
      continue
    }
    if (resume.length === 0) {
      if (!ESTRUCTURALES_DEL_PIE.has(entidad.clasificacion)) {
        empujar(noVerificable('PIE_RESUMEN', `«${entidad.nombre}» se declara resumen de otros conceptos pero no indica cuáles: no se puede comprobar que no sea un cargo`), refDe(entidad))
      }
      continue
    }
    const inexistentes = resume.filter((clave) => !conceptosValidos.has(clave))
    if (inexistentes.length > 0) {
      romper('PIE_RESUMEN_REFERENCIA', `«${entidad.nombre}» resume conceptos que no figuran entre los interpretados: ${inexistentes.join(', ')}`, refDe(entidad))
      continue
    }
    if (entidad.tipo === 'CONCEPTO' && (resume.includes(entidad.id) || alcanza(entidad.id, entidad.id))) {
      romper('PIE_RESUMEN_CICLO', `«${entidad.nombre}» se resume a sí mismo, directa o indirectamente`, refDe(entidad))
      continue
    }
    // resumeConceptos relaciona conceptos fiscales entre sí. El total del comprobante incluye importes sin
    // claveConcepto (netos de los renglones): su conciliación la hace el control TOTAL; esas referencias se
    // conservan como observación y nunca se usan como fórmula del total.
    if (entidad.clasificacion === 'TOTAL') {
      observacionesPie.push({
        referencias: [refDe(entidad)],
        detalle: `«${entidad.nombre}» indica ${resume.length} conceptos resumidos; no son una descomposición completa del total (los netos de los renglones no tienen claveConcepto). El total se verifica con el control TOTAL.`,
        resumeConceptos: [...resume],
      })
      continue
    }
    const origenes = resume.map((clave) => conceptosValidos.get(clave))
    for (const { concepto, evidencia } of origenes.filter(({ concepto: origen }) => origen.tratamiento === 'INFORMATIVO')) {
      empujar(comprobacion('PIE_RESUMEN', 'ADVERTENCIA', `«${entidad.nombre}» resume «${nombreOcr(evidencia)}», que la IA trata como informativo (${concepto.clasificacion})`), refDe(entidad))
    }
    const importes = origenes.map(({ evidencia }) => evidencia.importe)
    if (entidad.importe == null || importes.some((importe) => importe == null)) {
      empujar(noVerificable('PIE_RESUMEN', `Falta el importe de «${entidad.nombre}» o de algún concepto que resume`), refDe(entidad))
    } else {
      empujar(comparar('PIE_RESUMEN', `«${entidad.nombre}» = suma de los conceptos que resume (${resume.length})`, sumar(importes.map(D)), D(entidad.importe),
        sumar([entidad.importe, ...importes].map(precision)), 'suma de las incertidumbres de los importes impresos'), refDe(entidad))
    }
  }

  const importeDe = (entidad) => (entidad.importe == null ? null : D(entidad.importe))
  const precisionDe = (entidad) => (entidad.importe == null ? MEDIO_CENTAVO : precision(entidad.importe))
  const tratadas = (clasificacion, tratamiento) => entidades.filter((entidad) => entidad.clasificacion === clasificacion && entidad.tratamiento === tratamiento)

  // Las percepciones son globales: no se distribuyen entre los renglones ni integran el costo.
  for (const entidad of entidades.filter(({ clasificacion: tipo }) => tipo === 'PERCEPCION')) {
    empujar(entidad.tratamiento === 'DISTRIBUIDO_EN_RENGLONES'
      ? comprobacion('PERCEPCION_GLOBAL', 'DISCREPANCIA', `«${entidad.nombre}» es una percepción global y la IA la declara distribuida en los renglones`)
      : comprobacion('PERCEPCION_GLOBAL', 'OK', `«${entidad.nombre}» queda en el pie, sin distribuirse entre los renglones`), refDe(entidad))
  }

  // Sumas de los renglones económicos, con la tolerancia derivada de la incertidumbre de cada renglón.
  const economicos = verificados.filter(({ renglon }) => ROLES_ECONOMICOS.has(renglon.rol))
  const filas = economicos.map(({ renglon }) => renglon)
  const sumas = Object.fromEntries(['netoLinea', 'ivaImporte', 'impuestoInterno', 'icl', 'idc'].map((campo) => [campo, sumaRenglones(filas, campo)]))
  const incertidumbreDe = (campo) => sumar(economicos.map(({ incertidumbre }) => incertidumbre[campo]))
  const criterioSuma = (campo) => `suma de las incertidumbres de ${campo} de ${economicos.length} renglones + la del importe impreso`
  const totalDe = (lista) => (lista.every((item) => item != null) ? sumar(lista) : null)

  const netosImpresos = [pie.totales.netoGravado, pie.totales.netoNoGravado, pie.totales.exento].filter((item) => item != null)
  if (sumas.netoLinea == null || netosImpresos.length === 0) {
    global.push(noVerificable('SUMA_NETO', 'Falta algún neto de renglón o el neto del documento'))
  } else {
    global.push(comparar('SUMA_NETO', 'Suma de netos de renglones = neto del documento (gravado + no gravado + exento)',
      sumar(netosImpresos.map(D)), sumas.netoLinea, incertidumbreDe('netoLinea').plus(sumar(netosImpresos.map(precision))), criterioSuma('netoLinea')))
  }
  if (sumas.ivaImporte == null || pie.totales.iva == null) {
    global.push(noVerificable('SUMA_IVA', 'Falta algún IVA de renglón o el IVA del documento'))
  } else {
    global.push(comparar('SUMA_IVA', 'Suma de IVA de renglones = IVA del documento', D(pie.totales.iva), sumas.ivaImporte,
      incertidumbreDe('ivaImporte').plus(precision(pie.totales.iva)), criterioSuma('ivaImporte')))
  }
  for (const [tipo, campo] of [['IMPUESTO_INTERNO', 'impuestoInterno'], ['ICL', 'icl'], ['IDC', 'idc']]) {
    const independientes = tratadas(tipo, 'CARGO_INDEPENDIENTE')
    const distribuidos = tratadas(tipo, 'DISTRIBUIDO_EN_RENGLONES')
    // Un cargo independiente se suma aparte al total: si los renglones también lo llevan, se duplica.
    if (independientes.length > 0 && sumas[campo] != null && !sumas[campo].isZero()) {
      global.push(comprobacion(`PIE_${tipo}_DUPLICADO`, 'ADVERTENCIA', `El pie tiene ${tipo} como cargo independiente y los renglones también informan ${campo}: se sumaría dos veces`))
    }
    if (distribuidos.length === 0) continue
    const impreso = totalDe(distribuidos.map(importeDe))
    if (impreso == null || sumas[campo] == null) global.push(noVerificable(`SUMA_${tipo}`, `Falta el importe impreso o algún ${campo} de renglón`))
    else {
      global.push(comparar(`SUMA_${tipo}`, `Suma de ${campo} de renglones = ${tipo} impreso en el pie`, impreso, sumas[campo],
        incertidumbreDe(campo).plus(sumar(distribuidos.map(precisionDe))), criterioSuma(campo)))
    }
  }

  // Doble contabilización: un cargo independiente que ya está registrado por otra vía.
  // Un ítem sin resolver de una respuesta anterior también cuenta como sospechoso (con el importe que declaró la IA).
  const sinResolver = lectura.noResueltos
    .map((item) => ({ nombre: `${item.etiquetaImpresa ?? item.ordenRespuesta} (referencia sin resolver)`, importe: item.importe, clasificacion: item.clasificacion, tratamiento: item.tratamiento }))
  const cargos = [...entidades, ...sinResolver]
    .filter((entidad) => entidad.tratamiento === 'CARGO_INDEPENDIENTE' && entidad.importe != null && !D(entidad.importe).isZero())
  for (let i = 0; i < cargos.length; i += 1) {
    for (const otro of cargos.slice(i + 1)) {
      if (cargos[i].clasificacion === otro.clasificacion && D(cargos[i].importe).minus(otro.importe).abs().lte(precisionDe(cargos[i]).plus(precisionDe(otro)))) {
        global.push(comprobacion('PIE_DUPLICADO_POSIBLE', 'ADVERTENCIA', `«${cargos[i].nombre}» y «${otro.nombre}» son cargos independientes con la misma clasificación e igual importe: si representan el mismo tributo se sumaría dos veces`))
      }
    }
  }
  const familias = [['IVA', 'ivaImporte'], ['IMPUESTO_INTERNO', 'impuestoInterno'], ['ICL', 'icl'], ['IDC', 'idc']]
    .filter(([, campo]) => sumas[campo] != null && !sumas[campo].isZero())
  for (const cargo of cargos.filter(({ clasificacion: tipo }) => tipo !== 'DESCUENTO_GLOBAL')) {
    for (let mascara = 1; mascara < 2 ** familias.length; mascara += 1) {
      const elegidas = familias.filter((_, indice) => mascara & (2 ** indice))
      if (elegidas.length === 1 && elegidas[0][0] === cargo.clasificacion) continue
      const suma = sumar(elegidas.map(([, campo]) => sumas[campo]))
      const tolerancia = precisionDe(cargo).plus(sumar(elegidas.map(([, campo]) => incertidumbreDe(campo))))
      if (D(cargo.importe).minus(suma).abs().lte(tolerancia)) {
        global.push(comprobacion('PIE_RESUMEN_COMO_CARGO', 'ADVERTENCIA',
          `«${cargo.nombre}» (${cargo.importe}) coincide con la suma de ${elegidas.map(([tipo]) => tipo).join(' + ')} de los renglones: podría ser un resumen de tributos ya registrados y no un cargo adicional`))
        break
      }
    }
  }

  // Total: renglones completos + cargos independientes del pie (con su importe impreso).
  const independientes = entidades.filter((entidad) => entidad.tratamiento === 'CARGO_INDEPENDIENTE')
  const importesGlobales = independientes.map((entidad) => {
    const importe = importeDe(entidad)
    return importe == null ? null : entidad.clasificacion === 'DESCUENTO_GLOBAL' ? importe.abs().negated() : importe
  })
  const sumaGlobales = totalDe(importesGlobales)
  const renglonesTotal = totalDe(Object.values(sumas))
  if (pieIncierto) {
    global.push(noVerificable('TOTAL', 'El pie tiene referencias o conceptos sin resolver: no se puede determinar qué cargos integran el total'))
  } else if (renglonesTotal == null || sumaGlobales == null || pie.totales.total == null) {
    global.push(noVerificable('TOTAL', 'Falta algún importe de renglón, de un cargo independiente del pie o el total del documento'))
  } else {
    global.push(comparar('TOTAL', 'Renglones (neto + IVA + impuestos) + cargos independientes del pie = total del documento',
      D(pie.totales.total), renglonesTotal.plus(sumaGlobales), incertidumbreDe('total').plus(precision(pie.totales.total)),
      `suma de las incertidumbres de ${economicos.length} renglones completos + la del total impreso (los cargos independientes entran con su importe impreso)`))
  }

  // Aritmética declarada por la IA en su conciliación.
  const declarada = respuesta.conciliacion
  for (const [campo, recalculado] of [
    ['sumaNetoRenglones', sumas.netoLinea], ['sumaIvaRenglones', sumas.ivaImporte], ['sumaImpuestoInternoRenglones', sumas.impuestoInterno],
    ['sumaIclRenglones', sumas.icl], ['sumaIdcRenglones', sumas.idc], ['conceptosGlobalesNoDistribuidos', sumaGlobales],
    ['totalCalculado', renglonesTotal != null && sumaGlobales != null ? renglonesTotal.plus(sumaGlobales) : null],
    ['totalDocumental', pie.totales.total == null ? null : D(pie.totales.total)],
  ]) {
    if (declarada[campo] != null && recalculado != null) {
      global.push(comparar('CONCILIACION_IA', `${campo} declarado por la IA`, recalculado, D(declarada[campo]), TOLERANCIA_IMPORTE))
    }
  }

  const todas = [...global, ...renglones.flatMap(({ comprobaciones }) => comprobaciones)]
  const contar = (resultado) => todas.filter((item) => item.resultado === resultado).length
  const resumen = {
    ok: contar('OK'), redondeo: contar('REDONDEO'), discrepancias: contar('DISCREPANCIA'),
    noVerificables: contar('NO_VERIFICABLE'), advertencias: contar('ADVERTENCIA'),
  }
  return {
    version: VERSION_VERIFICACION_LABORATORIO_IA,
    estado: resumen.discrepancias > 0 ? 'CON_DISCREPANCIAS' : resumen.noVerificables > 0 ? 'PARCIAL' : 'SIN_DISCREPANCIAS',
    criterioTolerancias: CRITERIO_TOLERANCIAS,
    resumen,
    global,
    renglones,
    // Cómo se leyó el pie: cada línea interpretada junto a SU evidencia documental y su vínculo.
    lecturaPie: {
      contrato: lectura.contrato,
      compatibilidad: lectura.compatibilidad,
      conceptos: lectura.conceptos.map((concepto) => {
        const evidencia = conceptosOcr.get(concepto.claveConcepto)
        return { ...concepto, evidencia: evidencia == null ? null : { etiquetaImpresa: nombreOcr(evidencia), importe: evidencia.importe ?? null } }
      }),
      apariciones: lectura.apariciones.map((aparicion) => {
        const evidencia = aparicionesOcr.get(aparicion.orden)
        return { ...aparicion, evidencia: evidencia == null ? null : { etiquetaImpresa: evidencia.etiquetaImpresa ?? null, importe: evidencia.valorNumerico ?? null } }
      }),
      informacionAdicional: lectura.informacionAdicional,
      observaciones: observacionesPie,
      noResueltos: lectura.noResueltos,
      vinculos: lectura.vinculos,
    },
  }
}
