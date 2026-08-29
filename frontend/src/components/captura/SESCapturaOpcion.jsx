export default function SESCapturaOpcion({
  icon: Icon,
  titulo,
  descripcion,
  disabled = false,
  onClick,
}) {
  const className = [
    'w-full rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm',
    disabled || typeof onClick !== 'function'
      ? 'cursor-default opacity-75'
      : 'transition hover:border-blue-300 hover:shadow-md',
  ].join(' ')

  const contenido = (
    <>
      <div className="flex items-start gap-4">
        {Icon && (
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <Icon size={24} />
          </span>
        )}
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-slate-900">{titulo}</h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">{descripcion}</p>
          {disabled && (
            <span className="mt-3 inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
              Disponible próximamente
            </span>
          )}
        </div>
      </div>
    </>
  )

  if (disabled || typeof onClick !== 'function') {
    return <article aria-disabled="true" className={className}>{contenido}</article>
  }

  return <button type="button" className={className} onClick={onClick}>{contenido}</button>
}
