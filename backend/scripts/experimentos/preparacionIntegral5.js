import path from 'node:path'

import { jsonCanonico } from './catalogoDerivacionesIntegral3.js'
import { combinarConGuardado, construirRenglonesDocumentales, identificarDocumento, MODOS_FACTURACION } from './matchingPresentacionesIntegral5.js'

// Laboratorio IA — INTEGRAL_5: comprobaciones locales previas a cualquier consulta. Sólo lectura y en memoria: no llama a
// la IA, a la base de datos ni a la red. Cada función devuelve la lista de problemas; vacía significa que se cumple.

// Las salidas son evidencia con datos de una factura real: siempre fuera del repositorio.
export const esRutaFueraDelRepositorio = (ruta, repositorio) => {
  const relativa = path.relative(path.resolve(repositorio), path.resolve(ruta))
  return relativa.startsWith('..') || path.isAbsolute(relativa)
}

// Las confirmaciones del operador deben corresponder inequívocamente a los renglones y artículos del experimento.
export function verificarConfirmaciones({ registro, guardado, sha256Ejecucion }) {
  const errores = []
  const documento = identificarDocumento(registro, sha256Ejecucion)
  const renglones = construirRenglonesDocumentales(registro)
  if (guardado?.documento?.documentoId !== documento.documentoId) errores.push('Las confirmaciones pertenecen a otro documento')
  if (guardado?.documento?.pdfSha256 !== documento.pdfSha256) errores.push('La huella del PDF de las confirmaciones no coincide con la del documento')
  if (guardado?.documento?.ejecucionSha256 !== sha256Ejecucion) errores.push('Las confirmaciones se hicieron sobre otra ejecución')

  const registros = guardado?.renglones ?? []
  const lineas = registros.map(({ numeroLinea }) => numeroLinea)
  if (new Set(lineas).size !== lineas.length) errores.push('Hay renglones confirmados repetidos')
  const esperadas = new Set(renglones.map(({ numeroLinea }) => numeroLinea))
  for (const linea of lineas) if (!esperadas.has(linea)) errores.push(`El renglón ${linea} confirmado no existe en el documento`)

  for (const renglon of renglones) {
    const etiqueta = `Renglón ${renglon.numeroLinea}`
    const confirmacion = registros.find(({ numeroLinea }) => numeroLinea === renglon.numeroLinea)
    if (confirmacion == null) { errores.push(`${etiqueta}: sin confirmación`); continue }
    if (renglon.matching == null) { errores.push(`${etiqueta}: sin artículo SES vinculado`); continue }
    if (confirmacion.documentoId !== documento.documentoId) errores.push(`${etiqueta}: pertenece a otro documento`)
    if (confirmacion.codigoImpreso !== renglon.codigoImpreso) errores.push(`${etiqueta}: el código impreso no coincide (${confirmacion.codigoImpreso} ≠ ${renglon.codigoImpreso})`)
    if (confirmacion.articuloSesId !== renglon.matching.articuloSesId) errores.push(`${etiqueta}: el artículo SES no coincide (${confirmacion.articuloSesId} ≠ ${renglon.matching.articuloSesId})`)
    if (confirmacion.estado !== 'CONFIRMADO') errores.push(`${etiqueta}: no está confirmado`)
    if (confirmacion.matchingCorrecto !== true) errores.push(`${etiqueta}: el matching no fue confirmado por el operador`)
    if (!MODOS_FACTURACION.includes(confirmacion.modoFacturacion)) errores.push(`${etiqueta}: modalidad inválida`)
    if (confirmacion.modoFacturacion === 'PACK' && !(Number.isSafeInteger(confirmacion.unidadesPorPack) && confirmacion.unidadesPorPack > 0)) errores.push(`${etiqueta}: PACK sin unidades por pack válidas`)
    if (confirmacion.modoFacturacion === 'UNIDAD' && confirmacion.unidadesPorPack !== null) errores.push(`${etiqueta}: UNIDAD con unidades por pack`)
  }
  // Misma lectura que la pantalla: ninguno de los renglones puede quedar pendiente.
  const combinados = combinarConGuardado(renglones, guardado ?? { renglones: [] })
  for (const pendiente of combinados.filter(({ estado }) => estado !== 'CONFIRMADO')) errores.push(`Renglón ${pendiente.numeroLinea}: figura pendiente${pendiente.advertencia ? ` (${pendiente.advertencia})` : ''}`)
  return { errores, renglones, documento, confirmaciones: registros }
}

// La parte documental y SES de la entrada de INTEGRAL_5 debe ser idéntica a la que recibió INTEGRAL_4. La solicitud de
// INTEGRAL_4 conserva el texto exacto que se envió, del que se extrae su JSON.
export function extraerEntradaEnviada(solicitudIntegral4) {
  const parte = solicitudIntegral4?.solicitud?.input?.[0]?.content?.find(({ type }) => type === 'input_text')
  const marca = ':\n'
  const inicio = parte?.text?.indexOf(marca)
  if (parte == null || inicio < 0) throw new Error('La solicitud de INTEGRAL_4 no tiene la entrada enviada')
  return JSON.parse(parte.text.slice(inicio + marca.length))
}

export function verificarEntradaConservada({ entradaIntegral5, entradaIntegral4 }) {
  const errores = []
  for (const bloque of ['observadoEnDocumento', 'conocidoPorSes']) {
    if (jsonCanonico(entradaIntegral5[bloque]) !== jsonCanonico(entradaIntegral4[bloque])) errores.push(`El bloque ${bloque} difiere del que recibió INTEGRAL_4`)
  }
  const nuevas = Object.keys(entradaIntegral5).filter((clave) => !(clave in entradaIntegral4))
  if (jsonCanonico(nuevas.sort()) !== jsonCanonico(['confirmadoPorOperador'])) errores.push(`Claves nuevas inesperadas en la entrada: ${nuevas.join(', ')}`)
  return errores
}

// Nada de lo que INTEGRAL_4 devolvió (fórmulas, condiciones, cálculos o explicaciones) puede estar en lo que recibe la IA.
// Se buscan los textos de esa respuesta, de al menos 8 caracteres, en las instrucciones y en la entrada de la solicitud.
export function verificarSinSalidasIntegral4({ solicitud, respuestaIntegral4 }) {
  const enviado = [solicitud.instructions, ...solicitud.input[0].content.filter(({ type }) => type === 'input_text').map(({ text }) => text)].join('\n')
  const salidas = new Set()
  const recolectar = (derivacion) => {
    for (const campo of ['formula', 'condicionJs', 'explicacionCondicionJs', 'motivo']) if (typeof derivacion[campo] === 'string') salidas.add(derivacion[campo])
  }
  for (const renglon of respuestaIntegral4.renglones ?? []) {
    renglon.derivaciones?.forEach(recolectar)
    for (const componente of ['cantidadSes', 'precioCostoUnitarioSes', 'netoLinea', 'ivaImporte', 'unidadesPorBulto']) if (typeof renglon[componente]?.calculo === 'string') salidas.add(renglon[componente].calculo)
    for (const calculo of renglon.calculos ?? []) salidas.add(calculo.expresion)
  }
  respuestaIntegral4.pie?.derivaciones?.forEach(recolectar)
  const copiadas = [...salidas].filter((texto) => texto.length >= 8 && enviado.includes(texto))
  const textoEntrada = solicitud.input[0].content.filter(({ type }) => type === 'input_text').map(({ text }) => text).join('\n')
  const claves = textoEntrada.match(/"(derivaciones|condicionJs|datosCondicion|calculo|calculos|formula)"\s*:/g) ?? []
  return [
    ...copiadas.map((texto) => `Texto de la respuesta de INTEGRAL_4 presente en la solicitud: ${texto.slice(0, 60)}`),
    ...(claves.length > 0 ? [`La entrada contiene claves de salidas de la IA: ${[...new Set(claves.map((clave) => clave.replace(/["\s:]/g, '')))].join(', ')}`] : []),
  ]
}
