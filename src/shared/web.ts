/**
 * Plain-text views of web pages and search results for the agent. Pure functions (no network),
 * so they are unit-tested and shared by the WebFetch and WebSearch tools.
 */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', reg: '®', trade: '™', middot: '·', bull: '•' }

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

function absolute(href: string, base?: string): string {
  try {
    return base ? new URL(href, base).toString() : href
  } catch {
    return href
  }
}

/** The page's title, from <title> or the first <h1>. */
export function htmlTitle(html: string): string {
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? ''
  return decodeEntities(t.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
}

/**
 * HTML → readable Markdown-ish text: the main content when the page marks it (<main>, <article>),
 * headings, list items, links as "text (url)", tables as rows; scripts, styles, navigation chrome
 * and hidden elements dropped.
 */
export function htmlToText(html: string, baseUrl?: string): string {
  let s = html
  // Prefer the page's main content when it says where that is.
  const main = /<main[\s>][\s\S]*?<\/main>/i.exec(s)?.[0] ?? /<article[\s>][\s\S]*?<\/article>/i.exec(s)?.[0]
  if (main && main.length > 400) s = main
  s = s
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|template|iframe|canvas|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(nav|footer|aside|form)[\s>][\s\S]*?<\/\1>/gi, (m) => (main ? '' : m.length > 4000 ? '' : m))
    .replace(/<[^>]+(hidden|aria-hidden="true"|display:\s*none)[^>]*>[\s\S]*?<\/[^>]+>/gi, '')
  s = s
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, n: string, t: string) => `\n\n${'#'.repeat(Number(n))} ${t.replace(/<[^>]+>/g, '').trim()}\n\n`)
    .replace(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, t: string) => {
      const text = t.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
      if (!text) return ''
      if (/^(javascript:|#)/i.test(href)) return text
      return `${text} (${absolute(decodeEntities(href), baseUrl)})`
    })
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<(br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|tr|li|ul|ol|table|blockquote|pre|header|figure|dd|dt)>/gi, '\n')
    .replace(/<(p|div|section|tr|blockquote|pre|header|figure)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
  s = decodeEntities(s)
    .replace(/[ \t\f\v ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return s
}

export interface SearchHit {
  title: string
  url: string
  snippet: string
}

function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
}

/** DuckDuckGo's HTML results page (html.duckduckgo.com). Links go through a redirect that carries the target. */
export function parseDuckDuckGo(html: string): SearchHit[] {
  const hits: SearchHit[] = []
  const blocks = html.split(/<div[^>]+class="[^"]*\bresult\b[^"]*"/i).slice(1)
  for (const b of blocks) {
    const a = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(b) ?? /<a[^>]+href="([^"]+)"[^>]+class="[^"]*result__a[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(b)
    if (!a) continue
    let url = decodeEntities(a[1])
    const uddg = /[?&]uddg=([^&]+)/.exec(url)?.[1]
    if (uddg) url = decodeURIComponent(uddg)
    if (url.startsWith('//')) url = `https:${url}`
    if (/duckduckgo\.com\/y\.js|\/\/duckduckgo\.com\/l\/\?/.test(url) || !/^https?:/.test(url)) continue
    const snippet = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(a|div|td)>/i.exec(b)?.[1] ?? ''
    hits.push({ title: stripTags(a[2]), url, snippet: stripTags(snippet) })
  }
  return dedupe(hits)
}

/** Bing's results page. */
export function parseBing(html: string): SearchHit[] {
  const hits: SearchHit[] = []
  const blocks = html.split(/<li[^>]+class="[^"]*\bb_algo\b[^"]*"/i).slice(1)
  for (const b of blocks) {
    const a = /<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(b)
    if (!a) continue
    let url = decodeEntities(a[1])
    // Bing wraps some results in a tracking redirect with the target base64-encoded in "u".
    const u = /bing\.com\/ck\/a\?[^"]*[?&]u=a1([^&]+)/.exec(url)?.[1]
    if (u) {
      try {
        url = Buffer.from(u.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
      } catch {
        /* keep the redirect */
      }
    }
    if (!/^https?:/.test(url)) continue
    const snippet = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(b)?.[1] ?? /class="b_caption"[^>]*>([\s\S]*?)<\/div>/i.exec(b)?.[1] ?? ''
    hits.push({ title: stripTags(a[2]), url, snippet: stripTags(snippet) })
  }
  return dedupe(hits)
}

function dedupe(hits: SearchHit[]): SearchHit[] {
  const seen = new Set<string>()
  return hits.filter((h) => {
    const k = h.url.replace(/[#?].*$/, '').replace(/\/$/, '')
    if (!h.title || seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export function formatHits(query: string, hits: SearchHit[], max = 8): string {
  if (!hits.length) return `No results for “${query}”.`
  return [
    `Results for “${query}” (open the most relevant with WebFetch before relying on them; snippets can be stale or partial):`,
    ...hits.slice(0, max).map((h, i) => `${i + 1}. ${h.title}\n   ${h.url}${h.snippet ? `\n   ${h.snippet.slice(0, 280)}` : ''}`)
  ].join('\n')
}
