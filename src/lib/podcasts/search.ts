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
