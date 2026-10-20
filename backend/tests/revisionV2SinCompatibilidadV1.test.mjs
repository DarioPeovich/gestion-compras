import assert from 'node:assert/strict'
import test from 'node:test'

import { validarResultadoConfirmablePieV2 } from '../src/domain/interpretacionPie/persistenciaPieV2.js'
import { obtenerTotalComprobanteConfirmado } from '../src/services/controlDiferenciaTotalComprasService.js'
import { documentoComprasListoParaRegistrar, estadoSalidaDocumentoCompras } from '../src/services/listoParaRegistrarDocumentoComprasService.js'
import {
  confirmar,
  confirmarConOperador,
  crearEmpresa,
  decisionesOperador,
  factura,
  preparar,
} from './helpers/revisionPieV2Flujo.mjs'

// Review V2 confirmado ya no depende de la proyección/materialización V1 del pie. La compatibilidad V1
// (resolucionesPieFactura con claves posicionales legacy) puede seguir calculándose como información,
// pero nunca impide preparar, confirmar ni registrar un documento cuyo pie V2 está VERIFICADO.

const listo = (datos) => documentoComprasListoParaRegistrar({ jsonSchemaVersion: 'compras_documento_v2', datos })

test('A. documento V2 completo: preparación lista, confirmación sin materializar V1 y documento listo para registrar', async () => {
  const datos = await factura({ netos: [80750, 20000], percepcion: 1000 })
  const { preparacion, final, respuesta, ia } = await confirmarConOperador({ datos })
  assert.equal(ia.llamadas.length, 0)
  assert.equal(preparacion.confirmable, true)
  assert.equal(final.interpretacionPieV2.vigente.resultado.verificacionV2.estado, 'VERIFICADA')
  assert.equal(Object.hasOwn(final, 'resolucionesPieFactura'), false, 'V2 ya no materializa resoluciones V1')
  assert.equal(listo(final), true)
  assert.equal(respuesta.documento.listoParaRegistrar, true)
  assert.equal(estadoSalidaDocumentoCompras({ jsonSchemaVersion: 'compras_documento_v2', datos: final }).listoParaRegistrar, true)
  assert.equal(obtenerTotalComprobanteConfirmado(final), final.interpretacionPieV2.vigente.resultado.observaciones
    .find(({ decision }) => decision?.rol === 'TOTAL').valorNumerico)
})

test('B. POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA no bloquea: el pie V2 verificado se prepara, confirma y registra', async () => {
  // La proyección OCR paralela trae un importe que no corresponde a ningún concepto del pie: la
  // correspondencia posicional V1 no puede resolverse, pero la interpretación V2 es completa.
  const datos = await factura({ netos: [80750, 20000], percepcion: 1000, percepcionIva: 503.75, proyeccionLegacyExtra: 1503.75 })
  const empresa = crearEmpresa()
  const decisiones = decisionesOperador(datos)
  const { preparacion, ia } = await preparar({ empresa, datos, decisiones })
  assert.equal(ia.llamadas.length, 0, 'todo decidido: no se consulta a la IA')
  assert.deepEqual(preparacion.compatibilidadV1.materializada, false)
  assert.ok(preparacion.compatibilidadV1.motivos.some(({ codigo }) => codigo === 'POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA'))
  assert.equal(preparacion.verificacion.estado, 'VERIFICADA')
  assert.equal(preparacion.estado, 'LISTA_PARA_CONFIRMAR', 'la compatibilidad V1 es sólo informativa')
  assert.equal(preparacion.confirmable, true)
  const { final, respuesta } = await confirmar({
    empresa, datos,
    pieV2: {
      huellaInsumos: preparacion.huellaInsumos,
      decisiones,
      resolucionesTributariasOperador: preparacion.seleccionesTributariasSugeridas.map(({ id, tributoSesId, tributosRolesID }) => ({ id, tributoSesId, tributosRolesID })),
    },
  })
  const { resultado } = final.interpretacionPieV2.vigente
  assert.equal(resultado.compatibilidadV1.materializada, false)
  assert.deepEqual(resultado.tributosGlobales.map(({ estado, tributoSesId, tributosRolesID }) => [estado, tributoSesId, tributosRolesID]).sort(),
    [['RESUELTO', 55, 2], ['RESUELTO', 56, 2]])
  assert.equal(Object.hasOwn(final, 'resolucionesPieFactura'), false)
  assert.equal(listo(final), true)
  assert.equal(respuesta.documento.listoParaRegistrar, true)
  assert.equal(obtenerTotalComprobanteConfirmado(final), resultado.observaciones.find(({ decision }) => decision?.rol === 'TOTAL').valorNumerico)
})

test('E. documento incompleto: no confirma, no queda listo y no cae a V1', async () => {
  const datos = await factura({ netos: [80750, 20000], percepcion: 1000 })
  const empresa = crearEmpresa()
  // Sin decidir la percepción: queda residuo y nada se inventa.
  const decisiones = decisionesOperador(datos, ['SUBTOTAL', 'IVA 21%', 'TOTAL'])
  const { preparacion } = await preparar({ empresa, datos, decisiones, modo: 'NO_CONSULTAR' })
  assert.equal(preparacion.estado, 'REQUIERE_OPERADOR')
  assert.ok(preparacion.verificacion.pendientes.some(({ codigo }) => codigo === 'OBSERVACION_SIN_DECISION'))
  await assert.rejects(confirmar({
    empresa, datos, pieV2: { huellaInsumos: preparacion.huellaInsumos, decisiones, resolucionesTributariasOperador: [] },
  }), (error) => error.code === 'PIE_V2_NO_CONFIRMABLE')
  // Un documento V2 sin pie V2 vigente ni resoluciones no está listo; un vigente inválido tampoco.
  assert.equal(listo(datos), false)
  const { final } = await confirmarConOperador({ datos })
  const corrupto = structuredClone(final)
  corrupto.interpretacionPieV2.vigente.resultado.verificacionV2.estado = 'CON_PENDIENTES'
  assert.equal(listo(corrupto), false)
  assert.equal(obtenerTotalComprobanteConfirmado(corrupto), null)
  // Con un vigente, nunca se recurre a resoluciones V1 (aunque estuvieran presentes).
  const conV1 = { ...corrupto, resolucionesPieFactura: [{ claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', conceptoEstructural: 'TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL', tributoSesId: null }] }
  assert.equal(listo(conV1), false)
  assert.equal(obtenerTotalComprobanteConfirmado(conV1), null)
})

test('la regla de confirmación del pie V2 no exige la compatibilidad V1', async () => {
  const datos = await factura({ netos: [80750, 20000], percepcion: 1000, proyeccionLegacyExtra: 1503.75 })
  const { final } = await confirmarConOperador({ datos })
  const { resultado } = final.interpretacionPieV2.vigente
  assert.equal(resultado.compatibilidadV1.materializada, false)
  assert.deepEqual(validarResultadoConfirmablePieV2(resultado), { valido: true, errores: [] })
})
