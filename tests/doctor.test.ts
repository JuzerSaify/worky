import { describe, expect, it } from 'vitest'
import { hasFlag } from '../src/main/providers/doctor'

const HELP = `Usage: claude [options] [command] [prompt]

Options:
  -p, --print                     Print response and exit
  --output-format <format>        Output format: "text", "json", or "stream-json"
  --effort <level>                Reasoning effort
  --mcp-config <configs...>       Load MCP servers
`

describe('help parsing', () => {
  it('finds long and short flags as whole words', () => {
    expect(hasFlag(HELP, '--output-format')).toBe(true)
    expect(hasFlag(HELP, '-p')).toBe(true)
    expect(hasFlag(HELP, '--effort')).toBe(true)
    expect(hasFlag(HELP, '--json')).toBe(false)
    expect(hasFlag(HELP, '--output')).toBe(false)
    expect(hasFlag('  --format=json  use json', '--format')).toBe(true)
  })
})
