import assert from 'node:assert/strict'
import test from 'node:test'

import { obtenerHabilitacionContextual } from '../src/config/openaiContextualConfig.js'
import { ENV_EMPRESAS_HABILITADAS_INTEGRAL, empresaHabilitadaParaIAIntegral } from '../src/config/openaiIntegralConfig.js'
import {
  clasificacionRenglonesEstructuraValida,
  huellaEvidenciaRenglon,
  motivoClasificacionRenglonesInvalida,
  tiposLineaDocumentales,
} from '../src/utils/clasificacionRenglonesConfirmada.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'
import { CASOS_INTEGRALES } from './helpers/interpretacionIntegralFixtures.mjs'

// ETAPA 2 — Contrato general de clasificación confirmada de renglones y habilitación integral.

const documento = () => CASOS_INTEGRALES.cantidadPorPresentacion.documento()
const reclasificar = (datos, numeroLinea, tipoLinea, extra = {}) => {
  const linea = datos.lineas.find((l) => l.numeroLinea === numeroLinea)
  const entrada = {
    numeroLinea, tipoLinea, tipoLineaDocumental: linea.tipoLinea, huellaEvidencia: huellaEvidenciaRenglon(linea), origen: 'OPERADOR', ...extra,
  }
  linea.tipoLinea = tipoLinea
  linea.resolucionArticulo = { ...linea.resolucionArticulo, estado: tipoLinea === 'CONCEPTO' ? 'NO_APLICA' : 'PENDIENTE' }
  datos.clasificacionRenglonesConfirmada = { version: 1, renglones: [entrada] }
  return datos
}

test('la huella cambia con la evidencia corregible y no con lo que Review deriva', async () => {
  const datos = await documento()
  const base = huellaEvidenciaRenglon(datos.lineas[0])
  assert.match(base, /^[0-9a-f]{64}$/)
  assert.equal(huellaEvidenciaRenglon(structuredClone(datos.lineas[0])), base)
  const derivado = structuredClone(datos.lineas[0])
  derivado.extraido.netoLinea = '1.00'
  derivado.extraido.precioUnitarioLista = '9.00'
  assert.equal(huellaEvidenciaRenglon(derivado), base, 'el neto y los campos normalizados no forman parte de la evidencia')
  for (const corregir of [
    (l) => { l.extraido.descripcion = 'Otro' },
    (l) => { l.extraido.cantidad = '3' },
    (l) => { l.extraido.codigoProveedor = 'X' },
    (l) => { l.extraido.unidad = 'KG' },
    (l) => { l.extraido.valoresColumnasDetalleObservados[0].valorDecimal = '9' },
    (l) => { l.extraido.valoresEconomicosObservados[0].valorObservado = '9' },
  ]) {
    const linea = structuredClone(datos.lineas[0])
    corregir(linea)
    assert.notEqual(huellaEvidenciaRenglon(linea), base)
  }
})

test('la estructura exige versión, tipos distintos, huella válida, origen OPERADOR y renglones únicos', () => {
  const renglon = { numeroLinea: 2, tipoLinea: 'CONCEPTO', tipoLineaDocumental: 'ARTICULO', huellaEvidencia: 'a'.repeat(64), origen: 'OPERADOR' }
  assert.equal(clasificacionRenglonesEstructuraValida({ version: 1, renglones: [renglon] }), true)
  for (const invalido of [
    { version: 2, renglones: [renglon] },
    { version: 1, renglones: [{ ...renglon, origen: 'IA' }] },
    { version: 1, renglones: [{ ...renglon, tipoLinea: 'ARTICULO' }] },
    { version: 1, renglones: [{ ...renglon, huellaEvidencia: 'x' }] },
    { version: 1, renglones: [renglon, renglon] },
    { version: 1, renglones: [{ ...renglon, confianza: 'ALTA' }] },
  ]) {
    assert.equal(clasificacionRenglonesEstructuraValida(invalido), false)
  }
})

test('el validador documental acepta la clasificación coherente y rechaza la incoherente', async () => {
  const valido = reclasificar(await documento(), 2, 'CONCEPTO')
  assert.doesNotThrow(() => validarDocumentoCompras({ datos: valido, jsonSchemaVersion: 'compras_documento_v2' }))
  const incoherente = structuredClone(valido)
  incoherente.lineas[1].tipoLinea = 'ARTICULO'
  incoherente.lineas[1].resolucionArticulo.estado = 'PENDIENTE'
  assert.throws(() => validarDocumentoCompras({ datos: incoherente, jsonSchemaVersion: 'compras_documento_v2' }))
  const conIa = structuredClone(valido)
  conIa.clasificacionRenglonesConfirmada.renglones[0].origen = 'IA'
  assert.throws(() => validarDocumentoCompras({ datos: conIa, jsonSchemaVersion: 'compras_documento_v2' }))
})

test('la confirmación compara contra el documento persistido: decisión, tipo documental y huella', async () => {
  const persistido = await documento()
  const confirmado = reclasificar(structuredClone(persistido), 2, 'CONCEPTO')
  assert.equal(motivoClasificacionRenglonesInvalida({ datosPersistidos: persistido, datosConfirmados: confirmado }), null)
  // Sin decisión no puede cambiar el tipo.
  const sinDecision = structuredClone(confirmado)
  delete sinDecision.clasificacionRenglonesConfirmada
  assert.equal(motivoClasificacionRenglonesInvalida({ datosPersistidos: persistido, datosConfirmados: sinDecision }), 'CLASIFICACION_SIN_DECISION')
  // Evidencia persistida distinta de la que se decidió.
  const corregido = structuredClone(persistido)
  corregido.lineas[1].extraido.descripcion = 'Corregida'
  assert.equal(motivoClasificacionRenglonesInvalida({ datosPersistidos: corregido, datosConfirmados: confirmado }), 'HUELLA_OBSOLETA')
  // Evidencia enviada alterada aunque la huella declarada sea la vigente.
  const alterado = structuredClone(confirmado)
  alterado.lineas[1].extraido.cantidad = '99'
  assert.equal(motivoClasificacionRenglonesInvalida({ datosPersistidos: persistido, datosConfirmados: alterado }), 'HUELLA_OBSOLETA')
  // Ya persistido con la reclasificación: el tipo documental sale del contrato persistido.
  assert.deepEqual([...tiposLineaDocumentales(confirmado).values()], ['ARTICULO', 'ARTICULO'])
  assert.equal(motivoClasificacionRenglonesInvalida({ datosPersistidos: confirmado, datosConfirmados: confirmado }), null)
  const revertido = structuredClone(persistido)
  assert.equal(motivoClasificacionRenglonesInvalida({ datosPersistidos: confirmado, datosConfirmados: revertido }), null,
    'volver al tipo documental quitando la decisión es válido')
  const otroOrden = structuredClone(confirmado)
  otroOrden.lineas.reverse()
  assert.equal(motivoClasificacionRenglonesInvalida({ datosPersistidos: persistido, datosConfirmados: otroOrden }), 'RENGLONES_NO_COINCIDEN')
})

test('la habilitación integral es propia, por empresa y falla cerrada', () => {
  const empresa = '11111111-1111-4111-8111-111111111111'
  assert.equal(empresaHabilitadaParaIAIntegral(empresa, {}), false)
  assert.equal(empresaHabilitadaParaIAIntegral(empresa, { [ENV_EMPRESAS_HABILITADAS_INTEGRAL]: '' }), false)
  assert.equal(empresaHabilitadaParaIAIntegral(empresa, { [ENV_EMPRESAS_HABILITADAS_INTEGRAL]: `${empresa},no-uuid` }), false)
  assert.equal(empresaHabilitadaParaIAIntegral(empresa, { [ENV_EMPRESAS_HABILITADAS_INTEGRAL]: empresa.toUpperCase() }), true)
  assert.equal(empresaHabilitadaParaIAIntegral(null, { [ENV_EMPRESAS_HABILITADAS_INTEGRAL]: empresa }), false)
  // La allowlist de descuentos no habilita la integral (ni al revés).
  const env = { SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS: empresa }
  assert.equal(empresaHabilitadaParaIAIntegral(empresa, env), false)
  assert.equal(obtenerHabilitacionContextual({ [ENV_EMPRESAS_HABILITADAS_INTEGRAL]: empresa }).empresasHabilitadas.size, 0)
})
