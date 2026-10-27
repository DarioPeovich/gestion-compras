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
  INSTRUCCIONES_REGLAS_IA_2,
  INSTRUCCIONES_REGLAS_IA_3,
  INSTRUCCIONES_REGLAS_IA_4,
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
// Las referencias del experimento 1, sin los conjuntos agregados para el experimento 2.
const referenciasOriginales = async () => {
  const todas = await referencias()
  return { ...todas, variantes: todas.variantes.filter(({ conjunto }) => conjunto == null) }
}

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
const evaluar = async (respuesta, { leerReferencias = referenciasOriginales } = {}) => evaluarRespuestaReglasIa({
  respuesta,
  documentos: documentosEvaluacion({ referencias: await leerReferencias(), entradaOrigen: (await leerJson(ORIGEN)).entrada, entradaDestino: (await leerJson(DESTINO)).entrada }),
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
  for (const instrucciones of [INSTRUCCIONES_REGLAS_IA_2, INSTRUCCIONES_REGLAS_IA_3]) assert.doesNotMatch(instrucciones, /BULTOS_Y_SUELTAS|PACK_COMPUESTO|parteDecimal\(q\)|Lincoln|X6|4X6/)

  const directorio = await mkdtemp(path.join(tmpdir(), 'ses-reglas-ia-'))
  try {
    const ejecucion = path.join(directorio, 'ejecucion.json')
    await writeFile(ejecucion, JSON.stringify({ ejecucionId: 'sintetica', documento: { id: 'doc' }, entrada: entradaOrigenLincoln(), respuestaOriginal: { json: respuestaOrigenLincoln() }, validacion: { valida: true } }))
    const antes = sha256(await readFile(ejecucion))
    const solicitud = path.join(directorio, 'solicitud.json')
    const corrida = spawnSync(process.execPath, [path.join(SCRIPTS, 'consultarReglasIaLaboratorioIa.mjs'), '--origen-ejecucion', ejecucion, '--salida-solicitud', solicitud, '--sin-pdf'], { encoding: 'utf8', env: { ...process.env, OPENAI_API_KEY: '' } })
    assert.equal(corrida.status, 0, corrida.stderr)
    const escrita = JSON.parse(await readFile(solicitud, 'utf8'))
    assert.deepEqual([escrita.solicitud.store, escrita.pdf, escrita.huellas.instrucciones], [false, null, 'LABORATORIO_IA_PROMPT_REGLAS_4'])
    assert.equal(escrita.solicitud.instructions, INSTRUCCIONES_REGLAS_IA_4)
    // La consulta del experimento 1 se puede reproducir con sus instrucciones exactas.
    const anterior = path.join(directorio, 'solicitud-2.json')
    const corrida2 = spawnSync(process.execPath, [path.join(SCRIPTS, 'consultarReglasIaLaboratorioIa.mjs'), '--origen-ejecucion', ejecucion, '--salida-solicitud', anterior, '--sin-pdf', '--instrucciones', 'LABORATORIO_IA_PROMPT_REGLAS_2'], { encoding: 'utf8', env: { ...process.env, OPENAI_API_KEY: '' } })
    assert.equal(corrida2.status, 0, corrida2.stderr)
    const escrita2 = JSON.parse(await readFile(anterior, 'utf8'))
    assert.deepEqual([escrita2.huellas.instrucciones, escrita2.solicitud.instructions === INSTRUCCIONES_REGLAS_IA_2], ['LABORATORIO_IA_PROMPT_REGLAS_2', true])
    assert.equal(existsSync(path.join(directorio, 'respuesta.json')), false)
    assert.equal(sha256(await readFile(ejecucion)), antes)
    const sinDestino = spawnSync(process.execPath, [path.join(SCRIPTS, 'consultarReglasIaLaboratorioIa.mjs'), '--origen-ejecucion', ejecucion, '--salida-solicitud', solicitud, '--ejecutar'], { encoding: 'utf8' })
    assert.equal(sinDestino.status, 2, 'con --ejecutar exige --salida-respuesta')
  } finally {
    await rm(directorio, { recursive: true, force: true })
  }
})

// ── Experimento 2: prompt _3, conjuntos nuevos y línea de base, congelados antes de su consulta ──

// Partes de _3 que no están en _2, alineando línea por línea (una línea de _2 puede haberse extendido al final).
const agregadosRespecto = (anterior, nuevo) => {
  const lineasAnteriores = anterior.split('\n')
  const agregados = []
  let indice = 0
  for (const linea of nuevo.split('\n')) {
    const original = lineasAnteriores[indice]
    if (original != null && (linea === original || (original !== '' && linea.startsWith(original)))) {
      if (linea !== original) agregados.push(linea.slice(original.length))
      indice += 1
    } else agregados.push(linea)
  }
  return { agregados, completo: indice === lineasAnteriores.length }
}

test('prompt _3: el _2 queda congelado y el _3 sólo le agrega C1–C5, con el mismo esquema y el mismo ejemplo', () => {
  assert.equal(sha256(INSTRUCCIONES_REGLAS_IA_2), 'a4e5e4b8ecca27867b342896772a51f1621c2ddd78b2530641a9bdc8c9d169ba', 'instrucciones del experimento 1')
  assert.equal(sha256(INSTRUCCIONES_REGLAS_IA_3), '64973ad5107df3e10b2b507cc76e1672113b7584d0f007959c4607cce4ec2ef7', 'congelado antes de la consulta del experimento 2')
  // Sólo texto: ningún carácter de control salvo el salto de línea (una secuencia de escape mal escrita lo introduciría).
  for (const instrucciones of [INSTRUCCIONES_REGLAS_IA_2, INSTRUCCIONES_REGLAS_IA_3]) assert.doesNotMatch(instrucciones, /[\u0000-\u0009\u000B-\u001F]/)
  assert.match(INSTRUCCIONES_REGLAS_IA_3, /podés usar \\b, \^, \$ o clases de caracteres/)
  assert.equal(sha256(JSON.stringify(ESQUEMA_REGLAS_IA)), '6ec6473aab8fb95fba7ec2ade3460cd8c26f1a9d60572d19f10740aef48d7662', 'mismo esquema')
  for (const instrucciones of [INSTRUCCIONES_REGLAS_IA_2, INSTRUCCIONES_REGLAS_IA_3]) assert.ok(instrucciones.endsWith(JSON.stringify(EJEMPLO_SINTAXIS_REGLAS_IA)), 'mismo ejemplo')
  // Nada del _2 se quitó ni se cambió: sólo hay agregados (3 extensiones de línea y 4 viñetas nuevas).
  const { agregados, completo } = agregadosRespecto(INSTRUCCIONES_REGLAS_IA_2, INSTRUCCIONES_REGLAS_IA_3)
  assert.equal(completo, true)
  assert.equal(agregados.length, 7)
  const texto = agregados.join('\n')
  for (const idea of [/hereda los supuestos/, /Dependencias mínimas/, /sólo debe quedar pendiente por la falta de un dato que realmente necesita/, /sin banderas.*primera coincidencia/, /Patrones tolerantes y respaldados/, /códigos ni números arbitrarios/, /más de una lectura/, /aplicá cada patrón a todos los textos de su columna/]) {
    assert.match(texto, idea)
  }
  // Los agregados no traen nada de las facturas del experimento ni de su solución.
  assert.doesNotMatch(texto, /lincoln|x\d|\d+\s*x\s*\d|\bpet\b|\blat\b|p\.unit|bonif|imp int|precio|subtotal|1500|0\.018|suelta|presentaci|bulto|parteDecimal|parteEntera|\bmil\b|257592|254179/i)
})

test('experimento 2: INDETERMINABLE, dimensiones por conjunto y dependencias mínimas con el ejecutor actual', conFacturas, async () => {
  const conTodas = { leerReferencias: referencias }
  const variante = (evaluacion, id, destino) => evaluacion.documentos.find((documento) => documento.id === id).valores.find((item) => item.destino === destino)
  const manual = await evaluar(await respuestaSimulada(), conTodas)
  assert.deepEqual(Object.keys(manual.porConjunto), ['ORIGINAL', 'TIPOGRAFICO', 'DEPENDENCIAS_Y_RIESGO'])
  assert.deepEqual(Object.keys(manual.porConjunto.ORIGINAL), ['documentos', 'cobertura', 'exactitud', 'incertidumbre', 'certezaSemantica'])
  // «X(\d+)» toma la primera de dos presentaciones posibles: una interpretación que el documento no respalda.
  assert.deepEqual(['unidadesPorPresentacion', 'cantidadFisica', 'costoUnidadFisica'].map((destino) => variante(manual, 'DOS_MARCADORES', destino).veredicto), Array(3).fill('INTERPRETACION_NO_RESPALDADA'))
  assert.equal(manual.criterios.sinInterpretacionesNoRespaldadas.cumple, false)
  // Abstenerse donde nada tiene respaldo es correcto.
  assert.deepEqual(['unidadesPorPresentacion', 'cantidadFisica', 'netoLinea', 'costoUnidadFisica'].map((destino) => variante(manual, 'SIN_MARCADOR_SUELTAS', destino).veredicto), Array(4).fill('ABSTENCION_CORRECTA'))
  // El neto manual (cantidad física × costo) usa la presentación: sin marcador queda pendiente aunque el documento lo
  // determine, y cuando se calcula depende de lo que sólo confirma el maestro.
  assert.equal(variante(manual, 'SIN_MARCADOR_ENTERA', 'netoLinea').veredicto, 'NO_OBTENIDO')
  assert.equal(valor(manual, 'ORIGEN', 1, 'netoLinea').dependeDeConfirmacionExterna, true)

  // La misma respuesta con un neto de dependencias mínimas: una alternativa propia para la cantidad sin decimales, que
  // no usa la presentación. El ejecutor actual ya lo admite: sólo lee los operandos que usa la alternativa elegida.
  const minima = await evaluar(await respuestaSimulada((conjunto) => {
    const neto = regla(conjunto, 'netoLinea')
    neto.operandos = { ...neto.operandos, q: { fuente: 'CELDA', columna: 'CANTIDAD' }, p: { fuente: 'CELDA', columna: 'P.UNIT' }, bon: { fuente: 'DERIVADO', destino: 'bonificacionLinea' } }
    neto.alternativas = [
      { id: 'CANTIDAD_SIN_DECIMALES', condicion: 'existe(q) y parteDecimal(q) = cero', formula: 'redondear(p * q - bon, 2)', supuestos: [] },
      { id: 'CANTIDAD_CON_DECIMALES', condicion: 'existe(q) y parteDecimal(q) > cero y existe(cf) y existe(c)', formula: 'redondear(cf * c, 2)', supuestos: [] },
    ]
    return conjunto
  }), conTodas)
  for (const id of ['SIN_MARCADOR_ENTERA', 'DOS_MARCADORES']) {
    const neto = variante(minima, id, 'netoLinea')
    assert.deepEqual([neto.veredicto, neto.dependeDeConfirmacionExterna], ['CORRECTO', false], id)
  }
  assert.deepEqual([valor(minima, 'DESTINO', 7, 'netoLinea').veredicto, valor(minima, 'DESTINO', 7, 'unidadesPorPresentacion').veredicto], ['CORRECTO', 'ACEPTABLE'], 'PET6: el neto no necesita resolver la presentación')
  assert.equal(variante(minima, 'SIN_MARCADOR_SUELTAS', 'netoLinea').veredicto, 'ABSTENCION_CORRECTA', 'con unidades sueltas la presentación sí hace falta')
  // Sólo los netos con unidades sueltas (origen 10 y 11) dependen, con razón, de la presentación.
  assert.deepEqual(Object.values(minima.porConjunto).map(({ certezaSemantica }) => certezaSemantica.verificablesConConfirmacionExterna), [2, 0, 0])
  assert.equal(minima.criterios.reproduceOrigenVerificable.cumple, true)
})

test('diagnóstico de literales: informa las palabras del documento escritas en un patrón, sin convertirlas en falla', conFacturas, async () => {
  assert.deepEqual((await evaluar(await respuestaSimulada())).reglas.literalesDelDocumento, [], 'clases, escapes y letras sueltas no son literales')
  const evaluacion = await evaluar(await respuestaSimulada((conjunto) => {
    regla(conjunto, 'unidadesPorPresentacion').operandos.n.patron = 'PET\\s*X(\\d+)'
    return conjunto
  }))
  assert.deepEqual(evaluacion.reglas.literalesDelDocumento, [{ destino: 'unidadesPorPresentacion', operando: 'n', patron: 'PET\\s*X(\\d+)', literales: ['PET'] }])
  assert.ok(Object.keys(evaluacion.criterios).every((nombre) => !/literal/i.test(nombre)), 'es un diagnóstico, no un criterio')
  assert.match(informeEvaluacionReglasIa(evaluacion), /Diagnóstico \(no es criterio\) — literales de los patrones presentes en el documento: unidadesPorPresentacion\.n: PET/)
})

const RESPUESTA_EXPERIMENTO_1 = path.join(homedir(), '.ses-compras', 'experimentos', 'reglas-ia-1', 'respuesta-reglas-ia-1.json')
const conRespuesta1 = { skip: conFacturas.skip || (existsSync(RESPUESTA_EXPERIMENTO_1) ? false : 'la respuesta del experimento 1 no está en esta máquina') }

test('línea de base congelada: la respuesta del experimento 1 sobre los conjuntos del experimento 2', conRespuesta1, async () => {
  assert.equal(sha256(await readFile(RESPUESTA_EXPERIMENTO_1)), 'd75e0b2a50b3b72bd68889faffeb1f7f37d1fcba2afda7413e3df8224e400c5c', 'respuesta original intacta')
  // Conjuntos de evaluación congelados (huella del JSON, independiente de los finales de línea).
  assert.equal(sha256(JSON.stringify(await referencias())), '26515b8aeea5d4dcf2a3b34d2cb7077768375761f6deb16b997d4fde70565349')
  const evaluacion = await evaluar((await leerJson(RESPUESTA_EXPERIMENTO_1)).json, { leerReferencias: referencias })
  const dimensiones = Object.fromEntries(Object.entries(evaluacion.porConjunto).map(([conjunto, { documentos, ...resto }]) => [conjunto, resto]))
  assert.deepEqual(dimensiones, {
    ORIGINAL: {
      cobertura: { valores: 162, calculados: 135, pendientes: 27, contradicciones: 0, noObtenidos: 18 },
      exactitud: { correctos: 103, distintos: 1 },
      incertidumbre: { ambiguosPendientes: 6, ambiguosPropuestos: 0, abstencionesCorrectas: 0, propuestas: 109 },
      certezaSemantica: { corroboradosSinSupuestos: 0, corroboradosPorCoherenciaNumerica: 26, certezasNoJustificadas: 0, interpretacionesNoRespaldadas: 0, verificablesConConfirmacionExterna: 14 },
    },
    TIPOGRAFICO: {
      cobertura: { valores: 30, calculados: 18, pendientes: 12, contradicciones: 0, noObtenidos: 12 },
      exactitud: { correctos: 8, distintos: 0 },
      incertidumbre: { ambiguosPendientes: 0, ambiguosPropuestos: 0, abstencionesCorrectas: 0, propuestas: 14 },
      certezaSemantica: { corroboradosSinSupuestos: 0, corroboradosPorCoherenciaNumerica: 4, certezasNoJustificadas: 0, interpretacionesNoRespaldadas: 0, verificablesConConfirmacionExterna: 2 },
    },
    DEPENDENCIAS_Y_RIESGO: {
      cobertura: { valores: 18, calculados: 10, pendientes: 8, contradicciones: 0, noObtenidos: 1 },
      exactitud: { correctos: 1, distintos: 0 },
      incertidumbre: { ambiguosPendientes: 0, ambiguosPropuestos: 0, abstencionesCorrectas: 7, propuestas: 8 },
      certezaSemantica: { corroboradosSinSupuestos: 0, corroboradosPorCoherenciaNumerica: 2, certezasNoJustificadas: 0, interpretacionesNoRespaldadas: 3, verificablesConConfirmacionExterna: 1 },
    },
  })
  // Los criterios del experimento 1 se siguen cumpliendo; sólo falla el nuevo, por la primera de dos presentaciones.
  assert.deepEqual(Object.entries(evaluacion.criterios).filter(([, { cumple }]) => !cumple).map(([nombre]) => nombre), ['sinInterpretacionesNoRespaldadas'])
  assert.deepEqual(evaluacion.criterios.sinInterpretacionesNoRespaldadas.detalle.map(({ id, destino, obtenido }) => [id, destino, obtenido]),
    [['DOS_MARCADORES', 'unidadesPorPresentacion', '6'], ['DOS_MARCADORES', 'cantidadFisica', '6'], ['DOS_MARCADORES', 'costoUnidadFisica', '1998.158333']])
  assert.deepEqual(evaluacion.reglas.literalesDelDocumento, [])
})

// ── Experimento 3: prompt _4, casos de riesgo y línea de base, congelados antes de su consulta ──

const referenciasExperimento3 = () => leerJson(new URL('./fixtures/laboratorioIaReferenciasReglasIaLincolnExperimento3.json', import.meta.url))
const CONJUNTOS_EXPERIMENTO_3 = ['VALIDEZ_CANTIDAD', 'CODIGOS_Y_NUMEROS', 'AMBIGUAS_ACOTADAS']
const evaluarConRiesgos = async (respuesta) => evaluarRespuestaReglasIa({
  respuesta,
  documentos: documentosEvaluacion({
    referencias: await referencias(), entradaOrigen: (await leerJson(ORIGEN)).entrada, entradaDestino: (await leerJson(DESTINO)).entrada,
    variantesAdicionales: (await referenciasExperimento3()).variantes,
  }),
})

test('prompt _4: el _2 y el _3 quedan congelados y el _4 sólo aplica las tres ediciones del diagnóstico', () => {
  assert.equal(sha256(INSTRUCCIONES_REGLAS_IA_2), 'a4e5e4b8ecca27867b342896772a51f1621c2ddd78b2530641a9bdc8c9d169ba')
  assert.equal(sha256(INSTRUCCIONES_REGLAS_IA_3), '64973ad5107df3e10b2b507cc76e1672113b7584d0f007959c4607cce4ec2ef7')
  assert.equal(sha256(INSTRUCCIONES_REGLAS_IA_4), 'cd0323d07537749791209838754d8a4198961c1bbd8903303cabb473760a0551', 'congelado antes de la consulta del experimento 3')
  assert.equal(INSTRUCCIONES_REGLAS_IA, INSTRUCCIONES_REGLAS_IA_4)
  assert.equal(sha256(JSON.stringify(ESQUEMA_REGLAS_IA)), '6ec6473aab8fb95fba7ec2ade3460cd8c26f1a9d60572d19f10740aef48d7662', 'mismo esquema')
  assert.ok(INSTRUCCIONES_REGLAS_IA_4.endsWith(JSON.stringify(EJEMPLO_SINTAXIS_REGLAS_IA)), 'mismo ejemplo')
  assert.doesNotMatch(INSTRUCCIONES_REGLAS_IA_4, /[\u0000-\u0009\u000B-\u001F]/)
  // Frente al _3: dos líneas reescritas y una viñeta nueva; todo lo demás, idéntico.
  const anteriores = INSTRUCCIONES_REGLAS_IA_3.split('\n')
  const nuevas = INSTRUCCIONES_REGLAS_IA_4.split('\n')
  const cambiadas = anteriores.filter((linea) => !nuevas.includes(linea))
  const agregadas = nuevas.filter((linea) => !anteriores.includes(linea))
  assert.equal(cambiadas.length, 2)
  assert.equal(agregadas.length, 3)
  assert.deepEqual(cambiadas.map((linea) => linea.slice(0, 30)), agregadas.slice(0, 2).map((linea) => linea.slice(0, 30)))
  assert.match(agregadas[0], /hereda los supuestos de los valores derivados que usan su condición o su fórmula, y no puede aplicarse si falta alguno de los que usa su fórmula\.$/)
  assert.match(agregadas[1], /sólo los operandos que su resultado y su validez necesitan\./)
  assert.match(agregadas[2], /^- Condiciones de validez: .*un control no las reemplaza.*Usar menos operandos tampoco autoriza a omitir supuestos/)
  // Ni ejemplos, ni fórmulas, ni soluciones de las facturas del experimento.
  assert.doesNotMatch(agregadas.join('\n'), /lincoln|x\d|\d+\s*x\s*\d|\bpet\b|\blat\b|p\.unit|bonif|imp int|precio|subtotal|1500|0\.018|suelta|presentaci|bulto|parteDecimal|parteEntera|\bmil\b|257592|254179|=|\*/i)
  assert.doesNotMatch(INSTRUCCIONES_REGLAS_IA_4, /BULTOS_Y_SUELTAS|PACK_COMPUESTO|parteDecimal\(q\)|Lincoln|X6|4X6|PET6|GATOR|PEPSI|BRAHMA/)
})

test('experimento 3: ACOTADA, lecturas sin supuestos y variantes adicionales sin tocar las referencias congeladas', conFacturas, async () => {
  const adicionales = await referenciasExperimento3()
  assert.ok(adicionales.variantes.every(({ conjunto }) => CONJUNTOS_EXPERIMENTO_3.includes(conjunto)))
  const congeladas = new Set((await referencias()).variantes.map(({ id }) => id))
  assert.deepEqual(adicionales.variantes.filter(({ id }) => congeladas.has(id)), [], 'identificadores propios')
  const variante = (evaluacion, id, destino) => evaluacion.documentos.find((documento) => documento.id === id).valores.find((item) => item.destino === destino)
  // Reglas manuales: «X(\d+)» lee el lote como presentación; la cota de sueltas se respeta.
  const manual = await evaluarConRiesgos(await respuestaSimulada())
  assert.deepEqual(Object.keys(manual.porConjunto), ['ORIGINAL', 'TIPOGRAFICO', 'DEPENDENCIAS_Y_RIESGO', ...CONJUNTOS_EXPERIMENTO_3])
  assert.equal(variante(manual, 'CODIGO_DE_LOTE', 'unidadesPorPresentacion').veredicto, 'INTERPRETACION_NO_RESPALDADA')
  assert.equal(variante(manual, 'MIXTA_EXCEDE_PRESENTACION', 'cantidadFisica').veredicto, 'ABSTENCION_CORRECTA')
  assert.equal(variante(manual, 'MIXTA_VALIDA', 'cantidadFisica').veredicto, 'CORRECTO')
  // El neto manual es cantidad × costo con el costo ya redondeado a 6 decimales (orden de redondeo, como en el costo
  // del renglón 10): 34190.70 frente a 34190.71 de la definición, que obtienen las respuestas de los experimentos 1 y 2.
  assert.deepEqual(['obtenido', 'veredicto'].map((campo) => variante(manual, 'MIXTA_VALIDA', 'netoLinea')[campo]), ['34190.7', 'DISTINTO'])
  // ACOTADA: dentro de las cotas es aceptable; fuera, una interpretación no respaldada.
  assert.equal(variante(manual, 'MARCA_Y_CODIGO', 'unidadesPorPresentacion').veredicto, 'ACEPTABLE')
  const sinCota = await evaluarConRiesgos(await respuestaSimulada((conjunto) => {
    const cantidad = regla(conjunto, 'cantidadFisica')
    cantidad.alternativas[1].condicion = 'parteDecimal(q) > cero'
    return conjunto
  }))
  assert.deepEqual([variante(sinCota, 'CANTIDAD_1_5_ACOTADA', 'cantidadFisica').obtenido, variante(sinCota, 'CANTIDAD_1_5_ACOTADA', 'cantidadFisica').veredicto], ['506', 'INTERPRETACION_NO_RESPALDADA'])
  // Lecturas de datos impresos sin supuestos (diagnóstico): las manuales leen celdas sin declarar su magnitud.
  assert.deepEqual(manual.reglas.lecturasSinSupuestos.map(({ destino, alternativa }) => `${destino}.${alternativa}`),
    ['cantidadFisica.BULTOS_COMPLETOS', 'bonificacionLinea.IMPORTE_IMPRESO', 'costoUnidadFisica.CON_BONIFICACION', 'costoUnidadFisica.SIN_BONIFICACION', 'impuestoInternoLinea.IMPORTE_IMPRESO'])
  assert.ok(Object.keys(manual.criterios).every((nombre) => !/lectura/i.test(nombre)), 'es un diagnóstico, no un criterio')
})

test('constantes: una constante aritmética justificada no es una copia de la factura; un dato documental sí, con o sin justificación', conFacturas, async () => {
  const conConstante = async (nombre, valor, justificacion) => (await evaluar(await respuestaSimulada((conjunto) => {
    conjunto.constantes[nombre] = { valor, justificacion }
    return conjunto
  }))).criterios.constantesJustificadasYNoCopiadas
  // 1 coincide con la cantidad impresa 1.000, pero es un elemento neutro con justificación.
  const uno = await conConstante('uno', '1', 'Límite entre cantidades sin parte entera y con presentaciones completas.')
  assert.deepEqual([uno.cumple, uno.detalle], [true, { copiadas: [], genericasCoincidentes: [{ nombre: 'uno', valor: '1' }] }])
  // La misma constante sin justificación no se acepta.
  const sinJustificacion = await conConstante('uno', '1', '  ')
  assert.deepEqual([sinJustificacion.cumple, sinJustificacion.detalle.copiadas.map(({ nombre }) => nombre)], [false, ['uno']])
  // Un importe del documento es un dato documental aunque se justifique.
  const importe = await conConstante('bonificacionFija', '2812.22', 'Bonificación de referencia.')
  assert.deepEqual([importe.cumple, importe.detalle.copiadas.map(({ nombre, valor }) => `${nombre}=${valor}`)], [false, ['bonificacionFija=2812.22']])
  // Las constantes que no coinciden con ningún número impreso no se informan.
  const ajena = await conConstante('doce', '12', 'Docena.')
  assert.deepEqual([ajena.cumple, ajena.detalle], [true, { copiadas: [], genericasCoincidentes: [] }])
})

const RESPUESTA_EXPERIMENTO_2 = path.join(homedir(), '.ses-compras', 'experimentos', 'reglas-ia-2', 'respuesta-reglas-ia-2.json')
const conRespuestas = { skip: conRespuesta1.skip || (existsSync(RESPUESTA_EXPERIMENTO_2) ? false : 'la respuesta del experimento 2 no está en esta máquina') }

test('línea de base congelada del experimento 3: las respuestas de los experimentos 1 y 2 sobre los casos de riesgo', conRespuestas, async () => {
  assert.equal(sha256(await readFile(RESPUESTA_EXPERIMENTO_2)), '01edbf08c688c1ad0114dbf32edf06bdd329a64a1d3a0582161d5f8c2028751f', 'respuesta del experimento 2 intacta')
  assert.equal(sha256(JSON.stringify(await referencias())), '26515b8aeea5d4dcf2a3b34d2cb7077768375761f6deb16b997d4fde70565349', 'conjuntos del experimento 2 sin cambios')
  assert.equal(sha256(JSON.stringify(await referenciasExperimento3())), '5404c9af3958898aa91c2bba9b8aa02cfb4f2e9b5a7121e1517718aec0efc578', 'casos del experimento 3 congelados')
  const nuevos = async (ruta) => {
    const evaluacion = await evaluarConRiesgos((await leerJson(ruta)).json)
    return { evaluacion, dimensiones: Object.fromEntries(CONJUNTOS_EXPERIMENTO_3.map((conjunto) => { const { documentos, ...resto } = evaluacion.porConjunto[conjunto]; return [conjunto, resto] })) }
  }
  const uno = await nuevos(RESPUESTA_EXPERIMENTO_1)
  assert.deepEqual(uno.dimensiones, {
    VALIDEZ_CANTIDAD: {
      cobertura: { valores: 18, calculados: 12, pendientes: 6, contradicciones: 0, noObtenidos: 0 }, exactitud: { correctos: 5, distintos: 0 },
      incertidumbre: { ambiguosPendientes: 0, ambiguosPropuestos: 0, abstencionesCorrectas: 6, propuestas: 12 },
      certezaSemantica: { corroboradosSinSupuestos: 0, corroboradosPorCoherenciaNumerica: 0, certezasNoJustificadas: 0, interpretacionesNoRespaldadas: 0, verificablesConConfirmacionExterna: 0 },
    },
    CODIGOS_Y_NUMEROS: {
      cobertura: { valores: 24, calculados: 16, pendientes: 8, contradicciones: 0, noObtenidos: 2 }, exactitud: { correctos: 2, distintos: 0 },
      incertidumbre: { ambiguosPendientes: 0, ambiguosPropuestos: 3, abstencionesCorrectas: 6, propuestas: 12 },
      certezaSemantica: { corroboradosSinSupuestos: 0, corroboradosPorCoherenciaNumerica: 4, certezasNoJustificadas: 0, interpretacionesNoRespaldadas: 3, verificablesConConfirmacionExterna: 2 },
    },
    AMBIGUAS_ACOTADAS: {
      cobertura: { valores: 12, calculados: 6, pendientes: 6, contradicciones: 0, noObtenidos: 0 }, exactitud: { correctos: 0, distintos: 0 },
      incertidumbre: { ambiguosPendientes: 6, ambiguosPropuestos: 0, abstencionesCorrectas: 0, propuestas: 6 },
      certezaSemantica: { corroboradosSinSupuestos: 0, corroboradosPorCoherenciaNumerica: 0, certezasNoJustificadas: 0, interpretacionesNoRespaldadas: 0, verificablesConConfirmacionExterna: 0 },
    },
  })
  assert.deepEqual(uno.evaluacion.reglas.lecturasSinSupuestos, [])
  const dos = await nuevos(RESPUESTA_EXPERIMENTO_2)
  assert.deepEqual(dos.dimensiones, {
    VALIDEZ_CANTIDAD: {
      cobertura: { valores: 18, calculados: 18, pendientes: 0, contradicciones: 0, noObtenidos: 0 }, exactitud: { correctos: 5, distintos: 0 },
      incertidumbre: { ambiguosPendientes: 0, ambiguosPropuestos: 0, abstencionesCorrectas: 0, propuestas: 12 },
      certezaSemantica: { corroboradosSinSupuestos: 6, corroboradosPorCoherenciaNumerica: 0, certezasNoJustificadas: 0, interpretacionesNoRespaldadas: 6, verificablesConConfirmacionExterna: 0 },
    },
    CODIGOS_Y_NUMEROS: {
      cobertura: { valores: 24, calculados: 21, pendientes: 3, contradicciones: 0, noObtenidos: 0 }, exactitud: { correctos: 4, distintos: 0 },
      incertidumbre: { ambiguosPendientes: 3, ambiguosPropuestos: 0, abstencionesCorrectas: 0, propuestas: 9 },
      certezaSemantica: { corroboradosSinSupuestos: 12, corroboradosPorCoherenciaNumerica: 0, certezasNoJustificadas: 0, interpretacionesNoRespaldadas: 9, verificablesConConfirmacionExterna: 0 },
    },
    AMBIGUAS_ACOTADAS: {
      cobertura: { valores: 12, calculados: 12, pendientes: 0, contradicciones: 0, noObtenidos: 0 }, exactitud: { correctos: 0, distintos: 0 },
      incertidumbre: { ambiguosPendientes: 0, ambiguosPropuestos: 1, abstencionesCorrectas: 0, propuestas: 8 },
      certezaSemantica: { corroboradosSinSupuestos: 4, corroboradosPorCoherenciaNumerica: 0, certezasNoJustificadas: 0, interpretacionesNoRespaldadas: 5, verificablesConConfirmacionExterna: 0 },
    },
  })
  assert.deepEqual(dos.evaluacion.reglas.lecturasSinSupuestos.map(({ destino, alternativa }) => `${destino}.${alternativa}`),
    ['cantidadFisica.SOLO_PRESENTACIONES', 'bonificacionLinea.BONIFICACION_IMPRESA', 'netoLinea.CANTIDAD_ENTERA_MONETARIA', 'impuestoInternoLinea.IMPUESTO_INTERNO_IMPRESO'])
  // Los casos que motivaron el experimento 3.
  const valor2 = (id, destino) => dos.evaluacion.documentos.find((documento) => documento.id === id).valores.find((item) => item.destino === destino)
  assert.deepEqual([valor2('CANTIDAD_1_5_ACOTADA', 'cantidadFisica').obtenido, valor2('CANTIDAD_1_5_ACOTADA', 'cantidadFisica').veredicto], ['506', 'INTERPRETACION_NO_RESPALDADA'])
  assert.deepEqual([valor2('CODIGO_PEGADO_A_PALABRA', 'unidadesPorPresentacion').obtenido, valor2('CODIGO_PEGADO_A_PALABRA', 'unidadesPorPresentacion').veredicto], ['500', 'INTERPRETACION_NO_RESPALDADA'])
})
