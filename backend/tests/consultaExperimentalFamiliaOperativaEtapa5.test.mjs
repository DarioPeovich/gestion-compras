import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { FAMILIA_FISCAL_AUTONOMA_SIN_PACK, crearLaboratorio2Service } from '../src/services/laboratorio2Service.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { crearEjecucionesOperativasEnMemoria } from './helpers/ejecucionesOperativasMemoria.mjs'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, pdfFactura } from './helpers/laboratorioIaFactura.mjs'

// Etapa 5: consultar de forma EXPERIMENTAL con la familia del circuito operativo (por HTTP directo; la pantalla experimental no la ofrece) puede LEER el matching
// operativo (PostgreSQL) pero no lo modifica, no toca ejecuciones operativas, no escribe en la base ni genera aprendizaje: el resultado queda sólo en archivos.
// Sin red, sin base y con OpenAI simulado.
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ANA = { usuarioId: '22222222-2222-4222-8222-222222222222', login: 'ana' }
const BETO = { usuarioId: '33333333-3333-4333-8333-333333333333', login: 'beto' }
const VENCIMIENTO = 30 * 60 * 1000
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const REQUERIDOS = [2, 3, 4, 5, 6]
const db = new Proxy({}, {
  get: (_, tabla) => {
    if (tabla === '$queryRaw') return async () => []
    if (tabla !== 'compras_proveedores') throw new Error(`acceso no permitido: ${String(tabla)}`)
    return { findUnique: async () => ({ hfsql_proveedores_id: 555 }) }
  },
})
const base = () => ({ db, id: DOCUMENTO_ID, empresaId: EMPRESA, windevApiUrl: 'http://windev.test' })

const cero = { importe: '0', origen: 'INFERIDO' }
const fiscalLinea = { iva: { alicuota: '21', base: '10.00', importe: '2.10', origen: 'OBSERVADO' }, iclItc: cero, idc: cero, otroImpuestoInterno: cero, evidencia: 'x' }
const renglonRespuesta = (numeroLinea, extra = {}) => ({
  numeroLinea, tipoRenglon: 'ARTICULO', articuloSesId: ARTICULOS[numeroLinea], cantidadFisica: '10', costoUnitarioFisico: '1.00', netoLinea: '10.00', impuestoInterno: '0',
  importesDocumentales: [], explicacion: 'x', incertidumbres: [], fiscalLinea, alternativasCantidad: null, ...extra,
})
const ALTERNATIVAS = [
  { interpretacion: 'UNIDADES_FISICAS', cantidadFisica: '10', costoUnitarioFisico: '1.00', explicacion: 'unidades' },
  { interpretacion: 'PACKS', cantidadFisica: '60', costoUnitarioFisico: '0.1666', explicacion: 'packs de 6' },
]
const conceptoPie = (ordenAparicion) => ({
  ordenAparicion, etiqueta: 'concepto', clase: 'SUBTOTAL', alicuota: null, base: null, importe: null, origenImporte: 'INCIERTO', tratamiento: 'NO_REGISTRAR',
  relacionConRenglones: 'SIN_RELACION', importeEnRenglones: null, evidencia: 'x',
})
const respuestaValida = ({ alternativasEn = [] } = {}) => ({
  version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1,
  renglones: [
    renglonRespuesta(1, { tipoRenglon: 'CONCEPTO_COMERCIAL', articuloSesId: null }),
    ...REQUERIDOS.map((numeroLinea) => renglonRespuesta(numeroLinea, alternativasEn.includes(numeroLinea) ? { alternativasCantidad: ALTERNATIVAS } : {})),
  ],
  pieFiscal: { totalImpreso: '60.50', origenTotal: 'OBSERVADO', conceptos: [1, 2, 3, 4, 5, 6].map(conceptoPie), incertidumbres: [] },
  observaciones: [],
  resultadoFiscal: {
    netos: { gravado: '50.00', noGravado: null, exento: null, sumaNetosRenglones: '50.00', origen: 'OBSERVADO' },
    ivaPorAlicuota: [{ alicuota: '21', base: '50.00', importe: '10.50', origen: 'OBSERVADO', evidencia: 'pie' }],
    impuestosInternos: { iclItc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, idc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, otros: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' } },
    percepciones: [],
    total: { importe: '60.50', origen: 'OBSERVADO' },
    representacionesRepetidas: [], conciliacion: { totalComponentes: '60.50', diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
  },
})



const ESCRITURA = ['guardar', 'registrarCambioArticulo']

test('consultar experimental con FISCAL_AUTONOMA_SIN_PACK_1: lee el matching operativo, guarda el resultado en archivos y no modifica nada operativo ni aprende', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labo2-etapa5-'))
  const contextoService = { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: async () => pdfFactura() }
  // «Matching operativo» (PostgreSQL en producción): un servicio real sobre un directorio propio, con los artículos confirmados. El de archivos queda VACÍO a propósito.
  const operativo = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => join(dir, 'matching-operativo'), ahora: () => new Date('2026-11-12T12:00:00.000Z') })
  const archivosVacios = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => join(dir, 'presentaciones-experimentales'), ahora: () => new Date('2026-11-12T12:00:00.000Z') })
  for (const numeroLinea of REQUERIDOS) {
    await operativo.guardar({
      ...base(), numeroLinea,
      cuerpo: { articuloSesId: ARTICULOS[numeroLinea], origen: 'REVISION', confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null, packCompraConfirmadoRevision: null },
    })
  }
  const instantanea = async () => JSON.stringify(await operativo.obtener(base()))
  const antes = await instantanea()

  const llamadasOperativo = []
  const operativoEspia = {
    obtener: (...args) => { llamadasOperativo.push('obtener'); return operativo.obtener(...args) },
    ...Object.fromEntries(ESCRITURA.map((nombre) => [nombre, async () => { llamadasOperativo.push(nombre); throw new Error('escritura operativa no permitida') }])),
  }
  const repoOperativo = crearEjecucionesOperativasEnMemoria()
  const llamadasRepo = []
  const repoEspia = Object.fromEntries(Object.entries(repoOperativo.repo).map(([nombre, operacion]) => [nombre, (...args) => { llamadasRepo.push(nombre); return operacion(...args) }]))
  const interpretacion = crearLaboratorioIaInterpretacionService({
    contextoService,
    crearCliente: () => { throw new Error('el servicio de preparación no debe consultar a la IA') },
    obtenerConfig: () => { throw new Error('sin configuración') },
    fetchImpl: async (url) => ({ ok: true, json: async () => [{ ...fichaWinDev(Number(String(url).split('/').pop())), pack_compra: 12, precio_costo: 100, precio_costo_proveedor: 666666.66 }] }),
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir }),
  })
  const llamadasIA = []
  const cliente = {
    responses: {
      create: async (solicitud) => {
        llamadasIA.push(solicitud)
        return { id: 'resp_sintetica', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }, output_text: JSON.stringify(respuestaValida()) }
      },
    },
    cerrar: async () => {},
  }
  const archivos = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') })
  const servicio = crearLaboratorio2Service({
    contextoService, presentacionesService: archivosVacios, presentacionesOperativasService: operativoEspia, interpretacionService: interpretacion, crearCliente: () => cliente,
    obtenerConfig: () => ({ apiKey: 'clave-sintetica' }), guardaIA: { ejecutar: async (_ctx, accion) => accion() }, registrarIA: () => {},
    consultaHabilitada: () => true, laboratorioHabilitado: () => true, consultaOperativaHabilitada: () => false, ahora: () => Date.parse('2026-12-06T12:00:00.000Z'),
    cargarDatosOcr: async () => null, precios: () => null, ejecuciones: archivos, ejecucionesOperativas: repoEspia,
    reservas: { conReservaVigente: async () => { throw new Error('la consulta experimental no usa la sección transaccional operativa') } },
  })

  // operativa NO se informa: es la ruta experimental del laboratorio (el origen lo fija el controlador, nunca la petición).
  const resultado = await servicio.consultar({ ...base(), cuerpo: { familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK }, usuarioId: '22222222-2222-4222-8222-222222222222' })

  assert.equal(resultado.estado, 'COMPLETADA')
  assert.equal(llamadasIA.length, 1, 'una sola consulta (simulada)')
  assert.deepEqual(llamadasOperativo, ['obtener'], 'sólo LEE el matching operativo: ninguna escritura')
  assert.deepEqual(llamadasRepo, [], 'no toca el repositorio de ejecuciones operativas')
  assert.equal(await instantanea(), antes, 'el matching operativo no cambió')
  assert.equal([...repoOperativo.memoria.filas.values()].length, 0, 'no se creó ninguna ejecución operativa')
  const guardadas = await archivos.listar({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID })
  assert.deepEqual(guardadas.map(({ ejecucionId, estado }) => [ejecucionId, estado]), [[resultado.ejecucionId, 'COMPLETADA']], 'el resultado experimental queda sólo en archivos')
  // La base (db) del bloque sólo admite leer proveedores: cualquier escritura o acceso a otra tabla (mappings, aprendizaje, documentos) habría fallado.
})
