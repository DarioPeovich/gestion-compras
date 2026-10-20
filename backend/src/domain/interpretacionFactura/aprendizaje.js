import { ENCABEZADO_DESCUENTO_ASOCIADO, evaluarInterpretacionDescuentos } from '../../utils/descuentosComercialesAbsorbidos.js'
import {
  ESTADOS_DECISION_CONFIRMADA,
  evaluarPieObservadoConfirmado,
  evaluarSnapshotColumnasConfirmado,
} from '../../utils/decisionesInterpretacionRevision.js'
import {
  ESTADOS_COMPATIBILIDAD,
  cuitDelDocumento,
  evaluarAlcanceDocumento,
  evaluarCompatibilidadPerfil,
} from './compatibilidad.js'
import {
  asociarSiguienteArticulo,
  columnaTieneDatos,
  columnasDetalleDocumento,
  conceptosPieDocumento,
  esConceptoNegativo,
} from './documento.js'
import {
  CATEGORIA_FACTURA,
  InterpretacionFacturaError,
  VERSION_CONTRATO_INTERPRETACION_FACTURA,
  derivarTributoLogico,
  normalizarCuit,
  normalizarEncabezado,
  objetoPlano,
} from './normalizacion.js'
import { validarYNormalizarPerfil } from './perfil.js'
import { camposDecisionPieV2 } from '../interpretacionPie/contratoPieV2.js'
import { aprenderPieV2DesdeResultado, proyectarPieV2Perfil } from '../interpretacionPie/perfilPieV2.js'
import { jsonCanonico } from '../interpretacionPie/observacionesPieV2.js'

// Construye el PerfilInterpretacionFactura PORTABLE desde una revisión de Factura YA confirmada.
// Es puro: no escribe ni consulta nada. Nunca lanza por una
// limitación documental esperable: devuelve NO_APRENDIBLE con motivos estructurados.
//
// Entrada:
//   datos                 documento V2 final de la confirmación;
//   reglasEconomicas      reglas efectivas (composición de capas vigente), con encabezados reales;
//   cuitProveedor         CUIT del proveedor local confirmado (opcional, para verificar identidad);
// Sólo aprende decisiones demostrablemente confirmadas por Review: el snapshot vigente de
// `interpretacionColumnasDetalleConfirmada`, las decisiones del pie de `resolucionesPieFactura` y la
// asociación etiqueta impresa → clasificación de `interpretacionPieObservadoConfirmada`. Nunca la
// semántica OCR de columnas ni de conceptos observados. La identidad de cada tributo es
// `derivarTributoLogico` (evidencia documental estable), nunca un ID local.
// Salida: { estado: 'APRENDIBLE', perfil } | { estado: 'NO_APRENDIBLE', motivos: [{ codigo, detalle }] }
//
// El perfil sólo contiene versión, categoría, CUIT, columnas por encabezado normalizado y semántica,
// estrategia de cantidad, reglas con claves lógicas, estrategia general de asociación y la
// interpretación portable del pie. Nunca IDs locales, números de línea, posiciones ni importes.

const DESTINOS = ['PRECIO_COSTO', 'IMP_INTERNO', 'ICL', 'IDC']
const PATRON_TRIBUTO_LOGICO = /^[A-Z][A-Z0-9_]{0,59}$/
const motivo = (codigo, detalle = null) => ({ codigo, detalle })
const noAprendible = (motivos) => ({ estado: 'NO_APRENDIBLE', motivos })

// ── Columnas: identidad por encabezado normalizado, semántica del snapshot confirmado ──
const aprenderColumnas = (datos) => {
  const snapshot = evaluarSnapshotColumnasConfirmado(datos)
  if (snapshot.estado === ESTADOS_DECISION_CONFIRMADA.AUSENTE) {
    // La semántica OCR, aunque parezca correcta, no es una decisión confirmada.
    return { columnas: [], motivos: [motivo('COLUMNAS_SIN_INTERPRETACION_CONFIRMADA')] }
  }
  if (snapshot.estado === ESTADOS_DECISION_CONFIRMADA.NO_VIGENTE) {
    // Un snapshot parcial u obsoleto (por ejemplo, el de un documento histórico) no se completa.
    return { columnas: [], motivos: [motivo('COLUMNAS_INTERPRETACION_NO_VIGENTE', snapshot.motivo)] }
  }
  const confirmadas = new Map(snapshot.columnas.map((columna) => [columna.ordenColumna, columna.semantica]))
  const motivos = []
  const columnas = []
  const vistos = new Set()
  for (const columna of columnasDetalleDocumento(datos)) {
    if (columna.encabezado === '') {
      // Una columna anónima sólo puede omitirse si se demuestra vacía; nunca se aprende por posición.
      if (columnaTieneDatos(datos, columna.ordenColumna) !== false) {
        motivos.push(motivo('COLUMNA_SIN_ENCABEZADO', columna.ordenColumna ?? null))
      }
      continue
    }
    if (vistos.has(columna.encabezado)) {
      motivos.push(motivo('COLUMNAS_NO_IDENTIFICABLES', columna.encabezado))
      continue
    }
    vistos.add(columna.encabezado)
    const semantica = confirmadas.get(columna.ordenColumna) ?? null // NO_APLICA confirmada es válida
    if (semantica === null) {
      motivos.push(motivo('COLUMNA_SIN_SEMANTICA_CONFIRMADA', columna.encabezado))
      continue
    }
    // La obligatoriedad operativa la deducen las reglas y la cantidad; las demás columnas se
    // declaran para reconocer la estructura sin volverlas requisito.
    columnas.push({ encabezado: columna.encabezado, requerida: false, semantica })
  }
  return { columnas: columnas.sort((a, b) => a.encabezado.localeCompare(b.encabezado)), motivos }
}

// ── Cantidad ──
const aprenderCantidad = (datos) => {
  const resolucion = datos?.resolucionCantidadDocumento
  if (resolucion?.version === 2) {
    if (resolucion.semanticaCantidad !== 'PRESENTACION') {
      return { cantidad: { semantica: resolucion.semanticaCantidad, columnaUnidadesPorPresentacion: null } }
    }
    const columna = columnasDetalleDocumento(datos)
      .find((item) => item.ordenColumna === resolucion.ordenColumnaUnidadesPorPresentacion)
    if (!columna || columna.encabezado === '') {
      return { motivo: motivo('CANTIDAD_NO_PORTABLE', 'COLUMNA_UNIDADES_SIN_ENCABEZADO') }
    }
    return { cantidad: { semantica: 'PRESENTACION', columnaUnidadesPorPresentacion: columna.encabezado } }
  }
  if (objetoPlano(resolucion) && resolucion.semanticaCantidad === 'UNIDADES') {
    return { cantidad: { semantica: 'UNIDADES', columnaUnidadesPorPresentacion: null } }
  }
  return { motivo: motivo('CANTIDAD_NO_PORTABLE', resolucion?.semanticaCantidad ?? null) }
}

// ── Reglas: encabezados reales → claves lógicas (operadores, constantes y magnitudes intactos) ──
const aClaveLogica = (encabezado) => (encabezado === ENCABEZADO_DESCUENTO_ASOCIADO
  ? encabezado // el perfil lo normaliza a su clave reservada
  : normalizarEncabezado(encabezado))

const aprenderReglas = (reglasEconomicas) => {
  if (!objetoPlano(reglasEconomicas) || !objetoPlano(reglasEconomicas.PRECIO_COSTO)) {
    return { motivo: motivo('SIN_REGLA_PRECIO_COSTO') }
  }
  const reglas = {}
  for (const destino of DESTINOS) {
    const regla = reglasEconomicas[destino]
    if (regla === undefined) continue
    reglas[destino] = typeof regla?.encabezado === 'string'
      ? { ...structuredClone(regla), encabezado: aClaveLogica(regla.encabezado) }
      : {
          ...structuredClone(regla),
          tokens: (Array.isArray(regla?.tokens) ? regla.tokens : []).map((token) => (
            typeof token?.encabezado === 'string'
              ? { ...structuredClone(token), encabezado: aClaveLogica(token.encabezado) }
              : structuredClone(token)
          )),
        }
  }
  return { reglas }
}

// ── Asociaciones: estrategia general, sin números de línea, huellas ni origen ──
const aprenderAsociacion = (datos) => {
  const evaluacion = evaluarInterpretacionDescuentos(datos)
  if (evaluacion.invalidos.length > 0) return { motivo: motivo('ASOCIACION_NO_VIGENTE') }
  if (evaluacion.grupos.length === 0) return { estrategia: 'NINGUNA' }
  const { porArticulo, sinArticulo } = asociarSiguienteArticulo(datos)
  const negativos = (datos?.lineas ?? []).filter(esConceptoNegativo).map((linea) => linea.numeroLinea)
  const confirmadas = new Map(evaluacion.grupos.map((grupo) => [grupo.articuloNumeroLinea, [...grupo.absorbidos].sort((a, b) => a - b)]))
  const estructurales = new Map([...porArticulo].map(([articulo, absorbidos]) => [articulo, [...absorbidos].sort((a, b) => a - b)]))
  const coincide = sinArticulo.length === 0
    && negativos.every((numero) => evaluacion.absorbidos.has(numero))
    && confirmadas.size === estructurales.size
    && [...confirmadas].every(([articulo, absorbidos]) => (
      JSON.stringify(estructurales.get(articulo)) === JSON.stringify(absorbidos)
    ))
  return { estrategia: coincide ? 'DESCUENTO_NEGATIVO_SIGUE_A_ARTICULO' : 'DESCUENTO_NEGATIVO_ASOCIADO' }
}

// ── Pie portable: sólo decisiones confirmadas en resolucionesPieFactura ──
const idPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

// Tributos confirmados del pie con su identidad portable. Una resolución TRIBUTO_SES confirmada
// (ambos IDs positivos) sobre un tributo posicional material produce { tributoLogico, IDs locales }.
// Si una misma clave lógica aparece con IDs distintos se informa el conflicto. Lo usa el aprendizaje
// para construir el perfil (sólo la clave) y para mantener el mapping local de la empresa (IDs).
export const tributosConfirmadosPortables = (datos) => {
  const resoluciones = new Map((datos?.resolucionesPieFactura ?? []).map((resolucion) => [resolucion.claveConcepto, resolucion]))
  const porClave = new Map()
  const sinClave = []
  const conflictos = new Set()
  for (const concepto of conceptosPieDocumento(datos)) {
    if (concepto.conceptoEstructural !== null || !concepto.material) continue
    const resolucion = resoluciones.get(concepto.claveConcepto)
    if (resolucion?.tipoResolucion !== 'TRIBUTO_SES'
      || !idPositivo(resolucion.tributoSesId) || !idPositivo(resolucion.tributosRolesID)) continue
    const tributoLogico = derivarTributoLogico(concepto)
    if (tributoLogico === null) {
      sinClave.push(concepto.claveConcepto)
      continue
    }
    const actual = {
      tributoLogico,
      tributoSesId: resolucion.tributoSesId,
      tributosRolesID: resolucion.tributosRolesID,
      conceptoOriginal: String(concepto.codigoObservado ?? concepto.descripcionObservada ?? '').trim(),
    }
    const previo = porClave.get(tributoLogico)
    if (previo && (previo.tributoSesId !== actual.tributoSesId || previo.tributosRolesID !== actual.tributosRolesID)) {
      conflictos.add(tributoLogico)
    } else if (!previo) {
      porClave.set(tributoLogico, actual)
    }
  }
  return {
    tributos: [...porClave.values()].filter((tributo) => !conflictos.has(tributo.tributoLogico)),
    sinClave,
    conflictos: [...conflictos],
  }
}

const aprenderPie = (datos) => {
  const resoluciones = new Map((datos?.resolucionesPieFactura ?? []).map((resolucion) => [resolucion.claveConcepto, resolucion]))
  const declaraciones = new Map()
  const motivos = []
  const declarar = (etiqueta, declaracion) => {
    const anterior = declaraciones.get(etiqueta)
    if (anterior === undefined) {
      declaraciones.set(etiqueta, declaracion)
    } else if (JSON.stringify(anterior) !== JSON.stringify(declaracion)) {
      motivos.push(motivo('PIE_DECISIONES_EN_CONFLICTO', etiqueta))
    }
  }

  const { conflictos } = tributosConfirmadosPortables(datos)
  for (const tributoLogico of conflictos) motivos.push(motivo('TRIBUTO_LOGICO_EN_CONFLICTO', tributoLogico))

  // Tributos posicionales materiales: su decisión confirmada, identificada por etiqueta.
  for (const concepto of conceptosPieDocumento(datos)) {
    if (concepto.conceptoEstructural !== null || !concepto.material) continue
    const resolucion = resoluciones.get(concepto.claveConcepto)
    if (concepto.etiqueta === '') {
      motivos.push(motivo('PIE_SIN_ETIQUETA', concepto.claveConcepto))
      continue
    }
    if (resolucion?.tipoResolucion === 'INFORMACION_ADICIONAL') {
      declarar(concepto.etiqueta, { etiqueta: concepto.etiqueta, requerido: false, clasificacion: 'INFORMACION_ADICIONAL' })
    } else if (resolucion?.tipoResolucion === 'ESTRUCTURAL') {
      declarar(concepto.etiqueta, {
        etiqueta: concepto.etiqueta, requerido: false, clasificacion: 'ESTRUCTURAL', conceptoEstructural: resolucion.conceptoEstructural,
      })
    } else if (resolucion?.tipoResolucion === 'TRIBUTO_SES'
      && idPositivo(resolucion.tributoSesId) && idPositivo(resolucion.tributosRolesID)) {
      const tributoLogico = derivarTributoLogico(concepto)
      if (tributoLogico === null || !PATRON_TRIBUTO_LOGICO.test(tributoLogico)) {
        motivos.push(motivo('TRIBUTO_SIN_CLAVE_LOGICA', concepto.etiqueta))
        continue
      }
      declarar(concepto.etiqueta, { etiqueta: concepto.etiqueta, requerido: false, clasificacion: 'TRIBUTO', tributoLogico })
    } else {
      motivos.push(motivo('PIE_SIN_DECISION_CONFIRMADA', concepto.etiqueta))
    }
  }

  // Apariciones observadas del pie: sólo la decisión que Review materializó en
  // interpretacionPieObservadoConfirmada asocia una etiqueta impresa con su clasificación.
  // conceptosPieObservados[].semantica (OCR) nunca es autoridad; la evidencia observada sólo sirve
  // para comprobar que la decisión sigue vigente. Una aparición sin importe material no se decide.
  const pieObservado = evaluarPieObservadoConfirmado(datos)
  if (pieObservado.estado === ESTADOS_DECISION_CONFIRMADA.AUSENTE) {
    // Documento histórico: sigue confirmado, pero la asociación etiqueta → concepto no está demostrada.
    motivos.push(motivo('PIE_OBSERVADO_SIN_INTERPRETACION_CONFIRMADA'))
  } else if (pieObservado.estado === ESTADOS_DECISION_CONFIRMADA.NO_VIGENTE) {
    motivos.push(motivo('PIE_OBSERVADO_INTERPRETACION_NO_VIGENTE', pieObservado.motivo))
  }
  const conceptosDocumento = new Map(conceptosPieDocumento(datos).map((concepto) => [concepto.claveConcepto, concepto]))
  const estructuralesObservados = new Map()
  for (const decision of pieObservado.conceptos) {
    const etiqueta = normalizarEncabezado(decision.etiquetaObservada)
    if (etiqueta === '') {
      motivos.push(motivo('PIE_SIN_ETIQUETA', decision.orden))
      continue
    }
    if (decision.clasificacion === 'ESTRUCTURAL') {
      // Un concepto estructural impreso con dos etiquetas distintas no identifica a ninguna.
      const previa = estructuralesObservados.get(decision.conceptoEstructural)
      if (previa !== undefined && previa !== etiqueta) {
        motivos.push(motivo('PIE_OBSERVADO_AMBIGUO', decision.conceptoEstructural))
        continue
      }
      estructuralesObservados.set(decision.conceptoEstructural, etiqueta)
      declarar(etiqueta, {
        etiqueta,
        requerido: decision.conceptoEstructural === 'TOTAL_COMPROBANTE',
        clasificacion: 'ESTRUCTURAL',
        conceptoEstructural: decision.conceptoEstructural,
      })
    } else if (decision.clasificacion === 'TRIBUTO') {
      // La identidad portable es la del tributo de Review vinculado, nunca su ID local.
      const tributoLogico = derivarTributoLogico(conceptosDocumento.get(decision.claveConcepto) ?? {})
      if (tributoLogico === null || !PATRON_TRIBUTO_LOGICO.test(tributoLogico)) {
        motivos.push(motivo('TRIBUTO_SIN_CLAVE_LOGICA', etiqueta))
        continue
      }
      declarar(etiqueta, { etiqueta, requerido: false, clasificacion: 'TRIBUTO', tributoLogico })
    } else {
      declarar(etiqueta, { etiqueta, requerido: false, clasificacion: 'INFORMACION_ADICIONAL' })
    }
  }
  const conceptos = [...declaraciones.values()].sort((a, b) => a.etiqueta.localeCompare(b.etiqueta))
  return { pie: { conceptos }, motivos }
}

// ── Pie v2 portable: sólo del vigente VERIFICADO que la confirmación R2 acaba de persistir ──
// Las reglas aprendidas deben reproducir EXACTAMENTE las decisiones confirmadas cuando se proyectan sobre
// el mismo documento (misma correspondencia por etiqueta y signo, mismas referencias): si no, el pie v2
// no se aprende de este documento. Nunca aprende de la compatibilidad v1 ni de una contingencia.
const aprenderPieV2 = (datos) => {
  const resultado = datos?.interpretacionPieV2?.vigente?.resultado
  if (resultado?.verificacionV2?.estado !== 'VERIFICADA') return null
  const { pieV2 } = aprenderPieV2DesdeResultado({ resultado, columnas: datos.estructuraColumnasDetalle ?? [] })
  if (pieV2 === null) return null
  const encabezados = new Map((datos.estructuraColumnasDetalle ?? []).map(({ ordenColumna, encabezadoObservado }) => [ordenColumna, encabezadoObservado]))
  const columnas = (datos.interpretacionColumnasDetalleConfirmada?.columnas ?? [])
    .filter(({ semantica }) => semantica !== 'NO_APLICA')
    .map(({ ordenColumna }) => ({ ordenColumna, encabezado: encabezados.get(ordenColumna) ?? null }))
  const { decisiones, noAplicadas } = proyectarPieV2Perfil({ seccion: pieV2, observaciones: resultado.observaciones, columnas })
  const confirmadas = new Map(resultado.observaciones.map(({ id, decision }) => [id, decision]))
  const reproduce = noAplicadas.length === 0 && decisiones.length === pieV2.observaciones.length
    && decisiones.every(({ id, decision }) => jsonCanonico(camposDecisionPieV2(decision)) === jsonCanonico(camposDecisionPieV2(confirmadas.get(id))))
  return reproduce ? pieV2 : null
}

// `omitirAprendizajeTributarioPieV1` (confirmación del pie v2): las resoluciones del pie del documento
// son la compatibilidad v1 de un resultado v2, así que el perfil NO aprende nada del pie de este
// documento (ni etiqueta → tributo ni la interpretación observada, que v2 no conserva). La sección del
// pie queda exactamente como estaba en el perfil activo (`pieConservado`) o AUSENTE (`null`) si no
// había perfil o no la tenía. Columnas, cantidad, reglas y asociación se aprenden igual y el perfil debe
// reproducir la ESTRUCTURA del documento; la sección del pie, que no se aprendió de este documento, no
// se le exige (un pie no aprendible no descarta las secciones seguras confirmadas por el operador).
// `pieV2Conservado`: sección pieV2 del perfil activo. Una confirmación v2 la reemplaza por lo aprendido del
// pie v2 confirmado de este documento (si es portable y reproducible); en cualquier otro caso se conserva
// tal cual (una confirmación v1 o un pie no aprendible no borran lo aprendido antes).
export const construirPerfilInterpretacionFacturaDesdeRevisionConfirmada = async ({
  datos,
  reglasEconomicas,
  cuitProveedor = null,
  omitirAprendizajeTributarioPieV1 = false,
  pieConservado = null,
  pieV2Conservado = null,
}) => {
  const alcance = evaluarAlcanceDocumento(datos)
  if (!alcance.enAlcance) return noAprendible([motivo('FUERA_DE_ALCANCE', alcance.motivo)])
  if (datos?.schemaVersion !== 'compras_documento_v2') return noAprendible([motivo('VERSION_DOCUMENTO_NO_SOPORTADA')])

  const cuit = cuitDelDocumento(datos)
  const motivos = []
  if (cuit === null) motivos.push(motivo('CUIT_AUSENTE'))
  else if (cuitProveedor != null && normalizarCuit(cuitProveedor) !== cuit) {
    motivos.push(motivo('CUIT_NO_COINCIDE_CON_PROVEEDOR'))
  }

  const columnas = aprenderColumnas(datos)
  const cantidad = aprenderCantidad(datos)
  const reglas = aprenderReglas(reglasEconomicas)
  const asociacion = aprenderAsociacion(datos)
  const pieV2 = (omitirAprendizajeTributarioPieV1 ? aprenderPieV2(datos) : null) ?? pieV2Conservado
  const pie = omitirAprendizajeTributarioPieV1
    ? { pie: structuredClone(pieConservado ?? null), motivos: [] }
    : aprenderPie(datos)
  motivos.push(...columnas.motivos, ...pie.motivos)
  for (const parte of [cantidad, reglas, asociacion]) if (parte.motivo) motivos.push(parte.motivo)
  if (motivos.length > 0) return noAprendible(motivos)

  let perfil
  try {
    perfil = validarYNormalizarPerfil({
      version: VERSION_CONTRATO_INTERPRETACION_FACTURA,
      categoria: CATEGORIA_FACTURA,
      proveedor: { cuit },
      columnas: columnas.columnas,
      cantidad: cantidad.cantidad,
      reglas: reglas.reglas,
      asociacionRenglones: { estrategia: asociacion.estrategia },
      pie: pie.pie,
      ...(pieV2 == null ? {} : { pieV2 }),
    })
  } catch (error) {
    if (!(error instanceof InterpretacionFacturaError)) throw error
    return noAprendible([motivo('PERFIL_INVALIDO', { codigo: error.codigo, motivos: error.motivos })])
  }
  // El perfil aprendido debe reconocer, al menos, el documento del que se aprendió: completo si el pie
  // se aprendió de él; sólo la estructura si el pie no se aprendió de este documento.
  const compatibilidad = evaluarCompatibilidadPerfil(perfil, datos)
  const reproducido = omitirAprendizajeTributarioPieV1
    ? compatibilidad.secciones?.estructura
    : compatibilidad
  if (reproducido?.estado !== ESTADOS_COMPATIBILIDAD.COMPATIBLE) {
    return noAprendible([motivo('PERFIL_NO_REPRODUCE_DOCUMENTO', reproducido?.motivos ?? compatibilidad.motivos)])
  }
  return { estado: 'APRENDIBLE', perfil }
}
