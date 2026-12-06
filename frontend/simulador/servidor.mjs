/* global process, Buffer */
// Simulador del circuito operativo para evaluar la interfaz y la operatoria. DATOS FICTICIOS en memoria: no abre bases, no llama a WinDev ni a OpenAI y
// no registra comprobantes. Uso, desde frontend/:  node simulador/servidor.mjs   →  http://localhost:4176/
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

import { calcularComprobanteCompras } from '../../backend/src/services/calculoComprobanteComprasService.js'
import { crearRutasParametros, reiniciarParametros } from './parametros.mjs'
import { CATALOGOS, ESCENARIOS, contextoDe, crearEstadoSimulado, escenarioDe, fichaDe, pdfDe, responderErrorComoBackend, revisionDocumentoDe, todosLosArticulos } from './escenario.mjs'

const PUERTO = Number(process.env.PUERTO_SIMULADOR ?? 4176)
const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..')
process.env.VITE_API_URL = '/api'

let estado
let documentos
const reiniciar = async () => {
  estado = await crearEstadoSimulado({ directorio: mkdtempSync(join(tmpdir(), 'simulador-revision-')) })
  documentos = new Map()
}
await reiniciar()

const reserva = (instanciaId) => ({
  token: 'reserva_simulada_000001', instanciaId, titular: { login: 'operador_simulado' }, adquiridaEn: new Date().toISOString(),
  venceEn: new Date(Date.now() + 1800000).toISOString(), vencimientoMs: 1800000,
})
const asociacion = (documentoId, linea) => estado.asociaciones.get(documentoId).get(Number(linea))

const RUTAS = [
  ...crearRutasParametros(),
  ['POST', /^\/simulador\/reiniciar$/, async () => { await reiniciar(); await reiniciarParametros(); return { ok: true } }],
  ['GET', /^\/reservas-documento\/[^/]+$/, () => ({ ok: true, reserva: null })],
  ['POST', /^\/reservas-documento\/[^/]+$/, ({ cuerpo }) => ({ ok: true, reserva: reserva(cuerpo.instanciaId) })],
  ['PUT', /^\/reservas-documento\/[^/]+\/renovacion$/, ({ req }) => ({ ok: true, reserva: reserva(req.headers['x-reserva-instancia']) })],
  ['POST', /^\/reservas-documento\/[^/]+\/liberacion$/, () => ({ ok: true, liberacion: { liberada: true } })],

  ['GET', /^\/laboratorio-ia\/documentos\/([^/]+)\/contexto$/, ({ m }) => ({ ok: true, ...contextoDe(escenarioDe(m[1])) })],
  // Matching confirmado del documento: lectura OPERATIVA (PostgreSQL en el servidor real). La ruta de presentaciones del laboratorio es experimental y el circuito operativo no la usa.
  ['GET', /^\/matching-operativo\/documentos\/([^/]+)\/presentaciones$/, async ({ m }) => ({
    ok: true, documento: null,
    renglones: [...estado.asociaciones.get(m[1])].map(([numeroLinea, articuloSesId]) => ({ numeroLinea, articuloSesId, estado: 'PENDIENTE', matchingCorrecto: true, vigencia: { vigente: true, motivo: null } })),
  })],
  ['GET', /^\/laboratorio-2\/documentos\/([^/]+)\/entrada/, ({ m }) => ({ ok: true, preparada: true, problemas: [], confirmados: estado.asociaciones.get(m[1]).size, entrada: {} })],
  ['GET', /^\/laboratorio-2\/documentos\/([^/]+)\/hidratacion-compacta$/, async ({ m }) => ({ ok: true, ...(await estado.hidratacion(m[1])) })],
  // Confirmación del Review operativo (el origen lo fija la ruta del circuito operativo). La ruta del laboratorio es exclusivamente experimental.
  ['PUT', /^\/matching-operativo\/documentos\/([^/]+)\/ejecuciones\/([^/]+)\/confirmacion-review$/, async ({ m, cuerpo }) => ({ ok: true, ...(await estado.confirmar(m[1], m[2], cuerpo)) })],

  ['GET', /^\/matching-operativo\/documentos\/([^/]+)\/renglones\/(\d+)\/reconciliacion$/, ({ m }) => {
    const articuloId = asociacion(m[1], m[2])
    return { ok: true, renglon: { estado: 'RESUELTO', origen: 'HFSQL_Y_APRENDIZAJE', articuloId, relacion: { existe: true }, candidatos: [articuloId] } }
  }],
  ['POST', /^\/matching-operativo\/documentos\/([^/]+)\/renglones\/(\d+)\/confirmacion$/, ({ m, cuerpo }) => {
    estado.asociaciones.get(m[1]).set(Number(m[2]), Number(cuerpo.articuloId))
    return { ok: true, renglon: { estado: 'GUARDADO', articuloId: Number(cuerpo.articuloId) } }
  }],
  ['POST', /^\/matching-operativo\/documentos\/[^/]+\/codigo-barras$/, () => ({ ok: true, resultado: { estado: 'INCORPORADO', mensaje: 'Código guardado (simulado).' } })],
  ['POST', /^\/matching-operativo\/documentos\/([^/]+)\/revision$/, async ({ m, cuerpo }) => ({ ok: true, ...(await estado.revision(m[1], cuerpo)) })],
  ['POST', /^\/matching-operativo\/documentos\/([^/]+)\/procesar$/, async ({ m }) => {
    await new Promise((listo) => setTimeout(listo, 1500))
    return { ok: true, ...(await estado.procesar(m[1])) }
  }],

  ['GET', /^\/documentos-compras\/([^/]+)\/pdf$/, ({ m }) => ({ binario: pdfDe(escenarioDe(m[1])), tipo: 'application/pdf' })],
  ['GET', /^\/documentos-compras\/([^/]+)\/revision$/, ({ m }) => ({ ok: true, ...revisionDocumentoDe(escenarioDe(m[1]), documentos.get(m[1])), sugerencias: {} })],
  ['POST', /^\/documentos-compras\/([^/]+)\/confirmar-revision$/, ({ m, cuerpo }) => {
    const guardado = { updatedAt: new Date().toISOString(), datos: { ...cuerpo.datos, resultadoRevision: { ...cuerpo.salidaRevision, confirmadoPorOperador: true }, proveedorResuelto: { estado: 'RESUELTO', proveedorId: cuerpo.proveedorConfirmado.proveedorId } } }
    documentos.set(m[1], guardado)
    return { ok: true, documento: { id: m[1], estado: 'PENDIENTE', listoParaRegistrar: true, updatedAt: guardado.updatedAt }, datos: guardado.datos }
  }],
  ['GET', /^\/documentos-compras\/[^/]+\/lineas\/(\d+)\/candidatos/, () => ({ ok: true, candidatos: [] })],

  ['GET', /^\/comprobantes\/tipos$/, () => ({ ok: true, data: CATALOGOS.tiposComprobante })],
  ['GET', /^\/comprobantes\/verificar-duplicado$/,() => ({ ok: true, duplicado: false })],
  ['GET', /^\/iva-tipos$/, () => ({ ok: true, data: CATALOGOS.tiposIva })],
  ['GET', /^\/tributos$/, () => ({ ok: true, data: CATALOGOS.tributos, destinosTributarios: CATALOGOS.destinosTributarios })],
  ['GET', /^\/tributos-roles$/, () => ({ ok: true, data: CATALOGOS.roles })],
  ['GET', /^\/proveedores\/buscar$/, () => ({ ok: true, data: [CATALOGOS.proveedor] })],
  ['GET', /^\/proveedores$/, () => ({ ok: true, data: [CATALOGOS.proveedor] })],
  ['GET', /^\/proveedores\/\d+$/, () => ({ ok: true, data: CATALOGOS.proveedor })],
  ['GET', /^\/articulos\/por-id\/\d+\/(\d+)$/, ({ m }) => ({ ok: true, data: [fichaDe(m[1])].filter(Boolean) })],
  ['GET', /^\/articulos\/por-/, () => ({ ok: true, data: todosLosArticulos().map((a) => fichaDe(a.id)) })],
  ['GET', /^\/sucursales/, () => ({ ok: true, data: [] })],
  // No registra nada: calcula con el servicio REAL lo que se guardaría y lo informa.
  ['POST', /^\/comprobantes\/registrar$/, ({ cuerpo }) => {
    const calculo = calcularComprobanteCompras({
      items: cuerpo.items, tributos: cuerpo.tributos ?? [], ivaDetalleManual: cuerpo.iva_detalle_manual, pieOtros: cuerpo.pie_otros,
      subtotalInformado: cuerpo.subtotal, totalInformado: cuerpo.total, usarPieFiscalConfirmado: true, netosFiscales: cuerpo.netos_fiscales ?? {},
    })
    const n = (valor) => Number(valor).toLocaleString('es-AR', { minimumFractionDigits: 2 })
    const netos = calculo.netos
    return { estado: 409, ok: false, error: `Simulador, NO se registró. Se guardaría: gravado ${n(netos.neto_gravado)} · no gravado ${n(netos.neto_no_gravado)} · exento ${n(netos.neto_exento)} · IVA ${n(netos.iva_total)} · subtotal ${n(calculo.subtotal)} · total ${n(calculo.total)} · filas de IVA ${calculo.ivaDetalle.length}` }
  }],
]

const leerCuerpo = async (req) => {
  const partes = []
  for await (const parte of req) partes.push(parte)
  const texto = Buffer.concat(partes).toString('utf8')
  return texto === '' ? {} : JSON.parse(texto)
}
const responder = (res, codigo, cuerpo, tipo = 'application/json') => {
  res.statusCode = codigo
  res.setHeader('Content-Type', tipo)
  res.end(tipo === 'application/json' ? JSON.stringify(cuerpo) : cuerpo)
}

const api = {
  name: 'api-simulada',
  configureServer(servidor) {
    servidor.middlewares.use(async (req, res, next) => {
      const url = new URL(req.url, 'http://simulador')
      if (!url.pathname.startsWith('/api/')) {
        // Toda ruta de navegación entrega la entrada del simulador (nunca la aplicación real).
        if (req.method === 'GET' && String(req.headers.accept).includes('text/html')) req.url = '/simulador/index.html'
        return next()
      }
      const ruta = url.pathname.slice(4)
      try {
        const encontrada = RUTAS.find(([metodo, patron]) => metodo === req.method && patron.test(ruta))
        if (encontrada == null) {
          process.stdout.write(`sin simular: ${req.method} ${ruta}\n`)
          return responder(res, 404, { ok: false, error: 'Esta función no está en el simulador.' })
        }
        const resultado = await encontrada[2]({ req, m: encontrada[1].exec(ruta), cuerpo: await leerCuerpo(req) })
        if (resultado?.binario) return responder(res, 200, resultado.binario, resultado.tipo)
        // `estado` numérico es el código HTTP simulado (las respuestas del servicio usan `estado` con texto).
        const { estado: codigo, ...resto } = resultado
        return typeof codigo === 'number' ? responder(res, codigo, resto) : responder(res, 200, resultado)
      } catch (error) {
        return responderErrorComoBackend(error, (codigo, cuerpo) => responder(res, codigo, cuerpo))
      }
    })
  },
}

const servidor = await createServer({
  configFile: false,
  root: raiz,
  server: { port: PUERTO, strictPort: true, host: 'localhost' },
  // Sin variables de .env.local: el simulador nunca apunta al backend real.
  envDir: false,
  define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/api') },
  plugins: [api, react(), tailwindcss()],
  resolve: { alias: { '@': resolve(raiz, 'src') } },
})
await servidor.listen()
process.stdout.write(`Simulador en http://localhost:${PUERTO}/  (${Object.keys(ESCENARIOS).length} facturas ficticias)\n`)
