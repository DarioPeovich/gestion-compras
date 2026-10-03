import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  algunaCargaMaestroPuedeAlterarPackCompra,
  cargaMaestroPuedeAlterarPackCompra,
  MAESTRO_ARTICULO_PROVEEDOR_ESTADOS,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const PROVEEDOR_ID = 20

const lineaArticulo = ({
  articuloId = 100,
  usarPackCompra = false,
  maestroProveedorId = PROVEEDOR_ID,
  maestroArticuloId = articuloId,
  estadoMaestro = MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO,
} = {}) => ({
  tipoLinea: 'ARTICULO',
  seleccionado: { articuloId },
  actualizacionArticuloProveedor: { usarPackCompra, packCompra: '12.000000' },
  maestroArticuloProveedor: {
    estado: estadoMaestro,
    proveedorId: maestroProveedorId,
    articuloId: maestroArticuloId,
  },
})

test('A. carga CARGANDO todavía relevante bloquea (Evaluar debe quedar deshabilitado)', () => {
  const linea = lineaArticulo({ estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGANDO })
  assert.equal(cargaMaestroPuedeAlterarPackCompra(linea, PROVEEDOR_ID), true)
})

test('B. una vez CARGADO para el proveedor/artículo vigente, deja de bloquear', () => {
  const linea = lineaArticulo({ estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO })
  assert.equal(cargaMaestroPuedeAlterarPackCompra(linea, PROVEEDOR_ID), false)
})

test('C. Pack Compra ya fijado explícitamente por el operador nunca bloquea, aunque la carga siga en curso', () => {
  const linea = lineaArticulo({
    usarPackCompra: true,
    estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGANDO,
  })
  assert.equal(cargaMaestroPuedeAlterarPackCompra(linea, PROVEEDOR_ID), false)
})

test('el maestro cargado para un proveedor/artículo distinto del vigente todavía puede cambiar (bloquea)', () => {
  const linea = lineaArticulo({
    maestroProveedorId: 999,
    estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO,
  })
  assert.equal(cargaMaestroPuedeAlterarPackCompra(linea, PROVEEDOR_ID), true)
})

test('un IDLE (todavía no se disparó la carga) también bloquea', () => {
  const linea = lineaArticulo({
    maestroProveedorId: null, maestroArticuloId: null,
    estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.IDLE,
  })
  assert.equal(cargaMaestroPuedeAlterarPackCompra(linea, PROVEEDOR_ID), true)
})

test('un ERROR terminal ya no puede cambiar más automáticamente (no bloquea)', () => {
  const linea = lineaArticulo({ estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.ERROR })
  assert.equal(cargaMaestroPuedeAlterarPackCompra(linea, PROVEEDOR_ID), false)
})

test('una línea CONCEPTO nunca bloquea', () => {
  const linea = { ...lineaArticulo({ estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGANDO }), tipoLinea: 'CONCEPTO' }
  assert.equal(cargaMaestroPuedeAlterarPackCompra(linea, PROVEEDOR_ID), false)
})

test('sin proveedor seleccionado no bloquea (no hay ninguna carga en curso que esperar)', () => {
  const linea = lineaArticulo({ estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGANDO })
  assert.equal(cargaMaestroPuedeAlterarPackCompra(linea, null), false)
})

test('algunaCargaMaestroPuedeAlterarPackCompra: una sola línea todavía cargando alcanza para bloquear todo el bloque', () => {
  const estado = {
    proveedor: { seleccionado: { id: PROVEEDOR_ID } },
    lineas: {
      1: lineaArticulo({ articuloId: 100, estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO }),
      2: lineaArticulo({ articuloId: 200, estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGANDO }),
      3: lineaArticulo({ articuloId: 300, estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO }),
    },
  }
  assert.equal(algunaCargaMaestroPuedeAlterarPackCompra(estado), true)
})

test('algunaCargaMaestroPuedeAlterarPackCompra: todas cargadas, con error, o con decisión explícita → false', () => {
  const estado = {
    proveedor: { seleccionado: { id: PROVEEDOR_ID } },
    lineas: {
      1: lineaArticulo({ articuloId: 100, estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO }),
      2: lineaArticulo({ articuloId: 200, estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.ERROR }),
      3: lineaArticulo({
        articuloId: 300, usarPackCompra: true, estadoMaestro: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGANDO,
      }),
    },
  }
  assert.equal(algunaCargaMaestroPuedeAlterarPackCompra(estado), false)
})

test('wiring: RevisionDocumentoComprasPage deriva cargandoDatosMaestroParaEconomia sin estado nuevo y lo pasa a SESInterpretacionEconomica', async () => {
  const pagina = await readFile(new URL(
    '../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url,
  ), 'utf8')
  assert.match(
    pagina,
    /const datosMaestrosArticulosListos = estado != null[\s\S]*datosMaestrosArticulosSeleccionadosListos\(estado\)[\s\S]*const cargandoDatosMaestroParaEconomia = estado != null\s*&& !datosMaestrosArticulosListos/,
  )
  assert.doesNotMatch(pagina, /useState\(false\).*cargandoDatosMaestro/)
  assert.match(pagina, /cargandoDatosMaestro=\{cargandoDatosMaestroParaEconomia\}/)
})

test('wiring: el botón muestra "Cargando datos de artículos…" y queda deshabilitado mientras cargandoDatosMaestro es true', async () => {
  const componente = await readFile(new URL(
    '../src/components/documentos/SESInterpretacionEconomica.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /cargandoDatosMaestro = false,/)
  assert.match(componente, /disabled=\{evaluando \|\| cargandoDatosMaestro\}/)
  assert.match(componente, /'Cargando datos de artículos…'/)
  // Nada de spinner/contador/modal/toast nuevo: sólo el texto del botón cambia.
  assert.doesNotMatch(componente, /Spinner|Modal|Toast|contador/i)
})
