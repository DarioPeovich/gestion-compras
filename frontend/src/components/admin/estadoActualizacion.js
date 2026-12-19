// Etapa y paso del asistente de actualización de versiones (documento 10, sección 21.6). Todo sale del estado que informa el servidor
// (ses_instancias, el mantenimiento de las empresas y la última operación del ejecutor): el navegador no guarda en qué etapa se estaba.
// Sólo orienta; las condiciones las comprueba el servidor al ejecutar cada acción.

export const ETAPAS = [
  { id: 'instalar', nombre: 'Instalar la nueva versión', corto: 'Instalar' },
  { id: 'evaluar', nombre: 'Evaluar la nueva versión', corto: 'Evaluar' },
  { id: 'distribuir', nombre: 'Distribuir la nueva versión', corto: 'Distribuir' },
  { id: 'finalizar', nombre: 'Finalizar la actualización', corto: 'Finalizar' },
]

const fechaLocal = (fecha) => new Date(fecha).toLocaleDateString('es-AR')

const lista = (empresas) => empresas.map((e) => e.razonSocial).join(', ')

// Las operaciones anteriores a 6C no traen `tipo`: eran todas instalaciones.
const esInstalacion = (operacion) => (operacion.tipo ?? 'instalacion') === 'instalacion'

const esPromocion = (operacion) => operacion?.tipo === 'distribucion' && operacion.accion === 'promover'

// ¿La versión que conserva la instancia disponible es una versión nueva por distribuir? Que difiera de la oficial no alcanza: después de promover,
// la instancia vacía conserva la versión anterior. Sólo una instalación completada, coherente con lo registrado y con lo que ejecuta la instancia,
// lo demuestra. Sin esa evidencia no se presume (la persona puede decidirlo con «Utilizar versión ya instalada»).
export const reconocerVersion = ({ piloto, estable, activas }, { instancia = null, operacion = null } = {}) => {
  if (operacion?.estado === 'EN_CURSO') return { estado: 'en_curso', motivo: 'Hay una operación en curso en el servidor: esperar a que termine.' }
  if (activas.some((e) => e.enPiloto) || piloto.versionAprobada || piloto.pilotoIniciadoEn) {
    return {
      estado: 'inconsistente',
      motivo: `La instancia ${piloto.id} tiene empresas, una aprobación o una actualización iniciada sin una empresa piloto elegida. Hay que resolverlo con el procedimiento de consola antes de continuar.`,
    }
  }
  if (!piloto.version) return { estado: 'sin_version' }
  if (piloto.version === estable.version) return { estado: 'igual' }
  if (!instancia?.responde) {
    return { estado: 'inconsistente', motivo: `No se pudo confirmar qué versión ejecuta la instancia ${piloto.id}: no responde o no se pudo consultar. Revisar el servicio antes de continuar.` }
  }
  if (instancia.versionEnEjecucion !== piloto.version) {
    return { estado: 'inconsistente', motivo: `La instancia ${piloto.id} ejecuta «${instancia.versionEnEjecucion ?? '—'}» y está registrada «${piloto.version}»: hay que registrar las versiones por consola antes de continuar.` }
  }
  if (operacion?.estado === 'REQUIERE_INTERVENCION') {
    return { estado: 'inconsistente', motivo: 'La última operación del servidor requiere intervención: revisar su resultado y resolverla antes de continuar.' }
  }
  if (operacion && esInstalacion(operacion) && operacion.estado === 'COMPLETADA' && operacion.instancia === piloto.id && operacion.version === piloto.version) {
    return { estado: 'instalada' }
  }
  return { estado: 'dudosa' }
}

const TEXTOS_VERSION = {
  sin_version: (p, e) => ['Buscar nueva versión', `La instancia ${p.id} está disponible, pero no tiene una versión registrada. Buscá la versión publicada que querés instalar. Las empresas siguen operando con la versión oficial (${e.version ?? '—'}).`],
  igual: (p) => ['Buscar nueva versión', `La instancia disponible (${p.id}) tiene la misma versión que la oficial (${p.version}): no hay una versión nueva por distribuir. Buscá una versión publicada para instalarla; mientras tanto las empresas siguen operando con la oficial.`],
  dudosa: (p, e) => ['Buscar nueva versión', `La instancia disponible (${p.id}) conserva la versión ${p.version} y la oficial es la ${e.version}. Que difieran no alcanza para saber si ${p.version} es una versión nueva: puede ser la anterior a la última actualización. Buscá e instalá la versión nueva; si ${p.version} es la que querés distribuir, usá «Utilizar versión ya instalada».`],
}

const hechoDe = ({ piloto, activas, empresaPiloto, aprobada }, nueva, formatear) => {
  const hecho = []
  if (nueva) hecho.push(`Versión ${piloto.version} instalada en la instancia ${piloto.id}.`)
  if (empresaPiloto) hecho.push(`Empresa piloto elegida: ${empresaPiloto.razonSocial}.`)
  if (empresaPiloto?.enPiloto) hecho.push(`${empresaPiloto.razonSocial} actualizada${piloto.pilotoIniciadoEn ? ` (desde el ${formatear(piloto.pilotoIniciadoEn)})` : ''}.`)
  if (aprobada) hecho.push(`Versión ${piloto.version} aprobada para distribuir.`)
  const actualizadas = activas.filter((e) => e.enPiloto).length
  if (nueva && empresaPiloto && activas.length > 1) hecho.push(`${actualizadas} de ${activas.length} empresas activas actualizadas.`)
  return hecho
}

// Resultado: { etapa, paso, titulo, texto, enProceso, hecho, version, puedeUtilizar, reconocida }
//  - etapa: 'instalar' | 'evaluar' | 'distribuir' | 'finalizar'
//  - version: sólo sin empresa piloto, lo que dice reconocerVersion
//  - puedeUtilizar: se ofrece «Utilizar versión ya instalada»
//  - reconocida: 'instalada' (evidencia) | 'elegida' (decisión expresa de la persona) | 'persistida' (ya hay empresa piloto) | null
export const etapaActualizacion = (ciclo, { instancia = null, operacion = null, versionElegida = null, otra = false, formatear = fechaLocal } = {}) => {
  const { piloto, estable, empresaPiloto, restantes, incorporadas, porHabilitar, aprobada } = ciclo
  const v = piloto.version
  const respuesta = (etapa, paso, [titulo, texto], extra = {}) => ({
    etapa, paso, titulo, texto, enProceso: etapa !== 'instalar', hecho: [], version: null, puedeUtilizar: false, reconocida: null, ...extra,
  })

  // En reposo y con la última promoción completada y coherente con las instancias: la actualización terminó. Se muestra su resultado hasta que
  // la persona pida otra (el servidor conserva sólo la última operación).
  if (!piloto.empresaPilotoId && !otra && esPromocion(operacion) && operacion.estado === 'COMPLETADA' && operacion.instancia === estable.id && operacion.version === estable.version) {
    const resultado = operacion.mensaje ?? `La versión ${estable.version} es ahora la oficial.`
    return respuesta('finalizar', 'finalizada', ['Actualización finalizada', `${resultado} La instancia ${piloto.id} queda disponible para una futura actualización.`], {
      enProceso: false,
      hecho: [`Versión ${estable.version} promovida: es la versión oficial (instancia ${estable.id}).`],
    })
  }

  if (!piloto.empresaPilotoId) {
    const version = reconocerVersion(ciclo, { instancia, operacion })
    const elegida = version.estado === 'dudosa' && versionElegida === v
    if (version.estado === 'instalada' || elegida) {
      const reconocida = elegida ? 'elegida' : 'instalada'
      return respuesta('evaluar', 'elegir', [
        'Elegir la empresa piloto',
        `La versión ${v} está instalada en la instancia ${piloto.id}. Elegí la empresa piloto: la primera que la va a usar. Es una empresa real en producción, no de pruebas. Las demás siguen operando con la versión oficial (${estable.version}).`,
      ], { version, reconocida, hecho: hechoDe(ciclo, true, formatear) })
    }
    if (version.estado === 'en_curso') return respuesta('instalar', 'en_curso', ['Esperar el resultado', version.motivo], { version })
    if (version.estado === 'inconsistente') return respuesta('instalar', 'inconsistente', ['Revisar el estado de la instancia', version.motivo], { version })
    return respuesta('instalar', version.estado, TEXTOS_VERSION[version.estado](piloto, estable), { version, puedeUtilizar: version.estado === 'dudosa' })
  }

  const hecho = hechoDe(ciclo, true, formatear)
  const etapa = (nombre, paso, textos) => respuesta(nombre, paso, textos, { hecho, reconocida: 'persistida' })
  if (!empresaPiloto) return etapa('evaluar', 'revisar', ['Revisar la empresa piloto', 'La empresa piloto está inactiva: no se puede continuar hasta que vuelva a operar.'])
  const { razonSocial: nombre, mantenimiento } = empresaPiloto

  if (!empresaPiloto.enPiloto) {
    switch (mantenimiento.estado) {
      case 'NINGUNO': return etapa('evaluar', 'anunciar', ['Anunciar la actualización de la empresa piloto', `Anunciá la actualización de ${nombre}, la empresa piloto. Sus usuarios ven el aviso y, al vencer el plazo, quedan bloqueados mientras se la actualiza.`])
      case 'AVISO': return etapa('evaluar', 'aviso', ['Esperar el aviso', `Los usuarios de ${nombre} están avisados; al vencer el plazo quedan bloqueados.`])
      case 'BLOQUEADO': return etapa('evaluar', 'confirmar', ['Confirmar para actualizar', mantenimiento.trasladoIniciado
        ? `La actualización de ${nombre} no terminó. Revisá el resultado y confirmá de nuevo para repetirla.`
        : `Confirmá ${nombre} cuando no queden operaciones en curso: queda lista para actualizarse.`])
      case 'LISTO': return etapa('evaluar', 'actualizar', ['Actualizar la empresa piloto', `${nombre} está lista: actualizala a la versión ${v}.`])
      default: return etapa('evaluar', 'sin_respuesta', ['Revisar la empresa piloto', `No se conoce el estado de ${nombre}: su instancia no responde.`])
    }
  }
  if (mantenimiento.estado !== 'NINGUNO') return etapa('evaluar', 'habilitar', ['Habilitar la empresa piloto', `Habilitá ${nombre} para que sus usuarios vuelvan a operar, ahora con la versión ${v}.`])
  if (!aprobada) {
    return incorporadas.length > 0
      ? etapa('distribuir', 'reanudar', ['Reanudar la distribución', `La distribución está suspendida. Revisá lo ocurrido y aprobá de nuevo la versión ${v} para continuar.`])
      : etapa('evaluar', 'aprobar', ['Evaluar y aprobar la versión', `${nombre} ya opera con la versión ${v}. Puede usarla minutos, horas o días: la versión queda en evaluación hasta que la apruebes. Mientras tanto no se actualiza ninguna otra empresa.`])
  }
  if (restantes.length > 0) {
    const listas = restantes.filter((e) => e.mantenimiento.estado === 'LISTO')
    const habilitar = porHabilitar.length > 0 ? ` Habilitá las ya actualizadas: ${lista(porHabilitar)}.` : ''
    const avisadas = restantes.filter((e) => e.mantenimiento.estado === 'AVISO')
    if (listas.length > 0) return etapa('distribuir', 'distribuir', ['Distribuir la versión', `Listas para actualizar: ${lista(listas)}.${habilitar}`])
    if (avisadas.length > 0) return etapa('distribuir', 'aviso', ['Esperar el aviso', `Los usuarios de ${lista(avisadas)} están avisados; al vencer el plazo, confirmá para actualizar.${habilitar}`])
    return etapa('distribuir', 'preparar', ['Preparar las empresas restantes', `Anunciá la actualización y confirmá para actualizar: ${lista(restantes)}.${habilitar}`])
  }
  if (porHabilitar.length > 0) return etapa('distribuir', 'habilitar', ['Habilitar las empresas actualizadas', `Habilitá: ${lista(porHabilitar)}.`])
  // Todas las empresas activas están actualizadas y habilitadas: SES Central pide sola la promoción (documento 10, 21.6). Acá sólo se informa
  // su situación; si no se inició o falló, la persona puede pedirla manualmente.
  const promocion = esPromocion(operacion) ? operacion : null
  const destino = `la versión ${v} pasa a ser la oficial (ESTABLE) y la instancia ${estable.id}, que conserva la versión ${estable.version ?? '—'}, queda disponible para una futura actualización`
  if (promocion?.estado === 'EN_CURSO') {
    return etapa('finalizar', 'finalizando', ['Finalizando la actualización', `Se está promoviendo la versión: ${destino}. No requiere ninguna acción.`])
  }
  if (promocion && ['FALLIDA', 'REQUIERE_INTERVENCION'].includes(promocion.estado)) {
    return etapa('finalizar', 'fallo', ['La finalización no se completó', `La promoción automática no terminó y la actualización NO está finalizada: ${promocion.mensaje ?? 'sin detalle'} Revisá el resultado; cuando esté resuelto, pedí la finalización de nuevo.`])
  }
  return etapa('finalizar', 'pendiente', ['Finalizando la actualización', `Todas las empresas activas están en la instancia ${piloto.id} y operando. La finalización es automática: al completarse, ${destino}. Si en unos instantes no se inicia, podés pedirla manualmente.`])
}

// Cómo se rotula cada instancia en la información general (terminología de 21.6). Los identificadores técnicos (ESTABLE, PILOTO) se conservan.
export const describirInstancias = ({ instancias, empresas }, etapa) => instancias.map((instancia) => {
  const asignadas = empresas.filter((e) => e.instanciaId === instancia.id)
  const activas = asignadas.filter((e) => e.activa)
  const oficial = instancia.rol === 'ESTABLE'
  let rotulo = 'Nueva versión en evaluación'
  let nota = ''
  // Sin una versión nueva para evaluar, la versión que conserva la instancia disponible no se muestra en la tarjeta (queda en los detalles de infraestructura).
  let version = instancia.version
  let etiquetaVersion = 'Versión'
  if (oficial) rotulo = 'Versión oficial'
  else if (activas.length === 0) {
    const notas = { instalada: 'Nueva versión instalada, lista para evaluar.', elegida: 'Versión elegida expresamente para evaluar.', persistida: 'Nueva versión lista para evaluar.' }
    if (etapa?.reconocida) {
      rotulo = 'Instancia disponible'
      nota = notas[etapa.reconocida]
      etiquetaVersion = 'Versión nueva'
    } else {
      rotulo = 'Disponible para recibir una nueva versión'
      version = null
    }
  }
  return {
    id: instancia.id, rol: instancia.rol, rotulo, nota, version, etiquetaVersion,
    aprobada: Boolean(instancia.versionAprobada) && instancia.versionAprobada === instancia.version,
    empresas: asignadas.map((e) => ({ id: e.id, razonSocial: e.razonSocial, activa: e.activa })),
  }
})

// El registro de la última operación describe cómo terminó (por ejemplo «falta habilitarlas»), no el estado de hoy. Esta nota lo contrasta con el
// estado actual de las empresas que abarcó, sin cambiar el mensaje original.
export const notaEstadoActual = (operacion, ciclo) => {
  if (operacion?.tipo !== 'distribucion' || operacion.accion !== 'distribuir' || !operacion.empresas?.length) return ''
  const abarcadas = operacion.empresas.map((e) => ciclo.activas.find((a) => a.id === e.id) ?? { id: e.id, razonSocial: e.razonSocial, enPiloto: false, mantenimiento: null, ausente: true })
  const actualizadas = abarcadas.filter((e) => e.enPiloto)
  if (actualizadas.length === 0) return ''
  const porHabilitar = actualizadas.filter((e) => e.mantenimiento?.estado !== 'NINGUNO')
  const sinActualizar = abarcadas.filter((e) => !e.enPiloto)
  const partes = []
  if (porHabilitar.length === 0) partes.push(`${lista(actualizadas)}: ya habilitada${actualizadas.length > 1 ? 's' : ''} y operando.`)
  else partes.push(`falta habilitar: ${lista(porHabilitar)}.`)
  if (sinActualizar.length > 0) partes.push(`Sin actualizar: ${lista(sinActualizar)}.`)
  return `Estado actual: ${partes.join(' ')}`
}
