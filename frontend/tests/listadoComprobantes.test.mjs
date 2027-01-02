import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test, { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  ORDEN_INICIAL,
  criteriosComprobantes,
  criteriosIniciales,
  criteriosRecordados,
  describirOrden,
  editarFecha,
  elegirPeriodo,
  esTipoDelListado,
  filtrosIniciales,
  formatearFecha,
  formatearImporte,
  formatearNumero,
  ordenarPor,
  parametrosConsulta,
  rangoPeriodo,
  recargarCriterios,
  recordarCriterios,
  rutaDetalle,
  sincronizarBorrador,
} from '../src/components/comprobantes/listado/listadoComprobantes.js'
import { listarComprobantes, obtenerPago } from '../src/services/comprobantesService.js'

const HOY = new Date(2026, 2, 5, 23, 30) // 5/3/2026 de noche: la fecha es la local

test('períodos rápidos con límites inclusivos', () => {
  const casos = {
    hoy: ['2026-03-05', '2026-03-05'],
    ultimos7: ['2026-02-27', '2026-03-05'],
    ultimos30: ['2026-02-04', '2026-03-05'],
    esteMes: ['2026-03-01', '2026-03-31'],
    mesAnterior: ['2026-02-01', '2026-02-28'],
    todas: ['', ''],
  }
  for (const [periodo, [desde, hasta]] of Object.entries(casos)) assert.deepEqual(rangoPeriodo(periodo, HOY), { desde, hasta }, periodo)
  assert.equal(filtrosIniciales(HOY).periodo, 'ultimos30')
  const editado = editarFecha(filtrosIniciales(HOY), 'desde', '2026-01-01')
  assert.equal(editado.periodo, 'personalizado')
  assert.deepEqual(elegirPeriodo(editado, 'personalizado', HOY), editado)
  assert.equal(elegirPeriodo(editado, 'hoy', HOY).desde, '2026-03-05')
})

test('parámetros: sin filtros vacíos y fechas personalizadas respetadas', () => {
  const iniciales = criteriosIniciales(HOY)
  assert.deepEqual(parametrosConsulta(iniciales), {
    desde: '2026-02-04', hasta: '2026-03-05', orden: 'registracion', direccion: 'desc', pagina: '1', por_pagina: '10',
  })
  const todas = { ...iniciales, filtros: elegirPeriodo(iniciales.filtros, 'todas') }
  assert.equal('desde' in parametrosConsulta(todas), false)
  const personal = { ...iniciales, filtros: { ...editarFecha(iniciales.filtros, 'hasta', '2026-01-15'), proveedor: ' acme ', numero: '3-7', tipoId: '4' } }
  const parametros = parametrosConsulta(personal)
  assert.deepEqual([parametros.hasta, parametros.proveedor, parametros.numero, parametros.tipo_id], ['2026-01-15', 'acme', '3-7', '4'])
})

test('cambio de día: la recarga mueve a la vez los campos y la consulta; ordenar y paginar no', () => {
  const ayer = new Date(2026, 11, 23, 23, 59)
  const hoy = new Date(2026, 11, 24, 0, 1)
  const abierto = criteriosIniciales(ayer)
  const borrador = { ...abierto.filtros, proveedor: 'sin buscar' }
  const rango = ({ desde, hasta }) => [desde, hasta]

  assert.deepEqual(rango(ordenarPor({ ...abierto, pagina: 2 }, 'total').filtros), ['2026-11-24', '2026-12-23'])
  assert.deepEqual(rango(parametrosConsulta({ ...abierto, pagina: 3 })), ['2026-11-24', '2026-12-23'])

  const recargado = recargarCriterios({ ...abierto, orden: 'total', pagina: 2 }, hoy)
  assert.deepEqual([recargado.orden, recargado.pagina, recargado.filtros.periodo], ['total', 2, 'ultimos30'])
  const campos = sincronizarBorrador(borrador, recargado.filtros)
  assert.deepEqual(rango(campos), ['2026-11-25', '2026-12-24'])
  assert.deepEqual(rango(campos), rango(parametrosConsulta(recargado)))
  assert.equal(campos.proveedor, 'sin buscar')

  // Un rango personalizado, aplicado o sólo escrito en los campos, no se toca.
  const personal = { ...abierto, filtros: editarFecha(abierto.filtros, 'desde', '2026-01-01') }
  assert.deepEqual(rango(recargarCriterios(personal, hoy).filtros), ['2026-01-01', '2026-12-23'])
  assert.equal(sincronizarBorrador(personal.filtros, recargado.filtros), personal.filtros)
  const otroPeriodo = elegirPeriodo(abierto.filtros, 'hoy', ayer)
  assert.equal(sincronizarBorrador(otroPeriodo, recargado.filtros), otroPeriodo)
})

test('notas internas con el formato del alta; los demás tipos sin cambios', async () => {
  for (const codigo of ['NDInt_Cmp', 'NCInt_Cmp']) assert.equal(formatearNumero(3, 123, codigo), '0003-00000123')
  for (const codigo of ['FacCmp_A', 'NCCmp_A', 'NDCmp_A', undefined]) assert.equal(formatearNumero(3, 123, codigo), '00003-00000123')
  assert.equal(formatearNumero(123456, 123456789, 'NDInt_Cmp'), '123456-123456789')
  const alta = await readFile(new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url), 'utf8')
  assert.match(alta, /padStart\(4, "0"\)\}-\$\{String\(Number\(numero\) \|\| 0\)\.padStart\(8, "0"\)/)
})

test('ordenamiento: primera pulsación, inversión y regreso a la primera página', () => {
  const base = { ...criteriosIniciales(HOY), pagina: 4 }
  assert.equal(describirOrden(base), 'Últimos ingresados')
  for (const [orden, primera] of [['emision', 'desc'], ['tipo', 'asc'], ['numero', 'desc'], ['proveedor', 'asc'], ['total', 'desc']]) {
    const una = ordenarPor(base, orden)
    assert.deepEqual([una.orden, una.direccion, una.pagina], [orden, primera, 1])
    assert.equal(ordenarPor(una, orden).direccion, primera === 'asc' ? 'desc' : 'asc')
  }
})

test('formato argentino, numeración completa y tipos del listado', () => {
  assert.equal(formatearFecha('2026-09-01'), '01/09/2026')
  assert.equal(formatearNumero(3, 123), '00003-00000123')
  assert.equal(formatearImporte('1234567.5'), '$ 1.234.567,50')
  assert.deepEqual(['FacCmp_A', 'NCCmp_B', 'NDCmp_C', 'NDInt_Cmp', 'NCInt_Cmp', 'RtoCmp', 'OrdPago'].filter((a) => esTipoDelListado({ descrip_abrev: a })),
    ['FacCmp_A', 'NCCmp_B', 'NDCmp_C', 'NDInt_Cmp', 'NCInt_Cmp'])
})

test('los criterios vigentes se recuperan sólo para el mismo usuario y empresa', () => {
  const vigentes = { ...criteriosIniciales(HOY), pagina: 3 }
  recordarCriterios('e1:u1', vigentes)
  assert.equal(criteriosRecordados('e1:u1'), vigentes)
  assert.equal(criteriosRecordados('e2:u1', HOY).pagina, 1)
})

test('la pestaña principal parte de la fecha descendente, conserva «Últimos ingresados» y los criterios al volver', () => {
  const inicial = criteriosRecordados('e9:u9', HOY)
  assert.deepEqual([inicial.orden, inicial.direccion, inicial.filtros.periodo, inicial.porPagina], ['emision', 'desc', 'ultimos30', 10])
  assert.deepEqual(inicial, criteriosComprobantes(HOY))
  assert.equal(describirOrden(inicial), 'Fecha (descendente)')
  assert.equal(describirOrden({ ...inicial, ...ORDEN_INICIAL }), 'Últimos ingresados')
  const vigentes = { filtros: { ...inicial.filtros, proveedor: 'uno', tipoId: 'anticipo', numero: '3-2' }, orden: 'total', direccion: 'asc', pagina: 2, porPagina: 25 }
  recordarCriterios('e9:u9', vigentes)
  assert.deepEqual(parametrosConsulta(criteriosRecordados('e9:u9')), {
    desde: '2026-02-04', hasta: '2026-03-05', proveedor: 'uno', tipo_id: 'anticipo', numero: '3-2', orden: 'total', direccion: 'asc', pagina: '2', por_pagina: '25',
  })
})

test('el mismo ID abre el detalle que corresponde a su origen', () => {
  assert.equal(rutaDetalle({ origen: 'comprobante', id: 1 }), '/comprobantes/1')
  assert.equal(rutaDetalle({ origen: 'pago', id: 1 }), '/comprobantes/pagos/1')
})

test('el servicio consulta sólo el listado y no expone errores internos', async () => {
  const anterior = globalThis.fetch
  const pedidos = []
  const responder = (cuerpo, status) => async (url) => { pedidos.push(String(url)); return new Response(JSON.stringify(cuerpo), { status }) }
  try {
    globalThis.fetch = responder({ ok: true, data: [], pendientes: [], paginacion: {} }, 200)
    await listarComprobantes({ orden: 'total' })
    assert.deepEqual(pedidos.map((url) => url.replace(/^.*\/api/, '')), ['/comprobantes?orden=total'])
    globalThis.fetch = responder({ ok: false, error: 'La fecha Desde no es válida.' }, 400)
    await assert.rejects(listarComprobantes({}), { message: 'La fecha Desde no es válida.' })
    globalThis.fetch = responder({ ok: false, error: 'detalle interno' }, 500)
    await assert.rejects(listarComprobantes({}), { message: 'No se pudieron consultar los comprobantes.' })
  } finally {
    globalThis.fetch = anterior
  }
})

// ── Vista ──
let servidor
let pintar
let Vista

before(async () => {
  const { createServer } = await import('vite')
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  servidor = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'silent',
  })
  Vista = await servidor.ssrLoadModule('/src/components/comprobantes/listado/ListadoComprobantesVista.jsx')
  pintar = (componente, props) => renderToStaticMarkup(createElement(componente, props))
})
after(async () => { await servidor?.close() })

const resultado = (consulta) => pintar(Vista.ResultadoComprobantes, { consulta, criterios: criteriosIniciales(HOY) })
const fila = { id: 1, fecha: '2026-09-01', tipo: 'Factura Compra A', punto_venta: 3, numero_comprobante: 45, proveedor: 'ACME', total: '1500' }

test('estados de carga, error y sin resultados', () => {
  assert.match(resultado({ cargando: true }), /Cargando comprobantes…/)
  const error = resultado({ error: 'No se pudieron consultar los comprobantes.' })
  assert.match(error, /No se pudieron consultar los comprobantes\.[\s\S]*Reintentar/)
  const vacio = resultado({ filas: [], paginacion: { pagina: 1, por_pagina: 10, total: 0, total_paginas: 1 } })
  assert.match(vacio, /No se encontraron comprobantes\./)
  assert.doesNotMatch(vacio, /<table/)
})

test('tabla y paginación', () => {
  const html = resultado({ filas: [fila], paginacion: { pagina: 2, por_pagina: 10, total: 11, total_paginas: 2 } })
  for (const texto of ['Fecha', 'Tipo', 'Número', 'Proveedor', 'Total', '01/09/2026', '00003-00000045', '$ 1.500,00', 'Mostrando 11–11 de 11 comprobantes', 'Página 2 de 2']) {
    assert.ok(html.includes(texto), texto)
  }
  const boton = (etiqueta) => new RegExp(`<button[^>]*disabled=""[^>]*>${etiqueta}<`)
  assert.match(html, boton('Siguiente ›'))
  assert.match(html, boton('Última »'))
  assert.doesNotMatch(html, boton('‹ Anterior'))
  assert.doesNotMatch(html, /APLICADA|NO_REQUIERE|PENDIENTE/)
})

test('órdenes y anticipos en la tabla: numeración, anulados y filtro Tipo', () => {
  const orden = { ...fila, origen: 'pago', tipo: 'Orden de Pago', tipo_codigo: 'OrdPago', punto_venta: 1, numero_comprobante: 1, anulado: true }
  const anticipo = { ...orden, id: 2, tipo: 'Anticipo', numero_comprobante: 2 }
  const html = resultado({ filas: [{ ...fila, origen: 'comprobante' }, orden, anticipo], paginacion: { pagina: 1, por_pagina: 10, total: 3, total_paginas: 1 } })
  for (const texto of ['0001-00000001', '0001-00000002', 'Anulada', 'Anulado']) assert.ok(html.includes(texto), texto)
  const filtros = pintar(Vista.FiltrosComprobantes, { filtros: filtrosIniciales(HOY), tipos: [{ id: 1, descripcion: 'Factura Compra A' }], etiquetaPeriodo: 'Período' })
  assert.match(filtros, /value="orden_pago"[^>]*>Orden de Pago<[\s\S]*value="anticipo"[^>]*>Anticipo</)
  assert.doesNotMatch(filtros, /Período de emisión/)
})

test('detalle de pago: datos registrados, medios, aplicaciones, movimientos y anulación, sin acciones', async () => {
  const { DatosPago } = await servidor.ssrLoadModule('/src/components/comprobantes/detalle/DetallePago.jsx')
  const { rotuloPago } = await servidor.ssrLoadModule('/src/components/comprobantes/detalle/detalleComprobante.js')
  const pago = {
    anticipo: false, estado: 'ANULADA', punto_venta: 1, numero_comprobante: 1, fecha: '2026-12-31', registrado_el: '2026-12-31T15:00:00.000Z', operador: 'Admin',
    proveedor: { razon_social: 'Alberdi', cuit: null }, tesoreria: 'Central', importe: '150', disponible: null, observaciones: null,
    medios: [{ id: 1, medio: 'TRANSFERENCIA', cuenta: 'Banco', referencia: 'REF-1', importe: '100' }],
    aplicaciones: [{ id: 1, fecha: '2026-12-31', importe: '100', reversion: null,
      credito: { tipo: 'NC Compra A', tipo_codigo: 'NCCmp_A', punto_venta: 9001, numero_comprobante: 1 }, debito: null }],
    movimientos: [{ id: 5, clase: 'EGRESO', sentido: 'SALIDA', fecha: '2026-12-31', cuenta: 'Banco', concepto: 'Orden de Pago', importe: '100' }],
    anulacion: { tipo: 'REGISTRO_ERRONEO', fecha: '2026-12-31', motivo: 'duplicada', usuario: 'Admin' },
  }
  assert.equal(rotuloPago(pago), 'Orden de Pago 0001-00000001')
  const html = pintar(DatosPago, { pago })
  for (const texto of ['Anulada', '$ 150,00', 'Transferencia', 'REF-1', 'NC Compra A 09001-00000001', 'Sin dato', 'Vigente', 'Egreso · Salida', 'Registro erróneo', 'duplicada']) {
    assert.ok(html.includes(texto), texto)
  }
  assert.doesNotMatch(html, /<button/)
  const anticipo = pintar(DatosPago, { pago: { ...pago, anticipo: true, estado: 'EJECUTADA', disponible: '89.5', anulacion: null, movimientos: [] } })
  for (const texto of ['Importe original', 'Disponible', '$ 89,50', 'Historial de aplicaciones']) assert.ok(anticipo.includes(texto), texto)
  assert.doesNotMatch(anticipo, /Movimientos de Tesorería|Anulación/)
  const router = await readFile(new URL('../src/router/AppRouter.jsx', import.meta.url), 'utf8')
  assert.match(router, /path="\/comprobantes\/pagos\/:id"[\s\S]{0,120}<DetallePago \/>/)
})

test('el detalle de pago se pide por su propia ruta y rechaza una respuesta incompleta', async () => {
  const anterior = globalThis.fetch
  const pedidos = []
  try {
    globalThis.fetch = async (ruta) => { pedidos.push(String(ruta)); return new Response(JSON.stringify({ ok: true, data: { proveedor: {} } }), { status: 200 }) }
    await assert.rejects(obtenerPago(7), { message: 'No se pudo consultar el pago.' })
    assert.deepEqual(pedidos.map((ruta) => ruta.replace(/^.*\/api/, '')), ['/comprobantes/pagos/7'])
  } finally {
    globalThis.fetch = anterior
  }
})

test('aviso de pendientes: sólo cuando existen', () => {
  assert.equal(pintar(Vista.AvisoPendientes, { pendientes: [] }), '')
  const html = pintar(Vista.AvisoPendientes, { pendientes: [fila] })
  assert.match(html, /bg-amber-50/)
  assert.match(html, /Comprobante pendiente de confirmación\./)
  assert.match(html, /SES volverá a verificar el resultado al iniciar un nuevo comprobante\./)
  assert.match(html, /Factura Compra A · 00003-00000045 · ACME · \$ 1\.500,00/)
})

test('una nota interna se muestra igual en la tabla y en el aviso', () => {
  const nota = { ...fila, tipo: 'ND Interna Compra', tipo_codigo: 'NDInt_Cmp' }
  const tabla = resultado({ filas: [nota], paginacion: { pagina: 1, por_pagina: 10, total: 1, total_paginas: 1 } })
  for (const html of [tabla, pintar(Vista.AvisoPendientes, { pendientes: [nota] })]) {
    assert.match(html, /(?<!0)0003-00000045/)
  }
})

test('una reconciliación con resueltos recarga el listado por su mecanismo de lectura', async () => {
  const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
  const router = await leer('../src/router/AppRouter.jsx')
  assert.match(router, /setAvisoPendientes\(data\.pendientes \|\| \[\]\)[\s\S]{0,200}if \(data\.resueltos\?\.length\) listadoRef\.current\?\.recargar\(\)/)
  assert.match(router, /<ListadoComprobantes\s+ref=\{listadoRef\}/)
  const listado = await leer('../src/components/comprobantes/listado/ListadoComprobantes.jsx')
  assert.match(listado, /useImperativeHandle\(ref, \(\) => \(\{ recargar: actualizar \}\)/)
})

test('Nuevo comprobante conserva sus verificaciones y el listado no reconcilia', async () => {
  const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
  const router = await leer('../src/router/AppRouter.jsx')
  assert.match(router, /<SESButton onClick=\{verificarPendientes\} disabled=\{verificandoPendientes\}>/)
  assert.match(router, /apiClient\('\/comprobantes\/reconciliar-pendientes'\)/)
  assert.match(router, /path="\/comprobantes\/nuevo"[\s\S]{0,120}<ComprobantesPage iniciarAlta \/>/)
  const listado = await leer('../src/components/comprobantes/listado/ListadoComprobantes.jsx')
  const servicio = await leer('../src/services/comprobantesService.js')
  assert.doesNotMatch(listado + servicio, /reconciliar-pendientes|\/sync|\/registrar/)
  assert.match(await leer('../src/components/ui/layout/SESLayout.jsx'), /to: "\/comprobantes\/nuevo"/)
})

test('historial de aplicaciones y acto sin orden: enlaces a comprobantes y actos, sin acciones de escritura', async () => {
  const { DatosActo } = await servidor.ssrLoadModule('/src/components/comprobantes/detalle/DetalleActo.jsx')
  const { rutaActo, rutaDocumento } = await servidor.ssrLoadModule('/src/components/comprobantes/aplicaciones/rutasAplicacion.js')
  assert.deepEqual(
    [rutaDocumento({ origen: 'comprobante', id: 4 }), rutaDocumento({ origen: 'pago', id: 4 }), rutaDocumento({ origen: 'pago', id: null })],
    ['/comprobantes/4', '/comprobantes/pagos/4', null],
  )
  assert.deepEqual([rutaActo({ tipo: 'orden', id: 2 }), rutaActo({ tipo: 'aplicacion', id: 'u' }), rutaActo(null)], ['/comprobantes/pagos/2', '/comprobantes/actos/u', null])

  const documento = (id, tipo, codigo, extra = {}) => ({ origen: 'comprobante', id, tipo, tipo_codigo: codigo, punto_venta: 9001, numero_comprobante: 1, ...extra })
  const acto = {
    id: 'u', proveedor: { razon_social: 'Alberdi', cuit: '30-1' }, fecha: '2026-12-31', estado: 'VIGENTE', importe: '42',
    aplicaciones: [{
      id: 1, fecha: '2026-12-31', importe: '42', operador: 'Admin', reversion: null, acto: { tipo: 'aplicacion', id: 'u' },
      credito: documento(7, 'NC Compra A', 'NCCmp_A'), debito: documento(8, 'Factura Compra A', 'FacCmp_A'),
    }],
  }
  const html = pintar(DatosActo, { acto })
  for (const texto of ['Alberdi', 'Vigente', '31/12/2026', '$ 42,00', 'NC Compra A 09001-00000001', 'Factura Compra A 09001-00000001', 'Admin']) assert.ok(html.includes(texto), texto)
  // Sólo los dos comprobantes son enlaces: el acto no se enlaza a sí mismo.
  assert.equal(html.match(/<button/g).length, 2)
  assert.doesNotMatch(html, /Revertir|Anular/)
  const router = await readFile(new URL('../src/router/AppRouter.jsx', import.meta.url), 'utf8')
  assert.match(router, /path="\/comprobantes\/actos\/:id"[\s\S]{0,120}<DetalleActo \/>/)
})
