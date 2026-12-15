import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { registerServiceWorker } from './lib/pwa'
import { initComfort } from './lib/comfort'
import { STORAGE_KEY, loadBangla } from './i18n/core'

// Text size and calmer motion, applied before the first paint
initComfort()

// Makes the app installable and lets it receive push notifications
registerServiceWorker()

// Bangla chosen earlier on this device: fetch its text first, so the first screen is already in Bangla.
// Everyone else never downloads it.
const storedLanguage = (() => {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
})()
const languageReady = storedLanguage === 'bn' ? loadBangla().catch(() => undefined) : Promise.resolve()

void languageReady.then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
