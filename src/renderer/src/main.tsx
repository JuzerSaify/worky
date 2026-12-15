import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { QuickAsk } from './features/quick/QuickAsk'
import './styles.css'

// The same page serves the quick-ask bar (#quick), a small window of its own.
const quick = window.location.hash === '#quick'

createRoot(document.getElementById('root')!).render(<StrictMode>{quick ? <QuickAsk /> : <App />}</StrictMode>)
