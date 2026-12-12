// The library's storage: four IndexedDB stores, no server, nothing that leaves
// the device.
//
// A thin hand-rolled wrapper rather than a library, matching the eight other
// Universal Apps that do this (`Universal_PDF/src/lib/recents.ts` is the
// nearest template). IndexedDB's callback API is unpleasant exactly once, in
// `open()`, and everything above it is four promises.
//
// ⚠️ Every entry point here resolves rather than rejects when storage is
// unavailable. Private windows, "block all cookies", a full disk and Safari's
// eviction all produce a database that will not open, and the correct behaviour
// for a music player is to work anyway with an in-memory library that lasts the
// session. A player that shows an error box instead of playing your music has
// its priorities backwards.

import { lyricsLookTimed } from './tags'
import { withLyricsAnswer, type LyricsAnswer } from './lyricsPresence'
import type { Album, Root, Track } from './types'

const DB_NAME = 'unisim-jukebox'
/**
 * ⚠️ Bumped to 2 for the `fixes` store (2026-09-08), to 3 for the `lyrics`
 * cache (2026-09-09), to 4 for the `about` cache (2026-09-13), and to 5 for
 * the `hits` cache (2026-10-28).
 *
 * `onupgradeneeded` below creates only what is missing, so it runs correctly
 * for a brand-new database AND for one already holding somebody's library —
 * dropping and recreating on an upgrade would silently throw away a scan of
 * five thousand files, which is the sort of thing a version bump does when
 * nobody thinks about it.
 */
const DB_VERSION = 5

export const STORE_TRACKS = 'tracks'
export const STORE_ALBUMS = 'albums'
export const STORE_ROOTS = 'roots'
export const STORE_FIXES = 'fixes'
export const STORE_LYRICS = 'lyrics'
export const STORE_ABOUT = 'about'
export const STORE_HITS = 'hits'

let dbPromise: Promise<IDBDatabase | null> | null = null

function open(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null)
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch {
      return resolve(null)
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_TRACKS)) {
        const tracks = db.createObjectStore(STORE_TRACKS, { keyPath: 'id' })
        // The only index the app actually asks for: every album view is
        // "the tracks with this albumId". Artist and title lists are built by
        // walking everything once at startup, which is faster than it sounds
        // and avoids indexes that would need maintaining on every scan.
        tracks.createIndex('albumId', 'albumId', { unique: false })
      }
      if (!db.objectStoreNames.contains(STORE_ALBUMS)) {
        db.createObjectStore(STORE_ALBUMS, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(STORE_ROOTS)) {
        db.createObjectStore(STORE_ROOTS, { keyPath: 'id' })
      }
      // Tidy-up decisions, kept apart from the library they correct.
      //
      // ⚠️ This is the store that makes tidying worth doing. Everything else
      // here is DERIVED and thrown away by a rescan — so without somewhere
      // durable to record them, every fix a person made would be undone the
      // next time they added an album. Fixes are keyed by album id and track
      // id, both of which a rescan of unchanged files reproduces exactly, so
      // they survive and are re-applied.
      if (!db.objectStoreNames.contains(STORE_FIXES)) {
        db.createObjectStore(STORE_FIXES, { keyPath: 'id' })
      }
      // Lyric sheets fetched from LRCLIB, and only those.
      //
      // ⚠️ Nothing read out of the user's OWN files is ever written here. A
      // sheet embedded in a tag is one range read away and always right; a
      // cache of it would be a second copy of the user's data in a place they
      // did not put it, kept in step by nothing. What this store is for is the
      // opposite problem: an online answer is slow, and asking for it again on
      // every play is both rude to a free service and a repeat of the one
      // privacy cost the feature has.
      if (!db.objectStoreNames.contains(STORE_LYRICS)) {
        db.createObjectStore(STORE_LYRICS, { keyPath: 'id' })
      }
      // What Wikipedia said about a track ("About this track"), for the same
      // reason as the lyrics: asked once, not on every play. See `aboutTrack.ts`.
      if (!db.objectStoreNames.contains(STORE_ABOUT)) {
        db.createObjectStore(STORE_ABOUT, { keyPath: 'id' })
      }
      // How each song does in the world (the Hits shelf), for the same reason
      // again: asked once, not every time the shelf is drawn. See `hits.ts`.
      if (!db.objectStoreNames.contains(STORE_HITS)) {
        db.createObjectStore(STORE_HITS, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => {
      const db = request.result
      // Another tab upgrading the schema would otherwise block forever.
      db.onversionchange = () => db.close()
      resolve(db)
    }
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
  return dbPromise
}

function tx<T>(
  store: string,
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  return open().then(
    (db) =>
      new Promise<T | null>((resolve) => {
        if (!db) return resolve(null)
        let request: IDBRequest<T>
        try {
          request = run(db.transaction(store, mode).objectStore(store))
        } catch {
          return resolve(null)
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => resolve(null)
      }),
  )
}

// ── Tracks ───────────────────────────────────────────────────────────────────

export async function allTracks(): Promise<Track[]> {
  return (await tx<Track[]>(STORE_TRACKS, 'readonly', (s) => s.getAll())) ?? []
}

/**
 * Write a batch of tracks in ONE transaction.
 *
 * ⚠️ Batched because it has to be. A scan of 5,000 files that opens a
 * transaction per track spends most of its time on transaction overhead and
 * makes the tab unresponsive; `scan.ts` therefore hands these over in chunks as
 * it streams, which is also what lets the first albums appear while the count
 * is still climbing.
 */
export async function putTracks(tracks: Track[]): Promise<void> {
  if (tracks.length === 0) return
  const db = await open()
  if (!db) return
  await new Promise<void>((resolve) => {
    let t: IDBTransaction
    try {
      t = db.transaction(STORE_TRACKS, 'readwrite')
    } catch {
      return resolve()
    }
    const store = t.objectStore(STORE_TRACKS)
    for (const track of tracks) store.put(track)
    t.oncomplete = () => resolve()
    t.onerror = () => resolve()
    t.onabort = () => resolve()
  })
}

/** Keep whether these tracks carry words (`Track.hasLyrics`), in one transaction. */
export async function setHasLyrics(found: ReadonlyMap<string, LyricsAnswer>): Promise<void> {
  if (found.size === 0) return
  const db = await open()
  if (!db) return
  await new Promise<void>((resolve) => {
    let t: IDBTransaction
    try {
      t = db.transaction(STORE_TRACKS, 'readwrite')
    } catch {
      return resolve()
    }
    const store = t.objectStore(STORE_TRACKS)
    for (const [id, answer] of found) {
      const get = store.get(id)
      get.onsuccess = () => {
        const track = get.result as Track | undefined
        if (!track) return
        const next = withLyricsAnswer(track, answer)
        if (next !== track) store.put(next)
      }
    }
    t.oncomplete = () => resolve()
    t.onerror = () => resolve()
    t.onabort = () => resolve()
  })
}

/** Fill in a duration learnt at playback time. */
export async function setDuration(id: string, durationSec: number): Promise<void> {
  const db = await open()
  if (!db) return
  await new Promise<void>((resolve) => {
    let t: IDBTransaction
    try {
      t = db.transaction(STORE_TRACKS, 'readwrite')
    } catch {
      return resolve()
    }
    const store = t.objectStore(STORE_TRACKS)
    const get = store.get(id)
    get.onsuccess = () => {
      const track = get.result as Track | undefined
      if (track) store.put({ ...track, durationSec })
    }
    t.oncomplete = () => resolve()
    t.onerror = () => resolve()
    t.onabort = () => resolve()
  })
}

// ── Albums ───────────────────────────────────────────────────────────────────

export async function allAlbums(): Promise<Album[]> {
  return (await tx<Album[]>(STORE_ALBUMS, 'readonly', (s) => s.getAll())) ?? []
}

export async function putAlbums(albums: Album[]): Promise<void> {
  if (albums.length === 0) return
  const db = await open()
  if (!db) return
  await new Promise<void>((resolve) => {
    let t: IDBTransaction
    try {
      t = db.transaction(STORE_ALBUMS, 'readwrite')
    } catch {
      return resolve()
    }
    const store = t.objectStore(STORE_ALBUMS)
    for (const album of albums) store.put(album)
    t.oncomplete = () => resolve()
    t.onerror = () => resolve()
    t.onabort = () => resolve()
  })
}

export async function deleteAlbum(id: string): Promise<void> {
  await tx(STORE_ALBUMS, 'readwrite', (s) => s.delete(id))
}

/**
 * Replace the whole tracks+albums picture in one go.
 *
 * ⚠️ Used after a MERGE — adding a folder, removing one — where the result is
 * computed in memory from what was there plus what just arrived (`lib/roots.ts`)
 * and the database's job is simply to end up matching. Deleting the rows that
 * went away one id at a time is the obvious alternative and it is worse: the
 * set of removed ids is exactly the thing the merge does not compute, so it
 * would have to be derived by diffing, and a diff that is wrong leaves orphan
 * tracks that appear in the library and cannot be played.
 *
 * Clear-then-write in ONE transaction, so a failure halfway cannot leave the
 * library empty.
 */
export async function replaceLibrary(tracks: Track[], albums: Album[]): Promise<void> {
  const db = await open()
  if (!db) return
  await new Promise<void>((resolve) => {
    let t: IDBTransaction
    try {
      t = db.transaction([STORE_TRACKS, STORE_ALBUMS], 'readwrite')
    } catch {
      return resolve()
    }
    const trackStore = t.objectStore(STORE_TRACKS)
    const albumStore = t.objectStore(STORE_ALBUMS)
    trackStore.clear()
    albumStore.clear()
    for (const track of tracks) trackStore.put(track)
    for (const album of albums) albumStore.put(album)
    t.oncomplete = () => resolve()
    t.onerror = () => resolve()
    t.onabort = () => resolve()
  })
}

// ── Roots ────────────────────────────────────────────────────────────────────

export async function allRoots(): Promise<Root[]> {
  return (await tx<Root[]>(STORE_ROOTS, 'readonly', (s) => s.getAll())) ?? []
}

export async function putRoot(root: Root): Promise<void> {
  await tx(STORE_ROOTS, 'readwrite', (s) => s.put(root))
}

export async function deleteRoot(id: string): Promise<void> {
  await tx(STORE_ROOTS, 'readwrite', (s) => s.delete(id))
}

// ── Fixes ────────────────────────────────────────────────────────────────────

export type Fix =
  | { id: string; kind: 'cover'; albumId: string; blob: Blob }
  | { id: string; kind: 'album'; trackId: string; albumId: string }

export const coverFixId = (albumId: string) => `cover:${albumId}`
export const albumFixId = (trackId: string) => `album:${trackId}`

export async function allFixes(): Promise<Fix[]> {
  return (await tx<Fix[]>(STORE_FIXES, 'readonly', (s) => s.getAll())) ?? []
}

export async function putFixes(fixes: Fix[]): Promise<void> {
  if (fixes.length === 0) return
  const db = await open()
  if (!db) return
  await new Promise<void>((resolve) => {
    let t: IDBTransaction
    try {
      t = db.transaction(STORE_FIXES, 'readwrite')
    } catch {
      return resolve()
    }
    const store = t.objectStore(STORE_FIXES)
    for (const fix of fixes) store.put(fix)
    t.oncomplete = () => resolve()
    t.onerror = () => resolve()
    t.onabort = () => resolve()
  })
}

export async function clearFixes(): Promise<void> {
  await tx(STORE_FIXES, 'readwrite', (s) => s.clear())
}

// ── Lyrics fetched online ────────────────────────────────────────────────────

/**
 * One answer from LRCLIB, kept so it is only asked for once.
 *
 * ⚠️ `raw` is null for "we asked, and there is no sheet for this track". That
 * is a real answer and it has to be stored, or every play of a track nobody has
 * transcribed sends the same request again — which is the whole cost of the
 * feature, repeated indefinitely, for no result.
 */
export interface LyricRecord {
  /** The track id, which is stable across a rescan of unchanged files. */
  id: string
  raw: string | null
  /** True when LRCLIB says the track has no words at all. */
  instrumental?: boolean
  at: number
  /**
   * `'upload'` for a lyrics file the person added themselves — which wins over
   * the file's own tags and over lrclib from then on. `'folder'` for a `.lrc`
   * found beside the song when its folder was scanned (`lib/folderLyrics.ts`):
   * second only to an upload. `'import'` for one brought in from a folder of
   * `.lrc` files picked in Tune (`lib/importLyrics.ts`): treated like
   * `'folder'`, but never dropped by a rescan. Absent for lrclib's.
   */
  source?: 'upload' | 'folder' | 'import'
  /**
   * The cache's shape. Records from before 2026-09-10 have none, and a "not
   * found" among them is asked again — see `cacheUsable` in `lrclib.ts`.
   */
  v?: number
}

export async function getLyricRecord(trackId: string): Promise<LyricRecord | null> {
  return (await tx<LyricRecord>(STORE_LYRICS, 'readonly', (s) => s.get(trackId))) ?? null
}

export async function putLyricRecord(record: LyricRecord): Promise<void> {
  await tx(STORE_LYRICS, 'readwrite', (s) => s.put(record))
  lyricRecordsChanged()
}

export async function deleteLyricRecord(trackId: string): Promise<void> {
  await tx(STORE_LYRICS, 'readwrite', (s) => s.delete(trackId))
  lyricRecordsChanged()
}

/** The lyrics files the person added themselves — what a backup carries (`lib/backup.ts`). */
export async function uploadedLyrics(): Promise<{ id: string; raw: string }[]> {
  const all = (await tx<LyricRecord[]>(STORE_LYRICS, 'readonly', (s) => s.getAll())) ?? []
  return all.filter((r) => r.source === 'upload' && typeof r.raw === 'string' && r.raw.trim() !== '').map((r) => ({ id: r.id, raw: r.raw! }))
}

/**
 * "Forget the lyrics I've downloaded" — offered on the Settings page. Only
 * lrclib's answers: the person's own files (picked, beside the songs, imported)
 * are theirs, not downloads, and stay (2026-12-12, the `.lrc` import).
 */
export async function clearLyrics(): Promise<void> {
  const all = (await tx<LyricRecord[]>(STORE_LYRICS, 'readonly', (s) => s.getAll())) ?? []
  const downloaded = all.filter((r) => !r.source).map((r) => r.id)
  if (downloaded.length === 0) return
  await tx(STORE_LYRICS, 'readwrite', (s) => {
    for (const id of downloaded) s.delete(id)
    return s.count()
  })
  lyricRecordsChanged()
}

/** The tracks with a lyrics file kept for them that has words in it — `lib/lyricRecords.ts`. */
export async function lyricRecordIds(): Promise<Map<string, KeptLyrics>> {
  const kept = new Map<string, KeptLyrics>()
  const all = (await tx<LyricRecord[]>(STORE_LYRICS, 'readonly', (s) => s.getAll())) ?? []
  for (const r of all) {
    if (typeof r.raw !== 'string' || r.raw.trim() === '') continue
    kept.set(r.id, { timed: lyricsLookTimed(r.raw), own: r.source === 'upload' || r.source === 'folder' || r.source === 'import' })
  }
  return kept
}

/**
 * A lyrics file kept for a track: whether it's timed, and whether it's the
 * person's own (`'upload'` or `'folder'`), which wins over the song's tags.
 */
export interface KeptLyrics {
  timed: boolean
  own: boolean
}

/** Told whenever a lyrics file is kept, dropped or cleared. */
const lyricRecordListeners = new Set<() => void>()
export function onLyricRecordsChanged(listener: () => void): () => void {
  lyricRecordListeners.add(listener)
  return () => lyricRecordListeners.delete(listener)
}
function lyricRecordsChanged(): void {
  for (const listener of lyricRecordListeners) listener()
}

/** How many of lrclib's answers are kept (not the person's own files). */
export async function countLyrics(): Promise<number> {
  const all = (await tx<LyricRecord[]>(STORE_LYRICS, 'readonly', (s) => s.getAll())) ?? []
  return all.filter((r) => !r.source).length
}

// ── About this track ─────────────────────────────────────────────────────────

/** One Wikipedia article's opening, as "About this track" shows it. */
export interface WikiPage {
  title: string
  url: string
  paragraphs: string[]
  /** The article's picture, on upload.wikimedia.org, or null. */
  thumbnail: string | null
}

/**
 * What Wikipedia said about one track, kept so it is only asked once.
 *
 * ⚠️ Both null is a real answer — "asked, nothing found" — and it is stored,
 * for the reason `LyricRecord` gives. `aboutTrack.ts` asks again after three
 * days rather than never.
 */
export interface AboutRecord {
  id: string
  song: WikiPage | null
  artist: WikiPage | null
  at: number
  v: number
}

export async function getAboutRecord(trackId: string): Promise<AboutRecord | null> {
  return (await tx<AboutRecord>(STORE_ABOUT, 'readonly', (s) => s.get(trackId))) ?? null
}

export async function putAboutRecord(record: AboutRecord): Promise<void> {
  await tx(STORE_ABOUT, 'readwrite', (s) => s.put(record))
}

/** "Forget them" under About this track, on the Settings page. */
export async function clearAbout(): Promise<void> {
  await tx(STORE_ABOUT, 'readwrite', (s) => s.clear())
}

export async function countAbout(): Promise<number> {
  return (await tx<number>(STORE_ABOUT, 'readonly', (s) => s.count())) ?? 0
}

// ── Hits ─────────────────────────────────────────────────────────────────────

/**
 * How one song does in the world, for the Hits shelf (`hits.ts`).
 *
 * ⚠️ All nulls is a real answer — "asked, none of them knows this song" — and
 * is kept, so the next pass does not ask again; `hits.ts` asks again later.
 */
export interface HitRecord {
  id: string
  /** The song's MusicBrainz recording, as ListenBrainz matched it. */
  mbid: string | null
  /** Plays worldwide, on ListenBrainz. */
  listens: number | null
  /** People who played it, on ListenBrainz. */
  listeners: number | null
  /** MusicBrainz's community rating, 0–5, and how many voted. */
  rating: number | null
  votes: number | null
  /** Awards the song received, on Wikidata. */
  awards: number | null
  /**
   * False: only plays asked so far (the fast pass, `lookUpPlays`); the rating
   * and awards wait for "Add ratings and awards" (`lookUpDeep`). Absent on
   * answers kept before 2026-11-01, which asked all three at once.
   */
  deep?: boolean
  at: number
  v: number
}

export async function allHitRecords(): Promise<HitRecord[]> {
  return (await tx<HitRecord[]>(STORE_HITS, 'readonly', (s) => s.getAll())) ?? []
}

export async function putHitRecord(record: HitRecord): Promise<void> {
  await tx(STORE_HITS, 'readwrite', (s) => s.put(record))
}

/** "Forget them" under the Hits switch, on the Settings page. */
export async function clearHits(): Promise<void> {
  await tx(STORE_HITS, 'readwrite', (s) => s.clear())
}

// ── Wholesale ────────────────────────────────────────────────────────────────

/**
 * Empty the library.
 *
 * The roots are cleared too. Anything else would leave the app holding a folder
 * permission for a library it no longer has, which is the one state that is
 * harder to explain than either "no folder" or "a folder with music in it".
 */
export async function clearLibrary(): Promise<void> {
  const db = await open()
  if (!db) return
  await new Promise<void>((resolve) => {
    let t: IDBTransaction
    try {
      t = db.transaction([STORE_TRACKS, STORE_ALBUMS, STORE_ROOTS, STORE_FIXES, STORE_LYRICS], 'readwrite')
    } catch {
      return resolve()
    }
    t.objectStore(STORE_TRACKS).clear()
    t.objectStore(STORE_ALBUMS).clear()
    t.objectStore(STORE_ROOTS).clear()
    // ⚠️ Fixes and downloaded lyrics go too, but ONLY here. "Forget this
    // library" means forget it; `clearScanned` (which a rescan uses)
    // deliberately leaves them, because that is the whole reason they are
    // stored separately.
    t.objectStore(STORE_FIXES).clear()
    t.objectStore(STORE_LYRICS).clear()
    t.oncomplete = () => resolve()
    t.onerror = () => resolve()
    t.onabort = () => resolve()
  })
  lyricRecordsChanged()
}

/**
 * Drop the tracks and albums but KEEP the roots.
 *
 * This is what "Rescan folder" runs, and keeping the root is the entire point:
 * the folder permission is the expensive thing to re-acquire (on Chromium it
 * costs a click, on Firefox it costs the whole picker again), while the index
 * is cheap to rebuild.
 */
export async function clearScanned(): Promise<void> {
  const db = await open()
  if (!db) return
  await new Promise<void>((resolve) => {
    let t: IDBTransaction
    try {
      t = db.transaction([STORE_TRACKS, STORE_ALBUMS], 'readwrite')
    } catch {
      return resolve()
    }
    t.objectStore(STORE_TRACKS).clear()
    t.objectStore(STORE_ALBUMS).clear()
    t.oncomplete = () => resolve()
    t.onerror = () => resolve()
    t.onabort = () => resolve()
  })
}
