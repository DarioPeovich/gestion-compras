import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { VERSION_ENTRADA_LABORATORIO_IA } from '../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { crearLaboratorioIaEntradaIntegral5Service } from '../src/services/laboratorioIaEntradaIntegral5Service.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { ARCHIVO_PRESENTACIONES_LABORATORIO_IA, crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, matchingFactura } from './helpers/laboratorioIaFactura.mjs'

// Laboratorio IA — Paso 2.1: construcción de LABORATORIO_IA_ENTRADA_2 desde las presentaciones confirmadas en el servidor.
// Directorios temporales, contexto y fichas simulados: sin base de datos, sin red y sin IA (el cliente de OpenAI lanzaría).

const EMPRESA_A = '11111111-1111-4111-8111-111111111111'
const EMPRESA_B = '22222222-2222-4222-8222-222222222222'
const OTRO_DOCUMENTO = '33333333-3333-4333-8333-333333333333'
// Renglones con artículo del documento de prueba (el 1 es un concepto de servicios): línea → artículo SES.
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }

const directorio = () => mkdtempSync(join(tmpdir(), 'lab-ia-entrada5-'))
const dbSoloLectura = () => new Proxy({}, {
  get: (_, tabla) => {
    if (tabla !== 'compras_proveedores') throw new Error(`acceso no permitido: ${String(tabla)}`)
    return { findUnique: async () => ({ hfsql_proveedores_id: 555 }) }
  },
})
const base = (empresaId = EMPRESA_A) => ({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId, windevApiUrl: 'http://windev.test' })
const sinIA = () => { throw new Error('la IA no debe consultarse en este paso') }

const armar = ({ dir, contexto = contextoFactura, llamadasFicha = [], fichas = (id) => [fichaWinDev(id)] } = {}) => {
  const contextoService = { obtenerContexto: async () => contexto() }
  const presentaciones = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => dir, ahora: () => new Date('2026-10-31T12:00:00.000Z') })
  const ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir })
  const interpretacion = crearLaboratorioIaInterpretacionService({
    contextoService,
    crearCliente: sinIA,
    obtenerConfig: sinIA,
    fetchImpl: async (url) => { llamadasFicha.push(String(url)); return { ok: true, json: async () => fichas(Number(String(url).split('/').pop())) } },
    ejecuciones,
  })
  const entradaIntegral5 = crearLaboratorioIaEntradaIntegral5Service({ contextoService, presentacionesService: presentaciones, interpretacionService: interpretacion })
  return { presentaciones, interpretacion, entradaIntegral5, ejecuciones }
}
const confirmar = (presentaciones, numeroLinea, extra = {}, empresaId = EMPRESA_A) => presentaciones.guardar({
  ...base(empresaId), numeroLinea,
  cuerpo: { articuloSesId: ARTICULOS[numeroLinea], confirmado: true, matchingCorrecto: true, modoFacturacion: 'UNIDAD', unidadesPorPack: null, ...extra },
})
const confirmarTodas = async (presentaciones) => {
  for (const numeroLinea of Object.keys(ARTICULOS).map(Number)) {
    await confirmar(presentaciones, numeroLinea, numeroLinea === 3 ? { modoFacturacion: 'PACK', unidadesPorPack: 12 } : {})
  }
}
const codigos = (resultado) => resultado.problemas.map(({ numeroLinea, codigo }) => `${numeroLinea}:${codigo}`)
const archivoDe = (dir, empresaId = EMPRESA_A, documentoId = DOCUMENTO_ID) => join(dir, empresaId, documentoId, ARCHIVO_PRESENTACIONES_LABORATORIO_IA)

test('1. con confirmaciones vigentes construye LABORATORIO_IA_ENTRADA_2 reutilizando la evidencia y el maestro de la entrada existente', async () => {
  const dir = directorio()
  const s = armar({ dir })
  await confirmarTodas(s.presentaciones)
  const resultado = await s.entradaIntegral5.preparar(base())
  assert.equal(resultado.preparada, true)
  assert.deepEqual(resultado.problemas, [])
  assert.deepEqual([resultado.requeridos, resultado.confirmados], [5, 5])
  const { entrada } = resultado
  assert.equal(entrada.version, 'LABORATORIO_IA_ENTRADA_2')
  assert.deepEqual(Object.keys(entrada).sort(), ['confirmadoPorOperador', 'conocidoPorSes', 'observadoEnDocumento', 'version'])
  assert.equal(entrada.confirmadoPorOperador.origen, 'PANTALLA_MATCHING_INTEGRAL_5')
  assert.equal(entrada.confirmadoPorOperador.documentoId, DOCUMENTO_ID)
  assert.deepEqual(entrada.confirmadoPorOperador.renglones, [
    { numeroLinea: 2, articuloSesId: 7703, modoFacturacion: 'UNIDAD', unidadesPorPackConfirmadas: null },
    { numeroLinea: 3, articuloSesId: 7705, modoFacturacion: 'PACK', unidadesPorPackConfirmadas: 12 },
    { numeroLinea: 4, articuloSesId: 7693, modoFacturacion: 'UNIDAD', unidadesPorPackConfirmadas: null },
    { numeroLinea: 5, articuloSesId: 12629, modoFacturacion: 'UNIDAD', unidadesPorPackConfirmadas: null },
    { numeroLinea: 6, articuloSesId: 7706, modoFacturacion: 'UNIDAD', unidadesPorPackConfirmadas: null },
  ])
  // Evidencia documental y maestro SES: idénticos a los de la entrada de la Etapa 2 con ese mismo matching (sin duplicar su lógica).
  const matching = matchingFactura().map(({ numeroLinea }) => ({ numeroLinea, articuloId: ARTICULOS[numeroLinea] ?? null }))
  const { entrada: etapa2 } = await s.interpretacion.prepararEntrada({ ...base(), cuerpo: { matching } })
  assert.equal(etapa2.version, VERSION_ENTRADA_LABORATORIO_IA)
  assert.deepEqual(entrada.observadoEnDocumento, etapa2.observadoEnDocumento)
  assert.deepEqual(entrada.conocidoPorSes, etapa2.conocidoPorSes)
  assert.equal(entrada.conocidoPorSes.articulosPorRenglon[0].articuloSesId, null, 'el concepto no tiene artículo')
  assert.equal(entrada.conocidoPorSes.articulosPorRenglon[1].maestro.disponible, true)
  assert.deepEqual(resultado.advertencias, [])
})

test('el navegador no aporta matching ni presentaciones: lo que envíe se ignora', async () => {
  const dir = directorio()
  const s = armar({ dir })
  await confirmarTodas(s.presentaciones)
  const limpio = await s.entradaIntegral5.preparar(base())
  const conCuerpo = await s.entradaIntegral5.preparar({ ...base(), cuerpo: { matching: [{ numeroLinea: 2, articuloId: 1 }], presentaciones: [{ numeroLinea: 2, modoFacturacion: 'PACK', unidadesPorPack: 99 }] } })
  assert.deepEqual(conCuerpo.entrada, limpio.entrada)
  assert.equal(conCuerpo.entrada.confirmadoPorOperador.renglones[0].articuloSesId, 7703)
})

test('2. matching pendiente: un renglón sin artículo SES y sin confirmación no permite preparar la entrada', async () => {
  const dir = directorio()
  const s = armar({ dir, contexto: () => { const c = contextoFactura(); Object.assign(c.matching[2], { resolucionArticulo: { estado: 'PENDIENTE', articuloId: null } }); return c } })
  for (const linea of [2, 4, 5, 6]) await confirmar(s.presentaciones, linea)
  const resultado = await s.entradaIntegral5.preparar(base())
  assert.equal(resultado.preparada, false)
  assert.equal(resultado.entrada, null, 'nunca una entrada parcial')
  assert.deepEqual(codigos(resultado), ['3:MATCHING_PENDIENTE'])
  assert.deepEqual([resultado.requeridos, resultado.confirmados], [5, 4])
})

test('3. presentación pendiente: sin confirmar o con un borrador no permite preparar', async () => {
  const dir = directorio()
  const s = armar({ dir })
  for (const linea of [2, 3, 4, 5]) await confirmar(s.presentaciones, linea)
  const sinConfirmar = await s.entradaIntegral5.preparar(base())
  assert.deepEqual(codigos(sinConfirmar), ['6:PRESENTACION_PENDIENTE'])
  assert.equal(sinConfirmar.entrada, null)
  await s.presentaciones.guardar({ ...base(), numeroLinea: 6, cuerpo: { articuloSesId: 7706, confirmado: false, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: null } })
  const borrador = await s.entradaIntegral5.preparar(base())
  assert.deepEqual(codigos(borrador), ['6:PRESENTACION_PENDIENTE'])
  // Matching sin verificar por el operador.
  await s.presentaciones.guardar({ ...base(), numeroLinea: 6, cuerpo: { articuloSesId: 7706, confirmado: false, matchingCorrecto: false, modoFacturacion: 'UNIDAD', unidadesPorPack: null } })
  assert.deepEqual(codigos(await s.entradaIntegral5.preparar(base())), ['6:MATCHING_PENDIENTE'])
})

test('4-5. confirmación invalidada o cambio de artículo: no se reutiliza hasta confirmar de nuevo', async () => {
  const dir = directorio()
  const s = armar({ dir })
  await confirmarTodas(s.presentaciones)
  await s.presentaciones.registrarCambioArticulo({ ...base(), numeroLinea: 4, cuerpo: { articuloSesId: 9999 } })
  const invalidada = await s.entradaIntegral5.preparar(base())
  assert.deepEqual(codigos(invalidada), ['4:CONFIRMACION_INVALIDADA'])
  assert.match(invalidada.problemas[0].mensaje, /se cambió el artículo SES/)
  assert.equal(invalidada.entrada, null)
  // Volver al artículo original no la reactiva.
  await s.presentaciones.registrarCambioArticulo({ ...base(), numeroLinea: 4, cuerpo: { articuloSesId: 7693 } })
  assert.deepEqual(codigos(await s.entradaIntegral5.preparar(base())), ['4:CONFIRMACION_INVALIDADA'])
  // Una confirmación nueva y explícita la repone, con el historial intacto.
  await confirmar(s.presentaciones, 4)
  const repuesta = await s.entradaIntegral5.preparar(base())
  assert.equal(repuesta.preparada, true)

  // Si el artículo del documento cambia después de confirmar, la confirmación experimental vigente sigue siendo la autoridad.
  const otroArticulo = armar({ dir, contexto: () => { const c = contextoFactura(); c.matching[1].resolucionArticulo.articuloId = 4242; return c } })
  const vigente = await otroArticulo.entradaIntegral5.preparar(base())
  assert.equal(vigente.preparada, true)
  assert.equal(vigente.entrada.confirmadoPorOperador.renglones[0].articuloSesId, 7703)
})

test('6. evidencia OCR modificada o confirmación sin huella: no se prepara', async () => {
  const dir = directorio()
  const s = armar({ dir })
  await confirmarTodas(s.presentaciones)
  const modificada = armar({ dir, contexto: () => { const c = contextoFactura(); c.evidencia.renglones.find((r) => r.numeroLinea === 5).celdas[1].valorImpreso = '777'; return c } })
  const resultado = await modificada.entradaIntegral5.preparar(base())
  assert.deepEqual(codigos(resultado), ['5:EVIDENCIA_OCR_MODIFICADA'])
  assert.equal(resultado.entrada, null)
  const lectura = armar({ dir, contexto: () => { const c = contextoFactura(); c.matching[2].cantidad = '55'; return c } })
  assert.deepEqual(codigos(await lectura.entradaIntegral5.preparar(base())), ['3:EVIDENCIA_OCR_MODIFICADA'])
  // Confirmación anterior al control de evidencia (sin huella).
  const guardado = JSON.parse(readFileSync(archivoDe(dir), 'utf8'))
  delete guardado.renglones[0].evidenciaRenglonSha256
  writeFileSync(archivoDe(dir), JSON.stringify(guardado))
  assert.deepEqual(codigos(await s.entradaIntegral5.preparar(base())), ['2:EVIDENCIA_OCR_NO_VERIFICABLE'])
})

test('7. aislamiento por empresa y documento; identidad documental incompatible', async () => {
  const dir = directorio()
  const s = armar({ dir })
  await confirmarTodas(s.presentaciones)
  // Otra empresa: no ve nada de las confirmaciones de la primera.
  const otraEmpresa = await s.entradaIntegral5.preparar(base(EMPRESA_B))
  assert.equal(otraEmpresa.preparada, false)
  assert.equal(otraEmpresa.problemas.length, 5)
  assert.ok(otraEmpresa.problemas.every(({ codigo }) => codigo === 'PRESENTACION_PENDIENTE'))
  assert.equal(JSON.stringify(otraEmpresa).includes('7693'), false, 'ningún dato de otra empresa en la respuesta')
  // Otro documento de la misma empresa: carpeta propia.
  const otroDoc = armar({ dir, contexto: () => { const c = contextoFactura(); c.documento.id = OTRO_DOCUMENTO; return c } })
  const deOtroDocumento = await otroDoc.entradaIntegral5.preparar({ ...base(), id: OTRO_DOCUMENTO })
  assert.equal(deOtroDocumento.preparada, false)
  // El archivo de otra factura copiado a la carpeta de ésta: identidad incompatible.
  mkdirSync(join(dir, EMPRESA_A, OTRO_DOCUMENTO), { recursive: true })
  copyFileSync(archivoDe(dir), archivoDe(dir, EMPRESA_A, OTRO_DOCUMENTO))
  const copiado = await otroDoc.entradaIntegral5.preparar({ ...base(), id: OTRO_DOCUMENTO })
  assert.deepEqual(codigos(copiado), ['null:IDENTIDAD_DOCUMENTAL_INCOMPATIBLE'])
  assert.equal(copiado.entrada, null)
  // El PDF registrado cambió (mismo documento): identidad incompatible.
  const otroPdf = armar({ dir, contexto: () => { const c = contextoFactura(); c.documento.pdfSha256 = 'f'.repeat(64); return c } })
  assert.deepEqual(codigos(await otroPdf.entradaIntegral5.preparar(base())), ['null:IDENTIDAD_DOCUMENTAL_INCOMPATIBLE'])
})

test('8. la entrada no contiene costos históricos, resultados de ejecuciones anteriores ni datos inventados', async () => {
  const dir = directorio()
  const s = armar({ dir })
  await confirmarTodas(s.presentaciones)
  // Una ejecución anterior con resultados económicos en el almacenamiento: no debe aparecer.
  await s.ejecuciones.crear({
    empresaId: EMPRESA_A, usuarioId: 'u', documento: { id: DOCUMENTO_ID },
    contenido: { configuracion: {}, entrada: { x: 1 }, resultadoAnterior: { precioCostoUnitarioSes: 'RESULTADO-IA-ANTERIOR', formula: 'cantidad*precio' } },
  })
  const { entrada } = await s.entradaIntegral5.preparar(base())
  const texto = JSON.stringify(entrada)
  assert.equal(texto.includes('RESULTADO-IA-ANTERIOR'), false)
  for (const prohibido of ['precio_costo', 'precio_costo_proveedor', 'utilidad', 'imp_interno', 'fecha_ultima_compra', 'respuestaOriginal', 'verificacion', 'derivaciones', 'condicionJs', 'precioCostoUnitarioSes', 'cantidadSes']) {
    assert.equal(texto.includes(`"${prohibido}`), false, prohibido)
  }
  // Maestro: sólo la lista blanca de la Etapa 2.
  const campos = Object.keys(entrada.conocidoPorSes.articulosPorRenglon[1].maestro).sort()
  assert.deepEqual(campos, ['alicuotaIva', 'codigoProveedorEnMaestro', 'descripcion', 'disponible', 'esCombustible', 'procedencia', 'relacionConProveedor', 'rubro', 'subrubro', 'unidadesPorPackCompra', 'unidadesPorPackVenta'])
  // El pack del maestro no completa la presentación: la confirmada es la del operador.
  assert.equal(entrada.confirmadoPorOperador.renglones[1].unidadesPorPackConfirmadas, 12)
  // Un maestro ilegible se informa, no se inventa.
  const sinFicha = crearLaboratorioIaEntradaIntegral5Service({
    contextoService: { obtenerContexto: async () => contextoFactura() },
    presentacionesService: s.presentaciones,
    interpretacionService: crearLaboratorioIaInterpretacionService({
      contextoService: { obtenerContexto: async () => contextoFactura() }, crearCliente: sinIA, obtenerConfig: sinIA, ejecuciones: s.ejecuciones,
      fetchImpl: async () => { throw new Error('WinDev caído') },
    }),
  })
  const degradada = await sinFicha.preparar(base())
  assert.equal(degradada.preparada, true)
  assert.equal(degradada.advertencias.length, 5)
  assert.ok(degradada.advertencias.every(({ codigo }) => codigo === 'MAESTRO_NO_DISPONIBLE'))
  assert.deepEqual(degradada.entrada.conocidoPorSes.articulosPorRenglon[1].maestro, { procedencia: 'MAESTRO_SES', disponible: false })
})

test('9. compatibilidad con INTEGRAL_3: la entrada y las ejecuciones existentes no cambian y preparar no consulta ni guarda nada', async () => {
  const dir = directorio()
  const llamadasFicha = []
  const s = armar({ dir, llamadasFicha })
  await confirmarTodas(s.presentaciones)
  const antes = readdirSync(join(dir, EMPRESA_A, DOCUMENTO_ID)).sort()
  const archivoAntes = readFileSync(archivoDe(dir), 'utf8')
  const resultado = await s.entradaIntegral5.preparar(base())
  assert.equal(resultado.preparada, true)
  // Sin IA (el cliente lanzaría), sin ejecuciones nuevas, sin escribir el archivo de presentaciones.
  assert.deepEqual(readdirSync(join(dir, EMPRESA_A, DOCUMENTO_ID)).sort(), antes)
  assert.equal(readFileSync(archivoDe(dir), 'utf8'), archivoAntes)
  assert.equal(llamadasFicha.length, 5, 'sólo lecturas de fichas del maestro')
  // El circuito activo sigue produciendo la entrada de la Etapa 2 (ENTRADA_1), sin confirmadoPorOperador.
  const etapa2 = (await s.interpretacion.prepararEntrada({ ...base(), cuerpo: { matching: matchingFactura() } })).entrada
  assert.equal(etapa2.version, 'LABORATORIO_IA_ENTRADA_1')
  assert.equal('confirmadoPorOperador' in etapa2, false)
  assert.deepEqual(await s.ejecuciones.listar({ empresaId: EMPRESA_A, documentoId: DOCUMENTO_ID }), [])
  // Un documento sin OCR V2 sigue rechazándose como en la Etapa 2.
  const sinOcr = crearLaboratorioIaEntradaIntegral5Service({ contextoService: { obtenerContexto: async () => ({ ...contextoFactura(), ocrV2: false }) }, presentacionesService: s.presentaciones, interpretacionService: s.interpretacion })
  await assert.rejects(sinOcr.preparar(base()), (error) => error.status === 422)
})

// ── Autoridad del matching experimental ────────────────────────────────────────────────────────────────────────────

const fichaDe = (articuloId, cambios) => ({ ...fichaWinDev(articuloId), ...cambios })
const FICHAS_A_B = (id) => {
  if (id === 7703) return [fichaDe(7703, { descripcion: 'PRODUCTO A', alicuota_iva: 10.5, pack_cantidad: 24, pack_compra: 12, artic_proveed_id: 'COD-A', rubro: 'Rubro A' })]
  if (id === 9001) return [fichaDe(7703, { descripcion: 'PRODUCTO A', alicuota_iva: 10.5 }), fichaDe(9001, { descripcion: 'PRODUCTO B', alicuota_iva: 21, pack_cantidad: 6, pack_compra: 3, artic_proveed_id: 'COD-B', rubro: 'Rubro B' })]
  return [fichaWinDev(id)]
}

test('matching productivo A → el operador confirma B: la entrada se prepara con B y con el maestro de B', async () => {
  const dir = directorio()
  const llamadasFicha = []
  const s = armar({ dir, llamadasFicha, fichas: FICHAS_A_B })
  for (const linea of [3, 4, 5, 6]) await confirmar(s.presentaciones, linea)
  // El documento trae A (7703) en el renglón 2; el operador confirma B (9001).
  await s.presentaciones.guardar({ ...base(), numeroLinea: 2, cuerpo: { articuloSesId: 9001, confirmado: true, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: 6 } })
  const resultado = await s.entradaIntegral5.preparar(base())
  assert.equal(resultado.preparada, true)
  assert.deepEqual(resultado.problemas, [])
  const confirmada = resultado.entrada.confirmadoPorOperador.renglones.find((r) => r.numeroLinea === 2)
  assert.deepEqual(confirmada, { numeroLinea: 2, articuloSesId: 9001, modoFacturacion: 'PACK', unidadesPorPackConfirmadas: 6 })
  const conocido = resultado.entrada.conocidoPorSes.articulosPorRenglon.find((r) => r.numeroLinea === 2)
  assert.equal(conocido.articuloSesId, 9001)
  assert.equal(conocido.origenAsociacion, 'CORRECCION_OPERADOR')
  // El maestro es el de B (no el de A, aunque la respuesta de WinDev para B traiga también la ficha de A).
  assert.deepEqual(
    { d: conocido.maestro.descripcion, iva: conocido.maestro.alicuotaIva, v: conocido.maestro.unidadesPorPackVenta, c: conocido.maestro.unidadesPorPackCompra, p: conocido.maestro.codigoProveedorEnMaestro, r: conocido.maestro.rubro },
    { d: 'PRODUCTO B', iva: '21', v: '6', c: '3', p: 'COD-B', r: 'Rubro B' },
  )
  assert.equal(llamadasFicha.some((url) => url.endsWith('/9001')), true)
  assert.equal(llamadasFicha.some((url) => url.endsWith('/7703')), false, 'la ficha del artículo productivo ni se pide')
  assert.equal(JSON.stringify(resultado.entrada).includes('PRODUCTO A'), false)
  // El matching productivo queda sólo como diagnóstico, fuera de la entrada.
  assert.deepEqual(resultado.referenciaMatchingProductivo, [{ numeroLinea: 2, articuloProductivoId: 7703, articuloConfirmadoId: 9001 }])
  assert.equal(JSON.stringify(resultado.entrada).includes('articuloProductivoId'), false)
})

test('si la ficha del artículo confirmado no se puede leer, no se usan los datos del artículo productivo', async () => {
  const dir = directorio()
  const s = armar({ dir, fichas: (id) => (id === 9001 ? [fichaDe(7703, { descripcion: 'PRODUCTO A' })] : [fichaWinDev(id)]) })
  for (const linea of [3, 4, 5, 6]) await confirmar(s.presentaciones, linea)
  await s.presentaciones.guardar({ ...base(), numeroLinea: 2, cuerpo: { articuloSesId: 9001, confirmado: true, matchingCorrecto: true, modoFacturacion: 'UNIDAD', unidadesPorPack: null } })
  const resultado = await s.entradaIntegral5.preparar(base())
  assert.equal(resultado.preparada, true)
  assert.deepEqual(resultado.entrada.conocidoPorSes.articulosPorRenglon.find((r) => r.numeroLinea === 2).maestro, { procedencia: 'MAESTRO_SES', disponible: false })
  assert.deepEqual(resultado.advertencias.map(({ numeroLinea, codigo }) => `${numeroLinea}:${codigo}`), ['2:MAESTRO_NO_DISPONIBLE'])
})

// ── Misma evidencia documental en la validación y en la entrada ────────────────────────────────────────────────────

// Cada lectura del documento (validación, presentaciones, entrada de la Etapa 2) devuelve la versión que indique `plan`.
const variantes = {
  A: () => contextoFactura(),
  celda: () => { const c = contextoFactura(); c.evidencia.renglones.find((r) => r.numeroLinea === 5).celdas[1].valorImpreso = '777'; return c },
  pie: () => { const c = contextoFactura(); c.evidencia.pie = { ...c.evidencia.pie, marcadorPosterior: 'OTRA-LECTURA' }; return c },
  comprobante: () => { const c = contextoFactura(); c.documento.comprobante.numero = 99999; return c },
  otroPdf: () => { const c = contextoFactura(); c.documento.pdfSha256 = 'e'.repeat(64); return c },
}
const lecturas = (plan) => { let n = 0; return () => variantes[plan[Math.min(n++, plan.length - 1)]]() }
const confirmadasConEvidenciaA = async () => {
  const dir = directorio()
  await confirmarTodas(armar({ dir }).presentaciones)
  return dir
}

test('misma evidencia: con las tres lecturas iguales se prepara', async () => {
  const dir = await confirmadasConEvidenciaA()
  const resultado = await armar({ dir, contexto: lecturas(['A', 'A', 'A']) }).entradaIntegral5.preparar(base())
  assert.equal(resultado.preparada, true)
})

test('misma evidencia: si la lectura que arma la entrada difiere de la validada (aunque luego vuelva a ser igual) no se devuelve entrada preparada', async () => {
  const dir = await confirmadasConEvidenciaA()
  // Validación (lecturas 1 y 2) con la evidencia A; la entrada (lectura 3) con otra versión que ya no cumple lo confirmado.
  for (const variante of ['pie', 'celda', 'comprobante']) {
    const resultado = await armar({ dir, contexto: lecturas(['A', 'A', variante, 'A']) }).entradaIntegral5.preparar(base())
    assert.equal(resultado.preparada, false, variante)
    assert.equal(resultado.entrada, null, variante)
    assert.deepEqual(resultado.problemas.map(({ codigo }) => codigo), ['EVIDENCIA_DOCUMENTAL_CAMBIO_DURANTE_LA_PREPARACION'], variante)
  }
})

test('misma evidencia: un cambio en la lectura de las confirmaciones, en la primera lectura o desde la segunda tampoco prepara la entrada', async () => {
  const dir = await confirmadasConEvidenciaA()
  const casos = [
    [['A', 'celda', 'A'], 'segunda lectura (confirmaciones)'],
    [['celda', 'A', 'A'], 'primera lectura (validación)'],
    [['A', 'celda', 'celda'], 'desde la segunda lectura'],
    [['A', 'A', 'pie', 'pie'], 'desde la tercera lectura, persistente'],
  ]
  for (const [plan, nombre] of casos) {
    const resultado = await armar({ dir, contexto: lecturas(plan) }).entradaIntegral5.preparar(base())
    assert.equal(resultado.preparada, false, nombre)
    assert.equal(resultado.entrada, null, nombre)
  }
  // Identidad: el PDF registrado cambió entre la validación y la lectura de las confirmaciones.
  const identidad = await armar({ dir, contexto: lecturas(['A', 'otroPdf', 'A']) }).entradaIntegral5.preparar(base())
  assert.equal(identidad.preparada, false)
  assert.deepEqual(identidad.problemas.map(({ codigo }) => codigo), ['IDENTIDAD_DOCUMENTAL_INCOMPATIBLE'])
})

test('misma identidad de PDF: PDF A, PDF A y PDF B (OCR idéntico) en la construcción de la entrada se rechaza; tres lecturas iguales se preparan', async () => {
  const dir = await confirmadasConEvidenciaA()
  // La lectura de la que sale la entrada final (la tercera) trae otro PDF con exactamente el mismo OCR.
  assert.deepEqual(variantes.otroPdf().evidencia, variantes.A().evidencia, 'mismo OCR')
  assert.notEqual(variantes.otroPdf().documento.pdfSha256, variantes.A().documento.pdfSha256)
  const rechazada = await armar({ dir, contexto: lecturas(['A', 'A', 'otroPdf']) }).entradaIntegral5.preparar(base())
  assert.equal(rechazada.preparada, false)
  assert.equal(rechazada.entrada, null)
  assert.deepEqual(rechazada.problemas.map(({ numeroLinea, codigo }) => `${numeroLinea}:${codigo}`), ['null:IDENTIDAD_DOCUMENTAL_INCOMPATIBLE'])
  assert.match(rechazada.problemas[0].mensaje, /PDF cambió durante la preparación/)
  // Tres lecturas con el mismo PDF y OCR: entrada preparada.
  const preparada = await armar({ dir, contexto: lecturas(['A', 'A', 'A']) }).entradaIntegral5.preparar(base())
  assert.equal(preparada.preparada, true)
  assert.notEqual(preparada.entrada, null)
  // La mayúscula/minúscula del hash no es un cambio de identidad.
  const mayusculas = await armar({ dir, contexto: (() => { let n = 0; return () => { const c = contextoFactura(); if (n++ === 2) c.documento.pdfSha256 = c.documento.pdfSha256.toUpperCase(); return c } })() }).entradaIntegral5.preparar(base())
  assert.equal(mayusculas.preparada, true)
})

test('la entrada existente (INTEGRAL_3) no cambia: prepararEntrada sigue devolviendo sólo { entrada }', async () => {
  const dir = directorio()
  const { interpretacion } = armar({ dir })
  const publica = await interpretacion.prepararEntrada({ ...base(), cuerpo: { matching: matchingFactura() } })
  assert.deepEqual(Object.keys(publica), ['entrada'])
  const conContexto = await interpretacion.prepararEntradaConContexto({ ...base(), cuerpo: { matching: matchingFactura() } })
  assert.deepEqual(Object.keys(conContexto).sort(), ['contexto', 'entrada'])
  assert.deepEqual(conContexto.entrada, publica.entrada)
  assert.equal(conContexto.contexto.documento.id, DOCUMENTO_ID)
})
