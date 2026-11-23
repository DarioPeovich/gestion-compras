import { Package, Trash2 } from "lucide-react";

import SESSection from "../ui/layout/SESSection";
import SESToolbar from "../ui/layout/SESToolbar";
import SESToggleGroup from "../ui/forms/SESToggleGroup";
import SESButton from "../ui/actions/SESButton";
import SESIconButton from "../ui/actions/SESIconButton";
import SESCheckbox from "../ui/forms/SESCheckbox";
import BuscadorArticulos from "./BuscadorArticulos.jsx";
import { estadoInicialPackCompra } from "../../services/packCompraArticulo.js";

export default function SESItemsFactura({
  proveedorId, modoIngreso, handleCambiarModo, tiposIva, toNum, setItems,
  nextUid, calcularImportesLinea, setErrores, agregarConceptoManual, ErrMsg,
  items, mostrarICL, mostrarIDC, mostrarImpInt, updateItem, NumInput,
  gridInputCls, fmt3, handleActualizarCosto, handlePackCompra,
  handleModoPackCompra, mostrarPackCompra,
}) {
  const columnasItems = [
    "14ch", "14ch", "16ch", "12ch", "14ch",
    mostrarICL && "14ch", mostrarIDC && "14ch", mostrarImpInt && "14ch",
    "8ch", "16ch", "minmax(0, 1fr)", "1.5rem",
  ].filter(Boolean).join(" ");

  return (
    <SESSection
      variant="premium"
      title="Ítems"
      subtitle="Artículos, cantidades, costos e impuestos"
      icon={Package}
    >
      <>
        <SESToolbar>
          <SESToggleGroup
            value={modoIngreso}
            onChange={handleCambiarModo}
            options={[
              { value: "detallado", label: "Detallado" },
              { value: "simplificado", label: "Simplificado" },
            ]}
          />
        </SESToolbar>

        {modoIngreso === "detallado" && (
          <>
            <BuscadorArticulos
              proveedorId={proveedorId}
              onSeleccionar={(articulo) => {
                const esCombustible = articulo.es_combustible === true;
                const base = {
                  hfsql_articulos_id: articulo.articulos_id,
                  descripcion: articulo.descripcion,
                  cod_barras: articulo.cod_barras,
                  pack_cantidad: articulo.pack_cantidad,
                  pack_compra: articulo.pack_compra,
                  cod_proveedor:
                    articulo.cod_proveedor ?? articulo.codigo_proveedor ??
                    articulo.codigoProveedor ?? articulo.codProveedor ?? null,
                  cod_ses:
                    articulo.cod_ses ?? articulo.codigo_ses ?? articulo.codigoSES ??
                    articulo.codSES ?? articulo.articulos_id ?? null,
                  articulo_codigo:
                    articulo.cod_ses ?? articulo.codigo_ses ?? articulo.codigoSES ??
                    articulo.codSES ?? articulo.cod_proveedor ??
                    articulo.codigo_proveedor ?? articulo.codigoProveedor ??
                    articulo.codProveedor ?? articulo.cod_barras ?? null,
                  cantidad: 1,
                  precio_costo_original: articulo.precio_costo,
                  precio_costo:
                    articulo.precio_costo_proveedor || articulo.precio_costo || 0,
                  ajuste_precision_neto: "0.000000",
                  actualizar_costo: false,
                  codigoProveedor: null,
                  actualizarCodigoProveedor: false,
                  ...(mostrarPackCompra ? estadoInicialPackCompra(articulo) : {}),
                  iva_tipo_id: String(
                    articulo.IvaTiposID ?? articulo.iva_tipos_id ??
                    tiposIva.find(
                      (t) => toNum(t.alicuota) === toNum(articulo.alicuota_iva)
                    )?.ivaTiposID ?? ""
                  ),
                  alicuota_iva: toNum(articulo.alicuota_iva),
                  es_combustible: esCombustible,
                  imp_interno_monto: esCombustible
                    ? 0
                    : toNum(articulo.imp_interno_monto),
                  icl_unit: esCombustible ? toNum(articulo.imp_transf_comb) : 0,
                  idc_unit: esCombustible ? toNum(articulo.imp_dioxido_carbono) : 0,
                };
                setItems((prev) => {
                  const articuloId = Number(base.hfsql_articulos_id);
                  const yaTieneLineaMarcada = prev.some(
                    (item) =>
                      Number(item.hfsql_articulos_id) === articuloId &&
                      item.actualizar_costo === true
                  );
                  const nuevoItem = {
                    ...base,
                    actualizar_costo:
                      toNum(base.precio_costo) > 0 && !yaTieneLineaMarcada,
                  };
                  return [
                    ...prev,
                    {
                      ...nuevoItem,
                      _uid: nextUid(),
                      ...calcularImportesLinea(nuevoItem),
                    },
                  ];
                });
                setErrores((prev) => ({ ...prev, items: undefined }));
              }}
            />
            <SESToolbar className="pt-3 pb-2">
              <SESButton variant="secondary" size="sm" onClick={agregarConceptoManual}>
                Agregar concepto manual
              </SESButton>
            </SESToolbar>
            <ErrMsg campo="items" />

            {items.length > 0 && (
              <div className="mt-3 border border-gray-200 rounded">
                <div className="divide-y divide-gray-100">
                  {items.map((item, idx) => {
                    const esManual = Number(item.hfsql_articulos_id) === -99;
                    const esCombustible = item.es_combustible === true;
                    // Ingreso en contingencia: los campos que Review no confirmó llegan vacíos y se
                    // señalan hasta que el operador los complete; los importes no se muestran como cero.
                    const pendientes = Array.isArray(item._pendientesContingencia) ? item._pendientesContingencia : [];
                    const pendiente = (campo) => pendientes.includes(campo);
                    const clsCampo = (campo) => (pendiente(campo)
                      ? `${gridInputCls()} ring-2 ring-amber-400 bg-amber-50`
                      : gridInputCls());
                    const placeholderCampo = (campo) => (pendiente(campo) ? "Completar" : undefined);
                    const importeVisible = (valor) => (pendientes.length > 0 ? "—" : `$ ${fmt3(valor)}`);
                    const datosSecundarios = [
                      item.cod_barras ? `CB: ${item.cod_barras}` : null,
                      item.cod_proveedor ? `Cod. Prov: ${item.cod_proveedor}` : null,
                      item.cod_ses ? `Cod. SES: ${item.cod_ses}` : null,
                    ].filter(Boolean);
                    return (
                      <div
                        key={item._uid}
                        className={`px-2 py-3 hover:bg-gray-50 ${esManual ? "bg-amber-50" : "bg-white"}`}
                      >
                        <div className="mb-2">
                          {esManual ? (
                            <input
                              type="text"
                              value={item.descripcion}
                              onChange={(e) => updateItem(idx, "descripcion", e.target.value)}
                              placeholder="Descripción del concepto..."
                              className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-amber-400"
                            />
                          ) : (
                            <div>
                              <div className="font-medium text-gray-800 leading-snug truncate">
                                {item.descripcion}
                              </div>
                              {mostrarPackCompra && Object.hasOwn(item, "packCompra") && (
                                <div className="mt-1 flex items-center gap-2 text-xs text-gray-600">
                                  <span>Presentación de compra</span>
                                  <select
                                    aria-label="Presentación de compra"
                                    value={item.packCompraModo ?? ""}
                                    onChange={(e) => handleModoPackCompra(idx, e.target.value)}
                                    className={`border rounded px-1 py-0.5 text-xs ${item.packCompraModo ? "border-gray-300" : "border-amber-400 bg-amber-50 ring-1 ring-amber-400"}`}
                                  >
                                    {!item.packCompraModo && <option value="">Pendiente (0)</option>}
                                    <option value="UNIDADES">Unidades (1)</option>
                                    <option value="PACK">Pack</option>
                                  </select>
                                  {item.packCompraModo === "PACK" && (
                                    <>
                                      <NumInput
                                        value={item.packCompra ?? ""}
                                        placeholder="0"
                                        onValueChange={(v) => handlePackCompra(idx, v.floatValue ?? null)}
                                        className={`${gridInputCls()} w-20`}
                                      />
                                      <span>unidades por pack</span>
                                    </>
                                  )}
                                </div>
                              )}
                              {datosSecundarios.length > 0 && (
                                <div className="text-xs text-gray-500 leading-tight mt-0.5">
                                  {datosSecundarios.join(" | ")}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        <div
                          className="grid items-end gap-1 text-sm whitespace-nowrap"
                          style={{ gridTemplateColumns: columnasItems }}
                        >
                          <div>
                            <div className="mb-1 text-xs text-gray-500">Cant.</div>
                            <NumInput value={item.cantidad} placeholder={placeholderCampo("cantidad")} onValueChange={(v, info) => updateItem(idx, "cantidad", v.floatValue ?? 0, info)} className={clsCampo("cantidad")} />
                          </div>
                          <div>
                            <div className="mb-1 text-xs text-gray-500 text-right">Costo act.</div>
                            <div className="py-1 text-sm text-right text-gray-400">
                              {esManual ? "—" : `$ ${fmt3(item.precio_costo_original)}`}
                            </div>
                          </div>
                          <div>
                            <div className="mb-1 text-xs text-gray-500 text-right">Costo fact.</div>
                            <NumInput value={item.precio_costo} placeholder={placeholderCampo("precio_costo")} onValueChange={(v, info) => updateItem(idx, "precio_costo", v.floatValue ?? 0, info)} className={clsCampo("precio_costo")} />
                          </div>
                          <div>
                            <div className="mb-1 text-xs text-gray-500">IVA %</div>
                            <select
                              value={String(item.iva_tipo_id || "")}
                              onChange={(e) => updateItem(idx, "iva_tipo_id", e.target.value, { source: "event" })}
                              className={`w-full min-w-0 border border-gray-300 rounded px-1 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 ${pendiente("iva_tipo_id") ? "ring-2 ring-amber-400 bg-amber-50" : ""}`}
                            >
                              {pendiente("iva_tipo_id") && <option value="">Completar</option>}
                              {tiposIva.map((t) => <option key={t.ivaTiposID} value={String(t.ivaTiposID)}>{t.descripcion}</option>)}
                            </select>
                          </div>
                          <div>
                            <div className="mb-1 text-xs text-gray-500 text-right">IVA</div>
                            <div className="py-1 text-sm text-right text-gray-700">{importeVisible(item.importe_iva)}</div>
                          </div>
                          {mostrarICL && (
                            <div>
                              <div className="mb-1 text-xs text-gray-500 text-right">ICL (ITC)</div>
                              <NumInput
                                value={esCombustible ? item.icl_unit : 0}
                                disabled={!esCombustible}
                                placeholder={placeholderCampo("icl_unit")}
                                onValueChange={(v, info) => updateItem(idx, "icl_unit", v.floatValue ?? 0, info)}
                                className={clsCampo("icl_unit")}
                              />
                            </div>
                          )}
                          {mostrarIDC && (
                            <div>
                              <div className="mb-1 text-xs text-gray-500 text-right">IDC</div>
                              <NumInput
                                value={esCombustible ? item.idc_unit : 0}
                                disabled={!esCombustible}
                                placeholder={placeholderCampo("idc_unit")}
                                onValueChange={(v, info) => updateItem(idx, "idc_unit", v.floatValue ?? 0, info)}
                                className={clsCampo("idc_unit")}
                              />
                            </div>
                          )}
                          {mostrarImpInt && (
                            <div>
                              <div className="mb-1 text-xs text-gray-500 text-right">Imp.Int.</div>
                              {esCombustible ? (
                                <div className="py-1 text-sm text-right text-gray-700">
                                  $ {fmt3(toNum(item.icl_unit) + toNum(item.idc_unit))}
                                </div>
                              ) : (
                                <NumInput
                                  value={item.imp_interno_monto}
                                  placeholder={placeholderCampo("imp_interno_monto")}
                                  onValueChange={(v, info) =>
                                    updateItem(idx, "imp_interno_monto", v.floatValue ?? 0, info)
                                  }
                                  className={clsCampo("imp_interno_monto")}
                                />
                              )}
                            </div>
                          )}
                          <div>
                            <div className="mb-1 text-xs text-gray-500 text-center">Act.Precio</div>
                            <div className="py-1 text-center">
                              {esManual ? <span className="text-gray-300">—</span> :
                                <SESCheckbox checked={item.actualizar_costo} onChange={(e) => handleActualizarCosto(idx, e.target.checked)} />}
                            </div>
                          </div>
                          <div>
                            <div className="mb-1 text-xs text-gray-500 text-right">Importe</div>
                            <div className="py-1 text-sm text-right text-gray-700 font-medium">{importeVisible(item.importe_linea)}</div>
                          </div>
                          <div aria-hidden="true" />
                          <div className="w-6 justify-self-end text-center">
                            <div className="mb-1 text-transparent">.</div>
                            <SESIconButton
                              icon={Trash2} label="Eliminar ítem" variant="danger" size="sm"
                              onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                              className="h-6 w-6 rounded-md"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        {modoIngreso === "simplificado" && (
          <p className="text-xs text-gray-500 mt-1">
            Ingresá los totales del pie directamente desde la factura del proveedor.
          </p>
        )}
      </>
    </SESSection>
  );
}
