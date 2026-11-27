// Laboratorio 2 — EXPERIMENTO PROMPT_8.8_SIN_PACK: ¿Terra mantiene la calidad de la interpretación económica de PROMPT_8.8 si NO recibe PackCompra?
//
// Reutiliza EXACTAMENTE lo que recibió Terra en una ejecución satisfactoria anterior de PROMPT_8.8 (misma entrada guardada: documento/OCR, matching, descripciones y
// costo de referencia; mismo PDF verificado por su huella; mismo modelo, razonamiento, esquema y tope de salida) y sólo cambia dos cosas: la entrada pierde el PackCompra
// (ver entradaSinPackLaboratorio2.js) y la oración de instrucciones que lo describe (ver promptsLaboratorio2FiscalAutonomaSinPack.js). Los maestros actuales NO se consultan.
//
// No toca PROMPT_8.8 ni el servicio de Laboratorio 2, no usa HFSQL ni PostgreSQL, no crea endpoints ni tablas, no modifica los artefactos históricos (sólo los lee) y
// no reintenta jamás. Sin OpenAI salvo con --ejecutar.
//
//   PREPARACIÓN (sin OpenAI; no lee .env ni la clave; sólo lectura de ejecuciones y PDFs):
//     node laboratorio2SinPackExperimento.mjs --documentos <raíz de documentos> [--resultados <laboratorio-2>] [--salida <carpeta>] [--casos lopez,giuseppe]
//   COMPARAR respuestas ya guardadas (sin OpenAI):
//     node laboratorio2SinPackExperimento.mjs --comparar [--salida <carpeta>] [--casos ...]
//   CONSULTA REAL (UNA llamada por caso, sólo con opción explícita y la huella del manifiesto revisado en la preparación):
//     node laboratorio2SinPackExperimento.mjs --documentos <raíz> --ejecutar --confirmar-manifiesto <huella> [--casos ...] [--tope-usd 0.5]
//
// Salida (por omisión ~/.ses-compras/experimentos/laboratorio-2-sin-pack, fuera del repositorio):
//   manifiesto-sin-pack.json                preparación: casos, huellas, auditoría de PackCompra, tokens y costo estimado
//   solicitud-sin-pack-<caso>.json          solicitud revisable (sin el PDF) que se enviaría
//   respuesta-sin-pack-<caso>.json          respuesta íntegra de Terra (sólo con --ejecutar)
//   comparacion-sin-pack-<caso>.json        diferencias renglón por renglón contra la ejecución de referencia de PROMPT_8.8
//   resumen-sin-pack.json                   resumen de todos los casos
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { revisarEstructuraFiscalIncertidumbre1 } from '../../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { auditarEntradaSinPack, construirEntradaSinPack, resumenEliminado } from '../../src/domain/laboratorioIa/entradaSinPackLaboratorio2.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 } from '../../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonoma.js'
import {
  HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, INSTRUCCIONES_PROMPT_8_8_SIN_PACK, VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK,
} from '../../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPack.js'

export const EMPRESA_ID = '603a6243-4c30-469d-a321-0f06fa0dbe7f'

// Ejecuciones de referencia: PROMPT_8.8 COMPLETADA con estructura válida. Se identifican por documento + ejecución + huella del PDF (se verifica todo antes de usarlas).
export const CASOS = Object.freeze([
  { clave: 'lopez', etiqueta: 'Mayorista López · FACTURA A 0006-00002169 (18 renglones)', documentoId: 'a5776ba2-41a8-4ebe-9b4b-6b6f93205cec', ejecucionId: 'd90155d3-e129-4cb1-be79-f535b45c868c', pdfSha256: '8ed141e780d60968b693db48dddf017957ded8093079903c50ea172d9741f67f' },
  { clave: 'rojo-87250', etiqueta: 'Jorge Antonio Rojo · FACTURA 0002-00087250 (9 renglones)', documentoId: 'c9441811-6894-45a3-b357-570ed1204eec', ejecucionId: '2173bcd4-16fa-4ed0-99b8-aa139957e73e', pdfSha256: null },
  { clave: 'rojo-86372', etiqueta: 'Rojo Distribuciones · FACTURA 0002-00086372 (18 renglones)', documentoId: '1e1e3c8b-59c5-4227-b99f-ab8f77951ea6', ejecucionId: 'd0640401-0db3-4bc5-8109-e03ce769e53f', pdfSha256: null },
  { clave: 'giuseppe', etiqueta: 'Giuseppe de la Toscana · FACTURA 0026-00073210, caso Flynn Paff (11 renglones)', documentoId: 'fe7f5caa-98af-45e1-9489-a441e75673fb', ejecucionId: '1aa9a115-263b-4925-8fe1-e36d113aa9b8', pdfSha256: null },
  { clave: 'baidist', etiqueta: 'BaiDist (BAI - EXPORT SA) · FACTURA 0013-00044198 (5 renglones)', documentoId: 'ed646cdc-6ef0-4bc6-b1b0-74fed8740bc3', ejecucionId: 'f6774151-0a2e-48f3-b86b-3a4100670ea8', pdfSha256: null },
  { clave: 'lincoln-254179', etiqueta: 'Lincoln Refrescos · FACTURA A 0004-00254179 (11 renglones)', documentoId: '5003c96d-99a1-4704-b8ba-da925f3c2935', ejecucionId: 'b4090a67-4723-4512-9343-2804582e6513', pdfSha256: null },
  { clave: 'lincoln-245643', etiqueta: 'Lincoln Refrescos · FACTURA 0004-00245643 (6 renglones)', documentoId: '2378f4bc-b86a-456a-86bf-a19bdc4d64f3', ejecucionId: '09782596-2b2c-4dfb-aebf-8813cd49b9b0', pdfSha256: null },
])

const sha256 = (dato) => createHash('sha256').update(dato).digest('hex')
const raizResultadosPorOmision = () => path.join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2')
const salidaPorOmision = () => path.join(homedir(), '.ses-compras', 'experimentos', 'laboratorio-2-sin-pack')
const CARACTERES_POR_TOKEN = 3.2

// ── Lectura de referencias (sólo lectura) ──────────────────────────────────────────────────────────────────────────────────────────────
export const cargarReferencia = async ({ raizResultados, caso, leer = (ruta) => readFile(ruta, 'utf8') }) => {
  const ruta = path.join(raizResultados, EMPRESA_ID, caso.documentoId, `${caso.ejecucionId}.json`)
  const ejecucion = JSON.parse(await leer(ruta))
  const falla = (motivo) => { throw new Error(`Referencia ${caso.clave} inválida: ${motivo}`) }
  if (ejecucion.ejecucionId !== caso.ejecucionId || ejecucion.documento?.id !== caso.documentoId) falla('no coincide con el documento / ejecución esperados')
  if (ejecucion.estado !== 'COMPLETADA' || ejecucion.estructura?.valida !== true) falla('no es una ejecución COMPLETADA con estructura válida')
  if (ejecucion.versiones?.instruccionesSha256 !== HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1) falla('no se ejecutó con PROMPT_8.8')
  if (ejecucion.solicitud?.instructions !== INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1) falla('las instrucciones guardadas no son las de PROMPT_8.8')
  if (caso.pdfSha256 != null && ejecucion.pdfEnviado?.sha256 !== caso.pdfSha256) falla('la huella del PDF no coincide')
  const textoEntrada = ejecucion.solicitud.input?.[0]?.content?.find(({ type }) => type === 'input_text')?.text
  if (typeof textoEntrada !== 'string' || sha256(textoEntrada) !== ejecucion.versiones.entradaSha256) falla('la entrada guardada no coincide con su huella')
  if (!textoEntrada.endsWith(JSON.stringify(ejecucion.entrada))) falla('la entrada guardada no es la que viajó a Terra')
  return { ruta, ejecucion }
}

// Busca el PDF por tamaño y huella en el almacenamiento de documentos (sólo lectura, sin base de datos).
export const localizarPdf = async ({ raizDocumentos, sha256: huella, bytes }) => {
  const recorrer = async (directorio) => {
    for (const entrada of await readdir(directorio, { withFileTypes: true })) {
      const ruta = path.join(directorio, entrada.name)
      if (entrada.isDirectory()) { const hallado = await recorrer(ruta); if (hallado) return hallado; continue }
      if ((await stat(ruta)).size !== bytes) continue
      const contenido = await readFile(ruta)
      if (sha256(contenido) === huella) return { ruta, bytes: contenido }
    }
    return null
  }
  const hallado = await recorrer(raizDocumentos)
  if (hallado == null) throw new Error(`No se encontró el PDF ${huella.slice(0, 10)}… en ${raizDocumentos}`)
  return hallado
}

// ── Solicitud ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const CABECERA_ENTRADA = 'JSON de la factura del PDF adjunto (OCR V2) y contexto SES:\n'
const contenido = ({ entrada, pdf }) => [
  { type: 'input_file', filename: `${pdf.sha256}.pdf`, file_data: `data:application/pdf;base64,${pdf.bytes.toString('base64')}`, detail: 'high' },
  { type: 'input_text', text: `${CABECERA_ENTRADA}${JSON.stringify(entrada)}` },
]
const revisable = (solicitud, pdf) => {
  const copia = structuredClone(solicitud)
  for (const parte of copia.input[0].content) if (parte.type === 'input_file') parte.file_data = `[PDF en base64: ${pdf.bytes.length} bytes, sha256 ${pdf.sha256}]`
  return copia
}

// Prepara UN caso: entrada sin PackCompra, auditoría, solicitud y estimación. No usa red.
export const prepararCaso = ({ caso, ejecucion, pdf }) => {
  const original = ejecucion.entrada
  const entrada = construirEntradaSinPack(original)
  const auditoria = auditarEntradaSinPack({ original, sinPack: entrada })
  if (!auditoria.ok) throw new Error(`Caso ${caso.clave}: la auditoría de PackCompra falló: ${auditoria.hallazgos.join('; ')}`)
  const base = ejecucion.solicitud
  const solicitud = {
    model: base.model,
    reasoning: base.reasoning,
    instructions: INSTRUCCIONES_PROMPT_8_8_SIN_PACK,
    input: [{ role: 'user', content: contenido({ entrada, pdf }) }],
    text: base.text,
    max_output_tokens: base.max_output_tokens,
    store: base.store,
  }
  // Lo único que puede diferir de la solicitud original: instrucciones y entrada. Todo lo demás (modelo, razonamiento, esquema, tope) es idéntico.
  const sinCambios = ['model', 'reasoning', 'text', 'max_output_tokens', 'store'].every((clave) => JSON.stringify(base[clave]) === JSON.stringify(solicitud[clave]))
  if (!sinCambios) throw new Error(`Caso ${caso.clave}: la solicitud difiere de la original en algo más que instrucciones y entrada`)
  const textoOriginal = base.input[0].content.find(({ type }) => type === 'input_text').text
  const textoNuevo = solicitud.input[0].content.find(({ type }) => type === 'input_text').text
  const caracteresEliminados = textoOriginal.length - textoNuevo.length + (INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1.length - INSTRUCCIONES_PROMPT_8_8_SIN_PACK.length)
  const tokensEliminados = Math.max(0, Math.round(caracteresEliminados / CARACTERES_POR_TOKEN))
  const tokensEntrada = Math.max(0, (ejecucion.metricas?.tokens?.entrada ?? 0) - tokensEliminados)
  const tokensSalida = ejecucion.metricas?.tokens?.salida ?? 0
  const tarifa = ejecucion.metricas?.costo?.tarifaUsdPorMillon ?? { entrada: 1, salida: 5 }
  const usd = (entradaT, salidaT) => Math.round(((entradaT * tarifa.entrada + salidaT * tarifa.salida) / 1_000_000) * 10_000) / 10_000
  const solicitudRevisable = revisable(solicitud, pdf)
  return {
    caso,
    entrada,
    solicitud,
    solicitudRevisable,
    auditoria,
    eliminado: resumenEliminado(original),
    huellas: {
      instruccionesSinPackSha256: HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK,
      entradaSinPackSha256: sha256(textoNuevo),
      entradaOriginalSha256: ejecucion.versiones.entradaSha256,
      pdfSha256: pdf.sha256,
      solicitudSinPackSha256: sha256(JSON.stringify(solicitudRevisable)),
    },
    estimacion: {
      tokensEntradaReferencia: ejecucion.metricas?.tokens?.entrada ?? null,
      tokensEntradaEliminadosAprox: tokensEliminados,
      tokensEntradaEstimados: tokensEntrada,
      tokensSalidaReferencia: tokensSalida,
      usdReferencia: ejecucion.metricas?.costoEstimadoUsd ?? null,
      usdEstimado: usd(tokensEntrada, tokensSalida),
      usdBandaAlta: usd(tokensEntrada, Math.round(tokensSalida * 1.3)),
      tarifaUsdPorMillon: tarifa,
    },
  }
}

export const construirManifiesto = (preparados) => {
  const casos = preparados.map(({ caso, huellas, estimacion, auditoria, eliminado }) => ({
    clave: caso.clave, etiqueta: caso.etiqueta, documentoId: caso.documentoId, ejecucionReferenciaId: caso.ejecucionId, huellas, estimacion, auditoriaPackCompra: auditoria, eliminado,
  }))
  const total = (clave) => Math.round(casos.reduce((suma, c) => suma + (c.estimacion[clave] ?? 0), 0) * 10_000) / 10_000
  const cuerpo = {
    version: 'EXPERIMENTO_PROMPT_8_8_SIN_PACK_1',
    instrucciones: { version: VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, sha256: HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, referencia88Sha256: HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 },
    casos,
    totales: { usdReferencia: total('usdReferencia'), usdEstimado: total('usdEstimado'), usdBandaAlta: total('usdBandaAlta'), llamadas: casos.length },
  }
  return { ...cuerpo, manifiestoSha256: sha256(JSON.stringify(cuerpo)) }
}

// ── Comparación contra la ejecución de referencia ─────────────────────────────────────────────────────────────────────────────────────────
const CAMPOS_RENGLON = ['cantidadFisica', 'costoUnitarioFisico', 'netoLinea', 'impuestoInterno', 'tipoRenglon']
// Impuestos del renglón (fiscalLinea): también cuentan para que un renglón sea «idéntico». Comparación numérica ("21" y "21.00" son el mismo valor); la procedencia y la evidencia en texto no se comparan.
const CAMPOS_FISCALES = Object.freeze([
  ['fiscalLinea.ivaAlicuota', (r) => r.fiscalLinea?.iva?.alicuota],
  ['fiscalLinea.ivaBase', (r) => r.fiscalLinea?.iva?.base],
  ['fiscalLinea.ivaImporte', (r) => r.fiscalLinea?.iva?.importe],
  ['fiscalLinea.iclItc', (r) => r.fiscalLinea?.iclItc?.importe],
  ['fiscalLinea.idc', (r) => r.fiscalLinea?.idc?.importe],
  ['fiscalLinea.otroImpuestoInterno', (r) => r.fiscalLinea?.otroImpuestoInterno?.importe],
])
const decimal = (valor) => (typeof valor === 'string' && /^-?\d+(\.\d+)?$/.test(valor) ? Number(valor) : null)
const mismoValor = (a, b) => ((a ?? null) === (b ?? null)) || (decimal(a) != null && decimal(b) != null && decimal(a) === decimal(b))
const cercano = (a, b, tolerancia) => decimal(a) != null && decimal(b) != null && Math.abs(decimal(a) - decimal(b)) <= tolerancia
const alternativas = (renglon) => (renglon?.alternativasCantidad == null ? null : renglon.alternativasCantidad.map(({ cantidadFisica, costoUnitarioFisico }) => `${cantidadFisica}@${costoUnitarioFisico}`))

export const compararRespuestas = ({ referencia, nueva }) => {
  const porLinea = (json) => new Map((json?.renglones ?? []).map((renglon) => [renglon.numeroLinea, renglon]))
  const a = porLinea(referencia)
  const b = porLinea(nueva)
  const renglones = [...a.keys()].map((numeroLinea) => {
    const r = a.get(numeroLinea)
    const n = b.get(numeroLinea)
    if (n == null) return { numeroLinea, ausente: true, identico: false }
    const diferencias = CAMPOS_RENGLON.filter((campo) => !mismoValor(r[campo], n[campo])).map((campo) => ({
      campo, referencia: r[campo], sinPack: n[campo], dentroDeCentavo: campo === 'cantidadFisica' || campo === 'tipoRenglon' ? false : cercano(r[campo], n[campo], 0.01),
    }))
    for (const [campo, leer] of CAMPOS_FISCALES) {
      if (!mismoValor(leer(r), leer(n))) diferencias.push({ campo, referencia: leer(r) ?? null, sinPack: leer(n) ?? null, dentroDeCentavo: cercano(leer(r), leer(n), 0.01) })
    }
    const altRef = alternativas(r)
    const altNueva = alternativas(n)
    return {
      numeroLinea,
      articuloSesId: r.articuloSesId,
      identico: diferencias.length === 0 && JSON.stringify(altRef) === JSON.stringify(altNueva) && r.articuloSesId === n.articuloSesId,
      cantidadFisicaIgual: mismoValor(r.cantidadFisica, n.cantidadFisica),
      diferencias,
      alternativas: { referencia: altRef, sinPack: altNueva, estado: altRef == null && altNueva == null ? 'AMBAS_SIN_ALTERNATIVAS' : altRef != null && altNueva != null ? (JSON.stringify(altRef) === JSON.stringify(altNueva) ? 'IGUALES' : 'DISTINTAS') : altNueva != null ? 'NUEVAS_EN_SIN_PACK' : 'PERDIDAS_EN_SIN_PACK' },
    }
  })
  const extras = [...b.keys()].filter((numeroLinea) => !a.has(numeroLinea))
  const total = (json) => json?.resultadoFiscal?.total?.importe ?? null
  const netos = (json) => json?.resultadoFiscal?.netos?.sumaNetosRenglones ?? null
  const conAusentes = renglones.filter((r) => r.ausente)
  const resumen = {
    renglones: renglones.length,
    identicos: renglones.filter((r) => r.identico).length,
    conDiferencias: renglones.filter((r) => !r.identico).length,
    cantidadFisicaIgual: renglones.filter((r) => r.cantidadFisicaIgual).length,
    cantidadFisicaDistinta: renglones.filter((r) => r.cantidadFisicaIgual === false).length,
    alternativasNuevas: renglones.filter((r) => r.alternativas?.estado === 'NUEVAS_EN_SIN_PACK').length,
    alternativasPerdidas: renglones.filter((r) => r.alternativas?.estado === 'PERDIDAS_EN_SIN_PACK').length,
    renglonesAusentes: conAusentes.length,
    renglonesExtra: extras.length,
    totalIgual: mismoValor(total(referencia), total(nueva)),
    totalReferencia: total(referencia),
    totalSinPack: total(nueva),
    sumaNetosIgual: mismoValor(netos(referencia), netos(nueva)),
  }
  return { resumen, renglones }
}

// ── Consulta real (sólo con --ejecutar): UNA llamada por caso, sin reintentos ────────────────────────────────────────────────────────────────
export const ejecutarCaso = async ({ cliente, solicitud, obtenerTexto, ahora = () => Date.now() }) => {
  const inicio = ahora()
  const response = await cliente.responses.create(solicitud)
  const texto = obtenerTexto(response)
  let json = null
  try { json = JSON.parse(texto) } catch { /* se conserva el texto; la revisión estructural lo informa */ }
  return {
    respuestaProveedor: { id: response.id ?? null, estado: response.status ?? null, modelo: response.model ?? null, requestId: response._request_id ?? null },
    uso: response.usage ?? null,
    duracionMs: ahora() - inicio,
    texto,
    json,
  }
}

export const revisarEstructura = ({ json, entrada }) => revisarEstructuraFiscalIncertidumbre1({ json, entrada })

// Compuerta de la consulta real: sin la huella exacta del manifiesto revisado, o con un costo estimado sobre el tope, NO se hace ninguna llamada.
export const verificarConfirmacion = ({ manifiesto, confirmada, topeUsd = 0.5 }) => {
  if (confirmada !== manifiesto.manifiestoSha256) throw new Error('La huella del manifiesto no coincide: revisá la preparación y confirmá la huella vigente. No se hizo ninguna llamada.')
  if (!(manifiesto.totales.usdBandaAlta <= topeUsd)) throw new Error(`El costo estimado (banda alta ${manifiesto.totales.usdBandaAlta} USD) supera el tope ${topeUsd} USD. No se hizo ninguna llamada.`)
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const opcion = (nombre) => { const i = process.argv.indexOf(nombre); return i < 0 ? null : process.argv[i + 1] }
const bandera = (nombre) => process.argv.includes(nombre)
const escribir = (ruta, dato) => writeFile(ruta, `${JSON.stringify(dato, null, 2)}\n`, { flag: 'w' })

const seleccionar = () => {
  const claves = opcion('--casos')?.split(',').map((c) => c.trim()).filter(Boolean)
  const casos = claves ? CASOS.filter((caso) => claves.includes(caso.clave)) : [...CASOS]
  if (casos.length === 0 || (claves && casos.length !== claves.length)) throw new Error(`Casos no reconocidos. Disponibles: ${CASOS.map((c) => c.clave).join(', ')}`)
  return casos
}

const prepararTodos = async ({ casos, raizResultados, raizDocumentos }) => {
  const preparados = []
  for (const caso of casos) {
    const { ejecucion } = await cargarReferencia({ raizResultados, caso })
    const { bytes } = await localizarPdf({ raizDocumentos, sha256: ejecucion.pdfEnviado.sha256, bytes: ejecucion.pdfEnviado.tamanoBytes })
    preparados.push({ ...prepararCaso({ caso, ejecucion, pdf: { sha256: ejecucion.pdfEnviado.sha256, bytes } }), referencia: ejecucion })
  }
  return preparados
}

const principal = async () => {
  const raizResultados = opcion('--resultados') ?? raizResultadosPorOmision()
  const salida = opcion('--salida') ?? salidaPorOmision()
  const casos = seleccionar()
  await mkdir(salida, { recursive: true })

  if (bandera('--comparar')) {
    const resumen = []
    for (const caso of casos) {
      const { ejecucion } = await cargarReferencia({ raizResultados, caso })
      const respuesta = JSON.parse(await readFile(path.join(salida, `respuesta-sin-pack-${caso.clave}.json`), 'utf8'))
      const comparacion = compararRespuestas({ referencia: ejecucion.respuestaOriginal.json, nueva: respuesta.json })
      await escribir(path.join(salida, `comparacion-sin-pack-${caso.clave}.json`), { caso: caso.clave, ...comparacion })
      resumen.push({ caso: caso.clave, ...comparacion.resumen })
    }
    await escribir(path.join(salida, 'resumen-sin-pack.json'), resumen)
    console.table(resumen)
    return
  }

  const raizDocumentos = opcion('--documentos') ?? process.env.SES_DOCUMENT_STORAGE_ROOT
  if (!raizDocumentos) throw new Error('Indicá la raíz de documentos con --documentos <ruta> (sólo lectura)')
  const preparados = await prepararTodos({ casos, raizResultados, raizDocumentos })
  const manifiesto = construirManifiesto(preparados)

  if (!bandera('--ejecutar')) {
    for (const p of preparados) await escribir(path.join(salida, `solicitud-sin-pack-${p.caso.clave}.json`), p.solicitudRevisable)
    await escribir(path.join(salida, 'manifiesto-sin-pack.json'), manifiesto)
    console.log(`Preparación lista en ${salida}`)
    console.log(JSON.stringify({ casos: manifiesto.casos.map((c) => ({ caso: c.clave, auditoria: c.auditoriaPackCompra.ok, usdEstimado: c.estimacion.usdEstimado })), totales: manifiesto.totales, manifiestoSha256: manifiesto.manifiestoSha256 }, null, 2))
    console.log('Para ejecutar (UNA llamada por caso): --ejecutar --confirmar-manifiesto <manifiestoSha256>')
    return
  }

  verificarConfirmacion({ manifiesto, confirmada: opcion('--confirmar-manifiesto'), topeUsd: Number(opcion('--tope-usd') ?? '0.5') })
  const [{ obtenerOpenAIIntegralConfig }, { crearClienteOpenAIContextual }, { obtenerTextoEstructurado }] = await Promise.all([
    import('../../src/config/openaiIntegralConfig.js'), import('../../src/services/clienteOpenAIContextual.js'), import('../../src/services/extractorDocumentoCompras.js'),
  ])
  const config = obtenerOpenAIIntegralConfig()
  if (!config.apiKey) throw new Error('La IA no está configurada (sin clave): no se hizo ninguna llamada.')
  const resumen = []
  for (const p of preparados) {
    const cfg = p.referencia.configuracion ?? {}
    const cliente = crearClienteOpenAIContextual({ apiKey: config.apiKey, timeoutMs: cfg.timeoutMs, transporteTimeoutMs: cfg.transporteTimeoutMs })
    let ejecutada
    try {
      ejecutada = await ejecutarCaso({ cliente, solicitud: p.solicitud, obtenerTexto: obtenerTextoEstructurado })
    } finally {
      await cliente.cerrar?.()?.catch?.(() => {})
    }
    const estructura = ejecutada.json == null ? { valida: false, errores: ['La respuesta no es JSON'] } : revisarEstructura({ json: ejecutada.json, entrada: p.entrada })
    await escribir(path.join(salida, `respuesta-sin-pack-${p.caso.clave}.json`), { caso: p.caso.clave, huellas: p.huellas, ...ejecutada, estructura })
    const comparacion = compararRespuestas({ referencia: p.referencia.respuestaOriginal.json, nueva: ejecutada.json })
    await escribir(path.join(salida, `comparacion-sin-pack-${p.caso.clave}.json`), { caso: p.caso.clave, estructura, ...comparacion })
    resumen.push({ caso: p.caso.clave, estructuraValida: estructura.valida, tokens: ejecutada.uso?.total_tokens ?? null, ...comparacion.resumen })
  }
  await escribir(path.join(salida, 'resumen-sin-pack.json'), resumen)
  console.table(resumen)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  principal().catch((error) => { console.error(`ERROR: ${error.message}`); process.exitCode = 1 })
}
export const __archivo = fileURLToPath(import.meta.url)
