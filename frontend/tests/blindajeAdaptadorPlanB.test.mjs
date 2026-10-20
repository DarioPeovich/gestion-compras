import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { crearPrecargaComprobanteDesdeDocumento } from '../src/services/adaptadorDocumentoComprobante.js'
import {
  aceptarSugerenciaContextual,
  descartarSugerenciaContextual,
  registrarSugerenciaContextual,
} from '../src/components/documentos/revisionDocumentoComprasState.js'
import {
  RESULTADOS_SOLICITUD,
  crearControladorSugerenciaContextual,
} from '../src/components/documentos/sugerenciaContextualFlujo.js'
import { evaluarActualizacionCosto } from '../src/utils/actualizacionCostoComprobante.js'
import { crearGrupoDescuentos } from '../src/utils/descuentosComercialesAbsorbidos.js'

// ETAPA 0 — Blindaje del contrato que recibe NuevoComprobante y del plan B sin IA contextual.
// El adaptador sólo transporta lo que Review confirmó con el evaluador SES; no reinterpreta, no
// recalcula costos y no lleva rastro de una respuesta de IA.

const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
const tipo = { id: 10, descripcion: 'Factura Compra A', descrip_abrev: 'FacCmp_A' }
const tiposIva = [{ ivaTiposID: 5, alicuota: 21, descripcion: 'IVA 21%' }]
const proveedor = { id: 20, razon_social: 'Proveedor SES', cuit: '30700834979' }
const ficha = (id, overrides = {}) => ({
  articulos_id: id, descripcion: `Artículo SES ${id}`, cod_barras: `779${id}`, cod_proveedor: `P-${id}`,
  cod_ses: String(id), pack_cantidad: 1, pack_compra: 12, precio_costo: 1, IvaTiposID: 5, alicuota_iva: 21,
  es_combustible: false, imp_transf_comb: 0, imp_dioxido_carbono: 0, imp_interno_monto: 0, ...overrides,
})
const confirmada = (valorUnitarioSesConfirmado) => ({ estado: 'CONFIRMADA', valorUnitarioSesConfirmado })
const resolucion = ({ precio, ajuste = '0.000000', impInterno = '0.000000', icl, idc }) => ({
  precioCosto: confirmada(precio),
  ...(icl == null ? { impInterno: confirmada(impInterno) } : { icl: confirmada(icl), idc: confirmada(idc) }),
  ajustePrecisionNeto: { estado: 'CONFIRMADA', valorConfirmado: ajuste },
})
const articulo = (numeroLinea, articuloId, { cantidad, cantidadSes, netoLinea, extraido = {}, economia, esCombustible = false }) => ({
  numeroLinea,
  tipoLinea: 'ARTICULO',
  extraido: {
    codigoProveedor: null, descripcion: 'Descripción documental', unidad: 'UN', cantidad,
    precioUnitarioLista: null, descuentoPorcentaje: null, descuentoImporte: null,
    // El precio final impreso no participa en V2: se deja un valor imposible para comprobarlo.
    precioUnitarioFinal: '999999.000000', netoLinea, ivaAlicuota: '21.00', ivaImporte: null, tributosExtraidos: [],
    ...extraido,
  },
  resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesPropuesta: null, cantidadSesConfirmada: cantidadSes, origen: 'OPERADOR', motivo: null },
  resolucionArticulo: {
    estado: 'RESUELTO', articuloId, codigoSes: String(articuloId), descripcionSes: `Resuelto ${articuloId}`,
    esCombustible, origenMatch: 'SELECCION_OPERADOR',
  },
  actualizacionArticuloProveedor: { actualizarCodigoProveedor: false },
  resolucionEconomica: resolucion(economia),
})
const concepto = (numeroLinea, extraido) => ({
  numeroLinea,
  tipoLinea: 'CONCEPTO',
  extraido: {
    codigoProveedor: null, descripcion: 'Concepto documental', unidad: null, cantidad: null, precioUnitarioLista: null,
    descuentoPorcentaje: null, descuentoImporte: null, precioUnitarioFinal: null, ivaAlicuota: '21.00', ivaImporte: null,
    tributosExtraidos: [], ...extraido,
  },
  resolucionArticulo: { estado: 'NO_APLICA', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null },
})
const documentoV2 = (lineas, { neto, iva, total }) => {
  const datos = {
    schemaVersion: 'compras_documento_v2',
    tipoDocumento: { categoriaExtraida: 'FACTURA', letraExtraida: 'A', codigoSesResuelto: 'FacCmp_A', estadoResolucion: 'RESUELTO' },
    proveedorExtraido: { cuit: '30700834979', razonSocial: 'Texto OCR' },
    proveedorResuelto: { estado: 'RESUELTO', proveedorId: 20 },
    encabezado: {
      fechaEmision: '2026-08-20', fechaVencimiento: '2026-09-20', puntoVenta: 1, numero: 2, periodoFiscal: '08/2026', motivo: null, moneda: 'ARS',
    },
    estructuraColumnasEconomicas: [],
    lineas,
    ivaExtraido: [{ alicuota: '21.00', baseImponible: neto, importe: iva }],
    tributosGlobalesExtraidos: [],
    totalesExtraidos: { netoGravado: neto, netoNoGravado: null, exento: null, iva, tributosTotalesExtraidos: [], total },
    advertencias: [],
  }
  datos.resolucionesPieFactura = ['NETO_GRAVADO', 'IVA_TOTAL', 'TOTAL_COMPROBANTE'].map((conceptoEstructural) => ({
    claveConcepto: `ESTRUCTURAL:${conceptoEstructural}`, tipoResolucion: 'ESTRUCTURAL', conceptoEstructural, tributoSesId: null,
  }))
  return datos
}
// Configuración explícita de destinos tributarios de una empresa (validada por el backend). Los IDs
// son de esta empresa de prueba; el adaptador no les atribuye semántica propia.
const DESTINOS_EMPRESA_A = Object.freeze({
  ICL: { estado: 'CONFIGURADO', tributoSesId: 8, tributosRolesID: 1 },
  IDC: { estado: 'CONFIGURADO', tributoSesId: 9, tributosRolesID: 1 },
  IMP_INTERNO: { estado: 'CONFIGURADO', tributoSesId: 4, tributosRolesID: 1 },
})
const precargar = (datos, articulosPorId, opciones = {}) => crearPrecargaComprobanteDesdeDocumento({
  documento: { id: 'doc-1', estado: 'PENDIENTE' }, datos, tiposComprobante: [tipo], tiposIva, proveedor,
  articulosPorId, destinosTributarios: DESTINOS_EMPRESA_A, generarUid: (linea) => `uid-${linea.numeroLinea}`, ahora: new Date(2026, 7, 25), ...opciones,
})

// Casos generales con la forma de los cuatro formatos protegidos (sin nombres de proveedor en el código).
const casoPrecioMenosImpInterno = () => documentoV2([
  articulo(1, 101, { cantidad: '6', cantidadSes: '6.000000', netoLinea: '6000.00', economia: { precio: '1000.000000', impInterno: '200.000000' } }),
], { neto: '6000.00', iva: '1260.00', total: '8460.00' })
const casoPresentacion = () => documentoV2([
  // 2 presentaciones impresas × 12 unidades = 24 unidades SES; el precio unitario SES lo calculó el evaluador.
  articulo(1, 102, { cantidad: '2', cantidadSes: '24.000000', netoLinea: '10907.04', economia: { precio: '454.460000' } }),
], { neto: '10907.04', iva: '2290.48', total: '13197.52' })
const casoCombustible = () => documentoV2([
  articulo(1, 103, {
    cantidad: '1000', cantidadSes: '1000.000000', netoLinea: '1500.00', esCombustible: true,
    extraido: { tributosExtraidos: [{ codigoObservado: 'ITC', descripcionObservada: null, baseImponible: null, alicuota: null, importe: '300' }] },
    economia: { precio: '1.500000', icl: '0.300000', idc: '0.050000' },
  }),
], { neto: '1500.00', iva: '315.00', total: '2165.00' })
const casoDescuentosAsociados = () => {
  const datos = documentoV2([
    articulo(1, 104, { cantidad: '6', cantidadSes: '6.000000', netoLinea: '7376.34', economia: { precio: '1051.130000' } }),
    concepto(2, { netoLinea: '-1069.56' }),
    articulo(3, 105, { cantidad: '36', cantidadSes: '36.000000', netoLinea: '22916.16', economia: { precio: '553.810000' } }),
    concepto(4, { netoLinea: '-2979.00' }),
  ], { neto: '26243.94', iva: '5511.23', total: '31755.17' })
  datos.interpretacionDescuentosConfirmada = {
    version: 1, grupos: [crearGrupoDescuentos(datos, 1, [2], 'IA'), crearGrupoDescuentos(datos, 3, [4], 'IA')],
  }
  return datos
}
const fichas = { 101: ficha(101), 102: ficha(102), 103: ficha(103, { es_combustible: true }), 104: ficha(104), 105: ficha(105) }

test('precio menos impuesto interno: llega el costo confirmado por SES, no el precio impreso', () => {
  const [item] = precargar(casoPrecioMenosImpInterno(), fichas).formulario.items
  assert.equal(item.precio_costo, 1000)
  assert.equal(item.imp_interno_monto, 200)
  assert.equal(item.cantidad, 6)
})

test('presentación: la cantidad es la Cantidad SES confirmada y el costo es unitario SES', () => {
  const [item] = precargar(casoPresentacion(), fichas).formulario.items
  assert.equal(item.cantidad, 24)
  assert.equal(item.precio_costo, 454.46)
})

test('combustible: ITC/IDC llegan como unitarios confirmados y reconstruyen el total de línea', () => {
  const [item] = precargar(casoCombustible(), fichas).formulario.items
  assert.equal(item.cantidad, 1000)
  assert.equal(item.precio_costo, 1.5)
  assert.equal(item.icl_unit, 0.3)
  assert.equal(item.idc_unit, 0.05)
  assert.equal(item.importe_icl, 300)
  assert.equal(item.importe_idc, 50)
})

test('descuentos asociados: los renglones absorbidos no generan ítems y el costo es el confirmado', () => {
  const precarga = precargar(casoDescuentosAsociados(), fichas)
  assert.deepEqual(precarga.formulario.items.map((item) => item.hfsql_articulos_id), [104, 105])
  assert.deepEqual(precarga.formulario.items.map((item) => item.precio_costo), [1051.13, 553.81])
  assert.deepEqual(precarga.metadataDocumental.renglonesAbsorbidos, [2, 4])
})

test('V2 no lee el precio impreso, la presentación ni las reglas: sólo la resolución confirmada', () => {
  for (const crear of [casoPrecioMenosImpInterno, casoPresentacion, casoCombustible, casoDescuentosAsociados]) {
    const base = precargar(crear(), fichas).formulario.items
    const alterado = crear()
    for (const linea of alterado.lineas.filter((l) => l.tipoLinea === 'ARTICULO')) {
      linea.extraido.precioUnitarioFinal = null
      linea.extraido.precioUnitarioLista = '12345.000000'
      linea.extraido.cantidad = '777'
      linea.resolucionPresentacion = { estado: 'CONFIRMADA', unidadesPorPresentacion: '999' }
    }
    alterado.reglasEconomicas = { PRECIO_COSTO: { version: 1, tipo: 'COLUMNA', encabezado: 'X', magnitud: 'UNITARIO' } }
    alterado.resolucionCantidadDocumento = { version: 2, semanticaCantidad: 'PACK', ordenColumnaUnidadesPorPresentacion: null }
    const items = precargar(alterado, fichas).formulario.items
    assert.deepEqual(items.map((i) => [i.cantidad, i.precio_costo, i.imp_interno_monto, i.icl_unit, i.idc_unit]),
      base.map((i) => [i.cantidad, i.precio_costo, i.imp_interno_monto, i.icl_unit, i.idc_unit]))
  }
})

test('sin resolución confirmada no hay costo: una propuesta o un número ajeno no alcanzan', () => {
  for (const precioCosto of [
    undefined,
    { estado: 'PROPUESTA', valorUnitarioSesPropuesto: '1000.000000', valorUnitarioSesConfirmado: null },
    { estado: 'AMBIGUA', valorUnitarioSesConfirmado: null },
  ]) {
    const datos = casoPrecioMenosImpInterno()
    if (precioCosto === undefined) delete datos.lineas[0].resolucionEconomica
    else datos.lineas[0].resolucionEconomica.precioCosto = precioCosto
    assert.throws(() => precargar(datos, fichas), (e) => e.codigo === 'RESOLUCION_ECONOMICA_NO_CONFIRMADA')
  }
})

test('un descuento negativo sin asociación ni resolución V2 bloquea la precarga', () => {
  const datos = casoDescuentosAsociados()
  delete datos.interpretacionDescuentosConfirmada
  // Comportamiento vigente: el renglón negativo vuelve a ser un concepto independiente sin contrato.
  assert.throws(() => precargar(datos, fichas),
    (e) => e.codigo === 'DATO_DOCUMENTAL_INCOMPLETO' && /lineas\[2\]\.cantidad/.test(e.message))
})

test('un concepto confirmado se transporta como -99 (contrato vigente) y nunca actualiza costo', () => {
  const datos = documentoV2([
    articulo(1, 101, { cantidad: '6', cantidadSes: '6.000000', netoLinea: '6000.00', economia: { precio: '1000.000000' } }),
    {
      ...concepto(2, { cantidad: '1', netoLinea: null, precioUnitarioLista: '100.00' }),
      resolucionEconomica: {
        precioCosto: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: '100.000000' },
        ajustePrecisionNeto: { estado: 'CONFIRMADA', valorConfirmado: '0.000000' },
        iva: { estado: 'CONFIRMADA', alicuotaConfirmada: '21.000000', ivaTipoIdConfirmado: 5 },
      },
    },
  ], { neto: '6100.00', iva: '1281.00', total: '7381.00' })
  const items = precargar(datos, fichas).formulario.items
  assert.equal(items[1].hfsql_articulos_id, -99)
  assert.equal(items[1].precio_costo, 100)
  assert.equal(items[1].actualizar_costo, false)
})

test('los tributos del pie requieren el ID SES local confirmado; INFORMACION_ADICIONAL no tiene efecto', () => {
  const datos = casoPrecioMenosImpInterno()
  datos.tributosGlobalesExtraidos = [
    { codigoObservado: 'PERC IIBB', descripcionObservada: null, baseImponible: null, alicuota: null, importe: '120.00' },
    { codigoObservado: 'RESUMEN', descripcionObservada: null, baseImponible: null, alicuota: null, importe: '999.00' },
  ]
  datos.totalesExtraidos.total = '8580.00'
  datos.resolucionesPieFactura.push(
    { claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 6, tributosRolesID: 2 },
    { claveConcepto: 'tributosGlobalesExtraidos:1', tipoResolucion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, tributoSesId: null, tributosRolesID: null },
  )
  const catalogo = {
    tributos: [{ tributosSubTablaID: 6, tributosTablaID: 2, tributoNombre: 'Percepción IIBB', tributoNombreAbrev: 'IIBB', tributoAfipId: 7, tributoTablaDescripcion: 'Percepciones' }],
    tributosRoles: [{ tributosRolesID: 2, nombre: 'Percepcion' }],
  }
  const precarga = precargar(datos, fichas, catalogo)
  assert.deepEqual(precarga.formulario.tributosAdicionales.map((t) => [t.tributoSesId, t.importe]), [[6, '120.00']])
  assert.equal(JSON.stringify(precarga.formulario).includes('999'), false, 'INFORMACION_ADICIONAL no aporta importe')

  // Un ID que el catálogo local no conoce no se representa: no hay IDs portables.
  datos.resolucionesPieFactura[3] = { ...datos.resolucionesPieFactura[3], tributoSesId: 4242 }
  assert.throws(() => precargar(datos, fichas, catalogo), (e) => e.codigo === 'TRIBUTO_SES_NO_REPRESENTABLE')
})

test('actualizar costo no puede habilitarse con un costo ausente o cero', () => {
  const item = (precio) => ({ hfsql_articulos_id: 1, precio_costo: precio, actualizar_costo: false })
  for (const precio of [0, null, undefined, -1]) {
    assert.equal(evaluarActualizacionCosto([item(precio)], 0).elegible, false, String(precio))
  }
  assert.equal(evaluarActualizacionCosto([{ ...item(10), hfsql_articulos_id: -99 }], 0).elegible, false)
  assert.equal(evaluarActualizacionCosto([item(10)], 0).elegible, true)
})

const CLAVES_IA = /interpretacionIA|sugerenciaContextual|respuestaIA|confianza|razonamiento|openai|modelo/i
test('el formulario y la metadata no transportan respuesta, confianza ni razonamiento de IA', () => {
  for (const crear of [casoPrecioMenosImpInterno, casoPresentacion, casoCombustible, casoDescuentosAsociados]) {
    const datos = crear()
    // Aunque el documento trajera restos de una sugerencia, no deben llegar a NuevoComprobante.
    datos.sugerenciaContextual = { interpretacionIA: { razonamiento: 'x', confianza: 0.9 } }
    const precarga = precargar(datos, fichas)
    const claves = []
    const recorrer = (valor) => {
      if (valor == null || typeof valor !== 'object') return
      for (const [clave, hijo] of Object.entries(valor)) { claves.push(clave); recorrer(hijo) }
    }
    recorrer(precarga.formulario)
    recorrer(precarga.metadataDocumental)
    assert.deepEqual(claves.filter((clave) => CLAVES_IA.test(clave)), [])
  }
})

// ═════════════ Plan B en Review: la sugerencia es transitoria y nunca decide ═════════════
test('registrar o descartar una sugerencia no toca el documento ni las decisiones manuales', () => {
  const datosDraft = casoPrecioMenosImpInterno()
  const estado = { datosDraft, reglasEconomicas: { PRECIO_COSTO: { version: 1 } }, propuestasEconomicas: [{ numeroLinea: 1 }] }
  const copia = structuredClone(estado)
  const conSugerencia = registrarSugerenciaContextual(estado, { estado: 'NO_APLICABLE', aplicable: false })
  assert.deepEqual(conSugerencia.datosDraft, copia.datosDraft)
  assert.deepEqual(conSugerencia.reglasEconomicas, copia.reglasEconomicas)
  assert.deepEqual(conSugerencia.propuestasEconomicas, copia.propuestasEconomicas)
  const descartado = descartarSugerenciaContextual(conSugerencia)
  assert.deepEqual(descartado, copia)
  assert.deepEqual(estado, copia)
})

test('aceptar una sugerencia inválida falla sin modificar nada', () => {
  const datosDraft = casoDescuentosAsociados()
  delete datosDraft.interpretacionDescuentosConfirmada
  const estado = {
    datosDraft,
    sugerenciaContextual: {
      estado: 'APLICABLE', aplicable: true, interpretacionDescuentos: { version: 1, grupos: [] },
      reglaPrecioCosto: {}, propuestasEconomicas: [],
    },
  }
  const copia = structuredClone(estado)
  assert.throws(() => aceptarSugerenciaContextual(estado))
  assert.deepEqual(estado, copia)
  assert.throws(() => aceptarSugerenciaContextual({ datosDraft }), /No hay una sugerencia registrada/)
})

test('si la IA falla no se registra nada, no se reintenta y las decisiones manuales quedan intactas', async () => {
  let estado = { datosDraft: casoPrecioMenosImpInterno(), reglasEconomicas: { PRECIO_COSTO: { version: 1 } } }
  const copia = structuredClone(estado)
  for (const falla of [
    Object.assign(new Error('x'), { code: 'IA_NO_DISPONIBLE' }),
    Object.assign(new Error('x'), { code: 'IA_TIEMPO_AGOTADO' }),
    new TypeError('Failed to fetch'),
  ]) {
    const llamadas = []
    const cambios = []
    const controlador = crearControladorSugerenciaContextual({
      solicitar: async () => { llamadas.push(1); throw falla },
      obtenerClaveVigente: () => 'clave',
      alRegistrar: (respuesta) => { estado = registrarSugerenciaContextual(estado, respuesta) },
      alCambio: (cambio) => cambios.push(cambio),
    })
    assert.deepEqual(llamadas, [], 'construir el controlador no consulta a la IA')
    assert.equal(await controlador.iniciar(), RESULTADOS_SOLICITUD.ERROR)
    assert.deepEqual(llamadas, [1], 'una sola llamada, sin reintento')
    assert.equal(typeof cambios.find((c) => c.error)?.error, 'string')
    assert.deepEqual(estado, copia)
  }
})

test('la IA contextual sólo se ofrece habilitada y sólo se consulta por acción expresa', async () => {
  const pagina = await leer('../src/components/documentos/RevisionDocumentoComprasPage.jsx')
  const panel = await leer('../src/components/documentos/SESSugerenciaDescuentosIA.jsx')
  const hook = await leer('../src/components/documentos/useSugerenciaContextual.js')
  // La acción independiente «Analizar descuentos con IA» no se ofrece en el recorrido activo: la
  // economía del detalle se interpreta con la etapa ECONOMIA. El panel sólo muestra una asociación ya
  // confirmada y nunca habilita un análisis nuevo.
  assert.doesNotMatch(pagina, /hayDescuentosParaAnalizar/)
  assert.match(pagina, /interpretacionDescuentosConfirmada != null && \(\s*<SESSugerenciaDescuentosIA/)
  assert.match(pagina, /iaHabilitada=\{false\}/)
  assert.match(panel, /\{iaHabilitada && !sugerencia && !diagnostico && \(/)
  // El endpoint se llama únicamente desde `solicitar`, invocado por `analizar`; ningún efecto lo dispara.
  assert.equal(hook.match(/sugerirInterpretacionEconomica\(/g)?.length, 1)
  const efectos = [...hook.matchAll(/useEffect\(\(\) => \{([\s\S]*?)\n {2}\}, \[/g)].map((m) => m[1])
  assert.equal(efectos.some((cuerpo) => /solicitar|sugerirInterpretacionEconomica|analizar\(/.test(cuerpo)), false)
})

test('NuevoComprobante no importa IA y su cuerpo de registro no lleva datos de IA', async () => {
  const fuente = await leer('../src/components/comprobantes/NuevoComprobante.jsx')
  assert.equal([...fuente.matchAll(/from\s+['"]([^'"]+)['"]/g)].some((m) => /openai|sugerencia|contextual/i.test(m[1])), false)
  assert.doesNotMatch(fuente, CLAVES_IA)
})
