import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import headers from './security-headers.json'   // las mismas cabeceras que publica Vercel (vercel.json)

// versión publicada: el commit que compila Vercel, o 'local'
const version = (process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || 'local').slice(0, 7)

// vista previa contra un Supabase local (pruebas de pantalla): la misma política de seguridad, más esa dirección local
const local = (process.env.VITE_SUPABASE_URL || '').match(/^http:\/\/(127\.0\.0\.1|localhost):\d+$/)?.[0]
const csp = headers['Content-Security-Policy']
const previewHeaders = local ? { ...headers, 'Content-Security-Policy': csp.replace("connect-src 'self'", `connect-src 'self' ${local}`).replace("img-src 'self'", `img-src 'self' ${local}`) } : headers

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['apple-touch-icon.png', 'servtec.png', 'favicon.ico'],
      manifest: {
        name: 'Administrativo · ServTec GS', short_name: 'Administrativo', description: 'Vende, cobra y controla tu comercio: ventas, caja, inventario y reportes',
        lang: 'es', start_url: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#1240e0',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico,webmanifest}'],
        navigateFallback: '/index.html',
        // Los datos de Supabase NO se guardan en el service worker: la app los maneja con su propio almacenamiento.
        runtimeCaching: [
          // fotos de productos y logos: quedan guardadas en el equipo para vender sin internet
          { urlPattern: /\/storage\/v1\/object\/public\/(productos|logos)\/.*/i, handler: 'CacheFirst', options: { cacheName: 'imagenes', expiration: { maxEntries: 800, maxAgeSeconds: 60 * 60 * 24 * 90 }, cacheableResponse: { statuses: [0, 200] } } },
          { urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i, handler: 'CacheFirst', options: { cacheName: 'fuentes', expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 } } },
        ],
      },
    }),
  ],
  server: { port: 5173 },
  preview: { headers: previewHeaders },
})
