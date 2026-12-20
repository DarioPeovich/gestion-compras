import { Archive, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { consultarRespaldo, listarEmpresas, listarRespaldos, pedirRespaldo } from '../../services/adminService.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import {
  describirRespaldo, empresasRespaldables, filtrarRespaldos, FILTRO_TODOS, formatearFecha, formatearTamano, opcionesFiltro, presentarRespaldo,
} from './estadoRespaldos.js'
import ResumenOperacion from './ResumenOperacion.jsx'
import useOperacion from './useOperacion.js'
import VentanaOperacion from './VentanaOperacion.jsx'

// Respaldos desde SES Central (documento 10, sección 21.7, 6D.1). Muestra los respaldos existentes y pide uno a pedido al ejecutor; no restaura ni borra.
// Todavía no hay restauración desde esta pantalla (6D.2): se hace con el procedimiento manual de INSTALACION-DOCKER.
const Ayuda = () => (
  <details className="border-b border-slate-100 px-5 py-3 text-sm text-slate-600">
    <summary className="cursor-pointer font-medium text-blue-700">¿Cómo funcionan los respaldos?</summary>
    <dl className="mt-3 space-y-2">
      <div><dt className="font-semibold text-slate-800">Respaldar una empresa</dt><dd>Copia su base de datos y sus documentos PDF <strong>mientras sus usuarios siguen operando</strong>: no hace falta anunciar ni confirmar un mantenimiento. La base sale de una instantánea consistente: lo que se registre después de iniciado el respaldo no forma parte de él. Si un documento necesario desaparece o falla su verificación durante el respaldo, el respaldo se cancela, no deja archivos y se puede intentar de nuevo.</dd></div>
      <div><dt className="font-semibold text-slate-800">Respaldar ses_global</dt><dd>Es la base compartida por SES Central y las dos instancias. Se respalda con SES funcionando, sin detener a nadie.</dd></div>
      <div><dt className="font-semibold text-slate-800">Lista de respaldos</dt><dd>Incluye los respaldos a pedido y los que SES genera solo antes de actualizar o trasladar una empresa. Los respaldos no se modifican ni se borran desde esta pantalla.</dd></div>
      <div><dt className="font-semibold text-slate-800">Restaurar</dt><dd>Todavía no está disponible desde esta pantalla. La restauración de una base sigue el procedimiento manual de la guía de instalación.</dd></div>
    </dl>
  </details>
)

export default function RespaldosAdmin() {
  const hook = useOperacion(consultarRespaldo)
  const { operacion, ventana, enCurso, lanzar, verDetalle, cerrar } = hook
  const [empresas, setEmpresas] = useState([])
  const [errorEmpresas, setErrorEmpresas] = useState('')
  const [lista, setLista] = useState(null)
  const [errorLista, setErrorLista] = useState('')
  const [filtro, setFiltro] = useState(FILTRO_TODOS)
  const [confirmacion, setConfirmacion] = useState(null)
  const [enviando, setEnviando] = useState(false)

  const cargarEmpresas = useCallback(async () => {
    try {
      setEmpresas(empresasRespaldables(await listarEmpresas()))
      setErrorEmpresas('')
    } catch (error) {
      setErrorEmpresas(error?.status ? error.message : 'No fue posible consultar las empresas.')
    }
  }, [])

  const cargarLista = useCallback(async () => {
    try {
      setLista(await listarRespaldos())
      setErrorLista('')
    } catch (error) {
      setErrorLista(error?.status ? error.message : 'No fue posible consultar los respaldos.')
    }
  }, [])

  useEffect(() => {
    const inicial = window.setTimeout(cargarEmpresas, 0)
    return () => window.clearTimeout(inicial)
  }, [cargarEmpresas])

  // La lista se vuelve a pedir al abrir la pantalla y cuando termina un respaldo (el nuevo archivo ya está en la carpeta).
  const terminado = operacion?.estado === 'COMPLETADA' ? operacion.id : null
  useEffect(() => {
    const inicial = window.setTimeout(cargarLista, 0)
    return () => window.clearTimeout(inicial)
  }, [cargarLista, terminado])

  const respaldos = useMemo(() => (lista?.respaldos ?? []).map(describirRespaldo), [lista])
  const visibles = useMemo(() => filtrarRespaldos(respaldos, filtro), [respaldos, filtro])
  const opciones = useMemo(() => opcionesFiltro(respaldos), [respaldos])

  const respaldar = async ({ empresa = null }) => {
    if (enviando) return
    setEnviando(true)
    try {
      await lanzar(
        { global: !empresa, empresa: empresa?.razonSocial ?? null, coincide: (op) => op.tipo === 'respaldo' && (empresa ? op.empresa?.id === empresa.id : op.global) },
        () => pedirRespaldo(empresa ? { empresa: empresa.id } : { global: true }),
      )
    } finally {
      setConfirmacion(null)
      setEnviando(false)
    }
  }

  const pedirConfirmacion = (empresa) => setConfirmacion(empresa
    ? {
      empresa,
      titulo: `Respaldar ${empresa.razonSocial}`,
      mensaje: `¿Respaldar la base y los documentos de ${empresa.razonSocial}? Sus usuarios siguen operando durante el respaldo.`,
    }
    : { empresa: null, titulo: 'Respaldar ses_global', mensaje: '¿Respaldar ses_global? SES sigue funcionando durante el respaldo.' })

  return (
    <SESSection
      title="Respaldos y restauración"
      subtitle="Los respaldos de las empresas y de ses_global."
      icon={Archive}
      actions={<SESButton size="sm" variant="secondary" icon={RefreshCw} onClick={() => { cargarEmpresas(); cargarLista() }}>Actualizar consulta</SESButton>}
      contentClassName="p-0"
    >
      <Ayuda />
      <div className="space-y-6 p-5">
        <VentanaOperacion
          ventana={ventana}
          operacion={operacion}
          onCerrar={cerrar}
          titulo="Respaldo"
          presentar={presentarRespaldo}
          datos={(vista) => [
            ['Qué se respalda', (vista?.global ?? ventana?.global) ? 'ses_global' : (vista?.empresa?.razonSocial ?? ventana?.empresa)],
            ['Instancia de la empresa', vista?.instancia],
            ['Archivo', vista?.informe?.archivo],
          ]}
          detalle={(vista) => vista.estado === 'COMPLETADA' && vista.informe && (
            <div className="mt-4 space-y-1">
              <p className="font-medium text-slate-900">Respaldo generado</p>
              <p className="[overflow-wrap:anywhere]">{vista.informe.archivo}</p>
              {vista.informe.documentos != null && vista.informe.tipo === 'empresa' && <p>Documentos PDF incluidos: {vista.informe.documentos}</p>}
              {vista.informe.sha256 && <p className="text-xs text-slate-500 [overflow-wrap:anywhere]">SHA-256: {vista.informe.sha256}</p>}
            </div>
          )}
        />

        {operacion && (
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Última operación de respaldo</p>
            <ResumenOperacion
              operacion={operacion}
              resultado={presentarRespaldo(operacion)}
              asunto={operacion.global ? 'Respaldo de ses_global' : `Respaldo de ${operacion.empresa?.razonSocial ?? 'una empresa'}`}
              alVerDetalle={() => verDetalle({ global: operacion.global, empresa: operacion.empresa?.razonSocial ?? null, id: operacion.id })}
            />
          </div>
        )}

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-slate-900">Generar un respaldo</h3>
          {errorEmpresas && <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{errorEmpresas}</p>}
          <SESTable className="rounded-xl">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Qué respaldar</th>
                <th className="px-5 py-3 font-semibold">Estado</th>
                <th className="px-5 py-3 text-right font-semibold">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {empresas.map((empresa) => (
                <tr key={empresa.id} className="align-top text-slate-700">
                  <td className="px-5 py-4 font-medium text-slate-900">{empresa.razonSocial}</td>
                  <td className="px-5 py-4"><SESBadge variant="success">Operando</SESBadge><p className="mt-1 max-w-md text-xs text-slate-500">Se respalda sin detener a sus usuarios.</p></td>
                  <td className="px-5 py-4 text-right">
                    <SESButton size="sm" disabled={enCurso || enviando} onClick={() => pedirConfirmacion(empresa)} title="Copia la base y los documentos de la empresa mientras sus usuarios operan">Respaldar</SESButton>
                  </td>
                </tr>
              ))}
              <tr className="align-top text-slate-700">
                <td className="px-5 py-4 font-medium text-slate-900">ses_global <span className="font-normal text-slate-500">(base compartida)</span></td>
                <td className="px-5 py-4"><SESBadge variant="success">SES funcionando</SESBadge><p className="mt-1 max-w-md text-xs text-slate-500">Se respalda sin detener SES.</p></td>
                <td className="px-5 py-4 text-right">
                  <SESButton size="sm" disabled={enCurso || enviando} onClick={() => pedirConfirmacion(null)} title="Copia ses_global con SES funcionando">Respaldar ses_global</SESButton>
                </td>
              </tr>
            </tbody>
          </SESTable>
          {enCurso && <p className="text-xs text-slate-500">Hay un respaldo en curso en el servidor: esperá a que termine para pedir otro.</p>}
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-slate-900">Respaldos existentes</h3>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Mostrar
              <select value={filtro} onChange={(evento) => setFiltro(evento.target.value)} className="rounded-lg border border-slate-300 px-2 py-1 text-sm">
                {opciones.map((opcion) => <option key={opcion.valor} value={opcion.valor}>{opcion.texto}</option>)}
              </select>
            </label>
          </div>
          {errorLista && <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{errorLista}</p>}
          {lista && lista.ilegibles > 0 && <p className="text-xs text-amber-800">{lista.ilegibles} respaldo(s) tienen un manifiesto ilegible: se listan sin sus datos.</p>}
          <SESTable className="rounded-xl">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Empresa</th>
                <th className="px-5 py-3 font-semibold">Base</th>
                <th className="px-5 py-3 font-semibold">Fecha</th>
                <th className="px-5 py-3 font-semibold">Tamaño</th>
                <th className="px-5 py-3 font-semibold">Archivo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {visibles.map((respaldo) => (
                <tr key={respaldo.archivo} className="align-top text-slate-700">
                  <td className="px-5 py-3 font-medium text-slate-900">{respaldo.origen}</td>
                  <td className="px-5 py-3">{respaldo.baseTexto}</td>
                  <td className="px-5 py-3">{formatearFecha(respaldo.creadoEn)}</td>
                  <td className="px-5 py-3">
                    {formatearTamano(respaldo.bytes)}
                    {respaldo.documentos != null && respaldo.tipo === 'empresa' && <span className="block text-xs text-slate-500">{respaldo.documentos} PDF</span>}
                  </td>
                  <td className="px-5 py-3 text-xs [overflow-wrap:anywhere]">
                    {respaldo.archivo}
                    {respaldo.versionPaquete && <span className="block text-slate-500">Versión {respaldo.versionPaquete}</span>}
                    {!respaldo.conManifiesto && <span className="block text-slate-500">Sin manifiesto</span>}
                  </td>
                </tr>
              ))}
              {lista && visibles.length === 0 && <tr><td colSpan={5} className="px-5 py-6 text-center text-slate-500">No hay respaldos para mostrar.</td></tr>}
              {!lista && !errorLista && <tr><td colSpan={5} className="px-5 py-6 text-center text-slate-500">Consultando los respaldos…</td></tr>}
            </tbody>
          </SESTable>
        </div>
      </div>

      <SESConfirmDialog
        open={confirmacion !== null}
        title={confirmacion?.titulo ?? ''}
        message={confirmacion?.mensaje ?? ''}
        confirmLabel="Confirmar"
        loading={enviando}
        onConfirm={() => respaldar({ empresa: confirmacion.empresa })}
        onCancel={() => setConfirmacion(null)}
      />
    </SESSection>
  )
}
