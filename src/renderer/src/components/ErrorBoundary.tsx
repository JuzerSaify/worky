import { Component, type ErrorInfo, type ReactNode } from 'react'
import { issueUrl } from '@shared/diagnostics'

interface State {
  error: Error | null
  stack?: string
}

/**
 * Catches a screen that fails to draw, so Worky shows a way back (and a way to report it)
 * instead of a blank window. Kept plain on purpose: it must work when the rest of the UI doesn't.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const stack = `${error.stack ?? error.message}\n${info.componentStack ?? ''}`.slice(0, 4000)
    this.setState({ stack })
    try {
      window.worky?.diagnostics.pageError(`Screen failed to draw: ${error.message}\n${stack}`)
    } catch {
      /* the bridge is missing too */
    }
  }

  private report = async () => {
    const { error, stack } = this.state
    if (!error) return
    try {
      const [snap, text] = await Promise.all([window.worky.diagnostics.snapshot(), window.worky.diagnostics.redact(`${error.message}\n\n${stack ?? ''}`)])
      const [message, ...rest] = text.split('\n')
      const url = issueUrl({
        title: `Screen failed to draw: ${message.slice(0, 90)}`,
        what: 'Worky showed “Something went wrong” instead of the app.',
        version: snap.version,
        os: snap.os,
        extra: ['```', message, ...rest.slice(0, 30), '```'].join('\n')
      })
      void window.worky.shell.openExternal(url)
    } catch {
      void window.worky?.shell.openExternal('https://github.com/JuzerSaify/worky/issues/new?template=bug_report.yml')
    }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="grid h-full place-items-center bg-background p-8 text-foreground">
        <div className="max-w-[420px] text-center">
          <h1 className="text-[19px] font-medium tracking-[-0.01em]">Something went wrong</h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">
            This screen couldn’t be shown. Your chats and settings are safe. Reloading usually fixes it.
          </p>
          <p className="mt-3 truncate rounded-lg bg-muted/60 px-3 py-1.5 font-mono text-[11.5px] text-muted-foreground" title={this.state.error.message}>
            {this.state.error.message}
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <button
              type="button"
              className="h-8 rounded-lg border px-3.5 text-[13px] font-medium hover:bg-accent"
              onClick={() => void this.report()}
            >
              Report this problem
            </button>
            <button type="button" className="h-8 rounded-lg bg-foreground px-3.5 text-[13px] font-medium text-background hover:opacity-90" onClick={() => location.reload()}>
              Reload Worky
            </button>
          </div>
        </div>
      </div>
    )
  }
}
