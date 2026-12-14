import { DocumentosComprasError } from './documentosComprasService.js'
import articulosProveedoresWebDevService, {
  RESULTADOS_ACTUALIZACION, codigoProveedorUtilizable, construirItemActualizacion,
} from './articulosProveedoresWebDevService.js'
import { renglonesRequeridos } from '../domain/laboratorioIa/preparacionEntradaIntegral5.js'
import { presentacionesOperativasService } from './laboratorioIaPresentacionesService.js'
import laboratorioIaService from './laboratorioIaService.js'
import { ReservaDocumentoError, reservaTrabajoDocumentoService } from './reservaTrabajoDocumentoService.js'
import { normalizarCodigoProveedor, normalizarDescripcionProveedor } from '../utils/normalizacionArticulosProveedor.js'

// Matching operativo con persistencia anticipada (nuevo circuito de Preparación). Dos operaciones:
//  - `reconciliarRenglon` (sólo lectura): contrasta el aprendizaje PostgreSQL con HFSQL según la matriz de decisiones aprobada.
//  - `confirmarRenglon`: persiste, en este orden y de forma idempotente, (1) la relación proveedor-artículo y su código en HFSQL por el procedimiento
//    WebDev, (2) aprendizaje en PostgreSQL y (3) el artículo confirmado por factura (matching operativo por documento, en PostgreSQL: tabla compras_documentos_matching_operativo, escrita con el `tx` de la reserva). No hay transacción
//    distribuida: un fallo conserva lo ya logrado, deja el renglón pendiente y el reintento ejecuta sólo lo que falta.
// HFSQL es el maestro; PostgreSQL es acelerador. Un renglón sólo está RESUELTO con una relación válida en HFSQL cuyo código coincide.
// PackCompra NO interviene (decisión del 27/11/2026): una relación NUEVA se crea con PackCompra = 1; una relación EXISTENTE conserva el suyo,
// cualquiera sea su valor (nunca se envía ni se compara), también al actualizar su código o reasignarlo. El PackCompra se mantiene desde la importación de catálogos.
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
  ERROR_APRENDIZAJE: 'ERROR_APRENDIZAJE',
  ERROR_FACTURA: 'ERROR_FACTURA',
  SIN_CONFIRMACION: 'SIN_CONFIRMACION',
  RELACION_NO_COINCIDE: 'RELACION_NO_COINCIDE',
  NO_VERIFICADA: 'NO_VERIFICADA',
})

const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const errorDominio = (mensaje, status, codigo) => new DocumentosComprasError(mensaje, status, codigo)
// PackCompra con el que se inicializa una relación proveedor-artículo NUEVA (decisión del propietario).
export const PACK_COMPRA_RELACION_NUEVA = 1
export const MAXIMO_CONFIRMACIONES_SIMULTANEAS = 2

export const crearMatchingOperativoDocumentoService = ({
  webdev = articulosProveedoresWebDevService,
  presentaciones = presentacionesOperativasService,
  contextoService = laboratorioIaService,
  reservas = reservaTrabajoDocumentoService,
  ahora = () => new Date(),
} = {}) => {
  // Serialización por factura dentro del proceso, en el orden de llegada (no hay un lock PostgreSQL adicional de matching): así cada factura ocupa como
  // máximo un turno de los de la empresa y una tanda de renglones no demora a las confirmaciones de otra.
  const colas = new Map()
  const enCola = (clave, operacion) => {
    const previa = colas.get(clave) ?? Promise.resolve()
    const actual = previa.catch(() => {}).then(operacion)
    colas.set(clave, actual)
    return actual.finally(() => { if (colas.get(clave) === actual) colas.delete(clave) })
  }

  // Tope por empresa de secciones protegidas simultáneas: cada una retiene la conexión de su transacción y necesita otra para el aprendizaje, que queda
  // fuera de ella. Quien espera turno no ocupa conexiones. El turno se entrega al siguiente también si la sección falla.
  const turnos = new Map()
  const conTurnoDeEmpresa = async (empresaId, operacion) => {
    let turno = turnos.get(empresaId)
    if (!turno) turnos.set(empresaId, turno = { enCurso: 0, espera: [] })
    if (turno.enCurso < MAXIMO_CONFIRMACIONES_SIMULTANEAS) turno.enCurso += 1
    else await new Promise((continuar) => turno.espera.push(continuar))
    try {
      return await operacion()
    } finally {
      const siguiente = turno.espera.shift()
      if (siguiente) siguiente()
      else if ((turno.enCurso -= 1) === 0) turnos.delete(empresaId)
    }
  }

  const cargarContexto = async ({ db, documentoId }) => {
    const contexto = await contextoService.obtenerContexto({ db, id: documentoId })
    const proveedorId = contexto.documento.proveedor?.id ?? null
    if (!enteroPositivo(proveedorId)) throw errorDominio('El documento no tiene un proveedor identificado', 422, 'PROVEEDOR_NO_IDENTIFICADO')
    const proveedor = await db.compras_proveedores.findUnique({ where: { id: proveedorId }, select: { hfsql_proveedores_id: true } })
    const proveedorHfsqlId = Number(proveedor?.hfsql_proveedores_id)
    if (!enteroPositivo(proveedorHfsqlId)) throw errorDominio('El proveedor no tiene un ID HFSQL válido asociado', 422, 'PROVEEDOR_SIN_HFSQL')
    return { contexto, proveedorId, proveedorHfsqlId, documentoId: contexto.documento.id }
  }

  const cargarRenglon = async ({ db, documentoId, numeroLinea }) => {
    const cargado = await cargarContexto({ db, documentoId })
    const linea = Number(numeroLinea)
    const renglon = Number.isSafeInteger(linea) ? cargado.contexto.matching.find((item) => item.numeroLinea === linea) : null
    if (renglon == null) throw errorDominio('El renglón no existe en el documento', 404)
    return { ...cargado, renglon }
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
      return {
        ...base,
        estado: ESTADOS_RENGLON_MATCHING.RESUELTO,
        origen,
        articuloId,
        candidatos: [articuloId],
        relacion,
        // La resolución automática completa después el aprendizaje y el registro por factura que falten (confirmarRenglon los ejecuta).
        aprendizajePendiente: !coincide,
      }
    } catch (error) {
      if (error?.name === 'ArticulosProveedoresWebDevError') return { ...base, estado: ESTADOS_RENGLON_MATCHING.PENDIENTE, origen: 'HFSQL_NO_VERIFICABLE', articuloId: null, candidatos: [], motivo: MOTIVOS_PENDIENTE.HFSQL_NO_VERIFICABLE, error: error.message }
      throw error
    }
  }

  // ── Etapa 1: HFSQL ──
  // Sin PackCompra: una relación que no existe se CREA con PackCompra = 1 (junto con el código, si lo hay); una que existe conserva su PackCompra sea cual sea
  // (nunca se envía `actualizarPackCompra`), incluso cuando sólo se actualiza su código o se reasigna. Verificado con pruebas reales contra WebDev (proveedor 83).
  const etapaHfsql = async ({ windevApiUrl, proveedorHfsqlId, renglon, articuloId, reasignacion }) => {
    let relacion
    try {
      relacion = await webdev.consultarRelacion({ windevApiUrl, proveedorHfsqlId, articuloId })
    } catch (error) {
      return { etapa: { estado: ESTADOS_ETAPA.PENDIENTE, motivo: MOTIVOS_PENDIENTE.HFSQL_NO_VERIFICABLE, error: error.message } }
    }
    const usable = codigoProveedorUtilizable(renglon.codigoProveedor)
    const codigo = usable ? String(renglon.codigoProveedor).trim() : null
    const necesitaCodigo = usable && (relacion.codigoProveedor == null || normalizarCodigoProveedor(relacion.codigoProveedor) !== normalizarCodigoProveedor(codigo))
    const creaRelacion = !relacion.existe
    const resultadoEtapa = { relacionExistia: relacion.existe, relacionCreada: creaRelacion }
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

    if (!necesitaCodigo && !creaRelacion) return { etapa: { estado: ESTADOS_ETAPA.OMITIDA, ...resultadoEtapa } }

    const solicitud = construirItemActualizacion({
      articuloId, proveedorHfsqlId, actualizarCodigo: necesitaCodigo, codigoProveedor: codigo, actualizarPack: creaRelacion, packCompra: creaRelacion ? PACK_COMPRA_RELACION_NUEVA : undefined,
      reasignacion: necesitaCodigo ? reasignacion : null,
    })
    const respuesta = await webdev.actualizarRelacion({ windevApiUrl, item: solicitud })
    if (respuesta.estado === RESULTADOS_ACTUALIZACION.APLICADA) {
      return { etapa: { estado: ESTADOS_ETAPA.APLICADA, ...resultadoEtapa, codigoReasignado: respuesta.codigoReasignado, codigoActualizado: necesitaCodigo } }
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
      if (despues.existe && codigoOk) return { etapa: { estado: ESTADOS_ETAPA.RECONCILIADA, ...resultadoEtapa, codigoActualizado: necesitaCodigo } }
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

  // ── Etapa 3: artículo confirmado por factura y renglón (archivo que consume Laboratorio 2) ──
  // Se guarda el artículo con `matchingCorrecto: true`: el operador lo confirmó. `confirmado: false` en ese almacén NO significa «matching sin confirmar» sino
  // «presentación (UNIDAD / PACK) sin confirmar», un dato que este circuito ya no utiliza; sin modo ni unidades. Laboratorio 2 prepara la entrada con
  // `matchingCorrecto` y la vigencia de la evidencia. Si la factura ya tiene confirmado ese artículo (por este circuito o por el histórico, con o sin
  // presentación) no se reescribe: un registro histórico conserva su presentación.
  // `tx`: cliente de la transacción de la reserva (la que posee el advisory lock): la escritura final del matching por documento pertenece a ella.
  const etapaFactura = async ({ db, tx, empresaId, documentoId, numeroLinea, articuloId }) => {
    const guardado = await presentaciones.obtener({ db, id: documentoId, empresaId })
    const previo = guardado.renglones.find((item) => item.numeroLinea === numeroLinea)
    if (previo?.vigencia?.vigente === true && previo.matchingCorrecto === true && previo.articuloSesId === articuloId) return { estado: ESTADOS_ETAPA.OMITIDA }
    await presentaciones.guardar({
      db, tx, id: documentoId, empresaId, numeroLinea,
      cuerpo: { articuloSesId: articuloId, confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null },
    })
    return { estado: ESTADOS_ETAPA.APLICADA }
  }

  const confirmarRenglon = async ({ db, empresaId, windevApiUrl, documentoId, numeroLinea, usuarioId, reserva = null, cuerpo }) => {
    const entrada = cuerpo ?? {}
    if (typeof entrada !== 'object' || Array.isArray(entrada)) throw errorDominio('El cuerpo debe ser un objeto', 400, 'MATCHING_SOLICITUD_INVALIDA')
    const permitidas = new Set(['articuloId', 'reasignacion'])
    if (Object.keys(entrada).some((clave) => !permitidas.has(clave))) throw errorDominio('El cuerpo contiene campos no admitidos', 400, 'MATCHING_SOLICITUD_INVALIDA')
    const { articuloId, reasignacion = null } = entrada
    if (!enteroPositivo(articuloId)) throw errorDominio('«articuloId» debe ser un entero mayor que cero', 400, 'MATCHING_SOLICITUD_INVALIDA')
    if (reasignacion !== null && (typeof reasignacion !== 'object' || Array.isArray(reasignacion) || reasignacion.autorizada !== true || !enteroPositivo(reasignacion.articuloAnteriorId))) {
      throw errorDominio('La reasignación requiere «autorizada: true» y «articuloAnteriorId»', 400, 'MATCHING_SOLICITUD_INVALIDA')
    }
    if (typeof usuarioId !== 'string' || usuarioId === '') throw errorDominio('Usuario no identificado', 401)
    // B1: la confirmación SIEMPRE exige una reserva válida, esté o no activada la exigencia global (que sólo gobierna a los circuitos históricos).
    if (reserva == null || typeof reserva.token !== 'string' || reserva.token === '') throw new ReservaDocumentoError('La operación requiere la reserva de la factura', 'RESERVA_REQUERIDA')

    const clave = `${empresaId}:${documentoId}`
    return enCola(clave, async () => {
      const { renglon, proveedorId, proveedorHfsqlId, documentoId: documentoReal } = await cargarRenglon({ db, documentoId, numeroLinea })
      const credenciales = { db, empresaId, documentoId: documentoReal, token: reserva.token, instanciaId: reserva.instanciaId }
      const etapas = {}
      const resultado = (estado, extra = {}) => ({ numeroLinea: renglon.numeroLinea, articuloId, estado, etapas, ...extra })

      // B1: las tres etapas corren dentro de UNA sección `conReservaVigente`: valida la propiedad y retiene el advisory lock documental de la reserva
      // durante la actualización externa en HFSQL y los efectos posteriores. Mientras dura, nadie puede adquirir ni reemplazar la factura.
      // Etapa 2 de la consolidación: la sección entrega `tx` (el cliente de esa transacción) y la escritura final del matching por documento lo usa; HFSQL
      // y el aprendizaje PostgreSQL NO forman parte de esa transacción (si ya tuvieron éxito, un fallo posterior no los revierte).
      const secuencia = async ({ tx }) => {
        const hfsql = await etapaHfsql({ windevApiUrl, proveedorHfsqlId, renglon, articuloId, reasignacion })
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
          etapas.factura = await etapaFactura({ db, tx, empresaId, documentoId: documentoReal, numeroLinea: renglon.numeroLinea, articuloId })
        } catch (error) {
          etapas.factura = {
            estado: ESTADOS_ETAPA.ERROR,
            motivo: MOTIVOS_PENDIENTE.ERROR_FACTURA,
            error: error instanceof DocumentosComprasError ? error.message : 'No se pudo guardar la confirmación por factura',
          }
          return resultado(ESTADOS_RENGLON_MATCHING.PENDIENTE, { error: etapas.factura.error, motivo: MOTIVOS_PENDIENTE.ERROR_FACTURA })
        }
        if (etapas.factura.estado === ESTADOS_ETAPA.PENDIENTE) return resultado(ESTADOS_RENGLON_MATCHING.PENDIENTE, { error: etapas.factura.error, motivo: etapas.factura.motivo })
        return resultado(ESTADOS_RENGLON_MATCHING.GUARDADO)
      }

      const factura = (error) => {
        etapas.factura = { estado: ESTADOS_ETAPA.ERROR, motivo: MOTIVOS_PENDIENTE.ERROR_FACTURA, error }
        return resultado(ESTADOS_RENGLON_MATCHING.PENDIENTE, { error, motivo: MOTIVOS_PENDIENTE.ERROR_FACTURA })
      }
      // Tras el cierre de la sección, el matching sólo se declara GUARDADO si realmente quedó confirmado en PostgreSQL (lectura posterior al commit): el cliente
      // de la base no siempre informa un commit fallido.
      const confirmadoEnBase = async () => {
        try {
          const guardado = await presentaciones.obtener({ db, id: documentoReal, empresaId })
          const registro = guardado.renglones.find((item) => item.numeroLinea === renglon.numeroLinea)
          return registro?.matchingCorrecto === true && registro.articuloSesId === articuloId && registro.vigencia?.vigente === true
        } catch {
          return false
        }
      }
      let resultadoSeccion = null
      try {
        const salida = await conTurnoDeEmpresa(empresaId, () => reservas.conReservaVigente(credenciales, async ({ tx } = {}) => {
          resultadoSeccion = await secuencia({ tx })
          return resultadoSeccion
        }))
        if (salida.estado === ESTADOS_RENGLON_MATCHING.GUARDADO && etapas.factura?.estado === ESTADOS_ETAPA.APLICADA && !(await confirmadoEnBase())) {
          return factura('No se pudo confirmar el matching por documento')
        }
        return salida
      } catch (error) {
        // La escritura final del matching queda confirmada con el COMMIT de la transacción de la reserva. Si la secuencia ya había terminado y el cierre de
        // la sección falla, el matching por documento NO quedó confirmado (HFSQL y el aprendizaje sí): se informa pendiente y el gate previo a Terra sigue
        // bloqueando; el reintento completa sólo lo que falte. Una reserva perdida (ReservaDocumentoError) sigue siendo su propio error.
        if (resultadoSeccion == null || error instanceof ReservaDocumentoError) throw error
        if (etapas.factura?.estado !== ESTADOS_ETAPA.APLICADA) return resultadoSeccion
        return factura('No se pudo confirmar el matching por documento')
      }
    })
  }

  // ── Gate previo a Terra (sólo lectura) ──
  // Una factura sólo se procesa si TODO renglón obligatorio tiene el artículo confirmado por factura (vigente) Y HFSQL lo respalda ahora: la relación
  // existe, conserva el código del documento (si lo hay) y ese código es único. El PackCompra no se exige ni se compara. Una lectura de HFSQL que no
  // se pueda completar deja el renglón como NO_VERIFICADA (nunca se asume). Tiene que ser verdad en este momento, no sólo al confirmar.
  const verificarRenglonConfirmado = async ({ windevApiUrl, proveedorHfsqlId, renglon, registro }) => {
    const sinConfirmar = (motivo, error) => ({ numeroLinea: renglon.numeroLinea, motivo, error })
    const vigente = registro?.vigencia?.vigente === true && registro.matchingCorrecto === true
    const articuloId = registro?.articuloSesId
    if (!vigente || !enteroPositivo(articuloId)) return sinConfirmar(MOTIVOS_PENDIENTE.SIN_CONFIRMACION, 'El renglón no tiene el artículo SES confirmado')
    try {
      const relacion = await webdev.consultarRelacion({ windevApiUrl, proveedorHfsqlId, articuloId })
      if (!relacion.existe) return sinConfirmar(MOTIVOS_PENDIENTE.RELACION_NO_COINCIDE, 'HFSQL no tiene la relación proveedor-artículo')
      if (codigoProveedorUtilizable(renglon.codigoProveedor)) {
        if (relacion.codigoProveedor == null || normalizarCodigoProveedor(relacion.codigoProveedor) !== normalizarCodigoProveedor(renglon.codigoProveedor)) {
          return sinConfirmar(MOTIVOS_PENDIENTE.RELACION_NO_COINCIDE, 'La relación en HFSQL no conserva el código de proveedor del documento')
        }
        const titulares = await webdev.buscarArticulosPorCodigo({ windevApiUrl, proveedorHfsqlId, codigoProveedor: String(renglon.codigoProveedor).trim() })
        if (titulares.length !== 1 || titulares[0] !== articuloId) return sinConfirmar(MOTIVOS_PENDIENTE.DUPLICADOS_HISTORICOS, 'El código de proveedor no es único en HFSQL')
      }
      return null
    } catch (error) {
      if (error?.name === 'ArticulosProveedoresWebDevError') return sinConfirmar(MOTIVOS_PENDIENTE.NO_VERIFICADA, 'No se pudo verificar la relación contra HFSQL')
      throw error
    }
  }

  const verificarMatchingCompleto = async ({ db, empresaId, windevApiUrl, documentoId }) => {
    const { contexto, proveedorHfsqlId, documentoId: documentoReal } = await cargarContexto({ db, documentoId })
    const requeridos = renglonesRequeridos(contexto.matching)
    const guardado = await presentaciones.obtener({ db, id: documentoReal, empresaId })
    const registros = new Map(guardado.renglones.map((registro) => [registro.numeroLinea, registro]))
    const pendientes = []
    // Hasta 2 renglones a la vez: WinDev atiende pocas conexiones simultáneas.
    const cola = [...requeridos]
    const trabajador = async () => {
      for (let renglon = cola.shift(); renglon != null; renglon = cola.shift()) {
        const pendiente = await verificarRenglonConfirmado({ windevApiUrl, proveedorHfsqlId, renglon, registro: registros.get(renglon.numeroLinea) })
        if (pendiente != null) pendientes.push(pendiente)
      }
    }
    await Promise.all([trabajador(), trabajador()])
    pendientes.sort((a, b) => a.numeroLinea - b.numeroLinea)
    return { completo: pendientes.length === 0, requeridos: requeridos.length, pendientes }
  }

  // El código de barras escribe en el MAESTRO: sólo se admite para un artículo con asociación guardada y vigente en la factura (sólo lectura).
  const exigirArticuloAsociado = async ({ db, empresaId, documentoId, articuloId }) => {
    const { renglones } = await presentaciones.obtener({ db, id: documentoId, empresaId })
    const asociado = renglones.some((registro) => registro.vigencia?.vigente === true && registro.matchingCorrecto === true && registro.articuloSesId === articuloId)
    if (!asociado) throw errorDominio('El artículo no está asociado a ningún renglón guardado de esta factura', 422, 'ARTICULO_NO_ASOCIADO_A_FACTURA')
  }

  return { reconciliarRenglon, confirmarRenglon, verificarMatchingCompleto, exigirArticuloAsociado }
}

export const matchingOperativoDocumentoService = crearMatchingOperativoDocumentoService()
export default matchingOperativoDocumentoService
