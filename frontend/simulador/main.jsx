import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'

import '../src/index.css'
import SESToastProvider from '../src/components/ui/feedback/SESToastProvider.jsx'
import AuthContext from '../src/context/AuthContext.jsx'
import PreparacionFacturaPage from '../src/components/facturasIa/PreparacionFacturaPage.jsx'
import RevisionFacturaPage from '../src/components/facturasIa/RevisionFacturaPage.jsx'
import IngresoFacturaPage from '../src/components/facturasIa/IngresoFacturaPage.jsx'
import NuevoComprobante from '../src/components/comprobantes/NuevoComprobante.jsx'
import ParametrosAdmin from '../src/components/admin/ParametrosAdmin.jsx'
import ParametrosEmpresaPage from '../src/components/parametros/ParametrosEmpresaPage.jsx'
import RutaOcr from '../src/components/ocr/RutaOcr.jsx'
import SESLayout from '../src/components/ui/layout/SESLayout.jsx'
import SESCapturaInicioPage from '../src/components/captura/SESCapturaInicioPage.jsx'

// Parametrización simulada de la empresa: ?iva=21 (predeterminado), 10.5, 0, 5 (no existe en el catálogo) o ausente (parámetros no disponibles).
const PARAMETRO_IVA = new URLSearchParams(window.location.search).get('iva') ?? '21'
// OCR simulado de la empresa: ?ocr=habilitado (predeterminado), deshabilitado o ausente (parámetros no disponibles: se trata como no habilitado).
const PARAMETRO_OCR = new URLSearchParams(window.location.search).get('ocr') ?? 'habilitado'
const EMPRESA_SIMULADA = {
  id: 'simulada', razonSocial: 'EMPRESA SIMULADA', cuit: '30700000001',
  parametros: PARAMETRO_IVA === 'ausente' || PARAMETRO_OCR === 'ausente'
    ? null
    : { 'comprobantes.iva_alicuota_predeterminada': PARAMETRO_IVA, 'ocr.habilitado': PARAMETRO_OCR !== 'deshabilitado' },
}

// Entrada del simulador: las pantallas REALES del circuito operativo sin sesión ni backend. Datos ficticios (ver servidor.mjs).
const FACTURAS = [
  ['aaaaaaaa-0000-4000-8000-000000000001', 'Mercadería', 'Cantidad ambigua (renglón 3), bonificación, percepción sin tributo asignado e IVA de un renglón que no coincide (sólo en el detalle técnico).'],
  ['bbbbbbbb-0000-4000-8000-000000000002', 'Combustible', 'Columnas ICL / IDC y un total que no cierra por 50: advierte, pero deja continuar.'],
  ['cccccccc-0000-4000-8000-000000000003', 'Exento en renglón y pie', 'Gravado 1.000, exento 300. Total 1.510.'],
  ['dddddddd-0000-4000-8000-000000000004', 'No gravado sólo en el pie', 'Gravado 1.000, no gravado 250 sin renglón. Total 1.460.'],
  ['eeeeeeee-0000-4000-8000-000000000005', 'Mixto', '21 % y 10,5 %, exento, no gravado, impuesto interno y percepción (asignar tributo). Terra informa además una fila 0 % que se descarta.'],
  ['ffffffff-0000-4000-8000-000000000006', 'Totalmente exento', 'Dos renglones exentos, sin IVA. Total 800.'],
]

// eslint-disable-next-line react-refresh/only-export-components
function Inicio() {
  const reiniciar = async () => {
    await fetch('/api/simulador/reiniciar', { method: 'POST' })
    window.location.assign('/')
  }
  return (
    <div className="max-w-2xl space-y-4">
      <p className="text-sm text-slate-700">Elegí una factura. Ya viene «procesada»; no se consulta a ninguna IA ni se registra nada.</p>
      {FACTURAS.map(([id, titulo, detalle]) => (
        <div key={id} className="rounded-lg border border-slate-200 bg-white p-3">
          <p className="font-semibold text-slate-900">{titulo}</p>
          <p className="text-sm text-slate-600">{detalle}</p>
          <p className="mt-2 flex gap-4 text-sm">
            <Link className="text-sky-700 underline" to={`/documentos-compras/${id}/revision-factura`}>Abrir Revisión</Link>
            <Link className="text-sky-700 underline" to={`/documentos-compras/${id}/preparacion-factura`}>Empezar en Preparación</Link>
          </p>
        </div>
      ))}
      <div className="rounded-lg border border-slate-200 bg-white p-3">
        <p className="font-semibold text-slate-900">IVA predeterminado (parámetro de la empresa): hoy «{PARAMETRO_IVA}»</p>
        <p className="text-sm text-slate-600">Cambia el valor con la dirección (se aplica al abrir Ingreso, en modo simplificado o con «Agregar concepto manual»). El catálogo de IVA simulado es 0, 10,5, 21 y 27.</p>
        <p className="mt-2 text-sm"><Link className="text-sky-700 underline" to="/nuevo-comprobante">Abrir «Nuevo comprobante» (carga manual)</Link></p>
        <p className="mt-2 flex flex-wrap gap-4 text-sm">
          {['21', '10.5', '0', '5', 'ausente'].map((valor) => <a key={valor} className="text-sky-700 underline" href={`/?iva=${valor}`}>{valor === '5' ? '5 (no existe en el catálogo)' : valor}</a>)}
        </p>
      </div>
      <div className="rounded-lg border border-slate-200 bg-white p-3">
        <p className="font-semibold text-slate-900">OCR por empresa (parámetro ocr.habilitado): hoy «{PARAMETRO_OCR}»</p>
        <p className="text-sm text-slate-600">Cambia el escenario con la dirección. Deshabilitado o ausente: el menú no ofrece Documentos de Compras, las rutas del circuito (incluida la captura móvil) muestran el aviso y «Nuevo comprobante» no ofrece cargar desde un documento.</p>
        <p className="mt-2 flex flex-wrap gap-4 text-sm">
          {['habilitado', 'deshabilitado', 'ausente'].map((valor) => <a key={valor} className="text-sky-700 underline" href={`/?ocr=${valor}`}>{valor}</a>)}
        </p>
        <p className="mt-2 flex flex-wrap gap-4 text-sm">
          <Link className="text-sky-700 underline" to="/menu">Menú real (SESLayout)</Link>
          <Link className="text-sky-700 underline" to="/documentos-compras">Bandeja Documentos de Compras</Link>
          <Link className="text-sky-700 underline" to="/captura">Captura móvil</Link>
        </p>
      </div>
      <div className="rounded-lg border border-slate-200 bg-white p-3">
        <p className="font-semibold text-slate-900">Administración de parámetros</p>
        <p className="text-sm text-slate-600">Parámetros ficticios, más el de IVA predeterminado. Usa el código real del backend; sólo la base y las empresas son simuladas.</p>
        <p className="mt-2 flex gap-4 text-sm">
          <Link className="text-sky-700 underline" to="/parametros">Como administrador de empresa</Link>
          <Link className="text-sky-700 underline" to="/admin-parametros">Como Supervisor (elige la empresa)</Link>
        </p>
      </div>
      <button type="button" className="text-sm text-slate-600 underline" onClick={() => { void reiniciar() }}>Reiniciar el simulador</button>
    </div>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={new QueryClient()}>
      <SESToastProvider>
        <AuthContext.Provider value={{ empresa: EMPRESA_SIMULADA, usuario: { login: 'operador.simulado', rol: 'USUARIO' }, cerrarSesion: async () => {} }}>
        <BrowserRouter>
          <div className="min-h-screen bg-slate-50">
            <nav className="flex items-center gap-3 bg-amber-100 px-4 py-1.5 text-xs text-amber-950">
              <strong>SIMULADOR · datos ficticios</strong>
              <Link className="underline" to="/">Facturas</Link>
            </nav>
            <main className="p-3">
              <Routes>
                <Route path="/documentos-compras/:documentoId/preparacion-factura" element={<RutaOcr><PreparacionFacturaPage /></RutaOcr>} />
                <Route path="/documentos-compras/:documentoId/revision-factura" element={<RutaOcr><RevisionFacturaPage /></RutaOcr>} />
                <Route path="/documentos-compras/:documentoId/ingreso-factura" element={<RutaOcr><IngresoFacturaPage /></RutaOcr>} />
                <Route path="/documentos-compras" element={<RutaOcr><div className="rounded bg-white p-4 text-sm">Bandeja de Documentos de Compras (simulada): el OCR está habilitado.</div></RutaOcr>} />
                <Route path="/menu" element={<SESLayout><div className="rounded bg-white p-4 text-sm">Contenido simulado: observá el menú lateral.</div></SESLayout>} />
                <Route path="/captura" element={<div className="mx-auto max-w-md"><SESCapturaInicioPage /></div>} />
                <Route path="/nuevo-comprobante" element={<div className="mx-auto max-w-6xl"><NuevoComprobante onDesdeDocumento={PARAMETRO_OCR === 'habilitado' ? () => {} : undefined} /></div>} />
                <Route path="/parametros" element={<div className="mx-auto max-w-5xl"><ParametrosEmpresaPage /></div>} />
                <Route path="/admin-parametros" element={<div className="mx-auto max-w-5xl"><ParametrosAdmin /></div>} />
                <Route path="*" element={<Inicio />} />
              </Routes>
            </main>
          </div>
        </BrowserRouter>
        </AuthContext.Provider>
      </SESToastProvider>
    </QueryClientProvider>
  </StrictMode>,
)
