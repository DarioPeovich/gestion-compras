import { construirConceptosPieFactura } from '../../services/conceptosPieFactura.js'

// Persistencia de la revisión que el operador confirma en el Review de Laboratorio 2. Lógica pura (sin React, red ni IA).
//
// Reutiliza el mecanismo existente de confirmación del documento (POST confirmar-revision) en su salida CONTINGENCIA, con el
// motivo de origen LABORATORIO_2: sólo es la compatibilidad técnica para que NuevoComprobante complete la economía (que ya viene de
// Laboratorio 2) y el registro conserve todas sus validaciones. No declara que la interpretación económica haya fallado.
//
// Sólo se persiste lo que el operador confirmó de verdad en esta pantalla:
//  - tipo de comprobante, proveedor y total documental (tres confirmaciones explícitas);
//  - el artículo SES de cada renglón (matching ya confirmado en Laboratorio 2);
//  - el tributo y el rol de los conceptos del pie que eligió (resoluciones TRIBUTO_SES del pie).
// No viajan cantidades, costos, impuestos internos ni ninguna economía, y no se inventa ninguna otra decisión.

export const MOTIVO_REVISION_LABORATORIO_2 = 'LABORATORIO_2'
export const CLAVE_TOTAL_COMPROBANTE = 'ESTRUCTURAL:TOTAL_COMPROBANTE'

export class RevisionLabo2Error extends Error {
  constructor(mensaje) {
    super(mensaje)
    this.name = 'RevisionLabo2Error'
  }
}

const idPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const entero = (valor) => (valor === null || valor === undefined || valor === '' ? null : Number(valor))
const objeto = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)

// ── Confirmación ligada a la ejecución (COMPACTA_2) ─────────────────────────────────────────────────────────────────────────────────
export const esFuenteCompacta2 = (fuente) => ['COMPACTA_2', 'FISCAL_EXPERIMENTAL_1', 'FISCAL_CLASIFICADO_1', 'FISCAL_INCERTIDUMBRE_1', 'FISCAL_MODALIDAD_1', 'FISCAL_ORIENTATIVA_1', 'FISCAL_ORIENTATIVA_2', 'FISCAL_ORIENTATIVA_3', 'FISCAL_AUTONOMA_1', 'FISCAL_AUTONOMA_SIN_PACK_1'].includes(fuente?.contrato?.familia)

// Cuerpo que se guarda junto a la ejecución revisada: las decisiones del operador tal como están en pantalla.
export const construirCuerpoConfirmacionEjecucion = ({ decisiones, proveedorId }) => ({
  decisiones: {
    tributos: decisiones?.tributos ?? {},
    ...(decisiones?.iva == null || Object.keys(decisiones.iva).length === 0 ? {} : { iva: decisiones.iva }),
    ...(decisiones?.cantidades == null || Object.keys(decisiones.cantidades).length === 0 ? {} : { cantidades: decisiones.cantidades }),
    totalCalculadoConfirmado: decisiones?.totalCalculadoConfirmado === true,
  },
  proveedorId: idPositivo(Number(proveedorId)) ? Number(proveedorId) : null,
})

// Decisiones que el operador ya confirmó para ESTA ejecución (null si no hay): son las que prevalecen sobre cualquier reconstrucción.
export const decisionesConfirmadasDeLaEjecucion = (fuente) => {
  const confirmacion = esFuenteCompacta2(fuente) ? fuente.confirmacionReview : null
  if (!objeto(confirmacion?.decisiones)) return null
  const { tributos = {}, iva, cantidades, totalCalculadoConfirmado = false } = confirmacion.decisiones
  return { tributos, ...(iva == null ? {} : { iva }), ...(cantidades == null ? {} : { cantidades }), totalCalculadoConfirmado: totalCalculadoConfirmado === true }
}

// Una interpretación COMPACTA_2 sin confirmación del Review no continúa a NuevoComprobante (ni una anterior ni una sin revisar).
export const motivoIngresoBloqueado = (fuente) => (esFuenteCompacta2(fuente) && fuente.confirmacionReview == null
  ? 'La interpretación vigente de este documento (ejecución ' + fuente.ejecucionId + ') todavía no fue confirmada en Review. Confirmala antes de continuar.'
  : null)

export const confirmacionesIniciales = () => ({ tipo: false, proveedor: false, total: false })
export const confirmacionesCompletas = (confirmaciones) => confirmaciones?.tipo === true
  && confirmaciones?.proveedor === true && confirmaciones?.total === true

// Total impreso del documento (concepto estructural del pie) o null si el documento no lo informa como un único importe.
export const totalImpresoDelDocumento = (datos) => {
  const total = construirConceptosPieFactura(datos).find((concepto) => concepto.claveConcepto === CLAVE_TOTAL_COMPROBANTE)
  return total?.importe ?? null
}

const clavesDelPie = (datos) => new Set(construirConceptosPieFactura(datos).map((concepto) => concepto.claveConcepto))

// ¿La revisión persistida corresponde a una confirmación hecha en Laboratorio 2?
export const revisadoEnLaboratorio2Persistido = (datos) => datos?.resultadoRevision?.estado === 'CONTINGENCIA'
  && datos.resultadoRevision.confirmadoPorOperador === true
  && Array.isArray(datos.resultadoRevision.motivosContingencia)
  && datos.resultadoRevision.motivosContingencia.includes(MOTIVO_REVISION_LABORATORIO_2)

// Proveedor ya confirmado en el documento (para reanudar sin volver a elegirlo), o null.
export const proveedorPersistido = (datos) => {
  const proveedor = datos?.proveedorResuelto
  return proveedor?.estado === 'RESUELTO' && idPositivo(Number(proveedor.proveedorId)) ? Number(proveedor.proveedorId) : null
}

// Decisiones de tributo y rol del pie ya confirmadas en el documento, con la forma de `decisiones.tributos` del Review. Sólo se
// reanudan las que siguen correspondiendo a un concepto del pie del documento y están completas (tributo y rol).
export const decisionesTributosPersistidas = (datos) => {
  const claves = clavesDelPie(datos)
  const tributos = {}
  for (const resolucion of Array.isArray(datos?.resolucionesPieFactura) ? datos.resolucionesPieFactura : []) {
    if (resolucion?.tipoResolucion !== 'TRIBUTO_SES' || !claves.has(resolucion.claveConcepto)) continue
    if (!idPositivo(resolucion.tributoSesId) || !idPositivo(resolucion.tributosRolesID)) continue
    tributos[resolucion.claveConcepto] = { tributoSesId: String(resolucion.tributoSesId), tributosRolesID: String(resolucion.tributosRolesID) }
  }
  return tributos
}

// Resoluciones del pie a persistir: las existentes (sin pisar nada ajeno) + el total estructural confirmado + los tributos completos
// que el operador eligió para conceptos que existen en el pie del documento. Un concepto sin clave en el pie (p. ej. un residual
// calculado) no tiene dónde persistirse y se informa en `noPersistidos`.
export const resolucionesPieConfirmadas = ({ datos, tributosAdicionales }) => {
  const claves = clavesDelPie(datos)
  const propias = new Map()
  const noPersistidos = []
  propias.set(CLAVE_TOTAL_COMPROBANTE, {
    claveConcepto: CLAVE_TOTAL_COMPROBANTE, tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null,
  })
  for (const tributo of tributosAdicionales ?? []) {
    const tributoSesId = entero(tributo?.tributoSesId)
    const tributosRolesID = entero(tributo?.tributosRolesID)
    if (!idPositivo(tributoSesId) || !idPositivo(tributosRolesID)) continue
    if (!claves.has(tributo.claveConcepto)) { noPersistidos.push(tributo.claveConcepto); continue }
    propias.set(tributo.claveConcepto, {
      claveConcepto: tributo.claveConcepto, tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId, tributosRolesID,
    })
  }
  const existentes = (Array.isArray(datos?.resolucionesPieFactura) ? datos.resolucionesPieFactura : [])
    .filter((resolucion) => !propias.has(resolucion?.claveConcepto))
  return { resoluciones: [...existentes, ...propias.values()], noPersistidos }
}

// Cuerpo de POST /documentos-compras/:id/confirmar-revision (salida CONTINGENCIA con el motivo LABORATORIO_2).
//  revision: respuesta de GET /revision ({ documento: { updatedAt }, datos }).
//  dto: DTO de NuevoComprobante ya hidratado y con las decisiones del operador aplicadas (tipo, proveedor, tributosAdicionales).
//  fuente: ejecución guardada de Laboratorio 2 (el artículo SES confirmado de cada renglón sale de su entrada).
export const construirPayloadConfirmacionLabo2 = ({ revision, dto, fuente, confirmaciones }) => {
  if (!confirmacionesCompletas(confirmaciones)) throw new RevisionLabo2Error('Confirmá el tipo de comprobante, el proveedor y el total documental.')
  const datos = revision?.datos
  if (!objeto(datos) || datos.schemaVersion !== 'compras_documento_v2') throw new RevisionLabo2Error('La confirmación sólo está disponible para documentos OCR v2.')
  if (typeof revision?.documento?.updatedAt !== 'string') throw new RevisionLabo2Error('La revisión no conserva su versión.')
  if (totalImpresoDelDocumento(datos) == null) {
    throw new RevisionLabo2Error('El documento no informa un total impreso único: no se puede confirmar el total documental.')
  }
  const proveedorId = Number(dto?.proveedor?.proveedorId)
  if (!idPositivo(proveedorId)) throw new RevisionLabo2Error('Falta el proveedor SES.')
  const tipoId = Number(dto?.tipo?.tipoId)
  const codigoSes = dto?.tipo?.ficha?.descrip_abrev
  if (!idPositivo(tipoId) || typeof codigoSes !== 'string' || codigoSes === '') throw new RevisionLabo2Error('Falta el tipo de comprobante SES.')

  const articulosPorRenglon = new Map((fuente?.entrada?.conocidoPorSes?.articulosPorRenglon ?? []).map((item) => [item.numeroLinea, item]))
  const articulosConfirmados = datos.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO').map((linea) => {
    const conocido = articulosPorRenglon.get(linea.numeroLinea)
    const articuloId = conocido?.articuloSesId
    if (!idPositivo(articuloId)) throw new RevisionLabo2Error(`El renglón ${linea.numeroLinea} no tiene un artículo SES confirmado en Laboratorio 2.`)
    // Una asociación que el documento ya traía de un mapeo aprendido (misma coincidencia) se conserva como tal; cualquier otra es una
    // selección del operador. Nunca se acepta reemplazar un mapeo aprendido distinto: si existe uno, el servidor lo informa.
    const resolucion = linea.resolucionArticulo
    const delMapeo = resolucion?.articuloId === articuloId && ['CODIGO_PROVEEDOR', 'DESCRIPCION_APRENDIDA'].includes(resolucion?.origenMatch)
    return {
      numeroLinea: linea.numeroLinea,
      articuloId,
      origenSeleccion: delMapeo ? 'MAPPING_EXISTENTE' : 'BUSQUEDA_MANUAL',
      reemplazoMappingAceptado: false,
      // Contingencia: la cantidad SES queda pendiente (la aporta Laboratorio 2 en NuevoComprobante); no se inventa una confirmación.
      resolucionCantidad: null,
      ...(typeof conocido?.maestro?.esCombustible === 'boolean' ? { esCombustible: conocido.maestro.esCombustible } : {}),
    }
  })

  const base = { ...datos }
  for (const clave of ['interpretacionEconomicaConfirmada', 'interpretacionDescuentosConfirmada', 'resultadoRevision',
    'interpretacionColumnasDetalleConfirmada', 'interpretacionPieObservadoConfirmada']) delete base[clave]
  const { resoluciones, noPersistidos } = resolucionesPieConfirmadas({ datos, tributosAdicionales: dto?.formulario?.tributosAdicionales })
  const payload = {
    updatedAt: revision.documento.updatedAt,
    datos: {
      ...base,
      lineas: base.lineas.map((linea) => { const copia = { ...linea }; delete copia.resolucionEconomica; return copia }),
      resolucionesPieFactura: resoluciones,
    },
    tipoConfirmado: { tipoId, codigoSes },
    proveedorConfirmado: { proveedorId },
    articulosConfirmados,
    salidaRevision: { estado: 'CONTINGENCIA', motivosContingencia: [MOTIVO_REVISION_LABORATORIO_2] },
  }
  return { payload, noPersistidos }
}
