import { claveEquivalencia, evaluarAmbito } from './adaptadorCondicionesDerivaciones.js'
import { extraerCatalogoDerivaciones, idDerivacion, jsonCanonico, sha256 } from './catalogoDerivacionesIntegral3.js'
import { prepararCondicionesJs } from './condicionesJsLaboratorioIa.js'
import { proyectarAIntegral3 } from './contratoIntegral4LaboratorioIa.js'
import { VERSION_RESPUESTA_INTEGRAL_5, validarRespuestaIntegral5 } from './contratoIntegral5LaboratorioIa.js'
import { convertirASes } from './conversionSesIntegral5.js'
import { adaptarParaEjecucionIntegral5 } from './evaluacionIntegral5LaboratorioIa.js'
import { trasladarDerivacion } from '../../src/domain/laboratorioIa/ejecutorDerivaciones.js'

// Laboratorio IA — conservación y reutilización experimental de las reglas que GPT-6 Astra propuso en INTEGRAL_5.
// Puro y aislado: no lee ni escribe archivos, no llama a la IA ni participa de Review V2. Reutiliza literalmente las
// fórmulas y condiciones de la respuesta; la selección, la aritmética y la conversión SES delegan en los módulos ya
// usados por el evaluador histórico.

export const VERSION_REPOSITORIO_REGLAS_INTEGRAL_5 = 'LABORATORIO_IA_REPOSITORIO_REGLAS_INTEGRAL_5_1'
export const VERSION_CONFIRMACION_REGLAS_INTEGRAL_5 = 'LABORATORIO_IA_CONFIRMACION_REGLAS_INTEGRAL_5_1'
export const VERSION_REUTILIZACION_REGLAS_INTEGRAL_5 = 'LABORATORIO_IA_REUTILIZACION_REGLAS_INTEGRAL_5_1'

// Cierre mínimo real de dependencias para cantidad física y costo unitario físico.
// precioDocumental, descuento y unidadesPorBulto son lecturas informadas por la IA, pero ninguna de las fórmulas
// conservadas las usa como VALOR_DERIVADO. IVA e impuesto interno tampoco intervienen en este cierre.
export const MAGNITUDES_CANDIDATAS_INTEGRAL_5 = Object.freeze([
  'cantidadDocumental',
  'cantidadFisica',
  'netoLinea',
  'costoUnitarioFisico',
])

const RENOMBRES_EJECUCION = Object.freeze({ cantidadFisica: 'cantidadSes', costoUnitarioFisico: 'precioCostoUnitarioSes' })
const RENOMBRES_INFORME = Object.freeze(Object.fromEntries(Object.entries(RENOMBRES_EJECUCION).map(([origen, destino]) => [destino, origen])))
const ORIGENES_CON_VALOR_EJECUTABLE = new Set(['CONSTANTE', 'DESCRIPCION_DOCUMENTAL', 'OTRA'])

const objetivoOriginal = (numeroLinea, derivacion) => ({
  numeroLinea,
  componente: derivacion.componente,
  ordenDescuento: derivacion.componente === 'descuento' ? derivacion.ordenDescuento : null,
})
const objetivoEjecucion = (numeroLinea, derivacion) => ({
  numeroLinea,
  componente: RENOMBRES_EJECUCION[derivacion.componente] ?? derivacion.componente,
  ordenDescuento: derivacion.componente === 'descuento' ? derivacion.ordenDescuento : null,
})
const destinoInforme = (destino) => RENOMBRES_INFORME[destino] ?? destino

const referenciasNormalizadas = (items, numeroLinea) => trasladarDerivacion({ operandos: structuredClone(items ?? []) }, { desde: numeroLinea, hacia: 1 }).operandos
  .map(({ identificador, origen, referencia, magnitud, tipo, valor }) => ({
    identificador,
    origen,
    referencia,
    magnitud,
    tipo,
    ...(ORIGENES_CON_VALOR_EJECUTABLE.has(origen) ? { valor } : {}),
  }))
  .sort((a, b) => a.identificador.localeCompare(b.identificador))

const nucleoEjecutable = ({ original, ejecucion, catalogada, numeroLinea }) => ({
  magnitud: original.componente,
  tipo: original.tipo,
  formulaOriginal: original.formula ?? null,
  formulaEjecucion: claveEquivalencia(trasladarDerivacion(catalogada.derivacion, { desde: numeroLinea, hacia: 1 })),
  operandos: referenciasNormalizadas(ejecucion.operandos, numeroLinea),
  condicionJsOriginal: original.condicionJs ?? null,
  datosCondicion: referenciasNormalizadas(ejecucion.datosCondicion, numeroLinea),
})

const dependenciasDe = (derivacion) => [...new Set([...(derivacion.operandos ?? []), ...(derivacion.datosCondicion ?? [])]
  .filter(({ origen }) => origen === 'VALOR_DERIVADO')
  .map(({ referencia }) => referencia?.claveConcepto != null
    ? `PIE.${referencia.claveConcepto}`
    : referencia?.componente === 'descuento'
      ? `descuento.${referencia.ordenDescuento}`
      : referencia?.componente)
  .filter(Boolean))].sort()

const criteriosPorId = (evaluacion) => new Map((evaluacion?.criterios?.porDerivacion ?? []).map((item) => [item.id, item]))

const nucleoRegla = (regla) => ({
  version: regla.version,
  magnitud: regla.magnitud,
  formulaOriginal: regla.formulaOriginal,
  condicionJsOriginal: regla.condicionJsOriginal,
  variables: regla.variables,
  dependencias: regla.dependencias,
  derivacionOriginal: regla.derivacionOriginal,
  instanciaRepresentante: regla.instanciaRepresentante,
  instanciasOrigen: regla.instanciasOrigen,
  estadoValidacion: regla.estadoValidacion,
})

const huellaRepositorio = (repositorio) => sha256(jsonCanonico({
  version: repositorio.version,
  procedencia: repositorio.procedencia,
  formatoDocumental: repositorio.formatoDocumental,
  controlesFiscales: repositorio.controlesFiscales,
  reglas: repositorio.reglas.map(({ id, huella }) => [id, huella]).sort(([a], [b]) => a.localeCompare(b)),
}))

const idRegla = (magnitud, firma) => `I5.${magnitud}.${sha256(firma).slice(0, 16)}`
const cuitNormalizado = (valor) => String(valor ?? '').replace(/\D/g, '') || null
const huellaFormatoEntrada = (entrada) => sha256(jsonCanonico((entrada?.observadoEnDocumento?.columnas ?? []).map(({ ordenColumna, encabezadoImpreso, columnaEconomica }) => ({ ordenColumna, encabezadoImpreso, columnaEconomica }))))

const compatibilidadConProcedencia = (repositorio, entrada) => {
  const comprobante = entrada?.observadoEnDocumento?.comprobante ?? {}
  const origen = repositorio.procedencia?.comprobanteOrigen ?? {}
  const motivos = []
  const cuitOrigen = cuitNormalizado(repositorio.procedencia?.proveedor?.cuit)
  const cuitEntrada = cuitNormalizado(comprobante.proveedorImpreso?.cuit)
  if (cuitOrigen != null && cuitEntrada !== cuitOrigen) motivos.push('PROVEEDOR_DISTINTO')
  if (origen.tipo != null && comprobante.tipo !== origen.tipo) motivos.push('TIPO_DOCUMENTAL_DISTINTO')
  if (origen.letra != null && comprobante.letra !== origen.letra) motivos.push('LETRA_DOCUMENTAL_DISTINTA')
  if (huellaFormatoEntrada(entrada) !== repositorio.formatoDocumental?.huella) motivos.push('ESTRUCTURA_COLUMNAS_DISTINTA')
  return { compatible: motivos.length === 0, motivos }
}

export function construirRepositorioReglasIntegral5({ entrada, respuesta, evaluacion, evidencia }) {
  const esquema = validarRespuestaIntegral5(respuesta)
  if (!esquema.valida) throw new Error(`Respuesta INTEGRAL_5 inválida: ${esquema.errores.join('; ')}`)
  if (evaluacion?.evaluada !== true) throw new Error('La evaluación histórica de INTEGRAL_5 no está disponible o no fue completada')
  const fixtureTecnico = evidencia?.tipoFuente === 'FIXTURE_TECNICO'
  if (!fixtureTecnico && (evaluacion?.matematica?.resumen?.evaluadas !== 110 || evaluacion?.matematica?.resumen?.exactas !== 110)) {
    throw new Error('La evaluación histórica no acredita las 110 derivaciones exactas de INTEGRAL_5')
  }

  const { respuestaEjecucion } = adaptarParaEjecucionIntegral5({ entrada, respuesta })
  const proyectada = proyectarAIntegral3(respuestaEjecucion)
  const extraido = extraerCatalogoDerivaciones(proyectada)
  if (!extraido.valido) throw new Error(`No se pudo extraer el catálogo histórico: ${extraido.errores.join('; ')}`)
  const catalogoPorId = new Map(extraido.catalogo.derivaciones.map((item) => [item.id, item]))
  const evaluacionPorId = criteriosPorId(evaluacion)
  const ejecucionPorLinea = new Map(respuestaEjecucion.renglones.map((renglon) => [renglon.numeroLinea, renglon]))

  const instancias = []
  for (const renglon of respuesta.renglones) {
    const renglonEjecucion = ejecucionPorLinea.get(renglon.numeroLinea)
    for (let indice = 0; indice < renglon.derivaciones.length; indice += 1) {
      const original = renglon.derivaciones[indice]
      if (!MAGNITUDES_CANDIDATAS_INTEGRAL_5.includes(original.componente)) continue
      const ejecucion = renglonEjecucion.derivaciones[indice]
      const originalId = idDerivacion(objetivoOriginal(renglon.numeroLinea, original))
      const ejecucionId = idDerivacion(objetivoEjecucion(renglon.numeroLinea, original))
      const catalogada = catalogoPorId.get(ejecucionId)
      if (catalogada == null) throw new Error(`No se encontró ${ejecucionId} en el catálogo ejecutable`)
      const nucleo = nucleoEjecutable({ original, ejecucion, catalogada, numeroLinea: renglon.numeroLinea })
      instancias.push({
        originalId,
        ejecucionId,
        numeroLinea: renglon.numeroLinea,
        original,
        nucleo,
        firma: jsonCanonico(nucleo),
        huellaDerivacion: catalogada.huella,
        criterios: evaluacionPorId.get(originalId) ?? null,
      })
    }
  }

  const grupos = new Map()
  for (const instancia of instancias) grupos.set(instancia.firma, [...(grupos.get(instancia.firma) ?? []), instancia])
  const reglas = [...grupos.entries()].map(([firma, grupo]) => {
    grupo.sort((a, b) => a.originalId.localeCompare(b.originalId, 'es', { numeric: true }))
    const representante = grupo[0]
    const tecnicamenteEjecutable = grupo.every(({ criterios }) => criterios?.N2 === true)
    const verificadaEnFacturaOriginal = grupo.every(({ criterios }) => criterios?.N1 === true && criterios?.N3 === true)
    const regla = {
      id: idRegla(representante.original.componente, firma),
      version: 1,
      magnitud: representante.original.componente,
      formulaOriginal: representante.original.formula ?? null,
      condicionJsOriginal: representante.original.condicionJs ?? null,
      variables: {
        operandos: structuredClone(representante.original.operandos ?? []),
        datosCondicion: structuredClone(representante.original.datosCondicion ?? []),
      },
      dependencias: dependenciasDe(representante.original),
      derivacionOriginal: structuredClone(representante.original),
      instanciaRepresentante: { derivacionId: representante.originalId, numeroLinea: representante.numeroLinea },
      instanciasOrigen: grupo.map(({ originalId, numeroLinea, huellaDerivacion, criterios }) => ({
        derivacionId: originalId,
        numeroLinea,
        huellaDerivacion,
        N1: criterios?.N1 ?? null,
        N2: criterios?.N2 ?? null,
        N3: criterios?.N3 ?? null,
      })),
      estadoValidacion: {
        tecnicamenteEjecutable,
        verificadaEnFacturaOriginal,
        confirmadaPorOperador: false,
        habilitadaParaReutilizacion: false,
        reutilizadaEnEntradaSintetica: false,
        validadaEnOtraFacturaReal: false,
      },
    }
    regla.huella = sha256(jsonCanonico(nucleoRegla(regla)))
    return regla
  }).sort((a, b) => a.id.localeCompare(b.id))

  const comprobante = entrada?.observadoEnDocumento?.comprobante ?? {}
  const repositorio = {
    version: VERSION_REPOSITORIO_REGLAS_INTEGRAL_5,
    procedencia: {
      experimento: VERSION_RESPUESTA_INTEGRAL_5,
      respuestaId: evidencia?.respuestaId ?? null,
      huellaArchivoRespuesta: evidencia?.huellaArchivoRespuesta ?? null,
      tipoFuente: fixtureTecnico ? 'FIXTURE_TECNICO' : 'RESPUESTA_IA_REAL',
      proveedor: structuredClone(comprobante.proveedorImpreso ?? null),
      comprobanteOrigen: {
        tipo: comprobante.tipo ?? null,
        letra: comprobante.letra ?? null,
        puntoVenta: comprobante.puntoVenta ?? null,
        numero: comprobante.numero ?? null,
      },
      documentoId: entrada?.confirmadoPorOperador?.documentoId ?? null,
      fuenteUnica: true,
    },
    formatoDocumental: {
      alcance: 'MISMO_PROVEEDOR_Y_FORMATO_DOCUMENTAL',
      columnas: (entrada?.observadoEnDocumento?.columnas ?? []).map(({ ordenColumna, encabezadoImpreso, columnaEconomica }) => ({ ordenColumna, encabezadoImpreso, columnaEconomica })),
      huella: huellaFormatoEntrada(entrada),
      identificacionAutomaticaImplementada: false,
    },
    estado: 'CANDIDATAS_VERIFICADAS_NO_CONFIRMADAS',
    instanciasHistoricasIncluidas: instancias.length,
    reglas,
    controlesFiscales: {
      conservadosEnEvidenciaHistorica: true,
      evaluacionHistorica: {
        estado: evaluacion?.conciliacion?.estado ?? null,
        resumen: structuredClone(evaluacion?.conciliacion?.resumen ?? null),
      },
      alicuotaIvaMaestraEsDatoSes: true,
      reglasIvaIncluidas: false,
      reglasImpuestoInternoIncluidas: false,
    },
    limites: {
      confirmacionRealRegistrada: false,
      reutilizacionRealDemostrada: false,
      persistenciaProductiva: false,
    },
  }
  repositorio.huella = huellaRepositorio(repositorio)
  return repositorio
}

export function verificarRepositorioReglasIntegral5(repositorio) {
  const errores = []
  if (repositorio?.version !== VERSION_REPOSITORIO_REGLAS_INTEGRAL_5) errores.push('versión de repositorio desconocida')
  const ids = new Set()
  for (const regla of repositorio?.reglas ?? []) {
    if (ids.has(regla.id)) errores.push(`${regla.id}: identificador repetido`)
    ids.add(regla.id)
    const actual = sha256(jsonCanonico(nucleoRegla(regla)))
    if (actual !== regla.huella) errores.push(`${regla.id}: la regla no coincide con su huella`)
    if (regla.derivacionOriginal?.formula !== regla.formulaOriginal) errores.push(`${regla.id}: la fórmula original no coincide`)
    if (regla.derivacionOriginal?.condicionJs !== regla.condicionJsOriginal) errores.push(`${regla.id}: la condición original no coincide`)
  }
  const actual = repositorio == null ? null : huellaRepositorio(repositorio)
  if (actual !== repositorio?.huella) errores.push('la huella del repositorio no coincide')
  return { integro: errores.length === 0, errores, huellaActual: actual }
}

export function crearConfirmacionFixtureSintetica(repositorio, { id = 'confirmacion-fixture-sintetico', reglas = null } = {}) {
  const verificacion = verificarRepositorioReglasIntegral5(repositorio)
  if (!verificacion.integro) throw new Error(`Repositorio inválido: ${verificacion.errores.join('; ')}`)
  const ids = new Set(reglas ?? repositorio.reglas.map(({ id: reglaId }) => reglaId))
  const inexistentes = [...ids].filter((reglaId) => !repositorio.reglas.some(({ id: existente }) => existente === reglaId))
  if (inexistentes.length > 0) throw new Error(`Reglas inexistentes en la confirmación fixture: ${inexistentes.join(', ')}`)
  return {
    version: VERSION_CONFIRMACION_REGLAS_INTEGRAL_5,
    id,
    tipo: 'FIXTURE_SINTETICO',
    advertencia: 'No representa una confirmación real del operador ni habilita aprendizaje productivo.',
    huellaRepositorio: repositorio.huella,
    confirmaciones: repositorio.reglas.filter(({ id: reglaId }) => ids.has(reglaId)).map(({ id: reglaId, huella }) => ({
      reglaId,
      huellaRegla: huella,
      estado: 'CONFIRMADA_EN_FIXTURE_SINTETICO',
    })),
  }
}

const reglasConfirmadas = (repositorio, confirmacion) => {
  if (confirmacion == null) return { ids: new Set(), errores: [] }
  const errores = []
  if (confirmacion.version !== VERSION_CONFIRMACION_REGLAS_INTEGRAL_5) errores.push('versión de confirmación desconocida')
  if (!['FIXTURE_SINTETICO', 'OPERADOR'].includes(confirmacion.tipo)) errores.push('tipo de confirmación desconocido')
  if (confirmacion.huellaRepositorio !== repositorio.huella) errores.push('la confirmación pertenece a otro repositorio')
  const porId = new Map(repositorio.reglas.map((regla) => [regla.id, regla]))
  const ids = new Set()
  for (const item of confirmacion.confirmaciones ?? []) {
    const regla = porId.get(item.reglaId)
    if (regla == null) errores.push(`${item.reglaId}: regla inexistente`)
    else if (item.huellaRegla !== regla.huella) errores.push(`${item.reglaId}: huella de regla incorrecta`)
    else if (confirmacion.tipo === 'FIXTURE_SINTETICO' && item.estado !== 'CONFIRMADA_EN_FIXTURE_SINTETICO') errores.push(`${item.reglaId}: estado incompatible con el fixture sintético`)
    else if (confirmacion.tipo === 'OPERADOR' && item.estado !== 'CONFIRMADA_POR_OPERADOR') errores.push(`${item.reglaId}: estado incompatible con la confirmación del operador`)
    else ids.add(item.reglaId)
  }
  return { ids, errores }
}

const respuestaReducida = (repositorio) => {
  const porLinea = new Map()
  const reglaPorIdEjecucion = new Map()
  for (const regla of repositorio.reglas) {
    const linea = regla.instanciaRepresentante.numeroLinea
    const derivacion = structuredClone(regla.derivacionOriginal)
    porLinea.set(linea, [...(porLinea.get(linea) ?? []), derivacion])
    reglaPorIdEjecucion.set(idDerivacion(objetivoEjecucion(linea, derivacion)), regla)
  }
  return {
    respuesta: {
      version: VERSION_RESPUESTA_INTEGRAL_5,
      renglones: [...porLinea].sort(([a], [b]) => a - b).map(([numeroLinea, derivaciones]) => ({ numeroLinea, derivaciones })),
      pie: { derivaciones: [] },
    },
    reglaPorIdEjecucion,
  }
}

const maestroEn = (entrada, numeroLinea) => (entrada?.conocidoPorSes?.articulosPorRenglon ?? []).find((item) => item.numeroLinea === numeroLinea)?.maestro ?? null

export function evaluarReutilizacionReglasIntegral5({ repositorio, confirmacion = null, entrada, numeroLinea }) {
  const antes = jsonCanonico({ repositorio, confirmacion, entrada })
  const integridad = verificarRepositorioReglasIntegral5(repositorio)
  if (!integridad.integro) throw new Error(`Repositorio inválido: ${integridad.errores.join('; ')}`)
  const confirmadas = reglasConfirmadas(repositorio, confirmacion)
  if (confirmadas.errores.length > 0) throw new Error(`Confirmación inválida: ${confirmadas.errores.join('; ')}`)
  const compatibilidad = compatibilidadConProcedencia(repositorio, entrada)
  if (!compatibilidad.compatible) {
    return {
      version: VERSION_REUTILIZACION_REGLAS_INTEGRAL_5,
      estado: 'PENDIENTE',
      numeroLinea,
      compatibilidad,
      confirmacion: { tipo: confirmacion?.tipo ?? null, reglasHabilitadas: 0, esFixtureSintetico: confirmacion?.tipo === 'FIXTURE_SINTETICO' },
      destinos: [],
      reglasSeleccionadas: [],
      reglasDescartadas: [],
      pendientes: [{ destino: 'REUTILIZACION', motivo: `entrada fuera de la procedencia y formato del catálogo: ${compatibilidad.motivos.join(', ')}` }],
      contradicciones: [],
      datosNoDisponibles: [],
      resultadosEconomicos: { cantidadFisica: null, netoLinea: null, costoUnitarioFisico: null },
      conversionSes: null,
      entradasIntactas: antes === jsonCanonico({ repositorio, confirmacion, entrada }),
      limites: { confirmacionReal: confirmacion?.tipo === 'OPERADOR', reutilizacionSintetica: confirmacion?.tipo === 'FIXTURE_SINTETICO', validadaEnOtraFacturaReal: false },
    }
  }

  const { respuesta, reglaPorIdEjecucion } = respuestaReducida(repositorio)
  const { entradaEjecucion, respuestaEjecucion } = adaptarParaEjecucionIntegral5({ entrada, respuesta })
  const proyectada = proyectarAIntegral3(respuestaEjecucion)
  const extraido = extraerCatalogoDerivaciones(proyectada)
  if (!extraido.valido) throw new Error(`No se pudo preparar el catálogo reutilizable: ${extraido.errores.join('; ')}`)
  const reglaPorCatalogo = new Map([...reglaPorIdEjecucion].map(([id, regla]) => [id, regla]))
  const habilitadas = new Set([...reglaPorCatalogo].filter(([, regla]) => confirmadas.ids.has(regla.id)).map(([id]) => id))
  const preparado = prepararCondicionesJs({ catalogo: extraido.catalogo, respuesta: respuestaEjecucion })
  const evaluacion = evaluarAmbito({ preparado, entrada: entradaEjecucion, ambito: { numeroLinea }, candidatas: ({ id }) => habilitadas.has(id) })
  const destinos = evaluacion.destinos.map((resultado) => ({
    ...resultado,
    destino: destinoInforme(resultado.destino),
    derivacionId: resultado.derivacionId == null ? null : reglaPorCatalogo.get(resultado.derivacionId)?.id ?? resultado.derivacionId,
    derivacionesEquivalentes: (resultado.derivacionesEquivalentes ?? []).map((id) => reglaPorCatalogo.get(id)?.id ?? id),
    condiciones: Object.fromEntries(Object.entries(resultado.condiciones ?? {}).map(([id, estado]) => [reglaPorCatalogo.get(id)?.id ?? id, estado])),
    descartadas: (resultado.descartadas ?? []).map((item) => ({ ...item, derivacionId: reglaPorCatalogo.get(item.derivacionId)?.id ?? item.derivacionId })),
  }))
  const porDestino = new Map(destinos.map((item) => [item.destino, item]))
  const contradicciones = destinos.filter(({ estado }) => estado === 'CONTRADICCION')
  const pendientes = destinos.filter(({ estado }) => ['PENDIENTE', 'SIN_CANDIDATAS'].includes(estado))
  const seleccionadas = destinos.filter(({ estado }) => estado === 'APLICADA').map(({ destino, derivacionId, valor }) => ({ destino, reglaId: derivacionId, valor }))
  const descartadas = destinos.flatMap(({ destino, condiciones }) => Object.entries(condiciones).filter(([, estado]) => estado === 'FALSA').map(([reglaId]) => ({ destino, reglaId, motivo: 'CONDICION_FALSA' })))

  const pendientesPorDestino = new Set(pendientes.map(({ destino }) => destino))
  const datosNoDisponibles = preparado.registro.flatMap(({ derivacionId, datos }) => {
    const regla = reglaPorCatalogo.get(derivacionId)
    if (regla == null || !pendientesPorDestino.has(regla.magnitud)) return []
    return Object.entries(datos).filter(([, valor]) => valor == null).map(([identificador]) => ({ destino: regla.magnitud, reglaId: regla.id, identificador }))
  }).filter((item, indice, lista) => lista.findIndex((otro) => jsonCanonico(otro) === jsonCanonico(item)) === indice)

  const cantidad = porDestino.get('cantidadFisica')
  const costo = porDestino.get('costoUnitarioFisico')
  const maestro = maestroEn(entradaEjecucion, numeroLinea)
  const conversionSes = maestro?.disponible === true
    ? convertirASes({ cantidadFisica: cantidad?.estado === 'APLICADA' ? cantidad.valor : null, costoUnitarioFisico: costo?.estado === 'APLICADA' ? costo.valor : null, unidadesPorPackVenta: maestro.unidadesPorPackVenta })
    : {
        unidadesPorPackVenta: null,
        packVentaEfectivo: null,
        packVentaNullComoUno: false,
        cantidadSes: { estado: 'NO_CONVERTIBLE', motivo: 'MAESTRO_NO_DISPONIBLE', valor: null },
        precioCostoUnitarioSes: { estado: 'NO_CONVERTIBLE', motivo: 'MAESTRO_NO_DISPONIBLE', valor: null },
      }
  const estado = contradicciones.length > 0
    ? 'CONTRADICCION'
    : cantidad?.estado === 'APLICADA' && costo?.estado === 'APLICADA'
      ? 'APLICADO'
      : 'PENDIENTE'

  return {
    version: VERSION_REUTILIZACION_REGLAS_INTEGRAL_5,
    estado,
    numeroLinea,
    compatibilidad,
    confirmacion: {
      tipo: confirmacion?.tipo ?? null,
      reglasHabilitadas: habilitadas.size,
      esFixtureSintetico: confirmacion?.tipo === 'FIXTURE_SINTETICO',
    },
    destinos,
    reglasSeleccionadas: seleccionadas,
    reglasDescartadas: descartadas,
    pendientes: pendientes.map(({ destino, motivo }) => ({ destino, motivo })),
    contradicciones: contradicciones.map(({ destino, motivo }) => ({ destino, motivo })),
    datosNoDisponibles,
    resultadosEconomicos: {
      cantidadFisica: cantidad?.estado === 'APLICADA' ? cantidad.valor : null,
      netoLinea: porDestino.get('netoLinea')?.estado === 'APLICADA' ? porDestino.get('netoLinea').valor : null,
      costoUnitarioFisico: costo?.estado === 'APLICADA' ? costo.valor : null,
    },
    conversionSes,
    entradasIntactas: antes === jsonCanonico({ repositorio, confirmacion, entrada }),
    limites: {
      confirmacionReal: confirmacion?.tipo === 'OPERADOR',
      reutilizacionSintetica: confirmacion?.tipo === 'FIXTURE_SINTETICO',
      validadaEnOtraFacturaReal: false,
    },
  }
}
