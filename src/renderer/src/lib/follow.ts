import { plainToolName, stepTarget } from '@shared/steps'

/** The parts of the thread store this needs (kept structural so it can be tested on its own). */
interface FollowState {
  runs: Record<string, [string, string]>
  threads: Record<string, { workspace: string | null; messages: Array<{ id: string; parts: Array<{ kind: string; tool?: { id: string; name: string; input?: string; status: string } }> }> }>
}

/** Steps that change a file, by their plain names. */
const CHANGES = new Set(['Write file', 'Edit file', 'Write document'])

/**
 * The file a finished step changed, as an absolute path, for the Files tab to follow; or nothing
 * when the step didn't change a file. Relative paths are resolved against the chat's project.
 */
export function followedFile(state: FollowState, runId: string, toolId: string): string | null {
  const ref = state.runs[runId]
  if (!ref) return null
  const thread = state.threads[ref[0]]
  const msg = thread?.messages.find((m) => m.id === ref[1])
  const tool = msg?.parts.find((p) => p.kind === 'tool' && p.tool?.id === toolId)?.tool
  if (!tool || tool.status !== 'done') return null
  if (!CHANGES.has(plainToolName(tool.name))) return null
  const file = stepTarget(tool).file
  if (!file) return null
  if (/^([a-zA-Z]:[\\/]|[\\/])/.test(file)) return file
  const root = thread.workspace
  return root ? `${root.replace(/[\\/]+$/, '')}/${file.replace(/^\.[\\/]/, '')}` : null
}
