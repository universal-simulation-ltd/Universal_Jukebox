// The thing that actually makes sound.
//
// TWO `<audio>` elements — a deck A and a deck B — plus the object-URL
// discipline that keeps a long listening session from leaking the whole library
// into memory.
//
// ⚠️ TWO, AND EXACTLY TWO. This file used to say "one element, on purpose", and
// the reason was real: every `createObjectURL` pins its File until revoked, so
// a fresh `<audio>` per track leaves forty pinned files behind over an evening.
// That reason survives — what changed is the count, not the discipline. The two
// elements are created once and REUSED for every track, and the retiring one's
// URL is revoked the moment its fade finishes, so at most two files are ever
// pinned no matter how long the queue runs.
//
// What the second one buys is the one thing a single element genuinely cannot
// do: a REAL crossfade (James, 2026-09-09). One element decodes one file, so
// with one element the outgoing track has to stop before the incoming one can
// start, and "fade the tracks into each other" could only ever be a duck-out
// followed by a rise-in around a gap. Two elements overlap, which is what a
// crossfade is.
//
// ⚠️ WHICH ELEMENT IS "THE" ELEMENT CHANGES. `active` is the one the app is
// about: its `timeupdate` drives the scrub bar, its `ended` advances the queue,
// its `duration` is the track length. The other is either idle or RETIRING —
// still audible, fading out, and deliberately ignored by every one of those.
// Anything reading an element must go through `el()` or `mediaElements()`;
// nothing may cache one.
//
// There is deliberately no Web Audio graph around this BY DEFAULT. `<audio>`
// decodes MP3, M4A/AAC, FLAC and WAV natively in every current browser — that
// is the whole reason this app is cheap to build — and routing it through an
// `AudioContext` costs the element's own buffering and seeking behaviour, plus
// a permanent risk of silence (see `lib/audioGraph.ts`). A graph is built only
// when something needs one: the visualiser, or a volume boost above unity.
//
// The FADES below need no graph at all, and that is on purpose. They scale each
// element's own `volume`, so the most-used new settings — the fades AND the
// crossfade — carry none of the Web Audio risk. Only the boost, which genuinely
// cannot be done any other way, opts into it.

import { captureElement, ensureRunning, graphExists, releaseElement } from './audioGraph'
import { releaseTrackUrl, trackUrl } from './trackSource'
import { noteEvent } from './bgLog'
import { noteSongChange } from './songActivity'
import { startEngine, type EngineStoreHooks } from './audioEngine'
import type { EnginePlanDraft, SiriManifestDraft } from './enginePlan'

/**
 * When OUR code last paused an element — so a pause that did not come from here
 * can be told apart. See the `pause` listener below.
 */
let ownPauseAt = 0
/**
 * A pause from outside that came while the page was still VISIBLE, kept for a
 * moment in case the page goes hidden right after it. On the phone the music
 * stopped about 0.3 s BEFORE the page went hidden, so the rescue in the pause
 * listener (which waits for `document.hidden`) never ran.
 */
let lastOutsidePause: { at: number; index: 0 | 1 } | null = null
/**
 * When something outside last paused the active deck, hidden page or not — the
 * half of `lastOutsidePause` an interruption needs. See the `pause` listener.
 */
let lastExternalPauseAt = 0

/**
 * Told when the deck that is NOT the app's stops.
 *
 * ⚠️ THE LOCK SCREEN'S ▶ OVER A PLAYING SONG (James, again, 2026-09-16). The
 * phone's saved log showed the button pressed was WEBKIT'S entry
 * (`lock-command via webkit`), not the app's own — so everything the native
 * keeper restates goes to an entry the lock screen was not showing. And at
 * every change of song the log has the same shape: the new deck plays, then a
 * few seconds later the OLD deck's `pause` (ended inside the blend). WebKit
 * publishes play/pause from its media elements, and that pause is the last
 * word it hears. `playerStore` answers it by making WebKit re-read the state
 * (`restatePlaying` in `lib/mediaSession.ts`).
 *
 * Called from the `pause` listener for a deck that stopped by itself, and from
 * `finishRetirement` for one this file stopped — see the note there on why the
 * listener never hears about those.
 */
let onOtherDeckStopped: ((why: string) => void) | null = null

export function setOtherDeckStoppedCallback(fn: ((why: string) => void) | null): void {
  onOtherDeckStopped = fn
}

/**
 * Until when a pause nobody here asked for is taken as the SOUND MOVING, and
 * undone (James, 2026-09-16: "when changing sound output it should continue /
 * start playing again").
 *
 * ⚠️ iOS PAUSES THE MUSIC WHEN THE ROUTE CHANGES — picking AirPlay, a Bluetooth
 * speaker or the phone's own speaker in the system's sheet — and nothing here
 * ever started it again. Two ways in:
 *   - `expectRouteChange`, from the Output button: the person is choosing where
 *     the sound goes, so for `ROUTE_PICK_MS` a pause is the move, not a wish;
 *   - `routeChanged`, from iOS's own route notice (`NowPlayingPlugin`), for a
 *     change made anywhere else — Control Centre, a speaker connecting.
 *
 * ⚠️ EXCEPT A DEVICE GOING AWAY. Headphones pulled out pause the music on
 * purpose, everywhere on the phone, so the sound does not suddenly come out of
 * the speaker in a quiet room; iOS calls that `device out` and it is left alone.
 */
let routeGraceUntil = 0
const ROUTE_PICK_MS = 30_000
/** How close a route notice and WebKit's pause must be to be the same event. They arrive in either order. */
const ROUTE_EVENT_MS = 2000
function markOwnPause(): void {
  ownPauseAt = Date.now()
}
import { canSetElementVolume } from './volumeSupport'
import type { SourceFile } from './types'
import { fadeLevel, type FadeCurve } from './fadeCurve'
import { shouldComeBack, wasOurs } from './interruption'
import { isDesktopApp } from './host'
import { getT } from '../i18n/runtime.ts'

/** Where playback is, as far as anything outside this file is concerned. */
export interface AudioState {
  playing: boolean
  currentSec: number
  durationSec: number
  /** True between "asked for a track" and "the browser has enough to play it". */
  loading: boolean
}

type Listener = (state: AudioState) => void

/**
 * One of the two decks.
 *
 * ⚠️ `fade` is this deck's OWN envelope, and it has to be per-deck rather than
 * module-level: during a crossfade the two are at different points on opposite
 * ramps, which is the entire mechanism. It multiplies `userVolume` — see
 * `applyVolume` for why the two are never merged.
 */
interface Deck {
  el: HTMLAudioElement | null
  url: string | null
  fade: number
  /**
   * "Stable volume": this track's own factor, ≤ 1, so a loud song comes down
   * to meet the rest (`lib/loudness.ts`). 1 with the setting off.
   */
  level: number
  /** The interval running this deck's ramp, if any. */
  timer: number | null
  /** One step of that ramp — run by the interval AND by `timeupdate`, see `tickRamps`. */
  step: (() => void) | null
  /**
   * This element was silent when the page went hidden, so WebKit has
   * INTERRUPTED it — see `renewDeck`, which is the only reader.
   */
  slept: boolean
}

const decks: [Deck, Deck] = [
  { el: null, url: null, fade: 1, level: 1, timer: null, step: null, slept: false },
  { el: null, url: null, fade: 1, level: 1, timer: null, step: null, slept: false },
]

/** Which deck the app is about. The other is idle or retiring. */
let active: 0 | 1 = 0
/**
 * The deck fading out under the incoming one, or null.
 *
 * Only ever the non-active deck. Its events are ignored, its `ended` does not
 * advance the queue, and it is silenced and released when its ramp finishes.
 */
let retiring: 0 | 1 | null = null

const listeners = new Set<Listener>()

let state: AudioState = { playing: false, currentSec: 0, durationSec: 0, loading: false }

/** Fired when a track reaches its natural end — the queue's cue to advance. */
let onEnded: (() => void) | null = null
/** Fired the first time a track's real duration is known. */
let onDuration: ((seconds: number) => void) | null = null
/** Fired when a track cannot be played at all. */
let onError: ((message: string) => void) | null = null
/**
 * Fired on the active deck's `timeupdate` with the seconds left in the track.
 *
 * ⚠️ This is what makes a crossfade at the END of a track possible at all. A
 * crossfade has to START before the outgoing track finishes — by the time
 * `ended` fires there is nothing left to fade — so the queue is told how close
 * the end is and decides for itself whether to begin the change-over early.
 * Nothing in this file knows what the next track is, and it stays that way.
 */
let onApproachingEnd: ((remainingSec: number) => void) | null = null

function emit() {
  for (const listener of listeners) listener(state)
}

function set(patch: Partial<AudioState>) {
  state = { ...state, ...patch }
  emit()
}

/**
 * The iPhone app's native engine, or null everywhere else.
 *
 * ⚠️ ON THE IPHONE NOTHING BELOW THIS LINE MAKES A SOUND. Every export checks
 * `native` first and hands over to `lib/audioEngine.ts`, which sends it to
 * `JukeboxEngine.swift` — two AVPlayers with a gain iOS actually applies, and a
 * queue that keeps running while the phone is locked and the page is not. The
 * `<audio>` decks, their ramps, the renewal and rescue code and the Web Audio
 * graph are the web's and Android's, untouched. The state and the callbacks
 * stay here, shared, so `playerStore` cannot tell which it is talking to.
 */
const native = startEngine({
  set,
  ended: () => onEnded?.(),
  duration: (seconds) => onDuration?.(seconds),
  error: (message) => onError?.(message),
  approaching: (remaining) => onApproachingEnd?.(remaining),
  previewStopped: () => previewStopped?.(),
})

/** True in the iPhone app, where the native engine plays the music. */
export function engineActive(): boolean {
  return native !== null
}

/**
 * The next stretch of the queue, for the engine to run while the page is away
 * (`lib/enginePlan.ts`). A no-op off the iPhone app — there the page is never
 * away while music plays.
 */
export function setUpcoming(plan: EnginePlanDraft): void {
  native?.setUpcoming(plan)
}

/**
 * The library written down for Siri on a locked iPhone (`SiriManifestDraft`).
 * A no-op off the iPhone app.
 */
export function setSiriManifest(manifest: SiriManifestDraft): void {
  native?.setSiriManifest(manifest)
}

/** Where "Resume listening" would pick up, for Siri's "play music" on a locked iPhone. */
export function setSiriResume(saved: { ids: string[] | null; trackId: string; sec: number }): void {
  native?.setSiriResume(saved)
}

/**
 * Write an example song to a file the engine can open, ahead of the plan that
 * names it (`stashExampleAhead` in `playerStore`). False off the iPhone app.
 */
export function engineStashAhead(trackId: string, file: SourceFile): Promise<boolean> {
  return native ? native.stashAhead(trackId, file) : Promise.resolve(false)
}

export function engineHasStashed(trackId: string): boolean {
  return native?.hasStashed(trackId) ?? false
}

/** What the engine needs from the player store — see `EngineStoreHooks`. */
export function setEngineHandlers(hooks: EngineStoreHooks): void {
  native?.setStoreHooks(hooks)
}

/**
 * The sleep timer's end, epoch ms, for the engine to fade and stop by itself
 * (a locked phone's page cannot). Off the iPhone app the page's own clock does
 * it through `setSleepGain`.
 */
export function setSleepEnd(endsAt: number | null, fadeSec: number): void {
  native?.setSleepEnd(endsAt, fadeSec)
}

/**
 * "Quiet or loud" on the iPhone app — a real gain in the engine, where the web
 * needs a Web Audio graph for it (`lib/applySettings.ts`). No-op elsewhere.
 */
export function setOutputGain(gain: number): void {
  native?.setOutputGain(gain)
}

/** The active deck's element, built on first use. */
function el(): HTMLAudioElement {
  return element(active)
}

/**
 * Throw away a deck's element and let the next `element()` build another.
 *
 * ⚠️ THE LOCK SCREEN'S ▶ OVER A SONG STARTED WHILE LOCKED, and the end of a
 * hunt that had already tried four other things (James, 2026-09-17: "hey siri
 * next track on lock screen produced same error", after the restate at
 * `9d2451b` reached the log and changed nothing).
 *
 * It is not the lock screen that is wrong, it is WebKit's idea of this element.
 * `MediaElementSession::visibilityChanged` (WebKit, checked against the source)
 * INTERRUPTS every element that is not making a sound the moment the page goes
 * hidden — "Suspending silent playback after page visibility: hidden". The idle
 * deck is always one of them. A `play()` after that starts the sound but leaves
 * the session Interrupted, because the interruption is only ended by the page
 * becoming visible again; and the now-playing entry says `isPlaying = state() ==
 * Playing`. So the song plays and the lock screen says paused, until the app is
 * opened. It follows that this can only ever be the deck that was silent at
 * lock — which is exactly the symptom: the song playing when the phone was
 * locked is right, and the one after it is wrong.
 *
 * A new element is never interrupted: `HTMLMediaElement` takes its hidden flag
 * from the document at construction (`m_elementIsHidden(document.hidden())`)
 * and only interrupts on a CHANGE. So a deck that slept through the lock is
 * replaced rather than reused, and the new one plays as a playing element.
 *
 * ⚠️ WITH A WEB AUDIO GRAPH TOO — Quiet / Loud builds one on the iPhone
 * (`quietGraphAllowed`). Until 2026-10-03 renewal was skipped whenever a graph
 * existed, because the graph held only the two elements it was built with, and
 * so the ▶ came back for anyone who had touched Quiet (James, locked, at night:
 * "the button issue is definitely linked to the track change"). The new element
 * is now captured into the same graph before the old one is let go. If that
 * capture fails, the old element is kept: a ▶ on the lock screen is better than
 * the next song coming out at full level past Quiet.
 */
function renewDeck(index: 0 | 1): void {
  const deck = decks[index]
  if (!deck.slept || !deck.el) return
  const old = deck.el
  deck.el = null
  // With a graph the replacement is built NOW, so it can be captured before
  // anything is given up; without one the next `element()` builds it.
  if (graphExists()) {
    const fresh = element(index)
    if (!captureElement(fresh)) {
      try {
        fresh.remove()
      } catch {
        /* never attached */
      }
      deck.el = old
      noteEvent('deck-renewal-skipped', { deck: index })
      return
    }
  }
  deck.slept = false
  stopRamp(index)
  try {
    old.pause()
    old.removeAttribute('src')
    old.load()
    old.remove()
  } catch {
    /* already gone */
  }
  releaseElement(old)
  if (deck.url) {
    releaseTrackUrl(deck.url)
    deck.url = null
  }
  noteEvent('deck-renewed', { deck: index, graph: graphExists() })
}

// Every element that is silent as the page hides is interrupted by WebKit —
// see `renewDeck`. Noted here, acted on the next time the deck is used.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    for (const deck of decks) {
      // Coming back to the front ends the interruption, so nothing is stale.
      if (!document.hidden) deck.slept = false
      else if (deck.el && deck.el.paused) deck.slept = true
    }
  })
}

function element(index: 0 | 1): HTMLAudioElement {
  const deck = decks[index]
  if (deck.el) return deck.el

  const audio = new Audio()
  audio.preload = 'metadata'

  // ⚠️ EVERY listener below is gated on this deck being the ACTIVE one. A
  // retiring deck is still playing, still firing `timeupdate` four times a
  // second and still firing `ended` if its fade outlasts it — and every one of
  // those events describes the track the user has already moved on from. Left
  // ungated, the scrub bar jumps between two tracks during a crossfade and the
  // queue advances twice.
  //
  // ⚠️ …AND ON BEING THIS DECK'S ELEMENT AT ALL. `renewDeck` throws an element
  // away and builds another in its place; the discarded one keeps these
  // listeners, and its dying events must not be taken for the deck's.
  const current = () => decks[index].el === audio
  const mine = () => active === index && current()

  audio.addEventListener('play', () => {
    if (!mine()) return
    set({ playing: true })
    // ⚠️ ONE DECK AUDIBLE OUTSIDE A CROSSFADE. Two tracks were heard at once on
    // the phone (James, 2026-09-11: "Blue" by Ed Sheeran under "I Wanna Go"),
    // and pausing stopped only one of them — the other deck was playing while
    // being neither the active one nor the retiring one, so nothing owned it.
    // Whatever path started it, the active deck starting while no crossfade is
    // running now stops the other.
    if (retiring === null) {
      const other = decks[index === 0 ? 1 : 0].el
      if (other && !other.paused) {
        noteEvent('stray-stopped', { deck: other.dataset.jukeboxAudio, sec: other.currentTime })
        markOwnPause()
        other.pause()
      }
    }
  })
  audio.addEventListener('pause', () => {
    // An element thrown away by `renewDeck` is nobody's: no rescue, no report.
    if (!current()) return
    // ⚠️ A PAUSE NOBODY HERE ASKED FOR, WITH THE APP OFF SCREEN, is the
    // background-playback failure (2026-09-10): the music was found already
    // paused at the moment the page went hidden, with no code of ours having
    // paused it. So it is recorded (`lib/bgLog.ts`), and one attempt is made to
    // carry on — if WebKit lets a hidden page resume, this is the moment. The
    // lock screen's own pause button comes through `pause()` below, which marks
    // itself, so a person pausing from there is never fought.
    // ⚠️ A track reaching its END fires `pause` too, and that is not an outside
    // pause: rescuing it restarted the finished song from 0:00 until the next
    // one loaded (the phone's saved log, 2026-09-11).
    const external = Date.now() - ownPauseAt > 400 && !audio.ended
    noteEvent('pause', { deck: audio.dataset.jukeboxAudio, external, ended: audio.ended, sec: audio.currentTime })
    // ⚠️ RECORDED WHETHER OR NOT THE PAGE IS HIDDEN, unlike `lastOutsidePause`
    // below — an interruption has to be able to tell that the music WAS ours a
    // moment ago, and Siri can come up over a visible page or a locked screen.
    // The interruption notice and WebKit's own pause arrive in either order, so
    // neither one alone can answer "was it playing".
    if (external && mine()) lastExternalPauseAt = Date.now()
    // The sound moving to another output — see `routeGraceUntil`.
    if (external && mine() && Date.now() < routeGraceUntil) {
      resumeAfterRoute(audio, 'pause-in-grace')
      return
    }
    if (external && !document.hidden && mine()) lastOutsidePause = { at: Date.now(), index }
    if (external && document.hidden && mine()) {
      audio
        .play()
        .then(() => noteEvent('rescue', { ok: true }))
        .catch((error: unknown) => {
          noteEvent('rescue', { ok: false, why: error instanceof Error ? error.name : String(error) })
          if (mine()) set({ playing: false })
        })
      return
    }
    if (mine()) set({ playing: false })
    // The OTHER deck stopping — a song that ended inside its crossfade, or a
    // retired one. See `onOtherDeckStopped`.
    else onOtherDeckStopped?.(audio.ended ? 'ended' : 'paused')
  })
  audio.addEventListener('play', () => noteEvent('play', { deck: audio.dataset.jukeboxAudio, sec: audio.currentTime }))
  audio.addEventListener('playing', () => { if (mine()) set({ playing: true, loading: false }) })
  audio.addEventListener('waiting', () => { if (mine()) set({ loading: true }) })
  audio.addEventListener('timeupdate', () => {
    // ⚠️ BEFORE the gate: either deck's clock moves both decks' ramps on.
    tickRamps()
    if (!mine()) return
    set({ currentSec: audio.currentTime })
    maybeFadeOut(audio, index)
    reportRemaining(audio)
  })
  audio.addEventListener('durationchange', () => {
    if (!mine()) return
    // A stream with no known length reports Infinity; a not-yet-loaded one NaN.
    // Both must be treated as "unknown" rather than written to the library,
    // or a scrub bar ends up dividing by Infinity and sitting at zero forever.
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      set({ durationSec: audio.duration, loading: false })
      onDuration?.(audio.duration)
    }
  })
  audio.addEventListener('ended', () => {
    if (!mine()) return
    set({ playing: false, currentSec: 0 })
    onEnded?.()
  })
  audio.addEventListener('error', () => {
    if (!mine()) return
    set({ playing: false, loading: false })
    onError?.(describeError(audio.error))
  })

  // ⚠️ Put in the DOM, not left detached.
  //
  // `new Audio()` works perfectly well unattached, and this element was for a
  // while. Attaching it costs nothing — no controls, no layout, `hidden` — and
  // buys two real things: devtools can inspect what is actually playing, and a
  // browser test can read `currentTime` and `volume` instead of inferring them
  // from the UI that is supposed to be under test. Verifying a fade by reading
  // the same slider the fade is meant to leave alone proves nothing.
  audio.hidden = true
  audio.setAttribute('data-jukebox-audio', String(index))
  // ⚠️ What lets "Output" offer anything at all (`lib/outputPicker.ts`). WebKit
  // will not show a route sheet for an element that has not said its sound may
  // leave the device, and the default for AUDIO elements is not the same as for
  // video — so it is said here, on both decks, rather than assumed.
  audio.setAttribute('x-webkit-airplay', 'allow')
  try {
    document.body.appendChild(audio)
  } catch {
    // No document (a test importing this module in Node) — the element works
    // detached, which is exactly what it did before.
  }

  deck.el = audio
  audio.volume = Math.max(0, Math.min(1, userVolume * deck.fade))
  return audio
}

/**
 * A sentence, not a code.
 *
 * `MEDIA_ERR_SRC_NOT_SUPPORTED` on a file that scanned fine almost always means
 * a container the browser lists but cannot decode with THIS codec inside it —
 * an ALAC in an .m4a is the common one, since the extension is shared with AAC
 * and nothing before playback can tell them apart.
 */
function describeError(error: MediaError | null): string {
  switch (error?.code) {
    case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
      return getT()(isDesktopApp() ? 'player.error_cant_decode_app' : 'player.error_cant_decode_browser')
    case MediaError.MEDIA_ERR_DECODE:
      return getT()('player.error_damaged')
    case MediaError.MEDIA_ERR_NETWORK:
      return getT()('player.error_unreadable')
    case MediaError.MEDIA_ERR_ABORTED:
      return getT()('player.error_cancelled')
    default:
      return getT()('player.error_wont_play')
  }
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  listener(state)
  return () => listeners.delete(listener)
}

export function setCallbacks(callbacks: {
  onEnded?: () => void
  onDuration?: (seconds: number) => void
  onError?: (message: string) => void
  onApproachingEnd?: (remainingSec: number) => void
}): void {
  onEnded = callbacks.onEnded ?? null
  onDuration = callbacks.onDuration ?? null
  onError = callbacks.onError ?? null
  onApproachingEnd = callbacks.onApproachingEnd ?? null
}

/**
 * Point the active deck at a file and (optionally) start it.
 *
 * This is the CUT: whatever was playing stops, and the new track takes over the
 * same deck. Everything that is meant to be an arrival rather than a blend goes
 * through here — a record you chose, an album change, the first play.
 *
 * ⚠️ The previous object URL is revoked AFTER the new `src` is assigned, not
 * before. Revoking first leaves the element pointed at a dead URL for the
 * duration of the assignment, and some browsers fire an `error` for it — a
 * spurious "that file wouldn't play" on a track that plays fine.
 */
export async function load(file: SourceFile, autoplay: boolean, fadeInOverrideSec?: number): Promise<void> {
  noteSongChange()
  if (native) return native.load(file, autoplay, fadeInOverrideSec)
  // A load is a decision to play THIS, now. Anything still fading out under it
  // is from a change-over the user has just overtaken — and any interruption
  // waiting to put the PREVIOUS track back has been overtaken too.
  finishRetirement()
  clearInterruptionDuck()
  interruptedPlaying = false

  const index = active
  // A deck that slept through the lock is replaced, not reused — see `renewDeck`.
  renewDeck(index)
  const deck = decks[index]
  const audio = element(index)
  const previous = deck.url
  const url = trackUrl(file)
  deck.url = url
  deck.level = pendingLevel
  if (pendingStart > 0) {
    const from = pendingStart
    audio.addEventListener(
      'loadedmetadata',
      () => {
        try {
          audio.currentTime = Math.min(from, Math.max(0, audio.duration - 2))
        } catch { /* not seekable — it starts from the top */ }
      },
      { once: true },
    )
  }
  pendingStart = 0

  set({ loading: true, currentSec: 0, durationSec: 0 })
  audio.src = url
  if (previous) releaseTrackUrl(previous)
  // ⚠️ The override is the needle handover's, and it is a MAXIMUM of the two —
  // never less than the fade the user asked for in Settings. Somebody who set a
  // 6-second fade-in did not ask for it to be cut to a third of a second just
  // because the arm was lifted between tracks.
  beginTrack(index, fadeInOverrideSec === undefined ? undefined : Math.max(fadeInOverrideSec, fadeInSec))

  if (!autoplay) return
  ensureRunning()
  try {
    await audio.play()
  } catch {
    // Autoplay refused (no user gesture yet) is not an error state — the user
    // presses play and it works. Silently leaving it paused is correct; showing
    // an error for a browser policy is not.
    set({ playing: false, loading: false })
  }
}

/**
 * Start the next track UNDER the one playing, and swap the two over.
 *
 * The real crossfade, and the reason there are two elements at all. The
 * incoming file is loaded into the idle deck, started at silence and ramped up
 * while the outgoing deck ramps down over the same `seconds`. They genuinely
 * overlap: for that window both files are decoding and both are audible.
 *
 * ⚠️ THE SWAP HAPPENS IMMEDIATELY, NOT AT THE END OF THE RAMP. The moment the
 * incoming deck starts, it becomes `active` and the outgoing one becomes
 * `retiring`. That is what keeps the rest of the app coherent through the
 * overlap: the scrub bar, the duration, the media session and the queue are all
 * about the track that is arriving, which is the one the user has been shown.
 * The retiring deck goes on making sound for another `seconds` and is ignored
 * by all of them.
 *
 * ⚠️ The two ramps are a PAIR, shaped in `fadeCurve.ts`: `staggered` since
 * 2026-09-13, so the song ending falls away first and the next comes up after
 * it — each at half, half-way — instead of equal power's two songs at 71%
 * together (James: "first track goes more quiet until the second track kicks
 * in so it's less harsh"). A SKIP gets the same idea without the wait, as
 * `lead-out`. Never two linear ramps: those dip in the middle, and that dip is
 * the seam a crossfade exists to hide.
 */
export async function crossfade(
  file: SourceFile,
  seconds: number,
  holdSec = 0,
  /**
   * ⚠️ THE SHAPE IS NOT THE SAME FOR A SKIP AS FOR THE END OF A SONG.
   *
   * `staggered` holds the arriving song silent for the first quarter of the
   * blend (`STAGGER` in `fadeCurve.ts`) — asked for, and right, when a song is
   * ending on its own: nothing is waiting, and the two songs stop clashing in
   * the middle. It is exactly wrong for a skip. Somebody who presses Next or
   * swipes has asked for the next song NOW, and a quarter of a second of
   * nothing followed by a slow rise reads as the app not having heard them
   * (James, 2026-09-13: "if I swipe for next track it doesn't start playing for
   * a while, I think it's linked to the crossfade").
   *
   * `lead-out` is the skip's own shape since 2026-09-15 ("if I have a queue and
   * then skip to the next track it's choppy"). It keeps the instant start —
   * the arriving song rises from the first tick — and gives the song leaving a
   * head start DOWNWARDS instead, so the two cross about a third of the way in
   * with the old one already well below the new one. Before it, a skip used
   * `equal-power`, which starts at once but leaves both songs at 71% together
   * in the middle: bearable at the end of a song, which is quiet anyway, and
   * the choppiness itself on a song skipped mid-verse at full level.
   */
  curve: FadeCurve = 'staggered',
): Promise<void> {
  noteSongChange()
  // The engine's gain is real, so its crossfade is always a crossfade.
  if (native) return native.crossfade(file, seconds, holdSec, curve)
  // ⚠️ A CROSSFADE WITHOUT WORKING GAIN IS NOT A CROSSFADE, IT IS TWO TRACKS AT
  // ONCE. Every ramp below writes to `element.volume`; where that does nothing,
  // the overlap this function creates ON PURPOSE plays both records at full
  // level for `seconds`. Degrading to a clean change-over is not as good as a
  // crossfade; it is very much better than that.
  //
  // ⚠️ Which platforms those are is NOT hard-coded, and must not become so —
  // iOS was assumed to be one and measured not to be (iOS 26, iPhone 15 Pro:
  // the assignment round-trips, so the branch below does not fire there). See
  // the header of `lib/volumeSupport.ts`.
  if (!canSetElementVolume()) {
    await load(file, true)
    return
  }

  // Two crossfades at once would need three decks. The one in flight is
  // finished off instantly, which is what "you pressed next during a fade"
  // should sound like anyway.
  finishRetirement()

  const from = active
  const to: 0 | 1 = active === 0 ? 1 : 0
  // ⚠️ THE DECK A CROSSFADE MOVES TO WAS SILENT AT LOCK, OR STOPPED SINCE —
  // either way marked, so this is the line that takes the ▶ off the lock
  // screen. See `renewDeck` and `finishRetirement`.
  renewDeck(to)
  const incoming = decks[to]
  const audio = element(to)

  const previous = incoming.url
  const url = trackUrl(file)
  incoming.url = url
  incoming.level = pendingLevel

  // Silence first, then the source: assigning `src` to a deck still at full
  // volume can leak a few milliseconds of the new track at full level on a slow
  // frame, which is a click at the very moment the seam is meant to disappear.
  setFade(to, 0)
  set({ loading: true, currentSec: 0, durationSec: 0 })
  audio.src = url
  if (previous) releaseTrackUrl(previous)

  // From here the incoming deck IS the app's deck.
  active = to
  retiring = from

  ensureRunning()
  try {
    await audio.play()
  } catch {
    // The browser refused to start the incoming track. Rather than leaving the
    // outgoing one fading into silence with nothing behind it, put everything
    // back the way it was — the queue's own error handling takes it from here.
    active = from
    retiring = null
    setFade(to, 1)
    set({ playing: !decks[from].el?.paused, loading: false })
    return
  }

  // A next song with a quiet start came in `holdSec` early (`lib/intro.ts`):
  // the one ending holds at full through that quiet, then the two cross over
  // the rest of the time as the new one's music arrives.
  const hold = Math.max(0, Math.min(holdSec, seconds - 0.5))
  const blend = seconds - hold
  // Staggered by default (James, 2026-09-13): the song ending falls away first
  // and the next rises after it, rather than both being loud together in the
  // middle — see `fadeCurve.ts`. A skip passes `lead-out` instead; see the
  // note on `curve` above.
  rampTo(to, 1, blend, curve)
  rampTo(from, 0, blend, curve, () => finishRetirement(), hold)
}

/** True while two tracks are genuinely overlapping. */
export function crossfading(): boolean {
  if (native) return native.crossfading()
  return retiring !== null
}

/**
 * Silence the retiring deck, let go of its file, and put its envelope back.
 *
 * Called when its ramp finishes, and eagerly by anything that supersedes the
 * change-over — a new load, a pause, another crossfade. Safe when nothing is
 * retiring.
 */
function finishRetirement(): void {
  if (retiring === null) return
  const index = retiring
  retiring = null
  const deck = decks[index]
  stopRamp(index)
  deck.fade = 1
  const audio = deck.el
  if (audio) {
    const sounding = !audio.paused && !audio.ended
    markOwnPause()
    audio.pause()
    audio.removeAttribute('src')
    // Without this the element keeps the old media loaded and, on some engines,
    // fires a spurious `error` for the removed source.
    audio.load()
    audio.volume = Math.max(0, Math.min(1, userVolume))
    // ⚠️ SAID HERE, NOT LEFT TO THE `pause` LISTENER: `load()` throws away the
    // `pause` event the line before it queued (measured in WebKit: pause alone
    // fires one, pause then load fires none). WebKit itself still saw the
    // element stop, so a skip — lock screen Next, "Hey Siri, next track" — left
    // its ▶ over the song now playing, and nothing answered it (James,
    // 2026-09-17). A song that ENDED inside the blend has had its event already.
    if (sounding) onOtherDeckStopped?.('retired')
    // ⚠️ A deck stopped WHILE HIDDEN is renewed too, not only one silent at the
    // moment of hiding (James, 2026-10-03: ▶ over a song after Next in Control
    // Centre, Quiet off). The first change-over after hiding moves to the deck
    // that was silent then, which `visibilitychange` marked; the SECOND moves
    // back to the one that was playing then and has been stopped here since,
    // which nothing marked. A fresh element costs nothing, so every change-over
    // while hidden gets one rather than relying on which deck WebKit has
    // interrupted.
    if (typeof document !== 'undefined' && document.hidden) deck.slept = true
  }
  if (deck.url) {
    releaseTrackUrl(deck.url)
    deck.url = null
  }
}

export async function play(): Promise<void> {
  if (native) return native.play()
  // ⚠️ A person pressing play during an interruption must not get a faint
  // track. The duck belongs to the interruption; asking for the music back by
  // hand ends it, and the envelope goes with it. See the interruption section.
  if (duckTimer !== null) {
    clearInterruptionDuck()
    interruptedPlaying = false
    endFade(active, 1)
  }
  // ⚠️ Before every play, not once at startup. While a graph exists, a
  // suspended context means the element makes no sound at all — see
  // `audioGraph.ts`. Cheap and a no-op when there is no graph.
  ensureRunning()
  try {
    await el().play()
  } catch {
    set({ playing: false })
  }
}

export function pause(reason = 'app'): void {
  if (native) {
    noteEvent('pause-call', { reason })
    native.pause()
    return
  }
  // ⚠️ A pause DURING an interruption is a decision, and it outranks the
  // interruption's promise to put the music back: somebody who paused while
  // Siri was talking does not want it starting again when Siri stops.
  clearInterruptionDuck()
  interruptedPlaying = false
  // A pause during a crossfade has to stop BOTH, or the outgoing track carries
  // on playing under a paused player — the one bug a second element makes
  // possible that a single element could not.
  finishRetirement()
  noteEvent('pause-call', { reason })
  markOwnPause()
  // BOTH decks, not just the active one: a pause is a request for silence, and
  // a second deck still sounding after it is the "one track keeps playing"
  // report (2026-09-11).
  el().pause()
  for (const deck of decks) if (deck.el && !deck.el.paused) deck.el.pause()
}

// The other half of `lastOutsidePause`: the page has just gone hidden, and
// something outside paused the music a moment before — try once to carry on.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    const recent = lastOutsidePause
    lastOutsidePause = null
    if (!document.hidden || !recent) return
    if (Date.now() - recent.at > 1500 || recent.index !== active) return
    const audio = decks[recent.index].el
    if (!audio || !audio.paused) return
    audio
      .play()
      .then(() => noteEvent('rescue', { ok: true, late: true }))
      .catch((error: unknown) => {
        noteEvent('rescue', { ok: false, late: true, why: error instanceof Error ? error.name : String(error) })
      })
  })
}

export function seek(seconds: number): void {
  if (native) return native.seek(seconds)
  const audio = el()
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return
  audio.currentTime = Math.max(0, Math.min(seconds, audio.duration))
  set({ currentSec: audio.currentTime })
  // ⚠️ Scrubbing out of the fade-out zone has to cancel the fade. Without this,
  // seeking back from the last few seconds leaves the envelope wherever the
  // fade had got to — usually near zero — and the rest of the track plays
  // silently with a volume slider that says otherwise.
  const remaining = audio.duration - audio.currentTime
  if (fadeOutSec <= 0 || remaining > fadeOutSec) endFade(active, 1)
}

/**
 * The user's volume (the slider) and each deck's fade envelope are SEPARATE,
 * and an element's `volume` is always the product of the two.
 *
 * ⚠️ Keeping them apart is what stops the two fighting. The obvious
 * implementation — a fade writing straight to `element.volume` — has no memory
 * of what the slider said, so a fade-out ends with the slider's own value
 * redefined as zero and the next track silent. Multiplying two independent
 * values means neither control can destroy the other's.
 */
let userVolume = 1

/**
 * The sleep timer's share of the volume (`stores/sleepStore`): 1, until its
 * last minute takes it down to 0. A factor of its own, so the fade never
 * touches the slider, the fades or a crossfade's envelopes, and ending it
 * puts everything back exactly as it was.
 */
let sleepFactor = 1

export function setSleepGain(gain: number): void {
  // The engine runs the sleep fade itself (`setSleepEnd`).
  if (native) return
  const next = Math.max(0, Math.min(1, gain))
  if (next === sleepFactor) return
  sleepFactor = next
  applyVolume(0)
  applyVolume(1)
}

function applyVolume(index: 0 | 1): void {
  const deck = decks[index]
  if (!deck.el) return
  deck.el.volume = Math.max(0, Math.min(1, userVolume * deck.fade * deck.level * sleepFactor))
}

function setFade(index: 0 | 1, value: number): void {
  decks[index].fade = value
  applyVolume(index)
}

/**
 * "Stable volume" (`lib/loudness.ts`). The level for the NEXT track to be
 * loaded or crossfaded in — set just before it starts, when the player already
 * knows how loud it is — and the level for the one playing now, once a
 * measurement arrives after it started.
 */
let pendingLevel = 1

/**
 * "Resume listening": the second the next LOADED track should start from, once
 * its length is known — setting `currentTime` before that is silently ignored.
 */
let pendingStart = 0

export function setStartAt(seconds: number): void {
  if (native) return native.setStartAt(seconds)
  pendingStart = Math.max(0, seconds)
}

export function setNextLevel(level: number): void {
  if (native) return native.setNextLevel(level)
  pendingLevel = Math.max(0, Math.min(1, level))
}

export function setLevel(level: number): void {
  if (native) return native.setLevel(level)
  decks[active].level = Math.max(0, Math.min(1, level))
  applyVolume(active)
}

export function setVolume(volume: number): void {
  if (native) return native.setVolume(Math.max(0, Math.min(1, volume)))
  userVolume = Math.max(0, Math.min(1, volume))
  applyVolume(0)
  applyVolume(1)
}

export function setMuted(muted: boolean): void {
  if (native) return native.setMuted(muted)
  // Both, or a crossfade started before the mute leaks the outgoing track.
  for (const index of [0, 1] as const) {
    if (decks[index].el) decks[index].el.muted = muted
  }
  // Touching the active one builds it if it does not exist yet, which is what
  // the single-element version did.
  el().muted = muted
}

// ── Fades ────────────────────────────────────────────────────────────────────
//
// A fade in at the start of a track, a fade out before its end, and the two
// halves of a crossfade. All four are the same mechanism: ramp one deck's own
// envelope from where it is to a target, over a number of seconds.
//
// ⚠️ Driven by a 50 ms interval rather than `timeupdate`. `timeupdate` fires
// about four times a second, which over a two-second fade is eight steps — an
// audible staircase, not a fade. The interval only exists while a fade is
// actually running.

const FADE_TICK_MS = 50
/** The most of a fade-out one step may cover — see `rampTo`. */
const MAX_FALL_STEP = 0.15

let fadeInSec = 0
let fadeOutSec = 0

export function setFades(inSec: number, outSec: number): void {
  if (native) return native.setFades(Math.max(0, inSec), Math.max(0, outSec))
  fadeInSec = Math.max(0, inSec)
  fadeOutSec = Math.max(0, outSec)
  // Turning fades off mid-track must not leave the envelope wherever it was.
  // Only the ACTIVE deck: a crossfade in flight is not the setting's business.
  if (fadeInSec === 0 && fadeOutSec === 0 && retiring === null) endFade(active, 1)
}

function stopRamp(index: 0 | 1): void {
  const deck = decks[index]
  deck.step = null
  if (deck.timer !== null) {
    clearInterval(deck.timer)
    deck.timer = null
  }
}

function endFade(index: 0 | 1, factor: number): void {
  stopRamp(index)
  setFade(index, factor)
}

/**
 * Ramp a deck's envelope from where it is to `target` over `seconds`.
 *
 * ⚠️ TWO CURVES, and which one is right depends on what is on the other side of
 * the fade.
 *
 * `linear` for a single track fading to or from SILENCE — a fade-in, a fade-out,
 * the duck under a needle change. It is what people expect and what every
 * player does.
 *
 * `equal-power` for the two halves of a CROSSFADE, where something else is
 * doing the opposite at the same time. Two linear ramps crossing produce an
 * audible dip in the middle: at the halfway point both tracks are at 0.5, and
 * two uncorrelated signals at half amplitude do not sum to one. sin for the
 * deck rising and cos for the deck falling hold their summed power at exactly
 * one track's all the way across (`fadeCurve.ts`), which is the difference
 * between a crossfade and a dip.
 *
 * ⚠️ It was √t for BOTH decks until 2026-09-11 — right for the rising one, but
 * the falling one (1 − √t) lost half its level in the first quarter of the
 * blend, so a next track with a quiet start left a hole (James: "the
 * crossfade is quite harsh sometimes").
 */
function rampTo(
  index: 0 | 1,
  target: number,
  seconds: number,
  curve: FadeCurve = 'linear',
  done?: () => void,
  /** Hold where it is this long first — a song ending, over the next one's quiet start. */
  delaySec = 0,
): void {
  stopRamp(index)
  if (seconds <= 0) {
    endFade(index, target)
    done?.()
    return
  }
  const deck = decks[index]
  const from = deck.fade
  const started = Date.now()
  const falling = target < from
  // How far through the ramp the last step put it, and what the steps looked like.
  let last = 0
  let steps = 0
  let lastAt = started
  let widest = 0
  const step = () => {
    // A ramp replaced or stopped since this tick was scheduled does nothing.
    if (deck.step !== step) return
    const now = Date.now()
    const wall = Math.min(1, Math.max(0, (now - started - delaySec * 1000) / (seconds * 1000)))
    // ⚠️ A FADE-OUT MAY NOT LEAP. With the phone locked the steps come from
    // `timeupdate` alone (`tickRamps`), and far apart — a skip's 1.2s blend
    // could take its first step already past the point the song leaving is
    // silent, so it went from full to nothing in one step: a cut, not a fade
    // (James, 2026-09-17: "when skipping tracks in the lock screen the track
    // stops before it's faded out completely"). Capped, the leaving song passes
    // through at least `1 / MAX_FALL_STEP` levels on its way down, whatever the
    // gap between steps — the fade takes longer while locked instead of
    // vanishing. With the screen on, 50ms ticks never reach the cap.
    const t = falling && wall > 0 ? Math.min(wall, last + MAX_FALL_STEP) : wall
    last = t
    if (wall > 0) {
      steps++
      widest = Math.max(widest, now - lastAt)
    }
    lastAt = now
    // sin rising, cos falling for a crossfade — see `fadeCurve.ts`.
    setFade(index, fadeLevel(from, target, t, curve))
    if (t >= 1) {
      endFade(index, target)
      // What a locked phone's steps are really like — the gap is the question.
      if (falling && done) noteEvent('fade-out', { seconds, steps, widestMs: widest, tookMs: now - started })
      done?.()
    }
  }
  deck.step = step
  deck.timer = setInterval(step, FADE_TICK_MS) as unknown as number
}

/**
 * Move every running ramp on, from a media event rather than a timer.
 *
 * ⚠️ TIMERS STOP WHILE THE PHONE IS LOCKED; THE MUSIC'S OWN EVENTS DO NOT. The
 * ramps ran on `setInterval` alone, and a hidden WKWebView suspends it — so a
 * crossfade started with the screen locked never finished: the song leaving
 * was never faded, paused or released (`finishRetirement` is the ramp's
 * `done`). The phone's saved log (2026-09-17) had no `pause` for any retired
 * deck while locked, and on unlocking found one still "playing" at 0:00
 * (`stray-stopped`). Two players left running is what put WebKit's lock-screen
 * entry on ▶ over a playing song (James: "the play symbol came on for 'lonely
 * boy' after track change", "after skipping a few tracks forward").
 *
 * `timeupdate` keeps firing four times a second while audio plays, locked or
 * not, so every deck's `timeupdate` steps both decks' ramps. Coarser than the
 * interval, which still runs whenever timers do; each step reads the clock, so
 * a late step lands where the ramp should be, not where it was.
 */
function tickRamps(): void {
  decks[0].step?.()
  decks[1].step?.()
}

/**
 * Called on every `timeupdate`: start the fade-out once the end is close.
 *
 * ⚠️ Guarded on a KNOWN duration. A track whose length the browser has not
 * worked out yet reports NaN or Infinity, and `remaining` computed from that is
 * not a number — which would either fade nothing or fade instantly to silence
 * at the first tick, on every track, until metadata arrived.
 *
 * ⚠️ And skipped entirely while a crossfade is running. The user's fade-out and
 * the crossfade's own ramp are two envelopes on the same deck, and the last one
 * to be set wins — with both running, the crossfade's rise is repeatedly
 * stamped back down and the incoming track arrives silent.
 */
function maybeFadeOut(audio: HTMLAudioElement, index: 0 | 1): void {
  if (fadeOutSec <= 0 || decks[index].timer !== null || retiring !== null) return
  const duration = audio.duration
  if (!Number.isFinite(duration) || duration <= 0) return
  // A track shorter than twice the fade would spend its whole life fading.
  if (duration < fadeOutSec * 2) return
  const remaining = duration - audio.currentTime
  if (remaining > 0 && remaining <= fadeOutSec) rampTo(index, 0, remaining)
}

/** Tell the queue how much of the track is left, so it can start a change-over. */
function reportRemaining(audio: HTMLAudioElement): void {
  if (!onApproachingEnd) return
  const duration = audio.duration
  if (!Number.isFinite(duration) || duration <= 0) return
  onApproachingEnd(Math.max(0, duration - audio.currentTime))
}

/**
 * Reset a deck's envelope for a track that is about to start.
 *
 * `overrideSec` is the needle handover asking for a short rise under the
 * scratch even when the user's own fade-in is off — see `playerStore`.
 */
function beginTrack(index: 0 | 1, overrideSec?: number): void {
  stopRamp(index)
  const seconds = overrideSec ?? fadeInSec
  if (seconds > 0) {
    setFade(index, 0)
    rampTo(index, 1, seconds)
  } else {
    endFade(index, 1)
  }
}

// ── Interruptions ────────────────────────────────────────────────────────────
//
// Siri, a phone call, a timer going off. James, 2026-09-15: "when doing hey
// siri the track stops, and doesn't come back, ideally it would go quieter to a
// faint sound whilst doing Siri but either way come back on later."
//
// ⚠️ WHAT THE APP CAN AND CANNOT DO HERE, because the difference is the whole
// design. It CANNOT ask iOS to duck instead of interrupt: the music is an
// `<audio>` element played from WebKit's own process and its own audio session,
// and this app is forbidden from touching a session at all — the one time it
// did, background playback stopped working entirely (see `AppDelegate.swift`).
// When Siri takes the audio, WebKit pauses the element and nothing we do will
// keep it sounding.
//
// So both halves of the request are answered, in the order they can be:
//   - the duck is ATTEMPTED — the envelope goes faint the moment the notice
//     arrives, so if the sound is still going (the notice can beat WebKit's
//     pause, and not every interruption stops playback) it goes quiet rather
//     than staying at full under Siri;
//   - coming back is GUARANTEED, which is the part that was actually broken.
//     The element keeps its position through an interruption, so the way back
//     is a `play()` and a rise from silence rather than a snap at full volume.
//
// The notice comes from `NowPlayingPlugin.swift`, which observes and reports
// and changes nothing. This file makes every decision.

/** How faint the music goes while something else has the audio. */
const INTERRUPT_LEVEL = 0.12
/** Down to that. Short — Siri is already talking. */
const INTERRUPT_DUCK_SEC = 0.2
/**
 * ⚠️ A DUCK MUST NOT BE ABLE TO OUTLIVE ITS INTERRUPTION. If the `ended` notice
 * never comes — the app was killed and restored, iOS simply did not send one —
 * an envelope left at `INTERRUPT_LEVEL` is a player that is quiet for ever with
 * a volume slider saying otherwise, and nothing anywhere to explain it.
 *
 * ⚠️ BUT IT ONLY LETS GO WHILE THE ELEMENT IS PAUSED, and that qualifier is the
 * whole of it. This note used to say the element is paused by now "in every
 * case that matters, so putting the envelope back is inaudible" — and that was
 * a guess, made when nobody had heard one. It is WRONG: James, 2026-09-15,
 * on the phone — "yes on siri, hear faded sound good". The music really does
 * carry on under Siri, which is the ideal half of what he asked for and also
 * the thing that makes a blind restore audible: a Siri turn longer than this
 * (a timer being set, a message read back, any dictation) would snap the music
 * to full volume with Siri still talking over it.
 *
 * So while it is still sounding the duck stays and this simply looks again.
 * Nothing is stranded by that: `ended` clears it, and so does play, pause and
 * a new track — every way out of an interruption there is.
 */
const INTERRUPT_DUCK_MAX_MS = 8000

/** Was the music ours when the interruption began, or had it already stopped? */
let interruptedPlaying = false
let duckTimer: number | null = null

function clearInterruptionDuck(): void {
  if (duckTimer !== null) {
    clearTimeout(duckTimer)
    duckTimer = null
  }
}

/** Something else has the audio. Go faint if we can, and remember it was ours. */
export function interruptionBegan(): void {
  // The engine owns the session, so it hears iOS directly and acts itself.
  if (native) return
  clearInterruptionDuck()
  // Playing right now, OR paused by something outside a moment ago: WebKit's
  // pause and this notice race, and whichever lands first this has to be true.
  interruptedPlaying = wasOurs(state.playing, Date.now() - lastExternalPauseAt)
  noteEvent('interruption', { half: 'began', ours: interruptedPlaying, sec: state.currentSec })
  if (!interruptedPlaying) return
  rampTo(active, INTERRUPT_LEVEL, INTERRUPT_DUCK_SEC)
  armDuckRelease()
}

/**
 * Let a duck go once doing so cannot be heard — and look again until it can.
 *
 * Silent while the music is still sounding: putting the envelope back then is
 * exactly the snap-to-full-volume-under-Siri this guards against. See the note
 * on `INTERRUPT_DUCK_MAX_MS`.
 */
function armDuckRelease(): void {
  duckTimer = setTimeout(() => {
    duckTimer = null
    if (!el().paused) {
      // Still audible, so the interruption is still running: leave it down.
      armDuckRelease()
      return
    }
    endFade(active, 1)
  }, INTERRUPT_DUCK_MAX_MS) as unknown as number
}

/**
 * The interruption is over. Bring the music back, if it was ours to bring back.
 *
 * `resume` is iOS's own `shouldResume`, passed through UNCOLLAPSED — false and
 * missing are different answers, and `shouldComeBack` is the one place that
 * knows the difference. Resolves to whether anything was actually restarted.
 *
 * ⚠️ THE ENVELOPE IS PUT BACK ON EVERY PATH, including every way of deciding
 * not to play. A `return` that leaves it at `INTERRUPT_LEVEL` is a player that
 * comes back quiet later, for a reason nobody could ever find.
 */
export async function interruptionEnded(resume: boolean | null | undefined, fadeSec = 0.6): Promise<boolean> {
  if (native) return false
  // ⚠️ Only put back an envelope this file took down. A blanket `endFade` here
  // would stamp on a fade-in that had nothing to do with the interruption.
  const ducked = duckTimer !== null
  clearInterruptionDuck()
  const ours = interruptedPlaying
  interruptedPlaying = false
  const audio = el()
  const playable = shouldComeBack({
    ours,
    shouldResume: resume,
    paused: audio.paused,
    loaded: !!audio.getAttribute('src'),
  })
  noteEvent('interruption', { half: 'ended', ours, resume, playing: !audio.paused, willPlay: playable })
  if (!playable) {
    if (ducked) endFade(active, 1)
    return false
  }
  // A change-over the interruption outlived is finished off rather than picked
  // up mid-blend: its ramps ran on wall-clock timers all the way through.
  finishRetirement()
  // Up from silence, not straight back in at full — the music returning is an
  // arrival, and it is the one bit of the ideal shape that is ours to give.
  setFade(active, 0)
  rampTo(active, 1, fadeSec)
  ensureRunning()
  try {
    await audio.play()
    return true
  } catch (error) {
    noteEvent('interruption', { half: 'ended', resumed: false, why: error instanceof Error ? error.name : String(error) })
    endFade(active, 1)
    set({ playing: false })
    return false
  }
}

/** The Output button was tapped: a pause in the next while is the sound moving. See `routeGraceUntil`. */
export function expectRouteChange(): void {
  // AVPlayer carries on across a route change by itself.
  if (native) return
  if (state.playing) routeGraceUntil = Date.now() + ROUTE_PICK_MS
}

/**
 * iOS says the route changed, with its reason (`NowPlayingPlugin.routeChanged`).
 * WebKit's pause may already have landed, or may be about to.
 */
export function routeChanged(reason: string): void {
  if (native) return native.routeChanged()
  if (reason === 'device out') {
    // Headphones out: the pause is meant. Close any window the button opened too.
    routeGraceUntil = 0
    return
  }
  const now = Date.now()
  if (state.playing) {
    routeGraceUntil = Math.max(routeGraceUntil, now + ROUTE_EVENT_MS)
    return
  }
  const audio = el()
  if (now - lastExternalPauseAt < ROUTE_EVENT_MS && audio.paused && !audio.ended && audio.getAttribute('src')) {
    resumeAfterRoute(audio, `route ${reason}`)
  }
}

/**
 * Play again after the route moved. Twice more if refused: straight after the
 * switch the new output may not be ready to take sound yet.
 */
function resumeAfterRoute(audio: HTMLAudioElement, why: string, attempt = 0): void {
  lastExternalPauseAt = 0
  ensureRunning()
  audio
    .play()
    .then(() => noteEvent('route-resume', { why, attempt, ok: true }))
    .catch((error: unknown) => {
      noteEvent('route-resume', { why, attempt, ok: false, error: error instanceof Error ? error.name : String(error) })
      if (attempt < 2) setTimeout(() => resumeAfterRoute(audio, why, attempt + 1), attempt === 0 ? 300 : 900)
      else set({ playing: false })
    })
}

/**
 * Fade what is playing down to silence over `seconds`, leaving it playing.
 *
 * Used by the needle change on an ALBUM change, where the two records are
 * deliberately not blended: the outgoing one sinks away while the arm comes off,
 * and the new one rises under the scratch after it. Within an album the tracks
 * genuinely overlap instead — see `crossfade`.
 */
export function duck(seconds: number): void {
  if (native) return native.duck(seconds)
  rampTo(active, 0, seconds)
}

/**
 * Start the current track again from the top, with a fade.
 *
 * `repeat: 'one'` needs this: the needle really does come off and go back to
 * the start, and reloading the file to say so would throw away a decode the
 * element already has.
 */
export async function restart(fadeInOverrideSec?: number): Promise<void> {
  if (native) return native.restart(fadeInOverrideSec)
  const audio = el()
  try { audio.currentTime = 0 } catch { /* not seekable yet */ }
  set({ currentSec: 0 })
  beginTrack(active, fadeInOverrideSec === undefined ? undefined : Math.max(fadeInOverrideSec, fadeInSec))
  await play()
}

/**
 * The element the app is currently about.
 *
 * ⚠️ NEVER CACHE WHAT THIS RETURNS. It changes at every crossfade. The Media
 * Session is fine calling it per use; the Web Audio graph is not, which is why
 * `mediaElements()` exists and the graph captures both at once.
 */
export function mediaElement(): HTMLAudioElement {
  if (native) return native.mediaElement()
  return el()
}

/**
 * Both elements, for the Web Audio graph to capture.
 *
 * `createMediaElementSource` is once-per-element and permanent, so a graph that
 * captured only the active deck would silence the app the first time a
 * crossfade made the other one active — see `audioGraph.ts`.
 */
export function mediaElements(): [HTMLAudioElement, HTMLAudioElement] {
  if (native) return native.mediaElements()
  return [element(0), element(1)]
}

/** Stop, release both files, and forget everything — a preview included. */
export function stop(): void {
  if (native) return native.stop()
  finishRetirement()
  const audio = el()
  stopPreview()
  endFade(active, 1)
  markOwnPause()
  audio.pause()
  audio.removeAttribute('src')
  audio.load()
  const deck = decks[active]
  if (deck.url) {
    releaseTrackUrl(deck.url)
    deck.url = null
  }
  set({ playing: false, currentSec: 0, durationSec: 0, loading: false })
}

// ── Preview ──────────────────────────────────────────────────────────────────
//
// Ten seconds of a track, taken ten seconds in — the one way to hear something
// WITHOUT putting the record on (§ James, 2026-09-08: every other play goes to
// the deck and cues the arm; this is the exception).
//
// ⚠️ A THIRD, dedicated element, and that is deliberate. The two decks above
// are the queue's; a preview must not disturb either of them, because
// auditioning a track has to leave what you had cued up exactly where it was.
// It is reused for every preview and emptied the moment a preview stops, so it
// pins nothing between previews.
//
// Ten seconds in, because the first ten seconds of a record are the part that
// is least like it — an intro, a count-in, or silence.

/** How far into the track a preview starts. */
export const PREVIEW_START_SEC = 10
/** How long it runs for. */
export const PREVIEW_RUN_SEC = 10
/** A track shorter than this cannot give ten seconds from ten seconds in. */
const PREVIEW_MIN_SEEKABLE_SEC = PREVIEW_START_SEC + 2

let previewEl: HTMLAudioElement | null = null
let previewUrl: string | null = null
let previewTimer: number | null = null
let previewStopped: (() => void) | null = null

/** Told when a preview finishes on its own, so the button can go back to rest. */
export function setPreviewStoppedCallback(fn: (() => void) | null): void {
  previewStopped = fn
}

function previewElement(): HTMLAudioElement {
  if (previewEl) return previewEl
  const audio = new Audio()
  audio.preload = 'metadata'
  audio.hidden = true
  audio.setAttribute('data-jukebox-preview', '')
  try {
    document.body.appendChild(audio)
  } catch { /* no document — it works detached */ }
  previewEl = audio
  return audio
}

/**
 * Play ten seconds of a file, starting ten seconds in.
 *
 * ⚠️ The seek happens on `loadedmetadata` and not before. Setting
 * `currentTime` on an element that has not worked out its duration yet is
 * silently ignored by every engine, so the preview would start at 0:00 and
 * nothing anywhere would say why.
 */
export function startPreview(file: SourceFile, volume: number): void {
  if (native) return native.startPreview(file, volume)
  stopPreview()
  const audio = previewElement()
  const url = trackUrl(file)
  previewUrl = url
  audio.volume = Math.max(0, Math.min(1, volume))
  audio.src = url

  const finish = () => {
    stopPreview()
    previewStopped?.()
  }

  audio.addEventListener('loadedmetadata', () => {
    const duration = audio.duration
    const known = Number.isFinite(duration) && duration > 0
    const from = known && duration > PREVIEW_MIN_SEEKABLE_SEC ? PREVIEW_START_SEC : 0
    try { audio.currentTime = from } catch { /* not seekable — start where it is */ }
    void audio.play().catch(finish)
    const runFor = known ? Math.min(PREVIEW_RUN_SEC, Math.max(1, duration - from)) : PREVIEW_RUN_SEC
    previewTimer = setTimeout(finish, runFor * 1000) as unknown as number
  }, { once: true })

  // A file the browser cannot decode ends the preview rather than leaving the
  // button stuck saying "stop" over silence.
  audio.addEventListener('error', finish, { once: true })
  audio.addEventListener('ended', finish, { once: true })
}

/** Stop a preview and let go of the file. Safe to call when none is running. */
export function stopPreview(): void {
  if (native) return native.stopPreview()
  if (previewTimer !== null) {
    clearTimeout(previewTimer)
    previewTimer = null
  }
  if (previewEl) {
    markOwnPause()
    previewEl.pause()
    previewEl.removeAttribute('src')
    previewEl.load()
  }
  if (previewUrl) {
    releaseTrackUrl(previewUrl)
    previewUrl = null
  }
}

/** Follow the volume slider while a preview is running. */
export function setPreviewVolume(volume: number): void {
  if (native) return native.setPreviewVolume(volume)
  if (previewEl) previewEl.volume = Math.max(0, Math.min(1, volume))
}

// ── Shuffle ──────────────────────────────────────────────────────────────────

/**
 * A proper Fisher-Yates shuffle of an index list.
 *
 * ⚠️ NOT `sort(() => Math.random() - 0.5)`, which is the one-liner everybody
 * reaches for and which is not a shuffle: it is biased, badly, and with V8's
 * sort it leaves large runs of the original order intact. On an album that
 * reads as "shuffle doesn't work", because the first four tracks keep coming up
 * in order — a bug report nobody can ever reproduce on demand.
 */
export function shuffled(length: number, keepFirst?: number): number[] {
  return shuffleIndices(Array.from({ length }, (_, i) => i), keepFirst)
}

/**
 * Shuffle a given list of queue indices (a copy — the input is untouched),
 * with `keepFirst` moved to the front when it is in the list.
 *
 * Exists so turning shuffle on or off can work on the CURRENT order rather than
 * on `0…queue.length`: songs removed from Up Next stay in `queue` (only `order`
 * forgets them), so rebuilding from the queue's length brought every removed
 * song back.
 */
export function shuffleIndices(indices: readonly number[], keepFirst?: number): number[] {
  const order = [...indices]
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  // The track already playing stays where it is rather than being yanked away
  // the moment shuffle is switched on mid-song.
  if (keepFirst !== undefined) {
    const at = order.indexOf(keepFirst)
    if (at > 0) {
      ;[order[0], order[at]] = [order[at], order[0]]
    }
  }
  return order
}
