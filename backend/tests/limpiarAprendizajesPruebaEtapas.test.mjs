import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  aprendizajesSeleccionados,
  capasReviewPresentes,
  leerArgumentos,
} from '../scripts/limpiarAprendizajesPruebaEtapas.mjs'

// Limpieza acotada de aprendizajes para la prueba limpia de IA por etapas: vista previa por defecto,
// ejecución con doble confirmación y nunca sobre datos maestros. Sin base de datos.

const BASE = ['--database', 'compras_dev', '--proveedor-id', '12']

test('por defecto es vista previa y no incluye los mapeos de artículos', () => {
  const opciones = leerArgumentos(BASE)
  assert.equal(opciones.ejecutar, false)
  assert.deepEqual(aprendizajesSeleccionados(opciones).map(({ modelo }) => modelo), [
    'compras_interpretacion_economica_proveedor',
    'compras_tributos_mapeo_proveedor',
    'compras_perfil_interpretacion_factura',
  ])
  assert.equal(aprendizajesSeleccionados(leerArgumentos([...BASE, '--incluir-mapeos-articulos'])).length, 5)
})

test('ejecutar exige confirmar exactamente base y proveedor', () => {
  assert.throws(() => leerArgumentos([...BASE, '--execute']), /deben coincidir/)
  assert.throws(() => leerArgumentos([...BASE, '--execute', '--confirm-database', 'compras_dev', '--confirm-proveedor-id', '13']), /deben coincidir/)
  assert.equal(leerArgumentos([...BASE, '--execute', '--confirm-database', 'compras_dev', '--confirm-proveedor-id', '12']).ejecutar, true)
  assert.throws(() => leerArgumentos(['--database', 'compras_dev']), /--proveedor-id/)
  assert.throws(() => leerArgumentos([...BASE, '--documento-id', 'x']), /UUID/)
})

test('diagnóstico del documento: detecta capas de Review ya presentes', () => {
  assert.deepEqual(capasReviewPresentes({ lineas: [{ numeroLinea: 1, resolucionArticulo: { estado: 'PENDIENTE' } }] }), [])
  assert.deepEqual(capasReviewPresentes({
    resolucionCantidadDocumento: { semanticaCantidad: 'UNIDADES' },
    interpretacionEconomicaConfirmada: { version: 1, reglas: {} },
    lineas: [{ numeroLinea: 2, resolucionEconomica: {}, resolucionArticulo: { estado: 'RESUELTO' } }],
  }), [
    'resolucionCantidadDocumento',
    'interpretacionEconomicaConfirmada',
    'lineas[2].resolucionEconomica',
    'lineas[2].resolucionArticulo (RESUELTO)',
  ])
})

test('sólo borra filas del proveedor elegido y nunca toca datos maestros ni documentos', async () => {
  const fuente = await readFile(new URL('../scripts/limpiarAprendizajesPruebaEtapas.mjs', import.meta.url), 'utf8')
  const borrados = [...fuente.matchAll(/deleteMany\(([^)]*)\)/g)].map(([, argumento]) => argumento)
  assert.deepEqual(borrados, ['{ where: { proveedor_id: opciones.proveedorId } }'])
  assert.doesNotMatch(fuente, /compras_articulos_cache\.(?:delete|update)|compras_documentos\.(?:delete|update)|compras_comprobantes\.(?:delete|update)|\$executeRaw/)
  assert.match(fuente, /data: \{ semantica_cantidad_default: null \}/)
})
