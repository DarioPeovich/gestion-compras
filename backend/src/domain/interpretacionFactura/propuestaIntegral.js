import { COMPRAS_DOCUMENTO_V2_ENUMS, SEMANTICAS_PIE } from '../../schemas/comprasDocumentoV2.schema.js'
import { decimalAString6 } from '../../utils/decimalCompras.js'
import {
  ENCABEZADO_DESCUENTO_ASOCIADO,
  crearGrupoDescuentos,
  evaluarInterpretacionDescuentos,
} from '../../utils/descuentosComercialesAbsorbidos.js'
import {
  columnasDetalleIdentificables,
  conceptoPieObservadoMaterial,
  evaluarPieObservadoConfirmado,
} from '../../utils/decisionesInterpretacionRevision.js'
import { huellaEvidenciaRenglon } from '../../utils/clasificacionRenglonesConfirmada.js'
import { evaluarCantidadDocumentoCompras } from '../../utils/evaluadorCantidadDocumentoCompras.js'
import { pieFacturaListoParaRegistrar } from '../../utils/pieFacturaDocumentoCompras.js'
import {
  ReglasEconomicasTransitoriasError,
  normalizarReglasEconomicasParciales,
} from '../../utils/reglasEconomicasGramatica.js'
import {
  celdaDetalle,
  conceptosPieDocumento,
  decimalPositivoOpcional,
  esConceptoNegativo,
  lineasOrdenadas,
} from './documento.js'
import {
  CATEGORIA_FACTURA,
  InterpretacionFacturaError,
  VERSION_CONTRATO_INTERPRETACION_FACTURA,
  clavesExactas,
  derivarTributoLogico,
  objetoPlano,
} from './normalizacion.js'
import { validarYNormalizarPropuesta } from './propuesta.js'
import { exigirReferenciasExistentes } from './verificacion.js'

// Interpretación INTEGRAL propuesta por la IA (dominio puro: sin base, red ni proveedor de IA).
//
// La IA responde con enums, referencias (orden de columna, número de renglón, clave de concepto y
// orden de aparición del pie) y expresiones de la gramática económica actual. Este módulo:
//   1. valida estrictamente esa forma (`respuestaIntegralValida`);
//   2. comprueba cobertura, duplicados, partición y coherencia con el documento;
//   3. la proyecta sobre una COPIA del documento usando sólo contratos existentes: semántica de
//      columnas, Cantidad SES con el evaluador de cantidad, agrupaciones de descuentos, reglas
//      económicas con encabezados reales, resoluciones del pie e interpretación del pie observado;
//   4. construye una PropuestaInterpretacionFactura (origen IA, nunca confirmada).
// No calcula costos ni concilia: eso lo hace el evaluador SES sobre la copia proyectada. Ningún
// número de la IA participa: los únicos valores que usa son los del documento y del maestro local.
//
// Dos clases de diagnóstico:
//   incoherencias  la salida contradice el documento o a sí misma (referencia inexistente,
//                  duplicada u omitida; descuento sin artículo propuesto o no negativo; regla
//                  inválida). La propuesta no se entrega. La clasificación OCR del renglón no es
//                  autoridad: el rol que propone la IA rige sobre la copia proyectada.
//   pendientes     obligaciones que la propuesta no resuelve (decisión PENDIENTE o NO_DETERMINABLE,
//                  dato local ausente, asociación rechazada por SES, ambigüedad declarada).

export const SEMANTICAS_COLUMNA_INTEGRAL = Object.freeze([
  ...COMPRAS_DOCUMENTO_V2_ENUMS.semanticasColumnaDetalle, 'NO_APLICA',
])
export const SEMANTICAS_CANTIDAD_INTEGRAL = Object.freeze(['UNIDADES', 'PRESENTACION', 'NO_DETERMINABLE'])
export const ROLES_RENGLON_INTEGRAL = Object.freeze(['ARTICULO', 'CONCEPTO', 'DESCUENTO_COMERCIAL'])
export const MAGNITUDES_PRECIO_INTEGRAL = Object.freeze([
  'UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'UNITARIO_PRESENTACION', 'TOTAL_LINEA', 'ESCALAR',
])
export const MAGNITUDES_TRIBUTO_INTEGRAL = Object.freeze(['UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'TOTAL_LINEA'])
export const ESTADOS_PRECIO_INTEGRAL = Object.freeze(['PROPUESTA', 'NO_DETERMINABLE'])
export const ESTADOS_TRIBUTO_INTEGRAL = Object.freeze(['COLUMNA', 'MAESTRO_SES', 'NO_DETERMINABLE'])
export const CLASIFICACIONES_PIE_INTEGRAL = Object.freeze(['ESTRUCTURAL', 'TRIBUTO', 'INFORMACION_ADICIONAL', 'PENDIENTE'])
export const AMBITOS_AMBIGUEDAD_INTEGRAL = Object.freeze(['COLUMNAS', 'CANTIDAD', 'RENGLONES', 'REGLAS', 'PIE', 'GLOBAL'])
export const ESTADOS_RESPUESTA_IA_INTEGRAL = Object.freeze(['RESUELTO', 'PARCIAL', 'NO_SE_PUEDE_INFERIR'])
export const OPERADORES_INTEGRAL = Object.freeze(['+', '-', '*', '/'])
export const PARENTESIS_INTEGRAL = Object.freeze(['(', ')'])
export const PATRON_CONSTANTE_INTEGRAL = '^-?\\d{1,12}(?:\\.\\d{1,6})?$'

// Ámbitos de las obligaciones pendientes devueltas a Review.
export const AMBITOS_PENDIENTE_INTEGRAL = Object.freeze([
  'COLUMNAS', 'CANTIDAD', 'LINEAS', 'AGRUPACIONES', 'REGLAS', 'PIE', 'ECONOMIA', 'GLOBAL',
])

const SEMANTICAS_ECONOMICAS = new Set(COMPRAS_DOCUMENTO_V2_ENUMS.semanticasEconomicas)
const DESTINOS_TRIBUTO = Object.freeze([['IMP_INTERNO', 'impInterno'], ['ICL', 'icl'], ['IDC', 'idc']])
const PARTE_POR_AMBITO = Object.freeze({
  COLUMNAS: 'LINEAS', CANTIDAD: 'LINEAS', LINEAS: 'LINEAS', REGLAS: 'LINEAS', ECONOMIA: 'LINEAS',
  RENGLONES: 'AGRUPACIONES', AGRUPACIONES: 'AGRUPACIONES', PIE: 'PIE',
})

const entero = (valor) => Number.isSafeInteger(valor) && valor > 0
const enumONulo = (valor, lista) => valor === null || lista.includes(valor)
const lista = (valor, predicado) => Array.isArray(valor) && valor.every(predicado)
const textoNulo = (valor) => valor === null || typeof valor === 'string'
const constanteValida = (valor) => typeof valor === 'string' && new RegExp(PATRON_CONSTANTE_INTEGRAL).test(valor)

// ───────────────────────────── 1. forma estricta de la respuesta ─────────────────────────────

const tokenValido = (token) => {
  if (!objetoPlano(token)) return false
  switch (token.tipo) {
    case 'COLUMNA':
      return clavesExactas(token, ['magnitud', 'ordenColumna', 'tipo'])
        && entero(token.ordenColumna) && MAGNITUDES_PRECIO_INTEGRAL.includes(token.magnitud)
    case 'DESCUENTO_ASOCIADO':
      return clavesExactas(token, ['magnitud', 'tipo']) && token.magnitud === 'TOTAL_LINEA'
    case 'CONSTANTE':
      return clavesExactas(token, ['tipo', 'valor']) && constanteValida(token.valor)
    case 'OPERADOR':
      return clavesExactas(token, ['tipo', 'valor']) && OPERADORES_INTEGRAL.includes(token.valor)
    case 'PARENTESIS':
      return clavesExactas(token, ['tipo', 'valor']) && PARENTESIS_INTEGRAL.includes(token.valor)
    default:
      return false
  }
}

const precioValido = (precio) => clavesExactas(precio, ['estado', 'tokens'])
  && ESTADOS_PRECIO_INTEGRAL.includes(precio.estado)
  && Array.isArray(precio.tokens)
  && (precio.estado === 'PROPUESTA'
    ? precio.tokens.length > 0 && precio.tokens.every(tokenValido)
    : precio.tokens.length === 0)

const tributoValido = (tributo) => clavesExactas(tributo, ['estado', 'magnitud', 'ordenColumna'])
  && ESTADOS_TRIBUTO_INTEGRAL.includes(tributo.estado)
  && (tributo.estado === 'COLUMNA'
    ? entero(tributo.ordenColumna) && MAGNITUDES_TRIBUTO_INTEGRAL.includes(tributo.magnitud)
    : tributo.ordenColumna === null && tributo.magnitud === null)

const decisionPieCoherente = (decision) => CLASIFICACIONES_PIE_INTEGRAL.includes(decision.clasificacion)
  && (decision.clasificacion === 'ESTRUCTURAL'
    ? SEMANTICAS_PIE.includes(decision.conceptoEstructural)
    : decision.conceptoEstructural === null)

export const VERSION_CONTRATO_RESPUESTA_INTEGRAL = 2

// Diagnóstico estructural seguro: informa rutas y reglas, nunca valores, descripciones ni la
// respuesta cruda del proveedor. Es además la única fuente de verdad de `respuestaIntegralValida`.
export const diagnosticarRespuestaIntegral = (respuesta) => {
  const problemas = []
  const agregar = (ruta, regla) => problemas.push({ ruta, regla })
  const estructuraValida = (valor, ruta, permitidas) => {
    if (!objetoPlano(valor)) {
      agregar(ruta, 'debe ser un objeto')
      return false
    }
    const presentes = new Set(Object.keys(valor))
    for (const clave of permitidas) {
      if (!presentes.has(clave)) agregar(`${ruta}.${clave}`, 'campo obligatorio ausente')
    }
    for (const clave of presentes) {
      if (!permitidas.includes(clave)) agregar(`${ruta}.${clave}`, 'campo no permitido')
    }
    return permitidas.every((clave) => presentes.has(clave))
      && [...presentes].every((clave) => permitidas.includes(clave))
  }
  const listaValida = (valor, ruta, validar) => {
    if (!Array.isArray(valor)) return agregar(ruta, 'debe ser una lista')
    valor.forEach((item, indice) => validar(item, `${ruta}[${indice}]`))
  }

  if (!estructuraValida(respuesta, '$', [
    'ambiguedades', 'cantidad', 'columnas', 'controles', 'estado', 'pie', 'reglas', 'renglones', 'requiereOperador',
  ])) {
    return problemas
  }
  if (!ESTADOS_RESPUESTA_IA_INTEGRAL.includes(respuesta.estado)) agregar('$.estado', 'estado no permitido')
  if (typeof respuesta.requiereOperador !== 'boolean') agregar('$.requiereOperador', 'debe ser booleano')

  listaValida(respuesta.columnas, '$.columnas', (columna, ruta) => {
    if (!estructuraValida(columna, ruta, ['ordenColumna', 'semantica'])) return
    if (!entero(columna.ordenColumna)) agregar(`${ruta}.ordenColumna`, 'debe ser un entero positivo seguro')
    if (!SEMANTICAS_COLUMNA_INTEGRAL.includes(columna.semantica)) agregar(`${ruta}.semantica`, 'semántica no permitida')
  })

  if (estructuraValida(respuesta.cantidad, '$.cantidad', ['ordenColumnaUnidadesPorPresentacion', 'semantica'])) {
    if (!SEMANTICAS_CANTIDAD_INTEGRAL.includes(respuesta.cantidad.semantica)) agregar('$.cantidad.semantica', 'semántica no permitida')
    const orden = respuesta.cantidad.ordenColumnaUnidadesPorPresentacion
    if (orden !== null && !entero(orden)) agregar('$.cantidad.ordenColumnaUnidadesPorPresentacion', 'debe ser nulo o un entero positivo seguro')
  }

  listaValida(respuesta.renglones, '$.renglones', (renglon, ruta) => {
    if (!estructuraValida(renglon, ruta, ['articuloAsociado', 'numeroLinea', 'rol'])) return
    if (!entero(renglon.numeroLinea)) agregar(`${ruta}.numeroLinea`, 'debe ser un entero positivo seguro')
    if (!ROLES_RENGLON_INTEGRAL.includes(renglon.rol)) agregar(`${ruta}.rol`, 'rol no permitido')
    if (renglon.articuloAsociado !== null && !entero(renglon.articuloAsociado)) agregar(`${ruta}.articuloAsociado`, 'debe ser nulo o un entero positivo seguro')
  })

  if (estructuraValida(respuesta.reglas, '$.reglas', ['icl', 'idc', 'impInterno', 'precioCosto'])) {
    if (!precioValido(respuesta.reglas.precioCosto)) agregar('$.reglas.precioCosto', 'regla de precio inválida')
    for (const nombre of ['impInterno', 'icl', 'idc']) {
      if (!tributoValido(respuesta.reglas[nombre])) agregar(`$.reglas.${nombre}`, 'regla de tributo inválida')
    }
  }

  if (estructuraValida(respuesta.pie, '$.pie', ['apariciones', 'conceptos'])) {
    listaValida(respuesta.pie.conceptos, '$.pie.conceptos', (concepto, ruta) => {
      if (!estructuraValida(concepto, ruta, ['claveConcepto', 'clasificacion', 'conceptoEstructural'])) return
      if (typeof concepto.claveConcepto !== 'string' || concepto.claveConcepto === '') agregar(`${ruta}.claveConcepto`, 'debe ser texto no vacío')
      if (!decisionPieCoherente(concepto)) agregar(ruta, 'clasificación y concepto estructural incompatibles')
    })
    listaValida(respuesta.pie.apariciones, '$.pie.apariciones', (aparicion, ruta) => {
      if (!estructuraValida(aparicion, ruta, ['claveConcepto', 'clasificacion', 'conceptoEstructural', 'orden'])) return
      if (!entero(aparicion.orden)) agregar(`${ruta}.orden`, 'debe ser un entero positivo seguro')
      if (!(aparicion.claveConcepto === null || (typeof aparicion.claveConcepto === 'string' && aparicion.claveConcepto !== ''))) agregar(`${ruta}.claveConcepto`, 'debe ser nulo o texto no vacío')
      if (!decisionPieCoherente(aparicion)) agregar(ruta, 'clasificación y concepto estructural incompatibles')
      if (aparicion.clasificacion === 'PENDIENTE' && aparicion.claveConcepto !== null) agregar(`${ruta}.claveConcepto`, 'debe ser nulo cuando la aparición está pendiente')
    })
  }

  listaValida(respuesta.ambiguedades, '$.ambiguedades', (ambiguedad, ruta) => {
    if (!estructuraValida(ambiguedad, ruta, ['ambito', 'descripcion', 'referencias'])) return
    if (!AMBITOS_AMBIGUEDAD_INTEGRAL.includes(ambiguedad.ambito)) agregar(`${ruta}.ambito`, 'ámbito no permitido')
    if (typeof ambiguedad.descripcion !== 'string') agregar(`${ruta}.descripcion`, 'debe ser texto')
    if (!lista(ambiguedad.referencias, (referencia) => typeof referencia === 'string')) agregar(`${ruta}.referencias`, 'debe ser una lista de textos')
  })
  listaValida(respuesta.controles, '$.controles', (control, ruta) => {
    if (!estructuraValida(control, ruta, ['descripcion', 'valor'])) return
    if (typeof control.descripcion !== 'string') agregar(`${ruta}.descripcion`, 'debe ser texto')
    if (!textoNulo(control.valor)) agregar(`${ruta}.valor`, 'debe ser texto o nulo')
  })
  return problemas
}

export const respuestaIntegralValida = (respuesta) => diagnosticarRespuestaIntegral(respuesta).length === 0

// ───────────────────────────── 2-4. verificación y proyección ─────────────────────────────

const diagnostico = (codigo, mensaje, renglones = []) => ({
  codigo, mensaje, renglones: [...new Set(renglones)].filter(entero).sort((a, b) => a - b),
})

const indexar = ({ decisiones, clave, existentes, alInexistente, alDuplicado }) => {
  const resultado = new Map()
  for (const decision of decisiones) {
    const valor = decision[clave]
    if (!existentes.has(valor)) alInexistente(valor)
    else if (resultado.has(valor)) alDuplicado(valor)
    else resultado.set(valor, decision)
  }
  return resultado
}

// Exportado para la IA por etapas de Review (misma verificación por sección).
export const proyectarColumnas = ({ datos, respuesta, incoherencia, pendiente }) => {
  const detalle = Array.isArray(datos.estructuraColumnasDetalle) ? datos.estructuraColumnasDetalle : []
  const economicas = Array.isArray(datos.estructuraColumnasEconomicas) ? datos.estructuraColumnasEconomicas : []
  const decisiones = indexar({
    decisiones: respuesta.columnas,
    clave: 'ordenColumna',
    existentes: new Set(detalle.map((columna) => columna.ordenColumna)),
    alInexistente: (orden) => incoherencia('COLUMNA_INEXISTENTE', `La columna ${orden} no existe en el documento`),
    alDuplicado: (orden) => incoherencia('COLUMNA_DUPLICADA', `La columna ${orden} tiene más de una decisión`),
  })
  for (const columna of columnasDetalleIdentificables(datos)) {
    if (!decisiones.has(columna.ordenColumna)) {
      incoherencia('COLUMNA_SIN_DECISION', `La columna ${columna.ordenColumna} no tiene decisión`)
    }
  }
  const semantica = (orden) => decisiones.get(orden)?.semantica
  datos.estructuraColumnasDetalle = detalle.map((columna) => (decisiones.has(columna.ordenColumna)
    ? { ...columna, semantica: semantica(columna.ordenColumna) === 'NO_APLICA' ? null : semantica(columna.ordenColumna) }
    : columna))
  datos.estructuraColumnasEconomicas = economicas.map((columna) => (decisiones.has(columna.ordenColumna)
    ? { ...columna, semantica: SEMANTICAS_ECONOMICAS.has(semantica(columna.ordenColumna)) ? semantica(columna.ordenColumna) : null }
    : columna))

  // Campos canónicos de importe de cada renglón económico (artículo o concepto, según el tipo
  // efectivo que ya fijó la proyección de roles), como en el Paso 2: el neto sale de la única
  // columna NETO_LINEA y el total del renglón de la única IMPORTE_TOTAL_LINEA, por orden de columna
  // y valor observado. Sin esa semántica el campo queda en null: en la copia proyectada nunca
  // sobrevive el valor que el OCR había asignado bajo otra clasificación.
  const unicaColumna = (semanticaBuscada, codigo, mensaje) => {
    const columnas = datos.estructuraColumnasEconomicas.filter((columna) => columna.semantica === semanticaBuscada)
    if (columnas.length > 1) pendiente('COLUMNAS', codigo, mensaje)
    return columnas.length === 1 ? columnas[0].ordenColumna : null
  }
  const ordenNeto = unicaColumna('NETO_LINEA', 'NETO_LINEA_NO_UNICA', 'Hay más de una columna de neto de línea')
  const ordenTotal = unicaColumna(
    'IMPORTE_TOTAL_LINEA', 'IMPORTE_TOTAL_LINEA_NO_UNICA', 'Hay más de una columna de importe total de línea',
  )
  const columnasTributo = datos.estructuraColumnasEconomicas
    .filter((columna) => columna.semantica === 'TRIBUTO_LINEA')
  const valorObservado = (linea, orden) => {
    if (orden === null) return null
    const celda = (linea.extraido.valoresEconomicosObservados ?? []).find((valor) => valor?.ordenColumna === orden)
      ?? (linea.extraido.valoresColumnasDetalleObservados ?? []).find((valor) => valor?.ordenColumna === orden)
    return celda?.valorDecimal ?? null
  }
  for (const linea of datos.lineas) {
    if (linea.tipoLinea !== 'ARTICULO' && linea.tipoLinea !== 'CONCEPTO') continue
    const tributosExtraidos = columnasTributo.flatMap((columna) => {
      const importe = valorObservado(linea, columna.ordenColumna)
      return importe == null ? [] : [{
        importe,
        alicuota: null,
        baseImponible: null,
        codigoObservado: columna.encabezadoObservado,
        descripcionObservada: null,
      }]
    })
    linea.extraido = {
      ...linea.extraido,
      netoLinea: valorObservado(linea, ordenNeto),
      importeTotalLinea: valorObservado(linea, ordenTotal),
      tributosExtraidos,
    }
  }
  return {
    decisiones,
    columnasDetalle: [...decisiones.values()].map(({ ordenColumna, semantica: valor }) => ({ ordenColumna, semantica: valor })),
  }
}

// Roles de renglón: la clasificación de la IA es la que rige en la copia proyectada. El tipo que
// asignó el OCR no es autoridad: un ARTICULO puede pasar a CONCEPTO y viceversa. El cambio sólo
// existe en la copia; el documento original nunca se modifica.
const RESOLUCION_ARTICULO_NO_APLICA = Object.freeze({
  estado: 'NO_APLICA', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null,
})
const RESOLUCION_ARTICULO_PENDIENTE = Object.freeze({
  estado: 'PENDIENTE', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null,
})

// Exportado para la IA por etapas de Review (misma verificación por sección).
export const proyectarRoles = ({ datos, respuesta, incoherencia, advertencia }) => {
  const porNumero = new Map(datos.lineas.map((linea) => [linea.numeroLinea, linea]))
  const roles = indexar({
    decisiones: respuesta.renglones,
    clave: 'numeroLinea',
    existentes: new Set(porNumero.keys()),
    alInexistente: (numero) => incoherencia('RENGLON_INEXISTENTE', `El renglón ${numero} no existe en el documento`, [numero]),
    alDuplicado: (numero) => incoherencia('RENGLON_DUPLICADO', `El renglón ${numero} tiene más de un rol`, [numero]),
  })
  for (const numero of porNumero.keys()) {
    if (!roles.has(numero)) incoherencia('RENGLON_SIN_DECISION', `El renglón ${numero} no tiene rol`, [numero])
  }
  const clasificacion = []
  for (const [numero, decision] of roles) {
    const linea = porNumero.get(numero)
    const tipoLineaDocumental = linea.tipoLinea
    // Huella de la evidencia sobre la que la IA decidió (la misma que valida la confirmación).
    const huellaEvidencia = huellaEvidenciaRenglon(linea)
    const tipoLinea = decision.rol === 'ARTICULO' ? 'ARTICULO' : 'CONCEPTO'
    if (tipoLinea !== tipoLineaDocumental) {
      // Ninguna resolución ni decisión propia del tipo anterior sobrevive al cambio: un ex artículo
      // no conserva matching, cantidad ni economía de artículo; un ex concepto queda sin artículo.
      linea.tipoLinea = tipoLinea
      linea.resolucionArticulo = { ...(tipoLinea === 'ARTICULO' ? RESOLUCION_ARTICULO_PENDIENTE : RESOLUCION_ARTICULO_NO_APLICA) }
      for (const clave of ['resolucionCantidad', 'resolucionPresentacion', 'resolucionEconomica', 'actualizacionArticuloProveedor']) {
        delete linea[clave]
      }
      advertencia('CLASIFICACION_RENGLON_CORREGIDA',
        `La IA clasificó el renglón ${numero} como ${tipoLinea}; el documento lo informaba como ${tipoLineaDocumental}`, [numero])
    }
    clasificacion.push({
      numeroLinea: numero, rol: decision.rol, tipoLinea, tipoLineaDocumental, huellaEvidencia,
      articuloAsociado: decision.articuloAsociado,
    })
  }
  return { roles, clasificacion: clasificacion.sort((a, b) => a.numeroLinea - b.numeroLinea) }
}

// Descuentos comerciales: requieren importe negativo y un artículo que la PROPIA propuesta haya
// clasificado como ARTICULO. La agrupación la valida el módulo determinístico de descuentos.
// Exportado para la IA por etapas de Review (misma verificación por sección).
export const proyectarAgrupaciones = ({ datos, roles, incoherencia, pendiente }) => {
  const porNumero = new Map(datos.lineas.map((linea) => [linea.numeroLinea, linea]))
  const porArticulo = new Map()
  for (const [numero, decision] of roles) {
    const linea = porNumero.get(numero)
    if (decision.rol !== 'DESCUENTO_COMERCIAL') {
      if (decision.articuloAsociado !== null) {
        incoherencia('ASOCIACION_INVALIDA', `Sólo un descuento comercial se asocia a un artículo (renglón ${numero})`, [numero])
      }
      continue
    }
    const articulo = decision.articuloAsociado
    if (articulo === null || roles.get(articulo)?.rol !== 'ARTICULO') {
      incoherencia('ASOCIACION_INVALIDA', `El descuento ${numero} no se asocia a un renglón clasificado como artículo`, [numero])
      continue
    }
    if (!esConceptoNegativo(linea)) {
      incoherencia('DESCUENTO_NO_NEGATIVO', `El renglón ${numero} no tiene un importe negativo`, [numero])
      continue
    }
    porArticulo.set(articulo, [...(porArticulo.get(articulo) ?? []), numero])
  }
  if (porArticulo.size === 0) return { agrupaciones: null, hayDescuentos: false }
  // El módulo compartido de descuentos valida signo, alícuota, duplicados, huella y neto final.
  const agrupaciones = {
    version: 1,
    grupos: [...porArticulo].sort(([a], [b]) => a - b)
      .map(([articulo, absorbidos]) => crearGrupoDescuentos(datos, articulo, absorbidos, 'IA')),
  }
  const evaluacion = evaluarInterpretacionDescuentos(datos, agrupaciones)
  if (evaluacion.invalidos.length > 0) {
    for (const grupo of evaluacion.invalidos) {
      pendiente('AGRUPACIONES', 'AGRUPACION_RECHAZADA',
        `SES rechazó la asociación de descuentos (${grupo.motivo})`,
        [grupo.articuloNumeroLinea, ...(grupo.absorbidos ?? [])])
    }
    return { agrupaciones: null, hayDescuentos: true }
  }
  return { agrupaciones, hayDescuentos: true }
}

// Sólo los datos locales de renglones que la propuesta clasificó como ARTICULO participan; un dato
// local de otro renglón se ignora (y se advierte) sin intervenir en la economía.
const articulosLocalesProyectados = ({ datos, articulos, advertencia }) => {
  const proyectados = new Set(datos.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO').map((linea) => linea.numeroLinea))
  const vigentes = new Map()
  for (const [numeroLinea, local] of articulos) {
    if (proyectados.has(numeroLinea)) vigentes.set(numeroLinea, local)
    else advertencia('ARTICULO_LOCAL_IGNORADO', `El renglón ${numeroLinea} no es un artículo en la propuesta: su artículo local no se usa`, [numeroLinea])
  }
  return vigentes
}

// Exportado para la IA por etapas de Review (misma verificación por sección).
export const proyectarCantidad = ({ datos, respuesta, decisionesColumna, articulos, incoherencia, pendiente }) => {
  const { semantica, ordenColumnaUnidadesPorPresentacion: orden } = respuesta.cantidad
  let resolucion = null
  if (semantica === 'NO_DETERMINABLE') {
    if (orden !== null) incoherencia('CANTIDAD_INVALIDA', 'La cantidad no determinable no puede referenciar una columna')
    else pendiente('CANTIDAD', 'CANTIDAD_NO_DETERMINADA', 'La IA no determinó la semántica de la cantidad')
  } else if (semantica === 'PRESENTACION') {
    if (orden === null || !decisionesColumna.has(orden)) {
      incoherencia('CANTIDAD_COLUMNA_INEXISTENTE', 'La cantidad por presentación requiere una columna de unidades por presentación existente')
    } else if (decisionesColumna.get(orden).semantica !== 'UNIDADES_POR_PRESENTACION') {
      incoherencia('CANTIDAD_COLUMNA_INCOHERENTE', `La columna ${orden} no fue declarada como unidades por presentación`)
    } else {
      resolucion = { version: 2, semanticaCantidad: semantica, ordenColumnaUnidadesPorPresentacion: orden }
    }
  } else if (orden !== null) {
    incoherencia('CANTIDAD_INVALIDA', 'La cantidad en unidades no referencia una columna de presentación')
  } else {
    resolucion = { version: 2, semanticaCantidad: semantica, ordenColumnaUnidadesPorPresentacion: null }
  }
  datos.resolucionCantidadDocumento = resolucion

  const lineas = []
  for (const linea of lineasOrdenadas(datos).filter((item) => item.tipoLinea === 'ARTICULO')) {
    const local = articulos.get(linea.numeroLinea)
    if (local === undefined) {
      // Nunca se inventa un artículo ni un maestro: la línea queda como obligación pendiente.
      linea.resolucionArticulo = { ...RESOLUCION_ARTICULO_PENDIENTE }
      pendiente('LINEAS', 'ARTICULO_SIN_CORRESPONDENCIA_LOCAL', `El renglón ${linea.numeroLinea} no tiene artículo SES asociado`, [linea.numeroLinea])
      continue
    }
    linea.resolucionArticulo = {
      ...linea.resolucionArticulo, estado: 'RESUELTO', articuloId: local.articuloId, esCombustible: local.esCombustible,
    }
    if (resolucion === null) continue
    let presentacion = null
    if (semantica === 'PRESENTACION') {
      const delDocumento = decimalPositivoOpcional(celdaDetalle(linea, orden)?.valorDecimal)
      const unidades = delDocumento ?? decimalPositivoOpcional(local.unidadesPorPresentacion)
      if (unidades === null) {
        pendiente('CANTIDAD', 'UNIDADES_POR_PRESENTACION_NO_DISPONIBLES',
          `El renglón ${linea.numeroLinea} no informa unidades por presentación`, [linea.numeroLinea])
        continue
      }
      presentacion = {
        unidadesPorPresentacion: decimalAString6(unidades),
        packVenta: local.packVenta,
        origen: delDocumento !== null ? 'COLUMNA_DOCUMENTO' : 'MAESTRO_PROVEEDOR_ARTICULO',
      }
    }
    // SES calcula la Cantidad SES con el evaluador existente.
    const cantidad = evaluarCantidadDocumentoCompras({
      cantidadDocumental: linea.extraido?.cantidad,
      semanticaCantidad: semantica,
      packVenta: local.packVenta,
      packCompra: null,
      unidadesPorPresentacion: presentacion?.unidadesPorPresentacion ?? null,
      relacionProveedorDisponible: false,
    })
    if (cantidad.estado !== 'PROPUESTA') {
      pendiente('CANTIDAD', 'CANTIDAD_SES_NO_CALCULABLE',
        `SES no pudo calcular la Cantidad SES del renglón ${linea.numeroLinea} (${cantidad.motivo})`, [linea.numeroLinea])
      continue
    }
    // Sólo en la copia de evaluación: la salida es una propuesta, nunca una cantidad confirmada.
    linea.resolucionCantidad = {
      estado: 'CONFIRMADA',
      cantidadSesPropuesta: cantidad.cantidadSesPropuesta,
      cantidadSesConfirmada: cantidad.cantidadSesPropuesta,
      origen: 'EVALUADOR',
      motivo: null,
    }
    if (presentacion !== null) linea.resolucionPresentacion = { estado: 'CONFIRMADA', ...presentacion }
    lineas.push({ numeroLinea: linea.numeroLinea, cantidadSes: cantidad.cantidadSesPropuesta, presentacion })
  }
  return { resolucion, lineas }
}

// Exportado para la IA por etapas de Review (misma verificación por sección).
export const proyectarReglas = ({
  datos, respuesta, decisionesColumna, articulos, hayDescuentos, incoherencia, pendiente,
}) => {
  const economicas = datos.estructuraColumnasEconomicas
  const encabezadoDe = (orden, destino) => {
    const decision = decisionesColumna.get(orden)
    if (decision === undefined) {
      incoherencia('REGLA_COLUMNA_INEXISTENTE', `La regla ${destino} referencia la columna inexistente ${orden}`)
      return null
    }
    if (decision.semantica === 'NO_APLICA') {
      incoherencia('REGLA_COLUMNA_SIN_SEMANTICA', `La regla ${destino} usa la columna ${orden}, declarada sin participación`)
      return null
    }
    const columnas = economicas.filter((columna) => columna.ordenColumna === orden)
    if (columnas.length !== 1) {
      pendiente('REGLAS', 'REGLA_COLUMNA_NO_ECONOMICA', `La columna ${orden} no es una columna económica del documento (${destino})`)
      return null
    }
    const encabezado = columnas[0].encabezadoObservado
    if (typeof encabezado !== 'string' || encabezado.trim() === '' || encabezado === ENCABEZADO_DESCUENTO_ASOCIADO
      || economicas.filter((columna) => columna.encabezadoObservado === encabezado).length !== 1) {
      pendiente('REGLAS', 'REGLA_ENCABEZADO_NO_UNICO', `La columna ${orden} no tiene un encabezado único que la regla pueda referenciar (${destino})`)
      return null
    }
    return encabezado
  }

  const reglas = {}
  const precio = respuesta.reglas.precioCosto
  if (precio.estado === 'NO_DETERMINABLE') {
    pendiente('REGLAS', 'PRECIO_COSTO_NO_DETERMINADO', 'La IA no determinó la regla del precio de costo')
  } else {
    let completa = true
    let usaDescuento = false
    const tokens = precio.tokens.map((token) => {
      if (token.tipo === 'COLUMNA') {
        const encabezado = encabezadoDe(token.ordenColumna, 'PRECIO_COSTO')
        if (encabezado === null) { completa = false; return null }
        return token.magnitud === 'ESCALAR'
          ? { tipo: 'COLUMNA_ESCALAR', encabezado }
          : { tipo: 'COLUMNA', encabezado, magnitudValor: token.magnitud }
      }
      if (token.tipo === 'DESCUENTO_ASOCIADO') {
        usaDescuento = true
        return { tipo: 'COLUMNA', encabezado: ENCABEZADO_DESCUENTO_ASOCIADO, magnitudValor: 'TOTAL_LINEA' }
      }
      return { tipo: token.tipo, valor: token.valor }
    })
    if (usaDescuento && !hayDescuentos) {
      incoherencia('REGLA_DESCUENTO_SIN_ASOCIACION', 'La regla usa el descuento asociado, pero no se asoció ningún descuento')
      completa = false
    }
    if (completa) reglas.PRECIO_COSTO = { version: 1, tipo: 'EXPRESION', tokens }
  }

  const tipos = [...articulos.values()].map((articulo) => articulo.esCombustible)
  const relevante = { IMP_INTERNO: tipos.some((tipo) => tipo !== true), ICL: tipos.some((tipo) => tipo !== false) }
  relevante.IDC = relevante.ICL
  for (const [destino, clave] of DESTINOS_TRIBUTO) {
    const tributo = respuesta.reglas[clave]
    if (tributo.estado === 'COLUMNA') {
      const encabezado = encabezadoDe(tributo.ordenColumna, destino)
      if (encabezado !== null) reglas[destino] = { version: 1, tipo: 'COLUMNA', encabezado, magnitud: tributo.magnitud }
    } else if (tributo.estado === 'NO_DETERMINABLE' && relevante[destino]) {
      pendiente('REGLAS', `${destino}_NO_DETERMINADO`, `La IA no determinó la regla de ${destino}`)
    }
    // MAESTRO_SES: sin regla documental, el evaluador usa el valor del maestro SES.
  }
  try {
    return normalizarReglasEconomicasParciales(reglas)
  } catch (error) {
    if (!(error instanceof ReglasEconomicasTransitoriasError)) throw error
    incoherencia('REGLA_INVALIDA', 'La expresión económica propuesta no cumple la gramática de SES')
    return {}
  }
}

// `corregible` registra, con su identidad estructural exacta, los bloqueos del pie que el operador
// puede corregir en Review (sin una nueva inferencia): un tributo sin correspondencia local (por
// tributoLogico) y una decisión de concepto o de aparición contradictoria o pendiente. Sólo anota
// referencias: no decide nada.
export const proyectarPie = ({ datos, respuesta, tributosLocales, incoherencia, pendiente, corregible = () => {} }) => {
  const posicionales = conceptosPieDocumento(datos).filter((concepto) => concepto.conceptoEstructural === null)
  const porClave = new Map(posicionales.map((concepto) => [concepto.claveConcepto, concepto]))
  const decisionesConcepto = indexar({
    decisiones: respuesta.pie.conceptos,
    clave: 'claveConcepto',
    existentes: new Set(porClave.keys()),
    alInexistente: () => incoherencia('PIE_CONCEPTO_INEXISTENTE', 'La IA decidió sobre un concepto del pie inexistente'),
    alDuplicado: () => incoherencia('PIE_CONCEPTO_DUPLICADO', 'Un concepto del pie tiene más de una decisión'),
  })
  for (const clave of porClave.keys()) {
    if (!decisionesConcepto.has(clave)) incoherencia('PIE_CONCEPTO_SIN_DECISION', 'Un concepto del pie no tiene decisión')
  }

  const estructuralesCanonicos = new Set(conceptosPieDocumento(datos)
    .filter((concepto) => concepto.conceptoEstructural !== null).map((concepto) => concepto.conceptoEstructural))
  const resolucionesPosicionales = []
  const tributoLogicoPorClave = new Map()
  for (const [clave, decision] of decisionesConcepto) {
    const concepto = porClave.get(clave)
    if (decision.clasificacion === 'ESTRUCTURAL') {
      if (decision.conceptoEstructural === 'TOTAL_COMPROBANTE') {
        incoherencia('PIE_TOTAL_NO_CANONICO', 'El total del comprobante no puede resolverse sobre un concepto posicional')
      } else if (estructuralesCanonicos.has(decision.conceptoEstructural)) {
        pendiente('PIE', 'PIE_ESTRUCTURAL_DUPLICADO', `El documento ya informa ${decision.conceptoEstructural} en sus totales`)
        corregible({ tipo: 'PIE_CONCEPTO', claveConcepto: clave, codigo: 'PIE_ESTRUCTURAL_DUPLICADO', decision })
      } else {
        resolucionesPosicionales.push({
          claveConcepto: clave, conceptoEstructural: decision.conceptoEstructural, tipoResolucion: 'ESTRUCTURAL', tributoSesId: null,
        })
      }
    } else if (decision.clasificacion === 'INFORMACION_ADICIONAL') {
      resolucionesPosicionales.push({
        claveConcepto: clave, conceptoEstructural: null, tipoResolucion: 'INFORMACION_ADICIONAL', tributoSesId: null, tributosRolesID: null,
      })
    } else if (decision.clasificacion === 'TRIBUTO') {
      // La IA ya decidió que es un TRIBUTO. derivarTributoLogico NO clasifica: sólo normaliza el
      // código o la etiqueta impresos en una clave portable para buscar el mapping local de IDs.
      const tributoLogico = derivarTributoLogico(concepto)
      tributoLogicoPorClave.set(clave, tributoLogico)
      const local = tributoLogico === null ? null : tributosLocales.get(tributoLogico) ?? null
      if (local !== null) {
        resolucionesPosicionales.push({
          claveConcepto: clave, conceptoEstructural: null, tipoResolucion: 'TRIBUTO_SES',
          tributoSesId: local.tributoSesId, tributosRolesID: local.tributosRolesID,
        })
      } else if (concepto.material) {
        pendiente('PIE', 'TRIBUTO_SIN_CORRESPONDENCIA_LOCAL', 'Un tributo del pie no tiene correspondencia con un tributo SES de la empresa')
        // Sin identidad portable no hay mapping que elegir: no es corregible por selección local.
        if (tributoLogico !== null) corregible({ tipo: 'TRIBUTO_LOCAL', tributoLogico, claveConcepto: clave })
      }
    } else if (concepto.material) {
      pendiente('PIE', 'PIE_CONCEPTO_PENDIENTE', 'La IA dejó pendiente un concepto del pie')
      corregible({ tipo: 'PIE_CONCEPTO', claveConcepto: clave, codigo: 'PIE_CONCEPTO_PENDIENTE', decision })
    }
  }

  const observados = Array.isArray(datos.conceptosPieObservados) ? datos.conceptosPieObservados : []
  const porOrden = new Map()
  for (const observado of observados) {
    porOrden.set(observado?.orden, porOrden.has(observado?.orden) ? null : observado)
  }
  const decisionesAparicion = indexar({
    decisiones: respuesta.pie.apariciones,
    clave: 'orden',
    existentes: new Set(porOrden.keys()),
    alInexistente: (orden) => incoherencia('PIE_APARICION_INEXISTENTE', `La aparición ${orden} del pie no existe`),
    alDuplicado: (orden) => incoherencia('PIE_APARICION_DUPLICADA', `La aparición ${orden} del pie tiene más de una decisión`),
  })
  for (const orden of porOrden.keys()) {
    if (entero(orden) && !decisionesAparicion.has(orden)) {
      incoherencia('PIE_APARICION_SIN_DECISION', `La aparición ${orden} del pie no tiene decisión`)
    }
  }

  const pieObservado = []
  const vinculos = []
  for (const [orden, decision] of decisionesAparicion) {
    const observado = porOrden.get(orden)
    if (observado === null) {
      pendiente('PIE', 'PIE_APARICION_AMBIGUA', `La aparición ${orden} del pie no tiene identidad única`)
      continue
    }
    const material = conceptoPieObservadoMaterial(observado)
    if (decision.clasificacion === 'PENDIENTE') {
      if (material) {
        pendiente('PIE', 'PIE_APARICION_PENDIENTE', `La IA dejó pendiente la aparición ${orden} del pie`)
        corregible({ tipo: 'PIE_APARICION', orden, codigo: 'PIE_APARICION_PENDIENTE', decision })
      }
      continue
    }
    if (decision.clasificacion === 'ESTRUCTURAL') {
      const clave = `ESTRUCTURAL:${decision.conceptoEstructural}`
      if (decision.claveConcepto !== null && decision.claveConcepto !== clave) {
        incoherencia('PIE_VINCULO_INVALIDO', `La aparición ${orden} se vincula a un concepto distinto del que declara`)
        continue
      }
      if (observado.semantica != null && observado.semantica !== decision.conceptoEstructural) {
        pendiente('PIE', 'PIE_SEMANTICA_EN_CONFLICTO', `La aparición ${orden} ya está identificada como otro concepto estructural`)
        corregible({ tipo: 'PIE_APARICION', orden, codigo: 'PIE_SEMANTICA_EN_CONFLICTO', decision })
        continue
      }
      if (observado.semantica == null) {
        pieObservado.push({ orden, clasificacion: 'ESTRUCTURAL', conceptoEstructural: decision.conceptoEstructural, tributoLogico: null })
      }
      vinculos.push({ observado, decision, claveConcepto: clave })
    } else if (decision.clasificacion === 'TRIBUTO') {
      if (decisionesConcepto.get(decision.claveConcepto)?.clasificacion !== 'TRIBUTO') {
        incoherencia('PIE_VINCULO_INVALIDO', `La aparición ${orden} no se vincula a un tributo del pie`)
        continue
      }
      const tributoLogico = tributoLogicoPorClave.get(decision.claveConcepto)
      if (tributoLogico === null) {
        pendiente('PIE', 'TRIBUTO_SIN_IDENTIDAD_PORTABLE', `El tributo de la aparición ${orden} no tiene identidad documental`)
        continue
      }
      pieObservado.push({ orden, clasificacion: 'TRIBUTO', conceptoEstructural: null, tributoLogico })
      vinculos.push({ observado, decision, claveConcepto: decision.claveConcepto })
    } else {
      if (decision.claveConcepto !== null
        && decisionesConcepto.get(decision.claveConcepto)?.clasificacion !== 'INFORMACION_ADICIONAL') {
        incoherencia('PIE_VINCULO_INVALIDO', `La aparición ${orden} se vincula a un concepto que no es información adicional`)
        continue
      }
      pieObservado.push({ orden, clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, tributoLogico: null })
      vinculos.push({ observado, decision, claveConcepto: decision.claveConcepto })
    }
  }

  // Las resoluciones se construyen sobre el documento tal como lo persistirá Review (sin vista
  // derivada del pie observado): la confirmación y el registro no aplican esa vista, así que una
  // decisión que sólo fuera válida con ella no sería confirmable.
  const resolucionesPie = [
    ...conceptosPieDocumento(datos)
      .filter((concepto) => concepto.conceptoEstructural !== null)
      .map((concepto) => ({
        claveConcepto: concepto.claveConcepto, conceptoEstructural: concepto.conceptoEstructural,
        tipoResolucion: 'ESTRUCTURAL', tributoSesId: null,
      })),
    ...resolucionesPosicionales,
  ]
  const interpretacionPieObservado = {
    version: 1,
    conceptos: vinculos
      .filter(({ observado }) => conceptoPieObservadoMaterial(observado))
      .map(({ observado, decision, claveConcepto }) => ({
        orden: observado.orden,
        etiquetaObservada: typeof observado.etiquetaObservada === 'string' && observado.etiquetaObservada.trim() !== ''
          ? observado.etiquetaObservada.trim() : null,
        clasificacion: decision.clasificacion,
        conceptoEstructural: decision.clasificacion === 'ESTRUCTURAL' ? decision.conceptoEstructural : null,
        claveConcepto,
      })),
  }
  const datosPie = { ...datos, resolucionesPieFactura: resolucionesPie }
  return { datosPie, resolucionesPie, pieObservado, interpretacionPieObservado }
}

// Proyección integral. `articulos` (Map numeroLinea → { articuloId, esCombustible, packVenta,
// unidadesPorPresentacion }) y `tributosLocales` (Map tributoLogico → { tributoSesId,
// tributosRolesID }) son datos LOCALES de la empresa, nunca enviados a la IA. `datos` es el
// documento base sin decisiones humanas previas; no se muta.
export const proyectarInterpretacionIntegral = ({ datos, respuesta, articulos = new Map(), tributosLocales = new Map() }) => {
  const incoherencias = []
  const pendientes = []
  const advertencias = []
  const corregibles = []
  const corregible = (referencia) => corregibles.push(structuredClone(referencia))
  const incoherencia = (codigo, mensaje, renglones) => incoherencias.push(diagnostico(codigo, mensaje, renglones))
  const pendiente = (ambito, codigo, mensaje, renglones) => pendientes.push({ ambito, ...diagnostico(codigo, mensaje, renglones) })
  const advertencia = (codigo, mensaje, renglones) => advertencias.push(diagnostico(codigo, mensaje, renglones))

  // Orden: primero los roles (definen qué es artículo en la copia), luego columnas (neto por
  // artículo), asociaciones, cantidad y reglas sobre esa clasificación, y por último el pie.
  const proyectado = structuredClone(datos)
  const { roles, clasificacion } = proyectarRoles({ datos: proyectado, respuesta, incoherencia, advertencia })
  const columnas = proyectarColumnas({ datos: proyectado, respuesta, incoherencia, pendiente })
  const { agrupaciones, hayDescuentos } = proyectarAgrupaciones({ datos: proyectado, roles, incoherencia, pendiente })
  const locales = articulosLocalesProyectados({ datos: proyectado, articulos, advertencia })
  const cantidad = proyectarCantidad({
    datos: proyectado, respuesta, decisionesColumna: columnas.decisiones, articulos: locales, incoherencia, pendiente,
  })
  const reglasEconomicas = proyectarReglas({
    datos: proyectado, respuesta, decisionesColumna: columnas.decisiones, articulos: locales, hayDescuentos, incoherencia, pendiente,
  })
  const pie = proyectarPie({ datos: proyectado, respuesta, tributosLocales, incoherencia, pendiente, corregible })

  if (!pendientes.some((item) => item.ambito === 'PIE') && incoherencias.length === 0) {
    if (!pieFacturaListoParaRegistrar(pie.datosPie)) {
      pendiente('PIE', 'PIE_NO_LISTO', 'Las decisiones del pie no alcanzan para registrar el comprobante')
    } else {
      const observado = evaluarPieObservadoConfirmado({
        ...pie.datosPie, interpretacionPieObservadoConfirmada: pie.interpretacionPieObservado,
      })
      if (observado.estado !== 'VIGENTE') {
        pendiente('PIE', 'PIE_OBSERVADO_NO_VIGENTE', `La interpretación del pie observado no es vigente (${observado.motivo ?? observado.estado})`)
      }
    }
  }
  // La descripción de una ambigüedad es texto libre: no se interpreta ni se devuelve.
  for (const ambiguedad of respuesta.ambiguedades) {
    pendiente(ambiguedad.ambito === 'GLOBAL' ? 'GLOBAL' : ambiguedad.ambito, 'AMBIGUEDAD_DECLARADA',
      `La IA declaró una ambigüedad (${ambiguedad.ambito})`)
  }
  if (respuesta.estado === 'PARCIAL') pendiente('GLOBAL', 'IA_RESPUESTA_PARCIAL', 'La IA informó una interpretación parcial')
  if (respuesta.requiereOperador) pendiente('GLOBAL', 'IA_REQUIERE_OPERADOR', 'La IA indicó que se requiere intervención del operador')

  const datosProyectados = {
    ...pie.datosPie,
    ...(agrupaciones === null ? {} : { interpretacionDescuentosConfirmada: agrupaciones }),
  }
  let propuesta = null
  if (incoherencias.length === 0) {
    const partes = new Set(pendientes.map((item) => PARTE_POR_AMBITO[item.ambito]).filter(Boolean))
    try {
      propuesta = exigirReferenciasExistentes(validarYNormalizarPropuesta({
        version: VERSION_CONTRATO_INTERPRETACION_FACTURA,
        categoria: CATEGORIA_FACTURA,
        origen: 'IA',
        confirmada: false,
        columnasDetalle: columnas.columnasDetalle,
        resolucionCantidadDocumento: cantidad.resolucion,
        reglasEconomicas,
        lineas: cantidad.lineas,
        agrupaciones,
        resolucionesPie: pie.resolucionesPie,
        pieObservado: pie.pieObservado,
        pendientes: ['LINEAS', 'AGRUPACIONES', 'PIE'].filter((parte) => partes.has(parte)),
        advertencias,
        bloqueos: pendientes.map(({ codigo, mensaje, renglones }) => ({ codigo, mensaje, renglones })),
      }), datosProyectados)
    } catch (error) {
      if (!(error instanceof InterpretacionFacturaError)) throw error
      incoherencia('PROPUESTA_NO_REPRESENTABLE', `La propuesta no es representable con los contratos de SES (${error.codigo})`)
    }
  }
  return {
    incoherencias,
    pendientes,
    advertencias,
    propuesta,
    datosProyectados,
    reglasEconomicas,
    agrupaciones,
    clasificacionRenglones: clasificacion,
    interpretacionPieObservado: pie.interpretacionPieObservado,
    corregibles,
  }
}

// Claves tributarias a consultar en el mapping local: sólo las de conceptos posicionales que la IA
// clasificó como TRIBUTO (con referencia existente). Lo que la IA declaró ESTRUCTURAL,
// INFORMACION_ADICIONAL o PENDIENTE nunca se consulta, cualquiera sea su etiqueta.
export const tributosLogicosClasificadosComoTributo = ({ datos, respuesta }) => {
  const porClave = new Map(conceptosPieDocumento(datos)
    .filter((concepto) => concepto.conceptoEstructural === null)
    .map((concepto) => [concepto.claveConcepto, concepto]))
  return [...new Set(respuesta.pie.conceptos
    .filter((decision) => decision.clasificacion === 'TRIBUTO' && porClave.has(decision.claveConcepto))
    .map((decision) => derivarTributoLogico(porClave.get(decision.claveConcepto)))
    .filter((clave) => clave !== null))]
}
