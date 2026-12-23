import { defineConfig } from '@playwright/test'

// Recorridos de pantalla contra la aplicación compilada (vite preview) y un Supabase local con la semilla de pantallas.
// Corren en orden y comparten la base: cada archivo sigue la historia del anterior (venta → devolución → factura → cierre).
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: process.env.E2E_URL || 'http://localhost:4173',
    viewport: { width: 1366, height: 900 },
    locale: 'es-CL',
    trace: 'off',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
  },
})
