import { ESTADOS_PIE_V2_REVIEW, FUENTES_DECISION_PIE_V2, decisionQuitadaPieV2, decisionesQuitadasPendientesPieV2 } from './pieV2ReviewState.js'

// Vista PURA del pie v2 en Review (P7C-1): traduce la preparación pública y el estado de pieV2ReviewState
// a filas compactas, textos operativos y opciones de decisión. No decide nada del dominio ni de la
// confirmación (eso es de pieV2ReviewState y del backend): sólo presenta y arma decisiones del contrato.

const JURISDICCIONES = Object.freeze([
  ['AR-B', 'Buenos Aires'], ['AR-C', 'Ciudad de Buenos Aires'], ['AR-K', 'Catamarca'], ['AR-H', 'Chaco'], ['AR-U', 'Chubut'],
  ['AR-X', 'Córdoba'], ['AR-W', 'Corrientes'], ['AR-E', 'Entre Ríos'], ['AR-P', 'Formosa'], ['AR-Y', 'Jujuy'],
  ['AR-L', 'La Pampa'], ['AR-F', 'La Rioja'], ['AR-M', 'Mendoza'], ['AR-N', 'Misiones'], ['AR-Q', 'Neuquén'],
  ['AR-R', 'Río Negro'], ['AR-A', 'Salta'], ['AR-J', 'San Juan'], ['AR-D', 'San Luis'], ['AR-Z', 'Santa Cruz'],
  ['AR-S', 'Santa Fe'], ['AR-G', 'Santiago del Estero'], ['AR-V', 'Tierra del Fuego'], ['AR-T', 'Tucumán'],
])
export const JURISDICCIONES_PIE_V2 = JURISDICCIONES.map(([codigo, nombre]) => ({ codigo, nombre }))
const NOMBRE_JURISDICCION = new Map(JURISDICCIONES)

const FALLA_IA_GENERICA = Object.freeze({
  mensaje: 'No se pudo completar el análisis automático. Podés resolver manualmente lo marcado.',
  reintentable: true,
})
const FALLAS_IA_PIE_V2 = Object.freeze({
  IA_SALDO_AGOTADO: Object.freeze({
    mensaje: 'El saldo del servicio de IA está agotado. Recargalo o avisá al administrador. Mientras tanto, podés resolver manualmente lo marcado.',
    reintentable: false,
  }),
})

// Presentación segura de una falla de IA: sólo interpreta códigos públicos conocidos. Nunca muestra
// el texto recibido del servidor ni detalles del proveedor. Un código nuevo conserva la salida genérica.
export const presentarFallaIAPieV2 = (ia) => {
  if (ia?.estado !== 'FALLIDA') return null
  return FALLAS_IA_PIE_V2[ia.codigo] ?? FALLA_IA_GENERICA
}

const MOTIVOS_NO_APLICABLE_PIE_V2 = Object.freeze({
  VERIFICACION_DOCUMENTAL_NO_CONFIRMADA: 'Confirmá primero la verificación documental.',
  SIN_OBSERVACIONES_PIE: 'El documento no contiene importes observados en el pie.',
  COLUMNAS_NO_CONFIRMADAS: 'Confirmá primero la interpretación de las columnas del detalle.',
  COLUMNA_CON_DOS_TRIBUTOS: 'Una misma columna del detalle quedó asignada a dos tributos. Elegí un único tributo para cada columna.',
  REGLA_TRIBUTO_COLUMNA_AMBIGUA: 'Una regla tributaria no identifica una única columna del detalle.',
  REGLA_TRIBUTO_SOBRE_COLUMNA_NO_TRIBUTARIA: 'Una regla tributaria referencia una columna que no está confirmada como tributo.',
  ARTICULO_NO_RESUELTO: 'Falta confirmar el artículo del renglón.',
  CANTIDAD_SES_NO_CONFIRMADA: 'Falta confirmar la cantidad SES del renglón.',
  ECONOMIA_LINEA_NO_CONFIRMADA: 'Falta confirmar el precio de costo del renglón.',
  ALICUOTA_IVA_NO_DISPONIBLE: 'El artículo no tiene una alícuota de IVA válida.',
  ECONOMIA_CONCEPTO_NO_DISPONIBLE: 'Falta confirmar la economía del concepto.',
  IVA_CONCEPTO_SIN_ALICUOTA: 'Falta confirmar la alícuota de IVA del concepto.',
  NATURALEZA_NETO_NO_DETERMINABLE: 'Falta indicar si el neto con IVA 0 es exento o no gravado.',
  NATURALEZA_NETO_INVALIDA: 'La clasificación del neto con IVA 0 ya no es válida.',
  NATURALEZA_NETO_SOBRE_RENGLON_GRAVADO: 'Un renglón gravado conserva una clasificación de neto incompatible.',
  SIN_RENGLONES_ECONOMICOS: 'El documento no contiene renglones con economía confirmable.',
  DIVERGENCIA_CON_CONCILIACION: 'Los importes calculados no coinciden con la conciliación económica.',
  DETALLE_DUPLICADO: 'El detalle contiene renglones o celdas duplicados.',
  ENTRADA_INVALIDA: 'Los datos confirmados no forman una interpretación válida.',
  SIN_OBSERVACIONES: 'No hay importes del pie para interpretar.',
  ID_OBSERVACION_COLISION: 'Dos importes del pie no pueden distinguirse entre sí.',
})

// Traduce el motivo público cerrado de P2 a una acción comprensible. Que P2 no sea construible no es
// una falla de IA: la llamada no se realiza hasta que los insumos anteriores sean coherentes.
export const presentarMotivosNoAplicablePieV2 = (preparacion) => {
  if (preparacion?.estado !== 'NO_APLICABLE') return []
  const motivos = Array.isArray(preparacion.motivosNoAplicable)
    ? preparacion.motivosNoAplicable : []
  const vistos = new Set()
  return motivos.map(({ codigo, numeroLinea }) => {
    const base = MOTIVOS_NO_APLICABLE_PIE_V2[codigo]
      ?? 'Los datos confirmados en los pasos anteriores no permiten interpretar el pie.'
    const mensaje = Number.isSafeInteger(numeroLinea) && numeroLinea > 0
      ? `${base} Revisá el renglón ${numeroLinea}.` : base
    return { mensaje, revisarDetalle: [
      'COLUMNAS_NO_CONFIRMADAS', 'COLUMNA_CON_DOS_TRIBUTOS',
      'REGLA_TRIBUTO_COLUMNA_AMBIGUA', 'REGLA_TRIBUTO_SOBRE_COLUMNA_NO_TRIBUTARIA',
    ].includes(codigo) }
  }).filter(({ mensaje }) => !vistos.has(mensaje) && vistos.add(mensaje))
}

const base = (campos) => ({ rol: 'COMPONENTE', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null, ...campos })
const tributo = (clase, impuesto = null, jurisdiccion = null) => base({ concepto: 'TRIBUTO', identidadTributaria: { clase, impuesto, jurisdiccion } })
const iva = (alicuota) => base({ concepto: 'IVA', alicuotaIva: alicuota })

// Opciones que el operador puede elegir para una observación. `requiereJurisdiccion` pide la provincia;
// `requiereTotal` necesita otra observación decidida como total del comprobante.
export const OPCIONES_INTERPRETACION_PIE_V2 = Object.freeze([
  { clave: 'NETO_GRAVADO', etiqueta: 'Neto gravado', decision: () => base({ concepto: 'NETO_GRAVADO' }) },
  { clave: 'NETO_NO_GRAVADO', etiqueta: 'Neto no gravado', decision: () => base({ concepto: 'NETO_NO_GRAVADO' }) },
  { clave: 'EXENTO', etiqueta: 'Exento', decision: () => base({ concepto: 'EXENTO' }) },
  { clave: 'IVA_21', etiqueta: 'IVA 21 %', decision: () => iva('21.000000') },
  { clave: 'IVA_10_5', etiqueta: 'IVA 10,5 %', decision: () => iva('10.500000') },
  { clave: 'IVA_27', etiqueta: 'IVA 27 %', decision: () => iva('27.000000') },
  { clave: 'IVA_5', etiqueta: 'IVA 5 %', decision: () => iva('5.000000') },
  { clave: 'IVA_2_5', etiqueta: 'IVA 2,5 %', decision: () => iva('2.500000') },
  { clave: 'PERCEPCION_IVA', etiqueta: 'Percepción de IVA', decision: () => tributo('PERCEPCION', 'IVA') },
  { clave: 'PERCEPCION_IIBB', etiqueta: 'Percepción de Ingresos Brutos', requiereJurisdiccion: true, decision: ({ jurisdiccion }) => tributo('PERCEPCION', 'IIBB', jurisdiccion) },
  { clave: 'PERCEPCION_GANANCIAS', etiqueta: 'Percepción de Ganancias', decision: () => tributo('PERCEPCION', 'GANANCIAS') },
  { clave: 'PERCEPCION_OTRO', etiqueta: 'Percepción de otro impuesto', decision: () => tributo('PERCEPCION', 'OTRO') },
  { clave: 'IMPUESTO_INTERNO', etiqueta: 'Impuestos internos', decision: () => tributo('IMPUESTO_INTERNO') },
  { clave: 'ICL', etiqueta: 'ICL — Impuesto a los combustibles', decision: () => tributo('ICL') },
  { clave: 'IDC', etiqueta: 'IDC — Impuesto al dióxido de carbono', decision: () => tributo('IDC') },
  { clave: 'TASA', etiqueta: 'Tasa', decision: () => tributo('TASA') },
  { clave: 'OTRO_TRIBUTO', etiqueta: 'Otro tributo', decision: () => tributo('OTRO') },
  { clave: 'TOTAL', etiqueta: 'Total del comprobante', decision: () => base({ rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE' }) },
  {
    clave: 'REPITE_TOTAL', etiqueta: 'Repite el total del comprobante', requiereTotal: true,
    decision: ({ objetivoTotal }) => base({ rol: 'CONTROL', concepto: 'TOTAL_COMPROBANTE', operacion: { tipo: 'IGUAL_A_OBSERVACION', objetivo: objetivoTotal, sumandos: [], columnas: [] } }),
  },
  { clave: 'INFORMATIVO', etiqueta: 'Informativo (no se registra)', decision: () => base({ rol: 'INFORMATIVO' }) },
])
const OPCION_POR_CLAVE = new Map(OPCIONES_INTERPRETACION_PIE_V2.map((opcion) => [opcion.clave, opcion]))

// Decisión del contrato para una opción elegida (null si le falta un dato requerido).
export const decisionDesdeOpcionPieV2 = (clave, { jurisdiccion = null, objetivoTotal = null } = {}) => {
  const opcion = OPCION_POR_CLAVE.get(clave)
  if (opcion == null) return null
  if (opcion.requiereJurisdiccion && !NOMBRE_JURISDICCION.has(jurisdiccion)) return null
  if (opcion.requiereTotal && typeof objetivoTotal !== 'string') return null
  return opcion.decision({ jurisdiccion, objetivoTotal })
}

// Opción que representa una decisión (o null si no tiene una opción simple equivalente).
export const opcionDeDecisionPieV2 = (decision) => {
  if (decision == null) return null
  const identidad = decision.identidadTributaria
  if (decision.rol === 'COMPONENTE' && decision.concepto === 'TRIBUTO' && identidad != null) {
    if (identidad.clase === 'PERCEPCION' && identidad.impuesto === 'IIBB') return { clave: 'PERCEPCION_IIBB', jurisdiccion: identidad.jurisdiccion }
    if (identidad.clase === 'PERCEPCION' && identidad.impuesto === 'IVA') return { clave: 'PERCEPCION_IVA' }
    if (identidad.clase === 'PERCEPCION' && identidad.impuesto === 'GANANCIAS') return { clave: 'PERCEPCION_GANANCIAS' }
    if (identidad.clase === 'PERCEPCION' && identidad.impuesto === 'OTRO') return { clave: 'PERCEPCION_OTRO' }
    if (identidad.clase === 'IMPUESTO_INTERNO') return { clave: 'IMPUESTO_INTERNO' }
    if (identidad.clase === 'ICL') return { clave: 'ICL' }
    if (identidad.clase === 'IDC') return { clave: 'IDC' }
    if (identidad.clase === 'TASA') return { clave: 'TASA' }
    if (identidad.clase === 'OTRO') return { clave: 'OTRO_TRIBUTO' }
    return null
  }
  if (decision.rol === 'COMPONENTE' && decision.concepto === 'IVA') {
    const opcion = OPCIONES_INTERPRETACION_PIE_V2.find(({ clave }) => clave.startsWith('IVA_') && OPCION_POR_CLAVE.get(clave).decision({}).alicuotaIva === decision.alicuotaIva)
    return opcion == null ? null : { clave: opcion.clave }
  }
  if (decision.rol === 'COMPONENTE' && ['NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO'].includes(decision.concepto) && decision.incluye.length === 0) return { clave: decision.concepto }
  if (decision.rol === 'TOTAL') return { clave: 'TOTAL' }
  if (decision.rol === 'CONTROL' && decision.operacion?.tipo === 'IGUAL_A_OBSERVACION' && decision.concepto === 'TOTAL_COMPROBANTE') return { clave: 'REPITE_TOTAL' }
  if (decision.rol === 'INFORMATIVO') return { clave: 'INFORMATIVO' }
  return null
}

const CONCEPTOS = Object.freeze({
  NETO_GRAVADO: 'Neto gravado', NETO_NO_GRAVADO: 'Neto no gravado', EXENTO: 'Exento', IVA: 'IVA', TRIBUTO: 'Tributo',
  SUBTOTAL: 'Subtotal', TOTAL_COMPROBANTE: 'Total del comprobante',
})
const IMPUESTOS = Object.freeze({ IVA: 'IVA', IIBB: 'Ingresos Brutos', GANANCIAS: 'Ganancias', OTRO: 'otro impuesto' })
const alicuotaVisible = (alicuota) => `${Number(alicuota).toLocaleString('es-AR', { maximumFractionDigits: 6 })} %`

// Texto breve de una decisión para el operador (sin códigos técnicos).
export const describirDecisionPieV2 = (decision) => {
  if (decision == null) return 'Sin interpretar'
  const { rol, concepto, alicuotaIva, identidadTributaria: identidad } = decision
  if (rol === 'PENDIENTE') return 'Pendiente'
  if (rol === 'INFORMATIVO') return 'Informativo (no se registra)'
  if (rol === 'TOTAL') return 'Total del comprobante'
  if (rol === 'CONTROL') return `Control de ${(CONCEPTOS[concepto] ?? 'importes').toLowerCase()} (no se suma)`
  if (concepto === 'IVA') return alicuotaIva == null ? 'IVA' : `IVA ${alicuotaVisible(alicuotaIva)}`
  if (concepto === 'TRIBUTO' && identidad != null) {
    if (identidad.clase === 'PERCEPCION') {
      const provincia = identidad.jurisdiccion == null ? '' : ` (${NOMBRE_JURISDICCION.get(identidad.jurisdiccion) ?? identidad.jurisdiccion})`
      if (identidad.impuesto === 'OTRO') return `Percepción de otro impuesto${provincia}`
      return `Percepción de ${IMPUESTOS[identidad.impuesto] ?? 'impuesto'}${provincia}`
    }
    return { IMPUESTO_INTERNO: 'Impuestos internos', ICL: 'ICL — Impuesto a los combustibles', IDC: 'IDC — Impuesto al dióxido de carbono', TASA: 'Tasa', OTRO: 'Otro tributo' }[identidad.clase] ?? 'Tributo'
  }
  return CONCEPTOS[concepto] ?? 'Interpretación del pie'
}

// Motivo operativo de una observación pendiente (lenguaje del operador; nunca el código interno).
const MOTIVOS = Object.freeze([
  [/^AMBIGUEDAD/, 'La interpretación es ambigua: elegí qué representa este importe.'],
  [/^(OBSERVACION_SIN_DECISION|OBSERVACION_PENDIENTE)$/, 'Indicá qué representa este importe.'],
  [/^PROPUESTA_DIFIERE_DE_OPERADOR$/, 'La interpretación sugerida difiere de la tuya: confirmá cuál corresponde.'],
  [/^(TRIBUTO_|SELECCION_)/, 'Elegí el tributo de SES que corresponde.'],
  [/^(TOTAL_ANCLA|DECISION_INCOHERENTE|DECISION_OPERADOR_INVALIDA|IVA_COMPONENTES_MIXTOS|DOBLE_REGISTRO_TRIBUTO_LINEA|IDENTIDAD_TRIBUTARIA_INVALIDA)/, 'Esta interpretación no es coherente con el resto del pie: revisala.'],
  [/^(CONTROL_|OPERANDO_|OPERACION_|AUTORREFERENCIA|CICLO_DE_CONTROLES|REPETICION_TOTAL|COLUMNA_NO_CONFIRMADA)/, 'El control no cierra con los importes impresos: revisá qué representa.'],
  // Ecuaciones económicas y proyecciones localizadas en sus participantes (P7C-1F).
  [/^(IDENTIDAD_INCOMPLETA|IDENTIDAD_NO_CIERRA|COMPONENTE_NO_EXPLICADO|PROYECCION_DISCREPANTE)$/, 'Este importe todavía no cierra con el resto del pie: revisá qué representa.'],
])
export const motivoOperativoPieV2 = (codigos) => {
  for (const [patron, texto] of MOTIVOS) if (codigos.some((codigo) => patron.test(codigo))) return texto
  return 'Revisá qué representa este importe.'
}

// Pendientes sin observación propia (la interpretación del conjunto no cierra), en lenguaje operativo.
const MOTIVOS_GLOBALES = Object.freeze({
  TOTAL_ANCLA_SIN_DECIDIR: 'Falta indicar cuál es el total del comprobante.',
  TOTAL_ANCLA: 'Debe haber un único total del comprobante.',
  IDENTIDAD_INCOMPLETA: 'Las interpretaciones todavía no explican el total impreso.',
  PROYECCION_DISCREPANTE: 'Los importes interpretados no coinciden con los totales leídos del comprobante.',
  IA_RESPUESTA_PARCIAL: 'El análisis automático no pudo interpretar todo el pie.',
  IA_REQUIERE_OPERADOR: 'El análisis automático necesita tu decisión.',
  // Comprobación diferida desde el paso de economía (Review V3, Paso 5).
  TOTALES_IMPRESOS_NO_CONCILIAN: 'La suma de los totales impresos de los renglones no coincide con el total del comprobante menos las percepciones del pie: revisá los conceptos del pie o los totales de los renglones.',
  TOTALES_IMPRESOS_PENDIENTES_DEL_PIE: 'La suma de los totales impresos de los renglones se comprobará cuando el pie esté completo.',
})
export const pendientesGlobalesPieV2 = (preparacion) => {
  if (preparacion == null) return []
  const { incoherencias, pendientes } = preparacion.verificacion
  const codigos = [...incoherencias, ...pendientes].filter(({ ids }) => ids.length === 0).map(({ codigo }) => codigo)
  return [...new Set(codigos.map((codigo) => MOTIVOS_GLOBALES[codigo] ?? 'La interpretación del pie no cierra: revisá las decisiones marcadas.'))]
}

const canonico = (valor) => JSON.stringify(valor)

// Filas del panel: una por observación de la preparación, con la decisión visible (del operador, precarga
// verificada, la aprendida del perfil del proveedor o la que produjo P1), su origen discreto y si está
// pendiente. Una decisión aprendida se muestra como «Perfil aprendido» (nunca como del operador). Una fila que el operador decidió
// después de la última preparación no se marca en rojo: se verifica al continuar. Una fila cuya decisión
// el operador vació explícitamente (marca de quitada, P7C-1D) queda sin interpretación y pendiente:
// nunca vuelve a la decisión de la preparación, sea determinística, persistida, enviada o propuesta.
export const filasPieV2 = (estadoPieV2) => {
  const preparacion = estadoPieV2?.preparacion
  if (preparacion == null) return []
  const enviadas = new Map((estadoPieV2.solicitudPreparada?.decisiones ?? []).map(({ id, decision }) => [id, canonico(decision)]))
  return preparacion.observaciones.map((observacion) => {
    const visible = estadoPieV2.decisiones[observacion.id]
    const quitadaDespues = visible == null && decisionQuitadaPieV2(estadoPieV2, observacion.id)
    const decision = visible?.decision ?? (quitadaDespues ? null : observacion.decision)
    const decididaDespues = visible?.fuente === FUENTES_DECISION_PIE_V2.OPERADOR && enviadas.get(observacion.id) !== canonico(visible.decision)
    const pendiente = observacion.material && (quitadaDespues || (observacion.requiereAtencion && !decididaDespues))
    return {
      id: observacion.id,
      orden: observacion.orden,
      etiqueta: observacion.etiquetaImpresa ?? '—',
      importe: observacion.valorImpreso ?? observacion.valorNumerico ?? '—',
      material: observacion.material,
      decision,
      interpretacion: describirDecisionPieV2(decision),
      origen: visible?.fuente === FUENTES_DECISION_PIE_V2.OPERADOR ? 'Operador'
        : visible == null && decision != null && observacion.procedencia === 'PERFIL_LOCAL' ? 'Perfil aprendido'
          : decision != null ? 'SES' : null,
      pendiente,
      motivo: pendiente ? motivoOperativoPieV2(!quitadaDespues && observacion.motivos.length > 0 ? observacion.motivos : ['OBSERVACION_SIN_DECISION']) : null,
      editable: observacion.material,
    }
  })
}

// ── Pie aprendido del proveedor ──
// Qué aportó el perfil (preparacion.perfil), en lenguaje operativo. `puedeInterpretarConIA`: con el perfil
// intentado y algo sin resolver, la IA queda como opción EXPLÍCITA (nunca se consulta sola); no se ofrece
// si ya se ejecutó, si la empresa no la tiene habilitada o mientras no haya una preparación lista.
export const MENSAJE_PERFIL_PIE_V2 = 'Interpretación del pie cargada desde el perfil aprendido del proveedor.'
const MENSAJE_PERFIL_NO_APLICADO = 'El perfil aprendido del proveedor no pudo aplicarse a esta factura.'
const MOTIVOS_NO_APLICACION_PERFIL = Object.freeze({
  OBSERVACION_AUSENTE: 'no figura en esta factura',
  OBSERVACION_AMBIGUA: 'aparece más de una vez en esta factura',
  SIGNO_DISTINTO: 'tiene otro signo en esta factura',
  REFERENCIA_NO_RESUELTA: 'su control no puede resolverse en esta factura',
  NO_VERIFICA: 'no cierra con los importes de esta factura',
})
export const perfilPieV2Vista = (estadoPieV2) => {
  const preparacion = estadoPieV2?.preparacion
  const perfil = preparacion?.perfil
  const intentado = ['APLICADO', 'PARCIAL', 'NO_APLICADO'].includes(perfil?.estado)
  if (!intentado) return { intentado: false, aplicado: false, mensaje: null, pendiente: null, advertencias: [], puedeInterpretarConIA: false }
  const aplicado = perfil.aplicadas.length > 0
  const cantidad = perfil.sinResolver.length
  const advertencias = [...new Set(perfil.noAplicadas.map(({ etiqueta, motivo }) => (
    `Lo aprendido para «${etiqueta || 'un importe'}» no se aplicó: ${MOTIVOS_NO_APLICACION_PERFIL[motivo] ?? 'no corresponde a esta factura'}.`
  )))]
  return {
    intentado: true,
    aplicado,
    mensaje: aplicado ? MENSAJE_PERFIL_PIE_V2 : MENSAJE_PERFIL_NO_APLICADO,
    pendiente: cantidad === 0 ? null
      : `${cantidad === 1 ? 'Queda 1 importe' : `Quedan ${cantidad} importes`} sin interpretar: decidí lo marcado o usá «Interpretar con IA».`,
    advertencias,
    puedeInterpretarConIA: cantidad > 0 && estadoPieV2.estado === ESTADOS_PIE_V2_REVIEW.LISTA
      && !['EJECUTADA', 'NO_HABILITADA'].includes(preparacion.ia?.estado),
  }
}

// Cálculo del pie con los importes de ESTA factura, según la interpretación que el backend verificó:
// cada componente (con su interpretación), la suma de los componentes, el total impreso y la diferencia.
// Aritmética decimal exacta sobre los importes de la preparación (6 decimales); nunca recalcula nada
// distinto de lo que muestra.
const ESCALA = 1000000n
const aEntero6 = (texto) => {
  const coincidencia = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(String(texto ?? ''))
  if (!coincidencia) return null
  const valor = BigInt(coincidencia[2]) * ESCALA + BigInt((coincidencia[3] ?? '').padEnd(6, '0'))
  return coincidencia[1] === '-' ? -valor : valor
}
const desdeEntero6 = (valor) => {
  const signo = valor < 0n ? '-' : ''
  const absoluto = valor < 0n ? -valor : valor
  return `${signo}${absoluto / ESCALA}.${String(absoluto % ESCALA).padStart(6, '0')}`
}
export const calculoPieV2 = (estadoPieV2) => {
  const preparacion = estadoPieV2?.preparacion
  if (preparacion == null || preparacion.estado === 'NO_APLICABLE') return { renglones: [], verificado: false }
  const decididas = preparacion.observaciones.filter(({ material, decision, decisionValida }) => material && decision != null && decisionValida === true)
  const componentes = decididas.filter(({ decision }) => decision.rol === 'COMPONENTE')
  const total = decididas.find(({ decision }) => decision.rol === 'TOTAL') ?? null
  const renglones = componentes.map(({ id, decision, valorNumerico }) => ({
    id, concepto: describirDecisionPieV2(decision), importe: valorNumerico, origen: 'OBSERVACION',
  }))
  if (componentes.length === 0) return { renglones: [], verificado: false }
  const suma = componentes.reduce((acumulado, { valorNumerico }) => acumulado + (aEntero6(valorNumerico) ?? 0n), 0n)
  renglones.push({ id: 'SUMA', concepto: 'Suma de los componentes', importe: desdeEntero6(suma), origen: 'CALCULO' })
  if (total != null) {
    renglones.push({ id: total.id, concepto: 'Total del comprobante impreso', importe: total.valorNumerico, origen: 'OBSERVACION' })
    renglones.push({ id: 'DIFERENCIA', concepto: 'Diferencia', importe: desdeEntero6((aEntero6(total.valorNumerico) ?? 0n) - suma), origen: 'CALCULO' })
  }
  return { renglones, verificado: preparacion.verificacion.estado === 'VERIFICADA' }
}

// Observación decidida como total (para la opción «Repite el total»).
export const objetivoTotalPieV2 = (filas, idActual) => filas.find(({ id, decision }) => id !== idActual && decision?.rol === 'TOTAL')?.id ?? null

// Resumen compacto para RESUMEN_INTERPRETACION (sólo observaciones con importe).
export const resumenPieV2 = (estadoPieV2) => filasPieV2(estadoPieV2)
  .filter(({ material }) => material)
  .map(({ id, etiqueta, importe, interpretacion }) => ({ id, etiqueta, importe, interpretacion }))

// Efecto de un selector de interpretación (P7C-1C): con una opción completa, editar; vacío o incompleto
// (sin opción, provincia o total requeridos), QUITAR la decisión: nunca conservar la anterior.
export const efectoSelectorInterpretacionPieV2 = (clave, { jurisdiccion = null, objetivoTotal = null } = {}) => {
  const decision = decisionDesdeOpcionPieV2(clave, { jurisdiccion: jurisdiccion || null, objetivoTotal })
  return decision == null ? { accion: 'QUITAR' } : { accion: 'EDITAR', decision }
}

// Efecto del selector de tributo local: con tributo y rol, elegir; si falta alguno, QUITAR la selección.
export const efectoSelectorTributoLocalPieV2 = (tributoSesId, tributosRolesID) => (
  tributoSesId === '' || tributoSesId == null || tributosRolesID === '' || tributosRolesID == null
    ? { accion: 'QUITAR' }
    : { accion: 'ELEGIR', seleccion: { tributoSesId: Number(tributoSesId), tributosRolesID: Number(tributosRolesID) } }
)

// ── Por qué el pie todavía no puede confirmarse ──
// Distingue lo que el operador debe decidir de lo que no depende de él. En particular, una interpretación
// v2 COMPLETA y VERIFICADA cuya proyección al formato de registración (compatibilidad v1) no pudo
// prepararse NO es una decisión pendiente: se informa como tal, con su diagnóstico técnico aparte.
// null = el pie está listo para confirmar.
export const TIPOS_PIE_V2_NO_LISTO = Object.freeze({
  DECISIONES_PENDIENTES: 'DECISIONES_PENDIENTES',
  SELECCION_TRIBUTARIA: 'SELECCION_TRIBUTARIA',
  PROYECCION_V1: 'PROYECCION_V1',
  ERROR: 'ERROR',
  CONFLICTO_VERSION: 'CONFLICTO_VERSION',
})
export const MENSAJE_PROYECCION_V1_PIE_V2 = 'No se pudo preparar el pie para el ingreso del comprobante. La interpretación está completa, '
  + 'pero su proyección al formato de registración requiere revisión.'
const MENSAJE_DECISIONES_PENDIENTES = 'Quedan decisiones pendientes en el pie del comprobante.'

const interpretacionV2Completa = (preparacion) => {
  const { verificacion } = preparacion
  return verificacion.estado === 'VERIFICADA'
    && verificacion.pendientes.length === 0 && verificacion.incoherencias.length === 0 && verificacion.contradicciones.length === 0
    && preparacion.ambiguedades.length === 0
    && preparacion.observaciones.every(({ material, decision, decisionValida }) => !material || (decision != null && decisionValida === true))
}

export const motivoPieV2NoListo = (estadoPieV2) => {
  if (estadoPieV2?.estado === ESTADOS_PIE_V2_REVIEW.ERROR) {
    return { tipo: TIPOS_PIE_V2_NO_LISTO.ERROR, mensaje: estadoPieV2.error?.mensaje ?? 'No se pudo preparar la interpretación del pie.', diagnostico: [] }
  }
  if (estadoPieV2?.estado === ESTADOS_PIE_V2_REVIEW.CONFLICTO_VERSION) {
    return { tipo: TIPOS_PIE_V2_NO_LISTO.CONFLICTO_VERSION, mensaje: 'El documento fue modificado. Recargá la revisión para continuar.', diagnostico: [] }
  }
  const preparacion = estadoPieV2?.preparacion
  if (preparacion == null || decisionesQuitadasPendientesPieV2(estadoPieV2).length > 0) {
    return { tipo: TIPOS_PIE_V2_NO_LISTO.DECISIONES_PENDIENTES, mensaje: MENSAJE_DECISIONES_PENDIENTES, diagnostico: [] }
  }
  if (preparacion.estado === 'LISTA_PARA_CONFIRMAR') return null
  if (preparacion.resolucionesTributariasPendientes.length > 0) {
    return {
      tipo: TIPOS_PIE_V2_NO_LISTO.SELECCION_TRIBUTARIA,
      mensaje: 'Falta elegir el tributo de SES para uno o más conceptos del pie.',
      diagnostico: [],
    }
  }
  if (interpretacionV2Completa(preparacion) && preparacion.compatibilidadV1.materializada === false) {
    return {
      tipo: TIPOS_PIE_V2_NO_LISTO.PROYECCION_V1,
      mensaje: MENSAJE_PROYECCION_V1_PIE_V2,
      // Diagnóstico técnico (para soporte), nunca presentado como una decisión del operador.
      diagnostico: preparacion.compatibilidadV1.motivos.map(({ codigo, claveConcepto }) => (claveConcepto ? `${codigo} · ${claveConcepto}` : codigo)),
    }
  }
  return { tipo: TIPOS_PIE_V2_NO_LISTO.DECISIONES_PENDIENTES, mensaje: MENSAJE_DECISIONES_PENDIENTES, diagnostico: [] }
}
