// Datos extraídos del comprobante, de sólo consulta: encabezado, detalle con las columnas propias de cada factura y pie, con los textos tal como los leyó
// el OCR. La disposición toma como referencia la «Verificación documental» del Review original, que se conserva sin cambios.
const guion = <span className="text-slate-400">—</span>

function Bloque({ titulo, children }) {
  return (
    <section className="overflow-hidden rounded-lg border border-slate-300 bg-white" aria-label={titulo}>
      <h2 className="border-b border-slate-300 bg-slate-100 px-2 py-1 text-xs font-semibold uppercase tracking-wide text-slate-600">{titulo}</h2>
      {children}
    </section>
  )
}

export default function EvidenciaDocumental({ vista }) {
  return (
    <div className="space-y-2 p-2 text-sm text-slate-900" data-datos-extraidos>
      <p className="rounded border border-sky-200 bg-sky-50 px-2 py-1 text-xs text-sky-900" role="note">
        Datos leídos automáticamente del comprobante. <strong>No es el documento original.</strong>
      </p>

      <Bloque titulo="Encabezado">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 px-2 py-1.5">
          {vista.encabezado.map((dato) => (
            <div key={dato.etiqueta} className={dato.ancho ? 'col-span-2' : ''}>
              <dt className="text-xs text-slate-500">{dato.etiqueta}</dt>
              <dd className="font-medium leading-tight">{dato.valor ?? guion}</dd>
            </div>
          ))}
        </dl>
      </Bloque>

      <Bloque titulo="Detalle">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px] leading-tight tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="sticky left-0 bg-white px-1.5 py-1 text-right font-semibold">#</th>
                {vista.columnas.map((columna) => (
                  <th key={columna.orden} className={`whitespace-pre-line px-1.5 py-1 align-bottom font-semibold ${columna.numerica ? 'text-right' : 'text-left'}`}>
                    {columna.grupo && <span className="block text-[10px] uppercase text-slate-400">{columna.grupo}</span>}
                    {columna.titulo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {vista.filas.map((fila) => (
                <tr key={fila.numeroLinea} className="border-b border-slate-100 align-top last:border-b-0 even:bg-slate-50" data-renglon-documental={fila.numeroLinea}>
                  <th scope="row" className="sticky left-0 border-r border-slate-200 bg-slate-100 px-1.5 py-1 text-right font-bold">{fila.numeroLinea}</th>
                  {fila.celdas.map((celda, indice) => {
                    const columna = vista.columnas[indice]
                    return (
                      <td key={celda.orden} className={`px-1.5 py-1 ${columna.numerica ? 'text-right' : 'text-left'} ${columna.extensa ? 'min-w-32' : 'whitespace-nowrap'}`}>
                        {celda.texto ?? guion}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Bloque>

      <Bloque titulo="Pie fiscal">
        {vista.pie.length === 0 ? <p className="px-2 py-1.5 text-slate-600">La lectura no encontró conceptos en el pie.</p> : (
          <dl className="ml-auto max-w-sm px-2 py-1 tabular-nums">
            {vista.pie.map((concepto) => (
              <div key={concepto.orden} className="flex items-baseline justify-between gap-3 border-b border-slate-100 py-0.5 last:border-b-0" data-concepto-documental={concepto.orden}>
                <dt className="text-slate-700">{concepto.etiqueta ?? guion}</dt>
                <dd className="whitespace-nowrap font-semibold">{concepto.valor ?? guion}</dd>
              </div>
            ))}
          </dl>
        )}
      </Bloque>
    </div>
  )
}
