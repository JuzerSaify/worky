import { createServer, type IncomingMessage, type Server } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { annotate, BROWSER_TOOLS, type BrowserController, type ToolDef, type ToolResult } from '../browser/controller'
import { COMPUTER_READ_ONLY, COMPUTER_TOOLS } from '../computer/tools'
import type { ComputerController } from '../computer/controller'

/** App-level tools every MCP-capable agent gets, browser task or not. */
export const WORKY_TOOLS: ToolDef[] = [
  {
    name: 'worky_open_file',
    description:
      "Show a file to the user in Worky's Files panel. Use it to point them at the main deliverable or the key file you changed (a report you wrote, the component you built). Paths may be relative to the workspace.",
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }
  },
  {
    name: 'worky_artifact',
    description:
      "Publish an artifact: a standalone deliverable shown live in the user's Artifacts panel. Types: html (a complete web page), react (one React component, default-exported; you may import react, lucide-react and recharts, and style with Tailwind classes; no other imports), markdown (a document), mermaid (a diagram), svg (an image), csv (a table), code (source, with language). Use it for things the user will view, reuse or iterate on: pages, UI prototypes, dashboards, diagrams, reports, data. Not for short snippets or explanations. Call again with the same id to publish a new version. To show a file you wrote in the workspace, pass path instead of content.",
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Short kebab-case id, e.g. "pricing-page". Reuse it to update the artifact.' },
        title: { type: 'string', description: 'Human title, e.g. "Pricing page"' },
        type: { type: 'string', enum: ['html', 'react', 'markdown', 'mermaid', 'svg', 'csv', 'code'] },
        content: { type: 'string', description: 'The full artifact source (always the whole thing, never a diff)' },
        language: { type: 'string', description: 'For type code: the language, e.g. "python"' },
        path: { type: 'string', description: 'Instead of content: a workspace file to show (relative or absolute)' }
      },
      required: ['title', 'type']
    }
  },
  {
    name: 'worky_remember',
    description:
      "Save a lasting fact to Worky's memory so future chats, with any agent, start out knowing it. Use it for preferences the user states (\"I use pnpm\", \"keep replies short\"), corrections to how you work, and a project's conventions or decisions. scope \"user\" is about the user everywhere; \"project\" applies only to this project. One short sentence each. Never save task details, temporary context, passwords or keys.",
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The fact, as one short sentence' },
        scope: { type: 'string', enum: ['user', 'project'], description: 'user = about the user; project = this project only' }
      },
      required: ['text']
    }
  },
  {
    name: 'worky_notify',
    description: 'Send a desktop notification. Use once when a long task (several minutes) finishes or when you are blocked on the user.',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string' }, message: { type: 'string' } },
      required: ['title', 'message']
    }
  }
]

/** Claude Code's permission prompt tool (`--permission-prompt-tool mcp__worky__worky_approve`). */
export const APPROVE_TOOL: ToolDef = {
  name: 'worky_approve',
  description: 'Internal to Worky: asks the user to approve an action. Worky calls this for you when needed; never call it yourself.',
  inputSchema: {
    type: 'object',
    properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } },
    required: ['tool_name', 'input']
  }
}

export interface BridgeHooks {
  /** Provider label shown on the agent cursor. */
  labelForRun(runId: string): string
  /** Whether this run's task needs the browser tools. */
  browserForRun(runId: string): boolean
  /** Whether this run may use the computer (screen, mouse and keyboard). */
  computerForRun(runId: string): boolean
  /** Handles worky_* tools. */
  callWorkyTool(name: string, args: any, runId: string): Promise<ToolResult>
  /** Whether this run routes permission prompts through Worky. */
  approvalsForRun(runId: string): boolean
  /** Ask the user about one action; resolves with Claude Code's permission-prompt answer. */
  approve(runId: string, tool: string, input: Record<string, unknown>): Promise<unknown>
}

/**
 * Local loopback bridge between the stdio MCP server that agent CLIs spawn
 * (resources/worky-mcp.cjs) and the Worky app. Bound to 127.0.0.1 with a per-launch token.
 */
export class ToolBridge {
  private server: Server | null = null
  readonly token = randomBytes(24).toString('hex')
  url = ''

  constructor(
    private browser: BrowserController,
    private hooks: BridgeHooks,
    private computer?: ComputerController
  ) {}

  async start(): Promise<void> {
    this.server = createServer(async (req, res) => {
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(body))
      }
      if (!this.authorized(req)) return json(401, { error: 'unauthorized' })
      const runId = String(req.headers['x-worky-run'] ?? '')
      try {
        if (req.method === 'GET' && req.url === '/tools') {
          // Annotated, so agents that gate tools (Codex) run the read-only ones without asking.
          const computer = this.computer && this.hooks.computerForRun(runId)
            ? COMPUTER_TOOLS.map((t) => ({ ...t, annotations: COMPUTER_READ_ONLY.has(t.name) ? { readOnlyHint: true } : { readOnlyHint: false, destructiveHint: false, openWorldHint: true } }))
            : []
          const tools = annotate([...(this.hooks.browserForRun(runId) ? BROWSER_TOOLS : []), ...computer, ...WORKY_TOOLS, ...(this.hooks.approvalsForRun(runId) ? [APPROVE_TOOL] : [])])
          return json(200, { tools })
        }
        if (req.method === 'POST' && req.url === '/call') {
          const body = JSON.parse(await readBody(req))
          const name = String(body.name)
          const args = body.arguments ?? {}
          if (name === APPROVE_TOOL.name) {
            const answer = await this.hooks.approve(runId, String(args.tool_name ?? ''), args.input && typeof args.input === 'object' ? args.input : {})
            return json(200, { content: [{ type: 'text', text: JSON.stringify(answer) }] })
          }
          const result = name.startsWith('worky_')
            ? await this.hooks.callWorkyTool(name, args, runId)
            : name.startsWith('computer_')
              ? this.computer && this.hooks.computerForRun(runId)
                ? await this.computer.call(name, args, runId)
                : { content: [{ type: 'text' as const, text: 'Computer use is not on for this task. Ask the user to say they want you to use their computer.' }], isError: true }
              : await this.browser.call(name, args, this.hooks.labelForRun(runId), runId)
          return json(200, result)
        }
        json(404, { error: 'not found' })
      } catch (err: any) {
        json(200, { content: [{ type: 'text', text: `Worky bridge error: ${err?.message ?? err}` }], isError: true })
      }
    })
    // Approval calls stay open until the user answers, so no request timeout on this loopback server.
    this.server.requestTimeout = 0
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', () => resolve()))
    const { port } = this.server.address() as AddressInfo
    this.url = `http://127.0.0.1:${port}`
  }

  private authorized(req: IncomingMessage): boolean {
    const given = Buffer.from(String(req.headers['x-worky-token'] ?? ''))
    const expected = Buffer.from(this.token)
    return given.length === expected.length && timingSafeEqual(given, expected)
  }

  stop() {
    this.server?.close()
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (c) => {
      data += c
      if (data.length > 2_000_000) reject(new Error('body too large'))
    })
    req.on('end', () => resolve(data || '{}'))
    req.on('error', reject)
  })
}
