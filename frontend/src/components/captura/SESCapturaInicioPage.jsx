import { FileText } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

import SESCapturaOpcion from './SESCapturaOpcion.jsx'

export default function SESCapturaInicioPage() {
  const navigate = useNavigate()

  return (
    <section aria-labelledby="captura-inicio-titulo">
      <p className="text-sm font-medium text-blue-700">Elegí una tarea</p>
      <h2 id="captura-inicio-titulo" className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
        ¿Qué querés capturar?
      </h2>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Seleccioná el tipo de información que querés enviar a SES.
      </p>

      <div className="mt-6">
        <SESCapturaOpcion
          icon={FileText}
          titulo="Comprobante de Compras"
          descripcion="Fotografiá una factura, nota de crédito u otro comprobante para enviarlo a Compras."
          onClick={() => navigate('/captura/comprobantes/nueva')}
        />
      </div>
    </section>
  )
}
