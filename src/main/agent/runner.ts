import { powerSaveBlocker } from 'electron'
import { homedir } from 'node:os'
import type { AgentEvent, ApprovalRequest, RunPlan, RunRequest, Settings } from '@shared/types'
import { confirmAction, endApprovals, requestApproval, startApprovals, type PromptResult } from './approvals'
import { shouldPlanFirst } from '@shared/agent'
import { getSettings } from '../settings'
import { planTask } from './router'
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
import { registerConnectors } from './naming'
import { estimateCost, formatCost, stepBudget } from '@shared/models'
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
}

const runs = new Map<string, ActiveRun>()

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

/** Runs in progress (an app update waits for them). */
export function activeRunCount(): number {
  return runs.size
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

/** The project's instructions, plus a bot's standing instructions and the private-chat rule. */
function extraInstructions(req: RunRequest, settings: Settings): string | undefined {
  const parts = [
    req.cwd ? settings.projects?.[req.cwd]?.instructions?.trim() : undefined,
    req.botInstructions?.trim() ? `This chat belongs to a Worky bot. Its standing instructions from the user:\n${req.botInstructions.trim().slice(0, 4000)}` : undefined,
    req.private ? 'This is a private chat: do not save anything to memory, and do not refer to past chats.' : undefined
  ].filter(Boolean)
  return parts.length ? parts.join('\n\n') : undefined
}

export async function startRun(req: RunRequest, send: Send, toolkit: Toolkit): Promise<void> {
  const run: ActiveRun = { id: req.runId, threadId: req.threadId, abort: new AbortController(), canceled: false, started: Date.now(), send, approvals: false }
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
    send({ type: 'done', runId: req.runId, status, durationMs: Date.now() - run.started })
  }
  const used = { in: 0, out: 0, cached: 0, cost: 0 }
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
    const transcript = plan.thinking && plan.thinking !== 'off' ? historyTranscript(req.history) : ''
    const messages = transcript
      ? [{ role: 'user' as const, content: `${transcript}\n\n---\n\nThe new request:\n${req.prompt}${imageNote}` }]
      : [...historyMessages(req.history), { role: 'user' as const, content: req.prompt + imageNote }]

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
        used.cost += estimateCost(plan?.model, { inputTokens: e.inputTokens, outputTokens: e.outputTokens, cachedTokens: e.cachedTokens }, Date.now())
        send({ type: 'usage', runId: e.runId, inputTokens: used.in, outputTokens: used.out, cachedTokens: used.cached, costUsd: used.cost })
        return
      }
      send(e)
    }
    const outcome = await runEngine({
      runId: req.runId,
      model: plan.model ?? 'deepseek-flash',
      thinking: plan.thinking ?? 'off',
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
      // Plan then run, when someone is there to approve: not for bots (saved tasks, often on a
      // schedule) or Read only chats (which change nothing).
      planFirst: !req.fromBot && autonomy !== 'readonly' && shouldPlanFirst(settings.deepseek?.planFirst, plan, plan.reason.startsWith('Continuing')),
      confirmPlan: (p) =>
        confirmAction(req.runId, { tool: 'plan', kind: 'plan', title: 'Here’s the plan', detail: p.summary, steps: p.steps }, send)
    })
    await finish(run.canceled ? 'canceled' : outcome === 'ok' ? 'success' : 'error')
  } catch (err: any) {
    send({ type: 'error', runId: req.runId, message: String(err?.message ?? err) })
    await finish(run.canceled ? 'canceled' : 'error')
  } finally {
    if (plan) {
      recordRun({
        at: run.started,
        model: plan.model ?? 'deepseek-flash',
        ok: !run.canceled,
        durationMs: Date.now() - run.started,
        inputTokens: used.in,
        outputTokens: used.out,
        cachedTokens: used.cached,
        costUsd: used.cost
      })
    }
    endApprovals(req.runId)
    runs.delete(req.runId)
    releaseAwake()
  }
}

export function cancelRun(runId: string) {
  const run = runs.get(runId)
  if (!run) return
  run.canceled = true
  endApprovals(runId)
  run.abort.abort()
}

export function cancelAll() {
  for (const id of runs.keys()) cancelRun(id)
}
