import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

import { VERSION_RESPUESTA_IMAGEN_DIRECTA } from '../../src/domain/laboratorioIa/contratoImagenDirecta.js'
import { adaptarOcrLivianoADocumentoV2 } from '../../src/domain/ocrLiviano/adaptadorDocumentoComprasV2.js'
import { construirEvidenciaIntegral } from '../../src/services/interpretacionIntegralFacturaService.js'

// Fixtures locales de Lincoln A 0004-00254179 para verificar el recorrido «imagen directa» SIN OpenAI (se omiten las pruebas si faltan):
// la respuesta guardada de la prueba de imagen directa (esquema anterior), la lectura documental de Terra de esa factura (OCR liviano, otra corrida) y el
// matching/Pack Compra confirmados en una ejecución anterior de Laboratorio 2.
// IMPORTANTE: la respuesta guardada NO tiene la forma del esquema nuevo. El bloque `interpretacion` se arma con un convertidor de PRUEBA que completa lo que el
// esquema anterior no traía: no es una respuesta de Terra y no prueba la fidelidad del esquema nuevo (eso lo prueba la segunda llamada real).
const RAIZ = path.join(homedir(), '.ses-compras')
export const GUARDADA = path.join(RAIZ, 'experimentos', 'laboratorio-2-imagen-directa', '2026-11-20T20-03-34-518Z-bb0c792b', 'respuesta.json')
export const LECTURA = path.join(RAIZ, 'experimentos', 'ocr-liviano-terra', 'lincoln-2026-11-16T04-42-53-286Z-21df7957', 'extraccion.json')
export const EMPRESA = '603a6243-4c30-469d-a321-0f06fa0dbe7f'
export const DOC_LINCOLN = '266c09b3-2748-409e-a7cb-b85ddfcd247d'
const CARPETA_LABO2 = path.join(RAIZ, 'laboratorio-ia', 'laboratorio-2', EMPRESA, DOC_LINCOLN)
export const disponible = existsSync(GUARDADA) && existsSync(LECTURA) && existsSync(CARPETA_LABO2)
export const opciones = { skip: disponible ? false : 'faltan las fixtures locales de Lincoln' }
const leer = (ruta) => JSON.parse(readFileSync(ruta, 'utf8'))

const CLASE_PIE = { SUBTOTAL: 'SUBTOTAL', IMPUESTO_INTERNO: 'IMPUESTO_INTERNO', IVA: 'IVA', TOTAL: 'TOTAL' }
const conceptoFiscal = (concepto) => {
  const clase = concepto.clase === 'PERCEPCION' ? 'PERCEPCION_IIBB' : CLASE_PIE[concepto.clase] ?? 'NO_IDENTIFICADO'
  const registrar = ['IVA', 'IMPUESTO_INTERNO', 'PERCEPCION_IIBB'].includes(clase)
  return {
    ordenAparicion: concepto.orden, etiqueta: concepto.etiqueta, clase, alicuota: clase === 'IVA' ? '21' : null, base: clase === 'IVA' ? '133881.88' : null,
    importe: concepto.valorDecimal, origenImporte: 'OBSERVADO', tratamiento: registrar ? 'REGISTRAR' : 'NO_REGISTRAR',
    relacionConRenglones: clase === 'IMPUESTO_INTERNO' ? 'INCLUIDO_EN_RENGLONES' : 'SIN_RELACION', importeEnRenglones: clase === 'IMPUESTO_INTERNO' ? '9555.09' : null, evidencia: 'pie impreso',
  }
}
const interpretacionDeLaGuardada = (guardada, documento) => ({
  renglones: guardada.renglones.map((r) => ({
    numeroLinea: r.numeroLinea, cantidadFisica: r.cantidadFisica, costoUnitarioFisico: r.costoUnitarioFisico, netoLinea: r.netoLinea, impuestoInterno: r.impuestoInternoLinea,
    importesDocumentales: [], explicacion: r.explicacion, incertidumbres: r.incertidumbres,
    fiscalLinea: {
      iva: { alicuota: r.ivaAlicuota, base: r.netoLinea, importe: r.ivaImporte, origen: 'INFERIDO' },
      iclItc: { importe: null, origen: 'INCIERTO' }, idc: { importe: null, origen: 'INCIERTO' }, otroImpuestoInterno: { importe: r.impuestoInternoLinea, origen: 'OBSERVADO' },
      evidencia: 'convertidor de prueba',
    },
  })),
  pieFiscal: { totalImpreso: guardada.pie.total, origenTotal: 'OBSERVADO', conceptos: documento.pie.conceptos.map(conceptoFiscal), incertidumbres: [] },
  resultadoFiscal: {
    netos: { gravado: guardada.pie.subtotal, noGravado: null, exento: null, sumaNetosRenglones: guardada.renglones.reduce((s, r) => (Number(s) + Number(r.netoLinea)).toFixed(2), '0'), origen: 'OBSERVADO' },
    ivaPorAlicuota: guardada.pie.ivaPorAlicuota.map((i) => ({ ...i, origen: 'OBSERVADO', evidencia: 'pie impreso' })),
    impuestosInternos: { iclItc: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' }, idc: { importe: null, importeEnRenglones: null, origen: 'INCIERTO' }, otros: { importe: guardada.pie.impuestosInternos, importeEnRenglones: guardada.pie.impuestosInternos, origen: 'OBSERVADO' } },
    percepciones: guardada.pie.percepciones.map((p) => ({ clase: 'PERCEPCION_IIBB', etiqueta: p.etiqueta, importe: p.importe, origen: 'OBSERVADO', evidencia: 'pie impreso' })),
    total: { importe: guardada.pie.total, origen: 'OBSERVADO' }, representacionesRepetidas: [], conciliacion: guardada.conciliacion, incertidumbres: [],
  },
  observaciones: guardada.observaciones,
})

export const armar = () => {
  const guardada = leer(GUARDADA)
  const documento = leer(LECTURA)
  const respuesta = { version: VERSION_RESPUESTA_IMAGEN_DIRECTA, documento, interpretacion: interpretacionDeLaGuardada(guardada, documento) }
  const anterior = readdirSync(CARPETA_LABO2).map((f) => leer(path.join(CARPETA_LABO2, f))).find((r) => r.entrada?.confirmadoPorOperador?.renglones?.length === 11)
  const datos = adaptarOcrLivianoADocumentoV2(documento)
  const observadoEnDocumento = construirEvidenciaIntegral(datos).evidenciaDocumental
  const entrada = { version: 'LABORATORIO_IA_ENTRADA_2', observadoEnDocumento, conocidoPorSes: anterior.entrada.conocidoPorSes, confirmadoPorOperador: anterior.entrada.confirmadoPorOperador }
  const articulos = new Map(entrada.conocidoPorSes.articulosPorRenglon.map((a) => [a.numeroLinea, a.articuloSesId]))
  return { guardada, documento, respuesta, datos, entrada, articulos }
}
