import assert from 'node:assert/strict'
import test from 'node:test'

import { pieFacturaListoParaRegistrar } from '../src/utils/pieFacturaDocumentoCompras.js'
import { decidirAplicacionAutomaticaPieV2, verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { codigos, generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'

// Compatibilidad con el contrato v1 (resolucionesPieFactura), informada APARTE de la verificación
// v2: una interpretación v2 válida no se degrada porque el contrato anterior no pueda representarla.

const motivos = (resultado) => resultado.compatibilidadV1.motivos.map(({ codigo }) => codigo)

test('v2 verificada y representable: resoluciones v1 materializadas y listas para registrar', () => {
  const { entrada } = generarEscenarioPie({ percepciones: 2 }, 61)
  const resultado = verificarPieV2(entrada)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.equal(resultado.compatibilidadV1.materializada, true, JSON.stringify(resultado.compatibilidadV1))
  const porClave = new Map(resultado.compatibilidadV1.resolucionesPieFactura.map((item) => [item.claveConcepto, item]))
  assert.equal(porClave.get('ESTRUCTURAL:TOTAL_COMPROBANTE').tipoResolucion, 'ESTRUCTURAL')
  assert.equal(porClave.get('tributosGlobalesExtraidos:0').tipoResolucion, 'TRIBUTO_SES')
  assert.equal(porClave.get('tributosGlobalesExtraidos:1').tipoResolucion, 'TRIBUTO_SES')
  // El resumen legacy de tributos de línea no se registra como cargo en v1.
  assert.deepEqual(
    (({ tipoResolucion, tributoSesId }) => ({ tipoResolucion, tributoSesId }))(porClave.get('tributosGlobalesExtraidos:2')),
    { tipoResolucion: 'INFORMACION_ADICIONAL', tributoSesId: null },
  )
  assert.equal(pieFacturaListoParaRegistrar({ ...entrada.documento, resolucionesPieFactura: resultado.compatibilidadV1.resolucionesPieFactura }), true)
})

test('ajuste 2: v2 VERIFICADA con materialización v1 ambigua → materializada=false, sin degradar v2', () => {
  // Dos percepciones distintas (otra jurisdicción) con el mismo importe: v1 no puede asignarlas.
  const { entrada } = generarEscenarioPie({ percepciones: 2, montoPercepcion: 123_456 }, 62)
  const resultado = verificarPieV2(entrada)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', JSON.stringify(resultado.verificacionV2))
  assert.equal(resultado.identidad.e1.resultado, 'EXACTA', 'v2 cuenta las dos percepciones')
  assert.equal(resultado.compatibilidadV1.materializada, false)
  assert.equal(resultado.compatibilidadV1.resolucionesPieFactura, null)
  assert.ok(motivos(resultado).includes('POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA'))
  const aplicacion = decidirAplicacionAutomaticaPieV2({ resultado, huellaPropuesta: resultado.huellaInsumos })
  assert.deepEqual([aplicacion.aplicable, aplicacion.compatibilidadV1Materializada], [true, false], 'la integración futura decide')
})

test('un tributo v2 que v1 no tiene como concepto: v2 VERIFICADA, materializada=false', () => {
  const { entrada } = generarEscenarioPie({ legacyPercepciones: false }, 63)
  const resultado = verificarPieV2(entrada)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.ok(motivos(resultado).includes('TRIBUTO_SIN_CONCEPTO_LEGACY'))
})

test('proyección legacy discrepante: pendiente en v2 (no incoherencia) y sin materialización', () => {
  const { entrada } = generarEscenarioPie({}, 64)
  const discrepante = structuredClone(entrada)
  discrepante.documento.totalesExtraidos.netoGravado = '1.00'
  const resultado = verificarPieV2(discrepante)
  assert.equal(resultado.verificacionV2.estado, 'CON_PENDIENTES')
  assert.ok(codigos(resultado.verificacionV2.pendientes).includes('PROYECCION_DISCREPANTE'))
  assert.deepEqual(motivos(resultado), ['V2_NO_VERIFICADA'])
})

test('sólo una v2 verificada se materializa', () => {
  const { entrada } = generarEscenarioPie({}, 65)
  const sinConfiguracion = structuredClone(entrada)
  sinConfiguracion.configuracionTributos = []
  const resultado = verificarPieV2(sinConfiguracion)
  assert.equal(resultado.verificacionV2.estado, 'CON_PENDIENTES')
  assert.equal(resultado.compatibilidadV1.materializada, false)
})
