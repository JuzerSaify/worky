import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Readable contrast, measured: every text colour against every surface it sits on, in both
 * themes, by WCAG 2 contrast ratio. Text needs 4.5:1; status colours (Applied, Skipped, the
 * warning dot) are used for short labels, so they need it too. Colours come from styles.css.
 */
const css = readFileSync(join(__dirname, '../src/renderer/src/styles.css'), 'utf8')

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`)
  const body = css.slice(start, css.indexOf('\n}', start))
  const vars: Record<string, string> = {}
  for (const m of body.matchAll(/--([\w-]+):\s*(oklch\([^)]*\))/g)) vars[m[1]] = m[2]
  return vars
}

/** OKLCH → linear sRGB → relative luminance (alpha ignored; only opaque colours are checked). */
function luminance(oklch: string): number {
  const [l, c, h] = oklch
    .replace(/oklch\(|\)/g, '')
    .split('/')[0]
    .trim()
    .split(/\s+/)
    .map(Number)
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const r = clamp(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_)
  const g = clamp(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_)
  const bl = clamp(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_)
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl
}

function ratio(fg: string, bg: string): number {
  const [x, y] = [luminance(fg), luminance(bg)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

const TEXT = ['foreground', 'muted-foreground', 'success', 'destructive', 'warning', 'ping']
const SURFACES = ['background', 'card', 'popover', 'sidebar', 'muted', 'accent', 'sidebar-accent', 'bubble']

describe.each([
  ['light', ':root'],
  ['dark', '.dark']
])('%s theme contrast', (_name, selector) => {
  const vars = block(selector)
  it('has the colours to check', () => {
    for (const k of [...TEXT, ...SURFACES]) expect(vars[k], k).toMatch(/^oklch/)
  })
  for (const fg of TEXT)
    it(`${fg} is readable on every surface`, () => {
      const low = SURFACES.map((bg) => [bg, ratio(vars[fg], vars[bg])] as const).filter(([, r]) => r < 4.5)
      expect(low.map(([bg, r]) => `${fg} on ${bg}: ${r.toFixed(2)}`)).toEqual([])
    })
})
