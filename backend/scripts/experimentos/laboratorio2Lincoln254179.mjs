// Laboratorio 2 — prueba AISLADA con Lincoln Refrescos A 0004-00254179 (11 renglones): ¿puede OpenAI interpretar los renglones con una
// respuesta MUCHO más chica que INTEGRAL_5? La IA se usaría en cada factura: no se le piden fórmulas ejecutables, condiciones,
// derivaciones alternativas ni reglas reutilizables; sólo, por renglón, los valores económicos y una explicación breve.
//
// Sin evaluador nuevo: este script prepara la solicitud, hace UNA llamada (sólo con opción explícita) y guarda la respuesta y las métricas.
// No toca Laboratorio 1, Review, Wizard ni NuevoComprobante, no crea endpoints ni tablas, no usa PostgreSQL ni HFSQL, no modifica los
// artefactos históricos y no reintenta jamás.
//
//   PREPARACIÓN LOCAL (sin OpenAI; no lee .env ni la clave):
//     node laboratorio2Lincoln254179.mjs [--pdf <PDF original>] [--entrada <entrada-integral-5.json>] [--salida <carpeta>]
//   CONSULTA REAL (una sola llamada, sólo con opción explícita y la huella de la solicitud revisada en la preparación):
//     node laboratorio2Lincoln254179.mjs --ejecutar --confirmar-solicitud <huella de la solicitud>
//
// Corridas: lab2-1 (PROMPT_1, ya ejecutada; sus archivos se conservan intactos) y lab2-2 (PROMPT_2: instrucciones económicas corregidas).
// Archivos (carpeta de salida, fuera del repositorio; por omisión ~/.ses-compras/experimentos/laboratorio-2-lincoln-254179):
//   preparación → solicitud-<corrida>.json (solicitud revisable sin el PDF, configuración, huellas y fuentes verificadas)
//   consulta    → respuesta-<corrida>.json (respuesta íntegra de OpenAI: id, estado, texto, json, uso) y metricas-<corrida>.json
//                 (estado, duración, tokens, comparación de tamaño con INTEGRAL_5 y validación estructural/cobertura del JSON)
import { createHash } from 'node:crypto'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import Ajv2020 from 'ajv/dist/2020.js'

import { PATRON_DECIMAL_LABORATORIO } from '../../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { contenidoConsultaLaboratorioIa } from '../../src/services/laboratorioIaInterpretacionService.js'

// ── Identidad y fuentes congeladas ─────────────────────────────────────────────────────────────────────────────────────────────────────
const IDENTIDAD = Object.freeze({
  descripcion: 'Lincoln Refrescos FACTURA A 0004-00254179',
  empresaId: '603a6243-4c30-469d-a321-0f06fa0dbe7f',
  documentoId: 'b4c39069-840f-4af7-b1aa-cd7dc8c20d51',
  pdfSha256: '7c96866b2fc9d980186068f11ba143adfd6c8dfec40598d67bb3c6f800af1b36',
  pdfBytes: 173936,
  entradaSha256: '982790fddd50d3708b1ec6ba220db1fa949c23a01e6b99aa1b78585a048f23c3',
  // Referencias históricas de INTEGRAL_5: sólo se verifican y sirven para comparar tamaños; NO se envían a la IA.
  respuestaHistoricaSha256: '9ea0d2922d042aee3e9b0408c164ad933017897c34f9c2fd0db86f6e69164a74',
  evaluacionHistoricaSha256: 'cc3df16cf15d9c546cfbc3173c2bee573e6e1b257e8fb50abe52743ea1853844',
  renglones: 11,
})
const MODELO = 'gpt-6-astra'
// Por omisión xhigh (lab2-2); --razonamiento <nivel> permite otra corrida (lab2-3: medium) sin tocar nada más de la solicitud.
const opcionArgumento = (nombre) => { const i = process.argv.indexOf(nombre); return i < 0 ? null : process.argv[i + 1] }
const RAZONAMIENTO = opcionArgumento('--razonamiento') ?? 'xhigh'
// La respuesta es chica; el razonamiento xhigh también consume tokens de salida. Margen amplio, muy por debajo de los 128 000 de INTEGRAL_5.
const MAX_OUTPUT_TOKENS = 32_000
const TIMEOUT_MS = 900_000
const TRANSPORTE_TIMEOUT_MS = 960_000
const VERSION_RESPUESTA = 'LABORATORIO_2_RESPUESTA_COMPACTA_1'
const VERSION_INSTRUCCIONES = 'LABORATORIO_2_PROMPT_2'
const CORRIDA = opcionArgumento('--corrida') ?? 'lab2-2'
const NOMBRE_ESQUEMA = 'laboratorio_2_respuesta_compacta'

// ── Instrucciones y esquema (contrato chico) ───────────────────────────────────────────────────────────────────────────────────────────
export const INSTRUCCIONES = `Interpretás los renglones de una factura de compra argentina para SES, un sistema de gestión comercial. Respondé en español, sólo con el JSON del esquema indicado.

Recibís en la misma solicitud:
- El PDF original de la factura. Es la evidencia primaria: analizalo completo.
- Un JSON congelado con tres bloques:
  - observadoEnDocumento: lo que un OCR leyó de ese mismo PDF (columnas con su encabezado, renglones con sus celdas impresas y su valor numérico, y el pie fiscal). Es una transcripción y puede tener errores: ningún valor se da por correcto sin contrastarlo con el PDF.
  - conocidoPorSes: el artículo SES asociado a cada renglón y sus datos maestros. Es contexto: no lo corrijas; si parece incorrecto, decilo en incertidumbres.
  - confirmadoPorOperador: la presentación confirmada por el operador para cada renglón (UNIDAD, o PACK con sus unidades por pack). Es un dato dado: no lo discutas ni lo reinterpretes.
null significa desconocido. No inventes valores: lo que no puedas determinar con la evidencia es null. Nunca uses 0 para un valor desconocido.

No devuelvas fórmulas, condiciones, derivaciones alternativas ni reglas reutilizables: sólo los valores de cada renglón.

Devolvé UN elemento por cada renglón del JSON (todos, en el mismo orden), con su numeroLinea y su articuloSesId exactamente como figuran en el JSON, con:
- cantidadFisica: cantidad en unidades físicas del artículo SES (las unidades que efectivamente se reciben). No se obtiene por una regla fija: se determina interpretando conjuntamente la cantidad impresa, la presentación confirmada, el precio unitario documental (y la magnitud a que se refiere: por bulto, por unidad u otra), las bonificaciones, los impuestos, el importe de la línea y el pie fiscal. La presentación confirmada describe cómo se presenta el artículo, pero por sí sola no establece en qué magnitud está expresada la cantidad impresa: eso lo establece la evidencia económica del documento.
- netoLinea: importe neto total del renglón según los importes impresos, con los descuentos y bonificaciones aplicados y sin IVA ni impuestos registrados aparte (impuesto interno, ICL, IDC). Si un redondeo documental impide que coincida exactamente con cantidadFisica × costoUnitarioFisico, informá el importe documental y explicalo en incertidumbres.
- costoUnitarioFisico: costo neto por unidad física, con los descuentos y bonificaciones del renglón aplicados, sin IVA y sin los impuestos que se registran aparte. Se obtiene recién después de validar cantidadFisica de forma independiente (ver Comprobaciones). Hasta 6 decimales, sin redondeos innecesarios.
- impuestoInterno: importe TOTAL del renglón (no unitario) del impuesto interno que el documento muestra para ese renglón; null si el documento no muestra ninguno.
- importesDocumentales: los importes impresos del renglón en que se apoyan los valores anteriores, uno por cada columna relevante: concepto (qué representa: por ejemplo precio por bulto, bonificación, impuesto interno, total del renglón), columna (el encabezado impreso) y valor.
- explicacion: una o dos oraciones sobre cómo se obtuvieron los valores.
- incertidumbres: lista de dudas o diferencias entre el PDF y el OCR (vacía si no hay).

Comprobaciones económicas independientes (obligatorias para cada renglón):
- Que el neto dividido por una cantidad produzca un costo unitario no valida esa cantidad: esa división siempre da un resultado. Para aceptar una cantidad física, contrastala con evidencia independiente del documento: el precio unitario impreso y las bonificaciones, aplicados a la cantidad impresa según la magnitud a que se refiere ese precio, deben reproducir los importes impresos de la línea (neto, impuestos y total del renglón).
- Considerá las interpretaciones posibles de la cantidad (por ejemplo, que esté expresada en la unidad de venta del precio, en la unidad física, o en otra magnitud) y quedate sólo con la que reproduce los importes impresos sin forzarlos. El costo unitario resultante debe ser coherente con la magnitud del precio impreso y con la presentación confirmada.
- Conciliá el documento completo: la suma de los netos de los renglones, el IVA, los impuestos internos, las percepciones y los demás conceptos efectivamente presentes en el pie deben reproducir los totales impresos, respetando cada concepto tal como figura en el documento. No ajustes importes individuales para forzar el cierre: si no cierra, informá la diferencia en observaciones.
- Si la evidencia no permite una interpretación inequívoca de un valor, devolvelo en null y explicá la incertidumbre en incertidumbres; no elijas el valor más cómodo.

Reglas:
- Si el PDF y el OCR difieren, prevalece lo que muestra el PDF y la diferencia se informa en incertidumbres, con ambos valores.
- No uses criterios, perfiles ni aprendizajes de otras facturas: interpretá sólo con este PDF y este contexto.
- Importes y cantidades como texto decimal con punto, sin separador de miles.
- observaciones: hasta 3 notas generales breves (por ejemplo, diferencias entre la suma de los renglones y los totales del pie); lista vacía si no hay.`

const decimalNulo = { type: ['string', 'null'], pattern: PATRON_DECIMAL_LABORATORIO }
const decimal = { type: 'string', pattern: PATRON_DECIMAL_LABORATORIO }
const objeto = (propiedades) => ({ type: 'object', additionalProperties: false, required: Object.keys(propiedades), properties: propiedades })
export const ESQUEMA_RESPUESTA = objeto({
  version: { type: 'string', enum: [VERSION_RESPUESTA] },
  renglones: {
    type: 'array',
    items: objeto({
      numeroLinea: { type: 'integer' },
      articuloSesId: { type: ['integer', 'null'] },
      cantidadFisica: decimalNulo,
      costoUnitarioFisico: decimalNulo,
      netoLinea: decimalNulo,
      impuestoInterno: decimalNulo,
      importesDocumentales: { type: 'array', items: objeto({ concepto: { type: 'string' }, columna: { type: ['string', 'null'] }, valor: decimal }) },
      explicacion: { type: 'string' },
      incertidumbres: { type: 'array', items: { type: 'string' } },
    }),
  },
  observaciones: { type: 'array', items: { type: 'string' } },
})
const validarEsquema = new Ajv2020({ allErrors: true, strict: false }).compile(ESQUEMA_RESPUESTA)

// ── Utilidades ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const sha256 = (datos) => createHash('sha256').update(datos).digest('hex')
const canonico = (valor) => {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(',')}]`
  if (valor != null && typeof valor === 'object') return `{${Object.keys(valor).sort().map((clave) => `${JSON.stringify(clave)}:${canonico(valor[clave])}`).join(',')}}`
  return JSON.stringify(valor === undefined ? null : valor)
}
const existe = (ruta) => access(ruta).then(() => true, () => false)
const fueraDelRepositorio = (ruta, repositorio) => {
  const relativa = path.relative(repositorio, path.resolve(ruta))
  return relativa.startsWith('..') || path.isAbsolute(relativa)
}
const textoDeSalida = (response) => {
  if (typeof response?.output_text === 'string' && response.output_text !== '') return response.output_text
  return (response?.output ?? []).filter((item) => item?.type === 'message').flatMap((item) => item.content ?? [])
    .filter((parte) => parte?.type === 'output_text' && typeof parte.text === 'string').map((parte) => parte.text).join('')
}

// ── Preparación: verifica todo y arma la solicitud (sin red) ─────────────────────────────────────────────────────────────────────────────
export async function prepararSolicitud({ rutaPdf, rutaEntrada, rutaHistorica }) {
  const errores = []
  const pdfBytes = await readFile(rutaPdf)
  const entradaBytes = await readFile(rutaEntrada)
  const pdf = { sha256: sha256(pdfBytes), tamanoBytes: pdfBytes.length, bytes: pdfBytes }
  if (!pdfBytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) errores.push('el archivo no es un PDF')
  if (pdf.sha256 !== IDENTIDAD.pdfSha256) errores.push(`el PDF no es el de ${IDENTIDAD.descripcion} (sha256 ${pdf.sha256})`)
  if (pdf.tamanoBytes !== IDENTIDAD.pdfBytes) errores.push(`el PDF pesa ${pdf.tamanoBytes} bytes y se esperaban ${IDENTIDAD.pdfBytes}`)
  if (sha256(entradaBytes) !== IDENTIDAD.entradaSha256) errores.push('la entrada congelada no es la histórica (huella distinta)')

  const entrada = JSON.parse(entradaBytes.toString('utf8'))
  const confirmaciones = entrada.confirmadoPorOperador?.renglones ?? []
  const renglonesOcr = entrada.observadoEnDocumento?.renglones ?? []
  const articulos = entrada.conocidoPorSes?.articulosPorRenglon ?? []
  if (entrada.version !== 'LABORATORIO_IA_ENTRADA_2') errores.push('la entrada no es LABORATORIO_IA_ENTRADA_2')
  if (entrada.confirmadoPorOperador?.documentoId !== IDENTIDAD.documentoId) errores.push('la entrada es de otro documento')
  if (renglonesOcr.length !== IDENTIDAD.renglones || confirmaciones.length !== IDENTIDAD.renglones) errores.push(`la entrada no tiene los ${IDENTIDAD.renglones} renglones esperados`)
  for (const { numeroLinea } of renglonesOcr) {
    const confirmacion = confirmaciones.find((item) => item.numeroLinea === numeroLinea)
    const articulo = articulos.find((item) => item.numeroLinea === numeroLinea)
    if (confirmacion == null || articulo == null || confirmacion.articuloSesId !== articulo.articuloSesId) errores.push(`renglón ${numeroLinea}: sin artículo SES o presentación confirmada coherentes`)
  }
  // Presentación histórica correcta de la línea 7: PACK ×24.
  const linea7 = confirmaciones.find((item) => item.numeroLinea === 7)
  if (linea7?.modoFacturacion !== 'PACK' || linea7?.unidadesPorPackConfirmadas !== 24) errores.push('la línea 7 debe ser PACK ×24 (presentación histórica correcta)')

  // Referencias históricas: se verifican y nunca se envían; ninguna de sus salidas puede estar en lo que recibe la IA.
  let historica = null
  try {
    const bytes = await readFile(rutaHistorica.respuesta)
    if (sha256(bytes) !== IDENTIDAD.respuestaHistoricaSha256) errores.push('la respuesta histórica de INTEGRAL_5 no es la original (huella distinta)')
    historica = JSON.parse(bytes.toString('utf8'))
    if (sha256(await readFile(rutaHistorica.evaluacion)) !== IDENTIDAD.evaluacionHistoricaSha256) errores.push('la evaluación histórica de INTEGRAL_5 no es la original (huella distinta)')
  } catch {
    errores.push('no se pudieron leer la respuesta y la evaluación históricas de INTEGRAL_5')
  }

  const solicitud = {
    model: MODELO,
    reasoning: { effort: RAZONAMIENTO },
    instructions: INSTRUCCIONES,
    input: [{ role: 'user', content: contenidoConsultaLaboratorioIa({ entrada, pdf }) }],
    text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA, strict: true, schema: ESQUEMA_RESPUESTA } },
    max_output_tokens: MAX_OUTPUT_TOKENS,
    store: false,
  }
  const textoEntrada = solicitud.input[0].content.find(({ type }) => type === 'input_text').text
  if (historica?.json != null) {
    const salidas = new Set()
    for (const renglon of historica.json.renglones ?? []) {
      for (const derivacion of renglon.derivaciones ?? []) for (const campo of ['formula', 'condicionJs', 'explicacionCondicionJs']) if (typeof derivacion[campo] === 'string') salidas.add(derivacion[campo])
      for (const campo of Object.values(renglon)) if (typeof campo?.calculo === 'string') salidas.add(campo.calculo)
    }
    const enviado = `${solicitud.instructions}\n${textoEntrada}`
    for (const salida of salidas) if (salida.length >= 12 && enviado.includes(salida)) errores.push('una salida de INTEGRAL_5 llegó a lo que recibiría la IA')
  }
  const revisable = structuredClone(solicitud)
  for (const parte of revisable.input[0].content) if (parte.type === 'input_file') parte.file_data = `[PDF en base64: ${pdf.tamanoBytes} bytes, sha256 ${pdf.sha256}]`
  const huellas = {
    instrucciones: VERSION_INSTRUCCIONES,
    instruccionesSha256: sha256(INSTRUCCIONES),
    esquema: VERSION_RESPUESTA,
    esquemaSha256: sha256(JSON.stringify(ESQUEMA_RESPUESTA)),
    entradaSha256: sha256(textoEntrada),
    pdfSha256: pdf.sha256,
    solicitud: sha256(canonico(revisable)),
  }
  return {
    errores: [...new Set(errores)],
    solicitud,
    revisable,
    huellas,
    pdf,
    referenciaTokensSalidaIntegral5: historica?.usage?.output_tokens ?? null,
    resumen: {
      renglones: renglonesOcr.length,
      presentaciones: confirmaciones.map(({ numeroLinea, modoFacturacion, unidadesPorPackConfirmadas }) => `${numeroLinea}:${modoFacturacion}${unidadesPorPackConfirmadas ? `×${unidadesPorPackConfirmadas}` : ''}`).join(' '),
      caracteresInstrucciones: INSTRUCCIONES.length,
      caracteresEntrada: textoEntrada.length,
      caracteresEsquema: JSON.stringify(ESQUEMA_RESPUESTA).length,
    },
  }
}

// ── Validación estructural y cobertura de la respuesta (no es un evaluador económico) ───────────────────────────────────────────────────
export const revisarEstructura = ({ json, entrada }) => {
  if (json == null) return { valida: false, errores: ['la respuesta no es JSON'], cobertura: null }
  const errores = validarEsquema(json) ? [] : validarEsquema.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`)
  const esperadas = (entrada.conocidoPorSes?.articulosPorRenglon ?? []).map(({ numeroLinea, articuloSesId }) => [numeroLinea, articuloSesId])
  const recibidas = (json.renglones ?? []).map((renglon) => [renglon.numeroLinea, renglon.articuloSesId])
  const faltan = esperadas.filter(([linea]) => !recibidas.some(([otra]) => otra === linea)).map(([linea]) => linea)
  const sobran = recibidas.filter(([linea]) => !esperadas.some(([otra]) => otra === linea)).map(([linea]) => linea)
  const repetidos = recibidas.map(([linea]) => linea).filter((linea, indice, lista) => lista.indexOf(linea) !== indice)
  const articuloDistinto = recibidas.filter(([linea, articulo]) => esperadas.some(([otra, esperado]) => otra === linea && esperado !== articulo)).map(([linea]) => linea)
  return { valida: errores.length === 0, errores, cobertura: { esperados: esperadas.length, recibidos: recibidas.length, faltan, sobran, repetidos, articuloDistinto, completa: faltan.length + sobran.length + repetidos.length + articuloDistinto.length === 0 } }
}

// ── Línea de comandos ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const principal = async () => {
  const argumentos = process.argv.slice(2)
  const opcion = (nombre) => {
    const indice = argumentos.indexOf(nombre)
    return indice < 0 ? null : argumentos[indice + 1]
  }
  const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const repositorio = path.resolve(backend, '..')
  const experimentos = path.join(homedir(), '.ses-compras', 'experimentos')
  const rutaPdf = path.resolve(opcion('--pdf') ?? path.join('D:\\SES_Documentos', IDENTIDAD.empresaId, 'documentos', '2026', '10', `${IDENTIDAD.documentoId}.pdf`))
  const rutaEntrada = path.resolve(opcion('--entrada') ?? path.join(experimentos, 'integral-5-preparacion-3', 'entrada-integral-5.json'))
  const rutaHistorica = {
    respuesta: path.join(experimentos, 'integral-5-ejecucion-1', 'respuesta-integral-5-1.json'),
    evaluacion: path.join(experimentos, 'integral-5-ejecucion-1', 'evaluacion-integral-5-1.json'),
  }
  const salida = path.resolve(opcion('--salida') ?? path.join(experimentos, 'laboratorio-2-lincoln-254179'))
  const ejecutar = argumentos.includes('--ejecutar')
  const rutaSolicitud = path.join(salida, `solicitud-${CORRIDA}.json`)
  const rutaRespuesta = path.join(salida, `respuesta-${CORRIDA}.json`)
  const rutaMetricas = path.join(salida, `metricas-${CORRIDA}.json`)
  if (!fueraDelRepositorio(salida, repositorio)) throw new Error(`La salida (${salida}) está dentro del repositorio: la evidencia se guarda fuera`)

  const preparada = await prepararSolicitud({ rutaPdf, rutaEntrada, rutaHistorica })
  const { huellas, resumen } = preparada
  console.log(`${IDENTIDAD.descripcion} · ${resumen.renglones} renglones · presentaciones ${resumen.presentaciones}`)
  console.log(`${preparada.errores.length === 0 ? 'OK ' : 'ERROR'} PDF original (${preparada.pdf.tamanoBytes} bytes, sha256 ${huellas.pdfSha256.slice(0, 12)}…), entrada congelada y referencias históricas verificadas`)
  for (const error of preparada.errores) console.log(`      - ${error}`)
  if (preparada.errores.length > 0) throw new Error('Se aborta: la preparación tiene errores. No se escribió nada ni se llamó a la API.')
  console.log(`- Modelo ${MODELO}, razonamiento ${RAZONAMIENTO}, máximo ${MAX_OUTPUT_TOKENS} tokens de salida (INTEGRAL_5: 128000; salida real histórica: ${preparada.referenciaTokensSalidaIntegral5 ?? '?'}), store: false`)
  console.log(`- Texto enviado: instrucciones ${resumen.caracteresInstrucciones} car., entrada ${resumen.caracteresEntrada} car., esquema ${resumen.caracteresEsquema} car. (+ el PDF)`)
  console.log(`- Instrucciones ${huellas.instrucciones} (${huellas.instruccionesSha256.slice(0, 12)}…) · esquema ${huellas.esquema} (${huellas.esquemaSha256.slice(0, 12)}…)`)
  console.log(`- Huella de la solicitud (confirmarla para ejecutar): ${huellas.solicitud}`)

  // Preparación local: se escribe la solicitud revisable (sin el PDF); nunca se sobrescribe una distinta.
  const registroPreparacion = {
    version: 'LABORATORIO_2_PREPARACION_1',
    corrida: CORRIDA,
    identidad: { ...IDENTIDAD },
    configuracion: { modelo: MODELO, razonamiento: RAZONAMIENTO, maxOutputTokens: MAX_OUTPUT_TOKENS, timeoutMs: TIMEOUT_MS, transporteTimeoutMs: TRANSPORTE_TIMEOUT_MS },
    huellas,
    referenciaTokensSalidaIntegral5: preparada.referenciaTokensSalidaIntegral5,
    resumen,
    solicitud: preparada.revisable,
  }
  if (await existe(rutaSolicitud)) {
    const previa = JSON.parse(await readFile(rutaSolicitud, 'utf8'))
    if (canonico(previa.huellas) !== canonico(huellas) || canonico(previa.configuracion) !== canonico(registroPreparacion.configuracion)) {
      throw new Error(`${rutaSolicitud} ya existe y es distinta de la solicitud actual: no se sobrescribe`)
    }
    console.log(`Preparación ya escrita y sin cambios: ${rutaSolicitud}`)
  } else if (!ejecutar) {
    await mkdir(salida, { recursive: true })
    await writeFile(rutaSolicitud, `${JSON.stringify(registroPreparacion, null, 2)}\n`, { flag: 'wx' })
    console.log(`Preparación escrita: ${rutaSolicitud}`)
  } else {
    throw new Error(`Falta la preparación local revisada (solicitud-${CORRIDA}.json): ejecutá primero la preparación sin --ejecutar`)
  }

  if (!ejecutar) {
    console.log('Preparación local terminada. No se llamó a OpenAI. Para la consulta real: --ejecutar --confirmar-solicitud <huella de arriba>.')
    return
  }

  // ── Consulta real: una sola llamada, sin reintentos ──────────────────────────────────────────────────────────────────────────────────
  const confirmacion = opcion('--confirmar-solicitud')
  if (typeof confirmacion !== 'string' || confirmacion === '') throw new Error('--ejecutar exige --confirmar-solicitud <huella de la solicitud revisada en la preparación>')
  if (confirmacion !== huellas.solicitud) throw new Error(`la huella confirmada (${confirmacion}) no es la de la solicitud actual (${huellas.solicitud}): revisar de nuevo la preparación`)
  if (await existe(rutaRespuesta) || await existe(rutaMetricas)) throw new Error('Ya existe una respuesta o métricas de esta prueba: no se repite la consulta ni se sobrescribe nada')
  process.loadEnvFile(path.join(backend, '.env'))
  const { obtenerOpenAIIntegralConfig } = await import('../../src/config/openaiIntegralConfig.js')
  const apiKey = obtenerOpenAIIntegralConfig().apiKey
  if (!apiKey) throw new Error('OPENAI_API_KEY no está configurada')
  const { crearClienteOpenAIContextual } = await import('../../src/services/clienteOpenAIContextual.js')
  const cliente = crearClienteOpenAIContextual({ apiKey, timeoutMs: TIMEOUT_MS, transporteTimeoutMs: TRANSPORTE_TIMEOUT_MS })
  // La respuesta se reserva con escritura exclusiva ANTES de llamar: si algo falla después, no queda forma de repetir por accidente.
  await writeFile(rutaRespuesta, JSON.stringify({ estado: 'RESERVADA', huellas }, null, 2), { flag: 'wx' })
  const inicio = Date.now()
  const entrada = JSON.parse(await readFile(rutaEntrada, 'utf8'))
  try {
    const response = await cliente.responses.create(preparada.solicitud)
    const duracionMs = Date.now() - inicio
    const texto = textoDeSalida(response)
    let json = null
    try { json = JSON.parse(texto) } catch { /* se conserva el texto tal cual */ }
    const incompleta = response.status === 'incomplete'
    await writeFile(rutaRespuesta, `${JSON.stringify({
      ejecutadaEn: new Date().toISOString(),
      respuestaId: typeof response.id === 'string' ? response.id : null,
      requestId: typeof response._request_id === 'string' ? response._request_id : null,
      estadoRespuesta: response.status ?? null,
      incompleteDetails: incompleta ? (response.incomplete_details ?? null) : null,
      modelo: response.model ?? MODELO,
      razonamiento: RAZONAMIENTO,
      duracionMs,
      usage: response.usage ?? null,
      huellas,
      texto,
      json,
    }, null, 2)}\n`)
    const estructura = incompleta ? { valida: false, errores: ['respuesta incompleta: no se revisa'], cobertura: null } : revisarEstructura({ json, entrada })
    const salidaTokens = response.usage?.output_tokens ?? null
    await writeFile(rutaMetricas, `${JSON.stringify({
      estado: response.status ?? null,
      duracionMs,
      modelo: response.model ?? MODELO,
      razonamiento: RAZONAMIENTO,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      tokens: {
        entrada: response.usage?.input_tokens ?? null,
        salida: salidaTokens,
        razonamiento: response.usage?.output_tokens_details?.reasoning_tokens ?? null,
        total: response.usage?.total_tokens ?? null,
      },
      comparacionConIntegral5: {
        tokensSalidaIntegral5: preparada.referenciaTokensSalidaIntegral5,
        tokensSalidaEstaPrueba: salidaTokens,
        proporcion: salidaTokens != null && preparada.referenciaTokensSalidaIntegral5 ? Number((salidaTokens / preparada.referenciaTokensSalidaIntegral5).toFixed(4)) : null,
      },
      estructura,
      respuestaId: typeof response.id === 'string' ? response.id : null,
    }, null, 2)}\n`)
    console.log(`Estado ${response.status}; ${salidaTokens ?? '?'} tokens de salida; ${(duracionMs / 1000).toFixed(1)} s. Respuesta: ${rutaRespuesta} · Métricas: ${rutaMetricas}`)
    console.log(`Estructura: ${estructura.valida ? 'válida' : 'inválida'}${estructura.cobertura ? `; cobertura ${estructura.cobertura.recibidos}/${estructura.cobertura.esperados}${estructura.cobertura.completa ? '' : ' (incompleta)'}` : ''}`)
  } catch (error) {
    // Un error técnico se registra y termina: nunca se reintenta.
    const duracionMs = Date.now() - inicio
    const detalle = { nombre: error?.name ?? null, codigo: error?.code ?? null, estadoHttp: error?.status ?? null, mensaje: String(error?.message ?? error), solicitudId: error?.request_id ?? null }
    await writeFile(rutaRespuesta, `${JSON.stringify({ ejecutadaEn: new Date().toISOString(), duracionMs, huellas, error: detalle }, null, 2)}\n`)
    await writeFile(rutaMetricas, `${JSON.stringify({ estado: 'FALLIDA', duracionMs, modelo: MODELO, razonamiento: RAZONAMIENTO, maxOutputTokens: MAX_OUTPUT_TOKENS, tokens: null, error: detalle }, null, 2)}\n`)
    console.error(`La consulta falló (${detalle.mensaje}); registrado en ${rutaRespuesta}. No se reintenta.`)
    process.exitCode = 1
  } finally {
    await cliente.cerrar?.()
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await principal().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
