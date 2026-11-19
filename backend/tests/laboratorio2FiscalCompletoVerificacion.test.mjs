import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { evaluarComponentesOpcionales, verificarResultadoFiscal } from '../src/domain/laboratorioIa/contratoFiscalCompleto.js'

// Verificación SES del resultado fiscal de FISCAL_EXPERIMENTAL_1: estados de los componentes opcionales y verificaciones matemáticas.
// Sólo informa: compara lo que la IA entregó contra lo que la IA entregó. Sin red ni OpenAI.

const importe = (valor, origen = valor == null ? 'INCIERTO' : 'OBSERVADO') => ({ importe: valor, origen })
const fiscalLinea = ({ neto = '100.00', alicuota = '21', iva = '21.00', icl = null, idc = null, otro = null } = {}) => ({
  iva: { alicuota, base: neto, importe: iva, origen: 'OBSERVADO' }, iclItc: importe(icl), idc: importe(idc), otroImpuestoInterno: importe(otro), evidencia: '',
})
const renglon = (numeroLinea, extra = {}, fiscal = {}) => ({ numeroLinea, articuloSesId: 1, cantidadFisica: '1', costoUnitarioFisico: '100', netoLinea: '100.00', impuestoInterno: null, importesDocumentales: [], explicacion: '', incertidumbres: [], fiscalLinea: fiscalLinea(fiscal), ...extra })
const base = (cambios = {}) => {
  const json = {
    version: 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1',
    renglones: [renglon(1)],
    pieFiscal: { totalImpreso: '121.00', origenTotal: 'OBSERVADO', conceptos: [], incertidumbres: [] },
    resultadoFiscal: {
      netos: { gravado: '100.00', noGravado: null, exento: null, sumaNetosRenglones: '100.00', origen: 'OBSERVADO' },
      ivaPorAlicuota: [{ alicuota: '21', base: '100.00', importe: '21.00', origen: 'OBSERVADO', evidencia: '' }],
      impuestosInternos: { iclItc: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' }, idc: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' }, otros: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' } },
      percepciones: [], total: { importe: '121.00', origen: 'OBSERVADO' }, representacionesRepetidas: [],
      conciliacion: { totalComponentes: '121.00', diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
    },
    observaciones: [],
  }
  return Object.assign(json, cambios)
}
const codigos = (json) => verificarResultadoFiscal({ json }).hallazgos.map((h) => h.codigo)

test('una respuesta coherente no tiene hallazgos', () => {
  assert.deepEqual(codigos(base()), [])
})

test('un cero determinado, un importe informado y un componente no informado se distinguen', () => {
  const json = base()
  json.resultadoFiscal.netos.noGravado = '0.00'
  json.resultadoFiscal.impuestosInternos.idc = { importe: '5.00', importeEnRenglones: null, origen: 'OBSERVADO' }
  const estados = evaluarComponentesOpcionales({ json })
  assert.equal(estados.noGravado.estado, 'CERO_DETERMINADO')
  assert.equal(estados.noGravado.importe, '0.00')
  assert.equal(estados.idc.estado, 'INFORMADO')
  assert.equal(estados.exento.estado, 'NO_INFORMADO')
  assert.equal(estados.exento.importe, null)
  assert.equal(estados.iclItc.estado, 'NO_INFORMADO')
})

test('un componente no informado con evidencia de la IA queda SIN_RESOLVER aunque el total concilie', () => {
  // Por renglón: la IA entregó un ICL/ITC pero el resultado fiscal no lo resolvió; el total (121) sigue conciliando con los demás componentes.
  const porRenglon = base({ renglones: [renglon(1, {}, { icl: '7.00' })] })
  const verificacion = verificarResultadoFiscal({ json: porRenglon })
  assert.equal(verificacion.diferencia, '0.00')
  assert.equal(verificacion.componentesOpcionales.iclItc.estado, 'SIN_RESOLVER')
  assert.deepEqual(verificacion.componentesOpcionales.iclItc.evidencia, [{ fuente: 'fiscalLinea', numeroLinea: 1, importe: '7.00' }])
  assert.deepEqual(verificacion.hallazgos.map((h) => h.codigo), ['FISCAL_COMPONENTE_SIN_RESOLVER'])
  // Por el pie: un concepto del pie de la clase del componente con importe.
  const porPie = base()
  porPie.pieFiscal.conceptos = [{ ordenAparicion: 1, etiqueta: 'Impuestos internos', clase: 'IMPUESTO_INTERNO', alicuota: null, base: null, importe: '3.00', origenImporte: 'OBSERVADO', tratamiento: 'INDETERMINADO', relacionConRenglones: 'INDETERMINADO', importeEnRenglones: null, evidencia: '' }]
  assert.equal(verificarResultadoFiscal({ json: porPie }).componentesOpcionales.otros.estado, 'SIN_RESOLVER')
  // Un concepto del pie en cero no es evidencia.
  porPie.pieFiscal.conceptos[0].importe = '0.00'
  assert.equal(verificarResultadoFiscal({ json: porPie }).componentesOpcionales.otros.estado, 'NO_INFORMADO')
})

test('netos: la suma declarada, los netos del documento y las bases del IVA se verifican', () => {
  const declarada = base(); declarada.resultadoFiscal.netos.sumaNetosRenglones = '99.00'
  assert.ok(codigos(declarada).includes('FISCAL_NETOS_SUMA_RENGLONES'))
  const documento = base(); documento.resultadoFiscal.netos.gravado = '90.00'
  assert.ok(codigos(documento).includes('FISCAL_NETOS_VS_RENGLONES'))
  const bases = base(); bases.resultadoFiscal.ivaPorAlicuota[0].base = '95.00'
  assert.ok(codigos(bases).includes('FISCAL_BASES_IVA_VS_NETO_GRAVADO'))
  // Dentro del redondeo documental (hasta cinco centavos) no hay hallazgo.
  const redondeo = base(); redondeo.resultadoFiscal.netos.gravado = '100.02'; redondeo.resultadoFiscal.ivaPorAlicuota[0].base = '100.02'
  assert.ok(!codigos(redondeo).includes('FISCAL_NETOS_VS_RENGLONES'))
})

test('IVA: base y base × alícuota por renglón y por alícuota', () => {
  const base1 = base({ renglones: [renglon(1, {}, { neto: '90.00' })] })
  assert.ok(codigos(base1).includes('FISCAL_BASE_IVA_LINEA'))
  const linea = base({ renglones: [renglon(1, {}, { iva: '25.00' })] })
  assert.ok(codigos(linea).includes('FISCAL_IVA_LINEA_INCOHERENTE'))
  const alicuota = base(); alicuota.resultadoFiscal.ivaPorAlicuota[0].importe = '30.00'
  assert.ok(codigos(alicuota).includes('FISCAL_IVA_ALICUOTA_INCOHERENTE'))
  assert.ok(codigos(alicuota).includes('FISCAL_IVA_RENGLONES'))
})

test('impuestos internos: canónico, importe declarado en renglones e impuestoInterno de cada renglón', () => {
  const canonico = base({ renglones: [renglon(1, { impuestoInterno: '10.00' }, { otro: '10.00' })] })
  canonico.resultadoFiscal.impuestosInternos.otros = { importe: '12.00', importeEnRenglones: '10.00', origen: 'OBSERVADO' }
  canonico.resultadoFiscal.total.importe = '133.00'; canonico.resultadoFiscal.conciliacion.totalComponentes = '133.00'
  assert.ok(codigos(canonico).includes('FISCAL_IMPUESTO_RENGLONES'))
  const declarado = base({ renglones: [renglon(1, {}, { otro: '10.00' })] })
  declarado.resultadoFiscal.impuestosInternos.otros = { importe: '10.00', importeEnRenglones: '8.00', origen: 'OBSERVADO' }
  declarado.resultadoFiscal.total.importe = '131.00'; declarado.resultadoFiscal.conciliacion.totalComponentes = '131.00'
  assert.ok(codigos(declarado).includes('FISCAL_IMPORTE_EN_RENGLONES'))
  const linea = base({ renglones: [renglon(1, { impuestoInterno: '9.00' }, { otro: '10.00' })] })
  linea.resultadoFiscal.impuestosInternos.otros = { importe: '10.00', importeEnRenglones: '10.00', origen: 'OBSERVADO' }
  linea.resultadoFiscal.total.importe = '131.00'; linea.resultadoFiscal.conciliacion.totalComponentes = '131.00'
  assert.deepEqual(codigos(linea), ['FISCAL_IMPUESTO_INTERNO_LINEA'])
})

test('total: la diferencia contra el total y la que informó la IA se verifican sin corregir nada', () => {
  const json = base(); json.resultadoFiscal.total.importe = '130.00'
  const antes = structuredClone(json)
  assert.deepEqual(codigos(json), ['FISCAL_TOTAL_NO_CIERRA', 'FISCAL_DIFERENCIA_INFORMADA'])
  assert.deepEqual(json, antes)
  const informada = base(); informada.resultadoFiscal.conciliacion.totalComponentes = '120.00'
  assert.ok(codigos(informada).includes('FISCAL_COMPONENTES_INFORMADOS'))
})

// ── Las cuatro respuestas reales del experimento: sin hallazgos y con los estados esperados ─────────────────────────────────────────
const BASE = path.join(homedir(), '.ses-compras', 'experimentos', 'laboratorio-2-fiscal-completo')
const EJECUCIONES = { lincoln: '2026-11-19T03-09-49-643Z', lopez: '2026-11-19T03-10-34-822Z', rojo: '2026-11-19T03-11-50-858Z', trafigura: '2026-11-19T03-05-14-757Z' }
const ESTADOS = {
  lincoln: { iclItc: 'NO_INFORMADO', idc: 'NO_INFORMADO', otros: 'INFORMADO', noGravado: 'NO_INFORMADO', exento: 'NO_INFORMADO' },
  lopez: { iclItc: 'NO_INFORMADO', idc: 'NO_INFORMADO', otros: 'NO_INFORMADO', noGravado: 'NO_INFORMADO', exento: 'NO_INFORMADO' },
  rojo: { iclItc: 'NO_INFORMADO', idc: 'NO_INFORMADO', otros: 'NO_INFORMADO', noGravado: 'NO_INFORMADO', exento: 'NO_INFORMADO' },
  trafigura: { iclItc: 'INFORMADO', idc: 'INFORMADO', otros: 'NO_INFORMADO', noGravado: 'CERO_DETERMINADO', exento: 'CERO_DETERMINADO' },
}
for (const nombre of Object.keys(EJECUCIONES)) {
  const archivo = path.join(BASE, nombre, EJECUCIONES[nombre], 'respuesta-cruda.txt')
  test(`respuesta real de ${nombre}: sin hallazgos y con los estados de componentes esperados`, { skip: existsSync(archivo) ? false : 'no está la respuesta guardada del experimento' }, () => {
    const verificacion = verificarResultadoFiscal({ json: JSON.parse(readFileSync(archivo, 'utf8')) })
    assert.deepEqual(verificacion.hallazgos, [])
    assert.deepEqual(Object.fromEntries(Object.entries(verificacion.componentesOpcionales).map(([clave, c]) => [clave, c.estado])), ESTADOS[nombre])
  })
}
