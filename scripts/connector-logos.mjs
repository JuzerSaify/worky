// Builds src/renderer/src/features/connectors/logos.ts: one real brand mark per connector.
// Sources, in order: @thesvg/icons (MIT), @iconify-json/logos (CC0) and scripts/logos/*.svg
// (marks taken from the services' own sites for brands neither package has).
// Run with: node scripts/connector-logos.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

// Connector id (or id prefix) → [source, name, variant?, tint?]. Variants are picked so each mark
// is the brand's symbol (not a wordmark) and reads on a white tile.
const MAP = {
  linear: ['thesvg', 'linear'],
  atlassian: ['thesvg', 'atlassian'],
  monday: ['iconify', 'monday-icon'],
  clickup: ['thesvg', 'clickup'],
  todoist: ['thesvg', 'todoist'],
  jam: ['file', 'jam'],
  notion: ['thesvg', 'notion'],
  airtable: ['thesvg', 'airtable'],
  granola: ['thesvg', 'granola'],
  fireflies: ['file', 'fireflies'],
  canva: ['thesvg', 'canva'],
  miro: ['thesvg', 'miro'],
  lucid: ['thesvg', 'lucid'],
  sentry: ['thesvg', 'sentry'],
  gitlab: ['thesvg', 'gitlab'],
  vercel: ['thesvg', 'vercel', 'light'],
  netlify: ['thesvg', 'netlify'],
  supabase: ['thesvg', 'supabase'],
  neon: ['thesvg', 'neon'],
  prisma: ['thesvg', 'prisma', 'light'],
  buildkite: ['thesvg', 'buildkite'],
  pulumi: ['thesvg', 'pulumi'],
  semgrep: ['file', 'semgrep'],
  stytch: ['thesvg', 'stytch'],
  huggingface: ['thesvg', 'hugging-face'],
  apify: ['iconify', 'apify-icon'],
  sanity: ['thesvg', 'sanity', 'light'],
  cloudflare: ['thesvg', 'cloudflare'],
  posthog: ['thesvg', 'posthog'],
  axiom: ['thesvg', 'axiom'],
  honeycomb: ['thesvg', 'honeycomb', 'wordmark'],
  intercom: ['thesvg', 'intercom'],
  attio: ['thesvg', 'attio'],
  close: ['iconify', 'close'],
  stripe: ['thesvg', 'stripe', 'mono', '#635BFF'],
  paypal: ['thesvg', 'paypal'],
  square: ['thesvg', 'square'],
  plaid: ['thesvg', 'plaid'],
  mercury: ['file', 'mercury'],
  webflow: ['thesvg', 'webflow'],
  wix: ['thesvg', 'wix'],
  zapier: ['iconify', 'zapier-icon'],
  deepwiki: ['file', 'deepwiki'],
  context7: ['thesvg', 'context7'],
  microsoft_learn: ['thesvg', 'microsoft'],
  aws_knowledge: ['thesvg', 'aws'],
  exa: ['thesvg', 'exa'],
  // Apps people connect to their agents directly (shown as "app:<id>").
  gmail: ['thesvg', 'gmail'],
  google_drive: ['thesvg', 'google-drive'],
  google_calendar: ['thesvg', 'google-calendar'],
  google_docs: ['thesvg', 'google-docs'],
  google_sheets: ['thesvg', 'google-sheets'],
  google_maps: ['thesvg', 'google-maps'],
  slack: ['thesvg', 'slack'],
  github: ['thesvg', 'github', 'light'],
  figma: ['thesvg', 'figma'],
  asana: ['thesvg', 'asana'],
  hubspot: ['thesvg', 'hubspot'],
  box: ['thesvg', 'box'],
  dropbox: ['thesvg', 'dropbox'],
  zoom: ['thesvg', 'zoom'],
  outlook: ['thesvg', 'microsoft-outlook'],
  teams: ['thesvg', 'microsoft-teams'],
  discord: ['thesvg', 'discord'],
  jira: ['thesvg', 'jira'],
  confluence: ['thesvg', 'confluence'],
  trello: ['thesvg', 'trello'],
  shopify: ['thesvg', 'shopify'],
  salesforce: ['thesvg', 'salesforce'],
  firecrawl: ['thesvg', 'firecrawl'],
  namecheap: ['thesvg', 'namecheap'],
  krea: ['thesvg', 'krea', 'light'],
  youtube: ['thesvg', 'youtube'],
  playwright: ['thesvg', 'playwright'],
  postgres: ['thesvg', 'postgresql'],
  mongodb: ['thesvg', 'mongodb'],
  docker: ['thesvg', 'docker']
}

function fromThesvg(name, variant) {
  const file = join(root, 'node_modules', '@thesvg', 'icons', 'dist', `${name}.js`)
  const text = readFileSync(file, 'utf8')
  const pick = (v) => text.match(new RegExp(`"${v}": \`([\\s\\S]*?)\`,?\\n`))?.[1]
  // Full colour first; the light variant is the one made for light backgrounds.
  return (variant && pick(variant)) ?? pick('default') ?? pick('color') ?? pick('light') ?? pick('mono')
}

function fromIconify(name) {
  const set = JSON.parse(readFileSync(join(root, 'node_modules', '@iconify-json', 'logos', 'icons.json'), 'utf8'))
  const icon = set.icons[name]
  if (!icon) return undefined
  const w = icon.width ?? set.width ?? 256
  const h = icon.height ?? set.height ?? 256
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${icon.body}</svg>`
}

function fromFile(name) {
  const p = join(root, 'scripts', 'logos', `${name}.svg`)
  return existsSync(p) ? readFileSync(p, 'utf8') : undefined
}

/** Strip what an <img> ignores anyway and anything that isn't drawing. */
function clean(svg) {
  return svg
    .replace(/<\?xml[^>]*>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+="[^"]*"/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/> </g, '><')
    .trim()
}

const out = {}
const missing = []
for (const [id, [source, name, variant, tint]] of Object.entries(MAP)) {
  const svg = source === 'thesvg' ? fromThesvg(name, variant) : source === 'iconify' ? fromIconify(name) : fromFile(name)
  if (svg && /<svg[\s>]/.test(svg)) {
    let s = clean(svg)
    // A one-colour mark drawn with currentColor gets the brand colour (an <img> has no CSS color).
    if (tint) s = s.replace(/currentColor/gi, tint).replace('<svg', `<svg fill="${tint}"`)
    if (!/xmlns=/.test(s)) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
    out[id] = s
  } else missing.push(id)
}

const body = Object.entries(out)
  .map(([id, svg]) => `  ${/^[a-z_]+$/.test(id) ? id : JSON.stringify(id)}: ${JSON.stringify(svg)}`)
  .join(',\n')
writeFileSync(
  join(root, 'src/renderer/src/features/connectors/logos.ts'),
  `// Generated by scripts/connector-logos.mjs. Do not edit by hand.\n// Brand marks from @thesvg/icons (MIT), @iconify-json/logos (CC0) and the services' own sites.\n// Trademarks belong to their owners and appear only to identify each service.\n\nexport const LOGOS: Record<string, string> = {\n${body}\n}\n`
)
console.log(`${Object.keys(out).length} logos written${missing.length ? `; missing: ${missing.join(', ')}` : ''}`)
