import Decimal from 'decimal.js'

import { ejecutarDerivacionesLaboratorioIa } from '../../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import { verificarInterpretacionLaboratorioIa } from '../../src/domain/laboratorioIa/verificadorInterpretacionIntegral.js'
import { extraerCatalogoDerivaciones, jsonCanonico } from './catalogoDerivacionesIntegral3.js'
import { prepararCondicionesJs } from './condicionesJsLaboratorioIa.js'
import { proyectarAIntegral3 } from './contratoIntegral4LaboratorioIa.js'
import { RENOMBRES_INTEGRAL_5, ORIGEN_PRESENTACION_CONFIRMADA, validarRespuestaIntegral5 } from './contratoIntegral5LaboratorioIa.js'
import { convertirASes, convertirRenglonesASes } from './conversionSesIntegral5.js'
import { clasificarSeleccion } from './evaluacionCondicionesDerivaciones.js'
import { informeIntegral4 } from './evaluacionIntegral4LaboratorioIa.js'

// Laboratorio IA — evaluación del experimento INTEGRAL_5. AISLADA y en memoria, salvo el proceso hijo que ejecuta las
// condiciones JavaScript. No consulta a la IA, no corrige resultados, no resuelve contradicciones y no integra nada en
// Review V2: sólo registra los hechos, en un informe comparable con el de INTEGRAL_4.
//
// Cómo reutiliza lo existente, sin modificarlo:
//  - La respuesta INTEGRAL_5 se lleva a la forma que ya entienden el verificador, el ejecutor, el catálogo y el adaptador
//    de condiciones (cantidadFisica/costoUnitarioFisico vuelven a los nombres que esos módulos conocen; un componente
//    sigue siendo «cantidad» y «costo unitario», con el mismo cálculo).
//  - Resolución del origen PRESENTACION_CONFIRMADA: en la COPIA de la entrada que se usa para ejecutar, el maestro de cada
//    renglón recibe dos campos propios, modoFacturacion y unidadesPorPackConfirmadas, tomados de confirmadoPorOperador (no
//    se mezclan con unidadesPorPackVenta ni unidadesPorPackCompra), y los operandos y datos de condición de ese origen se
//    leen como un campo de ese maestro. El resto del ejecutor no cambia: el dato se vuelve a leer en el renglón evaluado.
//  - Conversión a magnitudes SES: conversionSesIntegral5.js, con PackVenta efectivo (null = 1).
// Los criterios de éxito del experimento no se fijan aquí.

export const VERSION_EVALUACION_INTEGRAL_5 = 'LABORATORIO_IA_EVALUACION_INTEGRAL_5_1'

const inverso = Object.fromEntries(Object.entries(RENOMBRES_INTEGRAL_5).map(([original, nuevo]) => [nuevo, original]))
const contar = (lista, clave) => lista.reduce((cuenta, item) => ({ ...cuenta, [item[clave]]: (cuenta[item[clave]] ?? 0) + 1 }), {})

// Vuelve a los nombres que conocen los módulos reutilizados y traduce el origen de la presentación confirmada.
const aFormaIntegral4 = (valor) => {
  if (Array.isArray(valor)) return valor.map(aFormaIntegral4)
  if (typeof valor === 'string') return inverso[valor] ?? valor
  if (valor == null || typeof valor !== 'object') return valor
  const copia = Object.fromEntries(Object.entries(valor).map(([clave, hijo]) => [inverso[clave] ?? clave, aFormaIntegral4(hijo)]))
  if (copia.origen === ORIGEN_PRESENTACION_CONFIRMADA && copia.referencia != null) {
    copia.origen = 'DATO_MAESTRO_SES'
    copia.referencia = { ...copia.referencia, campoMaestro: copia.referencia.campoPresentacion }
  }
  return copia
}
const sinCampoPresentacion = (valor) => {
  if (Array.isArray(valor)) return valor.map(sinCampoPresentacion)
  if (valor == null || typeof valor !== 'object') return valor
  return Object.fromEntries(Object.entries(valor).filter(([clave]) => clave !== 'campoPresentacion').map(([clave, hijo]) => [clave, sinCampoPresentacion(hijo)]))
}
// Para mostrar: los destinos y derivaciones se informan con los nombres de INTEGRAL_5.
const conNombresIntegral5 = (valor) => JSON.parse(JSON.stringify(valor).replaceAll('cantidadSes', 'cantidadFisica').replaceAll('precioCostoUnitarioSes', 'costoUnitarioFisico'))

export const adaptarParaEjecucionIntegral5 = ({ entrada, respuesta }) => {
  const confirmaciones = new Map((entrada?.confirmadoPorOperador?.renglones ?? []).map((item) => [item.numeroLinea, item]))
  const entradaEjecucion = structuredClone(entrada)
  for (const articulo of entradaEjecucion.conocidoPorSes?.articulosPorRenglon ?? []) {
    const confirmada = confirmaciones.get(articulo.numeroLinea)
    // Sólo cuenta si la confirmación es del mismo artículo SES del renglón.
    const vigente = confirmada != null && confirmada.articuloSesId === articulo.articuloSesId
    if (articulo.maestro == null) continue
    articulo.maestro = {
      ...articulo.maestro,
      modoFacturacion: vigente ? confirmada.modoFacturacion : null,
      unidadesPorPackConfirmadas: vigente ? confirmada.unidadesPorPackConfirmadas : null,
    }
  }
  const respuestaEjecucion = sinCampoPresentacion(aFormaIntegral4(structuredClone(respuesta)))
  return { entradaEjecucion, respuestaEjecucion }
}

const decimalONulo = (valor) => {
  try {
    return valor == null ? null : new Decimal(String(valor))
  } catch {
    return null
  }
}

// Diagnósticos sobre el uso de la presentación confirmada (informativos: no cambian ningún valor ni la selección).
const diagnosticarPresentacion = ({ entrada, respuesta }) => {
  const confirmadas = entrada?.confirmadoPorOperador?.renglones ?? []
  // Presentaciones confirmadas de TODO el documento: una constante igual a cualquiera de ellas es una presentación escrita
  // como número fijo, aunque se haya usado en otro renglón.
  const packsDelDocumento = confirmadas.map(({ unidadesPorPackConfirmadas }) => unidadesPorPackConfirmadas).filter((valor) => valor != null)
  const derivaciones = (respuesta.renglones ?? []).flatMap((renglon) => (renglon.derivaciones ?? []).map((derivacion) => ({ renglon: renglon.numeroLinea, derivacion })))
  const usanPresentacion = derivaciones.filter(({ derivacion }) => [...derivacion.operandos, ...(derivacion.datosCondicion ?? [])].some(({ origen }) => origen === ORIGEN_PRESENTACION_CONFIRMADA))
  const presentacionComoConstante = derivaciones.flatMap(({ renglon, derivacion }) => derivacion.operandos
    .filter(({ origen, valor }) => origen === 'CONSTANTE' && packsDelDocumento.some((pack) => decimalONulo(valor)?.equals(pack)))
    .map(({ identificador, valor }) => ({ renglon, componente: derivacion.componente, identificador, valor })))
  const condicionesConPresentacion = derivaciones.filter(({ derivacion }) => (derivacion.datosCondicion ?? []).some(({ origen }) => origen === ORIGEN_PRESENTACION_CONFIRMADA)).length
  // Renglones PACK cuya fórmula de cantidad física lee la presentación (informativo: depende de cómo se exprese la cantidad impresa).
  const renglonesPack = confirmadas.filter(({ modoFacturacion }) => modoFacturacion === 'PACK').map(({ numeroLinea }) => numeroLinea)
  const usanEnCantidad = renglonesPack.filter((numeroLinea) => derivaciones.some(({ renglon, derivacion }) => renglon === numeroLinea && derivacion.componente === 'cantidadFisica'
    && derivacion.operandos.some(({ origen }) => origen === ORIGEN_PRESENTACION_CONFIRMADA)))
  return {
    renglonesPack: { total: renglonesPack.length, cantidadFisicaUsaLaPresentacion: usanEnCantidad },
    derivacionesQueUsanLaPresentacion: usanPresentacion.length,
    porComponente: contar(usanPresentacion.map(({ derivacion }) => ({ componente: derivacion.componente })), 'componente'),
    condicionesQueLeenLaPresentacion: condicionesConPresentacion,
    presentacionComoConstante,
  }
}

// Conversión a magnitudes SES con los valores que SES aplicó (selección correcta) y, aparte, con los que declaró la IA.
const convertirAplicados = ({ casos, entrada }) => {
  const maestroPorLinea = new Map((entrada.conocidoPorSes?.articulosPorRenglon ?? []).map((item) => [item.numeroLinea, item.maestro]))
  const aplicado = (ambito, destino) => {
    const caso = casos.find((item) => item.ambito === ambito && item.destino === destino)
    return caso?.estado === 'APLICADA' ? caso.valor : null
  }
  return (entrada.observadoEnDocumento?.renglones ?? []).map(({ numeroLinea }) => {
    const maestro = maestroPorLinea.get(numeroLinea)
    const ambito = `R${numeroLinea}`
    const cantidadFisica = aplicado(ambito, 'cantidadSes')
    const costoUnitarioFisico = aplicado(ambito, 'precioCostoUnitarioSes')
    if (maestro?.disponible !== true) {
      const sinMaestro = { estado: 'NO_CONVERTIBLE', motivo: 'MAESTRO_NO_DISPONIBLE', valor: null }
      return { numeroLinea, cantidadFisica, costoUnitarioFisico, unidadesPorPackVenta: null, packVentaEfectivo: null, packVentaNullComoUno: false, cantidadSes: sinMaestro, precioCostoUnitarioSes: { ...sinMaestro } }
    }
    return { numeroLinea, cantidadFisica, costoUnitarioFisico, ...convertirASes({ cantidadFisica, costoUnitarioFisico, unidadesPorPackVenta: maestro.unidadesPorPackVenta }) }
  })
}

// Conciliación en magnitudes SES: cantidadSes × costo SES debe reproducir el neto que la IA informó (a un centavo).
const conciliarEnSes = ({ convertidos, respuesta }) => convertidos.map((renglon) => {
  const informado = respuesta.renglones.find(({ numeroLinea }) => numeroLinea === renglon.numeroLinea)?.netoLinea
  const cantidad = decimalONulo(renglon.cantidadSes.valor)
  const costo = decimalONulo(renglon.precioCostoUnitarioSes.valor)
  const neto = informado?.estado === 'DETERMINADO' ? decimalONulo(informado.valor) : null
  if (cantidad == null || costo == null || neto == null) return { numeroLinea: renglon.numeroLinea, resultado: 'NO_VERIFICABLE', netoSes: null, netoInformado: informado?.valor ?? null, diferencia: null }
  const netoSes = cantidad.times(costo)
  const diferencia = netoSes.minus(neto)
  return {
    numeroLinea: renglon.numeroLinea,
    resultado: diferencia.abs().lte('0.01') ? 'CONCILIA' : 'DIFERENCIA',
    netoSes: netoSes.toFixed(),
    netoInformado: neto.toFixed(),
    diferencia: diferencia.toFixed(),
  }
})

export const evaluarRespuestaIntegral5 = ({ entrada, respuesta }) => {
  const antes = jsonCanonico({ entrada: entrada ?? null, respuesta: respuesta ?? null })
  const esquema = respuesta == null ? { valida: false, errores: ['la respuesta no es JSON'] } : validarRespuestaIntegral5(respuesta)
  const base = { version: VERSION_EVALUACION_INTEGRAL_5, contrato: { integral4: esquema, integral3: null } }
  if (!esquema.valida) return { ...base, evaluada: false }

  const { entradaEjecucion, respuestaEjecucion } = adaptarParaEjecucionIntegral5({ entrada, respuesta })
  const proyectada = proyectarAIntegral3(respuestaEjecucion)
  const verificacion = verificarInterpretacionLaboratorioIa({ entrada: structuredClone(entradaEjecucion), respuesta: structuredClone(proyectada) })
  const matematica = ejecutarDerivacionesLaboratorioIa({ entrada: entradaEjecucion, respuesta: proyectada })
  const ejecuciones = [...matematica.renglones.flatMap(({ derivaciones }) => derivaciones), ...matematica.pie.derivaciones]
  const extraido = extraerCatalogoDerivaciones(proyectada)
  if (!extraido.valido) return { ...base, evaluada: false, catalogo: { errores: extraido.errores } }
  const { catalogo } = extraido

  const preparado = prepararCondicionesJs({ catalogo, respuesta: respuestaEjecucion })
  const casos = clasificarSeleccion({ preparado, catalogo, entrada: entradaEjecucion, respuestaOriginal: proyectada })
  const correctas = casos.filter(({ clasificacion }) => clasificacion === 'SELECCION_CORRECTA')
  const convertidosAplicados = convertirAplicados({ casos, entrada: entradaEjecucion })

  return {
    ...base,
    evaluada: true,
    interpretacion: { estado: respuesta.estado, renglones: respuesta.renglones.length },
    conciliacion: conNombresIntegral5({
      estado: verificacion.estado,
      resumen: verificacion.resumen,
      global: verificacion.global.map(({ codigo, resultado, detalle, esperado, informado, diferencia }) => ({ codigo, resultado, detalle, esperado, informado, diferencia })),
    }),
    matematica: conNombresIntegral5({
      resumen: matematica.resumen,
      noExactas: ejecuciones.filter(({ estado }) => ['DIFERENCIA', 'NO_REPRODUCIBLE'].includes(estado))
        .map(({ clave, estado, valorDeclarado, valorReconstruido, errores }) => ({ clave, estado, valorDeclarado, valorReconstruido, error: errores?.[0]?.mensaje ?? null })),
    }),
    catalogo: { total: catalogo.total, huella: catalogo.huella, porTipo: contar(catalogo.derivaciones.map(({ derivacion }) => derivacion), 'tipo') },
    // Cada derivación del catálogo, para los criterios (nivel de reutilización por derivación).
    derivaciones: conNombresIntegral5(catalogo.derivaciones.map(({ id, destino, objetivo, derivacion }) => ({ id, destino, numeroLinea: objetivo.numeroLinea ?? null, claveConcepto: objetivo.claveConcepto ?? null, tipo: derivacion.tipo, reutilizacion: derivacion.reutilizacion }))),
    condiciones: conNombresIntegral5({
      declaradas: preparado.declaradas.length,
      ejecutables: preparado.validacion.condiciones.size,
      sinCondicion: preparado.abstenciones,
      rechazadas: preparado.validacion.rechazadas,
      evaluaciones: contar(preparado.registro, 'estado'),
      errores: preparado.registro.filter(({ estado }) => estado === 'ERROR')
        .map(({ objetivo, derivacionId, error }) => ({ renglon: objetivo.numeroLinea ?? 'PIE', derivacionId, error })),
      detalle: preparado.declaradas.map(({ id, narrativas, condicionJs, datosCondicion, explicacion }) => ({
        derivacionId: id,
        narrativas: narrativas.map(({ tipo, descripcion }) => `${tipo}: ${descripcion}`),
        condicionJs,
        datos: datosCondicion.map(({ identificador, origen, tipo }) => `${identificador}:${origen}:${tipo}`),
        explicacion,
      })),
    }),
    // Selección: una sola fórmula (APLICADA), ninguna (PENDIENTE) o varias distintas a la vez (CONTRADICCION).
    seleccion: {
      evaluados: casos.length,
      conDerivacionOriginal: casos.filter(({ historica }) => historica != null).length,
      ...Object.fromEntries(['SELECCION_CORRECTA', 'SELECCION_INCORRECTA', 'CONTRADICCION', 'PENDIENTE', 'APLICACION_INDEBIDA', 'SIN_APLICACION_CORRECTA']
        .map((clasificacion) => [clasificacion, casos.filter((caso) => caso.clasificacion === clasificacion).length])),
      valoresReproducidos: correctas.filter(({ valorReproducido }) => valorReproducido).length,
    },
    casos: conNombresIntegral5(casos),
    presentacion: diagnosticarPresentacion({ entrada, respuesta }),
    conversionSes: {
      regla: 'cantidadSes = cantidadFisica / packVentaEfectivo; costoSes = costoUnitarioFisico × packVentaEfectivo; PackVenta null = 1',
      aplicados: convertidosAplicados,
      declarados: convertirRenglonesASes({ entrada: entradaEjecucion, respuesta: { renglones: respuesta.renglones } }),
      conciliacion: conciliarEnSes({ convertidos: convertidosAplicados, respuesta }),
    },
    entradasIntactas: antes === jsonCanonico({ entrada: entrada ?? null, respuesta: respuesta ?? null }),
  }
}

export const informeIntegral5 = (evaluacion, { respuesta = null } = {}) => {
  const comun = informeIntegral4(evaluacion, { respuesta }).replaceAll('INTEGRAL_4', 'INTEGRAL_5')
  if (!evaluacion.evaluada) return comun
  const { presentacion, conversionSes } = evaluacion
  const noConvertidos = conversionSes.aplicados.filter(({ cantidadSes, precioCostoUnitarioSes }) => cantidadSes.estado !== 'CONVERTIDO' || precioCostoUnitarioSes.estado !== 'CONVERTIDO')
  const conciliacion = conversionSes.conciliacion
  return [
    comun,
    '## Presentación confirmada (INTEGRAL_5)',
    '',
    `- Derivaciones que usan la presentación confirmada: ${presentacion.derivacionesQueUsanLaPresentacion} · condiciones que la leen: ${presentacion.condicionesQueLeenLaPresentacion}`,
    `- Por componente: ${Object.entries(presentacion.porComponente).map(([componente, n]) => `${componente} ${n}`).join(' · ') || 'ninguno'}`,
    `- Renglones PACK cuya cantidad física lee la presentación: ${presentacion.renglonesPack.cantidadFisicaUsaLaPresentacion.length} de ${presentacion.renglonesPack.total}`,
    `- Presentación escrita como constante (diagnóstico): ${presentacion.presentacionComoConstante.length === 0 ? 'ninguna' : presentacion.presentacionComoConstante.map(({ renglon, componente, identificador, valor }) => `R${renglon} ${componente} ${identificador}=${valor}`).join(', ')}`,
    '',
    '## Conversión a magnitudes SES (la hace SES)',
    '',
    `- Regla: ${conversionSes.regla}`,
    `- Renglones convertidos con los valores aplicados: ${conversionSes.aplicados.length - noConvertidos.length} de ${conversionSes.aplicados.length}; PackVenta null tratado como 1 (regla de SES) en ${conversionSes.aplicados.filter(({ packVentaNullComoUno }) => packVentaNullComoUno).length}`,
    ...noConvertidos.map(({ numeroLinea, cantidadSes, precioCostoUnitarioSes }) => `  - R${numeroLinea} sin convertir: cantidad ${cantidadSes.motivo ?? cantidadSes.estado}, costo ${precioCostoUnitarioSes.motivo ?? precioCostoUnitarioSes.estado}`),
    `- Conciliación neto = cantidadSes × costo SES: ${Object.entries(contar(conciliacion, 'resultado')).map(([resultado, n]) => `${resultado} ${n}`).join(' · ')}`,
    ...conciliacion.filter(({ resultado }) => resultado === 'DIFERENCIA').map(({ numeroLinea, netoSes, netoInformado, diferencia }) => `  - R${numeroLinea}: neto SES ${netoSes} · informado ${netoInformado} · diferencia ${diferencia}`),
    '',
  ].join('\n')
}
