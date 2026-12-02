// Revisión de factura (circuito operativo): estado derivado de presentación, sin React ni red. No interpreta ni recalcula economía: la vista sale del
// DTO del adaptador y de las funciones del Review existente; las correcciones sólo se describen acá (las aplica y verifica el servidor).
import { catalogoTributarioContingencia, validarTributosContingencia } from '../comprobantes/nuevoComprobanteContingencia.js'
import { aplicarDecisionesReviewLabo2, cantidadesInciertas, construirVistaReview, tributoSinIdentidad } from '../labo2/labo2ReviewEstado.js'

// Tolerancia de redondeo ya usada por el Review para el total (0,05): aquí sólo decide qué diferencia se destaca.
const TOLERANCIA = 0.05
const numero = (valor) => Number(valor ?? 0)
const redondear = (valor) => Math.round(valor * 100) / 100

export const formatearImporte = (valor) => (valor == null || valor === ''
  ? '—'
  : Number(valor).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
export const formatearCantidad = (valor) => (valor == null || valor === ''
  ? '—'
  : Number(valor).toLocaleString('es-AR', { maximumFractionDigits: 6 }))
export const formatearCosto = (valor) => (valor == null || valor === ''
  ? '—'
  : Number(valor).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }))

// Texto que escribe el operador («2.059,57» o «2059.57») → decimal del contrato, o null si no es un número válido.
export const normalizarDecimal = (texto) => {
  let limpio = String(texto ?? '').trim()
  if (limpio.includes(',')) limpio = limpio.replace(/\./g, '').replace(',', '.')
  return /^\d{1,12}(\.\d{1,6})?$/.test(limpio) ? limpio : null
}
export const textoEditable = (valor) => (valor == null ? '' : String(valor).replace('.', ','))

const COLUMNA_BONIFICACION = /BONIF|DTO|DESC/i
// Valor IMPRESO de la bonificación (evidencia del documento): no hay campo económico ni cálculo asociado.
const bonificacionImpresa = (importes) => (importes ?? []).find((item) => COLUMNA_BONIFICACION.test(item.columna ?? ''))?.valor ?? null

const distinto = (a, b) => (a == null || b == null ? a !== b : Number(a) !== Number(b))
const suma = (lista, campo) => redondear((lista ?? []).reduce((total, item) => total + numero(item[campo]), 0))
const importe = (valor) => formatearImporte(Math.abs(numero(valor)))
const porcentaje = (valor) => String(Number(valor)).replace('.', ',')
const NOMBRE_IMPUESTO = { iclItc: 'ICL', idc: 'IDC' }

// El texto de cada verificación en lenguaje del operador. El texto original se conserva en el detalle técnico: acá no se agrega ni se quita ningún control.
const MENSAJES_OPERADOR = {
  FISCAL_BASE_IVA_LINEA: (h) => `El importe sobre el que se calculó el IVA (${importe(h.base)}) no coincide con el neto del renglón (${importe(h.neto)}).`,
  FISCAL_IVA_LINEA_INCOHERENTE: (h) => `El IVA del renglón (${importe(h.importe)}) no coincide con su neto por la alícuota (${importe(h.esperado)}).`,
  FISCAL_IMPUESTO_INTERNO_LINEA: (h) => `El impuesto interno del renglón (${importe(h.impuestoInterno)}) no coincide con la suma de sus partes (${importe(h.detalle)}).`,
  FISCAL_IVA_RENGLONES: (h) => `La suma del IVA de los renglones (${importe(h.renglones)}) no coincide con el IVA del pie (${importe(h.canonico)}).`,
  FISCAL_IMPUESTO_RENGLONES: (h) => `El ${NOMBRE_IMPUESTO[h.impuesto] ?? 'impuesto interno'} de los renglones (${importe(h.renglones)}) no coincide con el del pie (${importe(h.canonico)}).`,
  FISCAL_TOTAL_NO_CIERRA: (h) => mensajeTotal(h.diferencia),
  FISCAL_NETOS_VS_RENGLONES: (h) => `El neto del pie (${importe(h.documento)}) no coincide con la suma de los renglones (${importe(h.renglones)}).`,
  FISCAL_NETOS_SUMA_RENGLONES: (h) => `La suma de netos de los renglones (${importe(h.renglones)}) cambió respecto de la leída en la factura (${importe(h.declarada)}).`,
  FISCAL_IMPORTE_EN_RENGLONES: (h) => `La suma de impuestos de los renglones (${importe(h.renglones)}) cambió respecto de la leída en la factura (${importe(h.declarado)}).`,
  FISCAL_BASES_IVA_VS_NETO_GRAVADO: (h) => `El importe sobre el que se calculó el IVA (${importe(h.bases)}) no coincide con el neto gravado (${importe(h.gravado)}).`,
  FISCAL_IVA_ALICUOTA_INCOHERENTE: (h) => `El IVA ${porcentaje(h.alicuota)} % del pie (${importe(h.importe)}) no coincide con su cálculo (${importe(h.esperado)}).`,
}
const mensajeTotal = (diferencia) => `El total impreso difiere en ${importe(diferencia)} de la suma de neto, impuestos y percepciones.`
const mensajeOperador = (hallazgo) => MENSAJES_OPERADOR[hallazgo.codigo]?.(hallazgo) ?? 'Los importes del pie no son coherentes entre sí: compará el pie con la factura.'

const ADVERTENCIAS_OPERADOR = {
  DIFERENCIA_TOTAL_DOCUMENTAL: (a) => mensajeTotal(a.diferencia),
  FISCAL_COMPONENTE_SIN_RESOLVER: () => 'Hay un concepto del pie sin determinar aunque la factura muestra importes: revisalo.',
  ALICUOTA_DIFIERE_MAESTRO: () => 'Algún renglón tiene una alícuota de IVA distinta de la del artículo en SES.',
  PERCEPCION_SIN_IMPORTE: () => 'Hay una percepción sin importe legible: revisala en la factura.',
  FISCAL_IMPORTES_INFERIDOS: () => 'Algunos importes no figuran impresos y se dedujeron: verificalos contra la factura.',
}

// Una diferencia en el IVA impreso por renglón no cambia lo que se registra: si el IVA que SES calcula sobre los renglones coincide con el IVA del pie
// (misma tolerancia de siempre), queda sólo en el detalle técnico.
const SOLO_TECNICOS_SI_COINCIDE_IVA = ['FISCAL_IVA_LINEA_INCOHERENTE', 'FISCAL_IVA_RENGLONES']

// Renglones frente al pie: gravado es lo que tiene IVA (y lo del 0 % sólo si el pie lo identifica como gravado). Los renglones sin IVA pueden sumar
// MENOS que el no gravado más el exento (parte puede estar sólo en el pie); sumar más es una diferencia.
const netosDeRenglones = ({ formulario }) => {
  const ceroGravado = (formulario.ivaFilas ?? []).some((fila) => numero(fila.alicuota) === 0)
  const gravados = formulario.items.filter((item) => numero(item.alicuota_iva) !== 0 || ceroGravado)
  const sinIva = formulario.items.filter((item) => numero(item.alicuota_iva) === 0 && !ceroGravado)
  const declarado = redondear(numero(formulario.netosFiscales?.noGravado) + numero(formulario.netosFiscales?.exento))
  const enRenglones = suma(sinIva, 'importe_linea')
  return {
    ceroGravado, gravado: suma(gravados, 'importe_linea'), sinIva: enRenglones, declarado,
    excede: redondear(enRenglones - declarado) > TOLERANCIA,
    gravadoCoincide: Math.abs(redondear(suma(gravados, 'importe_linea') - suma(formulario.ivaFilas, 'base_imponible'))) <= TOLERANCIA,
  }
}
const mensajeSinIva = (netos) => `Los renglones sin IVA suman ${importe(netos.sinIva)} y la factura declara ${importe(netos.declarado)} como no gravado y exento.`
// Verificaciones que comparan netos contando juntos lo gravado y lo que no lo es: si por separado todo cierra, quedan en el detalle técnico.
const explicadoPorNetos = (hallazgo, netos) => ['FISCAL_NETOS_VS_RENGLONES', 'FISCAL_BASES_IVA_VS_NETO_GRAVADO'].includes(hallazgo.codigo)
  && netos.declarado > 0 && !netos.excede && netos.gravadoCoincide
const ivaCoincide = ({ formulario }) => Math.abs(redondear(suma(formulario.items, 'importe_iva') - suma(formulario.ivaFilas, 'importe_iva'))) <= TOLERANCIA
const esOperativo = (hallazgo, coincide, netos) => !(coincide && SOLO_TECNICOS_SI_COINCIDE_IVA.includes(hallazgo.codigo))
  && !(netos != null && explicadoPorNetos(hallazgo, netos))

export const construirFilasRevision = ({ fuente, dto, decisiones }) => {
  const aplicado = aplicarDecisionesReviewLabo2(dto, decisiones)
  const vista = construirVistaReview({ dto: aplicado, fuente })
  const lineas = new Map((fuente.respuesta?.renglones ?? []).map((renglon) => [renglon.numeroLinea, renglon]))
  const originales = new Map(((fuente.respuestaOriginal ?? fuente.respuesta)?.renglones ?? []).map((renglon) => [renglon.numeroLinea, renglon]))
  const conocidos = new Map((fuente.entrada?.conocidoPorSes?.articulosPorRenglon ?? []).map((item) => [item.numeroLinea, item]))
  const inciertas = new Map(cantidadesInciertas(dto, decisiones).map((incierta) => [incierta.numeroLinea, incierta]))
  const hallazgos = (vista.verificacionSes?.hallazgos ?? []).filter((hallazgo) => hallazgo.numeroLinea != null)
  const diferenciasMaestro = new Map((dto.metadataDocumental?.fiscalCompletoLaboratorio2?.diferenciasConMaestro ?? []).map((d) => [d.numeroLinea, d]))

  const coincide = ivaCoincide(aplicado)

  return vista.renglones.map((renglon) => {
    const delRenglon = hallazgos.filter((hallazgo) => hallazgo.numeroLinea === renglon.numeroLinea)
    const linea = lineas.get(renglon.numeroLinea) ?? {}
    const original = originales.get(renglon.numeroLinea) ?? {}
    const fiscal = linea.fiscalLinea ?? {}
    const incierta = inciertas.get(renglon.numeroLinea) ?? null
    const maestro = conocidos.get(renglon.numeroLinea)?.maestro ?? null
    // Con la cantidad sin elegir no hay un costo ni una cantidad determinados.
    const pendiente = incierta != null && incierta.elegida == null
    const corregidos = fuente.correcciones?.[String(renglon.numeroLinea)] == null ? [] : [
      ...(distinto(linea.cantidadFisica, original.cantidadFisica) ? ['cantidadFisica'] : []),
      ...(distinto(linea.costoUnitarioFisico, original.costoUnitarioFisico) ? ['costoUnitarioFisico'] : []),
      ...(distinto(linea.netoLinea, original.netoLinea) ? ['netoLinea'] : []),
      ...(distinto(fiscal.iva?.alicuota, original.fiscalLinea?.iva?.alicuota) ? ['alicuotaIva'] : []),
      ...['otroImpuestoInterno', 'iclItc', 'idc'].filter((campo) => distinto(fiscal[campo]?.importe, original.fiscalLinea?.[campo]?.importe)),
    ]
    const maestroDifiere = diferenciasMaestro.get(renglon.numeroLinea)
    return {
      numeroLinea: renglon.numeroLinea,
      descripcion: renglon.descripcionImpresa,
      codigoImpreso: renglon.codigoImpreso,
      cantidadImpresa: renglon.cantidadImpresa,
      articulo: renglon.articulo,
      // Sólo los renglones que Terra clasificó como artículo admiten correcciones.
      corregible: linea.tipoRenglon === 'ARTICULO',
      esCombustible: maestro?.esCombustible === true,
      pendiente,
      cantidadFisica: pendiente ? null : renglon.cantidadFisica,
      costoUnitarioFisico: pendiente ? null : renglon.costoUnitarioFisico,
      netoLinea: renglon.netoLinea,
      alicuotaIva: fiscal.iva?.alicuota ?? (renglon.alicuotaIva == null ? null : String(renglon.alicuotaIva)),
      importeIva: fiscal.iva?.importe ?? null,
      otroImpuestoInterno: fiscal.otroImpuestoInterno?.importe ?? null,
      iclItc: fiscal.iclItc?.importe ?? null,
      idc: fiscal.idc?.importe ?? null,
      bonificacion: bonificacionImpresa(renglon.importesDocumentales),
      importesDocumentales: renglon.importesDocumentales,
      costoReferencia: maestro?.precioCostoUnitarioReferenciaSes ?? null,
      explicacion: renglon.explicacion,
      incertidumbres: renglon.incertidumbres,
      alternativas: incierta == null ? [] : incierta.alternativas,
      elegida: incierta?.elegida ?? null,
      correccion: fuente.correcciones?.[String(renglon.numeroLinea)] ?? null,
      corregidos,
      original: {
        cantidadFisica: original.cantidadFisica ?? null, costoUnitarioFisico: original.costoUnitarioFisico ?? null, netoLinea: original.netoLinea ?? null,
        alicuotaIva: original.fiscalLinea?.iva?.alicuota ?? null, otroImpuestoInterno: original.fiscalLinea?.otroImpuestoInterno?.importe ?? null,
        iclItc: original.fiscalLinea?.iclItc?.importe ?? null, idc: original.fiscalLinea?.idc?.importe ?? null,
      },
      // Lo que el operador debe mirar (resalta el renglón) y, aparte, todas las verificaciones tal como las informa SES.
      discrepancias: [
        ...delRenglon.filter((hallazgo) => esOperativo(hallazgo, coincide)).map(mensajeOperador),
        ...(maestroDifiere == null ? [] : [`La alícuota de IVA de la factura (${porcentaje(maestroDifiere.ia)} %) es distinta de la del artículo en SES (${porcentaje(maestroDifiere.maestro)} %).`]),
      ],
      verificaciones: delRenglon.map((hallazgo) => hallazgo.mensaje),
    }
  })
}

// Columnas que sólo aparecen cuando algún renglón las informa.
export const columnasDinamicas = (filas) => {
  const hay = (campo) => filas.some((fila) => numero(fila[campo]) !== 0 || fila.corregidos.includes(campo))
  return {
    bonificacion: filas.some((fila) => numero(fila.bonificacion) !== 0),
    otroImpuestoInterno: hay('otroImpuestoInterno'),
    iclItc: hay('iclItc') || filas.some((fila) => fila.esCombustible),
    idc: hay('idc') || filas.some((fila) => fila.esCombustible),
  }
}

// Advertencias del comprobante (no bloquean), en lenguaje del operador. Las de cada renglón se muestran en su fila.
export const advertenciasRevision = ({ fuente, dto, decisiones }) => {
  const aplicado = aplicarDecisionesReviewLabo2(dto, decisiones)
  const vista = construirVistaReview({ dto: aplicado, fuente })
  const coincide = ivaCoincide(aplicado)
  const netos = netosDeRenglones(aplicado)
  const DISCREPANCIAS = ['DIFERENCIA_TOTAL_DOCUMENTAL', 'FISCAL_COMPONENTE_SIN_RESOLVER', 'BASE_CERO_SIN_IDENTIFICAR']
  const delDto = (aplicado.advertencias ?? [])
    .filter((advertencia) => advertencia.codigo !== 'TRIBUTO_REQUIERE_OPERADOR')
    // Una diferencia dentro de la tolerancia de redondeo se informa, pero no se presenta como discrepancia.
    .map((advertencia) => ({
      codigo: advertencia.codigo,
      mensaje: ADVERTENCIAS_OPERADOR[advertencia.codigo]?.(advertencia) ?? advertencia.mensaje,
      discrepancia: DISCREPANCIAS.includes(advertencia.codigo)
        && (advertencia.codigo !== 'DIFERENCIA_TOTAL_DOCUMENTAL' || Math.abs(numero(advertencia.diferencia)) > TOLERANCIA),
    }))
  const generales = (vista.verificacionSes?.hallazgos ?? [])
    .filter((hallazgo) => hallazgo.numeroLinea == null && hallazgo.codigo !== 'FISCAL_COMPONENTE_SIN_RESOLVER' && esOperativo(hallazgo, coincide, netos))
    .map((hallazgo, indice) => ({ codigo: `${hallazgo.codigo}:${indice}`, mensaje: mensajeOperador(hallazgo), discrepancia: true }))
  const estructura = vista.verificacionSes?.estructura?.valida === false
    ? [{ codigo: 'VERIFICACION_SES_ESTRUCTURA', mensaje: 'La lectura de la factura tiene problemas de estructura: compará cada renglón con el original.', discrepancia: true }]
    : []
  const sinIva = netos.excede ? [{ codigo: 'RENGLONES_SIN_IVA', mensaje: mensajeSinIva(netos), discrepancia: true }] : []
  // Dos controles que dicen lo mismo al operador se muestran una sola vez.
  return [...delDto, ...generales, ...estructura, ...sinIva].filter((a, indice, todas) => todas.findIndex((b) => b.mensaje === a.mensaje) === indice)
}

// Todas las verificaciones con su texto original, para consulta. No se oculta ni se elimina ninguna.
export const detalleTecnico = ({ fuente, dto, decisiones }) => {
  const aplicado = aplicarDecisionesReviewLabo2(dto, decisiones)
  const vista = construirVistaReview({ dto: aplicado, fuente })
  return [
    ...(vista.verificacionSes?.hallazgos ?? []).map((hallazgo) => hallazgo.mensaje),
    ...(vista.verificacionSes?.estructura?.errores ?? []),
    ...(aplicado.advertencias ?? []).filter((advertencia) => advertencia.codigo !== 'TRIBUTO_REQUIERE_OPERADOR').map((advertencia) => advertencia.mensaje),
  ]
}

export const hayDiscrepancias = (filas, advertencias) => filas.some((fila) => fila.discrepancias.length > 0) || advertencias.some((a) => a.discrepancia)

// Lo único que impide continuar. Las discrepancias de neto, impuestos o total sólo advierten (decisión del propietario).
export const bloqueosRevision = ({ dto, decisiones, totalDocumento }) => {
  const aplicado = aplicarDecisionesReviewLabo2(dto, decisiones)
  const bloqueos = []
  const sinElegir = cantidadesInciertas(aplicado, decisiones).filter((incierta) => incierta.elegida == null)
  if (sinElegir.length > 0) bloqueos.push(`Resolvé la cantidad del renglón ${sinElegir.map((incierta) => incierta.numeroLinea).join(', ')}.`)
  const tributos = validarTributosContingencia({
    tributosAdicionales: aplicado.formulario.tributosAdicionales,
    catalogo: catalogoTributarioContingencia(aplicado.metadataDocumental),
    pieOtros: aplicado.formulario.pieOtros,
  })
  const sinAsignar = aplicado.formulario.tributosAdicionales.some((tributo) => tributoSinIdentidad(tributo))
  if (tributos != null) bloqueos.push(sinAsignar ? 'Asigná el tributo y el rol SES de los conceptos del pie.' : tributos)
  if (totalDocumento === null) bloqueos.push('El documento no informa un total impreso único: no se puede confirmar el ingreso.')
  return bloqueos
}

// Conceptos económicos de esta factura. De cada uno se muestra lo que SES calcula sobre los renglones (con las correcciones del operador) o, si SES no
// lo calcula, el importe documental adoptado. Las diferencias con la factura sólo producen un mensaje cuando existen. Presentación: no ajusta ni
// distribuye nada. El total calculado es el total impreso menos la diferencia que ya informa el adaptador.
export const resumenPie = ({ fuente, dto, decisiones }) => {
  const aplicado = aplicarDecisionesReviewLabo2(dto, decisiones)
  const { formulario } = aplicado
  const items = formulario.items
  const fila = (concepto, factura, calculado) => {
    const diferencia = calculado == null ? null : redondear(calculado - factura)
    const destacar = diferencia != null && Math.abs(diferencia) > TOLERANCIA
    return {
      concepto, factura, calculado, diferencia, destacar,
      importe: calculado ?? factura,
      documental: calculado == null,
      mensaje: destacar ? `${concepto}: SES calcula ${formatearImporte(calculado)} y la factura indica ${formatearImporte(factura)} (diferencia ${importe(diferencia)}).` : null,
    }
  }
  const presente = (candidata) => numero(candidata.factura) !== 0 || numero(candidata.calculado) !== 0

  const netos = netosDeRenglones(aplicado)
  const alicuotas = [...new Set([...(formulario.ivaFilas ?? []).map((f) => Number(f.alicuota)), ...items.filter((i) => numero(i.importe_iva) !== 0).map((i) => Number(i.alicuota_iva))])].sort((a, b) => a - b)
  const iva = alicuotas.map((alicuota) => fila(
    `IVA ${porcentaje(alicuota)} %`,
    suma((formulario.ivaFilas ?? []).filter((f) => Number(f.alicuota) === alicuota), 'importe_iva'),
    suma(items.filter((item) => Number(item.alicuota_iva) === alicuota), 'importe_iva'),
  ))
  const icl = numero(formulario.pieOtros?.icl)
  const idc = numero(formulario.pieOtros?.idc)
  // `imp_interno` del pie e `importe_imp_interno` del ítem son el agregado (incluyen ICL e IDC): los restantes son la diferencia.
  const otrosFactura = redondear(numero(formulario.pieOtros?.imp_interno) - icl - idc)
  const otrosCalculado = redondear(suma(items, 'importe_imp_interno') - suma(items, 'importe_icl') - suma(items, 'importe_idc'))
  const tributos = (formulario.tributosAdicionales ?? [])
    .filter((tributo) => numero(tributo.importe) !== 0)
    .map((tributo) => fila(interpretacionTributo(fuente, tributo.claveConcepto)?.etiqueta ?? 'Percepción u otro tributo', numero(tributo.importe), null))

  const impreso = numero(formulario.totalManual)
  const sinExplicar = numero(dto.metadataDocumental?.diferenciaTotalDocumental)
  return {
    filas: [
      fila('Neto gravado', suma(formulario.ivaFilas, 'base_imponible'), netos.gravado),
      ...[fila('Neto no gravado', numero(formulario.netosFiscales?.noGravado), null), fila('Exento', numero(formulario.netosFiscales?.exento), null)].filter(presente),
      ...iva,
      ...[fila('ICL', icl, suma(items, 'importe_icl')), fila('IDC', idc, suma(items, 'importe_idc')), fila('Impuestos internos', otrosFactura, otrosCalculado)].filter(presente),
      ...tributos,
    ],
    avisos: netos.excede ? [mensajeSinIva(netos)] : [],
    total: {
      impreso, calculado: redondear(impreso - sinExplicar), diferencia: redondear(-sinExplicar), destacar: Math.abs(sinExplicar) > TOLERANCIA,
      mensaje: Math.abs(sinExplicar) > TOLERANCIA ? mensajeTotal(sinExplicar) : null,
    },
  }
}

const CLASES = { PERCEPCION_IVA: 'Percepción de IVA', PERCEPCION_IIBB: 'Percepción de Ingresos Brutos', PERCEPCION_MUNICIPAL: 'Percepción municipal', OTRO_TRIBUTO: 'Otro tributo' }

// Lo que Terra interpretó de cada tributo del DTO (por la clave `labo2:fiscal-percepcion-<índice>` que asigna el adaptador).
export const interpretacionTributo = (fuente, claveConcepto) => {
  const indice = /^labo2:fiscal-percepcion-(\d+)$/.exec(String(claveConcepto ?? ''))?.[1]
  const percepcion = indice == null ? null : fuente.respuesta?.resultadoFiscal?.percepciones?.[Number(indice)]
  if (percepcion == null) return null
  return {
    etiqueta: percepcion.etiqueta ?? null,
    clase: CLASES[percepcion.clase] ?? percepcion.clase ?? null,
    evidencia: percepcion.evidencia || null,
    renglonOrigen: percepcion.numeroLineaOrigen ?? null,
  }
}

// Correcciones de un renglón a partir de lo escrito en el editor. Devuelve las correcciones completas nuevas o { error }.
export const construirCorreccion = (correcciones, fila, valores) => {
  const actual = { ...(correcciones?.[String(fila.numeroLinea)] ?? {}) }
  const leer = (campo, vigente) => {
    const texto = valores[campo]
    if (texto === undefined || texto === textoEditable(vigente)) return undefined
    return normalizarDecimal(texto) ?? { invalido: campo }
  }
  const cambios = {
    cantidadFisica: leer('cantidadFisica', fila.cantidadFisica),
    costoUnitarioFisico: leer('costoUnitarioFisico', fila.costoUnitarioFisico),
    alicuotaIva: leer('alicuotaIva', fila.alicuotaIva),
    otroImpuestoInterno: leer('otroImpuestoInterno', fila.otroImpuestoInterno),
    iclItc: leer('iclItc', fila.iclItc),
    idc: leer('idc', fila.idc),
  }
  if (Object.values(cambios).some((valor) => valor?.invalido)) return { error: 'Ingresá números válidos (hasta 6 decimales).' }
  const { cantidadFisica, costoUnitarioFisico, ...impuestos } = cambios
  if (cantidadFisica !== undefined && !(Number(cantidadFisica) > 0)) return { error: 'La cantidad debe ser mayor que cero.' }
  const cantidadVigente = cantidadFisica ?? (fila.cantidadFisica == null ? null : String(fila.cantidadFisica))
  if (costoUnitarioFisico !== undefined) {
    if (cantidadVigente == null) return { error: 'Indicá la cantidad física antes de corregir el costo.' }
    delete actual.netoLinea
    Object.assign(actual, { cantidadFisica: cantidadVigente, costoUnitarioFisico })
  } else if (cantidadFisica !== undefined) {
    // Cambiar la cantidad conserva el neto vigente del renglón (aunque ese neto ya viniera de una corrección de costo).
    const netoCorregido = actual.costoUnitarioFisico != null || actual.netoLinea != null
    delete actual.costoUnitarioFisico
    actual.cantidadFisica = cantidadFisica
    if (netoCorregido) actual.netoLinea = String(fila.netoLinea)
  }
  for (const [campo, valor] of Object.entries(impuestos)) if (valor !== undefined) actual[campo] = valor
  if (Object.keys(actual).length === 0) return { correcciones: correcciones ?? {} }
  return { correcciones: { ...(correcciones ?? {}), [String(fila.numeroLinea)]: actual } }
}

export const quitarCorreccion = (correcciones, numeroLinea) => {
  const { [String(numeroLinea)]: _quitada, ...resto } = correcciones ?? {} // eslint-disable-line no-unused-vars
  return resto
}

// Borrador en memoria de ESTA pestaña, ligado a la ejecución: permite ir a Preparación y volver sin perder lo elegido. No se persiste: se pierde al
// recargar y nunca se aplica a otra ejecución.
const borradores = new Map()
const claveBorrador = (documentoId, ejecucionId) => `${documentoId}:${ejecucionId}`
export const guardarBorrador = (documentoId, ejecucionId, borrador) => { borradores.set(claveBorrador(documentoId, ejecucionId), borrador) }
export const leerBorrador = (documentoId, ejecucionId) => borradores.get(claveBorrador(documentoId, ejecucionId)) ?? null
export const olvidarBorrador = (documentoId, ejecucionId) => { borradores.delete(claveBorrador(documentoId, ejecucionId)) }
