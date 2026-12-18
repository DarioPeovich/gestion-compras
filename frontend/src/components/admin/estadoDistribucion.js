// Lectura del ciclo de distribución para la pantalla (documento 10, sección 21.5). Sólo orienta y habilita botones: las condiciones las comprueba
// el servidor al ejecutar cada acción.
export const ACCIONES = {
  piloto: 'Elegir la empresa piloto',
  distribuir: 'Actualizar empresas',
  aprobar: 'Aprobar la versión',
  suspender: 'Suspender la distribución',
  promover: 'Promover a ESTABLE',
}

const sinDato = (empresa) => ({ empresaId: empresa.id, razonSocial: empresa.razonSocial, activa: true, estado: 'NO_DISPONIBLE', peticiones: [] })

const lista = (empresas) => empresas.map((e) => e.razonSocial).join(', ')

const orientar = ({ piloto, estable, empresaPiloto, restantes, incorporadas, porHabilitar, aprobada }) => {
  if (!piloto.empresaPilotoId) {
    if (!piloto.version || piloto.version === estable.version) return ['Instalar una versión nueva', 'PILOTO no tiene una versión distinta de la ESTABLE: instalá una con «Buscar nueva versión».']
    // Tras promover, PILOTO conserva la versión anterior: por eso se muestran las dos y decide el Supervisor.
    return ['Elegir la empresa piloto', `PILOTO (instancia ${piloto.id}) tiene la versión ${piloto.version} y ESTABLE, la ${estable.version}. Elegí la piloto sólo si la de PILOTO es la versión nueva; si no, instalá antes la nueva con «Buscar nueva versión».`]
  }
  if (!empresaPiloto) return ['Revisar la empresa piloto', 'La empresa piloto está inactiva: no se puede continuar hasta que vuelva a operar.']
  const { razonSocial: nombre, mantenimiento } = empresaPiloto
  if (!empresaPiloto.enPiloto) {
    const textos = {
      NINGUNO: ['Anunciar el mantenimiento', `Anunciá el mantenimiento de ${nombre}.`],
      AVISO: ['Esperar el aviso', `Los usuarios de ${nombre} están avisados; al vencer el plazo quedan bloqueados.`],
      BLOQUEADO: ['Confirmar el mantenimiento', mantenimiento.trasladoIniciado
        ? `La actualización de ${nombre} no terminó. Revisá el resultado y confirmá de nuevo para repetirla.`
        : `Confirmá ${nombre} cuando no queden operaciones en curso.`],
      LISTO: ['Actualizar la piloto', `${nombre} está lista: actualizala a la versión ${piloto.version}.`],
    }
    return textos[mantenimiento.estado] ?? ['Revisar la empresa piloto', `No se conoce el estado de ${nombre}: su instancia no responde.`]
  }
  if (mantenimiento.estado !== 'NINGUNO') return ['Habilitar la piloto', `Habilitá ${nombre} para comprobar la versión nueva.`]
  if (!aprobada) {
    return incorporadas.length > 0
      ? ['Reanudar la distribución', `La distribución está suspendida. Revisá lo ocurrido y aprobá de nuevo la versión ${piloto.version} para continuar.`]
      : ['Validar y aprobar', `Comprobá con ${nombre} que la versión ${piloto.version} funciona y después aprobala.`]
  }
  if (restantes.length > 0) {
    const listas = restantes.filter((e) => e.mantenimiento.estado === 'LISTO')
    const habilitar = porHabilitar.length > 0 ? ` Habilitá las ya actualizadas: ${lista(porHabilitar)}.` : ''
    return listas.length > 0
      ? ['Distribuir', `Listas para actualizar: ${lista(listas)}.${habilitar}`]
      : ['Preparar las restantes', `Anunciá y confirmá el mantenimiento de: ${lista(restantes)}.${habilitar}`]
  }
  if (porHabilitar.length > 0) return ['Habilitar las actualizadas', `Habilitá: ${lista(porHabilitar)}.`]
  return ['Promover la versión', `Todas las empresas activas están en ${piloto.id} y operando: ya se puede promover.`]
}

export const resumirCiclo = ({ instancias, empresas }, mantenimientos = []) => {
  const piloto = instancias.find((i) => i.rol === 'PILOTO')
  const estable = instancias.find((i) => i.rol === 'ESTABLE')
  if (!piloto || !estable) return null
  const porId = new Map(mantenimientos.map((m) => [m.empresaId, m]))
  const activas = empresas.filter((e) => e.activa).map((e) => ({
    ...e, enPiloto: e.instanciaId === piloto.id, esPiloto: e.id === piloto.empresaPilotoId, mantenimiento: porId.get(e.id) ?? sinDato(e),
  }))
  const aprobada = Boolean(piloto.versionAprobada) && piloto.versionAprobada === piloto.version
  const empresaPiloto = activas.find((e) => e.esPiloto) ?? null
  const restantes = activas.filter((e) => !e.enPiloto)
  const incorporadas = activas.filter((e) => e.enPiloto && !e.esPiloto)
  const porHabilitar = activas.filter((e) => e.enPiloto && e.mantenimiento.estado !== 'NINGUNO')
  const [titulo, texto] = orientar({ piloto, estable, empresaPiloto, restantes, incorporadas, porHabilitar, aprobada })
  return {
    piloto, estable, activas, inactivas: empresas.length - activas.length, empresaPiloto, restantes, aprobada, titulo, texto,
    permitido: {
      elegirPiloto: !piloto.pilotoIniciadoEn,
      aprobar: Boolean(empresaPiloto?.enPiloto) && empresaPiloto.mantenimiento.estado === 'NINGUNO' && !aprobada,
      suspender: aprobada,
      todas: aprobada && restantes.length > 0 && restantes.every((e) => e.mantenimiento.estado === 'LISTO'),
      promover: aprobada && activas.every((e) => e.enPiloto && e.mantenimiento.estado === 'NINGUNO'),
    },
  }
}

// La piloto se actualiza sin aprobación; las demás, sólo con la versión aprobada.
export const puedeActualizar = (ciclo, empresa) => !empresa.enPiloto && empresa.mantenimiento.estado === 'LISTO' && (empresa.esPiloto || ciclo.aprobada)

export const presentarDistribucion = (operacion) => {
  switch (operacion?.estado) {
    case 'EN_CURSO': return { tono: 'curso', titulo: 'Operación en curso' }
    case 'COMPLETADA': return { tono: 'exito', titulo: 'Operación completada' }
    case 'FALLIDA': return { tono: 'recuperada', titulo: 'No se realizó: no se modificó nada' }
    default: return { tono: 'intervencion', titulo: 'La operación requiere intervención' }
  }
}

// Qué pasó con cada empresa del pedido: según el informe del script y, mientras no está, según lo que ya cambió en el servidor.
export const avanceEmpresas = (operacion, ciclo) => (operacion.empresas ?? []).map(({ id, razonSocial }) => {
  const informe = operacion.informe
  if (informe?.trasladadas) {
    const trasladada = informe.trasladadas.find((t) => t.empresa === razonSocial)
    if (trasladada) return { id, razonSocial, situacion: 'Actualizada' }
    if (informe.fallida?.empresa === razonSocial) return { id, razonSocial, situacion: 'Falló', respaldo: informe.fallida.respaldo }
    return { id, razonSocial, situacion: 'Pendiente' }
  }
  const empresa = ciclo?.activas.find((e) => e.id === id)
  if (empresa?.enPiloto) return { id, razonSocial, situacion: 'Actualizada' }
  if (operacion.estado !== 'EN_CURSO') return { id, razonSocial, situacion: 'Sin actualizar' }
  return { id, razonSocial, situacion: empresa?.mantenimiento.trasladoIniciado && empresa.mantenimiento.estado === 'BLOQUEADO' ? 'Actualizando…' : 'Pendiente' }
})
