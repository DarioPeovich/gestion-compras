import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import Ajv from 'ajv'

import { obtenerOpenAIContextualConfig } from '../src/config/openaiContextualConfig.js'
import { obtenerOpenAIIntegralConfig } from '../src/config/openaiIntegralConfig.js'
import { crearDocumentosComprasController } from '../src/controllers/documentosCompras.controller.js'
import { crearClienteOpenAIContextual } from '../src/services/clienteOpenAIContextual.js'
import { crearServicioInterpretacionContextual } from '../src/services/interpretacionEconomicaContextualService.js'
import { crearGuardaConcurrenciaIA } from '../src/services/iaContextualOperacion.js'
import { InterpretacionContextualError } from '../src/services/interpretacionEconomicaContextualService.js'
import {
  ESQUEMA_RESPUESTA_INTEGRAL,
  INSTRUCCIONES_INTEGRALES,
  NOMBRE_SCHEMA_INTEGRAL,
  construirEvidenciaIntegral,
  crearServicioInterpretacionIntegral,
} from '../src/services/interpretacionIntegralFacturaService.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import {
  diagnosticarRespuestaIntegral,
  proyectarInterpretacionIntegral,
  respuestaIntegralValida,
  tributosLogicosClasificadosComoTributo,
} from '../src/domain/interpretacionFactura/propuestaIntegral.js'
import { documentoBaseInterpretacionIntegral } from '../src/services/verificacionInterpretacionIntegralService.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'
import { CASOS_INTEGRALES } from './helpers/interpretacionIntegralFixtures.mjs'

// ETAPA 1 — Interpretación integral con IA para alimentar Review V2. La IA (siempre simulada)
// propone semántica y relaciones; SES proyecta, calcula, concilia y decide el estado.

const ID_DOC = '33333333-3333-4333-8333-333333333333'
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const CLAVE_SECRETA = 'sk-prueba-no-filtrar-0123456789'

const crearDb = ({ datos, maestros = [], mapeosTributarios = [] }) => {
  const escrituras = []
  const lecturas = []
  const rechazar = (nombre) => async () => { escrituras.push(nombre); throw new Error(`escritura ${nombre}`) }
  return {
    escrituras,
    lecturas,
    compras_documentos: {
      findUnique: async () => ({
        id: ID_DOC, estado: 'PENDIENTE', pdf_nombre_original: 'f.pdf', pdf_page_count: 1,
        datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: new Date(),
      }),
      update: rechazar('documento.update'), updateMany: rechazar('documento.updateMany'), create: rechazar('documento.create'),
    },
    compras_proveedores: { findFirst: async ({ where }) => (where.id === 7 ? { id: 7 } : null) },
    compras_articulos_cache: {
      findMany: async ({ where }) => maestros.filter((m) => where.hfsql_articulos_id.in.includes(m.hfsql_articulos_id)),
    },
    compras_tributos_mapeo_proveedor: {
      findFirst: async ({ where }) => {
        lecturas.push(where.tributo_logico)
        const fila = mapeosTributarios.find((m) => m.tributo_logico === where.tributo_logico)
        return fila ? { activo: true, proveedor_id: 7, ...fila } : null
      },
      upsert: rechazar('mapeo.upsert'), create: rechazar('mapeo.create'),
    },
    compras_interpretacion_economica_proveedor: { findMany: async () => [], create: rechazar('regla.create'), upsert: rechazar('regla.upsert') },
    $transaction: rechazar('$transaction'),
    $executeRaw: rechazar('$executeRaw'),
  }
}

const METADATOS = { modelo: 'gpt-6-astra', razonamiento: 'high', duracionMs: 9, usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } }
const crearServicio = ({
  respuesta, error = null, registros = [], guardaIA = null, cargarTiposIva = null, habilitada = true,
} = {}) => {
  const consultas = []
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIAIntegral: () => habilitada,
    registrarIA: (evento) => registros.push(evento),
    ...(guardaIA ? { guardaIA } : {}),
    cargarTiposIva: cargarTiposIva ?? (async () => { throw new Error('no debía consultar el catálogo de IVA') }),
    interpretacionContextual: { consultarIA: async () => assert.fail('no debe usar la IA de descuentos') },
    interpretacionIntegral: {
      consultarIA: async ({ datos }) => {
        consultas.push(structuredClone(datos))
        if (error) throw error
        return { respuesta: structuredClone(respuesta), metadatos: METADATOS, requestIdProveedor: 'req_1' }
      },
    },
  })
  return { servicio, consultas, registros }
}

const solicitar = async (nombreCaso, {
  respuesta, documento, articulos, mapeosTributarios, servicio: opciones = {},
} = {}) => {
  const caso = CASOS_INTEGRALES[nombreCaso]
  const datos = documento ?? await caso.documento()
  const db = crearDb({ datos, maestros: caso.maestros, mapeosTributarios: mapeosTributarios ?? caso.mapeosTributarios })
  const { servicio, consultas, registros } = crearServicio({ respuesta: respuesta ?? caso.respuesta(), ...opciones })
  const resultado = await servicio.sugerirInterpretacionIntegral({
    db, id: ID_DOC, payload: { proveedorId: 7, articulos: articulos ?? caso.articulos },
    empresaId: EMPRESA, usuarioId: 'u-1', windevApiUrl: 'http://windev.local',
  })
  return { resultado, db, consultas, registros }
}

const codigos = (resultado) => resultado.bloqueos.map((bloqueo) => bloqueo.codigo)
const propuestaDe = (resultado, numeroLinea) => resultado.propuestasEconomicas.find((p) => p.numeroLinea === numeroLinea)
const precioSes = (resultado, numeroLinea) => propuestaDe(resultado, numeroLinea).resolucionEconomica.precioCosto.valorUnitarioSesPropuesto

// ═════════════ fixtures ═════════════
test('los cuatro documentos sintéticos son documentos V2 válidos', async () => {
  for (const [nombre, caso] of Object.entries(CASOS_INTEGRALES)) {
    const datos = await caso.documento()
    assert.doesNotThrow(() => validarDocumentoCompras({ datos, jsonSchemaVersion: 'compras_documento_v2' }), nombre)
  }
})

// ═════════════ 1. una propuesta integral que SES evalúa ═════════════
test('precio menos impuesto interno: SES calcula costo e impuesto interno y resuelve el pie', async () => {
  const { resultado, db, consultas } = await solicitar('precioMenosImpuestoInterno')
  assert.equal(resultado.estado, 'APLICABLE_INTEGRAL', JSON.stringify(resultado.bloqueos))
  assert.equal(resultado.aplicable, true)
  assert.equal(resultado.requiereOperador, false)
  assert.deepEqual(resultado.bloqueos, [])
  assert.equal(precioSes(resultado, 1), '1000.000000')
  assert.equal(propuestaDe(resultado, 1).resolucionEconomica.impInterno.valorUnitarioSesPropuesto, '200.000000')
  assert.equal(propuestaDe(resultado, 1).resolucionEconomica.ajustePrecisionNeto.valorPropuesto, '0.000000')
  assert.deepEqual(resultado.propuesta.reglasEconomicas.PRECIO_COSTO.tokens, [
    { tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_DOCUMENTAL' },
    { tipo: 'OPERADOR', valor: '-' },
    { tipo: 'COLUMNA', encabezado: 'IMP INT', magnitudValor: 'UNITARIO_DOCUMENTAL' },
  ])
  assert.equal(resultado.conciliacionEconomica.estado, 'CONCILIADA')
  assert.equal(resultado.propuesta.origen, 'IA')
  assert.equal(resultado.propuesta.confirmada, false)
  assert.deepEqual(resultado.propuesta.pendientes, [])
  assert.equal(consultas.length, 1)
  assert.deepEqual(db.escrituras, [])
})

test('cantidad por presentación: SES calcula la Cantidad SES con el UxB impreso y el costo por unidad SES', async () => {
  const { resultado } = await solicitar('cantidadPorPresentacion')
  assert.equal(resultado.estado, 'APLICABLE_INTEGRAL', JSON.stringify(resultado.bloqueos))
  assert.deepEqual(resultado.propuesta.resolucionCantidadDocumento, {
    version: 2, semanticaCantidad: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: 2,
  })
  assert.deepEqual(resultado.propuesta.lineas.map((l) => [l.numeroLinea, l.cantidadSes, l.presentacion.origen]), [
    [1, '10.000000', 'COLUMNA_DOCUMENTO'], [2, '24.000000', 'COLUMNA_DOCUMENTO'],
  ])
  assert.deepEqual([precioSes(resultado, 1), precioSes(resultado, 2)], ['2727.190000', '454.460000'])
})

test('combustible: ITC e IDC conservan TOTAL_LINEA y SES deriva el unitario con la Cantidad SES', async () => {
  const { resultado } = await solicitar('combustibleTotalLinea')
  assert.equal(resultado.estado, 'APLICABLE_INTEGRAL', JSON.stringify(resultado.bloqueos))
  const { icl, idc } = propuestaDe(resultado, 1).resolucionEconomica
  assert.deepEqual([icl.magnitudDocumental, icl.valorDocumental, icl.valorUnitarioSesPropuesto], ['TOTAL_LINEA', '300.000000', '0.300000'])
  assert.deepEqual([idc.magnitudDocumental, idc.valorUnitarioSesPropuesto], ['TOTAL_LINEA', '0.050000'])
  assert.equal(precioSes(resultado, 1), '1.500000')
})

test('descuentos negativos: SES asocia, aplica la regla y no deja respuesta cruda de la IA', async () => {
  const { resultado } = await solicitar('descuentosAsociados')
  assert.equal(resultado.estado, 'APLICABLE_INTEGRAL', JSON.stringify(resultado.bloqueos))
  assert.deepEqual(resultado.propuesta.agrupaciones.grupos.map((g) => [g.articuloNumeroLinea, g.renglonesAbsorbidos.map((r) => r.numeroLinea), g.origen]),
    [[1, [2], 'IA'], [3, [4], 'IA']])
  assert.deepEqual([precioSes(resultado, 1), precioSes(resultado, 3)], ['1051.130000', '553.810000'])
  assert.deepEqual(resultado.propuestasEconomicas.map((p) => p.numeroLinea), [1, 3], 'los descuentos absorbidos no son líneas económicas')
  const texto = JSON.stringify(resultado)
  for (const prohibido of ['interpretacionIA', 'respuestaIA', 'controles', 'usage', 'confianza', 'descripcion', 'requestId', '6306.7799']) {
    assert.equal(texto.includes(prohibido), false, prohibido)
  }
  assert.deepEqual(Object.keys(resultado.metadatos).sort(), ['contratoVersion', 'duracionMs', 'modelo', 'razonamiento'])
  assert.equal(resultado.metadatos.contratoVersion, 2)
})

// ═════════════ 2. pie ═════════════
test('dos apariciones con la misma etiqueta reciben decisiones distintas por aparición', async () => {
  const { resultado } = await solicitar('precioMenosImpuestoInterno')
  const porOrden = new Map(resultado.interpretacionPieObservado.conceptos.map((c) => [c.orden, c]))
  assert.deepEqual([porOrden.get(1).etiquetaObservada, porOrden.get(1).clasificacion, porOrden.get(1).claveConcepto],
    ['SUBTOTAL', 'ESTRUCTURAL', 'ESTRUCTURAL:NETO_GRAVADO'])
  assert.deepEqual([porOrden.get(2).etiquetaObservada, porOrden.get(2).clasificacion, porOrden.get(2).claveConcepto],
    ['SUBTOTAL', 'INFORMACION_ADICIONAL', null])
})

test('el tributo del pie viaja como clave lógica y la proyección local resuelve sus IDs', async () => {
  const { resultado, db } = await solicitar('precioMenosImpuestoInterno')
  assert.deepEqual(db.lecturas, ['C_PERC_IIBB'])
  assert.deepEqual(resultado.propuesta.pieObservado.find((c) => c.orden === 4),
    { orden: 4, clasificacion: 'TRIBUTO', conceptoEstructural: null, tributoLogico: 'C_PERC_IIBB' })
  assert.deepEqual(resultado.propuesta.resolucionesPie.find((r) => r.claveConcepto === 'tributosGlobalesExtraidos:0'), {
    claveConcepto: 'tributosGlobalesExtraidos:0', conceptoEstructural: null, tipoResolucion: 'TRIBUTO_SES',
    tributoSesId: 6, tributosRolesID: 2,
  })
  // Ni el esquema de la IA ni la evidencia tienen lugar para IDs locales.
  const claves = []
  const recorrer = (nodo) => {
    if (nodo?.properties) for (const [clave, hijo] of Object.entries(nodo.properties)) { claves.push(clave); recorrer(hijo) }
    if (nodo?.items) recorrer(nodo.items)
    for (const variante of nodo?.anyOf ?? []) recorrer(variante)
  }
  recorrer(ESQUEMA_RESPUESTA_INTEGRAL)
  assert.deepEqual(claves.filter((clave) => /id$/i.test(clave) && !/^(?:numeroLinea|ordenColumna)$/.test(clave)), [])
})

test('sin correspondencia tributaria local el pie queda pendiente: PARCIAL, nunca un ID inventado', async () => {
  const { resultado } = await solicitar('precioMenosImpuestoInterno', { mapeosTributarios: [] })
  assert.equal(resultado.estado, 'PARCIAL')
  assert.ok(codigos(resultado).includes('TRIBUTO_SIN_CORRESPONDENCIA_LOCAL'))
  assert.equal(resultado.propuesta.resolucionesPie.some((r) => r.tipoResolucion === 'TRIBUTO_SES'), false)
  assert.deepEqual(resultado.propuesta.pendientes, ['PIE'])
})

test('una aparición pendiente produce PARCIAL sin que SES infiera su significado', async () => {
  const respuesta = CASOS_INTEGRALES.precioMenosImpuestoInterno.respuesta()
  respuesta.pie.apariciones[1] = { orden: 2, clasificacion: 'PENDIENTE', conceptoEstructural: null, claveConcepto: null }
  const { resultado } = await solicitar('precioMenosImpuestoInterno', { respuesta })
  assert.equal(resultado.estado, 'PARCIAL')
  assert.ok(resultado.obligacionesPendientes.some((p) => p.ambito === 'PIE' && p.codigo === 'PIE_APARICION_PENDIENTE'))
  assert.equal(resultado.interpretacionPieObservado.conceptos.some((c) => c.orden === 2), false)
})

test('SES rechaza apariciones y conceptos del pie inexistentes, duplicados u omitidos', async () => {
  const casos = {
    PIE_APARICION_INEXISTENTE: (r) => r.pie.apariciones.push({ orden: 9, clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, claveConcepto: null }),
    PIE_APARICION_DUPLICADA: (r) => r.pie.apariciones.push({ ...r.pie.apariciones[0] }),
    PIE_APARICION_SIN_DECISION: (r) => r.pie.apariciones.splice(1, 1),
    PIE_CONCEPTO_INEXISTENTE: (r) => r.pie.conceptos.push({ claveConcepto: 'tributosGlobalesExtraidos:7', clasificacion: 'TRIBUTO', conceptoEstructural: null }),
    PIE_CONCEPTO_DUPLICADO: (r) => r.pie.conceptos.push({ ...r.pie.conceptos[0] }),
    PIE_CONCEPTO_SIN_DECISION: (r) => { r.pie.conceptos = []; r.pie.apariciones[3].clasificacion = 'INFORMACION_ADICIONAL'; r.pie.apariciones[3].claveConcepto = null },
    PIE_VINCULO_INVALIDO: (r) => { r.pie.apariciones[3].claveConcepto = 'ESTRUCTURAL:IVA_TOTAL' },
  }
  for (const [codigo, alterar] of Object.entries(casos)) {
    const respuesta = CASOS_INTEGRALES.precioMenosImpuestoInterno.respuesta()
    alterar(respuesta)
    const { resultado } = await solicitar('precioMenosImpuestoInterno', { respuesta })
    assert.equal(resultado.estado, 'NO_APLICABLE', codigo)
    assert.ok(codigos(resultado).includes(codigo), `${codigo}: ${codigos(resultado)}`)
    assert.equal(resultado.propuesta, null)
    assert.deepEqual(resultado.propuestasEconomicas, [])
  }
})

// ═════════════ 3. autoridad ═════════════
const reemplazarNumeros = (valor) => {
  if (typeof valor === 'string') return valor.replace(/\d/g, '7')
  if (Array.isArray(valor)) return valor.map(reemplazarNumeros)
  if (valor && typeof valor === 'object') return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, reemplazarNumeros(v)]))
  return valor
}

test('cambiar todos los importes que informa la IA no altera nada de lo que calcula SES', async () => {
  for (const nombre of Object.keys(CASOS_INTEGRALES)) {
    const base = (await solicitar(nombre)).resultado
    const respuesta = CASOS_INTEGRALES[nombre].respuesta()
    respuesta.controles = reemplazarNumeros(respuesta.controles)
    respuesta.controles.push({ descripcion: 'precio de costo final', valor: '99999.99' })
    const alterado = (await solicitar(nombre, { respuesta })).resultado
    assert.deepEqual(alterado, base, nombre)
  }
})

test('una fórmula distinta cambia el cálculo de SES y no pasa la verificación', async () => {
  const respuesta = CASOS_INTEGRALES.precioMenosImpuestoInterno.respuesta()
  respuesta.reglas.precioCosto.tokens = [{ tipo: 'COLUMNA', ordenColumna: 3, magnitud: 'UNITARIO_DOCUMENTAL' }]
  const { resultado } = await solicitar('precioMenosImpuestoInterno', { respuesta })
  assert.equal(precioSes(resultado, 1), '1200.000000')
  assert.equal(resultado.estado, 'PARCIAL')
  assert.ok(codigos(resultado).includes('AJUSTE_PRECISION_NO_EXPLICADO'))
})

test('una magnitud distinta de los tributos cambia el cálculo de SES y falla la conciliación', async () => {
  const respuesta = CASOS_INTEGRALES.combustibleTotalLinea.respuesta()
  respuesta.reglas.icl.magnitud = 'UNITARIO_DOCUMENTAL'
  const { resultado } = await solicitar('combustibleTotalLinea', { respuesta })
  assert.equal(propuestaDe(resultado, 1).resolucionEconomica.icl.valorUnitarioSesPropuesto, '300.000000')
  assert.equal(resultado.estado, 'PARCIAL')
  assert.ok(codigos(resultado).includes('TRIBUTOS_LINEA_EXCEDEN_TOTAL'))
})

test('una cantidad mal interpretada cambia la Cantidad SES y no concilia', async () => {
  const respuesta = CASOS_INTEGRALES.cantidadPorPresentacion.respuesta()
  respuesta.cantidad = { semantica: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null }
  respuesta.columnas[1].semantica = 'NO_APLICA'
  const { resultado } = await solicitar('cantidadPorPresentacion', { respuesta })
  assert.deepEqual(resultado.propuesta.lineas.map((l) => l.cantidadSes), ['1.000000', '2.000000'])
  assert.equal(resultado.estado, 'PARCIAL')
})

test('referencias obsoletas o inexistentes se rechazan', async () => {
  const casos = {
    COLUMNA_INEXISTENTE: (r) => r.columnas.push({ ordenColumna: 99, semantica: 'NO_APLICA' }),
    COLUMNA_SIN_DECISION: (r) => r.columnas.pop(),
    COLUMNA_DUPLICADA: (r) => r.columnas.push({ ...r.columnas[0] }),
    RENGLON_INEXISTENTE: (r) => r.renglones.push({ numeroLinea: 9, rol: 'ARTICULO', articuloAsociado: null }),
    RENGLON_SIN_DECISION: (r) => r.renglones.pop(),
    REGLA_COLUMNA_INEXISTENTE: (r) => { r.reglas.precioCosto.tokens[0].ordenColumna = 42 },
    CANTIDAD_COLUMNA_INCOHERENTE: (r) => { r.cantidad = { semantica: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: 1 } },
  }
  for (const [codigo, alterar] of Object.entries(casos)) {
    const respuesta = CASOS_INTEGRALES.precioMenosImpuestoInterno.respuesta()
    alterar(respuesta)
    const { resultado } = await solicitar('precioMenosImpuestoInterno', { respuesta })
    assert.equal(resultado.estado, 'NO_APLICABLE', codigo)
    assert.ok(codigos(resultado).includes(codigo), `${codigo}: ${codigos(resultado)}`)
  }
})

test('ninguna salida queda confirmada: todo es propuesta calculada por SES', async () => {
  for (const nombre of Object.keys(CASOS_INTEGRALES)) {
    const { resultado } = await solicitar(nombre)
    assert.equal(JSON.stringify(resultado).includes('CONFIRMADA'), false, nombre)
    for (const propuesta of resultado.propuestasEconomicas) {
      for (const destino of Object.values(propuesta.resolucionEconomica)) {
        assert.equal(destino.valorUnitarioSesConfirmado ?? destino.valorConfirmado ?? null, null)
      }
    }
  }
})

// ═════════════ 4. seguridad ═════════════
const mutaciones = (valor, ruta = []) => {
  const salida = []
  if (valor && typeof valor === 'object') {
    for (const [clave, hijo] of Object.entries(valor)) {
      for (const reemplazo of [null, undefined, 'x', 7, [], {}, true]) salida.push([[...ruta, clave], reemplazo])
      salida.push(...mutaciones(hijo, [...ruta, clave]))
    }
  }
  return salida
}
const aplicarMutacion = (base, rutaClave, reemplazo) => {
  const copia = structuredClone(base)
  let nodo = copia
  for (const clave of rutaClave.slice(0, -1)) nodo = nodo[clave]
  if (reemplazo === undefined) delete nodo[rutaClave.at(-1)]
  else nodo[rutaClave.at(-1)] = reemplazo
  return copia
}

test('ninguna respuesta malformada produce un error: siempre es un estado cerrado', async () => {
  const base = CASOS_INTEGRALES.descuentosAsociados.respuesta()
  const datos = await CASOS_INTEGRALES.descuentosAsociados.documento()
  const respuestas = [null, undefined, 'texto', 42, [], {}, ...mutaciones(base).map(([ruta, valor]) => aplicarMutacion(base, ruta, valor))]
  for (const respuesta of respuestas) {
    const { resultado } = await solicitar('descuentosAsociados', {
      documento: datos, respuesta, servicio: { cargarTiposIva: async () => [] },
    })
    assert.ok(['APLICABLE_INTEGRAL', 'PARCIAL', 'NO_APLICABLE'].includes(resultado.estado))
    if (resultado.estado === 'NO_APLICABLE') assert.equal(resultado.propuesta, null)
  }
  const { resultado } = await solicitar('descuentosAsociados', { respuesta: { ...base, extra: 1 } })
  assert.deepEqual(codigos(resultado), ['RESPUESTA_IA_INVALIDA'])
  assert.match(resultado.bloqueos[0].mensaje, /\$\.extra: campo no permitido/)
})

test('errores del proveedor usan los códigos públicos, liberan el cupo y no reintentan', async () => {
  const casos = [
    [new InterpretacionContextualError('OPENAI_TIMEOUT', CLAVE_SECRETA, 504), 'IA_TIEMPO_AGOTADO'],
    [new InterpretacionContextualError('OPENAI_ERROR', CLAVE_SECRETA, 502), 'IA_NO_DISPONIBLE'],
    [new InterpretacionContextualError('OPENAI_INVALID_JSON', 'x'), 'IA_NO_DISPONIBLE'],
    [new Error(CLAVE_SECRETA), 'IA_NO_DISPONIBLE'],
  ]
  for (const [error, codigoPublico] of casos) {
    const guardaIA = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 1 })
    const registros = []
    const caso = CASOS_INTEGRALES.precioMenosImpuestoInterno
    const db = crearDb({ datos: await caso.documento(), maestros: caso.maestros, mapeosTributarios: caso.mapeosTributarios })
    const { servicio, consultas } = crearServicio({ error, guardaIA, registros })
    await assert.rejects(servicio.sugerirInterpretacionIntegral({
      db, id: ID_DOC, payload: { proveedorId: 7, articulos: caso.articulos }, empresaId: EMPRESA, usuarioId: 'u-1',
    }), (e) => e.code === codigoPublico && !e.message.includes(CLAVE_SECRETA))
    assert.equal(consultas.length, 1, 'sin reintentos')
    assert.equal(guardaIA.activas(), 0, 'el cupo se libera')
    assert.deepEqual(db.escrituras, [])
    assert.equal(JSON.stringify(registros).includes(CLAVE_SECRETA), false)
  }
})

test('los registros de operación no contienen evidencia, instrucciones, respuesta ni secretos', async () => {
  const { registros, resultado } = await solicitar('descuentosAsociados')
  assert.equal(resultado.estado, 'APLICABLE_INTEGRAL')
  assert.equal(registros.length, 1)
  const texto = JSON.stringify(registros)
  for (const prohibido of ['Producto D1', 'Bonificación', 'DESCUENTO_COMERCIAL', 'TOTAL_LINEA', 'Interpretá', CLAVE_SECRETA, '7376.34']) {
    assert.equal(texto.includes(prohibido), false, prohibido)
  }
})

test('dos análisis simultáneos del mismo documento no se ejecutan: la guarda es la de 5B', async () => {
  let liberar
  const bloqueo = new Promise((resolver) => { liberar = resolver })
  const guardaIA = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 5 })
  const caso = CASOS_INTEGRALES.precioMenosImpuestoInterno
  let iniciada
  const enCurso = new Promise((resolver) => { iniciada = resolver })
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIAIntegral: () => true, registrarIA: () => {}, guardaIA,
    interpretacionIntegral: { consultarIA: async () => { iniciada(); await bloqueo; return { respuesta: caso.respuesta(), metadatos: METADATOS } } },
  })
  const pedir = async (usuarioId) => servicio.sugerirInterpretacionIntegral({
    db: crearDb({ datos: await caso.documento(), maestros: caso.maestros, mapeosTributarios: caso.mapeosTributarios }),
    id: ID_DOC, payload: { proveedorId: 7, articulos: caso.articulos }, empresaId: EMPRESA, usuarioId,
  })
  const primera = pedir('u-1')
  await enCurso
  await assert.rejects(pedir('u-2'), (e) => e.code === 'IA_ANALISIS_EN_CURSO')
  liberar()
  assert.equal((await primera).estado, 'APLICABLE_INTEGRAL')
  assert.equal(guardaIA.activas(), 0)
})

// ═════════════ 5. frontera con OpenAI (cliente simulado) ═════════════
const crearCliente = ({ resultado, error = null }) => {
  const llamadas = { create: [], cerrar: 0, construccion: [] }
  return {
    llamadas,
    crearCliente: (opciones) => {
      llamadas.construccion.push(opciones)
      return {
        responses: { create: async (parametros) => { llamadas.create.push(parametros); if (error) throw error; return resultado } },
        cerrar: async () => { llamadas.cerrar += 1 },
      }
    },
  }
}
const configPrueba = () => ({ ...obtenerOpenAIIntegralConfig(), apiKey: CLAVE_SECRETA })

test('una única inferencia con la configuración integral (Astra, xhigh, 60000), esquema estricto y sin almacenamiento', async () => {
  const caso = CASOS_INTEGRALES.precioMenosImpuestoInterno
  const { llamadas, crearCliente: fabrica } = crearCliente({
    resultado: { status: 'completed', model: 'gpt-6-astra', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(caso.respuesta()) }] }] },
  })
  const servicio = crearServicioInterpretacionIntegral({ obtenerConfig: configPrueba, crearCliente: fabrica })
  const { respuesta } = await servicio.consultarIA({ datos: await caso.documento() })
  assert.deepEqual(respuesta, caso.respuesta())
  assert.equal(llamadas.create.length, 1)
  const [parametros] = llamadas.create
  assert.equal(parametros.store, false)
  assert.equal(parametros.model, 'gpt-6-astra')
  assert.deepEqual(parametros.reasoning, { effort: 'xhigh' })
  assert.equal(parametros.max_output_tokens, 60000)
  assert.equal(parametros.instructions, INSTRUCCIONES_INTEGRALES)
  assert.deepEqual(parametros.text.format, { type: 'json_schema', name: NOMBRE_SCHEMA_INTEGRAL, strict: true, schema: ESQUEMA_RESPUESTA_INTEGRAL })
  assert.deepEqual(llamadas.construccion, [{ apiKey: CLAVE_SECRETA, timeoutMs: 900000, transporteTimeoutMs: 960000 }])
  assert.equal(llamadas.cerrar, 1)
})

test('el esquema estricto no admite propiedades adicionales en ningún nivel', () => {
  const recorrer = (nodo) => {
    if (nodo?.type === 'object') {
      assert.equal(nodo.additionalProperties, false)
      assert.deepEqual([...nodo.required].sort(), Object.keys(nodo.properties).sort())
      Object.values(nodo.properties).forEach(recorrer)
    }
    if (nodo?.type === 'array') recorrer(nodo.items)
    for (const variante of nodo?.anyOf ?? []) recorrer(variante)
  }
  recorrer(ESQUEMA_RESPUESTA_INTEGRAL)
})

test('el JSON Schema acepta las respuestas válidas y rechaza las combinaciones que SES prohíbe', () => {
  const validar = new Ajv({ allErrors: true, strict: false }).compile(ESQUEMA_RESPUESTA_INTEGRAL)
  for (const [nombre, caso] of Object.entries(CASOS_INTEGRALES)) {
    assert.equal(validar(caso.respuesta()), true, `${nombre}: ${JSON.stringify(validar.errors)}`)
  }

  const base = CASOS_INTEGRALES.precioMenosImpuestoInterno.respuesta()
  const invalidas = [
    { ...base, reglas: { ...base.reglas, precioCosto: { estado: 'NO_DETERMINABLE', tokens: base.reglas.precioCosto.tokens } } },
    { ...base, reglas: { ...base.reglas, precioCosto: { estado: 'PROPUESTA', tokens: [] } } },
    { ...base, reglas: { ...base.reglas, impInterno: { estado: 'MAESTRO_SES', ordenColumna: 6, magnitud: 'TOTAL_LINEA' } } },
    { ...base, pie: { ...base.pie, conceptos: [{ ...base.pie.conceptos[0], clasificacion: 'ESTRUCTURAL', conceptoEstructural: null }] } },
    { ...base, pie: { ...base.pie, apariciones: [{ ...base.pie.apariciones[0], clasificacion: 'PENDIENTE' }] } },
    { ...base, pie: { ...base.pie, conceptos: [{ ...base.pie.conceptos[0], claveConcepto: '' }] } },
    { ...base, pie: { ...base.pie, apariciones: [{ ...base.pie.apariciones[0], claveConcepto: '' }] } },
    { ...base, columnas: [{ ...base.columnas[0], ordenColumna: 0 }, ...base.columnas.slice(1)] },
    { ...base, renglones: [{ ...base.renglones[0], articuloAsociado: 0 }, ...base.renglones.slice(1)] },
  ]
  for (const [indice, respuesta] of invalidas.entries()) {
    assert.equal(validar(respuesta), false, `combinación inválida ${indice + 1}`)
  }
})

test('el diagnóstico del contrato informa sólo ruta y regla, sin copiar valores de la IA', () => {
  const respuesta = CASOS_INTEGRALES.precioMenosImpuestoInterno.respuesta()
  const secreto = 'descripcion-documental-que-no-debe-filtrarse'
  respuesta.controles[0] = { descripcion: secreto, valor: { contenido: secreto } }
  respuesta.renglones[0].articuloAsociado = Number.MAX_SAFE_INTEGER + 1

  const problemas = diagnosticarRespuestaIntegral(respuesta)
  const serializado = JSON.stringify(problemas)
  assert.equal(respuestaIntegralValida(respuesta), false)
  assert.ok(problemas.some((item) => item.ruta === '$.renglones[0].articuloAsociado'))
  assert.ok(problemas.some((item) => item.ruta === '$.controles[0].valor'))
  assert.equal(serializado.includes(secreto), false)
  assert.deepEqual(Object.keys(problemas[0]).sort(), ['regla', 'ruta'])
})

test('los errores del cliente se traducen sin credenciales, sin reintentos y cerrando el transporte', async () => {
  for (const [fallo, codigo] of [
    [{ status: 401, message: CLAVE_SECRETA }, 'OPENAI_AUTH_ERROR'],
    [{ status: 429, message: CLAVE_SECRETA }, 'OPENAI_RATE_LIMIT'],
    [Object.assign(new Error(CLAVE_SECRETA), { name: 'APIConnectionTimeoutError' }), 'OPENAI_TIMEOUT'],
    [Object.assign(new Error(CLAVE_SECRETA), { status: 500 }), 'OPENAI_ERROR'],
  ]) {
    const { llamadas, crearCliente: fabrica } = crearCliente({ error: fallo })
    const servicio = crearServicioInterpretacionIntegral({ obtenerConfig: configPrueba, crearCliente: fabrica })
    await assert.rejects(servicio.consultarIA({ datos: await CASOS_INTEGRALES.descuentosAsociados.documento() }),
      (e) => e.code === codigo && !e.message.includes(CLAVE_SECRETA) && e.cause === undefined)
    assert.equal(llamadas.create.length, 1)
    assert.equal(llamadas.cerrar, 1)
  }
})

test('la evidencia sólo contiene lo impreso: sin proveedor, IDs, semánticas OCR ni decisiones previas', async () => {
  const datos = await CASOS_INTEGRALES.descuentosAsociados.documento()
  // Decisiones humanas previas y reglas aprendidas que no deben llegar a la IA.
  datos.resolucionesPieFactura = [{ claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null }]
  datos.interpretacionEconomicaConfirmada = { version: 2, reglas: { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [] } } }
  datos.lineas[0].resolucionArticulo = { ...datos.lineas[0].resolucionArticulo, estado: 'RESUELTO', articuloId: 105 }
  datos.lineas[0].resolucionEconomica = { precioCosto: { valorUnitarioSesConfirmado: '1051.130000' } }
  const base = documentoBaseInterpretacionIntegral(datos, new Map())
  const evidencia = construirEvidenciaIntegral(base)
  const texto = JSON.stringify(evidencia)
  for (const prohibido of [datos.proveedorExtraido.razonSocial, datos.proveedorExtraido.cuit, '1051.13', '"semantica"', 'resolucion',
    'Confirmada', 'articuloId', 'proveedor', 'fundamento', 'clasificacionSemantica', 'tributoSesId']) {
    assert.equal(texto.includes(prohibido), false, prohibido)
  }
  assert.deepEqual(evidencia.evidenciaDocumental.renglones.map((r) => r.numeroLinea), [1, 2, 3, 4])
  assert.deepEqual(evidencia.evidenciaDocumental.columnas.map((c) => c.ordenColumna), [1, 2, 3, 4])
  // El documento base tampoco conserva esas decisiones para la proyección.
  assert.equal(Object.hasOwn(base, 'resolucionesPieFactura'), false)
  assert.equal(base.lineas[0].resolucionArticulo.articuloId, null)
  assert.equal(Object.hasOwn(base.lineas[0], 'resolucionEconomica'), false)
})

// ═════════════ 6. estados ═════════════
test('requiereOperador o una respuesta parcial de la IA nunca son aplicables integralmente', async () => {
  for (const [campo, valor, codigo] of [['requiereOperador', true, 'IA_REQUIERE_OPERADOR'], ['estado', 'PARCIAL', 'IA_RESPUESTA_PARCIAL']]) {
    const respuesta = CASOS_INTEGRALES.descuentosAsociados.respuesta()
    respuesta[campo] = valor
    const { resultado } = await solicitar('descuentosAsociados', { respuesta })
    assert.equal(resultado.estado, 'PARCIAL')
    assert.equal(resultado.aplicable, false)
    assert.equal(resultado.requiereOperador, true)
    assert.ok(codigos(resultado).includes(codigo))
  }
})

test('una IA que no puede inferir o una salida incoherente son NO_APLICABLE sin contratos', async () => {
  const noInfiere = CASOS_INTEGRALES.descuentosAsociados.respuesta()
  noInfiere.estado = 'NO_SE_PUEDE_INFERIR'
  const incoherente = CASOS_INTEGRALES.descuentosAsociados.respuesta()
  incoherente.renglones[1] = { numeroLinea: 2, rol: 'DESCUENTO_COMERCIAL', articuloAsociado: 4 }
  for (const [respuesta, codigo] of [[noInfiere, 'IA_NO_PUDO_INFERIR'], [incoherente, 'ASOCIACION_INVALIDA']]) {
    const { resultado } = await solicitar('descuentosAsociados', { respuesta })
    assert.equal(resultado.estado, 'NO_APLICABLE')
    assert.deepEqual([resultado.propuesta, resultado.interpretacionPieObservado, resultado.conciliacionEconomica], [null, null, null])
    assert.deepEqual(resultado.propuestasEconomicas, [])
    assert.ok(codigos(resultado).includes(codigo))
  }
})

test('cualquier obligación faltante deja la propuesta PARCIAL con su ámbito', async () => {
  const sinArticulo = await solicitar('cantidadPorPresentacion', { articulos: [CASOS_INTEGRALES.cantidadPorPresentacion.articulos[0]] })
  const cantidad = CASOS_INTEGRALES.cantidadPorPresentacion.respuesta()
  cantidad.cantidad = { semantica: 'NO_DETERMINABLE', ordenColumnaUnidadesPorPresentacion: null }
  const sinCantidad = await solicitar('cantidadPorPresentacion', { respuesta: cantidad })
  const precio = CASOS_INTEGRALES.combustibleTotalLinea.respuesta()
  precio.reglas.precioCosto = { estado: 'NO_DETERMINABLE', tokens: [] }
  const sinPrecio = await solicitar('combustibleTotalLinea', { respuesta: precio })
  // Un descuento que la IA deja como concepto independiente vuelve a ser una obligación propia.
  const descuento = CASOS_INTEGRALES.descuentosAsociados.respuesta()
  descuento.renglones[3] = { numeroLinea: 4, rol: 'CONCEPTO', articuloAsociado: null }
  const sinAsociar = await solicitar('descuentosAsociados', { respuesta: descuento, servicio: { cargarTiposIva: async () => [] } })
  for (const [{ resultado }, ambito, codigo] of [
    [sinArticulo, 'LINEAS', 'ARTICULO_SIN_CORRESPONDENCIA_LOCAL'],
    [sinCantidad, 'CANTIDAD', 'CANTIDAD_NO_DETERMINADA'],
    [sinPrecio, 'REGLAS', 'PRECIO_COSTO_NO_DETERMINADO'],
    [sinAsociar, 'ECONOMIA', 'EVALUACION_SES_NO_RESUELTA'],
  ]) {
    assert.equal(resultado.estado, 'PARCIAL', codigo)
    assert.ok(resultado.obligacionesPendientes.some((p) => p.ambito === ambito && p.codigo === codigo), `${codigo}: ${codigos(resultado)}`)
    assert.equal(resultado.aplicable, false)
  }
})

test('las precondiciones se verifican antes de consultar a la IA', async () => {
  const caso = CASOS_INTEGRALES.precioMenosImpuestoInterno
  // IA deshabilitada: ni base ni proveedor.
  const db = crearDb({ datos: await caso.documento() })
  db.compras_documentos.findUnique = async () => assert.fail('no debía leer el documento')
  const deshabilitado = crearServicio({ respuesta: caso.respuesta(), habilitada: false })
  await assert.rejects(deshabilitado.servicio.sugerirInterpretacionIntegral({
    db, id: ID_DOC, payload: { proveedorId: 7, articulos: [] }, empresaId: EMPRESA,
  }), (e) => e.code === 'IA_NO_HABILITADA')
  assert.equal(deshabilitado.consultas.length, 0)

  const pedir = async (payload, datos) => {
    const { servicio, consultas } = crearServicio({ respuesta: caso.respuesta() })
    const resultado = await servicio.sugerirInterpretacionIntegral({
      db: crearDb({ datos: datos ?? await caso.documento(), maestros: caso.maestros }), id: ID_DOC, payload, empresaId: EMPRESA,
    }).catch((error) => error)
    return { resultado, consultas }
  }
  for (const payload of [
    null, {}, { proveedorId: 7 }, { proveedorId: 7, articulos: [{ numeroLinea: 1 }] },
    { proveedorId: 7, articulos: [{ ...caso.articulos[0], packVenta: '1' }] },
    { proveedorId: 7, articulos: [{ ...caso.articulos[0], numeroLinea: 5 }] },
    { proveedorId: 7, articulos: caso.articulos, reglasEconomicas: {} },
  ]) {
    const { resultado, consultas } = await pedir(payload)
    assert.equal(resultado.status, 400, JSON.stringify(payload))
    assert.equal(consultas.length, 0)
  }
  const sinVerificar = await caso.documento()
  sinVerificar.verificacionDocumental = { confirmada: false }
  const noVerificado = await pedir({ proveedorId: 7, articulos: caso.articulos }, sinVerificar)
  assert.equal(noVerificado.resultado.status, 409)
  const sinCeldas = await caso.documento()
  for (const linea of sinCeldas.lineas) delete linea.extraido.valoresColumnasDetalleObservados
  sinCeldas.estructuraColumnasDetalle = []
  const sinEvidencia = await pedir({ proveedorId: 7, articulos: caso.articulos }, sinCeldas)
  assert.equal(sinEvidencia.consultas.length, 0)
  const proveedorInactivo = await pedir({ proveedorId: 8, articulos: caso.articulos })
  assert.equal(proveedorInactivo.resultado.status, 404)
  assert.equal(proveedorInactivo.consultas.length, 0)
})

// ═════════════ 7. arquitectura ═════════════
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const BACKEND_SRC = path.join(RAIZ, 'backend', 'src')
const clausura = async (entrada) => {
  const visitados = new Map()
  const pendientes = [entrada]
  while (pendientes.length > 0) {
    const archivo = pendientes.pop()
    if (visitados.has(archivo)) continue
    const fuente = await readFile(archivo, 'utf8')
    visitados.set(archivo, fuente)
    for (const m of fuente.matchAll(/(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]+)['"]/g)) {
      pendientes.push(path.resolve(path.dirname(archivo), m[1]))
    }
  }
  return visitados
}
const MODULOS_INTEGRALES = ['interpretacionIntegralFacturaService', 'verificacionInterpretacionIntegralService', 'propuestaIntegral']

test('el registro, el evaluador y el adaptador siguen sin alcanzar la interpretación integral', async () => {
  for (const entrada of [
    'controllers/comprobantes.controller.js', 'services/calculoComprobanteComprasService.js',
    'services/evaluadorEconomicoDocumentoComprasService.js', 'utils/evaluadorCantidadDocumentoCompras.js',
    'services/resolucionEconomicaRevisionDocumentoComprasService.js',
  ]) {
    for (const archivo of (await clausura(path.join(BACKEND_SRC, entrada))).keys()) {
      assert.equal(MODULOS_INTEGRALES.some((m) => archivo.includes(m)), false, `${entrada} → ${archivo}`)
    }
  }
  const adaptador = await readFile(path.join(RAIZ, 'frontend', 'src', 'services', 'adaptadorDocumentoComprobante.js'), 'utf8')
  assert.doesNotMatch(adaptador, /integral/i)
})

test('la verificación integral es local: no alcanza el SDK ni el cliente de OpenAI', async () => {
  for (const entrada of ['services/verificacionInterpretacionIntegralService.js', 'domain/interpretacionFactura/propuestaIntegral.js']) {
    for (const [archivo, fuente] of await clausura(path.join(BACKEND_SRC, entrada))) {
      assert.doesNotMatch(archivo, /clienteOpenAIContextual|interpretacionIntegralFacturaService|openai/i, archivo)
      assert.doesNotMatch(fuente, /from\s+['"]openai['"]/, archivo)
    }
  }
})

test('el código nuevo no contiene nombres de proveedores ni reglas por proveedor', async () => {
  for (const archivo of [
    'services/interpretacionIntegralFacturaService.js', 'services/verificacionInterpretacionIntegralService.js',
    'domain/interpretacionFactura/propuestaIntegral.js',
  ]) {
    const fuente = await readFile(path.join(BACKEND_SRC, archivo), 'utf8')
    assert.doesNotMatch(fuente, /baidist|maxiconsumo|trafigura|globalterra|global terra|nanni|lincoln|puma|cuit|razonSocial/i, archivo)
  }
})

test('el controlador delega en el servicio con empresa, usuario y payload, y propaga errores', async () => {
  let recibido = null
  const controller = crearDocumentosComprasController({
    revisionService: { sugerirInterpretacionIntegral: async (args) => { recibido = args; return { estado: 'PARCIAL' } } },
  })
  const req = {
    prismaEmpresa: 'db', params: { id: ID_DOC }, body: { proveedorId: 7, articulos: [] },
    contextoEmpresa: { empresaId: EMPRESA, windevApiUrl: 'http://windev.local' }, auth: { usuarioId: 'u-1' },
  }
  let json = null
  await controller.sugerirInterpretacionIntegral(req, { json: (cuerpo) => { json = cuerpo } }, assert.fail)
  assert.deepEqual(recibido, {
    db: 'db', id: ID_DOC, empresaId: EMPRESA, usuarioId: 'u-1', payload: req.body, windevApiUrl: 'http://windev.local',
  })
  assert.deepEqual(json, { ok: true, estado: 'PARCIAL' })
  const error = new Error('x')
  const fallida = crearDocumentosComprasController({ revisionService: { sugerirInterpretacionIntegral: async () => { throw error } } })
  let propagado = null
  await fallida.sugerirInterpretacionIntegral(req, { json: assert.fail }, (e) => { propagado = e })
  assert.equal(propagado, error)
})

test('el endpoint integral es nuevo y el de descuentos sigue registrado sin cambios', async () => {
  const rutas = await readFile(path.join(BACKEND_SRC, 'routes', 'documentosCompras.routes.js'), 'utf8')
  assert.match(rutas, /router\.post\('\/:id\/sugerir-interpretacion-economica', sugerirInterpretacionEconomica\)/)
  assert.match(rutas, /router\.post\('\/:id\/sugerir-interpretacion-integral', sugerirInterpretacionIntegral\)/)
})

// ═════════════ Microcierre 1.1 — autoridad de roles ═════════════
const documentoConLineaComoConcepto = async (nombre, numeroLinea) => {
  const datos = await CASOS_INTEGRALES[nombre].documento()
  const linea = datos.lineas.find((l) => l.numeroLinea === numeroLinea)
  linea.tipoLinea = 'CONCEPTO'
  linea.resolucionArticulo = { ...linea.resolucionArticulo, estado: 'NO_APLICA' }
  return datos
}

test('la evidencia no presenta la clasificación OCR de los renglones como autoridad', async () => {
  const datos = await CASOS_INTEGRALES.descuentosAsociados.documento()
  const { evidenciaDocumental } = construirEvidenciaIntegral(documentoBaseInterpretacionIntegral(datos, new Map()))
  for (const renglon of evidenciaDocumental.renglones) {
    assert.deepEqual(Object.keys(renglon).sort(), ['cantidadImpresa', 'celdas', 'descripcionImpresa', 'numeroLinea', 'unidadImpresa'])
  }
  const texto = JSON.stringify(evidenciaDocumental)
  for (const prohibido of ['tipoRenglon', 'tipoLinea', '"ARTICULO"', '"CONCEPTO"', 'sugerenciaOCR']) {
    assert.equal(texto.includes(prohibido), false, prohibido)
  }
  assert.match(INSTRUCCIONES_INTEGRALES, /no trae una clasificación previa de los renglones/)
})

test('OCR ARTICULO, IA CONCEPTO: la copia lo trata como concepto y el documento original no cambia', async () => {
  const datos = await CASOS_INTEGRALES.cantidadPorPresentacion.documento()
  const original = structuredClone(datos)
  const respuesta = CASOS_INTEGRALES.cantidadPorPresentacion.respuesta()
  respuesta.renglones[1].rol = 'CONCEPTO'
  const { resultado } = await solicitar('cantidadPorPresentacion', { documento: datos, respuesta })
  assert.deepEqual(datos, original, 'el documento persistido no se modifica')
  const { huellaEvidencia, ...clasificada } = resultado.clasificacionRenglones.find((r) => r.numeroLinea === 2)
  assert.match(huellaEvidencia, /^[0-9a-f]{64}$/)
  assert.deepEqual(clasificada,
    { numeroLinea: 2, rol: 'CONCEPTO', tipoLinea: 'CONCEPTO', tipoLineaDocumental: 'ARTICULO', articuloAsociado: null })
  assert.deepEqual(resultado.propuesta.lineas.map((l) => l.numeroLinea), [1], 'sin cantidad ni presentación de artículo')
  assert.deepEqual(resultado.propuestasEconomicas.map((p) => p.numeroLinea), [1], 'sin economía de artículo')
  assert.ok(resultado.advertencias.some((a) => a.codigo === 'CLASIFICACION_RENGLON_CORREGIDA' && a.renglones[0] === 2))
  assert.ok(resultado.advertencias.some((a) => a.codigo === 'ARTICULO_LOCAL_IGNORADO' && a.renglones[0] === 2),
    'el artículo local de esa línea se ignora sin contaminar la economía')

  // Directamente sobre la proyección: la copia quedó sin resoluciones de artículo.
  const base = documentoBaseInterpretacionIntegral(datos, new Map())
  const proyeccion = proyectarInterpretacionIntegral({ datos: base, respuesta, articulos: new Map() })
  const linea = proyeccion.datosProyectados.lineas.find((l) => l.numeroLinea === 2)
  assert.equal(linea.tipoLinea, 'CONCEPTO')
  assert.equal(linea.resolucionArticulo.estado, 'NO_APLICA')
  for (const clave of ['resolucionCantidad', 'resolucionPresentacion', 'resolucionEconomica', 'actualizacionArticuloProveedor']) {
    assert.equal(Object.hasOwn(linea, clave), false, clave)
  }
  assert.equal(base.lineas[1].tipoLinea, 'ARTICULO', 'la proyección no muta su entrada')
})

test('OCR CONCEPTO, IA ARTICULO con artículo local: SES lo evalúa como artículo', async () => {
  const datos = await documentoConLineaComoConcepto('precioMenosImpuestoInterno', 1)
  const { resultado } = await solicitar('precioMenosImpuestoInterno', { documento: datos })
  assert.equal(resultado.estado, 'APLICABLE_INTEGRAL', JSON.stringify(resultado.bloqueos))
  assert.equal(precioSes(resultado, 1), '1000.000000')
  const { huellaEvidencia, ...clasificada } = resultado.clasificacionRenglones[0]
  assert.match(huellaEvidencia, /^[0-9a-f]{64}$/)
  assert.deepEqual(clasificada,
    { numeroLinea: 1, rol: 'ARTICULO', tipoLinea: 'ARTICULO', tipoLineaDocumental: 'CONCEPTO', articuloAsociado: null })
  assert.ok(resultado.advertencias.some((a) => a.codigo === 'CLASIFICACION_RENGLON_CORREGIDA'))
})

test('OCR CONCEPTO, IA ARTICULO sin artículo local: PARCIAL, sin artículo ni valor inventados', async () => {
  const datos = await documentoConLineaComoConcepto('precioMenosImpuestoInterno', 1)
  const { resultado } = await solicitar('precioMenosImpuestoInterno', { documento: datos, articulos: [] })
  assert.equal(resultado.estado, 'PARCIAL')
  assert.ok(resultado.obligacionesPendientes.some((p) => p.ambito === 'LINEAS'
    && p.codigo === 'ARTICULO_SIN_CORRESPONDENCIA_LOCAL' && p.renglones[0] === 1))
  assert.deepEqual(resultado.propuestasEconomicas, [])
  assert.deepEqual(resultado.propuesta.lineas, [])
  assert.equal(JSON.stringify(resultado).includes('articuloId'), false)
})

test('un descuento asociado a un renglón que la IA no clasificó como ARTICULO se rechaza', async () => {
  const respuesta = CASOS_INTEGRALES.descuentosAsociados.respuesta()
  respuesta.renglones[0].rol = 'CONCEPTO'
  const { resultado } = await solicitar('descuentosAsociados', { respuesta })
  assert.equal(resultado.estado, 'NO_APLICABLE')
  assert.ok(codigos(resultado).includes('ASOCIACION_INVALIDA'))
  // Un renglón no negativo tampoco puede ser descuento, aunque la IA lo diga.
  const positivo = CASOS_INTEGRALES.descuentosAsociados.respuesta()
  positivo.renglones[2] = { numeroLinea: 3, rol: 'DESCUENTO_COMERCIAL', articuloAsociado: 1 }
  positivo.renglones[3].articuloAsociado = 1
  const segundo = (await solicitar('descuentosAsociados', { respuesta: positivo })).resultado
  assert.equal(segundo.estado, 'NO_APLICABLE')
  assert.ok(codigos(segundo).includes('DESCUENTO_NO_NEGATIVO'))
})

// ═════════════ Microcierre 1.1 — tributoLogico no clasifica ═════════════
test('un concepto que la IA declara INFORMACION_ADICIONAL no consulta el mapping ni aporta importe', async () => {
  const respuesta = CASOS_INTEGRALES.precioMenosImpuestoInterno.respuesta()
  respuesta.pie.conceptos[0].clasificacion = 'INFORMACION_ADICIONAL'
  respuesta.pie.apariciones[3] = { orden: 4, clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, claveConcepto: 'tributosGlobalesExtraidos:0' }
  const { resultado, db } = await solicitar('precioMenosImpuestoInterno', { respuesta })
  assert.deepEqual(db.lecturas, [], 'aunque exista un mapping para esa etiqueta, no se consulta')
  assert.equal(resultado.propuesta.resolucionesPie.find((r) => r.claveConcepto === 'tributosGlobalesExtraidos:0').tipoResolucion, 'INFORMACION_ADICIONAL')
  assert.equal(resultado.propuesta.resolucionesPie.some((r) => r.tipoResolucion === 'TRIBUTO_SES'), false)
  assert.equal(resultado.propuesta.pieObservado.some((c) => c.tributoLogico !== null), false)
  assert.equal(resultado.conciliacionEconomica.conceptosGlobalesExcluidosDeLineas, '0.000000')
})

test('un concepto que la IA declara ESTRUCTURAL no consulta el mapping tributario', async () => {
  const respuesta = CASOS_INTEGRALES.precioMenosImpuestoInterno.respuesta()
  respuesta.pie.conceptos[0] = { claveConcepto: 'tributosGlobalesExtraidos:0', clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_NO_GRAVADO' }
  respuesta.pie.apariciones[3] = { orden: 4, clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, claveConcepto: null }
  const { resultado, db } = await solicitar('precioMenosImpuestoInterno', { respuesta })
  assert.deepEqual(db.lecturas, [])
  assert.deepEqual(resultado.propuesta.resolucionesPie.find((r) => r.claveConcepto === 'tributosGlobalesExtraidos:0'), {
    claveConcepto: 'tributosGlobalesExtraidos:0', conceptoEstructural: 'NETO_NO_GRAVADO', tipoResolucion: 'ESTRUCTURAL', tributoSesId: null,
  })
})

test('la misma etiqueta recibe clasificaciones distintas según la decisión de la IA', async () => {
  const datos = await CASOS_INTEGRALES.precioMenosImpuestoInterno.documento()
  // El segundo importe es información adicional: no suma, así que el total impreso no lo incluye
  // (los tributos del pie resueltos deben explicar el residuo del total).
  datos.tributosGlobalesExtraidos.push({ codigoObservado: 'PERC IIBB', descripcionObservada: null, baseImponible: null, alicuota: null, importe: '50.00' })
  datos.conceptosPieObservados.push({ orden: 6, etiquetaObservada: 'PERC IIBB', valorObservado: '50.00', valorDecimal: '50.00', semantica: null })
  const respuesta = CASOS_INTEGRALES.precioMenosImpuestoInterno.respuesta()
  respuesta.pie.conceptos.push({ claveConcepto: 'tributosGlobalesExtraidos:1', clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null })
  respuesta.pie.apariciones.push({ orden: 6, clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, claveConcepto: 'tributosGlobalesExtraidos:1' })
  const { resultado, db } = await solicitar('precioMenosImpuestoInterno', { documento: datos, respuesta })
  assert.equal(resultado.estado, 'APLICABLE_INTEGRAL', JSON.stringify(resultado.bloqueos))
  assert.deepEqual(db.lecturas, ['C_PERC_IIBB'], 'una sola consulta, por la decisión TRIBUTO')
  const porClave = new Map(resultado.propuesta.resolucionesPie.map((r) => [r.claveConcepto, r.tipoResolucion]))
  assert.equal(porClave.get('tributosGlobalesExtraidos:0'), 'TRIBUTO_SES')
  assert.equal(porClave.get('tributosGlobalesExtraidos:1'), 'INFORMACION_ADICIONAL')
})

test('ningún texto de etiqueta activa una clasificación: sólo la decisión TRIBUTO pide una clave', async () => {
  const datos = await CASOS_INTEGRALES.precioMenosImpuestoInterno.documento()
  datos.tributosGlobalesExtraidos = ['PERCEPCION IIBB', 'IMP INTERNOS', 'IVA 21%', 'SUBTOTAL'].map((codigoObservado, i) => ({
    codigoObservado, descripcionObservada: null, baseImponible: null, alicuota: null, importe: `${i + 1}.00`,
  }))
  const decisiones = (clasificaciones) => ({
    pie: {
      apariciones: [],
      conceptos: clasificaciones.map((clasificacion, i) => ({
        claveConcepto: `tributosGlobalesExtraidos:${i}`, clasificacion,
        conceptoEstructural: clasificacion === 'ESTRUCTURAL' ? 'NETO_NO_GRAVADO' : null,
      })),
    },
  })
  assert.deepEqual(tributosLogicosClasificadosComoTributo({
    datos, respuesta: decisiones(['INFORMACION_ADICIONAL', 'PENDIENTE', 'ESTRUCTURAL', 'INFORMACION_ADICIONAL']),
  }), [])
  // Una etiqueta que no "parece" tributo se consulta igual si la IA la clasificó como TRIBUTO.
  assert.deepEqual(tributosLogicosClasificadosComoTributo({
    datos, respuesta: decisiones(['INFORMACION_ADICIONAL', 'INFORMACION_ADICIONAL', 'INFORMACION_ADICIONAL', 'TRIBUTO']),
  }), ['C_SUBTOTAL'])
})

// ═════════════ Microcierre 1.1 — configuración ═════════════
const clasesFalsas = () => {
  const registro = { openai: [], agent: [] }
  class OpenAIFalso {
    constructor(opciones) { registro.openai.push(opciones); this.responses = {} }
  }
  class AgentFalso {
    constructor(opciones) { registro.agent.push(opciones) }

    async close() {}
  }
  return { registro, OpenAIClass: OpenAIFalso, AgentClass: AgentFalso }
}

test('configuración integral: Astra, xhigh, 60000 tokens, 900 s de SDK y transporte explícito', () => {
  const config = obtenerOpenAIIntegralConfig()
  assert.deepEqual({ ...config, apiKey: null }, {
    apiKey: null, model: 'gpt-6-astra', reasoningEffort: 'xhigh', maxOutputTokens: 60000,
    timeoutMs: 900000, transporteTimeoutMs: 960000,
  })
  const { registro, OpenAIClass, AgentClass } = clasesFalsas()
  crearClienteOpenAIContextual({
    apiKey: CLAVE_SECRETA, timeoutMs: config.timeoutMs, transporteTimeoutMs: config.transporteTimeoutMs, OpenAIClass, AgentClass,
  })
  assert.equal(registro.openai[0].maxRetries, 0)
  assert.equal(registro.openai[0].timeout, 900000)
  assert.ok(registro.agent[0].headersTimeout >= 900000)
  assert.ok(registro.agent[0].bodyTimeout >= 900000)
  assert.equal(registro.agent[0].headersTimeout, 960000)
})

test('el servicio integral construye su transporte con la configuración integral', async () => {
  const { registro, OpenAIClass, AgentClass } = clasesFalsas()
  const parametros = []
  const servicio = crearServicioInterpretacionIntegral({
    obtenerConfig: configPrueba,
    crearCliente: (opciones) => {
      const cliente = crearClienteOpenAIContextual({ ...opciones, OpenAIClass, AgentClass })
      cliente.responses = {
        create: async (p) => {
          parametros.push(p)
          return { status: 'completed', output_text: JSON.stringify(CASOS_INTEGRALES.descuentosAsociados.respuesta()) }
        },
      }
      return cliente
    },
  })
  await servicio.consultarIA({ datos: await CASOS_INTEGRALES.descuentosAsociados.documento() })
  assert.deepEqual([registro.openai[0].maxRetries, registro.openai[0].timeout, registro.agent[0].headersTimeout], [0, 900000, 960000])
  assert.deepEqual([parametros[0].model, parametros[0].reasoning.effort, parametros[0].max_output_tokens, parametros[0].store],
    ['gpt-6-astra', 'xhigh', 60000, false])
})

test('un timeout de la inferencia integral se traduce a IA_TIEMPO_AGOTADO y libera la guarda', async () => {
  const caso = CASOS_INTEGRALES.precioMenosImpuestoInterno
  const { llamadas, crearCliente: fabrica } = crearCliente({
    error: Object.assign(new Error(CLAVE_SECRETA), { name: 'APIConnectionTimeoutError' }),
  })
  const guardaIA = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 1 })
  const registros = []
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIAIntegral: () => true, guardaIA, registrarIA: (e) => registros.push(e),
    interpretacionIntegral: crearServicioInterpretacionIntegral({ obtenerConfig: configPrueba, crearCliente: fabrica }),
  })
  await assert.rejects(servicio.sugerirInterpretacionIntegral({
    db: crearDb({ datos: await caso.documento(), maestros: caso.maestros }),
    id: ID_DOC, payload: { proveedorId: 7, articulos: caso.articulos }, empresaId: EMPRESA, usuarioId: 'u-1',
  }), (e) => e.code === 'IA_TIEMPO_AGOTADO' && e.status === 504 && !e.message.includes(CLAVE_SECRETA))
  assert.equal(llamadas.create.length, 1)
  assert.equal(llamadas.cerrar, 1)
  assert.equal(guardaIA.activas(), 0)
  assert.deepEqual(registros.map((r) => [r.resultado, r.codigoInterno, r.codigoPublico]), [['error', 'OPENAI_TIMEOUT', 'IA_TIEMPO_AGOTADO']])
})

test('el servicio contextual de descuentos conserva high, 16000, 300 s y su transporte actual', async () => {
  assert.deepEqual({ ...obtenerOpenAIContextualConfig(), apiKey: null }, {
    apiKey: null, model: 'gpt-6-astra', reasoningEffort: 'high', maxOutputTokens: 16000, timeoutMs: 300000,
  })
  const { registro, OpenAIClass, AgentClass } = clasesFalsas()
  crearClienteOpenAIContextual({ apiKey: CLAVE_SECRETA, timeoutMs: 300000, OpenAIClass, AgentClass })
  assert.deepEqual([registro.openai[0].maxRetries, registro.openai[0].timeout, registro.agent[0].headersTimeout, registro.agent[0].bodyTimeout],
    [0, 300000, 360000, 360000])
  const construccion = []
  const parametros = []
  const servicio = crearServicioInterpretacionContextual({
    obtenerConfig: () => ({ ...obtenerOpenAIContextualConfig(), apiKey: CLAVE_SECRETA }),
    crearCliente: (opciones) => {
      construccion.push(opciones)
      return {
        responses: { create: async (p) => { parametros.push(p); throw Object.assign(new Error('x'), { status: 500 }) } },
        cerrar: async () => {},
      }
    },
  })
  await assert.rejects(servicio.consultarIA({ datos: await CASOS_INTEGRALES.descuentosAsociados.documento() }))
  assert.deepEqual(construccion, [{ apiKey: CLAVE_SECRETA, timeoutMs: 300000 }])
  assert.deepEqual([parametros[0].reasoning.effort, parametros[0].max_output_tokens, parametros[0].store], ['high', 16000, false])
})
