import { Archive, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { consultarRespaldo, listarEmpresas, listarMantenimientos, listarRespaldos, pedirRespaldo, pedirRestauracion } from '../../services/adminService.js'
import SESButton from '../ui/actions/SESButton.jsx'
import SESTable from '../ui/data/SESTable.jsx'
import SESBadge from '../ui/feedback/SESBadge.jsx'
import SESConfirmDialog from '../ui/feedback/SESConfirmDialog.jsx'
import SESSection from '../ui/layout/SESSection.jsx'
import {
  asuntoOperacion, describirRespaldo, empresaDelRespaldo, empresasRespaldables, estadoActualRestauracion, filtrarRespaldos, FILTRO_TODOS, formatearFecha, formatearTamano, motivoSinRestauracion,
  opcionesFiltro, presentarOperacion, presentarRespaldo, presentarRestauracion,
} from './estadoRespaldos.js'
import ResumenOperacion from './ResumenOperacion.jsx'
import RestauracionPanel from './RestauracionPanel.jsx'
import useOperacion from './useOperacion.js'
import VentanaOperacion from './VentanaOperacion.jsx'

// Respaldos y restauración desde SES Central (documento 10, secciones 21.7 y 21.8). Muestra los respaldos existentes, pide uno a pedido al ejecutor y restaura
// una empresa desde un respaldo identificable (6D.2); no borra nada. ses_global se restaura con el procedimiento manual de INSTALACION-DOCKER.
const Ayuda = () => (
  <details className="border-b border-slate-100 px-5 py-3 text-sm text-slate-600">
    <summary className="cursor-pointer font-medium text-blue-700">¿Cómo funcionan los respaldos?</summary>
    <dl className="mt-3 space-y-2">
      <div><dt className="font-semibold text-slate-800">Respaldar una empresa</dt><dd>Copia su base de datos y sus documentos PDF <strong>mientras sus usuarios siguen operando</strong>: no hace falta anunciar ni confirmar un mantenimiento. La base sale de una instantánea consistente: lo que se registre después de iniciado el respaldo no forma parte de él. Si un documento necesario desaparece o falla su verificación durante el respaldo, el respaldo se cancela, no deja archivos y se puede intentar de nuevo.</dd></div>
      <div><dt className="font-semibold text-slate-800">Respaldar ses_global</dt><dd>Es la base compartida por SES Central y las dos instancias. Se respalda con SES funcionando, sin detener a nadie.</dd></div>
      <div><dt className="font-semibold text-slate-800">Lista de respaldos</dt><dd>Incluye los respaldos a pedido y los que SES genera solo antes de actualizar o trasladar una empresa. Los respaldos no se modifican ni se borran desde esta pantalla.</dd></div>
      <div><dt className="font-semibold text-slate-800">Restaurar una empresa</dt><dd>Reemplaza la base de la empresa por la de un respaldo suyo. A diferencia del respaldo, <strong>la empresa tiene que estar detenida</strong>: desde el panel de restauración anunciás y confirmás su mantenimiento, restaurás y, al final, la habilitás vos expresamente. Las demás empresas siguen operando. Todo lo registrado después del respaldo deja de figurar en la base operativa; la base anterior queda conservada en PostgreSQL como copia «previa» y no se elimina. Los documentos PDF no se borran. HFSQL (WinDev) no se restaura. Antes de reemplazar la base, SES comprueba que sea compatible con la versión de la instancia asignada a la empresa; si no lo es, no la reemplaza ni aplica migraciones, y la empresa queda bloqueada hasta que la confirmés de nuevo.</dd></div>
      <div><dt className="font-semibold text-slate-800">Restaurar ses_global</dt><dd>No se hace desde esta pantalla: sigue el procedimiento manual de la guía de instalación.</dd></div>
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
  // El respaldo que se está por restaurar (se guarda su nombre: la lista se vuelve a pedir y sus objetos cambian).
  const [seleccion, setSeleccion] = useState(null)
  // El estado de mantenimiento ACTUAL de la empresa de la última restauración (el resultado de la operación es histórico) y un contador para volver a consultarlo.
  const [filaRestaurada, setFilaRestaurada] = useState(null)
  const [consultas, setConsultas] = useState(0)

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

  const idRestaurada = operacion?.tipo === 'restauracion' && operacion.estado !== 'EN_CURSO' ? operacion.empresa?.id ?? null : null
  useEffect(() => {
    let vigente = true
    const consultar = async () => {
      if (!idRestaurada) { setFilaRestaurada(null); return }
      try {
        const fila = (await listarMantenimientos()).find((e) => e.empresaId === idRestaurada) ?? null
        if (vigente) setFilaRestaurada(fila)
      } catch {
        if (vigente) setFilaRestaurada(null) // sin consulta no se afirma ningún estado
      }
    }
    // Al abrir, al cambiar la operación, al pedirlo («Actualizar consulta», cerrar el panel) y cada 10 s mientras haya una restauración a la vista.
    const inicial = window.setTimeout(consultar, 0)
    const intervalo = idRestaurada ? window.setInterval(consultar, 10_000) : null
    return () => { vigente = false; window.clearTimeout(inicial); if (intervalo) window.clearInterval(intervalo) }
  }, [idRestaurada, operacion?.id, operacion?.estado, consultas])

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

  const elegido = useMemo(() => respaldos.find((r) => r.archivo === seleccion) ?? null, [respaldos, seleccion])
  const empresaElegida = elegido ? empresaDelRespaldo(elegido, empresas) : null

  const restaurar = async () => {
    if (enviando || !elegido || !empresaElegida) return
    setEnviando(true)
    try {
      await lanzar(
        { restauracion: true, empresa: empresaElegida.razonSocial, archivo: elegido.archivo, coincide: (op) => op.tipo === 'restauracion' && op.empresa?.id === empresaElegida.id },
        () => pedirRestauracion({ empresa: empresaElegida.id, archivo: elegido.archivo }),
      )
    } finally {
      setEnviando(false)
    }
  }

  const esRestauracion = ventana?.restauracion === true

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
      subtitle="Los respaldos de las empresas y de ses_global, y la restauración de una empresa."
      icon={Archive}
      actions={<SESButton size="sm" variant="secondary" icon={RefreshCw} onClick={() => { cargarEmpresas(); cargarLista(); setConsultas((n) => n + 1) }}>Actualizar consulta</SESButton>}
      contentClassName="p-0"
    >
      <Ayuda />
      <div className="space-y-6 p-5">
        <VentanaOperacion
          ventana={ventana}
          operacion={operacion}
          onCerrar={cerrar}
          titulo={esRestauracion ? 'Restauración' : 'Respaldo'}
          presentar={esRestauracion ? presentarRestauracion : presentarRespaldo}
          datos={(vista) => (esRestauracion
            ? [
              ['Empresa', vista?.empresa?.razonSocial ?? ventana?.empresa],
              ['Instancia de la empresa', vista?.instancia],
              ['Respaldo', vista?.archivo ?? ventana?.archivo],
            ]
            : [
              ['Qué se respalda', (vista?.global ?? ventana?.global) ? 'ses_global' : (vista?.empresa?.razonSocial ?? ventana?.empresa)],
              ['Instancia de la empresa', vista?.instancia],
              ['Archivo', vista?.informe?.archivo],
            ])}
          detalle={(vista) => (vista.tipo === 'restauracion'
            ? vista.estado === 'COMPLETADA' && vista.informe && (
              <div className="mt-4 space-y-1">
                <p className="font-medium text-slate-900">Base restaurada</p>
                <p>La base anterior quedó conservada como <strong className="[overflow-wrap:anywhere]">{vista.informe.basePrevia}</strong>; no se elimina.</p>
                {vista.informe.documentos?.enRespaldo != null && <p>Documentos PDF del respaldo: {vista.informe.documentos.enRespaldo} (repuestos que faltaban: {vista.informe.documentos.aAgregar ?? 0})</p>}
                <p className="font-medium text-slate-900">La empresa sigue detenida: habilitala desde el panel de restauración.</p>
              </div>
            )
            : vista.estado === 'COMPLETADA' && vista.informe && (
            <div className="mt-4 space-y-1">
              <p className="font-medium text-slate-900">Respaldo generado</p>
              <p className="[overflow-wrap:anywhere]">{vista.informe.archivo}</p>
              {vista.informe.documentos != null && vista.informe.tipo === 'empresa' && <p>Documentos PDF incluidos: {vista.informe.documentos}</p>}
              {vista.informe.sha256 && <p className="text-xs text-slate-500 [overflow-wrap:anywhere]">SHA-256: {vista.informe.sha256}</p>}
            </div>
          ))}
        />

        {operacion && (
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Última operación de respaldo o restauración</p>
            <ResumenOperacion
              operacion={operacion}
              resultado={presentarOperacion(operacion)}
              asunto={asuntoOperacion(operacion)}
              alVerDetalle={() => verDetalle({ restauracion: operacion.tipo === 'restauracion', global: operacion.global, empresa: operacion.empresa?.razonSocial ?? null, archivo: operacion.archivo, id: operacion.id })}
              nota={estadoActualRestauracion(operacion, filaRestaurada)}
            />
          </div>
        )}

        {elegido && empresaElegida && (
          <RestauracionPanel
            key={elegido.archivo}
            respaldo={elegido}
            empresa={empresaElegida}
            operacion={operacion}
            enCurso={enCurso}
            enviando={enviando}
            alRestaurar={restaurar}
            alHabilitar={() => { setSeleccion(null); setConsultas((n) => n + 1) }}
            alCerrar={() => { setSeleccion(null); setConsultas((n) => n + 1) }}
          />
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
                  <td className="px-5 py-4"><SESBadge variant="info">Respaldo en caliente</SESBadge><p className="mt-1 max-w-md text-xs text-slate-500">No hace falta detenerla: se respalda sin detener a sus usuarios, esté operando o en mantenimiento.</p></td>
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
          {enCurso && <p className="text-xs text-slate-500">Hay una operación de respaldo o restauración en curso en el servidor: esperá a que termine para pedir otra.</p>}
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
                <th className="px-5 py-3 text-right font-semibold">Acción</th>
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
                  <td className="px-5 py-3 text-right">
                    {empresaDelRespaldo(respaldo, empresas)
                      ? <SESButton size="sm" variant="secondary" disabled={enCurso} onClick={() => setSeleccion(respaldo.archivo)} title="Abre el panel para restaurar la empresa desde este respaldo">Restaurar</SESButton>
                      : <span className="block max-w-[14rem] text-xs text-slate-500">{motivoSinRestauracion(respaldo, empresas)}</span>}
                  </td>
                </tr>
              ))}
              {lista && visibles.length === 0 && <tr><td colSpan={6} className="px-5 py-6 text-center text-slate-500">No hay respaldos para mostrar.</td></tr>}
              {!lista && !errorLista && <tr><td colSpan={6} className="px-5 py-6 text-center text-slate-500">Consultando los respaldos…</td></tr>}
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
