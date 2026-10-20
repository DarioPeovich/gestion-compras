import { prepararObservacionesPieV2 } from '../../src/domain/interpretacionPie/observacionesPieV2.js'
import { catalogoSintetico, configuracionSintetica, crearAzar, decimal2, etiquetaAleatoria, impreso2 } from './generadorPieSintetico.mjs'

// Documentos v2 SINTÉTICOS ya confirmados por Review, para el adaptador de entrada del pie v2 (P2).
// Las resoluciones (artículo, Cantidad SES, economía, columnas y reglas) tienen la forma exacta de los
// contratos persistidos vigentes. Etiquetas y encabezados aleatorios (semilla propia); importes en
// centavos enteros. No representa a ningún proveedor.

const seis = (centavos) => `${decimal2(centavos)}0000`
const entero = (azar, min, max) => min + Math.floor(azar() * (max - min + 1))

const tributoConfirmado = ({ unitarioCentavos, cantidad }) => ({
  estado: 'CONFIRMADA', motivo: null, origen: 'REGLA_PROVEEDOR',
  valorDocumental: seis(unitarioCentavos * cantidad), magnitudDocumental: 'TOTAL_LINEA',
  valorUnitarioSesPropuesto: seis(unitarioCentavos), valorUnitarioSesConfirmado: seis(unitarioCentavos),
})

// Opciones:
//   articulos        cantidad de artículos no combustibles (con impuesto interno por renglón)
//   combustibles     cantidad de artículos combustibles (ICL e IDC por renglón)
//   concepto         agrega un concepto con economía confirmada
//   alicuotas        alícuotas de IVA de los maestros (se asignan por turno)
//   percepcion       agrega una percepción global en el pie
//   semillaEtiquetas semilla de etiquetas y encabezados
export const generarDocumentoPieV2 = (opciones = {}, semilla = 1) => {
  const {
    articulos = 2, combustibles = 1, concepto = true, alicuotas = ['21.000000', '10.500000'],
    percepcion = true, semillaEtiquetas = semilla + 5000,
  } = opciones
  const azar = crearAzar(semilla)
  const azarEtiquetas = crearAzar(semillaEtiquetas)
  const encabezado = () => etiquetaAleatoria(azarEtiquetas).toUpperCase()
  const columnas = {
    cantidad: { ordenColumna: 1, encabezado: encabezado(), semantica: 'CANTIDAD', economica: false },
    descripcion: { ordenColumna: 2, encabezado: encabezado(), semantica: 'DESCRIPCION', economica: false },
    precio: { ordenColumna: 3, encabezado: encabezado(), semantica: 'PRECIO_UNITARIO_LISTA', economica: true },
    impInterno: { ordenColumna: 4, encabezado: encabezado(), semantica: 'TRIBUTO_LINEA', economica: true },
    icl: { ordenColumna: 5, encabezado: encabezado(), semantica: 'TRIBUTO_LINEA', economica: true },
    idc: { ordenColumna: 6, encabezado: encabezado(), semantica: 'TRIBUTO_LINEA', economica: true },
    importe: { ordenColumna: 7, encabezado: encabezado(), semantica: 'NETO_LINEA', economica: true },
  }
  const lista = Object.values(columnas)

  const lineas = []
  const maestros = []
  const totales = { neto: 0, ivaExacto: new Map(), impInterno: 0, icl: 0, idc: 0 }
  const agregarArticulo = (esCombustible) => {
    const numeroLinea = lineas.length + 1
    const articuloId = 1000 + numeroLinea
    const cantidad = entero(azar, 1, 40)
    const precio = entero(azar, 100, 2_000_000)
    const neto = cantidad * precio
    const alicuota = alicuotas[(numeroLinea - 1) % alicuotas.length]
    const tributos = esCombustible
      ? { icl: entero(azar, 1, 90_000), idc: entero(azar, 1, 9_000) }
      : { impInterno: entero(azar, 0, 50_000) }
    const celdas = {
      [columnas.cantidad.ordenColumna]: [String(cantidad), String(cantidad)],
      [columnas.descripcion.ordenColumna]: [etiquetaAleatoria(azarEtiquetas), null],
      [columnas.precio.ordenColumna]: [impreso2(precio), decimal2(precio)],
      [columnas.importe.ordenColumna]: [impreso2(neto), decimal2(neto)],
      ...Object.fromEntries(Object.entries(tributos).map(([campo, unitario]) => [
        columnas[campo].ordenColumna, [impreso2(unitario * cantidad), decimal2(unitario * cantidad)],
      ])),
    }
    const observadas = Object.entries(celdas).map(([orden, [valorObservado, valorDecimal]]) => ({ ordenColumna: Number(orden), valorObservado, valorDecimal }))
    lineas.push({
      numeroLinea,
      tipoLinea: 'ARTICULO',
      extraido: {
        codigoProveedor: null, descripcion: celdas[columnas.descripcion.ordenColumna][0], unidad: null, cantidad: String(cantidad),
        precioUnitarioLista: decimal2(precio), descuentoPorcentaje: null, descuentoImporte: null, precioUnitarioFinal: null,
        netoLinea: decimal2(neto), importeTotalLinea: null, ivaAlicuota: null, ivaImporte: null, tributosExtraidos: [],
        valoresEconomicosObservados: observadas.filter(({ ordenColumna }) => lista.find((c) => c.ordenColumna === ordenColumna).economica),
        valoresColumnasDetalleObservados: observadas,
      },
      resolucionArticulo: { estado: 'RESUELTO', articuloId, codigoSes: `SES${articuloId}`, descripcionSes: 'Articulo SES', esCombustible, origenMatch: 'SELECCION_OPERADOR' },
      resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesPropuesta: seis(cantidad * 100), cantidadSesConfirmada: seis(cantidad * 100), origen: 'EVALUADOR', motivo: null },
      resolucionEconomica: {
        precioCosto: {
          estado: 'CONFIRMADA', motivo: null, origen: 'REGLA_PROVEEDOR', valorUnitarioDocumental: seis(precio),
          valorUnitarioSesPropuesto: seis(precio), valorUnitarioSesConfirmado: seis(precio),
        },
        ajustePrecisionNeto: {
          estado: 'CONFIRMADA', motivo: null, origen: 'EVALUADOR', netoDocumental: seis(neto), valorPropuesto: '0.000000', valorConfirmado: '0.000000',
        },
        ...Object.fromEntries(Object.entries(tributos).map(([campo, unitario]) => [campo, tributoConfirmado({ unitarioCentavos: unitario, cantidad })])),
      },
    })
    maestros.push({ articuloId, alicuotaIva: alicuota })
    totales.neto += neto
    totales.ivaExacto.set(alicuota, (totales.ivaExacto.get(alicuota) ?? 0) + (neto * Math.round(Number(alicuota) * 1000)) / 100_000)
    for (const [campo, unitario] of Object.entries(tributos)) totales[campo] += unitario * cantidad
  }
  for (let indice = 0; indice < articulos; indice += 1) agregarArticulo(false)
  for (let indice = 0; indice < combustibles; indice += 1) agregarArticulo(true)
  if (concepto) {
    const numeroLinea = lineas.length + 1
    const neto = entero(azar, 100, 900_000)
    const iva = Math.round((neto * 21) / 100)
    lineas.push({
      numeroLinea,
      tipoLinea: 'CONCEPTO',
      extraido: {
        codigoProveedor: null, descripcion: etiquetaAleatoria(azarEtiquetas), unidad: null, cantidad: '1', precioUnitarioLista: decimal2(neto),
        descuentoPorcentaje: null, descuentoImporte: null, precioUnitarioFinal: null, netoLinea: decimal2(neto), importeTotalLinea: null,
        ivaAlicuota: '21.00', ivaImporte: decimal2(iva), tributosExtraidos: [],
        valoresEconomicosObservados: [{ ordenColumna: columnas.importe.ordenColumna, valorObservado: impreso2(neto), valorDecimal: decimal2(neto) }],
        valoresColumnasDetalleObservados: [{ ordenColumna: columnas.importe.ordenColumna, valorObservado: impreso2(neto), valorDecimal: decimal2(neto) }],
      },
      resolucionArticulo: { estado: 'NO_APLICA', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null },
      resolucionEconomica: {
        precioCosto: {
          estado: 'CONFIRMADA', motivo: null, origen: 'EVIDENCIA_DOCUMENTAL', valorUnitarioDocumental: seis(neto),
          valorUnitarioSesPropuesto: seis(neto), valorUnitarioSesConfirmado: seis(neto),
        },
        ajustePrecisionNeto: { estado: 'CONFIRMADA', motivo: null, origen: 'EVALUADOR', netoDocumental: seis(neto), valorPropuesto: '0.000000', valorConfirmado: '0.000000' },
        iva: {
          estado: 'CONFIRMADA', motivo: null, origen: 'EVIDENCIA_DOCUMENTAL', importeDocumental: seis(iva),
          alicuotaPropuesta: '21.000000', alicuotaConfirmada: '21.000000', ivaTipoIdConfirmado: 5,
        },
      },
    })
    totales.neto += neto
    totales.ivaExacto.set('21.000000', (totales.ivaExacto.get('21.000000') ?? 0) + iva)
  }

  // Pie físico (centavos): neto, IVA por alícuota (redondeado), resumen de tributos de línea, percepción, total.
  const ivaImpreso = new Map([...totales.ivaExacto].map(([alicuota, exacto]) => [alicuota, Math.round(exacto)]))
  const tributosLinea = totales.impInterno + totales.icl + totales.idc
  const montoPercepcion = percepcion ? entero(azar, 100, 900_000) : 0
  const ivaTotal = [...ivaImpreso.values()].reduce((a, b) => a + b, 0)
  const total = totales.neto + ivaTotal + tributosLinea + montoPercepcion
  const plan = [
    ['neto', totales.neto],
    ...[...ivaImpreso].map(([alicuota, importe]) => [`iva:${alicuota}`, importe]),
    ['resumenTributos', tributosLinea],
    ...(percepcion ? [['percepcion', montoPercepcion]] : []),
    ['total', total],
    ['sinImporte', null],
  ]
  const conceptosPieObservados = plan.map(([, valor], indice) => ({
    orden: indice + 1,
    etiquetaObservada: etiquetaAleatoria(azarEtiquetas),
    valorObservado: valor == null ? null : impreso2(valor),
    valorDecimal: valor == null ? null : decimal2(valor),
    semantica: null,
  }))
  const { observaciones } = prepararObservacionesPieV2(conceptosPieObservados)
  const ids = Object.fromEntries(plan.map(([clave], indice) => [clave, observaciones.find((item) => item.orden === indice + 1).id]))
  const decision = (campos) => ({ rol: 'INFORMATIVO', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null, explicacion: 'sintético', ...campos })
  const identidad = { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' }
  const respuestaIA = {
    estado: 'RESUELTO', requiereOperador: false, ambiguedades: [],
    observaciones: [
      { id: ids.neto, ...decision({ rol: 'COMPONENTE', concepto: 'NETO_GRAVADO' }) },
      ...[...ivaImpreso.keys()].map((alicuota) => ({ id: ids[`iva:${alicuota}`], ...decision({ rol: 'COMPONENTE', concepto: 'IVA', alicuotaIva: alicuota }) })),
      {
        id: ids.resumenTributos,
        ...decision({
          rol: 'CONTROL', concepto: 'TRIBUTO',
          operacion: { tipo: 'SUMA_COLUMNAS', objetivo: null, sumandos: [], columnas: [columnas.impInterno.ordenColumna, columnas.icl.ordenColumna, columnas.idc.ordenColumna] },
        }),
      },
      ...(percepcion ? [{ id: ids.percepcion, ...decision({ rol: 'COMPONENTE', concepto: 'TRIBUTO', identidadTributaria: identidad }) }] : []),
      { id: ids.total, ...decision({ rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE' }) },
    ],
  }

  const datos = {
    schemaVersion: 'compras_documento_v2',
    verificacionDocumental: { confirmada: true },
    estructuraColumnasDetalle: lista.map(({ ordenColumna, encabezado: nombre, semantica }) => ({ ordenColumna, encabezadoObservado: nombre, semantica })),
    estructuraColumnasEconomicas: lista.filter(({ economica }) => economica).map(({ ordenColumna, encabezado: nombre, semantica }) => ({
      ordenColumna, encabezadoGrupoObservado: null, encabezadoObservado: nombre, semantica, clasificacionSemantica: 'DIRECTA', fundamento: null,
    })),
    interpretacionColumnasDetalleConfirmada: { version: 1, columnas: lista.map(({ ordenColumna, semantica }) => ({ ordenColumna, semantica })) },
    interpretacionEconomicaConfirmada: {
      version: 2,
      reglas: {
        PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: columnas.precio.encabezado, magnitudValor: 'UNITARIO_DOCUMENTAL' }] },
        IMP_INTERNO: { version: 1, tipo: 'COLUMNA', encabezado: columnas.impInterno.encabezado, magnitud: 'TOTAL_LINEA' },
        ICL: { version: 1, tipo: 'COLUMNA', encabezado: columnas.icl.encabezado, magnitud: 'TOTAL_LINEA' },
        IDC: { version: 1, tipo: 'COLUMNA', encabezado: columnas.idc.encabezado, magnitud: 'TOTAL_LINEA' },
      },
    },
    resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
    lineas,
    totalesExtraidos: { netoGravado: decimal2(totales.neto), netoNoGravado: null, exento: null, iva: decimal2(ivaTotal), tributosTotalesExtraidos: [], total: decimal2(total) },
    ivaExtraido: [...ivaImpreso].map(([alicuota, importe]) => ({ alicuota: alicuota.replace(/0000$/, ''), baseImponible: null, importe: decimal2(importe) })),
    tributosGlobalesExtraidos: percepcion ? [{ codigoObservado: null, descripcionObservada: etiquetaAleatoria(azarEtiquetas), baseImponible: null, alicuota: null, importe: decimal2(montoPercepcion) }] : [],
    conceptosPieObservados,
  }
  return {
    datos,
    maestros,
    configuracionTributos: percepcion ? [configuracionSintetica(identidad, 77)] : [],
    catalogoTributario: catalogoSintetico(),
    respuestaIA,
    ids,
    columnas,
    centavos: { ...totales, ivaImpreso, tributosLinea, montoPercepcion, total },
  }
}
