import assert from 'node:assert/strict'
import test from 'node:test'

import {
  InterpretacionFacturaError,
  normalizarCuit,
  normalizarEncabezado,
} from '../src/domain/interpretacionFactura/normalizacion.js'
import {
  CLAVES_PROHIBIDAS_PERFIL,
  detectarCamposProhibidos,
  validarYNormalizarPerfil,
} from '../src/domain/interpretacionFactura/perfil.js'
import { validarYNormalizarPropuesta } from '../src/domain/interpretacionFactura/propuesta.js'
import { crearGrupoDescuentos } from '../src/utils/descuentosComercialesAbsorbidos.js'
import {
  CUIT_A,
  crearPerfil,
  crearPerfilDescuentoEnColumna,
  crearPerfilDescuentoEnRenglones,
  crearPerfilPresentacion,
  crearPerfilTotalLinea,
} from './helpers/interpretacionFacturaFixtures.mjs'

const codigoDe = (funcion) => {
  try {
    funcion()
  } catch (error) {
    if (error instanceof InterpretacionFacturaError) return error.codigo
    throw error
  }
  return null
}

// ── Normalización ──
test('el encabezado se normaliza sin tildes, en mayúsculas y con espacios colapsados', () => {
  assert.equal(normalizarEncabezado('  Descripción   del  ítem '), 'DESCRIPCION DEL ITEM')
  assert.equal(normalizarEncabezado(null), '')
})

test('el CUIT portable se normaliza y se valida', () => {
  assert.equal(normalizarCuit('30-11111111-8'), CUIT_A)
  assert.equal(normalizarCuit('30111111119'), null)
  assert.equal(normalizarCuit('123'), null)
  assert.equal(normalizarCuit(30111111118), null)
})

// ── PerfilInterpretacionFactura ──
test('un perfil válido es portable: no contiene identidades internas de empresa', () => {
  const perfil = validarYNormalizarPerfil(crearPerfil())
  assert.deepEqual(detectarCamposProhibidos(perfil), [])
  const serializado = JSON.stringify(perfil)
  for (const clave of CLAVES_PROHIBIDAS_PERFIL) {
    assert.equal(serializado.toLowerCase().includes(`"${clave.toLowerCase()}"`), false, clave)
  }
  assert.equal(perfil.proveedor.cuit, CUIT_A)
  assert.deepEqual(Object.keys(perfil.proveedor), ['cuit'])
  assert.equal(Object.isFrozen(perfil), true)
})

test('se rechazan campos y referencias internas prohibidos dentro de la definición portable', () => {
  const casos = {
    proveedorId: (p) => { p.proveedor.proveedorId = 7 },
    articuloId: (p) => { p.columnas[0].articuloId = 3 },
    hfsql_articulos_id: (p) => { p.hfsql_articulos_id = 9 },
    tributoSesId: (p) => { p.pie.conceptos[2].tributoSesId = 4 },
    tributosSubTablaID: (p) => { p.tributosSubTablaID = 4 },
    tributosRolesID: (p) => { p.pie.conceptos[2].tributosRolesID = 5 },
    usuarioId: (p) => { p.usuarioId = 'u' },
    documentoId: (p) => { p.documentoId = 'd' },
    empresaId: (p) => { p.empresaId = 'e' },
    ordenColumna: (p) => { p.columnas[1].ordenColumna = 2 },
    numeroLinea: (p) => { p.reglas.numeroLinea = 1 },
    respuestaIA: (p) => { p.respuestaIA = {} },
  }
  for (const [clave, mutar] of Object.entries(casos)) {
    const perfil = crearPerfil()
    mutar(perfil)
    let error
    try { validarYNormalizarPerfil(perfil) } catch (e) { error = e }
    assert.ok(error instanceof InterpretacionFacturaError, clave)
    assert.equal(error.codigo, 'CAMPO_PROHIBIDO', clave)
    assert.ok(error.motivos.some((ruta) => ruta.toLowerCase().includes(clave.toLowerCase())), clave)
  }
})

test('el esquema es cerrado: cualquier otra clave desconocida se rechaza', () => {
  const extra = crearPerfil({ metadata: { origen: 'LOCAL' } })
  assert.equal(codigoDe(() => validarYNormalizarPerfil(extra)), 'ESTRUCTURA_INVALIDA')
  const conMetadataEnColumna = crearPerfil()
  conMetadataEnColumna.columnas[0].creadoEn = '2026-10-09'
  assert.equal(codigoDe(() => validarYNormalizarPerfil(conMetadataEnColumna)), 'COLUMNAS_INVALIDAS')
})

test('versión y categoría no soportadas se rechazan con su código', () => {
  assert.equal(codigoDe(() => validarYNormalizarPerfil(crearPerfil({ version: 2 }))), 'VERSION_NO_SOPORTADA')
  assert.equal(codigoDe(() => validarYNormalizarPerfil(crearPerfil({ categoria: 'NOTA_CREDITO' }))), 'CATEGORIA_NO_SOPORTADA')
  assert.equal(codigoDe(() => validarYNormalizarPerfil(null)), 'ESTRUCTURA_INVALIDA')
})

test('el CUIT del proveedor debe ser válido', () => {
  assert.equal(codigoDe(() => validarYNormalizarPerfil(crearPerfil({ proveedor: { cuit: '30111111119' } }))), 'PROVEEDOR_INVALIDO')
  assert.equal(codigoDe(() => validarYNormalizarPerfil(crearPerfil({ proveedor: { cuit: CUIT_A, razonSocial: 'X' } }))), 'PROVEEDOR_INVALIDO')
})

test('las columnas se identifican por encabezado normalizado, no por posición', () => {
  const perfil = crearPerfil()
  perfil.columnas[2].encabezado = '  cant  '
  const normalizado = validarYNormalizarPerfil(perfil)
  assert.equal(normalizado.columnas[2].encabezado, 'CANT')
  const duplicada = crearPerfil()
  duplicada.columnas.push({ encabezado: 'Cant', requerida: false, semantica: 'CANTIDAD' })
  assert.equal(codigoDe(() => validarYNormalizarPerfil(duplicada)), 'COLUMNA_DUPLICADA')
  const semanticaRepetida = crearPerfil()
  semanticaRepetida.columnas.push({ encabezado: 'OTRA CANT', requerida: false, semantica: 'CANTIDAD' })
  assert.equal(codigoDe(() => validarYNormalizarPerfil(semanticaRepetida)), 'SEMANTICA_DUPLICADA')
  const reservada = crearPerfil()
  reservada.columnas.push({ encabezado: 'Descuento comercial asociado', requerida: false, semantica: 'NO_APLICA' })
  assert.equal(codigoDe(() => validarYNormalizarPerfil(reservada)), 'COLUMNA_RESERVADA')
})

test('las reglas usan la gramática económica actual y sólo referencian columnas declaradas', () => {
  const normalizado = validarYNormalizarPerfil(crearPerfil())
  assert.deepEqual(Object.keys(normalizado.reglas).sort(), ['ICL', 'IDC', 'IMP_INTERNO', 'PRECIO_COSTO'])
  assert.deepEqual(normalizado.reglas.PRECIO_COSTO.tokens.map((t) => t.tipo), ['COLUMNA', 'OPERADOR', 'COLUMNA'])

  const referenciaInvalida = crearPerfil()
  referenciaInvalida.reglas.PRECIO_COSTO.tokens[2].encabezado = 'NO DECLARADA'
  assert.equal(codigoDe(() => validarYNormalizarPerfil(referenciaInvalida)), 'REFERENCIA_INTERNA_INVALIDA')

  const tributoInvalido = crearPerfil()
  tributoInvalido.reglas.ICL.encabezado = 'NO DECLARADA'
  assert.equal(codigoDe(() => validarYNormalizarPerfil(tributoInvalido)), 'REFERENCIA_INTERNA_INVALIDA')

  const gramaticaInvalida = crearPerfil()
  gramaticaInvalida.reglas.PRECIO_COSTO.tokens.push({ tipo: 'OPERADOR', valor: '-' })
  assert.equal(codigoDe(() => validarYNormalizarPerfil(gramaticaInvalida)), 'REGLAS_INVALIDAS')

  const destinoDesconocido = crearPerfil()
  destinoDesconocido.reglas.OTRO = destinoDesconocido.reglas.ICL
  assert.equal(codigoDe(() => validarYNormalizarPerfil(destinoDesconocido)), 'REGLAS_INVALIDAS')

  // Un encabezado con otra forma textual se normaliza antes de verificar la referencia.
  const otraForma = crearPerfil()
  otraForma.reglas.IMP_INTERNO.encabezado = '  imp   int '
  assert.equal(validarYNormalizarPerfil(otraForma).reglas.IMP_INTERNO.encabezado, 'IMP INT')
})

test('el contrato representa las variantes económicas sin evaluarlas', () => {
  // precio unitario − impuesto interno, tributos ICL/IDC y pie: perfil base.
  const base = validarYNormalizarPerfil(crearPerfil())
  assert.equal(base.reglas.ICL.magnitud, 'TOTAL_LINEA')
  assert.equal(base.reglas.IDC.magnitud, 'TOTAL_LINEA')
  // precio o neto total de línea.
  const total = validarYNormalizarPerfil(crearPerfilTotalLinea())
  assert.equal(total.reglas.PRECIO_COSTO.tokens[0].magnitudValor, 'TOTAL_LINEA')
  // descuento en columna.
  const enColumna = validarYNormalizarPerfil(crearPerfilDescuentoEnColumna())
  assert.equal(enColumna.reglas.PRECIO_COSTO.tokens.length, 7)
  // descuentos en renglones separados (columna sintética del evaluador y estrategia de asociación).
  const enRenglones = validarYNormalizarPerfil(crearPerfilDescuentoEnRenglones())
  assert.equal(enRenglones.asociacionRenglones.estrategia, 'DESCUENTO_NEGATIVO_ASOCIADO')
  assert.equal(enRenglones.reglas.PRECIO_COSTO.tokens[2].encabezado, 'DESCUENTO COMERCIAL ASOCIADO')
  // Sin la estrategia, esa referencia no está declarada.
  const sinEstrategia = crearPerfilDescuentoEnRenglones()
  sinEstrategia.asociacionRenglones = { estrategia: 'NINGUNA' }
  assert.equal(codigoDe(() => validarYNormalizarPerfil(sinEstrategia)), 'REFERENCIA_INTERNA_INVALIDA')
})

test('cantidad por presentación exige la columna de unidades por presentación declarada', () => {
  const perfil = validarYNormalizarPerfil(crearPerfilPresentacion())
  assert.deepEqual(perfil.cantidad, { semantica: 'PRESENTACION', columnaUnidadesPorPresentacion: 'UXB' })
  const incorrecta = crearPerfilPresentacion()
  incorrecta.cantidad.columnaUnidadesPorPresentacion = 'CANT'
  assert.equal(codigoDe(() => validarYNormalizarPerfil(incorrecta)), 'REFERENCIA_INTERNA_INVALIDA')
  const conColumnaInnecesaria = crearPerfil()
  conColumnaInnecesaria.cantidad.columnaUnidadesPorPresentacion = 'UXB'
  assert.equal(codigoDe(() => validarYNormalizarPerfil(conColumnaInnecesaria)), 'CANTIDAD_INVALIDA')
})

test('el pie describe conceptos por etiqueta normalizada y tributos por clave lógica, nunca por ID', () => {
  const perfil = validarYNormalizarPerfil(crearPerfil())
  assert.deepEqual(perfil.pie.conceptos[2], {
    clasificacion: 'TRIBUTO', etiqueta: 'PERCEPCION IIBB', requerido: false, tributoLogico: 'PERCEPCION_IIBB',
  })
  const idNumerico = crearPerfil()
  idNumerico.pie.conceptos[2].tributoLogico = '12345'
  assert.equal(codigoDe(() => validarYNormalizarPerfil(idNumerico)), 'PIE_INVALIDO')
  const estructuralRepetido = crearPerfil()
  estructuralRepetido.pie.conceptos.push({
    etiqueta: 'OTRO TOTAL', requerido: false, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE',
  })
  assert.equal(codigoDe(() => validarYNormalizarPerfil(estructuralRepetido)), 'PIE_INVALIDO')
  const etiquetaDuplicada = crearPerfil()
  etiquetaDuplicada.pie.conceptos[3].etiqueta = 'Total'
  assert.equal(codigoDe(() => validarYNormalizarPerfil(etiquetaDuplicada)), 'PIE_INVALIDO')
})

// ── PropuestaInterpretacionFactura ──
const propuestaBase = (cambios = {}) => ({
  version: 1,
  categoria: 'FACTURA',
  origen: 'LOCAL',
  confirmada: false,
  columnasDetalle: [{ ordenColumna: 4, semantica: 'PRECIO_UNITARIO_LISTA' }, { ordenColumna: 6, semantica: 'TRIBUTO_LINEA' }],
  resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: 9 },
  reglasEconomicas: {
    PRECIO_COSTO: {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [
        { tipo: 'COLUMNA', encabezado: 'Precio  Unit', magnitudValor: 'UNITARIO_DOCUMENTAL' },
        { tipo: 'OPERADOR', valor: '-' },
        { tipo: 'COLUMNA', encabezado: 'Imp Int', magnitudValor: 'UNITARIO_DOCUMENTAL' },
      ],
    },
  },
  lineas: [{
    numeroLinea: 1,
    cantidadSes: '6.000000',
    presentacion: { unidadesPorPresentacion: '6.000000', packVenta: '1.000000', origen: 'COLUMNA_DOCUMENTO' },
  }],
  agrupaciones: null,
  resolucionesPie: [
    { claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', conceptoEstructural: 'TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL', tributoSesId: null },
  ],
  pieObservado: [{ orden: 2, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', tributoLogico: null }],
  pendientes: ['PIE'],
  advertencias: [{ codigo: 'UNIDAD_NO_VERIFICADA', mensaje: 'Revisar la unidad impresa.', renglones: [1] }],
  bloqueos: [],
  ...cambios,
})

test('la propuesta concreta referencia órdenes y renglones reales y nunca está confirmada', () => {
  const propuesta = validarYNormalizarPropuesta(propuestaBase())
  assert.equal(propuesta.confirmada, false)
  assert.equal(propuesta.origen, 'LOCAL')
  assert.equal(propuesta.columnasDetalle[0].ordenColumna, 4)
  assert.equal(Object.isFrozen(propuesta), true)
  assert.equal(codigoDe(() => validarYNormalizarPropuesta(propuestaBase({ confirmada: true }))), 'PROPUESTA_NO_PUEDE_ESTAR_CONFIRMADA')
})

test('la propuesta valida origen, versión, categoría y esquema cerrado', () => {
  for (const origen of ['DOCUMENTO', 'LOCAL', 'GLOBAL', 'IA']) {
    assert.equal(validarYNormalizarPropuesta(propuestaBase({ origen })).origen, origen)
  }
  assert.equal(codigoDe(() => validarYNormalizarPropuesta(propuestaBase({ origen: 'MANUAL' }))), 'ORIGEN_INVALIDO')
  assert.equal(codigoDe(() => validarYNormalizarPropuesta(propuestaBase({ version: 2 }))), 'VERSION_NO_SOPORTADA')
  assert.equal(codigoDe(() => validarYNormalizarPropuesta(propuestaBase({ categoria: 'REMITO' }))), 'CATEGORIA_NO_SOPORTADA')
  assert.equal(codigoDe(() => validarYNormalizarPropuesta(propuestaBase({ extra: 1 }))), 'ESTRUCTURA_INVALIDA')
})

test('la propuesta reutiliza los contratos de resolución actuales y rechaza formas inválidas', () => {
  const invalidos = {
    COLUMNAS_INVALIDAS: { columnasDetalle: [{ ordenColumna: 1, semantica: 'X' }] },
    CANTIDAD_INVALIDA: { resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: 3 } },
    REGLAS_INVALIDAS: { reglasEconomicas: { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [] } } },
    LINEAS_INVALIDAS: { lineas: [{ numeroLinea: 1, cantidadSes: '6', presentacion: null }] },
    PIE_INVALIDO: { resolucionesPie: [{ claveConcepto: 'X', conceptoEstructural: 'NO_EXISTE', tipoResolucion: 'ESTRUCTURAL', tributoSesId: null }] },
    AGRUPACIONES_INVALIDAS: { agrupaciones: { version: 1, grupos: 'x' } },
    PENDIENTES_INVALIDOS: { pendientes: ['OTRA'] },
    DIAGNOSTICO_INVALIDO: { bloqueos: [{ codigo: 'X' }] },
  }
  for (const [esperado, cambios] of Object.entries(invalidos)) {
    assert.equal(codigoDe(() => validarYNormalizarPropuesta(propuestaBase(cambios))), esperado, esperado)
  }
  // Los contratos legacy y las agrupaciones válidas del documento se aceptan sin cambios de forma.
  assert.deepEqual(
    validarYNormalizarPropuesta(propuestaBase({ resolucionCantidadDocumento: { semanticaCantidad: 'PACK' } })).resolucionCantidadDocumento,
    { semanticaCantidad: 'PACK' },
  )
  const datos = {
    lineas: [
      { numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: { netoLinea: '100.00', ivaAlicuota: '21.00' } },
      { numeroLinea: 2, tipoLinea: 'CONCEPTO', extraido: { netoLinea: '-10.00', ivaAlicuota: '21.00' } },
    ],
  }
  const grupo = crearGrupoDescuentos(datos, 1, [2], 'IA')
  const conAgrupacion = validarYNormalizarPropuesta(propuestaBase({ agrupaciones: { version: 1, grupos: [grupo] } }))
  assert.equal(conAgrupacion.agrupaciones.grupos.length, 1)
})

test('un tributo del pie puede quedar sin resolver (tributoSesId nulo) sin inventar un ID', () => {
  const propuesta = validarYNormalizarPropuesta(propuestaBase({
    resolucionesPie: [{ claveConcepto: 'tributosGlobalesExtraidos:0', conceptoEstructural: null, tipoResolucion: 'TRIBUTO_SES', tributoSesId: null }],
  }))
  assert.equal(propuesta.resolucionesPie[0].tributoSesId, null)
})
