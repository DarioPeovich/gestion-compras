import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  ESTADOS_COMPATIBILIDAD,
  calcularFirmaEstructuralDocumento,
  evaluarCompatibilidadPerfil,
} from '../src/domain/interpretacionFactura/compatibilidad.js'
import { InterpretacionFacturaError } from '../src/domain/interpretacionFactura/normalizacion.js'
import { validarYNormalizarPerfil } from '../src/domain/interpretacionFactura/perfil.js'
import { validarYNormalizarPropuesta } from '../src/domain/interpretacionFactura/propuesta.js'
import {
  ESTADOS_RESOLUCION,
  crearResolvedorInterpretacionFactura,
} from '../src/domain/interpretacionFactura/resolvedor.js'
import {
  crearFuenteInterpretacionDocumentoConfirmado,
  documentoConfirmadoParaInterpretacion,
} from '../src/services/fuenteInterpretacionDocumentoConfirmadoService.js'
import { pieFacturaListoParaRegistrar } from '../src/utils/pieFacturaDocumentoCompras.js'
import {
  CUIT_A,
  ENCABEZADOS_OBSERVADOS_BASE,
  PIE_OBSERVADO_BASE,
  TRIBUTOS_GLOBALES_BASE,
  articulo,
  concepto,
  crearDocumento,
  crearPerfil,
  crearPerfilDescuentoEnColumna,
  crearPerfilDescuentoEnRenglones,
  crearPerfilDescuentoSigueArticulo,
  crearPerfilPresentacion,
  crearPerfilTotalLinea,
  confirmarDocumento,
} from './helpers/interpretacionFacturaFixtures.mjs'

// ── Dobles de prueba ──
const fuente = (respuesta) => {
  const llamadas = []
  return {
    llamadas,
    obtener: async (contexto) => {
      llamadas.push(contexto)
      return typeof respuesta === 'function' ? respuesta(contexto) : respuesta
    },
  }
}
const candidato = (perfil, metadata = null) => ({ perfil, metadata })
// Fuente LOCAL que, como la persistencia futura, recupera el perfil activo por identidad local
// (proveedorId), CUIT, categoría y versión, ignorando la firma.
const fuenteLocalPorIdentidad = (perfil) => fuente(({ local, cuit, categoria, version }) => (
  local?.proveedorId === 501 && cuit === CUIT_A && categoria === 'FACTURA' && version === 1
    ? candidato(perfil, { activo: true })
    : null
))
const MAESTRO_PACK_1 = { packVenta: '1' }
const dependencias = ({
  maestros = { 1: MAESTRO_PACK_1, 2: MAESTRO_PACK_1, 3: MAESTRO_PACK_1, 4: MAESTRO_PACK_1, 5: MAESTRO_PACK_1 },
  tributos = { PERCEPCION_IIBB: { tributoSesId: 31, tributosRolesID: 7 } },
} = {}) => ({
  obtenerMaestroLinea: async ({ numeroLinea }) => maestros[numeroLinea] ?? null,
  resolverTributoLogico: async ({ tributoLogico }) => tributos[tributoLogico] ?? null,
})
const resolverCon = async (perfil, datos, { deps = dependencias(), origen = 'LOCAL' } = {}) => {
  const opciones = { fuenteDocumento: fuente(null), dependenciasLocales: deps }
  opciones[origen === 'LOCAL' ? 'fuenteLocal' : 'fuenteGlobal'] = fuente(candidato(perfil))
  return crearResolvedorInterpretacionFactura(opciones).resolver({ datos })
}
const tokensDe = (regla) => regla.tokens.map((token) => token.encabezado ?? token.valor)
const COL = (encabezado, magnitudValor) => ({ tipo: 'COLUMNA', encabezado, magnitudValor })

// ── Búsqueda y firma ──
test('una etiqueta opcional sin importe cambia la firma, pero el perfil local activo sigue compatible', async () => {
  const base = crearDocumento()
  const conEtiqueta = crearDocumento({ pie: [...PIE_OBSERVADO_BASE, ['Resumen impuestos', null]] })
  assert.notEqual(calcularFirmaEstructuralDocumento(conEtiqueta), calcularFirmaEstructuralDocumento(base))
  for (const datos of [base, conEtiqueta]) {
    const local = fuenteLocalPorIdentidad(crearPerfil())
    const resultado = await crearResolvedorInterpretacionFactura({
      fuenteDocumento: fuente(null), fuenteLocal: local, dependenciasLocales: dependencias(),
    }).resolver({ datos })
    assert.equal(resultado.estado, ESTADOS_RESOLUCION.PERFIL_COMPATIBLE)
    assert.deepEqual(resultado.metadata, { activo: true })
    assert.equal(local.llamadas[0].firma, calcularFirmaEstructuralDocumento(datos))
  }
})

test('la etiqueta opcional del pie puede estar presente o ausente', () => {
  const ausente = crearDocumento()
  const presente = crearDocumento({ pie: [...PIE_OBSERVADO_BASE, ['Resumen impuestos', '0.00']] })
  assert.equal(evaluarCompatibilidadPerfil(crearPerfil(), ausente).estado, ESTADOS_COMPATIBILIDAD.COMPATIBLE)
  assert.equal(evaluarCompatibilidadPerfil(crearPerfil(), presente).estado, ESTADOS_COMPATIBILIDAD.COMPATIBLE)
})

// ── Reglas económicas ──
test('precio unitario directo, total de línea y descuento porcentual compilan a encabezados reales', async () => {
  const directo = crearPerfil({ reglas: { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('PRECIO UNIT', 'UNITARIO_DOCUMENTAL')] } } })
  const r1 = await resolverCon(directo, crearDocumento())
  assert.deepEqual(r1.propuesta.reglasEconomicas.PRECIO_COSTO.tokens, [COL('Precio  Unit', 'UNITARIO_DOCUMENTAL')])

  // Total de línea: la división por Cantidad SES la realiza el evaluador existente por magnitud.
  const r2 = await resolverCon(crearPerfilTotalLinea(), crearDocumento())
  assert.deepEqual(r2.propuesta.reglasEconomicas.PRECIO_COSTO.tokens, [COL('Importe', 'TOTAL_LINEA')])

  const r3 = await resolverCon(crearPerfilDescuentoEnColumna(), crearDocumento())
  assert.deepEqual(tokensDe(r3.propuesta.reglasEconomicas.PRECIO_COSTO), ['Precio  Unit', '-', 'Precio  Unit', '*', 'Desc %', '/', '100'])
  assert.equal(r3.propuesta.reglasEconomicas.PRECIO_COSTO.tokens[4].tipo, 'COLUMNA_ESCALAR')
})

test('IMP_INTERNO, ICL e IDC conservan cada magnitud soportada', async () => {
  const perfil = crearPerfil()
  perfil.reglas.IMP_INTERNO.magnitud = 'UNITARIO_SES'
  perfil.reglas.ICL.magnitud = 'UNITARIO_DOCUMENTAL'
  perfil.reglas.IDC.magnitud = 'TOTAL_LINEA'
  const { propuesta } = await resolverCon(perfil, crearDocumento())
  assert.deepEqual(propuesta.reglasEconomicas.IMP_INTERNO, { version: 1, tipo: 'COLUMNA', encabezado: 'Imp Int', magnitud: 'UNITARIO_SES' })
  assert.deepEqual(propuesta.reglasEconomicas.ICL, { version: 1, tipo: 'COLUMNA', encabezado: 'ICL', magnitud: 'UNITARIO_DOCUMENTAL' })
  assert.deepEqual(propuesta.reglasEconomicas.IDC, { version: 1, tipo: 'COLUMNA', encabezado: 'IDC', magnitud: 'TOTAL_LINEA' })
})

// ── Cantidad SES y presentación ──
test('cantidad en unidades: el evaluador existente propone la Cantidad SES con el maestro local', async () => {
  const datos = crearDocumento({ renglones: [articulo('6', '600.00'), articulo('3', '300.00')] })
  const maestros = { 1: { packVenta: '1' }, 2: { packVenta: '12' } }
  const { propuesta } = await resolverCon(crearPerfil(), datos, { deps: dependencias({ maestros }) })
  assert.deepEqual(propuesta.lineas, [
    { numeroLinea: 1, cantidadSes: '6.000000', presentacion: null },
    { numeroLinea: 2, cantidadSes: '0.250000', presentacion: null },
  ])
  assert.equal(propuesta.pendientes.includes('LINEAS'), false)
})

test('sin maestro local la línea queda pendiente: no se usa un packVenta por defecto', async () => {
  const datos = crearDocumento({ renglones: [articulo('6', '600.00'), articulo('3', '300.00')] })
  const { propuesta } = await resolverCon(crearPerfil(), datos, { deps: dependencias({ maestros: { 1: { packVenta: '1' } } }) })
  assert.deepEqual(propuesta.lineas.map((linea) => linea.numeroLinea), [1])
  assert.ok(propuesta.pendientes.includes('LINEAS'))
  assert.deepEqual(propuesta.advertencias, [{
    codigo: 'CANTIDAD_SES_PENDIENTE', mensaje: 'Cantidad SES pendiente: MAESTRO_LOCAL_NO_DISPONIBLE', renglones: [2],
  }])
  // Sin ninguna dependencia local, nada se inventa.
  const sinDeps = await resolverCon(crearPerfil(), datos, { deps: {} })
  assert.deepEqual(sinDeps.propuesta.lineas, [])
  assert.deepEqual(sinDeps.propuesta.advertencias[0].renglones, [1, 2])
})

test('cantidad por presentación: unidades desde la columna del documento o, si falta, del maestro local', async () => {
  const datos = crearDocumento({ renglones: [articulo('6', '600.00', { UXB: '12' }), articulo('2', '200.00'), articulo('1', '100.00')] })
  const maestros = { 1: { packVenta: '1' }, 2: { packVenta: '1', unidadesPorPresentacion: '24' }, 3: { packVenta: '1' } }
  const { propuesta } = await resolverCon(crearPerfilPresentacion(), datos, { deps: dependencias({ maestros }) })
  assert.deepEqual(propuesta.lineas, [
    {
      numeroLinea: 1,
      cantidadSes: '72.000000',
      presentacion: { unidadesPorPresentacion: '12.000000', packVenta: '1.000000', origen: 'COLUMNA_DOCUMENTO' },
    },
    {
      numeroLinea: 2,
      cantidadSes: '48.000000',
      presentacion: { unidadesPorPresentacion: '24.000000', packVenta: '1.000000', origen: 'MAESTRO_PROVEEDOR_ARTICULO' },
    },
  ])
  assert.deepEqual(propuesta.advertencias.find((a) => a.codigo === 'CANTIDAD_SES_PENDIENTE'), {
    codigo: 'CANTIDAD_SES_PENDIENTE',
    mensaje: 'Cantidad SES pendiente: UNIDADES_POR_PRESENTACION_NO_DISPONIBLES',
    renglones: [3],
  })
  assert.equal(propuesta.resolucionCantidadDocumento.ordenColumnaUnidadesPorPresentacion, 9)
})

test('la semántica OTRA deja todas las líneas pendientes de revisión del operador', async () => {
  const perfil = crearPerfil({ cantidad: { semantica: 'OTRA', columnaUnidadesPorPresentacion: null } })
  const { propuesta } = await resolverCon(perfil, crearDocumento())
  assert.deepEqual(propuesta.lineas, [])
  assert.equal(propuesta.advertencias[0].mensaje, 'Cantidad SES pendiente: REQUIERE_REVISION_OPERADOR')
})

// ── Asociaciones de renglones ──
test('descuento negativo que sigue a su artículo: agrupación unívoca validada por el módulo existente', async () => {
  const datos = crearDocumento({
    renglones: [articulo('6', '600.00'), concepto('-60.00'), articulo('3', '300.00'), concepto('-20.00'), concepto('-10.00')],
  })
  const { propuesta } = await resolverCon(crearPerfilDescuentoSigueArticulo(), datos)
  assert.deepEqual(propuesta.agrupaciones.grupos.map((g) => [g.articuloNumeroLinea, g.renglonesAbsorbidos.map((r) => r.numeroLinea), g.origen]), [
    [1, [2], 'PERFIL'],
    [3, [4, 5], 'PERFIL'],
  ])
  assert.equal(propuesta.pendientes.includes('AGRUPACIONES'), false)
  assert.equal(propuesta.reglasEconomicas.PRECIO_COSTO.tokens[2].encabezado, 'Descuento comercial asociado')
  // Las líneas sólo son ARTICULO: los descuentos absorbidos no tienen Cantidad SES propia.
  assert.deepEqual(propuesta.lineas.map((l) => l.numeroLinea), [1, 3])
})

test('una asociación negativa ambigua no se inventa: AGRUPACIONES queda pendiente y bloqueada', async () => {
  const casos = [
    [concepto('-5.00'), articulo('6', '600.00')], // el descuento abre el detalle
    [articulo('6', '600.00'), concepto('15.00'), concepto('-5.00')], // un concepto positivo en medio
  ]
  for (const renglones of casos) {
    const { propuesta } = await resolverCon(crearPerfilDescuentoSigueArticulo(), crearDocumento({ renglones }))
    assert.equal(propuesta.agrupaciones, null)
    assert.ok(propuesta.pendientes.includes('AGRUPACIONES'))
    assert.equal(propuesta.bloqueos[0].codigo, 'AGRUPACION_NO_UNIVOCA')
  }
})

test('una asociación estructural que no supera la verificación de descuentos queda bloqueada', async () => {
  const alicuota = crearDocumento({ renglones: [articulo('6', '600.00'), { ...concepto('-60.00'), alicuota: '10.50' }] })
  const r1 = await resolverCon(crearPerfilDescuentoSigueArticulo(), alicuota)
  assert.equal(r1.propuesta.agrupaciones, null)
  assert.match(r1.propuesta.bloqueos[0].mensaje, /ALICUOTA_INCOMPATIBLE/)
  const negativo = crearDocumento({ renglones: [articulo('6', '50.00'), concepto('-60.00')] })
  const r2 = await resolverCon(crearPerfilDescuentoSigueArticulo(), negativo)
  assert.match(r2.propuesta.bloqueos[0].mensaje, /NETO_DERIVADO_NEGATIVO/)
  assert.ok(r2.propuesta.pendientes.includes('AGRUPACIONES'))
})

test('estrategia sin relación demostrable y estrategia NINGUNA', async () => {
  const datos = crearDocumento({ renglones: [articulo('6', '600.00'), concepto('-60.00')] })
  const asociado = await resolverCon(crearPerfilDescuentoEnRenglones(), datos)
  assert.equal(asociado.propuesta.agrupaciones, null)
  assert.ok(asociado.propuesta.pendientes.includes('AGRUPACIONES'))
  assert.deepEqual(asociado.propuesta.advertencias.find((a) => a.codigo === 'AGRUPACION_REQUIERE_DECISION').renglones, [2])
  // NINGUNA: los negativos siguen siendo conceptos independientes y no hay agrupación pendiente.
  const ninguna = await resolverCon(crearPerfil(), datos)
  assert.equal(ninguna.propuesta.agrupaciones, null)
  assert.equal(ninguna.propuesta.pendientes.includes('AGRUPACIONES'), false)
})

// ── Pie ──
test('el pie se resuelve con los contratos actuales y el tributo lógico sólo con el mapping local', async () => {
  const { propuesta } = await resolverCon(crearPerfil(), crearDocumento())
  assert.deepEqual(propuesta.resolucionesPie, [
    { claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO', conceptoEstructural: 'NETO_GRAVADO', tipoResolucion: 'ESTRUCTURAL', tributoSesId: null },
    { claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', conceptoEstructural: 'TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL', tributoSesId: null },
    { claveConcepto: 'tributosGlobalesExtraidos:0', conceptoEstructural: null, tipoResolucion: 'TRIBUTO_SES', tributoSesId: 31, tributosRolesID: 7 },
  ])
  assert.equal(propuesta.pendientes.includes('PIE'), false)
  // El contrato de "pie listo para registrar" acepta exactamente estas resoluciones.
  assert.equal(pieFacturaListoParaRegistrar({ ...crearDocumento(), resolucionesPieFactura: propuesta.resolucionesPie }), true)
  // El perfil portable nunca contiene los IDs locales.
  assert.doesNotMatch(JSON.stringify(validarYNormalizarPerfil(crearPerfil())), /tributoSesId|tributosRolesID|"31"|:31/)
})

test('un tributo lógico sin correspondencia local queda pendiente y bloqueado, sin ID inventado', async () => {
  for (const tributos of [{}, { PERCEPCION_IIBB: { tributoSesId: 0, tributosRolesID: 7 } }, { PERCEPCION_IIBB: { tributoSesId: 31 } }]) {
    const { propuesta } = await resolverCon(crearPerfil(), crearDocumento(), { deps: dependencias({ tributos }) })
    assert.ok(propuesta.pendientes.includes('PIE'))
    assert.equal(propuesta.resolucionesPie.some((r) => r.tipoResolucion === 'TRIBUTO_SES'), false)
    assert.ok(propuesta.bloqueos.some((b) => b.codigo === 'TRIBUTO_LOGICO_SIN_CORRESPONDENCIA'))
  }
})

test('información adicional del pie y tributos sin importe', async () => {
  const tributosGlobales = [
    ...TRIBUTOS_GLOBALES_BASE,
    { codigoObservado: null, descripcionObservada: 'Resumen impuestos', importe: '1234.56' },
    { codigoObservado: 'X9', descripcionObservada: 'Tasa municipal', importe: '0.00' },
  ]
  const datos = crearDocumento({ tributosGlobales })
  const { propuesta } = await resolverCon(crearPerfil(), datos)
  assert.deepEqual(propuesta.resolucionesPie.find((r) => r.claveConcepto === 'tributosGlobalesExtraidos:1'), {
    claveConcepto: 'tributosGlobalesExtraidos:1', conceptoEstructural: null, tipoResolucion: 'INFORMACION_ADICIONAL', tributoSesId: null, tributosRolesID: null,
  })
  // El tributo con importe cero no declarado no crea obligación ni ambigüedad.
  assert.equal(propuesta.resolucionesPie.some((r) => r.claveConcepto === 'tributosGlobalesExtraidos:2'), false)
  assert.equal(propuesta.pendientes.includes('PIE'), false)
})

test('un tributo material no declarado vuelve AMBIGUO al perfil y el requerido ausente lo vuelve INCOMPATIBLE', () => {
  const nuevo = crearDocumento({ tributosGlobales: [...TRIBUTOS_GLOBALES_BASE, { codigoObservado: null, descripcionObservada: 'Percepción IVA', importe: '5.00' }] })
  assert.deepEqual(evaluarCompatibilidadPerfil(crearPerfil(), nuevo).motivos, [{ codigo: 'PIE_NO_DECLARADO', detalle: 'PERCEPCION IVA' }])
  const requerido = crearPerfil()
  requerido.pie.conceptos[2].requerido = true
  const sinIibb = crearDocumento({ tributosGlobales: [], pie: [['Subtotal neto', '1.00'], ['Total', '1.21']] })
  assert.deepEqual(evaluarCompatibilidadPerfil(requerido, sinIibb).motivos, [{ codigo: 'PIE_REQUERIDO_AUSENTE', detalle: 'PERCEPCION IIBB' }])
})

// ── Propuesta completa, alcance y origen ──
test('Facturas A/B/C con todas las dependencias producen una propuesta sin pendientes', async () => {
  for (const letra of ['A', 'B', 'C']) {
    const datos = crearDocumento({ letra, codigoSesResuelto: `FacCmp_${letra}`, renglones: [articulo('6', '600.00'), concepto('-60.00')] })
    const { estado, propuesta } = await resolverCon(crearPerfilDescuentoSigueArticulo(), datos)
    assert.equal(estado, ESTADOS_RESOLUCION.PERFIL_COMPATIBLE)
    assert.deepEqual(propuesta.pendientes, [], letra)
    assert.deepEqual(propuesta.bloqueos, [], letra)
  }
  for (const [categoria, codigo] of [['NOTA_CREDITO', 'NCCmp_A'], ['NOTA_DEBITO', 'NDCmp_A'], ['FACTURA', 'NotaInterna_A']]) {
    const { estado } = await resolverCon(crearPerfil(), crearDocumento({ categoria, codigoSesResuelto: codigo }))
    assert.equal(estado, ESTADOS_RESOLUCION.FUERA_DE_ALCANCE)
  }
})

test('el mismo perfil LOCAL y GLOBAL produce la misma propuesta concreta completa', async () => {
  const datos = crearDocumento({ renglones: [articulo('6', '600.00', { UXB: '12' }), concepto('-60.00')] })
  const perfil = crearPerfilDescuentoSigueArticulo()
  perfil.cantidad = { semantica: 'PRESENTACION', columnaUnidadesPorPresentacion: 'UXB' }
  const local = await resolverCon(perfil, datos, { origen: 'LOCAL' })
  const global = await resolverCon(perfil, datos, { origen: 'GLOBAL' })
  const sinOrigen = ({ origen: _o, ...resto }) => resto
  assert.equal(local.propuesta.origen, 'LOCAL')
  assert.equal(global.propuesta.origen, 'GLOBAL')
  assert.deepEqual(sinOrigen(local.propuesta), sinOrigen(global.propuesta))
  assert.ok(local.propuesta.lineas.length === 1 && local.propuesta.agrupaciones.grupos.length === 1)
})

// ── Documento ya confirmado ──
const confirmar = confirmarDocumento
const REGLA_PROVEEDOR = { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('Precio  Unit', 'UNITARIO_DOCUMENTAL')] } }

test('el documento confirmado prevalece aunque su regla efectiva provenga del proveedor', async () => {
  const datos = confirmar(crearDocumento())
  assert.equal(datos.interpretacionEconomicaConfirmada, undefined)
  assert.equal(documentoConfirmadoParaInterpretacion(datos), true)
  const lecturas = []
  const fuenteDocumento = crearFuenteInterpretacionDocumentoConfirmado({
    leerReglasProveedor: async ({ proveedorId }) => { lecturas.push(proveedorId); return REGLA_PROVEEDOR },
  })
  const local = fuente(candidato(crearPerfil()))
  const resultado = await crearResolvedorInterpretacionFactura({ fuenteDocumento, fuenteLocal: local }).resolver({ datos })
  assert.equal(resultado.estado, ESTADOS_RESOLUCION.DOCUMENTO_CONFIRMADO)
  assert.deepEqual(lecturas, [501])
  assert.deepEqual(resultado.propuesta.reglasEconomicas, REGLA_PROVEEDOR)
  assert.deepEqual(resultado.propuesta.lineas.map((l) => [l.numeroLinea, l.cantidadSes]), [[1, '6.000000'], [2, '6.000000']])
  assert.deepEqual(resultado.propuesta.pendientes, [])
  assert.equal(resultado.propuesta.resolucionesPie.length, 3)
  assert.equal(local.llamadas.length, 0)
})

test('la capa documental del documento confirmado se compone sobre la del proveedor', async () => {
  const documental = { IMP_INTERNO: { version: 1, tipo: 'COLUMNA', encabezado: 'Imp Int', magnitud: 'UNITARIO_DOCUMENTAL' } }
  const datos = confirmar(crearDocumento(), { reglasDocumentales: documental })
  const fuenteDocumento = crearFuenteInterpretacionDocumentoConfirmado({ leerReglasProveedor: async () => REGLA_PROVEEDOR })
  const { propuesta } = await crearResolvedorInterpretacionFactura({ fuenteDocumento }).resolver({ datos })
  assert.deepEqual(Object.keys(propuesta.reglasEconomicas).sort(), ['IMP_INTERNO', 'PRECIO_COSTO'])
})

test('un documento sin todas las confirmaciones no se considera confirmado y cae al perfil', async () => {
  const datos = confirmar(crearDocumento())
  datos.lineas[1].resolucionCantidad = { ...datos.lineas[1].resolucionCantidad, estado: 'PROPUESTA' }
  assert.equal(documentoConfirmadoParaInterpretacion(datos), false)
  const sinPie = confirmar(crearDocumento())
  sinPie.resolucionesPieFactura = sinPie.resolucionesPieFactura.slice(0, 2)
  assert.equal(documentoConfirmadoParaInterpretacion(sinPie), false)
  const fuenteDocumento = crearFuenteInterpretacionDocumentoConfirmado({ leerReglasProveedor: async () => assert.fail('no debe leer') })
  const resultado = await crearResolvedorInterpretacionFactura({
    fuenteDocumento, fuenteLocal: fuente(candidato(crearPerfil())), dependenciasLocales: dependencias(),
  }).resolver({ datos })
  assert.equal(resultado.estado, ESTADOS_RESOLUCION.PERFIL_COMPATIBLE)
  assert.throws(() => crearFuenteInterpretacionDocumentoConfirmado(), TypeError)
})

test('no se acepta una propuesta que referencia columnas, renglones o claves inexistentes', async () => {
  const base = {
    version: 1, categoria: 'FACTURA', origen: 'DOCUMENTO', confirmada: false,
    columnasDetalle: [], resolucionCantidadDocumento: null, reglasEconomicas: {}, lineas: [], agrupaciones: null,
    resolucionesPie: [], pieObservado: [], pendientes: [], advertencias: [], bloqueos: [],
  }
  const invalidas = [
    { ...base, columnasDetalle: [{ ordenColumna: 99, semantica: 'CANTIDAD' }] },
    { ...base, lineas: [{ numeroLinea: 99, cantidadSes: '1.000000', presentacion: null }] },
    { ...base, resolucionesPie: [{ claveConcepto: 'tributosGlobalesExtraidos:9', conceptoEstructural: null, tipoResolucion: 'INFORMACION_ADICIONAL', tributoSesId: null, tributosRolesID: null }] },
    { ...base, reglasEconomicas: { ICL: { version: 1, tipo: 'COLUMNA', encabezado: 'No existe', magnitud: 'TOTAL_LINEA' } } },
    { ...base, reglasEconomicas: { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('Descuento comercial asociado', 'TOTAL_LINEA')] } } },
  ]
  for (const propuesta of invalidas) {
    const resolvedor = crearResolvedorInterpretacionFactura({ fuenteDocumento: fuente(validarYNormalizarPropuesta(propuesta)) })
    await assert.rejects(resolvedor.resolver({ datos: crearDocumento() }), (error) => (
      error instanceof InterpretacionFacturaError && error.codigo === 'REFERENCIA_DOCUMENTO_INEXISTENTE'
    ))
  }
})

test('la proyección, la verificación, los módulos neutrales y el adaptador no escriben ni llaman a red', async () => {
  const fetchOriginal = globalThis.fetch
  let llamadasRed = 0
  globalThis.fetch = async () => { llamadasRed += 1; throw new Error('sin red') }
  try {
    await resolverCon(crearPerfilDescuentoSigueArticulo(), crearDocumento({ renglones: [articulo(), concepto('-1.00')] }))
    await crearResolvedorInterpretacionFactura({
      fuenteDocumento: crearFuenteInterpretacionDocumentoConfirmado({ leerReglasProveedor: async () => REGLA_PROVEEDOR }),
    }).resolver({ datos: confirmar(crearDocumento()) })
  } finally {
    globalThis.fetch = fetchOriginal
  }
  assert.equal(llamadasRed, 0)
  const archivos = [
    '../src/domain/interpretacionFactura/documento.js',
    '../src/domain/interpretacionFactura/proyeccion.js',
    '../src/domain/interpretacionFactura/verificacion.js',
    '../src/utils/evaluadorCantidadDocumentoCompras.js',
    '../src/utils/pieFacturaDocumentoCompras.js',
    '../src/services/fuenteInterpretacionDocumentoConfirmadoService.js',
  ]
  for (const ruta of archivos) {
    const fuenteModulo = await readFile(new URL(ruta, import.meta.url), 'utf8')
    for (const importacion of [...fuenteModulo.matchAll(/from '([^']+)'/g)].map((m) => m[1])) {
      assert.doesNotMatch(importacion, /prisma|openai|undici|windev|node:fs|node:http|node:net|config\//i, `${ruta}: ${importacion}`)
    }
    assert.doesNotMatch(fuenteModulo, /\bfetch\(|process\.env|\$transaction|\.create(?:Many)?\(|\.updateMany\(|\.delete(?:Many)?\(|\.upsert\(/, ruta)
  }
  // Ningún módulo de dominio depende de servicios.
  for (const ruta of archivos.slice(0, 3)) {
    const fuenteModulo = await readFile(new URL(ruta, import.meta.url), 'utf8')
    assert.doesNotMatch(fuenteModulo, /from '[^']*services\//, ruta)
  }
  assert.equal(ENCABEZADOS_OBSERVADOS_BASE.length, 10)
})
