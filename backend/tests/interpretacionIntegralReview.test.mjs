import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  DUPLICADO_ESTADOS,
  MAESTRO_ARTICULO_PROVEEDOR_ESTADOS,
  construirPayloadConfirmacion,
  crearEstadoDuplicado,
  crearEstadoRevision,
} from '../../frontend/src/components/documentos/revisionDocumentoComprasState.js'
import {
  aceptarSugerenciaIntegral,
  construirClaveInsumosIntegral,
  construirPayloadInterpretacionIntegral,
  descartarSugerenciaIntegral,
  registrarSugerenciaIntegral,
  registrarSugerenciaIntegralVigente,
} from '../../frontend/src/components/documentos/sugerenciaIntegralEstado.js'
import { crearConfirmacionRevisionDocumentoComprasService } from '../src/services/confirmacionRevisionDocumentoComprasService.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import { huellaEvidenciaRenglon } from '../src/utils/clasificacionRenglonesConfirmada.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'
import { CASOS_INTEGRALES } from './helpers/interpretacionIntegralFixtures.mjs'

// ETAPA 2 — De la propuesta integral a la revisión confirmada, con los módulos reales: el backend
// integral (IA simulada), el estado de Review del frontend, la confirmación autoritativa y la
// reapertura. La IA propone; SES verifica y calcula; el operador aplica y confirma.

const DOC = '33333333-3333-4333-8333-333333333333'
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const UPDATED_AT = new Date('2026-10-10T10:00:00.000Z')
const METADATOS = { modelo: 'gpt-6-astra', razonamiento: 'xhigh', duracionMs: 5, usage: { input_tokens: 1, output_tokens: 1 } }

// Lecturas de sólo consulta compartidas por el análisis y la confirmación.
const crearDbLectura = ({ datos, caso }) => {
  const escrituras = []
  const rechazar = (nombre) => async () => { escrituras.push(nombre); throw new Error(`escritura ${nombre}`) }
  const maestros = caso.maestros.map((maestro) => ({ ...maestro, descripcion: `Artículo ${maestro.hfsql_articulos_id}` }))
  const mapeos = caso.mapeosTributarios
  return {
    escrituras,
    compras_documentos: {
      findUnique: async () => ({
        id: DOC, estado: 'PENDIENTE', pdf_nombre_original: 'f.pdf', pdf_page_count: 1,
        datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: UPDATED_AT,
      }),
      update: rechazar('documento.update'), updateMany: rechazar('documento.updateMany'),
    },
    compras_proveedores: { findFirst: async ({ where }) => (where.id === 7 ? { id: 7 } : null), findUnique: async () => ({ hfsql_proveedores_id: 1 }) },
    compras_articulos_cache: {
      findMany: async ({ where }) => maestros.filter((m) => where.hfsql_articulos_id.in.includes(m.hfsql_articulos_id)),
    },
    compras_tributos_mapeo_proveedor: {
      findFirst: async ({ where }) => {
        const fila = mapeos.find((m) => m.tributo_logico === where.tributo_logico)
        return fila ? { activo: true, proveedor_id: 7, ...fila } : null
      },
    },
    compras_interpretacion_economica_proveedor: { findMany: async () => [] },
  }
}

const servicioRevision = (respuesta, consultas = []) => crearRevisionDocumentoComprasService({
  empresaHabilitadaIA: () => false,
  empresaHabilitadaIAIntegral: () => true,
  registrarIA: () => {},
  cargarTiposIva: async () => [],
  preseleccionar: async () => [],
  interpretacionIntegral: {
    consultarIA: async () => {
      consultas.push(1)
      return { respuesta: structuredClone(respuesta), metadatos: METADATOS }
    },
  },
})

// Estado de Review con tipo, proveedor y artículos ya resueltos por el operador (matching local).
const estadoReview = (datos, caso, { seleccionarEn = null } = {}) => {
  const estado = crearEstadoRevision({
    datos,
    sugerencias: {
      tipo: { tipo: { id: 1, descripAbrev: 'FacCmp_A' } },
      proveedor: { proveedor: { id: 7 } },
      lineas: [],
    },
    propuestasEconomicas: [],
    reglasEconomicasProveedor: {},
  })
  estado.tipo.confirmado = true
  estado.proveedor.confirmado = true
  const locales = new Map(caso.articulos.map((articulo) => [articulo.numeroLinea, articulo]))
  for (const linea of datos.lineas) {
    const local = locales.get(linea.numeroLinea)
    if (local === undefined || (linea.tipoLinea !== 'ARTICULO' && seleccionarEn !== linea.numeroLinea)) continue
    Object.assign(estado.lineas[linea.numeroLinea], {
      seleccionado: { articuloId: local.articuloId, codigoSes: String(local.articuloId), descripcion: `Artículo ${local.articuloId}` },
      confirmado: true,
      origenSeleccion: 'BUSQUEDA_MANUAL',
      maestroArticuloProveedor: {
        ...estado.lineas[linea.numeroLinea].maestroArticuloProveedor,
        estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO,
        proveedorId: 7,
        articuloId: local.articuloId,
        packCantidad: '1',
        // Relación proveedor-artículo existente con Pack Compra válido (UNIDADES = 1): la decisión de Pack ya está resuelta.
        packCompra: '1.000000',
        relacionExiste: true,
        esCombustible: local.esCombustible,
      },
    })
  }
  return estado
}

// Análisis integral pedido desde el estado de Review, con el mismo payload que envía la UI.
const analizar = async ({ datos, caso, respuesta = caso.respuesta(), estado }) => {
  const consultas = []
  const db = crearDbLectura({ datos, caso })
  const resultado = await servicioRevision(respuesta, consultas).sugerirInterpretacionIntegral({
    db, id: DOC, payload: construirPayloadInterpretacionIntegral(estado), empresaId: EMPRESA, usuarioId: 'u-1',
  })
  // Lo que conserva el cliente HTTP: sin `ok` ni metadatos del proveedor de IA.
  const sugerencia = structuredClone(resultado)
  delete sugerencia.metadatos
  return { sugerencia, consultas, db }
}

const registrarYAplicar = (estado, sugerencia) => {
  const clave = construirClaveInsumosIntegral(estado, DOC)
  const registrado = registrarSugerenciaIntegralVigente(estado, sugerencia, clave, DOC)
  return { registrado, aplicado: aceptarSugerenciaIntegral(registrado, undefined, { documentoId: DOC }) }
}

// Transacción simulada: compromete sólo si la confirmación termina bien.
const crearDbConfirmacion = ({ datos, caso }) => {
  const comprometido = { documentos: [], aprendizajes: 0 }
  const lectura = crearDbLectura({ datos, caso })
  const repositorioMapping = () => ({
    findFirst: async () => null,
    create: async ({ data }) => ({ id: 1n, ...data }),
    update: async ({ data }) => ({ id: 1n, ...data }),
  })
  return {
    comprometido,
    compras_articulos_cache: lectura.compras_articulos_cache,
    compras_proveedores: lectura.compras_proveedores,
    $transaction: async (callback) => {
      const pendiente = []
      const tx = {
        compras_documentos: {
          findUnique: async () => ({
            id: DOC, estado: 'PENDIENTE', datos_json: structuredClone(datos),
            json_schema_version: 'compras_documento_v2', updated_at: UPDATED_AT,
          }),
          updateMany: async (args) => { pendiente.push(args); return { count: 1 } },
        },
        compras_comprobantes_tipo: { findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A' }) },
        compras_proveedores: { findFirst: async () => ({ id: 7, cuit: '30715770810' }), update: async () => ({}) },
        compras_articulos_cache: lectura.compras_articulos_cache,
        compras_interpretacion_economica_proveedor: { findMany: async () => [] },
        compras_articulos_mapeo_codigo_proveedor: repositorioMapping(),
        compras_articulos_mapeo_descripcion_proveedor: repositorioMapping(),
        compras_comprobantes: { findFirst: async () => null },
        compras_remitos: { findUnique: async () => null },
      }
      const resultado = await callback(tx)
      comprometido.documentos.push(...pendiente)
      return resultado
    },
  }
}

const confirmar = async ({ datos, caso, payload }) => {
  const db = crearDbConfirmacion({ datos, caso })
  const aprendizajes = []
  const resultado = await crearConfirmacionRevisionDocumentoComprasService({
    ahora: () => new Date('2026-10-10T11:00:00.000Z'),
    cargarTiposIva: async () => [],
    aprendizajePerfil: { aprender: async (args) => { aprendizajes.push(args.datos) } },
    // Catálogo tributario de la empresa con el ID que usa el mapping de los fixtures.
    cargarCatalogoTributario: async () => ({ tributos: new Set([6]), roles: new Set([1, 2]) }),
  }).confirmarRevision({ db, id: DOC, usuarioId: 'u-1', payload })
  return { resultado, db, aprendizajes }
}

const payloadConfirmacion = (estado) => construirPayloadConfirmacion({
  documento: { updatedAt: UPDATED_AT.toISOString() },
  estado,
  duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
})

const flujoCompleto = async (nombre, { documento, respuesta, seleccionarEn } = {}) => {
  const caso = CASOS_INTEGRALES[nombre]
  const datos = documento ?? await caso.documento()
  const estado = estadoReview(datos, caso, { seleccionarEn })
  const { sugerencia, consultas, db } = await analizar({ datos, caso, respuesta, estado })
  assert.equal(sugerencia.estado, 'APLICABLE_INTEGRAL', `${nombre}: ${JSON.stringify(sugerencia.bloqueos)}`)
  const { registrado, aplicado } = registrarYAplicar(estado, sugerencia)
  const payload = payloadConfirmacion(aplicado)
  const confirmacion = await confirmar({ datos, caso, payload })
  return { caso, datos, estado, sugerencia, consultas, dbAnalisis: db, registrado, aplicado, payload, ...confirmacion }
}

const CLAVES_IA = /interpretacionIA|sugerenciaIntegral|sugerenciaContextual|respuesta|razonamiento|reasoning|usage|controles|confianza|metadatos/i
const clavesProfundas = (valor, claves = []) => {
  if (Array.isArray(valor)) valor.forEach((item) => clavesProfundas(item, claves))
  else if (valor && typeof valor === 'object') {
    for (const [clave, hijo] of Object.entries(valor)) { claves.push(clave); clavesProfundas(hijo, claves) }
  }
  return claves
}

// ═════════════ flujo completo para los cuatro formatos ═════════════
for (const nombre of Object.keys(CASOS_INTEGRALES)) {
  test(`${nombre}: analizar, aplicar desde Review, confirmar y reabrir sin IA`, async () => {
    const flujo = await flujoCompleto(nombre)
    assert.equal(flujo.consultas.length, 1, 'una única consulta al analizar')
    assert.deepEqual(flujo.dbAnalisis.escrituras, [], 'analizar no escribe')
    const [persistido] = flujo.db.comprometido.documentos
    const datos = persistido.data.datos_json
    assert.doesNotThrow(() => validarDocumentoCompras({ datos, jsonSchemaVersion: 'compras_documento_v2' }))
    // Las resoluciones persistidas son las recalculadas por SES al confirmar.
    for (const propuesta of flujo.sugerencia.propuestasEconomicas) {
      const linea = datos.lineas.find((l) => l.numeroLinea === propuesta.numeroLinea)
      assert.equal(linea.resolucionEconomica.precioCosto.valorUnitarioSesConfirmado,
        propuesta.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto)
    }
    assert.deepEqual(clavesProfundas(datos).filter((clave) => CLAVES_IA.test(clave)), [], 'sin claves de IA persistidas')
    assert.equal(flujo.aprendizajes.length, 1, 'el aprendizaje ocurre sólo al confirmar')

    // Reabrir: misma interpretación efectiva, sin IA y sin escrituras.
    const consultas = []
    const dbReapertura = crearDbLectura({ datos, caso: flujo.caso })
    const revision = await servicioRevision(flujo.caso.respuesta(), consultas).obtenerRevision({
      db: new Proxy(dbReapertura, { get: (o, p) => (p in o ? o[p] : p === '$queryRaw' ? async () => [] : { findFirst: async () => null, findMany: async () => [] }) }),
      id: DOC, empresaId: EMPRESA,
    })
    assert.equal(consultas.length, 0)
    assert.deepEqual(dbReapertura.escrituras, [])
    assert.deepEqual(revision.datos.lineas.map((l) => l.tipoLinea), datos.lineas.map((l) => l.tipoLinea))
    assert.deepEqual(revision.datos.interpretacionColumnasDetalleConfirmada, datos.interpretacionColumnasDetalleConfirmada)
    assert.equal(revision.capacidades.interpretacionIntegralIA, true)
    const reabierto = crearEstadoRevision(revision)
    assert.equal(reabierto.sugerenciaIntegral, undefined)
  })
}

// ═════════════ estado transitorio ═════════════
test('registrar y descartar no tocan el borrador, reglas, resoluciones ni conciliación', async () => {
  const caso = CASOS_INTEGRALES.descuentosAsociados
  const datos = await caso.documento()
  const estado = estadoReview(datos, caso)
  const copia = structuredClone(estado)
  const { sugerencia } = await analizar({ datos, caso, estado })
  const registrado = registrarSugerenciaIntegralVigente(estado, sugerencia, construirClaveInsumosIntegral(estado, DOC), DOC)
  assert.ok(registrado.sugerenciaIntegral)
  for (const clave of ['datosDraft', 'reglasEconomicas', 'reglasEconomicasTransitorias', 'propuestasEconomicas', 'conciliacionEconomica', 'lineas']) {
    assert.deepEqual(registrado[clave], copia[clave], clave)
  }
  assert.deepEqual(descartarSugerenciaIntegral(registrado), copia)
  assert.deepEqual(estado, copia)
})

test('PARCIAL y NO_APLICABLE no se registran ni pueden aplicarse', async () => {
  const caso = CASOS_INTEGRALES.precioMenosImpuestoInterno
  const datos = await caso.documento()
  const estado = estadoReview(datos, caso)
  const parcial = caso.respuesta()
  parcial.requiereOperador = true
  const noAplicable = caso.respuesta()
  noAplicable.estado = 'NO_SE_PUEDE_INFERIR'
  for (const respuesta of [parcial, noAplicable]) {
    const { sugerencia } = await analizar({ datos, caso, estado, respuesta })
    assert.notEqual(sugerencia.estado, 'APLICABLE_INTEGRAL')
    const clave = construirClaveInsumosIntegral(estado, DOC)
    assert.equal(registrarSugerenciaIntegralVigente(estado, sugerencia, clave, DOC), estado, 'no se registra')
    const forzado = registrarSugerenciaIntegral(estado, { ...sugerencia, claveInsumos: clave })
    assert.throws(() => aceptarSugerenciaIntegral(forzado, undefined, { documentoId: DOC }), /Sólo una interpretación integral verificada/)
  }
})

test('se aplica en un único cambio atómico, sin red; una sugerencia distinta u obsoleta no cambia nada', async () => {
  const caso = CASOS_INTEGRALES.precioMenosImpuestoInterno
  const datos = await caso.documento()
  const estado = estadoReview(datos, caso)
  const { sugerencia } = await analizar({ datos, caso, estado })
  const registrado = registrarSugerenciaIntegralVigente(estado, sugerencia, construirClaveInsumosIntegral(estado, DOC), DOC)
  const copia = structuredClone(registrado)
  const fetchOriginal = globalThis.fetch
  let llamadasRed = 0
  globalThis.fetch = async () => { llamadasRed += 1; throw new Error('sin red') }
  try {
    const aplicado = aceptarSugerenciaIntegral(registrado, undefined, { documentoId: DOC })
    assert.equal(typeof aplicado.then, 'undefined', 'operación síncrona')
    assert.equal(llamadasRed, 0)
    // Columnas, cantidad, reglas, pie y propuestas SES aplicados juntos.
    assert.equal(aplicado.datosDraft.interpretacionColumnasDetalleConfirmada.columnas.length, 5)
    assert.equal(aplicado.resolucionCantidadDocumento.semanticaCantidad, 'UNIDADES')
    assert.equal(aplicado.lineas[1].resolucionCantidad.cantidadSesConfirmada, '6.000000')
    assert.deepEqual(aplicado.reglasEconomicasTransitorias, sugerencia.propuesta.reglasEconomicas)
    assert.deepEqual(aplicado.propuestasEconomicas, sugerencia.propuestasEconomicas)
    assert.deepEqual(aplicado.datosDraft.resolucionesPieFactura, sugerencia.propuesta.resolucionesPie)
    assert.deepEqual(aplicado.datosDraft.interpretacionPieObservadoConfirmada, sugerencia.interpretacionPieObservado)
    assert.equal(aplicado.conciliacionEconomica, null)
    assert.equal(aplicado.sugerenciaIntegral, undefined)
    assert.equal(JSON.stringify(aplicado).match(CLAVES_IA), null, 'sin metadatos, respuesta ni controles de IA')

    const distinta = { ...structuredClone(registrado.sugerenciaIntegral), propuestasEconomicas: [] }
    assert.throws(() => aceptarSugerenciaIntegral(registrado, distinta, { documentoId: DOC }), /no coincide/)
    const obsoleto = structuredClone(registrado)
    obsoleto.lineas[1].seleccionado.articuloId = 999
    assert.throws(() => aceptarSugerenciaIntegral(obsoleto, undefined, { documentoId: DOC }), /cambiaron/)
    assert.deepEqual(registrado, copia, 'los rechazos no modifican el estado')
  } finally {
    globalThis.fetch = fetchOriginal
  }
})

test('aplicar la interpretación integral materializa la economía de un CONCEPTO verificada por SES', async () => {
  const caso = CASOS_INTEGRALES.cantidadPorPresentacion
  const datos = await caso.documento()
  const respuesta = caso.respuesta()
  respuesta.renglones[1].rol = 'CONCEPTO'
  const estado = estadoReview(datos, caso)
  const { sugerencia } = await analizar({ datos, caso, respuesta, estado })
  sugerencia.propuestasEconomicas.push({
    numeroLinea: 2,
    estado: 'PROPUESTA',
    motivo: null,
    resolucionEconomica: {
      precioCosto: {
        estado: 'PROPUESTA', valorUnitarioDocumental: '2081.640000',
        valorUnitarioSesPropuesto: '2081.640000', valorUnitarioSesConfirmado: null,
        origen: 'EVIDENCIA_DOCUMENTAL', motivo: null,
      },
      ajustePrecisionNeto: {
        estado: 'PROPUESTA', netoDocumental: '2081.640000',
        valorPropuesto: '0.000000', valorConfirmado: null,
        origen: 'EVALUADOR', motivo: null,
      },
      iva: {
        estado: 'PROPUESTA', importeDocumental: '437.140000',
        alicuotaPropuesta: '21.000000', alicuotaConfirmada: null,
        ivaTipoIdConfirmado: 5, origen: 'EVIDENCIA_DOCUMENTAL', motivo: null,
      },
    },
  })
  const registrado = registrarSugerenciaIntegralVigente(
    estado, sugerencia, construirClaveInsumosIntegral(estado, DOC), DOC,
  )
  const aplicado = aceptarSugerenciaIntegral(registrado, undefined, { documentoId: DOC })
  const resolucion = aplicado.lineas[2].resolucionEconomicaConcepto
  assert.equal(resolucion.precioCosto.valorUnitarioSesConfirmado, '2081.640000')
  assert.equal(resolucion.iva.alicuotaConfirmada, '21.000000')
  assert.equal(resolucion.iva.ivaTipoIdConfirmado, 5)
})

// ═════════════ reclasificación de renglones ═════════════
test('ARTICULO → CONCEPTO: se quitan sus decisiones de artículo, se confirma con trazabilidad y se reabre igual', async () => {
  const respuesta = CASOS_INTEGRALES.cantidadPorPresentacion.respuesta()
  respuesta.renglones[1].rol = 'CONCEPTO'
  const flujo = await flujoCompleto('cantidadPorPresentacion', { respuesta })
  const lineaEstado = flujo.aplicado.lineas[2]
  assert.equal(lineaEstado.tipoLinea, 'CONCEPTO')
  assert.deepEqual([lineaEstado.seleccionado, lineaEstado.resolucionCantidad, lineaEstado.resolucionPresentacion], [null, null, null])
  assert.deepEqual(flujo.payload.articulosConfirmados.map((a) => a.numeroLinea), [1])
  const datos = flujo.db.comprometido.documentos[0].data.datos_json
  const linea = datos.lineas.find((l) => l.numeroLinea === 2)
  assert.equal(linea.tipoLinea, 'CONCEPTO')
  assert.equal(linea.resolucionArticulo.estado, 'NO_APLICA')
  for (const clave of ['resolucionCantidad', 'resolucionPresentacion', 'resolucionEconomica', 'actualizacionArticuloProveedor']) {
    assert.equal(Object.hasOwn(linea, clave), false, clave)
  }
  assert.deepEqual(datos.clasificacionRenglonesConfirmada, {
    version: 1,
    renglones: [{
      numeroLinea: 2, tipoLinea: 'CONCEPTO', tipoLineaDocumental: 'ARTICULO',
      huellaEvidencia: huellaEvidenciaRenglon(flujo.datos.lineas[1]), origen: 'OPERADOR',
    }],
  })
  assert.deepEqual(linea.extraido.valoresColumnasDetalleObservados, flujo.datos.lineas[1].extraido.valoresColumnasDetalleObservados,
    'la evidencia documental no cambia')
  // Reconfirmar el documento ya reclasificado (reapertura) sigue siendo válido.
  const reconfirmado = await confirmar({ datos, caso: flujo.caso, payload: { ...flujo.payload, datos: structuredClone(datos) } })
  assert.equal(reconfirmado.db.comprometido.documentos.length, 1)
})

test('CONCEPTO → ARTICULO conserva el matching local verificado y SES lo confirma', async () => {
  const caso = CASOS_INTEGRALES.precioMenosImpuestoInterno
  const documento = await caso.documento()
  documento.lineas[0].tipoLinea = 'CONCEPTO'
  documento.lineas[0].resolucionArticulo = { ...documento.lineas[0].resolucionArticulo, estado: 'NO_APLICA' }
  const flujo = await flujoCompleto('precioMenosImpuestoInterno', { documento, seleccionarEn: 1 })
  assert.equal(flujo.aplicado.lineas[1].tipoLinea, 'ARTICULO')
  assert.equal(flujo.aplicado.lineas[1].seleccionado.articuloId, 101)
  const datos = flujo.db.comprometido.documentos[0].data.datos_json
  assert.equal(datos.lineas[0].tipoLinea, 'ARTICULO')
  assert.equal(datos.lineas[0].resolucionArticulo.articuloId, 101)
  assert.equal(datos.lineas[0].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado, '1000.000000')
  assert.equal(datos.clasificacionRenglonesConfirmada.renglones[0].tipoLineaDocumental, 'CONCEPTO')
})

test('CONCEPTO → ARTICULO sin artículo local no es aplicable', async () => {
  const caso = CASOS_INTEGRALES.precioMenosImpuestoInterno
  const documento = await caso.documento()
  documento.lineas[0].tipoLinea = 'CONCEPTO'
  documento.lineas[0].resolucionArticulo = { ...documento.lineas[0].resolucionArticulo, estado: 'NO_APLICA' }
  const estado = estadoReview(documento, caso)
  const { sugerencia } = await analizar({ datos: documento, caso, estado })
  assert.equal(sugerencia.estado, 'PARCIAL')
  assert.ok(sugerencia.obligacionesPendientes.some((p) => p.codigo === 'ARTICULO_SIN_CORRESPONDENCIA_LOCAL'))
})

// ═════════════ confirmación autoritativa ═════════════
test('alterar costo, cantidad, regla, rol, asociación o pie se rechaza al confirmar', async () => {
  const base = await flujoCompleto('descuentosAsociados')
  const pie = await flujoCompleto('precioMenosImpuestoInterno')
  const alteraciones = {
    costo: [base, (p) => { p.articulosConfirmados[0].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado = '1.000000' }],
    cantidad: [base, (p) => {
      p.articulosConfirmados[0].resolucionCantidad.cantidadSesPropuesta = '7.000000'
      p.articulosConfirmados[0].resolucionCantidad.cantidadSesConfirmada = '7.000000'
    }],
    regla: [base, (p) => { p.reglasEconomicasTransitorias.PRECIO_COSTO.tokens = [p.reglasEconomicasTransitorias.PRECIO_COSTO.tokens[0]] }],
    rol: [base, (p) => { p.datos.lineas[1].tipoLinea = 'ARTICULO' }],
    asociacion: [base, (p) => { p.datos.interpretacionDescuentosConfirmada.grupos[0].huella = 'alterada' }],
    pie: [pie, (p) => {
      const tributo = p.datos.resolucionesPieFactura.find((r) => r.tipoResolucion === 'TRIBUTO_SES')
      Object.assign(tributo, { tipoResolucion: 'INFORMACION_ADICIONAL', tributoSesId: null, tributosRolesID: null })
    }],
  }
  const economia = /La confirmación económica no coincide con la propuesta vigente/
  const MOTIVOS = {
    costo: economia,
    cantidad: economia,
    regla: economia,
    rol: /Las líneas del documento no coinciden con la revisión/,
    asociacion: /Las asociaciones de descuentos comerciales ya no son válidas/,
    pie: /La interpretación confirmada de los conceptos del pie no coincide/,
  }
  for (const [nombre, [flujo, alterar]] of Object.entries(alteraciones)) {
    const payload = structuredClone(flujo.payload)
    alterar(payload)
    await assert.rejects(confirmar({ datos: flujo.datos, caso: flujo.caso, payload }),
      (error) => error.status === 400 && MOTIVOS[nombre].test(error.message), nombre)
  }
})

test('una clasificación decidida sobre evidencia que cambió se rechaza (huella obsoleta)', async () => {
  const respuesta = CASOS_INTEGRALES.cantidadPorPresentacion.respuesta()
  respuesta.renglones[1].rol = 'CONCEPTO'
  const flujo = await flujoCompleto('cantidadPorPresentacion', { respuesta })
  // La Verificación Documental corrigió la descripción del renglón después del análisis.
  const corregido = structuredClone(flujo.datos)
  corregido.lineas[1].extraido.descripcion = 'Producto corregido'
  await assert.rejects(confirmar({ datos: corregido, caso: flujo.caso, payload: flujo.payload }),
    (error) => error.status === 409 && /evidencia de un renglón reclasificado cambió/.test(error.message))
  // Y una entrada que declara otro tipo documental o se origina en la IA es inválida.
  for (const alterar of [
    (renglon) => { renglon.tipoLineaDocumental = 'CONCEPTO'; renglon.tipoLinea = 'ARTICULO' },
    (renglon) => { renglon.origen = 'IA' },
  ]) {
    const payload = structuredClone(flujo.payload)
    alterar(payload.datos.clasificacionRenglonesConfirmada.renglones[0])
    await assert.rejects(confirmar({ datos: flujo.datos, caso: flujo.caso, payload }))
  }
})

test('abrir Review no consulta a la IA ni escribe, e informa capacidades separadas', async () => {
  const caso = CASOS_INTEGRALES.descuentosAsociados
  const datos = await caso.documento()
  const consultas = []
  const db = crearDbLectura({ datos, caso })
  const revision = await servicioRevision(caso.respuesta(), consultas).obtenerRevision({
    db: new Proxy(db, { get: (o, p) => (p in o ? o[p] : p === '$queryRaw' ? async () => [] : { findFirst: async () => null, findMany: async () => [] }) }),
    id: DOC, empresaId: EMPRESA,
  })
  assert.equal(consultas.length, 0)
  assert.deepEqual(db.escrituras, [])
  assert.deepEqual(revision.capacidades, { interpretacionContextualIA: false, interpretacionIntegralIA: true, confirmacionPieV2: false })
})

// IA por etapas: la acción integral se retiró del recorrido activo (su infraestructura se conserva) y
// cada etapa ofrece su propia interpretación con IA iniciada por el operador.
test('la acción integral está retirada del recorrido activo; las etapas ofrecen IA con botón explícito', async () => {
  const leer = (ruta) => readFile(new URL(`../../frontend/src/components/documentos/${ruta}`, import.meta.url), 'utf8')
  const pagina = await leer('RevisionDocumentoComprasPage.jsx')
  assert.match(pagina, /setIaIntegralHabilitada\(false\)/)
  assert.doesNotMatch(pagina, /setIaIntegralHabilitada\(resultado\.capacidades/)
  for (const etapa of ['COLUMNAS', 'CANTIDAD', 'ECONOMIA']) assert.match(pagina, new RegExp(`panelEtapaIA\\('${etapa}'\\)`))
  // La acción independiente "Analizar descuentos con IA" no se ofrece: la economía del detalle se
  // interpreta con una sola acción de la etapa ECONOMIA (el código de descuentos se conserva).
  assert.doesNotMatch(pagina, /hayDescuentosParaAnalizar/)
  assert.match(pagina, /<SESSugerenciaDescuentosIA[\s\S]*?iaHabilitada=\{false\}/)
  const hook = await leer('useSugerenciaIntegral.js')
  assert.equal(hook.match(/sugerirInterpretacionIntegral\(/g)?.length, 1)
  const efectos = [...hook.matchAll(/useEffect\(\(\) => \{([\s\S]*?)\n {2}\}, \[/g)].map((m) => m[1])
  assert.ok(efectos.length >= 2)
  assert.equal(efectos.some((cuerpo) => /iniciar|sugerirInterpretacionIntegral|analizar\(/.test(cuerpo)), false)
  const panel = await leer('SESInterpretacionIntegralIA.jsx')
  assert.match(panel, /Analizar factura con IA/)
  assert.match(panel, /Aplicar interpretación/)
  assert.doesNotMatch(panel, /razonamiento|usage|controles|metadatos/)
})
