import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import SESTopBar from "@/components/ui/layout/SESTopBar.jsx";
import { useAuth } from "@/context/AuthContext.jsx";
import { useMantenimiento } from "@/context/MantenimientoContext.jsx";
import { filtrarMenuPorOcr } from "@/components/ocr/ocrHabilitado.js";
import { useOcrHabilitado } from "@/components/ocr/useOcrHabilitado.js";
import {
  ShoppingCart,
  FileText,
  Package,
  Truck,
  BarChart3,
  Users,
  SlidersHorizontal,
  Wallet,
  Banknote,
  ChevronLeft,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils";

const menuPrincipal = [
  { label: "Nuevo comprobante", to: "/comprobantes/nuevo", icon: FileText, end: true },
  { label: "Comprobantes", to: "/comprobantes", icon: FileText, end: true, activoEn: "/comprobantes/remitos" },
  { label: "Importación de comprobantes", to: "/documentos-compras", icon: FileText, requiereOcr: true },
  { label: "Órdenes de compra", to: "/ordenes-compra", icon: ShoppingCart },
  { label: "Recepciones", to: "/recepciones", icon: Package },
  { label: "Proveedores", to: "/proveedores", icon: Truck },
  { label: "Pagos", icon: Banknote, opciones: [{ label: "Nueva Orden de Pago", to: "/pagos/nueva-orden" }] },
  { label: "Tesorería", to: "/tesoreria", icon: Wallet },
  { label: "Artículos", to: "/articulos", icon: Package },
  { label: "Reportes", to: "/reportes", icon: BarChart3 },
];

// Con un mantenimiento anunciado las opciones del menú quedan deshabilitadas; el trabajo abierto se puede terminar.
function ZonaMenu({ children }) {
  const { enMantenimiento } = useMantenimiento();
  return (
    <div inert={enMantenimiento} aria-disabled={enMantenimiento} className={cn("space-y-1", enMantenimiento && "opacity-40")}>
      {children}
    </div>
  );
}

function EnlacesMenu({ onNavigate }) {
  // Con el OCR deshabilitado (parámetro ocr.habilitado) o sin poder saberlo no se ofrece Documentos de Compras.
  const ocrHabilitado = useOcrHabilitado();
  const { pathname } = useLocation();
  return filtrarMenuPorOcr(menuPrincipal, ocrHabilitado).map((item) => {
    const Icon = item.icon;

    // Un grupo no navega: rotula sus opciones, que se muestran debajo.
    if (item.opciones) {
      return (
        <div key={item.label} role="group" aria-label={item.label}>
          <div className="flex items-center gap-3 px-4 py-3 text-sm font-medium text-slate-400">
            <Icon size={19} />
            <span>{item.label}</span>
          </div>
          {item.opciones.map((opcion) => (
            <NavLink
              key={opcion.to}
              to={opcion.to}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  "block rounded-xl py-3 pl-12 pr-4 text-sm font-medium transition",
                  isActive ? "bg-blue-600 text-white shadow-[0_8px_18px_rgba(37,99,235,.35)]" : "text-slate-300 hover:bg-slate-800 hover:text-white"
                )
              }
            >
              {opcion.label}
            </NavLink>
          ))}
        </div>
      );
    }

    return (
      <NavLink
        key={item.label}
        to={item.to}
        end={item.end}
        onClick={onNavigate}
        className={({ isActive }) =>
          cn(
            "flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition",
            isActive || (item.activoEn && pathname.startsWith(item.activoEn))
              ? "bg-blue-600 text-white shadow-[0_8px_18px_rgba(37,99,235,.35)]"
              : "text-slate-300 hover:bg-slate-800 hover:text-white"
          )
        }
      >
        <Icon size={19} />
        <span>{item.label}</span>
      </NavLink>
    );
  });
}

function EnlaceParametros({ onNavigate }) {
  return (
    <NavLink
      to="/parametros"
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          "flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition",
          isActive
            ? "bg-blue-600 text-white shadow-[0_8px_18px_rgba(37,99,235,.35)]"
            : "text-slate-300 hover:bg-slate-800 hover:text-white"
        )
      }
    >
      <SlidersHorizontal size={19} />
      <span>Parámetros</span>
    </NavLink>
  );
}

function EnlaceUsuarios({ onNavigate }) {
  return (
    <NavLink
      to="/usuarios"
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          "flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition",
          isActive
            ? "bg-blue-600 text-white shadow-[0_8px_18px_rgba(37,99,235,.35)]"
            : "text-slate-300 hover:bg-slate-800 hover:text-white"
        )
      }
    >
      <Users size={19} />
      <span>Usuarios</span>
    </NavLink>
  );
}

function EnlaceTesoreria({ onNavigate }) {
  return (
    <NavLink
      to="/configuracion/tesoreria"
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          "flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition",
          isActive
            ? "bg-blue-600 text-white shadow-[0_8px_18px_rgba(37,99,235,.35)]"
            : "text-slate-300 hover:bg-slate-800 hover:text-white"
        )
      }
    >
      <Wallet size={19} />
      <span>Tesorería</span>
    </NavLink>
  );
}

export default function SESLayout({ children }) {
  const { usuario } = useAuth();
  const [menuMovilAbierto, setMenuMovilAbierto] = useState(false);
  const puedeAdministrarUsuarios = usuario?.rol === "ADMIN_EMPRESA";

  useEffect(() => {
    if (!menuMovilAbierto) return undefined;

    const overflowAnterior = document.body.style.overflow;
    const cerrarConEscape = (event) => {
      if (event.key === "Escape") setMenuMovilAbierto(false);
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", cerrarConEscape);

    return () => {
      document.body.style.overflow = overflowAnterior;
      window.removeEventListener("keydown", cerrarConEscape);
    };
  }, [menuMovilAbierto]);

  useEffect(() => {
    const viewportEscritorio = window.matchMedia("(min-width: 1024px)");
    const cerrarAlMostrarSidebar = (event) => {
      if (event.matches) setMenuMovilAbierto(false);
    };

    viewportEscritorio.addEventListener("change", cerrarAlMostrarSidebar);
    return () => viewportEscritorio.removeEventListener("change", cerrarAlMostrarSidebar);
  }, []);

  const abrirMenuMovil = () => {
    if (window.matchMedia("(max-width: 1023px)").matches) {
      setMenuMovilAbierto(true);
    }
  };

  const cerrarMenuMovil = () => setMenuMovilAbierto(false);

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <aside
        className="
          fixed left-0 top-0 z-30 hidden h-screen w-72
          border-r border-slate-800
          bg-slate-900 text-white
          shadow-[8px_0_30px_rgba(15,23,42,.18)]
          lg:flex lg:flex-col
        "
      >
        <div className="px-7 py-7">
          <div className="text-2xl font-bold tracking-tight">SES ERP</div>
          <div className="mt-1 text-sm text-slate-400">Módulo de Compras</div>
        </div>

        <nav className="flex-1 space-y-1 px-3">
          <div className="mb-3 px-4 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Compras
          </div>

          <ZonaMenu>
            <EnlacesMenu />
          </ZonaMenu>
        </nav>

        <div className="border-t border-slate-800 p-3">
          {puedeAdministrarUsuarios && (
            <>
              <ZonaMenu>
                <div className="mb-2 px-4 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Configuración
                </div>
                <EnlaceUsuarios />
                <EnlaceParametros />
                <EnlaceTesoreria />
              </ZonaMenu>
            </>
          )}

          <button className="mt-2 flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-slate-400 hover:bg-slate-800 hover:text-white">
            <ChevronLeft size={19} />
            <span>Ocultar menú</span>
          </button>
        </div>
      </aside>

      {menuMovilAbierto && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Cerrar menú"
            className="absolute inset-0 bg-slate-950/60"
            onClick={cerrarMenuMovil}
          />

          <aside
            id="ses-menu-movil"
            role="dialog"
            aria-modal="true"
            aria-label="Menú de navegación"
            className="relative z-10 flex h-full w-[min(18rem,85vw)] flex-col bg-slate-900 text-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 px-7 py-7">
              <div>
                <div className="text-2xl font-bold tracking-tight">SES ERP</div>
                <div className="mt-1 text-sm text-slate-400">Módulo de Compras</div>
              </div>
              <button
                type="button"
                aria-label="Cerrar menú"
                onClick={cerrarMenuMovil}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <X size={22} />
              </button>
            </div>

            <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-4">
              <div className="mb-3 px-4 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Compras
              </div>
              <ZonaMenu>
                <EnlacesMenu onNavigate={cerrarMenuMovil} />
              </ZonaMenu>
            </nav>

            {puedeAdministrarUsuarios && (
              <div className="border-t border-slate-800 p-3">
                <div className="mb-2 px-4 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Configuración
                </div>
                <ZonaMenu>
                  <EnlaceUsuarios onNavigate={cerrarMenuMovil} />
                  <EnlaceParametros onNavigate={cerrarMenuMovil} />
                  <EnlaceTesoreria onNavigate={cerrarMenuMovil} />
                </ZonaMenu>
              </div>
            )}
          </aside>
        </div>
      )}

      <div className="lg:pl-72">
  <SESTopBar onMenuClick={abrirMenuMovil} menuExpanded={menuMovilAbierto} />
  <main className="p-8">
    {children}
  </main>
</div>
    </div>
  );
}
