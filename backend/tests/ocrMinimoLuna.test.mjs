import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  DOCUMENTOS_OCR_MINIMO, ESQUEMA_OCR_MINIMO, INSTRUCCIONES_OCR_MINIMO, construirSolicitudOcrMinimo, detectarFormato, estimarCostoOcrMinimo,
  extraerUso, textoInspeccion, validarExtraccionOcrMinimo, verificarIdentidadDocumento,
} from '../scripts/experimentos/contratoOcrMinimoLuna.js'
import { ejecutarOcrMinimoLuna, prepararDocumentoOcrMinimo } from '../scripts/experimentos/ocrMinimoLuna.mjs'

// Sin red, sin OpenAI, sin base de datos: cliente simulado y archivos temporales.
const campo = (valor, estado = 'LEGIBLE', evidencia = null) => ({ estado, valor: estado === 'LEGIBLE' ? valor : null, evidencia })
const respuestaValida = () => ({
  proveedor: { razonSocial: campo('Lincoln Refrescos'), cuit: campo('30-53837538-8') },
  comprobante: { tipo: campo('FACTURA A'), puntoVenta: campo('0004'), numero: campo('00254179') },
  renglones: [
    { orden: 1, codigo: campo('030644'), descripcion: campo('PEPSI 70KCAL PET X6 1500CC'), cantidad: campo('1.000'), unidad: campo(null, 'AUSENTE'), clasificacion: 'ARTICULO' },
    { orden: 2, codigo: campo('030648'), descripcion: campo('PEPSI 70KCAL 4X6 354CC'), cantidad: campo('0.018'), unidad: campo(null, 'AUSENTE'), clasificacion: 'ARTICULO' },
    { orden: 3, codigo: campo(null, 'ILEGIBLE', 'dígitos borrosos'), descripcion: campo('FLETE'), cantidad: campo(null, 'AMBIGUA', '10 o 18'), unidad: campo(null, 'AUSENTE'), clasificacion: 'CONCEPTO' },
  ],
})
const pdfFalso = (relleno = 'a') => Buffer.from(`%PDF-1.4\n${relleno}\n%%EOF`)
const jpegFalso = () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const sha = (b) => createHash('sha256').update(b).digest('hex')

const clienteSimulado = (response, { falla = null } = {}) => {
  const llamadas = []
  return { llamadas, responses: { create: async (solicitud) => { llamadas.push(solicitud); if (falla) throw falla; return response } } }
}
const responseOk = (json = respuestaValida(), extra = {}) => ({
  id: 'resp_123', status: 'completed', model: 'gpt-6-luna-2026-10-01', reasoning: { effort: 'low' }, output_text: JSON.stringify(json),
  usage: { input_tokens: 4000, output_tokens: 1000, total_tokens: 5000, input_tokens_details: { cached_tokens: 128 }, output_tokens_details: { reasoning_tokens: 300 } },
  ...extra,
})

const preparado = async (bytes = pdfFalso(), clave = 'lincoln') => {
  const dir = mkdtempSync(join(tmpdir(), 'ocr-min-'))
  const archivo = join(dir, 'doc.bin')
  writeFileSync(archivo, bytes)
  // Se registra la huella del archivo de prueba como copia conocida de forma local al test.
  DOCUMENTOS_OCR_MINIMO[clave].copiasConocidas.push(sha(bytes))
  return prepararDocumentoOcrMinimo({ documento: clave, archivo })
}

test('el esquema es estricto: todas las propiedades requeridas y sin propiedades adicionales', () => {
  const revisar = (nodo, ruta) => {
    if (nodo?.type === 'object') {
      assert.equal(nodo.additionalProperties, false, ruta)
      assert.deepEqual([...nodo.required].sort(), Object.keys(nodo.properties).sort(), ruta)
      for (const [k, v] of Object.entries(nodo.properties)) revisar(v, `${ruta}.${k}`)
    }
    if (nodo?.type === 'array') revisar(nodo.items, `${ruta}[]`)
  }
  revisar(ESQUEMA_OCR_MINIMO, 'raíz')
})

test('la solicitud: una llamada gpt-6-luna low, Structured Outputs estricto, store false, sin OCR V2 ni matching', () => {
  const bytes = pdfFalso()
  const s = construirSolicitudOcrMinimo({ bytes, sha256: sha(bytes) })
  assert.equal(s.model, 'gpt-6-luna')
  assert.deepEqual(s.reasoning, { effort: 'low' })
  assert.equal(s.store, false)
  assert.equal(s.text.format.type, 'json_schema')
  assert.equal(s.text.format.strict, true)
  assert.equal(s.input.length, 1)
  assert.equal(s.input[0].content[0].type, 'input_file')
  assert.match(s.input[0].content[0].file_data, /^data:application\/pdf;base64,/)
  assert.doesNotMatch(JSON.stringify(s.input[0].content[1]), /OCR|matching|SES/)
  assert.doesNotMatch(INSTRUCCIONES_OCR_MINIMO, /Lincoln|Nanni|Baidist|Trafigura/i, 'sin conocimiento por proveedor')
  assert.match(INSTRUCCIONES_OCR_MINIMO, /0\.018/)
})

test('una imagen JPEG viaja como input_image sin alterar sus bytes', () => {
  const bytes = jpegFalso()
  const s = construirSolicitudOcrMinimo({ bytes, sha256: sha(bytes) })
  const parte = s.input[0].content[0]
  assert.equal(parte.type, 'input_image')
  assert.equal(parte.image_url, `data:image/jpeg;base64,${bytes.toString('base64')}`)
  assert.deepEqual(detectarFormato(bytes), { tipo: 'IMAGEN', mime: 'image/jpeg' })
  assert.equal(detectarFormato(Buffer.from('texto plano')), null)
  assert.throws(() => construirSolicitudOcrMinimo({ bytes: Buffer.from('texto'), sha256: 'x' }))
})

test('identidad: el catálogo trae los cuatro documentos (34 renglones) y rechaza archivos con otro hash', () => {
  assert.deepEqual(Object.values(DOCUMENTOS_OCR_MINIMO).map((d) => d.renglones), [13, 11, 6, 4])
  assert.equal(Object.values(DOCUMENTOS_OCR_MINIMO).reduce((t, d) => t + d.renglones, 0), 34)
  const nanni = DOCUMENTOS_OCR_MINIMO.nanni
  assert.match(nanni.sha256, /^[0-9a-f]{64}$/)
  assert.equal(verificarIdentidadDocumento('nanni', pdfFalso('otro')).ok, false)
  assert.equal(verificarIdentidadDocumento('desconocido', pdfFalso()).ok, false)
})

test('preparar rechaza un archivo que no es el documento esperado', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ocr-min-'))
  const archivo = join(dir, 'otro.pdf')
  writeFileSync(archivo, pdfFalso('comprobante distinto'))
  await assert.rejects(prepararDocumentoOcrMinimo({ documento: 'nanni', archivo }), /no corresponde/)
})

test('validación local: acepta una respuesta coherente y cuenta estados', () => {
  const v = validarExtraccionOcrMinimo(respuestaValida())
  assert.equal(v.ok, true, v.errores.join('; '))
  assert.equal(v.renglones, 3)
  assert.equal(v.estados.ILEGIBLE, 1)
  assert.equal(v.estados.AMBIGUA, 1)
})

test('validación local: detecta valor con estado no legible, LEGIBLE sin valor, orden roto y cantidad numérica', () => {
  const r = respuestaValida()
  r.renglones[0].codigo = { estado: 'ILEGIBLE', valor: '0306', evidencia: null }
  r.renglones[1].descripcion = { estado: 'LEGIBLE', valor: null, evidencia: null }
  r.renglones[2].orden = 7
  r.renglones[0].cantidad = { estado: 'LEGIBLE', valor: 1, evidencia: null }
  const { ok, errores } = validarExtraccionOcrMinimo(r)
  assert.equal(ok, false)
  assert.ok(errores.some((e) => /codigo: estado ILEGIBLE con valor/.test(e)))
  assert.ok(errores.some((e) => /descripcion: LEGIBLE sin valor/.test(e)))
  assert.ok(errores.some((e) => /orden 7/.test(e)))
  assert.ok(errores.some((e) => /cantidad: valor no es string/.test(e)))
})

test('costo: entrada*tarifa + salida*tarifa sin duplicar razonamiento; sin tarifa es null', () => {
  const tokens = extraerUso(responseOk().usage)
  assert.deepEqual(tokens, { entrada: 4000, salida: 1000, razonamiento: 300, cache: 128, total: 5000 })
  assert.equal(estimarCostoOcrMinimo(tokens, { entrada: 1, salida: 4 }), 0.008)
  assert.equal(estimarCostoOcrMinimo(tokens, null), null)
  assert.equal(estimarCostoOcrMinimo(extraerUso(null), { entrada: 1, salida: 4 }), null)
})

test('ejecución simulada: una llamada, métricas completas, archivos separados y facturado null', async () => {
  const p = await preparado()
  const cliente = clienteSimulado(responseOk())
  const raiz = mkdtempSync(join(tmpdir(), 'ocr-res-'))
  const { directorio, metricas } = await ejecutarOcrMinimoLuna({ documento: 'lincoln', preparado: p, cliente, tarifa: { entrada: 1, salida: 4 }, raizResultados: raiz })
  assert.equal(cliente.llamadas.length, 1)
  assert.equal(metricas.estado, 'COMPLETADA')
  assert.equal(metricas.modeloSolicitado, 'gpt-6-luna')
  assert.equal(metricas.modeloUtilizado, 'gpt-6-luna-2026-10-01')
  assert.equal(metricas.modeloCoincide, true)
  assert.equal(metricas.razonamientoUtilizado, 'low')
  assert.equal(metricas.respuestaId, 'resp_123')
  assert.equal(metricas.costoFacturadoUsd, null)
  assert.equal(metricas.costoEstimadoUsd, 0.008)
  assert.equal(metricas.renglonesExtraidos, 3)
  assert.equal(metricas.renglonesEsperados, 11)
  assert.equal(metricas.cumpleEsquema, true)
  assert.equal(metricas.sha256, p.identidad.sha256)
  assert.deepEqual(metricas.json, respuestaValida())
  assert.deepEqual(readdirSync(directorio).sort(), ['extraccion.json', 'inspeccion.txt', 'metricas.json', 'respuesta-cruda.txt', 'solicitud.json'])
  assert.doesNotMatch(readFileSync(join(directorio, 'solicitud.json'), 'utf8'), /base64,[A-Za-z0-9+/]{8}/, 'el registro no guarda el documento en base64')
  assert.match(readFileSync(join(directorio, 'inspeccion.txt'), 'utf8'), /"0\.018"/)

  // Una segunda ejecución con el mismo instante no sobrescribe la anterior.
  const fijo = () => new Date('2026-11-11T12:00:00Z')
  await ejecutarOcrMinimoLuna({ documento: 'lincoln', preparado: p, cliente: clienteSimulado(responseOk()), tarifa: null, raizResultados: raiz, ahora: fijo })
  await assert.rejects(ejecutarOcrMinimoLuna({ documento: 'lincoln', preparado: p, cliente: clienteSimulado(responseOk()), tarifa: null, raizResultados: raiz, ahora: fijo }), /EEXIST/)
})

test('modelo distinto al solicitado se marca; respuesta incompleta o error de API quedan registrados sin reintentar', async () => {
  const p = await preparado(pdfFalso('b'))
  const raiz = mkdtempSync(join(tmpdir(), 'ocr-res-'))
  const otro = await ejecutarOcrMinimoLuna({ documento: 'lincoln', preparado: p, cliente: clienteSimulado(responseOk(respuestaValida(), { model: 'gpt-6-astra' })), tarifa: null, raizResultados: raiz })
  assert.equal(otro.metricas.modeloCoincide, false)
  assert.equal(otro.metricas.costoEstimadoUsd, null)

  const incompleta = clienteSimulado({ id: 'r2', status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, model: 'gpt-6-luna', output_text: '{"proveedor":', usage: { input_tokens: 10, output_tokens: 20000 } })
  const inc = await ejecutarOcrMinimoLuna({ documento: 'lincoln', preparado: p, cliente: incompleta, tarifa: null, raizResultados: raiz })
  assert.equal(inc.metricas.estado, 'INCOMPLETA')
  assert.equal(incompleta.llamadas.length, 1)
  assert.equal(existsSync(join(inc.directorio, 'extraccion.json')), false)

  const error = Object.assign(new Error('rate limit'), { status: 429 })
  const caido = clienteSimulado(null, { falla: error })
  const fallo = await ejecutarOcrMinimoLuna({ documento: 'lincoln', preparado: p, cliente: caido, tarifa: null, raizResultados: raiz })
  assert.equal(fallo.metricas.estado, 'FALLIDA')
  assert.equal(fallo.metricas.error.estadoHttp, 429)
  assert.equal(caido.llamadas.length, 1, 'sin reintentos')
})

test('inspección manual marca ilegibles y ambiguos sin inventar valores', () => {
  const texto = textoInspeccion({ documento: DOCUMENTOS_OCR_MINIMO.lincoln, json: respuestaValida() })
  assert.match(texto, /<ILEGIBLE> \(dígitos borrosos\)/)
  assert.match(texto, /<AMBIGUA> \(10 o 18\)/)
  assert.match(texto, /cant "0\.018"/)
})

test('el ejecutable no importa servicios productivos de OCR ni de Review', () => {
  const fuentes = ['contratoOcrMinimoLuna.js', 'ocrMinimoLuna.mjs'].map((f) => readFileSync(new URL(`../scripts/experimentos/${f}`, import.meta.url), 'utf8')).join('\n')
  assert.doesNotMatch(fuentes, /extractorDocumentoCompras|prisma|laboratorioIa(Interpretacion|Presentaciones)Service|interpretacionIntegral|\.env['"]\)\s*,\s*['"]w/)
})
