// Now Playing ↔ the playing album, as one movement (James, 2026-11-23: "make
// going from Now Playing to the playing song's album view a smooth, animated
// transition, so the album view grows out of Now Playing instead of jumping to
// a new screen … it should play back the other way when you go back").
//
// The View Transitions API: the browser photographs the page, React draws the
// new screen inside `startViewTransition`, and the two photographs are blended.
// One element on each side carries `data-morph="sleeve"`: the machine on Now
// Playing (`Deck`) and the album page's cover (`AlbumView`, the phone's
// `AlbumScreen`). Named `jb-sleeve` for the length of the change only
// (`index.css`, `html.jb-morph`), they become ONE thing in the blend, so the
// record travels up into the album's header and the page grows round it. Back
// to Now Playing is the same blend with the two ends swapped: the header
// shrinks back down onto the deck.
//
// ⚠️ ONLY between Now Playing and the album that is PLAYING, and only when the
// app moved the screen itself (a tap: the album's name, the deck, the cover,
// the mini player). Not on the edge swipe back: WKWebView draws its own slide
// for that, and two animations at once look broken (`appMovedRecently`).
//
// ⚠️ Reduced motion: no blend at all, the screen just changes (BRANDING.md →
// Motion). And where the API is missing (Firefox before 144, old WebViews) the
// screen changes as it always did.

import { flushSync } from 'react-dom'
import { appMovedRecently, forgetAppMove, type Route } from './route'
import { currentTrack, usePlayerStore } from '../stores/playerStore'
import { usePodcastStore } from '../stores/podcastStore'
import { showId } from './podcasts/rss'

export type MorphWay = 'open' | 'close'

/** Which way the sleeve travels between these two screens, if it does. Pure. */
export function morphWay(from: Route, to: Route, playingAlbumId: string | undefined, playingShowId?: string): MorphWay | null {
  if (playingAlbumId) {
    if (from.view === 'playing' && to.view === 'album' && to.albumId === playingAlbumId) return 'open'
    if (from.view === 'album' && from.albumId === playingAlbumId && to.view === 'playing') return 'close'
  }
  // The same between the podcast player and the page of the show it is
  // playing (James, 2026-12-05: "follow the same pattern as the music"): the
  // show's sleeve travels down onto the deck, and back up.
  if (playingShowId) {
    const player = (r: Route) => r.view === 'podcasts' && r.pod === 'playing'
    const show = (r: Route) => r.view === 'podcasts' && r.pod === 'show' && r.showId === playingShowId
    if (player(from) && show(to)) return 'open'
    if (show(from) && player(to)) return 'close'
  }
  return null
}

/** The show of the episode in the podcast player, as its page's id. */
function playingShow(): string | undefined {
  const feedUrl = usePodcastStore.getState().lib.current?.feedUrl
  return feedUrl ? showId(feedUrl) : undefined
}

let morphs = 0
/** The sleeve's journey, as `index.css` times it. */
const MORPH_MS = 520

const sameRoute = (a: Route, b: Route) => JSON.stringify(a) === JSON.stringify(b)

type ViewTransitionDoc = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void>; skipTransition: () => void }
}

function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Put `next` on screen, as a morph when it is one. `shown` holds the route on
 * screen now (the `useRoute` hooks keep it); `set` is their state setter.
 */
export function showRoute(shown: { current: Route }, next: Route, set: (route: Route) => void): void {
  const from = shown.current
  // popstate, hashchange and our own event can all announce one change.
  if (sameRoute(from, next)) return
  shown.current = next
  const byApp = appMovedRecently()
  forgetAppMove()
  if (!byApp) {
    set(next)
    return
  }
  // ⚠️ Playing an album from its own cover goes to Now Playing BEFORE the
  // queue changes (`playTracks` calls `showTheDeck` first), so at this moment
  // that album isn't the one playing yet. Asked again a microtask later, once
  // the queue is in, it is, and the cover travels down onto its own record.
  const toAPlayer = (from.view === 'album' && next.view === 'playing') || (from.view === 'podcasts' && from.pod === 'show' && next.view === 'podcasts' && next.pod === 'playing')
  if (toAPlayer) queueMicrotask(() => {
    // Unless something else went on screen in the meantime.
    if (shown.current === next) morphTo(from, next, set)
  })
  else morphTo(from, next, set)
}

function morphTo(from: Route, next: Route, set: (route: Route) => void): void {
  const doc = document as ViewTransitionDoc
  const way = morphWay(from, next, currentTrack(usePlayerStore.getState())?.albumId, playingShow())
  if (!way || typeof doc.startViewTransition !== 'function' || reducedMotion() || document.hidden) {
    set(next)
    return
  }
  const root = document.documentElement
  // ⚠️ A sleeve mostly out of sight doesn't travel (James, 2026-12-05: "when
  // scrolled down the album slides in from the top, it looks strange, it
  // should just fade in or appear in place"). Scrolled down a show's episodes,
  // its header is above the screen; unnamed, the deck it would have flown onto
  // just fades in with the page. Measured on the screen being left.
  const off = offScreenParts()
  // A second tap mid-morph skips the first to its end; only the newest morph
  // may take the classes off again.
  const mine = ++morphs
  root.classList.remove('jb-morph-open', 'jb-morph-close')
  root.classList.add('jb-morph', `jb-morph-${way}`)
  try {
    const transition = doc.startViewTransition(() => {
      flushSync(() => set(next))
    })
    // ⚠️ While a morph runs the page takes no taps, and it waits for a frame
    // to be painted. A web view that has stopped painting (put away mid-tap)
    // would hold it, and the app, frozen. Long after it should have ended, it
    // is skipped to its end: the new screen, as if there had been no morph.
    const stuck = window.setTimeout(() => transition.skipTransition(), MORPH_MS + 1000)
    const done = () => {
      window.clearTimeout(stuck)
      for (const el of off) el.removeAttribute('data-morph-off')
      if (mine === morphs) root.classList.remove('jb-morph', 'jb-morph-open', 'jb-morph-close')
    }
    transition.finished.then(done, done)
  } catch {
    for (const el of off) el.removeAttribute('data-morph-off')
    root.classList.remove('jb-morph', 'jb-morph-open', 'jb-morph-close')
    set(next)
  }
}

/**
 * The travelling parts (`data-morph`) less than half in view, below the top
 * bar and above the bottom of the screen, marked `data-morph-off` so they get
 * no `view-transition-name` (`index.css`) and their partners fade in in place.
 */
function offScreenParts(): Element[] {
  const top = document.querySelector('.jx-top')?.getBoundingClientRect().bottom ?? 0
  const bottom = window.innerHeight
  const off: Element[] = []
  for (const el of document.querySelectorAll('[data-morph]')) {
    const r = el.getBoundingClientRect()
    const seen = Math.max(0, Math.min(r.bottom, bottom) - Math.max(r.top, top))
    if (r.height > 0 && seen < r.height / 2) {
      el.setAttribute('data-morph-off', '')
      off.push(el)
    }
  }
  return off
}
