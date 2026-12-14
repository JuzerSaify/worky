import type { EffortLevel, ProviderId, ProviderInfo } from './types'

/**
 * Static metadata for the coding-agent CLIs Worky drives.
 * Worky never asks for API keys: each CLI signs in with the subscription the user already pays for.
 */
export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  claude: {
    id: 'claude',
    name: 'Claude Code',
    vendor: 'Anthropic',
    command: 'claude',
    installHint: 'Native installer (recommended) or npm',
    installCommand: {
      windows: 'irm https://claude.ai/install.ps1 | iex',
      mac: 'curl -fsSL https://claude.ai/install.sh | bash',
      linux: 'curl -fsSL https://claude.ai/install.sh | bash'
    },
    loginHint: 'Run `claude` once in a terminal and sign in with your Claude Pro or Max plan.',
    docsUrl: 'https://code.claude.com/docs/en/setup',
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    supportsBrowserTools: true,
    strengths: ['Deep multi-file coding', 'Refactors & architecture', 'Browser automation']
  },
  codex: {
    id: 'codex',
    name: 'Codex',
    vendor: 'OpenAI',
    command: 'codex',
    installHint: 'npm (all platforms) or Homebrew',
    installCommand: {
      windows: 'npm install -g @openai/codex',
      mac: 'npm install -g @openai/codex',
      linux: 'npm install -g @openai/codex'
    },
    loginHint: 'Run `codex login` and choose “Sign in with ChatGPT”.',
    docsUrl: 'https://developers.openai.com/codex/cli',
    efforts: ['low', 'medium', 'high', 'xhigh'],
    supportsBrowserTools: true,
    strengths: ['Precise edits & debugging', 'Sandboxed execution', 'Test-driven fixes']
  },
  agy: {
    id: 'agy',
    name: 'Antigravity',
    vendor: 'Google',
    command: 'agy',
    installHint: 'Official installer or winget',
    installCommand: {
      windows: 'winget install Google.AntigravityCLI',
      mac: 'curl -fsSL https://antigravity.google/install.sh | bash',
      linux: 'curl -fsSL https://antigravity.google/install.sh | bash'
    },
    loginHint: 'Run `agy` once in a terminal and sign in with your Google account.',
    docsUrl: 'https://antigravity.google/docs/cli/install',
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    supportsBrowserTools: false,
    strengths: ['Huge context windows', 'Fast research & summaries', 'Codebase Q&A']
  },
  opencode: {
    id: 'opencode',
    name: 'OpenCode',
    vendor: 'Open source',
    command: 'opencode',
    installHint: 'npm, Homebrew or install script',
    installCommand: {
      windows: 'npm install -g @opencode/cli',
      mac: 'curl -fsSL https://opencode.ai/install | bash',
      linux: 'curl -fsSL https://opencode.ai/install | bash'
    },
    loginHint: 'Run `opencode auth login` and connect the provider plan you already use.',
    docsUrl: 'https://opencode.ai/docs/en/cli',
    efforts: ['low', 'medium', 'high', 'max'],
    supportsBrowserTools: true,
    strengths: ['Any model you subscribe to', 'Lightweight edits', 'Scripting & automation']
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    vendor: 'DeepSeek API',
    command: 'deepseek',
    installHint: 'No install: Worky runs it with your API key',
    installCommand: {
      windows: 'Add your API key in Settings → Agents',
      mac: 'Add your API key in Settings → Agents',
      linux: 'Add your API key in Settings → Agents'
    },
    loginHint: 'Create an API key at platform.deepseek.com and paste it in Settings → Agents.',
    docsUrl: 'https://api-docs.deepseek.com',
    efforts: ['low', 'medium', 'high'],
    supportsBrowserTools: true,
    strengths: ['Very low cost per task', 'Fast everyday answers', 'Reasoning mode for hard problems']
  }
}

export const PROVIDER_COLORS: Record<ProviderId, string> = {
  claude: '#D97757',
  codex: '#10A37F',
  agy: '#4C8DF6',
  opencode: '#E8A33D',
  deepseek: '#4D6BFE'
}

export const EFFORT_META: Record<EffortLevel, { label: string; short: string; description: string }> = {
  low: { label: 'Low', short: 'Low', description: 'Fast answers and small, obvious edits.' },
  medium: { label: 'Medium', short: 'Med', description: 'Everyday tasks with a little planning.' },
  high: { label: 'High', short: 'High', description: 'Multi-step work that needs careful reasoning.' },
  xhigh: { label: 'Extra high', short: 'XHigh', description: 'Hard bugs, migrations and architecture.' },
  max: { label: 'Max', short: 'Max', description: 'Everything the model has. Slow and token-hungry.' }
}

/** Pick the closest level a provider supports, never exceeding the request. */
export function clampEffort(level: EffortLevel, supported: EffortLevel[]): EffortLevel {
  const order: EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max']
  let idx = order.indexOf(level)
  while (idx >= 0) {
    if (supported.includes(order[idx])) return order[idx]
    idx--
  }
  return supported[0] ?? 'medium'
}
