import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { validarEntradaPieV2 } from '../src/domain/interpretacionPie/contratoPieV2.js'
import { construirEntradaPieV2 } from '../src/domain/interpretacionPie/entrada/entradaPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { conciliarEconomiaDocumentoCompras } from '../src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import { generarDocumentoPieV2 } from './helpers/generadorDocumentoPieV2.mjs'
import { crearAzar, decimal2 } from './helpers/generadorPieSintetico.mjs'

// P2: adaptador puro de los datos confirmados por Review a la entrada exacta de verificarPieV2.
// Documentos sintéticos con etiquetas aleatorias; ningún proveedor real.

const construir = (generado, extra = {}) => construirEntradaPieV2({
  datos: generado.datos, maestros: generado.maestros, configuracionTributos: generado.configuracionTributos,
  catalogoTributario: generado.catalogoTributario,
  respuestaIA: generado.respuestaIA, contexto: { documentoId: 'doc-sintetico', versionDatos: '1' }, ...extra,
})
const codigos = (resultado) => (resultado.motivos ?? []).map(({ codigo }) => codigo)
const conDatos = (generado, alterar) => {
  const copia = structuredClone(generado)
  alterar(copia.datos, copia)
  return copia
}

test('caso completo: entrada válida para el contrato de P1, con toda observación y verificación de punta a punta', () => {
  const generado = generarDocumentoPieV2({}, 101)
  const resultado = construir(generado)
  assert.equal(resultado.construible, true, JSON.stringify(resultado.motivos))
  assert.deepEqual(validarEntradaPieV2(resultado.entrada), { valida: true, errores: [] })
  assert.equal(resultado.entrada.documento.conceptosPieObservados.length, generado.datos.conceptosPieObservados.length, 'ninguna observación se descarta')
  const { detalle } = resultado.entrada
  assert.deepEqual(detalle.columnas.map(({ ordenColumna, magnitud }) => [ordenColumna, magnitud]), [
    [1, null], [2, null], [3, null], [4, 'TOTAL_LINEA'], [5, 'TOTAL_LINEA'], [6, 'TOTAL_LINEA'], [7, 'TOTAL_LINEA'],
  ])
  assert.deepEqual(detalle.tributosLinea.map(({ destino }) => destino), ['IMP_INTERNO', 'ICL', 'IDC'])
  assert.deepEqual(detalle.tributosLinea.map(({ importe }) => importe), [
    `${decimal2(generado.centavos.impInterno)}0000`, `${decimal2(generado.centavos.icl)}0000`, `${decimal2(generado.centavos.idc)}0000`,
  ])
  const verificacion = verificarPieV2(resultado.entrada)
  assert.equal(verificacion.verificacionV2.estado, 'VERIFICADA', JSON.stringify(verificacion.verificacionV2))
})

test('netoSes es estrictamente neto: sin IVA ni tributos de línea ni globales', () => {
  const generado = generarDocumentoPieV2({}, 102)
  const { detalle } = construir(generado).entrada
  assert.equal(detalle.netoSes.NETO_GRAVADO, `${decimal2(generado.centavos.neto)}0000`)
  const conImpuestos = generado.centavos.neto + generado.centavos.tributosLinea + [...generado.centavos.ivaImpreso.values()].reduce((a, b) => a + b, 0)
  assert.notEqual(detalle.netoSes.NETO_GRAVADO, `${decimal2(conImpuestos)}0000`)
  // Cambiar tributos e IVA no mueve el neto; sí mueve sus propios términos.
  const otrosImpuestos = conDatos(generado, (datos, copia) => {
    for (const linea of datos.lineas) {
      for (const campo of ['impInterno', 'icl', 'idc']) {
        if (linea.resolucionEconomica?.[campo] == null) continue
        linea.resolucionEconomica[campo].valorUnitarioSesPropuesto = '9.000000'
        linea.resolucionEconomica[campo].valorUnitarioSesConfirmado = '9.000000'
      }
    }
    copia.maestros = copia.maestros.map((maestro) => ({ ...maestro, alicuotaIva: '27.000000' }))
  })
  const otro = construir(otrosImpuestos).entrada.detalle
  assert.equal(otro.netoSes.NETO_GRAVADO, detalle.netoSes.NETO_GRAVADO)
  assert.notDeepEqual(otro.tributosLinea, detalle.tributosLinea)
  assert.notDeepEqual(otro.ivaSes, detalle.ivaSes)
})

test('los totales del adaptador son exactamente los de la conciliación vigente de SES', () => {
  for (let semilla = 103; semilla < 123; semilla += 1) {
    const generado = generarDocumentoPieV2({ articulos: 1 + (semilla % 3), combustibles: semilla % 2 }, semilla)
    const { detalle } = construir(generado).entrada
    const conciliacion = conciliarEconomiaDocumentoCompras({
      datos: generado.datos,
      maestrosPorId: new Map(generado.maestros.map(({ articuloId, alicuotaIva }) => [articuloId, { alicuota_iva: alicuotaIva }])),
    })
    assert.equal(detalle.netoSes.NETO_GRAVADO, conciliacion.netoCalculado)
    const suma = (lista) => lista.reduce((total, { importe }) => total + Math.round(Number(importe) * 1e6), 0) / 1e6
    assert.equal(suma(detalle.tributosLinea), Number(conciliacion.tributosLineaCalculados))
    assert.equal(Math.abs(suma(detalle.ivaSes) - Number(conciliacion.ivaCalculado)) < 1e-6, true)
  }
})

test('precondiciones: sin observaciones, sin Verificación Documental o sin columnas confirmadas → no construible', () => {
  const generado = generarDocumentoPieV2({}, 104)
  assert.deepEqual(codigos(construir(conDatos(generado, (datos) => { datos.conceptosPieObservados = [] }))), ['SIN_OBSERVACIONES_PIE'])
  assert.deepEqual(codigos(construir(conDatos(generado, (datos) => { delete datos.conceptosPieObservados }))), ['SIN_OBSERVACIONES_PIE'])
  assert.deepEqual(codigos(construir(conDatos(generado, (datos) => { datos.verificacionDocumental.confirmada = false }))), ['VERIFICACION_DOCUMENTAL_NO_CONFIRMADA'])
  assert.deepEqual(codigos(construir(conDatos(generado, (datos) => { delete datos.interpretacionColumnasDetalleConfirmada }))), ['COLUMNAS_NO_CONFIRMADAS'])
  assert.deepEqual(codigos(construir(conDatos(generado, (datos) => { datos.schemaVersion = 'compras_documento_v1' }))), ['DOCUMENTO_NO_V2'])
})

test('falta una decisión previa necesaria: artículo, Cantidad SES o economía del renglón sin confirmar', () => {
  const generado = generarDocumentoPieV2({}, 105)
  const sinArticulo = conDatos(generado, (datos) => { datos.lineas[0].resolucionArticulo.estado = 'PENDIENTE' })
  assert.deepEqual(codigos(construir(sinArticulo)), ['ARTICULO_NO_RESUELTO'])
  const sinCantidad = conDatos(generado, (datos) => { datos.lineas[1].resolucionCantidad.estado = 'PROPUESTA' })
  assert.deepEqual(codigos(construir(sinCantidad)), ['CANTIDAD_SES_NO_CONFIRMADA'])
  const sinEconomia = conDatos(generado, (datos) => { datos.lineas[0].resolucionEconomica.precioCosto.estado = 'PROPUESTA' })
  assert.deepEqual(codigos(construir(sinEconomia)), ['ECONOMIA_LINEA_NO_CONFIRMADA'])
  assert.equal(construir(sinEconomia).motivos[0].numeroLinea, 1, 'el motivo señala el renglón')
})

test('dato económico requerido no disponible: maestro sin alícuota, alícuota 0 o concepto sin economía', () => {
  const generado = generarDocumentoPieV2({}, 106)
  const sinMaestro = structuredClone(generado)
  sinMaestro.maestros = sinMaestro.maestros.slice(1)
  assert.deepEqual(codigos(construir(sinMaestro)), ['ALICUOTA_IVA_NO_DISPONIBLE'])
  const alicuotaCero = structuredClone(generado)
  alicuotaCero.maestros[0].alicuotaIva = '0.000000'
  assert.deepEqual(codigos(construir(alicuotaCero)), ['NATURALEZA_NETO_NO_DETERMINABLE'], 'no elige exento ni no gravado')
  const conceptoSinEconomia = conDatos(generado, (datos) => {
    const concepto = datos.lineas.find(({ tipoLinea }) => tipoLinea === 'CONCEPTO')
    delete concepto.resolucionEconomica
    concepto.extraido.netoLinea = null
    concepto.extraido.cantidad = null
  })
  assert.deepEqual(codigos(construir(conceptoSinEconomia)), ['ECONOMIA_CONCEPTO_NO_DISPONIBLE'])
})

test('una magnitud pendiente no impide construir: la columna viaja sin magnitud y P1 la deja pendiente si se usa', () => {
  const generado = conDatos(generarDocumentoPieV2({}, 107), (datos) => { datos.interpretacionEconomicaConfirmada.reglas.ICL.magnitud = 'UNITARIO' })
  const resultado = construir(generado)
  assert.equal(resultado.construible, true)
  assert.equal(resultado.entrada.detalle.columnas.find(({ ordenColumna }) => ordenColumna === 5).magnitud, null)
  assert.deepEqual(resultado.advertencias.map(({ codigo }) => codigo), ['MAGNITUD_PENDIENTE'])
  const verificacion = verificarPieV2(resultado.entrada)
  assert.equal(verificacion.verificacionV2.estado, 'CON_PENDIENTES')
  assert.ok(verificacion.verificacionV2.pendientes.some(({ codigo }) => codigo === 'CONTROL_NO_EVALUABLE'))
})

test('falta Cantidad SES para una magnitud unitaria: el renglón viaja sin cantidad y P1 lo deja pendiente', () => {
  // La columna de impuesto interno se confirma por unidad SES; el concepto tiene un valor en ella
  // pero no tiene Cantidad SES (no es un artículo).
  const generado = conDatos(generarDocumentoPieV2({ combustibles: 0 }, 108), (datos) => {
    datos.interpretacionEconomicaConfirmada.reglas.IMP_INTERNO.magnitud = 'UNITARIO_SES'
    const concepto = datos.lineas.find(({ tipoLinea }) => tipoLinea === 'CONCEPTO')
    concepto.extraido.valoresColumnasDetalleObservados.push({ ordenColumna: 4, valorObservado: '1,00', valorDecimal: '1.00' })
  })
  const resultado = construir(generado)
  assert.equal(resultado.construible, true, JSON.stringify(resultado.motivos))
  const renglonConcepto = resultado.entrada.detalle.renglones.find(({ celdas }) => celdas.some(({ valorNumerico }) => valorNumerico === '1.00'))
  assert.equal(renglonConcepto.cantidadSes, null)
  const verificacion = verificarPieV2(resultado.entrada)
  const resumen = verificacion.observaciones.find(({ id }) => id === generado.ids.resumenTributos)
  assert.equal(resumen.verificacion.motivo, 'CANTIDAD_NO_DISPONIBLE')
  assert.equal(verificacion.verificacionV2.estado, 'CON_PENDIENTES')
})

test('reglas de tributo que no identifican una única columna confirmada: motivo explícito', () => {
  const generado = generarDocumentoPieV2({}, 109)
  const inexistente = conDatos(generado, (datos) => { datos.interpretacionEconomicaConfirmada.reglas.IDC.encabezado = 'NO EXISTE' })
  assert.deepEqual(codigos(construir(inexistente)), ['REGLA_TRIBUTO_COLUMNA_AMBIGUA'])
  const repetida = conDatos(generado, (datos) => {
    datos.estructuraColumnasEconomicas.find(({ ordenColumna }) => ordenColumna === 6).encabezadoObservado = datos.interpretacionEconomicaConfirmada.reglas.ICL.encabezado
  })
  assert.ok(codigos(construir(repetida)).includes('REGLA_TRIBUTO_COLUMNA_AMBIGUA'))
  const noTributaria = conDatos(generado, (datos) => {
    datos.interpretacionColumnasDetalleConfirmada.columnas.find(({ ordenColumna }) => ordenColumna === 4).semantica = 'NO_APLICA'
  })
  assert.deepEqual(codigos(construir(noTributaria)), ['REGLA_TRIBUTO_SOBRE_COLUMNA_NO_TRIBUTARIA'])
})

test('duplicados: columnas, renglones, celdas y maestros → no construible, sin elegir ni sumar', () => {
  const generado = generarDocumentoPieV2({}, 110)
  const casos = [
    ['COLUMNA_DUPLICADA', (datos) => datos.estructuraColumnasDetalle.push({ ...datos.estructuraColumnasDetalle[0] })],
    ['COLUMNA_DUPLICADA', (datos) => datos.interpretacionColumnasDetalleConfirmada.columnas.push({ ...datos.interpretacionColumnasDetalleConfirmada.columnas[0] })],
    ['RENGLON_DUPLICADO', (datos) => datos.lineas.push(structuredClone(datos.lineas[0]))],
    ['CELDA_DUPLICADA', (datos) => datos.lineas[0].extraido.valoresColumnasDetalleObservados.push({ ...datos.lineas[0].extraido.valoresColumnasDetalleObservados[0] })],
  ]
  for (const [codigo, duplicar] of casos) assert.deepEqual(codigos(construir(conDatos(generado, duplicar))), [codigo], codigo)
  const maestroRepetido = structuredClone(generado)
  maestroRepetido.maestros.push({ ...maestroRepetido.maestros[0] })
  assert.deepEqual(codigos(construir(maestroRepetido)), ['MAESTRO_DUPLICADO'])
  // Los tributos por línea salen agregados por destino: una entrada por destino, nunca repetida.
  const { tributosLinea } = construir(generarDocumentoPieV2({ articulos: 4, combustibles: 3 }, 111)).entrada.detalle
  assert.equal(new Set(tributosLinea.map(({ destino }) => destino)).size, tributosLinea.length)
})

const congelar = (valor) => {
  if (valor && typeof valor === 'object') {
    Object.values(valor).forEach(congelar)
    Object.freeze(valor)
  }
  return valor
}

test('pureza: no muta sus entradas (congeladas), es determinista y la salida es serializable', () => {
  const generado = generarDocumentoPieV2({}, 112)
  const copia = structuredClone(generado)
  const argumentos = congelar({
    datos: generado.datos, maestros: generado.maestros, configuracionTributos: generado.configuracionTributos,
    respuestaIA: generado.respuestaIA, decisionesOperador: [], contexto: { documentoId: 'd', versionDatos: '1' },
  })
  const primera = construirEntradaPieV2(argumentos)
  const segunda = construirEntradaPieV2(argumentos)
  assert.deepEqual(generado, copia)
  assert.deepEqual(primera, segunda)
  assert.deepEqual(JSON.parse(JSON.stringify(primera)), primera)
})

// Recorre los imports relativos del adaptador (transitivamente) y verifica que ningún módulo alcanzado
// haga I/O, lea el entorno, use reloj o azar, ni toque la base al cargarse.
test('pureza: el árbol de imports del adaptador no hace I/O ni depende de base, red, entorno, reloj o azar', async () => {
  const raiz = fileURLToPath(new URL('../src/domain/interpretacionPie/entrada/entradaPieV2.js', import.meta.url))
  const visitados = new Set()
  const paquetes = new Set()
  const pendientes = [raiz]
  while (pendientes.length > 0) {
    const archivo = pendientes.pop()
    if (visitados.has(archivo)) continue
    visitados.add(archivo)
    const fuente = await readFile(archivo, 'utf8')
    assert.doesNotMatch(fuente, /process\.env|Date\.now|new Date\(|Math\.random|fetch\(|readFile|writeFile|from '@prisma|prismaEmpresaManager|from 'openai'|from 'undici'/, archivo)
    for (const [, origen] of fuente.matchAll(/(?:import|export)\s[^'"]*?from\s+'([^']+)'/g)) {
      if (origen.startsWith('.')) pendientes.push(resolve(dirname(archivo), origen))
      else paquetes.add(origen)
    }
  }
  assert.ok(visitados.size > 5)
  assert.deepEqual([...paquetes].sort(), ['ajv/dist/2020.js', 'decimal.js', 'node:crypto'].filter((nombre) => paquetes.has(nombre)).sort())
  assert.ok(pathToFileURL(raiz).href.includes('/domain/interpretacionPie/entrada/'))
})

test('estabilidad: reordenar renglones, columnas, celdas, observaciones, maestros, configuración y decisiones no cambia la entrada', () => {
  const generado = generarDocumentoPieV2({ articulos: 3, combustibles: 2 }, 113)
  const base = construir(generado)
  const azar = crearAzar(9)
  const barajar = (lista) => {
    const copia = [...lista]
    for (let indice = copia.length - 1; indice > 0; indice -= 1) {
      const otro = Math.floor(azar() * (indice + 1))
      ;[copia[indice], copia[otro]] = [copia[otro], copia[indice]]
    }
    return copia
  }
  const reordenado = structuredClone(generado)
  reordenado.datos.lineas = barajar(reordenado.datos.lineas).map((linea) => ({
    ...linea, extraido: { ...linea.extraido, valoresColumnasDetalleObservados: barajar(linea.extraido.valoresColumnasDetalleObservados) },
  }))
  reordenado.datos.estructuraColumnasDetalle = barajar(reordenado.datos.estructuraColumnasDetalle)
  reordenado.datos.estructuraColumnasEconomicas = barajar(reordenado.datos.estructuraColumnasEconomicas)
  reordenado.datos.interpretacionColumnasDetalleConfirmada.columnas = barajar(reordenado.datos.interpretacionColumnasDetalleConfirmada.columnas)
  reordenado.datos.conceptosPieObservados = barajar(reordenado.datos.conceptosPieObservados)
  reordenado.maestros = barajar(reordenado.maestros)
  reordenado.configuracionTributos = barajar([...reordenado.configuracionTributos, { identidadTributaria: { clase: 'PERCEPCION', impuesto: 'IVA', jurisdiccion: null }, tributoSesId: 5, tributosRolesID: 2, origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id: 1, updatedAt: null } }])
  const conConfiguracion = construir({ ...generado, configuracionTributos: [...generado.configuracionTributos, { identidadTributaria: { clase: 'PERCEPCION', impuesto: 'IVA', jurisdiccion: null }, tributoSesId: 5, tributosRolesID: 2, origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id: 1, updatedAt: null } }] })
  const resultado = construir(reordenado)
  assert.deepEqual(resultado, conConfiguracion)
  assert.deepEqual(resultado.entrada.detalle, base.entrada.detalle)
  assert.equal(verificarPieV2(resultado.entrada).huellaInsumos, verificarPieV2(base.entrada).huellaInsumos)
})

test('etiquetas y encabezados aleatorios distintos: el resultado económico no cambia', () => {
  for (let semilla = 114; semilla < 124; semilla += 1) {
    const a = construir(generarDocumentoPieV2({}, semilla))
    const b = construir(generarDocumentoPieV2({ semillaEtiquetas: semilla * 97 }, semilla))
    const economico = ({ entrada }) => ({
      netoSes: entrada.detalle.netoSes,
      ivaSes: entrada.detalle.ivaSes,
      tributosLinea: entrada.detalle.tributosLinea,
      tolerancias: entrada.detalle.tolerancias,
      magnitudes: entrada.detalle.columnas.map(({ ordenColumna, magnitud }) => [ordenColumna, magnitud]),
    })
    assert.notEqual(a.entrada.detalle.columnas[3].encabezado, b.entrada.detalle.columnas[3].encabezado)
    assert.deepEqual(economico(b), economico(a))
    const registro = (resultado) => (({ estado }, e1) => ({ estado, terminos: e1.terminos, calculado: e1.calculado }))(
      verificarPieV2(resultado.entrada).verificacionV2, verificarPieV2(resultado.entrada).identidad.e1,
    )
    assert.deepEqual(registro(b), registro(a))
  }
})

test('las proyecciones paralelas viajan sólo como contraste y las decisiones v1 no se convierten', () => {
  const generado = conDatos(generarDocumentoPieV2({}, 125), (datos) => {
    datos.resolucionesPieFactura = [{ claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', conceptoEstructural: 'TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL', tributoSesId: null }]
    datos.interpretacionPieObservadoConfirmada = { version: 1, conceptos: [] }
  })
  const { entrada } = construir(generado)
  assert.deepEqual(entrada.documento.totalesExtraidos, generado.datos.totalesExtraidos)
  assert.deepEqual(entrada.documento.tributosGlobalesExtraidos, generado.datos.tributosGlobalesExtraidos)
  assert.deepEqual(entrada.decisiones.operador, [], 'las resoluciones v1 no se traducen a decisiones v2')
  assert.equal(JSON.stringify(entrada).includes('resolucionesPieFactura'), false)
})

test('sin proveedores: el adaptador y el generador no contienen nombres, CUIT ni casos especiales', async () => {
  for (const ruta of ['../src/domain/interpretacionPie/entrada/entradaPieV2.js', './helpers/generadorDocumentoPieV2.mjs']) {
    const fuente = await readFile(new URL(ruta, import.meta.url), 'utf8')
    assert.doesNotMatch(fuente, /trafigura|nanni|globalterra|baidist|maxiconsumo|cuit/i, ruta)
  }
})

test('salvaguarda: si el adaptador y la conciliación vigente difieren, no se construye (no elige en silencio)', () => {
  // Resolución del concepto aceptada por la condición de la conciliación pero no por el validador de
  // confirmación (tipo de IVA inválido): el adaptador usa el contrato documental y los netos difieren.
  const generado = conDatos(generarDocumentoPieV2({}, 126), (datos) => {
    const concepto = datos.lineas.find(({ tipoLinea }) => tipoLinea === 'CONCEPTO')
    concepto.resolucionEconomica.iva.ivaTipoIdConfirmado = 0
    concepto.extraido.netoLinea = decimal2(Math.round(Number(concepto.extraido.netoLinea) * 100) + 100)
  })
  const resultado = construir(generado)
  assert.equal(resultado.construible, false)
  assert.ok(codigos(resultado).includes('DIVERGENCIA_CON_CONCILIACION'), JSON.stringify(resultado.motivos))
})
