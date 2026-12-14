import { FileText } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

import { MENSAJE_OCR_NO_HABILITADO, TITULO_OCR_NO_HABILITADO } from '../ocr/ocrHabilitado.js'
import { useOcrHabilitado } from '../ocr/useOcrHabilitado.js'
import SESCapturaOpcion from './SESCapturaOpcion.jsx'
import { useMantenimiento } from '../../context/MantenimientoContext.jsx'

export default function SESCapturaInicioPage() {
  const navigate = useNavigate()
  const ocrHabilitado = useOcrHabilitado()
  const { enMantenimiento } = useMantenimiento()

  // La captura móvil de comprobantes alimenta el circuito OCR: con el OCR deshabilitado no se ofrece.
  if (!ocrHabilitado) {
    return (
      <section aria-labelledby="captura-inicio-titulo" data-ocr-no-habilitado>
        <h2 id="captura-inicio-titulo" className="text-2xl font-bold tracking-tight text-slate-900">{TITULO_OCR_NO_HABILITADO}</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">{MENSAJE_OCR_NO_HABILITADO}</p>
      </section>
    )
  }

  return (
    <section aria-labelledby="captura-inicio-titulo">
      <p className="text-sm font-medium text-blue-700">Elegí una tarea</p>
      <h2 id="captura-inicio-titulo" className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
        ¿Qué querés capturar?
      </h2>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Seleccioná el tipo de información que querés enviar a SES.
      </p>

      <div className={enMantenimiento ? 'mt-6 opacity-40' : 'mt-6'} inert={enMantenimiento}>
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
