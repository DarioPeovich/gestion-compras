// Entorno de la validación integral E2E (Etapa 8, docs/01-Backend/11-…). Levanta el backend REAL (index.js, en modo producción) en uno o dos
// procesos, sobre bases PostgreSQL DESCARTABLES (una global y dos empresas), con WinDev/HFSQL y OpenAI SIMULADOS en un servidor local. Los procesos
// del backend no pueden abrir conexiones fuera de la máquina (soloRedLocal.mjs) y no leen backend/.env: reciben toda su configuración desde aquí.
// Sólo crea y destruye bases cuyo nombre empieza con «ses_e2e8_».

import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { PrismaClient } from '@prisma/client'

import { PrismaClient as PrismaGlobal } from '../../generated/prisma-global/index.js'
import { VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { generarPasswordHash } from '../../src/utils/password.js'

export const RAIZ_BACKEND = join(import.meta.dirname, '..', '..')
const GUARDIA = pathToFileURL(join(import.meta.dirname, 'soloRedLocal.mjs')).href
export const BASES = Object.freeze({ global: 'ses_e2e8_global', a: 'ses_e2e8_a', b: 'ses_e2e8_b' })
export const CLAVE_PRUEBA = 'Clave-de-prueba-E2E-8'
export const PROVEEDOR = Object.freeze({ id: 7, hfsqlId: 555, cuit: '30715770810', razonSocial: 'DISTRIBUIDORA E2E S.A.' })
export const ARTICULOS = Object.freeze({
  7001: { descripcion: 'ALFAJOR TRIPLE 70G', codigo: 'P-100', codBarras: '7790000070017' },
  7002: { descripcion: 'GASEOSA COLA 1.5L', codigo: 'P-200', codBarras: '7790000070024' },
  7003: { descripcion: 'ALFAJOR TRIPLE SIN CARGO', codigo: 'P-300', codBarras: '7790000070031' },
})

// Factura sintética: dos artículos con IVA 21 % (uno con impuesto interno), uno bonificado sin cargo y una percepción de IVA en el pie.
const LINEAS = [
  { n: 1, codigo: 'P-100', descripcion: 'ALFAJOR TRIPLE 70G', cantidad: '10', precio: '100.00', total: '1000.00', articulo: 7001, interno: '0' },
  { n: 2, codigo: 'P-200', descripcion: 'GASEOSA COLA 1.5L', cantidad: '5', precio: '200.00', total: '1000.00', articulo: 7002, interno: '50.00' },
  { n: 3, codigo: 'P-300', descripcion: 'ALFAJOR TRIPLE SIN CARGO', cantidad: '2', precio: '0.00', total: '0.00', articulo: 7003, interno: '0' },
]
export const TOTAL_FACTURA = '2530.00'

const impreso = (decimal) => decimal.replace('.', ',')
export const respuestaOcr = ({ numero = '00000101' } = {}) => ({
  version: 'OCR_LIVIANO_2',
  proveedor: { razonSocial: PROVEEDOR.razonSocial, cuit: '30-71577081-0' },
  comprobante: { categoria: 'FACTURA', letra: 'A', puntoVenta: '0004', numero, fechaEmision: '01/12/2026', moneda: null },
  columnas: ['CODIGO', 'DESCRIPCION', 'CANTIDAD', 'PRECIO', 'IMPORTE'].map((encabezado, i) => ({ orden: i + 1, encabezado, grupo: null })),
  renglones: LINEAS.map((l) => ({
    numeroLinea: l.n, tipoLinea: 'ARTICULO', codigo: l.codigo, descripcion: l.descripcion, unidad: null,
    cantidad: { valor: l.cantidad, valorDecimal: l.cantidad },
    celdas: [
      [l.codigo, null], [l.descripcion, null], [l.cantidad, l.cantidad], [impreso(l.precio), l.precio], [impreso(l.total), l.total],
    ].map(([valor, valorDecimal], i) => ({ orden: i + 1, valor, valorDecimal })),
  })),
  pie: { conceptos: [
    ['NETO GRAVADO', '2000.00', 'SUBTOTAL', null], ['I.V.A. 21 %', '420.00', 'IVA', '21 %'], ['IMP. INTERNOS', '50.00', 'IMPUESTO_INTERNO', null],
    ['PERCEPCION I.V.A.', '60.00', 'PERCEPCION', null], ['TOTAL', TOTAL_FACTURA, 'TOTAL', null],
  ].map(([etiqueta, valor, clase, alicuota], i) => ({ orden: i + 1, etiqueta, valor: impreso(valor), valorDecimal: valor, clase, alicuota })) },
  advertencias: [],
})

const fiscal = (importe) => ({ importe, origen: 'OBSERVADO' })
const renglonTerra = (l) => ({
  numeroLinea: l.n, tipoRenglon: 'ARTICULO', articuloSesId: l.articulo, cantidadFisica: l.cantidad,
  costoUnitarioFisico: l.precio, netoLinea: l.total, impuestoInterno: l.interno, importesDocumentales: [], explicacion: 'simulado', incertidumbres: [],
  fiscalLinea: {
    iva: { alicuota: '21', base: l.total, importe: (Number(l.total) * 0.21).toFixed(2), origen: 'OBSERVADO' },
    iclItc: fiscal('0'), idc: fiscal('0'), otroImpuestoInterno: fiscal(l.interno), evidencia: 'simulado',
  },
  alternativasCantidad: null,
})
const conceptoPie = (ordenAparicion, etiqueta, clase, importe, extra = {}) => ({
  ordenAparicion, etiqueta, clase, alicuota: null, base: null, importe, origenImporte: 'OBSERVADO', tratamiento: 'REGISTRAR',
  relacionConRenglones: 'SIN_RELACION', importeEnRenglones: null, evidencia: 'pie', ...extra,
})
export const respuestaTerra = () => ({
  version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1,
  renglones: LINEAS.map(renglonTerra),
  pieFiscal: {
    totalImpreso: TOTAL_FACTURA, origenTotal: 'OBSERVADO', incertidumbres: [],
    conceptos: [
      conceptoPie(1, 'NETO GRAVADO', 'NETO_GRAVADO', '2000.00'),
      conceptoPie(2, 'I.V.A. 21 %', 'IVA', '420.00', { alicuota: '21', base: '2000.00' }),
      conceptoPie(3, 'IMP. INTERNOS', 'IMPUESTO_INTERNO', '50.00', { relacionConRenglones: 'INCLUIDO_EN_RENGLONES', importeEnRenglones: '50.00' }),
      conceptoPie(4, 'PERCEPCION I.V.A.', 'PERCEPCION_IVA', '60.00'),
      conceptoPie(5, 'TOTAL', 'TOTAL', TOTAL_FACTURA, { tratamiento: 'NO_REGISTRAR' }),
    ],
  },
  observaciones: [],
  resultadoFiscal: {
    netos: { gravado: '2000.00', noGravado: null, exento: null, sumaNetosRenglones: '2000.00', origen: 'OBSERVADO' },
    ivaPorAlicuota: [{ alicuota: '21', base: '2000.00', importe: '420.00', origen: 'OBSERVADO', evidencia: 'pie' }],
    impuestosInternos: {
      iclItc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' }, idc: { importe: '0', importeEnRenglones: '0', origen: 'INFERIDO' },
      otros: { importe: '50.00', importeEnRenglones: '50.00', origen: 'OBSERVADO' },
    },
    percepciones: [{ clase: 'PERCEPCION_IVA', etiqueta: 'PERCEPCION I.V.A.', importe: '60.00', origen: 'OBSERVADO', evidencia: 'pie', numeroLineaOrigen: null }],
    total: { importe: TOTAL_FACTURA, origen: 'OBSERVADO' },
    representacionesRepetidas: [], conciliacion: { totalComponentes: TOTAL_FACTURA, diferenciaConTotal: '0.00', diferenciasDocumentales: [] }, incertidumbres: [],
  },
})

// PDF mínimo y válido de una página (cada llamada con `marca` distinta produce otro hash).
export const pdfDePrueba = (marca = 'a') => {
  const objetos = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>']
  let pdf = `%PDF-1.4\n% ${marca}\n`
  const posiciones = objetos.map((cuerpo, i) => {
    const posicion = pdf.length
    pdf += `${i + 1} 0 obj\n${cuerpo}\nendobj\n`
    return posicion
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posiciones.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

// ───────────────────────── WinDev/HFSQL y OpenAI simulados ─────────────────────────
const leerCuerpo = async (req) => {
  const partes = []
  for await (const parte of req) partes.push(parte)
  return Buffer.concat(partes).toString('utf8')
}

const crearSimuladores = () => {
  const estado = {
    vinculos: {}, // por empresa: UUID vinculados en WinDev; la posición + 1 es el UserID
    llamadas: [], // { servicio, metodo, ruta, empresa, cuerpo }
    desconocidas: [],
    operaciones: new Map(), // operacionID → respuesta aplicada
    relaciones: new Map(), // `${empresa}|${proveedor}|${articulo}` → { codigo, pack }
    modoStock: 'APLICADA', // APLICADA | ERROR | SIN_RESPUESTA
    numeroOcr: '00000101',
    demoraTerraMs: 0,
    fallaTerra: false,
    alConsultarTerra: null,
  }
  const ficha = (empresa, proveedor, articulo) => {
    const dato = ARTICULOS[articulo]
    if (!dato) return null
    const relacion = estado.relaciones.get(`${empresa}|${proveedor}|${articulo}`)
    return {
      articulos_id: Number(articulo), descripcion: dato.descripcion, cod_barras: dato.codBarras, cod_auxiliar: '', rubro: 'Minimercado', sub_rubro: 'Varios',
      rubro_id: 3, sub_rubro_id: 37, es_combustible: false, IvaTiposID: 3, aFIPIvaID: 5, alicuota_iva: 21, precio_costo: 100, pack_cantidad: 0,
      imp_interno_monto: 0, imp_transf_comb: 0, imp_dioxido_carbono: 0, imp_interno_tipo: 0, imp_interno_alicuota: 0, utilidad1: 30, utilidad2: 0,
      utilidad3: 0, utilidad4: 0, utilidad5: 0, monedas_id: 1, signo_monetario: '$', flia_precios_id: 0, precio_costo_proveedor: 100,
      fecha_ultima_compra: '2026-11-01', artic_proveed_id: relacion?.codigo ?? '', pack_compra: relacion?.pack ?? 0, relacion_existe: relacion != null,
    }
  }

  const windev = (empresa, metodo, ruta, cuerpo) => {
    const [recurso, ...resto] = ruta
    if (recurso === 'status') return { ok: true, servicio: 'apicompras', estado: 'ACTIVO', database: { estado: 'ACTIVA' } }
    if (recurso === 'iva-tipos') return [{ IvaTiposID: 3, ivaTiposID: 3, descripcion: 'IVA 21%', alicuota: 21, aFIPIvaID: 5 }, { IvaTiposID: 4, ivaTiposID: 4, descripcion: 'IVA 10,5%', alicuota: 10.5, aFIPIvaID: 4 }]
    if (recurso === 'tributos') {
      return [[5, 'Impuestos internos', 'IMPINT'], [6, 'Percepción de IVA', 'PERCIVA']].map(([id, tributoNombre, tributoNombreAbrev]) => ({
        tributosSubTablaID: id, tributosTablaID: 1, tributoNombre, tributoNombreAbrev, tributoAfipId: null, tributoTablaDescripcion: 'Nacionales',
      }))
    }
    if (recurso === 'tributos-roles') return [{ tributosRolesID: 1, nombre: 'Impuesto' }, { tributosRolesID: 2, nombre: 'Percepción' }]
    if (recurso === 'sucursales') return resto[0] === 'depositos' ? [{ depositos_id: 1, depositosID: 1, nombre: 'Depósito E2E', descripcion: 'Depósito E2E' }] : [{ sucursales_id: 1, sucursalesID: 1, nombre: 'Casa central', descripcion: 'Casa central' }]
    if (recurso === 'operaciones') return estado.operaciones.get(resto[0]) ?? { ok: false, operacionID: resto[0], estado: 'NO_ENCONTRADA', encontrada: false }
    if (recurso === 'comprobantes' && resto[0] === 'actualizar-articulos-stock' && metodo === 'POST') {
      if (estado.modoStock === 'ERROR') return { ok: false, operacionID: cuerpo.operacionID, estado: 'ERROR', error: 'Rechazo simulado de WinDev' }
      const respuesta = { ok: true, operacionID: cuerpo.operacionID, estado: 'APLICADA', stockMovId: cuerpo.actualizarStock ? 1 : 0, itemsStockProcesados: cuerpo.actualizarStock ? cuerpo.items.length : 0 }
      if (estado.modoStock === 'SIN_RESPUESTA') return null
      estado.operaciones.set(cuerpo.operacionID, respuesta)
      return respuesta
    }
    if (recurso === 'stock' && resto[0] === 'actualizar' && metodo === 'POST') { // remitos
      const respuesta = { ok: true, operacionID: cuerpo.operacionID, estado: 'APLICADA' }
      estado.operaciones.set(cuerpo.operacionID, respuesta)
      return respuesta
    }
    if (recurso === 'articulos-proveedores' && resto[0] === 'actualizar') {
      for (const item of cuerpo.items) {
        const clave = `${empresa}|${item.proveedoresID}|${item.articulosID}`
        const previa = estado.relaciones.get(clave)
        estado.relaciones.set(clave, { codigo: item.codigoProveedor ?? previa?.codigo ?? '', pack: item.packCompra ?? previa?.pack ?? 0 })
      }
      return { ok: true, procesados: cuerpo.items.length }
    }
    if (recurso === 'articulos') {
      const [modo, proveedor, valor] = resto
      if (modo === 'por-id' || modo === 'por-codigo-ses') return [ficha(empresa, proveedor, valor)].filter(Boolean)
      if (modo === 'por-proveedor') return Object.keys(ARTICULOS).filter((id) => estado.relaciones.get(`${empresa}|${proveedor}|${id}`)?.codigo === decodeURIComponent(valor)).map((id) => ficha(empresa, proveedor, id))
      if (modo === 'por-codigo-barras') return Object.keys(ARTICULOS).filter((id) => ARTICULOS[id].codBarras === valor).map((id) => ficha(empresa, proveedor, id))
      if (modo === 'por-descripcion') return Object.keys(ARTICULOS).map((id) => ficha(empresa, proveedor, id))
    }
    return undefined
  }

  const openai = async (cuerpo) => {
    const esOcr = cuerpo?.text?.format?.name === 'ocr_liviano_terra_2'
    if (!esOcr) {
      if (estado.alConsultarTerra) await estado.alConsultarTerra()
      if (estado.demoraTerraMs > 0) await new Promise((r) => setTimeout(r, estado.demoraTerraMs))
      if (estado.fallaTerra) return { status: 500, body: { error: { message: 'Falla simulada de Terra', type: 'server_error' } } }
    }
    const json = esOcr ? respuestaOcr({ numero: estado.numeroOcr }) : respuestaTerra()
    return {
      status: 200,
      body: {
        id: `resp_simulada_${estado.llamadas.length}`, object: 'response', created_at: Math.floor(Date.now() / 1000), status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' },
        output: [{ id: 'msg_simulado', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: JSON.stringify(json), annotations: [] }] }],
        usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
      },
    }
  }

  const servidor = createServer(async (req, res) => {
    const enviar = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
    try {
      const url = new URL(req.url, 'http://127.0.0.1')
      const texto = await leerCuerpo(req)
      const cuerpo = texto ? JSON.parse(texto) : null
      if (url.pathname.startsWith('/openai/')) {
        const tipo = cuerpo?.text?.format?.name ?? null
        estado.llamadas.push({ servicio: 'openai', metodo: req.method, ruta: url.pathname, formato: tipo })
        const r = await openai(cuerpo)
        return enviar(r.status, r.body)
      }
      const [empresa, prefijo, ...ruta] = url.pathname.split('/').filter(Boolean)
      // Consulta de usuarios que hace el ingreso (documento 12, I5); no cuenta como llamada de la operación.
      if (prefijo === 'apicompras' && ruta[0] === 'usuarios' && req.method === 'GET') {
        return enviar(200, { ok: true, usuarios: (estado.vinculos[empresa] ?? []).map((idExternal, i) => ({ userID: i + 1, login: `gw${i + 1}`, apellido: 'E2E', nombre: 'Operador', idExternal })) })
      }
      if (prefijo === 'apicompras') {
        estado.llamadas.push({ servicio: 'windev', metodo: req.method, ruta: url.pathname, empresa, cuerpo })
        const r = windev(empresa, req.method, ruta, cuerpo)
        if (r === null) return req.socket.destroy() // WinDev no responde: respuesta perdida
        if (r !== undefined) return enviar(200, r)
      }
      estado.desconocidas.push(`${req.method} ${url.pathname}`)
      return enviar(404, { error: 'ruta no simulada' })
    } catch (error) {
      estado.desconocidas.push(`error: ${error.message}`)
      return enviar(500, { error: error.message })
    }
  })
  return { estado, servidor }
}

// ───────────────────────── bases, semillas y procesos del backend ─────────────────────────
export const crearEntorno = async ({ puertoSimuladores = 3912, puertosBackend = [3911, 3913], origenFrontend = 'http://localhost:3910', registrarSalida = () => {} } = {}) => {
  assert.ok(process.env.DATABASE_URL, 'requiere DATABASE_URL (sólo se usa su servidor; las bases son propias y descartables)')
  const servidorPg = new URL(process.env.DATABASE_URL)
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(servidorPg.hostname), 'la validación E2E sólo se ejecuta contra un PostgreSQL local')
  const urlDe = (nombre) => { const url = new URL(servidorPg); url.pathname = `/${nombre}`; return url.toString() }
  const temporal = mkdtempSync(join(tmpdir(), 'ses-e2e8-'))
  const directorios = Object.fromEntries(['documentos', 'logs', 'laboratorio', 'cwd'].map((d) => [d, join(temporal, d)]))
  Object.values(directorios).forEach((d) => mkdirSync(d))

  const admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
  const crearBase = async (nombre) => {
    assert.match(nombre, /^ses_e2e8_/)
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${nombre}"`)
  }
  const borrarBase = async (nombre) => {
    assert.match(nombre, /^ses_e2e8_/)
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
  }
  const migrar = (nombre, { schema = join(RAIZ_BACKEND, 'prisma', 'schema.prisma'), variable = 'DATABASE_URL' } = {}) => {
    assert.match(nombre, /^ses_e2e8_/)
    const r = spawnSync(process.execPath, [join(RAIZ_BACKEND, 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'deploy', '--schema', schema], {
      cwd: RAIZ_BACKEND, env: { ...process.env, [variable]: urlDe(nombre) }, encoding: 'utf8',
    })
    assert.equal(r.status, 0, `migrate deploy sobre ${nombre} falló: ${(r.stdout ?? '').slice(-800)} ${(r.stderr ?? '').slice(-800)}`)
    return r.stdout
  }

  const simuladores = crearSimuladores()
  await new Promise((resolve) => simuladores.servidor.listen(puertoSimuladores, '127.0.0.1', resolve))
  const urlSimuladores = `http://127.0.0.1:${puertoSimuladores}`

  for (const nombre of Object.values(BASES)) await crearBase(nombre)
  migrar(BASES.global, { schema: join(RAIZ_BACKEND, 'prisma', 'global', 'schema.prisma'), variable: 'SES_GLOBAL_DATABASE_URL' })
  migrar(BASES.a)
  migrar(BASES.b)

  const global = new PrismaGlobal({ datasources: { db: { url: urlDe(BASES.global) } } })
  const dbs = { a: new PrismaClient({ datasources: { db: { url: urlDe(BASES.a) } } }), b: new PrismaClient({ datasources: { db: { url: urlDe(BASES.b) } } }) }
  const passwordHash = await generarPasswordHash(CLAVE_PRUEBA)
  const empresas = {}
  for (const [clave, cuit] of [['a', '30000000001'], ['b', '30000000002']]) {
    empresas[clave] = await global.sesEmpresa.create({ data: { razonSocial: `Empresa E2E ${clave.toUpperCase()}`, cuit, postgresDatabase: BASES[clave], windevApiUrl: `${urlSimuladores}/${clave}` } })
    const operador = await global.sesUsuario.create({ data: { login: `operador-${clave}`, passwordHash, empresaId: empresas[clave].id, rol: 'ADMIN_EMPRESA', windevUserId: 1, apellido: 'E2E', nombre: `Operador ${clave}` } })
    simuladores.estado.vinculos[clave] = [operador.id]
    const db = dbs[clave]
    await db.compras_parametros.upsert({ where: { clave: 'ocr.habilitado' }, create: { clave: 'ocr.habilitado', valor: true }, update: { valor: true } })
    await db.compras_proveedores.create({ data: { id: PROVEEDOR.id, hfsql_proveedores_id: PROVEEDOR.hfsqlId, razon_social: PROVEEDOR.razonSocial, cuit: PROVEEDOR.cuit } })
    await db.compras_tributos_destino_empresa.create({ data: { destino: 'IMP_INTERNO', tributo_ses_id: 5, tributos_roles_id: 1 } })
  }

  const entornoBackend = (puerto, extra) => ({
    // Sólo lo que el sistema operativo necesita; ninguna variable propia del proyecto se hereda.
    ...Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'HOME'].filter((k) => process.env[k]).map((k) => [k, process.env[k]])),
    NODE_ENV: 'production', PORT: String(puerto), DATABASE_URL: urlDe(BASES.a), SES_GLOBAL_DATABASE_URL: urlDe(BASES.global),
    WINDEV_API_URL: `${urlSimuladores}/a`, SES_FRONTEND_ORIGIN: origenFrontend, SES_FRONTEND_ORIGINS: origenFrontend, SES_AUTH_COOKIE_SECURE: 'false',
    SES_DOCUMENT_STORAGE_ROOT: directorios.documentos, SES_LOG_DIR: directorios.logs, SES_LAB_RESULTADOS_DIR: directorios.laboratorio,
    OPENAI_API_KEY: 'clave-simulada-sin-valor', OPENAI_BASE_URL: `${urlSimuladores}/openai/v1`, OPENAI_DOCUMENT_MODEL: '', OPENAI_DOCUMENT_TIMEOUT_MS: '30000',
    SES_OCR_MOTOR: '', SES_OCR_LIVIANO_MAX_REINTENTOS: '0', SES_CONSULTA_IA_OPERATIVA_HABILITADA: 'true', SES_RESERVA_DOCUMENTO_EXIGIDA: 'true',
    // Banderas experimentales ENCENDIDAS a propósito: en producción deben ignorarse.
    SES_LABORATORIO_IA_HABILITADO: 'true', SES_LABORATORIO_IA_CONSULTA_HABILITADA: 'true',
    SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS: '', SES_PIE_V2_EMPRESAS_HABILITADAS: '', SES_REVIEW_V3_ECONOMIA_HABILITADO: 'false',
    SES_LAB2_USD_MILLON_TOKENS_ENTRADA: '', SES_LAB2_USD_MILLON_TOKENS_SALIDA: '',
    ...extra,
  })

  const procesos = new Map()
  const iniciarBackend = async (puerto, { raiz = RAIZ_BACKEND, extra = {} } = {}) => {
    const proceso = spawn(process.execPath, ['--import', GUARDIA, join(raiz, 'index.js')], { cwd: directorios.cwd, env: entornoBackend(puerto, extra), stdio: ['ignore', 'pipe', 'pipe'] })
    const salida = []
    for (const flujo of [proceso.stdout, proceso.stderr]) flujo.on('data', (d) => { salida.push(String(d)); registrarSalida(puerto, String(d)) })
    procesos.set(puerto, { proceso, salida })
    for (let i = 0; i < 150; i += 1) {
      if (proceso.exitCode != null) break
      try { await fetch(`http://localhost:${puerto}/api/status`); return salida } catch { await new Promise((r) => setTimeout(r, 100)) }
    }
    throw new Error(`el backend del puerto ${puerto} no arrancó: ${salida.join('').slice(-1500)}`)
  }
  const detenerBackend = async (puerto) => {
    const actual = procesos.get(puerto)
    if (!actual) return
    procesos.delete(puerto)
    if (actual.proceso.exitCode != null) return
    const fin = new Promise((resolve) => actual.proceso.once('exit', resolve))
    actual.proceso.kill()
    await fin
  }
  for (const puerto of puertosBackend) await iniciarBackend(puerto)

  const detener = async () => {
    for (const puerto of [...procesos.keys()]) await detenerBackend(puerto)
    simuladores.servidor.closeAllConnections()
    await new Promise((resolve) => simuladores.servidor.close(resolve))
    await Promise.all([global.$disconnect(), dbs.a.$disconnect(), dbs.b.$disconnect()])
    for (const nombre of Object.values(BASES)) await borrarBase(nombre)
    await admin.$disconnect()
    rmSync(temporal, { recursive: true, force: true })
  }

  return {
    backends: puertosBackend.map((puerto) => `http://localhost:${puerto}`), puertosBackend, dbs, global, empresas, directorios, urlDe, admin,
    simulado: simuladores.estado, crearBase, borrarBase, migrar, iniciarBackend, detenerBackend, procesos, detener,
  }
}

// Cliente HTTP con la cookie de sesión y la reserva de la factura, como el navegador.
export const crearCliente = async (base, login) => {
  const respuesta = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login, password: CLAVE_PRUEBA }) })
  assert.equal(respuesta.status, 200, `login de ${login}: ${respuesta.status} ${await respuesta.clone().text()}`)
  const cookie = respuesta.headers.get('set-cookie').split(';')[0]
  const pedir = async (metodo, ruta, { cuerpo, reserva, formulario, en = base } = {}) => {
    const cabeceras = { cookie }
    if (cuerpo !== undefined) cabeceras['content-type'] = 'application/json'
    if (reserva) { cabeceras['x-reserva-token'] = reserva.token; cabeceras['x-reserva-instancia'] = reserva.instanciaId }
    const r = await fetch(`${en}/api${ruta}`, { method: metodo, headers: cabeceras, body: formulario ?? (cuerpo === undefined ? undefined : JSON.stringify(cuerpo)) })
    const texto = await r.text()
    let json = null
    try { json = JSON.parse(texto) } catch { /* respuesta no JSON */ }
    return { status: r.status, json, texto }
  }
  return { base, cookie, pedir }
}

// Recorrido operativo por HTTP hasta la interpretación económica: carga, reserva, OCR, vinculación de los renglones (Preparación) y consulta a Terra.
let secuencia = 0
export const prepararFactura = async (entorno, cliente, { procesar = true } = {}) => {
  secuencia += 1
  entorno.simulado.numeroOcr = String(100 + secuencia).padStart(8, '0')
  const formulario = new FormData()
  formulario.set('archivo', new Blob([pdfDePrueba(`factura-${secuencia}-${Date.now()}`)], { type: 'application/pdf' }), `factura-${secuencia}.pdf`)
  const alta = await cliente.pedir('POST', '/documentos-compras', { formulario })
  assert.equal(alta.status, 201, alta.texto)
  const documentoId = alta.json.documento.id
  const reserva = await adquirirReserva(cliente, documentoId)
  const ocr = await cliente.pedir('POST', `/documentos-compras/${documentoId}/extraer`, { reserva })
  assert.equal(ocr.status, 200, ocr.texto)
  for (const [linea, articuloId] of [[1, 7001], [2, 7002], [3, 7003]]) {
    const r = await cliente.pedir('POST', `/matching-operativo/documentos/${documentoId}/renglones/${linea}/confirmacion`, { reserva, cuerpo: { articuloId } })
    assert.equal(r.status, 200, r.texto)
  }
  if (!procesar) return { documentoId, reserva }
  const terra = await cliente.pedir('POST', `/matching-operativo/documentos/${documentoId}/procesar`, { reserva, cuerpo: {} })
  assert.equal(terra.status, 200, terra.texto)
  return { documentoId, reserva, ejecucionId: terra.json.ejecucionId }
}

export const adquirirReserva = async (cliente, documentoId, instanciaId = 'pestana-e2e-0001') => {
  const r = await cliente.pedir('POST', `/reservas-documento/${documentoId}`, { cuerpo: { instanciaId } })
  assert.equal(r.status, 200, r.texto)
  return { token: r.json.reserva.token, instanciaId: r.json.reserva.instanciaId ?? instanciaId }
}

export const liberarReserva = (cliente, documentoId, reserva) => cliente.pedir('POST', `/reservas-documento/${documentoId}/liberacion`, { cuerpo: reserva, reserva })

// ───────────── cuerpos de confirmación y registro: la misma forma que envía el navegador (capturada en el recorrido de interfaz de la Etapa 8) ─────────────
export const cuerpoReviewEconomico = () => ({
  decisiones: { tributos: { 'labo2:fiscal-percepcion-0': { tributoSesId: '6', tributosRolesID: '2' } }, totalCalculadoConfirmado: false },
  proveedorId: PROVEEDOR.id, correcciones: {},
})

export const cuerpoRevisionDocumental = async (db, documentoId) => {
  const documento = await db.compras_documentos.findUnique({ where: { id: documentoId } })
  const datos = structuredClone(documento.datos_json)
  delete datos.resultadoRevision
  const articulos = [7001, 7002, 7003]
  datos.lineas = datos.lineas.map((linea, i) => ({
    ...linea,
    resolucionArticulo: { estado: 'RESUELTO', articuloId: articulos[i], codigoSes: String(articulos[i]), descripcionSes: ARTICULOS[articulos[i]].descripcion, esCombustible: false, origenMatch: 'SELECCION_OPERADOR' },
    actualizacionArticuloProveedor: { actualizarCodigoProveedor: false },
  }))
  datos.proveedorResuelto = { estado: 'RESUELTO', proveedorId: PROVEEDOR.id }
  datos.tipoDocumento = { ...datos.tipoDocumento, estadoResolucion: 'RESUELTO', codigoSesResuelto: 'FacCmp_A' }
  datos.resolucionesPieFactura = [{ claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null }]
  return {
    updatedAt: documento.updated_at.toISOString(),
    datos,
    tipoConfirmado: { tipoId: 1, codigoSes: 'FacCmp_A' },
    proveedorConfirmado: { proveedorId: PROVEEDOR.id },
    articulosConfirmados: articulos.map((articuloId, i) => ({ numeroLinea: i + 1, articuloId, origenSeleccion: 'BUSQUEDA_MANUAL', reemplazoMappingAceptado: false, resolucionCantidad: null, esCombustible: false })),
    salidaRevision: { estado: 'CONTINGENCIA', motivosContingencia: ['LABORATORIO_2'] },
  }
}

const itemRegistro = (articuloId, cantidad, costo, importe, iva, internoLinea, internoUnitario, actualizarCosto) => ({
  hfsql_articulos_id: articuloId, articulo_codigo: ARTICULOS[articuloId].codBarras, articulo_descrip: ARTICULOS[articuloId].descripcion, cantidad, precio_costo: costo,
  ajuste_precision_neto: '0.000000', importe_linea: importe, iva_tipo_id: '3', alicuota_iva: 21, importe_iva: iva, importe_icl: 0, importe_idc: 0,
  importe_imp_interno: internoLinea, es_combustible: false, icl_unit: 0, idc_unit: 0, imp_interno_monto: internoUnitario, actualizar_costo: actualizarCosto,
  codigo_proveedor: ARTICULOS[articuloId].codigo, actualizar_codigo_proveedor: false,
})

export const cuerpoRegistro = async (db, documentoId, { conStock = true } = {}) => {
  const documento = await db.compras_documentos.findUnique({ where: { id: documentoId } })
  return {
    netos_fiscales: { no_gravado: 0, exento: 0 }, comprobante_tipo_id: 1, proveedor_id: PROVEEDOR.id, punto_venta: 4, numero_comprobante: Number(documento.datos_json.encabezado.numero),
    fecha: '2026-12-01', fecha_vto: '2026-12-01', periodo_fiscal: '12/2026', subtotal: 2000, total: 2530, observaciones: null, usuario_id: 1, usuario_nombre: 'Operador',
    items: [itemRegistro(7001, 10, 100, 1000, 210, 0, 0, true), itemRegistro(7002, 5, 200, 1000, 210, 50, 10, true), itemRegistro(7003, 2, 0, 0, 0, 0, 0, false)],
    tributos: [{ tributo_id: 6, tributos_roles_id: 2, importe: 60 }],
    iva_detalle_manual: [{ iva_tipo_id: '3', alicuota: 21, base_imponible: 2000, importe_iva: 420 }],
    pie_otros: { icl: 0, idc: 0, imp_interno: 50, iibb: 0, munic: 0 }, modo_ingreso: 'detallado',
    actualizar_stock: conStock, deposito_id: conStock ? 1 : null, remitos_ids: [], documento_id: documentoId,
  }
}

// Confirmación del Review (económica en PostgreSQL y, después, documental), como «Continuar al ingreso».
export const confirmarFactura = async (entorno, cliente, factura, { en, db = entorno.dbs.a, documental = true, circuito = 'matching-operativo' } = {}) => {
  const { documentoId, reserva, ejecucionId } = factura
  const economica = await cliente.pedir('PUT', `/${circuito}/documentos/${documentoId}/ejecuciones/${ejecucionId}/confirmacion-review`, { reserva, cuerpo: cuerpoReviewEconomico(), en })
  assert.equal(economica.status, 200, economica.texto)
  if (!documental) return
  const r = await cliente.pedir('POST', `/documentos-compras/${documentoId}/confirmar-revision`, { reserva, cuerpo: await cuerpoRevisionDocumental(db, documentoId), en })
  assert.equal(r.status, 200, r.texto)
}
