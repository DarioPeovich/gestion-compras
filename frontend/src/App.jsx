import AppRouter from './router/AppRouter.jsx'
import LiberarReservaAlSalir from './components/reservas/LiberarReservaAlSalir.jsx'
import { AuthProvider } from './context/AuthContext.jsx'
import { BrowserRouter } from 'react-router-dom'

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <LiberarReservaAlSalir />
        <AppRouter />
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
