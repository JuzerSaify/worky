import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { QuickAsk } from './features/quick/QuickAsk'
import { LiveBar } from './features/live/LiveBar'
import './styles.css'

// The same page serves the quick-ask bar (#quick) and the Live bar (#live), small windows of their own.
const quick = window.location.hash === '#quick'
const live = window.location.hash === '#live'

// Errors nothing caught are remembered (with anything private taken out) for problem reports.
window.addEventListener('error', (e) => window.worky?.diagnostics.pageError(`${e.message}${e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : ''}`))
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason
  window.worky?.diagnostics.pageError(r instanceof Error ? r.message : String(r))
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>{live ? <LiveBar /> : quick ? <QuickAsk /> : <App />}</ErrorBoundary>
  </StrictMode>
)
