import { useEffect, useState } from 'react'
import { Pencil, Search } from 'lucide-react'

import BuscadorArticulos from '../comprobantes/BuscadorArticulos'
import SESBadge from '../ui/feedback/SESBadge'
import SESButton from '../ui/actions/SESButton'
import CodigoBarrasArticulo from './CodigoBarrasArticulo'
import { articuloDesdeBusqueda } from '../laboratorioIa/laboratorioIaEstado'
import { ESTADOS_FILA, ETIQUETAS_ORIGEN, MENSAJES_MOTIVO, vistaCodigoBarras } from './preparacionFacturaEstado'

// Un renglón de la Preparación de factura, compacto y en el orden documental. Archivo nuevo: Labo2Page / Labo2ReviewPage se conservan íntegras.
//  - GUARDADO: una línea con el artículo; «Cambiar» abre la selección.
//  - PENDIENTE / ERROR: destacado, con sugerencias y búsqueda. «Usar» / «Elegir» o seleccionar un artículo CONFIRMA y persiste la vinculación al instante
//    (sin botón Guardar y sin pedir PackCompra). El servidor decide: el renglón sólo se muestra «Guardado» cuando todas las etapas fueron verificadas.
const textoArticulo = (articulos, articuloId) => {
  if (articuloId == null) return null
  const articulo = articulos[articuloId]
  if (articulo == null || articulo.cargando) return `SES ${articuloId} · cargando…`
  if (articulo.error) return `SES ${articuloId}`
  return `${articulo.descripcionSes ?? 'Sin descripción'} · SES ${articulo.codigoSes}`
}

// Fallos (rojo) frente a indicaciones al operador (ámbar).
const MOTIVOS_DE_FALLO = new Set(['HFSQL_NO_VERIFICABLE', 'RESULTADO_INCIERTO', 'NO_APLICADA', 'ERROR_APRENDIZAJE', 'ERROR_FACTURA', 'RECHAZADA_POR_WEBDEV'])

const BADGES = {
  [ESTADOS_FILA.GUARDADO]: ['success', 'Guardado'],
  [ESTADOS_FILA.GUARDANDO]: ['default', 'Guardando…'],
  [ESTADOS_FILA.VERIFICANDO]: ['default', 'Verificando…'],
  [ESTADOS_FILA.PENDIENTE]: ['warning', 'Pendiente'],
  [ESTADOS_FILA.ERROR]: ['danger', 'Error'],
  [ESTADOS_FILA.DESCONOCIDO]: ['danger', 'Sin verificar'],
}

function Sugerencias({ fila, articulos, deshabilitado, candidatosDe, onElegir }) {
  const [fuzzy, setFuzzy] = useState({ cargando: true, lista: [], error: '' })
  useEffect(() => {
    let vigente = true
    candidatosDe(fila.numeroLinea)
      .then((lista) => { if (vigente) setFuzzy({ cargando: false, lista: Array.isArray(lista) ? lista : [], error: '' }) })
      .catch(() => { if (vigente) setFuzzy({ cargando: false, lista: [], error: 'No se pudieron cargar las sugerencias.' }) })
    return () => { vigente = false }
  }, [candidatosDe, fila.numeroLinea])
  const propuestos = [
    ...(fila.sugerencia ? [{ articuloId: fila.sugerencia.articuloId, nota: ETIQUETAS_ORIGEN[fila.sugerencia.origen] ?? 'Sugerido' }] : []),
    ...fila.candidatos.filter((id) => id !== fila.sugerencia?.articuloId).map((articuloId) => ({ articuloId, nota: 'Relacionado con este código' })),
  ]
  const idsPropuestos = new Set(propuestos.map(({ articuloId }) => articuloId))
  const fuzzyNuevos = fuzzy.lista.filter((candidato) => !idsPropuestos.has(candidato.articuloId))
  return (
    <ul className="space-y-1" data-sugerencias>
      {propuestos.map(({ articuloId, nota }) => (
        <li key={`p${articuloId}`} className="flex items-center justify-between gap-2 text-xs">
          <span className="min-w-0 truncate"><strong>{textoArticulo(articulos, articuloId)}</strong> <span className="text-slate-500">· {nota}</span></span>
          <SESButton variant="secondary" size="sm" disabled={deshabilitado} onClick={() => onElegir({ articuloId })}>Usar</SESButton>
        </li>
      ))}
      {fuzzyNuevos.map((candidato) => (
        <li key={`f${candidato.articuloId}`} className="flex items-center justify-between gap-2 text-xs">
          <span className="min-w-0 truncate">{candidato.descripcion} · SES {candidato.codigoSes} <span className="text-slate-500">· Sugerido por parecido</span></span>
          <SESButton variant="secondary" size="sm" disabled={deshabilitado} onClick={() => onElegir({ articuloId: candidato.articuloId })}>Elegir</SESButton>
        </li>
      ))}
      {fuzzy.cargando && propuestos.length === 0 && <li className="text-xs text-slate-500">Buscando sugerencias…</li>}
      {fuzzy.error && <li className="text-xs text-amber-700">{fuzzy.error} Buscá el artículo manualmente.</li>}
      {!fuzzy.cargando && !fuzzy.error && propuestos.length === 0 && fuzzyNuevos.length === 0 && <li className="text-xs text-slate-500">Sin sugerencias: buscá el artículo manualmente.</li>}
    </ul>
  )
}

function Editor({ fila, articulos, deshabilitado, proveedorId, candidatosDe, onElegir, onCancelar }) {
  const [buscando, setBuscando] = useState(false)
  return (
    <div className="mt-2 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-2" data-editor-renglon={fila.numeroLinea}>
      <Sugerencias fila={fila} articulos={articulos} deshabilitado={deshabilitado} candidatosDe={candidatosDe} onElegir={onElegir} />
      <div className="rounded-md border border-blue-300 bg-blue-50 p-1" data-busqueda-articulo>
        {buscando ? (
          <div className="max-w-md [&_input]:bg-white [&_select]:bg-white">
            <BuscadorArticulos proveedorId={proveedorId ?? 0} mostrarCosto={false} onSeleccionar={(seleccionado) => { const articulo = articuloDesdeBusqueda(seleccionado); if (articulo != null) onElegir({ articuloId: articulo.articuloId }) }} />
          </div>
        ) : (
          <SESButton variant="ghost" size="sm" className="text-blue-800 hover:bg-blue-100" disabled={deshabilitado} onClick={() => setBuscando(true)}><Search className="h-4 w-4" aria-hidden="true" /> Buscar otro artículo</SESButton>
        )}
      </div>
      {onCancelar && <SESButton variant="ghost" size="sm" onClick={onCancelar}>Cancelar</SESButton>}
    </div>
  )
}

export default function PreparacionRenglon({ fila, articulos, deshabilitado, proveedorId, candidatosDe, onConfirmar, onReintentar, estadoCodigoBarras, onGuardarCodigoBarras }) {
  const [editando, setEditando] = useState(false)
  const [ultimoIntento, setUltimoIntento] = useState(null)
  const [badgeVariante, badgeTexto] = BADGES[fila.estado] ?? ['default', '']
  const esPendiente = fila.estado === ESTADOS_FILA.PENDIENTE || fila.estado === ESTADOS_FILA.ERROR
  const bloqueado = deshabilitado || fila.estado === ESTADOS_FILA.GUARDANDO || fila.estado === ESTADOS_FILA.VERIFICANDO || fila.estado === ESTADOS_FILA.DESCONOCIDO
  const articuloFila = fila.articuloId == null ? null : textoArticulo(articulos, fila.articuloId)
  const hayConflicto = fila.conflicto != null && fila.motivo === 'CONFLICTO_CODIGO' && fila.requiereAutorizacion === true
  const mensaje = MENSAJES_MOTIVO[fila.motivo] ?? null
  const codigoBarras = vistaCodigoBarras(fila, articulos[fila.articuloId])

  const confirmar = (decision) => {
    setUltimoIntento(decision)
    setEditando(false)
    return onConfirmar(fila.numeroLinea, decision)
  }
  const autorizarReasignacion = () => {
    if (ultimoIntento == null || fila.conflicto?.articuloActualId == null) return
    onConfirmar(fila.numeroLinea, { ...ultimoIntento, reasignacion: { autorizada: true, articuloAnteriorId: fila.conflicto.articuloActualId } })
  }

  return (
    <li
      className={`rounded-lg border px-3 py-2 ${esPendiente ? 'border-amber-500 bg-amber-50/60' : 'border-slate-400 bg-white'} ${fila.esConcepto ? 'opacity-80' : ''}`}
      data-renglon={fila.numeroLinea}
      data-estado={fila.estado}
    >
      <div className="flex items-start gap-3">
        <span className="w-7 shrink-0 pt-0.5 text-right text-xs font-semibold text-slate-500">{fila.numeroLinea}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-900" title={fila.descripcion ?? ''}>{fila.descripcion ?? 'Sin descripción'}</p>
          <p className="truncate text-xs text-slate-500">{[fila.codigo ? `Código ${fila.codigo}` : null, fila.cantidad != null ? `Cant. ${fila.cantidad}` : null].filter(Boolean).join(' · ') || '—'}</p>
          {fila.esConcepto ? (
            <p className="text-xs text-slate-500">Concepto: no lleva artículo.</p>
          ) : (
            articuloFila && (
              <p className="truncate text-xs text-slate-700" data-articulo-renglon={fila.numeroLinea}>
                <strong>{articuloFila}</strong>
              </p>
            )
          )}
          <CodigoBarrasArticulo
            key={fila.articuloId ?? 'sin-articulo'}
            vista={codigoBarras}
            numeroLinea={fila.numeroLinea}
            deshabilitado={deshabilitado}
            estado={estadoCodigoBarras}
            onGuardar={(codigo) => onGuardarCodigoBarras(fila.articuloId, codigo)}
          />
        </div>
        {!fila.esConcepto && (
          <div className="flex shrink-0 items-center gap-2">
            <SESBadge variant={badgeVariante} size="sm">{badgeTexto}</SESBadge>
            {fila.estado === ESTADOS_FILA.GUARDADO && !editando && (
              <SESButton variant="ghost" size="sm" disabled={bloqueado} onClick={() => setEditando(true)} aria-label={`Cambiar el renglón ${fila.numeroLinea}`}>
                <Pencil className="h-4 w-4" aria-hidden="true" /> Cambiar
              </SESButton>
            )}
          </div>
        )}
      </div>

      {(fila.error || mensaje) && esPendiente && !hayConflicto && (
        <p className={`mt-1 text-xs ${fila.estado === ESTADOS_FILA.ERROR || MOTIVOS_DE_FALLO.has(fila.motivo) ? 'text-red-700' : fila.motivo === 'HFSQL_MULTIPLE' ? 'font-bold text-slate-900' : 'text-amber-800'}`} role="alert">{[mensaje, fila.error && fila.error !== mensaje ? fila.error : null].filter(Boolean).join(' ')}</p>
      )}
      {hayConflicto && (
        <div className="mt-1 flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-white p-2 text-xs" data-conflicto-renglon={fila.numeroLinea}>
          <span>
            El código <strong>{fila.conflicto.codigo}</strong> pertenece a <strong>{textoArticulo(articulos, fila.conflicto.articuloActualId)}</strong>. Si es el mismo producto, podés reasignarlo a este artículo;
            el anterior conserva su relación sin código y su PackCompra.
          </span>
          <SESButton variant="secondary" size="sm" disabled={bloqueado} onClick={autorizarReasignacion}>Reasignar código a este artículo</SESButton>
        </div>
      )}
      {(fila.estado === ESTADOS_FILA.DESCONOCIDO || (fila.estado === ESTADOS_FILA.ERROR && fila.reintentable) || (esPendiente && fila.error && !hayConflicto && fila.motivo != null && ['HFSQL_NO_VERIFICABLE', 'RESULTADO_INCIERTO', 'NO_APLICADA', 'ERROR_APRENDIZAJE', 'ERROR_FACTURA'].includes(fila.motivo))) && (
        <div className="mt-1">
          {fila.estado === ESTADOS_FILA.DESCONOCIDO && <p className="text-xs text-red-700" role="alert">{fila.error}</p>}
          <SESButton variant="secondary" size="sm" disabled={deshabilitado} onClick={() => onReintentar(fila.numeroLinea)}>Reintentar</SESButton>
        </div>
      )}

      {esPendiente && !fila.esConcepto && fila.motivo !== 'DUPLICADOS_HISTORICOS' && (
        <Editor
          fila={fila}
          articulos={articulos}
          deshabilitado={bloqueado}
          proveedorId={proveedorId}
          candidatosDe={candidatosDe}
          onElegir={confirmar}
        />
      )}
      {editando && (
        <Editor
          fila={fila}
          articulos={articulos}
          deshabilitado={bloqueado}
          proveedorId={proveedorId}
          candidatosDe={candidatosDe}
          onElegir={confirmar}
          onCancelar={() => setEditando(false)}
        />
      )}
    </li>
  )
}
