import type { ProviderId } from '@shared/types'

/**
 * What each CLI's help output must or may contain. Agent CLIs add, rename and remove flags
 * between releases (OpenCode v2 dropped --variant and --dir, renamed its permission flag to
 * --auto), so Worky reads the installed version's own help and only passes flags it lists.
 */
export interface HelpSpec {
  /** Arguments that print the help for the headless command. */
  args: string[]
  /** Each entry is a set of alternatives; at least one must appear for headless mode to work. */
  required: string[][]
  /** The flag that sets reasoning effort, when the CLI has one. */
  effort: string
  /** Every optional flag the adapters care about. */
  watch: string[]
}

export const HELP: Record<ProviderId, HelpSpec> = {
  claude: {
    args: ['--help'],
    required: [['--output-format'], ['--print', '-p']],
    effort: '--effort',
    watch: ['--effort', '--include-partial-messages', '--append-system-prompt', '--mcp-config', '--permission-mode', '--permission-prompt-tool', '--allowedTools', '--disallowedTools', '--model', '--resume']
  },
  codex: {
    args: ['exec', '--help'],
    required: [['--json']],
    effort: '--config',
    watch: ['--config', '--sandbox', '--skip-git-repo-check', '--model', '--image', '--oss', '--local-provider']
  },
  agy: {
    args: ['--help'],
    required: [['--output-format'], ['--input-format']],
    effort: '--effort',
    watch: ['--effort', '--model', '--conversation', '--dangerously-skip-permissions', '--sandbox']
  },
  opencode: {
    args: ['run', '--help'],
    required: [['--format']],
    effort: '--variant',
    watch: ['--variant', '--model', '--session', '--auto', '--dangerously-skip-permissions', '--file']
  },
  // Runs in Worky itself against the API: there is no CLI help to read.
  deepseek: { args: [], required: [], effort: '', watch: [] }
}

export function hasFlag(help: string, flag: string): boolean {
  const escaped = flag.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')
  return new RegExp(`(^|[\\s,\\[(|])${escaped}(?=[\\s,=\\])|<]|$)`, 'm').test(help)
}

/** The watched flags present in a help text, plus the required ones that are there. */
export function flagsFromHelp(id: ProviderId, help: string): string[] {
  const spec = HELP[id]
  const all = new Set([...spec.watch, ...spec.required.flat()])
  return [...all].filter((f) => hasFlag(help, f))
}
