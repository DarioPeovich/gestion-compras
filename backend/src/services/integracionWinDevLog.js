import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { directorioLogs } from '../config/integracionLogConfig.js'

// Log persistente de la integración con WinDev, un archivo por empresa y por mes (rotación mensual):
//
//   <SES_LOG_DIR>/integracion-windev/<empresaId>/<AAAA-MM>.jsonl     una línea JSON por evento
//
// Aislamiento: la carpeta sale EXCLUSIVAMENTE del empresaId del contexto autenticado y sólo se admite un UUID; sin él no se escribe en ninguna.
// Sólo agrega: los registros sobreviven a los reinicios. No borra nada (la retención es una decisión operativa).
// `registrar` nunca lanza: un fallo del log no puede alterar el resultado de una registración ni de la integración.
// La escritura es síncrona para que un incidente quede en disco antes de responder; son pocas líneas y sólo ante fallos o reconciliaciones.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CLAVE_SENSIBLE = /pass(word|wd)?$|^pwd$|clave$|contrase|secret|token|authorization|cookie|credencial|api[-_]?key|databaseurl/i
const EXCLUIDO = '[excluido]'
const MAXIMO_TEXTO = 65536

const limpiarTexto = (texto) => String(texto)
  .replace(/(\/\/)[^/\s:@"']+:[^/\s@"']+@/g, `$1${EXCLUIDO}@`)
  .replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, `$1 ${EXCLUIDO}`)
  .replace(/((?:password|passwd|pwd|token|secret|api[-_]?key|authorization|contrase(?:ñ|n)a)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&"'<}]+)/gi, `$1${EXCLUIDO}`)
  .slice(0, MAXIMO_TEXTO)

export const sanear = (valor, profundidad = 0) => {
  if (typeof valor === 'string') return limpiarTexto(valor)
  if (typeof valor === 'bigint') return String(valor)
  if (valor === null || typeof valor !== 'object') return valor
  if (typeof valor.toJSON === 'function') return sanear(valor.toJSON(), profundidad)
  if (profundidad >= 12) return '[recortado]'
  if (Array.isArray(valor)) return valor.map((item) => sanear(item, profundidad + 1))
  return Object.fromEntries(Object.entries(valor).map(([clave, item]) => (
    [clave, CLAVE_SENSIBLE.test(clave) ? EXCLUIDO : sanear(item, profundidad + 1)]
  )))
}

// El cuerpo recibido se guarda como objeto cuando es JSON (así se excluyen campos sensibles por nombre) y como texto en caso contrario.
export const cuerpoRegistrable = (texto) => {
  if (typeof texto !== 'string') return texto ?? null
  try { return sanear(JSON.parse(texto)) } catch { return limpiarTexto(texto) }
}

const sanearDiagnostico = (diagnostico) => {
  if (diagnostico == null) return null
  const conCuerpo = (intento) => (intento == null ? intento : { ...sanear(intento), ...('cuerpo' in intento ? { cuerpo: cuerpoRegistrable(intento.cuerpo) } : {}) })
  return {
    ...(diagnostico.envio === undefined ? {} : { envio: conCuerpo(diagnostico.envio) }),
    consultas: (diagnostico.consultas ?? []).map(conCuerpo),
  }
}

export const describirErrorRegistrable = (error) => (error == null ? null : sanear({
  nombre: error.name ?? null,
  codigo: error.code ?? error.cause?.code ?? null,
  mensaje: String(error.message ?? error),
}))

const mesDe = (fecha) => `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`

export const crearRegistroIntegracionWinDev = ({
  obtenerDirectorio = directorioLogs,
  ahora = () => new Date(),
  escribir = appendFileSync,
  crearCarpeta = mkdirSync,
  consola = console,
} = {}) => ({
  registrar: ({ empresa, evento, critico = false, diagnostico, ...datos } = {}) => {
    const resumen = {
      evento,
      empresaId: empresa?.empresaId ?? null,
      comprobanteId: datos.comprobante?.id ?? null,
      operacionId: datos.operacionId ?? null,
    }
    const avisar = (texto) => { try { (critico ? consola.error : consola.warn).call(consola, texto) } catch { /* la consola tampoco altera el resultado */ } }
    try {
      avisar(`[windev-integracion] ${JSON.stringify(resumen)}`)
      const empresaId = String(empresa?.empresaId ?? '')
      if (!UUID.test(empresaId)) throw new Error('empresaId no válido: no se escribe en ninguna carpeta')
      const fecha = ahora()
      const carpeta = join(obtenerDirectorio(), 'integracion-windev', empresaId.toLowerCase())
      const archivo = join(carpeta, `${mesDe(fecha)}.jsonl`)
      const linea = JSON.stringify({
        fecha: fecha.toISOString(),
        evento,
        critico,
        empresa: { empresaId, razonSocial: empresa.razonSocial ?? null, postgresDatabase: empresa.postgresDatabase ?? null },
        ...sanear(datos),
        ...(diagnostico === undefined ? {} : { diagnostico: sanearDiagnostico(diagnostico) }),
      })
      crearCarpeta(carpeta, { recursive: true })
      escribir(archivo, `${linea}\n`, { encoding: 'utf8' })
      return { guardado: true, archivo }
    } catch (error) {
      avisar(`[windev-integracion] no se pudo guardar el log persistente (${error?.code ?? error?.message ?? 'error'}) ${JSON.stringify(resumen)}`)
      return { guardado: false, archivo: null }
    }
  },
})

export const registroIntegracionWinDev = crearRegistroIntegracionWinDev()
