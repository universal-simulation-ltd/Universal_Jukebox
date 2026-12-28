// The podcast's sound. Two ways, one interface (`PodcastBackend`):
//
//   - THE iPHONE APP: the native engine's third player (`PodcastDeck` in
//     `ios/App/App/JukeboxEngine.swift`). The engine owns the audio session,
//     and nothing in the page may make a sound while it is on (the header of
//     `lib/audioEngine.ts`), so the podcast is one more thing the engine plays.
//     It runs on by itself while the phone is locked (the page's JavaScript
//     stops within a second of the lock): it notes where each episode got to,
//     runs on through Up Next, answers the lock screen (play, pause, back 15 s,
//     on 30 s, the scrubber) and honours the sleep timer. The page collects
//     what happened on waking (`drain`).
//   - EVERYWHERE ELSE (Android, and `npm run dev` with `?app`): an `<audio>`
//     element of its own, never one of the music's two decks. On Android the
//     lock screen is the app's own notification (`JukeboxNowPlaying`), whose
//     buttons this answers while a podcast holds it.
//
// Nothing here knows about the music's queue, crossfade, BPM or Mix: the only
// meeting point is that one stops the other (`stores/podcastStore.ts`).

import { engineWanted, enginePlugin } from '../audioEngine'
import { isNativeShell, nativePlatform } from '../nativeFile'
import { pluginRegistered } from '../nativePlugins'
import { setCommandOverride } from '../mediaSession'
import { useSettingsStore } from '../../stores/settingsStore'

export interface PodcastTrack {
  id: string
  /** Playable address: https, a downloaded file's `file://` (iPhone) or its served URL (elsewhere). */
  url: string
  title: string
  show: string
  artwork?: string
  /** Where to start, seconds. */
  startAt: number
}

export interface PodcastPlayState {
  id: string | null
  playing: boolean
  loading: boolean
  currentSec: number
  durationSec: number
  /** The podcast holds the player (and the lock screen). */
  active: boolean
}

/** What happened while the page was not looking (the iPhone, locked). */
export interface PodcastDrain {
  positions: Record<string, { sec: number; dur: number }>
  finished: string[]
  error?: { id: string; message: string }
}

export interface PodcastEvents {
  state(s: PodcastPlayState): void
  /** An episode played to its end; `next` is what the player went on to (from Up Next), if anything. */
  ended(id: string, next: string | null): void
  error(id: string, message: string): void
  /** The page should catch up (`drain`): the phone woke, or the engine changed something alone. */
  wake(): void
}

export interface PodcastBackend {
  /** `stopAtEnd`: at the end the next one is loaded but waits, paused (an audiobook on Chapter only). */
  load(track: PodcastTrack, autoplay: boolean, rate: number, upNext: PodcastTrack[], stopAtEnd: boolean): Promise<void>
  play(): void
  pause(): void
  seek(sec: number): void
  skip(by: number): void
  setRate(rate: number): void
  setUpNext(list: PodcastTrack[], stopAtEnd: boolean): void
  stop(): void
  /** Music has started: pause, and give the lock screen back (the iPhone's engine does this itself). */
  yieldToMusic(): void
  drain(): Promise<PodcastDrain | null>
  /** The iPhone's player takes `file://`; the others need the downloaded file served. */
  wantsFileUri: boolean
}

interface EnginePodcastPlugin {
  podcastLoad(o: { entry: WireTrack; autoplay: boolean; rate: number; upNext: WireTrack[]; stopAtEnd: boolean }): Promise<void>
  podcastPlay(): Promise<void>
  podcastPause(): Promise<void>
  podcastSeek(o: { seconds: number }): Promise<void>
  podcastSkip(o: { by: number }): Promise<void>
  podcastRate(o: { rate: number }): Promise<void>
  podcastUpNext(o: { entries: WireTrack[]; stopAtEnd: boolean }): Promise<void>
  podcastStop(): Promise<void>
  podcastState(): Promise<Record<string, unknown>>
  addListener(event: string, fn: (data: Record<string, unknown>) => void): Promise<unknown>
}

interface WireTrack {
  id: string
  url: string
  title: string
  show: string
  artwork?: string
  startAt: number
}

const wire = (t: PodcastTrack): WireTrack => ({ id: t.id, url: t.url, title: t.title, show: t.show, artwork: t.artwork, startAt: t.startAt })

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

function stateFrom(raw: Record<string, unknown>): PodcastPlayState {
  return {
    id: typeof raw.id === 'string' ? raw.id : null,
    playing: raw.playing === true,
    loading: raw.loading === true,
    currentSec: n(raw.currentSec),
    durationSec: n(raw.durationSec),
    active: raw.mode === true,
  }
}

function engineBackend(events: PodcastEvents): PodcastBackend {
  let plugin: EnginePodcastPlugin | null = null
  const ready = (async () => {
    plugin = (await enginePlugin<EnginePodcastPlugin>()).plugin
    await plugin.addListener('podcast', (e) => events.state(stateFrom(e)))
    await plugin.addListener('podcastEnded', (e) => events.ended(String(e.id ?? ''), typeof e.next === 'string' ? e.next : null))
    await plugin.addListener('podcastError', (e) => events.error(String(e.id ?? ''), String(e.message ?? '')))
    await plugin.addListener('changed', () => events.wake())
  })()
  let chain: Promise<unknown> = ready
  const call = (fn: (p: EnginePodcastPlugin) => Promise<unknown>) => {
    chain = chain.then(() => fn(plugin!)).catch(() => undefined)
  }
  return {
    wantsFileUri: true,
    async load(track, autoplay, rate, upNext, stopAtEnd) {
      call((p) => p.podcastLoad({ entry: wire(track), autoplay, rate, upNext: upNext.map(wire), stopAtEnd }))
      await chain
    },
    play: () => call((p) => p.podcastPlay()),
    pause: () => call((p) => p.podcastPause()),
    seek: (sec) => call((p) => p.podcastSeek({ seconds: sec })),
    skip: (by) => call((p) => p.podcastSkip({ by })),
    setRate: (rate) => call((p) => p.podcastRate({ rate })),
    setUpNext: (list, stopAtEnd) => call((p) => p.podcastUpNext({ entries: list.map(wire), stopAtEnd })),
    stop: () => call((p) => p.podcastStop()),
    yieldToMusic: () => undefined,
    async drain() {
      await ready.catch(() => undefined)
      if (!plugin) return null
      try {
        const raw = await plugin.podcastState()
        events.state(stateFrom(raw))
        const positions: PodcastDrain['positions'] = {}
        if (raw.positions && typeof raw.positions === 'object') {
          for (const [id, p] of Object.entries(raw.positions as Record<string, Record<string, unknown>>)) positions[id] = { sec: n(p?.sec), dur: n(p?.dur) }
        }
        const finished = Array.isArray(raw.finished) ? raw.finished.filter((x): x is string => typeof x === 'string') : []
        const err = raw.error as Record<string, unknown> | undefined
        return { positions, finished, error: err && typeof err.id === 'string' ? { id: err.id, message: String(err.message ?? '') } : undefined }
      } catch {
        return null
      }
    },
  }
}

interface LockPlugin {
  show(o: Record<string, unknown>): Promise<unknown>
  update(o: { elapsed: number; duration: number; rate: number }): Promise<void>
  addListener(event: 'command', fn: (e: { action: string; position?: number }) => void): Promise<unknown>
}

function elementBackend(events: PodcastEvents): PodcastBackend {
  let el: HTMLAudioElement | null = null
  let track: PodcastTrack | null = null
  let upNext: PodcastTrack[] = []
  let stops = false
  let rate = 1
  let active = false
  let lastState = 0
  // Android's lock screen: the app's own notification, while a podcast has it.
  const lockName = 'JukeboxNowPlaying'
  let lock: LockPlugin | null = null
  const lockReady = isNativeShell() && nativePlatform() === 'android' && pluginRegistered(lockName)
    ? (async () => {
        const { registerPlugin } = await import('@capacitor/core')
        lock = registerPlugin<LockPlugin>(lockName)
        await lock.addListener('command', (e) => {
          if (!active) return
          if (e.action === 'play') api.play()
          else if (e.action === 'pause') api.pause()
          else if (e.action === 'toggle') {
            if (el && !el.paused) api.pause()
            else api.play()
          }
          else if (e.action === 'nexttrack') api.skip(30)
          else if (e.action === 'previoustrack') api.skip(-15)
          else if (e.action === 'seekto' && typeof e.position === 'number') api.seek(e.position)
        })
      })().catch(() => undefined)
    : null
  setCommandOverride(() => active && lock !== null)

  const snapshot = (): PodcastPlayState => ({
    id: track?.id ?? null,
    playing: !!el && !el.paused && !el.ended,
    loading: !!el && !el.paused && el.readyState < 3,
    currentSec: el?.currentTime ?? 0,
    durationSec: el && Number.isFinite(el.duration) ? el.duration : 0,
    active,
  })
  const tell = (force = false) => {
    const now = Date.now()
    if (!force && now - lastState < 500) return
    lastState = now
    const s = snapshot()
    events.state(s)
    if (lock && active) void lock.update({ elapsed: s.currentSec, duration: s.durationSec, rate: s.playing ? rate : 0 }).catch(() => undefined)
  }
  const showLock = () => {
    if (!lockReady || !track) return
    const t = track
    void lockReady.then(() => lock?.show({ title: t.title, artist: t.show, album: t.show, elapsed: el?.currentTime ?? 0, duration: el && Number.isFinite(el.duration) ? el.duration : 0, rate: el && !el.paused ? rate : 0, still: null, artworkId: t.id, disc: null, ground: ['#000000', '#000000'], spinSeconds: null, tonearm: false })).catch(() => undefined)
  }
  const element = (): HTMLAudioElement => {
    if (el) return el
    el = new Audio()
    el.preload = 'auto'
    // Quiet (and the boost's share under full) on this element, the iPhone
    // engine's way to the same `levelDb` (2026-12-06). An element's volume
    // stops at full, so Loud is the iPhone's only (`applyPodcastVolume`).
    const level = () => {
      const db = useSettingsStore.getState().levelDb
      if (el) el.volume = Math.max(0, Math.min(1, 10 ** (db / 20)))
    }
    level()
    useSettingsStore.subscribe((s, before) => { if (s.levelDb !== before.levelDb) level() })
    el.addEventListener('timeupdate', () => tell())
    el.addEventListener('play', () => tell(true))
    el.addEventListener('pause', () => tell(true))
    el.addEventListener('loadedmetadata', () => {
      if (track && track.startAt > 0 && el!.currentTime < 1) el!.currentTime = track.startAt
      el!.playbackRate = rate
      tell(true)
      showLock()
    })
    el.addEventListener('waiting', () => tell(true))
    el.addEventListener('playing', () => tell(true))
    el.addEventListener('error', () => {
      if (track) events.error(track.id, el?.error?.message ?? '')
      tell(true)
    })
    el.addEventListener('ended', () => {
      const done = track?.id
      const next = upNext.shift() ?? null
      if (next) void api.load(next, !stops, rate, upNext, stops)
      else tell(true)
      if (done) events.ended(done, next?.id ?? null)
    })
    return el
  }
  const api: PodcastBackend = {
    wantsFileUri: false,
    async load(t, autoplay, r, list, stopAtEnd) {
      const a = element()
      track = t
      upNext = [...list]
      stops = stopAtEnd
      rate = r
      active = true
      a.src = t.url
      a.playbackRate = r
      a.load()
      if (autoplay) await a.play().catch(() => undefined)
      showLock()
      tell(true)
    },
    play() {
      if (!el || !track) return
      active = true
      el.playbackRate = rate
      void el.play().catch(() => undefined)
      showLock()
    },
    pause() {
      el?.pause()
    },
    seek(sec) {
      if (!el) return
      const dur = Number.isFinite(el.duration) ? el.duration : Infinity
      el.currentTime = Math.max(0, Math.min(sec, dur - 0.5))
      tell(true)
    },
    skip(by) {
      if (el) api.seek(el.currentTime + by)
    },
    setRate(r) {
      rate = r
      if (el) el.playbackRate = r
    },
    setUpNext(list, stopAtEnd) {
      upNext = [...list]
      stops = stopAtEnd
    },
    stop() {
      if (el) {
        el.pause()
        el.removeAttribute('src')
        el.load()
      }
      track = null
      active = false
      tell(true)
    },
    yieldToMusic() {
      el?.pause()
      active = false
      tell(true)
    },
    async drain() {
      return null
    },
  }
  return api
}

/** The podcast's player for this device. */
export function createPodcastBackend(events: PodcastEvents): PodcastBackend {
  return engineWanted() ? engineBackend(events) : elementBackend(events)
}

/** Whether "music starting" should hand the lock screen back: only the element player needs telling. */
export function backendIsNative(): boolean {
  return engineWanted()
}
