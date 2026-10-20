import {
  CLASES_TRIBUTO_PORTABLE,
  DESTINO_LINEA_POR_CLASE_PORTABLE,
  IMPUESTOS_PERCEPCION_PORTABLE,
  JURISDICCIONES_PORTABLES,
  ROLES_ADMITIDOS_POR_CLASE_PORTABLE,
} from './contratoPieV2.js'

// Tributos globales del pie v2. La identidad tributaria es PORTABLE y la propone la IA o el
// operador: SES nunca la deriva de una etiqueta ni de un código impreso. La resolución LOCAL (tributo
// y rol del catálogo de la empresa) sale, en este orden, de:
//   1. la selección explícita del operador para esa observación (fuente OPERADOR): vale para ese
//      documento, puede cerrar identidades que nunca se resuelven solas (TASA, OTRO, IIBB sin
//      jurisdicción) y no modifica la identidad portable;
//   2. la configuración automática de la empresa (fuente CONFIGURACION), sólo para identidades
//      suficientemente especificadas y con exactamente una correspondencia.
// Toda resolución se valida contra el snapshot del catálogo recibido y la clase de cálculo de su rol.
// Sin acceso a la base ni a WinDev: configuración y catálogo llegan como datos.

export const identidadTributariaValida = (identidad) => {
  if (identidad == null || !CLASES_TRIBUTO_PORTABLE.includes(identidad.clase)) return false
  const impuesto = identidad.impuesto ?? null
  const jurisdiccion = identidad.jurisdiccion ?? null
  if (identidad.clase === 'PERCEPCION' ? !IMPUESTOS_PERCEPCION_PORTABLE.includes(impuesto) : impuesto !== null) return false
  return jurisdiccion === null || JURISDICCIONES_PORTABLES.includes(jurisdiccion)
}

// Clave de resolución: clase + impuesto + jurisdicción. La alícuota no forma parte de la identidad.
export const claveTributoPortable = (identidad) => [
  identidad.clase, identidad.impuesto ?? '-', identidad.jurisdiccion ?? '-',
].join('|')

const noPortable = (identidad) => identidad.clase === 'OTRO' || identidad.impuesto === 'OTRO'
// Identidad SUBESPECIFICADA (v2.0): válida en el contrato, pero insuficiente para saber qué tributo
// es; una única coincidencia local no demuestra identidad semántica. Nunca se resuelve
// automáticamente, aunque exista configuración:
//   - TASA: la clase sola no dice qué tasa es;
//   - PERCEPCION de IIBB con jurisdicción null (desconocida): el impuesto depende de la jurisdicción.
// Las percepciones nacionales (IVA, GANANCIAS) no requieren jurisdicción.
const subespecificada = (identidad) => identidad.clase === 'TASA'
  || (identidad.clase === 'PERCEPCION' && identidad.impuesto === 'IIBB' && (identidad.jurisdiccion ?? null) === null)

// Catálogo recibido (o null) en estructuras de consulta.
export const catalogoConsultable = (catalogoTributario) => (catalogoTributario == null ? null : {
  tributos: new Set(catalogoTributario.tributos),
  roles: new Map(catalogoTributario.roles.map(({ tributosRolesID, clase }) => [tributosRolesID, clase])),
})

// Verifica un par (tributo, rol) contra el catálogo y la clase portable. Devuelve null si es válido
// o el motivo por el que no lo es.
const motivoParLocalInvalido = ({ tributoSesId, tributosRolesID, identidad, catalogo }) => {
  if (!catalogo.tributos.has(tributoSesId)) return 'TRIBUTO_INEXISTENTE'
  const claseRol = catalogo.roles.get(tributosRolesID)
  if (claseRol == null) return 'ROL_INEXISTENTE'
  if (!ROLES_ADMITIDOS_POR_CLASE_PORTABLE[identidad.clase].includes(claseRol)) return 'ROL_INCOMPATIBLE'
  return null
}

const CODIGO_SELECCION = Object.freeze({
  TRIBUTO_INEXISTENTE: 'SELECCION_TRIBUTO_INEXISTENTE',
  ROL_INEXISTENTE: 'SELECCION_ROL_INEXISTENTE',
  ROL_INCOMPATIBLE: 'SELECCION_ROL_INCOMPATIBLE',
})
const CODIGO_CONFIGURACION = Object.freeze({
  TRIBUTO_INEXISTENTE: 'CONFIGURACION_TRIBUTARIA_NO_VIGENTE',
  ROL_INEXISTENTE: 'CONFIGURACION_TRIBUTARIA_NO_VIGENTE',
  ROL_INCOMPATIBLE: 'CONFIGURACION_TRIBUTARIA_ROL_INCOMPATIBLE',
})

// `componentes`: observaciones COMPONENTE TRIBUTO con decisión válida. `selecciones`: Map id →
// selección del operador ya validada en su forma. `destinosLinea`: Set de destinos de tributo por
// renglón registrados con importe. Devuelve la resolución de cada componente (en el orden recibido) y
// el estado de cada selección consultada (APLICADA, INACTIVA o INVALIDA).
export const resolverTributosGlobalesPieV2 = ({
  componentes, configuracionTributos = [], catalogoTributario = null, selecciones = new Map(), destinosLinea, diagnostico,
}) => {
  const catalogo = catalogoConsultable(catalogoTributario)
  const porClave = new Map()
  for (const entrada of configuracionTributos) {
    if (!identidadTributariaValida(entrada?.identidadTributaria)) continue
    const clave = claveTributoPortable(entrada.identidadTributaria)
    porClave.set(clave, [...(porClave.get(clave) ?? []), entrada])
  }
  const estadoSelecciones = new Map()
  const resoluciones = componentes.map(({ id, valorNumerico, decision }) => {
    const identidad = decision.identidadTributaria
    const base = {
      id, importe: valorNumerico, identidadTributaria: identidad, clave: null, estado: 'PENDIENTE',
      tributoSesId: null, tributosRolesID: null, fuente: null, configuracion: null, configuracionAutomatica: null, motivo: null,
    }
    // 1. Incoherencias y doble registro: ninguna selección las saltea.
    if (!identidadTributariaValida(identidad)) {
      diagnostico.incoherencia('IDENTIDAD_TRIBUTARIA_INVALIDA', `El tributo ${id} no tiene una identidad tributaria portable válida`, [id])
      if (selecciones.has(id)) estadoSelecciones.set(id, 'INACTIVA')
      return { ...base, motivo: 'IDENTIDAD_INVALIDA' }
    }
    const clave = claveTributoPortable(identidad)
    const destino = DESTINO_LINEA_POR_CLASE_PORTABLE[identidad.clase]
    if (destino != null && destinosLinea.has(destino)) {
      diagnostico.incoherencia('DOBLE_REGISTRO_TRIBUTO_LINEA',
        `El tributo ${id} es ${identidad.clase}, que ya se registra por renglón: sumarlo como componente global lo contaría dos veces`, [id])
      if (selecciones.has(id)) estadoSelecciones.set(id, 'INACTIVA')
      return { ...base, clave, motivo: 'DOBLE_REGISTRO' }
    }

    // Candidato automático (sólo para identidades suficientes): se usa si no hay selección y se
    // informa si la selección del operador lo contradice.
    const suficiente = !subespecificada(identidad) && !noPortable(identidad)
    const candidatos = suficiente ? (porClave.get(clave) ?? []) : []
    const automatica = candidatos.length === 1 ? candidatos[0] : null

    // 2. Selección explícita del operador.
    const seleccion = selecciones.get(id)
    if (seleccion != null) {
      if (catalogo == null) {
        diagnostico.pendiente('TRIBUTO_NO_VERIFICABLE', `No hay catálogo tributario para verificar la selección del tributo ${id}`, [id])
        estadoSelecciones.set(id, 'INACTIVA')
        return { ...base, clave, motivo: 'CATALOGO_NO_DISPONIBLE' }
      }
      const invalido = motivoParLocalInvalido({ ...seleccion, identidad, catalogo })
      if (invalido !== null) {
        diagnostico.incoherencia(CODIGO_SELECCION[invalido], `La selección local del tributo ${id} no es válida (${invalido})`, [id])
        estadoSelecciones.set(id, 'INVALIDA')
        return { ...base, clave, motivo: invalido }
      }
      estadoSelecciones.set(id, 'APLICADA')
      const difiere = automatica != null
        && (automatica.tributoSesId !== seleccion.tributoSesId || automatica.tributosRolesID !== seleccion.tributosRolesID)
      if (difiere) {
        diagnostico.advertencia('SELECCION_LOCAL_DIFIERE_DE_CONFIGURACION',
          `La selección del operador para ${id} difiere de la configuración de la empresa; prevalece la selección`, [id])
      }
      return {
        ...base, clave, estado: 'RESUELTO', fuente: 'OPERADOR',
        tributoSesId: seleccion.tributoSesId, tributosRolesID: seleccion.tributosRolesID,
        configuracionAutomatica: difiere
          ? { tributoSesId: automatica.tributoSesId, tributosRolesID: automatica.tributosRolesID, origenConfiguracion: automatica.origenConfiguracion }
          : null,
      }
    }

    // 3. Identidad subespecificada o no portable: sólo el operador puede elegir.
    if (subespecificada(identidad)) {
      diagnostico.pendiente('TRIBUTO_IDENTIDAD_SUBESPECIFICADA',
        `La identidad tributaria del tributo ${id} (${clave}) no alcanza para determinar qué tributo es: el operador elige el tributo local`, [id])
      return { ...base, clave, motivo: 'IDENTIDAD_SUBESPECIFICADA' }
    }
    if (noPortable(identidad)) {
      diagnostico.pendiente('TRIBUTO_IDENTIDAD_NO_PORTABLE', `El tributo ${id} no tiene una identidad portable resoluble: el operador elige el tributo local`, [id])
      return { ...base, clave, motivo: 'IDENTIDAD_NO_PORTABLE' }
    }

    // 4. Configuración automática de la empresa.
    if (automatica == null) {
      diagnostico.pendiente('TRIBUTO_SIN_RESOLUCION_UNIVOCA',
        `El tributo ${id} (${clave}) ${candidatos.length > 1 ? 'tiene más de una' : 'no tiene'} correspondencia en la configuración de la empresa`, [id])
      return { ...base, clave, motivo: candidatos.length > 1 ? 'CONFIGURACION_AMBIGUA' : 'SIN_CONFIGURACION' }
    }
    if (catalogo == null) {
      diagnostico.pendiente('TRIBUTO_NO_VERIFICABLE', `No hay catálogo tributario para verificar la configuración del tributo ${id}`, [id])
      return { ...base, clave, motivo: 'CATALOGO_NO_DISPONIBLE' }
    }
    const invalido = motivoParLocalInvalido({ ...automatica, identidad, catalogo })
    if (invalido !== null) {
      diagnostico.pendiente(CODIGO_CONFIGURACION[invalido], `La configuración de la empresa para ${clave} no es válida en el catálogo actual (${invalido})`, [id])
      return { ...base, clave, motivo: invalido }
    }
    return {
      ...base, clave, estado: 'RESUELTO', fuente: 'CONFIGURACION',
      tributoSesId: automatica.tributoSesId, tributosRolesID: automatica.tributosRolesID, configuracion: automatica.origenConfiguracion,
    }
  })
  return { resoluciones, estadoSelecciones }
}
