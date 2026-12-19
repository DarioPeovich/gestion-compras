import assert from 'node:assert/strict'
import test from 'node:test'

import { describirInstancias, etapaActualizacion, notaEstadoActual, reconocerVersion } from '../src/components/admin/estadoActualizacion.js'
import { resumirCiclo } from '../src/components/admin/estadoDistribucion.js'

// Documento 10, sección 21.6: la etapa del asistente sale del estado real del servidor, sin suponer que una versión distinta es una versión nueva.
const escenario = ({ estableVersion = 'v1', pilotoVersion = 'v2', piloto = {}, empresas = [], mantenimientos = {} } = {}) => {
  const instancias = [{ id: 'A', rol: 'ESTABLE', version: estableVersion }, { id: 'B', rol: 'PILOTO', version: pilotoVersion, versionAprobada: null, empresaPilotoId: null, pilotoIniciadoEn: null, ...piloto }]
  const lista = empresas.length > 0 ? empresas : [
    { id: '1', razonSocial: 'Alfa', activa: true, instanciaId: 'A' },
    { id: '2', razonSocial: 'Beta', activa: true, instanciaId: 'A' },
  ]
  const ciclo = resumirCiclo({ instancias, empresas: lista }, lista.map((e) => ({ empresaId: e.id, razonSocial: e.razonSocial, estado: mantenimientos[e.id] ?? 'NINGUNO', peticiones: [] })))
  return { ciclo, estado: { instancias, empresas: lista } }
}

const instanciaB = (extra = {}) => ({ id: 'B', responde: true, versionEnEjecucion: 'v2', ...extra })
const instalacion = (extra = {}) => ({ id: 'op', tipo: 'instalacion', estado: 'COMPLETADA', version: 'v2', instancia: 'B', ...extra })
const promocion = () => ({ id: 'op', tipo: 'distribucion', accion: 'promover', estado: 'COMPLETADA', version: 'v2', instancia: 'B' })

test('sin empresa piloto, una versión distinta de la oficial no se presume nueva', () => {
  const { ciclo } = escenario()
  const etapa = (contexto) => etapaActualizacion(ciclo, contexto)

  // Después de promover, la instancia vacía conserva la versión anterior: sólo hay que ofrecer buscar una nueva.
  const anterior = etapa({ instancia: instanciaB(), operacion: promocion() })
  assert.deepEqual([anterior.etapa, anterior.paso, anterior.titulo, anterior.puedeUtilizar, anterior.enProceso], ['instalar', 'dudosa', 'Buscar nueva versión', true, false])
  assert.equal(etapa({ instancia: instanciaB(), operacion: null }).paso, 'dudosa', 'sin dato de la última operación tampoco se presume')
  assert.equal(etapa({ instancia: instanciaB(), operacion: instalacion({ instancia: 'A' }) }).paso, 'dudosa', 'una instalación en otra instancia no cuenta')
  assert.equal(etapa({ instancia: instanciaB(), operacion: instalacion({ version: 'v3' }) }).paso, 'dudosa', 'otra versión instalada no cuenta')
  assert.equal(etapa({ instancia: instanciaB(), operacion: instalacion({ estado: 'FALLIDA' }) }).paso, 'dudosa', 'una instalación que falló no cuenta')

  // La decisión expresa de la persona la reconoce, pero sólo para esa versión.
  const elegida = etapa({ instancia: instanciaB(), operacion: promocion(), versionElegida: 'v2' })
  assert.deepEqual([elegida.etapa, elegida.paso, elegida.reconocida], ['evaluar', 'elegir', 'elegida'])
  assert.equal(etapa({ instancia: instanciaB(), operacion: promocion(), versionElegida: 'v9' }).paso, 'dudosa')
})

test('una instalación completada y coherente se reconoce como la versión nueva', () => {
  const { ciclo } = escenario()
  const etapa = etapaActualizacion(ciclo, { instancia: instanciaB(), operacion: instalacion() })
  assert.deepEqual([etapa.etapa, etapa.paso, etapa.reconocida, etapa.enProceso], ['evaluar', 'elegir', 'instalada', true])
  assert.equal(etapa.hecho[0], 'Versión v2 instalada en la instancia B.')

  const anterior = etapaActualizacion(ciclo, { instancia: instanciaB(), operacion: instalacion({ tipo: undefined }) })
  assert.equal(anterior.paso, 'elegir', 'las instalaciones anteriores a 6C no traían el tipo')
})

test('ante inconsistencias o intervenciones no se reconoce ni se puede utilizar la versión', () => {
  const { ciclo } = escenario()
  const casos = [
    ['instancia sin consultar', { instancia: null, operacion: instalacion() }],
    ['instancia que no responde', { instancia: instanciaB({ responde: false }), operacion: instalacion() }],
    ['ejecuta otra versión', { instancia: instanciaB({ versionEnEjecucion: 'v3' }), operacion: instalacion() }],
    ['operación que requiere intervención', { instancia: instanciaB(), operacion: instalacion({ estado: 'REQUIERE_INTERVENCION' }) }],
  ]
  for (const [nombre, contexto] of casos) {
    const etapa = etapaActualizacion(ciclo, { ...contexto, versionElegida: 'v2' })
    assert.deepEqual([etapa.etapa, etapa.paso, etapa.puedeUtilizar], ['instalar', 'inconsistente', false], nombre)
    assert.ok(etapa.texto.length > 0, nombre)
  }
  assert.equal(etapaActualizacion(ciclo, { instancia: instanciaB(), operacion: instalacion({ estado: 'EN_CURSO' }) }).paso, 'en_curso')

  const conEmpresa = escenario({ empresas: [{ id: '1', razonSocial: 'Alfa', activa: true, instanciaId: 'B' }] })
  assert.equal(etapaActualizacion(conEmpresa.ciclo, { instancia: instanciaB(), operacion: instalacion() }).paso, 'inconsistente', 'empresas en PILOTO sin empresa piloto')
  const aprobada = escenario({ piloto: { versionAprobada: 'v2' } })
  assert.equal(reconocerVersion(aprobada.ciclo, { instancia: instanciaB(), operacion: instalacion() }).estado, 'inconsistente')
})

test('una versión sin registrar o igual a la oficial no es una versión nueva', () => {
  assert.equal(etapaActualizacion(escenario({ pilotoVersion: null }).ciclo).paso, 'sin_version')
  const igual = etapaActualizacion(escenario({ pilotoVersion: 'v1' }).ciclo, { instancia: instanciaB({ versionEnEjecucion: 'v1' }), operacion: instalacion({ version: 'v1' }) })
  assert.deepEqual([igual.etapa, igual.paso, igual.puedeUtilizar], ['instalar', 'igual', false])
})

test('una empresa inactiva asignada a la instancia disponible no cuenta como empresa', () => {
  const { ciclo } = escenario({ empresas: [{ id: '1', razonSocial: 'Alfa', activa: true, instanciaId: 'A' }, { id: '9', razonSocial: 'Vieja', activa: false, instanciaId: 'B' }] })
  assert.equal(etapaActualizacion(ciclo, { instancia: instanciaB(), operacion: instalacion() }).paso, 'elegir')
})

test('con empresa piloto elegida, la etapa sigue al estado persistido: evaluar, distribuir y finalizar', () => {
  const alfa = { id: '1', razonSocial: 'Alfa', activa: true, instanciaId: 'A' }
  const beta = { id: '2', razonSocial: 'Beta', activa: true, instanciaId: 'A' }
  const mantenimientos = {}
  const piloto = { empresaPilotoId: '1' }
  const ver = () => etapaActualizacion(escenario({ piloto, empresas: [alfa, beta], mantenimientos }).ciclo)

  // Evaluar: anunciar, avisar, confirmar, actualizar y habilitar la empresa piloto.
  const pasos = () => [ver().etapa, ver().paso]
  assert.deepEqual(pasos(), ['evaluar', 'anunciar'])
  mantenimientos[1] = 'AVISO'
  assert.deepEqual(pasos(), ['evaluar', 'aviso'])
  mantenimientos[1] = 'BLOQUEADO'
  assert.deepEqual(pasos(), ['evaluar', 'confirmar'])
  mantenimientos[1] = 'LISTO'
  assert.deepEqual(pasos(), ['evaluar', 'actualizar'])
  mantenimientos[1] = 'NO_DISPONIBLE'
  assert.deepEqual(pasos(), ['evaluar', 'sin_respuesta'])

  Object.assign(alfa, { instanciaId: 'B' })
  Object.assign(piloto, { pilotoIniciadoEn: '2026-12-17T10:00:00Z' })
  mantenimientos[1] = 'LISTO'
  assert.deepEqual(pasos(), ['evaluar', 'habilitar'])
  delete mantenimientos[1]
  // Puede quedar así días: sigue en evaluación, sin presionar a aprobar.
  assert.deepEqual(pasos(), ['evaluar', 'aprobar'])
  assert.match(ver().texto, /minutos, horas o días/)
  assert.equal(ver().enProceso, true)

  // Distribuir.
  piloto.versionAprobada = 'v2'
  assert.deepEqual(pasos(), ['distribuir', 'preparar'])
  mantenimientos[2] = 'AVISO'
  assert.deepEqual(pasos(), ['distribuir', 'aviso'])
  mantenimientos[2] = 'LISTO'
  assert.deepEqual(pasos(), ['distribuir', 'distribuir'])
  Object.assign(beta, { instanciaId: 'B' })
  assert.deepEqual(pasos(), ['distribuir', 'habilitar'])
  piloto.versionAprobada = null
  assert.deepEqual(pasos(), ['distribuir', 'reanudar'], 'suspendida: se reanuda aprobando de nuevo')
  piloto.versionAprobada = 'v2'

  // Finalizar.
  delete mantenimientos[2]
  assert.deepEqual(pasos(), ['finalizar', 'pendiente'], 'completo: la finalización es automática, sin una decisión de la persona')
  assert.deepEqual(ver().hecho, [
    'Versión v2 instalada en la instancia B.', 'Empresa piloto elegida: Alfa.', `Alfa actualizada (desde el ${new Date('2026-12-17T10:00:00Z').toLocaleDateString('es-AR')}).`,
    'Versión v2 aprobada para distribuir.', '2 de 2 empresas activas actualizadas.',
  ])
})

test('con la empresa piloto inactiva no se continúa', () => {
  const inactiva = escenario({ piloto: { empresaPilotoId: '1' }, empresas: [{ id: '1', razonSocial: 'Alfa', activa: false, instanciaId: 'A' }] })
  assert.deepEqual([etapaActualizacion(inactiva.ciclo).etapa, etapaActualizacion(inactiva.ciclo).paso], ['evaluar', 'revisar'])
})

test('la información general rotula cada instancia según su estado real', () => {
  const sinPiloto = escenario()
  const rotulos = (escena, contexto) => describirInstancias(escena.estado, etapaActualizacion(escena.ciclo, contexto)).map((i) => [i.id, i.rotulo, i.nota, i.version])
  assert.deepEqual(rotulos(sinPiloto, { instancia: instanciaB(), operacion: promocion() }), [
    ['A', 'Versión oficial', '', 'v1'], ['B', 'Disponible para recibir una nueva versión', '', null],
  ])
  assert.deepEqual(rotulos(sinPiloto, { instancia: instanciaB(), operacion: instalacion() })[1], ['B', 'Instancia disponible', 'Nueva versión instalada, lista para evaluar.', 'v2'])
  assert.deepEqual(rotulos(sinPiloto, { instancia: instanciaB(), operacion: promocion(), versionElegida: 'v2' })[1], ['B', 'Instancia disponible', 'Versión elegida expresamente para evaluar.', 'v2'])

  const enEvaluacion = escenario({ piloto: { empresaPilotoId: '1', pilotoIniciadoEn: 'x' }, empresas: [{ id: '1', razonSocial: 'Alfa', activa: true, instanciaId: 'B' }, { id: '2', razonSocial: 'Beta', activa: true, instanciaId: 'A' }] })
  const descripcion = describirInstancias(enEvaluacion.estado, etapaActualizacion(enEvaluacion.ciclo))
  assert.deepEqual(descripcion.map((i) => [i.id, i.rotulo, i.empresas.map((e) => e.razonSocial)]), [['A', 'Versión oficial', ['Beta']], ['B', 'Nueva versión en evaluación', ['Alfa']]])
})

// Finalización automática (documento 10, 21.6): el asistente informa su situación; la promoción la pide el servidor.
const cicloCompleto = (estadoPromocion) => {
  const empresas = [{ id: '1', razonSocial: 'Alfa', activa: true, instanciaId: 'B' }, { id: '2', razonSocial: 'Beta', activa: true, instanciaId: 'B' }]
  return escenario({ piloto: { empresaPilotoId: '1', pilotoIniciadoEn: 'x', versionAprobada: 'v2' }, empresas })
}

test('con el ciclo completo muestra la finalización en curso, pendiente o fallida, sin exigir una decisión', () => {
  const { ciclo } = cicloCompleto()
  const con = (operacion) => etapaActualizacion(ciclo, { operacion })
  const pendiente = con(null)
  assert.deepEqual([pendiente.etapa, pendiente.paso, pendiente.enProceso], ['finalizar', 'pendiente', true])
  assert.match(pendiente.texto, /automática/)
  assert.equal(con({ tipo: 'distribucion', accion: 'distribuir', estado: 'COMPLETADA' }).paso, 'pendiente', 'otra operación no es la promoción')

  assert.equal(con({ tipo: 'distribucion', accion: 'promover', estado: 'EN_CURSO' }).paso, 'finalizando')
  for (const estado of ['FALLIDA', 'REQUIERE_INTERVENCION']) {
    const fallo = con({ tipo: 'distribucion', accion: 'promover', estado, mensaje: 'Empresa Beta: la base no verifica.' })
    assert.equal(fallo.paso, 'fallo')
    assert.match(fallo.texto, /NO está finalizada/)
    assert.match(fallo.texto, /la base no verifica/)
  }
  // Una promoción completada con el ciclo todavía completo (estado inconsistente) no se da por terminada: el ciclo sigue a la vista.
  assert.equal(con({ tipo: 'distribucion', accion: 'promover', estado: 'COMPLETADA', instancia: 'B', version: 'v2' }).paso, 'pendiente')
})

test('tras una promoción completada y coherente, la actualización figura finalizada hasta pedir otra', () => {
  // Después de promover: B (v2) es ESTABLE con las dos empresas y A (v1) quedó como PILOTO, sin aprobación.
  const instancias = [{ id: 'A', rol: 'PILOTO', version: 'v1', versionAprobada: null, empresaPilotoId: null, pilotoIniciadoEn: null }, { id: 'B', rol: 'ESTABLE', version: 'v2' }]
  const empresas = [{ id: '1', razonSocial: 'Alfa', activa: true, instanciaId: 'B' }, { id: '2', razonSocial: 'Beta', activa: true, instanciaId: 'B' }]
  const ciclo = resumirCiclo({ instancias, empresas }, empresas.map((e) => ({ empresaId: e.id, razonSocial: e.razonSocial, estado: 'NINGUNO', peticiones: [] })))
  const operacion = { tipo: 'distribucion', accion: 'promover', estado: 'COMPLETADA', instancia: 'B', version: 'v2', mensaje: 'La instancia B quedó ESTABLE con la versión v2; A quedó como PILOTO.' }
  const fin = etapaActualizacion(ciclo, { operacion, instancia: { id: 'A', responde: true, versionEnEjecucion: 'v1' } })
  assert.deepEqual([fin.etapa, fin.paso, fin.titulo, fin.enProceso, fin.puedeUtilizar], ['finalizar', 'finalizada', 'Actualización finalizada', false, false])
  assert.match(fin.texto, /quedó ESTABLE con la versión v2/)
  assert.match(fin.texto, /La instancia A queda disponible/)

  // Para empezar otra, la persona la pide expresamente: la versión heredada sigue sin presumirse nueva.
  assert.equal(etapaActualizacion(ciclo, { operacion, otra: true, instancia: { id: 'A', responde: true, versionEnEjecucion: 'v1' } }).paso, 'dudosa')
  // Una promoción que no coincide con las instancias actuales (otra versión oficial) no se muestra como resultado.
  assert.equal(etapaActualizacion(ciclo, { operacion: { ...operacion, version: 'v0' }, instancia: { id: 'A', responde: true, versionEnEjecucion: 'v1' } }).paso, 'dudosa')
  // Una promoción fallida no figura como finalizada.
  assert.notEqual(etapaActualizacion(ciclo, { operacion: { ...operacion, estado: 'FALLIDA' } }).paso, 'finalizada')
})

test('el registro de la última distribución se contrasta con el estado actual de sus empresas', () => {
  const operacion = { tipo: 'distribucion', accion: 'distribuir', estado: 'COMPLETADA', mensaje: 'Actualizadas: Beta. Falta habilitarlas desde SES Central.', empresas: [{ id: '2', razonSocial: 'Beta' }] }
  const alfa = { id: '1', razonSocial: 'Alfa', activa: true, instanciaId: 'B' }
  const beta = (instanciaId) => ({ id: '2', razonSocial: 'Beta', activa: true, instanciaId })
  const ciclo = (empresas, mantenimientos) => escenario({ piloto: { empresaPilotoId: '1', pilotoIniciadoEn: 'x', versionAprobada: 'v2' }, empresas, mantenimientos }).ciclo

  assert.match(notaEstadoActual(operacion, ciclo([alfa, beta('B')], {})), /Estado actual: Beta: ya habilitada y operando\./)
  assert.match(notaEstadoActual(operacion, ciclo([alfa, beta('B')], { 2: 'LISTO' })), /Estado actual: falta habilitar: Beta\./)
  assert.equal(notaEstadoActual(operacion, ciclo([alfa, beta('A')], {})), '', 'si no se actualizó, el registro es el estado')
  assert.equal(notaEstadoActual({ ...operacion, accion: 'aprobar' }, ciclo([alfa, beta('B')], {})), '', 'sólo la distribución habla de habilitar')
  assert.equal(notaEstadoActual(null, ciclo([alfa, beta('B')], {})), '')
})
