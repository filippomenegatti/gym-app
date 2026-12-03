import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import './index.css'
import { startAutoSync } from './lib/sync'

// Ask the browser to keep IndexedDB data even under storage pressure.
void navigator.storage?.persist?.()
startAutoSync()
registerSW({ immediate: true })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
