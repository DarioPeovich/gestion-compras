import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  evaluarCantidadDocumentoCompras,
} from '../src/services/evaluadorCantidadDocumentoComprasService.js'
import { evaluarEconomiaDocumentoCompras } from '../src/services/evaluadorEconomicoDocumentoComprasService.js'
import { prepararResolucionesEconomicasConMaestros } from '../src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import {
  aplicarVistaDerivadaDescuentos, crearGrupoDescuentos, evaluarInterpretacionDescuentos,
} from '../src/utils/descuentosComercialesAbsorbidos.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'
import { crearDocumentoV2DesdeFixture } from './helpers/comprasDocumentoV2Sintetico.mjs'

// ETAPA 0 — Plan B sin IA contextual e invariantes arquitectónicas. El flujo determinístico/manual
// es patrimonio protegido: con la IA deshabilitada nada cambia, y ningún consumidor final depende de
// OpenAI ni de una respuesta de IA.

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const BACKEND_SRC = path.join(RAIZ, 'backend', 'src')
const FRONTEND_SRC = path.join(RAIZ, 'frontend', 'src')

// ═════════════ 7. Plan B: IA contextual deshabilitada ═════════════
const columna = (ordenColumna, encabezadoObservado, semantica, extra = {}) => ({
  ordenColumna, encabezadoObservado, semantica, clasificacionSemantica: 'DIRECTA', fundamento: null, ...extra,
})
const lineaArticulo = ({ cantidad, cantidadSes, valores, netoLinea }) => ({
  numeroLinea: 1,
  tipoLinea: 'ARTICULO',
  extraido: {
    cantidad, netoLinea,
    valoresEconomicosObservados: valores.map(([ordenColumna, valorDecimal]) => ({ ordenColumna, valorObservado: valorDecimal, valorDecimal })),
  },
  resolucionArticulo: { estado: 'RESUELTO', articuloId: 1001, esCombustible: null },
  resolucionCantidad: {
    estado: 'CONFIRMADA', cantidadSesPropuesta: null, cantidadSesConfirmada: cantidadSes, origen: 'OPERADOR', motivo: null,
  },
})
const COL = (encabezado, magnitudValor) => ({ tipo: 'COLUMNA', encabezado, magnitudValor })
const expresion = (...tokens) => ({ version: 1, tipo: 'EXPRESION', tokens })
const CASOS = {
  'precio − imp. interno': {
    linea: lineaArticulo({ cantidad: '6', cantidadSes: '6.000000', valores: [[1, '1200.000000'], [2, '200.000000']], netoLinea: '6000.00' }),
    estructura: [columna(1, 'PRECIO', 'PRECIO_UNITARIO_LISTA'), columna(2, 'IMP INT', 'TRIBUTO_LINEA')],
    reglas: {
      PRECIO_COSTO: expresion(COL('PRECIO', 'UNITARIO_DOCUMENTAL'), { tipo: 'OPERADOR', valor: '-' }, COL('IMP INT', 'UNITARIO_DOCUMENTAL')),
      IMP_INTERNO: { version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'UNITARIO_DOCUMENTAL' },
    },
    maestro: { es_combustible: false, imp_interno_monto: '0' },
    semanticaCantidad: 'UNIDADES',
    esperado: { precioCosto: '1000.000000', impInterno: '200.000000' },
  },
  'cantidad por presentación': {
    linea: lineaArticulo({ cantidad: '2', cantidadSes: '24.000000', valores: [[1, '454.460000']], netoLinea: '10907.04' }),
    estructura: [columna(1, 'PRECIO', 'PRECIO_UNITARIO_LISTA')],
    reglas: { PRECIO_COSTO: expresion(COL('PRECIO', 'UNITARIO_SES')) },
    maestro: { es_combustible: false, imp_interno_monto: '0' },
    semanticaCantidad: 'PRESENTACION',
    esperado: { precioCosto: '454.460000', impInterno: '0.000000' },
  },
  'combustible ITC/IDC': {
    linea: lineaArticulo({ cantidad: '1000', cantidadSes: '1000.000000', valores: [[1, '1.500000'], [2, '300.000000'], [3, '50.000000']], netoLinea: '1500.00' }),
    estructura: [columna(1, 'PRECIO', 'PRECIO_UNITARIO_LISTA'), columna(2, 'ITC', 'TRIBUTO_LINEA'), columna(3, 'IDC', 'TRIBUTO_LINEA')],
    reglas: {
      PRECIO_COSTO: expresion(COL('PRECIO', 'UNITARIO_DOCUMENTAL')),
      ICL: { version: 1, tipo: 'COLUMNA', encabezado: 'ITC', magnitud: 'TOTAL_LINEA' },
      IDC: { version: 1, tipo: 'COLUMNA', encabezado: 'IDC', magnitud: 'TOTAL_LINEA' },
    },
    maestro: { es_combustible: true, imp_transf_comb: '0', imp_dioxido_carbono: '0' },
    semanticaCantidad: 'UNIDADES',
    esperado: { precioCosto: '1.500000', icl: '0.300000', idc: '0.050000' },
  },
}
const evaluar = (caso, estructura = caso.estructura) => evaluarEconomiaDocumentoCompras({
  linea: caso.linea, estructuraColumnasEconomicas: estructura, reglasEconomicas: caso.reglas,
  maestroArticulo: caso.maestro, semanticaCantidad: caso.semanticaCantidad,
})

test('sin IA los tres formatos conservan sus resultados confirmados por el evaluador', () => {
  for (const [nombre, caso] of Object.entries(CASOS)) {
    const { estado, resolucionEconomica } = evaluar(caso)
    assert.equal(estado, 'PROPUESTA', nombre)
    for (const [destino, valor] of Object.entries(caso.esperado)) {
      assert.equal(resolucionEconomica[destino].valorUnitarioSesPropuesto, valor, `${nombre}.${destino}`)
    }
  }
  // La cantidad por presentación también es determinística.
  assert.equal(evaluarCantidadDocumentoCompras({
    cantidadDocumental: '2', semanticaCantidad: 'PRESENTACION', packVenta: '1', unidadesPorPresentacion: '12', relacionProveedorDisponible: false,
  }).cantidadSesPropuesta, '24.000000')
})

test('el evaluador no depende de quién propuso la interpretación: OCR, perfil, IA u operador', () => {
  for (const [nombre, caso] of Object.entries(CASOS)) {
    const base = JSON.stringify(evaluar(caso))
    for (const [clasificacionSemantica, fundamento] of [
      ['DIRECTA', null], ['INFERIDA_DOCUMENTO', 'Propuesta del perfil local.'], ['INFERIDA_DOCUMENTO', 'Sugerencia de IA aceptada.'],
      ['INFERIDA_DOCUMENTO', 'Interpretación confirmada por el operador durante la revisión.'],
    ]) {
      const estructura = caso.estructura.map((c) => ({ ...c, clasificacionSemantica, fundamento }))
      assert.equal(JSON.stringify(evaluar(caso, estructura)), base, `${nombre}: ${fundamento}`)
    }
    // Sin estado oculto: evaluar otra vez da exactamente lo mismo.
    assert.equal(JSON.stringify(evaluar(caso)), base)
  }
})

test('la preparación de Review produce lo mismo que el evaluador directo (camino manual)', () => {
  for (const [nombre, caso] of Object.entries(CASOS)) {
    const datos = {
      schemaVersion: 'compras_documento_v2',
      estructuraColumnasEconomicas: caso.estructura,
      resolucionCantidadDocumento: { version: 2, semanticaCantidad: caso.semanticaCantidad, ordenColumnaUnidadesPorPresentacion: null },
      lineas: [caso.linea],
    }
    const maestro = {
      ...caso.maestro, extra: { es_combustible: caso.maestro.es_combustible },
    }
    const [propuesta] = prepararResolucionesEconomicasConMaestros({
      datos, reglasEconomicas: caso.reglas, maestrosPorId: new Map([[1001, maestro]]),
    })
    assert.deepEqual(propuesta.resolucionEconomica, evaluar(caso).resolucionEconomica, nombre)
  }
})

test('con la IA deshabilitada la sugerencia se rechaza antes de tocar la base o llamar al proveedor', async () => {
  const llamadas = []
  const db = new Proxy({}, { get: (_o, propiedad) => { llamadas.push(String(propiedad)); return undefined } })
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIA: () => false,
    interpretacionContextual: { consultarIA: async () => { llamadas.push('consultarIA'); return {} } },
  })
  await assert.rejects(
    servicio.sugerirInterpretacionEconomica({ db, id: '33333333-3333-4333-8333-333333333333', payload: {}, empresaId: 'x' }),
    (error) => error.code === 'IA_NO_HABILITADA',
  )
  assert.deepEqual(llamadas, [], 'ni base ni proveedor de IA')
})

test('abrir una revisión con la IA deshabilitada informa la capacidad apagada sin escribir', async () => {
  const datos = await crearDocumentoV2DesdeFixture()
  const escrituras = []
  const repositorio = (modelo) => new Proxy({}, {
    get: (_o, metodo) => async () => {
      if (/^(find|count)/.test(String(metodo))) {
        if (modelo === 'compras_documentos' && metodo === 'findUnique') {
          return {
            id: '33333333-3333-4333-8333-333333333333', estado: 'PENDIENTE', datos_json: structuredClone(datos),
            json_schema_version: 'compras_documento_v2', updated_at: new Date(), pdf_nombre_original: 'f.pdf', pdf_page_count: 1,
          }
        }
        return String(metodo) === 'findMany' ? [] : null
      }
      escrituras.push(`${modelo}.${String(metodo)}`)
      return null
    },
  })
  const db = new Proxy({}, {
    get: (_o, propiedad) => (propiedad === '$queryRaw' ? async () => []
      : String(propiedad).startsWith('$') ? async () => { escrituras.push(String(propiedad)) } : repositorio(String(propiedad))),
  })
  const consultas = []
  const revision = await crearRevisionDocumentoComprasService({
    preseleccionar: async () => [], cargarTiposIva: async () => [], empresaHabilitadaIA: () => false,
    interpretacionContextual: { consultarIA: async () => { consultas.push(1) } },
  }).obtenerRevision({ db, id: '33333333-3333-4333-8333-333333333333' })
  assert.equal(revision.capacidades.interpretacionContextualIA, false)
  assert.deepEqual(escrituras, [])
  assert.deepEqual(consultas, [])
})

// ═════════════ 8. Invariantes arquitectónicas ═════════════
const listar = async (directorio) => {
  const archivos = []
  for (const entrada of await readdir(directorio, { withFileTypes: true })) {
    const ruta = path.join(directorio, entrada.name)
    if (entrada.isDirectory()) archivos.push(...await listar(ruta))
    else if (/\.(m?js|jsx)$/.test(entrada.name)) archivos.push(ruta)
  }
  return archivos
}
const importsRelativos = (fuente) => [...fuente.matchAll(/(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]+)['"]|import\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g)]
  .map((m) => m[1] ?? m[2])
const importsPaquete = (fuente) => [...fuente.matchAll(/from\s+['"]([^.'"][^'"]*)['"]/g)].map((m) => m[1])
// Clausura transitiva de imports relativos desde un módulo de entrada.
const clausura = async (entrada) => {
  const visitados = new Map()
  const pendientes = [entrada]
  while (pendientes.length > 0) {
    const archivo = pendientes.pop()
    if (visitados.has(archivo)) continue
    let fuente = null
    let resuelto = archivo
    // Vite resuelve imports sin extensión.
    for (const candidato of ['', '.js', '.jsx', '/index.js', '/index.jsx']) {
      resuelto = archivo + candidato
      fuente = await readFile(resuelto, 'utf8').catch(() => null)
      if (fuente !== null) break
    }
    if (fuente === null) throw new Error(`No se resolvió ${archivo}`)
    visitados.set(archivo, fuente)
    for (const relativo of importsRelativos(fuente)) pendientes.push(path.resolve(path.dirname(resuelto), relativo))
  }
  return visitados
}
const nombre = (archivo) => path.relative(RAIZ, archivo).replaceAll('\\', '/')

test('el adaptador y NuevoComprobante no alcanzan servicios de OpenAI ni de IA contextual', async () => {
  for (const entrada of [
    path.join(FRONTEND_SRC, 'services', 'adaptadorDocumentoComprobante.js'),
    path.join(FRONTEND_SRC, 'services', 'precargaDocumentoComprobanteService.js'),
    path.join(FRONTEND_SRC, 'components', 'comprobantes', 'NuevoComprobante.jsx'),
    path.join(FRONTEND_SRC, 'components', 'documentos', 'IngresoDocumentoComprasPage.jsx'),
  ]) {
    // El cliente HTTP de documentos es compartido con Review y declara también la llamada a la
    // sugerencia: lo protegido es que ningún módulo de esta cadena la importe ni la invoque.
    for (const [archivo, fuente] of await clausura(entrada)) {
      const importaSugerencia = [...fuente.matchAll(/import\s*\{([^}]*)\}\s*from/g)]
        .some((m) => /\b(sugerirInterpretacionEconomica|useSugerenciaContextual|validarRespuestaSugerenciaContextual)\b/.test(m[1]))
      assert.equal(importaSugerencia, false, `${nombre(entrada)} → ${nombre(archivo)}`)
      assert.equal(importsRelativos(fuente).some((r) => /useSugerenciaContextual|sugerenciaContextual/i.test(r)), false, nombre(archivo))
      assert.equal(importsPaquete(fuente).some((paquete) => /openai/i.test(paquete)), false, nombre(archivo))
    }
    assert.doesNotMatch(await readFile(entrada, 'utf8'), /sugerirInterpretacionEconomica|sugerenciaContextual|interpretacionIA|respuestaIA|confianza|razonamiento/,
      nombre(entrada))
  }
  // El frontend nunca habla directamente con OpenAI.
  for (const archivo of await listar(FRONTEND_SRC)) {
    assert.equal(importsPaquete(await readFile(archivo, 'utf8')).some((paquete) => /openai/i.test(paquete)), false, nombre(archivo))
  }
})

test('el registro y sus cálculos no consumen la IA contextual ni su contrato de respuesta', async () => {
  const prohibidos = ['interpretacionEconomicaContextualService', 'clienteOpenAIContextual', 'openaiContextualConfig', 'iaContextualOperacion']
  for (const entrada of [
    path.join(BACKEND_SRC, 'controllers', 'comprobantes.controller.js'),
    path.join(BACKEND_SRC, 'services', 'calculoComprobanteComprasService.js'),
    path.join(BACKEND_SRC, 'services', 'controlDiferenciaTotalComprasService.js'),
    path.join(BACKEND_SRC, 'services', 'listoParaRegistrarDocumentoComprasService.js'),
  ]) {
    const modulos = await clausura(entrada)
    for (const archivo of modulos.keys()) {
      assert.equal(prohibidos.some((p) => archivo.includes(p)), false, `${nombre(entrada)} alcanza ${nombre(archivo)}`)
    }
    const fuente = await readFile(entrada, 'utf8')
    assert.doesNotMatch(fuente, /lineasEconomicas|interpretacionIA|respuestaIA|ESQUEMA_RESPUESTA_CONTEXTUAL|sugerenciaContextual/, nombre(entrada))
  }
})

test('el evaluador económico no depende del origen de la propuesta ni de la IA', async () => {
  for (const archivo of [
    'services/evaluadorEconomicoDocumentoComprasService.js',
    'utils/evaluadorCantidadDocumentoCompras.js',
    'services/resolucionEconomicaRevisionDocumentoComprasService.js',
  ]) {
    for (const modulo of (await clausura(path.join(BACKEND_SRC, archivo))).keys()) {
      assert.doesNotMatch(modulo, /interpretacionFactura|Contextual|openai/i, `${archivo} → ${nombre(modulo)}`)
    }
    assert.doesNotMatch(await readFile(path.join(BACKEND_SRC, archivo), 'utf8'), /['"](?:LOCAL|GLOBAL|IA|PERFIL)['"]/, archivo)
  }
})

test('la asociación de descuentos produce la misma economía sea su origen IA, operador o perfil', () => {
  // El origen de la agrupación sólo se valida estructuralmente; no altera el cálculo derivado.
  const datos = {
    schemaVersion: 'compras_documento_v2',
    estructuraColumnasEconomicas: [],
    lineas: [
      { numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: { netoLinea: '1000.00', ivaAlicuota: '21' } },
      { numeroLinea: 2, tipoLinea: 'CONCEPTO', extraido: { netoLinea: '-100.00', ivaAlicuota: '21' } },
    ],
  }
  const resultados = ['IA', 'OPERADOR', 'PERFIL'].map((origen) => {
    const evaluacion = evaluarInterpretacionDescuentos(datos, { version: 1, grupos: [crearGrupoDescuentos(datos, 1, [2], origen)] })
    const vista = aplicarVistaDerivadaDescuentos(datos, { version: 1, grupos: [crearGrupoDescuentos(datos, 1, [2], origen)] })
    return JSON.stringify({ grupos: evaluacion.grupos, absorbidos: [...evaluacion.absorbidos], vista })
  })
  assert.equal(new Set(resultados).size, 1)
  assert.match(resultados[0], /"netoDerivado":"900\.000000"/)
})

test('la respuesta cruda de la IA no puede persistirse en el documento confirmado', async () => {
  const datos = await crearDocumentoV2DesdeFixture()
  assert.doesNotThrow(() => validarDocumentoCompras({ datos, jsonSchemaVersion: 'compras_documento_v2' }))
  for (const clave of ['interpretacionIA', 'sugerenciaContextual', 'respuestaIA', 'advertenciasAplicadas', 'propuestaEconomicaIA']) {
    assert.throws(() => validarDocumentoCompras({ datos: { ...datos, [clave]: {} }, jsonSchemaVersion: 'compras_documento_v2' }), clave)
  }
})

// La única aparición permitida es una opción de ejemplo de la pantalla de diseño de componentes,
// que no participa de ninguna decisión económica.
const EXCEPCIONES_NOMBRES = new Set(['frontend/src/components/ui/UIDesign.jsx'])
const NOMBRES_PROVEEDORES = /baidist|bai-export|maxiconsumo|trafigura|globalterra|global terra|nanni|lincoln|winerod|bastari|puma energy|mayorista lopez/i

test('ningún nombre de proveedor decide economía en el código productivo', async () => {
  const encontrados = []
  for (const archivo of [...await listar(BACKEND_SRC), ...await listar(FRONTEND_SRC)]) {
    if (EXCEPCIONES_NOMBRES.has(nombre(archivo))) continue
    if (NOMBRES_PROVEEDORES.test(await readFile(archivo, 'utf8'))) encontrados.push(nombre(archivo))
  }
  assert.deepEqual(encontrados, [])
})

test('la asociación de descuentos sólo se escribe desde la sugerencia aceptada: no existe asociación manual', async () => {
  // Caracterización del comportamiento vigente (no es una regla a preservar como diseño): en el
  // frontend nadie crea grupos de descuentos y la única escritura de la asociación confirmada es la
  // aceptación atómica de una sugerencia (contextual de descuentos o, desde la Etapa 2, integral).
  // Sin IA, el caso queda bloqueado en Review; lo cubrirá el futuro camino de contingencia, no una
  // heurística nueva.
  const escrituras = []
  const creaciones = []
  for (const archivo of await listar(FRONTEND_SRC)) {
    const fuente = await readFile(archivo, 'utf8')
    if (/interpretacionDescuentosConfirmada:\s*structuredClone/.test(fuente)) escrituras.push(nombre(archivo))
    if (/crearGrupoDescuentos\(/.test(fuente) && !/export const crearGrupoDescuentos/.test(fuente)) creaciones.push(nombre(archivo))
  }
  // Desde la IA por etapas, la etapa económica es otra aceptación explícita de una propuesta.
  assert.deepEqual(escrituras, [
    'frontend/src/components/documentos/iaEtapasEstado.js',
    'frontend/src/components/documentos/revisionDocumentoComprasState.js',
    'frontend/src/components/documentos/sugerenciaIntegralEstado.js',
  ])
  assert.deepEqual(creaciones, [])
  const estado = await readFile(path.join(FRONTEND_SRC, 'components', 'documentos', 'revisionDocumentoComprasState.js'), 'utf8')
  const inicio = estado.indexOf('export const aceptarSugerenciaContextual')
  const fin = estado.indexOf('\nexport const', inicio + 1)
  assert.match(estado.slice(inicio, fin), /interpretacionDescuentosConfirmada:\s*structuredClone\(interpretacionDescuentos\)/)
  const integral = await readFile(path.join(FRONTEND_SRC, 'components', 'documentos', 'sugerenciaIntegralEstado.js'), 'utf8')
  const inicioIntegral = integral.indexOf('export const aceptarSugerenciaIntegral')
  const finIntegral = integral.indexOf('\nexport const', inicioIntegral + 1)
  assert.match(integral.slice(inicioIntegral, finIntegral), /interpretacionDescuentosConfirmada:\s*structuredClone\(propuesta\.agrupaciones\)/)
  assert.equal(integral.match(/interpretacionDescuentosConfirmada:\s*structuredClone/g).length, 1)
})
