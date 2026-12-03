import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { crearMiddlewareAutenticacion } from '../src/middleware/autenticarRequest.js'
import { crearResolverContextoEmpresa } from '../src/middleware/resolverContextoEmpresa.js'
import { crearResolverPrismaEmpresa } from '../src/middleware/resolverPrismaEmpresa.js'
import { AuthError } from '../src/services/authService.js'

const ejecutarMiddleware = (middleware, req, res = {}) =>
  new Promise((resolve) => middleware(req, res, (error) => resolve(error)))

test('cadena documental rechaza ausencia de sesión con 401', async () => {
  const middleware = crearMiddlewareAutenticacion({
    autenticar: async () => { throw new AuthError('No autenticado', 401) },
  })
  const error = await ejecutarMiddleware(middleware, { headers: {} })
  assert.equal(error.status, 401)
})

test('cadena documental permite contexto empresarial activo y resuelve su Prisma', async () => {
  const empresaId = '11111111-1111-4111-8111-111111111111'
  const req = { headers: {} }
  const autenticar = crearMiddlewareAutenticacion({
    autenticar: async () => ({ usuarioId: 'usuario', empresaId, rol: 'USUARIO' }),
  })
  const contexto = crearResolverContextoEmpresa({
    db: {
      sesEmpresa: {
        findUnique: async () => ({
          id: empresaId,
          razonSocial: 'Empresa A',
          cuit: '20123456786',
          postgresDatabase: 'compras_a',
          windevApiUrl: 'http://windev-a.test',
          activa: true,
        }),
      },
    },
  })
  const prismaEmpresa = { tenant: 'A' }
  const resolverPrisma = crearResolverPrismaEmpresa({ obtenerPrisma: () => prismaEmpresa })

  assert.equal(await ejecutarMiddleware(autenticar, req), undefined)
  assert.equal(await ejecutarMiddleware(contexto, req), undefined)
  assert.equal(await ejecutarMiddleware(resolverPrisma, req), undefined)
  assert.equal(req.contextoEmpresa.empresaId, empresaId)
  assert.equal(req.prismaEmpresa, prismaEmpresa)
})

test('rutas documentales montan la cadena empresarial y no exponen filesystem', async () => {
  const [routes, index] = await Promise.all([
    readFile(new URL('../src/routes/documentosCompras.routes.js', import.meta.url), 'utf8'),
    readFile(new URL('../index.js', import.meta.url), 'utf8'),
  ])

  assert.match(routes, /router\.use\(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa, exigirOcrHabilitado\)/)
  assert.match(routes, /router\.post\('\/', procesarUploadDocumento, crear\)/)
  assert.match(routes, /router\.post\('\/captura-movil', procesarUploadCapturaMovil, crearDesdeCapturaMovil\)/)
  assert.match(routes, /router\.get\('\/:id\/pdf', abrirPdf\)/)
  assert.match(routes, /router\.post\('\/:id\/extraer', extraer\)/)
  assert.match(routes, /router\.get\('\/:id\/revision', obtenerRevision\)/)
  assert.match(routes, /router\.get\('\/:id\/reglas-economicas-proveedor\/:proveedorId', obtenerReglasEconomicasProveedor\)/)
  assert.match(routes, /router\.post\('\/:id\/confirmar-revision', confirmarRevision\)/)
  assert.match(routes, /router\.post\('\/:id\/evaluar-economia-revision', evaluarEconomiaRevision\)/)
  assert.match(routes, /router\.post\('\/:id\/sugerir-interpretacion-economica', sugerirInterpretacionEconomica\)/)
  assert.match(routes, /router\.get\('\/:id\/lineas\/:numeroLinea\/candidatos', obtenerCandidatos\)/)
  assert.match(routes, /router\.delete\('\/:id', eliminar\)/)
  assert.match(index, /app\.use\('\/api\/documentos-compras', documentosComprasRouter\)/)
  assert.doesNotMatch(index, /express\.static/)
  assert.doesNotMatch(routes, /storageKey|empresaId|postgresDatabase/)
})
