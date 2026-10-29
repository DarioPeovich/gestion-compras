// Laboratorio IA — INTEGRAL_5: prepara, SIN consultar a la IA, la entrada, el prompt y el contrato del experimento a partir
// de INTEGRAL_4 y de las presentaciones que el operador confirmó. Hace sólo comprobaciones locales y escribe la solicitud
// revisable (el PDF reemplazado por su huella) con su huella; no abre conexiones, no lee la base de datos y no modifica la
// ejecución original, la evidencia de INTEGRAL_4 ni el JSON de confirmaciones.
//
//   node prepararIntegral5LaboratorioIa.mjs --ejecucion <ejecucion.json> --solicitud-integral4 <solicitud-integral-4-1.json> \
//        --respuesta-integral4 <respuesta-integral-4-1.json> --matching <matching-presentaciones.json> --salida <directorio-nuevo>
//
// La respuesta de INTEGRAL_4 sólo se lee para comprobar que ninguna de sus salidas llegó a lo que recibe la IA.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { sha256 } from './catalogoDerivacionesIntegral3.js'
import { INSTRUCCIONES_INTEGRAL_5, RESPONSABILIDADES_INTEGRAL_5, VERSION_ENTRADA_INTEGRAL_5, VERSION_INSTRUCCIONES_INTEGRAL_5, VERSION_RESPUESTA_INTEGRAL_5 } from './contratoIntegral5LaboratorioIa.js'
import { esRutaFueraDelRepositorio } from './preparacionIntegral5.js'
import { verificarPreparacionIntegral5 } from './verificacionPreparacionIntegral5.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const [rutaEjecucion, rutaSolicitud4, rutaRespuesta4, rutaMatching, salida] =
  ['--ejecucion', '--solicitud-integral4', '--respuesta-integral4', '--matching', '--salida'].map(opcion)
if ([rutaEjecucion, rutaSolicitud4, rutaRespuesta4, rutaMatching, salida].some((valor) => valor == null)) {
  console.error('Uso: node prepararIntegral5LaboratorioIa.mjs --ejecucion <json> --solicitud-integral4 <json> --respuesta-integral4 <json> --matching <json> --salida <directorio nuevo>')
  process.exit(2)
}
const repositorio = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
if (!esRutaFueraDelRepositorio(salida, repositorio)) throw new Error('La salida debe estar fuera del repositorio')

// Las mismas comprobaciones que repite la consulta antes de llamar (verificacionPreparacionIntegral5.js).
const verificado = await verificarPreparacionIntegral5({ rutaEjecucion, rutaSolicitud4, rutaRespuesta4, rutaMatching })
for (const { titulo, errores } of verificado.resultados) {
  console.log(`${errores.length === 0 ? 'OK ' : 'ERROR'} ${titulo}`)
  for (const error of errores) console.log(`      - ${error}`)
}
if (verificado.problemas.length > 0) {
  console.error(`\nSe detiene la preparación: ${verificado.problemas.length} problema(s). No se escribió nada.`)
  process.exit(1)
}
const { ejecucion, solicitud4, matching, registro, verificacion, entrada, config4, huellas, revisable } = verificado

// 4. Archivos (directorio nuevo: no se sobrescribe nada).
await mkdir(path.resolve(salida))
const escribir = (nombre, contenido) => writeFile(path.join(salida, nombre), contenido, { flag: 'wx' })
const resumenFilas = verificacion.confirmaciones.map((c) => `| ${c.numeroLinea} | ${c.codigoImpreso} | ${c.articuloSesId} | ${c.modoFacturacion} | ${c.unidadesPorPack ?? '—'} |`).join('\n')
const huellas4 = solicitud4.json.huellas
await escribir('entrada-integral-5.json', `${JSON.stringify(entrada, null, 2)}\n`)
await escribir('solicitud-integral-5-1.json', `${JSON.stringify({
  ejecucionOrigen: registro.ejecucionId ?? null,
  ejecucionSha256: ejecucion.sha256,
  confirmacionesSha256: matching.sha256,
  configuracionEjecucion: config4,
  nota: 'El PDF se reemplaza por su huella; al consultar se verifica contra el PDF original de la ejecución, como en INTEGRAL_4.',
  huellas,
  responsabilidades: RESPONSABILIDADES_INTEGRAL_5,
  solicitud: revisable,
}, null, 2)}\n`)
await escribir('diferencias-integral-4-integral-5.md', `# Diferencias entre INTEGRAL_4 e INTEGRAL_5

Preparado sin consultar a la IA. Solicitud INTEGRAL_5: \`${huellas.solicitud}\`.

## Se conserva de INTEGRAL_4

- El mismo PDF (\`${huellas.pdfSha256}\`), la misma evidencia OCR y el mismo matching artículo–SES con sus datos maestros: los bloques \`observadoEnDocumento\` y \`conocidoPorSes\` son idénticos a los de la solicitud real de INTEGRAL_4.
- Modelo \`${config4.modelo}\`, razonamiento \`${config4.razonamiento}\`, ${config4.maxOutputTokens} tokens de salida máximos, \`store: false\`, y los mismos tiempos de espera (${config4.timeoutMs / 1000} s del SDK y ${config4.transporteTimeoutMs / 1000} s del transporte).
- El prompt completo de INTEGRAL_4 (que incluye el PROMPT_5 histórico) y el esquema de INTEGRAL_4 como base. Las condiciones JavaScript, la ejecución en proceso aislado y los criterios de ejecución no cambian.

## Cambia

| | INTEGRAL_4 | INTEGRAL_5 |
|---|---|---|
| Instrucciones | \`${huellas4.instrucciones}\` (\`${huellas4.instruccionesSha256.slice(0, 8)}…\`) | \`${VERSION_INSTRUCCIONES_INTEGRAL_5}\` (\`${huellas.instruccionesSha256.slice(0, 8)}…\`): las de INTEGRAL_4 más una sección de presentación confirmada |
| Contrato de respuesta | \`${huellas4.esquema}\` (\`${huellas4.esquemaSha256.slice(0, 8)}…\`) | \`${VERSION_RESPUESTA_INTEGRAL_5}\` (\`${huellas.esquemaSha256.slice(0, 8)}…\`) |
| Entrada | \`LABORATORIO_IA_ENTRADA_1\` | \`${VERSION_ENTRADA_INTEGRAL_5}\`: la original más \`confirmadoPorOperador\` |
| Presentación | la IA la deducía de las descripciones (X6, X12, 4X6) | la confirma el operador; la IA la recibe como dato |
| Cantidad y costo de la IA | \`cantidadSes\` y \`precioCostoUnitarioSes\` (unidades SES) | \`cantidadFisica\` y \`costoUnitarioFisico\` (unidades físicas) |
| Conversión a unidades SES | la hacía la IA dentro de sus fórmulas | la hace SES con \`packVentaEfectivo\` (\`unidadesPorPackVenta\` del maestro; null = 1 por regla de SES; no se aplica a PackCompra ni a la presentación confirmada) |
| Operandos y datos de condición | sin dato de presentación | origen nuevo \`PRESENTACION_CONFIRMADA\` (\`campoPresentacion\`: \`modoFacturacion\` o \`unidadesPorPackConfirmadas\`) |
| Fórmulas | podían llevar el 6 o el 12 como número fijo | la presentación es una variable, no una constante |

## Responsabilidades

- **IA:** ${RESPONSABILIDADES_INTEGRAL_5.ia.join('; ')}.
- **SES:** ${RESPONSABILIDADES_INTEGRAL_5.ses.join('; ')}.

## Presentaciones confirmadas que recibe la IA

| Renglón | Código | Artículo SES | Modalidad | Unidades por pack |
|---|---|---|---|---|
${resumenFilas}

Huella del JSON de confirmaciones (sólo lectura): \`${matching.sha256}\`.

## Infraestructura experimental (preparada sin ejecutar la IA)

- El origen \`PRESENTACION_CONFIRMADA\` se resuelve en \`evaluacionIntegral5LaboratorioIa.js\`; la conversión a magnitudes SES, en \`conversionSesIntegral5.js\`. Las condiciones JavaScript, la selección y la detección de contradicciones reutilizan las de INTEGRAL_4, y el informe es comparable con el suyo.
- La consulta es \`consultarIntegral5LaboratorioIa.mjs\`: repite estas comprobaciones, verifica el PDF original y la huella de esta solicitud, y hace una única llamada solo con autorización explícita.
`)
const SUMAS = ['entrada-integral-5.json', 'solicitud-integral-5-1.json', 'diferencias-integral-4-integral-5.md']
const lineas = []
for (const nombre of SUMAS) lineas.push(`${sha256(await readFile(path.join(salida, nombre)))}  ${nombre}`)
await escribir('SHA256SUMS', `${lineas.join('\n')}\n`)

console.log(`\nEscrito en ${path.resolve(salida)}`)
console.log(`- Instrucciones: ${VERSION_INSTRUCCIONES_INTEGRAL_5} (${huellas.instruccionesSha256})`)
console.log(`- Esquema: ${VERSION_RESPUESTA_INTEGRAL_5} (${huellas.esquemaSha256})`)
console.log(`- Entrada: ${huellas.entradaSha256} · PDF: ${huellas.pdfSha256}`)
console.log(`- Huella de la solicitud: ${huellas.solicitud}`)
console.log(`- Longitud de las instrucciones: ${INSTRUCCIONES_INTEGRAL_5.length} caracteres. No se consultó a la IA.`)
