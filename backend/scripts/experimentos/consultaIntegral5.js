import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { jsonCanonico, sha256 } from './catalogoDerivacionesIntegral3.js'
import { verificarPreparacionIntegral5 } from './verificacionPreparacionIntegral5.js'

// Laboratorio IA — INTEGRAL_5: comprobaciones previas a la ÚNICA consulta. Se separan del script para probarlas sin red ni
// base de datos: el PDF lo entrega `leerPdf` (en el script, la lectura de sólo lectura del PDF original; en las pruebas, un
// PDF sintético). No llama a OpenAI.
//
// Antes de que el script llame, lo que se enviaría debe ser exactamente lo que se preparó y revisó:
//  - los archivos de la preparación coinciden con sus sumas de control;
//  - la ejecución y las confirmaciones del operador son las de la preparación (no cambiaron desde entonces);
//  - el PDF original almacenado tiene la huella del PDF que recibió la ejecución original;
//  - se repiten TODAS las comprobaciones de la preparación (11 presentaciones contra el documento y el matching, OCR y
//    maestros iguales a los de INTEGRAL_4, integridad de INTEGRAL_4, ninguna salida de INTEGRAL_4 en la solicitud);
//  - la entrada, las instrucciones, el esquema, el PDF y la solicitud completa tienen las huellas de la preparación.
// Devuelve la lista de errores (vacía = se puede ejecutar) y, si no hay errores, la solicitud real.

const NOMBRE_SOLICITUD_PREPARADA = 'solicitud-integral-5-1.json'
const NOMBRE_ENTRADA_PREPARADA = 'entrada-integral-5.json'

export const HUELLAS_DE_LA_SOLICITUD = Object.freeze(['instruccionesSha256', 'esquemaSha256', 'entradaSha256', 'pdfSha256', 'solicitud'])

export async function verificarConsultaIntegral5({ rutaPreparacion, rutaEjecucion, rutaSolicitud4, rutaRespuesta4, rutaMatching, leerPdf }) {
  const errores = []
  const carpeta = path.resolve(rutaPreparacion)

  // 1. La preparación no cambió desde que se revisó.
  const sumas = (await readFile(path.join(carpeta, 'SHA256SUMS'), 'utf8').catch(() => '')).split(/\r?\n/).filter(Boolean)
  if (sumas.length === 0) errores.push('la preparación no tiene SHA256SUMS')
  for (const linea of sumas) {
    const [hash, ...resto] = linea.split(/\s+/)
    const nombre = resto.join(' ').replace(/^\*/, '')
    const actual = await readFile(path.join(carpeta, nombre)).then((bytes) => sha256(bytes), () => null)
    if (actual !== hash) errores.push(`el archivo de la preparación ${nombre} no coincide con su suma de control`)
  }
  const preparada = await readFile(path.join(carpeta, NOMBRE_SOLICITUD_PREPARADA), 'utf8').then(JSON.parse, () => null)
  const entradaPreparada = await readFile(path.join(carpeta, NOMBRE_ENTRADA_PREPARADA), 'utf8').then(JSON.parse, () => null)
  if (preparada?.huellas == null || entradaPreparada == null) return { errores: [...errores, 'la preparación no tiene la solicitud o la entrada'] }

  // 2. Las fuentes son las de la preparación.
  const hashArchivo = async (ruta) => sha256(await readFile(ruta))
  if (preparada.ejecucionSha256 !== await hashArchivo(rutaEjecucion)) errores.push('la ejecución original cambió desde la preparación')
  if (preparada.confirmacionesSha256 !== await hashArchivo(rutaMatching)) errores.push('las confirmaciones del operador cambiaron desde la preparación')

  // Con la preparación o las fuentes alteradas no se llega siquiera a leer el PDF.
  if (errores.length > 0) return { errores }

  // 3. El PDF original: se lee y se calcula su huella (no se confía en la que informe la fuente).
  const registro = await readFile(rutaEjecucion, 'utf8').then(JSON.parse)
  const leido = await leerPdf(registro)
  const pdf = { sha256: sha256(leido.bytes), tamanoBytes: leido.bytes.length, bytes: leido.bytes }
  if (pdf.sha256 !== registro.pdfEnviado?.sha256) errores.push('el PDF almacenado no es el que recibió la ejecución original')
  if (registro.pdfEnviado?.tamanoBytes != null && pdf.tamanoBytes !== registro.pdfEnviado.tamanoBytes) errores.push('el tamaño del PDF almacenado no coincide con el de la ejecución original')

  // 4. Todas las comprobaciones de la preparación, de nuevo.
  const verificado = await verificarPreparacionIntegral5({ rutaEjecucion, rutaSolicitud4, rutaRespuesta4, rutaMatching, pdf })
  errores.push(...verificado.problemas)
  if (verificado.solicitud == null) return { errores, resultados: verificado.resultados }

  // 5. Lo que se enviaría es exactamente lo que se preparó.
  const huellas = verificado.huellas
  for (const clave of HUELLAS_DE_LA_SOLICITUD) {
    if (huellas[clave] !== preparada.huellas[clave]) errores.push(`la huella ${clave} actual (${huellas[clave]}) no es la de la preparación (${preparada.huellas[clave]})`)
  }
  if (jsonCanonico(verificado.entrada) !== jsonCanonico(entradaPreparada)) errores.push('la entrada reconstruida no es la preparada')
  if (jsonCanonico(verificado.config4) !== jsonCanonico(preparada.configuracionEjecucion)) errores.push('la configuración (modelo, tokens, tiempos) no es la preparada')
  return { errores: [...new Set(errores)], resultados: verificado.resultados, solicitud: verificado.solicitud, huellas, config: verificado.config, preparada }
}
