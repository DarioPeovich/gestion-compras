import assert from 'node:assert/strict'
import test from 'node:test'

import { ESTADOS_COMPATIBILIDAD, evaluarCompatibilidadPerfil } from '../src/domain/interpretacionFactura/compatibilidad.js'
import { InterpretacionFacturaError } from '../src/domain/interpretacionFactura/normalizacion.js'
import { validarYNormalizarPropuesta } from '../src/domain/interpretacionFactura/propuesta.js'
import {
  ESTADOS_RESOLUCION,
  crearResolvedorInterpretacionFactura,
} from '../src/domain/interpretacionFactura/resolvedor.js'
import {
  crearFuenteInterpretacionDocumentoConfirmado,
  documentoConfirmadoParaInterpretacion,
} from '../src/services/fuenteInterpretacionDocumentoConfirmadoService.js'
import { documentoComprasListoParaRegistrar } from '../src/services/listoParaRegistrarDocumentoComprasService.js'
import { crearGrupoDescuentos } from '../src/utils/descuentosComercialesAbsorbidos.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'
import { pieFacturaListoParaRegistrar } from '../src/utils/pieFacturaDocumentoCompras.js'
import { crearDocumentoV2DesdeFixture } from './helpers/comprasDocumentoV2Sintetico.mjs'
import {
  articulo,
  concepto,
  confirmarDocumento,
  crearDocumento,
  crearPerfil,
  crearPerfilDescuentoSigueArticulo,
} from './helpers/interpretacionFacturaFixtures.mjs'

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
const candidato = (perfil) => ({ perfil, metadata: null })
const MAESTRO = { packVenta: '1' }
const dependencias = () => ({
  obtenerMaestroLinea: async () => MAESTRO,
  resolverTributoLogico: async ({ tributoLogico }) => (
    tributoLogico === 'PERCEPCION_IIBB' ? { tributoSesId: 31, tributosRolesID: 7 } : null
  ),
})
const resolverCon = async (perfil, datos, origen = 'LOCAL') => crearResolvedorInterpretacionFactura({
  fuenteDocumento: fuente(null),
  [origen === 'LOCAL' ? 'fuenteLocal' : 'fuenteGlobal']: fuente(candidato(perfil)),
  dependenciasLocales: dependencias(),
}).resolver({ datos })

// ═════════════ 1. Documento confirmado: sin falsos positivos ═════════════
const documentoConfirmadoBase = () => confirmarDocumento(crearDocumento({
  renglones: [articulo('6', '600.00'), concepto('50.00'), articulo('3', '300.00')],
}))

test('la línea de base: un documento con la revisión confirmada completa se reconoce', () => {
  assert.equal(documentoConfirmadoParaInterpretacion(documentoConfirmadoBase()), true)
})

test('el contrato actual de listo-para-registrar acepta una economía incompleta; la fuente no', () => {
  const datos = documentoConfirmadoBase()
  datos.lineas[0].resolucionEconomica = { precioCosto: { estado: 'CONFIRMADA' } }
  // Hueco del contrato existente (no se modifica): sólo exige un objeto no nulo en los ARTICULO.
  assert.equal(documentoComprasListoParaRegistrar({ jsonSchemaVersion: 'compras_documento_v2', datos }), true)
  assert.equal(documentoConfirmadoParaInterpretacion(datos), false)
})

test('cada omisión de la revisión confirmada impide reconocer el documento como confirmado', () => {
  const casos = {
    'resolucionEconomica vacía': (d) => { d.lineas[0].resolucionEconomica = {} },
    'sólo precioCosto CONFIRMADA': (d) => { d.lineas[0].resolucionEconomica = { precioCosto: { estado: 'CONFIRMADA' } } },
    'precio confirmado sin valor': (d) => { d.lineas[0].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado = null },
    'precio no confirmado': (d) => { d.lineas[0].resolucionEconomica.precioCosto.estado = 'PROPUESTA' },
    'cantidad sin valor confirmado': (d) => { d.lineas[2].resolucionCantidad.cantidadSesConfirmada = null },
    'cantidad no confirmada': (d) => { d.lineas[2].resolucionCantidad.estado = 'PROPUESTA' },
    'artículo sin ID resuelto': (d) => { d.lineas[0].resolucionArticulo.articuloId = null },
    'artículo no resuelto': (d) => { d.lineas[0].resolucionArticulo.estado = 'PENDIENTE' },
    'CONCEPTO sin NO_APLICA': (d) => { d.lineas[1].resolucionArticulo.estado = 'PENDIENTE' },
    'ajuste incompleto': (d) => { d.lineas[0].resolucionEconomica.ajustePrecisionNeto.valorConfirmado = null },
    'ajuste no confirmado': (d) => { d.lineas[0].resolucionEconomica.ajustePrecisionNeto.estado = 'PROPUESTA' },
    'IVA del concepto incompleto': (d) => { d.lineas[1].resolucionEconomica.iva.ivaTipoIdConfirmado = null },
    'IVA del concepto no confirmado': (d) => { d.lineas[1].resolucionEconomica.iva.estado = 'PROPUESTA' },
    'tributo del destino ausente': (d) => { delete d.lineas[0].resolucionEconomica.impInterno },
    'tributo del destino no confirmado': (d) => { d.lineas[0].resolucionEconomica.impInterno.estado = 'PROPUESTA' },
    'concepto sin economía requerida': (d) => { delete d.lineas[1].resolucionEconomica },
    'tipo no resuelto': (d) => { d.tipoDocumento.estadoResolucion = 'PENDIENTE' },
    'proveedor sin ID válido': (d) => { d.proveedorResuelto.proveedorId = 0 },
    'pie incompleto': (d) => { d.resolucionesPieFactura = d.resolucionesPieFactura.slice(0, 2) },
    'tributo del pie sin rol': (d) => { d.resolucionesPieFactura[2].tributosRolesID = null },
  }
  for (const [nombre, mutar] of Object.entries(casos)) {
    const datos = documentoConfirmadoBase()
    mutar(datos)
    assert.equal(documentoConfirmadoParaInterpretacion(datos), false, nombre)
  }
})

test('una asociación vigente confirma; obsoleta o con procedencia PERFIL no', () => {
  const sinConfirmar = crearDocumento({ renglones: [articulo('6', '600.00'), concepto('-60.00')] })
  const grupo = (origen) => ({ version: 1, grupos: [crearGrupoDescuentos(sinConfirmar, 1, [2], origen)] })
  assert.equal(documentoConfirmadoParaInterpretacion(confirmarDocumento(sinConfirmar, { agrupaciones: grupo('OPERADOR') })), true)
  const obsoleta = confirmarDocumento(sinConfirmar, { agrupaciones: grupo('OPERADOR') })
  obsoleta.lineas[1].extraido.netoLinea = '-50.00'
  assert.equal(documentoConfirmadoParaInterpretacion(obsoleta), false)
  assert.equal(documentoConfirmadoParaInterpretacion(confirmarDocumento(sinConfirmar, { agrupaciones: grupo('PERFIL') })), false)
})

test('el documento confirmado con regla sólo del proveedor sigue prevaleciendo sobre los perfiles', async () => {
  const datos = documentoConfirmadoBase()
  assert.equal(datos.interpretacionEconomicaConfirmada, undefined)
  const regla = { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'Precio  Unit', magnitudValor: 'UNITARIO_DOCUMENTAL' }] } }
  const local = fuente(candidato(crearPerfil()))
  const resultado = await crearResolvedorInterpretacionFactura({
    fuenteDocumento: crearFuenteInterpretacionDocumentoConfirmado({ leerReglasProveedor: async () => regla }),
    fuenteLocal: local,
  }).resolver({ datos })
  assert.equal(resultado.estado, ESTADOS_RESOLUCION.DOCUMENTO_CONFIRMADO)
  assert.deepEqual(resultado.propuesta.reglasEconomicas, regla)
  assert.deepEqual(resultado.propuesta.pieObservado, [])
  assert.equal(local.llamadas.length, 0)
})

// ═════════════ 2. El perfil interpreta el pie observado sin semántica ═════════════
const PERFIL_PIE_OBSERVADO = () => crearPerfil({
  pie: {
    conceptos: [
      { etiqueta: 'Neto mercadería', requerido: true, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO' },
      { etiqueta: 'IVA', requerido: true, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL' },
      { etiqueta: 'Total factura', requerido: true, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE' },
      { etiqueta: 'Percepción IIBB', requerido: false, clasificacion: 'TRIBUTO', tributoLogico: 'PERCEPCION_IIBB' },
      { etiqueta: 'Resumen impuestos', requerido: false, clasificacion: 'INFORMACION_ADICIONAL' },
    ],
  },
})
const TOTALES_VACIOS = { netoGravado: null, netoNoGravado: null, exento: null, iva: null, total: null, tributosTotalesExtraidos: [] }
const PIE_SIN_SEMANTICA = [['Neto mercadería', '500.00'], ['IVA', '105.00'], ['Total factura', '605.00']]
const documentoPieObservado = (cambios = {}) => crearDocumento({
  totales: TOTALES_VACIOS, tributosGlobales: [], pie: PIE_SIN_SEMANTICA, ...cambios,
})

test('etiquetas observadas sin semántica llegan a resoluciones estructurales concretas sin mutar el documento', async () => {
  const datos = documentoPieObservado()
  const original = structuredClone(datos)
  assert.ok(datos.conceptosPieObservados.every((c) => c.semantica === null))
  const { estado, propuesta } = await resolverCon(PERFIL_PIE_OBSERVADO(), datos)
  assert.equal(estado, ESTADOS_RESOLUCION.PERFIL_COMPATIBLE)
  assert.deepEqual(propuesta.pieObservado, [
    { orden: 1, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', tributoLogico: null },
    { orden: 2, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL', tributoLogico: null },
    { orden: 3, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', tributoLogico: null },
  ])
  assert.deepEqual(propuesta.resolucionesPie.map((r) => r.claveConcepto), [
    'ESTRUCTURAL:NETO_GRAVADO', 'ESTRUCTURAL:IVA_TOTAL', 'ESTRUCTURAL:TOTAL_COMPROBANTE',
  ])
  assert.equal(propuesta.pendientes.includes('PIE'), false)
  assert.deepEqual(propuesta.bloqueos, [])
  assert.deepEqual(datos, original, 'la proyección no muta el documento')
  // Sin la interpretación del perfil, el contrato actual no podría construir esos conceptos.
  assert.equal(pieFacturaListoParaRegistrar({ ...datos, resolucionesPieFactura: propuesta.resolucionesPie }), false)
})

test('un tributo observado sin clave posicional conserva su interpretación y se bloquea en forma específica', async () => {
  const datos = documentoPieObservado({ pie: [...PIE_SIN_SEMANTICA, ['Percepción IIBB', '12.00']] })
  const { propuesta } = await resolverCon(PERFIL_PIE_OBSERVADO(), datos)
  assert.deepEqual(propuesta.pieObservado.find((c) => c.orden === 4), {
    orden: 4, clasificacion: 'TRIBUTO', conceptoEstructural: null, tributoLogico: 'PERCEPCION_IIBB',
  })
  assert.deepEqual(propuesta.bloqueos.map((b) => b.codigo), ['TRIBUTO_OBSERVADO_SIN_CLAVE_POSICIONAL'])
  assert.ok(propuesta.pendientes.includes('PIE'))
  assert.equal(propuesta.advertencias.some((a) => a.codigo === 'PIE_NO_LISTO'), false)
  // Nunca se inventa una clave posicional.
  assert.equal(propuesta.resolucionesPie.some((r) => r.tipoResolucion === 'TRIBUTO_SES'), false)
  // Si el mismo tributo existe en una colección posicional, se resuelve allí sin bloqueo.
  const conPosicional = documentoPieObservado({
    pie: [...PIE_SIN_SEMANTICA, ['Percepción IIBB', '12.00']],
    tributosGlobales: [{ codigoObservado: null, descripcionObservada: 'Percepción IIBB', importe: '12.00' }],
  })
  const resuelto = await resolverCon(PERFIL_PIE_OBSERVADO(), conPosicional)
  assert.deepEqual(resuelto.propuesta.bloqueos, [])
  assert.equal(resuelto.propuesta.pendientes.includes('PIE'), false)
  assert.deepEqual(resuelto.propuesta.resolucionesPie.find((r) => r.tipoResolucion === 'TRIBUTO_SES'), {
    claveConcepto: 'tributosGlobalesExtraidos:0', conceptoEstructural: null, tipoResolucion: 'TRIBUTO_SES', tributoSesId: 31, tributosRolesID: 7,
  })
})

test('información adicional observada y etiqueta conocida sin importe', async () => {
  const conInformacion = documentoPieObservado({ pie: [...PIE_SIN_SEMANTICA, ['Resumen impuestos', '117.00']] })
  const r1 = await resolverCon(PERFIL_PIE_OBSERVADO(), conInformacion)
  assert.deepEqual(r1.propuesta.pieObservado.at(-1), {
    orden: 4, clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, tributoLogico: null,
  })
  assert.equal(r1.propuesta.pendientes.includes('PIE'), false)

  const sinImporte = documentoPieObservado({ pie: [...PIE_SIN_SEMANTICA, ['Percepción IIBB', null]] })
  const r2 = await resolverCon(PERFIL_PIE_OBSERVADO(), sinImporte)
  assert.equal(r2.propuesta.pieObservado.some((c) => c.orden === 4), false)
  assert.deepEqual(r2.propuesta.bloqueos, [])
  assert.equal(r2.propuesta.pendientes.includes('PIE'), false)
})

test('una etiqueta material desconocida vuelve AMBIGUO al perfil', async () => {
  const datos = documentoPieObservado({ pie: [...PIE_SIN_SEMANTICA, ['Recargo financiero', '30.00']] })
  assert.deepEqual(evaluarCompatibilidadPerfil(PERFIL_PIE_OBSERVADO(), datos).motivos, [
    { codigo: 'PIE_NO_DECLARADO', detalle: 'RECARGO FINANCIERO' },
  ])
  const resultado = await resolverCon(PERFIL_PIE_OBSERVADO(), datos)
  assert.equal(resultado.estado, ESTADOS_RESOLUCION.SIN_PERFIL_COMPATIBLE)
  assert.equal(resultado.descartados[0].estado, ESTADOS_COMPATIBILIDAD.AMBIGUO)
})

test('la evidencia observada y el total canónico no duplican el concepto', async () => {
  const datos = documentoPieObservado({ totales: { ...TOTALES_VACIOS, total: '605.00' } })
  const { propuesta } = await resolverCon(PERFIL_PIE_OBSERVADO(), datos)
  assert.equal(propuesta.resolucionesPie.filter((r) => r.conceptoEstructural === 'TOTAL_COMPROBANTE').length, 1)
  assert.equal(propuesta.resolucionesPie.find((r) => r.conceptoEstructural === 'TOTAL_COMPROBANTE').claveConcepto, 'ESTRUCTURAL:TOTAL_COMPROBANTE')
  assert.equal(propuesta.pendientes.includes('PIE'), false)
})

test('una semántica ya observada distinta de la del perfil no se reemplaza: bloqueo', async () => {
  const datos = documentoPieObservado()
  datos.conceptosPieObservados[0].semantica = 'NETO_NO_GRAVADO'
  const { propuesta } = await resolverCon(PERFIL_PIE_OBSERVADO(), datos)
  assert.deepEqual(propuesta.bloqueos.map((b) => b.codigo), ['PIE_SEMANTICA_EN_CONFLICTO'])
  assert.ok(propuesta.pendientes.includes('PIE'))
  assert.equal(propuesta.pieObservado.some((c) => c.orden === 1), false)
})

test('el pie observado se proyecta igual para un perfil LOCAL y uno GLOBAL', async () => {
  const datos = documentoPieObservado({ pie: [...PIE_SIN_SEMANTICA, ['Resumen impuestos', '1.00']] })
  const local = await resolverCon(PERFIL_PIE_OBSERVADO(), datos, 'LOCAL')
  const global = await resolverCon(PERFIL_PIE_OBSERVADO(), datos, 'GLOBAL')
  const sinOrigen = (propuesta) => Object.fromEntries(Object.entries(propuesta).filter(([clave]) => clave !== 'origen'))
  assert.deepEqual(sinOrigen(local.propuesta), sinOrigen(global.propuesta))
  assert.equal(local.propuesta.pieObservado.length, 4)
})

test('la propuesta rechaza un pieObservado inexistente o incoherente', async () => {
  const base = {
    version: 1, categoria: 'FACTURA', origen: 'DOCUMENTO', confirmada: false, columnasDetalle: [],
    resolucionCantidadDocumento: null, reglasEconomicas: {}, lineas: [], agrupaciones: null, resolucionesPie: [],
    pendientes: [], advertencias: [], bloqueos: [],
  }
  assert.throws(() => validarYNormalizarPropuesta({ ...base, pieObservado: [{ orden: 1, clasificacion: 'TRIBUTO', conceptoEstructural: null, tributoLogico: null }] }),
    (e) => e.codigo === 'PIE_INVALIDO')
  const inexistente = validarYNormalizarPropuesta({
    ...base, pieObservado: [{ orden: 99, clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, tributoLogico: null }],
  })
  await assert.rejects(
    crearResolvedorInterpretacionFactura({ fuenteDocumento: fuente(inexistente) }).resolver({ datos: documentoPieObservado() }),
    (e) => e instanceof InterpretacionFacturaError && e.codigo === 'REFERENCIA_DOCUMENTO_INEXISTENTE',
  )
})

// ═════════════ 3. Origen PERFIL ═════════════
test('PERFIL sólo indica procedencia: no confirma, no evita la validación ni puede persistirse', async () => {
  const datos = crearDocumento({ renglones: [articulo('6', '600.00'), concepto('-60.00')] })
  const { propuesta } = await resolverCon(crearPerfilDescuentoSigueArticulo(), datos)
  assert.equal(propuesta.agrupaciones.grupos[0].origen, 'PERFIL')
  assert.equal(propuesta.confirmada, false)

  // Una agrupación PERFIL obsoleta se rechaza por la misma verificación determinística.
  const obsoleta = structuredClone(propuesta)
  const desactualizado = structuredClone(datos)
  desactualizado.lineas[1].extraido.netoLinea = '-10.00'
  await assert.rejects(
    crearResolvedorInterpretacionFactura({ fuenteDocumento: fuente({ ...obsoleta, origen: 'DOCUMENTO' }) }).resolver({ datos: desactualizado }),
    (e) => e.codigo === 'REFERENCIA_DOCUMENTO_INEXISTENTE',
  )

  // El documento persistido no admite PERFIL (sí la procedencia de una decisión: IA u OPERADOR).
  const documento = await crearDocumentoV2DesdeFixture()
  const conGrupos = (origen) => ({
    ...documento,
    interpretacionDescuentosConfirmada: {
      version: 1,
      grupos: [{ articuloNumeroLinea: 1, renglonesAbsorbidos: [{ numeroLinea: 2, rol: 'DESCUENTO_COMERCIAL' }], origen, huella: 'h' }],
    },
  })
  assert.doesNotThrow(() => validarDocumentoCompras({ datos: conGrupos('OPERADOR'), jsonSchemaVersion: 'compras_documento_v2' }))
  assert.throws(() => validarDocumentoCompras({ datos: conGrupos('PERFIL'), jsonSchemaVersion: 'compras_documento_v2' }))
})

// ═════════════ 4. Estrategia DESCUENTO_NEGATIVO_SIGUE_A_ARTICULO ═════════════
const gruposDe = (propuesta) => propuesta.agrupaciones?.grupos.map((g) => [g.articuloNumeroLinea, g.renglonesAbsorbidos.map((r) => r.numeroLinea)]) ?? null

test('sólo absorbe CONCEPTO negativos, no cruza otro ARTICULO y no deja positivos absorbidos', async () => {
  const conPositivo = crearDocumento({ renglones: [articulo('6', '600.00'), concepto('15.00'), articulo('3', '300.00'), concepto('-5.00')] })
  const r1 = await resolverCon(crearPerfilDescuentoSigueArticulo(), conPositivo)
  assert.deepEqual(gruposDe(r1.propuesta), [[3, [4]]])
  const cruce = crearDocumento({ renglones: [articulo('6', '600.00'), articulo('3', '300.00'), concepto('-5.00')] })
  const r2 = await resolverCon(crearPerfilDescuentoSigueArticulo(), cruce)
  assert.deepEqual(gruposDe(r2.propuesta), [[2, [3]]])
})

test('ante una relación no unívoca no genera agrupaciones parciales', async () => {
  const datos = crearDocumento({
    renglones: [articulo('6', '600.00'), concepto('-5.00'), concepto('3.00'), concepto('-2.00')],
  })
  const { propuesta } = await resolverCon(crearPerfilDescuentoSigueArticulo(), datos)
  assert.equal(propuesta.agrupaciones, null)
  assert.deepEqual(propuesta.bloqueos.find((b) => b.codigo === 'AGRUPACION_NO_UNIVOCA').renglones, [4])
  assert.ok(propuesta.pendientes.includes('AGRUPACIONES'))
})

test('toda agrupación pasa por evaluarInterpretacionDescuentos', async () => {
  const datos = crearDocumento({ renglones: [articulo('6', '600.00'), { ...concepto('-60.00'), alicuota: '10.50' }] })
  const { propuesta } = await resolverCon(crearPerfilDescuentoSigueArticulo(), datos)
  assert.equal(propuesta.agrupaciones, null)
  assert.equal(propuesta.bloqueos[0].codigo, 'AGRUPACION_INVALIDA')
  assert.match(propuesta.bloqueos[0].mensaje, /ALICUOTA_INCOMPATIBLE/)
})
