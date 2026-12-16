import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const directorioActual = path.dirname(fileURLToPath(import.meta.url))

// SES Compras se publica bajo /compras/ (documento 10, sección 20.7); el servidor de desarrollo sigue en la raíz.
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/compras/' : '/',

  server: {
    host: true,
    port: 4174,
    strictPort: true,
  },

  plugins: [
    react(),
    tailwindcss(),
  ],

  resolve: {
    alias: {
      '@': path.resolve(directorioActual, './src'),
    },
  },
}))
