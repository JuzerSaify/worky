// Types shared by the main process, the preload bridge and the renderer.

export type ProviderId = 'claude' | 'codex' | 'agy' | 'opencode' | 'deepseek'
export const PROVIDER_IDS: ProviderId[] = ['claude', 'codex', 'agy', 'opencode', 'deepseek']
/** Agents Worky runs itself against a model API (no CLI to install). */
export const API_PROVIDERS: ProviderId[] = ['deepseek']

export type EffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export type EffortMode = 'auto' | EffortLevel
export const EFFORT_LEVELS: EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max']

/** Code = software engineering in a repo. Cowork = documents, research, files, browser work. */
export type WorkMode = 'code' | 'cowork'

/** How much the agent may do without asking. */
export type Autonomy = 'readonly' | 'balanced' | 'full'

export type ThemePref = 'system' | 'light' | 'dark'

export interface ProviderConfig {
  enabled: boolean
  /** Optional model override passed with --model / -m. Empty = the CLI's own default. */
  model: string
  /** Optional absolute path to the CLI binary. Empty = look it up on PATH. */
  binPath: string
}

export interface Settings {
  onboarded: boolean
  userName: string
  theme: ThemePref
  workMode: WorkMode
  /** 'auto' lets the Worky super-agent choose the best agent for each task. */
  defaultProvider: ProviderId | 'auto'
  effort: EffortMode
  autonomy: Autonomy
  workspace: string | null
  recentWorkspaces: string[]
  /** Expose the Worky browser to agents through the built-in MCP server. */
  browserTools: boolean
  /** Fall back to the next available agent when one fails to start. */
  autoFallback: boolean
  /** Snapshot the workspace before each run so its changes can be reviewed and undone. */
  checkpoints: boolean
  /** Balanced mode: ask in the chat before actions outside the safe list (Claude Code). */
  approvals: boolean
  /** Ask before an agent buys, sends or deletes something in the Worky browser. */
  browserConfirm: boolean
  /** Sites agents may not open in the Worky browser (domain, subdomains included). */
  blockedSites: string[]
  /** Download new versions in the background and install them on restart. */
  autoUpdate: boolean
  /** Install small updates (patch releases) silently, while you're away or when Worky quits. */
  silentUpdates: boolean
  /** Stable releases, or prereleases too. */
  updateChannel: 'stable' | 'beta'
  /** Per-project settings, by folder path. */
  projects: Record<string, ProjectSettings>
  /** Worky memory: facts agents carry between chats. */
  memory: { enabled: boolean; autoSave: boolean }
  /** Computer use: agents see the screen and use the mouse and keyboard (asks once per chat). */
  computerUse: { enabled: boolean; stepAside: boolean; confirmRisky: boolean }
  /** Share the agent skills Worky finds with every agent. */
  skills: { share: boolean; disabled: string[] }
  /** Local model servers (Ollama, LM Studio). */
  local: LocalSettings
  /** How Worky looks and behaves day to day (Settings → Preferences). */
  prefs: Preferences
  /** DeepSeek API (the key itself is kept encrypted, outside settings). */
  deepseek: DeepSeekSettings
  /** Worky looks ahead: a home feed of next steps, and nudges when something needs you. */
  proactive: ProactiveSettings
  providers: Record<ProviderId, ProviderConfig>
}

export interface Preferences {
  /** Enter sends (Shift+Enter for a new line), or Ctrl/Cmd+Enter sends (Enter for a new line). */
  sendKey: 'enter' | 'mod-enter'
  /** Interface size, as a zoom factor. */
  zoom: number
  chatWidth: 'normal' | 'wide'
  /** Time, tokens and cost under each reply. */
  showUsage: boolean
  /** Keep the work log open after a reply finishes. */
  expandWork: boolean
  /** Desktop notification when an agent finishes a long task. */
  notify: 'background' | 'always' | 'off'
  launchAtLogin: boolean
  /** Open on a new chat instead of the last one. */
  newChatOnLaunch: boolean
  spellcheck: boolean
}

export interface DeepSeekSettings {
  /** OpenAI-compatible endpoint; change it for a proxy or a self-hosted gateway. */
  baseUrl: string
  /** Steps the agent may take in one turn before it stops and reports. */
  maxSteps: number
}

export interface ProactiveSettings {
  enabled: boolean
  /** Ask DeepSeek for a short daily brief of suggested next steps (uses a little of your API credit). */
  brief: boolean
  /** The mascot on the home screen, in the sidebar and while agents work. */
  mascot: boolean
}

/** One proactive suggestion on the home screen. */
export interface ProactiveItem {
  id: string
  title: string
  detail: string
  /** What Worky sends when the person taps it; empty = open the chat in threadId. */
  prompt?: string
  threadId?: string
  kind: 'resume' | 'review' | 'attention' | 'idea' | 'routine'
}

export interface ProactiveBrief {
  greeting: string
  items: ProactiveItem[]
  at: number
  source: 'deepseek' | 'local'
}

export interface LocalSettings {
  enabled: boolean
  ollamaUrl: string
  lmstudioUrl: string
  /** On Auto, answer quick questions with this local model ("local:ollama:…"); '' = off. */
  quickModel: string
}

export interface ProjectSettings {
  /** Added to every run in this project, like project instructions in other AI apps. */
  instructions?: string
}

export interface ProviderInfo {
  id: ProviderId
  name: string
  vendor: string
  command: string
  installHint: string
  installCommand: { windows: string; mac: string; linux: string }
  loginHint: string
  docsUrl: string
  efforts: EffortLevel[]
  supportsBrowserTools: boolean
  strengths: string[]
}

export interface ProviderStatus {
  id: ProviderId
  installed: boolean
  version?: string
  path?: string
  error?: string
  /** Flags the installed version lists in its help output (undefined until probed). */
  flags?: string[]
  /** Epoch ms until which Worky avoids this agent because it hit a usage limit. */
  limitedUntil?: number
  limitReason?: string
}

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'skip'

export interface DoctorCheck {
  id: 'installed' | 'version' | 'headless' | 'effort' | 'signin'
  label: string
  status: CheckStatus
  detail?: string
  /** One-line, actionable fix shown under a failing or warning check. */
  fix?: string
}

export interface DoctorReport {
  id: ProviderId
  checks: DoctorCheck[]
  checkedAt: number
}

/** One model an agent offers, with the effort levels it accepts. */
export interface ModelOption {
  /** Value passed to the CLI's --model flag; '' = the CLI's own default. */
  id: string
  label: string
  description?: string
  /** Supported reasoning efforts, lightest first. Empty = the model sets its own effort. */
  efforts: EffortLevel[]
  defaultEffort?: EffortLevel
  isDefault?: boolean
  /** Antigravity publishes one model id per effort (gemini-4-neon-high): effort → id. */
  variants?: Partial<Record<EffortLevel, string>>
  /** For a "Default" entry: the model it stands for, when known (OpenCode's configured default). */
  baseModel?: string
  /** Why the effort can't be chosen, when efforts is empty. */
  effortNote?: string
  /** A model running on this computer, and the server it runs on. */
  local?: 'ollama' | 'lmstudio'
}

export interface ProviderModels {
  provider: ProviderId
  models: ModelOption[]
  /** 'cli' = asked the installed CLI; 'catalog' = Worky's built-in list from the agent's docs. */
  source: 'cli' | 'catalog'
  fetchedAt: number
}

/** What the super-agent decided for a run, shown to the user. */
export interface RunPlan {
  provider: ProviderId
  effort: EffortLevel
  model?: string
  /** Human name of the model, e.g. "Opus 5.5". */
  modelLabel?: string
  category: TaskCategory
  reason: string
  browserTools: boolean
  /** The agent may see the screen and use the mouse and keyboard (computer_* tools). */
  computerUse?: boolean
  /** The model runs on this computer (Ollama or LM Studio), not the agent's cloud. */
  local?: 'ollama' | 'lmstudio'
  /** Auto chose this model for the task (not your setting); a refusal falls back to the default. */
  autoModel?: boolean
}

export type TaskCategory = 'quick' | 'code' | 'debug' | 'architecture' | 'research' | 'browser' | 'computer' | 'writing' | 'files'

export interface RunRequest {
  runId: string
  threadId: string
  prompt: string
  /** Overrides for this run; undefined = use settings. */
  provider?: ProviderId | 'auto'
  effort?: EffortMode
  autonomy?: Autonomy
  workMode?: WorkMode
  cwd?: string | null
  /** Provider session ids already used in this thread, to resume context. */
  sessions?: Partial<Record<ProviderId, string>>
  /** Provider used for the previous turn in this thread (for continuity). */
  lastProvider?: ProviderId
  /** How the previous turn in this chat ran, so a short follow-up keeps its task type and effort. */
  lastPlan?: { category: TaskCategory; effort: EffortLevel; browserTools: boolean; computerUse?: boolean }
  /** Actions the user chose to always allow in this chat, as Claude Code permission rules. */
  allowRules?: string[]
  /**
   * The chat so far, condensed (oldest first, without this prompt). An agent that wasn't part of
   * the earlier turns gets it, so switching agents mid-chat keeps the context.
   */
  history?: HistoryEntry[]
  /** Images attached to this message (absolute paths); agents that take image inputs get them directly. */
  images?: string[]
  /** A bot's standing instructions, when the chat belongs to a bot. */
  botInstructions?: string
  /** A private chat: nothing from it is read from or saved to memory. */
  private?: boolean
}

/** A file or image attached to a message. */
export interface Attachment {
  path: string
  name: string
  image: boolean
  /** A small JPEG data URL for images, so chats can show them without reading the file again. */
  thumb?: string
}

export interface HistoryEntry {
  role: 'user' | 'assistant'
  text: string
  /** The agent that wrote an assistant turn. */
  agent?: ProviderId
  /** Files that turn changed. */
  files?: string[]
  /** That turn ran on a local model (outside the agent's own session). */
  local?: boolean
}

/** How an artifact is rendered in the workspace panel. */
export type ArtifactType = 'html' | 'react' | 'markdown' | 'mermaid' | 'svg' | 'csv' | 'code'
export const ARTIFACT_TYPES: ArtifactType[] = ['html', 'react', 'markdown', 'mermaid', 'svg', 'csv', 'code']

/** One version of an artifact, as an agent publishes it. */
export interface ArtifactPayload {
  /** Stable id within the chat; publishing the same id again adds a version. */
  id: string
  title: string
  type: ArtifactType
  content: string
  /** Language of a code artifact (ts, python…). */
  language?: string
  /** Workspace file the artifact shows, when it came from one. */
  path?: string
}

/** An action an agent wants to take that needs the user's OK (Balanced permissions). */
export interface ApprovalRequest {
  id: string
  /** The agent tool, e.g. "Bash", "Write", "WebFetch", "mcp__github__create_issue". */
  tool: string
  /** 'handoff': the agent hands the browser to the person (a sign-in, a captcha, a choice) and waits. */
  kind: 'command' | 'edit' | 'web' | 'mcp' | 'browser' | 'handoff' | 'computer' | 'other'
  /** Short sentence: "Run a command", "Edit config.json". */
  title: string
  /** The command, path, URL or arguments, shown in a code box. */
  detail: string
  /** The agent's own explanation, when it gave one. */
  reason?: string
  /** Rule that "Always allow in this chat" would add, and how to describe it. */
  rule?: string
  ruleLabel?: string
}

export interface ApprovalAnswer {
  allow: boolean
  /** Also allow matching actions for the rest of this chat. */
  remember?: boolean
}

export type ToolStatus = 'running' | 'done' | 'error'

/** One file a run changed, from comparing the workspace snapshots before and after it. */
export interface ChangedFile {
  path: string
  status: 'added' | 'modified' | 'deleted'
  additions: number
  deletions: number
  binary?: boolean
}

export interface UndoResult {
  restored: string[]
  /** Files edited again after the run; left alone unless the undo is forced. */
  conflicts: string[]
  error?: string
}

import type { LimitWindow } from './usage'

export type AgentEvent =
  | { type: 'plan'; runId: string; plan: RunPlan }
  | { type: 'text'; runId: string; delta: string }
  | { type: 'thinking'; runId: string; delta: string }
  | {
      type: 'tool'
      runId: string
      toolId: string
      name: string
      title?: string
      input?: string
      output?: string
      status: ToolStatus
      /** The connected app this tool belongs to (its connector id). */
      connector?: string
    }
  | { type: 'session'; runId: string; provider: ProviderId; sessionId: string }
  | { type: 'usage'; runId: string; inputTokens?: number; outputTokens?: number; cachedTokens?: number; costUsd?: number }
  /** Plan-limit windows the agent reported during the run (consumed by Worky's usage tracking). */
  | { type: 'limits'; runId: string; provider: ProviderId; windows: LimitWindow[] }
  | { type: 'notice'; runId: string; level: 'info' | 'warn'; message: string }
  | { type: 'changes'; runId: string; files: ChangedFile[] }
  | { type: 'artifact'; runId: string; artifact: ArtifactPayload }
  | { type: 'approval'; runId: string; request: ApprovalRequest }
  | { type: 'approval-resolved'; runId: string; id: string; state: 'allowed' | 'denied' | 'expired'; rule?: string }
  | { type: 'log'; runId: string; line: string }
  | { type: 'error'; runId: string; message: string }
  | { type: 'done'; runId: string; status: 'success' | 'error' | 'canceled'; durationMs: number }

export interface UpdateState {
  status: 'unsupported' | 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'latest' | 'error'
  /** The version on offer, once known. */
  version?: string
  /** Download progress, 0–100. */
  percent?: number
  error?: string
  /** Why updates are off (development build, portable exe). */
  reason?: string
  checkedAt?: number
  /** Small (a patch release, installed silently) or normal (new features, shown and asked). */
  kind?: 'small' | 'normal'
  /** What's new in the offered version (Markdown). */
  notes?: string
  /** Download progress in bytes. */
  transferred?: number
  total?: number
  bytesPerSecond?: number
  /** A restart was asked for and is waiting for running tasks to finish. */
  waiting?: boolean
  /** Worky restarted into a new version: from, to and what changed (quiet = a small update). */
  justUpdated?: { from: string; to: string; quiet: boolean; notes?: string }
}

export interface BrowserState {
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
}

/** Sent from main to renderer so the agent cursor can animate before an action fires. */
export interface CursorCommand {
  action: 'move' | 'click' | 'type' | 'scroll' | 'hide'
  x?: number
  y?: number
  label?: string
}

export interface AppInfo {
  version: string
  platform: NodeJS.Platform
  arch: string
  electron: string
  userData: string
}

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  userName: '',
  theme: 'system',
  workMode: 'code',
  defaultProvider: 'auto',
  effort: 'auto',
  autonomy: 'balanced',
  workspace: null,
  recentWorkspaces: [],
  projects: {},
  memory: { enabled: true, autoSave: true },
  skills: { share: true, disabled: [] },
  prefs: { sendKey: 'enter', zoom: 1, chatWidth: 'normal', showUsage: true, expandWork: false, notify: 'background', launchAtLogin: false, newChatOnLaunch: false, spellcheck: true },
  deepseek: { baseUrl: 'https://api.deepseek.com', maxSteps: 40 },
  proactive: { enabled: true, brief: true, mascot: true },
  local: { enabled: true, ollamaUrl: 'http://127.0.0.1:11434', lmstudioUrl: 'http://127.0.0.1:1234', quickModel: '' },
  browserTools: true,
  computerUse: { enabled: true, stepAside: true, confirmRisky: true },
  autoFallback: true,
  checkpoints: true,
  approvals: true,
  browserConfirm: true,
  blockedSites: [],
  autoUpdate: true,
  silentUpdates: true,
  updateChannel: 'stable',
  providers: {
    claude: { enabled: true, model: '', binPath: '' },
    codex: { enabled: true, model: '', binPath: '' },
    agy: { enabled: true, model: '', binPath: '' },
    opencode: { enabled: true, model: '', binPath: '' },
    deepseek: { enabled: true, model: '', binPath: '' }
  }
}

/** One step an agent took on the user's computer, for the Screen tab. */
export interface ComputerActivity {
  runId: string
  agent: string
  text: string
  at: number
  /** A small JPEG of the screen after the step. */
  thumb?: string
}

export interface ComputerState {
  active: boolean
  runId?: string
  agent?: string
  /** The shortcut that takes back control. */
  hotkey: string
  steps: number
}
