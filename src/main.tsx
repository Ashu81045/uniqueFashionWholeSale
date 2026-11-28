import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Prevent accidental mouse wheel value changes on number and numeric inputs
window.addEventListener(
  'wheel',
  () => {
    if (
      document.activeElement instanceof HTMLInputElement &&
      (document.activeElement.type === 'number' ||
        document.activeElement.inputMode === 'numeric' ||
        document.activeElement.inputMode === 'decimal')
    ) {
      document.activeElement.blur()
    }
  },
  { passive: true },
)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
