import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '../index.css'
import SESToastProvider from '../components/ui/feedback/SESToastProvider.jsx'
import { AuthProvider } from '../context/AuthContext.jsx'
import AppCentral from './AppCentral.jsx'

// SES Central no necesita los datos de la empresa: sólo deriva al usuario a SES Compras.
const sinContextoEmpresa = async () => null

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <SESToastProvider>
      <AuthProvider resolverEmpresa={sinContextoEmpresa}>
        <AppCentral />
      </AuthProvider>
    </SESToastProvider>
  </StrictMode>,
)
