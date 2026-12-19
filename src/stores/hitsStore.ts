import { create } from 'zustand'
import { AWARDS_MIN_LISTENERS, BusyError, PLAYS_BATCH, keepAll, lookUpDeep, lookUpPlays, recordFresh, wantsDeep, type HitRecord } from '../lib/hits'
import { drainNative, listenNative, nativeBatches, nativeDeep, nativeHits, startNative, stopNative, type Lookup, type NativeBatch, type NativeDeep } from '../lib/hitsNative'
import { allHitRecords, clearHits } from '../lib/library'
import { isExampleTrack } from '../lib/exampleLibrary'
import { useLibraryStore } from './libraryStore'
import { useSettingsStore } from './settingsStore'
import type { Track } from '../lib/types'
import { getT } from '../i18n/runtime.ts'
import { barsHits, nativePlatform } from '../lib/nativeFile'
import { noticeOnPhone, onNoticeStop, withdrawNotice } from '../lib/trackNotify'

// The Hits shelf's answers, and the slow pass that fills them in. `lib/hits.ts`
// decides what may be asked and how; this decides WHEN: only while the switch
// is on, the shelf is wanted, and a real library is ready — never during a
// trial of the example library.
//
// Two passes, one after the other (James, 2026-11-01): plays for every song,
// `PLAYS_BATCH` at a time, then — only with `hitsDeep` on — ratings and awards
// for the songs the world plays (`wantsDeep`), one song at a time with a pause
// between (`GAP_MS` — MusicBrainz asks for a second). Answers are published
// every `PUBLISH_MS`, never per song, because every publish re-ranks the shelf.

/** Between songs in the ratings-and-awards pass: MusicBrainz asks for no more than one request a second. */
const GAP_MS = 1100
/** Between plays batches: ListenBrainz allows 30 requests in 10 s, and each batch is two. */
const BATCH_GAP_MS = 1000
/** How often answers found so far are shown. */
const PUBLISH_MS = 4000
/** Offline, or a service down: try again after this. */
const RETRY_MS = 5 * 60 * 1000
/**
 * Paused from the shelf (James, 2026-10-30: "allow the user to pause the
 * download"). Kept on the device until Resume — a pause for being on mobile
 * data should not quietly end at the next launch. Not a setting: it is where
 * this device's lookups got to, not how the app is tuned.
 */
const PAUSED_KEY = 'jukebox:hits-paused'

function readPaused(): boolean {
  try {
    return localStorage.getItem(PAUSED_KEY) === '1'
  } catch {
    return false
  }
}

interface HitsState {
  records: ReadonlyMap<string, HitRecord>
  /** The pass is running now. */
  busy: boolean
  /**
   * Between passes because a service asked to wait (`BusyError`), with more to
   * look up: the screen is kept on through it (`NativeApp`), or the phone
   * locked in the gap and the pass stopped with it (James, 2026-11-14).
   * Not while offline: that wait has no end in sight.
   */
  waiting: boolean
  /** Paused from the shelf: nothing is asked until Resume. */
  paused: boolean
  setPaused(paused: boolean): void
  /** Settings ▸ "Forget them": every answer gone, asked again while the switch is on. */
  forget(): Promise<void>
}

export const useHitsStore = create<HitsState>((set) => ({
  records: new Map(),
  busy: false,
  waiting: false,
  paused: readPaused(),
  setPaused(paused) {
    try {
      if (paused) localStorage.setItem(PAUSED_KEY, '1')
      else localStorage.removeItem(PAUSED_KEY)
    } catch { /* storage off — paused until the app closes */ }
    set({ paused })
    kick()
  },
  async forget() {
    stop()
    // The iPhone's lookup too, and its answers not yet taken: they would bring the forgotten ones back.
    if (nativeHits()) await stopNative(true)
    await clearHits()
    skipped.clear()
    set({ records: new Map() })
    kick()
  },
}))

/** Whether this song is one to ask about: a title, an artist, and not one of the example's made-up songs. */
export function askable(track: Track): boolean {
  return !!track.title && !!(track.artist ?? track.albumArtist) && !isExampleTrack(track)
}

/** How far the pass has got: the songs with a fresh answer, of all those to ask about. */
export function hitsProgress(records: ReadonlyMap<string, HitRecord>, tracks: readonly Track[], now = Date.now()): { done: number; total: number } {
  const asked = tracks.filter(askable)
  return { done: asked.filter((track) => recordFresh(records.get(track.id), now)).length, total: asked.length }
}

/**
 * How far ratings and awards have got: of the songs the world plays (enough
 * listeners), those asked. Total 0 = nothing for that pass to do.
 */
export function deepProgress(records: ReadonlyMap<string, HitRecord>, tracks: readonly Track[], now = Date.now()): { done: number; total: number } {
  let done = 0
  let total = 0
  for (const track of tracks) {
    const r = records.get(track.id)
    if (!askable(track) || !r || !recordFresh(r, now) || !r.mbid) continue
    if (wantsDeep(r)) total++
    else if (r.deep === true && (r.listeners ?? 0) >= AWARDS_MIN_LISTENERS) {
      done++
      total++
    }
  }
  return { done, total }
}

/**
 * The pass going on now, for a progress line: plays until every song has them,
 * then ratings and awards while `hitsDeep` (`deepOn`) is on. `deep` says which.
 */
export function activeProgress(records: ReadonlyMap<string, HitRecord>, tracks: readonly Track[], deepOn: boolean, now = Date.now()): { done: number; total: number; deep: boolean } {
  const plays = hitsProgress(records, tracks, now)
  if (plays.done < plays.total || !deepOn) return { ...plays, deep: false }
  return { ...deepProgress(records, tracks, now), deep: true }
}

/** Unanswerable this session (a lookup that threw for those songs) — not asked again until a reload. */
const skipped = new Set<string>()
const skippedDeep = new Set<string>()
let controller: AbortController | null = null
let retry: ReturnType<typeof setTimeout> | null = null
/** The kept answers are in — before that, every song would look unasked. */
let loaded = false
/** iPhone: a pass is with the app (`nativePass`), which owns the Hits card meanwhile. */
let nativeGoing = false
/** Ends `nativePass`' wait: true = every batch answered, false = stopped. */
let nativeSettle: ((done: boolean) => void) | null = null
/** The wait in `retry` is for the app's lookup, which a return to the screen can start again at once. */
let retryForNative = false

/** The real library is in: not still loading or scanning, and not a trial of the example. */
function libraryReady(): boolean {
  const lib = useLibraryStore.getState()
  return !lib.trying && lib.status === 'ready' && lib.tracks.length > 0
}

function wanted(): boolean {
  const s = useSettingsStore.getState()
  return loaded && !barsHits() && !useHitsStore.getState().paused && s.hitsOnline === true && s.hitsShelf && libraryReady()
}

function stop(): void {
  // ⚠️ Always on iPhone, not only while a run is going: a run stopped earlier
  // keeps its queue and asked iOS for a processing window, which must not go
  // on asking once the switch is off, the shelf paused or the library changed.
  // Also where Hits is barred (a store build over a debug one that left a queue).
  if (nativeHits()) void stopNative(false)
  controller?.abort()
  controller = null
  if (retry) clearTimeout(retry)
  retry = null
  useHitsStore.setState({ waiting: false })
}

/** Start the pass if it should run and isn't; stop it if it shouldn't. Safe to call as often as anything changes. */
function kick(): void {
  if (!wanted()) {
    stop()
    return
  }
  if (controller || retry) return
  void pass()
}

function later(ms: number, busyService = false): void {
  retryForNative = false
  if (retry) clearTimeout(retry)
  useHitsStore.setState({ waiting: busyService })
  retry = setTimeout(() => {
    retry = null
    useHitsStore.setState({ waiting: false })
    kick()
  }, ms)
}

/** Store and show answers the app's lookup found. */
async function keepNative(records: HitRecord[]): Promise<void> {
  if (records.length === 0) return
  await keepAll(records)
  useHitsStore.setState({ records: new Map([...useHitsStore.getState().records, ...records.map((r) => [r.id, r] as const)]) })
}

/** A deep answer's song as it is now, for reading the answer onto (`recordsFromAnswers`). */
function lookupNow(): Lookup {
  let tracks: Map<string, Track> | null = null
  return (id) => {
    tracks ??= new Map(useLibraryStore.getState().tracks.map((t) => [t.id, t] as const))
    const record = useHitsStore.getState().records.get(id)
    const track = tracks.get(id)
    return record && track ? { record, track } : null
  }
}

/**
 * Take the app's answers in. Stop pressed on its card (`stopped`): pause, as
 * Pause on the Hits card does, so it stays stopped until Resume.
 */
function drainApp(): Promise<{ going: boolean; queued: number; stopped: boolean }> {
  return drainNative(keepNative, lookupNow(), libraryReady).then((result) => {
    if (result.stopped && !useHitsStore.getState().paused) useHitsStore.getState().setPaused(true)
    return result
  })
}

/** Take the app's answers in; if it has stopped meanwhile (the event lost while the page slept), end the wait. */
function drainAndSettle(): Promise<void> {
  return drainApp().then(({ going, queued }) => {
    if (nativeGoing && !going) nativeSettle?.(queued === 0)
  }).catch(() => {})
}

/** One hand-over to the app: what to ask, and the card's count when it starts. */
interface NativeWork {
  items: Array<NativeBatch | NativeDeep>
  done: number
  total: number
  /** Ratings and awards: the card says so. */
  deep?: boolean
}

/**
 * iPhone and iPad: a pass handed to the app (`hitsNative.ts`,
 * `HitsLookupPlugin.swift`) so it goes on with the app in the background. The
 * page reads the answers as they come (`batch` events, and on coming back),
 * and waits here until the queue is done (true) or the app stopped (false:
 * offline, a failure, or iOS ended its time with no music playing; the queue
 * is kept and `later` tries again). `work` says what is left, given the songs
 * already handed over (it marks the ones it hands); songs added meanwhile get
 * a new run. Plays first (`playsWork`), then ratings and awards (`deepWork`).
 */
async function nativePass(mine: AbortController, work: (handed: Set<string>) => Promise<NativeWork | null>): Promise<boolean> {
  const handed = new Set<string>()
  for (;;) {
    if (mine.signal.aborted || !wanted()) return false
    const next = await work(handed)
    if (!next) return true
    if (next.items.length === 0) continue
    const t = getT()
    const notice = {
      title: t('shelves.hits_notice_title'),
      progress: t(next.deep ? 'shelves.hits_deep_looking' : 'shelves.hits_notice_progress', { done: '{done}', total: '{total}' }),
      paused: t('shelves.hits_notice_paused', { done: '{done}', total: '{total}' }),
      stop: t('shelves.hits_notice_stop'),
      done: next.done,
      total: next.total,
    }
    // This hand-over's own: an event from an earlier one (`startNative`'s
    // ⚠️) is not this one ending, and its settle is already spent.
    const run = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    let settle: (done: boolean) => void = () => {}
    const settled = new Promise<boolean>((resolve) => { settle = resolve })
    nativeSettle = settle
    const onAbort = () => settle(false)
    mine.signal.addEventListener('abort', onAbort)
    const subs = await Promise.all([
      listenNative('batch', () => void drainAndSettle()),
      listenNative('finished', (e) => {
        if (e.run === run) void drainApp().catch(() => {}).finally(() => settle(true))
      }),
      listenNative('stopped', (e) => {
        if (e.run === run) void drainApp().catch(() => {}).finally(() => settle(false))
      }),
    ]).catch(() => [])
    try {
      await startNative(next.items, notice, run)
      nativeGoing = true
      if (mine.signal.aborted) {
        void stopNative(false)
        return false
      }
      if (!(await settled)) {
        if (!mine.signal.aborted) {
          later(RETRY_MS)
          retryForNative = true
        }
        return false
      }
    } catch {
      later(RETRY_MS)
      return false
    } finally {
      nativeGoing = false
      nativeSettle = null
      mine.signal.removeEventListener('abort', onAbort)
      for (const sub of subs) void sub.remove()
    }
  }
}

/** The plays still to ask: every song without a fresh answer. */
async function playsWork(handed: Set<string>): Promise<NativeWork | null> {
  const now = Date.now()
  const { records } = useHitsStore.getState()
  const all = useLibraryStore.getState().tracks.filter(askable)
  const todo = all.filter((t) => !handed.has(t.id) && !recordFresh(records.get(t.id), now))
  if (todo.length === 0) return null
  for (const track of todo) handed.add(track.id)
  return { items: nativeBatches(todo, PLAYS_BATCH), done: all.length - todo.length, total: all.length }
}

/** Ratings and awards still to ask, while asked for: the songs `wantsDeep`, as the page's own loop picks them. */
async function deepWork(handed: Set<string>): Promise<NativeWork | null> {
  if (useSettingsStore.getState().hitsDeep !== true) return null
  const now = Date.now()
  const { records } = useHitsStore.getState()
  const due: Array<{ record: HitRecord; track: Track }> = []
  for (const track of useLibraryStore.getState().tracks) {
    const record = records.get(track.id)
    if (!askable(track) || handed.has(track.id) || skippedDeep.has(track.id) || !record || !recordFresh(record, now) || !wantsDeep(record)) continue
    handed.add(track.id)
    due.push({ record, track })
  }
  if (due.length === 0) return null
  const { items, settled } = nativeDeep(due)
  await keepNative(settled)
  const { done, total } = deepProgress(useHitsStore.getState().records, useLibraryStore.getState().tracks, Date.now())
  return { items, done, total, deep: true }
}

async function pass(): Promise<void> {
  const mine = new AbortController()
  controller = mine
  useHitsStore.setState({ busy: true })
  const found = new Map<string, HitRecord>()
  let lastPublish = Date.now()
  const flush = () => {
    if (found.size === 0) return
    useHitsStore.setState({ records: new Map([...useHitsStore.getState().records, ...found]) })
    found.clear()
    lastPublish = Date.now()
  }
  /** True: carry on. False: stop this pass (asked to wait, or offline — `later` is set). */
  const survive = (error: unknown, ids: readonly string[], into: Set<string>): boolean => {
    if (mine.signal.aborted) return false
    if (error instanceof BusyError) {
      later(error.retryAfterMs, true)
      return false
    }
    // Offline is the ordinary case for a local-file player: stop, come back.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      later(RETRY_MS)
      return false
    }
    for (const id of ids) into.add(id)
    return true
  }
  try {
    // 1. Plays, `PLAYS_BATCH` songs at a time: by the app itself on iPhone,
    // so it carries on in the background (`hitsNative.ts`).
    if (nativeHits()) {
      // What the app found before the library was in (the launch drain waits for it).
      await drainApp().catch(() => {})
      // 2. on iPhone too: ratings and awards, by the app, one song at a time;
      // never the page's own loop below as well (two askers, and MusicBrainz
      // refuses some: those songs were kept with no rating).
      if (await nativePass(mine, playsWork)) await nativePass(mine, deepWork)
      return
    }
    for (;;) {
      if (mine.signal.aborted || !wanted()) return
      const now = Date.now()
      const { records } = useHitsStore.getState()
      const batch = useLibraryStore
        .getState()
        .tracks.filter((t) => askable(t) && !skipped.has(t.id) && !found.has(t.id) && !recordFresh(records.get(t.id), now))
        .slice(0, PLAYS_BATCH)
      if (batch.length === 0) break
      try {
        for (const record of await lookUpPlays(batch, mine.signal)) found.set(record.id, record)
      } catch (error) {
        if (!survive(error, batch.map((t) => t.id), skipped)) return
      }
      if (Date.now() - lastPublish >= PUBLISH_MS) flush()
      await new Promise((r) => setTimeout(r, BATCH_GAP_MS))
    }
    flush()
    // 2. Ratings and awards, once asked for, one song at a time.
    for (;;) {
      if (mine.signal.aborted || !wanted() || useSettingsStore.getState().hitsDeep !== true) return
      const now = Date.now()
      const records = new Map([...useHitsStore.getState().records, ...found])
      const due = (r: HitRecord | undefined): r is HitRecord => !!r && recordFresh(r, now) && wantsDeep(r)
      const track = useLibraryStore.getState().tracks.find((t) => askable(t) && !skippedDeep.has(t.id) && due(records.get(t.id)))
      const record = track && records.get(track.id)
      if (!track || !due(record)) break
      try {
        found.set(track.id, await lookUpDeep(record, track, mine.signal))
      } catch (error) {
        if (!survive(error, [track.id], skippedDeep)) return
      }
      if (Date.now() - lastPublish >= PUBLISH_MS) flush()
      await new Promise((r) => setTimeout(r, GAP_MS))
    }
  } finally {
    flush()
    if (controller === mine) controller = null
    // ⚠️ Only if no newer pass has started: a Resume straight after a Pause
    // starts one while this one is still in its gap between songs.
    if (!controller) useHitsStore.setState({ busy: false })
  }
}

// ── Wiring ───────────────────────────────────────────────────────────────────

// iPhone/iPad (`barsHits`): answers kept from an earlier build stay unread, so
// no plays line, rating or award shows anywhere.
void (barsHits() ? Promise.resolve([]) : allHitRecords()).then(async (list) => {
  // Anything learnt before the stored answers arrived wins: it is newer.
  useHitsStore.setState({ records: new Map([...list.map((r) => [r.id, r] as const), ...useHitsStore.getState().records]) })
  // What the app's lookup found before the app was last closed.
  if (nativeHits() && !barsHits()) await drainApp().catch(() => {})
  loaded = true
  kick()
})

useSettingsStore.subscribe((now, before) => {
  // Ratings and awards off on iPhone: `wanted()` doesn't ask about them, so
  // the app's queue of them would go on; stop it, and the pass starts again
  // without them.
  if (nativeHits() && before.hitsDeep === true && now.hitsDeep !== true) stop()
  if (now.hitsOnline !== before.hitsOnline || now.hitsShelf !== before.hitsShelf || now.hitsDeep !== before.hitsDeep) kick()
})
useLibraryStore.subscribe((now, before) => {
  if (now.trying !== before.trying || now.status !== before.status || now.tracks !== before.tracks) kick()
})
if (typeof window !== 'undefined') window.addEventListener('online', () => kick())

// ── With the app away ───────────────────────────────────────────────────────
// James, 2026-10-30: "check that if they are downloading and minimise the app
// that it continues to download. Ideally with a notification saying it's
// downloading in background".
//
// ⚠️ ON THE IPHONE THE PAGE CANNOT CARRY ON: it stops within a second of the
// app leaving the screen (probe 3, in `ios/App/App/JukeboxEngine.swift`),
// music playing or not. So since 2026-12-19 (James: "is there a way to get the
// hits lookup to continue in the background when app is minimised?") the
// PLAYS pass is the app's own there (`nativePass`, `hitsNative.ts`,
// `HitsLookupPlugin.swift`), and ratings and awards too since the same day
// ("can you make that counting continue on minimise too"): it goes on while
// music plays, ~30 s without, then in a processing window iOS picks (on
// charge); the app owns the card while it runs. ⚠️ Ratings and awards start
// only from the page: if plays finish while the app is away, they wait for it
// to be opened (only the page knows which songs are due).
// On Android the page goes on while the app is kept alive (the music's own
// service does that while playing), so there the card counts up instead,
// quietly (its own LOW channel, `NotifyPlugin.java`) with a Stop button that
// pauses (the iPhone card has one too), and goes when the pass
// is done. Either way it goes as soon as the app is back on screen. Only with
// notifications already allowed (`noticeOnPhone`): nothing is asked for here.
let noticed = false
function noticeAway(): void {
  if (typeof document === 'undefined') return
  // ⚠️ iPhone and iPad: never the page's card. The app's lookup owns it
  // (`HitsLookupPlugin`: counting, Stop, "Paused" only when iOS ended its
  // time). The page's own said "Paused … Open it to carry on" the moment the
  // app went away, from before the lookup carried on; it showed again over a
  // running lookup when a stale event ended the page's wait (James's
  // screenshot, 2026-12-19: "Why does it say paused").
  if (nativeHits()) return
  const away = document.visibilityState === 'hidden' && useHitsStore.getState().busy
  const progress = away ? activeProgress(useHitsStore.getState().records, useLibraryStore.getState().tracks, useSettingsStore.getState().hitsDeep === true) : { done: 0, total: 0, deep: false }
  if (!away || progress.done >= progress.total) {
    if (noticed) withdrawNotice('hits')
    noticed = false
    return
  }
  const t = getT()
  const counts = { done: t.num(progress.done), total: t.num(progress.total) }
  noticeOnPhone('hits', t('shelves.hits_notice_title'), t(progress.deep ? 'shelves.hits_deep_looking' : 'shelves.hits_notice_progress', counts), t('shelves.hits_notice_stop'))
  noticed = true
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', noticeAway)
// Android: Stop on that card pauses, as Pause on the Hits card does (the iPhone's is the app's: `drainApp`).
if (nativePlatform() === 'android') onNoticeStop(() => useHitsStore.getState().setPaused(true))

// iPhone, back on screen: take in what the app found while away, and if it had
// to stop (no music, so iOS ended its time) start again now, not in five minutes.
if (typeof document !== 'undefined' && nativeHits()) {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !loaded) return
    // The check waits a tick: a stop found by the drain ends the pass through
    // several awaits, and only then is the retry set and the pass let go.
    void drainAndSettle().then(() => setTimeout(() => {
      if (!retryForNative || controller || !retry) return
      clearTimeout(retry)
      retry = null
      retryForNative = false
      useHitsStore.setState({ waiting: false })
      kick()
    }, 0))
  })
}
useHitsStore.subscribe((now, before) => {
  if (noticed && (now.records !== before.records || now.busy !== before.busy)) noticeAway()
})
