import { useContext, useMemo, useState, useEffect, useRef } from "react";
import { NumericFormat } from "react-number-format";
import { FileText, Upload } from "lucide-react";

import AuthContext from "../../context/AuthContext.jsx";
import SESWorkspace from "../ui/layout/SESWorkspace";
import SESSection from "../ui/layout/SESSection";
import SESActionBar from "../ui/layout/SESActionBar";
import SESButton from "../ui/actions/SESButton";
import SESFormRow from "../ui/forms/SESFormRow";
import SESComprobanteSection from "./SESComprobanteSection.jsx";
import SESFooterActions from "./SESFooterActions.jsx";
import SESItemsSection from "./SESItemsSection.jsx";
import SESProveedorSection from "./SESProveedorSection.jsx";
import SESResumenSection from "./SESResumenSection.jsx";
import SESConfirmDialog from "../ui/feedback/SESConfirmDialog.jsx";
import useSESToast from "../ui/feedback/useSESToast";
import apiClient from "../../services/apiClient.js";
import { prepararPeriodoFiscal } from "../../utils/periodoFiscal.js";
import { prepararDatosInicialesNuevoComprobante } from "./nuevoComprobantePrecarga.js";
import SESContingenciaIngreso from "./SESContingenciaIngreso.jsx";
import {
  campoPendiente,
  catalogoTributarioContingencia,
  completarCampoContingencia,
  crearTributoContingencia,
  esIngresoContingencia,
  seleccionarRolContingencia,
  seleccionarTributoContingencia,
  tributosIngresoContingencia,
  validarIngresoContingencia,
} from "./nuevoComprobanteContingencia.js";
import { evaluarActualizacionCosto } from "../../utils/actualizacionCostoComprobante.js";
import { obtenerTiposIva } from "../../services/precargaDocumentoComprobanteService.js";
import {
  AJUSTE_PRECISION_NETO_CERO,
  actualizarCampoItem,
  ajustePrecisionNetoParaPayload,
} from "./nuevoComprobanteAjuste.js";
import {
  CLASIFICACION_DIFERENCIA_TOTAL,
  clasificarDiferenciaTotal,
} from "./nuevoComprobanteDiferenciaTotal.js";
import {
  COMPOSICION_IMPUESTO_INTERNO,
  actualizarTributoFiscalVisual,
  calcularDiferenciaVisual,
  calcularImporteIvaFiscalPropuesto,
  calcularIvaGravadoDesdeItemsVisual,
  calcularNetoSinIvaDeItemsVisual,
  mensajeSinIvaPredeterminado,
  resolverIvaPredeterminado,
  sinTipoIvaSeleccionado,
  calcularImportesLineaVisual,
  calcularIvaAgrupadoVisual,
  calcularResumenVisual,
  calcularTotalFiscalVisual,
  calcularTotalesIvaVisual,
  esEdicionFiscalDelOperador,
  impuestoInternoMixtoEsConsistente,
  registrarIntervencionIvaFiscal,
  registrarIntervencionTributoFiscal,
  sincronizarIvaFiscalVisual,
  sincronizarTributosFiscalesVisual,
} from "./nuevoComprobanteCalculosVisuales.js";
import {
  MENSAJE_RESULTADO_INCIERTO,
  RESULTADOS_REGISTRO,
  agregarDocumentoAlPayload,
  clasificarRegistro,
  completarRegistroExitoso,
  esConflictoCierreDocumento,
  mensajeErrorIntegracion,
} from "./nuevoComprobanteDocumento.js";
import {
  confirmarCargaDesdeDocumento,
  solicitarCargaDesdeDocumento,
} from "./nuevoComprobanteDesdeDocumento.js";

const CONFIG_CATEGORIAS = {
  Factura: {
    filtroTipo: (t) => t.descrip_abrev.startsWith("FacCmp_"),
    llevaItems: true,
    permiteSimplificado: true,
    esRemito: false,
    encabezado: {
      title: "Nueva factura",
      subtitle: "Recepción y registración de facturas de compra",
    },
    seccionDocumento: {
      title: "Comprobante",
      subtitle: "Tipo, proveedor, numeración, fechas y período fiscal",
    },
  },
  "Nota de Crédito": {
    filtroTipo: (t) => t.descrip_abrev.startsWith("NCCmp_"),
    llevaItems: true,
    permiteSimplificado: true,
    esRemito: false,
    encabezado: {
      title: "Nueva nota de crédito",
      subtitle: "Registración de notas de crédito de proveedores",
    },
    seccionDocumento: {
      title: "Comprobante",
      subtitle: "Tipo, proveedor, numeración, fechas y período fiscal",
    },
  },
  "Nota de Débito": {
    filtroTipo: (t) => t.descrip_abrev.startsWith("NDCmp_"),
    llevaItems: false,
    permiteSimplificado: false,
    esRemito: false,
    encabezado: {
      title: "Nueva nota de débito",
      subtitle: "Registración de notas de débito de proveedores",
    },
    seccionDocumento: {
      title: "Comprobante",
      subtitle: "Tipo, proveedor, numeración, fechas y período fiscal",
    },
  },
  Remito: {
    filtroTipo: (t) => t.descrip_abrev === "RtoCmp",
    llevaItems: true,
    permiteSimplificado: false,
    esRemito: true,
    encabezado: {
      title: "Nuevo remito",
      subtitle: "Recepción de mercadería y actualización de stock",
    },
    seccionDocumento: {
      title: "Datos del remito",
      subtitle: "Proveedor, numeración y fecha de emisión",
    },
  },
  "Nota de Débito Interna": {
    filtroTipo: (t) => t.descrip_abrev === "NDInt_Cmp",
    llevaItems: false,
    permiteSimplificado: false,
    esRemito: false,
    encabezado: {
      title: "Nueva nota de débito interna",
      subtitle: "Registración de ajustes internos de débito",
    },
    seccionDocumento: {
      title: "Comprobante",
      subtitle: "Tipo, proveedor, numeración, fechas y período fiscal",
    },
  },
  "Nota de Crédito Interna": {
    filtroTipo: (t) => t.descrip_abrev === "NCInt_Cmp",
    llevaItems: false,
    permiteSimplificado: false,
    esRemito: false,
    encabezado: {
      title: "Nueva nota de crédito interna",
      subtitle: "Registración de ajustes internos de crédito",
    },
    seccionDocumento: {
      title: "Comprobante",
      subtitle: "Tipo, proveedor, numeración, fechas y período fiscal",
    },
  },
};

const CONFIG_CATEGORIA_INICIAL = {
  llevaItems: false,
  permiteSimplificado: false,
  esRemito: false,
  encabezado: {
    title: "Nuevo comprobante",
    subtitle: "Recepción y registración de comprobantes de compra",
  },
  seccionDocumento: {
    title: "Comprobante",
    subtitle: "Tipo, proveedor, numeración, fechas y período fiscal",
  },
};

// ─── Formateo display ─────────────────────────────────────────────────────────
const fmt3 = (n) =>
  Number(n || 0).toLocaleString("es-AR", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  });
const fmt2 = (n) =>
  Number(n || 0).toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const formatearNumeroDocumento = (puntoVenta, numero) =>
  `${String(Number(puntoVenta) || 0).padStart(4, "0")}-${String(Number(numero) || 0).padStart(8, "0")}`;

// ─── Período fiscal ───────────────────────────────────────────────────────────
const generarOpcionesPeriodo = (periodoFiscal) => prepararPeriodoFiscal({
  periodoFiscal,
}).opciones;

const resolverPeriodoFiscal = (fechaEmision) => prepararPeriodoFiscal({
  fechaEmision,
}).seleccionado;

// ─── Conversión segura ────────────────────────────────────────────────────────
const toNum = (v) => {
  if (typeof v === "number") return isFinite(v) ? v : 0;
  if (!v && v !== 0) return 0;
  const n = parseFloat(String(v).replace(",", "."));
  return isFinite(n) ? n : 0;
};

const resolverCodigoArticulo = (item) => {
  const candidatos = [
    item.articulo_codigo,
    item.cod_ses,
    item.cod_proveedor,
    item.cod_barras,
  ];
  const codigo = candidatos.find((valor) => String(valor ?? "").trim());
  return codigo == null ? "" : String(codigo).trim();
};

// ─── Cálculo de línea ─────────────────────────────────────────────────────────
const calcularImportesLinea = calcularImportesLineaVisual;

// ─── IVA agrupado desde items ─────────────────────────────────────────────────
const calcularIvaAgrupado = calcularIvaAgrupadoVisual;
const NETOS_INICIALES = { noGravado: 0, exento: 0 };

// ─── Estado inicial pie ───────────────────────────────────────────────────────
const PIE_OTROS_INICIAL = { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0 };

// ─── UID único por fila ───────────────────────────────────────────────────────
let uidCounter = 0;
const nextUid = () => `row-${++uidCounter}-${Date.now()}`;

// ─── Componente NumericFormat para inputs de grilla/pie ──────────────────────
const NumInput = ({
  value, onValueChange, className, placeholder = "0,000", disabled = false,
}) => (
  <NumericFormat
    value={value}
    thousandSeparator="."
    decimalSeparator=","
    decimalScale={3}
    allowNegative={false}
    onValueChange={onValueChange}
    placeholder={placeholder}
    className={className}
    disabled={disabled}
  />
);

// =============================================================================
export default function NuevoComprobante({
  onCancelar,
  onRegistrado,
  onDesdeDocumento,
  datosIniciales = null,
  documentoId = null,
  // Sólo cambia el texto del botón de regreso, para quien lo envía a un destino distinto del habitual. Sin él rige el texto de siempre.
  cancelarLabel = null,
}) {
  const { showToast } = useSESToast();
  // Parametrización de la empresa (valores vigentes entregados al ingresar). Fuera de un AuthProvider (simulador de pruebas) no hay valores.
  const parametrosEmpresa = useContext(AuthContext)?.empresa?.parametros ?? null;
  const precargaIntentadaRef = useRef(false);

  // ── Tipo / cabecera ──────────────────────────────────────────────────────────
  const [tiposTodos, setTiposTodos] = useState([]);
  const [categoria, setCategoria] = useState("");
  const [tipoId, setTipoId] = useState("");
  const [proveedorSeleccionado, setProveedorSeleccionado] = useState(null);
  const [proveedorId, setProveedorId] = useState("");
  const [puntoVenta, setPuntoVenta] = useState("");
  const [nroComprobante, setNroComprobante] = useState("");
  const [fecha, setFecha] = useState("");
  const [fechaVto, setFechaVto] = useState("");
  const [periodoFiscal, setPeriodoFiscal] = useState("");

  // ── Tipos de IVA ─────────────────────────────────────────────────────────────
  const [tiposIva, setTiposIva] = useState([]);
  const ivaPredeterminado = useMemo(() => resolverIvaPredeterminado(tiposIva, parametrosEmpresa), [tiposIva, parametrosEmpresa]);
  // Fila o concepto nuevo: con el IVA predeterminado de la empresa o, si no hay uno válido, SIN seleccionar (y se avisa al operador).
  const ivaDeFilaNueva = () => {
    if (ivaPredeterminado.tipo) return { iva_tipo_id: String(ivaPredeterminado.tipo.ivaTiposID), alicuota: toNum(ivaPredeterminado.tipo.alicuota) };
    showToast({ type: "warning", duration: 10000, message: mensajeSinIvaPredeterminado(ivaPredeterminado) });
    return { iva_tipo_id: "", alicuota: 0 };
  };

  // ── Modo ingreso ─────────────────────────────────────────────────────────────
  const [modoIngreso, setModoIngreso] = useState("detallado");

  // ── Ítems ────────────────────────────────────────────────────────────────────
  const [items, setItems] = useState([]);

  // ── Pie IVA filas ────────────────────────────────────────────────────────────
  const [ivaFilas, setIvaFilas] = useState([]);
  const ivaFiscalEditadoRef = useRef({ base: false, importe: false });
  const tributosFiscalesEditadosRef = useRef({ icl: false, idc: false, imp_interno: false });

  // ── Pie Otros Tributos (solo editables: iibb, munic, imp_interno simplificado)
  const [pieOtros, setPieOtros] = useState({ ...PIE_OTROS_INICIAL });
  const [netosFiscales, setNetosFiscales] = useState({ ...NETOS_INICIALES });
  const [tributosAdicionales, setTributosAdicionales] = useState([]);
  const [referenciasEstructurales, setReferenciasEstructurales] = useState([]);

  // ── Total manual ─────────────────────────────────────────────────────────────
  const [totalManual, setTotalManual] = useState(0);

  // ── Pie nota interna / ND ────────────────────────────────────────────────────
  const [motivo, setMotivo] = useState("");
  const [importeTotal, setImporteTotal] = useState(0);

  // ── Stock ────────────────────────────────────────────────────────────────────
  const [actualizarStock, setActualizarStock] = useState(false);
  const [confirmacionSinStockAbierta, setConfirmacionSinStockAbierta] = useState(false);
  const [confirmacionDiferenciaAbierta, setConfirmacionDiferenciaAbierta] = useState(false);
  const [bloqueoDiferenciaAbierto, setBloqueoDiferenciaAbierto] = useState(false);
  // Comprobante registrado cuya integración no se confirmó: aviso que el operador debe aceptar.
  const [integracionPendiente, setIntegracionPendiente] = useState(null);
  const [sucursales, setSucursales] = useState([]);
  const [sucursalId, setSucursalId] = useState("");
  const [depositos, setDepositos] = useState([]);
  const [depositoId, setDepositoId] = useState("");
  const [cargandoDepositos, setCargandoDepositos] = useState(false);

  // ── Validación ───────────────────────────────────────────────────────────────
  const [errores, setErrores] = useState({});

  // ── Ingreso que completa una revisión en CONTINGENCIA ───────────────────────
  const esContingencia = esIngresoContingencia(datosIniciales);
  const metadataContingencia = datosIniciales?.metadataDocumental ?? null;
  const [pendientesRevisados, setPendientesRevisados] = useState(false);
  // Catálogo tributario de la empresa activa (viene con la precarga); el operador elige tributo y rol.
  const catalogoContingencia = catalogoTributarioContingencia(metadataContingencia);
  const secuenciaTributoContingenciaRef = useRef(0);
  const agregarTributoContingencia = () => {
    secuenciaTributoContingenciaRef.current += 1;
    setTributosAdicionales((actuales) => [
      ...actuales,
      crearTributoContingencia(String(secuenciaTributoContingenciaRef.current)),
    ]);
  };
  const cambiarTributoContingencia = (claveConcepto, campo, valor) => {
    setTributosAdicionales((actuales) => actuales.map((tributo) => {
      if (tributo.claveConcepto !== claveConcepto) return tributo;
      if (campo === "tributo") return seleccionarTributoContingencia(tributo, catalogoContingencia, valor);
      if (campo === "rol") return seleccionarRolContingencia(tributo, catalogoContingencia, valor);
      return { ...tributo, importe: valor };
    }));
  };
  const quitarTributoContingencia = (claveConcepto) => {
    setTributosAdicionales((actuales) => actuales.filter((tributo) => tributo.claveConcepto !== claveConcepto));
  };

  // ── UI ───────────────────────────────────────────────────────────────────────
  const [cargando, setCargando] = useState(false);
  const [confirmacionDesdeDocumentoAbierta, setConfirmacionDesdeDocumentoAbierta] = useState(false);

  // ── Columnas sticky ──────────────────────────────────────────────────────────
  // ── Derivados ────────────────────────────────────────────────────────────────
  const configCategoria =
    CONFIG_CATEGORIAS[categoria] ?? CONFIG_CATEGORIA_INICIAL;
  const tiposFiltrados = tiposTodos.filter(
    (t) => categoria && configCategoria.filtroTipo?.(t)
  );
  const tipoSeleccionado = tiposTodos.find((t) => t.id === Number(tipoId));
  const llevaItems = configCategoria.llevaItems;
  const esRemito = configCategoria.esRemito;
  const esNotaInterna = ["NDInt_Cmp", "NCInt_Cmp"].includes(
    tipoSeleccionado?.descrip_abrev
  );
  // Netos fiscales en el pie: sólo comprobantes fiscales A con pie. B, C, notas de débito, notas internas y remitos no cambian.
  const conNetosFiscales = llevaItems && !esRemito && !esNotaInterna
    && tipoSeleccionado?.cbte_fiscal === true && tipoSeleccionado?.letra === "A";
  const ivaAgrupadoDeItems = conNetosFiscales ? calcularIvaGravadoDesdeItemsVisual : calcularIvaAgrupado;
  const usaIngresoDetallado = modoIngreso === "detallado";
  const usaIngresoSimplificado = modoIngreso === "simplificado";
  const muestraFormularioSinItems = proveedorId && !llevaItems && categoria !== "";
  const muestraResumen =
    llevaItems &&
    ((esRemito && categoria) ||
      (proveedorId && (items.length > 0 || usaIngresoSimplificado)));
  const muestraTotalSinItems =
    proveedorId && !llevaItems && toNum(importeTotal) > 0;
  const encabezado = configCategoria.encabezado;
  const encabezadoSeccionDocumento = configCategoria.seccionDocumento;
  const tieneDatosIngresados =
    Boolean(proveedorId) ||
    String(puntoVenta).trim() !== "" ||
    String(nroComprobante).trim() !== "" ||
    fecha !== "" ||
    fechaVto !== "" ||
    periodoFiscal !== "" ||
    (tiposFiltrados.length > 1 && tipoId !== "") ||
    modoIngreso !== "detallado" ||
    items.length > 0 ||
    (modoIngreso === "simplificado" &&
      ivaFilas.some(
        (fila) =>
          toNum(fila.base_imponible) !== 0 || toNum(fila.importe_iva) !== 0
      )) ||
    Object.values(pieOtros).some((valor) => toNum(valor) !== 0) ||
    Object.values(netosFiscales).some((valor) => toNum(valor) !== 0) ||
    tributosAdicionales.some((tributo) => toNum(tributo.importe) !== 0) ||
    toNum(totalManual) !== 0 ||
    motivo.trim() !== "" ||
    toNum(importeTotal) !== 0 ||
    actualizarStock ||
    Boolean(sucursalId);

  const cargarDesdeDocumento = () => {
    solicitarCargaDesdeDocumento({
      tieneDatosIngresados,
      onDesdeDocumento,
      onRequiereConfirmacion: () => setConfirmacionDesdeDocumentoAbierta(true),
    });
  };

  const confirmarDescarteParaDocumento = () => {
    setConfirmacionDesdeDocumentoAbierta(false);
    confirmarCargaDesdeDocumento(onDesdeDocumento);
  };

  useEffect(() => {
    if (tiposFiltrados.length === 1) {
      const unicoTipoId = String(tiposFiltrados[0].id);
      if (tipoId !== unicoTipoId) setTipoId(unicoTipoId);
    }
  }, [tiposFiltrados, tipoId]);

  const hayCombustibles = items.some((item) => item.es_combustible === true);
  const mostrarICL = hayCombustibles;
  const mostrarIDC = hayCombustibles;
  const mostrarImpInt = items.length > 0;
  const hayItemsReales = items.some((i) => Number(i.hfsql_articulos_id) !== -99);
  const requiereConfirmacionSinStock =
    llevaItems && hayItemsReales && !actualizarStock;

  // ── Totales desde items ───────────────────────────────────────────────────────
  const resumenDetallado = calcularResumenVisual({
    items,
    percepcionIibb: pieOtros.iibb,
    percepcionMunicipal: pieOtros.munic,
    tributosAdicionales,
  });
  const subtotalNeto = resumenDetallado.subtotal;
  const ivaFilasCalculadas = ivaAgrupadoDeItems(items);
  const netoSinIvaDeItems = conNetosFiscales ? calcularNetoSinIvaDeItemsVisual(items) : 0;
  const netoNoGravado = conNetosFiscales ? toNum(netosFiscales.noGravado) : 0;
  const netoExento = conNetosFiscales ? toNum(netosFiscales.exento) : 0;
  const totalesIvaCalculados = calcularTotalesIvaVisual(ivaFilasCalculadas);
  const totalICL_det = items.reduce((s, i) => s + toNum(i.importe_icl), 0);
  const totalIDC_det = items.reduce((s, i) => s + toNum(i.importe_idc), 0);
  const totalImpInt_det = items.reduce(
    (s, i) => s + toNum(i.importe_imp_interno),
    0
  );
  const totalImpIntNoCombustible = items
    .filter((item) => item.es_combustible !== true)
    .reduce((total, item) => total + toNum(item.importe_imp_interno), 0);
  const composicionImpuestoInterno = usaIngresoSimplificado
    ? (toNum(pieOtros.icl) + toNum(pieOtros.idc) > 0
        ? COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE
        : COMPOSICION_IMPUESTO_INTERNO.NO_COMBUSTIBLE)
    : hayCombustibles && totalImpIntNoCombustible > 0
      ? COMPOSICION_IMPUESTO_INTERNO.MIXTO
      : hayCombustibles
        ? COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE
        : COMPOSICION_IMPUESTO_INTERNO.NO_COMBUSTIBLE;
  const impuestoInternoDerivado =
    composicionImpuestoInterno === COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE;

  // ── ICL/IDC/ImpInterno del pie: derivados en detallado, editables en simplificado
  const pieICL = toNum(pieOtros.icl);
  const pieIDC = toNum(pieOtros.idc);
  const pieImpInterno = toNum(pieOtros.imp_interno);

  // ── Totales del pie ───────────────────────────────────────────────────────────
  const totalesIvaDetallado = calcularTotalesIvaVisual(ivaFilas);
  const totalIvaFilas = usaIngresoDetallado
    ? totalesIvaDetallado.iva
    : ivaFilas.reduce((s, f) => s + toNum(f.importe_iva), 0);
  const totalBaseFilas = usaIngresoDetallado
    ? totalesIvaDetallado.base
    : ivaFilas.reduce((s, f) => s + toNum(f.base_imponible), 0);
  const totalCalculado = calcularTotalFiscalVisual({
    filasIva: ivaFilas,
    pieOtros,
    tributosAdicionales,
    exclusionesPorIdSes: !esContingencia,
    netosSinIva: [netoNoGravado, netoExento],
  });

  const diferencia = totalManual > 0
    ? calcularDiferenciaVisual(totalManual, totalCalculado)
    : null;
  const controlDiferenciaTotal = llevaItems && !esRemito && totalManual > 0
    ? clasificarDiferenciaTotal({
        totalDocumental: totalManual,
        totalCalculado,
      })
    : null;

  // ── Sincronizar ivaFilas con items (detallado) ────────────────────────────────
  useEffect(() => {
    if (!usaIngresoDetallado || !llevaItems) return;
    setIvaFilas((actuales) => sincronizarIvaFiscalVisual({
      filasFiscales: actuales,
      filasCalculadas: ivaAgrupadoDeItems(items),
      baseIntervenida: ivaFiscalEditadoRef.current.base,
      importeIntervenido: ivaFiscalEditadoRef.current.importe,
    }));
  }, [items, usaIngresoDetallado, llevaItems, ivaAgrupadoDeItems]);

  useEffect(() => {
    if (!usaIngresoDetallado || !llevaItems) return;
    setPieOtros((actual) => sincronizarTributosFiscalesVisual({
      pieFiscal: actual,
      calculados: {
        icl: totalICL_det,
        idc: totalIDC_det,
        imp_interno: totalImpInt_det,
      },
      intervenidos: tributosFiscalesEditadosRef.current,
      composicion: composicionImpuestoInterno,
      impuestoInternoNoCombustibleCalculado: totalImpIntNoCombustible,
    }));
  }, [
    items, usaIngresoDetallado, llevaItems, totalICL_det, totalIDC_det,
    totalImpInt_det, totalImpIntNoCombustible, composicionImpuestoInterno,
  ]);

  // ── Carga inicial ────────────────────────────────────────────────────────────
  useEffect(() => {
    apiClient("/comprobantes/tipos")
      .then((r) => r.json())
      .then((d) => setTiposTodos(d.data || []));
  }, []);

  useEffect(() => {
    obtenerTiposIva()
      .then(setTiposIva)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (
      datosIniciales == null
      || precargaIntentadaRef.current
      || tiposTodos.length === 0
      || tiposIva.length === 0
    ) return;

    precargaIntentadaRef.current = true;
    try {
      const precarga = prepararDatosInicialesNuevoComprobante({
        datosIniciales,
        categorias: CONFIG_CATEGORIAS,
        tiposTodos,
        tiposIva,
      });
        const aplicarPrecarga = () => {
        const ivaDocumental = precarga.pieFiscalOrigen?.iva === true;
        ivaFiscalEditadoRef.current = {
          base: ivaDocumental,
          importe: ivaDocumental,
        };
        tributosFiscalesEditadosRef.current = {
          icl: precarga.pieFiscalOrigen?.icl === true,
          idc: precarga.pieFiscalOrigen?.idc === true,
          imp_interno: precarga.pieFiscalOrigen?.imp_interno === true,
        };
        setCategoria(precarga.categoria);
        setTipoId(precarga.tipoId);
        setProveedorId(precarga.proveedorId);
        setProveedorSeleccionado(precarga.proveedorSeleccionado);
        setPuntoVenta(precarga.puntoVenta);
        setNroComprobante(precarga.nroComprobante);
        setFecha(precarga.fecha);
        setFechaVto(precarga.fechaVto);
        setPeriodoFiscal(precarga.periodoFiscal);
        setModoIngreso(precarga.modoIngreso);
        setItems(precarga.items.map((item) => ({
          ...item,
          ...calcularImportesLinea(item),
        })));
        setIvaFilas(precarga.ivaFilas);
        setPieOtros({ ...PIE_OTROS_INICIAL, ...precarga.pieOtros });
        setNetosFiscales({ ...NETOS_INICIALES, ...precarga.netosFiscales });
        setTributosAdicionales(precarga.tributosAdicionales);
        setReferenciasEstructurales(precarga.referenciasEstructurales);
        setTotalManual(precarga.totalManual);
        setMotivo(precarga.motivo);
        setActualizarStock(precarga.actualizarStock);
        setSucursalId(precarga.sucursalId);
        setDepositoId(precarga.depositoId);
        setErrores({});
      };
      queueMicrotask(aplicarPrecarga);
    } catch (error) {
      showToast({
        type: "error",
        message: error.message || "No se pudieron aplicar los datos iniciales",
      });
    }
  }, [datosIniciales, showToast, tiposIva, tiposTodos]);

  useEffect(() => {
    if ((!esRemito && !actualizarStock) || sucursales.length > 0) return;
    apiClient("/sucursales")
      .then((r) => r.json())
      .then((d) => setSucursales(d.data || []))
      .catch(() => {});
  }, [actualizarStock, esRemito, sucursales.length]);

  useEffect(() => {
    if (!sucursalId) {
      setDepositos([]);
      setDepositoId("");
      return;
    }
    setCargandoDepositos(true);
    apiClient(`/sucursales/depositos/${sucursalId}`)
      .then((r) => r.json())
      .then((d) => {
        const lista = d.data || [];
        setDepositos(lista);
        if (lista.length === 1) setDepositoId(String(lista[0].id));
        else setDepositoId("");
      })
      .catch(() => {})
      .finally(() => setCargandoDepositos(false));
  }, [sucursalId]);

  // ── Reset ────────────────────────────────────────────────────────────────────
  const resetForm = () => {
    ivaFiscalEditadoRef.current = { base: false, importe: false };
    tributosFiscalesEditadosRef.current = { icl: false, idc: false, imp_interno: false };
    setItems([]);
    setIvaFilas([]);
    setPieOtros({ ...PIE_OTROS_INICIAL });
    setNetosFiscales({ ...NETOS_INICIALES });
    setTributosAdicionales([]);
    setReferenciasEstructurales([]);
    setTotalManual(0);
    setFecha("");
    setFechaVto("");
    setPeriodoFiscal("");
    setErrores({});
  };

  const handleCategoriaChange = (e) => {
    const nuevaCategoria = e.target.value;
    setCategoria(nuevaCategoria);
    setTipoId("");
    setModoIngreso("detallado");
    resetForm();
  };

  // ── Toggle modo con advertencia ───────────────────────────────────────────────
  const handleCambiarModo = (modo) => {
    if (modo === modoIngreso) return;
    if (items.length > 0) {
      if (
        !window.confirm("Cambiar de modo borrará todos los ítems ingresados. ¿Confirmás?")
      )
        return;
    }
    setModoIngreso(modo);
    resetForm();
    if (modo === "simplificado" && tiposIva.length > 0) {
      const ivaNuevo = ivaDeFilaNueva();
      setIvaFilas([
        {
          _uid: nextUid(),
          iva_tipo_id: ivaNuevo.iva_tipo_id,
          alicuota: ivaNuevo.alicuota,
          base_imponible: 0,
          importe_iva: 0,
        },
      ]);
    }
  };

  // ── Actualizar ítem ───────────────────────────────────────────────────────────
  const updateItem = (idx, campo, valor, sourceInfo) => {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        // Un campo pendiente de contingencia sólo lo completa una edición del operador.
        if (campoPendiente(it, campo) && sourceInfo?.source === "prop") return it;
        const completado = completarCampoContingencia(it, campo, sourceInfo);
        if (completado !== it) it = completado;
        if (
          (campo === "icl_unit" || campo === "idc_unit") &&
          it.es_combustible !== true
        ) {
          const protegido = { ...it, icl_unit: 0, idc_unit: 0 };
          return { ...protegido, ...calcularImportesLinea(protegido) };
        }
        const updated = actualizarCampoItem(it, campo, valor);
        if (
          [
            "cantidad", "precio_costo", "icl_unit", "idc_unit",
            "imp_interno_monto", "iva_tipo_id",
          ].includes(campo)
        ) {
          if (campo === "iva_tipo_id") {
            const tipo = tiposIva.find((t) => String(t.ivaTiposID) === String(valor));
            if (tipo) updated.alicuota_iva = toNum(tipo.alicuota);
          }
          return { ...updated, ...calcularImportesLinea(updated) };
        }
        return updated;
      })
    );
  };

  const handleActualizarCosto = (idx, checked) => {
    if (!checked) {
      setItems((prev) =>
        prev.map((item, itemIndex) =>
          itemIndex === idx ? { ...item, actualizar_costo: false } : item
        )
      );
      return;
    }

    const evaluacion = evaluarActualizacionCosto(items, idx);
    if (!evaluacion.elegible) {
      showToast({ type: "error", message: evaluacion.motivo });
      return;
    }

    const articuloId = Number(items[idx].hfsql_articulos_id);
    setItems((prev) =>
      prev.map((item, itemIndex) => {
        if (Number(item.hfsql_articulos_id) !== articuloId) return item;
        return { ...item, actualizar_costo: itemIndex === idx };
      })
    );
  };

  const recalcularItem = (idx) => {
    setItems((prev) =>
      prev.map((it, i) => (i !== idx ? it : { ...it, ...calcularImportesLinea(it) }))
    );
  };

  // ── Concepto manual ───────────────────────────────────────────────────────────
  const agregarConceptoManual = () => {
    const ivaNuevo = ivaDeFilaNueva();
    const base = {
      hfsql_articulos_id: -99,
      descripcion: "",
      cod_barras: null,
      cantidad: 1,
      precio_costo_original: 0,
      precio_costo: 0,
      ajuste_precision_neto: AJUSTE_PRECISION_NETO_CERO,
      actualizar_costo: false,
      iva_tipo_id: ivaNuevo.iva_tipo_id,
      alicuota_iva: ivaNuevo.alicuota,
      es_combustible: false,
      imp_interno_monto: 0,
      icl_unit: 0,
      idc_unit: 0,
    };
    setItems((prev) => [
      ...prev,
      { ...base, _uid: nextUid(), ...calcularImportesLinea(base) },
    ]);
  };

  // ── IVA filas simplificado ────────────────────────────────────────────────────
  const addIvaFila = () => {
    ivaFiscalEditadoRef.current = { base: true, importe: true };
    const ivaNuevo = ivaDeFilaNueva();
    setIvaFilas((prev) => [
      ...prev,
      {
        _uid: nextUid(),
        iva_tipo_id: ivaNuevo.iva_tipo_id,
        alicuota: ivaNuevo.alicuota,
        base_imponible: 0,
        importe_iva: 0,
      },
    ]);
  };

  const updateIvaFila = (idx, campo, valor, sourceInfo = { source: "event" }) => {
    if (!esEdicionFiscalDelOperador(sourceInfo)) return;
    ivaFiscalEditadoRef.current = registrarIntervencionIvaFiscal(
      ivaFiscalEditadoRef.current,
      campo,
      sourceInfo,
    );
    setIvaFilas((prev) =>
      prev.map((f, i) => {
        if (i !== idx) return f;
        let updated = { ...f, [campo]: valor };
        if (campo === "importe_iva") {
          updated._importeEditado = true;
        }
        if (campo === "iva_tipo_id") {
          const tipo = tiposIva.find((t) => String(t.ivaTiposID) === String(valor));
          if (tipo) updated.alicuota = toNum(tipo.alicuota);
          if (!ivaFiscalEditadoRef.current.importe) {
            updated.importe_iva = calcularImporteIvaFiscalPropuesto(
              updated.base_imponible,
              updated.alicuota,
            );
          }
        }
        if (campo === "base_imponible" && !ivaFiscalEditadoRef.current.importe) {
          updated.importe_iva = calcularImporteIvaFiscalPropuesto(
            valor,
            updated.alicuota,
          );
        }
        return updated;
      })
    );
  };

  const removeIvaFila = (idx) => {
    ivaFiscalEditadoRef.current = { base: true, importe: true };
    if (ivaFilas.length <= 1) return;
    setIvaFilas((prev) => prev.filter((_, i) => i !== idx));
  };

  // ── Validación ────────────────────────────────────────────────────────────────
  const validarCamposComunes = (errs) => {
    if (!tipoId) errs.tipoId = "Seleccioná el tipo de comprobante";
    if (!proveedorId) errs.proveedorId = "Seleccioná el proveedor";

    // ── Validaciones de fecha ──────────────────────────────────────────────
    if (!fecha) {
      errs.fecha = "Ingresá la fecha de emisión";
    } else {
      const hoy = new Date();
      hoy.setHours(0, 0, 0, 0);
      const fEmision = new Date(fecha + "T00:00:00");
      if (isNaN(fEmision.getTime())) {
        errs.fecha = "Fecha de emisión inválida";
      } else if (fEmision > hoy) {
        errs.fecha = "La fecha de emisión no puede ser futura";
      }
    }

  };

  const actualizarPieFiscal = (campo, valor, sourceInfo) => {
    if (!esEdicionFiscalDelOperador(sourceInfo)) return;
    if (campo === "imp_interno" && impuestoInternoDerivado) return;
    if (Object.hasOwn(tributosFiscalesEditadosRef.current, campo)) {
      tributosFiscalesEditadosRef.current = registrarIntervencionTributoFiscal(
        tributosFiscalesEditadosRef.current,
        campo,
        sourceInfo,
      );
    }
    const pieActualizado = actualizarTributoFiscalVisual({
      pieFiscal: pieOtros,
      campo,
      valor,
      composicion: composicionImpuestoInterno,
    });
    setPieOtros(pieActualizado);
    const impInternoFiscal =
      composicionImpuestoInterno === COMPOSICION_IMPUESTO_INTERNO.MIXTO
      && !impuestoInternoMixtoEsConsistente(pieActualizado)
        ? "El Impuesto Interno no puede ser menor que ICL más IDC."
        : undefined;
    setErrores((actuales) => ({ ...actuales, impInternoFiscal }));
  };

  const validarFactura = (errs) => {
    if (categoria === "Factura") {
      if (!fechaVto) {
        errs.fechaVto = "Ingresá la fecha de vencimiento";
      } else {
        const fVto = new Date(fechaVto + "T00:00:00");
        const fEmision = new Date(fecha + "T00:00:00");
        if (isNaN(fVto.getTime())) {
          errs.fechaVto = "Fecha de vencimiento inválida";
        } else if (fecha && !isNaN(fEmision.getTime()) && fVto < fEmision) {
          errs.fechaVto = "La fecha de vencimiento no puede ser menor a la de emisión";
        }
      }
    }
  };

  const validarDatosFiscales = (errs) => {
    if (tipoSeleccionado?.cbte_fiscal) {
      if (!periodoFiscal) errs.periodoFiscal = "Seleccioná el período fiscal";
      if (!puntoVenta) errs.puntoVenta = "Ingresá el punto de venta";
      if (!nroComprobante) errs.nroComprobante = "Ingresá el número de comprobante";
    }
  };

  const validarDocumentoConItems = (errs) => {
    if (llevaItems) {
      if (modoIngreso === "detallado") {
        if (items.length === 0) {
          errs.items = "Agregá al menos un ítem";
        } else {
          // ── Descripción obligatoria en conceptos manuales ────────────────
          const sinDescripcion = items.some(
            (i) => Number(i.hfsql_articulos_id) === -99 && !i.descripcion?.trim()
          );
          if (sinDescripcion) errs.items = "Hay conceptos manuales sin descripción";
          else if (subtotalNeto <= 0) errs.items = "El subtotal debe ser mayor a cero";
        }
      } else {
        if (totalBaseFilas + netoNoGravado + netoExento <= 0) errs.ivaFilas = "Ingresá la base imponible del IVA";
      }
      if (totalBaseFilas + netoNoGravado + netoExento <= 0) errs.ivaFilas = "Ingresá el neto fiscal del comprobante";
      if (!Number.isFinite(totalManual) || totalManual <= 0) {
        errs.totalManual = "Ingresá el Total impreso.";
      }
    }
  };

  const validarDocumentoSinItems = (errs) => {
    if (!llevaItems) {
      if (esNotaInterna && !motivo.trim()) errs.motivo = "Ingresá el motivo";
      if (toNum(importeTotal) <= 0) errs.importeTotal = "Ingresá el importe total";
    }
  };

  const validarImpuestosItems = (errs) => {
    if (!llevaItems || modoIngreso !== "detallado") return;

    for (const item of items) {
      const esArticulo = Number(item.hfsql_articulos_id) !== -99;
      if (esArticulo && typeof item.es_combustible !== "boolean") {
        if (!errs.items) errs.items = "No se pudo determinar si un artículo es combustible.";
        return;
      }

      const iclUnit = toNum(item.icl_unit);
      const idcUnit = toNum(item.idc_unit);
      const impInternoUnit = toNum(item.imp_interno_monto);
      if (iclUnit < 0 || idcUnit < 0 || impInternoUnit < 0) {
        if (!errs.items) errs.items = "ICL, IDC e Impuesto Interno no pueden ser negativos.";
        return;
      }
      if (item.es_combustible !== true && (iclUnit !== 0 || idcUnit !== 0)) {
        if (!errs.items) errs.items = "Un artículo no combustible no puede informar ICL ni IDC.";
        return;
      }

      const calculados = calcularImportesLinea(item);
      const campos = ["importe_icl", "importe_idc", "importe_imp_interno"];
      if (campos.some((campo) => Math.abs(toNum(item[campo]) - calculados[campo]) > 0.001)) {
        if (!errs.items) errs.items = "Los impuestos calculados de un artículo son inconsistentes.";
        return;
      }
    }
  };

  // Una fila o concepto que requiere IVA no se registra sin tipo de IVA seleccionado (no se completa en silencio con ninguna alícuota).
  const validarTipoIvaSeleccionado = (errs) => {
    if (!llevaItems) return;
    if (modoIngreso === "detallado") {
      if (items.some((i) => Number(i.hfsql_articulos_id) === -99 && sinTipoIvaSeleccionado(i))) {
        errs.items = "Hay conceptos manuales sin tipo de IVA seleccionado.";
      }
    } else if (ivaFilas.some((f) => (toNum(f.importe_iva) > 0 || (conNetosFiscales && toNum(f.base_imponible) > 0)) && sinTipoIvaSeleccionado(f))) {
      errs.ivaFilas = "Seleccioná el tipo de IVA de cada fila con importe.";
    }
  };

  const validarImpuestosFiscales = (errs) => {
    if (composicionImpuestoInterno === COMPOSICION_IMPUESTO_INTERNO.MIXTO
      && !impuestoInternoMixtoEsConsistente(pieOtros)) {
      errs.impInternoFiscal = "El Impuesto Interno no puede ser menor que ICL más IDC.";
    }
  };

  const validarStockOpcional = (errs) => {
    if (actualizarStock && hayItemsReales) {
      if (!sucursalId) errs.sucursalId = "Seleccioná la sucursal";
      if (!depositoId) errs.depositoId = "Seleccioná el depósito";
    }
  };

  const validarActualizacionCosto = (errs) => {
    const indicesPorArticulo = new Map();

    items.forEach((item, index) => {
      const articuloId = Number(item.hfsql_articulos_id);
      if (articuloId === -99) return;
      if (!indicesPorArticulo.has(articuloId)) indicesPorArticulo.set(articuloId, []);
      indicesPorArticulo.get(articuloId).push(index);
    });

    for (const indices of indicesPorArticulo.values()) {
      const indicesMarcados = indices.filter(
        (index) => items[index].actualizar_costo === true
      );

      if (indicesMarcados.length > 1) {
        if (!errs.items) {
          errs.items =
            "Un artículo tiene más de una línea marcada para actualizar el precio costo.";
        }
        return;
      }

      if (indicesMarcados.length === 1) {
        const evaluacion = evaluarActualizacionCosto(items, indicesMarcados[0]);
        if (!evaluacion.elegible) {
          if (!errs.items) errs.items = evaluacion.motivo;
          return;
        }
      }
    }
  };

  // ── Validación duplicados ───────────────────────────────────────────────
  const validarDuplicado = async (errs) => {
    if (
      tipoSeleccionado?.cbte_fiscal &&
      tipoId &&
      proveedorId &&
      puntoVenta &&
      nroComprobante &&
      !errs.puntoVenta &&
      !errs.nroComprobante
    ) {
      try {
        const r = await apiClient(
          `/comprobantes/verificar-duplicado?proveedor_id=${proveedorId}&punto_venta=${Number(puntoVenta)}&numero_comprobante=${Number(nroComprobante)}&comprobante_tipo_id=${tipoId}`
        );
        const d = await r.json();
        if (d.duplicado) {
          const pv = String(puntoVenta).padStart(5, "0");
          const nro = String(nroComprobante).padStart(8, "0");
          errs.nroComprobante = `Ya existe ${tipoSeleccionado.descrip_abrev} ${pv}-${nro} para este proveedor (#${d.comprobante_id})`;
        }
      } catch {
        /* si falla la verificación, dejamos pasar y Node captura el P2002 */
      }
    }
  };

  const validarRemito = (errs) => {
    if (!Number.isInteger(Number(proveedorId)) || Number(proveedorId) <= 0) {
      errs.proveedorId = "Seleccioná un proveedor válido";
    }
    if (!Number.isInteger(Number(puntoVenta)) || Number(puntoVenta) <= 0) {
      errs.puntoVenta = "Ingresá un punto de venta válido";
    }
    if (!Number.isInteger(Number(nroComprobante)) || Number(nroComprobante) <= 0) {
      errs.nroComprobante = "Ingresá un número de remito válido";
    }
    if (!Number.isInteger(Number(sucursalId)) || Number(sucursalId) <= 0) {
      errs.sucursalId = "Seleccioná la sucursal";
    }
    if (!Number.isInteger(Number(depositoId)) || Number(depositoId) <= 0) {
      errs.depositoId = "Seleccioná el depósito";
    }
    if (items.length === 0) {
      errs.items = "Agregá al menos un artículo";
    } else {
      const itemInvalido = items.find(
        (item) =>
          !Number.isInteger(Number(item.hfsql_articulos_id)) ||
          Number(item.hfsql_articulos_id) <= 0 ||
          !(toNum(item.cantidad) > 0) ||
          !resolverCodigoArticulo(item) ||
          !String(item.descripcion || "").trim()
      );
      if (itemInvalido) {
        errs.items =
          "Todos los artículos deben tener código, descripción y cantidad mayor a cero";
      }
    }
  };

  const validar = async () => {
    const errs = {};

    validarCamposComunes(errs);

    if (esRemito) {
      validarRemito(errs);

      setErrores(errs);
      return Object.keys(errs).length === 0;
    }

    validarFactura(errs);

    validarDatosFiscales(errs);

    await validarDuplicado(errs);

    validarDocumentoConItems(errs);

    validarDocumentoSinItems(errs);

    validarImpuestosItems(errs);

    validarTipoIvaSeleccionado(errs);

    validarImpuestosFiscales(errs);

    validarActualizacionCosto(errs);

    if (esContingencia) {
      const pendiente = validarIngresoContingencia({
        items, metadata: metadataContingencia, pendientesRevisados, tributosAdicionales, pieOtros,
      });
      if (pendiente) errs.contingencia = pendiente;
    }

    validarStockOpcional(errs);

    setErrores(errs);
    return Object.keys(errs).length === 0;
  };

  // ── REGISTRAR ─────────────────────────────────────────────────────────────────
  const registrarComprobante = async ({ aceptaDiferenciaCalculo = false } = {}) => {
    setCargando(true);
    try {
      if (esRemito) {
        const bodyRemito = {
          proveedor_id: Number(proveedorId),
          punto_venta: Number(puntoVenta),
          numero_remito: Number(nroComprobante),
          fecha,
          deposito_id: Number(depositoId),
          sucursal_id: Number(sucursalId),
          observaciones: motivo || null,
          usuario_id: 1,
          usuario_nombre: "Operador",
          actualizar_stock: true,
          items: items.map((item) => ({
            hfsql_articulos_id: Number(item.hfsql_articulos_id),
            articulo_codigo: resolverCodigoArticulo(item),
            articulo_descrip: String(item.descripcion).trim(),
            cantidad: toNum(item.cantidad),
            precio_costo:
              item.precio_costo == null || item.precio_costo === ""
                ? null
                : toNum(item.precio_costo),
          })),
        };

        const res = await apiClient("/remitos/registrar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bodyRemito),
        });
        const textoRespuesta = await res.text();
        let data;
        try {
          data = textoRespuesta ? JSON.parse(textoRespuesta) : null;
        } catch {
          alert(
            `El servidor respondió HTTP ${res.status} con un cuerpo no válido para registrar el remito`
          );
          return;
        }

        if (!res.ok || !data?.ok || !data?.data?.id) {
          const mensaje =
            data?.detalle || data?.error || `No se pudo registrar el remito (HTTP ${res.status})`;
          const operacionId = data?.operacionID || data?.data?.operacionID;
          alert(operacionId ? `${mensaje}\nOperación: ${operacionId}` : mensaje);
          return;
        }

        const operacionId = data.data.operacionID || data.operacionID;
        const numeroDefinitivo = formatearNumeroDocumento(
          data.data.punto_venta,
          data.data.numero_remito
        );
        showToast({
          type: "success",
          duration: 8000,
          message: (
            <span className="block">
              <span className="block">Remito registrado correctamente.</span>
              <span className="mt-1 block">Número: {numeroDefinitivo}</span>
              {operacionId && (
                <span className="mt-1 block">Operación: {operacionId}</span>
              )}
            </span>
          ),
        });
        completarRegistroExitoso({ resultado: data, onRegistrado, onCancelar });
        return;
      }

      let subtotal, total, percepcionesBody, tributosBody, itemsBody, ivaDetalleBody;
      const esDocumentoOcrV2 = datosIniciales?.metadataDocumental?.schemaVersion
        === "compras_documento_v2";

      const filaIvaARegistrar = (f) => toNum(f.importe_iva) > 0 || (conNetosFiscales && toNum(f.base_imponible) > 0);

      if (llevaItems && modoIngreso === "detallado") {
        subtotal = toNum(totalBaseFilas) + netoNoGravado + netoExento;
        total = totalManual;
        itemsBody = items.map((i) => ({
          hfsql_articulos_id: i.hfsql_articulos_id,
          articulo_codigo: i.cod_barras || null,
          articulo_descrip: i.descripcion,
          cantidad: toNum(i.cantidad),
          precio_costo: toNum(i.precio_costo),
          ajuste_precision_neto: ajustePrecisionNetoParaPayload(i),
          importe_linea: toNum(i.importe_linea),
          iva_tipo_id: i.iva_tipo_id || null,
          alicuota_iva: toNum(i.alicuota_iva),
          importe_iva: toNum(i.importe_iva),
          importe_icl: toNum(i.importe_icl),
          importe_idc: toNum(i.importe_idc),
          importe_imp_interno: toNum(i.importe_imp_interno),
          es_combustible: i.es_combustible === true,
          icl_unit: toNum(i.icl_unit),
          idc_unit: toNum(i.idc_unit),
          imp_interno_monto: toNum(i.imp_interno_monto),
          actualizar_costo: i.actualizar_costo,
          codigo_proveedor: i.codigoProveedor,
          actualizar_codigo_proveedor: i.actualizarCodigoProveedor === true,
        }));
        const percepcionesFormulario = [
          toNum(pieOtros.iibb) > 0
            ? { tributo_id: 5, importe: toNum(pieOtros.iibb) }
            : null,
          toNum(pieOtros.munic) > 0
            ? { tributo_id: 7, importe: toNum(pieOtros.munic) }
            : null,
          ...(!esDocumentoOcrV2 ? tributosAdicionales.map((tributo) => (
            toNum(tributo.importe) > 0
              ? { tributo_id: tributo.tributoSesId, importe: toNum(tributo.importe) }
              : null
          )) : []),
        ].filter(Boolean);
        percepcionesBody = esDocumentoOcrV2 ? null : percepcionesFormulario;
        tributosBody = esDocumentoOcrV2 && esContingencia
          ? tributosIngresoContingencia({ tributosAdicionales })
          : esDocumentoOcrV2 ? tributosAdicionales.map((tributo) => (
          toNum(tributo.importe) > 0
            ? {
                tributo_id: tributo.tributoSesId,
                tributos_roles_id: tributo.tributosRolesID,
                importe: toNum(tributo.importe),
              }
            : null
        )).filter(Boolean) : null;
        ivaDetalleBody = ivaFilas.filter(filaIvaARegistrar);
      } else if (llevaItems && modoIngreso === "simplificado") {
        subtotal = totalBaseFilas + netoNoGravado + netoExento;
        total = totalManual;
        itemsBody = [];
        const percepcionesFormulario = [
          toNum(pieOtros.iibb) > 0
            ? { tributo_id: 5, importe: toNum(pieOtros.iibb) }
            : null,
          toNum(pieOtros.munic) > 0
            ? { tributo_id: 7, importe: toNum(pieOtros.munic) }
            : null,
          ...(!esDocumentoOcrV2 ? tributosAdicionales.map((tributo) => (
            toNum(tributo.importe) > 0
              ? { tributo_id: tributo.tributoSesId, importe: toNum(tributo.importe) }
              : null
          )) : []),
        ].filter(Boolean);
        percepcionesBody = esDocumentoOcrV2 ? null : percepcionesFormulario;
        tributosBody = esDocumentoOcrV2 ? tributosAdicionales.map((tributo) => (
          toNum(tributo.importe) > 0
            ? {
                tributo_id: tributo.tributoSesId,
                tributos_roles_id: tributo.tributosRolesID,
                importe: toNum(tributo.importe),
              }
            : null
        )).filter(Boolean) : null;
        ivaDetalleBody = ivaFilas.filter(filaIvaARegistrar);
      } else {
        subtotal = toNum(importeTotal);
        total = toNum(importeTotal);
        itemsBody = [];
        percepcionesBody = esDocumentoOcrV2 ? null : [];
        tributosBody = esDocumentoOcrV2 ? [] : null;
        ivaDetalleBody = [];
      }

      const body = {
        ...(conNetosFiscales ? { netos_fiscales: { no_gravado: netoNoGravado, exento: netoExento } } : {}),
        comprobante_tipo_id: Number(tipoId),
        proveedor_id: Number(proveedorId),
        punto_venta: esNotaInterna ? null : Number(puntoVenta) || 0,
        numero_comprobante: esNotaInterna ? null : Number(nroComprobante) || 0,
        fecha,
        fecha_vto: fechaVto || null,
        periodo_fiscal: periodoFiscal || null,
        subtotal,
        total,
        observaciones: motivo || null,
        usuario_id: 1,
        usuario_nombre: "Operador",
        items: itemsBody,
        ...(tributosBody == null
          ? { percepciones: percepcionesBody }
          : { tributos: tributosBody }),
        iva_detalle_manual: ivaDetalleBody,
        pie_otros: {
          icl: pieICL,
          idc: pieIDC,
          imp_interno: pieImpInterno,
          iibb: toNum(pieOtros.iibb),
          munic: toNum(pieOtros.munic),
        },
        modo_ingreso: modoIngreso,
        actualizar_stock: actualizarStock && hayItemsReales,
        deposito_id: depositoId ? Number(depositoId) : null,
        remitos_ids: [],
        ...(aceptaDiferenciaCalculo ? { acepta_diferencia_calculo: true } : {}),
      };

      const bodyRegistro = agregarDocumentoAlPayload(body, documentoId);
      // Un fallo desde el envío en adelante no permite saber si el servidor llegó a registrar.
      let res = null;
      let data = null;
      try {
        res = await apiClient("/comprobantes/registrar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bodyRegistro),
        });
        data = await res.json();
      } catch {
        data = null;
      }
      const tipoResultado = clasificarRegistro({ status: res?.status, data });

      if (tipoResultado === RESULTADOS_REGISTRO.INCIERTO) {
        alert(MENSAJE_RESULTADO_INCIERTO);
        return;
      }
      if (tipoResultado === RESULTADOS_REGISTRO.ERROR_INTEGRACION) {
        alert(mensajeErrorIntegracion(data));
        return;
      }
      if (tipoResultado === RESULTADOS_REGISTRO.RECHAZADO) {
        alert(data.error || "Error al registrar el comprobante");
        if (esConflictoCierreDocumento(res.status, data.codigo, documentoId)) onCancelar();
        return;
      }

      const numeroDefinitivo = esNotaInterna
        ? data.numeroFormateado
        : formatearNumeroDocumento(
            data.comprobante.punto_venta ?? puntoVenta,
            data.comprobante.numero_comprobante ?? nroComprobante
          );
      const nombreDocumento = esNotaInterna
        ? categoria
        : `${categoria}${tipoSeleccionado?.letra ? ` ${tipoSeleccionado.letra}` : ""}`;
      if (tipoResultado === RESULTADOS_REGISTRO.PENDIENTE) {
        // Sin aviso de éxito: se sale recién cuando el operador acepta la advertencia.
        setIntegracionPendiente({
          data,
          nombreDocumento,
          numero: numeroDefinitivo,
          total: data.comprobante.total,
          operacionId: data.operacionID,
        });
        return;
      }
      showToast({
        type: "success",
        duration: 8000,
        message: (
          <span className="block">
            <span className="block">{nombreDocumento} registrada correctamente.</span>
            <span className="mt-1 block">Número: {numeroDefinitivo}</span>
            <span className="mt-1 block">Total: $ {fmt2(data.comprobante.total)}</span>
          </span>
        ),
      });
      completarRegistroExitoso({ resultado: data, onRegistrado, onCancelar });
    } catch (err) {
      alert("Error al registrar el comprobante: " + err.message);
    } finally {
      setCargando(false);
    }
  };

  const aceptarIntegracionPendiente = () => {
    completarRegistroExitoso({ resultado: integracionPendiente.data, onRegistrado, onCancelar });
  };

  const handleConfirmar = async () => {
    // Ya está registrado: no se vuelve a enviar mientras se muestra la advertencia.
    if (integracionPendiente) return;
    const esValido = await validar();
    if (!esValido) {
      showToast({
        type: "error",
        message: "Revisá los campos marcados antes de confirmar.",
      });
      return;
    }

    if (requiereConfirmacionSinStock) {
      setConfirmacionSinStockAbierta(true);
      return;
    }

    continuarConControlDiferencia();
  };

  const confirmarSinActualizarStock = () => {
    setConfirmacionSinStockAbierta(false);
    continuarConControlDiferencia();
  };

  const continuarConControlDiferencia = () => {
    if (controlDiferenciaTotal?.clasificacion
      === CLASIFICACION_DIFERENCIA_TOTAL.BLOQUEADA) {
      setBloqueoDiferenciaAbierto(true);
      return;
    }
    if (controlDiferenciaTotal?.clasificacion
      === CLASIFICACION_DIFERENCIA_TOTAL.REQUIERE_ACEPTACION) {
      setConfirmacionDiferenciaAbierta(true);
      return;
    }
    void registrarComprobante();
  };

  const confirmarDiferencia = () => {
    setConfirmacionDiferenciaAbierta(false);
    void registrarComprobante({ aceptaDiferenciaCalculo: true });
  };

  // ── helpers UI ───────────────────────────────────────────────────────────────
  const inputCls = (err) =>
    `w-full border rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 ${err ? "border-red-400 focus:ring-red-400" : "border-gray-300 focus:ring-blue-500"}`;

  const gridInputCls = (err) =>
    `w-full border rounded px-2 py-1 text-right text-sm focus:outline-none focus:ring-1 ${err ? "border-red-400 focus:ring-red-300" : "border-gray-300 focus:ring-blue-500"}`;

  const ErrMsg = ({ campo }) =>
    errores[campo] ? (
      <p className="text-red-500 text-xs mt-0.5">{errores[campo]}</p>
    ) : null;

  // =============================================================================
  // RENDER
  // =============================================================================
  return (
    <SESWorkspace
      title={encabezado.title}
      subtitle={encabezado.subtitle}
    >
      {typeof onDesdeDocumento === "function" && (
        <div className="flex flex-col gap-4 rounded-2xl border border-blue-200 bg-blue-50/70 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-semibold text-slate-800">¿Tenés el comprobante en PDF?</p>
            <p className="mt-1 text-sm text-slate-600">
              Importalo para precargar automáticamente los datos de la compra.
            </p>
          </div>
          <SESActionBar align="start" className="shrink-0 pt-0">
            <SESButton variant="secondary" onClick={cargarDesdeDocumento} disabled={cargando}>
              <Upload className="h-4 w-4" aria-hidden="true" />
              Importar PDF
            </SESButton>
          </SESActionBar>
        </div>
      )}

      <SESSection
        variant="premium"
        title={encabezadoSeccionDocumento.title}
        subtitle={encabezadoSeccionDocumento.subtitle}
        icon={FileText}
      >
        <SESComprobanteSection
          CATEGORIAS={CONFIG_CATEGORIAS}
          categoria={categoria}
          handleCategoriaChange={handleCategoriaChange}
          errores={errores}
          ErrMsg={ErrMsg}
          tiposFiltrados={tiposFiltrados}
          tipoId={tipoId}
          setTipoId={setTipoId}
          tipoSeleccionado={tipoSeleccionado}
          puntoVenta={puntoVenta}
          setPuntoVenta={setPuntoVenta}
          nroComprobante={nroComprobante}
          setNroComprobante={setNroComprobante}
          fecha={fecha}
          setFecha={setFecha}
          setErrores={setErrores}
          setPeriodoFiscal={setPeriodoFiscal}
          resolverPeriodoFiscal={resolverPeriodoFiscal}
          fechaVto={fechaVto}
          setFechaVto={setFechaVto}
          periodoFiscal={periodoFiscal}
          generarOpcionesPeriodo={generarOpcionesPeriodo}
          esRemito={esRemito}
        />

        {esNotaInterna && (
          <p className="text-sm text-gray-600">
            La numeración se asignará automáticamente al confirmar.
          </p>
        )}

        {(tipoId || tiposFiltrados.length === 1) && (
          <SESFormRow>
            <SESProveedorSection
              proveedorId={proveedorId}
              proveedorSeleccionado={proveedorSeleccionado}
              onSeleccionarProveedor={(proveedor) => {
                setProveedorId(String(proveedor.id));
                setProveedorSeleccionado(proveedor);
              }}
              errores={errores}
              ErrMsg={ErrMsg}
            />
          </SESFormRow>
        )}
      </SESSection>

      {/* ── ZONA 3 — Items ─────────────────────────────────────────────────── */}
      {proveedorId && llevaItems && esContingencia && (
        <SESContingenciaIngreso
          advertencia={metadataContingencia?.advertenciaContingencia}
          items={items}
          metadata={metadataContingencia}
          pendientesRevisados={pendientesRevisados}
          onPendientesRevisados={setPendientesRevisados}
          error={errores.contingencia}
        />
      )}
      {proveedorId && llevaItems && (
        <SESItemsSection
          proveedorId={proveedorId}
          modoIngreso={modoIngreso}
          handleCambiarModo={handleCambiarModo}
          tiposIva={tiposIva}
          toNum={toNum}
          setItems={setItems}
          nextUid={nextUid}
          calcularImportesLinea={calcularImportesLinea}
          setErrores={setErrores}
          agregarConceptoManual={agregarConceptoManual}
          ErrMsg={ErrMsg}
          items={items}
          mostrarICL={mostrarICL}
          mostrarIDC={mostrarIDC}
          mostrarImpInt={mostrarImpInt}
          updateItem={updateItem}
          handleActualizarCosto={handleActualizarCosto}
          NumInput={NumInput}
          gridInputCls={gridInputCls}
          fmt3={fmt3}
          esRemito={esRemito}
        />
      )}
      {/* ── ZONA 3B — Nota Interna / ND ────────────────────────────────────── */}
      {muestraFormularioSinItems && (
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-600 mb-1">Motivo</label>
            <textarea
              value={motivo}
              onChange={(e) => {
                setMotivo(e.target.value);
                setErrores((prev) => ({ ...prev, motivo: undefined }));
              }}
              rows={3}
              placeholder="Descripción del ajuste..."
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <ErrMsg campo="motivo" />
          </div>
          <div className="max-w-xs">
            <label className="block text-sm font-medium text-gray-600 mb-1">
              Importe total
            </label>
            <NumInput
              value={importeTotal}
              onValueChange={(v) => setImporteTotal(v.floatValue ?? 0)}
              className={inputCls(errores.importeTotal)}
            />
            <ErrMsg campo="importeTotal" />
          </div>
        </div>
      )}

      {/* ── ZONA 4 — Pie ───────────────────────────────────────────────────── */}
      {muestraResumen && (
          <SESResumenSection
            modoIngreso={modoIngreso}
            addIvaFila={addIvaFila}
            ivaFilas={ivaFilas}
            NumInput={NumInput}
            updateIvaFila={updateIvaFila}
            gridInputCls={gridInputCls}
            errores={errores}
            fmt3={fmt3}
            tiposIva={tiposIva}
            fmt2={fmt2}
            removeIvaFila={removeIvaFila}
            ErrMsg={ErrMsg}
            pieICL={pieICL}
            pieOtros={pieOtros}
            tributosAdicionales={tributosAdicionales}
            tributosContingencia={esContingencia ? {
              catalogo: catalogoContingencia,
              onAgregar: agregarTributoContingencia,
              onCambiar: cambiarTributoContingencia,
              onQuitar: quitarTributoContingencia,
            } : null}
            referenciasEstructurales={referenciasEstructurales}
            setPieOtros={setPieOtros}
            actualizarPieFiscal={actualizarPieFiscal}
            impuestoInternoDerivado={impuestoInternoDerivado}
            pieIDC={pieIDC}
            pieImpInterno={pieImpInterno}
            totalBaseFilas={totalBaseFilas}
            netosFiscales={conNetosFiscales ? {
              noGravado: netosFiscales.noGravado,
              exento: netosFiscales.exento,
              sinIvaDeItems: netoSinIvaDeItems,
              onCambiar: (campo, valor) => setNetosFiscales((actual) => ({ ...actual, [campo]: valor })),
            } : null}
            totalIvaFilas={totalIvaFilas}
            toNum={toNum}
            totalCalculado={totalCalculado}
            totalManual={totalManual}
            setTotalManual={setTotalManual}
            setErrores={setErrores}
            diferencia={diferencia}
            controlDiferenciaTotal={controlDiferenciaTotal}
            netoCalculado={totalesIvaCalculados.base}
            ivaCalculado={totalesIvaCalculados.iva}
            iclCalculado={totalICL_det}
            idcCalculado={totalIDC_det}
            impInternoCalculado={totalImpInt_det}
            hayItemsReales={hayItemsReales}
            actualizarStock={actualizarStock}
            setActualizarStock={setActualizarStock}
            setSucursalId={setSucursalId}
            setDepositoId={setDepositoId}
            sucursales={sucursales}
            sucursalId={sucursalId}
            depositos={depositos}
            depositoId={depositoId}
            cargandoDepositos={cargandoDepositos}
            esRemito={esRemito}
          />
        )}

      {/* Pie nota interna / ND */}
      {muestraTotalSinItems && (
        <div className="flex justify-between items-center border-t border-gray-200 pt-4">
          <div className="flex items-center">
            <span className="font-semibold text-gray-800 mr-4">Total:</span>
            <span className="font-bold text-gray-900 text-base">
              $ {fmt3(toNum(importeTotal))}
            </span>
          </div>
        </div>
      )}

      <SESFooterActions
        onCancelar={onCancelar}
        handleConfirmar={handleConfirmar}
        cargando={cargando || integracionPendiente != null}
        tieneDatosIngresados={tieneDatosIngresados}
        confirmarLabel={esRemito ? "Confirmar remito" : "Confirmar comprobante"}
        cancelarLabel={cancelarLabel ?? (datosIniciales?.metadataDocumental?.schemaVersion === "compras_documento_v2"
          ? "Volver a revisión"
          : "Cancelar")}
      />

      <SESConfirmDialog
        open={integracionPendiente != null}
        variant="danger"
        dismissible={false}
        title="Integración no confirmada"
        message={integracionPendiente && (
          <>
            El comprobante fue registrado en Compras, pero no se pudo confirmar su integración con SES Gestión Ventas.
            Los costos y el stock podrían no haberse actualizado.
            <br /><br />
            <span className="font-semibold text-red-700">
              No vuelvas a registrar este comprobante. Comunicate con el responsable del sistema.
            </span>
            <br /><br />
            {integracionPendiente.nombreDocumento} {integracionPendiente.numero}
            <br />
            Total: $ {fmt2(integracionPendiente.total)}
            {integracionPendiente.operacionId && (
              <>
                <br />
                Referencia de la operación: {integracionPendiente.operacionId}
              </>
            )}
          </>
        )}
        confirmLabel="Entendido"
        onConfirm={aceptarIntegracionPendiente}
      />

      <SESConfirmDialog
        open={confirmacionDesdeDocumentoAbierta}
        title="Importar PDF"
        message="Al continuar se descartarán los datos ingresados en este comprobante."
        confirmLabel="Continuar"
        cancelLabel="Cancelar"
        onConfirm={confirmarDescarteParaDocumento}
        onCancel={() => setConfirmacionDesdeDocumentoAbierta(false)}
      />

      <SESConfirmDialog
        open={bloqueoDiferenciaAbierto}
        variant="danger"
        title="No se puede registrar el comprobante"
        message={
          <>
            <span className="font-semibold text-red-700">
              La diferencia entre el Total SES y el Total Final Documental supera el límite permitido del 1%.
            </span>
            <br /><br />
            Total SES: $ {fmt3(totalCalculado)}
            <br />
            Total Final Documental: $ {fmt3(totalManual)}
            <br />
            <span className="font-semibold text-red-700">
              Diferencia: $ {fmt3(controlDiferenciaTotal?.diferenciaAbsoluta)}
            </span>
            <br />
            <span className="font-semibold text-red-700">
              Diferencia porcentual: {fmt3(controlDiferenciaTotal?.porcentaje)}%
            </span>
            <br /><br />
            Revisá la composición económica y fiscal antes de registrar.
          </>
        }
        confirmLabel="Entendido"
        dismissible={false}
        onConfirm={() => setBloqueoDiferenciaAbierto(false)}
      />

      <SESConfirmDialog
        open={confirmacionDiferenciaAbierta}
        title="Aceptar diferencia de total"
        message={
          <>
            Existe una diferencia entre el Total SES calculado y el Total Final Documental.
            <br /><br />
            Total SES: $ {fmt3(totalCalculado)}
            <br />
            Total Final Documental: $ {fmt3(totalManual)}
            <br />
            Diferencia: $ {fmt3(controlDiferenciaTotal?.diferenciaAbsoluta)}
            <br />
            Diferencia porcentual: {fmt3(controlDiferenciaTotal?.porcentaje)}%
            <br /><br />
            El comprobante se registrará utilizando el Total Final Documental sin modificar líneas ni tributos.
          </>
        }
        cancelLabel="Cancelar"
        confirmLabel="Aceptar y registrar"
        loading={cargando}
        onCancel={() => setConfirmacionDiferenciaAbierta(false)}
        onConfirm={confirmarDiferencia}
      />

      <SESConfirmDialog
        open={confirmacionSinStockAbierta}
        title="Confirmar sin actualizar stock"
        message={
          <>
            Actualizar stock se encuentra desmarcado.
            <br />
            <br />
            El comprobante se registrará correctamente,
            <br />
            pero NO modificará las existencias.
            <br />
            <br />
            ¿Desea continuar?
          </>
        }
        cancelLabel="Volver"
        confirmLabel="Confirmar sin actualizar stock"
        loading={cargando}
        onCancel={() => setConfirmacionSinStockAbierta(false)}
        onConfirm={confirmarSinActualizarStock}
      />
    </SESWorkspace>
  );
}
