import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import { installMonitor } from './lib/monitor'
installMonitor()   // errores sin capturar → registro del servidor (solo con sesión iniciada)
if (import.meta.env.VITE_BUILD_TAG) (window as any).__ccBuild = import.meta.env.VITE_BUILD_TAG   // marca de compilación (pruebas)
import { registerSW } from 'virtual:pwa-register'
// Versión nueva: se avisa con un botón (no se recarga sola para no perder una venta a medio hacer).
// Se revisa cada 15 minutos y al volver a la pestaña.
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() { (window as any).__ccUpdate = () => updateSW(true); window.dispatchEvent(new Event('cc:update')) },
  onRegisteredSW(_url, r) {
    if (!r) return
    const check = () => { if (navigator.onLine) r.update().catch(() => {}) }
    setInterval(check, 15 * 60 * 1000); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
  },
})
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
