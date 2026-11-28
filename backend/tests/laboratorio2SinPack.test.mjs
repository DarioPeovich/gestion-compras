import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { auditarEntradaSinPack, construirEntradaSinPack, resumenEliminado } from '../src/domain/laboratorioIa/entradaSinPackLaboratorio2.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonoma.js'
import {
  FRASE_ORIGINAL_8_8, FRASE_SIN_PACK, HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, INSTRUCCIONES_PROMPT_8_8_SIN_PACK, derivarInstruccionesSinPack,
} from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPack.js'
import {
  CASOS, EMPRESA_ID, cargarReferencia, compararRespuestas, construirManifiesto, ejecutarCaso, prepararCaso, verificarConfirmacion,
} from '../scripts/experimentos/laboratorio2SinPackExperimento.mjs'

// Experimento PROMPT_8.8_SIN_PACK. Todo con dobles: sin OpenAI, sin red, sin HFSQL ni PostgreSQL. Las pruebas con ejecuciones reales guardadas se omiten si no están en esta máquina.
const sha256 = (dato) => createHash('sha256').update(dato).digest('hex')

const entradaConPack = () => ({
  version: 'LABORATORIO_IA_ENTRADA_2',
  observadoEnDocumento: { comprobante: { tipo: 'FACTURA', numero: 2169 }, renglones: [{ numeroLinea: 1, celdas: { Descripcion: 'GASEOSA X 6 UN', Cantidad: '3 PACK' } }, { numeroLinea: 2, celdas: { Descripcion: 'AGUA 500CC', Cantidad: '12' } }] },
  conocidoPorSes: {
    articulosPorRenglon: [
      { numeroLinea: 1, articuloSesId: 523, origenAsociacion: 'DOCUMENTO', maestro: { descripcion: 'GASEOSA X 1.5 LTS.', alicuotaIva: '21', unidadesPorPackVenta: '6', unidadesPorPackCompra: '24', relacionConProveedor: true, codigoProveedorEnMaestro: 'A1', precioCostoUnitarioReferenciaSes: '2818' } },
      { numeroLinea: 2, articuloSesId: 615, origenAsociacion: 'DOCUMENTO', maestro: { descripcion: 'AGUA 500CC', alicuotaIva: '21', unidadesPorPackVenta: null, unidadesPorPackCompra: null, relacionConProveedor: false, codigoProveedorEnMaestro: null, precioCostoUnitarioReferenciaSes: '1075' } },
    ],
  },
  confirmadoPorOperador: {
    origen: 'REVISION', documentoId: 'doc-1',
    renglones: [
      { numeroLinea: 1, articuloSesId: 523, modoFacturacion: null, unidadesPorPackConfirmadas: null, packCompraConfirmadoRevision: '6.000000' },
      { numeroLinea: 2, articuloSesId: 615, modoFacturacion: null, unidadesPorPackConfirmadas: null, packCompraConfirmadoRevision: '1.000000' },
    ],
  },
})
const CABECERA = 'JSON de la factura del PDF adjunto (OCR V2) y contexto SES:\n'
const respuestaDe = ({ cantidad1 = '18', alternativas = null, total = '401635.74' } = {}) => ({
  version: 'LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1',
  renglones: [
    { numeroLinea: 1, articuloSesId: 523, cantidadFisica: cantidad1, costoUnitarioFisico: '3115.61', netoLinea: '56081.01', impuestoInterno: '0', tipoRenglon: 'ARTICULO', alternativasCantidad: alternativas },
    { numeroLinea: 2, articuloSesId: 615, cantidadFisica: '12', costoUnitarioFisico: '1000', netoLinea: '12000', impuestoInterno: '0', tipoRenglon: 'ARTICULO', alternativasCantidad: null },
  ],
  resultadoFiscal: { total: { importe: total }, netos: { sumaNetosRenglones: '68081.01' } },
})
const ejecucionDe = (entrada = entradaConPack(), extra = {}) => {
  const texto = `${CABECERA}${JSON.stringify(entrada)}`
  return {
    ejecucionId: 'ej-1',
    estado: 'COMPLETADA',
    documento: { id: 'doc-1' },
    estructura: { valida: true },
    versiones: { instruccionesSha256: HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, entradaSha256: sha256(texto) },
    solicitud: {
      model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, instructions: INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1,
      input: [{ role: 'user', content: [{ type: 'input_file', filename: 'x.pdf', file_data: '[PDF]', detail: 'high' }, { type: 'input_text', text: texto }] }],
      text: { format: { type: 'json_schema', name: 'esquema', strict: true, schema: { type: 'object' } } }, max_output_tokens: 32000, store: false,
    },
    pdfEnviado: { sha256: 'a'.repeat(64), tamanoBytes: 4 },
    entrada,
    metricas: { tokens: { entrada: 9000, salida: 4000, total: 13000 }, costoEstimadoUsd: 0.029, costo: { tarifaUsdPorMillon: { entrada: 1, salida: 5 } } },
    respuestaOriginal: { json: respuestaDe() },
    configuracion: { timeoutMs: 1000, transporteTimeoutMs: 2000 },
    ...extra,
  }
}
const CASO = { clave: 'prueba', etiqueta: 'prueba', documentoId: 'doc-1', ejecucionId: 'ej-1', pdfSha256: null }
const PDF = { sha256: 'a'.repeat(64), bytes: Buffer.from('%PDF') }

// ── La variante de instrucciones ────────────────────────────────────────────────────────────────────────────────────────────────────────
test('PROMPT_8.8 original permanece intacto (huella aprobada) y la variante difiere de él en EXACTAMENTE una frase', () => {
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, '7caaa4aafdc286f82eeec6def7e673bcf54c8560389fba60aceb8ce31ea38932')
  assert.equal(sha256(INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1), HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1)
  assert.ok(INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1.includes(FRASE_ORIGINAL_8_8))
  assert.equal(INSTRUCCIONES_PROMPT_8_8_SIN_PACK.replace(FRASE_SIN_PACK, FRASE_ORIGINAL_8_8), INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, 'deshaciendo la única frase se recupera PROMPT_8.8 byte a byte')
  assert.notEqual(HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1)
  assert.equal(sha256(INSTRUCCIONES_PROMPT_8_8_SIN_PACK), HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK)
  const lineasOriginal = INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1.split('\n')
  const lineasNueva = INSTRUCCIONES_PROMPT_8_8_SIN_PACK.split('\n')
  assert.equal(lineasNueva.length, lineasOriginal.length)
  assert.deepEqual(lineasNueva.map((linea, i) => i).filter((i) => lineasNueva[i] !== lineasOriginal[i]), [4], 'sólo cambia una línea')
})

test('la variante no menciona PackCompra y conserva el costo de referencia, la incertidumbre, las alternativas y las referencias a packs impresos', () => {
  const t = INSTRUCCIONES_PROMPT_8_8_SIN_PACK
  assert.equal(/pack\s*compra|packcompra|presentación de compra/i.test(t), false)
  for (const conservado of [
    'El precio de costo unitario de referencia de SES, cuando está disponible, puede ayudarte a discernir incertidumbres sobre la cantidad física recibida',
    'alternativasCantidad: null cuando lográs determinar las unidades físicas',
    'La cantidad impresa puede estar expresada en otra magnitud',
    'cantidadFisica: las unidades físicas individuales del artículo SES que se reciben',
    'costoUnitarioFisico: costo neto por unidad física',
    'LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1',
  ]) assert.ok(t.includes(conservado), conservado)
})

test('la derivación se niega si PROMPT_8.8 cambió o si la frase no existe exactamente una vez', () => {
  assert.throws(() => derivarInstruccionesSinPack(`${INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1} `), /cambió/)
  assert.throws(() => derivarInstruccionesSinPack('otro texto'), /cambió/)
})

// ── La entrada ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('la entrada pierde exactamente el PackCompra (confirmado, derivado y del maestro) y conserva todo lo demás, incluido el costo de referencia', () => {
  const original = entradaConPack()
  const copia = structuredClone(original)
  const sinPack = construirEntradaSinPack(original)
  assert.deepEqual(original, copia, 'no muta la original')
  assert.deepEqual(sinPack.confirmadoPorOperador.renglones, [{ numeroLinea: 1, articuloSesId: 523 }, { numeroLinea: 2, articuloSesId: 615 }])
  for (const articulo of sinPack.conocidoPorSes.articulosPorRenglon) assert.equal('unidadesPorPackCompra' in articulo.maestro, false)
  assert.deepEqual(sinPack.observadoEnDocumento, original.observadoEnDocumento, 'el OCR conserva los packs impresos en la factura')
  assert.deepEqual(sinPack.conocidoPorSes.articulosPorRenglon.map((a) => a.maestro.precioCostoUnitarioReferenciaSes), ['2818', '1075'], 'costo de referencia original')
  assert.deepEqual(sinPack.conocidoPorSes.articulosPorRenglon.map((a) => a.maestro.descripcion), ['GASEOSA X 1.5 LTS.', 'AGUA 500CC'])
  assert.equal(sinPack.conocidoPorSes.articulosPorRenglon[0].maestro.unidadesPorPackVenta, '6', 'el pack de VENTA es otro dato maestro y se conserva')
  const texto = JSON.stringify(sinPack)
  for (const nombre of ['packCompraConfirmadoRevision', 'unidadesPorPackConfirmadas', 'unidadesPorPackCompra', 'modoFacturacion']) assert.equal(texto.includes(nombre), false, nombre)
  assert.deepEqual(auditarEntradaSinPack({ original, sinPack }), { ok: true, hallazgos: [] })
  assert.deepEqual(resumenEliminado(original).map(({ packCompraConfirmadoRevision, unidadesPorPackCompraMaestro }) => [packCompraConfirmadoRevision, unidadesPorPackCompraMaestro]), [['6.000000', '24'], ['1.000000', null]])
})

test('la auditoría independiente detecta cada canal por el que el PackCompra podría llegar a Terra', () => {
  const original = entradaConPack()
  const limpia = () => construirEntradaSinPack(original)
  const casos = [
    ['packCompraConfirmadoRevision', (e) => { e.confirmadoPorOperador.renglones[0].packCompraConfirmadoRevision = '6.000000' }],
    ['unidadesPorPackConfirmadas', (e) => { e.confirmadoPorOperador.renglones[0].unidadesPorPackConfirmadas = 6 }],
    ['modoFacturacion', (e) => { e.confirmadoPorOperador.renglones[0].modoFacturacion = 'PACK' }],
    ['unidadesPorPackCompra del maestro', (e) => { e.conocidoPorSes.articulosPorRenglon[0].maestro.unidadesPorPackCompra = '24' }],
    ['clave nueva con pack en cualquier parte', (e) => { e.conocidoPorSes.articulosPorRenglon[1].maestro.packSugerido = '6' }],
    ['clave de presentación', (e) => { e.conocidoPorSes.presentacionHabitual = 'PACK' }],
    ['sugerenciasSES con presentación', (e) => { e.sugerenciasSES = [{ numeroLinea: 1, presentacionSugerida: 'x6' }] }],
  ]
  for (const [nombre, contaminar] of casos) {
    const sinPack = limpia()
    contaminar(sinPack)
    const { ok, hallazgos } = auditarEntradaSinPack({ original, sinPack })
    assert.equal(ok, false, nombre)
    assert.ok(hallazgos.length > 0, nombre)
  }
})

test('la auditoría detecta cambios no deseados: costo de referencia, matching, descripción u OCR distintos de los originales', () => {
  const original = entradaConPack()
  for (const [nombre, alterar] of [
    ['costo', (e) => { e.conocidoPorSes.articulosPorRenglon[0].maestro.precioCostoUnitarioReferenciaSes = '9999' }],
    ['matching', (e) => { e.confirmadoPorOperador.renglones[0].articuloSesId = 999 }],
    ['descripción SES', (e) => { e.conocidoPorSes.articulosPorRenglon[0].maestro.descripcion = 'OTRA' }],
    ['OCR', (e) => { e.observadoEnDocumento.renglones[0].celdas.Cantidad = '4 PACK' }],
    ['IVA', (e) => { e.conocidoPorSes.articulosPorRenglon[0].maestro.alicuotaIva = '10.5' }],
  ]) {
    const sinPack = construirEntradaSinPack(original)
    alterar(sinPack)
    assert.equal(auditarEntradaSinPack({ original, sinPack }).ok, false, nombre)
  }
})

// ── Referencias, solicitud y manifiesto ─────────────────────────────────────────────────────────────────────────────────────────────────
test('una referencia sólo se acepta si es una ejecución PROMPT_8.8 COMPLETADA con estructura válida cuya entrada coincide con su huella', async () => {
  const cargar = (ejecucion) => cargarReferencia({ raizResultados: '/x', caso: CASO, leer: async () => JSON.stringify(ejecucion) })
  assert.equal((await cargar(ejecucionDe())).ejecucion.ejecucionId, 'ej-1')
  await assert.rejects(cargar(ejecucionDe(entradaConPack(), { estado: 'FALLIDA' })), /COMPLETADA/)
  await assert.rejects(cargar(ejecucionDe(entradaConPack(), { estructura: { valida: false } })), /estructura válida/)
  await assert.rejects(cargar({ ...ejecucionDe(), versiones: { ...ejecucionDe().versiones, instruccionesSha256: 'f'.repeat(64) } }), /PROMPT_8.8/)
  const otraEntrada = ejecucionDe()
  otraEntrada.entrada.conocidoPorSes.articulosPorRenglon[0].maestro.precioCostoUnitarioReferenciaSes = '1'
  await assert.rejects(cargar(otraEntrada), /entrada guardada/)
  await assert.rejects(cargar(ejecucionDe(entradaConPack(), { ejecucionId: 'otra' })), /no coincide/)
  await assert.rejects(cargarReferencia({ raizResultados: '/x', caso: { ...CASO, pdfSha256: 'b'.repeat(64) }, leer: async () => JSON.stringify(ejecucionDe()) }), /PDF/)
})

test('la solicitud SIN_PACK sólo difiere de la original en las instrucciones y la entrada: mismo modelo, razonamiento, esquema, tope y PDF', () => {
  const ejecucion = ejecucionDe()
  const preparado = prepararCaso({ caso: CASO, ejecucion, pdf: PDF })
  const { solicitud } = preparado
  for (const clave of ['model', 'reasoning', 'text', 'max_output_tokens', 'store']) assert.deepEqual(solicitud[clave], ejecucion.solicitud[clave], clave)
  assert.equal(solicitud.instructions, INSTRUCCIONES_PROMPT_8_8_SIN_PACK)
  const [archivo, texto] = solicitud.input[0].content
  assert.equal(archivo.type, 'input_file')
  assert.equal(archivo.detail, 'high')
  assert.equal(archivo.filename, `${PDF.sha256}.pdf`)
  assert.equal(texto.text, `${CABECERA}${JSON.stringify(preparado.entrada)}`)
  assert.equal(/packCompra|unidadesPorPackCompra|modoFacturacion/.test(texto.text), false)
  assert.equal(preparado.solicitudRevisable.input[0].content[0].file_data, `[PDF en base64: 4 bytes, sha256 ${PDF.sha256}]`, 'la solicitud revisable no copia el PDF')
  assert.equal(preparado.huellas.entradaOriginalSha256, ejecucion.versiones.entradaSha256)
  assert.equal(preparado.auditoria.ok, true)
  assert.ok(preparado.estimacion.usdEstimado <= preparado.estimacion.usdReferencia, 'sin PackCompra la entrada es algo más corta')
})

test('el manifiesto lista los casos, el costo estimado y una huella que cambia si cambia cualquier solicitud', () => {
  const a = prepararCaso({ caso: CASO, ejecucion: ejecucionDe(), pdf: PDF })
  const manifiesto = construirManifiesto([a])
  assert.equal(manifiesto.totales.llamadas, 1)
  assert.equal(manifiesto.instrucciones.referencia88Sha256, HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1)
  const otraEntrada = entradaConPack()
  otraEntrada.conocidoPorSes.articulosPorRenglon[1].maestro.precioCostoUnitarioReferenciaSes = '1076'
  const b = prepararCaso({ caso: CASO, ejecucion: ejecucionDe(otraEntrada), pdf: PDF })
  assert.notEqual(construirManifiesto([b]).manifiestoSha256, manifiesto.manifiestoSha256)
})

test('la compuerta de la consulta real exige la huella exacta del manifiesto y respeta el tope de costo', () => {
  const manifiesto = construirManifiesto([prepararCaso({ caso: CASO, ejecucion: ejecucionDe(), pdf: PDF })])
  assert.throws(() => verificarConfirmacion({ manifiesto, confirmada: undefined }), /No se hizo ninguna llamada/)
  assert.throws(() => verificarConfirmacion({ manifiesto, confirmada: 'x'.repeat(64) }), /huella/)
  assert.throws(() => verificarConfirmacion({ manifiesto, confirmada: manifiesto.manifiestoSha256, topeUsd: 0.0001 }), /supera el tope/)
  assert.doesNotThrow(() => verificarConfirmacion({ manifiesto, confirmada: manifiesto.manifiestoSha256, topeUsd: 1 }))
})

// ── Ejecución y comparación ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('ejecutarCaso hace UNA llamada, conserva la respuesta íntegra y NO reintenta ante un fallo', async () => {
  const solicitud = prepararCaso({ caso: CASO, ejecucion: ejecucionDe(), pdf: PDF }).solicitud
  const llamadas = []
  const cliente = { responses: { create: async (s) => { llamadas.push(s); return { id: 'resp_1', status: 'completed', model: 'gpt-6.1-terra', usage: { total_tokens: 10 }, output_text: JSON.stringify(respuestaDe()) } } } }
  const resultado = await ejecutarCaso({ cliente, solicitud, obtenerTexto: (r) => r.output_text, ahora: (() => { let t = 0; return () => (t += 50) })() })
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0], solicitud)
  assert.deepEqual([resultado.respuestaProveedor.id, resultado.duracionMs, resultado.json.renglones.length], ['resp_1', 50, 2])
  let intentos = 0
  await assert.rejects(ejecutarCaso({ cliente: { responses: { create: async () => { intentos += 1; throw new Error('timeout') } } }, solicitud, obtenerTexto: () => '' }), /timeout/)
  assert.equal(intentos, 1, 'sin reintentos')
})

test('la comparación mide coincidencia de cantidades físicas, costos, alternativas y totales contra la referencia', () => {
  const referencia = respuestaDe()
  const igual = compararRespuestas({ referencia, nueva: respuestaDe() })
  assert.deepEqual([igual.resumen.identicos, igual.resumen.conDiferencias, igual.resumen.cantidadFisicaIgual, igual.resumen.totalIgual], [2, 0, 2, true])
  const distinta = compararRespuestas({ referencia, nueva: respuestaDe({ cantidad1: '3', total: '1.00' }) })
  assert.deepEqual([distinta.resumen.cantidadFisicaDistinta, distinta.resumen.conDiferencias, distinta.resumen.totalIgual], [1, 1, false])
  assert.equal(distinta.renglones[0].diferencias[0].campo, 'cantidadFisica')
  const alternativa = [{ cantidadFisica: '3', costoUnitarioFisico: '18693.67', explicacion: 'x' }]
  const conAlternativas = compararRespuestas({ referencia, nueva: respuestaDe({ alternativas: alternativa }) })
  assert.equal(conAlternativas.resumen.alternativasNuevas, 1)
  assert.equal(compararRespuestas({ referencia: respuestaDe({ alternativas: alternativa }), nueva: referencia }).resumen.alternativasPerdidas, 1)
  assert.equal(compararRespuestas({ referencia, nueva: { ...respuestaDe(), renglones: respuestaDe().renglones.slice(0, 1) } }).resumen.renglonesAusentes, 1)
  assert.equal(compararRespuestas({ referencia: respuestaDe({ cantidad1: '18.0' }), nueva: respuestaDe({ cantidad1: '18' }) }).resumen.cantidadFisicaIgual, 2, 'mismo número con distinto formato decimal')
})

// ── Aislamiento: nada de producción cambió ni se expone ─────────────────────────────────────────────────────────────────────────────────
test('PROMPT_8.8_SIN_PACK se integra de forma aditiva (desde el 27/11/2026, sólo en el servicio, importando los módulos consolidados), no toca el prompt 8.8 ni las rutas históricas, y el experimento no usa base de datos ni endpoints', async () => {
  const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
  for (const archivo of ['../src/controllers/laboratorio2.controller.js', '../src/routes/laboratorio2.routes.js', '../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonoma.js', '../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPack.js']) {
    assert.equal(/FISCAL_AUTONOMA_SIN_PACK_1/.test(await leer(archivo)), false, archivo)
  }
  const servicio = await leer('../src/services/laboratorio2Service.js')
  assert.ok(servicio.includes("from '../domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPack.js'"))
  assert.ok(servicio.includes("from '../domain/laboratorioIa/entradaSinPackLaboratorio2.js'"))
  assert.equal(/Propuestas de PackCompra|propuestasPackCompra|INFERENCIA/.test(servicio), false, 'INFERENCIA no se integra')
  const experimento = await leer('../scripts/experimentos/laboratorio2SinPackExperimento.mjs')
  assert.equal(/prisma|\$queryRaw|windev|hfsql|express|app\.use/i.test(experimento.replace(/\/\/.*$/gm, '')), false, 'sin base de datos, WinDev ni endpoints')
  assert.ok(experimento.includes("import('../../src/services/clienteOpenAIContextual.js')"), 'OpenAI sólo se importa dentro de la rama --ejecutar')
})

// ── Ejecuciones reales guardadas (se omite si no están en esta máquina) ────────────────────────────────────────────────────────────────
const RAIZ_REAL = path.join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2')
const hayReales = existsSync(path.join(RAIZ_REAL, EMPRESA_ID))

test('con las siete ejecuciones PROMPT_8.8 reales: referencias válidas, auditoría limpia y costo de referencia idéntico', { skip: !hayReales && 'las ejecuciones guardadas no están en esta máquina' }, async () => {
  for (const caso of CASOS) {
    const { ejecucion } = await cargarReferencia({ raizResultados: RAIZ_REAL, caso })
    const pdf = { sha256: ejecucion.pdfEnviado.sha256, bytes: Buffer.from('%PDF') }
    const preparado = prepararCaso({ caso, ejecucion, pdf })
    assert.equal(preparado.auditoria.ok, true, caso.clave)
    const costos = (e) => e.conocidoPorSes.articulosPorRenglon.map((a) => a.maestro?.precioCostoUnitarioReferenciaSes ?? null)
    assert.deepEqual(costos(preparado.entrada), costos(ejecucion.entrada), caso.clave)
    assert.equal(/packCompra|unidadesPorPackCompra|unidadesPorPackConfirmadas|modoFacturacion/.test(JSON.stringify(preparado.entrada)), false, caso.clave)
    assert.deepEqual(preparado.entrada.observadoEnDocumento, ejecucion.entrada.observadoEnDocumento, caso.clave)
    assert.equal(compararRespuestas({ referencia: ejecucion.respuestaOriginal.json, nueva: ejecucion.respuestaOriginal.json }).resumen.conDiferencias, 0, caso.clave)
  }
})

// ── P2 (auditoría de cierre): el comparador cuenta los impuestos del renglón ───────────────────────────────────────────────────────────
const conFiscal = (fiscalLinea) => ({ ...respuestaDe(), renglones: respuestaDe().renglones.map((r, i) => (i === 0 ? { ...r, fiscalLinea } : r)) })
const fiscal = (iva = '11777.01', extra = {}) => ({ iva: { alicuota: '21', base: '56081.01', importe: iva, origen: 'INFERIDO' }, iclItc: { importe: '0', origen: 'INFERIDO' }, idc: { importe: '0', origen: 'INFERIDO' }, otroImpuestoInterno: { importe: '0', origen: 'INFERIDO' }, ...extra })

test('el comparador cuenta como diferencia el IVA, el ICL/ITC, el IDC y otros impuestos internos del renglón (causa de P2)', () => {
  const referencia = conFiscal(fiscal())
  assert.equal(compararRespuestas({ referencia, nueva: conFiscal(fiscal()) }).resumen.identicos, 2)
  const casos = [
    ['IVA importe', fiscal('11776.01'), 'fiscalLinea.ivaImporte'],
    ['IVA base', { ...fiscal(), iva: { ...fiscal().iva, base: '56080.00' } }, 'fiscalLinea.ivaBase'],
    ['IVA alícuota', { ...fiscal(), iva: { ...fiscal().iva, alicuota: '10.5' } }, 'fiscalLinea.ivaAlicuota'],
    ['ICL/ITC', fiscal('11777.01', { iclItc: { importe: null, origen: 'INCIERTO' } }), 'fiscalLinea.iclItc'],
    ['IDC', fiscal('11777.01', { idc: { importe: '5', origen: 'INFERIDO' } }), 'fiscalLinea.idc'],
    ['otro impuesto interno', fiscal('11777.01', { otroImpuestoInterno: { importe: '1', origen: 'INFERIDO' } }), 'fiscalLinea.otroImpuestoInterno'],
  ]
  for (const [nombre, nueva, campo] of casos) {
    const { resumen, renglones } = compararRespuestas({ referencia, nueva: conFiscal(nueva) })
    assert.equal(resumen.identicos, 1, nombre)
    assert.equal(resumen.cantidadFisicaDistinta, 0, 'la cantidad física no cambió')
    assert.deepEqual(renglones[0].diferencias.map((d) => d.campo), [campo], nombre)
  }
  const unPeso = compararRespuestas({ referencia, nueva: conFiscal(fiscal('11776.01')) }).renglones[0].diferencias[0]
  assert.deepEqual([unPeso.referencia, unPeso.sinPack, unPeso.dentroDeCentavo], ['11777.01', '11776.01', false])
})

test('el comparador compara los impuestos de forma numérica y no por formato: "21" igual a "21.00", "0" igual a "0.00" y null igual a ausente; la procedencia no cuenta', () => {
  const referencia = conFiscal(fiscal())
  const mismoValorOtroFormato = fiscal('11777.010', { iclItc: { importe: '0.00', origen: 'OBSERVADO' }, idc: { importe: '0.0', origen: 'INCIERTO' } })
  mismoValorOtroFormato.iva = { alicuota: '21.00', base: '56081.010', importe: '11777.01', origen: 'OBSERVADO' }
  assert.equal(compararRespuestas({ referencia, nueva: conFiscal(mismoValorOtroFormato) }).resumen.identicos, 2)
  const sinDato = { iva: { alicuota: '21', base: '56081.01', importe: '11777.01' }, iclItc: {}, idc: null }
  assert.equal(compararRespuestas({ referencia: conFiscal(sinDato), nueva: conFiscal({ ...sinDato, otroImpuestoInterno: { importe: null } }) }).resumen.identicos, 2, 'null, ausente y objeto vacío son lo mismo')
})

// Las cifras documentadas (docs/Frontend/Laboratorio2-Interfaces-Operativas.md, 8.7) se reproducen con el comparador versionado. Se omite si las ejecuciones y respuestas no están en esta máquina.
const SALIDA_REAL = path.join(homedir(), '.ses-compras', 'experimentos', 'laboratorio-2-sin-pack')
const hayRespuestas = hayReales && CASOS.every((caso) => existsSync(path.join(SALIDA_REAL, `respuesta-sin-pack-${caso.clave}.json`)))
const DOCUMENTADO = { lopez: [18, 4, 18], 'rojo-87250': [9, 9, 9], 'rojo-86372': [18, 17, 18], giuseppe: [12, 7, 9], baidist: [6, 6, 6], 'lincoln-254179': [11, 10, 11], 'lincoln-245643': [6, 6, 6] }

test('el comparador versionado reproduce la tabla documentada de las siete facturas (59 de 80 renglones idénticos, 21 con diferencias)', { skip: !hayRespuestas && 'las respuestas del experimento no están en esta máquina' }, async () => {
  let identicos = 0
  let diferencias = 0
  for (const caso of CASOS) {
    const { ejecucion } = await cargarReferencia({ raizResultados: RAIZ_REAL, caso })
    const { json } = JSON.parse(await readFile(path.join(SALIDA_REAL, `respuesta-sin-pack-${caso.clave}.json`), 'utf8'))
    const { resumen } = compararRespuestas({ referencia: ejecucion.respuestaOriginal.json, nueva: json })
    assert.deepEqual([resumen.renglones, resumen.identicos, resumen.cantidadFisicaIgual], DOCUMENTADO[caso.clave], caso.clave)
    assert.equal(resumen.totalIgual, true, caso.clave)
    identicos += resumen.identicos
    diferencias += resumen.conDiferencias
  }
  assert.deepEqual([identicos, diferencias], [59, 21])
})
