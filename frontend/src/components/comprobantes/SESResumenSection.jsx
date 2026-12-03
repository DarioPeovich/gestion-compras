import { Calculator, Trash2 } from "lucide-react";

import SESIconButton from "../ui/actions/SESIconButton";
import SESSection from "../ui/layout/SESSection";
import SESCheckbox from "../ui/forms/SESCheckbox";

export default function SESResumenSection({
  modoIngreso,
  addIvaFila,
  ivaFilas,
  NumInput,
  updateIvaFila,
  gridInputCls,
  errores,
  fmt3,
  tiposIva,
  removeIvaFila,
  ErrMsg,
  pieICL,
  pieOtros,
  tributosAdicionales,
  tributosContingencia = null,
  referenciasEstructurales,
  setPieOtros,
  actualizarPieFiscal,
  impuestoInternoDerivado,
  pieIDC,
  pieImpInterno,
  totalBaseFilas,
  netosFiscales = null,
  totalIvaFilas,
  toNum,
  totalCalculado,
  totalManual,
  setTotalManual,
  setErrores,
  diferencia,
  controlDiferenciaTotal,
  netoCalculado,
  ivaCalculado,
  iclCalculado,
  idcCalculado,
  impInternoCalculado,
  hayItemsReales,
  actualizarStock,
  setActualizarStock,
  setSucursalId,
  setDepositoId,
  sucursales,
  sucursalId,
  depositos,
  depositoId,
  cargandoDepositos,
  esRemito,
}) {
  if (esRemito) {
    return (
      <SESSection
        variant="premium"
        title="Recepción"
        subtitle="Sucursal, depósito y actualización obligatoria de stock"
        icon={Calculator}
        contentClassName="px-8 py-5"
      >
        <div className="grid grid-cols-1 gap-x-3 gap-y-2 md:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Sucursal
            </label>
            <select
              value={sucursalId}
              onChange={(e) => setSucursalId(e.target.value)}
              className={`w-full border rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 ${errores.sucursalId ? "border-red-400 focus:ring-red-300" : "border-gray-300 focus:ring-blue-500"}`}
            >
              <option value="">— Sucursal —</option>
              {sucursales.map((s) => (
                <option key={s.sucursalesID} value={s.sucursalesID}>
                  {s.nombreSucursal}
                </option>
              ))}
            </select>
            <ErrMsg campo="sucursalId" />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Depósito
            </label>
            <select
              value={depositoId}
              onChange={(e) => setDepositoId(e.target.value)}
              disabled={!sucursalId || cargandoDepositos}
              className={`w-full border rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 disabled:bg-gray-100 disabled:text-gray-400 ${errores.depositoId ? "border-red-400 focus:ring-red-300" : "border-gray-300 focus:ring-blue-500"}`}
            >
              <option value="">
                {cargandoDepositos ? "Cargando..." : "— Depósito —"}
              </option>
              {depositos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nombre}
                </option>
              ))}
            </select>
            <ErrMsg campo="depositoId" />
          </div>
        </div>

        <p className="mt-2 text-xs text-gray-500">
          La actualización de stock es obligatoria para registrar el remito.
        </p>
        <ErrMsg campo="items" />

      </SESSection>
    );
  }

  return (
    <SESSection
      variant="premium"
      title="Resumen"
      subtitle="Totales, IVA, tributos y verificación final"
      icon={Calculator}
    >
      <div>
        <div className="grid grid-cols-2 gap-8">
          <div className="space-y-5">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                  IVA
                </span>
                {modoIngreso === "simplificado" && (
                  <button
                    onClick={addIvaFila}
                    className="text-xs text-blue-600 hover:text-blue-800"
                  >
                    ＋ Agregar alícuota
                  </button>
                )}
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-gray-400">
                    <th className="text-left pb-1 font-medium">Base imponible</th>
                    <th className="text-right pb-1 font-medium w-36">Alíc.</th>
                    <th className="text-right pb-1 font-medium w-28">IVA</th>
                    {modoIngreso === "simplificado" && <th className="w-6"></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {ivaFilas.length === 0 && modoIngreso === "detallado" && (
                    <tr>
                      <td colSpan={3} className="text-xs text-gray-400 py-2">
                        Se completará al agregar ítems
                      </td>
                    </tr>
                  )}
                  {ivaFilas.map((f, idx) => (
                    <tr key={f._uid}>
                      <td className="py-1 pr-2">
                        <NumInput
                          value={f.base_imponible}
                          onValueChange={(v, sourceInfo) =>
                            updateIvaFila(idx, "base_imponible", v.floatValue ?? 0, sourceInfo)
                          }
                          className={gridInputCls(errores.ivaFilas)}
                        />
                      </td>
                      <td className="py-1 pr-2">
                        <select
                          value={f.iva_tipo_id || ""}
                          onChange={(e) => updateIvaFila(idx, "iva_tipo_id", e.target.value)}
                          className={`w-full border border-gray-300 rounded px-1 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 ${f.iva_tipo_id ? "" : "ring-2 ring-amber-400 bg-amber-50"}`}
                        >
                          {!f.iva_tipo_id && <option value="" disabled>Seleccionar IVA</option>}
                          {tiposIva.map((t) => (
                            <option key={t.ivaTiposID} value={t.ivaTiposID}>
                              {t.descripcion}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1 text-right">
                        <NumInput
                          value={f.importe_iva}
                          onValueChange={(v, sourceInfo) =>
                            updateIvaFila(idx, "importe_iva", v.floatValue ?? 0, sourceInfo)
                          }
                          className={gridInputCls()}
                        />
                      </td>
                      {modoIngreso === "simplificado" && (
                        <td className="py-1 pl-1">
                          <SESIconButton
                            icon={Trash2}
                            label="Eliminar alícuota de IVA"
                            variant="danger"
                            size="sm"
                            onClick={() => removeIvaFila(idx)}
                            className="h-6 w-6 rounded-md"
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              <ErrMsg campo="ivaFilas" />
            </div>

            <div>
              <span className="text-xs font-medium text-gray-500 uppercase tracking-wide block mb-2">
                Otros tributos
              </span>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-gray-50">
                  <tr>
                    <td className="py-1 pr-2 text-gray-500 w-40">ICL (ex-ITC)</td>
                    <td className="py-1">
                      <NumInput
                        value={pieOtros.icl}
                        onValueChange={(v, sourceInfo) => (
                          actualizarPieFiscal("icl", v.floatValue ?? 0, sourceInfo)
                        )}
                        className={gridInputCls()}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1 pr-2 text-gray-500">IDC</td>
                    <td className="py-1">
                      <NumInput
                        value={pieOtros.idc}
                        onValueChange={(v, sourceInfo) => (
                          actualizarPieFiscal("idc", v.floatValue ?? 0, sourceInfo)
                        )}
                        className={gridInputCls()}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1 pr-2 text-gray-500">Imp. Interno</td>
                    <td className="py-1">
                      <NumInput
                        value={pieOtros.imp_interno}
                        onValueChange={(v, sourceInfo) => (
                          actualizarPieFiscal("imp_interno", v.floatValue ?? 0, sourceInfo)
                        )}
                        className={gridInputCls(errores.impInternoFiscal)}
                        disabled={impuestoInternoDerivado}
                      />
                    </td>
                  </tr>
                  {tributosContingencia ? (
                    <tr>
                      <td colSpan={2} className="py-1 text-xs text-gray-500">
                        Las percepciones y demás tributos del pie se informan abajo eligiendo el tributo
                        y el rol del catálogo de esta empresa; los campos Perc. IIBB y Perc. Municipales
                        no se usan en este ingreso.
                      </td>
                    </tr>
                  ) : (<>
                  <tr>
                    <td className="py-1 pr-2 text-gray-500">Perc. IIBB</td>
                    <td className="py-1">
                      <NumInput
                        value={pieOtros.iibb}
                        onValueChange={(v) =>
                          setPieOtros((p) => ({ ...p, iibb: v.floatValue ?? 0 }))
                        }
                        className={gridInputCls()}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1 pr-2 text-gray-500">Perc. Municipales</td>
                    <td className="py-1">
                      <NumInput
                        value={pieOtros.munic}
                        onValueChange={(v) =>
                          setPieOtros((p) => ({ ...p, munic: v.floatValue ?? 0 }))
                        }
                        className={gridInputCls()}
                      />
                    </td>
                  </tr>
                  </>)}
                  {tributosContingencia && tributosAdicionales.map((tributo) => (
                    <tr key={tributo.claveConcepto}>
                      <td className="py-1 pr-2" colSpan={2}>
                        <div className="flex items-center gap-1">
                          <select
                            aria-label="Tributo"
                            value={tributo.tributoSesId ?? ""}
                            onChange={(e) => tributosContingencia.onCambiar(tributo.claveConcepto, "tributo", e.target.value)}
                            className={`min-w-0 flex-1 border rounded px-1 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 ${tributo.tributoSesId == null ? "border-amber-400 ring-1 ring-amber-300" : "border-gray-300"}`}
                          >
                            <option value="">— Tributo —</option>
                            {tributosContingencia.catalogo.tributos.map((opcion) => (
                              <option key={opcion.tributosSubTablaID} value={opcion.tributosSubTablaID}>
                                {opcion.tributoNombreAbrev
                                  ? `${opcion.tributoNombreAbrev} — ${opcion.tributoNombre}`
                                  : opcion.tributoNombre}
                              </option>
                            ))}
                          </select>
                          <select
                            aria-label="Rol del tributo"
                            value={tributo.tributosRolesID ?? ""}
                            onChange={(e) => tributosContingencia.onCambiar(tributo.claveConcepto, "rol", e.target.value)}
                            className={`w-28 border rounded px-1 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 ${tributo.tributosRolesID == null ? "border-amber-400 ring-1 ring-amber-300" : "border-gray-300"}`}
                          >
                            <option value="">— Rol —</option>
                            {tributosContingencia.catalogo.roles.map((rol) => (
                              <option key={rol.tributosRolesID} value={rol.tributosRolesID}>{rol.nombre}</option>
                            ))}
                          </select>
                          <div className="w-28">
                            <NumInput
                              value={tributo.importe ?? ""}
                              placeholder="Importe"
                              onValueChange={(v, sourceInfo) => {
                                if (sourceInfo?.source === "prop") return;
                                tributosContingencia.onCambiar(tributo.claveConcepto, "importe", v.floatValue ?? null);
                              }}
                              className={gridInputCls()}
                            />
                          </div>
                          <SESIconButton
                            icon={Trash2}
                            label="Quitar tributo"
                            variant="danger"
                            size="sm"
                            onClick={() => tributosContingencia.onQuitar(tributo.claveConcepto)}
                            className="h-6 w-6 rounded-md"
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                  {tributosContingencia && (
                    <tr>
                      <td colSpan={2} className="py-1">
                        <button
                          type="button"
                          onClick={tributosContingencia.onAgregar}
                          className="text-xs text-blue-600 hover:text-blue-800"
                        >
                          ＋ Agregar tributo
                        </button>
                      </td>
                    </tr>
                  )}
                  {!tributosContingencia && tributosAdicionales.map((tributo) => (
                    <tr key={tributo.claveConcepto}>
                      <td className="py-1 pr-2 text-gray-500">
                        {tributo.tributoNombreAbrev
                          ? `${tributo.tributoNombreAbrev} — ${tributo.tributoNombre}`
                          : tributo.tributoNombre}
                        <span className="block text-xs text-gray-400">Rol: {tributo.rolNombre}</span>
                      </td>
                      <td className="py-1 text-right text-gray-700 pr-2">
                        $ {fmt3(tributo.importe)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ErrMsg campo="impInternoFiscal" />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Neto gravado:</span>
              <span className="text-gray-800 font-medium">
                $ {fmt3(totalBaseFilas)}
              </span>
            </div>
            {modoIngreso === "detallado" && (
              <div className="text-right text-xs text-gray-400">Calculado: $ {fmt3(netoCalculado)}</div>
            )}
            {netosFiscales && (
              <>
                {[["noGravado", "Neto no gravado"], ["exento", "Neto exento"]].map(([campo, etiqueta]) => (
                  <div key={campo} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-gray-600">{etiqueta}:</span>
                    <div className="w-36">
                      <NumInput
                        value={netosFiscales[campo]}
                        onValueChange={(v, sourceInfo) => {
                          if (sourceInfo?.source === "prop") return;
                          netosFiscales.onCambiar(campo, v.floatValue ?? 0);
                        }}
                        className={gridInputCls()}
                      />
                    </div>
                  </div>
                ))}
                {toNum(netosFiscales.sinIvaDeItems) > 0 && (
                  <div className="text-right text-xs text-gray-400">Renglones sin IVA: $ {fmt3(netosFiscales.sinIvaDeItems)}</div>
                )}
              </>
            )}
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">IVA:</span>
              <span className="text-gray-700">$ {fmt3(totalIvaFilas)}</span>
            </div>
            {modoIngreso === "detallado" && (
              <div className="text-right text-xs text-gray-400">Calculado: $ {fmt3(ivaCalculado)}</div>
            )}
            {pieImpInterno > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Imp. Interno:</span>
                <span className="text-gray-700">$ {fmt3(pieImpInterno)}</span>
              </div>
            )}
            {modoIngreso === "detallado" && (
              <div className="text-right text-xs text-gray-400">Imp. Interno calculado: $ {fmt3(impInternoCalculado)}</div>
            )}
            {pieICL > 0 && (
              <div className="flex justify-between text-xs text-gray-400 pl-3">
                <span>↳ ICL</span>
                <span>$ {fmt3(pieICL)}</span>
              </div>
            )}
            {modoIngreso === "detallado" && (
              <div className="text-right text-xs text-gray-400">ICL calculado: $ {fmt3(iclCalculado)}</div>
            )}
            {pieIDC > 0 && (
              <div className="flex justify-between text-xs text-gray-400 pl-3">
                <span>↳ IDC</span>
                <span>$ {fmt3(pieIDC)}</span>
              </div>
            )}
            {modoIngreso === "detallado" && (
              <div className="text-right text-xs text-gray-400">IDC calculado: $ {fmt3(idcCalculado)}</div>
            )}
            {toNum(pieOtros.iibb) > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Perc. IIBB:</span>
                <span className="text-gray-700">$ {fmt3(pieOtros.iibb)}</span>
              </div>
            )}
            {toNum(pieOtros.munic) > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Perc. Municipales:</span>
                <span className="text-gray-700">$ {fmt3(pieOtros.munic)}</span>
              </div>
            )}
            {tributosAdicionales.filter((tributo) => toNum(tributo.importe) > 0)
              .map((tributo) => (
                <div key={tributo.claveConcepto} className="flex justify-between text-sm">
                  <span className="text-gray-500">
                    {tributo.tributoNombreAbrev
                      ? `${tributo.tributoNombreAbrev} — ${tributo.tributoNombre}`
                      : tributo.tributoNombre} · {tributo.rolNombre}:
                  </span>
                  <span className="text-gray-700">$ {fmt3(tributo.importe)}</span>
                </div>
              ))}

            <div className="border-t border-gray-200 pt-2 mt-2">
              {referenciasEstructurales.length > 0 && (
                <div className="mb-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <p className="font-medium text-slate-700">Referencia documental</p>
                  {referenciasEstructurales.map((referencia) => (
                    <div key={referencia.claveConcepto} className="mt-1 flex justify-between gap-3">
                      <span>{referencia.conceptoEstructural.replaceAll('_', ' ')}</span>
                      <span>$ {fmt3(referencia.importe)}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex justify-between text-sm text-gray-500 mb-2">
                <span>Total:</span>
                <span>$ {fmt3(totalCalculado)}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm font-medium text-gray-700">
                  Total impreso:
                </span>
                <NumInput
                  value={totalManual}
                  onValueChange={(v) => {
                    setTotalManual(v.floatValue ?? 0);
                    setErrores((p) => ({ ...p, totalManual: undefined }));
                  }}
                  className={`w-40 border rounded px-2 py-1 text-right text-sm font-semibold focus:outline-none focus:ring-1 ${errores.totalManual ? "border-red-400 focus:ring-red-300" : "border-gray-400 focus:ring-blue-500"}`}
                />
              </div>
              <p className="text-right text-xs text-gray-400 mt-1">
                Ingrese el total impreso en la factura.
              </p>
              {diferencia !== null && (
                <div
                  className={`text-right text-xs mt-1 ${controlDiferenciaTotal?.clasificacion === "AUTOMATICA" ? "text-green-600" : controlDiferenciaTotal?.clasificacion === "BLOQUEADA" ? "text-red-600" : "text-amber-600"}`}
                >
                  Diferencia: $ {fmt3(diferencia)}
                  {controlDiferenciaTotal?.porcentaje !== null
                    && controlDiferenciaTotal?.clasificacion !== "AUTOMATICA"
                    ? ` (${fmt3(controlDiferenciaTotal.porcentaje)}%)`
                    : null}
                </div>
              )}
              <ErrMsg campo="totalManual" />
            </div>

            {modoIngreso === "detallado" && hayItemsReales && (
              <div className="border-t border-gray-100 pt-4 mt-4 space-y-3">
                <SESCheckbox
                  label="Actualizar stock"
                  checked={actualizarStock}
                  onChange={(e) => {
                    setActualizarStock(e.target.checked);
                    if (!e.target.checked) {
                      setSucursalId("");
                      setDepositoId("");
                    }
                  }}
                />
                {actualizarStock && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">
                        Sucursal
                      </label>
                      <select
                        value={sucursalId}
                        onChange={(e) => setSucursalId(e.target.value)}
                        className={`w-full border rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 ${errores.sucursalId ? "border-red-400 focus:ring-red-300" : "border-gray-300 focus:ring-blue-500"}`}
                      >
                        <option value="">— Sucursal —</option>
                        {sucursales.map((s) => (
                          <option key={s.sucursalesID} value={s.sucursalesID}>
                            {s.nombreSucursal}
                          </option>
                        ))}
                      </select>
                      <ErrMsg campo="sucursalId" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">
                        Depósito
                      </label>
                      <select
                        value={depositoId}
                        onChange={(e) => setDepositoId(e.target.value)}
                        disabled={!sucursalId || cargandoDepositos}
                        className={`w-full border rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 disabled:bg-gray-100 disabled:text-gray-400 ${errores.depositoId ? "border-red-400 focus:ring-red-300" : "border-gray-300 focus:ring-blue-500"}`}
                      >
                        <option value="">
                          {cargandoDepositos ? "Cargando..." : "— Depósito —"}
                        </option>
                        {depositos.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.nombre}
                          </option>
                        ))}
                      </select>
                      <ErrMsg campo="depositoId" />
                    </div>
                  </div>
                )}
              </div>
            )}

          </div>
        </div>
      </div>
    </SESSection>
  );
}
