import Ajv2020 from 'ajv/dist/2020.js'

import { DESTINO_LINEA_POR_CLASE_PORTABLE, ESQUEMA_DECISION_PIE_V2, PATRON_ID_OBSERVACION } from '../domain/interpretacionPie/contratoPieV2.js'
import {
  ESTADOS_TOTALES_IMPRESOS_PIE_V2,
  comprobarTotalesImpresosPieV2,
  construirEntradaPieV2,
} from '../domain/interpretacionPie/entrada/entradaPieV2.js'
import { PieV2Error } from '../domain/interpretacionPie/erroresPieV2.js'
import { jsonCanonico } from '../domain/interpretacionPie/observacionesPieV2.js'
import { aplicarPerfilPieV2 } from '../domain/interpretacionPie/perfilPieV2.js'
import { confirmarVigentePieV2, validarResultadoConfirmablePieV2 } from '../domain/interpretacionPie/persistenciaPieV2.js'
import { claveTributoPortable } from '../domain/interpretacionPie/tributosPieV2.js'
import { verificarPieV2 } from '../domain/interpretacionPie/verificadorPieV2.js'
import {
  construirConfiguracionTributariaPortable,
  construirSnapshotCatalogoTributario,
  leerDestinosTributariosConOrigen,
  leerIdentidadesPortablesActivas,
} from './tributosIdentidadEmpresaService.js'

// Confirmación del pie v2 del lado del servidor (R2). Nunca llama a la IA ni confía en una
// interpretación armada por el cliente: recibe sólo las decisiones aceptadas por el operador y la huella
// de insumos que vio, reconstruye la entrada de P2 con el documento final y los maestros y la
// configuración vigentes, ejecuta P2 → P1 y exige un resultado completamente verificable. La respuesta,
// las explicaciones y la procedencia de la IA nunca se persisten (sus decisiones entran por el canal del
// operador). Las decisiones aprendidas del perfil NO las envía el cliente: con la referencia del perfil
// que el operador vio, el servidor vuelve a proyectar el MISMO perfil (o rechaza si cambió) y las
// verifica con el documento final; se persisten con origen PERFIL_LOCAL.

// ── Contrato HTTP de payload.pieV2 (forma exacta en todos los niveles) ──
const objeto = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties })
const idObservacion = { type: 'string', pattern: PATRON_ID_OBSERVACION }
const idLocal = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }

// Partes comunes de la confirmación (R2) y de la preparación (P7B-1). ESQUEMA_DECISION_PIE_V2 no admite
// origen ni explicación: toda decisión recibida es del operador.
const ESQUEMA_DECISIONES_OPERADOR_PIE_V2 = { type: 'array', items: objeto({ id: idObservacion, decision: ESQUEMA_DECISION_PIE_V2 }) }
const ESQUEMA_RESOLUCIONES_TRIBUTARIAS_OPERADOR_PIE_V2 = {
  type: 'array',
  items: objeto({ id: idObservacion, tributoSesId: idLocal, tributosRolesID: idLocal }),
}

// `perfil` (opcional; ausente o null = sin perfil aprendido): la referencia { perfilId, revision } de la
// preparación que el operador aceptó.
const ESQUEMA_REFERENCIA_PERFIL_PIE_V2 = {
  anyOf: [objeto({ perfilId: { type: 'string', pattern: '^[1-9][0-9]{0,18}$' }, revision: idLocal }), { type: 'null' }],
}
export const ESQUEMA_SOLICITUD_PIE_V2 = {
  type: 'object',
  additionalProperties: false,
  required: ['huellaInsumos', 'decisiones', 'resolucionesTributariasOperador'],
  properties: {
    huellaInsumos: { type: 'string', pattern: '^[0-9a-f]{64}$' },
    decisiones: ESQUEMA_DECISIONES_OPERADOR_PIE_V2,
    resolucionesTributariasOperador: ESQUEMA_RESOLUCIONES_TRIBUTARIAS_OPERADOR_PIE_V2,
    perfil: ESQUEMA_REFERENCIA_PERFIL_PIE_V2,
  },
}

// Preparación: sin huella (la calcula el servidor). `revision` es el payload de confirmar-revision y lo
// valida el contrato compartido de la confirmación; acá sólo se exige que sea un objeto.
// `ia` (P7B-3): SI_CORRESPONDE consulta a la IA sólo si hay un residuo que resolver; NO_CONSULTAR es
// la reverificación barata tras una edición del operador y nunca la llama.
// CONSULTAR (acción explícita «Interpretar con IA»): consulta sobre el residuo aunque se haya aplicado un
// perfil aprendido; con un perfil aplicado, SI_CORRESPONDE no consulta (la IA no se llama sola).
export const MODOS_IA_PREPARACION_PIE_V2 = Object.freeze(['SI_CORRESPONDE', 'NO_CONSULTAR', 'CONSULTAR'])
export const ESQUEMA_PREPARACION_PIE_V2 = objeto({
  revision: { type: 'object' },
  decisiones: ESQUEMA_DECISIONES_OPERADOR_PIE_V2,
  resolucionesTributariasOperador: ESQUEMA_RESOLUCIONES_TRIBUTARIAS_OPERADOR_PIE_V2,
  ia: { type: 'string', enum: [...MODOS_IA_PREPARACION_PIE_V2] },
})

const ajvSolicitudes = new Ajv2020({ allErrors: true, strict: true })
const validadorSolicitud = ajvSolicitudes.compile(ESQUEMA_SOLICITUD_PIE_V2)
const validadorPreparacion = ajvSolicitudes.compile(ESQUEMA_PREPARACION_PIE_V2)

export const validarSolicitudPieV2 = (solicitud) => {
  if (!validadorSolicitud(solicitud)) throw new PieV2Error('PIE_V2_SOLICITUD_INVALIDA')
  return structuredClone(solicitud)
}

export const validarSolicitudPreparacionPieV2 = (solicitud) => {
  if (!validadorPreparacion(solicitud)) throw new PieV2Error('PIE_V2_SOLICITUD_INVALIDA')
  return structuredClone(solicitud)
}

// ── Evidencia documental: sólo la escribe la extracción y la Verificación Documental ──
// En el camino v2 la evidencia que lee P2 debe ser exactamente la persistida: el cliente puede
// reenviarla idéntica, nunca alterarla (una alteración cambiaría lo que se verifica).
const EVIDENCIA_DOCUMENTAL_PIE_V2 = Object.freeze([
  'conceptosPieObservados', 'totalesExtraidos', 'ivaExtraido', 'tributosGlobalesExtraidos',
  'verificacionDocumental', 'estructuraColumnasDetalle', 'estructuraColumnasEconomicas',
])
const igualPersistido = (a, b) => jsonCanonico(a ?? null) === jsonCanonico(b ?? null)

export const exigirEvidenciaPersistidaPieV2 = ({ persistidos, confirmados }) => {
  const distinta = EVIDENCIA_DOCUMENTAL_PIE_V2.some((campo) => !igualPersistido(persistidos?.[campo], confirmados?.[campo]))
  const extraidos = new Map((persistidos?.lineas ?? []).map((linea) => [linea.numeroLinea, linea.extraido]))
  const lineaDistinta = (confirmados?.lineas ?? []).some((linea) => (
    !extraidos.has(linea.numeroLinea) || !igualPersistido(extraidos.get(linea.numeroLinea), linea.extraido)
  ))
  if (distinta || lineaDistinta) throw new PieV2Error('PIE_V2_EVIDENCIA_CLIENTE_NO_PERMITIDA')
}

// ── Preparación previa a la transacción (sin HTTP dentro de ella) ──
// Catálogo tributario WinDev estricto (un catálogo caído o inválido es el 503 existente) y
// configuración portable de la empresa con el origen de cada entrada (fuente, id, updatedAt) para el
// control optimista posterior. Nunca usa compras_tributos_mapeo_proveedor ni textos del proveedor.
export const prepararConfirmacionPieV2 = async ({ db, windevApiUrl, cargarCatalogoTributario }) => {
  const catalogo = await cargarCatalogoTributario({ windevApiUrl })
  const configuracionTributos = construirConfiguracionTributariaPortable({
    identidades: await leerIdentidadesPortablesActivas({ db }),
    destinos: await leerDestinosTributariosConOrigen({ db }),
  })
  return { catalogo, catalogoTributario: construirSnapshotCatalogoTributario(catalogo), configuracionTributos }
}

// Maestros para P2: los artículos realmente resueltos en los datos finales, con su alícuota de IVA.
export const maestrosPieV2 = ({ datos, maestrosPorId }) => {
  const ids = [...new Set((datos.lineas ?? [])
    .filter((linea) => linea.tipoLinea === 'ARTICULO' && linea.resolucionArticulo?.estado === 'RESUELTO')
    .map((linea) => linea.resolucionArticulo.articuloId))]
  return ids.map((articuloId) => {
    const alicuota = maestrosPorId.get(articuloId)?.alicuota_iva
    return { articuloId, alicuotaIva: alicuota == null ? null : String(alicuota) }
  })
}

// Configuraciones de la empresa realmente usadas por el resultado (tributos globales resueltos por
// CONFIGURACION), deduplicadas por fuente e id. Una selección explícita del operador no depende de
// ninguna fila de configuración.
export const configuracionesUsadasPieV2 = (resultado) => {
  const porClave = new Map()
  for (const tributo of resultado.tributosGlobales) {
    if (tributo.estado !== 'RESUELTO' || tributo.fuente !== 'CONFIGURACION' || tributo.configuracion == null) continue
    const { fuente, id, updatedAt } = tributo.configuracion
    const clave = `${fuente}:${id}`
    const uso = { tributoSesId: tributo.tributoSesId, tributosRolesID: tributo.tributosRolesID, identidadTributaria: tributo.identidadTributaria }
    const previa = porClave.get(clave)
    if (previa == null) porClave.set(clave, { fuente, id, updatedAt, usos: [uso] })
    else previa.usos.push(uso)
  }
  return [...porClave.values()].sort((a, b) => (a.fuente < b.fuente ? -1 : a.fuente > b.fuente ? 1 : a.id - b.id))
}

// P2 → P1 en el servidor y bloque persistible. Puro: no lee base, red, entorno ni reloj. `verificar`
// y `construirEntrada` son siempre verificarPieV2 y construirEntradaPieV2 en producción (sólo las pruebas
// los reemplazan, para ejercitar rechazos u observar la entrada exacta de P2).
// `perfilPieV2`: lectura actual del perfil (leerPerfilPieV2Compatible) o null. Con `solicitud.perfil`
// debe ser COMPATIBLE y con la MISMA referencia (si no, PIE_V2_PERFIL_CAMBIO); sin referencia no se
// proyecta ningún perfil. `persistidas`: decisiones PERFIL_LOCAL del vigente del documento.
export const confirmarInterpretacionPieV2 = ({
  datos, maestros, configuracionTributos, catalogoTributario, solicitud, contexto, bloque = null, fecha, usuarioId,
  perfilPieV2 = null,
  persistidas = [],
  verificar = verificarPieV2,
  construirEntrada = construirEntradaPieV2,
}) => {
  const referencia = solicitud.perfil ?? null
  if (referencia !== null && (perfilPieV2?.estado !== 'COMPATIBLE'
    || perfilPieV2.referencia.perfilId !== referencia.perfilId || perfilPieV2.referencia.revision !== referencia.revision)) {
    throw new PieV2Error('PIE_V2_PERFIL_CAMBIO')
  }
  const construccion = construirEntrada({
    datos,
    maestros,
    configuracionTributos,
    catalogoTributario,
    decisionesOperador: solicitud.decisiones,
    resolucionesTributariasOperador: solicitud.resolucionesTributariasOperador,
    respuestaIA: null,
    contexto,
  })
  if (!construccion.construible || construccion.entrada.decisiones.ia !== null) throw new PieV2Error('PIE_V2_NO_CONFIRMABLE')
  // Mismo algoritmo que la preparación: precedencia operador > documento > perfil y descarte de lo
  // aprendido que no verifica. Sin perfil ni decisiones aprendidas, la entrada es la de P2 sin cambios.
  const { resultado } = aplicarPerfilPieV2({
    entrada: construccion.entrada,
    seccion: referencia === null ? null : perfilPieV2.seccion,
    persistidas,
    verificar,
  })
  if (resultado.apto !== true) throw new PieV2Error('PIE_V2_NO_CONFIRMABLE')
  if (resultado.huellaInsumos !== solicitud.huellaInsumos) throw new PieV2Error('PIE_V2_HUELLA_CAMBIO')
  if (!validarResultadoConfirmablePieV2(resultado).valido) throw new PieV2Error('PIE_V2_NO_CONFIRMABLE')
  // Misma comprobación que la preparación: con el pie resuelto, los totales impresos de los renglones
  // deben conciliar con el total del comprobante (sin las percepciones resueltas).
  if (comprobarTotalesImpresosPieV2({ datos, maestros, resultado }).estado === ESTADOS_TOTALES_IMPRESOS_PIE_V2.NO_CONCILIA) {
    throw new PieV2Error('PIE_V2_NO_CONFIRMABLE')
  }
  return {
    resultado,
    // Un vigente anterior pasa completo a la historia (RECONFIRMACION_V2); nunca se trunca. El pie v2
    // confirmado ya no se materializa como resoluciones v1: la registración lo lee del vigente.
    interpretacionPieV2: confirmarVigentePieV2({ bloque, resultado, fecha, usuarioId }),
    configuracionesUsadas: configuracionesUsadasPieV2(resultado),
  }
}

// ── Concurrencia de la configuración tributaria (dentro de la transacción) ──
// Cada fila usada se relee con FOR SHARE: una modificación posterior espera al fin de esta transacción
// y una ya confirmada se detecta acá. Falta, desactivación, otra versión u otros IDs → 409. Nunca se
// intenta resolver de nuevo con una configuración distinta.
const iso = (fecha) => (fecha instanceof Date ? fecha.toISOString() : null)

const leerFilaConfiguracion = async (tx, { fuente, id }) => {
  const filas = fuente === 'IDENTIDAD_EMPRESA'
    ? await tx.$queryRaw`
        SELECT id, activo, clase, impuesto, jurisdiccion, tributo_ses_id, tributos_roles_id, updated_at
        FROM public.compras_tributos_identidad_empresa
        WHERE id = ${id}
        FOR SHARE
      `
    : await tx.$queryRaw`
        SELECT id, destino, tributo_ses_id, tributos_roles_id, updated_at
        FROM public.compras_tributos_destino_empresa
        WHERE id = ${id}
        FOR SHARE
      `
  return Array.isArray(filas) && filas.length === 1 ? filas[0] : null
}

const filaSigueVigente = (fila, configuracion) => {
  if (fila == null || Number(fila.id) !== configuracion.id || iso(fila.updated_at) !== configuracion.updatedAt) return false
  if (configuracion.fuente === 'IDENTIDAD_EMPRESA' && fila.activo !== true) return false
  return configuracion.usos.every(({ tributoSesId, tributosRolesID, identidadTributaria }) => (
    Number(fila.tributo_ses_id) === tributoSesId
    && Number(fila.tributos_roles_id) === tributosRolesID
    && (configuracion.fuente === 'IDENTIDAD_EMPRESA'
      ? claveTributoPortable({ clase: fila.clase, impuesto: fila.impuesto ?? null, jurisdiccion: fila.jurisdiccion ?? null })
        === claveTributoPortable(identidadTributaria)
      : DESTINO_LINEA_POR_CLASE_PORTABLE[identidadTributaria.clase] === fila.destino)
  ))
}

export const revalidarConfiguracionPieV2 = async ({ tx, configuraciones }) => {
  for (const configuracion of configuraciones) {
    if (!filaSigueVigente(await leerFilaConfiguracion(tx, configuracion), configuracion)) {
      throw new PieV2Error('PIE_V2_CONFIGURACION_CAMBIO')
    }
  }
}
