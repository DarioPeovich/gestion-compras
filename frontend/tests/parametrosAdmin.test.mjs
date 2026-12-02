import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  agruparPorSeccion,
  calcularCambios,
  convertirEntrada,
  describirErrorGuardado,
  entradaInicial,
  puedeEditarse,
} from '../src/components/parametros/parametrosAdminLogica.js'
import {
  crearClienteParametrosAdminSes,
  crearClienteParametrosEmpresa,
  ParametrosServiceError,
} from '../src/services/parametrosService.js'

// Administración de parámetros (Etapa 2): lógica pura, servicio y estructura de la pantalla. Parámetros FICTICIOS.
const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8')
const V = '2026-12-02T10:00:00.000Z'
const P = (extra) => ({ nombre: 'N', descripcion: 'D', seccion: 'Pruebas', nivelAcceso: 'EMPRESA', estado: 'VALIDO', version: V, ...extra })
const ACTIVO = P({ clave: 'p.activo', tipo: 'booleano', valor: true })
const CANTIDAD = P({ clave: 'p.cantidad', tipo: 'entero', valor: 3 })
const TASA = P({ clave: 'p.tasa', tipo: 'decimal', valor: 21, seccion: 'Otra' })
const TEXTO = P({ clave: 'p.texto', tipo: 'texto', valor: 'hola' })
const MODO = P({ clave: 'p.modo', tipo: 'seleccion', opciones: ['A', 'B'], valor: 'A', seccion: 'Otra' })
const TODOS = [ACTIVO, CANTIDAD, TASA, TEXTO, MODO]

test('agrupa por sección en el orden del catálogo y sin perder parámetros', () => {
  const grupos = agruparPorSeccion(TODOS)
  assert.deepEqual(grupos.map((g) => [g.seccion, g.parametros.map((p) => p.clave)]), [['Pruebas', ['p.activo', 'p.cantidad', 'p.texto']], ['Otra', ['p.tasa', 'p.modo']]])
  assert.deepEqual(agruparPorSeccion([]), [])
  assert.equal(agruparPorSeccion([{ ...ACTIVO, seccion: undefined }])[0].seccion, 'General')
})

test('entrada inicial por tipo y edición sólo de parámetros inicializados', () => {
  assert.equal(entradaInicial(ACTIVO), true)
  assert.equal(entradaInicial(CANTIDAD), '3')
  assert.equal(entradaInicial(TASA), '21')
  assert.equal(entradaInicial(MODO), 'A')
  assert.equal(entradaInicial({ ...CANTIDAD, valor: null, estado: 'AUSENTE' }), '')
  assert.equal(puedeEditarse({ ...CANTIDAD, estado: 'AUSENTE' }), false, 'no se crean parámetros desde la administración')
  assert.equal(puedeEditarse({ ...CANTIDAD, estado: 'INVALIDO' }), true, 'un valor inválido se puede corregir')
})

test('convierte la entrada de cada tipo al valor tipado y rechaza lo que no se puede interpretar', () => {
  assert.deepEqual(convertirEntrada(ACTIVO, false), { ok: true, valor: false })
  assert.equal(convertirEntrada(ACTIVO, 'si').ok, false)
  assert.deepEqual(convertirEntrada(CANTIDAD, ' 7 '), { ok: true, valor: 7 })
  assert.deepEqual(convertirEntrada(CANTIDAD, '-2'), { ok: true, valor: -2 })
  for (const mala of ['', '2.5', 'abc', '1e3', '9'.repeat(20)]) assert.equal(convertirEntrada(CANTIDAD, mala).ok, false, mala)
  assert.deepEqual(convertirEntrada(TASA, '10,55'), { ok: true, valor: 10.55 })
  assert.deepEqual(convertirEntrada(TASA, '10.5'), { ok: true, valor: 10.5 })
  for (const mala of ['', ',5', '1,2,3', 'x', 'Infinity']) assert.equal(convertirEntrada(TASA, mala).ok, false, mala)
  assert.deepEqual(convertirEntrada(TEXTO, ''), { ok: true, valor: '' })
  assert.deepEqual(convertirEntrada(MODO, 'B'), { ok: true, valor: 'B' })
  assert.equal(convertirEntrada(MODO, 'C').ok, false)
})

test('calcula sólo los cambios reales con su versión; los errores locales impiden guardar y los ausentes se ignoran', () => {
  assert.deepEqual(calcularCambios(TODOS, {}), { cambios: [], errores: {} })
  assert.deepEqual(calcularCambios(TODOS, { 'p.cantidad': '3', 'p.activo': true }).cambios, [], 'un valor editado y vuelto al original no es un cambio')
  const { cambios, errores } = calcularCambios(TODOS, { 'p.cantidad': '5', 'p.tasa': '10,5', 'p.modo': 'B', 'p.activo': false, 'p.texto': 'x' })
  assert.deepEqual(cambios, [
    { clave: 'p.activo', valor: false, version: V },
    { clave: 'p.cantidad', valor: 5, version: V },
    { clave: 'p.tasa', valor: 10.5, version: V },
    { clave: 'p.texto', valor: 'x', version: V },
    { clave: 'p.modo', valor: 'B', version: V },
  ])
  assert.deepEqual(errores, {})
  const conError = calcularCambios(TODOS, { 'p.cantidad': 'abc', 'p.modo': 'B' })
  assert.deepEqual(Object.keys(conError.errores), ['p.cantidad'])
  assert.equal(calcularCambios([{ ...CANTIDAD, estado: 'AUSENTE', valor: null }], { 'p.cantidad': '4' }).cambios.length, 0)
  const invalido = { ...MODO, estado: 'INVALIDO', valor: 'ZZ' }
  assert.equal(calcularCambios([invalido], { 'p.modo': 'A' }).cambios.length, 1, 'un valor inválido se corrige aunque no coincida con el original')
})

test('describe los errores del servicio según el código estable del backend', () => {
  assert.equal(describirErrorGuardado(new ParametrosServiceError('x', { status: 409, code: 'PARAMETRO_MODIFICADO' })).conflicto, true)
  assert.equal(describirErrorGuardado(new ParametrosServiceError('Valor inválido para «p.cantidad»', { status: 422, code: 'PARAMETRO_VALOR_INVALIDO' })).mensaje, 'Valor inválido para «p.cantidad»')
  assert.match(describirErrorGuardado(new ParametrosServiceError('x', { status: 404 })).mensaje, /acceso/)
  assert.equal(describirErrorGuardado(new Error('boom')).conflicto, false)
})

const conFetch = async (fetchImpl, prueba) => {
  const anterior = globalThis.fetch
  globalThis.fetch = fetchImpl
  try { await prueba() } finally { globalThis.fetch = anterior }
}
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

test('servicio ADMIN_EMPRESA: lista y guarda sobre /parametros con valor y versión', async () => {
  const cliente = crearClienteParametrosEmpresa()
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/parametros')
    assert.equal(options.credentials, 'include')
    return json({ ok: true, parametros: [CANTIDAD] })
  }, async () => assert.deepEqual(await cliente.listar(), [CANTIDAD]))
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/parametros/p.cantidad')
    assert.equal(options.method, 'PUT')
    assert.deepEqual(JSON.parse(options.body), { valor: 5, version: V })
    return json({ ok: true, parametro: { clave: 'p.cantidad', valor: 5, version: '2026-12-02T10:00:01.000Z' } })
  }, async () => assert.equal((await cliente.guardar('p.cantidad', 5, V)).valor, 5))
})

test('servicio ADMIN_SES: la empresa seleccionada va en la ruta y se codifica', async () => {
  const cliente = crearClienteParametrosAdminSes('empresa-1')
  await conFetch(async (url) => {
    assert.equal(url, 'http://localhost:3001/api/admin/empresas/empresa-1/parametros')
    return json({ ok: true, parametros: [] })
  }, async () => assert.deepEqual(await cliente.listar(), []))
  await conFetch(async (url) => {
    assert.equal(url, 'http://localhost:3001/api/admin/empresas/a%2Fb/parametros/p.tasa')
    return json({ ok: true, parametro: {} })
  }, async () => { await crearClienteParametrosAdminSes('a/b').guardar('p.tasa', 1, V) })
})

test('servicio: conserva status y código del error del backend (conflicto, valor inválido)', async () => {
  const cliente = crearClienteParametrosEmpresa()
  await conFetch(async () => json({ ok: false, error: 'Modificado', code: 'PARAMETRO_MODIFICADO' }, 409), async () => {
    await assert.rejects(cliente.guardar('p.cantidad', 5, V), (e) => e instanceof ParametrosServiceError && e.status === 409 && e.code === 'PARAMETRO_MODIFICADO' && e.message === 'Modificado')
  })
  await conFetch(async () => new Response('<html>', { status: 502 }), async () => {
    await assert.rejects(cliente.listar(), (e) => e.status === 502 && /inválida/.test(e.message))
  })
})

test('la pantalla es única y dinámica: ambos roles la reutilizan y no hay controles de alta ni baja', () => {
  const panel = leer('../src/components/parametros/PanelParametros.jsx')
  const empresa = leer('../src/components/parametros/ParametrosEmpresaPage.jsx')
  const admin = leer('../src/components/admin/ParametrosAdmin.jsx')
  assert.match(empresa, /<PanelParametros/)
  assert.match(admin, /<PanelParametros/)
  assert.match(empresa, /crearClienteParametrosEmpresa/)
  assert.match(admin, /crearClienteParametrosAdminSes\(empresaId\)/)
  assert.doesNotMatch(panel, /'prueba\.|"prueba\./, 'ninguna clave fija: todo sale del catálogo del backend')
  assert.match(panel, /agruparPorSeccion/)
  for (const tipo of ['BOOLEANO', 'SELECCION']) assert.match(panel, new RegExp(`TIPOS\\.${tipo}`))
  assert.match(panel, /SESCheckbox/)
  assert.match(panel, /SESSelect/)
  assert.match(panel, /SESInput/)
  assert.match(panel, /Guardar cambios/)
  assert.doesNotMatch(panel, /Nuevo parámetro|Eliminar|Agregar parámetro|method: 'DELETE'|method: 'POST'/)
  assert.doesNotMatch(leer('../src/services/parametrosService.js'), /POST|DELETE/)
})

test('guardado explícito y concurrencia: nada se envía al editar; se guarda con la versión leída y se ofrece recargar ante un conflicto', () => {
  const panel = leer('../src/components/parametros/PanelParametros.jsx')
  assert.match(panel, /const guardar = async \(\) =>/)
  assert.match(panel, /onClick=\{guardar\}/)
  assert.doesNotMatch(panel, /onChange=\{[^}]*cliente\.guardar/, 'editar no guarda')
  assert.match(panel, /cliente\.guardar\(cambio\.clave, cambio\.valor, cambio\.version\)/)
  assert.match(panel, /Recargar valores/)
  assert.ok(panel.includes('deshabilitado={!editable || guardando}'))
})

test('navegación: ADMIN_EMPRESA ve Parámetros en su menú y ruta propia; ADMIN_SES, una sección en su administración', () => {
  const router = leer('../src/router/AppRouter.jsx')
  assert.match(router, /path="\/parametros"\s+element=\{\s+usuario\?\.rol === 'ADMIN_EMPRESA'/)
  const layout = leer('../src/components/ui/layout/SESLayout.jsx')
  assert.equal((layout.match(/<EnlaceParametros/g) ?? []).length, 2, 'menú de escritorio y móvil')
  assert.match(layout, /puedeAdministrarUsuarios && \(\s+<>[\s\S]*?<EnlaceParametros \/>/)
  const adminPage = leer('../src/components/admin/AdminPage.jsx')
  assert.match(adminPage, /seccion === 'parametros' && <ParametrosAdmin \/>/)
  assert.match(leer('../src/components/admin/ParametrosAdmin.jsx'), /disabled=\{!empresa\.activa\}/)
})
