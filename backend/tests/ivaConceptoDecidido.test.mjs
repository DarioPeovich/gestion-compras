import assert from 'node:assert/strict'
import test from 'node:test'

import { evaluarEconomiaConceptoDocumentoCompras } from '../src/services/evaluadorEconomicoDocumentoComprasService.js'
import {
  confirmarPropuestaEconomica,
  prepararResolucionesEconomicasConMaestros,
} from '../src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'
import { construirDocumentoIntegral } from './helpers/interpretacionIntegralFixtures.mjs'

// Alícuota de IVA de un concepto DECIDIDA por el operador (por ejemplo, al aplicar la propuesta de la
// etapa económica de IA). SES la verifica con su evaluador contra el catálogo y la evidencia impresa;
// se persiste con origen OPERADOR. Sin decisión, el comportamiento anterior no cambia.

const TIPOS_IVA = [{ ivaTiposID: 3, alicuota: '10.50' }, { ivaTiposID: 5, alicuota: '21.00' }]
const columnas = (conIva) => [
  { orden: 1, encabezado: 'CANT', economica: false, semanticaOcr: 'CANTIDAD' },
  { orden: 2, encabezado: 'DESCRIPCION', economica: false, semanticaOcr: 'DESCRIPCION' },
  { orden: 3, encabezado: 'PRECIO', economica: true, semanticaOcr: 'PRECIO_UNITARIO_LISTA' },
  { orden: 4, encabezado: 'IMPORTE', economica: true, semanticaOcr: 'NETO_LINEA' },
  ...(conIva ? [{ orden: 5, encabezado: 'IVA', economica: true, semanticaOcr: 'IVA_IMPORTE' }] : []),
]
const documento = (conIva = false) => construirDocumentoIntegral({
  columnas: columnas(conIva),
  lineas: [{ numeroLinea: 1, tipo: 'CONCEPTO', descripcion: 'Servicio logístico', cantidad: '1', neto: '50.00', celdas: { 1: '1', 2: 'Servicio logístico', 3: '50.00', 4: '50.00', 5: '10.50' } }],
  neto: '50.00', iva: '10.50', total: '60.50',
})
const evaluar = async ({ alicuota, conIva = false, tiposIva = TIPOS_IVA }) => {
  const datos = await documento(conIva)
  return evaluarEconomiaConceptoDocumentoCompras({ linea: datos.lineas[0], estructuraColumnasEconomicas: datos.estructuraColumnasEconomicas, tiposIva, alicuotaIvaDecidida: alicuota })
}

test('SES calcula el IVA del concepto con la alícuota decidida y la verifica contra el catálogo', async () => {
  const resultado = await evaluar({ alicuota: '21.000000' })
  assert.equal(resultado.estado, 'PROPUESTA')
  assert.deepEqual(
    (({ importeDocumental, alicuotaPropuesta, ivaTipoIdConfirmado, origen }) => ({ importeDocumental, alicuotaPropuesta, ivaTipoIdConfirmado, origen }))(resultado.resolucionEconomica.iva),
    { importeDocumental: '10.500000', alicuotaPropuesta: '21.000000', ivaTipoIdConfirmado: 5, origen: 'OPERADOR' })
  assert.equal(resultado.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '50.000000')
  assert.equal((await evaluar({ alicuota: '27.000000' })).motivo, 'IVA_CONCEPTO_NO_RESOLUBLE', 'alícuota inexistente en el catálogo')
})

test('la decisión no contradice la evidencia: un IVA impreso que la alícuota no explica se rechaza', async () => {
  assert.equal((await evaluar({ alicuota: '21.000000', conIva: true })).estado, 'PROPUESTA')
  assert.equal((await evaluar({ alicuota: '10.500000', conIva: true })).motivo, 'IVA_CONCEPTO_NO_RESOLUBLE')
})

test('sin decisión, la evaluación de conceptos no cambia', async () => {
  const datos = await documento(false)
  const sin = evaluarEconomiaConceptoDocumentoCompras({ linea: datos.lineas[0], estructuraColumnasEconomicas: datos.estructuraColumnasEconomicas, tiposIva: TIPOS_IVA })
  assert.notEqual(sin.resolucionEconomica?.iva?.origen, 'OPERADOR')
})

test('confirmación: la decisión entra al evaluador, se confirma tal cual y el documento persistido es válido', async () => {
  const datos = await documento(false)
  const decididos = new Map([[1, '21.000000']])
  const [propuesta] = prepararResolucionesEconomicasConMaestros({ datos, reglasEconomicas: {}, maestrosPorId: new Map(), tiposIva: TIPOS_IVA, ivaConceptosDecididos: decididos })
  assert.equal(propuesta.numeroLinea, 1, 'un concepto con decisión se evalúa aunque tenga contrato legacy')
  const confirmacion = {
    precioCosto: { ...propuesta.resolucionEconomica.precioCosto, estado: 'CONFIRMADA', valorUnitarioSesConfirmado: propuesta.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto },
    ajustePrecisionNeto: { ...propuesta.resolucionEconomica.ajustePrecisionNeto, estado: 'CONFIRMADA', valorConfirmado: propuesta.resolucionEconomica.ajustePrecisionNeto.valorPropuesto },
    iva: { ...propuesta.resolucionEconomica.iva, estado: 'CONFIRMADA', alicuotaConfirmada: '21.000000' },
  }
  const resolucionEconomica = confirmarPropuestaEconomica({ propuesta, confirmacion })
  assert.ok(resolucionEconomica, 'la confirmación coincide con la propuesta recalculada')
  const persistido = { ...datos, lineas: [{ ...datos.lineas[0], resolucionEconomica }] }
  assert.doesNotThrow(() => validarDocumentoCompras({ datos: persistido, jsonSchemaVersion: 'compras_documento_v2' }))
  // Una reapertura recalcula lo mismo desde la resolución persistida (sin decisión explícita).
  const [reapertura] = prepararResolucionesEconomicasConMaestros({ datos: persistido, reglasEconomicas: {}, maestrosPorId: new Map(), tiposIva: TIPOS_IVA })
  assert.deepEqual(reapertura.resolucionEconomica.iva, propuesta.resolucionEconomica.iva)
  // Otra alícuota confirmada que la recalculada no coincide.
  assert.equal(confirmarPropuestaEconomica({ propuesta, confirmacion: { ...confirmacion, iva: { ...confirmacion.iva, alicuotaConfirmada: '10.500000' } } }), null)
})
