// Lectura del ciclo de distribución para la pantalla (documento 10, sección 21.5). Sólo habilita botones: las condiciones las comprueba
// el servidor al ejecutar cada acción. Qué etapa y qué paso corresponden lo decide estadoActualizacion.js (sección 21.6).
export const ACCIONES = {
  piloto: 'Elegir la empresa piloto',
  distribuir: 'Actualizar empresas',
  aprobar: 'Aprobar la versión',
  suspender: 'Suspender la distribución',
  promover: 'Promover a ESTABLE',
}

const sinDato = (empresa) => ({ empresaId: empresa.id, razonSocial: empresa.razonSocial, activa: true, estado: 'NO_DISPONIBLE', peticiones: [] })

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
  return {
    piloto, estable, activas, inactivas: empresas.length - activas.length, empresaPiloto, restantes, incorporadas, porHabilitar, aprobada,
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
// El respaldo previo de cada empresa actualizada sale del mismo informe (documento 10, sección 21.6).
export const avanceEmpresas = (operacion, ciclo) => (operacion.empresas ?? []).map(({ id, razonSocial }) => {
  const informe = operacion.informe
  if (informe?.trasladadas) {
    const trasladada = informe.trasladadas.find((t) => t.empresa === razonSocial)
    if (trasladada) return { id, razonSocial, situacion: 'Actualizada', respaldo: trasladada.respaldo ?? null }
    if (informe.fallida?.empresa === razonSocial) return { id, razonSocial, situacion: 'Falló', respaldo: informe.fallida.respaldo }
    return { id, razonSocial, situacion: 'Pendiente' }
  }
  const empresa = ciclo?.activas.find((e) => e.id === id)
  if (empresa?.enPiloto) return { id, razonSocial, situacion: 'Actualizada' }
  if (operacion.estado !== 'EN_CURSO') return { id, razonSocial, situacion: 'Sin actualizar' }
  return { id, razonSocial, situacion: empresa?.mantenimiento.trasladoIniciado && empresa.mantenimiento.estado === 'BLOQUEADO' ? 'Actualizando…' : 'Pendiente' }
})
