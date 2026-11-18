import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import Ajv2020 from 'ajv/dist/2020.js'
import Decimal from 'decimal.js'

// Laboratorio 2 — contrato LABORATORIO_2_RESPUESTA_ECONOMICA_2 (V2).
// Fuente de verdad: esquemas/LABORATORIO_2_RESPUESTA_ECONOMICA_2.schema.json (copia fiel del JSON Schema candidato aprobado en el informe de
// formalización de Codex, dictamen APROBABLE CON OBSERVACIONES) y las «Invariantes externas obligatorias» de ese informe (sección 2).
// No reemplaza ni modifica LABORATORIO_2_RESPUESTA_COMPACTA_1 (scripts/experimentos/laboratorio2Lincoln254179.mjs), que sigue intacto.
//
// Este módulo valida ESTRUCTURA e INTEGRIDAD de la respuesta. No verifica la economía, no ejecuta fórmulas, no corrige valores: lo que
// detecta se informa. Las invariantes 12 (no volver a descontar lo «incorporadoEnNeto»), 16 y 17 (valores impresos y derivados fuera de la
// respuesta) son reglas para quien reconstruye el neto o guarda correcciones: no se pueden comprobar sobre una respuesta aislada.

export const VERSION_RESPUESTA_ECONOMICA_2 = 'LABORATORIO_2_RESPUESTA_ECONOMICA_2'
export const NOMBRE_ESQUEMA_ECONOMICA_2 = 'laboratorio_2_respuesta_economica_2'
export const HUELLA_ESQUEMA_ECONOMICO_V2 = 'd13b2bf994734f7cc8b0f472cbd8f6fb976ea8212632bf0e9a6bd2001e05dcab' // sha256 de JSON.stringify(ESQUEMA_ECONOMICO_V2)

const RUTA_ESQUEMA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'esquemas', 'LABORATORIO_2_RESPUESTA_ECONOMICA_2.schema.json')
export const ESQUEMA_ECONOMICO_V2 = JSON.parse(readFileSync(RUTA_ESQUEMA, 'utf8'))
export const huellaEsquemaEconomicoV2 = () => createHash('sha256').update(JSON.stringify(ESQUEMA_ECONOMICO_V2)).digest('hex')

// Esquema de TRANSPORTE (el que se envía a OpenAI con Structured Outputs estricto): es el esquema canónico sin las palabras clave que el modo
// estricto no admite. Hoy sólo se retira `uniqueItems` (fundamentos[].importeIds); su efecto se conserva con una validación externa
// (comprobarUnicidadFundamentos, regla 3). No se cambia ninguna otra parte del contrato. El conjunto retirado es explícito y verificable.
export const PALABRAS_CLAVE_RETIRADAS_EN_TRANSPORTE = Object.freeze(['uniqueItems'])
const retirarPalabrasClave = (nodo) => {
  if (Array.isArray(nodo)) return nodo.map(retirarPalabrasClave)
  if (nodo != null && typeof nodo === 'object') {
    return Object.fromEntries(Object.entries(nodo).filter(([clave]) => !PALABRAS_CLAVE_RETIRADAS_EN_TRANSPORTE.includes(clave)).map(([clave, valor]) => [clave, retirarPalabrasClave(valor)]))
  }
  return nodo
}
export const construirEsquemaTransporteV2 = (canonico = ESQUEMA_ECONOMICO_V2) => retirarPalabrasClave(canonico)
export const ESQUEMA_TRANSPORTE_ECONOMICO_V2 = construirEsquemaTransporteV2()
export const HUELLA_ESQUEMA_TRANSPORTE_ECONOMICO_V2 = '493f2fb08bbd18ddc4ca874e7515db6dd9ead7d27b56094442382e72e7572b1e' // sha256 de JSON.stringify(ESQUEMA_TRANSPORTE_ECONOMICO_V2)
export const huellaEsquemaTransporteEconomicoV2 = () => createHash('sha256').update(JSON.stringify(ESQUEMA_TRANSPORTE_ECONOMICO_V2)).digest('hex')

// Ajv valida con el esquema de transporte: la unicidad la comprueban las invariantes externas, de modo que un duplicado se informa como
// hallazgo de la regla 3 y no oculta el resto de las invariantes.
const validarEsquema = new Ajv2020({ allErrors: true, strict: false }).compile(ESQUEMA_TRANSPORTE_ECONOMICO_V2)

const SITUACIONES_SIN_VALOR = new Set(['AUSENTE_COMPROBADO', 'CONCEPTO_NO_IDENTIFICADO', 'INDETERMINADO', 'NO_APLICA'])
const CAMPOS_ESCALARES = Object.freeze([
  ['cantidadFisica', 'CANTIDAD_FISICA'],
  ['costoUnitarioFisico', 'COSTO_UNITARIO_FISICO'],
  ['netoLinea', 'NETO_LINEA'],
  ['impuestoInterno', 'IMPUESTO_INTERNO'],
])

const dec = (valor) => { try { return new Decimal(String(valor)) } catch { return null } }
const esCero = (valor) => dec(valor)?.isZero() === true

const hallazgo = (regla, ruta, mensaje) => ({ regla, ruta, mensaje })

// Resuelve el conjunto de importes de un renglón o del pie: ids únicos (regla 3) y mapa id → importe.
const crearAmbito = ({ importes, ruta, errores }) => {
  const mapa = new Map()
  importes.forEach((importe, indice) => {
    if (mapa.has(importe.id)) errores.push(hallazgo(3, `${ruta}/importesDocumentales/${indice}/id`, `el id ${importe.id} está repetido dentro de ${ruta}`))
    else mapa.set(importe.id, importe)
  })
  return mapa
}

// Regla 4: toda referencia resuelve dentro del mismo renglón o pie. `tipos` (opcional) restringe el tipo de importe referenciado.
const resolver = ({ mapa, id, ruta, errores, regla, tipos = null, descripcion = null }) => {
  if (id == null) return null
  const importe = mapa.get(id)
  if (importe == null) {
    errores.push(hallazgo(4, ruta, `la referencia ${id} no existe en los importes del mismo renglón o pie`))
    return null
  }
  if (tipos != null && !tipos.includes(importe.tipo)) {
    errores.push(hallazgo(regla, ruta, `${descripcion ?? 'la referencia'} ${id} es de tipo ${importe.tipo} y se esperaba ${tipos.join(' o ')}`))
  }
  return importe
}

// Reglas 5-7 para un valor escalar (la situación y el valor van juntos en el mismo objeto o en `situaciones`).
const comprobarEscalar = ({ situacion, valor, ruta, errores }) => {
  if (situacion === 'DETERMINADO') {
    if (valor == null) errores.push(hallazgo(5, ruta, 'DETERMINADO exige un valor no nulo'))
  } else if (situacion === 'CERO_DOCUMENTADO') {
    if (valor == null || !esCero(valor)) errores.push(hallazgo(6, ruta, 'CERO_DOCUMENTADO exige que el valor sea cero'))
  } else if (SITUACIONES_SIN_VALOR.has(situacion) && valor != null) {
    errores.push(hallazgo(7, ruta, `${situacion} exige un valor nulo`))
  }
}

// Reglas 5-7 para una situación respaldada por una referencia a un importe documental.
const comprobarReferencia = ({ situacion, id, mapa, ruta, errores }) => {
  if (situacion === 'DETERMINADO') {
    if (id == null) errores.push(hallazgo(5, ruta, 'DETERMINADO exige una referencia no nula'))
  } else if (situacion === 'CERO_DOCUMENTADO') {
    if (id == null) errores.push(hallazgo(6, ruta, 'CERO_DOCUMENTADO exige referenciar un importe documental con valor cero (y su evidencia)'))
    else if (mapa.has(id)) {
      const importe = mapa.get(id)
      if (!esCero(importe.valor)) errores.push(hallazgo(6, ruta, `CERO_DOCUMENTADO exige que el importe ${id} valga cero (vale ${importe.valor})`))
      else if (!tieneTexto(importe.evidencia)) errores.push(hallazgo(6, ruta, `CERO_DOCUMENTADO exige evidencia textual en el importe ${id}`))
    }
  } else if (SITUACIONES_SIN_VALOR.has(situacion) && id != null) {
    errores.push(hallazgo(7, ruta, `${situacion} exige una referencia nula`))
  }
}

// Tipo de importe documental que debe respaldar cada tipo de ajuste / impuesto / tributo (reglas 11 y 13: compatibilidad semántica).
const IMPORTE_DE_AJUSTE = Object.freeze({ DESCUENTO: ['DESCUENTO'], BONIFICACION: ['BONIFICACION'] })
const TIPOS_GENERICOS = ['TRIBUTO', 'OTRO', 'NO_IDENTIFICADO']
const IMPORTE_DE_IMPUESTO = Object.freeze({ IVA: ['IVA'], ICL_ITC: ['ICL_ITC'], IDC: ['IDC'], IMPUESTO_INTERNO_NO_COMBUSTIBLE: ['IMPUESTO_INTERNO'], OTRO: TIPOS_GENERICOS })
const IMPORTE_DE_TRIBUTO = Object.freeze({ ICL_ITC: ['ICL_ITC'], IDC: ['IDC'], IMPUESTO_INTERNO: ['IMPUESTO_INTERNO'] })
const tiposDeTributo = (tipo) => IMPORTE_DE_TRIBUTO[tipo] ?? TIPOS_GENERICOS
// Un importe no puede ser base ni contenedor si es él mismo un ajuste, una alícuota o un porcentaje.
const TIPOS_NO_BASE = ['DESCUENTO', 'BONIFICACION', 'ALICUOTA_IVA']
const esBaseValida = (importe) => importe != null && !TIPOS_NO_BASE.includes(importe.tipo) && importe.magnitud !== 'PORCENTAJE'

// Reglas 11/13: el importe del concepto debe ser compatible con su tipo, y la base/contenedor referenciado no puede ser el propio importe.
const comprobarCompatibilidad = ({ mapa, importeId, referenciaId, ruta, rutaReferencia, regla, tipos, concepto, errores }) => {
  const importe = importeId == null ? null : mapa.get(importeId)
  if (importe != null && !tipos.includes(importe.tipo)) {
    errores.push(hallazgo(regla, `${ruta}/importeId`, `${concepto}: el importe ${importeId} es de tipo ${importe.tipo} y se esperaba ${tipos.join(' o ')}`))
  }
  if (referenciaId == null) return
  if (importeId != null && referenciaId === importeId) {
    errores.push(hallazgo(regla, rutaReferencia, `${concepto}: la referencia ${referenciaId} es el propio importe del concepto (autorreferencia)`))
    return
  }
  const referenciado = mapa.get(referenciaId)
  if (referenciado != null && !esBaseValida(referenciado)) {
    errores.push(hallazgo(regla, rutaReferencia, `${concepto}: la referencia ${referenciaId} es de tipo ${referenciado.tipo} y magnitud ${referenciado.magnitud}: no puede ser base ni contenedor`))
  }
}

// Unicidad de los importeIds de cada fundamento (ex uniqueItems del esquema canónico, retirado en el esquema de transporte).
const comprobarUnicidadFundamentos = ({ renglon, ruta, errores }) => {
  renglon.fundamentos.forEach((fundamento, i) => {
    const vistos = new Set()
    fundamento.importeIds.forEach((id, j) => {
      if (vistos.has(id)) errores.push(hallazgo(3, `${ruta}/fundamentos/${i}/importeIds/${j}`, `el importe ${id} está repetido en el fundamento ${fundamento.campo}`))
      vistos.add(id)
    })
  })
}

const tieneTexto = (texto) => typeof texto === 'string' && texto.trim() !== ''

const comprobarRenglon = ({ renglon, indice, errores, avisos, contrastes }) => {
  const ruta = `/renglones/${indice}`
  const mapa = crearAmbito({ importes: renglon.importesDocumentales, ruta, errores })

  // Reglas 5-7 sobre la cantidad documental y los cuatro escalares.
  comprobarEscalar({ situacion: renglon.cantidadDocumental.situacion, valor: renglon.cantidadDocumental.valor, ruta: `${ruta}/cantidadDocumental`, errores })
  if (renglon.cantidadDocumental.situacion === 'CERO_DOCUMENTADO' && !(typeof renglon.cantidadDocumental.evidencia === 'string' && renglon.cantidadDocumental.evidencia.trim() !== '')) {
    errores.push(hallazgo(6, `${ruta}/cantidadDocumental/evidencia`, 'CERO_DOCUMENTADO exige evidencia textual'))
  }

  // Fundamentos: sus referencias resuelven (regla 4) y, por campo, aportan la evidencia textual que exige CERO_DOCUMENTADO (regla 6).
  comprobarUnicidadFundamentos({ renglon, ruta, errores })
  const fundadoPor = new Map() // campo → importes documentales del mismo renglón en que se apoya
  renglon.fundamentos.forEach((fundamento, i) => {
    fundamento.importeIds.forEach((id, j) => resolver({ mapa, id, ruta: `${ruta}/fundamentos/${i}/importeIds/${j}`, errores }))
    fundadoPor.set(fundamento.campo, [...(fundadoPor.get(fundamento.campo) ?? []), ...fundamento.importeIds.filter((id) => mapa.has(id)).map((id) => mapa.get(id))])
  })
  for (const [campo, campoFundamento] of CAMPOS_ESCALARES) {
    const situacion = renglon.situaciones[campo]
    comprobarEscalar({ situacion, valor: renglon[campo], ruta: `${ruta}/${campo}`, errores })
    if (situacion === 'CERO_DOCUMENTADO') {
      // El cero declarado debe estar respaldado por un importe documental del renglón que valga cero y tenga evidencia textual.
      const respaldos = (fundadoPor.get(campoFundamento) ?? []).filter((importe) => esCero(importe.valor) && tieneTexto(importe.evidencia))
      if (respaldos.length === 0) {
        errores.push(hallazgo(6, `${ruta}/fundamentos`, `${campo}: CERO_DOCUMENTADO exige un fundamento ${campoFundamento} con al menos un importe documental que valga cero y tenga evidencia textual`))
      }
    }
  }

  // Regla 8: totalDocumentalLinea → TOTAL_LINEA.
  comprobarReferencia({ situacion: renglon.totalDocumentalLinea.situacion, id: renglon.totalDocumentalLinea.importeId, mapa, ruta: `${ruta}/totalDocumentalLinea`, errores })
  resolver({ mapa, id: renglon.totalDocumentalLinea.importeId, ruta: `${ruta}/totalDocumentalLinea/importeId`, errores, regla: 8, tipos: ['TOTAL_LINEA'], descripcion: 'el total documental de línea' })

  // Regla 11 (y 5-7, 4): descuentos y bonificaciones referencian su valor y, cuando está identificada, su base.
  renglon.descuentosBonificaciones.forEach((ajuste, i) => {
    const rutaAjuste = `${ruta}/descuentosBonificaciones/${i}`
    comprobarReferencia({ situacion: ajuste.situacion, id: ajuste.importeId, mapa, ruta: rutaAjuste, errores })
    resolver({ mapa, id: ajuste.importeId, ruta: `${rutaAjuste}/importeId`, errores, regla: 11 })
    resolver({ mapa, id: ajuste.baseImporteId, ruta: `${rutaAjuste}/baseImporteId`, errores, regla: 11 })
    comprobarCompatibilidad({ mapa, importeId: ajuste.importeId, referenciaId: ajuste.baseImporteId, ruta: rutaAjuste, rutaReferencia: `${rutaAjuste}/baseImporteId`, regla: 11, tipos: IMPORTE_DE_AJUSTE[ajuste.tipo], concepto: `${ajuste.tipo} (base)`, errores })
    if ((ajuste.situacion === 'DETERMINADO' || ajuste.situacion === 'CERO_DOCUMENTADO') && ajuste.incorporadoEnNeto == null) {
      avisos.push(hallazgo(12, `${rutaAjuste}/incorporadoEnNeto`, 'el ajuste está determinado pero no se indicó si ya está incorporado en el neto: SES no podrá saber si debe descontarlo al reconstruir el neto'))
    }
  })

  // Reglas 13 y 14: tratamiento de los impuestos, y ICL/ITC nunca como dos componentes.
  renglon.impuestos.forEach((impuesto, i) => {
    const rutaImpuesto = `${ruta}/impuestos/${i}`
    comprobarReferencia({ situacion: impuesto.situacion, id: impuesto.importeId, mapa, ruta: rutaImpuesto, errores })
    resolver({ mapa, id: impuesto.importeId, ruta: `${rutaImpuesto}/importeId`, errores, regla: 4 })
    resolver({ mapa, id: impuesto.referenciaImporteId, ruta: `${rutaImpuesto}/referenciaImporteId`, errores, regla: 13 })
    comprobarCompatibilidad({ mapa, importeId: impuesto.importeId, referenciaId: impuesto.referenciaImporteId, ruta: rutaImpuesto, rutaReferencia: `${rutaImpuesto}/referenciaImporteId`, regla: 13, tipos: IMPORTE_DE_IMPUESTO[impuesto.tipo], concepto: `impuesto ${impuesto.tipo}`, errores })
    if ((impuesto.tratamiento === 'INCLUIDO' || impuesto.tratamiento === 'ADICIONAL') && impuesto.referenciaImporteId == null) {
      errores.push(hallazgo(13, `${rutaImpuesto}/referenciaImporteId`, `un impuesto ${impuesto.tratamiento} debe tener referenciaImporteId; si no puede determinarse corresponde INDETERMINADO`))
    }
  })
  const iclItc = renglon.impuestos.filter(({ tipo }) => tipo === 'ICL_ITC')
  if (iclItc.length > 1) errores.push(hallazgo(14, `${ruta}/impuestos`, `ICL e ITC comparten el tipo ICL_ITC y nunca se acumulan como dos componentes (hay ${iclItc.length})`))

  // Regla 15: contraste (no corrección) de ICL/ITC + IDC frente a impuestoInterno cuando ambos componentes están determinados.
  const icl = renglon.impuestos.find(({ tipo, situacion }) => tipo === 'ICL_ITC' && situacion === 'DETERMINADO')
  const idc = renglon.impuestos.find(({ tipo, situacion }) => tipo === 'IDC' && situacion === 'DETERMINADO')
  if (icl != null && idc != null) {
    const importeIcl = mapa.get(icl.importeId)
    const importeIdc = mapa.get(idc.importeId)
    const contraste = { numeroLinea: renglon.numeroLinea, ruta, iclItc: importeIcl?.valor ?? null, idc: importeIdc?.valor ?? null, impuestoInterno: renglon.impuestoInterno }
    if (importeIcl == null || importeIdc == null) {
      contrastes.push({ ...contraste, estado: 'NO_CONTRASTABLE', motivo: 'una referencia no resuelve' })
    } else if (importeIcl.magnitud !== 'TOTAL_LINEA' || importeIdc.magnitud !== 'TOTAL_LINEA') {
      contrastes.push({ ...contraste, estado: 'NO_CONTRASTABLE', motivo: `los importes no son ambos TOTAL_LINEA (${importeIcl.magnitud}, ${importeIdc.magnitud})` })
    } else if (renglon.impuestoInterno == null) {
      contrastes.push({ ...contraste, estado: 'NO_CONTRASTABLE', motivo: 'impuestoInterno es nulo' })
    } else {
      const suma = dec(importeIcl.valor).plus(dec(importeIdc.valor))
      const diferencia = dec(renglon.impuestoInterno).minus(suma)
      // Comparación exacta, sin tolerancia: una diferencia, aun mínima, se informa tal cual; no se corrige ni se declara coincidencia.
      const igual = diferencia.isZero()
      contrastes.push({ ...contraste, suma: suma.toFixed(), diferencia: diferencia.toFixed(), estado: igual ? 'IGUAL_EXACTO' : 'DIFIERE' })
      if (!igual) avisos.push(hallazgo(15, `${ruta}/impuestoInterno`, `ICL/ITC + IDC (${suma.toFixed()}) difiere de impuestoInterno (${renglon.impuestoInterno}) en ${diferencia.toFixed()}: se informa, no se corrige`))
    }
  }
}

const comprobarPie = ({ pie, errores, avisos }) => {
  const ruta = '/pieFiscal'
  const mapa = crearAmbito({ importes: pie.importesDocumentales, ruta, errores })

  pie.netos.forEach((neto, i) => {
    const rutaNeto = `${ruta}/netos/${i}`
    comprobarReferencia({ situacion: neto.situacion, id: neto.importeId, mapa, ruta: rutaNeto, errores })
    resolver({ mapa, id: neto.importeId, ruta: `${rutaNeto}/importeId`, errores, regla: 4 })
  })
  // Regla 10: base, alícuota e importe de cada fila de IVA.
  pie.iva.forEach((fila, i) => {
    const rutaFila = `${ruta}/iva/${i}`
    comprobarReferencia({ situacion: fila.situacionBase, id: fila.baseImporteId, mapa, ruta: `${rutaFila}/baseImporteId`, errores })
    comprobarReferencia({ situacion: fila.situacionAlicuota, id: fila.alicuotaImporteId, mapa, ruta: `${rutaFila}/alicuotaImporteId`, errores })
    comprobarReferencia({ situacion: fila.situacionImporte, id: fila.importeIvaId, mapa, ruta: `${rutaFila}/importeIvaId`, errores })
    resolver({ mapa, id: fila.baseImporteId, ruta: `${rutaFila}/baseImporteId`, errores, regla: 10, tipos: ['BASE_IVA', 'NETO'], descripcion: 'la base del IVA' })
    resolver({ mapa, id: fila.alicuotaImporteId, ruta: `${rutaFila}/alicuotaImporteId`, errores, regla: 10, tipos: ['ALICUOTA_IVA'], descripcion: 'la alícuota del IVA' })
    resolver({ mapa, id: fila.importeIvaId, ruta: `${rutaFila}/importeIvaId`, errores, regla: 10, tipos: ['IVA'], descripcion: 'el importe del IVA' })
  })
  // Regla 13 en tributos.
  pie.tributos.forEach((tributo, i) => {
    const rutaTributo = `${ruta}/tributos/${i}`
    comprobarReferencia({ situacion: tributo.situacion, id: tributo.importeId, mapa, ruta: rutaTributo, errores })
    resolver({ mapa, id: tributo.importeId, ruta: `${rutaTributo}/importeId`, errores, regla: 4 })
    resolver({ mapa, id: tributo.referenciaImporteId, ruta: `${rutaTributo}/referenciaImporteId`, errores, regla: 13 })
    comprobarCompatibilidad({ mapa, importeId: tributo.importeId, referenciaId: tributo.referenciaImporteId, ruta: rutaTributo, rutaReferencia: `${rutaTributo}/referenciaImporteId`, regla: 13, tipos: tiposDeTributo(tributo.tipo), concepto: `tributo ${tributo.tipo}`, errores })
    if ((tributo.tratamiento === 'INCLUIDO' || tributo.tratamiento === 'ADICIONAL') && tributo.referenciaImporteId == null) {
      errores.push(hallazgo(13, `${rutaTributo}/referenciaImporteId`, `un tributo ${tributo.tratamiento} debe tener referenciaImporteId; si no puede determinarse corresponde INDETERMINADO`))
    }
  })
  if (pie.tributos.filter(({ tipo }) => tipo === 'ICL_ITC').length > 1) {
    avisos.push(hallazgo(14, `${ruta}/tributos`, 'hay más de un tributo ICL_ITC en el pie: ICL e ITC son el mismo componente y no deben acumularse como dos; se informa para revisión'))
  }
  // Regla 9: totalFinalDocumental → TOTAL_FINAL.
  comprobarReferencia({ situacion: pie.totalFinalDocumental.situacion, id: pie.totalFinalDocumental.importeId, mapa, ruta: `${ruta}/totalFinalDocumental`, errores })
  resolver({ mapa, id: pie.totalFinalDocumental.importeId, ruta: `${ruta}/totalFinalDocumental/importeId`, errores, regla: 9, tipos: ['TOTAL_FINAL'], descripcion: 'el total final documental' })
}

// Regla 1 y 2: identidad y cobertura exacta de los renglones de entrada, y artículo SES recibido del matching.
const comprobarIdentidad = ({ json, entrada, errores }) => {
  const esperados = (entrada?.conocidoPorSes?.articulosPorRenglon ?? []).map(({ numeroLinea, articuloSesId }) => [numeroLinea, articuloSesId ?? null])
  const recibidos = json.renglones.map((r) => [r.numeroLinea, r.articuloSesId])
  const lineasRecibidas = recibidos.map(([linea]) => linea)
  const faltan = esperados.filter(([linea]) => !lineasRecibidas.includes(linea)).map(([linea]) => linea)
  const sobran = recibidos.filter(([linea]) => !esperados.some(([otra]) => otra === linea)).map(([linea]) => linea)
  const repetidos = [...new Set(lineasRecibidas.filter((linea, i, lista) => lista.indexOf(linea) !== i))]
  const articuloDistinto = []
  const tipoInconsistente = []
  json.renglones.forEach((renglon, indice) => {
    const esperado = esperados.find(([linea]) => linea === renglon.numeroLinea)
    if (esperado == null) return
    const articuloEsperado = esperado[1]
    if (renglon.tipoRenglon === 'ARTICULO' && (articuloEsperado == null || renglon.articuloSesId !== articuloEsperado)) {
      articuloDistinto.push(renglon.numeroLinea)
      errores.push(hallazgo(2, `/renglones/${indice}/articuloSesId`, `ARTICULO exige el articuloSesId recibido del matching (${articuloEsperado ?? 'ninguno'}); la respuesta trae ${renglon.articuloSesId ?? 'null'}`))
    } else if (renglon.tipoRenglon === 'CONCEPTO' && (renglon.articuloSesId !== null || articuloEsperado != null)) {
      tipoInconsistente.push(renglon.numeroLinea)
      errores.push(hallazgo(2, `/renglones/${indice}/tipoRenglon`, `CONCEPTO exige articuloSesId null y un renglón sin artículo SES en la entrada (entrada: ${articuloEsperado ?? 'ninguno'}; respuesta: ${renglon.articuloSesId ?? 'null'})`))
    }
  })
  if (faltan.length > 0) errores.push(hallazgo(1, '/renglones', `faltan renglones de la entrada: ${faltan.join(', ')}`))
  if (sobran.length > 0) errores.push(hallazgo(1, '/renglones', `sobran renglones que no están en la entrada: ${sobran.join(', ')}`))
  if (repetidos.length > 0) errores.push(hallazgo(1, '/renglones', `numeroLinea repetido: ${repetidos.join(', ')}`))
  return {
    esperados: esperados.length, recibidos: recibidos.length, faltan, sobran, repetidos, articuloDistinto, tipoInconsistente,
    completa: faltan.length + sobran.length + repetidos.length + articuloDistinto.length + tipoInconsistente.length === 0,
  }
}

// Validación completa: esquema (Ajv) + invariantes externas. `valida` sólo indica integridad estructural: no es un juicio económico.
export const validarRespuestaEconomicaV2 = ({ json, entrada }) => {
  if (json == null || typeof json !== 'object') {
    return { valida: false, esquema: { valida: false, errores: ['la respuesta no es JSON'] }, invariantes: { valida: false, errores: [] }, cobertura: null, avisos: [], contrastes: [], resumen: null }
  }
  const esquemaValido = validarEsquema(json)
  const esquema = { valida: esquemaValido, errores: esquemaValido ? [] : validarEsquema.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`) }
  if (!esquemaValido) {
    // Sin forma válida no se pueden aplicar las invariantes sin riesgo de falsos hallazgos: se informan después de corregir el esquema.
    return { valida: false, esquema, invariantes: { valida: false, errores: [], omitidas: 'la respuesta no cumple el esquema: no se evaluaron las invariantes' }, cobertura: null, avisos: [], contrastes: [], resumen: null }
  }
  const errores = []
  const avisos = []
  const contrastes = []
  const cobertura = comprobarIdentidad({ json, entrada, errores })
  json.renglones.forEach((renglon, indice) => comprobarRenglon({ renglon, indice, errores, avisos, contrastes }))
  comprobarPie({ pie: json.pieFiscal, errores, avisos })
  return {
    valida: errores.length === 0,
    esquema,
    invariantes: { valida: errores.length === 0, errores },
    cobertura,
    avisos,
    contrastes,
    resumen: resumirRespuestaEconomicaV2(json),
  }
}

// Conteos de la ampliación, para informes y comparaciones.
export const resumirRespuestaEconomicaV2 = (json) => ({
  renglones: json.renglones.length,
  importesDocumentalesRenglones: json.renglones.reduce((n, r) => n + r.importesDocumentales.length, 0),
  descuentosBonificaciones: json.renglones.reduce((n, r) => n + r.descuentosBonificaciones.length, 0),
  impuestosRenglones: json.renglones.reduce((n, r) => n + r.impuestos.length, 0),
  fundamentos: json.renglones.reduce((n, r) => n + r.fundamentos.length, 0),
  incertidumbresRenglones: json.renglones.reduce((n, r) => n + r.incertidumbres.length, 0),
  pie: {
    situacion: json.pieFiscal.situacion,
    importesDocumentales: json.pieFiscal.importesDocumentales.length,
    netos: json.pieFiscal.netos.length,
    filasIva: json.pieFiscal.iva.length,
    tributos: json.pieFiscal.tributos.length,
    totalFinal: json.pieFiscal.totalFinalDocumental.situacion,
    incertidumbres: json.pieFiscal.incertidumbres.length,
  },
  observaciones: json.observaciones.length,
})
