import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

function commit(): string {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim()
  } catch {
    return 'dev'
  }
}

// Dates in the tests are Italian. Set here and not in the npm script, where `TZ=…` does not work on Windows.
if (process.env.VITEST) process.env.TZ = 'Europe/Rome'

// Served from https://<user>.github.io/gym-app/ in production.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/gym-app/' : '/',
  // .map files are published but not referenced: they let a diagnostics report be traced to the source
  build: { sourcemap: 'hidden' },
  define: {
    __APP_VERSION__: JSON.stringify(command === 'build' ? commit() : 'dev'),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Liftly',
        short_name: 'Liftly',
        description: 'Allenamenti, carichi, peso e progressi: il tuo diario di palestra.',
        lang: 'it',
        theme_color: '#191919',
        background_color: '#0f0f10',
        display: 'standalone',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
}))
