// The lyrics fade while the song is paused and come back when it plays
// (James, 2026-12-12: "When paused a track make the lyrics a bit faded out
// until they resume"). Round the record (`LyricsAround`) and on the sheet
// (`Lyrics`).
import type { CSSProperties } from 'react'

/** How far the words fade while the song is paused. */
const PAUSED_OPACITY = 0.4

/** Full while playing, faded while paused, eased either way. */
export function pausedFade(playing: boolean): CSSProperties {
  return { opacity: playing ? 1 : PAUSED_OPACITY, transition: 'opacity 450ms ease' }
}
