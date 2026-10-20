import { createHash } from 'node:crypto'

import {
  CATEGORIA_FACTURA,
  InterpretacionFacturaError,
  LETRAS_FACTURA_EN_ALCANCE,
  VERSION_CONTRATO_INTERPRETACION_FACTURA,
  normalizarCuit,
  normalizarEncabezado,
  objetoPlano,
} from './normalizacion.js'
import { columnaTieneDatos, columnasDetalleDocumento, conceptosPieDocumento } from './documento.js'
import { referenciasOperacionalesPerfil, validarYNormalizarPerfil } from './perfil.js'

export const ESTADOS_COMPATIBILIDAD = Object.freeze({
  COMPATIBLE: 'COMPATIBLE',
  INCOMPATIBLE: 'INCOMPATIBLE',
  AMBIGUO: 'AMBIGUO',
  VERSION_NO_SOPORTADA: 'VERSION_NO_SOPORTADA',
})
// Estado de una sección que el perfil no aprendió (sólo el pie puede faltar).
export const SECCION_NO_APRENDIDA = 'NO_APRENDIDO'

// ── Alcance: sólo Facturas A/B/C. NC, ND, Remito, notas internas y otros quedan fuera. ──
export const evaluarAlcanceDocumento = (datos) => {
  const tipo = datos?.tipoDocumento
  if (tipo?.categoriaExtraida !== CATEGORIA_FACTURA) {
    return { enAlcance: false, motivo: 'CATEGORIA_NO_FACTURA' }
  }
  if (!LETRAS_FACTURA_EN_ALCANCE.includes(tipo.letraExtraida)) {
    return { enAlcance: false, motivo: 'LETRA_FUERA_DE_ALCANCE' }
  }
  // Un tipo SES ya resuelto que no sea Factura de compra (por ejemplo una nota interna) queda fuera.
  if (typeof tipo.codigoSesResuelto === 'string' && !tipo.codigoSesResuelto.startsWith('FacCmp_')) {
    return { enAlcance: false, motivo: 'TIPO_SES_NO_FACTURA' }
  }
  return { enAlcance: true, motivo: null }
}

export const cuitDelDocumento = (datos) => normalizarCuit(datos?.proveedorExtraido?.cuit)
  ?? normalizarCuit(datos?.proveedorExtraido?.cuitObservado)

// Etiquetas del pie observadas (con indicación de materialidad) desde ambas proyecciones del
// contrato actual: conceptosPieObservados y los tributos posicionales globales/totales.
const etiquetasPie = (datos) => {
  const observadas = (Array.isArray(datos?.conceptosPieObservados) ? datos.conceptosPieObservados : [])
    .map((concepto) => ({
      fuente: 'OBSERVADO',
      etiqueta: normalizarEncabezado(concepto?.etiquetaObservada),
      material: typeof concepto?.valorDecimal === 'string' && /[1-9]/.test(concepto.valorDecimal),
      referencia: concepto?.orden ?? null,
    }))
  const tributos = conceptosPieDocumento(datos)
    .filter((concepto) => concepto.conceptoEstructural === null)
    .map((concepto) => ({
      fuente: 'TRIBUTO',
      etiqueta: concepto.etiqueta,
      material: concepto.material,
      referencia: concepto.claveConcepto,
    }))
  return { observadas, tributos }
}

// ── Descriptor y firma estructural ──
// Sólo encabezados y etiquetas normalizados, categoría, CUIT y versión del contrato. No contiene
// importes, cantidades, número de comprobante, renglones, artículos ni orden de filas o columnas.
// La firma es un INDICIO (optimización de búsqueda y auditoría), no una identidad ni una prueba de
// compatibilidad: un concepto opcional que aparece o desaparece la cambia sin afectar la
// compatibilidad, que siempre decide `evaluarCompatibilidadPerfil`.
export const describirEstructuraDocumento = (datos) => {
  const { observadas, tributos } = etiquetasPie(datos)
  return {
    version: VERSION_CONTRATO_INTERPRETACION_FACTURA,
    categoria: datos?.tipoDocumento?.categoriaExtraida === CATEGORIA_FACTURA ? CATEGORIA_FACTURA : null,
    cuit: cuitDelDocumento(datos),
    columnas: columnasDetalleDocumento(datos)
      .map((columna) => columna.encabezado)
      .filter((encabezado) => encabezado !== '')
      .sort(),
    pie: [...new Set([...observadas, ...tributos].map((item) => item.etiqueta).filter((etiqueta) => etiqueta !== ''))]
      .sort(),
  }
}

const firmar = (estructura) => createHash('sha256').update(JSON.stringify(estructura)).digest('hex')

export const calcularFirmaEstructuralPerfil = (perfil) => firmar({
  version: perfil.version,
  categoria: perfil.categoria,
  cuit: perfil.proveedor.cuit,
  columnas: perfil.columnas.map((columna) => columna.encabezado).sort(),
  pie: (perfil.pie?.conceptos ?? []).map((concepto) => concepto.etiqueta).sort(),
})

export const calcularFirmaEstructuralDocumento = (datos) => firmar(describirEstructuraDocumento(datos))

// Contexto de búsqueda PORTABLE (el único que puede recibir una fuente global): identidad del
// proveedor y estructura normalizada, sin ningún dato comercial del documento.
export const construirContextoBusquedaPortable = (datos) => {
  const descriptor = describirEstructuraDocumento(datos)
  return {
    version: descriptor.version,
    categoria: CATEGORIA_FACTURA,
    cuit: descriptor.cuit,
    firma: firmar(descriptor),
    estructura: { columnas: descriptor.columnas, pie: descriptor.pie },
  }
}

const resultado = (estado, motivos, extra = {}) => ({ estado, motivos, columnas: {}, ...extra })

// Resuelve cada columna del perfil (clave lógica = encabezado normalizado) contra el documento.
export const resolverColumnasPerfil = (perfil, datos) => {
  const delDocumento = columnasDetalleDocumento(datos).filter((columna) => columna.encabezado !== '')
  const resueltas = {}
  const faltantes = []
  const ambiguas = []
  for (const columna of perfil.columnas) {
    const coincidencias = delDocumento.filter((item) => item.encabezado === columna.encabezado)
    if (coincidencias.length === 1) {
      resueltas[columna.encabezado] = {
        ordenColumna: coincidencias[0].ordenColumna,
        encabezadoObservado: coincidencias[0].encabezadoObservado,
      }
    } else if (coincidencias.length > 1) {
      ambiguas.push({ encabezado: columna.encabezado, ordenes: coincidencias.map((item) => item.ordenColumna) })
    } else {
      faltantes.push(columna.encabezado)
    }
  }
  return { resueltas, faltantes, ambiguas }
}

// Chequeo determinístico y estructurado. Acepta la definición cruda: valida versión y forma antes
// de comparar. Severidad: VERSION_NO_SOPORTADA > INCOMPATIBLE > AMBIGUO > COMPATIBLE.
//
// Además del estado global informa `secciones`:
//   estructura  alcance, CUIT, columnas (faltantes, ambiguas, sin encabezado y no declaradas): de ella
//               dependen columnas, cantidad, reglas y asociación de renglones;
//   pie         conceptos del pie (requeridos ausentes, ambiguos, no declarados o sin etiqueta), o
//               NO_APRENDIDO si el perfil no tiene sección de pie.
// El estado global combina ambas; con la sección de pie no aprendida es el de la estructura (un pie
// ausente del perfil no vuelve incompatible la estructura ni aplica ningún pie).
export const evaluarCompatibilidadPerfil = (perfilCrudo, datos) => {
  if (!objetoPlano(perfilCrudo) || perfilCrudo.version !== VERSION_CONTRATO_INTERPRETACION_FACTURA) {
    return resultado(ESTADOS_COMPATIBILIDAD.VERSION_NO_SOPORTADA, [{
      codigo: 'VERSION_NO_SOPORTADA',
      detalle: String(objetoPlano(perfilCrudo) ? perfilCrudo.version : null),
    }])
  }
  let perfil
  try {
    perfil = validarYNormalizarPerfil(perfilCrudo)
  } catch (error) {
    if (!(error instanceof InterpretacionFacturaError)) throw error
    // Una referencia interna inválida, un campo prohibido o una forma inválida nunca son aplicables.
    return resultado(ESTADOS_COMPATIBILIDAD.INCOMPATIBLE, [{
      codigo: 'PERFIL_INVALIDO',
      detalle: error.codigo,
      motivos: error.motivos,
    }])
  }

  const incompatibles = []
  const ambiguos = []
  const incompatiblesPie = []
  const ambiguosPie = []

  const alcance = evaluarAlcanceDocumento(datos)
  if (!alcance.enAlcance) incompatibles.push({ codigo: 'FUERA_DE_ALCANCE', detalle: alcance.motivo })

  const cuit = cuitDelDocumento(datos)
  if (cuit === null) incompatibles.push({ codigo: 'CUIT_AUSENTE', detalle: null })
  else if (cuit !== perfil.proveedor.cuit) incompatibles.push({ codigo: 'CUIT_DISTINTO', detalle: null })

  // Columnas: toda referencia operacional ausente vuelve incompatible al perfil.
  const { resueltas, faltantes, ambiguas } = resolverColumnasPerfil(perfil, datos)
  const operacionales = referenciasOperacionalesPerfil(perfil)
  for (const encabezado of faltantes) {
    if (operacionales.has(encabezado)) {
      incompatibles.push({
        codigo: 'COLUMNA_REQUERIDA_AUSENTE',
        detalle: encabezado,
        referencias: operacionales.get(encabezado),
      })
    }
  }
  for (const ambigua of ambiguas) {
    ambiguos.push({ codigo: 'COLUMNA_AMBIGUA', detalle: ambigua.encabezado, ordenes: ambigua.ordenes })
  }
  // Estructura desconocida: una columna no declarada (ni siquiera como NO_APLICA) no se ignora.
  // Una columna sin encabezado sólo se tolera si se demuestra vacía en todas las líneas; nunca se
  // identifica una columna anónima por su posición.
  const declaradas = new Set(perfil.columnas.map((columna) => columna.encabezado))
  for (const columna of columnasDetalleDocumento(datos)) {
    if (columna.encabezado === '') {
      const conDatos = columnaTieneDatos(datos, columna.ordenColumna)
      if (conDatos === true) {
        ambiguos.push({ codigo: 'COLUMNA_SIN_ENCABEZADO', detalle: columna.ordenColumna ?? null })
      } else if (conDatos === null) {
        ambiguos.push({
          codigo: 'COLUMNA_SIN_ENCABEZADO',
          detalle: columna.ordenColumna ?? null,
          motivo: 'SIN_EVIDENCIA_DE_CELDAS',
        })
      }
    } else if (!declaradas.has(columna.encabezado)) {
      ambiguos.push({ codigo: 'COLUMNA_NO_DECLARADA', detalle: columna.encabezado })
    }
  }

  // Pie: requeridos, ambigüedades y conceptos materiales no declarados, sobre ambas proyecciones
  // del contrato actual (etiquetas observadas y tributos posicionales globales/totales). Sólo si el
  // perfil aprendió la sección del pie.
  if (perfil.pie !== null) {
    const { observadas, tributos } = etiquetasPie(datos)
    const estructuralesPresentes = new Set(conceptosPieDocumento(datos)
      .map((concepto) => concepto.conceptoEstructural)
      .filter((concepto) => concepto !== null))
    for (const concepto of perfil.pie.conceptos) {
      const enObservadas = observadas.filter((item) => item.etiqueta === concepto.etiqueta).length
      const enTributos = tributos.filter((item) => item.etiqueta === concepto.etiqueta).length
      const presente = enObservadas + enTributos > 0
        || (concepto.clasificacion === 'ESTRUCTURAL' && estructuralesPresentes.has(concepto.conceptoEstructural))
      if (!presente && concepto.requerido) {
        incompatiblesPie.push({ codigo: 'PIE_REQUERIDO_AUSENTE', detalle: concepto.etiqueta })
      } else if (enObservadas > 1 || enTributos > 1) {
        ambiguosPie.push({ codigo: 'PIE_AMBIGUO', detalle: concepto.etiqueta })
      }
    }
    const etiquetasDeclaradas = new Set(perfil.pie.conceptos.map((concepto) => concepto.etiqueta))
    const noDeclaradas = new Set()
    for (const item of [...observadas, ...tributos].filter((elemento) => elemento.material)) {
      if (item.etiqueta === '') {
        ambiguosPie.push({ codigo: 'PIE_SIN_ETIQUETA', detalle: item.referencia })
      } else if (!etiquetasDeclaradas.has(item.etiqueta) && !noDeclaradas.has(item.etiqueta)) {
        noDeclaradas.add(item.etiqueta)
        ambiguosPie.push({ codigo: 'PIE_NO_DECLARADO', detalle: item.etiqueta })
      }
    }
  }

  const estadoDe = (incompatiblesSeccion, ambiguosSeccion) => (incompatiblesSeccion.length > 0
    ? ESTADOS_COMPATIBILIDAD.INCOMPATIBLE
    : ambiguosSeccion.length > 0 ? ESTADOS_COMPATIBILIDAD.AMBIGUO : ESTADOS_COMPATIBILIDAD.COMPATIBLE)
  const secciones = {
    estructura: { estado: estadoDe(incompatibles, ambiguos), motivos: [...incompatibles, ...ambiguos] },
    pie: perfil.pie === null
      ? { estado: SECCION_NO_APRENDIDA, motivos: [] }
      : { estado: estadoDe(incompatiblesPie, ambiguosPie), motivos: [...incompatiblesPie, ...ambiguosPie] },
  }
  const extra = {
    columnas: resueltas,
    perfil,
    secciones,
    firmaPerfil: calcularFirmaEstructuralPerfil(perfil),
    firmaDocumento: calcularFirmaEstructuralDocumento(datos),
  }
  const todosIncompatibles = [...incompatibles, ...incompatiblesPie]
  const todosAmbiguos = [...ambiguos, ...ambiguosPie]
  if (todosIncompatibles.length > 0) {
    return resultado(ESTADOS_COMPATIBILIDAD.INCOMPATIBLE, [...todosIncompatibles, ...todosAmbiguos], extra)
  }
  if (todosAmbiguos.length > 0) return resultado(ESTADOS_COMPATIBILIDAD.AMBIGUO, todosAmbiguos, extra)
  return resultado(ESTADOS_COMPATIBILIDAD.COMPATIBLE, [], extra)
}
