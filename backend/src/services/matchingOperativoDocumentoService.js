import { DocumentosComprasError } from './documentosComprasService.js'
import articulosProveedoresWebDevService, {
  RESULTADOS_ACTUALIZACION, codigoProveedorUtilizable, construirItemActualizacion,
} from './articulosProveedoresWebDevService.js'
import laboratorioIaPresentacionesService from './laboratorioIaPresentacionesService.js'
import laboratorioIaService from './laboratorioIaService.js'
import { ReservaDocumentoError, reservaTrabajoDocumentoService } from './reservaTrabajoDocumentoService.js'
import { normalizarCodigoProveedor, normalizarDescripcionProveedor } from '../utils/normalizacionArticulosProveedor.js'

// Matching operativo con persistencia anticipada (nuevo circuito de Preparación). Dos operaciones:
//  - `reconciliarRenglon` (sólo lectura): contrasta el aprendizaje PostgreSQL con HFSQL según la matriz de decisiones aprobada.
//  - `confirmarRenglon`: persiste, en este orden y de forma idempotente, (1) relación/código/PackCompra en HFSQL por el procedimiento
//    WebDev, (2) aprendizaje en PostgreSQL y (3) la confirmación por factura que consume Laboratorio 2. No hay transacción
//    distribuida: un fallo conserva lo ya logrado, deja el renglón pendiente y el reintento ejecuta sólo lo que falta.
// HFSQL es el maestro; PostgreSQL es acelerador. Un renglón sólo está RESUELTO con relación válida en HFSQL y PackCompra positivo.
// Reserva: las etapas 2 y 3 se ejecutan dentro de `conReservaVigente` (un propietario vencido o reemplazado no escribe); la etapa 1
// valida la reserva antes de llamar a WebDev. Sin reserva (exigencia global desactivada y sin token) no se fuerza ninguna.

export const ESTADOS_RENGLON_MATCHING = Object.freeze({ RESUELTO: 'RESUELTO', CANDIDATO: 'CANDIDATO', PENDIENTE: 'PENDIENTE', GUARDADO: 'GUARDADO' })
export const ESTADOS_ETAPA = Object.freeze({ OMITIDA: 'OMITIDA', APLICADA: 'APLICADA', RECONCILIADA: 'RECONCILIADA', PENDIENTE: 'PENDIENTE', ERROR: 'ERROR' })
export const MOTIVOS_PENDIENTE = Object.freeze({
  CONFLICTO_CODIGO: 'CONFLICTO_CODIGO',
  DUPLICADOS_HISTORICOS: 'DUPLICADOS_HISTORICOS',
  RECHAZADA_POR_WEBDEV: 'RECHAZADA_POR_WEBDEV',
  HFSQL_NO_VERIFICABLE: 'HFSQL_NO_VERIFICABLE',
  LECTURAS_HFSQL_INCOMPATIBLES: 'LECTURAS_HFSQL_INCOMPATIBLES',
  RESULTADO_INCIERTO: 'RESULTADO_INCIERTO',
  NO_APLICADA: 'NO_APLICADA',
  PACK_REQUERIDO: 'PACK_REQUERIDO',
  PACK_NO_ENTERO: 'PACK_NO_ENTERO',
  ERROR_APRENDIZAJE: 'ERROR_APRENDIZAJE',
  ERROR_FACTURA: 'ERROR_FACTURA',
})

const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const numeroPositivo = (valor) => typeof valor === 'number' && Number.isFinite(valor) && valor > 0
const mismoNumero = (a, b) => a != null && b != null && Number(a) === Number(b)
const errorDominio = (mensaje, status, codigo) => new DocumentosComprasError(mensaje, status, codigo)

export const crearMatchingOperativoDocumentoService = ({
  webdev = articulosProveedoresWebDevService,
  presentaciones = laboratorioIaPresentacionesService,
  contextoService = laboratorioIaService,
  reservas = reservaTrabajoDocumentoService,
  ahora = () => new Date(),
} = {}) => {
  // Serialización por renglón dentro del proceso (no hay un lock PostgreSQL adicional de matching).
  const colas = new Map()
  const enCola = (clave, operacion) => {
    const previa = colas.get(clave) ?? Promise.resolve()
    const actual = previa.catch(() => {}).then(operacion)
    colas.set(clave, actual)
    return actual.finally(() => { if (colas.get(clave) === actual) colas.delete(clave) })
  }

  const cargarRenglon = async ({ db, documentoId, numeroLinea }) => {
    const contexto = await contextoService.obtenerContexto({ db, id: documentoId })
    const linea = Number(numeroLinea)
    const renglon = Number.isSafeInteger(linea) ? contexto.matching.find((item) => item.numeroLinea === linea) : null
    if (renglon == null) throw errorDominio('El renglón no existe en el documento', 404)
    const proveedorId = contexto.documento.proveedor?.id ?? null
    if (!enteroPositivo(proveedorId)) throw errorDominio('El documento no tiene un proveedor identificado', 422, 'PROVEEDOR_NO_IDENTIFICADO')
    const proveedor = await db.compras_proveedores.findUnique({ where: { id: proveedorId }, select: { hfsql_proveedores_id: true } })
    const proveedorHfsqlId = Number(proveedor?.hfsql_proveedores_id)
    if (!enteroPositivo(proveedorHfsqlId)) throw errorDominio('El proveedor no tiene un ID HFSQL válido asociado', 422, 'PROVEEDOR_SIN_HFSQL')
    return { contexto, renglon, proveedorId, proveedorHfsqlId, documentoId: contexto.documento.id }
  }

  const leerAprendizaje = async ({ db, proveedorId, renglon }) => {
    const codigo = codigoProveedorUtilizable(renglon.codigoProveedor) ? normalizarCodigoProveedor(renglon.codigoProveedor) : null
    if (codigo != null) {
      const fila = await db.compras_articulos_mapeo_codigo_proveedor.findFirst({ where: { proveedor_id: proveedorId, codigo_normalizado: codigo }, select: { hfsql_articulos_id: true } })
      return { tipo: 'CODIGO', articuloId: fila?.hfsql_articulos_id ?? null }
    }
    const descripcion = normalizarDescripcionProveedor(renglon.descripcion)
    if (descripcion === '') return { tipo: 'DESCRIPCION', articuloId: null }
    const fila = await db.compras_articulos_mapeo_descripcion_proveedor.findFirst({ where: { proveedor_id: proveedorId, descripcion_normalizada: descripcion }, select: { hfsql_articulos_id: true } })
    return { tipo: 'DESCRIPCION', articuloId: fila?.hfsql_articulos_id ?? null }
  }

  // ── Matriz de reconciliación (sección 8.1). Sólo lectura: no escribe en HFSQL, PostgreSQL ni en el archivo por factura. ──
  const reconciliarRenglon = async ({ db, windevApiUrl, documentoId, numeroLinea }) => {
    const { renglon, proveedorId, proveedorHfsqlId } = await cargarRenglon({ db, documentoId, numeroLinea })
    const aprendizaje = await leerAprendizaje({ db, proveedorId, renglon })
    const usable = codigoProveedorUtilizable(renglon.codigoProveedor)
    const base = { numeroLinea: renglon.numeroLinea, codigoUtilizable: usable, aprendizaje: { tipo: aprendizaje.tipo, articuloId: aprendizaje.articuloId } }
    const verificar = (articuloId) => webdev.consultarRelacion({ windevApiUrl, proveedorHfsqlId, articuloId })
    try {
      if (!usable) {
        // Sin código: el aprendizaje por descripción es sólo un candidato; se informa el estado de la relación del artículo propuesto.
        if (aprendizaje.articuloId == null) return { ...base, estado: ESTADOS_RENGLON_MATCHING.PENDIENTE, origen: 'SIN_EVIDENCIA', articuloId: null, candidatos: [] }
        const relacion = await verificar(aprendizaje.articuloId)
        return { ...base, estado: ESTADOS_RENGLON_MATCHING.CANDIDATO, origen: 'APRENDIZAJE_DESCRIPCION', articuloId: aprendizaje.articuloId, candidatos: [aprendizaje.articuloId], relacion }
      }
      const hfsql = await webdev.buscarArticulosPorCodigo({ windevApiUrl, proveedorHfsqlId, codigoProveedor: String(renglon.codigoProveedor).trim() })
      if (hfsql.length > 1) return { ...base, estado: ESTADOS_RENGLON_MATCHING.PENDIENTE, origen: 'HFSQL_MULTIPLE', articuloId: null, candidatos: hfsql }
      if (hfsql.length === 0) {
        if (aprendizaje.articuloId == null) return { ...base, estado: ESTADOS_RENGLON_MATCHING.PENDIENTE, origen: 'SIN_EVIDENCIA', articuloId: null, candidatos: [] }
        return { ...base, estado: ESTADOS_RENGLON_MATCHING.CANDIDATO, origen: 'APRENDIZAJE_NO_RESPALDADO_POR_HFSQL', articuloId: aprendizaje.articuloId, candidatos: [aprendizaje.articuloId] }
      }
      const articuloId = hfsql[0]
      const relacion = await verificar(articuloId)
      const coincide = aprendizaje.articuloId === articuloId
      const origen = aprendizaje.articuloId == null ? 'HFSQL' : coincide ? 'HFSQL_Y_APRENDIZAJE' : 'HFSQL_PREVALECE_SOBRE_APRENDIZAJE'
      // B3: la relación individual (por-id) debe conservar el código con el que la consulta por código encontró al artículo; si las lecturas
      // son incompatibles no se declara RESUELTO.
      const codigoCoincide = relacion.existe && relacion.codigoProveedor != null && normalizarCodigoProveedor(relacion.codigoProveedor) === normalizarCodigoProveedor(renglon.codigoProveedor)
      if (!codigoCoincide) {
        return { ...base, estado: ESTADOS_RENGLON_MATCHING.PENDIENTE, origen: 'HFSQL_LECTURAS_INCOMPATIBLES', articuloId, candidatos: [articuloId], relacion, motivo: MOTIVOS_PENDIENTE.LECTURAS_HFSQL_INCOMPATIBLES, error: 'La relación individual del artículo no conserva el código de proveedor con el que fue encontrado' }
      }
      const respaldada = relacion.packCompra != null
      return {
        ...base,
        estado: respaldada ? ESTADOS_RENGLON_MATCHING.RESUELTO : ESTADOS_RENGLON_MATCHING.PENDIENTE,
        origen,
        articuloId,
        candidatos: [articuloId],
        relacion,
        // La resolución automática completa después el aprendizaje y el registro por factura que falten (confirmarRenglon los ejecuta).
        aprendizajePendiente: !coincide,
        ...(respaldada ? {} : { motivo: MOTIVOS_PENDIENTE.PACK_REQUERIDO }),
      }
    } catch (error) {
      if (error?.name === 'ArticulosProveedoresWebDevError') return { ...base, estado: ESTADOS_RENGLON_MATCHING.PENDIENTE, origen: 'HFSQL_NO_VERIFICABLE', articuloId: null, candidatos: [], motivo: MOTIVOS_PENDIENTE.HFSQL_NO_VERIFICABLE, error: error.message }
      throw error
    }
  }

  // ── Etapa 1: HFSQL ──
  const etapaHfsql = async ({ windevApiUrl, proveedorHfsqlId, renglon, articuloId, packSolicitado, reasignacion }) => {
    let relacion
    try {
      relacion = await webdev.consultarRelacion({ windevApiUrl, proveedorHfsqlId, articuloId })
    } catch (error) {
      return { etapa: { estado: ESTADOS_ETAPA.PENDIENTE, motivo: MOTIVOS_PENDIENTE.HFSQL_NO_VERIFICABLE, error: error.message } }
    }
    const usable = codigoProveedorUtilizable(renglon.codigoProveedor)
    const codigo = usable ? String(renglon.codigoProveedor).trim() : null
    const packFinal = packSolicitado ?? relacion.packCompra
    // PackCompra entero positivo en el nuevo circuito: se valida ANTES de cualquier escritura en HFSQL (un valor decimal ya existente en HFSQL también bloquea).
    if (!enteroPositivo(packFinal)) {
      const decimal = numeroPositivo(packFinal)
      return { etapa: { estado: ESTADOS_ETAPA.PENDIENTE, motivo: decimal ? MOTIVOS_PENDIENTE.PACK_NO_ENTERO : MOTIVOS_PENDIENTE.PACK_REQUERIDO, error: decimal ? 'El PackCompra vigente en HFSQL no es un entero: el operador debe informar un PackCompra entero positivo' : 'La relación no tiene PackCompra positivo: el operador debe informarlo' } }
    }
    const necesitaCodigo = usable && (relacion.codigoProveedor == null || normalizarCodigoProveedor(relacion.codigoProveedor) !== normalizarCodigoProveedor(codigo))
    const necesitaPack = !relacion.existe || !mismoNumero(relacion.packCompra, packFinal)
    const resultadoEtapa = { packCompra: packFinal, relacionExistia: relacion.existe }
    // B2: si la relación ya conserva el código, WebDev no lo verificaría al escribir (o no habría escritura): se comprueba la unicidad vigente del
    // código ANTES de cualquier decisión. Duplicados históricos impiden declarar el renglón confirmado (sin resolverlos).
    if (usable && !necesitaCodigo) {
      let titulares
      try {
        titulares = await webdev.buscarArticulosPorCodigo({ windevApiUrl, proveedorHfsqlId, codigoProveedor: codigo })
      } catch (error) {
        return { etapa: { estado: ESTADOS_ETAPA.PENDIENTE, motivo: MOTIVOS_PENDIENTE.HFSQL_NO_VERIFICABLE, error: error.message } }
      }
      const otros = titulares.filter((id) => id !== articuloId)
      if (otros.length > 0 && titulares.includes(articuloId)) {
        return { etapa: { estado: ESTADOS_ETAPA.PENDIENTE, motivo: MOTIVOS_PENDIENTE.DUPLICADOS_HISTORICOS, error: 'El código de proveedor está asignado a varios artículos', requiereAutorizacion: false, conflicto: { codigo, cantidadConflictos: otros.length, articulosId: titulares } } }
      }
      if (!titulares.includes(articuloId)) {
        return { etapa: { estado: ESTADOS_ETAPA.PENDIENTE, motivo: MOTIVOS_PENDIENTE.LECTURAS_HFSQL_INCOMPATIBLES, error: 'La consulta por código no incluye al artículo cuya relación conserva ese código' } }
      }
    }

    if (!necesitaCodigo && !necesitaPack) return { packFinal, etapa: { estado: ESTADOS_ETAPA.OMITIDA, ...resultadoEtapa } }

    const solicitud = construirItemActualizacion({
      articuloId, proveedorHfsqlId, actualizarCodigo: necesitaCodigo, codigoProveedor: codigo, actualizarPack: necesitaPack, packCompra: packFinal,
      reasignacion: necesitaCodigo ? reasignacion : null,
    })
    const respuesta = await webdev.actualizarRelacion({ windevApiUrl, item: solicitud })
    if (respuesta.estado === RESULTADOS_ACTUALIZACION.APLICADA) {
      return { packFinal, etapa: { estado: ESTADOS_ETAPA.APLICADA, ...resultadoEtapa, codigoReasignado: respuesta.codigoReasignado, codigoActualizado: necesitaCodigo, packActualizado: necesitaPack } }
    }
    if (respuesta.estado === RESULTADOS_ACTUALIZACION.CONFLICTO_CODIGO) {
      return { etapa: { estado: ESTADOS_ETAPA.PENDIENTE, motivo: MOTIVOS_PENDIENTE.CONFLICTO_CODIGO, error: respuesta.error, requiereAutorizacion: true, conflicto: { codigo: respuesta.codigo, articuloActualId: respuesta.articuloActualId, articuloSolicitadoId: respuesta.articuloSolicitadoId } } }
    }
    if (respuesta.estado === RESULTADOS_ACTUALIZACION.DUPLICADOS_HISTORICOS) {
      return { etapa: { estado: ESTADOS_ETAPA.PENDIENTE, motivo: MOTIVOS_PENDIENTE.DUPLICADOS_HISTORICOS, error: respuesta.error, requiereAutorizacion: false, conflicto: { codigo: respuesta.codigo, cantidadConflictos: respuesta.cantidadConflictos } } }
    }
    if (respuesta.estado === RESULTADOS_ACTUALIZACION.RECHAZADA) {
      return { etapa: { estado: ESTADOS_ETAPA.PENDIENTE, motivo: MOTIVOS_PENDIENTE.RECHAZADA_POR_WEBDEV, error: respuesta.error } }
    }
    // INCIERTA: reconciliar contra HFSQL antes de decidir; no se reintenta a ciegas (el endpoint no tiene identificador de operación).
    try {
      const despues = await webdev.consultarRelacion({ windevApiUrl, proveedorHfsqlId, articuloId })
      const codigoOk = !necesitaCodigo || (despues.codigoProveedor != null && normalizarCodigoProveedor(despues.codigoProveedor) === normalizarCodigoProveedor(codigo))
      const packOk = despues.existe && mismoNumero(despues.packCompra, packFinal)
      if (despues.existe && codigoOk && packOk) return { packFinal, etapa: { estado: ESTADOS_ETAPA.RECONCILIADA, ...resultadoEtapa, codigoActualizado: necesitaCodigo, packActualizado: necesitaPack } }
      return { etapa: { estado: ESTADOS_ETAPA.PENDIENTE, motivo: MOTIVOS_PENDIENTE.NO_APLICADA, error: `WebDev no confirmó la operación (${respuesta.motivo}) y HFSQL no refleja el resultado: puede reintentarse`, reintentable: true } }
    } catch {
      return { etapa: { estado: ESTADOS_ETAPA.PENDIENTE, motivo: MOTIVOS_PENDIENTE.RESULTADO_INCIERTO, error: `WebDev no confirmó la operación (${respuesta.motivo}) y HFSQL no pudo verificarse` } }
    }
  }

  // ── Etapa 2: aprendizaje PostgreSQL (idempotente: sólo escribe lo que falta o difiere) ──
  const etapaAprendizaje = async ({ db, proveedorId, renglon, articuloId, usuarioId }) => {
    const usable = codigoProveedorUtilizable(renglon.codigoProveedor)
    const fecha = ahora()
    if (usable) {
      const codigo = normalizarCodigoProveedor(renglon.codigoProveedor)
      const existente = await db.compras_articulos_mapeo_codigo_proveedor.findFirst({ where: { proveedor_id: proveedorId, codigo_normalizado: codigo }, select: { id: true, hfsql_articulos_id: true } })
      if (existente?.hfsql_articulos_id === articuloId) return { estado: ESTADOS_ETAPA.OMITIDA, tipo: 'CODIGO' }
      if (existente) await db.compras_articulos_mapeo_codigo_proveedor.update({ where: { id: existente.id }, data: { hfsql_articulos_id: articuloId, confirmado_por: usuarioId, actualizado_en: fecha } })
      else await db.compras_articulos_mapeo_codigo_proveedor.create({ data: { proveedor_id: proveedorId, codigo_proveedor: String(renglon.codigoProveedor).trim().slice(0, 100), codigo_normalizado: codigo, hfsql_articulos_id: articuloId, confirmado_por: usuarioId, creado_en: fecha, actualizado_en: fecha } })
      return { estado: ESTADOS_ETAPA.APLICADA, tipo: 'CODIGO' }
    }
    const descripcion = normalizarDescripcionProveedor(renglon.descripcion)
    if (descripcion === '') return { estado: ESTADOS_ETAPA.OMITIDA, tipo: 'DESCRIPCION', motivo: 'SIN_DESCRIPCION' }
    const existente = await db.compras_articulos_mapeo_descripcion_proveedor.findFirst({ where: { proveedor_id: proveedorId, descripcion_normalizada: descripcion }, select: { id: true, hfsql_articulos_id: true } })
    if (existente?.hfsql_articulos_id === articuloId) return { estado: ESTADOS_ETAPA.OMITIDA, tipo: 'DESCRIPCION' }
    if (existente) await db.compras_articulos_mapeo_descripcion_proveedor.update({ where: { id: existente.id }, data: { hfsql_articulos_id: articuloId, confirmado_por: usuarioId, actualizado_en: fecha } })
    else await db.compras_articulos_mapeo_descripcion_proveedor.create({ data: { proveedor_id: proveedorId, descripcion_proveedor: String(renglon.descripcion).trim().slice(0, 500), descripcion_normalizada: descripcion, hfsql_articulos_id: articuloId, confirmado_por: usuarioId, creado_en: fecha, actualizado_en: fecha } })
    return { estado: ESTADOS_ETAPA.APLICADA, tipo: 'DESCRIPCION' }
  }

  // ── Etapa 3: confirmación por factura y renglón (archivo que consume Laboratorio 2) ──
  const etapaFactura = async ({ db, empresaId, documentoId, numeroLinea, articuloId, packFinal }) => {
    if (!enteroPositivo(packFinal)) return { estado: ESTADOS_ETAPA.PENDIENTE, motivo: MOTIVOS_PENDIENTE.PACK_NO_ENTERO, error: 'La confirmación por factura exige unidades por pack enteras; el PackCompra de HFSQL no lo es' }
    const guardado = await presentaciones.obtener({ db, id: documentoId, empresaId })
    const previo = guardado.renglones.find((item) => item.numeroLinea === numeroLinea)
    if (previo?.vigencia?.vigente === true && previo.estado === 'CONFIRMADO' && previo.articuloSesId === articuloId
      && previo.modoFacturacion === 'PACK' && previo.unidadesPorPack === packFinal) return { estado: ESTADOS_ETAPA.OMITIDA }
    await presentaciones.guardar({
      db, id: documentoId, empresaId, numeroLinea,
      cuerpo: { articuloSesId: articuloId, confirmado: true, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: packFinal },
    })
    return { estado: ESTADOS_ETAPA.APLICADA }
  }

  const confirmarRenglon = async ({ db, empresaId, windevApiUrl, documentoId, numeroLinea, usuarioId, reserva = null, cuerpo }) => {
    const entrada = cuerpo ?? {}
    if (typeof entrada !== 'object' || Array.isArray(entrada)) throw errorDominio('El cuerpo debe ser un objeto', 400, 'MATCHING_SOLICITUD_INVALIDA')
    const permitidas = new Set(['articuloId', 'packCompra', 'reasignacion'])
    if (Object.keys(entrada).some((clave) => !permitidas.has(clave))) throw errorDominio('El cuerpo contiene campos no admitidos', 400, 'MATCHING_SOLICITUD_INVALIDA')
    const { articuloId, packCompra = null, reasignacion = null } = entrada
    if (!enteroPositivo(articuloId)) throw errorDominio('«articuloId» debe ser un entero mayor que cero', 400, 'MATCHING_SOLICITUD_INVALIDA')
    if (packCompra !== null && !enteroPositivo(packCompra)) throw errorDominio('«packCompra» debe ser un número entero positivo', 400, 'MATCHING_SOLICITUD_INVALIDA')
    if (reasignacion !== null && (typeof reasignacion !== 'object' || Array.isArray(reasignacion) || reasignacion.autorizada !== true || !enteroPositivo(reasignacion.articuloAnteriorId))) {
      throw errorDominio('La reasignación requiere «autorizada: true» y «articuloAnteriorId»', 400, 'MATCHING_SOLICITUD_INVALIDA')
    }
    if (typeof usuarioId !== 'string' || usuarioId === '') throw errorDominio('Usuario no identificado', 401)
    // B1: la confirmación SIEMPRE exige una reserva válida, esté o no activada la exigencia global (que sólo gobierna a los circuitos históricos).
    if (reserva == null || typeof reserva.token !== 'string' || reserva.token === '') throw new ReservaDocumentoError('La operación requiere la reserva de la factura', 'RESERVA_REQUERIDA')

    const clave = `${empresaId}:${documentoId}:${numeroLinea}`
    return enCola(clave, async () => {
      const { renglon, proveedorId, proveedorHfsqlId, documentoId: documentoReal } = await cargarRenglon({ db, documentoId, numeroLinea })
      const credenciales = { db, empresaId, documentoId: documentoReal, token: reserva.token, instanciaId: reserva.instanciaId }
      const etapas = {}
      const resultado = (estado, extra = {}) => ({ numeroLinea: renglon.numeroLinea, articuloId, estado, etapas, ...extra })

      // B1: las tres etapas corren dentro de UNA sección `conReservaVigente`: valida la propiedad y retiene el advisory lock documental de la reserva
      // durante la actualización externa en HFSQL y los efectos posteriores. Mientras dura, nadie puede adquirir ni reemplazar la factura.
      return reservas.conReservaVigente(credenciales, async () => {
        const hfsql = await etapaHfsql({ windevApiUrl, proveedorHfsqlId, renglon, articuloId, packSolicitado: packCompra, reasignacion })
        etapas.hfsql = hfsql.etapa
        if (hfsql.etapa.estado === ESTADOS_ETAPA.PENDIENTE) {
          return resultado(ESTADOS_RENGLON_MATCHING.PENDIENTE, { error: hfsql.etapa.error, motivo: hfsql.etapa.motivo, ...(hfsql.etapa.conflicto ? { conflicto: hfsql.etapa.conflicto, requiereAutorizacion: hfsql.etapa.requiereAutorizacion } : {}) })
        }

        try {
          etapas.aprendizaje = await etapaAprendizaje({ db, proveedorId, renglon, articuloId, usuarioId })
        } catch {
          etapas.aprendizaje = { estado: ESTADOS_ETAPA.ERROR, motivo: MOTIVOS_PENDIENTE.ERROR_APRENDIZAJE, error: 'No se pudo guardar el aprendizaje en PostgreSQL' }
          return resultado(ESTADOS_RENGLON_MATCHING.PENDIENTE, { error: etapas.aprendizaje.error, motivo: MOTIVOS_PENDIENTE.ERROR_APRENDIZAJE })
        }

        try {
          etapas.factura = await etapaFactura({ db, empresaId, documentoId: documentoReal, numeroLinea: renglon.numeroLinea, articuloId, packFinal: hfsql.packFinal })
        } catch (error) {
          etapas.factura = { estado: ESTADOS_ETAPA.ERROR, motivo: MOTIVOS_PENDIENTE.ERROR_FACTURA, error: error?.message ?? 'No se pudo guardar la confirmación por factura' }
          return resultado(ESTADOS_RENGLON_MATCHING.PENDIENTE, { error: etapas.factura.error, motivo: MOTIVOS_PENDIENTE.ERROR_FACTURA })
        }
        if (etapas.factura.estado === ESTADOS_ETAPA.PENDIENTE) return resultado(ESTADOS_RENGLON_MATCHING.PENDIENTE, { error: etapas.factura.error, motivo: etapas.factura.motivo })
        return resultado(ESTADOS_RENGLON_MATCHING.GUARDADO, { packCompra: hfsql.packFinal })
      })
    })
  }

  return { reconciliarRenglon, confirmarRenglon }
}

export const matchingOperativoDocumentoService = crearMatchingOperativoDocumentoService()
export default matchingOperativoDocumentoService
