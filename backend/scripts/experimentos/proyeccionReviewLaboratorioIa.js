import { analizarFormula } from '../../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import { calcularComprobanteCompras } from '../../src/services/calculoComprobanteComprasService.js'
import { clasificarDiferenciaTotal } from '../../src/services/controlDiferenciaTotalComprasService.js'
import {
  conciliarEconomiaDocumentoCompras,
  materializarPropuestaEconomicaInequivoca,
  prepararResolucionesEconomicasConMaestros,
} from '../../src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import { decimalDesde } from '../../src/utils/decimalCompras.js'
import { validarDocumentoCompras } from '../../src/utils/documentoComprasValidator.js'
import { evaluarCantidadDocumentoCompras } from '../../src/utils/evaluadorCantidadDocumentoCompras.js'
import { crearItemsDocumento } from '../../../frontend/src/services/adaptadorDocumentoComprobante.js'

// Laboratorio IA — Experimento 3 (AISLADO): continuidad V3 → Review V2 → NuevoComprobante. Puro y en memoria: no
// lee archivos, no usa base de datos ni red, no consulta a OpenAI, no confirma Review ni registra comprobantes y
// no modifica sus entradas (trabaja sobre copias).
//  1. Proyección: cada valor que la reutilización de fórmulas (experimento 2) obtuvo para el destino se describe
//     como lo necesitaría Review: valor, magnitud, evidencia, fórmula, dependencias, condiciones, verificación,
//     matching, intervención del operador y campo V2 de destino. Economía documental y economía operativa SES se
//     informan por separado: sin matching, la segunda queda pendiente y nunca se completa con datos inventados.
//  2. Compatibilidad: las plantillas V3 aplicadas se traducen, por la estructura de su fórmula, a reglas V2
//     (EXPRESION de PRECIO_COSTO y COLUMNA de tributo) y se validan con el validador vigente del documento.
//  3. Simulación: con un matching y decisiones del operador explícitamente SIMULADOS, se recorre el camino con las
//     funciones vigentes (Cantidad SES, evaluador económico, materialización, conciliación, ítems de NuevoComprobante,
//     cálculo y control del Total SES). Prueba compatibilidad de contratos, no integración operativa.

export const VERSION_PROYECCION_REVIEW = 'LABORATORIO_IA_PROYECCION_REVIEW_1'
export const CLASIFICACIONES_PROYECCION = Object.freeze(['VERIFICADO', 'REQUIERE_OPERADOR', 'NO_REPRESENTABLE_EN_V2'])
// Compatibilidad de cada dato con el contrato vigente de Review V2.
export const COMPATIBILIDADES_REVIEW = Object.freeze(['RECIBIBLE', 'REQUIERE_TRANSFORMACION', 'REQUIERE_AMPLIACION', 'NO_TRASLADABLE_SIN_PERDIDA'])
// Intervención del operador: CONFIRMAR (precargable, sólo confirma) o DECIDIR (falta información o hay discrepancia).
export const INTERVENCIONES_OPERADOR = Object.freeze(['CONFIRMAR', 'DECIDIR'])

const PRESENTACION = 'unidadesPorBulto'
const claveDe = (componente, ordenDescuento) => (componente === 'descuento' ? `descuento ${ordenDescuento}` : componente)
const decimalONulo = (valor) => {
  try {
    return valor == null || String(valor).trim() === '' ? null : decimalDesde(String(valor).trim())
  } catch {
    return null
  }
}
const iguales = (a, b) => decimalONulo(a) != null && decimalONulo(b) != null && decimalONulo(a).equals(decimalONulo(b))

// Destino de cada componente del contrato V3 en Review V2 (contrato vigente, no por proveedor).
const DESTINOS_REVIEW = Object.freeze({
  cantidadDocumental: {
    campo: 'lineas[].extraido.cantidad', compatibilidad: 'RECIBIBLE',
    nota: 'Ya está en el OCR V2. La semántica (bultos) se expresa con resolucionCantidadDocumento.semanticaCantidad, que decide Review.',
  },
  unidadesPorBulto: {
    campo: 'actualizacionArticuloProveedor.packCompra (usarPackCompra) o resolucionPresentacion.unidadesPorPresentacion', compatibilidad: 'REQUIERE_TRANSFORMACION',
    nota: 'V2 toma las unidades por bulto del maestro (pack de compra) o de una columna del documento; no existe la procedencia «número leído en la descripción». Sólo puede precargarse como propuesta que el operador confirma (origen OPERADOR) o contrastarse con el maestro.',
  },
  cantidadSes: {
    campo: 'resolucionCantidad.cantidadSesConfirmada', compatibilidad: 'REQUIERE_TRANSFORMACION',
    nota: 'La calcula evaluarCantidadDocumentoCompras (semántica PACK: cantidad × packCompra / packVenta). La cantidad física V3 coincide con la cantidad SES sólo si packVenta = 1.',
  },
  precioDocumental: { campo: 'lineas[].extraido.valoresEconomicosObservados', compatibilidad: 'RECIBIBLE', nota: 'Celda OCR de la columna de precio.' },
  descuento: { campo: 'lineas[].extraido.valoresEconomicosObservados', compatibilidad: 'RECIBIBLE', nota: 'Celda OCR de la columna de bonificación (semántica DESCUENTO_IMPORTE).' },
  precioCostoUnitarioSes: {
    campo: 'resolucionEconomica.precioCosto.valorUnitarioSesPropuesto', compatibilidad: 'REQUIERE_TRANSFORMACION',
    nota: 'La fórmula V3 se traduce a una regla PRECIO_COSTO (EXPRESION V1) que el evaluador SES aplica sobre la Cantidad SES confirmada; el valor V3 por unidad física no se copia.',
  },
  netoLinea: {
    campo: 'sin campo propio (importe_linea = cantidad × precio_costo + ajuste_precision_neto)', compatibilidad: 'NO_TRASLADABLE_SIN_PERDIDA',
    nota: 'El ajuste de precisión necesita un neto documental impreso (columna NETO_LINEA o extraido.netoLinea). Sin él, la línea se reconstruye como cantidad × costo y el neto V3 a centavos sólo sirve como control.',
  },
  impuestoInterno: {
    campo: 'resolucionEconomica.impInterno', compatibilidad: 'REQUIERE_TRANSFORMACION',
    nota: 'Regla IMP_INTERNO tipo COLUMNA con magnitud TOTAL_LINEA; el evaluador la convierte a valor por unidad SES. Exige que el artículo no sea combustible (matching).',
  },
  ivaAlicuota: { campo: 'ficha del artículo (IvaTiposID)', compatibilidad: 'NO_TRASLADABLE_SIN_PERDIDA', nota: 'En V2 la alícuota del artículo es del maestro SES; la factura sólo aporta el IVA global del pie.' },
  ivaImporte: { campo: 'calculado por NuevoComprobante y el backend desde la alícuota del maestro', compatibilidad: 'NO_TRASLADABLE_SIN_PERDIDA', nota: 'No es un dato de Review: se recalcula en el ingreso.' },
})
const MAGNITUD_OBJETIVO = Object.freeze({
  cantidadSes: 'CANTIDAD_FISICA', precioCostoUnitarioSes: 'COSTO_POR_UNIDAD_FISICA', netoLinea: 'TOTAL_LINEA', unidadesPorBulto: 'UNIDADES_POR_BULTO',
  ivaAlicuota: 'PORCENTAJE', ivaImporte: 'TOTAL_LINEA',
})

// Aristas del grafo de dependencias de un renglón: componente → componentes a los que remite su plantilla.
const dependenciasDirectas = (plantilla) => (plantilla?.ejemplo?.derivacion?.operandos ?? [])
  .filter(({ origen, referencia }) => origen === 'VALOR_DERIVADO' && referencia?.componente != null)
  .map(({ referencia }) => claveDe(referencia.componente, referencia.ordenDescuento))
const cierre = (inicio, aristas) => {
  const visitados = new Set()
  const pila = [...(aristas.get(inicio) ?? [])]
  while (pila.length > 0) {
    const actual = pila.pop()
    if (visitados.has(actual)) continue
    visitados.add(actual)
    pila.push(...(aristas.get(actual) ?? []))
  }
  return [...visitados]
}

// ── 1. Proyección hacia Review ──

// maestros (opcional): Map numeroLinea → { articuloId, esCombustible, packVenta, packCompra, alicuotaIva, procedencia }.
// Sin maestros, la economía operativa SES queda PENDIENTE_MATCHING.
export const proyectarEconomiaHaciaReview = ({ reutilizacion, maestros = null, ejecucionOrigen = null }) => {
  if (!reutilizacion?.aplicado) throw new Error('La reutilización no se aplicó: no hay economía que proyectar')
  const plantillas = new Map(reutilizacion.plantillas.map((plantilla) => [plantilla.id, plantilla]))
  const tasaIvaGlobal = reutilizacion.conciliacion.iva?.coincide ? reutilizacion.conciliacion.iva.tasaRedondeada : null
  const renglones = reutilizacion.renglones.map((renglon) => {
    const aristas = new Map(renglon.valores.map((valor) => [valor.componente, dependenciasDirectas(plantillas.get(valor.plantilla))]))
    const maestro = maestros?.get(renglon.numeroLinea) ?? null
    const valor = (componente) => renglon.valores.find((item) => item.componente === componente)
    const presentacion = valor(PRESENTACION)
    // Corroboración de la presentación con el pack de compra del maestro, sólo si existe matching.
    const corroboracion = maestro?.packCompra == null || presentacion?.valor == null
      ? null
      : { packCompra: maestro.packCompra, coincide: iguales(maestro.packCompra, presentacion.valor) }

    const componentes = renglon.valores.map((item) => {
      const plantilla = plantillas.get(item.plantilla) ?? null
      const transitivas = cierre(item.componente, aristas)
      const dependeDePresentacion = item.componente === PRESENTACION || transitivas.includes(PRESENTACION)
      const destino = DESTINOS_REVIEW[item.componente.split(' ')[0]] ?? { campo: '—', compatibilidad: 'REQUIERE_AMPLIACION', nota: 'Componente sin destino en Review V2.' }
      const requiereMatching = item.motivo?.codigo === 'REQUIERE_MATCHING' || ['ivaAlicuota', 'ivaImporte'].includes(item.componente)
      let intervencion = null
      let motivoOperador = null
      if (item.categoria === 'NO_DETERMINABLE') {
        intervencion = 'DECIDIR'
        motivoOperador = requiereMatching ? 'requiere matching del artículo (dato del maestro SES)' : item.motivo?.mensaje ?? 'no determinable'
      } else if (item.categoria === 'CALCULADO_CONDICIONAL') {
        intervencion = 'DECIDIR'
        motivoOperador = item.condicional ?? 'depende de una hipótesis no confirmada'
      } else if (dependeDePresentacion && item.invariante == null) {
        if (corroboracion?.coincide === true) {
          intervencion = 'CONFIRMAR'
          motivoOperador = `presentación ${presentacion.valor} corroborada por el pack de compra del maestro`
        } else if (corroboracion?.coincide === false) {
          intervencion = 'DECIDIR'
          motivoOperador = `discrepancia: la presentación leída es ${presentacion.valor} y el maestro informa pack de compra ${corroboracion.packCompra}`
        } else {
          intervencion = 'CONFIRMAR'
          motivoOperador = 'depende de la interpretación de la presentación impresa, que ninguna conciliación verifica (el neto no depende de ella)'
        }
      }
      // Un supuesto semántico no es VERIFICADO aunque la fórmula se ejecute: sólo lo corrobora el maestro.
      const semanticaSinCorroborar = dependeDePresentacion && item.invariante == null && corroboracion?.coincide !== true
      const clasificacion = ['REQUIERE_AMPLIACION', 'NO_TRASLADABLE_SIN_PERDIDA'].includes(destino.compatibilidad) && item.categoria !== 'NO_DETERMINABLE'
        ? 'NO_REPRESENTABLE_EN_V2'
        : intervencion === 'DECIDIR' || semanticaSinCorroborar || requiereMatching ? 'REQUIERE_OPERADOR' : 'VERIFICADO'
      // Lo que Review no puede recibir no se le pide al operador: queda como control.
      if (clasificacion === 'NO_REPRESENTABLE_EN_V2') {
        intervencion = null
        motivoOperador = null
      }
      return {
        componente: item.componente,
        denominacion: item.denominacion,
        valor: item.valor,
        magnitud: MAGNITUD_OBJETIVO[item.componente] ?? plantilla?.ejemplo?.derivacion?.operandos?.find(({ origen }) => origen === 'COLUMNA_DOCUMENTAL')?.magnitud ?? null,
        origenDocumental: item.operandos.filter(({ procedencia }) => ['FUENTE_DOCUMENTAL', 'INTERPRETADO_DE_TEXTO'].includes(procedencia))
          .map(({ identificador, procedencia, fuente, valorUsado }) => ({ identificador, procedencia, fuente, valorUsado })),
        formula: item.formula,
        plantilla: item.plantilla,
        derivacionOrigen: plantilla == null ? null : { ejecucion: ejecucionOrigen, renglones: plantilla.lineasOrigen, formulas: plantilla.formulasOrigen },
        dependencias: aristas.get(item.componente) ?? [],
        dependenciasTransitivas: transitivas,
        condiciones: {
          ses: renglon.condicionesSes,
          ia: (item.condicionesIa ?? []).map(({ tipo, descripcion }) => ({ tipo, descripcion, evaluada: false })),
          ...(item.invariante ? { invariante: item.invariante } : {}),
          ...(item.condicional ? { condicional: item.condicional } : {}),
        },
        verificacion: item.categoria,
        supuestos: item.supuestos.map(({ identificador, en, procedencia }) => ({ identificador, en, procedencia })),
        requiereMatching,
        requiereOperador: intervencion != null,
        intervencion,
        motivoOperador,
        clasificacion,
        destinoReview: destino,
      }
    })

    const operativa = economiaOperativaSes({ renglon, maestro, valor, tasaIvaGlobal })
    const invalidaciones = {
      CAMBIO_ARTICULO: ['economía operativa SES completa (pack de venta, combustible, alícuota del maestro)',
        ...componentes.filter(({ componente, dependenciasTransitivas }) => ['ivaAlicuota'].includes(componente) || dependenciasTransitivas.includes('ivaAlicuota')).map(({ componente }) => componente)],
      CAMBIO_CANTIDAD_DOCUMENTAL: componentes.filter(({ dependenciasTransitivas }) => dependenciasTransitivas.includes('cantidadDocumental')).map(({ componente }) => componente),
      CAMBIO_PRESENTACION: componentes.filter(({ componente, dependenciasTransitivas }) => componente === PRESENTACION || dependenciasTransitivas.includes(PRESENTACION)).map(({ componente }) => componente),
    }
    const pendientes = componentes.filter(({ intervencion }) => intervencion === 'DECIDIR')
    return {
      numeroLinea: renglon.numeroLinea,
      descripcion: renglon.rasgos.descripcion,
      presentacion: renglon.rasgos.presentacion.estado === 'RECONOCIDA' ? renglon.rasgos.presentacion.token : null,
      matching: maestro == null ? { estado: 'PENDIENTE', articuloId: null } : { estado: maestro.procedencia ?? 'INFORMADO', articuloId: maestro.articuloId ?? null },
      economiaDocumental: componentes,
      economiaOperativaSes: operativa,
      invalidaciones,
      estado: pendientes.length > 0 ? 'REQUIERE_OPERADOR' : componentes.some(({ clasificacion }) => clasificacion === 'REQUIERE_OPERADOR') ? 'REQUIERE_CONFIRMACION' : 'VERIFICADO',
      decisionesPendientes: pendientes.map(({ componente, motivoOperador }) => ({ componente, motivo: motivoOperador })),
    }
  })
  return {
    version: VERSION_PROYECCION_REVIEW,
    conMatching: maestros != null,
    renglones,
    pie: proyectarPie(reutilizacion),
    discrepanciasIva: discrepanciasIvaMaestro({ reutilizacion, maestros, tasaIvaGlobal }),
  }
}

// Economía operativa SES: sólo con matching. Sin él, cada dato queda PENDIENTE_MATCHING (nunca se inventa).
const economiaOperativaSes = ({ renglon, maestro, valor, tasaIvaGlobal }) => {
  const pendiente = (campo, motivo = 'requiere matching del artículo') => ({ campo, estado: 'PENDIENTE_MATCHING', valor: null, motivo })
  if (maestro == null) {
    return [
      pendiente('articuloSes'), pendiente('unidadInventario (packVenta)'), pendiente('packCompra'),
      pendiente('cantidadSes'), pendiente('costoUnitarioSes'), pendiente('ivaMaestro'),
      pendiente('tributosLocales', 'el destino de IMP_INTERNO, ICL o IDC depende de si el artículo es combustible'),
    ]
  }
  const bultos = valor('cantidadDocumental')?.valor
  const neto = valor('netoLinea')?.valor
  const presentacion = valor(PRESENTACION)?.valor
  const packCompra = maestro.packCompra ?? null
  const cantidad = packCompra == null || bultos == null
    ? null
    : evaluarCantidadDocumentoCompras({ cantidadDocumental: bultos, semanticaCantidad: 'PACK', packVenta: maestro.packVenta, packCompra, relacionProveedorDisponible: true })
  const cantidadSes = cantidad?.estado === 'PROPUESTA' ? cantidad.cantidadSesPropuesta : null
  const costo = cantidadSes == null || neto == null ? null : decimalDesde(neto).dividedBy(decimalDesde(cantidadSes)).toDecimalPlaces(6).toFixed(6)
  return [
    { campo: 'articuloSes', estado: maestro.procedencia ?? 'INFORMADO', valor: maestro.articuloId ?? null },
    { campo: 'unidadInventario (packVenta)', estado: maestro.packVenta == null ? 'NO_INFORMADO' : 'MAESTRO', valor: maestro.packVenta ?? null },
    { campo: 'packCompra', estado: packCompra == null ? 'NO_INFORMADO' : 'MAESTRO', valor: packCompra, ...(presentacion != null && packCompra != null ? { coincideConPresentacion: iguales(packCompra, presentacion) } : {}) },
    { campo: 'cantidadSes', estado: cantidadSes == null ? 'NO_DETERMINABLE' : 'EVALUADOR_SES', valor: cantidadSes, motivo: cantidad?.motivo ?? null },
    { campo: 'costoUnitarioSes', estado: costo == null ? 'NO_DETERMINABLE' : 'CALCULADO', valor: costo, motivo: costo == null ? 'falta la Cantidad SES o el neto' : 'neto de línea / Cantidad SES' },
    { campo: 'ivaMaestro', estado: maestro.alicuotaIva == null ? 'NO_INFORMADO' : 'MAESTRO', valor: maestro.alicuotaIva ?? null, ...(tasaIvaGlobal != null && maestro.alicuotaIva != null ? { coincideConTasaGlobal: iguales(tasaIvaGlobal, maestro.alicuotaIva) } : {}) },
    { campo: 'tributosLocales', estado: typeof maestro.esCombustible === 'boolean' ? 'MAESTRO' : 'NO_INFORMADO', valor: typeof maestro.esCombustible === 'boolean' ? (maestro.esCombustible ? 'ICL/IDC' : 'IMP_INTERNO') : null },
  ]
}

// Pie: los valores V3 son documentales; en Review cada concepto necesita una identidad tributaria local.
const proyectarPie = (reutilizacion) => {
  const c = reutilizacion.conciliacion
  const conceptos = reutilizacion.pie.map((item) => {
    const percepcion = (c.percepciones ?? []).find(({ claveDestino }) => claveDestino === item.claveDestino)
    return {
      claveConcepto: item.claveDestino,
      valor: item.valor,
      verificacion: item.categoria,
      tratamientoOrigen: percepcion?.tratamiento ?? null,
      clasificacion: 'REQUIERE_OPERADOR',
      intervencion: 'CONFIRMAR',
      destinoReview: {
        campo: 'resolucionesPieFactura / interpretacionPieV2 (TRIBUTO_SES con tributoSesId y tributosRolesID)',
        compatibilidad: 'REQUIERE_TRANSFORMACION',
        nota: 'El importe es documental y verificado; la identidad y el rol del tributo son locales de la empresa (mapeo tributario o decisión del operador). La clasificación V3 es texto de la IA y no reemplaza esa identidad.',
      },
    }
  })
  return {
    conceptos,
    totalFinalDocumental: {
      valor: c.totalPie.documental,
      verificacion: c.totalPie.resultado === 'EXACTA' ? 'REPRODUCIDO_DESDE_EVIDENCIA' : 'NO_DETERMINABLE',
      clasificacion: 'VERIFICADO',
      intervencion: 'CONFIRMAR',
      destinoReview: { campo: 'TOTAL_COMPROBANTE (concepto estructural del pie) → totalManual', compatibilidad: 'RECIBIBLE', nota: 'El cierre del pie es exacto; Review exige confirmarlo como Total Final Documental.' },
    },
    ivaGlobal: {
      valor: c.iva.documental,
      tasaImplicita: c.iva.tasa ?? null,
      clasificacion: 'VERIFICADO',
      destinoReview: { campo: 'ivaExtraido → iva_detalle_manual (alícuota desde los renglones resueltos)', compatibilidad: 'RECIBIBLE', nota: 'La alícuota de la fila sale de los artículos resueltos, no de la tasa implícita.' },
    },
    diferenciaSubtotal: { calculado: c.subtotal.calculado, documental: c.subtotal.documental, diferencia: c.subtotal.diferencia, resultado: c.subtotal.resultado },
  }
}

// IVA documental frente al maestro SES: sólo con alícuotas del maestro. Compara la suma de IVA por renglón que
// darían esas alícuotas sobre los netos V3 con el IVA del pie.
export const discrepanciasIvaMaestro = ({ reutilizacion, maestros, tasaIvaGlobal = null }) => {
  if (maestros == null) return { estado: 'SIN_DATOS', motivo: 'sin matching no hay alícuotas del maestro', renglones: [] }
  const renglones = reutilizacion.renglones.map((renglon) => {
    const neto = renglon.valores.find(({ componente }) => componente === 'netoLinea')?.valor ?? null
    const alicuota = maestros.get(renglon.numeroLinea)?.alicuotaIva ?? null
    return {
      numeroLinea: renglon.numeroLinea,
      alicuotaMaestro: alicuota,
      neto,
      ivaCalculado: neto == null || alicuota == null ? null : decimalDesde(neto).times(decimalDesde(alicuota)).dividedBy(100).toDecimalPlaces(2).toFixed(2),
      coincideConTasaGlobal: tasaIvaGlobal == null || alicuota == null ? null : iguales(alicuota, tasaIvaGlobal),
    }
  })
  if (renglones.some(({ ivaCalculado }) => ivaCalculado == null)) return { estado: 'DATOS_INSUFICIENTES', renglones }
  const suma = renglones.reduce((total, { ivaCalculado }) => total.plus(decimalDesde(ivaCalculado)), decimalDesde('0'))
  const documental = decimalDesde(reutilizacion.conciliacion.iva.documental)
  const diferencia = suma.minus(documental)
  const tolerancia = decimalDesde('0.01').times(renglones.length)
  return {
    estado: diferencia.abs().lessThanOrEqualTo(tolerancia) && renglones.every(({ coincideConTasaGlobal }) => coincideConTasaGlobal !== false) ? 'SIN_DISCREPANCIA' : 'DISCREPANCIA',
    ivaDocumental: documental.toFixed(2),
    ivaSegunMaestro: suma.toFixed(2),
    diferencia: diferencia.toFixed(2),
    tolerancia: tolerancia.toFixed(2),
    renglones,
  }
}

// ── 2. Compatibilidad con Review: traducción de las plantillas a reglas V2 ──

const sinRedondeoFinal = (arbol) => (arbol.tipo === 'redondear' ? arbol.valor : arbol)
const esIdentificador = (nodo, nombre) => nodo?.tipo === 'identificador' && (nombre == null || nodo.nombre === nombre)
const esBinaria = (nodo, operador) => nodo?.tipo === 'binaria' && nodo.operador === operador
// Operando de una plantilla: a qué componente remite o de qué columna lee.
const operandoDe = (plantilla, identificador) => plantilla?.ejemplo?.derivacion?.operandos?.find((item) => item.identificador === identificador) ?? null
const plantillaDelComponente = (plantillas, usadas, componente) => usadas.map((id) => plantillas.get(id)).find((plantilla) => claveDe(plantilla.componente, plantilla.ordenDescuento) === componente) ?? null
const columnaLeida = (plantilla) => {
  const operando = plantilla?.ejemplo?.derivacion?.operandos?.find(({ origen }) => origen === 'COLUMNA_DOCUMENTAL')
  return plantilla != null && sinRedondeoFinal(analizarFormula(plantilla.formulaAplicada)).tipo === 'identificador' && operando != null
    ? { ordenColumna: operando.referencia.ordenColumna, magnitud: operando.magnitud }
    : null
}

// Reconoce, por la estructura de la fórmula y de sus referencias, costo = p / u  o  p / u − d / q con q = b · u,
// p precio por bulto y d bonificación total de línea. Entonces costo · q = p · b − d: la regla V2 es
// «precio [UNITARIO_DOCUMENTAL] − bonificación [TOTAL_LINEA]», que el evaluador divide por la Cantidad SES.
const traducirCosto = ({ plantilla, plantillas, usadas, encabezado }) => {
  const arbol = sinRedondeoFinal(analizarFormula(plantilla.formulaAplicada))
  const remite = (nodo) => (esIdentificador(nodo) ? operandoDe(plantilla, nodo.nombre)?.referencia?.componente ?? null : null)
  const division = (nodo, numerador, denominador) => esBinaria(nodo, '/') && remite(nodo.izquierda) === numerador && remite(nodo.derecha) === denominador
  const conDescuento = esBinaria(arbol, '-') && division(arbol.izquierda, 'precioDocumental', PRESENTACION) && division(arbol.derecha, 'descuento', 'cantidadSes')
  const sinDescuento = division(arbol, 'precioDocumental', PRESENTACION)
  if (!conDescuento && !sinDescuento) return { estado: 'NO_TRADUCIBLE', motivo: `la fórmula ${plantilla.formulaAplicada} no tiene una forma que la regla EXPRESION V1 represente` }
  const precio = columnaLeida(plantillaDelComponente(plantillas, usadas, 'precioDocumental'))
  if (precio?.magnitud !== 'POR_BULTO') return { estado: 'NO_TRADUCIBLE', motivo: 'el precio no es por bulto' }
  const tokens = [{ tipo: 'COLUMNA', encabezado: encabezado(precio.ordenColumna), magnitudValor: 'UNITARIO_DOCUMENTAL' }]
  if (conDescuento) {
    const cantidad = plantillaDelComponente(plantillas, usadas, 'cantidadSes')
    const arbolCantidad = cantidad == null ? null : sinRedondeoFinal(analizarFormula(cantidad.formulaAplicada))
    const remiteCantidad = (nodo) => (esIdentificador(nodo) ? operandoDe(cantidad, nodo.nombre)?.referencia?.componente ?? null : null)
    if (!esBinaria(arbolCantidad, '*') || remiteCantidad(arbolCantidad.izquierda) !== 'cantidadDocumental' || remiteCantidad(arbolCantidad.derecha) !== PRESENTACION) {
      return { estado: 'NO_TRADUCIBLE', motivo: 'la cantidad física no es bultos × unidades por bulto' }
    }
    const descuento = columnaLeida(plantillaDelComponente(plantillas, usadas, 'descuento 1'))
    if (descuento?.magnitud !== 'TOTAL_LINEA') return { estado: 'NO_TRADUCIBLE', motivo: 'la bonificación no es un importe total de línea' }
    tokens.push({ tipo: 'OPERADOR', valor: '-' }, { tipo: 'COLUMNA', encabezado: encabezado(descuento.ordenColumna), magnitudValor: 'TOTAL_LINEA' })
  }
  return { estado: 'TRADUCIDA', regla: { version: 1, tipo: 'EXPRESION', tokens }, forma: conDescuento ? 'p / u − d / q' : 'p / u' }
}

export const traducirReglasV2 = ({ reutilizacion, datosDocumento }) => {
  const plantillas = new Map(reutilizacion.plantillas.map((plantilla) => [plantilla.id, plantilla]))
  const columnasV2 = new Map((datosDocumento.estructuraColumnasEconomicas ?? []).map((columna) => [columna.ordenColumna, columna]))
  const mapa = reutilizacion.compatibilidad.mapaColumnas
  const encabezado = (ordenOrigen) => columnasV2.get(mapa.get(ordenOrigen))?.encabezadoObservado ?? null
  const traducciones = []
  const reglas = {}
  // Por renglón, porque cada uno usa sus propias plantillas.
  for (const renglon of reutilizacion.renglones) {
    const usadas = renglon.valores.filter(({ plantilla, categoria }) => plantilla != null && categoria !== 'NO_DETERMINABLE').map(({ plantilla }) => plantilla)
    for (const id of usadas) {
      const plantilla = plantillas.get(id)
      let traduccion
      if (plantilla.componente === 'precioCostoUnitarioSes') {
        traduccion = { destino: 'PRECIO_COSTO', ...traducirCosto({ plantilla, plantillas, usadas, encabezado }) }
      } else if (plantilla.componente === 'impuestoInterno') {
        const columna = columnaLeida(plantilla)
        traduccion = columna == null
          ? { destino: 'IMP_INTERNO', estado: 'NO_TRADUCIBLE', motivo: 'el impuesto interno no es una lectura de columna' }
          : { destino: 'IMP_INTERNO', estado: 'TRADUCIDA', regla: { version: 1, tipo: 'COLUMNA', encabezado: encabezado(columna.ordenColumna), magnitud: columna.magnitud }, forma: 'i' }
      } else {
        continue
      }
      traducciones.push({ numeroLinea: renglon.numeroLinea, plantilla: id, formula: plantilla.formulaAplicada, ...traduccion })
    }
  }
  // Review V2 aplica UNA regla por destino a todo el documento. «p − d» y «p» se unifican en «p − d» sólo si la
  // columna de bonificación es un descuento: el evaluador V2 toma su celda vacía como cero. La simulación lo verifica.
  const semantica = (encabezadoColumna) => (datosDocumento.estructuraColumnasEconomicas ?? []).find(({ encabezadoObservado }) => encabezadoObservado === encabezadoColumna)?.semantica ?? null
  const conflictos = []
  let unificacion = null
  for (const destino of ['PRECIO_COSTO', 'IMP_INTERNO']) {
    let distintas = [...new Map(traducciones.filter((item) => item.destino === destino && item.estado === 'TRADUCIDA').map((item) => [JSON.stringify(item.regla), item.regla])).values()]
    if (destino === 'PRECIO_COSTO' && distintas.length === 2) {
      const [larga, corta] = [...distintas].sort((a, b) => b.tokens.length - a.tokens.length)
      const descuento = larga.tokens.at(-1)
      const prefijo = JSON.stringify(larga.tokens.slice(0, -2)) === JSON.stringify(corta.tokens) && larga.tokens.at(-2)?.valor === '-'
      unificacion = { reglas: distintas, semanticaColumnaDescuento: semantica(descuento.encabezado), aplicada: false }
      if (prefijo && ['DESCUENTO_IMPORTE', 'DESCUENTO_PORCENTAJE'].includes(unificacion.semanticaColumnaDescuento)) {
        unificacion = { ...unificacion, aplicada: true, regla: larga, motivo: `«${descuento.encabezado}» es ${unificacion.semanticaColumnaDescuento}: sin bonificación impresa vale cero y la regla con descuento reproduce la de sin descuento` }
        distintas = [larga]
      }
    }
    if (distintas.length === 1) reglas[destino] = distintas[0]
    if (distintas.length > 1) conflictos.push({ destino, reglas: distintas })
  }
  return { reglas, traducciones, conflictos, unificacion }
}

// Valida las reglas traducidas con el validador vigente, sobre una copia del documento real.
export const validarReglasEnDocumento = ({ datosDocumento, jsonSchemaVersion, reglas }) => {
  const copia = structuredClone(datosDocumento)
  copia.interpretacionEconomicaConfirmada = { version: 2, reglas }
  try {
    validarDocumentoCompras({ datos: copia, jsonSchemaVersion })
    return { aceptadas: true, motivo: null }
  } catch (error) {
    return { aceptadas: false, motivo: error.message }
  }
}

// Matriz de compatibilidad de campos (contrato vigente) para el informe.
export const matrizCompatibilidadReview = ({ proyeccion, traduccion }) => {
  const filas = []
  const agregar = (campo, compatibilidad, detalle) => filas.push({ campo, compatibilidad, detalle })
  for (const [componente, destino] of Object.entries(DESTINOS_REVIEW)) {
    if (!proyeccion.renglones.some(({ economiaDocumental }) => economiaDocumental.some((item) => item.componente.split(' ')[0] === componente))) continue
    agregar(`${componente} → ${destino.campo}`, destino.compatibilidad, destino.nota)
  }
  agregar('Regla PRECIO_COSTO', traduccion.reglas.PRECIO_COSTO ? 'REQUIERE_TRANSFORMACION' : 'REQUIERE_AMPLIACION',
    traduccion.reglas.PRECIO_COSTO ? `Traducida a ${traduccion.reglas.PRECIO_COSTO.tokens.map((token) => token.encabezado ? `${token.encabezado} [${token.magnitudValor}]` : token.valor).join(' ')}` : 'Ninguna plantilla de costo se pudo traducir')
  agregar('Procedencia V3 (ejecución, plantilla, supuestos)', 'REQUIERE_AMPLIACION',
    'El origen de precioCosto sólo admite REGLA_PROVEEDOR u OPERADOR: una regla V3 aplicada se rotularía REGLA_PROVEEDOR. Sin ampliar el contrato, la trazabilidad a la derivación V3 se pierde.')
  agregar('Condiciones de aplicación de la IA', 'NO_TRASLADABLE_SIN_PERDIDA', 'Son texto libre; Review no las representa ni las evalúa.')
  agregar('Neto invariante ante la presentación (renglón no reconocido)', 'NO_TRASLADABLE_SIN_PERDIDA',
    'Review exige Cantidad SES confirmada antes de evaluar la economía del artículo; no hay forma de registrar un neto verificado con la presentación pendiente.')
  agregar('ICL / IDC', 'RECIBIBLE', 'El documento no tiene columnas de combustible; el destino del tributo de línea (IMP_INTERNO o ICL/IDC) lo decide es_combustible del artículo resuelto.')
  agregar('IVA documental frente a IVA SES', 'RECIBIBLE', 'El IVA del pie viaja como IVA fiscal; el IVA por artículo sale del maestro. La tasa global implícita V3 es sólo un control.')
  agregar('Percepciones y tributos del pie', 'REQUIERE_TRANSFORMACION', 'Importe documental verificado; requieren identidad tributaria local (tributoSesId, tributosRolesID).')
  agregar('Total Final Documental', 'RECIBIBLE', `Cierre del pie ${proyeccion.pie.totalFinalDocumental.verificacion === 'REPRODUCIDO_DESDE_EVIDENCIA' ? 'exacto' : 'no verificado'}; se confirma como TOTAL_COMPROBANTE.`)
  agregar('Invalidaciones por cambio de artículo, cantidad o presentación', 'REQUIERE_AMPLIACION',
    'Review reabre sus propias resoluciones, pero no conoce las dependencias de una propuesta V3: una precarga V3 debería invalidarse con el mismo grafo de dependencias que informa esta proyección.')
  return filas
}

// ── 3. Simulación hacia NuevoComprobante (matching y decisiones SIMULADOS) ──

// matchingSimulado: Map numeroLinea → { articuloId, esCombustible, packVenta, packCompra, alicuotaIva, ivaTipoId }.
// decisionesSimuladas: Map numeroLinea → { packCompra } (lo que el operador confirmaría, p. ej. PET6 = 6).
// pieSimulado: { tributos: [{ tributo_id, tributos_roles_id, importe }], impInterno, ivaTipoId, alicuotaIva }.
export const simularCaminoNuevoComprobante = ({ datosDocumento, jsonSchemaVersion, reutilizacion, reglas, matchingSimulado, decisionesSimuladas = new Map(), pieSimulado }) => {
  const etapas = []
  const etapa = (nombre, resultado, detalle) => etapas.push({ nombre, resultado, detalle })
  const datos = structuredClone(datosDocumento)
  const v3 = new Map(reutilizacion.renglones.map((renglon) => [renglon.numeroLinea, new Map(renglon.valores.map((valor) => [valor.componente, valor]))]))

  // a. Matching y decisión de cantidad simulados (Review los obtendría del operador y del maestro).
  datos.proveedorResuelto = { estado: 'RESUELTO', proveedorId: pieSimulado.proveedorId }
  datos.resolucionCantidadDocumento = { semanticaCantidad: 'PACK' }
  datos.interpretacionEconomicaConfirmada = { version: 2, reglas }
  const sinMatching = []
  for (const linea of datos.lineas) {
    const articulo = matchingSimulado.get(linea.numeroLinea)
    if (linea.tipoLinea !== 'ARTICULO' || articulo == null) {
      sinMatching.push(linea.numeroLinea)
      continue
    }
    linea.resolucionArticulo = {
      estado: 'RESUELTO', articuloId: articulo.articuloId, codigoSes: `SIM-${articulo.articuloId}`, descripcionSes: 'ARTICULO SIMULADO (experimento)',
      esCombustible: articulo.esCombustible, origenMatch: 'SELECCION_OPERADOR',
    }
    const packCompra = decisionesSimuladas.get(linea.numeroLinea)?.packCompra ?? articulo.packCompra
    // Sin pack de compra (presentación no reconocida y sin decisión) no hay Cantidad SES: no se inventa.
    if (packCompra == null) {
      sinMatching.push(linea.numeroLinea)
      continue
    }
    linea.actualizacionArticuloProveedor = { actualizarCodigoProveedor: false, usarPackCompra: true, actualizarPackCompra: false, packCompra: decimalDesde(packCompra).toFixed(6) }
    const cantidad = evaluarCantidadDocumentoCompras({
      cantidadDocumental: linea.extraido.cantidad, semanticaCantidad: 'PACK', packVenta: articulo.packVenta, packCompra, relacionProveedorDisponible: true,
    })
    if (cantidad.estado !== 'PROPUESTA') {
      sinMatching.push(linea.numeroLinea)
      continue
    }
    linea.resolucionCantidad = { ...cantidad, estado: 'CONFIRMADA', cantidadSesConfirmada: cantidad.cantidadSesPropuesta }
  }
  etapa('Matching y Cantidad SES (simulados)', sinMatching.length === 0 ? 'COMPLETO' : 'PARCIAL',
    sinMatching.length === 0 ? 'evaluarCantidadDocumentoCompras con semántica PACK' : `sin Cantidad SES: renglones ${sinMatching.join(', ')}`)

  // b. Evaluador económico vigente con las reglas V2 traducidas y materialización de Review.
  const maestrosPorId = new Map([...matchingSimulado.values()].map((articulo) => [articulo.articuloId, {
    imp_interno_monto: '0', imp_transf_comb: '0', imp_dioxido_carbono: '0', alicuota_iva: articulo.alicuotaIva, extra: { es_combustible: articulo.esCombustible },
  }]))
  const propuestas = prepararResolucionesEconomicasConMaestros({ datos, reglasEconomicas: reglas, maestrosPorId })
  const comparacion = []
  for (const propuesta of propuestas) {
    const linea = datos.lineas.find(({ numeroLinea }) => numeroLinea === propuesta.numeroLinea)
    const resolucion = materializarPropuestaEconomicaInequivoca(propuesta)
    if (resolucion != null) linea.resolucionEconomica = resolucion
    const valores = v3.get(propuesta.numeroLinea)
    const costoV2 = propuesta.resolucionEconomica?.precioCosto?.valorUnitarioSesPropuesto ?? null
    const internoV2 = propuesta.resolucionEconomica?.impInterno?.valorUnitarioSesPropuesto ?? null
    const cantidadSes = linea.resolucionCantidad.cantidadSesConfirmada
    const costoV3 = valores.get('precioCostoUnitarioSes')?.valor ?? null
    const netoV3 = valores.get('netoLinea')?.valor ?? null
    const importeLineaV2 = costoV2 == null ? null : decimalDesde(cantidadSes).times(decimalDesde(costoV2)).toFixed(6)
    comparacion.push({
      numeroLinea: propuesta.numeroLinea,
      estadoV2: propuesta.estado,
      motivoV2: propuesta.motivo,
      materializada: resolucion != null,
      cantidadSes,
      cantidadFisicaV3: valores.get('cantidadSes')?.valor ?? null,
      costoV2,
      costoV3,
      costoCoincide: costoV2 != null && costoV3 != null && iguales(costoV2, costoV3),
      importeLineaV2,
      netoV3,
      diferenciaNeto: importeLineaV2 == null || netoV3 == null ? null : decimalDesde(importeLineaV2).minus(decimalDesde(netoV3)).toFixed(6),
      impInternoUnitarioV2: internoV2,
      impInternoLineaV2: internoV2 == null ? null : decimalDesde(internoV2).times(decimalDesde(cantidadSes)).toFixed(6),
      impInternoV3: valores.get('impuestoInterno')?.valor ?? null,
      ajustePrecisionNetoV2: propuesta.resolucionEconomica?.ajustePrecisionNeto?.valorPropuesto ?? null,
    })
  }
  const noMaterializadas = comparacion.filter(({ materializada }) => !materializada).map(({ numeroLinea }) => numeroLinea)
  etapa('Evaluador económico V2 y materialización', noMaterializadas.length === 0 ? 'COMPLETO' : 'PARCIAL',
    noMaterializadas.length === 0 ? `${comparacion.length} propuestas materializadas por materializarPropuestaEconomicaInequivoca` : `sin materializar: ${noMaterializadas.join(', ')}`)

  // c. Validador vigente del documento con las resoluciones simuladas.
  let validacion
  try {
    validarDocumentoCompras({ datos, jsonSchemaVersion })
    validacion = { valida: true, motivo: null }
  } catch (error) {
    validacion = { valida: false, motivo: error.message }
  }
  etapa('Validador del documento V2', validacion.valida ? 'VALIDO' : 'RECHAZADO', validacion.motivo ?? 'validarDocumentoCompras acepta las resoluciones')

  // d. Conciliación de Review con la percepción global resuelta (simulada).
  const conciliacion = conciliarEconomiaDocumentoCompras({
    datos, maestrosPorId, tributosGlobalesResueltos: pieSimulado.tributos.map((tributo) => ({ importe: String(tributo.importe), tributosRolesID: tributo.tributos_roles_id })),
  })
  etapa('Conciliación de Review', conciliacion?.estado ?? 'NO_DISPONIBLE', conciliacion?.motivo ?? 'CONCILIADA')

  // e. Ítems de NuevoComprobante (adaptador vigente del frontend) y control del Total SES (backend).
  let items = null
  let control = null
  let fiscal = null
  try {
    const fichas = Object.fromEntries([...matchingSimulado.values()].map((articulo) => [articulo.articuloId, {
      articulos_id: articulo.articuloId, descripcion: 'ARTICULO SIMULADO (experimento)', es_combustible: articulo.esCombustible, IvaTiposID: articulo.ivaTipoId,
      pack_cantidad: Number(articulo.packVenta), pack_compra: Number(articulo.packCompra), precio_costo: 0, cod_barras: null,
    }]))
    const tiposIva = [...new Map([...matchingSimulado.values()].map((articulo) => [articulo.ivaTipoId, { ivaTiposID: articulo.ivaTipoId, alicuota: Number(articulo.alicuotaIva) }])).values()]
    items = crearItemsDocumento({ datos, articulosPorId: fichas, tiposIva, generarUid: (linea) => `sim-${linea.numeroLinea}`, advertencias: [] }).items
    const itemsBackend = items.map((item) => ({
      hfsql_articulos_id: item.hfsql_articulos_id, cantidad: item.cantidad, precio_costo: item.precio_costo, ajuste_precision_neto: item.ajuste_precision_neto,
      alicuota_iva: item.alicuota_iva, iva_tipo_id: item.iva_tipo_id, es_combustible: item.es_combustible,
      icl_unit: item.icl_unit, idc_unit: item.idc_unit, imp_interno_monto: item.imp_interno_monto,
    }))
    const pieOtros = { icl: 0, idc: 0, imp_interno: pieSimulado.impInterno, iibb: 0, munic: 0 }
    // Mismo cálculo de control que la registración: desde los ítems completados, no desde el pie informado.
    const calculoControl = calcularComprobanteCompras({ items: itemsBackend, tributos: pieSimulado.tributos, pieOtros })
    const totalDocumental = datos.totalesExtraidos.total
    control = {
      totalSes: calculoControl.totalReconstruido,
      totalFinalDocumental: totalDocumental,
      subtotalLineas: calculoControl.subtotalCalculadoLineas,
      ivaLineas: calculoControl.totalIva,
      impInternoLineas: calculoControl.importe_imp_interno,
      percepciones: calculoControl.totalPercepciones,
      ...clasificarDiferenciaTotal({ totalDocumental, totalCalculado: calculoControl.totalReconstruido }),
    }
    // Cálculo fiscal con el pie confirmado (detallado): IVA y tributos documentales.
    const fiscalCalculo = calcularComprobanteCompras({
      items: itemsBackend,
      tributos: pieSimulado.tributos,
      ivaDetalleManual: [{ iva_tipo_id: pieSimulado.ivaTipoId, alicuota: pieSimulado.alicuotaIva, base_imponible: datos.totalesExtraidos.netoGravado, importe_iva: datos.totalesExtraidos.iva }],
      pieOtros,
      subtotalInformado: datos.totalesExtraidos.netoGravado,
      totalInformado: totalDocumental,
      usarPieFiscalConfirmado: true,
    })
    fiscal = { subtotal: fiscalCalculo.subtotal, iva: fiscalCalculo.totalIva, impInterno: fiscalCalculo.importe_imp_interno, percepciones: fiscalCalculo.totalPercepciones, total: fiscalCalculo.total }
    etapa('Ítems de NuevoComprobante y control del Total SES', control.clasificacion, `Total SES ${control.totalSes} · Total Final Documental ${totalDocumental} · diferencia ${control.diferenciaAbsoluta}`)
  } catch (error) {
    etapa('Ítems de NuevoComprobante y control del Total SES', 'ERROR', `${error.codigo ?? error.name}: ${error.message}`)
  }
  return { simulado: true, etapas, comparacion, validacion, conciliacion, items, control, fiscal }
}
