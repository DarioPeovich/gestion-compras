import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { etiquetaInterpretacionDePrompt } from '../src/components/labo2/labo2Estado.js'
import { componerImagenDirectaLabo2, estadoImagenDirectaLabo2, interpretarImagenDirectaLabo2 } from '../src/services/laboratorio2Service.js'

// Recorrido experimental «imagen directa» en la interfaz. Sin red ni OpenAI. La verificación visual en la aplicación queda aparte.
const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')

test('servicio: sube el original como multipart, consulta el estado y compone sin enviar datos de SES', async () => {
  const llamadas = []
  const anterior = globalThis.fetch
  globalThis.fetch = async (url, opciones = {}) => {
    llamadas.push({ url: String(url).replace(/^.*\/api/, ''), metodo: opciones.method ?? 'GET', cuerpo: opciones.body ?? null })
    const cuerpo = String(url).endsWith('/laboratorio-2/imagen-directa') ? { ok: true, documentoId: 'doc-1', renglones: 11 }
      : String(url).endsWith('/componer') ? { ok: true, ejecucionId: 'e1', estado: 'COMPLETADA', estructura: { valida: true, errores: [] } }
        : { ok: true, imagenDirecta: { disponible: true, renglones: 11 } }
    return new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    const archivo = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'lincoln.jpeg', { type: 'image/jpeg' })
    assert.equal((await interpretarImagenDirectaLabo2(archivo)).documentoId, 'doc-1')
    assert.deepEqual(await estadoImagenDirectaLabo2('doc-1'), { disponible: true, renglones: 11 })
    assert.equal((await componerImagenDirectaLabo2('doc-1')).ejecucionId, 'e1')
  } finally {
    globalThis.fetch = anterior
  }
  assert.deepEqual(llamadas.map((l) => `${l.metodo} ${l.url}`), [
    'POST /laboratorio-2/imagen-directa', 'GET /laboratorio-2/documentos/doc-1/imagen-directa', 'POST /laboratorio-2/documentos/doc-1/imagen-directa/componer',
  ])
  assert.ok(llamadas[0].cuerpo instanceof FormData)
  assert.equal(llamadas[0].cuerpo.get('archivo').name, 'lincoln.jpeg')
  assert.equal(llamadas[2].cuerpo, '{}', 'la composición no envía datos: SES usa lo confirmado en el servidor')
})

test('servicio: un error del servidor se informa con su mensaje y sin reintentos', async () => {
  const anterior = globalThis.fetch
  let intentos = 0
  globalThis.fetch = async () => { intentos += 1; return new Response(JSON.stringify({ ok: false, error: 'La respuesta de Terra no cumple el contrato', code: 'IMAGEN_DIRECTA_RESPUESTA_INVALIDA' }), { status: 502, headers: { 'Content-Type': 'application/json' } }) }
  try {
    await assert.rejects(() => interpretarImagenDirectaLabo2(new File(['x'], 'a.jpeg')), /no cumple el contrato/)
  } finally {
    globalThis.fetch = anterior
  }
  assert.equal(intentos, 1)
})

test('pantallas: ruta experimental propia, confirmación antes de la llamada real y panel con la cantidad de Terra sin recalcular', async () => {
  const pagina = await leer('../src/components/labo2/Labo2ImagenDirecta.jsx')
  assert.match(pagina, /UNA consulta real a Terra Low/)
  assert.match(pagina, /interpretarImagenDirectaLabo2\(archivo\)/)
  assert.match(pagina, /navigate\(`\/documentos-compras\/\$\{resultado\.documentoId\}\/labo-2`\)/)
  assert.match(pagina, /componerImagenDirectaLabo2\(documentoId\)/)
  assert.match(pagina, /no se recalcula ni se corrige/)
  assert.match(pagina, /labo-2\/review/)
  const router = await leer('../src/router/AppRouter.jsx')
  assert.match(router, /path="\/documentos-compras\/imagen-directa"/)
  const labo2 = await leer('../src/components/labo2/Labo2Page.jsx')
  assert.match(labo2, /<Labo2ImagenDirectaPanel documentoId=\{documentoId\} onComponer=\{refrescarEjecuciones\} \/>/)
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_IMAGEN_DIRECTA_2'), 'Fiscal completo · imagen directa (experimental)')
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1'), 'Fiscal completo (experimental)')
})
