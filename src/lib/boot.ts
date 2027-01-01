import { useEffect, useState } from 'react'
import { isNativeShell } from './nativeFile'

// Opening on NOTHING, on purpose.
//
// The library lives in IndexedDB, and reading it back is asynchronous — so for
// the first few hundred milliseconds of every visit `libraryStore.status` is
// `'loading'`, which the app used to render as `hasLibrary === false`, i.e. the
// LANDING PAGE. Somebody with a library therefore saw "Plays your whole music
// library — Scan my music folder" flash up and vanish on every single open, as
// though the app had forgotten their music and then remembered it. Measured at
// ~400ms of front door on a 6×-throttled desktop before the shelves arrived
// (2026-09-12); a phone cold-starting the WebView is worse.
//
// The fix is the same one `isNativeShell()` uses one level down (see
// `lib/nativeFile.ts`, "instead of flashing 'choose a folder'"): do not render a
// screen you already know might be the wrong one. Here there is nothing to
// render synchronously in its place — whether there is a library is precisely
// what we are waiting to find out — so the app renders NOTHING and the page
// keeps the ground colour `index.css` puts on `<html>`. One paint, the finished
// app, no front door in between.
//
// A read that takes longer than a blink gets a turning record (`BootRecord`)
// rather than more blank — and never the front door, until the read is known
// to have come back empty or has been given up on.
//
// ⚠️ The ground colour is only right from the first paint because `index.html`
// puts the theme class on `<html>` during head parsing. Read the note there
// before touching either.

/**
 * How long the page stays blank before the turning record takes over.
 *
 * A healthy read is back well inside this (a 5,000-track library in tens of
 * milliseconds on a desktop), so most opens still go from the ground colour
 * straight to the finished app, with no loading screen flashed in between.
 */
export const BOOT_BLANK_MS = 600

/**
 * How long the library is waited for before the app is shown regardless.
 *
 * ⚠️ THIS IS NOT BELT AND BRACES, and deleting it turns a slow read into a dead
 * app. `hydrate()` cannot reject (see the store), but "cannot reject" is not
 * "always settles": `indexedDB.open` is documented to hang without firing any
 * event at all in Safari private windows and after an eviction, and `library.ts`
 * already resolves-rather-than-rejects precisely because a music player must
 * work when storage does not. Before this gate existed, a database that never
 * opened cost the user nothing — they got the landing page and could pick a
 * folder. Without this, they would get a turning record forever.
 *
 * ⚠️ It was 2.5s, with a blank page all the way, and that was too short for a
 * phone: a cold launch of the iPhone app with a big library (every album's
 * cover is a Blob in the same read) could pass it, and the welcome screen then
 * showed until the library arrived (James, 2027-01-01: "When cold launching
 * jukebox I see this for a moment"). The wait is now long, and has the record
 * on screen (`BootRecord`) so it does not look dead.
 */
export const BOOT_MAX_MS = 15000

/**
 * The same, on the website and the desktop app: the 2.5s it always was.
 *
 * The long wait is for the phone apps, whose storage is the app's own and
 * whose cold start is the slow one. A browser is where the database can hang
 * for good (a Safari private window), and 15s of record on every visit there
 * would be a worse trade than the front door after 2.5s.
 */
export const BOOT_MAX_WEB_MS = 2500

/**
 * - `blank`: render nothing; the page keeps its ground colour.
 * - `waiting`: still reading, and long enough that it should say so.
 * - `open`: show the app — the library is back, or was given up on.
 */
export type BootPhase = 'blank' | 'waiting' | 'open'

/** The phase for a read that has (or has not) finished, `elapsedMs` after mount. */
export function bootPhase(hydrating: boolean, elapsedMs: number, maxMs: number = BOOT_MAX_MS): BootPhase {
  if (!hydrating || elapsedMs >= maxMs) return 'open'
  return elapsedMs >= BOOT_BLANK_MS ? 'waiting' : 'blank'
}

/**
 * What to show while the stored library is being read.
 *
 * Pass `libraryStore.status === 'loading'`. Goes to `open` the moment the
 * library is back — or after `BOOT_MAX_MS` (`BOOT_MAX_WEB_MS` outside the
 * phone apps), whichever comes first, and never
 * leaves it again for the life of the page.
 */
export function useBoot(hydrating: boolean): BootPhase {
  const [elapsed, setElapsed] = useState(0)
  const max = isNativeShell() ? BOOT_MAX_MS : BOOT_MAX_WEB_MS
  useEffect(() => {
    if (!hydrating) return
    const timers = [BOOT_BLANK_MS, max].map((ms) => window.setTimeout(() => setElapsed(ms), ms))
    return () => timers.forEach((timer) => window.clearTimeout(timer))
    // Once, from mount: `hydrating` only ever goes from true to false.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return bootPhase(hydrating, elapsed, max)
}
