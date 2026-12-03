import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './ui/global.css'
import App from './App'
import { registerServiceWorker } from './app/pwa'
import { loadStore } from './data/store'

const root = createRoot(document.getElementById('root')!)

// The encrypted data is opened before the first screen, so nothing flashes or resets.
void loadStore().then(() => {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  registerServiceWorker()
})
