import {
  OPENAI_CONTEXTUAL_MODEL,
  obtenerOpenAIContextualConfig,
} from '../config/openaiContextualConfig.js'
import { decimalDesde } from '../utils/decimalCompras.js'
import {
  ROL_DESCUENTO_COMERCIAL,
  aplicarVistaDerivadaDescuentos,
  crearGrupoDescuentos,
  evaluarInterpretacionDescuentos,
  reglaPrecioCostoCanonicaDescuentos,
} from '../utils/descuentosComercialesAbsorbidos.js'
import { crearClienteOpenAIContextual } from './clienteOpenAIContextual.js'
import { diagnosticoSeguroOpenAI } from './iaContextualOperacion.js'

// Interpretación económica contextual: la IA propone qué renglones documentales componen una misma
// línea económica; SES reconstruye y verifica asociaciones, regla e importes con aritmética Decimal.
// La salida de la IA nunca es autoridad económica: sólo se traducen al contrato interno las
// asociaciones que SES puede demostrar, y los costos los calcula siempre el evaluador SES.

export const NOMBRE_SCHEMA_CONTEXTUAL = 'propuesta_lineas_economicas_ses_v2'
export const TOLERANCIA_CENTAVO = decimalDesde('0.01')

export const CODIGO_ERROR_TIEMPO_AGOTADO = 'OPENAI_TIMEOUT'

export class InterpretacionContextualError extends Error {
  constructor(codigo, mensaje, status = 502) {
    super(mensaje)
    this.name = 'InterpretacionContextualError'
    this.code = codigo
    this.status = status
  }
}

// ───────────────────────────── contexto, instrucciones y esquema ─────────────────────────────

export const CONTEXTO_SES = Object.freeze({
  descripcion: 'Contexto general de SES para ingresar artículos de un comprobante de compra.',
  reglas: [
    'SES lleva stock y costo de cada artículo en su unidad de inventario SES (la unidad mínima con la que registra existencias).',
    'Cantidad SES: cantidad del artículo expresada en su unidad de inventario SES. Sólo puede darse por igual a la cantidad impresa si el documento o este contexto justifican la equivalencia; si no está demostrada, indicarlo.',
    'Precio Unitario SES: costo unitario neto de IVA por unidad de inventario SES, es decir, importe neto de la línea dividido por la Cantidad SES.',
    'Importe neto de línea: importe de la línea económica neto de IVA y después de los descuentos o bonificaciones que le correspondan.',
    'Cuando el pie discrimina el IVA por separado, los importes de los renglones están netos de IVA.',
    'Los valores del documento son los impresos; un importe negativo reduce el costo. SES verifica luego todas las propuestas con aritmética decimal exacta de seis decimales.',
    'Cada renglón impreso debe quedar asignado exactamente una vez, sin omitir ni duplicar importes.',
  ],
})

export const INSTRUCCIONES_CONTEXTUALES = `Interpretá estos renglones documentales y proponé las líneas económicas necesarias para ingresar los artículos en SES.

Determiná para cada línea económica:
- Qué renglones originales la componen y el rol de cada uno.
- Descripción del artículo.
- Cantidad SES, cuando pueda determinarse.
- Precio unitario SES antes de descuentos.
- Descuento total asociado.
- Precio unitario SES neto del descuento.
- Importe neto de línea.

Reglas:
- Conservá la trazabilidad hacia los renglones originales mediante su número.
- Asigná un rol a cada renglón de origen: ARTICULO, DESCUENTO_COMERCIAL (reduce el costo del artículo al que corresponde) u OTRO. No marques como descuento comercial un importe negativo que sea otra cosa (devolución, ajuste, percepción).
- No crees artículos ficticios a partir de descuentos.
- No omitas ni dupliques importes.
- Si existen interpretaciones alternativas, declaralas en ambiguedades indicando en afecta si se refieren a ASOCIACION_RENGLONES, IMPORTES, CANTIDAD_O_PRESENTACION u OTRA.
- requiereOperador y la confianza BAJA se reservan para dudas sobre qué renglones componen la línea o sobre sus importes; la equivalencia de la Cantidad SES se informa en equivalenciaCantidadSES y no activa requiereOperador.
- No inventes unidades SES ni presentaciones que no estén justificadas por el contexto.
- Distinguí la cantidad documental (impresa) de la Cantidad SES; si la equivalencia no está demostrada, indicalo en equivalenciaCantidadSES.
- Usá strings decimales con punto y null para lo que no pueda determinarse.
- Sé breve: justificaciones y observaciones de una oración.
- La salida debe cumplir estrictamente el JSON Schema solicitado.`

const textoNulo = { type: ['string', 'null'] }
export const ESQUEMA_RESPUESTA_CONTEXTUAL = {
  type: 'object',
  additionalProperties: false,
  required: ['estado', 'lineasEconomicas', 'renglonesSinAsignar', 'ambiguedades', 'requiereOperador'],
  properties: {
    estado: { type: 'string', enum: ['RESUELTO', 'PARCIAL', 'NO_SE_PUEDE_INFERIR'] },
    lineasEconomicas: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'idPropuesto', 'renglonesOrigen', 'rolesRenglones', 'descripcion', 'cantidadDocumental',
          'precioUnitarioImpreso', 'cantidadSES', 'equivalenciaCantidadSES',
          'justificacionCantidadSES', 'precioUnitarioAntesDescuento', 'descuentoTotal',
          'precioUnitarioNeto', 'importeNeto', 'confianza', 'requiereOperador',
        ],
        properties: {
          idPropuesto: { type: 'string' },
          renglonesOrigen: { type: 'array', items: { type: 'integer' } },
          rolesRenglones: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['renglon', 'rol'],
              properties: {
                renglon: { type: 'integer' },
                rol: { type: 'string', enum: ['ARTICULO', 'DESCUENTO_COMERCIAL', 'OTRO'] },
              },
            },
          },
          descripcion: { type: 'string' },
          cantidadDocumental: textoNulo,
          precioUnitarioImpreso: textoNulo,
          cantidadSES: textoNulo,
          equivalenciaCantidadSES: {
            type: 'string',
            enum: ['DEMOSTRADA_POR_DOCUMENTO', 'SUPUESTA_UNIDAD_IMPRESA', 'NO_DETERMINABLE'],
          },
          justificacionCantidadSES: { type: 'string' },
          precioUnitarioAntesDescuento: textoNulo,
          descuentoTotal: textoNulo,
          precioUnitarioNeto: textoNulo,
          importeNeto: textoNulo,
          confianza: { type: 'string', enum: ['ALTA', 'MEDIA', 'BAJA'] },
          requiereOperador: { type: 'boolean' },
        },
      },
    },
    renglonesSinAsignar: { type: 'array', items: { type: 'integer' } },
    ambiguedades: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['descripcion', 'renglones', 'afecta'],
        properties: {
          descripcion: { type: 'string' },
          renglones: { type: 'array', items: { type: 'integer' } },
          afecta: {
            type: 'string',
            enum: ['ASOCIACION_RENGLONES', 'IMPORTES', 'CANTIDAD_O_PRESENTACION', 'OTRA'],
          },
        },
      },
    },
    requiereOperador: { type: 'boolean' },
  },
}

// ───────────────────────────── evidencia documental ─────────────────────────────

const decimalOpcional = (valor) => {
  if (valor === null || valor === undefined || String(valor).trim() === '') return null
  try {
    return decimalDesde(String(valor).trim())
  } catch {
    return null
  }
}
const dos = (decimal) => decimal.toDecimalPlaces(2).toFixed(2)

export const documentoTieneEvidenciaDeColumnas = (datos) => (
  Array.isArray(datos?.estructuraColumnasDetalle)
  && datos.estructuraColumnasDetalle.length > 0
  && Array.isArray(datos?.lineas)
  && datos.lineas.length > 0
  && datos.lineas.every((linea) => Array.isArray(linea?.extraido?.valoresColumnasDetalleObservados))
)

// Renglones CONCEPTO con importe negativo: candidatos a descuentos comerciales asociables.
export const renglonesNegativos = (datos) => (datos?.lineas ?? []).filter((linea) => {
  const neto = decimalOpcional(linea?.extraido?.netoLinea)
  return linea?.tipoLinea === 'CONCEPTO' && neto !== null && neto.isNegative() && !neto.isZero()
})

// Snapshot enviado a la IA: sólo lo impreso (encabezados, celdas, pie) y definiciones generales de
// SES. No incluye clasificaciones, semánticas ni resoluciones de Review ni resultados esperados.
export const construirEvidenciaContextual = (datos) => {
  const columnas = (datos.estructuraColumnasDetalle ?? []).map((columna) => ({
    columna: columna.ordenColumna,
    encabezadoImpreso: columna.encabezadoObservado,
  }))
  const encabezadoPorColumna = new Map(columnas.map((c) => [c.columna, c.encabezadoImpreso]))
  const tipo = [datos.tipoDocumento?.categoriaExtraida, datos.tipoDocumento?.letraExtraida]
    .filter(Boolean).join(' ')
  return {
    evidenciaDocumental: {
      comprobante: { tipo: tipo || null, fechaEmision: datos.encabezado?.fechaEmision ?? null },
      columnasImpresas: columnas,
      renglones: datos.lineas.map((linea) => ({
        renglon: linea.numeroLinea,
        celdas: linea.extraido.valoresColumnasDetalleObservados.map((celda) => ({
          columna: celda.ordenColumna,
          encabezadoImpreso: encabezadoPorColumna.get(celda.ordenColumna) ?? null,
          valorImpreso: celda.valorObservado,
          valorNumerico: celda.valorDecimal,
        })),
      })),
      pie: {
        netoGravado: datos.totalesExtraidos?.netoGravado ?? null,
        iva: datos.totalesExtraidos?.iva ?? null,
        totalImpreso: datos.totalesExtraidos?.total ?? null,
        conceptosImpresos: (datos.conceptosPieObservados ?? []).map((concepto) => ({
          etiquetaImpresa: concepto.etiquetaObservada,
          valorImpreso: concepto.valorObservado,
          valorNumerico: concepto.valorDecimal,
        })),
      },
    },
    contextoSES: CONTEXTO_SES,
  }
}

// ───────────────────────────── verificación determinística ─────────────────────────────

const bloqueo = (codigo, mensaje, renglones = []) => ({ codigo, mensaje, renglones })

const CAMPOS_DECIMALES_IA = [
  'cantidadDocumental', 'precioUnitarioImpreso', 'cantidadSES', 'precioUnitarioAntesDescuento',
  'descuentoTotal', 'precioUnitarioNeto', 'importeNeto',
]

// Parseo seguro de un decimal textual proveniente de la IA: nunca lanza.
export const aDecimalSeguro = (valor) => decimalOpcional(valor)

const estructuraRespuestaValida = (respuesta) => (
  respuesta != null && typeof respuesta === 'object'
  && ['RESUELTO', 'PARCIAL', 'NO_SE_PUEDE_INFERIR'].includes(respuesta.estado)
  && typeof respuesta.requiereOperador === 'boolean'
  && Array.isArray(respuesta.lineasEconomicas)
  && respuesta.lineasEconomicas.every((linea) => (
    linea != null && typeof linea === 'object' && typeof linea.idPropuesto === 'string'
    && Array.isArray(linea.renglonesOrigen)
    && linea.renglonesOrigen.every(Number.isSafeInteger)
    && Array.isArray(linea.rolesRenglones)
    && linea.rolesRenglones.every((rol) => rol != null && Number.isSafeInteger(rol.renglon))
  ))
  && Array.isArray(respuesta.renglonesSinAsignar)
  && respuesta.renglonesSinAsignar.every(Number.isSafeInteger)
  && Array.isArray(respuesta.ambiguedades)
  && respuesta.ambiguedades.every((a) => a != null && Array.isArray(a.renglones))
)

// Todo decimal textual que la IA informa debe ser un decimal válido (o null).
const decimalesInvalidosEnRespuesta = (respuesta) => respuesta.lineasEconomicas.flatMap((linea) => (
  CAMPOS_DECIMALES_IA
    .filter((campo) => linea[campo] !== null && linea[campo] !== undefined
      && decimalOpcional(linea[campo]) === null)
    .map((campo) => `${linea.idPropuesto || '(sin id)'}.${campo}`)
))

const respuestaInvalida = (datos, mensaje) => ({
  estado: 'NO_APLICABLE',
  interpretacionDescuentos: null,
  reglaPrecioCosto: null,
  grupos: [],
  cobertura: null,
  descuentosSinAsociar: renglonesNegativos(datos).map((l) => l.numeroLinea),
  bloqueos: [bloqueo('RESPUESTA_IA_INVALIDA', mensaje)],
  advertencias: [],
})

const repetidos = (lista) => {
  const conteo = new Map()
  for (const valor of lista) conteo.set(valor, (conteo.get(valor) ?? 0) + 1)
  return [...conteo.entries()].filter(([, veces]) => veces > 1).map(([valor]) => valor)
}

// Traduce la propuesta de la IA al contrato interno sólo cuando SES puede demostrarla. Devuelve la
// interpretación candidata (u null), la regla canónica y la lista de motivos que bloquean su
// aplicación. No calcula costos: eso lo hace el evaluador SES con la interpretación y la regla.
// Sólo una respuesta RESUELTA y sin requiereOperador puede terminar como APLICABLE.
export const verificarPropuestaContextual = ({ datos, respuesta }) => {
  if (!estructuraRespuestaValida(respuesta)) {
    return respuestaInvalida(datos, 'La respuesta de la IA no cumple el contrato esperado')
  }
  const decimalesInvalidos = decimalesInvalidosEnRespuesta(respuesta)
  if (decimalesInvalidos.length > 0) {
    return respuestaInvalida(
      datos,
      `La respuesta de la IA contiene valores decimales inválidos: ${decimalesInvalidos.join(', ')}`,
    )
  }
  const bloqueos = []
  const advertencias = []
  const porNumero = new Map(datos.lineas.map((linea) => [linea.numeroLinea, linea]))
  const numerosNegativos = new Set(renglonesNegativos(datos).map((linea) => linea.numeroLinea))
  const lineasIA = respuesta.lineasEconomicas
  const lineasInvalidas = new Set()
  const invalidar = (lineas) => lineas.forEach((linea) => lineasInvalidas.add(linea))

  // Partición exacta: cada renglón original aparece una única vez, asignado a una línea o
  // declarado sin asignar. Se cuentan las apariciones sin colapsar duplicados.
  const apariciones = new Map()
  const aparicion = (numero) => {
    if (!apariciones.has(numero)) apariciones.set(numero, { lineas: [], sinAsignar: 0 })
    return apariciones.get(numero)
  }
  for (const linea of lineasIA) {
    if (linea.renglonesOrigen.length === 0) {
      bloqueos.push(bloqueo('LINEA_SIN_RENGLONES', `La línea ${linea.idPropuesto} no tiene renglones de origen`))
      invalidar([linea])
    }
    const repetidosEnLinea = repetidos(linea.renglonesOrigen)
    if (repetidosEnLinea.length > 0) {
      bloqueos.push(bloqueo(
        'RENGLON_REPETIDO_EN_LINEA',
        `La línea ${linea.idPropuesto} repite renglones de origen`,
        repetidosEnLinea,
      ))
      invalidar([linea])
    }
    for (const numero of new Set(linea.renglonesOrigen)) aparicion(numero).lineas.push(linea)
  }
  for (const numero of respuesta.renglonesSinAsignar) aparicion(numero).sinAsignar += 1

  const idsInvalidos = lineasIA.filter((linea) => linea.idPropuesto.trim() === '')
  if (idsInvalidos.length > 0) {
    bloqueos.push(bloqueo('IDPROPUESTO_INVALIDO', 'Hay líneas con idPropuesto vacío'))
    invalidar(idsInvalidos)
  }
  const idsRepetidos = repetidos(lineasIA.map((linea) => linea.idPropuesto.trim()).filter(Boolean))
  if (idsRepetidos.length > 0) {
    bloqueos.push(bloqueo('IDPROPUESTO_DUPLICADO', `Hay idPropuesto repetidos: ${idsRepetidos.join(', ')}`))
    invalidar(lineasIA.filter((linea) => idsRepetidos.includes(linea.idPropuesto.trim())))
  }

  const entradas = [...apariciones.entries()]
  const duplicados = entradas.filter(([, a]) => a.lineas.length > 1).map(([n]) => n)
  const sinAsignarRepetidos = entradas.filter(([, a]) => a.sinAsignar > 1).map(([n]) => n)
  const asignadosYSinAsignar = entradas
    .filter(([, a]) => a.lineas.length > 0 && a.sinAsignar > 0).map(([n]) => n)
  const inexistentes = entradas.filter(([n]) => !porNumero.has(n)).map(([n]) => n)
  const perdidos = datos.lineas.map((l) => l.numeroLinea).filter((n) => !apariciones.has(n))
  if (perdidos.length > 0) bloqueos.push(bloqueo('COBERTURA_INCOMPLETA', 'Hay renglones que la IA no asignó ni declaró sin asignar', perdidos))
  if (duplicados.length > 0) bloqueos.push(bloqueo('RENGLONES_DUPLICADOS', 'Hay renglones asignados a más de una línea económica', duplicados))
  if (sinAsignarRepetidos.length > 0) bloqueos.push(bloqueo('SIN_ASIGNAR_DUPLICADO', 'Hay renglones declarados más de una vez sin asignar', sinAsignarRepetidos))
  if (asignadosYSinAsignar.length > 0) bloqueos.push(bloqueo('RENGLON_ASIGNADO_Y_SIN_ASIGNAR', 'Hay renglones asignados a una línea y declarados sin asignar', asignadosYSinAsignar))
  if (inexistentes.length > 0) bloqueos.push(bloqueo('RENGLONES_INEXISTENTES', 'La IA referenció renglones que no existen en el documento', inexistentes))
  for (const [numero, a] of entradas) {
    if (duplicados.includes(numero) || asignadosYSinAsignar.includes(numero) || inexistentes.includes(numero)) {
      invalidar(a.lineas)
    }
  }
  const cobertura = {
    renglonesOriginales: datos.lineas.length,
    renglonesPerdidos: perdidos,
    renglonesDuplicados: duplicados,
    renglonesInexistentes: inexistentes,
    renglonesSinAsignarDeclarados: respuesta.renglonesSinAsignar,
    renglonesSinAsignarRepetidos: sinAsignarRepetidos,
    renglonesAsignadosYSinAsignar: asignadosYSinAsignar,
  }

  // rolesRenglones debe corresponder exactamente con renglonesOrigen y con el rol que SES espera.
  const rolEsperado = (fila) => {
    if (fila.tipoLinea === 'ARTICULO') return 'ARTICULO'
    return numerosNegativos.has(fila.numeroLinea) ? ROL_DESCUENTO_COMERCIAL : 'OTRO'
  }
  for (const linea of lineasIA) {
    const numerosRoles = linea.rolesRenglones.map((rol) => rol.renglon)
    const rolesRepetidos = repetidos(numerosRoles)
    const faltantes = linea.renglonesOrigen.filter((n) => !numerosRoles.includes(n))
    const extra = numerosRoles.filter((n) => !linea.renglonesOrigen.includes(n))
    if (rolesRepetidos.length > 0) {
      bloqueos.push(bloqueo('ROLES_DUPLICADOS', `La línea ${linea.idPropuesto} asigna más de un rol al mismo renglón`, rolesRepetidos))
      invalidar([linea])
    }
    if (faltantes.length > 0) {
      bloqueos.push(bloqueo('ROLES_FALTANTES', `La línea ${linea.idPropuesto} no asigna rol a todos sus renglones`, faltantes))
      invalidar([linea])
    }
    if (extra.length > 0) {
      bloqueos.push(bloqueo('ROLES_EXTRA', `La línea ${linea.idPropuesto} asigna roles a renglones que no son de origen`, extra))
      invalidar([linea])
    }
    if (rolesRepetidos.length > 0 || faltantes.length > 0 || extra.length > 0) continue
    const incorrectos = linea.rolesRenglones
      .filter((rol) => porNumero.has(rol.renglon) && rol.rol !== rolEsperado(porNumero.get(rol.renglon)))
    if (incorrectos.length > 0) {
      const sobreDescuentos = incorrectos.some((rol) => numerosNegativos.has(rol.renglon))
      bloqueos.push(bloqueo(
        sobreDescuentos ? 'ROL_NO_DESCUENTO_COMERCIAL' : 'ROL_NO_ESPERADO',
        `La IA asignó a la línea ${linea.idPropuesto} un rol distinto del que SES espera`,
        incorrectos.map((rol) => rol.renglon),
      ))
      invalidar([linea])
    }
  }

  const ambiguedadesBloqueantes = respuesta.ambiguedades.filter(
    (a) => ['ASOCIACION_RENGLONES', 'IMPORTES', 'OTRA'].includes(a.afecta),
  )
  for (const ambiguedad of respuesta.ambiguedades) {
    if (!ambiguedadesBloqueantes.includes(ambiguedad)) {
      advertencias.push(bloqueo('AMBIGUEDAD_INFORMADA', ambiguedad.descripcion, ambiguedad.renglones))
    }
  }

  // Líneas candidatas a grupo: un ARTICULO más uno o varios CONCEPTO negativos.
  const candidatas = []
  const gruposVerificados = []
  for (const linea of lineasIA) {
    if (lineasInvalidas.has(linea)) continue
    const filas = linea.renglonesOrigen.map((n) => porNumero.get(n))
    if (filas.some((fila) => fila === undefined) || linea.renglonesOrigen.length < 2) continue
    const articulos = filas.filter((fila) => fila.tipoLinea === 'ARTICULO')
    const negativos = filas.filter((fila) => numerosNegativos.has(fila.numeroLinea))
    const resultado = {
      idPropuesto: linea.idPropuesto,
      articuloNumeroLinea: articulos[0]?.numeroLinea ?? null,
      renglonesAbsorbidos: negativos.map((fila) => fila.numeroLinea),
      renglonesOrigen: linea.renglonesOrigen,
      valido: false,
      motivos: [],
      advertencias: [],
    }
    gruposVerificados.push(resultado)
    if (articulos.length !== 1 || negativos.length !== filas.length - 1) {
      resultado.motivos.push('COMPOSICION_NO_SOPORTADA')
      bloqueos.push(bloqueo(
        'COMPOSICION_NO_SOPORTADA',
        `La línea ${linea.idPropuesto} no es un artículo con descuentos negativos asociados`,
        linea.renglonesOrigen,
      ))
      continue
    }
    if (linea.requiereOperador === true || linea.confianza === 'BAJA') {
      resultado.motivos.push('IA_REQUIERE_OPERADOR')
      bloqueos.push(bloqueo(
        'IA_REQUIERE_OPERADOR',
        `La IA no está segura de la asociación de ${linea.idPropuesto}`,
        linea.renglonesOrigen,
      ))
      continue
    }
    const ambiguas = ambiguedadesBloqueantes.filter(
      (a) => a.renglones.some((n) => linea.renglonesOrigen.includes(n)),
    )
    if (ambiguas.length > 0) {
      resultado.motivos.push('AMBIGUEDAD_DECLARADA')
      bloqueos.push(bloqueo('AMBIGUEDAD_DECLARADA', ambiguas[0].descripcion, linea.renglonesOrigen))
      continue
    }
    // Importes de la IA contrastados con los renglones (SES reconstruye; la IA no es autoridad).
    const sumaNegativos = negativos.reduce((t, f) => t.plus(decimalOpcional(f.extraido.netoLinea)), decimalDesde(0))
    const netoArticulo = decimalOpcional(articulos[0].extraido.netoLinea)
    const importeIA = decimalOpcional(linea.importeNeto)
    const descuentoIA = decimalOpcional(linea.descuentoTotal)
    if (netoArticulo === null
      || importeIA === null || importeIA.minus(netoArticulo.plus(sumaNegativos)).abs().gt(TOLERANCIA_CENTAVO)
      || descuentoIA === null || descuentoIA.abs().minus(sumaNegativos.abs()).abs().gt(TOLERANCIA_CENTAVO)) {
      resultado.motivos.push('IMPORTES_NO_RECONSTRUIDOS')
      bloqueos.push(bloqueo(
        'IMPORTES_NO_RECONSTRUIDOS',
        `Los importes que propone la IA para ${linea.idPropuesto} no coinciden con los renglones`,
        linea.renglonesOrigen,
      ))
      continue
    }
    const ordenados = [...linea.renglonesOrigen].sort((a, b) => a - b)
    const contiguos = ordenados.every((n, i) => i === 0 || n === ordenados[i - 1] + 1)
    if (!contiguos) {
      resultado.advertencias.push('RENGLONES_NO_CONTIGUOS')
      advertencias.push(bloqueo('RENGLONES_NO_CONTIGUOS', `Los renglones de ${linea.idPropuesto} no son contiguos`, linea.renglonesOrigen))
    }
    candidatas.push({ resultado, articulo: articulos[0].numeroLinea, negativos: resultado.renglonesAbsorbidos })
  }

  // El módulo compartido valida tipos, signo, alícuota, duplicados, huella y neto final.
  let interpretacion = null
  if (candidatas.length > 0) {
    const propuesta = {
      version: 1,
      grupos: candidatas.map(({ articulo, negativos }) => crearGrupoDescuentos(datos, articulo, negativos, 'IA')),
    }
    const evaluacion = evaluarInterpretacionDescuentos(datos, propuesta)
    if (evaluacion.grupos.length === 0) {
      bloqueos.push(bloqueo('ESTRUCTURA_INVALIDA', 'La interpretación propuesta no tiene una estructura válida'))
    }
    const validos = []
    evaluacion.grupos.forEach((grupo, indice) => {
      const { resultado } = candidatas[indice]
      if (grupo.valido) {
        resultado.valido = true
        resultado.descuentoTotal = grupo.descuentoTotal
        resultado.netoDerivado = grupo.netoDerivado
        validos.push(propuesta.grupos[indice])
      } else {
        resultado.motivos.push(grupo.motivo)
        bloqueos.push(bloqueo(
          grupo.motivo,
          `La asociación propuesta para ${resultado.idPropuesto} no es válida (${grupo.motivo})`,
          resultado.renglonesOrigen,
        ))
      }
    })
    if (validos.length > 0) interpretacion = { version: 1, grupos: validos }
  }

  // Descuentos negativos que ninguna asociación verificada absorbe: siguen siendo obligaciones.
  const absorbidos = new Set(interpretacion?.grupos.flatMap((g) => g.renglonesAbsorbidos.map((r) => r.numeroLinea)))
  const descuentosSinAsociar = [...numerosNegativos].filter((n) => !absorbidos.has(n))
  if (interpretacion !== null && descuentosSinAsociar.length > 0) {
    bloqueos.push(bloqueo(
      'DESCUENTOS_SIN_ASOCIAR',
      'Hay renglones negativos que ninguna asociación verificada absorbe',
      descuentosSinAsociar,
    ))
  }

  // Regla canónica: sin ella la interpretación no puede aplicarse ni previsualizarse.
  let reglaPrecioCosto = null
  if (interpretacion !== null) {
    const regla = reglaPrecioCostoCanonicaDescuentos(aplicarVistaDerivadaDescuentos(datos, interpretacion))
    if (regla.aplicable) reglaPrecioCosto = regla.regla
    else {
      bloqueos.push(bloqueo('REGLA_CANONICA_NO_DISPONIBLE', `No se puede construir la regla canónica (${regla.motivo})`))
    }
  }

  // Estado global de la respuesta: sólo RESUELTO y sin requiereOperador puede aplicarse.
  if (respuesta.estado === 'NO_SE_PUEDE_INFERIR') {
    bloqueos.push(bloqueo('IA_NO_PUDO_INFERIR', 'La IA informó que no puede inferir la interpretación'))
  } else if (respuesta.estado === 'PARCIAL') {
    bloqueos.push(bloqueo('IA_RESPUESTA_PARCIAL', 'La IA informó una interpretación parcial'))
  }
  if (respuesta.requiereOperador !== false) {
    bloqueos.push(bloqueo('IA_REQUIERE_OPERADOR_GLOBAL', 'La IA indicó que la interpretación requiere intervención del operador'))
  }

  // Conciliación informativa: la suma de importes netos de la IA contra el neto del pie.
  const sumaIA = lineasIA.reduce((t, l) => t.plus(decimalOpcional(l.importeNeto) ?? 0), decimalDesde(0))
  const netoPie = decimalOpcional(datos.totalesExtraidos?.netoGravado)
  if (netoPie !== null && perdidos.length === 0 && respuesta.renglonesSinAsignar.length === 0
    && netoPie.minus(sumaIA).abs().gt(TOLERANCIA_CENTAVO)) {
    advertencias.push(bloqueo(
      'SUMA_IA_NO_CIERRA_CON_EL_PIE',
      `La suma de importes netos de la IA (${dos(sumaIA)}) no coincide con el neto gravado del pie (${dos(netoPie)})`,
    ))
  }

  const aplicable = interpretacion !== null && reglaPrecioCosto !== null && bloqueos.length === 0
  // Sin regla canónica la propuesta no puede aplicarse ni previsualizarse: no es aplicable.
  const estado = aplicable ? 'APLICABLE'
    : (interpretacion !== null && reglaPrecioCosto !== null ? 'PARCIAL' : 'NO_APLICABLE')
  return {
    estado,
    interpretacionDescuentos: aplicable ? interpretacion : null,
    reglaPrecioCosto: aplicable ? reglaPrecioCosto : null,
    grupos: gruposVerificados,
    cobertura,
    descuentosSinAsociar,
    bloqueos,
    advertencias,
  }
}

// ───────────────────────────── llamada a OpenAI ─────────────────────────────

// Compartidas con la interpretación integral: mismo contrato de errores y de salida estructurada.
export const traducirErrorOpenAI = (error) => {
  if (error instanceof InterpretacionContextualError) return error
  const traducido = traducirErrorProveedor(error)
  // Sólo metadatos acotados del proveedor (status/type/request_id) para el log; nunca el mensaje.
  traducido.diagnostico = diagnosticoSeguroOpenAI(error)
  return traducido
}

const traducirErrorProveedor = (error) => {
  if (error?.status === 401 || error?.status === 403) {
    return new InterpretacionContextualError(
      'OPENAI_AUTH_ERROR', 'No se pudo autenticar el servicio de interpretación económica', 503,
    )
  }
  if (error?.status === 429) {
    return new InterpretacionContextualError(
      'OPENAI_RATE_LIMIT', 'El servicio de interpretación económica no está disponible temporalmente', 503,
    )
  }
  if (error?.name === 'APIConnectionTimeoutError') {
    return new InterpretacionContextualError(
      CODIGO_ERROR_TIEMPO_AGOTADO, 'El servicio de interpretación económica excedió el tiempo máximo', 504,
    )
  }
  return new InterpretacionContextualError(
    'OPENAI_ERROR', 'Falló el servicio de interpretación económica', 502,
  )
}

export const obtenerTextoEstructurado = (response) => {
  if (response?.status === 'incomplete') {
    throw new InterpretacionContextualError('OPENAI_INCOMPLETE', 'La interpretación económica quedó incompleta')
  }
  if (response?.status !== 'completed') {
    throw new InterpretacionContextualError('OPENAI_INVALID_STATUS', 'La interpretación económica no se completó')
  }
  const contenidos = (response.output ?? [])
    .filter((item) => item?.type === 'message')
    .flatMap((item) => item.content ?? [])
  if (contenidos.some((content) => content?.type === 'refusal')) {
    throw new InterpretacionContextualError('OPENAI_REFUSAL', 'El servicio no pudo procesar el documento', 422)
  }
  const texto = contenidos.find((content) => content?.type === 'output_text')?.text
    ?? (typeof response.output_text === 'string' ? response.output_text : null)
  if (typeof texto !== 'string' || texto.trim() === '') {
    throw new InterpretacionContextualError('OPENAI_EMPTY_OUTPUT', 'El servicio no devolvió una interpretación estructurada')
  }
  return texto
}

export const crearServicioInterpretacionContextual = ({
  obtenerConfig = obtenerOpenAIContextualConfig,
  crearCliente = crearClienteOpenAIContextual,
  ahora = () => Date.now(),
} = {}) => ({
  // Una única inferencia, sin reintentos. No escribe en la base ni confirma nada.
  consultarIA: async ({ datos }) => {
    // Todo lo que puede lanzar (configuración, evidencia, cliente, transporte, interpretación) queda
    // dentro del try: ninguna excepción cruda sale; se traduce sin message, stack, cause ni body.
    let cliente = null
    try {
      const config = obtenerConfig()
      if (!config.apiKey) {
        throw new InterpretacionContextualError(
          'OPENAI_NOT_CONFIGURED', 'La interpretación económica con IA no está configurada', 503,
        )
      }
      const evidencia = construirEvidenciaContextual(datos)
      cliente = crearCliente({ apiKey: config.apiKey, timeoutMs: config.timeoutMs })
      const inicio = ahora()
      const response = await cliente.responses.create({
        model: config.model ?? OPENAI_CONTEXTUAL_MODEL,
        reasoning: { effort: config.reasoningEffort },
        instructions: INSTRUCCIONES_CONTEXTUALES,
        input: [{
          role: 'user',
          content: [{ type: 'input_text', text: `Evidencia y contexto:\n${JSON.stringify(evidencia)}` }],
        }],
        text: {
          format: {
            type: 'json_schema', name: NOMBRE_SCHEMA_CONTEXTUAL, strict: true, schema: ESQUEMA_RESPUESTA_CONTEXTUAL,
          },
        },
        max_output_tokens: config.maxOutputTokens,
        store: false,
      })
      const texto = obtenerTextoEstructurado(response)
      let respuesta
      try {
        respuesta = JSON.parse(texto)
      } catch {
        throw new InterpretacionContextualError('OPENAI_INVALID_JSON', 'La interpretación económica no es un JSON válido')
      }
      return {
        respuesta,
        metadatos: {
          modelo: response.model ?? config.model,
          razonamiento: config.reasoningEffort,
          duracionMs: ahora() - inicio,
          usage: response.usage ?? null,
        },
        // Request ID HTTP exitoso del SDK (no es response.id): sólo para el log, fuera de los metadatos.
        requestIdProveedor: typeof response._request_id === 'string' ? response._request_id : null,
      }
    } catch (error) {
      throw traducirErrorOpenAI(error)
    } finally {
      await cliente?.cerrar?.()?.catch?.(() => {})
    }
  },
})
