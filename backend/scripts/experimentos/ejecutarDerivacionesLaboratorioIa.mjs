// Experimento AISLADO: ejecución determinística de las derivaciones (contrato LABORATORIO_IA_INTEGRAL_3) de
// UNA ejecución guardada del Laboratorio IA. Sólo lectura: no llama a OpenAI, no usa base de datos ni red y
// no modifica el archivo de la ejecución (se comprueba su SHA-256 antes y después). Imprime un informe
// Markdown; con --salida lo escribe además en el archivo indicado (que no debe versionarse: contiene datos
// de una factura real).
//
//   node ejecutarDerivacionesLaboratorioIa.mjs <ejecucion.json> [--detalle 10,11] [--cruzar 10:11] [--salida informe.md]
//
// --detalle  renglones cuyas derivaciones se detallan operando por operando.
// --cruzar   par de renglones: ejecuta cada derivación de uno con las fuentes del otro (y viceversa).
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import {
  cruzarDerivacionesRenglones,
  ejecutarDerivacionesLaboratorioIa,
} from '../../src/domain/laboratorioIa/ejecutorDerivaciones.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const ruta = argumentos.find((item, indice) => !item.startsWith('--') && !argumentos[indice - 1]?.startsWith('--'))
if (ruta == null) {
  console.error('Uso: node ejecutarDerivacionesLaboratorioIa.mjs <ejecucion.json> [--detalle 10,11] [--cruzar 10:11] [--salida informe.md]')
  process.exit(2)
}
const detalle = (opcion('--detalle') ?? '').split(',').filter(Boolean).map(Number)
const cruces = argumentos.flatMap((item, indice) => (item === '--cruzar' ? [argumentos[indice + 1].split(':').map(Number)] : []))

const sha256 = (contenido) => createHash('sha256').update(contenido).digest('hex')
const original = await readFile(ruta)
const hashInicial = sha256(original)
const registro = JSON.parse(original.toString('utf8'))
const entrada = registro.entrada
const respuesta = registro.respuestaOriginal?.json
if (registro.validacion?.valida !== true || respuesta == null) throw new Error('La ejecución no tiene una respuesta válida')

const resultado = ejecutarDerivacionesLaboratorioIa({ entrada, respuesta })
if (resultado == null) throw new Error(`La respuesta usa el contrato ${respuesta.version}: no tiene derivaciones`)

const lineas = []
const escribir = (...texto) => lineas.push(...texto)
const celda = (valor) => String(valor ?? '—').replace(/\|/g, '\\|').replace(/\n/g, ' ')
const objetivo = (item) => item.clave.replace(/^renglón \d+: |^pie: /, '')
const operandosCortos = (item) => item.operandos.filter(({ usado }) => usado)
  .map((operando) => `${operando.identificador}=${operando.valorUsado ?? '?'} (${operando.procedencia ?? operando.error})`).join('; ')
const supuestosCortos = (item) => item.supuestos.map(({ en, identificador, procedencia }) => `${identificador}@${en.replace(/^renglón /, 'R')} ${procedencia}`).join('; ')
const diferencia = (item) => (item.comparacion?.diferencia == null ? '—' : `${item.comparacion.diferencia} (${item.comparacion.resultado})`)

const { documento } = registro
const comprobante = documento?.comprobante ?? {}
escribir(
  '# Ejecución determinística de derivaciones — Laboratorio IA',
  '',
  `- Ejecución: \`${registro.ejecucionId}\` · documento \`${documento?.id}\``,
  `- Comprobante: ${comprobante.categoria ?? ''} ${comprobante.letra ?? ''} ${String(comprobante.puntoVenta ?? '').padStart(4, '0')}-${String(comprobante.numero ?? '').padStart(8, '0')} · ${documento?.proveedorImpreso?.razonSocial ?? ''}`,
  `- Contrato \`${respuesta.version}\` · ejecutor \`${resultado.version}\` · sin OpenAI, en memoria`,
  `- Redondeo: ${resultado.redondeo}`,
  `- Tolerancia: ${resultado.tolerancia}`,
  '',
  '## Resumen',
  '',
  '| Evaluadas | Desde fuente | Con supuestos | No reproducibles | Con diferencia | Exactas | Precisión intermedia | Por redondeo |',
  '|---:|---:|---:|---:|---:|---:|---:|---:|',
  `| ${resultado.resumen.evaluadas} | ${resultado.resumen.REPRODUCIDO_DESDE_FUENTE} | ${resultado.resumen.REPRODUCIDO_CON_SUPUESTOS} | ${resultado.resumen.NO_REPRODUCIBLE} | ${resultado.resumen.DIFERENCIA} | ${resultado.resumen.exactas} | ${resultado.resumen.precisionIntermedia} | ${resultado.resumen.porRedondeo} |`,
  '',
  'Reproducir un valor no aprueba su reutilización: ver «Impedimentos para la reutilización automática».',
  '',
  '## Todas las derivaciones',
  '',
  '| Renglón | Valor | Fórmula | Declarado IA | Reconstruido | Diferencia | Estado | Operandos (valor usado y procedencia) | Dependencias | Supuestos |',
  '|---:|---|---|---:|---:|---|---|---|---|---|',
)
const todas = [
  ...resultado.renglones.flatMap(({ numeroLinea, derivaciones }) => derivaciones.map((item) => [numeroLinea, item])),
  ...resultado.pie.derivaciones.map((item) => ['pie', item]),
]
for (const [numeroLinea, item] of todas) {
  escribir(`| ${numeroLinea} | ${celda(objetivo(item))} | \`${celda(item.formula)}\` | ${celda(item.valorDeclarado)} | ${celda(item.valorReconstruido)} | ${celda(diferencia(item))} | ${item.estado}${item.errores.length ? `: ${celda(item.errores.map(({ mensaje }) => mensaje).join('; '))}` : ''} | ${celda(operandosCortos(item))} | ${celda(item.dependencias.map(({ clave }) => clave.replace(/^renglón /, 'R')).join('; ') || '—')} | ${celda(supuestosCortos(item) || '—')} |`)
}

for (const numeroLinea of detalle) {
  const renglon = resultado.renglones.find((item) => item.numeroLinea === numeroLinea)
  if (renglon == null) continue
  const documental = entrada.observadoEnDocumento.renglones.find((item) => item.numeroLinea === numeroLinea)
  escribir('', `## Detalle del renglón ${numeroLinea}`, '', `Descripción impresa: «${documental?.descripcionImpresa ?? '—'}» · cantidad impresa ${documental?.cantidadImpresa ?? '—'}`, '')
  for (const item of renglon.derivaciones) {
    escribir(
      `### ${objetivo(item)} — ${item.estado}`,
      '',
      `\`${item.formula}\` → reconstruido **${item.valorReconstruido ?? '—'}**, declarado ${item.valorDeclarado ?? '—'}, diferencia ${diferencia(item)}. Reutilización propuesta por la IA: ${item.reutilizacionPropuesta}.`,
      '',
      '| Operando | Origen declarado | Magnitud | Valor usado | Procedencia | Fuente | Declarado por la IA |',
      '|---|---|---|---:|---|---|---:|',
      ...item.operandos.filter(({ usado }) => usado).map((operando) => `| ${operando.identificador} | ${operando.origen} | ${operando.magnitud} | ${celda(operando.valorUsado)} | ${operando.procedencia ?? operando.error} | ${celda(operando.fuente)}${operando.nota ? ` — ${celda(operando.nota)}` : ''} | ${celda(operando.valorDeclaradoIa)}${operando.coincideConIa === false ? ' (difiere)' : ''} |`),
      '',
    )
    if (item.condicionesNoEstructurales.length > 0) {
      escribir(...item.condicionesNoEstructurales.map(({ tipo, descripcion }) => `- Condición ${tipo}: ${descripcion}`), '')
    }
  }
}

for (const [a, b] of cruces) {
  const cruzadas = cruzarDerivacionesRenglones({ entrada, respuesta, numeroLineaA: a, numeroLineaB: b }) ?? []
  escribir(
    '',
    `## Prueba cruzada: renglones ${a} y ${b}`,
    '',
    'Cada derivación de un renglón se ejecuta con las referencias trasladadas al otro: la misma fórmula y los mismos identificadores, con los valores leídos de las fuentes del renglón de destino.',
    '',
    '| Valor | Fórmula de | Ejecutada en | Fórmula | Declarado en destino | Reconstruido | Diferencia | Estado |',
    '|---|---:|---:|---|---:|---:|---|---|',
    ...cruzadas.map((item) => `| ${celda(objetivo(item))} | ${item.desde} | ${item.hacia} | \`${celda(item.formula)}\` | ${celda(item.valorDeclarado)} | ${celda(item.valorReconstruido)} | ${celda(diferencia(item))} | ${item.estado}${item.errores.length ? `: ${celda(item.errores.map(({ mensaje }) => mensaje).join('; '))}` : ''} |`),
  )
}

// Impedimentos para la reutilización automática (independientes de que el valor se reproduzca).
const derivaciones = todas.map(([, item]) => item)
const contarPor = (valores) => [...valores.reduce((mapa, valor) => mapa.set(valor, (mapa.get(valor) ?? 0) + 1), new Map())]
const supuestosPropios = derivaciones.flatMap((item) => item.supuestos.filter(({ en }) => en === item.clave))
escribir(
  '',
  '## Impedimentos para la reutilización automática',
  '',
  `- Reutilización propuesta por la IA (hipótesis): ${contarPor(derivaciones.map((item) => item.reutilizacionPropuesta)).map(([valor, cantidad]) => `${valor} ${cantidad}`).join(', ')}.`,
  `- Derivaciones con condiciones semánticas o supuestos declarados: ${derivaciones.filter((item) => item.condicionesNoEstructurales.length > 0).length}; las condiciones (incluso las estructurales) son texto libre y SES no puede evaluarlas en otra factura.`,
  `- Operandos que sólo afirma la IA: ${contarPor(supuestosPropios.map(({ procedencia }) => procedencia)).map(([valor, cantidad]) => `${valor} ${cantidad}`).join(', ') || 'ninguno'}.`,
  `- Derivaciones que heredan algún supuesto por sus dependencias: ${derivaciones.filter((item) => item.supuestos.some(({ en }) => en !== item.clave)).length}.`,
  '',
  '| Valor | Condición | Descripción |',
  '|---|---|---|',
  ...derivaciones.flatMap((item) => item.condicionesNoEstructurales.map(({ tipo, descripcion }) => `| ${celda(item.clave)} | ${tipo} | ${celda(descripcion)} |`)),
)

const hashFinal = sha256(await readFile(ruta))
if (hashFinal !== hashInicial) throw new Error('El archivo de la ejecución cambió durante el experimento')
escribir('', `Archivo de la ejecución sin cambios: SHA-256 \`${hashInicial}\` antes y después.`)

const informe = `${lineas.join('\n')}\n`
const salida = opcion('--salida')
// El informe nunca se escribe sobre la ejecución leída.
if (salida != null && path.resolve(salida) === path.resolve(ruta)) throw new Error('--salida no puede ser el archivo de la ejecución')
if (salida != null) await writeFile(salida, informe)
process.stdout.write(informe)
