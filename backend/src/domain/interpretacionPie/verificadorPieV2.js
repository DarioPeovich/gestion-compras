import { decimalDesde } from '../../utils/decimalCompras.js'
import { materializarCompatibilidadV1 } from './compatibilidadV1PieV2.js'
import {
  CONCEPTOS_NETO_PIE_V2,
  CONCEPTOS_POR_ROL_PIE_V2,
  VERSION_CONTRATO_PIE_V2,
  camposDecisionPieV2,
  validarDecisionPieV2,
  validarEntradaPieV2,
  validarRespuestaIAPieV2,
} from './contratoPieV2.js'
import { evaluarControlesPieV2 } from './controlesPieV2.js'
import { evaluarIdentidadEconomicaPieV2 } from './identidadEconomicaPieV2.js'
import { calcularHuellaInsumosPieV2, jsonCanonico, prepararObservacionesPieV2 } from './observacionesPieV2.js'
import { resolverTributosGlobalesPieV2 } from './tributosPieV2.js'

// Verificador del PIE v2 (dominio puro): sin I/O, sin IA, sin base, sin variables de entorno y sin
// mutar la entrada. Entrada y salida serializables (ver ESQUEMA_ENTRADA_PIE_V2 y la forma del
// resultado más abajo). Las decisiones se toman en este orden: operador → perfil aprendido
// (PERFIL_LOCAL, sólo donde el operador no decidió) → IA (sólo donde no decidieron ni el operador ni el
// perfil) → SES_ESTRUCTURAL (únicamente observaciones sin importe). El verificador no aprende ni
// proyecta reglas: recibe las decisiones del perfil ya proyectadas sobre las observaciones de este
// documento y las verifica igual que cualquier otra. No hay reglas por etiqueta, proveedor ni formato.
//
// Estado de la verificación v2:
//   NO_APLICABLE    alguna incoherencia (proposición falsa, mal formada o doble conteo)
//   CON_PENDIENTES  sin incoherencias, pero con pendientes o contradicciones con el operador
//   VERIFICADA      todas las invariantes se cumplen
// La compatibilidad con v1 se informa APARTE y no afecta este estado.

export const VERSION_RESULTADO_PIE_V2 = 'PIE_V2_RESULTADO_1'

const crearDiagnostico = () => {
  const incoherencias = []
  const pendientes = []
  const contradicciones = []
  const advertencias = []
  const nota = (lista) => (codigo, mensaje, ids = []) => lista.push({ codigo, mensaje, ids: [...ids] })
  return {
    incoherencias, pendientes, contradicciones, advertencias,
    incoherencia: nota(incoherencias),
    pendiente: nota(pendientes),
    contradiccion: nota(contradicciones),
    advertencia: nota(advertencias),
  }
}

const decisionEstructuralSinImporte = () => ({
  rol: 'INFORMATIVO', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null, origen: 'SES_ESTRUCTURAL',
})

// Coherencia entre rol, concepto y campos (invariante 3).
const motivoDecisionIncoherente = (decision) => {
  const { rol, concepto, incluye, alicuotaIva, identidadTributaria, operacion } = decision
  const admitidos = CONCEPTOS_POR_ROL_PIE_V2[rol]
  if (admitidos.length === 0 ? concepto !== null : !admitidos.includes(concepto)) return `el rol ${rol} no admite el concepto ${concepto}`
  if (incluye.length > 0 && !(rol === 'COMPONENTE' && CONCEPTOS_NETO_PIE_V2.includes(concepto))) return 'sólo un neto componente declara qué tributos de línea incluye'
  if (new Set(incluye).size !== incluye.length) return 'incluye repite un tributo de línea'
  if (alicuotaIva !== null && !(rol === 'COMPONENTE' && concepto === 'IVA')) return 'sólo un IVA componente declara alícuota'
  if ((identidadTributaria !== null) !== (rol === 'COMPONENTE' && concepto === 'TRIBUTO')) return 'la identidad tributaria corresponde sólo a un tributo componente'
  if ((operacion !== null) !== (rol === 'CONTROL')) return 'la operación corresponde sólo a un control'
  return null
}

const indexarDecisiones = ({ items, porId, origen, diagnostico }) => {
  const decisiones = new Map()
  for (const { id, decision } of items) {
    const observacion = porId.get(id)
    if (observacion == null) {
      diagnostico.incoherencia(`DECISION_${origen}_ID_DESCONOCIDO`, `Hay una decisión (${origen}) sobre una observación inexistente`, [id])
    } else if (!observacion.material) {
      diagnostico.incoherencia('DECISION_SOBRE_OBSERVACION_SIN_IMPORTE', `La observación ${id} no tiene importe: no admite una decisión (${origen})`, [id])
    } else if (decisiones.has(id)) {
      diagnostico.incoherencia(`DECISION_${origen}_DUPLICADA`, `La observación ${id} tiene más de una decisión (${origen})`, [id])
    } else {
      decisiones.set(id, camposDecisionPieV2(decision))
    }
  }
  return decisiones
}

const igualDecimal = (a, b) => decimalDesde(a).equals(decimalDesde(b))

// Integridad del detalle (determinística): ninguna clave repetida. Un duplicado vuelve la entrada no
// aplicable de forma explícita; nunca se toma el último ni se suman en silencio.
const duplicados = (valores) => [...new Set(valores.filter((valor, indice) => valores.indexOf(valor) !== indice))]
const erroresIntegridadDetalle = (detalle) => {
  const errores = []
  const anotar = (codigo, detalleError) => errores.push({ codigo, detalle: detalleError })
  for (const orden of duplicados(detalle.columnas.map(({ ordenColumna }) => ordenColumna))) anotar('COLUMNA_DUPLICADA', `ordenColumna ${orden}`)
  for (const numero of duplicados(detalle.renglones.map(({ numeroLinea }) => numeroLinea))) anotar('RENGLON_DUPLICADO', `numeroLinea ${numero}`)
  for (const renglon of detalle.renglones) {
    for (const orden of duplicados(renglon.celdas.map(({ ordenColumna }) => ordenColumna))) {
      anotar('CELDA_DUPLICADA', `numeroLinea ${renglon.numeroLinea}, ordenColumna ${orden}`)
    }
  }
  for (const destino of duplicados(detalle.tributosLinea.map(({ destino: valor }) => valor))) anotar('TRIBUTO_LINEA_DUPLICADO', `destino ${destino}`)
  return errores
}

export const verificarPieV2 = (entrada) => {
  const validacion = validarEntradaPieV2(entrada)
  if (!validacion.valida) {
    return {
      version: VERSION_RESULTADO_PIE_V2, apto: false, motivoNoApto: 'ENTRADA_INVALIDA',
      errores: validacion.errores.map((detalleError) => ({ codigo: 'ESQUEMA_ENTRADA', detalle: detalleError })),
    }
  }
  const { contexto, documento, detalle, configuracionTributos, catalogoTributario, decisiones } = structuredClone(entrada)
  const integridad = erroresIntegridadDetalle(detalle)
  if (integridad.length > 0) {
    return { version: VERSION_RESULTADO_PIE_V2, apto: false, motivoNoApto: 'DETALLE_DUPLICADO', errores: integridad }
  }
  const preparacion = prepararObservacionesPieV2(documento.conceptosPieObservados)
  if (!preparacion.apto) {
    return { version: VERSION_RESULTADO_PIE_V2, apto: false, motivoNoApto: preparacion.motivo, errores: [] }
  }
  const huellaInsumos = calcularHuellaInsumosPieV2({
    version: VERSION_CONTRATO_PIE_V2, contexto, observaciones: preparacion.observaciones, detalle,
  })
  const diagnostico = crearDiagnostico()
  const porId = new Map(preparacion.observaciones.map((observacion) => [observacion.id, { ...observacion, decision: null }]))

  // Decisiones del operador.
  const operadorValidas = decisiones.operador.filter(({ id, decision }) => {
    const resultado = validarDecisionPieV2(decision)
    if (!resultado.valida) diagnostico.incoherencia('DECISION_OPERADOR_INVALIDA', `La decisión del operador sobre ${id} no cumple el contrato`, [id])
    return resultado.valida
  })
  const deOperador = indexarDecisiones({ items: operadorValidas, porId, origen: 'OPERADOR', diagnostico })

  // Decisiones aprendidas del perfil compatible (canal opcional).
  const perfilValidas = (decisiones.perfil ?? []).filter(({ id, decision }) => {
    const resultado = validarDecisionPieV2(decision)
    if (!resultado.valida) diagnostico.incoherencia('DECISION_PERFIL_INVALIDA', `La decisión aprendida sobre ${id} no cumple el contrato`, [id])
    return resultado.valida
  })
  const dePerfil = indexarDecisiones({ items: perfilValidas, porId, origen: 'PERFIL', diagnostico })

  // Propuesta de la IA.
  let deIA = new Map()
  const ambiguedades = []
  const iaValida = decisiones.ia != null && validarRespuestaIAPieV2(decisiones.ia).valida
  if (decisiones.ia != null) {
    if (!iaValida) {
      diagnostico.incoherencia('RESPUESTA_IA_INVALIDA', 'La respuesta de la IA no cumple el contrato del pie v2', [])
    } else {
      deIA = indexarDecisiones({
        items: decisiones.ia.observaciones.map(({ id, explicacion: _explicacion, ...decision }) => ({ id, decision })),
        porId, origen: 'IA', diagnostico,
      })
      if (decisiones.ia.estado !== 'RESUELTO') diagnostico.pendiente('IA_RESPUESTA_PARCIAL', 'La IA informó una interpretación no resuelta')
      if (decisiones.ia.requiereOperador) diagnostico.pendiente('IA_REQUIERE_OPERADOR', 'La IA indicó que el operador debe decidir')
      // Toda ambigüedad declarada es un pendiente (bloquea la aplicación automática) y debe señalar
      // observaciones existentes, con importe y sin repetirlas.
      for (const { ids, descripcion } of decisiones.ia.ambiguedades) {
        ambiguedades.push({ ids: [...ids], descripcion })
        if (new Set(ids).size !== ids.length) diagnostico.incoherencia('AMBIGUEDAD_IDS_DUPLICADOS', 'Una ambigüedad repite una observación', ids)
        for (const id of new Set(ids)) {
          const observacion = porId.get(id)
          if (observacion == null) diagnostico.incoherencia('AMBIGUEDAD_ID_DESCONOCIDO', `Una ambigüedad señala una observación inexistente (${id})`, [id])
          else if (!observacion.material) diagnostico.incoherencia('AMBIGUEDAD_SOBRE_OBSERVACION_SIN_IMPORTE', `Una ambigüedad señala la observación ${id}, que no tiene importe`, [id])
        }
        diagnostico.pendiente('AMBIGUEDAD_IA', `La IA declaró una ambigüedad: ${descripcion}`, ids)
      }
    }
  }
  const explicaciones = iaValida
    ? Object.fromEntries(decisiones.ia.observaciones.map(({ id, explicacion }) => [id, explicacion]))
    : {}

  // Decisión efectiva de cada observación.
  for (const observacion of porId.values()) {
    if (!observacion.material) {
      observacion.decision = decisionEstructuralSinImporte()
      if (observacion.valorNoNumerico) {
        diagnostico.advertencia('OBSERVACION_TEXTO_NO_NUMERICO', `La observación ${observacion.id} tiene texto impreso que no es un importe legible`, [observacion.id])
      }
      continue
    }
    const operador = deOperador.get(observacion.id)
    const perfil = dePerfil.get(observacion.id)
    const ia = deIA.get(observacion.id)
    if (operador != null) {
      if (ia != null && jsonCanonico(ia) !== jsonCanonico(operador)) {
        diagnostico.contradiccion('PROPUESTA_DIFIERE_DE_OPERADOR', `La propuesta para ${observacion.id} difiere de la decisión del operador, que se conserva`, [observacion.id])
      }
      observacion.decision = { ...operador, origen: 'OPERADOR' }
    } else if (perfil != null) {
      // La IA nunca reemplaza una decisión aprendida: una propuesta distinta es una contradicción.
      if (ia != null && jsonCanonico(ia) !== jsonCanonico(perfil)) {
        diagnostico.contradiccion('PROPUESTA_DIFIERE_DE_PERFIL', `La propuesta para ${observacion.id} difiere de la interpretación aprendida, que se conserva`, [observacion.id])
      }
      observacion.decision = { ...perfil, origen: 'PERFIL_LOCAL' }
    } else if (ia != null) {
      observacion.decision = { ...ia, origen: 'IA' }
    } else if (iaValida) {
      diagnostico.incoherencia('RESPUESTA_IA_INCOMPLETA', `La IA no decidió sobre la observación ${observacion.id}`, [observacion.id])
    } else {
      diagnostico.pendiente('OBSERVACION_SIN_DECISION', `La observación ${observacion.id} no tiene decisión`, [observacion.id])
    }
  }

  // Coherencia de cada decisión; las incoherentes no participan de los cálculos.
  for (const observacion of porId.values()) {
    if (observacion.decision == null || observacion.decision.origen === 'SES_ESTRUCTURAL') continue
    const motivo = motivoDecisionIncoherente(observacion.decision)
    if (motivo !== null) {
      diagnostico.incoherencia('DECISION_INCOHERENTE', `La decisión sobre ${observacion.id} es incoherente: ${motivo}`, [observacion.id])
      observacion.decision = { ...observacion.decision, invalida: true }
    } else if (observacion.decision.rol === 'PENDIENTE') {
      diagnostico.pendiente('OBSERVACION_PENDIENTE', `La observación ${observacion.id} quedó pendiente`, [observacion.id])
    }
  }
  const validas = new Map([...porId].filter(([, observacion]) => observacion.decision != null && !observacion.decision.invalida))
  // Con observaciones con importe todavía sin resolver (sin decisión o PENDIENTE), la ausencia del
  // ancla y una identidad económica que no cierra no prueban un error: quedan pendientes.
  const completa = [...porId.values()].every(({ material, decision }) => !material || (decision != null && decision.rol !== 'PENDIENTE'))

  // Ancla única (invariante 4) y contraste con las proyecciones paralelas (invariante 15).
  const totales = [...validas.values()].filter(({ decision }) => decision.rol === 'TOTAL')
  const ancla = totales.length === 1 ? totales[0] : null
  if (totales.length > 1) {
    diagnostico.incoherencia('TOTAL_ANCLA', 'Hay más de un total del comprobante ancla', totales.map(({ id }) => id))
  } else if (totales.length === 0) {
    if (completa) diagnostico.incoherencia('TOTAL_ANCLA', 'No hay un total del comprobante ancla')
    else diagnostico.pendiente('TOTAL_ANCLA_SIN_DECIDIR', 'Todavía no se decidió el total del comprobante ancla')
  }
  const componentes = [...validas.values()].filter(({ decision }) => decision.rol === 'COMPONENTE')
  const proyecciones = documento.totalesExtraidos ?? {}
  // Cada discrepancia se localiza en las observaciones que la producen (el ancla, o los componentes del
  // concepto contrastado): son exactamente las que participan del valor comparado.
  const contrastar = (campo, valor, ids) => {
    const proyectado = proyecciones[campo]
    if (proyectado == null || valor == null) return
    if (!igualDecimal(proyectado, valor)) {
      diagnostico.pendiente('PROYECCION_DISCREPANTE', `${campo} extraído (${proyectado}) difiere de la interpretación del pie (${valor})`, ids)
    }
  }
  const delConcepto = (concepto) => componentes.filter(({ decision }) => decision.concepto === concepto)
  const sumaDe = (concepto) => (delConcepto(concepto).length === 0
    ? null
    : delConcepto(concepto).reduce((total, { valorNumerico }) => total.plus(valorNumerico), decimalDesde('0')).toString())
  if (ancla != null) contrastar('total', ancla.valorNumerico, [ancla.id])
  for (const [campo, concepto] of [['netoGravado', 'NETO_GRAVADO'], ['netoNoGravado', 'NETO_NO_GRAVADO'], ['exento', 'EXENTO'], ['iva', 'IVA']]) {
    contrastar(campo, sumaDe(concepto), delConcepto(concepto).map(({ id }) => id))
  }

  // Selecciones tributarias LOCALES del operador (canal separado de la decisión semántica). Forma,
  // duplicados y referencias inexistentes son incoherencias desde el inicio. Sobre una observación sin
  // decisión tributaria definitiva la selección queda INACTIVA (no resuelve nada); en el conjunto
  // final, una selección sobre una decisión no tributaria es incoherente.
  const estadoSeleccion = new Map()
  const seleccionesValidas = new Map()
  const porIdSeleccion = new Map()
  for (const seleccion of decisiones.resolucionesTributariasOperador) {
    porIdSeleccion.set(seleccion.id, [...(porIdSeleccion.get(seleccion.id) ?? []), seleccion])
  }
  for (const [id, lista] of porIdSeleccion) {
    const observacion = porId.get(id)
    const invalida = (codigo, mensaje) => {
      diagnostico.incoherencia(codigo, mensaje, [id])
      estadoSeleccion.set(id, 'INVALIDA')
    }
    if (lista.length > 1) invalida('SELECCION_TRIBUTARIA_DUPLICADA', `La observación ${id} tiene más de una selección tributaria local`)
    else if (observacion == null) invalida('SELECCION_TRIBUTARIA_ID_DESCONOCIDO', `Hay una selección tributaria local sobre una observación inexistente (${id})`)
    else if (![lista[0].tributoSesId, lista[0].tributosRolesID].every((valor) => Number.isSafeInteger(valor) && valor > 0)) {
      invalida('SELECCION_TRIBUTARIA_IDS_INVALIDOS', `La selección tributaria local de ${id} no tiene IDs locales válidos`)
    } else if (!observacion.material) invalida('SELECCION_TRIBUTARIA_SOBRE_NO_TRIBUTO', `La observación ${id} no tiene importe: no admite una selección tributaria`)
    else {
      const decision = observacion.decision
      const definitiva = decision != null && !decision.invalida && decision.rol !== 'PENDIENTE'
      if (definitiva && decision.rol === 'COMPONENTE' && decision.concepto === 'TRIBUTO') {
        seleccionesValidas.set(id, { tributoSesId: lista[0].tributoSesId, tributosRolesID: lista[0].tributosRolesID })
      } else if (definitiva && completa) {
        invalida('SELECCION_TRIBUTARIA_SOBRE_NO_TRIBUTO', `La observación ${id} no es un tributo componente: no admite una selección tributaria`)
      } else {
        estadoSeleccion.set(id, 'INACTIVA')
        diagnostico.advertencia('SELECCION_TRIBUTARIA_INACTIVA', `La selección tributaria local de ${id} espera una decisión tributaria`, [id])
      }
    }
  }

  // Controles, tributos globales e identidad económica.
  const verificaciones = evaluarControlesPieV2({ porId: validas, existentes: new Set(porId.keys()), detalle, anclaId: ancla?.id ?? null, diagnostico })
  const destinosLinea = new Set(detalle.tributosLinea.filter(({ importe }) => !decimalDesde(importe).isZero()).map(({ destino }) => destino))
  const { resoluciones: tributosGlobales, estadoSelecciones } = resolverTributosGlobalesPieV2({
    componentes: componentes.filter(({ decision }) => decision.concepto === 'TRIBUTO'),
    configuracionTributos, catalogoTributario, selecciones: seleccionesValidas, destinosLinea, diagnostico,
  })
  for (const [id, estadoActual] of estadoSelecciones) estadoSeleccion.set(id, estadoActual)
  const seleccionesTributarias = [...decisiones.resolucionesTributariasOperador]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(({ id, tributoSesId, tributosRolesID }) => ({ id, tributoSesId, tributosRolesID, estado: estadoSeleccion.get(id) ?? 'INACTIVA' }))
  const identidad = evaluarIdentidadEconomicaPieV2({ componentes, ancla, detalle, completa, diagnostico })

  const estado = diagnostico.incoherencias.length > 0 ? 'NO_APLICABLE'
    : diagnostico.pendientes.length > 0 || diagnostico.contradicciones.length > 0 ? 'CON_PENDIENTES' : 'VERIFICADA'
  const observaciones = [...porId.values()].map(({ decision, ...observacion }) => ({
    ...observacion,
    decision: decision == null ? null : (({ invalida: _invalida, ...resto }) => resto)(decision),
    decisionValida: decision != null && !decision.invalida,
    explicacion: explicaciones[observacion.id] ?? null,
    verificacion: verificaciones.get(observacion.id) ?? null,
  }))
  const compatibilidadV1 = materializarCompatibilidadV1({
    documento, estadoV2: estado, observaciones: observaciones.filter(({ decisionValida }) => decisionValida), ancla, tributosGlobales, detalle,
  })
  return {
    version: VERSION_RESULTADO_PIE_V2,
    apto: true,
    motivoNoApto: null,
    errores: [],
    huellaInsumos,
    observaciones,
    tributosGlobales,
    seleccionesTributarias,
    identidad,
    ambiguedades,
    verificacionV2: {
      estado,
      incoherencias: diagnostico.incoherencias,
      pendientes: diagnostico.pendientes,
      contradicciones: diagnostico.contradicciones,
      advertencias: diagnostico.advertencias,
    },
    compatibilidadV1,
  }
}

// Aplicación automática (invariantes 17 a 19): sólo una propuesta de la IA totalmente verificada,
// sin pendientes, contradicciones ni incoherencias, calculada para la misma huella de insumos que
// el estado actual. Nunca reemplaza una decisión del operador (cualquier diferencia es una
// contradicción y la bloquea). La compatibilidad v1 se informa pero no decide.
export const decidirAplicacionAutomaticaPieV2 = ({ resultado, huellaPropuesta }) => {
  const motivos = []
  if (resultado?.apto !== true) {
    motivos.push('NO_APTO')
    return { aplicable: false, motivos, compatibilidadV1Materializada: null }
  }
  const { estado, pendientes, contradicciones, incoherencias } = resultado.verificacionV2
  if (estado !== 'VERIFICADA') motivos.push(`ESTADO_${estado}`)
  if (incoherencias.length > 0) motivos.push('INCOHERENCIAS')
  if (pendientes.length > 0) motivos.push('PENDIENTES')
  if (contradicciones.length > 0) motivos.push('CONTRADICCIONES')
  if (resultado.ambiguedades.length > 0) motivos.push('AMBIGUEDADES')
  if (typeof huellaPropuesta !== 'string' || huellaPropuesta !== resultado.huellaInsumos) motivos.push('HUELLA_DISTINTA')
  if (!resultado.observaciones.some(({ decision }) => decision?.origen === 'IA')) motivos.push('SIN_PROPUESTA_IA')
  return {
    aplicable: motivos.length === 0,
    motivos,
    compatibilidadV1Materializada: resultado.compatibilidadV1.materializada,
  }
}
