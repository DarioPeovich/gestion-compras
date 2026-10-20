import assert from 'node:assert/strict'

import { escrituraPieV2Habilitada } from '../../src/config/pieV2Config.js'
import { prepararObservacionesPieV2 } from '../../src/domain/interpretacionPie/observacionesPieV2.js'
import { crearConfirmacionRevisionDocumentoComprasService } from '../../src/services/confirmacionRevisionDocumentoComprasService.js'
import { crearGuardaConcurrenciaIA } from '../../src/services/iaContextualOperacion.js'
import { crearAprendizajePerfilInterpretacionFactura } from '../../src/services/perfilInterpretacionFacturaLocalService.js'
import {
  crearPreparacionInterpretacionPieV2,
  crearPreparacionRevisionPieV2,
} from '../../src/services/preparacionRevisionPieV2Service.js'
import { crearRepoMappingTributario, crearRepoPerfiles } from './repositoriosPerfilEnMemoria.mjs'
import { USUARIO, documentoV2Base } from './pieV2Persistido.mjs'

// Flujo REAL de Review V2 hasta la confirmación (P2 → P1 → preparación → R2 con aprendizaje), con una base
// de UNA empresa en memoria y la IA siempre simulada (se cuentan sus llamadas). Facturas SINTÉTICAS del
// mismo formato con importes propios: subtotal, IVA, percepciones y total impresos; nada específico de un
// proveedor, texto o importe. Lo usan las pruebas del backend y las del adaptador V2 → NuevoComprobante.

export const DOCUMENTO_ID = '88888888-8888-4888-8888-888888888888'
export const EMPRESA = '55555555-5555-4555-8555-555555555555'
export const UPDATED_AT = new Date('2026-10-19T09:00:00.000Z')
export const JSON_UPDATED_AT = new Date('2026-10-19T09:30:00.000Z')
export const AHORA = new Date('2026-10-19T12:00:00.000Z')
export const PROVEEDOR = 7
export const CUIT = '30715770810'
const ENTORNO = Object.freeze({ SES_PIE_V2_EMPRESAS_HABILITADAS: EMPRESA })
const REGLA_PROVEEDOR = Object.freeze({ version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_SES' }] })
const SEMANTICAS = { Código: 'CODIGO', Descripción: 'DESCRIPCION', Cant: 'CANTIDAD', 'P.UNIT': 'PRECIO_UNITARIO_LISTA', Importe: 'NETO_LINEA' }
export const CATALOGO = () => ({ tributos: new Set([55, 56, 91]), roles: new Set([1, 2]) })
export const IIBB_BA = Object.freeze({ clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' })
export const PERCEPCION_IVA = Object.freeze({ clase: 'PERCEPCION', impuesto: 'IVA', jurisdiccion: null })
// Configuración tributaria LOCAL de la empresa (los IDs no son portables).
export const identidadesEmpresa = ({ iibb = { tributo: 55, rol: 2 }, iva = { tributo: 56, rol: 2 } } = {}) => [
  { id: 9, ...IIBB_BA, tributo_ses_id: iibb.tributo, tributos_roles_id: iibb.rol, activo: true, updated_at: new Date('2026-10-01T00:00:00.000Z') },
  { id: 10, ...PERCEPCION_IVA, tributo_ses_id: iva.tributo, tributos_roles_id: iva.rol, activo: true, updated_at: new Date('2026-10-01T00:00:00.000Z') },
]
export const ARTICULOS = Object.freeze([
  { hfsql_articulos_id: 101, descripcion: 'Articulo uno', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
  { hfsql_articulos_id: 202, descripcion: 'Articulo dos', imp_interno_monto: '0.000000', alicuota_iva: '21.00' },
])

// ── Facturas del mismo formato con importes propios ──
const decimal2 = (valor) => (Math.round(valor * 100) / 100).toFixed(2)
const impreso = (valor) => valor.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// `netos`: neto de cada renglón (IVA 21 %). `percepcion` (IIBB) y `percepcionIva`: importes impresos o
// null. `proyeccionLegacyExtra`: un importe de la proyección OCR paralela de tributos globales que no
// corresponde a ningún concepto del pie (la compatibilidad V1 posicional no puede resolverlo).
// `preciosLista`: precio unitario impreso (P.UNIT) de cada renglón, si se quiere distinto del fixture.
// `ocrDiferente`: la evidencia OCR de las columnas (estructuraColumnasDetalle y estructuraColumnasEconomicas)
// NO coincide con la interpretación confirmada: semánticas nulas (también la del precio, que el OCR no
// identificó: clasificación AMBIGUA) y otra semántica en la cantidad (UNIDAD). La interpretación
// confirmada (la del operador o el perfil) es la de SEMANTICAS; la evidencia queda exactamente como la
// persistió el OCR (y respeta sus propios invariantes de celdas).
export const factura = async ({
  netos, percepcion = null, percepcionIva = null, etiquetas = {}, proyeccionLegacyExtra = null, preciosLista = null, ocrDiferente = false,
} = {}) => {
  const datos = {
    ...(await documentoV2Base()),
    verificacionDocumental: { confirmada: true },
    interpretacionColumnasDetalleConfirmada: {
      version: 1, columnas: Object.keys(SEMANTICAS).map((encabezado, indice) => ({ ordenColumna: indice + 1, semantica: SEMANTICAS[encabezado] })),
    },
  }
  datos.lineas.forEach((linea, indice) => {
    linea.extraido.netoLinea = decimal2(netos[indice])
    linea.extraido.ivaImporte = decimal2(netos[indice] * 0.21)
    if (preciosLista != null) {
      const precio = preciosLista[indice].toFixed(6)
      linea.extraido.precioUnitarioLista = precio
      linea.extraido.valoresEconomicosObservados = linea.extraido.valoresEconomicosObservados
        .map((celda) => (celda.ordenColumna === 4 ? { ...celda, valorObservado: precio, valorDecimal: precio } : celda))
    }
  })
  if (ocrDiferente) {
    const ocr = { Cant: 'UNIDAD' }
    datos.estructuraColumnasDetalle = datos.estructuraColumnasDetalle.map((columna) => ({ ...columna, semantica: ocr[columna.encabezadoObservado] ?? null }))
    datos.estructuraColumnasEconomicas = datos.estructuraColumnasEconomicas.map((columna) => ({ ...columna, semantica: null, clasificacionSemantica: 'AMBIGUA' }))
  }
  const neto = netos.reduce((total, valor) => total + valor, 0)
  const iva = Math.round(neto * 21) / 100
  const total = neto + iva + (percepcion ?? 0) + (percepcionIva ?? 0)
  const observados = [
    { etiqueta: etiquetas.subtotal ?? 'SUBTOTAL', valor: neto, semantica: 'NETO_GRAVADO' },
    { etiqueta: etiquetas.iva ?? 'IVA 21%', valor: iva, semantica: 'IVA_TOTAL' },
    ...(percepcion == null ? [] : [{ etiqueta: etiquetas.percepcion ?? 'PERC IIBB', valor: percepcion, semantica: null }]),
    ...(percepcionIva == null ? [] : [{ etiqueta: etiquetas.percepcionIva ?? 'PERC IVA', valor: percepcionIva, semantica: null }]),
    { etiqueta: etiquetas.total ?? 'TOTAL', valor: total, semantica: 'TOTAL_COMPROBANTE' },
  ]
  datos.conceptosPieObservados = observados.map(({ etiqueta, valor, semantica }, indice) => ({
    orden: indice + 1, etiquetaObservada: etiqueta, valorObservado: impreso(valor), valorDecimal: decimal2(valor), semantica,
  }))
  datos.totalesExtraidos = { ...datos.totalesExtraidos, netoGravado: decimal2(neto), iva: decimal2(iva), tributosTotalesExtraidos: [], total: decimal2(total) }
  datos.ivaExtraido = [{ alicuota: '21.00', baseImponible: decimal2(neto), importe: decimal2(iva) }]
  const globales = (etiqueta, importe) => ({ codigoObservado: null, descripcionObservada: etiqueta, baseImponible: null, alicuota: null, importe: decimal2(importe) })
  datos.tributosGlobalesExtraidos = [
    ...(percepcion == null ? [] : [globales(etiquetas.percepcion ?? 'PERC IIBB', percepcion)]),
    ...(percepcionIva == null ? [] : [globales(etiquetas.percepcionIva ?? 'PERC IVA', percepcionIva)]),
    ...(proyeccionLegacyExtra == null ? [] : [globales('PERCEPCIONES VARIAS', proyeccionLegacyExtra)]),
  ]
  return datos
}

// ── Decisiones del operador (contrato v2) por etiqueta impresa ──
const DECISION = Object.freeze({ rol: 'COMPONENTE', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null })
export const POR_ETIQUETA = Object.freeze({
  SUBTOTAL: { concepto: 'NETO_GRAVADO' },
  'IVA 21%': { concepto: 'IVA', alicuotaIva: '21.000000' },
  'PERC IIBB': { concepto: 'TRIBUTO', identidadTributaria: IIBB_BA },
  'PERC IVA': { concepto: 'TRIBUTO', identidadTributaria: PERCEPCION_IVA },
  TOTAL: { rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE' },
})
export const observaciones = (datos) => prepararObservacionesPieV2(datos.conceptosPieObservados).observaciones
export const idDe = (datos, etiqueta) => observaciones(datos).find(({ etiquetaImpresa }) => etiquetaImpresa === etiqueta).id
export const decisionDe = (etiqueta) => structuredClone({ ...DECISION, ...POR_ETIQUETA[etiqueta] })
export const decisionesOperador = (datos, etiquetas = null) => observaciones(datos)
  .filter(({ etiquetaImpresa }) => etiquetas == null || etiquetas.includes(etiquetaImpresa))
  .map(({ id, etiquetaImpresa }) => ({ id, decision: decisionDe(etiquetaImpresa) }))

// ── Base simulada de UNA empresa: perfiles y mappings persisten entre documentos y servicios ──
export const crearEmpresa = ({ identidades = identidadesEmpresa() } = {}) => ({ perfiles: [], mappings: [], identidades })
// `persistidos`: lo que la base tiene (por defecto, lo mismo que envía el cliente).
const crearDb = ({ empresa, datos, proveedorId, persistidos = datos }) => {
  const fila = { id: DOCUMENTO_ID, estado: 'PENDIENTE', updated_at: UPDATED_AT, json_updated_at: JSON_UPDATED_AT }
  const escrituras = []
  const modelos = (perfiles, mappings) => ({
    compras_documentos: {
      findUnique: async () => ({ ...fila, datos_json: structuredClone(persistidos), json_schema_version: 'compras_documento_v2' }),
      updateMany: async (args) => { escrituras.push(structuredClone(args)); return { count: 1 } },
    },
    compras_articulos_cache: { findMany: async ({ where }) => ARTICULOS.filter((item) => where.hfsql_articulos_id.in.includes(item.hfsql_articulos_id)) },
    compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 1 }), findFirst: async () => ({ id: proveedorId, cuit: CUIT }), update: async () => ({}) },
    compras_comprobantes_tipo: { findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A' }) },
    compras_interpretacion_economica_proveedor: { findMany: async () => [{ destino: 'PRECIO_COSTO', definicion_json: REGLA_PROVEEDOR }] },
    compras_articulos_mapeo_codigo_proveedor: { findFirst: async () => null, create: async ({ data }) => data, update: async ({ data }) => data },
    compras_articulos_mapeo_descripcion_proveedor: { findFirst: async () => null, create: async ({ data }) => data, update: async ({ data }) => data },
    compras_comprobantes: { findFirst: async () => null },
    compras_remitos: { findUnique: async () => null },
    compras_tributos_identidad_empresa: { findMany: async () => structuredClone(empresa.identidades) },
    compras_tributos_destino_empresa: { findMany: async () => [] },
    compras_perfil_interpretacion_factura: perfiles,
    compras_tributos_mapeo_proveedor: mappings,
  })
  const db = {
    ...modelos(crearRepoPerfiles(empresa.perfiles), crearRepoMappingTributario(empresa.mappings)),
    $transaction: async (callback) => {
      const perfiles = structuredClone(empresa.perfiles)
      const mappings = structuredClone(empresa.mappings)
      const tx = {
        ...modelos(crearRepoPerfiles(perfiles), crearRepoMappingTributario(mappings)),
        $queryRaw: async (_strings, ...valores) => structuredClone(empresa.identidades.filter((item) => item.id === valores[0])),
      }
      const resultado = await callback(tx)
      empresa.perfiles.splice(0, empresa.perfiles.length, ...perfiles)
      empresa.mappings.splice(0, empresa.mappings.length, ...mappings)
      return resultado
    },
  }
  return { db, escrituras }
}

// `articulos`: artículo SES de cada renglón (dos renglones pueden asociarse al mismo artículo).
export const revisionPara = (datos, { proveedorId = PROVEEDOR, articulos = [101, 202] } = {}) => ({
  updatedAt: UPDATED_AT.toISOString(),
  datos: structuredClone(datos),
  tipoConfirmado: { tipoId: 1, codigoSes: 'FacCmp_A' },
  proveedorConfirmado: { proveedorId },
  resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
  articulosConfirmados: articulos.map((articuloId, indice) => ({
    numeroLinea: indice + 1, articuloId, origenSeleccion: 'BUSQUEDA_MANUAL', reemplazoMappingAceptado: false, esCombustible: false,
    resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000', cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null },
  })),
})

// ── IA simulada: cuenta llamadas y resuelve el residuo por etiqueta ──
export const iaSimulada = () => {
  const llamadas = []
  return {
    llamadas,
    consultarIA: async ({ datos: evidencia }) => {
      llamadas.push(structuredClone(evidencia))
      return {
        respuesta: {
          estado: 'RESUELTO',
          requiereOperador: false,
          observaciones: evidencia.residuo.map((id) => {
            const { etiquetaImpresa } = evidencia.observaciones.find((item) => item.id === id)
            return { id, ...decisionDe(etiquetaImpresa), explicacion: `Relación aritmética de ${etiquetaImpresa}` }
          }),
          ambiguedades: [],
        },
        metadatos: { modelo: 'modelo-simulado', duracionMs: 10 },
      }
    },
  }
}

export const preparar = async ({
  empresa, datos, proveedorId = PROVEEDOR, articulos, ia = iaSimulada(), decisiones = [], resoluciones = [], modo = 'SI_CORRESPONDE',
}) => {
  const { db } = crearDb({ empresa, datos, proveedorId })
  const { preparacion } = await crearPreparacionInterpretacionPieV2({
    escrituraPieV2: (empresaId) => escrituraPieV2Habilitada(empresaId, ENTORNO),
    preparacion: crearPreparacionRevisionPieV2({ ahora: () => AHORA, cargarTiposIva: async () => [], cargarCatalogoTributario: async () => CATALOGO() }),
    empresaHabilitadaIA: () => true,
    interpretacionIA: ia,
    guardaIA: crearGuardaConcurrenciaIA({ obtenerMaximo: () => 1 }),
    registrarIA: () => {},
  }).prepararInterpretacionPieV2({
    db, id: DOCUMENTO_ID, empresaId: EMPRESA, usuarioId: USUARIO,
    payload: { revision: revisionPara(datos, { proveedorId, articulos }), decisiones, resolucionesTributariasOperador: resoluciones, ia: modo },
  })
  return { preparacion, ia }
}

// Confirmación R2 real. Devuelve los datos finales persistidos y la respuesta del servicio.
export const confirmar = async ({ empresa, datos, proveedorId = PROVEEDOR, articulos, pieV2, persistidos = datos }) => {
  const { db, escrituras } = crearDb({ empresa, datos, proveedorId, persistidos })
  const respuesta = await crearConfirmacionRevisionDocumentoComprasService({
    ahora: () => AHORA,
    cargarTiposIva: async () => [],
    cargarCatalogoTributario: async () => CATALOGO(),
    aprendizajePerfil: crearAprendizajePerfilInterpretacionFactura({ registrar: () => {} }),
    escrituraPieV2: (empresaId) => escrituraPieV2Habilitada(empresaId, ENTORNO),
  }).confirmarRevision({
    db, id: DOCUMENTO_ID, usuarioId: USUARIO, empresaId: EMPRESA,
    payload: { ...revisionPara(datos, { proveedorId, articulos }), pieV2 },
  })
  assert.equal(escrituras.length, 1, 'la confirmación escribe el documento')
  return { final: escrituras[0].data.datos_json, respuesta }
}

// Las selecciones tributarias locales que el operador acepta (las sugeridas por la configuración).
export const seleccionesSugeridas = (preparacion) => preparacion.seleccionesTributariasSugeridas
  .map(({ id, tributoSesId, tributosRolesID }) => ({ id, tributoSesId, tributosRolesID }))

// Revisión completa por el operador: preparar sin IA, aceptar y confirmar por R2.
export const confirmarConOperador = async ({ empresa = crearEmpresa(), datos, articulos }) => {
  const decisiones = decisionesOperador(datos)
  const { preparacion, ia } = await preparar({ empresa, datos, articulos, decisiones, modo: 'NO_CONSULTAR' })
  assert.equal(preparacion.estado, 'LISTA_PARA_CONFIRMAR', JSON.stringify(preparacion.verificacion))
  const { final, respuesta } = await confirmar({
    empresa, datos, articulos,
    pieV2: { huellaInsumos: preparacion.huellaInsumos, decisiones, resolucionesTributariasOperador: seleccionesSugeridas(preparacion) },
  })
  return { empresa, preparacion, final, respuesta, ia }
}

// Revisión desde el perfil aprendido del proveedor: preparar (sin IA) y confirmar con la referencia.
export const confirmarConPerfil = async ({ empresa, datos, articulos }) => {
  const { preparacion, ia } = await preparar({ empresa, datos, articulos })
  assert.equal(preparacion.estado, 'LISTA_PARA_CONFIRMAR', JSON.stringify(preparacion.verificacion))
  const { final, respuesta } = await confirmar({
    empresa, datos, articulos,
    pieV2: {
      huellaInsumos: preparacion.huellaInsumos,
      decisiones: [],
      resolucionesTributariasOperador: seleccionesSugeridas(preparacion),
      perfil: preparacion.perfil.referencia,
    },
  })
  return { preparacion, final, respuesta, ia }
}
