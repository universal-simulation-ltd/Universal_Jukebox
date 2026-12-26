import { create } from 'zustand'
import { madeSleeve, madeSleeveNow } from '../lib/madeSleeves'
import { isMiniMode } from '../lib/miniMode'
import type { SourceFile } from '../lib/types'
import { coverUrl, fallbackHue } from '../lib/art'
import { clipLevel, followMusic, playCountTick, playTransportCue, setCueOutput } from '../lib/crackle'
import { isNativeShell } from '../lib/nativeFile'
import { resolveDeck } from '../lib/decks'
import * as audio from '../lib/audio'
import type { FadeCurve } from '../lib/fadeCurve'
import * as db from '../lib/library'
import * as ms from '../lib/mediaSession'
import { cachedGain, measureGain } from '../lib/loudness'
import { holdSession, onSessionSaved, readSession, saveSession } from '../lib/session'
import { lockArt } from '../lib/lockArt'
import { announceTrack, withdrawTrack } from '../lib/trackNotify'
import {
  clearLockScreen,
  followProgress,
  setInterruptionHandler,
  setRouteHandler,
  showOnLockScreen,
} from '../lib/nowPlayingNative'
import { shuffled, shuffleIndices } from '../lib/audio'
import type { Album, Track } from '../lib/types'
import { sortAlbumTracks, useLibraryStore } from './libraryStore'
import { newSeed, shuffleQueue, type ShuffleKind } from '../lib/libraryView'
import { resumeQueue } from '../lib/voicePlan'
import { queueWithout } from '../lib/queueRemoval'
import { CROSSFADE_LIMITS, settings, useSettingsStore } from './settingsStore'
import { shouldCountAfterSwipe, shouldRunCeremony } from '../lib/ceremony'
import { artistKey, changeBetween, planHandover, type Change, type Handover } from '../lib/transition'
import { navigate } from '../lib/route'
import { cachedIntro, introHold, INTRO_HOLD_MAX, INTRO_MIN, measureIntro } from '../lib/intro'
import { cachedOutro, measureOutro, OUTRO_LEAD_MAX, OUTRO_MIN, outroLead } from '../lib/outro'
import { noteEvent } from '../lib/bgLog'
import { followLockLyrics, lockLyricsAvailable } from '../lib/lockLyrics'
import { findLockLines, LINES_AHEAD, lockLinesFor } from '../lib/lockLinesAhead'
import { useLyricsStore } from './lyricsStore'
import { getT } from '../i18n/runtime.ts'
import { isMusicLibraryTrack, songIdOf } from '../lib/appleMusic'
import { isExampleTrack } from '../lib/exampleLibrary'
import {
  ENGINE_LOOKAHEAD,
  transitionFor,
  upcomingCursors,
  type ChangeoverTimes,
  type EngineEntryDraft,
  type EnginePlanDraft,
  type SiriManifestDraft,
  type SiriTrackDraft,
} from '../lib/enginePlan'
import type { EngineSnapshot } from '../lib/audioEngine'

// Playback: the queue, what is on, and the transport.
//
// The queue is a list of TRACKS plus an ORDER — a list of indices into it. That
// indirection is what makes shuffle honest: shuffling permutes the order and
// leaves the queue alone, so turning shuffle off restores the real running
// order of the album rather than a re-sorted approximation of it, and "next"
// means the same thing to the UI in both modes.

export type Repeat = 'off' | 'all' | 'one'

/**
 * What the deck itself is doing, as opposed to what the pickup is doing.
 *
 * - `arriving` — the medium is coming in from above and fading up into place.
 * - `leaving`  — it is lifting away and fading out, because a DIFFERENT record
 *                is about to go on.
 * - `idle`     — it is simply there.
 *
 * ⚠️ Read by `Deck.tsx`, which animates the whole face as one block. That is
 * what lets the cover swap happen while the picture is invisible: the old
 * record fades out, the album underneath changes, the new one fades in — with
 * no face needing to know anything about it, and no cross-dissolve between two
 * covers to build three times over.
 */
export type DeckPhase = 'idle' | 'arriving' | 'leaving'

const VOLUME_KEY = 'unisim-jukebox-volume'
const MODES_KEY = 'unisim-jukebox-modes'

interface PlayerState {
  queue: Track[]
  /** Indices into `queue`, in play order. */
  order: number[]
  /** Position within `order`, not within `queue`. -1 when nothing is loaded. */
  cursor: number

  playing: boolean
  loading: boolean
  currentSec: number
  durationSec: number
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: Repeat
  error: string | null
  /**
   * The track whose file could not be found when `error` was raised, or null
   * when the error is about something else.
   *
   * ⚠️ The TRACK, not a reason. Why it was missing — a deleted file, or a
   * folder whose permission lapsed — is read live from the library by
   * `useMissingFile`, so the error can change its mind the moment the folder
   * comes back. Cleared everywhere `error` is.
   */
  missingTrack: Track | null
  /**
   * Tracks skipped because they could not be played — gone from the Music
   * library, a file moved — for "N tracks couldn't play" (`SkippedBanner`).
   */
  skipped: SkippedTrack[]

  /**
   * The first-play ceremony (§22.9 of next-products.md): the platter spins up,
   * the arm comes down, 2·1 counts beside the deck, and the track starts.
   *
   * ⚠️ ONCE PER SESSION, on the FIRST play only. A ceremony before
   * every track is an app you close. `ceremonyDone` is deliberately NOT
   * persisted — it resets with the tab, because the ceremony is an arrival and
   * arriving happens once per visit, not once ever.
   */
  ceremony: boolean
  ceremonyDone: boolean
  /** 5…1 on the session's first play, 2, 1 after it — or null when no countdown is running. */
  ceremonyCount: number | null
  /** The countdown running is the session's long first one, from 4. */
  ceremonyLong: boolean
  /**
   * A crossfade across a change of RECORD is running (`startBlend`): its length,
   * when it started, and a serial so each one is a new value. `DeckSwiper`
   * slides the machines.
   *
   * ⚠️ NULL THE MOMENT IT IS OVER, and that is not tidiness — it is the whole
   * bug (James, 2026-09-15: "when choosing a track out of the library it shows
   * the correct disc with lyrics but then animates the same track coming in
   * from the right"). This used to be set by `startBlend` and never unset, so
   * after the first record change of a session it stayed truthy for ever.
   * `DeckSwiper` starts its slide from an effect keyed on this value — which
   * runs on MOUNT as well as on change — so every later visit to Now Playing
   * replayed the slide against whatever was current: the record already on the
   * deck sliding out to the left while an identical one arrived from the right.
   * Playing from the library is the easiest way to see it, because it opens Now
   * Playing (`showTheDeck`) and so mounts a fresh swiper every time.
   *
   * `at` is the second half of the same guard: a swiper that mounts PART WAY
   * through a real blend must not start a full-length slide over what is left
   * of it.
   */
  blend: { ms: number; n: number; at: number } | null
  /** That crossfade's silent 3, 2, 1 — shown where the start's 2, 1 is. */
  blendCount: number | null
  /** Whether the tonearm is down. True whenever a ceremony is not running. */
  armDown: boolean
  /**
   * True while the arm is off the record between two tracks.
   *
   * ⚠️ Read by `followPlayback`, which otherwise puts the arm straight back
   * down: the outgoing track is still playing as the arm lifts, and "playing"
   * is what that function normally takes as proof the arm belongs on the
   * record. The ceremony has exactly the same exemption, for the same reason.
   */
  handover: boolean
  /** The track being previewed, or null. Never the same thing as `playing`. */
  previewTrackId: string | null
  /** What the deck is doing: arriving, leaving, or simply sitting there. */
  deckPhase: DeckPhase
  /** The album the last ceremony was run for, so the same record doesn't repeat it. */
  lastCeremonyAlbumId: string | null
  /** Its artist, folded, for `ceremonyMode: 'artist'`. */
  lastCeremonyArtist: string | null
  /** When the last ceremony started, for the cooldown. Epoch ms. */
  lastCeremonyAt: number

  playTracks(tracks: Track[], startAt?: number): void
  toggle(): void
  next(): void
  previous(): void
  /**
   * Play the track at this position in `order` — NOT in `queue`.
   *
   * The distinction is the whole reason this takes the index it does: with
   * shuffle on, `queue[3]` and `order[3]` are different tracks, and every list
   * that shows what is coming up walks `order`. Out-of-range indices and the
   * currently-playing one are both no-ops rather than errors.
   */
  jumpTo(orderIndex: number, options?: { onDeck?: boolean }): void
  seekTo(seconds: number): void
  seekBy(offset: number): void
  setVolume(v: number): void
  toggleMute(): void
  toggleShuffle(): void
  cycleRepeat(): void
  /** Straight to a repeat mode — Now Playing's buttons (`PlayModes`). */
  setRepeat(repeat: Repeat): void
  /** Any click, key, or second press of play cuts straight to the audio. */
  skipCeremony(): void
  /** Stop the countdown and do NOT start the song: pressed by mistake (James, 2026-12-18). */
  cancelCeremony(): void
  /** A swipe has begun during the countdown: stop counting while the finger decides. */
  holdCeremony(): void
  /** That swipe went nowhere: count again from the start. A no-op unless held. */
  resumeCeremony(): void
  /** The long first countdown's "Don't show this again": straight to the usual 2, 1, now and from then on. */
  shortenCeremony(): void
  /**
   * Ten seconds of a track from ten seconds in — the ONE way to hear something
   * without putting the record on. Pressing it again stops it.
   */
  preview(track: Track): void
  stopPreview(): void
  enqueue(tracks: Track[], mode: 'next' | 'end'): void
  removeFromQueue(index: number): void
  clearQueue(): void
  dismissError(): void
  /** Clear "N tracks couldn't play". */
  dismissSkipped(): void
  /** "Resume listening": the last queue, at the song and second you had reached. */
  resume(): void
  /** The Home Screen shortcuts and the library's shuffle button — see `shuffleQueue`. */
  /** Only `tracks`, when given — the songs the list shows (a genre, a search). */
  shuffleSongs(tracks?: readonly Track[]): void
  /** Only `albums`, when given — the albums the list shows ("Full albums", a genre, a search). */
  shuffleAlbums(albums?: readonly Album[]): void
  /** Only the artists of `albums`, when given — the artists the list shows ("Min. 3", a genre, a search). */
  shuffleArtists(albums?: readonly Album[]): void
  /**
   * Try the missing track again, once its folder is back. The one thing the
   * transport cannot do for itself here: `unreachable` stopped and emptied the
   * player, so the play button has nothing loaded to resume.
   */
  replayMissing(): void
}

function readModes(): { shuffle: boolean; repeat: Repeat } {
  try {
    const raw = localStorage.getItem(MODES_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { shuffle?: boolean; repeat?: Repeat }
      return {
        shuffle: !!parsed.shuffle,
        repeat: parsed.repeat === 'all' || parsed.repeat === 'one' ? parsed.repeat : 'off',
      }
    }
  } catch { /* storage disabled, or someone else's JSON */ }
  return { shuffle: false, repeat: 'off' }
}

function readNumber(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key)
    if (raw !== null) {
      const n = Number(raw)
      if (Number.isFinite(n) && n >= 0 && n <= 1) return n
    }
  } catch { /* ignore */ }
  return fallback
}

const modes = readModes()

// ── Learnt durations (see `onDuration`) ──────────────────────────────────────
const DURATION_PUBLISH_DELAY_MS = 2500
const pendingDurations = new Map<string, number>()
let durationFlush: ReturnType<typeof setTimeout> | null = null

function flushDurations(): void {
  durationFlush = null
  if (pendingDurations.size === 0) return
  const learnt = new Map(pendingDurations)
  pendingDurations.clear()
  useLibraryStore.setState({
    tracks: useLibraryStore.getState().tracks.map((t) => {
      const sec = learnt.get(t.id)
      return sec !== undefined && !t.durationSec ? { ...t, durationSec: sec } : t
    }),
  })
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  queue: [],
  order: [],
  cursor: -1,
  playing: false,
  loading: false,
  currentSec: 0,
  durationSec: 0,
  volume: readNumber(VOLUME_KEY, 0.85),
  muted: false,
  shuffle: modes.shuffle,
  repeat: modes.repeat,
  error: null,
  missingTrack: null,
  skipped: [],
  ceremony: false,
  ceremonyDone: false,
  ceremonyCount: null,
  ceremonyLong: false,
  // Nothing has played yet, so the arm is parked — not resting on a record
  // that is not turning.
  armDown: false,
  handover: false,
  previewTrackId: null,
  deckPhase: 'idle',
  lastCeremonyAlbumId: null,
  lastCeremonyArtist: null,
  lastCeremonyAt: 0,
  blend: null,
  blendCount: null,

  /**
   * Replace the queue and start playing.
   *
   * `startAt` is an index into `tracks` — the track the user actually clicked —
   * and it survives shuffling: `shuffled()` keeps it first, so pressing play on
   * track 9 with shuffle on plays track 9 and then wanders, rather than
   * immediately playing something else. Anything else reads as a broken click.
   */
  playTracks(tracks, startAt = 0) {
    if (tracks.length === 0) return
    get().stopPreview()
    showTheDeck()
    const { shuffle } = get()
    const order = shuffle
      ? shuffled(tracks.length, startAt)
      : Array.from({ length: tracks.length }, (_, i) => i)
    const cursor = shuffle ? 0 : startAt

    /**
     * ⚠️ THE SONG THAT IS ALREADY PLAYING IS NOT PUT ON AGAIN (James,
     * 2026-09-13: "the track animates on to the record player, it should
     * already be there though because it's playing").
     *
     * Tapping it — from its album, from a shelf, from anywhere — used to reach
     * `startCeremonyOrPlay`, which cues the record from the top: the whole
     * arrival animation over a record that was already turning, and the song
     * you were in the middle of restarted at 0:00. `jumpTo` has always refused
     * to re-cue the current track (see above); this is the same rule for the
     * other way in.
     *
     * The QUEUE still changes, because that part of the tap is meaningful —
     * play an album from the song you are on and the rest of it follows. Only
     * the needle is left alone.
     */
    const wanted = tracks[order[cursor]]
    const onTheDeck = currentTrack(get())
    const alreadyOn = !!wanted && !!onTheDeck && wanted.id === onTheDeck.id && get().playing && !get().ceremony

    set({ queue: tracks, order, cursor, error: null, missingTrack: null })
    if (alreadyOn) {
      publishNowPlaying(wanted)
      prefetchNext(get)
      return
    }
    startCeremonyOrPlay(set, get, wanted)
  },

  toggle() {
    const { playing, ceremony } = get()
    // A second press of play during the ceremony is one of the three documented
    // ways to skip it — not a pause.
    if (ceremony) {
      get().skipCeremony()
      return
    }
    if (playing) audio.pause('button')
    else void audio.play()
  },

  next() {
    advance(set, get, 1)
  },

  previous() {
    // The convention every player shares: "previous" restarts the current track
    // unless you are already near its start. Jumping back mid-song is almost
    // never what the button was pressed for.
    if (get().currentSec > 3) {
      audio.seek(0)
      return
    }
    advance(set, get, -1)
  },

  jumpTo(orderIndex, options) {
    const { order, cursor } = get()
    if (orderIndex < 0 || orderIndex >= order.length) return
    // Tapping the track that is already playing is not a request to restart it —
    // it is a mis-tap, and re-cueing the needle on it would be a surprise.
    if (orderIndex === cursor) return
    // A jump is a play, and two records at once is not a preview.
    get().stopPreview()
    // Read NOW, before anything moves — see `shouldCountAfterSwipe`.
    const { ceremony, playing, loading, handover } = get()
    const count = !!options?.onDeck && shouldCountAfterSwipe({
      mode: settings().ceremonyMode,
      reducedMotion: prefersReducedMotion(),
      ceremony,
      playing,
      changing: loading || handover || audio.crossfading(),
    })
    // The old song's count must not run out while the new one is copied.
    if (count && ceremony) get().holdCeremony()
    playAt(set, get, orderIndex, false, options?.onDeck, count)
  },

  seekTo(seconds) {
    audio.seek(seconds)
  },

  seekBy(offset) {
    audio.seek(get().currentSec + offset)
  },

  setVolume(v) {
    const volume = Math.max(0, Math.min(1, v))
    audio.setVolume(volume)
    // Moving the slider off zero is an unmute — leaving it muted while the
    // slider says 60% is a control that lies.
    if (volume > 0 && get().muted) {
      audio.setMuted(false)
      set({ muted: false })
    }
    audio.setPreviewVolume(get().muted ? 0 : volume)
    try { localStorage.setItem(VOLUME_KEY, String(volume)) } catch { /* ignore */ }
    set({ volume })
  },

  toggleMute() {
    const muted = !get().muted
    audio.setMuted(muted)
    audio.setPreviewVolume(muted ? 0 : get().volume)
    set({ muted })
  },

  toggleShuffle() {
    const shuffle = !get().shuffle
    const { order, cursor } = get()
    const playingIndex = cursor >= 0 ? order[cursor] : undefined

    // From the current order, never from queue.length: a song taken out of Up
    // Next is gone from `order` but still in `queue`, and must stay gone.
    const nextOrder = shuffle
      ? shuffleIndices(order, playingIndex)
      : [...order].sort((a, b) => a - b)
    // Keep the CURRENT track current. Turning shuffle on or off mid-song must
    // never change what is playing — only what comes after it.
    const nextCursor = playingIndex === undefined ? -1 : nextOrder.indexOf(playingIndex)

    persistModes(shuffle, get().repeat)
    set({ shuffle, order: nextOrder, cursor: nextCursor })
  },

  cycleRepeat() {
    const repeat: Repeat = get().repeat === 'off' ? 'all' : get().repeat === 'all' ? 'one' : 'off'
    persistModes(get().shuffle, repeat)
    set({ repeat })
  },

  setRepeat(repeat) {
    persistModes(get().shuffle, repeat)
    set({ repeat })
  },

  skipCeremony() {
    if (!get().ceremony) return
    clearCeremony()
    // ⚠️ `deckPhase: 'idle'` too. Skipping cuts the countdown short, and a
    // record left mid-arrival — half faded in, floating above the deck — is the
    // one state the animation must never be able to stick in.
    set({ ceremony: false, ceremonyDone: true, ceremonyCount: null, armDown: true, deckPhase: 'idle' })
    void audio.play()
  },

  shortenCeremony() {
    useSettingsStore.getState().set('longFirstCount', false)
    if (!get().ceremony || !get().ceremonyLong) return
    clearCeremony()
    countDown(set, get, COUNT_FROM)
  },

  holdCeremony() {
    if (!get().ceremony) return
    clearCeremony()
    ceremonyHeld = true
  },

  resumeCeremony() {
    if (!ceremonyHeld || !get().ceremony) return
    clearCeremony()
    set({ armDown: false })
    countDown(set, get, get().ceremonyLong ? FIRST_COUNT_FROM : COUNT_FROM)
  },

  cancelCeremony() {
    if (!get().ceremony) return
    clearCeremony()
    // The song stays cued, needle up and silent: play starts it as usual.
    set({ ceremony: false, ceremonyDone: true, ceremonyCount: null, armDown: false, deckPhase: 'idle' })
    audio.pause('button')
  },

  /**
   * Preview a track: ten seconds, from ten seconds in, with the scratch.
   *
   * ⚠️ THE ONE PLAY THAT DOES NOT GO TO THE DECK. Everything else — a track
   * row, an album, a search result — navigates to Now Playing and cues the arm
   * (James, 2026-09-08). This is the exception that makes that bearable: a way
   * to answer "is this the one I mean?" from the library, without a queue, a
   * ceremony or a change of screen.
   *
   * It runs on its own element (see `lib/audio.ts`), so the queue survives it.
   * What it does NOT do is play over the top of the music: whatever is playing
   * is paused first, because two records at once is not a preview.
   */
  preview(track) {
    if (get().previewTrackId === track.id) {
      get().stopPreview()
      return
    }
    if (whenPlayable(set, track, () => get().preview(track))) return
    const file = useLibraryStore.getState().fileFor(track)
    if (!file) {
      set({
        error: getT()('player.error_unreachable'),
        missingTrack: track,
      })
      return
    }
    audio.pause('preview')
    audio.stopPreview()
    set({ previewTrackId: track.id, error: null, missingTrack: null })
    audio.startPreview(file, get().muted ? 0 : get().volume)
    // The scratch rides along, because the needle is landing on something —
    // it is just not landing on the deck you can see.
    needleDrop(get().volume)
  },

  stopPreview() {
    audio.stopPreview()
    if (get().previewTrackId !== null) set({ previewTrackId: null })
  },

  enqueue(tracks, mode) {
    if (tracks.length === 0) return
    const { queue, order, cursor } = get()
    if (queue.length === 0) {
      get().playTracks(tracks, 0)
      return
    }
    const base = queue.length
    const added = tracks.map((_, i) => base + i)
    const nextQueue = [...queue, ...tracks]
    // "Play next" splices into the ORDER right after the cursor, not into the
    // queue — so it works identically with shuffle on, which is the only time
    // anyone actually reaches for it.
    const nextOrder = mode === 'next' && cursor >= 0
      ? [...order.slice(0, cursor + 1), ...added, ...order.slice(cursor + 1)]
      : [...order, ...added]
    set({ queue: nextQueue, order: nextOrder })
  },

  removeFromQueue(orderIndex) {
    const { order, cursor } = get()
    if (orderIndex < 0 || orderIndex >= order.length) return
    // Removing the track that is playing would leave the cursor pointing at
    // something the user did not choose. Skipping to the next one first is the
    // only behaviour that isn't a surprise.
    if (orderIndex === cursor) {
      advance(set, get, 1)
      return
    }
    const nextOrder = order.filter((_, i) => i !== orderIndex)
    set({
      order: nextOrder,
      cursor: orderIndex < cursor ? cursor - 1 : cursor,
    })
  },

  clearQueue() {
    audio.stop()
    set({ previewTrackId: null })
    publishNowPlaying(null)
    set({ queue: [], order: [], cursor: -1, playing: false, currentSec: 0, durationSec: 0, deckPhase: 'idle' })
  },

  dismissError() {
    set({ error: null, missingTrack: null })
  },

  dismissSkipped() {
    set({ skipped: [] })
  },

  resume() {
    const saved = readSession()
    if (!saved) return
    // Kept in PLAY order; tracks gone from the library since are left out —
    // the same rule a locked iPhone's Siri resumes by (`lib/voicePlan.ts`).
    const found = resumeQueue(saved, useLibraryStore.getState().tracks)
    if (!found) return
    const { tracks: sequence, at } = found
    get().stopPreview()
    showTheDeck()
    set({ queue: sequence, order: sequence.map((_, i) => i), cursor: at, error: null, missingTrack: null })
    audio.setStartAt(saved.sec)
    startCeremonyOrPlay(set, get, sequence[at])
  },

  shuffleSongs(tracks) {
    startShuffle(get, 'songs', undefined, tracks)
  },
  shuffleAlbums(albums) {
    startShuffle(get, 'albums', albums)
  },
  shuffleArtists(albums) {
    startShuffle(get, 'artists', albums)
  },

  replayMissing() {
    const track = get().missingTrack
    if (!track) return
    set({ error: null, missingTrack: null })
    // The cursor is already ON the missing track — `playAt` moves it before it
    // looks for the file — so this is that track going on, not a new queue.
    // A missing PREVIEW is the one exception, and gets its preview back.
    if (currentTrack(get())?.id === track.id) {
      showTheDeck()
      startCeremonyOrPlay(set, get, track)
    } else {
      get().preview(track)
    }
  },
}))

/**
 * Send the user to Now Playing when they start something.
 *
 * ⚠️ Done HERE rather than in each button, and that is deliberate: `playTracks`
 * is the single funnel for "the user explicitly started this", which is already
 * what decides whether the ceremony runs. Two rules keyed off the same moment
 * belong in the same place — the alternative is four call sites that each have
 * to remember, and forgetting is invisible.
 *
 * It also fixes something that was quietly broken: the ceremony only renders on
 * Now Playing, so pressing play from an ALBUM ran the whole animation on a
 * screen that cannot show it. The deck the app is built around was reachable
 * only by knowing to go and look.
 *
 * ⚠️ Except at the narrowest tier, where Now Playing is deliberately not a
 * screen at all (the player bar IS the app — see `useMiniMode` in App.tsx).
 * Navigating there would land on the "the player is at the bottom" note, which
 * is a worse answer than staying where you are.
 *
 * ⚠️ EXPORTED, for the one caller that wants the navigation WITHOUT the play:
 * the album cover, when the record it would put on is already turning. That
 * caller has to make the same narrow-screen exception, and a second copy of the
 * media query is exactly the kind of rule that gets fixed in one place and not
 * the other.
 */
export function showTheDeck(): void {
  try {
    // ⚠️ The SHARED rule, not a width of its own — see `lib/miniMode.ts` for
    // what a second copy of it did to phones.
    if (isMiniMode()) return
  } catch { /* no matchMedia — assume a real screen */ }
  navigate({ view: 'playing' })
}

function persistModes(shuffle: boolean, repeat: Repeat) {
  try { localStorage.setItem(MODES_KEY, JSON.stringify({ shuffle, repeat })) } catch { /* ignore */ }
}

/**
 * Tell the OS what is playing.
 *
 * ⚠️ Called from BOTH places a track can change — `startCeremonyOrPlay` and
 * `advance` — because there is no single funnel they share. Missing this was a
 * real bug found by driving the app in a browser rather than by any test:
 * `playbackState` was being set correctly, so the OS knew something was
 * playing, while `metadata` was never set at all. The lock screen and the car
 * showed a blank card for every track, and nothing anywhere failed.
 */
function publishNowPlaying(track: Track | null): void {
  // A track that goes on ends a run of skips — see `skipPast`.
  if (track) consecutiveSkips = 0
  // …and gets its "Stable volume" level before it is loaded.
  if (track && track.id !== levelledFor) {
    levelledFor = track.id
    levelTrack(track)
  }
  if (!track) {
    ms.setMetadata(null, null)
    void clearLockScreen()
    withdrawTrack()
    return
  }
  const album = useLibraryStore.getState().albums.find((a) => a.id === track.albumId)
  // Its own artwork, or the made sleeve of an album with none
  // (`lib/madeSleeves.ts`). Not drawn yet: the card goes out now and again,
  // with the sleeve, a moment later.
  const cover = album ? coverUrl(album.id, album.cover) ?? madeSleeveNow(album) : null
  if (album && !cover) {
    void madeSleeve(album).then((url) => {
      if (url && currentTrack(usePlayerStore.getState())?.id === track.id) publishNowPlaying(track)
    })
  }
  ms.setMetadata(track, cover)
  // A notification for the song, in place of the last one — `lib/trackNotify.ts`.
  if (settings().trackNotifications) announceTrack(track, cover)
  // Then the cover ON the machine playing it (`lib/lockArt.ts`), a frame or
  // two later — and, in the iPhone app on iOS 26, that record turning.
  const { deck, deckEras } = settings()
  const id = album?.id ?? track.albumId
  void lockArt({ albumId: id, cover, hue: fallbackHue(id), style: resolveDeck(deck, album ?? track, deckEras) }).then(
    (art) => {
      if (!art || currentTrack(usePlayerStore.getState())?.id !== track.id) return
      ms.setMetadata(track, art.stillUrl, 'image/png')
      void showOnLockScreen(
        track,
        art,
        () => {
          const { currentSec, durationSec, playing } = usePlayerStore.getState()
          return { elapsed: currentSec, duration: durationSec, playing }
        },
      )
    },
  )
}

/** The track currently pointed at, or null. */
export function currentTrack(state: Pick<PlayerState, 'queue' | 'order' | 'cursor'>): Track | null {
  if (state.cursor < 0 || state.cursor >= state.order.length) return null
  return state.queue[state.order[state.cursor]] ?? null
}

type Set = (partial: Partial<PlayerState>) => void
type Get = () => PlayerState

/**
 * The first-play ceremony's beats (§22.9), in milliseconds.
 *
 * ⚠️ THE TIMELINE LIVES HERE, IN THE STORE, AND NOT IN `Deck.tsx`.
 *
 * It was in the Deck, and that was a real bug rather than an arrangement
 * preference: the ceremonial Deck is only mounted on the Now Playing view, so
 * pressing Play from an ALBUM — the most ordinary way anyone starts music —
 * set `ceremony: true` with nothing anywhere to run the timeline or to call
 * `skipCeremony()` at the end of it. The audio is deliberately LOADED and not
 * PLAYED during the ceremony, so the failure mode was silence that never
 * resolved. Owned by the store, the beats run whether or not any deck is
 * watching, and the Deck is left to do what a view should: read the phase and
 * draw it.
 */
//
// ⚠️ TWO, ONE — NOT THREE, TWO, ONE (James, 2026-09-10: "Instead of 3,2,1 do
// just 2,1"). The first 780ms beat is simply gone and everything after it moved
// up by the same amount, so the spacing people had got used to is unchanged:
// a numeral every 780ms (Deck's `jb-count` animation is that long), the needle
// 270ms after the last one, the sound 510ms after the needle. The record's
// arrival (`jb-deck-in`, 700ms) still lands before the needle does.
const BEATS = { one: 780, land: 1050, start: 1560 }
/**
 * Where the countdown starts. The session's FIRST play counts from 5 (James,
 * 2026-12-20: "for the first play have the countdown from 5 so you can
 * register your choices"): it is the play that shows Cancel and "Don't show
 * again", and 2, 1 is gone before they can be read. Every play after it is
 * the quick 2, 1. Each extra numeral is one more `BEATS.one`. From 4 since
 * later that day (James: "Start the countdown on 4, it seems just a bit too
 * long on 5").
 */
const FIRST_COUNT_FROM = 4
const COUNT_FROM = 2

/**
 * The change-over between two tracks (§ James, 2026-09-08 and 2026-09-09).
 *
 * There are now TWO of them, because he asked for two:
 *
 *   same album      "crossfade the tracks and have the needle move into the
 *                    start position as it's beginning with the player noise"
 *   different album "fade out, fade in, have an animation of one record lifting
 *   or artist        out and fading away with the new one fading in and the
 *                    needle resetting"
 *
 * Which one runs is decided by `lib/transition.ts`, and nothing here decides it.
 *
 * ── The blend (same album) ──────────────────────────────────────────────────
 *
 * A REAL crossfade, as of 2026-09-09: the two tracks genuinely overlap on two
 * `<audio>` elements (see the top of `lib/audio.ts`). It used to be impossible
 * — one element decodes one file — and the backlog said so for a while.
 *
 * `SEC` is also the LEAD: the change-over starts that many seconds before the
 * outgoing track ends, because a crossfade cannot begin at `ended`. `MANUAL_SEC`
 * is shorter, because a crossfade you asked for by pressing Next should not
 * leave the old track audible for two more seconds.
 *
 * ── The record change (different album or artist) ───────────────────────────
 *
 * Not a blend, on purpose: the request is "fade out, fade in", which is a
 * sequence. `LIFT_MS` is a real silence between the two records, and it is the
 * number to change if it turns out to be too much — it is the price of the arm
 * genuinely going back rather than teleporting, and of the record on the deck
 * being seen to change. `SWAP_IN_MS` is how long the new record takes to settle
 * once it is on.
 */
/**
 * The crossfade's numbers, read from Settings ▸ Fine-tune… each time (James,
 * 2026-09-28: "these are the controls I want the user to be able to
 * customise"). Until then these were constants — 1.8, 1.2, 4.5, 1.5 — and those
 * are still the defaults. A skip across records stays 1.25× a skip within one.
 *
 * ⚠️ MANUAL_SEC was 0.9 until 2026-09-15, and too short to be a blend at all
 * once the shape was right: a skipped song is at full level, so 0.9s took a
 * whole song from full to nothing, which is a cut with a ramp on it. `lead-out`
 * has the outgoing song finished 30% before the end of the blend (`LEAD_OUT`).
 */
function crossfadeTimes() {
  const s = settings()
  return {
    SEC: s.xfTrackSec,
    MANUAL_SEC: s.xfSkipSec,
    RECORD_SEC: s.xfRecordSec,
    RECORD_MANUAL_SEC: s.xfSkipSec * 1.25,
    INTRO_MAX: s.xfIntroMax,
    OUTRO_MAX: s.xfOutroMax,
    SHAPE: s.xfShape,
  }
}
export const HANDOVER = { LIFT_MS: 420, SWAP_IN_MS: 620, FADE_OUT_SEC: 0.32, FADE_IN_SEC: 0.55 }
/**
 * How long the pickup takes to get back to the start during a crossfade.
 *
 * Shorter than `LIFT_MS`, and it has to be: nothing is waiting for it. The
 * music has already begun — that is what a crossfade IS — so this is the arm
 * catching up with the sound rather than the sound waiting for the arm.
 */
const NEEDLE_RETURN_MS = 380

let ceremonyTimers: number[] = []
/** The countdown is stopped under a swipe (`holdCeremony`), its timers cleared. */
let ceremonyHeld = false
let handoverTimer: number | null = null

function clearCeremony(): void {
  for (const t of ceremonyTimers) clearTimeout(t)
  ceremonyTimers = []
  ceremonyHeld = false
}

function clearHandover(): void {
  if (handoverTimer !== null) {
    clearTimeout(handoverTimer)
    handoverTimer = null
    settleDeck()
  }
}

/**
 * A cancelled change-over's phase, put back to rest.
 *
 * ⚠️ `deckPhase` goes to 'arriving' and then, ON A TIMER, back to 'idle'.
 * Clearing that timer — a second change-over starting inside the 620ms, the end
 * of the queue — left nothing to set it back when the new one kept the same
 * record: it stayed 'arriving' for good, and every deck opened afterwards
 * played the record going on again (James, 2026-09-11, iPad: "every time I
 * click the art in MiniPlayer … shows the animation of the disc going to record
 * player again"). Not while the ceremony runs: that arrival has its own timers
 * and its own end (`skipCeremony`).
 */
function settleDeck(): void {
  const s = usePlayerStore.getState()
  if (s.deckPhase !== 'idle' && !s.ceremony) usePlayerStore.setState({ deckPhase: 'idle' })
}

/**
 * Run the change-over between two tracks, then start the new one.
 *
 * `land` is what actually starts the audio, and it is handed the fade-in the
 * change-over wants — a new file, or the same one from the top for
 * `repeat: 'one'`. Which of the three shapes below runs is `plan`'s decision,
 * made in `lib/transition.ts`, and this function makes none of its own.
 *
 *   a cut       nothing animates: `land` immediately, with no fade of ours.
 *   a blend     the tracks overlap, the pickup goes back while they do.
 *   a change    the record lifts off, a silence, then the new one lands.
 *
 * ⚠️ `land` is NOT called for a blend. A crossfade has to load the incoming
 * file into the OTHER element while this one is still playing, which is a
 * different call (`audio.crossfade`) rather than a differently-timed version of
 * the same one — so a blend passes `crossfadeFile` instead and `land` is left
 * for the two paths that really do replace what is on the deck.
 */
function runHandover(
  set: Set,
  get: Get,
  plan: Handover,
  land: (fadeInSec: number | undefined) => void,
  options: {
    duckFirst: boolean
    crossfadeFile?: SourceFile | null
    crossfadeSec?: number
    holdSec?: number
    /** The blend's shape — a skip leads out instead. See `audio.crossfade`. */
    crossfadeCurve?: FadeCurve
  },
): void {
  clearHandover()
  clearBlend()

  // The blend. Both tracks are audible for a moment; the pickup catches up.
  if (plan.crossfade && options.crossfadeFile) {
    const seconds = options.crossfadeSec ?? crossfadeTimes().MANUAL_SEC
    if (plan.swap) {
      // A change of RECORD, blended — see `startBlend`.
      startBlend(set, get, plan, seconds)
    } else if (plan.needle) {
      set({ armDown: false, handover: true })
      handoverTimer = setTimeout(() => {
        handoverTimer = null
        set({ armDown: true, handover: false })
        if (plan.cue) needleDrop(get().volume)
      }, NEEDLE_RETURN_MS) as unknown as number
    }
    void audio.crossfade(options.crossfadeFile, seconds, options.holdSec ?? 0, options.crossfadeCurve)
    return
  }

  // ⚠️ `undefined`, not `HANDOVER.FADE_IN_SEC`, and the difference is audible:
  // with the animation off the setting promises music that "starts
  // immediately, every time", so the change-over's own half-second rise has to
  // go with the rest of it. The user's OWN fade-in, from Settings, still
  // applies — `audio.load` falls back to it when no override is given.
  if (!plan.needle) {
    land(undefined)
    return
  }

  // The record change: off, a gap, on. `deckPhase` is what makes the picture
  // agree with it — see `DeckPhase`.
  set({ armDown: false, handover: true, deckPhase: plan.swap ? 'leaving' : get().deckPhase })
  if (options.duckFirst) audio.duck(HANDOVER.FADE_OUT_SEC)
  handoverTimer = setTimeout(() => {
    handoverTimer = null
    set({ armDown: true, handover: false, deckPhase: plan.swap ? 'arriving' : get().deckPhase })
    if (plan.cue) needleDrop(get().volume)
    land(HANDOVER.FADE_IN_SEC)
    if (plan.swap) {
      handoverTimer = setTimeout(() => {
        handoverTimer = null
        set({ deckPhase: 'idle' })
      }, HANDOVER.SWAP_IN_MS) as unknown as number
    }
  }, HANDOVER.LIFT_MS) as unknown as number
}

/**
 * What the animation setting says about a change from `from` to `to`.
 *
 * One line, but it is the line every caller has to get right, so it is here
 * rather than repeated at each of them.
 */
function handoverFor(from: Track | null, to: Track): Handover {
  return planHandover({
    mode: settings().ceremonyMode,
    reducedMotion: prefersReducedMotion(),
    change: changeBetween(from, to),
    recordCrossfade: settings().recordCrossfade,
  })
}

/**
 * The start-up sound, with all three of its settings applied in one place.
 *
 * ⚠️ Three callers — the ceremony's landing, the handover between tracks, and a
 * preview — and they must not each remember to check the toggle AND pass the
 * level AND look up which deck is showing. The version of this that was inlined
 * at all three sites is exactly how a fourth caller would ship with the effect
 * stuck at full whatever the slider said — and, now, with a cassette on screen
 * making the noise of a needle.
 */
/**
 * The countdown's tick, on each numeral. Part of the start-up sound, so it
 * obeys the same switch and the same level as the needle drop that follows it —
 * somebody who turned that off did not want the countdown clicking either.
 */
function countTick(downbeat: boolean): void {
  const { needleDrop: on, needleDropLevel } = settings()
  if (!on) return
  playCountTick(usePlayerStore.getState().volume, needleDropLevel, downbeat)
}

function needleDrop(volume: number): void {
  const { needleDrop: on, needleDropLevel, deck, deckEras } = settings()
  if (!on) return
  // ⚠️ The CURSOR is read here rather than passed in, and all four callers are
  // better for it. Under `deck: 'automatic'` the cue has to be the one belonging
  // to the machine currently on screen — `Deck.tsx` resolves the same setting
  // against the same cursor — and every call site is inside a timer that fires
  // after the cursor has already moved. Passing it as an argument would give
  // four chances to pass the OLD one, and a cassette clunk over a spinning
  // record is exactly the kind of wrongness nobody can quite name.
  //
  // The preview is the one caller with no queue position of its own, and it
  // wants this answer too: it is a needle landing on something that is not the
  // deck you can see, so it sounds like the deck you can see.
  const track = currentTrack(usePlayerStore.getState())
  const album = track ? useLibraryStore.getState().albums.find((a) => a.id === track.albumId) : undefined
  playTransportCue(resolveDeck(deck, album ?? track, deckEras), volume, needleDropLevel)
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * The track the user just chose has no file behind it any more. Say so — and
 * STOP.
 *
 * ⚠️ THE STOPPING IS THE POINT (James, 2026-09-09: "it showed the track as
 * playing but the sound was from the previous selection"). Both call sites move
 * the cursor BEFORE they check the file, deliberately, so the message names the
 * track that was asked for rather than the one before it — and then each of
 * them used to set `error` and return, touching nothing else. The previous
 * track's element was never told: the title changed, the bars beside it kept
 * animating, the scrub bar kept moving, and a completely different song went on
 * playing underneath an error message saying it could not be played. That reads
 * as a bug in the MESSAGE rather than as a missing file, which is the one
 * reading that leaves nobody able to fix it.
 *
 * So the whole transport comes down: the change-over and ceremony timers that
 * would otherwise fire into the wreckage, the sound itself, and the OS card,
 * which would otherwise still be offering play/pause for a track that is not on.
 * `audio.stop()` also releases the file, which is right — nothing is cued.
 */
function unreachable(set: Set, track: Track | undefined, message: string): void {
  clearCeremony()
  clearHandover()
  clearBlend()
  audio.stop()
  publishNowPlaying(null)
  set({
    error: message,
    // What lets the error say WHICH folder, and why — see `useMissingFile`.
    // `message` remains the fallback for a track no folder claims.
    missingTrack: track ?? null,
    ceremony: false,
    ceremonyCount: null,
    handover: false,
    armDown: false,
    deckPhase: 'idle',
    // `audio.stop()` silences a preview too, so the button that started one
    // must not be left saying "stop" over nothing.
    previewTrackId: null,
  })
}

/**
 * The Home Screen's shuffles (`lib/shortcuts.ts`).
 *
 * ⚠️ Shuffle SONGS leaves the shuffle button ON — the queue is random and the
 * button should say so. ALBUMS and ARTISTS turn it OFF, because their queue has
 * an order that shuffling would destroy: a whole album, then the next.
 */
function startShuffle(get: Get, kind: ShuffleKind, only?: readonly Album[], onlyTracks?: readonly Track[]): void {
  const { tracks, albums } = useLibraryStore.getState()
  const queue = shuffleQueue(kind, onlyTracks ?? tracks, only ?? albums, newSeed(), sortAlbumTracks)
  if (queue.length === 0) return
  const wantShuffle = kind === 'songs'
  if (get().shuffle !== wantShuffle) get().toggleShuffle()
  get().playTracks(queue, 0)
}

/**
 * "Stable volume" (`lib/loudness.ts`): the level for a track about to go on.
 *
 * Called from `publishNowPlaying`, which runs just BEFORE every load and
 * crossfade — so a level already measured goes to `setNextLevel` and the track
 * starts at it. One not yet measured starts at full level and comes down when
 * the measurement lands, if that track is still the one playing. The next track
 * is measured ahead of time (`prefetchNext`), so that is mostly the first song.
 */
let levelledFor: string | null = null

function levelTrack(track: Track): void {
  if (!settings().stableVolume) {
    audio.setNextLevel(1)
    return
  }
  const cached = cachedGain(track.id)
  audio.setNextLevel(cached ?? 1)
  if (cached === null) levelLater(track)
}

function levelLater(track: Track): void {
  const file = useLibraryStore.getState().fileFor(track)
  if (!file) return
  void measureGain(track.id, file).then((gain) => {
    if (gain === null || !settings().stableVolume) return
    if (currentTrack(usePlayerStore.getState())?.id === track.id) audio.setLevel(gain)
  })
}

/**
 * Keep "Resume listening" up to date (`lib/session.ts`): on every change of
 * track, and every five seconds of playback. Cheap — a few kilobytes of ids.
 */
let savedFor = ''
let savedSec = -10

function rememberWhereWeAre(sec: number): void {
  const { queue, order, cursor } = usePlayerStore.getState()
  const track = queue[order[cursor]]
  if (!track) return
  if (track.id === savedFor && Math.abs(sec - savedSec) < 5) return
  savedFor = track.id
  savedSec = sec
  saveSession(order.map((i) => queue[i]?.id).filter((id): id is string => !!id), cursor, sec)
}

/**
 * A crossfade across a change of RECORD (James, 2026-09-11: "crossfade with
 * crackle by default — in the animation we could see it moving from one device
 * sliding left to the other one sliding in from the right to show they're both
 * playing until it's 100% new track and that's in the middle, we could show the
 * 3,2,1 animation (without the metronome)").
 *
 * While both tracks play: the old record stays on the deck (`deckPhase:
 * 'leaving'`) and `blend` has `DeckSwiper` slide it out as the next slides in;
 * the pickup is lifted; the start-up sound plays as the new record comes on;
 * and a long enough blend counts 3, 2, 1 — silently, where the start's 2, 1
 * goes. When the new record reaches the middle the pickup lands on it.
 */
let blendTimers: number[] = []
let blendSerial = 0

function clearBlend(): void {
  for (const timer of blendTimers) clearTimeout(timer)
  // Its last timer is the one that sets the deck back to 'idle' (`settleDeck`).
  if (blendTimers.length > 0) settleDeck()
  blendTimers = []
  const store = usePlayerStore.getState()
  if (store.blendCount !== null) usePlayerStore.setState({ blendCount: null })
  // ⚠️ `blend` TOO — it is a signal, not a flag. Left standing it makes the
  // next `DeckSwiper` to mount slide a record in over one that is already
  // there; see the field's own note.
  if (store.blend !== null) usePlayerStore.setState({ blend: null })
}

function startBlend(set: Set, get: Get, plan: Handover, seconds: number): void {
  const ms = Math.round(seconds * 1000)
  set({ deckPhase: 'leaving', armDown: false, handover: true, blend: { ms, n: ++blendSerial, at: Date.now() } })
  if (plan.cue) needleDrop(get().volume)
  // The count only where there is time to read it: the long, end-of-track blend.
  if (seconds >= 3) {
    const step = ms / 3
    set({ blendCount: 3 })
    blendTimers.push(window.setTimeout(() => set({ blendCount: 2 }), step))
    blendTimers.push(window.setTimeout(() => set({ blendCount: 1 }), step * 2))
  }
  blendTimers.push(
    window.setTimeout(() => {
      // ⚠️ `blend: null` — the slide is over, so the signal goes with it. See
      // the field's note: a `blend` left standing replays the slide on the next
      // `DeckSwiper` to mount, over a record that is already on the deck.
      set({ blend: null, blendCount: null, deckPhase: 'arriving', armDown: true, handover: false })
      blendTimers.push(window.setTimeout(() => set({ deckPhase: 'idle' }), HANDOVER.SWAP_IN_MS))
    }, ms),
  )
}

export interface SkippedTrack {
  id: string
  title: string
  artist?: string
  reason: string
}

/**
 * Skip a track that cannot be played, and note it for `SkippedBanner`.
 *
 * ⚠️ THE MUSIC NO LONGER STOPS FOR ONE MISSING TRACK (James, 2026-09-11: "The
 * playing stops and breaks the lock play when a track is no longer in library.
 * It should skip to next"). It used to stop the deck and clear the lock screen
 * — with the phone in a pocket, silence and no way to know why.
 *
 * ⚠️ But not for ever: `MAX_SKIPS` misses IN A ROW means something bigger — a
 * folder whose permission lapsed, a library that is gone — and skipping would
 * race through the whole queue saying nothing useful. Then it returns false
 * and the caller stops with the usual error, which knows how to explain a
 * folder and offer its button. A track that plays resets the count.
 */
const MAX_SKIPS = 8
let consecutiveSkips = 0

function skipPast(track: Track, reason: string): boolean {
  const get = usePlayerStore.getState
  const set = usePlayerStore.setState
  if (get().order.length < 2) return false
  consecutiveSkips++
  if (consecutiveSkips > Math.min(MAX_SKIPS, get().order.length - 1)) {
    consecutiveSkips = 0
    return false
  }
  set({
    skipped: [...get().skipped, { id: track.id, title: track.title, artist: track.artist ?? track.albumArtist, reason }],
    error: null,
    missingTrack: null,
  })
  // `naturalEnd`: the missing track never played, so there is nothing to fade.
  advance(set, get, 1, true)
  return true
}

/**
 * The song's copy is being made — see `whenPlayable`. Bumped by every start,
 * so an export that finishes after the user has moved on starts nothing.
 */
let preparing = 0

const UNPLAYABLE = () =>
  getT()('player.error_unplayable_iphone')

/**
 * Make sure a track has a file before anything tries to play it.
 *
 * Returns FALSE when it already has one (the caller carries straight on), and
 * TRUE when it has taken over: the file is being made, and `resume` runs once
 * it exists — unless the user has started something else in the meantime.
 *
 * ⚠️ WHY A TRACK CAN HAVE NO FILE YET. Songs from the iPhone's Music library
 * (`lib/appleMusic.ts`) are copied out of it on first play, because WKWebView
 * cannot open the `ipod-library://` URL iOS gives them. That copy takes a
 * moment. Every other track — a folder's, the example library's — answers
 * `needsPreparing` with false and never waits here.
 *
 * ⚠️ The token matters more than it looks. Tap one album, then another before
 * the first song's copy is ready: without it, the first song would start the
 * moment its copy landed — on top of the one the user actually chose.
 */
function whenPlayable(set: Set, track: Track, resume: () => void): boolean {
  const library = useLibraryStore.getState()
  if (!library.needsPreparing(track)) {
    preparing++
    return false
  }
  const token = ++preparing
  void library.prepare(track).then((file) => {
    if (token !== preparing) return
    if (!file) {
      if (!skipPast(track, getT()('player.skipped_not_on_iphone'))) unreachable(set, track, UNPLAYABLE())
      return
    }
    resume()
  })
  return true
}

/**
 * Start copying the NEXT track while this one plays, so a change-over — and
 * above all a crossfade, which starts a couple of seconds before the end — does
 * not have to wait for it. A no-op for anything that needs no copy.
 */
function prefetchNext(get: Get): void {
  const { queue, order, cursor, repeat } = get()
  // ⚠️ The song PLAYING has its ending measured here too, not only the one
  // coming. Everything else is measured a song ahead, which leaves exactly one
  // song out: the first of a queue is nobody's "next", so without this the
  // crossfade out of the song you actually pressed play on would be the one
  // that never skipped its dead air. Its file is already open — it is playing.
  const playing = currentTrack(get())
  if (playing && cachedOutro(playing.id) === null) {
    const file = useLibraryStore.getState().fileFor(playing)
    if (file) void measureOutro(playing.id, file).then(scheduleEnginePlan)
  }
  if (order.length < 2) return
  let next = cursor + 1
  if (next >= order.length) {
    if (repeat === 'off') return
    next = 0
  }
  const track = queue[order[next]]
  if (!track) return
  const library = useLibraryStore.getState()
  // Measured ahead too, so "Stable volume" has its level before it starts.
  const measure = (file: SourceFile | null) => {
    const work: Promise<unknown>[] = []
    if (file && settings().stableVolume && cachedGain(track.id) === null) work.push(measureGain(track.id, file))
    // How quiet its opening is, for the crossfade into it (`lib/intro.ts`).
    if (file && cachedIntro(track.id) === null) work.push(measureIntro(track.id, file))
    // ...and how much dead air is on its END, for the crossfade OUT of it a
    // song later (`lib/outro.ts`). Measured HERE, a whole song early, rather
    // than when it starts: the answer is wanted a couple of seconds before this
    // song ends, and a measurement begun then would not be back in time.
    if (file && cachedOutro(track.id) === null) work.push(measureOutro(track.id, file))
    // The iPhone's engine runs this change-over itself if the phone locks
    // first, so it is told the numbers once they are in.
    if (work.length > 0) void Promise.all(work).then(scheduleEnginePlan)
  }
  if (library.needsPreparing(track)) void library.prepare(track).then(measure)
  else measure(library.fileFor(track))
}

/**
 * Load a track and either start it or hand over to the ceremony.
 *
 * ⚠️ The ceremony loads the audio but does NOT play it — the countdown is cover
 * for the first byte coming off disk, which is the whole reason it earns its
 * place rather than being decoration.
 */
function startCeremonyOrPlay(set: Set, get: Get, track: Track | undefined) {
  if (!track) return
  if (whenPlayable(set, track, () => startCeremonyOrPlay(set, get, track))) return
  const file = useLibraryStore.getState().fileFor(track)
  if (!file) {
    if (skipPast(track, getT()('player.skipped_file_missing'))) return
    unreachable(set, track, getT()('player.error_unreachable'))
    return
  }

  publishNowPlaying(track)
  prefetchNext(get)
  clearCeremony()
  clearHandover()
  // ⚠️ AND THE BLEND. An explicit play supersedes a change-over that is still
  // running, and this path ends with `showTheDeck()` having mounted a fresh
  // `DeckSwiper` — which would otherwise pick the blend up and slide a record
  // in over the one the ceremony is putting on. Same reason `runHandover`
  // clears both together.
  clearBlend()
  if (get().handover) set({ handover: false })

  const { ceremonyDone, lastCeremonyAlbumId, lastCeremonyArtist, lastCeremonyAt } = get()
  const run = shouldRunCeremony({
    mode: settings().ceremonyMode,
    reducedMotion: prefersReducedMotion(),
    ceremonyDone,
    lastAlbumId: lastCeremonyAlbumId,
    lastArtist: lastCeremonyArtist,
    lastAt: lastCeremonyAt,
    albumId: track.albumId,
    artist: artistKey(track),
    now: Date.now(),
  })

  if (!run) {
    set({ ceremony: false, ceremonyDone: true, ceremonyCount: null, armDown: true, deckPhase: 'idle' })
    void audio.load(file, true)
    return
  }

  cueUp(set, get, track, file, false)
}

/** Load `track` silently and count down to it. */
function cueUp(set: Set, get: Get, track: Track, file: SourceFile, onDeck: boolean) {
  const from = get().ceremonyDone || !settings().longFirstCount ? COUNT_FROM : FIRST_COUNT_FROM
  set({
    ceremony: true,
    armDown: false,
    // ⚠️ The medium comes IN as the countdown runs (James, 2026-09-09: "load the
    // record player with an animation, e.g. the disc fading in from just above
    // the record player into position as the countdown goes"). It is cleared at
    // the landing beat below, not at the end — the record is on the deck before
    // the pickup meets it, which is the order the two things happen in life.
    //
    // ⚠️ Not after a swipe, which has already put the record there: 'arriving'
    // would also keep `DeckSwiper` holding its still picture, and refusing the
    // next swipe, for most of the count.
    deckPhase: onDeck ? 'idle' : 'arriving',
    // Recorded when the ceremony STARTS, not when it finishes. Both are read by
    // the cooldown, and starting is the moment the user actually experienced.
    lastCeremonyAlbumId: track.albumId,
    lastCeremonyArtist: artistKey(track),
    lastCeremonyAt: Date.now(),
  })
  void audio.load(file, false)
  countDown(set, get, from)
}

/** The countdown from `from` to the needle drop and the start of the sound. */
function countDown(set: Set, get: Get, from: number) {
  const lead = (from - COUNT_FROM) * BEATS.one
  set({ ceremonyCount: from, ceremonyLong: from > COUNT_FROM })
  countTick(false)
  const at = (ms: number, fn: () => void) => {
    ceremonyTimers.push(setTimeout(fn, ms) as unknown as number)
  }
  for (let n = from - 1; n >= 1; n--) {
    at((from - n) * BEATS.one, () => {
      set({ ceremonyCount: n })
      countTick(n === 1)
    })
  }
  at(lead + BEATS.land, () => {
    set({ armDown: true, deckPhase: 'idle' })
    needleDrop(get().volume)
  })
  // This is what actually starts the sound.
  at(lead + BEATS.start, () => get().skipCeremony())
}

/**
 * Move by one, honouring repeat.
 *
 * `repeat: 'one'` is checked ONLY on a natural end, not on a button press —
 * pressing next with repeat-one on and getting the same track again is the
 * single most confusing thing a player can do. `advance` is the button path;
 * `onEnded` below handles the natural one.
 */
function advance(set: Set, get: Get, delta: number, naturalEnd = false) {
  const { order, cursor, repeat } = get()
  if (order.length === 0) return
  let nextCursor = cursor + delta

  if (nextCursor >= order.length) {
    if (repeat === 'off') {
      // The end of the queue. Stop rather than wrapping silently — and take the
      // needle off, since nothing is going to follow it.
      if (ceremonyHeld) get().cancelCeremony()
      clearHandover()
      clearBlend()
      audio.pause('end of queue')
      audio.seek(0)
      set({ playing: false, handover: false })
      return
    }
    nextCursor = 0
  } else if (nextCursor < 0) {
    nextCursor = repeat === 'off' ? 0 : order.length - 1
  }

  playAt(set, get, nextCursor, naturalEnd)
}

/**
 * Put the cursor at an absolute position in `order` and play what is there.
 *
 * Split out of `advance` when the queue became clickable. Everything below the
 * cursor move is the same whether the target came from `cursor + 1` or from a
 * row somebody tapped in "Up next" — the file lookup and its error, the Media
 * Session update, the needle change and its fade. What `advance` keeps is the
 * only part that differs: working out WHERE to go, which is the only part that
 * knows about repeat and about running off the end.
 *
 * ⚠️ The cursor moves BEFORE the file is checked, and that is deliberate — it
 * is the behaviour `advance` has always had. A track whose file has gone still
 * becomes the current one, so the error names the track the user chose rather
 * than leaving them on the previous one with a message about a different song.
 */
function playAt(set: Set, get: Get, nextCursor: number, naturalEnd = false, onDeck = false, count = false) {
  const { order } = get()
  // ⚠️ Read BEFORE the cursor moves. What is leaving the deck is what decides
  // whether this is a blend or a record change, and one line further down it is
  // already gone.
  const from = currentTrack(get())
  set({ cursor: nextCursor })
  const track = get().queue[order[nextCursor]]
  // A Music-library song not played before is copied first. The cursor has
  // already moved (see above), so the screen names the song that is coming.
  if (track && whenPlayable(set, track, () => {
    if (get().cursor === nextCursor) playPrepared(set, get, from, track, naturalEnd, onDeck, count)
  })) return
  playPrepared(set, get, from, track, naturalEnd, onDeck, count)
}

/**
 * The rest of `playAt`, once the track has a file.
 *
 * ⚠️ `from` is passed IN, not read here: by the time a copy has been made the
 * cursor has long since moved, and `currentTrack` would answer with the track
 * that is arriving — turning every change-over into a "blend" with itself.
 */
function playPrepared(
  set: Set,
  get: Get,
  from: ReturnType<typeof currentTrack>,
  track: Track | undefined,
  naturalEnd: boolean,
  /** The new record is ALREADY on the deck — a swipe put it there. */
  onDeck = false,
  /** Count down to it first: the swipe came while paused (`shouldCountAfterSwipe`). */
  count = false,
) {
  const file = track ? useLibraryStore.getState().fileFor(track) : null
  if (!file || !track) {
    if (track && skipPast(track, getT()('player.skipped_file_missing'))) return
    unreachable(set, track, getT()('player.error_unreachable_restore'))
    return
  }
  publishNowPlaying(track)
  prefetchNext(get)

  // Held: the song swiped to had no file, so `skipPast` came on to this one —
  // still owed its count, and nothing else would end the one on screen.
  if (count || ceremonyHeld) {
    clearCeremony()
    clearHandover()
    clearBlend()
    if (get().handover) set({ handover: false })
    cueUp(set, get, track, file, onDeck)
    return
  }

  const planned = handoverFor(from, track)
  /**
   * ⚠️ A SWIPE HAS ALREADY CHANGED THE RECORD, so this one must not change it
   * again (James, 2026-09-13: "as soon as the next track is in position it
   * should start spinning ready for the song").
   *
   * `DeckSwiper` carries the record across, holds a still picture of it in the
   * middle, and only then moves the cursor. With `swap` left on, the player
   * answered by running the whole record change over the top of that: 1.5s of
   * `startBlend` sliding a record that was already there, and 620ms of settling
   * after it — for all of which the deck was covered by the held picture, which
   * does not turn. Two and a half seconds of a still record for a song the user
   * had already asked for. `swap: false` leaves the picture alone: the pickup
   * lifts and returns, the stand-in is released the moment the deck shows the
   * new record, and it turns from the first frame.
   */
  const plan = onDeck ? { ...planned, swap: false } : planned
  // ⚠️ `naturalEnd` means the outgoing track has ALREADY finished, so there is
  // nothing left to fade out — ducking silence would only delay the next one,
  // and there is nothing left to crossfade WITH either. A blend that reaches
  // here on a natural end is one the early start below could not run (a track
  // whose length the browser never worked out, or a queue that was changed
  // inside the lead), so it degrades to a plain change rather than pretending.
  runHandover(set, get, naturalEnd ? { ...plan, crossfade: false } : plan, (fadeIn) => {
    void audio.load(file, true, fadeIn)
  }, {
    duckFirst: !naturalEnd,
    crossfadeFile: file,
    crossfadeSec: plan.swap ? crossfadeTimes().RECORD_MANUAL_SEC : crossfadeTimes().MANUAL_SEC,
    // ⚠️ EVERY CHANGE THAT REACHES HERE IS ONE SOMEBODY ASKED FOR — Next, a
    // swipe, a tap in the queue — so the next song is heard AT ONCE rather
    // than after the staggered silence the end-of-song blend uses. The natural
    // crossfade does not come through this function; it runs from
    // `maybeStartEarlyCrossfade`, which keeps the staggered shape.
    //
    // ⚠️ AND `equal-power` WAS THE WRONG WAY TO GET THAT (James, 2026-09-15:
    // "if I have a queue and then skip to the next track it's choppy"). It
    // starts the next song at once, which was the point, but it also holds
    // BOTH at 71% through the middle — and a skipped song is at full mid-verse
    // level, not fading out like one that reached its own end, so the middle
    // of the blend was two records at once. `lead-out` keeps the instant
    // start and takes the outgoing song down FIRST, so it is already quiet by
    // the time the new one is loud — see `lib/fadeCurve.ts`.
    crossfadeCurve: 'lead-out',
  })
}

/**
 * Start the change-over EARLY, so the two tracks really overlap.
 *
 * ⚠️ This is the only thing standing between "a crossfade" and "a fade-out
 * followed by a fade-in". By the time `ended` fires there is nothing left of
 * the outgoing track to fade, so the queue has to move while it is still
 * playing — `lib/audio.ts` reports the seconds remaining on every `timeupdate`
 * and this decides when that is close enough.
 *
 * It only ever runs for a blend (same record, and `planHandover` said so). A
 * record CHANGE is deliberately left to `onEnded`: "fade out, fade in" means
 * the first record finishes before the second starts.
 */
let crossfadeArmed = false
/** Songs being copied out ahead of a crossfade into them — asked for once each. */
const preparingAhead = new Set<string>()
/** The song a "not ready yet" was last written to the log for — once per song. */
let waitingNoted: string | null = null

function maybeStartEarlyCrossfade(remainingSec: number): void {
  const set = usePlayerStore.setState
  const get = usePlayerStore.getState
  const store = get()

  // Rearm as soon as the new track is far enough from its own end. Anything
  // else — a flag cleared on load — misses the case where the crossfade is
  // superseded by the user pressing next inside the lead. The longest lead is
  // a record change's, so that is the distance that rearms.
  // The longest lead the settings could ever allow, so a change made mid-song
  // never finds the flag still set from the last one.
  if (remainingSec > CROSSFADE_LIMITS.record[1] + CROSSFADE_LIMITS.intro[1] + CROSSFADE_LIMITS.outro[1] + 1) {
    crossfadeArmed = false
    return
  }
  if (crossfadeArmed) return
  // Nothing to overlap with: the ceremony owns the deck, a change-over is
  // already running, or two tracks are already crossing.
  if (store.ceremony || store.handover || audio.crossfading()) return
  // `repeat: 'one'` re-cues the same file rather than moving on, which
  // `onEnded` does by restarting the element it already has decoded.
  if (store.repeat === 'one') return

  const { order, cursor, repeat } = store
  const nextCursor = cursor + 1
  if (nextCursor >= order.length && repeat === 'off') return
  const target = nextCursor >= order.length ? 0 : nextCursor

  const from = currentTrack(store)
  const to = store.queue[order[target]]
  if (!from || !to) return
  const plan = handoverFor(from, to)
  if (!plan.crossfade) return
  // ⚠️ The lead IS the crossfade: a record change starts sooner, because it is
  // longer.
  // …and a next song that starts QUIETLY comes in that much earlier, the song
  // ending holding at full through its quiet opening (`lib/intro.ts`).
  const CROSSFADE = crossfadeTimes()
  const hold = Math.min(introHold(to.id), CROSSFADE.INTRO_MAX)
  const blendLead = (plan.swap ? CROSSFADE.RECORD_SEC : CROSSFADE.SEC) + hold
  // …and a song ending on DEAD AIR hands over that much earlier again (James,
  // 2026-09-15: "If there's a few blank seconds at the end of the track start
  // the crossfade earlier" — `lib/outro.ts`).
  //
  // ⚠️ IT MOVES THE START, NOT THE LENGTH, and the two are different things.
  // `hold` lengthens the blend because a quiet opening is still music and the
  // song ending waits through it. Trailing silence is not music: the blend
  // keeps its usual shape and simply happens sooner, so the next song is at
  // full by the time the dead air would have begun and the dead air is never
  // heard. Lengthening the blend instead would fade a song out across seconds
  // of nothing, which sounds like the app losing its place.
  const trail = Math.min(outroLead(from.id), CROSSFADE.OUTRO_MAX)
  const lead = blendLead + trail
  if (remainingSec > lead) return

  const library = useLibraryStore.getState()
  const file = library.fileFor(to)
  if (!file) {
    // ⚠️ NOT READY YET IS NOT "NO CROSSFADE" (James, 2026-09-11: "Crossfade
    // doesn't always work, sometimes it's really abrupt"). A song from the
    // Music library has to be copied out before it can play, and this used to
    // ARM first and then give up — so a copy still running when the lead came
    // round left the change to `onEnded`: a hard cut. Now it gets the copy
    // going (once) and looks again on the next tick; if the song is ready
    // late, the crossfade is shorter rather than missing. A file that is
    // genuinely gone still reaches `onEnded`, which says so properly.
    if (library.needsPreparing(to) && !preparingAhead.has(to.id)) {
      preparingAhead.add(to.id)
      void library.prepare(to).finally(() => preparingAhead.delete(to.id))
    }
    if (waitingNoted !== to.id) {
      waitingNoted = to.id
      noteEvent('handover', { kind: 'waiting', why: 'next song not ready', remaining: +remainingSec.toFixed(1) })
    }
    return
  }
  crossfadeArmed = true
  // Late (the song has only just become ready): cross over the time that is left.
  const blendSec = Math.max(0.6, Math.min(blendLead, remainingSec))
  const holdSec = Math.max(0, Math.min(hold, blendSec - (plan.swap ? CROSSFADE.RECORD_MANUAL_SEC : CROSSFADE.MANUAL_SEC)))
  noteEvent('handover', { kind: 'crossfade', seconds: +blendSec.toFixed(1), hold: +holdSec.toFixed(1), trail: +trail.toFixed(1), late: blendSec < blendLead })

  set({ cursor: target })
  publishNowPlaying(to)
  runHandover(set, get, plan, () => {}, {
    duckFirst: false,
    crossfadeFile: file,
    crossfadeSec: blendSec,
    holdSec,
    crossfadeCurve: CROSSFADE.SHAPE,
  })
}

// ── Wiring ───────────────────────────────────────────────────────────────────
//
// Done once at module load rather than in a component effect. The audio element
// and the Media Session outlive every screen — a Now Playing view unmounting
// when the window narrows to T6 must not take the media keys with it.

/**
 * The tonearm follows playback: down while a record is playing, lifted the
 * moment it stops.
 *
 * ⚠️ The LIFT is delayed and the drop is not, and that asymmetry is the whole
 * trick. Every track change pauses the element for a fraction of a second
 * before the next one starts, so an immediate lift makes the arm flick up and
 * back down between every pair of tracks — a twitch, on the one screen meant to
 * be pleasant to leave open. A quarter of a second is longer than any gap
 * between tracks and far shorter than anyone's pause.
 *
 * Derived from the audio element rather than from the pause BUTTON, so it is
 * right however playback stopped: the media keys, the lock screen, the end of
 * the queue, or a file that failed.
 */
const ARM_LIFT_DELAY_MS = 250
let armLiftTimer: number | null = null

function followPlayback(playing: boolean): void {
  const store = usePlayerStore.getState()
  // While the ceremony is running it owns the arm — it is mid-swing, and
  // playback is deliberately not started until the arm has landed.
  //
  // ⚠️ And the same during a needle handover, where the OUTGOING track is
  // still playing as the arm comes off the record. Without this the very next
  // `timeupdate` would put the arm straight back down and the lift would never
  // be seen — a bug whose only symptom is an animation that does not happen.
  if (store.ceremony || store.handover) return

  if (playing) {
    if (armLiftTimer !== null) {
      clearTimeout(armLiftTimer)
      armLiftTimer = null
    }
    if (!store.armDown) usePlayerStore.setState({ armDown: true })
    return
  }

  if (armLiftTimer !== null) return
  armLiftTimer = setTimeout(() => {
    armLiftTimer = null
    const now = usePlayerStore.getState()
    if (!now.playing && !now.ceremony && !now.handover) usePlayerStore.setState({ armDown: false })
  }, ARM_LIFT_DELAY_MS) as unknown as number
}

audio.subscribe((state) => {
  usePlayerStore.setState({
    playing: state.playing,
    loading: state.loading,
    currentSec: state.currentSec,
    durationSec: state.durationSec,
  })
  followPlayback(state.playing)
  followMusic(state.playing)
  ms.setPlaybackState(state.playing)
  followProgress(state.playing, state.currentSec, state.durationSec)
  followLockLyrics(currentTrack(usePlayerStore.getState()), state.currentSec)
  rememberWhereWeAre(state.currentSec)
  ms.setPosition(state.currentSec, state.durationSec)
})

/**
 * Siri, a call, a timer — something took the audio, and the music has to come
 * back afterwards (James, 2026-09-15: "when doing hey siri the track stops, and
 * doesn't come back").
 *
 * ⚠️ NOTHING HERE TOUCHES AN AUDIO SESSION, and it must stay that way — the
 * notice is observed by `NowPlayingPlugin.swift` and acted on entirely in the
 * page. `lib/audio.ts` holds what "acted on" means: faint while it lasts where
 * that is possible at all, and a rise from silence when it is over.
 *
 * ⚠️ `shouldResume === false` is iOS saying the audio belongs to something else
 * now — asking Siri to play a podcast ends our music on purpose, and starting
 * it again would be two things playing at once. A MISSING option (null) is not
 * that: it is iOS saying nothing, and "either way come back on later" is the
 * answer to nothing.
 */
setInterruptionHandler(({ type, shouldResume }) => {
  if (type === 'began') {
    audio.interruptionBegan()
    return
  }
  if (type !== 'ended') return
  void audio.interruptionEnded(shouldResume)
})

// The other deck stopped while this one plays on: tell WebKit it is still
// playing, now and once more a moment later — see `onOtherDeckStopped`.
audio.setOtherDeckStoppedCallback((why) => {
  for (const delay of [150, 1200]) {
    setTimeout(() => {
      if (!usePlayerStore.getState().playing) return
      const ok = ms.restatePlaying()
      noteEvent('webkit-restate', { why, delay, ok })
    }, delay)
  }
})

// The sound moved to another output: keep playing — see `routeChanged`.
setRouteHandler((reason) => audio.routeChanged(reason))

audio.setCallbacks({
  onEnded() {
    const store = usePlayerStore.getState()
    if (store.repeat === 'one') {
      // Even the same record gets the needle put back at the start — that is
      // literally what repeat-one is.
      //
      // ⚠️ `crossfade: false`, always. The same file cannot overlap itself: one
      // element decodes one file, and `audio.restart` re-cues the decode this
      // one already has rather than loading a second copy of the same track
      // into the other deck to fade between two identical signals.
      const track = currentTrack(store)
      const plan = track
        ? { ...handoverFor(track, track), crossfade: false }
        : { crossfade: false, needle: false, cue: false, swap: false }
      runHandover(
        usePlayerStore.setState,
        usePlayerStore.getState,
        plan,
        (fadeIn) => { void audio.restart(fadeIn) },
        { duckFirst: false },
      )
      return
    }
    // The song ran out with no crossfade started — the change is a cut. Said
    // in the saved log, so an abrupt change on the phone can be traced.
    noteEvent('handover', {
      kind: 'cut at end',
      why: store.ceremony ? 'countdown running' : store.handover ? 'change-over running' : crossfadeArmed ? 'armed, not started' : 'no crossfade started',
    })
    advance(usePlayerStore.setState, usePlayerStore.getState, 1, true)
  },
  onDuration(seconds) {
    // Durations are not in the tags — they are learnt here, the first time a
    // track plays, and written back so the album's total time fills in over
    // time instead of never. See the note on `Track.durationSec`.
    const track = currentTrack(usePlayerStore.getState())
    if (!track || track.durationSec || pendingDurations.has(track.id)) return
    // The queue's own copy of the Track never learns its duration, so ask the
    // library's copy — or a repeat of the same song would write and republish
    // it again on every play.
    if (useLibraryStore.getState().tracks.find((t) => t.id === track.id)?.durationSec) return
    void db.setDuration(track.id, seconds)
    pendingDurations.set(track.id, seconds)
    // Published to the library a moment later rather than now: every new
    // track's first play used to rebuild the whole `tracks` array at the exact
    // moment of the change-over, re-sorting and re-grouping every list on
    // screen while the deck animated. Several learnt close together go out
    // as one update.
    if (durationFlush) clearTimeout(durationFlush)
    durationFlush = setTimeout(flushDurations, DURATION_PUBLISH_DELAY_MS)
  },
  onError(message) {
    const track = currentTrack(usePlayerStore.getState())
    if (track && skipPast(track, message)) return
    usePlayerStore.setState({ error: message, missingTrack: null })
  },
  onApproachingEnd(remainingSec) {
    maybeStartEarlyCrossfade(remainingSec)
  },
})

ms.setHandlers({
  onPlay: () => void audio.play(),
  onPause: () => audio.pause('lock screen'),
  onStop: () => usePlayerStore.getState().clearQueue(),
  onNext: () => usePlayerStore.getState().next(),
  onPrevious: () => usePlayerStore.getState().previous(),
  onSeekTo: (seconds) => usePlayerStore.getState().seekTo(seconds),
  onSeekBy: (offset) => usePlayerStore.getState().seekBy(offset),
})

// A preview that ran its ten seconds puts its own button back to rest. Wired
// here rather than in the component, because the component that started it may
// well have been scrolled away or unmounted by the time it finishes.
audio.setPreviewStoppedCallback(() => {
  if (usePlayerStore.getState().previewTrackId !== null) {
    usePlayerStore.setState({ previewTrackId: null })
  }
})

// Apply the stored volume to the element the first time anything touches it.
audio.setVolume(usePlayerStore.getState().volume)

// A different machine chosen while something plays redraws the lock screen's
// picture — the lock screen should show what Now Playing shows.
useSettingsStore.subscribe((next, prev) => {
  if (next.deck === prev.deck && next.deckEras === prev.deckEras) return
  const track = currentTrack(usePlayerStore.getState())
  if (track) publishNowPlaying(track)
})

// "Lyrics on the lock screen" switched while paused changes the card now, not
// at the next tick of a song that is not moving.
useSettingsStore.subscribe((next, prev) => {
  if (next.lockScreenLyrics === prev.lockScreenLyrics) return
  const state = usePlayerStore.getState()
  followLockLyrics(currentTrack(state), state.currentSec)
})

// The notification switch turned off takes the card away. Turned ON it shows
// nothing: that happens in Settings, with the app on screen, which is exactly
// when no card is shown (`announceTrack`).
useSettingsStore.subscribe((next, prev) => {
  if (prev.trackNotifications && !next.trackNotifications) withdrawTrack()
})

// On the iPhone app the start-up sounds are clips played through <audio>, which
// iOS keeps playing off screen — see `setCueOutput` in `lib/crackle.ts`.
if (isNativeShell()) setCueOutput('clip')

// "Stable volume" switched while something plays takes effect on it at once.
useSettingsStore.subscribe((next, prev) => {
  if (next.stableVolume === prev.stableVolume) return
  const track = currentTrack(usePlayerStore.getState())
  if (!next.stableVolume) {
    audio.setNextLevel(1)
    audio.setLevel(1)
    return
  }
  if (!track) return
  const cached = cachedGain(track.id)
  if (cached !== null) audio.setLevel(cached)
  else levelLater(track)
})

// ── The iPhone's native engine ───────────────────────────────────────────────
//
// ⚠️ ON A LOCKED iPHONE NOTHING ABOVE RUNS (probe 3, 2026-10-07): the page's
// JavaScript stops within a second of the lock, while the native engine
// (`ios/App/App/JukeboxEngine.swift`) plays on. So the engine is kept told what
// comes next — every song after this one, each with the change-over this file
// WOULD run into it (`handoverFor`, `crossfadeTimes`, `HANDOVER`), the numbers
// `maybeStartEarlyCrossfade` would use, and the cue for its machine — and runs
// that plan by itself until the page comes back. With the app open nothing
// here changes how the queue runs: the page still drives, and the engine only
// plays what it is told.
//
// ⚠️ AND ON WAKING THE PAGE IS BEHIND. `adoptEngine` moves the cursor to the
// song the engine reached — no animation, no ceremony, no cue: the record is
// simply on the deck, as it would be if you had watched it change.
//
// All of it is a no-op off the iPhone app (`audio.engineActive()`).

function engineTimes(): ChangeoverTimes {
  const c = crossfadeTimes()
  return {
    SEC: c.SEC,
    MANUAL_SEC: c.MANUAL_SEC,
    RECORD_SEC: c.RECORD_SEC,
    RECORD_MANUAL_SEC: c.RECORD_MANUAL_SEC,
    SHAPE: c.SHAPE,
    LIFT_MS: HANDOVER.LIFT_MS,
    FADE_OUT_SEC: HANDOVER.FADE_OUT_SEC,
    FADE_IN_SEC: HANDOVER.FADE_IN_SEC,
    NEEDLE_RETURN_MS,
  }
}

/**
 * The example library's songs are synthesised when first asked for, and the
 * page keeps only four (`CACHE_MAX` in `lib/exampleLibrary.ts`); so only the
 * next two are made for the engine, or every plan would render the whole demo
 * and throw it away again. A locked phone runs out of demo after those and
 * stops — the example is for looking at. Everything else is a file or a
 * Music-library song the engine opens itself.
 */
const ENGINE_MADE_AHEAD = 3

/** One song as the engine needs it; `from` is the song before it in play order. */
function engineEntry(cursor: number, track: Track, from: Track | null, ahead: number): EngineEntryDraft {
  const library = useLibraryStore.getState()
  const s = settings()
  const plan = handoverFor(from, track)
  const times = engineTimes()
  const album = library.albums.find((a) => a.id === track.albumId)
  const made = !isExampleTrack(track) || ahead < ENGINE_MADE_AHEAD
  return {
    key: `${cursor}:${track.id}`,
    cursor,
    trackId: track.id,
    albumId: track.albumId,
    file: made && !library.needsPreparing(track) ? library.fileFor(track) : null,
    mediaId: isMusicLibraryTrack(library.roots, track) ? songIdOf(track.path) : null,
    title: track.title,
    artist: track.artist ?? track.albumArtist ?? '',
    album: track.album ?? '',
    gain: cachedGain(track.id),
    introSec: cachedIntro(track.id),
    outroSec: cachedOutro(track.id),
    auto: transitionFor(plan, times, 'auto'),
    skip: transitionFor(plan, times, 'skip'),
    cueKey: s.needleDrop ? `cue:${resolveDeck(s.deck, album ?? track, s.deckEras)}` : null,
    // Only near the front of the queue: further on, the plan is re-sent long
    // before the engine gets there.
    lines: s.lockScreenLyrics && lockLyricsAvailable() && ahead <= LINES_AHEAD ? lockLinesFor(track) : null,
  }
}

/** The position before `cursor` in play order — wrapping when the queue repeats — or -1. */
function cursorBefore(state: PlayerState, cursor: number): number {
  const n = state.order.length
  if (state.repeat === 'off') return cursor > 0 ? cursor - 1 : -1
  const before = (cursor - 1 + n) % n
  return before === cursor ? -1 : before
}

function trackAt(state: PlayerState, cursor: number): Track | null {
  return cursor >= 0 ? state.queue[state.order[cursor]] ?? null : null
}

/** The song the cursor is on, described for the engine — what `load` and `crossfade` are about. */
function currentEngineEntry(): EngineEntryDraft | null {
  const state = usePlayerStore.getState()
  const track = currentTrack(state)
  return track ? engineEntry(state.cursor, track, trackAt(state, cursorBefore(state, state.cursor)), 0) : null
}

/** The settings every plan carries — and Siri's manifest (`siriManifest`). */
function enginePlanBase(): Pick<EnginePlanDraft, 'limits' | 'stableVolume' | 'cueLevel' | 'notify'> {
  const s = settings()
  return {
    limits: {
      introMin: INTRO_MIN,
      introHoldMax: INTRO_HOLD_MAX,
      introMax: s.xfIntroMax,
      outroMin: OUTRO_MIN,
      outroLeadMax: OUTRO_LEAD_MAX,
      outroMax: s.xfOutroMax,
    },
    stableVolume: s.stableVolume,
    cueLevel: clipLevel(s.needleDropLevel),
    notify: s.trackNotifications,
  }
}

function enginePlan(): EnginePlanDraft {
  const state = usePlayerStore.getState()
  const base = {
    wrap: state.repeat !== 'off',
    ...enginePlanBase(),
  }
  const track = currentTrack(state)
  if (!track) return { ...base, current: null, upcoming: [], previous: null, repeatOne: null }
  let from = track
  const upcoming: EngineEntryDraft[] = []
  for (const cursor of upcomingCursors(state.order.length, state.cursor, state.repeat, ENGINE_LOOKAHEAD)) {
    const next = trackAt(state, cursor)
    if (!next) continue
    upcoming.push(engineEntry(cursor, next, from, upcoming.length + 1))
    from = next
  }
  const before = cursorBefore(state, state.cursor)
  const back = trackAt(state, before)
  return {
    ...base,
    current: currentEngineEntry(),
    upcoming,
    // Previous's change-over is FROM this song back to that one.
    previous: back ? engineEntry(before, back, track, ENGINE_MADE_AHEAD) : null,
    // `onEnded`'s repeat-one: the same record, the needle back to the start, never a blend.
    repeatOne: state.repeat === 'one' ? transitionFor({ ...handoverFor(track, track), crossfade: false }, engineTimes(), 'auto') : null,
  }
}

/** `handoverFor` for a kind of change rather than a pair of songs. */
function handoverForChange(change: Change): Handover {
  return planHandover({
    mode: settings().ceremonyMode,
    reducedMotion: prefersReducedMotion(),
    change,
    recordCrossfade: settings().recordCrossfade,
  })
}

/**
 * The whole library, written down for Siri on a locked iPhone — see
 * `SiriManifestDraft`. Every field of a song is what `engineEntry` would put in
 * its entry; only its place in a queue is left for the native side to fill.
 *
 * ⚠️ NOT THE EXAMPLE LIBRARY'S SONGS: they are made in the page, which is not
 * running when this is read. A library of nothing else writes no songs, and
 * Siri then opens the app as it always did.
 */
function siriManifest(): SiriManifestDraft {
  const library = useLibraryStore.getState()
  const s = settings()
  const state = usePlayerStore.getState()
  const times = engineTimes()
  const albums = new Map(library.albums.map((a) => [a.id, a]))
  const tracks: SiriTrackDraft[] = []
  for (const track of library.tracks) {
    if (isExampleTrack(track)) continue
    const music = isMusicLibraryTrack(library.roots, track)
    const album = albums.get(track.albumId)
    tracks.push({
      id: track.id,
      albumId: track.albumId,
      path: track.path,
      title: track.title,
      artist: track.artist,
      albumArtist: track.albumArtist,
      album: track.album,
      genre: track.genre,
      trackNo: track.trackNo,
      discNo: track.discNo,
      artistKey: artistKey(track),
      file: music || library.needsPreparing(track) ? null : library.fileFor(track),
      mediaId: music ? songIdOf(track.path) : null,
      gain: cachedGain(track.id),
      introSec: cachedIntro(track.id),
      outroSec: cachedOutro(track.id),
      cueKey: s.needleDrop ? `cue:${resolveDeck(s.deck, album ?? track, s.deckEras)}` : null,
    })
  }
  const pair = (change: Change) => {
    const plan = handoverForChange(change)
    return { auto: transitionFor(plan, times, 'auto'), skip: transitionFor(plan, times, 'skip') }
  }
  const plan = enginePlanBase()
  return {
    tracks,
    albums: library.albums.map((a) => ({ id: a.id, artist: a.artist })),
    transitions: { track: pair('track'), album: pair('album'), artist: pair('artist') },
    repeat: state.repeat,
    repeatOne: state.repeat === 'one' ? transitionFor({ ...handoverForChange('track'), crossfade: false }, times, 'auto') : null,
    limits: plan.limits,
    stableVolume: plan.stableVolume,
    cueLevel: plan.cueLevel,
    notify: plan.notify,
  }
}

/**
 * Write the manifest a little after things settle — a scan adds songs in
 * batches, and the settings move in runs — and at once as the app leaves the
 * screen, which is the last moment the page is sure to be running.
 */
let siriManifestTimer: ReturnType<typeof setTimeout> | null = null

function scheduleSiriManifest(now = false): void {
  if (!audio.engineActive()) return
  if (siriManifestTimer !== null) clearTimeout(siriManifestTimer)
  siriManifestTimer = null
  const write = () => {
    siriManifestTimer = null
    // ⚠️ AN EMPTY LIBRARY IS WRITTEN TOO — as no songs — or Siri would go on
    // queueing the songs of a library that has been taken away. Only a
    // library half-read (loading, scanning) waits.
    const status = useLibraryStore.getState().status
    if (status !== 'ready' && status !== 'empty') return
    audio.setSiriManifest(siriManifest())
  }
  if (now) write()
  else siriManifestTimer = setTimeout(write, SIRI_MANIFEST_SETTLE_MS)
}

const SIRI_MANIFEST_SETTLE_MS = 4000

let enginePlanQueued = false

/** Send the plan once the current change has settled (a microtask — before any lock can land). */
function scheduleEnginePlan(): void {
  if (!audio.engineActive() || enginePlanQueued) return
  enginePlanQueued = true
  queueMicrotask(() => {
    enginePlanQueued = false
    audio.setUpcoming(enginePlan())
    lookAheadForEngine()
  })
}

/**
 * What the engine will need with the page away, made while the page is here:
 * the lock-screen lines of the next few songs, and the example library's
 * songs past the first few (`ENGINE_MADE_AHEAD`). Each sends a fresh plan
 * once there is something new in it.
 */
function lookAheadForEngine(): void {
  const state = usePlayerStore.getState()
  const track = currentTrack(state)
  if (!track) return
  const ahead = upcomingCursors(state.order.length, state.cursor, state.repeat, EXAMPLE_LOCKED_AHEAD)
    .map((cursor) => trackAt(state, cursor))
    .filter((t): t is Track => t !== null)
  if (settings().lockScreenLyrics && lockLyricsAvailable()) {
    findLockLines([track, ...ahead.slice(0, LINES_AHEAD)], scheduleEnginePlan)
  }
  stashExampleAhead(ahead.filter((t) => isExampleTrack(t) && !audio.engineHasStashed(t.id)))
}

/**
 * The example library on a locked phone (backlog, 2026-10-13: "only 2 songs
 * ahead while locked"). Its songs are made in the page, which a locked phone
 * does not run, so the engine stopped once the few made for the plan ran out.
 * Now the next dozen are made and written out one at a time while the page is
 * here — a few milliseconds of synth and a ~1–2 MB file each, in the app's
 * Caches — and the plan names them by track (`byTrack` in `audioEngine.ts`).
 */
const EXAMPLE_LOCKED_AHEAD = 12
let stashingExamples = false

function stashExampleAhead(tracks: Track[]): void {
  if (stashingExamples || tracks.length === 0) return
  stashingExamples = true
  void (async () => {
    let any = false
    for (const track of tracks) {
      // A breath between songs, so the synth never holds up a frame.
      await new Promise((resolve) => setTimeout(resolve, 30))
      const file = useLibraryStore.getState().fileFor(track)
      if (file && (await audio.engineStashAhead(track.id, file).catch(() => false))) any = true
    }
    stashingExamples = false
    if (any) scheduleEnginePlan()
  })()
}

/**
 * The engine went on without the page — songs changed, songs skipped, the
 * queue ended or the sleep timer stopped it — and the page has just woken up.
 */
function adoptEngine(snapshot: EngineSnapshot, songChanged: boolean): void {
  const get = usePlayerStore.getState
  const set = usePlayerStore.setState
  if (snapshot.skipped?.length) {
    set({
      skipped: [
        ...get().skipped,
        ...snapshot.skipped.map((k) => ({ id: k.trackId, title: k.title, artist: k.artist, reason: k.reason })),
      ],
    })
  }
  // Siri started a queue of its own while the page was away (a locked iPhone,
  // `SiriIntents.swift`): that queue becomes the page's.
  const native = snapshot.nativeQueue
  if (native && native.serial !== adoptedNativeSerial) {
    adoptNativeQueue(snapshot, native)
    return
  }
  if (!songChanged) return
  const state = get()
  // The position it was sent with — unless the queue has changed under it, in
  // which case the same song wherever it now is.
  let cursor = typeof snapshot.cursor === 'number' ? snapshot.cursor : -1
  if (trackAt(state, cursor)?.id !== snapshot.trackId) {
    cursor = state.order.findIndex((i) => state.queue[i]?.id === snapshot.trackId)
  }
  noteEvent('engine-adopt', { from: state.cursor, to: cursor, playing: snapshot.playing })
  if (cursor < 0) return
  clearCeremony()
  clearHandover()
  clearBlend()
  crossfadeArmed = false
  set({
    cursor,
    ceremony: false,
    ceremonyDone: true,
    ceremonyCount: null,
    handover: false,
    deckPhase: 'idle',
    armDown: snapshot.playing,
    error: null,
    missingTrack: null,
  })
  const track = currentTrack(get())
  if (track) {
    publishNowPlaying(track)
    prefetchNext(get)
  }
}

/** The last Siri queue taken over — the engine keeps offering it until the page's plan catches up. */
let adoptedNativeSerial = -1

/**
 * "Hey Siri, shuffle songs in Jukebox" on a locked phone: the engine is playing
 * a queue the page never built. Take it as the page's own — in play order,
 * shuffle as Siri left it — with the song the engine is on as the current one,
 * and nothing animated: the record is simply on the deck.
 *
 * ⚠️ THE LIBRARY MAY NOT BE THERE YET. Siri can start the music on a phone
 * where the app had not run at all, and then the page boots now, under it —
 * so this waits for the library before it can find the songs by id.
 */
function adoptNativeQueue(snapshot: EngineSnapshot, native: NonNullable<EngineSnapshot['nativeQueue']>): void {
  const take = () => {
    if (native.serial === adoptedNativeSerial) return
    adoptedNativeSerial = native.serial
    const byId = new Map(useLibraryStore.getState().tracks.map((t) => [t.id, t]))
    const queue = native.ids.map((id) => byId.get(id)).filter((t): t is Track => !!t)
    const cursor = queue.findIndex((t) => t.id === snapshot.trackId)
    noteEvent('engine-adopt-siri', { songs: queue.length, cursor, playing: snapshot.playing })
    if (cursor < 0) return
    clearCeremony()
    clearHandover()
    clearBlend()
    crossfadeArmed = false
    const repeat = usePlayerStore.getState().repeat
    persistModes(native.shuffle, repeat)
    usePlayerStore.setState({
      queue,
      order: queue.map((_, i) => i),
      cursor,
      shuffle: native.shuffle,
      ceremony: false,
      ceremonyDone: true,
      ceremonyCount: null,
      handover: false,
      deckPhase: 'idle',
      armDown: snapshot.playing,
      error: null,
      missingTrack: null,
    })
    publishNowPlaying(queue[cursor])
    prefetchNext(usePlayerStore.getState)
  }
  // A rescan at launch is 'scanning' with the songs already there.
  const usable = (library: { status: string; tracks: readonly Track[] }) =>
    library.status === 'ready' || (library.status === 'scanning' && library.tracks.length > 0)
  if (usable(useLibraryStore.getState())) {
    take()
    return
  }
  const stop = useLibraryStore.subscribe((library) => {
    if (library.status === 'loading' || (library.status === 'scanning' && !usable(library))) return
    stop()
    if (usable(library)) take()
  })
}

if (audio.engineActive()) {
  audio.setEngineHandlers({ describeCurrent: currentEngineEntry, adopt: adoptEngine })
  usePlayerStore.subscribe((next, prev) => {
    if (next.queue !== prev.queue || next.order !== prev.order || next.cursor !== prev.cursor || next.repeat !== prev.repeat) {
      scheduleEnginePlan()
    }
  })
  // Any setting: the crossfade lengths, the animation ladder, the cue and its
  // level, Stable volume, the machine — all of them shape the plan, and none
  // of them change often.
  useSettingsStore.subscribe(() => {
    scheduleEnginePlan()
    scheduleSiriManifest()
  })
  // Siri on a locked phone (`siriManifest`): the songs, the change-overs and
  // the repeat mode it starts a queue with, and where "play music" resumes.
  useLibraryStore.subscribe((next, prev) => {
    if (next.tracks !== prev.tracks || next.albums !== prev.albums || next.roots !== prev.roots || next.status !== prev.status) {
      scheduleSiriManifest()
    }
  })
  usePlayerStore.subscribe((next, prev) => {
    if (next.repeat !== prev.repeat) scheduleSiriManifest()
  })
  onSessionSaved((saved) => audio.setSiriResume(saved))
  // Leaving the screen is the last moment the page is sure to run — and the
  // songs measured since (Stable volume, quiet openings) go in with it.
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) scheduleSiriManifest(true)
    })
  }
  // The song on now's sheet lands after it has started: its lines go to the
  // engine at once, so a lock straight after still has them.
  useLyricsStore.subscribe((next, prev) => {
    if (next.status === 'ready' && (prev.status !== 'ready' || prev.trackId !== next.trackId) && settings().lockScreenLyrics) {
      scheduleEnginePlan()
    }
  })
}

// Trying the example library (`libraryStore.tryExample`) — and coming back.
//
// ⚠️ THE QUEUE IS STOPPED BOTH WAYS, and the way back to what was playing is
// "Resume listening", not a queue carried across. Going in: the queue holds the
// REAL library's tracks, whose files the trial has just set aside, so the next
// song would fail as missing — and music of your own carrying on under a page
// of made-up records is not what "try the example" means. Where you were is
// saved first, to the second, because the five-second save may be up to five
// seconds behind and nothing is saved again until the trial ends (`holdSession`).
// Coming back: the example's songs have no place in the real library, so they
// stop, and the card above the records offers the song you left, at the second
// you left it (`lib/resume.ts` shows it again).
//
// ⚠️ HELD BETWEEN THE SAVE AND THE STOP, here, and not a moment later. Stopping
// the element reports the position as 0 — synchronously, through
// `audio.subscribe` — while the queue still holds the song, and the five-second
// save took that as a new position: the card came back offering the right song
// from its first second (seen in Chromium, 2026-09-29). The store holds it too,
// once the swap is done; holding it twice is harmless, and this one is the one
// that is in time.
useLibraryStore.subscribe((now, before) => {
  if (now.trying === before.trying) return
  const player = usePlayerStore.getState()
  if (now.trying) {
    const { queue, order, cursor, currentSec } = player
    saveSession(order.map((i) => queue[i]?.id).filter((id): id is string => !!id), cursor, currentSec)
    holdSession(true)
  }
  player.stopPreview()
  player.clearQueue()
  // An error about a song of the other library is about nothing on screen.
  player.dismissError()
  player.dismissSkipped()
})

// Removing a folder, or the whole library: its songs leave the queue too.
//
// ⚠️ James, 2026-12-10: "I removed the library to start clean but the current
// song still plays". Removing changed the library and nothing else, so the
// song on now played on and the ones lined up after it were still there.
// Keyed on a folder (a root) GOING, never on the tracks changing: a rescan
// rewrites the tracks while the folder stays, and must not touch the queue.
// Trying the example, and coming back from it, is the subscriber above.
//
// The song on now went with its folder: if it was playing and a song that
// stayed comes after it, that one plays (as when the song on now is taken out
// of Up next); otherwise the player stops and the queue is emptied, so play
// can never start a song that is no longer in Jukebox.
useLibraryStore.subscribe((now, before) => {
  if (now.trying !== before.trying || now.roots === before.roots) return
  const left = new Set(now.roots.map((r) => r.id))
  if (before.roots.every((r) => left.has(r.id))) return

  const player = usePlayerStore.getState()
  const kept = new Set(now.tracks.map((t) => t.id))
  if (player.previewTrackId && !kept.has(player.previewTrackId)) player.stopPreview()
  const cut = queueWithout(player.queue, player.order, player.cursor, kept)
  if (!cut) return

  const following = cut.cursor < cut.order.length ? cut.cursor : player.repeat === 'off' ? -1 : 0
  if (cut.order.length === 0 || (cut.currentGone && (!player.playing || following < 0))) {
    player.clearQueue()
    player.dismissError()
    player.dismissSkipped()
    return
  }
  if (!cut.currentGone) {
    usePlayerStore.setState({ order: cut.order, cursor: cut.cursor })
    return
  }
  // ⚠️ The cursor is cleared before `playAt`, which reads what is leaving the
  // deck from it: left on the next song, that song would "blend" with itself.
  usePlayerStore.setState({ order: cut.order, cursor: -1 })
  playAt(usePlayerStore.setState, usePlayerStore.getState, following)
})
