import { app, powerSaveBlocker } from 'electron'
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { PROVIDERS } from '@shared/providers'
import { PROVIDER_IDS, type AgentEvent, type ApprovalRequest, type ProviderId, type RunPlan, type RunRequest, type Settings } from '@shared/types'
import { ADAPTERS, APPROVAL_TOOL, registerConnectors, type McpLaunch } from '../providers/adapters'
import { hasPendingApproval, confirmAction, endApprovals, requestApproval, startApprovals, type PromptResult } from './approvals'
import { detectProvider, ensureStatus } from '../providers/detect'
import { getSettings } from '../settings'
import { canPassArgsSafely, childEnv, killTree, spawnCli, type SpawnedProcess } from '../util/exec'
import { planRun } from './router'
import { effortsFor, isVariantError, listModels, resolveRunModel } from '../providers/models'
import { beginCheckpoint, endCheckpoint } from '../checkpoints'
import type { RunStatus } from './types'
import { classifyFailure, formatReset, isStaleSession, limitFor, markLimited, type FailureKind } from './limits'
import { handoffPrompt, turnContext, withContext, workyInstructions, type Handoff } from './prompts'
import type { ToolBridge } from '../bridge/server'
import { activeConnectorDefs, connectorsForRun, type RunConnector } from '../connectors'
import { connectorsMentioned, scopeConnectors } from '@shared/connectors'
import { pressure } from '@shared/usage'
import { limitsFor, recordRun, refreshLimits, setLimits } from '../usage'
import { memoryForRun, remember } from '../memory'
import { explicitMemory, memoryLines } from '@shared/memory'
import { discoverSkills } from '../skills'
import { skillsForAgent } from '@shared/skills'
import { environmentLine, projectFacts } from './context'
import { cachedLocalServers, localServers } from '../local'
import { runDeepSeek } from './deepseek'
import { LOCAL_AGENT_ORDER, LOCAL_LABEL, agentsForServer, parseLocalModelId } from '@shared/local'

type Send = (e: AgentEvent) => void

interface ActiveRun {
  id: string
  threadId: string
  proc?: SpawnedProcess
  /** Stops an in-process agent (DeepSeek). */
  abort?: AbortController
  canceled: boolean
  plan?: RunPlan
  cwd?: string
  started: number
  send: Send
  /** Permission prompts for the current attempt go through Worky's approval cards. */
  approvals: boolean
  /** What the current attempt has written so far, for the next agent if this one stops. */
  attemptText: string
  /** Progress from an agent that stopped partway, handed to the one taking over. */
  handoff?: Handoff
}

const runs = new Map<string, ActiveRun>()

// Keep the computer from sleeping while any agent is working: long runs shouldn't stall overnight.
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

function mcpScriptPath(): string {
  return app.isPackaged ? join(process.resourcesPath, 'worky-mcp.cjs') : join(app.getAppPath(), 'resources', 'worky-mcp.cjs')
}

/** Keep the start and end of a long text (the end is where the work stopped). */
function clipMiddle(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, Math.floor(max * 0.25))}\n…\n${text.slice(-Math.floor(max * 0.75))}`
}

function runDir(): string {
  const dir = join(app.getPath('userData'), 'runs')
  mkdirSync(dir, { recursive: true })
  return dir
}

function buildMcp(runId: string, bridge: ToolBridge, connectors: RunConnector[]): McpLaunch {
  const env = {
    ELECTRON_RUN_AS_NODE: '1',
    WORKY_BRIDGE_URL: bridge.url,
    WORKY_BRIDGE_TOKEN: bridge.token,
    WORKY_RUN_ID: runId
  }
  const launch = { command: process.execPath, args: [mcpScriptPath()], env }
  const remotes = connectors.map((c) => ({ id: c.id, url: c.url }))
  const file = join(runDir(), `mcp-${runId}.json`)
  const servers: Record<string, unknown> = { worky: { type: 'stdio', ...launch } }
  for (const r of remotes) servers[r.id] = { type: 'http', url: r.url }
  writeFileSync(file, JSON.stringify({ mcpServers: servers }, null, 2))
  return { ...launch, remotes, claudeConfigFile: file }
}

/** Agent runs in progress (an app update waits for them). */
export function activeRunCount(): number {
  return runs.size
}

/** The agent a run is using right now. */
export function providerForRun(runId: string): ProviderId | undefined {
  return runs.get(runId)?.plan?.provider
}

export function labelForRun(runId: string): string {
  const plan = runs.get(runId)?.plan
  return plan ? PROVIDERS[plan.provider].name : 'Worky'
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

export function approvalsForRun(runId: string): boolean {
  return Boolean(runs.get(runId)?.approvals)
}

/** A permission prompt from the agent: shown as a card in the chat until the user answers. */
export function approveForRun(runId: string, tool: string, input: Record<string, unknown>, onAsk?: (r: ApprovalRequest) => void): Promise<PromptResult> {
  const run = runs.get(runId)
  if (!run || run.canceled) return Promise.resolve({ behavior: 'deny', message: 'This run has ended.' })
  return requestApproval(runId, tool, input, run.send, onAsk)
}

/** A browser step that needs the user's OK (purchase, send, delete). */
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

export async function availableProviders(): Promise<ProviderId[]> {
  const settings = getSettings()
  const statuses = await Promise.all(PROVIDER_IDS.filter((id) => settings.providers[id].enabled).map((id) => ensureStatus(id)))
  return statuses.filter((s) => s.installed && !limitFor(s.id)).map((s) => s.id)
}

/** Agents that are installed and enabled but paused after hitting a usage limit. */
async function limitedProviders(): Promise<ProviderId[]> {
  const settings = getSettings()
  const statuses = await Promise.all(PROVIDER_IDS.filter((id) => settings.providers[id].enabled).map((id) => ensureStatus(id)))
  return statuses.filter((s) => s.installed && limitFor(s.id)).map((s) => s.id)
}

export async function startRun(req: RunRequest, send: Send, bridge: ToolBridge): Promise<void> {
  const run: ActiveRun = { id: req.runId, threadId: req.threadId, canceled: false, started: Date.now(), send, approvals: false, attemptText: '' }
  runs.set(req.runId, run)
  holdAwake()
  // "Remember that…" / "From now on…" in the person's own words: Worky saves it, whichever agent runs.
  const settingsNow = getSettings()
  if (settingsNow.memory?.enabled !== false && !req.private) {
    const wanted = explicitMemory(req.prompt, Boolean(req.cwd))
    if (wanted) {
      const saved = remember(wanted.text, wanted.scope, { project: req.cwd, source: 'user' })
      if (saved.item) send({ type: 'notice', runId: req.runId, level: 'info', message: `Saved to ${wanted.scope === 'project' ? 'project' : 'your'} memory: “${saved.item.text}”` })
    }
  }
  startApprovals(req.runId, req.allowRules)
  const tried: ProviderId[] = []
  const t0 = Date.now()
  const timing: string[] = []
  const mark = (label: string) => timing.push(`${label} ${Date.now() - t0}ms`)
  const settings = getSettings()
  // Snapshot the workspace (so this run's changes can be reviewed and undone) while the agent
  // is being chosen; the agent only starts once the snapshot exists.
  const workdir = req.cwd || homedir()
  const checkpoint: Promise<{ ok: boolean; reason?: string } | null> =
    settings.checkpoints && workdir !== homedir() ? beginCheckpoint(req.runId, workdir).catch(() => null) : Promise.resolve(null)
  let checkpointNoted = false
  const awaitCheckpoint = async () => {
    const cp = await checkpoint
    if (!checkpointNoted) {
      checkpointNoted = true
      mark('snapshot')
      if (cp && !cp.ok && cp.reason && /git|files/.test(cp.reason)) send({ type: 'notice', runId: req.runId, level: 'info', message: `Undo is off for this run: ${cp.reason}` })
    }
    return cp
  }
  const finish = async (status: RunStatus) => {
    endApprovals(req.runId)
    if ((await awaitCheckpoint())?.ok) {
      const files = await endCheckpoint(req.runId)
      if (files?.length) send({ type: 'changes', runId: req.runId, files })
    }
    send({ type: 'done', runId: req.runId, status, durationMs: Date.now() - run.started })
  }
  try {
    // Re-detect lazily so an agent installed while Worky was open is picked up.
    let available = await availableProviders()
    if (available.length === 0) {
      await Promise.all(PROVIDER_IDS.map(detectProvider))
      available = await availableProviders()
    }
    mark('agents')
    // Model lists come from cache; a cold cache gets a moment, then the run goes ahead without it.
    await Promise.race([listModels().catch(() => []), new Promise((r) => setTimeout(r, 400))])
    mark('models')
    // Tell the user up front when the agent they picked (or this chat's agent) is paused.
    const wanted = req.provider && req.provider !== 'auto' ? req.provider : req.lastProvider
    const paused = wanted ? limitFor(wanted) : undefined
    if (wanted && paused) {
      send({ type: 'notice', runId: req.runId, level: 'info', message: `${PROVIDERS[wanted].name} is at its usage limit until about ${formatReset(paused.until)}, so another agent will take this one.` })
    }
    // A request that names a connected app goes to an agent that can use connectors.
    // …and Worky's own choice steers away from agents close to their plan limits.
    const needs: Parameters<typeof planRun>[5] = {
      connectors: connectorsMentioned(req.prompt, activeConnectorDefs()).length > 0,
      pressure: (p: ProviderId) => pressure(limitsFor(p)),
      local: quickLocalModel(settings, available),
      failed: (p, category) => (recentFailures.get(`${p}:${category}`) ?? 0) > Date.now() - FAIL_MEMORY,
      tierModels: true
    }
    for (;;) {
      const plan = planRun(req, settings, available, tried, effortsFor, needs)
      if (!plan) {
        const limited = await limitedProviders()
        send({
          type: 'error',
          runId: req.runId,
          message:
            tried.length > 0
              ? `None of your agents could complete this run (${tried.map((p) => PROVIDERS[p].name).join(', ')}). Open Settings → Agents and run the checks.`
              : limited.length > 0
                ? `Every available agent is at its usage limit (${limited.map((p) => `${PROVIDERS[p].name} until ${formatReset(limitFor(p)!.until)}`).join(', ')}).`
                : 'No agent CLI is installed or enabled. Open Settings → Agents to install and sign in to Claude Code, Codex, Antigravity or OpenCode.'
        })
        await finish('error')
        return
      }
      // A model on this computer: check its server answers before starting the agent.
      const local = parseLocalModelId(plan.model)
      if (local) {
        const problem = await localProblem(local, plan.provider)
        if (problem) {
          const onAuto = (req.provider ?? settings.defaultProvider) === 'auto'
          if (onAuto && !needs.noLocal) {
            needs.noLocal = true
            send({ type: 'notice', runId: req.runId, level: 'info', message: `${problem} Using ${PROVIDERS[plan.provider].name}'s own model instead.` })
            continue
          }
          send({ type: 'error', runId: req.runId, message: `${problem} Start it, or pick another model in the model menu.` })
          await finish('error')
          return
        }
        plan.local = local.server
      }
      tried.push(plan.provider)
      // Name the model in the plan so the chat header can show it ("Claude Code · Opus 5.5").
      const chosen = resolveRunModel(plan.provider, plan.model ?? '', plan.effort)
      if (chosen.label) plan.modelLabel = chosen.label
      run.plan = plan
      send({ type: 'plan', runId: req.runId, plan })
      mark('plan')
      await awaitCheckpoint()
      if (run.canceled) {
        await finish('canceled')
        return
      }
      if (tried.length === 1) send({ type: 'log', runId: req.runId, line: `Worky startup: ${timing.join(' · ')}` })
      let { outcome, errors } = await execute(req, plan, run, send, bridge)
      // OpenCode names effort variants per model; if this model lacks the one asked for, run it at its default.
      if (outcome === 'variant' && !run.canceled) {
        send({ type: 'notice', runId: req.runId, level: 'info', message: `${plan.modelLabel ?? 'This OpenCode model'} has no “${plan.effort}” effort setting, so it ran at its default effort.` })
        ;({ outcome, errors } = await execute(req, plan, run, send, bridge, { noVariant: true }))
      }
      if (outcome === 'stale' && !run.canceled) {
        send({ type: 'log', runId: req.runId, line: `${PROVIDERS[plan.provider].name} couldn't find its earlier session; starting a fresh one with this chat as context.` })
        ;({ outcome, errors } = await execute(req, plan, run, send, bridge, { noSession: true }))
        if (outcome === 'stale') outcome = 'error'
      }
      // Auto picked a model inside the agent and the agent refused it (not on this plan, say):
      // run the same agent again on its own default model.
      if ((outcome === 'retry' || outcome === 'error') && plan.autoModel && !run.canceled && !run.attemptText.trim() && /\bmodel\b/i.test(errors.join('\n'))) {
        needs.tierModels = false
        tried.splice(tried.indexOf(plan.provider), 1)
        send({ type: 'notice', runId: req.runId, level: 'info', message: `${plan.modelLabel ?? 'That model'} isn't available to you in ${PROVIDERS[plan.provider].name}, so this runs on your default model.` })
        continue
      }
      if ((outcome === 'limit' || outcome === 'error' || outcome === 'stalled') && run.attemptText.trim()) {
        run.handoff = { from: PROVIDERS[plan.provider].name, why: outcome === 'limit' ? 'usage limit' : outcome === 'stalled' ? 'stopped responding' : 'error', text: clipMiddle(run.attemptText.trim(), 4000) }
      }
      if (outcome === 'stalled' && !run.canceled) {
        const next = settings.autoFallback ? planRun(req, settings, available, tried, effortsFor, needs) : null
        if (next) {
          send({ type: 'notice', runId: req.runId, level: 'warn', message: `${errors[0] ?? `${PROVIDERS[plan.provider].name} stopped responding.`} Continuing with ${PROVIDERS[next.provider].name}.` })
          continue
        }
      }
      if (outcome === 'limit' && !run.canceled) {
        const until = limitFor(plan.provider)?.until
        const next = settings.autoFallback ? planRun(req, settings, available, tried, effortsFor, needs) : null
        const when = until ? ` until about ${formatReset(until)}` : ''
        if (next) {
          send({
            type: 'notice',
            runId: req.runId,
            level: 'warn',
            message: `${PROVIDERS[plan.provider].name} hit its usage limit — paused${when}. Continuing with ${PROVIDERS[next.provider].name}.`
          })
          continue
        }
        errors.push(`${PROVIDERS[plan.provider].name} hit its usage limit${when ? ` and is paused${when}` : ''}. No other agent is available to take over.`)
      }
      if (outcome === 'retry' && settings.autoFallback && !run.canceled) {
        const next = planRun(req, settings, available, tried, effortsFor, needs)
        if (next) {
          // The first agent never really started, so its error becomes a notice, not a failure.
          const why = errors[0]?.split('\n')[0]?.slice(0, 160)
          send({
            type: 'notice',
            runId: req.runId,
            level: 'warn',
            message: `${PROVIDERS[plan.provider].name} couldn't start${why ? ` (${why})` : ''} — switching to ${PROVIDERS[next.provider].name}.`
          })
          continue
        }
      }
      if (outcome !== 'ok' && !run.canceled) recentFailures.set(`${plan.provider}:${plan.category}`, Date.now())
      for (const message of errors) send({ type: 'error', runId: req.runId, message })
      await finish(run.canceled ? 'canceled' : outcome === 'ok' ? 'success' : 'error')
      return
    }
  } catch (err: any) {
    send({ type: 'error', runId: req.runId, message: String(err?.message ?? err) })
    await finish('error')
  } finally {
    endApprovals(req.runId)
    runs.delete(req.runId)
    releaseAwake()
    const cfg = join(runDir(), `mcp-${req.runId}.json`)
    if (existsSync(cfg)) rmSync(cfg, { force: true })
  }
}

/** Agents that failed at a kind of work recently ("claude:debug" → when): Auto tries others first. */
const recentFailures = new Map<string, number>()
const FAIL_MEMORY = 20 * 60_000

type Outcome = { outcome: 'ok' | 'error' | 'retry' | 'limit' | 'variant' | 'stale' | 'stalled'; errors: string[] }

/** How long an agent may go silent before Worky calls it stuck. A running tool (a long test
 * suite, a build) gets longer; a run waiting on the person (an approval, a sign-in) never times out. */
export const STALL_MS = 10 * 60_000
export const STALL_WITH_TOOL_MS = 45 * 60_000

const FIX: Record<FailureKind, (p: ProviderId) => string> = {
  auth: (p) => `Sign in once from a terminal: ${PROVIDERS[p].loginHint}`,
  network: () => 'Check your internet connection, then try again.',
  missing: (p) => `Install it with \`${PROVIDERS[p].installCommand[process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux']}\`.`,
  limit: () => '',
  unknown: () => 'Open Settings → Agents and run the checks for details.'
}

/**
 * Runs one agent attempt. Resolves 'ok', 'error' (the agent ran but failed) or 'retry'
 * (it never really started). Errors are returned, not sent, so a fallback can soften them.
 */
function execute(req: RunRequest, plan: RunPlan, run: ActiveRun, send: Send, bridge: ToolBridge, opts: { noVariant?: boolean; noSession?: boolean } = {}): Promise<Outcome> {
  return new Promise(async (done) => {
    const attemptStart = Date.now()
    const errors: string[] = []
    let settled = false
    const used = { in: 0, out: 0, cached: 0, cost: 0, any: false }
    const resolve = (outcome: Outcome['outcome']) => {
      if (settled) return
      settled = true
      // Every attempt that really ran goes in the usage ledger, whatever its outcome.
      if (outcome !== 'retry' && outcome !== 'variant' && outcome !== 'stale') {
        recordRun({
          at: attemptStart,
          provider: plan.provider,
          model: plan.model,
          ok: outcome === 'ok',
          durationMs: Date.now() - attemptStart,
          inputTokens: used.in,
          outputTokens: used.out,
          cachedTokens: used.cached,
          costUsd: used.cost || undefined
        })
        // Codex and Antigravity report plan limits on request; read them while they're fresh.
        void refreshLimits([plan.provider])
      }
      done({ outcome, errors })
    }
    const settings = getSettings()
    const status = await ensureStatus(plan.provider)
    if (!status.path) return resolve('retry')
    if (plan.provider === 'deepseek') {
      const outcome = await executeDeepSeek(req, plan, run, send, bridge, errors, used)
      return resolve(outcome)
    }
    const adapter = ADAPTERS[plan.provider]
    const cwd = req.cwd || homedir()
    run.cwd = cwd
    const argsSafe = canPassArgsSafely(status.path)
    const localModel = parseLocalModelId(plan.model)
    const local = localModel ? { ...localModel, url: localUrl(settings, localModel.server) } : undefined
    // Local runs start fresh with the chat as context: cloud sessions can't move to a local model
    // (or back) safely, and the agent's own session stays untouched for its next cloud turn.
    const sessionId = local || opts.noSession ? undefined : req.sessions?.[plan.provider]
    // Code vs Cowork is inferred from the task itself, so users never have to switch modes.
    const mode = ['writing', 'files', 'research', 'browser', 'computer'].includes(plan.category) ? 'cowork' : 'code'
    // Connected apps reach the agent through Worky's loopback proxy (MCP-capable agents only).
    // Local models get a lean setup: fewer tools and a shorter brief keep small models on task.
    const connected = PROVIDERS[plan.provider].supportsBrowserTools && bridge.url && !local ? await connectorsForRun().catch(() => []) : []
    registerConnectors(connected)
    // Claude Code loads MCP tools on demand; the others get only the apps this chat is about.
    const recent = [req.prompt, ...(req.history ?? []).slice(-6).map((h) => h.text)].join('\n')
    const connectors = scopeConnectors(connected, recent, activeConnectorDefs(), plan.provider === 'claude')
    // Context every agent starts with: the machine and date, the project's facts, memory and skills.
    const memoryOn = settings.memory?.enabled !== false && !req.private
    const mem = memoryOn ? memoryForRun(req.cwd ?? null) : { global: [], project: [] }
    const [facts, skills] = await Promise.all([
      projectFacts(cwd, plan.provider).catch(() => ({ lines: [] as string[] })),
      settings.skills?.share !== false ? discoverSkills(req.cwd ?? null).catch(() => []) : Promise.resolve([])
    ])
    const memoryBudget = local ? 600 : 1600
    const useMcp = PROVIDERS[plan.provider].supportsBrowserTools && Boolean(bridge.url) && (!local || plan.browserTools || Boolean(plan.computerUse))
    const instructions = workyInstructions({
      environment: environmentLine(),
      facts: facts.lines,
      memory: { global: memoryLines(mem.global, memoryBudget), project: memoryLines(mem.project, memoryBudget) },
      canRemember: memoryOn && settings.memory?.autoSave !== false && useMcp,
      skills: local ? [] : skillsForAgent(skills, plan.provider, settings.skills?.disabled).slice(0, 40),
      local: Boolean(local),
      mode,
      cwd,
      plan,
      userName: settings.userName,
      workyTools: useMcp,
      connectors: connectors.map((c) => ({ id: c.id, name: c.name, tools: c.tools.length })),
      projectInstructions: extraInstructions(req, settings),
      otherConnectors: connected.filter((c) => !connectors.includes(c)).map((c) => c.name)
    })
    const fold = adapter.foldsContext({ argsSafe })
    // An agent joining the chat (or taking over a stopped run) gets the context it missed.
    const userPrompt = handoffPrompt(req.prompt, plan.provider, Boolean(sessionId), req.history, run.handoff)
    // A resumed session already has the first turn's brief; tools attached only now bring their rules.
    const turnNotes = fold && sessionId ? turnContext({ plan, connectors: connectors.map((c) => ({ id: c.id, name: c.name, tools: c.tools.length })) }) : ''
    const prompt = fold && !sessionId ? withContext(userPrompt, instructions) : turnNotes ? withContext(userPrompt, turnNotes) : userPrompt
    // Every MCP-capable agent gets the Worky tools; browser tools are added only when the task needs the web.
    const mcp = useMcp ? buildMcp(req.runId, bridge, connectors) : undefined

    // The model id the CLI expects (Antigravity: the effort variant) and whether --effort applies.
    const resolved = resolveRunModel(plan.provider, plan.model ?? '', plan.effort, { flags: status.flags, noVariant: opts.noVariant })
    const inv = adapter.build({
      runId: req.runId,
      prompt,
      instructions,
      foldInstructions: fold,
      plan: { ...plan, model: resolved.model },
      cwd,
      sessionId,
      autonomy: req.autonomy ?? settings.autonomy,
      mcp,
      // Long prompts (a handed-over chat) go through stdin: Windows caps a command line at 32K characters.
      argsSafe: argsSafe && prompt.length < 12_000,
      flags: status.flags,
      passEffort: resolved.passEffort,
      approvalTool: settings.approvals !== false ? APPROVAL_TOOL : undefined,
      allowRules: req.allowRules,
      // A local model only gets images it can read; the others still see the paths in the message.
      images: local && localVision(localModel!) !== true ? undefined : req.images,
      local
    })
    run.approvals = inv.args.includes('--permission-prompt-tool')

    run.attemptText = ''
    const relay: Send = (e) => {
      if (local && e.type === 'session') return
      if (local && e.type === 'usage') e = { ...e, costUsd: undefined }
      if (local && e.type === 'limits') return
      if (e.type === 'tool') {
        if (e.status === 'running') openTools.add(e.toolId)
        else openTools.delete(e.toolId)
      }
      if (e.type === 'error') errors.push(e.message)
      else if (e.type === 'limits') setLimits(e.provider, e.windows)
      else {
        if (e.type === 'text' && run.attemptText.length < 200_000) run.attemptText += e.delta
        if (e.type === 'usage') {
          used.in += e.inputTokens ?? 0
          used.out += e.outputTokens ?? 0
          used.cached += e.cachedTokens ?? 0
          used.cost += e.costUsd ?? 0
        }
        send(e)
      }
    }
    const openTools = new Set<string>()
    const parser = adapter.parser(req.runId, relay)
    let stderrTail: string[] = []
    let stdoutBuf = ''
    let proc: SpawnedProcess
    try {
      proc = spawnCli(status.path, inv.args, { cwd, env: childEnv(inv.env), stdio: ['pipe', 'pipe', 'pipe'] })
    } catch (err: any) {
      errors.push(`Couldn't launch ${PROVIDERS[plan.provider].name}: ${err?.message ?? err}`)
      return resolve('retry')
    }
    run.proc = proc
    const child = proc.child
    const spawnedAt = Date.now()
    let firstOutput = false
    // Watchdog: an agent that produces nothing for a long time (a hung request, a stuck MCP
    // server, a prompt nobody can see) is stopped so the chat doesn't spin forever.
    let lastActivity = Date.now()
    let stalled = false
    const watchdog = setInterval(() => {
      if (run.canceled || stalled) return
      if (hasPendingApproval(req.runId)) {
        lastActivity = Date.now()
        return
      }
      const quiet = Date.now() - lastActivity
      if (quiet < (openTools.size ? STALL_WITH_TOOL_MS : STALL_MS)) return
      stalled = true
      errors.push(`${PROVIDERS[plan.provider].name} stopped responding (nothing for ${Math.round(quiet / 60_000)} minutes), so Worky stopped it.`)
      killTree(child)
    }, 15_000)
    watchdog.unref?.()

    child.on('error', (err) => {
      clearInterval(watchdog)
      errors.push(`Couldn't launch ${PROVIDERS[plan.provider].name}: ${err.message}`)
      resolve('retry')
    })
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      if (!firstOutput) {
        firstOutput = true
        send({ type: 'log', runId: req.runId, line: `${PROVIDERS[plan.provider].name} first output after ${Date.now() - spawnedAt}ms` })
      }
      lastActivity = Date.now()
      stdoutBuf += chunk
      let nl: number
      while ((nl = stdoutBuf.indexOf('\n')) >= 0) {
        const line = stdoutBuf.slice(0, nl)
        stdoutBuf = stdoutBuf.slice(nl + 1)
        if (line.trim()) parser.line(line)
      }
    })
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (chunk: string) => {
      lastActivity = Date.now()
      for (const line of chunk.split(/\r?\n/)) {
        if (!line.trim()) continue
        stderrTail.push(line)
        if (stderrTail.length > 40) stderrTail = stderrTail.slice(-40)
        send({ type: 'log', runId: req.runId, line })
      }
    })
    if (inv.stdin !== undefined) {
      child.stdin?.on('error', () => {})
      child.stdin?.write(inv.stdin)
    }
    child.stdin?.end()

    child.on('close', (code) => {
      clearInterval(watchdog)
      if (stdoutBuf.trim()) parser.line(stdoutBuf)
      parser.end()
      if (run.canceled) return resolve('error')
      if (stalled) return resolve('stalled')
      const errorSeen = errors.length > 0
      if (code === 0 && !errorSeen) return resolve('ok')
      const tail = stderrTail.slice(-6).join('\n').trim()
      // The session to resume is gone: start a fresh one with the chat as context.
      if (sessionId && !parser.hadOutput() && isStaleSession([...errors, tail].join('\n'))) {
        errors.length = 0
        return resolve('stale')
      }
      if (plan.provider === 'opencode' && resolved.model?.includes('#') && !parser.hadOutput() && isVariantError([...errors, tail].join('\n'))) {
        errors.length = 0
        return resolve('variant')
      }
      const kind = classifyFailure([...errors, tail].join('\n'))
      if (kind === 'limit') {
        markLimited(plan.provider, [...errors, tail].join('\n'))
        return resolve('limit')
      }
      const quickFail = Date.now() - attemptStart < 15000 && !parser.hadOutput()
      const fix = FIX[kind](plan.provider)
      if (!errorSeen) errors.push(`${PROVIDERS[plan.provider].name} exited with code ${code}.${tail ? `\n\n${tail}` : ''}`)
      if (fix) errors.push(fix)
      resolve(quickFail || kind === 'auth' || kind === 'missing' ? 'retry' : 'error')
    })
  })
}

export function cancelRun(runId: string) {
  const run = runs.get(runId)
  if (!run) return
  run.canceled = true
  endApprovals(runId)
  run.abort?.abort()
  if (run.proc) killTree(run.proc.child)
}

/**
 * DeepSeek runs inside Worky: the same brief, memory, skills and tools as the CLI agents, with
 * the conversation so far folded into the prompt (the API keeps no session).
 */
async function executeDeepSeek(
  req: RunRequest,
  plan: RunPlan,
  run: ActiveRun,
  send: Send,
  bridge: ToolBridge,
  errors: string[],
  used: { in: number; out: number; cached: number; cost: number; any: boolean }
): Promise<Outcome['outcome']> {
  const settings = getSettings()
  const cwd = req.cwd || homedir()
  run.cwd = cwd
  const mode = ['writing', 'files', 'research', 'browser', 'computer'].includes(plan.category) ? 'cowork' : 'code'
  const connected = bridge.url ? await connectorsForRun().catch(() => []) : []
  registerConnectors(connected)
  const recent = [req.prompt, ...(req.history ?? []).slice(-6).map((h) => h.text)].join('\n')
  const connectors = scopeConnectors(connected, recent, activeConnectorDefs(), false)
  const memoryOn = settings.memory?.enabled !== false && !req.private
  const mem = memoryOn ? memoryForRun(req.cwd ?? null) : { global: [], project: [] }
  const [facts, skills] = await Promise.all([
    projectFacts(cwd, plan.provider).catch(() => ({ lines: [] as string[] })),
    settings.skills?.share !== false ? discoverSkills(req.cwd ?? null).catch(() => []) : Promise.resolve([])
  ])
  const instructions = workyInstructions({
    environment: environmentLine(),
    facts: facts.lines,
    memory: { global: memoryLines(mem.global, 1600), project: memoryLines(mem.project, 1600) },
    canRemember: memoryOn && settings.memory?.autoSave !== false && Boolean(bridge.url),
    skills: skillsForAgent(skills, plan.provider, settings.skills?.disabled).slice(0, 40),
    local: false,
    mode,
    cwd,
    plan,
    userName: settings.userName,
    workyTools: Boolean(bridge.url),
    connectors: connectors.map((c) => ({ id: c.id, name: c.name, tools: c.tools.length })),
    projectInstructions: extraInstructions(req, settings),
    otherConnectors: connected.filter((c) => !connectors.includes(c)).map((c) => c.name)
  })
  const imageNote = req.images?.length ? `\n\n(Attached images, which this model can't see; describe what you need or read them as files: ${req.images.join(', ')})` : ''
  const prompt = handoffPrompt(req.prompt + imageNote, plan.provider, false, req.history, run.handoff)
  const resolved = resolveRunModel(plan.provider, plan.model ?? '', plan.effort)
  const model = resolved.model || (plan.effort === 'high' || plan.effort === 'xhigh' || plan.effort === 'max' ? 'deepseek-reasoner' : 'deepseek-chat')
  const autonomy = req.autonomy ?? settings.autonomy
  run.approvals = autonomy === 'balanced' && settings.approvals !== false
  run.abort = new AbortController()
  run.attemptText = ''
  const relay: Send = (e) => {
    if (e.type === 'error') return void errors.push(e.message)
    if (e.type === 'text' && run.attemptText.length < 200_000) run.attemptText += e.delta
    if (e.type === 'usage') {
      used.in += e.inputTokens ?? 0
      used.out += e.outputTokens ?? 0
      used.cached += e.cachedTokens ?? 0
    }
    send(e)
  }
  const outcome = await runDeepSeek({
    runId: req.runId,
    plan,
    model,
    cwd,
    autonomy,
    approvals: run.approvals,
    instructions,
    prompt,
    bridge: bridge.url ? bridge : null,
    connectors,
    maxSteps: Math.max(5, Math.min(200, settings.deepseek?.maxSteps ?? 40)),
    signal: run.abort.signal,
    send: relay,
    approve: (tool, input) => approveForRun(req.runId, tool, input)
  })
  if (outcome === 'limit') markLimited('deepseek', errors.join('\n') || 'DeepSeek usage limit')
  return outcome
}

export function cancelAll() {
  for (const id of runs.keys()) cancelRun(id)
}

// ───────────────────────────── Local models ─────────────────────────────

function localUrl(settings: ReturnType<typeof getSettings>, server: 'ollama' | 'lmstudio'): string {
  const url = server === 'ollama' ? settings.local?.ollamaUrl || 'http://127.0.0.1:11434' : settings.local?.lmstudioUrl || 'http://127.0.0.1:1234'
  return url.replace(/\/+$/, '')
}

function localVision(m: { server: 'ollama' | 'lmstudio'; name: string }): boolean | undefined {
  return cachedLocalServers()
    .find((s) => s.server === m.server)
    ?.models.find((x) => x.name === m.name)?.vision
}

/** Why a local model can't run right now, or null when its server is up and has it. */
async function localProblem(m: { server: 'ollama' | 'lmstudio'; name: string }, provider: ProviderId): Promise<string | null> {
  const settings = getSettings()
  const name = LOCAL_LABEL[m.server]
  if (settings.local?.enabled === false) return `Local models are turned off in Settings.`
  const servers = await localServers(settings.local).catch(() => [])
  const server = servers.find((s) => s.server === m.server)
  if (!server?.running) return `${name} isn't running at ${localUrl(settings, m.server)}.`
  if (!agentsForServer(server).includes(provider)) {
    return provider === 'claude' && m.server === 'ollama'
      ? `Claude Code needs Ollama ${'0.14'} or newer for local models (this is ${server.version ?? 'older'}).`
      : `${PROVIDERS[provider].name} can't run ${name} models.`
  }
  const model = server.models.find((x) => x.name === m.name)
  if (!model) return `${name} doesn't have ${m.name} (pull it first).`
  if (model.tools === false) return `${m.name} can't call tools, so agents can't run it.`
  return null
}

/** The local model for quick questions, when it's set, its server is up, and an agent can run it. */
function quickLocalModel(settings: ReturnType<typeof getSettings>, available: ProviderId[]): { model: string; label: string; agents: ProviderId[] } | undefined {
  if (settings.local?.enabled === false) return undefined
  const m = parseLocalModelId(settings.local?.quickModel)
  if (!m) return undefined
  const server = cachedLocalServers().find((s) => s.server === m.server && s.running)
  const model = server?.models.find((x) => x.name === m.name)
  if (!server || !model || model.tools === false) return undefined
  const can = agentsForServer(server)
  const agents = LOCAL_AGENT_ORDER.filter((p) => can.includes(p) && available.includes(p))
  return agents.length ? { model: settings.local.quickModel, label: m.name, agents } : undefined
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
