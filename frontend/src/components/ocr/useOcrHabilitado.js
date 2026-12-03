import { useContext } from 'react'

import AuthContext from '../../context/AuthContext.jsx'
import { ocrHabilitado } from './ocrHabilitado.js'

// Parámetro `ocr.habilitado` de la empresa de la sesión, tomado del contexto de la empresa (Etapa 3.1). Ausente o no disponible: false.
export const useOcrHabilitado = () => ocrHabilitado(useContext(AuthContext)?.empresa?.parametros ?? null)

export default useOcrHabilitado
