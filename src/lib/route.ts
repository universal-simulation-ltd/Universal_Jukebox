// Routing, such as it is: which view is on screen, and which album is open.
//
// Held in the URL hash rather than the path. The app is served from a Workers
// static-assets Worker with an SPA fallback, so a path would work — but the
// hash costs nothing, survives the portal's `/jukebox` prefix without any of
// this file needing to know about it, and makes an album a link somebody can
// send to themselves. `Universal_Video/src/lib/route.ts` is the same shape.

export type View = 'albums' | 'artists' | 'tracks' | 'jukebox' | 'mix' | 'podcasts' | 'audiobooks' | 'album' | 'artist' | 'playing' | 'queue' | 'about' | 'settings' | 'tidy' | 'help'

export interface Route {
  view: View
  /** The album id, when `view` is 'album'. */
  albumId?: string
  /** The artist's name, when `view` is 'artist'. */
  artist?: string
  /**
   * The artist's page as ONE LIST of every song of theirs, rather than their
   * albums (James, 2026-09-30: "show a track list of all songs of that artist
   * (not the album view)") — `#/artist/<name>/songs`, from "All songs by …".
   */
  songs?: boolean
  /**
   * A genre opened from the genre list, when `view` is 'artists', 'albums' or
   * 'tracks' — the tab shows only what is in it (`libraryInGenre`). Kept as the
   * tabs change, so Artists / Albums / Tracks all look inside the same genre.
   */
  genre?: string
  /**
   * True when the hash named no view at all — the app's front door.
   *
   * ⚠️ `view` is still filled in ('albums') so every caller can read it without
   * a special case. This flag exists so the STARRED tab can take over home
   * without hijacking an explicit `#/albums`: somebody who has starred Tracks
   * should still get albums when they press the Albums tab, and the only thing
   * that tells those two apart is whether a view was named.
   */
  home?: boolean
  /**
   * One knowledge-base article, when `view` is 'help' — `#/help/<id>`. The
   * phone shows the knowledge base as pages of its own, not the website's
   * dialog (James, 2026-10-11: "more like its native mobile as opposed to a
   * popup"). Without it, 'help' is the list of articles.
   */
  article?: string
  /**
   * A page of the Podcasts tab (phone app), when `view` is 'podcasts':
   * `#/podcasts/show/<id>`, `/find`, `/upnext`, `/downloads`, `/playing`.
   * Without it, the tab itself.
   */
  pod?: PodcastPage
  /** The show's id (`showId`), when `pod` is 'show'. */
  showId?: string
  /**
   * A book's page in the Audiobooks tab (phone app, 2026-12-18), when `view`
   * is 'audiobooks': `#/audiobooks/book/<id>`. Without it, the tab itself.
   */
  book?: string
}

export type PodcastPage = 'show' | 'find' | 'upnext' | 'downloads' | 'playing'
const POD_PAGES: readonly PodcastPage[] = ['find', 'upnext', 'downloads', 'playing']

/**
 * ⚠️ Our own `pushState` does NOT fire `popstate`. Miss this event and the URL
 * and the screen disagree — which is worse than having no routing at all, since
 * the back button then appears to skip a step.
 */
export const NAVIGATED = 'jukebox:navigated'

export function currentRoute(): Route {
  return routeFromHash(typeof location === 'undefined' ? '' : location.hash)
}

/** A hash — `#/album/x`, `#/tracks`, `''` — as a route. Pure. */
export function routeFromHash(rawHash: string): Route {
  const hash = rawHash.replace(/^#\/?/, '')
  if (hash.startsWith('album/')) {
    // The id is encoded because an album key is "artist album" — it contains
    // spaces, and anything else a tag happens to hold.
    return { view: 'album', albumId: safeDecode(hash.slice('album/'.length)) }
  }
  if (hash.startsWith('artist/')) {
    // The name is encoded, so a `/` in it is `%2F` and `/songs` can only be ours.
    const rest = hash.slice('artist/'.length)
    if (rest.endsWith('/songs')) return { view: 'artist', artist: safeDecode(rest.slice(0, -'/songs'.length)), songs: true }
    return { view: 'artist', artist: safeDecode(rest) }
  }
  if (hash === 'help') return { view: 'help' }
  if (hash.startsWith('help/')) return { view: 'help', article: safeDecode(hash.slice('help/'.length)) }
  const inGenre = /^(albums|artists|tracks)\/genre\/(.+)$/.exec(hash)
  if (inGenre) return { view: inGenre[1] as 'albums' | 'artists' | 'tracks', genre: safeDecode(inGenre[2]) }
  if (hash === 'albums') return { view: 'albums' }
  if (hash === 'artists') return { view: 'artists' }
  if (hash === 'tracks') return { view: 'tracks' }
  if (hash === 'jukebox') return { view: 'jukebox' }
  if (hash === 'mix') return { view: 'mix' }
  if (hash === 'podcasts') return { view: 'podcasts' }
  if (hash === 'audiobooks') return { view: 'audiobooks' }
  if (hash.startsWith('audiobooks/book/')) return { view: 'audiobooks', book: safeDecode(hash.slice('audiobooks/book/'.length)) }
  if (hash.startsWith('podcasts/show/')) return { view: 'podcasts', pod: 'show', showId: safeDecode(hash.slice('podcasts/show/'.length)) }
  if (hash.startsWith('podcasts/')) {
    const page = hash.slice('podcasts/'.length) as PodcastPage
    if (POD_PAGES.includes(page)) return { view: 'podcasts', pod: page }
    return { view: 'podcasts' }
  }
  if (hash === 'playing') return { view: 'playing' }
  if (hash === 'queue') return { view: 'queue' }
  if (hash === 'about') return { view: 'about' }
  if (hash === 'settings') return { view: 'settings' }
  if (hash === 'tidy') return { view: 'tidy' }
  // No view named — the front door, and whatever the user starred wins here.
  return { view: 'albums', home: true }
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    // A hand-edited URL with a stray % is a bad album id, not an exception.
    return text
  }
}

/** The tabs a genre can be opened in. */
const GENRE_VIEWS = new Set<View>(['albums', 'artists', 'tracks'])

export function navigate(route: Route): void {
  const hash =
    route.view === 'album' && route.albumId
      ? `#/album/${encodeURIComponent(route.albumId)}`
      : route.view === 'artist' && route.artist
        ? `#/artist/${encodeURIComponent(route.artist)}${route.songs ? '/songs' : ''}`
        : route.view === 'help' && route.article
          ? `#/help/${encodeURIComponent(route.article)}`
          : route.view === 'audiobooks' && route.book
            ? `#/audiobooks/book/${encodeURIComponent(route.book)}`
          : route.view === 'podcasts' && route.pod
            ? route.pod === 'show'
              ? `#/podcasts/show/${encodeURIComponent(route.showId ?? '')}`
              : `#/podcasts/${route.pod}`
          : route.genre && GENRE_VIEWS.has(route.view)
          ? `#/${route.view}/genre/${encodeURIComponent(route.genre)}`
          : `#/${route.view}`
  go(hash)
}

/**
 * The front door — the library, showing whichever tab the user starred.
 *
 * ⚠️ Not the same as `navigate({ view: 'albums' })`, and the difference is the
 * whole of the starred-tab feature. This clears the hash, so the app picks the
 * starred tab; that names albums out loud, so the Albums tab keeps working for
 * somebody who starred Tracks. Every "back to your library" is a way HOME and
 * therefore belongs here.
 */
export function goHome(): void {
  go('#/')
}

// ── Back goes UP a level, not back in time ───────────────────────────────────
//
// ⚠️ James, 2026-09-10: "The back swipe should go back a stage, not necessarily
// previous page e.g library -> album -> now playing -> album should then go to
// library NOT now playing."
//
// The iPhone's edge swipe is WKWebView's own back gesture, and like a
// browser's Back button it walks HISTORY — which is chronological. So instead of
// teaching the gesture about the app, the history is kept SHAPED LIKE THE APP:
// at any moment it holds exactly one entry per level you are standing below —
// the library, then (if you went down) an album or a settings page, then Now
// Playing. Going somewhere that belongs at a level you are already standing at
// or above does not push; it steps back to that level first and replaces it.
// A swipe, the browser button, and `history.back()` are then all "up a level",
// with no code of their own.
//
//   library → album A → Now Playing → album A   is one step BACK, to album A
//   library → album A → Now Playing → album B   steps back to the library,
//                                                then opens album B on top of it
//   Albums → Artists → Tracks (tabs)            REPLACE each other: a tab is the
//                                                same level seen differently

/**
 * 0 the library (any tab), 1 a page off it, 2 Now Playing, 3 its queue — and an artist's
 * page at 0.5, BETWEEN the library and an album. "All albums by …" from an
 * album is UP (back from the artist is the library, not the album you left),
 * and an album opened from the artist's page comes back to it.
 *
 * A genre opened from the genre list is 0.25: below the library (back is the
 * genre list), above an artist or album opened from inside it (back from those
 * is the genre), and its three tabs replace each other as the library's do.
 */
export type Level = number

export function levelOf(hash: string): Level {
  const { view, genre, article, pod } = routeFromHash(hash)
  if (view === 'playing') return 2
  // The Podcasts tab's pages: a show, Find, Downloads off the tab; Up Next a
  // little above them; the podcast player above everything there, as Now
  // Playing is.
  if (view === 'podcasts' && pod) return pod === 'playing' ? 2 : pod === 'upnext' ? 1.1 : 1
  // The queue is a page off Now Playing (the phone app: tap the record), so
  // back from it is the record.
  if (view === 'queue') return 3
  // The knowledge base is a page off Tune (1.25, so back from it is Tune, not
  // the library); an article is a page off that.
  if (view === 'help') return article ? 1.5 : 1.25
  if (genre) return 0.25
  if (view === 'artist') return 0.5
  if (view === 'album' || view === 'settings' || view === 'about' || view === 'tidy') return 1
  return 0
}

export interface NavigationPlan {
  /** How many entries to step back first. */
  back: number
  /** Then: add the target, write it over the entry landed on, or nothing. */
  then: 'push' | 'replace' | 'none'
}

/**
 * How to get from `stack` (our history entries, oldest first) to `target`.
 * Pure, and the whole of the rule above.
 */
export function planNavigation(stack: string[], target: string): NavigationPlan {
  // ⚠️ THE ONE EXCEPTION: an album opened FROM Up next goes on top of it, so
  // back is Up next again (James, 2026-10-12: "up next -> tap an album -> swipe
  // backwards - it goes to library but should return to the up next screen").
  // Up next is a list of albums to dip into and come back from; the level rule
  // would step back past Now Playing and drop you in the library.
  if (routeFromHash(target).view === 'album' && stack.length > 0 && routeFromHash(stack[stack.length - 1]).view === 'queue') {
    return { back: 0, then: 'push' }
  }
  const level = levelOf(target)
  let keep = 0
  while (keep < stack.length && levelOf(stack[keep]) < level) keep++
  if (keep >= stack.length) return { back: 0, then: 'push' }
  const back = stack.length - 1 - keep
  return { back, then: stack[keep] === target ? 'none' : 'replace' }
}

const STACK_KEY = 'jukebox:history'
const home = (hash: string) => (hash === '' || hash === '#' ? '#/' : hash)

/** Our entries, oldest first; the last is the one on screen. */
let stack: string[] = []
/** The last change of screen came from history — the swipe back, a browser button — not the app. */
let byHistory = false

/**
 * Did the screen just change because of history rather than the app? Then it
 * should come back as it was left (James, 2026-09-11: "when going back on
 * swipe to a page, don't auto reset it on load, instead can it preserve the
 * state it was on") — App.tsx puts the scroll back instead of opening at the top.
 */
export function arrivedByHistory(): boolean {
  return byHistory
}

/** The entry a back step lands on — what a back button should be named after. */
export function entryBelow(): Route | null {
  return stack.length > 1 ? routeFromHash(stack[stack.length - 2]) : null
}
/** Where a multi-step move is going, while its `history.go(-n)` lands. */
let pending: { then: 'push' | 'replace'; hash: string } | null = null

function save(): void {
  try {
    sessionStorage.setItem(STACK_KEY, JSON.stringify(stack))
  } catch { /* private mode — the stack still works for this page's life */ }
}

function depthOfState(): number | null {
  const depth = (history.state as { jbDepth?: unknown } | null)?.jbDepth
  return typeof depth === 'number' ? depth : null
}

function apply(then: 'push' | 'replace', hash: string): void {
  byHistory = false
  if (then === 'push') {
    history.pushState({ jbDepth: stack.length }, '', hash)
    stack.push(hash)
  } else {
    history.replaceState({ jbDepth: Math.max(0, stack.length - 1) }, '', hash)
    stack[Math.max(0, stack.length - 1)] = hash
  }
  save()
  window.dispatchEvent(new Event(NAVIGATED))
}

/** When the app last moved the screen itself (a tap), not history (a swipe back). */
let appMovedAt = -Infinity

/**
 * Did the app itself just move the screen, rather than the edge swipe or a
 * browser button? The Now Playing ↔ album morph (`morph.ts`) plays only then:
 * WKWebView's swipe back draws its own slide, and two animations at once look
 * broken. ⚠️ A time, not the `byHistory` flag: tapping the album's name on Now
 * Playing is often a `history.go(-1)` (back up to that album), which lands as
 * a popstate and sets `byHistory` exactly like a swipe.
 */
export function appMovedRecently(withinMs = 1500): boolean {
  return typeof performance !== 'undefined' && performance.now() - appMovedAt < withinMs
}

/** The screen has changed: a swipe back a moment after a tap is still a swipe. */
export function forgetAppMove(): void {
  appMovedAt = -Infinity
}

function go(rawHash: string): void {
  const hash = home(rawHash)
  if (pending === null && home(location.hash) === hash) return
  appMovedAt = typeof performance !== 'undefined' ? performance.now() : 0
  const plan = planNavigation(stack, hash)
  if (plan.back === 0) {
    if (plan.then !== 'none') apply(plan.then, hash)
    return
  }
  // ⚠️ `history.go` is ASYNCHRONOUS. The push or replace has to wait for it to
  // land (the `popstate` below), or it would be written onto the entry being
  // left and then thrown away by the back step.
  stack = stack.slice(0, stack.length - plan.back)
  pending = plan.then === 'none' ? null : { then: plan.then, hash }
  save()
  history.go(-plan.back)
}

if (typeof window !== 'undefined' && typeof history !== 'undefined') {
  // The entry the app opened on. After a reload it already carries its depth,
  // and the stack comes back from this tab's session storage.
  const depth = depthOfState()
  const here = home(location.hash)
  if (depth === null) {
    stack = [here]
    history.replaceState({ jbDepth: 0 }, '', location.href)
  } else {
    let saved: string[] = []
    try {
      saved = JSON.parse(sessionStorage.getItem(STACK_KEY) ?? '[]')
    } catch { /* nothing kept */ }
    stack = Array.from({ length: depth + 1 }, (_, i) => (Array.isArray(saved) && typeof saved[i] === 'string' ? saved[i] : '#/'))
    stack[depth] = here
  }
  save()

  // ⚠️ IN-APP LINKS GO THROUGH `go`. The nav bar's logo is an `<a href="#/">`
  // (`productHomeHref`), and a plain hash link would push a raw history entry
  // on top — so back from the library would reopen the album you left, which
  // is the opposite of "back goes up a level". Any same-document `#/…` link
  // is taken over here instead; modified clicks (a new tab) are left alone.
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = event.target instanceof Element ? event.target.closest('a[href^="#/"], a[href="#"]') : null
    if (!link || link.getAttribute('target')) return
    event.preventDefault()
    go(link.getAttribute('href') ?? '#/')
  })

  // ⚠️ Registered at module load, so it runs BEFORE `useRoute`'s own popstate
  // listener in App.tsx. A multi-step move therefore completes — replaced and
  // announced — before the app re-reads the hash, and the level it passed
  // through on the way is never drawn.
  window.addEventListener('popstate', () => {
    if (pending) {
      const move = pending
      pending = null
      apply(move.then, move.hash)
      return
    }
    // A real back or forward: the swipe, a browser button, a hash typed in.
    byHistory = true
    const at = depthOfState()
    const hash = home(location.hash)
    if (at === null) {
      history.replaceState({ jbDepth: stack.length }, '', location.href)
      stack.push(hash)
    } else {
      stack = stack.slice(0, at + 1)
      while (stack.length < at + 1) stack.push('#/')
      stack[at] = hash
    }
    save()
  })
}
