import type { ToolCallOut } from '../deepseek/api'

export interface PipelineHooks {
  /** Read-only calls that can run side by side. */
  parallel(name: string): boolean
  /** Run one call; resolves the text the model reads back. */
  run(call: ToolCallOut): Promise<string>
  /** After a call that ran on its own: was it an action on the screen or a page that failed? */
  failedAction(call: ToolCallOut): boolean
  /** A call that won't run because an earlier action failed: report it, return what the model reads. */
  skip(call: ToolCallOut): string
  /** The task was stopped: nothing more starts. */
  stopped(): boolean
}

/**
 * Runs a turn's tool calls as they arrive from the stream, so the first action starts while the
 * model is still writing the rest of its reply. The rules are the ones that apply when calls run
 * after the reply: read-only calls next to each other run side by side; anything else waits for
 * everything before it and runs on its own; and once an action on the screen fails, the rest of
 * the turn isn't run blind (the agent looks again and decides).
 */
export class CallPipeline {
  readonly calls: ToolCallOut[] = []
  /** Calls that actually began running (not skipped or stopped). */
  started = 0
  /** When the first call began, for timing (performance.now()). */
  firstAt?: number
  private readonly outputs = new Map<string, string>()
  /** Settles once every call handed in so far has finished. */
  private tail: Promise<void> = Promise.resolve()
  /** The open run of side-by-side calls: they all start once `start` (everything before them) settles. */
  private group: { start: Promise<void>; members: Promise<void>[] } | null = null
  private blind = false

  constructor(private readonly hooks: PipelineHooks) {}

  push(call: ToolCallOut) {
    if (this.calls.some((c) => c.id === call.id)) return
    this.calls.push(call)
    const parallel = this.hooks.parallel(call.function.name)
    if (parallel && this.group) {
      this.group.members.push(this.group.start.then(() => this.exec(call, false)))
      this.tail = Promise.all(this.group.members).then(() => undefined)
      return
    }
    const before = this.tail
    if (parallel) {
      const first = before.then(() => this.exec(call, false))
      this.group = { start: before, members: [first] }
      this.tail = first
    } else {
      this.group = null
      this.tail = before.then(() => this.exec(call, true))
    }
  }

  /** Waits for every call handed in so far; their outputs, in the order the calls came. */
  async settle(): Promise<string[]> {
    for (;;) {
      const t = this.tail
      await t
      if (t === this.tail) break
    }
    return this.calls.map((c) => this.outputs.get(c.id) ?? 'Not run.')
  }

  private async exec(call: ToolCallOut, alone: boolean) {
    if (this.hooks.stopped()) {
      this.outputs.set(call.id, 'Not run: the task was stopped.')
      return
    }
    if (this.blind) {
      this.outputs.set(call.id, this.hooks.skip(call))
      return
    }
    this.started++
    this.firstAt ??= performance.now()
    let out: string
    try {
      out = await this.hooks.run(call)
    } catch (err) {
      out = `${call.function.name} failed: ${(err as Error)?.message ?? err}`
    }
    this.outputs.set(call.id, out)
    if (alone && this.hooks.failedAction(call)) this.blind = true
  }
}
