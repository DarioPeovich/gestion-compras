import assert from 'node:assert/strict'
import test from 'node:test'

import {
  crearDtoNuevoComprobanteDesdeLaboratorio2,
  resumirFiscalLaboratorio2,
} from '../src/services/adaptadorLaboratorio2Comprobante.js'
import { prepararDatosInicialesNuevoComprobante } from '../src/components/comprobantes/nuevoComprobantePrecarga.js'

const renglon = (numeroLinea, netoLinea, impuestoInterno, importesDocumentales = []) => ({
  numeroLinea, articuloSesId: numeroLinea, cantidadFisica: '2', costoUnitarioFisico: String(Number(netoLinea) / 2),
  netoLinea, impuestoInterno, importesDocumentales, explicacion: '', incertidumbres: [],
})

test('pie: conserva los centavos documentales de Lincoln y Baidist y obtiene el residual tributario', () => {
  const lincoln = resumirFiscalLaboratorio2({
    respuesta: {
      renglones: [renglon(1, '133881.89', '9555.09')],
      observaciones: ['La suma es un centavo mayor que el subtotal impreso de 133881.88.', 'El pie suma 133881.88 de subtotal, 9555.09 de impuestos internos, 28115.20 de IVA y 4016.46 de percepción: coincide con el total de 175568.63.'],
    },
    totalDocumental: '175568.63',
  })
  assert.deepEqual([lincoln.neto.toFixed(2), lincoln.iva.toFixed(2), lincoln.impuestoInterno.toFixed(2), lincoln.residual.toFixed(2)], ['133881.88', '28115.20', '9555.09', '4016.46'])

  const baidist = resumirFiscalLaboratorio2({
    respuesta: {
      renglones: [renglon(1, '60775.34', '207129.60')],
      observaciones: ['Los netos suman 60775.34, frente al subtotal de 60775.38; los impuestos internos suman 207129.60, frente a 207129.67 en el pie.', 'El IVA calculado suma 12762.84, frente a 12762.83 en el pie.'],
    },
    totalDocumental: '280667.88',
  })
  assert.deepEqual([baidist.neto.toFixed(2), baidist.iva.toFixed(2), baidist.impuestoInterno.toFixed(2), baidist.residual.toFixed(2)], ['60775.38', '12762.83', '207129.67', '0.00'])
})

test('pie combustible: conserva ITC/ICL e IDC separados y el agregado interno', () => {
  const respuesta = {
    renglones: [{
      ...renglon(1, '100.00', '30.00', [
        { concepto: 'ITC', columna: 'ITC', valor: '25.00' },
        { concepto: 'IDC', columna: 'IDC', valor: '5.00' },
        { concepto: 'IVA', columna: 'IVA', valor: '21.00' },
      ]),
    }],
    observaciones: ['El neto gravado del pie, 100.00, más los conceptos fiscales suma el total.'],
  }
  const fiscal = resumirFiscalLaboratorio2({ respuesta, totalDocumental: '156.00' })
  assert.deepEqual([fiscal.icl.toFixed(2), fiscal.idc.toFixed(2), fiscal.impuestoInterno.toFixed(2), fiscal.residual.toFixed(2)], ['25.00', '5.00', '30.00', '5.00'])
})

test('DTO real: usa el contrato de NuevoComprobante y conserva pendiente el tributo sin identidad SES', () => {
  const fuente = {
    caso: 'Prueba', ejecucionId: 'e1', metricas: { modelo: 'gpt-6.1-terra', razonamiento: 'low' },
    entrada: {
      observadoEnDocumento: { comprobante: { tipo: 'FACTURA A', puntoVenta: '0001', numero: '00000001' }, renglones: [{ numeroLinea: 1, codigoImpreso: 'A', descripcionImpresa: 'Artículo', cantidadImpresa: '1', clasificacion: 'ARTICULO' }] },
      conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 1, maestro: { alicuotaIva: '21', esCombustible: false } }] },
      confirmadoPorOperador: { renglones: [{ numeroLinea: 1, articuloSesId: 1, packCompraConfirmadoRevision: '2.000000' }] },
    },
    respuesta: { version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1', renglones: [renglon(1, '100.00', '10.00')], observaciones: ['El pie suma 100.00 de subtotal, 10.00 de impuestos internos, 21.00 de IVA y 5.00 de percepción.'] },
  }
  const tipo = { id: 3, descrip_abrev: 'FacCmp_A', cbte_fiscal: true }
  const iva = { ivaTiposID: 5, alicuota: '21' }
  const dto = crearDtoNuevoComprobanteDesdeLaboratorio2({
    fuente,
    documento: { id: 'd1', comprobante: { letra: 'A', fechaEmision: '2026-11-01', total: '136.00' } },
    proveedor: { id: 7, nombre: 'Proveedor' },
    articulosPorId: { 1: { articulos_id: 1, descripcion: 'Artículo SES', es_combustible: false, precio_costo: 80, relacion_existe: false } },
    tiposComprobante: [tipo], tiposIva: [iva], tributos: [{ tributosSubTablaID: 9, tributoNombre: 'Percepción' }], tributosRoles: [{ tributosRolesID: 2, nombre: 'Percepción' }],
    ahora: new Date('2026-11-13'),
  })
  const precarga = prepararDatosInicialesNuevoComprobante({ datosIniciales: dto, categorias: { Factura: { filtroTipo: () => true } }, tiposTodos: [tipo], tiposIva: [iva] })
  assert.equal(precarga.items[0].ajuste_precision_neto, '0.000000')
  assert.equal(Object.hasOwn(precarga.items[0], 'packCompra'), false, 'el ingreso no lleva PackCompra aunque la ejecución lo tenga confirmado')
  assert.equal(precarga.tributosAdicionales[0].importe, 5)
  assert.equal(precarga.tributosAdicionales[0].tributoSesId, null)
  assert.equal(precarga.totalManual, 136)
})
