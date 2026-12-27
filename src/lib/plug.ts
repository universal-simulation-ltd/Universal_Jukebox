import { create } from 'zustand'
import { currentTrack, usePlayerStore } from '../stores/playerStore'

// Whether the headphones are in the phone (`HeadphonesDeck`).
//
// ⚠️ A CHANGE OF SONG NEVER MOVES THE PLUG (James, 2026-12-27: "they should
// stay where they were plugged in or not"). It followed `spinning`, which is
// also true for the countdown: a swipe while paused plugged it in two seconds
// before any music, and it fell out and went back in as the song started. So:
//   - in, the moment music plays, and not before;
//   - out, when the music stops — but not for the silence between two songs,
//     while the next one is loading, counted down to, or handed over to.
//
// One answer for the whole app, so a phone sliding in (`DeckSwiper`) and the
// one on the deck (`Deck`) always agree.

/** Silence this soon after a change of song belongs to the change. */
export const CHANGE_GRACE_MS = 400
/** A song still not playing this long after the change is a stop, whatever it says. */
export const CHANGE_LIMIT_MS = 10_000

export interface PlugFacts {
  playing: boolean
  /** Counting down, or the pickup is between two songs. */
  between: boolean
  loading: boolean
  /** Since the song last changed. */
  sinceChangeMs: number
}

export function plugAfter(plugged: boolean, { playing, between, loading, sinceChangeMs }: PlugFacts): boolean {
  if (playing) return true
  if (!plugged) return false
  return between || sinceChangeMs < CHANGE_GRACE_MS || (loading && sinceChangeMs < CHANGE_LIMIT_MS)
}

const usePlug = create<{ plugged: boolean }>(() => ({ plugged: usePlayerStore.getState().playing }))

let song = currentTrack(usePlayerStore.getState())?.id
let changedAt = -Infinity
let timer: ReturnType<typeof setTimeout> | null = null

function follow(): void {
  const s = usePlayerStore.getState()
  const id = currentTrack(s)?.id
  if (id !== song) {
    song = id
    changedAt = Date.now()
  }
  const sinceChangeMs = Date.now() - changedAt
  const was = usePlug.getState().plugged
  const plugged = plugAfter(was, { playing: s.playing, between: s.ceremony || s.handover, loading: s.loading, sinceChangeMs })
  if (plugged !== was) usePlug.setState({ plugged })
  if (timer !== null) clearTimeout(timer)
  // Held in through a silence: look again when the time allowed for it is up.
  const wait = (sinceChangeMs < CHANGE_GRACE_MS ? CHANGE_GRACE_MS : CHANGE_LIMIT_MS) - sinceChangeMs
  timer = plugged && !s.playing && wait > 0 ? setTimeout(follow, wait) : null
}
usePlayerStore.subscribe(follow)

/** Are the headphones in? For the music's phone; the podcast's follows its own player. */
export const usePlugged = () => usePlug((s) => s.plugged)
