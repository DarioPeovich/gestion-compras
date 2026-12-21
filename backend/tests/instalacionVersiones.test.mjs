// Buscar e instalar versiones PILOTO (documento 10, sección 21.4, 6B). Sin Docker ni GHCR reales: se simulan y se usa un .env temporal.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { crearEjecutor, escuchar } from '../../despliegue/ejecutor/ejecutor.mjs'
import { crearRegistro, IMAGEN } from '../../despliegue/ejecutor/ghcr.mjs'
import { crearInstalador } from '../../despliegue/ejecutor/instalacion.mjs'
import { crearAppCentral } from '../src/central/appCentral.js'
import { pedirEjecutor } from '../src/central/infraestructura.js'

const DIGEST = `sha256:${'a'.repeat(64)}`
const PEDIDO = { version: 'v2.0.0', digest: DIGEST }

const entorno = (t, { activas = false, distribucion = false, falla = null, versionInterna = 'v2.0.0', danarAlLevantar = false, escribir } = {}) => {
  const directorio = mkdtempSync(join(tmpdir(), 'ses-6b-'))
  t.after(() => rmSync(directorio, { recursive: true, force: true }))
  const archivoEnv = join(directorio, '.env')
  writeFileSync(archivoEnv, 'SES_POSTGRES_ADMIN_PASSWORD=secreto\nSES_A_VERSION=v1\nSES_B_VERSION=v0\nSES_CENTRAL_VERSION=v1\n')
  const comandos = []
  const locales = new Set(['ses-compras:v1', 'ses-compras:v0'])
  const enB = () => /^SES_B_VERSION=(.*)$/m.exec(readFileSync(archivoEnv, 'utf8'))[1]
  let levantada = 'v0'
  let registrada = 'v0'
  const cli = async (args, variables) => {
    comandos.push(args.join(' '))
    if (args[0] === 'image') {
      const referencia = args[2]
      if (referencia === `${IMAGEN}@${DIGEST}`) {
        return JSON.stringify([{ Id: 'sha256:nueva', Os: 'linux', Architecture: 'amd64', RepoDigests: [referencia], Config: { Labels: { 'org.opencontainers.image.version': 'v2.0.0', 'org.opencontainers.image.revision': 'abc' } } }])
      }
      if (locales.has(referencia)) return JSON.stringify([{ Id: referencia }])
      throw new Error('No such image')
    }
    if (args[0] === 'tag') { locales.add(args[2]); return '' }
    if (args[0] === 'run') return JSON.stringify({ version: versionInterna, commit: 'abc', sinCommit: false })
    if (args[0] === 'inspect') {
      const sana = !(falla === 'arranque' && levantada === 'v2.0.0')
      return JSON.stringify([{ State: { Status: sana ? 'running' : 'exited', Health: { Status: 'healthy' } }, Config: { Image: `ses-compras:${levantada}` } }])
    }
    if (args.includes('up')) {
      assert.equal(args.at(-1), 'ses-b')
      levantada = enB()
      if (danarAlLevantar && levantada === 'v2.0.0') {
        writeFileSync(archivoEnv, 'SES_POSTGRES_ADM')
        throw new Error('docker compose falló')
      }
      return ''
    }
    if (args.includes('ps')) return 'contenedor\n'
    assert.equal(variables.SES_A_VERSION, 'v1', 'el script corre con la imagen de SES Central')
    if (args.includes('estado')) {
      return JSON.stringify({
        instancias: [{ id: 'A', rol: 'ESTABLE' }, { id: 'B', rol: 'PILOTO', versionAprobada: distribucion ? 'v0' : null }],
        empresas: [{ razonSocial: 'Uno', instanciaId: 'A', activa: true }, { razonSocial: 'Dos', instanciaId: 'B', activa: activas }],
      })
    }
    const informe = JSON.stringify({ instancias: [{ instanciaId: 'B', anterior: registrada, version: levantada }] })
    if (args.includes('--execute')) {
      // «registro»: graba y después falla. «registro-caido»: además, ya no se puede volver a grabar.
      if (falla === 'registro-caido' && registrada === 'v2.0.0') throw new Error('ses_global no responde')
      const primera = registrada === 'v0'
      registrada = levantada
      if (primera && (falla === 'registro' || falla === 'registro-caido')) throw new Error('docker compose falló tras registrar')
    }
    return informe
  }
  let soltar = null
  const instalador = crearInstalador({
    cli, archivoEnv, directorioEstado: directorio, esperar: async () => {}, plazoInstanciaMs: 50, registrar: () => {}, escribir,
    registro: { digestDe: async () => DIGEST, autorizacionDocker: () => 'x' },
    descargar: async () => {
      if (falla === 'descarga') throw new Error('No se pudo descargar la imagen: denegado')
      if (falla === 'lenta') await new Promise((resolve) => { soltar = resolve })
    },
  })
  const env = () => readFileSync(archivoEnv, 'utf8')
  return { instalador, comandos, env, directorio, archivoEnv, soltar: () => soltar(), versiones: () => [levantada, registrada] }
}

const instalar = async (caso, pedido = PEDIDO) => {
  caso.instalador.iniciar(pedido)
  await caso.instalador.terminada
  return caso.instalador.consultar()
}

test('instala sólo en PILOTO, registra la versión y conserva el resto de .env', async (t) => {
  const caso = entorno(t)
  const original = caso.env()
  const resultado = await instalar(caso)
  assert.equal(resultado.estado, 'COMPLETADA', resultado.mensaje)
  assert.equal(caso.env(), original.replace('SES_B_VERSION=v0', 'SES_B_VERSION=v2.0.0'))
  assert.ok(caso.comandos.some((c) => c.endsWith('registrar --instancia B --execute')))
  assert.ok(!caso.comandos.some((c) => c.includes(' up ') && !c.endsWith('ses-b')))
  // El resultado sobrevive a un reinicio del ejecutor.
  assert.equal(JSON.parse(readFileSync(join(caso.directorio, 'operacion.json'), 'utf8')).estado, 'COMPLETADA')
})

for (const [nombre, opciones, mensaje] of [
  ['con empresas activas en PILOTO', { activas: true }, /empresas activas: Dos/],
  ['con una distribución en curso', { distribucion: true }, /distribución en curso/],
  ['si falla la descarga', { falla: 'descarga' }, /denegado/],
  ['si VERSION.json no coincide', { versionInterna: 'otra' }, /VERSION.json/],
]) {
  test(`no toca ninguna instancia ${nombre}`, async (t) => {
    const caso = entorno(t, opciones)
    const original = caso.env()
    const resultado = await instalar(caso)
    assert.equal(resultado.estado, 'FALLIDA')
    assert.match(resultado.mensaje, mensaje)
    assert.equal(caso.env(), original)
    assert.ok(!caso.comandos.some((c) => c.includes(' up ')))
  })
}

test('si la versión nueva no arranca, recupera la anterior', async (t) => {
  const caso = entorno(t, { falla: 'arranque' })
  const original = caso.env()
  const resultado = await instalar(caso)
  assert.equal(resultado.estado, 'FALLIDA')
  assert.match(resultado.mensaje, /Se recuperó la versión anterior \(v0\) en B/)
  assert.equal(caso.env(), original)
  assert.equal(caso.comandos.filter((c) => c.endsWith('up -d --no-deps ses-b')).length, 2)
})

test('la recuperación sólo se informa si la versión anterior quedó en ejecución y registrada', async (t) => {
  const caso = entorno(t, { falla: 'registro' })
  const resultado = await instalar(caso)
  assert.equal(resultado.estado, 'FALLIDA')
  assert.match(resultado.mensaje, /Se recuperó la versión anterior \(v0\) en B/)
  assert.deepEqual(caso.versiones(), ['v0', 'v0'])

  const sinRegistro = await instalar(entorno(t, { falla: 'registro-caido' }))
  assert.equal(sinRegistro.estado, 'REQUIERE_INTERVENCION')
  assert.doesNotMatch(sinRegistro.mensaje, /Se recuperó/)
})

test('un .env dañado se repone entero desde la copia; si no se puede, no se ejecuta nada más', async (t) => {
  const danado = entorno(t, { danarAlLevantar: true })
  const original = danado.env()
  assert.equal((await instalar(danado)).estado, 'FALLIDA')
  assert.equal(danado.env(), original)

  // La escritura se corta a la mitad (disco lleno): la primera vez, o también al reponer.
  const cortada = (veces) => (archivo, contenido) => {
    if (veces-- > 0) {
      writeFileSync(archivo, contenido.subarray(0, 10))
      throw new Error('ENOSPC')
    }
    writeFileSync(archivo, contenido)
  }
  const unaVez = entorno(t, { escribir: cortada(1) })
  assert.equal((await instalar(unaVez)).estado, 'FALLIDA')
  assert.equal(unaVez.env(), original)

  const siempre = entorno(t, { escribir: cortada(2) })
  const resultado = await instalar(siempre)
  assert.equal(resultado.estado, 'REQUIERE_INTERVENCION')
  assert.match(resultado.mensaje, /env\.anterior/)
  assert.ok(!siempre.comandos.some((c) => c.includes(' up ')))
  assert.equal(readFileSync(join(siempre.directorio, 'env.anterior'), 'utf8'), original)
})

test('rechaza instalaciones simultáneas y pedidos no admitidos', async (t) => {
  const caso = entorno(t, { falla: 'lenta' })
  for (const pedido of [{ version: 'latest', digest: DIGEST }, { version: 'v2;rm', digest: DIGEST }, { version: 'x-sin-commit', digest: DIGEST }, { version: 'v2.0.0', digest: 'otra/imagen' }, {}]) {
    assert.throws(() => caso.instalador.iniciar(pedido), /no válidos/)
  }
  caso.instalador.iniciar(PEDIDO)
  assert.throws(() => caso.instalador.iniciar(PEDIDO), /en curso/)
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setTimeout(resolve, 20))
  caso.soltar()
  await caso.instalador.terminada
  assert.equal(caso.instalador.consultar().estado, 'COMPLETADA')
})

test('una operación cortada por un reinicio del ejecutor queda para intervención, sin reintentar', async (t) => {
  const caso = entorno(t)
  writeFileSync(join(caso.directorio, 'operacion.json'), JSON.stringify({ estado: 'EN_CURSO', paso: 'Instalando en PILOTO', instancia: 'B', anterior: 'v0', pasos: [] }))
  const nuevo = crearInstalador({ directorioEstado: caso.directorio, archivoEnv: caso.archivoEnv, cli: async () => assert.fail('no debe actuar'), registrar: () => {} })
  assert.equal(nuevo.consultar().estado, 'REQUIERE_INTERVENCION')
})

test('el registro consulta sólo ghcr.io, con la credencial del servidor, y omite etiquetas no instalables', async (t) => {
  const directorio = mkdtempSync(join(tmpdir(), 'ses-ghcr-'))
  t.after(() => rmSync(directorio, { recursive: true, force: true }))
  const archivoCredencial = join(directorio, 'ghcr.token')
  writeFileSync(archivoCredencial, 'usuario:token-secreto\n')
  const urls = []
  const fetchImpl = async (url, opciones) => {
    urls.push(url)
    if (url.includes('/token')) {
      assert.equal(opciones.headers.authorization, `Basic ${Buffer.from('usuario:token-secreto').toString('base64')}`)
      return Response.json({ token: 't' })
    }
    if (url.includes('tags/list')) return Response.json({ tags: ['v1.2.0', 'latest', 'v1.10.0', 'x-sin-commit'] })
    return new Response(null, { headers: { 'docker-content-digest': DIGEST } })
  }
  const registro = crearRegistro({ archivoCredencial, fetchImpl })
  assert.deepEqual((await registro.listar()).map((v) => v.version), ['v1.10.0', 'v1.2.0'])
  assert.ok(urls.every((u) => u.startsWith('https://ghcr.io/')))
  await assert.rejects(crearRegistro({ archivoCredencial: join(directorio, 'no-esta'), fetchImpl }).listar(), /Falta la credencial/)
  await assert.rejects(crearRegistro({ archivoCredencial, fetchImpl: async () => new Response(null, { status: 401 }) }).listar(), /rechazó la credencial/)
})

test('desde SES Central sólo el Supervisor busca e instala, y sólo pasan versión y digest', async (t) => {
  const socketPath = process.platform === 'win32' ? `\\\\.\\pipe\\ses-6b-${process.pid}` : join(tmpdir(), `ses-6b-${process.pid}.sock`)
  const pedidos = []
  const ejecutor = crearEjecutor({
    registrar: () => {},
    registro: { listar: async () => [PEDIDO] },
    instalador: { consultar: () => null, iniciar: (p) => { pedidos.push(p); return { estado: 'EN_CURSO' } } },
  })
  await escuchar(ejecutor, socketPath)
  t.after(() => ejecutor.close())

  // El ejecutor rechaza por sí mismo un cuerpo con otros campos.
  assert.equal((await pedirEjecutor(socketPath, { method: 'POST', path: '/v1/instalar', cuerpo: { ...PEDIDO, imagen: 'otra' } })).status, 400)
  assert.equal((await pedirEjecutor(socketPath, { path: '/v1/instalar' })).status, 405)

  const sesiones = { supervisor: { rol: 'ADMIN_SES', empresaId: null }, operador: { rol: 'ADMIN_EMPRESA', empresaId: 'e' } }
  const autenticar = (req, res, next) => {
    req.auth = sesiones[req.headers.cookie]
    if (!req.auth) return res.status(401).json({ ok: false })
    next()
  }
  const env = { SES_FRONTEND_ORIGINS: 'http://localhost:4174', SES_INSTANCIA_A_URL: 'http://127.0.0.1:9', SES_EJECUTOR_SOCKET: socketPath }
  const app = createServer(crearAppCentral({ env, db: {}, autenticar, directorioFrontend: 'no-existe' }))
  await new Promise((resolve) => app.listen(0, resolve))
  t.after(() => app.close())
  const base = `http://127.0.0.1:${app.address().port}/api/admin`
  const enviar = (cookie, cuerpo) => fetch(`${base}/instalacion`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })

  for (const [cookie, status] of [['', 401], ['operador', 403]]) {
    assert.equal((await enviar(cookie, PEDIDO)).status, status)
    assert.equal((await fetch(`${base}/versiones`, { headers: { cookie } })).status, status)
  }
  assert.equal(pedidos.length, 0)
  const respuesta = await enviar('supervisor', { ...PEDIDO, comando: 'ls' })
  assert.equal(respuesta.status, 202)
  assert.deepEqual(pedidos, [PEDIDO])
  assert.deepEqual((await (await fetch(`${base}/versiones`, { headers: { cookie: 'supervisor' } })).json()).versiones, [{ ...PEDIDO, tipo: 'oficial' }])
})
