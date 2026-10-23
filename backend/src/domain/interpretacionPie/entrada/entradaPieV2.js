import { decimalAString6, decimalDesde, normalizarDecimalDocumental } from '../../../utils/decimalCompras.js'
import { huellaEvidenciaRenglon } from '../../../utils/clasificacionRenglonesConfirmada.js'
import { aplicarVistaDerivadaDescuentos } from '../../../utils/descuentosComercialesAbsorbidos.js'
import {
  resolucionCantidadLineaConfirmada,
  resolucionEconomicaLineaConfirmada,
} from '../../../utils/documentoComprasValidator.js'
import { resolverCantidadDocumentalEconomica } from '../../../services/evaluadorEconomicoDocumentoComprasService.js'
import {
  conceptoTieneContratoLegacySuficiente,
  conciliarEconomiaDocumentoCompras,
  derivarToleranciasDocumentalesV1,
} from '../../../services/resolucionEconomicaRevisionDocumentoComprasService.js'
import { DESTINOS_TRIBUTO_LINEA_PIE_V2, MAGNITUDES_COLUMNA_PIE_V2, validarEntradaPieV2 } from '../contratoPieV2.js'

// Adaptador PURO (P2): construye la entrada exacta de verificarPieV2 a partir de los datos que Review
// ya confirmó. No decide ni reinterpreta nada económico: reutiliza los predicados de confirmación y
// las fórmulas de la conciliación vigente de SES, y verifica que sus totales coincidan exactamente
// con los de esa conciliación. Sin base, red, IA, entorno, reloj ni azar; no muta sus entradas.
// Las funciones que importa de servicios son puras (reciben la base, si alguna vez la necesitan, como
// parámetro, y este adaptador no las usa).
//
// Fuentes (todas del documento v2 confirmado, salvo los maestros y la configuración, que recibe):
//   observaciones del pie      datos.conceptosPieObservados (todas, sin descartar ninguna)
//   columnas                   datos.interpretacionColumnasDetalleConfirmada (semántica confirmada)
//                              + encabezado de datos.estructuraColumnasDetalle
//   magnitud de columna        NETO_LINEA e IMPORTE_TOTAL_LINEA: TOTAL_LINEA por definición;
//                              TRIBUTO_LINEA: la de la regla confirmada (interpretacionEconomicaConfirmada)
//                              que referencia su encabezado; cualquier otra: null (pendiente si se usa)
//   renglones                  datos.lineas: Cantidad SES confirmada, cantidad documental de SES, celdas
//   neto SES                   artículo: Cantidad SES × precio de costo SES + ajuste de precisión
//                              (costo SES = sin IVA ni tributos); concepto: su neto confirmado o legacy
//   IVA SES por alícuota       artículo: neto × alícuota del maestro; concepto: su IVA confirmado o legacy
//   tributos por línea         Cantidad SES × valor unitario SES confirmado, por destino
//   tolerancias                las de la conciliación vigente (derivadas o acumuladas)
//   contraste                  totalesExtraidos, ivaExtraido, tributosGlobalesExtraidos (sólo evidencia)
//
// Resultado: { construible: true, entrada, advertencias } o { construible: false, motivos,
// advertencias }. Nunca corrige datos ni elige en silencio: cada imposibilidad es un motivo.

export const VERSION_ADAPTADOR_ENTRADA_PIE_V2 = 'PIE_V2_ADAPTADOR_1'

const DESTINO_POR_CAMPO = Object.freeze({ impInterno: 'IMP_INTERNO', icl: 'ICL', idc: 'IDC' })
const MAGNITUD_POR_SEMANTICA = Object.freeze({ NETO_LINEA: 'TOTAL_LINEA', IMPORTE_TOTAL_LINEA: 'TOTAL_LINEA' })
const TOLERANCIA_IMPORTE_DOCUMENTAL = '0.010000'

const arreglo = (valor) => (Array.isArray(valor) ? valor : [])
const texto = (valor) => (typeof valor === 'string' ? valor : null)
const duplicados = (valores) => [...new Set(valores.filter((valor, indice) => valores.indexOf(valor) !== indice))]
const cero = () => decimalDesde('0')
const sumar = (valores) => valores.reduce((total, valor) => total.plus(valor), cero())
const decimalOpcional = (valor) => {
  try { return valor == null ? null : decimalDesde(valor) } catch { return null }
}
const maestrosParaConciliacion = (maestros) => new Map(maestros.map(({ articuloId, alicuotaIva }) => [articuloId, { alicuota_iva: alicuotaIva }]))
// Orden total y estable para listas de objetos serializables.
const ordenarPorJson = (lista) => [...lista].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : JSON.stringify(a) > JSON.stringify(b) ? 1 : 0))

// Naturaleza del neto de un renglón con alícuota 0: SÓLO una resolución humana vigente
// (lineas[].resolucionNaturalezaNeto, con la huella de la evidencia del renglón). Nunca se infiere por
// descripción, tipo de IVA, tributo ni ID. Devuelve { naturaleza } o null (con su motivo informado).
const NATURALEZAS_NETO_CERO = Object.freeze(['EXENTO', 'NETO_NO_GRAVADO'])
const naturalezaNetoCero = ({ linea, motivo }) => {
  const resolucion = linea.resolucionNaturalezaNeto
  if (resolucion == null) {
    return motivo('NATURALEZA_NETO_NO_DETERMINABLE', 'FALTA: con alícuota 0 el operador debe confirmar si el neto es exento o no gravado', linea.numeroLinea)
  }
  const claves = typeof resolucion === 'object' && !Array.isArray(resolucion) ? Object.keys(resolucion).sort().join(',') : ''
  // Forma exacta del contrato aprobado: { estado: CONFIRMADA, naturaleza, origen: OPERADOR, huellaEvidencia }.
  if (claves !== 'estado,huellaEvidencia,naturaleza,origen' || resolucion.estado !== 'CONFIRMADA'
    || !NATURALEZAS_NETO_CERO.includes(resolucion.naturaleza)
    || resolucion.origen !== 'OPERADOR' || typeof resolucion.huellaEvidencia !== 'string' || resolucion.huellaEvidencia.trim() === '') {
    return motivo('NATURALEZA_NETO_INVALIDA', 'La resolución de la naturaleza del neto no tiene la forma esperada', linea.numeroLinea)
  }
  if (resolucion.huellaEvidencia !== huellaEvidenciaRenglon(linea)) {
    return motivo('NATURALEZA_NETO_NO_DETERMINABLE', 'HUELLA_VENCIDA: la evidencia del renglón cambió después de confirmar su naturaleza', linea.numeroLinea)
  }
  return { naturaleza: resolucion.naturaleza }
}

// Naturaleza del neto según la alícuota: gravado si es mayor que 0 (una resolución de naturaleza ahí
// es incoherente); con alícuota 0, la resolución humana vigente.
const naturalezaNeto = ({ linea, alicuota, motivo }) => {
  if (!alicuota.isZero()) {
    if (linea.resolucionNaturalezaNeto != null) {
      return motivo('NATURALEZA_NETO_SOBRE_RENGLON_GRAVADO', 'El renglón tiene alícuota de IVA mayor que 0: no admite una naturaleza exenta o no gravada', linea.numeroLinea)
    }
    return { naturaleza: 'NETO_GRAVADO' }
  }
  return naturalezaNetoCero({ linea, motivo })
}

const articuloIdResuelto = (linea) => {
  const id = linea?.resolucionArticulo?.articuloId
  return linea?.tipoLinea === 'ARTICULO' && linea.resolucionArticulo?.estado === 'RESUELTO' && Number.isSafeInteger(id) && id > 0 ? id : null
}

// Economía SES de un ARTÍCULO confirmado (mismas fórmulas que la conciliación vigente).
const economiaArticulo = ({ linea, maestro, motivo }) => {
  const numeroLinea = linea.numeroLinea
  if (articuloIdResuelto(linea) === null) return motivo('ARTICULO_NO_RESUELTO', 'El artículo del renglón no está resuelto', numeroLinea)
  if (!resolucionCantidadLineaConfirmada(linea.resolucionCantidad)) return motivo('CANTIDAD_SES_NO_CONFIRMADA', 'La Cantidad SES del renglón no está confirmada', numeroLinea)
  if (!resolucionEconomicaLineaConfirmada(linea)) return motivo('ECONOMIA_LINEA_NO_CONFIRMADA', 'La resolución económica del renglón no está confirmada', numeroLinea)
  const alicuota = decimalOpcional(maestro?.alicuotaIva)
  if (alicuota === null || alicuota.isNegative()) return motivo('ALICUOTA_IVA_NO_DISPONIBLE', 'El maestro SES del artículo no informa una alícuota de IVA válida', numeroLinea)
  const naturaleza = naturalezaNeto({ linea, alicuota, motivo })
  if (naturaleza === null) return null
  const resolucion = linea.resolucionEconomica
  const cantidadSes = decimalDesde(linea.resolucionCantidad.cantidadSesConfirmada)
  const neto = cantidadSes.times(resolucion.precioCosto.valorUnitarioSesConfirmado).plus(resolucion.ajustePrecisionNeto.valorConfirmado)
  const tributos = Object.entries(DESTINO_POR_CAMPO)
    .filter(([campo]) => resolucion[campo] != null)
    .map(([campo, destino]) => ({ destino, importe: cantidadSes.times(resolucion[campo].valorUnitarioSesConfirmado) }))
  return { neto, naturaleza: naturaleza.naturaleza, alicuota: decimalAString6(alicuota), iva: neto.times(alicuota).dividedBy(100), tributos }
}

// Economía SES de un CONCEPTO (misma fuente que la conciliación: resolución confirmada o contrato
// documental legacy suficiente).
const economiaConcepto = ({ linea, motivo }) => {
  const numeroLinea = linea.numeroLinea
  let neto
  let iva
  let alicuota
  if (resolucionEconomicaLineaConfirmada(linea)) {
    neto = decimalDesde(linea.resolucionEconomica.ajustePrecisionNeto.netoDocumental)
    iva = decimalDesde(linea.resolucionEconomica.iva.importeDocumental)
    alicuota = decimalDesde(linea.resolucionEconomica.iva.alicuotaConfirmada)
  } else if (conceptoTieneContratoLegacySuficiente(linea)) {
    const cantidad = decimalOpcional(linea.extraido?.cantidad)
    const precio = decimalOpcional(linea.extraido?.precioUnitarioFinal)
    neto = decimalOpcional(linea.extraido?.netoLinea) ?? (cantidad !== null && precio !== null ? cantidad.times(precio) : null)
    alicuota = decimalOpcional(linea.extraido?.ivaAlicuota)
    iva = decimalOpcional(linea.extraido?.ivaImporte) ?? (neto !== null && alicuota !== null ? neto.times(alicuota).dividedBy(100) : null)
    if (neto === null || iva === null) return motivo('ECONOMIA_CONCEPTO_NO_DISPONIBLE', 'El concepto no tiene neto e IVA determinables', numeroLinea)
    if (alicuota === null) return motivo('IVA_CONCEPTO_SIN_ALICUOTA', 'El IVA del concepto no informa su alícuota', numeroLinea)
  } else {
    return motivo('ECONOMIA_CONCEPTO_NO_DISPONIBLE', 'El concepto no tiene resolución económica confirmada ni contrato documental suficiente', numeroLinea)
  }
  if (alicuota.isNegative()) return motivo('IVA_CONCEPTO_SIN_ALICUOTA', 'La alícuota de IVA del concepto no es válida', numeroLinea)
  const naturaleza = naturalezaNeto({ linea, alicuota, motivo })
  if (naturaleza === null) return null
  return { neto, naturaleza: naturaleza.naturaleza, alicuota: decimalAString6(alicuota), iva, tributos: [] }
}

// Columnas confirmadas con su magnitud documental (si la hay).
const construirColumnas = ({ datos, motivo, advertencia }) => {
  const confirmadas = arreglo(datos.interpretacionColumnasDetalleConfirmada?.columnas)
  const encabezados = new Map(arreglo(datos.estructuraColumnasDetalle).map((columna) => [columna.ordenColumna, texto(columna.encabezadoObservado)]))
  const semanticas = new Map(confirmadas.map(({ ordenColumna, semantica }) => [ordenColumna, semantica]))
  const magnitudTributo = new Map()
  const reglas = datos.interpretacionEconomicaConfirmada?.reglas ?? {}
  for (const destino of DESTINOS_TRIBUTO_LINEA_PIE_V2) {
    const regla = reglas[destino]
    if (regla?.tipo !== 'COLUMNA') continue
    const coincidentes = arreglo(datos.estructuraColumnasEconomicas)
      .filter((columna) => columna.encabezadoObservado === regla.encabezado)
      .map(({ ordenColumna }) => ordenColumna)
    if (coincidentes.length !== 1) {
      motivo('REGLA_TRIBUTO_COLUMNA_AMBIGUA', `La regla confirmada de ${destino} no identifica una única columna (${coincidentes.length})`)
      continue
    }
    const [ordenColumna] = coincidentes
    if (semanticas.get(ordenColumna) !== 'TRIBUTO_LINEA') {
      motivo('REGLA_TRIBUTO_SOBRE_COLUMNA_NO_TRIBUTARIA', `La regla confirmada de ${destino} referencia la columna ${ordenColumna}, que no está confirmada como tributo de línea`)
      continue
    }
    if (magnitudTributo.has(ordenColumna)) {
      motivo('COLUMNA_CON_DOS_TRIBUTOS', `La columna ${ordenColumna} está referenciada por más de una regla de tributo`)
      continue
    }
    magnitudTributo.set(ordenColumna, MAGNITUDES_COLUMNA_PIE_V2.includes(regla.magnitud) ? regla.magnitud : null)
  }
  return confirmadas
    .filter(({ semantica }) => semantica !== 'NO_APLICA')
    .map(({ ordenColumna, semantica }) => {
      const magnitud = semantica === 'TRIBUTO_LINEA' ? (magnitudTributo.get(ordenColumna) ?? null) : (MAGNITUD_POR_SEMANTICA[semantica] ?? null)
      if (semantica === 'TRIBUTO_LINEA' && magnitud === null) {
        advertencia('MAGNITUD_PENDIENTE', `La magnitud del tributo de la columna ${ordenColumna} no está determinada: un control que la sume quedará pendiente`)
      }
      return { ordenColumna, encabezado: encabezados.get(ordenColumna) ?? null, magnitud }
    })
    .sort((a, b) => a.ordenColumna - b.ordenColumna)
}

export const construirEntradaPieV2 = ({
  datos,
  maestros = [],
  configuracionTributos = [],
  catalogoTributario = null,
  decisionesOperador = [],
  resolucionesTributariasOperador = [],
  respuestaIA = null,
  contexto = null,
}) => {
  const motivos = []
  const advertencias = []
  const motivo = (codigo, detalle, numeroLinea = null) => {
    motivos.push({ codigo, detalle, numeroLinea })
    return null
  }
  const advertencia = (codigo, detalle) => advertencias.push({ codigo, detalle })
  const noConstruible = () => ({ construible: false, motivos, advertencias })

  // ── Precondiciones ──
  if (datos?.schemaVersion !== 'compras_documento_v2') {
    motivo('DOCUMENTO_NO_V2', 'El pie v2 sólo se construye para documentos compras_documento_v2')
    return noConstruible()
  }
  if (datos.verificacionDocumental?.confirmada !== true) motivo('VERIFICACION_DOCUMENTAL_NO_CONFIRMADA', 'La Verificación Documental no está confirmada')
  const observados = arreglo(datos.conceptosPieObservados)
  if (observados.length === 0) motivo('SIN_OBSERVACIONES_PIE', 'El documento no tiene observaciones físicas del pie: no puede interpretarse con v2')
  if (datos.interpretacionColumnasDetalleConfirmada == null) motivo('COLUMNAS_NO_CONFIRMADAS', 'La interpretación de columnas del detalle no está confirmada')

  // ── Integridad (nunca último-gana ni suma silenciosa) ──
  const lineas = arreglo(datos.lineas)
  for (const orden of duplicados(arreglo(datos.estructuraColumnasDetalle).map(({ ordenColumna }) => ordenColumna))) motivo('COLUMNA_DUPLICADA', `estructuraColumnasDetalle repite la columna ${orden}`)
  for (const orden of duplicados(arreglo(datos.interpretacionColumnasDetalleConfirmada?.columnas).map(({ ordenColumna }) => ordenColumna))) motivo('COLUMNA_DUPLICADA', `La interpretación confirmada repite la columna ${orden}`)
  for (const numero of duplicados(lineas.map(({ numeroLinea }) => numeroLinea))) motivo('RENGLON_DUPLICADO', `El renglón ${numero} está repetido`, numero)
  for (const linea of lineas) {
    for (const orden of duplicados(arreglo(linea.extraido?.valoresColumnasDetalleObservados).map(({ ordenColumna }) => ordenColumna))) {
      motivo('CELDA_DUPLICADA', `El renglón ${linea.numeroLinea} repite la celda de la columna ${orden}`, linea.numeroLinea)
    }
  }
  for (const id of duplicados(maestros.map(({ articuloId }) => articuloId))) motivo('MAESTRO_DUPLICADO', `El maestro del artículo ${id} está repetido`)
  if (motivos.length > 0) return noConstruible()

  // ── Economía SES confirmada por renglón ──
  const maestroPorId = new Map(maestros.map((maestro) => [maestro.articuloId, maestro]))
  const { evaluacion: { absorbidos } } = aplicarVistaDerivadaDescuentos(datos)
  const economicas = lineas.filter((linea) => ['ARTICULO', 'CONCEPTO'].includes(linea.tipoLinea) && !absorbidos.has(linea.numeroLinea))
  const evaluadas = economicas.map((linea) => (linea.tipoLinea === 'ARTICULO'
    ? economiaArticulo({ linea, maestro: maestroPorId.get(articuloIdResuelto(linea)), motivo })
    : economiaConcepto({ linea, motivo })))
  if (economicas.length === 0) motivo('SIN_RENGLONES_ECONOMICOS', 'El documento no tiene renglones con economía')
  const columnas = construirColumnas({ datos, motivo, advertencia })
  if (motivos.length > 0) return noConstruible()

  const netoExacto = sumar(evaluadas.map(({ neto }) => neto))
  const ivaPorAlicuota = new Map()
  for (const { alicuota, iva } of evaluadas) ivaPorAlicuota.set(alicuota, (ivaPorAlicuota.get(alicuota) ?? cero()).plus(iva))
  const tributosPorDestino = new Map()
  for (const { tributos } of evaluadas) {
    for (const { destino, importe } of tributos) tributosPorDestino.set(destino, (tributosPorDestino.get(destino) ?? cero()).plus(importe))
  }

  // Equivalencia con la conciliación vigente: mismos totales, exactos a 6 decimales.
  const maestrosConciliacion = maestrosParaConciliacion(maestros)
  const conciliacion = conciliarEconomiaDocumentoCompras({ datos, maestrosPorId: maestrosConciliacion })
  if (conciliacion?.netoCalculado != null) {
    const propios = {
      netoCalculado: decimalAString6(netoExacto),
      ivaCalculado: decimalAString6(sumar([...ivaPorAlicuota.values()])),
      tributosLineaCalculados: decimalAString6(sumar([...tributosPorDestino.values()])),
    }
    for (const [campo, valor] of Object.entries(propios)) {
      if (conciliacion[campo] !== valor) motivo('DIVERGENCIA_CON_CONCILIACION', `${campo}: adaptador ${valor}, conciliación ${conciliacion[campo]}`)
    }
  } else {
    advertencia('CONCILIACION_SIN_TOTALES', 'La conciliación vigente no informa totales para contrastar (faltan totales documentales)')
  }
  if (motivos.length > 0) return noConstruible()

  // Tolerancias: las mismas que usa la conciliación vigente.
  const acumulada = decimalDesde(TOLERANCIA_IMPORTE_DOCUMENTAL).times(economicas.length)
  const derivadas = derivarToleranciasDocumentalesV1({ datos, maestrosPorId: maestrosConciliacion })
  const semanticaCantidad = datos.resolucionCantidadDocumento?.semanticaCantidad
  const columnasIncluidas = new Set(columnas.map(({ ordenColumna }) => ordenColumna))

  const entrada = {
    contexto: contexto == null ? null : { documentoId: texto(contexto.documentoId), versionDatos: texto(contexto.versionDatos) },
    documento: {
      // Todas las observaciones físicas, en orden de lectura (las proyecciones viajan sólo como contraste).
      conceptosPieObservados: observados
        .map((observado, indice) => ({ observado, indice }))
        .sort((a, b) => (Number(a.observado?.orden) || 0) - (Number(b.observado?.orden) || 0) || a.indice - b.indice)
        .map(({ observado }) => structuredClone(observado)),
      totalesExtraidos: datos.totalesExtraidos == null ? null : structuredClone(datos.totalesExtraidos),
      ivaExtraido: datos.ivaExtraido == null ? null : structuredClone(datos.ivaExtraido),
      tributosGlobalesExtraidos: datos.tributosGlobalesExtraidos == null ? null : structuredClone(datos.tributosGlobalesExtraidos),
    },
    detalle: {
      columnas,
      renglones: [...lineas].sort((a, b) => a.numeroLinea - b.numeroLinea).map((linea) => {
        const cantidadDocumental = resolverCantidadDocumentalEconomica({ linea, semanticaCantidad })
        return {
          numeroLinea: linea.numeroLinea,
          cantidadDocumental: cantidadDocumental.motivo ? null : decimalAString6(cantidadDocumental.valor),
          cantidadSes: resolucionCantidadLineaConfirmada(linea.resolucionCantidad) ? linea.resolucionCantidad.cantidadSesConfirmada : null,
          celdas: arreglo(linea.extraido?.valoresColumnasDetalleObservados)
            .filter(({ ordenColumna }) => columnasIncluidas.has(ordenColumna))
            .map(({ ordenColumna, valorObservado, valorDecimal }) => ({
              ordenColumna,
              valorImpreso: texto(valorObservado),
              valorNumerico: normalizarDecimalDocumental(valorDecimal),
            }))
            .sort((a, b) => a.ordenColumna - b.ordenColumna),
        }
      }),
      // Neto SES SIN IVA y SIN ningún tributo (costo SES × Cantidad SES + ajuste; neto de conceptos),
      // por naturaleza: gravado o, con alícuota 0, la naturaleza confirmada por el operador.
      netoSes: Object.fromEntries(['NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO'].map((naturaleza) => [
        naturaleza, decimalAString6(sumar(evaluadas.filter((item) => item.naturaleza === naturaleza).map(({ neto }) => neto))),
      ])),
      ivaSes: [...ivaPorAlicuota]
        .sort(([a], [b]) => decimalDesde(a).comparedTo(decimalDesde(b)))
        .map(([alicuota, importe]) => ({ alicuota, importe: decimalAString6(importe) })),
      tributosLinea: DESTINOS_TRIBUTO_LINEA_PIE_V2
        .filter((destino) => tributosPorDestino.has(destino))
        .map((destino) => ({ destino, importe: decimalAString6(tributosPorDestino.get(destino)) })),
      tolerancias: {
        neto: decimalAString6(derivadas?.neto ?? acumulada),
        iva: decimalAString6(derivadas?.iva ?? acumulada),
        tributosLinea: decimalAString6(acumulada),
      },
    },
    configuracionTributos: ordenarPorJson(configuracionTributos.map((item) => structuredClone(item))),
    // Snapshot del catálogo tributario local, tal como lo provee quien llama (P2 no lo consulta).
    catalogoTributario: catalogoTributario == null ? null : {
      tributos: [...catalogoTributario.tributos].sort((a, b) => a - b),
      roles: [...catalogoTributario.roles].map((rol) => ({ ...rol })).sort((a, b) => a.tributosRolesID - b.tributosRolesID),
    },
    decisiones: {
      ia: respuestaIA == null ? null : structuredClone(respuestaIA),
      operador: [...decisionesOperador].map((item) => structuredClone(item)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      // Elecciones tributarias locales del operador: P2 sólo las transporta.
      resolucionesTributariasOperador: [...resolucionesTributariasOperador].map((item) => ({ ...item }))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) || a.tributoSesId - b.tributoSesId),
    },
  }
  const validacion = validarEntradaPieV2(entrada)
  if (!validacion.valida) {
    for (const error of validacion.errores) motivo('ENTRADA_NO_VALIDA', error)
    return noConstruible()
  }
  return { construible: true, entrada, advertencias }
}

// ── Totales impresos de los renglones con el pie resuelto (Review V3, Paso 5) ──
// ECONOMIA difiere la comprobación `totalesImpresos` cuando la diferencia la explican conceptos globales
// del pie todavía sin resolver (TOTALES_IMPRESOS_DEPENDEN_DEL_PIE). Acá se completa con la MISMA
// conciliación vigente, con los tributos globales que el resultado v2 verificado resolvió (su rol
// tributario confirmado). La proyección v1 no interviene: es sólo informativa. Del total esperado de los
// renglones sólo se excluye lo que esa conciliación excluye (las percepciones), nunca todos los tributos
// globales. Estados:
//   SIN_TOTALES_IMPRESOS  el documento no informa el total impreso de todos los renglones: no hay nada
//                         que comprobar y el flujo sigue igual
//   NO_VERIFICABLE        hay totales impresos, pero la conciliación no tiene los datos para
//                         comprobarlos: no se da por aprobado
//   PIE_NO_VERIFICADO     el pie todavía no está verificado: la comprobación queda pendiente
//   CONCILIA / NO_CONCILIA
export const ESTADOS_TOTALES_IMPRESOS_PIE_V2 = Object.freeze({
  SIN_TOTALES_IMPRESOS: 'SIN_TOTALES_IMPRESOS',
  NO_VERIFICABLE: 'NO_VERIFICABLE',
  PIE_NO_VERIFICADO: 'PIE_NO_VERIFICADO',
  CONCILIA: 'CONCILIA',
  NO_CONCILIA: 'NO_CONCILIA',
})

export const comprobarTotalesImpresosPieV2 = ({ datos, maestros = [], resultado }) => {
  const E = ESTADOS_TOTALES_IMPRESOS_PIE_V2
  const maestrosPorId = maestrosParaConciliacion(arreglo(maestros))
  const conciliar = (tributosGlobalesResueltos) => conciliarEconomiaDocumentoCompras({ datos, maestrosPorId, tributosGlobalesResueltos })
  const sinPie = conciliar([])
  if (sinPie == null) return { estado: E.SIN_TOTALES_IMPRESOS }
  if (sinPie.motivo === 'DATOS_INSUFICIENTES') {
    const conTotales = arreglo(datos.lineas).some(({ tipoLinea, extraido }) => ['ARTICULO', 'CONCEPTO'].includes(tipoLinea)
      && extraido?.importeTotalLinea != null)
    return conTotales ? { estado: E.NO_VERIFICABLE, motivo: 'DATOS_INSUFICIENTES' } : { estado: E.SIN_TOTALES_IMPRESOS }
  }
  if (sinPie.sumaTotalesImpresos == null) return { estado: E.SIN_TOTALES_IMPRESOS }
  if (resultado?.apto !== true || resultado.verificacionV2?.estado !== 'VERIFICADA') return { estado: E.PIE_NO_VERIFICADO }
  const conciliacion = conciliar(arreglo(resultado.tributosGlobales)
    .filter(({ estado }) => estado === 'RESUELTO')
    .map(({ importe, tributosRolesID }) => ({ importe, tributosRolesID })))
  return {
    estado: conciliacion.comprobaciones.totalesImpresos ? E.CONCILIA : E.NO_CONCILIA,
    sumaTotalesImpresos: conciliacion.sumaTotalesImpresos,
    conceptosGlobalesExcluidosDeLineas: conciliacion.conceptosGlobalesExcluidosDeLineas,
    totalEsperadoLineas: conciliacion.totalEsperadoLineas,
    diferenciaTotalesImpresos: conciliacion.diferenciaTotalesImpresos,
  }
}
