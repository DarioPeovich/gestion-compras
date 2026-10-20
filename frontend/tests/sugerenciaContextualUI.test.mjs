import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  RESULTADOS_SOLICITUD,
  crearControladorSugerenciaContextual,
} from '../src/components/documentos/sugerenciaContextualFlujo.js'
import {
  resumirInterpretacionConfirmada,
  resumirSugerencia,
} from '../src/components/documentos/sugerenciaContextualVista.js'
import { crearGrupoDescuentos } from '../src/utils/descuentosComercialesAbsorbidos.js'

const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')

// Promesa controlable para simular una solicitud en vuelo.
const diferida = () => {
  let resolver
  let rechazar
  const promesa = new Promise((resolve, reject) => { resolver = resolve; rechazar = reject })
  return { promesa, resolver, rechazar }
}
const aplicable = (extra = {}) => ({
  estado: 'APLICABLE', aplicable: true, bloqueos: [], advertencias: [], ...extra,
})

const crearBanco = ({ respuestas = [] } = {}) => {
  const registro = { llamadas: 0, registradas: [], cambios: [], clave: 'insumos-1' }
  const pendientes = respuestas.slice()
  const controlador = crearControladorSugerenciaContextual({
    solicitar: () => {
      registro.llamadas += 1
      return pendientes.shift().promesa
    },
    obtenerClaveVigente: () => registro.clave,
    alRegistrar: (respuesta, clave) => registro.registradas.push({ respuesta, clave }),
    alCambio: (cambio) => registro.cambios.push(cambio),
  })
  return { registro, controlador }
}

// ───────────────────────────── disparo explícito y concurrencia ─────────────────────────────

test('construir el controlador no realiza ninguna llamada: sólo una acción expresa la dispara', () => {
  const { registro } = crearBanco({ respuestas: [diferida()] })
  assert.equal(registro.llamadas, 0)
  assert.deepEqual(registro.cambios, [])
})

test('un clic produce una sola llamada y registra la sugerencia aplicable con su clave', async () => {
  const pedido = diferida()
  const { registro, controlador } = crearBanco({ respuestas: [pedido] })
  const ejecucion = controlador.iniciar()
  assert.equal(registro.llamadas, 1)
  assert.equal(controlador.estaEnCurso(), true)
  pedido.resolver(aplicable({ marca: 'A' }))
  assert.equal(await ejecucion, RESULTADOS_SOLICITUD.REGISTRADA)
  assert.equal(registro.llamadas, 1)
  assert.deepEqual(registro.registradas, [{ respuesta: aplicable({ marca: 'A' }), clave: 'insumos-1' }])
  assert.equal(controlador.estaEnCurso(), false)
  assert.equal(registro.cambios[0].solicitando, true)
  assert.equal(registro.cambios.at(-1).solicitando, false)
})

test('un doble clic durante la espera no duplica la inferencia', async () => {
  const pedido = diferida()
  const { registro, controlador } = crearBanco({ respuestas: [pedido, diferida()] })
  const primera = controlador.iniciar()
  const segunda = await controlador.iniciar()
  const tercera = await controlador.iniciar()
  assert.equal(segunda, RESULTADOS_SOLICITUD.IGNORADA)
  assert.equal(tercera, RESULTADOS_SOLICITUD.IGNORADA)
  assert.equal(registro.llamadas, 1)
  pedido.resolver(aplicable())
  assert.equal(await primera, RESULTADOS_SOLICITUD.REGISTRADA)
  assert.equal(registro.registradas.length, 1)
})

test('un error no modifica nada, no se reintenta solo y permite una nueva acción expresa', async () => {
  const fallida = diferida()
  const segunda = diferida()
  const { registro, controlador } = crearBanco({ respuestas: [fallida, segunda] })
  const ejecucion = controlador.iniciar()
  fallida.rechazar(new Error('Error interno del servidor'))
  assert.equal(await ejecucion, RESULTADOS_SOLICITUD.ERROR)
  assert.equal(registro.llamadas, 1, 'sin reintento automático')
  assert.deepEqual(registro.registradas, [])
  assert.ok(registro.cambios.some((c) => c.error === 'No se pudo analizar la interpretación económica.'))
  assert.ok(registro.cambios.every((c) => c.error !== 'Error interno del servidor'))
  assert.equal(controlador.estaEnCurso(), false)

  const nueva = controlador.iniciar()
  segunda.resolver(aplicable())
  assert.equal(await nueva, RESULTADOS_SOLICITUD.REGISTRADA)
  assert.equal(registro.llamadas, 2)
})

test('PARCIAL y NO_APLICABLE muestran el diagnóstico y no registran una sugerencia aplicable', async () => {
  for (const estado of ['PARCIAL', 'NO_APLICABLE']) {
    const pedido = diferida()
    const { registro, controlador } = crearBanco({ respuestas: [pedido] })
    const ejecucion = controlador.iniciar()
    const diagnostico = {
      estado, aplicable: false, bloqueos: [{ codigo: 'COBERTURA_INCOMPLETA', mensaje: 'x', renglones: [] }],
    }
    pedido.resolver(diagnostico)
    assert.equal(await ejecucion, RESULTADOS_SOLICITUD.DIAGNOSTICO, estado)
    assert.deepEqual(registro.registradas, [], estado)
    assert.deepEqual(registro.cambios.find((c) => c.diagnostico)?.diagnostico, diagnostico, estado)
  }
  // Una respuesta que dice aplicable pero no es APLICABLE tampoco se registra.
  const incoherente = diferida()
  const { registro, controlador } = crearBanco({ respuestas: [incoherente] })
  const ejecucion = controlador.iniciar()
  incoherente.resolver({ estado: 'PARCIAL', aplicable: true, bloqueos: [] })
  assert.equal(await ejecucion, RESULTADOS_SOLICITUD.DIAGNOSTICO)
  assert.deepEqual(registro.registradas, [])
})

// ───────────────────────────── respuestas tardías u obsoletas ─────────────────────────────

test('una respuesta cuyos insumos cambiaron durante la espera no se registra', async () => {
  const pedido = diferida()
  const { registro, controlador } = crearBanco({ respuestas: [pedido] })
  const ejecucion = controlador.iniciar()
  registro.clave = 'insumos-2' // el operador cambió proveedor, cantidades, reglas, etc.
  pedido.resolver(aplicable())
  assert.equal(await ejecucion, RESULTADOS_SOLICITUD.OBSOLETA)
  assert.deepEqual(registro.registradas, [])
  assert.ok(registro.cambios.some((c) => c.obsoleta === true))
  assert.equal(controlador.estaEnCurso(), false)
})

test('una respuesta de una página desmontada o de una solicitud superada no se registra', async () => {
  const anterior = diferida()
  const posterior = diferida()
  const { registro, controlador } = crearBanco({ respuestas: [anterior, posterior] })
  const primera = controlador.iniciar()
  // La pantalla se desmonta y vuelve a montarse: la solicitud anterior queda superada.
  controlador.cancelar()
  controlador.activar()
  const segunda = controlador.iniciar()
  posterior.resolver(aplicable({ marca: 'nueva' }))
  assert.equal(await segunda, RESULTADOS_SOLICITUD.REGISTRADA)
  anterior.resolver(aplicable({ marca: 'vieja' }))
  assert.equal(await primera, RESULTADOS_SOLICITUD.DESCARTADA)
  assert.deepEqual(registro.registradas.map((r) => r.respuesta.marca), ['nueva'])

  const desmontada = diferida()
  const banco = crearBanco({ respuestas: [desmontada] })
  const ejecucion = banco.controlador.iniciar()
  banco.controlador.cancelar()
  desmontada.resolver(aplicable())
  assert.equal(await ejecucion, RESULTADOS_SOLICITUD.DESCARTADA)
  assert.deepEqual(banco.registro.registradas, [])
  assert.equal(await banco.controlador.iniciar(), RESULTADOS_SOLICITUD.IGNORADA)
})

// ───────────────────────────── presentación ─────────────────────────────

const datosVista = () => ({
  lineas: [
    { numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: { descripcion: 'Artículo uno', netoLinea: '7376.34', ivaAlicuota: '21.00' } },
    { numeroLinea: 2, tipoLinea: 'CONCEPTO', extraido: { descripcion: 'Bonificación', netoLinea: '-1069.56', ivaAlicuota: '21.00' } },
  ],
})

test('la vista de una sugerencia aplicable proyecta lo que se aplicará con valores calculados por SES', () => {
  const datos = {
    schemaVersion: 'compras_documento_v2',
    ...datosVista(),
    estructuraColumnasEconomicas: [],
  }
  const interpretacionDescuentos = {
    version: 1, grupos: [crearGrupoDescuentos(datos, 1, [2], 'IA')],
  }
  const sugerencia = {
    interpretacionIA: { respuesta: { lineasEconomicas: [{ precioUnitarioNeto: '1.00', importeNeto: '1.00' }] } },
    interpretacionDescuentos,
    // La verificación sólo aporta diagnósticos: no es una fuente independiente de la relación.
    verificacion: {
      grupos: [{ idPropuesto: 'L9', articuloNumeroLinea: 77, renglonesAbsorbidos: [88], valido: true, netoDerivado: '1.000000' }],
    },
    propuestasEconomicas: [{
      numeroLinea: 1,
      estado: 'PROPUESTA',
      resolucionEconomica: { precioCosto: { estado: 'PROPUESTA', valorUnitarioSesPropuesto: '1051.130000' } },
    }],
  }
  const filas = resumirSugerencia({ sugerencia, datos })
  assert.equal(filas.length, 1)
  const [fila] = filas
  assert.equal(fila.articuloNumeroLinea, 1)
  assert.equal(fila.articuloDescripcion, 'Artículo uno')
  assert.deepEqual(fila.descuentos, [{ numeroLinea: 2, descripcion: 'Bonificación', importe: '-1069.56' }])
  assert.equal(fila.netoDerivado, '6306.780000')
  assert.equal(fila.costoUnitarioSes, '1051.130000')
  assert.equal(fila.verificadaPorSes, true)
  const texto = JSON.stringify(filas)
  assert.equal(texto.includes('"1.00"'), false)
  assert.equal(texto.includes('77') || texto.includes('88'), false)
})

test('el diagnóstico no aplicable describe los grupos sin presentar resultados económicos', () => {
  const [noVerificada] = resumirSugerencia({
    sugerencia: {
      interpretacionDescuentos: null,
      verificacion: { grupos: [{ idPropuesto: 'L1', articuloNumeroLinea: 1, renglonesAbsorbidos: [2], valido: false, motivos: ['X'] }] },
      propuestasEconomicas: [],
    },
    datos: datosVista(),
  })
  assert.equal(noVerificada.verificadaPorSes, false)
  assert.deepEqual(noVerificada.motivos, ['X'])
  assert.equal(noVerificada.costoUnitarioSes, null)
  assert.equal(noVerificada.netoDerivado, null)
})

test('la interpretación confirmada se resume y marca como no vigente si quedó obsoleta', () => {
  const datos = { schemaVersion: 'compras_documento_v2', ...datosVista(), estructuraColumnasEconomicas: [] }
  datos.interpretacionDescuentosConfirmada = {
    version: 1, grupos: [crearGrupoDescuentos(datos, 1, [2], 'IA')],
  }
  const vigente = resumirInterpretacionConfirmada(datos)
  assert.equal(vigente.vigente, true)
  assert.equal(vigente.grupos[0].origen, 'IA')
  assert.equal(vigente.grupos[0].articuloDescripcion, 'Artículo uno')
  assert.equal(vigente.grupos[0].descuentos[0].importe, '-1069.56')

  datos.lineas[1].extraido.netoLinea = '-1000.00'
  const obsoleta = resumirInterpretacionConfirmada(datos)
  assert.equal(obsoleta.vigente, false)
  assert.equal(obsoleta.grupos[0].valido, false)
  assert.equal(obsoleta.grupos[0].motivo, 'HUELLA_OBSOLETA')
  assert.equal(resumirInterpretacionConfirmada({ lineas: [] }), null)
})

// ───────────────────────────── estructura de la UI ─────────────────────────────

test('el panel ofrece las acciones acordadas, separa IA, SES y resultado, y no tiene selectores', async () => {
  const panel = await leer('../src/components/documentos/SESSugerenciaDescuentosIA.jsx')
  for (const texto of [
    'Analizar descuentos con IA', 'Aplicar propuesta', 'Descartar', 'Interpretación propuesta por la IA',
    'Verificado por SES', 'Resultado calculado por SES', 'Descartar interpretación',
    'puede demorar', 'MENSAJE_INTERPRETACION_DESCUENTOS_NO_VIGENTE',
  ]) {
    assert.ok(panel.includes(texto), texto)
  }
  assert.doesNotMatch(panel, /<select|SESSelect|SESField/)
  // «Aplicar propuesta» sólo existe dentro del bloque de una sugerencia aplicable registrada.
  const bloqueSugerencia = panel.slice(panel.indexOf('{sugerencia && ('), panel.indexOf('{diagnostico && ('))
  assert.ok(bloqueSugerencia.includes('onClick={onAplicar}'))
  assert.equal(panel.split('onClick={onAplicar}').length - 1, 1)
  assert.equal(panel.slice(panel.indexOf('{diagnostico && (')).includes('onAplicar'), false)
  // El panel no reconstruye asociaciones, reglas ni costos.
  assert.doesNotMatch(panel, /aceptarSugerenciaContextual|aplicarVistaDerivada|reglaPrecioCostoCanonica|crearGrupoDescuentos/)
  // El descarte de una interpretación confirmada pide confirmación.
  assert.match(panel, /SESConfirmDialog[\s\S]*onDescartarConfirmada\(\)/)
})

test('el disparo es sólo por acción expresa: ningún efecto ni la carga de la página llaman al análisis', async () => {
  const [pagina, hook] = await Promise.all([
    leer('../src/components/documentos/RevisionDocumentoComprasPage.jsx'),
    leer('../src/components/documentos/useSugerenciaContextual.js'),
  ])
  assert.equal(pagina.includes('sugerirInterpretacionEconomica'), false)
  assert.equal(pagina.includes('.iniciar('), false)
  assert.match(pagina, /useSugerenciaContextual\(\{/)
  assert.equal(hook.split('.iniciar(').length - 1, 1)
  const analizar = hook.slice(hook.indexOf('const analizar = useCallback'), hook.indexOf('const aplicar = useCallback'))
  assert.ok(analizar.includes('.iniciar('))
  // Ningún useEffect contiene la solicitud.
  for (const efecto of hook.split('useEffect(').slice(1)) {
    const cuerpo = efecto.slice(0, efecto.indexOf('}, ['))
    assert.equal(cuerpo.includes('iniciar') || cuerpo.includes('sugerirInterpretacionEconomica'), false)
  }
  // Aplicar usa únicamente aceptarSugerenciaContextual sobre la sugerencia registrada.
  assert.match(hook, /aceptarSugerenciaContextual\(actual, undefined, \{ documentoId: documentoIdRef\.current \}\)/)
  // La respuesta se valida (coherencia entre lo mostrado y lo aplicable) antes de registrarse.
  assert.match(hook, /validarRespuesta:[\s\S]*verificarCoherenciaSugerenciaAplicable/)
  assert.doesNotMatch(hook, /construirReglaFormulaPrecio|reglaPrecioCostoCanonica|crearGrupoDescuentos/)
})

test('el panel se ubica en el paso Precio de costo, antes del asistente, sin lógica por proveedor', async () => {
  const pagina = await leer('../src/components/documentos/RevisionDocumentoComprasPage.jsx')
  const paso = pagina.slice(pagina.indexOf("pasoWizardActual === 'BONIFICACION'"))
  assert.ok(paso.indexOf('<SESSugerenciaDescuentosIA') > 0)
  assert.ok(paso.indexOf('<SESSugerenciaDescuentosIA') < paso.indexOf('<SESBonificacionWizard'))
  const archivos = await Promise.all([
    'SESSugerenciaDescuentosIA.jsx', 'useSugerenciaContextual.js',
    'sugerenciaContextualFlujo.js', 'sugerenciaContextualVista.js',
  ].map((nombre) => leer(`../src/components/documentos/${nombre}`)))
  for (const fuente of archivos) {
    assert.doesNotMatch(fuente, /globalterra|baidist|trafigura|maxiconsumo|lincoln|nanni|bastari|cuit|razonSocial/i)
  }
})

test('la página ofrece el análisis sólo con la capacidad del backend y conserva la interpretación confirmada', async () => {
  const pagina = await leer('../src/components/documentos/RevisionDocumentoComprasPage.jsx')
  assert.match(pagina, /setIaDescuentosHabilitada\(resultado\.capacidades\?\.interpretacionContextualIA === true\)/)
  // La acción independiente de descuentos no se ofrece (la reemplaza la etapa ECONOMIA): el panel
  // sólo conserva la interpretación ya confirmada, sin habilitar un análisis nuevo.
  assert.doesNotMatch(pagina, /hayDescuentosParaAnalizar/)
  assert.match(pagina, /interpretacionDescuentosConfirmada != null && \(\s*<SESSugerenciaDescuentosIA/)
  assert.match(pagina, /iaHabilitada=\{false\}/)
})
