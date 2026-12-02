import Decimal from 'decimal.js'

import { calcularImportesItemPrecarga } from './adaptadorDocumentoComprobante.js'
import { inicializarActualizacionCosto } from '../utils/actualizacionCostoComprobante.js'
import { prepararPeriodoFiscal } from '../utils/periodoFiscal.js'

const VERSION_COMPACTA = 'LABORATORIO_2_RESPUESTA_COMPACTA_1'
// COMPACTA_2 conserva los renglones de COMPACTA_1 sin cambios y agrega `pieFiscal` estructurado: con él se arma el pie del DTO (neto, IVA,
// impuestos internos, ICL/IDC, percepciones y otros tributos) en lugar de reconstruirlo desde el texto libre de las observaciones.
const VERSION_COMPACTA_2 = 'LABORATORIO_2_RESPUESTA_COMPACTA_2'
// FISCAL_EXPERIMENTAL_1 = COMPACTA_2 + fiscalLinea (IVA e impuestos de cada renglón) + resultadoFiscal (pie económico final). La IA entrega esa
// interpretación fiscal completa: el adaptador sólo la TRANSPORTA al formato de NuevoComprobante (no infiere alícuotas, no reconstruye
// impuestos, no usa `pieFiscal` ni la proyección de SES para armar importes) y deja visibles las diferencias que informa la IA.
const VERSION_FISCAL_COMPLETO = 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1'
// FISCAL_CLASIFICADO_1 (PROMPT_8.1) = FISCAL_EXPERIMENTAL_1 + tipoRenglon (ARTICULO | CONCEPTO_COMERCIAL | PERCEPCION) por renglón + numeroLineaOrigen por
// percepción. Terra clasifica y vincula; SES verifica la coherencia en el servidor (verificacionSes.clasificacion) y acá sólo lo traslada: no asocia
// percepciones por importes ni por descripciones. Ante cualquier inconsistencia se informa y no se continúa (no se descarta ni se duplica nada).
const VERSION_FISCAL_CLASIFICADO = 'LABORATORIO_2_RESPUESTA_FISCAL_CLASIFICADO_1'
// FISCAL_INCERTIDUMBRE_1 (PROMPT_8.2) = FISCAL_CLASIFICADO_1 + alternativasCantidad por renglón (unidades físicas frente a packs, declaradas por Terra cuando no puede determinarlo).
const VERSION_FISCAL_INCERTIDUMBRE = 'LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1'
const VERSIONES_ADMITIDAS = [VERSION_COMPACTA, VERSION_COMPACTA_2, VERSION_FISCAL_COMPLETO, VERSION_FISCAL_CLASIFICADO, VERSION_FISCAL_INCERTIDUMBRE]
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

// ── Pie fiscal estructurado de COMPACTA_2 ───────────────────────────────────────────────────────────────────────────────────────────
// La IA interpretó el pie (clase, importe, tratamiento) y SES lo verificó UNA sola vez, en el servidor: `verificacionSes.pieFiscal.proyeccion`
// (analizarPieFiscal) es la única lectura fiscal del pie que consumen la verificación y esta hidratación. Acá sólo se la transporta al formato
// de NuevoComprobante: no se suma ningún concepto por su clase (sólo lo que la IA marcó REGISTRAR, una vez), lo NO_REGISTRAR queda como
// evidencia, lo INDETERMINADO queda pendiente para el operador, no se completa ni se corrige ningún importe, no se toma ningún valor de las
// observaciones ni del OCR y no hay reglas por proveedor.
const proyeccionDe = (fuente) => {
  const proyeccion = fuente?.verificacionSes?.pieFiscal?.proyeccion ?? null
  if (proyeccion == null) throw new Error('Falta la verificación fiscal de SES (proyección del pie) de la interpretación COMPACTA_2')
  return proyeccion
}
const importeProyectado = (valor) => (valor == null || valor === '' ? null : decimal(valor, 'proyección fiscal'))
const TOLERANCIA_NETO = new Decimal('0.05')

// Alícuota que se aplica a un concepto cuyo renglón no informa su IVA ni tiene maestro SES: sólo si el pie de la IA declara UNA única
// alícuota para todo su IVA y su neto gravado reproduce la suma de los netos de TODOS los renglones (verificado: el concepto está en esa
// base). Es la propia decisión del pie de la IA llevada al renglón, nunca una alícuota supuesta; si no se cumple, no hay alícuota.
const alicuotaUnicaDelPie = ({ proyeccion, respuesta }) => {
  const filas = Array.isArray(proyeccion.iva) ? proyeccion.iva : []
  if (filas.length === 0 || filas.some((fila) => fila.alicuota == null) || proyeccion.netoGravado == null) return null
  const alicuotas = [...new Set(filas.map((fila) => decimal(fila.alicuota, 'alícuota del pie').toFixed(2)))]
  if (alicuotas.length !== 1 || !decimal(alicuotas[0], 'alícuota del pie').greaterThan(0)) return null
  const netos = sumaImportes(respuesta.renglones.map((renglon) => renglon.netoLinea ?? 0))
  return decimal(proyeccion.netoGravado, 'neto gravado del pie').minus(netos).abs().lte(TOLERANCIA_NETO) ? alicuotas[0] : null
}

// Percepciones y otros tributos del pie que la IA indica registrar (ya filtrados por la proyección). Cada uno queda SIN identidad SES (el
// operador elige tributo y rol: Terra no identifica tributos de SES). Un renglón fiscal ya detectado con el mismo importe es el mismo concepto:
// se reutiliza, no se duplica. Lo INDETERMINADO que los renglones no explican no se agrega: se informa para que lo resuelva el operador.
const tributosDelPieCompacta2 = ({ proyeccion, pieEntrada, conceptosFiscales, conceptosPieUsados }) => {
  const nuevos = []
  const yaRepresentados = new Set()
  const conceptosPie = Array.isArray(pieEntrada?.conceptos) ? pieEntrada.conceptos : []
  for (const concepto of Array.isArray(proyeccion.adicionales) ? proyeccion.adicionales : []) {
    const importe = decimal(concepto.importe, 'importe del pie fiscal')
    const existente = conceptosFiscales.findIndex((fiscal, indice) => !yaRepresentados.has(indice) && fiscal.importe.equals(importe))
    if (existente !== -1) { yaRepresentados.add(existente); continue }
    const indicePie = conceptosPie.findIndex((candidato, indice) => !conceptosPieUsados.has(indice) && !esImpuestoInterno(candidato) && candidato?.importe != null && candidato.importe !== '' && decimal(candidato.importe, 'concepto del pie').equals(importe))
    if (indicePie !== -1) conceptosPieUsados.add(indicePie)
    nuevos.push({
      numeroLinea: null,
      claveConcepto: indicePie !== -1 ? (conceptosPie[indicePie].claveConcepto ?? `labo2:pie-${concepto.ordenAparicion}`) : `labo2:pie-${concepto.ordenAparicion ?? nuevos.length}`,
      descripcion: concepto.etiqueta ?? null,
      importe,
    })
  }
  const indeterminados = (Array.isArray(proyeccion.pendientes) ? proyeccion.pendientes : []).map((concepto) => ({ etiqueta: concepto.etiqueta, importe: decimal(concepto.importe, 'importe pendiente del pie') }))
  return { nuevos, indeterminados }
}

// Filas de IVA del DTO desde el IVA a registrar de la proyección (una por alícuota). Lo que una fila no informa se completa sólo con evidencia
// explícita y única: la alícuota con la única alícuota de los artículos; la base con el neto gravado del pie cuando hay una sola fila. Si no
// hay forma única de completarlo o la alícuota no tiene una coincidencia SES única, se rechaza (no se cae en una fila genérica).
const filasIvaCompacta2 = ({ proyeccion, tiposIva, items }) => {
  const filas = Array.isArray(proyeccion.iva) ? proyeccion.iva : []
  if (filas.length === 0) return null
  const alicuotasDeItems = [...new Set(items.map((item) => Number(item.alicuota_iva)).filter((alicuota) => alicuota > 0))]
  const porAlicuota = new Map()
  for (const fila of filas) {
    const alicuota = fila.alicuota ?? (alicuotasDeItems.length === 1 ? String(alicuotasDeItems[0]) : null)
    if (alicuota == null) throw new Error('El IVA del pie no informa su alícuota y los artículos no la determinan')
    const base = fila.base ?? (filas.length === 1 ? proyeccion.netoGravado : null)
    if (base == null) throw new Error('El IVA del pie no informa su base y el pie no la determina')
    const iva = resolverIva({ alicuota, tiposIva })
    const actual = porAlicuota.get(iva.alicuota_iva) ?? { ...iva, base: new Decimal(0), importe: new Decimal(0) }
    actual.base = actual.base.plus(decimal(base, 'base del IVA'))
    actual.importe = actual.importe.plus(decimal(fila.importe, 'importe del IVA'))
    porAlicuota.set(iva.alicuota_iva, actual)
  }
  return [...porAlicuota.values()].map((fila) => ({
    _uid: `iva-labo2-documental-${fila.alicuota_iva}`, iva_tipo_id: fila.iva_tipo_id, alicuota: fila.alicuota_iva,
    base_imponible: fila.base.toNumber(), importe_iva: fila.importe.toNumber(), _importeEditado: true,
  }))
}

// Resumen fiscal de COMPACTA_2 desde la proyección: neto e IVA del pie de la IA; ICL/IDC e impuestos internos de los renglones (lo que la IA
// informó por renglón, acumulado al armar los ítems) más lo que el pie suma por sí mismo. Cuando algo no viene del pie queda explícito en
// `origen*` y como advertencia; nada se toma de las observaciones ni del OCR.
const resumenFiscalCompacta2 = ({ respuesta, totalDocumental, proyeccion, acumulado, conceptosFiscales = [] }) => {
  const netoPie = importeProyectado(proyeccion.netoGravado)
  const neto = netoPie ?? respuesta.renglones.reduce((total, renglon) => total.plus(renglon.netoLinea ?? 0), new Decimal(0))
  const filasIva = Array.isArray(proyeccion.iva) ? proyeccion.iva : []
  const ivaPie = filasIva.length === 0 ? null : sumaImportes(filasIva.map((fila) => decimal(fila.importe, 'IVA del pie')))
  const iva = ivaPie ?? respuesta.renglones.reduce((total, renglon) => total.plus(ivaDocumentalLinea(renglon)), new Decimal(0))
  const delPie = proyeccion.delPie ?? {}
  const impuestoInterno = acumulado.impuestoInterno.plus(delPie.impuestoInterno ?? 0)
  const icl = acumulado.icl.plus(delPie.icl ?? 0)
  const idc = acumulado.idc.plus(delPie.idc ?? 0)
  const otrosConceptos = sumaImportes(conceptosFiscales.map((concepto) => concepto.importe))
  let total
  let totalCalculado = null
  if (totalDocumental == null || totalDocumental === '') {
    if (netoPie == null || ivaPie == null) throw new Error('El documento no informa su total y el pie documental no alcanza para proponer uno calculado')
    total = neto.plus(iva).plus(impuestoInterno).plus(icl).plus(idc).plus(otrosConceptos).toDecimalPlaces(2)
    totalCalculado = {
      valor: total.toFixed(2),
      estado: 'CALCULADO_NO_VERIFICADO',
      etiqueta: 'TOTAL CALCULADO — NO VERIFICADO EN DOCUMENTO',
      componentes: { netoGravado: neto.toFixed(2), iva: iva.toFixed(2), impuestoInterno: impuestoInterno.plus(icl).plus(idc).toFixed(2), otrosConceptos: otrosConceptos.toFixed(2) },
      confirmadoPorOperador: false,
    }
  } else {
    total = decimal(totalDocumental, 'total documental')
  }
  // Un excedente no se rechaza ni se absorbe: queda como diferencia visible, igual que un faltante.
  const residual = total.minus(neto).minus(iva).minus(impuestoInterno).minus(icl).minus(idc).toDecimalPlaces(2)
  const diferencia = residual.minus(otrosConceptos).toDecimalPlaces(2)
  return {
    neto, iva, impuestoInterno, icl, idc, total, residual, totalCalculado, conceptosFiscales, diferencia, estructurado: true,
    origenNeto: netoPie == null ? 'RENGLONES' : proyeccion.origenNeto, origenIva: ivaPie == null ? 'RENGLONES' : 'PIE_FISCAL',
  }
}

// ── FISCAL_EXPERIMENTAL_1: transporte de fiscalLinea y resultadoFiscal ──────────────────────────────────────────────────────────────
// Un importe null (INCIERTO / no discriminado) nunca se toma como cero al interpretar: en el DTO numérico queda en 0 SÓLO si el documento no lo
// discrimina, y se declara en `sinInformar`; si faltara un importe que el total necesita, el total impreso no cierra y la diferencia queda visible.
const importeFiscalOpcional = (campo, nombre) => (campo?.importe == null || campo.importe === '' ? null : decimal(campo.importe, nombre))
const componentesOpcionalesDe = (fuente) => {
  const componentes = fuente?.verificacionSes?.fiscalCompleto?.componentesOpcionales ?? null
  if (componentes == null) throw new Error('Falta la verificación fiscal de SES (estado de los componentes opcionales) de la interpretación FISCAL_EXPERIMENTAL_1')
  return componentes
}
const alicuotaDeFiscalLinea = (fiscalLinea, numeroLinea) => {
  const alicuota = fiscalLinea?.iva?.alicuota
  if (alicuota == null || alicuota === '') throw new Error(`La IA no informó la alícuota de IVA del renglón ${numeroLinea} (origen ${fiscalLinea?.iva?.origen ?? 'sin dato'}): resolvelo antes de continuar`)
  return decimal(alicuota, `alícuota de IVA del renglón ${numeroLinea}`).toString()
}

// `componentesOpcionales`: estado de cada componente opcional según la verificación de SES (única lectura, hecha en el servidor): CERO_DETERMINADO,
// INFORMADO, NO_INFORMADO (sin evidencia de la IA: se puede continuar si el total concilia) o SIN_RESOLVER (la IA entregó importes de ese
// componente pero no lo resolvió: queda pendiente aunque el total concilie). El DTO numérico lleva 0 para un componente no informado, pero el
// estado y la procedencia se conservan en la metadata: un cero determinado y un no informado nunca se confunden.
const resumenFiscalCompleto = ({ resultado, renglones = [], totalDocumental, conceptosFiscales, pendientesPercepciones, tiposIva, componentesOpcionales }) => {
  const sinInformar = []
  const sinResolver = []
  const requerido = (valor, nombre) => { if (valor == null || valor === '') throw new Error(`El resultado fiscal de la IA no informa ${nombre}`); return decimal(valor, nombre) }
  const opcional = (valor, nombre) => {
    if (valor != null && valor !== '') return decimal(valor, nombre)
    const componente = Object.values(componentesOpcionales).find((c) => c.nombre === nombre)
    if (componente == null) throw new Error(`La verificación fiscal de SES no informa el estado de ${nombre}`)
    if (componente.estado === 'SIN_RESOLVER') sinResolver.push(componente)
    else sinInformar.push(nombre)
    return new Decimal(0)
  }
  const noGravado = opcional(resultado.netos?.noGravado, 'netos.noGravado')
  const exento = opcional(resultado.netos?.exento, 'netos.exento')
  // Un comprobante sin nada gravado (todo exento o no gravado) puede no informar neto gravado: sólo si ninguna fila de IVA tiene alícuota positiva.
  const sinGravado = (resultado.netos?.gravado == null || resultado.netos.gravado === '')
    && noGravado.plus(exento).greaterThan(0)
    && !(resultado.ivaPorAlicuota ?? []).some((fila) => fila.alicuota != null && fila.alicuota !== '' && decimal(fila.alicuota, 'alícuota fiscal').greaterThan(0))
  const neto = sinGravado ? new Decimal(0) : requerido(resultado.netos?.gravado, 'el neto gravado')
  // Una alícuota con importe 0 y SIN base informada es una alícuota sin operaciones gravadas (p. ej. «IVA 10,5: $ 0,00» impreso en el pie): no hay
  // una base que transportar y no se inventa una (null no se convierte en 0). Se omite de las filas de IVA sólo si ningún renglón de la IA ni
  // otra fila de la misma alícuota informa un importe o una base positivos para ella (evidencia contradictoria); con IVA positivo, o si el
  // importe falta, se mantiene la exigencia de base. La fila original sigue íntegra en resultadoFiscal (metadata).
  const sinBaseNiOperaciones = (fila, i) => {
    if (fila.base != null && fila.base !== '') return false
    if (fila.importe == null || fila.importe === '' || !decimal(fila.importe, `el importe del IVA ${i + 1}`).isZero()) return false
    const alicuota = decimal(requerido(fila.alicuota, `la alícuota del IVA ${i + 1}`), `la alícuota del IVA ${i + 1}`)
    const positivo = (valor) => valor != null && valor !== '' && decimal(valor, 'importe fiscal').greaterThan(0)
    const mismaAlicuota = (otra) => otra != null && otra !== '' && decimal(otra, 'alícuota fiscal').equals(alicuota)
    const contradice = (resultado.ivaPorAlicuota ?? []).some((otra, j) => j !== i && mismaAlicuota(otra.alicuota) && (positivo(otra.base) || positivo(otra.importe)))
      || renglones.some((renglon) => mismaAlicuota(renglon.fiscalLinea?.iva?.alicuota) && (positivo(renglon.fiscalLinea.iva.base) || positivo(renglon.fiscalLinea.iva.importe)))
    if (contradice) throw new Error(`El IVA ${alicuota.toString()} % figura en cero y sin base en el pie de la IA, pero otra evidencia de la IA informa una base o un importe positivos para esa alícuota: resolvelo antes de continuar`)
    return true
  }
  const filas = (resultado.ivaPorAlicuota ?? []).filter((fila, i) => !sinBaseNiOperaciones(fila, i)).map((fila, i) => {
    const iva = resolverIva({ alicuota: requerido(fila.alicuota, `la alícuota del IVA ${i + 1}`), tiposIva })
    return { iva, base: requerido(fila.base, `la base del IVA ${i + 1}`), importe: requerido(fila.importe, `el importe del IVA ${i + 1}`) }
  })
  if (filas.length === 0 && !neto.isZero()) throw new Error('El resultado fiscal de la IA no informa IVA por alícuota')
  // Bases al 0 %: una alícuota 0 % no dice por sí sola si es gravada, exenta o no gravada; manda el pie. Sólo es gravada al 0 % cuando el neto gravado
  // declarado la incluye (bases con IVA + bases al 0 %). Si no, ese importe ya está en el no gravado o el exento y no se cuenta otra vez.
  const alCero = (fila) => decimal(fila.iva.alicuota_iva, 'alícuota').isZero()
  const baseConIva = sumaImportes(filas.filter((fila) => !alCero(fila)).map((fila) => fila.base))
  const baseAlCero = sumaImportes(filas.filter(alCero).map((fila) => fila.base))
  const ceroEsGravado = baseAlCero.greaterThan(0)
    && neto.minus(baseConIva.plus(baseAlCero)).abs().lte(TOLERANCIA_NETO)
    && neto.minus(baseConIva).abs().greaterThan(TOLERANCIA_NETO)
  const filasGravadas = ceroEsGravado ? filas : filas.filter((fila) => !alCero(fila))
  const ceroSinIdentificar = !ceroEsGravado && baseAlCero.minus(noGravado.plus(exento)).greaterThan(TOLERANCIA_NETO) ? baseAlCero : null
  const porAlicuota = new Map()
  for (const fila of filasGravadas) {
    const actual = porAlicuota.get(fila.iva.alicuota_iva) ?? { ...fila.iva, base: new Decimal(0), importe: new Decimal(0) }
    actual.base = actual.base.plus(fila.base)
    actual.importe = actual.importe.plus(fila.importe)
    porAlicuota.set(fila.iva.alicuota_iva, actual)
  }
  const iva = sumaImportes(filasGravadas.map((fila) => fila.importe))
  const icl = opcional(resultado.impuestosInternos?.iclItc?.importe, 'impuestosInternos.iclItc')
  const idc = opcional(resultado.impuestosInternos?.idc?.importe, 'impuestosInternos.idc')
  const impuestoInterno = opcional(resultado.impuestosInternos?.otros?.importe, 'impuestosInternos.otros')
  const otrosConceptos = sumaImportes(conceptosFiscales.map((concepto) => concepto.importe))
  if (totalDocumental == null || totalDocumental === '') throw new Error('El documento no informa su total y el resultado fiscal de la IA no lo determina')
  const total = decimal(totalDocumental, 'total documental')
  // Verificación (no corrige nada): lo que el total impreso deja sin explicar con los componentes que entregó la IA.
  const diferencia = total.minus(neto).minus(noGravado).minus(exento).minus(iva).minus(impuestoInterno).minus(icl).minus(idc).minus(otrosConceptos).toDecimalPlaces(2)
  return {
    // `impuestoInterno` = otros impuestos internos (no combustibles) que entregó la IA; `impuestoInternoTotal` = el agregado que espera el pie de
    // NuevoComprobante (ICL/ITC + IDC + otros): icl e idc son sus aperturas informativas, no se suman otra vez.
    impuestoInternoTotal: impuestoInterno.plus(icl).plus(idc),
    neto, iva, impuestoInterno, icl, idc, total, residual: diferencia, totalCalculado: null, conceptosFiscales, diferencia, estructurado: true,
    filasIva: [...porAlicuota.values()].map((fila) => ({
      _uid: `iva-labo2-documental-${fila.alicuota_iva}`, iva_tipo_id: fila.iva_tipo_id, alicuota: fila.alicuota_iva,
      base_imponible: fila.base.toNumber(), importe_iva: fila.importe.toNumber(), _importeEditado: true,
    })),
    sinInformar, sinResolver, pendientesPercepciones,
    netosSinIva: { noGravado, exento }, ceroSinIdentificar,
  }
}

// Percepciones de la IA: cada una con importe positivo que ningún renglón fiscal representa ya es un tributo SIN identidad SES (el operador
// elige tributo y rol). Un cero documental no es un tributo a registrar pero queda como evidencia; un importe null queda pendiente.
// `porReferencia` (FISCAL_CLASIFICADO_1): la relación con el renglón la dio Terra de forma estructurada (numeroLineaOrigen). Una percepción con renglón de
// origen ya está representada por ese renglón (se cuenta una sola vez) y una sin renglón (sólo en el pie) es un tributo nuevo: no se compara por importes.
const tributosDelResultadoFiscal = ({ resultado, conceptosFiscales, porReferencia = false }) => {
  const nuevos = []
  const ceros = []
  const sinImporte = []
  const representados = new Set()
  ;(resultado.percepciones ?? []).forEach((percepcion, indice) => {
    if (porReferencia && percepcion.numeroLineaOrigen != null) return
    if (percepcion.importe == null || percepcion.importe === '') { sinImporte.push(percepcion); return }
    const importe = decimal(percepcion.importe, 'percepción')
    if (importe.isZero()) { ceros.push(percepcion); return }
    const existente = porReferencia ? -1 : conceptosFiscales.findIndex((fiscal, i) => !representados.has(i) && fiscal.importe.equals(importe))
    if (existente !== -1) { representados.add(existente); return }
    nuevos.push({ numeroLinea: null, claveConcepto: `labo2:fiscal-percepcion-${indice}`, descripcion: percepcion.etiqueta ?? null, importe })
  })
  return { nuevos, ceros, sinImporte }
}

// Resumen fiscal de COMPACTA_1 (histórica, sin pie estructurado): conserva su reconstrucción anterior sin cambios.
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
  return { neto, iva, impuestoInterno, icl, idc, total, residual, totalCalculado, conceptosFiscales, diferencia, estructurado: false }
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
// Un renglón que SES clasificó como CONCEPTO pero que en realidad es una percepción del pie (sin cantidad, sin artículo y sin valores económicos de
// artículo) sólo se trata como concepto fiscal con DOBLE respaldo: su importe impreso figura en las celdas del propio renglón y la IA lo informó
// como percepción a registrar (resultadoFiscal.percepciones, o pieFiscal con clase de percepción y tratamiento REGISTRAR en COMPACTA_2). Cada
// percepción de la IA respalda un solo renglón. Sin ese respaldo no se reclasifica: devuelve null (el renglón sigue como concepto comercial) o, si
// tiene la forma de una percepción pero la IA no la informó, se rechaza para que se resuelva.
const CLASES_PERCEPCION = ['PERCEPCION_IVA', 'PERCEPCION_IIBB', 'PERCEPCION_MUNICIPAL', 'OTRO_TRIBUTO']
const percepcionesDeLaIa = ({ respuesta, resultadoFiscal }) => {
  const filas = resultadoFiscal != null
    ? (resultadoFiscal.percepciones ?? [])
    : (respuesta.pieFiscal?.conceptos ?? []).filter((concepto) => CLASES_PERCEPCION.includes(concepto.clase) && concepto.tratamiento === 'REGISTRAR')
  return filas
    .filter((fila) => fila.importe != null && fila.importe !== '')
    .map((fila) => decimal(fila.importe, 'percepción de la IA'))
    .filter((importe) => importe.greaterThan(0))
}
const importeFiscalImpreso = (economico) => {
  const importes = economico.importesDocumentales ?? []
  if (importes.length === 0) return null
  const valores = importes.map((item) => { try { return new Decimal(String(item.valor)) } catch { return null } })
  if (valores.some((valor) => valor == null || !valor.equals(valores[0])) || !valores[0].greaterThan(0)) return null
  return valores[0]
}
const respaldarConceptoFiscal = ({ observado, conocido, economico, percepciones, usadas }) => {
  if (observado.clasificacion !== 'CONCEPTO' || conocido?.articuloSesId != null || economico.articuloSesId != null) return null
  if (String(observado.cantidadImpresa ?? '').trim() !== '') return null
  if (['cantidadFisica', 'costoUnitarioFisico', 'netoLinea'].some((campo) => economico[campo] != null)) return null
  if (economico.impuestoInterno != null && !decimal(economico.impuestoInterno, `impuesto interno del renglón ${observado.numeroLinea}`).isZero()) return null
  const importe = importeFiscalImpreso(economico)
  if (importe == null) return null
  const impreso = (observado.celdas ?? []).some((celda) => celda.valorNumerico != null && celda.valorNumerico !== '' && decimal(celda.valorNumerico, `celda del renglón ${observado.numeroLinea}`).equals(importe))
  if (!impreso) return null
  const indice = percepciones.findIndex((percepcion, i) => !usadas.has(i) && percepcion.equals(importe))
  if (indice === -1) {
    throw new Error(`El renglón ${observado.numeroLinea} está clasificado como concepto, no tiene cantidad ni artículo y su importe ${importe.toFixed(2)} no coincide con ninguna percepción que informó la IA (o ya respalda a otro renglón): resolvelo antes de continuar`)
  }
  usadas.add(indice)
  return importe
}

const conceptoFiscalDe = ({ observado, economico, pie, usados, respaldado = false }) => {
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
    if (indice === -1 && !respaldado) throw new Error(`El importe ${importe.toFixed(2)} del renglón ${observado.numeroLinea} no coincide con ningún concepto del pie documental`)
    if (indice !== -1) {
      usados.add(indice)
      claveConcepto = conceptosPie[indice].claveConcepto ?? claveConcepto
    }
  }
  return { numeroLinea: observado.numeroLinea, claveConcepto, descripcion: observado.descripcionImpresa ?? null, importe }
}

// `c2` (sólo COMPACTA_2): { alicuotaConcepto, acumulado, proyectadas }. Un concepto sin maestro cuyo renglón no informa su IVA NO se toma
// como 0 %: sólo recibe la alícuota única del pie de la IA si ese pie la verifica contra los renglones (ver `alicuotaUnicaDelPie`); si no,
// se rechaza para que se resuelva explícitamente. Los importes ICL/IDC e impuestos internos de cada renglón se acumulan para armar el pie.
// `fiscal` (sólo FISCAL_EXPERIMENTAL_1): { linea: fiscalLinea de la IA, diferenciasMaestro }. La alícuota, el ICL/ITC, el IDC y el impuesto interno del
// renglón salen de lo que la IA informó; la alícuota del maestro SES sólo se compara (una diferencia queda como advertencia, no se corrige).
const crearItem = ({ observado, conocido, economico, ficha, tiposIva, indice, c2 = null, fiscal = null }) => {
  const concepto = observado.clasificacion === 'CONCEPTO'
  const cantidad = concepto ? decimal(cantidadDocumental(observado.cantidadImpresa), `cantidad del renglón ${observado.numeroLinea}`) : decimal(economico.cantidadFisica, `cantidad física del renglón ${observado.numeroLinea}`)
  if (!cantidad.isPositive()) throw new Error(`El renglón ${observado.numeroLinea} no tiene una cantidad positiva`)
  const neto = decimal(economico.netoLinea, `neto del renglón ${observado.numeroLinea}`)
  const costo = concepto ? neto.div(cantidad).toDecimalPlaces(6) : decimal(economico.costoUnitarioFisico, `costo del renglón ${observado.numeroLinea}`)
  const ajuste = neto.minus(cantidad.mul(costo)).toDecimalPlaces(6)
  const ivaInformado = (economico.importesDocumentales ?? []).some((importe) => normalizar(importe.columna) === 'IVA')
  let alicuota = fiscal == null ? conocido?.maestro?.alicuotaIva : alicuotaDeFiscalLinea(fiscal.linea, observado.numeroLinea)
  if (fiscal != null && conocido?.maestro?.alicuotaIva != null && decimal(conocido.maestro.alicuotaIva, 'alícuota del maestro').minus(alicuota).abs().greaterThan('0.01')) {
    fiscal.diferenciasMaestro.push({ numeroLinea: observado.numeroLinea, ia: alicuota, maestro: String(conocido.maestro.alicuotaIva) })
  }
  if (alicuota == null && c2 != null && concepto && !ivaInformado && !neto.isZero()) {
    if (c2.alicuotaConcepto == null) {
      throw new Error(`El concepto del renglón ${observado.numeroLinea} no informa su alícuota de IVA y el pie de la IA no la determina: resolvelo antes de continuar`)
    }
    alicuota = c2.alicuotaConcepto
    c2.proyectadas.push({ numeroLinea: observado.numeroLinea, alicuota, origen: 'PIE_FISCAL_UNICA_ALICUOTA' })
  }
  alicuota ??= neto.isZero() ? '0' : ivaDocumentalLinea(economico).div(neto).mul(100).toDecimalPlaces(6).toString()
  const iva = resolverIva({ alicuota, tiposIva })
  const esCombustible = concepto ? false : conocido?.maestro?.esCombustible
  if (!concepto && typeof esCombustible !== 'boolean') throw new Error(`El artículo del renglón ${observado.numeroLinea} no informa si es combustible`)

  const iclFiscal = fiscal == null ? null : importeFiscalOpcional(fiscal.linea.iclItc, `ICL/ITC del renglón ${observado.numeroLinea}`)
  const idcFiscal = fiscal == null ? null : importeFiscalOpcional(fiscal.linea.idc, `IDC del renglón ${observado.numeroLinea}`)
  const otroFiscal = fiscal == null ? null : importeFiscalOpcional(fiscal.linea.otroImpuestoInterno, `impuesto interno del renglón ${observado.numeroLinea}`)
  if (fiscal != null && !esCombustible && [iclFiscal, idcFiscal].some((importe) => importe != null && !importe.isZero())) {
    throw new Error(`La IA informó ICL/ITC o IDC para el renglón ${observado.numeroLinea}, que no es un combustible SES: no se descarta ni se reasigna, resolvelo antes de continuar`)
  }
  if (fiscal != null && esCombustible && otroFiscal != null && !otroFiscal.isZero()) {
    throw new Error(`La IA informó otro impuesto interno para el combustible del renglón ${observado.numeroLinea}: no se descarta ni se reasigna, resolvelo antes de continuar`)
  }
  const iclTotal = esCombustible ? (fiscal == null ? importePorColumna(economico, ['ICL', 'ITC']) : iclFiscal) : null
  const idcTotal = esCombustible ? (fiscal == null ? importePorColumna(economico, ['IDC']) : idcFiscal) : null
  if (esCombustible && (iclTotal == null || idcTotal == null)) throw new Error(`El combustible del renglón ${observado.numeroLinea} no discrimina ICL/ITC e IDC`)
  const internoUnitario = fiscal != null
    ? (!esCombustible && otroFiscal != null ? otroFiscal.div(cantidad).toDecimalPlaces(6) : new Decimal(0))
    : !concepto && !esCombustible && economico.impuestoInterno != null
    ? decimal(economico.impuestoInterno, `impuesto interno del renglón ${observado.numeroLinea}`).div(cantidad).toDecimalPlaces(6)
    : new Decimal(0)
  if (c2 != null) {
    if (iclTotal != null) c2.acumulado.icl = c2.acumulado.icl.plus(iclTotal)
    if (idcTotal != null) c2.acumulado.idc = c2.acumulado.idc.plus(idcTotal)
    if (!concepto && !esCombustible && economico.impuestoInterno != null) c2.acumulado.impuestoInterno = c2.acumulado.impuestoInterno.plus(decimal(economico.impuestoInterno, `impuesto interno del renglón ${observado.numeroLinea}`))
  }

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
  if (!VERSIONES_ADMITIDAS.includes(respuesta?.version)) throw new Error('La respuesta guardada no es COMPACTA_1 ni COMPACTA_2')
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
  // COMPACTA_2: la proyección fiscal verificada por SES (única lectura del pie) y lo que los renglones aportan al pie.
  const pieFiscal = respuesta.version === VERSION_COMPACTA_2 && respuesta.pieFiscal != null ? respuesta.pieFiscal : null
  const proyeccion = pieFiscal == null ? null : proyeccionDe(fuente)
  // FISCAL_EXPERIMENTAL_1: el pie final lo entrega la IA en resultadoFiscal; no se usa la proyección de SES ni se reconstruye nada.
  const incertidumbre = respuesta.version === VERSION_FISCAL_INCERTIDUMBRE
  const clasificado = respuesta.version === VERSION_FISCAL_CLASIFICADO || incertidumbre
  const resultadoFiscal = respuesta.version === VERSION_FISCAL_COMPLETO || clasificado ? respuesta.resultadoFiscal : null
  if ((respuesta.version === VERSION_FISCAL_COMPLETO || clasificado) && resultadoFiscal == null) throw new Error(`La respuesta ${clasificado ? 'FISCAL_CLASIFICADO_1 / FISCAL_INCERTIDUMBRE_1' : 'FISCAL_EXPERIMENTAL_1'} no trae resultadoFiscal`)
  const fiscalCtx = { diferenciasMaestro: [] }
  const percepcionesIa = clasificado ? [] : percepcionesDeLaIa({ respuesta, resultadoFiscal })
  const percepcionesIaUsadas = new Set()
  // FISCAL_CLASIFICADO_1: las referencias estructuradas (tipoRenglon, numeroLineaOrigen) las verifica SES una sola vez, en el servidor. Cualquier
  // inconsistencia (referencia inexistente, contradictoria o ambigua) se informa y no se continúa: no se descarta ni se duplica ningún importe.
  const percepcionPorRenglon = new Map()
  // FISCAL_INCERTIDUMBRE_1: renglones cuya cantidad física Terra declaró incierta. Ninguna alternativa queda elegida: la decide el operador en Review.
  const cantidadesInciertas = []
  if (incertidumbre) {
    const alternativas = fuente.verificacionSes?.alternativas ?? null
    if (alternativas == null) throw new Error('Falta la verificación de SES de las alternativas de cantidad de la interpretación FISCAL_INCERTIDUMBRE_1')
    if (alternativas.consistente !== true) throw new Error(`Las alternativas de cantidad de la IA tienen inconsistencias: ${alternativas.hallazgos.map((hallazgo) => hallazgo.mensaje).join(' ')} Resolvelo antes de continuar.`)
  }
  if (clasificado) {
    const verificacion = fuente.verificacionSes?.clasificacion ?? null
    if (verificacion == null) throw new Error('Falta la verificación de SES de las referencias estructuradas (tipoRenglon / numeroLineaOrigen) de la interpretación FISCAL_CLASIFICADO_1')
    if (verificacion.consistente !== true) throw new Error(`La clasificación de la IA tiene inconsistencias: ${verificacion.hallazgos.map((hallazgo) => hallazgo.mensaje).join(' ')} Resolvelo antes de continuar.`)
    ;(resultadoFiscal.percepciones ?? []).forEach((percepcion, indice) => { if (percepcion.numeroLineaOrigen != null) percepcionPorRenglon.set(percepcion.numeroLineaOrigen, { percepcion, indice }) })
  }
  const c2 = proyeccion == null ? null : {
    alicuotaConcepto: alicuotaUnicaDelPie({ proyeccion, respuesta }),
    acumulado: { icl: new Decimal(0), idc: new Decimal(0), impuestoInterno: new Decimal(0) },
    proyectadas: [],
  }
  observados.forEach((observado, indice) => {
    const conocido = conocidos.get(observado.numeroLinea)
    const economico = economicos.get(observado.numeroLinea)
    if (economico == null || economico.articuloSesId !== (conocido?.articuloSesId ?? null)) throw new Error(`El renglón ${observado.numeroLinea} no conserva su identidad`)
    let observadoEfectivo = observado
    if (clasificado) {
      const tipoIa = economico.tipoRenglon
      // La clasificación que SES ya tenía en el documento sólo se contrasta: una contradicción se informa, no se reclasifica en silencio.
      if ((observado.clasificacion === 'ARTICULO' && tipoIa !== 'ARTICULO') || (observado.clasificacion === 'CONCEPTO' && tipoIa === 'ARTICULO')) {
        throw new Error(`El renglón ${observado.numeroLinea} está clasificado como ${observado.clasificacion === 'ARTICULO' ? 'artículo' : 'concepto'} en el documento de SES y como ${tipoIa} por la IA: resolvelo antes de continuar`)
      }
      if (tipoIa === 'PERCEPCION') {
        const origen = percepcionPorRenglon.get(observado.numeroLinea)
        if (origen == null) throw new Error(`El renglón ${observado.numeroLinea} fue clasificado como percepción pero ninguna percepción de la IA lo referencia como origen`)
        if (origen.percepcion.importe == null || origen.percepcion.importe === '' || !decimal(origen.percepcion.importe, `percepción del renglón ${observado.numeroLinea}`).greaterThan(0)) {
          throw new Error(`La percepción del renglón ${observado.numeroLinea} no informa un importe positivo: resolvelo antes de continuar`)
        }
        conceptosFiscales.push({ numeroLinea: observado.numeroLinea, claveConcepto: `labo2:fiscal-percepcion-${origen.indice}`, descripcion: observado.descripcionImpresa ?? null, importe: decimal(origen.percepcion.importe, 'percepción') })
        return
      }
      if (tipoIa === 'CONCEPTO_COMERCIAL') observadoEfectivo = { ...observado, clasificacion: 'CONCEPTO' }
    } else {
      const respaldado = respaldarConceptoFiscal({ observado, conocido, economico, percepciones: percepcionesIa, usadas: percepcionesIaUsadas }) != null
      if (respaldado || clasificarRenglon({ observado, conocido, economico }) === 'FISCAL') {
        conceptosFiscales.push(conceptoFiscalDe({ observado, economico, pie: pieEntrada, usados: conceptosPieUsados, respaldado }))
        return
      }
    }
    const confirmado = confirmados.get(observado.numeroLinea) ?? null
    const ficha = conocido?.articuloSesId == null ? null : articulosPorId[conocido.articuloSesId]
    if (conocido?.articuloSesId != null && (ficha == null || Number(ficha.articulos_id) !== conocido.articuloSesId || confirmado == null)) throw new Error(`El artículo o PackCompra del renglón ${observado.numeroLinea} no está disponible`)
    if (resultadoFiscal != null && economico.fiscalLinea == null) throw new Error(`La IA no informó fiscalLinea para el renglón ${observado.numeroLinea}`)
    items.push(crearItem({ observado: observadoEfectivo, conocido, economico, ficha, tiposIva, indice, c2, fiscal: resultadoFiscal == null ? null : { linea: economico.fiscalLinea, diferenciasMaestro: fiscalCtx.diferenciasMaestro } }))
    if (incertidumbre && Array.isArray(economico.alternativasCantidad)) {
      // Un ítem por alternativa, armado con el mismo camino que el ítem habitual (sólo cambian la cantidad y el costo físicos; el neto es el mismo).
      // El ítem que queda en el DTO usa el valor provisional de Terra y NO es una elección: Review bloquea hasta que el operador decida.
      const itemsDeAlternativas = economico.alternativasCantidad.map((alternativa) => ({
        alternativa,
        item: crearItem({ observado: observadoEfectivo, conocido, economico: { ...economico, cantidadFisica: alternativa.cantidadFisica, costoUnitarioFisico: alternativa.costoUnitarioFisico }, ficha, tiposIva, indice, c2: null, fiscal: { linea: economico.fiscalLinea, diferenciasMaestro: [] } }),
      }))
      cantidadesInciertas.push({ numeroLinea: observado.numeroLinea, posicion: items.length - 1, itemsDeAlternativas })
    }
  })

  // Cada alternativa se materializa dentro del conjunto de ítems (otros renglones inciertos, en su valor provisional) para que la regla de costo del comprobante se evalúe igual que con el ítem habitual.
  const incertidumbreCantidad = cantidadesInciertas.map(({ numeroLinea, posicion, itemsDeAlternativas }) => ({
    numeroLinea,
    uid: items[posicion]._uid,
    descripcion: items[posicion].descripcion ?? null,
    netoLinea: economicos.get(numeroLinea).netoLinea,
    alternativas: itemsDeAlternativas.map(({ alternativa, item }) => ({
      interpretacion: alternativa.interpretacion,
      cantidadFisica: alternativa.cantidadFisica,
      costoUnitarioFisico: alternativa.costoUnitarioFisico,
      explicacion: alternativa.explicacion,
      item: inicializarActualizacionCosto(items.map((otro, i) => (i === posicion ? item : otro)))[posicion],
    })),
  }))

  const comprobante = documento?.comprobante ?? {}
  const pieEstructurado = entrada.observadoEnDocumento?.pie ?? null
  const totalImpresoIa = pieFiscal?.origenTotal === 'OBSERVADO' && pieFiscal.totalImpreso != null ? pieFiscal.totalImpreso : null
  const totalDocumental = comprobante.total ?? documento?.total ?? (resultadoFiscal != null ? resultadoFiscal.total?.importe : pieFiscal == null ? pieEstructurado?.totales?.total : totalImpresoIa) ?? null
  // Percepciones y otros tributos del pie (sin duplicar los renglones fiscales ya detectados).
  const delResultado = resultadoFiscal == null ? null : tributosDelResultadoFiscal({ resultado: resultadoFiscal, conceptosFiscales, porReferencia: clasificado })
  const delPie = resultadoFiscal != null ? { nuevos: delResultado.nuevos, indeterminados: [] } : proyeccion == null ? { nuevos: [], indeterminados: [] } : tributosDelPieCompacta2({ proyeccion, pieEntrada: pieEstructurado, conceptosFiscales, conceptosPieUsados })
  const conceptosDelPie = [...conceptosFiscales, ...delPie.nuevos]
  const fiscal = resultadoFiscal != null
    ? resumenFiscalCompleto({ resultado: resultadoFiscal, renglones: respuesta.renglones, totalDocumental, conceptosFiscales: conceptosDelPie, tiposIva, componentesOpcionales: componentesOpcionalesDe(fuente) })
    : proyeccion == null
    ? resumenFiscal({ respuesta, totalDocumental, pieEstructurado, conceptosFiscales: conceptosDelPie })
    : resumenFiscalCompacta2({ respuesta, totalDocumental, proyeccion, acumulado: c2.acumulado, conceptosFiscales: conceptosDelPie })
  const origen = incertidumbre ? 'LABORATORIO_2_FISCAL_INCERTIDUMBRE_1' : clasificado ? 'LABORATORIO_2_FISCAL_CLASIFICADO_1' : resultadoFiscal != null ? 'LABORATORIO_2_FISCAL_EXPERIMENTAL_1' : pieFiscal == null ? 'LABORATORIO_2_COMPACTA_1' : 'LABORATORIO_2_COMPACTA_2'
  const filasIva = resultadoFiscal != null ? fiscal.filasIva : proyeccion == null ? null : filasIvaCompacta2({ proyeccion, tiposIva, items })
  const ivaItem = items.find((item) => Number(item.alicuota_iva) > 0)
  if (ivaItem == null && filasIva == null) throw new Error('No se pudo determinar el IVA del comprobante')
  const tipo = resolverTipo({ documento, entrada, tiposComprobante })
  const fecha = comprobante.fechaEmision ?? documento?.fechaEmision ?? ''
  const periodoFiscal = prepararPeriodoFiscal({ fechaEmision: fecha, ahora }).seleccionado
  const tributoDe = (claveConcepto, importe) => ({
    claveConcepto, origen, tributoSesId: null,
    tributosSubTablaID: null, tributosRolesID: null, rolNombre: '', tributoNombre: '', tributoNombreAbrev: '',
    importe: importe.toNumber(), representadoEnLineas: false,
  })
  const pendienteTributario = conceptosDelPie.length > 0
    ? conceptosDelPie.map((concepto) => tributoDe(concepto.claveConcepto, concepto.importe))
    : pieFiscal == null && resultadoFiscal == null && fiscal.residual.greaterThan(0)
    ? [{
        claveConcepto: 'labo2:residual-pie', origen, tributoSesId: null,
        tributosSubTablaID: null, tributosRolesID: null, rolNombre: '', tributoNombre: '', tributoNombreAbrev: '',
        importe: fiscal.residual.toNumber(), representadoEnLineas: false,
      }]
    : []

  return {
    origen,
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
      ivaFilas: filasIva ?? [{
        _uid: 'iva-labo2-documental', iva_tipo_id: ivaItem.iva_tipo_id, alicuota: ivaItem.alicuota_iva,
        base_imponible: fiscal.neto.toNumber(), importe_iva: fiscal.iva.toNumber(), _importeEditado: true,
      }],
      pieOtros: { icl: fiscal.icl.toNumber(), idc: fiscal.idc.toNumber(), imp_interno: (resultadoFiscal == null ? fiscal.impuestoInterno : fiscal.impuestoInternoTotal).toNumber(), iibb: 0, munic: 0 },
      pieFiscalOrigen: { iva: true, icl: true, idc: true, imp_interno: true },
      // Neto no gravado y exento del pie (importes de la factura): van a su campo y no generan filas de IVA.
      ...(resultadoFiscal == null ? {} : { netosFiscales: { noGravado: fiscal.netosSinIva.noGravado.toNumber(), exento: fiscal.netosSinIva.exento.toNumber() } }),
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
      // PROMPT_8.2: renglones con cantidad física incierta y el ítem que resultaría de cada alternativa. Sin elección del operador no se confirma nada.
      ...(incertidumbreCantidad.length === 0 ? {} : { incertidumbreCantidadLaboratorio2: incertidumbreCantidad }),
      // Renglones documentales que son conceptos fiscales del pie: no son ítems; conservan su identidad e importe documental exacto.
      conceptosFiscalesLaboratorio2: conceptosFiscales.map((concepto) => ({ numeroLinea: concepto.numeroLinea, claveConcepto: concepto.claveConcepto, descripcion: concepto.descripcion, importe: concepto.importe.toFixed(2) })),
      // COMPACTA_2: de dónde salió cada parte del pie del DTO (nada se toma en silencio) y qué evidencia no se sumó.
      ...(proyeccion == null ? {} : {
        proyeccionFiscalLaboratorio2: {
          origenNeto: fiscal.origenNeto, origenIva: fiscal.origenIva, criterios: proyeccion.criterios ?? null,
          alicuotasDeConceptos: c2.proyectadas, pendientes: proyeccion.pendientes ?? [], sinSumar: proyeccion.sinSumar ?? [],
        },
      }),
      ...(resultadoFiscal == null ? {} : {
        // FISCAL_EXPERIMENTAL_1: lo que entregó la IA, tal como llegó (origen OBSERVADO / INFERIDO / INCIERTO, incertidumbres y representaciones repetidas
        // incluidas, que son evidencia y no se suman). `sinInformar` lista lo que la IA no discriminó y el DTO numérico lleva en 0.
        fiscalCompletoLaboratorio2: {
          version: respuesta.version,
          lineas: respuesta.renglones.map(({ numeroLinea, fiscalLinea }) => ({ numeroLinea, fiscalLinea })),
          resultadoFiscal,
          percepcionesCero: delResultado.ceros, percepcionesSinImporte: delResultado.sinImporte,
          sinInformar: fiscal.sinInformar, componentesOpcionales: componentesOpcionalesDe(fuente), diferenciasConMaestro: fiscalCtx.diferenciasMaestro,
        },
      }),
      ...(fiscal.estructurado ? { diferenciaTotalDocumental: fiscal.diferencia.toFixed(2) } : {}),
      pendientesContingencia: {
        items: [], renglones: [], pie: pendienteTributario.map((item) => ({ claveConcepto: item.claveConcepto, descripcion: conceptosDelPie.find((concepto) => concepto.claveConcepto === item.claveConcepto)?.descripcion ?? 'Concepto adicional del pie', importe: item.importe, motivo: 'TRIBUTO_SIN_ID_LOCAL' })),
      },
    },
    advertencias: [
      ...(fiscal.totalCalculado == null ? [] : [{ codigo: 'TOTAL_CALCULADO_NO_VERIFICADO', mensaje: `${fiscal.totalCalculado.etiqueta}: ${fiscal.totalCalculado.valor}. El documento no informa su total; confirmalo antes de continuar.` }]),
      ...(pendienteTributario.length > 0 ? [{ codigo: 'TRIBUTO_REQUIERE_OPERADOR', mensaje: `Seleccioná el tributo SES y su rol para ${pendienteTributario.length === 1 ? 'el importe documental' : 'los importes documentales'} de ${pendienteTributario.map((item) => item.importe.toFixed(2)).join(' y ')}.` }] : []),
      ...(delPie.indeterminados.length === 0 ? [] : [{ codigo: 'CONCEPTO_PIE_INDETERMINADO', mensaje: `La IA no determinó si debe registrarse: ${delPie.indeterminados.map((concepto) => `«${concepto.etiqueta ?? 'concepto'}» ${concepto.importe.toFixed(2)}`).join('; ')}. No se agregó como tributo: resolvelo antes de registrar.` }]),
      ...(c2 == null || c2.proyectadas.length === 0 ? [] : [{ codigo: 'ALICUOTA_CONCEPTO_DESDE_PIE', mensaje: `El IVA ${c2.proyectadas.length === 1 ? 'del concepto' : 'de los conceptos'} del renglón ${c2.proyectadas.map((item) => item.numeroLinea).join(', ')} no figura en el renglón de la IA: se aplicó la alícuota única del pie (${[...new Set(c2.proyectadas.map((item) => item.alicuota))].join(', ')} %), cuyo neto gravado reproduce los netos de todos los renglones. Verificalo.` }]),
      ...(fiscal.origenNeto !== 'RENGLONES' ? [] : [{ codigo: 'BASE_NETO_DESDE_RENGLONES', mensaje: 'El pie de la IA no determina el neto gravado: se usó la suma de los netos de los renglones de la IA.' }]),
      ...(fiscal.origenIva !== 'RENGLONES' ? [] : [{ codigo: 'IVA_DESDE_RENGLONES', mensaje: 'El pie de la IA no informa IVA a registrar: se usó la suma del IVA informado en los renglones de la IA.' }]),
      ...(resultadoFiscal == null ? [] : [
        ...(fiscal.ceroSinIdentificar == null ? [] : [{ codigo: 'BASE_CERO_SIN_IDENTIFICAR', mensaje: `El pie informa una base al 0 % de ${fiscal.ceroSinIdentificar.toFixed(2)} que no figura como gravada, exenta ni no gravada: indicá dónde corresponde en el registro del comprobante.` }]),
        ...(fiscal.sinResolver.length === 0 ? [] : [{ codigo: 'FISCAL_COMPONENTE_SIN_RESOLVER', bloquea: true, mensaje: `La IA no resolvió ${fiscal.sinResolver.map((c) => c.nombre).join(', ')}, pero entregó importes de ese componente (${fiscal.sinResolver.map((c) => c.evidencia.map((e) => `${e.fuente === 'fiscalLinea' ? `renglón ${e.numeroLinea}` : `pie «${e.etiqueta}»`} ${e.importe}`).join(', ')).join('; ')}). Queda pendiente de revisión aunque el total concilie: volvé a consultar o resolvelo antes de continuar.` }]),
        ...(fiscalCtx.diferenciasMaestro.length === 0 ? [] : [{ codigo: 'ALICUOTA_DIFIERE_MAESTRO', mensaje: `La alícuota de IVA que informó la IA difiere de la del maestro SES en el renglón ${fiscalCtx.diferenciasMaestro.map((d) => `${d.numeroLinea} (IA ${d.ia} %, maestro ${d.maestro} %)`).join('; ')}. Se transportó la de la IA: verificala.` }]),
        ...(delResultado.sinImporte.length === 0 ? [] : [{ codigo: 'PERCEPCION_SIN_IMPORTE', mensaje: `La IA no determinó el importe de: ${delResultado.sinImporte.map((p) => `«${p.etiqueta ?? 'percepción'}»`).join('; ')}. No se agregó como tributo: resolvelo antes de registrar.` }]),
        ...(() => {
          const inferidos = [
            ...respuesta.renglones.filter((r) => r.fiscalLinea?.iva?.origen === 'INFERIDO').map((r) => `IVA del renglón ${r.numeroLinea}`),
            ...(resultadoFiscal.ivaPorAlicuota ?? []).filter((f) => f.origen === 'INFERIDO').map((f) => `IVA ${f.alicuota} %`),
            ...['iclItc', 'idc', 'otros'].filter((k) => resultadoFiscal.impuestosInternos?.[k]?.origen === 'INFERIDO').map((k) => `impuestos internos (${k})`),
            ...(resultadoFiscal.percepciones ?? []).filter((x) => x.origen === 'INFERIDO').map((x) => `percepción «${x.etiqueta}»`),
          ]
          return inferidos.length === 0 ? [] : [{ codigo: 'FISCAL_IMPORTES_INFERIDOS', mensaje: `La IA marcó como inferidos (no impresos, sostenidos por evidencia del documento): ${inferidos.join('; ')}. Verificalos.` }]
        })(),
      ]),
      ...(fiscal.diferencia.isZero() ? [] : [{ codigo: 'DIFERENCIA_TOTAL_DOCUMENTAL', diferencia: fiscal.diferencia.toNumber(), mensaje: `El total documental ${fiscal.total.toFixed(2)} difiere en ${fiscal.diferencia.toFixed(2)} de la suma del neto, el IVA, los impuestos internos y los conceptos fiscales impresos. No se distribuye ni se corrige automáticamente.` }]),
    ],
  }
}

export const resumirFiscalLaboratorio2 = resumenFiscal
