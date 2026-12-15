import type { AgentEvent, Autonomy } from '@shared/types'
import { callSignature, compact, evidenceLine, isParallelSafe, parseArgs, parseProposedPlan, parseVerdict, worthChecking, type LoopMessage, type ProposedPlan } from '@shared/agent'
import { DeepSeekError, complete, streamChat, type ToolCallOut, type ToolSpec } from '../deepseek/api'
import { readRpc } from '../connectors/mcp'
import { INIT_REQUEST } from '../connectors/oauth'
import type { RunConnector } from '../connectors'
import type { ToolDef, ToolResult } from '../browser/controller'
import type { PromptResult } from './approvals'
import { NATIVE_NAMES, NATIVE_TOOLS, clip, runNative, type NativeContext, type ToolOutput } from './native'
import { prettyToolName, toolTitle } from './naming'
import type { Thinking } from '@shared/models'

/**
 * Worky's agent: one loop, run inside the app against DeepSeek. Each turn streams the model's
 * thinking and text, runs the tools it asked for (read-only ones in parallel), and feeds the
 * results back until it answers without tools. Around the loop sit the guards that keep it
 * honest and on track:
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
  toolkit: Toolkit | null
  connectors: RunConnector[]
  maxSteps: number
  /** Check the final answer against the evidence before finishing. */
  factCheck: boolean
  signal: AbortSignal
  send: (e: AgentEvent) => void
  approve: (tool: string, input: Record<string, unknown>) => Promise<PromptResult>
  /** Plan then run: propose the steps and wait for the person's yes before acting. */
  planFirst?: boolean
  /** Review before apply: each file change waits for Apply. */
  reviewEdits?: boolean
  confirmPlan?: (plan: ProposedPlan) => Promise<'allowed' | 'denied' | 'expired'>
}

/** DeepSeek's window is 128K tokens; leave room for the reply and the tools' schemas. */
const CONTEXT_BUDGET = 96_000
const CHECK_MODEL = 'deepseek-flash'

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
  const text = parts
    .map((c: any) => (c?.type === 'text' ? c.text : c?.type === 'image' ? '[An image was returned; you cannot see images, so rely on the text above.]' : c?.type === 'resource' ? (c.resource?.text ?? '[resource]') : ''))
    .filter(Boolean)
    .join('\n')
  return { text: clip(text || JSON.stringify(result ?? {}).slice(0, 4000)), error: Boolean(result?.isError) }
}

function toolkitTools(kit: Toolkit): RemoteTool[] {
  return kit.tools.map((t) => ({
    spec: { type: 'function', function: { name: fnName(t.name), description: t.description, parameters: t.inputSchema ?? { type: 'object', properties: {} } } },
    display: t.name,
    readOnly: true, // Worky's own tools carry their own guardrails (browser and computer confirmations).
    call: async (args) => resultText(await kit.call(t.name, args))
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
Answer only JSON: {"ok": true} when there is nothing to fix, otherwise {"ok": false, "problems": ["<one specific problem per item, quoting the claim>"]}.`

/** Runs the agent loop. Resolves how it ended; errors are sent as 'error' events. */
export async function runEngine(run: EngineRun): Promise<EngineOutcome> {
  const { send, runId, signal } = run

  // ── tools ──
  const remote: RemoteTool[] = run.toolkit ? toolkitTools(run.toolkit) : []
  const apps = await Promise.allSettled(run.connectors.map((c) => connectorTools(c, signal)))
  apps.forEach((a, i) => {
    if (a.status === 'fulfilled') remote.push(...a.value)
    else send({ type: 'log', runId, line: `Couldn't load ${run.connectors[i].name}'s tools: ${String((a.reason as Error)?.message ?? a.reason)}` })
  })
  const byName = new Map(remote.map((t) => [t.spec.function.name, t]))
  // DeepSeek takes up to 128 tools: Worky's own first, then the apps.
  const tools: ToolSpec[] = [...NATIVE_TOOLS, ...remote.map((t) => t.spec)].slice(0, 128)

  const messages: LoopMessage[] = [{ role: 'system', content: run.system }, ...run.messages]
  const userRequest = [...run.messages].reverse().find((m) => m.role === 'user')?.content ?? ''
  const native: NativeContext = { cwd: run.cwd, autonomy: run.autonomy, approvals: run.approvals, signal, approve: run.approve, readFiles: new Set(), reviewEdits: run.reviewEdits }
  const evidence: string[] = []
  const seen = new Map<string, number>()
  // With tools, DeepSeek wants every earlier turn's reasoning sent back while thinking is on.
  let thinking: Thinking = run.thinking
  let model = run.model
  let maxSteps = run.maxSteps
  // DeepSeek refused thinking once in this run: stay off whatever the effort says.
  let thinkingRefused = false
  let steps = 0
  let checks = 0
  let continuations = 0
  let verifies = 0
  let wroteText = false
  // Code files changed since a command last ran: the answer is checked before it's final.
  const track: Track = { unverified: new Set() }

  // ── plan then run: the steps first, and nothing happens until the person says yes ──
  if (run.planFirst && run.confirmPlan && !signal.aborted) {
    const proposed = await proposePlan(run, userRequest, tools).catch((e) => {
      send({ type: 'log', runId, line: `Couldn't draft a plan first: ${(e as Error).message}` })
      return null
    })
    if (proposed && !signal.aborted) {
      const todos = proposed.plan.steps.map((content) => ({ content, status: 'pending' }))
      const toolId = `plan-${Date.now().toString(36)}`
      send({ type: 'tool', runId, toolId, name: prettyToolName('TodoWrite'), title: 'Plan', input: JSON.stringify({ todos }, null, 2), status: 'running' })
      send({ type: 'tool', runId, toolId, name: prettyToolName('TodoWrite'), output: proposed.plan.steps.map((s) => `☐ ${s}`).join('\n'), status: 'done' })
      if (proposed.usage) send({ type: 'usage', runId, inputTokens: proposed.usage.prompt_tokens, outputTokens: proposed.usage.completion_tokens, cachedTokens: proposed.usage.prompt_cache_hit_tokens })
      const answer = await run.confirmPlan(proposed.plan)
      if (signal.aborted) return 'error'
      if (answer !== 'allowed') {
        send({
          type: 'text',
          runId,
          delta: answer === 'denied' ? 'Okay, I haven’t started. Tell me what to change in the plan, or say “go ahead” when it looks right.' : 'I haven’t started, since the plan wasn’t approved. Say “go ahead” when you’re ready.'
        })
        return 'ok'
      }
      const last = messages[messages.length - 1]
      if (last?.role === 'user')
        last.content += `\n\nYou proposed this plan and the user approved it. Follow it, keep your to-do list (TodoWrite) in step with it, and tell the user if you have to depart from it:\n${proposed.plan.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
    }
  }

  for (;;) {
    if (signal.aborted) return 'error'
    // The effort may have changed since the last step: take the new model and thinking now.
    if (run.live) {
      const now = run.live()
      model = now.model
      if (now.maxSteps) maxSteps = now.maxSteps
      const want = thinkingRefused ? 'off' : now.thinking
      if (want !== thinking) {
        switchThinking(messages, want)
        thinking = want
      }
    }
    const trimmed = compact(messages, CONTEXT_BUDGET)
    if (trimmed) send({ type: 'log', runId, line: `Trimmed ${trimmed} older messages to stay within the context window.` })

    // ── one model turn, with retries for dropped connections and rate limits ──
    let result: Awaited<ReturnType<typeof streamChat>> | undefined
    for (let attempt = 0; ; attempt++) {
      let streamed = false
      try {
        result = await streamChat(
          { model, messages, tools, thinking, temperature: 0.2 },
          {
            text: (d) => {
              streamed = true
              if (!wroteText && steps > 0) send({ type: 'text', runId, delta: '\n\n' })
              wroteText = true
              send({ type: 'text', runId, delta: d })
            },
            reasoning: (d) => {
              streamed = true
              send({ type: 'thinking', runId, delta: d })
            }
          },
          signal
        )
        break
      } catch (err) {
        if (signal.aborted) return 'error'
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
          const transient = err.kind === 'network' || err.kind === 'server' || err.kind === 'rate'
          if (transient && attempt < 3 && !streamed) {
            const wait = [2_000, 6_000, 15_000][attempt]
            send({ type: 'log', runId, line: `${err.message} Retrying in ${wait / 1000}s.` })
            await sleep(wait, signal)
            continue
          }
          send({ type: 'error', runId, message: err.message, code: err.kind })
          if (err.kind === 'balance' || err.kind === 'rate') return 'limit'
          return err.kind === 'auth' ? 'auth' : 'error'
        }
        if (!streamed && attempt < 2) {
          await sleep(2_000, signal)
          continue
        }
        send({ type: 'error', runId, message: `The connection to DeepSeek dropped: ${(err as Error).message}`, code: 'network' })
        return 'error'
      }
    }
    if (!result) return 'error'
    if (result.usage) {
      send({ type: 'usage', runId, inputTokens: result.usage.prompt_tokens, outputTokens: result.usage.completion_tokens, cachedTokens: result.usage.prompt_cache_hit_tokens })
    }

    // ── a final answer ──
    if (!result.toolCalls.length) {
      if (result.finish === 'length' && continuations < 2) {
        continuations++
        messages.push(withReasoning({ role: 'assistant', content: result.content }, result.reasoning, thinking))
        messages.push({ role: 'user', content: 'Your reply was cut off by the output limit. Continue exactly where it stopped, without repeating anything.' })
        continue
      }
      const answer = result.content
      if (track.unverified.size && verifies < 1 && run.autonomy !== 'readonly' && !signal.aborted) {
        verifies++
        const files = [...track.unverified].slice(0, 6)
        send({ type: 'retract', runId })
        send({ type: 'log', runId, line: 'Checking the changes before finishing…' })
        messages.push(withReasoning({ role: 'assistant', content: answer }, result.reasoning, thinking))
        messages.push({ role: 'user', content: verifyPrompt(files, track.unverified.size) })
        wroteText = false
        continue
      }
      if (run.factCheck && checks < 1 && worthChecking(answer, evidence.length) && !signal.aborted) {
        checks++
        send({ type: 'log', runId, line: 'Checking the answer against the evidence…' })
        const verdict = await factCheck(userRequest, evidence, answer, signal).catch((e) => {
          send({ type: 'log', runId, line: `The fact check didn't run: ${(e as Error).message}` })
          return null
        })
        if (verdict && !verdict.ok) {
          send({ type: 'retract', runId })
          send({ type: 'notice', runId, level: 'info', message: `Worky double-checked its answer against what it actually found and is correcting ${verdict.problems.length === 1 ? 'a detail' : `${verdict.problems.length} details`}.` })
          messages.push(withReasoning({ role: 'assistant', content: answer }, result.reasoning, thinking))
          messages.push({
            role: 'user',
            content: `A check of your answer against the tool results found these problems:\n${verdict.problems.map((p) => `- ${p}`).join('\n')}\n\nVerify with tools where needed and fix anything actually wrong. Then write the complete final answer again; the user will see only this new version. Claim only what the tool results support, and say plainly what you could not do or confirm.`
          })
          wroteText = false
          continue
        }
      }
      if (result.finish === 'length') send({ type: 'notice', runId, level: 'warn', message: 'The reply reached the output limit, so it may be cut short. Say “continue” to get the rest.' })
      return 'ok'
    }

    // ── tool calls ──
    messages.push(withReasoning({ role: 'assistant', content: result.content || null, tool_calls: result.toolCalls }, result.reasoning, thinking))
    wroteText = false

    // Read-only calls side by side run together; anything that changes things runs in order.
    const calls = result.toolCalls
    const outputs: string[] = new Array(calls.length)
    let i = 0
    while (i < calls.length) {
      if (signal.aborted) return 'error'
      let j = i + 1
      if (isParallelSafe(calls[i].function.name)) while (j < calls.length && isParallelSafe(calls[j].function.name)) j++
      const batch = calls.slice(i, j)
      const done = await Promise.all(batch.map((c) => runTool(run, c, byName, native, seen, evidence, track)))
      done.forEach((text, k) => (outputs[i + k] = text))
      i = j
    }
    calls.forEach((c, k) => messages.push({ role: 'tool', tool_call_id: c.id, content: outputs[k] }))
    steps++

    if (steps >= maxSteps) {
      send({ type: 'notice', runId, level: 'warn', message: `Worky stopped after ${steps} steps (the limit in Settings → Agent). Say “continue” to let it go on.` })
      messages.push({ role: 'user', content: 'You have reached the step limit. Stop using tools now. Summarize what you did, what you verified, and exactly what is left.' })
      try {
        await streamChat({ model, messages, tools, tool_choice: 'none', thinking }, { text: (d) => send({ type: 'text', runId, delta: d }), reasoning: () => {} }, signal)
      } catch {
        /* the summary is a courtesy */
      }
      return 'ok'
    }
  }
}

const PLAN_SYSTEM = `You plan a task for Worky, a desktop agent, before it starts. The user will see your plan and approve it before anything happens.
Reply only with JSON: {"act": boolean, "summary": string, "steps": [string]}.
- act: false when the request is a question to answer, chit-chat, or a single obvious step; then leave steps empty.
- summary: one plain sentence on the approach.
- steps: 2 to 7 short steps, in order, each starting with a verb and naming what is acted on (the file, folder, app or site). Include a final step that checks the result.
- Write the summary and steps in the language of the request (or the one Worky's notes set for replies).
- Say what will change on the user's computer (files moved, renamed or deleted, messages sent, forms submitted) so they can judge it. Never invent file names or facts you don't have; describe them ("the PDFs in Downloads").`

async function proposePlan(run: EngineRun, request: string, tools: ToolSpec[]): Promise<{ plan: ProposedPlan; usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_cache_hit_tokens?: number } } | null> {
  const toolNames = tools.map((t) => t.function.name).join(', ')
  const { text, usage } = await complete(
    {
      model: CHECK_MODEL,
      json: true,
      max_tokens: 700,
      messages: [
        { role: 'system', content: PLAN_SYSTEM },
        { role: 'user', content: `What Worky knows about the user's setup:\n${run.system.slice(0, 5000)}\n\nTools Worky can use: ${toolNames.slice(0, 2500)}\n\nThe request:\n${request.slice(-6000)}` }
      ]
    },
    run.signal
  )
  const plan = parseProposedPlan(text)
  return plan ? { plan, usage } : null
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

async function factCheck(request: string, evidence: string[], answer: string, signal: AbortSignal) {
  // Keep the newest evidence when there is a lot of it: the answer is about where the work ended.
  let log = evidence.join('\n')
  if (log.length > 40_000) log = `… (earlier steps omitted)\n${log.slice(-40_000)}`
  const { text } = await complete(
    {
      model: CHECK_MODEL,
      json: true,
      max_tokens: 700,
      messages: [
        { role: 'system', content: CHECK_SYSTEM },
        { role: 'user', content: `User request:\n${request.slice(0, 6000)}\n\nEvidence (tool calls in order, outputs abbreviated):\n${log}\n\nAgent's final answer:\n${answer.slice(0, 12_000)}` }
      ]
    },
    signal
  )
  return parseVerdict(text)
}

const LOOK = /^(Read|LS|Glob|Grep|WebSearch|WebFetch|computer_observe|computer_read|computer_find|browser_snapshot|browser_read)$/
const LOOK_SIG = /^(Read|LS|Glob|Grep|computer_observe|computer_read|computer_find|browser_snapshot|browser_read)\b/

async function runTool(run: EngineRun, call: ToolCallOut, remote: Map<string, RemoteTool>, native: NativeContext, seen: Map<string, number>, evidence: string[], track?: Track): Promise<string> {
  const { send, runId } = run
  const name = call.function.name
  const tool = remote.get(name)
  const display = tool ? tool.display : name
  const pretty = prettyToolName(display)
  const args = parseArgs(call.function.arguments)
  if (!args) {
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
  send({ type: 'tool', runId, toolId: call.id, name: pretty, connector: tool?.connector, output: clip(out.text, 8000), status: out.error ? 'error' : 'done' })
  return out.error ? `${out.text}\n[This step failed. Read the message above and adjust; do not claim it worked.]` : out.text
}
