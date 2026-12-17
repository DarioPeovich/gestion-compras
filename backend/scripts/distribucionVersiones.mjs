import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

import prismaGlobal from '../src/config/prismaGlobal.js'
import * as distribucion from '../src/services/distribucionVersionesService.js'

// Distribución de una versión comercial (documento 10, sección 20.9, 4B):
//
//   node --env-file=<configuración> scripts/distribucionVersiones.mjs <acción> [opciones] [--execute]
//
//   estado                                    instancias, piloto, aprobación y empresas
//   registrar [--instancia <A|B>]             guarda la versión que cada instancia está ejecutando
//   piloto --empresa <id>                     elige la empresa piloto
//   aprobar --version <versión>               autoriza distribuir esa versión exacta (con la imagen de la versión PILOTO)
//   suspender                                 retira la aprobación: no entran más empresas a PILOTO
//   distribuir --empresa <id>... | --todas    actualiza de a una las confirmadas en mantenimiento (con la imagen de la versión PILOTO)
//   promover                                  PILOTO pasa a ESTABLE (con la imagen de la versión PILOTO)
//
// Sin --execute sólo comprueba e informa. Requiere SES_GLOBAL_DATABASE_URL y SES_INSTANCIA_A_URL / SES_INSTANCIA_B_URL; distribuir, además, lo
// mismo que trasladarEmpresa.mjs.
const [accion, ...argumentos] = process.argv.slice(2)
const OPCIONES = {
  estado: [], registrar: ['--instancia'], piloto: ['--empresa'], aprobar: ['--version'], suspender: [], distribuir: ['--empresa', '--todas'], promover: [],
}

let codigoSalida = 0
try {
  if (!Object.hasOwn(OPCIONES, accion ?? '')) throw new distribucion.ErrorDistribucion(`Acción no válida. Usar: ${Object.keys(OPCIONES).join(', ')}.`)
  const valores = {}
  let ejecutar = false
  let todas = false
  for (let i = 0; i < argumentos.length; i += 1) {
    const a = argumentos[i]
    if (a === '--execute') ejecutar = true
    else if (a === '--todas' && OPCIONES[accion].includes(a)) todas = true
    else if (OPCIONES[accion].includes(a) && argumentos[i + 1] !== undefined && !argumentos[i + 1].startsWith('--')) (valores[a.slice(2)] ??= []).push(argumentos[++i])
    else throw new distribucion.ErrorDistribucion(`Argumento no válido o sin valor: ${a}`)
  }
  const rutaBackend = resolve(fileURLToPath(import.meta.url), '..', '..')
  const operaciones = {
    estado: () => distribucion.consultarDistribucion(),
    registrar: () => distribucion.registrarVersiones({ instanciaId: valores.instancia?.[0], ejecutar }),
    piloto: () => distribucion.seleccionarPiloto({ empresaId: valores.empresa?.[0], ejecutar }),
    aprobar: () => distribucion.aprobarVersion({ version: valores.version?.[0], ejecutar }, { rutaBackend }),
    suspender: () => distribucion.suspenderDistribucion({ ejecutar }),
    distribuir: () => distribucion.distribuir({ empresaIds: valores.empresa ?? [], todas, ejecutar }, { rutaBackend }),
    promover: () => distribucion.promover({ ejecutar }, { rutaBackend }),
  }
  const informe = await operaciones[accion]()
  console.log(JSON.stringify(informe, null, 2))
  if (informe.estado === 'INTERRUMPIDA') codigoSalida = 1
} catch (error) {
  codigoSalida = 1
  console.error(error instanceof distribucion.ErrorDistribucion ? error.message : error)
} finally {
  await prismaGlobal.$disconnect()
}
// Sin process.exit(): en Windows aborta Node si queda una conexión de fetch cerrándose.
process.exitCode = codigoSalida
