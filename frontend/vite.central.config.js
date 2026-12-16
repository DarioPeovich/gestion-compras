import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config.js'

// SES Central comparte el código y la configuración del frontend; cambian la raíz de publicación, la página de entrada, el puerto y la salida.
export default defineConfig((entorno) => mergeConfig(base(entorno), {
  base: '/',
  server: { port: 4177, open: false },
  build: { outDir: 'dist-central', rollupOptions: { input: 'central.html' } },
}))
