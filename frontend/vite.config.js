import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const directorioActual = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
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
})
