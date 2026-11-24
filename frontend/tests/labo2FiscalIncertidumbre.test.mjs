import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { verificarResultadoFiscal } from '../../backend/src/domain/laboratorioIa/contratoFiscalCompleto.js'
import { comoFiscalExperimental1, verificarClasificacionRenglones } from '../../backend/src/domain/laboratorioIa/contratoFiscalClasificado.js'
import { comoFiscalClasificado1, verificarAlternativasCantidad } from '../../backend/src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'
import { prepararDatosInicialesNuevoComprobante } from '../src/components/comprobantes/nuevoComprobantePrecarga.js'
import {
  aplicarDecisionesReviewLabo2, cantidadesInciertas, construirVistaReview, decisionesIniciales, elegirCantidadDecision, motivoBloqueoReview, quitarCantidadDecision,
} from '../src/components/labo2/labo2ReviewEstado.js'
import { construirCuerpoConfirmacionEjecucion, decisionesConfirmadasDeLaEjecucion, esFuenteCompacta2 } from '../src/components/labo2/revisionLabo2Persistencia.js'
import { FAMILIA_FISCAL_CLASIFICADO, FAMILIA_FISCAL_INCERTIDUMBRE, FAMILIA_HABITUAL, OPCIONES_INTERPRETACION, etiquetaInterpretacionDePrompt, interpretacionElegida } from '../src/components/labo2/labo2Estado.js'

// PROMPT_8.2 (FISCAL_INCERTIDUMBRE_1): Terra declara, por renglón, que no puede determinar si la cantidad documental son unidades físicas o packs y ofrece
// las alternativas; SES las verifica; el operador elige explícitamente en Review (sin alternativa por defecto). Sin red ni OpenAI.

const VERSION = 'LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1'
const TIPO = { id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }
const TIPOS_IVA = [0, 10.5, 21].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const CATEGORIAS = { Factura: { filtroTipo: () => true } }
const FICHAS = { 1: { articulos_id: 1, descripcion: 'Artículo SES', cod_ses: 'S-1', es_combustible: false, precio_costo: 80, relacion_existe: false } }
const cero = { importe: '0', origen: 'INFERIDO' }
const fiscalLinea = { iva: { alicuota: '21', base: '100.00', importe: '21.00', origen: 'OBSERVADO' }, iclItc: cero, idc: cero, otroImpuestoInterno: cero, evidencia: 'x' }

const UNIDADES = { interpretacion: 'UNIDADES_FISICAS', cantidadFisica: '2', costoUnitarioFisico: '50', explicacion: 'La cantidad impresa son unidades.' }
const PACKS = { interpretacion: 'PACKS', cantidadFisica: '12', costoUnitarioFisico: '8.33', explicacion: 'La cantidad impresa son packs de 6.' }
const rArticulo = (alternativas = null) => ({
  numeroLinea: 1, tipoRenglon: 'ARTICULO', articuloSesId: 1, cantidadFisica: '2', costoUnitarioFisico: '50', netoLinea: '100.00', impuestoInterno: '0',
  importesDocumentales: [], explicacion: 'x', incertidumbres: [], fiscalLinea, alternativasCantidad: alternativas,
})
const oArticulo = { numeroLinea: 1, codigoImpreso: 'A', descripcionImpresa: 'Artículo impreso', cantidadImpresa: '2', clasificacion: 'ARTICULO' }

const armar = ({ alternativas = null, verificar = true, mutar = () => {} } = {}) => {
  const json = {
    version: VERSION, renglones: [rArticulo(alternativas)], observaciones: [],
    pieFiscal: { totalImpreso: '121.00', origenTotal: 'OBSERVADO', conceptos: [], incertidumbres: [] },
    resultadoFiscal: {
      netos: { gravado: '100.00', noGravado: null, exento: null, sumaNetosRenglones: '100.00', origen: 'OBSERVADO' },
      ivaPorAlicuota: [{ alicuota: '21', base: '100.00', importe: '21.00', origen: 'OBSERVADO', evidencia: 'pie' }],
      impuestosInternos: { iclItc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, idc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, otros: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' } },
      percepciones: [], total: { importe: '121.00', origen: 'OBSERVADO' },
      representacionesRepetidas: [], conciliacion: { totalComponentes: '121.00', diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
    },
  }
  const comoClasificado = comoFiscalClasificado1(json)
  const fuente = {
    caso: 'Sintética 8.2', ejecucionId: 'c1', metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, contrato: { familia: 'FISCAL_INCERTIDUMBRE_1' },
    entrada: {
      observadoEnDocumento: { comprobante: { tipo: 'FACTURA A', puntoVenta: '0026', numero: '00073210' }, renglones: [oArticulo], pie: { totales: { total: '121.00' }, iva: [], conceptos: [] } },
      conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 1, maestro: { alicuotaIva: '21', esCombustible: false } }] },
      confirmadoPorOperador: { renglones: [{ numeroLinea: 1, articuloSesId: 1, packCompraConfirmadoRevision: '1.000000' }] },
    },
    respuesta: json,
    verificacionSes: {
      estructura: { valida: true, errores: [], cobertura: { completa: true } },
      fiscalCompleto: verificarResultadoFiscal({ json: comoFiscalExperimental1(comoClasificado) }),
      clasificacion: verificarClasificacionRenglones({ json: comoClasificado }),
      ...(verificar ? { alternativas: verificarAlternativasCantidad({ json }) } : {}),
    },
  }
  mutar(fuente)
  return fuente
}
const dtoDe = (fuente) => crearDtoNuevoComprobanteDesdeLaboratorio2({
  fuente, documento: { id: 'd1', comprobante: { letra: 'A', fechaEmision: '2026-09-09', total: '121.00' } }, proveedor: { id: 2689, razon_social: 'Proveedor', cuit: '30-0-0' },
  articulosPorId: FICHAS, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: [], tributosRoles: [], ahora: new Date('2026-11-22'),
})
const elegir = (decisiones, alternativa) => elegirCantidadDecision(decisiones, 1, alternativa.interpretacion, alternativa.cantidadFisica)

test('sin incertidumbre se comporta como PROMPT_8.1: un ítem con la cantidad de Terra, sin pendientes ni sección de cantidades', () => {
  const fuente = armar()
  const dto = dtoDe(fuente)
  assert.equal(dto.origen, 'LABORATORIO_2_FISCAL_INCERTIDUMBRE_1')
  assert.equal(dto.formulario.items.length, 1)
  assert.equal(dto.formulario.items[0].cantidad, 2)
  assert.equal(dto.metadataDocumental.incertidumbreCantidadLaboratorio2, undefined)
  assert.equal(motivoBloqueoReview(dto, decisionesIniciales()), null)
  const vista = construirVistaReview({ dto, fuente })
  assert.deepEqual(vista.cantidadesInciertas, [])
  assert.equal(vista.renglones[0].cantidadPendiente, false)
  assert.equal(vista.renglones[0].cantidadFisica, '2')
})

test('con incertidumbre ninguna alternativa queda elegida por defecto: Review bloquea y no muestra una cantidad como determinada', () => {
  const fuente = armar({ alternativas: [UNIDADES, PACKS] })
  const dto = dtoDe(fuente)
  const lista = cantidadesInciertas(dto, decisionesIniciales())
  assert.equal(lista.length, 1)
  assert.equal(lista[0].numeroLinea, 1)
  assert.equal(lista[0].elegida, null)
  assert.match(motivoBloqueoReview(dto, decisionesIniciales()), /Elegí la cantidad física del renglón 1/)
  const aplicado = aplicarDecisionesReviewLabo2(dto, decisionesIniciales())
  const vista = construirVistaReview({ dto: aplicado, fuente })
  assert.equal(vista.renglones[0].cantidadPendiente, true)
  assert.equal(vista.renglones[0].cantidadFisica, null)
  assert.equal(vista.renglones[0].costoUnitarioFisico, null)
  assert.equal(vista.cantidadesInciertas.length, 1)
  assert.equal(vista.cantidadesInciertas[0].elegida, null)
  assert.deepEqual(vista.cantidadesInciertas[0].alternativas.map((a) => [a.interpretacion, a.cantidadFisica, a.costoUnitarioFisico]), [['UNIDADES_FISICAS', '2', '50'], ['PACKS', '12', '8.33']])
})

test('el operador elige una alternativa: el ítem toma su cantidad y su costo físicos, el neto y los totales no cambian y el bloqueo se levanta', () => {
  const dto = dtoDe(armar({ alternativas: [UNIDADES, PACKS] }))
  const porUnidades = aplicarDecisionesReviewLabo2(dto, elegir(decisionesIniciales(), UNIDADES))
  assert.equal(porUnidades.formulario.items[0].cantidad, 2)
  assert.equal(porUnidades.formulario.items[0].precio_costo, 50)
  const porPacks = aplicarDecisionesReviewLabo2(dto, elegir(decisionesIniciales(), PACKS))
  assert.equal(porPacks.formulario.items[0].cantidad, 12)
  assert.equal(porPacks.formulario.items[0].precio_costo, 8.33)
  // Mismo neto, IVA y total en ambas lecturas: la incertidumbre es sólo de cantidad física.
  for (const aplicado of [porUnidades, porPacks]) {
    assert.equal(aplicado.formulario.totalManual, dto.formulario.totalManual)
    assert.deepEqual(aplicado.formulario.ivaFilas, dto.formulario.ivaFilas)
    assert.equal(motivoBloqueoReview(dto, elegir(decisionesIniciales(), PACKS)), null)
    assert.equal(cantidadesInciertas(aplicado, decisionesIniciales())[0].elegida, null, 'sin la decisión, nada queda elegido')
  }
  assert.equal(motivoBloqueoReview(dto, elegir(decisionesIniciales(), UNIDADES)), null)
  const precarga = prepararDatosInicialesNuevoComprobante({ datosIniciales: porPacks, categorias: CATEGORIAS, tiposTodos: [TIPO], tiposIva: TIPOS_IVA })
  assert.equal(precarga.items.length, 1)
  assert.equal(Number(precarga.items[0].cantidad), 12)
})

test('la elección se resuelve renglón por renglón y se puede quitar; una decisión que no corresponde a ninguna alternativa cuenta como pendiente', () => {
  const dto = dtoDe(armar({ alternativas: [UNIDADES, PACKS] }))
  const elegida = elegir(decisionesIniciales(), PACKS)
  assert.deepEqual(elegida.cantidades, { 1: { interpretacion: 'PACKS', cantidadFisica: '12' } })
  assert.equal(quitarCantidadDecision(elegida, 1).cantidades, undefined)
  assert.match(motivoBloqueoReview(dto, quitarCantidadDecision(elegida, 1)), /Elegí la cantidad/)
  const ajena = elegirCantidadDecision(decisionesIniciales(), 1, 'PACKS', '99')
  assert.match(motivoBloqueoReview(dto, ajena), /Elegí la cantidad/)
  assert.equal(aplicarDecisionesReviewLabo2(dto, ajena).formulario.items[0].cantidad, 2, 'sin elección válida el ítem queda en el valor provisional, bloqueado por Review')
  const vista = construirVistaReview({ dto: aplicarDecisionesReviewLabo2(dto, elegida), fuente: armar({ alternativas: [UNIDADES, PACKS] }) })
  assert.equal(vista.renglones[0].cantidadPendiente, false)
  assert.equal(vista.renglones[0].cantidadFisica, '12')
  assert.deepEqual(vista.cantidadesInciertas[0].elegida, { interpretacion: 'PACKS', cantidadFisica: '12' })
})

test('la decisión se guarda con la ejecución confirmada y no se aplica a una ejecución nueva', () => {
  const elegida = elegir(decisionesIniciales(), PACKS)
  const cuerpo = construirCuerpoConfirmacionEjecucion({ decisiones: elegida, proveedorId: 2689 })
  assert.deepEqual(cuerpo.decisiones.cantidades, { 1: { interpretacion: 'PACKS', cantidadFisica: '12' } })
  assert.equal('cantidades' in construirCuerpoConfirmacionEjecucion({ decisiones: decisionesIniciales(), proveedorId: 2689 }).decisiones, false)
  const confirmada = { ...armar({ alternativas: [UNIDADES, PACKS] }), ejecucionId: 'e1', confirmacionReview: { decisiones: cuerpo.decisiones } }
  assert.deepEqual(decisionesConfirmadasDeLaEjecucion(confirmada).cantidades, { 1: { interpretacion: 'PACKS', cantidadFisica: '12' } })
  // Una ejecución posterior nace sin confirmación: no hereda la elección de la anterior.
  const nueva = { ...armar({ alternativas: [UNIDADES, PACKS] }), ejecucionId: 'e2', confirmacionReview: null }
  assert.equal(decisionesConfirmadasDeLaEjecucion(nueva), null)
  assert.equal(esFuenteCompacta2(nueva), true)
})

test('el adaptador exige la verificación de SES de las alternativas y no continúa si es inconsistente', () => {
  assert.throws(() => dtoDe(armar({ alternativas: [UNIDADES, PACKS], verificar: false })), /Falta la verificación de SES de las alternativas de cantidad/)
  assert.throws(() => dtoDe(armar({ alternativas: [UNIDADES], verificar: true })), /alternativas de cantidad de la IA tienen inconsistencias/)
  assert.throws(() => dtoDe(armar({ alternativas: [UNIDADES, { ...PACKS, costoUnitarioFisico: '40' }] })), /no cierra|difiere del neto/)
})

test('PROMPT_8.2 es una opción independiente (ya no es la habitual) y PROMPT_8.1 sigue disponible', () => {
  assert.equal(FAMILIA_FISCAL_INCERTIDUMBRE, 'FISCAL_INCERTIDUMBRE_1')
  assert.equal(interpretacionElegida(FAMILIA_FISCAL_INCERTIDUMBRE), 'FISCAL_INCERTIDUMBRE_1')
  assert.equal(interpretacionElegida(FAMILIA_FISCAL_CLASIFICADO), 'FISCAL_CLASIFICADO_1')
  assert.equal(interpretacionElegida(null), FAMILIA_HABITUAL)
  assert.notEqual(FAMILIA_HABITUAL, FAMILIA_FISCAL_INCERTIDUMBRE)
  assert.ok(OPCIONES_INTERPRETACION.some((o) => o.valor === 'FISCAL_CLASIFICADO_1'))
  assert.ok(OPCIONES_INTERPRETACION.some((o) => o.valor === 'FISCAL_INCERTIDUMBRE_1'))
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1'), 'Fiscal con incertidumbre de cantidad (PROMPT_8.2)')
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1'), 'Fiscal clasificado (PROMPT_8.1)')
})

// ── Nanni (ejecución real guardada con PROMPT_8.1): sin ambigüedad, PROMPT_8.2 no genera alternativas artificiales y el resultado es el mismo ──────────
const DIR = join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2', '603a6243-4c30-469d-a321-0f06fa0dbe7f', '6c0d78b9-de31-402e-b8ba-934dfe5e73af')
const GUARDADA_8_1 = join(DIR, 'ab500d5a-2f4c-42e1-bb13-ec31934efa1d.json')
test('Nanni (derivada de la ejecución real de PROMPT_8.1): sin alternativas, 11 artículos, percepción única y mismo DTO que con PROMPT_8.1', (t) => {
  if (!existsSync(GUARDADA_8_1)) { t.skip('sin la ejecución guardada de Nanni con PROMPT_8.1'); return }
  const guardada = JSON.parse(readFileSync(GUARDADA_8_1, 'utf8'))
  const base = structuredClone(guardada.respuestaOriginal.json)
  const json = { ...base, version: VERSION, renglones: base.renglones.map((r) => ({ ...r, alternativasCantidad: null })) }
  const entrada = structuredClone(guardada.entrada)
  entrada.observadoEnDocumento.renglones = entrada.observadoEnDocumento.renglones.map((r) => ({ ...r, clasificacion: r.numeroLinea === 12 ? 'CONCEPTO' : 'ARTICULO' }))
  const comoClasificado = comoFiscalClasificado1(json)
  const armarFuente = (respuesta, familia, verificacionSes) => ({ caso: 'Nanni', ejecucionId: guardada.ejecucionId, metricas: guardada.metricas, contrato: { familia }, entrada, respuesta, verificacionSes })
  const fuente82 = armarFuente(json, 'FISCAL_INCERTIDUMBRE_1', {
    estructura: guardada.estructura, fiscalCompleto: verificarResultadoFiscal({ json: comoFiscalExperimental1(comoClasificado) }),
    clasificacion: verificarClasificacionRenglones({ json: comoClasificado }), alternativas: verificarAlternativasCantidad({ json }),
  })
  const fuente81 = armarFuente(base, 'FISCAL_CLASIFICADO_1', {
    estructura: guardada.estructura, fiscalCompleto: verificarResultadoFiscal({ json: comoFiscalExperimental1(base) }), clasificacion: verificarClasificacionRenglones({ json: base }),
  })
  assert.deepEqual(fuente82.verificacionSes.alternativas, { consistente: true, hallazgos: [], renglonesConIncertidumbre: [] })
  const fichas = Object.fromEntries(entrada.conocidoPorSes.articulosPorRenglon.filter((a) => a.articuloSesId != null).map((a) => [a.articuloSesId, {
    articulos_id: a.articuloSesId, descripcion: a.maestro?.descripcion ?? `Artículo ${a.articuloSesId}`, cod_ses: String(a.articuloSesId), es_combustible: false, precio_costo: 1, relacion_existe: false,
  }]))
  const crear = (fuente) => crearDtoNuevoComprobanteDesdeLaboratorio2({
    fuente, documento: { id: 'd', comprobante: { letra: 'A', fechaEmision: '2026-09-09', total: guardada.documento.comprobante.total } }, proveedor: { id: 2689, razon_social: 'Nanni', cuit: '30-0-0' },
    articulosPorId: fichas, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: [{ tributosSubTablaID: 9, tributosTablaID: 1, tributoNombre: 'Percepción IVA', tributoNombreAbrev: 'PIVA', tributoAfipId: null, tributoTablaDescripcion: 'IVA' }], tributosRoles: [{ tributosRolesID: 2, nombre: 'Percepción' }], ahora: new Date('2026-11-22'),
  })
  const dto82 = crear(fuente82)
  const dto81 = crear(fuente81)
  assert.equal(dto82.formulario.items.length, 11)
  assert.equal(dto82.metadataDocumental.incertidumbreCantidadLaboratorio2, undefined, 'sin alternativas artificiales')
  assert.deepEqual(dto82.formulario.items, dto81.formulario.items)
  assert.deepEqual(dto82.metadataDocumental.conceptosFiscalesLaboratorio2, dto81.metadataDocumental.conceptosFiscalesLaboratorio2)
  assert.equal(dto82.formulario.totalManual, dto81.formulario.totalManual)
  assert.deepEqual(construirVistaReview({ dto: dto82, fuente: fuente82 }).cantidadesInciertas, [])
})
