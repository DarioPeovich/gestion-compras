import prismaGlobal from '../config/prismaGlobal.js'

// Asignación controlada de una empresa a una instancia comercial (documento 10, sección 20.8). Sólo para pruebas: NO es el traslado operativo
// (el de una empresa activa es trasladoEmpresaService.js, sección 20.9).
// No migra la base de la empresa, no revisa su compatibilidad con la versión de la instancia ni cierra sesiones. Por eso exige la empresa inactiva:
// sin operar, nada queda a medias, y quien la reactive (administración de SES Central) asume que su base corresponde a esa versión.
export class AsignacionInstanciaError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const asignarInstanciaEmpresa = async ({ empresaId, instanciaId, ejecutar = false }, { db = prismaGlobal } = {}) => {
  if (typeof empresaId !== 'string' || !UUID.test(empresaId)) throw new AsignacionInstanciaError('Indicar la empresa con --empresa <id>')
  const instancia = await db.sesInstancia.findUnique({ where: { id: String(instanciaId ?? '').toUpperCase() } })
  if (!instancia) throw new AsignacionInstanciaError('La instancia debe ser A o B (--instancia)')
  const empresa = await db.sesEmpresa.findUnique({ where: { id: empresaId }, select: { id: true, razonSocial: true, activa: true, instanciaId: true } })
  if (!empresa) throw new AsignacionInstanciaError('Empresa no encontrada')
  if (empresa.activa) throw new AsignacionInstanciaError('La empresa está activa: sólo se asigna una empresa inactiva (una empresa activa se traslada con scripts/trasladarEmpresa.mjs)')

  const plan = { empresaId: empresa.id, razonSocial: empresa.razonSocial, desde: empresa.instanciaId, hacia: instancia.id, ejecutado: false }
  if (!ejecutar || empresa.instanciaId === instancia.id) return plan
  // La condición activa = false repite la verificación dentro de la escritura: una reactivación simultánea no queda asignada a medias.
  const { count } = await db.sesEmpresa.updateMany({ where: { id: empresa.id, activa: false }, data: { instanciaId: instancia.id } })
  if (count !== 1) throw new AsignacionInstanciaError('La empresa cambió mientras se asignaba: volver a intentar')
  return { ...plan, ejecutado: true }
}
