// The podcast library on the account (James, 2026-12-10: "sign in and sync"
// for the Podcasts tab). Pure: what goes up, how it is read back, and how a
// row meets this device's library. `accountSync.ts` does the network and the
// timing; `stores/podcastStore.ts` keeps the library itself.
//
// SIGNED IN = SYNCED, SIGNED OUT = THIS DEVICE ONLY, as every synced set in
// the suite. Nothing about a download goes up: the files, and which episodes
// have one, are this device's alone (`podcasts/downloads.ts`).
//
// ⚠️ WHERE IT LIVES: three rows of `user_app_prefs` (0151), the table the
// suite's synced Tune settings use, under their own names so nothing else
// writes them. `app` is free text, so no migration. That table refuses a
// `data` over 8 KB, so the library goes up in three parts, each kept small on
// purpose and each its own set:
//
//   jukebox-podcasts:follows   the shows followed: feed address, when it was
//                              followed, how far its "new" count has been
//                              seen, pinned, and the title (cut to 80) so a
//                              show reads right before its feed has loaded.
//                              Newest set wins, as a whole (an unfollow
//                              travels). Too many to fit (around 70 shows with
//                              their titles, 100 without) and it is not sent:
//                              Tune says so, and the shows stay on the device.
//   jukebox-podcasts:places    where you are in each episode, and played: the
//                              150 most recently changed. Merged EPISODE BY
//                              EPISODE, the newer change winning, so two
//                              devices never undo each other's listening and
//                              an older episode past the 150 is simply kept
//                              where it is. "Unplayed" is a change too (a
//                              place of 0, not a deletion), so it travels.
//   jukebox-podcasts:up-next   the episode in the player and Up Next (the
//                              first 20, fewer if their addresses are long).
//                              Newest set wins, as a whole.
//
// THE RULES (the suite's, `tuneSyncCore.ts` in the SDK): a change is stamped
// on the device that made it; the newer of the device and the account wins;
// a device that never changed anything takes the account's and writes
// nothing; a change made signed out (a guest's) is saved to the account on
// sign-in, and for a library that means MERGED with what the account already
// holds, so signing in never loses a show from either side. A library made
// before this existed counts as a guest's. What one account leaves on a shared
// phone never goes to the next, changed signed out or not: the next one takes
// its own, or starts empty, and the last one's are set aside on the phone until
// it comes back (`accountSync.ts`, LEFT_KEY).
//
// Privacy: feed addresses, show and episode titles, episode addresses and
// where you are in them. No downloads, no device, nothing about the music.
// ⚠️ Nor an audiobook from the person's own files (`lb:` chapters,
// `audiobooks/local.ts`, 2026-12-18): its names stay on the phone.

import { showId } from './rss'
import { isLocalChapterId } from '../audiobooks/local'
import type { EpisodeRef, FollowedShow, PodcastLibrary, Progress } from './library'

export const SYNC_VERSION = 1

export const ROWS = {
  follows: 'jukebox-podcasts:follows',
  places: 'jukebox-podcasts:places',
  upNext: 'jukebox-podcasts:up-next',
} as const

export type SyncSet = keyof typeof ROWS

/** The table refuses more than 8 KB (0151's `pg_column_size`); JSON text under this always fits. */
export const ROW_BUDGET = 7800
export const TITLE_MAX = 80
export const PLACES_MAX = 150
export const UP_NEXT_MAX = 20

const sec = (ms: number | undefined): number => (ms && Number.isFinite(ms) && ms > 0 ? Math.round(ms / 1000) : 0)
const ms = (s: unknown): number => (typeof s === 'number' && Number.isFinite(s) && s > 0 ? s * 1000 : 0)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined)
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

export function bytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length
}

function cut(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text
}

// ── Stamps ───────────────────────────────────────────────────────────────────

/** This device's last change to one set. Absent = never changed here. */
export interface Stamp {
  at: number
  /** Changed while signed out: saved to the account (merged) on sign-in. */
  guest?: true
  /** The account it was last synced with. With `guest`: whose it was before the change. */
  uid?: string
}

export type SyncAction = 'apply' | 'push' | 'merge' | 'clear' | 'none'

/**
 * What to do with one set: `apply` the account's here, `push` this device's,
 * `merge` the two (a guest's change meeting the account), `clear` what
 * another account left here when this one has nothing saved, or nothing.
 */
export function decide(local: Stamp | null, remote: { at: number } | null, uid: string): SyncAction {
  const mine = local && (!local.uid || local.uid === uid) ? local : null
  if (mine?.guest) return remote ? 'merge' : 'push'
  if (!mine) return remote ? 'apply' : local ? 'clear' : 'none'
  if (!remote) return 'push'
  if (mine.at > remote.at) return 'push'
  if (mine.at < remote.at) return 'apply'
  return 'none'
}

export function readStamp(raw: unknown): Stamp | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const at = num(r.at)
  if (!at || at <= 0) return null
  const stamp: Stamp = { at }
  if (r.guest === true) stamp.guest = true
  if (typeof r.uid === 'string' && r.uid) stamp.uid = r.uid
  return stamp
}

// ── Follows ──────────────────────────────────────────────────────────────────

/** `[feed address, followed (s), seen up to (s, 0 = none), pinned (0/1), title?]` */
export type FollowTuple = [string, number, number, 0 | 1, string?]

export interface FollowsRow {
  v: number
  at: number
  shows: FollowTuple[]
}

function followTuple(s: FollowedShow, withTitle: boolean): FollowTuple {
  const t: FollowTuple = [s.feedUrl, sec(s.followedAt), sec(s.seenUpTo), s.pinned ? 1 : 0]
  if (withTitle && s.title && s.title !== s.feedUrl) t.push(cut(s.title, TITLE_MAX))
  return t
}

/** What counts as a change to the follows (titles are refreshed from the feeds, so they don't). */
export function followsKey(lib: PodcastLibrary): string {
  return JSON.stringify(lib.shows.map((s) => followTuple(s, false)))
}

/** The follows as a row, or null when they cannot fit even without titles. */
export function encodeFollows(lib: PodcastLibrary, at: number): FollowsRow | null {
  const shows = lib.shows.map((s) => followTuple(s, true))
  const row: FollowsRow = { v: SYNC_VERSION, at, shows }
  // Titles go from the end of the list first: the top of it is what shows.
  for (let i = shows.length - 1; bytes(row) > ROW_BUDGET && i >= 0; i--) if (shows[i].length > 4) shows[i] = shows[i].slice(0, 4) as FollowTuple
  return bytes(row) <= ROW_BUDGET ? row : null
}

export function parseFollows(raw: unknown): FollowsRow | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const at = num(r.at)
  if (!at || at <= 0 || !Array.isArray(r.shows)) return null
  const shows: FollowTuple[] = []
  const seen = new Set<string>()
  for (const s of r.shows) {
    if (!Array.isArray(s)) continue
    const url = str(s[0])
    if (!url || seen.has(url)) continue
    seen.add(url)
    const t: FollowTuple = [url, num(s[1]) ?? 0, num(s[2]) ?? 0, s[3] === 1 ? 1 : 0]
    const title = str(s[4])
    if (title) t.push(cut(title, TITLE_MAX))
    shows.push(t)
  }
  return { v: num(r.v) ?? SYNC_VERSION, at, shows }
}

/**
 * The account's follows on this device: its list and order, each show keeping
 * what this device knows of it already (picture, publisher, full title).
 */
export function applyFollows(lib: PodcastLibrary, row: FollowsRow, now: number): PodcastLibrary {
  const mine = new Map(lib.shows.map((s) => [s.feedUrl, s]))
  const shows: FollowedShow[] = row.shows.map(([feedUrl, followed, seen, pinned, title]) => {
    const here = mine.get(feedUrl)
    const show: FollowedShow = { ...(here ?? {}), id: showId(feedUrl), feedUrl, title: here?.title ?? title ?? feedUrl, followedAt: ms(followed) || here?.followedAt || now }
    if (seen) show.seenUpTo = ms(seen)
    else delete show.seenUpTo
    if (pinned) show.pinned = true
    else delete show.pinned
    return show
  })
  return { ...lib, shows, updatedAt: now }
}

/** A guest's follows meeting the account's: this device's first, then the account's it doesn't have. */
export function mergeFollows(lib: PodcastLibrary, row: FollowsRow, now: number): PodcastLibrary {
  const here = new Set(lib.shows.map((s) => s.feedUrl))
  const extra = applyFollows({ ...lib, shows: [] }, { ...row, shows: row.shows.filter((t) => !here.has(t[0])) }, now).shows
  return extra.length ? { ...lib, shows: [...lib.shows, ...extra], updatedAt: now } : lib
}

// ── Places ───────────────────────────────────────────────────────────────────

/** `[place (s), changed (s), played (0/1), length (s, 0 = unknown)]` */
export type PlaceTuple = [number, number, 0 | 1, number]

export interface PlacesRow {
  v: number
  at: number
  p: Record<string, PlaceTuple>
}

function placeTuple(p: Progress): PlaceTuple {
  return [p.played ? 0 : Math.round(p.sec), sec(p.at), p.played ? 1 : 0, Math.round(p.durationSec ?? 0)]
}

function placeOf(t: PlaceTuple): Progress {
  const p: Progress = { sec: t[2] ? 0 : Math.max(0, t[0]), at: ms(t[1]) }
  if (t[3] > 0) p.durationSec = t[3]
  if (t[2]) p.played = true
  return p
}

/** The most recently changed places, as many as fit (at most `PLACES_MAX`). */
export function encodePlaces(progress: Record<string, Progress>, at: number): PlacesRow {
  const recent = Object.entries(progress)
    .filter(([id]) => !isLocalChapterId(id))
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, PLACES_MAX)
  const row: PlacesRow = { v: SYNC_VERSION, at, p: {} }
  for (const [id, p] of recent) row.p[id] = placeTuple(p)
  while (bytes(row) > ROW_BUDGET && recent.length) delete row.p[recent.pop()![0]]
  return row
}

export function parsePlaces(raw: unknown): PlacesRow | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const at = num(r.at)
  if (!at || at <= 0 || !r.p || typeof r.p !== 'object' || Array.isArray(r.p)) return null
  const p: Record<string, PlaceTuple> = {}
  for (const [id, t] of Object.entries(r.p as Record<string, unknown>)) {
    if (!id || id.length > 64 || !Array.isArray(t)) continue
    const place = num(t[0])
    const changed = num(t[1])
    if (place === undefined || !changed) continue
    p[id] = [Math.max(0, place), changed, t[2] === 1 ? 1 : 0, Math.max(0, num(t[3]) ?? 0)]
  }
  return { v: num(r.v) ?? SYNC_VERSION, at, p }
}

/** Same place, to the second (what the row can say). */
function samePlace(a: Progress, b: Progress): boolean {
  return JSON.stringify(placeTuple(a)) === JSON.stringify(placeTuple(b))
}

/**
 * The account's places merged into this device's, episode by episode: the
 * newer change wins (to the second; a tie keeps this device's). Returns the
 * same object when nothing here changes.
 */
export function mergePlaces(progress: Record<string, Progress>, row: PlacesRow): Record<string, Progress> {
  let out: Record<string, Progress> | null = null
  for (const [id, t] of Object.entries(row.p)) {
    const theirs = placeOf(t)
    const mine = progress[id]
    if (mine && (sec(mine.at) >= t[1] || samePlace(mine, theirs))) continue
    out ??= { ...progress }
    out[id] = theirs
  }
  return out ?? progress
}

/** A row's places as this device keeps them (another account's here are replaced by these). */
export function placesFrom(row: PlacesRow): Record<string, Progress> {
  const out: Record<string, Progress> = {}
  for (const [id, t] of Object.entries(row.p)) out[id] = placeOf(t)
  return out
}

/** Whether the row already says what this device would send. */
export function samePlaces(a: PlacesRow | null, b: PlacesRow): boolean {
  if (!a) return Object.keys(b.p).length === 0
  const ka = Object.keys(a.p)
  if (ka.length !== Object.keys(b.p).length) return false
  return ka.every((id) => b.p[id] && JSON.stringify(a.p[id]) === JSON.stringify(b.p[id]))
}

// ── Up Next ──────────────────────────────────────────────────────────────────

/** `[id, feed address, audio address, title, show, length (s), published (s)]` */
export type RefTuple = [string, string, string, string, string, number, number]

export interface UpNextRow {
  v: number
  at: number
  current: RefTuple | null
  queue: RefTuple[]
}

function refTuple(r: EpisodeRef): RefTuple {
  return [r.id, r.feedUrl, r.url, cut(r.title, 160), cut(r.showTitle, TITLE_MAX), Math.round(r.durationSec ?? 0), sec(r.published)]
}

export function upNextKey(lib: PodcastLibrary): string {
  return JSON.stringify([lib.current?.id ?? null, lib.queue.map((q) => q.id)])
}

/** The episode on and Up Next, as many as fit (at most `UP_NEXT_MAX` queued). */
export function encodeUpNext(lib: PodcastLibrary, at: number): UpNextRow {
  const current = lib.current && !isLocalChapterId(lib.current.id) ? lib.current : null
  const row: UpNextRow = { v: SYNC_VERSION, at, current: current ? refTuple(current) : null, queue: [] }
  for (const q of lib.queue.filter((x) => !isLocalChapterId(x.id)).slice(0, UP_NEXT_MAX)) {
    row.queue.push(refTuple(q))
    if (bytes(row) > ROW_BUDGET) {
      row.queue.pop()
      break
    }
  }
  return row
}

function readRef(raw: unknown): RefTuple | null {
  if (!Array.isArray(raw)) return null
  const id = str(raw[0])
  const feedUrl = str(raw[1])
  const url = str(raw[2])
  if (!id || !feedUrl || !url) return null
  return [id, feedUrl, url, str(raw[3]) ?? url, typeof raw[4] === 'string' ? raw[4] : '', Math.max(0, num(raw[5]) ?? 0), Math.max(0, num(raw[6]) ?? 0)]
}

export function parseUpNext(raw: unknown): UpNextRow | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const at = num(r.at)
  if (!at || at <= 0) return null
  const current = readRef(r.current)
  const seen = new Set<string>(current ? [current[0]] : [])
  const queue: RefTuple[] = []
  for (const q of Array.isArray(r.queue) ? r.queue : []) {
    const ref = readRef(q)
    if (ref && !seen.has(ref[0])) {
      seen.add(ref[0])
      queue.push(ref)
    }
  }
  return { v: num(r.v) ?? SYNC_VERSION, at, current, queue }
}

/** A row's episode as this device keeps one: its own copy if it has it, else with the show's picture. */
function refFrom(t: RefTuple, lib: PodcastLibrary): EpisodeRef {
  const [id, feedUrl, url, title, showTitle, durationSec, published] = t
  const known = lib.current?.id === id ? lib.current : lib.queue.find((q) => q.id === id)
  if (known && known.url === url) return known
  const ref: EpisodeRef = { id, feedUrl, url, title, showTitle }
  if (durationSec) ref.durationSec = durationSec
  if (published) ref.published = ms(published)
  const art = lib.shows.find((s) => s.feedUrl === feedUrl)?.artwork
  if (art) ref.artwork = art
  return ref
}

/**
 * The account's episode-on and Up Next here. `keepCurrent`: this device's
 * player has an episode loaded, which stays in it (it is what is playing or
 * paused here); only Up Next is taken.
 */
export function applyUpNext(lib: PodcastLibrary, row: UpNextRow, now: number, keepCurrent: boolean): PodcastLibrary {
  const current = keepCurrent ? lib.current : row.current ? refFrom(row.current, lib) : null
  const queue = row.queue.map((q) => refFrom(q, lib)).filter((q) => q.id !== current?.id)
  return { ...lib, current, queue, updatedAt: now }
}

/** A guest's Up Next meeting the account's: this device's list, then the account's episodes it lacks. */
export function mergeUpNext(lib: PodcastLibrary, row: UpNextRow, now: number): PodcastLibrary {
  const have = new Set([...(lib.current ? [lib.current.id] : []), ...lib.queue.map((q) => q.id)])
  const extra = [...(row.current ? [row.current] : []), ...row.queue].filter((t) => !have.has(t[0])).map((t) => refFrom(t, lib))
  const current = lib.current ?? extra.shift() ?? null
  return extra.length || current !== lib.current ? { ...lib, current, queue: [...lib.queue, ...extra], updatedAt: now } : lib
}
