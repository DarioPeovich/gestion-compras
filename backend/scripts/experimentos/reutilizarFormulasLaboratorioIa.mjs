// Experimento AISLADO: aplica las fórmulas (contrato LABORATORIO_IA_INTEGRAL_3) de UNA ejecución guardada del
// Laboratorio IA a OTRA factura del mismo formato, sin OpenAI y sin matching. Sólo lectura: no modifica la
// ejecución de origen ni el destino (se comprueba su SHA-256 antes y después). Imprime un informe Markdown;
// con --salida lo escribe además en el archivo indicado (que no debe versionarse: contiene datos de facturas
// reales).
//
//   node reutilizarFormulasLaboratorioIa.mjs --origen <ejecucion.json> --destino <ocr.json> [--salida informe.md]
//   node reutilizarFormulasLaboratorioIa.mjs --origen <ejecucion.json> --destino-documento <empresaId>/<documentoId> [--salida informe.md]
//
// --destino            JSON con entrada.observadoEnDocumento (p. ej. otra ejecución del laboratorio): se usa sólo
//                      el OCR; su respuesta IA, su matching y su maestro se descartan.
// --destino-documento  lee el OCR V2 del documento desde PostgreSQL (findUnique, sin escribir), con backend/.env.
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { informeReutilizacionMarkdown, reutilizarFormulasLaboratorioIa } from './reutilizacionFormulasLaboratorioIa.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const rutaOrigen = opcion('--origen')
const rutaDestino = opcion('--destino')
const documentoDestino = opcion('--destino-documento')
const salida = opcion('--salida')
if (rutaOrigen == null || (rutaDestino == null) === (documentoDestino == null)) {
  console.error('Uso: node reutilizarFormulasLaboratorioIa.mjs --origen <ejecucion.json> (--destino <ocr.json> | --destino-documento <empresaId>/<documentoId>) [--salida informe.md]')
  process.exit(2)
}
// El informe nunca se escribe sobre una entrada.
if (salida != null && [rutaOrigen, rutaDestino].some((ruta) => ruta != null && path.resolve(ruta) === path.resolve(salida))) {
  throw new Error('--salida no puede ser un archivo de entrada')
}

const sha256 = (contenido) => createHash('sha256').update(contenido).digest('hex')
const bytesOrigen = await readFile(rutaOrigen)
const hashOrigen = sha256(bytesOrigen)
const registro = JSON.parse(bytesOrigen.toString('utf8'))
const respuesta = registro.respuestaOriginal?.json
if (registro.validacion?.valida !== true || respuesta == null) throw new Error('La ejecución de origen no tiene una respuesta válida')

const comprobanteTexto = (comprobante) => `${comprobante?.tipo ?? comprobante?.categoria ?? ''} ${comprobante?.letra ?? ''} ${String(comprobante?.puntoVenta ?? '').padStart(4, '0')}-${String(comprobante?.numero ?? '').padStart(8, '0')} · ${comprobante?.proveedorImpreso?.razonSocial ?? ''}`.trim()

// Sólo lectura de la base: el mismo contexto y la misma entrada que arma el laboratorio, con matching vacío.
const leerDocumento = async (referencia) => {
  const [empresaId, documentoId] = referencia.split('/')
  const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  process.loadEnvFile(path.join(backend, '.env'))
  const { default: prismaGlobal } = await import('../../src/config/prismaGlobal.js')
  const { obtenerPrismaEmpresa, desconectarPrismasEmpresa } = await import('../../src/config/prismaEmpresaManager.js')
  const { default: laboratorio } = await import('../../src/services/laboratorioIaService.js')
  const { construirEntradaLaboratorioIa } = await import('../../src/domain/laboratorioIa/entradaInterpretacionIntegral.js')
  try {
    const empresa = await prismaGlobal.sesEmpresa.findUnique({ where: { id: empresaId }, select: { postgresDatabase: true } })
    if (empresa == null) throw new Error(`Empresa ${empresaId} no encontrada`)
    const contexto = await laboratorio.obtenerContexto({ db: obtenerPrismaEmpresa(empresa.postgresDatabase), id: documentoId })
    if (contexto.evidencia == null || !contexto.ocrV2) throw new Error('El documento de destino no tiene OCR V2')
    return { documentoId, ocr: contexto.documento.ocr, entrada: construirEntradaLaboratorioIa({ contexto, matching: [] }) }
  } finally {
    await desconectarPrismasEmpresa()
    await prismaGlobal.$disconnect()
  }
}

let destino
let descripcionDestino
let hashDestino = null
if (rutaDestino != null) {
  const bytes = await readFile(rutaDestino)
  hashDestino = sha256(bytes)
  const datos = JSON.parse(bytes.toString('utf8'))
  destino = { entrada: datos.entrada, respuesta: datos.respuestaOriginal?.json ?? null }
  descripcionDestino = `archivo \`${path.basename(rutaDestino)}\`${datos.documento?.id ?? datos.documentoId ? ` · documento \`${datos.documento?.id ?? datos.documentoId}\`` : ''}`
} else {
  const leido = await leerDocumento(documentoDestino)
  destino = { entrada: leido.entrada }
  descripcionDestino = `documento \`${leido.documentoId}\` leído de PostgreSQL (OCR del ${leido.ocr?.fecha?.toISOString?.() ?? '—'})`
}
if (destino.entrada?.observadoEnDocumento == null) throw new Error('El destino no tiene entrada.observadoEnDocumento')

const resultado = reutilizarFormulasLaboratorioIa({ origen: { entrada: registro.entrada, respuesta }, destino })

const integridad = [`Ejecución de origen sin cambios: SHA-256 \`${hashOrigen}\` antes y después.`]
if (sha256(await readFile(rutaOrigen)) !== hashOrigen) throw new Error('El archivo de la ejecución de origen cambió durante el experimento')
if (rutaDestino != null) {
  if (sha256(await readFile(rutaDestino)) !== hashDestino) throw new Error('El archivo de destino cambió durante el experimento')
  integridad.push(`Archivo de destino sin cambios: SHA-256 \`${hashDestino}\` antes y después.`)
}
const informe = informeReutilizacionMarkdown(resultado, {
  origen: `ejecución \`${registro.ejecucionId}\` · documento \`${registro.documento?.id}\` · ${comprobanteTexto(registro.entrada.observadoEnDocumento.comprobante)}`,
  destino: `${descripcionDestino} · ${comprobanteTexto(destino.entrada.observadoEnDocumento.comprobante)}`,
  renglonesDestino: destino.entrada.observadoEnDocumento.renglones,
  integridad: integridad.join(' '),
})
if (salida != null) await writeFile(salida, informe)
process.stdout.write(informe)
