import { defineConfig } from '@playwright/test'

// Prueba de humo contra producción: solo lectura, sin contraseñas ni datos.
export default defineConfig({
  testDir: 'humo',
  workers: 1,
  retries: 1,                // un corte de red momentáneo no debe dar una falsa alarma
  timeout: 120_000,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { baseURL: process.env.HUMO_URL || 'https://sistema.servtecgs.cl', trace: 'off', screenshot: 'only-on-failure' },
})
