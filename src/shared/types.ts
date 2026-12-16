// Types shared by the main process, the preload bridge and the renderer.
import type { FailureCode } from './failures'

/** Worky runs one agent, on DeepSeek. Chats from before 0.9.1 may name other agents (kept as text). */
export type ProviderId = 'deepseek'

export type EffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export const EFFORT_LEVELS: EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max']

/** Code = software engineering in a repo. Cowork = documents, research, files, browser work. */
export type WorkMode = 'code' | 'cowork'

/** How much the agent may do without asking. */
export type Autonomy = 'readonly' | 'balanced' | 'full'

export type ThemePref = 'system' | 'light' | 'dark'

export interface Settings {
  onboarded: boolean
  userName: string
  theme: ThemePref
  workMode: WorkMode
  /** The one effort control: what it sends to DeepSeek is in EFFORT_META (shared/models). */
  effort: EffortLevel
  autonomy: Autonomy
  workspace: string | null
  recentWorkspaces: string[]
  /** Expose the Worky browser to agents through the built-in MCP server. */
  browserTools: boolean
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
  /**
   * Computer use: agents see the screen and use the mouse and keyboard (asks once per chat).
   * mouseSpeed: how fast the cursor glides to each target. confirmRisky: pause on screen before a
   * send or delete, and wait for an OK before paying.
   */
  computerUse: { enabled: boolean; stepAside: boolean; confirmRisky: boolean; mouseSpeed?: 'instant' | 'fast' | 'normal' | 'slow' }
  /** Share the agent skills Worky finds with every agent. */
  skills: { share: boolean; disabled: string[] }
  /** How Worky looks and behaves day to day (Settings → Preferences). */
  prefs: Preferences
  /** DeepSeek API (the key itself is kept encrypted, outside settings). */
  deepseek: DeepSeekSettings
  /** Worky looks ahead: a home feed of next steps, and nudges when something needs you. */
  proactive: ProactiveSettings
  /** The quick-ask bar: a global shortcut opens Worky over any app. */
  quickAsk: { enabled: boolean; hotkey: string }
  /** Voice mode: a global shortcut to talk to Worky; standing rules for what you ask by voice. */
  voice: VoiceSettings
  /**
   * Live: Worky works on your screen while you watch, from a bar over any app. The shortcut opens
   * it (and ends it); listen: the microphone is on as it opens, so you can type or talk.
   */
  live: LiveSettings
}

export interface LiveSettings {
  enabled: boolean
  hotkey: string
  listen: boolean
}

/** ⌘⌥Space opens Finder search on a Mac, so the Mac default is ⌥⇧Space. */
const IS_MAC =
  (typeof process !== 'undefined' && process.platform === 'darwin') || (typeof navigator !== 'undefined' && /mac/i.test(navigator.platform ?? ''))
export const VOICE_HOTKEY = IS_MAC ? 'Alt+Shift+Space' : 'CommandOrControl+Alt+Space'

export interface VoiceSettings {
  enabled: boolean
  /** Starts and stops listening, from any app. */
  hotkey: string
  /** Standing rules for voice requests ("use Chrome", "never send without asking"). */
  rules: string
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
  /** Closing the window quits Worky, or keeps it running in the tray (Windows and Linux; macOS keeps it in the Dock). */
  onClose: 'quit' | 'tray'
  /** The one-time "Worky is still running in the tray" notice was shown. */
  trayHintShown?: boolean
  /** Open on a new chat instead of the last one. */
  newChatOnLaunch: boolean
  spellcheck: boolean
  /** After a crash, offer to report it on the next start. Nothing is sent without the person's click. */
  crashPrompt: boolean
}

export interface DeepSeekSettings {
  /** OpenAI-compatible endpoint; change it for a proxy or a self-hosted gateway. */
  baseUrl: string
  /** Steps the agent may take in one turn before it stops and reports. */
  maxSteps: number
  /** Check each final answer against what the tools actually returned, and correct it. */
  factCheck: boolean
  /** The language Worky answers in: 'auto' follows your message, or a language name. */
  language: string
  /** A monthly spending limit in US dollars for the cost meter (0: none). */
  monthlyBudget: number
  /** Show each file change as a before/after diff and wait for Apply before making it. */
  reviewEdits?: boolean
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

export interface ProjectSettings {
  /** Added to every run in this project, like project instructions in other AI apps. */
  instructions?: string
}

/** What the super-agent decided for a run, shown to the user. */
export interface RunPlan {
  provider: ProviderId
  effort: EffortLevel
  model?: string
  /** Human name of the model, e.g. "DeepSeek Flash". */
  modelLabel?: string
  /** How hard the model reasons before answering (DeepSeek thinking mode). */
  thinking?: 'off' | 'low' | 'high' | 'max'
  category: TaskCategory
  reason: string
  browserTools: boolean
  /** The agent may see the screen and use the mouse and keyboard (computer_* tools). */
  computerUse?: boolean
  /** A short follow-up that continues the previous task in this chat. */
  continues?: boolean
  /** A Live session (see RunRequest.live). */
  live?: boolean
}

export type TaskCategory = 'quick' | 'code' | 'debug' | 'architecture' | 'research' | 'browser' | 'computer' | 'writing' | 'files'

export interface RunRequest {
  runId: string
  threadId: string
  prompt: string
  /** Overrides for this run; undefined = use settings. */
  effort?: EffortLevel
  /** Spoken (voice mode): the transcript may have misheard words, and the standing voice rules apply. */
  voice?: boolean
  autonomy?: Autonomy
  workMode?: WorkMode
  cwd?: string | null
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
  /** The chat belongs to a bot: a saved task the person already approved, often run on a schedule. */
  fromBot?: boolean
  /** A private chat: nothing from it is read from or saved to memory. */
  private?: boolean
  /**
   * A Live session: Worky works on the screen, and after each answer waits for the next request
   * instead of ending, with the screen kept in view. It ends when the person stops it.
   */
  live?: boolean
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
  /** Files that turn changed. */
  files?: string[]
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
  /** 'plan': only in chats saved before 0.9.5, when Worky asked before running its plan. */
  kind: 'command' | 'edit' | 'web' | 'mcp' | 'browser' | 'handoff' | 'computer' | 'plan' | 'other'
  /** Short sentence: "Run a command", "Edit config.json". */
  title: string
  /** The command, path, URL or arguments, shown in a code box. */
  detail: string
  /** The agent's own explanation, when it gave one. */
  reason?: string
  /** The plan's steps, for kind 'plan' (chats saved before 0.9.5). */
  steps?: string[]
  /** Review before apply: the change as a unified diff, and its size. */
  diff?: string
  additions?: number
  deletions?: number
  /** The change creates the file. */
  newFile?: boolean
  /** The diff was cut short for display. */
  truncated?: boolean
  /** Rule that "Always allow in this chat" would add, and how to describe it. */
  rule?: string
  ruleLabel?: string
}

export interface ApprovalAnswer {
  allow: boolean
  /** Also allow matching actions for the rest of this chat. */
  remember?: boolean
  /** With a no: what the person wants instead, passed to the agent. */
  note?: string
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
  | { type: 'usage'; runId: string; inputTokens?: number; outputTokens?: number; cachedTokens?: number; costUsd?: number }
  /** The text since the last step is being rewritten (the fact check found a problem): drop it. */
  | { type: 'retract'; runId: string }
  | { type: 'notice'; runId: string; level: 'info' | 'warn'; message: string }
  | { type: 'changes'; runId: string; files: ChangedFile[] }
  | { type: 'artifact'; runId: string; artifact: ArtifactPayload }
  | { type: 'approval'; runId: string; request: ApprovalRequest }
  | { type: 'approval-resolved'; runId: string; id: string; state: 'allowed' | 'denied' | 'expired'; rule?: string; note?: string }
  | { type: 'log'; runId: string; line: string }
  /** The person added something while the task ran (typed or spoken). */
  | { type: 'steer'; runId: string; text: string }
  /** Words added too late for the task to take in: they go out as the next message. */
  | { type: 'leftover'; runId: string; texts: string[] }
  | { type: 'error'; runId: string; message: string; code?: FailureCode }
  | { type: 'done'; runId: string; status: 'success' | 'error' | 'canceled'; durationMs: number }
  /** Live: a new request in the session, shown as a new turn in its chat (runId is the turn's). */
  | { type: 'turn'; runId: string; threadId: string; text: string; voice?: boolean }
  /** Live: the session is working on a request, waiting for the next one, or over. */
  | { type: 'live'; runId: string; state: LiveState }

export type LiveState = 'working' | 'waiting' | 'ended'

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
  effort: 'medium',
  autonomy: 'balanced',
  workspace: null,
  recentWorkspaces: [],
  projects: {},
  memory: { enabled: true, autoSave: true },
  skills: { share: true, disabled: [] },
  prefs: { sendKey: 'enter', zoom: 1, chatWidth: 'normal', showUsage: true, expandWork: false, notify: 'background', launchAtLogin: false, onClose: 'quit', newChatOnLaunch: false, spellcheck: true, crashPrompt: true },
  deepseek: { baseUrl: 'https://api.deepseek.com', maxSteps: 60, factCheck: true, language: 'auto', monthlyBudget: 0, reviewEdits: false },
  proactive: { enabled: true, brief: true, mascot: true },
  browserTools: true,
  computerUse: { enabled: true, stepAside: true, confirmRisky: true, mouseSpeed: 'normal' },
  checkpoints: true,
  approvals: true,
  browserConfirm: true,
  blockedSites: [],
  autoUpdate: true,
  silentUpdates: true,
  updateChannel: 'stable',
  quickAsk: { enabled: true, hotkey: 'CommandOrControl+Shift+Space' },
  voice: { enabled: true, hotkey: VOICE_HOTKEY, rules: '' },
  live: { enabled: true, hotkey: VOICE_HOTKEY, listen: true }
}

/** One step an agent took on the user's computer, for the Screen tab. */
export interface ComputerActivity {
  runId: string
  agent: string
  text: string
  at: number
  /** A small JPEG of the screen after the step (only when the user watches live). */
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
