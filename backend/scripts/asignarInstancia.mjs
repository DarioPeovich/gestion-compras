import { AsignacionInstanciaError, asignarInstanciaEmpresa } from '../src/services/instanciaEmpresaService.js'

// Asigna una empresa INACTIVA a la instancia A o B (documento 10, sección 20.8). Sólo para pruebas: el traslado de una activa es trasladarEmpresa.mjs.
//
//   node --env-file=<configuración> scripts/asignarInstancia.mjs --empresa <id> --instancia <A|B> [--execute]
//
// Sin --execute sólo informa el plan. Usa SES_GLOBAL_DATABASE_URL.
const argumentos = process.argv.slice(2)
const valor = (nombre) => { const i = argumentos.indexOf(nombre); return i >= 0 ? argumentos[i + 1] : undefined }

try {
  const informe = await asignarInstanciaEmpresa({ empresaId: valor('--empresa'), instanciaId: valor('--instancia'), ejecutar: argumentos.includes('--execute') })
  console.log(JSON.stringify(informe, null, 2))
  process.exit(0)
} catch (error) {
  console.error(error instanceof AsignacionInstanciaError ? error.message : error)
  process.exit(1)
}
