import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ESTADO_IDENTIDAD_CONFIRMADA, ESTADO_IDENTIDAD_INCOMPATIBLE, ESTADO_IDENTIDAD_SIN_IDENTIDAD, resolverIdentidadProveedorLaboratorio2,
} from '../src/domain/laboratorioIa/identidadProveedorLaboratorio2.js'
import { crearLaboratorio2Service } from '../src/services/laboratorio2Service.js'
import { crearLaboratorioIaService } from '../src/services/laboratorioIaService.js'
import { documentoV2Base } from './helpers/pieV2Persistido.mjs'

// Laboratorio 2 — identidad del proveedor en la hidratación: la identidad SES ya establecida (la PERSISTIDA del documento y la de la ejecución) tiene prioridad sobre el CUIT
// extraído por el OCR; la inferencia temporal por CUIT que hace el contexto no es una identidad establecida; el CUIT es sólo el fallback. Sin red, sin base real y sin IA.
// Las pruebas del servicio usan el contexto REAL (crearLaboratorioIaService.obtenerContexto) sobre una base simulada: no se simula `documento.proveedor`, de modo que la
// procedencia (persistida o inferida por CUIT) sale del propio contexto.

// ── 1. Regla pura ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('regla pura: la identidad establecida manda; documento y ejecución distintos son incompatibles; sin identidad rige el fallback', () => {
  assert.deepEqual(resolverIdentidadProveedorLaboratorio2({ documentoProveedorId: 149, ejecucionProveedorId: 149 }), { estado: ESTADO_IDENTIDAD_CONFIRMADA, proveedorId: 149, origen: 'DOCUMENTO_Y_EJECUCION' })
  assert.deepEqual(resolverIdentidadProveedorLaboratorio2({ documentoProveedorId: 149, ejecucionProveedorId: null }), { estado: ESTADO_IDENTIDAD_CONFIRMADA, proveedorId: 149, origen: 'DOCUMENTO' })
  assert.deepEqual(resolverIdentidadProveedorLaboratorio2({ documentoProveedorId: null, ejecucionProveedorId: 149 }), { estado: ESTADO_IDENTIDAD_CONFIRMADA, proveedorId: 149, origen: 'EJECUCION' })
  assert.deepEqual(resolverIdentidadProveedorLaboratorio2({ documentoProveedorId: 777, ejecucionProveedorId: 149 }), { estado: ESTADO_IDENTIDAD_INCOMPATIBLE, documentoProveedorId: 777, ejecucionProveedorId: 149 })
  for (const vacio of [undefined, {}, { documentoProveedorId: null, ejecucionProveedorId: null }, { documentoProveedorId: 0, ejecucionProveedorId: '' }, { documentoProveedorId: 'x', ejecucionProveedorId: -1 }, { documentoProveedorId: true }]) {
    assert.deepEqual(resolverIdentidadProveedorLaboratorio2(vacio), { estado: ESTADO_IDENTIDAD_SIN_IDENTIDAD })
  }
  assert.equal(resolverIdentidadProveedorLaboratorio2({ documentoProveedorId: '149', ejecucionProveedorId: 149 }).proveedorId, 149)
})

// ── 2. Contexto real: procedencia de la identidad del documento ─────────────────────────────────────────────────────────────────────────────
const DOCUMENTO_ID = '11111111-1111-4111-8111-111111111111'
const EJECUCION_ID = '99999999-2222-4333-8444-555555555555'
const CUIT_DEL_DOCUMENTO = '30710998252' // CUIT del documento con dígito verificador válido: lo que el contexto usa para inferir cuando no hay proveedor persistido
const CUIT_MAL_LEIDO = '30-53037538-8' // el CUIT con el que Lincoln quedó en la entrada de la ejecución (dígito verificador inválido)

const proveedorSes = (id, extra = {}) => ({ id, razon_social: `Proveedor ${id}`, cuit: '30-00000000-0', activo: true, ...extra })

// Base de la empresa con el comportamiento real de las tres lecturas que usa la hidratación: el documento (con su proveedor PERSISTIDO o ninguno), el SQL de resolución por CUIT
// (que devuelve las coincidencias activas) y el proveedor por id (existencia y vigencia).
const armarBase = async ({ persistido, coincidenciasCuit = [], proveedores }) => {
  const datos = await documentoV2Base()
  datos.proveedorExtraido = { ...datos.proveedorExtraido, cuit: CUIT_DEL_DOCUMENTO }
  const fila = {
    id: DOCUMENTO_ID, estado: 'PENDIENTE', pdf_nombre_original: 'f.pdf', pdf_page_count: 1, pdf_sha256: 'abc', json_schema_version: datos.schemaVersion, datos_json: datos,
    ocr_fecha: null, ocr_proveedor: null, ocr_modelo: null, created_at: new Date('2026-10-24T10:00:00.000Z'), procesado_at: null,
    proveedor: persistido == null ? null : { id: persistido, razon_social: `Proveedor ${persistido}`, cuit: '30-00000000-0' },
  }
  const llamadas = { cuit: 0, proveedorPorId: [] }
  const db = {
    compras_documentos: { findUnique: async ({ where }) => structuredClone(where.id === DOCUMENTO_ID ? fila : null) },
    compras_proveedores: { findUnique: async ({ where }) => { llamadas.proveedorPorId.push(where.id); return structuredClone(proveedores[where.id] ?? null) } },
    $queryRaw: async () => { llamadas.cuit += 1; return coincidenciasCuit },
  }
  return { db, llamadas }
}

test('el contexto distingue la identidad persistida de la inferida por CUIT, sin que cambie lo que ya devolvía', async () => {
  const servicioIa = crearLaboratorioIaService()
  const persistido = await armarBase({ persistido: 149, coincidenciasCuit: [{ id: 777 }], proveedores: {} })
  const a = await servicioIa.obtenerContexto({ db: persistido.db, id: DOCUMENTO_ID })
  assert.deepEqual([a.documento.proveedor.id, a.documento.proveedorOrigen], [149, 'PERSISTIDO'])
  assert.equal(persistido.llamadas.cuit, 0, 'con proveedor persistido no se resuelve por CUIT')
  const inferido = await armarBase({ persistido: null, coincidenciasCuit: [{ id: 777 }], proveedores: { 777: proveedorSes(777) } })
  const b = await servicioIa.obtenerContexto({ db: inferido.db, id: DOCUMENTO_ID })
  assert.deepEqual([b.documento.proveedor.id, b.documento.proveedorOrigen], [777, 'INFERIDO_POR_CUIT'])
  const ninguno = await armarBase({ persistido: null, coincidenciasCuit: [], proveedores: {} })
  const c = await servicioIa.obtenerContexto({ db: ninguno.db, id: DOCUMENTO_ID })
  assert.deepEqual([c.documento.proveedor.id, c.documento.proveedorOrigen], [null, null])
})

// ── 3. Servicio de Laboratorio 2 con el contexto real ───────────────────────────────────────────────────────────────────────────────────────
const SIN_REGISTRO = 'SIN_REGISTRO' // la fuente no es una ejecución guardada (no hay registro del que leer el proveedor)
const fuenteGuardada = (cuit = CUIT_MAL_LEIDO) => ({
  ejecucionId: EJECUCION_ID,
  entrada: { observadoEnDocumento: { comprobante: { proveedorImpreso: { cuit } } } },
})
const hidratar = async ({ persistido = null, ejecucion = 149, inferidoPorCuit = [], proveedores = { 149: proveedorSes(149), 777: proveedorSes(777) }, cuitEntrada = CUIT_MAL_LEIDO, coincidenciasEntrada = null } = {}) => {
  // El mismo SQL sirve a la inferencia del contexto (CUIT del documento) y al fallback de la hidratación (CUIT de la entrada guardada).
  const { db, llamadas } = await armarBase({ persistido, coincidenciasCuit: coincidenciasEntrada ?? inferidoPorCuit, proveedores })
  const servicio = crearLaboratorio2Service({
    contextoService: crearLaboratorioIaService(),
    // Sin interpretación COMPACTA_2 completada en el almacén (rige la fuente inyectada), pero con el registro de la ejecución, que conserva el proveedor con el que se hizo.
    ejecuciones: { listar: async () => (ejecucion === SIN_REGISTRO ? [] : [{ ejecucionId: EJECUCION_ID, estado: 'FALLIDA', documento: { id: DOCUMENTO_ID, proveedorId: ejecucion } }]) },
    cargarFuenteHidratacion: async () => fuenteGuardada(cuitEntrada),
  })
  return { llamadas, hidratada: () => servicio.fuenteHidratacion({ db, id: DOCUMENTO_ID, empresaId: 'emp' }) }
}

test('Lincoln: documento con el proveedor 149 persistido, ejecución con 149 y CUIT mal leído (sin coincidencia): se recupera el 149 sin nueva selección', async () => {
  const { hidratada, llamadas } = await hidratar({ persistido: 149, ejecucion: 149, inferidoPorCuit: [] })
  const fuente = await hidratada()
  assert.deepEqual(fuente.proveedor, { cuit: CUIT_MAL_LEIDO, proveedorId: 149, requiereOperador: false })
  assert.equal(llamadas.cuit, 0, 'no se busca por CUIT habiendo identidad SES')
  assert.deepEqual(llamadas.proveedorPorId, [149], 'se validó la existencia y vigencia del proveedor confirmado')
})

test('documento SIN proveedor persistido, ejecución con 149 e inferencia temporal por CUIT del 777: se usa el 149, sin incompatibilidad artificial', async () => {
  const { hidratada, llamadas } = await hidratar({ persistido: null, ejecucion: 149, inferidoPorCuit: [{ id: 777 }] })
  const fuente = await hidratada()
  assert.deepEqual(fuente.proveedor, { cuit: CUIT_MAL_LEIDO, proveedorId: 149, requiereOperador: false })
  assert.equal(llamadas.proveedorPorId.at(-1), 149, 'la hidratación validó la existencia y vigencia del 149 (la lectura previa del 777 es la inferencia del propio contexto)')
  assert.ok(llamadas.cuit >= 1, 'el contexto real sí hizo su inferencia por CUIT (la prueba reproduce el escenario)')
})

test('documento con proveedor persistido 777 y ejecución con 149: incompatibilidad real; se bloquea y no se hidrata con ninguno', async () => {
  const { hidratada } = await hidratar({ persistido: 777, ejecucion: 149 })
  await assert.rejects(hidratada(), (error) => error.code === 'LABO2_PROVEEDOR_INCOMPATIBLE' && error.status === 409 && /777/.test(error.message) && /149/.test(error.message))
})

test('un CUIT de la entrada que pertenece a OTRO proveedor válido no sustituye al confirmado (persistido o de la ejecución)', async () => {
  const otro = '30-71832330-0' // CUIT válido de otro proveedor
  const control = await hidratar({ persistido: null, ejecucion: SIN_REGISTRO, cuitEntrada: otro, coincidenciasEntrada: [{ id: 777 }] })
  const sinIdentidad = await control.hidratada()
  assert.equal(sinIdentidad.proveedor.proveedorId, 777, 'control: sin identidad establecida el CUIT sí elige al 777')
  const persistido = await hidratar({ persistido: 149, ejecucion: 149, cuitEntrada: otro, coincidenciasEntrada: [{ id: 777 }] })
  assert.equal((await persistido.hidratada()).proveedor.proveedorId, 149)
  assert.ok(!persistido.llamadas.proveedorPorId.includes(777))
  const soloEjecucion = await hidratar({ persistido: null, ejecucion: 149, cuitEntrada: otro, coincidenciasEntrada: [{ id: 777 }] })
  assert.equal((await soloEjecucion.hidratada()).proveedor.proveedorId, 149)
})

test('identidad en una sola fuente: ejecución antigua sin proveedor con documento persistido, y fuente que no es una ejecución guardada', async () => {
  const antigua = await hidratar({ persistido: 149, ejecucion: null })
  assert.deepEqual((await antigua.hidratada()).proveedor, { cuit: CUIT_MAL_LEIDO, proveedorId: 149, requiereOperador: false })
  const sinRegistro = await hidratar({ persistido: 149, ejecucion: SIN_REGISTRO })
  assert.equal((await sinRegistro.hidratada()).proveedor.proveedorId, 149)
})

test('un proveedor confirmado que ya no existe o no está vigente se informa; no se reemplaza por otro', async () => {
  const inexistente = await hidratar({ persistido: 149, ejecucion: 149, proveedores: {}, inferidoPorCuit: [{ id: 777 }] })
  await assert.rejects(inexistente.hidratada(), (error) => error.code === 'LABO2_PROVEEDOR_INEXISTENTE' && error.status === 409)
  const inactivo = await hidratar({ persistido: null, ejecucion: 149, proveedores: { 149: proveedorSes(149, { activo: false }) }, inferidoPorCuit: [{ id: 777 }] })
  await assert.rejects(inactivo.hidratada(), (error) => error.code === 'LABO2_PROVEEDOR_NO_VIGENTE' && error.status === 409)
})

test('sin identidad SES establecida (ni persistida ni de la ejecución) se conserva el fallback por CUIT: única, ninguna y ambigua', async () => {
  const CUIT_VALIDO = '30-53837538-8'
  const caso = (coincidencias) => hidratar({ persistido: null, ejecucion: SIN_REGISTRO, cuitEntrada: CUIT_VALIDO, coincidenciasEntrada: coincidencias })
  assert.deepEqual((await (await caso([{ id: 17 }])).hidratada()).proveedor, { cuit: CUIT_VALIDO, proveedorId: 17, requiereOperador: false })
  assert.deepEqual((await (await caso([])).hidratada()).proveedor, { cuit: CUIT_VALIDO, proveedorId: null, requiereOperador: true })
  assert.deepEqual((await (await caso([{ id: 17 }, { id: 18 }])).hidratada()).proveedor, { cuit: CUIT_VALIDO, proveedorId: null, requiereOperador: true })
  // La hidratación no agrega una validación por id cuando no hay identidad establecida: la única lectura por id es la inferencia del propio contexto (17).
  const unica = await caso([{ id: 17 }])
  await unica.hidratada()
  assert.deepEqual(unica.llamadas.proveedorPorId, [17])
})

test('el resto de la fuente no cambia: sólo se agrega `proveedor`', async () => {
  const { hidratada } = await hidratar({ persistido: 149, ejecucion: 149 })
  const { proveedor, ...resto } = await hidratada()
  assert.equal(resto.ejecucionId, EJECUCION_ID)
  assert.deepEqual(Object.keys(proveedor).sort(), ['cuit', 'proveedorId', 'requiereOperador'])
})
