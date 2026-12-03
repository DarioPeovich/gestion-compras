import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  CLAVE_IVA_ALICUOTA_PREDETERMINADA as CLAVE,
  MOTIVOS_SIN_IVA_PREDETERMINADO as MOTIVOS,
  mensajeSinIvaPredeterminado,
  resolverIvaPredeterminado,
  sinTipoIvaSeleccionado,
} from '../src/components/comprobantes/nuevoComprobanteCalculosVisuales.js'
import { obtenerContextoEmpresa } from '../src/services/authService.js'

// Etapa 3.1: alícuota de IVA predeterminada tomada de la parametrización de la empresa. Sin valor de contingencia: no hay 21 % ni «el primero del catálogo».
const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const CERO = { ivaTiposID: 31, alicuota: '0.00' }
const DIEZ = { ivaTiposID: 32, alicuota: 10.5 }
const VEINTIUNO = { ivaTiposID: 33, alicuota: '21.000000' }
const CATALOGO = [CERO, DIEZ, VEINTIUNO, { ivaTiposID: 34, alicuota: 27 }]
const con = (valor) => ({ [CLAVE]: valor })

test('la alícuota configurada se busca por PORCENTAJE (no por identificador) en el catálogo de la empresa', () => {
  assert.equal(resolverIvaPredeterminado(CATALOGO, con('21')).tipo, VEINTIUNO)
  assert.equal(resolverIvaPredeterminado(CATALOGO, con('10.5')).tipo, DIEZ)
  assert.equal(resolverIvaPredeterminado([{ ivaTiposID: 8, alicuota: '21.00' }, CERO], con('21')).tipo.ivaTiposID, 8)
  assert.equal(resolverIvaPredeterminado(CATALOGO, con('27')).motivo, null)
})

test('el 0 % configurado expresamente es un tipo seleccionado, distinto de «sin seleccionar»', () => {
  const cero = resolverIvaPredeterminado(CATALOGO, con('0'))
  assert.equal(cero.tipo, CERO)
  assert.equal(sinTipoIvaSeleccionado({ iva_tipo_id: String(cero.tipo.ivaTiposID), alicuota: 0 }), false)
  assert.equal(sinTipoIvaSeleccionado({ iva_tipo_id: '', alicuota: 0 }), true)
  assert.equal(sinTipoIvaSeleccionado({ iva_tipo_id: null }), true)
  assert.equal(sinTipoIvaSeleccionado({}), true)
  assert.equal(sinTipoIvaSeleccionado({ iva_tipo_id: 0 }), false, 'un identificador 0 existente sería un tipo elegido')
})

test('sin parámetro disponible no se selecciona nada: ni el 21 % ni el primero del catálogo', () => {
  for (const parametros of [null, undefined, {}, con(undefined), con(null), con(''), con('  '), con(21), con('abc')]) {
    const resultado = resolverIvaPredeterminado(CATALOGO, parametros)
    assert.equal(resultado.tipo, null, JSON.stringify(parametros))
    assert.equal(resultado.motivo, MOTIVOS.NO_DISPONIBLE)
  }
  assert.equal(resolverIvaPredeterminado([], con('21')).tipo, null)
})

test('una alícuota configurada que no existe en el catálogo no se reemplaza por otra', () => {
  const resultado = resolverIvaPredeterminado([CERO, DIEZ], con('21'))
  assert.equal(resultado.tipo, null)
  assert.equal(resultado.motivo, MOTIVOS.SIN_COINCIDENCIA)
  assert.equal(resultado.alicuota, '21')
  assert.equal(resolverIvaPredeterminado([CERO, VEINTIUNO], con('5')).tipo, null)
  assert.equal(resolverIvaPredeterminado([DIEZ], con('10.4')).tipo, null, 'sin tolerancia: sólo coincide el mismo porcentaje')
})

test('los avisos al operador distinguen «no disponible» de «sin coincidencia» e indican seleccionar manualmente', () => {
  assert.match(mensajeSinIvaPredeterminado({ motivo: MOTIVOS.NO_DISPONIBLE, alicuota: null }), /No se pudo obtener.*manualmente/)
  const sinCoincidencia = mensajeSinIvaPredeterminado({ motivo: MOTIVOS.SIN_COINCIDENCIA, alicuota: '21' })
  assert.match(sinCoincidencia, /\(21 %\).*no existe en el catálogo.*manualmente/)
})

test('NuevoComprobante: sin 21 fijo ni «primero del catálogo»; las tres altas usan el parámetro y avisan; los registros sin tipo se bloquean', () => {
  const nuevo = leer('../src/components/comprobantes/NuevoComprobante.jsx')
  assert.doesNotMatch(nuevo, /tipoIvaPredeterminado/)
  assert.doesNotMatch(nuevo, /tiposIva\[0\]/, 'no se elige la primera alícuota del catálogo')
  assert.doesNotMatch(nuevo, /alicuota:\s*21\b|\) - 21\b|-\s*21\)/, 'no queda el 21 % fijo')
  assert.equal(nuevo.split('ivaDeFilaNueva()').length - 1, 3, 'fila inicial del modo simplificado, «Agregar alícuota» y concepto manual')
  assert.match(nuevo, /useContext\(AuthContext\)\?\.empresa\?\.parametros/)
  assert.match(nuevo, /type: "warning"/)
  assert.match(nuevo, /validarTipoIvaSeleccionado\(errs\);/)
  assert.match(nuevo, /Hay conceptos manuales sin tipo de IVA seleccionado/)
  assert.match(nuevo, /Seleccioná el tipo de IVA de cada fila con importe/)
  // El 0 % elegido expresamente no es «sin seleccionar»: la validación usa el identificador de tipo, no la alícuota.
  assert.ok(nuevo.includes('sinTipoIvaSeleccionado(i)') && nuevo.includes('sinTipoIvaSeleccionado(f)'))
})

test('los selectores de IVA muestran «Seleccionar IVA» (deshabilitado) mientras no hay tipo elegido, en vez de aparentar la primera alícuota', () => {
  const items = leer('../src/components/comprobantes/SESItemsFactura.jsx')
  const resumen = leer('../src/components/comprobantes/SESResumenSection.jsx')
  assert.match(items, /<option value="" disabled>/)
  assert.match(items, /Seleccionar IVA/)
  assert.match(resumen, /!f\.iva_tipo_id && <option value="" disabled>Seleccionar IVA<\/option>/)
})

test('el IVA de artículos existentes y de comprobantes del OCR no depende del parámetro (se resuelve por ficha o por alícuota documental)', () => {
  for (const ruta of [
    '../src/services/adaptadorDocumentoComprobante.js',
    '../src/services/adaptadorLaboratorio2Comprobante.js',
    '../src/services/precargaLaboratorio2ComprobanteService.js',
    '../src/components/comprobantes/nuevoComprobantePrecarga.js',
    '../src/components/facturasIa/RevisionFacturaPage.jsx',
    '../src/components/labo2/labo2ReviewEstado.js',
  ]) {
    const fuente = leer(ruta)
    assert.doesNotMatch(fuente, /resolverIvaPredeterminado|CLAVE_IVA_ALICUOTA_PREDETERMINADA|iva_alicuota_predeterminada|ivaDeFilaNueva/, ruta)
  }
  assert.doesNotMatch(leer('../src/components/comprobantes/SESItemsFactura.jsx'), /resolverIvaPredeterminado|ivaPredeterminado/, 'el alta de artículos usa el IVA de su ficha')
})

const conRespuesta = async (cuerpo, prueba) => {
  const anterior = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'Content-Type': 'application/json' } })
  try { await prueba() } finally { globalThis.fetch = anterior }
}
const EMPRESA = { id: 'e1', razonSocial: 'Empresa', cuit: '30700000001', postgresDatabase: 'bd', windevApiUrl: 'http://e.test' }

test('el contexto de la empresa entrega los valores de la parametrización o null cuando no están disponibles', async () => {
  await conRespuesta({ empresa: EMPRESA, parametros: con('21') }, async () => assert.deepEqual((await obtenerContextoEmpresa()).parametros, con('21')))
  await conRespuesta({ empresa: EMPRESA, parametros: null, parametrosError: 'PARAMETROS_ALMACEN_NO_DISPONIBLE' }, async () => assert.equal((await obtenerContextoEmpresa()).parametros, null))
  await conRespuesta({ empresa: EMPRESA }, async () => assert.equal((await obtenerContextoEmpresa()).parametros, null, 'servidor sin parametrización'))
  await conRespuesta({ empresa: EMPRESA, parametros: ['21'] }, async () => assert.equal((await obtenerContextoEmpresa()).parametros, null))
  await conRespuesta({ empresa: EMPRESA, parametros: con('21') }, async () => {
    const contexto = await obtenerContextoEmpresa()
    assert.deepEqual(Object.keys(contexto).sort(), ['cuit', 'id', 'parametros', 'razonSocial'])
  })
})

test('administración: una selección sin opciones consultables no se edita; un valor fuera del catálogo se informa sin reemplazarse', async () => {
  const { puedeEditarse } = await import('../src/components/parametros/parametrosAdminLogica.js')
  const base = { clave: CLAVE, tipo: 'seleccion', estado: 'VALIDO', valor: '21' }
  assert.equal(puedeEditarse({ ...base, opciones: ['0', '21'] }), true)
  assert.equal(puedeEditarse({ ...base, opciones: null, opcionesError: 'PARAMETRO_OPCIONES_NO_DISPONIBLES' }), false)
  assert.equal(puedeEditarse({ ...base, opciones: ['0'], fueraDeOpciones: true }), true, 'se puede elegir una opción vigente')
  const panel = leer('../src/components/parametros/PanelParametros.jsx')
  assert.match(panel, /No se pudo consultar el catálogo de opciones de la empresa/)
  assert.match(panel, /ya no existe en el catálogo de la empresa. No se reemplazó/)
})
