import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { ProviderId } from '@shared/types'

/**
 * Bots: persistent agents. A chat is disposable; a bot keeps one ongoing chat, its standing
 * instructions, the agent and project it works with, and (optionally) a schedule it runs on by
 * itself while Worky is open.
 */
export type BotSchedule = 'off' | 'hourly' | 'daily' | 'weekdays' | 'weekly'

/** A bot's body shape: every bot is the Worky mascot in its own shape and colour. */
export type BotLook = 'pebble' | 'block' | 'capsule' | 'dome'
export const BOT_LOOKS: BotLook[] = ['pebble', 'block', 'capsule', 'dome']

export interface Bot {
  id: string
  name: string
  look: BotLook
  /** The bot's colour, as a hue 0–360. */
  hue: number
  /** One line about what it does. */
  about: string
  /** Standing instructions every run gets. */
  instructions: string
  provider: ProviderId | 'auto'
  workspace: string | null
  schedule: BotSchedule
  /** "HH:MM", local time, for daily, weekday and weekly bots. */
  time: string
  /** 0 = Sunday, for weekly bots. */
  day: number
  /** What a scheduled run does. */
  task: string
  threadId?: string
  lastRun?: number
  paused?: boolean
  /** Pinned bots sit in the big row at the top of the sidebar. */
  pinned?: boolean
  /** When its chat was last looked at: newer replies show an unread dot. */
  seenAt?: number
  createdAt: number
}

export type BotDraft = Omit<Bot, 'id' | 'createdAt' | 'threadId' | 'lastRun' | 'seenAt'>

export const BOT_HUES = [250, 155, 290, 25, 70, 200]

export const EMPTY_BOT: BotDraft = {
  name: '',
  look: 'pebble',
  hue: 250,
  about: '',
  instructions: '',
  provider: 'auto',
  workspace: null,
  schedule: 'off',
  time: '09:00',
  day: 1,
  task: ''
}

/** Ready-made bots: a starting point the person can edit before saving. */
export const BOT_TEMPLATES: (BotDraft & { key: string })[] = [
  {
    key: 'brief',
    name: 'Morning brief',
    look: 'dome',
    hue: 70,
    about: 'Starts your day with where you left off and what to do next.',
    instructions: 'You are my morning briefer. Be short and concrete: at most 8 bullet points. Use what you remember about me and my projects.',
    provider: 'auto',
    workspace: null,
    schedule: 'weekdays',
    time: '08:30',
    day: 1,
    task: 'Brief me on today: what I was working on recently, anything left unfinished, and the three most useful next steps.'
  },
  {
    key: 'review',
    name: 'Code reviewer',
    look: 'block',
    hue: 155,
    about: 'Reviews uncommitted changes in your project for bugs.',
    instructions: 'You review code changes. Read the diff (git diff and git status), look for real bugs, risky edits and missing tests. Never change files: report findings, most important first, with file and line.',
    provider: 'auto',
    workspace: null,
    schedule: 'off',
    time: '17:30',
    day: 1,
    task: 'Review the uncommitted changes in this project and list what to fix before committing.'
  },
  {
    key: 'scout',
    name: 'Research scout',
    look: 'capsule',
    hue: 290,
    about: 'Watches the web for news on topics you care about.',
    instructions: 'You are a research scout. Search the web, prefer primary sources, and always link them. Skip anything older than a week unless asked.',
    provider: 'auto',
    workspace: null,
    schedule: 'weekly',
    time: '09:00',
    day: 1,
    task: 'Find the most important news of the past week on the topics I care about, with links.'
  },
  {
    key: 'inbox',
    name: 'Inbox triage',
    look: 'pebble',
    hue: 200,
    about: 'Sorts your connected inbox and drafts the replies that matter.',
    instructions: 'You triage my inbox through connected apps. Group messages into Needs reply, FYI and Ignore. Draft replies but never send anything without asking me.',
    provider: 'auto',
    workspace: null,
    schedule: 'weekdays',
    time: '09:00',
    day: 1,
    task: 'Triage my unread email from the last day and draft replies to the ones that need me.'
  },
  {
    key: 'release',
    name: 'Dependency watch',
    look: 'capsule',
    hue: 25,
    about: 'Checks your project for outdated or vulnerable packages.',
    instructions: 'You keep a project healthy. Check for outdated dependencies and known vulnerabilities with the project’s own tools. Suggest upgrades; never upgrade without asking.',
    provider: 'auto',
    workspace: null,
    schedule: 'weekly',
    time: '10:00',
    day: 5,
    task: 'Check this project for outdated and vulnerable dependencies and suggest what to upgrade.'
  }
]

const HOUR = 3_600_000
/** A slot missed while Worky was closed still runs, if it was this recent. */
const CATCH_UP = 12 * HOUR

function at(base: Date, time: string): Date {
  const [h, m] = time.split(':').map((n) => Number(n) || 0)
  const d = new Date(base)
  d.setHours(h, m, 0, 0)
  return d
}

function fits(bot: Bot | BotDraft, d: Date): boolean {
  if (bot.schedule === 'weekdays') return d.getDay() >= 1 && d.getDay() <= 5
  if (bot.schedule === 'weekly') return d.getDay() === bot.day
  return true
}

/** The latest time the bot was due at, at or before now. */
export function lastSlot(bot: Bot, now = Date.now()): number | null {
  if (bot.schedule === 'off') return null
  if (bot.schedule === 'hourly') {
    const from = bot.lastRun ?? bot.createdAt
    return now - from >= HOUR ? from + HOUR * Math.floor((now - from) / HOUR) : null
  }
  for (let i = 0; i < 8; i++) {
    const day = new Date(now - i * 24 * HOUR)
    const slot = at(day, bot.time)
    if (slot.getTime() <= now && fits(bot, slot)) return slot.getTime()
  }
  return null
}

export function isDue(bot: Bot, now = Date.now()): boolean {
  if (bot.paused) return false
  const slot = lastSlot(bot, now)
  if (slot === null) return false
  return (bot.lastRun ?? bot.createdAt) < slot && now - slot < CATCH_UP
}

/** When it runs next, or null if it only runs on demand. */
export function nextRun(bot: Bot | BotDraft, now = Date.now(), lastRun?: number): number | null {
  if (bot.schedule === 'off') return null
  if (bot.schedule === 'hourly') return (lastRun ?? now) + HOUR
  for (let i = 0; i < 9; i++) {
    const slot = at(new Date(now + i * 24 * HOUR), bot.time)
    if (slot.getTime() > now && fits(bot, slot)) return slot.getTime()
  }
  return null
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function clock(time: string): string {
  return at(new Date(), time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

/** "Weekdays at 8:30 AM", "Every hour", "On demand". */
export function scheduleLabel(bot: Bot | BotDraft): string {
  switch (bot.schedule) {
    case 'off':
      return 'On demand'
    case 'hourly':
      return 'Every hour'
    case 'daily':
      return `Every day at ${clock(bot.time)}`
    case 'weekdays':
      return `Weekdays at ${clock(bot.time)}`
    case 'weekly':
      return `${DAYS[bot.day]}s at ${clock(bot.time)}`
  }
}

/** "Today, 5:30 PM", "Tomorrow, 8:30 AM", "Friday, 10:00 AM". */
export function whenLabel(ts: number, now = Date.now()): string {
  const d = new Date(ts)
  const today = new Date(now)
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - today.setHours(0, 0, 0, 0)) / (24 * HOUR))
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (days === 0) return `Today, ${time}`
  if (days === 1) return `Tomorrow, ${time}`
  if (days === -1) return `Yesterday, ${time}`
  if (days > 1 && days < 7) return `${DAYS[d.getDay()]}, ${time}`
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + `, ${time}`
}

interface BotState {
  bots: Record<string, Bot>
  add(draft: BotDraft): string
  edit(id: string, patch: Partial<Bot>): void
  remove(id: string): void
  markRan(id: string, at?: number): void
  markSeen(id: string, at?: number): void
}

const uid = () => `bot_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

/** One row of the sidebar's big tiles: Worky itself, then pinned bots. */
export const PIN_ROW = 3

export const useBots = create<BotState>()(
  persist(
    (set, get) => ({
      bots: {},
      add(draft) {
        const id = uid()
        // The first few bots are pinned to the top row; after that it's the person's choice.
        const pinned = draft.pinned ?? Object.values(get().bots).filter((b) => b.pinned).length < PIN_ROW - 1
        set({ bots: { ...get().bots, [id]: { ...draft, pinned, id, createdAt: Date.now(), seenAt: Date.now() } } })
        return id
      },
      edit(id, patch) {
        const b = get().bots[id]
        if (b) set({ bots: { ...get().bots, [id]: { ...b, ...patch } } })
      },
      remove(id) {
        const next = { ...get().bots }
        delete next[id]
        set({ bots: next })
      },
      markRan(id, when = Date.now()) {
        const b = get().bots[id]
        if (b) set({ bots: { ...get().bots, [id]: { ...b, lastRun: when } } })
      },
      markSeen(id, when = Date.now()) {
        const b = get().bots[id]
        if (b && (b.seenAt ?? 0) < when) set({ bots: { ...get().bots, [id]: { ...b, seenAt: when } } })
      }
    }),
    {
      name: 'worky.bots.v1',
      version: 2,
      // 0.7.0 previews gave bots an emoji; now each bot is a mascot with a body shape.
      migrate: (state, version) => {
        const st = state as { bots?: Record<string, Bot & { emoji?: string }> }
        if (version < 1 && st?.bots) {
          Object.values(st.bots).forEach((b, i) => {
            if (!BOT_LOOKS.includes(b.look)) b.look = BOT_LOOKS[i % BOT_LOOKS.length]
            delete b.emoji
          })
        }
        // 0.7.0: the top row of pinned bots; existing bots fill it in order.
        if (version < 2 && st?.bots) {
          Object.values(st.bots)
            .sort((a, b) => a.createdAt - b.createdAt)
            .forEach((b, i) => {
              b.pinned = i < PIN_ROW - 1
              b.seenAt = Date.now()
            })
        }
        return st as BotState
      }
    }
  )
)

export function botList(bots: Record<string, Bot>): Bot[] {
  return Object.values(bots).sort((a, b) => a.createdAt - b.createdAt)
}
