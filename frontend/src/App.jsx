import AppRouter from './router/AppRouter.jsx'
import LiberarReservaAlSalir from './components/reservas/LiberarReservaAlSalir.jsx'
import { AuthProvider } from './context/AuthContext.jsx'
import { MantenimientoProvider } from './context/MantenimientoContext.jsx'
import { BrowserRouter } from 'react-router-dom'

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <LiberarReservaAlSalir />
        <MantenimientoProvider>
          <AppRouter />
        </MantenimientoProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
