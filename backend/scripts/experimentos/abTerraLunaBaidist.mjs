// Experimento A/B (Baidist A 0013-00044198): Terra low con OCR V2 (referencia A) vs Terra low con PDF original + extracción mínima de Luna (B).
// Repite el experimento de Lincoln (abTerraLunaLincoln.mjs, que NO se modifica) y reutiliza de él la entrada B, la solicitud, la auditoría de fugas
// (instrucciones + texto), la comparación semántica (columna + concepto + valor) y la ejecución de una sola llamada. Sólo cambian la identidad del
// documento, las fuentes y el control de correspondencia, que aquí contempla un renglón CONCEPTO (servicio logístico) sin artículo SES ni PackCompra.
// Aislado: sólo LEE archivos experimentales y el PDF; sin bases de datos, HFSQL, OCR ni endpoints. Sin reintentos ni fallback.
//
//   Preparación local (SIN OpenAI):  node scripts/experimentos/abTerraLunaBaidist.mjs
//   Consulta real (una llamada):     node scripts/experimentos/abTerraLunaBaidist.mjs --ejecutar --confirmar-solicitud <huella>
//
// Resultados: ~/.ses-compras/experimentos/ab-terra-luna-baidist/ (carpeta nueva por ejecución; nunca sobrescribe).
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { preciosLaboratorio2 } from '../../src/config/laboratorioIaConfig.js'
import { crearClienteOpenAIContextual } from '../../src/services/clienteOpenAIContextual.js'
import {
  MODELO_B, TIMEOUT_MS_B, TRANSPORTE_TIMEOUT_MS_B, auditarSolicitudB, construirEntradaB, construirSolicitudB, ejecutarAB, huellaSolicitudB,
  solicitudRevisable, textoComparacion,
} from './abTerraLunaLincoln.mjs'
import { validarExtraccionOcrMinimo } from './contratoOcrMinimoLuna.js'

export const PDF_SHA256_BAIDIST = '5ae48b96b8aafb23ceb2d9022b86c9545c62d125d6202a486aa4d2a01c430eed'
export const RENGLONES_BAIDIST = 6
export const PROMPT_3_SHA256 = '33661192d1e1963b11f55e3ffd74c20426a941f93e895f959860675cc8100aa1'

const RAIZ = path.join(homedir(), '.ses-compras')
export const RUTA_PDF_BAIDIST = 'D:\\SES_Documentos\\603a6243-4c30-469d-a321-0f06fa0dbe7f\\documentos\\2026\\11\\ed646cdc-6ef0-4bc6-b1b0-74fed8740bc3.pdf'
export const RUTA_LUNA_BAIDIST = path.join(RAIZ, 'experimentos', 'ocr-minimo-luna', 'baidist-2026-11-11T20-14-10-412Z-5ae48b96')
export const RUTA_REFERENCIA_A_BAIDIST = path.join(RAIZ, 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f', 'ed646cdc-6ef0-4bc6-b1b0-74fed8740bc3', '0e4e5d62-c95f-4daf-bbb3-bdd24fce62a8.json')
export const RAIZ_RESULTADOS_BAIDIST = path.join(RAIZ, 'experimentos', 'ab-terra-luna-baidist')

const sha256 = (datos) => createHash('sha256').update(datos).digest('hex')
const leerJson = async (ruta) => JSON.parse(await readFile(ruta, 'utf8'))
// Sólo para verificar identidad: un salto de línea del layout dentro de la descripción impresa no cambia el texto.
const igualTexto = (a, b) => typeof a === 'string' && typeof b === 'string' && a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

export const leerPdfBaidist = async (ruta = RUTA_PDF_BAIDIST) => {
  const bytes = await readFile(ruta)
  const huella = sha256(bytes)
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('El archivo no es un PDF')
  if (huella !== PDF_SHA256_BAIDIST) throw new Error(`El PDF no es el de Baidist A 0013-00044198 (sha256 ${huella})`)
  return { ruta, bytes, sha256: huella, tamanoBytes: bytes.length }
}

// Referencia A: ejecución Terra low con OCR V2. El renglón 1 (servicio logístico) no tiene artículo SES ni PackCompra: así debe seguir.
export const cargarReferenciaABaidist = async (ruta = RUTA_REFERENCIA_A_BAIDIST) => {
  const a = await leerJson(ruta)
  const errores = []
  if (a.estado !== 'COMPLETADA') errores.push(`la referencia A no está COMPLETADA (${a.estado})`)
  if (a.metricas?.modeloUtilizado !== MODELO_B || a.metricas?.razonamientoUtilizado !== 'low') errores.push('la referencia A no es Terra low')
  if (a.versiones?.instruccionesSha256 !== PROMPT_3_SHA256) errores.push('la referencia A no usó LABORATORIO_2_PROMPT_3')
  if (a.documento?.pdf?.sha256 !== PDF_SHA256_BAIDIST || a.versiones?.pdfSha256 !== PDF_SHA256_BAIDIST) errores.push('la referencia A es de otro PDF')
  if (a.respuestaOriginal?.json?.renglones?.length !== RENGLONES_BAIDIST) errores.push(`la referencia A no tiene ${RENGLONES_BAIDIST} renglones`)
  if (a.entrada?.conocidoPorSes?.articulosPorRenglon?.length !== RENGLONES_BAIDIST) errores.push('la referencia A no tiene la ficha SES de los 6 renglones')
  if (a.entrada?.confirmadoPorOperador?.renglones?.length !== RENGLONES_BAIDIST - 1) errores.push('la referencia A no tiene los 5 PackCompra confirmados')
  if (errores.length > 0) throw new Error(`Referencia A inválida: ${errores.join('; ')}`)
  return a
}

export const cargarLunaBaidist = async (directorio = RUTA_LUNA_BAIDIST) => {
  const metricas = await leerJson(path.join(directorio, 'metricas.json'))
  const extraccion = await leerJson(path.join(directorio, 'extraccion.json'))
  const errores = []
  if (metricas.estado !== 'COMPLETADA' || metricas.modeloUtilizado !== 'gpt-6-luna') errores.push('la extracción Luna no está COMPLETADA con gpt-6-luna')
  if (metricas.sha256 !== PDF_SHA256_BAIDIST) errores.push('la extracción Luna es de otro PDF')
  const validacion = validarExtraccionOcrMinimo(extraccion)
  if (!validacion.ok) errores.push(...validacion.errores.map((e) => `Luna: ${e}`))
  if (validacion.renglones !== RENGLONES_BAIDIST) errores.push(`Luna no tiene ${RENGLONES_BAIDIST} renglones`)
  if (errores.length > 0) throw new Error(`Extracción Luna inválida: ${errores.join('; ')}`)
  return { directorio, metricas, extraccion }
}

// Los 6 renglones de Luna deben corresponder a los de A (orden, código, descripción, cantidad). Además, la clasificación debe ser coherente con A:
// CONCEPTO ⇔ sin artículo SES ni PackCompra; ARTICULO ⇔ artículo SES y PackCompra confirmados. Cualquier discrepancia detiene la preparación.
export const verificarCorrespondenciaBaidist = ({ luna, referenciaA }) => {
  const errores = []
  const lineasA = referenciaA.entrada.observadoEnDocumento.renglones
  const lineasLuna = luna.extraccion.renglones
  const articulos = referenciaA.entrada.conocidoPorSes.articulosPorRenglon
  const packs = new Map(referenciaA.entrada.confirmadoPorOperador.renglones.map((r) => [r.numeroLinea, r]))
  const matchingA = new Map((referenciaA.matching ?? []).map((r) => [r.numeroLinea, r]))
  if (lineasLuna.length !== lineasA.length) errores.push(`cantidad de renglones distinta (Luna ${lineasLuna.length}, A ${lineasA.length})`)
  const detalle = lineasA.map((a, i) => {
    const l = lineasLuna[i]
    const fallas = []
    const articulo = articulos[i]
    const pack = packs.get(a.numeroLinea)
    if (l == null) fallas.push('no existe en Luna')
    else {
      if (l.orden !== a.numeroLinea) fallas.push(`orden ${l.orden} ≠ ${a.numeroLinea}`)
      if (l.codigo.estado !== 'LEGIBLE' || l.codigo.valor !== a.codigoImpreso) fallas.push(`código ${l.codigo.valor} ≠ ${a.codigoImpreso}`)
      if (l.descripcion.estado !== 'LEGIBLE' || !igualTexto(l.descripcion.valor, a.descripcionImpresa)) fallas.push(`descripción "${l.descripcion.valor}" ≠ "${a.descripcionImpresa}"`)
      if (l.cantidad.estado !== 'LEGIBLE' || l.cantidad.valor !== a.cantidadImpresa) fallas.push(`cantidad ${l.cantidad.valor} ≠ ${a.cantidadImpresa}`)
      if (articulo?.numeroLinea !== a.numeroLinea) fallas.push('ficha SES desalineada en A')
      if (l.clasificacion === 'CONCEPTO') {
        if (articulo?.articuloSesId != null || pack != null || matchingA.has(a.numeroLinea)) fallas.push('CONCEPTO con artículo SES o PackCompra: no se inventa un artículo para un concepto')
      } else if (l.clasificacion === 'ARTICULO') {
        if (!Number.isSafeInteger(articulo?.articuloSesId) || articulo.articuloSesId <= 0) fallas.push('ARTICULO sin artículo SES confirmado en A')
        if (pack == null || pack.articuloSesId !== articulo?.articuloSesId || !/^\d+(\.\d+)?$/.test(String(pack.packCompraConfirmadoRevision ?? ''))) fallas.push('ARTICULO sin PackCompra confirmado en A')
        if (matchingA.get(a.numeroLinea)?.articuloSesId !== articulo?.articuloSesId || matchingA.get(a.numeroLinea)?.packCompraConfirmadoRevision !== pack?.packCompraConfirmadoRevision) fallas.push('el registro de matching de A no coincide con la entrada')
      } else fallas.push(`clasificación ${l.clasificacion} no admitida en esta prueba`)
    }
    for (const f of fallas) errores.push(`renglón ${a.numeroLinea}: ${f}`)
    return { numeroLinea: a.numeroLinea, clasificacion: l?.clasificacion ?? null, articuloSesId: articulo?.articuloSesId ?? null, ok: fallas.length === 0 }
  })
  return { ok: errores.length === 0, errores, detalle }
}

export const prepararBaidist = async ({ rutaPdf = RUTA_PDF_BAIDIST, rutaLuna = RUTA_LUNA_BAIDIST, rutaReferenciaA = RUTA_REFERENCIA_A_BAIDIST } = {}) => {
  const pdf = await leerPdfBaidist(rutaPdf)
  const referenciaA = await cargarReferenciaABaidist(rutaReferenciaA)
  const luna = await cargarLunaBaidist(rutaLuna)
  const correspondencia = verificarCorrespondenciaBaidist({ luna, referenciaA })
  if (!correspondencia.ok) throw new Error(`Se detiene la preparación: discrepancia de identidad entre Luna y la referencia A:\n - ${correspondencia.errores.join('\n - ')}`)
  const entrada = construirEntradaB({ luna, referenciaA })
  const solicitud = construirSolicitudB({ entrada, pdf })
  const auditoria = auditarSolicitudB({ solicitud, referenciaA })
  if (!auditoria.ok) throw new Error(`Se detiene la preparación: la solicitud B contiene información no permitida:\n - ${auditoria.errores.join('\n - ')}`)
  return { pdf, referenciaA, luna, correspondencia, entrada, solicitud, revisable: solicitudRevisable(solicitud, pdf), huella: huellaSolicitudB(solicitud, pdf), auditoria }
}

const opcion = (argv, nombre) => { const i = argv.indexOf(nombre); return i < 0 ? null : argv[i + 1] ?? null }

const principal = async () => {
  const argv = process.argv.slice(2)
  const preparado = await prepararBaidist({ rutaPdf: opcion(argv, '--pdf') ?? RUTA_PDF_BAIDIST, rutaLuna: opcion(argv, '--luna') ?? RUTA_LUNA_BAIDIST, rutaReferenciaA: opcion(argv, '--referencia') ?? RUTA_REFERENCIA_A_BAIDIST })
  const { pdf, huella, correspondencia, entrada } = preparado
  console.log('Baidist A 0013-00044198 · experimento A/B (Terra con OCR V2 vs Terra con Luna mínimo)')
  console.log(`OK PDF ${pdf.tamanoBytes} bytes, sha256 ${pdf.sha256}`)
  console.log(`OK Luna (${preparado.luna.directorio}) · referencia A (${RUTA_REFERENCIA_A_BAIDIST})`)
  console.log(`OK ${correspondencia.detalle.length}/${RENGLONES_BAIDIST} renglones de Luna = renglones de A (orden, código, descripción, cantidad, clasificación)`)
  for (const d of correspondencia.detalle) console.log(`   ${d.numeroLinea}. ${d.clasificacion} · artículo SES ${d.articuloSesId ?? 'ninguno'}`)
  console.log(`OK ${entrada.conocidoPorSes.articulosPorRenglon.filter((a) => a.articuloSesId != null).length} artículos SES y ${entrada.confirmadoPorOperador.renglones.length} PackCompra recuperados de la referencia A (el CONCEPTO no lleva artículo)`)
  console.log('OK auditoría: la solicitud B no contiene OCR V2 económico ni resultados de A (instrucciones y texto de entrada)')
  console.log(`Modelo ${MODELO_B} · razonamiento low · huella de la solicitud ${huella}`)
  await mkdir(RAIZ_RESULTADOS_BAIDIST, { recursive: true })
  const rutaSolicitud = path.join(RAIZ_RESULTADOS_BAIDIST, `solicitud-${huella.slice(0, 16)}.json`)
  await writeFile(rutaSolicitud, `${JSON.stringify({ huellaSolicitud: huella, solicitud: preparado.revisable }, null, 2)}\n`, { flag: 'wx' }).then(() => console.log(`Solicitud revisable: ${rutaSolicitud}`), (e) => { if (e.code !== 'EEXIST') throw e; console.log(`Solicitud revisable (ya escrita): ${rutaSolicitud}`) })
  if (!argv.includes('--ejecutar')) {
    console.log(`Preparación local terminada. NO se llamó a OpenAI. Consulta real: --ejecutar --confirmar-solicitud ${huella}`)
    return
  }
  const confirmada = opcion(argv, '--confirmar-solicitud')
  if (confirmada !== huella) throw new Error(`La huella confirmada (${confirmada}) no es la de la solicitud actual (${huella})`)
  process.loadEnvFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.env'))
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error('OPENAI_API_KEY no está configurada')
  const tarifa = preciosLaboratorio2(MODELO_B)
  if (tarifa == null) console.warn('Sin tarifa de gpt-6.1-terra (SES_LAB2_USD_MILLON_TOKENS_*_GPT_6_1_TERRA): costo estimado null.')
  const cliente = crearClienteOpenAIContextual({ apiKey, timeoutMs: TIMEOUT_MS_B, transporteTimeoutMs: TRANSPORTE_TIMEOUT_MS_B })
  try {
    const { directorio, metricas, comparacion } = await ejecutarAB({ preparado, cliente, tarifa, raiz: RAIZ_RESULTADOS_BAIDIST })
    console.log(`Estado ${metricas.estado} · ${metricas.modeloUtilizado ?? '?'} (coincide: ${metricas.modeloCoincide}) · ${metricas.duracionMs} ms · tokens ${JSON.stringify(metricas.tokens ?? null)} · costo estimado USD ${metricas.costoEstimadoUsd ?? 'null'}`)
    if (comparacion != null) console.log(textoComparacion(comparacion))
    console.log(`Resultados en ${directorio}`)
    if (metricas.estado !== 'COMPLETADA') process.exitCode = 1
  } finally {
    await cliente.cerrar?.()
  }
}

if (process.argv[1] != null && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((error) => { console.error(error.message); process.exit(1) })
}
