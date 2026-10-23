import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ESTADOS_TOTALES_IMPRESOS_PIE_V2 as E,
  comprobarTotalesImpresosPieV2,
  construirEntradaPieV2,
} from '../src/domain/interpretacionPie/entrada/entradaPieV2.js'
import { PieV2Error } from '../src/domain/interpretacionPie/erroresPieV2.js'
import { proyectarPreparacionPieV2 } from '../src/domain/interpretacionPie/preparacionPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { confirmarInterpretacionPieV2 } from '../src/services/confirmacionPieV2Service.js'
import { crearPreparacionInterpretacionPieV2 } from '../src/services/preparacionRevisionPieV2Service.js'
import {
  conciliarEconomiaDocumentoCompras,
  totalesImpresosDependenDelPie,
} from '../src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import { generarDocumentoPieV2 } from './helpers/generadorDocumentoPieV2.mjs'
import { decimal2 } from './helpers/generadorPieSintetico.mjs'
import { USUARIO } from './helpers/pieV2Persistido.mjs'

// Review V3, Paso 5: la comprobación de los totales impresos de los renglones que ECONOMIA difiere
// (TOTALES_IMPRESOS_DEPENDEN_DEL_PIE) se ejecuta con el pie resuelto, reutilizando la conciliación
// vigente. Documentos sintéticos (forma del caso WINEROD: percepción global en el pie, renglones con
// total impreso); ningún proveedor real, ninguna llamada a la IA.

const CONTEXTO = Object.freeze({ documentoId: 'doc-sintetico', versionDatos: '1' })
const DOCUMENTO = Object.freeze({ id: 'doc-sintetico', updatedAt: '2026-10-23T12:00:00.000Z' })

// Totales impresos por renglón: cada renglón su neto, salvo el primero, que completa `sumaCentavos`.
const conTotalesImpresos = (generado, sumaCentavos) => {
  const lineas = generado.datos.lineas
  const otros = lineas.slice(1).reduce((total, linea) => total + Math.round(Number(linea.extraido.netoLinea) * 100), 0)
  lineas.forEach((linea, indice) => {
    linea.extraido.importeTotalLinea = indice === 0 ? decimal2(sumaCentavos - otros) : linea.extraido.netoLinea
  })
  return generado
}

// La interpretación del pie como decisiones del operador (confirmable), opcionalmente sin alguna.
const decisionesOperador = (generado, { sin = [] } = {}) => generado.respuestaIA.observaciones
  .filter(({ id }) => !sin.includes(id))
  .map(({ id, explicacion: _explicacion, ...decision }) => ({ id, decision }))

const escenario = ({
  semilla = 501, diferenciaCentavos = 0, totalesImpresos = true, sinDecidir = [], alterarDecisiones = (lista) => lista, resolucionesTributarias = () => [],
} = {}) => {
  const generado = generarDocumentoPieV2({}, semilla)
  const { total, montoPercepcion } = generado.centavos
  if (totalesImpresos) conTotalesImpresos(generado, total - montoPercepcion + diferenciaCentavos)
  const decisiones = alterarDecisiones(decisionesOperador(generado, { sin: sinDecidir.map((clave) => generado.ids[clave]) }), generado)
  const resoluciones = resolucionesTributarias(generado)
  const configuracion = generado.configuracionTributos
  const construccion = construirEntradaPieV2({
    datos: generado.datos, maestros: generado.maestros, configuracionTributos: configuracion,
    catalogoTributario: generado.catalogoTributario, decisionesOperador: decisiones, resolucionesTributariasOperador: resoluciones, contexto: CONTEXTO,
  })
  assert.equal(construccion.construible, true, JSON.stringify(construccion.motivos))
  const resultado = verificarPieV2(construccion.entrada)
  const comprobar = (mostrado) => comprobarTotalesImpresosPieV2({ datos: generado.datos, maestros: generado.maestros, resultado: mostrado })
  const preparacion = proyectarPreparacionPieV2({ documento: DOCUMENTO, construccion, resultado, comprobarTotalesImpresos: comprobar })
  const confirmar = () => confirmarInterpretacionPieV2({
    datos: generado.datos, maestros: generado.maestros, configuracionTributos: configuracion,
    catalogoTributario: generado.catalogoTributario, contexto: CONTEXTO, fecha: '2026-10-23T12:00:00.000Z', usuarioId: USUARIO,
    solicitud: { huellaInsumos: resultado.huellaInsumos, decisiones, resolucionesTributariasOperador: resoluciones },
  })
  return { generado, resultado, comprobacion: comprobar(resultado), preparacion, confirmar }
}
const codigos = (lista) => lista.map(({ codigo }) => codigo)
// Lo que vio ECONOMIA: la conciliación sin resoluciones del pie difiere la comprobación.
const diferidaEnEconomia = ({ datos, maestros }) => {
  const sinPie = { ...datos, resolucionesPieFactura: [] }
  const conciliacion = conciliarEconomiaDocumentoCompras({
    datos: sinPie, maestrosPorId: new Map(maestros.map(({ articuloId, alicuotaIva }) => [articuloId, { alicuota_iva: alicuotaIva }])),
  })
  return totalesImpresosDependenDelPie({ datos: sinPie, conciliacion })
}

test('percepción confirmada (forma WINEROD): los totales impresos concilian sin la percepción y el pie queda listo', () => {
  const { generado, resultado, comprobacion, preparacion, confirmar } = escenario()
  assert.equal(diferidaEnEconomia(generado), true, 'en ECONOMIA la comprobación quedó diferida al pie')
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', JSON.stringify(resultado.verificacionV2))
  assert.equal(comprobacion.estado, E.CONCILIA)
  // Sólo se excluye la percepción resuelta.
  assert.equal(comprobacion.conceptosGlobalesExcluidosDeLineas, `${decimal2(generado.centavos.montoPercepcion)}0000`)
  assert.equal(preparacion.estado, 'LISTA_PARA_CONFIRMAR')
  assert.deepEqual([preparacion.confirmable, preparacion.verificacion.estado], [true, 'VERIFICADA'])
  assert.doesNotThrow(confirmar)
})

test('diferencia real persistente con el pie resuelto: incoherencia comprensible y el pie no queda listo', () => {
  const { resultado, comprobacion, preparacion, confirmar } = escenario({ diferenciaCentavos: 5_000 })
  // La identidad del pie cierra: la diferencia está sólo en los totales impresos de los renglones.
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.deepEqual([comprobacion.estado, comprobacion.diferenciaTotalesImpresos], [E.NO_CONCILIA, '50.000000'])
  assert.equal(preparacion.estado, 'REQUIERE_OPERADOR')
  assert.deepEqual([preparacion.confirmable, preparacion.confirmableAlAceptar, preparacion.verificacion.estado], [false, false, 'NO_APLICABLE'])
  const [diagnostico] = preparacion.verificacion.incoherencias
  assert.equal(diagnostico.codigo, 'TOTALES_IMPRESOS_NO_CONCILIAN')
  assert.match(diagnostico.mensaje, /totales impresos de los renglones .* difiere en 50\.00$/)
  assert.deepEqual(diagnostico.ids, [])
  // La confirmación del servidor tampoco la acepta.
  assert.throws(confirmar, (error) => error instanceof PieV2Error && error.code === 'PIE_V2_NO_CONFIRMABLE')
})

test('sólo se excluyen conceptos cuya clasificación confirmada lo permite: un tributo global que no es percepción no se excluye', () => {
  // Los mismos renglones (totales impresos = total − concepto global), pero el concepto se confirma como
  // una tasa con rol de impuesto: integra el total de los renglones y no se excluye.
  const { generado, resultado, comprobacion, preparacion } = escenario({
    alterarDecisiones: (lista, generado) => lista.map((item) => (item.id === generado.ids.percepcion
      ? { ...item, decision: { ...item.decision, identidadTributaria: { clase: 'TASA', impuesto: null, jurisdiccion: null } } }
      : item)),
    resolucionesTributarias: (generado) => [{ id: generado.ids.percepcion, tributoSesId: 88, tributosRolesID: 1 }],
  })
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', JSON.stringify(resultado.verificacionV2))
  // ECONOMIA la difirió (el importe coincide con un concepto pendiente); con el pie resuelto, no concilia.
  assert.equal(diferidaEnEconomia(generado), true)
  assert.deepEqual([comprobacion.estado, comprobacion.conceptosGlobalesExcluidosDeLineas], [E.NO_CONCILIA, '0.000000'])
  assert.equal(preparacion.estado, 'REQUIERE_OPERADOR')
})

test('pie incompleto: la comprobación queda pendiente, no aprobada ni incoherente', () => {
  const { resultado, comprobacion, preparacion } = escenario({ sinDecidir: ['percepcion'] })
  assert.equal(resultado.verificacionV2.estado, 'CON_PENDIENTES')
  assert.equal(comprobacion.estado, E.PIE_NO_VERIFICADO)
  assert.equal(preparacion.estado, 'REQUIERE_OPERADOR')
  assert.ok(codigos(preparacion.verificacion.pendientes).includes('TOTALES_IMPRESOS_PENDIENTES_DEL_PIE'))
  assert.equal(codigos(preparacion.verificacion.incoherencias).includes('TOTALES_IMPRESOS_NO_CONCILIAN'), false)
  assert.equal(preparacion.verificacion.estado, 'CON_PENDIENTES')
})

test('sin totales impresos en los renglones: no hay comprobación y el flujo sigue igual', () => {
  const sinTotales = escenario({ totalesImpresos: false })
  assert.equal(sinTotales.comprobacion.estado, E.SIN_TOTALES_IMPRESOS)
  assert.equal(sinTotales.preparacion.estado, 'LISTA_PARA_CONFIRMAR')
  assert.deepEqual(sinTotales.preparacion.verificacion, proyectarPreparacionPieV2({
    documento: DOCUMENTO,
    construccion: { construible: true },
    resultado: sinTotales.resultado,
  }).verificacion, 'sin comprobación, la proyección es la de siempre')
  assert.doesNotThrow(sinTotales.confirmar)
  // Un renglón sin total impreso: la suma no es verificable y tampoco se inventa.
  const parcial = generarDocumentoPieV2({}, 501)
  conTotalesImpresos(parcial, parcial.centavos.total)
  parcial.datos.lineas[1].extraido.importeTotalLinea = null
  const resultado = verificarPieV2(construirEntradaPieV2({
    datos: parcial.datos, maestros: parcial.maestros, configuracionTributos: parcial.configuracionTributos,
    catalogoTributario: parcial.catalogoTributario, decisionesOperador: decisionesOperador(parcial), contexto: CONTEXTO,
  }).entrada)
  assert.equal(comprobarTotalesImpresosPieV2({ datos: parcial.datos, maestros: parcial.maestros, resultado }).estado, E.SIN_TOTALES_IMPRESOS)
})

test('la proyección v1 no interviene: sin ella la comprobación se ejecuta igual', () => {
  const { generado, resultado } = escenario({ diferenciaCentavos: 5_000 })
  const sinProyeccion = { ...structuredClone(resultado), compatibilidadV1: { materializada: false, resolucionesPieFactura: null, motivos: [] } }
  assert.equal(comprobarTotalesImpresosPieV2({ datos: generado.datos, maestros: generado.maestros, resultado: sinProyeccion }).estado, E.NO_CONCILIA)
  // Con la percepción resuelta en v2 concilia aunque no haya proyección v1.
  const correcto = escenario()
  const correctoSinProyeccion = { ...structuredClone(correcto.resultado), compatibilidadV1: { materializada: false, resolucionesPieFactura: null, motivos: [] } }
  assert.equal(comprobarTotalesImpresosPieV2({ datos: correcto.generado.datos, maestros: correcto.generado.maestros, resultado: correctoSinProyeccion }).estado, E.CONCILIA)
})

test('datos insuficientes con totales impresos: no verificable, informado y nunca aprobado', () => {
  const { generado, resultado } = escenario()
  const comprobacion = comprobarTotalesImpresosPieV2({ datos: generado.datos, maestros: [], resultado })
  assert.deepEqual(comprobacion, { estado: E.NO_VERIFICABLE, motivo: 'DATOS_INSUFICIENTES' })
  // Sin totales impresos, la falta de datos no es asunto de esta comprobación.
  const sinTotales = escenario({ totalesImpresos: false })
  assert.equal(comprobarTotalesImpresosPieV2({ datos: sinTotales.generado.datos, maestros: [], resultado }).estado, E.SIN_TOTALES_IMPRESOS)
  const preparacion = proyectarPreparacionPieV2({
    documento: DOCUMENTO, construccion: { construible: true }, resultado, comprobarTotalesImpresos: () => comprobacion,
  })
  assert.deepEqual(codigos(preparacion.verificacion.advertencias), ['TOTALES_IMPRESOS_NO_VERIFICABLES'])
})

test('el servicio de preparación aplica la comprobación: con una diferencia real el pie no queda listo', async () => {
  const DOCUMENTO_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const ACTUALIZADO = new Date('2026-10-23T12:00:00.000Z')
  const preparar = async (diferenciaCentavos) => {
    const generado = generarDocumentoPieV2({}, 501)
    conTotalesImpresos(generado, generado.centavos.total - generado.centavos.montoPercepcion + diferenciaCentavos)
    const servicio = crearPreparacionInterpretacionPieV2({
      escrituraPieV2: () => true,
      empresaHabilitadaIA: () => false,
      leerPerfilPieV2: async () => ({ estado: 'SIN_PERFIL' }),
      preparacion: {
        prepararRevisionPieV2: async () => ({
          documentoId: DOCUMENTO_ID, datosFinales: generado.datos, maestrosPieV2: generado.maestros, contextoVersionDatos: '1',
          configuracionTributos: generado.configuracionTributos, catalogoTributario: generado.catalogoTributario,
          planEfectos: [], proveedorId: 1, bloquePersistido: null, versionLeida: { updatedAt: ACTUALIZADO, jsonUpdatedAt: null },
        }),
      },
    })
    const db = { compras_documentos: { findUnique: async () => ({ estado: 'PENDIENTE', updated_at: ACTUALIZADO, json_updated_at: null }) } }
    const { preparacion } = await servicio.prepararInterpretacionPieV2({
      db, id: DOCUMENTO_ID,
      payload: { revision: {}, decisiones: decisionesOperador(generado), resolucionesTributariasOperador: [], ia: 'NO_CONSULTAR' },
    })
    return preparacion
  }
  assert.equal((await preparar(0)).estado, 'LISTA_PARA_CONFIRMAR')
  const conDiferencia = await preparar(5_000)
  assert.equal(conDiferencia.estado, 'REQUIERE_OPERADOR')
  assert.deepEqual(codigos(conDiferencia.verificacion.incoherencias), ['TOTALES_IMPRESOS_NO_CONCILIAN'])
})
