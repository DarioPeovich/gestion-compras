// Experimento A/B (Trafigura/Puma A 01111-00197635): Terra low con OCR V2 (referencia A) vs Terra low con PDF original + extracción mínima de Luna (B).
// Repite los experimentos de Lincoln y Baidist (que NO se modifican) y reutiliza de Lincoln la entrada B, la solicitud, la auditoría de fugas, la comparación
// (columna + concepto + valor, tolerancias existentes) y la ejecución de una sola llamada. Particularidades de esta factura, resueltas SIN reglas económicas:
//  - los renglones no tienen código impreso (Luna: AUSENTE ⇔ A: null);
//  - Luna transcribe las cantidades literales en formato argentino («45.772,000») y A las guarda normalizadas («45772.000»): para verificar la IDENTIDAD
//    del renglón se compara el número, sin cambiar lo que se envía a Terra (que recibe el literal de Luna);
//  - el flete es CONCEPTO: sin artículo SES ni PackCompra;
//  - los impuestos (IVA, ITC, IDC) los interpreta Terra desde el PDF; el código SES no contiene fórmulas de combustibles.
// Aislado: sólo LEE archivos experimentales y el PDF; sin bases de datos, HFSQL, OCR ni endpoints. Sin reintentos ni fallback.
//
//   Preparación local (SIN OpenAI):  node scripts/experimentos/abTerraLunaTrafigura.mjs
//   Consulta real (una llamada):     node scripts/experimentos/abTerraLunaTrafigura.mjs --ejecutar --confirmar-solicitud <huella>
//
// Resultados: ~/.ses-compras/experimentos/ab-terra-luna-trafigura/ (carpeta nueva por ejecución; nunca sobrescribe).
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import Decimal from 'decimal.js'

import { preciosLaboratorio2 } from '../../src/config/laboratorioIaConfig.js'
import { crearClienteOpenAIContextual } from '../../src/services/clienteOpenAIContextual.js'
import {
  ENCABEZADO_ENTRADA_B, MODELO_B, TIMEOUT_MS_B, TRANSPORTE_TIMEOUT_MS_B, auditarSolicitudB, construirEntradaB, construirSolicitudB, ejecutarAB, huellaSolicitudB,
  solicitudRevisable, textoComparacion,
} from './abTerraLunaLincoln.mjs'
import { INSTRUCCIONES_PROMPT_3 } from '../../src/domain/laboratorioIa/promptsLaboratorio2.js'
import { PROMPT_3_SHA256 } from './abTerraLunaBaidist.mjs'
import { validarExtraccionOcrMinimo } from './contratoOcrMinimoLuna.js'

export const PDF_SHA256_TRAFIGURA = '42d18c4fd5679750433c6f974c2357574880a43349ea8d899b699a50dcfd22ca'
export const LUNA_EXTRACCION_SHA256 = 'df31b9f0e6d8e17f5e5854ee467e53a9b0608f40be05cbb6040d6f048b53a72d'
export const REFERENCIA_A_SHA256 = '1359f2bac1e455ea722ea8416e71bf30c37033d6016f26a5e07f3c2eae5116ca'
export const RENGLONES_TRAFIGURA = 4

const RAIZ = path.join(homedir(), '.ses-compras')
export const RUTA_PDF_TRAFIGURA = 'D:\\SES_Documentos\\603a6243-4c30-469d-a321-0f06fa0dbe7f\\documentos\\2026\\11\\d2479e39-43bd-458f-859c-63dede2833dd.pdf'
export const RUTA_LUNA_TRAFIGURA = path.join(RAIZ, 'experimentos', 'ocr-minimo-luna', 'trafigura-2026-11-11T20-15-58-783Z-42d18c4f')
export const RUTA_REFERENCIA_A_TRAFIGURA = path.join(RAIZ, 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f', 'd2479e39-43bd-458f-859c-63dede2833dd', '9eac1c73-965e-4692-bdbf-98946ea675d6.json')
export const RAIZ_RESULTADOS_TRAFIGURA = path.join(RAIZ, 'experimentos', 'ab-terra-luna-trafigura')

const sha256 = (datos) => createHash('sha256').update(datos).digest('hex')
const igualTexto = (a, b) => typeof a === 'string' && typeof b === 'string' && a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

export const leerPdfTrafigura = async (ruta = RUTA_PDF_TRAFIGURA) => {
  const bytes = await readFile(ruta)
  const huella = sha256(bytes)
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('El archivo no es un PDF')
  if (huella !== PDF_SHA256_TRAFIGURA) throw new Error(`El PDF no es el de Trafigura A 01111-00197635 (sha256 ${huella})`)
  return { ruta, bytes, sha256: huella, tamanoBytes: bytes.length }
}

// Referencia A: Terra low con OCR V2. El flete (renglón 1) no tiene artículo SES ni PackCompra: así debe seguir.
export const cargarReferenciaATrafigura = async (ruta = RUTA_REFERENCIA_A_TRAFIGURA, { sha256Esperado = REFERENCIA_A_SHA256 } = {}) => {
  const bytes = await readFile(ruta)
  const huella = sha256(bytes)
  const a = JSON.parse(bytes.toString('utf8'))
  const errores = []
  if (huella !== sha256Esperado) errores.push(`el archivo de la referencia A cambió (sha256 ${huella})`)
  if (a.estado !== 'COMPLETADA') errores.push(`la referencia A no está COMPLETADA (${a.estado})`)
  if (a.metricas?.modeloUtilizado !== MODELO_B || a.metricas?.razonamientoUtilizado !== 'low') errores.push('la referencia A no es Terra low')
  if (a.versiones?.instruccionesSha256 !== PROMPT_3_SHA256) errores.push('la referencia A no usó LABORATORIO_2_PROMPT_3')
  if (a.documento?.pdf?.sha256 !== PDF_SHA256_TRAFIGURA || a.versiones?.pdfSha256 !== PDF_SHA256_TRAFIGURA) errores.push('la referencia A es de otro PDF')
  if (a.respuestaOriginal?.json?.renglones?.length !== RENGLONES_TRAFIGURA) errores.push(`la referencia A no tiene ${RENGLONES_TRAFIGURA} renglones`)
  if (a.entrada?.conocidoPorSes?.articulosPorRenglon?.length !== RENGLONES_TRAFIGURA) errores.push('la referencia A no tiene la ficha SES de los 4 renglones')
  if (a.entrada?.confirmadoPorOperador?.renglones?.length !== RENGLONES_TRAFIGURA - 1) errores.push('la referencia A no tiene los 3 PackCompra confirmados')
  if (errores.length > 0) throw new Error(`Referencia A inválida: ${errores.join('; ')}`)
  return Object.defineProperty(a, 'sha256Archivo', { value: huella, enumerable: false })
}

export const cargarLunaTrafigura = async (directorio = RUTA_LUNA_TRAFIGURA, { sha256Esperado = LUNA_EXTRACCION_SHA256 } = {}) => {
  const bytesExtraccion = await readFile(path.join(directorio, 'extraccion.json'))
  const huella = sha256(bytesExtraccion)
  const metricas = JSON.parse(await readFile(path.join(directorio, 'metricas.json'), 'utf8'))
  const extraccion = JSON.parse(bytesExtraccion.toString('utf8'))
  const errores = []
  if (huella !== sha256Esperado) errores.push(`la extracción Luna cambió (sha256 ${huella})`)
  if (metricas.estado !== 'COMPLETADA' || metricas.modeloUtilizado !== 'gpt-6-luna') errores.push('la extracción Luna no está COMPLETADA con gpt-6-luna')
  if (metricas.sha256 !== PDF_SHA256_TRAFIGURA) errores.push('la extracción Luna es de otro PDF')
  const validacion = validarExtraccionOcrMinimo(extraccion)
  if (!validacion.ok) errores.push(...validacion.errores.map((e) => `Luna: ${e}`))
  if (validacion.renglones !== RENGLONES_TRAFIGURA) errores.push(`Luna no tiene ${RENGLONES_TRAFIGURA} renglones`)
  if (errores.length > 0) throw new Error(`Extracción Luna inválida: ${errores.join('; ')}`)
  return { directorio, metricas, extraccion, sha256Extraccion: huella }
}

// Número impreso en formato argentino («45.772,000») o ya normalizado («45772.000») → Decimal. Sólo para verificar identidad; nunca para calcular.
export const numeroImpreso = (texto, normalizadoA) => {
  if (typeof texto !== 'string') return null
  if (texto === normalizadoA) return new Decimal(texto)
  if (/^\d{1,3}(\.\d{3})*,\d+$/.test(texto) || /^\d+,\d+$/.test(texto)) return new Decimal(texto.replace(/\./g, '').replace(',', '.'))
  return null
}

// Los 4 renglones de Luna deben corresponder a los de A: orden, código (ambos ausentes o iguales), descripción, cantidad (mismo número), unidad y
// clasificación coherente (CONCEPTO ⇔ sin artículo SES ni PackCompra; ARTICULO ⇔ con ambos). También se contrastan CUIT y número de comprobante.
export const verificarCorrespondenciaTrafigura = ({ luna, referenciaA }) => {
  const errores = []
  const lineasA = referenciaA.entrada.observadoEnDocumento.renglones
  const lineasLuna = luna.extraccion.renglones
  const articulos = referenciaA.entrada.conocidoPorSes.articulosPorRenglon
  const packs = new Map(referenciaA.entrada.confirmadoPorOperador.renglones.map((r) => [r.numeroLinea, r]))
  const matchingA = new Map((referenciaA.matching ?? []).map((r) => [r.numeroLinea, r]))
  const comprobanteA = referenciaA.documento.comprobante
  const { proveedor, comprobante } = luna.extraccion
  if (proveedor.cuit.valor !== referenciaA.documento.proveedorImpreso?.cuit) errores.push(`CUIT ${proveedor.cuit.valor} ≠ ${referenciaA.documento.proveedorImpreso?.cuit}`)
  if (Number(comprobante.puntoVenta.valor) !== comprobanteA.puntoVenta || Number(comprobante.numero.valor) !== comprobanteA.numero) errores.push(`comprobante ${comprobante.puntoVenta.valor}-${comprobante.numero.valor} ≠ ${comprobanteA.puntoVenta}-${comprobanteA.numero}`)
  if (lineasLuna.length !== lineasA.length) errores.push(`cantidad de renglones distinta (Luna ${lineasLuna.length}, A ${lineasA.length})`)
  const detalle = lineasA.map((a, i) => {
    const l = lineasLuna[i]
    const fallas = []
    const articulo = articulos[i]
    const pack = packs.get(a.numeroLinea)
    if (l == null) fallas.push('no existe en Luna')
    else {
      if (l.orden !== a.numeroLinea) fallas.push(`orden ${l.orden} ≠ ${a.numeroLinea}`)
      if (a.codigoImpreso == null ? l.codigo.estado !== 'AUSENTE' : (l.codigo.estado !== 'LEGIBLE' || l.codigo.valor !== a.codigoImpreso)) fallas.push(`código ${l.codigo.valor ?? l.codigo.estado} ≠ ${a.codigoImpreso ?? 'ausente'}`)
      if (l.descripcion.estado !== 'LEGIBLE' || !igualTexto(l.descripcion.valor, a.descripcionImpresa)) fallas.push(`descripción "${l.descripcion.valor}" ≠ "${a.descripcionImpresa}"`)
      const cantidadLuna = l.cantidad.estado === 'LEGIBLE' ? numeroImpreso(l.cantidad.valor, a.cantidadImpresa) : null
      if (cantidadLuna == null || !cantidadLuna.eq(new Decimal(a.cantidadImpresa))) fallas.push(`cantidad ${l.cantidad.valor} ≠ ${a.cantidadImpresa}`)
      if ((a.unidadImpresa ?? null) !== (l.unidad.estado === 'LEGIBLE' ? l.unidad.valor : null)) fallas.push(`unidad ${l.unidad.valor} ≠ ${a.unidadImpresa}`)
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
    return {
      numeroLinea: a.numeroLinea, clasificacion: l?.clasificacion ?? null, descripcion: a.descripcionImpresa, cantidadLuna: l?.cantidad?.valor ?? null, cantidadA: a.cantidadImpresa, unidad: a.unidadImpresa ?? null,
      articuloSesId: articulo?.articuloSesId ?? null, packCompra: pack?.packCompraConfirmadoRevision ?? null, ok: fallas.length === 0,
    }
  })
  return { ok: errores.length === 0, errores, detalle }
}

// Auditoría de fugas de Lincoln + tres refuerzos propios de esta factura, cuyas columnas económicas (PRECIO/UNI = columna 3, %IVA = 5…) no están
// todas por encima de la columna 4 y cuyos valores impresos usan formato argentino («9.874.857,44»), que el filtro de Lincoln no reconoce:
//  1. todas las celdas de columnas económicas se tratan como prohibidas (se les asigna una columna alta en una COPIA de la referencia);
//  2. los valores impresos con coma decimal de esas celdas se buscan literalmente en instrucciones y texto de entrada;
//  3. los encabezados económicos de OCR V2 se rechazan aunque aparezcan aislados (ver más abajo).
export const auditarSolicitudTrafigura = ({ solicitud, referenciaA }) => {
  const copia = structuredClone(referenciaA)
  const economicas = new Set(copia.entrada.observadoEnDocumento.columnas.filter((c) => c.columnaEconomica).map((c) => c.ordenColumna))
  const literales = new Set()
  for (const r of copia.entrada.observadoEnDocumento.renglones) {
    for (const c of r.celdas) {
      if (!economicas.has(c.ordenColumna)) continue
      if (typeof c.valorImpreso === 'string' && /,\d{2,}$/.test(c.valorImpreso)) literales.add(c.valorImpreso)
      c.ordenColumna = 99
    }
  }
  const base = auditarSolicitudB({ solicitud, referenciaA: copia })
  const errores = [...base.errores]
  const texto = solicitud.input[0].content.find((p) => p.type === 'input_text').text
  const todo = `${solicitud.instructions}\n${texto}`
  const escapar = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const literal of literales) {
    if (new RegExp(`(?<![0-9.,])${escapar(literal)}(?![0-9]|[.,][0-9])`).test(todo)) errores.push(`la solicitud contiene el valor impreso económico "${literal}" de OCR V2`)
  }
  // 3. Encabezados económicos de OCR V2 (sólo los realmente presentes en la evidencia de esta factura: PRECIO/UNI, IMPORTE, %IVA, IVA, ITC, IDC),
  //    aunque aparezcan aislados, sin ningún importe. Como las instrucciones aprobadas nombran legítimamente «IVA», «ITC» o «IDC», cada parte se compara
  //    con su texto de referencia aprobado: la solicitud no puede contener MÁS apariciones de un encabezado que ese texto (para PRECIO/UNI, ninguna).
  for (const encabezado of encabezadosEconomicos(copia)) {
    const aparece = (t) => contarEncabezado(t, encabezado)
    if (aparece(solicitud.instructions) > aparece(INSTRUCCIONES_PROMPT_3)) errores.push(`las instrucciones contienen el encabezado económico "${encabezado}" de OCR V2`)
    if (aparece(texto) > aparece(ENCABEZADO_ENTRADA_B)) errores.push(`el texto de entrada contiene el encabezado económico "${encabezado}" de OCR V2`)
  }
  return { ok: errores.length === 0, errores }
}

// Encabezados de las columnas económicas de la evidencia OCR V2 (y sus agrupadores, si existen): el catálogo sale de la propia referencia A.
export const encabezadosEconomicos = (referenciaA) => [...new Set(referenciaA.entrada.observadoEnDocumento.columnas
  .filter((c) => c.columnaEconomica)
  .flatMap((c) => [c.encabezadoImpreso, c.encabezadoGrupoImpreso])
  .filter((e) => typeof e === 'string' && e.trim() !== '')
  .map((e) => e.trim()))]
// Apariciones del encabezado como palabra completa (sin distinguir mayúsculas): «iva» no cuenta dentro de «alicuotaIva» ni «importe» dentro de «importes».
const contarEncabezado = (texto, encabezado) => {
  const e = encabezado.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return (String(texto).match(new RegExp(`(?<![\\p{L}\\p{N}])${e}(?![\\p{L}\\p{N}])`, 'giu')) ?? []).length
}

export const prepararTrafigura = async ({ rutaPdf = RUTA_PDF_TRAFIGURA, rutaLuna = RUTA_LUNA_TRAFIGURA, rutaReferenciaA = RUTA_REFERENCIA_A_TRAFIGURA, huellas = {} } = {}) => {
  const pdf = await leerPdfTrafigura(rutaPdf)
  const referenciaA = await cargarReferenciaATrafigura(rutaReferenciaA, huellas.referenciaA == null ? undefined : { sha256Esperado: huellas.referenciaA })
  const luna = await cargarLunaTrafigura(rutaLuna, huellas.luna == null ? undefined : { sha256Esperado: huellas.luna })
  const correspondencia = verificarCorrespondenciaTrafigura({ luna, referenciaA })
  if (!correspondencia.ok) throw new Error(`Se detiene la preparación: discrepancia de identidad entre Luna y la referencia A:\n - ${correspondencia.errores.join('\n - ')}`)
  const entrada = construirEntradaB({ luna, referenciaA })
  const solicitud = construirSolicitudB({ entrada, pdf })
  const auditoria = auditarSolicitudTrafigura({ solicitud, referenciaA })
  if (!auditoria.ok) throw new Error(`Se detiene la preparación: la solicitud B contiene información no permitida:\n - ${auditoria.errores.join('\n - ')}`)
  return { pdf, referenciaA, luna, correspondencia, entrada, solicitud, revisable: solicitudRevisable(solicitud, pdf), huella: huellaSolicitudB(solicitud, pdf), auditoria }
}

// La consulta real sólo se ejecuta si la huella confirmada es exactamente la de la solicitud preparada. Una sola llamada; sin reintentos.
export const exigirHuellaConfirmada = (confirmada, huella) => {
  if (typeof confirmada !== 'string' || confirmada !== huella) throw new Error(`La huella confirmada (${confirmada}) no es la de la solicitud actual (${huella}): la consulta no se ejecutó`)
}
export const ejecutarTrafigura = async ({ preparado, huellaConfirmada, cliente, tarifa, raiz = RAIZ_RESULTADOS_TRAFIGURA, ...resto }) => {
  exigirHuellaConfirmada(huellaConfirmada, preparado.huella)
  return ejecutarAB({ preparado, cliente, tarifa, raiz, ...resto })
}

const opcion = (argv, nombre) => { const i = argv.indexOf(nombre); return i < 0 ? null : argv[i + 1] ?? null }

const principal = async () => {
  const argv = process.argv.slice(2)
  const preparado = await prepararTrafigura({ rutaPdf: opcion(argv, '--pdf') ?? RUTA_PDF_TRAFIGURA, rutaLuna: opcion(argv, '--luna') ?? RUTA_LUNA_TRAFIGURA, rutaReferenciaA: opcion(argv, '--referencia') ?? RUTA_REFERENCIA_A_TRAFIGURA })
  const { pdf, huella, correspondencia, entrada, luna, referenciaA } = preparado
  console.log('Trafigura A 01111-00197635 · experimento A/B (Terra con OCR V2 vs Terra con Luna mínimo)')
  console.log(`OK PDF ${pdf.tamanoBytes} bytes, sha256 ${pdf.sha256}`)
  console.log(`OK Luna ${luna.directorio} · extraccion.json sha256 ${luna.sha256Extraccion}`)
  console.log(`OK referencia A ${RUTA_REFERENCIA_A_TRAFIGURA} · sha256 ${referenciaA.sha256Archivo}`)
  console.log(`OK ${correspondencia.detalle.length}/${RENGLONES_TRAFIGURA} renglones de Luna = renglones de A (orden, código, descripción, cantidad, unidad, clasificación)`)
  for (const d of correspondencia.detalle) console.log(`   ${d.numeroLinea}. ${d.clasificacion} · ${d.descripcion} · cant ${d.cantidadLuna} (A ${d.cantidadA}) ${d.unidad ?? ''} · artículo SES ${d.articuloSesId ?? 'ninguno'} · pack ${d.packCompra ?? 'ninguno'}`)
  console.log(`OK ${entrada.conocidoPorSes.articulosPorRenglon.filter((a) => a.articuloSesId != null).length} artículos SES y ${entrada.confirmadoPorOperador.renglones.length} PackCompra recuperados de la referencia A (el flete no lleva artículo)`)
  console.log('OK auditoría: la solicitud B no contiene OCR V2 económico ni resultados de A (instrucciones y texto de entrada)')
  console.log(`Modelo ${MODELO_B} · razonamiento low · huella de la solicitud ${huella}`)
  await mkdir(RAIZ_RESULTADOS_TRAFIGURA, { recursive: true })
  const rutaSolicitud = path.join(RAIZ_RESULTADOS_TRAFIGURA, `solicitud-${huella.slice(0, 16)}.json`)
  await writeFile(rutaSolicitud, `${JSON.stringify({ huellaSolicitud: huella, solicitud: preparado.revisable }, null, 2)}\n`, { flag: 'wx' }).then(() => console.log(`Solicitud revisable: ${rutaSolicitud}`), (e) => { if (e.code !== 'EEXIST') throw e; console.log(`Solicitud revisable (ya escrita): ${rutaSolicitud}`) })
  if (!argv.includes('--ejecutar')) {
    console.log(`Preparación local terminada. NO se llamó a OpenAI. Consulta real: --ejecutar --confirmar-solicitud ${huella}`)
    return
  }
  exigirHuellaConfirmada(opcion(argv, '--confirmar-solicitud'), huella)
  process.loadEnvFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.env'))
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) throw new Error('OPENAI_API_KEY no está configurada')
  const tarifa = preciosLaboratorio2(MODELO_B)
  if (tarifa == null) console.warn('Sin tarifa de gpt-6.1-terra (SES_LAB2_USD_MILLON_TOKENS_*_GPT_6_1_TERRA): costo estimado null.')
  const cliente = crearClienteOpenAIContextual({ apiKey, timeoutMs: TIMEOUT_MS_B, transporteTimeoutMs: TRANSPORTE_TIMEOUT_MS_B })
  try {
    const { directorio, metricas, comparacion } = await ejecutarTrafigura({ preparado, huellaConfirmada: opcion(argv, '--confirmar-solicitud'), cliente, tarifa })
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
