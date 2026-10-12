import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { calcularTotalFiscalVisual } from '../src/components/comprobantes/nuevoComprobanteCalculosVisuales.js'
import {
  campoPendiente,
  catalogoTributarioContingencia,
  completarCampoContingencia,
  crearTributoContingencia,
  esIngresoContingencia,
  itemsConPendientes,
  pendientesRenglonesYPie,
  seleccionarRolContingencia,
  seleccionarTributoContingencia,
  tributosIngresoContingencia,
  validarIngresoContingencia,
  validarTributosContingencia,
} from '../src/components/comprobantes/nuevoComprobanteContingencia.js'
import { MOTIVOS_CONTINGENCIA, motivoContingencia } from '../src/components/documentos/contingenciaRevisionEstado.js'
import {
  cantidadConfirmadaContingencia,
  documentoEnContingencia,
  pendienteRenglonContingencia,
  resolverPieContingencia,
} from '../src/services/adaptadorDocumentoContingencia.js'

// ETAPA 3 — Salida CONTINGENCIA (lado frontend): lógica pura del ingreso y del adaptador, y el
// acoplamiento de las pantallas. El flujo completo Review → confirmación → precarga → registro está
// en backend/tests/contingenciaReview.test.mjs.

const item = (extra = {}) => ({
  uid: 'a', hfsql_articulos_id: 105, cantidad: null, precio_costo: null, iva_tipo_id: 5, actualizar_costo: false,
  _pendientesContingencia: ['cantidad', 'precio_costo'], ...extra,
})

test('sólo una edición del operador completa un campo pendiente', () => {
  const pendiente = item()
  assert.equal(campoPendiente(pendiente, 'cantidad'), true)
  assert.equal(completarCampoContingencia(pendiente, 'cantidad', { source: 'prop' }), pendiente, 'el cambio programático no completa')
  const completado = completarCampoContingencia(pendiente, 'cantidad', { source: 'event' })
  assert.deepEqual(completado._pendientesContingencia, ['precio_costo'])
  assert.equal(completado.actualizar_costo, false)
  assert.equal(completarCampoContingencia(pendiente, 'iva_tipo_id', { source: 'event' }), pendiente, 'un campo no pendiente no cambia')
  assert.deepEqual(itemsConPendientes([pendiente, item({ _pendientesContingencia: [] })]), [pendiente])
})

test('el registro se bloquea con ítems pendientes, valores inválidos o renglones sin revisar', () => {
  const metadata = { pendientesContingencia: { items: [], renglones: [{ numeroLinea: 2 }], pie: [{ claveConcepto: 'x' }] } }
  assert.equal(pendientesRenglonesYPie(metadata).length, 2)
  assert.match(validarIngresoContingencia({ items: [item()], metadata, pendientesRevisados: true }), /pendientes de 1 ítem/)
  const completo = item({ cantidad: 6, precio_costo: 1051.13, _pendientesContingencia: [] })
  assert.match(validarIngresoContingencia({ items: [{ ...completo, cantidad: 0 }], metadata, pendientesRevisados: true }), /cantidad mayor que cero/)
  assert.match(validarIngresoContingencia({ items: [{ ...completo, precio_costo: null }], metadata, pendientesRevisados: true }), /costo informado/)
  assert.match(validarIngresoContingencia({ items: [completo], metadata, pendientesRevisados: false }), /revisaste/)
  assert.equal(validarIngresoContingencia({ items: [completo], metadata, pendientesRevisados: true }), null)
  assert.equal(validarIngresoContingencia({ items: [completo], metadata: {}, pendientesRevisados: false }), null)
})

// Catálogos sintéticos de dos empresas: el mismo tributo conceptual con IDs distintos.
const catalogoEmpresa = (tributoId, rolId) => ({
  tributos: [{
    tributosSubTablaID: tributoId, tributosTablaID: 2, tributoNombre: 'Tributo sintético',
    tributoNombreAbrev: 'TS', tributoAfipId: 2, tributoTablaDescripcion: 'Sintéticos',
  }],
  roles: [{ tributosRolesID: rolId, nombre: 'Rol sintético' }],
})
const CATALOGO_A = catalogoEmpresa(31, 12)
const CATALOGO_B = catalogoEmpresa(47, 18)
const elegir = (catalogo, tributoId, rolId, importe, uid = '1') => ({
  ...seleccionarRolContingencia(
    seleccionarTributoContingencia(crearTributoContingencia(uid), catalogo, String(tributoId)),
    catalogo,
    String(rolId),
  ),
  importe,
})

test('pieOtros.iibb y pieOtros.munic no generan tributos ni IDs supuestos', () => {
  assert.deepEqual(tributosIngresoContingencia({ tributosAdicionales: [], pieOtros: { iibb: 120, munic: 35 } }), [])
  assert.deepEqual(tributosIngresoContingencia({ tributosAdicionales: null }), [])
  for (const pieOtros of [{ iibb: 120 }, { munic: 35 }]) {
    assert.match(validarTributosContingencia({ tributosAdicionales: [], catalogo: CATALOGO_A, pieOtros }), /eligiendo el tributo y el rol/)
  }
})

test('el operador elige tributo y rol del catálogo activo; lo incompleto o ajeno bloquea', () => {
  const nueva = crearTributoContingencia('7')
  assert.deepEqual([nueva.tributoSesId, nueva.tributosRolesID, nueva.importe, nueva.origen], [null, null, null, 'OPERADOR'])
  const elegido = elegir(CATALOGO_A, 31, 12, 120)
  assert.deepEqual(
    [elegido.tributoSesId, elegido.tributosRolesID, elegido.tributoNombre, elegido.rolNombre],
    [31, 12, 'Tributo sintético', 'Rol sintético'],
  )
  assert.equal(validarTributosContingencia({ tributosAdicionales: [elegido], catalogo: CATALOGO_A }), null)
  assert.deepEqual(tributosIngresoContingencia({ tributosAdicionales: [elegido] }), [{ tributo_id: 31, tributos_roles_id: 12, importe: 120 }])
  const casos = [
    [{ ...elegido, tributoSesId: null }, /no tiene un tributo del catálogo/],
    [{ ...elegido, tributoSesId: 99 }, /no existe en el catálogo de tributos de esta empresa/],
    [{ ...elegido, tributosRolesID: null }, /no tiene un rol seleccionado/],
    [{ ...elegido, tributosRolesID: 99 }, /rol que no existe en el catálogo/],
    [{ ...elegido, importe: null }, /importe mayor que cero/],
    [{ ...elegido, importe: 0 }, /importe mayor que cero/],
  ]
  for (const [tributo, motivo] of casos) {
    assert.match(validarTributosContingencia({ tributosAdicionales: [tributo], catalogo: CATALOGO_A }), motivo)
  }
  // Elegir un ID ajeno al catálogo activo deja la fila vacía: no se supone nada.
  assert.equal(seleccionarTributoContingencia(nueva, CATALOGO_A, '47').tributoSesId, null)
  assert.equal(seleccionarRolContingencia(nueva, CATALOGO_A, '18').tributosRolesID, null)
  // Un tributo incompleto no se serializa; ya bloqueó el registro.
  assert.deepEqual(tributosIngresoContingencia({ tributosAdicionales: [{ ...elegido, tributosRolesID: null }] }), [])
  const metadata = { catalogoTributario: CATALOGO_A }
  assert.equal(validarIngresoContingencia({ items: [], metadata, tributosAdicionales: [elegido] }), null)
  assert.match(validarIngresoContingencia({ items: [], metadata, tributosAdicionales: [nueva] }), /no tiene un tributo del catálogo/)
  assert.deepEqual(catalogoTributarioContingencia({}), { tributos: [], roles: [] })
})

test('dos empresas con IDs distintos producen payloads distintos y correctos', () => {
  const enA = elegir(CATALOGO_A, 31, 12, 120)
  const enB = elegir(CATALOGO_B, 47, 18, 120)
  assert.deepEqual(tributosIngresoContingencia({ tributosAdicionales: [enA] }), [{ tributo_id: 31, tributos_roles_id: 12, importe: 120 }])
  assert.deepEqual(tributosIngresoContingencia({ tributosAdicionales: [enB] }), [{ tributo_id: 47, tributos_roles_id: 18, importe: 120 }])
  // Cambiar de empresa no reutiliza el ID anterior: con el catálogo B, el tributo de A no es válido.
  assert.match(validarTributosContingencia({ tributosAdicionales: [enA], catalogo: CATALOGO_B }), /no existe en el catálogo/)
  assert.equal(seleccionarTributoContingencia(enA, CATALOGO_B, String(enA.tributoSesId)).tributoSesId, null)
})

test('el total en contingencia suma los tributos genéricos sin interpretar su ID', () => {
  const filasIva = [{ base_imponible: '1000.00', importe_iva: '210.00' }]
  for (const tributoSesId of [4, 5, 7, 8, 9, 31]) {
    const tributosAdicionales = [{ tributoSesId, tributosRolesID: 2, importe: '50.00' }]
    assert.equal(
      calcularTotalFiscalVisual({ filasIva, pieOtros: {}, tributosAdicionales, exclusionesPorIdSes: false }),
      '1260.000000',
      String(tributoSesId),
    )
  }
  const general = calcularTotalFiscalVisual({ filasIva, tributosAdicionales: [{ tributoSesId: 8, tributosRolesID: 2, importe: '50.00' }] })
  assert.equal(general, '1210.000000', 'la regla general no cambia')
})

test('motivo de contingencia según lo que ocurrió en Review; nunca la activa la IA', () => {
  assert.equal(motivoContingencia({ iaIntegralHabilitada: false }), MOTIVOS_CONTINGENCIA.IA_NO_HABILITADA)
  assert.equal(motivoContingencia({ iaIntegralHabilitada: true, interfazIntegral: { error: 'x' } }), MOTIVOS_CONTINGENCIA.IA_NO_DISPONIBLE)
  assert.equal(motivoContingencia({ iaIntegralHabilitada: true, interfazIntegral: { diagnostico: { estado: 'PARCIAL' } } }), MOTIVOS_CONTINGENCIA.IA_PARCIAL)
  assert.equal(motivoContingencia({ iaIntegralHabilitada: true, interfazIntegral: { diagnostico: { estado: 'NO_APLICABLE' } } }), MOTIVOS_CONTINGENCIA.IA_NO_APLICABLE)
  assert.equal(motivoContingencia({ iaIntegralHabilitada: true, interfazIntegral: {} }), MOTIVOS_CONTINGENCIA.DECISION_OPERADOR)
})

test('adaptador: contrato persistido, cantidad confirmada y renglones pendientes', () => {
  assert.equal(documentoEnContingencia({ resultadoRevision: { estado: 'CONTINGENCIA', confirmadoPorOperador: true } }), true)
  assert.equal(documentoEnContingencia({ resultadoRevision: { estado: 'CONTINGENCIA' } }), false)
  assert.equal(documentoEnContingencia({ resultadoRevision: { estado: 'RESUELTO', confirmadoPorOperador: true } }), false)
  assert.equal(esIngresoContingencia({ modo: 'CONTINGENCIA' }), true)
  assert.equal(esIngresoContingencia({}), false)
  const conCantidad = (cantidadSesConfirmada, estado = 'CONFIRMADA') => ({ resolucionCantidad: { estado, cantidadSesConfirmada } })
  assert.equal(cantidadConfirmadaContingencia(conCantidad('36.000000')), 36)
  assert.equal(cantidadConfirmadaContingencia(conCantidad('0.000000')), null, 'cero no es una cantidad conocida')
  assert.equal(cantidadConfirmadaContingencia(conCantidad('36.000000', 'PROPUESTA')), null)
  assert.equal(cantidadConfirmadaContingencia({}), null)
  const datos = { estructuraColumnasDetalle: [{ ordenColumna: 4, encabezadoObservado: 'Importe' }] }
  const renglon = (netoLinea) => ({
    numeroLinea: 2, extraido: { descripcion: ' Bonificación ', cantidad: null, netoLinea, valoresColumnasDetalleObservados: [{ ordenColumna: 4, valorObservado: netoLinea }] },
  })
  assert.deepEqual(pendienteRenglonContingencia(datos, renglon('-1069.56')), {
    numeroLinea: 2, descripcion: 'Bonificación', cantidadImpresa: null, importeImpreso: '-1069.56',
    motivo: 'DESCUENTO_SIN_ASOCIAR', evidencia: [{ encabezado: 'Importe', valor: '-1069.56' }],
  })
  assert.equal(pendienteRenglonContingencia(datos, renglon('300.00')).motivo, 'CONCEPTO_SIN_RESOLVER')
})

test('adaptador: ningún ID se interpreta por su número; todo tributo resuelto viaja con su ID y rol', () => {
  const ids = [4, 8, 9]
  const datos = {
    tributosGlobalesExtraidos: ids.map((_, indice) => ({
      codigoObservado: `T${indice}`, descripcionObservada: null, baseImponible: null, alicuota: null, importe: '10.00',
    })),
    totalesExtraidos: { netoGravado: '100.00', iva: '21.00', total: '151.00', tributosTotalesExtraidos: [] },
    ivaExtraido: [{ alicuota: '21.00', baseImponible: '100.00', importe: '21.00' }],
    conceptosPieObservados: [],
    resolucionesPieFactura: [
      { claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null, tributosRolesID: null },
      ...ids.map((tributoSesId, indice) => ({
        claveConcepto: `tributosGlobalesExtraidos:${indice}`, tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId, tributosRolesID: 1,
      })),
    ],
  }
  const pie = resolverPieContingencia({
    datos,
    tributos: ids.map((id) => ({ tributosSubTablaID: id, tributosTablaID: 1, tributoNombre: `Local ${id}`, tributoNombreAbrev: '' })),
    tributosRoles: [{ tributosRolesID: 1, nombre: 'Rol local' }],
    error: (codigo) => { throw new Error(codigo) },
  })
  assert.deepEqual(
    pie.tributosAdicionales.map((t) => [t.tributoSesId, t.tributosRolesID, t.importe, t.origen]),
    ids.map((id) => [id, 1, '10.00', 'REVIEW']),
  )
  assert.deepEqual(pie.pieOtros, { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0 })
  assert.deepEqual(pie.pieFiscalOrigen, { icl: false, idc: false, imp_interno: false })
})

test('el camino contingencia no decide tributos por número, nombre ni palabras clave', async () => {
  const sinComentarios = (fuente) => fuente.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const fuentes = await Promise.all([
    readFile(new URL('../src/components/comprobantes/nuevoComprobanteContingencia.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/services/adaptadorDocumentoContingencia.js', import.meta.url), 'utf8'),
  ])
  for (const fuente of fuentes.map(sinComentarios)) {
    assert.doesNotMatch(fuente, /(tributoSesId|tributo_id|tributosSubTablaID|tributosRolesID|tributos_roles_id)\s*(===|!==|==|:)\s*\d/)
    assert.doesNotMatch(fuente, /new Set\(\[\s*\d/)
    assert.doesNotMatch(fuente, /\b(TRIBUTO|ROL)_[A-Z_]+\s*=/, 'sin constantes de tributos o roles')
    const literales = fuente.match(/(['"`])(?:\\.|(?!\1).)*\1/g) ?? []
    assert.deepEqual(literales.filter((literal) => /IIBB|Municip|Percep|ITC/i.test(literal)), [], 'sin palabras clave tributarias')
    assert.doesNotMatch(fuente, /(tributoNombre\w*|nombre|descripcion\w*)\??\.(includes|match|startsWith|toLowerCase|toUpperCase)\(/)
  }
})

test('adaptador: el pie sólo trae tributos con ID local; el resto queda pendiente y el total es obligatorio', () => {
  const datos = {
    tributosGlobalesExtraidos: [
      { codigoObservado: 'CONCEPTO PIE A', descripcionObservada: null, baseImponible: null, alicuota: null, importe: '120.00' },
      { codigoObservado: 'CONCEPTO PIE B', descripcionObservada: null, baseImponible: null, alicuota: null, importe: '45.00' },
    ],
    totalesExtraidos: { netoGravado: '1000.00', iva: '210.00', total: '1375.00', tributosTotalesExtraidos: [] },
    ivaExtraido: [{ alicuota: '21.00', baseImponible: '1000.00', importe: '210.00' }],
    conceptosPieObservados: [],
    resolucionesPieFactura: [
      { claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null, tributosRolesID: null },
      { claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 6, tributosRolesID: 2 },
      { claveConcepto: 'tributosGlobalesExtraidos:1', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 99, tributosRolesID: 2 },
    ],
  }
  const errores = []
  const error = (codigo) => { errores.push(codigo); throw new Error(codigo) }
  const pie = resolverPieContingencia({
    datos,
    tributos: [{ tributosSubTablaID: 6, tributosTablaID: 1, tributoNombre: 'Tributo sintético', tributoNombreAbrev: 'TS' }],
    tributosRoles: [{ tributosRolesID: 2, nombre: 'Rol sintético' }],
    error,
  })
  assert.equal(pie.totalFinalDocumental, '1375.00')
  assert.deepEqual(pie.tributosAdicionales.map((t) => [t.tributoSesId, t.importe]), [[6, '120.00']])
  assert.deepEqual(pie.pendientes.map((p) => [p.claveConcepto, p.motivo]), [['tributosGlobalesExtraidos:1', 'TRIBUTO_SIN_ID_LOCAL']])
  assert.deepEqual(pie.pieOtros, { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0 })
  assert.throws(() => resolverPieContingencia({ datos: { ...datos, resolucionesPieFactura: [] }, error }), /TOTAL_FINAL_DOCUMENTAL_NO_CONFIRMADO/)
  assert.deepEqual(errores, ['TOTAL_FINAL_DOCUMENTAL_NO_CONFIRMADO'])
})

test('las pantallas usan la salida CONTINGENCIA sin una segunda calculadora', async () => {
  const leer = (ruta) => readFile(new URL(`../src/components/${ruta}`, import.meta.url), 'utf8')
  const nuevo = await leer('comprobantes/NuevoComprobante.jsx')
  assert.match(nuevo, /esIngresoContingencia\(/)
  assert.match(nuevo, /tributosIngresoContingencia\(/)
  assert.doesNotMatch(nuevo, /actualizar_costo:\s*true/, 'completar un precio no activa actualizar costo')
  const items = await leer('comprobantes/SESItemsFactura.jsx')
  assert.match(items, /campoPendiente|_pendientesContingencia/)
  assert.match(nuevo, /tributosIngresoContingencia\(\{ tributosAdicionales \}\)/)
  assert.match(nuevo, /exclusionesPorIdSes: !esContingencia/)
  const resumen = await leer('comprobantes/SESResumenSection.jsx')
  assert.match(resumen, /\{tributosContingencia \? \(/, 'campos históricos ocultos en contingencia')
  assert.match(resumen, /aria-label="Tributo"[\s\S]*tributosContingencia\.catalogo\.tributos\.map/)
  assert.match(resumen, /aria-label="Rol del tributo"[\s\S]*tributosContingencia\.catalogo\.roles\.map/)
  const panel = await leer('comprobantes/SESContingenciaIngreso.jsx')
  assert.match(panel, /role="alert"/)
  const contingencia = await leer('comprobantes/nuevoComprobanteContingencia.js')
  assert.doesNotMatch(contingencia, /calcularImportes|importe_linea\s*=/, 'los cálculos siguen siendo los generales')
  const review = await leer('documentos/contingenciaRevisionEstado.js')
  assert.doesNotMatch(review, /sugerenciaIntegral|interpretacionIA|openai/i, 'la salida no depende de la IA')
})
