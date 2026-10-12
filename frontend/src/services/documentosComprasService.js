import { interpretacionDescuentosEstructuraValida } from '../utils/descuentosComercialesAbsorbidos.js'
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

  return {
    documento: data.documento,
    datos: data.datos,
    sugerencias: data.sugerencias,
    propuestasEconomicas: data.propuestasEconomicas ?? [],
    reglasEconomicasProveedor: data.reglasEconomicasProveedor ?? {},
    reglasEconomicasDocumentales: data.reglasEconomicasDocumentales ?? {},
    reglasEconomicasHistoricas: data.reglasEconomicasHistoricas ?? {},
    reglasEconomicas: data.reglasEconomicas ?? {},
    // Sólo habilita ofrecer un análisis NUEVO con IA; cualquier otro valor equivale a deshabilitado.
    capacidades: {
      interpretacionContextualIA: data.capacidades?.interpretacionContextualIA === true,
      interpretacionIntegralIA: data.capacidades?.interpretacionIntegralIA === true,
    },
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

  return { verificacionDocumental: data.verificacionDocumental }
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
