import {
    Building2,
    Clock,
    Menu,
    ChevronDown,
    LogOut,
  } from "lucide-react";
import { useState } from "react";

import { useAuth } from "@/context/AuthContext.jsx";
import useSESToast from "@/components/ui/feedback/useSESToast";
import { API_URL } from "@/services/apiClient.js";

const etiquetaApiDev = (() => {
  if (!import.meta.env.DEV) return null;
  try {
    const url = new URL(API_URL);
    return `API :${url.port || (url.protocol === "https:" ? "443" : "80")}`;
  } catch {
    return "API inválida";
  }
})();
  
  export default function SESTopBar({
    module = "Compras",
    onMenuClick,
    menuExpanded = false,
  }) {
    const { empresa, usuario, cerrarSesion } = useAuth();
    const { showToast } = useSESToast();
    const [cerrandoSesion, setCerrandoSesion] = useState(false);
    const ahora = new Date();
    const inicialesUsuario = usuario.login.slice(0, 2).toUpperCase();
  
    const fecha = ahora.toLocaleDateString("es-AR");
    const hora = ahora.toLocaleTimeString("es-AR", {
      hour: "2-digit",
      minute: "2-digit",
    });

    const manejarCerrarSesion = async () => {
      if (cerrandoSesion) return;

      setCerrandoSesion(true);
      try {
        await cerrarSesion();
      } catch {
        showToast({
          type: "error",
          message: "No se pudo cerrar la sesión. Intentá nuevamente.",
        });
        setCerrandoSesion(false);
      }
    };
  
    return (
      <header className="sticky top-0 z-20 h-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="flex h-full items-center justify-between px-8">
  
          <div className="flex items-center gap-6">
            <button
              type="button"
              aria-label="Abrir menú de navegación"
              aria-controls="ses-menu-movil"
              aria-expanded={menuExpanded}
              onClick={onMenuClick}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <Menu size={22} />
            </button>
  
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                {module}
              </h1>
            </div>
          </div>
  
          <div className="hidden items-center gap-6 text-sm text-slate-700 lg:flex">

            {etiquetaApiDev && (
              <span
                title={API_URL}
                className="rounded-full border border-blue-200 bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-700"
              >
                {etiquetaApiDev}
              </span>
            )}
  
            <div className="flex items-center gap-2 border-r border-slate-200 pr-6">
              <Building2 size={19} className="text-slate-500" />
              <span>{empresa.razonSocial}</span>
              <ChevronDown size={16} className="text-slate-400" />
            </div>
  
            <div className="flex items-center gap-3 border-r border-slate-200 pr-6">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                {inicialesUsuario}
              </div>
              <span>{usuario.login}</span>
              <button
                type="button"
                onClick={manejarCerrarSesion}
                disabled={cerrandoSesion}
                className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <LogOut size={16} />
                <span>{cerrandoSesion ? "Cerrando…" : "Cerrar sesión"}</span>
              </button>
            </div>
  
            <div className="flex items-center gap-2 text-slate-600">
              <Clock size={18} className="text-slate-500" />
              <span>{fecha}</span>
              <span>{hora}</span>
            </div>
  
          </div>
  
        </div>
      </header>
    );
  }
