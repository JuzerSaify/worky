/**
 * Runtime for React artifacts. Built to resources/artifact/runtime.js (an IIFE) and loaded by
 * the sandboxed artifact page. Compiled artifact code calls `require` for its imports; only the
 * libraries below are available, the same set Claude-style artifacts expect.
 */
import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMClient from 'react-dom/client'
import * as JsxRuntime from 'react/jsx-runtime'
import * as Lucide from 'lucide-react'
import * as Recharts from 'recharts'

const MODULES: Record<string, unknown> = {
  react: React,
  'react-dom': ReactDOM,
  'react-dom/client': ReactDOMClient,
  'react/jsx-runtime': JsxRuntime,
  'react/jsx-dev-runtime': JsxRuntime,
  'lucide-react': Lucide,
  recharts: Recharts
}

function report(message: string) {
  try {
    parent.postMessage({ source: 'worky-artifact', kind: 'error', message: String(message).slice(0, 4000) }, '*')
  } catch {
    /* no parent */
  }
}

function showError(title: string, message: string) {
  const el = document.getElementById('root') ?? document.body
  el.innerHTML = ''
  const box = document.createElement('div')
  box.style.cssText = 'margin:24px;padding:16px 18px;border-radius:12px;border:1px solid #fca5a5;background:#fef2f2;color:#991b1b;font:13px/1.55 ui-sans-serif,system-ui,sans-serif'
  const h = document.createElement('div')
  h.style.cssText = 'font-weight:600;margin-bottom:6px'
  h.textContent = title
  const pre = document.createElement('pre')
  pre.style.cssText = 'margin:0;white-space:pre-wrap;font:12px/1.55 ui-monospace,Menlo,Consolas,monospace'
  pre.textContent = message
  box.append(h, pre)
  el.append(box)
}

function req(name: string): unknown {
  if (name in MODULES) return MODULES[name]
  if (/\.css$/.test(name)) return {}
  throw new Error(`"${name}" isn't available in artifacts. You can import react, lucide-react and recharts, and use Tailwind classes.`)
}

class Boundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    report(error.stack || error.message)
  }
  render() {
    if (this.state.error) {
      return React.createElement(
        'div',
        { style: { margin: 24, padding: '16px 18px', borderRadius: 12, border: '1px solid #fca5a5', background: '#fef2f2', color: '#991b1b', font: '13px/1.55 ui-sans-serif,system-ui,sans-serif' } },
        React.createElement('div', { style: { fontWeight: 600, marginBottom: 6 } }, 'This component crashed'),
        React.createElement('pre', { style: { margin: 0, whiteSpace: 'pre-wrap', font: '12px/1.55 ui-monospace,Menlo,Consolas,monospace' } }, this.state.error.message)
      )
    }
    return this.props.children
  }
}

/** Run compiled (CommonJS) artifact code and render its default export. */
function run(code: string) {
  const module = { exports: {} as Record<string, unknown> }
  try {
    new Function('require', 'module', 'exports', 'React', code)(req, module, module.exports, React)
  } catch (err: any) {
    report(err?.stack || String(err))
    return showError('This component failed to run', String(err?.message ?? err))
  }
  const exp = module.exports
  const Component = (exp.default ?? Object.values(exp).find((v) => typeof v === 'function')) as React.ComponentType | undefined
  if (typeof Component !== 'function') {
    const msg = 'The artifact has no component to show. Default-export a React component, e.g. `export default function App() { … }`.'
    report(msg)
    return showError('Nothing to render', msg)
  }
  ReactDOMClient.createRoot(document.getElementById('root')!).render(React.createElement(Boundary, null, React.createElement(Component)))
}

;(window as any).__worky = { run, report, showError }
