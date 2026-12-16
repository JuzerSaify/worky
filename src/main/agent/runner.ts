import { powerSaveBlocker } from 'electron'
import { homedir } from 'node:os'
import type { AgentEvent, ApprovalRequest, EffortLevel, RunPlan, RunRequest, Settings } from '@shared/types'
import { confirmAction, endApprovals, requestApproval, startApprovals, type PromptResult } from './approvals'
import { getSettings } from '../settings'
import { CATEGORY_LABEL, planReason, planTask } from './router'
import { beginCheckpoint, endCheckpoint } from '../checkpoints'
import type { RunStatus } from './types'
import { historyMessages, historyTranscript, workyInstructions } from './prompts'
import { activeConnectorDefs, connectorsForRun } from '../connectors'
import { scopeConnectors } from '@shared/connectors'
import { recordRun, spentThisMonth } from '../usage'
import { memoryForRun, remember } from '../memory'
import { explicitMemory, memoryLines } from '@shared/memory'
import { discoverSkills } from '../skills'
import { activeSkills } from '@shared/skills'
import { environmentLine, projectFacts } from './context'
import { runEngine, type Toolkit as EngineToolkit } from './engine'
import { goalFor, seedFrom, type TaskState } from './taskstate'
import { registerConnectors } from './naming'
import { EFFORT_META, effortSettings, estimateCost, formatCost, normalizeEffort, stepBudget } from '@shared/models'
import { hasDeepSeekKey } from '../deepseek/key'
import type { Toolkit } from './toolkit'

/**
 * Runs chat turns: one agent, Worky, thinking with DeepSeek. A turn snapshots the project (so its
 * changes can be reviewed and undone), plans the task (model and tools), briefs the agent with the
 * user's context, runs the loop and reports what changed.
 */

type Send = (e: AgentEvent) => void

interface ActiveRun {
  id: string
  threadId: string
  abort: AbortController
  canceled: boolean
  plan?: RunPlan
  cwd?: string
  started: number
  send: Send
  approvals: boolean
  /** What the person added while the task runs, waiting for the engine's next step. */
  inbox: string[]
  /** A Live session: it keeps going, one request after another, until the person stops it. */
  live?: LiveSession
}

interface LiveSession {
  /** The current request's id: its events show under it in the chat. */
  turn: string
  turnStarted: number
  /** The current request's turn is still open in the chat. */
  open: boolean
  /** Every request's id (each is also a key in `runs`, so Stop on any of them ends the session). */
  turns: string[]
  /** Set while the session waits for the next request: resolves it, or null to end. */
  waiter: ((text: string | null) => void) | null
  idle: NodeJS.Timeout | null
}

/** A Live session left waiting this long ends by itself. */
const LIVE_IDLE_MS = 10 * 60_000

/** Runs by id; a Live session is listed under each of its requests' ids too. */
const runs = new Map<string, ActiveRun>()
const allRuns = () => [...new Set(runs.values())]

/**
 * Where each chat's last task stopped (its plan, notes and summary), so "continue" after a step
 * limit or a stop picks up the same plan instead of starting over. Kept for the newest 50 chats.
 */
const lastState = new Map<string, TaskState>()
function keepState(threadId: string, state: TaskState) {
  lastState.delete(threadId)
  lastState.set(threadId, state)
  while (lastState.size > 50) lastState.delete(lastState.keys().next().value as string)
}


// Keep the computer from sleeping while the agent works: long runs shouldn't stall overnight.
let awake: number | null = null
function holdAwake() {
  if (awake === null) awake = powerSaveBlocker.start('prevent-app-suspension')
}
function releaseAwake() {
  if (awake !== null && runs.size === 0) {
    powerSaveBlocker.stop(awake)
    awake = null
  }
}

/** Runs in progress (an app update waits for them; a Live session waiting for a request doesn't count). */
export function activeRunCount(): number {
  return allRuns().filter((r) => !r.live?.waiter).length
}

/** The chat of the Live session that's open, if any. */
export function liveThread(): string | undefined {
  return allRuns().find((r) => r.live && !r.canceled)?.threadId
}

export function labelForRun(_runId?: string): string {
  return 'Worky'
}

export function browserForRun(runId: string): boolean {
  return Boolean(runs.get(runId)?.plan?.browserTools)
}

export function computerForRun(runId: string): boolean {
  return Boolean(runs.get(runId)?.plan?.computerUse)
}

/**
 * Change a running task's effort. The engine reads it before its next model call, so the switch
 * is seamless: the same conversation continues on the new model and thinking, nothing restarts.
 */
export function setRunEffort(runId: string, level: EffortLevel): boolean {
  const run = runs.get(runId)
  if (!run || run.canceled || !run.plan) return false
  const effort = normalizeEffort(level)
  if (run.plan.effort === effort) return true
  const { model, thinking } = effortSettings(effort, { computerUse: run.plan.computerUse })
  const what = run.plan.reason.split(' · ')[0] || CATEGORY_LABEL[run.plan.category]
  run.plan = { ...run.plan, effort, model: model.id, modelLabel: model.label, thinking, reason: planReason(what, effort, model.label) }
  run.send({ type: 'plan', runId, plan: run.plan })
  const sends = run.plan.computerUse && EFFORT_META[effort].model !== model.id ? `${model.label}, thinking ${thinking} (computer use stays on Flash)` : EFFORT_META[effort].sends
  run.send({ type: 'notice', runId, level: 'info', message: `Effort is now ${EFFORT_META[effort].label} (${sends}), from the next step. Nothing restarts.` })
  return true
}

/**
 * The person adds something while a task runs (typed, or spoken in voice mode). It goes in before
 * the agent's next step: no restart, nothing lost. Returns false when nothing is running there.
 */
export function steerThread(threadId: string, text: string): boolean {
  const words = String(text ?? '').trim().slice(0, 4000)
  if (!words) return false
  for (const r of allRuns()) {
    if (r.threadId !== threadId || r.canceled || r.abort.signal.aborted) continue
    // A Live session waiting for its next request: this is it.
    if (r.live?.waiter) {
      const next = r.live.waiter
      r.live.waiter = null
      next(words)
      return true
    }
    r.inbox.push(words)
    r.send({ type: 'steer', runId: r.id, text: words })
    return true
  }
  return false
}

/** Change the effort of whatever is running in a chat. */
export function setThreadEffort(threadId: string, level: EffortLevel): boolean {
  let any = false
  for (const r of allRuns()) if (r.threadId === threadId) any = setRunEffort(r.id, level) || any
  return any
}

/** The chat a run belongs to. */
export function threadForRun(runId: string): string | undefined {
  return runs.get(runId)?.threadId
}

/** A permission prompt from the agent: shown as a card in the chat until the user answers. */
export function approveForRun(runId: string, tool: string, input: Record<string, unknown>, onAsk?: (r: ApprovalRequest) => void): Promise<PromptResult> {
  const run = runs.get(runId)
  if (!run || run.canceled) return Promise.resolve({ behavior: 'deny', message: 'This run has ended.' })
  return requestApproval(runId, tool, input, run.send, onAsk)
}

/** A browser or computer step that needs the user's OK (purchase, send, delete), or a hand-off. */
export function confirmForRun(runId: string, request: { title: string; detail: string; reason?: string; kind?: 'browser' | 'handoff' | 'computer' }, onAsk?: (r: ApprovalRequest) => void) {
  const run = runs.get(runId)
  if (!run || run.canceled) return Promise.resolve('denied' as const)
  return confirmAction(runId, { tool: request.kind === 'computer' ? 'computer' : 'browser', kind: 'browser', ...request }, run.send, onAsk)
}

/** Send an event into a running chat turn (used by Worky tools such as worky_artifact). */
export function sendForRun(runId: string, event: AgentEvent): boolean {
  const run = runs.get(runId)
  if (!run || run.canceled) return false
  run.send(event)
  return true
}

export function cwdForRun(runId: string): string {
  return runs.get(runId)?.cwd ?? getSettings().workspace ?? homedir()
}

/** Spoken requests: transcripts mishear, the person may keep talking, and their standing voice rules. */
function voiceInstructions(settings: Settings, live = false): string {
  const rules = settings.voice?.rules?.trim()
  return [
    live
      ? 'The user types or talks to you; what they say reaches you as a speech-to-text transcript.'
      : 'The user is talking to you (voice mode); their words reach you as a speech-to-text transcript.',
    '- A word may be misheard. Go with the most sensible reading in context; ask only if two readings would lead to different actions.',
    '- They may keep talking while you work: later phrases arrive as additions and corrections. Act on the first request right away; don\'t wait for them to finish.',
    '- Keep replies short: they are watching the screen, not reading a long answer.',
    rules ? `Their standing rules for voice requests (always follow these):\n${rules.slice(0, 3000)}` : ''
  ]
    .filter(Boolean)
    .join('\n')
}

/** The project's instructions, plus a bot's standing instructions and the private-chat rule. */
function extraInstructions(req: RunRequest, settings: Settings): string | undefined {
  const parts = [
    req.cwd ? settings.projects?.[req.cwd]?.instructions?.trim() : undefined,
    req.botInstructions?.trim() ? `This chat belongs to a Worky bot. Its standing instructions from the user:\n${req.botInstructions.trim().slice(0, 4000)}` : undefined,
    req.private ? 'This is a private chat: do not save anything to memory, and do not refer to past chats.' : undefined,
    req.voice || req.live ? voiceInstructions(settings, req.live) : undefined
  ].filter(Boolean)
  return parts.length ? parts.join('\n\n') : undefined
}

export async function startRun(req: RunRequest, deliver: Send, toolkit: Toolkit): Promise<void> {
  const run: ActiveRun = { id: req.runId, threadId: req.threadId, abort: new AbortController(), canceled: false, started: Date.now(), send: deliver, approvals: false, inbox: [] }
  // In a Live session each request is its own turn in the chat: events go to the current one.
  const send: Send = (e) => deliver(run.live ? ({ ...e, runId: run.live.turn } as AgentEvent) : e)
  run.send = send
  // One Live session at a time: a new one (or a follow-up in an older Live chat) ends the open one.
  if (req.live) {
    endLive()
    run.live = { turn: req.runId, turnStarted: run.started, open: true, turns: [req.runId], waiter: null, idle: null }
  }
  runs.set(req.runId, run)
  holdAwake()
  const settings = getSettings()
  // "Remember that…" / "From now on…" in the person's own words: Worky saves it itself.
  if (settings.memory?.enabled !== false && !req.private) {
    const wanted = explicitMemory(req.prompt, Boolean(req.cwd))
    if (wanted) {
      const saved = remember(wanted.text, wanted.scope, { project: req.cwd, source: 'user' })
      if (saved.item) send({ type: 'notice', runId: req.runId, level: 'info', message: `Saved to ${wanted.scope === 'project' ? 'project' : 'your'} memory: “${saved.item.text}”` })
    }
  }
  startApprovals(req.runId, req.allowRules)
  const cwd = req.cwd || homedir()
  run.cwd = cwd
  // Snapshot the project (so this run's changes can be reviewed and undone) while the agent is briefed.
  const checkpoint = settings.checkpoints && cwd !== homedir() ? beginCheckpoint(req.runId, cwd).catch(() => null) : Promise.resolve(null)
  const finish = async (status: RunStatus) => {
    endApprovals(req.runId)
    const cp = await checkpoint
    if (cp?.ok) {
      const files = await endCheckpoint(req.runId)
      if (files?.length) send({ type: 'changes', runId: req.runId, files })
    }
    if (!run.live || run.live.open) send({ type: 'done', runId: req.runId, status, durationMs: Date.now() - (run.live?.turnStarted ?? run.started) })
    if (run.live) {
      run.live.open = false
      send({ type: 'live', runId: req.runId, state: 'ended' })
    }
  }
  const used = { in: 0, out: 0, cached: 0, cost: 0 }
  // This request's share (a Live session has many; any other run, one).
  const turnUsed = { in: 0, out: 0, cached: 0, cost: 0 }
  let plan: RunPlan | undefined
  try {
    if (!hasDeepSeekKey()) {
      send({ type: 'error', runId: req.runId, message: 'Worky needs a DeepSeek API key to work. Add one in Settings → Agent (create it at platform.deepseek.com).', code: 'no_key' })
      await finish('error')
      return
    }
    const budget = settings.deepseek?.monthlyBudget ?? 0
    if (budget > 0 && spentThisMonth() >= budget) {
      send({
        type: 'error',
        runId: req.runId,
        message: `This month’s DeepSeek spend (${formatCost(spentThisMonth())}) has reached your budget of ${formatCost(budget)}. Raise or remove the budget in Settings → Usage to keep going.`,
        code: 'budget'
      })
      await finish('error')
      return
    }
    plan = planTask(req, settings)
    run.plan = plan
    send({ type: 'plan', runId: req.runId, plan })
    if (run.live) send({ type: 'live', runId: req.runId, state: 'working' })
    // Live: Worky steps aside and reads the screen while the brief is put together.
    const liveReady = req.live ? (plan.computerUse ? toolkit.liveStart(req.runId) : Promise.resolve('Live needs computer use. Turn it on in Settings → Computer.')) : null

    // The brief: the machine and date, the project's facts, memory, skills and connected apps.
    const mode = ['writing', 'files', 'research', 'browser', 'computer', 'quick'].includes(plan.category) ? 'cowork' : 'code'
    const connected = await connectorsForRun().catch(() => [])
    registerConnectors(connected)
    const recent = [req.prompt, ...(req.history ?? []).slice(-6).map((h) => h.text)].join('\n')
    const connectors = scopeConnectors(connected, recent, activeConnectorDefs(), false)
    const memoryOn = settings.memory?.enabled !== false && !req.private
    const mem = memoryOn ? memoryForRun(req.cwd ?? null) : { global: [], project: [] }
    const [facts, skills] = await Promise.all([
      projectFacts(cwd).catch(() => ({ lines: [] as string[] })),
      settings.skills?.share !== false ? discoverSkills(req.cwd ?? null).catch(() => []) : Promise.resolve([])
    ])
    const system = workyInstructions({
      environment: environmentLine(),
      facts: facts.lines,
      memory: { global: memoryLines(mem.global, 1600), project: memoryLines(mem.project, 1600) },
      canRemember: memoryOn && settings.memory?.autoSave !== false,
      skills: activeSkills(skills, settings.skills?.disabled).slice(0, 40),
      mode,
      cwd,
      plan,
      userName: settings.userName,
      language: settings.deepseek?.language,
      connectors: connectors.map((c) => ({ id: c.id, name: c.name, tools: c.tools.length })),
      projectInstructions: extraInstructions(req, settings),
      otherConnectors: connected.filter((c) => !connectors.includes(c)).map((c) => c.name)
    })
    const imageNote = req.images?.length
      ? `\n\n(Images attached: ${req.images.join(', ')}. You cannot see images. Say so if the answer depends on what they show, and ask the user to describe it; you can still read their file names and sizes.)`
      : ''
    // Live: the screen as it is right now goes with the request, so the first step can be an action.
    let screenNote = ''
    if (liveReady) {
      const blocked = await liveReady
      if (blocked) {
        send({ type: 'error', runId: req.runId, message: blocked })
        await finish('error')
        return
      }
      const now = await toolkit.screenNow(req.runId)
      if (now) screenNote = `\n\n${now}`
    }
    const transcript = plan.thinking && plan.thinking !== 'off' ? historyTranscript(req.history) : ''
    const messages = transcript
      ? [{ role: 'user' as const, content: `${transcript}\n\n---\n\nThe new request:\n${req.prompt}${imageNote}${screenNote}` }]
      : [...historyMessages(req.history), { role: 'user' as const, content: req.prompt + imageNote + screenNote }]

    const autonomy = req.autonomy ?? settings.autonomy
    run.approvals = autonomy === 'balanced' && settings.approvals !== false
    const kit: EngineToolkit = { tools: toolkit.tools(req.runId), call: (name, args) => toolkit.call(name, args, req.runId) }
    await checkpoint
    if (run.canceled) {
      await finish('canceled')
      return
    }
    const relay: Send = (e) => {
      if (e.type === 'usage') {
        // The engine reports each model call; the chat shows the run's running total and cost.
        used.in += e.inputTokens ?? 0
        used.out += e.outputTokens ?? 0
        used.cached += e.cachedTokens ?? 0
        const cost = estimateCost(run.plan?.model ?? plan?.model, { inputTokens: e.inputTokens, outputTokens: e.outputTokens, cachedTokens: e.cachedTokens }, Date.now())
        used.cost += cost
        turnUsed.in += e.inputTokens ?? 0
        turnUsed.out += e.outputTokens ?? 0
        turnUsed.cached += e.cachedTokens ?? 0
        turnUsed.cost += cost
        send({ type: 'usage', runId: e.runId, inputTokens: turnUsed.in, outputTokens: turnUsed.out, cachedTokens: turnUsed.cached, costUsd: turnUsed.cost })
        return
      }
      send(e)
    }
    const outcome = await runEngine({
      runId: req.runId,
      model: plan.model ?? 'deepseek-flash',
      thinking: plan.thinking ?? 'off',
      live: () => {
        const p = run.plan ?? plan!
        return { model: p.model ?? 'deepseek-flash', thinking: p.thinking ?? 'off', maxSteps: stepBudget(p.effort, getSettings().deepseek?.maxSteps ?? 60) }
      },
      cwd,
      autonomy,
      approvals: run.approvals,
      system,
      messages,
      toolkit: kit,
      connectors,
      maxSteps: stepBudget(plan.effort, settings.deepseek?.maxSteps ?? 60),
      factCheck: settings.deepseek?.factCheck !== false,
      signal: run.abort.signal,
      send: relay,
      approve: (tool, input) => approveForRun(req.runId, tool, input),
      // Review before apply works in any mode that changes files, but needs someone there to
      // say yes, so not for bots' unattended runs.
      reviewEdits: settings.deepseek?.reviewEdits === true && autonomy !== 'readonly' && !req.fromBot,
      // The goal stays in view for the whole task; a short follow-up keeps the task it continues.
      goal: goalFor(req.prompt, req.history, plan.continues === true),
      seed: seedFrom(lastState.get(req.threadId), plan.continues === true),
      onState: (s) => keepState(req.threadId, s),
      inbox: () => run.inbox.splice(0),
      brisk: req.live,
      next: run.live
        ? async () => {
            const live = run.live!
            // This request is answered: close its turn in the chat, then wait for the next one.
            send({ type: 'done', runId: live.turn, status: 'success', durationMs: Date.now() - live.turnStarted })
            live.open = false
            send({ type: 'live', runId: live.turn, state: 'waiting' })
            toolkit.livePause(req.runId)
            const text = await new Promise<string | null>((resolve) => {
              // Something said while the answer was being written starts the next request at once.
              const left = run.inbox.splice(0)
              if (left.length) return resolve(left.join('\n'))
              if (run.canceled) return resolve(null)
              live.waiter = resolve
              live.idle = setTimeout(() => {
                live.waiter = null
                send({ type: 'notice', runId: live.turn, level: 'info', message: 'Live ended after 10 minutes without a request.' })
                resolve(null)
              }, LIVE_IDLE_MS)
            })
            if (live.idle) clearTimeout(live.idle)
            live.idle = null
            live.waiter = null
            if (!text || run.canceled) return null
            const turn = `${req.runId}~${live.turns.length + 1}`
            live.turns.push(turn)
            runs.set(turn, run)
            live.turn = turn
            live.turnStarted = Date.now()
            live.open = true
            turnUsed.in = turnUsed.out = turnUsed.cached = turnUsed.cost = 0
            send({ type: 'turn', runId: turn, threadId: req.threadId, text })
            send({ type: 'live', runId: turn, state: 'working' })
            if (run.plan) send({ type: 'plan', runId: turn, plan: run.plan })
            const now = await toolkit.screenNow(req.runId)
            return now ? `${text}\n\n${now}` : text
          }
        : undefined
    })
    // Words that came in after the agent's last chance to take them in go out as the next message.
    const left = run.inbox.splice(0)
    if (left.length && !run.canceled && !run.live) send({ type: 'leftover', runId: req.runId, texts: left })
    await finish(run.canceled ? 'canceled' : outcome === 'ok' ? 'success' : 'error')
  } catch (err: any) {
    send({ type: 'error', runId: req.runId, message: String(err?.message ?? err) })
    await finish(run.canceled ? 'canceled' : 'error')
  } finally {
    if (plan) {
      recordRun({
        at: run.started,
        model: run.plan?.model ?? plan.model ?? 'deepseek-flash',
        ok: !run.canceled,
        durationMs: Date.now() - run.started,
        inputTokens: used.in,
        outputTokens: used.out,
        cachedTokens: used.cached,
        costUsd: used.cost
      })
    }
    endApprovals(req.runId)
    for (const id of run.live?.turns ?? [req.runId]) runs.delete(id)
    if (run.live?.idle) clearTimeout(run.live.idle)
    releaseAwake()
  }
}


export function cancelRun(runId: string) {
  const run = runs.get(runId)
  if (!run) return
  run.canceled = true
  endApprovals(run.id)
  run.abort.abort()
  // A Live session waiting for its next request ends now.
  const waiting = run.live?.waiter
  if (waiting) {
    run.live!.waiter = null
    waiting(null)
  }
}

/** End the Live session that's open, if any. */
export function endLive(): boolean {
  const r = allRuns().find((x) => x.live && !x.canceled)
  if (!r) return false
  cancelRun(r.id)
  return true
}

export function cancelAll() {
  for (const r of allRuns()) cancelRun(r.id)
}
