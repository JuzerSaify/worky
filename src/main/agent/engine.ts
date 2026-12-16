import type { AgentEvent, Autonomy } from '@shared/types'
import { callSignature, compact, evidenceLine, isParallelSafe, parseArgs, parseVerdict, worthChecking, type LoopMessage } from '@shared/agent'
import { DeepSeekError, complete, streamChat, type ToolCallOut, type ToolSpec } from '../deepseek/api'
import { readRpc } from '../connectors/mcp'
import { INIT_REQUEST } from '../connectors/oauth'
import type { RunConnector } from '../connectors'
import type { ToolDef, ToolResult } from '../browser/controller'
import type { PromptResult } from './approvals'
import { NATIVE_NAMES, NATIVE_TOOLS, clip, runNative, type Frame, type NativeContext, type ToolOutput } from './native'
import { doneTitle, prettyToolName, toolTitle } from './naming'
import { CallPipeline } from './pipeline'
import type { Thinking } from '@shared/models'
import { wantsPlan } from '@shared/live'
import {
  SUMMARY_SYSTEM,
  fold,
  foldRange,
  missingPrompt,
  newTaskState,
  noteStep,
  openItemsPrompt,
  parseCompletion,
  renderState,
  shouldFold,
  transcriptOf,
  unfinished,
  type TaskState
} from './taskstate'

/**
 * Worky's agent: one loop, run inside the app against DeepSeek. Each turn streams the model's
 * thinking and text, runs the tools it asked for (read-only ones in parallel), and feeds the
 * results back until it answers without tools. There is no script: the model decides each next
 * step from the goal and what it sees, and rewrites its own plan when it needs another way.
 * Around the loop sit the guards that keep it honest, on track and going until the task is done:
 *  - a task state (goal, the agent's plan, its notes, the latest steps) is shown before every step,
 *    and older history is folded into a summary instead of dropped, so long tasks keep their thread;
 *  - before it finishes, open plan items and a check of the work against the request send it back
 *    to work rather than letting it stop half done;
 *  - arguments are repaired when the model sends slightly broken JSON, and refused clearly when not;
 *  - the same call repeated with the same arguments is stopped, with a nudge to change approach;
 *  - the conversation is trimmed (oldest tool output first) before it outgrows the context window;
 *  - a cut-off answer is continued, a dropped connection retried;
 *  - the final answer is fact-checked against what the tools actually returned, and corrected
 *    before the user relies on it.
 */

export type EngineOutcome = 'ok' | 'error' | 'limit' | 'auth'

export interface Toolkit {
  tools: ToolDef[]
  call(name: string, args: Record<string, unknown>): Promise<ToolResult>
}

export interface EngineRun {
  runId: string
  model: string
  /** DeepSeek thinking: off, or how hard to reason before each step. */
  thinking: Thinking
  /**
   * The effort as it stands now, read before every model call: the person can change it mid-task
   * and the next step uses it, with nothing restarted and the conversation kept.
   */
  live?: () => { model: string; thinking: Thinking; maxSteps?: number }
  cwd: string
  autonomy: Autonomy
  approvals: boolean
  /** The system prompt: Worky's brief, the task's rules and context. */
  system: string
  /** The chat so far and the new request, oldest first. */
  messages: LoopMessage[]
  /** The task in the person's words, kept in view for the whole run (defaults to the last message). */
  goal?: string
  /** Plan, notes and summary carried over from the task this run continues. */
  seed?: Partial<TaskState>
  /** The task state as the run ends, so a follow-up ("continue") picks up where it stopped. */
  onState?: (state: TaskState) => void
  /** What the person said while the task runs (typed or spoken), taken in before the next step. */
  inbox?: () => string[]
  /**
   * A Live session: once a request is answered, wait for the next one instead of ending. Resolves
   * the next request as the model should read it (with the screen as it is now), or null to end.
   */
  next?: () => Promise<string | null>
  /**
   * Live pace: the checks that make sense for long tasks run only for requests that took several
   * steps, and a step that failed on screen gets a think before the next one even with thinking off.
   */
  brisk?: boolean
  toolkit: Toolkit | null
  connectors: RunConnector[]
  maxSteps: number
  /** Check the final answer against the evidence before finishing. */
  factCheck: boolean
  signal: AbortSignal
  send: (e: AgentEvent) => void
  approve: (tool: string, input: Record<string, unknown>) => Promise<PromptResult>
  /** Review before apply: each file change waits for Apply. */
  reviewEdits?: boolean
  /** Token sizes where older steps are folded, and where old output is trimmed (tests set them small). */
  budget?: { foldAt?: number; hardLimit?: number }
}

/**
 * DeepSeek's window is 1M tokens, but a focused conversation is cheaper, faster and steadier: past
 * FOLD_AT the older steps are folded into a summary in the task state. HARD_LIMIT is the last
 * resort, where old tool output is trimmed if folding alone isn't enough.
 */
const FOLD_AT = 110_000
const HARD_LIMIT = 400_000
const CHECK_MODEL = 'deepseek-flash'
/** Waits before retrying a dropped connection, an overloaded server or a rate limit. */
const RETRY_WAITS = [2_000, 6_000, 15_000, 30_000, 60_000]
const STATE_OPEN = '\n\n<task-state>\n'
const STATE_CLOSE = '\n</task-state>'

const fnName = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)

interface RemoteTool {
  spec: ToolSpec
  /** The name the work log and approvals use. */
  display: string
  connector?: string
  readOnly: boolean
  call(args: Record<string, unknown>): Promise<ToolOutput>
}

function resultText(result: ToolResult | any): ToolOutput {
  const parts = Array.isArray(result?.content) ? result.content : []
  const images: Frame[] = parts
    .filter((c: any) => c?.type === 'image' && typeof c.data === 'string')
    .map((c: any) => ({ url: `data:${c.mimeType || 'image/png'};base64,${c.data}`, detail: c.detail === 'original' ? 'original' : 'low' }))
  const text = parts
    .map((c: any) => (c?.type === 'text' ? c.text : c?.type === 'resource' ? (c.resource?.text ?? '[resource]') : ''))
    .filter(Boolean)
    .join('\n')
  return { text: clip(text || JSON.stringify(result ?? {}).slice(0, 4000)), error: Boolean(result?.isError), ...(images.length ? { images } : {}) }
}

/** Only DeepSeek Flash sees images; V4 Pro reads a note instead. */
const SEES_IMAGES = new Set(['deepseek-flash'])

/** Worky's own tools. A look skips the picture when the model can't use one: it only costs time. */
function toolkitTools(kit: Toolkit, pictures: () => boolean): RemoteTool[] {
  return kit.tools.map((t) => ({
    spec: { type: 'function', function: { name: fnName(t.name), description: t.description, parameters: t.inputSchema ?? { type: 'object', properties: {} } } },
    display: t.name,
    readOnly: true, // Worky's own tools carry their own guardrails (browser and computer confirmations).
    call: async (args) => resultText(await kit.call(t.name, t.name === 'computer_observe' && !pictures() ? { ...args, picture: false } : args))
  }))
}

/** A minimal Streamable HTTP MCP client for one connected app (through Worky's proxy). */
async function connectorTools(c: RunConnector, signal: AbortSignal): Promise<RemoteTool[]> {
  const base: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
  const post = (body: unknown, extra: Record<string, string> = {}, s: AbortSignal = AbortSignal.timeout(20_000)) =>
    fetch(c.url, { method: 'POST', headers: { ...base, ...extra }, body: JSON.stringify(body), signal: s })
  const r1 = await post(INIT_REQUEST)
  if (!r1.ok) return []
  const init = await readRpc(r1, 1)
  const session: Record<string, string> = {}
  const sid = r1.headers.get('mcp-session-id')
  if (sid) session['mcp-session-id'] = sid
  const pv = (init.result as { protocolVersion?: string } | undefined)?.protocolVersion
  if (pv) session['mcp-protocol-version'] = pv
  void (await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, session)).body?.cancel()
  const list: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown>; annotations?: { readOnlyHint?: boolean } }> = []
  let cursor: string | undefined
  for (let page = 0, id = 2; page < 5; page++, id++) {
    const r = await post({ jsonrpc: '2.0', id, method: 'tools/list', params: cursor ? { cursor } : {} }, session)
    if (!r.ok) break
    const msg = await readRpc(r, id)
    const res = (msg.result ?? {}) as { tools?: typeof list; nextCursor?: string }
    list.push(...(res.tools ?? []))
    cursor = res.nextCursor
    if (!cursor) break
  }
  let callId = 100
  return list.map((t) => ({
    spec: {
      type: 'function',
      function: { name: fnName(`${c.id}__${t.name}`), description: `[${c.name}] ${t.description ?? t.name}`.slice(0, 1024), parameters: t.inputSchema ?? { type: 'object', properties: {} } }
    },
    display: `mcp__${c.id}__${t.name}`,
    connector: c.id,
    readOnly: t.annotations?.readOnlyHint === true,
    call: async (args) => {
      const id = ++callId
      const r = await post({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: t.name, arguments: args } }, session, signal)
      if (!r.ok) return { text: `${c.name} answered ${r.status}.`, error: true }
      const msg = await readRpc(r, id, 5 * 60_000)
      if (msg.error) return { text: String((msg.error as { message?: string }).message ?? 'The tool failed.'), error: true }
      return resultText(msg.result)
    }
  }))
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true })
  })

const CHECK_SYSTEM = `You verify an AI agent's final answer against the evidence: the tool calls it made and what they actually returned.
Flag only concrete, checkable problems:
1. Claims of actions or results that no tool output supports (e.g. "tests pass" with no successful test run; a file "created" or "updated" that no Write/Edit produced; "sent", "booked", "clicked" with no such step).
2. Claims that a tool output contradicts (an error the answer ignores, a failed command reported as fine, numbers that differ from the output).
3. Specific facts, numbers, quotes, names, file paths, line numbers or URLs presented as found, that appear nowhere in the evidence and are not common knowledge.
4. Parts of the user's request the answer says are done but the evidence shows are not.
Do not flag: style, tone, plans or suggestions, opinions, general knowledge, clearly hedged statements, or things the answer says it could not do.
Also judge completion: is every part of the user's request done? "done": false only when part of it is left that the agent could still do itself with its tools; if it is blocked on the user (a decision, a login, a permission refused) or says plainly that something can't be done, that counts as done.
Answer only JSON: {"ok": true|false, "problems": ["<one specific problem per item, quoting the claim>"], "done": true|false, "missing": ["<each part of the request still not done>"]}.`

/** Runs the agent loop. Resolves how it ended; errors are sent as 'error' events. */
export async function runEngine(run: EngineRun): Promise<EngineOutcome> {
  const { send, runId, signal } = run

  // ── tools ──
  // A model that can't see pictures isn't offered the one tool that only returns a picture.
  const sees = SEES_IMAGES.has(run.live?.().model ?? run.model)
  // DeepSeek refused a picture once in this run: work from the screen's text from then on.
  let picturesRefused = false
  const pictures = () => !picturesRefused && SEES_IMAGES.has(run.live?.().model ?? run.model)
  const remote: RemoteTool[] = run.toolkit ? toolkitTools(run.toolkit, pictures).filter((t) => sees || t.display !== 'computer_look') : []
  const apps = await Promise.allSettled(run.connectors.map((c) => connectorTools(c, signal)))
  apps.forEach((a, i) => {
    if (a.status === 'fulfilled') remote.push(...a.value)
    else send({ type: 'log', runId, line: `Couldn't load ${run.connectors[i].name}'s tools: ${String((a.reason as Error)?.message ?? a.reason)}` })
  })
  const byName = new Map(remote.map((t) => [t.spec.function.name, t]))
  // DeepSeek takes up to 128 tools: Worky's own first, then the apps.
  const tools: ToolSpec[] = [...NATIVE_TOOLS, ...remote.map((t) => t.spec)].slice(0, 128)

  const messages: LoopMessage[] = [{ role: 'system', content: run.system }, ...run.messages]
  let userRequest = [...run.messages].reverse().find((m) => m.role === 'user')?.content ?? ''
  // The person's request: nothing at or before it is ever folded.
  let requestIndex = messages.length - 1
  const state = newTaskState(run.goal || userRequest.slice(-2000), run.seed)
  const native: NativeContext = { cwd: run.cwd, autonomy: run.autonomy, approvals: run.approvals, signal, approve: run.approve, readFiles: new Set(), reviewEdits: run.reviewEdits }
  const evidence: string[] = []
  const seen = new Map<string, number>()
  // With tools, DeepSeek wants every earlier turn's reasoning sent back while thinking is on.
  let thinking: Thinking = run.thinking
  let model = run.model
  let maxSteps = run.maxSteps
  // Steps added past the limit while the task was clearly progressing.
  let extraSteps = 0
  let extensions = 0
  // DeepSeek refused thinking once in this run: stay off whatever the effort says.
  let thinkingRefused = false
  let steps = 0
  let checks = 0
  let continuations = 0
  let verifies = 0
  let openNudges = 0
  let emptyNudges = 0
  let wroteText = false
  // Whether each recent step failed, and steps refused as repeats: is the task getting anywhere?
  const outcomes: boolean[] = []
  // Pictures from the last step's tools, shown with the next model call only.
  let frames: Frame[] = []
  // Code files changed since a command last ran: the answer is checked before it's final.
  const track: Track = { unverified: new Set() }
  // Live: the last step's action on the screen failed, so the next call thinks first.
  let stumbled = false
  // Live: a request with several parts gets a short think before its first step.
  let planFirst = Boolean(run.brisk) && wantsPlan(userRequest)
  const end = (o: EngineOutcome): EngineOutcome => {
    stripState(messages)
    run.onState?.(state)
    return o
  }
  /**
   * Live: the request is answered. Keep the answer in the conversation and wait for the next
   * request; it starts with a fresh budget and plan, and the session's history stays in view.
   */
  const nextRequest = async (answer: string, reasoning: string): Promise<boolean> => {
    if (!run.next || signal.aborted) return false
    stripState(messages)
    messages.push(withReasoning({ role: 'assistant', content: answer.trim() || 'Done.' }, reasoning, thinking))
    run.onState?.(state)
    const asked = await run.next()
    if (!asked || signal.aborted) return false
    messages.push({ role: 'user', content: asked })
    requestIndex = messages.length - 1
    userRequest = asked
    planFirst = Boolean(run.brisk) && wantsPlan(asked)
    state.goal = asked.slice(0, 2000)
    state.todos = []
    steps = 0
    state.steps = 0
    extraSteps = extensions = checks = continuations = verifies = openNudges = emptyNudges = 0
    wroteText = false
    stumbled = false
    outcomes.length = 0
    evidence.length = 0
    seen.clear()
    track.unverified.clear()
    return true
  }

  for (;;) {
    if (signal.aborted) return end('error')
    // The effort may have changed since the last step: take the new model and thinking now.
    if (run.live) {
      const now = run.live()
      model = now.model
      if (now.maxSteps) maxSteps = now.maxSteps
      let want: Thinking = thinkingRefused ? 'off' : now.thinking
      if (run.brisk && (stumbled || (planFirst && steps === 0)) && want === 'off' && !thinkingRefused) want = 'low'
      if (want !== thinking) {
        switchThinking(messages, want)
        thinking = want
      }
    }
    // The person spoke up while Worky worked: their words go in before the next step.
    const said = run.inbox?.() ?? []
    if (said.length) {
      stripState(messages)
      messages.push({ role: 'user', content: steerPrompt(said) })
      wroteText = false
    }
    // Keep the conversation focused: fold older steps into the task state, never just drop them.
    stripState(messages)
    if (shouldFold(messages, run.budget?.foldAt ?? FOLD_AT)) {
      const range = foldRange(messages, requestIndex)
      if (range) {
        const summary = await summarise(state, messages.slice(range[0], range[1]), signal).catch((e) => {
          send({ type: 'log', runId, line: `Couldn't summarise the older steps: ${(e as Error).message}` })
          return ''
        })
        if (signal.aborted) return end('error')
        const n = fold(messages, range, summary, state)
        send({ type: 'log', runId, line: `Folded ${n} older messages into the task state (goal, plan, notes and a summary stay in view).` })
      }
    }
    const trimmed = compact(messages, run.budget?.hardLimit ?? HARD_LIMIT)
    if (trimmed) send({ type: 'log', runId, line: `Trimmed ${trimmed} older messages to stay within the context window.` })
    attachState(messages, state, requestIndex)

    // ── one model turn, with retries for dropped connections, overloads and rate limits ──
    // Each tool call runs as soon as the model has written it, while the rest of the reply streams.
    let result: Awaited<ReturnType<typeof streamChat>> | undefined
    let pipe!: CallPipeline
    // Pictures the tools return from now on go with the next call; these go with this one.
    const shown = frames
    frames = []
    for (let attempt = 0; ; attempt++) {
      let streamed = false
      let partText = ''
      let partReasoning = ''
      pipe = new CallPipeline({
        parallel: isParallelSafe,
        run: (c) => runTool(run, c, byName, native, seen, evidence, track, state, outcomes, frames),
        failedAction: (c) => ACTS_ON_SCREEN.test(c.function.name) && outcomes.at(-1) === true,
        skip: (c) => {
          send({ type: 'tool', runId, toolId: c.id, name: prettyToolName(c.function.name), title: 'Skipped', status: 'error', output: 'Skipped: an earlier action in this step failed.' })
          return 'Not run: an earlier action in this step failed, so the screen may not be what you expected. Look again and decide the next step from what is there.'
        },
        stopped: () => signal.aborted
      })
      try {
        result = await streamChat(
          { model, messages: picturesRefused ? messages : withFrames(messages, shown, model), tools, thinking, temperature: 0.2 },
          {
            text: (d) => {
              streamed = true
              partText += d
              if (!wroteText && steps > 0) send({ type: 'text', runId, delta: '\n\n' })
              wroteText = true
              send({ type: 'text', runId, delta: d })
            },
            reasoning: (d) => {
              streamed = true
              partReasoning += d
              send({ type: 'thinking', runId, delta: d })
            },
            call: (c) => pipe.push(c)
          },
          signal
        )
        break
      } catch (err) {
        if (signal.aborted) {
          await pipe.settle()
          return end('error')
        }
        // The reply broke off after Worky had started acting on it: asking again could repeat
        // those actions, so what ran stands as this step and the loop carries on from there.
        if (pipe.calls.length) {
          send({ type: 'log', runId, line: `The connection dropped after ${pipe.calls.length === 1 ? 'an action' : `${pipe.calls.length} actions`} had started; keeping what ran and carrying on.` })
          result = { content: partText, reasoning: partReasoning, toolCalls: [...pipe.calls], finish: 'tool_calls' }
          break
        }
        // A reply cut off mid-stream is dropped and asked for again: the task carries on.
        if (streamed) {
          send({ type: 'retract', runId })
          wroteText = false
        }
        if (err instanceof DeepSeekError) {
          // If DeepSeek won't take the reasoning as sent, finish the run with thinking off
          // (which needs no reasoning back) rather than failing it.
          if (err.kind === 'bad_request' && thinking !== 'off' && /reasoning|thinking/i.test(err.message)) {
            thinking = 'off'
            thinkingRefused = true
            switchThinking(messages, 'off')
            send({ type: 'log', runId, line: 'DeepSeek rejected the thinking request; continuing with thinking off.' })
            continue
          }
          // A picture DeepSeek won't take never fails the task: the screen's text is enough to go on.
          if (err.kind === 'bad_request' && shown.length && !picturesRefused && SEES_IMAGES.has(model)) {
            picturesRefused = true
            send({ type: 'log', runId, line: 'DeepSeek did not accept the picture of the screen; carrying on from the screen as text.' })
            continue
          }
          const transient = err.kind === 'network' || err.kind === 'server' || err.kind === 'rate'
          if (transient && attempt < RETRY_WAITS.length) {
            const wait = RETRY_WAITS[attempt]
            send({ type: 'log', runId, line: `${err.message} Retrying in ${wait / 1000}s (try ${attempt + 2} of ${RETRY_WAITS.length + 1}); the task carries on from where it is.` })
            await sleep(wait, signal)
            continue
          }
          send({ type: 'error', runId, message: err.message, code: err.kind })
          if (err.kind === 'balance' || err.kind === 'rate') return end('limit')
          return end(err.kind === 'auth' ? 'auth' : 'error')
        }
        if (attempt < 3) {
          await sleep(RETRY_WAITS[attempt], signal)
          continue
        }
        send({ type: 'error', runId, message: `The connection to DeepSeek dropped: ${(err as Error).message}`, code: 'network' })
        return end('error')
      }
    }
    if (!result) return end('error')
    // Every call is in the pipeline (streamChat hands each one over; this catches any it didn't).
    for (const c of result.toolCalls) pipe.push(c)
    if (result.usage) {
      send({ type: 'usage', runId, inputTokens: result.usage.prompt_tokens, outputTokens: result.usage.completion_tokens, cachedTokens: result.usage.prompt_cache_hit_tokens })
    }
    stripState(messages)

    // ── the model wants to finish: only when the task is really done ──
    if (!result.toolCalls.length) {
      const reply = result
      if (reply.finish === 'length' && continuations < 2) {
        continuations++
        messages.push(withReasoning({ role: 'assistant', content: reply.content }, reply.reasoning, thinking))
        messages.push({ role: 'user', content: 'Your reply was cut off by the output limit. Continue exactly where it stopped, without repeating anything.' })
        continue
      }
      const answer = reply.content
      /** Set this answer aside and send the agent back to work with a note. */
      const backToWork = (prompt: string, line?: string) => {
        send({ type: 'retract', runId })
        if (line) send({ type: 'log', runId, line })
        messages.push(withReasoning({ role: 'assistant', content: answer }, reply.reasoning, thinking))
        messages.push({ role: 'user', content: prompt })
        wroteText = false
      }
      // The person said something while this answer was being written: take it in first.
      const late = run.inbox?.() ?? []
      if (late.length) {
        backToWork(steerPrompt(late), 'You added something while Worky worked; taking it in…')
        continue
      }
      // Stopping with nothing to say isn't an ending.
      if (!answer.trim() && emptyNudges < 2) {
        emptyNudges++
        backToWork('You stopped without a reply. Carry on with the task from where it stands; when it is done and checked, write the final answer.', 'Stopped without an answer; carrying on…')
        continue
      }
      // Its own plan still has open items.
      const open = unfinished(state)
      if (open.length && openNudges < 2) {
        openNudges++
        backToWork(openItemsPrompt(open), `The plan still has ${open.length} open item${open.length === 1 ? '' : 's'}; carrying on…`)
        continue
      }
      // Code changed and nothing ran since.
      if (track.unverified.size && verifies < 1 && run.autonomy !== 'readonly') {
        verifies++
        backToWork(verifyPrompt([...track.unverified].slice(0, 6), track.unverified.size), 'Checking the changes before finishing…')
        continue
      }
      // Is every part of the request done, and does the answer match what the tools found?
      // (Worth a call for real work: a few steps, a plan, or an answer the fact check covers.)
      const worth = run.brisk ? steps >= 6 : (run.factCheck && worthChecking(answer, evidence.length)) || steps >= 3 || state.todos.length > 0
      if (steps > 0 && worth && checks < 2 && !signal.aborted) {
        checks++
        send({ type: 'log', runId, line: 'Checking the work against your request and the evidence…' })
        const verdict = await finalCheck(userRequest, state, evidence, answer, signal).catch((e) => {
          send({ type: 'log', runId, line: `The final check didn't run: ${(e as Error).message}` })
          return null
        })
        if (signal.aborted) return end('error')
        if (verdict && !verdict.done && verdict.missing.length) {
          send({ type: 'notice', runId, level: 'info', message: `Worky checked its work against your request and is carrying on: ${verdict.missing.length === 1 ? 'one part isn’t' : `${verdict.missing.length} parts aren’t`} done yet.` })
          backToWork(missingPrompt(verdict.missing))
          continue
        }
        if (verdict && run.factCheck && !verdict.ok && verdict.problems.length && worthChecking(answer, evidence.length)) {
          send({ type: 'notice', runId, level: 'info', message: `Worky double-checked its answer against what it actually found and is correcting ${verdict.problems.length === 1 ? 'a detail' : `${verdict.problems.length} details`}.` })
          backToWork(
            `A check of your answer against the tool results found these problems:\n${verdict.problems.map((p) => `- ${p}`).join('\n')}\n\nVerify with tools where needed and fix anything actually wrong. Then write the complete final answer again; the user will see only this new version. Claim only what the tool results support, and say plainly what you could not do or confirm.`
          )
          continue
        }
      }
      if (reply.finish === 'length') send({ type: 'notice', runId, level: 'warn', message: 'The reply reached the output limit, so it may be cut short. Say “continue” to get the rest.' })
      if (await nextRequest(answer, reply.reasoning)) continue
      return end('ok')
    }

    // ── tool calls: already running (they started as the reply streamed); wait for them all ──
    const calls = pipe.calls
    messages.push(withReasoning({ role: 'assistant', content: result.content || null, tool_calls: calls }, result.reasoning, thinking))
    wroteText = false
    const outputs = await pipe.settle()
    if (signal.aborted) return end('error')
    calls.forEach((c, k) => messages.push({ role: 'tool', tool_call_id: c.id, content: outputs[k] }))
    stumbled = calls.some((c, k) => ACTS_ON_SCREEN.test(c.function.name) && outputs[k].includes('[This step failed'))
    steps++
    state.steps = steps

    if (steps >= maxSteps + extraSteps) {
      // Still getting somewhere (most recent steps worked): give it more room, twice at most.
      const window = outcomes.slice(-12)
      const failed = window.filter(Boolean).length
      if (extensions < 2 && window.length >= 6 && failed <= window.length / 3) {
        extensions++
        const more = Math.max(10, Math.round(maxSteps / 2))
        extraSteps += more
        send({ type: 'log', runId, line: `Reached the step limit while still making progress; allowing ${more} more steps.` })
        continue
      }
      send({ type: 'notice', runId, level: 'warn', message: `Worky stopped after ${steps} steps (the limit in Settings → Agent). Say “continue” to pick up where it stopped.` })
      attachState(messages, state, requestIndex)
      messages.push({ role: 'user', content: 'You have reached the step limit. Stop using tools now. Summarize what you did, what you verified, and exactly what is left.' })
      let summary = ''
      try {
        const r = await streamChat({ model, messages, tools, tool_choice: 'none', thinking }, { text: (d) => send({ type: 'text', runId, delta: d }), reasoning: () => {} }, signal)
        summary = r.content
      } catch {
        /* the summary is a courtesy */
      }
      messages.pop()
      if (await nextRequest(summary || 'I stopped at the step limit for that request.', '')) continue
      return end('ok')
    }
  }
}

/** The conversation for one call, with the last step's screen pictures when the model can see them. */
function withFrames(messages: LoopMessage[], frames: Frame[], model: string): LoopMessage[] | any[] {
  if (!frames.length || !SEES_IMAGES.has(model)) return messages
  const shown = frames.slice(-2)
  return [
    ...messages,
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: shown.some((f) => f.detail === 'original')
            ? 'The screen as your last step left it. Positions you give are in the last picture\'s own pixels (its size is in the step\'s result).'
            : 'The screen as your last step left it (low detail): this window shows little through accessibility, so here is a picture.'
        },
        ...shown.map((f) => ({ type: 'image_url', image_url: { url: f.url, detail: f.detail } }))
      ]
    }
  ]
}

/** Remove the task state from wherever it was attached last time. */
function stripState(messages: LoopMessage[]) {
  for (let i = messages.length - 1; i >= Math.max(0, messages.length - 4); i--) {
    const m = messages[i]
    if ((m.role === 'tool' || m.role === 'user') && m.content.includes(STATE_OPEN)) {
      const at = m.content.lastIndexOf(STATE_OPEN)
      m.content = m.content.slice(0, at)
    }
  }
}

/**
 * Show the task state with the newest message (a tool result, or the request on a continued task):
 * it stays inside the current turn, and only the last message changes between steps, so DeepSeek's
 * prompt cache still covers everything before it.
 */
function attachState(messages: LoopMessage[], state: TaskState, requestIndex: number) {
  const fresh = state.steps === 0 && !state.todos.length && !state.notes.length && !state.summary
  if (fresh) return
  const last = messages[messages.length - 1]
  if (messages.length - 1 < requestIndex || (last.role !== 'tool' && last.role !== 'user')) return
  last.content += `${STATE_OPEN}${renderState(state)}${STATE_CLOSE}`
}

async function summarise(state: TaskState, folded: LoopMessage[], signal: AbortSignal): Promise<string> {
  const { text } = await complete(
    {
      model: CHECK_MODEL,
      max_tokens: 1500,
      messages: [
        { role: 'system', content: SUMMARY_SYSTEM },
        { role: 'user', content: `The task: ${state.goal}\n\n${state.summary ? `Already summarised from before:\n${state.summary}\n\n` : ''}The part to compress:\n${transcriptOf(folded)}` }
      ]
    },
    signal
  )
  return text.trim().slice(0, 4000)
}

/**
 * Make the conversation fit a new thinking setting. With thinking on, DeepSeek wants each earlier
 * assistant turn's reasoning sent back, so turns made with thinking off get an empty one; with
 * thinking off, reasoning isn't sent at all.
 */
export function switchThinking(messages: LoopMessage[], to: Thinking) {
  for (const m of messages) {
    if (m.role !== 'assistant') continue
    if (to === 'off') delete m.reasoning_content
    else if (typeof m.reasoning_content !== 'string') m.reasoning_content = ''
  }
}

/** An assistant turn as it goes back to DeepSeek: with its reasoning while thinking is on. */
function withReasoning<T extends LoopMessage & { role: 'assistant' }>(m: T, reasoning: string, thinking: Thinking): T {
  if (thinking !== 'off') m.reasoning_content = reasoning ?? ''
  return m
}

interface Track {
  unverified: Set<string>
}

/** Source files: a change to one of these is worth running something before calling it done. */
const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|py|rs|go|java|kt|kts|rb|php|cs|cpp|cc|c|h|hpp|swift|dart|vue|svelte|scala|lua|sh|ps1|sql)$/i

/** Notes which code files changed, and clears them once a command runs (a test, a build, the script). */
export function noteProgress(track: Track, name: string, args: Record<string, unknown>, error: boolean) {
  if (name === 'Bash') {
    track.unverified.clear()
    return
  }
  if (error || (name !== 'Edit' && name !== 'Write')) return
  const file = String(args.file_path ?? '')
  if (CODE_FILE.test(file)) track.unverified.add(file.split(/[\\/]/).slice(-2).join('/'))
}

export function verifyPrompt(files: string[], total: number): string {
  const list = files.join(', ') + (total > files.length ? ` and ${total - files.length} more` : '')
  return `Before you finish: you changed code (${list}) and haven't run anything since. If the project has tests, a type check, a build, or a quick way to run this code, run the relevant one now: keep it fast and targeted. Fix anything that fails and run it again. Then write your final answer in full, saying what you ran and what it showed. If there is genuinely nothing you can run, write the same final answer again and say the change wasn't run. The user sees only the answer you write now.`
}

/** One check at the end: is every part of the request done, and does the answer match the evidence? */
async function finalCheck(request: string, state: TaskState, evidence: string[], answer: string, signal: AbortSignal) {
  // Keep the newest evidence when there is a lot of it: the answer is about where the work ended.
  let log = evidence.join('\n')
  if (log.length > 40_000) log = `… (earlier steps omitted)\n${log.slice(-40_000)}`
  const plan = state.todos.length ? `\n\nThe agent's plan:\n${state.todos.map((t) => `- [${t.status}] ${t.content}`).join('\n')}` : ''
  const notes = state.notes.length ? `\n\nThe agent's notes:\n${state.notes.map((n) => `- ${n}`).join('\n')}` : ''
  const { text } = await complete(
    {
      model: CHECK_MODEL,
      json: true,
      max_tokens: 800,
      messages: [
        { role: 'system', content: CHECK_SYSTEM },
        { role: 'user', content: `User request:\n${request.slice(0, 6000)}${plan}${notes}\n\nEvidence (tool calls in order, outputs abbreviated):\n${log}\n\nAgent's final answer:\n${answer.slice(0, 12_000)}` }
      ]
    },
    signal
  )
  return { ...parseVerdict(text), ...parseCompletion(text) }
}

const LOOK = /^(Read|LS|Glob|Grep|WebSearch|WebFetch|computer_observe|computer_read|computer_find|browser_snapshot|browser_read)$/
/** Actions on the desktop or a page: what comes after one that failed can't be trusted blind. */
const ACTS_ON_SCREEN = /^(computer_(click|set_value|type|key|scroll|open|focus)|browser_(click|type|fill_form|select_option|press|navigate|hover))$/

/** What the person said mid-task, as the agent reads it. */
export function steerPrompt(said: string[]): string {
  const words = said.map((s) => s.trim()).filter(Boolean)
  return `The user added this while you were working${words.length > 1 ? ' (in order)' : ''}:\n${words.map((w) => `“${w}”`).join('\n')}\n\nTake it into account from the next step: it may correct what you are doing, add to the task or change the plan. If it changes the plan, update your to-do list. Don't start over unless they ask.`
}
const LOOK_SIG = /^(Read|LS|Glob|Grep|computer_observe|computer_read|computer_find|browser_snapshot|browser_read)\b/

async function runTool(
  run: EngineRun,
  call: ToolCallOut,
  remote: Map<string, RemoteTool>,
  native: NativeContext,
  seen: Map<string, number>,
  evidence: string[],
  track?: Track,
  state?: TaskState,
  outcomes?: boolean[],
  frames?: Frame[]
): Promise<string> {
  const { send, runId } = run
  const name = call.function.name
  const tool = remote.get(name)
  const display = tool ? tool.display : name
  const pretty = prettyToolName(display)
  const args = parseArgs(call.function.arguments)
  if (!args) {
    outcomes?.push(true)
    send({ type: 'tool', runId, toolId: call.id, name: pretty, status: 'error', output: 'The arguments were not valid JSON.' })
    return `Your arguments for ${name} were not valid JSON, so nothing ran. Send them again as one JSON object: ${call.function.arguments.slice(0, 200)}`
  }
  send({ type: 'tool', runId, toolId: call.id, name: pretty, title: toolTitle(display, args), input: clip(JSON.stringify(args, null, 2), 4000), status: 'running', connector: tool?.connector })

  let out: ToolOutput
  const sig = callSignature(name, args)
  const repeats = seen.get(sig) ?? 0
  const looksOnly = LOOK.test(name)
  if (repeats >= 2 && !/^(computer_wait|browser_wait_for|TodoWrite)$/.test(name)) {
    out = {
      text: `You already made this exact ${name} call ${repeats} times in this task${looksOnly ? ' and the result will not change' : ''}. Do not repeat it: use what you learned, try a different approach, or tell the user what is blocking you.`,
      error: true
    }
  } else {
    // Anything that changes things (an edit, a click, a command) can change what a look returns,
    // so looks only count as repeats while nothing happened in between.
    if (!looksOnly) for (const k of [...seen.keys()]) if (LOOK_SIG.test(k)) seen.delete(k)
    seen.set(sig, repeats + 1)
    try {
      if (tool) {
        // Apps that change things ask first in Balanced mode.
        if (tool.connector && !tool.readOnly && run.autonomy !== 'full' && run.approvals) {
          if (run.autonomy === 'readonly') out = { text: 'This chat is in Read only mode, so apps can only be read.', error: true }
          else {
            const answer = await run.approve(display, args)
            out = answer.behavior === 'deny' ? { text: answer.message, error: true } : await tool.call(args)
          }
        } else out = await tool.call(args)
      } else if (NATIVE_NAMES.has(name)) out = await runNative(native, name, args)
      else out = { text: `There is no tool called ${name}. Use one of the tools you were given.`, error: true }
    } catch (err) {
      out = { text: `${name} failed: ${(err as Error).message}`, error: true }
    }
  }
  evidence.push(evidenceLine(name, args, out.text, Boolean(out.error)))
  if (track) noteProgress(track, name, args, Boolean(out.error))
  if (state) noteStep(state, name, args, out.text, Boolean(out.error))
  outcomes?.push(Boolean(out.error))
  if (out.images?.length) {
    if (frames && SEES_IMAGES.has(run.live?.().model ?? run.model)) frames.push(...out.images)
    else out = { ...out, text: `${out.text}\n[A picture was returned that this model can't see; rely on the text above.]` }
  }
  const named = out.error ? undefined : doneTitle(display, args, out.text)
  send({ type: 'tool', runId, toolId: call.id, name: pretty, connector: tool?.connector, output: clip(out.text, 8000), status: out.error ? 'error' : 'done', ...(named ? { title: named } : {}) })
  return out.error ? `${out.text}\n[This step failed. Read the message above and adjust; do not claim it worked.]` : out.text
}
