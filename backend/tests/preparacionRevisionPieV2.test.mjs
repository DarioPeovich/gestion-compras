import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { escrituraPieV2Habilitada } from '../src/config/pieV2Config.js'
import { construirEntradaPieV2 } from '../src/domain/interpretacionPie/entrada/entradaPieV2.js'
import { PieV2Error } from '../src/domain/interpretacionPie/erroresPieV2.js'
import { prepararObservacionesPieV2 } from '../src/domain/interpretacionPie/observacionesPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import {
  EFECTOS_REVISION,
  crearConfirmacionRevisionDocumentoComprasService,
} from '../src/services/confirmacionRevisionDocumentoComprasService.js'
import { crearPreparacionRevisionPieV2 } from '../src/services/preparacionRevisionPieV2Service.js'
import { huellaEvidenciaRenglon } from '../src/utils/clasificacionRenglonesConfirmada.js'
import { crearRepoMappingTributario, crearRepoPerfiles } from './helpers/repositoriosPerfilEnMemoria.mjs'
import { USUARIO, documentoV2Base } from './helpers/pieV2Persistido.mjs'

// P7B-0 — la preparación read-only y la confirmación R2 comparten UN armado. Para el mismo documento,
// revisión, maestros y reglas, ambas entregan a construirEntradaPieV2 la misma entrada y producen la
// misma huella; la preparación nunca escribe. Documentos y maestros SINTÉTICOS.

const DOCUMENTO_ID = '88888888-8888-4888-8888-888888888888'
const EMPRESA = '55555555-5555-4555-8555-555555555555'
const UPDATED_AT = new Date('2026-10-17T09:00:00.000Z')
const JSON_UPDATED_AT = new Date('2026-10-17T09:30:00.000Z')
const AHORA = new Date('2026-10-17T12:00:00.000Z')
const MODELO_CODIGO = 'compras_articulos_mapeo_codigo_proveedor'
const REGLA_PROVEEDOR = Object.freeze({ version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_SES' }] })
const SEMANTICAS = { Código: 'CODIGO', Descripción: 'DESCRIPCION', Cant: 'CANTIDAD', 'P.UNIT': 'PRECIO_UNITARIO_LISTA', Importe: 'NETO_LINEA' }
const CATALOGO = () => ({ tributos: new Set([55]), roles: new Set([1, 2]) })
const IDENTIDAD_IIBB = Object.freeze({
  id: 9, clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B', tributo_ses_id: 55, tributos_roles_id: 2, activo: true,
  updated_at: new Date('2026-10-01T00:00:00.000Z'),
})

const documentoBase = async () => ({
  ...(await documentoV2Base()),
  verificacionDocumental: { confirmada: true },
  interpretacionColumnasDetalleConfirmada: {
    version: 1, columnas: Object.keys(SEMANTICAS).map((encabezado, indice) => ({ ordenColumna: indice + 1, semantica: SEMANTICAS[encabezado] })),
  },
})

// ── Estado sintético compartido por ambos caminos ──
const crearEstado = ({ datos, mappings = [], reglas = [{ destino: 'PRECIO_COSTO', definicion_json: REGLA_PROVEEDOR }], alicuotas = {} }) => ({
  datos,
  mappings: structuredClone(mappings),
  reglas,
  articulos: [
    { hfsql_articulos_id: 101, descripcion: 'Articulo uno', imp_interno_monto: '0.000000', alicuota_iva: alicuotas[101] ?? '21.00' },
    { hfsql_articulos_id: 202, descripcion: 'Articulo dos', imp_interno_monto: '0.000000', alicuota_iva: alicuotas[202] ?? '21.00' },
  ],
})
const coincide = (fila, where) => Object.entries(where).every(([clave, valor]) => fila[clave] === valor)

// Lecturas comunes (idénticas para la base y para la transacción).
const lecturas = (estado) => ({
  compras_documentos: {
    findUnique: async () => ({
      id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: structuredClone(estado.datos), json_schema_version: 'compras_documento_v2',
      updated_at: UPDATED_AT, json_updated_at: JSON_UPDATED_AT,
    }),
  },
  compras_articulos_cache: { findMany: async ({ where }) => estado.articulos.filter((item) => where.hfsql_articulos_id.in.includes(item.hfsql_articulos_id)) },
  compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 1 }), findFirst: async () => ({ id: 7, cuit: '30715770810' }) },
  compras_comprobantes_tipo: { findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A' }) },
  compras_interpretacion_economica_proveedor: { findMany: async () => structuredClone(estado.reglas) },
  compras_articulos_mapeo_codigo_proveedor: {
    findFirst: async ({ where }) => structuredClone(estado.mappings.find((fila) => fila.modelo === MODELO_CODIGO && coincide(fila, where)) ?? null),
  },
  compras_articulos_mapeo_descripcion_proveedor: { findFirst: async () => null },
  compras_comprobantes: { findFirst: async () => null },
  compras_remitos: { findUnique: async () => null },
  compras_tributos_identidad_empresa: { findMany: async () => [structuredClone(IDENTIDAD_IIBB)] },
  compras_tributos_destino_empresa: { findMany: async () => [] },
})

// Base SÓLO LECTURA: cualquier método que no sea de lectura falla inmediatamente (incluidas las
// transacciones y el SQL crudo).
const LECTURA = new Set(['findUnique', 'findFirst', 'findMany', 'count'])
const prohibidas = []
const soloLectura = (estado) => {
  const base = lecturas(estado)
  const modelo = (nombre) => new Proxy(base[nombre] ?? {}, {
    get: (objetivo, metodo) => {
      if (typeof metodo !== 'string' || metodo === 'then') return undefined
      if (LECTURA.has(metodo) && typeof objetivo[metodo] === 'function') return objetivo[metodo]
      return () => { prohibidas.push(`${nombre}.${metodo}`); throw new Error(`ESCRITURA_PROHIBIDA ${nombre}.${metodo}`) }
    },
  })
  return new Proxy({}, {
    get: (_objetivo, nombre) => {
      if (typeof nombre !== 'string' || nombre === 'then') return undefined
      if (nombre.startsWith('$')) return () => { prohibidas.push(nombre); throw new Error(`ESCRITURA_PROHIBIDA ${nombre}`) }
      return modelo(nombre)
    },
  })
}

// Base de la confirmación: mismas lecturas, transacción con escrituras registradas en orden. Un mapping
// creado se vuelve visible para las lecturas siguientes (semántica real de una transacción).
const confirmable = (estado) => {
  const escrituras = []
  const base = lecturas(estado)
  let secuencia = 100
  const tx = {
    ...base,
    compras_documentos: {
      ...base.compras_documentos,
      updateMany: async (args) => { escrituras.push({ tabla: 'compras_documentos', args: structuredClone(args) }); return { count: 1 } },
    },
    compras_proveedores: {
      ...base.compras_proveedores,
      update: async (args) => { escrituras.push({ tabla: 'compras_proveedores', args: structuredClone(args) }); return {} },
    },
    [MODELO_CODIGO]: {
      ...base[MODELO_CODIGO],
      create: async ({ data }) => {
        const fila = { id: ++secuencia, modelo: MODELO_CODIGO, ...structuredClone(data) }
        estado.mappings.push(fila)
        escrituras.push({ tabla: MODELO_CODIGO, tipo: 'create', data: structuredClone(data), id: fila.id })
        return structuredClone(fila)
      },
      update: async ({ where, data }) => {
        const fila = estado.mappings.find((item) => item.id === where.id)
        Object.assign(fila, structuredClone(data))
        escrituras.push({ tabla: MODELO_CODIGO, tipo: 'update', id: where.id, data: structuredClone(data) })
        return structuredClone(fila)
      },
    },
    compras_perfil_interpretacion_factura: crearRepoPerfiles([]),
    compras_tributos_mapeo_proveedor: crearRepoMappingTributario([]),
    $queryRaw: async (strings, ...valores) => (strings.join('?').includes('compras_tributos_identidad_empresa') && valores[0] === IDENTIDAD_IIBB.id
      ? [structuredClone(IDENTIDAD_IIBB)] : []),
  }
  return { escrituras, db: { ...base, $transaction: async (callback) => callback(tx) } }
}

// ── Payloads ──
const DECISION = Object.freeze({ rol: 'COMPONENTE', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null })
const POR_ETIQUETA = Object.freeze({
  SUBTOTAL: { concepto: 'NETO_GRAVADO' }, 'IVA 21%': { concepto: 'IVA', alicuotaIva: '21.000000' }, TOTAL: { rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE' },
})
const decisionesPara = (datos) => prepararObservacionesPieV2(datos.conceptosPieObservados).observaciones
  .map(({ id, etiquetaImpresa }) => ({ id, decision: { ...DECISION, ...POR_ETIQUETA[etiquetaImpresa] } }))

const confirmacionArticulo = (numeroLinea, articuloId, extra = {}) => ({
  numeroLinea, articuloId, origenSeleccion: 'BUSQUEDA_MANUAL', reemplazoMappingAceptado: false, esCombustible: false,
  resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000', cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null },
  ...extra,
})
const payloadRevision = (datos, extra = {}) => ({
  updatedAt: UPDATED_AT.toISOString(),
  datos: structuredClone(datos),
  tipoConfirmado: { tipoId: 1, codigoSes: 'FacCmp_A' },
  proveedorConfirmado: { proveedorId: 7 },
  resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
  articulosConfirmados: [confirmacionArticulo(1, 101), confirmacionArticulo(2, 202)],
  ...extra,
})

// ── Los dos caminos ──
const preparar = (estado, payload) => crearPreparacionRevisionPieV2({
  ahora: () => AHORA, cargarCatalogoTributario: async () => CATALOGO(), cargarTiposIva: async () => [],
}).prepararRevisionPieV2({ db: soloLectura(estado), id: DOCUMENTO_ID, payload, usuarioId: USUARIO })

const confirmarR2 = async (estado, payload, solicitud) => {
  const capturas = []
  const { db, escrituras } = confirmable(estado)
  const servicio = crearConfirmacionRevisionDocumentoComprasService({
    ahora: () => AHORA,
    cargarCatalogoTributario: async () => CATALOGO(),
    cargarTiposIva: async () => [],
    aprendizajePerfil: { aprender: async () => ({ estado: 'NO_APRENDIBLE' }) },
    escrituraPieV2: (empresaId) => escrituraPieV2Habilitada(empresaId, { SES_PIE_V2_EMPRESAS_HABILITADAS: EMPRESA }),
    construirEntradaPieV2Impl: (argumentos) => {
      capturas.push(structuredClone(argumentos))
      return construirEntradaPieV2(argumentos)
    },
  })
  let error = null
  let resultado = null
  try {
    resultado = await servicio.confirmarRevision({ db, id: DOCUMENTO_ID, usuarioId: USUARIO, payload: { ...payload, pieV2: solicitud }, empresaId: EMPRESA })
  } catch (causa) {
    error = causa
  }
  return { capturas, escrituras, error, resultado }
}

// Argumentos de P2 que arma quien usa la preparación (las decisiones las aporta el llamador).
const argumentosDesdePreparacion = (preparacion, solicitud) => ({
  datos: preparacion.datosFinales,
  maestros: preparacion.maestrosPieV2,
  configuracionTributos: preparacion.configuracionTributos,
  catalogoTributario: preparacion.catalogoTributario,
  decisionesOperador: solicitud.decisiones,
  resolucionesTributariasOperador: solicitud.resolucionesTributariasOperador,
  respuestaIA: null,
  contexto: { documentoId: preparacion.documentoId, versionDatos: preparacion.contextoVersionDatos },
})
const huellaDe = (argumentos) => {
  const construccion = construirEntradaPieV2(argumentos)
  return construccion.construible ? verificarPieV2(construccion.entrada).huellaInsumos : null
}

// Paridad completa: misma entrada exacta de P2, misma salida de P2 y misma huella. Con la huella de la
// preparación, R2 confirma. Devuelve ambos lados para aserciones adicionales.
const verificarParidad = async ({ datos, estado: opcionesEstado = {}, payload = payloadRevision(datos) }) => {
  const preparacion = await preparar(crearEstado({ datos, ...opcionesEstado }), payload)
  const solicitudProvisoria = { huellaInsumos: 'f'.repeat(64), decisiones: decisionesPara(datos), resolucionesTributariasOperador: [] }
  const argumentos = argumentosDesdePreparacion(preparacion, solicitudProvisoria)
  const r2 = await confirmarR2(crearEstado({ datos, ...opcionesEstado }), payload, solicitudProvisoria)
  assert.equal(r2.capturas.length, 1, `R2 llegó a P2 (${r2.error?.message})`)
  assert.deepEqual(argumentos, r2.capturas[0], 'misma entrada exacta de construirEntradaPieV2')
  assert.deepEqual(construirEntradaPieV2(argumentos), construirEntradaPieV2(r2.capturas[0]), 'misma salida de P2')
  const huella = huellaDe(argumentos)
  assert.equal(huella, huellaDe(r2.capturas[0]))
  return { preparacion, r2, huella, argumentos }
}

const sinEscriturasProhibidas = () => assert.deepEqual(prohibidas, [], 'la preparación nunca intentó escribir')
const comoEfecto = (escritura) => (escritura.tipo === 'create'
  ? { tipo: EFECTOS_REVISION.CREAR_MAPPING_ARTICULO, modelo: escritura.tabla, data: escritura.data }
  : { tipo: EFECTOS_REVISION.ACTUALIZAR_MAPPING_ARTICULO, modelo: escritura.tabla, data: escritura.data })
const efectosMapping = (escrituras) => escrituras.filter(({ tabla }) => tabla === MODELO_CODIGO)
const sinIds = (efectos) => efectos.map(({ id: _id, efectoCreador: _creador, ...resto }) => resto)

// ═══ 1. Paridad y huella ═══

test('1. paridad: misma entrada exacta de P2 y misma huella; R2 confirma con la huella de la preparación', async () => {
  const datos = await documentoBase()
  const { preparacion, huella } = await verificarParidad({ datos })
  assert.match(huella, /^[0-9a-f]{64}$/)
  assert.equal(preparacion.contextoVersionDatos, JSON_UPDATED_AT.toISOString())
  assert.deepEqual(preparacion.maestrosPieV2, [{ articuloId: 101, alicuotaIva: '21.00' }, { articuloId: 202, alicuotaIva: '21.00' }])
  // R2 con la huella devuelta: confirma (sin PIE_V2_HUELLA_CAMBIO) y persiste esa misma huella.
  const confirmada = await confirmarR2(crearEstado({ datos }), payloadRevision(datos), {
    huellaInsumos: huella, decisiones: decisionesPara(datos), resolucionesTributariasOperador: [],
  })
  assert.equal(confirmada.error, null, confirmada.error?.message)
  const documento = confirmada.escrituras.find(({ tabla }) => tabla === 'compras_documentos')
  assert.equal(documento.args.data.datos_json.interpretacionPieV2.vigente.resultado.huellaInsumos, huella)
  sinEscriturasProhibidas()
})

// ═══ 2–5. Mappings ═══

test('2. mapping existente (MAPPING_EXISTENTE): sin efectos en ambos caminos; si cambió, el mismo 409', async () => {
  const datos = await documentoBase()
  const mappings = [
    { id: 1, modelo: MODELO_CODIGO, proveedor_id: 7, codigo_normalizado: 'COMB-001', hfsql_articulos_id: 101 },
    { id: 2, modelo: MODELO_CODIGO, proveedor_id: 7, codigo_normalizado: 'ART-002', hfsql_articulos_id: 202 },
  ]
  const payload = payloadRevision(datos, {
    articulosConfirmados: [confirmacionArticulo(1, 101, { origenSeleccion: 'MAPPING_EXISTENTE' }), confirmacionArticulo(2, 202, { origenSeleccion: 'MAPPING_EXISTENTE' })],
  })
  const { preparacion, r2 } = await verificarParidad({ datos, estado: { mappings }, payload })
  assert.deepEqual(preparacion.planEfectos, [])
  assert.deepEqual(efectosMapping(r2.escrituras), [])
  assert.deepEqual(preparacion.datosFinales.lineas.map(({ resolucionArticulo }) => resolucionArticulo.origenMatch), ['CODIGO_PROVEEDOR', 'CODIGO_PROVEEDOR'])
  const cambiado = [{ ...mappings[0], hfsql_articulos_id: 999 }, mappings[1]]
  const errorPreparacion = await preparar(crearEstado({ datos, mappings: cambiado }), payload).catch((error) => error)
  const errorR2 = (await confirmarR2(crearEstado({ datos, mappings: cambiado }), payload, { huellaInsumos: 'f'.repeat(64), decisiones: [], resolucionesTributariasOperador: [] })).error
  assert.deepEqual([errorPreparacion.status, errorPreparacion.message], [409, 'La asociación aprendida cambió. Volvé a cargar la revisión.'])
  assert.deepEqual([errorR2.status, errorR2.message], [errorPreparacion.status, errorPreparacion.message])
  sinEscriturasProhibidas()
})

test('3. mapping nuevo: la preparación planifica exactamente las creaciones que R2 ejecuta', async () => {
  const datos = await documentoBase()
  const { preparacion, r2 } = await verificarParidad({ datos })
  assert.deepEqual(preparacion.planEfectos.map(({ tipo, data }) => [tipo, data.codigo_normalizado, data.hfsql_articulos_id]),
    [[EFECTOS_REVISION.CREAR_MAPPING_ARTICULO, 'COMB-001', 101], [EFECTOS_REVISION.CREAR_MAPPING_ARTICULO, 'ART-002', 202]])
  assert.deepEqual(preparacion.planEfectos, efectosMapping(r2.escrituras).map(comoEfecto))
  assert.deepEqual(preparacion.datosFinales.lineas.map(({ resolucionArticulo }) => resolucionArticulo.origenMatch), ['SELECCION_OPERADOR', 'SELECCION_OPERADOR'])
  sinEscriturasProhibidas()
})

// Dos renglones con la misma clave de mapping (mismo código de proveedor impreso).
const documentoMismaClave = async () => {
  const datos = await documentoBase()
  datos.lineas[1].extraido.codigoProveedor = datos.lineas[0].extraido.codigoProveedor
  return datos
}

test('4. dos renglones con la misma clave: la simulación reproduce la semántica secuencial de R2', async () => {
  const datos = await documentoMismaClave()
  // a) mismo artículo: el segundo renglón ve la asociación del primero y no produce efecto.
  const mismo = payloadRevision(datos, { articulosConfirmados: [confirmacionArticulo(1, 101), confirmacionArticulo(2, 101)] })
  const a = await verificarParidad({ datos, payload: mismo })
  assert.deepEqual(a.preparacion.planEfectos.map(({ tipo }) => tipo), [EFECTOS_REVISION.CREAR_MAPPING_ARTICULO])
  assert.deepEqual(efectosMapping(a.r2.escrituras).map(({ tipo }) => tipo), ['create'])
  // b) otro artículo con reemplazo aceptado: crear y luego actualizar ESA fila (por su efecto creador).
  const reemplazo = payloadRevision(datos, {
    articulosConfirmados: [confirmacionArticulo(1, 101), confirmacionArticulo(2, 202, { reemplazoMappingAceptado: true })],
  })
  const b = await verificarParidad({ datos, payload: reemplazo })
  assert.deepEqual(b.preparacion.planEfectos.map(({ tipo, efectoCreador = null, id = null }) => [tipo, efectoCreador, id]),
    [[EFECTOS_REVISION.CREAR_MAPPING_ARTICULO, null, null], [EFECTOS_REVISION.ACTUALIZAR_MAPPING_ARTICULO, 0, null]])
  const escriturasB = efectosMapping(b.r2.escrituras)
  assert.deepEqual(escriturasB.map(({ tipo }) => tipo), ['create', 'update'])
  assert.equal(escriturasB[1].id, escriturasB[0].id, 'R2 actualiza la fila que acaba de crear')
  assert.deepEqual(sinIds(b.preparacion.planEfectos), escriturasB.map(comoEfecto))
  // c) otro artículo sin aceptar el reemplazo: el mismo 409 en ambos caminos.
  const sinAceptar = payloadRevision(datos, { articulosConfirmados: [confirmacionArticulo(1, 101), confirmacionArticulo(2, 202)] })
  const errorPreparacion = await preparar(crearEstado({ datos }), sinAceptar).catch((error) => error)
  const errorR2 = (await confirmarR2(crearEstado({ datos }), sinAceptar, { huellaInsumos: 'f'.repeat(64), decisiones: [], resolucionesTributariasOperador: [] })).error
  assert.deepEqual([errorPreparacion.status, errorPreparacion.message], [409, 'Existe una asociación aprendida diferente para esta línea.'])
  assert.deepEqual([errorR2.status, errorR2.message], [errorPreparacion.status, errorPreparacion.message])
  sinEscriturasProhibidas()
})

test('5. reemplazo de un mapping persistido: aceptado actualiza esa fila; rechazado da el mismo 409', async () => {
  const datos = await documentoBase()
  const mappings = [{ id: 1, modelo: MODELO_CODIGO, proveedor_id: 7, codigo_normalizado: 'COMB-001', hfsql_articulos_id: 999 }]
  const aceptado = payloadRevision(datos, { articulosConfirmados: [confirmacionArticulo(1, 101, { reemplazoMappingAceptado: true }), confirmacionArticulo(2, 202)] })
  const { preparacion, r2 } = await verificarParidad({ datos, estado: { mappings }, payload: aceptado })
  assert.deepEqual(preparacion.planEfectos[0], {
    tipo: EFECTOS_REVISION.ACTUALIZAR_MAPPING_ARTICULO, modelo: MODELO_CODIGO, id: 1, efectoCreador: null,
    data: { hfsql_articulos_id: 101, confirmado_por: USUARIO, actualizado_en: AHORA },
  })
  assert.deepEqual(efectosMapping(r2.escrituras)[0], { tabla: MODELO_CODIGO, tipo: 'update', id: 1, data: preparacion.planEfectos[0].data })
  const rechazado = payloadRevision(datos)
  const errorPreparacion = await preparar(crearEstado({ datos, mappings }), rechazado).catch((error) => error)
  const errorR2 = (await confirmarR2(crearEstado({ datos, mappings }), rechazado, { huellaInsumos: 'f'.repeat(64), decisiones: [], resolucionesTributariasOperador: [] })).error
  assert.equal(errorPreparacion.status, 409)
  assert.deepEqual([errorR2.status, errorR2.message], [errorPreparacion.status, errorPreparacion.message])
  sinEscriturasProhibidas()
})

// ═══ 6–8. Economía ═══

test('6. regla económica persistida y transitoria: paridad y misma interpretación económica', async () => {
  const datos = await documentoBase()
  const persistida = await verificarParidad({ datos })
  assert.ok(persistida.preparacion.datosFinales.lineas.every(({ resolucionEconomica }) => resolucionEconomica != null), 'economía materializada con la regla persistida')
  const transitoria = payloadRevision(datos, { reglasEconomicasTransitorias: { PRECIO_COSTO: structuredClone(REGLA_PROVEEDOR) } })
  const conTransitoria = await verificarParidad({ datos, estado: { reglas: [] }, payload: transitoria })
  assert.deepEqual(conTransitoria.preparacion.datosFinales.interpretacionEconomicaConfirmada.reglas.PRECIO_COSTO, REGLA_PROVEEDOR)
  assert.ok(conTransitoria.preparacion.datosFinales.lineas.every(({ resolucionEconomica }) => resolucionEconomica != null))
  sinEscriturasProhibidas()
})

test('7. cantidad, presentación y packCompra: paridad; la economía persistida se conserva sólo sin cambios', async () => {
  const datos = await documentoBase()
  // Presentación confirmada y Pack Compra.
  const presentacion = { estado: 'CONFIRMADA', unidadesPorPresentacion: '6.000000', packVenta: '1.000000', origen: 'OPERADOR' }
  const pack = { actualizarCodigoProveedor: false, usarPackCompra: true, actualizarPackCompra: false, packCompra: '6.000000' }
  const conPresentacion = payloadRevision(datos, {
    resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: null },
    articulosConfirmados: [
      confirmacionArticulo(1, 101, { resolucionPresentacion: presentacion, actualizacionArticuloProveedor: pack }),
      confirmacionArticulo(2, 202, { resolucionPresentacion: presentacion }),
    ],
  })
  const a = await verificarParidad({ datos, payload: conPresentacion })
  assert.deepEqual(a.preparacion.datosFinales.lineas[0].resolucionPresentacion, presentacion)
  assert.deepEqual(a.preparacion.datosFinales.lineas[0].actualizacionArticuloProveedor, pack)
  // Documento ya confirmado (con economía persistida) y Pack Compra sin cambios / cambiado.
  const { huella: huellaBase } = await verificarParidad({ datos })
  const confirmacionBase = await confirmarR2(crearEstado({ datos }), payloadRevision(datos), {
    huellaInsumos: huellaBase, decisiones: decisionesPara(datos), resolucionesTributariasOperador: [],
  })
  assert.equal(confirmacionBase.error, null, confirmacionBase.error?.message)
  const reconfirmado = sinPie(confirmacionBase.escrituras.find(({ tabla }) => tabla === 'compras_documentos').args.data.datos_json)
  assert.ok(reconfirmado.lineas.every(({ resolucionEconomica }) => resolucionEconomica != null))
  const igual = await verificarParidad({ datos: reconfirmado })
  assert.deepEqual(igual.preparacion.datosFinales.lineas[0].resolucionEconomica, reconfirmado.lineas[0].resolucionEconomica, 'conservada sin cambios')
  // Con otro Pack Compra la economía persistida no se conserva: se recalcula (en ambos caminos igual).
  const otroPack = payloadRevision(reconfirmado, {
    articulosConfirmados: [confirmacionArticulo(1, 101, { actualizacionArticuloProveedor: pack }), confirmacionArticulo(2, 202)],
  })
  const cambiado = await verificarParidad({ datos: reconfirmado, payload: otroPack })
  assert.deepEqual(cambiado.preparacion.datosFinales.lineas[0].actualizacionArticuloProveedor, pack)
  sinEscriturasProhibidas()
})
// Documento confirmado listo para volver a revisar: sin el bloque v2 (el cliente nunca lo envía; acá
// se usa como documento persistido base, sin vigente).
const sinPie = (datos) => {
  const copia = structuredClone(datos)
  delete copia.interpretacionPieV2
  return copia
}

test('8. naturaleza del neto al 0 % persistida y alícuota del maestro: paridad y neto EXENTO en P2', async () => {
  const base = await documentoBase()
  const naturaleza = { estado: 'CONFIRMADA', naturaleza: 'EXENTO', origen: 'OPERADOR', huellaEvidencia: huellaEvidenciaRenglon(base.lineas[1]) }
  const datos = { ...base, lineas: base.lineas.map((linea, indice) => (indice === 1 ? { ...linea, resolucionNaturalezaNeto: naturaleza } : linea)) }
  const estado = { alicuotas: { 202: '0.00' } }
  // El cliente puede omitir la naturaleza: viene siempre de lo persistido.
  const payload = payloadRevision(datos)
  delete payload.datos.lineas[1].resolucionNaturalezaNeto
  const { preparacion, argumentos } = await verificarParidad({ datos, estado, payload })
  assert.deepEqual(preparacion.datosFinales.lineas[1].resolucionNaturalezaNeto, naturaleza)
  assert.deepEqual(preparacion.maestrosPieV2.find(({ articuloId }) => articuloId === 202), { articuloId: 202, alicuotaIva: '0.00' })
  const { entrada } = construirEntradaPieV2(argumentos)
  assert.ok(Number(entrada.detalle.netoSes.EXENTO) > 0)
  sinEscriturasProhibidas()
})

// ═══ 9–10. Sólo lectura ═══

test('9. la preparación funciona con una base que falla ante cualquier escritura y no devuelve decisiones del pie', async () => {
  const datos = await documentoBase()
  const db = soloLectura(crearEstado({ datos }))
  assert.throws(() => db.compras_documentos.updateMany({}), /ESCRITURA_PROHIBIDA/, 'el doble falla de verdad')
  assert.throws(() => db.compras_articulos_mapeo_codigo_proveedor.create({}), /ESCRITURA_PROHIBIDA/)
  assert.throws(() => db.$transaction(async () => {}), /ESCRITURA_PROHIBIDA/)
  assert.throws(() => db.$executeRaw``, /ESCRITURA_PROHIBIDA/)
  prohibidas.length = 0
  const preparacion = await preparar(crearEstado({ datos }), payloadRevision(datos))
  sinEscriturasProhibidas()
  assert.deepEqual(Object.keys(preparacion).sort(), [
    'bloquePersistido', 'catalogoTributario', 'configuracionTributos', 'contextoVersionDatos', 'datosFinales', 'documentoId', 'maestrosPieV2',
    'planEfectos', 'proveedorId', 'versionLeida',
  ])
  // Para el pie aprendido: el proveedor confirmado de la revisión y el bloque v2 persistido (ninguno acá).
  assert.equal(preparacion.bloquePersistido, null)
  assert.ok(Number.isSafeInteger(preparacion.proveedorId))
  assert.deepEqual(preparacion.versionLeida, { updatedAt: UPDATED_AT, jsonUpdatedAt: JSON_UPDATED_AT })
  assert.equal(Object.hasOwn(preparacion.datosFinales, 'interpretacionPieV2'), false)
  // Nunca acepta decisiones del pie ni una contingencia.
  const conPie = { ...payloadRevision(datos), pieV2: { huellaInsumos: 'f'.repeat(64), decisiones: [], resolucionesTributariasOperador: [] } }
  await assert.rejects(preparar(crearEstado({ datos }), conPie), (error) => error instanceof PieV2Error && error.code === 'PIE_V2_SOLICITUD_INVALIDA')
  const contingencia = payloadRevision(datos, { salidaRevision: { estado: 'CONTINGENCIA', motivosContingencia: ['DECISION_OPERADOR'] } })
  await assert.rejects(preparar(crearEstado({ datos }), contingencia), (error) => error instanceof PieV2Error && error.code === 'PIE_V2_CONTINGENCIA_NO_PERMITIDA')
  sinEscriturasProhibidas()
})

test('9. rechazos previos a escribir: los mismos en la preparación (evidencia, bloque, versión)', async () => {
  const datos = await documentoBase()
  const evidencia = payloadRevision(datos)
  evidencia.datos.totalesExtraidos.total = '1.00'
  await assert.rejects(preparar(crearEstado({ datos }), evidencia), (error) => error.code === 'PIE_V2_EVIDENCIA_CLIENTE_NO_PERMITIDA')
  const bloque = payloadRevision(datos)
  bloque.datos.interpretacionPieV2 = null
  await assert.rejects(preparar(crearEstado({ datos }), bloque), (error) => error.code === 'PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO')
  const version = { ...payloadRevision(datos), updatedAt: '2026-10-16T00:00:00.000Z' }
  await assert.rejects(preparar(crearEstado({ datos }), version), (error) => error.status === 409 && /modificado/.test(error.message))
  sinEscriturasProhibidas()
})

test('10. revisión estática: el árbol de la preparación no escribe ni ejecuta SQL mutante, IA ni transacciones', async () => {
  const fuente = (archivo) => readFile(new URL(`../src/services/${archivo}`, import.meta.url), 'utf8')
  const ESCRITURA = /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(|\$executeRaw|\$queryRaw|\$transaction|FOR (UPDATE|SHARE)|\b(INSERT|UPDATE|DELETE)\s+(INTO|FROM|public\.)/
  const preparacion = await fuente('preparacionRevisionPieV2Service.js')
  assert.doesNotMatch(preparacion, ESCRITURA)
  // Desde P7B-3 el módulo usa la IA PROPIA del pie v2 (sólo en el endpoint); nunca la etapa PIE v1, la
  // integral, la económica, perfiles ni aprendizaje.
  for (const [, modulo] of preparacion.matchAll(/from '([^']+)'/g)) {
    assert.doesNotMatch(modulo, /interpretacion(Integral|Contextual|Economica|Etapas)|verificacionEtapas|perfilInterpretacion|aprendizaje/i, modulo)
  }
  // El armado read-only de P7B-0 nunca consulta a la IA.
  const armado = preparacion.slice(preparacion.indexOf('prepararRevisionPieV2: async'), preparacion.indexOf('// ───────────── Endpoint'))
  assert.ok(armado.length > 0)
  assert.doesNotMatch(armado, /consultarIA|interpretacionIA|evaluarPropuesta/)
  // Las funciones del armado compartido no escriben: todo efecto pasa por el escritor inyectado.
  const confirmacion = await fuente('confirmacionRevisionDocumentoComprasService.js')
  const funcion = (nombre) => {
    const inicio = confirmacion.indexOf(`const ${nombre} = async`)
    assert.ok(inicio >= 0, nombre)
    return confirmacion.slice(inicio, confirmacion.indexOf('\n}\n', inicio))
  }
  for (const nombre of ['prepararLecturasRevision', 'planificarRevision', 'resolverMappingArticulo']) {
    assert.doesNotMatch(funcion(nombre), ESCRITURA, nombre)
  }
  assert.match(funcion('planificarRevision'), /escritor\.ejecutar\(efecto\)/)
  assert.match(funcion('resolverMappingArticulo'), /escritor\.ejecutar\(efecto\)/)
})

test('efecto de proveedor (semántica de cantidad por defecto, contrato heredado): planificado igual que lo ejecuta R2', async () => {
  const datos = await documentoBase()
  const payload = payloadRevision(datos, { resolucionCantidadDocumento: { semanticaCantidad: 'UNIDADES', guardarComoDefaultProveedor: true } })
  const { preparacion, r2 } = await verificarParidad({ datos, payload })
  assert.deepEqual(preparacion.planEfectos[0], {
    tipo: EFECTOS_REVISION.ACTUALIZAR_SEMANTICA_CANTIDAD_PROVEEDOR, proveedorId: 7, semanticaCantidad: 'UNIDADES',
  })
  assert.deepEqual(r2.escrituras[0], {
    tabla: 'compras_proveedores', args: { where: { id: 7 }, data: { semantica_cantidad_default: 'UNIDADES' } },
  })
  sinEscriturasProhibidas()
})
