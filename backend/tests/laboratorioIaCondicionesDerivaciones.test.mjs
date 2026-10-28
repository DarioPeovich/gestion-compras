import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { ejecutarDerivacionesLaboratorioIa } from '../src/domain/laboratorioIa/ejecutorDerivaciones.js'
import { claveEquivalencia, evaluarAmbito, prepararCondiciones } from '../scripts/experimentos/adaptadorCondicionesDerivaciones.js'
import {
  extraerCatalogoDerivaciones,
  idDerivacion,
  verificarCatalogo,
  verificarCatalogoContraRespuesta,
} from '../scripts/experimentos/catalogoDerivacionesIntegral3.js'
import {
  condicionesFixtureTecnico,
  construirEntradaCondiciones,
  ESQUEMA_CONDICIONES_DERIVACIONES,
  validarCondicionesContraCatalogo,
} from '../scripts/experimentos/contratoCondicionesDerivaciones.js'
import { derivacionRenglon, entradaBebidas, respuestaBebidas } from './helpers/laboratorioIaDerivaciones.mjs'

// Laboratorio IA — conexión técnica entre las derivaciones de INTEGRAL_3 y las condiciones ejecutables. Sin OpenAI, base
// de datos ni red. Las condiciones de estas pruebas son FIXTURES TÉCNICOS (autoria FIXTURE_TECNICO): no son de la IA y
// estas pruebas no validan la economía ni la reutilización entre facturas; sólo comprueban la conexión.

const catalogoBebidas = () => {
  const { valido, errores, catalogo } = extraerCatalogoDerivaciones(respuestaBebidas())
  assert.ok(valido, errores.join('; '))
  return catalogo
}
// Vinculación obligatoria del catálogo con su origen: la respuesta INTEGRAL_3 de la que se extrajo.
const VINCULO = Object.freeze({ respuestaOriginal: respuestaBebidas() })
const CONSTANTES = [
  { nombre: 'cero', valor: '0', justificacion: 'Fixture técnico: comparación con cero.' },
  { nombre: 'uno', valor: '1', justificacion: 'Fixture técnico: comparación con uno.' },
]
const sinCondicion = (catalogo) => Object.fromEntries(catalogo.derivaciones.map(({ id }) => [id, null]))
// Respuesta de condiciones donde sólo las derivaciones indicadas tienen condición.
const condiciones = (catalogo, mapa, operandos = {}) => condicionesFixtureTecnico(catalogo, { condiciones: { ...sinCondicion(catalogo), ...mapa }, constantes: CONSTANTES, operandos })
const preparar = (catalogo, mapa, operandos) => {
  const preparado = prepararCondiciones({ catalogo, respuesta: condiciones(catalogo, mapa, operandos), autoria: 'FIXTURE_TECNICO', vinculo: VINCULO })
  assert.deepEqual(preparado.validacion.errores, [])
  assert.deepEqual(preparado.validacion.rechazadas, [])
  return preparado
}
const renglon = (preparado, numeroLinea, opciones = {}) => evaluarAmbito({ preparado, entrada: entradaBebidas(), ambito: { numeroLinea }, ...opciones })
const destinoDe = (evaluacion, destino) => evaluacion.destinos.find((item) => item.destino === destino)

// Condiciones técnicas de las derivaciones de bebidas (un representante por familia de fórmulas).
const MAPA_BEBIDAS = {
  'R1.cantidadDocumental': 'CANTIDAD > cero',
  'R1.unidadesPorBulto': 'existe(UXB_MAESTRO)',
  'R4.unidadesPorBulto': 'existe(PACKS) y existe(UNIDADES_POR_PACK)',
  'R1.cantidadSes': 'BULTOS >= uno y parteDecimal(BULTOS) = cero',
  'R3.cantidadSes': 'CANTIDAD > cero y CANTIDAD < uno',
}

test('el catálogo extrae las derivaciones con identificadores estables y no depende del orden', () => {
  const respuesta = respuestaBebidas()
  const total = respuesta.renglones.reduce((suma, { derivaciones }) => suma + derivaciones.length, 0) + respuesta.pie.derivaciones.length
  const catalogo = catalogoBebidas()
  assert.equal(catalogo.total, total)
  assert.equal(new Set(catalogo.derivaciones.map(({ id }) => id)).size, total)
  assert.deepEqual(
    catalogo.derivaciones.filter(({ id }) => /^R3\./.test(id)).map(({ id }) => id).sort(),
    ['R3.cantidadDocumental', 'R3.cantidadSes', 'R3.descuento.1', 'R3.ivaAlicuota', 'R3.ivaImporte', 'R3.impuestoInterno', 'R3.netoLinea', 'R3.precioCostoUnitarioSes', 'R3.precioDocumental', 'R3.unidadesPorBulto'].sort(),
  )
  assert.ok(catalogo.derivaciones.some(({ id }) => id === 'PIE.tributosGlobalesExtraidos:1'))
  assert.equal(idDerivacion({ numeroLinea: 3, componente: 'descuento', ordenDescuento: 2 }), 'R3.descuento.2')
  const invertida = respuestaBebidas()
  invertida.renglones.reverse()
  for (const renglon of invertida.renglones) renglon.derivaciones.reverse()
  invertida.pie.derivaciones.reverse()
  const otra = extraerCatalogoDerivaciones(invertida).catalogo
  assert.equal(otra.huella, catalogo.huella)
  assert.deepEqual(otra.derivaciones.map(({ id }) => id).sort(), catalogo.derivaciones.map(({ id }) => id).sort())
})

test('el catálogo conserva intactas las fórmulas y los operandos de la respuesta', () => {
  const respuesta = respuestaBebidas()
  const catalogo = catalogoBebidas()
  for (const renglon of respuesta.renglones) {
    for (const derivacion of renglon.derivaciones) {
      const entrada = catalogo.derivaciones.find(({ id }) => id === idDerivacion({ numeroLinea: renglon.numeroLinea, componente: derivacion.componente, ordenDescuento: derivacion.componente === 'descuento' ? derivacion.ordenDescuento : null }))
      assert.equal(entrada.derivacion.formula, derivacion.formula)
      assert.deepEqual(entrada.derivacion.operandos, derivacion.operandos)
      assert.deepEqual(entrada.derivacion.condiciones, derivacion.condiciones)
    }
  }
  assert.throws(() => { catalogo.derivaciones[0].derivacion.formula = 'otra' }, TypeError, 'el catálogo está congelado')
})

test('la respuesta con una versión distinta, o con derivaciones repetidas, no genera catálogo', () => {
  assert.equal(extraerCatalogoDerivaciones({ ...respuestaBebidas(), version: 'LABORATORIO_IA_INTEGRAL_2' }).valido, false)
  assert.equal(extraerCatalogoDerivaciones(null).valido, false)
  const repetida = respuestaBebidas()
  repetida.renglones[0].derivaciones.push(structuredClone(repetida.renglones[0].derivaciones[0]))
  const resultado = extraerCatalogoDerivaciones(repetida)
  assert.equal(resultado.valido, false)
  assert.match(resultado.errores[0], /R1\.cantidadDocumental.*más de una derivación/)
  const sinOrden = respuestaBebidas()
  sinOrden.renglones[0].derivaciones.find(({ componente }) => componente === 'descuento').ordenDescuento = null
  assert.equal(extraerCatalogoDerivaciones(sinOrden).valido, false)
})

test('la huella detecta cualquier modificación de una fórmula, de un operando o del conjunto', () => {
  const catalogo = catalogoBebidas()
  assert.equal(verificarCatalogo(catalogo, { huellaEsperada: catalogo.huella }).integro, true)
  assert.equal(verificarCatalogoContraRespuesta(catalogo, respuestaBebidas()).integro, true)
  const modificar = (cambio) => {
    const copia = structuredClone(catalogo)
    cambio(copia)
    return verificarCatalogo(copia, { huellaEsperada: catalogo.huella })
  }
  const porFormula = modificar((copia) => { copia.derivaciones.find(({ id }) => id === 'R3.cantidadSes').derivacion.formula = 'CANTIDAD * MIL + MIL' })
  assert.equal(porFormula.integro, false)
  assert.deepEqual(porFormula.modificadas, ['R3.cantidadSes'])
  const porOperando = modificar((copia) => { copia.derivaciones.find(({ id }) => id === 'R3.cantidadSes').derivacion.operandos[1].valor = '1001' })
  assert.deepEqual(porOperando.modificadas, ['R3.cantidadSes'])
  const porReferencia = modificar((copia) => { copia.derivaciones.find(({ id }) => id === 'R3.precioDocumental').derivacion.operandos[0].referencia.ordenColumna = 5 })
  assert.deepEqual(porReferencia.modificadas, ['R3.precioDocumental'])
  const quitada = modificar((copia) => { copia.derivaciones.pop() })
  assert.equal(quitada.integro, false)
  assert.match(quitada.errores.join(' '), /huella del conjunto/)
  const agregada = modificar((copia) => { copia.derivaciones.push(structuredClone(copia.derivaciones[0])) })
  assert.equal(agregada.integro, false)
  const porId = modificar((copia) => { copia.derivaciones[0].id = 'R9.cantidadDocumental' })
  assert.equal(porId.integro, false)
  // Una fórmula cambiada con su huella recalculada sigue sin coincidir con la registrada al extraer.
  const recalculada = structuredClone(catalogo)
  recalculada.derivaciones[0].derivacion.formula = 'CANTIDAD * MIL'
  assert.equal(verificarCatalogoContraRespuesta(recalculada, respuestaBebidas()).integro, false)
  // La condición en lenguaje natural no es parte de la huella: es lo que la consulta posterior reemplaza.
  const condicionNatural = structuredClone(catalogo)
  condicionNatural.derivaciones[0].derivacion.condiciones = []
  assert.equal(verificarCatalogo(condicionNatural).integro, true)
})

test('la entrada para la IA expone las derivaciones originales y el esquema de salida no admite fórmulas', () => {
  const catalogo = catalogoBebidas()
  const entrada = construirEntradaCondiciones(catalogo)
  assert.equal(entrada.catalogoHuella, catalogo.huella)
  assert.equal(entrada.derivaciones.length, catalogo.total)
  const r3 = entrada.derivaciones.find(({ id }) => id === 'R3.cantidadSes')
  assert.equal(r3.formula, 'CANTIDAD * MIL')
  assert.equal(r3.destino, 'cantidadSes')
  assert.deepEqual(r3.operandos.map(({ identificador, origen }) => [identificador, origen]), [['CANTIDAD', 'COLUMNA_DOCUMENTAL'], ['MIL', 'CONSTANTE']])
  assert.equal(r3.condicionesEnLenguajeNatural.length, 3)
  // Esquema estricto: sólo condiciones. No hay campo de fórmula ni de reutilización en la salida.
  const esquemaItem = ESQUEMA_CONDICIONES_DERIVACIONES.properties.condiciones.items
  assert.deepEqual(Object.keys(esquemaItem.properties).sort(), ['condicion', 'derivacionId', 'motivo', 'operandosCondicion'])
  assert.equal(esquemaItem.additionalProperties, false)
  assert.ok(!JSON.stringify(ESQUEMA_CONDICIONES_DERIVACIONES).includes('"formula"'))
  const respuesta = condiciones(catalogo, MAPA_BEBIDAS)
  respuesta.condiciones[0].formula = 'CANTIDAD * MIL'
  const validacion = validarCondicionesContraCatalogo(respuesta, catalogo, { autoria: 'FIXTURE_TECNICO', vinculo: VINCULO })
  assert.equal(validacion.valido, false)
  assert.match(validacion.errores.join(' '), /esquema/)
})

test('la validación usa el intérprete existente y rechaza cada condición defectuosa sin afectar a las demás', () => {
  const catalogo = catalogoBebidas()
  const respuesta = condiciones(catalogo, {
    ...MAPA_BEBIDAS,
    'R2.cantidadDocumental': 'CANTIDAD >', // sintaxis
    'R2.precioDocumental': 'P_UNIT + cero', // no es una condición: sin comparación
    'R2.netoLinea': 'CANTIDAD_SES > 1', // un número no puede estar incrustado: debe ser una constante
    'R3.precioDocumental': 'DESCONOCIDO > cero', // identificador no declarado
    'R4.precioDocumental': 'redondear(P_UNIT, 2) > cero y existe(OTRO)', // OTRO no declarado
    'R2.ivaAlicuota': 'ALICUOTA_MAESTRO > cero',
  })
  respuesta.condiciones.push({ derivacionId: 'R9.netoLinea', condicion: 'cero = cero', operandosCondicion: [], motivo: 'x' })
  respuesta.condiciones.push({ ...respuesta.condiciones.find(({ derivacionId }) => derivacionId === 'R1.cantidadDocumental') })
  const { valido, rechazadas, condiciones: aceptadas, sinCondicion: faltantes } = validarCondicionesContraCatalogo(respuesta, catalogo, { autoria: 'FIXTURE_TECNICO', vinculo: VINCULO })
  assert.equal(valido, true)
  const rechazo = (id) => rechazadas.filter(({ derivacionId }) => derivacionId === id).flatMap(({ errores }) => errores).join(' | ')
  assert.match(rechazo('R2.cantidadDocumental'), /EXPRESION_NO_ADMITIDA.*termina antes/)
  assert.match(rechazo('R2.precioDocumental'), /debe comparar dos expresiones/)
  assert.match(rechazo('R2.netoLinea'), /Número incrustado/)
  assert.match(rechazo('R3.precioDocumental'), /«DESCONOCIDO» no es un operando/)
  assert.match(rechazo('R4.precioDocumental'), /«OTRO» no es un operando/)
  assert.match(rechazo('R9.netoLinea'), /no existe en el catálogo/)
  assert.match(rechazo('R1.cantidadDocumental'), /más de una condición/)
  assert.equal(aceptadas.has('R1.cantidadDocumental'), false, 'una derivación con dos condiciones queda sin condición')
  assert.ok(aceptadas.has('R2.ivaAlicuota') && aceptadas.has('R3.cantidadSes'))
  assert.ok(faltantes.includes('R2.cantidadDocumental') && faltantes.includes('R1.cantidadDocumental'))
  assert.ok(!faltantes.includes('R2.ivaAlicuota'))
})

test('la validación rechaza colisiones de nombres, operandos de condición mal formados y autorías inválidas', () => {
  const catalogo = catalogoBebidas()
  const extra = (datos) => ({ identificador: 'X', origen: 'COLUMNA_DOCUMENTAL', referencia: { numeroLinea: null, ordenColumna: 5, claveConcepto: null, ordenAparicion: null, campoMaestro: null, componente: null, ordenDescuento: null }, magnitud: 'TOTAL_LINEA', ...datos })
  const referencia = (datos) => extra({ referencia: { numeroLinea: null, ordenColumna: null, claveConcepto: null, ordenAparicion: null, campoMaestro: null, componente: null, ordenDescuento: null, ...datos } })
  const validar = (mapa, operandos, constantes = CONSTANTES) => {
    const respuesta = condiciones(catalogo, mapa, operandos)
    respuesta.constantes = [...respuesta.constantes.slice(0, 1), ...constantes]
    return validarCondicionesContraCatalogo(respuesta, catalogo, { autoria: 'FIXTURE_TECNICO', vinculo: VINCULO })
  }
  const errores = (resultado, id) => resultado.rechazadas.filter(({ derivacionId }) => derivacionId === id).flatMap((item) => item.errores).join(' | ')
  // Un operando de condición correcto se acepta.
  assert.ok(validar({ 'R1.ivaImporte': 'X >= cero' }, { 'R1.ivaImporte': [extra()] }).condiciones.has('R1.ivaImporte'))
  // Colisiones de nombres.
  assert.match(errores(validar({ 'R1.ivaImporte': 'NETO >= cero' }, { 'R1.ivaImporte': [extra({ identificador: 'NETO' })] }), 'R1.ivaImporte'), /repite un nombre de la derivación/)
  assert.match(errores(validar({ 'R1.ivaImporte': 'X >= cero' }, { 'R1.ivaImporte': [extra({ identificador: 'cero' })] }), 'R1.ivaImporte'), /operando y constante/)
  assert.match(errores(validar({ 'R1.ivaImporte': 'NETO >= cero' }, {}, [{ nombre: 'NETO', valor: '1', justificacion: 'colisión' }]), 'R1.ivaImporte'), /repite un operando de la derivación/)
  // Referencias incompletas.
  assert.match(errores(validar({ 'R1.ivaImporte': 'X >= cero' }, { 'R1.ivaImporte': [extra({ referencia: { ...extra().referencia, ordenColumna: null } })] }), 'R1.ivaImporte'), /necesita ordenColumna/)
  assert.match(errores(validar({ 'R1.ivaImporte': 'X >= cero' }, { 'R1.ivaImporte': [referencia({ componente: 'descuento' }), ].map((item) => ({ ...item, origen: 'VALOR_DERIVADO' })) }), 'R1.ivaImporte'), /ordenDescuento/)
  assert.match(errores(validar({ 'R1.ivaImporte': 'X >= cero' }, { 'R1.ivaImporte': [{ ...referencia({ componente: 'ivaImporte' }), origen: 'VALOR_DERIVADO' }] }), 'R1.ivaImporte'), /no puede depender del valor que la propia derivación obtiene/)
  // Un identificador reservado no es un operando.
  assert.match(errores(validar({ 'R1.ivaImporte': 'cero = cero' }, { 'R1.ivaImporte': [extra({ identificador: 'existe' })] }), 'R1.ivaImporte'), /no es un identificador admitido/)
  // Un texto impreso no puede ser operando de una condición (el esquema sólo admite cinco orígenes).
  const respuesta = condiciones(catalogo, { 'R1.ivaImporte': 'X >= cero' }, { 'R1.ivaImporte': [extra({ origen: 'DESCRIPCION_DOCUMENTAL' })] })
  assert.equal(validarCondicionesContraCatalogo(respuesta, catalogo, { autoria: 'FIXTURE_TECNICO', vinculo: VINCULO }).valido, false)
  // La autoría la fija SES; la respuesta de otro catálogo se rechaza.
  assert.equal(validarCondicionesContraCatalogo(condiciones(catalogo, {}), catalogo, { autoria: 'EXPERTO', vinculo: VINCULO }).valido, false)
  assert.equal(validarCondicionesContraCatalogo(condiciones(catalogo, {}), catalogo, { vinculo: VINCULO }).valido, false)
  const ajena = { ...condiciones(catalogo, {}), catalogoHuella: 'otra' }
  assert.match(validarCondicionesContraCatalogo(ajena, catalogo, { autoria: 'FIXTURE_TECNICO', vinculo: VINCULO }).errores.join(' '), /otro catálogo/)
  // Constantes: valor decimal y justificación.
  const mala = condiciones(catalogo, {})
  mala.constantes.push({ nombre: 'k', valor: '1', justificacion: '  ' })
  assert.match(validarCondicionesContraCatalogo(mala, catalogo, { autoria: 'FIXTURE_TECNICO', vinculo: VINCULO }).errores.join(' '), /necesita un valor decimal y una justificación/)
  // Un catálogo alterado no se usa.
  const alterado = structuredClone(catalogo)
  alterado.derivaciones[0].derivacion.formula = 'CANTIDAD * MIL'
  const sobreAlterado = validarCondicionesContraCatalogo(condiciones(catalogo, {}), alterado, { autoria: 'FIXTURE_TECNICO', vinculo: VINCULO })
  assert.equal(sobreAlterado.valido, false)
  assert.match(sobreAlterado.errores.join(' '), /catálogo:/)
  assert.equal(evaluarAmbito({ preparado: prepararCondiciones({ catalogo: alterado, respuesta: condiciones(catalogo, {}), autoria: 'FIXTURE_TECNICO', vinculo: VINCULO }), entrada: entradaBebidas(), ambito: { numeroLinea: 1 } }).evaluado, false)
})

test('selecciona la fórmula original cuya condición es verdadera y se abstiene en los demás casos', () => {
  const catalogo = catalogoBebidas()
  const preparado = preparar(catalogo, MAPA_BEBIDAS)
  assert.deepEqual(preparado.advertencias.length, 1)
  // Renglón 3 (0.018): la cantidad es menor que uno → la fórmula de «sueltas» (18); la de bultos completos es falsa.
  const tres = renglon(preparado, 3)
  const cantidad3 = destinoDe(tres, 'cantidadSes')
  assert.equal(cantidad3.estado, 'APLICADA')
  assert.equal(cantidad3.derivacionId, 'R3.cantidadSes')
  assert.equal(cantidad3.valor, '18')
  assert.deepEqual(cantidad3.condiciones, { 'R1.cantidadSes': 'FALSA', 'R3.cantidadSes': 'VERDADERA' })
  assert.equal(destinoDe(tres, 'unidadesPorBulto').derivacionId, 'R4.unidadesPorBulto')
  assert.equal(destinoDe(tres, 'unidadesPorBulto').valor, '24')
  // Renglón 1 (1 bulto): la misma fórmula de bultos completos, tomada de otro renglón y trasladada.
  const uno = renglon(preparado, 1)
  assert.deepEqual([destinoDe(uno, 'cantidadSes').derivacionId, destinoDe(uno, 'cantidadSes').valor], ['R1.cantidadSes', '6'])
  assert.equal(destinoDe(uno, 'cantidadSes').condiciones['R3.cantidadSes'], 'FALSA')
  assert.equal(destinoDe(uno, 'unidadesPorBulto').derivacionId, 'R1.unidadesPorBulto', 'el dato maestro existe en el renglón 1')
  // Renglón 4: la fórmula de bultos completos con UXB = 4 × 6 → 24.
  assert.equal(destinoDe(renglon(preparado, 4), 'cantidadSes').valor, '24')
  // La condición verdadera de un destino no depende de ninguna otra: ningún valor se aplica sin condición verdadera.
  const dos = renglon(preparado, 2)
  const upp2 = destinoDe(dos, 'unidadesPorBulto')
  assert.equal(upp2.estado, 'PENDIENTE')
  assert.equal(upp2.valor, null)
  assert.match(upp2.motivo, /ninguna condición es verdadera/)
  const cantidad2 = destinoDe(dos, 'cantidadSes')
  assert.equal(cantidad2.estado, 'PENDIENTE', 'depende de unidadesPorBulto, que quedó pendiente')
  assert.equal(cantidad2.valor, null)
})

test('evalúa condiciones verdaderas, falsas e indeterminadas con el intérprete existente', () => {
  const catalogo = catalogoBebidas()
  const conIndeterminada = preparar(catalogo, { 'R1.unidadesPorBulto': 'UXB_MAESTRO >= uno', 'R4.unidadesPorBulto': 'existe(PACKS)' })
  // Renglón 3: el maestro no informa las unidades por pack (operando faltante) → indeterminada; la otra, verdadera.
  const tres = destinoDe(renglon(conIndeterminada, 3), 'unidadesPorBulto')
  assert.deepEqual(tres.condiciones, { 'R1.unidadesPorBulto': 'INDETERMINADA', 'R4.unidadesPorBulto': 'VERDADERA' })
  assert.equal(tres.estado, 'APLICADA')
  assert.equal(tres.valor, '24')
  // Renglón 2: «4X6» no figura en su descripción → la otra es falsa; la indeterminada impide aplicar nada.
  const dos = destinoDe(renglon(conIndeterminada, 2), 'unidadesPorBulto')
  assert.deepEqual(dos.condiciones, { 'R1.unidadesPorBulto': 'INDETERMINADA', 'R4.unidadesPorBulto': 'FALSA' })
  assert.equal(dos.estado, 'PENDIENTE')
  assert.match(dos.motivo, /indeterminada o con error \(falta un dato\): R1\.unidadesPorBulto/)
  // Una indeterminada nunca se trata como verdadera, aunque sea la única candidata.
  const sola = preparar(catalogo, { 'R1.unidadesPorBulto': 'UXB_MAESTRO >= uno' })
  assert.equal(destinoDe(renglon(sola, 3), 'unidadesPorBulto').estado, 'PENDIENTE')
  // Descuento ausente (la celda BONIF. del renglón 4 está vacía): existe() es falsa y el destino queda pendiente.
  const descuento = preparar(catalogo, { 'R1.descuento.1': 'existe(BONIF)' })
  assert.equal(destinoDe(renglon(descuento, 4), 'descuento.1').estado, 'PENDIENTE')
  assert.equal(destinoDe(renglon(descuento, 3), 'descuento.1').valor, '1800')
})

test('se abstiene cuando dos alternativas distintas son verdaderas y el resultado no depende del orden', () => {
  const catalogo = catalogoBebidas()
  // Bultos completos (BULTOS * UXB) y sueltas (CANTIDAD * MIL): dos fórmulas económicas distintas, ambas aplicables.
  const mapa = { 'R1.cantidadSes': 'cero = cero', 'R3.cantidadSes': 'cero = cero' }
  const preparado = preparar(catalogo, mapa)
  const resultado = destinoDe(renglon(preparado, 4), 'cantidadSes')
  assert.equal(resultado.estado, 'CONTRADICCION')
  assert.equal(resultado.valor, null)
  assert.equal(resultado.derivacionId, null)
  assert.match(resultado.motivo, /varias alternativas distintas con condición verdadera: R1\.cantidadSes \| R3\.cantidadSes/)
  // Mismo resultado con el catálogo y las condiciones en orden inverso.
  const invertido = { ...catalogo, derivaciones: [...catalogo.derivaciones].reverse() }
  const respuesta = condiciones(invertido, mapa)
  respuesta.condiciones.reverse()
  const preparadoInvertido = prepararCondiciones({ catalogo: invertido, respuesta, autoria: 'FIXTURE_TECNICO', vinculo: VINCULO })
  assert.deepEqual(preparadoInvertido.validacion.errores, [])
  const invertida = destinoDe(renglon(preparadoInvertido, 4), 'cantidadSes')
  assert.deepEqual([invertida.estado, invertida.motivo], [resultado.estado, resultado.motivo])
  for (const nombre of ['cantidadSes', 'unidadesPorBulto']) assert.equal(destinoDe(renglon(preparadoInvertido, 3), nombre)?.estado, destinoDe(renglon(preparado, 3), nombre)?.estado)
  // Con todas las condiciones verdaderas (fixture por omisión), las alternativas distintas siguen sin elegirse.
  const todas = prepararCondiciones({ catalogo, respuesta: condicionesFixtureTecnico(catalogo), autoria: 'FIXTURE_TECNICO', vinculo: VINCULO })
  assert.equal(destinoDe(renglon(todas, 3), 'cantidadSes').estado, 'CONTRADICCION')
  assert.equal(destinoDe(renglon(todas, 3), 'precioCostoUnitarioSes').estado, 'CONTRADICCION')
})


test('una condición puede leer operandos adicionales de la columna, el maestro, el pie y otros valores derivados', () => {
  const catalogo = catalogoBebidas()
  const extra = (identificador, origen, referencia, magnitud) => ({
    identificador, origen, magnitud,
    referencia: { numeroLinea: null, ordenColumna: null, claveConcepto: null, ordenAparicion: null, campoMaestro: null, componente: null, ordenDescuento: null, ...referencia },
  })
  const condicion = 'P_UNIT > cero y IMP_INT >= cero y TOTAL_PIE > P_UNIT y ALICUOTA = veintiuno y CANT_SES >= uno'
  const operandos = {
    'R1.precioDocumental': [
      extra('IMP_INT', 'COLUMNA_DOCUMENTAL', { ordenColumna: 6 }, 'TOTAL_LINEA'),
      extra('TOTAL_PIE', 'APARICION_PIE', { ordenAparicion: 5 }, 'IMPORTE_PIE'),
      extra('ALICUOTA', 'DATO_MAESTRO_SES', { campoMaestro: 'alicuotaIva' }, 'PORCENTAJE'),
      extra('CANT_SES', 'VALOR_DERIVADO', { componente: 'cantidadSes' }, 'CANTIDAD_SES'),
    ],
  }
  const respuesta = condiciones(catalogo, { ...MAPA_BEBIDAS, 'R1.precioDocumental': condicion }, operandos)
  respuesta.constantes.push({ nombre: 'veintiuno', valor: '21', justificacion: 'Fixture técnico: alícuota de la prueba.' })
  const preparado = prepararCondiciones({ catalogo, respuesta, autoria: 'FIXTURE_TECNICO', vinculo: VINCULO })
  assert.deepEqual(preparado.validacion.rechazadas, [])
  // Renglón 1: las cuatro lecturas existen (celda, aparición del pie, maestro y el valor derivado ya seleccionado en el renglón).
  const resultado = destinoDe(renglon(preparado, 1), 'precioDocumental')
  assert.equal(resultado.estado, 'APLICADA')
  assert.equal(resultado.valor, '6000')
  assert.deepEqual(resultado.lecturasCondicion, { P_UNIT: '6000', IMP_INT: '0', TOTAL_PIE: '58644', ALICUOTA: '21', CANT_SES: '6' })
  // Renglón 3: la cantidad SES es 18 → también verdadera; en el renglón 2 el derivado queda pendiente → la condición es indeterminada.
  assert.equal(destinoDe(renglon(preparado, 3), 'precioDocumental').estado, 'APLICADA')
  const dos = destinoDe(renglon(preparado, 2), 'precioDocumental')
  assert.equal(dos.estado, 'PENDIENTE')
  assert.equal(dos.condiciones['R1.precioDocumental'], 'INDETERMINADA')
})

test('ejecuta literalmente las fórmulas originales de todos los destinos y orígenes de operandos', () => {
  const catalogo = catalogoBebidas()
  const respuesta = respuestaBebidas()
  const entrada = entradaBebidas()
  const referencia = ejecutarDerivacionesLaboratorioIa({ entrada, respuesta })
  assert.equal(referencia.resumen.DIFERENCIA, 0)
  assert.equal(referencia.resumen.NO_REPRODUCIBLE, 0)
  const esperado = new Map([...referencia.renglones.flatMap(({ derivaciones }) => derivaciones), ...referencia.pie.derivaciones].map((item) => [item.clave, item]))
  const preparado = prepararCondiciones({ catalogo, respuesta: condicionesFixtureTecnico(catalogo), autoria: 'FIXTURE_TECNICO', vinculo: VINCULO })
  const evaluaciones = [
    ...[1, 2, 3, 4].map((numeroLinea) => evaluarAmbito({ preparado, entrada, ambito: { numeroLinea }, candidatas: ({ objetivo }) => objetivo.numeroLinea === numeroLinea })),
    evaluarAmbito({ preparado, entrada, ambito: { pie: true } }),
  ]
  let comparadas = 0
  const destinos = new Set()
  for (const evaluacion of evaluaciones) {
    for (const destino of evaluacion.destinos) {
      const { objetivo } = catalogo.derivaciones.find(({ id }) => id === destino.derivacionId)
      const clave = objetivo.claveConcepto != null ? `pie: ${objetivo.claveConcepto}` : `renglón ${objetivo.numeroLinea}: ${objetivo.componente === 'descuento' ? `descuento ${objetivo.ordenDescuento}` : objetivo.componente}`
      assert.equal(destino.estado, 'APLICADA', `${clave}: ${destino.motivo}`)
      assert.equal(destino.valor, esperado.get(clave).valorReconstruido, clave)
      assert.deepEqual(destino.ejecucion.supuestos, esperado.get(clave).supuestos.map((supuesto) => ({ ...supuesto })), `${clave}: mismos supuestos que el ejecutor`)
      destinos.add(destino.destino.replace(/\.tributosGlobalesExtraidos:\d/, ''))
      comparadas += 1
    }
  }
  assert.equal(comparadas, catalogo.total)
  // Cubre todos los destinos económicos y las fuentes de datos de la factura de pruebas: IVA, descuentos, maestro y pie.
  for (const destino of ['cantidadDocumental', 'unidadesPorBulto', 'cantidadSes', 'precioDocumental', 'descuento.1', 'precioCostoUnitarioSes', 'netoLinea', 'ivaAlicuota', 'ivaImporte', 'impuestoInterno', 'PIE']) {
    assert.ok(destinos.has(destino), `falta el destino ${destino}`)
  }
  const origenes = new Set(catalogo.derivaciones.flatMap(({ derivacion }) => derivacion.operandos.map(({ origen }) => origen)))
  for (const origen of ['COLUMNA_DOCUMENTAL', 'DESCRIPCION_DOCUMENTAL', 'VALOR_DERIVADO', 'CONSTANTE', 'DATO_MAESTRO_SES', 'CONCEPTO_PIE', 'APARICION_PIE']) assert.ok(origenes.has(origen), `falta el origen ${origen}`)
  // El adaptador no altera el catálogo.
  assert.equal(verificarCatalogo(catalogo, { huellaEsperada: catalogoBebidas().huella }).integro, true)
})

test('el pie fiscal se evalúa en su propio ámbito y respeta la condición', () => {
  const catalogo = catalogoBebidas()
  const preparado = preparar(catalogo, {
    'PIE.tributosGlobalesExtraidos:1': 'SUBTOTAL > cero',
    'PIE.tributosGlobalesExtraidos:0': 'cero > uno',
  })
  const pie = evaluarAmbito({ preparado, entrada: entradaBebidas(), ambito: { pie: true } })
  const percepcion = pie.destinos.find(({ destino }) => destino === 'PIE.tributosGlobalesExtraidos:1')
  assert.equal(percepcion.estado, 'APLICADA')
  assert.equal(percepcion.valor, '1368')
  assert.equal(percepcion.ejecucion.estado, 'CALCULADO_CON_SUPUESTOS', 'la alícuota 3 es una constante que sólo afirma la IA')
  const interno = pie.destinos.find(({ destino }) => destino === 'PIE.tributosGlobalesExtraidos:0')
  assert.equal(interno.estado, 'PENDIENTE')
  assert.equal(interno.valor, null)
  assert.equal(pie.destinos.length, 2)
})

test('una derivación no determinada o con un operando inexistente no produce valor aunque su condición sea verdadera', () => {
  const referenciaVacia = { numeroLinea: null, ordenColumna: null, claveConcepto: null, ordenAparicion: null, campoMaestro: null, componente: null, ordenDescuento: null, textoImpreso: null }
  const respuesta = respuestaBebidas()
  respuesta.renglones[0].derivaciones.push(derivacionRenglon('icl', { tipo: 'NO_DETERMINADA', formula: null, motivo: 'la IA no encontró una fórmula' }))
  respuesta.renglones[0].derivaciones.push(derivacionRenglon('idc', {
    formula: 'X', operandos: [{ identificador: 'X', origen: 'COLUMNA_DOCUMENTAL', referencia: { ...referenciaVacia, ordenColumna: 99 }, magnitud: 'TOTAL_LINEA', valor: '1', unidad: null, descripcion: 'x' }],
  }))
  const catalogo = extraerCatalogoDerivaciones(respuesta).catalogo
  const preparado = prepararCondiciones({ catalogo, respuesta: condicionesFixtureTecnico(catalogo), autoria: 'FIXTURE_TECNICO', vinculo: { respuestaOriginal: respuesta } })
  const uno = evaluarAmbito({ preparado, entrada: entradaBebidas(), ambito: { numeroLinea: 1 }, candidatas: ({ objetivo }) => objetivo.numeroLinea === 1 })
  const icl = destinoDe(uno, 'icl')
  assert.equal(icl.estado, 'PENDIENTE')
  assert.equal(icl.derivacionId, 'R1.icl')
  assert.match(icl.motivo, /no se pudo ejecutar.*DERIVACION_NO_DETERMINADA/)
  const idc = destinoDe(uno, 'idc')
  assert.equal(idc.estado, 'PENDIENTE')
  assert.match(idc.motivo, /REFERENCIA_INEXISTENTE/)
  // Una dependencia circular entre destinos deja ambos pendientes, sin bucle.
  const circular = respuestaBebidas()
  const refDerivado = (identificador, componente) => ({ identificador, origen: 'VALOR_DERIVADO', referencia: { ...referenciaVacia, componente }, magnitud: 'TOTAL_LINEA', valor: '1', unidad: null, descripcion: 'x' })
  circular.renglones[0].derivaciones.push(derivacionRenglon('icl', { formula: 'A', operandos: [refDerivado('A', 'idc')] }), derivacionRenglon('idc', { formula: 'B', operandos: [refDerivado('B', 'icl')] }))
  const catalogoCircular = extraerCatalogoDerivaciones(circular).catalogo
  const preparadoCircular = prepararCondiciones({ catalogo: catalogoCircular, respuesta: condicionesFixtureTecnico(catalogoCircular), autoria: 'FIXTURE_TECNICO', vinculo: { respuestaOriginal: circular } })
  const ciclo = evaluarAmbito({ preparado: preparadoCircular, entrada: entradaBebidas(), ambito: { numeroLinea: 1 }, candidatas: ({ objetivo }) => objetivo.numeroLinea === 1 })
  assert.deepEqual(['icl', 'idc'].map((nombre) => destinoDe(ciclo, nombre).estado), ['PENDIENTE', 'PENDIENTE'])
})

test('los módulos nuevos no contienen eval, lógica de proveedores ni consultas a la IA', async () => {
  for (const archivo of ['catalogoDerivacionesIntegral3.js', 'contratoCondicionesDerivaciones.js', 'adaptadorCondicionesDerivaciones.js', 'prepararCondicionesDerivacionesLaboratorioIa.mjs']) {
    const fuente = await readFile(new URL(`../scripts/experimentos/${archivo}`, import.meta.url), 'utf8')
    const codigo = fuente.replace(/\/\/.*$/gm, '')
    assert.doesNotMatch(codigo, /\beval\s*\(|new Function|lincoln|pepsi|brahma/i, archivo)
    assert.doesNotMatch(codigo, /openai|fetch\(/i, `${archivo} no consulta a la IA`)
  }
})

// ── Correcciones de auditoría ──

test('dos derivaciones equivalentes con condición verdadera son una sola alternativa, no una contradicción', () => {
  const catalogo = catalogoBebidas()
  // R3 y R4 declaran la misma fórmula (PACKS * UNIDADES_POR_PACK) con los mismos operandos: instancias de una alternativa.
  const preparado = preparar(catalogo, { 'R3.unidadesPorBulto': 'existe(PACKS)', 'R4.unidadesPorBulto': 'existe(PACKS)' })
  const resultado = destinoDe(renglon(preparado, 4), 'unidadesPorBulto')
  assert.equal(resultado.estado, 'APLICADA')
  assert.equal(resultado.valor, '24')
  assert.deepEqual(resultado.derivacionesEquivalentes, ['R3.unidadesPorBulto', 'R4.unidadesPorBulto'])
  assert.deepEqual(resultado.condiciones, { 'R3.unidadesPorBulto': 'VERDADERA', 'R4.unidadesPorBulto': 'VERDADERA' })
  // Con todas las condiciones verdaderas: el precio impreso de los cuatro renglones es la misma alternativa.
  const todas = prepararCondiciones({ catalogo, respuesta: condicionesFixtureTecnico(catalogo), autoria: 'FIXTURE_TECNICO', vinculo: VINCULO })
  const precio = destinoDe(renglon(todas, 3), 'precioDocumental')
  assert.equal(precio.estado, 'APLICADA')
  assert.equal(precio.valor, '24000')
  assert.deepEqual(precio.derivacionesEquivalentes, ['R1.precioDocumental', 'R2.precioDocumental', 'R3.precioDocumental', 'R4.precioDocumental'])
  // La equivalencia es estructural: lo que el ejecutor lee. El texto anotado en una celda no cuenta; la columna, sí.
  const { derivacion } = catalogo.derivaciones.find(({ id }) => id === 'R1.precioDocumental')
  const variante = (cambio) => {
    const copia = structuredClone(derivacion)
    cambio(copia.operandos[0])
    return claveEquivalencia(copia)
  }
  assert.equal(variante((operando) => { operando.referencia.textoImpreso = '6000.00' }), claveEquivalencia(derivacion))
  assert.equal(variante((operando) => { operando.valor = '1' }), claveEquivalencia(derivacion), 'el valor declarado de una celda no se usa: se relee')
  assert.notEqual(variante((operando) => { operando.referencia.ordenColumna = 5 }), claveEquivalencia(derivacion))
  assert.notEqual(variante((operando) => { operando.identificador = 'OTRO' }), claveEquivalencia(derivacion))
  // Una constante con otro valor es otra alternativa, aunque la fórmula se escriba igual.
  const sueltas = catalogo.derivaciones.find(({ id }) => id === 'R3.cantidadSes').derivacion
  const otraConstante = structuredClone(sueltas)
  otraConstante.operandos.find(({ origen }) => origen === 'CONSTANTE').valor = '100'
  assert.notEqual(claveEquivalencia(otraConstante), claveEquivalencia(sueltas))
})

test('las condiciones distinguen X6 de 4X6 con patrones seguros sobre el texto documental', () => {
  const catalogo = catalogoBebidas()
  // Patrones genéricos de fixture técnico (no de la IA ni de un proveedor): presentación simple Xn y compuesta aXb.
  const texto = (identificador, patron) => ({
    identificador, origen: 'TEXTO_DOCUMENTAL', magnitud: 'FACTOR', patron, grupo: 1,
    referencia: { numeroLinea: null, ordenColumna: 3, claveConcepto: null, ordenAparicion: null, campoMaestro: null, componente: null, ordenDescuento: null },
  })
  const SIMPLE = '(?:^|[^\\d.,])[Xx]\\s*(\\d+)(?:$|[^\\d.,])'
  const COMPUESTA = '(?:^|[^\\d.,])(\\d+)\\s*[Xx]\\s*\\d+'
  const preparado = preparar(catalogo, {
    'R1.unidadesPorBulto': 'existe(simple) y no existe(compuesta)',
    'R4.unidadesPorBulto': 'existe(compuesta) y no existe(simple)',
  }, {
    'R1.unidadesPorBulto': [texto('simple', SIMPLE), texto('compuesta', COMPUESTA)],
    'R4.unidadesPorBulto': [texto('simple', SIMPLE), texto('compuesta', COMPUESTA)],
  })
  // Entrada de prueba: el renglón 1 pasa a describir una presentación simple «X6».
  const entrada = entradaBebidas()
  const primero = entrada.observadoEnDocumento.renglones[0]
  primero.descripcionImpresa = 'AGUA MINERAL PET X6 500CC'
  primero.celdas.find(({ ordenColumna }) => ordenColumna === 3).valorImpreso = primero.descripcionImpresa
  const evaluar = (numeroLinea) => destinoDe(evaluarAmbito({ preparado, entrada, ambito: { numeroLinea } }), 'unidadesPorBulto')
  const simple = evaluar(1)
  assert.deepEqual(simple.condiciones, { 'R1.unidadesPorBulto': 'VERDADERA', 'R4.unidadesPorBulto': 'FALSA' })
  assert.deepEqual([simple.estado, simple.derivacionId, simple.valor], ['APLICADA', 'R1.unidadesPorBulto', '6'])
  assert.deepEqual(simple.lecturasCondicion, { simple: '6', compuesta: null })
  const compuesta = evaluar(4)
  assert.deepEqual(compuesta.condiciones, { 'R1.unidadesPorBulto': 'FALSA', 'R4.unidadesPorBulto': 'VERDADERA' })
  assert.deepEqual([compuesta.estado, compuesta.derivacionId, compuesta.valor], ['APLICADA', 'R4.unidadesPorBulto', '24'])
  assert.deepEqual(compuesta.lecturasCondicion, { simple: null, compuesta: '4' })
  // Sin la modificación, el renglón 1 no tiene presentación impresa: ninguna condición es verdadera.
  assert.equal(destinoDe(evaluarAmbito({ preparado, entrada: entradaBebidas(), ambito: { numeroLinea: 1 } }), 'unidadesPorBulto').estado, 'PENDIENTE')
  // Los patrones se validan con el mecanismo de las reglas IA (validarPatron).
  const rechazos = (operando) => validarCondicionesContraCatalogo(condiciones(catalogo, { 'R1.unidadesPorBulto': 'existe(simple)' }, { 'R1.unidadesPorBulto': [operando] }), catalogo, { autoria: 'FIXTURE_TECNICO', vinculo: VINCULO })
    .rechazadas.flatMap(({ errores }) => errores).join(' | ')
  assert.match(rechazos(texto('simple', '(?=X)(\\d+)')), /lookarounds/)
  assert.match(rechazos(texto('simple', '(\\d+)+X')), /cuantificadores anidados/)
  assert.match(rechazos({ ...texto('simple', SIMPLE), grupo: 2 }), /el grupo 2 no existe/)
  assert.match(rechazos({ ...texto('simple', '(X'), grupo: 1 }), /expresión regular válida/)
  assert.match(rechazos({ ...texto('simple', SIMPLE), origen: 'COLUMNA_DOCUMENTAL' }), /sólo un operando TEXTO_DOCUMENTAL lleva patrón/)
})

test('un catálogo alterado y rehuellado se rechaza aunque sus huellas internas sean consistentes', () => {
  const original = catalogoBebidas()
  const alterada = respuestaBebidas()
  alterada.renglones[2].derivaciones.find(({ componente }) => componente === 'cantidadSes').formula = 'CANTIDAD * MIL + MIL'
  const rehuellado = extraerCatalogoDerivaciones(alterada).catalogo
  assert.equal(verificarCatalogo(rehuellado).integro, true, 'sus huellas internas son consistentes')
  assert.notEqual(rehuellado.huella, original.huella)
  // La respuesta de condiciones apunta al catálogo alterado: su propia huella tampoco alcanza.
  const respuesta = condiciones(rehuellado, MAPA_BEBIDAS)
  const contraRespuesta = prepararCondiciones({ catalogo: rehuellado, respuesta, autoria: 'FIXTURE_TECNICO', vinculo: VINCULO })
  assert.equal(contraRespuesta.validacion.valido, false)
  assert.match(contraRespuesta.validacion.errores.join(' '), /no coincide con las derivaciones de la respuesta/)
  assert.equal(evaluarAmbito({ preparado: contraRespuesta, entrada: entradaBebidas(), ambito: { numeroLinea: 3 } }).evaluado, false)
  const contraHuella = prepararCondiciones({ catalogo: rehuellado, respuesta, autoria: 'FIXTURE_TECNICO', vinculo: { huellaCongelada: original.huella } })
  assert.equal(contraHuella.validacion.valido, false)
  assert.match(contraHuella.validacion.errores.join(' '), /no es la registrada al extraerlo/)
  // Sin vinculación no se acepta ningún catálogo, ni siquiera el original.
  for (const catalogo of [rehuellado, original]) {
    const sinVinculo = prepararCondiciones({ catalogo, respuesta: condiciones(catalogo, MAPA_BEBIDAS), autoria: 'FIXTURE_TECNICO' })
    assert.equal(sinVinculo.validacion.valido, false)
    assert.match(sinVinculo.validacion.errores.join(' '), /falta vincular el catálogo/)
  }
  // El original, con su huella congelada o con su respuesta, se acepta.
  for (const vinculo of [{ huellaCongelada: original.huella }, VINCULO]) {
    assert.equal(prepararCondiciones({ catalogo: original, respuesta: condiciones(original, MAPA_BEBIDAS), autoria: 'FIXTURE_TECNICO', vinculo }).validacion.valido, true)
  }
})
