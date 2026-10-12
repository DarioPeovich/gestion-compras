import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  borradorIntegralVigente,
  cambiarCorreccionConceptoBorrador,
  cambiarTributoLocalBorrador,
  construirPayloadReverificacionIntegral,
  correccionesIncompletas,
  descartarBorradorIntegral,
  invalidarBorradorIntegralObsoleto,
  registrarBorradorIntegral,
  registrarErrorReverificacion,
  registrarResultadoReverificacion,
} from '../../frontend/src/components/documentos/borradorIntegralEstado.js'
import {
  MAESTRO_ARTICULO_PROVEEDOR_ESTADOS,
  crearEstadoRevision,
} from '../../frontend/src/components/documentos/revisionDocumentoComprasState.js'
import {
  aceptarSugerenciaIntegral,
  construirClaveInsumosIntegral,
  construirPayloadInterpretacionIntegral,
  sugerenciaIntegralVigente,
} from '../../frontend/src/components/documentos/sugerenciaIntegralEstado.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import {
  DOC_REVERIFICACION as DOC,
  claveConceptoPie as CLAVE,
  crearDbReverificacion,
  documentoReverificacion,
  respuestaReverificacion,
} from './helpers/reverificacionIntegralFixtures.mjs'

// 4.3c–4.3d — Borrador PARCIAL editable en Review, con el estado real del frontend y la
// reverificación real del backend (IA simulada; base que rechaza escrituras). La IA se consulta una
// sola vez; todo lo demás es SES.

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const CATALOGO_A = { tributos: new Set([31, 32, 33, 34]), roles: new Set([1, 2]) }
const CATALOGO_B = { tributos: new Set([71, 72, 73, 74]), roles: new Set([1, 2]) }

const estadoReview = (datos) => {
  const estado = crearEstadoRevision({
    datos,
    sugerencias: { tipo: { tipo: { id: 1, descripAbrev: 'FacCmp_A' } }, proveedor: { proveedor: { id: 7 } }, lineas: [] },
    propuestasEconomicas: [],
    reglasEconomicasProveedor: {},
  })
  estado.tipo.confirmado = true
  estado.proveedor.confirmado = true
  Object.assign(estado.lineas[1], {
    seleccionado: { articuloId: 301, codigoSes: '301', descripcion: 'Artículo 301' },
    confirmado: true,
    origenSeleccion: 'BUSQUEDA_MANUAL',
    maestroArticuloProveedor: {
      ...estado.lineas[1].maestroArticuloProveedor,
      estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO, proveedorId: 7, articuloId: 301,
      packCantidad: '1', packCompra: null, relacionExiste: false, esCombustible: false,
    },
  })
  return estado
}

// El flujo que hace el hook: una inferencia (simulada) y reverificaciones explícitas.
const crearEscenario = async ({ catalogo = CATALOGO_A } = {}) => {
  const datos = await documentoReverificacion()
  const llamadas = { ia: 0, reverificaciones: 0 }
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIA: () => false,
    empresaHabilitadaIAIntegral: () => true,
    registrarIA: () => {},
    cargarTiposIva: async () => [],
    preseleccionar: async () => [],
    interpretacionIntegral: { consultarIA: async () => { llamadas.ia += 1; return { respuesta: respuestaReverificacion(), metadatos: { modelo: 'm' } } } },
    cargarCatalogoTributario: async () => catalogo,
  })
  const db = crearDbReverificacion(datos)
  const cliente = (respuesta) => { const copia = structuredClone(respuesta); delete copia.metadatos; return copia }
  let estado = estadoReview(datos)
  const clave = construirClaveInsumosIntegral(estado, DOC)
  const sugerida = await servicio.sugerirInterpretacionIntegral({
    db, id: DOC, payload: construirPayloadInterpretacionIntegral(estado), empresaId: EMPRESA, usuarioId: 'u',
  })
  estado = registrarBorradorIntegral(estado, cliente(sugerida), clave, DOC)
  const reverificar = async (actual) => {
    llamadas.reverificaciones += 1
    const respuesta = await servicio.verificarInterpretacionIntegral({
      db, id: DOC, payload: construirPayloadReverificacionIntegral(actual), empresaId: EMPRESA, windevApiUrl: 'http://windev.test/',
    })
    return registrarResultadoReverificacion(actual, cliente(respuesta), construirClaveInsumosIntegral(actual, DOC), DOC)
  }
  return { estado, reverificar, llamadas, db, datos }
}
const elegir = (estado, tributoLogico, tributoSesId) => cambiarTributoLocalBorrador(estado, tributoLogico, { tributoSesId, tributosRolesID: 2 })
const codigos = (estado) => estado.borradorIntegral.resultado.bloqueos.map((item) => item.codigo)

test('una PARCIAL con borrador queda transitoria, fuera de datosDraft y del payload de confirmación', async () => {
  const { estado, llamadas } = await crearEscenario()
  assert.equal(llamadas.ia, 1)
  assert.ok(borradorIntegralVigente(estado, DOC))
  assert.equal(Object.hasOwn(estado.datosDraft, 'borradorIntegral'), false)
  assert.doesNotMatch(JSON.stringify(estado.datosDraft), /huellaInsumos|pendientesCorregibles|correccionesOperador/)
  assert.deepEqual(estado.borradorIntegral.referencias.tributos.map((item) => [item.tributoLogico, item.clavesConcepto]),
    [['C_TX_A', [CLAVE(0), CLAVE(1)]], ['C_TX_B', [CLAVE(2), CLAVE(3)]], ['C_TX_C', [CLAVE(4)]]])
  assert.equal(estado.borradorIntegral.resultado.estado, 'PARCIAL')
  assert.doesNotMatch(JSON.stringify(estado.borradorIntegral), /987654|controles|metadatos|razonamiento|reasoning|confidence/)
  const fuente = await readFile(new URL('../../frontend/src/components/documentos/revisionDocumentoComprasState.js', import.meta.url), 'utf8')
  assert.doesNotMatch(fuente, /borradorIntegral/, 'el payload de confirmación no conoce el borrador')
})

test('editar sólo cambia las correcciones, limpia el resultado y no toca la propuesta ni Review', async () => {
  const { estado } = await crearEscenario()
  const decisiones = JSON.stringify(estado.borradorIntegral.borrador.decisiones)
  const datosDraft = JSON.stringify(estado.datosDraft)
  const editado = cambiarCorreccionConceptoBorrador(elegir(estado, 'C_TX_A', 31), CLAVE(5), { clasificacion: 'INFORMACION_ADICIONAL' })
  assert.equal(JSON.stringify(editado.borradorIntegral.borrador.decisiones), decisiones)
  assert.equal(JSON.stringify(editado.datosDraft), datosDraft)
  assert.equal(editado.borradorIntegral.resultado, null, 'los cálculos anteriores dejan de mostrarse')
  assert.deepEqual(editado.borradorIntegral.correcciones, {
    tributosLocales: [{ tributoLogico: 'C_TX_A', tributoSesId: 31, tributosRolesID: 2 }],
    pieConceptos: [{ claveConcepto: CLAVE(5), clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null }],
    pieApariciones: [],
  })
  // Fuera de lo corregible no se edita nada.
  assert.equal(cambiarCorreccionConceptoBorrador(estado, CLAVE(0), { clasificacion: 'INFORMACION_ADICIONAL' }), estado)
  assert.equal(cambiarTributoLocalBorrador(estado, 'C_OTRO', { tributoSesId: 1, tributosRolesID: 2 }), estado)
  // Una selección a medias no viaja y bloquea la reverificación desde la UI.
  const incompleta = cambiarTributoLocalBorrador(estado, 'C_TX_B', { tributoSesId: 32 })
  assert.equal(correccionesIncompletas(incompleta), true)
  assert.deepEqual(construirPayloadReverificacionIntegral(incompleta).correccionesOperador.tributosLocales, [])
})

test('secuencia equivocada → PARCIAL → corrección → APLICABLE, registrado sin aplicar y sin otra IA', async () => {
  const { estado: inicial, reverificar, llamadas, db } = await crearEscenario()
  let estado = ['C_TX_A', 'C_TX_B', 'C_TX_C'].reduce((actual, logico, indice) => elegir(actual, logico, 31 + indice), inicial)
  // El operador clasifica el duplicado como tributo: aparece su propia identidad pendiente.
  estado = cambiarCorreccionConceptoBorrador(estado, CLAVE(5), { clasificacion: 'TRIBUTO' })
  estado = await reverificar(estado)
  assert.deepEqual(codigos(estado), ['TRIBUTO_SIN_CORRESPONDENCIA_LOCAL'])
  assert.ok(estado.borradorIntegral.referencias.tributos.some((item) => item.tributoLogico === 'C_IMP_V'), 'no se infiere el mapping')
  estado = await reverificar(elegir(estado, 'C_IMP_V', 34))
  assert.deepEqual(codigos(estado), ['TRIBUTOS_PIE_NO_CONCILIAN'])
  assert.equal(estado.borradorIntegral.resultado.conciliacionEconomica.tributosPie.diferencia, '210.000000')
  // Corrige la misma decisión a información adicional y quita la selección que ya no corresponde.
  estado = cambiarTributoLocalBorrador(cambiarCorreccionConceptoBorrador(estado, CLAVE(5), { clasificacion: 'INFORMACION_ADICIONAL' }), 'C_IMP_V', {})
  const datosDraftAntes = JSON.stringify(estado.datosDraft)
  estado = await reverificar(estado)
  assert.equal(estado.borradorIntegral.resultado.estado, 'APLICABLE_INTEGRAL')
  assert.ok(sugerenciaIntegralVigente(estado, DOC), 'queda registrada como sugerencia aplicable')
  assert.equal(JSON.stringify(estado.datosDraft), datosDraftAntes, 'no se aplica automáticamente')
  assert.deepEqual([llamadas.ia, llamadas.reverificaciones, db.escrituras.length], [1, 3, 0])
  // Aplicar es la aceptación atómica existente.
  const aplicado = descartarBorradorIntegral(aceptarSugerenciaIntegral(estado, undefined, { documentoId: DOC }))
  const tributosPie = aplicado.datosDraft.resolucionesPieFactura.filter((item) => item.tipoResolucion === 'TRIBUTO_SES')
  assert.deepEqual(tributosPie.map((item) => item.tributoSesId), [31, 31, 32, 32, 33])
  assert.equal(aplicado.borradorIntegral, undefined)
})

test('catálogos de dos empresas: los IDs viajan tal como se eligieron y los ajenos se rechazan', async () => {
  const { estado: inicial, reverificar } = await crearEscenario({ catalogo: CATALOGO_B })
  const conB = ['C_TX_A', 'C_TX_B', 'C_TX_C'].reduce((actual, logico, indice) => elegir(actual, logico, 71 + indice), inicial)
  const listo = cambiarCorreccionConceptoBorrador(conB, CLAVE(5), { clasificacion: 'INFORMACION_ADICIONAL' })
  assert.deepEqual(construirPayloadReverificacionIntegral(listo).correccionesOperador.tributosLocales.map((item) => item.tributoSesId), [71, 72, 73])
  assert.equal((await reverificar(listo)).borradorIntegral.resultado.estado, 'APLICABLE_INTEGRAL')
  const conA = cambiarCorreccionConceptoBorrador(
    ['C_TX_A', 'C_TX_B', 'C_TX_C'].reduce((actual, logico, indice) => elegir(actual, logico, 31 + indice), inicial),
    CLAVE(5), { clasificacion: 'INFORMACION_ADICIONAL' },
  )
  await assert.rejects(reverificar(conA), (error) => error.status === 400)
})

test('descartar borra sólo el borrador; insumos cambiados lo vuelven obsoleto; un error no toca Review', async () => {
  const { estado } = await crearEscenario()
  const descartado = descartarBorradorIntegral(elegir(estado, 'C_TX_A', 31))
  assert.equal(descartado.borradorIntegral, undefined)
  assert.deepEqual(descartado.lineas, estado.lineas, 'el matching se conserva')
  assert.equal(JSON.stringify(descartado.datosDraft), JSON.stringify(estado.datosDraft))
  // Otro artículo asociado: la clave de insumos cambia.
  const otroArticulo = { ...estado, lineas: { ...estado.lineas, 1: { ...estado.lineas[1], seleccionado: { ...estado.lineas[1].seleccionado, articuloId: 302 } } } }
  assert.equal(borradorIntegralVigente(otroArticulo, DOC), false)
  assert.equal(invalidarBorradorIntegralObsoleto(otroArticulo, DOC).borradorIntegral, undefined)
  assert.equal(registrarResultadoReverificacion(otroArticulo, { estado: 'APLICABLE_INTEGRAL', aplicable: true }, 'x', DOC), otroArticulo)
  // Error de reverificación: conserva correcciones y Review.
  const conError = registrarErrorReverificacion(elegir(estado, 'C_TX_A', 31), 'falló la red')
  assert.equal(conError.borradorIntegral.error, 'falló la red')
  assert.equal(conError.borradorIntegral.correcciones.tributosLocales.length, 1)
  assert.equal(JSON.stringify(conError.datosDraft), JSON.stringify(estado.datosDraft))
})
