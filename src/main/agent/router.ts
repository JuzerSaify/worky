import { EFFORT_META, PROVIDERS, clampEffort } from '@shared/providers'
import { wantsComputer } from '@shared/computer'
import type { EffortLevel, ProviderId, RunPlan, RunRequest, Settings, TaskCategory, WorkMode } from '@shared/types'

/**
 * The Worky super-agent's routing brain. It reads the task, decides what kind of work it is,
 * how hard it is, which of the user's subscribed agents is the best fit, and how much
 * reasoning effort to spend — so people get great results without tuning knobs.
 */

interface Classification {
  category: TaskCategory
  score: number
  signals: string[]
  /** No keyword decided the category (it's the mode's default or a short question). */
  fallback: boolean
}

/**
 * Short replies that continue the previous turn ("yes, do it", "continue", "now the second one").
 * They carry no task words of their own, so classifying them afresh would drop a big refactor to
 * low effort or take the browser away from a browser task halfway through.
 */
const FOLLOW_UP =
  /^\s*(yes|yeah|yep|yup|ok(ay)?|sure|alright|go( ahead| on)?|do it|do that|do (both|all|this|these|those)|continue|proceed|keep going|carry on|next|again|retry|try again|one more|sounds good|looks good|lgtm|perfect|great|nice|cool|thanks?|thank you|please|now|also|and|then|same|ship it|that works|approved?|confirm(ed)?|fix (it|that|them|those|both)|finish( it)?|complete it|resume|undo|revert( it)?|the (first|second|third|last|other) one|option \w+|\d+)\b/i

export function isFollowUp(prompt: string, cls: Pick<Classification, 'fallback' | 'category'>): boolean {
  const p = prompt.trim()
  if (p.length > 200 || cls.category === 'browser' || cls.category === 'computer' || cls.category === 'architecture') return false
  return cls.fallback || FOLLOW_UP.test(p)
}

const RX = {
  // Full URLs, www hosts, and bare domains on common TLDs ("open github.com"), but not file
  // names like app.ts or package.json.
  url: /\bhttps?:\/\/\S+|\bwww\.\S+\.\w{2,}|\b(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|ai|app|co|gov|edu|me|so|sh|xyz|tech|cloud|news|shop|site|store|in|uk|de|fr|jp|ca|au|us|es|nl|br|ch|se|pk|ae|sg)\b(?:\/\S*)?/i,
  browser:
    /\b(browse|browser|website|web ?page|open (the )?(site|page|url)|click|fill (in |out )?(the )?form|log ?in to|sign ?in to|scrape|navigate to|go to \w+\.\w+|book (a|an|the)|add to cart|screenshot of)\b/i,
  // A site people use in the browser, near something to do there ("play lofi on youtube").
  site: /\b(youtube|google|gmail|amazon|flipkart|ebay|walmart|etsy|aliexpress|twitter|x\.com|linkedin|facebook|instagram|reddit|tiktok|pinterest|github|gitlab|stack ?overflow|netflix|spotify|soundcloud|twitch|wikipedia|google maps|maps|google flights|flights?|hotels?|airbnb|booking\.com|expedia|skyscanner|uber|lyft|doordash|ubereats|swiggy|zomato|instacart|whatsapp web|telegram web|outlook|yahoo|duckduckgo|bing|product ?hunt|hacker ?news|medium|substack|canva|figma|notion|trello|shopify|stripe dashboard|vercel dashboard|chatgpt|perplexity)\b/i,
  act: /\b(open|go to|goto|visit|navigate|search|look up|lookup|find|browse|play|watch|listen|check|log ?in|sign ?in|sign ?up|book|order|buy|shop|purchase|add|post|tweet|message|reply|comment|like|follow|subscribe|apply|download|upload|reserve|compare prices|track)\b/i,
  research:
    /\b(research|compare|comparison|find out|look up|latest|news|market|competitors?|sources|cite|investigate|what is the best|pros and cons|summari[sz]e (this|the) (article|paper|page|video))\b/i,
  writing:
    /\b(write|draft|email|letter|essay|blog|post|report|proposal|rewrite|proofread|translate|tone|copy ?writing|cover letter|resume|cv|tweet|linkedin|press release|memo|meeting notes)\b/i,
  files:
    /\b(organi[sz]e|rename|folders?|my files|downloads|desktop|spreadsheet|csv|excel|xlsx|pdf|docx|slides|pptx|move (the |my |these )?files|clean ?up (my|the) (downloads|desktop|folder)|dedupe|invoices?|receipts?)\b/i,
  debug:
    /\b(bug|error|exception|stack ?trace|traceback|fails?|failing|failed|crash(es|ing)?|broken|doesn'?t work|not working|regression|flaky|undefined is not|segfault|panic|fix (the|this|my))\b/i,
  architecture:
    /\b(architect(ure)?|system design|design (the|a) system|refactor|migrat(e|ion)|restructure|monorepo|scal(e|ability)|across the (code ?base|repo)|entire (app|code ?base|project)|whole (app|code ?base|project)|from scratch|rewrite (the|it) in|framework upgrade|performance audit|security audit)\b/i,
  code:
    /\b(code|function|class|component|api|endpoint|unit tests?|test suite|build|compile|typescript|javascript|python|rust|golang|java|kotlin|swift|react|vue|svelte|next\.?js|node|django|flask|sql|schema|implement|feature|repo(sitory)?|commit|pull request|lint|cli|script|regex|dockerfile|ci)\b|\.(tsx?|jsx?|py|go|rs|java|kt|swift|cs|cpp|c|h|rb|php|css|scss|html|json|ya?ml|toml|sql|sh)\b/i,
  intense:
    /\b(carefully|thorough(ly)?|deep(ly)?|complex|production|robust|perfect(ly)?|comprehensive|end[- ]to[- ]end|full[- ]stack|complete|enterprise|bullet ?proof|optimi[sz]e)\b/i,
  light: /\b(quick(ly)?|simple|just|tiny|small|typo|one[- ]liner|briefly|short)\b/i,
  steps: /(\bthen\b|\bafter that\b|\bnext,|\bfinally\b|^\s*(\d+[.)]|[-*•])\s)/gim
}

export function classify(prompt: string, mode: WorkMode): Classification {
  const p = prompt.trim()
  const signals: string[] = []
  const has = (k: keyof typeof RX) => RX[k].test(p)

  let category: TaskCategory
  let fallback = false
  // "Refactor this function" is everyday code; architecture means the whole system.
  const smallScope = /\b(this|the|a|one|my) (function|method|file|component|class|hook|line|test|loop|query|module)\b/i.test(p)
  const bigScope = /\b(architect(ure)?|system design|monorepo|scal(e|ability)|across the|entire|whole|from scratch|migrat(e|ion))\b/i.test(p)
  if (wantsComputer(p)) category = 'computer'
  else if (has('url') || has('browser') || (has('site') && has('act') && !has('debug'))) category = 'browser'
  else if (has('architecture') && (bigScope || !smallScope)) category = 'architecture'
  else if (has('debug') && (has('code') || mode === 'code')) category = 'debug'
  else if (has('code')) category = 'code'
  else if (has('files')) category = 'files'
  else if (has('research')) category = 'research'
  else if (has('writing')) category = 'writing'
  else if (has('architecture')) category = 'code'
  else if (p.length < 90 && /\?\s*$/.test(p) && !(mode === 'code' && /\b(this|the|my|our) (repo|project|code ?base|app|codebase)\b/i.test(p))) (category = 'quick'), (fallback = true)
  else if (/\b(this|the|my|our) (repo|project|code ?base|codebase)\b/i.test(p)) category = 'code'
  else (category = mode === 'code' ? 'code' : 'writing'), (fallback = true)

  const base: Record<TaskCategory, number> = {
    quick: 0,
    writing: 2,
    files: 2,
    research: 3,
    browser: 3,
    computer: 4,
    code: 3,
    debug: 4,
    architecture: 6
  }
  let score = base[category]
  signals.push(category)

  if (p.length > 280) {
    score += 1
    signals.push('detailed brief')
  }
  if (p.length > 1200) {
    score += 1
    signals.push('long spec')
  }
  const steps = p.match(RX.steps)?.length ?? 0
  if (steps >= 2) {
    score += 1
    signals.push('multi-step')
  }
  if (has('intense')) {
    score += 1
    signals.push('quality bar')
  }
  if (has('light')) {
    score -= 2
    signals.push('light touch')
  }
  return { category, score: Math.max(0, Math.min(10, score)), signals, fallback }
}

const EFFORT_ORDER: EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max']
const atLeast = (a: EffortLevel, b: EffortLevel): EffortLevel => (EFFORT_ORDER.indexOf(a) >= EFFORT_ORDER.indexOf(b) ? a : b)

export function effortForScore(score: number): EffortLevel {
  if (score <= 1) return 'low'
  if (score <= 3) return 'medium'
  if (score <= 5) return 'high'
  return 'xhigh' // Auto never burns "max"; users can pick it explicitly.
}

/** Which subscribed agent is strongest for each kind of work, best first. */
const RANKING: Record<TaskCategory, ProviderId[]> = {
  // DeepSeek is pay-per-token: the plans people already pay for come first for heavy work, and
  // DeepSeek takes quick questions and writing, where it's fast and costs almost nothing.
  code: ['claude', 'codex', 'opencode', 'agy', 'deepseek'],
  debug: ['codex', 'claude', 'opencode', 'agy', 'deepseek'],
  architecture: ['claude', 'codex', 'agy', 'opencode', 'deepseek'],
  research: ['agy', 'claude', 'deepseek', 'codex', 'opencode'],
  browser: ['claude', 'codex', 'opencode', 'deepseek', 'agy'],
  // Computer use needs an agent that can call Worky's tools and see screenshots.
  computer: ['claude', 'codex', 'opencode', 'deepseek', 'agy'],
  writing: ['claude', 'deepseek', 'agy', 'codex', 'opencode'],
  files: ['claude', 'codex', 'opencode', 'deepseek', 'agy'],
  quick: ['deepseek', 'agy', 'claude', 'codex', 'opencode']
}

const WHY: Record<TaskCategory, string> = {
  code: 'strong at multi-file implementation',
  debug: 'precise at reproducing and fixing bugs',
  architecture: 'best at large-scale design and refactors',
  research: 'fast with very large context',
  browser: 'can drive the Worky browser',
  computer: 'can see your screen and use the mouse and keyboard',
  writing: 'excellent long-form writing',
  files: 'reliable with file and document work',
  quick: 'quickest for short answers'
}

const CATEGORY_LABEL: Record<TaskCategory, string> = {
  quick: 'Quick question',
  code: 'Coding task',
  debug: 'Debugging task',
  architecture: 'Architecture task',
  research: 'Research task',
  browser: 'Browser task',
  computer: 'Computer task',
  writing: 'Writing task',
  files: 'Files & documents'
}

/** Agents whose models can't look at images. */
const NO_VISION: ProviderId[] = ['deepseek']

/** Agents that can do this kind of work at all: the browser needs Worky's tools; the computer needs them and eyes. */
export function canDo(p: ProviderId, category: TaskCategory): boolean {
  if (category === 'browser') return PROVIDERS[p].supportsBrowserTools
  if (category === 'computer') return PROVIDERS[p].supportsBrowserTools && !NO_VISION.includes(p)
  return true
}

/**
 * The model Auto picks inside an agent, or undefined for the agent's own default. Only for agents
 * whose model names are stable aliases (Claude Code resolves them to the newest version).
 */
export function modelTier(provider: ProviderId, category: TaskCategory, effort: EffortLevel): string | undefined {
  if (provider !== 'claude') return undefined
  if (category === 'quick' && effort === 'low') return 'haiku'
  if (category === 'architecture' || effort === 'xhigh' || effort === 'max') return 'opus'
  return undefined
}

export function rankProviders(category: TaskCategory, available: ProviderId[]): ProviderId[] {
  return RANKING[category].filter((p) => available.includes(p))
}

export type EffortsFor = (provider: ProviderId, model: string) => EffortLevel[]

/** Plan usage at which Worky stops choosing an agent on its own. */
export const HOT = 90

export function planRun(
  req: RunRequest,
  settings: Settings,
  available: ProviderId[],
  exclude: ProviderId[] = [],
  effortsFor: EffortsFor = (p) => PROVIDERS[p].efforts,
  needs: {
    connectors?: boolean
    pressure?: (p: ProviderId) => number
    /** A local model for quick questions on Auto, and the agents that can run it. */
    local?: { model: string; label: string; agents: ProviderId[] }
    /** The local server isn't answering: use the agents' own models. */
    noLocal?: boolean
    /** An agent that failed on this kind of work in the last little while: Auto tries others first. */
    failed?: (p: ProviderId, category: TaskCategory) => boolean
    /** Auto may pick a lighter or stronger model inside an agent (off after a model was refused). */
    tierModels?: boolean
  } = {}
): RunPlan | null {
  const pool = available.filter((p) => !exclude.includes(p))
  if (pool.length === 0) return null
  // Connectors are MCP servers; when the request names one, Worky's own choice is an agent that can use them.
  const mcpPool = needs.connectors ? pool.filter((p) => PROVIDERS[p].supportsBrowserTools) : pool
  // An agent at 90%+ of its plan limit is only Worky's choice when nothing else can take the task,
  // so a long run doesn't stop halfway on a limit.
  const heat = (p: ProviderId) => needs.pressure?.(p) ?? 0
  // An agent that can't see images is a poor pick for a message with images attached.
  const seeing = req.images?.length ? mcpPool.filter((p) => !NO_VISION.includes(p)) : mcpPool
  const base = seeing.length ? seeing : mcpPool
  const roomy = (base.length ? base : pool).filter((p) => heat(p) < HOT)
  const autoPool = roomy.length ? roomy : base.length ? base : pool
  const hot = pool.filter((p) => heat(p) >= HOT && !autoPool.includes(p))

  const mode = req.workMode ?? settings.workMode
  const cls = classify(req.prompt, mode)
  // A follow-up continues the previous turn's work: same kind of task, at least the same effort,
  // and the browser stays attached when that turn had it.
  const prev = req.lastPlan
  const followUp = Boolean(prev) && isFollowUp(req.prompt, cls)
  if (followUp && prev) {
    const own = cls.category
    cls.category = prev.category
    cls.signals = [prev.category, 'follow-up', ...cls.signals.filter((s) => s !== own)]
  }
  const requested = req.provider ?? settings.defaultProvider
  const effortMode = req.effort ?? settings.effort

  let provider: ProviderId
  let why: string
  // Antigravity can't drive the Worky browser yet, and computer use also needs a model that sees
  // screenshots, so those tasks go to an agent that can do them.
  const special = cls.category === 'browser' || cls.category === 'computer'
  const capablePool = special ? pool.filter((p) => canDo(p, cls.category)) : []
  if (requested !== 'auto' && pool.includes(requested) && !(capablePool.length && !canDo(requested, cls.category))) {
    provider = requested
    why = 'your pick'
  } else if (requested !== 'auto' && pool.includes(requested) && capablePool.length) {
    const heatOk = capablePool.filter((p) => (needs.pressure?.(p) ?? 0) < HOT)
    provider = rankProviders(cls.category, heatOk.length ? heatOk : capablePool)[0] ?? capablePool[0]
    why = `${PROVIDERS[requested].name} can't ${cls.category === 'computer' ? 'use your computer' : 'use the Worky browser'}, so ${PROVIDERS[provider].name} is doing this one`
  } else if (req.lastProvider && autoPool.includes(req.lastProvider) && !(special && !canDo(req.lastProvider, cls.category))) {
    provider = req.lastProvider
    why = 'continuing the same conversation'
  } else {
    const capableAuto = special ? autoPool.filter((p) => canDo(p, cls.category)) : autoPool
    const ranked = rankProviders(cls.category, capableAuto.length ? capableAuto : autoPool)
    // Agents that just failed at this kind of work go to the back of the line.
    const fresh = needs.failed ? ranked.filter((p) => !needs.failed!(p, cls.category)) : ranked
    provider = fresh[0] ?? ranked[0] ?? autoPool[0]
    why = needs.connectors && mcpPool.length < pool.length ? 'it can use your connected apps' : WHY[cls.category]
    const all = rankProviders(cls.category, pool)
    const skipped = req.lastProvider && hot.includes(req.lastProvider) ? req.lastProvider : hot.find((p) => all.indexOf(p) < all.indexOf(provider))
    if (skipped) why += ` (${PROVIDERS[skipped].name} is at ${Math.round(heat(skipped))}% of its plan limit)`
    else if (fresh[0] && ranked[0] && fresh[0] !== ranked[0]) why += ` (${PROVIDERS[ranked[0]].name} just failed at this)`
    if (req.images?.length && seeing.length < mcpPool.length) why += ', and it can see your images'
    if (requested !== 'auto') why = `${WHY[cls.category]} (${PROVIDERS[requested].name} isn't available)`
  }

  const desired = effortMode === 'auto' ? (followUp && prev ? atLeast(prev.effort === 'max' ? 'xhigh' : prev.effort, effortForScore(cls.score)) : effortForScore(cls.score)) : effortMode
  // Clamp to what the chosen model accepts; a model that sets its own effort keeps the request.
  const supported = effortsFor(provider, settings.providers[provider].model ?? '')
  const effort = supported.length ? clampEffort(desired, supported) : desired
  // Only attach the browser MCP server when the task plausibly needs the web: fewer tool
  // definitions in context means faster, cheaper, more focused runs.
  const needsBrowser =
    (followUp && prev?.browserTools === true) ||
    cls.category === 'browser' ||
    cls.category === 'research' ||
    // A desktop task often ends in a web page; the browser tools are quicker there.
    (cls.category === 'computer' && (RX.url.test(req.prompt) || /\b(web|site|browser|url|online|search)\b/i.test(req.prompt))) ||
    RX.site.test(req.prompt) ||
    /\b(browser|web|website|site|page|url|localhost|preview|screenshot|ui|online|search the)\b/i.test(req.prompt)
  let model = settings.providers[provider].model || undefined
  if (needs.noLocal && model?.startsWith('local:')) model = undefined
  // On Auto with the agent's default model, match the model to the task: a light one for quick
  // answers, the strongest for architecture and very hard work. A refused model falls back.
  let autoModel = false
  if (requested === 'auto' && !model && needs.tierModels !== false) {
    const tier = modelTier(provider, cls.category, effort)
    if (tier) {
      model = tier
      autoModel = true
    }
  }
  // Quick questions on Auto can go to a model on this computer: free, private, no plan usage.
  // Only for short chats with no web, apps or images, which small local models handle well.
  const quickLocal =
    requested === 'auto' &&
    !needs.noLocal &&
    needs.local &&
    cls.category === 'quick' &&
    !needsBrowser &&
    !needs.connectors &&
    !req.images?.length &&
    (req.history?.length ?? 0) <= 8
      ? needs.local.agents.find((p) => pool.includes(p))
      : undefined
  if (quickLocal) {
    provider = quickLocal
    model = needs.local!.model
    why = `answered on your computer with ${needs.local!.label}`
  }
  const browserTools = settings.browserTools && PROVIDERS[provider].supportsBrowserTools && needsBrowser
  const computerUse =
    settings.computerUse?.enabled !== false && canDo(provider, 'computer') && (cls.category === 'computer' || (followUp && prev?.computerUse === true))

  const extra = cls.signals.filter((s) => s !== cls.category)
  const effortLabel = EFFORT_META[effort].label
  const effortWhy =
    effortMode === 'auto' ? `${effortLabel} effort${extra.length ? ` — ${extra.join(', ')}` : ''}` : `${effortLabel} effort, as you set`
  return {
    provider,
    effort,
    model,
    category: cls.category,
    browserTools,
    ...(computerUse ? { computerUse } : {}),
    ...(autoModel ? { autoModel } : {}),
    reason: `${CATEGORY_LABEL[cls.category]} → ${PROVIDERS[provider].name} · ${why}. ${effortWhy}.`
  }
}
