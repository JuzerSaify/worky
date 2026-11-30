import { app, powerSaveBlocker } from 'electron'
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { PROVIDERS } from '@shared/providers'
import { PROVIDER_IDS, type AgentEvent, type ApprovalRequest, type ProviderId, type RunPlan, type RunRequest } from '@shared/types'
import { ADAPTERS, APPROVAL_TOOL, registerConnectors, type McpLaunch } from '../providers/adapters'
import { confirmAction, endApprovals, requestApproval, startApprovals, type PromptResult } from './approvals'
import { detectProvider, ensureStatus } from '../providers/detect'
import { getSettings } from '../settings'
import { canPassArgsSafely, childEnv, killTree, spawnCli, type SpawnedProcess } from '../util/exec'
import { planRun } from './router'
import { effortsFor, isVariantError, listModels, resolveRunModel } from '../providers/models'
import { beginCheckpoint, endCheckpoint } from '../checkpoints'
import type { RunStatus } from './types'
import { classifyFailure, formatReset, limitFor, markLimited, type FailureKind } from './limits'
import { handoffPrompt, withContext, workyInstructions, type Handoff } from './prompts'
import type { ToolBridge } from '../bridge/server'
import { activeConnectorDefs, connectorsForRun, type RunConnector } from '../connectors'
import { connectorsMentioned, scopeConnectors } from '@shared/connectors'
import { pressure } from '@shared/usage'
import { limitsFor, recordRun, refreshLimits, setLimits } from '../usage'

type Send = (e: AgentEvent) => void

interface ActiveRun {
  id: string
  proc?: SpawnedProcess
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

export function labelForRun(runId: string): string {
  const plan = runs.get(runId)?.plan
  return plan ? PROVIDERS[plan.provider].name : 'Worky'
}

export function browserForRun(runId: string): boolean {
  return Boolean(runs.get(runId)?.plan?.browserTools)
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
export function confirmForRun(runId: string, request: { title: string; detail: string; reason?: string; kind?: 'browser' | 'handoff' }, onAsk?: (r: ApprovalRequest) => void) {
  const run = runs.get(runId)
  if (!run || run.canceled) return Promise.resolve('denied' as const)
  return confirmAction(runId, { tool: 'browser', kind: 'browser', ...request }, run.send, onAsk)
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
  const run: ActiveRun = { id: req.runId, canceled: false, started: Date.now(), send, approvals: false, attemptText: '' }
  runs.set(req.runId, run)
  holdAwake()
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
    const needs = { connectors: connectorsMentioned(req.prompt, activeConnectorDefs()).length > 0, pressure: (p: ProviderId) => pressure(limitsFor(p)) }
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
      if ((outcome === 'limit' || outcome === 'error') && run.attemptText.trim()) {
        run.handoff = { from: PROVIDERS[plan.provider].name, why: outcome === 'limit' ? 'usage limit' : 'error', text: clipMiddle(run.attemptText.trim(), 4000) }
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

type Outcome = { outcome: 'ok' | 'error' | 'retry' | 'limit' | 'variant'; errors: string[] }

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
function execute(req: RunRequest, plan: RunPlan, run: ActiveRun, send: Send, bridge: ToolBridge, opts: { noVariant?: boolean } = {}): Promise<Outcome> {
  return new Promise(async (done) => {
    const attemptStart = Date.now()
    const errors: string[] = []
    let settled = false
    const used = { in: 0, out: 0, cached: 0, cost: 0, any: false }
    const resolve = (outcome: Outcome['outcome']) => {
      if (settled) return
      settled = true
      // Every attempt that really ran goes in the usage ledger, whatever its outcome.
      if (outcome !== 'retry' && outcome !== 'variant') {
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
    const adapter = ADAPTERS[plan.provider]
    const cwd = req.cwd || homedir()
    run.cwd = cwd
    const argsSafe = canPassArgsSafely(status.path)
    const sessionId = req.sessions?.[plan.provider]
    // Code vs Cowork is inferred from the task itself, so users never have to switch modes.
    const mode = ['writing', 'files', 'research', 'browser'].includes(plan.category) ? 'cowork' : 'code'
    // Connected apps reach the agent through Worky's loopback proxy (MCP-capable agents only).
    const connected = PROVIDERS[plan.provider].supportsBrowserTools && bridge.url ? await connectorsForRun().catch(() => []) : []
    registerConnectors(connected)
    // Claude Code loads MCP tools on demand; the others get only the apps this chat is about.
    const recent = [req.prompt, ...(req.history ?? []).slice(-6).map((h) => h.text)].join('\n')
    const connectors = scopeConnectors(connected, recent, activeConnectorDefs(), plan.provider === 'claude')
    const instructions = workyInstructions({
      mode,
      cwd,
      plan,
      userName: settings.userName,
      workyTools: PROVIDERS[plan.provider].supportsBrowserTools,
      connectors: connectors.map((c) => ({ id: c.id, name: c.name, tools: c.tools.length })),
      projectInstructions: req.cwd ? settings.projects?.[req.cwd]?.instructions : undefined,
      otherConnectors: connected.filter((c) => !connectors.includes(c)).map((c) => c.name)
    })
    const fold = adapter.foldsContext({ argsSafe })
    // An agent joining the chat (or taking over a stopped run) gets the context it missed.
    const userPrompt = handoffPrompt(req.prompt, plan.provider, Boolean(sessionId), req.history, run.handoff)
    const prompt = fold && !sessionId ? withContext(userPrompt, instructions) : userPrompt
    // Every MCP-capable agent gets the Worky tools; browser tools are added only when the task needs the web.
    const mcp = PROVIDERS[plan.provider].supportsBrowserTools && bridge.url ? buildMcp(req.runId, bridge, connectors) : undefined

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
      images: req.images
    })
    run.approvals = inv.args.includes('--permission-prompt-tool')

    run.attemptText = ''
    const relay: Send = (e) => {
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

    child.on('error', (err) => {
      errors.push(`Couldn't launch ${PROVIDERS[plan.provider].name}: ${err.message}`)
      resolve('retry')
    })
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      if (!firstOutput) {
        firstOutput = true
        send({ type: 'log', runId: req.runId, line: `${PROVIDERS[plan.provider].name} first output after ${Date.now() - spawnedAt}ms` })
      }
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
      if (stdoutBuf.trim()) parser.line(stdoutBuf)
      parser.end()
      if (run.canceled) return resolve('error')
      const errorSeen = errors.length > 0
      if (code === 0 && !errorSeen) return resolve('ok')
      const tail = stderrTail.slice(-6).join('\n').trim()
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
  if (run.proc) killTree(run.proc.child)
}

export function cancelAll() {
  for (const id of runs.keys()) cancelRun(id)
}
