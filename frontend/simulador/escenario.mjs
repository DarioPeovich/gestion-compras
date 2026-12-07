/* global Buffer, structuredClone */
// Simulador del circuito operativo (Preparación → Revisión → ingreso). DATOS FICTICIOS: no usa bases, HFSQL, WinDev ni OpenAI. La preparación de la
// interpretación, la vigencia, las correcciones, la verificación y la confirmación son las del servicio REAL de Laboratorio 2, con sus dependencias
// reemplazadas por dobles en memoria y un directorio temporal. Lo usan el servidor del simulador y las pruebas.
import { createHash } from 'node:crypto'

import { VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK } from '../../backend/src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPack.js'
import { errorHandler } from '../../backend/src/middleware/errorHandler.js'
import { crearEjecucionesLaboratorioIaStore } from '../../backend/src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorio2Service } from '../../backend/src/services/laboratorio2Service.js'
import { crearDocumentosPendientesMemoria } from '../../backend/tests/helpers/documentosPendientesMemoria.mjs'
import { crearEjecucionesOperativasEnMemoria } from '../../backend/tests/helpers/ejecucionesOperativasMemoria.mjs'

// Las respuestas de error del simulador son las del backend: pasan por su errorHandler real (mismo status, mensaje, código y datos expuestos).
export const responderErrorComoBackend = (error, enviar) => errorHandler(error, {}, { status: (codigo) => ({ json: (cuerpo) => enviar(codigo, cuerpo) }) }, () => {})

export const EMPRESA_SIMULADA = '11111111-1111-4111-8111-111111111111'
const USUARIO = '22222222-2222-4222-8222-222222222222'
const VERSION = 'LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1'
const PROVEEDOR = { id: 7, razon_social: 'DISTRIBUIDORA FICTICIA S.A.', nombre: 'DISTRIBUIDORA FICTICIA S.A.', cuit: '30700000007', activo: true }
const sha = (texto) => createHash('sha256').update(texto).digest('hex')

const cero = { importe: '0', origen: 'INFERIDO' }
const fiscal = ({ base, iva, alicuota = '21', interno = '0.00', icl = null, idc = null }) => ({
  iva: { alicuota, base, importe: iva, origen: 'OBSERVADO' },
  iclItc: icl == null ? cero : { importe: icl, origen: 'OBSERVADO' },
  idc: idc == null ? cero : { importe: idc, origen: 'OBSERVADO' },
  otroImpuestoInterno: { importe: interno, origen: 'OBSERVADO' },
  evidencia: 'Columnas del renglón.',
})
const renglon = ({ n, articulo, cantidad, costo, neto, iva, alicuota = '21', interno = '0.00', icl, idc, impresos = [], explicacion = 'Cantidad y neto impresos.', incertidumbres = [], alternativas = null }) => ({
  numeroLinea: n, tipoRenglon: 'ARTICULO', articuloSesId: articulo, cantidadFisica: cantidad, costoUnitarioFisico: costo, netoLinea: neto,
  impuestoInterno: icl == null ? interno : (Number(icl) + Number(idc) + Number(interno)).toFixed(2),
  importesDocumentales: impresos, explicacion, incertidumbres, fiscalLinea: fiscal({ base: neto, iva, alicuota, interno, icl, idc }), alternativasCantidad: alternativas,
})
const impreso = (columna, valor) => ({ concepto: columna, columna, valor })

const filaPie = (alicuota, base, importe) => ({ alicuota, base, importe, origen: 'OBSERVADO', evidencia: 'pie' })
const resultadoFiscal = ({ neto, iva, noGravado = null, exento = null, filas = null, sumaRenglones = neto, icl = '0', idc = '0', otros = '0', percepciones = [], total, componentes = total }) => ({
  netos: { gravado: neto, noGravado, exento, sumaNetosRenglones: sumaRenglones, origen: 'OBSERVADO' },
  ivaPorAlicuota: filas ?? [filaPie('21', neto, iva)],
  impuestosInternos: {
    iclItc: { importe: icl, importeEnRenglones: icl, origen: 'OBSERVADO' },
    idc: { importe: idc, importeEnRenglones: idc, origen: 'OBSERVADO' },
    otros: { importe: otros, importeEnRenglones: otros, origen: 'OBSERVADO' },
  },
  percepciones,
  total: { importe: total, origen: 'OBSERVADO' },
  representacionesRepetidas: [],
  conciliacion: { totalComponentes: componentes, diferenciaConTotal: (Number(total) - Number(componentes)).toFixed(2), diferenciasDocumentales: [] },
  incertidumbres: [],
})

export const ESCENARIOS = Object.freeze({
  mercaderia: {
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    titulo: 'Mercadería: cantidad ambigua, bonificación, IVA incoherente y percepciones',
    puntoVenta: '0004', numero: '00001234', total: '72324.00',
    articulos: {
      1: { id: 101, descripcion: 'Aceite girasol 900 ml', codigo: 'A-101', costo: 1980 },
      2: { id: 102, descripcion: 'Gaseosa cola 2,25 l', codigo: 'A-102', costo: 1450 },
      3: { id: 103, descripcion: 'Galletitas surtidas 300 g', codigo: 'A-103', costo: 210 },
      4: { id: 104, descripcion: 'Agua mineral pack x6', codigo: 'A-104', costo: 800 },
      5: { id: 105, descripcion: 'Vino tinto 750 ml', codigo: 'A-105', costo: 990 },
    },
    renglones: [
      renglon({ n: 1, articulo: 101, cantidad: '12', costo: '2000', neto: '24000.00', iva: '5040.00', impresos: [impreso('P.UNIT', '2000.00')] }),
      renglon({ n: 2, articulo: 102, cantidad: '12', costo: '1500', neto: '18000.00', iva: '3780.00', interno: '900.00', impresos: [impreso('IMP INT', '900.00')] }),
      renglon({
        n: 3, articulo: 103, cantidad: '2', costo: '4800', neto: '9600.00', iva: '2016.00', explicacion: 'La cantidad impresa puede ser unidades o cajas de 24.',
        incertidumbres: ['No se puede determinar si «2» son unidades o cajas de 24.'],
        alternativas: [
          { interpretacion: 'UNIDADES_FISICAS', cantidadFisica: '2', costoUnitarioFisico: '4800', explicacion: 'La cantidad impresa son unidades.' },
          { interpretacion: 'PACKS', cantidadFisica: '48', costoUnitarioFisico: '200', explicacion: 'La cantidad impresa son cajas de 24.' },
        ],
      }),
      renglon({ n: 4, articulo: 104, cantidad: '6', costo: '0', neto: '0.00', iva: '0.00', impresos: [impreso('P.UNIT', '5000.00'), impreso('BONIF.', '5000.00')], explicacion: 'Pack totalmente bonificado.' }),
      renglon({ n: 5, articulo: 105, cantidad: '6', costo: '1000', neto: '6000.00', iva: '1270.00' }),
    ],
    impresos: ['12', '12', '2', '6', '6'],
    documental: {
      columnas: ['CÓDIGO', 'CANT.', 'DESCRIPCIÓN', 'P.UNIT', 'BONIF.', 'IMP INT', 'IMPORTE'],
      filas: [
        ['A-101', '12', 'ACEITE GIRASOL BOT. 900CC', '2.000,00', null, '0,00', '24.000,00'],
        ['A-102', '12', 'GASEOSA COLA PET 2250 (6)', '1.500,00', null, '900,00', '18.000,00'],
        ['A-103', '2', 'GALL. SURT. 300G X24', '4.800,00', null, '0,00', '9.600,00'],
        ['A-104', '6', 'AGUA S/GAS PACK X6 PROMO', '5.000,00', '5.000,00', '0,00', '0,00'],
        ['A-105', '6', 'VINO TTO. MALBEC 750', '1.000,00', null, '0,00', '6.000,00'],
      ],
      pie: [['SUBTOTAL', '57.600,00'], ['IVA 21%', '12.096,00'], ['IMP. INTERNOS', '900,00'], ['PERC. IVA 3%', '1.728,00'], ['PERC. IIBB', '0,00'], ['TOTAL', '72.324,00']],
    },
    resultado: resultadoFiscal({
      neto: '57600.00', iva: '12096.00', otros: '900.00', total: '72324.00',
      percepciones: [
        { clase: 'PERCEPCION_IVA', etiqueta: 'PERC. IVA 3%', importe: '1728.00', origen: 'OBSERVADO', evidencia: 'Impreso al pie.', numeroLineaOrigen: null },
        { clase: 'PERCEPCION_IIBB', etiqueta: 'PERC. IIBB', importe: '0.00', origen: 'OBSERVADO', evidencia: 'Impreso al pie.', numeroLineaOrigen: null },
      ],
    }),
  },
  combustible: {
    id: 'bbbbbbbb-0000-4000-8000-000000000002',
    titulo: 'Combustible: columnas ICL / IDC y total que no cierra por 50',
    puntoVenta: '0011', numero: '00005678', total: '1272250.00',
    articulos: {
      1: { id: 201, descripcion: 'Nafta súper (litro)', codigo: 'C-201', costo: 880, combustible: true },
      2: { id: 202, descripcion: 'Aceite motor 4 l', codigo: 'C-202', costo: 5100 },
    },
    renglones: [
      renglon({ n: 1, articulo: 201, cantidad: '1000', costo: '900', neto: '900000.00', iva: '189000.00', icl: '150000.00', idc: '9000.00', impresos: [impreso('ICL', '150000.00'), impreso('IDC', '9000.00')] }),
      renglon({ n: 2, articulo: 202, cantidad: '4', costo: '5000', neto: '20000.00', iva: '4200.00' }),
    ],
    impresos: ['1000', '4'],
    documental: {
      columnas: ['DESCRIPCIÓN', 'CANT/UNI', 'PRECIO/UNI', 'IMPORTE', '%IVA', 'IVA', 'ITC', 'IDC'],
      filas: [
        ['NAFTA SUPER GRADO 2 GRANEL', '1000', '900,0000', '900.000,00', '21,00', '189.000,00', '150.000,00', '9.000,00'],
        ['LUBRICANTE MOTOR 15W40 4L', '4', '5.000,0000', '20.000,00', '21,00', '4.200,00', null, null],
      ],
      pie: [['NETO GRAVADO', '920.000,00'], ['IVA 21%', '193.200,00'], ['ITC', '150.000,00'], ['IDC', '9.000,00'], ['IMPORTE TOTAL', '1.272.250,00']],
    },
    resultado: resultadoFiscal({ neto: '920000.00', iva: '193200.00', icl: '150000.00', idc: '9000.00', total: '1272250.00', componentes: '1272200.00' }),
  },
  exento: {
    id: 'cccccccc-0000-4000-8000-000000000003',
    titulo: 'Exento: en un renglón y en el pie',
    puntoVenta: '0007', numero: '00000101', total: '1510.00',
    articulos: {
      1: { id: 301, descripcion: 'Harina 000 x 25 kg', codigo: 'F-301', costo: 100, alicuota: 21 },
      2: { id: 302, descripcion: 'Libro de recetas', codigo: 'F-302', costo: 100, alicuota: 0 },
    },
    renglones: [
      renglon({ n: 1, articulo: 301, cantidad: '1', costo: '1000.00', neto: '1000.00', iva: '210.00', alicuota: '21' }),
      renglon({ n: 2, articulo: 302, cantidad: '1', costo: '300.00', neto: '300.00', iva: '0.00', alicuota: '0' }),
    ],
    impresos: ['1', '1'],
    documental: {
      columnas: ['DESCRIPCIÓN', 'CANT.', 'IVA %', 'IMPORTE'],
      filas: [['HARINA 000 25KG', '1', '21,00', '1.000,00'], ['LIBRO RECETARIO', '1', '0,00', '300,00']],
      pie: [['NETO GRAVADO', '1.000,00'], ['EXENTO', '300,00'], ['IVA 21%', '210,00'], ['TOTAL', '1.510,00']],
    },
    resultado: resultadoFiscal({ neto: '1000.00', iva: '210.00', exento: '300.00', sumaRenglones: '1300.00', total: '1510.00' }),
  },
  noGravado: {
    id: 'dddddddd-0000-4000-8000-000000000004',
    titulo: 'No gravado: sólo en el pie',
    puntoVenta: '0007', numero: '00000102', total: '1460.00',
    articulos: {
      1: { id: 303, descripcion: 'Azúcar x 50 kg', codigo: 'F-303', costo: 100, alicuota: 21 },
    },
    renglones: [
      renglon({ n: 1, articulo: 303, cantidad: '1', costo: '1000.00', neto: '1000.00', iva: '210.00', alicuota: '21' }),
    ],
    impresos: ['1'],
    documental: {
      columnas: ['DESCRIPCIÓN', 'CANT.', 'IVA %', 'IMPORTE'],
      filas: [['AZUCAR BLANCA 50KG', '1', '21,00', '1.000,00']],
      pie: [['NETO GRAVADO', '1.000,00'], ['NO GRAVADO', '250,00'], ['IVA 21%', '210,00'], ['TOTAL', '1.460,00']],
    },
    resultado: resultadoFiscal({ neto: '1000.00', iva: '210.00', noGravado: '250.00', total: '1460.00' }),
  },
  mixto: {
    id: 'eeeeeeee-0000-4000-8000-000000000005',
    titulo: 'Mixto: 21 %, 10,5 %, exento, no gravado, impuesto interno y percepción',
    puntoVenta: '0007', numero: '00000103', total: '2242.50',
    articulos: {
      1: { id: 304, descripcion: 'Bebida cola 2 l', codigo: 'F-304', costo: 100, alicuota: 21 },
      2: { id: 305, descripcion: 'Fideos secos 500 g', codigo: 'F-305', costo: 100, alicuota: 10.5 },
      3: { id: 306, descripcion: 'Revista del proveedor', codigo: 'F-306', costo: 100, alicuota: 0 },
    },
    renglones: [
      renglon({ n: 1, articulo: 304, cantidad: '1', costo: '1000.00', neto: '1000.00', iva: '210.00', alicuota: '21', interno: '50.00' }),
      renglon({ n: 2, articulo: 305, cantidad: '1', costo: '500.00', neto: '500.00', iva: '52.50', alicuota: '10.5' }),
      renglon({ n: 3, articulo: 306, cantidad: '1', costo: '300.00', neto: '300.00', iva: '0.00', alicuota: '0' }),
    ],
    impresos: ['1', '1', '1'],
    documental: {
      columnas: ['DESCRIPCIÓN', 'CANT.', 'IVA %', 'IMPORTE'],
      filas: [['COLA PET 2L', '1', '21,00', '1.000,00'], ['FIDEOS 500G', '1', '10,50', '500,00'], ['REVISTA', '1', '0,00', '300,00']],
      pie: [['NETO GRAVADO', '1.500,00'], ['NO GRAVADO', '100,00'], ['EXENTO', '300,00'], ['IVA 21%', '210,00'], ['IVA 10,5%', '52,50'], ['IMP. INTERNOS', '50,00'], ['PERC. IVA 3%', '30,00'], ['TOTAL', '2.242,50']],
    },
    resultado: resultadoFiscal({ neto: '1500.00', iva: '262.50', noGravado: '100.00', exento: '300.00', sumaRenglones: '1800.00', otros: '50.00', total: '2242.50', filas: [filaPie('21', '1000.00', '210.00'), filaPie('10.5', '500.00', '52.50'), filaPie('0', '300.00', '0.00')], percepciones: [{ clase: 'PERCEPCION_IVA', etiqueta: 'PERC. IVA 3%', importe: '30.00', origen: 'OBSERVADO', evidencia: 'Impreso al pie.', numeroLineaOrigen: null }] }),
  },
  totalExento: {
    id: 'ffffffff-0000-4000-8000-000000000006',
    titulo: 'Totalmente exento',
    puntoVenta: '0007', numero: '00000104', total: '800.00',
    articulos: {
      1: { id: 307, descripcion: 'Manual escolar', codigo: 'F-307', costo: 100, alicuota: 0 },
      2: { id: 308, descripcion: 'Cuaderno educativo', codigo: 'F-308', costo: 100, alicuota: 0 },
    },
    renglones: [
      renglon({ n: 1, articulo: 307, cantidad: '1', costo: '500.00', neto: '500.00', iva: '0.00', alicuota: '0' }),
      renglon({ n: 2, articulo: 308, cantidad: '1', costo: '300.00', neto: '300.00', iva: '0.00', alicuota: '0' }),
    ],
    impresos: ['1', '1'],
    documental: {
      columnas: ['DESCRIPCIÓN', 'CANT.', 'IVA %', 'IMPORTE'],
      filas: [['MANUAL ESCOLAR', '1', '0,00', '500,00'], ['CUADERNO EDUC.', '1', '0,00', '300,00']],
      pie: [['EXENTO', '800,00'], ['TOTAL', '800,00']],
    },
    resultado: resultadoFiscal({ neto: '0.00', iva: '0.00', exento: '800.00', sumaRenglones: '800.00', total: '800.00', filas: [] }),
  },
})

export const escenarioDe = (documentoId) => Object.values(ESCENARIOS).find((escenario) => escenario.id === documentoId) ?? null

// Lo «leído» de la factura ficticia, renglón por renglón. La descripción impresa es la del proveedor, no la del artículo SES.
const columnaDescripcion = (escenario) => escenario.documental.columnas.indexOf('DESCRIPCIÓN')
const observados = (escenario) => escenario.renglones.map((r, i) => ({
  numeroLinea: r.numeroLinea, codigoImpreso: escenario.articulos[r.numeroLinea].codigo, descripcionImpresa: escenario.documental.filas[i][columnaDescripcion(escenario)],
  unidadImpresa: null, cantidadImpresa: escenario.impresos[i], celdas: [], clasificacion: 'ARTICULO',
}))
const numeroImpreso = (texto) => (/^[0-9.]+(,[0-9]+)?$/.test(texto ?? '') ? texto.replace(/\./g, '').replace(',', '.') : null)
const evidenciaDe = (escenario) => ({
  comprobante: { categoria: 'FACTURA', letra: 'A', fechaEmision: '2026-11-20', moneda: 'ARS' },
  columnas: escenario.documental.columnas.map((encabezadoImpreso, i) => ({ ordenColumna: i + 1, encabezadoImpreso, encabezadoGrupoImpreso: null, columnaEconomica: false })),
  renglones: observados(escenario).map((observado, i) => ({
    ...observado,
    celdas: escenario.documental.filas[i].map((valorImpreso, j) => ({
      ordenColumna: j + 1, valorImpreso, valorNumerico: ['CÓDIGO', 'DESCRIPCIÓN'].includes(escenario.documental.columnas[j]) ? null : numeroImpreso(valorImpreso),
    })),
  })),
  pie: { apariciones: escenario.documental.pie.map(([etiquetaImpresa, valorImpreso], i) => ({ orden: i + 1, etiquetaImpresa, valorImpreso, valorNumerico: numeroImpreso(valorImpreso) })) },
})

export const todosLosArticulos = () => Object.values(ESCENARIOS).flatMap((escenario) => Object.values(escenario.articulos))
export const fichaDe = (articuloId) => {
  const articulo = todosLosArticulos().find((a) => a.id === Number(articuloId))
  if (articulo == null) return null
  return {
    articulos_id: articulo.id, descripcion: articulo.descripcion, cod_ses: articulo.codigo, cod_barras: `779000000${articulo.id}`, pack_cantidad: 1, pack_compra: 1,
    es_combustible: articulo.combustible === true, precio_costo: articulo.costo, alicuota_iva: articulo.alicuota ?? 21, relacion_existe: true, artic_proveed_id: articulo.id,
  }
}

export const contextoDe = (escenario) => ({
  documento: {
    id: escenario.id, estado: 'PENDIENTE', versionOcr: 'compras_documento_v2', pdfSha256: sha(escenario.id), pdfNombreOriginal: 'factura-ficticia.pdf', pdfPaginas: 1,
    proveedor: { id: PROVEEDOR.id, razonSocial: PROVEEDOR.razon_social, cuit: PROVEEDOR.cuit, razonSocialImpresa: PROVEEDOR.razon_social, cuitImpreso: '30-70000000-7' }, proveedorOrigen: 'PERSISTIDO',
    comprobante: { categoria: 'FACTURA', letra: 'A', puntoVenta: Number(escenario.puntoVenta), numero: Number(escenario.numero), fechaEmision: '2026-11-20', moneda: 'ARS', total: escenario.total },
  },
  ocrV2: true,
  evidencia: evidenciaDe(escenario),
  matching: observados(escenario).map((o) => ({ numeroLinea: o.numeroLinea, tipoLinea: 'ARTICULO', descripcion: o.descripcionImpresa, codigoProveedor: o.codigoImpreso, cantidad: o.cantidadImpresa, resolucionArticulo: null })),
})

export const crearEstadoSimulado = async ({ directorio, procesados = true }) => {
  const ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => directorio })
  const asociaciones = new Map(Object.values(ESCENARIOS).map((escenario) => [escenario.id, new Map(Object.entries(escenario.articulos).map(([n, a]) => [Number(n), a.id]))]))
  const contextoService = { obtenerContexto: async ({ id }) => contextoDe(escenarioDe(id)) }
  const presentacionesService = {
    obtener: async ({ id }) => ({
      documento: null,
      renglones: [...asociaciones.get(id)].map(([numeroLinea, articuloSesId]) => ({
        numeroLinea, articuloSesId, estado: 'PENDIENTE', matchingCorrecto: true, packCompraConfirmadoRevision: null, vigencia: { vigente: true, motivo: null },
      })),
    }),
  }
  const db = { compras_proveedores: { findUnique: async () => ({ id: PROVEEDOR.id, activo: true }) } }
  // Las ejecuciones OPERATIVAS viven en PostgreSQL (aquí: repositorio real sobre un cliente en memoria); las experimentales, en archivos.
  const operativas = crearEjecucionesOperativasEnMemoria()
  const ejecucionesOperativas = operativas.repo
  const documentos = crearDocumentosPendientesMemoria()
  const reservas = { conReservaVigente: async (_credenciales, operacion) => operacion({ tx: documentos.cliente }) }
  const servicio = crearLaboratorio2Service({ contextoService, presentacionesService, ejecuciones, ejecucionesOperativas, reservas })

  // «Procesar factura» del simulador: guarda la interpretación ficticia con las asociaciones actuales. NO consulta a ninguna IA.
  const procesar = async (documentoId) => {
    const escenario = escenarioDe(documentoId)
    const actuales = asociaciones.get(documentoId)
    const pdfSha256 = contextoDe(escenario).documento.pdfSha256
    const json = {
      version: VERSION,
      renglones: escenario.renglones.map((r) => ({ ...structuredClone(r), articuloSesId: actuales.get(r.numeroLinea) })),
      observaciones: [],
      pieFiscal: { totalImpreso: escenario.total, origenTotal: 'OBSERVADO', conceptos: [], incertidumbres: [] },
      resultadoFiscal: structuredClone(escenario.resultado),
    }
    const entrada = {
      observadoEnDocumento: {
        comprobante: { tipo: 'FACTURA A', puntoVenta: escenario.puntoVenta, numero: escenario.numero, proveedorImpreso: { cuit: PROVEEDOR.cuit, razonSocial: PROVEEDOR.razon_social } },
        renglones: observados(escenario),
        pie: { totales: { total: escenario.total }, iva: [], conceptos: [] },
      },
      conocidoPorSes: {
        articulosPorRenglon: [...actuales].map(([numeroLinea, articuloSesId]) => {
          const ficha = fichaDe(articuloSesId)
          return { numeroLinea, articuloSesId, maestro: { alicuotaIva: String(ficha.alicuota_iva), esCombustible: ficha.es_combustible, precioCostoUnitarioReferenciaSes: String(ficha.precio_costo) } }
        }),
      },
      confirmadoPorOperador: { documentoId, renglones: [...actuales].map(([numeroLinea, articuloSesId]) => ({ numeroLinea, articuloSesId })) },
    }
    const creada = await ejecucionesOperativas.crear({
      empresaId: EMPRESA_SIMULADA, usuarioId: USUARIO,
      documento: { id: documentoId, proveedorId: PROVEEDOR.id, pdfSha256, pdf: { sha256: pdfSha256 }, proveedorImpreso: { razonSocial: PROVEEDOR.razon_social } },
      contenido: { versiones: { instrucciones: VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, esquema: VERSION, pdfSha256, entradaSha256: sha(JSON.stringify(entrada)), solicitudSha256: sha(documentoId) }, entrada },
    })
    const estructura = { valida: true, errores: [], cobertura: { completa: true } }
    await ejecucionesOperativas.actualizar({
      empresaId: EMPRESA_SIMULADA, documentoId, ejecucionId: creada.ejecucionId,
      cambios: () => ({ estado: 'COMPLETADA', respuestaOriginal: { json }, estructura, metricas: { modeloUtilizado: 'gpt-6.1-terra', razonamientoUtilizado: 'low' } }),
    })
    return { ejecucionId: creada.ejecucionId, estado: 'COMPLETADA', guardada: true, estructura }
  }

  if (procesados) for (const escenario of Object.values(ESCENARIOS)) await procesar(escenario.id)

  const parametros = (documentoId) => ({ db, id: documentoId, empresaId: EMPRESA_SIMULADA })
  return {
    servicio, ejecuciones, ejecucionesOperativas, asociaciones, procesar, parametros, documentos: documentos.filas,
    revision: (documentoId, cuerpo = {}) => servicio.revisionOperativa({ ...parametros(documentoId), cuerpo }),
    confirmar: (documentoId, ejecucionId, cuerpo) => servicio.confirmarRevision({ ...parametros(documentoId), usuarioId: USUARIO, ejecucionId, cuerpo, reserva: { validadaPorElGuard: true, token: 't', instanciaId: 'i' }, operativa: true }),
    // El circuito operativo pide SIEMPRE su familia: la lectura sin familia es la de los laboratorios (archivos) y no recurre a PostgreSQL.
    hidratacion: (documentoId) => servicio.fuenteHidratacion({ ...parametros(documentoId), familia: 'FISCAL_AUTONOMA_SIN_PACK_1' }),
  }
}

export const CATALOGOS = Object.freeze({
  proveedor: PROVEEDOR,
  tiposComprobante: [{ id: 3, descrip_abrev: 'FacCmp_A', descripcion: 'Factura A', nombre: 'Factura A', letra: 'A', cbte_fiscal: true }],
  tiposIva: [0, 10.5, 21, 27].map((alicuota, i) => ({ ivaTiposID: i + 1, id: i + 1, alicuota: String(alicuota), descripcion: `${alicuota} %`, nombre: `IVA ${alicuota} %` })),
  tributos: [
    ['Percepción de IVA', 'Perc. IVA', 11], ['Percepción de Ingresos Brutos', 'Perc. IIBB', 12], ['Impuesto a los combustibles líquidos', 'ICL', 13], ['Impuesto al dióxido de carbono', 'IDC', 14], ['Impuestos internos', 'Imp. Int.', 15],
  ].map(([tributoNombre, tributoNombreAbrev, id]) => ({ tributosSubTablaID: id, tributosTablaID: 1, tributoNombre, tributoNombreAbrev, tributoAfipId: null, tributoTablaDescripcion: 'Tributos' })),
  roles: [{ tributosRolesID: 1, nombre: 'Percepción' }, { tributosRolesID: 2, nombre: 'Impuesto' }],
  destinosTributarios: {
    ICL: { estado: 'CONFIGURADO', tributoSesId: 13, tributosRolesID: 2 },
    IDC: { estado: 'CONFIGURADO', tributoSesId: 14, tributosRolesID: 2 },
    IMP_INTERNO: { estado: 'CONFIGURADO', tributoSesId: 15, tributosRolesID: 2 },
  },
})

export const revisionDocumentoDe = (escenario, guardado = {}) => ({
  documento: { id: escenario.id, estado: 'PENDIENTE', updatedAt: guardado.updatedAt ?? '2026-11-20T12:00:00.000Z' },
  datos: guardado.datos ?? {
    schemaVersion: 'compras_documento_v2',
    lineas: observados(escenario).map((o) => ({ numeroLinea: o.numeroLinea, tipoLinea: 'ARTICULO', resolucionArticulo: null })),
    totalesExtraidos: { total: escenario.total },
    resolucionesPieFactura: [],
  },
})

// PDF mínimo de una página con el texto ficticio de la factura (sólo ASCII).
export const pdfDe = (escenario) => {
  const limpio = (texto) => texto.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, '\\$&')
  const lineas = [
    'FACTURA A (FICTICIA - SIMULADOR)', `${PROVEEDOR.razon_social}  CUIT ${PROVEEDOR.cuit}`, `Comprobante ${escenario.puntoVenta}-${escenario.numero}   Fecha 20/11/2026`, '',
    'Codigo   Descripcion   Cant.   Importes',
    ...escenario.renglones.map((r, i) => `${escenario.articulos[r.numeroLinea].codigo}  ${escenario.documental.filas[i][columnaDescripcion(escenario)]}   ${escenario.impresos[i]}   NETO ${r.netoLinea}  ${r.importesDocumentales.map((x) => `${x.columna} ${x.valor}`).join('  ')}`),
    '', `Neto gravado ${escenario.resultado.netos.gravado}  No gravado ${escenario.resultado.netos.noGravado ?? '-'}  Exento ${escenario.resultado.netos.exento ?? '-'}`, ...escenario.resultado.ivaPorAlicuota.map((f) => `IVA ${f.alicuota}% ${f.importe}`),
    ...['iclItc', 'idc', 'otros'].filter((k) => Number(escenario.resultado.impuestosInternos[k].importe) > 0).map((k) => `Impuesto interno (${k}) ${escenario.resultado.impuestosInternos[k].importe}`),
    ...escenario.resultado.percepciones.map((p) => `${p.etiqueta} ${p.importe}`), `TOTAL ${escenario.total}`,
  ]
  const contenido = `BT /F1 10 Tf 40 800 Td 16 TL ${lineas.map((l) => `(${limpio(l)}) Tj T*`).join(' ')} ET`
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const posiciones = objetos.map((objeto, i) => { const inicio = pdf.length; pdf += `${i + 1} 0 obj\n${objeto}\nendobj\n`; return inicio })
  const xref = pdf.length
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posiciones.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}
