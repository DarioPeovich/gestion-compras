// Presentación de los datos registrados de un comprobante (documento 04, «Consulta individual»). Sólo formatea: no calcula importes.
import { formatearFecha, formatearNumero } from '../listado/listadoComprobantes.js'

const NOTAS_INTERNAS = ['NDInt_Cmp', 'NCInt_Cmp']

export const rotuloComprobante = (c) => `${c.tipo} ${formatearNumero(c.punto_venta, c.numero_comprobante, c.tipo_codigo)}`

export const rotuloPago = (pago) => rotuloComprobante({ ...pago, tipo: pago.anticipo ? 'Anticipo' : 'Orden de Pago', tipo_codigo: 'OrdPago' })

export const esNotaInterna = ({ tipo_codigo: codigo }) => NOTAS_INTERNAS.includes(codigo)

// Con artículos registrados; nota de débito o interna sin artículos (motivo e importe); o ingreso simplificado.
export const casoPresentacion = (comprobante) => {
  if (comprobante.items.length > 0) return 'articulos'
  return esNotaInterna(comprobante) || comprobante.tipo_codigo.startsWith('NDCmp_') ? 'ajuste' : 'simplificado'
}

// Trabaja sobre el texto persistido para no perder precisión: dos decimales como mínimo y los demás sólo si existen.
export const formatearDecimal = (valor, minimo = 2) => {
  const partes = /^(-?)(\d+)(?:\.(\d*))?$/.exec(String(valor))
  if (!partes) return String(valor)
  const [, signo, entero, fraccion = ''] = partes
  const decimales = fraccion.replace(/0+$/, '').padEnd(minimo, '0')
  return `${signo}${entero.replace(/\B(?=(\d{3})+$)/g, '.')}${decimales ? `,${decimales}` : ''}`
}

export const formatearMonto = (valor) => `$ ${formatearDecimal(valor)}`

export const esCero = (valor) => valor == null || Number(valor) === 0

// La registración es un instante (hora local del puesto); emisión y vencimiento son fechas de negocio.
export const formatearRegistracion = (instante) => new Date(instante).toLocaleString('es-AR', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
})

// Un dato ausente se omite: no se muestra como cero ni se reconstruye.
const presentes = (pares) => pares.filter(([, valor]) => valor != null && valor !== '')

export const datosDelComprobante = (c) => presentes([
  ['Fecha de emisión', c.fecha && formatearFecha(c.fecha)],
  ['Fecha de vencimiento', c.fecha_vto && formatearFecha(c.fecha_vto)],
  ['Período fiscal', !esNotaInterna(c) && c.periodo_fiscal ? c.periodo_fiscal : null],
  ['Fecha de registración', c.registrado_el && formatearRegistracion(c.registrado_el)],
  ['Registrado por', c.operador],
])

export const resumenImportes = (c) => {
  const { importes } = c
  const interna = esNotaInterna(c)
  const monto = (valor) => valor != null && formatearMonto(valor)
  return presentes([
    ...(interna ? [] : [
      ['Neto gravado', monto(importes.neto_gravado)],
      ['Neto no gravado', monto(importes.neto_no_gravado)],
      ['Neto exento', monto(importes.neto_exento)],
      ['Subtotal', monto(importes.subtotal)],
      ['IVA', monto(importes.iva_total)],
    ]),
    ['Total', monto(importes.total)],
    ['Saldo', c.fiscal && monto(importes.saldo)],
  ].map(([etiqueta, valor]) => [etiqueta, valor || null]))
}

export const nombreTributo = ({ nombre, clase, codigo }) => (
  [clase, nombre ?? `Tributo sin descripción (código ${codigo})`].filter(Boolean).join(' · ')
)

// ICL e IDC forman parte del impuesto interno: se muestran debajo de su fila. Sólo se agrupan cuando hay una única fila
// principal; sin ella quedan como están registrados. No se suman ni se calculan importes.
const COMPONENTES_IMPUESTO_INTERNO = ['ICL', 'IDC']

export const filasTributos = (tributos) => {
  const filas = tributos.map((tributo) => ({ ...tributo, etiqueta: nombreTributo(tributo), desglose: false }))
  const principales = filas.filter((fila) => fila.nombre === 'Impuesto interno')
  if (principales.length !== 1) return filas
  const componentes = COMPONENTES_IMPUESTO_INTERNO.flatMap((nombre) => filas.filter((fila) => fila.nombre === nombre))
  return filas
    .filter((fila) => !componentes.includes(fila))
    .flatMap((fila) => (fila === principales[0]
      ? [fila, ...componentes.map((item) => ({ ...item, etiqueta: `${item.nombre} · desglose`, desglose: true }))]
      : [fila]))
}
