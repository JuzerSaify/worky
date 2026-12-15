import { app } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { monthCost, RANGE_DAYS, summarize, type UsageRange, type UsageRecord, type UsageSnapshot } from '@shared/usage'

/** A ledger of every run Worky made (kept 90 days), for the Usage page. */

interface Saved {
  version: 2
  records: UsageRecord[]
}

const KEEP_MS = 90 * 86_400_000
const MAX_RECORDS = 20_000

let saved: Saved = { version: 2, records: [] }
let loaded = false
let notify: (s: UsageSnapshot) => void = () => {}

const file = () => join(app.getPath('userData'), 'usage.json')

function load() {
  if (loaded) return
  loaded = true
  try {
    if (existsSync(file())) {
      const j = JSON.parse(readFileSync(file(), 'utf8'))
      const records = Array.isArray(j?.records) ? (j.records as UsageRecord[]) : []
      // Version 1 also held runs of other agents; keep only Worky's own DeepSeek runs.
      saved = { version: 2, records: j?.version === 2 ? records : records.filter((r: any) => !r.provider || r.provider === 'deepseek') }
    }
  } catch {
    /* start fresh */
  }
}

let timer: ReturnType<typeof setTimeout> | null = null
function persist() {
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    const cutoff = Date.now() - KEEP_MS
    saved.records = saved.records.filter((r) => r.at >= cutoff).slice(-MAX_RECORDS)
    const tmp = file() + '.tmp'
    void writeFile(tmp, JSON.stringify(saved))
      .then(() => rename(tmp, file()))
      .catch(() => {})
  }, 1500)
}

export function usageSnapshot(): UsageSnapshot {
  load()
  const ranges = {} as UsageSnapshot['ranges']
  for (const r of Object.keys(RANGE_DAYS) as UsageRange[]) ranges[r] = summarize(saved.records, RANGE_DAYS[r])
  return { ranges, monthCostUsd: monthCost(saved.records) }
}

/** This month's spend so far, for the budget check before a run. */
export function spentThisMonth(): number {
  load()
  return monthCost(saved.records)
}

export function recordRun(r: UsageRecord) {
  load()
  saved.records.push(r)
  persist()
  notify(usageSnapshot())
}

export function initUsage(onChange: (s: UsageSnapshot) => void) {
  notify = onChange
  load()
}
