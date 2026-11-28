import { createServer, type IncomingMessage, type Server } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { BROWSER_TOOLS, type BrowserController, type ToolDef, type ToolResult } from '../browser/controller'

/** App-level tools every MCP-capable agent gets, browser task or not. */
export const WORKY_TOOLS: ToolDef[] = [
  {
    name: 'worky_open_file',
    description:
      "Show a file to the user in Worky's Files panel. Use it to point them at the main deliverable or the key file you changed (a report you wrote, the component you built). Paths may be relative to the workspace.",
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }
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

export interface BridgeHooks {
  /** Provider label shown on the agent cursor. */
  labelForRun(runId: string): string
  /** Whether this run's task needs the browser tools. */
  browserForRun(runId: string): boolean
  /** Handles worky_* tools. */
  callWorkyTool(name: string, args: any, runId: string): Promise<ToolResult>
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
    private hooks: BridgeHooks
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
          return json(200, { tools: this.hooks.browserForRun(runId) ? [...BROWSER_TOOLS, ...WORKY_TOOLS] : WORKY_TOOLS })
        }
        if (req.method === 'POST' && req.url === '/call') {
          const body = JSON.parse(await readBody(req))
          const name = String(body.name)
          const args = body.arguments ?? {}
          const result = name.startsWith('worky_')
            ? await this.hooks.callWorkyTool(name, args, runId)
            : await this.browser.call(name, args, this.hooks.labelForRun(runId))
          return json(200, result)
        }
        json(404, { error: 'not found' })
      } catch (err: any) {
        json(200, { content: [{ type: 'text', text: `Worky bridge error: ${err?.message ?? err}` }], isError: true })
      }
    })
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
