// Laboratorio 2 — confirmación del Review y vigencia de la interpretación. Lógica pura (sin I/O ni IA).
//
// La confirmación del operador se guarda DENTRO de la ejecución que revisó (`confirmacionReview`), junto a su evaluación: así queda ligada
// inequívocamente a esa ejecución de Terra Low. Una ejecución posterior nace sin confirmación y la anterior deja de ser la vigente, de modo
// que una interpretación vieja nunca se usa después de confirmar otra. La respuesta original de la IA no se toca ni se borra.

import { validarCorrecciones } from './correccionesRevisionLaboratorio2.js'

const MAX_ENTRADAS = 100
const objeto = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const idTexto = (valor) => (valor == null || valor === '' ? null : /^\d{1,12}$/.test(String(valor)) ? String(valor) : undefined)
const alicuotaTexto = (valor) => (/^\d{1,3}(\.\d{1,6})?$/.test(String(valor ?? '')) ? String(valor) : undefined)

const INTERPRETACIONES_CANTIDAD = ['UNIDADES_FISICAS', 'PACKS']
const decimalTexto = (valor) => (/^\d{1,12}(\.\d{1,6})?$/.test(String(valor ?? '')) ? String(valor) : undefined)

// Decisiones que el operador toma en Review (misma forma que `decisiones` del Review): tributo y rol de los importes del pie, importes
// clasificados como IVA y confirmación del total calculado. Sólo se conservan esos campos, con su forma exacta.
export const validarConfirmacionReview = (cuerpo) => {
  if (!objeto(cuerpo)) return { error: 'El cuerpo debe ser un objeto con las decisiones del Review' }
  const crudas = cuerpo.decisiones ?? {}
  if (!objeto(crudas)) return { error: '«decisiones» debe ser un objeto' }
  const decisiones = { tributos: {}, totalCalculadoConfirmado: crudas.totalCalculadoConfirmado === true }
  const tributos = crudas.tributos ?? {}
  const iva = crudas.iva ?? {}
  if (!objeto(tributos) || !objeto(iva)) return { error: '«tributos» e «iva» deben ser objetos' }
  if (Object.keys(tributos).length > MAX_ENTRADAS || Object.keys(iva).length > MAX_ENTRADAS) return { error: 'Demasiadas decisiones' }
  for (const [clave, decision] of Object.entries(tributos)) {
    if (clave === '' || clave.length > 200 || !objeto(decision)) return { error: `La decisión de tributo «${clave}» no es válida` }
    const tributoSesId = idTexto(decision.tributoSesId)
    const tributosRolesID = idTexto(decision.tributosRolesID)
    if (tributoSesId === undefined || tributosRolesID === undefined) return { error: `La decisión de tributo «${clave}» tiene identificadores inválidos` }
    decisiones.tributos[clave] = { tributoSesId, tributosRolesID }
  }
  if (Object.keys(iva).length > 0) decisiones.iva = {}
  for (const [clave, decision] of Object.entries(iva)) {
    const alicuota = objeto(decision) ? alicuotaTexto(decision.alicuota) : undefined
    if (clave === '' || clave.length > 200 || alicuota === undefined) return { error: `La clasificación como IVA de «${clave}» no es válida` }
    decisiones.iva[clave] = { alicuota }
  }
  // Cantidad elegida por el operador para cada renglón cuya cantidad física Terra declaró incierta (PROMPT_8.2): { <numeroLinea>: { interpretacion, cantidadFisica } }.
  const cantidades = crudas.cantidades ?? {}
  if (!objeto(cantidades)) return { error: '«cantidades» debe ser un objeto' }
  if (Object.keys(cantidades).length > MAX_ENTRADAS) return { error: 'Demasiadas decisiones' }
  if (Object.keys(cantidades).length > 0) decisiones.cantidades = {}
  for (const [clave, decision] of Object.entries(cantidades)) {
    const interpretacion = objeto(decision) ? decision.interpretacion : undefined
    const cantidadFisica = objeto(decision) ? decimalTexto(decision.cantidadFisica) : undefined
    if (!/^[1-9]\d{0,5}$/.test(clave) || !INTERPRETACIONES_CANTIDAD.includes(interpretacion) || cantidadFisica === undefined) return { error: `La cantidad elegida para el renglón «${clave}» no es válida` }
    decisiones.cantidades[clave] = { interpretacion, cantidadFisica }
  }
  const proveedorId = cuerpo.proveedorId == null ? null : Number(cuerpo.proveedorId)
  if (proveedorId != null && !(Number.isSafeInteger(proveedorId) && proveedorId > 0)) return { error: '«proveedorId» debe ser un entero positivo' }
  // Correcciones económicas del operador (revisión operativa). Ausente: no se informan (se conservan las ya confirmadas).
  if (cuerpo.correcciones === undefined) return { confirmacion: { decisiones, proveedorId } }
  const validadas = validarCorrecciones(cuerpo.correcciones)
  if (validadas.error) return { error: validadas.error }
  return { confirmacion: { decisiones, proveedorId, correcciones: validadas.correcciones } }
}

const mismoPack = (a, b) => a === b || (a != null && b != null && Number(a) === Number(b))

// Motivos por los que la interpretación guardada dejó de corresponder al matching y al Pack Compra confirmados HOY. Vacío = vigente.
//  usados:   renglones que recibió la IA (entrada.confirmadoPorOperador.renglones).
//  actuales: renglones guardados hoy ({ numeroLinea, articuloSesId, matchingCorrecto, packCompraConfirmadoRevision, vigencia }).
//  requeridos: números de línea que hoy exigen artículo.
//  sinPack:    la interpretación no recibió PackCompra (circuito operativo): no se compara; sólo cuentan el artículo y la evidencia.
export const motivosDesactualizacion = ({ usados, actuales, requeridos, sinPack = false }) => {
  const motivos = []
  const delUso = new Map((usados ?? []).map((renglon) => [renglon.numeroLinea, renglon]))
  const hoy = new Map((actuales ?? []).map((renglon) => [renglon.numeroLinea, renglon]))
  if (requeridos.length !== delUso.size || requeridos.some((numeroLinea) => !delUso.has(numeroLinea))) {
    motivos.push({ numeroLinea: null, codigo: 'RENGLONES_DISTINTOS' })
  }
  for (const [numeroLinea, usado] of delUso) {
    const actual = hoy.get(numeroLinea)
    if (actual == null || actual.vigencia?.vigente !== true) motivos.push({ numeroLinea, codigo: 'EVIDENCIA_OCR_MODIFICADA' })
    else if (actual.matchingCorrecto !== true || actual.articuloSesId !== usado.articuloSesId) motivos.push({ numeroLinea, codigo: 'ARTICULO_CAMBIADO' })
    else if (!sinPack && !mismoPack(actual.packCompraConfirmadoRevision, usado.packCompraConfirmadoRevision)) motivos.push({ numeroLinea, codigo: 'PACKCOMPRA_CAMBIADO' })
  }
  return motivos
}
