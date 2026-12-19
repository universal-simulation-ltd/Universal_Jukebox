// The Hits shelf: your songs, ranked by how they do in the WORLD, not on this
// device (James, 2026-10-28: "a 'Hits' shelf top of jukebox shelves … the
// ranking of songs, of top played, best rated, most awarded", then "these are
// trying to automatically rank by things like worldwide streaming numbers,
// things that are universal as opposed to generated from the user", and "it's
// ok to use online resources if we have it as an optional setting").
//
// Three open sources, none of which needs a key — so no server, so nobody at
// UNI·SIM holds a log of anybody's library:
//
//   • **Top played — ListenBrainz** (MetaBrainz). Matches the title and artist
//     to a MusicBrainz recording, then gives its plays and listeners worldwide.
//     ⚠️ The match is the LABS `acr-lookup`, not `/1/metadata/lookup/`: that
//     one answers 401 without a user token since (at least) 2026-10-28, and a
//     token can't ship in an app. Labs is MetaBrainz's experimental host (the
//     same mapping data); if it moves, the shelf just stops filling (any error
//     ends the pass, and it tries again later). MusicBrainz's own search is no
//     stand-in: "Bohemian Rhapsody" by Queen is 228 equal-scored recordings,
//     mostly live, and the album one isn't in the first 25.
//   • **Best rated — MusicBrainz**, the community's 0–5 rating of that same
//     recording. Asked by its id alone, so it learns nothing ListenBrainz
//     wasn't already told. Sparse: most songs have no votes, and then it
//     simply doesn't count.
//   • **Most awarded — Wikidata**, the song's "award received" (P166), found
//     through its English Wikipedia article with `pickSong`, the matcher
//     "About this track" already trusts.
//
// ⚠️ THE FOURTH FILE IN THIS APP THAT TOUCHES THE NETWORK, and the first that
// asks about the whole library rather than the one song in front of you. The
// rules `lrclib.ts` and `aboutTrack.ts` set hold here, with one more:
//
//   1. **OFF by default.** `settings().hitsOnline` is false until somebody
//      turns it on, beside a sentence saying what it sends.
//   2. **Browser straight to each service, never through us.**
//   3. **Only the song's title and the artist's name** (and, after that, ids
//      the services gave back). Not the album, path, or anything about the
//      person or device. `no-referrer` and no cookies.
//   4. **Asked once per track**, answers — "nothing known" included — kept in
//      the `hits` store (`library.ts`) and asked again only after `TTL_MS`.
//   5. **In the background**, never for the example library's made-up songs,
//      and a 429 or 503 is a pause, not a fault.
//
// TWO PASSES (James, 2026-11-01: "the hits data is so slow … start with total
// plays then when that's done a button to add award data"):
//
//   • **Plays** (`lookUpPlays`): ListenBrainz takes a list, so `PLAYS_BATCH`
//     songs go in one acr-lookup and one popularity request. A library of
//     2,000 songs is about a minute, where one song at a time was hours.
//     Measured 2026-11-01: 120 songs = 10 s for the match, 0.2 s for plays.
//   • **Ratings and awards** (`lookUpDeep`), only once asked for (the shelf's
//     "Add ratings and awards", `settings().hitsDeep`): one song at a time,
//     `GAP_MS` apart, because MusicBrainz asks for no more than one request a
//     second. ⚠️ ONLY FOR SONGS THE WORLD ALREADY PLAYS (`AWARDS_MIN_LISTENERS`,
//     `wantsDeep`): three more requests per song across thousands of album
//     tracks would be hours of questions for answers almost all "none".
//
// The answers are read by the pure `parse*` functions below; `hits.live.test.ts`
// asks the real services (first run 2026-10-28, which is how the 401 above was
// found) — run it after touching any of them.

import { putHitRecord, type HitRecord } from './library'
import { searchTitle } from './lrclib'
import { artistNames, pickSong, type Page } from './aboutTrack'
import type { Track } from './types'

export type { HitRecord }

const LISTENBRAINZ = 'https://api.listenbrainz.org/1'
const LISTENBRAINZ_LABS = 'https://labs.api.listenbrainz.org'
const MUSICBRAINZ = 'https://musicbrainz.org/ws/2'
const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php'
const WIKIDATA = 'https://www.wikidata.org/w/api.php'
const TIMEOUT_MS = 10_000
/** Songs per plays request. 120 took the match 10 s (2026-11-01), so 50 sits well inside `BATCH_TIMEOUT_MS`. */
export const PLAYS_BATCH = 50
const BATCH_TIMEOUT_MS = 30_000
export const CACHE_VERSION = 1
/** Asked again after ninety days: songs climb, and new ones get matched. */
export const TTL_MS = 90 * 24 * 60 * 60 * 1000
/** Listeners worldwide before a song's awards are worth asking about. */
export const AWARDS_MIN_LISTENERS = 50
/** Songs on the shelf, at most. */
export const HITS_MAX = 20
/** A song needs this many plays worldwide, or an award, to be on it. */
export const HITS_MIN_LISTENS = 100
/** Votes before a rating counts — one person's 5 is an opinion. */
export const RATING_MIN_VOTES = 2

// ── Ranking, pure ────────────────────────────────────────────────────────────

/**
 * One number for "how big is this song". Pure, so the weights are tested.
 *
 * Plays are counted in orders of magnitude (a song with ten million plays is
 * not a thousand times the hit one with ten thousand is, for a shelf); each
 * award adds half an order, up to six; a rating with enough votes moves it by
 * up to 0.8 either way, around a middling 3.
 */
export function hitScore(r: Pick<HitRecord, 'listens' | 'rating' | 'votes' | 'awards'>): number {
  const plays = Math.log10(1 + Math.max(0, r.listens ?? 0))
  const awards = 0.5 * Math.min(6, Math.max(0, r.awards ?? 0))
  const rated = r.rating !== null && (r.votes ?? 0) >= RATING_MIN_VOTES ? (r.rating - 3) * 0.4 : 0
  return plays + awards + rated
}

/** Whether a song has done enough in the world to be on the shelf at all. */
export function isHit(r: HitRecord): boolean {
  return (r.listens ?? 0) >= HITS_MIN_LISTENS || (r.awards ?? 0) > 0
}

/**
 * The Hits shelf: the library's songs, biggest first. Pure.
 *
 * ⚠️ One per song TITLE AND ARTIST: the same hit on the album, a best-of and a
 * live record is one recording to ListenBrainz, and would otherwise fill the
 * shelf three times over. The first in the library's own order stays.
 */
export function rankHits(records: ReadonlyMap<string, HitRecord>, tracks: readonly Track[]): Track[] {
  const seen = new Set<string>()
  return tracks
    .map((track) => ({ track, record: records.get(track.id) }))
    .filter((e): e is { track: Track; record: HitRecord } => !!e.record && isHit(e.record))
    .map((e) => ({ ...e, score: hitScore(e.record) }))
    .sort((a, b) => b.score - a.score)
    .filter(({ track, record }) => {
      const key = record.mbid ?? `${searchTitle(track.title).toLowerCase()}\u0000${(track.artist ?? track.albumArtist ?? '').toLowerCase()}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, HITS_MAX)
    .map(({ track }) => track)
}

/** Is a kept answer still good? */
export function recordFresh(record: HitRecord | undefined, now: number): boolean {
  return !!record && record.v === CACHE_VERSION && now - record.at < TTL_MS
}

// ── Reading the answers, pure ────────────────────────────────────────────────

/**
 * ListenBrainz labs `POST /acr-lookup/json` → each asked row's recording MBID,
 * in the order asked, or null. Rows come back in any order, each with the
 * `index` it was asked at; a row nothing matched is simply missing.
 */
export function parseLookups(body: unknown, count: number): Array<string | null> {
  const mbids: Array<string | null> = Array.from({ length: count }, () => null)
  if (!Array.isArray(body)) return mbids
  for (const row of body as Array<{ index?: unknown; recording_mbid?: unknown } | null>) {
    const index = row?.index
    const mbid = row?.recording_mbid
    if (typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < count && typeof mbid === 'string' && mbid.length > 0) mbids[index] = mbid
  }
  return mbids
}

/** Whether a kept answer still waits for its rating and awards: plays only so far, and a song the world plays. */
export function wantsDeep(r: HitRecord): boolean {
  return r.deep === false && !!r.mbid && (r.listeners ?? 0) >= AWARDS_MIN_LISTENERS
}

/**
 * The same song for ListenBrainz, however its tags spell it: letters and digits
 * only, lower case. ⚠️ Two rows it would read as one get ONE answer between
 * them (100 rows that differed by a trailing space came back as 5), so they
 * are asked once and the answer shared.
 */
function squash(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

/** ListenBrainz `POST /1/popularity/recording` → plays and listeners for this MBID (nulls when it has none). */
export function parsePopularity(body: unknown, mbid: string): { listens: number | null; listeners: number | null } {
  const rows = Array.isArray(body) ? (body as Array<Record<string, unknown>>) : []
  const row = rows.find((r) => r && r.recording_mbid === mbid)
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
  return { listens: num(row?.total_listen_count), listeners: num(row?.total_user_count) }
}

/** MusicBrainz `GET /ws/2/recording/{mbid}?inc=ratings&fmt=json` → the rating and its votes. */
export function parseRating(body: unknown): { rating: number | null; votes: number | null } {
  const r = (body as { rating?: { value?: unknown; 'votes-count'?: unknown } } | null)?.rating
  const votes = typeof r?.['votes-count'] === 'number' ? r['votes-count'] : null
  const rating = typeof r?.value === 'number' && votes ? r.value : null
  return { rating, votes }
}

/** Wikidata `wbgetentities&props=claims` → how many awards (P166) the item received. Each award once. */
export function countAwards(body: unknown, qid: string): number {
  const claims = (body as { entities?: Record<string, { claims?: Record<string, unknown> }> } | null)?.entities?.[qid]?.claims
  const p166 = claims?.P166
  if (!Array.isArray(p166)) return 0
  const awards = new Set<string>()
  for (const claim of p166 as Array<{ rank?: string; mainsnak?: { datavalue?: { value?: { id?: unknown } } } }>) {
    if (claim?.rank === 'deprecated') continue
    const id = claim?.mainsnak?.datavalue?.value?.id
    if (typeof id === 'string') awards.add(id)
  }
  return awards.size
}

// ── Asking, one song ─────────────────────────────────────────────────────────

/** A service said "slow down" (429, 503): stop the pass and come back later. */
export class BusyError extends Error {
  constructor(readonly retryAfterMs: number) {
    super('busy')
  }
}

/**
 * Plays worldwide for up to `PLAYS_BATCH` songs: one ListenBrainz match for
 * them all, then one popularity request. Every song gets an answer ("nothing
 * known" included), kept with `deep: false`, and returned.
 *
 * Throws `BusyError` when asked to wait, and anything else when offline or a
 * service fails — the caller stops and tries later, and nothing is kept.
 */
export async function lookUpPlays(tracks: readonly Track[], signal?: AbortSignal): Promise<HitRecord[]> {
  const at = Date.now()
  const { empty, groups } = playsGroups(tracks)
  let lookups: unknown = []
  let plays: unknown = []
  if (groups.length > 0) {
    lookups = await postJson(`${LISTENBRAINZ_LABS}/acr-lookup/json`, playsRows(groups), signal, BATCH_TIMEOUT_MS)
    const found = foundMbids(lookups, groups.length)
    plays = found.length > 0 ? await postJson(`${LISTENBRAINZ}/popularity/recording`, { recording_mbids: found }, signal, BATCH_TIMEOUT_MS) : []
  }
  const out = playsRecords(empty, groups, lookups, plays, at)
  for (const record of out) await keep(record)
  return out
}

/** Songs asked about together: one artist and title, however many tracks carry them. */
export interface PlaysGroup {
  artist: string
  title: string
  ids: string[]
}

/**
 * A batch of songs as ListenBrainz is asked about them: grouped by artist and
 * title (`squash`), and the songs it can't be asked about (no artist or title)
 * apart. Pure. Shared with the iPhone's own lookup (`hitsNative.ts`), which
 * carries on while the app is in the background.
 */
export function playsGroups(tracks: readonly Track[]): { empty: string[]; groups: PlaysGroup[] } {
  const empty: string[] = []
  const groups = new Map<string, PlaysGroup>()
  for (const track of tracks) {
    const artist = track.artist ?? track.albumArtist
    if (!artist || !track.title) {
      empty.push(track.id)
      continue
    }
    const title = searchTitle(track.title)
    const key = `${squash(artist)}\u0000${squash(title)}`
    const group = groups.get(key)
    if (group) group.ids.push(track.id)
    else groups.set(key, { artist, title, ids: [track.id] })
  }
  return { empty, groups: [...groups.values()] }
}

/** The acr-lookup request body for these groups, in order. */
export function playsRows(groups: readonly PlaysGroup[]): Array<{ artist_credit_name: string; recording_name: string }> {
  return groups.map((g) => ({ artist_credit_name: g.artist, recording_name: g.title }))
}

/** The MBIDs an acr-lookup answer found, each once: what the popularity request asks about. */
export function foundMbids(lookups: unknown, count: number): string[] {
  return [...new Set(parseLookups(lookups, count).filter((m): m is string => !!m))]
}

/**
 * One record per song from the two answers (acr-lookup, then popularity), as
 * they came back. Pure: the iPhone's background lookup keeps the raw answers
 * and the page reads them here, so both ways give the same records.
 */
export function playsRecords(empty: readonly string[], groups: readonly PlaysGroup[], lookups: unknown, plays: unknown, at: number): HitRecord[] {
  const blank = (id: string): HitRecord => ({ id, mbid: null, listens: null, listeners: null, rating: null, votes: null, awards: null, deep: false, at, v: CACHE_VERSION })
  const out = empty.map(blank)
  const mbids = parseLookups(lookups, groups.length)
  groups.forEach((group, i) => {
    const mbid = mbids[i]
    for (const id of group.ids) out.push(mbid ? { ...blank(id), mbid, ...parsePopularity(plays, mbid) } : blank(id))
  })
  return out
}

/** Keep records worked out elsewhere (the iPhone's background lookup). */
export async function keepAll(records: readonly HitRecord[]): Promise<void> {
  for (const record of records) await keep(record)
}

/**
 * The rating (MusicBrainz) and awards (Wikipedia → Wikidata) for one song whose
 * plays are in, kept with `deep: true`, and returned. Throws as `lookUpPlays` does.
 */
export async function lookUpDeep(record: HitRecord, track: Track, signal?: AbortSignal): Promise<HitRecord> {
  const ask = deepRequests(record, track)
  if (!ask) return keep({ ...record, deep: true })
  // A rating that cannot be had now is not worth losing the awards for. But
  // "slow down" is a wait, not a failure: MusicBrainz says it often at one a
  // second (James's phone, 2026-12-19: 18 of 44 songs were being kept with no
  // rating for three months), so the pass waits as it says and asks again.
  const rating = await getJson(ask.rating, signal).catch((e: unknown) => {
    if (signal?.aborted || e instanceof BusyError) throw e
    return null
  })
  let search: unknown = null
  let entities: unknown = null
  if (ask.search) {
    search = await getJson(ask.search, signal)
    const qid = pickedItem(search, ask.song, ask.artist)
    if (qid) entities = await getJson(`${WIKIDATA}?${new URLSearchParams({ action: 'wbgetentities', ids: qid, props: 'claims', format: 'json', origin: '*' })}`, signal)
  }
  return keep(deepRecord(record, track, rating, search, entities))
}

/** What one song's ratings-and-awards lookup asks, built here for the page and the iPhone's own lookup alike. */
export interface DeepRequests {
  /** MusicBrainz: the recording's rating. */
  rating: string
  /** Wikipedia: a search for the song's article; null when it isn't played enough for awards to be looked up. */
  search: string | null
  /** The title and artist the article is picked by (`pickSong`). */
  song: string
  artist: string
}

/** The requests for this song, or null when there is nothing to ask (no MBID, artist or title). Pure. */
export function deepRequests(record: HitRecord, track: Track): DeepRequests | null {
  const artist = track.artist ?? track.albumArtist
  if (!record.mbid || !artist || !track.title) return null
  const song = searchTitle(track.title).replace(/"/g, '')
  const query = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    redirects: '1',
    generator: 'search',
    gsrsearch: `"${song}" ${artistNames(artist)[0]} song`,
    gsrlimit: '6',
    prop: 'extracts|pageprops',
    exintro: '1',
    explaintext: '1',
    exlimit: '6',
    ppprop: 'disambiguation|wikibase_item',
  })
  return {
    rating: `${MUSICBRAINZ}/recording/${encodeURIComponent(record.mbid)}?inc=ratings&fmt=json`,
    search: (record.listeners ?? 0) >= AWARDS_MIN_LISTENERS ? `${WIKIPEDIA}?${query}` : null,
    song,
    artist,
  }
}

/** The song's article in a Wikipedia search answer (`pickSong`), as its Wikidata item; null if none. Pure. */
export function pickedItem(search: unknown, song: string, artist: string): string | null {
  const pages = (search as { query?: { pages?: Page[] } } | null)?.query?.pages ?? []
  return pickSong(pages, song, artist)?.pageprops?.wikibase_item ?? null
}

/**
 * The record from the answers as they came: the MusicBrainz recording (null if
 * it couldn't be had), the Wikipedia search and the Wikidata entities (null when
 * not asked). Pure: the iPhone's background lookup keeps the raw answers and
 * the page reads them here, so both ways give the same record.
 */
export function deepRecord(record: HitRecord, track: Track, rating: unknown, search: unknown, entities: unknown): HitRecord {
  const ask = deepRequests(record, track)
  if (!ask) return { ...record, deep: true }
  const qid = ask.search ? pickedItem(search, ask.song, ask.artist) : null
  const awards = ask.search ? (qid ? countAwards(entities, qid) : 0) : null
  return { ...record, ...(rating == null ? { rating: null, votes: null } : parseRating(rating)), awards, deep: true }
}

/** Writing to the cache must never fail a lookup that worked. */
async function keep(record: HitRecord): Promise<HitRecord> {
  try {
    await putHitRecord(record)
  } catch { /* storage off — it shows now, and is asked again next time */ }
  return record
}

// ── The requests ─────────────────────────────────────────────────────────────

const getJson = (url: string, signal?: AbortSignal) => request(url, { method: 'GET' }, signal)

const postJson = (url: string, body: unknown, signal?: AbortSignal, timeoutMs = TIMEOUT_MS) =>
  request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, signal, timeoutMs)

async function request(url: string, init: RequestInit, signal?: AbortSignal, timeoutMs = TIMEOUT_MS): Promise<unknown> {
  // `no-referrer` and `omit`: each service is told the question, not which
  // page asked it or who is asking.
  // A timeout of its own beside the caller's signal — by hand, because
  // `AbortSignal.any` is newer than the oldest iPhones this app runs on.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const stop = () => controller.abort()
  signal?.addEventListener('abort', stop)
  if (signal?.aborted) controller.abort()
  try {
    const response = await fetch(url, { ...init, signal: controller.signal, referrerPolicy: 'no-referrer', credentials: 'omit' })
    if (response.status === 429 || response.status === 503) {
      // ListenBrainz says when in `X-RateLimit-Reset-In`, the rest in `Retry-After`.
      const seconds = Number(response.headers.get('X-RateLimit-Reset-In') ?? response.headers.get('Retry-After'))
      throw new BusyError(Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 600) * 1000 : 60_000)
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.json()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}
