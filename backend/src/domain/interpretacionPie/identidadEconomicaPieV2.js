import { decimalAString6, decimalDesde } from '../../utils/decimalCompras.js'
import { CONCEPTOS_NETO_PIE_V2 } from './contratoPieV2.js'
import { medioUltimoDigito } from './observacionesPieV2.js'

// Identidad económica del pie v2. Dos ecuaciones separadas, para que nada se cuente dos veces:
//
// E1 (QUÉ SE REGISTRA) — el total ancla es la suma de lo que SES registra, cada término UNA vez:
//   TOTAL_ancla = netoSes + ivaSes + Σ tributos de línea registrados (por destino)
//                 + Σ tributos globales COMPONENTE
//   `netoSes` es SIEMPRE el neto sin IVA y sin ningún tributo (de línea ni global). Los CONTROL y
//   los INFORMATIVO no aportan. `incluye` NO interviene en E1.
//
// E2 (QUÉ REPRESENTA CADA COMPONENTE IMPRESO) — explica la composición del importe impreso:
//   Σ NETO_x impresos = netoSes[x] + Σ tributos de línea declarados en `incluye`
//   Σ IVA impreso (por alícuota, o total si se informa sin alícuota) = IVA SES correspondiente
//   Un tributo global COMPONENTE es él mismo (no tiene contraparte en el detalle).
//   Cada destino de línea puede figurar en el `incluye` de un solo componente.
//
// Las tolerancias del lado SES (`detalle.tolerancias`) las provee el llamador con la derivación
// documental vigente; este módulo agrega el medio último dígito de cada importe impreso.

const cero = () => decimalDesde('0')
const sumar = (valores) => valores.reduce((total, valor) => total.plus(valor), cero())

const resultadoEcuacion = ({ calculado, impreso, tolerancia }) => {
  const diferencia = calculado.minus(impreso).abs()
  return {
    resultado: diferencia.isZero() ? 'EXACTA' : diferencia.lte(tolerancia) ? 'DENTRO_DE_TOLERANCIA' : 'FUERA_DE_TOLERANCIA',
    calculado: decimalAString6(calculado),
    impreso: decimalAString6(impreso),
    diferencia: decimalAString6(diferencia),
    tolerancia: decimalAString6(tolerancia),
  }
}

const alicuotaCanonica = (alicuota) => decimalAString6(alicuota)

// `completa`: todas las observaciones con importe están resueltas. Si no lo están, una ecuación
// que no cierra queda PENDIENTE (falta evidencia decidida), no incoherente.
export const evaluarIdentidadEconomicaPieV2 = ({ componentes, ancla, detalle, completa = true, diagnostico }) => {
  const noCierra = (codigo, mensaje, ids) => (completa
    ? diagnostico.incoherencia(codigo, mensaje, ids)
    : diagnostico.pendiente('IDENTIDAD_INCOMPLETA', `${mensaje} (hay observaciones sin resolver)`, ids))
  const tolerancias = {
    neto: decimalDesde(detalle.tolerancias.neto),
    iva: decimalDesde(detalle.tolerancias.iva),
    tributosLinea: decimalDesde(detalle.tolerancias.tributosLinea),
  }
  const netoSesPorNaturaleza = Object.fromEntries(CONCEPTOS_NETO_PIE_V2.map((naturaleza) => [
    naturaleza, decimalDesde(detalle.netoSes?.[naturaleza] ?? '0'),
  ]))
  const tributosLinea = new Map((detalle.tributosLinea ?? []).map(({ destino, importe }) => [destino, decimalDesde(importe)]))
  const ivaSes = (detalle.ivaSes ?? []).map(({ alicuota, importe }) => ({ alicuota: alicuotaCanonica(alicuota), importe: decimalDesde(importe) }))

  // ── E2 ──
  const e2 = []
  const destinoIncluidoEn = new Map()
  for (const naturaleza of CONCEPTOS_NETO_PIE_V2) {
    const delConcepto = componentes.filter(({ decision }) => decision.concepto === naturaleza)
    if (delConcepto.length === 0) continue
    const incluidos = []
    for (const componente of delConcepto) {
      for (const destino of componente.decision.incluye) {
        if (destinoIncluidoEn.has(destino)) {
          diagnostico.incoherencia('INCLUYE_DUPLICADO', `El tributo de línea ${destino} figura incluido en más de un componente`, [destinoIncluidoEn.get(destino), componente.id])
          continue
        }
        if (!tributosLinea.has(destino) || tributosLinea.get(destino).isZero()) {
          diagnostico.incoherencia('INCLUYE_DESTINO_NO_REGISTRADO', `El componente ${componente.id} incluye ${destino}, que no se registra por renglón`, [componente.id])
          continue
        }
        destinoIncluidoEn.set(destino, componente.id)
        incluidos.push(destino)
      }
    }
    const impreso = sumar(delConcepto.map(({ valorNumerico }) => decimalDesde(valorNumerico)))
    const calculado = netoSesPorNaturaleza[naturaleza].plus(sumar(incluidos.map((destino) => tributosLinea.get(destino))))
    const tolerancia = sumar(delConcepto.map(({ escala }) => medioUltimoDigito(escala)))
      .plus(tolerancias.neto)
      .plus(incluidos.length > 0 ? tolerancias.tributosLinea : cero())
    e2.push({ clave: naturaleza, ids: delConcepto.map(({ id }) => id), incluye: incluidos, ...resultadoEcuacion({ calculado, impreso, tolerancia }) })
  }

  const componentesIva = componentes.filter(({ decision }) => decision.concepto === 'IVA')
  const sinAlicuota = componentesIva.filter(({ decision }) => decision.alicuotaIva == null)
  if (sinAlicuota.length > 0 && componentesIva.length > 1) {
    diagnostico.incoherencia('IVA_COMPONENTES_MIXTOS', 'Un IVA informado sin alícuota no puede convivir con otros componentes de IVA', componentesIva.map(({ id }) => id))
  } else if (sinAlicuota.length === 1) {
    const [componente] = sinAlicuota
    e2.push({
      clave: 'IVA', ids: [componente.id], incluye: [],
      ...resultadoEcuacion({
        calculado: sumar(ivaSes.map(({ importe }) => importe)),
        impreso: decimalDesde(componente.valorNumerico),
        tolerancia: tolerancias.iva.plus(medioUltimoDigito(componente.escala)),
      }),
    })
  } else {
    const porAlicuota = new Map()
    for (const componente of componentesIva) {
      const alicuota = alicuotaCanonica(componente.decision.alicuotaIva)
      porAlicuota.set(alicuota, [...(porAlicuota.get(alicuota) ?? []), componente])
    }
    for (const [alicuota, delaAlicuota] of porAlicuota) {
      const ses = ivaSes.filter((fila) => fila.alicuota === alicuota)
      e2.push({
        clave: `IVA:${alicuota}`, ids: delaAlicuota.map(({ id }) => id), incluye: [],
        ...resultadoEcuacion({
          calculado: sumar(ses.map(({ importe }) => importe)),
          impreso: sumar(delaAlicuota.map(({ valorNumerico }) => decimalDesde(valorNumerico))),
          tolerancia: tolerancias.iva.plus(sumar(delaAlicuota.map(({ escala }) => medioUltimoDigito(escala)))),
        }),
      })
    }
  }
  for (const ecuacion of e2) {
    if (ecuacion.resultado === 'FUERA_DE_TOLERANCIA') {
      noCierra('COMPONENTE_NO_EXPLICADO',
        `${ecuacion.clave} impreso ${ecuacion.impreso} no coincide con SES ${ecuacion.calculado} (diferencia ${ecuacion.diferencia}, tolerancia ${ecuacion.tolerancia})`, ecuacion.ids)
    }
  }

  // ── E1 ──
  if (ancla == null) return { e1: null, e2 }
  const globales = componentes.filter(({ decision }) => decision.concepto === 'TRIBUTO')
  const terminos = {
    netoSes: sumar(Object.values(netoSesPorNaturaleza)),
    ivaSes: sumar(ivaSes.map(({ importe }) => importe)),
    tributosLinea: sumar([...tributosLinea.values()]),
    tributosGlobales: sumar(globales.map(({ valorNumerico }) => decimalDesde(valorNumerico))),
  }
  const calculado = terminos.netoSes.plus(terminos.ivaSes).plus(terminos.tributosLinea).plus(terminos.tributosGlobales)
  const tolerancia = tolerancias.neto.plus(tolerancias.iva).plus(tolerancias.tributosLinea)
    .plus(sumar(globales.map(({ escala }) => medioUltimoDigito(escala))))
    .plus(medioUltimoDigito(ancla.escala))
  const e1 = {
    anclaId: ancla.id,
    terminos: {
      netoSes: decimalAString6(terminos.netoSes),
      ivaSes: decimalAString6(terminos.ivaSes),
      tributosLinea: Object.fromEntries([...tributosLinea].map(([destino, importe]) => [destino, decimalAString6(importe)])),
      tributosGlobales: decimalAString6(terminos.tributosGlobales),
    },
    origenTributosGlobales: globales.map(({ id }) => id),
    ...resultadoEcuacion({ calculado, impreso: decimalDesde(ancla.valorNumerico), tolerancia }),
  }
  // E1 sólo usa del pie impreso el ancla y los tributos globales (neto e IVA son los de SES; su versión
  // impresa la verifica E2): son las observaciones que participan y en las que se localiza el desvío.
  if (e1.resultado === 'FUERA_DE_TOLERANCIA') {
    noCierra('IDENTIDAD_NO_CIERRA',
      `El total ancla ${e1.impreso} no es la suma de lo que se registraría ${e1.calculado} (diferencia ${e1.diferencia}, tolerancia ${e1.tolerancia})`,
      [ancla.id, ...globales.map(({ id }) => id)])
  }
  return { e1, e2 }
}
