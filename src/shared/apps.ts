import { CONNECTORS, connectorById, type ConnectorDef } from './connectors'

/**
 * Apps people connect to their agents themselves (claude.ai connectors synced into Claude Code,
 * `claude mcp add`, Codex's config.toml), not through Worky. Their tools still deserve the app's
 * name and logo in the work log, so a server called "claude_ai_Gmail", "github-mcp" or
 * "Google_Drive" reads as Gmail, GitHub or Google Drive.
 */
export const KNOWN_APPS: Array<{ id: string; name: string; aliases?: string[] }> = [
  { id: 'gmail', name: 'Gmail', aliases: ['googlemail'] },
  { id: 'google_drive', name: 'Google Drive', aliases: ['gdrive'] },
  { id: 'google_calendar', name: 'Google Calendar', aliases: ['gcal'] },
  { id: 'google_docs', name: 'Google Docs' },
  { id: 'google_sheets', name: 'Google Sheets' },
  { id: 'google_maps', name: 'Google Maps' },
  { id: 'slack', name: 'Slack' },
  { id: 'github', name: 'GitHub' },
  { id: 'figma', name: 'Figma', aliases: ['figmadevmode', 'figmadesktop'] },
  { id: 'asana', name: 'Asana' },
  { id: 'hubspot', name: 'HubSpot' },
  { id: 'box', name: 'Box' },
  { id: 'dropbox', name: 'Dropbox' },
  { id: 'zoom', name: 'Zoom' },
  { id: 'outlook', name: 'Outlook', aliases: ['microsoftoutlook', 'office365', 'microsoft365', 'ms365'] },
  { id: 'teams', name: 'Microsoft Teams', aliases: ['microsoftteams'] },
  { id: 'discord', name: 'Discord' },
  { id: 'jira', name: 'Jira' },
  { id: 'confluence', name: 'Confluence' },
  { id: 'trello', name: 'Trello' },
  { id: 'shopify', name: 'Shopify' },
  { id: 'salesforce', name: 'Salesforce' },
  { id: 'firecrawl', name: 'Firecrawl' },
  { id: 'namecheap', name: 'Namecheap' },
  { id: 'krea', name: 'Krea', aliases: ['kreaai'] },
  { id: 'youtube', name: 'YouTube' },
  { id: 'playwright', name: 'Playwright' },
  { id: 'postgres', name: 'Postgres', aliases: ['postgresql', 'pg'] },
  { id: 'mongodb', name: 'MongoDB', aliases: ['mongo'] },
  { id: 'docker', name: 'Docker' }
]

/** "claude_ai_Google_Drive" / "github-mcp" / "MCP Server Linear" → "googledrive" / "github" / "linear". */
export function normalizeServer(name: string): string {
  return name
    .toLowerCase()
    .replace(/^claude[\s._-]*ai[\s._-]*/, '')
    .replace(/^(mcp|server)[\s._-]+(server[\s._-]+)?/, '')
    .replace(/[\s._-]+(mcp|server|mcp[\s._-]*server)$/, '')
    .replace(/[^a-z0-9]/g, '')
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** A server name as people would say it: "claude_ai_Gmail" → "Gmail", "my-tools" → "My tools". */
export function serverLabel(name: string): string {
  const s = name
    .replace(/^claude[\s._-]*ai[\s._-]*/i, '')
    .replace(/[\s._-]+(mcp|server)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim()
  return s ? s[0].toUpperCase() + s.slice(1) : name
}

/**
 * The app behind an MCP server name: a Worky connector's id, "app:<id>" for a known app, or
 * undefined when it's something else.
 */
export function resolveApp(server: string, connectors: Array<Pick<ConnectorDef, 'id' | 'name' | 'keywords'>> = CONNECTORS): string | undefined {
  if (connectors.some((c) => c.id === server)) return server
  const n = normalizeServer(server)
  if (!n) return undefined
  const worky = connectors.find((c) => norm(c.id) === n || norm(c.name) === n)
  if (worky) return worky.id
  const app = KNOWN_APPS.find((a) => norm(a.id) === n || norm(a.name) === n || a.aliases?.includes(n))
  return app ? `app:${app.id}` : undefined
}

/** A display definition for a known app ("app:gmail"), shaped like a connector for the logo. */
export function knownAppDef(id: string): ConnectorDef | undefined {
  const app = KNOWN_APPS.find((a) => `app:${a.id}` === id)
  return app ? { id, name: app.name, category: 'automation', description: '', url: '', auth: 'none', docs: '' } : undefined
}

/** A connector or known app by id, for logos and names. */
export function appById(id: string, custom: ConnectorDef[] = []): ConnectorDef | undefined {
  return connectorById(id, custom) ?? knownAppDef(id)
}
