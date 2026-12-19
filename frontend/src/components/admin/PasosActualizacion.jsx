import SESButton from '../ui/actions/SESButton.jsx'
import { puedeActualizar } from './estadoDistribucion.js'
import InstalacionVersion from './InstalacionVersion.jsx'
import TablaEmpresas from './TablaEmpresas.jsx'

// Los paneles de cada etapa del asistente de actualización (documento 10, sección 21.6). Cada uno muestra sólo las acciones de su etapa; las
// reglas y protecciones las sigue comprobando el servidor. `c` es el contexto que arma ActualizacionAdmin.
const Accion = ({ c, texto, onClick, habilitado = true, ayuda, variant = 'secondary', size = 'sm', className }) => (
  <SESButton size={size} variant={variant} className={className} disabled={c.bloqueado || !habilitado} onClick={onClick} title={ayuda}>{texto}</SESButton>
)

const Guia = ({ c, tono = 'info' }) => {
  const { etapa, enCurso } = c
  // En la finalización no hay un «siguiente paso» de la persona: se informa lo que ocurre (la operación en curso es la propia finalización).
  const informa = etapa.etapa === 'finalizar'
  const estilo = tono === 'alerta' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-blue-200 bg-blue-50 text-blue-900'
  return (
    <div className={`rounded-xl border px-4 py-3 ${estilo}`}>
      <p className="font-semibold">{informa ? etapa.titulo : `Siguiente paso: ${enCurso ? 'Esperar el resultado' : etapa.titulo}`}</p>
      <p>{enCurso && !informa ? 'Hay una operación en curso en el servidor.' : etapa.texto}</p>
    </div>
  )
}

const AyudaEtapa = ({ puntos }) => (
  <details className="text-sm text-slate-600">
    <summary className="cursor-pointer font-medium text-blue-700">¿Qué pasa en esta etapa?</summary>
    <ul className="mt-2 list-disc space-y-1 pl-5">{puntos.map((punto) => <li key={punto}>{punto}</li>)}</ul>
  </details>
)

const SelectorEmpresaPiloto = ({ c }) => {
  const { ciclo, eleccion, setEleccion, confirmar } = c
  const elegida = ciclo.restantes.find((e) => e.id === eleccion)
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <label htmlFor="empresa-piloto">Empresa piloto</label>
      <select id="empresa-piloto" value={eleccion} onChange={(event) => setEleccion(event.target.value)} className="rounded-lg border border-slate-300 px-2 py-1">
        <option value="">Elegir…</option>
        {ciclo.restantes.filter((e) => !e.esPiloto).map((e) => <option key={e.id} value={e.id}>{e.razonSocial}</option>)}
      </select>
      <Accion
        c={c}
        texto={ciclo.empresaPiloto ? 'Cambiar empresa piloto' : 'Elegir como empresa piloto'}
        habilitado={Boolean(elegida)}
        ayuda="Elige la primera empresa que usa la versión nueva"
        onClick={() => confirmar(
          'Elegir la empresa piloto',
          `¿Elegir ${elegida.razonSocial} como empresa piloto? Es la primera que usará la versión ${ciclo.piloto.version}, y es una empresa real en producción. Desde ahora no se puede instalar otra versión en la instancia ${ciclo.piloto.id} hasta promover ésta. Se puede cambiar de empresa piloto sólo antes de empezar a actualizarla.`,
          { accion: 'piloto', empresas: [eleccion] },
        )}
        variant={ciclo.empresaPiloto ? 'secondary' : 'primary'}
      />
    </div>
  )
}

const AprobarVersion = ({ c, texto }) => {
  const { ciclo, confirmar } = c
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm">
      <p className="min-w-0 flex-1 text-slate-700">{texto}</p>
      <Accion
        c={c}
        texto="Aprobar versión"
        variant="primary"
        size="md"
        habilitado={ciclo.permitido.aprobar}
        ayuda={ciclo.permitido.aprobar ? 'Autoriza distribuir esta versión exacta' : 'La empresa piloto tiene que estar actualizada y habilitada'}
        onClick={() => confirmar(
          'Aprobar la versión',
          `¿Aprobar la versión ${ciclo.piloto.version} para distribuirla? Hacelo sólo después de comprobar su funcionamiento con la empresa piloto.`,
          { accion: 'aprobar', version: ciclo.piloto.version },
        )}
      />
    </div>
  )
}

// Suspender es una decisión distinta de las acciones normales del procedimiento: se separa y se marca.
const SuspenderDistribucion = ({ c }) => {
  const { ciclo, confirmar } = c
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/50 px-4 py-3 text-sm">
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-red-800">Suspender la distribución</p>
        <p className="text-slate-600">Retira la aprobación: no entran más empresas a la instancia de la versión nueva hasta aprobar de nuevo. Las ya actualizadas no cambian.</p>
      </div>
      <Accion
        c={c}
        texto="Suspender distribución"
        habilitado={ciclo.permitido.suspender}
        ayuda="Retira la aprobación de la versión"
        className="border-red-300 text-red-700 hover:border-red-400 hover:bg-red-50"
        onClick={() => confirmar(
          'Suspender la distribución',
          '¿Suspender la distribución? No entran más empresas a la instancia de la versión nueva hasta volver a aprobar. Las ya actualizadas no cambian.',
          { accion: 'suspender' },
          'danger',
        )}
      />
    </div>
  )
}

const NotaInactivas = ({ ciclo }) => ciclo.inactivas > 0 && (
  <p className="text-xs text-slate-500">Las empresas inactivas ({ciclo.inactivas}) no participan: se actualizan antes de reactivarlas, con el procedimiento de consola.</p>
)

export function PanelInstalar({ c }) {
  const { etapa, ciclo, instalacion, utilizar } = c
  return (
    <div className="space-y-4">
      <Guia c={c} tono={etapa.paso === 'inconsistente' ? 'alerta' : 'info'} />
      <p className="text-sm text-slate-600">
        Mientras se instala y se evalúa la versión nueva, las empresas siguen operando con normalidad con la versión oficial
        {' '}(<span className="font-mono text-xs">{ciclo.estable.version ?? '—'}</span>, instancia {ciclo.estable.id}).
      </p>
      <InstalacionVersion {...instalacion} principal versionOficial={ciclo.estable.version} puedeUtilizar={etapa.puedeUtilizar} utilizar={utilizar} bloqueado={c.bloqueado} />
      {etapa.puedeUtilizar && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm">
          <p className="min-w-0 flex-1 text-slate-700">
            ¿La versión <span className="font-mono text-xs">{ciclo.piloto.version}</span>, que ya está instalada en la instancia disponible ({ciclo.piloto.id}), es la que querés evaluar? Usala sólo si estás seguro de que lo es: no se presume nueva por su numeración.
          </p>
          <Accion c={c} texto="Utilizar versión ya instalada" ayuda="Continúa con la versión que tiene la instancia disponible, sin instalar otra" onClick={utilizar} />
        </div>
      )}
      <AyudaEtapa puntos={[
        'Instalar una versión es ponerla a funcionar en una instancia Docker, la que no tiene empresas asignadas. No actualiza ninguna empresa.',
        'Las empresas siguen operando con la versión oficial, sin interrupciones.',
        'Actualizar una empresa para que use esa versión viene después, en las etapas siguientes, empezando por la empresa piloto.',
      ]}
      />
    </div>
  )
}

export function PanelEvaluar({ c }) {
  const { ciclo, etapa, instalacion } = c
  const elegir = etapa.paso === 'elegir'
  const conPiloto = ciclo.empresaPiloto?.enPiloto
  return (
    <div className="space-y-4">
      <Guia c={c} />
      {elegir && (
        <>
          <SelectorEmpresaPiloto c={c} />
          <details className="text-sm text-slate-600">
            <summary className="cursor-pointer font-medium text-blue-700">Instalar otra versión en lugar de ésta</summary>
            <div className="mt-3"><InstalacionVersion {...instalacion} busqueda={0} /></div>
          </details>
        </>
      )}
      {!elegir && ciclo.permitido.elegirPiloto && !ciclo.aprobada && (
        <details className="text-sm text-slate-600">
          <summary className="cursor-pointer font-medium text-blue-700">Cambiar la empresa piloto</summary>
          <div className="mt-3"><SelectorEmpresaPiloto c={c} /></div>
        </details>
      )}
      {ciclo.empresaPiloto && <TablaEmpresas filas={[ciclo.empresaPiloto]} c={c} />}
      {!elegir && <p className="text-sm text-slate-600">Las demás empresas ({ciclo.restantes.filter((e) => !e.esPiloto).length}) siguen operando con la versión oficial.</p>}
      {conPiloto && (
        <AprobarVersion
          c={c}
          texto="Cuando estés conforme con el funcionamiento de la nueva versión en la empresa piloto, aprobala para permitir su distribución a las demás empresas. En la siguiente etapa podrás actualizar una empresa, varias seleccionadas o todas las restantes. La aprobación no actualiza ninguna empresa automáticamente. Podés esperar el tiempo que necesites y retomar el proceso más adelante."
        />
      )}
      <AyudaEtapa puntos={[
        'La empresa piloto es la primera que usa la versión nueva. Es una empresa real en producción, no de pruebas.',
        'Se anuncia su actualización, se confirma, se la actualiza y se la habilita: se respalda su base, se la migra y se la verifica.',
        'Después opera con la versión nueva el tiempo que haga falta. La versión sigue en evaluación hasta que la apruebes.',
        'Hasta aprobarla no se actualiza ninguna otra empresa.',
      ]}
      />
    </div>
  )
}

export function PanelDistribuir({ c }) {
  const { ciclo, confirmar, actualizar, marcadas } = c
  const actualizadas = ciclo.activas.filter((e) => e.enPiloto)
  const elegidas = ciclo.restantes.filter((e) => marcadas.includes(e.id))
  const seleccionadasListas = elegidas.length > 0 && elegidas.every((e) => puedeActualizar(ciclo, e))
  return (
    <div className="space-y-4">
      <Guia c={c} />
      <p className="text-sm font-medium text-slate-900">{actualizadas.length} de {ciclo.activas.length} empresas activas actualizadas</p>
      <div className="space-y-2">
        <p className="text-sm font-semibold text-slate-800">Actualizadas</p>
        <TablaEmpresas filas={actualizadas} c={c} />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-semibold text-slate-800">Pendientes</p>
        {ciclo.restantes.length > 0
          ? <TablaEmpresas filas={ciclo.restantes} c={c} seleccionable />
          : <p className="text-sm text-slate-600">No queda ninguna: todas las empresas activas están actualizadas.</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!ciclo.aprobada && (
          <Accion
            c={c}
            texto="Aprobar versión de nuevo"
            variant="primary"
            size="md"
            habilitado={ciclo.permitido.aprobar}
            ayuda="Reanuda la distribución de esta versión exacta"
            onClick={() => confirmar(
              'Aprobar la versión',
              `¿Aprobar la versión ${ciclo.piloto.version} para distribuirla? Hacelo sólo después de comprobar su funcionamiento con la empresa piloto.`,
              { accion: 'aprobar', version: ciclo.piloto.version },
            )}
          />
        )}
        <Accion
          c={c}
          texto="Distribuir seleccionadas"
          habilitado={seleccionadasListas}
          ayuda="Actualiza de a una las marcadas, ya confirmadas en mantenimiento"
          onClick={() => actualizar(elegidas)}
        />
        <Accion
          c={c}
          texto="Distribuir todas las restantes"
          variant={ciclo.permitido.todas ? 'primary' : 'secondary'}
          habilitado={ciclo.permitido.todas}
          ayuda={ciclo.permitido.todas ? 'Actualiza todas las que faltan' : 'Requiere versión aprobada y todas las restantes confirmadas en mantenimiento'}
          onClick={() => confirmar(
            'Distribuir a las restantes',
            `¿Actualizar de a una a la versión ${ciclo.piloto.version}: ${ciclo.restantes.map((e) => e.razonSocial).join(', ')}? Se detiene en la primera falla.`,
            { accion: 'distribuir', todas: true },
          )}
        />
      </div>
      {ciclo.restantes.length > 0 && <SuspenderDistribucion c={c} />}
      <NotaInactivas ciclo={ciclo} />
      <AyudaEtapa puntos={[
        'Se actualiza una empresa por vez: se anuncia su actualización, se confirma, se la actualiza y se la habilita.',
        'Podés actualizar una, varias marcadas o todas las restantes, y repartirlo en distintos días: las que faltan siguen operando con la versión oficial.',
        'Si una falla se detiene la distribución; las ya actualizadas se conservan.',
        'Suspender impide que entren más empresas; para reanudar se aprueba de nuevo la versión.',
      ]}
      />
    </div>
  )
}

export function PanelFinalizar({ c }) {
  const { ciclo, etapa, confirmar, operacion, nueva } = c
  const { paso } = etapa
  if (paso === 'finalizada') {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-emerald-900">
          <p className="font-semibold">{etapa.titulo}</p>
          <p className="whitespace-pre-line">{etapa.texto}</p>
          {operacion?.fin && <p className="mt-1 text-xs opacity-75">Finalizó el {new Date(operacion.fin).toLocaleString('es-AR')}.</p>}
        </div>
        <p className="text-sm text-slate-600">No hay nada más por hacer. Las empresas operan con la versión oficial nueva. Cuando haya otra versión para instalar, empezá una nueva actualización.</p>
        <Accion c={c} texto="Empezar una nueva actualización" variant="primary" size="md" onClick={nueva} ayuda="Vuelve a la primera etapa: buscar una versión para instalar en la instancia disponible" />
        <AyudaEtapa puntos={[
          'La versión nueva pasó a ser la oficial (ESTABLE) para todas las empresas, sin mover empresas ni tocar sus bases.',
          `La instancia ${ciclo.piloto.id}, que conserva la versión anterior, quedó disponible para una futura actualización.`,
        ]}
        />
      </div>
    )
  }
  const condiciones = [
    ['La versión está aprobada', ciclo.aprobada],
    [`Todas las empresas activas están en la instancia ${ciclo.piloto.id}`, ciclo.restantes.length === 0],
    ['Todas están habilitadas y operando', ciclo.porHabilitar.length === 0],
  ]
  const manual = paso === 'pendiente' || paso === 'fallo'
  return (
    <div className="space-y-4">
      <Guia c={c} tono={paso === 'fallo' ? 'alerta' : 'info'} />
      <TablaEmpresas filas={ciclo.activas} c={c} />
      <ul className="space-y-1 text-sm text-slate-700">
        {condiciones.map(([texto, cumple]) => <li key={texto}>{cumple ? '✔' : '✖'} {texto}</li>)}
      </ul>
      {manual && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm">
          <p className="min-w-0 flex-1 text-slate-700">
            {paso === 'fallo'
              ? 'Con el problema resuelto, pedí la finalización de nuevo. Se vuelven a comprobar todas las condiciones y no se repite ninguna actualización de empresas.'
              : 'La finalización se inicia sola. Si pasaron unos instantes y no se inició, podés pedirla manualmente: se comprueban las mismas condiciones.'}
          </p>
          <Accion
            c={c}
            texto={paso === 'fallo' ? 'Reintentar la finalización' : 'Finalizar ahora'}
            habilitado={ciclo.permitido.promover}
            ayuda="Convierte la versión nueva en la oficial (ESTABLE), con las mismas comprobaciones de la finalización automática"
            onClick={() => confirmar(
              'Finalizar la actualización',
              `¿Finalizar ahora la actualización? La instancia ${ciclo.piloto.id} pasa a ESTABLE, la versión oficial (${ciclo.piloto.version}), y la ${ciclo.estable.id} queda como PILOTO, disponible para una próxima actualización.`,
              { accion: 'promover' },
            )}
          />
        </div>
      )}
      <NotaInactivas ciclo={ciclo} />
      <AyudaEtapa puntos={[
        'Cuando todas las empresas activas están actualizadas y habilitadas, SES Central finaliza la actualización sola, sin necesidad de que esta pantalla esté abierta.',
        'Finalizar convierte la versión nueva en la oficial (ESTABLE) y libera la otra instancia para una futura actualización. No mueve empresas ni toca sus bases.',
        'Si algo impide finalizar, la actualización no se da por terminada: aparece el motivo y las empresas siguen como estaban.',
      ]}
      />
    </div>
  )
}
