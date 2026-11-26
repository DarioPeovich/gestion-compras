import assert from 'node:assert/strict'
import test from 'node:test'

import { temporizacionReservaDocumento } from '../src/config/reservaDocumentoConfig.js'
import { ReservaDocumentoError, crearReservaTrabajoDocumentoService } from '../src/services/reservaTrabajoDocumentoService.js'
import { crearAlmacenReservasMemoria, crearTxMemoria } from './helpers/almacenesReservaMemoria.mjs'

// Reserva exclusiva de trabajo por factura (vence tras 30 min de inactividad; renovación por actividad). Sin base de datos: almacén en memoria con el contrato del de
// PostgreSQL, mutex por documento (advisory lock) y un único reloj de «servidor» controlable.
const DOC = '494518be-e219-4cf8-b7bd-a7c4c2ae442c'
const OTRO_DOC = '0f5a4d0e-4b0b-4f77-8a4e-0c1d2e3f4a5b'
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ANA = { usuarioId: '22222222-2222-4222-8222-222222222222', login: 'ana' }
const BETO = { usuarioId: '33333333-3333-4333-8333-333333333333', login: 'beto' }
const T = { vencimientoMs: 30 * 60 * 1000 }

const nuevo = ({ almacen = crearAlmacenReservasMemoria() } = {}) => {
  let n = 0
  const servicio = crearReservaTrabajoDocumentoService({
    obtenerAlmacen: () => almacen,
    tomarEnTransaccion: almacen.tomarEnTransaccion,
    temporizacion: () => T,
    nuevoToken: () => `token_${String(++n).padStart(16, '0')}`,
  })
  const base = { db: {}, empresaId: EMPRESA, documentoId: DOC }
  return { servicio, almacen, reloj: almacen.reloj, base }
}
const adquirir = (servicio, base, quien, instanciaId, token = null) => servicio.adquirir({ ...base, ...quien, instanciaId, token })
const rechazo = (codigo) => (error) => error instanceof ReservaDocumentoError && error.code === codigo && error.status === 409

test('dos adquisiciones simultáneas de la misma factura: sólo una obtiene la reserva y la otra recibe 409 FACTURA_EN_USO con el titular y el vencimiento', async () => {
  const { servicio, base, almacen } = nuevo()
  const resultados = await Promise.allSettled([adquirir(servicio, base, ANA, 'pestana_ana_1'), adquirir(servicio, base, BETO, 'pestana_beto_1')])
  assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1)
  const perdedor = resultados.find((r) => r.status === 'rejected')
  assert.ok(rechazo('FACTURA_EN_USO')(perdedor.reason))
  const ganador = resultados.find((r) => r.status === 'fulfilled').value
  assert.equal(perdedor.reason.detalle.titular.login, ganador.titular.login)
  assert.equal(perdedor.reason.detalle.venceEn, ganador.venceEn)
  assert.deepEqual(Object.keys(perdedor.reason.detalle).sort(), ['adquiridaEn', 'titular', 'venceEn'], 'datos mínimos: ni token ni instancia ni usuarioId')
  assert.equal(almacen.filas.size, 1)
})

test('una carrera de adquisición entre 25 operadores deja exactamente una reserva', async () => {
  const { servicio, base, almacen } = nuevo()
  const resultados = await Promise.allSettled(Array.from({ length: 25 }, (_, i) => adquirir(servicio, base, { usuarioId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, login: `op${i}` }, `instancia_${String(i).padStart(4, '0')}`)))
  assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal(resultados.filter((r) => r.status === 'rejected' && rechazo('FACTURA_EN_USO')(r.reason)).length, 24)
  assert.equal(almacen.filas.size, 1)
})

test('dos instancias del servicio (dos procesos Node) contra el mismo almacén también se excluyen', async () => {
  const almacen = crearAlmacenReservasMemoria()
  const a = nuevo({ almacen })
  const b = nuevo({ almacen })
  const resultados = await Promise.allSettled([adquirir(a.servicio, a.base, ANA, 'pestana_ana_1'), adquirir(b.servicio, b.base, BETO, 'pestana_beto_1')])
  assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1)
})

test('la misma sesión en otra pestaña también queda bloqueada, y un token copiado no habilita a otra instancia (duplicar pestaña)', async () => {
  const { servicio, base } = nuevo()
  const propia = await adquirir(servicio, base, ANA, 'pestana_ana_1')
  await assert.rejects(adquirir(servicio, base, ANA, 'pestana_ana_2'), rechazo('FACTURA_EN_USO'))
  // La pestaña duplicada hereda el token por almacenamiento clonado, pero tiene otra identidad de instancia.
  await assert.rejects(adquirir(servicio, base, ANA, 'pestana_ana_2', propia.token), rechazo('FACTURA_EN_USO'))
  await assert.rejects(servicio.renovar({ ...base, token: propia.token, instanciaId: 'pestana_ana_2' }), rechazo('RESERVA_INVALIDA'))
  await assert.rejects(servicio.validar({ ...base, token: propia.token, instanciaId: 'pestana_ana_2' }), rechazo('RESERVA_INVALIDA'))
  // La titular legítima sigue pudiendo renovar.
  assert.equal((await servicio.renovar({ ...base, token: propia.token, instanciaId: 'pestana_ana_1' })).token, propia.token)
})

test('reanudar con el mismo token e instancia conserva el token y extiende el vencimiento con el reloj del servidor', async () => {
  const { servicio, base, reloj } = nuevo()
  const primera = await adquirir(servicio, base, ANA, 'pestana_ana_1')
  assert.equal(Date.parse(primera.venceEn) - reloj.ms, T.vencimientoMs)
  reloj.avanzar(50000)
  const reanudada = await adquirir(servicio, base, ANA, 'pestana_ana_1', primera.token)
  assert.equal(reanudada.token, primera.token)
  assert.equal(reanudada.adquiridaEn, primera.adquiridaEn)
  assert.equal(Date.parse(reanudada.venceEn) - reloj.ms, T.vencimientoMs)
})

test('cada mutación rechaza token ausente, vencido, reemplazado, ajeno o de otra factura; ninguna extiende la reserva', async () => {
  const { servicio, base, reloj } = nuevo()
  const ana = await adquirir(servicio, base, ANA, 'pestana_ana_1')
  const validar = (token, extra = {}) => servicio.validar({ ...base, token, instanciaId: 'pestana_ana_1', ...extra })
  assert.equal((await validar(ana.token)).login, 'ana')
  await assert.rejects(validar(undefined), rechazo('RESERVA_REQUERIDA'))
  await assert.rejects(validar(''), rechazo('RESERVA_REQUERIDA'))
  await assert.rejects(validar('x'), rechazo('RESERVA_REQUERIDA'), 'un token mal formado equivale a no tener token')
  await assert.rejects(validar('token_inexistente_0001'), rechazo('RESERVA_INVALIDA'), 'token ajeno')
  await assert.rejects(validar(ana.token, { documentoId: OTRO_DOC }), rechazo('RESERVA_VENCIDA'), 'el token de una factura no sirve en otra')
  // Vencida: ya no sirve aunque nadie la haya reemplazado todavía.
  reloj.avanzar(T.vencimientoMs)
  await assert.rejects(validar(ana.token), rechazo('RESERVA_VENCIDA'))
  await assert.rejects(servicio.renovar({ ...base, token: ana.token, instanciaId: 'pestana_ana_1' }), rechazo('RESERVA_VENCIDA'))
  // Reemplazada: otro operador adquirió después del vencimiento; la pestaña vencida no puede modificar nada.
  const beto = await adquirir(servicio, base, BETO, 'pestana_beto_1')
  await assert.rejects(validar(ana.token), rechazo('RESERVA_INVALIDA'))
  await assert.rejects(servicio.renovar({ ...base, token: ana.token, instanciaId: 'pestana_ana_1' }), rechazo('RESERVA_INVALIDA'))
  assert.equal((await servicio.renovar({ ...base, token: beto.token, instanciaId: 'pestana_beto_1' })).titular.login, 'beto')
  // La pestaña vencida puede intentar adquirir una reserva nueva: bloqueada mientras beto la tenga.
  await assert.rejects(adquirir(servicio, base, ANA, 'pestana_ana_1', ana.token), rechazo('FACTURA_EN_USO'))
})

test('el titular vencido que vuelve sin que nadie más la tomara obtiene una reserva NUEVA (el token anterior deja de valer)', async () => {
  const { servicio, base, reloj } = nuevo()
  const vieja = await adquirir(servicio, base, ANA, 'pestana_ana_1')
  reloj.avanzar(T.vencimientoMs + 1)
  const nueva = await adquirir(servicio, base, ANA, 'pestana_ana_1', vieja.token)
  assert.notEqual(nueva.token, vieja.token)
  await assert.rejects(servicio.validar({ ...base, token: vieja.token, instanciaId: 'pestana_ana_1' }), rechazo('RESERVA_INVALIDA'))
  assert.equal((await servicio.validar({ ...base, token: nueva.token, instanciaId: 'pestana_ana_1' })).login, 'ana')
})

test('la salida normal libera; la liberación es idempotente y un token ajeno no libera la reserva de otro', async () => {
  const { servicio, base } = nuevo()
  const ana = await adquirir(servicio, base, ANA, 'pestana_ana_1')
  assert.deepEqual(await servicio.liberar({ ...base, token: 'token_ajeno_00000001', instanciaId: 'pestana_ana_1' }), { liberada: false })
  assert.equal((await servicio.estado(base)).reservada, true)
  assert.deepEqual(await servicio.liberar({ ...base, token: ana.token, instanciaId: 'pestana_ana_1' }), { liberada: true })
  assert.deepEqual(await servicio.liberar({ ...base, token: ana.token, instanciaId: 'pestana_ana_1' }), { liberada: false }, 'repetir no falla')
  assert.equal((await servicio.estado(base)).reservada, false)
  assert.equal((await adquirir(servicio, base, BETO, 'pestana_beto_1')).titular.login, 'beto')
})

test('cierre del navegador o pérdida de red: sin liberar ni renovar, la factura vuelve a estar disponible por vencimiento', async () => {
  const { servicio, base, reloj } = nuevo()
  await adquirir(servicio, base, ANA, 'pestana_ana_1')
  reloj.avanzar(T.vencimientoMs - 1)
  assert.equal((await servicio.estado(base)).reservada, true)
  reloj.avanzar(1)
  assert.deepEqual(await servicio.estado(base), { reservada: false, titular: null, adquiridaEn: null, venceEn: null })
  assert.equal((await adquirir(servicio, base, BETO, 'pestana_beto_1')).titular.login, 'beto')
})

test('el estado público muestra el titular y el vencimiento sin exponer token ni instancia', async () => {
  const { servicio, base } = nuevo()
  const ana = await adquirir(servicio, base, ANA, 'pestana_ana_1')
  const estado = await servicio.estado(base)
  assert.deepEqual(estado, { reservada: true, titular: { login: 'ana' }, adquiridaEn: ana.adquiridaEn, venceEn: ana.venceEn })
  assert.equal(JSON.stringify(estado).includes(ana.token), false)
  assert.equal(JSON.stringify(estado).includes('pestana_ana_1'), false)
})

test('la adquisición valida la instancia y exige un operador identificado (el nombre no lo informa el navegador)', async () => {
  const { servicio, base } = nuevo()
  await assert.rejects(adquirir(servicio, base, ANA, undefined), (e) => e.code === 'RESERVA_INSTANCIA_INVALIDA' && e.status === 400)
  await assert.rejects(adquirir(servicio, base, ANA, 'corta'), (e) => e.code === 'RESERVA_INSTANCIA_INVALIDA')
  await assert.rejects(servicio.adquirir({ ...base, instanciaId: 'pestana_ana_1' }), (e) => e.code === 'RESERVA_SIN_USUARIO' && e.status === 401)
  await assert.rejects(servicio.adquirir({ ...base, documentoId: 'no-es-uuid', ...ANA, instanciaId: 'pestana_ana_1' }), (e) => e.status === 400)
})


test('la temporización aprobada es de 30 minutos de inactividad y es configurable; un valor inválido vuelve al valor aprobado', () => {
  assert.deepEqual(temporizacionReservaDocumento({}), T)
  assert.equal(temporizacionReservaDocumento({ SES_RESERVA_DOCUMENTO_VENCIMIENTO_MS: '60000' }).vencimientoMs, 60000)
  assert.equal(temporizacionReservaDocumento({ SES_RESERVA_DOCUMENTO_VENCIMIENTO_MS: 'abc' }).vencimientoMs, T.vencimientoMs)
  assert.equal(temporizacionReservaDocumento({ SES_RESERVA_DOCUMENTO_VENCIMIENTO_MS: '0' }).vencimientoMs, T.vencimientoMs)
})

test('la renovación responde a la actividad: con actividad cada 20 min la reserva no vence; tras 30 min sin actividad vence, y el cierre del navegador no la mantiene', async () => {
  const { servicio, base, reloj } = nuevo()
  const { token } = await adquirir(servicio, base, ANA, 'pestana_ana_1')
  for (let i = 0; i < 6; i += 1) {
    reloj.avanzar(20 * 60 * 1000)
    assert.equal((await servicio.renovar({ ...base, token, instanciaId: 'pestana_ana_1' })).titular.login, 'ana')
  }
  await assert.rejects(adquirir(servicio, base, BETO, 'pestana_beto_1'), rechazo('FACTURA_EN_USO'))
  // Sin actividad: a 29 min 59 s 999 ms sigue vigente; a los 30 min vence.
  reloj.avanzar(T.vencimientoMs - 1)
  await assert.rejects(adquirir(servicio, base, BETO, 'pestana_beto_1'), rechazo('FACTURA_EN_USO'))
  reloj.avanzar(1)
  assert.equal((await adquirir(servicio, base, BETO, 'pestana_beto_1')).titular.login, 'beto')
})

test('la reserva es por empresa: la misma factura en otra base (otra empresa) tiene su propia reserva independiente', async () => {
  const empresaA = nuevo()
  const empresaB = nuevo()
  const ana = await adquirir(empresaA.servicio, empresaA.base, ANA, 'pestana_ana_1')
  // El mismo documentoId en la base de otra empresa no está en uso, y su titular puede ser otro operador.
  const beto = await adquirir(empresaB.servicio, empresaB.base, BETO, 'pestana_beto_1')
  assert.equal(beto.titular.login, 'beto')
  // El token de una empresa no autoriza nada en la otra.
  await assert.rejects(empresaB.servicio.validar({ ...empresaB.base, token: ana.token, instanciaId: 'pestana_ana_1' }), rechazo('RESERVA_INVALIDA'))
  assert.equal((await empresaA.servicio.estado(empresaA.base)).titular.login, 'ana')
})

test('el almacén se obtiene de la base de cada empresa (req.prismaEmpresa): el servicio nunca mezcla bases', async () => {
  const usadas = []
  const servicio = crearReservaTrabajoDocumentoService({ obtenerAlmacen: (db) => { usadas.push(db.nombre); return crearAlmacenReservasMemoria() } })
  await servicio.estado({ db: { nombre: 'empresa-A' }, empresaId: EMPRESA, documentoId: DOC })
  await servicio.estado({ db: { nombre: 'empresa-B' }, empresaId: EMPRESA, documentoId: DOC })
  assert.deepEqual(usadas, ['empresa-A', 'empresa-B'])
})

test('conReservaVigente ejecuta el efecto sólo con la reserva vigente y propia; vencida, reemplazada o ajena NO lo ejecuta', async () => {
  const { servicio, base, reloj } = nuevo()
  const ana = await adquirir(servicio, base, ANA, 'pestana_ana_1')
  const efecto = []
  const correr = (token, instanciaId = 'pestana_ana_1') => servicio.conReservaVigente({ ...base, token, instanciaId }, async () => { efecto.push('escrito'); return 'ok' })
  assert.equal(await correr(ana.token), 'ok')
  await assert.rejects(correr(ana.token, 'pestana_ana_2'), rechazo('RESERVA_INVALIDA'))
  await assert.rejects(correr(undefined), rechazo('RESERVA_REQUERIDA'))
  reloj.avanzar(T.vencimientoMs)
  await assert.rejects(correr(ana.token), rechazo('RESERVA_VENCIDA'))
  await adquirir(servicio, base, BETO, 'pestana_beto_1')
  await assert.rejects(correr(ana.token), rechazo('RESERVA_INVALIDA'))
  assert.deepEqual(efecto, ['escrito'], 'el efecto sólo corrió con la reserva propia y vigente')
})

test('conReservaVigente serializa con las adquisiciones: mientras el efecto corre, un competidor espera aunque la reserva venza', async () => {
  const { servicio, base, reloj } = nuevo()
  const ana = await adquirir(servicio, base, ANA, 'pestana_ana_1')
  const orden = []
  const efecto = servicio.conReservaVigente({ ...base, token: ana.token, instanciaId: 'pestana_ana_1' }, async () => {
    reloj.avanzar(T.vencimientoMs + 1)
    await new Promise((resolver) => setTimeout(resolver, 15))
    orden.push('efecto')
  })
  const competidor = adquirir(servicio, base, BETO, 'pestana_beto_1').then(() => orden.push('beto'))
  await Promise.all([efecto, competidor])
  assert.deepEqual(orden, ['efecto', 'beto'])
})

test('una transacción que falla no deja escrituras parciales', async () => {
  const { servicio, base, almacen } = nuevo()
  await adquirir(servicio, base, ANA, 'pestana_ana_1')
  const antes = structuredClone([...almacen.filas.values()])
  almacen.fallarProxima = new Error('caída')
  await assert.rejects(adquirir(servicio, base, BETO, 'pestana_beto_1'))
  assert.deepEqual([...almacen.filas.values()], antes)
})

// ── B1: protección dentro de la transacción principal de registración ──────────────────────────────────────────────────────────────────────
test('B1: protegerEnTransaccion retiene la exclusión hasta el cierre de la transacción: un competidor no adquiere aunque la reserva venza durante la registración', async () => {
  const { servicio, base, reloj } = nuevo()
  const ana = await adquirir(servicio, base, ANA, 'pestana_ana_1')
  const tx = crearTxMemoria()
  const orden = []
  const proteccion = await servicio.protegerEnTransaccion({ tx, documentoId: DOC, token: ana.token, instanciaId: 'pestana_ana_1' })
  // La reserva vence DURANTE la registración y Beto intenta tomarla: debe quedar esperando el final de la transacción.
  reloj.avanzar(T.vencimientoMs + 1)
  const competidor = adquirir(servicio, base, BETO, 'pestana_beto_1').then((r) => { orden.push('beto-adquiere'); return r }, (e) => { orden.push(`beto-rechazado:${e.code}`) })
  await new Promise((resolver) => setTimeout(resolver, 20))
  assert.deepEqual(orden, [], 'mientras la transacción sigue abierta nadie adquiere ni reemplaza la reserva')
  orden.push('registracion-termina')
  await proteccion.liberar()
  tx.commit()
  await competidor
  assert.deepEqual(orden, ['registracion-termina', 'beto-adquiere'])
})

test('B1: liberar dentro de la transacción borra la reserva al COMMIT; si la transacción se REVIERTE, la reserva se conserva', async () => {
  const confirmada = nuevo()
  const ana = await adquirir(confirmada.servicio, confirmada.base, ANA, 'pestana_ana_1')
  const tx1 = crearTxMemoria()
  await (await confirmada.servicio.protegerEnTransaccion({ tx: tx1, documentoId: DOC, token: ana.token, instanciaId: 'pestana_ana_1' })).liberar()
  tx1.commit()
  assert.equal((await confirmada.servicio.estado(confirmada.base)).reservada, false, 'tras el cierre satisfactorio la factura queda libre')

  const revertida = nuevo()
  const beto = await adquirir(revertida.servicio, revertida.base, BETO, 'pestana_beto_1')
  const tx2 = crearTxMemoria()
  await (await revertida.servicio.protegerEnTransaccion({ tx: tx2, documentoId: DOC, token: beto.token, instanciaId: 'pestana_beto_1' })).liberar()
  tx2.rollback()
  const estado = await revertida.servicio.estado(revertida.base)
  assert.deepEqual([estado.reservada, estado.titular.login], [true, 'beto'], 'si la registración se revierte la reserva se conserva y puede reintentar')
  assert.equal((await revertida.servicio.validar({ ...revertida.base, token: beto.token, instanciaId: 'pestana_beto_1' })).login, 'beto')
})

test('B1: con la reserva vencida, reemplazada, ajena o de otra instancia la protección rechaza ANTES de que la operación continúe y no retiene el lock', async () => {
  const { servicio, base, reloj } = nuevo()
  const ana = await adquirir(servicio, base, ANA, 'pestana_ana_1')
  const intentar = async (token, instanciaId) => {
    const tx = crearTxMemoria()
    try { return await servicio.protegerEnTransaccion({ tx, documentoId: DOC, token, instanciaId }) } finally { tx.rollback() }
  }
  await assert.rejects(intentar(undefined, 'pestana_ana_1'), rechazo('RESERVA_REQUERIDA'))
  await assert.rejects(intentar(ana.token, 'pestana_ana_2'), rechazo('RESERVA_INVALIDA'))
  reloj.avanzar(T.vencimientoMs)
  await assert.rejects(intentar(ana.token, 'pestana_ana_1'), rechazo('RESERVA_VENCIDA'))
  const beto = await adquirir(servicio, base, BETO, 'pestana_beto_1')
  await assert.rejects(intentar(ana.token, 'pestana_ana_1'), rechazo('RESERVA_INVALIDA'), 'el operador anterior no registra sobre el trabajo del nuevo')
  assert.equal((await servicio.renovar({ ...base, token: beto.token, instanciaId: 'pestana_beto_1' })).titular.login, 'beto', 'el nuevo titular sigue operando: el lock se soltó')
})
