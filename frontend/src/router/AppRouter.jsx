import { useCallback, useEffect, useState, useRef } from 'react'
import { Routes, Route, NavLink, Navigate, useNavigate, useParams } from 'react-router-dom'
import SESLayout from "@/components/ui/layout/SESLayout.jsx";

import LoginPage from '../components/auth/LoginPage.jsx'
import AdminPage from '../components/admin/AdminPage.jsx'
import SESCapturaInicioPage from '../components/captura/SESCapturaInicioPage.jsx'
import SESCapturaLayout from '../components/captura/SESCapturaLayout.jsx'
import SESCapturaNoEncontradaPage from '../components/captura/SESCapturaNoEncontradaPage.jsx'
import SESCapturaSinEmpresaPage from '../components/captura/SESCapturaSinEmpresaPage.jsx'
import CapturaComprobantePage from '../components/captura/comprobantes/CapturaComprobantePage.jsx'
import UsuariosEmpresaPage from '../components/usuarios/UsuariosEmpresaPage.jsx'
import ParametrosEmpresaPage from '../components/parametros/ParametrosEmpresaPage.jsx'
import MovimientosTesoreriaPage from '../components/tesoreria/MovimientosTesoreriaPage.jsx'
import TesoreriaConfiguracionPage from '../components/tesoreria/TesoreriaConfiguracionPage.jsx'
import NuevaOrdenPagoPage from '../components/pagos/NuevaOrdenPagoPage.jsx'
import DocumentosComprasPage from '../components/documentos/DocumentosComprasPage.jsx'
import RevisionDocumentoComprasPage from '../components/documentos/RevisionDocumentoComprasPage.jsx'
import IngresoDocumentoComprasPage from '../components/documentos/IngresoDocumentoComprasPage.jsx'
import LaboratorioIaPage from '../components/laboratorioIa/LaboratorioIaPage.jsx'
import LaboratorioIaSelectorPage from '../components/laboratorioIa/LaboratorioIaSelectorPage.jsx'
import Labo2Page from '../components/labo2/Labo2Page.jsx'
import Labo2ImagenDirectaPage from '../components/labo2/Labo2ImagenDirecta.jsx'
import Labo2ReviewPage from '../components/labo2/Labo2ReviewPage.jsx'
import PreparacionFacturaPage from '../components/facturasIa/PreparacionFacturaPage.jsx'
import RevisionFacturaPage from '../components/facturasIa/RevisionFacturaPage.jsx'
import IngresoFacturaPage from '../components/facturasIa/IngresoFacturaPage.jsx'
import RutaConReserva from '../components/reservas/RutaConReserva.jsx'
import RutaOcr from '../components/ocr/RutaOcr.jsx'
import { useOcrHabilitado } from '../components/ocr/useOcrHabilitado.js'
import { laboratorioIaHabilitado, reviewV2Habilitada } from '../components/laboratorioIa/laboratorioIaEstado.js'
import ProveedoresList from '../components/proveedores/ProveedoresList.jsx'
import CuentaCorrientePage from '../components/cuentaCorriente/CuentaCorrientePage.jsx'
import ArticulosList from '../components/articulos/ArticulosList.jsx'
import NuevoComprobante from '../components/comprobantes/NuevoComprobante.jsx'
import ListadoComprobantes from '../components/comprobantes/listado/ListadoComprobantes.jsx'
import DetalleComprobante from '../components/comprobantes/detalle/DetalleComprobante.jsx'
import DetallePago from '../components/comprobantes/detalle/DetallePago.jsx'
import DetalleActo from '../components/comprobantes/detalle/DetalleActo.jsx'
import DetalleRemito from '../components/comprobantes/remitos/DetalleRemito.jsx'
import ListadoRemitos from '../components/comprobantes/remitos/ListadoRemitos.jsx'
import SESButton from '../components/ui/actions/SESButton.jsx'
import UIDesign from '../components/ui/UIDesign.jsx'
import SESConfirmDialog from '../components/ui/feedback/SESConfirmDialog.jsx'
import { ESTADOS_AUTH, useAuth } from '../context/AuthContext.jsx'
import apiClient from '../services/apiClient.js'
import { ORIGEN_NUEVO_COMPROBANTE } from '../components/documentos/documentosComprasNavegacion.js'
import {
  MOTIVOS_INDISPONIBILIDAD,
  verificarDisponibilidadCompras,
  verificarDisponibilidadGestionVentas,
} from '../services/disponibilidadService.js'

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

function ComprobantesPage({ iniciarAlta = false, remitos = false }) {
  const ocrHabilitado = useOcrHabilitado()

  const navigate = useNavigate()
  const [modo, setModo] = useState('lista')
  const listadoRef = useRef(null)
  const [verificandoPendientes, setVerificandoPendientes] = useState(false)
  const [avisoPendientes, setAvisoPendientes] = useState(null)
  const [avisoDisponibilidad, setAvisoDisponibilidad] = useState(null)
  const [avisoGestionVentas, setAvisoGestionVentas] = useState(null)

  const verificarPendientes = useCallback(async () => {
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
      const response = await apiClient('/comprobantes/reconciliar-pendientes')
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
      // Reconciliación parcial: lo resuelto cambia la tabla y el aviso del listado, si sigue en pantalla.
      if (data.resueltos?.length) listadoRef.current?.recargar()
    } catch {
      setAvisoDisponibilidad(MOTIVOS_INDISPONIBILIDAD.BACKEND_NO_DISPONIBLE)
    } finally {
      setVerificandoPendientes(false)
    }
  }, [])

  useEffect(() => {
    if (!iniciarAlta) return undefined
    const verificacionId = window.setTimeout(verificarPendientes, 0)
    return () => window.clearTimeout(verificacionId)
  }, [iniciarAlta, verificarPendientes])

  const volverALista = () => {
    setModo('lista')

    if (iniciarAlta) {
      navigate('/comprobantes')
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
    return (
      <NuevoComprobante
        onCancelar={volverALista}
        onDesdeDocumento={ocrHabilitado ? () => navigate('/documentos-compras', {
          state: { origen: ORIGEN_NUEVO_COMPROBANTE },
        }) : undefined}
      />
    )
  }

  const botonNuevo = (
    <SESButton onClick={verificarPendientes} disabled={verificandoPendientes}>
      {verificandoPendientes ? 'Verificando...' : '+ Nuevo comprobante'}
    </SESButton>
  )

  return (
    <>
      {remitos ? <ListadoRemitos acciones={botonNuevo} /> : (
        <ListadoComprobantes
          ref={listadoRef}
          acciones={botonNuevo}
        />
      )}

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

    </>
  )
}

// Laboratorio 2 es experimental y su recorrido termina en la confirmación experimental del Review: ya no continúa a NuevoComprobante. La URL directa del antiguo Ingreso
// experimental (/labo-2/ingreso) no abre la pantalla: vuelve al Review. El componente histórico se conserva, sin ruta.
function RedirigirIngresoLabo2() {
  const { documentoId } = useParams()
  return <Navigate to={`/documentos-compras/${encodeURIComponent(documentoId)}/labo-2/review`} replace />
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
    return (
      <Routes>
        <Route
          path="/captura"
          element={
            <SESCapturaLayout>
              <SESCapturaSinEmpresaPage />
            </SESCapturaLayout>
          }
        />
        <Route
          path="/captura/*"
          element={
            <SESCapturaLayout>
              <SESCapturaNoEncontradaPage />
            </SESCapturaLayout>
          }
        />
        <Route path="*" element={<AdminPage usuario={usuario} onCerrarSesion={cerrarSesion} />} />
      </Routes>
    )
  }

  return (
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
          path="/proveedores/cuenta-corriente"
          element={
            <SESLayout>
              <CuentaCorrientePage />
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
          path="/comprobantes/remitos"
          element={
            <SESLayout>
              <ComprobantesPage remitos />
            </SESLayout>
          }
        />

        <Route
          path="/comprobantes/remitos/:id"
          element={
            <SESLayout>
              <DetalleRemito />
            </SESLayout>
          }
        />

        <Route
          path="/comprobantes/pagos/:id"
          element={
            <SESLayout>
              <DetallePago />
            </SESLayout>
          }
        />

        <Route
          path="/comprobantes/actos/:id"
          element={
            <SESLayout>
              <DetalleActo />
            </SESLayout>
          }
        />

        <Route
          path="/comprobantes/:id"
          element={
            <SESLayout>
              <DetalleComprobante />
            </SESLayout>
          }
        />

        <Route
          path="/usuarios"
          element={
            usuario?.rol === 'ADMIN_EMPRESA'
              ? (
                  <SESLayout>
                    <UsuariosEmpresaPage />
                  </SESLayout>
                )
              : <Navigate to="/" replace />
          }
        />

        <Route
          path="/parametros"
          element={
            usuario?.rol === 'ADMIN_EMPRESA'
              ? (
                  <SESLayout>
                    <ParametrosEmpresaPage />
                  </SESLayout>
                )
              : <Navigate to="/" replace />
          }
        />

        <Route
          path="/pagos/nueva-orden"
          element={
            <SESLayout>
              <NuevaOrdenPagoPage />
            </SESLayout>
          }
        />

        <Route
          path="/tesoreria"
          element={
            <SESLayout>
              <MovimientosTesoreriaPage />
            </SESLayout>
          }
        />

        <Route
          path="/configuracion/tesoreria"
          element={
            usuario?.rol === 'ADMIN_EMPRESA'
              ? (
                  <SESLayout>
                    <TesoreriaConfiguracionPage />
                  </SESLayout>
                )
              : <Navigate to="/" replace />
          }
        />

        <Route
          path="/captura/comprobantes/nueva"
          element={
            <SESCapturaLayout>
              <RutaOcr destino="/captura" textoEnlace="Volver al inicio"><CapturaComprobantePage /></RutaOcr>
            </SESCapturaLayout>
          }
        />

        <Route
          path="/comprobantes/nuevo"
          element={
            <SESLayout>
              <ComprobantesPage iniciarAlta />
            </SESLayout>
          }
        />

        <Route
          path="/documentos-compras"
          element={
            <SESLayout>
              <RutaOcr><DocumentosComprasPage /></RutaOcr>
            </SESLayout>
          }
        />

        {/* Review V2: revisión manual alternativa, experimental; sólo en desarrollo. */}
        {reviewV2Habilitada() && (
          <Route
            path="/documentos-compras/:documentoId/revisar"
            element={
              <SESLayout>
                <RutaOcr><RutaConReserva>
                  <RevisionDocumentoComprasPage />
                </RutaConReserva></RutaOcr>
              </SESLayout>
            }
          />
        )}

        {/* Ingreso de Review V2: carga sólo los datos del documento; sólo en desarrollo. El circuito operativo usa «ingreso-factura». */}
        {reviewV2Habilitada() && (
          <Route
            path="/documentos-compras/:documentoId/ingresar"
            element={
              <SESLayout>
                <RutaOcr><RutaConReserva>
                  <IngresoDocumentoComprasPage />
                </RutaConReserva></RutaOcr>
              </SESLayout>
            }
          />
        )}

        {/* Laboratorio IA: experimental y de sólo lectura; sólo en desarrollo o con su bandera. */}
        {laboratorioIaHabilitado() && (
          <Route
            path="/documentos-compras/laboratorio-ia"
            element={
              <SESLayout>
                <LaboratorioIaSelectorPage />
              </SESLayout>
            }
          />
        )}

        {laboratorioIaHabilitado() && (
          <Route
            path="/documentos-compras/:documentoId/laboratorio-ia"
            element={
              <SESLayout>
                <RutaConReserva>
                  <LaboratorioIaPage />
                </RutaConReserva>
              </SESLayout>
            }
          />
        )}

        {/* Laboratorio 2: experimental; misma bandera que el Laboratorio IA. */}
        {laboratorioIaHabilitado() && (
          <Route
            path="/documentos-compras/imagen-directa"
            element={
              <SESLayout>
                <Labo2ImagenDirectaPage />
              </SESLayout>
            }
          />
        )}

        {/* Circuito operativo principal: Preparación de factura. No depende del Laboratorio IA; la bandeja llega acá (rutaRegistroDocumento.js).
            Labo2Page, Labo2ReviewPage y sus rutas /labo-2… se conservan como referencia experimental. */}
        <Route
          path="/documentos-compras/:documentoId/preparacion-factura"
          element={
            <SESLayout>
              <RutaOcr><PreparacionFacturaPage /></RutaOcr>
            </SESLayout>
          }
        />

        {/* Circuito operativo: Revisión de factura e ingreso (NuevoComprobante sin cambios). */}
        <Route
          path="/documentos-compras/:documentoId/revision-factura"
          element={
            <SESLayout>
              <RutaOcr><RevisionFacturaPage /></RutaOcr>
            </SESLayout>
          }
        />

        <Route
          path="/documentos-compras/:documentoId/ingreso-factura"
          element={
            <SESLayout>
              <RutaOcr><IngresoFacturaPage /></RutaOcr>
            </SESLayout>
          }
        />

        {laboratorioIaHabilitado() && (
          <Route
            path="/documentos-compras/:documentoId/labo-2"
            element={
              <SESLayout>
                <RutaConReserva>
                  <Labo2Page />
                </RutaConReserva>
              </SESLayout>
            }
          />
        )}

        {laboratorioIaHabilitado() && (
          <Route
            path="/documentos-compras/:documentoId/labo-2/review"
            element={
              <SESLayout>
                <RutaConReserva>
                  <Labo2ReviewPage />
                </RutaConReserva>
              </SESLayout>
            }
          />
        )}

        {laboratorioIaHabilitado() && (
          <Route
            path="/documentos-compras/:documentoId/labo-2/ingreso"
            element={<RedirigirIngresoLabo2 />}
          />
        )}

        <Route
          path="/captura"
          element={
            <SESCapturaLayout>
              <SESCapturaInicioPage />
            </SESCapturaLayout>
          }
        />

        <Route
          path="/captura/*"
          element={
            <SESCapturaLayout>
              <SESCapturaNoEncontradaPage />
            </SESCapturaLayout>
          }
        />

        {import.meta.env.DEV && (
          <Route
            path="/ui"
            element={
              <SESLayout>
                <UIDesign />
              </SESLayout>
            }
          />
        )}

      </Routes>
  )
}
