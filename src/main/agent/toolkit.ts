import { BROWSER_TOOLS, type BrowserController, type ToolDef, type ToolResult } from '../browser/controller'
import { COMPUTER_TOOLS } from '../computer/tools'
import type { ComputerController } from '../computer/controller'

/** App-level tools the agent always has, whatever the task. */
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
      'Save a lasting fact to Worky\'s memory so future chats start out knowing it. Use it for preferences the user states ("I use pnpm", "keep replies short"), corrections to how you work, and a project\'s conventions or decisions. scope "user" is about the user everywhere; "project" applies only to this project. One short sentence each. Never save task details, temporary context, passwords or keys.',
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
    inputSchema: { type: 'object', properties: { title: { type: 'string' }, message: { type: 'string' } }, required: ['title', 'message'] }
  }
]

/** Browser tools whose answer is only an image: the agent reads pages as text instead. */
const IMAGE_ONLY = new Set(['browser_screenshot'])

export interface ToolkitHooks {
  /** Name shown on the agent cursor. */
  labelForRun(runId: string): string
  browserForRun(runId: string): boolean
  computerForRun(runId: string): boolean
  callWorkyTool(name: string, args: any, runId: string): Promise<ToolResult>
}

/**
 * Worky's app tools, called in-process by the agent: the Worky browser, the computer (screen,
 * mouse and keyboard), artifacts, memory and notifications. Which of them a run gets depends on
 * the task (browser and computer only when it needs them).
 */
export class Toolkit {
  constructor(
    private browser: BrowserController,
    private hooks: ToolkitHooks,
    private computer?: ComputerController
  ) {}

  tools(runId: string): ToolDef[] {
    return [
      ...(this.hooks.browserForRun(runId) ? BROWSER_TOOLS.filter((t) => !IMAGE_ONLY.has(t.name)) : []),
      ...(this.computer && this.hooks.computerForRun(runId) ? COMPUTER_TOOLS : []),
      ...WORKY_TOOLS
    ]
  }

  /** Live: the computer is the session's from the start. Resolves why it can't be, or null. */
  liveStart(runId: string): Promise<string | null> {
    if (!this.computer) return Promise.resolve('Computer use isn’t available in this build.')
    return this.computer.startLive(runId)
  }

  /** Live: the screen as it is now, for the next request ('' when it can't be read). */
  screenNow(runId: string): Promise<string> {
    return this.computer ? this.computer.screenNow(runId) : Promise.resolve('')
  }

  /** Live is waiting for the next request: give the person their keyboard back. */
  livePause(runId: string): void {
    this.computer?.livePause(runId)
  }

  async call(name: string, args: any, runId: string): Promise<ToolResult> {
    try {
      if (name.startsWith('worky_')) return await this.hooks.callWorkyTool(name, args ?? {}, runId)
      if (name.startsWith('computer_')) {
        if (!this.computer || !this.hooks.computerForRun(runId)) {
          return { content: [{ type: 'text', text: 'Computer use is not on for this task. Ask the user to say they want you to use their computer.' }], isError: true }
        }
        return await this.computer.call(name, args ?? {}, runId)
      }
      if (name.startsWith('browser_')) return await this.browser.call(name, args ?? {}, this.hooks.labelForRun(runId), runId)
      return { content: [{ type: 'text', text: `Unknown tool ${name}` }], isError: true }
    } catch (err: any) {
      return { content: [{ type: 'text', text: `${name} failed: ${err?.message ?? err}` }], isError: true }
    }
  }
}
