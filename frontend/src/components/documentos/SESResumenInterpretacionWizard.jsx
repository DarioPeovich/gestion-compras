import { conceptoPieSinEfectoEconomico } from '../../services/conceptosPieFactura.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import {
  construirConceptosPieFactura,
  cantidadDocumentoVisible,
  descripcionReglaPrecio,
  descripcionReglaTributo,
  etiquetaSemanticaColumnaDetalle,
  importeEconomicoVisible,
  lineasCantidadNoConvencional,
  obtenerPackCompraEfectivo,
  obtenerResolucionPresentacionEfectiva,
  preguntasColumnasDetalle,
} from './revisionDocumentoComprasState.js'

const Bloque = ({ titulo, acciones, children }) => (
  <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
    <div className="flex items-center justify-between gap-4 bg-slate-50 px-4 py-3">
      <h3 className="font-semibold text-slate-900">{titulo}</h3>
      <div className="flex flex-wrap justify-end gap-2">
        {acciones.map((accion) => (
          <SESButton key={`${accion.paso}:${accion.etiqueta}`} size="sm" variant="secondary" onClick={() => accion.onCambiar(accion.paso)}>
            {accion.etiqueta ?? 'Cambiar'}
          </SESButton>
        ))}
      </div>
    </div>
    <div className="px-4 py-3">{children}</div>
  </section>
)

const valor = (dato) => dato == null || dato === '' ? '—' : String(dato)

const CLAVE_TOTAL_COMPROBANTE = 'ESTRUCTURAL:TOTAL_COMPROBANTE'
const TRIBUTOS_LINEA = [
  ['IMP_INTERNO', 'impInterno', 'Impuesto Interno'],
  ['ICL', 'icl', 'ICL'],
  ['IDC', 'idc', 'IDC'],
]

const precioImpreso = (datos, linea) => {
  const columnas = (datos.estructuraColumnasDetalle ?? []).filter((columna) => (
    ['PRECIO_UNITARIO_LISTA', 'PRECIO_UNITARIO_FINAL'].includes(columna.semantica)
  ))
  if (columnas.length !== 1) return null
  return linea.extraido?.valoresColumnasDetalleObservados
    ?.find((observado) => observado.ordenColumna === columnas[0].ordenColumna)
    ?.valorObservado ?? null
}

export default function SESResumenInterpretacionWizard({
  estado,
  columnasDetalleOverrides = {},
  onCambiarPaso,
  // Pie v2 (P7C-1): filas { id, etiqueta, importe, interpretacion }; reemplaza el resumen del pie v1.
  pieV2 = null,
}) {
  const datos = estado.datosDraft
  const encabezado = datos.encabezado
  const columnas = preguntasColumnasDetalle(datos, columnasDetalleOverrides)
  const propuestasPorLinea = new Map(
    estado.propuestasEconomicas.map((propuesta) => [propuesta.numeroLinea, propuesta]),
  )
  const articulos = datos.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO')
  const conceptosPie = construirConceptosPieFactura(datos)
  const renderConceptoPie = (concepto) => (
    <div key={concepto.claveConcepto} className="flex items-center justify-between gap-4 py-2 text-sm">
      <div>
        <strong>{concepto.etiqueta}</strong>
        <p className="text-xs text-slate-500">
          {concepto.resolucion?.tipoResolucion === 'ESTRUCTURAL'
            ? concepto.resolucion.conceptoEstructural.replaceAll('_', ' ').toLowerCase()
            : concepto.resolucion?.tipoResolucion === 'TRIBUTO_SES'
              ? 'Tributo SES'
              : concepto.resolucion?.tipoResolucion === 'INFORMACION_ADICIONAL'
                ? 'Información adicional — no registrar'
                : conceptoPieSinEfectoEconomico(concepto)
                  ? 'Sin efecto económico'
                  : 'Pendiente'}
        </p>
      </div>
      <strong>$ {importeEconomicoVisible(concepto.importe)}</strong>
    </div>
  )
  const accion = (paso, etiqueta = 'Cambiar') => ({ paso, etiqueta, onCambiar: onCambiarPaso })
  const pasoCantidades = lineasCantidadNoConvencional(estado).length > 0
    ? 'CANTIDADES_NO_CONVENCIONALES'
    : 'PACK_COMPRA_ARTICULOS'
  const pasoPrecio = 'BONIFICACION'

  return (
    <SESSection
      variant="executive"
      title="Resumen de la interpretación"
      subtitle="Revisá en una sola vista lo que SES aprendió de este comprobante."
    >
      <div className="mx-auto max-w-5xl space-y-4">
        <Bloque titulo="Encabezado" acciones={[accion('ENCABEZADO')]}>
          <div className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <p><span className="text-slate-500">Tipo:</span> <strong>{valor(estado.tipo.seleccionado?.descripAbrev)}</strong></p>
            <p><span className="text-slate-500">Proveedor:</span> <strong>{valor(estado.proveedor.seleccionado?.razonSocial ?? estado.proveedor.seleccionado?.razon_social)}</strong></p>
            <p><span className="text-slate-500">Fecha:</span> <strong>{valor(encabezado.fechaEmision)}</strong></p>
            <p><span className="text-slate-500">Comprobante:</span> <strong>{valor(encabezado.puntoVenta)} / {valor(encabezado.numero)}</strong></p>
          </div>
        </Bloque>

        <Bloque titulo="Columnas interpretadas" acciones={[accion('COLUMNAS_DETALLE')]}>
          <div className="flex flex-wrap gap-2">
            {columnas.map((columna) => (
              <span key={columna.ordenColumna} className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700">
                <strong>{columna.encabezado}</strong>: {etiquetaSemanticaColumnaDetalle(columna.semantica)}
              </span>
            ))}
          </div>
        </Bloque>

        <Bloque
          titulo="Artículos, presentaciones y cantidades"
          acciones={[
            accion('CORRESPONDENCIA_ARTICULOS', 'Cambiar artículos'),
            accion('PACK_COMPRA_ARTICULOS', 'Cambiar presentaciones'),
            accion(pasoCantidades, 'Cambiar cantidades'),
          ]}
        >
          <div className="divide-y divide-slate-100">
            {articulos.map((linea) => {
              const estadoLinea = estado.lineas[linea.numeroLinea]
              const presentacion = obtenerResolucionPresentacionEfectiva({
                lineaDocumento: linea,
                estadoLinea,
                resolucionCantidadDocumento: estado.resolucionCantidadDocumento,
              })
              return (
                <div key={linea.numeroLinea} className="grid gap-1 py-3 text-sm md:grid-cols-[2fr_2fr_1fr_1fr_1fr]">
                  <strong className="text-slate-900">{valor(linea.extraido?.descripcion)}</strong>
                  <span className="text-slate-700">{valor(estadoLinea?.seleccionado?.descripcion)}</span>
                  <span>Cantidad impresa: <strong>{cantidadDocumentoVisible(linea.extraido?.cantidad)}</strong></span>
                  <span>Presentación (Pack): <strong>{cantidadDocumentoVisible(
                    presentacion?.unidadesPorPresentacion
                    ?? obtenerPackCompraEfectivo(estadoLinea),
                  )}</strong></span>
                  <span>Cantidad SES: <strong>{cantidadDocumentoVisible(estadoLinea?.resolucionCantidad?.cantidadSesConfirmada ?? estadoLinea?.resolucionCantidad?.cantidadSesPropuesta)}</strong></span>
                </div>
              )
            })}
          </div>
        </Bloque>

        <Bloque titulo="Precio de costo" acciones={[accion(pasoPrecio)]}>
          <p className="mb-3 text-sm text-slate-700">
            <span className="text-slate-500">Fórmula:</span>{' '}
            <strong>{descripcionReglaPrecio(estado.reglasEconomicas.PRECIO_COSTO)}</strong>
          </p>
          <div className="divide-y divide-slate-100">
            {articulos.map((linea) => {
              const precio = propuestasPorLinea.get(linea.numeroLinea)
                ?.resolucionEconomica?.precioCosto?.valorUnitarioSesPropuesto
              return (
                <div key={linea.numeroLinea} className="grid gap-2 py-2 text-sm sm:grid-cols-[2fr_1fr_1fr]">
                  <span>{valor(linea.extraido?.descripcion)}</span>
                  <span>Precio impreso: <strong>{valor(precioImpreso(datos, linea))}</strong></span>
                  <strong>Precio Unitario SES: $ {precio == null ? '—' : importeEconomicoVisible(precio)}</strong>
                </div>
              )
            })}
          </div>
        </Bloque>

        <Bloque titulo="Tributos por línea" acciones={[accion('COLUMNAS_DETALLE')]}>
          <div className="space-y-1 text-sm text-slate-700">
            {TRIBUTOS_LINEA.map(([destino, , etiqueta]) => {
              const descripcion = descripcionReglaTributo(destino, estado.reglasEconomicas[destino])
              if (!descripcion) return null
              return <p key={destino}><strong>{etiqueta}:</strong> {descripcion}</p>
            })}
          </div>
          <div className="mt-3 divide-y divide-slate-100">
            {articulos.map((linea) => {
              const propuesta = propuestasPorLinea.get(linea.numeroLinea)
              const resultados = TRIBUTOS_LINEA.map(([, campo, etiqueta]) => {
                const resolucion = propuesta?.resolucionEconomica?.[campo]
                if (!resolucion) return null
                const origen = resolucion.origen === 'MAESTRO_SES' ? 'maestro SES' : 'documento'
                return `${etiqueta}: $ ${importeEconomicoVisible(resolucion.valorUnitarioSesPropuesto)} · ${origen}`
              }).filter(Boolean)
              if (resultados.length === 0) return null
              return (
                <div key={linea.numeroLinea} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                  <span>{valor(linea.extraido?.descripcion)}</span>
                  <span className="font-medium text-slate-800">{resultados.join(' · ')}</span>
                </div>
              )
            })}
          </div>
        </Bloque>

        {pieV2 != null ? (
          <Bloque titulo="Totales del comprobante" acciones={[accion('TOTALES_COMPROBANTE')]}>
            <div className="divide-y divide-slate-100">
              {pieV2.map((fila) => (
                <div key={fila.id} className="flex items-center justify-between gap-4 py-2 text-sm">
                  <div>
                    <strong>{fila.etiqueta}</strong>
                    <p className="text-xs text-slate-500">{fila.interpretacion}</p>
                  </div>
                  <span className="font-semibold text-slate-900">$ {fila.importe}</span>
                </div>
              ))}
            </div>
          </Bloque>
        ) : (
        <Bloque titulo="Totales del comprobante" acciones={[accion('TOTALES_COMPROBANTE')]}>
          <div className="divide-y divide-slate-100">
            {conceptosPie
              .filter((concepto) => concepto.claveConcepto !== CLAVE_TOTAL_COMPROBANTE)
              .map(renderConceptoPie)}
          </div>
          {conceptosPie
            .filter((concepto) => concepto.claveConcepto === CLAVE_TOTAL_COMPROBANTE)
            .map((concepto) => (
              <div key={concepto.claveConcepto} className="border-t border-slate-300">
                {renderConceptoPie(concepto)}
              </div>
            ))}
        </Bloque>
        )}
      </div>
    </SESSection>
  )
}
