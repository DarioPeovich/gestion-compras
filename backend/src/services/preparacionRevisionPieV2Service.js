import { empresaHabilitadaParaIAPieV2 } from '../config/openaiPieV2Config.js'
import { escrituraPieV2Habilitada } from '../config/pieV2Config.js'
import { comprobarTotalesImpresosPieV2, construirEntradaPieV2 } from '../domain/interpretacionPie/entrada/entradaPieV2.js'
import { PieV2Error } from '../domain/interpretacionPie/erroresPieV2.js'
import { construirEvidenciaIAPieV2 } from '../domain/interpretacionPie/evidenciaIAPieV2.js'
import { aplicarPerfilPieV2 } from '../domain/interpretacionPie/perfilPieV2.js'
import { decisionesPerfilPersistidasPieV2 } from '../domain/interpretacionPie/persistenciaPieV2.js'
import { proyectarPreparacionPieV2, resumirPerfilPreparacionPieV2 } from '../domain/interpretacionPie/preparacionPieV2.js'
import { decidirConsultaIAPieV2, evaluarPropuestaIAPieV2 } from '../domain/interpretacionPie/propuestaIAPieV2.js'
import { cargarCatalogoTributarioEmpresa } from './catalogoTributarioEmpresaService.js'
import { validarSolicitudPreparacionPieV2 } from './confirmacionPieV2Service.js'
import {
  CODIGOS_RECHAZO_REVISION,
  ConfirmacionRevisionDocumentoComprasError,
  planificarRevision,
  prepararLecturasRevision,
  validarEntradaRevision,
  validarIdDocumentoRevision,
} from './confirmacionRevisionDocumentoComprasService.js'
import { IAContextualPublicaError, consultarIAConGuarda, guardaIAContextualProceso, registradorIAConsola } from './iaContextualOperacion.js'
import { crearServicioInterpretacionPieV2IA } from './interpretacionPieV2IAService.js'
import { obtenerTiposIva } from './ivaTiposService.js'
import { leerPerfilPieV2Compatible } from './perfilPieV2Service.js'
import { fetchWinDev } from './windevHttp.js'

// Preparación READ-ONLY de la entrada del pie v2 (P7B-0). Ejecuta exactamente el mismo armado que la
// confirmación R2 (planificarRevision, en modo pie v2) con un escritor simulado: los efectos laterales
// (aprendizaje de mappings, actualización del proveedor) sólo se describen en `planEfectos`. No abre
// transacciones, no escribe, no aprende, no llama a la IA y no recibe ni devuelve decisiones del pie ni
// respuestas de la IA. El único HTTP (maestros, tipos de IVA y catálogo) ocurre en las lecturas
// previas, como en la confirmación.

// Escritor simulado: no ejecuta nada. Lo que el armado necesita para seguir (las asociaciones ya
// decididas para una clave de mapping) lo conserva el propio armado en memoria.
export const escritorRevisionSimulado = Object.freeze({ ejecutar: async () => null })

export const crearPreparacionRevisionPieV2 = ({
  ahora = () => new Date(),
  fetchImpl = fetchWinDev,
  cargarTiposIva = obtenerTiposIva,
  cargarCatalogoTributario = cargarCatalogoTributarioEmpresa,
} = {}) => ({
  // `payload` es exactamente el de confirmar-revision sin `pieV2` (y nunca una contingencia).
  prepararRevisionPieV2: async ({ db, id, payload, windevApiUrl, usuarioId = null }) => {
    const documentoId = validarIdDocumentoRevision(id)
    if (payload != null && typeof payload === 'object' && Object.hasOwn(payload, 'pieV2')) {
      throw new PieV2Error('PIE_V2_SOLICITUD_INVALIDA')
    }
    const entrada = validarEntradaRevision(payload)
    if (entrada.contingencia) throw new PieV2Error('PIE_V2_CONTINGENCIA_NO_PERMITIDA')
    const lecturas = await prepararLecturasRevision({
      db, entrada, modoPieV2: true, windevApiUrl, fetchImpl, cargarTiposIva, cargarCatalogoTributario,
    })
    const armado = await planificarRevision({
      lector: db,
      escritor: escritorRevisionSimulado,
      documentoId,
      entrada,
      lecturas,
      modoPieV2: true,
      usuarioId,
      ahora,
    })
    return {
      documentoId,
      datosFinales: armado.datosFinales,
      maestrosPieV2: armado.maestrosPieV2,
      // json_updated_at leído del documento (ISO), para contexto.versionDatos de P2.
      contextoVersionDatos: armado.contextoVersionDatos,
      configuracionTributos: lecturas.preparacionPieV2.configuracionTributos,
      catalogoTributario: lecturas.preparacionPieV2.catalogoTributario,
      planEfectos: armado.planEfectos,
      // Proveedor confirmado de la revisión (para el perfil aprendido) y bloque v2 persistido (sus
      // decisiones PERFIL_LOCAL confirmadas prevalecen sobre una nueva proyección).
      proveedorId: armado.proveedorId,
      bloquePersistido: armado.proteccionPieV2?.bloque ?? null,
      // Versión leída (interna): para comprobar que no cambió antes de responder.
      versionLeida: { updatedAt: armado.documento.updated_at, jsonUpdatedAt: armado.documento.json_updated_at ?? null },
    }
  },
})

// ───────────── Endpoint de preparación (P7B-1 y P7B-3): sin escrituras, a lo sumo una consulta a la IA ─────────────

// Rechazos del armado compartido → códigos cerrados con mensaje fijo (algunos mensajes del armado
// incluyen evidencia del documento; acá nunca se exponen).
const traducirRechazoRevision = (error) => {
  if (!(error instanceof ConfirmacionRevisionDocumentoComprasError)) return error
  if (error.codigo === CODIGOS_RECHAZO_REVISION.DOCUMENTO_MODIFICADO) return new PieV2Error('PIE_V2_CONCURRENCIA')
  if (error.codigo === CODIGOS_RECHAZO_REVISION.DOCUMENTO_NO_ENCONTRADO) return new PieV2Error('PIE_V2_DOCUMENTO_NO_ENCONTRADO')
  if (error.codigo === CODIGOS_RECHAZO_REVISION.DOCUMENTO_NO_REVISABLE) return new PieV2Error('PIE_V2_DOCUMENTO_NO_REVISABLE')
  if (error.status === 400) return new PieV2Error('PIE_V2_SOLICITUD_INVALIDA')
  if (error.status === 409 || error.status === 404) return new PieV2Error('PIE_V2_REVISION_NO_PREPARABLE')
  return error
}

const mismaFecha = (a, b) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a == null && b == null)

// Segunda lectura obligatoria: la preparación incluye HTTP y varias lecturas; nunca se devuelve una
// huella que ya nació obsoleta. Existencia, estado y ambos tokens de versión.
const exigirMismaVersion = async ({ db, documentoId, versionLeida }) => {
  const actual = await db.compras_documentos.findUnique({
    where: { id: documentoId },
    select: { estado: true, updated_at: true, json_updated_at: true },
  })
  if (actual == null || actual.estado !== 'PENDIENTE'
    || !mismaFecha(actual.updated_at, versionLeida.updatedAt)
    || !mismaFecha(actual.json_updated_at ?? null, versionLeida.jsonUpdatedAt)) {
    throw new PieV2Error('PIE_V2_CONCURRENCIA')
  }
}

// Metadatos públicos de una consulta: sólo modelo y duración (nunca usage, request ID ni diagnóstico).
const iaEjecutada = (estado, metadatos, codigo = null) => ({
  estado,
  codigo,
  modelo: typeof metadatos?.modelo === 'string' ? metadatos.modelo : null,
  duracionMs: Number.isFinite(metadatos?.duracionMs) ? metadatos.duracionMs : null,
})
const iaSinConsulta = (estado) => ({ estado, codigo: null, modelo: null, duracionMs: null })

export const crearPreparacionInterpretacionPieV2 = ({
  escrituraPieV2 = escrituraPieV2Habilitada,
  preparacion = crearPreparacionRevisionPieV2(),
  // IA del pie v2 (P7B-3): habilitación por empresa (la de la IA contextual), servicio, guarda por
  // proceso y registrador seguro compartidos con las demás inferencias.
  empresaHabilitadaIA = empresaHabilitadaParaIAPieV2,
  interpretacionIA = crearServicioInterpretacionPieV2IA(),
  guardaIA = guardaIAContextualProceso,
  registrarIA = registradorIAConsola,
  // Pie v2 aprendido del perfil del proveedor (sólo lectura).
  leerPerfilPieV2 = leerPerfilPieV2Compatible,
} = {}) => ({
  prepararInterpretacionPieV2: async ({ db, id, payload, windevApiUrl, empresaId = null, usuarioId = null }) => {
    try {
      const documentoId = validarIdDocumentoRevision(id)
      // Antes de validar el payload, leer el documento o cargar catálogos.
      if (escrituraPieV2(empresaId) !== true) throw new PieV2Error('PIE_V2_NO_HABILITADO')
      const solicitud = validarSolicitudPreparacionPieV2(payload)
      const preparada = await preparacion.prepararRevisionPieV2({
        db, id: documentoId, payload: solicitud.revision, windevApiUrl, usuarioId,
      })
      const construccion = construirEntradaPieV2({
        datos: preparada.datosFinales,
        maestros: preparada.maestrosPieV2,
        configuracionTributos: preparada.configuracionTributos,
        catalogoTributario: preparada.catalogoTributario,
        decisionesOperador: solicitud.decisiones,
        resolucionesTributariasOperador: solicitud.resolucionesTributariasOperador,
        respuestaIA: null,
        contexto: { documentoId: preparada.documentoId, versionDatos: preparada.contextoVersionDatos },
      })
      // Pie aprendido ANTES de decidir la IA: el perfil compatible del proveedor se proyecta sobre las
      // observaciones de este documento (decisiones PERFIL_LOCAL), junto con las aprendidas ya confirmadas
      // en el documento, y P1 verifica todo con los importes actuales.
      let lecturaPerfil = { estado: 'SIN_PERFIL' }
      let aplicacionPerfil = null
      let entrada = construccion.construible ? construccion.entrada : null
      if (construccion.construible) {
        lecturaPerfil = await leerPerfilPieV2({ db, datos: preparada.datosFinales, proveedorId: preparada.proveedorId })
        aplicacionPerfil = aplicarPerfilPieV2({
          entrada: construccion.entrada,
          seccion: lecturaPerfil.estado === 'COMPATIBLE' ? lecturaPerfil.seccion : null,
          persistidas: decisionesPerfilPersistidasPieV2(preparada.bloquePersistido),
        })
        entrada = aplicacionPerfil.entrada
      }
      const resultado = construccion.construible ? aplicacionPerfil.resultado : null
      const perfil = resumirPerfilPreparacionPieV2({ lectura: lecturaPerfil, aplicacion: aplicacionPerfil, resultadoSinIA: resultado })
      // Con un perfil compatible aplicado (o decisiones aprendidas del documento) la IA nunca se consulta
      // sola: queda como acción explícita del operador (CONSULTAR) sobre el residuo.
      const perfilIntentado = !['SIN_PERFIL', 'INCOMPATIBLE'].includes(perfil.estado)

      // ¿Consultar a la IA? Sólo con un residuo sin bloqueos y la empresa habilitada: en modo
      // SI_CORRESPONDE si no se intentó aplicar un perfil, o en modo CONSULTAR (acción explícita del
      // operador); a lo sumo una vez, bajo la guarda compartida. Una falla de la IA nunca pierde la
      // preparación determinística.
      const consulta = decidirConsultaIAPieV2({ construible: construccion.construible, resultadoSinIA: resultado })
      let ia = iaSinConsulta(consulta.estado === 'OMITIDA' ? 'OMITIDA' : 'NO_REQUERIDA')
      let evaluacion = null
      if (consulta.estado === 'REQUERIDA') {
        if (solicitud.ia === 'NO_CONSULTAR' || (solicitud.ia === 'SI_CORRESPONDE' && perfilIntentado)) ia = iaSinConsulta('NO_SOLICITADA')
        else if (empresaHabilitadaIA(empresaId) !== true) ia = iaSinConsulta('NO_HABILITADA')
        else {
          try {
            const { respuesta, metadatos } = await consultarIAConGuarda({
              interpretacionContextual: interpretacionIA,
              guardaIA,
              registrarIA,
              datos: construirEvidenciaIAPieV2({ entrada, resultadoSinIA: resultado }),
              empresaId,
              usuarioId,
              documentoId: preparada.documentoId,
            })
            const evaluada = evaluarPropuestaIAPieV2({
              entrada, resultadoSinIA: resultado, respuestaIA: respuesta, huellaRespuesta: resultado.huellaInsumos,
            })
            if (evaluada.estado === 'IA_RESPUESTA_INVALIDA') {
              ia = iaEjecutada('FALLIDA', metadatos, 'IA_RESPUESTA_INVALIDA')
            } else {
              ia = iaEjecutada('EJECUTADA', metadatos)
              evaluacion = evaluada
            }
          } catch (error) {
            if (!(error instanceof IAContextualPublicaError)) throw error
            ia = iaSinConsulta('FALLIDA')
            ia.codigo = error.code
          }
        }
      }

      // Después de toda la inferencia y antes de responder: si el documento cambió, nada se devuelve.
      await exigirMismaVersion({ db, documentoId, versionLeida: preparada.versionLeida })
      return {
        preparacion: proyectarPreparacionPieV2({
          documento: { id: preparada.documentoId, updatedAt: preparada.versionLeida.updatedAt.toISOString() },
          construccion,
          resultado,
          ia,
          evaluacion,
          perfil,
          // Comprobación diferida desde ECONOMIA: totales impresos de los renglones con el pie resuelto.
          comprobarTotalesImpresos: (mostrado) => comprobarTotalesImpresosPieV2({
            datos: preparada.datosFinales, maestros: preparada.maestrosPieV2, resultado: mostrado,
          }),
        }),
      }
    } catch (error) {
      throw traducirRechazoRevision(error)
    }
  },
})

const preparacionInterpretacionPieV2 = crearPreparacionInterpretacionPieV2()
export default preparacionInterpretacionPieV2
