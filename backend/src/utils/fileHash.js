import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'

export const calcularSha256Archivo = (filePath) =>
  new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(filePath)

    stream.on('error', reject)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
  })
