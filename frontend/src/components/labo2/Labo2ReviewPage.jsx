import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ClipboardCheck } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'

import SESProveedorSection from '../comprobantes/SESProveedorSection.jsx'
import { catalogoTributarioContingencia } from '../comprobantes/nuevoComprobanteContingencia.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESSelect from '../ui/forms/SESSelect.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import { obtenerFuenteHidratacionLabo2 } from '../../services/laboratorio2Service.js'
import {
  ProveedorLaboratorio2RequeridoError,
  prepararPrecargaLaboratorio2Comprobante,
} from '../../services/precargaLaboratorio2ComprobanteService.js'
import {
  aplicarDecisionesReviewLabo2,
  confirmarTotalCalculadoDecision,
  construirVistaReview,
  decisionesIniciales,
  elegirRolDecision,
  elegirTributoDecision,
  motivoBloqueoReview,
  tributoSinIdentidad,
} from './labo2ReviewEstado.js'

// Review de Laboratorio 2 (experimental). Pantalla única entre Laboratorio 2 y NuevoComprobante: muestra lo que interpretó Terra Low
// con COMPACTA_1 + PROMPT_3 (ejecución guardada), sin pedir confirmaciones por dato, y deja resolver solo lo pendiente (tributo y rol
// SES de los conceptos del pie). No llama a la IA, no recalcula importes y no registra el comprobante.

const importe = (valor) => (valor == null ? '—' : Number(valor).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const decimal = (valor) => (valor == null || valor === '' ? '—' : String(valor))

function Dato({ etiqueta, children }) {
  return <div><dt className="text-xs text-slate-500">{etiqueta}</dt><dd className="text-sm text-slate-900">{children ?? '—'}</dd></div>
}

function Encabezado({ vista }) {
  const { encabezado } = vista
  return (
    <SESSection title="Documento y proveedor" variant="modern" subtitle="Interpretación original guardada de Terra Low (COMPACTA_1 + PROMPT_3).">
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Dato etiqueta="Comprobante">{[encabezado.tipoComprobante, [encabezado.puntoVenta, encabezado.numero].filter(Boolean).join('-')].filter(Boolean).join(' ')}</Dato>
        <Dato etiqueta="Fecha">{encabezado.fecha}</Dato>
        <Dato etiqueta="Proveedor SES">{encabezado.proveedor.nombre ?? (encabezado.proveedor.id == null ? null : `#${encabezado.proveedor.id}`)}</Dato>
        <Dato etiqueta="CUIT">{encabezado.proveedor.cuit}</Dato>
        <Dato etiqueta="Modelo">{encabezado.modelo ? `${encabezado.modelo} · ${encabezado.razonamiento}` : null}</Dato>
        <Dato etiqueta="Ejecución">{encabezado.ejecucionId}</Dato>
      </dl>
    </SESSection>
  )
}

function Renglones({ vista }) {
  return (
    <SESSection title="Renglones interpretados" variant="modern" subtitle="Valores originales de la IA; el artículo y el PackCompra salen de SES. Todo lo que figura acá ya está determinado.">
      <SESTable>
        <thead className="bg-slate-50 text-left text-xs text-slate-500">
          <tr>
            {['#', 'Renglón documental', 'Artículo SES', 'PackCompra', 'Cantidad física', 'Costo unit. físico', 'Neto', 'Imp. interno', 'IVA', 'Importes documentales', 'Notas'].map((titulo) => (
              <th key={titulo} className="px-3 py-2 font-semibold">{titulo}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {vista.renglones.map((renglon) => (
            <tr key={renglon.numeroLinea} className="align-top text-slate-700" data-renglon={renglon.numeroLinea}>
              <td className="px-3 py-2">{renglon.numeroLinea}</td>
              <td className="px-3 py-2">
                <p className="font-medium text-slate-900">{renglon.descripcionImpresa ?? '—'}</p>
                <p className="text-xs text-slate-500">Código {renglon.codigoImpreso ?? '—'} · Cant. {decimal(renglon.cantidadImpresa)}</p>
              </td>
              <td className="px-3 py-2">
                {renglon.esFiscal ? <span className="text-slate-500">Concepto fiscal del pie ({decimal(renglon.importeFiscal)}): no es un ítem</span> : renglon.esConcepto ? <span className="text-slate-500">Concepto (sin artículo)</span> : (
                  <><p className="font-medium text-slate-900">{renglon.articulo?.codigo ?? '—'}</p><p className="text-xs text-slate-500">{renglon.articulo?.descripcion ?? ''}</p></>
                )}
              </td>
              <td className="px-3 py-2">{renglon.esConcepto ? '—' : decimal(renglon.packCompra)}</td>
              <td className="px-3 py-2">{decimal(renglon.cantidadFisica)}</td>
              <td className="px-3 py-2">{decimal(renglon.costoUnitarioFisico)}</td>
              <td className="px-3 py-2">{decimal(renglon.netoLinea)}</td>
              <td className="px-3 py-2">{decimal(renglon.impuestoInterno)}</td>
              <td className="px-3 py-2">{renglon.alicuotaIva == null ? '—' : `${renglon.alicuotaIva}% · ${importe(renglon.importeIva)}`}</td>
              <td className="px-3 py-2 text-xs" data-importes-documentales>
                {renglon.importesDocumentales.length === 0 ? '—' : (
                  <ul className="space-y-0.5">
                    {renglon.importesDocumentales.map((item, indice) => (
                      <li key={`${item.columna}:${item.concepto}:${indice}`}>
                        <span className="text-slate-500">{[item.columna, item.concepto].filter(Boolean).join(' · ') || 'Importe'}:</span> {decimal(item.valor)}
                      </li>
                    ))}
                  </ul>
                )}
              </td>
              <td className="px-3 py-2 text-xs">
                {renglon.explicacion}
                {renglon.incertidumbres.length > 0 && (
                  <ul className="mt-1 list-disc pl-4 text-amber-800">{renglon.incertidumbres.map((texto) => <li key={texto}>{texto}</li>)}</ul>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </SESTable>
    </SESSection>
  )
}

function SelectorTributo({ tributo, catalogo, decision, onTributo, onRol }) {
  return (
    <div className="mt-2 grid gap-2 sm:grid-cols-2">
      <SESSelect
        aria-label="Tributo de SES para el importe del pie"
        value={decision?.tributoSesId ?? ''}
        error={!decision?.tributoSesId}
        onChange={(evento) => onTributo(tributo.claveConcepto, evento.target.value)}
      >
        <option value="">Elegí el tributo de SES…</option>
        {catalogo.tributos.map((item) => (
          <option key={item.tributosSubTablaID} value={item.tributosSubTablaID}>
            {item.tributoNombreAbrev ? `${item.tributoNombreAbrev} — ${item.tributoNombre}` : item.tributoNombre}
          </option>
        ))}
      </SESSelect>
      <SESSelect
        aria-label="Rol tributario para el importe del pie"
        value={decision?.tributosRolesID ?? ''}
        error={!decision?.tributosRolesID}
        onChange={(evento) => onRol(tributo.claveConcepto, evento.target.value)}
      >
        <option value="">Elegí el rol…</option>
        {catalogo.roles.map((rol) => <option key={rol.tributosRolesID} value={rol.tributosRolesID}>{rol.nombre}</option>)}
      </SESSelect>
    </div>
  )
}

function Pie({ vista, dto, decisiones, onTributo, onRol, onConfirmarTotal }) {
  const catalogo = catalogoTributarioContingencia(dto.metadataDocumental)
  const { pie } = vista
  const tributos = dto.formulario.tributosAdicionales ?? []
  return (
    <SESSection title="Pie fiscal y total documental" variant="modern">
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {pie.ivaFilas.map((fila, indice) => (
          <Dato key={indice} etiqueta={`IVA ${fila.alicuota ?? ''}% (base ${importe(fila.base)})`}>{importe(fila.importe)}</Dato>
        ))}
        <Dato etiqueta="ICL / ITC">{importe(pie.icl)}</Dato>
        <Dato etiqueta="IDC">{importe(pie.idc)}</Dato>
        <Dato etiqueta="Impuesto interno">{importe(pie.impuestoInterno)}</Dato>
        <Dato etiqueta={pie.totalCalculado ? pie.totalCalculado.etiqueta : 'Total documental'}><span className="font-semibold">{importe(pie.totalDocumental)}</span></Dato>
      </dl>
      {pie.totalCalculado && (
        <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950" data-total-calculado>
          <p className="font-semibold">{pie.totalCalculado.etiqueta}</p>
          <p>El documento no informa su total. Se propone {importe(pie.totalCalculado.valor)} = neto gravado {importe(pie.totalCalculado.componentes.netoGravado)} + IVA {importe(pie.totalCalculado.componentes.iva)} + impuestos internos {importe(pie.totalCalculado.componentes.impuestoInterno)}{Number(pie.totalCalculado.componentes.otrosConceptos) !== 0 ? ` + otros conceptos ${importe(pie.totalCalculado.componentes.otrosConceptos)}` : ''}. Es una prueba experimental de hidratación, no un dato del documento.</p>
          <label className="mt-2 flex items-center gap-2">
            <input type="checkbox" checked={decisiones.totalCalculadoConfirmado === true} onChange={(evento) => onConfirmarTotal(evento.target.checked)} />
            Confirmo usar este total calculado, no verificado en el documento
          </label>
        </div>
      )}
      {tributos.length > 0 && (
        <div className="mt-4 space-y-3" data-tributos-pie>
          <p className="text-sm font-medium text-slate-900">Tributos del pie</p>
          {tributos.map((tributo) => {
            const decisionAplicada = tributo.claveConcepto in (decisiones.tributos ?? {})
            const resuelto = !tributoSinIdentidad(tributo)
            const pendiente = !resuelto
            return (
              <div key={tributo.claveConcepto} className={`rounded-lg border px-4 py-3 text-sm ${pendiente ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'}`} data-tributo={tributo.claveConcepto}>
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">Importe documental {importe(tributo.importe)}</span>
                  <SESBadge variant={pendiente ? 'danger' : 'success'} size="sm">{pendiente ? 'Pendiente: sin tributo ni rol SES' : `${tributo.tributoNombre} · ${tributo.rolNombre}`}</SESBadge>
                </p>
                {(pendiente || decisionAplicada) && (
                  <SelectorTributo tributo={tributo} catalogo={catalogo} decision={decisiones.tributos?.[tributo.claveConcepto]} onTributo={onTributo} onRol={onRol} />
                )}
              </div>
            )
          })}
        </div>
      )}
      {pie.observaciones.length > 0 && (
        <div className="mt-4">
          <p className="text-xs text-slate-500">Observaciones de la IA</p>
          <ul className="list-disc pl-5 text-sm text-slate-700">{pie.observaciones.map((texto) => <li key={texto}>{texto}</li>)}</ul>
        </div>
      )}
    </SESSection>
  )
}

export default function Labo2ReviewPage() {
  const { documentoId = '' } = useParams()
  const navigate = useNavigate()
  const solicitudRef = useRef(0)
  const [intento, setIntento] = useState(0)
  const [proveedorOperador, setProveedorOperador] = useState(null)
  const [estado, setEstado] = useState({ cargando: true, dto: null, fuente: null, error: null })
  const [decisiones, setDecisiones] = useState(decisionesIniciales)
  const recargar = (proveedor = proveedorOperador) => {
    setEstado({ cargando: true, dto: null, fuente: null, error: null })
    setProveedorOperador(proveedor)
    setIntento((actual) => actual + 1)
  }
  const volver = () => navigate(`/documentos-compras/${encodeURIComponent(documentoId)}/labo-2`)

  useEffect(() => {
    solicitudRef.current += 1
    const solicitud = solicitudRef.current
    obtenerFuenteHidratacionLabo2(documentoId)
      .then(async (fuente) => {
        const dto = await prepararPrecargaLaboratorio2Comprobante(documentoId, { proveedorId: proveedorOperador?.id ?? null, fuenteGuardada: fuente })
        if (solicitud === solicitudRef.current) { setDecisiones(decisionesIniciales()); setEstado({ cargando: false, dto, fuente, error: null }) }
      })
      .catch((error) => { if (solicitud === solicitudRef.current) setEstado({ cargando: false, dto: null, fuente: null, error }) })
    return () => { if (solicitud === solicitudRef.current) solicitudRef.current += 1 }
  }, [documentoId, intento, proveedorOperador])

  const aplicado = useMemo(() => (estado.dto ? aplicarDecisionesReviewLabo2(estado.dto, decisiones) : null), [estado.dto, decisiones])
  const vista = useMemo(() => (aplicado ? construirVistaReview({ dto: aplicado, fuente: estado.fuente }) : null), [aplicado, estado.fuente])
  const bloqueo = estado.dto ? motivoBloqueoReview(estado.dto, decisiones) : null

  if (estado.cargando) return <p className="py-16 text-center text-sm text-slate-600">Preparando Review desde la ejecución COMPACTA_1 guardada…</p>
  if (!estado.dto) {
    if (estado.error instanceof ProveedorLaboratorio2RequeridoError) {
      return (
        <div className="mx-auto max-w-3xl space-y-4 py-12">
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-medium">Seleccioná el proveedor SES</p>
            <p>{estado.error.message}</p>
          </div>
          <SESProveedorSection proveedorId="" proveedorSeleccionado={null} onSeleccionarProveedor={(proveedor) => recargar(proveedor)} errores={{}} ErrMsg={() => null} />
          <SESButton variant="secondary" onClick={volver}>Volver a Laboratorio 2</SESButton>
        </div>
      )
    }
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="max-w-xl rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">{estado.error?.message || 'No se pudo preparar el Review.'}</p>
        <div className="flex gap-2"><SESButton variant="secondary" onClick={volver}>Volver a Laboratorio 2</SESButton><SESButton onClick={() => recargar()}>Reintentar</SESButton></div>
      </div>
    )
  }

  const continuar = () => navigate(`/documentos-compras/${encodeURIComponent(documentoId)}/labo-2/ingreso`, {
    state: { decisionesReview: decisiones, proveedorId: proveedorOperador?.id ?? null },
  })

  return (
    <div className="space-y-5">
      <SESSection
        title="Review de Laboratorio 2"
        subtitle="Revisá la interpretación y resolvé lo pendiente antes de pasar a NuevoComprobante. No se registra ningún comprobante desde esta pantalla."
        icon={ClipboardCheck}
        actions={<SESButton variant="secondary" onClick={volver}><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Laboratorio 2</SESButton>}
      >
        {vista.advertencias.length > 0 ? (
          <ul className="space-y-1 text-sm text-amber-900" role="status">
            {vista.advertencias.map((advertencia) => <li key={advertencia.codigo}>{advertencia.mensaje}</li>)}
          </ul>
        ) : <p className="text-sm text-slate-600">Sin advertencias ni datos pendientes.</p>}
      </SESSection>
      <Encabezado vista={vista} />
      <Renglones vista={vista} />
      <Pie
        vista={vista}
        dto={aplicado}
        decisiones={decisiones}
        onTributo={(clave, valor) => setDecisiones((actual) => elegirTributoDecision(actual, clave, valor))}
        onRol={(clave, valor) => setDecisiones((actual) => elegirRolDecision(actual, clave, valor))}
        onConfirmarTotal={(confirmado) => setDecisiones((actual) => confirmarTotalCalculadoDecision(actual, confirmado))}
      />
      <div className="flex flex-wrap items-center gap-3">
        <SESButton disabled={bloqueo != null} onClick={continuar}>Continuar a NuevoComprobante</SESButton>
        {bloqueo != null && <p className="text-sm text-red-700" role="alert">{bloqueo}</p>}
      </div>
    </div>
  )
}
