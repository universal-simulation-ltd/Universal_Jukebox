import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useAlbumArt } from '../lib/madeSleeves'
import { flushSync } from 'react-dom'
import { resolveDeck } from '../lib/decks'
import { ON_THE_DECK, blendSlideMs, rowPose, swipeReach, swipeSteps, type Seat } from '../lib/transition'
import { SHAPES, type DeckFaceProps } from './decks/face'
import { AlbumSquare } from './decks/AlbumPicture'
import { CompactDisc, Single } from './decks/Discs'
import CassetteDeck from './decks/CassetteDeck'
import CdDeck from './decks/CdDeck'
import JukeboxDeck from './decks/JukeboxDeck'
import { usePrefersReducedMotion } from '../lib/usePrefersReducedMotion'
import type { Album, Track } from '../lib/types'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { useSettingsStore, type DeckStyle } from '../stores/settingsStore'
import { ARC_ACROSS, ARC_RISE, DeckSlideContext, type DeckSlide } from './decks/slide'
import { HalfSleeve, Sleeve, VinylRecord } from './decks/VinylRecord'
import PocketDeck from './decks/PocketDeck'
import HeadphonesDeck from './decks/HeadphonesDeck'
import ReelToReelDeck, { SupplyReel } from './decks/ReelToReelDeck'
import { fallbackHue } from '../lib/art'
import { grooveRings } from '../lib/grooves'
import { haptic } from '../lib/haptics'
import { shownName } from '../lib/format'
import { useT } from '../i18n'
import { useSwipeWords } from '../lib/swipeWords'
import { offerToCarry } from '../lib/deckSkip'
import { usePlugged } from '../lib/plug'

// The deck, with the records either side of it (James, 2026-09-10: "have the
// previous record peeking out from left and next from right so you can swipe
// to previous or next track easily from the animation").
//
// ⚠️ THE RECORDS MOVE WITH THE FINGER (James, 2026-09-11: "have the prev or
// next track swipe in at same time. On the vinyl the needle could stay and just
// the records move"). The record on the deck follows the drag — on vinyl only
// the record, so the tonearm stays put (`DeckSlide`) — while the neighbour on
// the side it is going towards slides in and grows to the deck's size. Let go
// past `SWIPE_PX` and both finish the move; the arriving record is then HELD at
// the centre (`arriving`) until the deck itself shows it, so the change-over's
// own record swap happens underneath rather than as a jump.
//
// Tap a peeking record to change track too. The peeks are the queue's own
// neighbours — the tracks `jumpTo` goes to.
//
// ⚠️ TOUCH ONLY for the swipe. A mouse drag across the deck is not a gesture
// anybody expects, and the deck is also a button (it opens the album), so a
// mouse press that wandered a few pixels must still be a click.
//
// ⚠️ A SWIPE MUST NOT ALSO BE A CLICK. The deck opens its album on click, and
// during the countdown a click anywhere skips it (`App.tsx`). The click that
// follows a swipe is swallowed in the CAPTURE phase, before either sees it.
//
// ⚠️ `touch-action: pan-y` hands vertical drags to the page, so scrolling Now
// Playing with a thumb on the record still scrolls. The phone's back gesture
// lives at the very edge of the screen, outside where a swipe here starts.
//
// ⚠️ MORE RECORDS WAIT IN LINE BEYOND THE PEEKS (James, 2026-09-15: "Could you
// queue up another 1 or 2 records for the swipe to advance, so the user could
// do a continuous swipe and go 2 records later"). While a finger is on the
// deck, the records after the next one (or before the previous one) are queued
// beyond the peek, out of sight, and the whole row moves with the drag: the
// peek comes on to the deck, the record behind it fades in at the peek's
// place, and further still, that one comes on in turn. Letting go lands on the
// record nearest the middle. `rowPose` in `lib/transition.ts` draws each place
// in the row; `swipeReach` is how far along the row a drag has got.

const SWIPE_PX = 56
/** The most records one long swipe can cross in a single motion. */
const MAX_SWIPE_STEPS = 5
/** What each record past the first costs, as a share of the first one's travel. */
const EXTRA_STEP = 0.5
const PEEK = 0.62
/** How long the records take to finish a swipe once the finger lets go. */
const SETTLE_MS = 240
/** Too little of a blend left to slide over: the timer just puts the record in place. */
const MIN_SLIDE_MS = 120
/** The longest the arriving record is held, waiting for the deck to show it. */
const HOLD_MAX_MS = 2500
/**
 * How long the record leaving takes to turn upright on its way to the side —
 * a little longer than the move, so it is not a whirl. The change of track
 * waits for it.
 */
const UPRIGHT_MS = 380
/**
 * How long a press of Next or Previous takes to carry the row one record
 * across. A swipe's release only finishes a move the finger has mostly made
 * (`SETTLE_MS`); a press is the whole travel, so it is given longer.
 */
const PRESS_MS = 420

interface Arriving {
  album: Album | undefined
  style: DeckStyle
  /** Its song — for the grooves, which say how long it is. */
  track?: Track
  /** Where it lands, when the machine stays and only the medium changes — `seatOf`. */
  seat?: Seat
  /** A record from the album already on the deck: it slides in under that sleeve (`sameSleeve`). */
  same?: boolean
}

export default function DeckSwiper({
  size, showing, children, roomAbove = 0, beside = false, inset = 0,
}: {
  size: number
  showing?: string
  children: React.ReactNode
  /** Extra room above the record — for the lyrics' arc over it (`LyricsAround`). */
  roomAbove?: number
  /**
   * The deck is in a COLUMN beside the words rather than across the page.
   *
   * ⚠️ Below `lg` this box is `w-screen`, so the neighbouring records can come
   * in from the edges of the phone rather than from the page's padding. Lying
   * down (`lib/stageLayout.ts`) that is exactly wrong: the box took the whole
   * 844px row, squeezed the words to a column two words wide and put the
   * record off the bottom of the screen. `lg` has always had to opt out of it;
   * this is the same opt-out for the other side-by-side layout.
   */
  beside?: boolean
  /** Padding on the outer edge, so the record is not hard against the screen. */
  inset?: number
}) {
  const queue = usePlayerStore((s) => s.queue)
  const order = usePlayerStore((s) => s.order)
  const cursor = usePlayerStore((s) => s.cursor)
  const repeat = usePlayerStore((s) => s.repeat)
  const phase = usePlayerStore((s) => s.deckPhase)
  const blend = usePlayerStore((s) => s.blend)
  const jumpTo = usePlayerStore((s) => s.jumpTo)
  // A swipe during the countdown stops it until the finger has decided, or the
  // song being swiped away would start part-way through the swipe.
  const holdCeremony = usePlayerStore((s) => s.holdCeremony)
  const resumeCeremony = usePlayerStore((s) => s.resumeCeremony)
  const liveSec = usePlayerStore((s) => s.durationSec)
  const albums = useLibraryStore((s) => s.albums)
  const setting = useSettingsStore((s) => s.deck)
  const eras = useSettingsStore((s) => s.deckEras)
  const reduced = usePrefersReducedMotion()

  const box = useRef<HTMLDivElement>(null)
  const leftPeek = useRef<HTMLButtonElement>(null)
  const rightPeek = useRef<HTMLButtonElement>(null)
  const start = useRef<{ x: number; y: number; toLeft: number; toRight: number } | null>(null)
  const swiped = useRef(false)
  const settle = useRef<number | null>(null)
  /** The record the finger has the row on, for the haptic detents. */
  const detent = useRef(0)
  /** Putting the queued records away once a swipe that went nowhere has sprung back. */
  const unqueue = useRef<number | null>(null)
  /**
   * A swipe has been let go and is being finished and held. Set AT the release,
   * synchronously — a swipe onto another record starts a record crossfade, and
   * its slide must not run on top of the swipe's own; state would only say so a
   * render later, after the crossfade's effect had already started.
   */
  const holding = useRef(false)
  /** The record leaving, being turned upright (Web Animations, over the spin). */
  const upright = useRef<Animation | null>(null)

  /**
   * Where the row of records is, in records: how far the finger has carried
   * it, then where the swipe ends. Negative towards the NEXT record, when the
   * records move left — the sign a finger's pixels have.
   */
  const [drag, setDrag] = useState(0)
  const [animate, setAnimate] = useState(false)
  /** How far a full swipe travels, each way — measured at the touch. */
  const [reach, setReach] = useState({ toLeft: size, toRight: size })
  /** After a swipe: the record that came in, held at the centre. */
  const [arriving, setArriving] = useState<Arriving | null>(null)
  /**
   * When the record now on the deck arrived by a swipe or a crossfade: its
   * sleeve starts sliding half off it then (`HalfSleeve`), on the stand-in
   * and on the deck alike.
   */
  const [sleeveAt, setSleeveAt] = useState<number | undefined>(undefined)
  /** A record crossfade's incoming record, on its way from the right. */
  const [incoming, setIncoming] = useState<(Arriving & { run: boolean }) | null>(null)
  /** How long the records take to move: a swipe's settle, or a whole crossfade. */
  const [ms, setMs] = useState(SETTLE_MS)
  /**
   * The side whose queued records are out — the side a drag is bringing
   * records in from — or null. Kept through a spring back, so they ride back
   * out with the rest instead of vanishing as it starts.
   */
  const [queued, setQueued] = useState<'left' | 'right' | null>(null)
  /**
   * The songs whose words follow the row (`lib/swipeWords.ts`), from the first
   * move of a swipe until it has landed or sprung back; null otherwise.
   */
  const [wordsFor, setWordsFor] = useState<ReadonlyMap<number, Track> | null>(null)

  /** The order index `delta` away, honouring repeat-all at either end. */
  const indexAt = (delta: number): number | null => {
    if (order.length === 0 || cursor < 0) return null
    const i = cursor + delta
    if (i >= 0 && i < order.length) return i
    if (repeat === 'all' && order.length > 1) return (i + order.length) % order.length
    return null
  }
  /** How many records there are to cross that way — `delta` is +1 on, −1 back. */
  const roomFor = (delta: number): number => {
    if (order.length === 0 || cursor < 0) return 0
    if (repeat === 'all' && order.length > 1) return Math.min(MAX_SWIPE_STEPS, order.length - 1)
    return Math.min(MAX_SWIPE_STEPS, delta > 0 ? order.length - 1 - cursor : cursor)
  }
  // The plain neighbours, always. Until the row (see the note at the top), a
  // long swipe changed the ART in the peek as the finger went on, to show which
  // record it would land on — and on letting go the left peek swapped its
  // picture where it stood, since the record before the one landed on had never
  // been on screen. The records queued behind the peek now come in themselves,
  // so each peek keeps its record and there is nothing to swap.
  const prevIndex = indexAt(-1)
  const nextIndex = indexAt(1)
  const trackAt = (index: number | null): Track | undefined => (index === null ? undefined : queue[order[index]])
  const albumAt = (index: number | null): Album | undefined => {
    const track = trackAt(index)
    return track ? albums.find((a) => a.id === track.albumId) : undefined
  }
  // ⚠️ Each neighbour on its OWN machine (James, 2026-09-10: "it needs to
  // reflect what device will be playing too"). Under `automatic` the record
  // before and the record after can be a cassette and a pocket player; the
  // peek shows what a swipe will actually put on.
  const styleAt = (index: number | null): DeckStyle => resolveDeck(setting, albumAt(index) ?? trackAt(index), eras)
  /** The machine on the deck now — the record playing, or the one still leaving. */
  const deckStyle = resolveDeck(setting, albums.find((a) => a.id === showing), eras)

  /**
   * A stand-in's grooves: the song it stands in for is the one now CURRENT, so
   * its length is the player's own once it has loaded — the same number the
   * deck draws, so nothing changes when the deck takes over.
   */
  const standInGrooves = (track: Track | undefined) =>
    grooveRings(track && track.id === trackAt(cursor)?.id && liveSec > 0 ? liveSec : track?.durationSec)

  const peek = Math.round(size * PEEK)
  /** A peek's size as a share of the deck's. */
  const peekScale = peek / size
  /** How much lower the records at the side sit — the wheel's curve. */
  const sag = Math.round(size * 0.16)

  // ⚠️ THE DECK RECORD'S OWN CENTRE, MEASURED. The box also holds the space
  // under the deck (its caption, the first-run tip), so its middle is BELOW the
  // record — and a record brought to the box's middle ended up below where the
  // one it replaced had been (James, 2026-09-11). Everything that stands in for
  // the deck is placed against this instead.
  const deckWrap = useRef<HTMLDivElement>(null)
  const [centreY, setCentreY] = useState(8 + size / 2)
  /** And across: not the box's middle when it is padded on one side (`inset`, lying down). */
  const [centreX, setCentreX] = useState<number | null>(null)
  useLayoutEffect(() => {
    const measureCentre = () => {
      const deck = deckWrap.current?.querySelector('[role="button"]')
      const outer = box.current
      if (!deck || !outer) return
      const r = deck.getBoundingClientRect()
      const o = outer.getBoundingClientRect()
      setCentreY(Math.round(r.top - o.top + r.height / 2))
      const wrap = deckWrap.current?.getBoundingClientRect()
      if (wrap) setCentreX(wrap.left - o.left + wrap.width / 2)
    }
    measureCentre()
    window.addEventListener('resize', measureCentre)
    return () => window.removeEventListener('resize', measureCentre)
    // The machines are different heights, so choosing another moves the middle.
  }, [size, showing, roomAbove, deckStyle, beside, inset])

  // ⚠️ A CROSSFADE ACROSS A CHANGE OF RECORD SLIDES THE MACHINES (James,
  // 2026-09-11) — the same move as a swipe, driven by the player over the
  // whole blend: the record on the deck slides out to the left while the next
  // one comes in from the right, growing, until it is in the middle and the
  // blend is over; then it is held there like a swiped one. The player has
  // already moved the cursor, so the arrival is the CURRENT track, and the
  // peeks (now a track further on) hide until it lands. Read from a ref so the
  // effect runs once per blend and not on every render.
  const latest = useRef({ queue, order, cursor, albums, setting, eras, arriving, reduced, deckStyle, showing })
  latest.current = { queue, order, cursor, albums, setting, eras, arriving, reduced, deckStyle, showing }
  const blendTimer = useRef<number | null>(null)
  /**
   * The blend whose slide is still to START, or null.
   *
   * ⚠️ THE TWO FRAMES BELOW CAN OUTLIVE THEIR BLEND. With the app in the
   * background the page gets no animation frames at all, but its timers still
   * run — so the blend's timer finished the change-over while hidden, and the
   * two frames, queued all along, ran the moment the app came back: they slid
   * the deck a record's width to the left and grew the NEXT record into the
   * middle, standing still, over a song that was playing fine (James,
   * 2026-09-13, iPhone: "when I came back to the app it showed the wrong disc
   * (not spinning) for the song, when I tapped it then switched"). The frames
   * now check they are still wanted.
   */
  const slideFor = useRef<number | null>(null)
  // ⚠️ A LAYOUT EFFECT, SO THE SET-UP IS NEVER PAINTED HALF DONE. The player
  // moves the cursor as the blend starts, so the render that first sees `blend`
  // already has the NEW neighbours in it — and with an ordinary effect the
  // browser could paint that render before this ran: the record after the one
  // arriving would appear in the peek at rest, in the place the arriving record
  // has not left yet, and only then start sliding. That flash is half of what
  // reads as the jump. Running before paint means the first frame anybody sees
  // is the one where everything is at its starting place.
  useLayoutEffect(() => {
    const now = latest.current
    if (!blend || holding.current || now.arriving || now.reduced) return
    // ⚠️ THIS EFFECT RUNS ON MOUNT, NOT ONLY ON A NEW BLEND, so a blend that is
    // over — or nearly — must not be re-run over a record already on the deck.
    // `blendSlideMs` is that rule, and its note says what it looked like.
    const left = blendSlideMs(blend, Date.now(), SETTLE_MS)
    if (left === null) return
    const track = now.queue[now.order[now.cursor]]
    const album = track ? now.albums.find((a) => a.id === track.albumId) : undefined
    const style = resolveDeck(now.setting, album ?? track, now.eras)
    // On to the same CD player, only the disc changes.
    const seat = seatOf(style, now.deckStyle)
    const r = measure()
    setReach(r)
    setMs(left)
    // ⚠️ DECIDED HERE, ONCE, against the record on the deck as the blend
    // begins, and the timer below reuses it. Recomputed at the END it raced
    // the player's own end-of-blend timer, which is due at the same moment and
    // turns the deck over to the arriving album (`useLeavingAlbum` lets go of
    // the old one at 'arriving'): when that won, the record arriving was
    // compared with ITSELF, counted as "same album", and the deck played the
    // slide-back-into-its-sleeve move from where the slide had left it, the old
    // record jumping half way back and fading in for 2.4s beside the new one
    // (James, 2026-12-17: "if it changes because it's the end of the track, it
    // jumps and is glitchy"). An end-of-song blend lost every time; a skip won.
    const same = isSame(style, now.deckStyle, album?.id, now.showing)
    setIncoming({ album, style, track, run: false, seat, same })
    const serial = blend.n
    slideFor.current = serial
    const begun = Date.now()
    // Two frames: drawn at the edge first, THEN told to move, or it would jump.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (slideFor.current !== serial) return
        slideFor.current = null
        // ⚠️ OVER WHAT IS LEFT, NOT OVER `left`. The timer below ends the slide
        // `left` ms after THIS EFFECT, but the movement only starts when these
        // two frames come — and the first change after starting a song is when
        // they come late: WebKit dropped 366ms of frames there (the new queue's
        // measurements and first renders), against half that on later changes.
        // Given the full `left` from a late start, the records were still a
        // third of the way short when the timer swapped in the held record, and
        // snapped the rest (James, 2026-09-17: "If I click new song then click
        // next track the switching animation goes wrong and jumps or glitches,
        // but any next track animations then work fine"). Now a late start is
        // a slightly quicker slide that still lands on time.
        const remaining = left - (Date.now() - begun)
        if (remaining < MIN_SLIDE_MS) return
        setMs(remaining)
        setIncoming((current) => (current ? { ...current, run: true } : current))
        setAnimate(true)
        setDrag(-1)
      }),
    )
    if (blendTimer.current !== null) window.clearTimeout(blendTimer.current)
    blendTimer.current = window.setTimeout(() => {
      blendTimer.current = null
      // Over — a slide that never got its frames must not start now.
      slideFor.current = null
      setIncoming(null)
      setArriving({ album, style, track, seat, same })
      // Its sleeve slides half off it — unless it came in under the one already there.
      if (!same) setSleeveAt(Date.now())
    }, left)
    // `measure` reads refs only; the rest comes through `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blend])

  useEffect(() => () => {
    slideFor.current = null
    if (blendTimer.current !== null) window.clearTimeout(blendTimer.current)
  }, [])

  // Let the held record go once the deck shows it and its own swap is over —
  // or after a while regardless, so a slow change-over cannot leave a picture
  // standing in for the deck.
  const heldFor = arriving?.album?.id
  useEffect(() => {
    if (!arriving) return
    const release = () => {
      holding.current = false
      // The record on the deck starts from upright — the stand-in's angle. A
      // new record is already there (keyed, and held still); the same record
      // (a swipe within an album) is wound back to the start of its turn.
      upright.current?.cancel()
      upright.current = null
      deckWrap.current
        ?.querySelector('[data-record]')
        ?.getAnimations()
        .forEach((a) => {
          if (a instanceof CSSAnimation) a.currentTime = 0
        })
      setAnimate(false)
      setDrag(0)
      setArriving(null)
      setMs(SETTLE_MS)
    }
    if (heldFor !== undefined && showing === heldFor && phase === 'idle') {
      release()
      return
    }
    const timer = window.setTimeout(release, HOLD_MAX_MS)
    return () => window.clearTimeout(timer)
  }, [arriving, heldFor, showing, phase])

  useEffect(() => () => {
    if (settle.current !== null) window.clearTimeout(settle.current)
    if (unqueue.current !== null) window.clearTimeout(unqueue.current)
  }, [])

  // The words follow the row — before paint, so they never lag the records by a frame.
  useLayoutEffect(() => {
    useSwipeWords.setState({ row: wordsFor ? { drag, animate, ms, songs: wordsFor } : null })
  }, [wordsFor, drag, animate, ms])
  useEffect(() => () => useSwipeWords.setState({ row: null }), [])

  /** From the centre of the deck to the centre of each peek. */
  const measure = () => {
    const centre = (el: Element | null) => {
      const r = el?.getBoundingClientRect()
      return r ? r.left + r.width / 2 : null
    }
    const mid = centre(deckWrap.current)
    const left = centre(leftPeek.current)
    const right = centre(rightPeek.current)
    return {
      toLeft: mid !== null && left !== null ? Math.abs(mid - left) : size,
      toRight: mid !== null && right !== null ? Math.abs(right - mid) : size,
    }
  }

  // ⚠️ ON TO THE SAME MACHINE, THE MACHINE STAYS — every one of them since
  // James, 2026-12-27: "on the phone, for instance, just have the album that
  // moves onto the screen into the perfect position instead of having a
  // different phone every time". The album alone is in the row, and lands at
  // its `seat`: the phone's screen, the cassette's label, the reel's spindle.
  // The CD player was first (James, 2026-09-15: "on a
  // track change from cd player to cd player, the player should stay where it
  // is whilst the cd moves out and in"). Then only the disc is in the row: it
  // leaves from the player's well rather than from the middle of the deck, and
  // the one arriving lands in that well at the disc's size (`Seat`). Decided
  // by the record on the side the drag is going; by the record arriving,
  // during a crossfade or a hold.
  const dragSeat = drag === 0 ? undefined : seatOf(styleAt(drag < 0 ? nextIndex : prevIndex), deckStyle)
  const seat = incoming ? incoming.seat : arriving ? arriving.seat : dragSeat
  const seatPx: Seat = seat ? { x: (seat.x ?? 0) * size, y: seat.y * size, scale: seat.scale, crop: seat.crop } : ON_THE_DECK
  const seatX = seatPx.x ?? 0

  /** Pixels per place along the row — the travel on the side records are coming from. */
  const unit = drag < 0 ? reach.toRight : reach.toLeft
  /** How far across the row has moved. Every record in it moves by this much. */
  const x = drag * unit

  // The record leaving sinks and shrinks towards a peek's place — on a curve,
  // level at first (`ARC_SINK`); during a drag, the same curve from its place
  // in the row (`rowPose`). On a swipe of several records it goes on past the
  // peek's place and out of sight, the way a queued record comes in.
  // ⚠️ It fades to a peek's OWN 0.6 at the peek's place: on a one-record swipe
  // it becomes that peek, and the two are swapped where they meet, so any
  // difference is a jump.
  const deckPose = rowPose(drag, sag, peekScale, seatPx)
  // The record going on is from the album on the deck: it comes bare, and the
  // one playing slides back into the sleeve rather than away with it
  // (`DeckSlide.sameSleeve`). Decided by the record arriving, during a
  // crossfade or a hold; by the neighbour on the side the drag is going.
  const sameSleeve = arriving
    ? !!arriving.same
    : incoming
      ? !!incoming.same
      : drag < 0
        ? isSame(styleAt(nextIndex), deckStyle, albumAt(nextIndex)?.id, showing)
        : drag > 0
          ? isSame(styleAt(prevIndex), deckStyle, albumAt(prevIndex)?.id, showing)
          : false
  /**
   * Going on to the NEXT song of the same album, the record playing slides
   * left into its sleeve — no further, no smaller, no sinking: by the end it is
   * all inside it. Going back to the previous one, it goes to the right-hand
   * side as usual, where it is drawn bare.
   */
  const intoSleeve = sameSleeve && drag < 0
  const slide: DeckSlide = {
    // ⚠️ AHEAD OF THE ONE COMING (James, 2026-11-02: "Current needs to go in
    // the sleeve quicker or next one slower to avoid overlap without it taking
    // too long"): all the way in by `INTO_SLEEVE_AT` of the swipe, and in that
    // share of the time once let go, while the next comes at its usual pace.
    x: intoSleeve ? Math.max(-1, drag / INTO_SLEEVE_AT) * (size / 2) : x + deckPose.x - seatX,
    // Against the medium's own seat: the whole deck for a record, the well for a disc.
    y: intoSleeve ? 0 : deckPose.y - seatPx.y,
    scale: intoSleeve ? 1 : deckPose.scale / seatPx.scale,
    opacity: arriving ? 0 : intoSleeve ? 1 : incoming ? 1 - 0.85 * Math.min(1, Math.abs(drag)) : deckPose.opacity,
    away: Math.min(1, Math.abs(drag)),
    discOnly: seat !== undefined,
    animate,
    ms: intoSleeve ? Math.round(ms * INTO_SLEEVE_AT) : ms,
    // Past the point where letting go would change track — not for a nudge
    // that springs back, and not for the little give towards an empty side.
    lifted: Math.abs(x) >= SWIPE_PX || arriving !== null || incoming !== null,
    holding: arriving !== null,
    sleeveAt,
    sameSleeve,
  }

  /**
   * Is the record `slot` places away drawn as the album alone, or on its whole
   * machine? Alone when it would go on to the machine NEXT TO IT in the row, on
   * the deck's side — so the answer does not change as a swipe brings the row
   * along, and a peek is never redrawn where it stands.
   */
  const aloneAt = (slot: number): boolean => {
    const towards = slot - Math.sign(slot)
    // While a blend runs the cursor is already on the record coming in.
    const machine = towards === 0 && !incoming ? deckStyle : styleAt(indexAt(towards))
    return seatOf(styleAt(indexAt(slot)), machine) !== undefined
  }

  /** A record crossfade is sliding the machines — the peeks are a track stale. */
  const swapping = incoming !== null

  /** How far a peek moves to be out of sight — most of one is already off. */
  const offEdge = Math.round(peek * 0.5)

  /**
   * The record `slot` places from the deck at rest, where the row has taken it
   * — as a move from the place of the peek on its side, which is where the
   * peeks and the records queued beyond them are all drawn.
   */
  const rowMotion = (slot: number): PeekMotion => {
    const peekSlot = slot > 0 ? 1 : -1
    const pose = rowPose(slot + drag, sag, peekScale, seatPx)
    return {
      // A queued record waits a whole travel further out than the peek.
      shift: (slot - peekSlot) * (slot > 0 ? reach.toRight : reach.toLeft) + x + pose.x,
      lift: pose.y - sag,
      scale: pose.scale / peekScale,
      opacity: pose.opacity,
      crop: pose.crop,
      transition: animate ? 'move' : 'fade',
      // ⚠️ ON THE RECORD PLAYING'S OWN CURVE AND CLOCK (James, 2026-11-02: "If
      // swipe quickly the current overlaps the oncoming next - it shouldn't").
      // A quick swipe leaves most of the move to this glide; on the old
      // fast-start ease the record coming ran ahead of the one going (which
      // glides on `ARC_ACROSS`) and over it. On one curve, every frame is a
      // place the finger could have held the row at — where they never touch.
      ms,
      ease: ARC_ACROSS,
      // ⚠️ A disc coming on to a player that is staying has to pass OVER the
      // player to reach its well. Only while it is coming on: at rest a peek
      // sits under the player's edge, as it always has.
      raised: seat !== undefined && Math.abs(slot + drag) < 1,
    }
  }

  // ⚠️ THE RECORDS MOVE AS ONE (James, 2026-09-11: "the next record needs to
  // come into position at the same time and the previous record move out of
  // view, then when the current becomes previous ... an animation to rotate it
  // into the starting position"). Swiping to the next record:
  //   - the next one comes in and grows to the deck;
  //   - the previous one goes on, off the edge;
  //   - the one playing takes the previous one's place, turning upright;
  //   - and the one queued behind the next comes up to where the next was.
  // Since 2026-09-15 that is one rule rather than four — every record is drawn
  // by its place in the row (`rowMotion`) — which is what lets a long swipe
  // carry the records queued further back all the way through. Where they
  // stop, the peeks take over: each shows AT ONCE the record the row left at
  // its place (the same picture, in the same place: nothing moves).
  const peekMotion = (side: 'left' | 'right'): PeekMotion => {
    // ⚠️ A CROSSFADE'S SLIDE MOVES THE PEEKS TOO (James, 2026-09-15: "when
    // loading the next track the track after that should come into peeking at
    // the same time so it doesn't jump unnaturally when the next track is
    // loading"). Both peeks used to be hidden for the whole blend and then
    // faded back in once it was over — so the record beyond the one arriving
    // appeared out of nothing at the side, a beat after everything else had
    // stopped. That appearing IS the jump.
    //
    // They can travel with it because the player moves the cursor as the blend
    // STARTS, so `nextIndex` is already the record after the one arriving and
    // `prevIndex` the one leaving: both are already the right records for where
    // the slide ends, and only have to be put where it began.
    //   - right: off its edge, then in over the same milliseconds as the record
    //     arriving. Nothing is handed over here — the record that WAS this peek
    //     is the one arriving, drawn by `incoming` at this exact place and size.
    //   - left: the record leaving is being carried to this spot by the deck's
    //     own slide, so this copy fades up underneath it. They are the same
    //     record in the same place, which is why the swap cannot be seen.
    if (swapping) {
      const run = incoming?.run === true
      return {
        shift: side === 'right' && !run ? offEdge : 0,
        lift: 0,
        scale: 1,
        opacity: side === 'right' ? 0.6 : run ? 0.6 : 0,
        transition: run ? 'move' : 'none',
        ms,
        ease: ARC_ACROSS,
      }
    }
    // A record held at the centre, after a blend or a swipe. The peeks stay
    // exactly where the move left them — hiding them here, and fading them
    // back when the hold was released, was the other half of the jump. After a
    // swipe they are already the new neighbours: the row brought them there.
    if (arriving) return { shift: 0, lift: 0, scale: 1, opacity: 0.6, transition: 'none' }
    return rowMotion(side === 'right' ? 1 : -1)
  }

  /** The places beyond the peek on one side: as many as a swipe could cross, and the one it would leave at the peek. */
  const queuedSlots = (side: 'left' | 'right'): number[] => {
    const way = side === 'right' ? 1 : -1
    const slots: number[] = []
    for (let k = 2; k <= roomFor(way) + 1; k++) slots.push(way * k)
    return slots
  }

  /** A swipe that went nowhere: everything back to its place, and the queue put away once it is. */
  const springBack = () => {
    resumeCeremony()
    setAnimate(true)
    setDrag(0)
    if (unqueue.current !== null) window.clearTimeout(unqueue.current)
    unqueue.current = window.setTimeout(() => {
      unqueue.current = null
      setQueued(null)
      setWordsFor(null)
    }, SETTLE_MS)
  }

  /**
   * Turn the record on the deck to upright — on, the way it is spinning — while
   * it goes to the side, so that it matches the peek drawn there (at 0°).
   * Played OVER the spin: a script animation outranks a CSS one, and the spin's
   * own animation is left alone (pausing it from script would stop it
   * answering to `animation-play-state` ever after).
   */
  const turnUpright = () => {
    const record = deckWrap.current?.querySelector<HTMLElement>('[data-record]')
    // A tape reel turns the other way, and goes on turning that way.
    const upTo = record?.dataset.record === 'reverse' ? 0 : 360
    if (!record || typeof record.animate !== 'function') return
    const now = getComputedStyle(record).transform
    const m = new DOMMatrixReadOnly(now && now !== 'none' ? now : undefined)
    const angle = ((Math.atan2(m.b, m.a) * 180) / Math.PI + 360) % 360
    upright.current?.cancel()
    upright.current = record.animate(
      [{ transform: `rotate(${angle}deg)` }, { transform: `rotate(${upTo}deg)` }],
      { duration: UPRIGHT_MS, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'forwards' },
    )
  }

  /**
   * Take the row on to the record `crossed` places `way`, hold it there, and
   * only then change track — the end of every swipe, and the whole of a press
   * of Next or Previous (`lib/deckSkip.ts`). `holding` is already set.
   */
  const carryTo = (way: 1 | -1, crossed: number, moveMs: number) => {
    const target = indexAt(way * crossed)
    // The queue changed under a press between its frames: nothing to land on.
    if (target === null || !mounted.current) {
      holding.current = false
      springBack()
      return
    }
    setAnimate(true)
    setDrag(-way * crossed)
    turnUpright()
    const album = albumAt(target)
    const track = trackAt(target)
    const style = styleAt(target)
    // As `dragSeat` reads it with the row moving this way.
    const seat = seatOf(styleAt(way > 0 ? nextIndex : prevIndex), deckStyle)
    settle.current = window.setTimeout(() => {
      settle.current = null
      // ⚠️ ONE COMMIT for the hold and the change of track. The peeks
      // read the cursor; drawn a frame apart, the record beyond would
      // flash up in the middle, or the old neighbour back at the side.
      flushSync(() => {
        setAnimate(false)
        // ⚠️ IN THE SAME COMMIT, for the reason above: the queued records
        // go as the peeks take over from them. Each peek's new record is
        // the one the row left at its place, so the hand-over cannot be
        // seen — but only if both happen in one frame.
        setQueued(null)
        // The words have landed too: the heading is the new song's now.
        setWordsFor(null)
        // Landing where the row was taking it: the well, if the player stayed.
        const same = isSame(style, deckStyle, album?.id, showing)
        setArriving({ album, style, track, seat, same })
        // Its sleeve, which carried it in, starts sliding half off it —
        // unless it came in bare, under the sleeve already there.
        if (!same) setSleeveAt(Date.now())
        // ⚠️ `onDeck` — THE RECORD IS ALREADY HERE. The swipe has carried
        // it to the middle and is holding a still picture of it there;
        // without this the player runs its own record change over the
        // top, and the stand-in cannot be released (and so cannot start
        // turning) until that finishes 2.1s later. See `playPrepared`.
        jumpTo(target, { onDeck: true })
      })
    }, Math.max(moveMs, UPRIGHT_MS))
  }

  /**
   * A press of Next or Previous, done as a swipe (`lib/deckSkip.ts`): the
   * words and the records beyond the peek put out at their places, then on
   * the next frames the whole row glides one record across, as it would
   * under a finger let go.
   *
   * False hands the press back to the player. True with nothing moving
   * yet is a press during a swipe's own landing: kept, and carried out the
   * moment that record is released, so tapping Next three times goes three
   * songs on.
   */
  const pressed = (way: 1 | -1): boolean => {
    if (reduced || incoming || start.current) return false
    if (holding.current || arriving) {
      pending.current = Math.max(-MAX_SWIPE_STEPS, Math.min(MAX_SWIPE_STEPS, pending.current + way))
      return true
    }
    if (roomFor(way) === 0 || indexAt(way) === null) return false
    holding.current = true
    holdCeremony()
    if (unqueue.current !== null) {
      window.clearTimeout(unqueue.current)
      unqueue.current = null
    }
    const r = measure()
    setReach(r)
    setMs(PRESS_MS)
    setAnimate(false)
    setDrag(0)
    const songs = new Map<number, Track>()
    for (let k = -roomFor(-1); k <= roomFor(1); k++) {
      const song = k === 0 ? undefined : trackAt(indexAt(k))
      if (song) songs.set(k, song)
    }
    setWordsFor(songs)
    setQueued(way > 0 ? 'right' : 'left')
    // Two frames, as a crossfade's slide: drawn at rest first, THEN moved.
    requestAnimationFrame(() => requestAnimationFrame(() => carryLatest.current(way)))
    return true
  }
  /** Taps of Next (+) or Previous (−) still to carry out, after the landing in hand. */
  const pending = useRef(0)
  // Read through refs: the frames above and the release below fire after renders.
  const carryLatest = useRef((way: 1 | -1) => carryTo(way, 1, PRESS_MS))
  carryLatest.current = (way: 1 | -1) => carryTo(way, 1, PRESS_MS)
  const pressedLatest = useRef(pressed)
  pressedLatest.current = pressed
  useEffect(() => offerToCarry((way) => pressedLatest.current(way)), [])
  // The record a press was waiting behind has been let go: carry out the next tap.
  useEffect(() => {
    if (arriving || holding.current || pending.current === 0) return
    const way = pending.current > 0 ? 1 : -1
    pending.current -= way
    if (!pressedLatest.current(way)) {
      pending.current = 0
      // Nothing further that way, and a countdown is running: let it finish.
      if (usePlayerStore.getState().ceremony) return
      if (way > 0) usePlayerStore.getState().next()
      else usePlayerStore.getState().previous()
    }
  }, [arriving])
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      pending.current = 0
      // Left mid-swipe: nothing else would ever finish a held countdown.
      usePlayerStore.getState().resumeCeremony()
    }
  }, [])

  return (
    // Full width of the SCREEN on a phone, so the neighbours can come in from
    // its edges rather than from the page's padding; clipped, so they never
    // widen the page. From `lg` up the deck sits in a column beside the words,
    // and there is no screen edge next to it to peek from.
    <div
      ref={box}
      // How Now Playing finds this row to measure it lying down (`useDeckRoom`).
      data-deck-row=""
      className={
        beside
          ? 'relative flex justify-center py-2'
          : `relative flex w-screen justify-center overflow-hidden py-2 lg:w-auto lg:overflow-visible ${
              // A tall machine coming on where a short one stood (a jukebox after
              // a cassette) is taller than this row until it lands: cut off only
              // at the screen's edges while anything is moving.
              queued || arriving || incoming ? 'supports-[overflow:clip]:overflow-x-clip supports-[overflow:clip]:overflow-y-visible' : ''
            }`
      }
      style={{
        ...(roomAbove ? { paddingTop: 8 + roomAbove } : null),
        ...(inset ? { paddingRight: inset } : null),
        // ⚠️ LYING DOWN, THE WORDS ARE ON THE LEFT, AND SO IS THE SLEEVE. On
        // the record player the playing record's sleeve stays half off it to
        // the LEFT (`HalfSleeve`, 2026-11-02), half a record outside this box.
        // Stacked, or from `lg` (words on the right), nothing is there. Beside
        // the words (`lib/stageLayout.ts`) it landed on the title, the progress
        // bar and the lyric-sheet button and hid them (James, 2026-11-10:
        // "Landscape mode has broken"). So the row makes room for it — plus the
        // words going round record and sleeve together, when they are on.
        ...(beside && deckStyle === 'vinyl' ? { marginLeft: Math.round(size / 2) + roomAbove } : null),
      }}
    >
      {/* The records queued beyond a peek — out of sight at rest, and only
          here while a drag is bringing them in. See the note at the top. */}
      {queued && !arriving && !incoming &&
        queuedSlots(queued).map((slot) => {
          const index = indexAt(slot)
          if (index === null) return null
          return (
            <Queued
              key={slot}
              album={albumAt(index)}
              bare={isSame(styleAt(index), deckStyle, albumAt(index)?.id, showing)}
              alone={aloneAt(slot)}
              grooves={grooveRings(trackAt(index)?.durationSec)}
              style={styleAt(index)}
              side={slot > 0 ? 'right' : 'left'}
              size={peek}
              deck={size}
              top={centreY + sag}
              motion={rowMotion(slot)}
            />
          )
        })}
      {prevIndex !== null && (
        <Peek
          ref={leftPeek}
          album={albumAt(prevIndex)}
          bare={isSame(styleAt(prevIndex), deckStyle, albumAt(prevIndex)?.id, showing)}
          alone={aloneAt(-1)}
          grooves={grooveRings(trackAt(prevIndex)?.durationSec)}
          style={styleAt(prevIndex)}
          side="left"
          size={peek}
          deck={size}
          top={centreY + sag}
          motion={peekMotion('left')}
          onClick={() => jumpTo(prevIndex)}
        />
      )}
      {nextIndex !== null && (
        <Peek
          ref={rightPeek}
          album={albumAt(nextIndex)}
          bare={isSame(styleAt(nextIndex), deckStyle, albumAt(nextIndex)?.id, showing)}
          alone={aloneAt(1)}
          grooves={grooveRings(trackAt(nextIndex)?.durationSec)}
          style={styleAt(nextIndex)}
          side="right"
          size={peek}
          deck={size}
          top={centreY + sag}
          motion={peekMotion('right')}
          onClick={() => jumpTo(nextIndex)}
        />
      )}
      {/* A record crossfade's next record: drawn at the right-hand peek's place
          and size, then sent to the middle over the whole blend. */}
      {incoming && (
        <div
          className="pointer-events-none absolute z-10"
          style={{ top: centreY, left: centreX ?? '50%', width: size, height: size, transform: 'translate(-50%, -50%)' }}
          aria-hidden
        >
          {/* Across on one curve, up and bigger on another: the arc. */}
          <div
            className="h-full w-full"
            style={{
              transform: incoming.run ? `translateX(${seatX}px)` : `translateX(${reach.toRight}px)`,
              transition: incoming.run ? `transform ${ms}ms ${ARC_ACROSS}` : 'none',
            }}
          >
            <div
              className="relative h-full w-full"
              style={{
                // To the medium's seat: the middle for a record, the well for a disc.
                transform: incoming.run
                  ? `translateY(${seatPx.y}px) scale(${seatPx.scale})`
                  : `translateY(${sag}px) scale(${peekScale})`,
                transition: incoming.run ? `transform ${ms}ms ${ARC_RISE}` : 'none',
              }}
            >
              <Drawn
                album={incoming.album}
                style={incoming.style}
                deck={size}
                shown={size}
                grooves={standInGrooves(incoming.track)}
                record={incoming.same}
                alone={incoming.seat !== undefined}
                crop={incoming.run ? seatPx.crop : 0}
                cropMove={incoming.run ? `${ms}ms ${ARC_ACROSS}` : undefined}
              />
            </div>
          </div>
        </div>
      )}
      {/* The record that came in, standing in at the centre until the deck
          shows it — drawn exactly where, and as big as, the peek finished. */}
      {arriving && (
        <div
          className="pointer-events-none absolute z-10"
          style={{ top: centreY, left: centreX ?? '50%', width: size, height: size, transform: 'translate(-50%, -50%)' }}
          aria-hidden
        >
          {/* At the medium's seat — see `incoming` above. */}
          <div className="relative h-full w-full" style={{ transform: `translate(${seatX}px, ${seatPx.y}px) scale(${seatPx.scale})` }}>
            <Drawn album={arriving.album} style={arriving.style} deck={size} shown={size} grooves={standInGrooves(arriving.track)} record alone={arriving.seat !== undefined} crop={seatPx.crop} />
            {/* Coming half off it, in step with the deck's own beneath (`sleeveAt`). */}
            {arriving.style === 'vinyl' && <HalfSleeve since={sleeveAt} album={arriving.album} reduced={reduced} settled={arriving.same} />}
          </div>
        </div>
      )}
      <div
        ref={deckWrap}
        className="relative shrink-0"
        style={{ touchAction: 'pan-y' }}
        onPointerDown={(e) => {
          if (e.pointerType !== 'touch' || arriving || incoming || holding.current) return
          setMs(SETTLE_MS)
          if (unqueue.current !== null) {
            window.clearTimeout(unqueue.current)
            unqueue.current = null
          }
          const r = measure()
          setReach(r)
          start.current = { x: e.clientX, y: e.clientY, ...r }
          swiped.current = false
          detent.current = 0
          setAnimate(false)
        }}
        onPointerMove={(e) => {
          const from = start.current
          if (!from || reduced) return
          const dx = e.clientX - from.x
          const dy = e.clientY - from.y
          if (Math.abs(dx) <= 8 || Math.abs(dx) <= Math.abs(dy)) return
          holdCeremony()
          if (!wordsFor) {
            const songs = new Map<number, Track>()
            for (let k = -roomFor(-1); k <= roomFor(1); k++) {
              const track = k === 0 ? undefined : trackAt(indexAt(k))
              if (track) songs.set(k, track)
            }
            setWordsFor(songs)
          }
          const travelPx = dx < 0 ? from.toRight : from.toLeft
          // Towards a side with no record, the deck only gives a little.
          const room = roomFor(dx < 0 ? 1 : -1)
          if (room === 0) {
            setDrag(Math.max(-40, Math.min(40, dx * 0.25)) / travelPx)
            return
          }
          // ⚠️ THE FINGER MAY GO FURTHER THAN ONE RECORD, AND THE ROW GOES WITH
          // IT. Past a single travel the peek's record is on the deck and the one
          // queued behind it is where the peek was; further still, that one
          // comes on in turn. `swipeReach` has the prices.
          setQueued(dx < 0 ? 'right' : 'left')
          const reach = swipeReach(Math.abs(dx), travelPx, room, EXTRA_STEP)
          // A detent under the thumb each time another record reaches the
          // middle — how many songs a long swipe has crossed, without looking.
          const step = Math.round(reach) * (dx < 0 ? 1 : -1)
          if (step !== detent.current) {
            if (step !== 0) haptic('tick')
            detent.current = step
          }
          setDrag((dx < 0 ? -1 : 1) * reach)
        }}
        onPointerUp={(e) => {
          const from = start.current
          start.current = null
          if (!from) return
          const dx = e.clientX - from.x
          const dy = e.clientY - from.y
          const way = dx < 0 ? 1 : -1
          // The record nearest the middle as the finger lifts — the one the row
          // is showing there (`swipeSteps` is `swipeReach`, rounded).
          const crossed = swipeSteps(Math.abs(dx), way > 0 ? from.toRight : from.toLeft, roomFor(way), EXTRA_STEP)
          const target = crossed > 0 ? indexAt(way * crossed) : null
          if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.3 || target === null) {
            springBack()
            return
          }
          swiped.current = true
          if (reduced) {
            // Nothing moved under the finger, so the distance is read here
            // instead — a long swipe still crosses several records, it just
            // never showed which ones on the way.
            jumpTo(target)
            return
          }

          // Finish the move — the row on to the record it lands on — then hold
          // the arrival and change track.
          holding.current = true
          carryTo(way, crossed, SETTLE_MS)
        }}
        onPointerCancel={() => {
          start.current = null
          springBack()
        }}
        onClickCapture={(e) => {
          if (!swiped.current) return
          swiped.current = false
          e.stopPropagation()
          e.preventDefault()
        }}
      >
        <DeckSlideContext.Provider value={slide}>{children}</DeckSlideContext.Provider>
      </div>
    </div>
  )
}

interface PeekMotion {
  shift: number
  /** Pixels up — out of the sag, towards the deck's level. */
  lift: number
  scale: number
  opacity: number
  /** How much of the picture its place on the machine hides — `Seat.crop`. */
  crop?: number
  /** Glide there (a release), fade only (a drag follows the finger), or be there. */
  transition: 'move' | 'fade' | 'none'
  /** How long a `move` takes. A swipe's settle unless a whole blend says otherwise. */
  ms?: number
  /** Its easing — the records' shared arc, where it is travelling with them. */
  ease?: string
  /** Drawn over the deck — a disc on its way into a player that is staying. */
  raised?: boolean
}

/**
 * Where the album arriving sits, when the machine on the deck stays put for it
 * (`SHAPES[style].seat`) — only when it goes on the SAME machine. Undefined when
 * the record is the deck (vinyl already moves just its record) or the machine is
 * changing.
 */
/** How far through a same-album change the record playing is all the way into its sleeve. */
const INTO_SLEEVE_AT = 0.55

/** A record from the album already on the record player — it comes and goes bare, under that sleeve. */
function isSame(style: DeckStyle, onDeck: DeckStyle, albumId: string | undefined, showing: string | undefined): boolean {
  return style === 'vinyl' && onDeck === 'vinyl' && !!albumId && albumId === showing
}

function seatOf(arriving: DeckStyle, onDeck: DeckStyle): Seat | undefined {
  return arriving === onDeck ? SHAPES[arriving]?.seat : undefined
}

/**
 * A neighbour, most of it off the edge of the screen — drawn as what a swipe
 * will bring on: the album alone, or a different machine whole (`Drawn`).
 */
// ⚠️ `forwardRef`, because this is React 18: a plain `ref` prop on a function
// component is dropped with only a console warning — and for a while it was, so
// `measure` never saw the peeks and every swipe travelled a guessed distance.
const Peek = forwardRef<
  HTMLButtonElement,
  {
    album: Album | undefined
    /** The album on the deck's own — drawn as a bare record, not a sleeve. */
    bare?: boolean
    /** Without its machine, which is already on the deck. */
    alone?: boolean
    style: DeckStyle
    side: 'left' | 'right'
    size: number
    /** The deck's size — what a record is drawn at before it is scaled to the peek's. */
    deck: number
    /** Its grooves — as many as its song is long. */
    grooves?: number
    /** The peek's centre, from the top of the box: the deck's, plus the sag. */
    top: number
    motion: PeekMotion
    onClick(): void
  }
>(function Peek({ album, bare, alone, style, side, size, deck, grooves, top, motion, onClick }, ref) {
  const t = useT()
  return (
    <button
      ref={ref}
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      aria-label={
        album
          ? t(side === 'left' ? 'decks.peek_previous' : 'decks.peek_next', { album: shownName(album.title) })
          : t(side === 'left' ? 'common.previous' : 'common.next')
      }
      className="absolute hover:opacity-90 focus-visible:opacity-100 lg:hidden"
      style={rowStyle(side, size, top, motion, style)}
    >
      <Drawn album={album} style={style} deck={deck} shown={size} grooves={grooves} record={bare} alone={alone} crop={motion.crop} cropMove={cropMove(motion)} />
    </button>
  )
})

/**
 * A record queued beyond a peek (see the note at the top of the file): drawn
 * at that peek's place and moved from there exactly as the peek is, but only a
 * picture — it is out of sight unless a finger is bringing it in, so there is
 * never anything to tap.
 */
function Queued({ album, bare, alone, style, side, size, deck, grooves, top, motion }: {
  album: Album | undefined
  bare?: boolean
  alone?: boolean
  style: DeckStyle
  side: 'left' | 'right'
  size: number
  deck: number
  grooves?: number
  top: number
  motion: PeekMotion
}) {
  return (
    <div className="pointer-events-none absolute lg:hidden" style={rowStyle(side, size, top, motion, style)} aria-hidden>
      <Drawn album={album} style={style} deck={deck} shown={size} grooves={grooves} record={bare} alone={alone} crop={motion.crop} cropMove={cropMove(motion)} />
    </div>
  )
}

/** Where a peek, or a record queued beyond one, is drawn — and how it gets there. */
/**
 * How much further out the next record's sleeve sits on the record player, so
 * the words going round the record (`LyricsAround`, 18px out and up to 18px
 * tall) pass in front of the gap rather than over the sleeve (James,
 * 2026-11-02: "Move the next sleeve on the right a little further right so the
 * lyrics don't overlap"). The previous one, on the left, is under the playing
 * record's own sleeve anyway. `measure` reads where the peeks really are, so
 * a swipe still lands each record where the row draws it.
 */
const SLEEVE_CLEAR_PX = 30

/** The crop's glide, on the same curve and clock as the move it belongs to. */
function cropMove(motion: PeekMotion): string | undefined {
  return motion.transition === 'move' ? `${motion.ms ?? 240}ms ${motion.ease ?? 'cubic-bezier(.2,.8,.2,1)'}` : undefined
}

function rowStyle(side: 'left' | 'right', size: number, top: number, motion: PeekMotion, style?: DeckStyle): React.CSSProperties {
  const clear = style === 'vinyl' && side === 'right' ? SLEEVE_CLEAR_PX : 0
  return {
    top,
    width: size,
    height: size,
    transform: `translateY(-50%) translateX(${motion.shift}px) translateY(${motion.lift}px) scale(${motion.scale})`,
    opacity: motion.opacity,
    zIndex: motion.raised ? 10 : undefined,
    transition:
      motion.transition === 'move'
        ? `transform ${motion.ms ?? 240}ms ${motion.ease ?? 'cubic-bezier(.2,.8,.2,1)'}, opacity ${motion.ms ?? 240}ms ease-out`
        : motion.transition === 'fade'
          ? 'opacity 200ms ease-out'
          : 'none',
    // Just under half of it on screen: enough to see WHICH record, and on
    // what, not enough to compete with the one that is playing.
    [side]: -Math.round(size * 0.58) - clear,
  }
}

/**
 * A record as it is drawn beside the deck, `shown` pixels across.
 *
 * ⚠️ VINYL IS THE DECK'S OWN RECORD (`VinylRecord`), drawn at the DECK's size
 * and only then scaled: the record swiped away shrinks by transform, so a peek
 * drawn at its own size would have finer grooves than the record it replaces,
 * and the one arriving would have coarser ones than the record it becomes
 * (James, 2026-09-11: "New disc doesn't have enough lines").
 *
 * ⚠️ PINNED TO THE TOP LEFT, not left in the flow. A button centres its content
 * vertically, so a drawing in the flow sat part-way down a peek before the
 * scale — every peek drew 38px low, and a grown one landed 61px under the
 * record it replaced (James, 2026-09-11: "Record still doesn't end in right
 * position").
 *
 * ⚠️ EVERY OTHER MACHINE IS DRAWN ONE OF TWO WAYS, both by the machine's own
 * code, so what lands is exactly what takes over from it:
 *   - `alone`: the album without its machine, when the same machine is already
 *     on the deck and staying there. A picture (`AlbumSquare`), a disc, a 45,
 *     a reel of tape.
 *   - otherwise the whole machine (`WHOLE`), because the machine is changing —
 *     under `automatic`, a CD player giving way to a phone. In the deck's
 *     proportions, centred on the square the row places it by: the box the deck
 *     draws it in. (The reel's little `Medium` drawings were used for some of
 *     these until 2026-12-27; each grew to the wrong size and jumped — James,
 *     2026-09-17, of the pocket player.)
 */
const WHOLE: Partial<Record<DeckStyle, React.ComponentType<DeckFaceProps>>> = {
  pocket: PocketDeck,
  reel: ReelToReelDeck,
  headphones: HeadphonesDeck,
  cassette: CassetteDeck,
  cd: CdDeck,
  jukebox: JukeboxDeck,
}

function Drawn({
  album, style, deck, shown, grooves, record = false, alone = false, crop = 0, cropMove: move,
}: {
  album: Album | undefined
  style: DeckStyle
  deck: number
  shown: number
  grooves?: number
  /** The record itself, not its sleeve — the one just come on, under the sleeve sliding off it. */
  record?: boolean
  /** Without its machine — see `WHOLE`. */
  alone?: boolean
  /** Hidden at the top and the bottom of a picture on its way to its place — `Seat.crop`. */
  crop?: number
  /** How that glides: its time and curve. */
  cropMove?: string
}) {
  const art = useAlbumArt(album)
  const plugged = usePlugged()
  const hue = album ? fallbackHue(album.id) : 24
  // ⚠️ A RECORD BESIDE THE TURNTABLE IS ITS SLEEVE (James, 2026-11-02: "Side
  // records only show their sleeve album and then on change the sleeve moves
  // to the center and then the sleeve slides out to the left"). Peeks, the
  // records queued beyond them and a crossfade's incoming record are all
  // sleeves; once in the middle the sleeve comes half off its record and stays
  // there, the record playing in it (`HalfSleeve`).
  if (style === 'vinyl' && !record) {
    return (
      <span className="absolute left-0 top-0 block" style={{ width: shown, height: shown }}>
        <Sleeve album={album} />
      </span>
    )
  }
  if (alone && style !== 'vinyl') {
    return (
      <span className="absolute left-0 top-0 block" style={{ width: shown, height: shown }}>
        {style === 'cd' ? (
          <CompactDisc url={art} hue={hue} />
        ) : style === 'jukebox' ? (
          <Single url={art} hue={hue} />
        ) : style === 'reel' ? (
          <SupplyReel url={art} hue={hue} reduced />
        ) : (
          <AlbumSquare
            style={style}
            url={art}
            hue={hue}
            crop={crop}
            transition={move ? `clip-path ${move}, -webkit-clip-path ${move}` : undefined}
          />
        )}
      </span>
    )
  }
  const Whole = WHOLE[style]
  if (Whole) {
    const tall = shown * SHAPES[style].frame.ratio
    return (
      <span className="pointer-events-none absolute left-0 block" style={{ top: (shown - tall) / 2, width: shown, height: tall }}>
        <Whole
          progress={0}
          engaged={false}
          spinning={false}
          plugged={plugged}
          reduced
          url={art}
          hue={hue}
          meter={false}
        />
      </span>
    )
  }
  return (
    <span className="absolute left-0 top-0 block origin-top-left" style={{ width: deck, height: deck, transform: `scale(${shown / deck})` }}>
      <VinylRecord album={album} grooves={grooves} />
    </span>
  )
}
