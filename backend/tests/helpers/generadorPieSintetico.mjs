import { prepararObservacionesPieV2 } from '../../src/domain/interpretacionPie/observacionesPieV2.js'

// Generador de pies de factura SINTÉTICOS para el contrato v2. No representa a ningún proveedor:
// las etiquetas son cadenas aleatorias (semilla propia, independiente de los importes) y los
// importes se generan en centavos enteros, de modo que cada escenario es exactamente coherente.
// Devuelve la entrada del verificador, una respuesta de IA coherente y los ids por rol, para que
// cada prueba altere sólo lo que quiere probar.

export const crearAzar = (semilla) => {
  let estado = semilla >>> 0
  return () => {
    estado = (estado + 0x6D2B79F5) >>> 0
    let t = estado
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const entero = (azar, min, max) => min + Math.floor(azar() * (max - min + 1))
const elegir = (azar, lista) => lista[Math.floor(azar() * lista.length)]

export const etiquetaAleatoria = (azar) => {
  const letras = 'abcdefghijklmnopqrstuvwxyz'
  const palabras = entero(azar, 1, 4)
  return Array.from({ length: palabras }, () => Array.from({ length: entero(azar, 2, 9) }, () => letras[entero(azar, 0, 25)]).join(''))
    .join(' ')
    .replace(/^./, (inicial) => inicial.toUpperCase())
}

// Centavos enteros → texto decimal y texto impreso con separadores (miles con punto, coma decimal).
export const decimal2 = (centavos) => {
  const signo = centavos < 0 ? '-' : ''
  const absoluto = Math.abs(centavos)
  return `${signo}${Math.floor(absoluto / 100)}.${String(absoluto % 100).padStart(2, '0')}`
}
export const impreso2 = (centavos) => {
  const [enteros, fraccion] = decimal2(Math.abs(centavos)).split('.')
  return `${centavos < 0 ? '-' : ''}${enteros.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${fraccion}`
}
const decimal6 = (centavos) => `${decimal2(centavos)}0000`

const JURISDICCIONES = ['AR-B', 'AR-C', 'AR-X', 'AR-S', 'AR-M', 'AR-T']

// Catálogo tributario local SINTÉTICO: tributos 1..1000 y una clase de cálculo por rol (dato del
// catálogo, no constante del dominio).
export const catalogoSintetico = () => ({
  tributos: Array.from({ length: 1000 }, (_, indice) => indice + 1),
  roles: [{ tributosRolesID: 1, clase: 'IMPUESTO' }, { tributosRolesID: 2, clase: 'PERCEPCION' }, { tributosRolesID: 3, clase: 'RETENCION' }],
})
// Configuración automática sintética con su origen.
export const configuracionSintetica = (identidadTributaria, tributoSesId, { tributosRolesID = 2, id = tributoSesId, fuente = 'IDENTIDAD_EMPRESA' } = {}) => ({
  identidadTributaria, tributoSesId, tributosRolesID, origenConfiguracion: { fuente, id, updatedAt: null },
})
const DESTINOS = ['IMP_INTERNO', 'ICL', 'IDC']

const decision = (campos) => ({
  rol: 'INFORMATIVO', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null, explicacion: 'sintético', ...campos,
})
const operacion = (campos) => ({ tipo: null, objetivo: null, sumandos: [], columnas: [], ...campos })

// Opciones (todas opcionales):
//   renglones          cantidad de renglones del detalle
//   alicuotas          alícuotas de IVA usadas por los renglones (texto con 6 decimales)
//   desgloseIva        imprime un IVA por alícuota (+ total de IVA como control); si no, un IVA sin alícuota
//   tributosLinea      destinos de tributo por renglón registrados, cada uno en su columna
//   netoIncluye        destinos que el neto impreso ya contiene (composición explicada por `incluye`)
//   resumenTributos    imprime un resumen de los tributos de línea (control SUMA_COLUMNAS)
//   percepciones       cantidad de percepciones globales (componentes tributo)
//   montoPercepcion    centavos fijos para todas las percepciones (por defecto, aleatorio)
//   repeticionesTotal  cantidad de repeticiones impresas del total (controles contra el ancla)
//   informativos       observaciones con número sin efecto económico
//   sinImporte         observaciones sin importe
//   legacyResumen      el resumen también figura como tributo global legacy
//   legacyPercepciones las percepciones figuran como tributos globales legacy (por defecto, sí)
//   semillaEtiquetas   semilla de las etiquetas (independiente de los importes)
//   barajar            orden de lectura aleatorio de las observaciones
export const generarEscenarioPie = (opciones = {}, semilla = 1) => {
  const {
    renglones: cantidadRenglones = 3,
    alicuotas = ['21.000000'],
    desgloseIva = true,
    tributosLinea = ['ICL', 'IDC'],
    netoIncluye = [],
    resumenTributos = tributosLinea.length > 0,
    percepciones = 1,
    montoPercepcion = null,
    repeticionesTotal = 1,
    informativos = 1,
    sinImporte = 1,
    legacyResumen = true,
    legacyPercepciones = true,
    semillaEtiquetas = semilla + 1000,
    barajar = true,
  } = opciones
  const azar = crearAzar(semilla)
  const azarEtiquetas = crearAzar(semillaEtiquetas)
  const columnaDe = Object.fromEntries(tributosLinea.map((destino, indice) => [destino, 10 + indice]))

  const renglones = Array.from({ length: cantidadRenglones }, (_, indice) => {
    const neto = entero(azar, 10_000, 900_000_000)
    const alicuota = alicuotas[indice % alicuotas.length]
    const puntosBasicos = Math.round(Number(alicuota) * 100)
    const iva = Math.round((neto * puntosBasicos) / 10_000)
    const tributos = Object.fromEntries(tributosLinea.map((destino) => [destino, entero(azar, 100, 90_000_000)]))
    return { numeroLinea: indice + 1, neto, alicuota, iva, tributos }
  })
  const suma = (valores) => valores.reduce((total, valor) => total + valor, 0)
  const netoSes = suma(renglones.map(({ neto }) => neto))
  // Sólo las alícuotas usadas por algún renglón (un IVA en cero no se imprime: sería una observación sin importe).
  const ivaPorAlicuota = new Map(alicuotas
    .map((alicuota) => [alicuota, suma(renglones.filter((r) => r.alicuota === alicuota).map(({ iva }) => iva))])
    .filter(([, importe]) => importe > 0))
  const tributoLineaTotal = Object.fromEntries(tributosLinea.map((destino) => [destino, suma(renglones.map(({ tributos }) => tributos[destino]))]))
  const montosPercepcion = Array.from({ length: percepciones }, () => montoPercepcion ?? entero(azar, 100, 50_000_000))
  const netoImpreso = netoSes + suma(netoIncluye.map((destino) => tributoLineaTotal[destino]))
  const ivaTotal = suma([...ivaPorAlicuota.values()])
  const total = netoSes + ivaTotal + suma(Object.values(tributoLineaTotal)) + suma(montosPercepcion)

  // Observaciones (sin ids todavía): { clave, valor (centavos | null), texto }.
  const plan = []
  plan.push({ clave: 'neto', valor: netoImpreso })
  if (desgloseIva) {
    for (const [alicuota, importe] of ivaPorAlicuota) plan.push({ clave: `iva:${alicuota}`, valor: importe })
    plan.push({ clave: 'totalIva', valor: ivaTotal })
  } else {
    plan.push({ clave: 'ivaUnico', valor: ivaTotal })
  }
  if (resumenTributos) plan.push({ clave: 'resumenTributos', valor: suma(Object.values(tributoLineaTotal)) })
  montosPercepcion.forEach((monto, indice) => plan.push({ clave: `percepcion:${indice}`, valor: monto }))
  plan.push({ clave: 'total', valor: total })
  for (let indice = 0; indice < repeticionesTotal; indice += 1) plan.push({ clave: `repeticionTotal:${indice}`, valor: total })
  for (let indice = 0; indice < informativos; indice += 1) plan.push({ clave: `informativo:${indice}`, valor: entero(azar, 100, 99_999) * 100 })
  for (let indice = 0; indice < sinImporte; indice += 1) plan.push({ clave: `sinImporte:${indice}`, valor: null, texto: etiquetaAleatoria(azarEtiquetas) })
  if (barajar) {
    for (let indice = plan.length - 1; indice > 0; indice -= 1) {
      const otro = Math.floor(azar() * (indice + 1))
      ;[plan[indice], plan[otro]] = [plan[otro], plan[indice]]
    }
  }
  const conceptosPieObservados = plan.map((item, indice) => ({
    orden: indice + 1,
    etiquetaObservada: etiquetaAleatoria(azarEtiquetas),
    valorObservado: item.valor == null ? (item.texto ?? null) : impreso2(item.valor),
    valorDecimal: item.valor == null ? null : decimal2(item.valor),
    semantica: null,
  }))
  const { observaciones } = prepararObservacionesPieV2(conceptosPieObservados)
  const idPorOrden = new Map(observaciones.map(({ orden, id }) => [orden, id]))
  const ids = Object.fromEntries(plan.map((item, indice) => [item.clave, idPorOrden.get(indice + 1)]))
  const idsIva = [...ivaPorAlicuota.keys()].map((alicuota) => ids[`iva:${alicuota}`])

  const identidades = montosPercepcion.map((_, indice) => ({ clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: JURISDICCIONES[indice % JURISDICCIONES.length] }))
  const decisionPorClave = (clave) => {
    if (clave === 'neto') return decision({ rol: 'COMPONENTE', concepto: 'NETO_GRAVADO', incluye: [...netoIncluye] })
    if (clave.startsWith('iva:')) return decision({ rol: 'COMPONENTE', concepto: 'IVA', alicuotaIva: clave.slice(4) })
    if (clave === 'totalIva') return decision({ rol: 'CONTROL', concepto: 'IVA', operacion: operacion({ tipo: 'SUMA_OBSERVACIONES', sumandos: idsIva }) })
    if (clave === 'ivaUnico') return decision({ rol: 'COMPONENTE', concepto: 'IVA' })
    if (clave === 'resumenTributos') {
      return decision({ rol: 'CONTROL', concepto: 'TRIBUTO', operacion: operacion({ tipo: 'SUMA_COLUMNAS', columnas: tributosLinea.map((destino) => columnaDe[destino]) }) })
    }
    if (clave.startsWith('percepcion:')) return decision({ rol: 'COMPONENTE', concepto: 'TRIBUTO', identidadTributaria: identidades[Number(clave.split(':')[1])] })
    if (clave === 'total') return decision({ rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE' })
    if (clave.startsWith('repeticionTotal:')) {
      return decision({ rol: 'CONTROL', concepto: 'TOTAL_COMPROBANTE', operacion: operacion({ tipo: 'IGUAL_A_OBSERVACION', objetivo: ids.total }) })
    }
    if (clave.startsWith('informativo:')) return decision({ rol: 'INFORMATIVO' })
    return null
  }
  const respuestaIA = {
    estado: 'RESUELTO',
    requiereOperador: false,
    observaciones: plan
      .filter(({ valor }) => valor != null)
      .map(({ clave }) => ({ id: ids[clave], ...decisionPorClave(clave) })),
    ambiguedades: [],
  }

  const documento = {
    conceptosPieObservados,
    totalesExtraidos: { netoGravado: decimal2(netoImpreso), netoNoGravado: null, exento: null, iva: decimal2(ivaTotal), total: decimal2(total) },
    ivaExtraido: [...ivaPorAlicuota].map(([alicuota, importe]) => ({ alicuota, baseImponible: null, importe: decimal2(importe) })),
    tributosGlobalesExtraidos: [
      ...(legacyPercepciones ? montosPercepcion.map((monto) => ({ codigoObservado: null, descripcionObservada: etiquetaAleatoria(azarEtiquetas), importe: decimal2(monto) })) : []),
      ...(resumenTributos && legacyResumen
        ? [{ codigoObservado: null, descripcionObservada: etiquetaAleatoria(azarEtiquetas), importe: decimal2(suma(Object.values(tributoLineaTotal))) }]
        : []),
    ],
  }
  const detalle = {
    columnas: tributosLinea.map((destino) => ({ ordenColumna: columnaDe[destino], encabezado: etiquetaAleatoria(azarEtiquetas), magnitud: 'TOTAL_LINEA' })),
    renglones: renglones.map(({ numeroLinea, tributos }) => ({
      numeroLinea,
      cantidadDocumental: '1.000000',
      cantidadSes: '1.000000',
      celdas: tributosLinea.map((destino) => ({ ordenColumna: columnaDe[destino], valorImpreso: impreso2(tributos[destino]), valorNumerico: decimal2(tributos[destino]) })),
    })),
    netoSes: { NETO_GRAVADO: decimal6(netoSes), NETO_NO_GRAVADO: '0.000000', EXENTO: '0.000000' },
    ivaSes: [...ivaPorAlicuota].map(([alicuota, importe]) => ({ alicuota, importe: decimal6(importe) })),
    tributosLinea: tributosLinea.map((destino) => ({ destino, importe: decimal6(tributoLineaTotal[destino]) })),
    tolerancias: { neto: '0.010000', iva: '0.010000', tributosLinea: '0.010000' },
  }
  const configuracionTributos = identidades.map((identidadTributaria, indice) => configuracionSintetica(identidadTributaria, 100 + indice))
  return {
    entrada: {
      contexto: { documentoId: 'doc-sintetico', versionDatos: '1' },
      documento,
      detalle,
      configuracionTributos,
      catalogoTributario: catalogoSintetico(),
      decisiones: { ia: respuestaIA, operador: [], resolucionesTributariasOperador: [] },
    },
    ids,
    montos: { netoSes, netoImpreso, ivaTotal, tributoLineaTotal, montosPercepcion, total },
    columnaDe,
  }
}

// Atajos para alterar una entrada sin mutar la original.
export const conRespuesta = (entrada, transformar) => {
  const copia = structuredClone(entrada)
  copia.decisiones.ia = transformar(copia.decisiones.ia)
  return copia
}
export const conDecisionIA = (entrada, id, cambios) => conRespuesta(entrada, (ia) => ({
  ...ia,
  observaciones: ia.observaciones.map((item) => (item.id === id ? { ...item, ...cambios } : item)),
}))
export const codigos = (lista) => lista.map(({ codigo }) => codigo)
