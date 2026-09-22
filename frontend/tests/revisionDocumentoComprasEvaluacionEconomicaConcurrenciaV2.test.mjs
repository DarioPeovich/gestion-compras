import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  construirDependenciasEconomicasLineas,
  construirEvaluationKeyEconomica,
  debeAplicarseEvaluacionEconomica,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const lineaArticulo = ({
  articuloId = 100,
  packCompra = '12.000000',
  usarPackCompra = true,
  relacionExiste = true,
  packCompraMaestro = '12.000000',
  cantidadSesConfirmada = '24.000000',
  resolucionCantidadEstado = 'CONFIRMADA',
} = {}) => ({
  tipoLinea: 'ARTICULO',
  seleccionado: { articuloId, codigoSes: String(articuloId), descripcion: `Articulo ${articuloId}` },
  maestroArticuloProveedor: {
    relacionExiste,
    packCompra: packCompraMaestro,
  },
  actualizacionArticuloProveedor: {
    usarPackCompra,
    packCompra,
  },
  resolucionCantidad: resolucionCantidadEstado == null ? null : {
    estado: resolucionCantidadEstado,
    cantidadSesConfirmada,
  },
})

const estadoBase = () => ({
  lineas: {
    1: lineaArticulo(),
    2: { tipoLinea: 'CONCEPTO' },
  },
})

const dependenciasBase = () => construirDependenciasEconomicasLineas(estadoBase())

const claveBase = () => construirEvaluationKeyEconomica({
  proveedorId: 20,
  semanticaCantidad: 'UNIDADES',
  dependenciasLineas: dependenciasBase(),
  borradorReglas: { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [] } },
  configuracionPrecio: { reconocida: true, tipoDescuento: 'NO' },
})

test('C2 dependencias: construirDependenciasEconomicasLineas ignora CONCEPTO y usa el Pack Compra efectivo y la cantidad SES confirmada', () => {
  const dependencias = construirDependenciasEconomicasLineas(estadoBase())
  assert.deepEqual(dependencias, [{
    numeroLinea: 1,
    articuloId: 100,
    packCompraOperacional: '12.000000',
    cantidadSesConfirmada: '24.000000',
  }])
})

test('C2 dependencias: cantidad SES no confirmada (PROPUESTA/AMBIGUA) no cuenta como cantidad relevante', () => {
  const estado = { lineas: { 1: lineaArticulo({ resolucionCantidadEstado: 'PROPUESTA' }) } }
  const [dependencia] = construirDependenciasEconomicasLineas(estado)
  assert.equal(dependencia.cantidadSesConfirmada, null)
})

test('C2 evaluationKey: es determinística por valor, no por identidad de referencia', () => {
  const claveA = construirEvaluationKeyEconomica({
    proveedorId: 20,
    semanticaCantidad: 'UNIDADES',
    dependenciasLineas: [{ numeroLinea: 1, articuloId: 100, packCompraOperacional: '12.000000', cantidadSesConfirmada: '24.000000' }],
    borradorReglas: { A: 1, B: 2 },
    configuracionPrecio: { x: 1, y: 2 },
  })
  const claveB = construirEvaluationKeyEconomica({
    proveedorId: 20,
    semanticaCantidad: 'UNIDADES',
    dependenciasLineas: [{ articuloId: 100, cantidadSesConfirmada: '24.000000', numeroLinea: 1, packCompraOperacional: '12.000000' }],
    borradorReglas: { B: 2, A: 1 },
    configuracionPrecio: { y: 2, x: 1 },
  })
  assert.equal(claveA, claveB)
})

test('C2 evaluationKey: cambia si cambia el proveedor operacional', () => {
  const claveA = construirEvaluationKeyEconomica({ proveedorId: 20, dependenciasLineas: dependenciasBase() })
  const claveB = construirEvaluationKeyEconomica({ proveedorId: 21, dependenciasLineas: dependenciasBase() })
  assert.notEqual(claveA, claveB)
})

test('C2 evaluationKey: cambia si cambia el artículo resuelto de una línea', () => {
  const claveX = construirEvaluationKeyEconomica({
    proveedorId: 20,
    dependenciasLineas: construirDependenciasEconomicasLineas({ lineas: { 1: lineaArticulo({ articuloId: 100 }) } }),
  })
  const claveY = construirEvaluationKeyEconomica({
    proveedorId: 20,
    dependenciasLineas: construirDependenciasEconomicasLineas({ lineas: { 1: lineaArticulo({ articuloId: 200 }) } }),
  })
  assert.notEqual(claveX, claveY)
})

test('C2 evaluationKey: cambia si cambia el Pack Compra operacional', () => {
  const clave6 = construirEvaluationKeyEconomica({
    proveedorId: 20,
    dependenciasLineas: construirDependenciasEconomicasLineas({
      lineas: { 1: lineaArticulo({ packCompra: '6.000000' }) },
    }),
  })
  const clave12 = construirEvaluationKeyEconomica({
    proveedorId: 20,
    dependenciasLineas: construirDependenciasEconomicasLineas({
      lineas: { 1: lineaArticulo({ packCompra: '12.000000' }) },
    }),
  })
  assert.notEqual(clave6, clave12)
})

test('C2 evaluationKey: cambia si cambia la semántica de cantidad del documento', () => {
  const claveUnidades = construirEvaluationKeyEconomica({ proveedorId: 20, semanticaCantidad: 'UNIDADES' })
  const clavePack = construirEvaluationKeyEconomica({ proveedorId: 20, semanticaCantidad: 'PACK' })
  assert.notEqual(claveUnidades, clavePack)
})

test('C2 evaluationKey: cambia si cambia la regla económica (borrador o configuración de precio)', () => {
  const claveOriginal = construirEvaluationKeyEconomica({
    proveedorId: 20,
    borradorReglas: { PRECIO_COSTO: { encabezado: 'Precio unitario' } },
    configuracionPrecio: { precio: { encabezado: 'Precio unitario' } },
  })
  const claveNueva = construirEvaluationKeyEconomica({
    proveedorId: 20,
    borradorReglas: { PRECIO_COSTO: { encabezado: 'Precio neto' } },
    configuracionPrecio: { precio: { encabezado: 'Precio neto' } },
  })
  assert.notEqual(claveOriginal, claveNueva)
})

test('C2 debeAplicarseEvaluacionEconomica: respuesta vigente (mismo requestId y misma evaluationKey) se aplica', () => {
  const clave = claveBase()
  assert.equal(debeAplicarseEvaluacionEconomica({
    montado: true,
    requestId: 1,
    requestIdVigente: 1,
    evaluationKey: clave,
    evaluationKeyVigente: clave,
  }), true)
})

test('C2 escenario 2: proveedor A a B mientras R1 está pendiente descarta R1', () => {
  const claveA = construirEvaluationKeyEconomica({ proveedorId: 20, dependenciasLineas: dependenciasBase() })
  const claveB = construirEvaluationKeyEconomica({ proveedorId: 21, dependenciasLineas: dependenciasBase() })
  assert.equal(debeAplicarseEvaluacionEconomica({
    requestId: 1,
    requestIdVigente: 1,
    evaluationKey: claveA,
    evaluationKeyVigente: claveB,
  }), false)
})

test('C2 escenario 3: artículo X a Y descarta la respuesta calculada para X', () => {
  const claveX = construirEvaluationKeyEconomica({
    proveedorId: 20,
    dependenciasLineas: construirDependenciasEconomicasLineas({ lineas: { 1: lineaArticulo({ articuloId: 100 }) } }),
  })
  const claveY = construirEvaluationKeyEconomica({
    proveedorId: 20,
    dependenciasLineas: construirDependenciasEconomicasLineas({ lineas: { 1: lineaArticulo({ articuloId: 200 }) } }),
  })
  assert.equal(debeAplicarseEvaluacionEconomica({
    requestId: 1,
    requestIdVigente: 1,
    evaluationKey: claveX,
    evaluationKeyVigente: claveY,
  }), false)
})

test('C2 escenario 4: Pack Compra 6 a 12 descarta la respuesta calculada con 6', () => {
  const clave6 = construirEvaluationKeyEconomica({
    proveedorId: 20,
    dependenciasLineas: construirDependenciasEconomicasLineas({
      lineas: { 1: lineaArticulo({ packCompra: '6.000000' }) },
    }),
  })
  const clave12 = construirEvaluationKeyEconomica({
    proveedorId: 20,
    dependenciasLineas: construirDependenciasEconomicasLineas({
      lineas: { 1: lineaArticulo({ packCompra: '12.000000' }) },
    }),
  })
  assert.equal(debeAplicarseEvaluacionEconomica({
    requestId: 1,
    requestIdVigente: 1,
    evaluationKey: clave6,
    evaluationKeyVigente: clave12,
  }), false)
})

test('C2 escenario 5: UNIDADES a PACK descarta la respuesta calculada con UNIDADES', () => {
  const claveUnidades = construirEvaluationKeyEconomica({ proveedorId: 20, semanticaCantidad: 'UNIDADES' })
  const clavePack = construirEvaluationKeyEconomica({ proveedorId: 20, semanticaCantidad: 'PACK' })
  assert.equal(debeAplicarseEvaluacionEconomica({
    requestId: 1,
    requestIdVigente: 1,
    evaluationKey: claveUnidades,
    evaluationKeyVigente: clavePack,
  }), false)
})

test('C2 escenario 6: cambio de regla económica descarta la respuesta calculada con la regla anterior', () => {
  const claveVieja = construirEvaluationKeyEconomica({
    proveedorId: 20,
    borradorReglas: { PRECIO_COSTO: { encabezado: 'Precio unitario' } },
  })
  const claveNueva = construirEvaluationKeyEconomica({
    proveedorId: 20,
    borradorReglas: { PRECIO_COSTO: { encabezado: 'Precio neto' } },
  })
  assert.equal(debeAplicarseEvaluacionEconomica({
    requestId: 1,
    requestIdVigente: 1,
    evaluationKey: claveVieja,
    evaluationKeyVigente: claveNueva,
  }), false)
})

test('C2 escenario 7: R1 y luego R2 con la misma evaluationKey — si responde R2 y después R1, R1 se descarta y R2 queda aplicada', () => {
  const clave = claveBase()
  // R1 se emitió primero (requestId 1) pero R2 (requestId 2) es la vigente al resolver ambas.
  const seAplicaR2 = debeAplicarseEvaluacionEconomica({
    requestId: 2, requestIdVigente: 2, evaluationKey: clave, evaluationKeyVigente: clave,
  })
  const seAplicaR1 = debeAplicarseEvaluacionEconomica({
    requestId: 1, requestIdVigente: 2, evaluationKey: clave, evaluationKeyVigente: clave,
  })
  assert.equal(seAplicaR2, true)
  assert.equal(seAplicaR1, false)
})

test('C2 escenario 8: un error tardío de R1 no debe aplicarse mientras R2 es la vigente', () => {
  const clave = claveBase()
  const errorDeR1SeAplica = debeAplicarseEvaluacionEconomica({
    requestId: 1, requestIdVigente: 2, evaluationKey: clave, evaluationKeyVigente: clave,
  })
  assert.equal(errorDeR1SeAplica, false)
})

test('C2 escenario 9: la finalización tardía de R1 no debe autorizar tocar el loading mientras R2 sigue pendiente', () => {
  const clave = claveBase()
  // R2 sigue pendiente: la solicitud vigente sigue siendo R2 (id 2) aunque R1 (id 1) ya haya terminado.
  const r1PuedeCerrarLoading = debeAplicarseEvaluacionEconomica({
    requestId: 1, requestIdVigente: 2, evaluationKey: clave, evaluationKeyVigente: clave,
  })
  assert.equal(r1PuedeCerrarLoading, false)
})

test('C2 escenario 10: una resolución posterior al unmount no debe instalar estado', () => {
  const clave = claveBase()
  const seAplicaDesmontado = debeAplicarseEvaluacionEconomica({
    montado: false,
    requestId: 1,
    requestIdVigente: 1,
    evaluationKey: clave,
    evaluationKeyVigente: clave,
  })
  assert.equal(seAplicaDesmontado, false)
})

test('C2 wiring: SESInterpretacionEconomica descarta respuestas no vigentes antes de tocar preview/error, pero libera evaluando en ambas ramas (Paso 5)', async () => {
  const componente = await readFile(new URL(
    '../src/components/documentos/SESInterpretacionEconomica.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /solicitudEconomicaRef\.current \+= 1/)
  assert.match(componente, /debeAplicarseEvaluacionEconomica\(\{/)
  // Paso 5: una respuesta obsoleta sigue sin aplicarse (setPreview/onEvaluacionCompleta quedan
  // fuera de esta rama), pero evaluando ya no queda pegado en true — se libera antes de salir,
  // en las dos ramas (éxito y error) que pueden descartar la respuesta.
  const descartesConLiberacion = componente.match(
    /if \(!vigente\(\)\) \{\s*setEvaluando\(false\)\s*return\s*\}/g,
  ) ?? []
  assert.equal(descartesConLiberacion.length, 2)
  assert.doesNotMatch(componente, /if \(!vigente\(\)\) return\b/)
  assert.doesNotMatch(componente, /finally \{\s*setEvaluando\(false\)/)
})

// Este test verifica exclusivamente el wiring elegido para cerrar la ventana de carrera
// analizada entre evaluationKeyRef/montadoRef y una Promise pendiente (useLayoutEffect corre de
// forma síncrona en la fase de commit; useEffect queda diferido a una macrotask posterior a
// cualquier microtask ya en cola, como la continuación de onEvaluar()). No simula ni reproduce
// el scheduling real de React (esta infraestructura no incluye jsdom ni un renderer): sólo
// confirma, por inspección del código fuente, que la sincronización crítica de ambos refs no
// quedó dependiendo de useEffect.
test('C2 wiring: evaluationKeyRef y montadoRef se sincronizan con useLayoutEffect, no con useEffect', async () => {
  const componente = await readFile(new URL(
    '../src/components/documentos/SESInterpretacionEconomica.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /import \{ useLayoutEffect, useRef, useState \} from 'react'/)
  assert.doesNotMatch(componente, /\buseEffect\(/)
  assert.match(componente, /useLayoutEffect\(\(\) => \{\s*evaluationKeyRef\.current = evaluationKeyVigente\s*\}\)/)
})

// Bug real demostrado en ejecución (StrictMode, desarrollo): setup → cleanup → setup de nuevo
// al montar. Si el setup del useLayoutEffect de montadoRef no repone `current = true`, ese
// cleanup simulado deja montadoRef.current en false para siempre, aunque el componente sigue
// montado — toda evaluación económica queda descartada por "no montado" desde el primer render.
test('C2 wiring: el setup de montadoRef repone current=true (sobrevive al setup/cleanup/setup de StrictMode)', async () => {
  const componente = await readFile(new URL(
    '../src/components/documentos/SESInterpretacionEconomica.jsx', import.meta.url,
  ), 'utf8')
  assert.match(
    componente,
    /useLayoutEffect\(\(\) => \{\s*montadoRef\.current = true\s*return \(\) => \{ montadoRef\.current = false \}\s*\}, \[\]\)/,
  )
  assert.doesNotMatch(componente, /useLayoutEffect\(\(\) => \(\) => \{ montadoRef\.current = false \}, \[\]\)/)
})

test('C2 wiring: RevisionDocumentoComprasPage pasa las dependencias económicas al componente', async () => {
  const pagina = await readFile(new URL(
    '../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url,
  ), 'utf8')
  assert.match(pagina, /dependenciasEconomicasLineas = useMemo/)
  assert.match(pagina, /dependenciasLineas=\{dependenciasEconomicasLineas\}/)
  assert.match(pagina, /proveedorId=\{estado\.proveedor\.seleccionado\?\.id \?\? null\}/)
  assert.match(pagina, /semanticaCantidad=\{estado\.resolucionCantidadDocumento\?\.semanticaCantidad \?\? null\}/)
})
