import { useState } from 'react'
import { useApp } from '@/store/app'
import { Button } from './ui/button'
import { Spinner } from './form'

/** Connect DeepSeek: paste a key, Worky checks it with DeepSeek, then keeps it in the keychain. */
export function DeepSeekKey({ compact = false, onSaved }: { compact?: boolean; onSaved?: () => void }) {
  const state = useApp((s) => s.deepseek)
  const setKeyState = useApp((s) => s.setKeyState)
  const toast = useApp((s) => s.toast)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await window.worky.deepseek.setKey(value)
      if (!res.ok) return setError(res.error ?? 'DeepSeek didn’t accept that key.')
      setValue('')
      setKeyState(await window.worky.deepseek.status())
      toast({ title: 'DeepSeek is connected', description: 'Worky is ready to work.', tone: 'success' })
      onSaved?.()
    } finally {
      setBusy(false)
    }
  }
  if (!state) return null
  if (state.hasKey)
    return (
      <div className="flex items-center gap-3 rounded-lg border bg-muted/40 py-1.5 pr-1.5 pl-3 text-xs">
        <span className="size-1.5 shrink-0 rounded-full bg-success" />
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          API key <span className="font-mono text-foreground">{state.hint}</span> saved in your system keychain
        </span>
        <Button
          size="xs"
          variant="ghost"
          onClick={async () => {
            await window.worky.deepseek.clearKey()
            setKeyState(await window.worky.deepseek.status())
          }}
        >
          Remove
        </Button>
      </div>
    )
  return (
    <div className="space-y-1.5">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim()) void save()
        }}
      >
        <input
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="sk-…  DeepSeek API key"
          autoComplete="off"
          spellCheck={false}
          aria-label="DeepSeek API key"
          className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-3 font-mono text-xs outline-none placeholder:font-sans placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
        />
        <Button size="sm" className="h-9" disabled={busy || !value.trim()} type="submit">
          {busy ? <Spinner className="size-3.5" /> : 'Connect'}
        </Button>
      </form>
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : (
        !compact && (
          <p className="text-xs text-muted-foreground">
            Create one at{' '}
            <button className="font-medium text-foreground hover:underline" onClick={() => window.worky.shell.openExternal('https://platform.deepseek.com/api_keys')}>
              platform.deepseek.com
            </button>
            . Worky checks it with DeepSeek, then keeps it encrypted on this computer.
          </p>
        )
      )}
    </div>
  )
}
