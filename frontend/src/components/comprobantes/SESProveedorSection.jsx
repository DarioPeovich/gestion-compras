import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";

import SESField from "../ui/forms/SESField";
import SESSearchBox from "../ui/forms/SESSearchBox";
import SESIconButton from "../ui/actions/SESIconButton";
import apiClient from "../../services/apiClient.js";

const MINIMO_BUSQUEDA = 2;
const DEMORA_BUSQUEDA_MS = 350;

export default function SESProveedorSection({
  proveedorId,
  proveedorSeleccionado,
  onSeleccionarProveedor,
  errores,
  ErrMsg,
}) {
  const [texto, setTexto] = useState(
    proveedorSeleccionado?.razon_social ?? ""
  );
  const [resultados, setResultados] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [busquedaRealizada, setBusquedaRealizada] = useState(false);
  const [error, setError] = useState("");
  const contenedorRef = useRef(null);
  const abortRef = useRef(null);

  const buscar = async (consulta, { inmediata = false } = {}) => {
    const termino = consulta.trim();
    if (termino.length < MINIMO_BUSQUEDA) {
      setResultados([]);
      setBusquedaRealizada(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBuscando(true);
    setError("");

    try {
      const response = await apiClient(
        `/proveedores/buscar?q=${encodeURIComponent(termino)}`,
        { signal: controller.signal }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo buscar proveedores");
      setResultados(Array.isArray(data.data) ? data.data : []);
      setBusquedaRealizada(true);
    } catch (err) {
      if (err.name !== "AbortError") {
        setResultados([]);
        setBusquedaRealizada(false);
        setError(err.message || "No se pudo buscar proveedores");
      }
    } finally {
      if (!controller.signal.aborted) setBuscando(false);
      if (inmediata && abortRef.current === controller) abortRef.current = null;
    }
  };

  useEffect(() => {
    const termino = texto.trim();
    if (
      termino.length < MINIMO_BUSQUEDA ||
      (proveedorSeleccionado && termino === proveedorSeleccionado.razon_social)
    ) {
      abortRef.current?.abort();
      return undefined;
    }

    const timeoutId = setTimeout(() => void buscar(termino), DEMORA_BUSQUEDA_MS);
    return () => clearTimeout(timeoutId);
  }, [texto, proveedorSeleccionado]);

  useEffect(() => {
    const cerrarAlHacerClickFuera = (event) => {
      if (!contenedorRef.current?.contains(event.target)) setResultados([]);
    };
    document.addEventListener("mousedown", cerrarAlHacerClickFuera);
    return () => {
      abortRef.current?.abort();
      document.removeEventListener("mousedown", cerrarAlHacerClickFuera);
    };
  }, []);

  const seleccionar = (proveedor) => {
    onSeleccionarProveedor(proveedor);
    setTexto(proveedor.razon_social);
    setResultados([]);
    setBusquedaRealizada(false);
    setError("");
  };

  const sincronizar = async () => {
    setSincronizando(true);
    setError("");
    try {
      const response = await apiClient("/sync/proveedores", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo actualizar proveedores");
      if (texto.trim().length >= MINIMO_BUSQUEDA) {
        await buscar(texto, { inmediata: true });
      }
    } catch (err) {
      setError(err.message || "No se pudo actualizar proveedores");
    } finally {
      setSincronizando(false);
    }
  };

  const condicionIva =
    proveedorSeleccionado?.condicion_iva ??
    proveedorSeleccionado?.condicionIVA ??
    proveedorSeleccionado?.iva_condicion ??
    proveedorSeleccionado?.condicion_fiscal ??
    proveedorSeleccionado?.responsable_iva ??
    null;

  return (
    <>
      <SESField label="Proveedor" required className="col-span-12 md:col-span-6">
        <div ref={contenedorRef} className="relative">
          <div className="flex items-center gap-2">
            <SESSearchBox
              value={texto}
              onChange={(event) => {
                const nuevoTexto = event.target.value;
                setTexto(nuevoTexto);
                setError("");
                if (nuevoTexto.trim().length < MINIMO_BUSQUEDA) {
                  abortRef.current?.abort();
                  setResultados([]);
                  setBusquedaRealizada(false);
                  setBuscando(false);
                }
              }}
              onClear={() => {
                setTexto("");
                setResultados([]);
                setBusquedaRealizada(false);
                setError("");
              }}
              placeholder="Buscar por razón social o CUIT"
              className={errores.proveedorId ? "border-red-400" : ""}
            />
            <SESIconButton
              icon={RefreshCw}
              label="Actualizar proveedores"
              variant="secondary"
              size="lg"
              disabled={sincronizando}
              onClick={sincronizar}
              className={sincronizando ? "animate-pulse" : ""}
            />
          </div>

          {(resultados.length > 0 || busquedaRealizada) && (
            <div className="absolute z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
              {resultados.length === 0 ? (
                <p className="px-4 py-3 text-sm text-slate-500">Sin resultados</p>
              ) : (
                resultados.map((proveedor) => (
                  <button
                    key={proveedor.id}
                    type="button"
                    onClick={() => seleccionar(proveedor)}
                    className="grid w-full grid-cols-[1fr_auto] gap-4 border-b border-slate-100 px-4 py-2 text-left last:border-0 hover:bg-blue-50"
                  >
                    <span className="truncate text-sm font-medium text-slate-800">
                      {proveedor.razon_social}
                    </span>
                    <span className="text-xs text-slate-500">{proveedor.cuit || "—"}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        {buscando && <p className="text-xs text-slate-500">Buscando proveedores...</p>}
        {sincronizando && <p className="text-xs text-slate-500">Actualizando proveedores...</p>}
        {error && <p className="text-xs font-medium text-red-600">{error}</p>}
        {proveedorId && proveedorSeleccionado && (
          <p className="text-xs text-slate-600">
            Seleccionado: <span className="font-medium">{proveedorSeleccionado.razon_social}</span>
          </p>
        )}
        <ErrMsg campo="proveedorId" />
      </SESField>

      <SESField label="CUIT" className="col-span-12 md:col-span-3">
        <div className="min-h-[38px] rounded border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
          {proveedorSeleccionado?.cuit || "—"}
        </div>
      </SESField>

      <SESField label="Condición IVA" className="col-span-12 md:col-span-3">
        <div className="min-h-[38px] rounded border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
          {condicionIva || "—"}
        </div>
      </SESField>
    </>
  );
}
