// The Podcasts tab's state (phone app; James, 2026-12-05: "Could we add an
// Overcast-like podcast tab to Jukebox?"). What is followed, played and queued
// is ONE document (`lib/podcasts/library.ts`), saved on this device under
// `LIBRARY_KEY`; signed in, it follows the account (`podcasts/accountSync.ts`). The feeds' episodes are a
// cache (`podcasts/cache.ts`), the downloads a list of files on this phone
// (`podcasts/downloads.ts`), the sound a player of its own
// (`podcasts/player.ts`).
//
// ⚠️ THE MUSIC IS NOT TOUCHED. Podcasts are never in the library, the queue,
// shuffle, crossfade, BPM sync or Mix. The one meeting point: starting a
// podcast pauses the music, and music starting pauses the podcast (and takes
// the lock screen back).
//
// Nothing is sent anywhere but the feeds' own hosts (to read a feed, stream or
// download an episode, show its picture), Apple's search, and, signed in, the
// account (the library, never a download: `podcasts/sync.ts`).
// Audiobooks' chapters (2026-12-18) play here too, from the Internet Archive
// (`stores/audiobookStore.ts`).

import { create } from 'zustand'
import * as audio from '../lib/audio'
import { usePlayerStore } from './playerStore'
import { useSettingsStore } from './settingsStore'
import { useSleepStore } from './sleepStore'
import { clampSpeed } from '../lib/podcasts/speed'
import { FeedError, parseFeed, showId, type FeedEpisode, type FeedShow } from '../lib/podcasts/rss'
import { buildOpml, parseOpml } from '../lib/podcasts/opml'
import { NetError, getJson, getText } from '../lib/podcasts/net'
import { appleSearchUrl, countryOf, parseAppleSearch, type FoundShow } from '../lib/podcasts/search'
import { deleteFeeds, loadFeeds, saveFeed, type CachedFeed } from '../lib/podcasts/cache'
import {
  canDownload,
  deleteDownload,
  downloadEpisode,
  fileUri,
  readDownloads,
  writeDownloads,
  type Downloads,
} from '../lib/podcasts/downloads'
import {
  LIBRARY_KEY,
  emptyLibrary,
  follow as followShow,
  isFollowing as isFollowingLib,
  carryProgress,
  sameShow,
  withoutTwins,
  isPlayed,
  markPlayed as markLib,
  setPinned,
  moveInQueue,
  newestDate,
  queueLast as queueLastLib,
  queueNext as queueNextLib,
  readLibrary,
  resumeAt,
  savePosition,
  setCurrent,
  unfollow as unfollowLib,
  unqueue as unqueueLib,
  updateShow,
  type EpisodeRef,
  type PodcastLibrary,
} from '../lib/podcasts/library'
import { createPodcastBackend, type PodcastBackend, type PodcastPlayState, type PodcastTrack } from '../lib/podcasts/player'

export type FeedProblem = NetError['kind'] | 'not-a-feed'

/** Feeds are fetched again at most this often when the tab opens (pull to refresh always does). */
const REFRESH_EVERY_MS = 15 * 60_000
/** Feeds fetched at once. */
const PARALLEL = 4
/** Where-you-are is written at most this often while playing. */
const SAVE_EVERY_SEC = 5

interface PodcastState {
  hydrated: boolean
  lib: PodcastLibrary
  feeds: Record<string, CachedFeed>
  refreshing: boolean
  refreshingFeeds: Record<string, boolean>
  /**
   * Shows being looked at without following them (James, 2026-12-05: "Let me
   * explore a podcast without having to follow it"), by their page's id: the
   * feed to load and what to show while it loads. For this session only.
   */
  exploring: Record<string, { feedUrl: string; title?: string; author?: string; artwork?: string }>
  feedProblems: Record<string, FeedProblem>
  lastRefreshAt: number
  downloads: Downloads
  /** Episode id → 0..1 (or -1 while the size is unknown). */
  downloading: Record<string, number>
  downloadFailed: Record<string, boolean>
  player: PodcastPlayState
  /** The episode in the player could not be played. */
  playError: string | null
  /** Which of music and podcast started last: the mini player shows that one. */
  lastStarted: 'music' | 'podcast' | null

  hydrate(): Promise<void>
  refreshAll(force?: boolean): Promise<void>
  refreshFeed(feedUrl: string): Promise<FeedProblem | null>
  search(term: string): Promise<FoundShow[]>
  /** Follow a show by its feed address: read first, so a bad address is said at once. */
  /** Open a show's page without following it: its feed is read (if not already) and its page id returned. */
  explore(feedUrl: string, hint?: { title?: string; author?: string; artwork?: string }): string
  followFeed(feedUrl: string, hint?: Partial<Pick<FeedShow, 'title' | 'author' | 'artwork'>>): Promise<FeedProblem | null>
  unfollow(feedUrls: string[]): PodcastLibrary
  /** Put a whole library back (Undo). */
  restore(lib: PodcastLibrary): void
  /**
   * The account's copy of the library, put here (`podcasts/accountSync.ts`):
   * saved and shown like any change, with the feeds of shows new to this
   * device read. The sync itself makes sure it is not sent back as one.
   */
  adopt(fn: (lib: PodcastLibrary) => PodcastLibrary): void
  markSeen(feedUrl: string): void
  /** Keep a show at the top of the list, or let it go. */
  pin(feedUrl: string, pinned: boolean): void
  markPlayed(ids: string[], played: boolean): void
  /**
   * Done with the episode on now: marked played, and the next in Up Next plays
   * (or, with nothing queued, it pauses). Returns the library as it was, for Undo.
   */
  finish(): PodcastLibrary | null
  play(ref: EpisodeRef): Promise<void>
  toggle(): void
  pause(): void
  seek(sec: number): void
  /** Play the episode on now from `sec` (a chapter, a time in the notes): loads it if it isn't. */
  jumpTo(sec: number): void
  skip(by: number): void
  setSpeed(speed: number): void
  queueNext(ref: EpisodeRef): void
  queueLast(ref: EpisodeRef): void
  unqueue(ids: string[]): void
  moveQueued(id: string, to: number): void
  download(ref: EpisodeRef): Promise<boolean>
  deleteDownloads(ids: string[]): Promise<void>
  deletePlayedDownloads(): Promise<number>
  importOpml(text: string): Promise<{ added: number; failed: number }>
  exportOpml(): string
}

function readStored(): PodcastLibrary {
  try {
    return readLibrary(localStorage.getItem(LIBRARY_KEY))
  } catch {
    return emptyLibrary()
  }
}

function persist(lib: PodcastLibrary): void {
  try {
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(lib))
  } catch { /* storage full or off: kept for this launch */ }
}

/** An episode as Up Next and the player keep it. */
/** Where `lastStarted` is kept between launches (see the subscription at the end). */
const LAST_STARTED = 'jukebox:last-started'
function readLastStarted(): 'music' | 'podcast' | null {
  try {
    const v = localStorage.getItem(LAST_STARTED)
    return v === 'music' || v === 'podcast' ? v : null
  } catch {
    return null
  }
}

export function refOf(ep: FeedEpisode, show: Pick<FeedShow, 'title' | 'artwork'>): EpisodeRef {
  const ref: EpisodeRef = { id: ep.id, feedUrl: ep.feedUrl, showTitle: show.title, title: ep.title, url: ep.url }
  if (ep.type) ref.type = ep.type
  if (ep.durationSec) ref.durationSec = ep.durationSec
  const art = ep.artwork ?? show.artwork
  if (art) ref.artwork = art
  if (ep.published) ref.published = ep.published
  return ref
}

/**
 * What plays on after an item that has an order of its own: an audiobook's
 * chapters (`audiobookStore`, 2026-12-18), which are never put in Up Next (a
 * book would fill it). Null for anything else, which goes on to Up Next.
 */
export type Continuation = (current: EpisodeRef, played: (id: string) => boolean) => EpisodeRef[] | null
let continuation: Continuation | null = null
export function setContinuation(fn: Continuation | null): void {
  continuation = fn
}
/**
 * Where an episode's sound is, when its ref keeps no address: an audiobook
 * from the person's own files (`audiobookStore`), whose file is found as it
 * plays, never stored. Null for every other episode.
 */
export type UrlResolver = (ref: EpisodeRef, wantsFileUri: boolean) => Promise<string | null> | null
let resolveUrl: UrlResolver | null = null
export function setUrlResolver(fn: UrlResolver | null): void {
  resolveUrl = fn
}

/** A book's chapters sent to the engine ahead at most: it asks again after each. */
const BOOK_AHEAD = 20

/** The book's next chapters, if the one on now is a chapter of one. */
function bookAhead(lib: PodcastLibrary): EpisodeRef[] | null {
  if (!lib.current || !continuation) return null
  return continuation(lib.current, (id) => isPlayed(lib, id))?.slice(0, BOOK_AHEAD) ?? null
}

/**
 * Chapter only (`bookChapterOnly`, 2026-12-28): the chapter on now stops at
 * its end, with the next one loaded and paused, so any Play (the lock screen's
 * too) carries on from there. Never for a podcast.
 */
function stopsAtEnd(lib: PodcastLibrary): boolean {
  return useSettingsStore.getState().bookChapterOnly && bookAhead(lib) !== null
}

/**
 * Up Next as it will play: a book's next chapters first, then the queue. With
 * Chapter only the queue is left off, so a book's end never runs into a podcast.
 */
function upcoming(lib: PodcastLibrary): EpisodeRef[] {
  const queued = lib.queue.filter((q) => !isPlayed(lib, q.id))
  const book = bookAhead(lib)
  if (book && stopsAtEnd(lib)) return book
  return book ? [...book, ...queued.filter((q) => !book.some((b) => b.id === q.id))] : queued
}

const idle: PodcastPlayState = { id: null, playing: false, loading: false, currentSec: 0, durationSec: 0, active: false }

let backend: PodcastBackend | null = null
let lastSavedSec = -Infinity
/**
 * The episode the listener said they were done with (`finish`), while it is
 * still the one loaded. Its place is not saved: a save would quietly mark it
 * unplayed again (2026-12-05, James: "the unplayed button … doesn't seem to do
 * anything"). Cleared when it is played again or another one starts.
 */
let doneId: string | null = null

function problemOf(error: unknown): FeedProblem {
  if (error instanceof FeedError) return 'not-a-feed'
  if (error instanceof NetError) return error.kind
  return 'offline'
}

async function fetchFeed(feedUrl: string): Promise<CachedFeed> {
  const text = await getText(feedUrl)
  const { show, episodes } = parseFeed(text, feedUrl)
  return { feedUrl, show, episodes, fetchedAt: Date.now() }
}

export const usePodcastStore = create<PodcastState>((set, get) => {
  const change = (fn: (lib: PodcastLibrary) => PodcastLibrary) => {
    const before = get().lib
    const lib = fn(before)
    if (lib === before) return
    persist(lib)
    set({ lib })
    // Up Next as the player should run on with it (the iPhone's engine, locked).
    const queueChanged = lib.queue !== before.queue || lib.progress !== before.progress
    if (queueChanged && backend && get().player.id) void sendUpNext()
  }

  const ensureBackend = (): PodcastBackend => {
    if (backend) return backend
    backend = createPodcastBackend({
      state: (s) => onState(s),
      ended: (id, next) => {
        change((lib) => markLib(lib, [id], true, Date.now()))
        lastSavedSec = -Infinity
        if (next) {
          const ref = get().lib.queue.find((q) => q.id === next) ?? upcoming(get().lib).find((q) => q.id === next)
          if (ref) change((lib) => setCurrent(lib, ref, Date.now()))
        }
      },
      error: (id, message) => {
        if (id && id === get().lib.current?.id) set({ playError: message || 'error' })
      },
      wake: () => void catchUp(),
    })
    return backend
  }

  const onState = (s: PodcastPlayState) => {
    const before = get().player
    set({ player: s })
    const current = get().lib.current
    if (!s.id || !current || s.id !== current.id || s.id === doneId) return
    if (s.playing && s.currentSec > 0 && Math.abs(s.currentSec - lastSavedSec) >= SAVE_EVERY_SEC) {
      lastSavedSec = s.currentSec
      change((lib) => savePosition(lib, s.id!, s.currentSec, s.durationSec || current.durationSec, Date.now()))
    }
    if (before.playing && !s.playing && s.currentSec > 0) {
      lastSavedSec = s.currentSec
      change((lib) => savePosition(lib, s.id!, s.currentSec, s.durationSec || current.durationSec, Date.now()))
    }
  }

  /** The iPhone, waking: what the engine did alone (places, episodes finished, Up Next run on). */
  const catchUp = async () => {
    if (!backend) return
    const drained = await backend.drain()
    if (!drained) return
    const now = Date.now()
    change((lib) => {
      let next = lib
      for (const [id, p] of Object.entries(drained.positions)) if (p.sec > 0) next = savePosition(next, id, p.sec, p.dur || undefined, now)
      if (drained.finished.length) next = markLib(next, drained.finished, true, now)
      const on = get().player.id
      if (on && on !== next.current?.id) {
        // ⚠️ Looked for in what was ahead BEFORE the finished were marked: a
        // book's chapters ahead are counted from the one that was on.
        const ref = next.queue.find((q) => q.id === on) ?? upcoming(lib).find((q) => q.id === on) ?? upcoming(next).find((q) => q.id === on)
        if (ref) next = setCurrent(next, ref, now)
      }
      return next
    })
    if (drained.error && drained.error.id === get().lib.current?.id) set({ playError: drained.error.message || 'error' })
  }

  const trackFor = async (ref: EpisodeRef, startAt: number): Promise<PodcastTrack> => {
    const b = ensureBackend()
    let url = ref.url
    const own = resolveUrl?.(ref, b.wantsFileUri)
    if (own) url = (await own) ?? url
    const d = get().downloads[ref.id]
    if (d) {
      const uri = await fileUri(d.path)
      if (uri) {
        if (b.wantsFileUri) url = uri
        else {
          const { Capacitor } = await import('@capacitor/core')
          url = Capacitor.convertFileSrc(uri)
        }
      }
    }
    return { id: ref.id, url, title: ref.title, show: ref.showTitle, artwork: ref.artwork, startAt }
  }

  const upNextTracks = async (): Promise<PodcastTrack[]> => {
    const lib = get().lib
    return Promise.all(upcoming(lib).map((q) => trackFor(q, resumeAt(lib.progress[q.id]))))
  }

  const sendUpNext = async () => {
    if (!backend) return
    const list = await upNextTracks()
    backend.setUpNext(list, stopsAtEnd(get().lib))
  }

  const autoDownload = (feed: CachedFeed, newerThan: number | undefined) => {
    if (newerThan === undefined || !useSettingsStore.getState().podcastAutoDownload || !canDownload()) return
    const { lib, downloads } = get()
    for (const ep of feed.episodes) {
      if ((ep.published ?? 0) <= newerThan) break
      if (!downloads[ep.id] && !isPlayed(lib, ep.id)) void get().download(refOf(ep, feed.show))
    }
  }

  // Chapter only switched while a chapter is on: the player is told at once.
  useSettingsStore.subscribe((now, before) => {
    if (now.bookChapterOnly !== before.bookChapterOnly && get().player.id) void sendUpNext()
  })

  return {
    hydrated: false,
    lib: readStored(),
    feeds: {},
    refreshing: false,
    refreshingFeeds: {},
    exploring: {},
    feedProblems: {},
    lastRefreshAt: 0,
    downloads: readDownloads(),
    downloading: {},
    downloadFailed: {},
    player: idle,
    playError: null,
    lastStarted: readLastStarted(),

    async hydrate() {
      if (get().hydrated) return
      set({ hydrated: true })
      const cached = await loadFeeds()
      // One show followed from two feeds (an import, before follows checked
      // for that): listed once, its places in the episodes kept.
      change((lib) => {
        const now = Date.now()
        const { lib: once, merged } = withoutTwins(lib, now)
        const episodesOf = (url: string) => cached.find((f) => f.feedUrl === url)?.episodes ?? []
        return merged.reduce((out, m) => carryProgress(out, episodesOf(m.from), episodesOf(m.to), now), once)
      })
      const followed = new Set(get().lib.shows.map((s) => s.feedUrl))
      const feeds: Record<string, CachedFeed> = {}
      const stale: string[] = []
      for (const f of cached) {
        if (followed.has(f.feedUrl)) feeds[f.feedUrl] = f
        else stale.push(f.feedUrl)
      }
      set({ feeds: { ...feeds, ...get().feeds } })
      if (stale.length) void deleteFeeds(stale)
      // The engine may have played on while the app was away.
      if (get().lib.current) {
        ensureBackend()
        void catchUp()
      }
    },

    async refreshAll(force = false) {
      const { refreshing, lastRefreshAt, lib } = get()
      if (refreshing || (!force && Date.now() - lastRefreshAt < REFRESH_EVERY_MS)) return
      set({ refreshing: true })
      const urls = lib.shows.map((s) => s.feedUrl)
      let i = 0
      const worker = async () => {
        while (i < urls.length) await get().refreshFeed(urls[i++])
      }
      await Promise.all(Array.from({ length: Math.min(PARALLEL, urls.length) }, worker))
      set({ refreshing: false, lastRefreshAt: Date.now() })
    },

    async refreshFeed(feedUrl) {
      set({ refreshingFeeds: { ...get().refreshingFeeds, [feedUrl]: true } })
      const before = get().feeds[feedUrl]
      try {
        const feed = await fetchFeed(feedUrl)
        await saveFeed(feed)
        const problems = { ...get().feedProblems }
        delete problems[feedUrl]
        set({ feeds: { ...get().feeds, [feedUrl]: feed }, feedProblems: problems })
        change((lib) => updateShow(lib, feedUrl, { title: feed.show.title, author: feed.show.author, artwork: feed.show.artwork }, Date.now()))
        autoDownload(feed, before ? newestDate(before.episodes) : undefined)
        return null
      } catch (error) {
        const problem = problemOf(error)
        set({ feedProblems: { ...get().feedProblems, [feedUrl]: problem } })
        return problem
      } finally {
        const busy = { ...get().refreshingFeeds }
        delete busy[feedUrl]
        set({ refreshingFeeds: busy })
      }
    },

    explore(feedUrl, hint) {
      const id = showId(feedUrl)
      set({ exploring: { ...get().exploring, [id]: { feedUrl, ...hint } } })
      if (!get().feeds[feedUrl] && !get().refreshingFeeds[feedUrl]) void get().refreshFeed(feedUrl)
      return id
    },

    async search(term) {
      const country = countryOf(typeof navigator !== 'undefined' ? navigator.language : undefined)
      return parseAppleSearch(await getJson(appleSearchUrl(term, country)))
    },

    async followFeed(feedUrl, hint) {
      let feed: CachedFeed
      try {
        feed = await fetchFeed(feedUrl)
      } catch (error) {
        return problemOf(error)
      }
      await saveFeed(feed)
      set({ feeds: { ...get().feeds, [feedUrl]: feed } })
      // A members' feed taking the place of the show's free one keeps where
      // someone got to in its episodes (`follow` in the library).
      const twin = get().lib.shows.find((s) => s.feedUrl !== feedUrl && sameShow(s, { title: feed.show.title || hint?.title || feedUrl, author: feed.show.author ?? hint?.author }))
      change((lib) =>
        followShow(lib, {
          id: showId(feedUrl),
          feedUrl,
          title: feed.show.title || hint?.title || feedUrl,
          author: feed.show.author ?? hint?.author,
          artwork: feed.show.artwork ?? hint?.artwork,
          // What is there already is not "new"; what comes next is.
          seenUpTo: newestDate(feed.episodes),
        }, Date.now()),
      )
      if (twin && !isFollowingLib(get().lib, twin.feedUrl)) change((lib) => carryProgress(lib, get().feeds[twin.feedUrl]?.episodes ?? [], feed.episodes, Date.now()))
      return null
    },

    unfollow(feedUrls) {
      const before = get().lib
      change((lib) => unfollowLib(lib, feedUrls, Date.now()))
      return before
    },

    restore(lib) {
      persist(lib)
      set({ lib })
      for (const show of lib.shows) if (!get().feeds[show.feedUrl]) void get().refreshFeed(show.feedUrl)
    },

    adopt(fn) {
      change(fn)
      const { feeds, refreshingFeeds, lib } = get()
      for (const show of lib.shows) if (!feeds[show.feedUrl] && !refreshingFeeds[show.feedUrl]) void get().refreshFeed(show.feedUrl)
    },

    pin(feedUrl, pinned) {
      change((lib) => setPinned(lib, feedUrl, pinned, Date.now()))
    },

    markSeen(feedUrl) {
      const feed = get().feeds[feedUrl]
      const newest = feed ? newestDate(feed.episodes) : undefined
      if (newest !== undefined) change((lib) => updateShow(lib, feedUrl, { seenUpTo: newest }, Date.now()))
    },

    markPlayed(ids, played) {
      change((lib) => markLib(lib, ids, played, Date.now()))
      // The episode on now, marked played from a list, stays marked (no save undoes it).
      const on = get().lib.current?.id ?? ''
      if (ids.includes(on)) doneId = played ? on : null
      // The episode on now, marked unplayed, starts again from the top when next played.
      if (!played && ids.includes(get().lib.current?.id ?? '')) lastSavedSec = -Infinity
    },

    finish() {
      const { lib, player } = get()
      const current = lib.current
      if (!current) return null
      const before = lib
      // A book's next chapter, else Up Next.
      const next = bookAhead(lib)?.[0] ?? lib.queue.find((q) => q.id !== current.id)
      if (next) {
        // `play` saves where this one got to first; marked played after that.
        doneId = current.id
        void get().play(next)
      } else {
        doneId = current.id
        if (player.playing) backend?.pause()
      }
      change((l) => markLib(l, [current.id], true, Date.now()))
      lastSavedSec = -Infinity
      return before
    },

    async play(ref) {
      const b = ensureBackend()
      const { lib, player } = get()
      if (ref.id === doneId) doneId = null
      // Where the one on now got to, first.
      if (lib.current && player.id === lib.current.id && player.currentSec > 0 && lib.current.id !== ref.id) {
        change((l) => savePosition(l, lib.current!.id, player.currentSec, player.durationSec || lib.current!.durationSec, Date.now()))
      }
      if (lib.current?.id === ref.id && player.id === ref.id) {
        if (!player.playing) get().toggle()
        return
      }
      // The music stops for the podcast (and the podcast for the music: below).
      if (usePlayerStore.getState().playing) audio.pause('podcast')
      change((l) => setCurrent(l, ref, Date.now()))
      set({ playError: null, lastStarted: 'podcast' })
      lastSavedSec = -Infinity
      const startAt = resumeAt(get().lib.progress[ref.id])
      await b.load(await trackFor(ref, startAt), true, clampSpeed(useSettingsStore.getState().podcastSpeed), await upNextTracks(), stopsAtEnd(get().lib))
    },

    toggle() {
      const b = ensureBackend()
      const { player, lib } = get()
      if (player.playing) return b.pause()
      if (player.id && player.id === lib.current?.id) {
        // Listening again to one marked done: its place counts again.
        if (player.id === doneId) doneId = null
        if (usePlayerStore.getState().playing) audio.pause('podcast')
        set({ lastStarted: 'podcast', playError: null })
        return b.play()
      }
      // After a relaunch the episode is remembered but not loaded: load it.
      if (lib.current) void get().play(lib.current)
    },

    pause() {
      backend?.pause()
    },

    seek(sec) {
      backend?.seek(sec)
    },

    jumpTo(sec) {
      const { player, lib } = get()
      const current = lib.current
      if (!current || !Number.isFinite(sec) || sec < 0) return
      if (player.id === current.id) {
        if (current.id === doneId) doneId = null
        backend?.seek(sec)
        if (!player.playing) get().toggle()
        return
      }
      // Not loaded (after a relaunch): its place becomes this time, then it loads there.
      change((l) => savePosition(l, current.id, sec, current.durationSec, Date.now()))
      void get().play(current)
    },

    skip(by) {
      backend?.skip(by)
    },

    setSpeed(speed) {
      const s = clampSpeed(speed)
      useSettingsStore.getState().set('podcastSpeed', s)
      backend?.setRate(s)
    },

    queueNext(ref) {
      change((lib) => queueNextLib(lib, ref, Date.now()))
    },

    queueLast(ref) {
      change((lib) => queueLastLib(lib, ref, Date.now()))
    },

    unqueue(ids) {
      change((lib) => unqueueLib(lib, ids, Date.now()))
    },

    moveQueued(id, to) {
      change((lib) => moveInQueue(lib, id, to, Date.now()))
    },

    async download(ref) {
      if (!canDownload() || get().downloading[ref.id] !== undefined || get().downloads[ref.id]) return false
      const failed = { ...get().downloadFailed }
      delete failed[ref.id]
      set({ downloading: { ...get().downloading, [ref.id]: -1 }, downloadFailed: failed })
      try {
        const d = await downloadEpisode(ref.id, ref.url, ref.type, (fraction) => {
          if (get().downloading[ref.id] !== undefined) set({ downloading: { ...get().downloading, [ref.id]: fraction } })
        })
        const downloads = { ...get().downloads, [ref.id]: d }
        writeDownloads(downloads)
        set({ downloads })
        return true
      } catch {
        set({ downloadFailed: { ...get().downloadFailed, [ref.id]: true } })
        return false
      } finally {
        const busy = { ...get().downloading }
        delete busy[ref.id]
        set({ downloading: busy })
      }
    },

    async deleteDownloads(ids) {
      const downloads = { ...get().downloads }
      for (const id of ids) {
        const d = downloads[id]
        if (!d) continue
        delete downloads[id]
        await deleteDownload(d.path)
      }
      writeDownloads(downloads)
      set({ downloads })
    },

    async deletePlayedDownloads() {
      const { lib, downloads, player } = get()
      // Not the one playing now, even if it was played before.
      const ids = Object.keys(downloads).filter((id) => isPlayed(lib, id) && !(player.playing && player.id === id))
      await get().deleteDownloads(ids)
      return ids.length
    },

    async importOpml(text) {
      const shows = parseOpml(text)
      let added = 0
      let failed = 0
      const todo = shows.filter((s) => !get().lib.shows.some((f) => f.feedUrl === s.feedUrl))
      let i = 0
      const worker = async () => {
        while (i < todo.length) {
          const s = todo[i++]
          if (await get().followFeed(s.feedUrl, { title: s.title })) failed++
          else added++
        }
      }
      await Promise.all(Array.from({ length: Math.min(PARALLEL, todo.length) }, worker))
      return { added, failed }
    },

    exportOpml() {
      return buildOpml(get().lib.shows.map((s) => ({ feedUrl: s.feedUrl, title: s.title })))
    },
  }
})

// Which was started last, kept on the device: after a relaunch no song is
// loaded yet, and without it the mini player fell back to the podcast (James,
// 2026-12-06: "I play a podcast, then I play a song, then I close the app,
// then I open the app, and the … play bar shows the podcast instead of the
// music").
usePodcastStore.subscribe((now, before) => {
  if (now.lastStarted === before.lastStarted || !now.lastStarted) return
  try {
    localStorage.setItem(LAST_STARTED, now.lastStarted)
  } catch {
    // A nicety.
  }
})

// Music starting pauses the podcast and takes the lock screen back.
usePlayerStore.subscribe((now, before) => {
  if (!now.playing || before.playing) return
  const s = usePodcastStore.getState()
  if (s.lastStarted !== 'music') usePodcastStore.setState({ lastStarted: 'music' })
  if (s.player.playing || s.player.active) backend?.yieldToMusic()
})

// The sleep timer ends a podcast as it ends the music (the iPhone's engine
// also does it itself, locked; a second pause is harmless).
useSleepStore.subscribe((now, before) => {
  if (before.endsAt === null || now.endsAt !== null) return
  // At the end itself only: cleared long after (the phone was locked, and the
  // engine stopped the podcast then), an episode playing now was started since.
  const late = Date.now() - before.endsAt
  if (late >= -1500 && late < 5000) usePodcastStore.getState().pause()
})

/** For the mini player: is the podcast the thing to show? */
export function podcastShown(s: PodcastState, musicHasTrack: boolean): boolean {
  if (!s.lib.current) return false
  if (s.player.playing) return true
  if (s.lastStarted === 'podcast') return true
  return !musicHasTrack && s.lastStarted !== 'music'
}

// A speed chosen in Tune this app reaches an episode already playing.
useSettingsStore.subscribe((now, before) => {
  if (now.podcastSpeed !== before.podcastSpeed) backend?.setRate(clampSpeed(now.podcastSpeed))
})
