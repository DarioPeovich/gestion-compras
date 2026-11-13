// Experimento A/B (Lincoln A 0004-00254179): ¿Terra interpreta la economía desde el PDF original + extracción mínima de Luna, sin el OCR V2 económico?
//   Referencia A: ejecución anterior de Laboratorio 2 (Terra low con OCR V2). NO se modifica.
//   Ejecución B:  Terra low con PDF original + identidad documental de Luna + los MISMOS artículos SES y PackCompra confirmados en A.
// Aislado: sólo LEE archivos experimentales y el PDF; no usa bases de datos, HFSQL, OCR, Laboratorio 1/2 ni endpoints. Sin reintentos.
//
//   Preparación local (SIN OpenAI):  node scripts/experimentos/abTerraLunaLincoln.mjs
//   Consulta real (una llamada):     node scripts/experimentos/abTerraLunaLincoln.mjs --ejecutar --confirmar-solicitud <huella>
//
// Resultados: ~/.ses-compras/experimentos/ab-terra-luna-lincoln/ (carpeta nueva por ejecución; nunca sobrescribe).
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import Decimal from 'decimal.js'

import { preciosLaboratorio2 } from '../../src/config/laboratorioIaConfig.js'
import { INSTRUCCIONES_PROMPT_3 } from '../../src/domain/laboratorioIa/promptsLaboratorio2.js'
import { crearClienteOpenAIContextual } from '../../src/services/clienteOpenAIContextual.js'
import { ESQUEMA_RESPUESTA, revisarEstructura } from './laboratorio2Lincoln254179.mjs'
import { estimarCostoOcrMinimo, extraerUso, validarExtraccionOcrMinimo } from './contratoOcrMinimoLuna.js'

export const PDF_SHA256 = '21df795726a9fbc0eec34e5690d7533b87c01871179ed40c00ac76043e77d640'
export const RENGLONES = 11
export const MODELO_B = 'gpt-6.1-terra'
export const RAZONAMIENTO_B = 'low'
export const NOMBRE_ESQUEMA_B = 'laboratorio_2_respuesta_compacta'
export const MAX_OUTPUT_TOKENS_B = 32_000
export const TIMEOUT_MS_B = 900_000
export const TRANSPORTE_TIMEOUT_MS_B = 960_000
export const VERSION_ENTRADA_B = 'LABORATORIO_IA_ENTRADA_2_LUNA_MINIMA'

const RAIZ = path.join(homedir(), '.ses-compras')
export const RUTA_PDF = 'D:\\SES_Documentos\\603a6243-4c30-469d-a321-0f06fa0dbe7f\\documentos\\2026\\11\\266c09b3-2748-409e-a7cb-b85ddfcd247d.pdf'
export const RUTA_LUNA = path.join(RAIZ, 'experimentos', 'ocr-minimo-luna', 'lincoln-2026-11-11T20-11-22-208Z-21df7957')
export const RUTA_REFERENCIA_A = path.join(RAIZ, 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f', '266c09b3-2748-409e-a7cb-b85ddfcd247d', 'dfa5e8a6-25ab-49a2-9cdb-8f2d7c70ab92.json')
export const RAIZ_RESULTADOS_AB = path.join(RAIZ, 'experimentos', 'ab-terra-luna-lincoln')

// Tolerancias explícitas (valor absoluto). Los importes documentales se redondean al centavo; el costo unitario a 6 decimales.
export const TOLERANCIAS = Object.freeze({ cantidadFisica: '0', netoLinea: '0.01', costoUnitarioFisico: '0.00001', impuestoInterno: '0.01', importesDocumentales: '0' })

const sha256 = (datos) => createHash('sha256').update(datos).digest('hex')
const leerJson = async (ruta) => JSON.parse(await readFile(ruta, 'utf8'))

// ── Carga y verificación de las fuentes ──────────────────────────────────────────────────────────────────────────────────────────
export const cargarReferenciaA = async (ruta = RUTA_REFERENCIA_A) => {
  const a = await leerJson(ruta)
  const errores = []
  if (a.estado !== 'COMPLETADA') errores.push(`la referencia A no está COMPLETADA (${a.estado})`)
  if (a.metricas?.modeloUtilizado !== MODELO_B || a.metricas?.razonamientoUtilizado !== 'low') errores.push('la referencia A no es Terra low')
  if (a.documento?.pdf?.sha256 !== PDF_SHA256 || a.versiones?.pdfSha256 !== PDF_SHA256) errores.push('la referencia A es de otro PDF')
  if (a.respuestaOriginal?.json?.renglones?.length !== RENGLONES) errores.push(`la referencia A no tiene ${RENGLONES} renglones`)
  if (a.entrada?.conocidoPorSes?.articulosPorRenglon?.length !== RENGLONES || a.entrada?.confirmadoPorOperador?.renglones?.length !== RENGLONES) errores.push('la referencia A no tiene los 11 artículos y PackCompra confirmados')
  if (errores.length > 0) throw new Error(`Referencia A inválida: ${errores.join('; ')}`)
  return a
}

// Luna: extracción mínima ya ejecutada. Sus huellas de OCR V2 no existen ni se consideran vigentes.
export const cargarLuna = async (directorio = RUTA_LUNA) => {
  const metricas = await leerJson(path.join(directorio, 'metricas.json'))
  const extraccion = await leerJson(path.join(directorio, 'extraccion.json'))
  const errores = []
  if (metricas.estado !== 'COMPLETADA' || metricas.modeloUtilizado !== 'gpt-6-luna') errores.push('la extracción Luna no está COMPLETADA con gpt-6-luna')
  if (metricas.sha256 !== PDF_SHA256) errores.push('la extracción Luna es de otro PDF')
  const validacion = validarExtraccionOcrMinimo(extraccion)
  if (!validacion.ok) errores.push(...validacion.errores.map((e) => `Luna: ${e}`))
  if (validacion.renglones !== RENGLONES) errores.push(`Luna no tiene ${RENGLONES} renglones`)
  if (errores.length > 0) throw new Error(`Extracción Luna inválida: ${errores.join('; ')}`)
  return { directorio, metricas, extraccion }
}

export const leerPdf = async (ruta = RUTA_PDF) => {
  const bytes = await readFile(ruta)
  const huella = sha256(bytes)
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('El archivo no es un PDF')
  if (huella !== PDF_SHA256) throw new Error(`El PDF no es el de Lincoln A 0004-00254179 (sha256 ${huella})`)
  return { ruta, bytes, sha256: huella, tamanoBytes: bytes.length }
}

// Los 11 renglones de Luna deben corresponder a los de A: orden, código, descripción y cantidad impresa. Cualquier discrepancia detiene.
export const verificarCorrespondencia = ({ luna, referenciaA }) => {
  const errores = []
  const lineasA = referenciaA.entrada.observadoEnDocumento.renglones
  const lineasLuna = luna.extraccion.renglones
  if (lineasLuna.length !== lineasA.length) errores.push(`cantidad de renglones distinta (Luna ${lineasLuna.length}, A ${lineasA.length})`)
  const detalle = lineasA.map((a, i) => {
    const l = lineasLuna[i]
    const par = { numeroLinea: a.numeroLinea, orden: l?.orden ?? null, codigo: [a.codigoImpreso, l?.codigo?.valor ?? null], descripcion: [a.descripcionImpresa, l?.descripcion?.valor ?? null], cantidad: [a.cantidadImpresa, l?.cantidad?.valor ?? null] }
    if (l == null) { errores.push(`renglón ${a.numeroLinea}: no existe en Luna`); return { ...par, ok: false } }
    const fallas = []
    if (l.orden !== a.numeroLinea) fallas.push(`orden ${l.orden} ≠ ${a.numeroLinea}`)
    if (l.codigo.estado !== 'LEGIBLE' || l.codigo.valor !== a.codigoImpreso) fallas.push(`código ${l.codigo.valor} ≠ ${a.codigoImpreso}`)
    if (l.descripcion.estado !== 'LEGIBLE' || l.descripcion.valor !== a.descripcionImpresa) fallas.push(`descripción "${l.descripcion.valor}" ≠ "${a.descripcionImpresa}"`)
    if (l.cantidad.estado !== 'LEGIBLE' || l.cantidad.valor !== a.cantidadImpresa) fallas.push(`cantidad ${l.cantidad.valor} ≠ ${a.cantidadImpresa}`)
    for (const f of fallas) errores.push(`renglón ${a.numeroLinea}: ${f}`)
    return { ...par, ok: fallas.length === 0 }
  })
  const articulos = referenciaA.entrada.conocidoPorSes.articulosPorRenglon
  const pack = referenciaA.entrada.confirmadoPorOperador.renglones
  const matchingA = referenciaA.matching ?? []
  lineasA.forEach((a, i) => {
    if (articulos[i]?.numeroLinea !== a.numeroLinea || pack[i]?.numeroLinea !== a.numeroLinea || articulos[i]?.articuloSesId !== pack[i]?.articuloSesId) errores.push(`renglón ${a.numeroLinea}: artículo SES / PackCompra desalineados en A`)
    if (matchingA[i]?.articuloSesId !== articulos[i]?.articuloSesId || matchingA[i]?.packCompraConfirmadoRevision !== pack[i]?.packCompraConfirmadoRevision) errores.push(`renglón ${a.numeroLinea}: el registro de matching de A no coincide con la entrada`)
    if (!/^\d+(\.\d+)?$/.test(String(pack[i]?.packCompraConfirmadoRevision ?? ''))) errores.push(`renglón ${a.numeroLinea}: PackCompra sin confirmar`)
  })
  return { ok: errores.length === 0, errores, detalle }
}

// ── Entrada y solicitud B ────────────────────────────────────────────────────────────────────────────────────────────────────────
// Identidad documental (Luna) + artículos SES y PackCompra de A, copiados tal cual. Sin columnas, celdas, pie ni totales de OCR V2.
export const construirEntradaB = ({ luna, referenciaA }) => {
  const v = (campo) => (campo?.estado === 'LEGIBLE' ? campo.valor : null)
  const { proveedor, comprobante, renglones } = luna.extraccion
  return {
    version: VERSION_ENTRADA_B,
    observadoEnDocumento: {
      comprobante: { tipo: v(comprobante.tipo), puntoVenta: v(comprobante.puntoVenta), numero: v(comprobante.numero), proveedorImpreso: { razonSocial: v(proveedor.razonSocial), cuit: v(proveedor.cuit) } },
      renglones: renglones.map((r) => ({ numeroLinea: r.orden, codigoImpreso: v(r.codigo), descripcionImpresa: v(r.descripcion), cantidadImpresa: v(r.cantidad), unidadImpresa: v(r.unidad), clasificacion: r.clasificacion })),
    },
    conocidoPorSes: structuredClone(referenciaA.entrada.conocidoPorSes),
    confirmadoPorOperador: structuredClone(referenciaA.entrada.confirmadoPorOperador),
  }
}

// Adaptación del texto de entrada (las instrucciones de Laboratorio 2 no se tocan).
export const ENCABEZADO_ENTRADA_B = `Contexto de esta consulta: el JSON que sigue NO contiene lecturas económicas de OCR. En observadoEnDocumento sólo figura la identidad documental de cada renglón (código, descripción y cantidad impresa, literales) transcripta por una extracción mínima; no hay columnas, celdas económicas ni pie fiscal. Donde las instrucciones mencionan «el OCR», referite únicamente a esa identidad documental. El PDF adjunto es la ÚNICA fuente de evidencia económica: leé directamente de él precios, bonificaciones, impuestos internos, importes de línea y pie, e interpretá los valores económicos desde el PDF. conocidoPorSes y confirmadoPorOperador son datos dados.
JSON de la factura del PDF adjunto (identidad documental mínima) y contexto SES:`

export const textoEntradaB = (entrada) => `${ENCABEZADO_ENTRADA_B}\n${JSON.stringify(entrada)}`

export const construirSolicitudB = ({ entrada, pdf }) => ({
  model: MODELO_B,
  reasoning: { effort: RAZONAMIENTO_B },
  instructions: INSTRUCCIONES_PROMPT_3,
  input: [{
    role: 'user',
    content: [
      { type: 'input_file', filename: `${pdf.sha256}.pdf`, file_data: `data:application/pdf;base64,${pdf.bytes.toString('base64')}`, detail: 'high' },
      { type: 'input_text', text: textoEntradaB(entrada) },
    ],
  }],
  text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_B, strict: true, schema: ESQUEMA_RESPUESTA } },
  max_output_tokens: MAX_OUTPUT_TOKENS_B,
  store: false,
})

export const solicitudRevisable = (solicitud, pdf) => {
  const copia = structuredClone(solicitud)
  for (const p of copia.input[0].content) if (p.file_data != null) p.file_data = `[PDF en base64: ${pdf.tamanoBytes} bytes, sha256 ${pdf.sha256}]`
  return copia
}
export const huellaSolicitudB = (solicitud, pdf) => sha256(JSON.stringify(solicitudRevisable(solicitud, pdf)))

// Valores económicos de OCR V2 y de la respuesta de A que NO pueden aparecer en lo enviado a Terra.
export const valoresProhibidos = (referenciaA) => {
  const obs = referenciaA.entrada.observadoEnDocumento
  const valores = new Set()
  for (const r of obs.renglones) for (const c of r.celdas) if (c.ordenColumna >= 4) for (const x of [c.valorImpreso, c.valorNumerico]) if (x != null) valores.add(String(x))
  const recorrer = (nodo) => {
    if (nodo == null) return
    if (typeof nodo === 'string' || typeof nodo === 'number') { valores.add(String(nodo)); return }
    if (Array.isArray(nodo)) nodo.forEach(recorrer)
    else if (typeof nodo === 'object') Object.values(nodo).forEach(recorrer)
  }
  recorrer(obs.pie)
  for (const r of referenciaA.respuestaOriginal.json.renglones) for (const k of ['cantidadFisica', 'costoUnitarioFisico', 'netoLinea', 'impuestoInterno']) if (r[k] != null) valores.add(String(r[k]))
  for (const r of referenciaA.respuestaOriginal.json.renglones) for (const i of r.importesDocumentales) valores.add(String(i.valor))
  // Sólo importes con decimales: los enteros chicos (cantidades, números de línea) son indistinguibles de datos legítimos.
  const legitimos = new Set([...obs.renglones.map((r) => r.cantidadImpresa), ...referenciaA.entrada.confirmadoPorOperador.renglones.map((r) => r.packCompraConfirmadoRevision)])
  return [...valores].filter((x) => /^\d+\.\d{2,}$/.test(x.trim()) && !legitimos.has(x))
}

// Auditoría: la solicitud B no contiene OCR V2 económico, ni la respuesta de A, ni nada de la ejecución anterior.
export const auditarSolicitudB = ({ solicitud, referenciaA }) => {
  const errores = []
  const texto = solicitud.input[0].content.find((p) => p.type === 'input_text').text
  const todo = `${solicitud.instructions}\n${texto}`
  // Estructuras de OCR V2: se buscan en TODA la solicitud (instrucciones + texto de entrada).
  for (const estructura of ['"celdas"', 'ordenColumna', 'valorImpreso', 'valorNumerico', 'columnaEconomica', 'encabezadoImpreso', 'dfa5e8a6']) {
    if (todo.includes(estructura)) errores.push(`la solicitud contiene "${estructura}"`)
  }
  // Estructuras que las instrucciones mencionan legítimamente por su nombre (contrato de respuesta): sólo se buscan en el texto de entrada.
  for (const estructura of ['"columnas"', '"pie"', '"totales"', '"iva"', '"conceptos"', 'importesDocumentales', 'costoUnitarioFisico":"', 'LABORATORIO_2_RESPUESTA']) {
    if (texto.includes(estructura)) errores.push(`el texto de entrada contiene "${estructura}"`)
  }
  const escapar = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const valor of valoresProhibidos(referenciaA)) {
    if (new RegExp(`(?<![0-9.,])${escapar(valor)}(?![0-9]|[.,][0-9])`).test(todo)) errores.push(`la solicitud (instrucciones o texto de entrada) contiene el valor económico "${valor}" de OCR V2 o de la referencia A`)
  }
  if (solicitud.input.length !== 1 || solicitud.input[0].content.length !== 2) errores.push('la solicitud debe tener un único mensaje con PDF y texto')
  return { ok: errores.length === 0, errores }
}

// ── Comparación A/B por numeroLinea (magnitudes, no igualdad textual) ───────────────────────────────────────────────────────────
const NO_EVALUABLE = (motivo) => ({ estado: 'NO EVALUABLE', motivo })
const dec = (x) => { try { return new Decimal(String(x)) } catch { return null } }
const compararDecimal = (a, b, tol) => {
  if (a == null && b == null) return { estado: 'IGUAL', a, b, diferencia: null, tolerancia: tol, nota: 'ambos null (desconocido)' }
  if (a == null || b == null) return { estado: 'DIFERENTE', a: a ?? null, b: b ?? null, diferencia: null, tolerancia: tol, nota: 'uno de los lados es null' }
  const da = dec(a); const db = dec(b)
  if (da == null || db == null) return { estado: 'DIFERENTE', a, b, diferencia: null, tolerancia: tol, nota: 'valor no numérico' }
  const dif = db.minus(da)
  return { estado: dif.abs().lte(tol) ? 'IGUAL' : 'DIFERENTE', a, b, diferencia: dif.toFixed(), tolerancia: tol }
}
// Identidad semántica de un importe: columna impresa + concepto (sin mayúsculas, acentos ni espacios sobrantes).
const normalizar = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const importesPorIdentidad = (r) => {
  const mapa = new Map()
  for (const i of r.importesDocumentales ?? []) {
    const columna = normalizar(i.columna ?? '(sin columna)')
    const concepto = normalizar(i.concepto)
    const clave = JSON.stringify([columna, concepto])
    const previo = mapa.get(clave) ?? { columna: i.columna ?? '(sin columna)', concepto: i.concepto ?? null, valores: [] }
    previo.valores.push(i.valor)
    mapa.set(clave, previo)
  }
  return mapa
}
const compararImportes = (ra, rb) => {
  const ma = importesPorIdentidad(ra); const mb = importesPorIdentidad(rb)
  const claves = [...new Set([...ma.keys(), ...mb.keys()])]
  const detalle = claves.map((clave) => {
    const a = ma.get(clave); const b = mb.get(clave)
    const va = (a?.valores ?? []).map(dec).filter(Boolean).sort((x, y) => x.cmp(y))
    const vb = (b?.valores ?? []).map(dec).filter(Boolean).sort((x, y) => x.cmp(y))
    const igual = a != null && b != null && va.length === vb.length && va.every((x, k) => x.minus(vb[k]).abs().lte(TOLERANCIAS.importesDocumentales))
    return {
      columna: (a ?? b).columna, concepto: { A: a?.concepto ?? null, B: b?.concepto ?? null },
      a: va.map((x) => x.toFixed()), b: vb.map((x) => x.toFixed()), estado: igual ? 'IGUAL' : 'DIFERENTE',
      ...(a == null || b == null ? { nota: 'la identidad (columna + concepto) existe sólo en ' + (a == null ? 'B' : 'A') } : {}),
    }
  })
  return { estado: detalle.every((d) => d.estado === 'IGUAL') ? 'IGUAL' : 'DIFERENTE', tolerancia: TOLERANCIAS.importesDocumentales, identidad: 'columna + concepto normalizados', columnas: detalle }
}

export const CAMPOS_NO_EVALUABLES = Object.freeze({
  cantidadDocumental: 'La cantidad documental no forma parte del contrato compacto de respuesta de Terra (sólo se envía como dato de entrada).',
  otrosImpuestos: 'El contrato compacto sólo tiene impuestoInterno; no hay campo para otros impuestos (IVA, percepciones).',
  conciliacionDocumental: 'El contrato compacto sólo trae «observaciones» en texto libre: no hay un resultado de conciliación comparable.',
})

export const compararAB = ({ respuestaA, respuestaB }) => {
  const lineasA = respuestaA?.renglones ?? []
  const lineasB = respuestaB?.renglones ?? []
  const numeros = [...new Set([...lineasA, ...lineasB].map((r) => r.numeroLinea))].sort((x, y) => x - y)
  const resumen = { lineas: numeros.length, IGUAL: 0, DIFERENTE: 0, 'NO EVALUABLE': 0, lineasConDiferencias: [] }
  const lineas = numeros.map((numeroLinea) => {
    const a = lineasA.find((r) => r.numeroLinea === numeroLinea)
    const b = lineasB.find((r) => r.numeroLinea === numeroLinea)
    if (a == null || b == null) {
      resumen.DIFERENTE += 1; resumen.lineasConDiferencias.push(numeroLinea)
      return { numeroLinea, presente: { A: a != null, B: b != null }, campos: { renglon: { estado: 'DIFERENTE', nota: 'el renglón falta en uno de los resultados' } } }
    }
    const campos = {
      articuloSesId: { estado: a.articuloSesId === b.articuloSesId ? 'IGUAL' : 'DIFERENTE', a: a.articuloSesId, b: b.articuloSesId },
      cantidadDocumental: NO_EVALUABLE(CAMPOS_NO_EVALUABLES.cantidadDocumental),
      cantidadFisica: compararDecimal(a.cantidadFisica, b.cantidadFisica, TOLERANCIAS.cantidadFisica),
      netoLinea: compararDecimal(a.netoLinea, b.netoLinea, TOLERANCIAS.netoLinea),
      costoUnitarioFisico: compararDecimal(a.costoUnitarioFisico, b.costoUnitarioFisico, TOLERANCIAS.costoUnitarioFisico),
      impuestoInterno: compararDecimal(a.impuestoInterno, b.impuestoInterno, TOLERANCIAS.impuestoInterno),
      otrosImpuestos: NO_EVALUABLE(CAMPOS_NO_EVALUABLES.otrosImpuestos),
      importesDocumentales: compararImportes(a, b),
      conciliacionDocumental: NO_EVALUABLE(CAMPOS_NO_EVALUABLES.conciliacionDocumental),
    }
    for (const c of Object.values(campos)) resumen[c.estado] += 1
    if (Object.values(campos).some((c) => c.estado === 'DIFERENTE')) resumen.lineasConDiferencias.push(numeroLinea)
    return { numeroLinea, presente: { A: true, B: true }, campos, explicaciones: { A: a.explicacion, B: b.explicacion }, incertidumbres: { A: a.incertidumbres, B: b.incertidumbres } }
  })
  const hayDiferencias = resumen.DIFERENTE > 0
  return {
    version: 'AB_TERRA_LUNA_LINCOLN_COMPARACION_1',
    tolerancias: TOLERANCIAS,
    camposNoEvaluables: CAMPOS_NO_EVALUABLES,
    resumen,
    // Mide coincidencia de magnitudes en los campos evaluables; NUNCA declara equivalencia económica (faltan campos y no hay verificación matemática).
    veredictoCamposEvaluables: hayDiferencias ? 'DIFIERE' : 'COINCIDE',
    equivalenciaEconomicaDeclarada: false,
    motivoSinEquivalencia: `Campos NO EVALUABLES (${Object.keys(CAMPOS_NO_EVALUABLES).join(', ')}) y sin verificación matemática independiente contra el documento.`,
    observaciones: { A: respuestaA?.observaciones ?? null, B: respuestaB?.observaciones ?? null },
    lineas,
  }
}

export const textoComparacion = (c) => {
  const filas = c.lineas.map((l) => {
    if (l.campos.renglon) return `${String(l.numeroLinea).padStart(2)}. ${l.campos.renglon.nota}`
    const f = l.campos
    const m = (k) => `${k}=${f[k].estado}${f[k].estado === 'DIFERENTE' && f[k].a !== undefined ? ` (A ${f[k].a} · B ${f[k].b})` : ''}`
    return `${String(l.numeroLinea).padStart(2)}. ${['articuloSesId', 'cantidadFisica', 'netoLinea', 'costoUnitarioFisico', 'impuestoInterno', 'importesDocumentales'].map(m).join(' | ')}`
  })
  return `${[`Veredicto en campos evaluables: ${c.veredictoCamposEvaluables} · equivalencia económica declarada: NO`, `Motivo: ${c.motivoSinEquivalencia}`, `Resumen: ${JSON.stringify(c.resumen)}`, `Tolerancias: ${JSON.stringify(c.tolerancias)}`, ...filas].join('\n')}\n`
}

// ── Preparación y ejecución ──────────────────────────────────────────────────────────────────────────────────────────────────────
export const prepararAB = async ({ rutaPdf = RUTA_PDF, rutaLuna = RUTA_LUNA, rutaReferenciaA = RUTA_REFERENCIA_A } = {}) => {
  const pdf = await leerPdf(rutaPdf)
  const referenciaA = await cargarReferenciaA(rutaReferenciaA)
  const luna = await cargarLuna(rutaLuna)
  const correspondencia = verificarCorrespondencia({ luna, referenciaA })
  if (!correspondencia.ok) throw new Error(`Se detiene la preparación: discrepancia de identidad entre Luna y la referencia A:\n - ${correspondencia.errores.join('\n - ')}`)
  const entrada = construirEntradaB({ luna, referenciaA })
  const solicitud = construirSolicitudB({ entrada, pdf })
  const auditoria = auditarSolicitudB({ solicitud, referenciaA })
  if (!auditoria.ok) throw new Error(`Se detiene la preparación: la solicitud B contiene información no permitida:\n - ${auditoria.errores.join('\n - ')}`)
  const revisable = solicitudRevisable(solicitud, pdf)
  const huella = huellaSolicitudB(solicitud, pdf)
  const estructuraEntrada = revisarEstructura({ json: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: [], observaciones: [] }, entrada })
  return { pdf, referenciaA, luna, correspondencia, entrada, solicitud, revisable, huella, auditoria, esperadosCobertura: estructuraEntrada.cobertura.esperados }
}

const textoDe = (response) => {
  if (typeof response?.output_text === 'string' && response.output_text !== '') return response.output_text
  const partes = (response?.output ?? []).filter((i) => i?.type === 'message').flatMap((i) => i.content ?? []).filter((p) => p?.type === 'output_text' && typeof p.text === 'string').map((p) => p.text)
  return partes.length > 0 ? partes.join('') : null
}

// Consulta real: UNA llamada, sin reintentos ni fallback. `cliente.responses.create` es inyectable (pruebas).
export const ejecutarAB = async ({ preparado, cliente, tarifa, raiz = RAIZ_RESULTADOS_AB, ahora = () => new Date(), reloj = () => Date.now() }) => {
  const { solicitud, revisable, huella, entrada, referenciaA, luna, pdf } = preparado
  const directorio = path.join(raiz, `ejecucion-${ahora().toISOString().replace(/[:.]/g, '-')}-${huella.slice(0, 8)}`)
  await mkdir(raiz, { recursive: true })
  await mkdir(directorio) // nunca sobrescribe
  const escribir = (nombre, contenido) => writeFile(path.join(directorio, nombre), typeof contenido === 'string' ? contenido : `${JSON.stringify(contenido, null, 2)}\n`, { flag: 'wx' })
  await escribir('solicitud.json', { huellaSolicitud: huella, solicitud: revisable })
  const inicio = reloj()
  let metricas
  let json = null
  let texto = null
  try {
    const response = await cliente.responses.create(solicitud)
    const duracionMs = reloj() - inicio
    texto = textoDe(response)
    try { json = texto == null ? null : JSON.parse(texto) } catch { json = null }
    const tokens = extraerUso(response?.usage)
    const modeloUtilizado = response?.model ?? null
    const costoTerra = estimarCostoOcrMinimo(tokens, tarifa)
    const costoLuna = luna.metricas.costoEstimadoUsd ?? null
    const estructura = json == null ? null : revisarEstructura({ json, entrada })
    metricas = {
      estado: response?.status === 'completed' && json != null ? 'COMPLETADA' : response?.status === 'incomplete' ? 'INCOMPLETA' : 'FALLIDA',
      detalleIncompleta: response?.status === 'incomplete' ? (response.incomplete_details ?? null) : null,
      respuestaId: response?.id ?? null, modeloSolicitado: MODELO_B, modeloUtilizado,
      modeloCoincide: typeof modeloUtilizado === 'string' && (modeloUtilizado === MODELO_B || modeloUtilizado.startsWith(`${MODELO_B}-`)),
      razonamientoSolicitado: RAZONAMIENTO_B, razonamientoUtilizado: response?.reasoning?.effort ?? null,
      duracionMs, tokens, tarifaUsdPorMillon: tarifa, costoEstimadoUsd: costoTerra, costoFacturadoUsd: null,
      costoLunaEstimadoUsd: costoLuna, costoTotalEstimadoUsd: costoTerra != null && costoLuna != null ? Math.round((costoTerra + costoLuna) * 1e6) / 1e6 : null,
      referenciaA: { duracionMs: referenciaA.metricas.duracionMs, tokens: referenciaA.metricas.tokens, costoEstimadoUsd: referenciaA.metricas.costoEstimadoUsd },
      pdfSha256: pdf.sha256, huellaSolicitud: huella, estructura,
    }
  } catch (error) {
    metricas = { estado: 'FALLIDA', duracionMs: reloj() - inicio, huellaSolicitud: huella, costoFacturadoUsd: null, error: { nombre: error?.name ?? null, codigo: error?.code ?? null, estadoHttp: error?.status ?? null, mensaje: String(error?.message ?? error) } }
  }
  await escribir('metricas.json', metricas)
  if (texto != null) await escribir('respuesta-cruda.txt', texto)
  let comparacion = null
  if (json != null) {
    await escribir('respuesta.json', json)
    comparacion = compararAB({ respuestaA: referenciaA.respuestaOriginal.json, respuestaB: json })
    await escribir('comparacion.json', comparacion)
    await escribir('comparacion.txt', textoComparacion(comparacion))
  }
  return { directorio, metricas, comparacion }
}

const opcion = (argv, nombre) => { const i = argv.indexOf(nombre); return i < 0 ? null : argv[i + 1] ?? null }

const principal = async () => {
  const argv = process.argv.slice(2)
  const preparado = await prepararAB({ rutaPdf: opcion(argv, '--pdf') ?? RUTA_PDF, rutaLuna: opcion(argv, '--luna') ?? RUTA_LUNA, rutaReferenciaA: opcion(argv, '--referencia') ?? RUTA_REFERENCIA_A })
  const { pdf, huella, correspondencia, entrada } = preparado
  console.log('Lincoln A 0004-00254179 · experimento A/B (Terra con OCR V2 vs Terra con Luna mínimo)')
  console.log(`OK PDF ${pdf.tamanoBytes} bytes, sha256 ${pdf.sha256}`)
  console.log(`OK Luna (${preparado.luna.directorio}) · referencia A (${RUTA_REFERENCIA_A})`)
  console.log(`OK ${correspondencia.detalle.length}/${RENGLONES} renglones de Luna = renglones de A (orden, código, descripción, cantidad)`)
  console.log(`OK ${entrada.conocidoPorSes.articulosPorRenglon.length} artículos SES y ${entrada.confirmadoPorOperador.renglones.length} PackCompra recuperados de la referencia A`)
  console.log('OK auditoría: la solicitud B no contiene OCR V2 económico ni resultados de A')
  console.log(`Modelo ${MODELO_B} · razonamiento ${RAZONAMIENTO_B} · huella de la solicitud ${huella}`)
  await mkdir(RAIZ_RESULTADOS_AB, { recursive: true })
  const rutaSolicitud = path.join(RAIZ_RESULTADOS_AB, `solicitud-${huella.slice(0, 16)}.json`)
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
    const { directorio, metricas, comparacion } = await ejecutarAB({ preparado, cliente, tarifa })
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
