import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { analizarPieFiscal } from '../src/domain/laboratorioIa/contratoCompacta2.js'

// Conciliación del pie fiscal (analizarPieFiscal): subtotal como base e impuestos internos del pie «incluidos en los renglones». La
// decisión sale de la evidencia del propio documento (netoLinea no incluye impuestos internos), nunca de probar sumas hasta que cierre.

const renglon = (numeroLinea, netoLinea, impuestoInterno = null) => ({ numeroLinea, articuloSesId: numeroLinea, cantidadFisica: '1', costoUnitarioFisico: netoLinea, netoLinea, impuestoInterno, importesDocumentales: [], explicacion: '', incertidumbres: [] })
const concepto = (extra) => ({ ordenAparicion: 1, etiqueta: 'X', clase: 'NETO_GRAVADO', alicuota: null, base: null, importe: '100.00', origenImporte: 'OBSERVADO', tratamiento: 'NO_REGISTRAR', relacionConRenglones: 'SIN_RELACION', importeEnRenglones: null, evidencia: '', ...extra })
const respuesta = (conceptos, { total, renglones = [renglon(1, '60.00', '6.00'), renglon(2, '40.00', '4.00')] } = {}) => ({
  version: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', renglones,
  pieFiscal: { totalImpreso: total, origenTotal: 'OBSERVADO', conceptos: conceptos.map((c, i) => ({ ...c, ordenAparicion: i + 1 })), incertidumbres: [] },
  observaciones: [],
})
const base = (extra) => concepto({ clase: 'NETO_GRAVADO', importe: '100.00', ...extra })
const internos = (importe = '10.00', extra) => concepto({ clase: 'IMPUESTO_INTERNO', importe, tratamiento: 'NO_REGISTRAR', relacionConRenglones: 'INCLUIDO_EN_RENGLONES', importeEnRenglones: importe, ...extra })
const iva = (importe = '21.00') => concepto({ clase: 'IVA', importe, tratamiento: 'REGISTRAR' })
const percepcion = (importe = '5.00') => concepto({ clase: 'OTRO_TRIBUTO', importe, tratamiento: 'REGISTRAR' })
const subtotal = (importe = '100.00') => concepto({ clase: 'SUBTOTAL', importe })
const codigos = (analisis) => analisis.hallazgos.map(({ codigo }) => codigo)

test('internos informados por renglón y base igual a la suma de netos: los internos se suman aparte, una sola vez', () => {
  // netos 100 + internos 10 + IVA 21 + percepción 5 = 136
  const analisis = analizarPieFiscal({ json: respuesta([base(), internos(), iva(), percepcion()], { total: '136.00' }) })
  assert.deepEqual(codigos(analisis), [])
  assert.equal(analisis.conciliacion.componentes, '136.00')
  assert.equal(analisis.conciliacion.cierra, true)
  assert.deepEqual(analisis.criterios, { subtotalComoBase: null, impuestosInternos: 'ADICIONALES_AL_NETO' })
})

test('base igual a netos más internos: ya los incorpora y no se cuentan otra vez', () => {
  // base 110 (ya con internos) + IVA 23,1 = 133,1
  const incorporados = analizarPieFiscal({ json: respuesta([base({ importe: '110.00' }), internos(), iva('23.10')], { total: '133.10' }) })
  assert.deepEqual(codigos(incorporados), [])
  assert.equal(incorporados.conciliacion.componentes, '133.10')
  assert.equal(incorporados.criterios.impuestosInternos, 'INCORPORADOS_AL_NETO')
  // Contarlos de nuevo habría dado 143,10: si el total impreso fuera ése no se debe aceptar.
  assert.deepEqual(codigos(analizarPieFiscal({ json: respuesta([base({ importe: '110.00' }), internos(), iva('23.10')], { total: '143.10' }) })), ['CONCILIACION_PIE'])
})

test('un subtotal que reproduce los netos de los renglones se usa como base; uno que no los reproduce, no', () => {
  const usado = analizarPieFiscal({ json: respuesta([subtotal(), internos(), iva(), percepcion()], { total: '136.00' }) })
  assert.deepEqual(codigos(usado), [])
  assert.deepEqual(usado.criterios, { subtotalComoBase: 1, impuestosInternos: 'ADICIONALES_AL_NETO' })
  // Un subtotal parcial (no reproduce la suma de netos) no es base: el pie queda sin base y el hallazgo se conserva.
  const parcial = analizarPieFiscal({ json: respuesta([subtotal('60.00'), internos(), iva(), percepcion()], { total: '136.00' }) })
  assert.deepEqual(codigos(parcial), ['CONCILIACION_PIE'])
  assert.equal(parcial.criterios.subtotalComoBase, null)
})

test('sin asumir que todo subtotal es neto: con una base clasificada el subtotal no se suma, y con dos subtotales candidatos no se elige', () => {
  const conBase = analizarPieFiscal({ json: respuesta([subtotal(), base(), internos(), iva(), percepcion()], { total: '136.00' }) })
  assert.deepEqual(codigos(conBase), [])
  assert.equal(conBase.conciliacion.componentes, '136.00', 'el subtotal no duplica la base')
  assert.equal(conBase.criterios.subtotalComoBase, null)
  const ambiguo = analizarPieFiscal({ json: respuesta([subtotal(), subtotal(), internos(), iva(), percepcion()], { total: '136.00' }) })
  assert.equal(ambiguo.criterios.subtotalComoBase, null)
  assert.deepEqual(codigos(ambiguo), ['CONCILIACION_PIE'])
})

test('evidencia insuficiente: la base no coincide con ninguna de las dos lecturas y el hallazgo se conserva (no se prueban combinaciones)', () => {
  // base 105 no es ni 100 ni 110: no se decide aunque sumar los internos hiciera cerrar el total.
  const sinDecidir = analizarPieFiscal({ json: respuesta([base({ importe: '105.00' }), internos(), iva('22.05'), percepcion()], { total: '142.05' }) })
  assert.equal(sinDecidir.criterios.impuestosInternos, 'INDETERMINADO')
  assert.deepEqual(codigos(sinDecidir), ['CONCILIACION_PIE'])
  assert.equal(sinDecidir.conciliacion.componentes, '132.05', 'los internos no se cuentan')
  // Los internos del pie no reproducen los de los renglones: es otro cargo, no se aplica ninguna lectura.
  const distinto = analizarPieFiscal({ json: respuesta([base(), internos('12.00'), iva(), percepcion()], { total: '138.00' }) })
  assert.equal(distinto.criterios.impuestosInternos, null)
  assert.deepEqual(codigos(distinto), ['CONCILIACION_PIE'])
  // Una base con un componente sin importe no permite decidir.
  const incompleta = analizarPieFiscal({ json: respuesta([base(), concepto({ clase: 'EXENTO', importe: null, origenImporte: 'INCIERTO', tratamiento: 'INDETERMINADO' }), internos(), iva()], { total: '131.00' }) })
  assert.equal(incompleta.conciliacion, null, 'con un componente sin importe no se concluye')
})

test('sin impuestos internos en los renglones la conciliación es la de siempre', () => {
  const sinInternos = analizarPieFiscal({ json: respuesta([base(), iva(), percepcion()], { total: '126.00', renglones: [renglon(1, '60.00'), renglon(2, '40.00')] }) })
  assert.deepEqual(codigos(sinInternos), [])
  assert.deepEqual(sinInternos.criterios, { subtotalComoBase: null, impuestosInternos: null })
  assert.deepEqual(codigos(analizarPieFiscal({ json: respuesta([base(), iva(), percepcion()], { total: '130.00', renglones: [renglon(1, '60.00'), renglon(2, '40.00')] }) })), ['CONCILIACION_PIE'])
})

test('los importes de la IA no cambian y un incluido a registrar sólo es duplicación si la base no permite decidir cómo se cuenta', () => {
  const json = respuesta([base(), internos('10.00', { tratamiento: 'REGISTRAR' }), iva(), percepcion()], { total: '136.00' })
  const copia = structuredClone(json)
  const analisis = analizarPieFiscal({ json })
  assert.deepEqual(json, copia, 'la respuesta de Terra no se modifica')
  // La base reproduce los netos: lo incluido en los renglones se cuenta una vez y el pie concilia.
  assert.deepEqual(codigos(analisis), [])
  assert.equal(analisis.conciliacion.componentes, '136.00')
  // Una base que no reproduce ninguna de las dos lecturas no decide: la posible duplicación se conserva y no se cuenta.
  const sinDecidir = analizarPieFiscal({ json: respuesta([base({ importe: '105.00' }), internos('10.00', { tratamiento: 'REGISTRAR' }), iva(), percepcion()], { total: '136.00' }) })
  assert.ok(codigos(sinDecidir).includes('DUPLICACION_POSIBLE'))
})

// ── Ejecuciones reales guardadas (sin OpenAI). Se omiten si no están en esta máquina. ───────────────────────────────────────────────
const raiz = path.join(homedir(), '.ses-compras', 'experimentos')
const ultima = async (...partes) => {
  const dir = path.join(raiz, ...partes)
  if (!existsSync(dir)) return null
  const nombre = (await readdir(dir)).sort().at(-1)
  const archivo = path.join(dir, nombre, 'respuesta-cruda.txt')
  return existsSync(archivo) ? JSON.parse(await readFile(archivo, 'utf8')) : null
}
const REALES = [
  ['Lincoln (PROMPT_7 y SUBTOTAL)', ['laboratorio-2-pie-fiscal-lincoln'], { cierra: true, total: '189206.09' }],
  ['Lincoln (vocabulario)', ['laboratorio-2-vocabulario', 'lincoln'], { cierra: true, total: '189206.09' }],
  ['Lincoln (libre)', ['laboratorio-2-libre', 'lincoln'], { cierra: true, total: '189206.09' }],
  ['Lincoln (cruzada)', ['laboratorio-2-cruzada', 'lincoln'], { cierra: true, total: '189206.09' }],
  ['Rojo (vocabulario)', ['laboratorio-2-vocabulario', 'rojo'], { cierra: true, total: '156160.07' }],
  ['Rojo (PROMPT_7)', ['laboratorio-2-pie-fiscal-rojo'], { cierra: true, total: '156160.07' }],
  ['López (vocabulario)', ['laboratorio-2-vocabulario', 'lopez'], { cierra: null, total: '401635.74' }],
  ['López (libre)', ['laboratorio-2-libre', 'lopez'], { cierra: null, total: '401635.74' }],
]
for (const [nombre, partes, esperado] of REALES) {
  test(`ejecución real guardada — ${nombre}`, async (t) => {
    const json = await ultima(...partes)
    if (json == null) return t.skip('ejecución guardada no disponible en esta máquina')
    assert.equal(json.pieFiscal.totalImpreso, esperado.total)
    const analisis = analizarPieFiscal({ json })
    assert.deepEqual(codigos(analisis), [], 'sin hallazgos')
    if (esperado.cierra === true) {
      assert.equal(analisis.conciliacion.cierra, true)
      assert.equal(analisis.conciliacion.componentes, esperado.total)
    } else {
      // López: hay componentes sin importe determinado (IVA 10,50 %, recargos, otros tributos): no se concluye, como antes.
      assert.equal(analisis.conciliacion, null)
    }
  })
}
