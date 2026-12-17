import assert from 'node:assert/strict'
import test from 'node:test'

import { presentarInstalacion, TONOS } from '../src/components/admin/estadoInstalacion.js'

test('cada resultado de la instalación se destaca de forma distinta', () => {
  const ver = (estado, pasos = []) => presentarInstalacion({ estado, pasos: pasos.map((texto) => ({ texto })) })
  assert.equal(ver('EN_CURSO').tono, 'curso')
  assert.equal(ver('COMPLETADA').tono, 'exito')
  assert.match(ver('FALLIDA', ['Instalando en PILOTO', 'Recuperando la versión anterior']).titulo, /se recuperó la versión anterior/)
  assert.match(ver('FALLIDA', ['Descargando la imagen']).titulo, /no se modificó ninguna instancia/)
  assert.equal(ver('REQUIERE_INTERVENCION', ['Recuperando la versión anterior']).tono, 'intervencion')
  assert.equal(new Set(Object.values(TONOS)).size, 4)
})
