import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  ENTRADA_INTEGRAL_5, PROMPT_INTEGRAL_5, RESPUESTA_INTEGRAL_5, crearCoordinadorConsulta, estadoInicialConsulta, firmaConfirmaciones, preparacionVigente, puedeConsultar,
} from '../src/components/laboratorioIa/consultaIntegral5.js'
import { interpretarIntegral, obtenerEjecucionLaboratorio, obtenerEntradaIntegral5Laboratorio } from '../src/services/laboratorioIaService.js'

// Laboratorio IA — Etapa 2.4 en la pantalla: «Nueva consulta IA» con INTEGRAL_5. Servidor y API simulados: no se consulta a la IA.

const DOC = '11111111-1111-4111-8111-111111111111'
const ENTRADA = { version: ENTRADA_INTEGRAL_5, confirmadoPorOperador: { renglones: [{ numeroLinea: 2, articuloSesId: 7703, modoFacturacion: 'PACK', unidadesPorPackConfirmadas: 6 }] } }
const preparada = (extra = {}) => ({ version: ENTRADA_INTEGRAL_5, preparada: true, entrada: ENTRADA, requeridos: 5, confirmados: 5, problemas: [], advertencias: [], ...extra })
const noPreparada = () => ({ version: ENTRADA_INTEGRAL_5, preparada: false, entrada: null, requeridos: 5, confirmados: 3, problemas: [{ numeroLinea: 4, codigo: 'PRESENTACION_PENDIENTE', mensaje: 'La presentación no está confirmada.' }], advertencias: [] })

// API simulada con registro de llamadas y compuertas para controlar el orden.
const crearApi = ({ respuestaPreparar = preparada(), errorInterpretar = null, puertaInterpretar = null, errorPreparar = null } = {}) => {
  const llamadas = []
  return {
    llamadas,
    api: {
      preparar: async () => { llamadas.push('preparar'); if (errorPreparar) throw errorPreparar; return typeof respuestaPreparar === 'function' ? respuestaPreparar() : respuestaPreparar },
      interpretar: async (documentoId, ...resto) => {
        llamadas.push(['interpretar', documentoId, ...resto])
        if (puertaInterpretar) await puertaInterpretar
        if (errorInterpretar) throw errorInterpretar
        return { ejecucionId: 'e1', estadoEjecucion: 'COMPLETADA', guardada: true }
      },
      abrir: async (_doc, ejecucionId) => { llamadas.push(['abrir', ejecucionId]); return { ejecucionId, estadoEjecucion: 'COMPLETADA', evaluacionEconomica: { evaluada: true } } },
    },
  }
}
const coordinar = (opciones) => {
  const simulada = crearApi(opciones)
  const estados = []
  const coordinador = crearCoordinadorConsulta({ documentoId: DOC, api: simulada.api, alCambiar: (estado) => estados.push(estado) })
  return { ...simulada, coordinador, estados }
}
const posts = (llamadas) => llamadas.filter((llamada) => Array.isArray(llamada) && llamada[0] === 'interpretar')

test('constantes: coinciden con las versiones reales del contrato INTEGRAL_5 del servidor', async () => {
  const contrato = await import('../../backend/scripts/experimentos/contratoIntegral5LaboratorioIa.js')
  assert.equal(PROMPT_INTEGRAL_5, contrato.VERSION_INSTRUCCIONES_INTEGRAL_5)
  assert.equal(ENTRADA_INTEGRAL_5, contrato.VERSION_ENTRADA_INTEGRAL_5)
  assert.equal(RESPUESTA_INTEGRAL_5, contrato.VERSION_RESPUESTA_INTEGRAL_5)
})

test('preparación incompleta: el diálogo no se abre y no hay forma de confirmar ni de consultar', async () => {
  const { coordinador, llamadas } = coordinar({ respuestaPreparar: noPreparada() })
  const resultado = await coordinador.pedirConfirmacion('firma-1')
  assert.deepEqual(resultado, { abrir: false })
  const estado = coordinador.obtenerEstado()
  assert.equal(estado.dialogoAbierto, false)
  assert.equal(estado.preparacion.preparada, false)
  assert.equal(puedeConsultar(estado, 'firma-1'), false)
  assert.equal(await coordinador.confirmar('firma-1'), null)
  assert.equal(posts(llamadas).length, 0, 'ni siquiera forzando la confirmación hay POST')
  // Un error al preparar tampoco habilita nada: no queda ninguna preparación.
  const fallida = coordinar({ errorPreparar: new Error('El servidor no responde') })
  assert.deepEqual(await fallida.coordinador.pedirConfirmacion('firma-1'), { abrir: false })
  assert.equal(fallida.coordinador.obtenerEstado().preparacion, null)
  assert.match(fallida.coordinador.obtenerEstado().errorPreparacion, /no responde/)
  assert.equal(await fallida.coordinador.confirmar('firma-1'), null)
  assert.equal(posts(fallida.llamadas).length, 0)
  // Una respuesta que no dice «preparada: true» (p. ej. sin el campo) tampoco habilita.
  const ambigua = coordinar({ respuestaPreparar: { entrada: ENTRADA } })
  assert.deepEqual(await ambigua.coordinador.pedirConfirmacion('f'), { abrir: false })
})

test('preparación completa: se renueva antes de abrir el diálogo y luego se puede confirmar', async () => {
  const { coordinador, llamadas } = coordinar()
  assert.equal(coordinador.obtenerEstado(), estadoInicialConsulta)
  assert.deepEqual(await coordinador.pedirConfirmacion('firma-1'), { abrir: true })
  assert.deepEqual(llamadas, ['preparar'], 'la preparación se pidió antes de abrir el diálogo y todavía no hay consulta')
  const estado = coordinador.obtenerEstado()
  assert.equal(estado.dialogoAbierto, true)
  assert.equal(puedeConsultar(estado, 'firma-1'), true)
  assert.equal(estado.preparacion.entrada.version, 'LABORATORIO_IA_ENTRADA_2', 'la vista previa es ENTRADA_2')
})

test('POST sin matching ni presentaciones: el cliente real manda un cuerpo vacío', async () => {
  const anterior = globalThis.fetch
  const solicitudes = []
  try {
    globalThis.fetch = async (url, opciones = {}) => {
      const ruta = String(url).replace(/^.*\/api/, '')
      solicitudes.push([ruta, opciones.method ?? 'GET', opciones.body ?? null])
      if (ruta.endsWith('/entrada-integral-5')) return new Response(JSON.stringify({ ok: true, ...preparada() }), { status: 200 })
      if (ruta.endsWith('/interpretacion-integral')) return new Response(JSON.stringify({ ok: true, ejecucionId: 'e1', estadoEjecucion: 'COMPLETADA', entrada: ENTRADA, validacion: { valida: true, errores: [] }, respuesta: {}, guardada: true }), { status: 200 })
      return new Response(JSON.stringify({ ok: true, ejecucionId: 'e1', estadoEjecucion: 'COMPLETADA', entrada: ENTRADA, validacion: { valida: true, errores: [] }, respuesta: {}, evaluacionEconomica: { evaluada: true } }), { status: 200 })
    }
    const coordinador = crearCoordinadorConsulta({ documentoId: DOC, api: { preparar: obtenerEntradaIntegral5Laboratorio, interpretar: interpretarIntegral, abrir: obtenerEjecucionLaboratorio } })
    await coordinador.pedirConfirmacion('f')
    const salida = await coordinador.confirmar('f')
    assert.deepEqual(solicitudes.map(([ruta, metodo]) => `${metodo} ${ruta}`), [
      `GET /laboratorio-ia/documentos/${DOC}/entrada-integral-5`,
      `POST /laboratorio-ia/documentos/${DOC}/interpretacion-integral`,
      `GET /laboratorio-ia/documentos/${DOC}/ejecuciones/e1`,
    ])
    const post = solicitudes.find(([, metodo]) => metodo === 'POST')
    assert.equal(post[2], '{}')
    assert.doesNotMatch(post[2], /matching|presentacion|articulo|modoFacturacion/)
    assert.equal(salida.ejecucion.evaluacionEconomica.evaluada, true, 'se abre el detalle de la ejecución (con la evaluación de la Etapa 2.3)')
    assert.equal(salida.guardada, true)
  } finally {
    globalThis.fetch = anterior
  }
})

test('invalidación visual: si cambian las confirmaciones de la sección C la preparación deja de ser vigente y no se puede confirmar', async () => {
  const { coordinador, llamadas } = coordinar()
  const firmaA = firmaConfirmaciones({ registros: { 2: { numeroLinea: 2, articuloSesId: 7703, estado: 'CONFIRMADO', matchingCorrecto: true, modoFacturacion: 'UNIDAD', unidadesPorPack: null, confirmadoEn: 't1' } }, invalidadas: {} })
  await coordinador.pedirConfirmacion(firmaA)
  assert.equal(preparacionVigente(coordinador.obtenerEstado(), firmaA), true)
  // El operador cambia la presentación del renglón 2 en la sección C.
  const firmaB = firmaConfirmaciones({ registros: { 2: { numeroLinea: 2, articuloSesId: 7703, estado: 'CONFIRMADO', matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: 6, confirmadoEn: 't2' } }, invalidadas: {} })
  assert.notEqual(firmaA, firmaB)
  assert.equal(preparacionVigente(coordinador.obtenerEstado(), firmaB), false)
  assert.equal(puedeConsultar(coordinador.obtenerEstado(), firmaB), false)
  assert.equal(await coordinador.confirmar(firmaB), null, 'con la preparación vieja no se consulta')
  assert.equal(posts(llamadas).length, 0)
  // Una invalidación en la sección C también cambia la firma; lo que no es de la sección C, no.
  const conInvalidada = firmaConfirmaciones({ registros: {}, invalidadas: { 2: [{}] } })
  assert.notEqual(conInvalidada, firmaConfirmaciones({ registros: {}, invalidadas: {} }))
  assert.equal(firmaConfirmaciones({ registros: { 2: { numeroLinea: 2, articuloSesId: 1, otraCosa: 'x' } }, invalidadas: {} }), firmaConfirmaciones({ registros: { 2: { numeroLinea: 2, articuloSesId: 1, otraCosa: 'y' } }, invalidadas: {} }))
  // Pedir la confirmación otra vez renueva la preparación con la firma nueva.
  assert.deepEqual(await coordinador.pedirConfirmacion(firmaB), { abrir: true })
  assert.equal(preparacionVigente(coordinador.obtenerEstado(), firmaB), true)
})

test('una confirmación produce un solo POST: la doble pulsación y la confirmación sin diálogo no consultan; reconfirmar sí (otra consulta)', async () => {
  let liberar
  const puertaInterpretar = new Promise((resolve) => { liberar = resolve })
  const { coordinador, llamadas } = coordinar({ puertaInterpretar })
  await coordinador.pedirConfirmacion('f')
  const primera = coordinador.confirmar('f')
  const segunda = coordinador.confirmar('f')
  const tercera = coordinador.pedirConfirmacion('f')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(coordinador.obtenerEstado().ejecutando, true)
  assert.equal(posts(llamadas).length, 1)
  assert.equal(await segunda, null, 'la segunda pulsación se ignora')
  assert.deepEqual(await tercera, { abrir: false }, 'con una consulta en curso no se pide otra confirmación')
  liberar()
  const salida = await primera
  assert.equal(salida.ejecucion.ejecucionId, 'e1')
  assert.equal(posts(llamadas).length, 1, 'un solo POST')
  assert.equal(coordinador.obtenerEstado().ejecutando, false)
  assert.equal(coordinador.obtenerEstado().dialogoAbierto, false)
  // Sin volver a abrir el diálogo no hay consulta.
  assert.equal(await coordinador.confirmar('f'), null)
  assert.equal(posts(llamadas).length, 1)
  // Una nueva confirmación explícita posterior puede producir otra consulta (decisión aprobada: sin idempotencia).
  await coordinador.pedirConfirmacion('f')
  await coordinador.confirmar('f')
  assert.equal(posts(llamadas).length, 2)
})

test('cancelar el diálogo no consulta; un error de la consulta se informa y no se reintenta', async () => {
  const cancelada = coordinar()
  await cancelada.coordinador.pedirConfirmacion('f')
  cancelada.coordinador.cancelar()
  assert.equal(cancelada.coordinador.obtenerEstado().dialogoAbierto, false)
  assert.equal(await cancelada.coordinador.confirmar('f'), null)
  assert.equal(posts(cancelada.llamadas).length, 0)

  const fallida = coordinar({ errorInterpretar: new Error('La IA no está configurada') })
  await fallida.coordinador.pedirConfirmacion('f')
  assert.equal(await fallida.coordinador.confirmar('f'), null)
  assert.equal(posts(fallida.llamadas).length, 1, 'no hay reintento automático')
  assert.match(fallida.coordinador.obtenerEstado().error, /no está configurada/)
  assert.equal(fallida.coordinador.obtenerEstado().ejecutando, false)
  assert.equal(fallida.llamadas.some((llamada) => Array.isArray(llamada) && llamada[0] === 'abrir'), false)
})

test('pantalla: vista previa de ENTRADA_2, preparación desactualizada y diferencia entre estructura válida e interpretación verificada', async () => {
  const { fileURLToPath } = await import('node:url')
  const { createServer } = await import('vite')
  const { default: React } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: react } = await import('@vitejs/plugin-react')
  const servidor = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false, envDir: false, appType: 'custom', logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
    plugins: [react()],
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    ssr: { external: true },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  try {
    const { default: EntradaIntegral5 } = await servidor.ssrLoadModule('/src/components/laboratorioIa/EntradaIntegral5.jsx')
    const { default: ResultadoIntegral5 } = await servidor.ssrLoadModule('/src/components/laboratorioIa/ResultadoIntegral5.jsx')
    const estado = { ...estadoInicialConsulta, preparacion: preparada() }
    const vista = (props) => renderToStaticMarkup(React.createElement(EntradaIntegral5, { estado, onVerJson() {}, ...props }))

    const conJson = vista({ vigente: true, verJson: true })
    assert.match(conJson, /Entrada preparada/)
    assert.match(conJson, /LABORATORIO_IA_ENTRADA_2/)
    assert.match(conJson, /confirmadoPorOperador/)
    assert.doesNotMatch(vista({ vigente: true, verJson: false }), /<pre/)

    const desactualizada = vista({ vigente: false, verJson: true })
    assert.match(desactualizada, /quedó desactualizada: las confirmaciones de la sección C cambiaron/)
    assert.doesNotMatch(desactualizada, /<pre|Entrada preparada/, 'una preparación vieja no se muestra como vigente')

    const incompleta = renderToStaticMarkup(React.createElement(EntradaIntegral5, { estado: { ...estadoInicialConsulta, preparacion: noPreparada() }, vigente: true }))
    assert.match(incompleta, /Entrada no preparada/)
    assert.match(incompleta, /Renglón 4<\/strong> · PRESENTACION_PENDIENTE/)

    // Consulta completada y estructura válida ≠ interpretación económica verificada.
    const contrato = { version: RESPUESTA_INTEGRAL_5, nombre: 'INTEGRAL_5', estado: 'ACTIVO', soporte: { visualizacionIntegral5: true } }
    const sinEvaluar = renderToStaticMarkup(React.createElement(ResultadoIntegral5, { resultado: { estadoEjecucion: 'COMPLETADA', contrato: { ...contrato, validacionEstructural: { valida: true, errores: [] } }, evaluacionEconomica: null } }))
    assert.match(sinEvaluar, /Consulta: <strong>COMPLETADA<\/strong>/)
    assert.match(sinEvaluar, /Estructura de la respuesta:[\s\S]*?<strong>válida<\/strong>/)
    assert.match(sinEvaluar, /Interpretación económica:[\s\S]*?<strong>sin verificar<\/strong>/)
    assert.match(sinEvaluar, /no significa que la interpretación económica esté validada/)
    const invalida = renderToStaticMarkup(React.createElement(ResultadoIntegral5, { resultado: { estadoEjecucion: 'COMPLETADA', contrato: { ...contrato, validacionEstructural: { valida: false, errores: ['x'] } }, evaluacionEconomica: { evaluada: false, mensaje: 'La respuesta no cumple la estructura del contrato INTEGRAL_5: no se ejecuta ninguna fórmula.', errores: ['x'] } } }))
    assert.match(invalida, /Estructura de la respuesta:[\s\S]*?<strong>inválida<\/strong>/)
    assert.match(invalida, /no se ejecuta ninguna fórmula/)
  } finally {
    await servidor.close()
  }
})

test('sección D: un único botón de consulta con el diálogo que identifica PDF, entrada INTEGRAL_5 y PROMPT_7; sin matching del navegador', async () => {
  const fuente = await readFile(new URL('../src/components/laboratorioIa/InterpretacionIntegralIa.jsx', import.meta.url), 'utf8')
  assert.equal(fuente.split('Nueva consulta a la IA').length - 1, 2, 'el botón y el título del diálogo')
  assert.equal(fuente.split('onClick={() => void pedirConsulta()}').length - 1, 1, 'un único botón que inicia la consulta')
  for (const texto of ['pdfNombreOriginal', 'pdfSha256', 'LABORATORIO_IA_ENTRADA_2', '${PROMPT_INTEGRAL_5}', 'otra consulta con costo']) assert.ok(fuente.includes(texto), texto)
  assert.ok(fuente.includes('open={estadoConsulta.dialogoAbierto && puedeConsultar(estadoConsulta, firmaConfirmaciones)}'), 'la confirmación se bloquea si la preparación no es vigente y preparada')
  assert.ok(fuente.includes('disabled={preparando || ejecutando || confirmacionesPendientes}'))
  assert.doesNotMatch(fuente, /obtenerEntradaIntegral\b|interpretarIntegral\(|matching=\{consulta\}/)
  // Los visores históricos (INTEGRAL_1/2/3) siguen en la misma sección, detrás del contrato que informa el servidor.
  assert.ok(fuente.includes("{resultado?.ejecucion && resultado.validacion && contratoSoporta(resultado.contrato, 'visualizacion') && ("))
  assert.ok(fuente.includes('<ResultadoInterpretacion'))
  assert.ok(fuente.includes('matchingCambiado={firmaEjecutada !== firma}'))
  const hook = await readFile(new URL('../src/components/laboratorioIa/useConsultaIntegral5.js', import.meta.url), 'utf8')
  assert.equal([...hook.matchAll(/interpretar: interpretarIntegral/g)].length, 1)
})
