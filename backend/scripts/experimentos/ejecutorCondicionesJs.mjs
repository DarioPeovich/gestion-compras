// Laboratorio IA — ejecutor EXPERIMENTAL de condiciones JavaScript (experimento INTEGRAL_4). Corre en un proceso hijo,
// separado del backend: lo lanza condicionesJsLaboratorioIa.js con spawnSync, sin variables de entorno heredadas.
//
// Entrada (stdin, JSON): { limiteMs, casos: [{ clave, expresion, datos: { identificador: valor } }] }.
// Salida (stdout, JSON): [{ clave, estado: 'VERDADERA' | 'FALSA' | 'ERROR', error? }].
//
// Cada expresión se evalúa en un contexto vm nuevo cuyos únicos valores propios son sus datos, sin generación de código
// (eval y Function lanzan error) y con un límite de tiempo. Debe ser una única expresión: se envuelve entre paréntesis,
// de modo que una sentencia es un error de sintaxis. El resultado debe ser booleano.
//
// node:vm NO es un mecanismo de seguridad: este ejecutor es sólo para la computadora de desarrollo, con datos de prueba
// y fuera del circuito operativo (decisión explícita del experimento).
import vm from 'node:vm'

const leerEntrada = async () => {
  const partes = []
  for await (const parte of process.stdin) partes.push(parte)
  return JSON.parse(Buffer.concat(partes).toString('utf8'))
}

const { limiteMs, casos } = await leerEntrada()
const resultados = casos.map(({ clave, expresion, datos }) => {
  try {
    const script = new vm.Script(`'use strict';\n(${expresion}\n)`, { filename: 'condicion.js' })
    const contexto = vm.createContext(Object.assign(Object.create(null), datos), { codeGeneration: { strings: false, wasm: false } })
    const valor = script.runInContext(contexto, { timeout: limiteMs })
    return typeof valor === 'boolean'
      ? { clave, estado: valor ? 'VERDADERA' : 'FALSA' }
      : { clave, estado: 'ERROR', error: `NO_BOOLEANO: la expresión devolvió ${valor === null ? 'null' : typeof valor}` }
  } catch (error) {
    const tiempo = error?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT'
    return { clave, estado: 'ERROR', error: tiempo ? `TIEMPO_AGOTADO: más de ${limiteMs} ms` : `${error?.name ?? 'Error'}: ${error?.message ?? String(error)}` }
  }
})
process.stdout.write(JSON.stringify(resultados))
