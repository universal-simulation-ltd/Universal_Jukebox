import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAlbumArt } from '../lib/madeSleeves'
import { fallbackHue } from '../lib/art'
import { eraOrder, resolveDeck } from '../lib/decks'
import { navigate } from '../lib/route'
import { usePrefersReducedMotion } from '../lib/usePrefersReducedMotion'
import { currentTrack, usePlayerStore } from '../stores/playerStore'
import { skipNext, skipPrevious } from '../lib/deckSkip'
import { turnsOver } from '../lib/sides'
import { useSettingsStore, type DeckSetting, type DeckStyle } from '../stores/settingsStore'
import type { Album } from '../lib/types'
import { SHAPES, type DeckFaceProps, type NotesAnchor } from './decks/face'
import CassetteDeck from './decks/CassetteDeck'
import CdDeck from './decks/CdDeck'
import ReelToReelDeck from './decks/ReelToReelDeck'
import JukeboxDeck from './decks/JukeboxDeck'
import VinylDeck from './decks/VinylDeck'
import PocketDeck from './decks/PocketDeck'
import HeadphonesDeck from './decks/HeadphonesDeck'
import Tip from './Tip'
import { markTipSeen } from '../lib/tips'
import { DeckSlideContext, slideInner, slideOuter } from './decks/slide'
import { DeckOutlineContext } from './decks/outline'
import { rewindDeck } from '../lib/scratch'
import { usePlugged } from '../lib/plug'
import { grooveRings } from '../lib/grooves'
import { haptic } from '../lib/haptics'
import { shownName } from '../lib/format'
import { useT } from '../i18n'

// The deck: whatever is turning on Now Playing, with the album's cover on it,
// the pickup engaging when you put something on, and the pickup — or the reels
// — following the track as it plays.
//
// ⚠️ THIS FILE IS THE FRAME, NOT THE PICTURE. It subscribes to the player once,
// derives the handful of numbers every deck needs, and hands them to whichever
// face the user chose in Settings (`settings.deck`). The faces live in `decks/`
// and each is a pure function of those numbers — `decks/face.ts` says why they
// are not allowed to read the stores for themselves.
//
// ⚠️ THIS COMPONENT OWNS NO TIMING. The ceremony's beats (§22.9) live in
// `playerStore`, and this reads `armDown` / `ceremonyCount` off it.
//
// That split is not tidiness. The timeline WAS here, and because the ceremonial
// deck is only mounted on Now Playing, pressing Play from an album set the
// ceremony going with nothing to finish it — and since the ceremony loads the
// audio without playing it, the result was silence that never resolved. A view
// cannot be responsible for something that has to happen whether or not the
// view exists.
//
// The beats, for reference (they are asserted in the store):
//   0.00s  the medium spins up, the pickup parked, 3 · 2 · 1 counts BESIDE it
//   0.78s  "2" — the pickup starts to move
//   1.56s  "1" — it is most of the way there
//   1.83s  it engages: the thunk, then the noise fading under the music
//   2.34s  numerals clear, playback starts, the medium keeps turning
//
// ⚠️ ONE TIMELINE, THREE SKINS. A CD player really is quicker off the mark than
// a turntable, and a cassette slower, so giving each deck its own beats is the
// obvious next move. Don't: the store's asserted beats and `ceremony.test.ts`
// cover ONE timeline, and three would put two thirds of the ceremony beyond
// them for a difference nobody has asked for.
//
// ⚠️ And it FREEZES on pause rather than resetting — the platter, whose
// `animation-play-state` is paused and never removed, and the pickup, whose
// position comes from `currentSec` and so stays exactly where the music
// stopped. Pressing pause on a record player does not spin the label back to
// the top or throw the needle back to track one.

/**
 * Every deck there is.
 *
 * ⚠️ Keyed by `DeckStyle`, so adding a fourth medium to the union in
 * `settingsStore` fails to compile until there is a face for it — and, over in
 * `decks/face.ts`, a frame for it to sit in. The alternative is a stored
 * setting that renders nothing, which looks exactly like a broken player.
 */
const FACES: Record<DeckStyle, React.ComponentType<DeckFaceProps>> = {
  vinyl: VinylDeck,
  cd: CdDeck,
  cassette: CassetteDeck,
  reel: ReelToReelDeck,
  jukebox: JukeboxDeck,
  pocket: PocketDeck,
  headphones: HeadphonesDeck,
}

interface DeckProps {
  album: Album | undefined
  /** Big on Now Playing, small in the mini player. */
  size: number
  /** Only the Now Playing deck runs the ceremony. */
  ceremonial?: boolean
  /**
   * Over the record and under its pickup — the lyrics around the record. The
   * record player draws it beneath its tonearm; the other machines, on top.
   */
  underArm?: ReactNode
  /**
   * A tap on the machine, instead of opening its album — the phone app opens
   * the queue (James, 2026-10-12). `openTip` is the tip's second line to match.
   */
  onOpen?: () => void
  openTip?: string
  /**
   * The phone's Now Playing (James, 2026-12-12: "single tap the album + disc to
   * pause / resume and tap and hold to go to the up next list"): a tap plays or
   * pauses, and `onHold` is what a held finger opens. The double-tap scratch stays.
   */
  tapPlays?: boolean
  onHold?: () => void
  /**
   * This machine is the one that travels into the album's header and back
   * (`lib/morph.ts`). Now Playing's deck only: two on a page would spoil it.
   */
  morph?: boolean
}

/** Two taps closer than this are a double tap (the scratch). */
const DOUBLE_TAP_MS = 260
/** A finger held this long on the machine is a hold (`onHold`). */
const HOLD_MS = 500
/** A finger that moves further than this is a swipe between records, not a hold. */
const HOLD_SLOP_PX = 10

export default function Deck({ album, size, ceremonial = false, underArm, onOpen, openTip, tapPlays = false, onHold, morph = false }: DeckProps) {
  const t = useT()
  const playing = usePlayerStore((s) => s.playing)
  const ceremony = usePlayerStore((s) => s.ceremony)
  const armDownState = usePlayerStore((s) => s.armDown)
  const phase = usePlayerStore((s) => s.deckPhase)
  const toggle = usePlayerStore((s) => s.toggle)
  const seekTo = usePlayerStore((s) => s.seekTo)
  const currentSec = usePlayerStore((s) => s.currentSec)
  const durationSec = usePlayerStore((s) => s.durationSec)
  // The length of the song whose record is ON the deck — kept while one is on
  // its way off, since the player moves to the next song (and its length) as
  // the change-over starts, and the departing record's grooves must not change.
  const [heldSec, setHeldSec] = useState(0)
  useEffect(() => {
    if (phase !== 'leaving' && Number.isFinite(durationSec) && durationSec > 0) setHeldSec(durationSec)
  }, [phase, durationSec])
  const setting = useSettingsStore((s) => s.deck)
  // ⚠️ The machine comes from the ALBUM ON THE DECK — under `automatic`, its
  // year decides (`resolveDeck`). The start-up sound in `playerStore`, the
  // Settings demonstration, the row of records waiting and the peeking
  // neighbours all ask the same function about the same album, so they agree
  // without telling each other anything.
  const eras = useSettingsStore((s) => s.deckEras)
  const style = resolveDeck(setting, album, eras)
  const reduced = usePrefersReducedMotion()
  // A swipe in progress on Now Playing (`DeckSwiper`). The face moves only its
  // album when the next one is going on the same machine (`discOnly`, and
  // always on vinyl); a change of machine is moved whole, below.
  const swipe = useContext(DeckSlideContext)
  const slide = ceremonial ? swipe : null
  const mediumOnly = style === 'vinyl' || !!slide?.discOnly

  // The `??`s are not dead code: a settings blob edited by hand, or written by
  // a future version and then opened in this one, can carry a style this build
  // has never heard of. Falling back to the record beats rendering nothing.
  const Face = FACES[style] ?? FACES.vinyl
  const { frame, notes } = SHAPES[style] ?? SHAPES.vinyl
  // For what is drawn round the machine — the lyrics follow its outline.
  const outline = useMemo(
    () => ({ width: size, height: Math.round(size * frame.ratio), radius: frame.radius }),
    [size, frame.ratio, frame.radius],
  )

  const active = ceremonial && ceremony
  // Side A → side B of the same album, in order: the record is turned over
  // (`lib/sides.ts`). Counted, so each turn restarts the animation.
  const track = usePlayerStore(currentTrack)
  const lastTrack = useRef(track)
  const [turn, setTurn] = useState(0)
  // Not on shuffle: two songs that happen to fall in order are not an album
  // being played through.
  const shuffled = usePlayerStore((s) => s.shuffle)
  useEffect(() => {
    const was = lastTrack.current
    lastTrack.current = track
    if (ceremonial && !reduced && !shuffled && was?.id !== track?.id && turnsOver(was, track, album)) setTurn((n) => n + 1)
  }, [ceremonial, reduced, shuffled, track, album])
  // The needle touching the record, felt as well as seen — the ceremony's
  // landing and every change of record after it. Only on the stage deck, and
  // only on the way DOWN: lifting the arm is not an event under the thumb.
  const wasDown = useRef(armDownState)
  useEffect(() => {
    if (ceremonial && armDownState && !wasDown.current && !reduced) haptic('tap')
    wasDown.current = armDownState
  }, [ceremonial, armDownState, reduced])
  // ⚠️ An arrival already under way when this deck appeared is not played
  // again. A change-over's is over in 620ms, so one still 'arriving' as Now
  // Playing opens is nearly done — or stranded (`settleDeck` in the store) —
  // and replaying it made every visit look like the record going on again
  // (James, 2026-09-11, iPad). The ceremony's is exempt: a play from a shelf
  // starts it and opens this screen in the same moment. Written during render,
  // as `useLeavingAlbum` does — idempotent.
  const staleArrival = useRef(phase === 'arriving' && !active)
  if (phase !== 'arriving') staleArrival.current = false
  // A non-ceremonial deck (the mini player) always shows the pickup engaged
  // while something is playing — it is a picture of the state, not of the
  // ceremony.
  // ⚠️ And OFF while a swipe carries the record away (`DeckSlide.lifted`), so
  // it is cued onto the new record once, when it lands.
  const engaged = ceremonial ? armDownState && !slide?.lifted : playing

  /**
   * How far through the track we are, 0 → 1, and so how far the pickup has
   * travelled — or, on the cassette and the reel-to-reel, how full the reels
   * are.
   *
   * ⚠️ Guarded on a KNOWN duration. A track whose length the browser has not
   * worked out yet reports NaN or Infinity; dividing by either gives a rotation
   * of `NaNdeg`, which CSS drops on the floor — the arm would simply stop
   * following the music, with nothing anywhere raising an error. The other two
   * faces put the same number into SVG geometry, where it is worse still: a
   * NaN coordinate takes the whole path off the screen.
   */
  const progress =
    Number.isFinite(durationSec) && durationSec > 0
      ? Math.max(0, Math.min(1, currentSec / durationSec))
      : 0

  const known = Number.isFinite(durationSec) && durationSec > 0
  const seek = (fraction: number) => {
    if (known) seekTo(Math.max(0, Math.min(1, fraction)) * durationSec)
  }

  const url = useAlbumArt(album)
  const hue = album ? fallbackHue(album.id) : 24
  // ⚠️ Spins during the ceremony TOO. Beat 0.00s of §22.9 is "the platter spins
  // up, the arm is still parked" — a still platter with an arm swinging onto it
  // is a record player that is not running, which is the one thing the whole
  // animation is meant to show. This read `playing && !active`, which was
  // exactly backwards for the two seconds anybody is actually watching.
  // Not while a stand-in covers the deck (`DeckSlide.holding`): the new record
  // waits at 0° under it, and starts turning from there when it goes.
  // ⚠️ Only where something TURNS and has to match the stand-in.
  const turns = style !== 'headphones' && style !== 'pocket' && style !== 'cassette'
  const plugged = usePlugged()
  const spinning = (playing || active) && !(slide?.holding && turns)

  /**
   * The album art fading in as a record arrives, and out as one leaves.
   *
   * ⚠️ The record itself no longer moves — see `labelFade` in `decks/face.ts`
   * for why. During the countdown the art takes the whole count (the needle
   * lands at 1050ms) to come up; after a change of record it is quicker, since
   * the music is already on its way.
   *
   * ⚠️ Ceremonial deck only. The mini player's deck is a 40px picture of the
   * state, not a stage.
   */
  const labelFade =
    !ceremonial || reduced || phase === 'idle' || staleArrival.current
      ? undefined
      : phase === 'arriving'
        ? `jb-label-in ${active ? 1000 : 450}ms ease-out both`
        : 'jb-label-out 420ms ease-in both'


  // The long press no longer chooses the machine (James, 2026-12-07: the
  // Player button under the song does); on the phone it opens Up Next (`onHold`).
  const openAlbum = () => {
    if (ceremonial) markTipSeen('record')
    if (onOpen) onOpen()
    else if (album) navigate({ view: 'album', albumId: album.id })
  }

  // A DOUBLE tap on Now Playing's machine scratches it and takes the song back
  // three seconds (`lib/scratch.ts`). ⚠️ So the single tap waits DOUBLE_TAP_MS
  // to be sure it is one — only here. With motion reduced it still rewinds,
  // with the sound, without the wobble.
  const deckEl = useRef<HTMLDivElement>(null)
  const firstTap = useRef<number | null>(null)
  useEffect(() => () => {
    if (firstTap.current !== null) window.clearTimeout(firstTap.current)
  }, [])
  // What one tap does: play or pause on the phone, otherwise the album (or queue).
  const single = () => {
    if (!tapPlays) return openAlbum()
    markTipSeen('record')
    toggle()
  }

  // The hold (`onHold`): a finger kept still for HOLD_MS. Moving it is a swipe
  // between records (`DeckSwiper`), so that lets it go; the click that follows a
  // hold is swallowed so it doesn't pause the song as well.
  const holdTimer = useRef<number | null>(null)
  const holdFrom = useRef<{ x: number; y: number } | null>(null)
  const held = useRef(false)
  const letGo = () => {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current)
    holdTimer.current = null
    holdFrom.current = null
  }
  useEffect(() => () => {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current)
  }, [])
  const holdHandlers = onHold
    ? {
        onPointerDown: (e: React.PointerEvent) => {
          if (e.button !== 0) return
          letGo()
          held.current = false
          holdFrom.current = { x: e.clientX, y: e.clientY }
          holdTimer.current = window.setTimeout(() => {
            holdTimer.current = null
            holdFrom.current = null
            held.current = true
            if (firstTap.current !== null) {
              window.clearTimeout(firstTap.current)
              firstTap.current = null
            }
            haptic('tap')
            if (ceremonial) markTipSeen('record')
            onHold()
          }, HOLD_MS)
        },
        onPointerMove: (e: React.PointerEvent) => {
          const from = holdFrom.current
          if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > HOLD_SLOP_PX) letGo()
        },
        onPointerUp: letGo,
        onPointerCancel: letGo,
        onPointerLeave: letGo,
      }
    : null

  const tapDeck = () => {
    if (held.current) {
      held.current = false
      return
    }
    if (!ceremonial) return single()
    if (firstTap.current !== null) {
      window.clearTimeout(firstTap.current)
      firstTap.current = null
      haptic('tap')
      rewindDeck(deckEl.current, style, usePlayerStore.getState(), useSettingsStore.getState().needleDropLevel, !reduced)
      return
    }
    firstTap.current = window.setTimeout(() => {
      firstTap.current = null
      single()
    }, DOUBLE_TAP_MS)
  }

  return (
    <div className="group flex flex-col items-center">
      <div
        role="button"
        tabIndex={0}
        aria-label={
          tapPlays
            ? t(playing ? 'common.pause' : 'common.play')
            : album ? t('decks.open_album_named', { album: shownName(album.title) }) : t('decks.open_album')
        }
        ref={deckEl}
        data-morph={morph ? 'sleeve' : undefined}
        onClick={tapDeck}
        {...holdHandlers}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            single()
          }
        }}
        className="relative cursor-pointer transition-transform duration-200 hover:-translate-y-[3px] focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-[#E05504]"
        // ⚠️ The HEIGHT comes from the face, not from `size`. A cassette is
        // landscape, and a square frame around one puts the focus ring and the
        // hover target a long way from the thing being aimed at. `size` stays
        // the WIDTH for all three, so `clampDeck()` in NowPlaying still owns how
        // big the stage is.
        style={{
          width: size,
          height: Math.round(size * frame.ratio),
          borderRadius: frame.radius,
          // A double tap is the egg, never a zoom.
          touchAction: 'manipulation',
          // No iOS "save image" callout or text selection under a held finger.
          ...(ceremonial ? { WebkitTouchCallout: 'none', userSelect: 'none', WebkitUserSelect: 'none' } : null),
          ...(slide && !mediumOnly ? slideOuter(slide) : null),
        }}
      >
        <div className="absolute inset-0" style={slide && !mediumOnly ? slideInner(slide) : undefined}>
        <DeckOutlineContext.Provider value={outline}>
        <Face
          progress={progress}
          engaged={engaged}
          spinning={spinning}
          plugged={plugged}
          reduced={reduced}
          url={url}
          hue={hue}
          labelFade={labelFade}
          slide={slide && mediumOnly ? slide : undefined}
          grooves={ceremonial ? grooveRings(phase === 'leaving' ? heldSec : durationSec || heldSec) : undefined}
          underArm={style === 'vinyl' ? underArm : undefined}
          turn={turn}
          sleeveIn={ceremonial && !playing && !active}
          controls={ceremonial ? { playing, toggle, next: skipNext, previous: skipPrevious, durationSec: known ? durationSec : 0, seek } : undefined}
        />
        {/* Round the machine, so they stay with it and fade as the album goes. */}
        {style !== 'vinyl' && underArm}
        </DeckOutlineContext.Provider>
        </div>

        {/* Drifting notes — pure decoration, and only while something is
            playing. Each face says where its own pickup is, so they leave from
            the headshell, the lens or the tape head rather than from wherever
            the record player happened to put them. */}
        {spinning && !reduced && <Notes at={notes} />}

        {/* First run: "Tap here" on the record — tapping it opens the album
            (the queue, in the phone app). */}
        {ceremonial && <Tip id="record" detail={openTip ?? t('app.tip_record')} />}
      </div>

      {/* The affordance, kept quiet: the deck is also the thing you are meant to
          just watch. */}
      <p className="mt-3 text-[11px] text-slate-500 opacity-0 transition-opacity group-hover:opacity-100 dark:text-slate-400">
        {t('decks.open_album')}
      </p>

      {/* ⚠️ There is deliberately NO countdown rendered here. The numerals are
          `CeremonyCount`, which NowPlaying renders into the INFO COLUMN beside
          the deck — never over it. The first design pass put a full-screen
          overlay in front of the deck, which hid the arm coming across, i.e.
          the only reason to run the animation at all. This is the obvious place
          to put it back; don't. */}
    </div>
  )
}

/**
 * The numerals, rendered by the INFO COLUMN so they take the space the track
 * title occupies the rest of the time — nothing moves that wasn't going to.
 */
export function CeremonyCount() {
  // The start's 2, 1 — or a record crossfade's silent 3, 2, 1.
  const count = usePlayerStore((s) => s.ceremonyCount ?? s.blendCount)
  const reduced = usePrefersReducedMotion()
  // ⚠️ THE NUMBER ON ITS WAY OUT, drawn in the same place as the one coming in
  // (James, 2026-09-10: "When 2,1 starts show a 3 already fading out and then
  // on 1 the 2 fades out and as it starts the 1 fades out"). So the count opens
  // on a 3 that is already leaving — it reads as a countdown in progress rather
  // than as a number that appeared — and the 1 fades itself out as the music
  // begins. The previous value is kept in a ref and read during render: stable
  // under a double render, since the effect is what moves it on.
  const previous = useRef<number | null>(null)
  const outgoing = count === null ? null : (previous.current ?? count + 1)
  useEffect(() => {
    previous.current = count
  }, [count])
  if (count === null) return null
  return (
    <p
      className="inline-grid text-6xl font-semibold tracking-tight text-orange-600 tabular-nums dark:text-orange-400"
      aria-hidden
    >
      {!reduced && outgoing !== null && outgoing !== count && (
        <span key={`out-${outgoing}`} className="[grid-area:1/1]" style={{ animation: 'jb-count-out 420ms ease-in both' }}>
          {outgoing}
        </span>
      )}
      <span
        key={`in-${count}`}
        className="[grid-area:1/1]"
        style={{ animation: reduced ? undefined : count === 1 ? 'jb-count-last 780ms ease-out both' : 'jb-count-in 420ms ease-out both' }}
      >
        {count}
      </span>
    </p>
  )
}

/**
 * A still picture of a deck, for the Settings chooser — so "a Walkman-style
 * shell" is something you can SEE before you pick it.
 *
 * ⚠️ DRAWN AT FULL SIZE AND SCALED DOWN, never drawn small. The faces are
 * mostly proportional, but not all of them: the CD player's hinge lugs and
 * buttons and the jukebox's lamp are fixed pixel sizes, and at 60px across they
 * would be a third of the machine. Rendering the face in a `MINI_BASE` frame and
 * shrinking the whole thing with a transform keeps every part in the proportion
 * the real deck has — the miniature IS the deck, not a sketch of it.
 *
 * ⚠️ `spinning: false` and `reduced: true`, so it is a STILL: nothing turns,
 * nothing transitions, and — the one that matters — the jukebox face's level
 * meter stays off. `useLevels` only builds the Web Audio graph when it is
 * metering, and that graph is a one-way door (`lib/audioGraph.ts`); a Settings
 * page must never be the thing that routes the app's audio through it.
 *
 * `automatic` is four of its machines at half size, in the order of their day.
 */
const MINI_BASE = 220

export function DeckMiniature({ setting, box }: { setting: DeckSetting; box: number }) {
  if (setting === 'automatic') {
    const cell = (box - 4) / 2
    return (
      <span className="grid grid-cols-2 place-items-center gap-1" style={{ width: box, height: box }}>
        {/* The last four eras: vinyl to pocket, or jukebox to CD where there is no pocket player. */}
        {eraOrder().slice(-4).map((style) => (
          <StillDeck key={style} style={style} box={cell} />
        ))}
      </span>
    )
  }
  return <StillDeck style={setting} box={box} />
}

function StillDeck({ style, box }: { style: DeckStyle; box: number }) {
  const Face = FACES[style] ?? FACES.vinyl
  const { frame } = SHAPES[style] ?? SHAPES.vinyl
  // Fit the frame inside a `box` square, whichever of its sides is longer.
  const width = Math.min(box, box / frame.ratio)
  const scale = width / MINI_BASE
  return (
    <span className="relative block shrink-0" style={{ width, height: width * frame.ratio }}>
      <span
        className="pointer-events-none absolute top-0 left-0 block"
        style={{
          width: MINI_BASE,
          height: MINI_BASE * frame.ratio,
          borderRadius: frame.radius,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
        }}
      >
        {/* A third of the way through, with the pickup down — the pose that
            shows the most of each machine: the arm on the record, the laser
            out from the hub, the reels unequal. The brand orange stands in for
            album art. */}
        <Face progress={0.3} engaged spinning={false} reduced url={null} hue={24} />
      </span>
    </span>
  )
}

/** Two notes drifting off the pickup. CSS only; stops with the music. */
function Notes({ at }: { at: NotesAnchor }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-visible" aria-hidden>
      {[0, 1].map((i) => (
        <span
          key={i}
          className="absolute text-orange-500/70 dark:text-orange-400/70"
          style={{
            right: at.right,
            top: at.top,
            fontSize: 20,
            animation: `jb-drift 3.4s ease-out ${i * 1.7}s infinite`,
          }}
        >
          ♪
        </span>
      ))}
    </div>
  )
}

/**
 * The podcast player's deck (James, 2026-12-05: "make the now playing screen
 * more like the now playing of songs with the album cover of the podcast and
 * the disc playing for the episode"). The SAME machine the music plays on (the
 * Settings choice; under `automatic`, the episode's year picks it, as an
 * album's does), with the episode's artwork on the medium, the pickup following
 * the episode and the medium turning while it plays.
 *
 * ⚠️ NOT `Deck`. That reads the MUSIC player's store (ceremony, change-overs,
 * side turns, the scratch) and none of it is the podcast's: this one is handed
 * the podcast's numbers and only draws them. No ceremony, no swipe between
 * records, no double-tap scratch; the pocket player's wheel and the cassette's
 * rotary are back 15 s / on 30 s. A tap opens Up Next (as the music's record
 * opens its queue). The machine is chosen from the Player button. The jukebox's tubes don't
 * meter (`meter` in `decks/face.ts`).
 */
/** A swipe that isn't happening: the music's deck at rest (`DeckSlide`). */
const RESTING = { x: 0, y: 0, scale: 1, opacity: 1, animate: false }

export function PodcastDeck({
  url, sleeveUrl, hueKey, year, size, playing, loading, currentSec, durationSec, toggle, seek, skip, onOpen, label,
}: {
  url: string | null
  /** The record player's sleeve: the show's picture (the label is the episode's). */
  sleeveUrl?: string | null
  /** The fallback colour without artwork, from the show. */
  hueKey: string
  year?: number
  size: number
  playing: boolean
  loading: boolean
  currentSec: number
  durationSec: number
  toggle(): void
  seek(sec: number): void
  skip(by: number): void
  onOpen(): void
  label: string
}) {
  const setting = useSettingsStore((s) => s.deck)
  const eras = useSettingsStore((s) => s.deckEras)
  const style = resolveDeck(setting, { year }, eras)
  const reduced = usePrefersReducedMotion()
  const Face = FACES[style] ?? FACES.vinyl
  const { frame, notes } = SHAPES[style] ?? SHAPES.vinyl
  const outline = useMemo(
    () => ({ width: size, height: Math.round(size * frame.ratio), radius: frame.radius }),
    [size, frame.ratio, frame.radius],
  )
  const known = Number.isFinite(durationSec) && durationSec > 0
  const progress = known ? Math.max(0, Math.min(1, currentSec / durationSec)) : 0
  // The record player's sleeve and record travel on their own to and from the
  // show page (`morphParts`); any other machine travels whole.
  const parts = style === 'vinyl'
  // Arrived by that morph: the sleeve is already where it lands, no slide off.
  const [settled] = useState(() => typeof document !== 'undefined' && document.documentElement.classList.contains('jb-morph'))
  const spinning = playing
  // The needle on the record while it plays, and while it is being fetched.
  const engaged = playing || loading
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() }
      }}
      // The machine the show's page sleeve travels onto and grows back out of
      // (`lib/morph.ts`), when it isn't the record player (whose parts do).
      data-morph={parts ? undefined : 'sleeve'}
      className="relative cursor-pointer focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-[#E05504]"
      style={{
        width: size,
        height: Math.round(size * frame.ratio),
        borderRadius: frame.radius,
        touchAction: 'manipulation',
        WebkitTouchCallout: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      <div className="absolute inset-0">
        <DeckOutlineContext.Provider value={outline}>
          <Face
            progress={progress}
            engaged={engaged}
            spinning={spinning}
            reduced={reduced}
            url={url}
            hue={fallbackHue(hueKey)}
            grooves={grooveRings(known ? durationSec : 0)}
            // At rest, so the record player draws its sleeve half off the
            // record, with the show's artwork on it, as the music's does.
            slide={style === 'vinyl' ? RESTING : undefined}
            sleeveUrl={sleeveUrl}
            morphParts={parts}
            sleeveSettled={settled}
            // Paused, the episode goes back into the show's sleeve, as the music's does.
            sleeveIn={!playing && !loading}
            meter={false}
            controls={{
              playing,
              toggle,
              next: () => skip(30),
              previous: () => skip(-15),
              durationSec: known ? durationSec : 0,
              seek: (fraction) => { if (known) seek(Math.max(0, Math.min(1, fraction)) * durationSec) },
            }}
          />
        </DeckOutlineContext.Provider>
      </div>
      {spinning && !reduced && <Notes at={notes} />}
    </div>
  )
}
