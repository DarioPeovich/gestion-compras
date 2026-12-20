import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'

import prismaGlobal from '../config/prismaGlobal.js'
import { ejecutarCLI, ErrorActualizacion } from './actualizacionBasesService.js'

// Administración de respaldos desde SES Central (documento 10, sección 21.7, 6D.1). Sólo une lo existente: lista los manifiestos que ya escribe
// crearRespaldo y pide un respaldo a pedido al mismo procedimiento de `respaldar.mjs`. No restaura, no borra y no mueve nada.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

// Los respaldos de la carpeta, del más nuevo al más viejo: los de a pedido y los que se generan solos antes de actualizar o trasladar una empresa.
// Sólo nombres de archivo, nunca rutas. Un respaldo sin manifiesto (anterior a 18.8) se lista igual, sin los datos que sólo el manifiesto tiene.
export const listarRespaldos = ({ carpeta }) => {
  if (!carpeta || !existsSync(carpeta)) throw new ErrorActualizacion('La carpeta de respaldos no existe.')
  const nombres = readdirSync(carpeta)
  const respaldos = []
  let ilegibles = 0
  for (const nombre of nombres.filter((n) => n.endsWith('.dump'))) {
    const ruta = join(carpeta, nombre)
    let datos = null
    try {
      const manifiesto = JSON.parse(readFileSync(`${ruta}.json`, 'utf8'))
      if (manifiesto?.archivo !== nombre || typeof manifiesto.base !== 'string') throw new Error('manifiesto de otro archivo')
      datos = {
        archivo: nombre,
        base: manifiesto.base,
        tipo: manifiesto.tipo === 'global' ? 'global' : 'empresa',
        empresa: manifiesto.empresa?.razonSocial ?? null,
        cuit: manifiesto.empresa?.cuit ?? null,
        creadoEn: manifiesto.creadoEn ?? null,
        bytes: Number.isFinite(manifiesto.bytes) ? manifiesto.bytes : statSync(ruta).size,
        sha256: manifiesto.sha256 ?? null,
        versionPaquete: manifiesto.versionPaquete ?? null,
        documentos: manifiesto.documentos?.archivos?.length ?? null,
        conManifiesto: true,
      }
    } catch {
      if (existsSync(`${ruta}.json`)) ilegibles += 1
      const estado = statSync(ruta)
      datos = { archivo: nombre, base: null, tipo: null, empresa: null, cuit: null, creadoEn: estado.mtime.toISOString(), bytes: estado.size, sha256: null, versionPaquete: null, documentos: null, conManifiesto: false }
    }
    respaldos.push(datos)
  }
  respaldos.sort((a, b) => String(b.creadoEn).localeCompare(String(a.creadoEn)))
  return { respaldos, ilegibles }
}

// Respaldo a pedido de una empresa o de ses_global, EN CALIENTE (documento 10, sección 21.7; decisión del 20/12/2026): la empresa sigue operando. Las reglas
// son las de respaldar.mjs (SES_BACKUP_DIR, verificación, PDF de la empresa) con `enCaliente`: instantánea PostgreSQL compartida por el volcado, las
// referencias documentales y las migraciones; no se exige mantenimiento ni ausencia de conexiones. La empresa tiene que estar activa.
export const respaldarDesdeCentral = async ({ empresaId, global = false, env = process.env, rutaBackend, db = prismaGlobal, ejecutar = ejecutarCLI }) => {
  if (Boolean(empresaId) === Boolean(global)) throw new ErrorActualizacion('Indicá una empresa o ses_global, no ambas.')
  let base
  let empresa = null
  if (global) {
    if (!env.SES_GLOBAL_DATABASE_URL) throw new ErrorActualizacion('SES_GLOBAL_DATABASE_URL no está configurada')
    base = decodeURIComponent(new URL(env.SES_GLOBAL_DATABASE_URL).pathname.slice(1))
  } else {
    if (!UUID.test(empresaId)) throw new ErrorActualizacion('Identificador de empresa no válido.')
    empresa = await db.sesEmpresa.findUnique({
      where: { id: empresaId },
      select: { id: true, razonSocial: true, postgresDatabase: true, activa: true, instanciaId: true },
    })
    if (!empresa) throw new ErrorActualizacion('La empresa no existe.')
    if (!empresa.activa) throw new ErrorActualizacion(`${empresa.razonSocial} está inactiva: no se respalda desde esta pantalla.`)
    base = empresa.postgresDatabase
  }
  const { codigoSalida, informe, error } = await ejecutar('respaldar', ['--database', base], { env, rutaBackend, enCaliente: true })
  if (codigoSalida !== 0) throw new ErrorActualizacion(error ?? 'El respaldo falló.')
  return {
    tipo: informe.tipo, base: informe.base, empresa: empresa?.razonSocial ?? null, instancia: empresa?.instanciaId ?? null,
    archivo: basename(informe.respaldo), sha256: informe.sha256, documentos: informe.documentos,
  }
}
