import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import './index.css'
import { diag, startDiagnostics } from './lib/diag'
import { flushAll } from './lib/store'
import { startAutoSync, syncIdle } from './lib/sync'

startDiagnostics()
// Ask the browser to keep IndexedDB data even under storage pressure.
void navigator.storage?.persist?.()
startAutoSync()

/*
 * A new version is installed in the background. Instead of reloading while the app is in use
 * (which felt like a freeze between pages and could drop the last edits), reload when it goes
 * to background, after pending saves and the sync are done.
 */
let updateReady = false
async function reloadForUpdate() {
  diag('ricarica per aggiornamento (in background)')
  await flushAll()
  await Promise.race([syncIdle(), new Promise((r) => setTimeout(r, 5000))])
  if (document.visibilityState === 'hidden') window.location.reload()
}
document.addEventListener('visibilitychange', () => {
  if (updateReady && document.visibilityState === 'hidden') void reloadForUpdate()
})
registerSW({
  immediate: true,
  onNeedReload() {
    diag('nuova versione pronta')
    updateReady = true
    if (document.visibilityState === 'hidden') void reloadForUpdate()
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
