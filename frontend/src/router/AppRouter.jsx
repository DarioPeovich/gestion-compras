import { useState } from 'react'
import { BrowserRouter, Routes, Route, NavLink } from 'react-router-dom'
import SESLayout from "@/components/ui/layout/SESLayout.jsx";

import LoginPage from '../components/auth/LoginPage.jsx'
import ProveedoresList from '../components/proveedores/ProveedoresList.jsx'
import ArticulosList from '../components/articulos/ArticulosList.jsx'
import NuevoComprobante from '../components/comprobantes/NuevoComprobante.jsx'
import UIDesign from '../components/ui/UIDesign.jsx'
import SESConfirmDialog from '../components/ui/feedback/SESConfirmDialog.jsx'
import { ESTADOS_AUTH, useAuth } from '../context/AuthContext.jsx'
import {
  MOTIVOS_INDISPONIBILIDAD,
  verificarDisponibilidadCompras,
  verificarDisponibilidadGestionVentas,
} from '../services/disponibilidadService.js'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'

function VistaCentrada({ children }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-6 text-center">
      {children}
    </main>
  )
}

function VistaErrorInicializacion({ onReintentar }) {
  return (
    <VistaCentrada>
      <section className="max-w-md rounded-2xl border border-red-100 bg-white p-8 shadow-lg">
        <h1 className="text-xl font-semibold text-slate-900">No fue posible iniciar SES</h1>
        <p className="mt-3 text-sm text-slate-600">
          No se pudo verificar la sesión. Revisá la conexión e intentá nuevamente.
        </p>
        <button
          type="button"
          onClick={onReintentar}
          className="mt-6 rounded-xl bg-blue-700 px-5 py-3 text-sm font-medium text-white hover:bg-blue-800"
        >
          Volver a intentar
        </button>
      </section>
    </VistaCentrada>
  )
}

function VistaAdministracion({ usuario, onCerrarSesion }) {
  const [cerrando, setCerrando] = useState(false)
  const [error, setError] = useState('')

  const cerrar = async () => {
    if (cerrando) return
    setCerrando(true)
    setError('')
    try {
      await onCerrarSesion()
    } catch {
      setError('No fue posible cerrar la sesión. Intentá nuevamente.')
      setCerrando(false)
    }
  }

  return (
    <main className="min-h-screen bg-slate-100 px-6 py-12">
      <section className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-8 shadow-lg">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-blue-700">SES ERP</p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Administración del sistema</h1>
        <p className="mt-6 text-sm text-slate-600">
          Usuario: <span className="font-semibold text-slate-900">{usuario.login}</span>
        </p>
        <p className="mt-3 text-sm text-slate-600">
          Las funciones administrativas se incorporarán en próximas etapas.
        </p>
        {error && <p role="alert" className="mt-5 text-sm text-red-700">{error}</p>}
        <button
          type="button"
          disabled={cerrando}
          onClick={cerrar}
          className="mt-8 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {cerrando ? 'Cerrando sesión...' : 'Cerrar sesión'}
        </button>
      </section>
    </main>
  )
}

function Layout({ children }) {
  return (
    <div className="min-h-screen bg-gray-100">

      <header className="bg-slate-800 text-white px-6 py-4 shadow">
        <h1 className="text-xl font-bold">
          SES ERP
        </h1>
        <p className="text-sm text-slate-300">
          Módulo de Compras
        </p>
      </header>

      <nav className="bg-white border-b border-gray-200 px-6">
        <div className="flex gap-6">

          <NavLink
            to="/proveedores"
            className={({ isActive }) =>
              `py-3 text-sm font-medium border-b-2 ${
                isActive
                  ? 'border-blue-600 text-blue-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`
            }
          >
            Proveedores
          </NavLink>

          <NavLink
            to="/articulos"
            className={({ isActive }) =>
              `py-3 text-sm font-medium border-b-2 ${
                isActive
                  ? 'border-blue-600 text-blue-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`
            }
          >
            Artículos
          </NavLink>

          <NavLink
            to="/comprobantes"
            className={({ isActive }) =>
              `py-3 text-sm font-medium border-b-2 ${
                isActive
                  ? 'border-blue-600 text-blue-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`
            }
          >
            Comprobantes
          </NavLink>

          <NavLink
            to="/ui"
            className={({ isActive }) =>
              `py-3 text-sm font-medium border-b-2 ${
                isActive
                  ? 'border-blue-600 text-blue-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`
            }
          >
            UI
          </NavLink>

        </div>
      </nav>

      <main className="p-6">
        {children}
      </main>

    </div>
  )
}

function ComprobantesPage() {

  const [modo, setModo] = useState('lista')
  const [verificandoPendientes, setVerificandoPendientes] = useState(false)
  const [avisoPendientes, setAvisoPendientes] = useState(null)
  const [avisoDisponibilidad, setAvisoDisponibilidad] = useState(null)
  const [avisoGestionVentas, setAvisoGestionVentas] = useState(null)

  const verificarPendientes = async () => {
    setVerificandoPendientes(true)
    setAvisoPendientes(null)
    setAvisoDisponibilidad(null)
    setAvisoGestionVentas(null)
    try {
      const disponibilidad = await verificarDisponibilidadCompras()
      if (!disponibilidad.disponible) {
        setAvisoDisponibilidad(disponibilidad.motivo)
        return
      }

      setAvisoDisponibilidad(null)
      const disponibilidadGestionVentas = await verificarDisponibilidadGestionVentas()
      if (!disponibilidadGestionVentas.disponible) {
        setAvisoGestionVentas(disponibilidadGestionVentas.motivo)
        return
      }

      setAvisoGestionVentas(null)
      const response = await fetch(`${API_URL}/comprobantes/reconciliar-pendientes`)
      let data
      try {
        data = await response.json()
      } catch {
        setAvisoDisponibilidad(MOTIVOS_INDISPONIBILIDAD.RESPUESTA_INVALIDA)
        return
      }

      if (!response.ok || !data.ok) {
        setAvisoDisponibilidad(MOTIVOS_INDISPONIBILIDAD.RESPUESTA_INVALIDA)
        return
      }

      if (!data.hayPendientes) {
        setAvisoPendientes(null)
        setModo('nuevo')
        return
      }

      setAvisoPendientes(data.pendientes || [])
    } catch {
      setAvisoDisponibilidad(MOTIVOS_INDISPONIBILIDAD.BACKEND_NO_DISPONIBLE)
    } finally {
      setVerificandoPendientes(false)
    }
  }

  const detallePendientes = avisoPendientes?.length
    ? avisoPendientes.map((pendiente) =>
        `Comprobante pendiente\n\nID: ${pendiente.id}\nProveedor: ${pendiente.proveedor}\nTipo: ${pendiente.tipo}\nNúmero: ${pendiente.puntoVenta}-${pendiente.numero}\nTotal: $${Number(pendiente.total).toLocaleString('es-AR')}\nOperación: ${pendiente.operacionID}`
      ).join('\n\n')
    : 'No se pudieron obtener los datos del comprobante pendiente.'

  const mensajePendientes = (
    <>
      {`No fue posible confirmar una operación pendiente porque el servicio Gestión Ventas no está respondiendo.\n\nPara preservar la consistencia de la información, el ingreso de nuevos comprobantes permanecerá temporalmente bloqueado hasta verificar el estado de esta operación.\n\n${detallePendientes}\n\nComuníquese con el responsable del sistema.`.split('\n').map((linea, index) => (
        <span key={`${index}-${linea}`}>
          {linea}<br />
        </span>
      ))}
    </>
  )

  const mensajeDisponibilidad = avisoDisponibilidad === MOTIVOS_INDISPONIBILIDAD.DATABASE_NO_DISPONIBLE
    ? 'SES Compras no puede acceder temporalmente a la información del sistema.\n\nLa operación no puede continuar.\n\nComuníquese con el responsable del sistema.'
    : 'No fue posible comunicarse con el servidor de SES Compras.\n\nEl ingreso de nuevos comprobantes no puede continuar mientras el servicio no esté disponible.\n\nVerifique que el servicio se encuentre iniciado o comuníquese con el responsable del sistema.'

  const gestionVentasNoDisponible = avisoGestionVentas === MOTIVOS_INDISPONIBILIDAD.HFSQL_NO_DISPONIBLE
  const tituloGestionVentas = gestionVentasNoDisponible
    ? 'Gestión Ventas no disponible'
    : 'No fue posible verificar Gestión Ventas'
  const mensajeGestionVentas = gestionVentasNoDisponible
    ? 'Gestión Ventas está activa, pero no puede acceder temporalmente a la información del sistema.\n\nEl ingreso de nuevos comprobantes no puede continuar hasta restablecer la conexión.\n\nComuníquese con el responsable del sistema.'
    : 'No fue posible confirmar la disponibilidad del servicio Gestión Ventas.\n\nEl ingreso de nuevos comprobantes no puede continuar hasta verificar el estado del servicio.\n\nComuníquese con el responsable del sistema.'

  if (modo === 'nuevo') {
    return <NuevoComprobante onCancelar={() => setModo('lista')} />
  }

  return (
    <div className="bg-white rounded-lg shadow">

      <div className="px-6 py-4 border-b border-gray-200 flex justify-between items-center">

        <h2 className="text-lg font-semibold text-gray-700">
          Comprobantes
        </h2>

        <button
          onClick={verificarPendientes}
          disabled={verificandoPendientes}
          className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-medium hover:bg-blue-700"
        >
          {verificandoPendientes ? 'Verificando...' : '+ Nuevo comprobante'}
        </button>

      </div>

      <div className="p-6">
        <p className="text-gray-500 text-sm">
          No hay comprobantes registrados todavía.
        </p>
      </div>

      <SESConfirmDialog
        open={avisoPendientes !== null}
        title="Operación pendiente"
        message={mensajePendientes}
        confirmLabel="Volver a verificar"
        cancelLabel="Cerrar"
        loading={verificandoPendientes}
        onConfirm={verificarPendientes}
        onCancel={() => setAvisoPendientes(null)}
      />

      <SESConfirmDialog
        open={avisoDisponibilidad !== null}
        title="Servicio de Compras no disponible"
        message={mensajeDisponibilidad.split('\n').map((linea, index) => (
          <span key={`${index}-${linea}`}>
            {linea}<br />
          </span>
        ))}
        confirmLabel="Volver a intentar"
        cancelLabel="Cerrar"
        loading={verificandoPendientes}
        onConfirm={verificarPendientes}
        onCancel={() => setAvisoDisponibilidad(null)}
      />

      <SESConfirmDialog
        open={avisoGestionVentas !== null}
        title={tituloGestionVentas}
        message={mensajeGestionVentas.split('\n').map((linea, index) => (
          <span key={`${index}-${linea}`}>
            {linea}<br />
          </span>
        ))}
        confirmLabel="Volver a intentar"
        cancelLabel="Cerrar"
        loading={verificandoPendientes}
        onConfirm={verificarPendientes}
        onCancel={() => setAvisoGestionVentas(null)}
      />

    </div>
  )
}

export default function AppRouter() {
  const {
    estado,
    usuario,
    cerrarSesion,
    revalidarSesion,
  } = useAuth()

  if (estado === ESTADOS_AUTH.INICIALIZANDO) {
    return (
      <VistaCentrada>
        <p className="text-sm font-medium text-slate-600">Iniciando SES...</p>
      </VistaCentrada>
    )
  }

  if (estado === ESTADOS_AUTH.NO_AUTENTICADO) return <LoginPage />

  if (estado === ESTADOS_AUTH.ERROR) {
    return <VistaErrorInicializacion onReintentar={() => revalidarSesion().catch(() => {})} />
  }

  if (usuario?.rol === 'ADMIN_SES') {
    return <VistaAdministracion usuario={usuario} onCerrarSesion={cerrarSesion} />
  }

  return (

    <BrowserRouter>

      <Routes>

        <Route
          path="/"
          element={
            <SESLayout>
              <p className="text-gray-500">
                Seleccioná una sección del menú.
              </p>
            </SESLayout>
          }
        />

        <Route
          path="/proveedores"
          element={
            <SESLayout>
              <div className="bg-white rounded-lg shadow">
                <div className="px-6 py-4 border-b border-gray-200">
                  <h2 className="text-lg font-semibold text-gray-700">
                    Proveedores
                  </h2>
                </div>
                <ProveedoresList />
              </div>
            </SESLayout>
          }
        />

        <Route
          path="/articulos"
          element={
            <SESLayout>
              <div className="bg-white rounded-lg shadow">
                <div className="px-6 py-4 border-b border-gray-200">
                  <h2 className="text-lg font-semibold text-gray-700">
                    Catálogo de Artículos
                  </h2>
                </div>
                <ArticulosList />
              </div>
            </SESLayout>
          }
        />

        <Route
          path="/comprobantes"
          element={
            <SESLayout>
              <ComprobantesPage />
            </SESLayout>
          }
        />

        <Route
          path="/ui"
          element={
            <SESLayout>
              <UIDesign />
            </SESLayout>
          }
        />

      </Routes>

    </BrowserRouter>

  )
}
