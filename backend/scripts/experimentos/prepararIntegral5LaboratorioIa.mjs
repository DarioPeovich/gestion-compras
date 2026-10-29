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
import {
  construirEntradaIntegral5, construirSolicitudIntegral5, ESQUEMA_RESPUESTA_INTEGRAL_5, huellasSolicitudIntegral5,
  INSTRUCCIONES_INTEGRAL_5, RESPONSABILIDADES_INTEGRAL_5, solicitudRevisableIntegral5, VERSION_ENTRADA_INTEGRAL_5,
  VERSION_INSTRUCCIONES_INTEGRAL_5, VERSION_RESPUESTA_INTEGRAL_5,
} from './contratoIntegral5LaboratorioIa.js'
import { esRutaFueraDelRepositorio, extraerEntradaEnviada, verificarConfirmaciones, verificarEntradaConservada, verificarSinSalidasIntegral4 } from './preparacionIntegral5.js'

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

const leer = async (ruta) => {
  const bytes = await readFile(ruta)
  return { bytes, sha256: sha256(bytes), json: JSON.parse(bytes.toString('utf8')) }
}
const [ejecucion, solicitud4, respuesta4, matching] = await Promise.all([rutaEjecucion, rutaSolicitud4, rutaRespuesta4, rutaMatching].map(leer))
const problemas = []
const comprobar = (titulo, errores) => {
  console.log(`${errores.length === 0 ? 'OK ' : 'ERROR'} ${titulo}`)
  for (const error of errores) console.log(`      - ${error}`)
  problemas.push(...errores.map((error) => `${titulo}: ${error}`))
}

// 1. Identidad: la ejecución es la que recibió INTEGRAL_4 y su PDF y su OCR son los mismos.
const registro = ejecucion.json
comprobar('La ejecución es la que recibió INTEGRAL_4', solicitud4.json.ejecucionSha256 === ejecucion.sha256 ? [] : ['la huella no coincide'])
comprobar('El PDF es el mismo', [
  ...(solicitud4.json.huellas?.pdfSha256 === registro.pdfEnviado?.sha256 ? [] : ['el PDF de INTEGRAL_4 no es el de la ejecución']),
  ...(registro.documento?.pdf?.sha256 === registro.pdfEnviado?.sha256 ? [] : ['el PDF del documento no es el que se envió']),
])
// Integridad de la evidencia de INTEGRAL_4: sus archivos coinciden con las sumas de control que se guardaron al cerrarla.
const carpetaIntegral4 = path.dirname(path.resolve(rutaSolicitud4))
const sumasIntegral4 = (await readFile(path.join(carpetaIntegral4, 'SHA256SUMS'), 'utf8').catch(() => '')).split(/\r?\n/).filter(Boolean)
comprobar('La evidencia de INTEGRAL_4 coincide con sus sumas de control', sumasIntegral4.length === 0 ? ['no hay SHA256SUMS en la carpeta de INTEGRAL_4'] : (await Promise.all(sumasIntegral4.map(async (linea) => {
  const [hash, ...resto] = linea.split(/\s+/)
  const nombre = resto.join(' ').replace(/^\*/, '')
  const actual = await readFile(path.join(carpetaIntegral4, nombre)).then((bytes) => sha256(bytes), () => null)
  return actual === hash ? null : `${nombre} no coincide`
}))).filter(Boolean))
// 2. Las confirmaciones corresponden inequívocamente a los renglones y artículos del experimento.
const verificacion = verificarConfirmaciones({ registro, guardado: matching.json, sha256Ejecucion: ejecucion.sha256 })
comprobar(`${verificacion.renglones.length} confirmaciones corresponden a los ${verificacion.renglones.length} artículos del experimento`, verificacion.errores)
if (problemas.length > 0) {
  console.error(`\nSe detiene la preparación: ${problemas.length} problema(s). No se escribió nada.`)
  process.exit(1)
}

// 3. Entrada, solicitud y comprobaciones de contrato.
const config4 = solicitud4.json.configuracionEjecucion
const config = { model: config4.modelo, reasoningEffort: config4.razonamiento, maxOutputTokens: config4.maxOutputTokens }
const entrada = construirEntradaIntegral5({ entrada: registro.entrada, documentoId: verificacion.documento.documentoId, confirmaciones: verificacion.confirmaciones })
comprobar('La evidencia OCR, el matching y los datos maestros son los de INTEGRAL_4', verificarEntradaConservada({ entradaIntegral5: entrada, entradaIntegral4: extraerEntradaEnviada(solicitud4.json) }))
const pdf = { sha256: registro.pdfEnviado.sha256, tamanoBytes: registro.pdfEnviado.tamanoBytes, bytes: Buffer.alloc(0) }
const solicitud = construirSolicitudIntegral5({ entrada, pdf, config })
const huellas = huellasSolicitudIntegral5(solicitud, pdf)
const revisable = solicitudRevisableIntegral5(solicitud, pdf)
comprobar('Ninguna salida de INTEGRAL_4 llegó a la solicitud', verificarSinSalidasIntegral4({ solicitud: revisable, respuestaIntegral4: respuesta4.json.json }))
comprobar('Los pares de presentación son completos', verificacion.confirmaciones.flatMap((c) => (c.modoFacturacion === 'PACK' ? (c.unidadesPorPack > 0 ? [] : [`renglón ${c.numeroLinea}`]) : (c.unidadesPorPack === null ? [] : [`renglón ${c.numeroLinea}`]))))
const esquemaTexto = JSON.stringify(ESQUEMA_RESPUESTA_INTEGRAL_5)
comprobar('La IA no devuelve cantidad ni costo en unidades SES', ['cantidadSes', 'precioCostoUnitarioSes'].filter((campo) => esquemaTexto.includes(`"${campo}"`)).map((campo) => `el esquema aún contiene ${campo}`))
if (problemas.length > 0) {
  console.error(`\nSe detiene la preparación: ${problemas.length} problema(s). No se escribió nada.`)
  process.exit(1)
}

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
| Conversión a unidades SES | la hacía la IA dentro de sus fórmulas | la hace SES con \`packVentaEfectivo\` (\`unidadesPorPackVenta\` del maestro; null = 1; no se aplica a PackCompra ni a la presentación confirmada) |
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
- Falta el script de consulta de INTEGRAL_5, que verifica el PDF original antes de llamar.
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
