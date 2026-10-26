import {
  analizarFormula,
  crearEjecutorDerivaciones,
  identificadoresDe,
  trasladarDerivacion,
} from '../../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import { VERSION_RESPUESTA_LABORATORIO_IA } from '../../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { decimalDesde, REDONDEO_ECONOMICO } from '../../src/utils/decimalCompras.js'

// Laboratorio IA — Experimento 2 (AISLADO): reutilización de las fórmulas que la IA declaró (contrato INTEGRAL_3)
// en una factura de ORIGEN para interpretar otra factura de DESTINO del mismo formato, sin consultar a OpenAI y
// sin matching de artículos. Puro y en memoria: no lee archivos, no usa base de datos ni red, no modifica sus
// entradas y no aprende nada.
//  - Del origen se toman sólo las derivaciones (fórmula, operandos y referencias) y, para validarlas, su OCR y
//    los valores declarados; esos valores nunca son operandos en el destino.
//  - Del destino se toma sólo el OCR (observadoEnDocumento): ni respuesta IA, ni matching, ni maestro SES.
//  - Las fórmulas no se escriben acá: se agrupan las del origen en plantillas y se elige una por valor según
//    rasgos documentales simples del renglón (cantidad entera o no, bonificación presente o no, presentación
//    impresa reconocida). La matemática la ejecuta el ejecutor de derivaciones (gramática mínima, Decimal).
//  - Los resultados son documentales o físicos (bultos, unidades por bulto, cantidad física, costo por unidad
//    física, neto): sin matching no son la unidad de stock, el pack ni el costo SES confirmados.

export const VERSION_REUTILIZACION_FORMULAS = 'LABORATORIO_IA_REUTILIZACION_FORMULAS_1'

// Categoría de cada valor del destino.
//  - REPRODUCIDO_DESDE_EVIDENCIA: lectura documental del destino, sin supuestos.
//  - CALCULADO_CON_REGLA_HEREDADA: fórmula del origen aplicada con condiciones verificadas; puede heredar la
//    interpretación de una presentación respaldada en el origen (p. ej. X6 = seis unidades).
//  - CALCULADO_CONDICIONAL: depende de una hipótesis no confirmada (presentación no reconocida, constante IA).
//  - NO_DETERMINABLE: ninguna regla del origen puede aplicarse con seguridad.
export const CATEGORIAS_REUTILIZACION = Object.freeze(['REPRODUCIDO_DESDE_EVIDENCIA', 'CALCULADO_CON_REGLA_HEREDADA', 'CALCULADO_CONDICIONAL', 'NO_DETERMINABLE'])
const ACEPTACION = Object.freeze({
  REPRODUCIDO_DESDE_EVIDENCIA: 'ACEPTADA',
  CALCULADO_CON_REGLA_HEREDADA: 'ACEPTADA',
  CALCULADO_CONDICIONAL: 'CONDICIONAL',
  NO_DETERMINABLE: 'RECHAZADA',
})

// Denominación documental o física de cada componente del contrato (no son valores SES confirmados).
export const DENOMINACIONES = Object.freeze({
  cantidadDocumental: 'Cantidad documental',
  unidadesPorBulto: 'Unidades físicas por bulto',
  cantidadSes: 'Cantidad física propuesta',
  precioDocumental: 'Precio documental',
  descuento: 'Bonificación',
  precioCostoUnitarioSes: 'Costo neto por unidad física',
  netoLinea: 'Neto de línea',
  ivaAlicuota: 'Alícuota IVA del artículo',
  ivaImporte: 'IVA de línea',
  impuestoInterno: 'Impuesto interno documental',
  icl: 'ICL',
  idc: 'IDC',
})

const ORIGENES_CON_FUENTE = new Set(['COLUMNA_DOCUMENTAL', 'DESCRIPCION_DOCUMENTAL', 'VALOR_DERIVADO', 'CONSTANTE', 'APARICION_PIE', 'CONCEPTO_PIE'])
const PRESENTACION = 'unidadesPorBulto'
const MODO_REDONDEO = REDONDEO_ECONOMICO

const normalizarEtiqueta = (texto) => String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const digitos = (texto) => String(texto ?? '').replace(/\D/g, '')
const decimalONulo = (valor) => {
  if (valor == null || String(valor).trim() === '') return null
  try {
    return decimalDesde(String(valor).trim())
  } catch {
    return null
  }
}
const texto = (decimal) => (decimal == null ? null : decimal.toFixed())
const claveComponente = (componente, ordenDescuento) => (componente === 'descuento' ? `descuento ${ordenDescuento}` : componente)
const denominacion = (componente, ordenDescuento) => (componente === 'descuento' ? `${DENOMINACIONES.descuento} ${ordenDescuento}` : DENOMINACIONES[componente] ?? componente)

// ── A. Compatibilidad documental ──

const celda = (renglon, ordenColumna) => (renglon?.celdas ?? []).find((item) => item.ordenColumna === ordenColumna) ?? null
const derivacionesRenglones = (respuesta) => (respuesta?.renglones ?? []).flatMap((renglon) => (renglon.derivaciones ?? []).map((derivacion) => ({ numeroLinea: renglon.numeroLinea, derivacion })))

// Columnas del origen a las que remiten las derivaciones, con las magnitudes que la IA les atribuyó.
const columnasReferenciadas = (respuesta) => {
  const columnas = new Map()
  for (const { derivacion } of derivacionesRenglones(respuesta)) {
    for (const operando of derivacion.operandos ?? []) {
      const orden = operando.referencia?.ordenColumna
      if (orden == null || !['COLUMNA_DOCUMENTAL', 'DESCRIPCION_DOCUMENTAL'].includes(operando.origen)) continue
      const actual = columnas.get(orden) ?? { ordenColumna: orden, origenes: new Set(), magnitudes: new Map() }
      actual.origenes.add(operando.origen)
      if (operando.origen === 'COLUMNA_DOCUMENTAL') actual.magnitudes.set(operando.magnitud, (actual.magnitudes.get(operando.magnitud) ?? 0) + 1)
      columnas.set(orden, actual)
    }
  }
  return columnas
}

export const evaluarCompatibilidad = ({ observadoOrigen, observadoDestino, respuestaOrigen }) => {
  const condiciones = []
  const agregar = (clave, fundamental, cumple, detalle) => condiciones.push({ clave, fundamental, resultado: cumple ? 'CUMPLE' : 'NO_CUMPLE', detalle })
  const informar = (clave, detalle) => condiciones.push({ clave, fundamental: false, resultado: 'INFORMATIVA', detalle })
  const co = observadoOrigen?.comprobante ?? {}
  const cd = observadoDestino?.comprobante ?? {}

  const cuitOrigen = digitos(co.proveedorImpreso?.cuit)
  agregar('CUIT_PROVEEDOR', true, cuitOrigen !== '' && cuitOrigen === digitos(cd.proveedorImpreso?.cuit),
    `origen ${co.proveedorImpreso?.cuit ?? '—'} · destino ${cd.proveedorImpreso?.cuit ?? '—'}`)
  agregar('TIPO_COMPROBANTE', true, co.tipo != null && co.tipo === cd.tipo && co.letra === cd.letra, `origen ${co.tipo ?? '—'} ${co.letra ?? ''} · destino ${cd.tipo ?? '—'} ${cd.letra ?? ''}`)
  agregar('PUNTO_DE_VENTA', true, co.puntoVenta != null && co.puntoVenta === cd.puntoVenta, `origen ${co.puntoVenta ?? '—'} · destino ${cd.puntoVenta ?? '—'}`)
  agregar('MONEDA', true, (co.moneda ?? null) === (cd.moneda ?? null), `origen ${co.moneda ?? 'no impresa'} · destino ${cd.moneda ?? 'no impresa'}`)
  if (co.numero != null && co.numero === cd.numero && co.puntoVenta === cd.puntoVenta) {
    agregar('DOCUMENTO_DISTINTO', true, false, 'origen y destino son el mismo comprobante')
  }

  // Columnas: se reasocian por encabezado impreso (no por posición) y deben conservar su carácter económico.
  const columnasDestino = observadoDestino?.columnas ?? []
  const columnasOrigen = new Map((observadoOrigen?.columnas ?? []).map((columna) => [columna.ordenColumna, columna]))
  const mapaColumnas = new Map()
  const referenciadas = columnasReferenciadas(respuestaOrigen)
  for (const { ordenColumna, origenes, magnitudes } of [...referenciadas.values()].sort((a, b) => a.ordenColumna - b.ordenColumna)) {
    const columna = columnasOrigen.get(ordenColumna)
    const etiqueta = normalizarEtiqueta(`${columna?.encabezadoGrupoImpreso ?? ''}|${columna?.encabezadoImpreso ?? ''}`)
    const candidatas = columnasDestino.filter((item) => normalizarEtiqueta(`${item.encabezadoGrupoImpreso ?? ''}|${item.encabezadoImpreso ?? ''}`) === etiqueta)
    const unica = columna != null && candidatas.length === 1 && candidatas[0].columnaEconomica === columna.columnaEconomica
    if (unica) mapaColumnas.set(ordenColumna, candidatas[0].ordenColumna)
    agregar(`COLUMNA ${columna?.encabezadoImpreso ?? ordenColumna}`, true, unica, unica
      ? `columna ${ordenColumna} del origen → columna ${candidatas[0].ordenColumna} del destino${candidatas[0].ordenColumna === ordenColumna ? '' : ' (reasociada)'}; ${columna.columnaEconomica ? 'económica' : 'no económica'} en ambos`
      : `${candidatas.length === 0 ? 'no figura' : candidatas.length > 1 ? 'figura más de una vez' : 'cambia su carácter económico'} en el destino`)
    if (origenes.has('COLUMNA_DOCUMENTAL')) {
      // La semántica de la columna sólo se hereda si la IA le atribuyó una única magnitud en todo el origen.
      const lista = [...magnitudes].map(([magnitud, cantidad]) => `${magnitud} (${cantidad})`).join(', ')
      agregar(`MAGNITUD ${columna?.encabezadoImpreso ?? ordenColumna}`, true, magnitudes.size === 1, `en el origen: ${lista}`)
      const noNumericos = (observadoDestino?.renglones ?? [])
        .filter((renglon) => {
          const item = celda(renglon, mapaColumnas.get(ordenColumna))
          return item?.valorImpreso != null && String(item.valorImpreso).trim() !== '' && decimalONulo(item.valorNumerico) == null
        })
        .map(({ numeroLinea }) => numeroLinea)
      agregar(`VALORES ${columna?.encabezadoImpreso ?? ordenColumna}`, false, noNumericos.length === 0,
        noNumericos.length === 0 ? 'todas las celdas impresas del destino tienen valor numérico' : `sin valor numérico en los renglones ${noNumericos.join(', ')}`)
    }
  }
  const sinDerivacion = (observadoOrigen?.columnas ?? []).filter(({ ordenColumna }) => !referenciadas.has(ordenColumna))
  if (sinDerivacion.length > 0) {
    informar('COLUMNAS SIN DERIVACION', `${sinDerivacion.map(({ encabezadoImpreso }) => encabezadoImpreso).join(', ')}: ninguna derivación del origen las usa; no se interpretan en el destino`)
  }
  const iguales = (observadoOrigen?.columnas ?? []).length === columnasDestino.length
    && columnasDestino.every((item, indice) => normalizarEtiqueta(item.encabezadoImpreso) === normalizarEtiqueta(observadoOrigen.columnas[indice]?.encabezadoImpreso))
  informar('ORDEN DE COLUMNAS', iguales ? 'mismas columnas en el mismo orden' : 'las columnas difieren en cantidad u orden; se reasocian por encabezado')

  // Pie: apariciones y conceptos se reasocian por etiqueta impresa.
  const aparicionesOrigen = observadoOrigen?.pie?.apariciones ?? []
  const aparicionesDestino = observadoDestino?.pie?.apariciones ?? []
  const secuencia = (apariciones) => apariciones.map(({ etiquetaImpresa }) => normalizarEtiqueta(etiquetaImpresa)).join('|')
  agregar('ESTRUCTURA DEL PIE', false, secuencia(aparicionesOrigen) === secuencia(aparicionesDestino),
    `origen: ${aparicionesOrigen.map(({ etiquetaImpresa }) => etiquetaImpresa).join(' · ')} — destino: ${aparicionesDestino.map(({ etiquetaImpresa }) => etiquetaImpresa).join(' · ')}`)
  const mapaApariciones = new Map()
  for (const aparicion of aparicionesOrigen) {
    const candidatas = aparicionesDestino.filter(({ etiquetaImpresa }) => normalizarEtiqueta(etiquetaImpresa) === normalizarEtiqueta(aparicion.etiquetaImpresa))
    if (candidatas.length === 1) mapaApariciones.set(aparicion.orden, candidatas[0].orden)
  }
  const etiquetaConcepto = (concepto) => normalizarEtiqueta(`${concepto.codigoImpreso ?? ''}${concepto.descripcionImpresa ?? ''}`)
  const conceptosDestino = observadoDestino?.pie?.conceptos ?? []
  const mapaConceptos = new Map()
  for (const concepto of observadoOrigen?.pie?.conceptos ?? []) {
    const candidatos = conceptosDestino.filter((item) => etiquetaConcepto(item) === etiquetaConcepto(concepto))
    if (candidatos.length === 1) mapaConceptos.set(concepto.claveConcepto, candidatos[0].claveConcepto)
  }
  const conceptosOrigen = observadoOrigen?.pie?.conceptos ?? []
  agregar('CONCEPTOS DEL PIE', false, mapaConceptos.size === conceptosOrigen.length && conceptosDestino.length === conceptosOrigen.length,
    `${mapaConceptos.size} de ${conceptosOrigen.length} conceptos del origen reasociados por etiqueta; el destino tiene ${conceptosDestino.length}`)

  const fallidas = condiciones.filter(({ fundamental, resultado }) => fundamental && resultado === 'NO_CUMPLE')
  return {
    compatible: fallidas.length === 0,
    motivo: fallidas.length === 0 ? null : fallidas.map(({ clave, detalle }) => `${clave}: ${detalle}`).join('; '),
    condiciones,
    mapaColumnas,
    mapaApariciones,
    mapaConceptos,
  }
}

// ── Presentaciones respaldadas por el origen ──
// Una presentación (texto impreso de la descripción del que la IA tomó las unidades por bulto, como «X6» o
// «4X6») queda respaldada sólo si la IA usó literalmente sus números, en orden. En el destino los números se
// vuelven a leer del texto destino; nunca se copian los del origen.

const forma = (token) => token.replace(/\d+/g, '#')
const numerosDe = (token) => token.match(/\d+/g) ?? []

export const presentacionesRespaldadas = (respuestaOrigen) => {
  const respaldo = new Map()
  for (const { numeroLinea, derivacion } of derivacionesRenglones(respuestaOrigen)) {
    if (derivacion.componente !== PRESENTACION) continue
    const operandos = (derivacion.operandos ?? []).filter(({ origen }) => origen === 'DESCRIPCION_DOCUMENTAL')
    const tokens = new Set(operandos.map(({ referencia }) => String(referencia?.textoImpreso ?? '').trim().toUpperCase()))
    if (operandos.length === 0 || tokens.size !== 1) continue
    const [token] = tokens
    const numeros = numerosDe(token)
    const literal = !/\s/.test(token) && numeros.length === operandos.length
      && operandos.every((operando, indice) => decimalONulo(operando.valor)?.equals(decimalDesde(numeros[indice])) === true)
    if (!literal) continue
    const actual = respaldo.get(token) ?? { token, forma: forma(token), numeros, lineas: [] }
    actual.lineas.push(numeroLinea)
    respaldo.set(token, actual)
  }
  return [...respaldo.values()]
}

const escapar = (valor) => valor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Un token que empieza con letra puede venir pegado a una palabra (PETX6); uno que empieza con dígito, no.
const coincide = (palabra, token) => {
  if (palabra === token) return { adherida: false }
  if (/^[A-Z]/.test(token) && palabra.endsWith(token) && /[A-Z]$/.test(palabra.slice(0, -token.length))) return { adherida: true }
  return null
}

export const reconocerPresentacion = (descripcion, respaldadas) => {
  const palabras = String(descripcion ?? '').toUpperCase().split(/\s+/).filter(Boolean)
  const formas = [...new Set(respaldadas.map((item) => item.forma))]
  const encontradas = []
  const sinRespaldo = []
  for (const palabra of palabras) {
    for (const item of respaldadas) {
      const resultado = coincide(palabra, item.token)
      if (resultado) encontradas.push({ ...item, palabra, ...resultado })
    }
    for (const formaToken of formas) {
      // Palabra con la forma de una presentación respaldada pero con otros números (p. ej. X24).
      const nucleo = palabra.match(new RegExp(`${/^[A-Z]/.test(formaToken) ? '' : '^'}${escapar(formaToken).replace(/#/g, '\\d+')}$`))?.[0]
      if (nucleo == null) continue
      const prefijo = palabra.slice(0, -nucleo.length)
      if ((prefijo === '' || /[A-Z]$/.test(prefijo)) && !respaldadas.some(({ token }) => token === nucleo)) sinRespaldo.push(nucleo)
    }
  }
  const distintas = [...new Map(encontradas.map((item) => [item.token, item])).values()]
  if (distintas.length === 1 && sinRespaldo.length === 0) {
    const [item] = distintas
    return { estado: 'RECONOCIDA', token: item.token, forma: item.forma, numeros: numerosDe(item.token), palabra: item.palabra, adherida: item.adherida, lineasOrigen: item.lineas }
  }
  if (distintas.length + new Set(sinRespaldo).size > 1) {
    return { estado: 'AMBIGUA', tokens: [...distintas.map(({ token }) => token), ...new Set(sinRespaldo)] }
  }
  if (sinRespaldo.length > 0) return { estado: 'NO_RESPALDADA', tokens: [...new Set(sinRespaldo)] }
  // Hipótesis: una palabra cuyos números son los de una presentación respaldada, sin su forma (PET6 ~ X6).
  const hipotesis = respaldadas
    .flatMap((item) => palabras
      .filter((palabra) => /\d/.test(palabra) && /[A-Z]/.test(palabra) && numerosDe(palabra).join('|') === item.numeros.join('|'))
      .map((palabra) => ({ token: item.token, palabra })))
  return { estado: 'NO_RECONOCIDA', hipotesis }
}

// ── Rasgos documentales del renglón ──

const columnaDe = (respuesta, componente, origen) => {
  const ordenes = new Set(derivacionesRenglones(respuesta)
    .filter(({ derivacion }) => derivacion.componente === componente)
    .flatMap(({ derivacion }) => derivacion.operandos ?? [])
    .filter((operando) => operando.origen === origen && operando.referencia?.ordenColumna != null)
    .map(({ referencia }) => referencia.ordenColumna))
  return ordenes.size === 1 ? [...ordenes][0] : null
}

// Columnas del origen que deciden los rasgos (las que usan las derivaciones de cantidad, bonificación y presentación).
const columnasDeRasgos = (respuestaOrigen) => ({
  cantidad: columnaDe(respuestaOrigen, 'cantidadDocumental', 'COLUMNA_DOCUMENTAL'),
  descuento: columnaDe(respuestaOrigen, 'descuento', 'COLUMNA_DOCUMENTAL'),
  descripcion: columnaDe(respuestaOrigen, PRESENTACION, 'DESCRIPCION_DOCUMENTAL'),
})

export const rasgosRenglon = (renglon, columnas, respaldadas) => {
  const cantidad = decimalONulo(celda(renglon, columnas.cantidad)?.valorNumerico)
  const descuento = columnas.descuento == null ? null : decimalONulo(celda(renglon, columnas.descuento)?.valorNumerico)
  const descripcion = celda(renglon, columnas.descripcion)?.valorImpreso ?? renglon?.descripcionImpresa
  const presentacion = reconocerPresentacion(descripcion, respaldadas)
  return {
    cantidad: cantidad == null ? 'SIN_VALOR' : cantidad.isInteger() ? 'ENTERA' : 'FRACCIONARIA',
    cantidadImpresa: celda(renglon, columnas.cantidad)?.valorImpreso ?? null,
    descuento: descuento == null ? 'SIN_DESCUENTO' : 'CON_DESCUENTO',
    descripcion,
    presentacion,
  }
}
const claveRasgos = ({ cantidad, descuento }, formaPresentacion) => `${cantidad}|${descuento}|${formaPresentacion}`

// ── Plantillas: derivaciones del origen agrupadas por fórmula y forma de sus referencias ──

const serializar = (nodo) => {
  if (nodo.tipo === 'identificador') return nodo.nombre
  if (nodo.tipo === 'binaria') return `(${serializar(nodo.izquierda)} ${nodo.operador} ${serializar(nodo.derecha)})`
  return `redondear(${serializar(nodo.valor)}, ${nodo.escala.tipo === 'entero' ? nodo.escala.valor : nodo.escala.nombre})`
}
const redondeaAlFinal = (formula) => {
  try {
    return analizarFormula(formula).tipo === 'redondear'
  } catch {
    return false
  }
}
const escalaRaiz = (arbol, operandos) => {
  if (arbol.tipo !== 'redondear') return null
  if (arbol.escala.tipo === 'entero') return arbol.escala.valor
  const valor = decimalONulo(operandos.find(({ identificador }) => identificador === arbol.escala.nombre)?.valor)
  return valor?.isInteger() ? valor.toNumber() : null
}
const formaReferencia = (operando) => {
  const ref = operando.referencia ?? {}
  switch (operando.origen) {
    case 'COLUMNA_DOCUMENTAL': return `columna ${ref.ordenColumna}`
    case 'DESCRIPCION_DOCUMENTAL': return `descripción ${ref.ordenColumna ?? ''}`
    case 'VALOR_DERIVADO': return ref.claveConcepto != null ? `concepto ${ref.claveConcepto}` : claveComponente(ref.componente, ref.ordenDescuento)
    case 'CONSTANTE': return `= ${operando.valor}`
    case 'DATO_MAESTRO_SES': return `maestro ${ref.campoMaestro}`
    case 'APARICION_PIE': return `aparición ${ref.ordenAparicion}`
    case 'CONCEPTO_PIE': return `concepto ${ref.claveConcepto}`
    default: return operando.origen
  }
}

// Escala de redondeo que el origen usa para un componente: se hereda como convención si es una sola y todos los
// valores declarados del componente en el origen tienen a lo sumo esos decimales.
export const convencionesDeRedondeo = (respuestaOrigen) => {
  const escalas = new Map()
  for (const { derivacion } of derivacionesRenglones(respuestaOrigen)) {
    let arbol
    try {
      arbol = analizarFormula(derivacion.formula)
    } catch {
      continue
    }
    const escala = escalaRaiz(arbol, derivacion.operandos ?? [])
    if (escala == null) continue
    escalas.set(derivacion.componente, new Set([...(escalas.get(derivacion.componente) ?? []), escala]))
  }
  const convenciones = new Map()
  for (const [componente, conjunto] of escalas) {
    if (componente === 'descuento' || conjunto.size !== 1) continue
    const [escala] = conjunto
    const declarados = (respuestaOrigen.renglones ?? []).map((renglon) => renglon[componente]?.valor).filter((valor) => decimalONulo(valor) != null)
    if (declarados.every((valor) => decimalDesde(String(valor)).decimalPlaces() <= escala)) convenciones.set(componente, escala)
  }
  return convenciones
}

const motivoIntrinseco = (derivacion, numeroLinea, respaldadas) => {
  if (derivacion.tipo === 'NO_DETERMINADA') return { codigo: 'SIN_FORMULA', mensaje: 'la IA no declaró una fórmula' }
  for (const operando of derivacion.operandos ?? []) {
    if (operando.origen === 'DATO_MAESTRO_SES') return { codigo: 'REQUIERE_MATCHING', mensaje: `usa el dato maestro «${operando.referencia?.campoMaestro}», que sin matching no existe en el destino` }
    if (!ORIGENES_CON_FUENTE.has(operando.origen)) return { codigo: 'SIN_FUENTE_EN_DESTINO', mensaje: `el operando «${operando.identificador}» (origen ${operando.origen}) sólo tiene el valor que declaró la IA` }
    const linea = operando.referencia?.numeroLinea
    if (linea != null && linea !== numeroLinea) return { codigo: 'REMITE_A_OTRO_RENGLON', mensaje: `el operando «${operando.identificador}» remite al renglón ${linea}` }
  }
  if (derivacion.componente === PRESENTACION && (derivacion.operandos ?? []).some(({ origen }) => origen === 'DESCRIPCION_DOCUMENTAL')) {
    const token = String(derivacion.operandos.find(({ origen }) => origen === 'DESCRIPCION_DOCUMENTAL').referencia?.textoImpreso ?? '').trim().toUpperCase()
    if (!respaldadas.some((item) => item.token === token)) return { codigo: 'PRESENTACION_NO_LITERAL', mensaje: `la IA no leyó literalmente los números de «${token}»` }
  }
  return null
}

export const extraerPlantillas = ({ respuestaOrigen, respaldadas, convenciones }) => {
  const plantillas = new Map()
  for (const { numeroLinea, derivacion } of derivacionesRenglones(respuestaOrigen)) {
    let arbol = null
    try {
      arbol = analizarFormula(derivacion.formula)
    } catch {
      arbol = null
    }
    const convencion = convenciones.get(derivacion.componente) ?? null
    // Con convención de redondeo, las variantes con y sin redondear(…, escala) final son la misma regla.
    const interior = arbol?.tipo === 'redondear' && convencion != null && escalaRaiz(arbol, derivacion.operandos ?? []) === convencion ? arbol.valor : arbol
    const usados = interior == null ? new Set() : identificadoresDe(interior).todos
    const operandos = (derivacion.operandos ?? []).filter(({ identificador }) => usados.has(identificador))
      .map((operando) => `${operando.identificador}: ${operando.origen} ${operando.magnitud} [${formaReferencia(operando)}]`).sort()
    const firma = `${claveComponente(derivacion.componente, derivacion.ordenDescuento)} = ${interior == null ? `«${derivacion.formula}»` : serializar(interior)} ; ${operandos.join(' ; ')}`
    const actual = plantillas.get(firma) ?? {
      id: null,
      componente: derivacion.componente,
      ordenDescuento: derivacion.componente === 'descuento' ? derivacion.ordenDescuento : null,
      firma,
      convencionRedondeo: interior !== arbol || arbol?.tipo !== 'redondear' ? convencion : null,
      ejemplos: [],
      lineasOrigen: [],
      motivoRechazo: null,
    }
    actual.ejemplos.push({ numeroLinea, derivacion })
    actual.lineasOrigen.push(numeroLinea)
    actual.motivoRechazo ??= motivoIntrinseco(derivacion, numeroLinea, respaldadas)
    plantillas.set(firma, actual)
  }
  const lista = [...plantillas.values()]
  lista.forEach((plantilla, indice) => {
    plantilla.id = `P${String(indice + 1).padStart(2, '0')}`
    // Ejemplo representativo: el que ya trae el redondeo de la convención, si hay; si no, el primero.
    const conRedondeo = plantilla.ejemplos.find(({ derivacion }) => redondeaAlFinal(derivacion.formula))
    const { numeroLinea, derivacion } = plantilla.convencionRedondeo != null && conRedondeo ? conRedondeo : plantilla.ejemplos[0]
    plantilla.ejemplo = { numeroLinea, derivacion }
    plantilla.formulaAplicada = plantilla.convencionRedondeo != null && !redondeaAlFinal(derivacion.formula)
      ? `redondear(${derivacion.formula}, ${plantilla.convencionRedondeo})`
      : derivacion.formula
    plantilla.formulasOrigen = [...new Set(plantilla.ejemplos.map(({ derivacion: item }) => item.formula))]
    plantilla.condicionesIa = [...new Map(plantilla.ejemplos.flatMap(({ derivacion: item }) => item.condiciones ?? [])
      .map((item) => [`${item.tipo}|${item.descripcion}`, item])).values()]
    plantilla.reutilizacionIa = [...new Set(plantilla.ejemplos.map(({ derivacion: item }) => item.reutilizacion))]
  })
  return lista
}

// Aplica una plantilla a un renglón (del destino, o del propio origen para validarla): misma fórmula y mismos
// identificadores; referencias al renglón y a las columnas reasociadas; los valores se vuelven a leer de las
// fuentes. Sólo las constantes conservan su valor; los números de la presentación salen del texto impreso
// del renglón (o de la hipótesis evaluada).
export const aplicarPlantilla = (plantilla, { numeroLinea, mapaColumnas, presentacion }) => {
  const { numeroLinea: lineaEjemplo, derivacion } = plantilla.ejemplo
  const trasladada = trasladarDerivacion(derivacion, { desde: lineaEjemplo, hacia: numeroLinea })
  let indicePresentacion = 0
  const operandos = trasladada.operandos.map((operando) => {
    const referencia = { ...operando.referencia }
    if (referencia.ordenColumna != null && ['COLUMNA_DOCUMENTAL', 'DESCRIPCION_DOCUMENTAL'].includes(operando.origen)) {
      referencia.ordenColumna = mapaColumnas.get(referencia.ordenColumna) ?? null
    }
    if (operando.origen === 'CONSTANTE') return { ...operando, referencia }
    if (operando.origen === 'DESCRIPCION_DOCUMENTAL') {
      const numero = presentacion?.numeros?.[indicePresentacion] ?? null
      indicePresentacion += 1
      return { ...operando, referencia: { ...referencia, textoImpreso: presentacion?.textoImpreso ?? null }, valor: numero }
    }
    return { ...operando, referencia: { ...referencia, textoImpreso: null }, valor: null }
  })
  return { ...trasladada, formula: plantilla.formulaAplicada, operandos }
}

const objetivoRenglon = (numeroLinea, plantilla) => ({ numeroLinea, componente: plantilla.componente, ordenDescuento: plantilla.ordenDescuento })

// Cada plantilla se vuelve a ejecutar en sus renglones del origen (con la convención de redondeo y la lectura
// de la presentación de este experimento) y debe reproducir el valor declarado allí.
export const validarPlantillasEnOrigen = ({ plantillas, entradaOrigen, respuestaOrigen, columnas, respaldadas }) => {
  const ejecutor = crearEjecutorDerivaciones({ entrada: entradaOrigen, respuesta: respuestaOrigen })
  const identidad = new Map((entradaOrigen.observadoEnDocumento?.columnas ?? []).map(({ ordenColumna }) => [ordenColumna, ordenColumna]))
  const renglones = new Map((entradaOrigen.observadoEnDocumento?.renglones ?? []).map((renglon) => [renglon.numeroLinea, renglon]))
  for (const plantilla of plantillas) {
    plantilla.validacion = []
    if (plantilla.motivoRechazo != null && plantilla.motivoRechazo.codigo !== 'REQUIERE_MATCHING') continue
    for (const numeroLinea of plantilla.lineasOrigen) {
      const rasgos = rasgosRenglon(renglones.get(numeroLinea), columnas, respaldadas)
      const presentacion = rasgos.presentacion.estado === 'RECONOCIDA' ? { numeros: rasgos.presentacion.numeros, textoImpreso: rasgos.presentacion.token } : null
      const resultado = ejecutor.ejecutarDerivacion(aplicarPlantilla(plantilla, { numeroLinea, mapaColumnas: identidad, presentacion }), objetivoRenglon(numeroLinea, plantilla))
      plantilla.validacion.push({ numeroLinea, estado: resultado.estado, resultado: resultado.comparacion?.resultado ?? null, valor: resultado.valorReconstruido })
    }
    const fallida = plantilla.validacion.find(({ estado }) => !['REPRODUCIDO_DESDE_FUENTE', 'REPRODUCIDO_CON_SUPUESTOS'].includes(estado))
    if (fallida && plantilla.motivoRechazo == null) {
      plantilla.motivoRechazo = { codigo: 'NO_REPRODUCE_ORIGEN', mensaje: `en el renglón ${fallida.numeroLinea} del origen resulta ${fallida.estado}` }
    }
  }
  return plantillas
}

// ── Selección y ejecución en el destino ──

const respuestaSintetica = (numeroLinea, derivaciones) => ({
  version: VERSION_RESPUESTA_LABORATORIO_IA,
  renglones: [{ numeroLinea, derivaciones }],
  pie: { derivaciones: [], conceptos: [] },
})

// Plantillas que el origen usa, por componente, en los renglones con los mismos rasgos.
const seleccionarPorRasgos = ({ plantillas, rasgosOrigen, clave }) => {
  const similares = [...rasgosOrigen].filter(([, rasgos]) => rasgos.clave === clave).map(([numeroLinea]) => numeroLinea)
  const porComponente = new Map()
  for (const plantilla of plantillas) {
    if (!plantilla.lineasOrigen.some((linea) => similares.includes(linea))) continue
    const componente = claveComponente(plantilla.componente, plantilla.ordenDescuento)
    porComponente.set(componente, [...(porComponente.get(componente) ?? []), plantilla])
  }
  const seleccion = new Map()
  for (const [componente, candidatas] of porComponente) {
    const validas = candidatas.filter(({ motivoRechazo }) => motivoRechazo == null)
    if (validas.length === 1) seleccion.set(componente, { plantilla: validas[0], rechazadas: candidatas.filter((item) => item !== validas[0]) })
    else if (validas.length > 1) seleccion.set(componente, { plantilla: null, motivo: { codigo: 'CONFLICTO_DE_PLANTILLAS', mensaje: `renglones similares del origen usan ${validas.map(({ id }) => id).join(' y ')}` }, rechazadas: candidatas })
    else seleccion.set(componente, { plantilla: null, motivo: candidatas[0].motivoRechazo, rechazadas: candidatas })
  }
  return { similares, seleccion }
}

const ejecutarSeleccion = ({ numeroLinea, seleccion, entradaDestino, mapaColumnas, presentacion }) => {
  const derivaciones = [...seleccion.values()].filter(({ plantilla }) => plantilla != null)
    .map(({ plantilla }) => aplicarPlantilla(plantilla, { numeroLinea, mapaColumnas, presentacion }))
  const ejecutor = crearEjecutorDerivaciones({ entrada: entradaDestino, respuesta: respuestaSintetica(numeroLinea, derivaciones), compararConDeclarado: false })
  const resultados = new Map()
  for (const [componente, { plantilla, motivo, rechazadas }] of seleccion) {
    if (plantilla == null) {
      resultados.set(componente, { plantilla: null, motivo, rechazadas, resultado: null })
      continue
    }
    resultados.set(componente, { plantilla, rechazadas, resultado: ejecutor.ejecutarObjetivo(objetivoRenglon(numeroLinea, plantilla)) })
  }
  return resultados
}

const dependeDePresentacion = (resultado) => (resultado?.supuestos ?? []).some(({ en }) => en.endsWith(`: ${PRESENTACION}`))
const categoriaDe = (resultado) => {
  if (resultado == null || resultado.estado === 'NO_REPRODUCIBLE') return 'NO_DETERMINABLE'
  if (resultado.supuestos.some(({ procedencia }) => procedencia !== 'INTERPRETADO_DE_TEXTO')) return 'CALCULADO_CONDICIONAL'
  return resultado.supuestos.length === 0 ? 'REPRODUCIDO_DESDE_EVIDENCIA' : 'CALCULADO_CON_REGLA_HEREDADA'
}

const valorDestino = ({ componente, plantilla, resultado, motivo, rechazadas }, extra = {}) => {
  const categoria = extra.categoria ?? categoriaDe(resultado)
  return {
    componente,
    denominacion: plantilla ? denominacion(plantilla.componente, plantilla.ordenDescuento) : denominacion(...componente.split(' ')),
    plantilla: plantilla?.id ?? null,
    formula: plantilla?.formulaAplicada ?? null,
    origen: plantilla ? { lineas: plantilla.lineasOrigen, formulas: plantilla.formulasOrigen } : null,
    operandos: (resultado?.operandos ?? []).filter(({ usado }) => usado).map(({ identificador, procedencia, fuente, valorUsado, error, nota }) => ({ identificador, procedencia, fuente, valorUsado, error, nota })),
    valor: categoria === 'NO_DETERMINABLE' ? null : resultado?.valorReconstruido ?? null,
    categoria,
    aceptacion: ACEPTACION[categoria],
    supuestos: resultado?.supuestos ?? [],
    condicionesIa: plantilla?.condicionesIa ?? [],
    motivo: motivo ?? (resultado?.errores?.length ? { codigo: resultado.errores[0].codigo, mensaje: resultado.errores.map(({ mensaje }) => mensaje).join('; ') } : null),
    rechazadas: (rechazadas ?? []).map(({ id, motivoRechazo }) => ({ id, motivo: motivoRechazo })),
    ...extra,
  }
}

export const interpretarRenglonDestino = ({ renglon, rasgos, plantillas, rasgosOrigen, respaldadas, entradaDestino, mapaColumnas }) => {
  const { presentacion } = rasgos
  const condicionesSes = [
    `cantidad ${rasgos.cantidadImpresa ?? '—'}: ${rasgos.cantidad === 'ENTERA' ? 'entera (bultos completos)' : rasgos.cantidad === 'FRACCIONARIA' ? 'no entera (posibles unidades sueltas)' : 'sin valor'}`,
    rasgos.descuento === 'CON_DESCUENTO' ? 'con bonificación impresa' : 'sin bonificación impresa',
  ]
  if (presentacion.estado === 'RECONOCIDA') {
    condicionesSes.push(`presentación «${presentacion.token}» respaldada por los renglones ${presentacion.lineasOrigen.join(', ')} del origen${presentacion.adherida ? `, leída al final de «${presentacion.palabra}»` : ''}`)
    const { similares, seleccion } = seleccionarPorRasgos({ plantillas, rasgosOrigen, clave: claveRasgos(rasgos, presentacion.forma) })
    if (similares.length > 0) {
      const resultados = ejecutarSeleccion({ numeroLinea: renglon.numeroLinea, seleccion, entradaDestino, mapaColumnas, presentacion: { numeros: presentacion.numeros, textoImpreso: presentacion.token } })
      return {
        numeroLinea: renglon.numeroLinea, rasgos, condicionesSes, similares, hipotesis: [],
        valores: [...resultados].map(([componente, item]) => valorDestino({ componente, ...item })),
      }
    }
    condicionesSes.push('ningún renglón del origen tiene estos mismos rasgos')
  } else {
    condicionesSes.push(presentacion.estado === 'NO_RECONOCIDA'
      ? `presentación no reconocida en «${rasgos.descripcion}»${presentacion.hipotesis.length ? ` (posible ${presentacion.hipotesis.map(({ token, palabra }) => `${token} en «${palabra}»`).join(', ')}, no confirmada)` : ''}`
      : `presentación ${presentacion.estado === 'AMBIGUA' ? 'ambigua' : 'sin respaldo en el origen'}: ${presentacion.tokens.join(', ')}`)
  }

  // Sin presentación utilizable: se evalúa cada presentación respaldada como hipótesis. Un valor que da lo mismo
  // con todas no depende de la presentación; los demás quedan condicionales (hipótesis textual) o pendientes.
  const evaluaciones = respaldadas.map((item) => {
    const { similares, seleccion } = seleccionarPorRasgos({ plantillas, rasgosOrigen, clave: claveRasgos(rasgos, item.forma) })
    if (similares.length === 0) return null
    const resultados = ejecutarSeleccion({ numeroLinea: renglon.numeroLinea, seleccion, entradaDestino, mapaColumnas, presentacion: { numeros: item.numeros, textoImpreso: rasgos.descripcion } })
    return { token: item.token, similares, resultados }
  }).filter(Boolean)
  const principal = presentacion.estado === 'NO_RECONOCIDA'
    ? evaluaciones.find(({ token }) => presentacion.hipotesis.some((item) => item.token === token)) ?? null
    : null
  const componentes = [...new Set(evaluaciones.flatMap(({ resultados }) => [...resultados.keys()]))]
  const valores = componentes.map((componente) => {
    const porHipotesis = evaluaciones.map(({ token, resultados }) => ({ token, item: resultados.get(componente) })).filter(({ item }) => item != null)
    const base = principal?.resultados.get(componente) ?? porHipotesis[0].item
    const calculados = porHipotesis.filter(({ item }) => item.resultado != null && item.resultado.estado !== 'NO_REPRODUCIBLE')
    const valoresDistintos = new Set(calculados.map(({ item }) => decimalDesde(item.resultado.valorReconstruido).toFixed()))
    const hipotesis = porHipotesis.map(({ token, item }) => ({ token, valor: item.resultado?.valorReconstruido ?? null }))
    // Rechazado con cualquier presentación (p. ej. requiere matching): se informa su propio motivo.
    if (calculados.length === 0) return valorDestino({ componente, ...base })
    const completo = calculados.length === porHipotesis.length && porHipotesis.length === evaluaciones.length
    if (completo && valoresDistintos.size === 1 && !dependeDePresentacion(base.resultado)) return valorDestino({ componente, ...base })
    if (completo && valoresDistintos.size === 1 && evaluaciones.length >= 2) {
      return valorDestino({ componente, ...base }, {
        categoria: 'CALCULADO_CON_REGLA_HEREDADA',
        hipotesis,
        invariante: `no depende de la presentación: el mismo valor con ${evaluaciones.map(({ token }) => token).join(', ')}`,
      })
    }
    const conPrincipal = principal?.resultados.get(componente)
    if (conPrincipal?.resultado != null && conPrincipal.resultado.estado !== 'NO_REPRODUCIBLE') {
      return valorDestino({ componente, ...conPrincipal }, {
        categoria: 'CALCULADO_CONDICIONAL',
        hipotesis,
        condicional: `vale si «${presentacion.hipotesis.find(({ token }) => token === principal.token).palabra}» equivale a ${principal.token}, lo que el origen no respalda`,
      })
    }
    return valorDestino({ componente, ...base }, {
      categoria: 'NO_DETERMINABLE',
      hipotesis,
      motivo: { codigo: 'PRESENTACION_PENDIENTE', mensaje: 'depende de una presentación que el destino no permite reconocer' },
    })
  })
  if (evaluaciones.length === 0) condicionesSes.push('ninguna presentación respaldada tiene reglas para estos rasgos')
  return { numeroLinea: renglon.numeroLinea, rasgos, condicionesSes, similares: [], hipotesis: evaluaciones.map(({ token }) => token), principal: principal?.token ?? null, valores }
}

// Pie: cada derivación del origen se aplica al concepto reasociado por etiqueta.
const interpretarPie = ({ respuestaOrigen, entradaDestino, compatibilidad }) => {
  const derivaciones = []
  const valores = []
  for (const derivacion of respuestaOrigen.pie?.derivaciones ?? []) {
    const destino = compatibilidad.mapaConceptos.get(derivacion.claveConcepto)
    const operandos = (derivacion.operandos ?? []).map((operando) => {
      const referencia = { ...operando.referencia, textoImpreso: null }
      if (referencia.ordenAparicion != null) referencia.ordenAparicion = compatibilidad.mapaApariciones.get(referencia.ordenAparicion) ?? null
      if (referencia.claveConcepto != null) referencia.claveConcepto = compatibilidad.mapaConceptos.get(referencia.claveConcepto) ?? null
      return { ...operando, referencia, valor: operando.origen === 'CONSTANTE' ? operando.valor : null }
    })
    const intrinseco = (derivacion.operandos ?? []).find(({ origen }) => !ORIGENES_CON_FUENTE.has(origen))
    const aplicada = { ...derivacion, claveConcepto: destino, operandos }
    if (destino == null || intrinseco) {
      valores.push({ claveOrigen: derivacion.claveConcepto, claveDestino: destino ?? null, formula: derivacion.formula, valor: null, categoria: 'NO_DETERMINABLE', aceptacion: 'RECHAZADA', motivo: destino == null ? 'el concepto no figura en el destino' : 'operando sin fuente en el destino', operandos: [] })
      continue
    }
    derivaciones.push({ origen: derivacion.claveConcepto, aplicada })
  }
  const respuesta = { version: VERSION_RESPUESTA_LABORATORIO_IA, renglones: [], pie: { derivaciones: derivaciones.map(({ aplicada }) => aplicada), conceptos: [] } }
  const ejecutor = crearEjecutorDerivaciones({ entrada: entradaDestino, respuesta, compararConDeclarado: false })
  for (const { origen, aplicada } of derivaciones) {
    const resultado = ejecutor.ejecutarObjetivo({ claveConcepto: aplicada.claveConcepto })
    const categoria = categoriaDe(resultado)
    valores.push({
      claveOrigen: origen,
      claveDestino: aplicada.claveConcepto,
      formula: aplicada.formula,
      valor: resultado.valorReconstruido,
      categoria,
      aceptacion: ACEPTACION[categoria],
      motivo: resultado.errores[0]?.mensaje ?? null,
      operandos: resultado.operandos.filter(({ usado }) => usado).map(({ identificador, procedencia, fuente, valorUsado }) => ({ identificador, procedencia, fuente, valorUsado })),
      condicionesIa: aplicada.condiciones ?? [],
    })
  }
  return valores
}

// ── D. Conciliación contra los importes documentales del destino (sin alterarlos ni distribuir diferencias) ──

const suma = (valores) => valores.reduce((total, valor) => total.plus(decimalDesde(valor)), decimalDesde('0'))
const comparar = (calculado, documental, tolerancia = '0') => {
  if (calculado == null || decimalONulo(documental) == null) return { calculado: texto(calculado), documental: documental ?? null, diferencia: null, resultado: 'NO_COMPARABLE' }
  const diferencia = calculado.minus(decimalDesde(String(documental)))
  return {
    calculado: texto(calculado),
    documental: String(documental),
    diferencia: texto(diferencia),
    resultado: diferencia.isZero() ? 'EXACTA' : diferencia.abs().lessThanOrEqualTo(tolerancia) ? 'DIFERENCIA_DE_REDONDEO' : 'DIFERENCIA',
  }
}
// Tasa global implícita de un importe sobre una base, y si la tasa con un decimal la reproduce a centavos.
const tasaImplicita = (importe, base) => {
  const importeDecimal = decimalONulo(importe)
  const baseDecimal = decimalONulo(base)
  if (importeDecimal == null || baseDecimal == null || baseDecimal.isZero()) return null
  // DecimalCompras redondea con ROUND_HALF_UP por defecto.
  const tasa = importeDecimal.times(100).dividedBy(baseDecimal)
  const redondeada = tasa.toDecimalPlaces(1)
  const reproducido = baseDecimal.times(redondeada).dividedBy(100).toDecimalPlaces(2)
  return { tasa: tasa.toDecimalPlaces(6).toFixed(), tasaRedondeada: redondeada.toFixed(), reproducido: reproducido.toFixed(2), coincide: reproducido.equals(importeDecimal) }
}

const conciliar = ({ renglones, observadoDestino, respuestaOrigen, compatibilidad, columnasDestino }) => {
  const valor = (renglon, componente) => renglon.valores.find((item) => item.componente === componente)
  const pie = observadoDestino.pie ?? {}
  const netos = renglones.map((renglon) => valor(renglon, 'netoLinea'))
  const netosCompletos = netos.every((item) => item?.valor != null)
  const sumaNetos = netosCompletos ? suma(netos.map(({ valor: neto }) => neto)) : null
  const internos = renglones.map((renglon) => valor(renglon, 'impuestoInterno'))
  const sumaInternos = internos.every((item) => item?.valor != null) ? suma(internos.map(({ valor: importe }) => importe)) : null
  // Clasificación del origen de cada concepto del pie (heredada como hipótesis, verificada contra el destino).
  const conceptos = (respuestaOrigen.pie?.conceptos ?? []).map((concepto) => {
    const clave = compatibilidad.mapaConceptos.get(concepto.claveConcepto)
    const destino = (pie.conceptos ?? []).find(({ claveConcepto }) => claveConcepto === clave)
    return { claveOrigen: concepto.claveConcepto, claveDestino: clave ?? null, etiqueta: destino ? `${destino.codigoImpreso ?? ''} ${destino.descripcionImpresa ?? ''}`.trim() : null, importe: destino?.importe ?? null, clasificacion: concepto.clasificacion, tratamiento: concepto.tratamiento }
  })
  const internosPie = conceptos.filter(({ clasificacion, tratamiento }) => clasificacion === 'IMPUESTO_INTERNO' && tratamiento === 'DISTRIBUIDO_EN_RENGLONES')
  const percepciones = conceptos.filter(({ clasificacion }) => clasificacion === 'PERCEPCION')
  const subtotal = pie.totales?.netoGravado
  const tolerancia = decimalDesde('0.005').times(renglones.length)
  const sumaPercepciones = percepciones.every(({ importe }) => decimalONulo(importe) != null) ? suma(percepciones.map(({ importe }) => importe)) : null
  const sumaConceptos = (pie.conceptos ?? []).every(({ importe }) => decimalONulo(importe) != null) ? suma((pie.conceptos ?? []).map(({ importe }) => importe)) : null
  const cierrePie = [subtotal, pie.totales?.iva].every((item) => decimalONulo(item) != null) && sumaConceptos != null
    ? decimalDesde(subtotal).plus(sumaConceptos).plus(decimalDesde(pie.totales.iva))
    : null
  const cierreRenglones = sumaNetos != null && sumaInternos != null && sumaPercepciones != null && decimalONulo(pie.totales?.iva) != null
    ? sumaNetos.plus(sumaInternos).plus(decimalDesde(pie.totales.iva)).plus(sumaPercepciones)
    : null
  // Semántica heredada de la bonificación (importe total de línea): si fuera por bulto, los renglones con más de un
  // bulto tendrían d·(b−1) de bonificación adicional y el subtotal se alejaría en esa suma.
  const alternativa = renglones
    .filter((renglon) => renglon.rasgos.cantidad === 'ENTERA' && valor(renglon, 'descuento 1')?.valor != null && decimalONulo(valor(renglon, 'cantidadDocumental')?.valor)?.greaterThan(1))
    .map((renglon) => decimalDesde(valor(renglon, 'descuento 1').valor).times(decimalDesde(valor(renglon, 'cantidadDocumental').valor).minus(1)))
  return {
    subtotal: {
      ...comparar(sumaNetos, subtotal, tolerancia),
      tolerancia: tolerancia.toFixed(),
      detalle: netosCompletos ? null : 'algún neto no se pudo calcular',
      netosCondicionales: renglones.filter((renglon) => valor(renglon, 'netoLinea')?.categoria === 'CALCULADO_CONDICIONAL').map(({ numeroLinea }) => numeroLinea),
    },
    impuestosInternos: { ...comparar(sumaInternos, internosPie[0]?.importe ?? null), concepto: internosPie[0]?.etiqueta ?? null },
    iva: { documental: pie.totales?.iva ?? null, base: subtotal ?? null, ...tasaImplicita(pie.totales?.iva, subtotal) },
    percepciones: percepciones.map((item) => ({ ...item, ...(decimalONulo(item.importe)?.isZero() ? { tasa: '0', coincide: true, reproducido: '0.00' } : tasaImplicita(item.importe, subtotal)) })),
    totalPie: comparar(cierrePie, pie.totales?.total),
    totalDesdeRenglones: { ...comparar(cierreRenglones, pie.totales?.total, tolerancia), tolerancia: tolerancia.toFixed() },
    bonificacion: alternativa.length === 0
      ? { renglones: 0, desvioAlternativo: null }
      : { renglones: alternativa.length, desvioAlternativo: suma(alternativa.map((item) => item.toFixed())).toFixed(2) },
    columnasSinUso: columnasDestino,
  }
}

// ── Experimento completo ──

export const reutilizarFormulasLaboratorioIa = ({ origen, destino }) => {
  const respuestaOrigen = origen?.respuesta
  if (respuestaOrigen?.version !== VERSION_RESPUESTA_LABORATORIO_IA) {
    throw new Error(`La respuesta de origen usa el contrato ${respuestaOrigen?.version ?? '—'}: no tiene derivaciones`)
  }
  const observadoOrigen = origen.entrada?.observadoEnDocumento
  const observadoDestino = destino?.entrada?.observadoEnDocumento
  if (observadoOrigen == null || observadoDestino == null) throw new Error('Falta el OCR del origen o del destino')
  // Del destino sólo el OCR: sin matching ni maestro (aunque el archivo los traiga) y sin respuesta IA.
  const entradaDestino = { version: destino.entrada.version, observadoEnDocumento: observadoDestino, conocidoPorSes: { articulosPorRenglon: [] } }
  const descartado = {
    articulosAsociados: (destino.entrada.conocidoPorSes?.articulosPorRenglon ?? []).filter(({ articuloSesId }) => articuloSesId != null).length,
    respuestaIa: destino.respuesta != null,
  }

  const compatibilidad = evaluarCompatibilidad({ observadoOrigen, observadoDestino, respuestaOrigen })
  const base = { version: VERSION_REUTILIZACION_FORMULAS, descartado, compatibilidad }
  if (!compatibilidad.compatible) return { ...base, aplicado: false, plantillas: [], renglones: [], pie: [], conciliacion: null }

  const respaldadas = presentacionesRespaldadas(respuestaOrigen)
  const convenciones = convencionesDeRedondeo(respuestaOrigen)
  const columnas = columnasDeRasgos(respuestaOrigen)
  const plantillas = validarPlantillasEnOrigen({
    plantillas: extraerPlantillas({ respuestaOrigen, respaldadas, convenciones }),
    entradaOrigen: origen.entrada,
    respuestaOrigen,
    columnas,
    respaldadas,
  })
  const rasgosOrigen = new Map(observadoOrigen.renglones.map((renglon) => {
    const rasgos = rasgosRenglon(renglon, columnas, respaldadas)
    return [renglon.numeroLinea, { ...rasgos, clave: claveRasgos(rasgos, rasgos.presentacion.forma ?? rasgos.presentacion.estado) }]
  }))
  const columnasDestino = {
    cantidad: compatibilidad.mapaColumnas.get(columnas.cantidad) ?? null,
    descuento: compatibilidad.mapaColumnas.get(columnas.descuento) ?? null,
    descripcion: compatibilidad.mapaColumnas.get(columnas.descripcion) ?? null,
  }
  const orden = Object.keys(DENOMINACIONES)
  const posicion = (componente) => orden.indexOf(componente.split(' ')[0])
  const renglones = observadoDestino.renglones.map((renglon) => {
    const interpretado = interpretarRenglonDestino({
      renglon,
      rasgos: rasgosRenglon(renglon, columnasDestino, respaldadas),
      plantillas,
      rasgosOrigen,
      respaldadas,
      entradaDestino,
      mapaColumnas: compatibilidad.mapaColumnas,
    })
    return { ...interpretado, valores: interpretado.valores.sort((a, b) => posicion(a.componente) - posicion(b.componente)) }
  })
  const pie = interpretarPie({ respuestaOrigen, entradaDestino, compatibilidad })
  const sinUso = (observadoDestino.columnas ?? []).filter(({ ordenColumna }) => ![...compatibilidad.mapaColumnas.values()].includes(ordenColumna)).map(({ encabezadoImpreso }) => encabezadoImpreso)
  return {
    ...base,
    aplicado: true,
    redondeo: `Decimal con 40 dígitos significativos y ${MODO_REDONDEO}; convención heredada del origen: ${[...convenciones].map(([componente, escala]) => `${denominacion(componente)} a ${escala} decimales`).join(', ') || 'ninguna'}`,
    respaldadas,
    convenciones: Object.fromEntries(convenciones),
    columnasRasgos: columnas,
    plantillas,
    rasgosOrigen: Object.fromEntries([...rasgosOrigen].map(([linea, { clave }]) => [linea, clave])),
    renglones,
    pie,
    conciliacion: conciliar({ renglones, observadoDestino, respuestaOrigen, compatibilidad, columnasDestino: sinUso }),
  }
}

// ── Informe Markdown ──

const celdaMd = (valor) => String(valor ?? '—').replace(/\|/g, '\\|').replace(/\n/g, ' ')
const ETIQUETA_CATEGORIA = Object.freeze({
  REPRODUCIDO_DESDE_EVIDENCIA: 'Reproducido desde evidencia documental',
  CALCULADO_CON_REGLA_HEREDADA: 'Calculado con regla heredada y condiciones verificadas',
  CALCULADO_CONDICIONAL: 'Calculado condicionalmente',
  NO_DETERMINABLE: 'No determinable',
})
const procedenciaCorta = ({ identificador, procedencia, valorUsado, error }) => `${identificador}=${valorUsado ?? '?'} (${procedencia ?? error})`
const supuestoCorto = ({ identificador, en, procedencia }) => `${identificador}@${en.replace(/^renglón \d+: /, '')} ${procedencia}`
const motivoCorto = (motivo) => (motivo == null ? '' : `${motivo.codigo}: ${motivo.mensaje}`)

export const informeReutilizacionMarkdown = (resultado, meta = {}) => {
  const lineas = []
  const escribir = (...items) => lineas.push(...items)
  const { compatibilidad } = resultado
  escribir(
    '# Reutilización de fórmulas entre facturas — Laboratorio IA (experimento)',
    '',
    `- Origen: ${meta.origen ?? '—'}`,
    `- Destino: ${meta.destino ?? '—'}`,
    `- Experimento \`${resultado.version}\` · sin OpenAI · sin matching de artículos · en memoria`,
    `- Del destino se usa sólo el OCR. Descartado del archivo de destino: ${resultado.descartado.articulosAsociados} artículos asociados${resultado.descartado.respuestaIa ? ' y una respuesta IA' : ''}.`,
    '- Los valores son documentales o físicos: sin matching no son la unidad de stock, el pack de compra, la cantidad ni el costo SES confirmados.',
  )
  if (resultado.redondeo) escribir(`- Redondeo: ${resultado.redondeo}.`)
  escribir('', '## A. Compatibilidad documental', '', '| Condición | Fundamental | Resultado | Detalle |', '|---|---|---|---|',
    ...compatibilidad.condiciones.map(({ clave, fundamental, resultado: estado, detalle }) => `| ${celdaMd(clave)} | ${fundamental ? 'sí' : 'no'} | ${estado} | ${celdaMd(detalle)} |`))
  if (!resultado.aplicado) {
    escribir('', `**Formato incompatible: no se aplicó ninguna regla.** ${compatibilidad.motivo}`)
    if (meta.integridad) escribir('', meta.integridad)
    return `${lineas.join('\n')}\n`
  }
  escribir(
    '',
    'Pendientes (no verificables sin otra fuente):',
    '',
    '- Las condiciones que la IA escribió en el origen son texto libre: se informan, pero SES no las evalúa. En su lugar evalúa rasgos documentales del renglón (cantidad entera o no, bonificación impresa o no, presentación reconocida).',
    `- Columnas sin derivación en el origen (${celdaMd(resultado.conciliacion.columnasSinUso.join(', '))}): su semántica no se hereda.`,
    '- La alícuota de IVA por artículo, la unidad de stock y el pack del maestro requieren matching.',
  )

  escribir('', '## Reglas del origen', '',
    `Presentaciones respaldadas (la IA usó literalmente sus números): ${resultado.respaldadas.map(({ token, lineas: renglones }) => `«${token}» (renglones ${renglones.join(', ')})`).join(', ') || 'ninguna'}.`,
    '',
    'Cada plantilla agrupa las derivaciones del origen con la misma fórmula y la misma forma de referencias; se validó volviéndola a ejecutar en sus renglones del origen.',
    '',
    '| Plantilla | Valor | Fórmula aplicada | Fórmulas del origen | Renglones del origen | Validación en origen | Estado |',
    '|---|---|---|---|---|---|---|',
    ...resultado.plantillas.map((plantilla) => `| ${plantilla.id} | ${celdaMd(denominacion(plantilla.componente, plantilla.ordenDescuento))} | \`${celdaMd(plantilla.formulaAplicada)}\` | ${plantilla.formulasOrigen.map((formula) => `\`${celdaMd(formula)}\``).join(', ')} | ${plantilla.lineasOrigen.join(', ')} | ${celdaMd([...new Set(plantilla.validacion.map(({ resultado: item, estado }) => item ?? estado))].join(', ') || '—')} | ${plantilla.motivoRechazo ? `rechazada — ${celdaMd(motivoCorto(plantilla.motivoRechazo))}` : 'disponible'} |`))

  escribir('', '## B. Reutilización por renglón')
  const documentales = new Map((meta.renglonesDestino ?? []).map((renglon) => [renglon.numeroLinea, renglon]))
  for (const renglon of resultado.renglones) {
    escribir('', `### Renglón ${renglon.numeroLinea} — «${celdaMd(renglon.rasgos.descripcion)}»`, '',
      `Rasgos verificados por SES: ${renglon.condicionesSes.join('; ')}.`,
      renglon.similares.length ? `Renglones del origen con los mismos rasgos: ${renglon.similares.join(', ')}.` : `Evaluado por hipótesis de presentación: ${renglon.hipotesis.join(', ') || 'ninguna aplicable'}.`)
    const documental = documentales.get(renglon.numeroLinea)
    if (documental) escribir(`OCR del destino: ${(documental.celdas ?? []).filter(({ valorNumerico }) => valorNumerico != null).map(({ ordenColumna, valorImpreso }) => `columna ${ordenColumna} = ${valorImpreso}`).join(' · ')}.`)
    escribir('',
      '| Valor | Plantilla y fórmula | Renglones del origen | Operandos del destino | Resultado | Categoría | Aceptación | Supuestos heredados / motivo |',
      '|---|---|---|---|---:|---|---|---|',
      ...renglon.valores.map((valor) => {
        const notas = [
          valor.supuestos.map(supuestoCorto).join('; '),
          valor.invariante,
          valor.condicional,
          valor.hipotesis?.length ? `hipótesis: ${valor.hipotesis.map(({ token, valor: item }) => `${token} → ${item ?? '—'}`).join(', ')}` : null,
          valor.categoria === 'NO_DETERMINABLE' ? motivoCorto(valor.motivo) : null,
        ].filter(Boolean).join(' · ')
        return `| ${celdaMd(valor.denominacion)} | ${valor.plantilla ? `${valor.plantilla}: \`${celdaMd(valor.formula)}\`` : '—'} | ${valor.origen?.lineas.join(', ') ?? '—'} | ${celdaMd(valor.operandos.map(procedenciaCorta).join('; ') || '—')} | ${valor.valor ?? '—'} | ${ETIQUETA_CATEGORIA[valor.categoria]} | ${valor.aceptacion} | ${celdaMd(notas || '—')} |`
      }))
  }

  escribir('', 'Condiciones que la IA declaró en el origen para cada plantilla aplicada (texto libre, no evaluadas por SES):', '')
  const aplicadas = new Set(resultado.renglones.flatMap(({ valores }) => valores.map(({ plantilla }) => plantilla)).filter(Boolean))
  for (const plantilla of resultado.plantillas.filter(({ id }) => aplicadas.has(id))) {
    escribir(`- ${plantilla.id} (${denominacion(plantilla.componente, plantilla.ordenDescuento)}): ${plantilla.condicionesIa.slice(0, 3).map(({ tipo, descripcion }) => `${tipo} «${celdaMd(descripcion)}»`).join('; ')}${plantilla.condicionesIa.length > 3 ? `; y ${plantilla.condicionesIa.length - 3} más` : ''}. Reutilización propuesta por la IA: ${plantilla.reutilizacionIa.join(', ')}.`)
  }

  const valor = (renglon, componente) => renglon.valores.find((item) => item.componente === componente)
  const marca = (item) => (item == null ? '—' : item.categoria === 'NO_DETERMINABLE' ? 'no determinable' : `${item.valor}${item.categoria === 'CALCULADO_CONDICIONAL' ? ' (condicional)' : ''}`)
  escribir('', '## C. Resultados económicos', '',
    '| Renglón | Cantidad documental | Unidades físicas por bulto | Cantidad física propuesta | Costo neto por unidad física | Neto de línea | Impuesto interno documental |',
    '|---:|---:|---:|---:|---:|---:|---:|',
    ...resultado.renglones.map((renglon) => `| ${renglon.numeroLinea} | ${marca(valor(renglon, 'cantidadDocumental'))} | ${marca(valor(renglon, 'unidadesPorBulto'))} | ${marca(valor(renglon, 'cantidadSes'))} | ${marca(valor(renglon, 'precioCostoUnitarioSes'))} | ${marca(valor(renglon, 'netoLinea'))} | ${marca(valor(renglon, 'impuestoInterno'))} |`),
    '',
    '| Categoría | Valores |', '|---|---:|',
    ...CATEGORIAS_REUTILIZACION.map((categoria) => `| ${ETIQUETA_CATEGORIA[categoria]} | ${resultado.renglones.flatMap(({ valores }) => valores).filter((item) => item.categoria === categoria).length} |`),
    '',
    'Pie (derivaciones del origen aplicadas a los conceptos reasociados):',
    '',
    '| Concepto origen | Concepto destino | Fórmula | Valor | Categoría |', '|---|---|---|---:|---|',
    ...resultado.pie.map((item) => `| ${item.claveOrigen} | ${item.claveDestino ?? '—'} | \`${celdaMd(item.formula)}\` | ${item.valor ?? '—'} | ${ETIQUETA_CATEGORIA[item.categoria]} |`))

  const c = resultado.conciliacion
  const fila = (nombre, item) => `| ${nombre} | ${item.calculado ?? '—'} | ${item.documental ?? '—'} | ${item.diferencia ?? '—'} | ${item.resultado} |`
  escribir('', '## D. Conciliación', '',
    'Contra los importes documentales del destino, sin alterarlos y sin distribuir diferencias entre renglones.', '',
    '| Control | Calculado | Documental | Diferencia | Resultado |', '|---|---:|---:|---:|---|',
    fila('Suma de netos de línea vs SUBTOTAL', c.subtotal),
    fila(`Suma de impuestos internos vs ${c.impuestosInternos.concepto ?? 'concepto del pie'}`, c.impuestosInternos),
    fila('SUBTOTAL + conceptos del pie + IVA vs TOTAL', c.totalPie),
    fila('Netos + impuestos internos + IVA + percepciones vs TOTAL', c.totalDesdeRenglones),
    '',
    `- Tolerancia de redondeo: medio centavo por renglón (${c.subtotal.tolerancia}). La diferencia no se asigna a ningún renglón.${c.subtotal.netosCondicionales.length ? ` La suma incluye netos condicionales (renglones ${c.subtotal.netosCondicionales.join(', ')}).` : ''}`,
    c.iva.tasa == null
      ? '- IVA global: sin base para calcular una tasa.'
      : `- IVA global ${c.iva.documental} sobre SUBTOTAL ${c.iva.base}: tasa implícita ${c.iva.tasa} %; con ${c.iva.tasaRedondeada} % da ${c.iva.reproducido} (${c.iva.coincide ? 'coincide' : 'no coincide'}). Es un control del pie: no se asigna alícuota a ningún artículo.`,
    ...c.percepciones.map((item) => `- ${item.etiqueta ?? item.claveDestino}: ${item.importe}${item.tasaRedondeada ? ` · tasa implícita ${item.tasa} % sobre el SUBTOTAL; con ${item.tasaRedondeada} % da ${item.reproducido} (${item.coincide ? 'coincide' : 'no coincide'})` : ''}. Tratamiento heredado del origen: ${item.tratamiento}; no se distribuye ni se suma al costo.`),
    c.bonificacion.renglones === 0
      ? '- Bonificación: ningún renglón bonificado tiene más de un bulto; la semántica de importe total de línea no se puede contrastar.'
      : `- Bonificación como importe total de línea (semántica heredada): la conciliación del subtotal la respalda. Si fuera por bulto, los ${c.bonificacion.renglones} renglones bonificados con más de un bulto sumarían ${c.bonificacion.desvioAlternativo} más de bonificación y el subtotal no cerraría.`)

  const todos = resultado.renglones.flatMap(({ numeroLinea, valores }) => valores.map((item) => ({ numeroLinea, ...item })))
  const aceptadas = ['REPRODUCIDO_DESDE_EVIDENCIA', 'CALCULADO_CON_REGLA_HEREDADA']
  const de = (componente, categorias) => todos.filter((item) => item.componente === componente && categorias.includes(item.categoria))
  const netos = de('netoLinea', [...aceptadas, 'CALCULADO_CONDICIONAL'])
  const completos = resultado.renglones.filter((renglon) => ['netoLinea', 'precioCostoUnitarioSes', 'cantidadSes'].every((componente) => aceptadas.includes(valor(renglon, componente)?.categoria)))
  const costos = de('precioCostoUnitarioSes', aceptadas)
  const costosCondicionales = de('precioCostoUnitarioSes', ['CALCULADO_CONDICIONAL'])
  const usadas = resultado.plantillas.filter(({ id }) => todos.some((item) => item.plantilla === id && item.categoria !== 'NO_DETERMINABLE'))
  const noUsadas = resultado.plantillas.filter((plantilla) => !usadas.includes(plantilla))
  const delMaestro = todos.filter((item) => item.operandos.some(({ procedencia }) => procedencia === 'FUENTE_MAESTRO')).length
  const porMatching = todos.filter((item) => item.motivo?.codigo === 'REQUIERE_MATCHING')
  const arrastrados = todos.filter((item) => item.categoria === 'NO_DETERMINABLE' && item.motivo?.codigo === 'DEPENDENCIA_NO_REPRODUCIBLE')
  const pendientes = resultado.renglones.filter(({ rasgos }) => rasgos.presentacion.estado !== 'RECONOCIDA')
  escribir('', '## E. Conclusión', '',
    `1. **Renglones interpretados económicamente:** ${netos.length} de ${resultado.renglones.length} tienen neto de línea; ${completos.length} además tienen cantidad física y costo por unidad física aceptados.${pendientes.length ? ` Pendiente de interpretación: ${pendientes.map(({ numeroLinea, rasgos }) => `renglón ${numeroLinea} («${rasgos.descripcion}»)`).join(', ')}.` : ''}`,
    `2. **Costos unitarios físicos:** ${costos.length} calculados con regla heredada${costosCondicionales.length ? ` y ${costosCondicionales.length} condicional (${costosCondicionales.map(({ numeroLinea, valor: item }) => `renglón ${numeroLinea}: ${item}`).join(', ')})` : ''}.`,
    `3. **Reglas reutilizadas:** ${usadas.map((plantilla) => {
      const cantidad = todos.filter((item) => item.plantilla === plantilla.id && item.categoria !== 'NO_DETERMINABLE').length
      return `${plantilla.id} ${denominacion(plantilla.componente, plantilla.ordenDescuento)} \`${plantilla.formulaAplicada}\` (${cantidad} ${cantidad === 1 ? 'valor' : 'valores'})`
    }).join('; ')}.`,
    `4. **Reglas rechazadas o no aplicadas:** ${noUsadas.map((plantilla) => `${plantilla.id} ${denominacion(plantilla.componente, plantilla.ordenDescuento)}: ${plantilla.motivoRechazo ? motivoCorto(plantilla.motivoRechazo) : todos.some((item) => item.plantilla === plantilla.id) ? 'depende de un valor rechazado' : 'ningún renglón del destino tiene los rasgos de sus renglones de origen'}`).join('; ') || 'ninguna'}.`,
    `5. **Dependencia del matching SES:** ningún valor calculado usó datos del maestro (${delMaestro} con operandos FUENTE_MAESTRO). Sin matching quedaron sin determinar ${porMatching.length} alícuotas de IVA por artículo y, por arrastre, ${arrastrados.length} valores que dependen de ellas (IVA de línea); el IVA global sólo se controla desde el pie. Tampoco se conocen el artículo SES, la unidad de stock, el pack del maestro ni la cantidad y el costo SES definitivos.`,
    `6. **Para una tercera factura compatible:** sirve el mismo procedimiento si conserva CUIT, tipo, punto de venta y columnas. Las presentaciones sin respaldo (${pendientes.map(({ rasgos }) => `«${rasgos.descripcion}»`).join(', ') || 'ninguna en este destino'}) necesitan confirmación (operador o nueva consulta) antes de respaldarse. Las cantidades no enteras sólo tienen la regla \`q * escala\`, con una constante que afirma la IA. Las condiciones siguen en texto libre y las plantillas no se guardan (no hay persistencia de reglas). El IVA por artículo y los valores SES requieren matching.`)
  if (meta.integridad) escribir('', meta.integridad)
  return `${lineas.join('\n')}\n`
}
