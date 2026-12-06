import { create } from 'zustand'
import * as audio from '../lib/audio'
import { SLEEP_FADE_SEC, SLEEP_MAX_MIN, sleepGain } from '../lib/sleep'

// The sleep timer's clock — the rules are `lib/sleep.ts`. It ends the music
// when it runs out, fading it over the last minute, and then switches itself
// off. It is not remembered: a timer for tonight is not one for tomorrow.
//
// ⚠️ TWO CLOCKS, BECAUSE THE PHONE IS LOCKED. A sleep timer is used with the
// screen off, and a hidden web view suspends `setInterval` — the lesson of the
// crossfade that never finished while locked (`tickRamps` in `lib/audio.ts`).
// So it is checked on a one-second interval AND on every report from the
// player, which `timeupdate` keeps coming for as long as music plays. Nothing
// needs checking while nothing plays.
//
// ⚠️ …AND IN THE iPHONE APP, A THIRD: THE ENGINE'S. There the page's clocks both
// stop when the phone locks (probe 3), so the native engine is told when the
// timer ends and runs the fade and the stop itself (`audio.setSleepEnd`;
// `setSleepGain` does nothing there). This store's clock still runs for the
// word under the button, and its own stop at the end is a harmless second one.

interface SleepState {
  /** When the music stops, epoch ms — or null, off. */
  endsAt: number | null
  /** The minutes asked for: which preset a tap moves on from. */
  minutes: number | null
  /** Seconds left, for the button's word. Updated as it runs. */
  leftSec: number
  start(minutes: number | null): void
}

let interval: number | null = null

function stopClock(): void {
  if (interval !== null) window.clearInterval(interval)
  interval = null
}

function check(): void {
  const { endsAt } = useSleepStore.getState()
  if (endsAt === null) return
  const leftSec = (endsAt - Date.now()) / 1000
  audio.setSleepGain(sleepGain(leftSec))
  if (leftSec > 0) {
    // A whole second changed — the word under the button moves on.
    if (Math.ceil(leftSec) !== Math.ceil(useSleepStore.getState().leftSec)) useSleepStore.setState({ leftSec })
    return
  }
  // ⚠️ OFF FIRST, THEN THE PAUSE. The pause reports back to the player at
  // once, and that report comes straight back here (`audio.subscribe` below):
  // with the timer still set it paused again, and again, and never got to
  // switch itself off. From then on every song pressed was paused the moment
  // it started (James, 2026-12-06: "When playing a podcast, I can't then play
  // music"; the phone's log had 396 sleep-timer pauses in a second).
  stopClock()
  useSleepStore.setState({ endsAt: null, minutes: null, leftSec: 0 })
  // Full again for whenever play is next pressed — the pause is what ended it.
  audio.setSleepGain(1)
  // ⚠️ ONLY AT THE END ITSELF. Run out long ago (the phone locked; in the
  // iPhone app the engine did the fade and the stop then), the first report
  // after waking is somebody pressing play, and that is not to be undone.
  if (leftSec > -STALE_SEC) audio.pause('sleep timer')
}

/** Ended more than this long ago: already stopped, by the engine or the last report. */
const STALE_SEC = 5

export const useSleepStore = create<SleepState>((set) => ({
  endsAt: null,
  minutes: null,
  leftSec: 0,
  start(minutes) {
    stopClock()
    audio.setSleepGain(1)
    if (minutes === null || minutes <= 0) {
      audio.setSleepEnd(null, SLEEP_FADE_SEC)
      set({ endsAt: null, minutes: null, leftSec: 0 })
      return
    }
    const clamped = Math.min(SLEEP_MAX_MIN, Math.round(minutes))
    const endsAt = Date.now() + clamped * 60_000
    audio.setSleepEnd(endsAt, SLEEP_FADE_SEC)
    set({ endsAt, minutes: clamped, leftSec: clamped * 60 })
    interval = window.setInterval(check, 1000)
  },
}))

// The player's reports — `timeupdate` among them — go on while locked.
audio.subscribe(() => check())
