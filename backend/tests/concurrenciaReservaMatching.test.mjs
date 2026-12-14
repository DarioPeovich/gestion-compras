import assert from 'node:assert/strict'
import test from 'node:test'

import { crearAlmacenReservasPg } from '../src/services/almacenReservasDocumentoPg.js'
import { MAXIMO_CONFIRMACIONES_SIMULTANEAS, crearMatchingOperativoDocumentoService } from '../src/services/matchingOperativoDocumentoService.js'

// Concurrencia que evita agotar el pool de Prisma: cola por empresa y documento antes de abrir la transacción, y tope por empresa de secciones
// protegidas de confirmación. Sin base de datos: se cuentan las transacciones y secciones abiertas a la vez con dobles.

const asentar = () => new Promise((r) => setImmediate(r))
const compuerta = () => { let abrir, fallar; const espera = new Promise((ok, mal) => { abrir = ok; fallar = mal }); return { espera, abrir, fallar } }

// Cliente mínimo: cada $transaction cuenta como una conexión retenida hasta que termina.
const clienteDoble = () => {
  const db = { abiertas: [], $transaction: async (fn) => fn({ $executeRaw: async () => 0 }) }
  return db
}
const transaccionar = (db, documentoId, nombre) => {
  const fin = compuerta()
  const resultado = crearAlmacenReservasPg(db).transaccion(documentoId, async () => { db.abiertas.push(nombre); await fin.espera; return nombre })
  resultado.catch(() => {})
  return { resultado, fin }
}

test('mismo documento: la siguiente operación no abre su transacción hasta que termina la anterior, también si falla', async () => {
  const db = clienteDoble()
  const a = transaccionar(db, 'doc', 'a')
  const b = transaccionar(db, 'doc', 'b')
  const c = transaccionar(db, 'doc', 'c')
  await asentar()
  assert.deepEqual(db.abiertas, ['a'])
  a.fin.fallar(new Error('falla a'))
  await assert.rejects(a.resultado, /falla a/)
  await asentar()
  assert.deepEqual(db.abiertas, ['a', 'b'])
  b.fin.abrir()
  await asentar()
  assert.deepEqual(db.abiertas, ['a', 'b', 'c'])
  c.fin.abrir()
  assert.equal(await c.resultado, 'c')
  // La cola quedó libre: una operación posterior arranca sin esperar.
  const d = transaccionar(db, 'doc', 'd')
  await asentar()
  assert.equal(db.abiertas.at(-1), 'd')
  d.fin.abrir()
  await d.resultado
})

test('otro documento u otra empresa no esperan', async () => {
  const empresaA = clienteDoble()
  const empresaB = clienteDoble()
  const tareas = [transaccionar(empresaA, 'doc', 'a1'), transaccionar(empresaA, 'otro', 'a2'), transaccionar(empresaB, 'doc', 'b1')]
  await asentar()
  assert.deepEqual(empresaA.abiertas, ['a1', 'a2'])
  assert.deepEqual(empresaB.abiertas, ['b1'])
  tareas.forEach((t) => t.fin.abrir())
  await Promise.all(tareas.map((t) => t.resultado))
})

// Servicio con la sección protegida sustituida por una compuerta: cada confirmación queda «dentro» hasta que la prueba la libera.
const montarServicio = () => {
  const secciones = []
  const servicio = crearMatchingOperativoDocumentoService({
    contextoService: {
      obtenerContexto: async ({ id }) => ({
        documento: { id, proveedor: { id: 1 } },
        matching: Array.from({ length: 6 }, (_, i) => ({ numeroLinea: i + 1, codigoProveedor: `C${i + 1}`, descripcion: 'x', tipoLinea: 'ARTICULO' })),
      }),
    },
    reservas: {
      conReservaVigente: ({ empresaId, documentoId }) => {
        const fin = compuerta()
        secciones.push({ empresaId, documentoId, fin })
        return fin.espera
      },
    },
  })
  const db = { compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 83 }) } }
  const confirmar = (empresaId, documentoId, numeroLinea) => {
    const p = servicio.confirmarRenglon({ db, empresaId, windevApiUrl: 'http://x', documentoId, numeroLinea, usuarioId: 'u', reserva: { token: 't', instanciaId: 'i' }, cuerpo: { articuloId: 5 } })
    p.catch(() => {})
    return p
  }
  return { secciones, confirmar }
}
const PENDIENTE = { estado: 'PENDIENTE' }

test('tope de confirmaciones simultáneas por empresa: el resto espera turno y el turno se libera también ante errores', async () => {
  assert.equal(MAXIMO_CONFIRMACIONES_SIMULTANEAS, 2)
  const { secciones, confirmar } = montarServicio()
  const tareas = [1, 2, 3, 4, 5].map((n) => confirmar('empresa', `doc${n}`, 1))
  await asentar()
  assert.equal(secciones.length, 2)

  secciones[0].fin.fallar(new Error('sección caída'))
  await assert.rejects(tareas[0], /sección caída/)
  await asentar()
  assert.equal(secciones.length, 3)

  secciones[1].fin.fallar(new Error('otra caída'))
  secciones[2].fin.abrir(PENDIENTE)
  await asentar()
  assert.equal(secciones.length, 5)
  secciones[3].fin.abrir(PENDIENTE)
  secciones[4].fin.abrir(PENDIENTE)
  await Promise.allSettled(tareas)

  // No quedaron turnos retenidos: vuelven a entrar dos a la vez.
  const despues = [confirmar('empresa', 'doc1', 1), confirmar('empresa', 'doc2', 1), confirmar('empresa', 'doc3', 1)]
  await asentar()
  assert.equal(secciones.length, 7)
  secciones[5].fin.abrir(PENDIENTE)
  secciones[6].fin.abrir(PENDIENTE)
  await asentar()
  secciones[7].fin.abrir(PENDIENTE)
  await Promise.all(despues)
})

test('una empresa con los turnos ocupados no demora a otra', async () => {
  const { secciones, confirmar } = montarServicio()
  const tareas = [confirmar('A', 'd1', 1), confirmar('A', 'd2', 1), confirmar('A', 'd3', 1), confirmar('B', 'd4', 1), confirmar('B', 'd5', 1)]
  await asentar()
  assert.deepEqual(secciones.map((s) => s.empresaId).sort(), ['A', 'A', 'B', 'B'])
  secciones.forEach((s) => s.fin.abrir(PENDIENTE))
  await asentar()
  secciones.at(-1).fin.abrir(PENDIENTE)
  await Promise.all(tareas)
})

test('una factura usa un solo turno: sus renglones pasan de a uno en orden de llegada, también tras un fallo, y otra factura no espera la tanda', async () => {
  const { secciones, confirmar } = montarServicio()
  const tanda = [1, 2, 3].map((n) => confirmar('empresa', 'tanda', n))
  await asentar()
  const otra = confirmar('empresa', 'otra', 1)
  await asentar()
  // Entran el primer renglón de la tanda y la otra factura, que tomó el segundo turno.
  assert.deepEqual(secciones.map((s) => s.documentoId), ['tanda', 'otra'])

  secciones[0].fin.fallar(new Error('cae el primero'))
  await assert.rejects(tanda[0], /cae el primero/)
  await asentar()
  assert.deepEqual(secciones.map((s) => s.documentoId), ['tanda', 'otra', 'tanda'])
  secciones[2].fin.abrir({ estado: 'PENDIENTE', orden: 2 })
  assert.equal((await tanda[1]).orden, 2)
  await asentar()
  secciones[3].fin.abrir({ estado: 'PENDIENTE', orden: 3 })
  assert.equal((await tanda[2]).orden, 3)
  secciones[1].fin.abrir(PENDIENTE)
  await otra
})
