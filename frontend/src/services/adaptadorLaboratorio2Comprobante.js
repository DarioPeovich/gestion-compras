import Decimal from 'decimal.js'

import { calcularImportesItemPrecarga } from './adaptadorDocumentoComprobante.js'
import { packCompraPrecargado } from './packCompraArticulo.js'
import { inicializarActualizacionCosto } from '../utils/actualizacionCostoComprobante.js'
import { prepararPeriodoFiscal } from '../utils/periodoFiscal.js'

const VERSION_COMPACTA = 'LABORATORIO_2_RESPUESTA_COMPACTA_1'
const decimal = (valor, campo) => {
  try { return new Decimal(String(valor)) } catch { throw new Error(`${campo} no es un decimal válido`) }
}
const fijo6 = (valor) => decimal(valor, 'valor').toDecimalPlaces(6).toFixed(6)
const numero = (valor, campo) => decimal(valor, campo).toNumber()
const normalizar = (valor) => String(valor ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase()
const cantidadDocumental = (valor) => {
  const texto = String(valor ?? '').trim()
  if (/^\d{1,3}(\.\d{3})*,\d+$/.test(texto) || /^\d+,\d+$/.test(texto)) return texto.replace(/\./g, '').replace(',', '.')
  return texto
}

// Punto de venta y número conservan sus ceros iniciales: un valor numérico (o un texto numérico más corto que el ancho habitual)
// se completa con ceros; un texto ya completo o más largo se respeta tal cual.
const numeracionDocumental = (valor, ancho) => {
  const texto = String(valor ?? '').trim()
  return /^\d+$/.test(texto) ? texto.padStart(ancho, '0') : texto
}

const coincidenciaUnica =(lista, predicado, mensaje) => {
  const coincidencias = lista.filter(predicado)
  if (coincidencias.length !== 1) throw new Error(mensaje)
  return coincidencias[0]
}

const importePorColumna = (renglon, columnas) => {
  const admitidas = new Set(columnas.map(normalizar))
  const importes = (renglon.importesDocumentales ?? []).filter((item) => admitidas.has(normalizar(item.columna)))
  if (importes.length !== 1) return null
  return decimal(importes[0].valor, `renglón ${renglon.numeroLinea}`)
}

const ivaDocumentalLinea = (renglon) => {
  const item = (renglon.importesDocumentales ?? []).find((importe) => normalizar(importe.columna) === 'IVA')
  if (item == null) return new Decimal(0)
  const valor = decimal(item.valor, `IVA del renglón ${renglon.numeroLinea}`)
  return normalizar(item.concepto).includes('UNITARIO') && renglon.cantidadFisica != null
    ? valor.mul(renglon.cantidadFisica)
    : valor
}

const observarDecimal = (observaciones, patrones) => {
  const texto = observaciones.join(' ')
  for (const patron of patrones) {
    const coincidencia = patron.exec(texto)
    if (coincidencia) return decimal(coincidencia[1], 'observaciones')
  }
  return null
}

// Pie estructurado que Luna guardó en la entrada (observadoEnDocumento.pie): netos, IVA y conceptos tal como están impresos. Es la
// fuente preferida; las entradas que no lo traen conservan la reconstrucción anterior desde las observaciones de la IA.
const importeEstructurado = (valor) => (valor == null || valor === '' ? null : decimal(valor, 'pie documental'))
const sumaImportes = (valores) => valores.reduce((total, valor) => total.plus(valor), new Decimal(0))
const esImpuestoInterno = (concepto) => normalizar(concepto?.descripcionImpresa).includes('INTERN')
const componentesPieEstructurado = (pie) => {
  if (pie == null || typeof pie !== 'object') return null
  const iva = importeEstructurado(pie.totales?.iva)
    ?? (Array.isArray(pie.iva) && pie.iva.length > 0 && pie.iva.every((fila) => fila?.importe != null)
      ? sumaImportes(pie.iva.map((fila) => decimal(fila.importe, 'IVA del pie')))
      : null)
  const conceptos = (Array.isArray(pie.conceptos) ? pie.conceptos : []).filter((concepto) => concepto?.importe != null && concepto.importe !== '')
  const internos = conceptos.filter(esImpuestoInterno)
  return {
    neto: importeEstructurado(pie.totales?.netoGravado),
    iva,
    impuestoInterno: sumaImportes(internos.map((c) => decimal(c.importe, 'impuesto interno del pie'))),
    otrosConceptos: sumaImportes(conceptos.filter((c) => !esImpuestoInterno(c)).map((c) => decimal(c.importe, 'concepto del pie'))),
  }
}

const resumenFiscal = ({ respuesta, totalDocumental, pieEstructurado = null, conceptosFiscales = [] }) => {
  const observaciones = respuesta.observaciones ?? []
  const estructurado = componentesPieEstructurado(pieEstructurado)
  const sumaNetos = respuesta.renglones.reduce((total, renglon) => total.plus(renglon.netoLinea ?? 0), new Decimal(0))
  const neto = estructurado?.neto ?? observarDecimal(observaciones, [
    /subtotal impreso de\s+([0-9]+(?:\.[0-9]+)?)/i,
    /subtotal de\s+([0-9]+(?:\.[0-9]+)?)/i,
    /neto gravado del pie,?\s+([0-9]+(?:\.[0-9]+)?)/i,
  ]) ?? sumaNetos
  const iva = estructurado?.iva ?? observarDecimal(observaciones, [
    /([0-9]+(?:\.[0-9]+)?)\s+de IVA/i,
    /IVA.*?frente a\s+([0-9]+(?:\.[0-9]+)?)\s+en el pie/i,
  ]) ?? respuesta.renglones.reduce((total, renglon) => total.plus(ivaDocumentalLinea(renglon)), new Decimal(0))
  const impuestoInterno = estructurado?.impuestoInterno ?? observarDecimal(observaciones, [
    /([0-9]+(?:\.[0-9]+)?)\s+de impuestos internos/i,
    /impuestos internos.*?frente a\s+([0-9]+(?:\.[0-9]+)?)\s+en el pie/i,
  ]) ?? respuesta.renglones.reduce((total, renglon) => total.plus(renglon.impuestoInterno ?? 0), new Decimal(0))
  const icl = respuesta.renglones.reduce((total, renglon) => total.plus(importePorColumna(renglon, ['ICL', 'ITC']) ?? 0), new Decimal(0))
  const idc = respuesta.renglones.reduce((total, renglon) => total.plus(importePorColumna(renglon, ['IDC']) ?? 0), new Decimal(0))
  // Sin total en el documento no se inventa uno: sólo se propone un total CALCULADO con los componentes impresos del pie
  // (neto gravado, IVA, impuestos internos y demás conceptos), marcado como no verificado, que el operador debe confirmar.
  let total
  let totalCalculado = null
  if (totalDocumental == null || totalDocumental === '') {
    if (estructurado?.neto == null || estructurado.iva == null) {
      throw new Error('El documento no informa su total y el pie documental no alcanza para proponer uno calculado')
    }
    total = neto.plus(iva).plus(impuestoInterno).plus(estructurado.otrosConceptos).toDecimalPlaces(2)
    totalCalculado = {
      valor: total.toFixed(2),
      estado: 'CALCULADO_NO_VERIFICADO',
      etiqueta: 'TOTAL CALCULADO — NO VERIFICADO EN DOCUMENTO',
      componentes: { netoGravado: neto.toFixed(2), iva: iva.toFixed(2), impuestoInterno: impuestoInterno.toFixed(2), otrosConceptos: estructurado.otrosConceptos.toFixed(2) },
      confirmadoPorOperador: false,
    }
  } else {
    total = decimal(totalDocumental, 'total documental')
  }
  const residual = total.minus(neto).minus(iva).minus(impuestoInterno).toDecimalPlaces(2)
  if (residual.isNegative()) throw new Error('La composición fiscal supera el total documental')
  // Con conceptos fiscales identificados (renglones del pie como «Percepción IVA») sus importes documentales son exactos: el
  // residual deja de ser el tributo y lo que sobre o falte respecto del total impreso queda como diferencia visible, sin absorberse.
  const sumaFiscales = sumaImportes(conceptosFiscales.map((concepto) => concepto.importe))
  const diferencia = conceptosFiscales.length === 0 ? new Decimal(0) : residual.minus(sumaFiscales).toDecimalPlaces(2)
  return { neto, iva, impuestoInterno, icl, idc, total, residual, totalCalculado, conceptosFiscales, diferencia }
}

const resolverTipo = ({ documento, entrada, tiposComprobante }) => {
  const tipoImpreso = normalizar(entrada.observadoEnDocumento?.comprobante?.tipo)
  const letra = normalizar(documento?.comprobante?.letra) || (tipoImpreso.endsWith(' A') ? 'A' : '')
  const codigo = letra === 'A' ? 'FacCmp_A' : null
  if (codigo == null) throw new Error('La prueba sólo admite las Facturas A guardadas')
  const ficha = coincidenciaUnica(tiposComprobante, (tipo) => tipo.descrip_abrev === codigo, 'El tipo Factura A no tiene una coincidencia SES única')
  return { categoria: 'Factura', tipoId: String(ficha.id), ficha }
}

const resolverIva = ({ alicuota, tiposIva }) => {
  const ficha = coincidenciaUnica(
    tiposIva,
    (tipo) => decimal(tipo.alicuota, 'alícuota IVA').minus(alicuota).abs().lte('0.01'),
    `La alícuota ${alicuota}% no tiene una coincidencia IVA SES única`,
  )
  return { iva_tipo_id: String(ficha.ivaTiposID), alicuota_iva: Number(ficha.alicuota) }
}

const CAMPOS_ECONOMICOS_ARTICULO = ['cantidadFisica', 'costoUnitarioFisico', 'netoLinea', 'impuestoInterno']

// ARTICULO (con artículo SES), CONCEPTO (concepto comercial materializable con cantidad e importe propios) o FISCAL (concepto del pie,
// p. ej. Percepción IVA: sin artículo y sin valores económicos de artículo). Lo que no encaja en ninguno se rechaza, no se supone.
const clasificarRenglon = ({ observado, conocido, economico }) => {
  if (observado.clasificacion === 'CONCEPTO') return 'CONCEPTO'
  if (conocido?.articuloSesId != null) return 'ARTICULO'
  if (observado.clasificacion === 'ARTICULO') throw new Error(`El renglón ${observado.numeroLinea} es un artículo pero no tiene artículo SES`)
  if (CAMPOS_ECONOMICOS_ARTICULO.every((campo) => economico[campo] == null)) return 'FISCAL'
  throw new Error(`El renglón ${observado.numeroLinea} no tiene artículo SES y trae valores económicos de artículo: no se puede clasificar como artículo ni como concepto fiscal`)
}

// Concepto fiscal del pie: importe documental exacto (todas sus columnas deben coincidir) y, si el pie estructurado lista sus
// conceptos, correspondencia exacta con uno de ellos (que aporta la identidad). Sin esa correspondencia se rechaza.
const conceptoFiscalDe = ({ observado, economico, pie, usados }) => {
  const importes = economico.importesDocumentales ?? []
  if (importes.length === 0) throw new Error(`El concepto fiscal del renglón ${observado.numeroLinea} no informa su importe documental`)
  const valores = importes.map((item) => decimal(item.valor, `importe del renglón ${observado.numeroLinea}`))
  if (valores.some((valor) => !valor.equals(valores[0]))) throw new Error(`El concepto fiscal del renglón ${observado.numeroLinea} informa importes contradictorios`)
  const importe = valores[0]
  if (!importe.greaterThan(0)) throw new Error(`El concepto fiscal del renglón ${observado.numeroLinea} no tiene un importe positivo`)
  const conceptosPie = Array.isArray(pie?.conceptos) ? pie.conceptos : []
  let claveConcepto = `labo2:renglon-${observado.numeroLinea}`
  if (conceptosPie.length > 0) {
    const indice = conceptosPie.findIndex((concepto, i) => !usados.has(i) && !esImpuestoInterno(concepto) && concepto?.importe != null && concepto.importe !== '' && decimal(concepto.importe, 'concepto del pie').equals(importe))
    if (indice === -1) throw new Error(`El importe ${importe.toFixed(2)} del renglón ${observado.numeroLinea} no coincide con ningún concepto del pie documental`)
    usados.add(indice)
    claveConcepto = conceptosPie[indice].claveConcepto ?? claveConcepto
  }
  return { numeroLinea: observado.numeroLinea, claveConcepto, descripcion: observado.descripcionImpresa ?? null, importe }
}

const crearItem = ({ observado, conocido, confirmado, economico, ficha, tiposIva, indice }) => {
  const concepto = observado.clasificacion === 'CONCEPTO'
  const cantidad = concepto ? decimal(cantidadDocumental(observado.cantidadImpresa), `cantidad del renglón ${observado.numeroLinea}`) : decimal(economico.cantidadFisica, `cantidad física del renglón ${observado.numeroLinea}`)
  if (!cantidad.isPositive()) throw new Error(`El renglón ${observado.numeroLinea} no tiene una cantidad positiva`)
  const neto = decimal(economico.netoLinea, `neto del renglón ${observado.numeroLinea}`)
  const costo = concepto ? neto.div(cantidad).toDecimalPlaces(6) : decimal(economico.costoUnitarioFisico, `costo del renglón ${observado.numeroLinea}`)
  const ajuste = neto.minus(cantidad.mul(costo)).toDecimalPlaces(6)
  const alicuota = conocido?.maestro?.alicuotaIva ?? (neto.isZero() ? '0' : ivaDocumentalLinea(economico).div(neto).mul(100).toDecimalPlaces(6).toString())
  const iva = resolverIva({ alicuota, tiposIva })
  const esCombustible = concepto ? false : conocido?.maestro?.esCombustible
  if (!concepto && typeof esCombustible !== 'boolean') throw new Error(`El artículo del renglón ${observado.numeroLinea} no informa si es combustible`)

  const iclTotal = esCombustible ? importePorColumna(economico, ['ICL', 'ITC']) : null
  const idcTotal = esCombustible ? importePorColumna(economico, ['IDC']) : null
  if (esCombustible && (iclTotal == null || idcTotal == null)) throw new Error(`El combustible del renglón ${observado.numeroLinea} no discrimina ICL/ITC e IDC`)
  const internoUnitario = !concepto && !esCombustible && economico.impuestoInterno != null
    ? decimal(economico.impuestoInterno, `impuesto interno del renglón ${observado.numeroLinea}`).div(cantidad).toDecimalPlaces(6)
    : new Decimal(0)

  const base = {
    _uid: `labo2-${observado.numeroLinea}-${indice}`,
    hfsql_articulos_id: concepto ? -99 : ficha.articulos_id,
    descripcion: concepto ? observado.descripcionImpresa : ficha.descripcion,
    cod_barras: concepto ? null : ficha.cod_barras ?? null,
    pack_cantidad: concepto ? null : ficha.pack_cantidad,
    pack_compra: concepto ? null : ficha.pack_compra,
    cod_proveedor: concepto ? null : ficha.cod_proveedor ?? ficha.codigo_proveedor ?? null,
    codigoProveedor: concepto ? null : observado.codigoImpreso,
    actualizarCodigoProveedor: false,
    ...(concepto ? {} : packCompraPrecargado({ usarPackCompra: true, packCompra: confirmado.packCompraConfirmadoRevision }, ficha)),
    cod_ses: concepto ? null : ficha.cod_ses ?? ficha.codigo_ses ?? ficha.articulos_id,
    articulo_codigo: concepto ? null : ficha.cod_ses ?? ficha.codigo_ses ?? ficha.cod_barras ?? ficha.articulos_id,
    cantidad: cantidad.toNumber(),
    precio_costo_original: concepto ? 0 : Number(ficha.precio_costo ?? 0),
    precio_costo: costo.toNumber(),
    ajuste_precision_neto: fijo6(ajuste),
    actualizar_costo: false,
    ...iva,
    es_combustible: esCombustible,
    icl_unit: iclTotal == null ? 0 : iclTotal.div(cantidad).toDecimalPlaces(6).toNumber(),
    idc_unit: idcTotal == null ? 0 : idcTotal.div(cantidad).toDecimalPlaces(6).toNumber(),
    imp_interno_monto: internoUnitario.toNumber(),
  }
  return { ...base, ...calcularImportesItemPrecarga(base) }
}

export const crearDtoNuevoComprobanteDesdeLaboratorio2 = ({
  fuente, documento, proveedor, articulosPorId, tiposComprobante, tiposIva, tributos = [], tributosRoles = [], ahora = new Date(),
}) => {
  const { entrada, respuesta } = fuente
  if (respuesta?.version !== VERSION_COMPACTA) throw new Error('La respuesta guardada no es COMPACTA_1')
  if (fuente.metricas?.modelo !== 'gpt-6.1-terra' || fuente.metricas?.razonamiento !== 'low') throw new Error('La respuesta guardada no corresponde a Terra Low')
  const observados = entrada?.observadoEnDocumento?.renglones ?? []
  if (observados.length !== respuesta.renglones.length) throw new Error('La entrada y la respuesta tienen distinta cantidad de renglones')
  const conocidos = new Map((entrada.conocidoPorSes?.articulosPorRenglon ?? []).map((item) => [item.numeroLinea, item]))
  const confirmados = new Map((entrada.confirmadoPorOperador?.renglones ?? []).map((item) => [item.numeroLinea, item]))
  const economicos = new Map(respuesta.renglones.map((item) => [item.numeroLinea, item]))
  const pieEntrada = entrada.observadoEnDocumento?.pie ?? null
  const conceptosFiscales = []
  const conceptosPieUsados = new Set()
  const items = []
  observados.forEach((observado, indice) => {
    const conocido = conocidos.get(observado.numeroLinea)
    const economico = economicos.get(observado.numeroLinea)
    if (economico == null || economico.articuloSesId !== (conocido?.articuloSesId ?? null)) throw new Error(`El renglón ${observado.numeroLinea} no conserva su identidad`)
    if (clasificarRenglon({ observado, conocido, economico }) === 'FISCAL') {
      conceptosFiscales.push(conceptoFiscalDe({ observado, economico, pie: pieEntrada, usados: conceptosPieUsados }))
      return
    }
    const confirmado = confirmados.get(observado.numeroLinea) ?? null
    const ficha = conocido?.articuloSesId == null ? null : articulosPorId[conocido.articuloSesId]
    if (conocido?.articuloSesId != null && (ficha == null || Number(ficha.articulos_id) !== conocido.articuloSesId || confirmado == null)) throw new Error(`El artículo o PackCompra del renglón ${observado.numeroLinea} no está disponible`)
    items.push(crearItem({ observado, conocido, confirmado, economico, ficha, tiposIva, indice }))
  })

  const comprobante = documento?.comprobante ?? {}
  const pieEstructurado = entrada.observadoEnDocumento?.pie ?? null
  const totalDocumental = comprobante.total ?? documento?.total ?? pieEstructurado?.totales?.total ?? null
  const fiscal = resumenFiscal({ respuesta, totalDocumental, pieEstructurado, conceptosFiscales })
  const ivaItem = items.find((item) => Number(item.alicuota_iva) > 0)
  if (ivaItem == null) throw new Error('No se pudo determinar el IVA del comprobante')
  const tipo = resolverTipo({ documento, entrada, tiposComprobante })
  const fecha = comprobante.fechaEmision ?? documento?.fechaEmision ?? ''
  const periodoFiscal = prepararPeriodoFiscal({ fechaEmision: fecha, ahora }).seleccionado
  const tributoDe = (claveConcepto, importe) => ({
    claveConcepto, origen: 'LABORATORIO_2_COMPACTA_1', tributoSesId: null,
    tributosSubTablaID: null, tributosRolesID: null, rolNombre: '', tributoNombre: '', tributoNombreAbrev: '',
    importe: importe.toNumber(), representadoEnLineas: false,
  })
  const pendienteTributario = conceptosFiscales.length > 0
    ? conceptosFiscales.map((concepto) => tributoDe(concepto.claveConcepto, concepto.importe))
    : fiscal.residual.greaterThan(0)
    ? [{
        claveConcepto: 'labo2:residual-pie', origen: 'LABORATORIO_2_COMPACTA_1', tributoSesId: null,
        tributosSubTablaID: null, tributosRolesID: null, rolNombre: '', tributoNombre: '', tributoNombreAbrev: '',
        importe: fiscal.residual.toNumber(), representadoEnLineas: false,
      }]
    : []

  return {
    origen: 'LABORATORIO_2_COMPACTA_1',
    modo: 'CONTINGENCIA',
    documentoId: documento.id,
    tipo,
    proveedor: { proveedorId: proveedor.id, ficha: proveedor },
    formulario: {
      categoria: tipo.categoria,
      tipoId: tipo.tipoId,
      proveedorId: String(proveedor.id),
      proveedorSeleccionado: proveedor,
      puntoVenta: numeracionDocumental(entrada.observadoEnDocumento.comprobante.puntoVenta, 4),
      nroComprobante: numeracionDocumental(entrada.observadoEnDocumento.comprobante.numero, 8),
      fecha,
      fechaVto: fecha,
      periodoFiscal,
      modoIngreso: 'detallado',
      items: inicializarActualizacionCosto(items),
      ivaFilas: [{
        _uid: 'iva-labo2-documental', iva_tipo_id: ivaItem.iva_tipo_id, alicuota: ivaItem.alicuota_iva,
        base_imponible: fiscal.neto.toNumber(), importe_iva: fiscal.iva.toNumber(), _importeEditado: true,
      }],
      pieOtros: { icl: fiscal.icl.toNumber(), idc: fiscal.idc.toNumber(), imp_interno: fiscal.impuestoInterno.toNumber(), iibb: 0, munic: 0 },
      pieFiscalOrigen: { iva: true, icl: true, idc: true, imp_interno: true },
      tributosAdicionales: pendienteTributario,
      referenciasEstructurales: [],
      totalManual: fiscal.total.toNumber(),
      motivo: '',
      actualizarStock: false,
      sucursalId: '',
      depositoId: '',
    },
    metadataDocumental: {
      modo: 'CONTINGENCIA',
      schemaVersion: 'compras_documento_v2',
      casoLaboratorio2: fuente.caso,
      ejecucionLaboratorio2: fuente.ejecucionId,
      catalogoTributario: { tributos, roles: tributosRoles },
      ...(fiscal.totalCalculado == null ? {} : { totalCalculado: fiscal.totalCalculado }),
      // Renglones documentales que son conceptos fiscales del pie: no son ítems; conservan su identidad e importe documental exacto.
      conceptosFiscalesLaboratorio2: conceptosFiscales.map((concepto) => ({ numeroLinea: concepto.numeroLinea, claveConcepto: concepto.claveConcepto, descripcion: concepto.descripcion, importe: concepto.importe.toFixed(2) })),
      pendientesContingencia: {
        items: [], renglones: [], pie: pendienteTributario.map((item) => ({ claveConcepto: item.claveConcepto, descripcion: conceptosFiscales.find((concepto) => concepto.claveConcepto === item.claveConcepto)?.descripcion ?? 'Concepto adicional del pie', importe: item.importe, motivo: 'TRIBUTO_SIN_ID_LOCAL' })),
      },
    },
    advertencias: [
      ...(fiscal.totalCalculado == null ? [] : [{ codigo: 'TOTAL_CALCULADO_NO_VERIFICADO', mensaje: `${fiscal.totalCalculado.etiqueta}: ${fiscal.totalCalculado.valor}. El documento no informa su total; confirmalo antes de continuar.` }]),
      ...(pendienteTributario.length > 0 ? [{ codigo: 'TRIBUTO_REQUIERE_OPERADOR', mensaje: `Seleccioná el tributo SES y su rol para ${pendienteTributario.length === 1 ? 'el importe documental' : 'los importes documentales'} de ${pendienteTributario.map((item) => item.importe.toFixed(2)).join(' y ')}.` }] : []),
      ...(fiscal.diferencia.isZero() ? [] : [{ codigo: 'DIFERENCIA_TOTAL_DOCUMENTAL', mensaje: `El total documental ${fiscal.total.toFixed(2)} difiere en ${fiscal.diferencia.toFixed(2)} de la suma del neto, el IVA, los impuestos internos y los conceptos fiscales impresos. No se distribuye ni se corrige automáticamente.` }]),
    ],
  }
}

export const resumirFiscalLaboratorio2 = resumenFiscal
