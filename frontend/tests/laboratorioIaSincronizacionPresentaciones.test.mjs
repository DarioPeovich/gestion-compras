import assert from 'node:assert/strict'
import test from 'node:test'

import {
  crearSincronizadorPresentaciones, esperarOperacionesPendientes, estadoDeLinea, estadoInicialPresentaciones,
} from '../src/components/laboratorioIa/sincronizadorPresentaciones.js'
import { estadoPresentacion } from '../src/components/laboratorioIa/laboratorioIaPresentaciones.js'

// Laboratorio IA — sincronización por renglón de las presentaciones y los cambios de artículo SES. Servidor simulado con
// el mismo comportamiento que el backend aprobado (archiva la confirmación de otro artículo al cambiar o al reconfirmar),
// fallas inyectables y compuertas para controlar el orden de las respuestas.

const DOC = '11111111-1111-4111-8111-111111111111'
const A = 7703
const B = 7705
const L = 2

const compuerta = () => {
  let abrir
  const promesa = new Promise((resolve) => { abrir = resolve })
  return { promesa, abrir }
}
const confirmadaDe = (articuloSesId) => ({ numeroLinea: L, articuloSesId, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: 6, estado: 'CONFIRMADO', confirmadoEn: 'ayer', vigencia: { vigente: true, motivo: null } })

const crearServidor = ({ inicial = {} } = {}) => {
  const servidor = {
    renglones: { ...inicial },
    invalidadas: [],
    llamadas: [],
    fallos: { obtener: 0, guardar: null, cambiarArticulo: null },
    compuertas: { guardar: [], cambiarArticulo: [] },
    archivar(numeroLinea, articuloNuevo) {
      const previo = this.renglones[numeroLinea]
      if (previo != null && previo.articuloSesId !== articuloNuevo) {
        this.invalidadas.push({ ...previo, invalidadaEn: `t${this.invalidadas.length}`, motivoInvalidacion: 'ARTICULO_CAMBIADO', articuloSesIdNuevo: articuloNuevo })
        delete this.renglones[numeroLinea]
      }
    },
  }
  servidor.api = {
    obtener: async () => {
      servidor.llamadas.push('GET')
      if (servidor.fallos.obtener > 0) { servidor.fallos.obtener -= 1; throw new Error('sin conexión') }
      return { renglones: structuredClone(Object.values(servidor.renglones)), invalidadas: structuredClone(servidor.invalidadas) }
    },
    guardar: async (_doc, numeroLinea, decision) => {
      servidor.llamadas.push(`PUT:${decision.articuloSesId}`)
      const compuerta = servidor.compuertas.guardar.shift()
      if (compuerta) await compuerta.promesa
      if (servidor.fallos.guardar === 'antes') { servidor.fallos.guardar = null; throw new Error('Un renglón PACK necesita unidades por pack mayores que cero') }
      servidor.archivar(numeroLinea, decision.articuloSesId)
      servidor.renglones[numeroLinea] = { ...confirmadaDe(decision.articuloSesId), modoFacturacion: decision.modoFacturacion, unidadesPorPack: decision.unidadesPorPack }
      return servidor.renglones[numeroLinea]
    },
    cambiarArticulo: async (_doc, numeroLinea, articuloSesId) => {
      servidor.llamadas.push(`POST:${articuloSesId}`)
      const compuerta = servidor.compuertas.cambiarArticulo.shift()
      if (compuerta) await compuerta.promesa
      if (servidor.fallos.cambiarArticulo === 'antes') { servidor.fallos.cambiarArticulo = null; throw new Error('Error 500 del servidor') }
      servidor.archivar(numeroLinea, articuloSesId)
      if (servidor.fallos.cambiarArticulo === 'respuesta-perdida') { servidor.fallos.cambiarArticulo = null; throw new Error('Failed to fetch') }
      return { invalidada: true, invalidadas: [] }
    },
  }
  return servidor
}

const crear = (servidor, extra = {}) => {
  const instantaneas = []
  const sincronizador = crearSincronizadorPresentaciones({ documentoId: DOC, api: servidor.api, alCambiar: (estado) => instantaneas.push(estado), ...extra })
  return { sincronizador, instantaneas }
}
const cargada = async (servidor) => {
  const contexto = crear(servidor)
  assert.equal(await contexto.sincronizador.cargar(), true)
  return contexto
}
const linea = (sincronizador) => estadoDeLinea(sincronizador.obtenerEstado(), L)
const vigenteA = (estado) => estadoPresentacion(estado.registros[L] ?? null, A).estado

test('carga inicial: el renglón está bloqueado hasta leer el estado real y luego muestra lo confirmado', async () => {
  const servidor = crearServidor({ inicial: { [L]: confirmadaDe(A) } })
  const { sincronizador } = crear(servidor)
  assert.equal(estadoDeLinea(sincronizador.obtenerEstado(), L).bloqueado, true, 'sin cargar, bloqueado')
  assert.equal(estadoDeLinea(estadoInicialPresentaciones, L).bloqueado, true)
  await sincronizador.cargar()
  assert.equal(linea(sincronizador).bloqueado, false)
  assert.equal(vigenteA(sincronizador.obtenerEstado()), 'CONFIRMADO')
})

test('respuesta HTTP perdida después de que el backend invalidó: no se aplica el matching local y se reconcilia con GET', async () => {
  const servidor = crearServidor({ inicial: { [L]: confirmadaDe(A) } })
  const { sincronizador } = await cargada(servidor)
  servidor.fallos.cambiarArticulo = 'respuesta-perdida'
  let aplicado = 0
  const resultado = await sincronizador.cambiarArticulo(L, B, () => { aplicado += 1 })
  assert.equal(aplicado, 0, 'el servidor no confirmó: el matching local no cambia')
  assert.equal(resultado.ok, false)
  const estado = sincronizador.obtenerEstado()
  assert.equal(estado.registros[L], undefined, 'la confirmación invalidada no se sigue mostrando como vigente')
  assert.equal(estado.invalidadas[L].length, 1)
  assert.deepEqual(servidor.llamadas, ['GET', 'POST:7705', 'GET'], 'siempre hay un GET después del POST')
  assert.equal(linea(sincronizador).bloqueado, false, 'reconciliado: se puede operar')
  assert.match(linea(sincronizador).error, /Failed to fetch.*no se cambió en pantalla/)
})

test('error HTTP antes de que el backend escribiera: no se aplica el cambio y la confirmación sigue vigente tras reconciliar', async () => {
  const servidor = crearServidor({ inicial: { [L]: confirmadaDe(A) } })
  const { sincronizador } = await cargada(servidor)
  servidor.fallos.cambiarArticulo = 'antes'
  let aplicado = 0
  await sincronizador.cambiarArticulo(L, B, () => { aplicado += 1 })
  assert.equal(aplicado, 0)
  assert.equal(vigenteA(sincronizador.obtenerEstado()), 'CONFIRMADO', 'el servidor no cambió nada')
  assert.deepEqual(sincronizador.obtenerEstado().invalidadas, {})
  assert.deepEqual(servidor.llamadas, ['GET', 'POST:7705', 'GET'])
  assert.equal(linea(sincronizador).bloqueado, false)
  assert.match(linea(sincronizador).error, /Error 500/)
})

test('POST exitoso: el matching local se aplica sólo después de la confirmación y siempre hay GET, aunque no invalide nada', async () => {
  const servidor = crearServidor()
  const { sincronizador } = await cargada(servidor)
  const orden = []
  servidor.compuertas.cambiarArticulo.push(compuerta())
  const compuertaPost = servidor.compuertas.cambiarArticulo[0]
  const pendiente = sincronizador.cambiarArticulo(L, B, () => orden.push('local'))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(orden, [], 'con el POST sin responder, el matching local sigue igual')
  assert.equal(linea(sincronizador).ocupado, true)
  assert.equal(linea(sincronizador).bloqueado, true)
  compuertaPost.abrir()
  await pendiente
  assert.deepEqual(orden, ['local'])
  assert.deepEqual(servidor.llamadas, ['GET', 'POST:7705', 'GET'], 'GET aunque invalidada sea falso (no había confirmación)')
  assert.equal(linea(sincronizador).bloqueado, false)
})

test('secuencia rápida A confirmado → B → A: las operaciones del renglón van de a una y en orden, y A no se reactiva', async () => {
  const servidor = crearServidor({ inicial: { [L]: confirmadaDe(A) } })
  const { sincronizador } = await cargada(servidor)
  const compuertaB = compuerta()
  servidor.compuertas.cambiarArticulo.push(compuertaB)
  const aplicados = []
  const aB = sincronizador.cambiarArticulo(L, B, () => aplicados.push('B'))
  const bA = sincronizador.cambiarArticulo(L, A, () => aplicados.push('A'))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(servidor.llamadas, ['GET', 'POST:7705'], 'el segundo cambio espera al primero')
  compuertaB.abrir()
  await Promise.all([aB, bA])
  assert.deepEqual(servidor.llamadas, ['GET', 'POST:7705', 'GET', 'POST:7703', 'GET'])
  assert.deepEqual(aplicados, ['B', 'A'], 'el matching local se aplica en el orden del servidor')
  const estado = sincronizador.obtenerEstado()
  assert.equal(estado.registros[L], undefined, 'volver a A no reactiva la confirmación')
  assert.equal(estadoPresentacion(estado.registros[L] ?? null, A).estado, 'PENDIENTE')
  assert.equal(estado.invalidadas[L].length, 1)
  assert.equal(linea(sincronizador).bloqueado, false)
})

test('PUT de presentación concurrente con cambio de artículo: no se invierte el orden y el renglón está bloqueado entre medio', async () => {
  const servidor = crearServidor({ inicial: { [L]: confirmadaDe(A) } })
  const { sincronizador, instantaneas } = await cargada(servidor)
  const compuertaPost = compuerta()
  servidor.compuertas.cambiarArticulo.push(compuertaPost)
  const cambio = sincronizador.cambiarArticulo(L, B, () => {})
  const guardado = sincronizador.guardar(L, { articuloSesId: A, confirmado: true, matchingCorrecto: true, modoFacturacion: 'UNIDAD', unidadesPorPack: null })
  // Otro renglón no queda detrás de éste.
  const otro = sincronizador.guardar(3, { articuloSesId: 7706, confirmado: true, matchingCorrecto: true, modoFacturacion: 'UNIDAD', unidadesPorPack: null })
  await otro
  assert.ok(servidor.llamadas.includes('PUT:7706'), 'renglones distintos son independientes')
  assert.ok(!servidor.llamadas.includes('PUT:7703'), 'el PUT del renglón 2 espera su POST')
  assert.equal(linea(sincronizador).bloqueado, true)
  compuertaPost.abrir()
  await Promise.all([cambio, guardado])
  const delRenglon = servidor.llamadas.filter((llamada) => llamada === 'POST:7705' || llamada === 'PUT:7703')
  assert.deepEqual(delRenglon, ['POST:7705', 'PUT:7703'], 'POST antes que PUT')
  const estado = sincronizador.obtenerEstado()
  assert.equal(estado.registros[L].modoFacturacion, 'UNIDAD', 'queda la confirmación explícita nueva')
  assert.equal(estado.invalidadas[L].length, 1, 'y la anterior como historial')
  assert.equal(linea(sincronizador).bloqueado, false)
  // Mientras duró la mutación, la pantalla vio el renglón ocupado.
  assert.ok(instantaneas.some((snapshot) => estadoDeLinea(snapshot, L).ocupado))
})

test('PUT con error del servidor: se reconcilia, se muestra el error y el renglón se libera', async () => {
  const servidor = crearServidor({ inicial: { [L]: confirmadaDe(A) } })
  const { sincronizador } = await cargada(servidor)
  servidor.fallos.guardar = 'antes'
  const resultado = await sincronizador.guardar(L, { articuloSesId: A, confirmado: true, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: null })
  assert.equal(resultado.ok, false)
  assert.deepEqual(servidor.llamadas, ['GET', 'PUT:7703', 'GET'])
  assert.match(linea(sincronizador).error, /necesita unidades/)
  assert.equal(linea(sincronizador).bloqueado, false)
  assert.equal(vigenteA(sincronizador.obtenerEstado()), 'CONFIRMADO')
})

test('reconciliación fallida: el renglón queda bloqueado y desconocido; con una lectura exitosa se recupera el estado real', async () => {
  const servidor = crearServidor({ inicial: { [L]: confirmadaDe(A) } })
  const { sincronizador } = await cargada(servidor)
  servidor.fallos.cambiarArticulo = 'respuesta-perdida'
  servidor.fallos.obtener = 2
  let aplicado = 0
  const resultado = await sincronizador.cambiarArticulo(L, B, () => { aplicado += 1 })
  assert.equal(aplicado, 0)
  assert.deepEqual(resultado, { ok: false, desconocido: true })
  assert.deepEqual([linea(sincronizador).desconocido, linea(sincronizador).bloqueado], [true, true])
  assert.match(linea(sincronizador).error, /No se pudo verificar el estado real/)
  // Lo último leído sigue ahí, pero la pantalla no lo muestra como vigente: el renglón desconocido lo reemplaza.
  assert.equal(sincronizador.obtenerEstado().registros[L].articuloSesId, A)

  // Un reintento que vuelve a fallar sigue bloqueado.
  const fallido = await sincronizador.reintentar(L)
  assert.deepEqual(fallido, { ok: false, desconocido: true })
  assert.equal(linea(sincronizador).bloqueado, true)

  // Reintento exitoso: estado real del servidor (la respuesta perdida sí había invalidado).
  const recuperado = await sincronizador.reintentar(L)
  assert.deepEqual(recuperado, { ok: true, desconocido: false })
  const estado = sincronizador.obtenerEstado()
  assert.deepEqual([linea(sincronizador).bloqueado, linea(sincronizador).error], [false, ''])
  assert.equal(estado.registros[L], undefined)
  assert.equal(estado.invalidadas[L].length, 1)
})

test('una lectura exitosa de otra operación también resuelve un renglón desconocido que no tiene una operación en curso', async () => {
  const servidor = crearServidor({ inicial: { [L]: confirmadaDe(A) } })
  const { sincronizador } = await cargada(servidor)
  servidor.fallos.cambiarArticulo = 'antes'
  servidor.fallos.obtener = 1
  await sincronizador.cambiarArticulo(L, B, () => {})
  assert.equal(linea(sincronizador).desconocido, true)
  await sincronizador.guardar(3, { articuloSesId: 7706, confirmado: true, matchingCorrecto: true, modoFacturacion: 'UNIDAD', unidadesPorPack: null })
  assert.equal(linea(sincronizador).desconocido, false)
})

test('carga inicial fallida: todos los renglones quedan bloqueados hasta reintentar con éxito', async () => {
  const servidor = crearServidor({ inicial: { [L]: confirmadaDe(A) } })
  servidor.fallos.obtener = 1
  const { sincronizador } = crear(servidor)
  assert.equal(await sincronizador.cargar(), false)
  const estado = sincronizador.obtenerEstado()
  assert.equal(estado.cargaFallida, true)
  for (const numero of [L, 3, 4]) assert.deepEqual([estadoDeLinea(estado, numero).bloqueado, estadoDeLinea(estado, numero).desconocido], [true, true])
  assert.match(estadoDeLinea(estado, L).error, /No se pudieron cargar/)
  assert.equal(await sincronizador.reintentarCarga(), true)
  assert.equal(estadoDeLinea(sincronizador.obtenerEstado(), L).bloqueado, false)
  assert.equal(vigenteA(sincronizador.obtenerEstado()), 'CONFIRMADO')
})

test('abandono con operación pendiente: no se publica ni se aplica nada, y la reapertura espera y lee el estado posterior a la operación', async () => {
  const servidor = crearServidor({ inicial: { [L]: confirmadaDe(A) } })
  const primera = await cargada(servidor)
  const compuertaPost = compuerta()
  servidor.compuertas.cambiarArticulo.push(compuertaPost)
  let aplicado = 0
  const pendiente = primera.sincronizador.cambiarArticulo(L, B, () => { aplicado += 1 })
  await new Promise((resolve) => setImmediate(resolve))

  // Se abandona la pantalla con el POST en vuelo.
  primera.sincronizador.liberar()
  const publicadasAlSalir = primera.instantaneas.length

  // Se reabre la factura: la carga inicial no lee mientras la operación siga pendiente.
  const segunda = crear(servidor)
  let leida = false
  const carga = segunda.sincronizador.cargar().then((resultado) => { leida = true; return resultado })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(leida, false)
  assert.deepEqual(servidor.llamadas, ['GET', 'POST:7705'], 'la reapertura todavía no consultó')

  compuertaPost.abrir()
  await pendiente
  assert.equal(await carga, true)
  assert.equal(aplicado, 0, 'la pantalla abandonada no aplica matching local')
  assert.equal(primera.instantaneas.length, publicadasAlSalir, 'la pantalla abandonada no publica estado')
  const estado = segunda.sincronizador.obtenerEstado()
  assert.equal(estado.registros[L], undefined, 'la reapertura ve la invalidación, no la confirmación anterior')
  assert.equal(estado.invalidadas[L].length, 1)
  await esperarOperacionesPendientes(DOC)
})

test('esperarOperacionesPendientes: sin operaciones en curso no espera', async () => {
  await esperarOperacionesPendientes('otro-documento')
})
