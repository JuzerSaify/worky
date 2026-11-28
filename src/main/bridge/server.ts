import { createServer, type IncomingMessage, type Server } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { BROWSER_TOOLS, type BrowserController } from '../browser/controller'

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
    private labelForRun: (runId: string) => string
  ) {}

  async start(): Promise<void> {
    this.server = createServer(async (req, res) => {
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(body))
      }
      if (!this.authorized(req)) return json(401, { error: 'unauthorized' })
      try {
        if (req.method === 'GET' && req.url === '/tools') return json(200, { tools: BROWSER_TOOLS })
        if (req.method === 'POST' && req.url === '/call') {
          const body = JSON.parse(await readBody(req))
          const runId = String(req.headers['x-worky-run'] ?? '')
          const result = await this.browser.call(String(body.name), body.arguments ?? {}, this.labelForRun(runId))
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
