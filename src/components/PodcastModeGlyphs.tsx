// The podcast player's drawer buttons' icons (2026-12-05), in the drawer's own
// size and stroke, so Tune ▸ Buttons under the song shows them as they look.

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

/** A speedometer: the podcast's playback speed. */
export function SpeedGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden>
      <path d="M3.5 13.5a6.5 6.5 0 1 1 13 0" />
      <path d="m10 12.5 3.2-4" />
    </svg>
  )
}

/** A list with a play mark: Up Next. */
export function UpNextGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden>
      <path d="M3.5 5.5h10M3.5 10h10M3.5 14.5h5" />
      <path d="m12 12.5 4 2.3-4 2.2Z" fill="currentColor" />
    </svg>
  )
}

/** A tick: played. */
export function PlayedGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden>
      <path d="m4.5 10.5 3.6 3.6 7.4-8" />
    </svg>
  )
}
