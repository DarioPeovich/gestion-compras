import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { analizarPieFiscal } from '../src/domain/laboratorioIa/contratoCompacta2.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../../frontend/src/services/adaptadorLaboratorio2Comprobante.js'
import { crearLaboratorio2Service } from '../src/services/laboratorio2Service.js'
import { restablecerClasificacionRenglones } from '../src/services/laboratorio2HidratacionService.js'
import { DocumentosComprasError } from '../src/services/documentosComprasService.js'

// La evidencia que recibe la IA (construirEvidenciaIntegral) omite a propósito la clasificación ARTICULO / CONCEPTO de cada renglón, de modo que una
// ejecución guardada no la trae y el adaptador hacia NuevoComprobante rechazaba el renglón CONCEPTO (p. ej. un flete). Se restablece SOLO desde la
// clasificación (`tipoLinea`) que SES ya tiene en el documento, con correspondencia exacta de la evidencia impresa. Sin OpenAI, sin base, sin escrituras.

const EMPRESA = '603a6243-4c30-469d-a321-0f06fa0dbe7f'
const DOC = 'd2479e39-43bd-458f-859c-63dede2833dd'
const PDF = 'c'.repeat(64)

const renglonImpreso = (numeroLinea, descripcion, cantidad) => ({
  numeroLinea, descripcionImpresa: descripcion, unidadImpresa: null, cantidadImpresa: cantidad,
  celdas: [{ ordenColumna: 1, valorImpreso: descripcion, valorNumerico: null }, { ordenColumna: 2, valorImpreso: cantidad, valorNumerico: cantidad }],
})
const evidencia = () => [renglonImpreso(1, 'Flete Zona 5', '45772.000'), renglonImpreso(2, 'Gasoil', '7005.000')]
const entrada = ({ articuloConcepto = null } = {}) => ({
  confirmadoPorOperador: { documentoId: DOC, renglones: [{ numeroLinea: 2, articuloSesId: 6, packCompraConfirmadoRevision: '1.000000' }] },
  observadoEnDocumento: { renglones: evidencia().map((renglon) => ({ ...renglon, codigoImpreso: null })) },
  conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: articuloConcepto, maestro: null }, { numeroLinea: 2, articuloSesId: 6, maestro: null }] },
})
const fuente = (extra = {}) => ({ ejecucionId: 'e1', entrada: entrada(), respuesta: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_2' }, ...extra })
const contexto = (tipos = { 1: 'CONCEPTO', 2: 'ARTICULO' }, renglones = evidencia()) => ({
  documento: { id: DOC, pdfSha256: PDF },
  matching: Object.entries(tipos).map(([numeroLinea, tipoLinea]) => ({ numeroLinea: Number(numeroLinea), tipoLinea })),
  evidencia: { renglones },
})
const clasificaciones = (resultado) => resultado.entrada.observadoEnDocumento.renglones.map((renglon) => [renglon.numeroLinea, renglon.clasificacion])

test('restablece CONCEPTO y ARTICULO desde la clasificación de SES, sin tocar la ejecución guardada', () => {
  const original = fuente()
  const copia = structuredClone(original)
  const resultado = restablecerClasificacionRenglones({ fuente: original, contexto: contexto() })
  assert.deepEqual(clasificaciones(resultado), [[1, 'CONCEPTO'], [2, 'ARTICULO']])
  assert.deepEqual(original, copia, 'la fuente original no se modifica')
  assert.equal(resultado.respuesta, original.respuesta, 'la respuesta de la IA se conserva tal cual')
})

test('no se infiere nada: sin clasificación de SES, sin contexto o con una clasificación ya presente la fuente no cambia', () => {
  const base = fuente()
  assert.equal(restablecerClasificacionRenglones({ fuente: base, contexto: undefined }), base)
  assert.equal(restablecerClasificacionRenglones({ fuente: base, contexto: { documento: {}, matching: [{ numeroLinea: 1, tipoLinea: null }, { numeroLinea: 2 }], evidencia: { renglones: evidencia() } } }), base)
  // El renglón 1 no tiene artículo, pero eso no lo convierte en CONCEPTO.
  assert.equal(restablecerClasificacionRenglones({ fuente: base, contexto: contexto({ 2: 'ARTICULO' }) }).entrada.observadoEnDocumento.renglones[0].clasificacion, undefined)
  // Una clasificación ya presente no se pisa.
  const conClasificacion = fuente({ entrada: { ...entrada(), observadoEnDocumento: { renglones: evidencia().map((renglon) => ({ ...renglon, clasificacion: 'ARTICULO' })) } } })
  assert.equal(restablecerClasificacionRenglones({ fuente: conClasificacion, contexto: contexto() }), conClasificacion)
})

test('CONCEPTO exige correspondencia exacta de la evidencia impresa: si cambió, la ejecución quedó desactualizada', () => {
  const cambiada = evidencia()
  cambiada[0] = { ...cambiada[0], descripcionImpresa: 'Flete Zona 6' }
  assert.throws(() => restablecerClasificacionRenglones({ fuente: fuente(), contexto: contexto(undefined, cambiada) }),
    (error) => error instanceof DocumentosComprasError && error.code === 'LABO2_EJECUCION_DESACTUALIZADA' && error.status === 409)
  const sinRenglon = evidencia().slice(1)
  assert.throws(() => restablecerClasificacionRenglones({ fuente: fuente(), contexto: contexto(undefined, sinRenglon) }), { code: 'LABO2_EJECUCION_DESACTUALIZADA' })
})

test('un CONCEPTO con artículo SES o Pack Compra en la ejecución se rechaza: no se inventa un artículo para un concepto', () => {
  assert.throws(() => restablecerClasificacionRenglones({ fuente: fuente({ entrada: entrada({ articuloConcepto: 99 }) }), contexto: contexto() }),
    (error) => error instanceof DocumentosComprasError && error.code === 'LABO2_CLASIFICACION_INCONSISTENTE' && error.status === 409)
  const conPack = entrada()
  conPack.confirmadoPorOperador.renglones.push({ numeroLinea: 1, articuloSesId: null, packCompraConfirmadoRevision: '1.000000' })
  assert.throws(() => restablecerClasificacionRenglones({ fuente: fuente({ entrada: conPack }), contexto: contexto() }), { code: 'LABO2_CLASIFICACION_INCONSISTENTE' })
})

test('un renglón ARTICULO con evidencia distinta no recibe clasificación (no se agrega rechazo nuevo)', () => {
  const cambiada = evidencia()
  cambiada[1] = { ...cambiada[1], cantidadImpresa: '1.000' }
  const resultado = restablecerClasificacionRenglones({ fuente: fuente(), contexto: contexto(undefined, cambiada) })
  assert.deepEqual(clasificaciones(resultado), [[1, 'CONCEPTO'], [2, undefined]])
})

test('fuenteHidratacion del servicio entrega la ejecución COMPACTA_2 con su clasificación restablecida, sin IA ni escrituras', async () => {
  const registro = {
    ejecucionId: 'e2', estado: 'COMPLETADA', creadaEn: '2026-11-18T20:45:00.000Z',
    documento: { id: DOC, proveedorImpreso: { razonSocial: 'Proveedor' } },
    versiones: { instrucciones: 'LABORATORIO_2_PROMPT_7_VOCABULARIO', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', pdfSha256: PDF },
    estructura: { valida: true, cobertura: { completa: true } },
    metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low' },
    entrada: entrada(),
    respuestaOriginal: { json: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', renglones: [], pieFiscal: { totalImpreso: null, origenTotal: 'INCIERTO', conceptos: [], incertidumbres: [] }, observaciones: [] } },
  }
  let consultas = 0
  const servicio = crearLaboratorio2Service({
    contextoService: { obtenerContexto: async () => contexto() },
    ejecuciones: { listar: async () => [registro] },
    presentacionesService: { obtener: async () => ({ renglones: [{ numeroLinea: 2, articuloSesId: 6, matchingCorrecto: true, packCompraConfirmadoRevision: '1.000000', vigencia: { vigente: true } }] }) },
    crearCliente: () => { consultas += 1; throw new Error('no debe consultar la IA') },
  })
  const resultado = await servicio.fuenteHidratacion({ db: { $queryRaw: async () => [{ id: 7 }] }, id: DOC, empresaId: EMPRESA })
  assert.equal(resultado.ejecucionId, 'e2')
  assert.deepEqual(clasificaciones(resultado), [[1, 'CONCEPTO'], [2, 'ARTICULO']])
  assert.equal(registro.entrada.observadoEnDocumento.renglones[0].clasificacion, undefined, 'lo guardado no se modifica')
  assert.equal(consultas, 0)
})

// ───────── Ejecuciones reales guardadas (sólo lectura; se omiten si no están en este equipo) ─────────
const RAIZ = path.join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2', EMPRESA)
const leer = async (documento, ejecucion) => {
  const archivo = path.join(RAIZ, documento, `${ejecucion}.json`)
  return existsSync(archivo) ? JSON.parse(await readFile(archivo, 'utf8')) : null
}
const TIPOS_IVA = [0, 2.5, 5, 10.5, 21, 27].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const TIPO = { id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }

const fuenteReal = (registro) => ({ caso: 'real', ejecucionId: registro.ejecucionId, metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, entrada: registro.entrada, respuesta: registro.respuestaOriginal.json, verificacionSes: { pieFiscal: analizarPieFiscal({ json: registro.respuestaOriginal.json }) } })
// La clasificación de SES se reconstruye de lo que el propio documento sabe: tipos conocidos por número de renglón.
const contextoReal = (registro, tipos) => ({
  matching: registro.entrada.observadoEnDocumento.renglones.map((renglon) => ({ numeroLinea: renglon.numeroLinea, tipoLinea: tipos[renglon.numeroLinea] ?? 'ARTICULO' })),
  evidencia: { renglones: registro.entrada.observadoEnDocumento.renglones.map(({ codigoImpreso, ...renglon }) => renglon) },
})
const dtoReal = (fuenteDto, registro, total) => {
  const fichas = Object.fromEntries(fuenteDto.entrada.conocidoPorSes.articulosPorRenglon.filter((item) => item.articuloSesId != null).map((item) => [item.articuloSesId, {
    articulos_id: item.articuloSesId, descripcion: item.maestro?.descripcion ?? `Artículo ${item.articuloSesId}`, cod_ses: String(item.articuloSesId),
    es_combustible: item.maestro?.esCombustible ?? false, alicuota_iva: item.maestro?.alicuotaIva ?? null, precio_costo: 1, relacion_existe: true, pack_compra: '1.000000',
  }]))
  return crearDtoNuevoComprobanteDesdeLaboratorio2({
    fuente: fuenteDto, documento: { id: registro.documento.id, comprobante: { letra: 'A', fechaEmision: '2026-09-01', total } },
    proveedor: { id: 1, razon_social: 'Proveedor', cuit: '30-00000000-0' }, articulosPorId: fichas, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: [], tributosRoles: [], ahora: new Date('2026-11-18'),
  })
}

test('Trafigura A 01111-00197635 (COMPACTA_2 guardada sin clasificación): el flete se recupera como CONCEPTO (-99) con los valores de Terra intactos', async (t) => {
  const registro = await leer('d2479e39-43bd-458f-859c-63dede2833dd', 'ee6d9cb4-6b82-440d-b3cc-fb22afc69cce')
  if (registro == null) return t.skip('ejecución guardada de Trafigura no disponible en esta máquina')
  assert.equal(registro.entrada.observadoEnDocumento.renglones.every((renglon) => renglon.clasificacion === undefined), true, 'la ejecución no persistió la clasificación')
  const total = registro.respuestaOriginal.json.pieFiscal.totalImpreso
  // Sin restablecer: la falla observada.
  assert.throws(() => dtoReal(fuenteReal(registro), registro, total), /Renglón 1|renglón 1/i)
  // Con la clasificación de SES (renglón 1 = CONCEPTO, 2 a 4 = ARTICULO).
  const restablecida = restablecerClasificacionRenglones({ fuente: fuenteReal(registro), contexto: contextoReal(registro, { 1: 'CONCEPTO' }) })
  assert.deepEqual(clasificaciones(restablecida), [[1, 'CONCEPTO'], [2, 'ARTICULO'], [3, 'ARTICULO'], [4, 'ARTICULO']])
  const dto = dtoReal(restablecida, registro, total)
  const [flete, ...articulos] = dto.formulario.items
  assert.equal(flete.hfsql_articulos_id, -99, '«Otro concepto»')
  assert.equal(flete.descripcion, 'Flete Zona 5')
  assert.equal(flete.cantidad, 45772)
  assert.equal(flete.precio_costo, 60.4)
  assert.equal(flete.cod_ses, null)
  assert.equal(registro.respuestaOriginal.json.renglones[0].netoLinea, '2764628.80', 'el neto de Terra no se toca')
  assert.equal(Math.round(flete.cantidad * flete.precio_costo * 100) / 100, 2764628.8)
  assert.deepEqual(articulos.map((item) => item.hfsql_articulos_id), [6, 3, 1], 'los artículos conservan su asociación')
  // Un renglón ARTICULO sin asociación se sigue rechazando.
  const sinAsociacion = structuredClone(restablecida)
  sinAsociacion.entrada.conocidoPorSes.articulosPorRenglon[1] = { numeroLinea: 2, articuloSesId: null, origenAsociacion: null, maestro: null }
  sinAsociacion.respuesta.renglones[1].articuloSesId = null
  sinAsociacion.entrada.confirmadoPorOperador.renglones =sinAsociacion.entrada.confirmadoPorOperador.renglones.filter((renglon) => renglon.numeroLinea !== 2)
  assert.throws(() => dtoReal(sinAsociacion, registro, total), /El renglón 2 es un artículo pero no tiene artículo SES/)
})

const SIN_CAMBIOS = [
  ['Lincoln A 0004-00245643 (COMPACTA_2)', '2378f4bc-b86a-456a-86bf-a19bdc4d64f3', 'bbc0ebae-4530-4998-bff5-41047b4f315c'],
  ['Rojo A 0002-00087250 (COMPACTA_2)', 'c9441811-6894-45a3-b357-570ed1204eec', '8f02c80a-f652-4863-af79-a61c189d461c'],
  ['López (COMPACTA_2)', 'ec34a269-e398-402d-a46b-63c823795abd', 'b196f8b4-e108-45e2-b308-77037e86e4fe'],
]
for (const [nombre, documento, ejecucion] of SIN_CAMBIOS) {
  test(`${nombre}: con todos sus renglones ARTICULO el DTO es idéntico con y sin restablecer la clasificación`, async (t) => {
    const registro = await leer(documento, ejecucion)
    if (registro == null) return t.skip('ejecución guardada no disponible en esta máquina')
    const total = registro.respuestaOriginal.json.pieFiscal.totalImpreso
    const restablecida = restablecerClasificacionRenglones({ fuente: fuenteReal(registro), contexto: contextoReal(registro, {}) })
    assert.equal(clasificaciones(restablecida).every(([, clasificacion]) => clasificacion === 'ARTICULO'), true)
    const sin = dtoReal(fuenteReal(registro), registro, total)
    const con = dtoReal(restablecida, registro, total)
    assert.deepEqual(con.formulario, sin.formulario)
    assert.deepEqual(con.advertencias, sin.advertencias)
    assert.deepEqual(con.metadataDocumental, sin.metadataDocumental)
  })
}
