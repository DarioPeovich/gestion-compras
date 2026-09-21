import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  cambiarProveedorRevision,
  crearEstadoRevision,
  incorporarReglasEconomicasProveedor,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const regla = (valor) => ({ version: 1, valor })
const proveedorB = { id: 21, razonSocial: 'Proveedor B' }
const proveedorC = { id: 22, razonSocial: 'Proveedor C' }

const crearEstado = ({ historicas = {} } = {}) => crearEstadoRevision({
  datos: {
    schemaVersion: 'compras_documento_v2',
    tipoDocumento: { estadoResolucion: 'RESUELTO', codigoSesResuelto: 'FAC_A' },
    proveedorResuelto: { estado: 'RESUELTO', proveedorId: 20 },
    lineas: [{ numeroLinea: 1, tipoLinea: 'CONCEPTO', extraido: {} }],
  },
  sugerencias: {
    tipo: { tipo: { id: 1, descripAbrev: 'FAC_A' } },
    proveedor: { proveedor: { id: 20, razonSocial: 'Proveedor A' } },
    lineas: [],
  },
  reglasEconomicasProveedor: { SOLO_A: regla('A'), PRECIO_COSTO: regla('A') },
  reglasEconomicasHistoricas: historicas,
  reglasEconomicasDocumentales: { PRECIO_COSTO: regla('DOCUMENTO'), ICL: regla('DOCUMENTO') },
  reglasEconomicas: {},
})

test('B2: A a B queda inmediatamente seguro mientras se cargan defaults B', () => {
  const estado = crearEstado({ historicas: { HISTORICA_A: regla('H') } })
  estado.reglasEconomicasTransitorias = { ICL: regla('OPERADOR') }
  estado.propuestasEconomicas = [{ numeroLinea: 1 }]
  estado.conciliacionEconomica = { estado: 'CONCILIADA' }

  const esperandoB = cambiarProveedorRevision(estado, proveedorB)
  assert.deepEqual(esperandoB.reglasEconomicasProveedor, {})
  assert.deepEqual(esperandoB.reglasEconomicasHistoricas, {})
  assert.deepEqual(esperandoB.reglasEconomicas, {
    PRECIO_COSTO: regla('DOCUMENTO'), ICL: regla('OPERADOR'),
  })
  assert.equal(Object.hasOwn(esperandoB.reglasEconomicas, 'SOLO_A'), false)
  assert.deepEqual(esperandoB.propuestasEconomicas, [])
  assert.equal(esperandoB.conciliacionEconomica, null)
})

test('B2: defaults B se instalan sólo como proveedor y respetan documento/override', () => {
  const esperandoB = cambiarProveedorRevision(crearEstado(), proveedorB)
  esperandoB.reglasEconomicasTransitorias = { ICL: regla('OPERADOR') }
  const conB = incorporarReglasEconomicasProveedor(esperandoB, 21, {
    PRECIO_COSTO: regla('B'), ICL: regla('B'), IDC: regla('B'),
  })
  assert.deepEqual(conB.reglasEconomicasProveedor, {
    PRECIO_COSTO: regla('B'), ICL: regla('B'), IDC: regla('B'),
  })
  assert.deepEqual(conB.reglasEconomicasDocumentales, {
    PRECIO_COSTO: regla('DOCUMENTO'), ICL: regla('DOCUMENTO'),
  })
  assert.deepEqual(conB.reglasEconomicasTransitorias, { ICL: regla('OPERADOR') })
  assert.deepEqual(conB.reglasEconomicas, {
    PRECIO_COSTO: regla('DOCUMENTO'), ICL: regla('OPERADOR'), IDC: regla('B'),
  })
  assert.deepEqual(conB.propuestasEconomicas, [])
})

test('B2: proveedor B sin defaults mantiene documento y override sin restaurar A', () => {
  const esperandoB = cambiarProveedorRevision(crearEstado(), proveedorB)
  esperandoB.reglasEconomicasTransitorias = { ICL: regla('OPERADOR') }
  const sinDefaults = incorporarReglasEconomicasProveedor(esperandoB, 21, {})
  assert.deepEqual(sinDefaults.reglasEconomicasProveedor, {})
  assert.deepEqual(sinDefaults.reglasEconomicas, {
    PRECIO_COSTO: regla('DOCUMENTO'), ICL: regla('OPERADOR'),
  })
  assert.equal(Object.hasOwn(sinDefaults.reglasEconomicas, 'SOLO_A'), false)
})

test('B2: una respuesta B tardía no se instala si el proveedor operativo ya es C', () => {
  const esperandoB = cambiarProveedorRevision(crearEstado(), proveedorB)
  const esperandoC = cambiarProveedorRevision(esperandoB, proveedorC)
  const resultado = incorporarReglasEconomicasProveedor(esperandoC, 21, { SOLO_B: regla('B') })
  assert.strictEqual(resultado, esperandoC)
  assert.deepEqual(resultado.reglasEconomicasProveedor, {})
  assert.equal(Object.hasOwn(resultado.reglasEconomicas, 'SOLO_B'), false)
})

test('B2: snapshot histórico sólo se reactiva bajo su proveedor compatible', () => {
  const estado = crearEstado({ historicas: {} })
  estado.datosDraft.interpretacionEconomicaConfirmada = {
    version: 2,
    reglas: estado.reglasEconomicasDocumentales,
    snapshotHistorico: { proveedorId: 21, reglas: { HISTORICA_B: regla('H') } },
  }
  const esperandoB = cambiarProveedorRevision(estado, proveedorB)
  assert.deepEqual(esperandoB.reglasEconomicasHistoricas, { HISTORICA_B: regla('H') })
  assert.equal(cambiarProveedorRevision(estado, proveedorC)
    .reglasEconomicasHistoricas.HISTORICA_B, undefined)

  const original = structuredClone(esperandoB)
  const resultado = incorporarReglasEconomicasProveedor(
    esperandoB,
    21,
    { SOLO_B: regla('B') },
  )
  assert.deepEqual(esperandoB, original)
  assert.deepEqual(resultado.reglasEconomicas, {
    SOLO_B: regla('B'), HISTORICA_B: regla('H'),
    PRECIO_COSTO: regla('DOCUMENTO'), ICL: regla('DOCUMENTO'),
  })
})

test('B2: la página carga defaults sólo tras cambio y protege la instalación por proveedor', async () => {
  const pagina = await readFile(new URL(
    '../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url,
  ), 'utf8')
  assert.match(pagina, /proveedorDefaultsCargadoRef\.current = resultado\.sugerencias\.proveedor/)
  assert.match(pagina, /obtenerReglasEconomicasProveedor\(documentoId, proveedorId\)/)
  assert.match(pagina, /evaluarEconomiaRevision\(\s*documentoId,\s*estado\.proveedor\.seleccionado\.id/)
  assert.match(pagina, /incorporarReglasEconomicasProveedor\([\s\S]*actual,[\s\S]*proveedorId,[\s\S]*reglas/)
  assert.match(pagina, /\.catch\([\s\S]*No se pudieron cargar las reglas económicas del proveedor/)
})
