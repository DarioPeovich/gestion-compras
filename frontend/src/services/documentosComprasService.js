import { ENCABEZADO_DESCUENTO_ASOCIADO, interpretacionDescuentosEstructuraValida } from '../utils/descuentosComercialesAbsorbidos.js'
import { apiClient } from './apiClient.js'

export class DocumentosComprasServiceError extends Error {
  constructor(message, status = null, code = null) {
    super(message)
    this.name = 'DocumentosComprasServiceError'
    this.status = status
    this.code = code
  }
}

const leerJson = async (response, mensajePredeterminado) => {
  let data

  try {
    data = await response.json()
  } catch {
    throw new DocumentosComprasServiceError(
      mensajePredeterminado,
      response.status,
    )
  }

  if (!response.ok || data?.ok !== true) {
    throw new DocumentosComprasServiceError(
      typeof data?.error === 'string' && data.error.trim()
        ? data.error
        : mensajePredeterminado,
      response.status,
      typeof data?.code === 'string' && data.code.trim() ? data.code : null,
    )
  }

  return data
}

export const listarPendientes = async () => {
  const response = await apiClient('/documentos-compras')
  const data = await leerJson(response, 'No se pudieron cargar los documentos.')

  if (!Array.isArray(data.documentos)) {
    throw new DocumentosComprasServiceError(
      'La respuesta de documentos no es válida.',
      response.status,
    )
  }

  return data.documentos
}

export const obtenerDocumento = async (documentoId) => {
  const response = await apiClient(`/documentos-compras/${documentoId}`)
  const data = await leerJson(response, 'No se pudo obtener el documento.')

  if (!data.documento || typeof data.documento !== 'object') {
    throw new DocumentosComprasServiceError(
      'La respuesta del documento no es válida.',
      response.status,
    )
  }

  return data.documento
}

// ── Interpretación aprendida (GET /revision → interpretacionPerfil) ──
// Proyección pública y cerrada que arma el backend con el resolvedor de interpretación de Factura
// (perfil LOCAL del proveedor o interpretación confirmada del propio documento). El frontend sólo la
// materializa; nunca reconstruye el aprendizaje. Una forma inválida no se aplica (se transporta null).
const ESTADOS_INTERPRETACION_PERFIL = new Set(['PERFIL_COMPATIBLE', 'SIN_PERFIL_COMPATIBLE', 'DOCUMENTO_CONFIRMADO', 'FUERA_DE_ALCANCE', 'NO_DISPONIBLE'])
const SEMANTICAS_COLUMNA_PERFIL = new Set([
  'CODIGO', 'CANTIDAD', 'DESCRIPCION', 'UNIDAD', 'UNIDADES_POR_PRESENTACION', 'PRECIO_UNITARIO_LISTA', 'DESCUENTO_PORCENTAJE',
  'DESCUENTO_IMPORTE', 'PRECIO_UNITARIO_FINAL', 'NETO_LINEA', 'IMPORTE_TOTAL_LINEA', 'IVA_ALICUOTA', 'IVA_IMPORTE', 'TRIBUTO_LINEA', 'NO_APLICA',
])
const DESTINOS_TRIBUTO_PERFIL = new Set(['IMP_INTERNO', 'ICL', 'IDC'])
const MAGNITUDES_TRIBUTO_PERFIL = new Set(['UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'TOTAL_LINEA'])
const SEMANTICAS_CANTIDAD_PERFIL = new Set(['UNIDADES', 'PRESENTACION', 'OTRA'])
const esObjetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const conClaves = (valor, claves) => esObjetoPlano(valor)
  && Object.keys(valor).length === claves.length && claves.every((clave) => Object.hasOwn(valor, clave))
const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const columnaPerfilValida = (columna) => conClaves(columna, ['ordenColumna', 'encabezado', 'semantica', 'tributo'])
  && enteroPositivo(columna.ordenColumna) && typeof columna.encabezado === 'string' && columna.encabezado.trim() !== ''
  && SEMANTICAS_COLUMNA_PERFIL.has(columna.semantica)
  && (columna.tributo === null || (columna.semantica === 'TRIBUTO_LINEA' && conClaves(columna.tributo, ['destino', 'magnitud'])
    && DESTINOS_TRIBUTO_PERFIL.has(columna.tributo.destino) && MAGNITUDES_TRIBUTO_PERFIL.has(columna.tributo.magnitud)))
// Gramática de la regla de precio de costo (la misma del backend): EXPRESION versión 1 con operandos
// COLUMNA (con magnitud), COLUMNA_ESCALAR o CONSTANTE decimal, operadores + - * / y paréntesis balanceados.
const MAGNITUDES_PRECIO_PERFIL = new Set(['UNITARIO', 'UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'UNITARIO_PRESENTACION', 'TOTAL_LINEA'])
const operandoPrecioValido = (token) => (conClaves(token, ['tipo', 'encabezado', 'magnitudValor']) && token.tipo === 'COLUMNA'
    && typeof token.encabezado === 'string' && token.encabezado.trim() !== '' && MAGNITUDES_PRECIO_PERFIL.has(token.magnitudValor))
  || (conClaves(token, ['tipo', 'encabezado']) && token.tipo === 'COLUMNA_ESCALAR' && typeof token.encabezado === 'string' && token.encabezado.trim() !== '')
  || (conClaves(token, ['tipo', 'valor']) && token.tipo === 'CONSTANTE' && typeof token.valor === 'string' && /^-?\d+(?:\.\d+)?$/.test(token.valor))
const tokensPrecioPerfilValidos = (tokens) => {
  if (!Array.isArray(tokens) || tokens.length === 0) return false
  let esperaOperando = true
  let profundidad = 0
  for (const token of tokens) {
    const parentesis = conClaves(token, ['tipo', 'valor']) && token.tipo === 'PARENTESIS' ? token.valor : null
    if (esperaOperando) {
      if (operandoPrecioValido(token)) esperaOperando = false
      else if (parentesis === '(') profundidad += 1
      else return false
    } else if (conClaves(token, ['tipo', 'valor']) && token.tipo === 'OPERADOR' && ['+', '-', '*', '/'].includes(token.valor)) {
      esperaOperando = true
    } else if (parentesis === ')' && profundidad > 0) {
      profundidad -= 1
    } else {
      return false
    }
  }
  return !esperaOperando && profundidad === 0
}
// Cada columna referenciada existe una sola vez en el documento; el descuento asociado sólo con una
// agrupación de descuentos que la respalde.
const precioCostoPerfilValido = (regla, datos, agrupaciones) => {
  if (!conClaves(regla, ['version', 'tipo', 'tokens']) || regla.version !== 1 || regla.tipo !== 'EXPRESION'
    || !tokensPrecioPerfilValidos(regla.tokens)) return false
  const apariciones = new Map()
  for (const { encabezadoObservado } of Array.isArray(datos?.estructuraColumnasDetalle) ? datos.estructuraColumnasDetalle : []) {
    apariciones.set(encabezadoObservado, (apariciones.get(encabezadoObservado) ?? 0) + 1)
  }
  return regla.tokens.filter(({ tipo }) => tipo === 'COLUMNA' || tipo === 'COLUMNA_ESCALAR').every(({ encabezado }) => (
    encabezado === ENCABEZADO_DESCUENTO_ASOCIADO ? agrupaciones != null : apariciones.get(encabezado) === 1
  ))
}
// Agrupación propuesta por el perfil (origen PERFIL) sobre renglones existentes del documento.
const agrupacionesPerfilValidas = (agrupaciones, datos) => {
  if (!interpretacionDescuentosEstructuraValida(agrupaciones)) return false
  const renglones = new Set((Array.isArray(datos?.lineas) ? datos.lineas : []).map(({ numeroLinea }) => numeroLinea))
  return agrupaciones.grupos.every((grupo) => grupo.origen === 'PERFIL' && renglones.has(grupo.articuloNumeroLinea)
    && grupo.renglonesAbsorbidos.every(({ numeroLinea }) => renglones.has(numeroLinea)))
}
const economiaPerfilValida = (economia, datos, compatible) => conClaves(economia, ['precioCosto', 'agrupaciones', 'motivos'])
  && Array.isArray(economia.motivos) && economia.motivos.every((motivo) => typeof motivo === 'string')
  && (economia.agrupaciones === null || (compatible && agrupacionesPerfilValidas(economia.agrupaciones, datos)))
  && (economia.precioCosto === null || (compatible && precioCostoPerfilValido(economia.precioCosto, datos, economia.agrupaciones)))

// `datos`: el documento de la misma respuesta (las referencias de columnas y renglones se verifican contra él).
export const interpretacionPerfilValida = (valor, datos = null) => conClaves(valor, ['estado', 'origen', 'perfil', 'columnas', 'cantidad', 'economia', 'seccionesNoAplicadas', 'descartados'])
  && ESTADOS_INTERPRETACION_PERFIL.has(valor.estado)
  && [null, 'LOCAL', 'DOCUMENTO'].includes(valor.origen)
  && (valor.perfil === null || (conClaves(valor.perfil, ['perfilId', 'revision'])
    && typeof valor.perfil.perfilId === 'string' && valor.perfil.perfilId !== '' && enteroPositivo(valor.perfil.revision)))
  && Array.isArray(valor.columnas) && valor.columnas.every(columnaPerfilValida)
  && new Set(valor.columnas.map(({ ordenColumna }) => ordenColumna)).size === valor.columnas.length
  // Sólo un perfil compatible propone columnas, y siempre desde un origen y un perfil identificados.
  && (valor.columnas.length === 0 || (valor.estado === 'PERFIL_COMPATIBLE' && valor.origen === 'LOCAL' && valor.perfil !== null))
  && (valor.cantidad === null || (conClaves(valor.cantidad, ['semanticaCantidad', 'ordenColumnaUnidadesPorPresentacion'])
    && SEMANTICAS_CANTIDAD_PERFIL.has(valor.cantidad.semanticaCantidad)
    && (valor.cantidad.ordenColumnaUnidadesPorPresentacion === null || enteroPositivo(valor.cantidad.ordenColumnaUnidadesPorPresentacion))))
  && Array.isArray(valor.seccionesNoAplicadas) && valor.seccionesNoAplicadas.every((seccion) => seccion === 'PIE')
  // Columnas y economía referencian el documento de esta respuesta.
  && valor.columnas.every(({ ordenColumna, encabezado }) => (Array.isArray(datos?.estructuraColumnasDetalle) ? datos.estructuraColumnasDetalle : [])
    .some((columna) => columna.ordenColumna === ordenColumna && columna.encabezadoObservado === encabezado))
  && economiaPerfilValida(valor.economia, datos, valor.estado === 'PERFIL_COMPATIBLE' && valor.origen === 'LOCAL' && valor.perfil !== null)
  && Array.isArray(valor.descartados) && valor.descartados.every((descartado) => conClaves(descartado, ['origen', 'estado', 'motivos'])
    && typeof descartado.origen === 'string' && typeof descartado.estado === 'string'
    && Array.isArray(descartado.motivos) && descartado.motivos.every((motivo) => typeof motivo === 'string'))

export const obtenerRevision = async (documentoId) => {
  const response = await apiClient(`/documentos-compras/${documentoId}/revision`)
  const data = await leerJson(response, 'No se pudo cargar la revisión del documento.')

  if (
    data.ok !== true
    || !data.documento || typeof data.documento !== 'object'
    || !data.datos || typeof data.datos !== 'object'
    || !data.sugerencias || typeof data.sugerencias !== 'object'
  ) {
    throw new DocumentosComprasServiceError(
      'La respuesta de revisión no es válida.',
      response.status,
    )
  }
  // Estado del pie v2 persistido: con la capacidad es obligatorio; presente, siempre válido. Una forma
  // inválida falla cerrado (nunca se reemplaza por una forma inventada).
  const confirmacionPieV2 = data.capacidades?.confirmacionPieV2 === true
  const tieneEstadoPieV2 = Object.hasOwn(data, 'estadoPieV2')
  if ((confirmacionPieV2 || tieneEstadoPieV2) && !estadoPieV2PersistidoValido(data.estadoPieV2)) {
    throw new DocumentosComprasServiceError(
      'La respuesta de revisión no es válida: el estado del pie v2 no cumple el contrato.',
      response.status,
    )
  }

  return {
    documento: data.documento,
    datos: data.datos,
    sugerencias: data.sugerencias,
    propuestasEconomicas: data.propuestasEconomicas ?? [],
    reglasEconomicasProveedor: data.reglasEconomicasProveedor ?? {},
    reglasEconomicasDocumentales: data.reglasEconomicasDocumentales ?? {},
    reglasEconomicasHistoricas: data.reglasEconomicasHistoricas ?? {},
    reglasEconomicas: data.reglasEconomicas ?? {},
    // Huellas de la evidencia persistida por renglón (backend): para declarar reclasificaciones.
    huellasEvidencia: data.huellasEvidencia != null && typeof data.huellasEvidencia === 'object' ? data.huellasEvidencia : {},
    // Sólo habilita ofrecer un análisis NUEVO con IA; cualquier otro valor equivale a deshabilitado.
    capacidades: {
      interpretacionContextualIA: data.capacidades?.interpretacionContextualIA === true,
      interpretacionIntegralIA: data.capacidades?.interpretacionIntegralIA === true,
      // Pie v2: sólo habilita una confirmación NUEVA por el camino v2 (sin ella, el flujo v1 sigue igual).
      confirmacionPieV2,
    },
    estadoPieV2: tieneEstadoPieV2 ? structuredClone(data.estadoPieV2) : null,
    // Interpretación aprendida o confirmada (backend). Ausente o inválida: null (nada se aplica).
    interpretacionPerfil: interpretacionPerfilValida(data.interpretacionPerfil, data.datos) ? structuredClone(data.interpretacionPerfil) : null,
    ...(Object.hasOwn(data, 'conciliacionEconomica')
      ? { conciliacionEconomica: data.conciliacionEconomica }
      : {}),
  }
}

export const evaluarEconomiaRevision = async (
  documentoId,
  proveedorId,
  reglasEconomicas,
  packsCompraOperacionales = [],
  contextoOperacional = null,
  interpretacionDetalle = null,
  interpretacionDescuentos = null,
  ivaConceptos = [],
) => {
  const response = await apiClient(
    `/documentos-compras/${documentoId}/evaluar-economia-revision`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        proveedorId,
        reglasEconomicas,
        packsCompraOperacionales,
        ...(contextoOperacional == null ? {} : { contextoOperacional }),
        ...(interpretacionDetalle == null ? {} : { interpretacionDetalle }),
        ...(interpretacionDescuentos == null ? {} : { interpretacionDescuentos }),
        // Alícuotas de IVA de conceptos decididas por el operador: SES las verifica al evaluar.
        ...(Array.isArray(ivaConceptos) && ivaConceptos.length > 0 ? { ivaConceptos } : {}),
      }),
    },
  )
  const data = await leerJson(response, 'No se pudo evaluar la interpretación económica.')

  if (!Array.isArray(data.propuestasEconomicas)) {
    throw new DocumentosComprasServiceError(
      'La respuesta de evaluación económica no es válida.',
      response.status,
    )
  }
  return data.propuestasEconomicas
}

const ESTADOS_SUGERENCIA = new Set(['APLICABLE', 'PARCIAL', 'NO_APLICABLE'])
const esObjeto = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const esEnteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const sinDuplicados = (lista) => new Set(lista).size === lista.length
const esListaEnterosPositivos = (lista) => Array.isArray(lista)
  && lista.every(esEnteroPositivo) && sinDuplicados(lista)
const esDecimalTexto = (valor) => typeof valor === 'string' && /^-?\d+(?:\.\d+)?$/.test(valor)
const esDiagnostico = (item) => esObjeto(item)
  && typeof item.codigo === 'string' && typeof item.mensaje === 'string'
  && Array.isArray(item.renglones) && item.renglones.every(Number.isSafeInteger)

// Grupo de verificación: debe ser seguro para la proyección de la vista (sugerenciaContextualVista).
const esGrupoVerificacion = (grupo) => esObjeto(grupo)
  && (grupo.articuloNumeroLinea === null || esEnteroPositivo(grupo.articuloNumeroLinea))
  && esListaEnterosPositivos(grupo.renglonesAbsorbidos)
  && typeof grupo.valido === 'boolean'
  && Array.isArray(grupo.motivos) && grupo.motivos.every((motivo) => typeof motivo === 'string')
  && (grupo.netoDerivado === undefined || grupo.netoDerivado === null || esDecimalTexto(grupo.netoDerivado))
  && (grupo.advertencias === undefined
    || (Array.isArray(grupo.advertencias) && grupo.advertencias.every((a) => typeof a === 'string')))

const esVerificacionValida = (verificacion) => esObjeto(verificacion)
  && Array.isArray(verificacion.grupos) && verificacion.grupos.every(esGrupoVerificacion)
  && esListaEnterosPositivos(verificacion.descuentosSinAsociar)
  && (verificacion.cobertura === null || verificacion.cobertura === undefined
    || esObjeto(verificacion.cobertura))

// Valida el contrato público de la sugerencia contextual. Una respuesta que no lo cumple no puede
// registrarse como sugerencia: el llamador recibe un error seguro de frontend.
export const validarRespuestaSugerenciaContextual = (data) => {
  const base = esObjeto(data)
    && ESTADOS_SUGERENCIA.has(data.estado)
    && typeof data.aplicable === 'boolean'
    && Array.isArray(data.bloqueos) && data.bloqueos.every(esDiagnostico)
    && Array.isArray(data.advertencias) && data.advertencias.every(esDiagnostico)
    && Array.isArray(data.propuestasEconomicas)
    && data.propuestasEconomicas.every((propuesta) => esObjeto(propuesta)
      && Number.isSafeInteger(propuesta.numeroLinea)
      && ['PROPUESTA', 'AMBIGUA'].includes(propuesta.estado))
    && esVerificacionValida(data.verificacion)
    && (data.interpretacionIA === null || esObjeto(data.interpretacionIA))
  if (!base) return false
  if (data.aplicable) {
    return data.estado === 'APLICABLE'
      && interpretacionDescuentosEstructuraValida(data.interpretacionDescuentos)
      && data.interpretacionDescuentos.grupos.length > 0
      && esObjeto(data.reglaPrecioCosto)
      && data.bloqueos.length === 0
      && data.propuestasEconomicas.length > 0
  }
  return data.estado !== 'APLICABLE'
    && data.interpretacionDescuentos === null
    && data.reglaPrecioCosto === null
    && data.propuestasEconomicas.length === 0
}

// Pide a SES la sugerencia de interpretación de descuentos (el backend consulta a la IA y verifica).
// Usa el mismo contexto transitorio que la evaluación económica y no completa nada que falte.
export const sugerirInterpretacionEconomica = async (
  documentoId,
  proveedorId,
  reglasEconomicas,
  packsCompraOperacionales = [],
  contextoOperacional = null,
  interpretacionDetalle = null,
) => {
  const response = await apiClient(
    `/documentos-compras/${documentoId}/sugerir-interpretacion-economica`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        proveedorId,
        reglasEconomicas,
        packsCompraOperacionales,
        ...(contextoOperacional == null ? {} : { contextoOperacional }),
        ...(interpretacionDetalle == null ? {} : { interpretacionDetalle }),
      }),
    },
  )
  const data = await leerJson(response, 'No se pudo analizar la interpretación económica.')
  if (!validarRespuestaSugerenciaContextual(data)) {
    throw new DocumentosComprasServiceError(
      'La respuesta del análisis de descuentos no es válida.',
      response.status,
    )
  }
  const sugerencia = { ...data }
  delete sugerencia.ok
  return sugerencia
}

// ── Interpretación integral con IA ──
const ESTADOS_INTEGRAL = new Set(['APLICABLE_INTEGRAL', 'PARCIAL', 'NO_APLICABLE'])
const esListaDiagnosticos = (lista) => Array.isArray(lista) && lista.every(esDiagnostico)

// Contrato público de la respuesta integral. Una respuesta que no lo cumple nunca se registra.
export const validarRespuestaSugerenciaIntegral = (data) => {
  if (!esObjeto(data) || !ESTADOS_INTEGRAL.has(data.estado)
    || typeof data.aplicable !== 'boolean' || typeof data.requiereOperador !== 'boolean'
    || !esListaDiagnosticos(data.bloqueos) || !esListaDiagnosticos(data.advertencias)
    || !Array.isArray(data.obligacionesPendientes) || !data.obligacionesPendientes.every(
      (item) => esDiagnostico(item) && typeof item.ambito === 'string',
    )
    || !Array.isArray(data.propuestasEconomicas)
    || !data.propuestasEconomicas.every((propuesta) => esObjeto(propuesta)
      && Number.isSafeInteger(propuesta.numeroLinea) && ['PROPUESTA', 'AMBIGUA'].includes(propuesta.estado))
    || !Array.isArray(data.clasificacionRenglones)
    || !data.clasificacionRenglones.every((renglon) => esObjeto(renglon)
      && Number.isSafeInteger(renglon.numeroLinea)
      && ['ARTICULO', 'CONCEPTO'].includes(renglon.tipoLinea)
      && ['ARTICULO', 'CONCEPTO'].includes(renglon.tipoLineaDocumental)
      && typeof renglon.huellaEvidencia === 'string')) {
    return false
  }
  if (data.estado === 'NO_APLICABLE') return data.aplicable === false && data.propuesta === null
  if (!esObjeto(data.propuesta) || data.propuesta.confirmada !== false) return false
  return data.aplicable === (data.estado === 'APLICABLE_INTEGRAL')
    && (data.estado !== 'APLICABLE_INTEGRAL'
      || (data.bloqueos.length === 0 && data.obligacionesPendientes.length === 0 && data.requiereOperador === false))
}

// Borrador de una interpretación integral PARCIAL: decisiones estructuradas de la IA (sin texto
// libre, controles ni metadatos), correcciones del operador y referencias de lo corregible.
const clavesExactasIntegral = (valor, claves) => esObjeto(valor)
  && Object.keys(valor).sort().join(',') === [...claves].sort().join(',')
const enteroPositivoIntegral = (valor) => Number.isSafeInteger(valor) && valor > 0
const textoIntegral = (valor) => typeof valor === 'string' && valor !== ''
const listaDe = (valor, validar) => Array.isArray(valor) && valor.every(validar)
const pendienteCorregibleValido = (item) => {
  if (item?.tipo === 'TRIBUTO_LOCAL') {
    return clavesExactasIntegral(item, ['tipo', 'tributoLogico', 'clavesConcepto', 'aparicionesVinculadas'])
      && textoIntegral(item.tributoLogico) && listaDe(item.clavesConcepto, textoIntegral)
      && listaDe(item.aparicionesVinculadas, enteroPositivoIntegral)
  }
  if (item?.tipo === 'PIE_CONCEPTO') {
    return clavesExactasIntegral(item, ['tipo', 'claveConcepto', 'codigo', 'decisionIA', 'aparicionesVinculadas'])
      && textoIntegral(item.claveConcepto) && textoIntegral(item.codigo)
      && clavesExactasIntegral(item.decisionIA, ['clasificacion', 'conceptoEstructural'])
      && listaDe(item.aparicionesVinculadas, enteroPositivoIntegral)
  }
  if (item?.tipo === 'PIE_APARICION') {
    return clavesExactasIntegral(item, ['tipo', 'orden', 'codigo', 'decisionIA'])
      && enteroPositivoIntegral(item.orden) && textoIntegral(item.codigo)
      && clavesExactasIntegral(item.decisionIA, ['clasificacion', 'conceptoEstructural', 'claveConcepto'])
  }
  return false
}
export const validarBorradorIntegral = (borrador) => clavesExactasIntegral(borrador, [
  'version', 'documentoId', 'huellaInsumos', 'decisiones', 'correccionesOperador', 'pendientesCorregibles',
])
  && borrador.version === 1 && textoIntegral(borrador.documentoId) && /^[0-9a-f]{64}$/.test(borrador.huellaInsumos)
  && clavesExactasIntegral(borrador.decisiones, [
    'estado', 'requiereOperador', 'ambiguedades', 'columnas', 'cantidad', 'renglones', 'reglas', 'pie',
  ])
  && listaDe(borrador.decisiones.ambiguedades, (item) => clavesExactasIntegral(item, ['ambito']))
  && clavesExactasIntegral(borrador.correccionesOperador, ['tributosLocales', 'pieConceptos', 'pieApariciones'])
  && Object.values(borrador.correccionesOperador).every(Array.isArray)
  && listaDe(borrador.pendientesCorregibles, pendienteCorregibleValido)

// Claves públicas del contrato integral: ninguna respuesta cruda ni metadato extra se acepta.
const CLAVES_RESPUESTA_INTEGRAL = new Set([
  'ok', 'estado', 'aplicable', 'requiereOperador', 'propuesta', 'clasificacionRenglones', 'interpretacionPieObservado',
  'propuestasEconomicas', 'conciliacionEconomica', 'obligacionesPendientes', 'bloqueos', 'advertencias', 'metadatos', 'borrador',
])
const respuestaIntegralConBorradorValida = (data) => validarRespuestaSugerenciaIntegral(data)
  && Object.keys(data).every((clave) => CLAVES_RESPUESTA_INTEGRAL.has(clave))
  && (data.borrador === undefined
    || (data.estado === 'PARCIAL' && data.propuesta != null && validarBorradorIntegral(data.borrador)))

// Pide a SES la interpretación integral (el backend consulta a la IA, proyecta y calcula). Sólo
// envía datos locales: proveedor y, por artículo seleccionado, su maestro.
export const sugerirInterpretacionIntegral = async (documentoId, payload) => {
  const response = await apiClient(
    `/documentos-compras/${documentoId}/sugerir-interpretacion-integral`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  )
  const data = await leerJson(response, 'No se pudo analizar la factura.')
  if (!respuestaIntegralConBorradorValida(data)) {
    throw new DocumentosComprasServiceError('La respuesta del análisis de la factura no es válida.', response.status)
  }
  // Sólo lo que Review necesita: sin metadatos del proveedor de IA.
  const sugerencia = { ...data }
  delete sugerencia.ok
  delete sugerencia.metadatos
  return sugerencia
}

const ESTADOS_ETAPA_IA = new Set(['VERIFICADA', 'CON_PENDIENTES', 'NO_APLICABLE'])
const listaDiagnosticos = (valor) => Array.isArray(valor) && valor.every((item) => (
  typeof item?.codigo === 'string' && typeof item?.mensaje === 'string'
))

export const respuestaEtapaIAValida = (data, etapa) => (
  data?.ok === true
  && data.etapa === etapa
  && ESTADOS_ETAPA_IA.has(data.estado)
  && (data.propuesta === null || (data.propuesta != null && typeof data.propuesta === 'object'))
  && Array.isArray(data.explicaciones)
  && Array.isArray(data.ambiguedades)
  && listaDiagnosticos(data.incoherencias)
  && listaDiagnosticos(data.pendientes)
  && listaDiagnosticos(data.contradicciones)
  && (data.estado === 'NO_APLICABLE' ? data.propuesta === null : data.propuesta !== null)
)

// IA por etapas de Review: una inferencia acotada a la etapa, iniciada por el operador. Devuelve la
// propuesta verificada por SES, sus explicaciones y lo que queda pendiente o contradice lo confirmado.
export const interpretarEtapaIA = async (documentoId, payload) => {
  const response = await apiClient(
    `/documentos-compras/${documentoId}/interpretar-etapa`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  )
  const data = await leerJson(response, 'No se pudo interpretar esta etapa con IA.')
  if (!respuestaEtapaIAValida(data, payload.etapa)) {
    throw new DocumentosComprasServiceError('La respuesta de la interpretación con IA no es válida.', response.status)
  }
  const resultado = { ...data }
  delete resultado.ok
  return resultado
}

// ── Pie v2: preparación (POST /pie-v2/preparar) ──
// La respuesta es NO confiable: se valida el contrato público cerrado PIE_V2_PREPARACION_2 completo
// (claves exactas, estados y códigos cerrados, coherencia entre estado y confirmabilidad). Nada se
// completa con valores predeterminados: una respuesta incompleta nunca llega a parecer confirmable.
// No es la etapa PIE v1 (interpretarEtapaIA).
const ESTADOS_PREPARACION_PIE_V2 = new Set(['LISTA_PARA_CONFIRMAR', 'PROPUESTA_VERIFICADA', 'REQUIERE_OPERADOR', 'NO_APLICABLE'])
const ESTADOS_IA_PREPARACION_PIE_V2 = new Set(['NO_REQUERIDA', 'NO_SOLICITADA', 'NO_HABILITADA', 'OMITIDA', 'EJECUTADA', 'FALLIDA'])
const CODIGOS_FALLA_IA_PIE_V2 = new Set([
  'IA_RESPUESTA_INVALIDA', 'IA_TIEMPO_AGOTADO', 'IA_SALDO_AGOTADO', 'IA_NO_DISPONIBLE', 'IA_ANALISIS_EN_CURSO', 'IA_CAPACIDAD_AGOTADA',
])
const ESTADOS_VERIFICACION_PIE_V2 = new Set(['VERIFICADA', 'CON_PENDIENTES', 'NO_APLICABLE'])
const PROCEDENCIAS_PIE_V2 = new Set(['OPERADOR', 'PERFIL_LOCAL', 'IA', 'SES_ESTRUCTURAL'])
const ESTADOS_PERFIL_PIE_V2 = new Set(['SIN_PERFIL', 'INCOMPATIBLE', 'APLICADO', 'PARCIAL', 'NO_APLICADO'])
const MOTIVOS_NO_APLICACION_PERFIL_PIE_V2 = new Set(['OBSERVACION_AUSENTE', 'OBSERVACION_AMBIGUA', 'SIGNO_DISTINTO', 'REFERENCIA_NO_RESUELTA', 'NO_VERIFICA'])
const ID_OBSERVACION_PIE_V2 = /^obs:[0-9a-f]{16}$/
const HUELLA_PIE_V2 = /^[0-9a-f]{64}$/
const clavesExactas = (valor, claves) => esObjeto(valor)
  && Object.keys(valor).length === claves.length && claves.every((clave) => Object.hasOwn(valor, clave))
const textoONulo = (valor) => valor === null || typeof valor === 'string'
const idObservacionValido = (valor) => typeof valor === 'string' && ID_OBSERVACION_PIE_V2.test(valor)
const listaTextos = (valor) => Array.isArray(valor) && valor.every((item) => typeof item === 'string')

export const decisionPieV2Valida = (decision) => clavesExactas(decision, ['rol', 'concepto', 'incluye', 'alicuotaIva', 'identidadTributaria', 'operacion'])
  && typeof decision.rol === 'string'
  && textoONulo(decision.concepto)
  && listaTextos(decision.incluye)
  && textoONulo(decision.alicuotaIva)
  && (decision.identidadTributaria === null || (clavesExactas(decision.identidadTributaria, ['clase', 'impuesto', 'jurisdiccion'])
    && typeof decision.identidadTributaria.clase === 'string'
    && textoONulo(decision.identidadTributaria.impuesto) && textoONulo(decision.identidadTributaria.jurisdiccion)))
  && (decision.operacion === null || (clavesExactas(decision.operacion, ['tipo', 'objetivo', 'sumandos', 'columnas'])
    && typeof decision.operacion.tipo === 'string' && textoONulo(decision.operacion.objetivo)
    && listaTextos(decision.operacion.sumandos)
    && Array.isArray(decision.operacion.columnas) && decision.operacion.columnas.every(esEnteroPositivo)))

const diagnosticoPieV2Valido = (item) => clavesExactas(item, ['codigo', 'mensaje', 'ids'])
  && typeof item.codigo === 'string' && typeof item.mensaje === 'string' && listaTextos(item.ids)
const observacionPieV2Valida = (item) => clavesExactas(item, [
  'id', 'orden', 'etiquetaImpresa', 'valorImpreso', 'valorNumerico', 'material', 'decision', 'procedencia',
  'decisionValida', 'explicacion', 'precargable', 'verificacion', 'requiereAtencion', 'motivos',
])
  && idObservacionValido(item.id)
  && (item.orden === null || Number.isSafeInteger(item.orden))
  && textoONulo(item.etiquetaImpresa) && textoONulo(item.valorImpreso)
  && (item.valorNumerico === null || esDecimalTexto(item.valorNumerico))
  && typeof item.material === 'boolean'
  && (item.decision === null || decisionPieV2Valida(item.decision))
  && (item.procedencia === null || PROCEDENCIAS_PIE_V2.has(item.procedencia))
  && (item.decision === null) === (item.procedencia === null)
  && typeof item.decisionValida === 'boolean'
  // Sólo una propuesta de la IA trae explicación; sólo una propuesta de la IA puede ser precargable.
  && textoONulo(item.explicacion) && (item.explicacion === null || item.procedencia === 'IA')
  && typeof item.precargable === 'boolean' && (!item.precargable || item.procedencia === 'IA')
  && (item.verificacion === null || esObjeto(item.verificacion))
  && typeof item.requiereAtencion === 'boolean'
  && listaTextos(item.motivos)

// Bloque `perfil` (pie aprendido del proveedor): forma exacta y coherencia con las observaciones. Las
// aplicadas son EXACTAMENTE las observaciones con procedencia PERFIL_LOCAL; con APLICADO no queda nada sin
// resolver, con PARCIAL sí, y sólo un perfil compatible (APLICADO, PARCIAL o NO_APLICADO con referencia)
// o INCOMPATIBLE traen referencia.
const listaIds = (valor) => Array.isArray(valor) && valor.every(idObservacionValido) && sinDuplicados(valor)
const perfilPreparacionPieV2Valido = (perfil, observaciones) => {
  if (!clavesExactas(perfil, ['estado', 'referencia', 'aplicadas', 'sinResolver', 'noAplicadas']) || !ESTADOS_PERFIL_PIE_V2.has(perfil.estado)) return false
  const { estado, referencia, aplicadas, sinResolver, noAplicadas } = perfil
  const referenciaValida = referencia === null || (clavesExactas(referencia, ['perfilId', 'revision'])
    && typeof referencia.perfilId === 'string' && /^[1-9][0-9]{0,18}$/.test(referencia.perfilId) && esEnteroPositivo(referencia.revision))
  if (!referenciaValida || !listaIds(aplicadas) || !listaIds(sinResolver)) return false
  if (!Array.isArray(noAplicadas) || !noAplicadas.every((item) => clavesExactas(item, ['etiqueta', 'id', 'motivo'])
    && textoONulo(item.etiqueta) && (item.id === null || idObservacionValido(item.id)) && MOTIVOS_NO_APLICACION_PERFIL_PIE_V2.has(item.motivo))) return false
  const delPerfil = observaciones.filter(({ procedencia }) => procedencia === 'PERFIL_LOCAL').map(({ id }) => id).sort()
  if ([...aplicadas].sort().join(',') !== delPerfil.join(',')) return false
  if (estado === 'SIN_PERFIL') return referencia === null && aplicadas.length === 0 && sinResolver.length === 0 && noAplicadas.length === 0
  if (estado === 'INCOMPATIBLE') return referencia !== null && aplicadas.length === 0 && sinResolver.length === 0 && noAplicadas.length === 0
  if (estado === 'APLICADO') return aplicadas.length > 0 && sinResolver.length === 0
  if (estado === 'PARCIAL') return aplicadas.length > 0 && sinResolver.length > 0
  return aplicadas.length === 0
}

// `data` es el objeto público `preparacion` (sin `ok`) de la respuesta { ok: true, preparacion }.
export const validarPreparacionPieV2 = (data, documentoId) => {
  if (!clavesExactas(data, [
    'version', 'persistido', 'documento', 'huellaInsumos', 'estado', 'motivosNoAplicable', 'ia', 'perfil', 'observaciones',
    'decisionesPrecargables', 'resolucionesTributariasPendientes', 'seleccionesTributariasSugeridas', 'verificacion',
    'ambiguedades', 'compatibilidadV1', 'aplicacionAutomatica', 'confirmable', 'confirmableAlAceptar',
  ])) return false
  const {
    version, persistido, documento, huellaInsumos, estado, motivosNoAplicable, ia, perfil, observaciones, decisionesPrecargables,
    resolucionesTributariasPendientes, seleccionesTributariasSugeridas, verificacion, ambiguedades, compatibilidadV1,
    aplicacionAutomatica, confirmable, confirmableAlAceptar,
  } = data
  const forma = version === 'PIE_V2_PREPARACION_2' && persistido === false
    && clavesExactas(documento, ['id', 'updatedAt']) && documento.id === documentoId && typeof documento.updatedAt === 'string'
    && (huellaInsumos === null || (typeof huellaInsumos === 'string' && HUELLA_PIE_V2.test(huellaInsumos)))
    && ESTADOS_PREPARACION_PIE_V2.has(estado)
    && Array.isArray(motivosNoAplicable) && motivosNoAplicable.every((item) => clavesExactas(item, ['codigo', 'numeroLinea'])
      && typeof item.codigo === 'string' && (item.numeroLinea === null || esEnteroPositivo(item.numeroLinea)))
    && clavesExactas(ia, ['estado', 'codigo', 'modelo', 'duracionMs']) && ESTADOS_IA_PREPARACION_PIE_V2.has(ia.estado)
    && (ia.estado === 'FALLIDA' ? CODIGOS_FALLA_IA_PIE_V2.has(ia.codigo) : ia.codigo === null)
    && textoONulo(ia.modelo) && (ia.duracionMs === null || Number.isFinite(ia.duracionMs))
    && Array.isArray(observaciones) && observaciones.every(observacionPieV2Valida)
    && sinDuplicados(observaciones.map(({ id }) => id))
    && perfilPreparacionPieV2Valido(perfil, observaciones)
    && Array.isArray(decisionesPrecargables) && decisionesPrecargables.every((item) => clavesExactas(item, ['id', 'decision'])
      && idObservacionValido(item.id) && decisionPieV2Valida(item.decision))
    && Array.isArray(resolucionesTributariasPendientes) && resolucionesTributariasPendientes.every((item) => clavesExactas(item, ['id', 'identidadTributaria', 'motivo'])
      && idObservacionValido(item.id) && typeof item.motivo === 'string'
      && clavesExactas(item.identidadTributaria, ['clase', 'impuesto', 'jurisdiccion']))
    && Array.isArray(seleccionesTributariasSugeridas) && seleccionesTributariasSugeridas.every((item) => clavesExactas(item, ['id', 'tributoSesId', 'tributosRolesID', 'confirmada'])
      && idObservacionValido(item.id) && esEnteroPositivo(item.tributoSesId) && esEnteroPositivo(item.tributosRolesID) && item.confirmada === false)
    && clavesExactas(verificacion, ['estado', 'incoherencias', 'pendientes', 'contradicciones', 'advertencias'])
    && ESTADOS_VERIFICACION_PIE_V2.has(verificacion.estado)
    && ['incoherencias', 'pendientes', 'contradicciones', 'advertencias'].every((lista) => Array.isArray(verificacion[lista]) && verificacion[lista].every(diagnosticoPieV2Valido))
    && Array.isArray(ambiguedades) && ambiguedades.every((item) => clavesExactas(item, ['ids', 'descripcion'])
      && listaTextos(item.ids) && typeof item.descripcion === 'string')
    && clavesExactas(compatibilidadV1, ['materializada', 'motivos']) && typeof compatibilidadV1.materializada === 'boolean'
    && Array.isArray(compatibilidadV1.motivos) && compatibilidadV1.motivos.every((item) => clavesExactas(item, ['codigo', 'claveConcepto', 'id'])
      && typeof item.codigo === 'string' && textoONulo(item.claveConcepto) && textoONulo(item.id))
    && clavesExactas(aplicacionAutomatica, ['aplicable', 'motivos']) && typeof aplicacionAutomatica.aplicable === 'boolean'
    && listaTextos(aplicacionAutomatica.motivos)
    && typeof confirmable === 'boolean' && typeof confirmableAlAceptar === 'boolean'
  if (!forma) return false
  // Coherencia: las precargables son exactamente las observaciones marcadas precargables.
  const precargablesMarcadas = observaciones.filter(({ precargable }) => precargable).map(({ id }) => id).sort()
  if (decisionesPrecargables.map(({ id }) => id).sort().join(',') !== precargablesMarcadas.join(',')) return false
  // Coherencia entre estado público, huella y confirmabilidad (nada incompleto pasa por confirmable).
  if (estado === 'NO_APLICABLE') return !confirmable && !confirmableAlAceptar && decisionesPrecargables.length === 0
  if (huellaInsumos === null) return false
  if (estado === 'LISTA_PARA_CONFIRMAR') {
    return confirmable && confirmableAlAceptar && ia.estado !== 'EJECUTADA' && decisionesPrecargables.length === 0
  }
  if (estado === 'PROPUESTA_VERIFICADA') return ia.estado === 'EJECUTADA' && confirmableAlAceptar && decisionesPrecargables.length > 0
  return !confirmable && !confirmableAlAceptar
}

// Forma pública de `estadoPieV2` (GET /revision): sin vigente, todo vacío; con vigente, fecha, usuario
// y la huella histórica (que nunca se reutiliza para confirmar).
const FECHA_ISO_PIE_V2 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
export const estadoPieV2PersistidoValido = (estado) => {
  if (!clavesExactas(estado, ['vigente', 'confirmadaEn', 'confirmadaPorUsuarioId', 'decisiones'])
    || typeof estado.vigente !== 'boolean'
    || !clavesExactas(estado.decisiones, ['huellaInsumos', 'decisionesOperador', 'resolucionesTributariasOperador'])) return false
  const { huellaInsumos, decisionesOperador, resolucionesTributariasOperador } = estado.decisiones
  const listas = Array.isArray(decisionesOperador) && decisionesOperador.every((item) => clavesExactas(item, ['id', 'decision'])
    && idObservacionValido(item.id) && decisionPieV2Valida(item.decision))
    && sinDuplicados(decisionesOperador.map(({ id }) => id))
    && Array.isArray(resolucionesTributariasOperador) && resolucionesTributariasOperador.every((item) => clavesExactas(item, ['id', 'tributoSesId', 'tributosRolesID'])
      && idObservacionValido(item.id) && esEnteroPositivo(item.tributoSesId) && esEnteroPositivo(item.tributosRolesID))
    && sinDuplicados(resolucionesTributariasOperador.map(({ id }) => id))
  if (!listas) return false
  if (!estado.vigente) {
    return estado.confirmadaEn === null && estado.confirmadaPorUsuarioId === null && huellaInsumos === null
      && decisionesOperador.length === 0 && resolucionesTributariasOperador.length === 0
  }
  return typeof estado.confirmadaEn === 'string' && FECHA_ISO_PIE_V2.test(estado.confirmadaEn)
    && typeof estado.confirmadaPorUsuarioId === 'string' && estado.confirmadaPorUsuarioId !== ''
    && typeof huellaInsumos === 'string' && HUELLA_PIE_V2.test(huellaInsumos)
}

// Deduplicación de TRANSPORTE (P7C-1C): dos consumidores independientes (p. ej. dos montajes del
// Review) que piden a la vez exactamente lo mismo comparten una sola llamada HTTP. La clave es el
// documento + el payload canónico completo; la entrada se elimina al resolver o rechazar (no es caché:
// una solicitud posterior vuelve a llamar). Cada consumidor recibe su propia copia.
const preparacionesPieV2EnCurso = new Map()
const canonicoTransporte = (valor) => JSON.stringify(valor, (_clave, contenido) => (
  contenido != null && typeof contenido === 'object' && !Array.isArray(contenido)
    ? Object.fromEntries(Object.keys(contenido).sort().map((clave) => [clave, contenido[clave]]))
    : contenido
))

export const prepararInterpretacionPieV2 = (documentoId, payload) => {
  const clave = `${documentoId}\n${canonicoTransporte(payload)}`
  let pedido = preparacionesPieV2EnCurso.get(clave)
  if (pedido == null) {
    pedido = solicitarPreparacionPieV2(documentoId, payload)
    preparacionesPieV2EnCurso.set(clave, pedido)
    const liberar = () => { if (preparacionesPieV2EnCurso.get(clave) === pedido) preparacionesPieV2EnCurso.delete(clave) }
    pedido.then(liberar, liberar)
  }
  return pedido.then((preparacion) => structuredClone(preparacion))
}

const solicitarPreparacionPieV2 = async (documentoId, payload) => {
  const response = await apiClient(
    `/documentos-compras/${documentoId}/pie-v2/preparar`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  )
  const data = await leerJson(response, 'No se pudo preparar la interpretación del pie.')
  if (!clavesExactas(data, ['ok', 'preparacion']) || !validarPreparacionPieV2(data.preparacion, documentoId)) {
    throw new DocumentosComprasServiceError('La respuesta de la preparación del pie no es válida.', response.status)
  }
  // Sin `ok`: sólo la preparación pública validada (cada consumidor recibe su copia).
  return data.preparacion
}

// Reverificación sin IA de un borrador integral corregido por el operador: el backend repite la
// verificación determinística de SES. Nunca usa el endpoint de sugerencia.
export const verificarInterpretacionIntegral = async (documentoId, payload) => {
  const response = await apiClient(
    `/documentos-compras/${documentoId}/verificar-interpretacion-integral`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  )
  const data = await leerJson(response, 'No se pudo volver a verificar la interpretación.')
  if (!respuestaIntegralConBorradorValida(data) || data.metadatos != null) {
    throw new DocumentosComprasServiceError('La respuesta de la verificación no es válida.', response.status)
  }
  const resultado = { ...data }
  delete resultado.ok
  delete resultado.metadatos
  return resultado
}

export const obtenerReglasEconomicasProveedor = async (documentoId, proveedorId) => {
  const response = await apiClient(
    `/documentos-compras/${documentoId}/reglas-economicas-proveedor/${encodeURIComponent(proveedorId)}`,
  )
  const data = await leerJson(response, 'No se pudieron cargar las reglas económicas del proveedor.')
  if (
    data.reglasEconomicasProveedor == null
    || typeof data.reglasEconomicasProveedor !== 'object'
    || Array.isArray(data.reglasEconomicasProveedor)
  ) {
    throw new DocumentosComprasServiceError(
      'La respuesta de reglas económicas del proveedor no es válida.',
      response.status,
    )
  }
  return data.reglasEconomicasProveedor
}

export const obtenerMapeosExactosProveedor = async (documentoId, proveedorId) => {
  const response = await apiClient(
    `/documentos-compras/${documentoId}/mapeos-exactos-proveedor/${encodeURIComponent(proveedorId)}`,
  )
  const data = await leerJson(response, 'No se pudieron obtener las asociaciones aprendidas del proveedor.')
  if (!Array.isArray(data.mapeos)) {
    throw new DocumentosComprasServiceError(
      'La respuesta de asociaciones aprendidas no es válida.',
      response.status,
    )
  }
  return data.mapeos
}

// Sincroniza el catálogo local de artículos con WinDev (incremental) para que un artículo dado de
// alta externamente aparezca en las sugerencias, sin recargar la revisión ni perder su trabajo.
export const actualizarCatalogoArticulos = async () => {
  const response = await apiClient('/sync/articulos', { method: 'POST' })
  await leerJson(response, 'No se pudo actualizar el catálogo de artículos.')
}

export const obtenerCandidatos = async (documentoId, numeroLinea, proveedorId = null) => {
  const query = proveedorId == null || proveedorId === ''
    ? ''
    : `?proveedorId=${encodeURIComponent(proveedorId)}`
  const response = await apiClient(
    `/documentos-compras/${documentoId}/lineas/${numeroLinea}/candidatos${query}`,
  )
  const data = await leerJson(response, 'No se pudieron cargar candidatos para la línea.')

  if (!Array.isArray(data.candidatos)) {
    throw new DocumentosComprasServiceError(
      'La respuesta de candidatos no es válida.',
      response.status,
    )
  }

  return data.candidatos.slice(0, 5)
}

export const confirmarVerificacion = async (documentoId, confirmada, correcciones = null) => {
  const response = await apiClient(`/documentos-compras/${documentoId}/verificacion-documental`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(correcciones != null ? { confirmada, correcciones } : { confirmada }),
  })
  const data = await leerJson(response, 'No se pudo guardar la verificación documental.')

  if (data.verificacionDocumental == null || typeof data.verificacionDocumental.confirmada !== 'boolean') {
    throw new DocumentosComprasServiceError(
      'La respuesta de verificación no es válida.',
      response.status,
    )
  }

  return {
    verificacionDocumental: data.verificacionDocumental,
    huellasEvidencia: data.huellasEvidencia != null && typeof data.huellasEvidencia === 'object' ? data.huellasEvidencia : null,
  }
}

export const confirmarRevision = async (documentoId, payload) => {
  const response = await apiClient(`/documentos-compras/${documentoId}/confirmar-revision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await leerJson(response, 'No se pudo confirmar la revisión.')

  if (
    !data.documento || typeof data.documento !== 'object'
    || data.documento.id !== documentoId
    || data.documento.estado !== 'PENDIENTE'
    || typeof data.documento.listoParaRegistrar !== 'boolean'
    || typeof data.documento.updatedAt !== 'string'
    || !data.datos || typeof data.datos !== 'object'
  ) {
    throw new DocumentosComprasServiceError(
      'La respuesta de confirmación no es válida.',
      response.status,
    )
  }

  return {
    documento: data.documento,
    datos: data.datos,
  }
}

export const evaluarCantidadDocumento = async (entrada) => {
  const response = await apiClient('/documentos-compras/evaluar-cantidad', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entrada),
  })
  const data = await leerJson(response, 'No se pudo evaluar la cantidad SES.')
  if (!data.resolucionCantidad || typeof data.resolucionCantidad !== 'object') {
    throw new DocumentosComprasServiceError(
      'La respuesta de evaluación de cantidad no es válida.',
      response.status,
    )
  }
  return data.resolucionCantidad
}

export const verificarDuplicadoDocumento = async ({
  proveedorId,
  puntoVenta,
  numeroComprobante,
  comprobanteTipoId,
}) => {
  const query = new URLSearchParams({
    proveedor_id: String(proveedorId),
    punto_venta: String(puntoVenta),
    numero_comprobante: String(numeroComprobante),
    comprobante_tipo_id: String(comprobanteTipoId),
  })
  const response = await apiClient(`/comprobantes/verificar-duplicado?${query}`)
  const data = await leerJson(response, 'No se pudo verificar si el comprobante ya existe.')

  if (typeof data.duplicado !== 'boolean') {
    throw new DocumentosComprasServiceError(
      'La respuesta de verificación de duplicado no es válida.',
      response.status,
    )
  }

  return {
    duplicado: data.duplicado,
    comprobanteId: data.comprobante_id ?? null,
  }
}

export const subirDocumento = async (archivo) => {
  const formData = new FormData()
  formData.append('archivo', archivo)

  const response = await apiClient('/documentos-compras', {
    method: 'POST',
    body: formData,
  })
  const data = await leerJson(response, 'No se pudo subir el documento.')

  if (!data.documento || typeof data.documento !== 'object') {
    throw new DocumentosComprasServiceError(
      'La respuesta del documento no es válida.',
      response.status,
    )
  }

  return data.documento
}

export const subirPdf = subirDocumento

export const crearDocumentoDesdeCapturaMovil = async (paginas) => {
  const formData = new FormData()

  paginas.forEach((pagina, indice) => {
    formData.append('imagenes', pagina.file, pagina.file.name || `pagina-${indice + 1}`)
  })
  formData.append(
    'rotaciones',
    JSON.stringify(paginas.map((pagina) => pagina.rotationQuarterTurns)),
  )

  const response = await apiClient('/documentos-compras/captura-movil', {
    method: 'POST',
    body: formData,
  })
  const data = await leerJson(response, 'No se pudo enviar el comprobante.')

  if (
    !data.documento || typeof data.documento !== 'object'
    || data.documento.origen !== 'CAPTURA_MOVIL'
    || data.documento.estado !== 'PENDIENTE'
    || data.documento.pdfPageCount !== paginas.length
    || data.documento.tieneJson !== false
  ) {
    throw new DocumentosComprasServiceError(
      'La respuesta del documento no es válida.',
      response.status,
    )
  }

  return data.documento
}

export const extraerDocumento = async (documentoId) => {
  const response = await apiClient(`/documentos-compras/${documentoId}/extraer`, {
    method: 'POST',
  })
  const data = await leerJson(response, 'No se pudieron extraer los datos.')

  if (
    !data.documento || typeof data.documento !== 'object'
    || typeof data.reutilizado !== 'boolean'
    || !data.datos || typeof data.datos !== 'object'
  ) {
    throw new DocumentosComprasServiceError(
      'La respuesta de extracción no es válida.',
      response.status,
    )
  }

  return {
    reutilizado: data.reutilizado,
    documento: data.documento,
    datos: data.datos,
  }
}

export const eliminarDocumento = async (documentoId) => {
  const response = await apiClient(`/documentos-compras/${documentoId}`, {
    method: 'DELETE',
  })

  return leerJson(response, 'No se pudo eliminar el documento.')
}

export const obtenerPdf = async (documentoId) => {
  const response = await apiClient(`/documentos-compras/${documentoId}/pdf`)

  if (!response.ok) {
    let message = 'No se pudo obtener el PDF.'

    try {
      const data = await response.json()
      if (typeof data?.error === 'string' && data.error.trim()) {
        message = data.error
      }
    } catch {
      // Se conserva el mensaje seguro cuando el servidor no devuelve JSON.
    }

    throw new DocumentosComprasServiceError(message, response.status)
  }

  return response.blob()
}
