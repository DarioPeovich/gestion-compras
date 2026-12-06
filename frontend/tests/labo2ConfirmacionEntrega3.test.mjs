import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { analizarPieFiscal } from '../../backend/src/domain/laboratorioIa/contratoCompacta2.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'
import { aplicarDecisionesReviewLabo2, construirVistaReview, decisionesIniciales, motivoBloqueoReview } from '../src/components/labo2/labo2ReviewEstado.js'
import {
  construirCuerpoConfirmacionEjecucion, decisionesConfirmadasDeLaEjecucion, motivoIngresoBloqueado,
} from '../src/components/labo2/revisionLabo2Persistencia.js'
import { confirmarInterpretacionLabo2 } from '../src/services/laboratorio2Service.js'

// Entrega 3: el pie fiscal estructurado de COMPACTA_2 llega al DTO de NuevoComprobante, la confirmación se liga a la ejecución y las
// decisiones del operador prevalecen. Sin red ni OpenAI.

const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
const TIPO = { id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }
const TIPOS_IVA = [0, 10.5, 21].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const TRIBUTOS = [{ tributosSubTablaID: 9, tributosTablaID: 1, tributoNombre: 'Percepción IIBB', tributoNombreAbrev: 'PIIBB', tributoAfipId: null, tributoTablaDescripcion: 'IIBB' }]
const ROLES = [{ tributosRolesID: 2, nombre: 'Percepción' }]
const FICHAS = { 1: { articulos_id: 1, descripcion: 'Artículo SES', cod_ses: 'S-1', es_combustible: false, precio_costo: 80, relacion_existe: false } }

const renglon = { numeroLinea: 1, articuloSesId: 1, cantidadFisica: '2', costoUnitarioFisico: '50', netoLinea: '100.00', impuestoInterno: '10.00', importesDocumentales: [], explicacion: '', incertidumbres: [] }
const concepto = (extra) => ({ ordenAparicion: 1, etiqueta: 'Concepto', clase: 'NETO_GRAVADO', alicuota: null, base: null, importe: '100.00', origenImporte: 'OBSERVADO', tratamiento: 'NO_REGISTRAR', relacionConRenglones: 'SIN_RELACION', importeEnRenglones: null, evidencia: '', ...extra })
const PIE_LIMPIO = [
  concepto(),
  concepto({ ordenAparicion: 2, etiqueta: 'Impuestos internos', clase: 'IMPUESTO_INTERNO', importe: '10.00', tratamiento: 'REGISTRAR', relacionConRenglones: 'INCLUIDO_EN_RENGLONES' }),
  concepto({ ordenAparicion: 3, etiqueta: 'IVA 21%', clase: 'IVA', alicuota: '21', base: '100.00', importe: '21.00', tratamiento: 'REGISTRAR' }),
  concepto({ ordenAparicion: 4, etiqueta: 'Percepción IIBB', clase: 'PERCEPCION_IIBB', importe: '5.00', tratamiento: 'REGISTRAR' }),
]
const entrada = (extra = {}) => ({
  observadoEnDocumento: {
    comprobante: { tipo: 'FACTURA A', puntoVenta: '0001', numero: '00000001' },
    renglones: [{ numeroLinea: 1, codigoImpreso: 'A', descripcionImpresa: 'Artículo', cantidadImpresa: '1', clasificacion: 'ARTICULO' }],
    ...extra,
  },
  conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 1, maestro: { alicuotaIva: '21', esCombustible: false } }] },
  confirmadoPorOperador: { renglones: [{ numeroLinea: 1, articuloSesId: 1, packCompraConfirmadoRevision: '2.000000', modoFacturacion: null, unidadesPorPackConfirmadas: null }] },
})
const fuente = ({ conceptos = PIE_LIMPIO, total = '136.00', origenTotal = 'OBSERVADO', observaciones = [], extra = {}, entradaExtra } = {}) => ({
  caso: 'Prueba', ejecucionId: 'e2', metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, entrada: entrada(entradaExtra),
  contrato: { familia: 'COMPACTA_2', prompt: 'LABORATORIO_2_PROMPT_7_VOCABULARIO', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2' },
  respuesta: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', renglones: [renglon], pieFiscal: { totalImpreso: total, origenTotal, conceptos, incertidumbres: [] }, observaciones },
  ...extra,
})
// El documento no informa un total propio: el total sale del pie estructurado.
// La hidratación consume la proyección fiscal que SES ya verificó en el servidor (verificacionSes.pieFiscal.proyeccion): se calcula con la misma función.
const conVerificacion = (f) => (f.respuesta?.version !== 'LABORATORIO_2_RESPUESTA_COMPACTA_2' || f.verificacionSes?.pieFiscal?.proyeccion != null ? f : {
  ...f, verificacionSes: { ...(f.verificacionSes ?? {}), pieFiscal: { ...(f.verificacionSes?.pieFiscal ?? {}), proyeccion: analizarPieFiscal({ json: f.respuesta }).proyeccion } },
})
const dtoDe = (f, fichas = FICHAS) => crearDtoNuevoComprobanteDesdeLaboratorio2({
  fuente: conVerificacion(f), documento: { id: 'd1', comprobante: { letra: 'A', fechaEmision: '2026-11-01' } }, proveedor: { id: 7, razon_social: 'Proveedor SA', cuit: '30-00000000-0' },
  articulosPorId: fichas, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-13'),
})

test('el pie estructurado llega al DTO: cantidades, costos, impuestos, IVA, percepciones y total documental', () => {
  const dto = dtoDe(fuente({ observaciones: ['El pie suma 999 de subtotal impreso de 999, 999 de IVA y 999 de impuestos internos.'] }))
  const [item] = dto.formulario.items
  assert.equal(dto.formulario.items.length, 1)
  assert.deepEqual([item.cantidad, item.precio_costo, item.imp_interno_monto, item.hfsql_articulos_id], [2, 50, 5, 1])
  assert.equal(dto.formulario.totalManual, 136, 'total documental desde el pie estructurado')
  assert.equal(dto.formulario.pieOtros.imp_interno, 10)
  assert.deepEqual(dto.formulario.ivaFilas.map((fila) => [fila.alicuota, fila.base_imponible, fila.importe_iva]), [[21, 100, 21]], 'IVA estructurado, no el texto libre de las observaciones')
  assert.deepEqual(dto.formulario.tributosAdicionales.map((t) => [t.claveConcepto, t.importe, t.tributoSesId, t.origen]), [['labo2:pie-4', 5, null, 'LABORATORIO_2_COMPACTA_2']], 'la percepción queda sin identidad SES para que la elija el operador')
  assert.equal(dto.origen, 'LABORATORIO_2_COMPACTA_2')
  assert.ok(!dto.advertencias.some(({ codigo }) => codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL'), 'el pie cierra')
  assert.ok(dto.advertencias.some(({ codigo }) => codigo === 'TRIBUTO_REQUIERE_OPERADOR'))
})

test('un IVA con dos alícuotas genera una fila por alícuota y un concepto sin base ni alícuota vuelve a la fila única', () => {
  const dosAlicuotas = [
    concepto(), concepto({ ordenAparicion: 2, etiqueta: 'IVA 21%', clase: 'IVA', alicuota: '21', base: '80.00', importe: '16.80', tratamiento: 'REGISTRAR' }),
    concepto({ ordenAparicion: 3, etiqueta: 'IVA 10,5%', clase: 'IVA', alicuota: '10.5', base: '20.00', importe: '2.10', tratamiento: 'REGISTRAR' }),
  ]
  const dto = dtoDe(fuente({ conceptos: dosAlicuotas, total: '118.90' }))
  assert.deepEqual(dto.formulario.ivaFilas.map((fila) => [fila.alicuota, fila.importe_iva]).sort((x, y) => x[0] - y[0]), [[10.5, 2.1], [21, 16.8]])
  const incompleto = dtoDe(fuente({ conceptos: [concepto(), concepto({ ordenAparicion: 2, clase: 'IVA', alicuota: null, base: null, importe: '21.00', tratamiento: 'REGISTRAR' })], total: '121.00' }))
  assert.equal(incompleto.formulario.ivaFilas.length, 1)
  assert.equal(incompleto.formulario.ivaFilas[0].importe_iva, 21)
})

test('sin duplicaciones: una percepción impresa como renglón y en el pie es un solo tributo', () => {
  const f = fuente({
    entradaExtra: {
      renglones: [
        { numeroLinea: 1, codigoImpreso: 'A', descripcionImpresa: 'Artículo', cantidadImpresa: '1', clasificacion: 'ARTICULO' },
        { numeroLinea: 2, codigoImpreso: null, descripcionImpresa: 'Percepción IIBB', cantidadImpresa: null, clasificacion: 'FISCAL' },
      ],
      pie: { conceptos: [{ claveConcepto: 'pie:iibb', descripcionImpresa: 'Percepción IIBB', importe: '5.00' }] },
    },
  })
  f.respuesta.renglones = [renglon, { numeroLinea: 2, articuloSesId: null, cantidadFisica: null, costoUnitarioFisico: null, netoLinea: null, impuestoInterno: null, importesDocumentales: [{ concepto: 'importe', columna: 'IMPORTE', valor: '5.00' }], explicacion: '', incertidumbres: [] }]
  const dto = dtoDe(f)
  assert.deepEqual(dto.formulario.tributosAdicionales.map((t) => [t.claveConcepto, t.importe]), [['pie:iibb', 5]])
  assert.equal(dto.metadataDocumental.conceptosFiscalesLaboratorio2.length, 1)
  assert.equal(dto.formulario.totalManual, 136)
})

test('Lincoln-like: si el pie no concilia la discrepancia queda visible, no se corrige ni se inventa un tributo', () => {
  // Componentes (100 + 21 + 10 + 20 de percepción) = 151 contra un total impreso de 136: el excedente no rompe ni se absorbe.
  const conceptos = [...PIE_LIMPIO.slice(0, 3), concepto({ ordenAparicion: 4, etiqueta: 'Percepción IIBB', clase: 'PERCEPCION_IIBB', importe: '20.00', tratamiento: 'REGISTRAR' })]
  const dto = dtoDe(fuente({ conceptos }))
  assert.equal(dto.formulario.totalManual, 136, 'el total impreso no se toca')
  assert.equal(dto.formulario.tributosAdicionales.length, 1)
  assert.equal(dto.formulario.tributosAdicionales[0].importe, 20)
  const diferencia = dto.advertencias.find(({ codigo }) => codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL')
  assert.ok(diferencia, 'la diferencia se informa')
  assert.match(diferencia.mensaje, /15\.00/)
  const sinTributos = dtoDe(fuente({ conceptos: PIE_LIMPIO.slice(0, 3), total: '120.00' }))
  assert.equal(sinTributos.formulario.tributosAdicionales.length, 0, 'sin concepto estructurado no se fabrica un tributo residual')
  assert.match(sinTributos.advertencias.find(({ codigo }) => codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL').mensaje, /-11\.00/)
})

test('un concepto con tratamiento INDETERMINADO o importe incierto no se agrega: se informa', () => {
  const conceptos = [...PIE_LIMPIO.slice(0, 3), concepto({ ordenAparicion: 4, etiqueta: 'Percepción', clase: 'PERCEPCION_IIBB', importe: '5.00', tratamiento: 'INDETERMINADO' }), concepto({ ordenAparicion: 5, clase: 'OTRO_TRIBUTO', importe: null, origenImporte: 'INCIERTO', tratamiento: 'REGISTRAR' })]
  const dto = dtoDe(fuente({ conceptos }))
  assert.equal(dto.formulario.tributosAdicionales.length, 0)
  assert.match(dto.advertencias.find(({ codigo }) => codigo === 'CONCEPTO_PIE_INDETERMINADO').mensaje, /Percepción.*5\.00/)
})

test('una respuesta COMPACTA_1 se arma como antes (origen, residual y texto libre)', () => {
  const f = { ...fuente(), respuesta: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: [renglon], observaciones: ['El pie suma 100.00 de subtotal, 10.00 de impuestos internos, 21.00 de IVA y 5.00 de percepción.'] } }
  const dto = crearDtoNuevoComprobanteDesdeLaboratorio2({
    fuente: f, documento: { id: 'd1', comprobante: { letra: 'A', fechaEmision: '2026-11-01', total: '136.00' } }, proveedor: { id: 7, razon_social: 'P', cuit: '30-00000000-0' },
    articulosPorId: FICHAS, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-13'),
  })
  assert.equal(dto.origen, 'LABORATORIO_2_COMPACTA_1')
  assert.deepEqual(dto.formulario.tributosAdicionales.map((t) => t.claveConcepto), ['labo2:residual-pie'])
})

test('las decisiones confirmadas del operador prevalecen: son las que se aplican al DTO de NuevoComprobante', () => {
  const f = fuente({ extra: { ejecucionId: 'e2', confirmacionReview: { proveedorId: 7, decisiones: { tributos: { 'labo2:pie-4': { tributoSesId: '9', tributosRolesID: '2' } }, totalCalculadoConfirmado: false } } } })
  const dto = dtoDe(f)
  const confirmadas = decisionesConfirmadasDeLaEjecucion(f)
  const aplicado = aplicarDecisionesReviewLabo2(dto, confirmadas)
  assert.deepEqual([aplicado.formulario.tributosAdicionales[0].tributoSesId, aplicado.formulario.tributosAdicionales[0].tributosRolesID], [9, 2])
  assert.equal(motivoBloqueoReview(dto, confirmadas), null, 'con lo confirmado no queda pendiente')
  assert.notEqual(motivoBloqueoReview(dto, decisionesIniciales()), null, 'sin decisiones el tributo sigue pendiente')
  assert.deepEqual(aplicado.formulario.items, dto.formulario.items, 'las decisiones no alteran cantidades ni costos')
  // Una decisión que el operador cambia en Review se refleja tal cual en lo que se guarda.
  assert.deepEqual(construirCuerpoConfirmacionEjecucion({ decisiones: { tributos: { a: { tributoSesId: '1', tributosRolesID: '2' } }, iva: {}, totalCalculadoConfirmado: true }, proveedorId: '7' }),
    { decisiones: { tributos: { a: { tributoSesId: '1', tributosRolesID: '2' } }, totalCalculadoConfirmado: true }, proveedorId: 7 })
  assert.deepEqual(construirCuerpoConfirmacionEjecucion({ decisiones: { tributos: {}, iva: { b: { alicuota: '21' } } }, proveedorId: null }).decisiones.iva, { b: { alicuota: '21' } })
  const vista = construirVistaReview({ dto: aplicado, fuente: f })
  assert.equal(vista.pieFiscalIa.conceptos.length, 4)
})

test('una ejecución COMPACTA_2 sin confirmar no continúa a NuevoComprobante; COMPACTA_1 sigue como antes', () => {
  assert.match(motivoIngresoBloqueado(fuente({ extra: { confirmacionReview: null } })), /no fue confirmada en Review/)
  assert.equal(motivoIngresoBloqueado(fuente({ extra: { confirmacionReview: { decisiones: {} } } })), null)
  const historica = { respuesta: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1' }, contrato: { familia: 'COMPACTA_1' } }
  assert.equal(motivoIngresoBloqueado(historica), null)
  assert.equal(decisionesConfirmadasDeLaEjecucion(historica), null)
  assert.equal(decisionesConfirmadasDeLaEjecucion({ contrato: { familia: 'COMPACTA_2' }, confirmacionReview: null }), null)
})

test('el servicio confirma con PUT sobre la ejecución concreta y envía sólo las decisiones', async () => {
  const llamadas = []
  const anterior = globalThis.fetch
  globalThis.fetch = async (url, opciones = {}) => {
    llamadas.push({ url: String(url), metodo: opciones.method, cuerpo: JSON.parse(opciones.body) })
    return new Response(JSON.stringify({ ok: true, ejecucionId: 'e 2', confirmacionReview: { decisiones: {} } }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    const resultado = await confirmarInterpretacionLabo2('doc-1', 'e 2', { decisiones: { tributos: {}, totalCalculadoConfirmado: false }, proveedorId: 7 })
    assert.deepEqual(resultado, { decisiones: {} })
  } finally {
    globalThis.fetch = anterior
  }
  assert.equal(llamadas.length, 1)
  assert.match(llamadas[0].url, /\/laboratorio-2\/documentos\/doc-1\/ejecuciones\/e%202\/confirmacion-review$/)
  assert.equal(llamadas[0].metodo, 'PUT')
  assert.deepEqual(llamadas[0].cuerpo, { decisiones: { tributos: {}, totalCalculadoConfirmado: false }, proveedorId: 7 })
})

test('las pantallas: Review liga la confirmación a la ejecución antes de confirmar y reabre con lo confirmado; el ingreso exige la confirmación y no consulta a la IA', async () => {
  const review = await leer('../src/components/labo2/Labo2ReviewPage.jsx')
  assert.match(review, /await confirmarInterpretacionLabo2\(documentoId/, 'la confirmación se liga a la ejecución')
  assert.doesNotMatch(review, /confirmarRevision\(documentoId/, 'y no confirma el documento productivo')
  assert.match(review, /decisionesConfirmadasDeLaEjecucion\(fuente\)/)
  const ingreso = await leer('../src/components/labo2/IngresoLabo2ComprobantePage.jsx')
  assert.match(ingreso, /motivoIngresoBloqueado\(estado\.fuente\)/)
  assert.match(ingreso, /decisionesConfirmadasDeLaEjecucion\(estado\.fuente\)/)
  assert.match(ingreso, /fuenteGuardada: fuente/, 'una sola lectura de la fuente: la misma ejecución arma el DTO')
  for (const pantalla of [review, ingreso]) assert.doesNotMatch(pantalla, /consultarLabo2/)
})
