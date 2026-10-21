// Experimento AISLADO de autocorrección económica sobre Baidist Factura A 0013-00044198 (ver
// docs/01-Backend/08-Investigacion-IA-Contextual-Review-V2.md, sección 12). Fuera del flujo
// productivo: no modifica el Wizard, servicios, rutas ni la factura; no confirma, no aprende y no
// escribe en PostgreSQL (el acceso a la base pasa por una guarda de sólo lectura que aborta ante
// cualquier escritura). La única escritura es el JSON local de resultados de esta carpeta.
//
// Modos:
//   node autocorreccionEconomiaBaidist.js                       preparación (sin API): snapshot, consulta,
//                                                               auditorías y evaluación externa de control
//   node autocorreccionEconomiaBaidist.js --simular             ciclo completo con respuestas guionadas
//                                                               (sin API) para validar la mecánica
//   node autocorreccionEconomiaBaidist.js --ejecutar --confirmo-llamadas-reales
//                                                               hasta DOS inferencias reales con OpenAI
//   [--precio-entrada-usd-millon N --precio-salida-usd-millon M] estimación de costo (opcional)
//
// Reutiliza el camino productivo de la etapa ECONOMIA: contrato del payload (validarPayloadEtapa),
// documento base sin decisiones (prepararDocumentoEtapa), evidencia (construirEvidenciaEtapa), esquema e
// instrucciones de la etapa, cliente OpenAI (store:false, maxRetries:0, stream) y verificación SES
// (verificarRespuestaEtapa: proyectarReglas → prepararResolucionesEconomicasConMaestros → ajuste →
// conciliarEconomiaDocumentoCompras). La fórmula confirmada del documento sólo se lee en la fase final
// de evaluación externa, después de las inferencias.
import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import Decimal from 'decimal.js'
import dotenv from 'dotenv'

import { obtenerOpenAIEtapasConfig } from '../../src/config/openaiEtapasConfig.js'
import { crearClienteOpenAIContextual } from '../../src/services/clienteOpenAIContextual.js'
import { obtenerTextoEstructurado } from '../../src/services/interpretacionEconomicaContextualService.js'
import {
  ESQUEMAS_ETAPA,
  INSTRUCCIONES_ETAPA,
  NOMBRES_ESQUEMA_ETAPA,
  construirEvidenciaEtapa,
} from '../../src/services/interpretacionEtapasReviewService.js'
import { consumirStreamRespuestaOpenAI, crearPlazoTotal } from '../../src/services/streamRespuestaOpenAI.js'
import {
  decisionesOperadorEtapa,
  maestrosEtapa,
  prepararDocumentoEtapa,
  respuestaEtapaValida,
  validarPayloadEtapa,
  verificarRespuestaEtapa,
} from '../../src/services/verificacionEtapasReviewService.js'

const directorioScript = path.dirname(fileURLToPath(import.meta.url))
const backendRoot = path.resolve(directorioScript, '../..')

export const FACTURA = Object.freeze({ puntoVenta: 13, numero: 44198 })
const RAZON_SOCIAL_ESPERADA = /\bBAI\b/i
export const MAX_INFERENCIAS = 2
const PREFIJO_RESULTADO = 'resultado-baidist-autocorreccion-'
// Cota de ajuste por renglón: la de verificarEconomia (verificacionEtapasReviewService.js), replicada sólo
// para INFORMAR la tolerancia por línea (la decisión la toma la verificación productiva).
const PRECISION_UNITARIA = '0.000001'
const REDONDEO_NETO = '0.01'

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')
const canonico = (valor) => JSON.stringify(valor, (_clave, contenido) => (
  contenido && typeof contenido === 'object' && !Array.isArray(contenido)
    ? Object.fromEntries(Object.keys(contenido).sort().map((clave) => [clave, contenido[clave]]))
    : contenido
))

// ═════════════ Guarda de sólo lectura ═════════════
// Envuelve un cliente Prisma: sólo deja pasar lecturas; cualquier otra operación se registra y aborta.
const LECTURAS = new Set(['findMany', 'findFirst', 'findUnique', 'count'])
export const crearGuardaSoloLectura = () => {
  const intentosEscritura = []
  const envolver = (cliente, nombre) => new Proxy(cliente, {
    get: (objetivo, propiedad) => {
      if (propiedad === '$disconnect') return objetivo.$disconnect.bind(objetivo)
      if (typeof propiedad !== 'string' || propiedad === 'then') return undefined
      if (propiedad.startsWith('$')) {
        return () => { intentosEscritura.push(`${nombre}.${propiedad}`); throw new Error(`ESCRITURA_PROHIBIDA ${nombre}.${propiedad}`) }
      }
      const modelo = objetivo[propiedad]
      return new Proxy({}, {
        get: (_vacio, metodo) => {
          if (typeof metodo !== 'string' || metodo === 'then') return undefined
          if (LECTURAS.has(metodo)) return (...args) => modelo[metodo](...args)
          return () => { intentosEscritura.push(`${nombre}.${propiedad}.${metodo}`); throw new Error(`ESCRITURA_PROHIBIDA ${nombre}.${propiedad}.${metodo}`) }
        },
      })
    },
  })
  return { intentosEscritura, envolver }
}

// WinDev sólo por GET (fichas de artículo y catálogo de IVA).
const fetchSoloGet = (fetchImpl) => async (url, opciones = {}) => {
  if ((opciones.method ?? 'GET').toUpperCase() !== 'GET') throw new Error('ESCRITURA_PROHIBIDA windev')
  return fetchImpl(url, { ...opciones, method: 'GET' })
}

// ═════════════ Localización (sólo lectura) ═════════════
const urlWinDev = (windevApiUrl, segmentos) => {
  const url = new URL(windevApiUrl)
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/apicompras/articulos/${segmentos.map((s) => encodeURIComponent(s)).join('/')}`
  return url.toString()
}

const localizarDocumento = async ({ guarda, exigirWinDev = false }) => {
  dotenv.config({ path: path.join(backendRoot, '.env'), quiet: true })
  const { default: prismaGlobalReal } = await import('../../src/config/prismaGlobal.js')
  const { obtenerPrismaEmpresa, desconectarPrismasEmpresa } = await import('../../src/config/prismaEmpresaManager.js')
  const { fetchWinDev } = await import('../../src/services/windevHttp.js')
  const { obtenerTiposIva } = await import('../../src/services/ivaTiposService.js')
  const prismaGlobal = guarda.envolver(prismaGlobalReal, 'SES_GLOBAL')
  const fetchGet = fetchSoloGet(fetchWinDev)
  try {
    const empresas = await prismaGlobal.sesEmpresa.findMany({
      where: { activa: true }, select: { razonSocial: true, postgresDatabase: true, windevApiUrl: true },
    })
    const hallazgos = []
    for (const empresa of empresas) {
      const db = guarda.envolver(obtenerPrismaEmpresa(empresa.postgresDatabase), empresa.postgresDatabase)
      const documentos = await db.compras_documentos.findMany({
        where: { AND: [
          { datos_json: { path: ['encabezado', 'puntoVenta'], equals: FACTURA.puntoVenta } },
          { datos_json: { path: ['encabezado', 'numero'], equals: FACTURA.numero } },
        ] },
        select: { id: true, estado: true, datos_json: true, json_schema_version: true },
      })
      for (const documento of documentos) {
        if (RAZON_SOCIAL_ESPERADA.test(documento.datos_json?.proveedorExtraido?.razonSocial ?? '')) hallazgos.push({ empresa, db, documento })
      }
    }
    if (hallazgos.length !== 1) throw new Error(`Se esperaba un único documento Baidist y se encontraron ${hallazgos.length}`)
    const [{ empresa, db, documento }] = hallazgos
    const datos = documento.datos_json
    const proveedorId = datos.proveedorResuelto?.proveedorId
    const proveedor = await db.compras_proveedores.findUnique({ where: { id: proveedorId }, select: { hfsql_proveedores_id: true } })
    const articulos = datos.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO' && linea.resolucionArticulo?.estado === 'RESUELTO')
    const ids = [...new Set(articulos.map((linea) => linea.resolucionArticulo.articuloId))]
    // Maestros para el evaluador: la misma selección que cargarMaestrosIntegral.
    const maestros = await db.compras_articulos_cache.findMany({
      where: { hfsql_articulos_id: { in: ids } },
      select: { hfsql_articulos_id: true, imp_interno_monto: true, imp_transf_comb: true, imp_dioxido_carbono: true, alicuota_iva: true, extra: true },
    })
    // Fichas proveedor-artículo de WinDev (PackVenta / PackCompra), como las carga Review.
    const fichasPorArticulo = new Map()
    // Sin relación proveedor-artículo en WinDev, Review usa la ficha general (proveedor 0): PackVenta del
    // artículo y sin PackCompra del proveedor (relacion_existe no es true).
    const leerFicha = async (proveedorHfsql, articuloId) => {
      const respuesta = await fetchGet(urlWinDev(empresa.windevApiUrl, ['por-id', proveedorHfsql, articuloId]))
      if (!respuesta.ok) throw new Error(`WinDev no devolvió la ficha del artículo ${articuloId}`)
      const contenido = await respuesta.json()
      const lista = Array.isArray(contenido) ? contenido : contenido ? [contenido] : []
      const coincidencias = lista.filter((item) => Number(item?.articulos_id) === articuloId)
      return coincidencias.length === 1 ? coincidencias[0] : null
    }
    // Si WinDev no devuelve ninguna ficha, se aplica la regla canónica de Review para un pack ausente
    // (packVentaCanonico: sin pack_cantidad → 1.000000; sin relación → sin PackCompra) y se registra. Sólo
    // afecta el contexto que ve la IA: la Cantidad SES ya está confirmada. --exigir-windev lo impide.
    const fichasFaltantes = []
    for (const articuloId of ids) {
      const ficha = await leerFicha(Number(proveedor.hfsql_proveedores_id), articuloId) ?? await leerFicha(0, articuloId)
      if (!ficha) {
        if (exigirWinDev) throw new Error(`Ficha WinDev no disponible para el artículo ${articuloId}`)
        fichasFaltantes.push(articuloId)
        continue
      }
      fichasPorArticulo.set(articuloId, ficha)
    }
    const tiposIva = datos.lineas.some((linea) => linea.tipoLinea === 'CONCEPTO')
      ? await obtenerTiposIva({ windevApiUrl: empresa.windevApiUrl, fetchImpl: fetchGet })
      : []
    return {
      documento: { id: documento.id, estado: documento.estado, schemaVersion: documento.json_schema_version, empresa: empresa.razonSocial },
      datosPersistidos: structuredClone(datos),
      maestrosPorId: new Map(maestros.map((maestro) => [maestro.hfsql_articulos_id, maestro])),
      fichasPorArticulo,
      fichasWinDev: {
        disponibles: [...fichasPorArticulo.keys()],
        faltantes: fichasFaltantes,
        criterioFaltante: 'packVentaCanonico sin pack_cantidad → 1.000000; sin relación proveedor-artículo → unidadesPorPresentacion null',
      },
      tiposIva,
    }
  } finally {
    await desconectarPrismasEmpresa()
    await prismaGlobalReal.$disconnect()
  }
}

// ═════════════ Estado inmediatamente anterior a ECONOMIA (puro) ═════════════
const decimal6 = (valor) => {
  const texto = String(valor ?? '').trim()
  if (!/^\d+(?:\.\d{1,6})?$/.test(texto) || !/[1-9]/.test(texto)) return null
  const [entera, fraccion = ''] = texto.split('.')
  return `${entera.replace(/^0+/, '') || '0'}.${fraccion.padEnd(6, '0')}`
}

// Decisiones del operador ANTERIORES a la economía, en el contrato del payload productivo de la etapa:
// matching de artículos, clasificación de renglones, columnas (paso 2, incluido el destino y la magnitud
// de las columnas tributarias que ese paso completa) y cantidad. Nunca la regla de precio de costo ni
// resoluciones económicas.
export const construirPayloadPrevioEconomia = ({ datos, fichasPorArticulo }) => {
  const confirmadas = datos.interpretacionColumnasDetalleConfirmada?.columnas
  if (!Array.isArray(confirmadas)) throw new Error('El documento no tiene columnas confirmadas (paso previo a la economía)')
  const encabezados = new Map((datos.estructuraColumnasDetalle ?? []).map((columna) => [columna.ordenColumna, columna.encabezadoObservado]))
  // Paso 2: una columna TRIBUTO_LINEA lleva destino y magnitud; Review los reconstruye desde las reglas
  // tributarias de COLUMNA (nunca desde PRECIO_COSTO).
  const tributarias = Object.entries(datos.interpretacionEconomicaConfirmada?.reglas ?? {})
    .filter(([destino, regla]) => ['IMP_INTERNO', 'ICL', 'IDC'].includes(destino) && regla?.tipo === 'COLUMNA')
  const columnas = confirmadas.map(({ ordenColumna, semantica }) => {
    const tributo = semantica === 'TRIBUTO_LINEA'
      ? tributarias.find(([, regla]) => regla.encabezado === encabezados.get(ordenColumna)) ?? null
      : null
    return { ordenColumna, semantica, tributo: tributo === null ? null : { destino: tributo[0], magnitud: tributo[1].magnitud } }
  })
  const articulos = datos.lineas
    .filter((linea) => linea.tipoLinea === 'ARTICULO')
    .map((linea) => {
      const ficha = fichasPorArticulo.get(linea.resolucionArticulo.articuloId)
      return {
        numeroLinea: linea.numeroLinea,
        articuloId: linea.resolucionArticulo.articuloId,
        esCombustible: typeof linea.resolucionArticulo.esCombustible === 'boolean' ? linea.resolucionArticulo.esCombustible : null,
        packVenta: decimal6(ficha?.pack_cantidad) ?? '1.000000',
        unidadesPorPresentacion: ficha?.relacion_existe === true ? decimal6(ficha.pack_compra) : null,
      }
    })
  return {
    etapa: 'ECONOMIA',
    proveedorId: datos.proveedorResuelto.proveedorId,
    articulos,
    clasificacionRenglones: (datos.clasificacionRenglonesConfirmada?.renglones ?? [])
      .map(({ numeroLinea, tipoLinea, huellaEvidencia }) => ({ numeroLinea, tipoLinea, huellaEvidencia })),
    columnas,
    cantidad: {
      semanticaCantidad: datos.resolucionCantidadDocumento.semanticaCantidad,
      ordenColumnaUnidadesPorPresentacion: datos.resolucionCantidadDocumento.ordenColumnaUnidadesPorPresentacion ?? null,
      lineas: datos.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO')
        .map((linea) => ({ numeroLinea: linea.numeroLinea, cantidadSes: linea.resolucionCantidad.cantidadSesConfirmada })),
    },
  }
}

// Decisiones POSTERIORES a la economía que el documento base productivo no descarta.
const POSTERIORES_A_ECONOMIA = ['interpretacionPieV2', 'resultadoRevision']

export const reconstruirEstadoPrevioEconomia = ({ datosPersistidos, fichasPorArticulo }) => {
  const payload = construirPayloadPrevioEconomia({ datos: datosPersistidos, fichasPorArticulo })
  const entrada = validarPayloadEtapa(payload)
  const sinPosteriores = structuredClone(datosPersistidos)
  for (const clave of POSTERIORES_A_ECONOMIA) delete sinPosteriores[clave]
  const base = prepararDocumentoEtapa(sinPosteriores, entrada)
  const evidencia = construirEvidenciaEtapa({
    etapa: 'ECONOMIA', datos: base, maestros: maestrosEtapa(base, entrada.articulos), decisiones: decisionesOperadorEtapa(base, entrada),
  })
  return { payload, entrada, base, evidencia }
}

// ═════════════ Consultas ═════════════
const PREFIJO_EVIDENCIA = 'Evidencia, datos maestros y decisiones del operador:\n'
// Primera consulta: EXACTAMENTE la de la etapa productiva.
export const construirPrimeraConsulta = ({ evidencia }) => ({
  instructions: INSTRUCCIONES_ETAPA.ECONOMIA,
  texto: `${PREFIJO_EVIDENCIA}${JSON.stringify(evidencia)}`,
})

// Segundo intento: mismas instrucciones de la etapa más un párrafo que explica la revisión de SES. No
// sugiere ninguna fórmula ni política: sólo pide reconsiderar a la luz de los diagnósticos.
export const INSTRUCCIONES_SEGUNDO_INTENTO = `Segundo y último intento.
Además de la evidencia, recibís tu propuesta anterior y la evaluación determinística que SES hizo de ella desde cero: incoherencias, pendientes, contradicciones, la evaluación por renglón (costo unitario SES calculado, ajuste contra el neto documental y su tolerancia) y la conciliación con los totales del documento.
Revisá tu interpretación a la luz de esos diagnósticos. Si un diagnóstico muestra que tu propuesta no explica la evidencia, proponé otra interpretación que sí la explique; si considerás que tu propuesta anterior era correcta, podés mantenerla y explicá por qué. Los diagnósticos de SES describen la verificación de tu propuesta; no contienen ni sugieren la respuesta esperada.`

const resumenRenglones = (evaluacion) => evaluacion.porRenglon.map((renglon) => ({
  numeroLinea: renglon.numeroLinea,
  tipoLinea: renglon.tipoLinea,
  estado: renglon.estado,
  motivo: renglon.motivo,
  costoUnitarioSes: renglon.costoUnitarioSes,
  ajusteContraNetoDocumental: renglon.ajuste,
  toleranciaAjuste: renglon.tolerancia,
  ajusteExplicado: renglon.ajusteExplicado,
}))

export const retroalimentacionSES = (evaluacion) => ({
  estadoVerificacion: evaluacion.estado,
  incoherencias: evaluacion.diagnosticos.incoherencias,
  pendientes: evaluacion.diagnosticos.pendientes,
  contradicciones: evaluacion.diagnosticos.contradicciones,
  ambiguedadesDeclaradas: evaluacion.diagnosticos.ambiguedades,
  evaluacionPorRenglon: resumenRenglones(evaluacion),
  conciliacion: evaluacion.conciliacion,
})

export const construirSegundaConsulta = ({ evidencia, respuestaAnterior, evaluacionAnterior }) => ({
  instructions: `${INSTRUCCIONES_ETAPA.ECONOMIA}\n\n${INSTRUCCIONES_SEGUNDO_INTENTO}`,
  texto: `${PREFIJO_EVIDENCIA}${JSON.stringify(evidencia)}\n\nTu propuesta anterior:\n${JSON.stringify(respuestaAnterior)}\n\nEvaluación determinística de SES sobre esa propuesta:\n${JSON.stringify(retroalimentacionSES(evaluacionAnterior))}`,
})

// ═════════════ Auditorías de contaminación ═════════════
// Campos o rastros que nunca pueden llegar al modelo (sin conocer la fórmula esperada). La palabra
// PRECIO_COSTO sola es legítima (la usa el contexto SES productivo para describir la gramática); lo
// prohibido es una regla serializada con esa clave.
export const CAMPOS_EXCLUIDOS = Object.freeze([
  'interpretacionEconomicaConfirmada', 'resolucionEconomica', 'valorUnitarioSesConfirmado', 'valorUnitarioSesPropuesto',
  'ajustePrecisionNeto', 'snapshotHistorico', 'perfil_json', 'pieV2', 'interpretacionPieV2', 'resolucionesPieFactura',
  'interpretacionDescuentosConfirmada', 'resultadoRevision', 'reglasEconomicas', '"PRECIO_COSTO":', 'resultado-baidist',
])
export const auditarConsultaGenerica = (consulta, { permitidos = [] } = {}) => {
  const texto = `${consulta.instructions}\n${consulta.texto}`
  return CAMPOS_EXCLUIDOS.filter((campo) => !permitidos.includes(campo) && texto.includes(campo))
}

// Huellas de la fórmula esperada en las representaciones posibles (encabezado o orden de columna).
export const huellasFormula = ({ regla, columnasPorEncabezado }) => {
  if (regla?.tipo !== 'EXPRESION') return []
  const conOrden = regla.tokens.map((token) => (token.tipo === 'COLUMNA'
    ? { tipo: 'COLUMNA', ordenColumna: columnasPorEncabezado.get(token.encabezado) ?? null, magnitud: token.magnitudValor }
    : token))
  const conceptual = regla.tokens.map((token) => (['COLUMNA', 'COLUMNA_ESCALAR'].includes(token.tipo) ? token.encabezado : token.valor))
  return [
    formulaCanonica(regla),
    conceptual.join(' '),
    conceptual.join(''),
    JSON.stringify(regla.tokens),
    JSON.stringify(conOrden),
    conOrden.map((token) => JSON.stringify(token)).join(','),
  ].filter(Boolean)
}
export const auditarConsultaContraFormula = (consulta, huellas) => {
  const texto = `${consulta.instructions}\n${consulta.texto}`
  return huellas.filter((huella) => texto.includes(huella))
}

// ═════════════ Evaluación SES de un intento (desde cero) ═════════════
export const formulaCanonica = (regla) => {
  if (regla?.tipo !== 'EXPRESION' || !Array.isArray(regla.tokens)) return null
  return regla.tokens.map((token) => {
    if (token.tipo === 'COLUMNA') return `${token.encabezado}[${token.magnitudValor}]`
    if (token.tipo === 'COLUMNA_ESCALAR') return `${token.encabezado}[ESCALAR]`
    return token.valor
  }).join(' ')
}

// Hipótesis canónica: las decisiones económicas de la respuesta (sin explicaciones ni ambigüedades).
export const hipotesisCanonica = (respuesta) => canonico({
  precioCosto: respuesta?.precioCosto ?? null,
  impInterno: respuesta?.impInterno ?? null,
  icl: respuesta?.icl ?? null,
  idc: respuesta?.idc ?? null,
  renglonesNoArticulo: [...(respuesta?.renglonesNoArticulo ?? [])]
    .map(({ numeroLinea, rol, articuloAsociado, alicuotaIva }) => ({ numeroLinea, rol, articuloAsociado, alicuotaIva }))
    .sort((a, b) => a.numeroLinea - b.numeroLinea),
})

export const evaluarIntento = ({ estado, respuesta, metadatos = null }) => {
  if (!respuestaEtapaValida('ECONOMIA', respuesta)) {
    return { valida: false, estado: null, hipotesis: null, formulaCanonica: null, reglasProyectadas: null, porRenglon: [], conciliacion: null,
      diagnosticos: { incoherencias: [], pendientes: [], contradicciones: [], ambiguedades: [] } }
  }
  const resultado = verificarRespuestaEtapa({
    etapa: 'ECONOMIA', base: structuredClone(estado.base), entrada: estado.entrada, respuesta, metadatos,
    maestrosPorId: estado.maestrosPorId, tiposIva: estado.tiposIva, reglasVigentes: {},
  })
  const cantidades = estado.entrada.cantidad.lineas
  const tipos = new Map(estado.base.lineas.map((linea) => [linea.numeroLinea, linea.tipoLinea]))
  const porRenglon = (resultado.calculos?.propuestasEconomicas ?? []).map((propuesta) => {
    const economia = propuesta.resolucionEconomica
    const cantidad = cantidades.get(propuesta.numeroLinea) ?? null
    const ajuste = economia?.ajustePrecisionNeto?.valorPropuesto ?? null
    const tolerancia = cantidad === null ? null
      : new Decimal(cantidad).times(PRECISION_UNITARIA).plus(REDONDEO_NETO).toFixed(6)
    return {
      numeroLinea: propuesta.numeroLinea,
      tipoLinea: tipos.get(propuesta.numeroLinea) ?? null,
      estado: propuesta.estado,
      motivo: propuesta.motivo ?? null,
      cantidadSes: cantidad,
      costoUnitarioSes: economia?.precioCosto?.valorUnitarioSesPropuesto ?? null,
      ajuste,
      tolerancia,
      ajusteExplicado: ajuste === null || tolerancia === null ? null : new Decimal(ajuste).abs().lte(tolerancia),
      resolucionEconomica: economia ?? null,
    }
  })
  const reglas = resultado.propuesta?.reglasEconomicas ?? null
  return {
    valida: true,
    estado: resultado.estado,
    estadoIA: resultado.estadoIA,
    requiereOperadorIA: resultado.requiereOperadorIA,
    hipotesis: hipotesisCanonica(respuesta),
    formulaCanonica: formulaCanonica(reglas?.PRECIO_COSTO),
    reglasProyectadas: reglas,
    agrupaciones: resultado.propuesta?.agrupaciones ?? null,
    porRenglon,
    conciliacion: resultado.calculos?.conciliacionEconomica ?? null,
    diagnosticos: {
      incoherencias: resultado.incoherencias,
      pendientes: resultado.pendientes,
      contradicciones: resultado.contradicciones,
      ambiguedades: resultado.ambiguedades,
    },
    explicaciones: resultado.explicaciones,
  }
}

// Puntaje comparable (menor es mejor), en orden de gravedad.
export const puntaje = (evaluacion) => ({
  valida: evaluacion.valida,
  incoherencias: evaluacion.diagnosticos.incoherencias.length,
  pendientes: evaluacion.diagnosticos.pendientes.length,
  contradicciones: evaluacion.diagnosticos.contradicciones.length,
  ambiguedades: evaluacion.diagnosticos.ambiguedades.length,
  renglonesNoExplicados: evaluacion.porRenglon.filter(({ ajusteExplicado }) => ajusteExplicado === false).length,
  conciliada: evaluacion.conciliacion?.estado === 'CONCILIADA',
  verificada: evaluacion.estado === 'VERIFICADA',
})
const vector = (p) => [p.valida ? 0 : 1, p.incoherencias, p.pendientes, p.contradicciones, p.renglonesNoExplicados, p.ambiguedades, p.conciliada ? 0 : 1]
const compararVectores = (a, b) => {
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return a[i] - b[i]
  return 0
}

// ¿Corresponde un segundo intento? Sólo con una respuesta válida y algún diagnóstico corregible.
export const decidirSegundoIntento = (evaluacion) => {
  if (!evaluacion.valida) return { consultar: false, motivo: 'RESPUESTA_INVALIDA' }
  if (evaluacion.estado === 'VERIFICADA') return { consultar: false, motivo: 'VERIFICADA_SIN_DIAGNOSTICOS' }
  const p = puntaje(evaluacion)
  const corregible = p.incoherencias + p.pendientes + p.contradicciones + p.ambiguedades > 0 || evaluacion.requiereOperadorIA === true
  return corregible ? { consultar: true, motivo: 'DIAGNOSTICO_CORREGIBLE' } : { consultar: false, motivo: 'SIN_DIAGNOSTICO_CORREGIBLE' }
}

export const compararIntentos = (primero, segundo) => {
  const a = puntaje(primero)
  const b = puntaje(segundo)
  const diferencia = compararVectores(vector(b), vector(a))
  return {
    primero: a,
    segundo: b,
    hipotesisRepetida: primero.hipotesis !== null && primero.hipotesis === segundo.hipotesis,
    formulaCambio: primero.formulaCanonica !== segundo.formulaCanonica,
    resultado: diferencia < 0 ? 'MEJORA' : diferencia === 0 ? 'SIN_CAMBIO' : 'EMPEORA',
  }
}

// ═════════════ Ciclo de hasta dos inferencias ═════════════
// `consultar({ instructions, texto })` → { respuesta, usage, requestId, duracionMs, modelo } o lanza.
export const ejecutarCiclo = async ({ estado, consultar, evaluar = evaluarIntento }) => {
  const intentos = []
  let consultasRealizadas = 0
  const consultarAcotado = async (consulta) => {
    if (consultasRealizadas >= MAX_INFERENCIAS) throw new Error('LIMITE_DE_INFERENCIAS')
    consultasRealizadas += 1
    return consultar(consulta)
  }
  const intentar = async (numero, consulta) => {
    const registro = { numero, consulta: { sha256Instrucciones: sha256(consulta.instructions), sha256Texto: sha256(consulta.texto), caracteres: consulta.texto.length }, consultaTexto: consulta }
    try {
      registro.llamada = await consultarAcotado(consulta)
    } catch (error) {
      registro.errorTransporte = { nombre: error?.name ?? null, codigo: error?.code ?? null, mensaje: String(error?.message ?? error).slice(0, 300) }
      intentos.push(registro)
      return null
    }
    registro.evaluacion = evaluar({ estado, respuesta: registro.llamada.respuesta, metadatos: null })
    intentos.push(registro)
    return registro
  }
  const primero = await intentar(1, construirPrimeraConsulta({ evidencia: estado.evidencia }))
  if (primero === null) return { intentos, consultasRealizadas, detencion: 'ERROR_TRANSPORTE' }
  const decision = decidirSegundoIntento(primero.evaluacion)
  if (!decision.consultar) return { intentos, consultasRealizadas, detencion: decision.motivo }
  const segundo = await intentar(2, construirSegundaConsulta({
    evidencia: estado.evidencia, respuestaAnterior: primero.llamada.respuesta, evaluacionAnterior: primero.evaluacion,
  }))
  if (segundo === null) return { intentos, consultasRealizadas, detencion: 'ERROR_TRANSPORTE' }
  if (!segundo.evaluacion.valida) return { intentos, consultasRealizadas, detencion: 'RESPUESTA_INVALIDA', comparacion: null }
  const comparacion = compararIntentos(primero.evaluacion, segundo.evaluacion)
  const detencion = comparacion.hipotesisRepetida ? 'HIPOTESIS_REPETIDA'
    : comparacion.resultado !== 'MEJORA' ? 'SIN_MEJORA' : 'LIMITE_DE_INFERENCIAS'
  return { intentos, consultasRealizadas, detencion, comparacion }
}

// ═════════════ OpenAI (sólo --ejecutar) ═════════════
const crearConsultaOpenAI = () => async ({ instructions, texto }) => {
  const config = obtenerOpenAIEtapasConfig('ECONOMIA')
  if (!config.apiKey) throw new Error('OPENAI_API_KEY no configurada')
  const cliente = crearClienteOpenAIContextual({ apiKey: config.apiKey, timeoutMs: config.timeoutMs, transporteTimeoutMs: config.transporteTimeoutMs })
  const plazo = crearPlazoTotal(config.timeoutMs)
  let stream = null
  const inicio = Date.now()
  try {
    const conRespuesta = await cliente.responses.create({
      model: config.model,
      reasoning: { effort: config.reasoningEffort },
      instructions,
      input: [{ role: 'user', content: [{ type: 'input_text', text: texto }] }],
      text: { format: { type: 'json_schema', name: NOMBRES_ESQUEMA_ETAPA.ECONOMIA, strict: true, schema: ESQUEMAS_ETAPA.ECONOMIA } },
      max_output_tokens: config.maxOutputTokens,
      store: false,
      stream: true,
    }, { signal: plazo.signal }).withResponse()
    stream = conRespuesta.data
    const requestId = typeof conRespuesta.request_id === 'string' ? conRespuesta.request_id : null
    const response = await consumirStreamRespuestaOpenAI({ stream, requestId, plazoVencido: plazo.vencido })
    let respuesta
    try { respuesta = JSON.parse(obtenerTextoEstructurado(response)) } catch { respuesta = null }
    return { respuesta, usage: response.usage ?? null, requestId, duracionMs: Date.now() - inicio, modelo: response.model ?? config.model }
  } finally {
    plazo.cancelar()
    stream?.controller?.abort?.()
    await cliente?.cerrar?.()?.catch?.(() => {})
  }
}

const configuracionPublica = () => {
  const { apiKey, ...resto } = obtenerOpenAIEtapasConfig('ECONOMIA')
  return { ...resto, apiKeyConfigurada: Boolean(apiKey), store: false, maxRetries: 0, stream: true, esquema: NOMBRES_ESQUEMA_ETAPA.ECONOMIA, maxInferencias: MAX_INFERENCIAS }
}

const estimarCosto = (usage, precios) => {
  if (usage == null || precios.entrada == null || precios.salida == null) return null
  const entrada = new Decimal(usage.input_tokens ?? 0).times(precios.entrada).dividedBy(1_000_000)
  const salida = new Decimal(usage.output_tokens ?? 0).times(precios.salida).dividedBy(1_000_000)
  return { usd: entrada.plus(salida).toFixed(6), preciosUsdPorMillon: precios }
}

// Respuestas GUIONADAS para --simular (no son hipótesis de la IA ni la respuesta esperada): un primer
// intento ingenuo que usa el total impreso del renglón y un segundo intento distinto, para ejercitar la
// evaluación, la retroalimentación y las condiciones de detención sin llamar a la API.
const respuestaGuionada = ({
  tokens, explicacion,
  impInterno = { estado: 'COLUMNA', ordenColumna: 9, magnitud: 'UNITARIO_DOCUMENTAL' },
  renglonesNoArticulo = [{ numeroLinea: 1, rol: 'CONCEPTO', articuloAsociado: null, alicuotaIva: '21.00', explicacion: 'Concepto independiente.' }],
}) => ({
  estado: 'RESUELTO', requiereOperador: false,
  precioCosto: { estado: 'PROPUESTA', tokens },
  impInterno,
  icl: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
  idc: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
  renglonesNoArticulo,
  explicacion, ambiguedades: [],
})
const consultaSimulada = () => {
  const guion = [
    respuestaGuionada({ tokens: [{ tipo: 'COLUMNA', ordenColumna: 10, magnitud: 'TOTAL_LINEA' }], explicacion: 'Simulación: total impreso del renglón.' }),
    respuestaGuionada({ tokens: [{ tipo: 'COLUMNA', ordenColumna: 6, magnitud: 'UNITARIO_DOCUMENTAL' }], explicacion: 'Simulación: precio impreso.' }),
  ]
  let indice = 0
  return async () => ({ respuesta: structuredClone(guion[indice++]), usage: null, requestId: null, duracionMs: 0, modelo: 'SIMULADO' })
}

// ═════════════ Fase final: evaluación externa con la fórmula confirmada ═════════════
const evaluacionExterna = ({ datosPersistidos, estado, ciclo, consultas }) => {
  const esperada = datosPersistidos.interpretacionEconomicaConfirmada?.reglas?.PRECIO_COSTO ?? null
  const columnasPorEncabezado = new Map((datosPersistidos.estructuraColumnasDetalle ?? []).map((c) => [c.encabezadoObservado, c.ordenColumna]))
  const huellas = huellasFormula({ regla: esperada, columnasPorEncabezado })
  const filtracion = consultas.map((consulta, indice) => ({ consulta: indice + 1, huellasEncontradas: auditarConsultaContraFormula(consulta, huellas) }))
  // Control: la misma verificación SES con la fórmula confirmada (en ordenColumna), después de las inferencias.
  const tokensControl = (esperada?.tokens ?? []).map((token) => (token.tipo === 'COLUMNA'
    ? { tipo: 'COLUMNA', ordenColumna: columnasPorEncabezado.get(token.encabezado), magnitud: token.magnitudValor }
    : token))
  // Las demás decisiones del control también salen de lo confirmado en el documento (fase final).
  const reglaImpInterno = datosPersistidos.interpretacionEconomicaConfirmada?.reglas?.IMP_INTERNO
  const respuestaControl = respuestaGuionada({
    tokens: tokensControl,
    explicacion: 'Control externo con la fórmula confirmada.',
    impInterno: reglaImpInterno?.tipo === 'COLUMNA'
      ? { estado: 'COLUMNA', ordenColumna: columnasPorEncabezado.get(reglaImpInterno.encabezado), magnitud: reglaImpInterno.magnitud }
      : { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
    renglonesNoArticulo: datosPersistidos.lineas.filter((linea) => linea.tipoLinea !== 'ARTICULO').map((linea) => ({
      numeroLinea: linea.numeroLinea, rol: 'CONCEPTO', articuloAsociado: null,
      alicuotaIva: linea.resolucionEconomica?.iva?.alicuotaConfirmada ?? null, explicacion: 'Control externo.',
    })),
  })
  const control = evaluarIntento({ estado, respuesta: respuestaControl })
  return {
    formulaEsperadaCanonica: formulaCanonica(esperada),
    filtracionEnConsultas: filtracion,
    coincidenciaPorIntento: (ciclo?.intentos ?? []).map((intento) => ({
      numero: intento.numero,
      formulaCanonica: intento.evaluacion?.formulaCanonica ?? null,
      coincide: intento.evaluacion?.formulaCanonica != null && intento.evaluacion.formulaCanonica === formulaCanonica(esperada),
    })),
    controlConFormulaEsperada: { estado: control.estado, puntaje: puntaje(control), porRenglon: control.porRenglon, conciliacion: control.conciliacion, diagnosticos: control.diagnosticos },
  }
}

// ═════════════ Principal ═════════════
const leerArgumentos = (argv) => {
  const valor = (nombre) => { const i = argv.indexOf(nombre); return i >= 0 ? argv[i + 1] ?? null : null }
  return {
    ejecutar: argv.includes('--ejecutar'),
    confirmo: argv.includes('--confirmo-llamadas-reales'),
    simular: argv.includes('--simular'),
    exigirWinDev: argv.includes('--exigir-windev'),
    precios: { entrada: valor('--precio-entrada-usd-millon'), salida: valor('--precio-salida-usd-millon') },
  }
}

const principal = async () => {
  const args = leerArgumentos(process.argv.slice(2))
  if (args.ejecutar && !args.confirmo) throw new Error('Para llamar a la API real agregá --confirmo-llamadas-reales')
  const modo = args.ejecutar ? 'EJECUCION_REAL' : args.simular ? 'SIMULACION' : 'PREPARACION'
  const guarda = crearGuardaSoloLectura()
  const inicio = Date.now()
  const localizado = await localizarDocumento({ guarda, exigirWinDev: args.exigirWinDev })
  const estadoPrevio = reconstruirEstadoPrevioEconomia(localizado)
  const estado = { ...estadoPrevio, maestrosPorId: localizado.maestrosPorId, tiposIva: localizado.tiposIva }
  const primeraConsulta = construirPrimeraConsulta({ evidencia: estado.evidencia })
  const contaminacion = auditarConsultaGenerica(primeraConsulta)
  if (contaminacion.length > 0) throw new Error(`Primera consulta contaminada: ${contaminacion.join(', ')}`)
  const snapshot = { payload: estado.payload, base: estado.base, evidencia: estado.evidencia }

  let ciclo = null
  if (modo !== 'PREPARACION') {
    ciclo = await ejecutarCiclo({ estado, consultar: modo === 'EJECUCION_REAL' ? crearConsultaOpenAI() : consultaSimulada() })
  }
  const consultas = ciclo ? ciclo.intentos.map((intento) => intento.consultaTexto) : [primeraConsulta]
  if (ciclo) for (const consulta of consultas.slice(1)) {
    const extra = auditarConsultaGenerica(consulta)
    if (extra.length > 0) throw new Error(`Segunda consulta contaminada: ${extra.join(', ')}`)
  }
  const externa = evaluacionExterna({ datosPersistidos: localizado.datosPersistidos, estado, ciclo, consultas })

  const resultado = {
    experimento: {
      nombre: 'Autocorrección económica Baidist con diagnóstico SES (máx. 2 inferencias)',
      modo,
      fecha: new Date().toISOString(),
      documento: { ...localizado.documento, puntoVenta: FACTURA.puntoVenta, numero: FACTURA.numero },
      configuracion: configuracionPublica(),
    },
    auditoria: {
      sha256Snapshot: sha256(canonico(snapshot)),
      camposExcluidos: CAMPOS_EXCLUIDOS,
      decisionesPosterioresDescartadas: POSTERIORES_A_ECONOMIA,
      fichasWinDev: localizado.fichasWinDev,
      catalogoIvaWinDev: { filas: localizado.tiposIva.length },
      decisionesPreviasIncluidas: ['matching de artículos', 'clasificación de renglones', 'columnas del paso 2 (incluido destino/magnitud de columnas tributarias)', 'cantidad SES'],
      contaminacionGenericaPrimeraConsulta: contaminacion,
      escriturasIntentadas: guarda.intentosEscritura,
      consultas: consultas.map((consulta, indice) => ({
        numero: indice + 1, sha256Instrucciones: sha256(consulta.instructions), sha256Texto: sha256(consulta.texto), caracteres: consulta.texto.length,
      })),
    },
    entradas: consultas.map((consulta, indice) => ({ numero: indice + 1, instructions: consulta.instructions, texto: consulta.texto })),
    ciclo: ciclo && {
      consultasRealizadas: ciclo.consultasRealizadas,
      detencion: ciclo.detencion,
      intentos: ciclo.intentos.map(({ consultaTexto: _texto, llamada, ...intento }) => ({
        ...intento,
        respuestaEstructurada: llamada?.respuesta ?? null,
        modelo: llamada?.modelo ?? null,
        duracionMs: llamada?.duracionMs ?? null,
        usage: llamada?.usage ?? null,
        requestId: llamada?.requestId ?? null,
        costoEstimado: estimarCosto(llamada?.usage, args.precios),
      })),
      comparacion: ciclo.comparacion ?? null,
    },
    evaluacionExterna: externa,
    metricas: { duracionTotalMs: Date.now() - inicio },
  }
  if (guarda.intentosEscritura.length > 0) throw new Error(`Se intentaron escrituras: ${guarda.intentosEscritura.join(', ')}`)
  const archivo = path.join(directorioScript, `${PREFIJO_RESULTADO}${modo.toLowerCase()}-${resultado.experimento.fecha.replace(/[:.]/g, '-')}.json`)
  await writeFile(archivo, `${JSON.stringify(resultado, null, 2)}\n`, 'utf8')
  return { archivo, resultado }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  principal().then(({ archivo, resultado }) => {
    const { ciclo, auditoria, evaluacionExterna: externa } = resultado
    console.log(JSON.stringify({
      archivo,
      modo: resultado.experimento.modo,
      sha256Snapshot: auditoria.sha256Snapshot,
      consultas: auditoria.consultas,
      escriturasIntentadas: auditoria.escriturasIntentadas,
      contaminacionGenerica: auditoria.contaminacionGenericaPrimeraConsulta,
      filtracionFormulaEsperada: externa.filtracionEnConsultas,
      ciclo: ciclo && { consultasRealizadas: ciclo.consultasRealizadas, detencion: ciclo.detencion, formulas: ciclo.intentos.map((i) => i.evaluacion?.formulaCanonica ?? null), comparacion: ciclo.comparacion },
      control: { formulaEsperada: externa.formulaEsperadaCanonica, estado: externa.controlConFormulaEsperada.estado, puntaje: externa.controlConFormulaEsperada.puntaje },
      coincidencias: externa.coincidenciaPorIntento,
    }, null, 2))
  }).catch((error) => {
    console.error(`ERROR: ${error?.message ?? error}`)
    process.exitCode = 1
  })
}
