import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { backendRuntime } from '../config/backendRuntime.js'
import prismaGlobal from '../config/prismaGlobal.js'
import { ESTADOS_MANTENIMIENTO, crearServicioMantenimiento, estadoMantenimiento } from '../services/mantenimientoEmpresaService.js'

// Versión en ejecución: la del paquete (VERSION.json) o, en desarrollo, la huella del código. El frontend recarga si cambia.
// Se resuelve como en iniciarProduccion: VERSION.json lo escribe el empaquetador al final, así que no es un archivo que el paquete deba copiar.
const rutaVersion = resolve(fileURLToPath(import.meta.url), '..', '..', '..', '..', 'VERSION.json')
const VERSION = existsSync(rutaVersion) ? JSON.parse(readFileSync(rutaVersion, 'utf8')).version : backendRuntime.codigo

// Estado para los operadores: sólo el de su empresa. No abre la base empresarial.
export const crearConsultarEstadoPropio = ({ db = prismaGlobal, ahora = () => new Date(), version = VERSION } = {}) => async (req, res, next) => {
  try {
    const empresa = req.auth.empresaId == null
      ? null
      : await db.sesEmpresa.findUnique({ where: { id: req.auth.empresaId }, select: { mantenimientoBloqueoDesde: true, mantenimientoListoEn: true } })
    const { estado, segundosRestantes } = empresa == null
      ? { estado: ESTADOS_MANTENIMIENTO.NINGUNO, segundosRestantes: null }
      : estadoMantenimiento(empresa, ahora())
    res.json({ ok: true, estado, segundosRestantes, version })
  } catch (error) {
    next(error)
  }
}

export const consultarEstadoPropio = crearConsultarEstadoPropio()

export const crearControladoresMantenimiento = ({ servicio = crearServicioMantenimiento() } = {}) => {
  const responder = (accion) => async (req, res, next) => {
    try {
      res.json({ ok: true, ...(await accion(req)) })
    } catch (error) {
      next(error)
    }
  }
  return {
    listarMantenimientos: responder(async () => ({ empresas: await servicio.listar() })),
    anunciarTodas: responder((req) => servicio.anunciarTodas(req.body ?? {})),
    anunciar: responder(async (req) => ({ empresa: await servicio.anunciar(req.params.empresaId, req.body ?? {}) })),
    confirmar: responder(async (req) => ({ empresa: await servicio.confirmar(req.params.empresaId) })),
    cancelar: responder(async (req) => ({ empresa: await servicio.cancelar(req.params.empresaId) })),
    habilitar: responder(async (req) => ({ empresa: await servicio.habilitar(req.params.empresaId) })),
  }
}

export const { listarMantenimientos, anunciarTodas, anunciar, confirmar, cancelar, habilitar } = crearControladoresMantenimiento()
