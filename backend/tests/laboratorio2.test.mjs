import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { ESQUEMA_RESPUESTA_COMPACTA_2, HUELLA_ESQUEMA_COMPACTA_2 } from '../src/domain/laboratorioIa/contratoCompacta2.js'
import { INSTRUCCIONES_PROMPT_7_VOCABULARIO } from '../src/domain/laboratorioIa/promptsLaboratorio2Vocabulario.js'
import { crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import {
  CONFIG_LABORATORIO_2,
  HUELLA_ESQUEMA_LABORATORIO_2,
  HUELLA_INSTRUCCIONES_LABORATORIO_2,
  HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_3,
  HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6,
  HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO,
  construirSolicitudLaboratorio2,
  crearLaboratorio2Service,
  huellasPromptYEsquema,
} from '../src/services/laboratorio2Service.js'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// Laboratorio 2: prompt/esquema originales, entrada dinámica, consulta con cliente simulado y persistencia. Sin base de datos,
// sin red, sin OpenAI y sin escrituras en HFSQL.

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const PIE_VACIO = { totalImpreso: null, origenTotal: 'INCIERTO', conceptos: [], incertidumbres: [] }
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const dbSoloLectura = () => new Proxy({}, {
  get: (_, tabla) => {
    if (tabla !== 'compras_proveedores') throw new Error(`acceso no permitido: ${String(tabla)}`)
    return { findUnique: async () => ({ hfsql_proveedores_id: 555 }) }
  },
})
const base = () => ({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA, windevApiUrl: 'http://windev.test' })

const armar = ({ dir, llamadas = [], respuesta = null, habilitada = true, precios = () => null }) => {
  const contextoService = { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: async () => pdfFactura() }
  const presentaciones = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => dir, ahora: () => new Date('2026-11-12T12:00:00.000Z') })
  const interpretacion = crearLaboratorioIaInterpretacionService({
    contextoService,
    crearCliente: () => { throw new Error('el servicio de la Etapa 2 no debe consultar a la IA') },
    obtenerConfig: () => { throw new Error('sin configuración') },
    fetchImpl: async (url) => ({ ok: true, json: async () => [{ ...fichaWinDev(Number(String(url).split('/').pop())), pack_compra: 12 }] }),
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir }),
  })
  const ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') })
  const cliente = {
    responses: {
      create: async (solicitud) => {
        llamadas.push(solicitud)
        if (respuesta instanceof Error) throw respuesta
        return respuesta ?? {
          id: 'resp_sintetica', status: 'completed', model: 'gpt-6-astra', _request_id: 'req_1',
          usage: { input_tokens: 1000, output_tokens: 500, total_tokens: 1500, output_tokens_details: { reasoning_tokens: 50 } },
          output_text: JSON.stringify({
            version: 'LABORATORIO_2_RESPUESTA_COMPACTA_2',
            renglones: [[1, null], ...Object.entries(ARTICULOS)].map(([numeroLinea, articuloSesId]) => ({
              numeroLinea: Number(numeroLinea), articuloSesId, cantidadFisica: '10', costoUnitarioFisico: '1.00', netoLinea: '10.00', impuestoInterno: null, importesDocumentales: [], explicacion: 'x', incertidumbres: [],
            })),
            pieFiscal: PIE_VACIO,
            observaciones: [],
          }),
        }
      },
    },
    cerrar: async () => {},
  }
  const servicio = crearLaboratorio2Service({
    contextoService,
    presentacionesService: presentaciones,
    interpretacionService: interpretacion,
    crearCliente: () => cliente,
    obtenerConfig: () => ({ apiKey: 'clave-sintetica' }),
    guardaIA: { ejecutar: async (_ctx, accion) => accion() },
    registrarIA: () => {},
    consultaHabilitada: () => habilitada,
    cargarDatosOcr: async () => null,
    precios,
    ejecuciones,
    modosDocumentales: crearModoDocumentalStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') }),
  })
  return { servicio, presentaciones, ejecuciones }
}
const guardarAsociacion = (presentaciones, numeroLinea, extra = {}) => presentaciones.guardar({
  ...base(), numeroLinea,
  cuerpo: {
    articuloSesId: ARTICULOS[numeroLinea], origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null,
    packCompraConfirmadoRevision: numeroLinea === 3 ? '6.000000' : '1.000000', ...extra,
  },
})
// Por omisión también confirma el modo documental UNIDADES (sin esa confirmación la entrada no se prepara).
const guardarTodas = async (presentaciones, servicio, modo = { general: 'UNIDADES' }) => {
  for (const numeroLinea of Object.keys(ARTICULOS).map(Number)) await guardarAsociacion(presentaciones, numeroLinea)
  if (modo != null) await servicio.guardarModoDocumental({ ...base(), cuerpo: modo })
}

test('el prompt y el esquema son literalmente los originales (huellas SHA-256 verificadas)', () => {
  assert.equal(HUELLA_INSTRUCCIONES_LABORATORIO_2, '4e29209c33c372577c07c24610e57c89ffa1ddd9c48176195955433ad0dc2d77')
  assert.equal(HUELLA_ESQUEMA_LABORATORIO_2, '6fd1250177e6d3c4b3b4b9c5fa8af2e330060088608acd9a1ea48945eb67b2af')
  assert.deepEqual(huellasPromptYEsquema('LABORATORIO_2_PROMPT_2'), { instruccionesSha256: HUELLA_INSTRUCCIONES_LABORATORIO_2, esquemaSha256: HUELLA_ESQUEMA_LABORATORIO_2 })
})

test('la solicitud usa los parámetros probados y el PDF con detail high', () => {
  const pdf = pdfFactura()
  const solicitud = construirSolicitudLaboratorio2({ entrada: { version: 'x' }, pdf })
  assert.deepEqual(
    [solicitud.model, solicitud.reasoning, solicitud.max_output_tokens, solicitud.store],
    ['gpt-6.1-terra', { effort: 'low' }, 32000, false],
  )
  assert.deepEqual([CONFIG_LABORATORIO_2.timeoutMs, CONFIG_LABORATORIO_2.transporteTimeoutMs], [900_000, 960_000])
  assert.equal(solicitud.text.format.strict, true)
  assert.equal(solicitud.text.format.name, 'laboratorio_2_respuesta_compacta_2', 'las ejecuciones nuevas responden con COMPACTA_2')
  const [archivo, texto] = solicitud.input[0].content
  assert.deepEqual([archivo.type, archivo.detail, texto.type], ['input_file', 'high', 'input_text'])
})

test('sin matching ni Pack Compra guardados la entrada no se prepara y se listan los renglones', async () => {
  const { servicio } = armar({ dir: mkdtempSync(join(tmpdir(), 'labo2-')) })
  await servicio.guardarModoDocumental({ ...base(), cuerpo: { general: 'UNIDADES' } })
  const resultado = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  assert.equal(resultado.preparada, false)
  assert.equal(resultado.entrada, null)
  assert.deepEqual(resultado.problemas.map(({ numeroLinea, codigo }) => [numeroLinea, codigo]), Object.keys(ARTICULOS).map((n) => [Number(n), 'SIN_ASOCIACION']))
})

test('un artículo sin Pack Compra confirmado bloquea la preparación', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const { servicio, presentaciones } = armar({ dir })
  await servicio.guardarModoDocumental({ ...base(), cuerpo: { general: 'UNIDADES' } })
  for (const numeroLinea of [2, 3, 5, 6]) await guardarAsociacion(presentaciones, numeroLinea)
  await presentaciones.guardar({ ...base(), numeroLinea: 4, cuerpo: { articuloSesId: ARTICULOS[4], confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null } })
  const resultado = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  assert.equal(resultado.preparada, false)
  assert.deepEqual(resultado.problemas.map(({ numeroLinea, codigo }) => [numeroLinea, codigo]), [[4, 'PACK_COMPRA_PENDIENTE']])
})

test('entrada con el modo documental confirmado: modoFacturacion resuelto por renglón, Pack Compra aparte y maestro HFSQL aparte', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const { servicio, presentaciones } = armar({ dir })
  await guardarTodas(presentaciones, servicio)
  const resultado = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  assert.equal(resultado.preparada, true)
  assert.deepEqual([resultado.requeridos, resultado.confirmados], [5, 5])
  const { entrada } = resultado
  assert.equal(entrada.version, 'LABORATORIO_IA_ENTRADA_2')
  assert.deepEqual(Object.keys(entrada).sort(), ['confirmadoPorOperador', 'conocidoPorSes', 'observadoEnDocumento', 'sugerenciasSES', 'version'])
  // El PackCompra no se presenta como una modalidad confirmada: queda como dato del artículo y como sugerencia de SES.
  assert.equal('modoFacturacionGeneral' in entrada.confirmadoPorOperador, false)
  for (const renglon of entrada.confirmadoPorOperador.renglones) {
    assert.deepEqual([renglon.modoFacturacion, renglon.unidadesPorPackConfirmadas], [null, null])
  }
  const tres = entrada.confirmadoPorOperador.renglones.find(({ numeroLinea }) => numeroLinea === 3)
  assert.equal(tres.packCompraConfirmadoRevision, '6.000000')
  assert.equal(entrada.conocidoPorSes.articulosPorRenglon.find(({ numeroLinea }) => numeroLinea === 3).maestro.unidadesPorPackCompra, '12')
  assert.deepEqual(resultado.huellas, {
    instrucciones: 'LABORATORIO_2_PROMPT_7_VOCABULARIO',
    esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2',
    instruccionesSha256: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO,
    esquemaSha256: HUELLA_ESQUEMA_COMPACTA_2,
  })
})

test('consulta: una sola llamada con el prompt original, respuesta íntegra y ejecución persistida sin sobrescribir', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarTodas(presentaciones, servicio)
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'usuario-1' })
  assert.equal(llamadas.length, 1, 'una sola consulta, sin reintentos')
  assert.equal(llamadas[0].instructions.length > 1000, true)
  assert.equal(llamadas[0].model, 'gpt-6.1-terra')
  assert.equal(ejecucion.estado, 'COMPLETADA')
  assert.equal(ejecucion.guardada, true)
  assert.equal(ejecucion.estructura.valida, true)
  assert.equal(ejecucion.estructura.cobertura.completa, true)
  assert.deepEqual(ejecucion.metricas.tokens, { entrada: 1000, salida: 500, razonamiento: 50, total: 1500 })
  assert.equal(ejecucion.metricas.costoEstimadoUsd, null, 'sin tarifa configurada no se inventa un costo')
  assert.equal(ejecucion.evaluacionOperador, null, 'no se declara éxito automáticamente')

  // Junto a la ejecución sólo está el archivo del modo documental (no UUID: el listado de ejecuciones lo ignora).
  const archivos = readdirSync(join(dir, 'laboratorio-2', EMPRESA, DOCUMENTO_ID)).filter((nombre) => /^[0-9a-f-]{36}.json$/.test(nombre))
  assert.equal(archivos.length, 1)
  const guardado = JSON.parse(readFileSync(join(dir, 'laboratorio-2', EMPRESA, DOCUMENTO_ID, archivos[0]), 'utf8'))
  assert.equal(guardado.tipo, 'LABORATORIO_2')
  assert.equal(guardado.versiones.instruccionesSha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO)
  assert.equal(guardado.versiones.esquemaSha256, HUELLA_ESQUEMA_COMPACTA_2)
  assert.deepEqual(guardado.configuracion, { model: 'gpt-6.1-terra', reasoningEffort: 'low', maxOutputTokens: 32000, timeoutMs: 900000, transporteTimeoutMs: 960000, store: false })
  assert.equal(guardado.documento.id, DOCUMENTO_ID)
  assert.equal(guardado.empresaId, EMPRESA)
  assert.equal(guardado.matching.length, 5)
  assert.equal(guardado.solicitud.input[0].content[0].file_data.startsWith('[PDF en base64'), true, 'el PDF no se copia')
  assert.doesNotMatch(JSON.stringify(guardado), /clave-sintetica/)
  assert.deepEqual(JSON.parse(guardado.respuestaOriginal.texto), guardado.respuestaOriginal.json)

  // Una segunda consulta crea otra ejecución; la primera no se toca.
  await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'usuario-1' })
  assert.equal(readdirSync(join(dir, 'laboratorio-2', EMPRESA, DOCUMENTO_ID)).filter((nombre) => /^[0-9a-f-]{36}.json$/.test(nombre)).length, 2)
  const lista = await servicio.listar({ empresaId: EMPRESA, id: DOCUMENTO_ID })
  assert.equal(lista.length, 2)
  assert.deepEqual(await servicio.obtener({ empresaId: EMPRESA, id: DOCUMENTO_ID, ejecucionId: ejecucion.ejecucionId }).then(({ respuesta }) => respuesta), ejecucion.respuesta)
})

test('una respuesta fuera del esquema o incompleta se conserva y se informa, sin declararla correcta', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const incompleta = {
    id: 'resp_2', status: 'completed', model: 'gpt-6-astra', usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
    output_text: JSON.stringify({ version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: [{ numeroLinea: 2, articuloSesId: 7703 }], observaciones: [] }),
  }
  const { servicio, presentaciones } = armar({ dir, respuesta: incompleta })
  await guardarTodas(presentaciones, servicio)
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: null, usuarioId: 'u' })
  assert.equal(ejecucion.estado, 'COMPLETADA')
  assert.equal(ejecucion.estructura.valida, false)
  assert.equal(ejecucion.estructura.cobertura.completa, false)
  assert.deepEqual(ejecucion.estructura.cobertura.faltan, [1, 3, 4, 5, 6])
  assert.ok(ejecucion.respuestaTexto.includes('LABORATORIO_2_RESPUESTA_COMPACTA_1'))
})

test('un error del proveedor deja la ejecución FALLIDA, sin reintentos, y se propaga', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const llamadas = []
  const { servicio, presentaciones, ejecuciones } = armar({ dir, llamadas, respuesta: Object.assign(new Error('boom'), { status: 500 }) })
  await guardarTodas(presentaciones, servicio)
  await assert.rejects(servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'u' }))
  assert.equal(llamadas.length, 1)
  const [registro] = await ejecuciones.listar({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID })
  assert.equal(registro.estado, 'FALLIDA')
  assert.ok(registro.error.codigo)
})

test('la consulta exige la bandera, no admite datos del navegador y no se ejecuta con la entrada incompleta', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await assert.rejects(servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' } }), (error) => error.code === 'LABO2_ENTRADA_NO_PREPARADA' && error.status === 422)
  await guardarTodas(presentaciones, servicio)
  await assert.rejects(servicio.consultar({ ...base(), cuerpo: { matching: [] } }), (error) => error.code === 'CAMPOS_NO_ADMITIDOS')
  const deshabilitada = armar({ dir, llamadas, habilitada: false })
  await assert.rejects(deshabilitada.servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' } }), (error) => error.status === 403)
  assert.equal(llamadas.length, 0)
})

test('evaluación del operador: sólo EXITO, PARCIAL o FALLO, y queda guardada aparte de la respuesta', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const { servicio, presentaciones } = armar({ dir })
  await guardarTodas(presentaciones, servicio)
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'u' })
  await assert.rejects(servicio.evaluar({ empresaId: EMPRESA, id: DOCUMENTO_ID, ejecucionId: ejecucion.ejecucionId, cuerpo: { resultado: 'GENIAL' } }), (error) => error.status === 400)
  const evaluada = await servicio.evaluar({ empresaId: EMPRESA, id: DOCUMENTO_ID, ejecucionId: ejecucion.ejecucionId, usuarioId: 'u', cuerpo: { resultado: 'PARCIAL', nota: 'renglón 3' } })
  assert.equal(evaluada.evaluacionOperador.resultado, 'PARCIAL')
  assert.deepEqual(evaluada.respuesta, ejecucion.respuesta)
})

test('aislamiento: el servicio no escribe en la base ni en HFSQL ni toca registro, stock o precios', async () => {
  const fuente = readFileSync(new URL('../src/services/laboratorio2Service.js', import.meta.url), 'utf8')
  // Sin accesos de escritura a la base ni llamadas a WinDev/HFSQL; la única llamada externa es la consulta a la IA.
  assert.doesNotMatch(fuente, /\.(upsert|delete|createMany|updateMany|deleteMany)\(|\$transaction|\$executeRaw|prisma|fetchWinDev|stock\/actualizar|comprobantes\.controller/)
  const rutas = readFileSync(new URL('../src/routes/laboratorio2.routes.js', import.meta.url), 'utf8')
  assert.deepEqual([...rutas.matchAll(/router\.(\w+)\(/g)].map(([, metodo]) => metodo), [
    // use: cadena empresarial + guardia de reserva de la factura.
    'use', 'use', 'get', 'get', 'put', 'post', 'get', 'get', 'put', 'put', 'post', 'get', 'post',
  ])
  assert.match(rutas, /router\.use\(exigirLaboratorioSalvoOperativas\(OPERATIVAS\), autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa, exigirOcrEnOperativas\(OPERATIVAS\)\)/)
})

test('hidratación: reutiliza la resolución SES por CUIT exacto y sólo acepta una coincidencia', async () => {
  const fuente = {
    entrada: { observadoEnDocumento: { comprobante: { proveedorImpreso: { cuit: '30-53837538-8' } } } },
  }
  const crear = (coincidencias) => crearLaboratorio2Service({
    contextoService: { obtenerContexto: async () => ({ documento: { pdfSha256: 'abc' } }) },
    ejecuciones: { listar: async () => [] }, // sin interpretación COMPACTA_2 guardada: rige la fuente original
    cargarFuenteHidratacion: async () => fuente,
  }).fuenteHidratacion({ db: { $queryRaw: async () => coincidencias }, id: 'doc' })

  assert.deepEqual((await crear([{ id: 17 }])).proveedor, {
    cuit: '30-53837538-8', proveedorId: 17, requiereOperador: false,
  })
  assert.deepEqual((await crear([])).proveedor, {
    cuit: '30-53837538-8', proveedorId: null, requiereOperador: true,
  })
  assert.deepEqual((await crear([{ id: 17 }, { id: 18 }])).proveedor, {
    cuit: '30-53837538-8', proveedorId: null, requiereOperador: true,
  })
})

// ───────── LABORATORIO_2_PROMPT_3 ─────────
test('PROMPT_3 = PROMPT_2 íntegro + la sección de impuestos internos de combustibles; PROMPT_2 sigue intacto', async () => {
  const { AMPLIACION_PROMPT_3, INSTRUCCIONES_PROMPT_3, PROMPTS_LABORATORIO_2, PROMPT_ACTIVO_LABORATORIO_2 } = await import('../src/domain/laboratorioIa/promptsLaboratorio2.js')
  const { INSTRUCCIONES, ESQUEMA_RESPUESTA } = await import('../scripts/experimentos/laboratorio2Lincoln254179.mjs')
  const prompt2 = PROMPTS_LABORATORIO_2.LABORATORIO_2_PROMPT_2
  const prompt3 = PROMPTS_LABORATORIO_2.LABORATORIO_2_PROMPT_3
  // PROMPT_2: texto literal original (huella histórica).
  assert.equal(prompt2.instrucciones, INSTRUCCIONES)
  assert.equal(prompt2.sha256, HUELLA_INSTRUCCIONES_LABORATORIO_2)
  // PROMPT_3: PROMPT_2 como prefijo exacto + una sola sección agregada.
  assert.equal(prompt3.instrucciones, INSTRUCCIONES_PROMPT_3)
  assert.equal(prompt3.sha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_3)
  assert.ok(prompt3.instrucciones.startsWith(`${INSTRUCCIONES}\n\n`))
  assert.equal(prompt3.instrucciones.slice(INSTRUCCIONES.length + 2), AMPLIACION_PROMPT_3)
  assert.notEqual(prompt3.sha256, prompt2.sha256)
  // El esquema no cambia.
  assert.equal(huellasPromptYEsquema('LABORATORIO_2_PROMPT_3').esquemaSha256, HUELLA_ESQUEMA_LABORATORIO_2)
  assert.equal(huellasPromptYEsquema('LABORATORIO_2_PROMPT_2').esquemaSha256, HUELLA_ESQUEMA_LABORATORIO_2)
  assert.deepEqual(Object.keys(ESQUEMA_RESPUESTA.properties.renglones.items.properties), [
    'numeroLinea', 'articuloSesId', 'cantidadFisica', 'costoUnitarioFisico', 'netoLinea', 'impuestoInterno', 'importesDocumentales', 'explicacion', 'incertidumbres',
  ])
  assert.equal(PROMPT_ACTIVO_LABORATORIO_2, 'LABORATORIO_2_PROMPT_6', 'PROMPT_3 sigue disponible, pero las ejecuciones nuevas usan PROMPT_6')
})

test('la sección agregada recoge las ocho reglas del contrato y no nombra proveedores ni agrega fórmulas', async () => {
  const { AMPLIACION_PROMPT_3 } = await import('../src/domain/laboratorioIa/promptsLaboratorio2.js')
  for (const fragmento of [
    'combustible',
    'alternativas del mismo componente',
    'Nunca los sumes entre sí',
    'impuestoInterno = ICL/ITC + IDC',
    'únicamente un impuesto interno total',
    'sólo un componente',
    'null y explicá la incertidumbre',
    'declaralo desconocido',
    'No inventes valores ni uses tablas fiscales externas',
    'incluidos en el precio o son adicionales',
    'no los dupliques',
    'IVA y las percepciones separados',
    'corresponder al artículo (renglón)',
  ]) assert.ok(AMPLIACION_PROMPT_3.includes(fragmento), fragmento)
  assert.doesNotMatch(AMPLIACION_PROMPT_3, /Trafigura|Puma|Lincoln|Baidist|Maxiconsumo/i)
})

test('las ejecuciones nuevas usan PROMPT_7_VOCABULARIO + COMPACTA_2 (solicitud, versión y huellas guardadas); PROMPT_2 y PROMPT_3 siguen disponibles', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarTodas(presentaciones, servicio)
  const preparada = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  assert.equal(preparada.huellas.instrucciones, 'LABORATORIO_2_PROMPT_7_VOCABULARIO')
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'u' })
  assert.equal(llamadas.length, 1)
  assert.ok(llamadas[0].instructions.includes('El importe de impuestoInterno debe corresponder al artículo (renglón), no sólo al pie fiscal global.'), 'PROMPT_3 íntegro')
  assert.equal(llamadas[0].instructions, INSTRUCCIONES_PROMPT_7_VOCABULARIO, 'exactamente el texto validado')
  assert.deepEqual(llamadas[0].text.format.schema, ESQUEMA_RESPUESTA_COMPACTA_2, 'exactamente el contrato validado')
  assert.equal(ejecucion.versiones.instrucciones, 'LABORATORIO_2_PROMPT_7_VOCABULARIO')
  assert.equal(ejecucion.versiones.esquema, 'LABORATORIO_2_RESPUESTA_COMPACTA_2')
  assert.equal(ejecucion.versiones.instruccionesSha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO)
  assert.equal(ejecucion.versiones.esquemaSha256, HUELLA_ESQUEMA_COMPACTA_2)
  // PROMPT_2 sigue construyéndose tal cual, con la huella histórica.
  const historica = construirSolicitudLaboratorio2({ entrada: { version: 'x' }, pdf: pdfFactura(), version: 'LABORATORIO_2_PROMPT_2' })
  assert.equal(createHash('sha256').update(historica.instructions).digest('hex'), HUELLA_INSTRUCCIONES_LABORATORIO_2)
  const prompt6 = construirSolicitudLaboratorio2({ entrada: { version: 'x' }, pdf: pdfFactura(), version: 'LABORATORIO_2_PROMPT_6' })
  assert.equal(createHash('sha256').update(prompt6.instructions).digest('hex'), HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6, 'PROMPT_6 sigue reproducible con su huella')
  assert.deepEqual({ ...prompt6, instructions: null }, { ...historica, instructions: null }, 'las versiones anteriores siguen usando COMPACTA_1')
})

// ───────── Selector manual de modelo y razonamiento ─────────
const respuestaCon = ({ modelo, esfuerzo, tokens = { input_tokens: 2000, output_tokens: 1000, total_tokens: 3000, output_tokens_details: { reasoning_tokens: 100 } } }) => ({
  id: 'resp_x', status: 'completed', model: modelo, reasoning: { effort: esfuerzo }, usage: tokens,
  output_text: JSON.stringify({
    version: 'LABORATORIO_2_RESPUESTA_COMPACTA_2',
    renglones: [[1, null], ...Object.entries(ARTICULOS)].map(([numeroLinea, articuloSesId]) => ({
      numeroLinea: Number(numeroLinea), articuloSesId, cantidadFisica: '1', costoUnitarioFisico: '1.00', netoLinea: '1.00', impuestoInterno: null, importesDocumentales: [], explicacion: 'x', incertidumbres: [],
    })),
    pieFiscal: PIE_VACIO,
    observaciones: [],
  }),
})

test('selector: sin selección rige Terra Low (modelo habitual, sin selección del operador) y la preparación ofrece el catálogo', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarTodas(presentaciones, servicio)
  const preparada = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  assert.deepEqual(preparada.seleccionPredeterminada, { modelo: 'gpt-6.1-terra', razonamiento: 'low' })
  assert.deepEqual(preparada.modelosDisponibles.map(({ modelo, niveles }) => [modelo, niveles]), [['gpt-6-astra', ['low', 'medium', 'high']], ['gpt-5.6-sol', ['low', 'medium', 'high']], ['gpt-6-luna', ['low', 'medium', 'high']], ['gpt-6.1-terra', ['low', 'medium', 'high']]])
  for (const cuerpo of [undefined, null, {}]) {
    const ejecucion = await servicio.consultar({ ...base(), cuerpo, usuarioId: 'u' })
    assert.equal(ejecucion.configuracion.model, 'gpt-6.1-terra')
    assert.equal(ejecucion.configuracion.reasoningEffort, 'low')
  }
  assert.deepEqual(llamadas.map((l) => [l.model, l.reasoning.effort, l.max_output_tokens, l.store]), Array(3).fill(['gpt-6.1-terra', 'low', 32000, false]))
})

test('selector: cambiar modelo o razonamiento modifica la solicitud enviada; el prompt, el esquema y la entrada no cambian', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarTodas(presentaciones, servicio)
  await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', modelo: 'gpt-5.6-sol', razonamiento: 'high' }, usuarioId: 'u' })
  await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', razonamiento: 'medium' }, usuarioId: 'u' })
  await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', modelo: 'gpt-5.6-sol' }, usuarioId: 'u' })
  assert.deepEqual(llamadas.map((l) => [l.model, l.reasoning.effort]), [['gpt-5.6-sol', 'high'], ['gpt-6.1-terra', 'medium'], ['gpt-5.6-sol', 'low']])
  assert.equal(new Set(llamadas.map((l) => l.instructions)).size, 1, 'mismo PROMPT_7_VOCABULARIO en todas')
  assert.equal(createHash('sha256').update(llamadas[0].instructions).digest('hex'), HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO)
  assert.equal(new Set(llamadas.map((l) => JSON.stringify(l.text.format.schema))).size, 1)
  assert.equal(new Set(llamadas.map((l) => JSON.stringify(l.input))).size, 1, 'misma entrada y PDF')
})

test('selector: las combinaciones y claves inválidas se rechazan sin llamar a la API ni crear ejecuciones', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const llamadas = []
  const { servicio, presentaciones, ejecuciones } = armar({ dir, llamadas })
  await guardarTodas(presentaciones, servicio)
  const rechazos = [
    [{ modelo: 'gpt-4o', razonamiento: 'low' }, 'MODELO_NO_ADMITIDO'],
    [{ modelo: 'constructor', razonamiento: 'low' }, 'MODELO_NO_ADMITIDO'],
    [{ modelo: 'gpt-6-astra', razonamiento: 'xhigh' }, 'RAZONAMIENTO_NO_ADMITIDO'],
    [{ modelo: 'gpt-5.6-sol', razonamiento: 'ultra' }, 'RAZONAMIENTO_NO_ADMITIDO'],
    [{ razonamiento: '' }, 'RAZONAMIENTO_NO_ADMITIDO'],
    [{ modelo: 'gpt-6-astra', matching: [] }, 'CAMPOS_NO_ADMITIDOS'],
    [{ modelo: 'gpt-6-astra', max_output_tokens: 1 }, 'CAMPOS_NO_ADMITIDOS'],
    [[], 'CAMPOS_NO_ADMITIDOS'],
  ]
  for (const [cuerpo, codigo] of rechazos) {
    await assert.rejects(servicio.consultar({ ...base(), cuerpo, usuarioId: 'u' }), (error) => error.code === codigo && error.status === 400, JSON.stringify(cuerpo))
  }
  assert.equal(llamadas.length, 0)
  assert.deepEqual(await ejecuciones.listar({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID }), [])
})

test('cada ejecución conserva su configuración solicitada y utilizada, el prompt y su costo estimado; no se sobrescriben', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const tarifas = { 'gpt-5.6-sol': { entrada: 2, salida: 10 } }
  const { servicio, presentaciones } = armar({ dir, precios: (modelo) => tarifas[modelo] ?? null, respuesta: respuestaCon({ modelo: 'gpt-5.6-sol-2026-10-01', esfuerzo: 'high' }) })
  await guardarTodas(presentaciones, servicio)
  const sol = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', modelo: 'gpt-5.6-sol', razonamiento: 'high' }, usuarioId: 'u' })
  assert.deepEqual(
    [sol.metricas.modeloSolicitado, sol.metricas.modeloUtilizado, sol.metricas.razonamientoSolicitado, sol.metricas.razonamientoUtilizado],
    ['gpt-5.6-sol', 'gpt-5.6-sol-2026-10-01', 'high', 'high'],
  )
  assert.equal(sol.versiones.instrucciones, 'LABORATORIO_2_PROMPT_7_VOCABULARIO')
  assert.equal(sol.configuracion.model, 'gpt-5.6-sol')
  // Costo estimado = 2000 × 2/1e6 + 1000 × 10/1e6 = 0.014; el facturado no está disponible.
  assert.equal(sol.metricas.costo.estimadoUsd, 0.014)
  assert.equal(sol.metricas.costo.facturadoUsd, null)
  assert.match(sol.metricas.costo.nota, /no es el costo facturado/)
  assert.deepEqual(sol.metricas.tokens, { entrada: 2000, salida: 1000, razonamiento: 100, total: 3000 })
  assert.equal(typeof sol.metricas.duracionMs, 'number')

  // Otro modelo sin tarifa: no se estima (nunca cero) y no hereda la tarifa de otro modelo.
  const { servicio: otro } = armar({ dir, precios: (modelo) => tarifas[modelo] ?? null, respuesta: respuestaCon({ modelo: 'gpt-6-astra', esfuerzo: 'low' }) })
  const astra = await otro.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'u' })
  assert.equal(astra.metricas.costo.estimadoUsd, null)
  assert.equal(astra.metricas.costoEstimadoUsd, null)
  assert.match(astra.metricas.costo.nota, /Sin tarifa/)

  const lista = await servicio.listar({ empresaId: EMPRESA, id: DOCUMENTO_ID })
  assert.equal(lista.length, 2)
  const porModelo = Object.fromEntries(lista.map((fila) => [fila.modeloSolicitado, fila]))
  const fila = porModelo['gpt-5.6-sol']
  assert.deepEqual([fila.razonamientoSolicitado, fila.prompt, fila.tokens.total, fila.costoEstimadoUsd], ['high', 'LABORATORIO_2_PROMPT_7_VOCABULARIO', 3000, 0.014])
  assert.deepEqual([porModelo['gpt-6.1-terra'].razonamientoSolicitado, porModelo['gpt-6.1-terra'].costoEstimadoUsd], ['low', null])
})

test('las ejecuciones históricas (sin los campos nuevos) siguen accesibles y listables', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const { servicio, ejecuciones } = armar({ dir })
  const historica = await ejecuciones.crear({
    empresaId: EMPRESA,
    usuarioId: 'u',
    documento: { id: DOCUMENTO_ID, estado: 'PROCESADO', versionOcr: 'compras_documento_v2', comprobante: {}, proveedorId: 7, proveedorImpreso: {}, pdf: {} },
    contenido: { tipo: 'LABORATORIO_2', configuracion: { model: 'gpt-6-astra', reasoningEffort: 'low', maxOutputTokens: 32000 }, versiones: { instrucciones: 'LABORATORIO_2_PROMPT_2' }, entrada: {}, matching: [] },
  })
  await ejecuciones.actualizar({
    empresaId: EMPRESA,
    documentoId: DOCUMENTO_ID,
    ejecucionId: historica.ejecucionId,
    cambios: () => ({ estado: 'COMPLETADA', metricas: { modelo: 'gpt-6-astra', razonamiento: 'low', duracionMs: 39898, tokens: { entrada: 10831, salida: 3412, razonamiento: 505, total: 14243 }, costoEstimadoUsd: null }, evaluacionOperador: { resultado: 'EXITO' } }),
  })
  const [fila] = await servicio.listar({ empresaId: EMPRESA, id: DOCUMENTO_ID })
  assert.deepEqual(
    [fila.modeloSolicitado, fila.razonamientoSolicitado, fila.prompt, fila.evaluacionOperador, fila.duracionMs, fila.tokens.total, fila.costoEstimadoUsd],
    ['gpt-6-astra', 'low', 'LABORATORIO_2_PROMPT_2', 'EXITO', 39898, 14243, null],
  )
  const abierta = await servicio.obtener({ empresaId: EMPRESA, id: DOCUMENTO_ID, ejecucionId: historica.ejecucionId })
  assert.equal(abierta.versiones.instrucciones, 'LABORATORIO_2_PROMPT_2')
})

test('sin consultas adicionales: preparar, listar y obtener no llaman a la API; cada consultar hace una sola llamada', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarTodas(presentaciones, servicio)
  await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  await servicio.listar({ empresaId: EMPRESA, id: DOCUMENTO_ID })
  assert.equal(llamadas.length, 0)
  const e = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', modelo: 'gpt-5.6-sol', razonamiento: 'medium' }, usuarioId: 'u' })
  await servicio.obtener({ empresaId: EMPRESA, id: DOCUMENTO_ID, ejecucionId: e.ejecucionId })
  assert.equal(llamadas.length, 1)
})

test('GPT-6 Luna y GPT-6.1 Terra: identificadores exactos de la API, solicitud con su modelo y niveles validados', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarTodas(presentaciones, servicio)
  await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', modelo: 'gpt-6-luna', razonamiento: 'medium' }, usuarioId: 'u' })
  await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', modelo: 'gpt-6.1-terra', razonamiento: 'high' }, usuarioId: 'u' })
  assert.deepEqual(llamadas.map((l) => [l.model, l.reasoning.effort]), [['gpt-6-luna', 'medium'], ['gpt-6.1-terra', 'high']])
  // Los nombres comerciales no son identificadores de API.
  for (const alias of ['GPT-6 Luna', 'GPT-6.1 Terra', 'gpt-6.1-luna', 'gpt-6-terra']) {
    await assert.rejects(servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', modelo: alias, razonamiento: 'low' }, usuarioId: 'u' }), (error) => error.code === 'MODELO_NO_ADMITIDO')
  }
  // Sólo se ofrecen low / medium / high.
  for (const modelo of ['gpt-6-luna', 'gpt-6.1-terra']) {
    for (const nivel of ['none', 'xhigh', 'max']) {
      await assert.rejects(servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', modelo, razonamiento: nivel }, usuarioId: 'u' }), (error) => error.code === 'RAZONAMIENTO_NO_ADMITIDO')
    }
  }
  assert.equal(llamadas.length, 2)
})
