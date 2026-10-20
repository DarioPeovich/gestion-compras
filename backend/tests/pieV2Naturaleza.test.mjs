import assert from 'node:assert/strict'
import test from 'node:test'

import { construirEntradaPieV2 } from '../src/domain/interpretacionPie/entrada/entradaPieV2.js'
import { huellaEvidenciaRenglon } from '../src/utils/clasificacionRenglonesConfirmada.js'
import { generarDocumentoPieV2 } from './helpers/generadorDocumentoPieV2.mjs'
import { decimal2 } from './helpers/generadorPieSintetico.mjs'

// P2: naturaleza económica del neto con IVA 0. Sólo una resolución HUMANA vigente del renglón
// (lineas[].resolucionNaturalezaNeto con la huella de su evidencia); nunca se infiere.

const construir = (generado) => construirEntradaPieV2({
  datos: generado.datos, maestros: generado.maestros, configuracionTributos: generado.configuracionTributos,
  catalogoTributario: generado.catalogoTributario, respuestaIA: generado.respuestaIA,
  contexto: { documentoId: 'doc-sintetico', versionDatos: '1' },
})
const motivos = (resultado) => (resultado.motivos ?? []).map(({ codigo, detalle }) => [codigo, detalle.split(':')[0]])
const seis = (centavos) => `${decimal2(centavos)}0000`
const netoCentavos = (linea) => Math.round(Number(linea.extraido.netoLinea) * 100)

// El primer artículo pasa a alícuota 0 en el maestro.
const conArticuloCero = (semilla, resolucion) => {
  const generado = generarDocumentoPieV2({ concepto: false }, semilla)
  const copia = structuredClone(generado)
  copia.maestros[0].alicuotaIva = '0.000000'
  const linea = copia.datos.lineas[0]
  if (resolucion !== undefined) linea.resolucionNaturalezaNeto = typeof resolucion === 'function' ? resolucion(linea) : resolucion
  return copia
}

for (const naturaleza of ['EXENTO', 'NETO_NO_GRAVADO']) {
  test(`${naturaleza} confirmado por el operador con huella vigente: el neto del renglón va a esa naturaleza`, () => {
    const generado = conArticuloCero(401, (linea) => ({ estado: 'CONFIRMADA', naturaleza, origen: 'OPERADOR', huellaEvidencia: huellaEvidenciaRenglon(linea) }))
    const resultado = construir(generado)
    assert.equal(resultado.construible, true, JSON.stringify(resultado.motivos))
    const { netoSes, ivaSes } = resultado.entrada.detalle
    const delRenglon = netoCentavos(generado.datos.lineas[0])
    assert.equal(netoSes[naturaleza], seis(delRenglon))
    const otra = naturaleza === 'EXENTO' ? 'NETO_NO_GRAVADO' : 'EXENTO'
    assert.equal(netoSes[otra], '0.000000')
    const gravados = generado.datos.lineas.slice(1).reduce((total, linea) => total + netoCentavos(linea), 0)
    assert.equal(netoSes.NETO_GRAVADO, seis(gravados), 'el gravado ya no incluye el renglón al 0 %')
    assert.deepEqual(ivaSes.find(({ alicuota }) => alicuota === '0.000000'), { alicuota: '0.000000', importe: '0.000000' })
  })
}

test('concepto al 0 % con naturaleza confirmada', () => {
  const generado = structuredClone(generarDocumentoPieV2({ articulos: 1, combustibles: 0, concepto: true }, 402))
  const concepto = generado.datos.lineas.find(({ tipoLinea }) => tipoLinea === 'CONCEPTO')
  Object.assign(concepto.resolucionEconomica.iva, { importeDocumental: '0.000000', alicuotaPropuesta: '0.000000', alicuotaConfirmada: '0.000000' })
  concepto.resolucionNaturalezaNeto = { estado: 'CONFIRMADA', naturaleza: 'EXENTO', origen: 'OPERADOR', huellaEvidencia: huellaEvidenciaRenglon(concepto) }
  const resultado = construir(generado)
  assert.equal(resultado.construible, true, JSON.stringify(resultado.motivos))
  assert.equal(resultado.entrada.detalle.netoSes.EXENTO, seis(netoCentavos(concepto)))
})

test('sin resolución o con huella vencida: NATURALEZA_NETO_NO_DETERMINABLE, nunca aplicada', () => {
  assert.deepEqual(motivos(construir(conArticuloCero(403))), [['NATURALEZA_NETO_NO_DETERMINABLE', 'FALTA']])
  const huellaAjena = conArticuloCero(404, { estado: 'CONFIRMADA', naturaleza: 'EXENTO', origen: 'OPERADOR', huellaEvidencia: 'f'.repeat(64) })
  assert.deepEqual(motivos(construir(huellaAjena)), [['NATURALEZA_NETO_NO_DETERMINABLE', 'HUELLA_VENCIDA']])
  // La evidencia del renglón se corrigió después de confirmar la naturaleza.
  const corregida = conArticuloCero(405, (linea) => ({ estado: 'CONFIRMADA', naturaleza: 'EXENTO', origen: 'OPERADOR', huellaEvidencia: huellaEvidenciaRenglon(linea) }))
  corregida.datos.lineas[0].extraido.descripcion += ' corregida'
  const resultado = construir(corregida)
  assert.equal(resultado.construible, false)
  assert.deepEqual(motivos(resultado), [['NATURALEZA_NETO_NO_DETERMINABLE', 'HUELLA_VENCIDA']])
})

test('una resolución de naturaleza en un renglón con IVA mayor que 0 es incoherente', () => {
  const generado = structuredClone(generarDocumentoPieV2({ concepto: false }, 406))
  const linea = generado.datos.lineas[0]
  linea.resolucionNaturalezaNeto = { estado: 'CONFIRMADA', naturaleza: 'EXENTO', origen: 'OPERADOR', huellaEvidencia: huellaEvidenciaRenglon(linea) }
  assert.deepEqual(motivos(construir(generado)).map(([codigo]) => codigo), ['NATURALEZA_NETO_SOBRE_RENGLON_GRAVADO'])
})

test('forma inválida (otro origen, otra naturaleza, propiedad adicional o huella vacía): NATURALEZA_NETO_INVALIDA', () => {
  const variantes = [
    (linea) => ({ estado: 'CONFIRMADA', naturaleza: 'EXENTO', origen: 'IA', huellaEvidencia: huellaEvidenciaRenglon(linea) }),
    (linea) => ({ estado: 'CONFIRMADA', naturaleza: 'NETO_GRAVADO', origen: 'OPERADOR', huellaEvidencia: huellaEvidenciaRenglon(linea) }),
    (linea) => ({ estado: 'CONFIRMADA', naturaleza: 'EXENTO', origen: 'OPERADOR', huellaEvidencia: huellaEvidenciaRenglon(linea), motivo: null }),
    () => ({ estado: 'CONFIRMADA', naturaleza: 'EXENTO', origen: 'OPERADOR', huellaEvidencia: '  ' }),
  ]
  for (const variante of variantes) {
    assert.deepEqual(motivos(construir(conArticuloCero(407, variante))).map(([codigo]) => codigo), ['NATURALEZA_NETO_INVALIDA'])
  }
})

test('no se infiere por descripción ni por ningún otro dato: sin resolución humana sigue sin determinarse', () => {
  const generado = conArticuloCero(408)
  generado.datos.lineas[0].extraido.descripcion = 'Producto exento de IVA'
  assert.deepEqual(motivos(construir(generado)), [['NATURALEZA_NETO_NO_DETERMINABLE', 'FALTA']])
})

test('P2 transporta el catálogo y las selecciones tributarias del operador sin interpretarlas, en orden estable', () => {
  const generado = generarDocumentoPieV2({}, 409)
  const selecciones = [
    { id: generado.ids.percepcion, tributoSesId: 31, tributosRolesID: 1 },
    { id: 'obs:0000000000000000', tributoSesId: 5, tributosRolesID: 2 },
  ]
  const resultado = construirEntradaPieV2({
    datos: generado.datos, maestros: generado.maestros, configuracionTributos: generado.configuracionTributos,
    catalogoTributario: { tributos: [9, 3, 31], roles: [{ tributosRolesID: 2, clase: 'PERCEPCION' }, { tributosRolesID: 1, clase: 'IMPUESTO' }] },
    resolucionesTributariasOperador: selecciones, respuestaIA: generado.respuestaIA, contexto: null,
  })
  assert.equal(resultado.construible, true)
  assert.deepEqual(resultado.entrada.catalogoTributario, {
    tributos: [3, 9, 31], roles: [{ tributosRolesID: 1, clase: 'IMPUESTO' }, { tributosRolesID: 2, clase: 'PERCEPCION' }],
  })
  assert.deepEqual(resultado.entrada.decisiones.resolucionesTributariasOperador, [...selecciones].sort((a, b) => (a.id < b.id ? -1 : 1)))
})

// ── Estado de la resolución (contrato P3A: exactamente estado, naturaleza, origen y huellaEvidencia) ──

const resolucionVigente = (linea) => ({ estado: 'CONFIRMADA', naturaleza: 'EXENTO', origen: 'OPERADOR', huellaEvidencia: huellaEvidenciaRenglon(linea) })

test('estado CONFIRMADA con las cuatro propiedades exactas: válida', () => {
  const generado = conArticuloCero(410, resolucionVigente)
  assert.deepEqual(Object.keys(generado.datos.lineas[0].resolucionNaturalezaNeto).sort(), ['estado', 'huellaEvidencia', 'naturaleza', 'origen'])
  const resultado = construir(generado)
  assert.equal(resultado.construible, true, JSON.stringify(resultado.motivos))
  assert.equal(resultado.entrada.detalle.netoSes.EXENTO, seis(netoCentavos(generado.datos.lineas[0])))
})

test('estado ausente, PROPUESTA, null u otro valor, o una propiedad adicional: NATURALEZA_NETO_INVALIDA', () => {
  const variantes = {
    ausente: (linea) => (({ estado: _estado, ...resto }) => resto)(resolucionVigente(linea)),
    propuesta: (linea) => ({ ...resolucionVigente(linea), estado: 'PROPUESTA' }),
    nulo: (linea) => ({ ...resolucionVigente(linea), estado: null }),
    minusculas: (linea) => ({ ...resolucionVigente(linea), estado: 'confirmada' }),
    adicional: (linea) => ({ ...resolucionVigente(linea), confirmadaPor: 'u' }),
  }
  for (const [nombre, variante] of Object.entries(variantes)) {
    const resultado = construir(conArticuloCero(411, variante))
    assert.equal(resultado.construible, false, nombre)
    assert.deepEqual(motivos(resultado).map(([codigo]) => codigo), ['NATURALEZA_NETO_INVALIDA'], nombre)
  }
})

test('una resolución confirmada con huella vencida sigue sin aplicarse; con IVA > 0 sigue siendo incoherente', () => {
  const vencida = conArticuloCero(412, (linea) => ({ ...resolucionVigente(linea), huellaEvidencia: '0'.repeat(64) }))
  assert.deepEqual(motivos(construir(vencida)), [['NATURALEZA_NETO_NO_DETERMINABLE', 'HUELLA_VENCIDA']])
  const gravado = structuredClone(generarDocumentoPieV2({ concepto: false }, 413))
  gravado.datos.lineas[0].resolucionNaturalezaNeto = resolucionVigente(gravado.datos.lineas[0])
  assert.deepEqual(motivos(construir(gravado)).map(([codigo]) => codigo), ['NATURALEZA_NETO_SOBRE_RENGLON_GRAVADO'])
})

test('round-trip: la resolución confirmada se conserva intacta y el documento serializado da la misma entrada', () => {
  const generado = conArticuloCero(414, resolucionVigente)
  const resolucion = structuredClone(generado.datos.lineas[0].resolucionNaturalezaNeto)
  const directa = construir(generado)
  assert.deepEqual(generado.datos.lineas[0].resolucionNaturalezaNeto, resolucion, 'P2 no la modifica')
  const serializado = JSON.parse(JSON.stringify(generado))
  assert.deepEqual(serializado.datos.lineas[0].resolucionNaturalezaNeto, resolucion, 'sobrevive a la serialización sin pérdida')
  const desdeSerializado = construir(serializado)
  assert.equal(desdeSerializado.construible, true)
  assert.deepEqual(desdeSerializado, directa)
  assert.deepEqual(JSON.parse(JSON.stringify(directa)), directa)
})
