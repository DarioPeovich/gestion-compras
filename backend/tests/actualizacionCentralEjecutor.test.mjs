// Actualización de SES Central desde su administración (documento 10, sección 21.9, 6D.3). Sin Docker, GHCR ni Central reales: se simulan con un .env temporal,
// el control de operaciones y la admisión REALES del ejecutor, y una Central simulada que consulta su admisión como la verdadera.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { crearActualizadorCentral, reemplazarVersion } from '../../despliegue/ejecutor/actualizacionCentral.mjs'
import { crearAdmision } from '../../despliegue/ejecutor/admision.mjs'
import { IMAGEN } from '../../despliegue/ejecutor/ghcr.mjs'
import { crearControl, PROTOCOLO } from '../../despliegue/ejecutor/operaciones.mjs'

const DIGEST = `sha256:${'b'.repeat(64)}`
const PEDIDO = { version: 'central-v2.0.0', digest: DIGEST }
const ENV_ORIGINAL = 'SES_POSTGRES_ADMIN_PASSWORD=secreto\nSES_A_VERSION=v1\nSES_B_VERSION=v0\nSES_CENTRAL_VERSION=c1\nCOMPOSE_PROFILES=publicacion,central,instancia-b\n'
// La versión que informa cada imagen en /api/status (VERSION.json): la de una etiqueta local no coincide con su nombre.
const INTERNA = { c1: 'interna-c1', 'central-v2.0.0': 'central-v2.0.0', v3: 'v3' }
const CONTRATO_OK = { ok: true, contrato: 1, protocolosEjecutor: [PROTOCOLO], consultaOperacion: true, migraciones: { compatible: true, aplicadas: 3, catalogo: 3, pendientes: [], desconocidas: [], fallidas: [], distintas: [] } }
const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// opciones.distribucion: instancias/empresas que informa `distribucionVersiones.mjs estado`. opciones.falla: dónde falla.
const entorno = (t, opciones = {}) => {
  const { falla = null, distribucion = {}, contrato = {}, versionInterna = 'central-v2.0.0', enCursoCentral = 0, plazoDrenajeMs = 300, conflictoLocal = false, bloqueo, etiquetaMovida = false, etiquetaDesalineada = false } = opciones
  const directorio = mkdtempSync(join(tmpdir(), 'ses-6d3-'))
  t.after(() => { rmSync(directorio, { recursive: true, force: true }) })
  const archivoEnv = join(directorio, '.env')
  writeFileSync(archivoEnv, ENV_ORIGINAL)
  const comandos = []
  const locales = new Map([['ses-compras:c1', 'id-c1'], ['ses-compras:v1', 'id-v1'], ['ses-compras:v0', 'id-v0']])
  if (conflictoLocal) locales.set('ses-compras:central-v2.0.0', 'id-otra')
  const enEnv = () => /^SES_CENTRAL_VERSION=(.*)$/m.exec(readFileSync(archivoEnv, 'utf8'))[1]
  const mundo = { levantada: 'c1', ups: 0, respaldos: [], eventos: [], imagenes: { c1: etiquetaDesalineada ? 'id-distinta' : 'id-c1', 'central-v2.0.0': 'id-v2' } }
  const admision = crearAdmision({ esperar: () => esperar(2) })
  // Central simulada: consulta su admisión cada pocos ms, como la real, y aplica lo que le responde el ejecutor.
  const central = { id: null, cerrada: false, enCurso: enCursoCentral, version: INTERNA.c1, conectada: true }
  const consulta = setInterval(() => {
    if (!central.conectada) return
    const r = admision.consultar({ id: central.id, cerrada: central.cerrada, enCurso: central.enCurso, version: central.version })
    central.cerrada = r.cerrada
    central.id = r.cerrada ? r.id : null
  }, 3)
  t.after(() => clearInterval(consulta))

  const cli = async (args, variables) => {
    comandos.push(args.join(' '))
    if (args[0] === 'image') {
      const referencia = args[2]
      if (referencia === `${IMAGEN}@${DIGEST}`) {
        return JSON.stringify([{ Id: 'id-v2', Os: 'linux', Architecture: 'amd64', RepoDigests: [referencia], Config: { Labels: { 'org.opencontainers.image.version': 'central-v2.0.0', 'org.opencontainers.image.revision': 'abc' } } }])
      }
      if (locales.has(referencia)) return JSON.stringify([{ Id: locales.get(referencia) }])
      throw new Error('No such image')
    }
    if (args[0] === 'tag') { locales.set(args[2], 'id-v2'); return '' }
    if (args[0] === 'run') return JSON.stringify({ version: versionInterna, commit: 'abc', sinCommit: false })
    if (args[0] === 'inspect') {
      const sana = !((falla === 'arranque' || falla === 'recuperacion') && mundo.levantada === 'central-v2.0.0')
      return JSON.stringify([{ Image: mundo.imagenes[mundo.levantada], State: { Status: sana ? 'running' : 'exited', Health: { Status: 'healthy' } }, Config: { Image: `ses-compras:${mundo.levantada}` } }])
    }
    if (args.includes('ps')) return falla === 'sin-contenedor' ? '' : 'cid\n'
    if (args.includes('up')) {
      assert.equal(args.at(-1), 'ses-central', 'sólo se recrea ses-central')
      mundo.ups += 1
      if (falla === 'recuperacion' && mundo.ups === 2) throw new Error('docker compose falló al recuperar')
      mundo.levantada = enEnv()
      // La etiqueta de la versión anterior pasó a otra imagen mientras tanto: recrear «ses-compras:c1» ya no es la misma imagen que ejecutaba.
      if (etiquetaMovida && mundo.ups === 2) { mundo.imagenes.c1 = 'id-otra-c1'; locales.set('ses-compras:c1', 'id-otra-c1') }
      // Un proceso nuevo: sin cierre aplicado. Si «sin-conexion», nunca consulta al ejecutor.
      central.version = INTERNA[mundo.levantada] ?? mundo.levantada
      central.id = null
      central.cerrada = false
      central.conectada = !(falla === 'sin-conexion' && mundo.levantada === 'central-v2.0.0')
      return ''
    }
    if (args.includes('estado')) {
      // «Comprobando otra vez» (2.ª consulta): desde acá SES Central deja de consultar al ejecutor o admite una petición más.
      mundo.estados = (mundo.estados ?? 0) + 1
      // Pasa tiempo (más que el máximo de antigüedad del último informe) y, mientras tanto, Central deja de informar o admite una petición.
      if (mundo.estados === 2 && falla === 'cierre-perdido') { central.conectada = false; await esperar(60) }
      if (mundo.estados === 2 && falla === 'peticion-tardia') { central.enCurso = 1; await esperar(20) }
      assert.equal(variables.SES_A_VERSION, 'c1', 'el estado de la distribución se consulta con la imagen de la Central vigente')
      return JSON.stringify({
        instancias: [{ id: 'A', rol: 'ESTABLE' }, { id: 'B', rol: 'PILOTO', ...(distribucion.piloto ?? {}) }],
        empresas: distribucion.empresas ?? [{ razonSocial: 'Uno', instanciaId: 'A', activa: true }, { razonSocial: 'Dos', instanciaId: 'A', activa: true }],
      })
    }
    if (args.includes('scripts/verificarCentral.mjs')) {
      assert.equal(variables.SES_A_VERSION, 'central-v2.0.0', 'la prevalidación corre con la imagen candidata')
      if (falla === 'sin-script') throw Object.assign(new Error('docker run falló: Cannot find module scripts/verificarCentral.mjs'), { salida: '', errores: 'Cannot find module' })
      if (falla === 'global-ilegible') throw Object.assign(new Error('falló'), { salida: JSON.stringify({ ok: false, error: 'ses_global no tiene el historial de migraciones de Prisma.' }) })
      return JSON.stringify({ ...CONTRATO_OK, version: 'central-v2.0.0', ...contrato, migraciones: { ...CONTRATO_OK.migraciones, ...(contrato.migraciones ?? {}) } })
    }
    throw new Error(`comando no previsto: ${args.join(' ')}`)
  }

  const consultarCentral = async (ruta) => {
    mundo.eventos.push(`consulta ${ruta}`)
    if (falla === 'no-responde' && mundo.levantada === 'central-v2.0.0') throw new Error('ECONNREFUSED')
    if (ruta === '/api/status') {
      const version = falla === 'version-distinta' && mundo.levantada === 'central-v2.0.0' ? 'otra' : INTERNA[mundo.levantada]
      return { status: 200, tipo: 'application/json', cuerpo: JSON.stringify({ ok: true, estado: 'ACTIVO', version, database: { estado: falla === 'sin-base' && mundo.levantada === 'central-v2.0.0' ? 'NO_DISPONIBLE' : 'ACTIVA' } }) }
    }
    if (ruta === '/') return { status: 200, tipo: 'text/html; charset=utf-8', cuerpo: '<!doctype html><script type="module" src="/assets/central-abc.js"></script>' }
    if (ruta === '/assets/central-abc.js') return { status: falla === 'sin-archivos' && mundo.levantada === 'central-v2.0.0' ? 404 : 200, tipo: 'text/javascript', cuerpo: '' }
    return { status: 404, tipo: '', cuerpo: '' }
  }

  const respaldarGlobal = async (imagen) => {
    mundo.respaldos.push({ imagen, envEnEseMomento: enEnv(), cerrada: admision.cerrada })
    if (falla === 'respaldo') throw new Error('docker run falló: pg_dump no pudo conectarse')
    return { tipo: 'global', base: 'ses_global', archivo: 'ses_global_20261221T010101Z.dump', sha256: 'c'.repeat(64), documentos: null }
  }

  const control = crearControl({ directorioEstado: directorio, nombreArchivo: 'central.json', registrar: () => {}, bloqueo })
  const actualizador = crearActualizadorCentral({
    registro: { digestDe: async () => (falla === 'digest' ? `sha256:${'f'.repeat(64)}` : DIGEST), autorizacionDocker: () => 'x' },
    cli, descargar: async () => { if (falla === 'descarga') throw new Error('No se pudo descargar la imagen: denegado') },
    archivoEnv, directorioEstado: directorio, control, admision, respaldarGlobal, consultarCentral,
    esperar: async () => {}, plazoCentralMs: 50, plazoDrenajeMs, plazoConexionMs: 150, plazoConfirmacionMs: 80, confirmacionMaximaMs: 40,
  })
  return { actualizador, admision, central, comandos, mundo, directorio, archivoEnv, env: () => readFileSync(archivoEnv, 'utf8'), control }
}

const actualizar = async (caso, pedido = PEDIDO) => {
  caso.actualizador.iniciar(pedido)
  await caso.actualizador.terminada
  return caso.actualizador.consultar()
}
const huboUp = (caso) => caso.comandos.some((c) => c.includes(' up '))

test('reemplazarVersion cambia una sola línea y rechaza un .env sin ella', () => {
  assert.equal(reemplazarVersion(ENV_ORIGINAL, 'central-v2.0.0').toString(), ENV_ORIGINAL.replace('SES_CENTRAL_VERSION=c1', 'SES_CENTRAL_VERSION=central-v2.0.0'))
  assert.throws(() => reemplazarVersion('SES_A_VERSION=v1\n', 'central-v2.0.0'), /exactamente una línea/)
})

test('actualiza sólo SES Central: una variable de .env, un servicio, respaldo global previo y verificación completa', async (t) => {
  const caso = entorno(t)
  const resultado = await actualizar(caso)
  assert.equal(resultado.estado, 'COMPLETADA', resultado.mensaje)
  assert.equal(caso.env(), ENV_ORIGINAL.replace('SES_CENTRAL_VERSION=c1', 'SES_CENTRAL_VERSION=central-v2.0.0'))
  const ups = caso.comandos.filter((c) => c.includes(' up '))
  assert.equal(ups.length, 1)
  assert.match(ups[0], /up -d --no-deps ses-central$/)
  assert.ok(!caso.comandos.some((c) => /\bses-(a|b)\b/.test(c) && c.includes(' up ')))
  // El respaldo de ses_global se hizo con la Central vigente y antes de cambiar nada, con el .env todavía intacto.
  assert.deepEqual(caso.mundo.respaldos, [{ imagen: 'c1', envEnEseMomento: 'c1', cerrada: false }])
  assert.equal(resultado.respaldo.archivo, 'ses_global_20261221T010101Z.dump')
  assert.equal(resultado.imagenAnterior, 'id-c1', 'conserva el Id exacto de la imagen que ejecutaba')
  assert.equal(JSON.parse(readFileSync(join(caso.directorio, 'central.json'), 'utf8')).imagenAnterior, 'id-c1', 'y lo deja guardado')
  assert.equal(readFileSync(join(caso.directorio, 'env.central-anterior'), 'utf8'), ENV_ORIGINAL, 'copia íntegra de la configuración anterior')
  // Se verificó de verdad: estado, pantalla y archivos de la nueva versión.
  assert.ok(caso.mundo.eventos.includes('consulta /api/status') && caso.mundo.eventos.includes('consulta /') && caso.mundo.eventos.includes('consulta /assets/central-abc.js'))
  assert.equal(caso.admision.cerrada, false, 'la admisión vuelve a abrirse')
  assert.deepEqual(resultado.pasos.map((p) => p.texto).slice(-4), ['Comprobando otra vez SES Central y la distribución', 'Instalando la nueva versión de SES Central', 'Esperando que SES Central responda', 'Verificando SES Central'])
  // El resultado persiste en su propio archivo.
  assert.equal(JSON.parse(readFileSync(join(caso.directorio, 'central.json'), 'utf8')).estado, 'COMPLETADA')
  assert.equal(existsSync(join(caso.directorio, 'operacion.json')), false, 'no pisa la operación del asistente comercial')
})

test('la operación queda guardada en disco antes de responder el pedido', async (t) => {
  const caso = entorno(t)
  const iniciada = caso.actualizador.iniciar(PEDIDO)
  assert.equal(iniciada.estado, 'EN_CURSO')
  assert.equal(iniciada.tipo, 'central')
  assert.equal(JSON.parse(readFileSync(join(caso.directorio, 'central.json'), 'utf8')).id, iniciada.id)
  await caso.actualizador.terminada
})

test('el cierre de la admisión llega antes del cambio y las peticiones admitidas se esperan', async (t) => {
  const caso = entorno(t, { enCursoCentral: 2 })
  setTimeout(() => { caso.central.enCurso = 0 }, 60)
  const inicio = Date.now()
  const resultado = await actualizar(caso)
  assert.equal(resultado.estado, 'COMPLETADA', resultado.mensaje)
  assert.ok(Date.now() - inicio >= 50, 'esperó a que terminaran las peticiones en curso')
})

for (const [nombre, distribucion, mensaje] of [
  ['con una empresa piloto elegida', { piloto: { empresaPilotoId: 'e1' } }, /distribución en curso: no se puede actualizar SES Central/],
  ['con una versión aprobada (incluida una distribución suspendida)', { piloto: { versionAprobada: 'v9' } }, /distribución en curso/],
  ['con una piloto ya iniciada', { piloto: { pilotoIniciadoEn: '2026-12-20T10:00:00Z' } }, /distribución en curso/],
  ['con empresas activas en PILOTO', { empresas: [{ razonSocial: 'Dos', instanciaId: 'B', activa: true }] }, /empresas activas: Dos/],
]) {
  test(`rechaza ${nombre} sin modificar nada`, async (t) => {
    const caso = entorno(t, { distribucion })
    const resultado = await actualizar(caso)
    assert.equal(resultado.estado, 'FALLIDA')
    assert.match(resultado.mensaje, mensaje)
    assert.match(resultado.mensaje, /No se modificó SES Central/)
    assert.equal(caso.env(), ENV_ORIGINAL)
    assert.equal(huboUp(caso), false)
    assert.equal(caso.mundo.respaldos.length, 0, 'ni siquiera respaldó')
  })
}

test('una versión ya instalada en la instancia disponible, sin distribución comenzada, no impide actualizar Central', async (t) => {
  const caso = entorno(t, { distribucion: { piloto: { version: 'v7' }, empresas: [{ razonSocial: 'Uno', instanciaId: 'A', activa: true }, { razonSocial: 'Dos', instanciaId: 'B', activa: false }] } })
  assert.equal((await actualizar(caso)).estado, 'COMPLETADA')
})

for (const [nombre, opciones, mensaje] of [
  ['si el digest pedido no coincide con lo publicado', { falla: 'digest' }, /no coinciden con lo publicado/],
  ['si falla la descarga', { falla: 'descarga' }, /denegado/],
  ['si VERSION.json no coincide', { versionInterna: 'otra' }, /VERSION.json/],
  ['si ya existe otra imagen local con ese nombre', { conflictoLocal: true }, /Ya existe otra imagen local llamada ses-compras:central-v2.0.0/],
  ['si la imagen no trae el script de verificación (anterior a 6D.3)', { falla: 'sin-script' }, /anterior a 6D\.3/],
  ['si la base global no se puede verificar', { falla: 'global-ilegible' }, /no pudo verificar ses_global/],
  ['si declara un contrato distinto', { contrato: { contrato: 2 } }, /contrato de actualización compatible/],
  ['si no sabe consultar su propia operación', { contrato: { consultaOperacion: false } }, /contrato de actualización compatible/],
  ['si declara otro protocolo del ejecutor', { contrato: { protocolosEjecutor: [4] } }, /no admite el protocolo 6/],
  ['si informa otra versión que la pedida', { contrato: { version: 'otra' } }, /informa la versión «otra»/],
  ['si ses_global tiene migraciones pendientes', { contrato: { migraciones: { compatible: false, pendientes: ['20261201_nueva'] } } }, /le faltan migraciones a ses_global \(20261201_nueva\)/],
  ['si ses_global tiene migraciones desconocidas', { contrato: { migraciones: { compatible: false, desconocidas: ['20270101_futura'] } } }, /tiene migraciones que la versión no incluye \(20270101_futura\)/],
  ['si una migración tiene contenido distinto (mismo nombre)', { contrato: { migraciones: { compatible: false, distintas: ['20261001_base'] } } }, /contenido distinto \(20261001_base\)/],
  ['si hay una migración fallida', { contrato: { migraciones: { compatible: false, fallidas: ['20261101_rota'] } } }, /migraciones fallidas/],
  ['si falla el respaldo de ses_global', { falla: 'respaldo' }, /pg_dump no pudo conectarse/],
  ['si ses-central no está en ejecución', { falla: 'sin-contenedor' }, /ses-central no está en ejecución/],
]) {
  test(`no modifica nada ${nombre}`, async (t) => {
    const caso = entorno(t, opciones)
    const resultado = await actualizar(caso)
    assert.equal(resultado.estado, 'FALLIDA', resultado.mensaje)
    assert.match(resultado.mensaje, mensaje)
    assert.match(resultado.mensaje, /No se modificó SES Central/)
    assert.equal(caso.env(), ENV_ORIGINAL)
    assert.equal(huboUp(caso), false)
    assert.equal(caso.admision.cerrada, false)
  })
}

test('rechaza la versión que ya ejecuta SES Central y un .env sin SES_CENTRAL_VERSION', async (t) => {
  const igual = entorno(t)
  writeFileSync(igual.archivoEnv, ENV_ORIGINAL.replace('SES_CENTRAL_VERSION=c1', 'SES_CENTRAL_VERSION=central-v2.0.0'))
  assert.match((await actualizar(igual)).mensaje, /ya está instalada en SES Central/)
  const sin = entorno(t)
  writeFileSync(sin.archivoEnv, 'SES_A_VERSION=v1\n')
  assert.match((await actualizar(sin)).mensaje, /debe fijar SES_CENTRAL_VERSION/)
  const doble = entorno(t)
  writeFileSync(doble.archivoEnv, `${ENV_ORIGINAL}SES_CENTRAL_VERSION=c9\n`)
  assert.match((await actualizar(doble)).mensaje, /más de una vez/)
})

test('rechaza si ses-central ejecuta otra imagen que la de .env', async (t) => {
  const caso = entorno(t)
  caso.mundo.levantada = 'v1'
  const resultado = await actualizar(caso)
  assert.equal(resultado.estado, 'FALLIDA')
  assert.match(resultado.mensaje, /ses-central ejecuta ses-compras:v1, no la versión que indica \.env \(c1\)/)
  assert.equal(huboUp(caso), false)
})

test('si SES Central no termina sus peticiones a tiempo, aborta antes de cambiar y restablece la admisión', async (t) => {
  const caso = entorno(t, { enCursoCentral: 3, plazoDrenajeMs: 80 })
  const resultado = await actualizar(caso)
  assert.equal(resultado.estado, 'FALLIDA')
  assert.match(resultado.mensaje, /no terminó a tiempo las peticiones que ya había admitido/)
  assert.match(resultado.mensaje, /No se modificó SES Central/)
  assert.equal(caso.env(), ENV_ORIGINAL)
  assert.equal(huboUp(caso), false)
  assert.equal(caso.admision.cerrada, false)
  await esperar(20)
  assert.equal(caso.central.cerrada, false, 'Central también volvió a admitir')
  assert.equal(caso.mundo.respaldos.length, 1, 'el respaldo ya se había hecho: queda como respaldo común')
})

for (const [nombre, falla, mensaje] of [
  ['el contenedor nuevo se detiene al arrancar', 'arranque', /se detuvo al arrancar/],
  ['la nueva versión informa otra versión', 'version-distinta', /informa la versión «otra»/],
  ['la nueva versión no accede a ses_global', 'sin-base', /no informa un estado correcto/],
  ['la nueva versión no sirve sus archivos', 'sin-archivos', /no sirve los archivos de su pantalla/],
  ['la nueva versión no responde', 'no-responde', /ECONNREFUSED/],
  ['la nueva versión no se conecta con el ejecutor', 'sin-conexion', /no se conectó con el ejecutor/],
]) {
  test(`recupera la versión anterior y lo verifica si ${nombre}`, async (t) => {
    const caso = entorno(t, { falla })
    const resultado = await actualizar(caso)
    assert.equal(resultado.estado, 'FALLIDA', resultado.mensaje)
    assert.match(resultado.mensaje, mensaje)
    assert.match(resultado.mensaje, /Se recuperó y verificó la versión anterior \(interna-c1\)/)
    assert.equal(caso.env(), ENV_ORIGINAL, 'la configuración anterior se repone íntegra')
    assert.equal(caso.mundo.levantada, 'c1')
    assert.equal(caso.mundo.ups, 2)
    assert.ok(resultado.pasos.some((p) => p.texto === 'Recuperando la versión anterior'))
    assert.equal(caso.admision.cerrada, false)
    assert.equal(caso.mundo.respaldos.length, 1, 'ses_global no se restaura ni se respalda de nuevo')
  })
}

test('si falla también la recuperación, requiere intervención con dónde mirar y dónde está la copia', async (t) => {
  const caso = entorno(t, { falla: 'recuperacion' })
  // Primero falla la nueva (su contenedor se detiene), después falla «up» al recuperar.
  const resultado = await actualizar(caso)
  assert.equal(resultado.estado, 'REQUIERE_INTERVENCION', resultado.mensaje)
  assert.match(resultado.mensaje, /Además falló la recuperación/)
  assert.match(resultado.mensaje, /env\.central-anterior/)
  assert.match(resultado.mensaje, /ses_global_20261221T010101Z\.dump/)
  assert.match(resultado.mensaje, /ses_global no se restauró/)
  assert.match(resultado.mensaje, /SES_CENTRAL_VERSION/)
  assert.equal(caso.env(), ENV_ORIGINAL, 'la configuración anterior quedó repuesta')
  assert.equal(caso.admision.cerrada, false)
  assert.doesNotMatch(resultado.mensaje, /secreto/, 'no expone el contenido de .env')
})

// Hallazgo 1 de la auditoría: el drenaje de antes no alcanza; justo antes de reemplazar Central tiene que haber una confirmación vigente del cierre.
for (const [nombre, falla] of [
  ['SES Central dejó de consultar al ejecutor después del drenaje (se perdió el cierre vigente)', 'cierre-perdido'],
  ['SES Central admitió una petición después del drenaje', 'peticion-tardia'],
]) {
  test(`no reemplaza SES Central si ${nombre}`, async (t) => {
    const caso = entorno(t, { falla })
    const resultado = await actualizar(caso)
    assert.equal(resultado.estado, 'FALLIDA', resultado.mensaje)
    assert.match(resultado.mensaje, /no confirmó, justo antes de reemplazarla, que sigue sin admitir peticiones y sin peticiones en curso/)
    assert.match(resultado.mensaje, /No se modificó SES Central/)
    assert.equal(caso.env(), ENV_ORIGINAL)
    assert.equal(huboUp(caso), false, 'no se recreó ningún servicio')
    assert.equal(caso.admision.cerrada, false, 'la admisión se restablece')
    assert.equal(caso.mundo.respaldos.length, 1, 'el respaldo previo ya estaba hecho y se conserva')
  })
}

test('la confirmación del cierre es la última comprobación: llega después de revisar otra vez Central y la distribución', async (t) => {
  const caso = entorno(t)
  const orden = []
  const original = caso.admision.esperarCierreConfirmado.bind(caso.admision)
  caso.admision.esperarCierreConfirmado = async (...args) => { orden.push('confirmacion'); return original(...args) }
  const cliOriginal = caso.comandos.push.bind(caso.comandos)
  caso.comandos.push = (c) => { if (c.includes(' up ')) orden.push('up'); return cliOriginal(c) }
  assert.equal((await actualizar(caso)).estado, 'COMPLETADA')
  assert.deepEqual(orden, ['confirmacion', 'up'])
})

test('cierreConfirmado exige el cierre de esta operación, informado después de cerrar, reciente y sin peticiones en curso', () => {
  let reloj = 1_000_000
  const adm = crearAdmision({ ahora: () => reloj })
  const informe = (cambios = {}) => adm.consultar({ id: 'op-1', cerrada: true, enCurso: 0, version: 'v1', ...cambios })
  assert.equal(adm.cierreConfirmado(), false, 'sin cierre')
  adm.consultar({ id: null, cerrada: false, enCurso: 0, version: 'v1' })
  adm.cerrar('op-1')
  assert.equal(adm.cierreConfirmado(), false, 'el último informe es anterior al cierre')
  reloj += 10
  informe()
  assert.equal(adm.cierreConfirmado(), true)
  informe({ enCurso: 1 })
  assert.equal(adm.cierreConfirmado(), false, 'con una petición en curso')
  informe({ id: 'otra' })
  assert.equal(adm.cierreConfirmado(), false, 'con el cierre de otra operación')
  informe({ cerrada: false, id: null })
  assert.equal(adm.cierreConfirmado(), false, 'Central informa que ya no lo tiene cerrado')
  informe()
  assert.equal(adm.cierreConfirmado(), true)
  reloj += 3_001
  assert.equal(adm.cierreConfirmado(), false, 'informe viejo: se perdió la garantía')
  assert.equal(adm.cierreConfirmado({ maximoMs: 5_000 }), true)
  adm.abrir()
  assert.equal(adm.cierreConfirmado({ maximoMs: 5_000 }), false, 'abierta')
})

// Hallazgo 2 de la auditoría: la recuperación sólo es satisfactoria si restablece EXACTAMENTE la imagen (Id) que ejecutaba antes.
test('si la etiqueta de la versión anterior pasó a otra imagen, la recuperación no se da por satisfactoria: requiere intervención', async (t) => {
  const caso = entorno(t, { falla: 'arranque', etiquetaMovida: true })
  const resultado = await actualizar(caso)
  assert.equal(resultado.estado, 'REQUIERE_INTERVENCION', resultado.mensaje)
  assert.match(resultado.mensaje, /se detuvo al arrancar/)
  assert.match(resultado.mensaje, /no quedó con la misma imagen que ejecutaba antes de actualizar/)
  assert.doesNotMatch(resultado.mensaje, /Se recuperó y verificó/)
  assert.match(resultado.mensaje, /Imagen que ejecutaba antes: id-c1/)
  assert.equal(resultado.imagenAnterior, 'id-c1')
  assert.equal(caso.env(), ENV_ORIGINAL, 'la configuración anterior igualmente queda repuesta')
})

test('la recuperación exitosa restablece la misma imagen (Id) que ejecutaba y lo informa', async (t) => {
  const caso = entorno(t, { falla: 'arranque' })
  const resultado = await actualizar(caso)
  assert.equal(resultado.estado, 'FALLIDA')
  assert.match(resultado.mensaje, /Se recuperó y verificó la versión anterior \(interna-c1\) de SES Central, con la misma imagen que ejecutaba antes/)
  assert.equal(caso.mundo.imagenes[caso.mundo.levantada], 'id-c1')
})

test('rechaza al empezar si la etiqueta de la versión actual no apunta a la imagen que ejecuta ses-central, sin modificar nada', async (t) => {
  const caso = entorno(t, { etiquetaDesalineada: true })
  const resultado = await actualizar(caso)
  assert.equal(resultado.estado, 'FALLIDA')
  assert.match(resultado.mensaje, /ses-compras:c1 no apunta a la imagen que ejecuta ses-central/)
  assert.match(resultado.mensaje, /No se modificó SES Central/)
  assert.equal(caso.env(), ENV_ORIGINAL)
  assert.equal(huboUp(caso), false)
  assert.equal(caso.mundo.respaldos.length, 0)
})

test('una operación EN_CURSO que encuentra el ejecutor al arrancar pasa a requerir intervención, sin repetirse', (t) => {
  const directorio = mkdtempSync(join(tmpdir(), 'ses-6d3-'))
  t.after(() => { rmSync(directorio, { recursive: true, force: true }) })
  writeFileSync(join(directorio, 'central.json'), JSON.stringify({ id: 'x', tipo: 'central', estado: 'EN_CURSO', paso: 'Instalando la nueva versión de SES Central', pasos: [], anterior: 'c1', copiaEnv: '/var/lib/ses-ejecutor-estado/env.central-anterior' }))
  const control = crearControl({ directorioEstado: directorio, nombreArchivo: 'central.json', registrar: () => {} })
  const operacion = control.consultar()
  assert.equal(operacion.estado, 'REQUIERE_INTERVENCION')
  assert.match(operacion.mensaje, /actualización de SES Central se interrumpió en «Instalando la nueva versión de SES Central»/)
  assert.match(operacion.mensaje, /env\.central-anterior/)
  assert.match(operacion.mensaje, /instancias comerciales no se modifican/)
  assert.equal(JSON.parse(readFileSync(join(directorio, 'central.json'), 'utf8')).estado, 'REQUIERE_INTERVENCION', 'queda guardado')
})

test('comparte el bloqueo único con las demás operaciones y valida el pedido', async (t) => {
  const bloqueo = { enCurso: false }
  const caso = entorno(t, { bloqueo })
  const otro = crearControl({ directorioEstado: caso.directorio, nombreArchivo: 'respaldo.json', registrar: () => {}, bloqueo })
  let liberar
  otro.iniciar({ tipo: 'respaldo' }, () => new Promise((resolve) => { liberar = resolve }))
  assert.throws(() => caso.actualizador.iniciar(PEDIDO), /Ya hay una operación en curso/)
  liberar()
  await otro.terminada
  for (const malo of [undefined, {}, { version: 'latest', digest: DIGEST }, { version: 'v2-sin-commit', digest: DIGEST }, { version: 'central-v2.0.0', digest: 'sha256:corto' }, { version: 2, digest: DIGEST }]) {
    assert.throws(() => caso.actualizador.iniciar(malo), (error) => error.status === 400, JSON.stringify(malo))
  }
  assert.equal((await actualizar(caso)).estado, 'COMPLETADA')
})
