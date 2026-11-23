import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { analizarPieFiscal } from '../../backend/src/domain/laboratorioIa/contratoCompacta2.js'
import { crearDtoNuevoComprobanteDesdeLaboratorio2 } from '../src/services/adaptadorLaboratorio2Comprobante.js'
import {
  aplicarDecisionesReviewLabo2, construirVistaReview, decisionesIniciales, describirHallazgoSes, elegirRolDecision, elegirTributoDecision, motivoBloqueoReview,
} from '../src/components/labo2/labo2ReviewEstado.js'

// Review de Laboratorio 2 con COMPACTA_2 + PROMPT_7_VOCABULARIO (Entrega 2). Sin red ni OpenAI.

const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
const TIPO = { id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }
const TIPOS_IVA = [0, 10.5, 21].map((alicuota, i) => ({ ivaTiposID: i + 1, alicuota: String(alicuota) }))
const TRIBUTOS = [{ tributosSubTablaID: 9, tributosTablaID: 1, tributoNombre: 'Percepción IIBB', tributoNombreAbrev: 'PIIBB', tributoAfipId: null, tributoTablaDescripcion: 'IIBB' }]
const ROLES = [{ tributosRolesID: 2, nombre: 'Percepción' }]
const FICHAS = { 1: { articulos_id: 1, descripcion: 'Artículo SES', cod_ses: 'S-1', es_combustible: false, precio_costo: 80, relacion_existe: false } }

const renglon = { numeroLinea: 1, articuloSesId: 1, cantidadFisica: '2', costoUnitarioFisico: '50', netoLinea: '100.00', impuestoInterno: '10.00', importesDocumentales: [], explicacion: 'Explicación 1', incertidumbres: [] }
const concepto = (extra) => ({ ordenAparicion: 1, etiqueta: 'Impuestos internos', clase: 'IMPUESTO_INTERNO', alicuota: null, base: null, importe: '10.00', origenImporte: 'OBSERVADO', tratamiento: 'REGISTRAR', relacionConRenglones: 'INCLUIDO_EN_RENGLONES', importeEnRenglones: '10.00', evidencia: '', ...extra })
const HALLAZGO = { codigo: 'CONCILIACION_PIE', total: '136.00', componentes: '125.00', diferencia: '11.00', cierra: false }

const entrada = () => ({
  observadoEnDocumento: { comprobante: { tipo: 'FACTURA A', puntoVenta: '0001', numero: '00000001' }, renglones: [{ numeroLinea: 1, codigoImpreso: 'A', descripcionImpresa: 'Artículo impreso', cantidadImpresa: '1', clasificacion: 'ARTICULO' }] },
  conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 1, maestro: { alicuotaIva: '21', esCombustible: false } }] },
  confirmadoPorOperador: { renglones: [{ numeroLinea: 1, articuloSesId: 1, packCompraConfirmadoRevision: '2.000000', modoFacturacion: null, unidadesPorPackConfirmadas: null }] },
})
const fuenteCompacta2 = (extra = {}) => ({
  caso: 'Prueba', ejecucionId: 'e2', metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, entrada: entrada(),
  contrato: { familia: 'COMPACTA_2', prompt: 'LABORATORIO_2_PROMPT_7_VOCABULARIO', esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2' },
  contextoComercial: { modalidadHabitual: 'UNIDADES_FISICAS', observacion: 'Se factura por unidad', procedencia: 'Informada por el operador en la pantalla de Laboratorio 2 para esta factura; no se guarda como dato del proveedor ni se reutiliza en otro documento.' },
  respuesta: {
    version: 'LABORATORIO_2_RESPUESTA_COMPACTA_2',
    renglones: [renglon],
    pieFiscal: { totalImpreso: '136.00', origenTotal: 'OBSERVADO', conceptos: [concepto(), concepto({ ordenAparicion: 2, etiqueta: 'IVA 21%', clase: 'IVA', alicuota: '21', base: '100.00', importe: '21.00', relacionConRenglones: 'SIN_RELACION' }), concepto({ ordenAparicion: 3, etiqueta: 'Percepción IIBB', clase: 'PERCEPCION_IIBB', importe: '5.00', relacionConRenglones: 'SIN_RELACION' })], incertidumbres: ['Un importe del pie es ilegible.'] },
    observaciones: ['El pie suma 100.00 de subtotal, 10.00 de impuestos internos, 21.00 de IVA y 5.00 de percepción.'],
  },
  verificacionSes: { estructura: { valida: true, errores: [], cobertura: { completa: true } }, pieFiscal: { hallazgos: [HALLAZGO], conciliacion: { total: '136.00', componentes: '125.00', diferencia: '11.00', cierra: false }, sinHallazgos: false } },
  ...extra,
})
// La hidratación consume la proyección fiscal que SES ya verificó en el servidor (verificacionSes.pieFiscal.proyeccion): se calcula con la misma función.
const conVerificacion = (f) => (f.respuesta?.version !== 'LABORATORIO_2_RESPUESTA_COMPACTA_2' || f.verificacionSes?.pieFiscal?.proyeccion != null ? f : {
  ...f, verificacionSes: { ...(f.verificacionSes ?? {}), pieFiscal: { ...(f.verificacionSes?.pieFiscal ?? {}), proyeccion: analizarPieFiscal({ json: f.respuesta }).proyeccion } },
})
const dtoDe = (fuente) => crearDtoNuevoComprobanteDesdeLaboratorio2({
  fuente: conVerificacion(fuente), documento: { id: 'd1', comprobante: { letra: 'A', fechaEmision: '2026-11-01', total: '136.00' } }, proveedor: { id: 7, razon_social: 'Proveedor SA', cuit: '30-00000000-0' },
  articulosPorId: FICHAS, tiposComprobante: [TIPO], tiposIva: TIPOS_IVA, tributos: TRIBUTOS, tributosRoles: ROLES, ahora: new Date('2026-11-13'),
})

test('Review abre una ejecución COMPACTA_2: los renglones del DTO son los mismos que con COMPACTA_1 y el pie sale de la estructura', () => {
  const compacta2 = fuenteCompacta2()
  const compacta1 = { ...fuenteCompacta2(), respuesta: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: [renglon], observaciones: compacta2.respuesta.observaciones } }
  assert.deepEqual(dtoDe(compacta2).formulario.items, dtoDe(compacta1).formulario.items, 'los renglones no cambian')
  assert.equal(dtoDe(compacta2).origen, 'LABORATORIO_2_COMPACTA_2')
  assert.throws(() => dtoDe({ ...compacta2, respuesta: { ...compacta2.respuesta, version: 'LABORATORIO_2_RESPUESTA_ECONOMICA_2' } }), /COMPACTA_1 ni COMPACTA_2/)
})

test('la vista muestra los renglones económicos, el pie fiscal estructurado y el contrato de la ejecución', () => {
  const fuente = fuenteCompacta2()
  const vista = construirVistaReview({ dto: dtoDe(fuente), fuente })
  const [fila] = vista.renglones
  assert.deepEqual([fila.cantidadFisica, fila.costoUnitarioFisico, fila.netoLinea, fila.impuestoInterno], ['2', '50', '100.00', '10.00'])
  assert.deepEqual([vista.encabezado.contrato, vista.encabezado.prompt], ['COMPACTA_2', 'LABORATORIO_2_PROMPT_7_VOCABULARIO'])
  assert.equal(vista.pieFiscalIa.totalImpreso, '136.00')
  assert.deepEqual(vista.pieFiscalIa.conceptos.map(({ clase, importe, tratamiento }) => [clase, importe, tratamiento]), [['IMPUESTO_INTERNO', '10.00', 'REGISTRAR'], ['IVA', '21.00', 'REGISTRAR'], ['PERCEPCION_IIBB', '5.00', 'REGISTRAR']])
  assert.deepEqual(vista.pieFiscalIa.incertidumbres, ['Un importe del pie es ilegible.'])
  assert.deepEqual(vista.pieFiscalIa.conceptos, fuente.respuesta.pieFiscal.conceptos.map((c) => ({ ...c })), 'la respuesta de la IA se muestra tal cual')
})

test('los hallazgos de SES llegan al operador sin corregir ni ocultar la discrepancia, y no bloquean la continuación', () => {
  const fuente = fuenteCompacta2()
  const copiaRespuesta = structuredClone(fuente.respuesta)
  const dto = dtoDe(fuente)
  const vista = construirVistaReview({ dto, fuente })
  assert.equal(vista.verificacionSes.hallazgos.length, 1)
  assert.equal(vista.verificacionSes.hallazgos[0].codigo, 'CONCILIACION_PIE')
  assert.match(vista.verificacionSes.hallazgos[0].mensaje, /136,00.*11,00/)
  assert.equal(vista.verificacionSes.conciliacion.diferencia, '11.00')
  assert.ok(vista.advertencias.some(({ codigo }) => codigo === 'VERIFICACION_SES_HALLAZGOS'))
  assert.deepEqual(fuente.respuesta, copiaRespuesta, 'la respuesta original de Terra no se modifica')
  assert.equal(vista.pie.totalDocumental, 136, 'ningún importe se corrige')
  // Hallazgos informativos: lo único que bloquea es lo que ya bloqueaba (tributo sin identidad SES).
  let decisiones = decisionesIniciales()
  const clave = dto.formulario.tributosAdicionales[0]?.claveConcepto
  if (clave != null) {
    assert.notEqual(motivoBloqueoReview(dto, decisiones), null)
    decisiones = elegirRolDecision(elegirTributoDecision(decisiones, clave, '9'), clave, '2')
  }
  assert.equal(motivoBloqueoReview(dto, decisiones), null)
  assert.ok(aplicarDecisionesReviewLabo2(dto, decisiones).formulario.items.length === 1)
})

test('cada código de hallazgo tiene texto propio y uno desconocido no se suprime', () => {
  for (const codigo of ['CONCILIACION_PIE', 'IVA_INCOHERENTE', 'DUPLICACION_POSIBLE', 'IMPORTE_NO_DETERMINADO', 'RELACION_INDETERMINADA']) {
    assert.doesNotMatch(describirHallazgoSes({ codigo, etiqueta: 'X' }), /^Hallazgo /, codigo)
  }
  assert.equal(describirHallazgoSes({ codigo: 'NUEVO_CODIGO' }), 'Hallazgo NUEVO_CODIGO')
})

test('el contexto comercial informado y su procedencia se ven; sin contexto se dice que no se informó', () => {
  const fuente = fuenteCompacta2()
  const vista = construirVistaReview({ dto: dtoDe(fuente), fuente })
  assert.equal(vista.contextoComercial.informado, true)
  assert.equal(vista.contextoComercial.modalidadHabitual, 'UNIDADES_FISICAS')
  assert.match(vista.contextoComercial.procedencia, /no se guarda como dato del proveedor/)
  const sin = fuenteCompacta2({ contextoComercial: null })
  assert.equal(construirVistaReview({ dto: dtoDe(sin), fuente: sin }).contextoComercial.informado, false)
})

test('una ejecución COMPACTA_1 histórica se ve como antes: sin pie fiscal de la IA ni verificación de SES', () => {
  const fuente = { ...fuenteCompacta2({ contrato: undefined, contextoComercial: undefined, verificacionSes: undefined }), respuesta: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: [renglon], observaciones: [] } }
  const vista = construirVistaReview({ dto: dtoDe(fuente), fuente })
  assert.equal(vista.pieFiscalIa, null)
  assert.equal(vista.verificacionSes, null)
  assert.equal(vista.encabezado.contrato, 'COMPACTA_1')
  assert.ok(!vista.advertencias.some(({ codigo }) => codigo.startsWith('VERIFICACION_SES')))
})

test('la pantalla incorpora las secciones nuevas al Review existente, sin otro Review, sin llamar a la IA y sin pasos de confirmación nuevos', async () => {
  const pantalla = await leer('../src/components/labo2/Labo2ReviewPage.jsx')
  for (const marca of ['data-pie-fiscal-ia', 'data-verificacion-ses', 'data-hallazgos-ses', 'data-conciliacion-pie', 'data-contexto-comercial-review']) assert.ok(pantalla.includes(marca), marca)
  assert.match(pantalla, /data-confirmaciones-labo2/)
  assert.doesNotMatch(pantalla, /consultarLabo2|analizarPieFiscal|revisarEstructuraCompacta2/, 'SES verifica en el servidor; el navegador sólo presenta')
  assert.equal((pantalla.match(/name="confirm|type="checkbox"/g) ?? []).length, 4, 'las confirmaciones existentes: tres datos + total calculado')
})
