import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  aplicarEvaluacionEconomicaRevision,
  cambiarProveedorRevision,
  componerReglasEconomicasRevision,
  crearEstadoRevision,
  extraerOverridesEconomicos,
  incorporarReglasEconomicasProveedor,
  reglasEconomicasBaseRevision,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const regla = (valor) => ({ version: 1, valor })
const datos = {
  schemaVersion: 'compras_documento_v2',
  tipoDocumento: { estadoResolucion: 'RESUELTO', codigoSesResuelto: 'FAC_A' },
  proveedorResuelto: { estado: 'RESUELTO', proveedorId: 20 },
  lineas: [],
  interpretacionEconomicaConfirmada: { version: 2, reglas: { DOCUMENTO: regla('D') } },
}
const sugerencias = {
  tipo: { tipo: { id: 1, descripAbrev: 'FAC_A' } },
  proveedor: { proveedor: { id: 20, razonSocial: 'Proveedor A' } },
  lineas: [],
}

const crearEstado = () => crearEstadoRevision({
  datos,
  sugerencias,
  reglasEconomicasProveedor: { PROVEEDOR: regla('A'), X: regla('A') },
  reglasEconomicasHistoricas: {},
  reglasEconomicasDocumentales: { DOCUMENTO: regla('D'), X: regla('D') },
  reglasEconomicas: { PROVEEDOR: regla('A'), DOCUMENTO: regla('D'), X: regla('D') },
})

test('V2 procedencia: crearEstadoRevision conserva capas y efectivas separadas', () => {
  const estado = crearEstado()
  assert.deepEqual(estado.reglasEconomicasProveedor, { PROVEEDOR: regla('A'), X: regla('A') })
  assert.deepEqual(estado.reglasEconomicasDocumentales, { DOCUMENTO: regla('D'), X: regla('D') })
  assert.deepEqual(estado.reglasEconomicasHistoricas, {})
  assert.deepEqual(estado.reglasEconomicas, {
    PROVEEDOR: regla('A'), DOCUMENTO: regla('D'), X: regla('D'),
  })
})

test('V2 procedencia: composición respeta proveedor < histórico < documento < operador', () => {
  const efectivas = componerReglasEconomicasRevision({
    reglasProveedor: { X: regla('A'), A: regla('A') },
    reglasHistoricas: { X: regla('H'), H: regla('H') },
    reglasDocumento: { X: regla('D'), D: regla('D') },
    overridesOperador: { X: regla('O'), O: regla('O') },
  })
  assert.equal(efectivas.X.valor, 'O')
  assert.deepEqual(Object.keys(efectivas).sort(), ['A', 'D', 'H', 'O', 'X'])
})

test('V2 procedencia: editor sin cambios no genera overrides y una edición genera sólo su destino', () => {
  const base = { PRECIO_COSTO: regla('BASE'), ICL: regla('IGUAL') }
  assert.deepEqual(extraerOverridesEconomicos({ reglasBase: base, reglasEditadas: base }), {})
  assert.deepEqual(extraerOverridesEconomicos({
    reglasBase: base,
    reglasEditadas: { PRECIO_COSTO: regla('EDITADA'), ICL: regla('IGUAL') },
  }), { PRECIO_COSTO: regla('EDITADA') })
})

test('V2 procedencia: aplicar evaluación conserva base y eleva sólo overrides reales', () => {
  const estado = crearEstado()
  const actualizado = aplicarEvaluacionEconomicaRevision(estado, {
    reglasEconomicasTransitorias: { X: regla('OPERADOR') },
    propuestasEconomicas: [],
  })
  assert.deepEqual(reglasEconomicasBaseRevision(actualizado), {
    PROVEEDOR: regla('A'), DOCUMENTO: regla('D'), X: regla('D'),
  })
  assert.deepEqual(actualizado.reglasEconomicas, {
    PROVEEDOR: regla('A'), DOCUMENTO: regla('D'), X: regla('OPERADOR'),
  })
})

test('V2 procedencia: A a B descarta proveedor e histórico y preserva documento/operador', () => {
  const estado = crearEstado()
  estado.reglasEconomicasHistoricas = { LEGADO_A: regla('H') }
  estado.reglasEconomicasTransitorias = { OPERADOR: regla('O') }
  const esperandoB = cambiarProveedorRevision(estado, { id: 21, razonSocial: 'Proveedor B' })
  assert.deepEqual(esperandoB.reglasEconomicasProveedor, {})
  assert.deepEqual(esperandoB.reglasEconomicasHistoricas, {})
  assert.deepEqual(esperandoB.reglasEconomicas, {
    DOCUMENTO: regla('D'), X: regla('D'), OPERADOR: regla('O'),
  })

  const conB = incorporarReglasEconomicasProveedor(esperandoB, 21, {
    PROVEEDOR_B: regla('B'), X: regla('B'),
  })
  assert.deepEqual(conB.reglasEconomicas, {
    PROVEEDOR_B: regla('B'), X: regla('D'), DOCUMENTO: regla('D'), OPERADOR: regla('O'),
  })
})

test('V2 procedencia: la UI conserva diseño y deriva overrides contra la base', async () => {
  const componente = await readFile(new URL(
    '../src/components/documentos/SESInterpretacionEconomica.jsx', import.meta.url,
  ), 'utf8')
  const pagina = await readFile(new URL(
    '../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /extraerOverridesEconomicos\(\{ reglasBase: reglasEconomicasBase, reglasEditadas \}\)/)
  assert.match(pagina, /reglasEconomicasBase=\{reglasEconomicasBaseRevision\(estado\)\}/)
  assert.match(pagina, /documento\.updatedAt.*estado\.proveedor\.seleccionado/)
})
