import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import {
  componerReglasEconomicas,
  confirmarPropuestaEconomica,
  leerCapasEconomicasDocumentales,
  leerReglasEconomicasDocumentales,
  prepararResolucionesEconomicasConMaestros,
} from '../../backend/src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import {
  aceptarSugerenciaContextual,
  advertenciasAplicadasVigentes,
  describirFormulaPrecio,
  aplicarEvaluacionEconomicaRevision,
  bonificacionRequierePaso,
  columnasCalculadoraPrecio,
  columnasEconomicasRevision,
  conceptosEconomicosPuedenAvanzar,
  construirContextoOperacionalEconomia,
  construirInterpretacionDescuentosEconomia,
  construirPayloadConfirmacion,
  crearConfiguracionPrecioFuncional,
  crearEstadoDuplicado,
  crearEstadoRevision,
  descartarInterpretacionDescuentosConfirmada,
  descartarSugerenciaContextual,
  interpretacionDescuentosConfirmadaNoVigente,
  MENSAJE_INTERPRETACION_DESCUENTOS_NO_VIGENTE,
  MENSAJE_REGLA_DESCUENTO_SIN_INTERPRETACION,
  reglaDescuentoAsociadoSinInterpretacion,
  DUPLICADO_ESTADOS,
  precioCostoPuedeAvanzar,
  registrarSugerenciaContextual,
  construirClaveInsumosSugerencia,
  hayDescuentosParaAnalizar,
  invalidarSugerenciaContextualObsoleta,
  puedeAnalizarDescuentosConIA,
  registrarSugerenciaContextualVigente,
  sugerenciaContextualVigente,
  verificarCoherenciaSugerenciaAplicable,
  renglonesAbsorbidosRevision,
} from '../src/components/documentos/revisionDocumentoComprasState.js'
import {
  ErrorLocalAnalisis,
  RESULTADOS_SOLICITUD,
  crearControladorSugerenciaContextual,
} from '../src/components/documentos/sugerenciaContextualFlujo.js'
import { resumirSugerencia } from '../src/components/documentos/sugerenciaContextualVista.js'
import {
  ENCABEZADO_DESCUENTO_ASOCIADO,
  aplicarVistaDerivadaDescuentos,
  crearGrupoDescuentos,
  evaluarInterpretacionDescuentos,
  reglaPrecioCostoCanonicaDescuentos,
} from '../src/utils/descuentosComercialesAbsorbidos.js'

const MAESTRO = {
  alicuota_iva: '21.00', imp_interno_monto: '0', imp_transf_comb: '0', imp_dioxido_carbono: '0',
  extra: { es_combustible: false },
}

const articulo = (numeroLinea, articuloId, cantidad, neto) => ({
  numeroLinea,
  tipoLinea: 'ARTICULO',
  extraido: {
    descripcion: `Artículo ${articuloId}`,
    cantidad,
    netoLinea: neto,
    ivaAlicuota: '21.00',
    valoresEconomicosObservados: [{ ordenColumna: 5, valorObservado: neto, valorDecimal: neto }],
  },
  resolucionArticulo: { estado: 'RESUELTO', articuloId, esCombustible: false },
  resolucionCantidad: {
    estado: 'CONFIRMADA',
    cantidadSesPropuesta: null,
    cantidadSesConfirmada: Number(cantidad).toFixed(6),
    origen: 'OPERADOR',
    motivo: null,
  },
})
const descuento = (numeroLinea, neto) => ({
  numeroLinea,
  tipoLinea: 'CONCEPTO',
  extraido: {
    descripcion: 'Descuento comercial',
    cantidad: null,
    netoLinea: neto,
    ivaAlicuota: '21.00',
    valoresEconomicosObservados: [{ ordenColumna: 5, valorObservado: neto, valorDecimal: neto }],
  },
  resolucionArticulo: { estado: 'NO_APLICA', articuloId: null },
})

const documento = () => ({
  schemaVersion: 'compras_documento_v2',
  encabezado: {},
  tipoDocumento: { estadoResolucion: 'RESUELTO', codigoSesResuelto: 'FacCmp_A' },
  proveedorResuelto: { estado: 'RESUELTO', proveedorId: 20 },
  estructuraColumnasEconomicas: [
    { ordenColumna: 5, encabezadoObservado: 'Precio Neto', semantica: 'NETO_LINEA' },
  ],
  lineas: [
    articulo(1, 1001, '6.000', '7376.34'), descuento(2, '-1069.56'),
    articulo(3, 1002, '36.000', '22916.16'), descuento(4, '-2979.00'),
  ],
})
const sugerencias = {
  tipo: { tipo: { id: 10, descripcion: 'Factura A', descripAbrev: 'FacCmp_A' } },
  proveedor: { proveedor: { id: 20, razonSocial: 'Proveedor' } },
  lineas: [],
}
const maestrosDe = (datos) => new Map(datos.lineas
  .filter((linea) => linea.tipoLinea === 'ARTICULO')
  .map((linea) => [linea.resolucionArticulo.articuloId, MAESTRO]))

// Sugerencia contextual de referencia: la interpretación y la regla las propone la IA, pero el
// costo lo calcula siempre el evaluador SES (aquí, con las funciones reales del backend).
const construirSugerencia = (datos) => {
  const interpretacionDescuentos = {
    version: 1,
    grupos: [
      crearGrupoDescuentos(datos, 1, [2], 'IA'),
      crearGrupoDescuentos(datos, 3, [4], 'IA'),
    ],
  }
  const vista = aplicarVistaDerivadaDescuentos(datos, interpretacionDescuentos)
  const { regla } = reglaPrecioCostoCanonicaDescuentos(vista)
  const propuestasEconomicas = prepararResolucionesEconomicasConMaestros({
    datos: { ...datos, interpretacionDescuentosConfirmada: interpretacionDescuentos },
    reglasEconomicas: { PRECIO_COSTO: regla },
    maestrosPorId: maestrosDe(datos),
    tiposIva: [],
  })
  return { interpretacionDescuentos, reglaPrecioCosto: regla, propuestasEconomicas }
}

const crearEstado = () => crearEstadoRevision({ datos: documento(), sugerencias })
const aceptar = (estado, sugerencia) => aceptarSugerenciaContextual(
  registrarSugerenciaContextual(estado, sugerencia),
)

test('registrar o descartar la sugerencia no toca el documento, las reglas ni las propuestas', () => {
  const estado = crearEstado()
  const sugerencia = construirSugerencia(estado.datosDraft)
  const original = structuredClone(estado)

  const conSugerencia = registrarSugerenciaContextual(estado, sugerencia)
  assert.deepEqual(estado, original)
  assert.equal(Object.hasOwn(conSugerencia.datosDraft, 'interpretacionDescuentosConfirmada'), false)
  assert.deepEqual(conSugerencia.reglasEconomicasTransitorias, estado.reglasEconomicasTransitorias)
  assert.deepEqual(conSugerencia.propuestasEconomicas, estado.propuestasEconomicas)
  assert.equal(construirInterpretacionDescuentosEconomia(conSugerencia), null)
  assert.equal(renglonesAbsorbidosRevision(conSugerencia.datosDraft).size, 0)

  assert.deepEqual(descartarSugerenciaContextual(conSugerencia), original)
})

test('la aceptación aplica atómicamente relación, regla y propuestas calculadas por SES', () => {
  const estado = crearEstado()
  const sugerencia = construirSugerencia(estado.datosDraft)
  const original = structuredClone(estado)
  const aceptado = aceptarSugerenciaContextual(
    registrarSugerenciaContextual(estado, sugerencia),
    sugerencia,
  )

  assert.deepEqual(estado, original)
  assert.deepEqual(aceptado.datosDraft.interpretacionDescuentosConfirmada, sugerencia.interpretacionDescuentos)
  assert.deepEqual(aceptado.reglasEconomicasTransitorias.PRECIO_COSTO, sugerencia.reglaPrecioCosto)
  assert.deepEqual(aceptado.reglasEconomicas.PRECIO_COSTO, sugerencia.reglaPrecioCosto)
  assert.deepEqual(aceptado.propuestasEconomicas, sugerencia.propuestasEconomicas)
  assert.equal(aceptado.conciliacionEconomica, null)
  assert.equal(Object.hasOwn(aceptado, 'sugerenciaContextual'), false)
  assert.deepEqual(aceptado.datosDraft.lineas.map((l) => l.numeroLinea), [1, 2, 3, 4])
  const precio = aceptado.propuestasEconomicas[0].resolucionEconomica.precioCosto
  assert.equal(precio.valorUnitarioSesPropuesto, '1051.130000')
  assert.equal(precio.origen, 'REGLA_PROVEEDOR')
  const ajuste = aceptado.propuestasEconomicas[0].resolucionEconomica.ajustePrecisionNeto
  assert.equal(ajuste.netoDocumental, '6306.780000')
  assert.equal(ajuste.valorPropuesto, '0.000000')
  assert.deepEqual(construirInterpretacionDescuentosEconomia(aceptado), sugerencia.interpretacionDescuentos)
})

test('la vista derivada nunca se persiste en el borrador', () => {
  const estado = crearEstado()
  const sugerencia = construirSugerencia(estado.datosDraft)
  const aceptado = aceptar(estado, sugerencia)
  const texto = JSON.stringify(aceptado.datosDraft)
  assert.doesNotMatch(texto, new RegExp(ENCABEZADO_DESCUENTO_ASOCIADO))
  assert.doesNotMatch(texto, /6306\.78/)
  assert.deepEqual(
    aceptado.datosDraft.lineas.map((linea) => linea.extraido.netoLinea),
    estado.datosDraft.lineas.map((linea) => linea.extraido.netoLinea),
  )
  assert.deepEqual(
    aceptado.datosDraft.estructuraColumnasEconomicas,
    estado.datosDraft.estructuraColumnasEconomicas,
  )
})

test('la aceptación es todo o nada: cualquier inconsistencia lanza y deja el estado intacto', () => {
  const estado = crearEstado()
  const sugerencia = construirSugerencia(estado.datosDraft)
  const snapshot = structuredClone(estado)
  const obsoleta = structuredClone(sugerencia.interpretacionDescuentos)
  obsoleta.grupos[0].huella = 'otra'
  const parcial = structuredClone(sugerencia.interpretacionDescuentos)
  parcial.grupos[1].renglonesAbsorbidos = [{ numeroLinea: 1, rol: 'DESCUENTO_COMERCIAL' }]
  const reglaCorta = {
    ...sugerencia.reglaPrecioCosto,
    tokens: sugerencia.reglaPrecioCosto.tokens.slice(0, 1),
  }
  const rechazos = {
    'regla distinta de la canónica': { ...sugerencia, reglaPrecioCosto: reglaCorta },
    'sin regla': { ...sugerencia, reglaPrecioCosto: null },
    'interpretación obsoleta': { ...sugerencia, interpretacionDescuentos: obsoleta },
    'asociación parcial inválida': { ...sugerencia, interpretacionDescuentos: parcial },
    'propuesta evaluada sin la relación': {
      ...sugerencia,
      propuestasEconomicas: [...sugerencia.propuestasEconomicas, { numeroLinea: 2, estado: 'AMBIGUA' }],
    },
    'propuestas ausentes': { ...sugerencia, propuestasEconomicas: undefined },
    'interpretación vacía': { ...sugerencia, interpretacionDescuentos: { version: 1, grupos: [] } },
  }
  for (const [nombre, entrada] of Object.entries(rechazos)) {
    const registrado = registrarSugerenciaContextual(estado, entrada)
    const antes = structuredClone(registrado)
    assert.throws(() => aceptarSugerenciaContextual(registrado), Error, nombre)
    assert.deepEqual(registrado, antes, nombre)
  }
  assert.deepEqual(estado, snapshot)
  const v1 = registrarSugerenciaContextual(
    { ...estado, datosDraft: { ...estado.datosDraft, schemaVersion: 'compras_documento_v1' } },
    sugerencia,
  )
  assert.throws(() => aceptarSugerenciaContextual(v1))
})

test('la aceptación exige una sugerencia registrada y aplica exactamente ese snapshot', () => {
  const estado = crearEstado()
  const sugerencia = construirSugerencia(estado.datosDraft)
  const snapshot = structuredClone(estado)

  // Sin sugerencia registrada: rechazo, aunque se pase una sugerencia externa válida.
  assert.throws(() => aceptarSugerenciaContextual(estado), /No hay una sugerencia registrada/)
  assert.throws(
    () => aceptarSugerenciaContextual(estado, sugerencia),
    /No hay una sugerencia registrada/,
  )
  assert.deepEqual(estado, snapshot)

  // Una sugerencia externa que difiere de la registrada (aunque sea válida) se rechaza.
  const registrado = registrarSugerenciaContextual(estado, sugerencia)
  const otra = structuredClone(sugerencia)
  otra.interpretacionDescuentos.grupos[0].origen = 'OPERADOR'
  assert.throws(
    () => aceptarSugerenciaContextual(registrado, otra),
    /no coincide con la sugerencia registrada/,
  )
  const conPropuestaAlterada = structuredClone(sugerencia)
  conPropuestaAlterada.propuestasEconomicas[0].resolucionEconomica.precioCosto
    .valorUnitarioSesPropuesto = '1.000000'
  assert.throws(() => aceptarSugerenciaContextual(registrado, conPropuestaAlterada))

  // Una externa idéntica se acepta y se aplica el snapshot registrado.
  const aceptado = aceptarSugerenciaContextual(registrado, structuredClone(sugerencia))
  assert.deepEqual(aceptado.propuestasEconomicas, sugerencia.propuestasEconomicas)
  assert.equal(Object.hasOwn(aceptado, 'sugerenciaContextual'), false)

  // Sin argumento externo se aplica exactamente lo registrado.
  const sinArgumento = aceptarSugerenciaContextual(registrado)
  assert.deepEqual(sinArgumento, aceptado)

  // Registrar otra sugerencia reemplaza el snapshot: no se mezcla con la anterior.
  const segunda = structuredClone(sugerencia)
  segunda.interpretacionDescuentos.grupos = [segunda.interpretacionDescuentos.grupos[0]]
  assert.throws(() => aceptarSugerenciaContextual(registrarSugerenciaContextual(registrado, segunda), sugerencia))
})

test('después de aceptar, los renglones absorbidos no son obligaciones y el paso de precio avanza', () => {
  const estado = crearEstado()
  assert.equal(conceptosEconomicosPuedenAvanzar(estado), false)
  const sugerencia = construirSugerencia(estado.datosDraft)
  const aceptado = aceptar(estado, sugerencia)
  assert.deepEqual([...renglonesAbsorbidosRevision(aceptado.datosDraft)].sort(), [2, 4])
  assert.equal(conceptosEconomicosPuedenAvanzar(aceptado), true)
  assert.equal(precioCostoPuedeAvanzar(aceptado), true)
  // Una relación que deja de ser vigente vuelve a exigir la resolución de sus renglones.
  const editado = structuredClone(aceptado)
  editado.datosDraft.lineas[1].extraido.netoLinea = '-1000.00'
  assert.equal(conceptosEconomicosPuedenAvanzar(editado), false)
  // La decisión confirmada no se filtra ni se modifica: el backend recibe ambos grupos.
  assert.equal(construirInterpretacionDescuentosEconomia(editado).grupos.length, 2)
  assert.equal(interpretacionDescuentosConfirmadaNoVigente(editado.datosDraft), true)
  assert.equal(interpretacionDescuentosConfirmadaNoVigente(aceptado.datosDraft), false)
})

test('el paso de Precio de costo recibe la columna sintética y la regla se muestra como Forma simple', () => {
  const estado = crearEstado()
  const sugerencia = construirSugerencia(estado.datosDraft)
  const aceptado = aceptar(estado, sugerencia)
  const vista = aplicarVistaDerivadaDescuentos(aceptado.datosDraft)
  const encabezados = columnasEconomicasRevision(vista.datos).map((columna) => columna.encabezado)
  assert.deepEqual(encabezados, ['Precio Neto', ENCABEZADO_DESCUENTO_ASOCIADO])
  assert.ok(columnasCalculadoraPrecio(vista.datos).some(
    (columna) => columna.encabezado === ENCABEZADO_DESCUENTO_ASOCIADO,
  ))
  assert.equal(bonificacionRequierePaso({ datosDraft: vista.datos }), true)
  const configuracion = crearConfiguracionPrecioFuncional(aceptado.reglasEconomicas.PRECIO_COSTO)
  assert.equal(configuracion.reconocida, true)
  assert.equal(configuracion.tipoDescuento, 'IMPORTE')
  // El documento original no ofrece la columna sintética.
  assert.equal(columnasEconomicasRevision(aceptado.datosDraft).length, 1)
})

test('el payload final contiene relación y regla, y los importes provienen de las propuestas de SES', () => {
  const estado = crearEstado()
  const sugerencia = construirSugerencia(estado.datosDraft)
  const aceptado = aceptar(estado, sugerencia)
  aceptado.tipo.confirmado = true
  aceptado.proveedor.confirmado = true
  for (const numeroLinea of [1, 3]) {
    aceptado.lineas[numeroLinea].seleccionado = {
      articuloId: 1000 + numeroLinea, descripcion: `Artículo ${numeroLinea}`,
    }
    aceptado.lineas[numeroLinea].confirmado = true
    aceptado.lineas[numeroLinea].origenSeleccion = 'BUSQUEDA_MANUAL'
    aceptado.lineas[numeroLinea].maestroArticuloProveedor.esCombustible = false
    Object.assign(aceptado.lineas[numeroLinea].maestroArticuloProveedor, { relacionExiste: true, packCompra: '1.000000' })
  }
  const duplicado = crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO)
  const payload = construirPayloadConfirmacion({
    documento: { updatedAt: '2026-10-08T10:00:00.000Z' },
    estado: aceptado,
    duplicado,
  })
  assert.deepEqual(payload.datos.interpretacionDescuentosConfirmada, sugerencia.interpretacionDescuentos)
  assert.deepEqual(payload.reglasEconomicasTransitorias, { PRECIO_COSTO: sugerencia.reglaPrecioCosto })
  assert.deepEqual(payload.conceptosEconomicosConfirmados, [])
  assert.equal(payload.datos.lineas.length, 4)
  assert.equal(payload.articulosConfirmados.length, 2)
  const precios = payload.articulosConfirmados.map(
    (item) => item.resolucionEconomica.precioCosto.valorUnitarioSesConfirmado,
  )
  assert.deepEqual(precios, ['1051.130000', '553.810000'])
  assert.ok(payload.articulosConfirmados.every(
    (item) => item.resolucionEconomica.ajustePrecisionNeto.valorConfirmado === '0.000000',
  ))
  // La regla (override documental) referencia la columna sintética; el documento no la contiene.
  assert.doesNotMatch(JSON.stringify(payload.datos), new RegExp(ENCABEZADO_DESCUENTO_ASOCIADO))
  assert.doesNotMatch(JSON.stringify(payload.articulosConfirmados), new RegExp(ENCABEZADO_DESCUENTO_ASOCIADO))

  // Si la relación quedó obsoleta, el payload se bloquea con un mensaje específico.
  const obsoleto = structuredClone(aceptado)
  obsoleto.datosDraft.lineas[1].extraido.netoLinea = '-1000.00'
  assert.throws(() => construirPayloadConfirmacion({
    documento: { updatedAt: '2026-10-08T10:00:00.000Z' },
    estado: obsoleto,
    duplicado,
  }), { message: MENSAJE_INTERPRETACION_DESCUENTOS_NO_VIGENTE })
})

test('aplicar una evaluación económica posterior conserva la relación confirmada', () => {
  const estado = crearEstado()
  const sugerencia = construirSugerencia(estado.datosDraft)
  const aceptado = aceptar(estado, sugerencia)
  const reevaluado = aplicarEvaluacionEconomicaRevision(aceptado, {
    reglasEconomicasTransitorias: aceptado.reglasEconomicasTransitorias,
    propuestasEconomicas: aceptado.propuestasEconomicas,
  })
  assert.deepEqual(reevaluado.datosDraft.interpretacionDescuentosConfirmada, sugerencia.interpretacionDescuentos)
})

const prepararParaPayload = (estado) => {
  estado.tipo.confirmado = true
  estado.proveedor.confirmado = true
  for (const numeroLinea of [1, 3]) {
    estado.lineas[numeroLinea].seleccionado = {
      articuloId: 1000 + numeroLinea, descripcion: `Artículo ${numeroLinea}`,
    }
    estado.lineas[numeroLinea].confirmado = true
    estado.lineas[numeroLinea].origenSeleccion = 'BUSQUEDA_MANUAL'
    estado.lineas[numeroLinea].maestroArticuloProveedor.esCombustible = false
    Object.assign(estado.lineas[numeroLinea].maestroArticuloProveedor, { relacionExiste: true, packCompra: '1.000000' })
  }
  return estado
}
const construirPayload = (estado) => construirPayloadConfirmacion({
  documento: { updatedAt: '2026-10-08T10:00:00.000Z' },
  estado,
  duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
})

test('con dos grupos y uno obsoleto el payload se rechaza y no conserva en silencio el grupo válido', () => {
  const estado = crearEstado()
  const sugerencia = construirSugerencia(estado.datosDraft)
  const aceptado = prepararParaPayload(aceptar(estado, sugerencia))
  assert.doesNotThrow(() => construirPayload(aceptado))

  // El segundo grupo queda obsoleto (cambió el descuento asociado); el primero sigue vigente.
  aceptado.datosDraft.lineas[3].extraido.netoLinea = '-3000.00'
  const antes = structuredClone(aceptado)
  assert.equal(interpretacionDescuentosConfirmadaNoVigente(aceptado.datosDraft), true)
  assert.throws(() => construirPayload(aceptado), { message: MENSAJE_INTERPRETACION_DESCUENTOS_NO_VIGENTE })
  // La decisión confirmada no se modifica ni se filtra: sigue completa en el borrador y se envía
  // íntegra a las evaluaciones, donde el backend aplica su validación autoritativa.
  assert.deepEqual(aceptado, antes)
  assert.deepEqual(
    construirInterpretacionDescuentosEconomia(aceptado).grupos,
    sugerencia.interpretacionDescuentos.grupos,
  )

  // Hasta que el operador descarte la interpretación confirmada, el bloqueo persiste.
  const descartada = descartarInterpretacionDescuentosConfirmada(aceptado)
  assert.equal(Object.hasOwn(descartada.datosDraft, 'interpretacionDescuentosConfirmada'), false)
  assert.equal(Object.hasOwn(descartada.reglasEconomicasTransitorias, 'PRECIO_COSTO'), false)
  assert.equal(Object.hasOwn(descartada.reglasEconomicas, 'PRECIO_COSTO'), false)
  assert.deepEqual(descartada.propuestasEconomicas, [])
  assert.equal(interpretacionDescuentosConfirmadaNoVigente(descartada.datosDraft), false)
  assert.ok(descartada.datosDraft.lineas.filter((l) => l.tipoLinea === 'ARTICULO')
    .every((linea) => !Object.hasOwn(linea, 'resolucionEconomica')))
})

test('reabrir y reevaluar una relación y una regla ya persistidas conserva el mismo costo', () => {
  const estado = crearEstado()
  const sugerencia = construirSugerencia(estado.datosDraft)
  const aceptado = prepararParaPayload(aceptar(estado, sugerencia))
  const payload = construirPayload(aceptado)

  // Documento tal como lo persiste el backend: relación + regla documental + resoluciones.
  const persistido = structuredClone(payload.datos)
  persistido.interpretacionEconomicaConfirmada = {
    version: 2, reglas: structuredClone(payload.reglasEconomicasTransitorias),
  }
  for (const confirmacion of payload.articulosConfirmados) {
    const linea = persistido.lineas.find((actual) => actual.numeroLinea === confirmacion.numeroLinea)
    linea.resolucionEconomica = structuredClone(confirmacion.resolucionEconomica)
  }
  // No se persiste la columna, las celdas ni los netos derivados; sólo la regla la referencia.
  assert.deepEqual(persistido.estructuraColumnasEconomicas, documento().estructuraColumnasEconomicas)
  assert.deepEqual(
    persistido.lineas.map((linea) => linea.extraido.valoresEconomicosObservados),
    documento().lineas.map((linea) => linea.extraido.valoresEconomicosObservados),
  )
  assert.doesNotMatch(JSON.stringify(persistido.lineas), new RegExp(ENCABEZADO_DESCUENTO_ASOCIADO))
  assert.match(JSON.stringify(persistido.interpretacionEconomicaConfirmada), new RegExp(ENCABEZADO_DESCUENTO_ASOCIADO))

  // Reevaluación autoritativa del backend sobre el documento persistido.
  const reglas = leerReglasEconomicasDocumentales(persistido, 20)
  assert.deepEqual(reglas.PRECIO_COSTO, sugerencia.reglaPrecioCosto)
  const propuestas = prepararResolucionesEconomicasConMaestros({
    datos: persistido, reglasEconomicas: reglas, maestrosPorId: maestrosDe(persistido), tiposIva: [],
  })
  assert.deepEqual(propuestas.map((p) => p.numeroLinea), [1, 3])
  assert.deepEqual(
    propuestas.map((p) => p.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto),
    ['1051.130000', '553.810000'],
  )
  // La confirmación persistida sigue siendo compatible con la propuesta recalculada.
  for (const propuesta of propuestas) {
    const linea = persistido.lineas.find((actual) => actual.numeroLinea === propuesta.numeroLinea)
    assert.notEqual(
      confirmarPropuestaEconomica({ propuesta, confirmacion: linea.resolucionEconomica }),
      null,
    )
  }

  // Reapertura en Review: el estado reconstruido reconoce la relación, la regla y avanza.
  const reabierto = crearEstadoRevision({
    datos: persistido,
    sugerencias,
    reglasEconomicas: reglas,
    propuestasEconomicas: propuestas,
  })
  assert.deepEqual([...renglonesAbsorbidosRevision(reabierto.datosDraft)].sort(), [2, 4])
  assert.equal(interpretacionDescuentosConfirmadaNoVigente(reabierto.datosDraft), false)
  assert.equal(conceptosEconomicosPuedenAvanzar(reabierto), true)
  assert.equal(crearConfiguracionPrecioFuncional(reabierto.reglasEconomicas.PRECIO_COSTO).reconocida, true)
  assert.deepEqual(
    construirInterpretacionDescuentosEconomia(reabierto),
    sugerencia.interpretacionDescuentos,
  )
})

// ── Descarte tras reabrir: el estado se construye con las cuatro capas de la aplicación real ──
const REGLA_NETO_PLANA = {
  version: 1,
  tipo: 'EXPRESION',
  tokens: [{ tipo: 'COLUMNA', encabezado: 'Precio Neto', magnitudValor: 'TOTAL_LINEA' }],
}

const reabrirComoLaAplicacion = ({ reglasProveedor = {} } = {}) => {
  const estado = crearEstado()
  const sugerencia = construirSugerencia(estado.datosDraft)
  const aceptado = prepararParaPayload(aceptar(estado, sugerencia))
  const payload = construirPayload(aceptado)

  // Documento tal como lo persiste el backend: relación, regla documental y resoluciones.
  const persistido = structuredClone(payload.datos)
  persistido.interpretacionEconomicaConfirmada = {
    version: 2, reglas: structuredClone(payload.reglasEconomicasTransitorias),
  }
  for (const confirmacion of payload.articulosConfirmados) {
    persistido.lineas.find((linea) => linea.numeroLinea === confirmacion.numeroLinea)
      .resolucionEconomica = structuredClone(confirmacion.resolucionEconomica)
  }
  const documentales = leerReglasEconomicasDocumentales(persistido, 20)
  const efectivas = { ...reglasProveedor, ...documentales }
  const propuestas = prepararResolucionesEconomicasConMaestros({
    datos: persistido,
    reglasEconomicas: efectivas,
    maestrosPorId: maestrosDe(persistido),
    tiposIva: [],
  })
  const reabierto = crearEstadoRevision({
    datos: persistido,
    sugerencias,
    reglasEconomicasProveedor: reglasProveedor,
    reglasEconomicasHistoricas: {},
    reglasEconomicasDocumentales: documentales,
    propuestasEconomicas: propuestas,
  })
  return { persistido, reabierto, sugerencia }
}

const apareceDescuentoAsociado = (valor) => JSON.stringify(valor ?? null)
  .includes(ENCABEZADO_DESCUENTO_ASOCIADO)

// Los renglones de descuento dejan de ser obligaciones (el operador los resolvió por otra vía).
const resolverRenglonesDeDescuento = (estado) => {
  const copia = structuredClone(estado)
  for (const numeroLinea of [2, 4]) {
    const linea = copia.datosDraft.lineas.find((actual) => actual.numeroLinea === numeroLinea)
    linea.extraido.cantidad = '1.000'
    linea.extraido.netoLinea = '0.00'
  }
  return copia
}

// Persistencia simulada con las funciones reales del backend: capa documental heredada del
// documento + overrides transitorios del payload.
const reglasQueSePersistirian = (persistido, transitorias) => componerReglasEconomicas(
  leerCapasEconomicasDocumentales(persistido, 20).reglasDocumento,
  transitorias,
)

test('al reabrir, la regla sintética está en la capa documental y la reapertura real la reconoce', () => {
  const { reabierto } = reabrirComoLaAplicacion()
  assert.equal(apareceDescuentoAsociado(reabierto.reglasEconomicasDocumentales.PRECIO_COSTO), true)
  assert.equal(apareceDescuentoAsociado(reabierto.reglasEconomicas.PRECIO_COSTO), true)
  assert.deepEqual(reabierto.reglasEconomicasTransitorias, {})
  assert.equal(conceptosEconomicosPuedenAvanzar(reabierto), true)
})

test('descartar tras reabrir sin regla subyacente deja el paso de precio bloqueado y sin regla sintética', () => {
  const { persistido, reabierto } = reabrirComoLaAplicacion()
  const descartado = descartarInterpretacionDescuentosConfirmada(reabierto)

  assert.equal(Object.hasOwn(descartado.datosDraft, 'interpretacionDescuentosConfirmada'), false)
  for (const capa of [
    descartado.reglasEconomicas, descartado.reglasEconomicasDocumentales,
    descartado.reglasEconomicasTransitorias, descartado.reglasEconomicasHistoricas,
    descartado.reglasEconomicasProveedor, descartado.datosDraft.interpretacionEconomicaConfirmada,
  ]) {
    assert.equal(apareceDescuentoAsociado(capa), false)
  }
  assert.equal(Object.hasOwn(descartado.reglasEconomicas, 'PRECIO_COSTO'), false)
  assert.equal(Object.hasOwn(descartado.reglasEconomicasTransitorias, 'PRECIO_COSTO'), false)
  assert.deepEqual(descartado.propuestasEconomicas, [])
  assert.equal(precioCostoPuedeAvanzar(descartado), false)
  assert.throws(() => construirPayload(prepararParaPayload(structuredClone(descartado))))
  // La capa heredada del documento reaparecería al confirmar si no hubiera override: por eso el
  // backend también la rechaza (ver la prueba del servicio de confirmación).
  assert.equal(apareceDescuentoAsociado(reglasQueSePersistirian(persistido, {})), true)

  // Con una nueva regla elegida por el operador, el override reemplaza a la documental.
  const resuelto = resolverRenglonesDeDescuento(descartado)
  const propuestas = prepararResolucionesEconomicasConMaestros({
    datos: resuelto.datosDraft,
    reglasEconomicas: { PRECIO_COSTO: REGLA_NETO_PLANA },
    maestrosPorId: maestrosDe(resuelto.datosDraft),
    tiposIva: [],
  })
  const conNuevaRegla = prepararParaPayload(aplicarEvaluacionEconomicaRevision(resuelto, {
    reglasEconomicasTransitorias: { PRECIO_COSTO: REGLA_NETO_PLANA },
    propuestasEconomicas: propuestas,
  }))
  const payload = construirPayload(conNuevaRegla)
  assert.deepEqual(payload.reglasEconomicasTransitorias, { PRECIO_COSTO: REGLA_NETO_PLANA })
  assert.equal(Object.hasOwn(payload.datos, 'interpretacionDescuentosConfirmada'), false)
  assert.equal(apareceDescuentoAsociado(payload), false)
  const persistidas = reglasQueSePersistirian(persistido, payload.reglasEconomicasTransitorias)
  assert.deepEqual(persistidas.PRECIO_COSTO, REGLA_NETO_PLANA)
  assert.equal(apareceDescuentoAsociado(persistidas), false)
})

test('descartar tras reabrir con regla de proveedor la materializa explícitamente en lugar de la documental', () => {
  const { persistido, reabierto } = reabrirComoLaAplicacion({
    reglasProveedor: { PRECIO_COSTO: REGLA_NETO_PLANA },
  })
  assert.equal(apareceDescuentoAsociado(reabierto.reglasEconomicas.PRECIO_COSTO), true)

  const descartado = descartarInterpretacionDescuentosConfirmada(reabierto)
  assert.deepEqual(descartado.reglasEconomicasTransitorias, { PRECIO_COSTO: REGLA_NETO_PLANA })
  assert.deepEqual(descartado.reglasEconomicas.PRECIO_COSTO, REGLA_NETO_PLANA)
  assert.deepEqual(descartado.reglasEconomicasProveedor, { PRECIO_COSTO: REGLA_NETO_PLANA })
  assert.equal(Object.hasOwn(descartado.reglasEconomicasDocumentales, 'PRECIO_COSTO'), false)
  assert.equal(Object.hasOwn(descartado.datosDraft, 'interpretacionDescuentosConfirmada'), false)
  assert.deepEqual(descartado.propuestasEconomicas, [])
  // Hasta reevaluar con la regla efectiva el paso sigue sin poder avanzar.
  assert.equal(precioCostoPuedeAvanzar(descartado), false)

  const resuelto = resolverRenglonesDeDescuento(descartado)
  const propuestas = prepararResolucionesEconomicasConMaestros({
    datos: resuelto.datosDraft,
    reglasEconomicas: resuelto.reglasEconomicas,
    maestrosPorId: maestrosDe(resuelto.datosDraft),
    tiposIva: [],
  })
  const reevaluado = prepararParaPayload(aplicarEvaluacionEconomicaRevision(resuelto, {
    reglasEconomicasTransitorias: resuelto.reglasEconomicasTransitorias,
    propuestasEconomicas: propuestas,
  }))
  const payload = construirPayload(reevaluado)
  assert.deepEqual(payload.reglasEconomicasTransitorias, { PRECIO_COSTO: REGLA_NETO_PLANA })
  assert.equal(apareceDescuentoAsociado(payload), false)
  assert.equal(
    payload.articulosConfirmados[0].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado,
    '1229.390000',
  )
  const persistidas = reglasQueSePersistirian(persistido, payload.reglasEconomicasTransitorias)
  assert.deepEqual(persistidas.PRECIO_COSTO, REGLA_NETO_PLANA)
  assert.equal(apareceDescuentoAsociado(persistidas), false)
})

test('una regla que referencia el descuento asociado sin relación vigente bloquea el payload', () => {
  const { reabierto } = reabrirComoLaAplicacion()
  const sinRelacion = structuredClone(reabierto)
  delete sinRelacion.datosDraft.interpretacionDescuentosConfirmada
  assert.equal(reglaDescuentoAsociadoSinInterpretacion(sinRelacion), true)
  assert.equal(reglaDescuentoAsociadoSinInterpretacion(reabierto), false)
  assert.throws(
    () => construirPayload(prepararParaPayload(resolverRenglonesDeDescuento(sinRelacion))),
    { message: MENSAJE_REGLA_DESCUENTO_SIN_INTERPRETACION },
  )
})

// ── Etapa 4: asistencia contextual en la pantalla (disponibilidad, registro y vigencia) ───────

const DOCUMENTO_ID = 'doc-1'
const estadoListo = () => {
  const estado = prepararParaPayload(crearEstado())
  estado.datosDraft.verificacionDocumental = { confirmada: true }
  return estado
}
// Respuesta aplicable coherente: los grupos visibles salen de la misma evaluación determinística.
const respuestaAplicable = (estado) => {
  const sugerencia = construirSugerencia(estado.datosDraft)
  const evaluacion = evaluarInterpretacionDescuentos(estado.datosDraft, sugerencia.interpretacionDescuentos)
  return {
    ...sugerencia,
    estado: 'APLICABLE',
    aplicable: true,
    interpretacionIA: null,
    verificacion: {
      grupos: evaluacion.grupos.map((grupo, indice) => ({
        idPropuesto: `L${indice + 1}`,
        articuloNumeroLinea: grupo.articuloNumeroLinea,
        renglonesAbsorbidos: grupo.absorbidos,
        valido: grupo.valido,
        motivos: [],
        netoDerivado: grupo.netoDerivado,
      })),
      cobertura: null,
      descuentosSinAsociar: [],
    },
    bloqueos: [],
    advertencias: [],
  }
}
const sinSugerencia = (estado) => {
  const copia = { ...estado }
  delete copia.sugerenciaContextual
  return copia
}

test('el análisis se ofrece según contratos documentales y estado, nunca según el proveedor', () => {
  const estado = estadoListo()
  assert.equal(hayDescuentosParaAnalizar(estado), true)
  assert.equal(puedeAnalizarDescuentosConIA(estado), true)

  const cambiado = structuredClone(estado)
  cambiado.proveedor.seleccionado = { id: 99, razonSocial: 'Cualquier otra razón social', cuit: '20111111112' }
  assert.equal(puedeAnalizarDescuentosConIA(cambiado), true)

  const sinVerificar = structuredClone(estado)
  sinVerificar.datosDraft.verificacionDocumental = { confirmada: false }
  assert.equal(hayDescuentosParaAnalizar(sinVerificar), false)

  const sinNegativos = structuredClone(estado)
  sinNegativos.datosDraft.lineas = sinNegativos.datosDraft.lineas.filter((l) => l.tipoLinea === 'ARTICULO')
  assert.equal(hayDescuentosParaAnalizar(sinNegativos), false)

  const sinProveedor = structuredClone(estado)
  sinProveedor.proveedor.seleccionado = null
  assert.equal(puedeAnalizarDescuentosConIA(sinProveedor), false)

  const sinCantidades = structuredClone(estado)
  delete sinCantidades.lineas[1].seleccionado
  assert.equal(hayDescuentosParaAnalizar(sinCantidades), true)
  assert.equal(puedeAnalizarDescuentosConIA(sinCantidades), false)

  const v1 = structuredClone(estado)
  v1.datosDraft.schemaVersion = 'compras_documento_v1'
  assert.equal(hayDescuentosParaAnalizar(v1), false)
})

test('una respuesta aplicable se registra sin aplicarla: documento, reglas y propuestas no cambian', () => {
  const estado = estadoListo()
  const original = structuredClone(estado)
  const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
  const registrado = registrarSugerenciaContextualVigente(estado, respuestaAplicable(estado), clave, DOCUMENTO_ID)

  assert.deepEqual(estado, original)
  assert.equal(registrado.sugerenciaContextual.claveInsumos, clave)
  assert.deepEqual(sinSugerencia(registrado), original)
  assert.equal(Object.hasOwn(registrado.datosDraft, 'interpretacionDescuentosConfirmada'), false)
  assert.equal(construirInterpretacionDescuentosEconomia(registrado), null)
  assert.equal(conceptosEconomicosPuedenAvanzar(registrado), false)
  assert.equal(precioCostoPuedeAvanzar(registrado), false)
  assert.equal(sugerenciaContextualVigente(registrado, DOCUMENTO_ID), true)
  assert.equal(sugerenciaContextualVigente(registrado, 'otro-documento'), false)
})

test('las respuestas PARCIAL y NO_APLICABLE o con insumos distintos no se registran', () => {
  const estado = estadoListo()
  const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
  for (const estadoRespuesta of ['PARCIAL', 'NO_APLICABLE']) {
    const respuesta = { ...respuestaAplicable(estado), estado: estadoRespuesta, aplicable: false }
    assert.equal(registrarSugerenciaContextualVigente(estado, respuesta, clave, DOCUMENTO_ID), estado)
  }
  assert.equal(
    registrarSugerenciaContextualVigente(estado, respuestaAplicable(estado), 'clave-vieja', DOCUMENTO_ID),
    estado,
  )
})

test('aplicar usa la sugerencia registrada y actualiza relación, regla y propuestas a la vez', () => {
  const estado = estadoListo()
  const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
  const respuesta = respuestaAplicable(estado)
  const registrado = registrarSugerenciaContextualVigente(estado, respuesta, clave, DOCUMENTO_ID)
  assert.equal(sugerenciaContextualVigente(registrado, DOCUMENTO_ID), true)

  const aplicado = aceptarSugerenciaContextual(registrado)
  assert.deepEqual(aplicado.datosDraft.interpretacionDescuentosConfirmada, respuesta.interpretacionDescuentos)
  assert.deepEqual(aplicado.reglasEconomicasTransitorias.PRECIO_COSTO, respuesta.reglaPrecioCosto)
  assert.deepEqual(aplicado.propuestasEconomicas, respuesta.propuestasEconomicas)
  assert.equal(aplicado.conciliacionEconomica, null)
  assert.equal(Object.hasOwn(aplicado, 'sugerenciaContextual'), false)
  assert.equal(conceptosEconomicosPuedenAvanzar(aplicado), true)
  // Si falla, el estado anterior queda intacto.
  const dañada = structuredClone(registrado)
  dañada.sugerenciaContextual.reglaPrecioCosto = null
  const antes = structuredClone(dañada)
  assert.throws(() => aceptarSugerenciaContextual(dañada))
  assert.deepEqual(dañada, antes)
})

test('descartar deja la economía exactamente como estaba antes de la solicitud', () => {
  const estado = estadoListo()
  const original = structuredClone(estado)
  const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
  const registrado = registrarSugerenciaContextualVigente(estado, respuestaAplicable(estado), clave, DOCUMENTO_ID)
  assert.deepEqual(descartarSugerenciaContextual(registrado), original)
})

test('cambiar proveedor, cantidades, reglas, datos, columnas o documento invalida la sugerencia pendiente', () => {
  const estado = estadoListo()
  const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
  const registrado = registrarSugerenciaContextualVigente(estado, respuestaAplicable(estado), clave, DOCUMENTO_ID)
  assert.equal(construirContextoOperacionalEconomia(registrado).articulos.length, 2)

  const cambios = {
    proveedor: (e) => { e.proveedor.seleccionado = { ...e.proveedor.seleccionado, id: 77 } },
    'cantidad SES': (e) => {
      e.lineas[1].resolucionCantidad = {
        ...e.lineas[1].resolucionCantidad, cantidadSesConfirmada: '7.000000',
      }
    },
    'regla transitoria': (e) => { e.reglasEconomicasTransitorias = { IMP_INTERNO: { version: 1 } } },
    'dato documental': (e) => { e.datosDraft.lineas[1].extraido.netoLinea = '-1000.00' },
    'columnas del detalle': (e) => {
      e.datosDraft.estructuraColumnasEconomicas = [
        { ordenColumna: 5, encabezadoObservado: 'Otro', semantica: 'NETO_LINEA' },
      ]
    },
    'artículo seleccionado': (e) => { e.lineas[3].seleccionado = { articuloId: 9999, descripcion: 'Otro' } },
  }
  for (const [nombre, cambiar] of Object.entries(cambios)) {
    const modificado = structuredClone(registrado)
    cambiar(modificado)
    assert.equal(sugerenciaContextualVigente(modificado, DOCUMENTO_ID), false, nombre)
    const limpio = invalidarSugerenciaContextualObsoleta(modificado, DOCUMENTO_ID)
    assert.equal(Object.hasOwn(limpio, 'sugerenciaContextual'), false, nombre)
    assert.deepEqual(limpio, sinSugerencia(modificado), `${nombre}: sólo se quita la sugerencia`)
  }
  assert.equal(sugerenciaContextualVigente(registrado, 'otro-documento'), false)
  assert.equal(invalidarSugerenciaContextualObsoleta(registrado, DOCUMENTO_ID), registrado)
  // Una sugerencia obsoleta tampoco se puede aplicar a ciegas desde el hook: se verifica antes.
  const obsoleta = structuredClone(registrado)
  obsoleta.proveedor.seleccionado = { ...obsoleta.proveedor.seleccionado, id: 77 }
  assert.equal(sugerenciaContextualVigente(obsoleta, DOCUMENTO_ID), false)
})

test('solicitar un nuevo análisis no elimina una interpretación ya confirmada', () => {
  const estado = estadoListo()
  const aplicado = aceptarSugerenciaContextual(registrarSugerenciaContextual(estado, construirSugerencia(estado.datosDraft)))
  const clave = construirClaveInsumosSugerencia(aplicado, DOCUMENTO_ID)
  const nueva = registrarSugerenciaContextualVigente(
    aplicado,
    { ...construirSugerencia(estado.datosDraft), estado: 'APLICABLE', aplicable: true, bloqueos: [], advertencias: [] },
    clave,
    DOCUMENTO_ID,
  )
  assert.deepEqual(
    nueva.datosDraft.interpretacionDescuentosConfirmada,
    aplicado.datosDraft.interpretacionDescuentosConfirmada,
  )
  assert.deepEqual(descartarSugerenciaContextual(nueva), aplicado)
})

// ── Etapa 4.1: lo mostrado es exactamente lo aplicado ───────────────────────────────────────

const propuestaPara = (respuesta, numeroLinea) => respuesta.propuestasEconomicas
  .find((propuesta) => propuesta.numeroLinea === numeroLinea)

const incoherencias = {
  'verificacion.grupos vacío': (r) => { r.verificacion.grupos = [] },
  'un grupo visible que no coincide con la interpretación': (r) => {
    r.verificacion.grupos[0].articuloNumeroLinea = 99
  },
  'cambia el artículo asociado': (r) => {
    r.verificacion.grupos[0].articuloNumeroLinea = 3
    r.verificacion.grupos[1].articuloNumeroLinea = 1
    r.verificacion.grupos[0].renglonesAbsorbidos = [2]
    r.verificacion.grupos[1].renglonesAbsorbidos = [4]
  },
  'falta un descuento visible': (r) => { r.verificacion.grupos[0].renglonesAbsorbidos = [] },
  'sobra un descuento visible': (r) => { r.verificacion.grupos[0].renglonesAbsorbidos = [2, 4] },
  'descuento visible duplicado': (r) => { r.verificacion.grupos[0].renglonesAbsorbidos = [2, 2] },
  'un grupo visible no validado': (r) => { r.verificacion.grupos[1].valido = false },
  'grupo visible adicional': (r) => {
    r.verificacion.grupos.push({ ...r.verificacion.grupos[0], articuloNumeroLinea: 5 })
  },
  'grupo aplicable oculto': (r) => { r.verificacion.grupos.pop() },
  'grupos visibles con el mismo artículo': (r) => {
    r.verificacion.grupos[1].articuloNumeroLinea = r.verificacion.grupos[0].articuloNumeroLinea
  },
  'falta la propuesta SES de un grupo': (r) => {
    r.propuestasEconomicas = r.propuestasEconomicas.filter((p) => p.numeroLinea !== 3)
  },
  'propuesta SES duplicada': (r) => {
    r.propuestasEconomicas.push(structuredClone(propuestaPara(r, 1)))
  },
  'propuesta SES con estado AMBIGUA': (r) => { propuestaPara(r, 3).estado = 'AMBIGUA' },
  'falta la resolución PROPUESTA de Precio de costo': (r) => {
    propuestaPara(r, 1).resolucionEconomica.precioCosto.estado = 'AMBIGUA'
  },
  'sin resolución de Precio de costo': (r) => { delete propuestaPara(r, 1).resolucionEconomica.precioCosto },
  'valor unitario SES no utilizable': (r) => {
    propuestaPara(r, 1).resolucionEconomica.precioCosto.valorUnitarioSesPropuesto = 'abc'
  },
  'valor unitario SES negativo': (r) => {
    propuestaPara(r, 1).resolucionEconomica.precioCosto.valorUnitarioSesPropuesto = '-1.000000'
  },
  'neto visible distinto de la evaluación determinística': (r) => {
    r.verificacion.grupos[0].netoDerivado = '4400.000000'
  },
  'interpretación con una asociación inválida': (r) => {
    r.interpretacionDescuentos.grupos[0].huella = 'otra'
  },
}

for (const [nombre, mutar] of Object.entries(incoherencias)) {
  test(`una respuesta APLICABLE incoherente (${nombre}) se rechaza y no se registra`, () => {
    const estado = estadoListo()
    const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
    const respuesta = respuestaAplicable(estado)
    assert.equal(verificarCoherenciaSugerenciaAplicable({ datos: estado.datosDraft, sugerencia: respuesta }).coherente, true)
    mutar(respuesta)
    const coherencia = verificarCoherenciaSugerenciaAplicable({ datos: estado.datosDraft, sugerencia: respuesta })
    assert.equal(coherencia.coherente, false, nombre)
    assert.equal(typeof coherencia.motivo, 'string')
    assert.equal(registrarSugerenciaContextualVigente(estado, respuesta, clave, DOCUMENTO_ID), estado)
  })
}

test('la respuesta coherente se registra y sus filas representan exactamente la interpretación aplicada', () => {
  const estado = estadoListo()
  const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
  const respuesta = respuestaAplicable(estado)
  const registrado = registrarSugerenciaContextualVigente(estado, respuesta, clave, DOCUMENTO_ID)
  assert.notEqual(registrado, estado)

  const filas = resumirSugerencia({ sugerencia: registrado.sugerenciaContextual, datos: estado.datosDraft })
  const grupos = registrado.sugerenciaContextual.interpretacionDescuentos.grupos
  assert.deepEqual(filas.map((fila) => fila.articuloNumeroLinea), grupos.map((g) => g.articuloNumeroLinea))
  assert.deepEqual(
    filas.map((fila) => fila.descuentos.map((d) => d.numeroLinea)),
    grupos.map((g) => g.renglonesAbsorbidos.map((r) => r.numeroLinea)),
  )
  assert.deepEqual(filas.map((fila) => fila.netoDerivado), ['6306.780000', '19937.160000'])
  assert.ok(filas.every((fila) => fila.verificadaPorSes))

  // Lo aplicado es exactamente lo mostrado.
  const aplicado = aceptarSugerenciaContextual(registrado)
  const aplicadas = aplicado.datosDraft.interpretacionDescuentosConfirmada.grupos
  assert.deepEqual(aplicadas.map((g) => g.articuloNumeroLinea), filas.map((fila) => fila.articuloNumeroLinea))
  assert.deepEqual(
    aplicadas.map((g) => g.renglonesAbsorbidos.map((r) => r.numeroLinea)),
    filas.map((fila) => fila.descuentos.map((d) => d.numeroLinea)),
  )
  assert.deepEqual(
    filas.map((fila) => fila.costoUnitarioSes),
    filas.map((fila) => propuestaPara(aplicado, fila.articuloNumeroLinea)
      .resolucionEconomica.precioCosto.valorUnitarioSesPropuesto),
  )
})

test('la proyección no toma la relación de verificacion.grupos: sólo de lo que se aplicará', () => {
  const estado = estadoListo()
  const respuesta = respuestaAplicable(estado)
  respuesta.verificacion.grupos = [{
    idPropuesto: 'X', articuloNumeroLinea: 99, renglonesAbsorbidos: [98], valido: true, netoDerivado: '1.000000',
  }]
  const filas = resumirSugerencia({ sugerencia: respuesta, datos: estado.datosDraft })
  assert.deepEqual(filas.map((fila) => fila.articuloNumeroLinea), [1, 3])
  assert.deepEqual(filas.map((fila) => fila.descuentos.map((d) => d.numeroLinea)), [[2], [4]])
  assert.equal(JSON.stringify(filas).includes('98'), false)
})

test('aceptarSugerenciaContextual no aplica una sugerencia registrada por otro camino sin propuesta SES completa', () => {
  const estado = estadoListo()
  const base = respuestaAplicable(estado)
  const casos = {
    'falta la propuesta de un grupo': (r) => {
      r.propuestasEconomicas = r.propuestasEconomicas.filter((p) => p.numeroLinea !== 3)
    },
    'propuesta duplicada': (r) => { r.propuestasEconomicas.push(structuredClone(propuestaPara(r, 1))) },
    'Precio de costo no PROPUESTO': (r) => {
      propuestaPara(r, 3).resolucionEconomica.precioCosto.estado = 'AMBIGUA'
    },
    'valor unitario no utilizable': (r) => {
      propuestaPara(r, 1).resolucionEconomica.precioCosto.valorUnitarioSesPropuesto = null
    },
  }
  for (const [nombre, mutar] of Object.entries(casos)) {
    const respuesta = structuredClone(base)
    mutar(respuesta)
    const registrado = registrarSugerenciaContextual(estado, respuesta)
    const antes = structuredClone(registrado)
    assert.throws(() => aceptarSugerenciaContextual(registrado), Error, nombre)
    assert.deepEqual(registrado, antes, nombre)
  }
})

// ── Etapa 4.1: clave completa de vigencia ──────────────────────────────────────────────────

const estadoConEvidencia = () => {
  const estado = estadoListo()
  estado.datosDraft.encabezado = { fechaEmision: '2026-10-02', puntoVenta: 26 }
  estado.datosDraft.conceptosPieObservados = [
    { orden: 1, etiquetaObservada: 'TOTAL', valorObservado: '100.00', valorDecimal: '100.00' },
  ]
  estado.datosDraft.totalesExtraidos = { netoGravado: '26243.94', iva: '5511.23', total: '31755.17' }
  estado.datosDraft.estructuraColumnasDetalle = [{ ordenColumna: 5, encabezadoObservado: 'Precio Neto' }]
  estado.datosDraft.lineas[0].extraido.valoresColumnasDetalleObservados = [
    { ordenColumna: 5, valorObservado: '7376.34', valorDecimal: '7376.34' },
  ]
  return estado
}

const cambiosDeInsumos = {
  verificacionDocumental: (e) => { e.datosDraft.verificacionDocumental = { confirmada: false } },
  tipoDocumento: (e) => { e.datosDraft.tipoDocumento = { ...e.datosDraft.tipoDocumento, codigoSesResuelto: 'FacCmp_B' } },
  'fecha de emisión': (e) => { e.datosDraft.encabezado = { ...e.datosDraft.encabezado, fechaEmision: '2026-10-03' } },
  conceptosPieObservados: (e) => { e.datosDraft.conceptosPieObservados[0].valorDecimal = '101.00' },
  'evidencia observada de una celda': (e) => {
    e.datosDraft.lineas[0].extraido.valoresColumnasDetalleObservados[0].valorObservado = '7.376,34'
  },
  totales: (e) => { e.datosDraft.totalesExtraidos = { ...e.datosDraft.totalesExtraidos, netoGravado: '26243.95' } },
  proveedor: (e) => { e.proveedor.seleccionado = { ...e.proveedor.seleccionado, id: 77 } },
  'cantidad SES': (e) => {
    e.lineas[1].resolucionCantidad = { ...e.lineas[1].resolucionCantidad, cantidadSesConfirmada: '7.000000' }
  },
  reglas: (e) => { e.reglasEconomicasTransitorias = { IMP_INTERNO: { version: 1 } } },
  packs: (e) => {
    e.lineas[1].actualizacionArticuloProveedor = {
      ...e.lineas[1].actualizacionArticuloProveedor,
      usarPackCompra: true,
      packCompra: '24.000000',
    }
  },
  'artículo seleccionado': (e) => { e.lineas[3].seleccionado = { articuloId: 4242, descripcion: 'Otro' } },
  'columnas del detalle': (e) => {
    e.datosDraft.estructuraColumnasDetalle = [{ ordenColumna: 5, encabezadoObservado: 'Otro' }]
  },
  'esquema del documento': (e) => { e.datosDraft.schemaVersion = 'compras_documento_v3' },
}

for (const [nombre, cambiar] of Object.entries(cambiosDeInsumos)) {
  test(`cambiar ${nombre} invalida la sugerencia: una respuesta en vuelo se ignora y sólo se quita la sugerencia`, async () => {
    const estado = estadoConEvidencia()
    const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
    const registrado = registrarSugerenciaContextualVigente(
      estado, respuestaAplicable(estado), clave, DOCUMENTO_ID,
    )
    assert.equal(sugerenciaContextualVigente(registrado, DOCUMENTO_ID), true)

    const modificado = structuredClone(registrado)
    cambiar(modificado)
    assert.notEqual(construirClaveInsumosSugerencia(modificado, DOCUMENTO_ID), clave, nombre)
    assert.equal(sugerenciaContextualVigente(modificado, DOCUMENTO_ID), false, nombre)
    // No puede aplicarse: el hook verifica la vigencia antes de invocar la aceptación.
    assert.equal(sugerenciaContextualVigente(modificado, DOCUMENTO_ID), false)
    const limpio = invalidarSugerenciaContextualObsoleta(modificado, DOCUMENTO_ID)
    assert.deepEqual(limpio, sinSugerencia(modificado), 'sólo se elimina la sugerencia')

    // Una solicitud en vuelo cuyos insumos cambian se ignora (clave real, estado mutable).
    let vigente = structuredClone(estado)
    let resolver
    const controlador = crearControladorSugerenciaContextual({
      solicitar: () => new Promise((resolve) => { resolver = resolve }),
      obtenerClaveVigente: () => construirClaveInsumosSugerencia(vigente, DOCUMENTO_ID),
      alRegistrar: () => assert.fail('no debe registrarse una respuesta obsoleta'),
      alCambio: () => {},
    })
    const ejecucion = controlador.iniciar()
    vigente = structuredClone(vigente)
    cambiar(vigente)
    resolver(respuestaAplicable(estado))
    assert.equal(await ejecucion, RESULTADOS_SOLICITUD.OBSOLETA, nombre)
  })
}

test('cambiar el documentoId invalida la sugerencia y la clave no incluye la propia sugerencia', () => {
  const estado = estadoConEvidencia()
  const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
  const registrado = registrarSugerenciaContextualVigente(estado, respuestaAplicable(estado), clave, DOCUMENTO_ID)
  assert.equal(construirClaveInsumosSugerencia(registrado, DOCUMENTO_ID), clave)
  assert.equal(sugerenciaContextualVigente(registrado, 'otro-documento'), false)
  assert.equal(clave.includes('sugerenciaContextual'), false)
})

test('una respuesta incoherente en vuelo se rechaza como error antes de registrarse', async () => {
  const estado = estadoListo()
  const respuesta = respuestaAplicable(estado)
  respuesta.verificacion.grupos = []
  const registradas = []
  const cambios = []
  const controlador = crearControladorSugerenciaContextual({
    solicitar: async () => respuesta,
    obtenerClaveVigente: () => construirClaveInsumosSugerencia(estado, DOCUMENTO_ID),
    validarRespuesta: (r) => {
      if (!verificarCoherenciaSugerenciaAplicable({ datos: estado.datosDraft, sugerencia: r }).coherente) {
        throw new ErrorLocalAnalisis('La respuesta del análisis no es coherente')
      }
    },
    alRegistrar: (r) => registradas.push(r),
    alCambio: (cambio) => cambios.push(cambio),
  })
  assert.equal(await controlador.iniciar(), RESULTADOS_SOLICITUD.ERROR)
  assert.deepEqual(registradas, [])
  assert.ok(cambios.some((c) => c.error === 'La respuesta del análisis no es coherente'))
})

// ── Etapa 4.1: render real del panel (SSR con Vite, sin dependencias nuevas) ─────────────────

test('el panel renderizado muestra exactamente las asociaciones que se aplicarán', async () => {
  const { createServer } = await import('vite')
  const { default: React } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  // Independiente del cwd: la raíz de Vite es el paquete frontend, derivada de este archivo. Las
  // dependencias (React, react-dom, runtimes y librerías) se externalizan y las carga Node.
  const { default: react } = await import('@vitejs/plugin-react')
  const servidor = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    envDir: false,
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
    plugins: [react()],
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    ssr: { external: true },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  try {
    const { default: Panel } = await servidor.ssrLoadModule(
      '/src/components/documentos/SESSugerenciaDescuentosIA.jsx',
    )
    const estado = estadoListo()
    const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
    const registrado = registrarSugerenciaContextualVigente(
      estado, respuestaAplicable(estado), clave, DOCUMENTO_ID,
    )
    const acciones = { onAnalizar() {}, onAplicar() {}, onDescartar() {}, onCerrarDiagnostico() {}, onDescartarConfirmada() {} }
    const interfaz = { solicitando: false, error: null, obsoleta: false, diagnostico: null }
    const html = renderToStaticMarkup(React.createElement(Panel, {
      ...acciones, datos: estado.datosDraft, sugerencia: registrado.sugerenciaContextual,
      interfaz, errorAplicar: null, puedeAnalizar: true,
    }))

    assert.match(html, /Aplicar propuesta/)
    assert.match(html, /Descartar/)
    assert.match(html, /Interpretación propuesta por la IA/)
    assert.match(html, /Verificado por SES/)
    assert.match(html, /Resultado calculado por SES/)
    assert.doesNotMatch(html, /Analizar descuentos con IA/)
    const aplicado = aceptarSugerenciaContextual(registrado)
    for (const grupo of aplicado.datosDraft.interpretacionDescuentosConfirmada.grupos) {
      assert.ok(html.includes(`Artículo (renglón ${grupo.articuloNumeroLinea})`), 'artículo mostrado')
      for (const { numeroLinea } of grupo.renglonesAbsorbidos) {
        assert.ok(html.includes(`Renglón ${numeroLinea}`), `descuento ${numeroLinea} mostrado`)
      }
    }
    const mostrados = [...html.matchAll(/Artículo \(renglón (\d+)\)/g)].map((m) => Number(m[1]))
    assert.deepEqual(mostrados, aplicado.datosDraft.interpretacionDescuentosConfirmada.grupos.map((g) => g.articuloNumeroLinea))

    // Sin sugerencia aplicable el panel ofrece analizar, nunca aplicar.
    const inicial = renderToStaticMarkup(React.createElement(Panel, {
      ...acciones, datos: estado.datosDraft, sugerencia: null, interfaz, errorAplicar: null, puedeAnalizar: true,
    }))
    assert.match(inicial, /Analizar descuentos con IA/)
    assert.doesNotMatch(inicial, /Aplicar propuesta/)
  } finally {
    await servidor.close()
  }
})

// ── Etapa 5B: errores públicos por code y capacidad deshabilitada ───────────────────────────

test('el controlador muestra el mensaje del contrato según el code, no el texto del servidor', async () => {
  const { DocumentosComprasServiceError } = await import('../src/services/documentosComprasService.js')
  const { MENSAJES_ERROR_ANALISIS_IA } = await import('../src/components/documentos/sugerenciaContextualFlujo.js')
  assert.deepEqual(Object.keys(MENSAJES_ERROR_ANALISIS_IA).sort(), [
    'IA_ANALISIS_EN_CURSO', 'IA_CAPACIDAD_AGOTADA', 'IA_NO_DISPONIBLE', 'IA_NO_HABILITADA', 'IA_SALDO_AGOTADO', 'IA_TIEMPO_AGOTADO',
  ])
  for (const [code, mensaje] of Object.entries(MENSAJES_ERROR_ANALISIS_IA)) {
    const cambios = []
    const controlador = crearControladorSugerenciaContextual({
      solicitar: async () => { throw new DocumentosComprasServiceError('texto del servidor', 503, code) },
      obtenerClaveVigente: () => 'k',
      alRegistrar() {},
      alCambio: (c) => cambios.push(c),
    })
    controlador.activar()
    assert.equal(await controlador.iniciar(), RESULTADOS_SOLICITUD.ERROR)
    assert.ok(cambios.some((c) => c.error === mensaje), code)
    assert.ok(cambios.every((c) => c.error !== 'texto del servidor'))
    // Sin reintento automático.
    assert.equal(cambios.filter((c) => c.solicitando === true).length, 1)
  }
  const cambios = []
  const generico = crearControladorSugerenciaContextual({
    solicitar: async () => { throw new DocumentosComprasServiceError('Error interno del servidor', 500, 'CODIGO_DESCONOCIDO') },
    obtenerClaveVigente: () => 'k',
    alRegistrar() {},
    alCambio: (c) => cambios.push(c),
  })
  generico.activar()
  await generico.iniciar()
  assert.ok(cambios.every((c) => c.error !== 'Error interno del servidor'))
  assert.ok(cambios.some((c) => c.error === 'No se pudo analizar la interpretación económica.'))
})

test('mensajeErrorAnalisis no muestra texto del servidor: código desconocido, HTTP sin código ni red', async () => {
  const { DocumentosComprasServiceError } = await import('../src/services/documentosComprasService.js')
  const { mensajeErrorAnalisis, MENSAJES_ERROR_ANALISIS_IA } = await import('../src/components/documentos/sugerenciaContextualFlujo.js')
  const GENERICO = 'No se pudo analizar la interpretación económica.'
  const sensible = 'sk-proj-ABCDEF1234567890 stack en /srv/app'
  assert.equal(mensajeErrorAnalisis(new DocumentosComprasServiceError(sensible, 500, 'OPENAI_ERROR')), GENERICO)
  assert.equal(mensajeErrorAnalisis(new DocumentosComprasServiceError(sensible, 502)), GENERICO)
  assert.equal(mensajeErrorAnalisis(new DocumentosComprasServiceError(sensible, 409)), GENERICO)
  assert.equal(mensajeErrorAnalisis(new TypeError(sensible)), GENERICO)
  assert.equal(mensajeErrorAnalisis(Object.assign(new Error(sensible), { code: 'toString' })), GENERICO)
  assert.equal(mensajeErrorAnalisis(null), GENERICO)
  assert.equal(
    mensajeErrorAnalisis(new DocumentosComprasServiceError(sensible, 429, 'IA_CAPACIDAD_AGOTADA')),
    MENSAJES_ERROR_ANALISIS_IA.IA_CAPACIDAD_AGOTADA,
  )
  assert.equal(mensajeErrorAnalisis(new ErrorLocalAnalisis('Respuesta incoherente (X)')), 'Respuesta incoherente (X)')
})

test('con la IA deshabilitada el panel oculta el análisis pero conserva la interpretación confirmada y su descarte', async () => {
  const { createServer } = await import('vite')
  const { default: React } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: react } = await import('@vitejs/plugin-react')
  const servidor = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    envDir: false,
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
    plugins: [react()],
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    ssr: { external: true },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  try {
    const { default: Panel } = await servidor.ssrLoadModule(
      '/src/components/documentos/SESSugerenciaDescuentosIA.jsx',
    )
    const estado = estadoListo()
    const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
    const registrado = registrarSugerenciaContextualVigente(
      estado, respuestaAplicable(estado), clave, DOCUMENTO_ID,
    )
    const confirmado = aceptarSugerenciaContextual(registrado)
    const props = {
      onAnalizar() {}, onAplicar() {}, onDescartar() {}, onCerrarDiagnostico() {}, onDescartarConfirmada() {},
      datos: confirmado.datosDraft, sugerencia: null, errorAplicar: null, puedeAnalizar: true,
      interfaz: { solicitando: false, error: null, obsoleta: false, diagnostico: null },
    }
    const deshabilitada = renderToStaticMarkup(React.createElement(Panel, { ...props, iaHabilitada: false }))
    assert.doesNotMatch(deshabilitada, /Analizar descuentos con IA/)
    assert.match(deshabilitada, /Interpretación confirmada/)
    assert.match(deshabilitada, /Descartar interpretación/)
    const habilitada = renderToStaticMarkup(React.createElement(Panel, { ...props, iaHabilitada: true }))
    assert.match(habilitada, /Analizar descuentos con IA/)
    assert.match(habilitada, /Descartar interpretación/)
  } finally {
    await servidor.close()
  }
})

// ── Microcierre: descripción de la fórmula y advertencias después de aplicar ───────────────────

const ADVERTENCIA_UNIDAD = {
  codigo: 'UNIDAD_IMPRESA_NO_VERIFICADA',
  mensaje: 'Las cantidades quedan condicionadas a que la unidad impresa coincida con la de inventario SES.',
  renglones: [1, 3],
  extraIA: 'texto crudo que no debe conservarse',
}
const aplicableConAdvertencias = (estado) => ({
  ...respuestaAplicable(estado),
  advertencias: [ADVERTENCIA_UNIDAD],
})
const registrarYAceptar = (estado) => {
  const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
  const registrado = registrarSugerenciaContextualVigente(
    estado, aplicableConAdvertencias(estado), clave, DOCUMENTO_ID,
  )
  return { registrado, aceptado: aceptarSugerenciaContextual(registrado, undefined, { documentoId: DOCUMENTO_ID }) }
}

test('la descripción de la fórmula cubre el texto completo de todas las combinaciones', () => {
  const config = (precio, descuento, tipoDescuento) => ({
    tipoDescuento,
    precio: { encabezado: 'Precio Neto', magnitudValor: precio },
    descuento: { encabezado: 'Descuento', magnitudValor: descuento },
  })
  // Tablas independientes de la implementación: operando normalizado a total de línea.
  const PRECIO = {
    UNITARIO_DOCUMENTAL: 'Precio unitario × cantidad facturada',
    UNITARIO_SES: 'Precio por unidad SES × unidades SES',
    UNITARIO_PRESENTACION: 'Precio por Presentación (Pack) convertido a total de línea',
    TOTAL_LINEA: 'Precio total de la línea',
  }
  const DESCUENTO = {
    UNITARIO_DOCUMENTAL: 'bonificación por unidad × cantidad facturada',
    UNITARIO_SES: 'bonificación por unidad SES × unidades SES',
    TOTAL_LINEA: 'descuento total de la línea',
  }
  const agrupar = (texto) => (texto.includes('×') ? `(${texto})` : texto)

  const esperadosImporte = {
    'UNITARIO_DOCUMENTAL/UNITARIO_DOCUMENTAL': '(Precio unitario × cantidad facturada − bonificación por unidad × cantidad facturada) ÷ unidades SES',
    'UNITARIO_DOCUMENTAL/UNITARIO_SES': '(Precio unitario × cantidad facturada − bonificación por unidad SES × unidades SES) ÷ unidades SES',
    'UNITARIO_DOCUMENTAL/TOTAL_LINEA': '(Precio unitario × cantidad facturada − descuento total de la línea) ÷ unidades SES',
    'UNITARIO_SES/UNITARIO_DOCUMENTAL': '(Precio por unidad SES × unidades SES − bonificación por unidad × cantidad facturada) ÷ unidades SES',
    'UNITARIO_SES/UNITARIO_SES': '(Precio por unidad SES × unidades SES − bonificación por unidad SES × unidades SES) ÷ unidades SES',
    'UNITARIO_SES/TOTAL_LINEA': '(Precio por unidad SES × unidades SES − descuento total de la línea) ÷ unidades SES',
    'UNITARIO_PRESENTACION/UNITARIO_DOCUMENTAL': '(Precio por Presentación (Pack) convertido a total de línea − bonificación por unidad × cantidad facturada) ÷ unidades SES',
    'UNITARIO_PRESENTACION/UNITARIO_SES': '(Precio por Presentación (Pack) convertido a total de línea − bonificación por unidad SES × unidades SES) ÷ unidades SES',
    'UNITARIO_PRESENTACION/TOTAL_LINEA': '(Precio por Presentación (Pack) convertido a total de línea − descuento total de la línea) ÷ unidades SES',
    'TOTAL_LINEA/UNITARIO_DOCUMENTAL': '(Precio total de la línea − bonificación por unidad × cantidad facturada) ÷ unidades SES',
    'TOTAL_LINEA/UNITARIO_SES': '(Precio total de la línea − bonificación por unidad SES × unidades SES) ÷ unidades SES',
    'TOTAL_LINEA/TOTAL_LINEA': '(Precio total de la línea − descuento total de la línea) ÷ unidades SES',
  }
  // Por importe: las 12 combinaciones, texto completo (literal y derivado de las tablas).
  for (const precio of Object.keys(PRECIO)) {
    for (const descuento of Object.keys(DESCUENTO)) {
      const obtenido = describirFormulaPrecio(config(precio, descuento, 'IMPORTE'))
      assert.equal(obtenido, esperadosImporte[`${precio}/${descuento}`], `${precio}/${descuento}`)
      assert.equal(obtenido, `(${PRECIO[precio]} − ${DESCUENTO[descuento]}) ÷ unidades SES`)
    }
  }
  // Sin descuento y porcentual: las 4 magnitudes de precio, texto completo.
  const esperadosSin = {
    UNITARIO_DOCUMENTAL: '(Precio unitario × cantidad facturada) ÷ unidades SES',
    UNITARIO_SES: '(Precio por unidad SES × unidades SES) ÷ unidades SES',
    UNITARIO_PRESENTACION: 'Precio por Presentación (Pack) convertido a total de línea ÷ unidades SES',
    TOTAL_LINEA: 'Precio total de la línea ÷ unidades SES',
  }
  const esperadosPorcentaje = {
    UNITARIO_DOCUMENTAL: '((Precio unitario × cantidad facturada) − (Precio unitario × cantidad facturada) × porcentaje de descuento ÷ 100) ÷ unidades SES',
    UNITARIO_SES: '((Precio por unidad SES × unidades SES) − (Precio por unidad SES × unidades SES) × porcentaje de descuento ÷ 100) ÷ unidades SES',
    UNITARIO_PRESENTACION: '(Precio por Presentación (Pack) convertido a total de línea − Precio por Presentación (Pack) convertido a total de línea × porcentaje de descuento ÷ 100) ÷ unidades SES',
    TOTAL_LINEA: '(Precio total de la línea − Precio total de la línea × porcentaje de descuento ÷ 100) ÷ unidades SES',
  }
  for (const precio of Object.keys(PRECIO)) {
    assert.equal(describirFormulaPrecio(config(precio, '', 'NO')), esperadosSin[precio], `NO ${precio}`)
    assert.equal(describirFormulaPrecio(config(precio, '', 'NO')), `${agrupar(PRECIO[precio])} ÷ unidades SES`)
    assert.equal(describirFormulaPrecio(config(precio, '', 'PORCENTAJE')), esperadosPorcentaje[precio], `% ${precio}`)
    // El porcentaje se aplica sobre el precio normalizado y la división final está presente.
    assert.ok(describirFormulaPrecio(config(precio, '', 'PORCENTAJE')).endsWith(' ÷ unidades SES'))
  }
  // Toda descripción conserva normalización a total de línea, magnitud y división final.
  for (const precio of Object.keys(PRECIO)) {
    for (const descuento of Object.keys(DESCUENTO)) {
      const texto = describirFormulaPrecio(config(precio, descuento, 'IMPORTE'))
      assert.ok(texto.endsWith(' ÷ unidades SES'), `${precio}/${descuento}`)
      if (precio === 'UNITARIO_DOCUMENTAL') assert.ok(texto.includes('Precio unitario × cantidad facturada'))
      if (precio === 'UNITARIO_SES') assert.ok(texto.includes('Precio por unidad SES × unidades SES'))
      if (descuento === 'UNITARIO_DOCUMENTAL') assert.ok(texto.includes('bonificación por unidad × cantidad facturada'))
      if (descuento === 'UNITARIO_SES') assert.ok(texto.includes('bonificación por unidad SES × unidades SES'))
    }
  }
  // Magnitudes ausentes o inválidas no inventan una descripción.
  assert.equal(describirFormulaPrecio(config('', '', 'IMPORTE')), '')
  assert.equal(describirFormulaPrecio(config('TOTAL_LINEA', '', 'IMPORTE')), '')
  assert.equal(describirFormulaPrecio(config('TOTAL_LINEA', 'UNITARIO_PRESENTACION', 'IMPORTE')), '')
  assert.equal(describirFormulaPrecio(null), '')
  // La regla canónica de descuentos asociados usa precio y descuento TOTAL_LINEA.
  const estado = estadoListo()
  const canonica = reglaPrecioCostoCanonicaDescuentos(aplicarVistaDerivadaDescuentos(
    estado.datosDraft, respuestaAplicable(estado).interpretacionDescuentos,
  ))
  assert.deepEqual(
    canonica.regla.tokens.filter((t) => t.tipo === 'COLUMNA').map((t) => t.magnitudValor),
    ['TOTAL_LINEA', 'TOTAL_LINEA'],
  )
})

test('el wizard usa la descripción general y no conserva una fórmula propia', async () => {
  const { readFile } = await import('node:fs/promises')
  const fuente = await readFile(new URL('../src/components/documentos/SESBonificacionWizard.jsx', import.meta.url), 'utf8')
  assert.match(fuente, /const formulaVisible = describirFormulaPrecio/)
  assert.doesNotMatch(fuente, /GlobalTerra|global\s*terra/i)
})

test('aceptar conserva las advertencias sólo como estado transitorio, atadas a la clave vigente', () => {
  const estado = estadoListo()
  const { registrado, aceptado } = registrarYAceptar(estado)
  assert.equal(registrado.sugerenciaContextual.advertencias.length, 1)
  assert.equal(Object.hasOwn(aceptado, 'sugerenciaContextual'), false)
  assert.deepEqual(advertenciasAplicadasVigentes(aceptado, DOCUMENTO_ID), [{
    codigo: ADVERTENCIA_UNIDAD.codigo, mensaje: ADVERTENCIA_UNIDAD.mensaje, renglones: [1, 3],
  }])
  assert.deepEqual(Object.keys(aceptado.advertenciasAplicadas).sort(), ['advertencias', 'claveInsumos'])
  assert.doesNotMatch(JSON.stringify(aceptado.advertenciasAplicadas), /texto crudo|interpretacionIA/)
  // No entran en datosDraft, reglas ni propuestas.
  for (const parte of [
    aceptado.datosDraft, aceptado.reglasEconomicas, aceptado.reglasEconomicasTransitorias,
    aceptado.propuestasEconomicas,
  ]) {
    assert.doesNotMatch(JSON.stringify(parte ?? null), /unidad impresa|UNIDAD_IMPRESA/)
  }
})

test('el payload de confirmación no incluye las advertencias transitorias', () => {
  const estado = crearEstado()
  const sugerencia = construirSugerencia(estado.datosDraft)
  const aceptado = aceptar(estado, sugerencia)
  aceptado.advertenciasAplicadas = {
    claveInsumos: 'x', advertencias: [{ codigo: 'UNIDAD_IMPRESA_NO_VERIFICADA', mensaje: 'unidad impresa', renglones: [1] }],
  }
  aceptado.tipo.confirmado = true
  aceptado.proveedor.confirmado = true
  for (const numeroLinea of [1, 3]) {
    aceptado.lineas[numeroLinea].seleccionado = { articuloId: 1000 + numeroLinea, descripcion: `Artículo ${numeroLinea}` }
    aceptado.lineas[numeroLinea].confirmado = true
    aceptado.lineas[numeroLinea].origenSeleccion = 'BUSQUEDA_MANUAL'
    aceptado.lineas[numeroLinea].maestroArticuloProveedor.esCombustible = false
    Object.assign(aceptado.lineas[numeroLinea].maestroArticuloProveedor, { relacionExiste: true, packCompra: '1.000000' })
  }
  const payload = construirPayloadConfirmacion({
    documento: { updatedAt: '2026-10-08T10:00:00.000Z' },
    estado: aceptado,
    duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
  })
  assert.doesNotMatch(JSON.stringify(payload), /unidad impresa|UNIDAD_IMPRESA|advertenciasAplicadas/)
})

test('sin documentoId o sin advertencias no se conserva estado transitorio', () => {
  const estado = estadoListo()
  const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
  const registrado = registrarSugerenciaContextualVigente(
    estado, aplicableConAdvertencias(estado), clave, DOCUMENTO_ID,
  )
  assert.equal(Object.hasOwn(aceptarSugerenciaContextual(registrado), 'advertenciasAplicadas'), false)
  const sinAdvertencias = registrarSugerenciaContextualVigente(
    estado, respuestaAplicable(estado), clave, DOCUMENTO_ID,
  )
  const aceptado = aceptarSugerenciaContextual(sinAdvertencias, undefined, { documentoId: DOCUMENTO_ID })
  assert.equal(Object.hasOwn(aceptado, 'advertenciasAplicadas'), false)
  assert.deepEqual(advertenciasAplicadasVigentes(aceptado, DOCUMENTO_ID), [])
})

test('las advertencias se ocultan cuando los insumos cambian o el documento es otro', () => {
  const { aceptado } = registrarYAceptar(estadoListo())
  assert.equal(advertenciasAplicadasVigentes(aceptado, DOCUMENTO_ID).length, 1)
  assert.deepEqual(advertenciasAplicadasVigentes(aceptado, 'otro-documento'), [])
  const otroProveedor = structuredClone(aceptado)
  otroProveedor.proveedor.seleccionado = { ...otroProveedor.proveedor.seleccionado, id: 999999 }
  assert.deepEqual(advertenciasAplicadasVigentes(otroProveedor, DOCUMENTO_ID), [])
  const otrasReglas = { ...aceptado, reglasEconomicasTransitorias: {} }
  assert.deepEqual(advertenciasAplicadasVigentes(otrasReglas, DOCUMENTO_ID), [])
  const sinRelacion = structuredClone(aceptado)
  delete sinRelacion.datosDraft.interpretacionDescuentosConfirmada
  assert.deepEqual(advertenciasAplicadasVigentes(sinRelacion, DOCUMENTO_ID), [])
})

test('descartar la interpretación confirmada limpia las advertencias transitorias', () => {
  const { aceptado } = registrarYAceptar(estadoListo())
  const descartado = descartarInterpretacionDescuentosConfirmada(aceptado)
  assert.equal(Object.hasOwn(descartado, 'advertenciasAplicadas'), false)
  assert.deepEqual(advertenciasAplicadasVigentes(descartado, DOCUMENTO_ID), [])
})

test('aplicar es atómico y no realiza llamadas de red; un rechazo no deja advertencias', async () => {
  const estado = estadoListo()
  const clave = construirClaveInsumosSugerencia(estado, DOCUMENTO_ID)
  const registrado = registrarSugerenciaContextualVigente(
    estado, aplicableConAdvertencias(estado), clave, DOCUMENTO_ID,
  )
  const fetchAnterior = globalThis.fetch
  let llamadasRed = 0
  globalThis.fetch = async () => { llamadasRed += 1; throw new Error('sin red') }
  try {
    const aceptado = aceptarSugerenciaContextual(registrado, undefined, { documentoId: DOCUMENTO_ID })
    assert.ok(aceptado.datosDraft.interpretacionDescuentosConfirmada)
    assert.ok(aceptado.reglasEconomicasTransitorias.PRECIO_COSTO)
    assert.equal(advertenciasAplicadasVigentes(aceptado, DOCUMENTO_ID).length, 1)
    // Sugerencia manipulada: se rechaza completa y el estado original queda sin tocar.
    const manipulada = structuredClone(registrado)
    manipulada.sugerenciaContextual.reglaPrecioCosto = { version: 1, tipo: 'EXPRESION', tokens: [] }
    const antes = JSON.stringify(manipulada)
    assert.throws(() => aceptarSugerenciaContextual(manipulada, undefined, { documentoId: DOCUMENTO_ID }))
    assert.equal(JSON.stringify(manipulada), antes)
  } finally {
    globalThis.fetch = fetchAnterior
  }
  assert.equal(llamadasRed, 0)
  const { readFile } = await import('node:fs/promises')
  const hook = await readFile(new URL('../src/components/documentos/useSugerenciaContextual.js', import.meta.url), 'utf8')
  assert.equal(hook.match(/sugerirInterpretacionEconomica\(/g).length, 1, 'sólo la solicitud explícita llama al backend')
})

test('el panel de interpretación confirmada muestra las advertencias observadas durante el análisis', async () => {
  const { createServer } = await import('vite')
  const { default: React } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: react } = await import('@vitejs/plugin-react')
  const servidor = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    envDir: false,
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
    plugins: [react()],
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    ssr: { external: true },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  try {
    const { default: Panel } = await servidor.ssrLoadModule(
      '/src/components/documentos/SESSugerenciaDescuentosIA.jsx',
    )
    const { aceptado } = registrarYAceptar(estadoListo())
    const props = {
      onAnalizar() {}, onAplicar() {}, onDescartar() {}, onCerrarDiagnostico() {}, onDescartarConfirmada() {},
      datos: aceptado.datosDraft, sugerencia: null, errorAplicar: null, puedeAnalizar: true,
      interfaz: { solicitando: false, error: null, obsoleta: false, diagnostico: null },
    }
    const con = renderToStaticMarkup(React.createElement(Panel, {
      ...props, advertenciasAplicadas: advertenciasAplicadasVigentes(aceptado, DOCUMENTO_ID),
    }))
    assert.match(con, /Interpretación confirmada/)
    assert.match(con, /Advertencias observadas durante el análisis/)
    assert.match(con, /unidad impresa coincida/)
    assert.match(con, /renglones 1, 3/)
    const sin = renderToStaticMarkup(React.createElement(Panel, { ...props, advertenciasAplicadas: [] }))
    assert.doesNotMatch(sin, /Advertencias observadas/)
    assert.match(sin, /Interpretación confirmada/)
  } finally {
    await servidor.close()
  }
})
