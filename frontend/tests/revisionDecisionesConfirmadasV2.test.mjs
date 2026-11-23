import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  DUPLICADO_ESTADOS,
  VINCULO_PIE_INFORMACION_ADICIONAL,
  actualizarConceptoPieObservado,
  cambiarResolucionConceptoPieFactura,
  columnasDetallePuedenAvanzar,
  construirPayloadConfirmacion,
  crearEstadoActualizacionArticuloProveedor,
  crearEstadoDuplicado,
  crearEstadoRevision,
  decidirConceptoPieObservado,
  materializarColumnasDetalleConfirmadas,
  mensajePendientePasoWizard,
  pieObservadoPuedeAvanzar,
  preguntasPieObservado,
  reinterpretarColumnaDetalle,
  resolverTotalesEstructuralesClaros,
  totalesComprobantePuedenAvanzar,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

// Etapa 3.2: al confirmar, Review materializa TODAS las decisiones aceptadas (snapshot completo de
// columnas y contrato del pie observado) en una copia del borrador, sin completar nada desde OCR.

const COLUMNAS_OCR = [
  [1, 'Código', 'CODIGO'],
  [2, 'Descripción', 'DESCRIPCION'],
  [3, 'Cant', 'CANTIDAD'],
  [4, 'P.UNIT', 'PRECIO_UNITARIO_LISTA'],
  [5, 'Importe', 'NETO_LINEA'],
]
const PIE_OCR = [
  [1, 'SUBTOTAL', '100.00', 'NETO_GRAVADO'],
  [2, 'Percepción IIBB', '3.00', null],
  [3, 'TOTAL', '124.00', 'TOTAL_COMPROBANTE'],
  [4, 'Son pesos', null, null],
]

const crearDatos = ({ columnas = COLUMNAS_OCR, pie = PIE_OCR } = {}) => resolverTotalesEstructuralesClaros({
  schemaVersion: 'compras_documento_v2',
  estructuraColumnasDetalle: columnas.map(([ordenColumna, encabezadoObservado, semantica]) => ({
    ordenColumna, encabezadoObservado, semantica,
  })),
  estructuraColumnasEconomicas: [
    { ordenColumna: 4, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA', clasificacionSemantica: 'DIRECTA', fundamento: null },
  ],
  conceptosPieObservados: pie.map(([orden, etiquetaObservada, valorDecimal, semantica]) => ({
    orden, etiquetaObservada, valorObservado: valorDecimal, valorDecimal, semantica,
  })),
  totalesExtraidos: { netoGravado: '100.00', netoNoGravado: null, exento: null, iva: '21.00', total: '124.00', tributosTotalesExtraidos: [] },
  tributosGlobalesExtraidos: [{ codigoObservado: null, descripcionObservada: 'Percepción IIBB', importe: '3.00' }],
  ivaExtraido: [],
  lineas: [{
    numeroLinea: 1,
    tipoLinea: 'ARTICULO',
    resolucionArticulo: { articuloId: 5072, esCombustible: false },
    extraido: {
      cantidad: '1.000',
      valoresColumnasDetalleObservados: columnas.map(([ordenColumna]) => ({ ordenColumna, valorObservado: '1', valorDecimal: '1' })),
      valoresEconomicosObservados: [{ ordenColumna: 4, valorObservado: '100.00', valorDecimal: '100.00' }],
    },
    resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesConfirmada: '1.000000' },
  }],
})

// El operador resolvió el tributo del pie con un tributo y rol SES del catálogo local.
const conTributoResuelto = (estado) => cambiarResolucionConceptoPieFactura(estado, 'tributosGlobalesExtraidos:0', {
  claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null,
  tributoSesId: 31, tributosRolesID: 7,
})

const crearEstado = (datos = crearDatos(), extra = {}) => conTributoResuelto({
  datosDraft: datos,
  reglasEconomicas: {},
  tipo: { confirmado: true, seleccionado: { id: 10, descripAbrev: 'FacCmp_A' } },
  proveedor: { confirmado: true, seleccionado: { id: 149 } },
  lineas: {
    1: {
      confirmado: true,
      seleccionado: { articuloId: 5072 },
      origenSeleccion: 'BUSQUEDA_MANUAL',
      reemplazoMappingAceptado: false,
      maestroArticuloProveedor: { esCombustible: false, relacionExiste: true, packCompra: '1.000000' },
      actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
      resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesConfirmada: '1.000000' },
    },
  },
  resolucionCantidadDocumento: null,
  ...extra,
})

const payload = (estado) => construirPayloadConfirmacion({
  documento: { updatedAt: '2026-10-10T10:00:00.000Z' },
  estado,
  duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
})

// ═════════════ Columnas ═════════════
test('OCR correcto aceptado sin cambios: el payload materializa el snapshot completo sin mutar el borrador', () => {
  const estado = crearEstado()
  const original = structuredClone(estado.datosDraft)
  const { datos } = payload(estado)
  assert.deepEqual(datos.interpretacionColumnasDetalleConfirmada, {
    version: 1,
    columnas: COLUMNAS_OCR.map(([ordenColumna, , semantica]) => ({ ordenColumna, semantica })),
  })
  assert.deepEqual(estado.datosDraft, original, 'el estado de Review no cambia')
  assert.notEqual(datos, estado.datosDraft)
})

test('una columna cambiada por el operador se materializa con la semántica corregida', () => {
  const corregido = reinterpretarColumnaDetalle(crearDatos(), 4, 'PRECIO_UNITARIO_FINAL')
  // El borrador sólo registró la columna cambiada; el payload agrega las aceptadas sin cambios.
  assert.equal(corregido.interpretacionColumnasDetalleConfirmada.columnas.length, 1)
  const { datos } = payload(crearEstado(corregido))
  assert.deepEqual(datos.interpretacionColumnasDetalleConfirmada.columnas.map((c) => c.semantica), [
    'CODIGO', 'DESCRIPCION', 'CANTIDAD', 'PRECIO_UNITARIO_FINAL', 'NETO_LINEA',
  ])
})

test('NO_APLICA queda confirmada explícitamente', () => {
  const datos = reinterpretarColumnaDetalle(crearDatos(), 1, 'NO_APLICA')
  const snapshot = payload(crearEstado(datos)).datos.interpretacionColumnasDetalleConfirmada
  assert.deepEqual(snapshot.columnas[0], { ordenColumna: 1, semantica: 'NO_APLICA' })
  assert.equal(snapshot.columnas.length, COLUMNAS_OCR.length)
})

test('una columna sin decisión no se completa desde OCR: el gate bloquea y el payload no se construye', () => {
  const sinSemantica = crearDatos({ columnas: [...COLUMNAS_OCR.slice(0, 4), [5, 'Importe', null]] })
  assert.equal(columnasDetallePuedenAvanzar(sinSemantica), false)
  assert.throws(() => payload(crearEstado(sinSemantica)), /Confirmá la interpretación de la columna “Importe”/)
  const decidida = reinterpretarColumnaDetalle(sinSemantica, 5, 'NETO_LINEA')
  assert.equal(columnasDetallePuedenAvanzar(decidida), true)
  assert.equal(payload(crearEstado(decidida)).datos.interpretacionColumnasDetalleConfirmada.columnas[4].semantica, 'NETO_LINEA')
})

test('una columna anónima con datos nunca se materializa', () => {
  const conAnonima = crearDatos({ columnas: [...COLUMNAS_OCR, [6, '', 'DESCRIPCION']] })
  const snapshot = materializarColumnasDetalleConfirmadas(crearEstado(conAnonima))
  assert.deepEqual(snapshot.columnas.map((c) => c.ordenColumna), [1, 2, 3, 4, 5])
})

test('una columna tributaria resuelta por su regla se materializa como TRIBUTO_LINEA', () => {
  const datos = crearDatos({ columnas: [...COLUMNAS_OCR, [6, 'IMP INT', 'TRIBUTO_LINEA']] })
  datos.estructuraColumnasEconomicas.push({
    ordenColumna: 6, encabezadoObservado: 'IMP INT', semantica: 'TRIBUTO_LINEA', clasificacionSemantica: 'DIRECTA', fundamento: null,
  })
  const sinRegla = crearEstado(datos)
  assert.throws(() => payload(sinRegla), /IMP INT/)
  const conRegla = crearEstado(datos, {
    reglasEconomicas: { IMP_INTERNO: { version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'UNITARIO_DOCUMENTAL' } },
  })
  assert.deepEqual(payload(conRegla).datos.interpretacionColumnasDetalleConfirmada.columnas[5], { ordenColumna: 6, semantica: 'TRIBUTO_LINEA' })
})

// ═════════════ Pie observado ═════════════
test('una etiqueta estructural propuesta por OCR y aceptada queda vinculada en el contrato', () => {
  const estado = crearEstado()
  const [subtotal] = preguntasPieObservado(estado.datosDraft)
  assert.equal(subtotal.propuesta, 'ESTRUCTURAL:NETO_GRAVADO')
  assert.equal(subtotal.decidida, false)
  assert.equal(subtotal.resuelta, true)
  assert.deepEqual(payload(estado).datos.interpretacionPieObservadoConfirmada, {
    version: 1,
    conceptos: [
      { orden: 1, etiquetaObservada: 'SUBTOTAL', clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO' },
      { orden: 2, etiquetaObservada: 'Percepción IIBB', clasificacion: 'TRIBUTO', conceptoEstructural: null, claveConcepto: 'tributosGlobalesExtraidos:0' },
      { orden: 3, etiquetaObservada: 'TOTAL', clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE' },
    ],
  })
  // Un importe impreso sin valor ("Son pesos") no crea una obligación.
  assert.equal(preguntasPieObservado(estado.datosDraft).some((p) => p.orden === 4), false)
})

test('la corrección del operador se persiste: vínculo distinto o resolución corregida del concepto', () => {
  const informacion = decidirConceptoPieObservado(crearEstado(), 1, VINCULO_PIE_INFORMACION_ADICIONAL)
  assert.deepEqual(payload(informacion).datos.interpretacionPieObservadoConfirmada.conceptos[0], {
    orden: 1, etiquetaObservada: 'SUBTOTAL', clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, claveConcepto: null,
  })
  // Corregir la resolución del concepto vinculado cambia la clasificación aceptada de la etiqueta.
  const exento = cambiarResolucionConceptoPieFactura(crearEstado(), 'ESTRUCTURAL:NETO_GRAVADO', {
    claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'EXENTO',
    tributoSesId: null, tributosRolesID: null,
  })
  assert.equal(payload(exento).datos.interpretacionPieObservadoConfirmada.conceptos[0].conceptoEstructural, 'EXENTO')
})

test('dos etiquetas con la misma semántica OCR no se proponen: el operador decide cada una', () => {
  const pie = [...PIE_OCR, [5, 'NETO MERCADERIA', '100.00', 'NETO_GRAVADO']]
  const estado = crearEstado(crearDatos({ pie }))
  const preguntas = preguntasPieObservado(estado.datosDraft)
  assert.deepEqual(preguntas.filter((p) => p.semanticaOcr === 'NETO_GRAVADO').map((p) => [p.propuesta, p.resuelta]), [
    [null, false], [null, false],
  ])
  assert.equal(pieObservadoPuedeAvanzar(estado.datosDraft), false)
  assert.equal(totalesComprobantePuedenAvanzar(estado.datosDraft), false)
  assert.match(mensajePendientePasoWizard({ paso: 'TOTALES_COMPROBANTE', estado }), /Indicá qué representa “SUBTOTAL”/)
  assert.throws(() => payload(estado), /Indicá qué representa “SUBTOTAL”/)

  let decidido = decidirConceptoPieObservado(estado, 1, 'ESTRUCTURAL:NETO_GRAVADO')
  decidido = decidirConceptoPieObservado(decidido, 5, VINCULO_PIE_INFORMACION_ADICIONAL)
  assert.equal(totalesComprobantePuedenAvanzar(decidido.datosDraft), true)
  const conceptos = payload(decidido).datos.interpretacionPieObservadoConfirmada.conceptos
  assert.deepEqual(conceptos.map((c) => [c.orden, c.clasificacion, c.conceptoEstructural]), [
    [1, 'ESTRUCTURAL', 'NETO_GRAVADO'], [2, 'TRIBUTO', null], [3, 'ESTRUCTURAL', 'TOTAL_COMPROBANTE'], [5, 'INFORMACION_ADICIONAL', null],
  ])
})

test('un vínculo a un concepto todavía sin resolver bloquea; una decisión obsoleta vuelve a la propuesta', () => {
  const sinResolverTributo = { ...crearEstado(), datosDraft: { ...crearEstado().datosDraft, resolucionesPieFactura: crearEstado().datosDraft.resolucionesPieFactura.filter((r) => r.tipoResolucion !== 'TRIBUTO_SES') } }
  assert.equal(preguntasPieObservado(sinResolverTributo.datosDraft)[1].resuelta, false)
  assert.throws(() => payload(sinResolverTributo), /Percepción IIBB/)

  const decidido = decidirConceptoPieObservado(crearEstado(), 1, VINCULO_PIE_INFORMACION_ADICIONAL)
  const editado = {
    ...decidido,
    datosDraft: actualizarConceptoPieObservado({ datos: decidido.datosDraft, orden: 1, campo: 'etiquetaObservada', valor: 'SUB TOTAL' }),
  }
  const [subtotal] = preguntasPieObservado(editado.datosDraft)
  assert.equal(subtotal.decidida, false, 'la decisión sobre otra etiqueta no sigue vigente')
  assert.equal(subtotal.vinculo, 'ESTRUCTURAL:NETO_GRAVADO')
  assert.equal(payload(editado).datos.interpretacionPieObservadoConfirmada.conceptos[0].etiquetaObservada, 'SUB TOTAL')
})

test('al reabrir una revisión confirmada, el contrato persistido se reconstruye idéntico', () => {
  const confirmado = payload(decidirConceptoPieObservado(crearEstado(), 1, VINCULO_PIE_INFORMACION_ADICIONAL)).datos
  const reabierto = crearEstado(confirmado)
  assert.ok(preguntasPieObservado(reabierto.datosDraft).every((p) => p.decidida && p.resuelta))
  const nuevo = payload(reabierto).datos
  assert.deepEqual(nuevo.interpretacionPieObservadoConfirmada, confirmado.interpretacionPieObservadoConfirmada)
  assert.deepEqual(nuevo.interpretacionColumnasDetalleConfirmada, confirmado.interpretacionColumnasDetalleConfirmada)
})

test('abrir un documento histórico no le agrega contratos; confirmarlo los materializa', () => {
  const historico = crearDatos()
  const abierto = crearEstadoRevision({ datos: structuredClone(historico), sugerencias: {} })
  assert.equal(Object.hasOwn(abierto.datosDraft, 'interpretacionColumnasDetalleConfirmada'), false)
  assert.equal(Object.hasOwn(abierto.datosDraft, 'interpretacionPieObservadoConfirmada'), false)
  const { datos } = payload(crearEstado(abierto.datosDraft))
  assert.equal(datos.interpretacionColumnasDetalleConfirmada.columnas.length, COLUMNAS_OCR.length)
  assert.equal(datos.interpretacionPieObservadoConfirmada.conceptos.length, 3)
})

test('un documento V2 sin pie observado material ni estructura de columnas no agrega contratos', () => {
  const datos = crearDatos({ pie: [[1, 'Son pesos', null, null]] })
  delete datos.estructuraColumnasDetalle
  const { datos: confirmados } = payload(crearEstado(datos))
  assert.equal(Object.hasOwn(confirmados, 'interpretacionPieObservadoConfirmada'), false)
  assert.equal(Object.hasOwn(confirmados, 'interpretacionColumnasDetalleConfirmada'), false)
})

// ═════════════ Origen de la propuesta ═════════════
test('el contrato no depende de si la propuesta vino del OCR, de un perfil LOCAL o de IA', () => {
  const conFundamento = (datos, clasificacionSemantica, fundamento) => {
    datos.estructuraColumnasEconomicas[0] = { ...datos.estructuraColumnasEconomicas[0], clasificacionSemantica, fundamento }
    return datos
  }
  // OCR: la semántica y la propuesta del pie provienen de la extracción.
  const ocr = crearEstado(conFundamento(crearDatos(), 'DIRECTA', null))
  // LOCAL: el OCR no reconoció el pie; la interpretación propuesta por el perfil fue aceptada.
  const sinSemanticaPie = crearDatos({ pie: PIE_OCR.map(([orden, etiqueta, valor]) => [orden, etiqueta, valor, null]) })
  let local = crearEstado(conFundamento(sinSemanticaPie, 'INFERIDA_DOCUMENTO', 'Propuesta del perfil local.'))
  local = decidirConceptoPieObservado(local, 1, 'ESTRUCTURAL:NETO_GRAVADO')
  local = decidirConceptoPieObservado(local, 3, 'ESTRUCTURAL:TOTAL_COMPROBANTE')
  // IA: la columna fue sugerida por la asistencia contextual y el operador la aceptó.
  const ia = crearEstado(conFundamento(crearDatos(), 'INFERIDA_DOCUMENTO', 'Sugerencia de IA aceptada.'))
  const variantes = [ocr, local, ia].map((estado) => {
    const { datos: confirmados } = payload(estado)
    return JSON.stringify([confirmados.interpretacionColumnasDetalleConfirmada, confirmados.interpretacionPieObservadoConfirmada])
  })
  assert.equal(new Set(variantes).size, 1)
  assert.doesNotMatch(variantes[0], /OCR|LOCAL|"IA"|origen/)
})

// ═════════════ Mismo contrato en frontend y backend ═════════════
test('lo que Review materializa es exactamente lo que la confirmación backend considera vigente', async () => {
  const {
    evaluarPieObservadoConfirmado, evaluarSnapshotColumnasConfirmado,
  } = await import('../../backend/src/utils/decisionesInterpretacionRevision.js')
  const pie = [...PIE_OCR, [5, 'NETO MERCADERIA', '100.00', 'NETO_GRAVADO']]
  let dosNetos = crearEstado(crearDatos({ pie }))
  dosNetos = decidirConceptoPieObservado(dosNetos, 1, 'ESTRUCTURAL:NETO_GRAVADO')
  dosNetos = decidirConceptoPieObservado(dosNetos, 5, VINCULO_PIE_INFORMACION_ADICIONAL)
  const escenarios = [
    crearEstado(),
    crearEstado(reinterpretarColumnaDetalle(crearDatos(), 1, 'NO_APLICA')),
    crearEstado(crearDatos({ columnas: [...COLUMNAS_OCR, [6, '', 'DESCRIPCION']] })),
    decidirConceptoPieObservado(crearEstado(), 1, VINCULO_PIE_INFORMACION_ADICIONAL),
    dosNetos,
  ]
  for (const estado of escenarios) {
    const { datos } = payload(estado)
    assert.equal(evaluarSnapshotColumnasConfirmado(datos).estado, 'VIGENTE')
    assert.equal(evaluarPieObservadoConfirmado(datos).estado, 'VIGENTE')
  }
})

// ═════════════ Wiring ═════════════
test('Review presenta los conceptos impresos del pie en el Wizard y en la revisión completa', async () => {
  const fuente = await readFile(new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url), 'utf8')
  assert.equal(fuente.match(/<SESConceptosPieObservados/g)?.length, 2)
  assert.match(fuente, /decidirConceptoPieObservado\(actual, orden, vinculo\)/)
  const componente = await readFile(new URL('../src/components/documentos/SESConceptosPieObservados.jsx', import.meta.url), 'utf8')
  assert.match(componente, /VINCULO_PIE_INFORMACION_ADICIONAL/)
  assert.doesNotMatch(componente, /semanticaOcr/, 'la vista no expone la semántica OCR como decisión')
})
