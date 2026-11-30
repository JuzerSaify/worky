/**
 * Connectors: remote MCP servers that agents can use once the person signs in.
 *
 * Every OAuth entry was checked against the service's own OAuth metadata: it offers dynamic
 * client registration and PKCE, so Worky can register itself and the person signs in on the
 * service's page in their browser. No API keys. Worky keeps the tokens and serves each
 * connector to the agents through a loopback proxy, so tokens never reach an agent's config.
 */

export type ConnectorCategory = 'projects' | 'docs' | 'design' | 'developer' | 'cloud' | 'analytics' | 'customers' | 'payments' | 'websites' | 'automation' | 'reference'

export const CONNECTOR_CATEGORIES: Array<{ id: ConnectorCategory; label: string }> = [
  { id: 'projects', label: 'Projects' },
  { id: 'docs', label: 'Docs & notes' },
  { id: 'design', label: 'Design' },
  { id: 'developer', label: 'Developer' },
  { id: 'cloud', label: 'Cloud' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'customers', label: 'Customers' },
  { id: 'payments', label: 'Payments' },
  { id: 'websites', label: 'Websites' },
  { id: 'automation', label: 'Automation' },
  { id: 'reference', label: 'Reference' }
]

export interface ConnectorDef {
  /** Also the MCP server name agents see (tools appear as mcp__<id>__<tool>). */
  id: string
  name: string
  category: ConnectorCategory
  /** What an agent can do with it, in a few words. */
  description: string
  /** The remote MCP endpoint (Streamable HTTP). */
  url: string
  /** 'oauth': sign in through the browser. 'none': public, nothing to sign in to. */
  auth: 'oauth' | 'none'
  docs: string
  /** Extra words that mean this app in a request ("jira" → Atlassian). */
  keywords?: string[]
  /** A user-added connector rather than one from the catalog. */
  custom?: boolean
}

const cf = (sub: string, name: string, description: string, docs = 'https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-for-cloudflare/'): ConnectorDef => ({
  id: `cloudflare_${sub.replace(/-/g, '_')}`,
  name: `Cloudflare ${name}`,
  category: 'cloud',
  description,
  url: `https://${sub}.mcp.cloudflare.com/mcp`,
  auth: 'oauth',
  docs,
  keywords: ['cloudflare', 'workers']
})

export const CONNECTORS: ConnectorDef[] = [
  // Projects
  { id: 'linear', name: 'Linear', category: 'projects', description: 'Find, create and update issues, projects and comments', url: 'https://mcp.linear.app/mcp', auth: 'oauth', docs: 'https://linear.app/docs/mcp', keywords: ['issue', 'ticket', 'linear.app', 'linear issue', 'linear ticket'] },
  { id: 'atlassian', name: 'Jira & Confluence', category: 'projects', description: 'Search and edit Jira issues and Confluence pages', url: 'https://mcp.atlassian.com/v1/mcp', auth: 'oauth', docs: 'https://support.atlassian.com/rovo/docs/getting-started-with-the-atlassian-remote-mcp-server/', keywords: ['jira', 'confluence', 'atlassian'] },
  { id: 'monday', name: 'monday.com', category: 'projects', description: 'Boards, items and updates across your workspace', url: 'https://mcp.monday.com/mcp', auth: 'oauth', docs: 'https://developer.monday.com/apps/docs/mondaycom-mcp-integration', keywords: ['monday'] },
  { id: 'clickup', name: 'ClickUp', category: 'projects', description: 'Tasks, docs and chat in your ClickUp workspace', url: 'https://mcp.clickup.com/mcp', auth: 'oauth', docs: 'https://help.clickup.com/hc/en-us/articles/33335772678423' },
  { id: 'todoist', name: 'Todoist', category: 'projects', description: 'Add, find and complete tasks and projects', url: 'https://ai.todoist.net/mcp', auth: 'oauth', docs: 'https://www.todoist.com/help/articles/use-todoist-with-ai-mcp', keywords: ['todo'] },
  { id: 'jam', name: 'Jam', category: 'projects', description: 'Bug reports with console logs, network requests and repro steps', url: 'https://mcp.jam.dev/mcp', auth: 'oauth', docs: 'https://jam.dev/docs/debug-a-jam/mcp', keywords: ['bug report', 'jam.dev', 'jam report'] },

  // Docs & notes
  { id: 'notion', name: 'Notion', category: 'docs', description: 'Search, read and write pages and databases', url: 'https://mcp.notion.com/mcp', auth: 'oauth', docs: 'https://developers.notion.com/docs/mcp', keywords: ['wiki', 'page'] },
  { id: 'airtable', name: 'Airtable', category: 'docs', description: 'Read and update bases, tables and records', url: 'https://mcp.airtable.com/mcp', auth: 'oauth', docs: 'https://support.airtable.com/docs/using-the-airtable-mcp-server', keywords: ['base', 'spreadsheet'] },
  { id: 'granola', name: 'Granola', category: 'docs', description: 'Meeting notes, transcripts and action items', url: 'https://mcp.granola.ai/mcp', auth: 'oauth', docs: 'https://docs.granola.ai/help-center/sharing/integrations/mcp', keywords: ['meeting'] },
  { id: 'fireflies', name: 'Fireflies', category: 'docs', description: 'Meeting transcripts, summaries and search', url: 'https://api.fireflies.ai/mcp', auth: 'oauth', docs: 'https://docs.fireflies.ai/getting-started/mcp-configuration', keywords: ['meeting', 'transcript'] },

  // Design
  { id: 'canva', name: 'Canva', category: 'design', description: 'Create, find and export designs', url: 'https://mcp.canva.com/mcp', auth: 'oauth', docs: 'https://www.canva.dev/docs/connect/canva-mcp-server-setup/' },
  { id: 'miro', name: 'Miro', category: 'design', description: 'Read boards and add diagrams, notes and frames', url: 'https://mcp.miro.com/', auth: 'oauth', docs: 'https://developers.miro.com/docs/miro-mcp', keywords: ['whiteboard', 'board'] },
  { id: 'lucid', name: 'Lucid', category: 'design', description: 'Search and create Lucidchart and Lucidspark documents', url: 'https://mcp.lucid.app/mcp', auth: 'oauth', docs: 'https://help.lucid.co/hc/en-us/articles/42578801807508', keywords: ['lucidchart', 'diagram'] },

  // Developer
  { id: 'sentry', name: 'Sentry', category: 'developer', description: 'Errors, stack traces and releases to debug from', url: 'https://mcp.sentry.dev/mcp', auth: 'oauth', docs: 'https://docs.sentry.io/product/sentry-mcp/', keywords: ['error', 'crash'] },
  { id: 'gitlab', name: 'GitLab', category: 'developer', description: 'Issues, merge requests and pipelines', url: 'https://gitlab.com/api/v4/mcp', auth: 'oauth', docs: 'https://docs.gitlab.com/user/gitlab_duo/model_context_protocol/mcp_server/', keywords: ['merge request', 'pipeline'] },
  { id: 'vercel', name: 'Vercel', category: 'developer', description: 'Projects, deployments and build logs', url: 'https://mcp.vercel.com', auth: 'oauth', docs: 'https://vercel.com/docs/mcp/vercel-mcp', keywords: ['deploy', 'deployment'] },
  { id: 'netlify', name: 'Netlify', category: 'developer', description: 'Create, deploy and manage sites', url: 'https://netlify-mcp.netlify.app/mcp', auth: 'oauth', docs: 'https://docs.netlify.com/build/build-with-ai/netlify-mcp-server/', keywords: ['deploy'] },
  { id: 'supabase', name: 'Supabase', category: 'developer', description: 'Projects, SQL, migrations, edge functions and logs', url: 'https://mcp.supabase.com/mcp', auth: 'oauth', docs: 'https://supabase.com/docs/guides/getting-started/mcp', keywords: ['postgres', 'database'] },
  { id: 'neon', name: 'Neon', category: 'developer', description: 'Serverless Postgres: branches, queries and migrations', url: 'https://mcp.neon.tech/mcp', auth: 'oauth', docs: 'https://neon.com/docs/ai/neon-mcp-server', keywords: ['postgres', 'database'] },
  { id: 'prisma', name: 'Prisma Postgres', category: 'developer', description: 'Create and manage Prisma Postgres databases', url: 'https://mcp.prisma.io/mcp', auth: 'oauth', docs: 'https://www.prisma.io/docs/postgres/integrations/mcp-server', keywords: ['database'] },
  { id: 'buildkite', name: 'Buildkite', category: 'developer', description: 'Pipelines, builds, jobs and logs', url: 'https://mcp.buildkite.com/mcp', auth: 'oauth', docs: 'https://buildkite.com/docs/apis/mcp-server', keywords: ['ci', 'build'] },
  { id: 'pulumi', name: 'Pulumi', category: 'developer', description: 'Stacks, resources and infrastructure as code', url: 'https://mcp.ai.pulumi.com/mcp', auth: 'oauth', docs: 'https://www.pulumi.com/docs/iac/guides/ai-integration/mcp-server/', keywords: ['infrastructure'] },
  { id: 'semgrep', name: 'Semgrep', category: 'developer', description: 'Scan code for security issues and review findings', url: 'https://mcp.semgrep.ai/mcp', auth: 'oauth', docs: 'https://semgrep.dev/docs/mcp', keywords: ['security', 'scan'] },
  { id: 'stytch', name: 'Stytch', category: 'developer', description: 'Manage Stytch projects, settings and API keys', url: 'https://mcp.stytch.dev/mcp', auth: 'oauth', docs: 'https://stytch.com/docs/workspace-management/stytch-mcp', keywords: ['auth'] },
  { id: 'huggingface', name: 'Hugging Face', category: 'developer', description: 'Search models, datasets, Spaces and papers', url: 'https://huggingface.co/mcp', auth: 'oauth', docs: 'https://huggingface.co/settings/mcp', keywords: ['model', 'dataset'] },
  { id: 'apify', name: 'Apify', category: 'developer', description: 'Run scrapers and actors, then read their results', url: 'https://mcp.apify.com', auth: 'oauth', docs: 'https://docs.apify.com/platform/integrations/mcp', keywords: ['scrape', 'crawl'] },
  { id: 'sanity', name: 'Sanity', category: 'developer', description: 'Query and edit content in your Sanity projects', url: 'https://mcp.sanity.io', auth: 'oauth', docs: 'https://www.sanity.io/docs/compute-and-ai/mcp-server', keywords: ['cms', 'content'] },

  // Cloud
  cf('bindings', 'Workers', 'Build Workers with KV, R2, D1 and other bindings'),
  cf('builds', 'Workers Builds', 'Builds and their logs for your Workers'),
  cf('observability', 'Observability', 'Query Worker logs and analytics to debug'),
  cf('logs', 'Logpush', 'Logpush jobs and their health'),
  cf('ai-gateway', 'AI Gateway', 'Search AI Gateway logs, prompts and responses'),
  cf('autorag', 'AI Search', 'Search your AI Search (AutoRAG) indexes'),
  cf('browser', 'Browser Rendering', 'Fetch pages, screenshots and markdown from the web'),
  cf('containers', 'Containers', 'Run code in a sandboxed container'),
  cf('dns-analytics', 'DNS Analytics', 'DNS performance and configuration for your zones'),
  cf('radar', 'Radar', 'Internet traffic trends, outages and URL scans'),
  cf('graphql', 'GraphQL', 'Query Cloudflare analytics through the GraphQL API'),
  cf('auditlogs', 'Audit Logs', 'Who changed what in your Cloudflare account'),

  // Analytics
  { id: 'posthog', name: 'PostHog', category: 'analytics', description: 'Insights, feature flags, experiments and errors', url: 'https://mcp.posthog.com/mcp', auth: 'oauth', docs: 'https://posthog.com/docs/model-context-protocol', keywords: ['analytics', 'feature flag'] },
  { id: 'axiom', name: 'Axiom', category: 'analytics', description: 'Query logs, traces and events with APL', url: 'https://mcp.axiom.co/mcp', auth: 'oauth', docs: 'https://axiom.co/docs/console/intelligence/mcp-server', keywords: ['logs'] },
  { id: 'honeycomb', name: 'Honeycomb', category: 'analytics', description: 'Query traces, SLOs and triggers', url: 'https://mcp.honeycomb.io/mcp', auth: 'oauth', docs: 'https://docs.honeycomb.io/integrations/mcp/', keywords: ['traces', 'observability'] },

  // Customers
  { id: 'intercom', name: 'Intercom', category: 'customers', description: 'Search conversations, contacts and tickets', url: 'https://mcp.intercom.com/mcp', auth: 'oauth', docs: 'https://developers.intercom.com/docs/guides/mcp', keywords: ['support', 'conversation'] },
  { id: 'attio', name: 'Attio', category: 'customers', description: 'CRM records, lists, notes and tasks', url: 'https://mcp.attio.com/mcp', auth: 'oauth', docs: 'https://docs.attio.com/mcp/overview', keywords: ['crm'] },
  { id: 'close', name: 'Close', category: 'customers', description: 'Leads, contacts, opportunities and activities', url: 'https://mcp.close.com/mcp', auth: 'oauth', docs: 'https://help.close.com/docs/mcp-server', keywords: ['crm', 'sales', 'close.com', 'close crm'] },

  // Payments
  { id: 'stripe', name: 'Stripe', category: 'payments', description: 'Customers, payments, subscriptions and docs', url: 'https://mcp.stripe.com', auth: 'oauth', docs: 'https://docs.stripe.com/mcp', keywords: ['payment', 'billing', 'invoice'] },
  { id: 'paypal', name: 'PayPal', category: 'payments', description: 'Invoices, orders, disputes and transactions', url: 'https://mcp.paypal.com/mcp', auth: 'oauth', docs: 'https://developer.paypal.com/tools/mcp-server/', keywords: ['payment', 'invoice'] },
  { id: 'square', name: 'Square', category: 'payments', description: 'Payments, catalog, orders and customers', url: 'https://mcp.squareup.com/mcp', auth: 'oauth', docs: 'https://developer.squareup.com/docs/mcp', keywords: ['payment', 'pos', 'squareup', 'square pos', 'square payments'] },
  { id: 'plaid', name: 'Plaid', category: 'payments', description: 'Plaid integration health, items and usage', url: 'https://api.dashboard.plaid.com/mcp', auth: 'oauth', docs: 'https://plaid.com/docs/resources/mcp/', keywords: ['bank'] },
  { id: 'mercury', name: 'Mercury', category: 'payments', description: 'Bank accounts, transactions and payments', url: 'https://mcp.mercury.com/mcp', auth: 'oauth', docs: 'https://docs.mercury.com/docs/mcp', keywords: ['bank', 'transaction', 'mercury bank', 'mercury account'] },

  // Websites
  { id: 'webflow', name: 'Webflow', category: 'websites', description: 'Sites, pages and CMS collections', url: 'https://mcp.webflow.com/mcp', auth: 'oauth', docs: 'https://developers.webflow.com/mcp/reference/overview', keywords: ['cms', 'website'] },
  { id: 'wix', name: 'Wix', category: 'websites', description: 'Build and manage Wix sites, stores and bookings', url: 'https://mcp.wix.com/mcp', auth: 'oauth', docs: 'https://dev.wix.com/docs/sdk/articles/use-the-wix-mcp/about-the-wix-mcp', keywords: ['website'] },

  // Automation
  { id: 'zapier', name: 'Zapier', category: 'automation', description: 'Run actions in the 8,000+ apps you set up in Zapier', url: 'https://mcp.zapier.com/api/mcp/mcp', auth: 'oauth', docs: 'https://zapier.com/mcp', keywords: ['gmail', 'slack', 'sheets', 'calendar', 'automation'] },

  // Reference (public, nothing to sign in to)
  { id: 'deepwiki', name: 'DeepWiki', category: 'reference', description: 'Ask questions about any public GitHub repository', url: 'https://mcp.deepwiki.com/mcp', auth: 'none', docs: 'https://docs.devin.ai/work-with-devin/deepwiki-mcp', keywords: ['github', 'repository'] },
  { id: 'context7', name: 'Context7', category: 'reference', description: 'Up-to-date docs and code examples for libraries', url: 'https://mcp.context7.com/mcp', auth: 'none', docs: 'https://context7.com/docs', keywords: ['docs', 'library'] },
  { id: 'microsoft_learn', name: 'Microsoft Learn', category: 'reference', description: 'Official Microsoft and Azure documentation', url: 'https://learn.microsoft.com/api/mcp', auth: 'none', docs: 'https://learn.microsoft.com/training/support/mcp', keywords: ['azure', 'dotnet', 'microsoft'] },
  { id: 'aws_knowledge', name: 'AWS Knowledge', category: 'reference', description: 'AWS documentation, guidance and API references', url: 'https://knowledge-mcp.global.api.aws', auth: 'none', docs: 'https://awslabs.github.io/mcp/servers/aws-knowledge-mcp-server', keywords: ['aws', 'amazon'] },
  { id: 'cloudflare_docs', name: 'Cloudflare Docs', category: 'reference', description: 'Search Cloudflare developer documentation', url: 'https://docs.mcp.cloudflare.com/mcp', auth: 'none', docs: 'https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-for-cloudflare/', keywords: ['cloudflare'] },
  { id: 'exa', name: 'Exa', category: 'reference', description: 'Web search and page contents built for agents', url: 'https://mcp.exa.ai/mcp', auth: 'none', docs: 'https://docs.exa.ai/reference/exa-mcp', keywords: ['search', 'web', 'exa.ai', 'exa search'] }
]

export function connectorById(id: string, custom: ConnectorDef[] = []): ConnectorDef | undefined {
  return CONNECTORS.find((c) => c.id === id) ?? custom.find((c) => c.id === id)
}

/** A safe MCP server name from a display name ("My API" → "my_api"). */
export function connectorSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'custom'
  )
}

export type ConnectorStatus = 'disconnected' | 'connecting' | 'connected' | 'expired' | 'error'

/** What the renderer sees about one connector. Tokens never leave the main process. */
export interface ConnectorState {
  id: string
  status: ConnectorStatus
  /** Agents can use it in chats (a connected connector can be switched off). */
  enabled: boolean
  tools?: string[]
  /** The server's own name for itself, from initialize. */
  server?: string
  connectedAt?: number
  error?: string
}

export interface ConnectorsSnapshot {
  states: Record<string, ConnectorState>
  custom: ConnectorDef[]
}

/** Connectors a request names, by name, id or keyword (for routing and instructions). */
export function connectorsMentioned(text: string, defs: ConnectorDef[]): ConnectorDef[] {
  const t = ` ${text.toLowerCase()} `
  const has = (w: string) => new RegExp(`[^a-z0-9]${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^a-z0-9]`).test(t)
  return defs.filter((d) => {
    const first = d.name.split(/[ .&]/)[0]
    const words = [...(d.keywords ?? []).filter((k) => !GENERIC.has(k))]
    // Names that are everyday words ("close", "square") only count with the service's domain or a qualifier.
    if (!COMMON_NAMES.has(first.toLowerCase())) words.push(d.name, d.id.replace(/_/g, ' '), ...(first.length > 3 ? [first] : []))
    return words.some(has)
  })
}

const COMMON_NAMES = new Set(['close', 'square', 'jam', 'mercury', 'linear', 'exa'])

/** Keywords too common to pick a connector on their own. */
const GENERIC = new Set(['issue', 'ticket', 'page', 'wiki', 'base', 'spreadsheet', 'meeting', 'transcript', 'board', 'whiteboard', 'diagram', 'error', 'crash', 'deploy', 'deployment', 'database', 'postgres', 'build', 'infrastructure', 'security', 'scan', 'auth', 'model', 'dataset', 'scrape', 'crawl', 'content', 'analytics', 'logs', 'traces', 'observability', 'support', 'conversation', 'sales', 'payment', 'billing', 'invoice', 'bank', 'transaction', 'website', 'automation', 'docs', 'library', 'search', 'web', 'repository', 'github', 'todo', 'feature flag', 'merge request', 'pipeline', 'bug report', 'workers', 'cms', 'crm', 'ci', 'pos', 'gmail', 'slack', 'sheets', 'calendar'])

/**
 * Which connected apps to load for a run. Every tool definition costs context on every turn, so
 * an agent that loads all its tools up front gets only the apps the chat is about once there are
 * more than a few. An agent that loads MCP tools on demand (Claude Code's tool search) gets all.
 */
export function scopeConnectors<T extends { id: string }>(connected: T[], recentText: string, defs: ConnectorDef[], onDemand: boolean, max = 4): T[] {
  if (onDemand || connected.length <= max) return connected
  const named = new Set(connectorsMentioned(recentText, defs.filter((d) => connected.some((c) => c.id === d.id))).map((d) => d.id))
  return connected.filter((c) => named.has(c.id))
}
