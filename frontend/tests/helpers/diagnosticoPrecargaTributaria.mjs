const numero = (valor) => Number(valor ?? 0)
const sumar = (valores) => valores.reduce((total, valor) => total + numero(valor), 0)
const redondear3 = (valor) => Math.round(valor * 1000) / 1000
const diferencia = (documental, calculado) => redondear3(documental - calculado)

const codigo = (tributo) => String(tributo?.codigoObservado ?? '').trim().toUpperCase()

export const diagnosticarPrecargaTributaria = ({ datos, dto }) => {
  const items = dto.formulario.items
  const lineasTributos = datos.lineas.flatMap((linea) => linea.extraido.tributosExtraidos)
  const iclDocumental = sumar(lineasTributos
    .filter((tributo) => ['ITC', 'ICL'].includes(codigo(tributo)))
    .map((tributo) => tributo.importe))
  const idcDocumental = sumar(lineasTributos
    .filter((tributo) => codigo(tributo) === 'IDC')
    .map((tributo) => tributo.importe))
  const impuestoInternoDirecto = sumar(lineasTributos
    .filter((tributo) => codigo(tributo) === 'IMPUESTO INTERNO')
    .map((tributo) => tributo.importe))
  const rubros = {
    neto: {
      documental: numero(datos.totalesExtraidos.netoGravado),
      calculado: sumar(items.map((item) => item.importe_linea)),
    },
    iva: {
      documental: numero(datos.totalesExtraidos.iva),
      calculado: sumar(items.map((item) => item.importe_iva)),
    },
    icl: {
      documental: iclDocumental,
      calculado: sumar(items.map((item) => item.importe_icl)),
    },
    idc: {
      documental: idcDocumental,
      calculado: sumar(items.map((item) => item.importe_idc)),
    },
    impuestoInterno: {
      documental: iclDocumental + idcDocumental + impuestoInternoDirecto,
      calculado: sumar(items.map((item) => item.importe_imp_interno)),
    },
    percepcionIibb: {
      documental: numero(dto.formulario.pieOtros.iibb),
      calculado: numero(dto.formulario.pieOtros.iibb),
    },
    percepcionMunicipal: {
      documental: numero(dto.formulario.pieOtros.munic),
      calculado: numero(dto.formulario.pieOtros.munic),
    },
  }
  for (const rubro of Object.values(rubros)) {
    rubro.documental = redondear3(rubro.documental)
    rubro.calculado = redondear3(rubro.calculado)
    rubro.diferencia = diferencia(rubro.documental, rubro.calculado)
  }
  const totalCalculado = rubros.neto.calculado
    + rubros.iva.calculado
    + rubros.impuestoInterno.calculado
    + rubros.percepcionIibb.calculado
    + rubros.percepcionMunicipal.calculado
  rubros.total = {
    documental: numero(datos.totalesExtraidos.total),
    calculado: totalCalculado,
    diferencia: diferencia(numero(datos.totalesExtraidos.total), totalCalculado),
  }
  return rubros
}
