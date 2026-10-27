import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  construirSolicitudReglasIa,
  DESTINOS_REGLAS_IA,
  EJEMPLO_SINTAXIS_REGLAS_IA,
  EJEMPLO_SINTAXIS_REGLAS_IA_5,
  ESQUEMA_REGLAS_IA,
  ESQUEMA_REGLAS_IA_5,
  ESQUEMA_REGLAS_IA_POR_VERSION,
  huellasSolicitudReglasIa,
  INSTRUCCIONES_REGLAS_IA,
  INSTRUCCIONES_REGLAS_IA_2,
  INSTRUCCIONES_REGLAS_IA_3,
  INSTRUCCIONES_REGLAS_IA_4,
  INSTRUCCIONES_REGLAS_IA_5,
  INSTRUCCIONES_REGLAS_IA_POR_VERSION,
  respuestaAConjunto,
  validarRespuestaReglasIa,
  VERSION_INSTRUCCIONES_REGLAS_IA_4,
  VERSION_INSTRUCCIONES_REGLAS_IA_5,
} from '../scripts/experimentos/contratoReglasIaLaboratorioIa.js'
import { evaluarRespuestaReglasIa, informeEvaluacionReglasIa } from '../scripts/experimentos/evaluacionReglasIaLaboratorioIa.js'
import { entradaOrigenLincoln, respuestaOrigenLincoln } from './helpers/laboratorioIaLincolnSintetico.mjs'

// Laboratorio IA — instrucciones _5 (interpretar antes de formalizar) y su esquema con la justificación semántica. Sin
// OpenAI, base de datos ni red. El _5 es una versión seleccionable: las anteriores, su esquema y su ejemplo no cambian.

const sha256 = (contenido) => createHash('sha256').update(contenido).digest('hex')
const SCRIPTS = fileURLToPath(new URL('../scripts/experimentos/', import.meta.url))

// Structured Outputs estricto: todo objeto cierra sus propiedades y las exige todas.
const objetosNoEstrictos = (esquema, ruta = '') => {
  if (esquema == null || typeof esquema !== 'object') return []
  const propios = esquema.type === 'object' && (esquema.additionalProperties !== false || JSON.stringify([...(esquema.required ?? [])].sort()) !== JSON.stringify(Object.keys(esquema.properties ?? {}).sort())) ? [ruta || '/'] : []
  return [...propios, ...Object.entries(esquema.properties ?? {}).flatMap(([clave, hijo]) => objetosNoEstrictos(hijo, `${ruta}/${clave}`)), ...objetosNoEstrictos(esquema.items, `${ruta}[]`)]
}
// Forma comparable de un esquema: claves ordenadas, required como conjunto y sin descripciones.
const canonico = (valor) => Array.isArray(valor) ? valor.map(canonico)
  : valor != null && typeof valor === 'object' ? Object.fromEntries(Object.keys(valor).filter((clave) => clave !== 'description').sort().map((clave) => [clave, clave === 'required' ? [...valor[clave]].sort() : canonico(valor[clave])]))
    : valor
const sinEjemplo = (texto) => texto.split('\nEJEMPLO DE SINTAXIS')[0]

// Factura de servicios inventada (la del ejemplo de sintaxis).
const entradaServicios = () => {
  const columnas = ['SERVICIO', 'HORAS', 'TARIFA', 'DESC. %', 'IMPORTE']
  const renglon = (numeroLinea, valores) => ({
    numeroLinea, descripcionImpresa: valores[0],
    celdas: valores.map((impreso, indice) => ({ ordenColumna: indice + 1, valorImpreso: impreso ?? '', valorNumerico: indice === 0 || impreso == null ? null : impreso })),
  })
  return {
    version: 'LABORATORIO_IA_ENTRADA_1',
    observadoEnDocumento: {
      columnas: columnas.map((encabezadoImpreso, indice) => ({ ordenColumna: indice + 1, encabezadoImpreso })),
      renglones: [renglon(1, ['MANTENIMIENTO', '10', '5000.00', null, '50000.00']), renglon(2, ['GUARDIA RECARGO 30%', '8', '5000.00', '10', '48000.00'])],
      pie: { totales: { netoGravado: '98000.00' }, apariciones: [] },
    },
  }
}
const evaluarEjemplo = (respuesta, versionInstrucciones = VERSION_INSTRUCCIONES_REGLAS_IA_5) => evaluarRespuestaReglasIa({ respuesta, documentos: [{ id: 'EJEMPLO', rol: 'VARIANTE', entrada: entradaServicios() }], versionInstrucciones })

test('prompt _5: recurso aprobado con huella congelada, restricciones del _4 conservadas y sin datos de las facturas', () => {
  assert.equal(sha256(INSTRUCCIONES_REGLAS_IA_5), '714c4793ab160119d28199333972de246ee45eaa71d44639c87aaf7d3f0fbec5', 'texto aprobado, con saltos de línea normalizados')
  // Las versiones anteriores no cambian y la vigente por omisión sigue siendo _4.
  assert.deepEqual([INSTRUCCIONES_REGLAS_IA_2, INSTRUCCIONES_REGLAS_IA_3, INSTRUCCIONES_REGLAS_IA_4].map((texto) => sha256(texto).slice(0, 8)), ['a4e5e4b8', '64973ad5', 'cd0323d0'])
  assert.equal(INSTRUCCIONES_REGLAS_IA, INSTRUCCIONES_REGLAS_IA_4)
  assert.doesNotMatch(INSTRUCCIONES_REGLAS_IA_5, /[\u0000-\u0009\u000B-\u001F]/, 'sólo texto y saltos de línea')
  // Toda línea técnica del _4 sigue igual en el _5, salvo las tres reformuladas al ordenar el trabajo.
  const lineas5 = new Set(sinEjemplo(INSTRUCCIONES_REGLAS_IA_5).split('\n'))
  const reformuladas = sinEjemplo(INSTRUCCIONES_REGLAS_IA_4).split('\n').filter((linea) => linea !== '' && !lineas5.has(linea))
  assert.deepEqual(reformuladas.map((linea) => linea.slice(0, 30)), ['Sos un analista de facturas de', 'Recibís el PDF de una factura ', '- evidencia y observaciones: e'])
  // Las definiciones de los destinos son las del contrato.
  const definiciones = Object.entries(DESTINOS_REGLAS_IA).map(([destino, { magnitud, definicion }]) => `- ${destino} (magnitud ${magnitud}): ${definicion}`).join('\n')
  assert.ok(INSTRUCCIONES_REGLAS_IA_5.includes(`VALORES QUE SES NECESITA (destinos)\n${definiciones}\n\nQUÉ ES UNA REGLA`))
  // Nada de las facturas del experimento ni de los casos de evaluación. Los rótulos de columna y del pie se buscan con
  // mayúsculas: «precio por hora» del ejemplo de servicios es una palabra común, no la columna PRECIO.
  assert.doesNotMatch(INSTRUCCIONES_REGLAS_IA_5, /\blincoln\b|\bpepsi\b|\bgator\b|\bbrahma\b|\bpet\d*\b|\blat\b|\bx\s?\d|\b\d+\s*x\s*\d|1500|0\.018|0\.030|\b1\.5\b|1\.007|2\.003|max500|\blote\b|\bsku\b|sueltas|254179|257592/i)
  assert.doesNotMatch(INSTRUCCIONES_REGLAS_IA_5, /P\.UNIT|BONIF\.|IMP INT|\bPRECIO\b|SUBTOTAL/)
})

test('esquema _5: estricto para Structured Outputs; es el esquema actual más la justificación semántica', () => {
  assert.deepEqual(objetosNoEstrictos(ESQUEMA_REGLAS_IA_5), [])
  assert.equal(sha256(JSON.stringify(ESQUEMA_REGLAS_IA_5)), '0c8e159b38be25cb0e0c4be1d26f178c884c7650afefd9def4a1bd542285b688')
  assert.equal(sha256(JSON.stringify(ESQUEMA_REGLAS_IA)), '6ec6473aab8fb95fba7ec2ade3460cd8c26f1a9d60572d19f10740aef48d7662', 'el esquema de _2, _3 y _4 no cambia')
  const interpretacion = ESQUEMA_REGLAS_IA_5.properties.interpretacionesSemanticas.items
  assert.deepEqual(interpretacion.properties.contrastes.items.properties.resultado.enum, ['CONFIRMA', 'CONTRADICE', 'NO_DECIDE'])
  assert.deepEqual(interpretacion.properties.alternativasConsideradas.items.properties.estado.enum, ['DESCARTADA', 'ABIERTA'])
  // Sin los dos agregados, es exactamente el esquema que ejecuta el laboratorio.
  const reducido = structuredClone(ESQUEMA_REGLAS_IA_5)
  delete reducido.properties.interpretacionesSemanticas
  reducido.required = reducido.required.filter((clave) => clave !== 'interpretacionesSemanticas')
  const alternativa = reducido.properties.reglas.items.properties.alternativas.items
  delete alternativa.properties.interpretacionesIds
  alternativa.required = alternativa.required.filter((clave) => clave !== 'interpretacionesIds')
  assert.deepEqual(canonico(reducido), canonico(ESQUEMA_REGLAS_IA))
})

test('ejemplo _5: valida sólo con su esquema y el ejecutor lo calcula sin cambios', () => {
  assert.deepEqual(validarRespuestaReglasIa(EJEMPLO_SINTAXIS_REGLAS_IA_5, { versionInstrucciones: VERSION_INSTRUCCIONES_REGLAS_IA_5 }), { valida: true, errores: [] })
  assert.equal(validarRespuestaReglasIa(EJEMPLO_SINTAXIS_REGLAS_IA_5).valida, false, 'el esquema vigente (_4) no admite los campos nuevos')
  assert.equal(validarRespuestaReglasIa(EJEMPLO_SINTAXIS_REGLAS_IA, { versionInstrucciones: VERSION_INSTRUCCIONES_REGLAS_IA_5 }).valida, false, 'el _5 exige la justificación semántica')
  assert.ok(INSTRUCCIONES_REGLAS_IA_5.endsWith(JSON.stringify(EJEMPLO_SINTAXIS_REGLAS_IA_5)))
  // respuestaAConjunto no cambia: toma sólo lo ejecutable.
  const { conjunto, errores } = respuestaAConjunto(EJEMPLO_SINTAXIS_REGLAS_IA_5)
  assert.deepEqual(errores, [])
  assert.ok(conjunto.reglas.every(({ alternativas }) => alternativas.every((alternativa) => JSON.stringify(Object.keys(alternativa)) === JSON.stringify(['id', 'condicion', 'formula', 'supuestos']))))
  const evaluacion = evaluarEjemplo(EJEMPLO_SINTAXIS_REGLAS_IA_5)
  const valor = (numeroLinea, destino) => evaluacion.documentos[0].valores.find((item) => item.numeroLinea === numeroLinea && item.destino === destino)
  assert.deepEqual(['obtenido', 'interpretacion'].map((campo) => valor(1, 'netoLinea')[campo]), ['50000', 'PROPUESTA'], 'el supuesto de magnitud de HORAS y TARIFA queda declarado')
  assert.equal(valor(2, 'netoLinea').obtenido, '48000')
  // Sin hallazgos estructurales y con la justificación conservada en la evaluación.
  assert.ok(Object.values(evaluacion.semantica.diagnosticos).every((lista) => lista.length === 0), JSON.stringify(evaluacion.semantica.diagnosticos))
  assert.deepEqual(evaluacion.semantica.interpretaciones, EJEMPLO_SINTAXIS_REGLAS_IA_5.interpretacionesSemanticas)
  assert.deepEqual(evaluacion.semantica.vinculos.map(({ alternativa, interpretacionesIds }) => `${alternativa}:${interpretacionesIds.join('+')}`),
    ['DESCUENTO_PORCENTUAL:I_HORAS_TARIFA+I_DESCUENTO', 'SIN_DESCUENTO:I_SIN_DESCUENTO', 'CON_RECARGO:I_HORAS_TARIFA+I_RECARGO', 'SIN_RECARGO:I_HORAS_TARIFA+I_SIN_RECARGO'])
  assert.match(informeEvaluacionReglasIa(evaluacion), /## Justificación semántica \(instrucciones _5; diagnósticos, no criterios\)/)
  // Una respuesta de las versiones anteriores no tiene justificación semántica que verificar.
  assert.equal(evaluarEjemplo(EJEMPLO_SINTAXIS_REGLAS_IA, VERSION_INSTRUCCIONES_REGLAS_IA_4).semantica, null)
})

test('selección por versión: cada versión de instrucciones usa su esquema al consultar y al validar', async () => {
  const observado = entradaOrigenLincoln().observadoEnDocumento
  const config = { model: 'modelo', reasoningEffort: 'xhigh', maxOutputTokens: 60000 }
  for (const [version, instrucciones] of Object.entries(INSTRUCCIONES_REGLAS_IA_POR_VERSION)) {
    const solicitud = construirSolicitudReglasIa({ observado, config, versionInstrucciones: version })
    assert.equal(solicitud.instructions, instrucciones)
    assert.equal(solicitud.text.format.schema, ESQUEMA_REGLAS_IA_POR_VERSION[version])
    assert.equal(solicitud.text.format.strict, true)
    assert.equal(huellasSolicitudReglasIa(solicitud).instrucciones, version)
  }
  assert.equal(huellasSolicitudReglasIa(construirSolicitudReglasIa({ observado, config, versionInstrucciones: VERSION_INSTRUCCIONES_REGLAS_IA_5 })).esquemaSha256, sha256(JSON.stringify(ESQUEMA_REGLAS_IA_5)))
  assert.throws(() => construirSolicitudReglasIa({ observado, config, versionInstrucciones: 'OTRA' }), /desconocida/)
  assert.throws(() => validarRespuestaReglasIa({}, { versionInstrucciones: 'OTRA' }), /desconocida/)

  // El script de consulta, en seco, arma la solicitud del _5 con su esquema.
  const directorio = await mkdtemp(path.join(tmpdir(), 'ses-reglas-ia-5-'))
  try {
    const ejecucion = path.join(directorio, 'ejecucion.json')
    await writeFile(ejecucion, JSON.stringify({ ejecucionId: 'sintetica', documento: { id: 'doc' }, entrada: entradaOrigenLincoln(), respuestaOriginal: { json: respuestaOrigenLincoln() }, validacion: { valida: true } }))
    const salida = path.join(directorio, 'solicitud.json')
    const corrida = spawnSync(process.execPath, [path.join(SCRIPTS, 'consultarReglasIaLaboratorioIa.mjs'), '--origen-ejecucion', ejecucion, '--salida-solicitud', salida, '--sin-pdf', '--instrucciones', VERSION_INSTRUCCIONES_REGLAS_IA_5], { encoding: 'utf8', env: { ...process.env, OPENAI_API_KEY: '' } })
    assert.equal(corrida.status, 0, corrida.stderr)
    const escrita = JSON.parse(await readFile(salida, 'utf8'))
    assert.deepEqual([escrita.huellas.instrucciones, escrita.huellas.instruccionesSha256], [VERSION_INSTRUCCIONES_REGLAS_IA_5, sha256(INSTRUCCIONES_REGLAS_IA_5)])
    assert.deepEqual(escrita.solicitud.text.format.schema, ESQUEMA_REGLAS_IA_5)
  } finally {
    await rm(directorio, { recursive: true, force: true })
  }
})

test('diagnósticos semánticos: estructura de identificadores, referencias y relaciones, sin juzgar la economía', () => {
  const respuesta = structuredClone(EJEMPLO_SINTAXIS_REGLAS_IA_5)
  const interpretacion = (id) => respuesta.interpretacionesSemanticas.find((item) => item.id === id)
  const alternativa = (id) => respuesta.reglas.flatMap(({ alternativas }) => alternativas).find((item) => item.id === id)
  respuesta.interpretacionesSemanticas.push({ ...interpretacion('I_RECARGO') }, { ...interpretacion('I_SIN_RECARGO'), id: 'I_SOBRANTE' })
  alternativa('CON_RECARGO').interpretacionesIds.push('I_INEXISTENTE', 'I_RECARGO')
  alternativa('SIN_DESCUENTO').interpretacionesIds = []
  interpretacion('I_RECARGO').contrastes = [{ evidencia: 'Columna IMPORTE', resultado: 'CONTRADICE', explicacion: 'prueba' }]
  alternativa('DESCUENTO_PORCENTUAL').supuestos = alternativa('DESCUENTO_PORCENTUAL').supuestos.filter(({ corroborablePor }) => corroborablePor === 'CONTROL')
  interpretacion('I_SIN_RECARGO').generalizacionNoObservada = true
  const evaluacion = evaluarEjemplo(respuesta)
  assert.equal(evaluacion.contrato.valida, true, 'son defectos de coherencia, no del esquema')
  const lugar = ({ destino, alternativa: id }) => `${destino}.${id}`
  const { diagnosticos } = evaluacion.semantica
  assert.deepEqual(diagnosticos.idsDuplicados, ['I_RECARGO'])
  assert.deepEqual(diagnosticos.referenciasInexistentes.map((item) => `${lugar(item)}→${item.id}`), ['netoLinea.CON_RECARGO→I_INEXISTENTE'])
  assert.deepEqual(diagnosticos.referenciasRepetidas.map(lugar), ['netoLinea.CON_RECARGO'])
  assert.deepEqual(diagnosticos.lecturasSinInterpretacion.map((item) => `${lugar(item)}(${item.operandos})`), ['bonificacionLinea.SIN_DESCUENTO(dp)'])
  assert.deepEqual(diagnosticos.apoyadasEnContrastesContradictorios.map((item) => `${lugar(item)}→${item.id}`), ['netoLinea.CON_RECARGO→I_RECARGO', 'netoLinea.CON_RECARGO→I_RECARGO'])
  assert.deepEqual(diagnosticos.abiertasSinSupuestoDeMaestroUOperador.map((item) => `${lugar(item)}→${item.ids}`), ['bonificacionLinea.DESCUENTO_PORCENTUAL→I_DESCUENTO'])
  assert.deepEqual(diagnosticos.generalizacionesNoObservadas.map((item) => `${lugar(item)}→${item.id}`), ['netoLinea.SIN_RECARGO→I_SIN_RECARGO'])
  // I_SIN_DESCUENTO quedó sin uso al desvincular SIN_DESCUENTO.
  assert.deepEqual(diagnosticos.interpretacionesSinUso, ['I_SIN_DESCUENTO', 'I_SOBRANTE'])
  // Un operando DERIVADO (la bonificación en el neto) no exige vínculo: hereda los supuestos de su regla.
  assert.ok(!diagnosticos.lecturasSinInterpretacion.some(({ alternativa: id }) => ['CON_RECARGO', 'SIN_RECARGO'].includes(id)))
  // Son diagnósticos: los criterios de evaluación no cambian.
  assert.deepEqual(Object.keys(evaluacion.criterios), Object.keys(evaluarEjemplo(EJEMPLO_SINTAXIS_REGLAS_IA_5).criterios))
  assert.ok(Object.keys(evaluacion.criterios).every((nombre) => !/semantic|interpretacion(?!esNoRespaldadas)/i.test(nombre.replace('sinInterpretacionesNoRespaldadas', ''))))
})
