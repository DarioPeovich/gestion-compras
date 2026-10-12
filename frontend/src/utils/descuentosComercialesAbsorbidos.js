import { decimalAString6, decimalDesde } from './decimalDocumentos.js'
// ESPEJO: frontend/src/utils/descuentosComercialesAbsorbidos.js debe ser idéntico salvo la
// línea de importación anterior. Una prueba de paridad en ambos paquetes lo verifica.

// Agrupaciones económicas confirmadas: renglones CONCEPTO negativos (descuentos comerciales)
// asociados a un ARTICULO. Los renglones documentales no se modifican nunca; la agrupación vive en
// la extensión operativa `datos.interpretacionDescuentosConfirmada`. Para que las reglas y columnas
// existentes del Precio de costo puedan usar el descuento, `aplicarVistaDerivadaDescuentos`
// construye, sólo en memoria, una copia del documento donde el descuento aparece como una columna
// del artículo. Esa copia nunca se persiste ni se valida como documento V2.

export const ROL_DESCUENTO_COMERCIAL = 'DESCUENTO_COMERCIAL'
// Quién propuso la agrupación: IA contextual, operador o un perfil de interpretación de Factura.
export const ORIGENES_AGRUPACION = Object.freeze(['IA', 'OPERADOR', 'PERFIL'])
export const ENCABEZADO_DESCUENTO_ASOCIADO = 'Descuento comercial asociado'
export const SEMANTICA_DESCUENTO_ASOCIADO = 'DESCUENTO_IMPORTE'

export const MOTIVOS_AGRUPACION = Object.freeze({
  ESTRUCTURA_INVALIDA: 'ESTRUCTURA_INVALIDA',
  ESTRUCTURA_COLUMNAS_INVALIDA: 'ESTRUCTURA_COLUMNAS_INVALIDA',
  ENCABEZADO_SINTETICO_EN_COLISION: 'ENCABEZADO_SINTETICO_EN_COLISION',
  ARTICULO_INEXISTENTE: 'ARTICULO_INEXISTENTE',
  ARTICULO_DUPLICADO: 'ARTICULO_DUPLICADO',
  ARTICULO_SIN_NETO: 'ARTICULO_SIN_NETO',
  RENGLON_INEXISTENTE: 'RENGLON_INEXISTENTE',
  RENGLON_NO_ES_CONCEPTO: 'RENGLON_NO_ES_CONCEPTO',
  RENGLON_NO_ES_DESCUENTO: 'RENGLON_NO_ES_DESCUENTO',
  RENGLON_DUPLICADO: 'RENGLON_DUPLICADO',
  ALICUOTA_INCOMPATIBLE: 'ALICUOTA_INCOMPATIBLE',
  NETO_DERIVADO_NEGATIVO: 'NETO_DERIVADO_NEGATIVO',
  HUELLA_OBSOLETA: 'HUELLA_OBSOLETA',
})

const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const clavesExactas = (valor, claves) => objetoPlano(valor)
  && Object.keys(valor).sort().join(',') === [...claves].sort().join(',')
const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

const decimalOpcional = (valor) => {
  if (valor === null || valor === undefined || valor === '') return null
  try {
    return decimalDesde(valor)
  } catch {
    return null
  }
}

// Forma de la extensión, sin mirar el documento.
export const interpretacionDescuentosEstructuraValida = (interpretacion) => (
  clavesExactas(interpretacion, ['grupos', 'version'])
  && interpretacion.version === 1
  && Array.isArray(interpretacion.grupos)
  && interpretacion.grupos.every((grupo) => (
    clavesExactas(grupo, ['articuloNumeroLinea', 'huella', 'origen', 'renglonesAbsorbidos'])
    && enteroPositivo(grupo.articuloNumeroLinea)
    && typeof grupo.huella === 'string' && grupo.huella !== ''
    && ORIGENES_AGRUPACION.includes(grupo.origen)
    && Array.isArray(grupo.renglonesAbsorbidos)
    && grupo.renglonesAbsorbidos.length > 0
    && grupo.renglonesAbsorbidos.every((renglon) => (
      clavesExactas(renglon, ['numeroLinea', 'rol'])
      && enteroPositivo(renglon.numeroLinea)
      && renglon.rol === ROL_DESCUENTO_COMERCIAL
    ))
    && new Set(grupo.renglonesAbsorbidos.map((renglon) => renglon.numeroLinea)).size
      === grupo.renglonesAbsorbidos.length
  ))
)

const textoCelda = (valor) => (valor === null || valor === undefined ? '' : String(valor))

// Huella de los valores documentales de los que depende la agrupación. Si Verificación Documental
// o cualquier edición cambia alguno, la agrupación deja de ser válida hasta que se reconfirme.
export const huellaAgrupacionDescuentos = (datos, articuloNumeroLinea, numerosAbsorbidos) => {
  const porNumero = new Map((datos?.lineas ?? []).map((linea) => [linea.numeroLinea, linea]))
  const parte = (numero) => {
    const extraido = porNumero.get(numero)?.extraido
    return `${numero}:${textoCelda(extraido?.netoLinea)}@${textoCelda(extraido?.ivaAlicuota)}`
  }
  const absorbidos = [...numerosAbsorbidos].sort((a, b) => a - b)
  return [parte(articuloNumeroLinea), ...absorbidos.map(parte)].join('|')
}

export const crearGrupoDescuentos = (datos, articuloNumeroLinea, numerosAbsorbidos, origen = 'OPERADOR') => ({
  articuloNumeroLinea,
  renglonesAbsorbidos: [...numerosAbsorbidos]
    .sort((a, b) => a - b)
    .map((numeroLinea) => ({ numeroLinea, rol: ROL_DESCUENTO_COMERCIAL })),
  origen,
  huella: huellaAgrupacionDescuentos(datos, articuloNumeroLinea, numerosAbsorbidos),
})

const alicuotasIguales = (izquierda, derecha) => {
  const a = decimalOpcional(izquierda)
  const b = decimalOpcional(derecha)
  return a !== null && b !== null && a.equals(b)
}

const evaluarGrupo = ({ datos, grupo, porNumero, articulosUsados, renglonesUsados }) => {
  const M = MOTIVOS_AGRUPACION
  const base = {
    articuloNumeroLinea: grupo.articuloNumeroLinea,
    absorbidos: grupo.renglonesAbsorbidos.map((renglon) => renglon.numeroLinea),
  }
  const invalido = (motivo, numeroLinea = null) => ({
    ...base, valido: false, motivo, numeroLinea, descuentoTotal: null,
    descuentoAbsoluto: null, netoDerivado: null,
  })

  const articulo = porNumero.get(grupo.articuloNumeroLinea)
  if (articulo?.tipoLinea !== 'ARTICULO') return invalido(M.ARTICULO_INEXISTENTE)
  if (articulosUsados.has(grupo.articuloNumeroLinea)) return invalido(M.ARTICULO_DUPLICADO)
  const netoArticulo = decimalOpcional(articulo.extraido?.netoLinea)
  if (netoArticulo === null) return invalido(M.ARTICULO_SIN_NETO)

  let total = decimalDesde(0)
  for (const { numeroLinea } of grupo.renglonesAbsorbidos) {
    const renglon = porNumero.get(numeroLinea)
    if (renglon === undefined) return invalido(M.RENGLON_INEXISTENTE, numeroLinea)
    if (renglon.tipoLinea !== 'CONCEPTO') return invalido(M.RENGLON_NO_ES_CONCEPTO, numeroLinea)
    const neto = decimalOpcional(renglon.extraido?.netoLinea)
    if (neto === null || !neto.isNegative() || neto.isZero()) {
      return invalido(M.RENGLON_NO_ES_DESCUENTO, numeroLinea)
    }
    if (renglonesUsados.has(numeroLinea)) return invalido(M.RENGLON_DUPLICADO, numeroLinea)
    if (!alicuotasIguales(articulo.extraido?.ivaAlicuota, renglon.extraido?.ivaAlicuota)) {
      return invalido(M.ALICUOTA_INCOMPATIBLE, numeroLinea)
    }
    total = total.plus(neto)
  }
  if (grupo.huella !== huellaAgrupacionDescuentos(datos, grupo.articuloNumeroLinea, base.absorbidos)) {
    return invalido(M.HUELLA_OBSOLETA)
  }
  // Un neto final cero (bonificación del 100 %) es válido; uno negativo no.
  const netoDerivado = netoArticulo.plus(total)
  if (netoDerivado.isNegative()) return invalido(M.NETO_DERIVADO_NEGATIVO)
  return {
    ...base,
    valido: true,
    motivo: null,
    numeroLinea: null,
    descuentoTotal: decimalAString6(total),
    descuentoAbsoluto: decimalAString6(total.abs()),
    netoDerivado: decimalAString6(netoDerivado),
  }
}

const bloqueoDeColumnas = (datos) => {
  const columnas = datos?.estructuraColumnasEconomicas
  if (!Array.isArray(columnas)) return MOTIVOS_AGRUPACION.ESTRUCTURA_COLUMNAS_INVALIDA
  return columnas.some((columna) => columna?.encabezadoObservado === ENCABEZADO_DESCUENTO_ASOCIADO)
    ? MOTIVOS_AGRUPACION.ENCABEZADO_SINTETICO_EN_COLISION
    : null
}

// Evalúa una interpretación (por omisión la confirmada del documento, o una transitoria recibida)
// contra los renglones. Una agrupación inválida u obsoleta NO absorbe nada: sus renglones siguen
// siendo obligaciones económicas independientes (comportamiento actual).
export const evaluarInterpretacionDescuentos = (
  datos,
  interpretacion = datos?.interpretacionDescuentosConfirmada,
) => {
  const vacio = { grupos: [], absorbidos: new Set(), invalidos: [] }
  if (interpretacion === undefined || interpretacion === null) return vacio
  if (datos?.schemaVersion !== 'compras_documento_v2'
    || !interpretacionDescuentosEstructuraValida(interpretacion)) {
    return {
      ...vacio,
      invalidos: [{ valido: false, motivo: MOTIVOS_AGRUPACION.ESTRUCTURA_INVALIDA }],
    }
  }
  const bloqueo = bloqueoDeColumnas(datos)
  if (bloqueo !== null) {
    const grupos = interpretacion.grupos.map((grupo) => ({
      articuloNumeroLinea: grupo.articuloNumeroLinea,
      absorbidos: grupo.renglonesAbsorbidos.map((renglon) => renglon.numeroLinea),
      valido: false,
      motivo: bloqueo,
      numeroLinea: null,
      descuentoTotal: null,
      descuentoAbsoluto: null,
      netoDerivado: null,
    }))
    return { grupos, absorbidos: new Set(), invalidos: grupos }
  }
  const porNumero = new Map((datos.lineas ?? []).map((linea) => [linea.numeroLinea, linea]))
  const articulosUsados = new Set()
  const renglonesUsados = new Set()
  const grupos = interpretacion.grupos.map((grupo) => {
    const resultado = evaluarGrupo({ datos, grupo, porNumero, articulosUsados, renglonesUsados })
    if (resultado.valido) {
      articulosUsados.add(resultado.articuloNumeroLinea)
      resultado.absorbidos.forEach((numero) => renglonesUsados.add(numero))
    }
    return resultado
  })
  const validos = grupos.filter((grupo) => grupo.valido)
  return {
    grupos,
    absorbidos: new Set(validos.flatMap((grupo) => grupo.absorbidos)),
    invalidos: grupos.filter((grupo) => !grupo.valido),
  }
}

// Vista derivada, sólo en memoria: no muta `datos`, no se persiste y no debe pasar por el
// validador documental V2. Para cada grupo válido:
//  - agrega una columna económica sintética (DESCUENTO_IMPORTE) con una celda por ARTICULO:
//    el descuento en valor absoluto para el artículo asociado y vacío para los demás (el
//    evaluador interpreta la celda vacía de una columna de descuento como 0);
//  - escribe en `extraido.netoLinea` de la copia el neto ya descontado, de modo que el ajuste de
//    precisión se compare contra el neto neto y no devuelva el descuento al importe.
// La columna NETO_LINEA observada (valoresEconomicosObservados) conserva el bruto impreso.
// Si ningún grupo es válido devuelve el mismo documento y `columna: null`.
export const aplicarVistaDerivadaDescuentos = (
  datos,
  interpretacion = datos?.interpretacionDescuentosConfirmada,
) => {
  const evaluacion = evaluarInterpretacionDescuentos(datos, interpretacion)
  const validos = evaluacion.grupos.filter((grupo) => grupo.valido)
  if (validos.length === 0) return { datos, columna: null, evaluacion }

  const vista = structuredClone(datos)
  const ordenColumna = Math.max(
    0,
    ...vista.estructuraColumnasEconomicas.map((columna) => columna.ordenColumna),
  ) + 1
  vista.estructuraColumnasEconomicas.push({
    ordenColumna,
    encabezadoGrupoObservado: null,
    encabezadoObservado: ENCABEZADO_DESCUENTO_ASOCIADO,
    semantica: SEMANTICA_DESCUENTO_ASOCIADO,
    clasificacionSemantica: 'INFERIDA_DOCUMENTO',
    fundamento: 'Descuento comercial asociado mediante una agrupación confirmada de renglones.',
  })
  const porArticulo = new Map(validos.map((grupo) => [grupo.articuloNumeroLinea, grupo]))
  for (const linea of vista.lineas) {
    if (linea.tipoLinea !== 'ARTICULO') continue
    const grupo = porArticulo.get(linea.numeroLinea)
    linea.extraido.valoresEconomicosObservados = [
      ...(linea.extraido.valoresEconomicosObservados ?? []),
      {
        ordenColumna,
        valorObservado: null,
        valorDecimal: grupo === undefined ? null : grupo.descuentoAbsoluto,
      },
    ]
    if (grupo !== undefined) linea.extraido.netoLinea = grupo.netoDerivado
  }
  return { datos: vista, columna: { encabezado: ENCABEZADO_DESCUENTO_ASOCIADO, ordenColumna }, evaluacion }
}

// Indica si una regla económica referencia la columna sintética de descuento asociado. Una regla
// así sólo tiene sentido mientras exista una agrupación vigente que la materialice.
export const reglaReferenciaDescuentoAsociado = (regla) => (
  objetoPlano(regla)
  && (regla.encabezado === ENCABEZADO_DESCUENTO_ASOCIADO
    || (Array.isArray(regla.tokens)
      && regla.tokens.some((token) => token?.encabezado === ENCABEZADO_DESCUENTO_ASOCIADO)))
)

// Regla PRECIO_COSTO canónica para la vista derivada: NETO_LINEA [TOTAL_LINEA] − descuento
// asociado [TOTAL_LINEA]. Exige una única columna NETO_LINEA con encabezado real y único; si no se
// cumple devuelve "no aplicable" en lugar de elegir una columna arbitraria.
export const reglaPrecioCostoCanonicaDescuentos = (vista) => {
  const noAplicable = (motivo) => ({ aplicable: false, motivo, regla: null })
  if (vista?.columna == null) return noAplicable('SIN_DESCUENTOS_ASOCIADOS')
  const columnas = (vista.datos?.estructuraColumnasEconomicas ?? [])
    .filter((columna) => columna.ordenColumna !== vista.columna.ordenColumna)
  const netas = columnas.filter((columna) => columna.semantica === 'NETO_LINEA')
  if (netas.length !== 1) return noAplicable('NETO_LINEA_NO_UNICA')
  const encabezado = netas[0].encabezadoObservado
  if (typeof encabezado !== 'string' || encabezado === ''
    || columnas.filter((columna) => columna.encabezadoObservado === encabezado).length !== 1) {
    return noAplicable('ENCABEZADO_NETO_LINEA_NO_UNICO')
  }
  return {
    aplicable: true,
    motivo: null,
    regla: {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [
        { tipo: 'COLUMNA', encabezado, magnitudValor: 'TOTAL_LINEA' },
        { tipo: 'OPERADOR', valor: '-' },
        { tipo: 'COLUMNA', encabezado: vista.columna.encabezado, magnitudValor: 'TOTAL_LINEA' },
      ],
    },
  }
}
