// The podcast library: the shows someone follows, where they are in each
// episode, what they have played and their Up Next. ONE versioned JSON
// document, kept on the device (`stores/podcastStore.ts` saves it under
// `LIBRARY_KEY`), so that a later sign-in can sync it whole: read it with
// `readLibrary` (which takes any older version and anything malformed), write
// it as it is. Everything here is pure; every change returns a new document.
//
// Signed in, it follows the account across devices (`sync.ts`, in three
// parts: follows, places, Up Next); downloads never do.
//
// What is NOT in here, on purpose: the feeds' episodes (a cache, fetched again
// at will: `podcasts/cache.ts`), the downloads (files on this one device:
// `podcasts/downloads.ts`), and the speed and auto-download settings (Tune
// this app, `settingsStore`).

import { compareNameNumeric } from '../collate'

export const LIBRARY_VERSION = 1
export const LIBRARY_KEY = 'jukebox:podcasts:v1'

export interface FollowedShow {
  /** `showId(feedUrl)`. */
  id: string
  feedUrl: string
  title: string
  author?: string
  artwork?: string
  /** Epoch ms. */
  followedAt: number
  /**
   * The newest episode date already seen (epoch ms): anything published after
   * it is "new" and counted on the show's row. Moved on when the show is opened.
   */
  seenUpTo?: number
  /** Kept at the top of the list (James, 2026-12-05: a swipe right offers "Pin"). */
  pinned?: boolean
}

/** Enough of an episode to list and play it without its feed (Up Next, the player). */
export interface EpisodeRef {
  id: string
  feedUrl: string
  showTitle: string
  title: string
  url: string
  type?: string
  durationSec?: number
  artwork?: string
  published?: number
}

export interface Progress {
  /** Where to carry on from, seconds. 0 once played. */
  sec: number
  durationSec?: number
  played?: boolean
  /** Epoch ms of the last change: the newer one wins when two devices are merged later. */
  at: number
}

export interface PodcastLibrary {
  version: typeof LIBRARY_VERSION
  shows: FollowedShow[]
  /** By episode id. Only episodes someone started, finished or marked. */
  progress: Record<string, Progress>
  /** Up Next, in order. Never holds the episode on now. */
  queue: EpisodeRef[]
  /** The episode in the player (playing or paused), so it comes back after a relaunch. */
  current: EpisodeRef | null
  updatedAt: number
}

export function emptyLibrary(now = 0): PodcastLibrary {
  return { version: LIBRARY_VERSION, shows: [], progress: {}, queue: [], current: null, updatedAt: now }
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined)
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

function readShow(raw: unknown): FollowedShow | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = str(r.id)
  const feedUrl = str(r.feedUrl)
  if (!id || !feedUrl) return null
  const show: FollowedShow = { id, feedUrl, title: str(r.title) ?? feedUrl, followedAt: num(r.followedAt) ?? 0 }
  if (str(r.author)) show.author = str(r.author)
  if (str(r.artwork)) show.artwork = str(r.artwork)
  if (num(r.seenUpTo) !== undefined) show.seenUpTo = num(r.seenUpTo)
  if (r.pinned === true) show.pinned = true
  return show
}

export function readEpisodeRef(raw: unknown): EpisodeRef | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = str(r.id)
  const url = str(r.url)
  const feedUrl = str(r.feedUrl)
  if (!id || !url || !feedUrl) return null
  const ref: EpisodeRef = { id, feedUrl, url, title: str(r.title) ?? url, showTitle: str(r.showTitle) ?? '' }
  if (str(r.type)) ref.type = str(r.type)
  if (num(r.durationSec) !== undefined) ref.durationSec = num(r.durationSec)
  if (str(r.artwork)) ref.artwork = str(r.artwork)
  if (num(r.published) !== undefined) ref.published = num(r.published)
  return ref
}

function readProgress(raw: unknown): Progress | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const p: Progress = { sec: Math.max(0, num(r.sec) ?? 0), at: num(r.at) ?? 0 }
  if (num(r.durationSec) !== undefined) p.durationSec = num(r.durationSec)
  if (r.played === true) p.played = true
  return p
}

/**
 * Anything (what was stored, a synced copy, a backup) as a whole library.
 * Unknown or broken entries are dropped one by one, never the whole thing. A
 * version newer than this one is read for what this one understands.
 */
export function readLibrary(raw: unknown): PodcastLibrary {
  let value = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return emptyLibrary()
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyLibrary()
  const r = value as Record<string, unknown>
  const lib = emptyLibrary(num(r.updatedAt) ?? 0)
  const seenShows = new Set<string>()
  for (const s of Array.isArray(r.shows) ? r.shows : []) {
    const show = readShow(s)
    if (show && !seenShows.has(show.feedUrl)) {
      seenShows.add(show.feedUrl)
      lib.shows.push(show)
    }
  }
  if (r.progress && typeof r.progress === 'object' && !Array.isArray(r.progress)) {
    for (const [id, p] of Object.entries(r.progress as Record<string, unknown>)) {
      const progress = readProgress(p)
      if (progress) lib.progress[id] = progress
    }
  }
  lib.current = readEpisodeRef(r.current)
  const seenQueue = new Set<string>(lib.current ? [lib.current.id] : [])
  for (const q of Array.isArray(r.queue) ? r.queue : []) {
    const ref = readEpisodeRef(q)
    if (ref && !seenQueue.has(ref.id)) {
      seenQueue.add(ref.id)
      lib.queue.push(ref)
    }
  }
  return lib
}

const touch = (lib: PodcastLibrary, now: number): PodcastLibrary => ({ ...lib, updatedAt: now })

// ── Following ────────────────────────────────────────────────────────────────

export function isFollowing(lib: PodcastLibrary, feedUrl: string): boolean {
  return lib.shows.some((s) => s.feedUrl === feedUrl)
}

/**
 * A members' feed: one with an address made for one paying listener (a
 * supporters' club, Patreon and the like), usually without the adverts and
 * with extra episodes. Told by the host, or by a long token in the address.
 */
export function isMembersFeed(feedUrl: string): boolean {
  let url: URL
  try {
    url = new URL(feedUrl)
  } catch {
    return false
  }
  const host = url.hostname.toLowerCase()
  if (/(^|\.)(supportingcast\.fm|supercast\.com|supercast\.tech|patreon\.com|memberful\.com|glow\.fm|steadyhq\.com|private\.acast\.com)$/.test(host)) return true
  if (/\/(private|members?|premium|subscriber)s?\//i.test(url.pathname)) return true
  if ([...url.searchParams.keys()].some((k) => /^(auth|token|key|access_token)$/i.test(k))) return true
  return url.pathname.split('/').some((part) => part.length >= 40 && /^[\w.-]+$/.test(part))
}

/** Lower case, accents and spacing gone, for telling whether two shows are one. */
function nameKey(text: string | undefined): string {
  return (text ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

/** The same show from another feed: the same title and the same publisher. */
export function sameShow(a: Pick<FollowedShow, 'title' | 'author'>, b: Pick<FollowedShow, 'title' | 'author'>): boolean {
  const title = nameKey(a.title)
  return title !== '' && title === nameKey(b.title) && nameKey(a.author) === nameKey(b.author)
}

/** Of two feeds of one show, whether `b` should be kept over `a`: a members' feed wins, then the one followed first. */
function keepsOver(b: FollowedShow, a: FollowedShow): boolean {
  const am = isMembersFeed(a.feedUrl)
  const bm = isMembersFeed(b.feedUrl)
  return am !== bm ? bm : b.followedAt < a.followedAt
}

/**
 * Follow a show (again: its details are refreshed, its place kept). New ones
 * go to the top. One followed already from another feed is not listed twice
 * (James, 2026-12-06, The Rest Is Politics twice after an import): a members'
 * feed takes the other's place, keeping when it was followed and its pin;
 * otherwise the one there stays and nothing changes.
 */
export function follow(lib: PodcastLibrary, show: Omit<FollowedShow, 'followedAt'> & { followedAt?: number }, now: number): PodcastLibrary {
  const at = lib.shows.findIndex((s) => s.feedUrl === show.feedUrl)
  if (at >= 0) {
    const shows = [...lib.shows]
    shows[at] = { ...shows[at], ...show, followedAt: shows[at].followedAt }
    return touch({ ...lib, shows }, now)
  }
  const twin = lib.shows.findIndex((s) => sameShow(s, show))
  if (twin >= 0) {
    const there = lib.shows[twin]
    if (!isMembersFeed(show.feedUrl) || isMembersFeed(there.feedUrl)) return lib
    const shows = [...lib.shows]
    shows[twin] = { ...show, followedAt: there.followedAt, ...(there.pinned ? { pinned: true } : {}) }
    return touch({ ...lib, shows }, now)
  }
  return touch({ ...lib, shows: [{ ...show, followedAt: show.followedAt ?? now }, ...lib.shows] }, now)
}

/**
 * The followed shows with each one listed once: of two feeds of one show
 * (`sameShow`), the members' feed is kept, else the one followed first, in the
 * place of the first in the list. `merged` says which feed gave way to which.
 */
export function withoutTwins(lib: PodcastLibrary, now: number): { lib: PodcastLibrary; merged: { from: string; to: string }[] } {
  const shows: FollowedShow[] = []
  const merged: { from: string; to: string }[] = []
  for (const show of lib.shows) {
    const at = shows.findIndex((s) => sameShow(s, show))
    if (at < 0) {
      shows.push(show)
      continue
    }
    const there = shows[at]
    if (keepsOver(show, there)) {
      shows[at] = { ...show, followedAt: Math.min(show.followedAt, there.followedAt), ...(there.pinned || show.pinned ? { pinned: true } : {}) }
      merged.push({ from: there.feedUrl, to: show.feedUrl })
    } else {
      if (show.pinned && !there.pinned) shows[at] = { ...there, pinned: true }
      merged.push({ from: show.feedUrl, to: there.feedUrl })
    }
  }
  return merged.length ? { lib: touch({ ...lib, shows }, now), merged } : { lib, merged }
}

/**
 * Where someone got to in one feed's episodes, carried to the same episodes
 * (by title) in another feed of the show: kept when it gives way to a
 * members' feed. Progress already there is left alone.
 */
export function carryProgress(lib: PodcastLibrary, from: readonly { id: string; title: string }[], to: readonly { id: string; title: string }[], now: number): PodcastLibrary {
  const byTitle = new Map(to.map((e) => [nameKey(e.title), e.id]))
  let progress: PodcastLibrary['progress'] | null = null
  for (const e of from) {
    const p = lib.progress[e.id]
    const id = p && byTitle.get(nameKey(e.title))
    if (!p || !id || lib.progress[id]) continue
    progress ??= { ...lib.progress }
    progress[id] = p
  }
  return progress ? touch({ ...lib, progress }, now) : lib
}

/** Pin a show to the top of the list, or unpin it. */
export function setPinned(lib: PodcastLibrary, feedUrl: string, pinned: boolean, now: number): PodcastLibrary {
  const shows = lib.shows.map((s) => {
    if (s.feedUrl !== feedUrl) return s
    const next = { ...s }
    if (pinned) next.pinned = true
    else delete next.pinned
    return next
  })
  return touch({ ...lib, shows }, now)
}

/** How the Podcasts page lists the shows (James, 2026-12-06: "by name or latest episode date"). */
export type ShowsOrder = 'followed' | 'latest' | 'name'

/**
 * The shows as the list shows them: pinned first, each group in `order` —
 * as followed, newest episode first (`latestOf`, epoch ms; none last), or by
 * name (a leading "The" ignored, numbers as numbers).
 */
export function shownOrder(shows: readonly FollowedShow[], order: ShowsOrder = 'followed', latestOf?: (show: FollowedShow) => number | undefined): FollowedShow[] {
  const sorted = [...shows]
  if (order === 'name') sorted.sort((x, y) => compareNameNumeric(x.title, y.title))
  else if (order === 'latest' && latestOf) sorted.sort((x, y) => (latestOf(y) ?? 0) - (latestOf(x) ?? 0))
  return [...sorted.filter((s) => s.pinned), ...sorted.filter((s) => !s.pinned)]
}

/** Stop following these shows. Where someone was in their episodes, and Up Next, stay. */
export function unfollow(lib: PodcastLibrary, feedUrls: readonly string[], now: number): PodcastLibrary {
  const gone = new Set(feedUrls)
  return touch({ ...lib, shows: lib.shows.filter((s) => !gone.has(s.feedUrl)) }, now)
}

/** A show's details, as its feed now gives them (title, artwork). */
export function updateShow(lib: PodcastLibrary, feedUrl: string, patch: Partial<Pick<FollowedShow, 'title' | 'author' | 'artwork' | 'seenUpTo'>>, now: number): PodcastLibrary {
  let changed = false
  const shows = lib.shows.map((s) => {
    if (s.feedUrl !== feedUrl) return s
    const next = { ...s }
    for (const [k, v] of Object.entries(patch) as [keyof typeof patch, string | number | undefined][]) {
      if (v !== undefined && next[k] !== v) {
        ;(next as Record<string, unknown>)[k] = v
        changed = true
      }
    }
    return next
  })
  return changed ? touch({ ...lib, shows }, now) : lib
}

// ── Where you are in an episode ──────────────────────────────────────────────

/** Within this many seconds of the end counts as finished. */
export const FINISHED_WITHIN_SEC = 30
/** Coming back, this many seconds are heard again, to pick up the thread. */
export const RESUME_REWIND_SEC = 3

/**
 * Remember where someone is. Near the end (`FINISHED_WITHIN_SEC`, or 98%) it
 * is marked played and goes back to the start. Small moves (under 1 s) are
 * not worth a write and return the same document.
 */
export function savePosition(lib: PodcastLibrary, id: string, sec: number, durationSec: number | undefined, now: number): PodcastLibrary {
  if (!Number.isFinite(sec) || sec < 0) return lib
  const dur = durationSec && Number.isFinite(durationSec) && durationSec > 0 ? durationSec : undefined
  const old = lib.progress[id]
  if (dur && sec > 0 && (dur - sec <= FINISHED_WITHIN_SEC || sec / dur >= 0.98)) return markPlayed(lib, [id], true, now, dur)
  if (old && !old.played && Math.abs(old.sec - sec) < 1 && (old.durationSec ?? dur) === dur) return lib
  const progress: Progress = { sec: Math.round(sec * 10) / 10, at: now }
  if (dur) progress.durationSec = dur
  return touch({ ...lib, progress: { ...lib.progress, [id]: progress } }, now)
}

/**
 * Played or not played. Unplayed forgets where it was, so it starts at the
 * beginning: a place of 0, kept with when it changed, rather than nothing, so
 * the change wins over an older "played" from another device when the
 * account's places are merged in (`sync.ts`).
 */
export function markPlayed(lib: PodcastLibrary, ids: readonly string[], played: boolean, now: number, durationSec?: number): PodcastLibrary {
  const progress = { ...lib.progress }
  for (const id of ids) {
    const dur = durationSec ?? progress[id]?.durationSec
    if (played) progress[id] = dur ? { sec: 0, played: true, durationSec: dur, at: now } : { sec: 0, played: true, at: now }
    else if (progress[id]) progress[id] = dur ? { sec: 0, durationSec: dur, at: now } : { sec: 0, at: now }
  }
  // A played episode leaves Up Next.
  const gone = new Set(played ? ids : [])
  return touch({ ...lib, progress, queue: lib.queue.filter((q) => !gone.has(q.id)) }, now)
}

export function isPlayed(lib: PodcastLibrary, id: string): boolean {
  return lib.progress[id]?.played === true
}

/** Where to start an episode: where it was left, a few seconds back; the start once played. */
export function resumeAt(progress: Progress | undefined): number {
  if (!progress || progress.played) return 0
  const dur = progress.durationSec
  if (dur && dur - progress.sec <= FINISHED_WITHIN_SEC) return 0
  return Math.max(0, progress.sec - RESUME_REWIND_SEC)
}

/** How far through, 0 to 1, for the bar under a row. 0 when unknown. */
export function fractionPlayed(progress: Progress | undefined, durationSec?: number): number {
  if (!progress) return 0
  if (progress.played) return 1
  const dur = progress.durationSec ?? durationSec
  return dur && dur > 0 ? Math.min(1, Math.max(0, progress.sec / dur)) : 0
}

// ── Up Next ──────────────────────────────────────────────────────────────────

const without = (queue: readonly EpisodeRef[], id: string) => queue.filter((q) => q.id !== id)

/** Play this after the one on now (moved there if it is already queued). */
export function queueNext(lib: PodcastLibrary, ref: EpisodeRef, now: number): PodcastLibrary {
  if (lib.current?.id === ref.id) return lib
  return touch({ ...lib, queue: [ref, ...without(lib.queue, ref.id)] }, now)
}

/** Play this after everything already queued (moved there if it is already queued). */
export function queueLast(lib: PodcastLibrary, ref: EpisodeRef, now: number): PodcastLibrary {
  if (lib.current?.id === ref.id) return lib
  return touch({ ...lib, queue: [...without(lib.queue, ref.id), ref] }, now)
}

export function unqueue(lib: PodcastLibrary, ids: readonly string[], now: number): PodcastLibrary {
  const gone = new Set(ids)
  return touch({ ...lib, queue: lib.queue.filter((q) => !gone.has(q.id)) }, now)
}

/** One queued episode moved to a new place (clamped to the list). */
export function moveInQueue(lib: PodcastLibrary, id: string, to: number, now: number): PodcastLibrary {
  const from = lib.queue.findIndex((q) => q.id === id)
  if (from < 0) return lib
  const queue = [...lib.queue]
  const [item] = queue.splice(from, 1)
  const at = Math.max(0, Math.min(queue.length, to))
  if (at === from) return lib
  queue.splice(at, 0, item)
  return touch({ ...lib, queue }, now)
}

/** Put this episode in the player: it leaves Up Next. */
export function setCurrent(lib: PodcastLibrary, ref: EpisodeRef | null, now: number): PodcastLibrary {
  if ((lib.current?.id ?? null) === (ref?.id ?? null) && (!ref || !lib.queue.some((q) => q.id === ref.id))) return lib
  return touch({ ...lib, current: ref, queue: ref ? without(lib.queue, ref.id) : lib.queue }, now)
}

/** The first queued episode that is not played, or null. */
export function nextInQueue(lib: PodcastLibrary): EpisodeRef | null {
  return lib.queue.find((q) => !isPlayed(lib, q.id)) ?? null
}

// ── Counts ───────────────────────────────────────────────────────────────────

interface Dated {
  id: string
  published?: number
}

/** Episodes published since the show was last looked at, and not played. */
export function newCount(lib: PodcastLibrary, show: FollowedShow, episodes: readonly Dated[]): number {
  const since = show.seenUpTo ?? show.followedAt
  return episodes.filter((e) => (e.published ?? 0) > since && !isPlayed(lib, e.id)).length
}

/**
 * Is this episode waiting to be played? Not played, AND published since the
 * show was followed, or already started, or in Up Next / the player (James,
 * 2026-12-05: "When adding a new podcast, only count new episodes from that
 * date as unplayed"). Episodes from before following are the back catalogue:
 * listed and playable as ever, never counted or shown by "Unplayed". With no
 * show (not followed), every unplayed episode counts.
 */
export function isUnplayed(lib: PodcastLibrary, show: Pick<FollowedShow, 'followedAt'> | undefined, ep: Dated): boolean {
  if (isPlayed(lib, ep.id)) return false
  if (!show || !show.followedAt) return true
  if ((ep.published ?? 0) > show.followedAt) return true
  if ((lib.progress[ep.id]?.sec ?? 0) > 0) return true
  return lib.current?.id === ep.id || lib.queue.some((q) => q.id === ep.id)
}

/** How many of these episodes are waiting to be played (`isUnplayed`). */
export function unplayedCount(lib: PodcastLibrary, show: Pick<FollowedShow, 'followedAt'> | undefined, episodes: readonly Dated[]): number {
  return episodes.filter((e) => isUnplayed(lib, show, e)).length
}

/** The newest date among these episodes, or undefined. */
export function newestDate(episodes: readonly Dated[]): number | undefined {
  let best: number | undefined
  for (const e of episodes) if (e.published !== undefined && (best === undefined || e.published > best)) best = e.published
  return best
}

/**
 * Under this many seconds an episode is a short one: a third of the show's
 * usual (median) length (James, 2026-12-06: "hide episodes that are less than
 * a third the normal length … those moment ones … which only last five or 10
 * minutes"). Null when too few episodes give a length to judge by.
 */
export function shortUnder(episodes: readonly { durationSec?: number }[]): number | null {
  const lengths = episodes.map((e) => e.durationSec ?? 0).filter((d) => d > 0).sort((a, b) => a - b)
  if (lengths.length < 3) return null
  const mid = Math.floor(lengths.length / 2)
  const median = lengths.length % 2 ? lengths[mid] : (lengths[mid - 1] + lengths[mid]) / 2
  return median / 3
}

/** `episodes` without the short ones (an episode with no length given stays). */
export function withoutShort<E extends { durationSec?: number }>(episodes: readonly E[]): E[] {
  const under = shortUnder(episodes)
  return under === null ? [...episodes] : episodes.filter((e) => !e.durationSec || e.durationSec >= under)
}
