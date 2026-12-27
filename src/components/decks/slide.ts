import { createContext } from 'react'

/**
 * Where the record on the deck is during a swipe or a record crossfade
 * (`DeckSwiper`), for the face to follow. James, 2026-09-11: "On the swipe to
 * change track on animated view have the prev or next track swipe in at same
 * time. On the vinyl the needle could stay and just the records move."
 *
 * Only the ceremonial deck reads it. The face moves just its album — the
 * record, the disc, the picture on the phone's screen — and the machine stays
 * where it is; only a change of MACHINE is moved whole, by `Deck` (`discOnly`).
 *
 * ⚠️ THE RECORDS TRAVEL ON AN ARC, like records on a wheel (James, 2026-09-11:
 * "the right record needs to follow an arc so it ends up where the current
 * track was, not below it, equally for now track exiting left"). A record at
 * the side sits a little LOWER and smaller; the one leaving sinks as it goes,
 * the one arriving rises as it comes. Across and down move on SEPARATE curves
 * — two nested layers, `slideOuter` and `slideInner` — and that is what bends a
 * transition's straight line into an arc.
 */
export interface DeckSlide {
  /** Pixels across — the finger's travel, then the end of the move. */
  x: number
  /** Pixels down — a record sinks as it goes to the side. */
  y: number
  /** 1 on the deck, a peek's size at the side. */
  scale: number
  /** The record fades as it leaves. */
  opacity: number
  /** Transition to the new value (a release), or follow exactly (a drag). */
  animate: boolean
  /** How long that transition takes — a swipe's settle, or a whole crossfade. */
  ms?: number
  /**
   * The pickup is OFF — the needle lifted, the laser out, the head back — from
   * the moment a swipe commits until the record that came in is on the deck
   * (James, 2026-09-11: "as you're swiping ... move the needle off so there's
   * no jump when the next one lands"). Left down, the arm hovered over a bare
   * platter, then lifted and dropped again as the new record landed.
   */
  lifted?: boolean
  /**
   * A stand-in is covering the deck (the record that came in, held in the
   * middle). The deck's own record waits unturned beneath it, so that when the
   * stand-in goes the two are at the same angle — the new record starts upright.
   */
  holding?: boolean
  /**
   * How far the deck's own record has gone from the deck, 0 → 1 (a peek's
   * place, or further) — for what is drawn round it to fade as it goes
   * (`LyricsAround`).
   */
  away?: number
  /**
   * The machine stays and only its album moves: a change between two albums on
   * the same machine. Every machine since 2026-12-27; first the CD player (James, 2026-09-15: "on a track change from cd player to
   * cd player, the player should stay where it is whilst the cd moves out and
   * in"). The vinyl deck always works this way. Off, every other machine moves
   * whole, which is right when the machine itself is changing.
   */
  discOnly?: boolean
  /**
   * When the record on the deck arrived by a swipe or a crossfade — the time
   * its sleeve began sliding half off it (`HalfSleeve`), so the deck's sleeve
   * and the stand-in's run as one. Unset: the sleeve slides from when it is drawn.
   */
  sleeveAt?: number
  /**
   * The record going on next (or the one arriving) is from the same album: its
   * sleeve stays where it is, the record playing slides into it, and the one
   * coming slides in under it, bare (`VinylDeck`, `DeckSwiper`).
   */
  sameSleeve?: boolean
}

export const DeckSlideContext = createContext<DeckSlide | null>(null)

/** Across: the same easing for every record. */
export const ARC_ACROSS = 'cubic-bezier(.45,0,.55,1)'
/** Down, LEAVING: level at first, then sinking — the far side of the wheel. */
export const ARC_SINK = 'cubic-bezier(.55,0,1,.45)'
/** Up, ARRIVING: rising at once, then level — the near side of the wheel. */
export const ARC_RISE = 'cubic-bezier(0,.55,.45,1)'

/** The outer layer: across, and the fade. */
export function slideOuter(slide: DeckSlide): React.CSSProperties {
  const ms = slide.ms ?? 240
  return {
    transform: slide.x ? `translateX(${slide.x}px)` : undefined,
    opacity: slide.opacity,
    transition: slide.animate ? `transform ${ms}ms ${ARC_ACROSS}, opacity ${ms}ms ease-out` : 'none',
  }
}

/** The inner layer: down, and the size — on its own curve. */
export function slideInner(slide: DeckSlide): React.CSSProperties {
  const ms = slide.ms ?? 240
  return {
    transform: slide.y || slide.scale !== 1 ? `translateY(${slide.y}px) scale(${slide.scale})` : undefined,
    transition: slide.animate ? `transform ${ms}ms ${ARC_SINK}` : 'none',
  }
}
