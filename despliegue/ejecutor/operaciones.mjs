// Lo común a las operaciones que modifican algo (documento 10, secciones 21.4 y 21.5): una sola a la vez, con su estado guardado en disco, y
// Docker Compose sobre el proyecto de SES.
import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export class ErrorOperacion extends Error {
  constructor(mensaje, status = 409) {
    super(mensaje)
    this.status = status
  }
}

export const lineaDe = (nombre) => new RegExp(`^[ \\t]*${nombre}[ \\t]*=(.*)$`, 'gm')

export const leerVariable = (archivoEnv, nombre) => {
  const lineas = [...readFileSync(archivoEnv, 'utf8').matchAll(lineaDe(nombre))]
  // Con dos definiciones no se sabe cuál corrige Compose: se rechaza antes de tocar nada.
  if (lineas.length > 1) throw new ErrorOperacion(`.env define ${nombre} más de una vez: dejar una sola línea.`)
  return lineas[0]?.[1].trim().replace(/^(['"])(.*)\1$/, '$2') ?? ''
}

export const crearCompose = ({ cli, archivoEnv }) => {
  const directorio = dirname(archivoEnv)
  return (argumentos, variables, opciones) => cli(['compose', '--project-directory', directorio, '-f', join(directorio, 'compose.yaml'), ...argumentos], variables, opciones)
}

// El script de distribución corre en el servicio «mantenimiento», con la imagen que se le indique.
export const argumentosDistribucion = (argumentos) => ['run', '--rm', '--no-deps', '-T', 'mantenimiento', 'node', 'scripts/distribucionVersiones.mjs', ...argumentos]

const interrumpida = (operacion) => (operacion.tipo === 'respaldo'
  ? `El respaldo se interrumpió en «${operacion.paso}». Revisar la carpeta de respaldos (puede haber un archivo incompleto sin manifiesto): los usuarios no se ven afectados.`
  : operacion.tipo === 'restauracion'
  ? `La restauración se interrumpió en «${operacion.paso}». Revisar el estado de la empresa y de sus bases en el servidor antes de repetir: puede haber una base temporal «_nueva_» sin eliminar o, si el intercambio ya se hizo, la anterior conservada como «_previa_». La empresa no se habilita sola: confirmar el mantenimiento y habilitarla desde SES Central.`
  : operacion.tipo === 'distribucion'
  ? `La operación se interrumpió en «${operacion.paso}». Revisar el estado de las empresas y del mantenimiento antes de repetir.`
  : `La instalación se interrumpió en «${operacion.paso}». Revisar la instancia ${operacion.instancia ?? 'PILOTO'}; versión anterior: ${operacion.anterior ?? 'sin cambios'}.${operacion.respaldo ? ` Copia previa de .env: ${operacion.respaldo}.` : ''}`)

// Con `bloqueo` compartido, dos controles (cada uno con su archivo de última operación) no se superponen: los respaldos (6D.1) guardan la suya aparte
// para no ocultar la instalación o la distribución que el asistente de actualización usa para reconocer la versión nueva.
export const crearControl = ({ directorioEstado, registrar = console.log, nombreArchivo = 'operacion.json', bloqueo = { enCurso: false } }) => {
  const archivo = join(directorioEstado, nombreArchivo)
  let operacion = null

  const guardar = () => {
    writeFileSync(`${archivo}.tmp`, JSON.stringify(operacion), { mode: 0o600 })
    renameSync(`${archivo}.tmp`, archivo)
  }
  try {
    operacion = JSON.parse(readFileSync(archivo, 'utf8'))
  } catch {
    operacion = null
  }
  // El ejecutor se detuvo a mitad de una operación: se informa; no se reintenta ni se actúa solo.
  if (operacion?.estado === 'EN_CURSO') {
    Object.assign(operacion, { estado: 'REQUIERE_INTERVENCION', fin: new Date().toISOString(), mensaje: interrumpida(operacion) })
    guardar()
  }

  const NOMBRES = { distribucion: 'distribución', respaldo: 'respaldo', restauracion: 'restauración' }
  const nombre = () => NOMBRES[operacion.tipo] ?? 'instalación'

  const control = {
    consultar: () => operacion,
    guardar,
    paso(texto) {
      operacion.paso = texto
      operacion.pasos.push({ texto, en: new Date().toISOString() })
      registrar(`[${nombre()} ${operacion.id}] ${texto}`)
      guardar()
    },
    // Responde enseguida: la tarea sigue en el servidor aunque se corte el navegador.
    iniciar(datos, tarea) {
      if (bloqueo.enCurso) throw new ErrorOperacion('Ya hay una operación en curso: esperar a que termine.')
      operacion = { id: randomUUID(), estado: 'EN_CURSO', ...datos, paso: null, pasos: [], mensaje: null, inicio: new Date().toISOString(), fin: null }
      guardar()
      bloqueo.enCurso = true
      const iniciada = structuredClone(operacion)
      const actual = operacion
      control.terminada = tarea(actual)
        .catch((error) => Object.assign(actual, { estado: 'REQUIERE_INTERVENCION', mensaje: `Error inesperado: ${error.message}` }))
        .then(() => {
          actual.fin = new Date().toISOString()
          registrar(`[${nombre()} ${actual.id}] ${actual.estado}: ${actual.mensaje}`)
          guardar()
        })
        .catch((error) => registrar(`[${nombre()} ${actual.id}] no se pudo guardar el resultado: ${error.message}`))
        .finally(() => { bloqueo.enCurso = false })
      return iniciada
    },
    terminada: Promise.resolve(),
  }
  return control
}
