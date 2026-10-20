import { createHash } from 'node:crypto'

import { SEMANTICAS_PIE, COMPRAS_DOCUMENTO_V2_ENUMS } from '../../schemas/comprasDocumentoV2.schema.js'
import { ENCABEZADO_DESCUENTO_ASOCIADO } from '../../utils/descuentosComercialesAbsorbidos.js'
import { PieV2PerfilInvalidoError, normalizarSeccionPieV2Perfil } from '../interpretacionPie/perfilPieV2.js'
import {
  normalizarReglasEconomicasParciales,
  ReglasEconomicasTransitoriasError,
} from '../../utils/reglasEconomicasGramatica.js'
import {
  CATEGORIA_FACTURA,
  InterpretacionFacturaError,
  VERSION_CONTRATO_INTERPRETACION_FACTURA,
  clavesExactas,
  congelarProfundo,
  normalizarCuit,
  normalizarEncabezado,
  objetoPlano,
} from './normalizacion.js'

// PerfilInterpretacionFactura (versión 1): conocimiento reutilizable y PORTABLE sobre el formato
// de Factura de un proveedor. Se busca por CUIT normalizado + categoría + versión (la firma
// estructural es sólo un indicio) y su aplicabilidad la decide siempre evaluarCompatibilidadPerfil
// contra el documento. No contiene identidades de una empresa ni datos de una factura concreta.
//
// {
//   version: 1,
//   categoria: 'FACTURA',
//   proveedor: { cuit: '30710347642' },
//   columnas: [ { encabezado: 'P UNIT', requerida: true, semantica: 'PRECIO_UNITARIO_LISTA' } ],
//   cantidad: { semantica: 'UNIDADES' | 'PRESENTACION' | 'OTRA',
//               columnaUnidadesPorPresentacion: <encabezado declarado> | null },
//   reglas: { PRECIO_COSTO?, IMP_INTERNO?, ICL?, IDC? },   // gramática económica ACTUAL
//   asociacionRenglones: { estrategia: 'NINGUNA' | 'DESCUENTO_NEGATIVO_ASOCIADO'
//                                    | 'DESCUENTO_NEGATIVO_SIGUE_A_ARTICULO' },
//   pie: { conceptos: [ { etiqueta, requerido, clasificacion, ... } ] } | null,
//   pieV2?: { version: 1, observaciones: [ { etiqueta, signo, decision } ] },   // OPCIONAL (ver abajo)
// }
//
// SECCIONES. El perfil reúne capacidades independientes: la ESTRUCTURA (proveedor, columnas, cantidad,
// reglas y asociación de renglones) y el PIE. `pie: null` declara que la sección del pie NO se aprendió
// (por ejemplo, porque el pie se confirmó con el contrato v2, que no se convierte en aprendizaje
// tributario v1): no es un pie vacío ni inventa conceptos, y nunca vuelve aplicable un pie. La
// compatibilidad evalúa cada sección por separado (ver evaluarCompatibilidadPerfil).
//
// PIE V2 (sección opcional y versionada `pieV2`, ver domain/interpretacionPie/perfilPieV2.js): reglas
// portables aprendidas de un pie v2 CONFIRMADO (etiqueta normalizada, signo y decisión del contrato v2 con
// referencias por etiqueta y encabezado). Es independiente de `pie` (v1): un perfil sin `pieV2` (todos
// los anteriores) normaliza y se hashea exactamente igual que antes, y nunca aplica un pie v2.
//
// CLAVE LÓGICA DE COLUMNA: es el encabezado normalizado (mayúsculas, sin tildes, espacios
// colapsados). Las reglas del perfil usan exactamente los tokens actuales (`encabezado`), pero ese
// campo contiene la clave lógica. Compilarlas al evaluador es sustituir cada clave por el
// `encabezadoObservado` real de la columna que resuelve `resolverColumnasPerfil` (compatibilidad.js).
// La metadata local de auditoría (origen, fechas, usuario) vive FUERA de este contrato.

export const SEMANTICAS_COLUMNA_PERFIL = Object.freeze([
  ...COMPRAS_DOCUMENTO_V2_ENUMS.semanticasColumnaDetalle,
  'NO_APLICA',
])
export const SEMANTICAS_CANTIDAD_PERFIL = Object.freeze(['UNIDADES', 'PRESENTACION', 'OTRA'])
// Estrategias de asociación de renglones (semántica estructural, sin proveedores ni encabezados):
//  - NINGUNA: los renglones negativos no se asocian; siguen siendo conceptos independientes.
//  - DESCUENTO_NEGATIVO_ASOCIADO: el formato asocia descuentos negativos a artículos, pero la
//    relación concreta NO es estructuralmente demostrable; la propuesta deja AGRUPACIONES pendiente
//    (la decide el operador o la IA contextual).
//  - DESCUENTO_NEGATIVO_SIGUE_A_ARTICULO: cada renglón CONCEPTO de neto negativo pertenece al
//    ARTICULO inmediatamente anterior; entre ambos sólo puede haber otros CONCEPTO negativos. Si un
//    negativo no tiene un artículo así (inicio del detalle u otro renglón en medio), no se asocia.
export const ESTRATEGIAS_ASOCIACION_RENGLONES = Object.freeze([
  'NINGUNA', 'DESCUENTO_NEGATIVO_ASOCIADO', 'DESCUENTO_NEGATIVO_SIGUE_A_ARTICULO',
])
export const CLASIFICACIONES_PIE_PERFIL = Object.freeze([
  'ESTRUCTURAL', 'TRIBUTO', 'INFORMACION_ADICIONAL',
])
const DESTINOS_REGLA = ['PRECIO_COSTO', 'IMP_INTERNO', 'ICL', 'IDC']

// Columna sintética del evaluador (vista derivada de descuentos asociados). No es una columna del
// documento: una regla puede referenciarla sólo si la estrategia de asociación la produce.
export const CLAVE_DESCUENTO_ASOCIADO = normalizarEncabezado(ENCABEZADO_DESCUENTO_ASOCIADO)

// Claves que nunca pueden aparecer en la definición portable (comparación sin distinguir mayúsculas).
export const CLAVES_PROHIBIDAS_PERFIL = Object.freeze([
  'proveedorId', 'articuloId', 'hfsql_articulos_id', 'tributoSesId', 'tributosSubTablaID',
  'tributosRolesID', 'usuarioId', 'documentoId', 'empresaId', 'ivaTipoId', 'postgresDatabase',
  'numeroLinea', 'numerosLinea', 'ordenColumna', 'posicion', 'respuestaIA', 'respuestaCruda',
  'interpretacionIA',
])
const PROHIBIDAS = new Set(CLAVES_PROHIBIDAS_PERFIL.map((clave) => clave.toLowerCase()))

export const detectarCamposProhibidos = (valor, ruta = '') => {
  const encontrados = []
  if (Array.isArray(valor)) {
    valor.forEach((item, indice) => {
      encontrados.push(...detectarCamposProhibidos(item, `${ruta}[${indice}]`))
    })
  } else if (objetoPlano(valor)) {
    for (const [clave, hijo] of Object.entries(valor)) {
      const rutaHija = ruta === '' ? clave : `${ruta}.${clave}`
      if (PROHIBIDAS.has(clave.toLowerCase())) encontrados.push(rutaHija)
      encontrados.push(...detectarCamposProhibidos(hijo, rutaHija))
    }
  }
  return encontrados
}

const rechazar = (codigo, motivos) => {
  throw new InterpretacionFacturaError(codigo, motivos)
}

const normalizarColumnas = (columnas) => {
  if (!Array.isArray(columnas) || columnas.length === 0) rechazar('COLUMNAS_INVALIDAS', ['vacio'])
  const encabezados = new Set()
  const semanticasEscalares = new Set()
  return columnas.map((columna, indice) => {
    if (!clavesExactas(columna, ['encabezado', 'requerida', 'semantica'])) {
      rechazar('COLUMNAS_INVALIDAS', [`columnas[${indice}]`])
    }
    const encabezado = normalizarEncabezado(columna.encabezado)
    if (encabezado === '' || typeof columna.requerida !== 'boolean'
      || !SEMANTICAS_COLUMNA_PERFIL.includes(columna.semantica)) {
      rechazar('COLUMNAS_INVALIDAS', [`columnas[${indice}]`])
    }
    if (encabezado === CLAVE_DESCUENTO_ASOCIADO) rechazar('COLUMNA_RESERVADA', [encabezado])
    if (encabezados.has(encabezado)) rechazar('COLUMNA_DUPLICADA', [encabezado])
    encabezados.add(encabezado)
    if (columna.semantica !== 'NO_APLICA' && columna.semantica !== 'TRIBUTO_LINEA') {
      if (semanticasEscalares.has(columna.semantica)) rechazar('SEMANTICA_DUPLICADA', [columna.semantica])
      semanticasEscalares.add(columna.semantica)
    }
    return { encabezado, requerida: columna.requerida, semantica: columna.semantica }
  })
}

const normalizarCantidad = (cantidad, columnas) => {
  if (!clavesExactas(cantidad, ['columnaUnidadesPorPresentacion', 'semantica'])
    || !SEMANTICAS_CANTIDAD_PERFIL.includes(cantidad.semantica)) {
    rechazar('CANTIDAD_INVALIDA', ['estructura'])
  }
  if (cantidad.semantica !== 'PRESENTACION') {
    if (cantidad.columnaUnidadesPorPresentacion !== null) {
      rechazar('CANTIDAD_INVALIDA', ['columnaUnidadesPorPresentacion'])
    }
    return { semantica: cantidad.semantica, columnaUnidadesPorPresentacion: null }
  }
  const encabezado = normalizarEncabezado(cantidad.columnaUnidadesPorPresentacion)
  const columna = columnas.find((item) => item.encabezado === encabezado)
  if (columna?.semantica !== 'UNIDADES_POR_PRESENTACION') {
    rechazar('REFERENCIA_INTERNA_INVALIDA', ['cantidad.columnaUnidadesPorPresentacion'])
  }
  return { semantica: 'PRESENTACION', columnaUnidadesPorPresentacion: encabezado }
}

const normalizarEncabezadosDeRegla = (regla) => {
  if (!objetoPlano(regla)) return regla
  if (typeof regla.encabezado === 'string') {
    return { ...regla, encabezado: normalizarEncabezado(regla.encabezado) }
  }
  if (!Array.isArray(regla.tokens)) return regla
  return {
    ...regla,
    tokens: regla.tokens.map((token) => (objetoPlano(token) && typeof token.encabezado === 'string'
      ? { ...token, encabezado: normalizarEncabezado(token.encabezado) }
      : token)),
  }
}

// Encabezados (claves lógicas) que referencia una regla económica, en la gramática actual.
export const encabezadosReferenciadosPorRegla = (regla) => {
  if (!objetoPlano(regla)) return []
  if (typeof regla.encabezado === 'string') return [regla.encabezado]
  return (Array.isArray(regla.tokens) ? regla.tokens : [])
    .filter((token) => typeof token?.encabezado === 'string')
    .map((token) => token.encabezado)
}

const normalizarReglas = (reglas, columnas, estrategia) => {
  if (!objetoPlano(reglas)) rechazar('REGLAS_INVALIDAS', ['estructura'])
  const preparadas = Object.fromEntries(Object.entries(reglas).map(
    ([destino, regla]) => [destino, normalizarEncabezadosDeRegla(regla)],
  ))
  let normalizadas
  try {
    // Misma gramática y validación que el evaluador actual: no hay segunda gramática.
    normalizadas = normalizarReglasEconomicasParciales(preparadas)
  } catch (error) {
    if (error instanceof ReglasEconomicasTransitoriasError) rechazar('REGLAS_INVALIDAS', ['gramatica'])
    throw error
  }
  const declarados = new Set(columnas.map((columna) => columna.encabezado))
  if (estrategia !== 'NINGUNA') declarados.add(CLAVE_DESCUENTO_ASOCIADO)
  for (const destino of DESTINOS_REGLA) {
    for (const encabezado of encabezadosReferenciadosPorRegla(normalizadas[destino])) {
      if (!declarados.has(encabezado)) {
        rechazar('REFERENCIA_INTERNA_INVALIDA', [`reglas.${destino}:${encabezado}`])
      }
    }
  }
  return normalizadas
}

const normalizarPie = (pie) => {
  // Sección no aprendida (explícita).
  if (pie === null) return null
  if (!clavesExactas(pie, ['conceptos']) || !Array.isArray(pie.conceptos)) {
    rechazar('PIE_INVALIDO', ['estructura'])
  }
  const etiquetas = new Set()
  const estructurales = new Set()
  const conceptos = pie.conceptos.map((concepto, indice) => {
    const base = ['clasificacion', 'etiqueta', 'requerido']
    const ruta = `pie.conceptos[${indice}]`
    const clasificacion = concepto?.clasificacion
    const claves = clasificacion === 'ESTRUCTURAL' ? [...base, 'conceptoEstructural']
      : clasificacion === 'TRIBUTO' ? [...base, 'tributoLogico']
        : base
    if (!CLASIFICACIONES_PIE_PERFIL.includes(clasificacion) || !clavesExactas(concepto, claves)) {
      rechazar('PIE_INVALIDO', [ruta])
    }
    const etiqueta = normalizarEncabezado(concepto.etiqueta)
    if (etiqueta === '' || typeof concepto.requerido !== 'boolean') rechazar('PIE_INVALIDO', [ruta])
    if (etiquetas.has(etiqueta)) rechazar('PIE_INVALIDO', [`${ruta}:etiqueta duplicada`])
    etiquetas.add(etiqueta)
    if (clasificacion === 'ESTRUCTURAL') {
      if (!SEMANTICAS_PIE.includes(concepto.conceptoEstructural)
        || estructurales.has(concepto.conceptoEstructural)) rechazar('PIE_INVALIDO', [ruta])
      estructurales.add(concepto.conceptoEstructural)
      return { clasificacion, etiqueta, requerido: concepto.requerido, conceptoEstructural: concepto.conceptoEstructural }
    }
    if (clasificacion === 'TRIBUTO') {
      // Clave lógica textual (no un ID): la resolución al tributo SES de cada empresa es posterior.
      if (typeof concepto.tributoLogico !== 'string' || !/^[A-Z][A-Z0-9_]{0,59}$/.test(concepto.tributoLogico)) {
        rechazar('PIE_INVALIDO', [`${ruta}:tributoLogico`])
      }
      return { clasificacion, etiqueta, requerido: concepto.requerido, tributoLogico: concepto.tributoLogico }
    }
    return { clasificacion, etiqueta, requerido: concepto.requerido }
  })
  return { conceptos }
}

// Encabezados que el perfil necesita para operar: los declarados como requeridos y TODOS los que
// usan sus reglas económicas o su estrategia de cantidad, aunque se hayan declarado opcionales.
// La columna sintética de descuentos asociados no es una columna del documento y se excluye.
export const referenciasOperacionalesPerfil = (perfil) => {
  const referencias = new Map()
  const agregar = (encabezado, motivo) => {
    if (encabezado === CLAVE_DESCUENTO_ASOCIADO) return
    referencias.set(encabezado, [...(referencias.get(encabezado) ?? []), motivo])
  }
  for (const columna of perfil.columnas) if (columna.requerida) agregar(columna.encabezado, 'DECLARADA_REQUERIDA')
  for (const destino of DESTINOS_REGLA) {
    for (const encabezado of new Set(encabezadosReferenciadosPorRegla(perfil.reglas[destino]))) {
      agregar(encabezado, destino)
    }
  }
  if (perfil.cantidad.columnaUnidadesPorPresentacion !== null) {
    agregar(perfil.cantidad.columnaUnidadesPorPresentacion, 'CANTIDAD')
  }
  return referencias
}

export const validarYNormalizarPerfil = (entrada) => {
  if (!objetoPlano(entrada)) rechazar('ESTRUCTURA_INVALIDA', ['perfil'])
  const prohibidos = detectarCamposProhibidos(entrada)
  if (prohibidos.length > 0) rechazar('CAMPO_PROHIBIDO', prohibidos)
  if (entrada.version !== VERSION_CONTRATO_INTERPRETACION_FACTURA) {
    rechazar('VERSION_NO_SOPORTADA', [String(entrada.version)])
  }
  const claves = ['asociacionRenglones', 'cantidad', 'categoria', 'columnas', 'pie', 'proveedor', 'reglas', 'version']
  if (!clavesExactas(entrada, claves) && !clavesExactas(entrada, [...claves, 'pieV2'])) rechazar('ESTRUCTURA_INVALIDA', ['claves'])
  if (entrada.categoria !== CATEGORIA_FACTURA) rechazar('CATEGORIA_NO_SOPORTADA', [String(entrada.categoria)])
  if (!clavesExactas(entrada.proveedor, ['cuit'])) rechazar('PROVEEDOR_INVALIDO', ['estructura'])
  const cuit = normalizarCuit(entrada.proveedor.cuit)
  if (cuit === null) rechazar('PROVEEDOR_INVALIDO', ['cuit'])
  if (!clavesExactas(entrada.asociacionRenglones, ['estrategia'])
    || !ESTRATEGIAS_ASOCIACION_RENGLONES.includes(entrada.asociacionRenglones.estrategia)) {
    rechazar('ASOCIACION_INVALIDA', ['estrategia'])
  }

  const columnas = normalizarColumnas(entrada.columnas)
  // Ausente o null: sección no aprendida; se omite para que el hash de los perfiles anteriores no cambie.
  let pieV2 = null
  if (entrada.pieV2 != null) {
    try {
      pieV2 = normalizarSeccionPieV2Perfil(entrada.pieV2)
    } catch (error) {
      if (error instanceof PieV2PerfilInvalidoError) rechazar('PIE_V2_INVALIDO', error.motivos)
      throw error
    }
  }
  return congelarProfundo({
    version: VERSION_CONTRATO_INTERPRETACION_FACTURA,
    categoria: CATEGORIA_FACTURA,
    proveedor: { cuit },
    columnas,
    cantidad: normalizarCantidad(entrada.cantidad, columnas),
    reglas: normalizarReglas(entrada.reglas, columnas, entrada.asociacionRenglones.estrategia),
    asociacionRenglones: { estrategia: entrada.asociacionRenglones.estrategia },
    pie: normalizarPie(entrada.pie),
    ...(pieV2 === null ? {} : { pieV2 }),
  })
}

// Serialización canónica (claves ordenadas) y hash SHA-256 de un perfil ya normalizado. Columnas y
// conceptos del pie se ordenan por su identidad, de modo que el mismo conocimiento produce el mismo
// hash aunque se haya aprendido de documentos con otro orden.
const canonico = (valor) => {
  if (Array.isArray(valor)) return valor.map(canonico)
  if (objetoPlano(valor)) {
    return Object.fromEntries(Object.keys(valor).sort().map((clave) => [clave, canonico(valor[clave])]))
  }
  return valor
}
export const serializarPerfilCanonico = (perfil) => JSON.stringify(canonico({
  ...perfil,
  columnas: [...perfil.columnas].sort((a, b) => a.encabezado.localeCompare(b.encabezado)),
  pie: perfil.pie === null
    ? null
    : { conceptos: [...perfil.pie.conceptos].sort((a, b) => a.etiqueta.localeCompare(b.etiqueta)) },
}))
export const hashCanonicoPerfil = (perfil) => createHash('sha256').update(serializarPerfilCanonico(perfil)).digest('hex')
