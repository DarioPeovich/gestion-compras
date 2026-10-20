import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  ESTADOS_COMPATIBILIDAD,
  calcularFirmaEstructuralDocumento,
  calcularFirmaEstructuralPerfil,
  construirContextoBusquedaPortable,
  evaluarAlcanceDocumento,
  evaluarCompatibilidadPerfil,
} from '../src/domain/interpretacionFactura/compatibilidad.js'
import { validarYNormalizarPerfil } from '../src/domain/interpretacionFactura/perfil.js'
import { validarYNormalizarPropuesta } from '../src/domain/interpretacionFactura/propuesta.js'
import {
  ESTADOS_RESOLUCION,
  crearResolvedorInterpretacionFactura,
} from '../src/domain/interpretacionFactura/resolvedor.js'
import * as gramatica from '../src/utils/reglasEconomicasGramatica.js'
import * as servicioEconomico from '../src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import {
  CUIT_A,
  CUIT_B,
  ENCABEZADOS_OBSERVADOS_BASE,
  PIE_OBSERVADO_BASE,
  TOTALES_BASE,
  articulo,
  crearDocumento,
  crearPerfil,
  crearPerfilDescuentoEnRenglones,
  crearPerfilPresentacion,
} from './helpers/interpretacionFacturaFixtures.mjs'

const estadoDe = (perfil, datos) => evaluarCompatibilidadPerfil(perfil, datos).estado
const codigos = (resultado) => resultado.motivos.map((motivo) => motivo.codigo)
const sinEncabezado = (encabezado) => ENCABEZADOS_OBSERVADOS_BASE.filter((h) => h !== encabezado)

// ── Firma estructural ──
test('cambiar importes, cantidades, comprobante o cantidad de artículos no altera la firma', () => {
  const base = calcularFirmaEstructuralDocumento(crearDocumento())
  assert.equal(calcularFirmaEstructuralDocumento(crearDocumento({ importes: [1, 2, 3, 4, 5, 6] })), base)
  assert.equal(calcularFirmaEstructuralDocumento(crearDocumento({ importes: [9999.99] })), base)
  assert.equal(calcularFirmaEstructuralDocumento(crearDocumento({ numeroComprobante: 77 })), base)
  const otrosImportesPie = PIE_OBSERVADO_BASE.map(([etiqueta]) => [etiqueta, '1.00'])
  assert.equal(calcularFirmaEstructuralDocumento(crearDocumento({ pie: otrosImportesPie })), base)
  // Cambia la estructura => cambia la firma.
  assert.notEqual(calcularFirmaEstructuralDocumento(crearDocumento({ encabezados: [...ENCABEZADOS_OBSERVADOS_BASE, 'Extra'] })), base)
  assert.notEqual(calcularFirmaEstructuralDocumento(crearDocumento({ cuit: CUIT_B })), base)
  assert.notEqual(calcularFirmaEstructuralDocumento(crearDocumento({ pie: [['Total', '1.00']] })), base)
})

test('reordenar filas no altera la firma', () => {
  const datos = crearDocumento({ importes: [10, 20, 30] })
  const reordenado = { ...datos, lineas: [...datos.lineas].reverse() }
  assert.equal(calcularFirmaEstructuralDocumento(reordenado), calcularFirmaEstructuralDocumento(datos))
  assert.equal(estadoDe(crearPerfil(), reordenado), ESTADOS_COMPATIBILIDAD.COMPATIBLE)
})

test('reordenar columnas identificables no altera la firma ni invalida el perfil', () => {
  const invertidos = [...ENCABEZADOS_OBSERVADOS_BASE].reverse()
  const reordenado = crearDocumento({ encabezados: invertidos })
  assert.equal(calcularFirmaEstructuralDocumento(reordenado), calcularFirmaEstructuralDocumento(crearDocumento()))
  const compatibilidad = evaluarCompatibilidadPerfil(crearPerfil(), reordenado)
  assert.equal(compatibilidad.estado, ESTADOS_COMPATIBILIDAD.COMPATIBLE)
  // La resolución sigue a la identidad (encabezado), no a la posición.
  assert.equal(compatibilidad.columnas['PRECIO UNIT'].ordenColumna, invertidos.indexOf('Precio  Unit') + 1)
  assert.equal(compatibilidad.columnas.IMPORTE.ordenColumna, 1)
})

test('la firma del perfil es determinística y no depende del orden declarado', () => {
  const a = validarYNormalizarPerfil(crearPerfil())
  const b = validarYNormalizarPerfil(crearPerfil({ columnas: [...crearPerfil().columnas].reverse() }))
  assert.equal(calcularFirmaEstructuralPerfil(a), calcularFirmaEstructuralPerfil(b))
  assert.match(calcularFirmaEstructuralPerfil(a), /^[0-9a-f]{64}$/)
})

// ── Compatibilidad ──
test('un documento con la estructura del perfil es COMPATIBLE y resuelve las columnas', () => {
  const resultado = evaluarCompatibilidadPerfil(crearPerfil(), crearDocumento())
  assert.equal(resultado.estado, ESTADOS_COMPATIBILIDAD.COMPATIBLE)
  assert.deepEqual(resultado.motivos, [])
  assert.deepEqual(resultado.columnas.DESCRIPCION, { ordenColumna: 2, encabezadoObservado: 'Descripción' })
  assert.deepEqual(resultado.columnas['PRECIO UNIT'], { ordenColumna: 4, encabezadoObservado: 'Precio  Unit' })
})

test('falta de una columna declarada requerida produce INCOMPATIBLE con motivo estructurado', () => {
  const resultado = evaluarCompatibilidadPerfil(crearPerfil(), crearDocumento({ encabezados: sinEncabezado('Cant') }))
  assert.equal(resultado.estado, ESTADOS_COMPATIBILIDAD.INCOMPATIBLE)
  assert.deepEqual(resultado.motivos, [
    { codigo: 'COLUMNA_REQUERIDA_AUSENTE', detalle: 'CANT', referencias: ['DECLARADA_REQUERIDA'] },
  ])
  // Una columna opcional que nada usa puede faltar.
  assert.equal(estadoDe(crearPerfil(), crearDocumento({ encabezados: sinEncabezado('Desc %') })), ESTADOS_COMPATIBILIDAD.COMPATIBLE)
})

test('todo operando de una regla es requerido aunque se declare opcional: cada destino', () => {
  // IMP INT, ICL e IDC están declaradas `requerida: false` en el perfil base.
  const casos = [
    ['Imp Int', 'IMP INT', ['PRECIO_COSTO', 'IMP_INTERNO']],
    ['ICL', 'ICL', ['ICL']],
    ['IDC', 'IDC', ['IDC']],
    ['Precio  Unit', 'PRECIO UNIT', ['DECLARADA_REQUERIDA', 'PRECIO_COSTO']],
  ]
  for (const [observado, clave, referencias] of casos) {
    const resultado = evaluarCompatibilidadPerfil(crearPerfil(), crearDocumento({ encabezados: sinEncabezado(observado) }))
    assert.equal(resultado.estado, ESTADOS_COMPATIBILIDAD.INCOMPATIBLE, observado)
    assert.deepEqual(resultado.motivos, [{ codigo: 'COLUMNA_REQUERIDA_AUSENTE', detalle: clave, referencias }], observado)
  }
  // Un operando de PRECIO_COSTO opcional en sí mismo (DESC %) también es requerido si la regla lo usa.
  const conDescuento = crearPerfil()
  conDescuento.reglas = {
    PRECIO_COSTO: {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [
        { tipo: 'COLUMNA', encabezado: 'PRECIO UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' },
        { tipo: 'OPERADOR', valor: '-' },
        { tipo: 'COLUMNA', encabezado: 'PRECIO UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' },
        { tipo: 'OPERADOR', valor: '*' },
        { tipo: 'COLUMNA_ESCALAR', encabezado: 'DESC %' },
        { tipo: 'OPERADOR', valor: '/' },
        { tipo: 'CONSTANTE', valor: '100' },
      ],
    },
  }
  const sinDescuento = evaluarCompatibilidadPerfil(conDescuento, crearDocumento({ encabezados: sinEncabezado('Desc %') }))
  assert.deepEqual(sinDescuento.motivos, [{ codigo: 'COLUMNA_REQUERIDA_AUSENTE', detalle: 'DESC %', referencias: ['PRECIO_COSTO'] }])
})

test('la columna de la estrategia de cantidad es requerida', () => {
  const resultado = evaluarCompatibilidadPerfil(crearPerfilPresentacion(), crearDocumento({ encabezados: sinEncabezado('UXB') }))
  assert.equal(resultado.estado, ESTADOS_COMPATIBILIDAD.INCOMPATIBLE)
  assert.deepEqual(resultado.motivos, [{ codigo: 'COLUMNA_REQUERIDA_AUSENTE', detalle: 'UXB', referencias: ['CANTIDAD'] }])
  // Sin estrategia por presentación, UXB vuelve a ser opcional.
  assert.equal(estadoDe(crearPerfil(), crearDocumento({ encabezados: sinEncabezado('UXB') })), ESTADOS_COMPATIBILIDAD.COMPATIBLE)
})

test('la columna sintética de descuentos asociados no se exige al documento', () => {
  assert.equal(estadoDe(crearPerfilDescuentoEnRenglones(), crearDocumento()), ESTADOS_COMPATIBILIDAD.COMPATIBLE)
})

test('dos columnas que satisfacen la misma referencia producen AMBIGUO', () => {
  const duplicada = crearDocumento({ encabezados: [...ENCABEZADOS_OBSERVADOS_BASE, 'PRECIO UNIT'] })
  const resultado = evaluarCompatibilidadPerfil(crearPerfil(), duplicada)
  assert.equal(resultado.estado, ESTADOS_COMPATIBILIDAD.AMBIGUO)
  assert.deepEqual(resultado.motivos, [{ codigo: 'COLUMNA_AMBIGUA', detalle: 'PRECIO UNIT', ordenes: [4, 11] }])
  const opcionalDuplicada = crearDocumento({ encabezados: [...ENCABEZADOS_OBSERVADOS_BASE, 'imp int'] })
  assert.equal(estadoDe(crearPerfil(), opcionalDuplicada), ESTADOS_COMPATIBILIDAD.AMBIGUO)
  // Una columna faltante prevalece sobre la ambigüedad.
  const ambosProblemas = crearDocumento({ encabezados: [...sinEncabezado('Cant'), 'imp int'] })
  assert.equal(estadoDe(crearPerfil(), ambosProblemas), ESTADOS_COMPATIBILIDAD.INCOMPATIBLE)
})

test('una columna económica nueva no declarada produce AMBIGUO; una conocida NO_APLICA no', () => {
  const nueva = crearDocumento({ encabezados: [...ENCABEZADOS_OBSERVADOS_BASE, 'Bonif $'] })
  const resultado = evaluarCompatibilidadPerfil(crearPerfil(), nueva)
  assert.equal(resultado.estado, ESTADOS_COMPATIBILIDAD.AMBIGUO)
  assert.deepEqual(resultado.motivos, [{ codigo: 'COLUMNA_NO_DECLARADA', detalle: 'BONIF $' }])

  const conocida = crearPerfil()
  conocida.columnas.push({ encabezado: 'BONIF $', requerida: false, semantica: 'NO_APLICA' })
  assert.equal(estadoDe(conocida, nueva), ESTADOS_COMPATIBILIDAD.COMPATIBLE)
  // Declararla NO_APLICA no la vuelve requerida.
  assert.equal(estadoDe(conocida, crearDocumento()), ESTADOS_COMPATIBILIDAD.COMPATIBLE)
})

test('una columna sin encabezado con datos es AMBIGUA; una demostrablemente vacía no impide el perfil', () => {
  const encabezados = [...ENCABEZADOS_OBSERVADOS_BASE, '   ']
  const conDatos = crearDocumento({ encabezados, renglones: [articulo('6', '600.00', { '   ': '12.50' }), articulo()] })
  assert.deepEqual(evaluarCompatibilidadPerfil(crearPerfil(), conDatos).motivos, [{ codigo: 'COLUMNA_SIN_ENCABEZADO', detalle: 11 }])
  const vacia = crearDocumento({ encabezados })
  assert.equal(estadoDe(crearPerfil(), vacia), ESTADOS_COMPATIBILIDAD.COMPATIBLE)
  // Sin celdas conservadas (documento histórico) no puede probarse que esté vacía.
  const sinCeldas = crearDocumento({ encabezados })
  sinCeldas.lineas.forEach((linea) => { delete linea.extraido.valoresColumnasDetalleObservados })
  assert.deepEqual(evaluarCompatibilidadPerfil(crearPerfil(), sinCeldas).motivos, [
    { codigo: 'COLUMNA_SIN_ENCABEZADO', detalle: 11, motivo: 'SIN_EVIDENCIA_DE_CELDAS' },
  ])
})

test('un concepto material nuevo en el pie es AMBIGUO; una etiqueta sin importe no crea obligación', () => {
  const nuevoMaterial = crearDocumento({ pie: [...PIE_OBSERVADO_BASE, ['Percepción IVA', '12.34']] })
  const resultado = evaluarCompatibilidadPerfil(crearPerfil(), nuevoMaterial)
  assert.equal(resultado.estado, ESTADOS_COMPATIBILIDAD.AMBIGUO)
  assert.deepEqual(resultado.motivos, [{ codigo: 'PIE_NO_DECLARADO', detalle: 'PERCEPCION IVA' }])

  for (const importe of [null, '0.00']) {
    const sinImporte = crearDocumento({ pie: [...PIE_OBSERVADO_BASE, ['Observaciones', importe]] })
    assert.equal(estadoDe(crearPerfil(), sinImporte), ESTADOS_COMPATIBILIDAD.COMPATIBLE, String(importe))
  }
  const materialSinEtiqueta = crearDocumento({ pie: [...PIE_OBSERVADO_BASE, [null, '7.00']] })
  assert.deepEqual(evaluarCompatibilidadPerfil(crearPerfil(), materialSinEtiqueta).motivos, [{ codigo: 'PIE_SIN_ETIQUETA', detalle: 4 }])
})

test('el pie requerido ausente es INCOMPATIBLE y una etiqueta repetida es AMBIGUA', () => {
  const sinTotal = crearDocumento({ pie: [['Subtotal neto', '10.00']], totales: { ...TOTALES_BASE, total: null } })
  assert.deepEqual(evaluarCompatibilidadPerfil(crearPerfil(), sinTotal).motivos, [
    { codigo: 'PIE_REQUERIDO_AUSENTE', detalle: 'TOTAL' },
  ])
  const repetido = crearDocumento({ pie: [...PIE_OBSERVADO_BASE, ['total', '1.00']] })
  assert.equal(estadoDe(crearPerfil(), repetido), ESTADOS_COMPATIBILIDAD.AMBIGUO)
  // Un concepto opcional ausente no impide la compatibilidad.
  assert.equal(
    estadoDe(crearPerfil(), crearDocumento({ pie: [['Subtotal neto', '10.00'], ['Total', '12.10']] })),
    ESTADOS_COMPATIBILIDAD.COMPATIBLE,
  )
})

test('un CUIT distinto o ausente produce INCOMPATIBLE', () => {
  assert.deepEqual(codigos(evaluarCompatibilidadPerfil(crearPerfil(), crearDocumento({ cuit: CUIT_B }))), ['CUIT_DISTINTO'])
  const sinCuit = crearDocumento()
  sinCuit.proveedorExtraido = { cuit: null, razonSocial: 'X', cuitObservado: null }
  assert.deepEqual(codigos(evaluarCompatibilidadPerfil(crearPerfil(), sinCuit)), ['CUIT_AUSENTE'])
  const soloObservado = crearDocumento()
  soloObservado.proveedorExtraido = { cuit: null, razonSocial: 'X', cuitObservado: '30-11111111-8' }
  assert.equal(estadoDe(crearPerfil(), soloObservado), ESTADOS_COMPATIBILIDAD.COMPATIBLE)
  assert.equal(estadoDe(crearPerfil({ proveedor: { cuit: '30-11111111-8' } }), crearDocumento()), ESTADOS_COMPATIBILIDAD.COMPATIBLE)
})

test('una versión desconocida produce VERSION_NO_SOPORTADA', () => {
  for (const version of [2, 99, 0, '1', null, undefined]) {
    const resultado = evaluarCompatibilidadPerfil(crearPerfil({ version }), crearDocumento())
    assert.equal(resultado.estado, ESTADOS_COMPATIBILIDAD.VERSION_NO_SOPORTADA, String(version))
  }
  assert.equal(estadoDe(null, crearDocumento()), ESTADOS_COMPATIBILIDAD.VERSION_NO_SOPORTADA)
})

test('un perfil con referencia interna inválida o campo prohibido no es compatible', () => {
  const referencia = crearPerfil()
  referencia.reglas.PRECIO_COSTO.tokens[2].encabezado = 'NO DECLARADA'
  const resultado = evaluarCompatibilidadPerfil(referencia, crearDocumento())
  assert.equal(resultado.estado, ESTADOS_COMPATIBILIDAD.INCOMPATIBLE)
  assert.deepEqual(codigos(resultado), ['PERFIL_INVALIDO'])
  assert.equal(resultado.motivos[0].detalle, 'REFERENCIA_INTERNA_INVALIDA')
  const conId = crearPerfil()
  conId.proveedor.proveedorId = 5
  assert.equal(evaluarCompatibilidadPerfil(conId, crearDocumento()).motivos[0].detalle, 'CAMPO_PROHIBIDO')
})

// ── Alcance ──
test('Factura A/B/C entra en alcance; NC, ND, Remito y notas internas quedan fuera', () => {
  for (const letra of ['A', 'B', 'C']) {
    const datos = crearDocumento({ letra, codigoSesResuelto: `FacCmp_${letra}` })
    assert.deepEqual(evaluarAlcanceDocumento(datos), { enAlcance: true, motivo: null })
    assert.equal(estadoDe(crearPerfil(), datos), ESTADOS_COMPATIBILIDAD.COMPATIBLE)
  }
  assert.equal(evaluarAlcanceDocumento(crearDocumento({ codigoSesResuelto: null })).enAlcance, true)
  const fuera = [
    crearDocumento({ categoria: 'NOTA_CREDITO', codigoSesResuelto: 'NCCmp_A' }),
    crearDocumento({ categoria: 'NOTA_DEBITO', codigoSesResuelto: 'NDCmp_A' }),
    crearDocumento({ categoria: 'REMITO', letra: null, codigoSesResuelto: 'RtoCmp' }),
    crearDocumento({ categoria: 'OTRO', letra: null, codigoSesResuelto: null }),
    crearDocumento({ categoria: 'NO_IDENTIFICADO', letra: null, codigoSesResuelto: null }),
    crearDocumento({ codigoSesResuelto: 'NotaInterna_A' }),
    crearDocumento({ letra: 'X' }),
  ]
  for (const datos of fuera) {
    assert.equal(evaluarAlcanceDocumento(datos).enAlcance, false)
    // Aunque su estructura sea idéntica a la del perfil, no es compatible.
    const resultado = evaluarCompatibilidadPerfil(crearPerfil(), datos)
    assert.equal(resultado.estado, ESTADOS_COMPATIBILIDAD.INCOMPATIBLE)
    assert.ok(codigos(resultado).includes('FUERA_DE_ALCANCE'))
  }
})

// ── Resolvedor ──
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
const candidato = (perfil, metadata = { id: 'meta' }) => ({ perfil, metadata })
const sinOrigen = (propuesta) => Object.fromEntries(Object.entries(propuesta).filter(([clave]) => clave !== 'origen'))
const resolvedor = ({ documento = fuente(null), local = null, global = null } = {}) => crearResolvedorInterpretacionFactura({
  fuenteDocumento: documento, fuenteLocal: local, fuenteGlobal: global,
})

const propuestaDocumento = () => validarYNormalizarPropuesta({
  version: 1,
  categoria: 'FACTURA',
  origen: 'DOCUMENTO',
  confirmada: false,
  columnasDetalle: [{ ordenColumna: 4, semantica: 'PRECIO_UNITARIO_LISTA' }],
  resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
  reglasEconomicas: {},
  lineas: [],
  agrupaciones: null,
  resolucionesPie: [],
  pieObservado: [],
  pendientes: ['LINEAS'],
  advertencias: [],
  bloqueos: [],
})

test('la fuente del documento confirmado es obligatoria: no hay heurística por defecto', () => {
  assert.throws(() => crearResolvedorInterpretacionFactura(), TypeError)
  assert.throws(() => crearResolvedorInterpretacionFactura({ fuenteLocal: fuente(null) }), TypeError)
  assert.throws(() => crearResolvedorInterpretacionFactura({ fuenteDocumento: {} }), TypeError)
  assert.throws(() => resolvedor({ local: {} }), TypeError)
})

test('la interpretación confirmada del mismo documento prevalece sobre cualquier perfil', async () => {
  const documento = fuente(propuestaDocumento())
  const local = fuente(candidato(crearPerfil()))
  const global = fuente(candidato(crearPerfil()))
  const datos = crearDocumento()
  const resultado = await resolvedor({ documento, local, global }).resolver({ datos })
  assert.equal(resultado.estado, ESTADOS_RESOLUCION.DOCUMENTO_CONFIRMADO)
  assert.equal(resultado.origen, 'DOCUMENTO')
  assert.equal(resultado.propuesta.origen, 'DOCUMENTO')
  assert.equal(resultado.propuesta.confirmada, false)
  assert.equal(local.llamadas.length + global.llamadas.length, 0)
  // La fuente del documento es local y sí recibe el documento.
  assert.equal(documento.llamadas[0].datos, datos)
})

test('un perfil local compatible prevalece sobre uno global y su estado es PERFIL_COMPATIBLE', async () => {
  const local = fuente(candidato(crearPerfil(), { fuente: 'local' }))
  const global = fuente(candidato(crearPerfil(), { fuente: 'global' }))
  const resultado = await resolvedor({ local, global }).resolver({ datos: crearDocumento() })
  assert.equal(resultado.estado, ESTADOS_RESOLUCION.PERFIL_COMPATIBLE)
  assert.equal(resultado.origen, 'LOCAL')
  assert.equal(resultado.propuesta.origen, 'LOCAL')
  assert.deepEqual(resultado.metadata, { fuente: 'local' })
  assert.equal(global.llamadas.length, 0)
  // Un perfil compatible no significa "todo resuelto": la proyección conserva pendientes.
  assert.deepEqual(resultado.propuesta.pendientes, ['LINEAS', 'PIE'])
  assert.notEqual(resultado.estado, 'RESUELTA')
})

test('la fuente GLOBAL recibe sólo el contexto portable y la LOCAL además su identidad local', async () => {
  const datos = crearDocumento({ importes: [98765.43, 55555.55], numeroComprobante: 424242 })
  const verificar = (contextoRecibido) => {
    const { local: identidadLocal, ...contexto } = contextoRecibido
    if (identidadLocal !== undefined) assert.deepEqual(identidadLocal, { proveedorId: 501 })
    assert.deepEqual(Object.keys(contexto).sort(), ['categoria', 'cuit', 'estructura', 'firma', 'version'])
    assert.deepEqual(Object.keys(contexto.estructura).sort(), ['columnas', 'pie'])
    assert.equal(contexto.cuit, CUIT_A)
    assert.equal(contexto.categoria, 'FACTURA')
    assert.equal(contexto.version, 1)
    assert.equal(contexto.firma, calcularFirmaEstructuralDocumento(datos))
    assert.ok(contexto.estructura.columnas.every((c) => typeof c === 'string'))
    assert.ok(contexto.estructura.pie.every((c) => typeof c === 'string'))
    const serializado = JSON.stringify(contexto)
    for (const prohibido of ['datos', 'lineas', 'importe', 'netoLinea', 'encabezado', 'conceptosPieObservados',
      'valorDecimal', 'razonSocial', 'tipoDocumento', 'numeroLinea', 'ordenColumna']) {
      assert.equal(serializado.includes(`"${prohibido}"`), false, prohibido)
    }
    for (const valor of ['98765', '55555', '424242', '1234.56', '99999.99', 'Proveedor Generico']) {
      assert.equal(serializado.includes(valor), false, valor)
    }
    return null
  }
  const local = fuente(verificar)
  const global = fuente(verificar)
  const resultado = await resolvedor({ local, global }).resolver({ datos })
  assert.equal(resultado.estado, ESTADOS_RESOLUCION.SIN_PERFIL_COMPATIBLE)
  assert.equal(global.llamadas.length, 1)
  assert.equal(local.llamadas.length, 1)
  assert.deepEqual(construirContextoBusquedaPortable(datos), global.llamadas[0])
  // La global nunca recibe identidad local; la local sí, para recuperar el perfil activo.
  assert.equal(Object.hasOwn(global.llamadas[0], 'local'), false)
  assert.deepEqual(local.llamadas[0].local, { proveedorId: 501 })
  // Cada fuente recibe su propia copia.
  assert.notEqual(local.llamadas[0].estructura, global.llamadas[0].estructura)
})

test('un perfil local incompatible no impide usar un perfil global compatible', async () => {
  const incompatible = crearPerfil()
  incompatible.columnas = incompatible.columnas.map((c) => (c.encabezado === 'CANT' ? { ...c, encabezado: 'CANTIDAD ENTREGADA' } : c))
  const resultado = await resolvedor({
    local: fuente(candidato(incompatible, { fuente: 'local' })),
    global: fuente(candidato(crearPerfil(), { fuente: 'global' })),
  }).resolver({ datos: crearDocumento() })
  assert.equal(resultado.estado, ESTADOS_RESOLUCION.PERFIL_COMPATIBLE)
  assert.equal(resultado.origen, 'GLOBAL')
  assert.deepEqual(resultado.metadata, { fuente: 'global' })
  assert.equal(resultado.descartados.length, 1)
  assert.equal(resultado.descartados[0].origen, 'LOCAL')
  assert.equal(resultado.descartados[0].estado, ESTADOS_COMPATIBILIDAD.INCOMPATIBLE)
  assert.deepEqual(codigos(resultado.descartados[0]), ['COLUMNA_REQUERIDA_AUSENTE', 'COLUMNA_NO_DECLARADA'])
})

test('un perfil al que le falta un operando nunca produce una propuesta parcial', async () => {
  for (const faltante of ['Imp Int', 'ICL', 'IDC']) {
    const resultado = await resolvedor({ local: fuente(candidato(crearPerfil())) })
      .resolver({ datos: crearDocumento({ encabezados: sinEncabezado(faltante) }) })
    assert.equal(resultado.estado, ESTADOS_RESOLUCION.SIN_PERFIL_COMPATIBLE, faltante)
    assert.equal(resultado.propuesta, null)
    assert.equal(resultado.descartados[0].estado, ESTADOS_COMPATIBILIDAD.INCOMPATIBLE)
  }
})

test('un perfil local y uno global equivalentes producen el mismo contrato para el consumidor', async () => {
  const datos = crearDocumento()
  const local = await resolvedor({ local: fuente(candidato(crearPerfil(), { a: 1 })) }).resolver({ datos })
  const global = await resolvedor({ global: fuente(candidato(crearPerfil(), { b: 2 })) }).resolver({ datos })
  assert.equal(local.origen, 'LOCAL')
  assert.equal(global.origen, 'GLOBAL')
  assert.equal(local.estado, global.estado)
  assert.deepEqual(sinOrigen(local.propuesta), sinOrigen(global.propuesta))
  assert.deepEqual(Object.keys(local.propuesta), Object.keys(global.propuesta))
})

test('la propuesta de un perfil compila las claves lógicas a los encabezados reales', async () => {
  const datos = crearDocumento({ encabezados: [...ENCABEZADOS_OBSERVADOS_BASE].reverse() })
  const { propuesta } = await resolvedor({ local: fuente(candidato(crearPerfilPresentacion())) }).resolver({ datos })
  const orden = (encabezado) => datos.estructuraColumnasDetalle.find((c) => c.encabezadoObservado === encabezado).ordenColumna
  assert.deepEqual(propuesta.reglasEconomicas.PRECIO_COSTO.tokens.map((t) => t.encabezado ?? t.valor), ['Precio  Unit', '-', 'Imp Int'])
  assert.equal(propuesta.reglasEconomicas.ICL.encabezado, 'ICL')
  assert.equal(propuesta.reglasEconomicas.IMP_INTERNO.encabezado, 'Imp Int')
  assert.deepEqual(propuesta.resolucionCantidadDocumento, {
    version: 2, semanticaCantidad: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: orden('UXB'),
  })
  assert.equal(propuesta.columnasDetalle.find((c) => c.semantica === 'PRECIO_UNITARIO_LISTA').ordenColumna, orden('Precio  Unit'))
  // Sin dependencias locales: líneas y tributo del pie quedan pendientes, nunca inventados.
  assert.deepEqual(propuesta.pendientes, ['LINEAS', 'PIE'])
  assert.deepEqual(propuesta.lineas, [])
  assert.deepEqual(propuesta.bloqueos.map((b) => b.codigo), ['TRIBUTO_LOGICO_SIN_CORRESPONDENCIA'])
  assert.equal(propuesta.confirmada, false)
})

test('la columna sintética de descuentos asociados se conserva literal y la agrupación queda pendiente', async () => {
  const resultado = await resolvedor({ global: fuente(candidato(crearPerfilDescuentoEnRenglones())) })
    .resolver({ datos: crearDocumento() })
  const tokens = resultado.propuesta.reglasEconomicas.PRECIO_COSTO.tokens
  assert.equal(tokens[0].encabezado, 'Importe')
  assert.equal(tokens[2].encabezado, 'Descuento comercial asociado')
  // El documento base no tiene descuentos negativos: la regla no puede aplicarse sin agrupación.
  assert.deepEqual(resultado.propuesta.pendientes, ['LINEAS', 'AGRUPACIONES', 'PIE'])
  assert.ok(resultado.propuesta.bloqueos.some((b) => b.codigo === 'REGLA_REQUIERE_AGRUPACION'))
  assert.equal(resultado.propuesta.agrupaciones, null)
})

test('sin perfiles compatibles se devuelve un estado explícito de ausencia', async () => {
  const vacio = await resolvedor().resolver({ datos: crearDocumento() })
  assert.deepEqual(vacio, {
    estado: ESTADOS_RESOLUCION.SIN_PERFIL_COMPATIBLE, origen: null, propuesta: null, metadata: null, descartados: [], motivo: null,
    seccionesNoAplicadas: [],
  })
  const sinCoincidencia = await resolvedor({
    local: fuente(null),
    global: fuente(candidato(crearPerfil({ proveedor: { cuit: CUIT_B } }))),
  }).resolver({ datos: crearDocumento() })
  assert.equal(sinCoincidencia.estado, ESTADOS_RESOLUCION.SIN_PERFIL_COMPATIBLE)
  assert.equal(sinCoincidencia.propuesta, null)
  assert.deepEqual(sinCoincidencia.descartados.map((d) => [d.origen, d.estado]), [['GLOBAL', 'INCOMPATIBLE']])
  const ambiguo = await resolvedor({ local: fuente(candidato(crearPerfil())) })
    .resolver({ datos: crearDocumento({ encabezados: [...ENCABEZADOS_OBSERVADOS_BASE, 'Bonif $'] }) })
  assert.equal(ambiguo.estado, ESTADOS_RESOLUCION.SIN_PERFIL_COMPATIBLE)
  assert.equal(ambiguo.descartados[0].estado, ESTADOS_COMPATIBILIDAD.AMBIGUO)
  const versionDesconocida = await resolvedor({ local: fuente(candidato(crearPerfil({ version: 9 }))) })
    .resolver({ datos: crearDocumento() })
  assert.equal(versionDesconocida.descartados[0].estado, ESTADOS_COMPATIBILIDAD.VERSION_NO_SOPORTADA)
})

test('un documento que no es Factura queda fuera de alcance sin consultar fuentes', async () => {
  const local = fuente(candidato(crearPerfil()))
  const global = fuente(candidato(crearPerfil()))
  const documento = fuente(null)
  const instancia = resolvedor({ documento, local, global })
  for (const categoria of ['NOTA_CREDITO', 'NOTA_DEBITO', 'REMITO', 'OTRO']) {
    const resultado = await instancia.resolver({ datos: crearDocumento({ categoria, codigoSesResuelto: null }) })
    assert.equal(resultado.estado, ESTADOS_RESOLUCION.FUERA_DE_ALCANCE, categoria)
    assert.equal(resultado.propuesta, null)
  }
  const interna = await instancia.resolver({ datos: crearDocumento({ codigoSesResuelto: 'NotaInterna_A' }) })
  assert.equal(interna.estado, ESTADOS_RESOLUCION.FUERA_DE_ALCANCE)
  assert.equal(local.llamadas.length + global.llamadas.length + documento.llamadas.length, 0)
})

test('la fuente del documento sólo puede producir propuestas con origen DOCUMENTO', async () => {
  const { propuesta } = await resolvedor({ local: fuente(candidato(crearPerfil())) }).resolver({ datos: crearDocumento() })
  await assert.rejects(resolvedor({ documento: fuente(propuesta) }).resolver({ datos: crearDocumento() }), TypeError)
})

test('la gramática económica vive en un módulo neutral y el servicio conserva sus exportaciones', () => {
  for (const nombre of [
    'ReglasEconomicasTransitoriasError', 'validarReglasEconomicasTransitorias',
    'normalizarReglasEconomicasDocumentales', 'normalizarReglasEconomicasParciales',
  ]) {
    assert.equal(typeof gramatica[nombre], 'function', nombre)
    assert.equal(servicioEconomico[nombre], gramatica[nombre], nombre)
  }
})

test('el resolvedor no escribe en base ni llama a red, y el dominio no depende de servicios', async () => {
  const fetchOriginal = globalThis.fetch
  let llamadasRed = 0
  globalThis.fetch = async () => { llamadasRed += 1; throw new Error('sin red') }
  try {
    await resolvedor({ documento: fuente(propuestaDocumento()) }).resolver({ datos: crearDocumento() })
    await resolvedor({ local: fuente(candidato(crearPerfil())) }).resolver({ datos: crearDocumento() })
  } finally {
    globalThis.fetch = fetchOriginal
  }
  assert.equal(llamadasRed, 0)

  const directorios = [
    new URL('../src/domain/interpretacionFactura/', import.meta.url),
  ]
  const archivos = []
  for (const directorio of directorios) {
    for (const nombre of (await readdir(directorio)).filter((n) => n.endsWith('.js'))) archivos.push(new URL(nombre, directorio))
  }
  archivos.push(new URL('../src/utils/reglasEconomicasGramatica.js', import.meta.url))
  assert.ok(archivos.length >= 7)
  for (const archivo of archivos) {
    const fuenteModulo = await readFile(archivo, 'utf8')
    const importaciones = [...fuenteModulo.matchAll(/from '([^']+)'/g)].map((m) => m[1])
    for (const ruta of importaciones) {
      assert.doesNotMatch(ruta, /services\/|prisma|openai|undici|windev|node:fs|node:http|node:net|config\//i, `${archivo}: ${ruta}`)
    }
    assert.doesNotMatch(
      fuenteModulo,
      /\bfetch\(|process\.env|prisma|\$transaction|\.create(?:Many)?\(|\.updateMany\(|\.delete(?:Many)?\(|\.upsert\(/i,
      String(archivo),
    )
  }
})
