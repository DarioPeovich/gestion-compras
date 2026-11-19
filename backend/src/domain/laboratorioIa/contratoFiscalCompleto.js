import { createHash } from 'node:crypto'

import Ajv2020 from 'ajv/dist/2020.js'
import Decimal from 'decimal.js'

import {
  ESQUEMA_RESPUESTA_COMPACTA_2, ORIGENES_IMPORTE, revisarEstructuraCompacta2,
} from './contratoCompacta2.js'

// Laboratorio 2 — contrato EXPERIMENTAL LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1 (sin uso operativo, aislado).
// Es COMPACTA_2 intacta (renglones, pieFiscal, observaciones) MÁS dos estructuras fiscales que entrega la IA:
//  - renglones[].fiscalLinea: IVA explícito del renglón, ICL/ITC, IDC y otros impuestos internos.
//  - resultadoFiscal: el pie económico final y canónico (netos, IVA por alícuota, impuestos, percepciones, total y conciliación).
// No modifica ESQUEMA_RESPUESTA_COMPACTA_2 ni su huella. Principio: Terra interpreta; SES verifica y transporta, no completa.

export const VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1 = 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1'
export const NOMBRE_ESQUEMA_FISCAL_EXPERIMENTAL_1 = 'laboratorio_2_respuesta_fiscal_experimental_1'
export const CLASES_PERCEPCION = Object.freeze(['PERCEPCION_IVA', 'PERCEPCION_IIBB', 'PERCEPCION_MUNICIPAL', 'OTRO_TRIBUTO'])

const objeto = (propiedades) => ({ type: 'object', additionalProperties: false, required: Object.keys(propiedades), properties: propiedades })
const enumerado = (valores) => ({ type: 'string', enum: [...valores] })
const clon = (valor) => structuredClone(valor)

const renglonBase = ESQUEMA_RESPUESTA_COMPACTA_2.properties.renglones.items
const decimalNulo = clon(renglonBase.properties.netoLinea)
const origen = enumerado(ORIGENES_IMPORTE)

// Un importe fiscal con su procedencia: OBSERVADO (impreso), INFERIDO (no impreso, sostenido por evidencia citada) o INCIERTO (null).
const importeFiscal = objeto({ importe: decimalNulo, origen })

const FISCAL_LINEA = objeto({
  iva: objeto({ alicuota: decimalNulo, base: decimalNulo, importe: decimalNulo, origen }),
  iclItc: importeFiscal,
  idc: importeFiscal,
  otroImpuestoInterno: importeFiscal,
  evidencia: { type: 'string' },
})

const RENGLON_FISCAL = objeto({ ...clon(renglonBase.properties), fiscalLinea: FISCAL_LINEA })

const IMPUESTO_CANONICO = objeto({
  importe: decimalNulo, // importe canónico a registrar en el comprobante
  importeEnRenglones: decimalNulo, // suma de lo informado por renglón para el mismo impuesto
  origen,
})

const RESULTADO_FISCAL = objeto({
  netos: objeto({ gravado: decimalNulo, noGravado: decimalNulo, exento: decimalNulo, sumaNetosRenglones: decimalNulo, origen }),
  ivaPorAlicuota: { type: 'array', items: objeto({ alicuota: decimalNulo, base: decimalNulo, importe: decimalNulo, origen, evidencia: { type: 'string' } }) },
  impuestosInternos: objeto({ iclItc: IMPUESTO_CANONICO, idc: IMPUESTO_CANONICO, otros: IMPUESTO_CANONICO }),
  percepciones: {
    type: 'array',
    items: objeto({ clase: enumerado(CLASES_PERCEPCION), etiqueta: { type: 'string' }, importe: decimalNulo, origen, evidencia: { type: 'string' } }),
  },
  total: objeto({ importe: decimalNulo, origen }),
  representacionesRepetidas: {
    type: 'array',
    items: objeto({ concepto: { type: 'string' }, importe: decimalNulo, etiquetas: { type: 'array', items: { type: 'string' } } }),
  },
  conciliacion: objeto({ totalComponentes: decimalNulo, diferenciaConTotal: decimalNulo, diferenciasDocumentales: { type: 'array', items: { type: 'string' } } }),
  incertidumbres: { type: 'array', items: { type: 'string' } },
})

export const ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1 = objeto({
  ...clon(ESQUEMA_RESPUESTA_COMPACTA_2.properties),
  version: { type: 'string', enum: [VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1] },
  renglones: { type: 'array', items: RENGLON_FISCAL },
  resultadoFiscal: RESULTADO_FISCAL,
})

export const huellaEsquemaFiscalExperimental1 = () => createHash('sha256').update(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1)).digest('hex')

const validarEsquema = new Ajv2020({ allErrors: true, strict: false }).compile(ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1)

// Estructura e integridad (no valida la economía): esquema nuevo + la revisión de COMPACTA_2 sobre la parte que ya existía.
export const revisarEstructuraFiscalExperimental1 = ({ json, entrada }) => {
  if (json == null) return { valida: false, errores: ['la respuesta no es JSON'], compacta2: null }
  const errores = validarEsquema(json) ? [] : validarEsquema.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`)
  const compacta = { ...json, version: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', renglones: json.renglones.map(({ fiscalLinea, ...renglon }) => renglon) } // eslint-disable-line no-unused-vars
  delete compacta.resultadoFiscal
  const compacta2 = revisarEstructuraCompacta2({ json: compacta, entrada })
  return { valida: errores.length === 0 && compacta2.valida, errores: [...errores, ...compacta2.errores], cobertura: compacta2.cobertura, referencias: compacta2.referencias, compacta2 }
}


// ── Verificación SES del resultado fiscal (sólo informa; no completa ni corrige ningún importe) ──────────────────────────────────────────
// Cada hallazgo lleva un código y los importes comparados. SES no interpreta economía: compara lo que la IA entregó contra lo que la IA entregó.
const D = (valor) => new Decimal(valor)
const suma = (valores) => valores.filter((v) => v != null).reduce((t, v) => t.plus(D(v)), new Decimal(0))
const dentro = (a, b, tolerancia) => D(a).minus(D(b)).abs().lte(tolerancia)
// Tolerancias de redondeo documental: un centavo por importe de renglón, cinco centavos para agregados y diez para el IVA por base × alícuota.
const TOL_CENTAVO = '0.01'
const TOL_EXACTA = '0.005'
const TOL_AGREGADO = '0.05'
const TOL_IVA = '0.10'

// Estado de cada componente fiscal opcional que la IA puede no haber informado:
//  - CERO_DETERMINADO: la IA informó un cero (el documento lo muestra). No es «no informado».
//  - INFORMADO: la IA informó un importe distinto de cero.
//  - NO_INFORMADO: la IA no lo informó (null / INCIERTO) y NO hay evidencia entregada por la IA de que aplique: se puede continuar si el total concilia.
//  - SIN_RESOLVER: la IA no lo informó pero ella misma entregó importes de ese componente (en un renglón o en el pie): queda pendiente de revisión
//    aunque el total concilie. Sólo se usa evidencia estructurada de la IA; SES no interpreta textos ni decide si un impuesto corresponde.
const COMPONENTES_OPCIONALES = Object.freeze({
  iclItc: { nombre: 'impuestosInternos.iclItc', linea: 'iclItc', clasePie: 'ICL_ITC' },
  idc: { nombre: 'impuestosInternos.idc', linea: 'idc', clasePie: 'IDC' },
  otros: { nombre: 'impuestosInternos.otros', linea: 'otroImpuestoInterno', clasePie: 'IMPUESTO_INTERNO' },
  noGravado: { nombre: 'netos.noGravado', linea: null, clasePie: 'NETO_NO_GRAVADO' },
  exento: { nombre: 'netos.exento', linea: null, clasePie: 'EXENTO' },
})
const distintoDeCero = (valor) => valor != null && valor !== '' && !D(valor).isZero()

const valorCanonico = (r, clave) => (clave === 'noGravado' || clave === 'exento' ? r.netos[clave] : r.impuestosInternos[clave].importe)
const origenCanonico = (r, clave) => (clave === 'noGravado' || clave === 'exento' ? null : r.impuestosInternos[clave].origen)

export const evaluarComponentesOpcionales = ({ json }) => {
  const r = json.resultadoFiscal
  const resultado = {}
  for (const [clave, { nombre, linea, clasePie }] of Object.entries(COMPONENTES_OPCIONALES)) {
    const importe = valorCanonico(r, clave)
    const origen = origenCanonico(r, clave)
    if (importe != null && importe !== '') {
      resultado[clave] = { nombre, estado: D(importe).isZero() ? 'CERO_DETERMINADO' : 'INFORMADO', importe: D(importe).toFixed(2), origen, evidencia: [] }
      continue
    }
    const evidencia = [
      ...(linea == null ? [] : json.renglones.filter((x) => distintoDeCero(x.fiscalLinea?.[linea]?.importe)).map((x) => ({ fuente: 'fiscalLinea', numeroLinea: x.numeroLinea, importe: D(x.fiscalLinea[linea].importe).toFixed(2) }))),
      ...(json.pieFiscal?.conceptos ?? []).filter((c) => c.clase === clasePie && distintoDeCero(c.importe)).map((c) => ({ fuente: 'pieFiscal', etiqueta: c.etiqueta, importe: D(c.importe).toFixed(2) })),
    ]
    resultado[clave] = { nombre, estado: evidencia.length > 0 ? 'SIN_RESOLVER' : 'NO_INFORMADO', importe: null, origen, evidencia }
  }
  return resultado
}

export const verificarResultadoFiscal = ({ json }) => {
  const r = json.resultadoFiscal
  const hallazgos = []
  const componentesOpcionales = evaluarComponentesOpcionales({ json })
  for (const [clave, componente] of Object.entries(componentesOpcionales)) {
    if (componente.estado === 'SIN_RESOLVER') hallazgos.push({ codigo: 'FISCAL_COMPONENTE_SIN_RESOLVER', componente: clave, nombre: componente.nombre, evidencia: componente.evidencia })
  }

  // Total: los componentes del resultado fiscal contra el total impreso y contra lo que la IA declaró.
  const componentes = suma([r.netos.gravado, r.netos.noGravado, r.netos.exento, ...r.ivaPorAlicuota.map((i) => i.importe), r.impuestosInternos.iclItc.importe, r.impuestosInternos.idc.importe, r.impuestosInternos.otros.importe, ...r.percepciones.map((p) => p.importe)])
  const total = r.total.importe == null ? null : D(r.total.importe)
  const informado = r.conciliacion.totalComponentes == null ? null : D(r.conciliacion.totalComponentes)
  if (informado != null && !dentro(informado, componentes, TOL_EXACTA)) hallazgos.push({ codigo: 'FISCAL_COMPONENTES_INFORMADOS', informado: informado.toFixed(2), calculado: componentes.toFixed(2) })
  if (total != null && !dentro(total, componentes, TOL_AGREGADO)) hallazgos.push({ codigo: 'FISCAL_TOTAL_NO_CIERRA', total: total.toFixed(2), componentes: componentes.toFixed(2), diferencia: total.minus(componentes).toFixed(2) })
  if (total != null && r.conciliacion.diferenciaConTotal != null && !dentro(r.conciliacion.diferenciaConTotal, total.minus(componentes), TOL_EXACTA)) {
    hallazgos.push({ codigo: 'FISCAL_DIFERENCIA_INFORMADA', informada: D(r.conciliacion.diferenciaConTotal).toFixed(2), calculada: total.minus(componentes).toFixed(2) })
  }

  // Netos: lo declarado por la IA contra la suma de los renglones y contra las bases del IVA.
  const sumaNetosRenglones = suma(json.renglones.map((x) => x.netoLinea))
  if (r.netos.sumaNetosRenglones != null && !dentro(r.netos.sumaNetosRenglones, sumaNetosRenglones, TOL_EXACTA)) {
    hallazgos.push({ codigo: 'FISCAL_NETOS_SUMA_RENGLONES', declarada: D(r.netos.sumaNetosRenglones).toFixed(2), renglones: sumaNetosRenglones.toFixed(2) })
  }
  const netosDocumento = suma([r.netos.gravado, r.netos.noGravado, r.netos.exento])
  if (!dentro(netosDocumento, sumaNetosRenglones, TOL_AGREGADO)) hallazgos.push({ codigo: 'FISCAL_NETOS_VS_RENGLONES', documento: netosDocumento.toFixed(2), renglones: sumaNetosRenglones.toFixed(2) })
  const basesIva = suma(r.ivaPorAlicuota.map((i) => i.base))
  if (r.netos.gravado != null && !dentro(basesIva, r.netos.gravado, TOL_AGREGADO)) hallazgos.push({ codigo: 'FISCAL_BASES_IVA_VS_NETO_GRAVADO', bases: basesIva.toFixed(2), gravado: D(r.netos.gravado).toFixed(2) })

  // IVA: por renglón (base y base × alícuota), por alícuota (base × alícuota) y la suma por renglón contra la suma por alícuota.
  for (const x of json.renglones) {
    const iva = x.fiscalLinea.iva
    if (iva.base != null && !dentro(iva.base, x.netoLinea ?? iva.base, TOL_EXACTA)) hallazgos.push({ codigo: 'FISCAL_BASE_IVA_LINEA', numeroLinea: x.numeroLinea, base: D(iva.base).toFixed(2), neto: D(x.netoLinea).toFixed(2) })
    if (iva.base != null && iva.alicuota != null && iva.importe != null && !dentro(D(iva.base).times(iva.alicuota).div(100), iva.importe, TOL_CENTAVO)) {
      hallazgos.push({ codigo: 'FISCAL_IVA_LINEA_INCOHERENTE', numeroLinea: x.numeroLinea, importe: D(iva.importe).toFixed(2), esperado: D(iva.base).times(iva.alicuota).div(100).toFixed(2) })
    }
  }
  for (const fila of r.ivaPorAlicuota) {
    if (fila.base != null && fila.alicuota != null && fila.importe != null && !dentro(D(fila.base).times(fila.alicuota).div(100), fila.importe, TOL_IVA)) {
      hallazgos.push({ codigo: 'FISCAL_IVA_ALICUOTA_INCOHERENTE', alicuota: D(fila.alicuota).toFixed(2), importe: D(fila.importe).toFixed(2), esperado: D(fila.base).times(fila.alicuota).div(100).toFixed(2) })
    }
  }
  const ivaRenglones = suma(json.renglones.map((x) => x.fiscalLinea.iva.importe))
  const ivaTotal = suma(r.ivaPorAlicuota.map((i) => i.importe))
  if (!dentro(ivaRenglones, ivaTotal, TOL_IVA)) hallazgos.push({ codigo: 'FISCAL_IVA_RENGLONES', renglones: ivaRenglones.toFixed(2), canonico: ivaTotal.toFixed(2) })

  // Impuestos internos: el importe canónico, lo que la IA dice que suman los renglones, lo que suman de verdad y el impuestoInterno de cada renglón.
  for (const clave of ['iclItc', 'idc', 'otros']) {
    const { linea } = COMPONENTES_OPCIONALES[clave]
    const lineas = suma(json.renglones.map((x) => x.fiscalLinea[linea].importe))
    const canon = r.impuestosInternos[clave].importe
    if (canon != null && !dentro(lineas, canon, TOL_AGREGADO)) hallazgos.push({ codigo: 'FISCAL_IMPUESTO_RENGLONES', impuesto: clave, renglones: lineas.toFixed(2), canonico: D(canon).toFixed(2) })
    const declarada = r.impuestosInternos[clave].importeEnRenglones
    if (declarada != null && !dentro(lineas, declarada, TOL_EXACTA)) hallazgos.push({ codigo: 'FISCAL_IMPORTE_EN_RENGLONES', impuesto: clave, declarado: D(declarada).toFixed(2), renglones: lineas.toFixed(2) })
  }
  for (const x of json.renglones) {
    if (x.impuestoInterno == null) continue
    const detalle = suma([x.fiscalLinea.iclItc.importe, x.fiscalLinea.idc.importe, x.fiscalLinea.otroImpuestoInterno.importe])
    if (!dentro(x.impuestoInterno, detalle, TOL_CENTAVO)) hallazgos.push({ codigo: 'FISCAL_IMPUESTO_INTERNO_LINEA', numeroLinea: x.numeroLinea, impuestoInterno: D(x.impuestoInterno).toFixed(2), detalle: detalle.toFixed(2) })
  }

  return {
    componentes: componentes.toFixed(2), total: total?.toFixed(2) ?? null, diferencia: total == null ? null : total.minus(componentes).toFixed(2),
    ivaRenglones: ivaRenglones.toFixed(2), ivaTotal: ivaTotal.toFixed(2),
    // Estado de los componentes opcionales (cero determinado / informado / no informado / sin resolver): lo consume el adaptador.
    componentesOpcionales, hallazgos,
  }
}
