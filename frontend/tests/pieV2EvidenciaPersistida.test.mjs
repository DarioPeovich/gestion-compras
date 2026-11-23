import assert from 'node:assert/strict'
import test from 'node:test'

import { exigirEvidenciaPersistidaPieV2 } from '../../backend/src/services/confirmacionPieV2Service.js'
import { crearCoordinadorPieV2 } from '../src/components/documentos/pieV2RevisionCoordinador.js'
import { decisionesOperadorPieV2 } from '../src/components/documentos/pieV2ReviewState.js'
import {
  CAMPOS_EVIDENCIA_DOCUMENTAL_PIE_V2,
  CODIGOS_EVIDENCIA_PIE_V2,
  DUPLICADO_ESTADOS,
  RevisionDocumentoComprasStateError,
  actualizarEvidenciaPersistidaPieV2,
  aplicarDecisionTributariaPaso2,
  capturarEvidenciaPersistidaPieV2,
  construirRevisionPreparacionPieV2,
  crearEstadoActualizacionArticuloProveedor,
  crearEstadoDuplicado,
  crearEstadoRevision,
  reinterpretarColumnaDetalle,
} from '../src/components/documentos/revisionDocumentoComprasState.js'
import { decisionIAPieV2, escenarioPieV2, preparacionSinIA } from './helpers/preparacionPieV2Fixtures.mjs'

// P7C-1E — en el límite HTTP del pie v2 la evidencia documental sale de la copia PERSISTIDA (último GET
// de /revision), no del borrador que la UI legado reproyecta; las decisiones del operador viajan en sus
// propios campos. Defecto real (factura de combustible tipo Trafigura): reinterpretar ITC e IDC reescribía
// estructuraColumnasDetalle, estructuraColumnasEconomicas y lineas[].extraido, y el backend rechazaba con
// PIE_V2_EVIDENCIA_CLIENTE_NO_PERMITIDA.

// ── Datos persistidos OCR v2 realistas: combustible con columnas ITC e IDC por renglón ──
const COLUMNAS = [
  [1, 'Código', 'CODIGO'],
  [2, 'Descripción', 'DESCRIPCION'],
  [3, 'Litros', 'CANTIDAD'],
  [4, 'P.UNIT', 'PRECIO_UNITARIO_LISTA'],
  [5, 'ITC', null],
  [6, 'IDC', null],
  [7, 'Importe', 'NETO_LINEA'],
]
const RENGLONES = [
  { numeroLinea: 1, codigo: 'GO-500', descripcion: 'Gasoil grado 2', litros: '1000.000', unitario: '900.00', itc: '120000.00', idc: '8000.00', neto: '900000.00' },
  { numeroLinea: 2, codigo: 'NS-95', descripcion: 'Nafta súper', litros: '500.000', unitario: '1000.00', itc: '70000.00', idc: '4000.00', neto: '500000.00' },
]
const observado = (ordenColumna, valor) => ({ ordenColumna, valorObservado: valor, valorDecimal: valor })
const datosPersistidos = () => ({
  schemaVersion: 'compras_documento_v2',
  verificacionDocumental: { confirmada: true },
  encabezado: { puntoVenta: '0012', numero: '00045678', fechaEmision: '2026-10-15' },
  estructuraColumnasDetalle: COLUMNAS.map(([ordenColumna, encabezadoObservado, semantica]) => ({ ordenColumna, encabezadoObservado, semantica })),
  estructuraColumnasEconomicas: [
    { ordenColumna: 4, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA', clasificacionSemantica: 'DIRECTA', fundamento: null },
    { ordenColumna: 5, encabezadoObservado: 'ITC', semantica: null, clasificacionSemantica: 'AMBIGUA', fundamento: 'Columna sin semántica clara.' },
    { ordenColumna: 6, encabezadoObservado: 'IDC', semantica: null, clasificacionSemantica: 'AMBIGUA', fundamento: 'Columna sin semántica clara.' },
    { ordenColumna: 7, encabezadoObservado: 'Importe', semantica: 'NETO_LINEA', clasificacionSemantica: 'DIRECTA', fundamento: null },
  ],
  conceptosPieObservados: [
    { orden: 1, etiquetaObservada: 'Subtotal', valorObservado: '1400000.00', valorDecimal: '1400000.00', semantica: 'NETO_GRAVADO' },
    { orden: 2, etiquetaObservada: 'IVA 21%', valorObservado: '294000.00', valorDecimal: '294000.00', semantica: null },
    { orden: 3, etiquetaObservada: 'Imp. Comb. Líquidos', valorObservado: '190000.00', valorDecimal: '190000.00', semantica: null },
    { orden: 4, etiquetaObservada: 'Imp. Dióxido de Carbono', valorObservado: '12000.00', valorDecimal: '12000.00', semantica: null },
    { orden: 5, etiquetaObservada: 'TOTAL', valorObservado: '1896000.00', valorDecimal: '1896000.00', semantica: 'TOTAL_COMPROBANTE' },
  ],
  totalesExtraidos: { netoGravado: '1400000.00', netoNoGravado: null, exento: null, iva: '294000.00', total: '1896000.00', tributosTotalesExtraidos: [] },
  ivaExtraido: [{ alicuota: '21.000000', baseImponible: '1400000.00', importe: '294000.00' }],
  tributosGlobalesExtraidos: [],
  lineas: RENGLONES.map((renglon) => ({
    numeroLinea: renglon.numeroLinea,
    tipoLinea: 'ARTICULO',
    resolucionArticulo: { estado: 'RESUELTO', articuloId: 7000 + renglon.numeroLinea, codigoSes: renglon.codigo, descripcionSes: renglon.descripcion, esCombustible: true },
    extraido: {
      codigo: renglon.codigo,
      descripcion: renglon.descripcion,
      cantidad: renglon.litros,
      precioUnitarioLista: renglon.unitario,
      netoLinea: renglon.neto,
      valoresColumnasDetalleObservados: [
        observado(1, renglon.codigo), observado(2, renglon.descripcion), observado(3, renglon.litros),
        observado(4, renglon.unitario), observado(5, renglon.itc), observado(6, renglon.idc), observado(7, renglon.neto),
      ],
      valoresEconomicosObservados: [observado(4, renglon.unitario), observado(5, renglon.itc), observado(6, renglon.idc), observado(7, renglon.neto)],
    },
    resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesConfirmada: `${renglon.litros}000` },
  })),
})

const DOCUMENTO = Object.freeze({ updatedAt: '2026-10-18T09:00:00.000Z' })
const SIN_DUPLICADO = () => crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO)
const revisionDe = (estado) => construirRevisionPreparacionPieV2({ documento: DOCUMENTO, estado, duplicado: SIN_DUPLICADO() })

// Estado real (crearEstadoRevision) con tipo, proveedor y artículos confirmados por el operador.
const estadoConfirmado = (datos = datosPersistidos()) => {
  const estado = crearEstadoRevision({
    datos,
    sugerencias: { tipo: { tipo: { id: 10, descripAbrev: 'FacCmp_A' } }, proveedor: { proveedor: { id: 149, razonSocial: 'Combustibles SA' } }, lineas: [] },
  })
  return {
    ...estado,
    tipo: { ...estado.tipo, confirmado: true },
    proveedor: { ...estado.proveedor, confirmado: true },
    lineas: Object.fromEntries(Object.entries(estado.lineas).map(([numero, linea]) => [numero, {
      ...linea,
      confirmado: true,
      seleccionado: { articuloId: 7000 + Number(numero), codigoSes: `SES-${numero}`, descripcion: `Combustible ${numero}` },
      origenSeleccion: 'BUSQUEDA_MANUAL',
      maestroArticuloProveedor: {
        ...linea.maestroArticuloProveedor, esCombustible: true, relacionExiste: true, packCompra: '1.000000',
      },
      actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
    }])),
  }
}

// Recorrido del operador en «Interpretación del detalle» (las mismas funciones que la página): ITC → ICL,
// IDC → IDC como tributos por renglón, y el precio reinterpretado como unitario final.
const interpretarComoTrafigura = (estado) => {
  let actual = estado
  for (const [orden, semantica] of [[5, 'TRIBUTO_LINEA'], [6, 'TRIBUTO_LINEA'], [4, 'PRECIO_UNITARIO_FINAL']]) {
    actual = { ...actual, datosDraft: reinterpretarColumnaDetalle(actual.datosDraft, orden, semantica) }
  }
  actual = aplicarDecisionTributariaPaso2(actual, { ordenColumna: 5, destino: 'ICL', magnitud: 'TOTAL_LINEA' })
  actual = aplicarDecisionTributariaPaso2(actual, { ordenColumna: 6, destino: 'IDC', magnitud: 'TOTAL_LINEA' })
  return actual
}
const contieneClave = (valor, clave) => valor != null && typeof valor === 'object'
  && (Object.hasOwn(valor, clave) || Object.values(valor).some((contenido) => contieneClave(contenido, clave)))
const codigoBackend = (fn) => {
  try { fn() } catch (error) { return error.code }
  return null
}

test('regresión Trafigura: ITC/IDC reinterpretadas viajan como decisión y la evidencia sale idéntica a la persistida', () => {
  const persistidos = datosPersistidos()
  const estado = interpretarComoTrafigura(estadoConfirmado(structuredClone(persistidos)))

  // El defecto se reproduce: el borrador SÍ cambió evidencia y proyecciones protegidas…
  assert.notDeepEqual(estado.datosDraft.estructuraColumnasDetalle, persistidos.estructuraColumnasDetalle)
  assert.notDeepEqual(estado.datosDraft.estructuraColumnasEconomicas, persistidos.estructuraColumnasEconomicas)
  assert.equal(estado.datosDraft.estructuraColumnasDetalle.find(({ ordenColumna }) => ordenColumna === 5).semantica, 'TRIBUTO_LINEA')
  assert.notDeepEqual(estado.datosDraft.lineas[0].extraido, persistidos.lineas[0].extraido)
  // …y mandar ese borrador es exactamente lo que el backend rechazaba.
  assert.equal(codigoBackend(() => exigirEvidenciaPersistidaPieV2({ persistidos, confirmados: estado.datosDraft })), 'PIE_V2_EVIDENCIA_CLIENTE_NO_PERMITIDA')

  const revision = revisionDe(estado)
  // Evidencia de nivel superior: profundamente idéntica a la persistida.
  for (const campo of CAMPOS_EVIDENCIA_DOCUMENTAL_PIE_V2) assert.deepEqual(revision.datos[campo], persistidos[campo], campo)
  // extraido de cada línea: el persistido de la MISMA numeroLinea.
  assert.deepEqual(revision.datos.lineas.map(({ numeroLinea }) => numeroLinea), [1, 2])
  for (const linea of revision.datos.lineas) {
    assert.deepEqual(linea.extraido, persistidos.lineas.find(({ numeroLinea }) => numeroLinea === linea.numeroLinea).extraido, `línea ${linea.numeroLinea}`)
  }
  // Decisiones actuales del operador: ITC/IDC y el precio en interpretacionColumnasDetalleConfirmada.
  const confirmadas = Object.fromEntries(revision.datos.interpretacionColumnasDetalleConfirmada.columnas.map(({ ordenColumna, semantica }) => [ordenColumna, semantica]))
  assert.deepEqual(confirmadas, { 1: 'CODIGO', 2: 'DESCRIPCION', 3: 'CANTIDAD', 4: 'PRECIO_UNITARIO_FINAL', 5: 'TRIBUTO_LINEA', 6: 'TRIBUTO_LINEA', 7: 'NETO_LINEA' })
  // Reglas tributarias por columna, cantidades y artículos elegidos se conservan.
  assert.deepEqual(revision.reglasEconomicasTransitorias.ICL, { version: 1, tipo: 'COLUMNA', encabezado: 'ITC', magnitud: 'TOTAL_LINEA' })
  assert.deepEqual(revision.reglasEconomicasTransitorias.IDC, { version: 1, tipo: 'COLUMNA', encabezado: 'IDC', magnitud: 'TOTAL_LINEA' })
  assert.deepEqual(revision.articulosConfirmados.map(({ numeroLinea, articuloId, origenSeleccion, esCombustible }) => [numeroLinea, articuloId, origenSeleccion, esCombustible]),
    [[1, 7001, 'BUSQUEDA_MANUAL', true], [2, 7002, 'BUSQUEDA_MANUAL', true]])
  assert.deepEqual(revision.articulosConfirmados.map(({ resolucionCantidad }) => resolucionCantidad.cantidadSesConfirmada), ['1000.000000', '500.000000'])
  assert.deepEqual(revision.datos.lineas.map(({ resolucionCantidad }) => resolucionCantidad), persistidos.lineas.map(({ resolucionCantidad }) => resolucionCantidad))
  assert.deepEqual([revision.tipoConfirmado, revision.proveedorConfirmado], [{ tipoId: 10, codigoSes: 'FacCmp_A' }, { proveedorId: 149 }])
  // La copia interna no viaja.
  assert.equal(contieneClave(revision, 'evidenciaPersistidaPieV2'), false)
  assert.doesNotMatch(JSON.stringify(revision), /evidenciaPersistida/)
  // La guarda REAL del backend (la misma de preparar y confirmar) la acepta.
  assert.equal(codigoBackend(() => exigirEvidenciaPersistidaPieV2({ persistidos, confirmados: revision.datos })), null)
  // El borrador de la UI legado no cambió por armar la revisión.
  assert.equal(estado.datosDraft.estructuraColumnasDetalle.find(({ ordenColumna }) => ordenColumna === 5).semantica, 'TRIBUTO_LINEA')
})

test('regresión negativa: una alteración intencional de la evidencia sigue siendo rechazada por el backend', () => {
  const persistidos = datosPersistidos()
  const revision = revisionDe(interpretarComoTrafigura(estadoConfirmado(structuredClone(persistidos))))
  const alteraciones = [
    (datos) => { datos.estructuraColumnasDetalle[4].semantica = 'TRIBUTO_LINEA' },
    (datos) => { datos.estructuraColumnasEconomicas[1].clasificacionSemantica = 'INFERIDA_DOCUMENTO' },
    (datos) => { datos.lineas[1].extraido.netoLinea = '1.00' },
    (datos) => { datos.totalesExtraidos.total = '1.00' },
    (datos) => { datos.verificacionDocumental = { confirmada: false } },
    (datos) => { datos.lineas.push({ ...structuredClone(datos.lineas[0]), numeroLinea: 3 }) },
  ]
  for (const alterar of alteraciones) {
    const datos = structuredClone(revision.datos)
    alterar(datos)
    assert.equal(codigoBackend(() => exigirEvidenciaPersistidaPieV2({ persistidos, confirmados: datos })), 'PIE_V2_EVIDENCIA_CLIENTE_NO_PERMITIDA')
  }
})

test('la copia es interna e inmutable: sobrevive a cambios del borrador y una recarga la reemplaza', () => {
  const persistidos = datosPersistidos()
  const estado = estadoConfirmado(structuredClone(persistidos))
  const { evidenciaPersistidaPieV2: copia } = estado
  assert.deepEqual(Object.keys(copia).sort(), ['campos', 'lineas'])
  assert.deepEqual(Object.keys(copia.campos).sort(), [...CAMPOS_EVIDENCIA_DOCUMENTAL_PIE_V2].sort())
  assert.deepEqual(copia.lineas, persistidos.lineas.map(({ numeroLinea, extraido }) => ({ numeroLinea, extraido })))
  assert.ok(Object.isFrozen(copia) && Object.isFrozen(copia.campos.estructuraColumnasDetalle[4]) && Object.isFrozen(copia.lineas[0].extraido))
  // Modificar el borrador no la toca.
  const modificado = interpretarComoTrafigura(estado)
  assert.equal(modificado.evidenciaPersistidaPieV2, copia)
  assert.equal(copia.campos.estructuraColumnasDetalle[4].semantica, null)
  // Nueva lectura del servidor (p. ej. tras la Verificación Documental): copia nueva.
  const releidos = { ...structuredClone(persistidos), totalesExtraidos: { ...persistidos.totalesExtraidos, total: '1896000.01' } }
  const releido = actualizarEvidenciaPersistidaPieV2(modificado, releidos)
  assert.equal(releido.evidenciaPersistidaPieV2.campos.totalesExtraidos.total, '1896000.01')
  assert.equal(revisionDe(releido).datos.totalesExtraidos.total, '1896000.01')
  // Vive sólo en el estado: ni la revisión v2 ni sus datos la llevan.
  assert.equal(contieneClave(revisionDe(releido), 'evidenciaPersistidaPieV2'), false)
})

test('ausente y null se distinguen: la evidencia restituida respeta exactamente lo persistido', () => {
  const persistidos = datosPersistidos()
  const estado = interpretarComoTrafigura(estadoConfirmado(structuredClone(persistidos)))
  const { ivaExtraido: _iva, ...sinIva } = { ...structuredClone(persistidos), tributosGlobalesExtraidos: null }
  delete sinIva.lineas[1].extraido
  const revision = revisionDe(actualizarEvidenciaPersistidaPieV2(estado, sinIva))
  assert.equal(Object.hasOwn(revision.datos, 'ivaExtraido'), false, 'ausente sigue ausente aunque el borrador lo tenga')
  assert.equal(revision.datos.tributosGlobalesExtraidos, null, 'null sigue siendo null')
  assert.equal(Object.hasOwn(revision.datos.lineas[1], 'extraido'), false)
  assert.deepEqual(revision.datos.lineas[0].extraido, persistidos.lineas[0].extraido)
})

test('falla cerrado antes de la petición ante una copia ausente o una correspondencia por numeroLinea inconsistente', () => {
  const persistidos = datosPersistidos()
  const estado = interpretarComoTrafigura(estadoConfirmado(structuredClone(persistidos)))
  const conCopia = (datos) => ({ ...estado, evidenciaPersistidaPieV2: capturarEvidenciaPersistidaPieV2(datos) })
  const conBorrador = (lineas) => ({ ...estado, datosDraft: { ...estado.datosDraft, lineas } })
  const [linea1, linea2] = persistidos.lineas
  const casos = [
    ['copia inexistente', (() => { const { evidenciaPersistidaPieV2: _c, ...sin } = estado; return sin })(), CODIGOS_EVIDENCIA_PIE_V2.AUSENTE],
    ['copia invalidada (pendiente de releer)', actualizarEvidenciaPersistidaPieV2(estado, null), CODIGOS_EVIDENCIA_PIE_V2.AUSENTE],
    ['copia mal formada', { ...estado, evidenciaPersistidaPieV2: { campos: {} } }, CODIGOS_EVIDENCIA_PIE_V2.AUSENTE],
    ['numeroLinea duplicado en la copia', conCopia({ ...persistidos, lineas: [linea1, linea2, { ...linea2 }] }), CODIGOS_EVIDENCIA_PIE_V2.LINEA_DUPLICADA],
    ['numeroLinea inválido en la copia', conCopia({ ...persistidos, lineas: [linea1, { ...linea2, numeroLinea: '2' }] }), CODIGOS_EVIDENCIA_PIE_V2.LINEA_INVALIDA],
    ['línea actual sin evidencia persistida', conCopia({ ...persistidos, lineas: [linea1] }), CODIGOS_EVIDENCIA_PIE_V2.LINEA_FALTANTE],
    ['línea persistida ausente del borrador', conCopia({ ...persistidos, lineas: [linea1, linea2, { ...linea2, numeroLinea: 3 }] }), CODIGOS_EVIDENCIA_PIE_V2.LINEA_SOBRANTE],
    ['numeroLinea duplicado en el borrador', conBorrador([...estado.datosDraft.lineas, { ...estado.datosDraft.lineas[1] }]), CODIGOS_EVIDENCIA_PIE_V2.LINEA_DUPLICADA],
  ]
  for (const [nombre, caso, codigo] of casos) {
    assert.throws(() => revisionDe(caso), (error) => (
      error instanceof RevisionDocumentoComprasStateError && error.code === codigo
      && error.message === 'La evidencia del documento cargada no es consistente. Recargá la revisión.'
    ), nombre)
  }
})

test('las marcas de borrado (P7C-1D) y la copia de evidencia nunca llegan a la preparación', async () => {
  const revision = revisionDe(interpretarComoTrafigura(estadoConfirmado()))
  const { entrada, ids, respuesta } = escenarioPieV2()
  const solicitudes = []
  const coordinador = crearCoordinadorPieV2({
    preparar: async (solicitud) => {
      solicitudes.push(structuredClone(solicitud))
      return preparacionSinIA({ entrada, operador: solicitud.decisiones, resoluciones: solicitud.resolucionesTributariasOperador })
    },
  })
  for (const { id } of respuesta.observaciones) coordinador.editarDecision(id, decisionIAPieV2(respuesta, id))
  coordinador.quitarDecision(ids.neto)
  await coordinador.asegurarPreparacion(revision)
  assert.deepEqual(coordinador.estado().decisionesQuitadas, [ids.neto])
  assert.equal(await coordinador.aceptarYReverificar(revision), false, 'la marca sigue bloqueando')
  coordinador.editarDecision(ids.neto, decisionIAPieV2(respuesta, ids.neto))
  assert.equal(await coordinador.aceptarYReverificar(revision), true)
  assert.equal(decisionesOperadorPieV2(coordinador.estado()).length, respuesta.observaciones.length)
  assert.ok(solicitudes.length >= 2)
  for (const solicitud of solicitudes) {
    assert.doesNotMatch(JSON.stringify(solicitud), /evidenciaPersistida|quitad/i)
    assert.deepEqual(solicitud.revision, revision)
  }
})
