import { wantsComputer } from '@shared/computer'
import { EFFORT_META, modelFor, thinkingFor } from '@shared/models'
import type { EffortLevel, RunPlan, RunRequest, Settings, TaskCategory, WorkMode } from '@shared/types'

/**
 * Worky's planner. It reads the task and decides what kind of work it is, how hard it is, which
 * DeepSeek model to think with, and which tools to load (the browser, the computer), so people
 * get great results without tuning knobs, and runs stay lean when a task needs few tools.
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
  return 'xhigh' // Auto never picks "max"; people can choose Heavy themselves.
}

export const CATEGORY_LABEL: Record<TaskCategory, string> = {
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

/** Whether the task plausibly needs the web: only then are the browser tools loaded. */
export function needsBrowser(prompt: string, category: TaskCategory): boolean {
  return (
    category === 'browser' ||
    (category === 'computer' && (RX.url.test(prompt) || /\b(web|site|browser|url|online)\b/i.test(prompt))) ||
    (category !== 'computer' && RX.site.test(prompt) && RX.act.test(prompt)) ||
    /\b(in the browser|worky browser|website|web ?page|localhost|log ?in to|sign ?in to|fill (in |out )?(the )?form)\b/i.test(prompt)
  )
}

/** The plan for one run: the task type, effort and model, and the tools it gets. */
export function planTask(req: RunRequest, settings: Settings): RunPlan {
  const mode = req.workMode ?? settings.workMode
  const cls = classify(req.prompt, mode)
  const prev = req.lastPlan
  const followUp = Boolean(prev) && isFollowUp(req.prompt, cls)
  if (followUp && prev) cls.category = prev.category
  const effortMode = req.effort ?? settings.effort
  const effort: EffortLevel =
    effortMode === 'auto' ? (followUp && prev ? atLeast(prev.effort === 'max' ? 'xhigh' : prev.effort, effortForScore(cls.score)) : effortForScore(cls.score)) : effortMode
  const model = modelFor(effort, settings.deepseek?.model)
  const browserTools = settings.browserTools !== false && ((followUp && prev?.browserTools === true) || needsBrowser(req.prompt, cls.category))
  const computerUse = settings.computerUse?.enabled !== false && (cls.category === 'computer' || (followUp && prev?.computerUse === true))
  const extra = cls.signals.filter((s) => s !== cls.category)
  const label = EFFORT_META[effort].label
  const why = effortMode === 'auto' ? `${label}${extra.length ? ` — ${extra.join(', ')}` : ''}` : `${label}, as you set`
  return {
    provider: 'deepseek',
    effort,
    model: model.id,
    modelLabel: model.label,
    thinking: thinkingFor(effort),
    category: cls.category,
    browserTools,
    ...(computerUse ? { computerUse } : {}),
    reason: `${followUp ? 'Continuing' : CATEGORY_LABEL[cls.category]} · ${model.label} · ${why}.`
  }
}
