// Finding EPISODES of any show, followed or not (James, 2026-12-06: "search
// podcasts that I don't follow for episodes with, say, a particular actor").
// Apple's free directory again (`search.ts`), asked for `podcastEpisode`: no
// key, no account, nothing sent but what was typed and the phone's country.
//
// ⚠️ A NAME IS FOUND ONLY WHERE THE SHOW WROTE IT: in the episode's title or
// description. A guest the show never names won't turn up.

import { episodeId } from './rss'
import type { EpisodeRef } from './library'

export interface FoundEpisode {
  /** Apple's id for the episode: what an alert remembers as already seen. */
  trackId: string
  title: string
  show: string
  feedUrl: string
  /** The audio. */
  url: string
  guid?: string
  published?: number
  durationSec?: number
  artwork?: string
  description?: string
}

/** The search address for episodes matching `term`. */
export function appleEpisodeSearchUrl(term: string, country?: string, limit = 50): string {
  const q = new URLSearchParams({ media: 'podcast', entity: 'podcastEpisode', limit: String(limit), term: term.trim() })
  if (country && /^[a-z]{2}$/i.test(country)) q.set('country', country.toUpperCase())
  return `https://itunes.apple.com/search?${q.toString()}`
}

/** Apple's answer (parsed JSON or its text) → playable episodes, newest first. */
export function parseAppleEpisodes(data: unknown): FoundEpisode[] {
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
  const out: FoundEpisode[] = []
  const seen = new Set<string>()
  for (const r of results as Record<string, unknown>[]) {
    const str = (k: string) => (typeof r[k] === 'string' && (r[k] as string).trim() ? (r[k] as string).trim() : undefined)
    const feedUrl = str('feedUrl')
    const url = str('episodeUrl')
    const trackId = r.trackId != null ? String(r.trackId) : undefined
    if (!feedUrl || !url || !trackId || seen.has(trackId) || !/^https?:\/\//i.test(url)) continue
    seen.add(trackId)
    const date = str('releaseDate') ? Date.parse(str('releaseDate')!) : NaN
    const ms = Number(r.trackTimeMillis)
    out.push({
      trackId,
      title: str('trackName') ?? '',
      show: str('collectionName') ?? '',
      feedUrl,
      url,
      guid: str('episodeGuid'),
      published: Number.isFinite(date) ? date : undefined,
      durationSec: Number.isFinite(ms) && ms > 0 ? Math.round(ms / 1000) : undefined,
      artwork: str('artworkUrl600') ?? str('artworkUrl160'),
      description: str('description') ?? str('shortDescription'),
    })
  }
  return out.sort((a, b) => (b.published ?? 0) - (a.published ?? 0))
}

/**
 * The episode as the rest of the app knows it. Its id is the one its show's
 * feed gives it (`episodeId(feed, guid or audio)`), so where you got to
 * carries over if the show is followed later.
 */
export function refOfFound(e: FoundEpisode): EpisodeRef & { notes?: string } {
  return {
    id: episodeId(e.feedUrl, e.guid ?? e.url),
    feedUrl: e.feedUrl,
    url: e.url,
    title: e.title,
    showTitle: e.show,
    published: e.published,
    durationSec: e.durationSec,
    artwork: e.artwork,
    notes: e.description,
  }
}
