import { dato, entradaSintetica, operando, respuestaSintetica } from './laboratorioIaIntegral5Sintetica.mjs'

// Laboratorio IA — INTEGRAL_5: la factura sintética con DOS derivaciones válidas en el pie (fixtures técnicos, sin proveedor real):
// el impuesto interno (valor documental) y una percepción calculada con una fórmula (SUBTOTAL × alícuota / 100, redondeada).
// Sirven para probar cómo se evalúa y se muestra el pie; no demuestran ninguna capacidad de la IA.

const derivacionPie = (claveConcepto, tipo, formula, operandos, condicionJs, datosCondicion) => ({
  claveConcepto, tipo, formula, operandos, condiciones: [], reutilizacion: 'POTENCIALMENTE_REUTILIZABLE', motivo: 'sintético', condicionJs, datosCondicion, explicacionCondicionJs: 'sintético',
})

export const entradaConPie = () => {
  const entrada = entradaSintetica()
  entrada.observadoEnDocumento.pie.conceptos = [
    { claveConcepto: 'tributosGlobalesExtraidos:0', codigoImpreso: null, descripcionImpresa: 'IMP INTERNOS', importe: '2100.00' },
    { claveConcepto: 'tributosGlobalesExtraidos:1', codigoImpreso: null, descripcionImpresa: 'PERCEPCION', importe: '28.15' },
  ]
  entrada.observadoEnDocumento.pie.apariciones = [{ orden: 1, etiquetaImpresa: 'SUBTOTAL', valorImpreso: '281.50', valorNumerico: '281.50' }]
  return entrada
}

// `percepcionDeclarada`: lo que la IA declara para la percepción (la fórmula da 28.15).
export const respuestaConPie = ({ percepcionDeclarada = '28.15' } = {}) => respuestaSintetica((r) => {
  r.pie.conceptos = [
    { claveConcepto: 'tributosGlobalesExtraidos:0', etiquetaImpresa: 'IMP INTERNOS', importe: '2100.00', clasificacion: 'IMPUESTO_INTERNO', alicuotaIva: null, tratamiento: 'DISTRIBUIDO_EN_RENGLONES', resumeConceptos: [], explicacion: 'sintético' },
    { claveConcepto: 'tributosGlobalesExtraidos:1', etiquetaImpresa: 'PERCEPCION', importe: percepcionDeclarada, clasificacion: 'PERCEPCION', alicuotaIva: null, tratamiento: 'CARGO_INDEPENDIENTE', resumeConceptos: [], explicacion: 'sintético' },
  ]
  r.pie.derivaciones = [
    derivacionPie(
      'tributosGlobalesExtraidos:0', 'VALOR_DOCUMENTAL', 'IMP_INT_PIE',
      [operando('IMP_INT_PIE', 'CONCEPTO_PIE', { claveConcepto: 'tributosGlobalesExtraidos:0' }, 'IMPORTE_PIE', '2100.00')],
      'c !== null', [dato('c', 'CONCEPTO_PIE', { claveConcepto: 'tributosGlobalesExtraidos:0' }, 'NUMERO')],
    ),
    derivacionPie(
      'tributosGlobalesExtraidos:1', 'FORMULA', 'redondear(SUBTOTAL * ALICUOTA / CIEN, 2)',
      [
        operando('SUBTOTAL', 'APARICION_PIE', { ordenAparicion: 1 }, 'IMPORTE_PIE', '281.50'),
        operando('ALICUOTA', 'CONSTANTE', {}, 'FACTOR', '10'),
        operando('CIEN', 'CONSTANTE', {}, 'FACTOR', '100'),
      ],
      's !== null', [dato('s', 'APARICION_PIE', { ordenAparicion: 1 }, 'NUMERO')],
    ),
  ]
})
