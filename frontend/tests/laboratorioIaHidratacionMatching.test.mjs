import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  MOTIVOS_OMISION, aplicarRestauraciones, hidratarCorrecciones, resolverArticuloVisual, seleccionarRestauraciones,
} from '../src/components/laboratorioIa/hidratacionMatching.js'
import { articuloEfectivo, corregirMatchingLocal } from '../src/components/laboratorioIa/laboratorioIaEstado.js'
import { estadoPresentacion } from '../src/components/laboratorioIa/laboratorioIaPresentaciones.js'
import { crearSincronizadorPresentaciones } from '../src/components/laboratorioIa/sincronizadorPresentaciones.js'

// Laboratorio IA — recuperación del matching experimental tras F5 / reapertura (caso Lincoln: artículo SES 526, PACK x6).
// Sin red ni servidor real: fichas de artículos simuladas y servidor de presentaciones simulado.

const DOC = '11111111-1111-4111-8111-111111111111'
const ARTICULO = 526

// Renglón 1 sin artículo en el documento (el artículo lo asoció el operador en el laboratorio); renglón 2 con artículo productivo.
const matching = [
  { numeroLinea: 1, tipoLinea: 'ARTICULO', codigoProveedor: '1001', resolucionArticulo: { estado: 'PENDIENTE', articuloId: null } },
  { numeroLinea: 2, tipoLinea: 'ARTICULO', codigoProveedor: '1002', resolucionArticulo: { estado: 'RESUELTO', articuloId: 527, codigoSes: '527', descripcionSes: 'PEPSI' } },
  { numeroLinea: 3, tipoLinea: 'ARTICULO', codigoProveedor: '1003', resolucionArticulo: { estado: 'PENDIENTE', articuloId: null } },
]
const confirmada = (extra = {}) => ({
  numeroLinea: 1, articuloSesId: ARTICULO, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: 6, estado: 'CONFIRMADO',
  confirmadoEn: '2026-10-30T12:00:00.000Z', vigencia: { vigente: true, motivo: null }, ...extra,
})
const fichas = { 526: { articulos_id: 526, descripcion: 'GASEOSA PEPSI X 1.5LTS.', cod_ses: '526' }, 7705: { articulos_id: 7705, descripcion: 'OTRO' } }
const buscarPorId = async (articuloId) => ({ data: fichas[articuloId] == null ? [] : [fichas[articuloId]] })
const seleccion = (registros, correcciones = {}) => seleccionarRestauraciones({ matching, registros: Object.fromEntries(registros.map((r) => [r.numeroLinea, r])), correcciones })
const motivos = (resultado) => resultado.omitidos.map(({ numeroLinea, motivo }) => `${numeroLinea}:${motivo}`)

test('F5: el artículo 526 y PACK x6 confirmados y vigentes se restauran como corrección experimental', async () => {
  const registros = { 1: confirmada() }
  const { restauradas, omitidos } = await hidratarCorrecciones({ matching, registros, buscarPorId, proveedorId: 7 })
  assert.deepEqual(omitidos, [])
  assert.deepEqual(restauradas, { 1: { articuloId: 526, codigoSes: '526', descripcionSes: 'GASEOSA PEPSI X 1.5LTS.' } })
  // Con la corrección restaurada, el artículo efectivo es el 526 y la presentación sigue confirmada (PACK x6).
  const correcciones = aplicarRestauraciones({}, restauradas)
  const efectivo = articuloEfectivo(matching[0], correcciones)
  assert.deepEqual([efectivo.articuloId, efectivo.origen], [526, 'CORRECCION_LOCAL'])
  const estado = estadoPresentacion(registros[1], efectivo.articuloId)
  assert.deepEqual([estado.estado, estado.modoFacturacion, estado.unidadesPorPack, estado.advertencia], ['CONFIRMADO', 'PACK', 6, null])
  // Sin la restauración (comportamiento anterior) el renglón volvía a quedar sin artículo y pendiente.
  assert.equal(articuloEfectivo(matching[0], {}), null)
})

test('exclusiones: pendientes, sin verificar, invalidadas, evidencia modificada, sin huella y artículo inválido no se restauran', () => {
  const casos = [
    [confirmada({ estado: 'PENDIENTE' }), MOTIVOS_OMISION.NO_CONFIRMADA],
    [confirmada({ matchingCorrecto: false }), MOTIVOS_OMISION.MATCHING_NO_CONFIRMADO],
    [confirmada({ vigencia: { vigente: false, motivo: 'EVIDENCIA_CAMBIADA' } }), MOTIVOS_OMISION.NO_VIGENTE],
    [confirmada({ vigencia: { vigente: false, motivo: 'SIN_HUELLA_DE_EVIDENCIA' } }), MOTIVOS_OMISION.NO_VIGENTE],
    [confirmada({ vigencia: undefined }), MOTIVOS_OMISION.NO_VIGENTE],
    [confirmada({ articuloSesId: 0 }), MOTIVOS_OMISION.ARTICULO_INVALIDO],
    [confirmada({ articuloSesId: '526' }), MOTIVOS_OMISION.ARTICULO_INVALIDO],
    [confirmada({ articuloSesId: null }), MOTIVOS_OMISION.ARTICULO_INVALIDO],
    [confirmada({ numeroLinea: 99 }), MOTIVOS_OMISION.RENGLON_INEXISTENTE],
  ]
  for (const [registro, motivo] of casos) {
    const resultado = seleccion([registro])
    assert.deepEqual(resultado.candidatos, [], motivo)
    assert.deepEqual(motivos(resultado), [`${registro.numeroLinea}:${motivo}`])
  }
})

test('conflicto con el matching productivo: un artículo productivo distinto no se pisa; el mismo no necesita restauración', () => {
  const conflicto = seleccion([confirmada({ numeroLinea: 2, articuloSesId: ARTICULO })])
  assert.deepEqual(conflicto.candidatos, [])
  assert.deepEqual(motivos(conflicto), ['2:CONFLICTO_MATCHING_PRODUCTIVO'])
  const igual = seleccion([confirmada({ numeroLinea: 2, articuloSesId: 527 })])
  assert.deepEqual(igual, { candidatos: [], omitidos: [] })
  // Ya corregido en pantalla: no se toca.
  const yaCorregido = seleccion([confirmada()], { 1: { articuloId: 7705 } })
  assert.deepEqual(motivos(yaCorregido), ['1:YA_CORREGIDO'])
})

test('artículo inexistente o que no se puede resolver: no se restaura la asociación', async () => {
  const registros = { 1: confirmada({ articuloSesId: 999999 }), 3: confirmada({ numeroLinea: 3, articuloSesId: ARTICULO }) }
  const sinFicha = await hidratarCorrecciones({ matching, registros: { 1: registros[1] }, buscarPorId, proveedorId: 7 })
  assert.deepEqual(sinFicha.restauradas, {})
  assert.deepEqual(motivos(sinFicha), ['1:ARTICULO_NO_RESUELTO'])
  const conError = await hidratarCorrecciones({ matching, registros: { 3: registros[3] }, buscarPorId: async () => { throw new Error('Error al buscar artículo por ID') }, proveedorId: 7 })
  assert.deepEqual(conError.restauradas, {})
  assert.deepEqual(motivos(conError), ['3:ARTICULO_NO_RESUELTO'])
  assert.equal(await resolverArticuloVisual(526, { buscarPorId: async () => ({ data: [{ articulos_id: 111, descripcion: 'otro' }] }), proveedorId: 7 }), null, 'la ficha es de otro artículo')
  assert.equal(await resolverArticuloVisual(526, { buscarPorId: async () => ({}), proveedorId: 7 }), null)
  assert.equal(await resolverArticuloVisual(526, { buscarPorId: async () => ({ data: fichas[526] }), proveedorId: 7 }).then((a) => a.articuloId), 526, 'también acepta una ficha suelta')
  // Los renglones que sí se resuelven no dependen de los que fallan.
  const mezcla = await hidratarCorrecciones({ matching, registros, buscarPorId, proveedorId: 7 })
  assert.deepEqual(Object.keys(mezcla.restauradas), ['3'])
  assert.deepEqual(motivos(mezcla), ['1:ARTICULO_NO_RESUELTO'])
})

test('la hidratación asíncrona no pisa correcciones nuevas del operador', async () => {
  let abrir
  const compuerta = new Promise((resolve) => { abrir = resolve })
  const buscarLento = async (articuloId) => { await compuerta; return buscarPorId(articuloId) }
  const versionesInicio = {}
  const versiones = {}
  let correcciones = {}
  const hidratacion = hidratarCorrecciones({ matching, registros: { 1: confirmada() }, buscarPorId: buscarLento, proveedorId: 7 })
  // Mientras se resuelve la ficha, el operador asocia otro artículo en el renglón 1.
  versiones[1] = 1
  correcciones = corregirMatchingLocal(correcciones, 1, { articuloId: 7705, codigoSes: '7705', descripcionSes: 'OTRO' })
  abrir()
  const { restauradas } = await hidratacion
  assert.deepEqual(Object.keys(restauradas), ['1'], 'la restauración llegó tarde')
  // Por corrección existente...
  assert.equal(aplicarRestauraciones(correcciones, restauradas, { versionesInicio, versionesActuales: versiones })[1].articuloId, 7705)
  // ...y por versión cambiada aunque la corrección ya se haya deshecho (Deshacer cuenta como acción del operador).
  assert.deepEqual(aplicarRestauraciones({}, restauradas, { versionesInicio, versionesActuales: versiones }), {})
  // Sin acciones del operador, se aplica.
  assert.equal(aplicarRestauraciones({}, restauradas, { versionesInicio, versionesActuales: {} })[1].articuloId, 526)
  assert.deepEqual(aplicarRestauraciones({ 3: { articuloId: 1 } }, restauradas, {})[3], { articuloId: 1 }, 'las demás correcciones se conservan')
})

// Servidor de presentaciones simulado, con el mismo comportamiento que el backend aprobado.
const servidor = () => {
  const estado = { renglones: { 1: confirmada() }, invalidadas: [] }
  return {
    estado,
    api: {
      obtener: async () => ({ renglones: structuredClone(Object.values(estado.renglones)), invalidadas: structuredClone(estado.invalidadas) }),
      guardar: async () => ({}),
      cambiarArticulo: async (_doc, numeroLinea, articuloSesId) => {
        const previo = estado.renglones[numeroLinea]
        if (previo != null && previo.articuloSesId !== articuloSesId) {
          estado.invalidadas.push({ ...previo, invalidadaEn: 't', motivoInvalidacion: 'ARTICULO_CAMBIADO', articuloSesIdNuevo: articuloSesId })
          delete estado.renglones[numeroLinea]
        }
        return { invalidada: true, invalidadas: [] }
      },
    },
  }
}

test('compatibilidad con el sincronizador: reapertura restaura; si el operador cambió de artículo, la invalidación persiste y no se restaura', async () => {
  const remoto = servidor()
  // F5 / primera apertura: el sincronizador carga y la hidratación restaura el 526.
  const apertura = crearSincronizadorPresentaciones({ documentoId: DOC, api: remoto.api })
  await apertura.cargar()
  const { restauradas } = await hidratarCorrecciones({ matching, registros: apertura.obtenerEstado().registros, buscarPorId, proveedorId: 7 })
  assert.deepEqual(Object.keys(restauradas), ['1'])
  let correcciones = aplicarRestauraciones({}, restauradas)
  assert.equal(estadoPresentacion(apertura.obtenerEstado().registros[1], articuloEfectivo(matching[0], correcciones).articuloId).estado, 'CONFIRMADO')

  // El operador cambia el artículo: el servidor invalida (flujo existente) y el matching local se aplica al confirmar.
  await apertura.cambiarArticulo(1, 7705, () => { correcciones = corregirMatchingLocal(correcciones, 1, { articuloId: 7705, codigoSes: '7705', descripcionSes: 'OTRO' }) })
  assert.equal(apertura.obtenerEstado().registros[1], undefined)
  assert.equal(apertura.obtenerEstado().invalidadas[1].length, 1)

  // Segundo F5: la confirmación está invalidada, así que no se restaura nada, ni volviendo al artículo 526.
  const reapertura = crearSincronizadorPresentaciones({ documentoId: DOC, api: remoto.api })
  await reapertura.cargar()
  const segunda = await hidratarCorrecciones({ matching, registros: reapertura.obtenerEstado().registros, buscarPorId, proveedorId: 7 })
  assert.deepEqual(segunda, { restauradas: {}, omitidos: [] })
  assert.equal(articuloEfectivo(matching[0], {}), null)
})

test('pantalla: hidrata una sola vez tras cargar documento y presentaciones, registra las acciones del operador y tolera el doble montaje', async () => {
  const pagina = await readFile(new URL('../src/components/laboratorioIa/LaboratorioIaPage.jsx', import.meta.url), 'utf8')
  assert.ok(pagina.includes("import { aplicarRestauraciones, hidratarCorrecciones } from './hidratacionMatching'"))
  assert.ok(pagina.includes('contexto == null || !presentacionesCargadas || hidratadoRef.current === documentoId'))
  assert.ok(pagina.includes('buscarPorId: articulosService.buscarPorId'))
  assert.ok(pagina.includes('aplicarRestauraciones(actual, restauradas, { versionesInicio, versionesActuales })'))
  assert.equal(pagina.split('versionesRef.current[numeroLinea] = (versionesRef.current[numeroLinea] ?? 0) + 1').length - 1, 2, 'al corregir y al deshacer')
  assert.ok(pagina.includes('if (!terminado && hidratadoRef.current === documentoId) hidratadoRef.current = null'))
  // No introduce escrituras ni otro sistema de matching.
  assert.doesNotMatch(pagina, /method:|obtenerRevision|confirmarRevision/)
})
