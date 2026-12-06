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
import { obtenerRevision } from '../../services/documentosComprasService.js'
import { confirmarInterpretacionLabo2, obtenerFuenteHidratacionLabo2 } from '../../services/laboratorio2Service.js'
import {
  ProveedorLaboratorio2RequeridoError,
  prepararPrecargaLaboratorio2Comprobante,
} from '../../services/precargaLaboratorio2ComprobanteService.js'
import {
  alicuotasIvaDisponibles,
  aplicarDecisionesReviewLabo2,
  clasificadoComoIva,
  confirmarTotalCalculadoDecision,
  construirVistaReview,
  decisionesIniciales,
  elegirCantidadDecision,
  elegirIvaDecision,
  elegirRolDecision,
  elegirTributoDecision,
  motivoBloqueoReview,
  quitarCantidadDecision,
  quitarIvaDecision,
  tributoSinIdentidad,
} from './labo2ReviewEstado.js'
import {
  confirmacionesCompletas, confirmacionesIniciales, construirCuerpoConfirmacionEjecucion, decisionesConfirmadasDeLaEjecucion,
  decisionesTributosPersistidas, esFuenteCompacta2, proveedorPersistido,
  resolucionesPieConfirmadas, revisadoEnLaboratorio2Persistido, totalImpresoDelDocumento,
} from './revisionLabo2Persistencia.js'

// Review de Laboratorio 2 (experimental). Pantalla única entre Laboratorio 2 y NuevoComprobante: muestra lo que interpretó Terra Low
// (ejecución guardada: COMPACTA_2 + PROMPT_7_VOCABULARIO, o COMPACTA_1 histórica), sin pedir confirmaciones por dato, y deja resolver solo lo pendiente (tributo y rol
// SES de los conceptos del pie). No llama a la IA, no recalcula importes y no registra el comprobante.

const importe = (valor) => (valor == null ? '—' : Number(valor).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const decimal = (valor) => (valor == null || valor === '' ? '—' : String(valor))

function Dato({ etiqueta, children }) {
  return <div><dt className="text-xs text-slate-500">{etiqueta}</dt><dd className="text-sm text-slate-900">{children ?? '—'}</dd></div>
}

function Encabezado({ vista }) {
  const { encabezado } = vista
  return (
    <SESSection title="Documento y proveedor" variant="modern" subtitle={`Interpretación original guardada de Terra Low (${encabezado.contrato ?? 'contrato desconocido'}${encabezado.prompt ? ` · ${encabezado.prompt}` : ''}).`}>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Dato etiqueta="Comprobante">{[encabezado.tipoComprobante, [encabezado.puntoVenta, encabezado.numero].filter(Boolean).join('-')].filter(Boolean).join(' ')}</Dato>
        <Dato etiqueta="Fecha">{encabezado.fecha}</Dato>
        <Dato etiqueta="Proveedor SES">{encabezado.proveedor.nombre ?? (encabezado.proveedor.id == null ? null : `#${encabezado.proveedor.id}`)}</Dato>
        <Dato etiqueta="CUIT">{encabezado.proveedor.cuit}</Dato>
        <Dato etiqueta="Modelo">{encabezado.modelo ? `${encabezado.modelo} · ${encabezado.razonamiento}` : null}</Dato>
        <Dato etiqueta="Ejecución">{encabezado.ejecucionId}</Dato>
        <Dato etiqueta="Prompt y contrato">{[encabezado.prompt, encabezado.contrato].filter(Boolean).join(' · ') || null}</Dato>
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
              <td className="px-3 py-2">{renglon.cantidadPendiente ? <span className="text-amber-800" data-cantidad-pendiente>Sin determinar: elegí abajo</span> : decimal(renglon.cantidadFisica)}</td>
              <td className="px-3 py-2">{renglon.cantidadPendiente ? '—' : decimal(renglon.costoUnitarioFisico)}</td>
              <td className="px-3 py-2">{decimal(renglon.netoLinea)}</td>
              <td className="px-3 py-2">{decimal(renglon.impuestoInterno)}</td>
              <td className="px-3 py-2">{renglon.alicuotaIva == null ? '—' : `${renglon.alicuotaIva}% · ${importe(renglon.importeIva)}`}</td>
              <td className="px-3 py-2 text-xs" data-importes-documentales>
                {renglon.fiscalLinea != null && (
                  <ul className="mb-1 space-y-0.5 text-sky-900" data-fiscal-linea>
                    <li>IVA IA: {decimal(renglon.fiscalLinea.iva.alicuota)} % · base {importe(renglon.fiscalLinea.iva.base)} · {importe(renglon.fiscalLinea.iva.importe)}{origenFiscal(renglon.fiscalLinea.iva.origen)}</li>
                    {[['iclItc', 'ICL/ITC'], ['idc', 'IDC'], ['otroImpuestoInterno', 'Otro imp. interno']].map(([clave, rotulo]) => (
                      <li key={clave}>{rotulo}: {renglon.fiscalLinea[clave].importe == null ? 'no informado' : importe(renglon.fiscalLinea[clave].importe)}{origenFiscal(renglon.fiscalLinea[clave].origen)}</li>
                    ))}
                  </ul>
                )}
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

const ETIQUETA_INTERPRETACION = { UNIDADES_FISICAS: 'La cantidad impresa son unidades físicas', PACKS: 'La cantidad impresa son packs' }

// PROMPT_8.2: renglones cuya cantidad física Terra no pudo determinar. Cada uno se resuelve de forma individual; ninguna alternativa viene elegida.
function CantidadesInciertas({ vista, onElegir, onQuitar }) {
  return (
    <SESSection title="Cantidades a confirmar" variant="modern" subtitle="La IA no pudo determinar si la cantidad documental de estos artículos son unidades físicas o packs. Elegí una alternativa por renglón: el neto no cambia, sólo las unidades físicas y su costo.">
      <div className="space-y-4" data-cantidades-inciertas>
        {vista.cantidadesInciertas.map((incierta) => (
          <fieldset key={incierta.numeroLinea} className="rounded-lg border border-amber-200 bg-amber-50/40 p-3" data-cantidad-incierta={incierta.numeroLinea}>
            <legend className="px-1 text-sm font-medium text-slate-900">Renglón {incierta.numeroLinea}{incierta.descripcion ? ` · ${incierta.descripcion}` : ''} · neto {importe(incierta.netoLinea)}</legend>
            <div className="space-y-2">
              {incierta.alternativas.map((alternativa) => {
                const elegida = incierta.elegida?.interpretacion === alternativa.interpretacion
                return (
                  <label key={alternativa.interpretacion} className="flex items-start gap-2 text-sm text-slate-800">
                    <input
                      type="radio"
                      name={`cantidad-renglon-${incierta.numeroLinea}`}
                      checked={elegida}
                      onChange={() => onElegir(incierta.numeroLinea, alternativa.interpretacion, alternativa.cantidadFisica)}
                      className="mt-1"
                      data-alternativa-cantidad={alternativa.interpretacion}
                    />
                    <span>
                      <strong>{ETIQUETA_INTERPRETACION[alternativa.interpretacion] ?? alternativa.interpretacion}</strong>
                      {' → '}{decimal(alternativa.cantidadFisica)} unidades físicas a {importe(alternativa.costoUnitarioFisico)} c/u
                      {alternativa.explicacion ? <span className="block text-xs text-slate-500">{alternativa.explicacion}</span> : null}
                    </span>
                  </label>
                )
              })}
            </div>
            {incierta.elegida == null
              ? <p className="mt-2 text-xs text-amber-800" data-cantidad-sin-elegir>Pendiente: sin elegir no se puede continuar.</p>
              : <button type="button" className="mt-2 text-xs text-slate-600 underline" onClick={() => onQuitar(incierta.numeroLinea)}>Quitar la elección</button>}
          </fieldset>
        ))}
      </div>
    </SESSection>
  )
}

const ETIQUETA_MODALIDAD = { UNIDADES_FISICAS: 'Unidades físicas', PRESENTACIONES: 'Presentaciones comerciales' }

function ContextoComercial({ vista }) {
  const { contextoComercial } = vista
  return (
    <SESSection title="Contexto comercial informado" variant="modern" subtitle="Lo que el operador informó para esta consulta. No confirma la modalidad de la factura ni se guarda como dato del proveedor.">
      {contextoComercial.informado ? (
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3" data-contexto-comercial-review>
          <Dato etiqueta="Modalidad habitual informada">{ETIQUETA_MODALIDAD[contextoComercial.modalidadHabitual] ?? contextoComercial.modalidadHabitual}</Dato>
          <Dato etiqueta="Observación del operador">{contextoComercial.observacion}</Dato>
          <Dato etiqueta="Procedencia">{contextoComercial.procedencia}</Dato>
        </dl>
      ) : <p className="text-sm text-slate-600" data-contexto-comercial-review>El operador no informó contexto comercial: la IA sólo recibió la sugerencia derivada del PackCompra, marcada como no confirmada.</p>}
    </SESSection>
  )
}

const CELDAS_PIE_FISCAL = ['Etiqueta', 'Clase', 'Alícuota', 'Base', 'Importe', 'Origen', 'Tratamiento', 'Relación con renglones', 'Importe en renglones', 'Evidencia']

function PieFiscalIa({ vista }) {
  const { pieFiscalIa } = vista
  return (
    <SESSection title="Pie fiscal interpretado por la IA" variant="modern" subtitle="Respuesta original de Terra (COMPACTA_2), sin modificar: IVA, percepciones, impuestos internos y otros conceptos del pie.">
      <dl className="mb-3 grid grid-cols-2 gap-4 sm:grid-cols-4" data-pie-fiscal-ia>
        <Dato etiqueta="Total impreso">{importe(pieFiscalIa.totalImpreso)}</Dato>
        <Dato etiqueta="Origen del total">{pieFiscalIa.origenTotal}</Dato>
      </dl>
      <SESTable>
        <thead className="bg-slate-50 text-left text-xs text-slate-500">
          <tr>{CELDAS_PIE_FISCAL.map((titulo) => <th key={titulo} className="px-3 py-2 font-semibold">{titulo}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {pieFiscalIa.conceptos.map((concepto, indice) => (
            <tr key={`${concepto.ordenAparicion}:${indice}`} className="align-top text-slate-700" data-concepto-pie-fiscal={concepto.ordenAparicion ?? ''}>
              <td className="px-3 py-2">{concepto.etiqueta}</td>
              <td className="px-3 py-2">{concepto.clase}</td>
              <td className="px-3 py-2">{decimal(concepto.alicuota)}</td>
              <td className="px-3 py-2">{decimal(concepto.base)}</td>
              <td className="px-3 py-2">{decimal(concepto.importe)}</td>
              <td className="px-3 py-2">{concepto.origenImporte}</td>
              <td className="px-3 py-2">{concepto.tratamiento}</td>
              <td className="px-3 py-2">{concepto.relacionConRenglones}</td>
              <td className="px-3 py-2">{decimal(concepto.importeEnRenglones)}</td>
              <td className="px-3 py-2 text-xs">{concepto.evidencia === '' ? '—' : concepto.evidencia}</td>
            </tr>
          ))}
        </tbody>
      </SESTable>
      {pieFiscalIa.incertidumbres.length > 0 && (
        <div className="mt-3" data-incertidumbres-pie>
          <p className="text-xs text-slate-500">Incertidumbres de la IA sobre el pie</p>
          <ul className="list-disc pl-5 text-sm text-amber-800">{pieFiscalIa.incertidumbres.map((texto) => <li key={texto}>{texto}</li>)}</ul>
        </div>
      )}
    </SESSection>
  )
}

const ETIQUETA_ORIGEN = { OBSERVADO: 'observado', INFERIDO: 'inferido', INCIERTO: 'incierto' }
const origenFiscal = (origen) => (origen == null ? '' : ` (${ETIQUETA_ORIGEN[origen] ?? origen})`)

// Fiscal completo (experimental): el pie económico FINAL que entregó la IA, tal como llegó. SES no lo recalcula: sólo lo muestra, lo verifica y lo transporta.
// Las representaciones repetidas son evidencia (no se suman) y un importe no informado se muestra como tal, nunca como cero.
function ResultadoFiscalIa({ vista }) {
  const resultado = vista.resultadoFiscalIa
  const { netos, ivaPorAlicuota, impuestosInternos, percepciones, total, representacionesRepetidas, conciliacion } = resultado
  return (
    <SESSection title="Resultado fiscal de la IA (Fiscal completo, experimental)" variant="modern" subtitle="Pie económico final de Terra: netos, IVA por alícuota, impuestos internos, percepciones y total. Valores originales, sin recalcular; los marcados como inferidos o inciertos no figuran impresos o no se pudieron determinar.">
      <div className="space-y-4 text-sm" data-resultado-fiscal-ia>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Dato etiqueta={`Neto gravado${origenFiscal(netos.origen)}`}>{importe(netos.gravado)}</Dato>
          <Dato etiqueta="Neto no gravado">{netos.noGravado == null ? 'no informado' : importe(netos.noGravado)}</Dato>
          <Dato etiqueta="Exento">{netos.exento == null ? 'no informado' : importe(netos.exento)}</Dato>
          <Dato etiqueta="Suma de netos de los renglones">{importe(netos.sumaNetosRenglones)}</Dato>
          <Dato etiqueta={`Total impreso${origenFiscal(total.origen)}`}>{importe(total.importe)}</Dato>
        </dl>
        <div data-iva-por-alicuota>
          <p className="text-xs text-slate-500">IVA por alícuota</p>
          <ul className="list-disc pl-5">
            {ivaPorAlicuota.map((fila, indice) => (
              <li key={`${fila.alicuota}:${indice}`}>{decimal(fila.alicuota)} % · base {importe(fila.base)} · IVA {importe(fila.importe)}{origenFiscal(fila.origen)}</li>
            ))}
          </ul>
        </div>
        <div data-impuestos-internos-ia>
          <p className="text-xs text-slate-500">Impuestos internos (agregado = ICL/ITC + IDC + otros)</p>
          <ul className="list-disc pl-5">
            {[['iclItc', 'ICL/ITC'], ['idc', 'IDC'], ['otros', 'Otros impuestos internos']].map(([clave, rotulo]) => {
              const fila = impuestosInternos[clave]
              return (
                <li key={clave}>{rotulo}: {fila.importe == null ? 'no informado' : importe(fila.importe)}{origenFiscal(fila.origen)}{fila.importeEnRenglones != null && fila.importeEnRenglones !== fila.importe ? ` · suma de renglones ${importe(fila.importeEnRenglones)}` : ''}</li>
              )
            })}
          </ul>
        </div>
        <div data-percepciones-ia>
          <p className="text-xs text-slate-500">Percepciones y otros tributos (el tributo y el rol SES los elegís en el pie, más abajo)</p>
          {percepciones.length === 0 ? <p className="text-slate-600">La IA no informó percepciones.</p> : (
            <ul className="list-disc pl-5">
              {percepciones.map((fila, indice) => (
                <li key={`${fila.etiqueta}:${indice}`}>{fila.etiqueta} ({fila.clase}): {fila.importe == null ? 'no informado' : importe(fila.importe)}{origenFiscal(fila.origen)}{fila.numeroLineaOrigen === undefined ? '' : fila.numeroLineaOrigen === null ? ' · figura sólo en el pie' : ` · origen: renglón ${fila.numeroLineaOrigen}`}</li>
              ))}
            </ul>
          )}
        </div>
        {representacionesRepetidas.length > 0 && (
          <div data-representaciones-repetidas>
            <p className="text-xs text-slate-500">Importes que el documento imprime más de una vez (evidencia: no se suman)</p>
            <ul className="list-disc pl-5">{representacionesRepetidas.map((fila, indice) => <li key={`${fila.concepto}:${indice}`}>{fila.concepto} {importe(fila.importe)} — {fila.etiquetas.join(' · ')}</li>)}</ul>
          </div>
        )}
        <p data-conciliacion-ia>
          <span className="font-medium">Conciliación de la IA:</span> componentes {importe(conciliacion.totalComponentes)} · diferencia con el total {importe(conciliacion.diferenciaConTotal)}
        </p>
        {conciliacion.diferenciasDocumentales.length > 0 && (
          <div data-diferencias-documentales>
            <p className="text-xs text-slate-500">Diferencias documentales que informó la IA (no se corrigieron)</p>
            <ul className="list-disc pl-5 text-amber-800">{conciliacion.diferenciasDocumentales.map((texto) => <li key={texto}>{texto}</li>)}</ul>
          </div>
        )}
        {resultado.incertidumbres.length > 0 && (
          <div data-incertidumbres-resultado-fiscal>
            <p className="text-xs text-slate-500">Incertidumbres de la IA sobre el resultado fiscal</p>
            <ul className="list-disc pl-5 text-amber-800">{resultado.incertidumbres.map((texto) => <li key={texto}>{texto}</li>)}</ul>
          </div>
        )}
      </div>
    </SESSection>
  )
}

function VerificacionSes({ vista }) {
  const { verificacionSes } = vista
  const { conciliacion } = verificacionSes
  return (
    <SESSection title="Verificación de SES" variant="modern" subtitle="Controles de SES sobre la respuesta de la IA. Sólo informan: no cambian ningún valor interpretado ni impiden continuar.">
      {!verificacionSes.disponible ? (
        <p className="text-sm text-amber-800" role="status" data-verificacion-ses>La ejecución no trae verificación de SES.</p>
      ) : (
        <div className="space-y-3 text-sm" data-verificacion-ses>
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Estructura de la respuesta</span>
            <SESBadge variant={verificacionSes.estructura?.valida ? 'success' : 'danger'} size="sm">{verificacionSes.estructura?.valida ? 'Válida' : 'Con problemas'}</SESBadge>
          </p>
          {(verificacionSes.estructura?.errores ?? []).length > 0 && (
            <ul className="list-disc pl-5 text-red-800">{verificacionSes.estructura.errores.map((texto) => <li key={texto}>{texto}</li>)}</ul>
          )}
          {conciliacion != null && (
            <p data-conciliacion-pie>
              <span className="font-medium">Conciliación del pie:</span> total impreso {importe(conciliacion.total)} · componentes {importe(conciliacion.componentes)} · diferencia {importe(conciliacion.diferencia)}{' '}
              <SESBadge variant={conciliacion.cierra ? 'success' : 'danger'} size="sm">{conciliacion.cierra ? 'Cierra' : 'No cierra'}</SESBadge>
            </p>
          )}
          {verificacionSes.hallazgos.length === 0 ? (
            <p className="text-slate-600">Sin hallazgos en el pie fiscal.</p>
          ) : (
            <ul className="space-y-1" data-hallazgos-ses>
              {verificacionSes.hallazgos.map((hallazgo, indice) => (
                <li key={`${hallazgo.codigo}:${indice}`} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-950" data-hallazgo={hallazgo.codigo}>
                  <span className="font-semibold">{hallazgo.codigo}</span> — {hallazgo.mensaje}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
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

function ClasificacionIva({ tributo, alicuotas, decision, onIva, onQuitarIva }) {
  const comoIva = decision != null
  return (
    <div className="mt-2 space-y-2" data-clasificacion-importe>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2">
          <input type="radio" name={`clasificacion-${tributo.claveConcepto}`} checked={!comoIva} onChange={() => onQuitarIva(tributo.claveConcepto)} />
          Otro tributo SES
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name={`clasificacion-${tributo.claveConcepto}`} checked={comoIva} onChange={() => onIva(tributo.claveConcepto, String(alicuotas[0].alicuota))} />
          IVA del comprobante
        </label>
      </div>
      {comoIva && (
        <SESSelect aria-label="Alícuota de IVA del importe del pie" value={decision.alicuota} onChange={(evento) => onIva(tributo.claveConcepto, evento.target.value)}>
          {alicuotas.map((item) => <option key={item.alicuota} value={String(item.alicuota)}>IVA {item.alicuota}%</option>)}
        </SESSelect>
      )}
    </div>
  )
}

function Pie({ vista, dto, original, decisiones, onTributo, onRol, onIva, onQuitarIva, onConfirmarTotal }) {
  const catalogo = catalogoTributarioContingencia(dto.metadataDocumental)
  const { pie } = vista
  const alicuotas = alicuotasIvaDisponibles(original)
  // Los importes a clasificar salen del DTO original: uno clasificado como IVA ya no figura entre los tributos del DTO aplicado, pero el
  // operador tiene que poder revisar o deshacer esa decisión.
  const tributos = original.formulario.tributosAdicionales ?? []
  const aplicados = new Map((dto.formulario.tributosAdicionales ?? []).map((tributo) => [tributo.claveConcepto, tributo]))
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
          {tributos.map((original) => {
            const comoIva = clasificadoComoIva(decisiones, original.claveConcepto) && !aplicados.has(original.claveConcepto)
            const tributo = aplicados.get(original.claveConcepto) ?? original
            const decisionAplicada = tributo.claveConcepto in (decisiones.tributos ?? {})
            const resuelto = comoIva || !tributoSinIdentidad(tributo)
            const pendiente = !resuelto
            const puedeClasificar = tributoSinIdentidad(original) && alicuotas.length > 0 && Number(original.importe) !== 0
            return (
              <div key={tributo.claveConcepto} className={`rounded-lg border px-4 py-3 text-sm ${pendiente ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'}`} data-tributo={tributo.claveConcepto}>
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">Importe documental {importe(tributo.importe)}</span>
                  <SESBadge variant={pendiente ? 'danger' : 'success'} size="sm">
                    {comoIva ? `IVA ${decisiones.iva[tributo.claveConcepto].alicuota}% del comprobante` : pendiente ? 'Pendiente: sin clasificar' : `${tributo.tributoNombre} · ${tributo.rolNombre}`}
                  </SESBadge>
                </p>
                {puedeClasificar && (
                  <ClasificacionIva tributo={tributo} alicuotas={alicuotas} decision={decisiones.iva?.[tributo.claveConcepto]} onIva={onIva} onQuitarIva={onQuitarIva} />
                )}
                {!comoIva && (pendiente || decisionAplicada) && (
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
  const [revision, setRevision] = useState(null)
  const [confirmaciones, setConfirmaciones] = useState(confirmacionesIniciales)
  const [confirmando, setConfirmando] = useState(false)
  const [errorConfirmacion, setErrorConfirmacion] = useState('')
  const [mensajeConfirmacion, setMensajeConfirmacion] = useState('')
  const recargar = (proveedor = proveedorOperador) => {
    setEstado({ cargando: true, dto: null, fuente: null, error: null })
    setProveedorOperador(proveedor)
    setIntento((actual) => actual + 1)
  }
  const volver = () => navigate(`/documentos-compras/${encodeURIComponent(documentoId)}/labo-2`)

  useEffect(() => {
    solicitudRef.current += 1
    const solicitud = solicitudRef.current
    // Documento ya confirmado en Laboratorio 2: se reanuda con su proveedor y con sus decisiones de tributo y rol del pie (no se pierden).
    // Si la lectura falla, el Review sigue como antes; la confirmación vuelve a leer el documento.
    obtenerRevision(documentoId).catch(() => null)
      .then(async (leida) => {
        const reanuda = leida != null && revisadoEnLaboratorio2Persistido(leida.datos)
        const fuente = await obtenerFuenteHidratacionLabo2(documentoId)
        // Con COMPACTA_2, lo que el operador ya confirmó para ESTA ejecución (proveedor y decisiones) prevalece al reabrir Review.
        const confirmadas = decisionesConfirmadasDeLaEjecucion(fuente)
        const proveedorId = proveedorOperador?.id ?? (reanuda ? proveedorPersistido(leida.datos) : null) ?? fuente.confirmacionReview?.proveedorId ?? null
        const dto = await prepararPrecargaLaboratorio2Comprobante(documentoId, { proveedorId, fuenteGuardada: fuente })
        if (solicitud === solicitudRef.current) {
          setRevision(leida)
          setConfirmaciones(confirmacionesIniciales())
          setDecisiones(confirmadas ?? { ...decisionesIniciales(), tributos: reanuda ? decisionesTributosPersistidas(leida.datos) : {} })
          setEstado({ cargando: false, dto, fuente, error: null })
        }
      })
      .catch((error) => { if (solicitud === solicitudRef.current) setEstado({ cargando: false, dto: null, fuente: null, error }) })
    return () => { if (solicitud === solicitudRef.current) solicitudRef.current += 1 }
  }, [documentoId, intento, proveedorOperador])

  const aplicado = useMemo(() => (estado.dto ? aplicarDecisionesReviewLabo2(estado.dto, decisiones) : null), [estado.dto, decisiones])
  const vista = useMemo(() => (aplicado ? construirVistaReview({ dto: aplicado, fuente: estado.fuente }) : null), [aplicado, estado.fuente])
  const bloqueo = estado.dto ? motivoBloqueoReview(estado.dto, decisiones) : null

  if (estado.cargando) return <p className="py-16 text-center text-sm text-slate-600">Preparando Review desde la ejecución guardada…</p>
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

  // Confirmación EXPERIMENTAL: liga las decisiones del operador a la ejecución revisada (archivo JSON del laboratorio). El recorrido de Laboratorio 2 termina acá:
  // NO confirma el documento productivo (/documentos-compras/:id/confirmar-revision), no genera mappings ni aprendizaje empresarial y no continúa a NuevoComprobante.
  // Si la ejecución ya no es la vigente (o cambió el matching / Pack Compra) el servidor la rechaza.
  const confirmarYContinuar = async () => {
    setConfirmando(true)
    setErrorConfirmacion('')
    setMensajeConfirmacion('')
    try {
      if (!esFuenteCompacta2(estado.fuente)) {
        setMensajeConfirmacion('Esta interpretación histórica no admite confirmación experimental: no se guardó nada.')
        return
      }
      await confirmarInterpretacionLabo2(documentoId, estado.fuente.ejecucionId, construirCuerpoConfirmacionEjecucion({ decisiones, proveedorId: estado.dto.proveedor?.proveedorId }))
      setMensajeConfirmacion('Interpretación confirmada en Laboratorio 2 (resultado experimental). No se confirmó el documento ni se generó aprendizaje.')
    } catch (error) {
      setErrorConfirmacion(error?.message || 'No se pudo confirmar la interpretación.')
    } finally {
      setConfirmando(false)
    }
  }
  const totalDocumento = revision == null ? null : totalImpresoDelDocumento(revision.datos)
  // Tributos elegidos para un importe sin concepto propio en el pie del documento (p. ej. un residual calculado): el contrato del
  // documento no tiene dónde guardarlos, así que al reanudar hay que volver a elegirlos.
  const noPersistibles = [
    ...(revision == null ? [] : resolucionesPieConfirmadas({ datos: revision.datos, tributosAdicionales: aplicado.formulario.tributosAdicionales }).noPersistidos),
    ...Object.keys(decisiones.iva ?? {}),
  ]
  const cambiarConfirmacion = (clave, valor) => setConfirmaciones((actual) => ({ ...actual, [clave]: valor }))

  return (
    <div className="space-y-5">
      <SESSection
        title="Review de Laboratorio 2"
        subtitle="Revisá la interpretación experimental y resolvé lo pendiente. Laboratorio 2 no confirma el documento, no genera aprendizaje y no registra ningún comprobante."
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
      {vista.cantidadesInciertas.length > 0 && (
        <CantidadesInciertas
          vista={vista}
          onElegir={(numeroLinea, interpretacion, cantidadFisica) => setDecisiones((actual) => elegirCantidadDecision(actual, numeroLinea, interpretacion, cantidadFisica))}
          onQuitar={(numeroLinea) => setDecisiones((actual) => quitarCantidadDecision(actual, numeroLinea))}
        />
      )}
      {vista.pieFiscalIa != null && <PieFiscalIa vista={vista} />}
      {vista.resultadoFiscalIa != null && <ResultadoFiscalIa vista={vista} />}
      {vista.verificacionSes != null && <VerificacionSes vista={vista} />}
      {vista.pieFiscalIa != null && <ContextoComercial vista={vista} />}
      <Pie
        vista={vista}
        dto={aplicado}
        original={estado.dto}
        decisiones={decisiones}
        onTributo={(clave, valor) => setDecisiones((actual) => elegirTributoDecision(actual, clave, valor))}
        onRol={(clave, valor) => setDecisiones((actual) => elegirRolDecision(actual, clave, valor))}
        onIva={(clave, alicuota) => setDecisiones((actual) => elegirIvaDecision(actual, clave, alicuota))}
        onQuitarIva={(clave) => setDecisiones((actual) => quitarIvaDecision(actual, clave))}
        onConfirmarTotal={(confirmado) => setDecisiones((actual) => confirmarTotalCalculadoDecision(actual, confirmado))}
      />
      <SESSection
        title="Confirmación del operador"
        variant="modern"
        subtitle={revision != null && revisadoEnLaboratorio2Persistido(revision.datos)
          ? 'Esta revisión ya fue confirmada en Laboratorio 2: se reanuda con sus decisiones. Volvé a confirmar para continuar.'
          : 'Antes de continuar confirmá estos tres datos: quedan registrados en el documento.'}
      >
        <div className="space-y-2 text-sm text-slate-800" data-confirmaciones-labo2>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={confirmaciones.tipo} disabled={confirmando} onChange={(evento) => cambiarConfirmacion('tipo', evento.target.checked)} className="mt-1" />
            <span>Confirmo el tipo de comprobante: <strong>{estado.dto.tipo?.ficha?.descripcion ?? vista.encabezado.tipoComprobante ?? '—'}</strong></span>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={confirmaciones.proveedor} disabled={confirmando} onChange={(evento) => cambiarConfirmacion('proveedor', evento.target.checked)} className="mt-1" />
            <span>Confirmo el proveedor: <strong>{vista.encabezado.proveedor.nombre ?? `#${vista.encabezado.proveedor.id}`}</strong>{vista.encabezado.proveedor.cuit ? ` · CUIT ${vista.encabezado.proveedor.cuit}` : ''}</span>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={confirmaciones.total} disabled={confirmando || totalDocumento == null} onChange={(evento) => cambiarConfirmacion('total', evento.target.checked)} className="mt-1" />
            <span>Confirmo el total documental: <strong>{totalDocumento == null ? 'el documento no informa un total impreso único' : importe(totalDocumento)}</strong></span>
          </label>
        </div>
        {noPersistibles.length > 0 && (
          <p className="mt-2 text-xs text-amber-800" role="status" data-tributos-no-persistibles>
            La clasificación de un importe sin concepto propio en el pie del documento (derivado del total), ya sea como tributo o como IVA, no puede guardarse en el documento: si reanudás esta revisión, volvé a elegirla.
          </p>
        )}
      </SESSection>
      <div className="flex flex-wrap items-center gap-3">
        <SESButton disabled={bloqueo != null || confirmando || !confirmacionesCompletas(confirmaciones)} onClick={() => { void confirmarYContinuar() }}>
          {confirmando ? 'Confirmando…' : 'Confirmar interpretación (experimental)'}
        </SESButton>
        {bloqueo != null && <p className="text-sm text-red-700" role="alert">{bloqueo}</p>}
        {errorConfirmacion !== '' && <p className="text-sm text-red-700" role="alert">{errorConfirmacion}</p>}
        {mensajeConfirmacion !== '' && <p className="text-sm text-emerald-800" role="status">{mensajeConfirmacion}</p>}
      </div>
    </div>
  )
}
