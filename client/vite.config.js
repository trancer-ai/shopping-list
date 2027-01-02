import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { stamp } from './stampServiceWorker.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

// Vite copies public/sw.js verbatim, so fill in its placeholders after the build.
function stampServiceWorker() {
  return {
    name: 'stamp-service-worker',
    closeBundle() {
      const outDir = resolve(__dirname, 'dist')
      const swPath = resolve(outDir, 'sw.js')
      const contents = readFileSync(swPath, 'utf8')
      const files = readdirSync(resolve(outDir, 'assets')).map((f) => `/assets/${f}`)
      writeFileSync(swPath, stamp(contents, String(Date.now()), files))
    }
  }
}

export default defineConfig({
  plugins: [react(), stampServiceWorker()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true }
    }
  },
  build: { outDir: 'dist' }
})
