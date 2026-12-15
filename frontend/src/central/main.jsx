import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '../index.css'
import SESToastProvider from '../components/ui/feedback/SESToastProvider.jsx'
import { AuthProvider } from '../context/AuthContext.jsx'
import AppCentral from './AppCentral.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <SESToastProvider>
      <AuthProvider>
        <AppCentral />
      </AuthProvider>
    </SESToastProvider>
  </StrictMode>,
)
