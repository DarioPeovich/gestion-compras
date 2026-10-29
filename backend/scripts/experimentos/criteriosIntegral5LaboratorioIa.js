import { jsonCanonico, sha256 } from './catalogoDerivacionesIntegral3.js'

// Laboratorio IA — criterios de éxito de INTEGRAL_5, CONGELADOS el 29/10/2026 antes de consultar a la IA. No se modifican a
// la vista de resultados: cualquier cambio altera HUELLA_CRITERIOS_INTEGRAL_5 y una prueba lo detecta. Los criterios se
// aplican a una evaluación (evaluarRespuestaIntegral5) y sólo informan hechos y un veredicto; no corrigen nada.
//
// Cuatro cosas distintas que no se confunden:
//  N1 fórmula matemáticamente correcta: el ejecutor de SES reproduce EXACTAMENTE el valor que la IA declaró. Mide la coherencia
//     entre fórmula, operandos y valor; no que el valor sea verdad documental (eso lo mide el indicador I8).
//  N2 condición ejecutable: la condición JavaScript existe, pasa la validación estática y se evalúa sin error en cada renglón.
//  N3 condición que selecciona correctamente: en su propio renglón SES la elige a ella y sólo a ella (selección correcta).
//  N4 regla potencialmente reutilizable: cumple N1, N2 y N3, no escribe una presentación confirmada como número fijo y la IA
//     no la declaró de uso exclusivo de este documento. Es una hipótesis: NUNCA se considera demostrada la reutilización
//     futura porque una fórmula funcione sobre la factura original; hace falta una factura independiente del mismo formato.

const congelar = (valor) => {
  if (valor != null && typeof valor === 'object') Object.values(valor).forEach(congelar)
  return Object.freeze(valor)
}

export const VERSION_CRITERIOS_INTEGRAL_5 = 'LABORATORIO_IA_CRITERIOS_INTEGRAL_5_1'

// Línea de base de INTEGRAL_4 (evaluacion-integral-4-1.json, misma factura). El contrato de salida cambió: ver `comparable`.
export const LINEA_BASE_INTEGRAL_4 = congelar({
  evaluacion: 'evaluacion-integral-4-1.json',
  derivaciones: 110,
  matematica: { exactas: 110, evaluadas: 110 },
  condiciones: { declaradas: 110, ejecutables: 99, sinCondicion: 11, rechazadas: 0, errores: 0 },
  seleccion: { conDerivacionOriginal: 110, correctas: 54, incorrectas: 0, contradicciones: 10, pendientes: 46, aplicacionesIndebidas: 0 },
  conciliacionDocumental: { estado: 'CON_DISCREPANCIAS', ok: 74, redondeo: 14, discrepancias: 13, noVerificables: 22 },
})

export const CRITERIOS_INTEGRAL_5 = congelar({
  version: VERSION_CRITERIOS_INTEGRAL_5,
  congeladoEn: '2026-10-29',
  niveles: [
    { id: 'N1', nombre: 'Fórmula matemáticamente correcta', definicion: 'El ejecutor de SES reproduce exactamente el valor declarado por la IA (no por redondeo ni por precisión intermedia).' },
    { id: 'N2', nombre: 'Condición ejecutable', definicion: 'La condición JavaScript existe, es válida y se evalúa sin error.' },
    { id: 'N3', nombre: 'Condición que selecciona correctamente', definicion: 'En su propio renglón SES la selecciona a ella y no a otra fórmula.' },
    { id: 'N4', nombre: 'Regla potencialmente reutilizable', definicion: 'Cumple N1, N2 y N3, no escribe una presentación confirmada como constante y la IA no la declaró SOLO_DOCUMENTO_ACTUAL. Es una hipótesis; la reutilización futura no queda demostrada por esta factura.' },
  ],
  indicadores: [
    { id: 'I1', nombre: 'Exactitud matemática de las fórmulas', universo: 'derivaciones VALOR_DOCUMENTAL y FORMULA (las NO_DETERMINADA se informan aparte)', objetivo: '100 % exactas', obligatorio: true, comparable: 'CON_RESERVAS', reserva: 'Mide coherencia fórmula–valor; el universo y los componentes (cantidadFisica y costoUnitarioFisico en lugar de cantidadSes y precioCostoUnitarioSes) cambian respecto de INTEGRAL_4.' },
    { id: 'I2', nombre: 'Condiciones JavaScript ejecutables', universo: 'derivaciones VALOR_DOCUMENTAL y FORMULA', objetivo: '100 % ejecutables: ninguna sin condición (null), ninguna rechazada, ninguna con error', obligatorio: true, comparable: 'DIRECTA', reserva: null },
    { id: 'I3', nombre: 'Selección correcta de la fórmula aplicable', universo: 'destinos con derivación original en su renglón', objetivo: '100 % SELECCION_CORRECTA, 0 SELECCION_INCORRECTA y 0 APLICACION_INDEBIDA', obligatorio: true, comparable: 'DIRECTA', reserva: 'El universo de destinos puede diferir; se compara la proporción.' },
    { id: 'I4', nombre: 'Contradicciones (varias fórmulas distintas aplicables a la vez)', universo: 'destinos evaluados', objetivo: '0', obligatorio: true, comparable: 'DIRECTA', reserva: null },
    { id: 'I5', nombre: 'Casos sin fórmula aplicable (pendientes)', universo: 'destinos evaluados', objetivo: '0', obligatorio: true, comparable: 'DIRECTA', reserva: null },
    { id: 'I6', nombre: 'Presentación confirmada como variable', universo: 'operandos CONSTANTE de las derivaciones de los renglones', objetivo: 'ninguna constante igual a una presentación confirmada (unidadesPorPackConfirmadas) de cualquier renglón del documento', obligatorio: true, comparable: 'NO_COMPARABLE', reserva: 'INTEGRAL_4 no recibía la presentación. Se informan además, sin objetivo, las derivaciones que leen PRESENTACION_CONFIRMADA y los renglones PACK cuya cantidad física la lee.' },
    { id: 'I7', nombre: 'Conversión de cantidad y costo físicos a magnitudes SES', universo: 'todos los renglones del documento', objetivo: 'cantidadSes y costoSes CONVERTIDOS en todos y cantidadSes × costoSes reproduce el neto informado (a un centavo) en todos', obligatorio: true, comparable: 'NO_COMPARABLE', reserva: 'Responsabilidad nueva de SES. Con PackVenta efectivo 1 en todos los renglones, cantidad y costo físicos coinciden numéricamente con los SES de INTEGRAL_4.' },
    { id: 'I8', nombre: 'Conciliación económica y fiscal (verificador documental)', universo: 'comprobaciones del verificador del laboratorio', objetivo: 'sin objetivo congelado: se informa el estado y los conteos frente a la línea de base', obligatorio: false, comparable: 'DIRECTA', reserva: 'Mismo verificador que INTEGRAL_4; la línea de base es la de esa evaluación.' },
  ],
  reglas: [
    'El veredicto es CUMPLE_TODOS_LOS_OBJETIVOS sólo si los siete indicadores obligatorios (I1 a I7) cumplen; I8 se informa sin veredicto.',
    'Un resultado sobre la factura original no demuestra reutilización: reutilizacionDemostrada es siempre falso en esta evaluación.',
    'Los criterios no se ajustan a la vista de la respuesta de la IA ni se relajan para favorecer un resultado.',
  ],
})
export const HUELLA_CRITERIOS_INTEGRAL_5 = sha256(jsonCanonico({ criterios: CRITERIOS_INTEGRAL_5, lineaBase: LINEA_BASE_INTEGRAL_4 }))

const proporcion = (parte, total) => ({ parte, total, porcentaje: total === 0 ? null : Math.round((parte / total) * 10000) / 100 })
const indicador = (id, datos) => ({ ...CRITERIOS_INTEGRAL_5.indicadores.find((item) => item.id === id), ...datos })

export const aplicarCriteriosIntegral5 = ({ evaluacion }) => {
  if (!evaluacion?.evaluada) return { version: VERSION_CRITERIOS_INTEGRAL_5, huella: HUELLA_CRITERIOS_INTEGRAL_5, aplicados: false, motivo: 'la respuesta no se pudo evaluar', veredicto: 'NO_EVALUABLE' }
  const { matematica, condiciones, seleccion, presentacion, conversionSes, conciliacion, casos } = evaluacion
  const derivaciones = evaluacion.derivaciones ?? []
  const evaluables = derivaciones.filter(({ tipo }) => tipo !== 'NO_DETERMINADA')
  const noDeterminadas = derivaciones.filter(({ tipo }) => tipo === 'NO_DETERMINADA').map(({ id }) => id)

  // I1: el ejecutor reproduce el valor declarado.
  const exactas = matematica.resumen.exactas ?? 0
  const evaluadas = matematica.resumen.evaluadas ?? 0
  const i1 = indicador('I1', { observado: { ...proporcion(exactas, evaluadas), noDeterminadas, noExactas: matematica.noExactas.map(({ clave, estado }) => `${clave}: ${estado}`) }, cumple: evaluadas > 0 && exactas === evaluadas })

  // I2: condición presente, aceptada y sin errores de ejecución.
  const rechazadas = new Set(condiciones.rechazadas.map(({ derivacionId }) => derivacionId))
  const conError = new Set(condiciones.errores.map(({ derivacionId }) => derivacionId))
  const detalle = new Map(condiciones.detalle.map((item) => [item.derivacionId, item]))
  const ejecutable = (id) => detalle.get(id)?.condicionJs != null && !rechazadas.has(id) && !conError.has(id)
  const noEjecutables = evaluables.filter(({ id }) => !ejecutable(id)).map(({ id }) => id)
  const i2 = indicador('I2', { observado: { ...proporcion(evaluables.length - noEjecutables.length, evaluables.length), noEjecutables }, cumple: evaluables.length > 0 && noEjecutables.length === 0 })

  // I3 a I5: selección.
  const i3 = indicador('I3', {
    observado: { ...proporcion(seleccion.SELECCION_CORRECTA, seleccion.conDerivacionOriginal), incorrectas: seleccion.SELECCION_INCORRECTA, aplicacionesIndebidas: seleccion.APLICACION_INDEBIDA },
    cumple: seleccion.conDerivacionOriginal > 0 && seleccion.SELECCION_CORRECTA === seleccion.conDerivacionOriginal && seleccion.SELECCION_INCORRECTA === 0 && seleccion.APLICACION_INDEBIDA === 0,
  })
  const i4 = indicador('I4', { observado: { contradicciones: seleccion.CONTRADICCION, casos: casos.filter(({ clasificacion }) => clasificacion === 'CONTRADICCION').map(({ ambito, destino }) => `${ambito} ${destino}`) }, cumple: seleccion.CONTRADICCION === 0 })
  const i5 = indicador('I5', { observado: { pendientes: seleccion.PENDIENTE, casos: casos.filter(({ clasificacion }) => clasificacion === 'PENDIENTE').map(({ ambito, destino }) => `${ambito} ${destino}`) }, cumple: seleccion.PENDIENTE === 0 })

  // I6: la presentación no es una constante.
  const i6 = indicador('I6', {
    observado: {
      constantes: presentacion.presentacionComoConstante,
      derivacionesQueLeenLaPresentacion: presentacion.derivacionesQueUsanLaPresentacion,
      renglonesPackConCantidadFisicaQueLaLee: `${presentacion.renglonesPack.cantidadFisicaUsaLaPresentacion.length} de ${presentacion.renglonesPack.total}`,
    },
    cumple: presentacion.presentacionComoConstante.length === 0,
  })

  // I7: conversión a magnitudes SES y conciliación del neto en esas magnitudes.
  const sinConvertir = conversionSes.aplicados.filter(({ cantidadSes, precioCostoUnitarioSes }) => cantidadSes.estado !== 'CONVERTIDO' || precioCostoUnitarioSes.estado !== 'CONVERTIDO').map(({ numeroLinea }) => numeroLinea)
  const sinConciliar = conversionSes.conciliacion.filter(({ resultado }) => resultado !== 'CONCILIA').map(({ numeroLinea, resultado }) => `R${numeroLinea}: ${resultado}`)
  const i7 = indicador('I7', {
    observado: { renglones: conversionSes.aplicados.length, sinConvertir, sinConciliar, packVentaNullComoUno: conversionSes.aplicados.filter(({ packVentaNullComoUno }) => packVentaNullComoUno).length },
    cumple: conversionSes.aplicados.length > 0 && sinConvertir.length === 0 && sinConciliar.length === 0,
  })

  // I8: informativo.
  const i8 = indicador('I8', { observado: { estado: conciliacion.estado, ...conciliacion.resumen, lineaBase: LINEA_BASE_INTEGRAL_4.conciliacionDocumental }, cumple: null })

  // Niveles N1 a N4 por derivación (los cuatro conceptos no se confunden).
  const noExactas = new Set(matematica.noExactas.map(({ clave }) => clave))
  const constantes = new Set(presentacion.presentacionComoConstante.map(({ renglon, componente }) => `R${renglon}.${componente}`))
  const claveEjecutor = ({ id, numeroLinea, destino }) => (numeroLinea == null ? `pie: ${id.replace(/^PIE\./, '')}` : `renglón ${numeroLinea}: ${destino.replace(/^descuento\.(\d+)$/, 'descuento $1')}`)
  const porDerivacion = evaluables.map((derivacion) => {
    const n1 = !noExactas.has(claveEjecutor(derivacion))
    const n2 = ejecutable(derivacion.id)
    const n3 = casos.some(({ historica, clasificacion }) => historica === derivacion.id && clasificacion === 'SELECCION_CORRECTA')
    const sinConstante = !constantes.has(`R${derivacion.numeroLinea}.${derivacion.destino}`)
    const n4 = n1 && n2 && n3 && sinConstante && derivacion.reutilizacion !== 'SOLO_DOCUMENTO_ACTUAL'
    return { id: derivacion.id, destino: derivacion.destino, N1: n1, N2: n2, N3: n3, N4: n4 }
  })
  const centrales = porDerivacion.filter(({ destino }) => ['cantidadFisica', 'costoUnitarioFisico'].includes(destino))
  const contarNivel = (lista, nivel) => proporcion(lista.filter((item) => item[nivel]).length, lista.length)
  const niveles = Object.fromEntries(['N1', 'N2', 'N3', 'N4'].map((nivel) => [nivel, { todas: contarNivel(porDerivacion, nivel), cantidadFisicaYCostoUnitarioFisico: contarNivel(centrales, nivel) }]))

  const indicadores = [i1, i2, i3, i4, i5, i6, i7, i8]
  const incumplidos = indicadores.filter(({ obligatorio, cumple }) => obligatorio && cumple !== true).map(({ id }) => id)
  return {
    version: VERSION_CRITERIOS_INTEGRAL_5,
    huella: HUELLA_CRITERIOS_INTEGRAL_5,
    aplicados: true,
    indicadores,
    niveles,
    porDerivacion,
    veredicto: incumplidos.length === 0 ? 'CUMPLE_TODOS_LOS_OBJETIVOS' : 'NO_CUMPLE_TODOS_LOS_OBJETIVOS',
    incumplidos,
    reutilizacion: {
      demostrada: false,
      potenciales: niveles.N4.todas.parte,
      motivo: 'Una fórmula que funciona sobre la factura original no demuestra reutilización: hace falta evaluarla sobre una factura independiente del mismo formato.',
    },
  }
}

export const informeCriteriosIntegral5 = (resultado) => {
  if (!resultado.aplicados) return `## Criterios de éxito (congelados)\n\n- No se aplicaron: ${resultado.motivo}.\n`
  const texto = (valor) => (typeof valor === 'object' ? JSON.stringify(valor) : String(valor))
  return [
    '## Criterios de éxito de INTEGRAL_5 (congelados antes de consultar)',
    '',
    `- Versión: ${resultado.version} · huella: \`${resultado.huella}\``,
    `- **Veredicto: ${resultado.veredicto}**${resultado.incumplidos.length === 0 ? '' : ` (no cumplen: ${resultado.incumplidos.join(', ')})`}`,
    '',
    '| Indicador | Objetivo | Cumple | Comparable con INTEGRAL_4 |',
    '|---|---|---|---|',
    ...resultado.indicadores.map(({ id, nombre, objetivo, cumple, comparable }) => `| ${id} ${nombre} | ${objetivo} | ${cumple == null ? 'informativo' : cumple ? 'sí' : 'NO'} | ${comparable} |`),
    '',
    ...resultado.indicadores.map(({ id, observado, reserva }) => `- ${id}: ${texto(observado)}${reserva ? ` (${reserva})` : ''}`),
    '',
    '### Niveles (no se confunden)',
    '',
    ...['N1', 'N2', 'N3', 'N4'].map((nivel) => {
      const { todas, cantidadFisicaYCostoUnitarioFisico: centrales } = resultado.niveles[nivel]
      const definicion = CRITERIOS_INTEGRAL_5.niveles.find(({ id }) => id === nivel)
      return `- ${nivel} ${definicion.nombre}: ${todas.parte}/${todas.total} derivaciones · cantidadFisica y costoUnitarioFisico ${centrales.parte}/${centrales.total}`
    }),
    `- Reutilización demostrada: **no**. ${resultado.reutilizacion.motivo}`,
    '',
    '### Línea de base de INTEGRAL_4 (evaluacion-integral-4-1.json)',
    '',
    `- ${texto(LINEA_BASE_INTEGRAL_4.seleccion)} · condiciones ${texto(LINEA_BASE_INTEGRAL_4.condiciones)} · matemática ${texto(LINEA_BASE_INTEGRAL_4.matematica)}`,
    '',
  ].join('\n')
}
