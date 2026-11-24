import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, huellaEsquemaFiscalIncertidumbre1,
} from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import {
  CLAVE_CATALOGOS_EN_ENTRADA, ESQUEMA_RESPUESTA_FISCAL_CATALOGOS_1, VERSION_RESPUESTA_FISCAL_CATALOGOS_1, comoFiscalIncertidumbre1, compararConReferencia,
  huellaEsquemaFiscalCatalogos1, revisarEstructuraFiscalCatalogos1, verificarPropuestasTributarias,
} from '../src/domain/laboratorioIa/contratoFiscalCatalogos.js'
import {
  HUELLA_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1,
} from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalIncertidumbre.js'
import {
  HUELLA_INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1, INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1, VERSION_INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1,
} from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalCatalogos.js'
import { cargarFuenteDesdeEjecucionesGuardadas, FAMILIAS_PIE_FISCAL } from '../src/services/laboratorio2HidratacionService.js'
import {
  CONFIG_LABORATORIO_2, FAMILIA_HABITUAL_LABORATORIO_2, HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1, huellasPromptYEsquema, resolverFamiliaLaboratorio2,
} from '../src/services/laboratorio2Service.js'
import {
  CONFIG_CATALOGOS_TRIBUTARIOS, DIRECTORIO_CATALOGOS_TRIBUTARIOS, construirInstantaneaCatalogos, crearLaboratorio2CatalogosTributariosService, estimarCostoAdicionalCatalogos,
  verificacionEconomicaComoIncertidumbre,
} from '../src/services/laboratorio2CatalogosTributariosService.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'

// PROMPT_8.3 EXPERIMENTAL (propuesta de tributo y rol SES por percepción). Sin red ni OpenAI real: cliente simulado y catálogos ficticios de dos empresas.

const sha = (datos) => createHash('sha256').update(datos).digest('hex')
const PROMPT_8_2_ESPERADO = '723107a37670b03b37d0b1747425f0cf9d09263fd44f9cfa8a3eabda951b27d1'
const ESQUEMA_8_2_ESPERADO = 'e972371019f122e7c4b0a2a48c3dece4d6e934b1cc467aeb4aecc3ae6af01148'
const PROMPT_8_3_ESPERADO = 'da5f725efccadf647b78117cea08b6e580a1a3cceda0432b5bd2e668ba53937f'
const ESQUEMA_8_3_ESPERADO = '785a219aa4d40ca8b8c28bc70ea0171398fcf56cf5f5941279c3e0dff5d4f0a4'

const EMPRESA_A = '11111111-1111-4111-8111-111111111111'
const EMPRESA_B = '22222222-2222-4222-8222-222222222222'
const DOC_A = '33333333-3333-4333-8333-333333333333'
const DOC_B = '44444444-4444-4444-8444-444444444444'
const USUARIO = 'usuario-1'

// ── Fixtures ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Catálogos ficticios: los MISMOS IDs significan cosas distintas en cada empresa (los IDs son locales a cada WinDev).
const CATALOGOS = {
  [EMPRESA_A]: {
    url: 'http://windev-a.test/',
    tributos: [
      { tributosSubTablaID: 31, tributoNombre: 'Percepción IVA', tributoNombreAbrev: 'PERC IVA', tributoTablaDescripcion: 'Nacional', tributoAfipId: 6 },
      { tributosSubTablaID: 32, tributoNombre: 'Percepción IIBB Buenos Aires', tributoNombreAbrev: 'IIBB BA', tributoTablaDescripcion: 'Provincial', tributoAfipId: 7 },
      { tributosSubTablaID: 33, tributoNombre: 'Percepción IIBB Santa Fe', tributoNombreAbrev: 'IIBB SF', tributoTablaDescripcion: 'Provincial', tributoAfipId: 7 },
    ],
    roles: [{ tributosRolesID: 1, nombre: 'Impuesto' }, { tributosRolesID: 2, nombre: 'Percepción' }, { tributosRolesID: 3, nombre: 'Retención' }],
  },
  [EMPRESA_B]: {
    url: 'http://windev-b.test/',
    tributos: [
      { tributosSubTablaID: 31, tributoNombre: 'Impuesto municipal', tributoNombreAbrev: 'MUNI', tributoTablaDescripcion: 'Municipal', tributoAfipId: 9 },
      { tributosSubTablaID: 40, tributoNombre: 'Percepción de IVA RG 5329', tributoNombreAbrev: 'PERC 5329', tributoTablaDescripcion: 'Nacional', tributoAfipId: 6 },
    ],
    roles: [{ tributosRolesID: 1, nombre: 'Impuesto' }, { tributosRolesID: 2, nombre: 'Percepción' }],
  },
}
const urlAEmpresa = Object.fromEntries(Object.entries(CATALOGOS).map(([empresa, { url }]) => [url, empresa]))

const cero = { importe: '0', origen: 'INFERIDO' }
const fiscalLinea = { iva: { alicuota: '21', base: '1000.00', importe: '210.00', origen: 'OBSERVADO' }, iclItc: cero, idc: cero, otroImpuestoInterno: cero, evidencia: 'x' }
const percepcion = (extra = {}) => ({ clase: 'PERCEPCION_IVA', etiqueta: 'Perc.IVA', importe: '30.00', origen: 'OBSERVADO', evidencia: 'pie', numeroLineaOrigen: null, ...extra })
const respuesta82 = ({ percepciones = [percepcion()] } = {}) => ({
  version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1,
  renglones: [{
    numeroLinea: 1, tipoRenglon: 'ARTICULO', articuloSesId: 1, cantidadFisica: '10', costoUnitarioFisico: '100.00', netoLinea: '1000.00', impuestoInterno: '0',
    importesDocumentales: [], explicacion: 'x', incertidumbres: [], fiscalLinea, alternativasCantidad: null,
  }],
  pieFiscal: { totalImpreso: '1240.00', origenTotal: 'OBSERVADO', conceptos: [], incertidumbres: [] },
  observaciones: [],
  resultadoFiscal: {
    netos: { gravado: '1000.00', noGravado: null, exento: null, sumaNetosRenglones: '1000.00', origen: 'OBSERVADO' },
    ivaPorAlicuota: [{ alicuota: '21', base: '1000.00', importe: '210.00', origen: 'OBSERVADO', evidencia: 'pie' }],
    impuestosInternos: { iclItc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, idc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, otros: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' } },
    percepciones,
    total: { importe: '1240.00', origen: 'OBSERVADO' },
    representacionesRepetidas: [], conciliacion: { totalComponentes: '1240.00', diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
  },
})
const conPropuesta = (json, propuestas) => ({
  ...json,
  version: VERSION_RESPUESTA_FISCAL_CATALOGOS_1,
  resultadoFiscal: { ...json.resultadoFiscal, percepciones: json.resultadoFiscal.percepciones.map((p, i) => ({ ...p, propuestaTributaria: propuestas[i] })) },
})
const PROPUESTA_A = { estado: 'PROPUESTA', tributoSesId: 31, tributosRolesID: 2, explicacion: 'La etiqueta indica percepción de IVA.' }
const SIN_CORRESPONDENCIA = { estado: 'SIN_CORRESPONDENCIA_CONFIABLE', tributoSesId: null, tributosRolesID: null, explicacion: 'Más de una opción plausible.' }

const pdfDe = (documentoId) => {
  const bytes = Buffer.from(`%PDF-1.4 prueba ${documentoId}`)
  return { documentoId, bytes, nombre: 'factura.pdf', sha256: sha(bytes), paginas: 1, tamanoBytes: bytes.length }
}
const textoEntradaDe = (entrada) => `JSON de la factura del PDF adjunto (OCR V2) y contexto SES:\n${JSON.stringify(entrada)}`
const entradaDe = (documentoId) => ({
  version: 'LABORATORIO_IA_ENTRADA_2',
  confirmadoPorOperador: { origen: 'PANTALLA_LABORATORIO_2', documentoId, renglones: [{ numeroLinea: 1, articuloSesId: 1, packCompraConfirmadoRevision: '1' }] },
  conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 1 }] },
  observadoEnDocumento: { comprobante: { numero: '1' } },
})

const crearEntorno = async () => {
  const raiz = await mkdtemp(join(tmpdir(), 'ses-labo2-catalogos-'))
  const operativas = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(raiz, 'laboratorio-2') })
  const propias = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(raiz, DIRECTORIO_CATALOGOS_TRIBUTARIOS) })
  return { raiz, operativas, propias }
}

// Ejecución 8.2 completada y guardada en el almacén operativo, como la deja Laboratorio 2.
const guardarReferencia = async ({ operativas, empresaId, documentoId, json = respuesta82(), cambios = {} }) => {
  const entrada = entradaDe(documentoId)
  const pdf = pdfDe(documentoId)
  const iniciada = await operativas.crear({
    empresaId,
    usuarioId: USUARIO,
    documento: { id: documentoId, estado: 'PENDIENTE', pdf: { nombre: pdf.nombre, sha256: pdf.sha256, paginas: 1 } },
    contenido: {
      tipo: 'LABORATORIO_2',
      configuracion: { model: 'gpt-6.1-terra', reasoningEffort: 'low', store: false },
      versiones: {
        instrucciones: VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1,
        esquema: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1,
        instruccionesSha256: HUELLA_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1,
        esquemaSha256: huellaEsquemaFiscalIncertidumbre1(),
        entradaSha256: sha(textoEntradaDe(entrada)),
        pdfSha256: pdf.sha256,
      },
      entrada,
    },
  })
  return operativas.actualizar({
    empresaId,
    documentoId,
    ejecucionId: iniciada.ejecucionId,
    cambios: () => ({
      estado: 'COMPLETADA',
      respuestaOriginal: { texto: JSON.stringify(json), json },
      estructura: { valida: true, errores: [], cobertura: { completa: true } },
      metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low', tokens: { entrada: 20_000, salida: 6_000, razonamiento: 1_500, total: 26_000 } },
      ...cambios,
    }),
  })
}

// Cliente OpenAI simulado: registra cada solicitud y responde con lo que indique `responder`.
const clienteSimulado = (responder) => {
  const llamadas = []
  const crearCliente = () => ({
    responses: {
      create: async (solicitud) => {
        llamadas.push(structuredClone(solicitud))
        const resultado = await responder(solicitud, llamadas.length)
        return {
          status: 'completed', id: `resp-${llamadas.length}`, model: 'gpt-6.1-terra', reasoning: { effort: 'low' },
          usage: { input_tokens: 21_000, output_tokens: 6_200, output_tokens_details: { reasoning_tokens: 1_600 }, total_tokens: 27_200 },
          output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(resultado) }] }],
        }
      },
    },
  })
  return { llamadas, crearCliente }
}

const crearServicio = ({ entorno, cliente, habilitada = true, cargarCatalogos, precios = () => ({ entrada: 5, salida: 30 }) }) => {
  const cargados = []
  const servicio = crearLaboratorio2CatalogosTributariosService({
    contextoService: {
      obtenerContexto: async ({ id }) => ({ documento: { id, estado: 'PENDIENTE', versionOcr: 'v2', comprobante: { numero: '1' }, proveedor: { id: 7 } } }),
      leerPdfOriginal: async ({ empresaId, id }) => {
        if (empresaId !== (id === DOC_A ? EMPRESA_A : EMPRESA_B)) throw new Error('Documento no encontrado')
        return pdfDe(id)
      },
    },
    crearCliente: cliente.crearCliente,
    obtenerConfig: () => ({ apiKey: 'sk-test' }),
    guardaIA: { ejecutar: async (_contexto, tarea) => tarea() },
    registrarIA: () => {},
    consultaHabilitada: () => habilitada,
    precios,
    cargarCatalogos: cargarCatalogos ?? (async ({ windevApiUrl }) => { cargados.push(windevApiUrl); const empresa = urlAEmpresa[windevApiUrl]; return { tributos: CATALOGOS[empresa].tributos, roles: CATALOGOS[empresa].roles } }),
    referencias: entorno.operativas,
    ejecuciones: entorno.propias,
  })
  return { servicio, cargados }
}
const contexto = (empresaId) => ({ empresaId, windevApiUrl: CATALOGOS[empresaId].url })
const archivosDe = async (directorio) => { try { return (await readdir(directorio, { recursive: true })).sort() } catch { return [] } }

// ── 1. PROMPT_8.2 permanece intacto ──────────────────────────────────────────────────────────────────────────────────────────────────────────
test('PROMPT_8.2, su contrato y sus huellas permanecen intactos (ya no es la habitual: lo es PROMPT_8.8)', () => {
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, PROMPT_8_2_ESPERADO)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1), PROMPT_8_2_ESPERADO)
  assert.equal(huellaEsquemaFiscalIncertidumbre1(), ESQUEMA_8_2_ESPERADO)
  assert.equal(HUELLA_ESQUEMA_FISCAL_INCERTIDUMBRE_1, ESQUEMA_8_2_ESPERADO)
  assert.deepEqual(huellasPromptYEsquema(VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1), { instruccionesSha256: PROMPT_8_2_ESPERADO, esquemaSha256: ESQUEMA_8_2_ESPERADO })
  // Construir el contrato 8.3 no muta el de 8.2 (se clona).
  assert.equal(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1).includes('propuestaTributaria'), false)
  assert.equal(FAMILIA_HABITUAL_LABORATORIO_2, 'FISCAL_AUTONOMA_1')
})

test('PROMPT_8.3 es una versión independiente con huellas propias, derivada de 8.2 y sin reglas por proveedor', () => {
  assert.equal(VERSION_INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1, 'LABORATORIO_2_PROMPT_8_3_FISCAL_CATALOGOS_1')
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1, PROMPT_8_3_ESPERADO)
  assert.equal(sha(INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1), PROMPT_8_3_ESPERADO)
  assert.equal(huellaEsquemaFiscalCatalogos1(), ESQUEMA_8_3_ESPERADO)
  assert.notEqual(PROMPT_8_3_ESPERADO, PROMPT_8_2_ESPERADO)
  assert.notEqual(ESQUEMA_8_3_ESPERADO, ESQUEMA_8_2_ESPERADO)
  // Quitando lo agregado se recupera exactamente PROMPT_8.2.
  const recuperado = INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1
    .replace(VERSION_RESPUESTA_FISCAL_CATALOGOS_1, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1)
    .replace(/\n\nPropuesta del tributo y del rol SES de cada percepción[^\n]*/, '')
  assert.equal(recuperado, INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1)
  // Lo agregado: catálogo, null ante la duda, no inventar, sin proveedor ni otras facturas.
  const agregado = INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1.match(/\n\nPropuesta del tributo y del rol SES de cada percepción[^\n]*/)[0]
  assert.match(agregado, new RegExp(CLAVE_CATALOGOS_EN_ENTRADA))
  assert.match(agregado, /SIN_CORRESPONDENCIA_CONFIABLE/)
  assert.match(agregado, /no inventes identificadores/)
  assert.equal(/nanni|giuseppe|lópez|lopez|lincoln|trafigura|baidist|rojo/i.test(INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1), false)
})

test('el contrato 8.3 sólo agrega version y propuestaTributaria a las percepciones respecto del de 8.2', () => {
  const sinPropuesta = structuredClone(ESQUEMA_RESPUESTA_FISCAL_CATALOGOS_1)
  const percepcion83 = sinPropuesta.properties.resultadoFiscal.properties.percepciones.items
  delete percepcion83.properties.propuestaTributaria
  percepcion83.required = percepcion83.required.filter((clave) => clave !== 'propuestaTributaria')
  sinPropuesta.properties.version = ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1.properties.version
  assert.deepEqual(sinPropuesta, ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1)
  const propuesta = percepcion83.properties && ESQUEMA_RESPUESTA_FISCAL_CATALOGOS_1.properties.resultadoFiscal.properties.percepciones.items.properties.propuestaTributaria
  assert.deepEqual(propuesta.properties.estado.enum, ['PROPUESTA', 'SIN_CORRESPONDENCIA_CONFIABLE'])
  assert.equal(propuesta.additionalProperties, false)
})

test('8.3 no entra al selector ni a las familias operativas, ni a la hidratación, las rutas, la pantalla o el router', async () => {
  assert.throws(() => resolverFamiliaLaboratorio2('FISCAL_CATALOGOS_1'), /no es válida/)
  assert.throws(() => resolverFamiliaLaboratorio2('LABORATORIO_2_PROMPT_8_3_FISCAL_CATALOGOS_1'), /no es válida/)
  assert.equal(FAMILIAS_PIE_FISCAL.some((familia) => /CATALOGOS/.test(familia)), false)
  const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
  for (const ruta of [
    '../src/services/laboratorio2Service.js', '../src/services/laboratorio2HidratacionService.js', '../src/controllers/laboratorio2.controller.js', '../src/routes/laboratorio2.routes.js',
    '../../frontend/src/components/labo2/labo2Estado.js', '../../frontend/src/components/labo2/Labo2Page.jsx', '../../frontend/src/components/labo2/Labo2ReviewPage.jsx',
    '../../frontend/src/services/laboratorio2Service.js', '../../frontend/src/services/adaptadorLaboratorio2Comprobante.js', '../../frontend/src/router/AppRouter.jsx',
  ]) {
    assert.equal(/CATALOGOS_1|FiscalCatalogos|CatalogosTributarios|PROMPT_8_3/.test(await leer(ruta)), false, ruta)
  }
})

test('los parámetros del servicio 8.3 no se apartan de los de Laboratorio 2 (Terra Low)', () => {
  assert.deepEqual({ ...CONFIG_CATALOGOS_TRIBUTARIOS }, { ...CONFIG_LABORATORIO_2 })
})

// ── 2. Contrato y estados ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('el contrato valida PROPUESTA y SIN_CORRESPONDENCIA_CONFIABLE y rechaza lo que no cumple la forma', () => {
  const entrada = entradaDe(DOC_A)
  const bien = conPropuesta(respuesta82({ percepciones: [percepcion(), percepcion({ clase: 'PERCEPCION_IIBB', etiqueta: 'IIBB', importe: '20.00' })] }), [PROPUESTA_A, SIN_CORRESPONDENCIA])
  assert.equal(revisarEstructuraFiscalCatalogos1({ json: bien, entrada }).valida, true)
  const sinCampo = structuredClone(bien)
  delete sinCampo.resultadoFiscal.percepciones[0].propuestaTributaria
  assert.equal(revisarEstructuraFiscalCatalogos1({ json: sinCampo, entrada }).valida, false)
  const estadoInvalido = structuredClone(bien)
  estadoInvalido.resultadoFiscal.percepciones[0].propuestaTributaria.estado = 'CONFIRMADA'
  assert.equal(revisarEstructuraFiscalCatalogos1({ json: estadoInvalido, entrada }).valida, false)
  const idTexto = structuredClone(bien)
  idTexto.resultadoFiscal.percepciones[0].propuestaTributaria.tributoSesId = '31'
  assert.equal(revisarEstructuraFiscalCatalogos1({ json: idTexto, entrada }).valida, false)
  const campoDeMas = structuredClone(bien)
  campoDeMas.resultadoFiscal.percepciones[0].propuestaTributaria.confirmada = true
  assert.equal(revisarEstructuraFiscalCatalogos1({ json: campoDeMas, entrada }).valida, false)
  assert.equal(revisarEstructuraFiscalCatalogos1({ json: null, entrada }).valida, false)
  // Con la versión de 8.2 la respuesta no es una respuesta 8.3.
  assert.equal(revisarEstructuraFiscalCatalogos1({ json: { ...bien, version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 }, entrada }).valida, false)
})

test('la forma 8.2 de una respuesta 8.3 es exactamente la respuesta de 8.2 y no altera la original', () => {
  const original82 = respuesta82()
  const respuesta83 = conPropuesta(original82, [PROPUESTA_A])
  const copia = structuredClone(respuesta83)
  assert.deepEqual(comoFiscalIncertidumbre1(respuesta83), original82)
  assert.deepEqual(respuesta83, copia)
})

// ── 3. Verificación de identificadores ───────────────────────────────────────────────────────────────────────────────────────────────────────
const snapshotA = construirInstantaneaCatalogos({ tributos: CATALOGOS[EMPRESA_A].tributos, roles: CATALOGOS[EMPRESA_A].roles })
const snapshotB = construirInstantaneaCatalogos({ tributos: CATALOGOS[EMPRESA_B].tributos, roles: CATALOGOS[EMPRESA_B].roles })
const verificar = (propuestas, snapshot = snapshotA) => verificarPropuestasTributarias({
  json: conPropuesta(respuesta82({ percepciones: propuestas.map(() => percepcion()) }), propuestas),
  catalogos: snapshot,
})

test('la instantánea de catálogos es compacta, determinista, con la clase de cada rol y su huella', () => {
  assert.deepEqual(snapshotA.tributos.map(({ id }) => id), [31, 32, 33])
  assert.deepEqual(snapshotA.roles, [{ id: 1, nombre: 'Impuesto', clase: 'IMPUESTO' }, { id: 2, nombre: 'Percepción', clase: 'PERCEPCION' }, { id: 3, nombre: 'Retención', clase: 'RETENCION' }])
  assert.equal(construirInstantaneaCatalogos({ tributos: [...CATALOGOS[EMPRESA_A].tributos].reverse(), roles: [...CATALOGOS[EMPRESA_A].roles].reverse() }).sha256, snapshotA.sha256)
  assert.notEqual(snapshotA.sha256, snapshotB.sha256)
})

test('una propuesta cuyos identificadores pertenecen a los catálogos usados es VALIDA; sin correspondencia es válida sin identificadores', () => {
  const r = verificar([PROPUESTA_A, SIN_CORRESPONDENCIA])
  assert.deepEqual(r.propuestas.map((p) => p.resultado), ['VALIDA', 'SIN_CORRESPONDENCIA'])
  assert.equal(r.consistente, true)
  assert.deepEqual(r.hallazgos, [])
})

test('identificadores fuera de los catálogos, estados incoherentes o incompletos se informan como INVALIDA sin corregir nada', () => {
  const casos = [
    [{ ...PROPUESTA_A, tributoSesId: 999 }, 'TRIBUTO_FUERA_DE_CATALOGO'],
    [{ ...PROPUESTA_A, tributosRolesID: 999 }, 'ROL_FUERA_DE_CATALOGO'],
    [{ ...PROPUESTA_A, tributoSesId: null }, 'PROPUESTA_INCOMPLETA'],
    [{ ...PROPUESTA_A, tributosRolesID: null }, 'PROPUESTA_INCOMPLETA'],
    [{ ...SIN_CORRESPONDENCIA, tributoSesId: 31 }, 'SIN_CORRESPONDENCIA_CON_IDENTIFICADORES'],
    [{ ...SIN_CORRESPONDENCIA, tributosRolesID: 2 }, 'SIN_CORRESPONDENCIA_CON_IDENTIFICADORES'],
    [{ ...PROPUESTA_A, estado: 'OTRA' }, 'ESTADO_INVALIDO'],
  ]
  for (const [propuesta, codigo] of casos) {
    const r = verificar([propuesta])
    assert.equal(r.propuestas[0].resultado, 'INVALIDA', codigo)
    assert.ok(r.propuestas[0].motivos.includes(codigo), codigo)
    assert.equal(r.consistente, false)
  }
})

test('un rol de clase no registrable (retención) se advierte pero no invalida; un ID válido en otra empresa no lo es en ésta', () => {
  const retencion = verificar([{ ...PROPUESTA_A, tributosRolesID: 3 }])
  assert.equal(retencion.propuestas[0].resultado, 'VALIDA')
  assert.deepEqual(retencion.propuestas[0].advertencias, ['ROL_NO_SOPORTADO_PARA_REGISTRO'])
  // Tributo 32 y rol 3 sólo existen en la empresa A: contra el catálogo de B la propuesta es inválida.
  const entreEmpresas = verificar([{ ...PROPUESTA_A, tributoSesId: 32, tributosRolesID: 3 }], snapshotB)
  assert.equal(entreEmpresas.propuestas[0].resultado, 'INVALIDA')
  assert.deepEqual(entreEmpresas.propuestas[0].motivos.sort(), ['ROL_FUERA_DE_CATALOGO', 'TRIBUTO_FUERA_DE_CATALOGO'])
})

// ── 4. Servicio: aislamiento de ejecución y persistencia, multiempresa ───────────────────────────────────────────────────────────────────────
test('preparar es de sólo lectura: arma la solicitud con la entrada 8.2 más los catálogos, sin llamar a OpenAI ni escribir', async () => {
  const entorno = await crearEntorno()
  const referencia = await guardarReferencia({ ...entorno, empresaId: EMPRESA_A, documentoId: DOC_A })
  const cliente = clienteSimulado(() => { throw new Error('no debe llamarse') })
  const { servicio, cargados } = crearServicio({ entorno, cliente })
  const antes = await readFile(join(entorno.raiz, 'laboratorio-2', EMPRESA_A, DOC_A, `${referencia.ejecucionId}.json`), 'utf8')
  const preparado = await servicio.preparar({ db: {}, contextoEmpresa: contexto(EMPRESA_A), id: DOC_A, ejecucionReferenciaId: referencia.ejecucionId })
  assert.equal(cliente.llamadas.length, 0)
  assert.deepEqual(cargados, [CATALOGOS[EMPRESA_A].url])
  assert.equal(preparado.referencia.ejecucionId, referencia.ejecucionId)
  assert.equal(preparado.versiones.instrucciones, VERSION_INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1)
  assert.equal(preparado.versiones.instruccionesSha256, PROMPT_8_3_ESPERADO)
  assert.equal(preparado.versiones.esquemaSha256, ESQUEMA_8_3_ESPERADO)
  assert.equal(preparado.versiones.catalogosSha256, snapshotA.sha256)
  assert.equal(preparado.solicitud.model, 'gpt-6.1-terra')
  assert.equal(preparado.solicitud.reasoning.effort, 'low')
  assert.equal(preparado.solicitud.store, false)
  const archivoPdf = preparado.solicitud.input[0].content.find(({ type }) => type === 'input_file')
  assert.match(archivoPdf.file_data, /^\[PDF en base64:/, 'la solicitud revisable no copia el PDF')
  assert.equal(preparado.percepciones, 1)
  assert.equal(await readFile(join(entorno.raiz, 'laboratorio-2', EMPRESA_A, DOC_A, `${referencia.ejecucionId}.json`), 'utf8'), antes)
  assert.deepEqual(await archivosDe(join(entorno.raiz, DIRECTORIO_CATALOGOS_TRIBUTARIOS)), [])
})

test('ejecutar usa la entrada y el PDF de 8.2 más sólo los catálogos de la empresa, y guarda aparte sin tocar la referencia ni lo operativo', async () => {
  const entorno = await crearEntorno()
  const referencia = await guardarReferencia({ ...entorno, empresaId: EMPRESA_A, documentoId: DOC_A })
  const archivoReferencia = join(entorno.raiz, 'laboratorio-2', EMPRESA_A, DOC_A, `${referencia.ejecucionId}.json`)
  const antes = await readFile(archivoReferencia, 'utf8')
  const salida = conPropuesta(respuesta82(), [PROPUESTA_A])
  const cliente = clienteSimulado(() => salida)
  const { servicio } = crearServicio({ entorno, cliente })
  const ejecucion = await servicio.ejecutar({ db: {}, contextoEmpresa: contexto(EMPRESA_A), usuarioId: USUARIO, id: DOC_A, ejecucionReferenciaId: referencia.ejecucionId })

  // Una única llamada, con 8.3 y Terra Low.
  assert.equal(cliente.llamadas.length, 1)
  const solicitud = cliente.llamadas[0]
  assert.equal(solicitud.instructions, INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1)
  assert.equal(solicitud.text.format.schema.properties.version.enum[0], VERSION_RESPUESTA_FISCAL_CATALOGOS_1)
  assert.equal(solicitud.model, 'gpt-6.1-terra')
  const partes = solicitud.input[0].content
  const archivo = partes.find(({ type }) => type === 'input_file')
  assert.equal(archivo.file_data, `data:application/pdf;base64,${pdfDe(DOC_A).bytes.toString('base64')}`)
  const entradaEnviada = JSON.parse(partes.find(({ type }) => type === 'input_text').text.split('\n').slice(1).join('\n'))
  // La entrada es la de 8.2, sin cambios, más únicamente la instantánea de los catálogos de ESTA empresa.
  const { [CLAVE_CATALOGOS_EN_ENTRADA]: catalogosEnviados, ...resto } = entradaEnviada
  assert.deepEqual(resto, entradaDe(DOC_A))
  assert.deepEqual(catalogosEnviados, snapshotA)
  assert.equal(JSON.stringify(entradaEnviada).includes('Impuesto municipal'), false, 'nada del catálogo de la otra empresa')

  // Persistencia propia y separada.
  assert.equal(ejecucion.estado, 'COMPLETADA')
  assert.equal(ejecucion.experimental, true)
  assert.equal(ejecucion.tipo, 'LABORATORIO_2_CATALOGOS_TRIBUTARIOS')
  assert.equal(ejecucion.referencia.ejecucionId, referencia.ejecucionId)
  assert.equal(ejecucion.versiones.instruccionesSha256, PROMPT_8_3_ESPERADO)
  assert.deepEqual(await archivosDe(join(entorno.raiz, DIRECTORIO_CATALOGOS_TRIBUTARIOS)), [EMPRESA_A, join(EMPRESA_A, DOC_A), join(EMPRESA_A, DOC_A, `${ejecucion.ejecucionId}.json`)])
  assert.equal(await readFile(archivoReferencia, 'utf8'), antes, 'la ejecución 8.2 de referencia no se modifica')
  assert.deepEqual((await archivosDe(join(entorno.raiz, 'laboratorio-2', EMPRESA_A, DOC_A))), [`${referencia.ejecucionId}.json`], 'no aparece nada en el almacén operativo')
  assert.equal((await entorno.operativas.listar({ empresaId: EMPRESA_A, documentoId: DOC_A })).length, 1)
  assert.equal((await entorno.propias.listar({ empresaId: EMPRESA_A, documentoId: DOC_A })).length, 1)
  assert.deepEqual((await servicio.listar({ contextoEmpresa: contexto(EMPRESA_A), id: DOC_A })).map((fila) => fila.ejecucionId), [ejecucion.ejecucionId])
  assert.equal((await servicio.obtener({ contextoEmpresa: contexto(EMPRESA_A), id: DOC_A, ejecucionId: ejecucion.ejecucionId })).respuestaOriginal.json.version, VERSION_RESPUESTA_FISCAL_CATALOGOS_1)
})

test('la hidratación operativa no reconoce una ejecución 8.3 y la vigente sigue siendo la 8.2', async () => {
  const entorno = await crearEntorno()
  const referencia = await guardarReferencia({ ...entorno, empresaId: EMPRESA_A, documentoId: DOC_A })
  const cliente = clienteSimulado(() => conPropuesta(respuesta82(), [PROPUESTA_A]))
  const { servicio } = crearServicio({ entorno, cliente })
  const ejecucion = await servicio.ejecutar({ db: {}, contextoEmpresa: contexto(EMPRESA_A), usuarioId: USUARIO, id: DOC_A, ejecucionReferenciaId: referencia.ejecucionId })
  const pdfSha256 = pdfDe(DOC_A).sha256
  // Aun si una ejecución 8.3 se mezclara con las operativas, no se identifica con ninguna familia y no desplaza a la 8.2.
  const mezcladas = [{ ...ejecucion, creadaEn: '2999-01-01T00:00:00.000Z' }, await entorno.operativas.obtener({ empresaId: EMPRESA_A, documentoId: DOC_A, ejecucionId: referencia.ejecucionId })]
  const fuente = await cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones: { listar: async () => mezcladas }, empresaId: EMPRESA_A, documentoId: DOC_A, pdfSha256 })
  assert.equal(fuente.contrato.familia, 'FISCAL_INCERTIDUMBRE_1')
  assert.equal(fuente.ejecucionId, referencia.ejecucionId)
  // Con sólo la 8.3 no hay ninguna fuente utilizable.
  await assert.rejects(cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones: { listar: async () => [ejecucion] }, empresaId: EMPRESA_A, documentoId: DOC_A, pdfSha256 }), /No existe una ejecución guardada/)
})

test('conserva las verificaciones económicas de 8.2: son las mismas que sobre la referencia y no hay diferencias económicas', async () => {
  const entorno = await crearEntorno()
  const json82 = respuesta82()
  const referencia = await guardarReferencia({ ...entorno, empresaId: EMPRESA_A, documentoId: DOC_A, json: json82 })
  const cliente = clienteSimulado(() => conPropuesta(json82, [PROPUESTA_A]))
  const { servicio } = crearServicio({ entorno, cliente })
  const ejecucion = await servicio.ejecutar({ db: {}, contextoEmpresa: contexto(EMPRESA_A), usuarioId: USUARIO, id: DOC_A, ejecucionReferenciaId: referencia.ejecucionId })
  assert.equal(ejecucion.estructura.valida, true)
  assert.deepEqual(ejecucion.verificacionEconomica, verificacionEconomicaComoIncertidumbre(json82))
  assert.equal(ejecucion.verificacionEconomica.fiscalCompleto != null, true)
  assert.deepEqual(ejecucion.comparacion, { identicaEconomia: true, economicas: [], textuales: [] })
  assert.equal(ejecucion.verificacionCatalogos.consistente, true)
  assert.equal(ejecucion.verificacionCatalogos.propuestas[0].resultado, 'VALIDA')
  assert.deepEqual(ejecucion.respuestaOriginal.json, conPropuesta(json82, [PROPUESTA_A]), 'la respuesta de Terra se conserva íntegra')
})

test('aislamiento multiempresa: mismos IDs con significados distintos, cada empresa usa su propio catálogo, su referencia y su carpeta', async () => {
  const entorno = await crearEntorno()
  const refA = await guardarReferencia({ ...entorno, empresaId: EMPRESA_A, documentoId: DOC_A })
  const refB = await guardarReferencia({ ...entorno, empresaId: EMPRESA_B, documentoId: DOC_B })
  // Terra devuelve en ambas el par 31/2: válido en las dos (el ID 31 existe en ambos catálogos) pero con otro significado en cada una.
  const cliente = clienteSimulado(() => conPropuesta(respuesta82(), [PROPUESTA_A]))
  const { servicio, cargados } = crearServicio({ entorno, cliente })
  const ejA = await servicio.ejecutar({ db: {}, contextoEmpresa: contexto(EMPRESA_A), usuarioId: USUARIO, id: DOC_A, ejecucionReferenciaId: refA.ejecucionId })
  const ejB = await servicio.ejecutar({ db: {}, contextoEmpresa: contexto(EMPRESA_B), usuarioId: USUARIO, id: DOC_B, ejecucionReferenciaId: refB.ejecucionId })
  assert.deepEqual(cargados, [CATALOGOS[EMPRESA_A].url, CATALOGOS[EMPRESA_B].url])
  assert.equal(ejA.catalogos.sha256, snapshotA.sha256)
  assert.equal(ejB.catalogos.sha256, snapshotB.sha256)
  const textoEnviado = (llamada) => llamada.input[0].content.find(({ type }) => type === 'input_text').text
  assert.equal(textoEnviado(cliente.llamadas[0]).includes('Percepción IIBB Buenos Aires'), true)
  assert.equal(textoEnviado(cliente.llamadas[0]).includes('Impuesto municipal'), false)
  assert.equal(textoEnviado(cliente.llamadas[1]).includes('Impuesto municipal'), true)
  assert.equal(textoEnviado(cliente.llamadas[1]).includes('Percepción IIBB Buenos Aires'), false)
  assert.equal(ejA.empresaId, EMPRESA_A)
  assert.equal(ejB.empresaId, EMPRESA_B)
  assert.deepEqual((await archivosDe(join(entorno.raiz, DIRECTORIO_CATALOGOS_TRIBUTARIOS))).filter((ruta) => ruta.endsWith('.json')).length, 2)
  // Una propuesta con el rol 3 (sólo en el catálogo de A) es válida para A e inválida para B.
  const clienteRol3 = clienteSimulado(() => conPropuesta(respuesta82(), [{ ...PROPUESTA_A, tributosRolesID: 3 }]))
  const { servicio: servicio3 } = crearServicio({ entorno, cliente: clienteRol3 })
  const enB = await servicio3.ejecutar({ db: {}, contextoEmpresa: contexto(EMPRESA_B), usuarioId: USUARIO, id: DOC_B, ejecucionReferenciaId: refB.ejecucionId })
  assert.equal(enB.verificacionCatalogos.propuestas[0].resultado, 'INVALIDA')
  assert.deepEqual(enB.verificacionCatalogos.propuestas[0].motivos, ['ROL_FUERA_DE_CATALOGO'])
  // Una empresa no puede usar la referencia, el documento ni las ejecuciones 8.3 de otra.
  await assert.rejects(servicio.preparar({ db: {}, contextoEmpresa: contexto(EMPRESA_B), id: DOC_A, ejecucionReferenciaId: refA.ejecucionId }), /no encontrada/i)
  await assert.rejects(servicio.preparar({ db: {}, contextoEmpresa: contexto(EMPRESA_A), id: DOC_B, ejecucionReferenciaId: refB.ejecucionId }), /no encontrada/i)
  await assert.rejects(servicio.obtener({ contextoEmpresa: contexto(EMPRESA_B), id: DOC_A, ejecucionId: ejA.ejecucionId }), /no encontrada/i)
  assert.deepEqual(await servicio.listar({ contextoEmpresa: contexto(EMPRESA_B), id: DOC_A }), [])
})

test('los catálogos salen sólo del contexto empresarial autenticado: sin contexto no se ejecuta y los datos del cliente se ignoran', async () => {
  const entorno = await crearEntorno()
  const ref = await guardarReferencia({ ...entorno, empresaId: EMPRESA_A, documentoId: DOC_A })
  const cliente = clienteSimulado(() => conPropuesta(respuesta82(), [PROPUESTA_A]))
  const { servicio, cargados } = crearServicio({ entorno, cliente })
  for (const invalido of [undefined, {}, { empresaId: EMPRESA_A }, { windevApiUrl: CATALOGOS[EMPRESA_A].url }, { empresaId: '', windevApiUrl: CATALOGOS[EMPRESA_A].url }]) {
    await assert.rejects(servicio.preparar({ db: {}, contextoEmpresa: invalido, id: DOC_A, ejecucionReferenciaId: ref.ejecucionId }), /contexto empresarial/)
  }
  assert.equal(cliente.llamadas.length, 0)
  assert.deepEqual(cargados, [])
  // Parámetros extra del cliente (otra empresa o dirección) no se leen: se usa el contexto.
  await servicio.ejecutar({ db: {}, contextoEmpresa: contexto(EMPRESA_A), usuarioId: USUARIO, id: DOC_A, ejecucionReferenciaId: ref.ejecucionId, empresaId: EMPRESA_B, windevApiUrl: 'http://atacante.test/', catalogos: { tributos: [], roles: [] } })
  assert.deepEqual(cargados, [CATALOGOS[EMPRESA_A].url])
  assert.equal(cliente.llamadas.length, 1)
  assert.equal(JSON.stringify(cliente.llamadas[0]).includes('atacante'), false)
  // Catálogo no disponible: no se llama a la IA.
  const { servicio: sinCatalogo } = crearServicio({ entorno, cliente, cargarCatalogos: async () => { throw Object.assign(new Error('caído'), { status: 503 }) } })
  await assert.rejects(sinCatalogo.ejecutar({ db: {}, contextoEmpresa: contexto(EMPRESA_A), usuarioId: USUARIO, id: DOC_A, ejecucionReferenciaId: ref.ejecucionId }), /caído/)
  assert.equal(cliente.llamadas.length, 1)
})

// ── 5. Verificación de la referencia 8.2 ─────────────────────────────────────────────────────────────────────────────────────────────────────
test('una referencia que no es una ejecución 8.2 íntegra y de la empresa no se usa: no hay llamada ni ejecución 8.3', async () => {
  const casos = {
    PROMPT_NO_ES_8_2: { versiones: (v) => ({ ...v, instrucciones: 'LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1' }) },
    CONTRATO_NO_ES_8_2: { versiones: (v) => ({ ...v, esquema: 'LABORATORIO_2_RESPUESTA_FISCAL_CLASIFICADO_1' }) },
    HUELLA_PROMPT_8_2_DISTINTA: { versiones: (v) => ({ ...v, instruccionesSha256: sha('otro') }) },
    HUELLA_ESQUEMA_8_2_DISTINTA: { versiones: (v) => ({ ...v, esquemaSha256: sha('otro') }) },
    PDF_DISTINTO: { versiones: (v) => ({ ...v, pdfSha256: sha('otro pdf') }) },
    ENTRADA_ALTERADA: { entrada: (e) => ({ ...e, observadoEnDocumento: { comprobante: { numero: 'alterado' } } }) },
    MODELO_NO_ES_TERRA_LOW: { configuracion: () => ({ model: 'gpt-6-astra', reasoningEffort: 'low' }) },
    EJECUCION_NO_COMPLETADA: { estado: () => 'FALLIDA' },
    ESTRUCTURA_NO_VALIDA: { estructura: () => ({ valida: false, errores: ['x'] }) },
    SIN_RESPUESTA: { respuestaOriginal: () => ({ texto: 'no json', json: null }) },
    ENTRADA_YA_TIENE_CATALOGOS: { entrada: (e) => ({ ...e, [CLAVE_CATALOGOS_EN_ENTRADA]: {} }), versiones: (v, e) => ({ ...v, entradaSha256: sha(textoEntradaDe({ ...e, [CLAVE_CATALOGOS_EN_ENTRADA]: {} })) }) },
  }
  for (const [codigo, alterar] of Object.entries(casos)) {
    const entorno = await crearEntorno()
    const base = await guardarReferencia({ ...entorno, empresaId: EMPRESA_A, documentoId: DOC_A })
    const cambios = {}
    for (const [campo, fn] of Object.entries(alterar)) cambios[campo] = fn(base[campo], base.entrada)
    await entorno.operativas.actualizar({ empresaId: EMPRESA_A, documentoId: DOC_A, ejecucionId: base.ejecucionId, cambios: () => cambios })
    const cliente = clienteSimulado(() => { throw new Error('no debe llamarse') })
    const { servicio } = crearServicio({ entorno, cliente })
    await assert.rejects(
      servicio.ejecutar({ db: {}, contextoEmpresa: contexto(EMPRESA_A), usuarioId: USUARIO, id: DOC_A, ejecucionReferenciaId: base.ejecucionId }),
      (error) => error.code === 'LABO2_CATALOGOS_REFERENCIA_INVALIDA' && error.message.includes(codigo),
      codigo,
    )
    assert.equal(cliente.llamadas.length, 0, codigo)
    assert.deepEqual(await archivosDe(join(entorno.raiz, DIRECTORIO_CATALOGOS_TRIBUTARIOS)), [], codigo)
  }
})

test('sin habilitación de la consulta no se llama a la IA; si la IA falla la ejecución queda FALLIDA en el almacén propio y la referencia intacta', async () => {
  const entorno = await crearEntorno()
  const ref = await guardarReferencia({ ...entorno, empresaId: EMPRESA_A, documentoId: DOC_A })
  const sinConsulta = clienteSimulado(() => conPropuesta(respuesta82(), [PROPUESTA_A]))
  const { servicio: deshabilitado } = crearServicio({ entorno, cliente: sinConsulta, habilitada: false })
  await assert.rejects(deshabilitado.ejecutar({ db: {}, contextoEmpresa: contexto(EMPRESA_A), usuarioId: USUARIO, id: DOC_A, ejecucionReferenciaId: ref.ejecucionId }), /no está habilitada/)
  assert.equal(sinConsulta.llamadas.length, 0)

  const archivoReferencia = join(entorno.raiz, 'laboratorio-2', EMPRESA_A, DOC_A, `${ref.ejecucionId}.json`)
  const antes = await readFile(archivoReferencia, 'utf8')
  const clienteFalla = { llamadas: [], crearCliente: () => ({ responses: { create: async () => { throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }) } } }) }
  const { servicio } = crearServicio({ entorno, cliente: clienteFalla })
  await assert.rejects(servicio.ejecutar({ db: {}, contextoEmpresa: contexto(EMPRESA_A), usuarioId: USUARIO, id: DOC_A, ejecucionReferenciaId: ref.ejecucionId }))
  const propias = await entorno.propias.listar({ empresaId: EMPRESA_A, documentoId: DOC_A })
  assert.equal(propias.length, 1)
  assert.equal(propias[0].estado, 'FALLIDA')
  assert.equal(await readFile(archivoReferencia, 'utf8'), antes)
})

// ── 6. Ambigüedad, ausencia de correspondencia y comparabilidad ──────────────────────────────────────────────────────────────────────────────
test('con varias percepciones: una propuesta, una ambigua sin correspondencia y una con IDs inventados se distinguen sin alterar la respuesta', async () => {
  const entorno = await crearEntorno()
  const json82 = respuesta82({ percepciones: [percepcion(), percepcion({ clase: 'PERCEPCION_IIBB', etiqueta: 'IIBB', importe: '20.00' }), percepcion({ clase: 'OTRO_TRIBUTO', etiqueta: 'Otro', importe: '5.00' })] })
  const ref = await guardarReferencia({ ...entorno, empresaId: EMPRESA_A, documentoId: DOC_A, json: json82 })
  const salida = conPropuesta(json82, [PROPUESTA_A, SIN_CORRESPONDENCIA, { estado: 'PROPUESTA', tributoSesId: 777, tributosRolesID: 2, explicacion: 'inventado' }])
  const cliente = clienteSimulado(() => salida)
  const { servicio } = crearServicio({ entorno, cliente })
  const ejecucion = await servicio.ejecutar({ db: {}, contextoEmpresa: contexto(EMPRESA_A), usuarioId: USUARIO, id: DOC_A, ejecucionReferenciaId: ref.ejecucionId })
  assert.deepEqual(ejecucion.verificacionCatalogos.propuestas.map((p) => p.resultado), ['VALIDA', 'SIN_CORRESPONDENCIA', 'INVALIDA'])
  assert.equal(ejecucion.verificacionCatalogos.consistente, false)
  assert.deepEqual(ejecucion.respuestaOriginal.json, salida, 'SES no corrige ni completa lo que propuso Terra')
  assert.equal(ejecucion.estado, 'COMPLETADA', 'COMPLETADA no es una confirmación ni un juicio semántico')
  assert.equal(JSON.stringify(ejecucion).includes('confirmacionReview'), false)
})

test('la comparación 8.2/8.3 identifica cualquier diferencia económica o fiscal y separa el texto libre', () => {
  const referencia = respuesta82()
  const misma = conPropuesta(referencia, [PROPUESTA_A])
  assert.deepEqual(compararConReferencia({ referencia, experimental: misma }), { identicaEconomia: true, economicas: [], textuales: [] })
  const otroImporte = structuredClone(misma)
  otroImporte.resultadoFiscal.percepciones[0].importe = '31.00'
  otroImporte.renglones[0].netoLinea = '999.00'
  const rutas = compararConReferencia({ referencia, experimental: otroImporte }).economicas.map(({ ruta }) => ruta)
  assert.deepEqual(rutas.sort(), ['.renglones[0].netoLinea', '.resultadoFiscal.percepciones[0].importe'])
  const otraClase = structuredClone(misma)
  otraClase.resultadoFiscal.percepciones[0].clase = 'OTRO_TRIBUTO'
  assert.deepEqual(compararConReferencia({ referencia, experimental: otraClase }).economicas.map(({ ruta }) => ruta), ['.resultadoFiscal.percepciones[0].clase'])
  const soloTexto = structuredClone(misma)
  soloTexto.resultadoFiscal.percepciones[0].evidencia = 'otra redacción'
  soloTexto.renglones[0].explicacion = 'otra explicación'
  const textual = compararConReferencia({ referencia, experimental: soloTexto })
  assert.equal(textual.identicaEconomia, true)
  assert.deepEqual(textual.textuales.map(({ ruta }) => ruta).sort(), ['.renglones[0].explicacion', '.resultadoFiscal.percepciones[0].evidencia'])
  // Percepciones de más o de menos también son diferencias.
  const agregada = structuredClone(misma)
  agregada.resultadoFiscal.percepciones.push({ ...agregada.resultadoFiscal.percepciones[0], importe: '1.00' })
  assert.equal(compararConReferencia({ referencia, experimental: agregada }).identicaEconomia, false)
})

test('una diferencia económica de Terra en la ejecución 8.3 queda registrada en la comparación sin alterar la respuesta', async () => {
  const entorno = await crearEntorno()
  const ref = await guardarReferencia({ ...entorno, empresaId: EMPRESA_A, documentoId: DOC_A })
  const distinta = conPropuesta(respuesta82({ percepciones: [percepcion({ importe: '45.00' })] }), [PROPUESTA_A])
  const cliente = clienteSimulado(() => distinta)
  const { servicio } = crearServicio({ entorno, cliente })
  const ejecucion = await servicio.ejecutar({ db: {}, contextoEmpresa: contexto(EMPRESA_A), usuarioId: USUARIO, id: DOC_A, ejecucionReferenciaId: ref.ejecucionId })
  assert.equal(ejecucion.comparacion.identicaEconomia, false)
  assert.deepEqual(ejecucion.comparacion.economicas.map(({ ruta, referencia, experimental }) => [ruta, referencia, experimental]), [['.resultadoFiscal.percepciones[0].importe', '30.00', '45.00']])
  assert.deepEqual(ejecucion.respuestaOriginal.json, distinta)
})

// ── 7. Costo estimado sin llamadas reales ────────────────────────────────────────────────────────────────────────────────────────────────────
test('la estimación del costo adicional se obtiene sin llamadas reales, depende del catálogo y de las percepciones y nunca asume tarifa', () => {
  const sinTarifa = estimarCostoAdicionalCatalogos({ catalogos: snapshotA, cantidadPercepciones: 2 })
  assert.equal(sinTarifa.costoAdicionalUsd, null)
  assert.ok(sinTarifa.entradaAdicionalTokens > 0 && sinTarifa.salidaAdicionalTokens === 160)
  const conTarifa = estimarCostoAdicionalCatalogos({ catalogos: snapshotA, cantidadPercepciones: 2, tarifa: { entrada: 5, salida: 30 }, tokensReferencia: { entrada: 20_000, salida: 6_000 } })
  assert.ok(conTarifa.costoAdicionalUsd > 0 && conTarifa.costoAdicionalUsd < 0.01)
  assert.equal(conTarifa.costoReferencia82Usd, 0.28)
  assert.equal(conTarifa.costoEstimado83Usd, Math.round((conTarifa.costoAdicionalUsd + 0.28) * 10_000) / 10_000)
  const mayorCatalogo = estimarCostoAdicionalCatalogos({ catalogos: { ...snapshotA, tributos: Array.from({ length: 300 }, (_, i) => ({ id: i + 1, nombre: `Tributo ${i + 1}`, abreviatura: 'T', tipo: 'X', afipId: 1 })) }, cantidadPercepciones: 2 })
  assert.ok(mayorCatalogo.entradaAdicionalTokens > sinTarifa.entradaAdicionalTokens * 10)
})
