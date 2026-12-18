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

const interrumpida = (operacion) => (operacion.tipo === 'distribucion'
  ? `La operación se interrumpió en «${operacion.paso}». Revisar el estado de las empresas y del mantenimiento antes de repetir.`
  : `La instalación se interrumpió en «${operacion.paso}». Revisar la instancia ${operacion.instancia ?? 'PILOTO'}; versión anterior: ${operacion.anterior ?? 'sin cambios'}.${operacion.respaldo ? ` Copia previa de .env: ${operacion.respaldo}.` : ''}`)

export const crearControl = ({ directorioEstado, registrar = console.log }) => {
  const archivo = join(directorioEstado, 'operacion.json')
  let enCurso = false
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

  const nombre = () => (operacion.tipo === 'distribucion' ? 'distribución' : 'instalación')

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
      if (enCurso) throw new ErrorOperacion('Ya hay una operación en curso: esperar a que termine.')
      operacion = { id: randomUUID(), estado: 'EN_CURSO', ...datos, paso: null, pasos: [], mensaje: null, inicio: new Date().toISOString(), fin: null }
      guardar()
      enCurso = true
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
        .finally(() => { enCurso = false })
      return iniciada
    },
    terminada: Promise.resolve(),
  }
  return control
}
