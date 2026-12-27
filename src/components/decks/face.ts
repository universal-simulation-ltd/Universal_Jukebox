import type { DeckStyle } from '../../stores/settingsStore'
import type { Seat } from '../../lib/transition'
import type { DeckSlide } from './slide'

// What every deck face is handed, and nothing more.
//
// ⚠️ The list is deliberately SHORT and already-derived. A face gets numbers,
// not stores: no `usePlayerStore`, no `useSettingsStore`, no reading the
// ceremony's state for itself. `Deck.tsx` subscribes once and passes the result
// down, so all three faces are pure functions of the same five values and a
// fourth deck cannot quietly invent a rule of its own — which is exactly how
// the vinyl deck once ended up owning the ceremony's timing (see `Deck.tsx`).

export interface DeckFaceProps {
  /**
   * How far through the track, 0 → 1.
   *
   * Already guarded: a track whose duration the browser has not worked out
   * arrives here as 0, never NaN.
   */
  progress: number
  /**
   * Is the pickup on the medium — the arm down, the laser lit, the head against
   * the tape? False during the ceremony's swing and the handover between
   * tracks.
   */
  engaged: boolean
  /** Is the medium moving? True during the ceremony as well as during playback. */
  spinning: boolean
  /** The phone's headphones: in or out (`lib/plug.ts`). Unset, they follow `spinning`. */
  plugged?: boolean
  /** `prefers-reduced-motion`: draw the end state, animate nothing. */
  reduced: boolean
  /** The album art as an object URL, or null when there is none. */
  url: string | null
  /** The per-album fallback hue, for when there is no art. */
  hue: number
  /**
   * A CSS `animation` shorthand for the ALBUM ART on the medium — fading in as
   * a record arrives, out as one leaves — or `undefined`, the usual case.
   *
   * ⚠️ THE ART ONLY; THE MEDIUM STAYS PUT. This was `arrival`, an animation on
   * the whole disc: lowered in from above as the countdown ran. James, having
   * watched it on the phone (2026-09-10): "The record fading upwards transition
   * looks too harsh — just fade the album image on the disc during 2,1". So the
   * record is on the deck the whole time and only its label changes, which is
   * also what makes a change of record read as the SAME machine playing
   * something new.
   *
   * ⚠️ Do NOT merge it into the spin's `animation` — they would share
   * `animation-play-state`, which the spin pauses when the music stops.
   */
  labelFade?: string
  /**
   * The album following a swipe — see `DeckSlide`. The face moves only its
   * medium (the record, the disc, the picture on the screen) and the machine
   * stays. Unset when the machine itself is changing: `Deck` moves it whole.
   */
  slide?: DeckSlide
  /** Grooves on the record — as many as its song is long (`lib/grooves.ts`). */
  grooves?: number
  /**
   * Drawn over the record and UNDER the pickup — the lyrics around the record
   * (James, 2026-09-11: "show them behind the record hand not in front").
   */
  underArm?: import('react').ReactNode
  /**
   * The transport, for a face whose drawing HAS buttons — the pocket player's
   * click wheel (James, 2026-09-16: "allow the user to tap on the controls to
   * pause, forward back a track"). Only the Now Playing deck passes it; the
   * mini player's deck is a picture.
   */
  controls?: DeckControls
  /**
   * Bumped each time an album played in order crosses into side B
   * (`lib/sides.ts`) — the record player turns its record over. 0 = never.
   */
  turn?: number
  /**
   * May the jukebox's tubes meter the music's own audio? False on the podcast
   * player (2026-12-05): the podcast plays through its own player, and the
   * meter's Web Audio graph is a one-way door on the MUSIC's elements
   * (`lib/audioGraph.ts`). The tubes then rest at their own glow.
   */
  meter?: boolean
  /**
   * The record player's sleeve picture, when it is not the record's label: a
   * podcast's show on the sleeve, the episode on the label (2026-12-05).
   */
  sleeveUrl?: string | null
  /**
   * The record player's sleeve and record each travel on their own between
   * this deck and a page's sleeve (`lib/morph.ts`): the sleeve onto the page's
   * cover, the record onto the record behind it (2026-12-05, the podcast
   * player; the whole deck crossfading into a sleeve showed a ghost tonearm).
   */
  morphParts?: boolean
  /** The sleeve is already half off: no slide (arrived by that morph). */
  sleeveSettled?: boolean
  /**
   * Paused on Now Playing: the record goes back into its sleeve, and comes half
   * out again on Play, as the phone pill's does (James, 2026-12-12).
   */
  sleeveIn?: boolean
}

export interface DeckControls {
  playing: boolean
  toggle(): void
  next(): void
  previous(): void
  /**
   * The song's length, and a jump to a share of it — for a face whose pickup
   * can be picked up and moved (the record player's tonearm). 0 while the
   * length is not known, and then the pickup stays where it is.
   */
  durationSec: number
  seek(fraction: number): void
}

/** Where the drifting notes leave from, per deck: roughly, the pickup. */
export interface NotesAnchor {
  right: string
  top: string
}

/**
 * The shape of the frame a face wants.
 *
 * `ratio` is height ÷ width. `size` from `Deck` is always the WIDTH, so a face
 * that is not square (the cassette) shortens its own frame rather than floating
 * inside a square one.
 */
export interface DeckFrame {
  ratio: number
  radius: string
}

/**
 * The well the disc sits in, in the CD player's body: its sides as a share of
 * the body's WIDTH in from each edge, its top as a share of the HEIGHT down.
 * `CdDeck` draws it from these, and `seat` below says where that puts the disc,
 * for a change of disc that leaves the player where it is.
 */
export const CD_WELL = { side: 0.075, top: 0.045 }

const CD_RATIO = 1.1

/** Where the CD sits in a player `ratio` times as tall as it is wide — see `Seat`. */
function wellSeat(ratio: number) {
  const across = 1 - 2 * CD_WELL.side
  return { y: CD_WELL.top * ratio + across / 2 - ratio / 2, scale: across }
}

/**
 * Where the ALBUM is on each machine that shows it as a picture or a spool, in
 * that machine's own drawing units — the box's left, top, width and height.
 *
 * ⚠️ THE FACE DRAWS IT FROM THESE AND `SHAPES[style].seat` IS WORKED OUT FROM
 * THEM, as with `CD_WELL`: on a change of track the machine stays where it is
 * and the album alone slides out and in (James, 2026-12-27: "on the phone …
 * just have the album that moves onto the screen into the perfect position
 * instead of having a different phone every time"). Two copies of a number here
 * is an album that lands beside its place and jumps.
 *
 * `radius` is the corners, as a share of the box's width.
 */
export const ALBUM_BOX = {
  headphones: { of: [100, 150], x: 31, y: 10, w: 38, h: 38, radius: 0.066 },
  pocket: { of: [100, 140], x: 10, y: 10, w: 80, h: 52, radius: 0.0375 },
  cassette: { of: [100, 66], x: 7, y: 5, w: 86, h: 22, radius: 0.023 },
  /** The supply reel, flange and all. */
  reel: { of: [100, 90], x: 3.5, y: 2.5, w: 45, h: 45, radius: 0.5 },
} as const

export type BoxedStyle = keyof typeof ALBUM_BOX

/** The seat an `ALBUM_BOX` makes: a square as wide as the box, cropped to its height. */
function boxSeat(style: BoxedStyle): Seat {
  const { of: [W, H], x, y, w, h } = ALBUM_BOX[style]
  return { x: (x + w / 2 - W / 2) / W, y: (y + h / 2 - H / 2) / W, scale: w / W, crop: (1 - h / w) / 2 }
}

/**
 * The jukebox's window (sides as a share of the width, top of the height) and
 * how far inside it the record sits. `JukeboxDeck` draws from these.
 */
export const JUKEBOX_WINDOW = { side: 0.15, top: 0.1, inset: 0.07 }

const JUKEBOX_RATIO = 1.24

function windowSeat(): Seat {
  const across = 1 - 2 * JUKEBOX_WINDOW.side
  return { y: JUKEBOX_WINDOW.top * JUKEBOX_RATIO + across / 2 - JUKEBOX_RATIO / 2, scale: across * (1 - 2 * JUKEBOX_WINDOW.inset) }
}

/**
 * Each deck's frame, and where its pickup is.
 *
 * ⚠️ Here rather than beside each face because a module that exports a
 * component AND a constant object breaks React Fast Refresh — the same reason
 * `usePrefersReducedMotion` is not in `Deck.tsx`, and eslint's
 * `react-refresh/only-export-components` says so out loud.
 *
 * ⚠️ Keyed by `DeckStyle`, so adding a medium to that union fails to compile
 * until it has a shape here AND a face in `Deck.tsx`'s table. A stored setting
 * that renders nothing looks exactly like a broken player.
 *
 * ⚠️ `radius` IS READ AS WELL AS PAINTED (2026-09-15): the lyrics round the
 * machine follow the outline it describes (`lib/outline.ts`, handed down by
 * `Deck` in `DeckOutlineContext`). Keep it the machine's real outline, and keep
 * to the part of the `border-radius` syntax `cornerRadii` reads — px or %, one
 * to four values, one optional `/`.
 */
export const SHAPES: Record<
  DeckStyle,
  {
    frame: DeckFrame
    notes: NotesAnchor
    /**
     * Where the medium sits when only it changes and the machine stays —
     * its centre's drop below the frame's middle and its size, both as a share
     * of the frame's WIDTH (`Seat` in `lib/transition.ts`). Every machine has
     * one but the turntable, whose record IS its deck.
     */
    seat?: Seat
  }
> = {
  // A record fills its square, and it is round. The notes drift off the
  // headshell, which sits low and right.
  vinyl: { frame: { ratio: 1, radius: '50%' }, notes: { right: '4%', top: '58%' } },
  // ⚠️ A PORTABLE PLAYER, not a bare disc — so a rounded rectangle, slightly
  // taller than wide to leave room for the control strip along the bottom, and
  // NOT the `50%` circle this was until 2026-09-09. The radius here is what the
  // focus ring and the hover target take their shape from, so a circle around a
  // square body would put the ring nowhere near the object being aimed at. Its
  // notes leave the lid, upper right.
  // The disc sits in its well (`CD_WELL`), above the middle of the body.
  cd: { frame: { ratio: CD_RATIO, radius: '16%' }, notes: { right: '10%', top: '58%' }, seat: wellSeat(CD_RATIO) },
  // ⚠️ A shell is LANDSCAPE, so this frame is shorter than the size it is given
  // — the ratio is the frame's, not a margin inside a square one. A square
  // frame with a cassette floating in the middle puts the focus ring and the
  // hover target a long way from the thing you are aiming at, and leaves a hole
  // above and below the deck that nothing fills. Its notes leave the tape head,
  // low and centre.
  cassette: { frame: { ratio: 0.66, radius: '14px' }, notes: { right: '40%', top: '80%' }, seat: boxSeat('cassette') },
  // The reel-to-reel is the deck standing up — 100 × 90 in `ReelToReelDeck`'s
  // own drawing, so a little shorter than it is wide, with the faceplate's
  // corners (4 across, which is 4.44 of its 90 down). Its notes leave the
  // heads, in the middle of the tape path.
  //
  // The supply reel is what comes off and goes on, with the album on its hub;
  // the take-up reel is the machine's own and stays.
  reel: { frame: { ratio: 0.9, radius: '4% / 4.44%' }, notes: { right: '46%', top: '56%' }, seat: boxSeat('reel') },
  // ⚠️ A CABINET, so this is the one frame that is TALLER than it is wide, and
  // the radius is an ARCH — two radii per corner, because a jukebox dome is
  // wider than it is tall and the single-value form would give it a circle.
  // The focus ring and the hover target take their shape from this string, so
  // it has to be the cabinet's outline and not an approximation of it.
  //
  // ⚠️ 1.24 is not free choice: the glass window is `aspect-square` at 70% of
  // the WIDTH (see `WINDOW` in `JukeboxDeck.tsx`), which eats 70/124 of the
  // height, and the selection panel and grille below it need the rest. Make the
  // cabinet squarer and the grille slides off the bottom edge.
  jukebox: {
    frame: { ratio: JUKEBOX_RATIO, radius: '46% 46% 10% 10% / 30% 30% 7% 7%' },
    notes: { right: '12%', top: '44%' },
    seat: windowSeat(),
  },
  // A pocket player is PORTRAIT — the 100 × 140 of `PocketDeck`'s own drawing —
  // and its corners are the body's. Its notes leave the screen, upper right.
  pocket: { frame: { ratio: 1.4, radius: '12% / 8.6%' }, notes: { right: '10%', top: '22%' }, seat: boxSeat('pocket') },
  // The phone and its earphones (`HeadphonesDeck`, 100 × 150). The outline is
  // the phone's width over the whole drawing, so the ring and the lyrics hug
  // a tall rounded shape; the notes leave the phone's top right.
  headphones: { frame: { ratio: 1.5, radius: '14% / 9.3%' }, notes: { right: '20%', top: '8%' }, seat: boxSeat('headphones') },
}
