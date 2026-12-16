/** What a chat is made of: its messages, their steps and artifacts. Types only, so tests can use them. */
import type { ApprovalRequest, ArtifactType, ChangedFile, RunPlan, ToolStatus, WorkMode, Attachment } from '@shared/types'
import type { FailureCode } from '@shared/failures'

export interface ToolCall {
  id: string
  name: string
  title?: string
  input?: string
  output?: string
  status: ToolStatus
  startedAt: number
  endedAt?: number
  /** The connected app this tool belongs to. */
  connector?: string
}

export type Part =
  | { kind: 'text'; text: string }
  | { kind: 'thinking'; text: string }
  | { kind: 'tool'; tool: ToolCall }
  | { kind: 'notice'; level: 'info' | 'warn'; text: string }
  | { kind: 'approval'; request: ApprovalRequest; state: ApprovalState; rule?: string; note?: string }
  | { kind: 'artifact'; id: string; version: number }
  /** Something the person added while the task ran; the agent took it in at its next step. */
  | { kind: 'steer'; text: string }

export interface ArtifactVersion {
  content: string
  createdAt: number
  runId?: string
}

/** A deliverable shown in the Artifacts panel. Each publish with the same id adds a version. */
export interface Artifact {
  id: string
  title: string
  type: ArtifactType
  language?: string
  path?: string
  versions: ArtifactVersion[]
  createdAt: number
  updatedAt: number
}

export type ApprovalState = 'pending' | 'allowed' | 'denied' | 'expired'

export type RunStatus = 'running' | 'success' | 'error' | 'canceled'

export interface Message {
  id: string
  role: 'user' | 'assistant'
  text: string
  parts: Part[]
  createdAt: number
  runId?: string
  plan?: RunPlan
  status?: RunStatus
  error?: string
  errorCode?: FailureCode
  durationMs?: number
  usage?: { inputTokens?: number; outputTokens?: number; cachedTokens?: number; costUsd?: number }
  logs?: string[]
  /** Files and images the person attached to this message. */
  attachments?: Attachment[]
  /** Files this run changed (from the workspace checkpoint) and which of them were undone. */
  changes?: ChangedFile[]
  undone?: string[]
}

export interface Thread {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  workspace: string | null
  /** Starred chats stay at the top of the sidebar. */
  pinned?: boolean
  /** The bot this chat belongs to: a bot keeps one ongoing chat. */
  botId?: string
  /** A private chat: never saved, gone once you leave it, and kept out of memory. */
  private?: boolean
  mode: WorkMode
  /** From before Worky had one agent: each agent's session. No longer used. */
  sessions: Record<string, string>
  lastProvider?: string
  /** Actions the user chose to always allow in this chat (permission rules). */
  allowRules?: string[]
  artifacts?: Record<string, Artifact>
  /** A follow-up typed while an agent was working: sent when the run ends. */
  queued?: { text: string; attachments: Attachment[] }
  /** A Live session's chat: each request is a turn, and a new message here goes on in Live. */
  live?: boolean
  /** While the session is open: working on a request, or waiting for the next. */
  liveState?: 'working' | 'waiting'
  messages: Message[]
}
