import assert from 'node:assert/strict'
import test from 'node:test'

import { construirPerfilInterpretacionFacturaDesdeRevisionConfirmada } from '../src/domain/interpretacionFactura/aprendizaje.js'
import { ESTADOS_RESOLUCION, crearResolvedorInterpretacionFactura } from '../src/domain/interpretacionFactura/resolvedor.js'
import {
  proyectarInterpretacionPerfilPublica,
  resolverInterpretacionPerfilRevision,
} from '../src/services/interpretacionPerfilRevisionService.js'
import { crearAprendizajePerfilInterpretacionFactura } from '../src/services/perfilInterpretacionFacturaLocalService.js'
import {
  CUIT_COMBUSTIBLE,
  PROVEEDOR_COMBUSTIBLE,
  REGLAS_COMBUSTIBLE,
  primeraFacturaConfirmada,
  segundaFacturaCombustible,
} from './helpers/facturaCombustibleColumnasFixtures.mjs'
import {
  articulo,
  concepto,
  crearDocumento,
  crearPerfil,
  crearPerfilDescuentoEnRenglones,
  crearPerfilDescuentoSigueArticulo,
} from './helpers/interpretacionFacturaFixtures.mjs'
import { crearRepoMappingTributario, crearRepoPerfiles } from './helpers/repositoriosPerfilEnMemoria.mjs'

// Puente perfil aprendido → GET /revision para la ECONOMÍA. El perfil aprende reglas (decisiones
// portables); la propuesta interna las compila contra el documento compatible; la proyección pública
// debe transportar las decisiones (la regla de precio validada y la agrupación de descuentos
// derivada del documento ACTUAL), nunca resultados calculados de otra factura, ni el pie.

const aprenderPrimera = async () => {
  const tx = { compras_perfil_interpretacion_factura: crearRepoPerfiles(), compras_tributos_mapeo_proveedor: crearRepoMappingTributario() }
  await crearAprendizajePerfilInterpretacionFactura({ registrar: () => {} }).aprender({
    tx, datos: primeraFacturaConfirmada(), jsonSchemaVersion: 'compras_documento_v2', reglasEconomicas: structuredClone(REGLAS_COMBUSTIBLE),
    proveedorId: PROVEEDOR_COMBUSTIBLE, cuitProveedor: CUIT_COMBUSTIBLE, omitirAprendizajeTributarioPieV1: true,
  })
  return tx.compras_perfil_interpretacion_factura.filas
}
const PRECIO_COMPILADO = Object.freeze({
  version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'PRECIO/UNI', magnitudValor: 'UNITARIO_DOCUMENTAL' }],
})
const resolverCon = (perfil, datos) => crearResolvedorInterpretacionFactura({
  fuenteDocumento: { obtener: async () => null },
  fuenteLocal: { obtener: async () => ({ perfil, metadata: { perfilId: '1', revision: 1 } }) },
}).resolver({ datos, pieIndependiente: true })

test('regresión: la propuesta interna compila PRECIO_COSTO y GET /revision lo transporta validado', async () => {
  const filas = await aprenderPrimera()
  assert.deepEqual(filas[0].perfil_json.reglas.PRECIO_COSTO, PRECIO_COMPILADO, 'el perfil aprendió la regla')
  const datos = segundaFacturaCombustible()
  const interna = await resolverCon(filas[0].perfil_json, datos)
  assert.equal(interna.estado, ESTADOS_RESOLUCION.PERFIL_COMPATIBLE)
  assert.deepEqual(interna.propuesta.reglasEconomicas.PRECIO_COSTO, PRECIO_COMPILADO, 'la propuesta interna la compila')
  const publica = await resolverInterpretacionPerfilRevision({
    db: { compras_perfil_interpretacion_factura: crearRepoPerfiles(filas) }, datos, proveedorId: PROVEEDOR_COMBUSTIBLE, leerReglasProveedor: async () => ({}),
  })
  assert.deepEqual(publica.economia, { precioCosto: PRECIO_COMPILADO, agrupaciones: null, motivos: [] }, 'y llega a Review')
  // Ni resultados calculados ni el pie: sólo decisiones.
  const serializado = JSON.stringify(publica)
  for (const prohibido of ['valorUnitarioSes', 'cantidadSes', 'resolucionesPie', 'pieObservado', 'propuesta']) {
    assert.equal(serializado.includes(prohibido), false, prohibido)
  }
  assert.deepEqual(publica.seccionesNoAplicadas, ['PIE'])
})

test('auditoría: una regla tributaria simple por columna viaja como el tributo de su columna', async () => {
  const filas = await aprenderPrimera()
  const datos = segundaFacturaCombustible()
  const publica = await resolverInterpretacionPerfilRevision({
    db: { compras_perfil_interpretacion_factura: crearRepoPerfiles(filas) }, datos, proveedorId: PROVEEDOR_COMBUSTIBLE, leerReglasProveedor: async () => ({}),
  })
  assert.deepEqual(publica.columnas.filter(({ tributo }) => tributo != null).map(({ encabezado, tributo }) => [encabezado, tributo])
    .sort(([a], [b]) => b.localeCompare(a)), [
    ['ITC', { destino: 'ICL', magnitud: 'TOTAL_LINEA' }], ['IDC', { destino: 'IDC', magnitud: 'TOTAL_LINEA' }],
  ])
  assert.equal(Object.hasOwn(publica.economia, 'ICL'), false, 'un único canal: el de la columna')
})

test('auditoría: una regla tributaria EXPRESION no es aprendible (la gramática sólo admite COLUMNA)', async () => {
  const reglas = { ...structuredClone(REGLAS_COMBUSTIBLE), ICL: { version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'ITC', magnitudValor: 'TOTAL_LINEA' }] } }
  const construccion = await construirPerfilInterpretacionFacturaDesdeRevisionConfirmada({
    datos: primeraFacturaConfirmada(), reglasEconomicas: reglas, cuitProveedor: CUIT_COMBUSTIBLE, omitirAprendizajeTributarioPieV1: true,
  })
  assert.equal(construccion.estado, 'NO_APRENDIBLE')
  assert.deepEqual(construccion.motivos.map(({ codigo }) => codigo), ['PERFIL_INVALIDO'])
})

test('auditoría: la agrupación de descuentos SIGUE_A_ARTICULO viaja derivada del documento ACTUAL (origen PERFIL)', async () => {
  const datos = crearDocumento({
    renglones: [articulo('6', '600.00'), concepto('-60.00'), articulo('3', '300.00'), concepto('-20.00'), concepto('-10.00')],
  })
  const resultado = await resolverCon(crearPerfilDescuentoSigueArticulo(), datos)
  const publica = proyectarInterpretacionPerfilPublica({ resultado, datos })
  assert.deepEqual(publica.economia.agrupaciones.grupos.map(({ articuloNumeroLinea, renglonesAbsorbidos, origen }) => [
    articuloNumeroLinea, renglonesAbsorbidos.map(({ numeroLinea }) => numeroLinea), origen,
  ]), [[1, [2], 'PERFIL'], [3, [4, 5], 'PERFIL']])
  assert.deepEqual(publica.economia.agrupaciones, resultado.propuesta.agrupaciones, 'la misma agrupación verificada de la propuesta')
  // La regla de precio que usa el descuento asociado viaja porque la agrupación también viaja.
  assert.equal(publica.economia.precioCosto.tokens.some(({ encabezado }) => encabezado === 'Descuento comercial asociado'), true)
  assert.deepEqual(publica.economia.motivos, [])
})

test('auditoría: sin una agrupación demostrable, la regla que usa el descuento asociado no viaja (queda pendiente)', async () => {
  const datos = crearDocumento({ renglones: [articulo('6', '600.00'), concepto('-60.00')] })
  // DESCUENTO_NEGATIVO_ASOCIADO: la relación concreta no es demostrable por estructura.
  const publica = proyectarInterpretacionPerfilPublica({ resultado: await resolverCon(crearPerfilDescuentoEnRenglones(), datos), datos })
  assert.deepEqual(publica.economia, { precioCosto: null, agrupaciones: null, motivos: ['PRECIO_COSTO_REQUIERE_AGRUPACION'] })
})

test('auditoría: los resultados por línea no viajan (se recalculan con SES); fuera de PERFIL_COMPATIBLE no hay economía', async () => {
  const datos = crearDocumento()
  const resultado = await resolverCon(crearPerfil(), datos)
  const publica = proyectarInterpretacionPerfilPublica({ resultado, datos })
  assert.equal(Object.hasOwn(publica, 'lineas'), false)
  assert.ok(publica.economia.precioCosto)
  const sin = proyectarInterpretacionPerfilPublica({
    resultado: { estado: ESTADOS_RESOLUCION.SIN_PERFIL_COMPATIBLE, origen: null, propuesta: null, metadata: null, descartados: [], seccionesNoAplicadas: [] },
    datos,
  })
  assert.deepEqual(sin.economia, { precioCosto: null, agrupaciones: null, motivos: [] })
})
