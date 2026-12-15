import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { formatBalance, type Balance } from '@shared/balance'
import { useApp } from '@/store/app'
import { cn } from '@/lib/utils'
import { Check, ExternalLink, RotateCw } from './icons'
import { Button } from './ui/button'
import { Spinner } from './form'

const DEEPSEEK = {
  signUp: 'https://platform.deepseek.com/sign_in',
  topUp: 'https://platform.deepseek.com/top_up',
  keys: 'https://platform.deepseek.com/api_keys'
}

const open = (url: string) => void window.worky.shell.openExternal(url)

type KeyResult = Awaited<ReturnType<typeof window.worky.deepseek.setKey>>

/** What a failed connect means, and the step that fixes it. */
function connectError(r: KeyResult): string {
  if (r.kind === 'auth') return 'DeepSeek didn’t accept that key. Copy it again from the API keys page (it starts with sk-), or create a new one.'
  if (r.kind === 'network') return 'Worky couldn’t reach DeepSeek. Check your internet connection, VPN or proxy, then try again.'
  return r.error ?? 'DeepSeek didn’t accept that key.'
}

/** The saved key's balance, checked when shown and on demand. */
export function useBalance(enabled: boolean) {
  const [balance, setBalance] = useState<Balance | null | undefined>(undefined)
  const [checking, setChecking] = useState(false)
  const check = useCallback(async () => {
    setChecking(true)
    try {
      const r = await window.worky.deepseek.balance()
      setBalance(r.ok ? (r.balance ?? null) : null)
    } finally {
      setChecking(false)
    }
  }, [])
  useEffect(() => {
    if (enabled) void check()
  }, [enabled, check])
  return { balance, checking, check, setBalance }
}

/** "Balance $4.20", or a nudge to top up when DeepSeek says the balance won't cover a call. */
function BalanceLine({ balance, checking, onCheck }: { balance: Balance | null | undefined; checking: boolean; onCheck: () => void }) {
  if (balance === undefined) return <span className="text-muted-foreground">Checking your balance…</span>
  if (balance === null) return <span className="text-muted-foreground">Connected</span>
  if (balance.available) return <span className="text-muted-foreground">Balance {formatBalance(balance)}</span>
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="text-warning">Your balance is empty: add credit to start.</span>
      <button className="inline-flex items-center gap-1 font-medium text-foreground hover:underline" onClick={() => open(DEEPSEEK.topUp)}>
        Top up <ExternalLink className="size-3" />
      </button>
      <button className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground" onClick={onCheck} disabled={checking}>
        <RotateCw className={cn('size-3', checking && 'animate-spin')} /> Check again
      </button>
    </span>
  )
}

/** Looks at the clipboard when setup opens and when Worky comes back into focus: a copied DeepSeek key can be used in one click. */
function useClipboardKey(enabled: boolean) {
  const [hint, setHint] = useState<string | null>(null)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    const look = () =>
      void window.worky.deepseek
        .clipboard()
        .then((r) => alive && setHint(r.found ? (r.hint ?? null) : null))
        .catch(() => {})
    look()
    // Coming back from the browser with a freshly copied key is the moment that matters. No
    // polling: reading the clipboard in the background is something people rightly notice.
    window.addEventListener('focus', look)
    return () => {
      alive = false
      window.removeEventListener('focus', look)
    }
  }, [enabled])
  return { hint, clear: () => setHint(null) }
}

/** Connect DeepSeek: paste a key (or use the one just copied), Worky checks it, then keeps it in the keychain. */
export function DeepSeekKey({ compact = false, onSaved }: { compact?: boolean; onSaved?: () => void }) {
  const state = useApp((s) => s.deepseek)
  const setKeyState = useApp((s) => s.setKeyState)
  const toast = useApp((s) => s.toast)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const connected = state?.hasKey === true
  const { balance, checking, check, setBalance } = useBalance(connected)
  const clip = useClipboardKey(!connected)

  const finish = async (res: KeyResult) => {
    if (!res.ok) return setError(connectError(res))
    setValue('')
    clip.clear()
    setBalance(res.balance ?? null)
    setKeyState(await window.worky.deepseek.status())
    toast(
      res.balance && !res.balance.available
        ? { title: 'DeepSeek is connected', description: 'Add credit to your DeepSeek account and Worky can start.', tone: 'default' }
        : { title: 'DeepSeek is connected', description: 'Worky is ready to work.', tone: 'success' }
    )
    onSaved?.()
  }
  const run = async (fn: () => Promise<KeyResult>) => {
    setBusy(true)
    setError('')
    try {
      await finish(await fn())
    } finally {
      setBusy(false)
    }
  }

  if (!state) return null
  if (connected)
    return (
      <div className="flex items-center gap-3 rounded-lg border bg-muted/40 py-1.5 pr-1.5 pl-3 text-xs">
        <span className={cn('size-1.5 shrink-0 rounded-full', balance && !balance.available ? 'bg-warning' : 'bg-success')} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-muted-foreground">
            API key <span className="font-mono text-foreground">{state.hint}</span> saved in your system keychain
          </span>
          {!compact && (
            <span className="mt-0.5 block">
              <BalanceLine balance={balance} checking={checking} onCheck={check} />
            </span>
          )}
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
    <div className="space-y-2">
      {clip.hint && (
        <div className="rise-in flex items-center gap-3 rounded-lg border border-brand/30 bg-brand/5 py-1.5 pr-1.5 pl-3 text-xs">
          <span className="min-w-0 flex-1 truncate">
            Found a DeepSeek key on your clipboard (<span className="font-mono">{clip.hint}</span>)
          </span>
          <Button size="xs" disabled={busy} onClick={() => void run(() => window.worky.deepseek.useClipboard())}>
            {busy ? <Spinner className="size-3" /> : 'Use it'}
          </Button>
        </div>
      )}
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim()) void run(() => window.worky.deepseek.setKey(value))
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
          {busy && !clip.hint ? <Spinner className="size-3.5" /> : 'Connect'}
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
            <button className="font-medium text-foreground hover:underline" onClick={() => open(DEEPSEEK.keys)}>
              platform.deepseek.com
            </button>
            . Worky checks it with DeepSeek, then keeps it encrypted on this computer.
          </p>
        )
      )}
    </div>
  )
}

function Step({ n, done, title, children, action }: { n: number; done?: boolean; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        className={cn(
          'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-[12px] font-medium tabular-nums',
          done ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground'
        )}
        aria-hidden
      >
        {done ? <Check className="size-3.5" /> : n}
      </span>
      <div className="min-w-0 flex-1 pb-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={cn('text-[13.5px] font-medium', done && 'text-muted-foreground')}>{title}</div>
          {action}
        </div>
        <div className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </li>
  )
}

function LinkButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Button size="xs" variant="outline" className="rounded-full" onClick={() => open(href)}>
      {children} <ExternalLink />
    </Button>
  )
}

/**
 * Setting up DeepSeek from nothing, in four steps: an account, some credit, a key, and pasting
 * it here. Each step opens the right DeepSeek page; a key copied there shows up here by itself.
 */
export function DeepSeekSetup({ onSaved }: { onSaved?: () => void }) {
  const state = useApp((s) => s.deepseek)
  const connected = state?.hasKey === true
  const { balance } = useBalance(connected)
  const funded = connected && balance?.available === true
  return (
    <div>
      <ol className="space-y-3.5">
        <Step n={1} done={connected} title="Sign in to DeepSeek" action={!connected && <LinkButton href={DEEPSEEK.signUp}>Open DeepSeek</LinkButton>}>
          Create a free account on DeepSeek’s developer platform, or sign in to yours.
        </Step>
        <Step n={2} done={funded} title="Add credit" action={!funded && <LinkButton href={DEEPSEEK.topUp}>Top up</LinkButton>}>
          DeepSeek charges per use from your balance. Start small: Worky shows what every reply costs, and you can set a monthly budget.
        </Step>
        <Step n={3} done={connected} title="Create an API key" action={!connected && <LinkButton href={DEEPSEEK.keys}>API keys</LinkButton>}>
          Choose “Create new API key” and copy it. DeepSeek shows it only once.
        </Step>
        <Step n={4} done={connected} title={connected ? 'Connected' : 'Paste it here'}>
          {connected ? 'Worky keeps the key encrypted in your system keychain.' : 'Worky spots a copied key by itself. Or paste it below.'}
        </Step>
      </ol>
      <div className="mt-4">
        <DeepSeekKey onSaved={onSaved} compact={!connected} />
      </div>
    </div>
  )
}
