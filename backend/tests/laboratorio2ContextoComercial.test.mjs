import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  MODALIDADES_HABITUALES_OPERADOR, PROCEDENCIA_CONTEXTO_OPERADOR, construirEntradaOperativaLaboratorio2, validarContextoComercial,
} from '../src/domain/laboratorioIa/contextoComercialLaboratorio2.js'
import { ESQUEMA_RESPUESTA_COMPACTA_2, HUELLA_ESQUEMA_COMPACTA_2 } from '../src/domain/laboratorioIa/contratoCompacta2.js'
import { HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE } from '../src/domain/laboratorioIa/promptsLaboratorio2Libre.js'
import { HUELLA_INSTRUCCIONES_PROMPT_7 } from '../src/domain/laboratorioIa/promptsLaboratorio2PieFiscal.js'
import { HUELLA_INSTRUCCIONES_PROMPT_7_VOCABULARIO, INSTRUCCIONES_PROMPT_7_VOCABULARIO } from '../src/domain/laboratorioIa/promptsLaboratorio2Vocabulario.js'
import { construirEntradaVocabulario } from '../src/services/laboratorio2LibreExperimento.js'
import {
  HUELLA_ESQUEMA_LABORATORIO_2, HUELLA_INSTRUCCIONES_LABORATORIO_2, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_3,
  HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO as HUELLA_SERVICIO,
  PROMPT_ACTIVO_LABORATORIO_2, crearLaboratorio2Service, huellasPromptYEsquema,
} from '../src/services/laboratorio2Service.js'
import { crearModoDocumentalStore } from '../src/services/laboratorio2ModoDocumentalStore.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// Entrega 1 de la integración de PROMPT_7_VOCABULARIO + COMPACTA_2 en Laboratorio 2. Todo local: sin base, sin red y sin OpenAI.

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const PACKS = { 2: '1.000000', 3: '6.000000', 4: '12.000000', 5: '1.000000', 6: '1.000000' }
const PIE_VACIO = { totalImpreso: null, origenTotal: 'INCIERTO', conceptos: [], incertidumbres: [] }
const dbSoloLectura = () => new Proxy({}, {
  get: (_, tabla) => {
    if (tabla !== 'compras_proveedores') throw new Error(`acceso no permitido: ${String(tabla)}`)
    return { findUnique: async () => ({ hfsql_proveedores_id: 555 }) }
  },
})
const base = () => ({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA, windevApiUrl: 'http://windev.test' })

const armar = ({ dir, llamadas = [], datosOcr = null }) => {
  const contextoService = { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: async () => pdfFactura() }
  const presentaciones = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => dir, ahora: () => new Date('2026-11-12T12:00:00.000Z') })
  const interpretacion = crearLaboratorioIaInterpretacionService({
    contextoService,
    crearCliente: () => { throw new Error('sin IA') },
    obtenerConfig: () => { throw new Error('sin configuración') },
    fetchImpl: async (url) => ({ ok: true, json: async () => [{ ...fichaWinDev(Number(String(url).split('/').pop())), pack_compra: 12 }] }),
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir }),
  })
  const cliente = {
    responses: {
      create: async (solicitud) => {
        llamadas.push(solicitud)
        return {
          id: 'resp_sintetica', status: 'completed', model: 'gpt-6.1-terra',
          usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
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
    consultaHabilitada: () => true,
    cargarDatosOcr: async () => datosOcr,
    precios: () => null,
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') }),
    modosDocumentales: crearModoDocumentalStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') }),
  })
  return { servicio, presentaciones }
}
const guardarArticulosYPacks = async (presentaciones) => {
  for (const numeroLinea of Object.keys(ARTICULOS).map(Number)) {
    await presentaciones.guardar({
      ...base(), numeroLinea,
      cuerpo: { articuloSesId: ARTICULOS[numeroLinea], origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null, packCompraConfirmadoRevision: PACKS[numeroLinea] },
    })
  }
}
const entradaEnviada = (solicitud) => {
  const texto = solicitud.input[0].content.find(({ type }) => type === 'input_text').text
  return JSON.parse(texto.slice(texto.indexOf('{')))
}

// ───────── prompt, contrato y huellas ─────────
test('el servicio usa PROMPT_7_VOCABULARIO y COMPACTA_2 con las huellas validadas; las versiones anteriores no cambian', () => {
  assert.equal(PROMPT_ACTIVO_LABORATORIO_2, 'LABORATORIO_2_PROMPT_7_VOCABULARIO')
  assert.equal(HUELLA_SERVICIO, '3ea01053d4e21b0f76977295a883ab9389537addbe9691a39dfae08ea37c26df')
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_7_VOCABULARIO, HUELLA_SERVICIO, 'la huella congelada del servicio coincide con el texto real')
  assert.equal(HUELLA_ESQUEMA_COMPACTA_2, 'a7d66e73136275121519d844a1208bead9dd80591428011195eac8ff05b29fd8')
  assert.deepEqual(huellasPromptYEsquema(), { instruccionesSha256: HUELLA_SERVICIO, esquemaSha256: HUELLA_ESQUEMA_COMPACTA_2 })
  // Anteriores: mismas huellas y COMPACTA_1.
  assert.deepEqual(huellasPromptYEsquema('LABORATORIO_2_PROMPT_6'), { instruccionesSha256: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6, esquemaSha256: HUELLA_ESQUEMA_LABORATORIO_2 })
  assert.equal(huellasPromptYEsquema('LABORATORIO_2_PROMPT_5').instruccionesSha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5)
  assert.equal(huellasPromptYEsquema('LABORATORIO_2_PROMPT_3').instruccionesSha256, HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_3)
  assert.equal(huellasPromptYEsquema('LABORATORIO_2_PROMPT_2').instruccionesSha256, HUELLA_INSTRUCCIONES_LABORATORIO_2)
  assert.equal(HUELLA_ESQUEMA_LABORATORIO_2, '6fd1250177e6d3c4b3b4b9c5fa8af2e330060088608acd9a1ea48945eb67b2af')
  // PROMPT_7 y PROMPT_7_LIBRE (originales de la prueba) también intactos.
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_7, 'b1316e1e2192af8cc84b420c4f5d889fe12969715ce4d8478f7ef50170146914')
  assert.ok(HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE.startsWith('b9a50c30fd625c0b'))
})

test('la consulta envía el texto y el esquema validados, sin copias, y registra versión, contrato y huellas en la ejecución', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-ctx-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarArticulosYPacks(presentaciones)
  const preparada = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  assert.deepEqual(preparada.huellas, {
    instrucciones: 'LABORATORIO_2_PROMPT_7_VOCABULARIO', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', instruccionesSha256: HUELLA_SERVICIO, esquemaSha256: HUELLA_ESQUEMA_COMPACTA_2,
  })
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'u' })
  assert.equal(llamadas[0].instructions, INSTRUCCIONES_PROMPT_7_VOCABULARIO)
  assert.deepEqual(llamadas[0].text.format.schema, ESQUEMA_RESPUESTA_COMPACTA_2)
  assert.equal(llamadas[0].text.format.name, 'laboratorio_2_respuesta_compacta_2')
  assert.equal(llamadas[0].text.format.strict, true)
  for (const [clave, valor] of Object.entries({
    instrucciones: 'LABORATORIO_2_PROMPT_7_VOCABULARIO', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', instruccionesSha256: HUELLA_SERVICIO, esquemaSha256: HUELLA_ESQUEMA_COMPACTA_2,
  })) assert.equal(ejecucion.versiones[clave], valor, clave)
  assert.match(ejecucion.versiones.entradaSha256, /^[0-9a-f]{64}$/)
  assert.equal(ejecucion.estructura.valida, true, 'la respuesta se revisa con el contrato COMPACTA_2')
  // Una respuesta con una estructura de pie inválida se informa: la revisión es la de COMPACTA_2, no la de COMPACTA_1.
  assert.equal(JSON.stringify(ejecucion.respuesta.pieFiscal), JSON.stringify(PIE_VACIO), 'la respuesta se conserva íntegra, con su pie')
})

// ───────── PackCompra ≠ modalidad confirmada ─────────
test('el PackCompra no determina una modalidad confirmada: artículo y PackCompra siguen confirmados, la modalidad no', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-ctx-'))
  const { servicio, presentaciones } = armar({ dir })
  await guardarArticulosYPacks(presentaciones)
  const { entrada } = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  assert.equal('modoFacturacionGeneral' in entrada.confirmadoPorOperador, false)
  assert.deepEqual(
    entrada.confirmadoPorOperador.renglones.map(({ numeroLinea, articuloSesId, modoFacturacion, unidadesPorPackConfirmadas, packCompraConfirmadoRevision }) => [numeroLinea, articuloSesId, modoFacturacion, unidadesPorPackConfirmadas, packCompraConfirmadoRevision]),
    Object.keys(ARTICULOS).map((n) => [Number(n), ARTICULOS[n], null, null, PACKS[n]]),
  )
  assert.deepEqual([entrada.sugerenciasSES.origen, entrada.sugerenciasSES.confirmadaPorOperador, entrada.sugerenciasSES.modalidadHabitualProveedor], ['DERIVADA_DEL_PACKCOMPRA_POR_SES', false, null])
  assert.deepEqual(entrada.sugerenciasSES.renglones.map((renglon) => [renglon.modalidadSugerida, renglon.unidadesFisicasPorPresentacionSugeridas]), Object.keys(ARTICULOS).map((n) => ['PRESENTACION', PACKS[n]]))
  // El maestro SES de cada artículo sigue llegando (el matching confirmado no se toca).
  assert.equal(entrada.conocidoPorSes.articulosPorRenglon.length, 6, 'todos los renglones del documento, con su artículo confirmado')
})

// ───────── contexto comercial del operador ─────────
test('validación del contexto comercial: sólo UNIDADES_FISICAS o PRESENTACIONES, con observación opcional acotada', () => {
  assert.deepEqual(validarContextoComercial(undefined), { contexto: null })
  assert.deepEqual(validarContextoComercial(null), { contexto: null })
  assert.deepEqual(validarContextoComercial({ modalidadHabitual: null }), { contexto: null })
  assert.deepEqual(validarContextoComercial({}), { contexto: null })
  assert.equal(validarContextoComercial({ modalidadHabitual: 'UNIDADES_FISICAS' }).contexto.modalidadHabitual, 'UNIDADES_FISICAS')
  assert.equal(validarContextoComercial({ modalidadHabitual: 'PRESENTACIONES', observacion: '  vende por bulto  ' }).contexto.observacion, 'vende por bulto')
  for (const invalido of ['UNIDADES_FISICAS', [], { modalidadHabitual: 'UNIDAD' }, { modalidadHabitual: 'constructor' }, { modalidadHabitual: 'PACK' },
    { modalidadHabitual: 'UNIDADES_FISICAS', otro: 1 }, { modalidadHabitual: 'UNIDADES_FISICAS', observacion: 5 }, { modalidadHabitual: 'UNIDADES_FISICAS', observacion: 'x'.repeat(501) },
    { observacion: 'sin modalidad' }]) {
    assert.ok(validarContextoComercial(invalido).error, JSON.stringify(invalido))
  }
  assert.deepEqual(Object.keys(MODALIDADES_HABITUALES_OPERADOR), ['UNIDADES_FISICAS', 'PRESENTACIONES'])
})

const entradaDePreparacion = async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-ctx-'))
  const { servicio, presentaciones } = armar({ dir })
  await guardarArticulosYPacks(presentaciones)
  return (await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })).entrada
}

test('la entrada operativa es idéntica (claves, orden y textos) a la de las pruebas validadas con Terra Low', async () => {
  const entrada = await entradaDePreparacion()
  // Con la entrada de preparación original (la que arma el servicio antes de quitar la modalidad), el constructor de la prueba validada produce lo mismo.
  const original = structuredClone(entrada)
  for (const renglon of original.confirmadoPorOperador.renglones) Object.assign(renglon, { modoFacturacion: 'PACK', unidadesPorPackConfirmadas: renglon.packCompraConfirmadoRevision })
  original.confirmadoPorOperador.modoFacturacionGeneral = 'PACKS'
  delete original.sugerenciasSES
  const sinContexto = construirEntradaOperativaLaboratorio2({ entrada: original, datos: null, contexto: null })
  assert.equal(JSON.stringify(sinContexto), JSON.stringify(construirEntradaVocabulario({ entrada: original, datos: null, contexto: { modalidadHabitual: null } })))
  const { contexto } = validarContextoComercial({ modalidadHabitual: 'UNIDADES_FISICAS' })
  const conContexto = construirEntradaOperativaLaboratorio2({ entrada: original, datos: null, contexto })
  assert.equal(
    JSON.stringify(conContexto),
    JSON.stringify(construirEntradaVocabulario({ entrada: original, datos: null, contexto: { modalidadHabitual: 'UNIDADES_FISICAS', procedencia: PROCEDENCIA_CONTEXTO_OPERADOR, observacion: contexto.observacion } })),
  )
  assert.deepEqual(structuredClone(entrada), entrada, 'no se muta nada')
})

test('el contexto informado llega a Terra con procedencia y confirmación explícitas, y la modalidad del documento sigue sin confirmar', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-ctx-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarArticulosYPacks(presentaciones)
  const ejecucion = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', contextoComercial: { modalidadHabitual: 'UNIDADES_FISICAS', observacion: 'Factura por unidades aunque la descripción diga packs.' } }, usuarioId: 'u' })
  const enviada = entradaEnviada(llamadas[0])
  const { sugerenciasSES } = enviada
  assert.deepEqual(sugerenciasSES.modalidadHabitualProveedor, {
    valor: 'UNIDADES_FISICAS', confirmadaPorOperador: true, procedencia: PROCEDENCIA_CONTEXTO_OPERADOR, observacion: 'Factura por unidades aunque la descripción diga packs.',
  })
  assert.equal(sugerenciasSES.origen, 'MODALIDAD_HABITUAL_DEL_PROVEEDOR')
  assert.equal(sugerenciasSES.confirmadaPorOperador, false, 'la modalidad de ESTE documento no está confirmada')
  assert.deepEqual(sugerenciasSES.renglones.map((renglon) => [renglon.modalidadSugerida, renglon.unidadesFisicasPorPresentacionSugeridas]), Object.keys(ARTICULOS).map(() => ['UNIDAD_FISICA', null]))
  assert.equal(enviada.confirmadoPorOperador.renglones.every((renglon) => renglon.modoFacturacion === null && renglon.unidadesPorPackConfirmadas === null), true)
  assert.doesNotMatch(JSON.stringify(sugerenciasSES), /multipl|dividi|obligatori|ignor|debe /i, 'sólo hechos y su procedencia: ninguna instrucción')
  assert.deepEqual(enviada, ejecucion.entrada, 'lo enviado es lo guardado')
  assert.deepEqual(ejecucion.contextoComercial, { modalidadHabitual: 'UNIDADES_FISICAS', observacion: 'Factura por unidades aunque la descripción diga packs.' })
  // El contexto sólo viaja en la entrada: el prompt no lo menciona ni cambia.
  assert.equal(llamadas[0].instructions, INSTRUCCIONES_PROMPT_7_VOCABULARIO)
})

test('PRESENTACIONES: la modalidad habitual viaja como presentación con las unidades físicas del PackCompra confirmado', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-ctx-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarArticulosYPacks(presentaciones)
  await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', contextoComercial: { modalidadHabitual: 'PRESENTACIONES' } }, usuarioId: 'u' })
  const { sugerenciasSES } = entradaEnviada(llamadas[0])
  assert.equal(sugerenciasSES.modalidadHabitualProveedor.valor, 'PRESENTACIONES')
  assert.match(sugerenciasSES.modalidadHabitualProveedor.observacion, /presentaciones comerciales/)
  assert.deepEqual(sugerenciasSES.renglones.map((renglon) => [renglon.modalidadSugerida, renglon.unidadesFisicasPorPresentacionSugeridas]), Object.keys(ARTICULOS).map((n) => ['PRESENTACION', PACKS[n]]))
})

test('el contexto es de una sola consulta: no se guarda, no se reutiliza y no contamina otra ejecución, documento o empresa', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-ctx-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarArticulosYPacks(presentaciones)
  await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', contextoComercial: { modalidadHabitual: 'UNIDADES_FISICAS' } }, usuarioId: 'u' })
  const segunda = await servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2' }, usuarioId: 'u' })
  assert.equal(entradaEnviada(llamadas[1]).sugerenciasSES.modalidadHabitualProveedor, null, 'la segunda consulta no hereda el contexto de la primera')
  assert.equal(entradaEnviada(llamadas[1]).sugerenciasSES.origen, 'DERIVADA_DEL_PACKCOMPRA_POR_SES')
  assert.equal(segunda.contextoComercial, null)
  const preparada = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  assert.equal(preparada.entrada.sugerenciasSES.modalidadHabitualProveedor, null, 'la preparación tampoco lo conserva')
  // Sólo hay archivos de ejecución: ningún almacén de contexto ni de modalidad.
  const carpeta = join(dir, 'laboratorio-2', EMPRESA, DOCUMENTO_ID)
  const archivos = readdirSync(carpeta)
  assert.equal(archivos.every((nombre) => /^[0-9a-f-]{36}\.json$/.test(nombre)), true, archivos.join(', '))
  assert.equal(archivos.length, 2)
  // Otra empresa y otro documento: sin nada guardado.
  assert.deepEqual(await servicio.listar({ empresaId: '22222222-2222-4222-8222-222222222222', id: DOCUMENTO_ID }), [])
  assert.deepEqual(await servicio.listar({ empresaId: EMPRESA, id: '33333333-3333-4333-8333-333333333333' }), [])
  // El servicio no tiene estado propio del contexto.
  const fuente = readFileSync(new URL('../src/services/laboratorio2Service.js', import.meta.url), 'utf8')
  assert.doesNotMatch(fuente, /contextoComercialGuardado|proveedores\.update|semantica_cantidad_default/)
})

test('un contexto inválido se rechaza sin llamar a la IA ni crear ejecuciones; el cuerpo sigue sin admitir otros datos', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-ctx-'))
  const llamadas = []
  const { servicio, presentaciones } = armar({ dir, llamadas })
  await guardarArticulosYPacks(presentaciones)
  for (const contextoComercial of ['UNIDADES_FISICAS', { modalidadHabitual: 'PACK' }, { modalidadHabitual: 'UNIDADES_FISICAS', procedencia: 'otra' }, []]) {
    await assert.rejects(servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', contextoComercial }, usuarioId: 'u' }), (error) => error.code === 'CONTEXTO_COMERCIAL_INVALIDO' && error.status === 400, JSON.stringify(contextoComercial))
  }
  await assert.rejects(servicio.consultar({ ...base(), cuerpo: { familia: 'COMPACTA_2', contextoComercial: null, matching: [] }, usuarioId: 'u' }), (error) => error.code === 'CAMPOS_NO_ADMITIDOS')
  assert.equal(llamadas.length, 0)
  assert.deepEqual(await servicio.listar({ empresaId: EMPRESA, id: DOCUMENTO_ID }), [])
})

test('la clasificación del OCR por concepto del pie llega a la entrada como evidencia informativa', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-ctx-'))
  const { servicio, presentaciones } = armar({ dir, datosOcr: { conceptosPieObservados: [{ orden: 1, semantica: 'IVA' }] } })
  await guardarArticulosYPacks(presentaciones)
  const { entrada } = await servicio.preparar({ ...base(), familia: 'COMPACTA_2' })
  for (const aparicion of entrada.observadoEnDocumento.pie.apariciones) {
    assert.equal(typeof aparicion.importeExtraido, 'boolean')
    assert.ok('claseOcr' in aparicion)
  }
  assert.equal(entrada.observadoEnDocumento.pie.apariciones.find(({ orden }) => orden === 1).claseOcr, 'IVA')
})
