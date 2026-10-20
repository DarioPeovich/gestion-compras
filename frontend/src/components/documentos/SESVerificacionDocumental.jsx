import { useCallback, useState } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import {
  actualizarConceptoPieObservado,
  actualizarCampoExtraidoLinea,
  actualizarCuitDocumental,
  actualizarProveedorExtraido,
  actualizarValorEconomicoObservado,
  actualizarVerificacionDocumental,
  construirConceptosPieFactura,
  CorreccionPieNoProyectableError,
  extraerCorreccionesVerificacion,
  reconciliarProyeccionesPie,
  verificacionDocumentalConfirmada,
} from './revisionDocumentoComprasState.js'

const SEMANTICA_A_CAMPO_DOCUMENTAL = Object.freeze({
  CODIGO: 'codigoProveedor',
  DESCRIPCION: 'descripcion',
  UNIDAD: 'unidad',
  CANTIDAD: 'cantidad',
})

const SEMANTICAS_ECONOMICAS = new Set([
  'PRECIO_UNITARIO_LISTA', 'DESCUENTO_PORCENTAJE', 'DESCUENTO_IMPORTE',
  'PRECIO_UNITARIO_FINAL', 'NETO_LINEA', 'IMPORTE_TOTAL_LINEA',
  'IVA_ALICUOTA', 'IVA_IMPORTE', 'TRIBUTO_LINEA',
])

const SEMANTICA_A_ESCALAR_HISTORICO = Object.freeze({
  PRECIO_UNITARIO_LISTA: 'precioUnitarioLista',
  DESCUENTO_PORCENTAJE: 'descuentoPorcentaje',
  DESCUENTO_IMPORTE: 'descuentoImporte',
  PRECIO_UNITARIO_FINAL: 'precioUnitarioFinal',
  NETO_LINEA: 'netoLinea',
  IMPORTE_TOTAL_LINEA: 'importeTotalLinea',
  IVA_ALICUOTA: 'ivaAlicuota',
  IVA_IMPORTE: 'ivaImporte',
})

const COLUMNAS_FALLBACK = [
  { encabezadoObservado: 'Código', semantica: 'CODIGO' },
  { encabezadoObservado: 'Descripción', semantica: 'DESCRIPCION' },
  { encabezadoObservado: 'Unidad', semantica: 'UNIDAD' },
  { encabezadoObservado: 'Cantidad', semantica: 'CANTIDAD' },
  { encabezadoObservado: 'Precio unitario', semantica: 'PRECIO_UNITARIO_LISTA' },
  { encabezadoObservado: 'Dto %', semantica: 'DESCUENTO_PORCENTAJE' },
  { encabezadoObservado: 'Dto $', semantica: 'DESCUENTO_IMPORTE' },
  { encabezadoObservado: 'Precio final', semantica: 'PRECIO_UNITARIO_FINAL' },
  { encabezadoObservado: 'Neto línea', semantica: 'NETO_LINEA' },
]

const valorTexto = (v) => v == null ? '' : String(v)

const CeldaEditable = ({ valor, tipo = 'text', onGuardar, soloLectura = false }) => {
  const [editando, setEditando] = useState(false)
  const [valorLocal, setValorLocal] = useState('')

  const iniciarEdicion = () => {
    setValorLocal(valorTexto(valor))
    setEditando(true)
  }

  const confirmarEdicion = () => {
    setEditando(false)
    onGuardar(valorLocal === '' ? null : valorLocal)
  }

  const cancelarEdicion = () => setEditando(false)

  if (editando) {
    return (
      <input
        autoFocus
        type={tipo}
        value={valorLocal}
        className="w-full rounded border border-blue-400 px-1 py-0.5 text-sm text-slate-900 outline-none ring-1 ring-blue-400"
        onChange={(e) => setValorLocal(e.target.value)}
        onBlur={confirmarEdicion}
        onKeyDown={(e) => {
          if (e.key === 'Enter') confirmarEdicion()
          if (e.key === 'Escape') cancelarEdicion()
        }}
      />
    )
  }

  const vacio = valor == null || valor === ''
  if (soloLectura) {
    return (
      <span className="block w-full rounded bg-slate-50 px-1.5 py-0.5 text-sm text-slate-700">
        {vacio ? <span className="text-slate-400 italic">—</span> : valorTexto(valor)}
      </span>
    )
  }
  return (
    <button
      type="button"
      className="w-full rounded bg-slate-100 px-1.5 py-0.5 text-left text-sm text-slate-700 hover:bg-slate-200"
      title="Clic para editar"
      onClick={iniciarEdicion}
    >
      {vacio ? <span className="text-slate-400 italic">—</span> : valorTexto(valor)}
    </button>
  )
}

const PanelDato = ({ titulo, children }) => (
  <div className="flex-1 rounded-lg border border-slate-200 bg-white p-3">
    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{titulo}</p>
    <div className="space-y-1">{children}</div>
  </div>
)

const Fila = ({ etiqueta, children }) => (
  <div className="flex items-center gap-2">
    <span className="w-36 shrink-0 text-xs text-slate-500">{etiqueta}</span>
    <div className="flex-1">{children}</div>
  </div>
)

export default function SESVerificacionDocumental({
  datos,
  guardando = false,
  soloLectura = false,
  onActualizarDatos,
  onConfirmar,
  onCerrar,
}) {
  const encabezado = datos?.encabezado ?? {}
  const proveedor = datos?.proveedorExtraido ?? {}
  const lineas = datos?.lineas ?? []
  const confirmada = verificacionDocumentalConfirmada(datos)

  const columnas = Array.isArray(datos?.estructuraColumnasDetalle) && datos.estructuraColumnasDetalle.length > 0
    ? datos.estructuraColumnasDetalle
    : COLUMNAS_FALLBACK

  const columnasConCampo = columnas
    .map((col) => ({
      ...col,
      campo: SEMANTICA_A_CAMPO_DOCUMENTAL[col.semantica] ?? null,
      economica: SEMANTICAS_ECONOMICAS.has(col.semantica) || col.semantica == null,
      escalarHistorico: SEMANTICA_A_ESCALAR_HISTORICO[col.semantica] ?? null,
    }))

  const tienePieObservado = Array.isArray(datos?.conceptosPieObservados)
  const conceptosPieObservados = tienePieObservado
    ? [...datos.conceptosPieObservados].sort((a, b) => a.orden - b.orden)
    : []
  const conceptosPieFallback = tienePieObservado ? [] : construirConceptosPieFactura(datos ?? {})

  const actualizarDocumental = useCallback((updater) => {
    onActualizarDatos((draft) => actualizarVerificacionDocumental(updater(draft), false))
  }, [onActualizarDatos])

  const actualizarLinea = useCallback((numeroLinea, campo, valor) => {
    actualizarDocumental((draft) => actualizarCampoExtraidoLinea({
      datos: draft, numeroLinea, campo, valor,
    }))
  }, [actualizarDocumental])

  const actualizarProveedor = useCallback((campo, valor) => {
    actualizarDocumental((draft) => actualizarProveedorExtraido(draft, campo, valor))
  }, [actualizarDocumental])

  const [errorPie, setErrorPie] = useState('')
  const corregirConceptoPie = (orden, campo, valor) => {
    let siguiente
    try {
      siguiente = actualizarConceptoPieObservado({ datos, orden, campo, valor })
    } catch (error) {
      if (!(error instanceof CorreccionPieNoProyectableError)) throw error
      setErrorPie(error.message)
      return
    }
    setErrorPie('')
    actualizarDocumental(() => siguiente)
  }

  const handleConfirmar = () => {
    const reconciliado = reconciliarProyeccionesPie(datos)
    setErrorPie('')
    onActualizarDatos(() => actualizarVerificacionDocumental(reconciliado, true))
    onConfirmar(true, extraerCorreccionesVerificacion(datos))
  }

  const tipoComprobante = [
    datos?.tipoDocumento?.categoriaExtraida,
    datos?.tipoDocumento?.letraExtraida,
  ].filter(Boolean).join(' ') || '—'

  return (
    <SESSection
      variant="executive"
      title="Verificación documental"
      subtitle={soloLectura
        ? 'Lectura OCR confirmada. Esta vista no modifica la evidencia ni la interpretación vigente.'
        : 'Revisá que los datos extraídos del documento coincidan con los del comprobante físico. Los valores en gris son editables — hacé clic para corregir.'}
    >
      <div className="mx-auto max-w-5xl space-y-4">

        {/* Cabecera: Proveedor + Comprobante */}
        <div className="flex gap-3">
          <PanelDato titulo="Datos del proveedor">
            <Fila etiqueta="Razón social">
              <CeldaEditable
                valor={proveedor.razonSocial}
                soloLectura={soloLectura}
                onGuardar={(v) => actualizarProveedor('razonSocial', v)}
              />
            </Fila>
            <Fila etiqueta="CUIT">
              <CeldaEditable
                valor={proveedor.cuitObservado ?? proveedor.cuit}
                soloLectura={soloLectura}
                onGuardar={(v) => actualizarDocumental((draft) => actualizarCuitDocumental(draft, v))}
              />
            </Fila>
          </PanelDato>

          <PanelDato titulo="Datos del comprobante">
            <Fila etiqueta="Tipo">
              <span className="text-sm text-slate-700">{tipoComprobante}</span>
            </Fila>
            <Fila etiqueta="Fecha emisión">
              <CeldaEditable
                valor={encabezado.fechaEmision}
                soloLectura={soloLectura}
                onGuardar={(v) => actualizarDocumental((draft) => ({
                  ...draft,
                  encabezado: { ...draft.encabezado, fechaEmision: v },
                }))}
              />
            </Fila>
            {encabezado.fechaVencimiento != null && (
              <Fila etiqueta="Fecha vencimiento">
                <CeldaEditable
                  valor={encabezado.fechaVencimiento}
                  soloLectura={soloLectura}
                  onGuardar={(v) => actualizarDocumental((draft) => ({
                    ...draft,
                    encabezado: { ...draft.encabezado, fechaVencimiento: v },
                  }))}
                />
              </Fila>
            )}
            <Fila etiqueta="Punto de venta">
              <CeldaEditable
                valor={encabezado.puntoVenta}
                tipo="number"
                soloLectura={soloLectura}
                onGuardar={(v) => actualizarDocumental((draft) => ({
                  ...draft,
                  encabezado: { ...draft.encabezado, puntoVenta: v == null ? null : Number(v) },
                }))}
              />
            </Fila>
            <Fila etiqueta="Número">
              <CeldaEditable
                valor={encabezado.numero}
                tipo="number"
                soloLectura={soloLectura}
                onGuardar={(v) => actualizarDocumental((draft) => ({
                  ...draft,
                  encabezado: { ...draft.encabezado, numero: v == null ? null : Number(v) },
                }))}
              />
            </Fila>
            {encabezado.periodoFiscal != null && (
              <Fila etiqueta="Período fiscal">
                <CeldaEditable
                  valor={encabezado.periodoFiscal}
                  soloLectura={soloLectura}
                  onGuardar={(v) => actualizarDocumental((draft) => ({
                    ...draft,
                    encabezado: { ...draft.encabezado, periodoFiscal: v },
                  }))}
                />
              </Fila>
            )}
          </PanelDato>
        </div>

        {/* Tabla de líneas */}
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                {columnasConCampo.map((col) => (
                  <th
                    key={col.ordenColumna ?? col.encabezadoObservado}
                    className="border-b border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-600"
                  >
                    {col.encabezadoObservado}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lineas.length === 0 && (
                <tr>
                  <td colSpan={columnasConCampo.length} className="px-3 py-4 text-center text-slate-400">
                    Sin líneas
                  </td>
                </tr>
              )}
              {lineas.map((linea) => (
                <tr key={linea.numeroLinea} className="hover:bg-slate-50">
                  {columnasConCampo.map((col) => (
                    <td key={col.ordenColumna ?? col.encabezadoObservado} className="px-3 py-1.5">
                      {col.campo ? (
                        <CeldaEditable
                          valor={linea.extraido?.[col.campo]}
                          soloLectura={soloLectura}
                          onGuardar={(v) => actualizarLinea(linea.numeroLinea, col.campo, v)}
                        />
                      ) : linea.extraido?.valoresColumnasDetalleObservados?.some(
                        (observado) => observado.ordenColumna === col.ordenColumna,
                      ) ? (
                        <CeldaEditable
                          valor={linea.extraido.valoresColumnasDetalleObservados.find(
                            (observado) => observado.ordenColumna === col.ordenColumna,
                          )?.valorObservado}
                          soloLectura={soloLectura}
                          onGuardar={(v) => actualizarDocumental((draft) => actualizarValorEconomicoObservado({
                            datos: draft,
                            numeroLinea: linea.numeroLinea,
                            ordenColumna: col.ordenColumna,
                            valor: v,
                          }))}
                        />
                      ) : col.economica && linea.extraido?.valoresEconomicosObservados?.some(
                        (observado) => observado.ordenColumna === col.ordenColumna,
                      ) ? (
                        <CeldaEditable
                          valor={linea.extraido.valoresEconomicosObservados.find(
                            (observado) => observado.ordenColumna === col.ordenColumna,
                          )?.valorObservado}
                          soloLectura={soloLectura}
                          onGuardar={(v) => actualizarDocumental((draft) => actualizarValorEconomicoObservado({
                            datos: draft,
                            numeroLinea: linea.numeroLinea,
                            ordenColumna: col.ordenColumna,
                            valor: v,
                          }))}
                        />
                      ) : col.escalarHistorico ? (
                        <span className="block px-1.5 py-0.5 text-sm text-slate-700">
                          {valorTexto(linea.extraido?.[col.escalarHistorico]) || '—'}
                        </span>
                      ) : (
                        <span className="text-slate-400 italic text-xs">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pie documental dinámico — etiquetas tal como aparecen en el comprobante */}
        {(conceptosPieObservados.length > 0 || conceptosPieFallback.length > 0) && (
          <div className="flex justify-end">
            <div className="w-80 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Pie del comprobante</p>
              {errorPie && <p className="text-sm text-red-600">{errorPie}</p>}
              <div className="space-y-1 rounded-lg border border-slate-200 bg-white p-3">
                {conceptosPieObservados.map((concepto) => (
                  <div key={concepto.orden} className="flex items-center justify-between gap-2">
                    <div className="max-w-[10rem] flex-1">
                      <CeldaEditable
                        valor={concepto.etiquetaObservada}
                        soloLectura={soloLectura}
                        onGuardar={(v) => corregirConceptoPie(concepto.orden, 'etiquetaObservada', v)}
                      />
                    </div>
                    <div className="w-32">
                      <CeldaEditable
                        valor={concepto.valorObservado}
                        soloLectura={soloLectura}
                        onGuardar={(v) => corregirConceptoPie(concepto.orden, 'valorObservado', v)}
                      />
                    </div>
                  </div>
                ))}
                {conceptosPieFallback.map((concepto) => {
                  const esTotal = concepto.claveConcepto === 'ESTRUCTURAL:TOTAL_COMPROBANTE'
                  return (
                    <div
                      key={concepto.claveConcepto}
                      className={`flex items-center justify-between gap-2 ${esTotal ? 'mt-1 border-t border-slate-200 pt-1 font-semibold' : ''}`}
                    >
                      <span className={`truncate max-w-[10rem] ${esTotal ? 'text-sm text-slate-700' : 'text-xs text-slate-500'}`} title={concepto.etiqueta}>
                        {concepto.etiqueta}
                      </span>
                      <div className="w-32">
                        <span className="block px-1.5 py-0.5 text-sm text-slate-700">{concepto.importe}</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        {/* Botón de confirmación */}
        <div className="sticky bottom-0 flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
          <div>
            {confirmada && (
              <span className="text-sm text-emerald-700 font-medium">
                ✓ Datos del documento verificados
              </span>
            )}
          </div>
          <div className="flex gap-2">
            {soloLectura ? (
              <SESButton variant="secondary" onClick={onCerrar}>Volver al recorrido</SESButton>
            ) : (
              <SESButton
                disabled={guardando || confirmada}
                onClick={handleConfirmar}
              >
                {guardando ? 'Guardando...' : confirmada ? 'Verificación confirmada' : 'Confirmar datos del documento'}
              </SESButton>
            )}
          </div>
        </div>

      </div>
    </SESSection>
  )
}
