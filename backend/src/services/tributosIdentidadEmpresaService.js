import { JURISDICCIONES_PORTABLES, ROLES_ADMITIDOS_POR_CLASE_PORTABLE } from '../domain/interpretacionPie/contratoPieV2.js'
import { claseRolTributarioCalculo } from './calculoComprobanteComprasService.js'

// Configuración tributaria PORTABLE de la empresa para el pie v2 (base de cada empresa). Combina:
//   - compras_tributos_identidad_empresa: percepciones globales (IVA, Ganancias, IIBB con jurisdicción);
//   - compras_tributos_destino_empresa: IMPUESTO_INTERNO, ICL e IDC (única autoridad de esos tributos).
// Nunca usa compras_tributos_mapeo_proveedor (aprendizaje por proveedor y texto impreso). Los IDs son del
// catálogo local WinDev: se validan al guardar y al usar. TASA, OTRO e IIBB sin jurisdicción nunca son
// configurables. Nunca borra: un cambio desactiva la fila vigente e inserta otra. Sin rutas todavía.

export const CODIGOS_CONFIGURACION_PORTABLE = Object.freeze({
  INVALIDA: 'CONFIGURACION_TRIBUTARIA_INVALIDA',
  IDENTIDAD_NO_CONFIGURABLE: 'IDENTIDAD_NO_CONFIGURABLE',
  IDS_LOCALES_INVALIDOS: 'IDS_LOCALES_INVALIDOS',
  TRIBUTO_LOCAL_INEXISTENTE: 'TRIBUTO_LOCAL_INEXISTENTE',
  ROL_LOCAL_INEXISTENTE: 'ROL_LOCAL_INEXISTENTE',
  ROL_INCOMPATIBLE_CON_IDENTIDAD: 'ROL_INCOMPATIBLE_CON_IDENTIDAD',
  MODIFICADA: 'CONFIGURACION_MODIFICADA',
})

const STATUS = Object.freeze({
  CONFIGURACION_TRIBUTARIA_INVALIDA: 409,
  IDENTIDAD_NO_CONFIGURABLE: 422,
  IDS_LOCALES_INVALIDOS: 422,
  TRIBUTO_LOCAL_INEXISTENTE: 422,
  ROL_LOCAL_INEXISTENTE: 422,
  ROL_INCOMPATIBLE_CON_IDENTIDAD: 422,
  CONFIGURACION_MODIFICADA: 409,
})

export class ConfiguracionTributariaPortableError extends Error {
  constructor(codigo, message) {
    super(message)
    this.name = 'ConfiguracionTributariaPortableError'
    this.code = codigo
    this.status = STATUS[codigo]
  }
}

const error = (codigo, mensaje) => { throw new ConfiguracionTributariaPortableError(codigo, mensaje) }
const idPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const iso = (fecha) => (fecha instanceof Date ? fecha.toISOString() : null)

const CLASE_POR_DESTINO = Object.freeze({ IMP_INTERNO: 'IMPUESTO_INTERNO', ICL: 'ICL', IDC: 'IDC' })

// Identidad que puede guardarse en la configuración automática (las mismas reglas que los CHECK).
export const identidadPortableConfigurable = (identidad) => identidad != null
  && typeof identidad === 'object'
  && identidad.clase === 'PERCEPCION'
  && (identidad.impuesto === 'IIBB'
    ? JURISDICCIONES_PORTABLES.includes(identidad.jurisdiccion)
    : ['IVA', 'GANANCIAS'].includes(identidad.impuesto) && identidad.jurisdiccion === null)

// Snapshot del catálogo para el dominio: tributos existentes y sólo los roles que el cálculo conoce, con
// su clase (contrato vigente de roles; nunca por el nombre del catálogo).
export const construirSnapshotCatalogoTributario = (catalogo) => ({
  tributos: [...catalogo.tributos].filter(idPositivo).sort((a, b) => a - b),
  roles: [...catalogo.roles]
    .filter(idPositivo)
    .map((tributosRolesID) => ({ tributosRolesID, clase: claseRolTributarioCalculo(tributosRolesID) }))
    .filter(({ clase }) => clase !== null)
    .sort((a, b) => a.tributosRolesID - b.tributosRolesID),
})

// Una entrada sigue vigente si su tributo y su rol existen en el catálogo y la clase del rol es admitida
// para su clase portable.
export const configuracionVigenteEnCatalogo = (entrada, snapshot) => {
  const clase = snapshot.roles.find(({ tributosRolesID }) => tributosRolesID === entrada.tributosRolesID)?.clase
  return snapshot.tributos.includes(entrada.tributoSesId)
    && clase != null
    && ROLES_ADMITIDOS_POR_CLASE_PORTABLE[entrada.identidadTributaria.clase].includes(clase)
}

export const leerIdentidadesPortablesActivas = async ({ db }) => {
  const filas = await db.compras_tributos_identidad_empresa.findMany({
    where: { activo: true },
    select: { id: true, clase: true, impuesto: true, jurisdiccion: true, tributo_ses_id: true, tributos_roles_id: true, updated_at: true },
    orderBy: { id: 'asc' },
  })
  const claves = new Set()
  return filas.map((fila) => {
    const identidadTributaria = { clase: fila.clase, impuesto: fila.impuesto ?? null, jurisdiccion: fila.jurisdiccion ?? null }
    const clave = `${identidadTributaria.clase}|${identidadTributaria.impuesto ?? '-'}|${identidadTributaria.jurisdiccion ?? '-'}`
    if (!idPositivo(fila.id) || !identidadPortableConfigurable(identidadTributaria) || claves.has(clave)
      || !idPositivo(fila.tributo_ses_id) || !idPositivo(fila.tributos_roles_id)) {
      error(CODIGOS_CONFIGURACION_PORTABLE.INVALIDA, 'La configuración tributaria portable de la empresa no es válida.')
    }
    claves.add(clave)
    return { id: fila.id, identidadTributaria, tributoSesId: fila.tributo_ses_id, tributosRolesID: fila.tributos_roles_id, updatedAt: iso(fila.updated_at) }
  })
}

export const leerDestinosTributariosConOrigen = async ({ db }) => {
  const filas = await db.compras_tributos_destino_empresa.findMany({
    select: { id: true, destino: true, tributo_ses_id: true, tributos_roles_id: true, updated_at: true },
    orderBy: { id: 'asc' },
  })
  const vistos = new Set()
  return filas.map((fila) => {
    if (!Object.hasOwn(CLASE_POR_DESTINO, fila.destino) || vistos.has(fila.destino) || !idPositivo(fila.id)
      || !idPositivo(fila.tributo_ses_id) || !idPositivo(fila.tributos_roles_id)) {
      error(CODIGOS_CONFIGURACION_PORTABLE.INVALIDA, 'La configuración de destinos tributarios de la empresa no es válida.')
    }
    vistos.add(fila.destino)
    return { id: fila.id, destino: fila.destino, tributoSesId: fila.tributo_ses_id, tributosRolesID: fila.tributos_roles_id, updatedAt: iso(fila.updated_at) }
  })
}

// Contrato de P1 (configuracionTributos), con el origen de cada entrada.
export const construirConfiguracionTributariaPortable = ({ identidades, destinos }) => [
  ...identidades.map(({ id, identidadTributaria, tributoSesId, tributosRolesID, updatedAt }) => ({
    identidadTributaria: { ...identidadTributaria },
    tributoSesId,
    tributosRolesID,
    origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id, updatedAt },
  })),
  ...destinos.map(({ id, destino, tributoSesId, tributosRolesID, updatedAt }) => ({
    identidadTributaria: { clase: CLASE_POR_DESTINO[destino], impuesto: null, jurisdiccion: null },
    tributoSesId,
    tributosRolesID,
    origenConfiguracion: { fuente: 'DESTINO_EMPRESA', id, updatedAt },
  })),
]

// Lectura para usar en una verificación: configuración y snapshot del catálogo. Sin catálogo nada se
// considera vigente (no se usa configuración no verificada).
export const obtenerConfiguracionTributariaPortableEmpresa = async ({ db, cargarCatalogo }) => {
  const configuracion = construirConfiguracionTributariaPortable({
    identidades: await leerIdentidadesPortablesActivas({ db }),
    destinos: await leerDestinosTributariosConOrigen({ db }),
  })
  let catalogoTributario = null
  try {
    catalogoTributario = construirSnapshotCatalogoTributario(await cargarCatalogo())
  } catch {
    catalogoTributario = null
  }
  const entradas = configuracion.map((entrada) => ({
    ...entrada,
    estado: catalogoTributario == null ? 'NO_VERIFICABLE'
      : configuracionVigenteEnCatalogo(entrada, catalogoTributario) ? 'CONFIGURADO' : 'INVALIDO',
  }))
  return {
    catalogoTributario,
    entradas,
    configuracionTributos: entradas.filter(({ estado }) => estado === 'CONFIGURADO').map(({ estado: _estado, ...entrada }) => entrada),
  }
}

// Guardar una identidad: valida contra el catálogo ANTES de la transacción (sin red dentro de ella) y,
// en la transacción, desactiva la fila vigente (control optimista por updated_at) e inserta la nueva.
export const guardarConfiguracionTributariaPortableEmpresa = async ({
  db, cargarCatalogo, usuarioId = null, identidadTributaria, tributoSesId, tributosRolesID,
  versionEsperada = null, fecha = new Date(),
}) => {
  const identidad = { clase: identidadTributaria?.clase, impuesto: identidadTributaria?.impuesto ?? null, jurisdiccion: identidadTributaria?.jurisdiccion ?? null }
  if (!identidadPortableConfigurable(identidad)) {
    error(CODIGOS_CONFIGURACION_PORTABLE.IDENTIDAD_NO_CONFIGURABLE, 'La identidad tributaria no admite configuración automática (TASA, OTRO e IIBB sin jurisdicción nunca la admiten).')
  }
  if (!idPositivo(tributoSesId) || !idPositivo(tributosRolesID)) error(CODIGOS_CONFIGURACION_PORTABLE.IDS_LOCALES_INVALIDOS, 'El tributo y el rol locales deben ser IDs positivos.')
  const catalogo = await cargarCatalogo()
  const snapshot = construirSnapshotCatalogoTributario(catalogo)
  if (!snapshot.tributos.includes(tributoSesId)) error(CODIGOS_CONFIGURACION_PORTABLE.TRIBUTO_LOCAL_INEXISTENTE, 'El tributo no existe en el catálogo actual de la empresa.')
  if (!catalogo.roles.has(tributosRolesID)) error(CODIGOS_CONFIGURACION_PORTABLE.ROL_LOCAL_INEXISTENTE, 'El rol no existe en el catálogo actual de la empresa.')
  if (claseRolTributarioCalculo(tributosRolesID) !== 'PERCEPCION') {
    error(CODIGOS_CONFIGURACION_PORTABLE.ROL_INCOMPATIBLE_CON_IDENTIDAD, 'Una percepción sólo admite un rol de percepción.')
  }
  return db.$transaction(async (tx) => {
    const actual = await tx.compras_tributos_identidad_empresa.findFirst({
      where: { clase: identidad.clase, impuesto: identidad.impuesto, jurisdiccion: identidad.jurisdiccion, activo: true },
    })
    const versionActual = actual == null ? null : iso(actual.updated_at)
    if (versionActual !== versionEsperada) error(CODIGOS_CONFIGURACION_PORTABLE.MODIFICADA, 'La configuración cambió. Volvé a cargarla.')
    if (actual != null && actual.tributo_ses_id === tributoSesId && actual.tributos_roles_id === tributosRolesID) {
      return { estado: 'SIN_CAMBIOS', id: actual.id }
    }
    if (actual != null) {
      const desactivada = await tx.compras_tributos_identidad_empresa.updateMany({
        where: { id: actual.id, activo: true, updated_at: actual.updated_at },
        data: { activo: false, updated_at: fecha, actualizado_por_usuario_id: usuarioId },
      })
      if (desactivada.count !== 1) error(CODIGOS_CONFIGURACION_PORTABLE.MODIFICADA, 'La configuración cambió. Volvé a cargarla.')
    }
    try {
      const creada = await tx.compras_tributos_identidad_empresa.create({
        data: {
          clase: identidad.clase, impuesto: identidad.impuesto, jurisdiccion: identidad.jurisdiccion,
          tributo_ses_id: tributoSesId, tributos_roles_id: tributosRolesID, activo: true,
          actualizado_por_usuario_id: usuarioId, created_at: fecha, updated_at: fecha,
        },
      })
      return { estado: actual == null ? 'CREADA' : 'REEMPLAZADA', id: creada.id }
    } catch (causa) {
      // Otra sesión insertó la misma identidad activa (índice parcial único).
      if (causa?.code === 'P2002') error(CODIGOS_CONFIGURACION_PORTABLE.MODIFICADA, 'La configuración cambió. Volvé a cargarla.')
      throw causa
    }
  })
}

// Desactivar (nunca borrar), con control optimista.
export const desactivarConfiguracionTributariaPortableEmpresa = async ({ db, id, usuarioId = null, versionEsperada, fecha = new Date() }) => {
  const version = typeof versionEsperada === 'string' ? new Date(versionEsperada) : null
  if (!idPositivo(id) || version == null || Number.isNaN(version.getTime()) || version.toISOString() !== versionEsperada) {
    error(CODIGOS_CONFIGURACION_PORTABLE.IDS_LOCALES_INVALIDOS, 'La configuración a desactivar no es válida.')
  }
  const resultado = await db.compras_tributos_identidad_empresa.updateMany({
    where: { id, activo: true, updated_at: version },
    data: { activo: false, updated_at: fecha, actualizado_por_usuario_id: usuarioId },
  })
  if (resultado.count !== 1) error(CODIGOS_CONFIGURACION_PORTABLE.MODIFICADA, 'La configuración cambió o ya no está activa. Volvé a cargarla.')
  return { id, activo: false }
}
