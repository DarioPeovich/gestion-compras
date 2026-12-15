import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config.js'

// SES Central comparte el código y la configuración del frontend; sólo cambian la página de entrada, el puerto y la carpeta de salida.
export default mergeConfig(base, defineConfig({
  server: { port: 4177, open: false },
  build: { outDir: 'dist-central', rollupOptions: { input: 'central.html' } },
}))
