import { test, expect, sql } from './ayuda'

// Corre al final: ningún recorrido dejó errores de pantalla registrados por el monitoreo (041).
test('Ningún recorrido dejó errores registrados por el monitoreo', async () => {
  expect(sql('select count(*) from client_errors')).toBe('0')
})
