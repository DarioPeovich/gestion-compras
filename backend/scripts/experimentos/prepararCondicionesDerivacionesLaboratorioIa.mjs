// Experimento AISLADO: prepara INTEGRAL_3 para condiciones ejecutables. Lee una ejecución guardada del laboratorio (sólo
// lectura), extrae el catálogo de derivaciones con identificadores estables y huella, arma la entrada que recibiría una
// futura consulta a la IA y comprueba que el adaptador ejecuta literalmente cada fórmula original. NO consulta a OpenAI
// y no modifica la ejecución guardada (se comprueba su SHA-256 al terminar).
//
//   node prepararCondicionesDerivacionesLaboratorioIa.mjs --ejecucion <ejecucion.json> [--salida-catalogo <catalogo.json>] [--salida-entrada <entrada.json>]
//
// Las salidas contienen datos de una factura real: no se versionan. No se sobrescribe ningún archivo.
import { access, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { ejecutarDerivacionesLaboratorioIa, trasladarDerivacion } from '../../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import { claveEquivalencia, evaluarAmbito, prepararCondiciones } from './adaptadorCondicionesDerivaciones.js'
import { extraerCatalogoDerivaciones, sha256, verificarCatalogo, verificarCatalogoContraRespuesta } from './catalogoDerivacionesIntegral3.js'
import { condicionesFixtureTecnico, construirEntradaCondiciones } from './contratoCondicionesDerivaciones.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const rutaEjecucion = opcion('--ejecucion')
const salidaCatalogo = opcion('--salida-catalogo')
const salidaEntrada = opcion('--salida-entrada')
if (rutaEjecucion == null) {
  console.error('Uso: node prepararCondicionesDerivacionesLaboratorioIa.mjs --ejecucion <ejecucion.json> [--salida-catalogo <catalogo.json>] [--salida-entrada <entrada.json>]')
  process.exit(2)
}
const existe = async (ruta) => access(ruta).then(() => true, () => false)
for (const salida of [salidaCatalogo, salidaEntrada].filter(Boolean)) {
  if (path.resolve(salida) === path.resolve(rutaEjecucion)) throw new Error('Una salida no puede ser la ejecución de origen')
  if (await existe(salida)) throw new Error(`${salida} ya existe: no se sobrescribe`)
}

const bytes = await readFile(rutaEjecucion)
const hashOrigen = sha256(bytes)
const registro = JSON.parse(bytes.toString('utf8'))
const respuesta = registro.respuestaOriginal?.json
const entrada = registro.entrada

const extraido = extraerCatalogoDerivaciones(respuesta)
if (!extraido.valido) {
  console.error(`No se pudo extraer el catálogo:\n- ${extraido.errores.join('\n- ')}`)
  process.exit(1)
}
const { catalogo } = extraido
const integridad = verificarCatalogo(catalogo, { huellaEsperada: catalogo.huella })
const contraRespuesta = verificarCatalogoContraRespuesta(catalogo, respuesta)

// Resumen del catálogo.
const contar = (valores) => valores.reduce((acumulado, valor) => ({ ...acumulado, [valor]: (acumulado[valor] ?? 0) + 1 }), {})
const porDestino = new Map()
for (const { destino, derivacion, objetivo } of catalogo.derivaciones) {
  const actual = porDestino.get(destino) ?? { derivaciones: 0, formulas: new Set(), alternativas: new Set() }
  actual.derivaciones += 1
  actual.formulas.add(derivacion.formula ?? '(sin fórmula)')
  // Alternativas estructuralmente distintas: cada derivación trasladada a un mismo renglón de comparación.
  actual.alternativas.add(claveEquivalencia(objetivo.numeroLinea == null ? derivacion : trasladarDerivacion(derivacion, { desde: objetivo.numeroLinea, hacia: 0 })))
  porDestino.set(destino, actual)
}
const operandos = catalogo.derivaciones.flatMap(({ derivacion }) => derivacion.operandos)

// Ejecución literal: cada fórmula original, en su propio renglón, con una condición técnica verdadera. Se compara con el
// valor que reconstruye el ejecutor existente (que además lo compara con el declarado por la IA).
const referencia = ejecutarDerivacionesLaboratorioIa({ entrada, respuesta })
const reconstruidoPorClave = new Map([...referencia.renglones.flatMap(({ derivaciones }) => derivaciones), ...referencia.pie.derivaciones].map((item) => [item.clave, item]))
const preparado = prepararCondiciones({ catalogo, respuesta: condicionesFixtureTecnico(catalogo), autoria: 'FIXTURE_TECNICO', vinculo: { respuestaOriginal: respuesta } })
const lineas = [...new Set(catalogo.derivaciones.map(({ objetivo }) => objetivo.numeroLinea).filter((linea) => linea != null))]
const evaluaciones = [
  ...lineas.map((numeroLinea) => evaluarAmbito({ preparado, entrada, ambito: { numeroLinea }, candidatas: ({ objetivo }) => objetivo.numeroLinea === numeroLinea })),
  evaluarAmbito({ preparado, entrada, ambito: { pie: true } }),
]
const diferencias = []
let comparadas = 0
for (const evaluacion of evaluaciones) {
  for (const destino of evaluacion.destinos) {
    const entradaCatalogo = catalogo.derivaciones.find(({ id }) => id === destino.derivacionId)
    const esperado = reconstruidoPorClave.get(`renglón ${entradaCatalogo?.objetivo.numeroLinea}: ${entradaCatalogo?.objetivo.componente === 'descuento' ? `descuento ${entradaCatalogo.objetivo.ordenDescuento}` : entradaCatalogo?.objetivo.componente}`)
      ?? reconstruidoPorClave.get(`pie: ${entradaCatalogo?.objetivo.claveConcepto}`)
    comparadas += 1
    if (destino.estado !== 'APLICADA' || esperado?.valorReconstruido !== destino.valor) {
      diferencias.push(`${destino.derivacionId ?? destino.destino}: adaptador ${destino.estado} ${destino.valor ?? ''} ${destino.motivo ?? ''} · ejecutor ${esperado?.estado} ${esperado?.valorReconstruido ?? ''}`.trim())
    }
  }
}

console.log('# Preparación de INTEGRAL_3 para condiciones ejecutables\n')
console.log(`- Ejecución: ${path.basename(rutaEjecucion)} (SHA-256 ${hashOrigen})`)
console.log(`- Respuesta: ${catalogo.versionRespuesta} · derivaciones: ${catalogo.total} (renglones ${catalogo.derivaciones.filter(({ objetivo }) => objetivo.claveConcepto == null).length}, pie ${catalogo.derivaciones.filter(({ objetivo }) => objetivo.claveConcepto != null).length})`)
console.log(`- Huella del catálogo: ${catalogo.huella}`)
console.log(`- Integridad del catálogo: ${integridad.integro ? 'íntegro' : integridad.errores.join('; ')} · contra la respuesta: ${contraRespuesta.integro ? 'coincide' : contraRespuesta.errores.join('; ')}`)
console.log(`- Tipos: ${JSON.stringify(contar(catalogo.derivaciones.map(({ derivacion }) => derivacion.tipo)))}`)
console.log(`- Orígenes de operandos: ${JSON.stringify(contar(operandos.map(({ origen }) => origen)))}`)
console.log(`- Condiciones en lenguaje natural: ${JSON.stringify(contar(catalogo.derivaciones.flatMap(({ derivacion }) => derivacion.condiciones.map(({ tipo }) => tipo))))}`)
console.log('\n## Destinos (derivaciones · fórmulas distintas · alternativas estructuralmente distintas)\n')
for (const [destino, { derivaciones, formulas, alternativas }] of porDestino) console.log(`- ${destino}: ${derivaciones} · ${formulas.size} · ${alternativas.size}`)
console.log('\n## Ejecución literal (condición técnica verdadera, cada derivación en su renglón)\n')
console.log(`- Comparadas con el ejecutor existente: ${comparadas} · con diferencia: ${diferencias.length}`)
console.log(`- Ejecutor existente: ${JSON.stringify(referencia.resumen)}`)
for (const diferencia of diferencias) console.log(`  - ${diferencia}`)

if (salidaCatalogo) await writeFile(salidaCatalogo, JSON.stringify(catalogo, null, 2), { flag: 'wx' })
if (salidaEntrada) await writeFile(salidaEntrada, JSON.stringify(construirEntradaCondiciones(catalogo), null, 2), { flag: 'wx' })
if (sha256(await readFile(rutaEjecucion)) !== hashOrigen) throw new Error('La ejecución de origen cambió durante la preparación')
console.log(`\nLa ejecución de origen no cambió (SHA-256 ${hashOrigen}).`)
if (!integridad.integro || !contraRespuesta.integro || diferencias.length > 0) process.exitCode = 1
