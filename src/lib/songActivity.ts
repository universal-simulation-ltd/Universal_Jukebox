// When the player last changed song, so background work can stand aside
// while a change-over is in flight (James, 2026-12-12: the time stayed on the
// old song's after a swipe while the lyrics pass asked iOS about every song,
// some 16 a second, `lib/lyricsPresence.ts`).

let lastChange = 0

/** Called on every load or crossfade. */
export function noteSongChange(): void {
  lastChange = Date.now()
}

/** Milliseconds since the last song change (a large number if never). */
export function sinceSongChange(): number {
  return lastChange === 0 ? Number.MAX_SAFE_INTEGER : Date.now() - lastChange
}
