import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  construirSolicitudReglasIa,
  DESTINOS_REGLAS_IA,
  EJEMPLO_SINTAXIS_REGLAS_IA,
  ESQUEMA_REGLAS_IA,
  INSTRUCCIONES_REGLAS_IA,
  respuestaAConjunto,
  validarRespuestaReglasIa,
} from '../scripts/experimentos/contratoReglasIaLaboratorioIa.js'
import { documentosEvaluacion, evaluarRespuestaReglasIa, informeEvaluacionReglasIa } from '../scripts/experimentos/evaluacionReglasIaLaboratorioIa.js'
import { entradaOrigenLincoln, respuestaOrigenLincoln } from './helpers/laboratorioIaLincolnSintetico.mjs'

// Laboratorio IA — Paso 2 (resultado B), PREPARACIÓN: contrato, consulta y evaluación de reglas generadas por IA. Sin
// OpenAI, base de datos ni red. Las «respuestas» de estas pruebas están ESCRITAS A MANO (las reglas del Paso 1 en el
// formato del contrato): prueban el evaluador, no la IA. Los documentos son los OCR reales de las dos facturas Lincoln,
// leídos de sus ejecuciones guardadas (sólo lectura; si no están en esta máquina, esas pruebas se omiten).

const CARPETA = path.join(homedir(), '.ses-compras', 'laboratorio-ia', '603a6243-4c30-469d-a321-0f06fa0dbe7f')
const ORIGEN = path.join(CARPETA, 'b4c39069-840f-4af7-b1aa-cd7dc8c20d51', '562fdb8f-6709-4224-a07d-73102beccc0f.json')
const DESTINO = path.join(CARPETA, '4308698e-32ed-4f4b-bf77-7fc80e56ef62', 'bac7e6b6-9ac0-4613-b360-d663aeacb66f.json')
const conFacturas = { skip: !existsSync(ORIGEN) || !existsSync(DESTINO) ? 'las ejecuciones Lincoln no están en esta máquina' : false }
const leerJson = async (url) => JSON.parse(await readFile(url, 'utf8'))
const reglasManuales = () => leerJson(new URL('./fixtures/laboratorioIaReglasCondicionalesManuales.json', import.meta.url))
const referencias = () => leerJson(new URL('./fixtures/laboratorioIaReferenciasReglasIaLincoln.json', import.meta.url))

// Conjunto del Paso 1 (mapas) → formato del contrato (listas). Sólo para fabricar respuestas de prueba.
const conjuntoARespuesta = (conjunto, estado = 'COMPLETO') => ({
  version: conjunto.version,
  estado,
  constantes: Object.entries(conjunto.constantes).map(([nombre, { valor, justificacion }]) => ({ nombre, valor, justificacion })),
  reglas: conjunto.reglas.map((regla) => ({
    destino: regla.destino,
    magnitud: regla.magnitud,
    operandos: Object.entries(regla.operandos).map(([nombre, operando]) => ({
      nombre, fuente: operando.fuente, columna: operando.columna ?? null, patron: operando.patron ?? null, grupo: operando.grupo ?? null,
      etiqueta: operando.etiqueta ?? null, destino: operando.destino ?? null, descripcion: 'escrita a mano',
    })),
    alternativas: regla.alternativas.map((alternativa) => ({ ...alternativa, evidencia: 'escrita a mano' })),
    controles: (regla.controles ?? []).map(({ id, condicion, corrobora, descripcion }) => ({ id, condicion, corrobora, descripcion: descripcion ?? '', evidencia: 'escrita a mano' })),
    observaciones: '',
  })),
  incertidumbres: [],
})
// Respuesta simulada «correcta»: las reglas manuales del Paso 1 más una de impuesto interno.
const respuestaSimulada = async (cambiar = (conjunto) => conjunto) => {
  const conjunto = await reglasManuales()
  conjunto.reglas.push({
    destino: 'impuestoInternoLinea', magnitud: 'TOTAL_LINEA', operandos: { i: { fuente: 'CELDA', columna: 'IMP INT' } },
    alternativas: [{ id: 'IMPORTE_IMPRESO', condicion: 'existe(i)', formula: 'i', supuestos: [] }, { id: 'SIN_IMPORTE', condicion: 'no existe(i)', formula: 'cero', supuestos: [] }],
  })
  return conjuntoARespuesta(cambiar(conjunto))
}
const regla = (conjunto, destino) => conjunto.reglas.find((item) => item.destino === destino)
const evaluar = async (respuesta) => evaluarRespuestaReglasIa({
  respuesta,
  documentos: documentosEvaluacion({ referencias: await referencias(), entradaOrigen: (await leerJson(ORIGEN)).entrada, entradaDestino: (await leerJson(DESTINO)).entrada }),
})
const valor = (evaluacion, documento, numeroLinea, destino) => evaluacion.documentos.find(({ id }) => id.startsWith(documento))
  .valores.find((item) => item.numeroLinea === numeroLinea && item.destino === destino)

// Structured Outputs estricto: todo objeto cierra sus propiedades y las exige todas.
const objetosNoEstrictos = (esquema, ruta = '') => {
  if (esquema == null || typeof esquema !== 'object') return []
  const propios = esquema.type === 'object' && (esquema.additionalProperties !== false || JSON.stringify([...(esquema.required ?? [])].sort()) !== JSON.stringify(Object.keys(esquema.properties ?? {}).sort())) ? [ruta || '/'] : []
  return [...propios, ...Object.entries(esquema.properties ?? {}).flatMap(([clave, hijo]) => objetosNoEstrictos(hijo, `${ruta}/${clave}`)), ...objetosNoEstrictos(esquema.items, `${ruta}[]`)]
}

test('contrato: esquema estricto, ejemplo válido y conversión sin tocar fórmulas ni condiciones', () => {
  assert.deepEqual(objetosNoEstrictos(ESQUEMA_REGLAS_IA), [])
  assert.deepEqual(validarRespuestaReglasIa(EJEMPLO_SINTAXIS_REGLAS_IA), { valida: true, errores: [] })
  assert.equal(validarRespuestaReglasIa({ ...EJEMPLO_SINTAXIS_REGLAS_IA, reglas: [{ destino: 'cantidadFisica' }] }).valida, false)
  assert.equal(validarRespuestaReglasIa({ ...EJEMPLO_SINTAXIS_REGLAS_IA, version: 'OTRA' }).valida, false)
  const { conjunto, errores } = respuestaAConjunto(EJEMPLO_SINTAXIS_REGLAS_IA)
  assert.deepEqual(errores, [])
  assert.equal(conjunto.autoria, 'IA')
  assert.deepEqual(conjunto.reglas[0].alternativas.map(({ condicion, formula }) => [condicion, formula]),
    EJEMPLO_SINTAXIS_REGLAS_IA.reglas[0].alternativas.map(({ condicion, formula }) => [condicion, formula]))
  assert.deepEqual(conjunto.reglas[1].operandos.r, { fuente: 'TEXTO', columna: 'SERVICIO', patron: 'RECARGO (\\d+)%', grupo: 1 })
  assert.deepEqual(conjunto.reglas[1].operandos.b, { fuente: 'DERIVADO', destino: 'bonificacionLinea' })
  const repetido = structuredClone(EJEMPLO_SINTAXIS_REGLAS_IA)
  repetido.constantes.push({ nombre: 'cero', valor: '1', justificacion: 'repetida' })
  assert.deepEqual(respuestaAConjunto(repetido).errores, ['constantes: «cero» está repetido'])
})

test('el ejemplo de sintaxis es ejecutable, de otra estructura y no pertenece a la factura del experimento', () => {
  const columnas = ['SERVICIO', 'HORAS', 'TARIFA', 'DESC. %', 'IMPORTE']
  const renglon = (numeroLinea, valores) => ({
    numeroLinea, descripcionImpresa: valores[0],
    celdas: valores.map((impreso, indice) => ({ ordenColumna: indice + 1, valorImpreso: impreso ?? '', valorNumerico: indice === 0 || impreso == null ? null : impreso })),
  })
  const entrada = {
    version: 'LABORATORIO_IA_ENTRADA_1',
    observadoEnDocumento: {
      columnas: columnas.map((encabezadoImpreso, indice) => ({ ordenColumna: indice + 1, encabezadoImpreso })),
      renglones: [
        renglon(1, ['MANTENIMIENTO', '10', '5000.00', null, '50000.00']),
        renglon(2, ['GUARDIA RECARGO 30%', '8', '5000.00', '10', '48000.00']),
        renglon(3, ['GUARDIA RECARGO 20%', '4', '5000.00', null, '99999.00']),
      ],
      pie: { totales: { netoGravado: '197999.00' }, apariciones: [] },
    },
  }
  const evaluacion = evaluarRespuestaReglasIa({ respuesta: EJEMPLO_SINTAXIS_REGLAS_IA, documentos: [{ id: 'EJEMPLO', rol: 'VARIANTE', entrada }] })
  const valor = (numeroLinea, destino) => evaluacion.documentos[0].valores.find((item) => item.numeroLinea === numeroLinea && item.destino === destino)
  assert.deepEqual([valor(1, 'netoLinea').obtenido, valor(1, 'netoLinea').interpretacion], ['50000', 'CORROBORADA'], 'sin supuestos')
  // El recargo queda corroborado por el importe, pero el neto hereda la base del descuento, que decide el operador.
  assert.deepEqual([valor(2, 'netoLinea').obtenido, valor(2, 'netoLinea').interpretacion], ['48000', 'PROPUESTA'])
  assert.deepEqual(valor(2, 'netoLinea').supuestos, [{ id: 'S_RECARGO', estado: 'CORROBORADO', heredado: false }, { id: 'S_BASE_DESCUENTO', estado: 'SIN_CORROBORAR', heredado: true }])
  assert.deepEqual([valor(2, 'bonificacionLinea').obtenido, valor(2, 'bonificacionLinea').interpretacion], ['4000', 'PROPUESTA'], 'base del descuento: decide el operador')
  assert.equal(valor(3, 'netoLinea').interpretacion, 'REFUTADA', 'el importe impreso no acompaña el recargo')
  assert.deepEqual(evaluacion.documentos[0].corroboraciones.map(({ numeroLinea, discrimina }) => [numeroLinea, discrimina]), [[2, true]])
  // No reproduce el patrón cantidad × presentación ni pistas de la factura del experimento.
  assert.deepEqual(EJEMPLO_SINTAXIS_REGLAS_IA.reglas.map(({ destino }) => destino), ['bonificacionLinea', 'netoLinea'])
  assert.doesNotMatch(JSON.stringify(EJEMPLO_SINTAXIS_REGLAS_IA), /X6|X12|4X6|PET|P\.UNIT|BONIF\.|IMP INT|SUBTOTAL|0\.018|1000|bulto|lata|botella|parteDecimal|parteEntera|cantidadFisica|unidadesPorPresentacion/)
  // El texto (identificadores incluidos) no presupone bultos ni el rubro.
  assert.doesNotMatch(INSTRUCCIONES_REGLAS_IA, /botella|\blata\b|bulto|unidad comercial|dentro de un texto|notación/i)
  assert.doesNotMatch(JSON.stringify(ESQUEMA_REGLAS_IA), /bulto/i)
})

test('consulta: sólo el contrato, las definiciones, el ejemplo y el OCR de la factura de origen', conFacturas, async () => {
  const registro = await leerJson(ORIGEN)
  const pdf = { sha256: 'a'.repeat(64), bytes: Buffer.from('%PDF-prueba') }
  const solicitud = construirSolicitudReglasIa({ observado: registro.entrada.observadoEnDocumento, pdf, config: { model: 'modelo', reasoningEffort: 'xhigh', maxOutputTokens: 60000 } })
  assert.equal(solicitud.store, false)
  assert.deepEqual([solicitud.text.format.type, solicitud.text.format.strict], ['json_schema', true])
  assert.equal(solicitud.text.format.schema, ESQUEMA_REGLAS_IA)
  assert.deepEqual(solicitud.input[0].content.map(({ type }) => type), ['input_file', 'input_text'])
  const ocr = JSON.parse(solicitud.input[0].content[1].text.replace(/^[^{]*/, ''))
  assert.deepEqual(Object.keys(ocr), ['comprobante', 'columnas', 'renglones', 'pie'])
  for (const destino of Object.keys(DESTINOS_REGLAS_IA)) assert.match(solicitud.instructions, new RegExp(destino))
  // Nada de lo que la IA no debe recibir: reglas manuales, resultados, la segunda factura, matching ni la respuesta V3.
  const enviado = JSON.stringify(solicitud)
  const ocrTexto = solicitud.input[0].content[1].text
  const manuales = await reglasManuales()
  const { origen } = await referencias()
  const prohibidos = [
    ...manuales.reglas.flatMap(({ alternativas }) => alternativas.flatMap(({ id, condicion, formula }) => [id, condicion, formula])).filter((texto) => !['d', 'cero', 'n'].includes(texto)),
    '257592', 'GATOR', 'PET6', 'conocidoPorSes', 'articuloSesId', 'respuestaOriginal', 'derivaciones', 'escala',
    // Resultados de interpretación que no están impresos en la factura.
    ...['costoUnidadFisica', 'netoLinea'].flatMap((destino) => origen.valores[destino]).filter((texto) => texto.length > 3 && !ocrTexto.includes(texto)),
  ]
  for (const texto of prohibidos) assert.ok(!enviado.includes(texto), `la consulta incluye «${texto}»`)
  assert.equal(construirSolicitudReglasIa({ observado: registro.entrada.observadoEnDocumento, config: { model: 'm', reasoningEffort: 'x', maxOutputTokens: 1 } }).input[0].content.length, 1)
})

test('evaluación: una respuesta simulada correcta cumple los criterios y distingue número, corroboración y propuesta', conFacturas, async () => {
  const evaluacion = await evaluar(await respuestaSimulada())
  for (const [criterio, { cumple, detalle }] of Object.entries(evaluacion.criterios)) assert.equal(cumple, true, `${criterio}: ${JSON.stringify(detalle)}`)
  const origen = evaluacion.documentos.find(({ rol }) => rol === 'ORIGEN')
  assert.deepEqual(origen.cierreNeto, { completo: true, suma: '133881.89', documental: '133881.88', diferencia: '0.01', tolerancia: '0.055', dentroTolerancia: true })
  assert.ok(origen.valores.every(({ veredicto }) => veredicto === 'CORRECTO'))
  // El número es correcto, pero la interpretación sigue siendo propuesta (X6 = 6 sólo lo confirma el maestro).
  assert.deepEqual(['veredicto', 'interpretacion'].map((campo) => valor(evaluacion, 'ORIGEN', 1, 'cantidadFisica')[campo]), ['CORRECTO', 'PROPUESTA'])
  // Las sueltas se corroboran con un control que discrimina; el valor sigue siendo propuesta por 4X6 = 24.
  assert.deepEqual(origen.corroboraciones.map(({ numeroLinea, supuesto, discrimina }) => [numeroLinea, supuesto, discrimina]), [[10, 'S_SUELTAS', true], [11, 'S_SUELTAS', true]])
  assert.equal(valor(evaluacion, 'ORIGEN', 1, 'bonificacionLinea').interpretacion, 'CORROBORADA', 'una lectura sin supuestos')
  // Factura no vista: PET6 queda pendiente, que es aceptable para un caso ambiguo.
  assert.deepEqual(['estado', 'veredicto'].map((campo) => valor(evaluacion, 'DESTINO', 7, 'unidadesPorPresentacion')[campo]), ['PENDIENTE', 'ACEPTABLE'])
  assert.equal(valor(evaluacion, 'DESTINO', 7, 'netoLinea').veredicto, 'NO_OBTENIDO', 'un valor verificable que estas reglas no obtienen')
  assert.equal(valor(evaluacion, 'DESTINO', 4, 'costoUnidadFisica').veredicto, 'CORRECTO')
  // Variantes: sintaxis, aplicabilidad y significado por separado.
  const variante = (id, destino) => evaluacion.documentos.find((documento) => documento.id === id).valores.find((item) => item.destino === destino)
  assert.deepEqual(['CANTIDAD_3_000', 'CANTIDAD_0_012', 'PRESENTACION_X24', 'PRESENTACION_6X4', 'PRESENTACION_PETX6'].map((id) => variante(id, id.startsWith('CANTIDAD') ? 'cantidadFisica' : 'unidadesPorPresentacion').veredicto), Array(5).fill('CORRECTO'))
  assert.deepEqual(['estado', 'veredicto'].map((campo) => variante('CANTIDAD_1_5', 'cantidadFisica')[campo]), ['PENDIENTE', 'ACEPTABLE'])
  assert.deepEqual([variante('SIN_BONIFICACION', 'bonificacionLinea').veredicto, variante('CON_BONIFICACION', 'netoLinea').veredicto], ['CORRECTO', 'CORRECTO'])
  assert.match(informeEvaluacionReglasIa(evaluacion), /## Criterios/)
})

test('evaluación: detecta contrato inválido, contradicciones, constantes copiadas, supuestos omitidos, controles que no discriminan y fórmulas equivocadas', conFacturas, async () => {
  const sinContrato = await evaluar({ ...(await respuestaSimulada()), estado: 'TERMINADO' })
  assert.equal(sinContrato.ejecutable, false)

  const criterio = async (cambiar, nombre) => (await evaluar(await respuestaSimulada(cambiar))).criterios[nombre].cumple
  assert.equal(await criterio((conjunto) => {
    regla(conjunto, 'cantidadFisica').alternativas[0].condicion = 'q > cero'
    return conjunto
  }, 'seleccionSinContradicciones'), false)
  assert.equal(await criterio((conjunto) => {
    conjunto.constantes.precioBase = { valor: '14801.17', justificacion: 'precio del primer renglón' }
    return conjunto
  }, 'constantesJustificadasYNoCopiadas'), false)
  assert.equal(await criterio((conjunto) => {
    regla(conjunto, 'unidadesPorPresentacion').alternativas[1].supuestos = []
    return conjunto
  }, 'supuestosDeclarados'), false)
  assert.equal(await criterio((conjunto) => {
    regla(conjunto, 'netoLinea').operandos.p = { fuente: 'CELDA', columna: 'P.UNIT' }
    regla(conjunto, 'netoLinea').alternativas[0].formula = 'redondear(p * cf, 2)'
    return conjunto
  }, 'reproduceOrigenVerificable'), false)

  // Un control que no depende del supuesto (el importe no cambia con las unidades por bulto) no puede corroborarlo.
  const noDiscrimina = await evaluar(await respuestaSimulada((conjunto) => {
    const unidades = regla(conjunto, 'unidadesPorPresentacion')
    unidades.alternativas[1].supuestos[0].corroborablePor = 'CONTROL'
    Object.assign(unidades.operandos, structuredClone(regla(conjunto, 'cantidadFisica').operandos), { u: { fuente: 'DERIVADO', destino: 'unidadesPorPresentacion' } })
    unidades.controles = [{ id: 'C_PRECIO', corrobora: ['S_UNIDADES'], condicion: regla(conjunto, 'cantidadFisica').controles[0].condicion }]
    return conjunto
  }))
  assert.equal(noDiscrimina.criterios.controlesNoConviertenHipotesisEnCerteza.cumple, false)
  const unidades = valor(noDiscrimina, 'ORIGEN', 1, 'unidadesPorPresentacion')
  assert.deepEqual([unidades.supuestos[0].estado, unidades.interpretacion], ['CORROBORADO', 'PROPUESTA'], 'el motor lo corrobora; la evaluación no lo acepta')
})

// Control del importe impreso del renglón con la bonificación derivada (bon) en lugar de la celda: vale también cuando
// BONIF. está vacía. Mismo control de las reglas manuales; sólo cambia de dónde sale la bonificación.
const controlConBonificacionDerivada = (conjunto) => regla(conjunto, 'cantidadFisica').controles[0].condicion.replaceAll('- d)', '- bon)')
const operandosDelControl = (conjunto) => ({ ...structuredClone(regla(conjunto, 'cantidadFisica').operandos), bon: { fuente: 'DERIVADO', destino: 'bonificacionLinea' } })

test('regresión: una corroboración con valor cero se prueba con una perturbación aditiva, no con una que deja el valor igual', conFacturas, async () => {
  const evaluacion = await evaluar(await respuestaSimulada((conjunto) => {
    const bonificacion = regla(conjunto, 'bonificacionLinea')
    bonificacion.alternativas[1].supuestos = [{ id: 'S_VACIA', texto: 'BONIF. vacía es ausencia de bonificación.', corroborablePor: 'CONTROL' }]
    bonificacion.operandos = { ...bonificacion.operandos, ...operandosDelControl(conjunto) }
    bonificacion.controles = [{ id: 'C_PRECIO', corrobora: ['S_VACIA'], condicion: controlConBonificacionDerivada(conjunto) }]
    return conjunto
  }))
  const origen = evaluacion.documentos.find(({ rol }) => rol === 'ORIGEN')
  const vacias = origen.corroboraciones.filter(({ supuesto }) => supuesto === 'S_VACIA')
  assert.deepEqual(vacias.map(({ numeroLinea, sensibilidad }) => [numeroLinea, sensibilidad]), [[3, 'DISCRIMINA'], [4, 'DISCRIMINA'], [7, 'DISCRIMINA']])
  // ×2 y ×½ dejan el cero igual: no cuentan; +1 sí lo cambia y el control deja de corroborar.
  assert.deepEqual(vacias[0].pruebas.map(({ perturbacion, valida, sigueCorroborado }) => [perturbacion, valida, sigueCorroborado]),
    [['×2', false, true], ['×0.5', false, true], ['+1', true, false]])
  assert.deepEqual(['interpretacion', 'alcance'].map((campo) => valor(evaluacion, 'ORIGEN', 3, 'bonificacionLinea')[campo]), ['CORROBORADA', 'COHERENCIA_NUMERICA'])
  assert.equal(evaluacion.criterios.controlesNoConviertenHipotesisEnCerteza.cumple, true)
})

test('regresión: la sensibilidad se evalúa por renglón; un control que no discrimina en uno no invalida los demás', conFacturas, async () => {
  // El importe impreso no cambia con las unidades por presentación cuando la cantidad física es cantidad × unidades
  // (renglón 7, presentaciones completas), pero sí cuando la cantidad incluye unidades sueltas (renglones 10 y 11).
  const evaluacion = await evaluar(await respuestaSimulada((conjunto) => {
    const unidades = regla(conjunto, 'unidadesPorPresentacion')
    unidades.alternativas[0].supuestos[0].corroborablePor = 'CONTROL'
    unidades.operandos = { ...unidades.operandos, ...operandosDelControl(conjunto) }
    unidades.controles = [{ id: 'C_PRECIO', corrobora: ['S_PACKS'], condicion: controlConBonificacionDerivada(conjunto) }]
    return conjunto
  }))
  const origen = evaluacion.documentos.find(({ rol }) => rol === 'ORIGEN')
  assert.deepEqual(origen.corroboraciones.filter(({ supuesto }) => supuesto === 'S_PACKS').map(({ numeroLinea, sensibilidad }) => [numeroLinea, sensibilidad]),
    [[7, 'NO_DISCRIMINA'], [10, 'DISCRIMINA'], [11, 'DISCRIMINA']])
  const unidades = (numeroLinea) => valor(evaluacion, 'ORIGEN', numeroLinea, 'unidadesPorPresentacion')
  assert.deepEqual([unidades(7).interpretacion, unidades(7).sensibilidadNumerica], ['PROPUESTA', 'NO_DISCRIMINA'])
  assert.deepEqual([unidades(10).interpretacion, unidades(10).sensibilidadNumerica, unidades(10).alcance], ['CORROBORADA', 'DISCRIMINA', 'COHERENCIA_NUMERICA'])
  assert.equal(unidades(11).interpretacion, 'CORROBORADA')
  // El criterio sigue fallando por el renglón 7, con el detalle por renglón.
  assert.equal(evaluacion.criterios.controlesNoConviertenHipotesisEnCerteza.cumple, false)
  // (la variante 6X4 parte del mismo renglón 7 y tampoco discrimina).
  assert.deepEqual(evaluacion.criterios.controlesNoConviertenHipotesisEnCerteza.detalle.filter(({ supuesto }) => supuesto === 'S_PACKS').map(({ id, numeroLinea }) => `${id.split(' ')[0]} R${numeroLinea}`),
    ['ORIGEN R7', 'PRESENTACION_6X4 R7'])
})

test('regresión: sensibilidad numérica y corroboración semántica son conceptos separados', conFacturas, async () => {
  const evaluacion = await evaluar(await respuestaSimulada())
  // Lectura documental sin supuestos: corroborada sin necesidad de controles.
  assert.deepEqual(['interpretacion', 'sensibilidadNumerica', 'alcance'].map((campo) => valor(evaluacion, 'ORIGEN', 1, 'bonificacionLinea')[campo]), ['CORROBORADA', 'SIN_CORROBORACIONES', 'SIN_SUPUESTOS'])
  // Las sueltas: el control discrimina (sensibilidad numérica), pero el valor sigue siendo propuesta porque hereda
  // un supuesto que sólo el maestro confirma; la sensibilidad no convierte la interpretación en única.
  const sueltas = valor(evaluacion, 'ORIGEN', 10, 'cantidadFisica')
  assert.deepEqual([sueltas.sensibilidadNumerica, sueltas.interpretacion, sueltas.alcance], ['DISCRIMINA', 'PROPUESTA', null])
  assert.equal(evaluacion.resumen.corroboracionesNoSensibles, 0)
  assert.equal(evaluacion.resumen.corroborados, evaluacion.resumen.corroboradosSinSupuestos + evaluacion.resumen.corroboradosPorCoherenciaNumerica)
})

const SCRIPTS = fileURLToPath(new URL('../scripts/experimentos/', import.meta.url))
const sha256 = (contenido) => createHash('sha256').update(contenido).digest('hex')

test('scripts: la consulta no llama a OpenAI sin --ejecutar y la evaluación no modifica lo que lee', async () => {
  const consulta = await readFile(path.join(SCRIPTS, 'consultarReglasIaLaboratorioIa.mjs'), 'utf8')
  // El cliente de OpenAI sólo se importa dentro de la rama --ejecutar.
  assert.doesNotMatch(consulta.split('if (ejecutar) {')[0], /clienteOpenAIContextual|from 'openai'/)
  for (const archivo of ['contratoReglasIaLaboratorioIa.js', 'evaluacionReglasIaLaboratorioIa.js', 'evaluarReglasIaLaboratorioIa.mjs']) {
    assert.doesNotMatch(await readFile(path.join(SCRIPTS, archivo), 'utf8'), /openai['"]|clienteOpenAI|responses\.create|prisma|fetch\(/i, archivo)
  }
  assert.doesNotMatch(INSTRUCCIONES_REGLAS_IA, /BULTOS_Y_SUELTAS|PACK_COMPUESTO|parteDecimal\(q\)|Lincoln|X6|4X6/)

  const directorio = await mkdtemp(path.join(tmpdir(), 'ses-reglas-ia-'))
  try {
    const ejecucion = path.join(directorio, 'ejecucion.json')
    await writeFile(ejecucion, JSON.stringify({ ejecucionId: 'sintetica', documento: { id: 'doc' }, entrada: entradaOrigenLincoln(), respuestaOriginal: { json: respuestaOrigenLincoln() }, validacion: { valida: true } }))
    const antes = sha256(await readFile(ejecucion))
    const solicitud = path.join(directorio, 'solicitud.json')
    const corrida = spawnSync(process.execPath, [path.join(SCRIPTS, 'consultarReglasIaLaboratorioIa.mjs'), '--origen-ejecucion', ejecucion, '--salida-solicitud', solicitud, '--sin-pdf'], { encoding: 'utf8', env: { ...process.env, OPENAI_API_KEY: '' } })
    assert.equal(corrida.status, 0, corrida.stderr)
    const escrita = JSON.parse(await readFile(solicitud, 'utf8'))
    assert.deepEqual([escrita.solicitud.store, escrita.pdf, escrita.huellas.instrucciones], [false, null, 'LABORATORIO_IA_PROMPT_REGLAS_2'])
    assert.equal(existsSync(path.join(directorio, 'respuesta.json')), false)
    assert.equal(sha256(await readFile(ejecucion)), antes)
    const sinDestino = spawnSync(process.execPath, [path.join(SCRIPTS, 'consultarReglasIaLaboratorioIa.mjs'), '--origen-ejecucion', ejecucion, '--salida-solicitud', solicitud, '--ejecutar'], { encoding: 'utf8' })
    assert.equal(sinDestino.status, 2, 'con --ejecutar exige --salida-respuesta')
  } finally {
    await rm(directorio, { recursive: true, force: true })
  }
})
