import assert from 'node:assert/strict'
import test from 'node:test'

import { revisarEstructuraFiscalExperimental1, verificarResultadoFiscal } from '../src/domain/laboratorioIa/contratoFiscalCompleto.js'
import {
  INSTRUCCIONES_IMAGEN_DIRECTA, componerRespuestaFiscal, validarRespuestaImagenDirecta,
} from '../src/domain/laboratorioIa/contratoImagenDirecta.js'
import { cargarFuenteDesdeEjecucionesGuardadas } from '../src/services/laboratorio2HidratacionService.js'
import { validarDocumentoComprasOcrInicial } from '../src/utils/documentoComprasValidator.js'
import { COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION } from '../src/schemas/comprasDocumentoV2.schema.js'
import { DOC_LINCOLN, EMPRESA, armar, opciones } from './helpers/imagenDirectaLincoln.mjs'

// Verificación OFFLINE del recorrido «imagen directa» con la respuesta REAL ya guardada de Lincoln A 0004-00254179 (sin OpenAI, sin base, sin escrituras).
// Las fixtures y su advertencia (el bloque `interpretacion` sale de un convertidor de PRUEBA) están en ./helpers/imagenDirectaLincoln.mjs.
const EMPRESA_ID = EMPRESA

test('el prompt de imagen directa es por objetivos: no depende del matching previo ni trae fórmulas, proveedores ni valores de ejemplo', () => {
  assert.doesNotMatch(INSTRUCCIONES_IMAGEN_DIRECTA, /conocidoPorSes|confirmadoPorOperador|sugerenciasSES|observadoEnDocumento|packCompra|articuloSesId/i)
  assert.doesNotMatch(INSTRUCCIONES_IMAGEN_DIRECTA, /BaiDist|Trafigura|Lincoln|López|Rojo|Axion|Pepsi/i)
  assert.doesNotMatch(INSTRUCCIONES_IMAGEN_DIRECTA, /[×÷]| = |\bmultiplic|\bdividi|\d{2,}[.,]\d{2}/i)
})

test('Lincoln: la lectura documental de Terra se convierte en un documento V2 válido con los 11 renglones y el pie, listo para el matching', opciones, () => {
  const { datos, respuesta } = armar()
  assert.doesNotThrow(() => validarDocumentoComprasOcrInicial({ datos, jsonSchemaVersion: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION }))
  assert.equal(datos.lineas.length, 11)
  assert.equal(datos.lineas.filter((l) => l.extraido.codigoProveedor != null && l.extraido.descripcion != null).length, 11)
  assert.equal(validarRespuestaImagenDirecta(respuesta).valida, true, validarRespuestaImagenDirecta(respuesta).errores.join('; '))
})

test('Lincoln: la composición agrega sólo el articuloSesId de SES y no toca ningún valor económico ni fiscal de Terra', opciones, () => {
  const { respuesta, articulos } = armar()
  const compuesta = componerRespuestaFiscal({ respuesta, articulosPorRenglon: articulos })
  assert.equal(compuesta.version, 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1')
  assert.equal(compuesta.renglones.length, 11)
  compuesta.renglones.forEach((renglon, i) => {
    const { articuloSesId, ...resto } = renglon
    assert.equal(articuloSesId, articulos.get(renglon.numeroLinea))
    assert.deepEqual(resto, respuesta.interpretacion.renglones[i])
  })
  assert.equal(compuesta.renglones[9].cantidadFisica, '18')
  assert.equal(compuesta.renglones[10].cantidadFisica, '6')
  assert.deepEqual(compuesta.resultadoFiscal, respuesta.interpretacion.resultadoFiscal)
  assert.deepEqual(compuesta.pieFiscal, respuesta.interpretacion.pieFiscal)
  assert.throws(() => componerRespuestaFiscal({ respuesta, articulosPorRenglon: new Map([[1, 526]]) }), /no tiene artículo SES confirmado/)
})

test('Lincoln: la respuesta compuesta pasa la estructura y la verificación fiscal vigentes y el total documental sigue en $175.568,63', opciones, () => {
  const { respuesta, entrada, articulos } = armar()
  const compuesta = componerRespuestaFiscal({ respuesta, articulosPorRenglon: articulos })
  const estructura = revisarEstructuraFiscalExperimental1({ json: compuesta, entrada })
  assert.equal(estructura.valida, true, estructura.errores.join('; '))
  assert.equal(estructura.cobertura.completa, true)
  assert.equal(estructura.referencias.completa, true)
  const verificacion = verificarResultadoFiscal({ json: compuesta })
  assert.equal(compuesta.resultadoFiscal.total.importe, '175568.63')
  assert.equal(verificacion.total, '175568.63')
  assert.deepEqual(verificacion.hallazgos.map((h) => h.codigo), [])
})

test('Lincoln: la ejecución compuesta se hidrata con el circuito vigente como Fiscal completo, con su verificador y sin tocar la respuesta', opciones, async () => {
  const { respuesta, entrada, articulos, datos } = armar()
  const compuesta = componerRespuestaFiscal({ respuesta, articulosPorRenglon: articulos })
  const pdf = 'a'.repeat(64)
  const documentoId = DOC_LINCOLN
  const estructura = revisarEstructuraFiscalExperimental1({ json: compuesta, entrada })
  const registro = {
    ejecucionId: 'e1', estado: 'COMPLETADA', creadaEn: '2026-11-20T00:00:00.000Z', documento: { id: documentoId, proveedorImpreso: { razonSocial: datos.proveedorExtraido?.razonSocial ?? 'Lincoln' } },
    versiones: { instrucciones: 'LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1', esquema: 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1', pdfSha256: pdf }, estructura,
    metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low' }, entrada, respuestaOriginal: { json: compuesta },
  }
  const fuente = await cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones: { listar: async () => [registro] }, empresaId: EMPRESA_ID, documentoId, pdfSha256: pdf })
  assert.equal(fuente.contrato.familia, 'FISCAL_EXPERIMENTAL_1')
  assert.equal(fuente.respuesta, registro.respuestaOriginal.json)
  assert.deepEqual(fuente.verificacionSes.fiscalCompleto.hallazgos, [])
  assert.equal(fuente.verificacionSes.pieFiscal, undefined)
})
