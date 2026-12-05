// Finding a show: Apple's free podcast directory (the iTunes Search API). No
// key, no account, nothing about the person sent but what they typed and the
// country their phone's language names (so a UK phone sees the UK store).

export interface FoundShow {
  /** Apple's id for the show. */
  collectionId: number
  title: string
  author?: string
  feedUrl: string
  artwork?: string
  genre?: string
}

/** The search address for `term`. `country` is a two-letter store code, or nothing for Apple's default. */
export function appleSearchUrl(term: string, country?: string): string {
  const q = new URLSearchParams({ media: 'podcast', entity: 'podcast', limit: '30', term: term.trim() })
  if (country && /^[a-z]{2}$/i.test(country)) q.set('country', country.toUpperCase())
  return `https://itunes.apple.com/search?${q.toString()}`
}

/** The store country a BCP 47 language tag names (`en-GB` → `GB`), if it names one. */
export function countryOf(locale: string | undefined): string | undefined {
  const m = /^[a-z]{2,3}[-_]([a-z]{2})\b/i.exec(locale ?? '')
  return m ? m[1].toUpperCase() : undefined
}

/** Apple's answer (already parsed JSON, or its text) → the shows that have a feed. */
export function parseAppleSearch(data: unknown): FoundShow[] {
  let json = data
  if (typeof json === 'string') {
    try {
      json = JSON.parse(json)
    } catch {
      return []
    }
  }
  const results = (json as { results?: unknown })?.results
  if (!Array.isArray(results)) return []
  const out: FoundShow[] = []
  const seen = new Set<string>()
  for (const r of results as Record<string, unknown>[]) {
    const feedUrl = typeof r.feedUrl === 'string' ? r.feedUrl.trim() : ''
    if (!/^https?:\/\//i.test(feedUrl) || seen.has(feedUrl)) continue
    seen.add(feedUrl)
    const str = (k: string) => (typeof r[k] === 'string' && (r[k] as string).trim() ? (r[k] as string).trim() : undefined)
    out.push({
      collectionId: typeof r.collectionId === 'number' ? r.collectionId : 0,
      title: str('collectionName') ?? str('trackName') ?? feedUrl,
      author: str('artistName'),
      feedUrl,
      artwork: str('artworkUrl600') ?? str('artworkUrl100'),
      genre: str('primaryGenreName'),
    })
  }
  return out
}

/** Does what was typed look like a feed address (rather than words to search for)? */
export function looksLikeFeedUrl(text: string): boolean {
  const t = text.trim()
  return /^(https?:\/\/|feed:\/\/|podcast:\/\/)\S+$/i.test(t) || /^[a-z0-9.-]+\.[a-z]{2,}\/\S*$/i.test(t)
}

/** A pasted address made fetchable: `feed://` and `podcast://` become https, a bare host gets https. */
export function normaliseFeedUrl(text: string): string {
  const t = text.trim()
  if (/^(feed|podcast|pcast|itpc):\/\//i.test(t)) return t.replace(/^[a-z]+:\/\//i, 'https://')
  if (/^https?:\/\//i.test(t)) return t
  return `https://${t}`
}

/**
 * A show from Apple's chart of the most popular podcasts (the Podcasts tab's
 * suggestions, 2026-12-05). The chart gives no feed address; `appleLookupUrl`
 * asks for it when one is followed.
 */
export interface ChartShow {
  id: number
  title: string
  author?: string
  artwork?: string
}

/**
 * Apple's free Top Podcasts chart for a store (no key, no account): the older
 * feed on itunes.apple.com first (answers browsers too, and is the host the
 * app already talks to), the newer marketing-tools one as a second try (it
 * timed out one request in three when checked, 2026-12-05).
 */
export function appleTopUrls(country?: string, limit = 50): string[] {
  const cc = country && /^[a-z]{2}$/i.test(country) ? country.toLowerCase() : 'us'
  return [
    `https://itunes.apple.com/${cc}/rss/toppodcasts/limit=${limit}/json`,
    `https://rss.marketingtools.apple.com/api/v2/${cc}/podcasts/top/${limit}/podcasts.json`,
  ]
}

/** The show behind a chart entry, with its feed address (read with `parseAppleSearch`). */
export function appleLookupUrl(id: number, country?: string): string {
  const q = new URLSearchParams({ id: String(id), entity: 'podcast' })
  if (country && /^[a-z]{2}$/i.test(country)) q.set('country', country.toUpperCase())
  return `https://itunes.apple.com/lookup?${q.toString()}`
}

/** The chart's answer → its shows, in chart order. Artwork asked for at 400 px. */
export function parseAppleTop(data: unknown): ChartShow[] {
  let json = data
  if (typeof json === 'string') {
    try {
      json = JSON.parse(json)
    } catch {
      return []
    }
  }
  const feed = (json as { feed?: { results?: unknown; entry?: unknown } })?.feed
  // The older feed: `entry`, each value under a `label`.
  if (Array.isArray(feed?.entry)) {
    const out: ChartShow[] = []
    for (const e of feed.entry as Record<string, unknown>[]) {
      const label = (k: string) => {
        const v = (e[k] as { label?: unknown } | undefined)?.label
        return typeof v === 'string' && v.trim() ? v.trim() : undefined
      }
      const id = Number((e.id as { attributes?: Record<string, unknown> } | undefined)?.attributes?.['im:id'])
      const title = label('im:name')
      if (!Number.isFinite(id) || id <= 0 || !title) continue
      const images = Array.isArray(e['im:image']) ? (e['im:image'] as { label?: unknown }[]) : []
      const last = images.length ? images[images.length - 1].label : undefined
      const artwork = typeof last === 'string' ? last.replace(/\/\d+x\d+(bb)?\.(jpg|png|webp)$/i, '/400x400bb.$2') : undefined
      out.push({ id, title, author: label('im:artist'), artwork })
    }
    return out
  }
  const results = feed?.results
  if (!Array.isArray(results)) return []
  const out: ChartShow[] = []
  for (const r of results as Record<string, unknown>[]) {
    const id = Number(r.id)
    const title = typeof r.name === 'string' ? r.name.trim() : ''
    if (!Number.isFinite(id) || id <= 0 || !title) continue
    const art = typeof r.artworkUrl100 === 'string' ? r.artworkUrl100.replace(/\/\d+x\d+(bb)?\.(jpg|png|webp)$/i, '/400x400bb.$2') : undefined
    out.push({ id, title, author: typeof r.artistName === 'string' ? r.artistName : undefined, artwork: art })
  }
  return out
}

/** `count` shows at random, none already followed. Deterministic given `random` (tests). */
export function pickSuggestions(chart: readonly ChartShow[], followedTitles: ReadonlySet<string>, count: number, random: () => number = Math.random): ChartShow[] {
  const pool = chart.filter((s) => !followedTitles.has(s.title.toLowerCase()))
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, count)
}
