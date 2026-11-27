// Laboratorio 2 — experimento PROMPT_8.8_SIN_PACK, Giuseppe de la Toscana 0026-00073210 con el matching CORRECTO de los tres Flynn Paff.
//
// El propietario confirmó (WinDev) que los códigos de proveedor 05725, 05726 y 05728 corresponden al MISMO artículo SES 7394 (CARAMELOS FLYNN PAFF, costo neto de
// referencia $67,61), vendido individualmente; los artículos vinculados en la corrida anterior (13387, 13241, 13165) tenían costos de referencia incorrectos para la unidad
// comercial utilizada. Este script repite la corrida de PROMPT_8.8_SIN_PACK con el MISMO documento, OCR, PDF, instrucciones, esquema, modelo y demás renglones, y sustituye
// EXCLUSIVAMENTE el artículo SES y los datos del maestro de los renglones 9, 10 y 11 por los del artículo 7394 (instantánea de sólo lectura en maestro-7394.json).
// No se envía PackCompra, ni cantidad física o costo unitario esperados, ni ninguna otra pista. EXPERIMENTAL: no persiste nada en HFSQL ni PostgreSQL y no toca el matching
// de la factura; sólo lee las ejecuciones guardadas y el PDF.
//
//   PREPARACIÓN (sin OpenAI):   node laboratorio2SinPackGiuseppe7394.mjs --documentos <raíz de documentos>
//   CONSULTA REAL (UNA llamada, sin reintentos): … --ejecutar --confirmar <huella de la solicitud> [--tope-usd 0.1]
import { readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'

import { CASOS, cargarReferencia, ejecutarCaso, localizarPdf, prepararCaso, revisarEstructura } from './laboratorio2SinPackExperimento.mjs'

const RENGLONES_SUSTITUIDOS = Object.freeze([9, 10, 11])
const ARTICULO_ID = 7394
const sha256 = (dato) => createHash('sha256').update(dato).digest('hex')
const opcion = (nombre) => { const i = process.argv.indexOf(nombre); return i < 0 ? null : process.argv[i + 1] }
const salida = opcion('--salida') ?? path.join(homedir(), '.ses-compras', 'experimentos', 'laboratorio-2-sin-pack')

// Sustituye artículo y maestro de los tres renglones; todo lo demás queda byte a byte igual. No muta la referencia.
export const sustituirMatching = ({ entrada, maestro }) => {
  const copia = structuredClone(entrada)
  for (const numeroLinea of RENGLONES_SUSTITUIDOS) {
    const articulo = copia.conocidoPorSes.articulosPorRenglon.find((a) => a.numeroLinea === numeroLinea)
    const confirmado = copia.confirmadoPorOperador.renglones.find((r) => r.numeroLinea === numeroLinea)
    if (articulo == null || confirmado == null) throw new Error(`El renglón ${numeroLinea} no existe en la entrada`)
    articulo.articuloSesId = ARTICULO_ID
    articulo.maestro = structuredClone(maestro)
    confirmado.articuloSesId = ARTICULO_ID
  }
  return copia
}

const principal = async () => {
  const raizDocumentos = opcion('--documentos') ?? process.env.SES_DOCUMENT_STORAGE_ROOT
  if (!raizDocumentos) throw new Error('Indicá --documentos <raíz> (sólo lectura)')
  const raizResultados = opcion('--resultados') ?? path.join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2')
  const caso = { ...CASOS.find((c) => c.clave === 'giuseppe'), clave: 'giuseppe-7394' }
  const { ejecucion } = await cargarReferencia({ raizResultados, caso })
  const { maestro } = JSON.parse(await readFile(path.join(salida, 'maestro-7394.json'), 'utf8'))
  if (maestro.descripcion !== 'CARAMELOS FLYNN PAFF' || maestro.precioCostoUnitarioReferenciaSes !== '67.61') throw new Error('El maestro 7394 no coincide con lo confirmado por el propietario')
  const { bytes } = await localizarPdf({ raizDocumentos, sha256: ejecucion.pdfEnviado.sha256, bytes: ejecucion.pdfEnviado.tamanoBytes })

  const modificada = { ...ejecucion, entrada: sustituirMatching({ entrada: ejecucion.entrada, maestro }) }
  const preparado = prepararCaso({ caso, ejecucion: modificada, pdf: { sha256: ejecucion.pdfEnviado.sha256, bytes } })

  // Verificaciones propias de este experimento: respecto de la entrada de la corrida SIN_PACK anterior SÓLO cambian los renglones 9, 10 y 11.
  const anterior = prepararCaso({ caso, ejecucion, pdf: { sha256: ejecucion.pdfEnviado.sha256, bytes } }).entrada
  const nueva = preparado.entrada
  const lineas = (e) => e.conocidoPorSes.articulosPorRenglon.map((a) => [a.numeroLinea, a])
  const cambiados = lineas(nueva).filter(([n, a]) => JSON.stringify(a) !== JSON.stringify(lineas(anterior).find(([m]) => m === n)[1])).map(([n]) => n)
  const otrosBloques = ['version', 'observadoEnDocumento'].every((k) => JSON.stringify(nueva[k]) === JSON.stringify(anterior[k]))
  const confirmados = nueva.confirmadoPorOperador.renglones.filter((r, i) => JSON.stringify(r) !== JSON.stringify(anterior.confirmadoPorOperador.renglones[i])).map((r) => r.numeroLinea)
  const ocr = nueva.observadoEnDocumento.renglones.filter((r) => RENGLONES_SUSTITUIDOS.includes(r.numeroLinea)).map((r) => [r.numeroLinea, r.descripcionImpresa])
  const verificacion = {
    renglonesConMaestroDistinto: cambiados, renglonesConMatchingDistinto: confirmados, mismoOcrYVersion: otrosBloques,
    ocrConserva12: ocr.every(([, d]) => /\(12\)/.test(d)), ocrDescripciones: ocr,
    maestroEnviado: nueva.conocidoPorSes.articulosPorRenglon.find((a) => a.numeroLinea === 9),
    sinPackCompra: !/packCompra|unidadesPorPackCompra|unidadesPorPackConfirmadas|modoFacturacion/.test(JSON.stringify(nueva)),
  }
  const ok = JSON.stringify(cambiados) === JSON.stringify(RENGLONES_SUSTITUIDOS) && JSON.stringify(confirmados) === JSON.stringify(RENGLONES_SUSTITUIDOS) && otrosBloques && verificacion.sinPackCompra && preparado.auditoria.ok
  const huellaSolicitud = preparado.huellas.solicitudSinPackSha256
  const resumen = { ok, auditoriaPackCompra: preparado.auditoria, verificacion, huellaSolicitud, instruccionesSha256: preparado.huellas.instruccionesSinPackSha256, estimacion: preparado.estimacion }
  await writeFile(path.join(salida, 'solicitud-sin-pack-giuseppe-7394.json'), `${JSON.stringify(preparado.solicitudRevisable, null, 2)}\n`)
  await writeFile(path.join(salida, 'preparacion-giuseppe-7394.json'), `${JSON.stringify(resumen, null, 2)}\n`)

  if (!process.argv.includes('--ejecutar')) {
    console.log(JSON.stringify(resumen, null, 2))
    if (!ok) process.exitCode = 1
    return
  }
  if (!ok) throw new Error('La verificación previa falló: no se hizo ninguna llamada.')
  if (opcion('--confirmar') !== huellaSolicitud) throw new Error('La huella de la solicitud no coincide: no se hizo ninguna llamada.')
  const tope = Number(opcion('--tope-usd') ?? '0.1')
  if (!(preparado.estimacion.usdBandaAlta <= tope)) throw new Error('El costo estimado supera el tope: no se hizo ninguna llamada.')
  const [{ obtenerOpenAIIntegralConfig }, { crearClienteOpenAIContextual }, { obtenerTextoEstructurado }] = await Promise.all([
    import('../../src/config/openaiIntegralConfig.js'), import('../../src/services/clienteOpenAIContextual.js'), import('../../src/services/extractorDocumentoCompras.js'),
  ])
  const config = obtenerOpenAIIntegralConfig()
  if (!config.apiKey) throw new Error('La IA no está configurada: no se hizo ninguna llamada.')
  const cfg = ejecucion.configuracion ?? {}
  const cliente = crearClienteOpenAIContextual({ apiKey: config.apiKey, timeoutMs: cfg.timeoutMs, transporteTimeoutMs: cfg.transporteTimeoutMs })
  let ejecutada
  try { ejecutada = await ejecutarCaso({ cliente, solicitud: preparado.solicitud, obtenerTexto: obtenerTextoEstructurado }) } finally { await cliente.cerrar?.()?.catch?.(() => {}) }
  const estructura = ejecutada.json == null ? { valida: false, errores: ['La respuesta no es JSON'] } : revisarEstructura({ json: ejecutada.json, entrada: preparado.entrada })
  await writeFile(path.join(salida, 'respuesta-sin-pack-giuseppe-7394.json'), `${JSON.stringify({ caso: caso.clave, huellas: preparado.huellas, ...ejecutada, estructura }, null, 2)}\n`, { flag: 'wx' })
  console.log(JSON.stringify({ estado: ejecutada.respuestaProveedor.estado, estructuraValida: estructura.valida, tokens: ejecutada.uso, duracionMs: ejecutada.duracionMs }, null, 1))
}

if (process.argv[1] && import.meta.url === new URL(`file:///${path.resolve(process.argv[1]).replace(/\\/g, '/')}`).href) {
  principal().catch((error) => { console.error(`ERROR: ${error.message}`); process.exitCode = 1 })
}
export { sha256 }
