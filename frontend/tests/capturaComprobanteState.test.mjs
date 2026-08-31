import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ESTADO_ENVIO_CAPTURA,
  MAX_PAGINAS_CAPTURA,
  agregarPaginaCaptura,
  crearPreviewCaptura,
  crearPaginaCaptura,
  eliminarPaginaCaptura,
  ejecutarEnvioCaptura,
  girarPaginaCaptura,
  generarIdLocalCaptura,
  liberarPreviewCaptura,
  liberarEnvioCaptura,
  liberarPreviewsCaptura,
  moverPaginaCaptura,
  registrarDimensionesNoDisponibles,
  reiniciarPaginasCaptura,
  reemplazarPaginaCaptura,
  validarArchivoCaptura,
  reservarEnvioCaptura,
} from '../src/components/captura/comprobantes/capturaComprobanteState.js'

const archivo = (name, type = 'image/jpeg') => ({ name, type, size: 1024 })
const pagina = (numero) => crearPaginaCaptura({
  idLocal: `pagina-${numero}`,
  file: archivo(`${numero}.jpg`),
  previewUrl: `blob:${numero}`,
})

test('agrega páginas al final y respeta el máximo de diez', () => {
  let paginas = []
  for (let numero = 1; numero <= MAX_PAGINAS_CAPTURA; numero += 1) {
    paginas = agregarPaginaCaptura(paginas, pagina(numero))
  }

  assert.deepEqual(paginas.map((item) => item.idLocal), Array.from({ length: 10 }, (_, i) => `pagina-${i + 1}`))
  assert.strictEqual(agregarPaginaCaptura(paginas, pagina(11)), paginas)
})

test('genera id local con randomUUID cuando está disponible', () => {
  const idLocal = generarIdLocalCaptura({
    cryptoImpl: { randomUUID: () => 'uuid-disponible' },
  })

  assert.equal(idLocal, 'uuid-disponible')
})

test('crea una página con fallback cuando randomUUID no está disponible', () => {
  const resultado = crearPaginaCaptura({
    file: archivo('android.jpg'),
    previewUrl: 'blob:android',
    idLocal: generarIdLocalCaptura({
      cryptoImpl: {},
      ahora: () => 1_700_000_000_000,
      aleatorio: () => 0.123456789,
    }),
  })

  assert.match(resultado.idLocal, /^captura-[a-z0-9]+-[a-z0-9]+-[a-z0-9]+$/)
  assert.equal(resultado.file.name, 'android.jpg')
  assert.equal(resultado.previewUrl, 'blob:android')
})

test('reemplaza archivo y preview conservando identidad y posición y resetea rotación', () => {
  const iniciales = girarPaginaCaptura([pagina(1), pagina(2)], 'pagina-1')
  const nuevoArchivo = archivo('repetida.jpg')
  const resultado = reemplazarPaginaCaptura(iniciales, 'pagina-1', {
    file: nuevoArchivo,
    previewUrl: 'blob:repetida',
  })

  assert.equal(resultado[0].idLocal, 'pagina-1')
  assert.equal(resultado[0].file, nuevoArchivo)
  assert.equal(resultado[0].previewUrl, 'blob:repetida')
  assert.equal(resultado[0].rotationQuarterTurns, 0)
  assert.equal(resultado[1].idLocal, 'pagina-2')
})

test('elimina y reordena páginas sin duplicar un campo de orden', () => {
  const iniciales = [pagina(1), pagina(2), pagina(3)]
  const reordenadas = moverPaginaCaptura(iniciales, 2, -1)
  assert.deepEqual(reordenadas.map((item) => item.idLocal), ['pagina-1', 'pagina-3', 'pagina-2'])
  assert.strictEqual(moverPaginaCaptura(reordenadas, 0, -1), reordenadas)
  assert.deepEqual(eliminarPaginaCaptura(reordenadas, 'pagina-3').map((item) => item.idLocal), ['pagina-1', 'pagina-2'])
  assert.equal('orden' in reordenadas[0], false)
})

test('gira en cuartos de vuelta y vuelve a cero', () => {
  let paginas = [pagina(1)]
  for (const esperado of [1, 2, 3, 0]) {
    paginas = girarPaginaCaptura(paginas, 'pagina-1')
    assert.equal(paginas[0].rotationQuarterTurns, esperado)
  }
})

test('crea y libera object URLs mediante las APIs nativas inyectables', () => {
  const file = archivo('captura.jpg')
  const creados = []
  const revocados = []
  const previewUrl = crearPreviewCaptura(file, (recibido) => {
    creados.push(recibido)
    return 'blob:captura'
  })

  liberarPreviewCaptura(previewUrl, (recibido) => revocados.push(recibido))

  assert.deepEqual(creados, [file])
  assert.deepEqual(revocados, ['blob:captura'])
})

test('libera todas las previews conservadas al desmontar', () => {
  const revocados = []
  liberarPreviewsCaptura([pagina(1), pagina(2)], (url) => revocados.push(url))
  assert.deepEqual(revocados, ['blob:1', 'blob:2'])
})

test('rechaza un MIME no imagen y admite un tipo no informado', () => {
  assert.equal(validarArchivoCaptura(archivo('texto.txt', 'text/plain')), 'El archivo seleccionado no es una imagen.')
  assert.equal(validarArchivoCaptura(archivo('captura-sin-tipo', '')), null)
})

test('un fallo de dimensiones no elimina una página válida', () => {
  const iniciales = agregarPaginaCaptura([], pagina(1))
  const resultado = registrarDimensionesNoDisponibles(iniciales, 'pagina-1')

  assert.equal(resultado.length, 1)
  assert.equal(resultado[0].file.name, '1.jpg')
  assert.equal(resultado[0].dimensiones, false)
})

test('transiciona el envío a enviando y éxito', async () => {
  const estados = []
  const paginas = [pagina(1)]
  const documento = { id: 'documento-1' }

  const resultado = await ejecutarEnvioCaptura({
    paginas,
    enviar: async (recibidas) => {
      assert.strictEqual(recibidas, paginas)
      return documento
    },
    onEstado: (estado) => estados.push(estado),
  })

  assert.strictEqual(resultado, documento)
  assert.deepEqual(estados, [ESTADO_ENVIO_CAPTURA.ENVIANDO, ESTADO_ENVIO_CAPTURA.EXITO])
})

test('transiciona a error sin alterar las páginas y permite reintentar', async () => {
  const estados = []
  const paginas = [pagina(1), pagina(2)]
  let intentos = 0
  const enviar = async () => {
    intentos += 1
    if (intentos === 1) throw new Error('fallo transitorio')
    return { id: 'documento-2' }
  }

  await assert.rejects(
    ejecutarEnvioCaptura({ paginas, enviar, onEstado: (estado) => estados.push(estado) }),
    /fallo transitorio/,
  )
  assert.deepEqual(paginas.map((item) => item.idLocal), ['pagina-1', 'pagina-2'])

  await ejecutarEnvioCaptura({ paginas, enviar, onEstado: (estado) => estados.push(estado) })
  assert.equal(intentos, 2)
  assert.deepEqual(estados, [
    ESTADO_ENVIO_CAPTURA.ENVIANDO,
    ESTADO_ENVIO_CAPTURA.ERROR,
    ESTADO_ENVIO_CAPTURA.ENVIANDO,
    ESTADO_ENVIO_CAPTURA.EXITO,
  ])
})

test('impide una segunda reserva simultánea y libera el control', () => {
  const control = { current: false }
  assert.equal(reservarEnvioCaptura(control), true)
  assert.equal(reservarEnvioCaptura(control), false)
  liberarEnvioCaptura(control)
  assert.equal(reservarEnvioCaptura(control), true)
})

test('reinicia la captura y revoca todas las previews', () => {
  const revocados = []
  const resultado = reiniciarPaginasCaptura(
    [pagina(1), pagina(2)],
    (previewUrl) => revocados.push(previewUrl),
  )

  assert.deepEqual(resultado, [])
  assert.deepEqual(revocados, ['blob:1', 'blob:2'])
})
