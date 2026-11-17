// Adaptador del OCR liviano (OCR_LIVIANO_2) al contrato `compras_documento_v2` que consumen el matching, Review, Laboratorio 2 y
// NuevoComprobante. Función pura: no llama a OpenAI ni toca bases de datos.
//
// Principios:
// - Sólo transcribe lo que el OCR liviano leyó. Las semánticas económicas de las columnas y de los renglones quedan vacías
//   (estructuraColumnasEconomicas [], valoresEconomicosObservados [], precios/descuentos/netos/IVA por renglón en null): su
//   interpretación corresponde a Laboratorio 2 y a las etapas de Review, no al OCR.
// - Sin candidatos únicos no se inventa nada. Un importe estructurado del pie (total, neto, IVA, no gravado, exento) sólo se toma
//   cuando existe UN solo concepto de esa clase; con varios (por ejemplo dos subtotales) queda null y se deja una advertencia.
//   No se suma ni se calcula ningún importe y ningún null se convierte en cero.
// - La semántica de los conceptos del pie queda en null (la IA OCR sólo clasificó la etiqueta impresa): la interpretación del pie
//   sigue siendo de las etapas posteriores.
// - El CUIT se conserva literal (cuitObservado); `cuit` sólo toma los 11 dígitos. Si su dígito verificador no cierra, el servicio de
//   documentos agrega la advertencia existente y la resolución por CUIT no asigna proveedor (queda PENDIENTE para el operador).
import { CLASES_TRIBUTO, decimalSeguro } from './contratoOcrLiviano.js'

const DECIMAL = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/
const digitos = (texto) => String(texto ?? '').replace(/\D/g, '')
const texto = (valor) => (typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null)
const entero = (valor) => {
  const d = String(valor ?? '').trim()
  return /^\d+$/.test(d) && Number.isSafeInteger(Number(d)) ? Number(d) : null
}

const fechaIso = (valor) => {
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(String(valor ?? ''))
  if (m == null) return /^\d{4}-\d{2}-\d{2}$/.test(String(valor ?? '')) ? valor : null
  const [, dia, mes, anio] = m
  const fecha = new Date(Date.UTC(Number(anio), Number(mes) - 1, Number(dia)))
  if (fecha.getUTCFullYear() !== Number(anio) || fecha.getUTCMonth() !== Number(mes) - 1 || fecha.getUTCDate() !== Number(dia)) return null
  return `${anio}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`
}

const alicuotaDecimal = (valor) => {
  const m = /(\d+(?:[.,]\d+)?)\s*%/.exec(String(valor ?? ''))
  const decimal = m == null ? null : m[1].replace(',', '.')
  return decimal != null && DECIMAL.test(decimal) ? decimal : null
}

const unicoDeClase = (conceptos, clase) => {
  const lista = conceptos.filter((c) => c.clase === clase)
  return lista.length === 1 ? lista[0].valorDecimal ?? null : null
}

const CODIGO_ILEGIBLE = /ileg|no se (lee|distingue|puede leer)|dudos|certeza|ambigu/i
const ADVERTENCIA_CODIGO = (descripcion) => (CODIGO_ILEGIBLE.test(descripcion) ? 'CAMPO_ILEGIBLE' : 'OTRO')

export const adaptarOcrLivianoADocumentoV2 = (json) => {
  const advertencias = []
  const avisar = (codigo, campo, mensaje) => advertencias.push({ codigo, campo, mensaje })
  // Un valorDecimal incoherente con lo impreso (o que no es un decimal canónico) se descarta: queda el literal y no se inventa un número.
  const decimalDe = (valor, valorDecimal, campo) => {
    if (valorDecimal == null) return null
    if (decimalSeguro(valor, valorDecimal)) return valorDecimal
    avisar('VALOR_INCOMPLETO', campo, `Se descartó un valor decimal no coherente con lo impreso («${valor ?? ''}»).`)
    return null
  }

  const comprobante = json.comprobante ?? {}
  const proveedor = json.proveedor ?? {}
  const cuitDigitos = digitos(proveedor.cuit)
  const cuit = cuitDigitos.length === 11 ? cuitDigitos : null
  if (cuit == null) avisar('CAMPO_ILEGIBLE', 'proveedorExtraido.cuit', 'No se pudo leer un CUIT del emisor de 11 dígitos.')

  const puntoVenta = entero(comprobante.puntoVenta)
  const numero = entero(comprobante.numero)
  if (comprobante.puntoVenta != null && puntoVenta == null) avisar('CAMPO_ILEGIBLE', 'encabezado.puntoVenta', 'El punto de venta no es un número.')
  if (comprobante.numero != null && numero == null) avisar('CAMPO_ILEGIBLE', 'encabezado.numero', 'El número de comprobante no es un número.')
  const fechaEmision = fechaIso(comprobante.fechaEmision)
  if (comprobante.fechaEmision != null && fechaEmision == null) avisar('CAMPO_ILEGIBLE', 'encabezado.fechaEmision', `La fecha de emisión impresa («${comprobante.fechaEmision}») no se pudo convertir con seguridad.`)

  const columnas = json.columnas ?? []
  const lineas = (json.renglones ?? []).map((renglon) => {
    const referencia = `lineas[${renglon.numeroLinea}]`
    const codigo = texto(renglon.codigo)
    const celdas = (renglon.celdas ?? []).map((celda) => {
      // Un código o identificador nunca lleva valor decimal, aunque sean sólo dígitos.
      const esCodigo = codigo != null && celda.valor === renglon.codigo && celda.valor !== renglon.cantidad?.valor
      return {
        ordenColumna: celda.orden,
        valorObservado: celda.valor ?? null,
        valorDecimal: esCodigo ? null : decimalDe(celda.valor, celda.valorDecimal, `${referencia}.columna ${celda.orden}`),
      }
    })
    return {
      numeroLinea: renglon.numeroLinea,
      tipoLinea: renglon.tipoLinea,
      extraido: {
        codigoProveedor: codigo,
        descripcion: texto(renglon.descripcion),
        unidad: texto(renglon.unidad),
        cantidad: decimalDe(renglon.cantidad?.valor, renglon.cantidad?.valorDecimal, `${referencia}.cantidad`),
        // Sin interpretación económica en el OCR: todo lo económico queda null / vacío.
        precioUnitarioLista: null,
        descuentoPorcentaje: null,
        descuentoImporte: null,
        precioUnitarioFinal: null,
        netoLinea: null,
        importeTotalLinea: null,
        ivaAlicuota: null,
        ivaImporte: null,
        tributosExtraidos: [],
        valoresEconomicosObservados: [],
        valoresColumnasDetalleObservados: celdas,
      },
      resolucionArticulo: {
        estado: renglon.tipoLinea === 'CONCEPTO' ? 'NO_APLICA' : 'PENDIENTE',
        articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null,
      },
    }
  })

  const conceptos = (json.pie?.conceptos ?? []).map((c) => ({ ...c, valorDecimal: decimalDe(c.valor, c.valorDecimal, `pie.conceptos[${c.orden}]`) }))
  const subtotales = conceptos.filter((c) => c.clase === 'SUBTOTAL').length
  if (subtotales > 1) avisar('OTRO', 'totalesExtraidos.netoGravado', `El pie tiene ${subtotales} subtotales: el neto gravado no se asignó; se resuelve con la evidencia literal del pie.`)

  for (const a of json.advertencias ?? []) {
    avisar(ADVERTENCIA_CODIGO(a.descripcion ?? ''), texto(a.referencia), texto(a.descripcion) ?? 'Sin descripción.')
  }

  const datos = {
    schemaVersion: 'compras_documento_v2',
    tipoDocumento: {
      categoriaExtraida: comprobante.categoria ?? 'NO_IDENTIFICADO',
      letraExtraida: ['A', 'B', 'C'].includes(comprobante.letra) ? comprobante.letra : null,
      codigoSesResuelto: null,
      estadoResolucion: 'PENDIENTE',
    },
    proveedorExtraido: { cuit, razonSocial: texto(proveedor.razonSocial), cuitObservado: texto(proveedor.cuit) },
    proveedorResuelto: { estado: 'PENDIENTE', proveedorId: null },
    encabezado: {
      fechaEmision, fechaVencimiento: null, puntoVenta, numero, periodoFiscal: null, motivo: null,
      moneda: /^[A-Z]{3}$/.test(comprobante.moneda ?? '') ? comprobante.moneda : null,
    },
    estructuraColumnasDetalle: columnas.map((c) => ({ ordenColumna: c.orden, encabezadoObservado: texto(c.encabezado), semantica: null })),
    estructuraColumnasEconomicas: [],
    lineas,
    ivaExtraido: conceptos
      .filter((c) => c.clase === 'IVA' && c.valorDecimal != null)
      .map((c) => ({ alicuota: alicuotaDecimal(c.alicuota), baseImponible: null, importe: c.valorDecimal })),
    tributosGlobalesExtraidos: [],
    totalesExtraidos: {
      netoGravado: unicoDeClase(conceptos, 'SUBTOTAL'),
      netoNoGravado: unicoDeClase(conceptos, 'NO_GRAVADO'),
      exento: unicoDeClase(conceptos, 'EXENTO'),
      iva: unicoDeClase(conceptos, 'IVA'),
      total: unicoDeClase(conceptos, 'TOTAL'),
      tributosTotalesExtraidos: conceptos
        .filter((c) => CLASES_TRIBUTO.includes(c.clase) && c.valorDecimal != null)
        .map((c) => ({ codigoObservado: null, descripcionObservada: texto(c.etiqueta), importe: c.valorDecimal })),
    },
    conceptosPieObservados: conceptos.length === 0
      ? null
      : conceptos.map((c) => ({ orden: c.orden, etiquetaObservada: texto(c.etiqueta), valorObservado: c.valor ?? null, valorDecimal: c.valorDecimal ?? null, semantica: null })),
    advertencias,
  }
  return datos
}
