import 'dotenv/config'

import { spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { backendRuntime } from '../src/config/backendRuntime.js'

const backendRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const statusUrl = `http://localhost:${backendRuntime.puerto}/api/status`
const runtimeDir = resolve(backendRoot, '.local')
const lockPath = resolve(runtimeDir, 'backend-dev.lock')

mkdirSync(runtimeDir, { recursive: true })

const procesoActivo = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const adquirirLock = () => {
  for (let intento = 0; intento < 2; intento += 1) {
    try {
      const descriptor = openSync(lockPath, 'wx')
      writeFileSync(descriptor, String(process.pid))
      closeSync(descriptor)
      return
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
      const pidAnterior = Number.parseInt(readFileSync(lockPath, 'utf8'), 10)
      if (procesoActivo(pidAnterior)) {
        throw new Error(`Ya existe un administrador del backend para este workspace (PID ${pidAnterior}). Usá esa terminal.`)
      }
      unlinkSync(lockPath)
    }
  }
  throw new Error('No se pudo adquirir el lock del backend de desarrollo.')
}

const liberarLock = () => {
  try {
    const propietario = Number.parseInt(readFileSync(lockPath, 'utf8'), 10)
    if (propietario === process.pid) unlinkSync(lockPath)
  } catch {
    // El lock ya fue liberado o nunca llegó a adquirirse.
  }
}

adquirirLock()
process.once('exit', liberarLock)

const esperarPuertoLibre = async () => {
  for (let intento = 0; intento < 30; intento += 1) {
    try {
      await fetch(statusUrl, { cache: 'no-store', signal: AbortSignal.timeout(300) })
    } catch {
      return
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 100))
  }
  throw new Error(`El backend anterior no liberó el puerto ${backendRuntime.puerto}.`)
}

const detenerInstanciaAnterior = async () => {
  let respuesta
  try {
    respuesta = await fetch(statusUrl, { cache: 'no-store', signal: AbortSignal.timeout(1000) })
  } catch {
    return
  }
  const estado = await respuesta.json().catch(() => null)
  if (estado?.servicio !== 'SES Compras API' || estado.runtime?.workspace !== backendRuntime.workspace) {
    throw new Error(`El puerto ${backendRuntime.puerto} está ocupado por un proceso que no pertenece a este workspace; no se detuvo.`)
  }
  if (!Number.isInteger(estado.runtime.pid) || estado.runtime.pid <= 0) {
    throw new Error(`La instancia de :${backendRuntime.puerto} no publicó un PID válido; no se detuvo.`)
  }
  console.log(`[backend:dev] Reemplazando PID ${estado.runtime.pid} · código ${estado.runtime.codigo}`)
  process.kill(estado.runtime.pid, 'SIGTERM')
  await esperarPuertoLibre()
}

await detenerInstanciaAnterior()

const nodemon = resolve(backendRoot, 'node_modules', 'nodemon', 'bin', 'nodemon.js')
const hijo = spawn(process.execPath, [nodemon, 'index.js'], {
  cwd: backendRoot,
  env: { ...process.env, PORT: String(backendRuntime.puerto) },
  stdio: 'inherit',
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => hijo.kill(signal))
}

hijo.once('exit', (codigo, signal) => {
  if (signal != null) process.kill(process.pid, signal)
  else process.exit(codigo ?? 0)
})
