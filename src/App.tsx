import { lazy, Suspense, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useOwnerNameSync } from './lib/jukeboxTitle'
import { CycleDots, PHONE_QUERY, UniversalAppsNavBar, UpdateNotice, useScrollHint } from '@unisim/sdk'
// <UsageTracker /> sends one "session.opened" row for a signed-in visitor, and
// that is the only event this app will ever send. Nobody signs in to Jukebox,
// but since 2026-10-28 the WEBSITE recognises somebody already signed in to
// the suite (`noAccounts` in main.tsx), and for them it sends that one row, as
// every other suite app does. The phone screens (which recognise a session
// too) never mount it, and the Windows app (`desktop` mode) skips it below: both send nothing. No event may carry a
// filename, an artist, an album, a track count or a byte count: this app reads
// someone's whole music collection, and the front page promises we never
// build a picture of what people own.
import { UsageTracker } from '@unisim/sdk'
import AppMenu from './components/Header/AppMenu'
import ProductLogo from './components/Header/ProductLogo'
import About from './components/About'
import AlbumGrid from './components/AlbumGrid'
import AlbumView, { ShuffleGlyph } from './components/AlbumView'
import ArtistList from './components/ArtistList'
import ArtistView from './components/ArtistView'
import DropMusic from './components/DropMusic'
import ErrorBanner from './components/ErrorBanner'
import ExampleNotice from './components/ExampleNotice'
import Landing from './components/Landing'
import NowPlaying from './components/NowPlaying'
import PhoneSearch, { type PhoneSearchHandle } from './components/PhoneSearch'
import { selectAllIn } from './lib/selectAll'
import { setListOptionsOpen, useListOptionsOpen } from './lib/selectSeveral'
import { BedsideHost } from './components/Bedside'
import PlayerBar from './components/PlayerBar'
import ScrollTopButton from './components/ScrollTopButton'
import ScanBanner from './components/ScanBanner'
import SkippedBanner from './components/SkippedBanner'
import ShuffleLibrary from './components/ShuffleLibrary'
import JukeboxShelves from './components/JukeboxShelves'
import PlaylistNotice from './components/PlaylistNotice'
import GenreIndex from './components/GenreIndex'
import Settings from './components/Settings'
import Tidy from './components/Tidy'
import TrackList from './components/TrackList'
import { useLeaveEmptyStage } from './lib/emptyStage'
import { NAVIGATED, arrivedByHistory, currentRoute, goHome, navigate, type Route, type View } from './lib/route'
import { showRoute } from './lib/morph'
import BootRecord from './components/BootRecord'
import { useBoot } from './lib/boot'
import { MINI_QUERY } from './lib/miniMode'
import { matchAlbums, matchArtistNames, tabCounts } from './lib/search'
import { GENRE_MIN, libraryInGenre, shownGenre } from './lib/genres'
import { ARTIST_MIN, FULL_ALBUM_MIN, albumsOfBigArtists, columnsLabel, isFullAlbum, nextColumns, nextOrder, orderFrom, type LibraryOrder } from './lib/libraryView'
import { useLibraryStore } from './stores/libraryStore'
import { usePlayerStore } from './stores/playerStore'
import { skipNext, skipPrevious } from './lib/deckSkip'
import { ARTIST_COLUMN_CYCLE, COLUMN_CYCLE, DEFAULTS, useSettingsStore, type HomeTab, type LibraryColumns, type ListTab } from './stores/settingsStore'
import { ORDER_KINDS } from './lib/order'
import { useThemeStore } from './stores/themeStore'
import { usePrefersReducedMotion } from './lib/usePrefersReducedMotion'
import { isNativeShell } from './lib/nativeFile'
import { phoneScreens } from './native/shell'
import { useT, type MessageKey } from './i18n'
import { possessive } from './lib/personalTitle'

// The phone app has screens of its own (src/native/, see shell.ts). Loaded on
// demand, so the website's bundle never carries them.
const NativeApp = lazy(() => import('./native/NativeApp'))

// The single page container. The navbar (via the SDK's `contentClassName`), the
// page body and the player bar all share it, so the suite switcher lines up
// with the left edge of the page content — and the profile cluster with its
// right edge — at every breakpoint.
//
// Without it the navbar falls back to the SDK's standalone default: a fixed
// 1280px row with the profile cluster pinned 12px off the VIEWPORT edge, which
// at 1440px overhangs the content by ~128px a side.
export const CONTAINER = 'mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8'

const REPO_URL = 'https://github.com/universal-simulation-ltd/Universal_Jukebox'

/** One shared A–Z order, so a list inside a genre isn't handed a new object —
 *  and re-sorted — on every render of the app. */
const ORDER_AZ: LibraryOrder = { kind: 'az' }

/** Screens that are a PAGE of their own, and so open at their top. */
const PAGE_VIEWS = new Set<View>(['playing', 'album', 'artist', 'settings', 'about', 'tidy'])

/** Where each page was scrolled to, by its hash — put back when you come back to it. */
const scrollMemory = new Map<string, number>()
const hashKey = () => location.hash || '#/'

/** The views the skipped-files report belongs on: the library itself. */
const LIBRARY_VIEWS = new Set<View>(['albums', 'artists', 'tracks', 'jukebox', 'album', 'artist'])

/** The library's switches: A–Z/Random, "Full albums" and the artists' "Min. 3". */
// ⚠️ LIT ONLY WHEN CHANGED FROM THE APP'S DEFAULT, never for being "on" (James,
// 2026-09-27: "Where the app default is min 3 on artists it shouldn't show that
// chip as highlighted on that value (same behaviour as the others)"). Callers
// compare with `DEFAULTS` — the same test as the dot on the options icon.
function togglePill(active: boolean): string {
  return `rounded-full border px-3 py-1 text-[12.5px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E05504] ${
    active
      ? 'border-orange-500 bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300'
      : 'border-slate-300 text-slate-600 hover:border-orange-500 hover:text-orange-700 dark:border-slate-700 dark:text-slate-300 dark:hover:text-orange-400'
  }`
}

/**
 * What the order pill says it is on, and what it says it will do next. One
 * table, so the button's own label and the label a screen reader hears can
 * never say different things. Keys, looked up at render: `now` is a sentence
 * of its own and `next` the whole "Tap for …", so neither is a word dropped
 * into the other's grammar.
 */
const ORDER_SAID: Record<LibraryOrder['kind'], { now: MessageKey; next: MessageKey }> = {
  az: { now: 'app.order_now_az', next: 'app.order_tap_az' },
  random: { now: 'app.order_now_random', next: 'app.order_tap_random' },
  genre: { now: 'app.order_now_genre', next: 'app.order_tap_genre' },
}

// Artists, Albums, Tracks (James, 2026-09-11) — widest to narrowest.
/** Two taps on one tab within this long are a double tap. */
const DOUBLE_TAP_MS = 350

// Keys, not words, so the tabs follow a change of language; each tab has its
// own whole sentences for the hover and the screen reader.
const TABS: { view: HomeTab; label: MessageKey; home: MessageKey; doubleTap: MessageKey; nowHome: MessageKey }[] = [
  { view: 'artists', label: 'app.tab_artists', home: 'app.tab_home_artists', doubleTap: 'app.tab_double_tap_artists', nowHome: 'app.tab_now_home_artists' },
  { view: 'albums', label: 'app.tab_albums', home: 'app.tab_home_albums', doubleTap: 'app.tab_double_tap_albums', nowHome: 'app.tab_now_home_albums' },
  { view: 'tracks', label: 'app.tab_tracks', home: 'app.tab_home_tracks', doubleTap: 'app.tab_double_tap_tracks', nowHome: 'app.tab_now_home_tracks' },
  // Your own shelves of songs — `JukeboxShelves` (James, 2026-09-11).
  { view: 'jukebox', label: 'app.tab_jukebox', home: 'app.tab_home_jukebox', doubleTap: 'app.tab_double_tap_jukebox', nowHome: 'app.tab_now_home_jukebox' },
]

function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => currentRoute())
  // The route on screen, for `showRoute` to tell a Now Playing ↔ album change
  // (a morph, `lib/morph.ts`) from any other.
  const shown = useRef(route)
  useEffect(() => {
    const sync = () => showRoute(shown, currentRoute(), setRoute)
    window.addEventListener('popstate', sync)
    // Our own pushState does NOT fire popstate — miss this and the URL and the
    // screen disagree.
    window.addEventListener(NAVIGATED, sync)
    // ⚠️ And `hashchange`, because this app routes on the HASH. Assigning
    // `location.hash` — a pasted or hand-edited URL, an anchor with an
    // `href="#/artists"`, anything outside our own `navigate()` — fires
    // hashchange and NOT popstate. Without this the address bar changes and the
    // screen does not, which is the worst of both: it looks like the app
    // ignored you, and a reload then "fixes" it.
    window.addEventListener('hashchange', sync)
    return () => {
      window.removeEventListener('popstate', sync)
      window.removeEventListener(NAVIGATED, sync)
      window.removeEventListener('hashchange', sync)
    }
  }, [])
  return route
}

/**
 * ⚠️ Tier T6 (< 430px) is a REAL MODE, not a layout that happens to collapse.
 *
 * An empty stage under a full navbar reads as a bug, so at this width the stage
 * is removed entirely and the player bar grows to become the app. Tracked in
 * React rather than CSS because the decision is "render something else", not
 * "hide something" — hiding it would still mount the deck and run its
 * animation behind a `display:none`.
 *
 * ⚠️ BUT ONLY FOR A NARROW WINDOW ON A DESKTOP — `(pointer: fine)` — and never
 * on a phone. The tier was settled with the owner on 2026-09-07 as "simplified
 * view as the WINDOW gets smaller", i.e. a desktop window dragged thin, where a
 * record squeezed into a sliver is decoration fighting the controls for room.
 * A phone is not a thin window: a portrait iPhone is 393px, so it sat in T6
 * permanently and the app shipped to the phone with NO RECORD AT ALL — reported
 * on the first test of the native build (2026-09-10). At that width the deck
 * still fits at ~244px (`clampDeck`), which is the screen, not a sliver.
 *
 * `pointer: coarse` is the test rather than `isNativeShell()` on purpose: the
 * same phone in Safari at the same width should get the same record, and a
 * touchscreen laptop window dragged thin still reports a fine pointer from its
 * trackpad and keeps the mini player the tier was written for.
 */
function useMiniMode(): boolean {
  const [mini, setMini] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(MINI_QUERY).matches,
  )
  useEffect(() => {
    const query = window.matchMedia(MINI_QUERY)
    const sync = () => setMini(query.matches)
    sync()
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])
  return mini
}

export default function App() {
  // The jukebox's name and the Hub's "Call me" kept as one (`lib/jukeboxTitle.ts`).
  useOwnerNameSync()
  return phoneScreens() ? (
    <Suspense fallback={null}>
      <NativeApp />
    </Suspense>
  ) : (
    <WebApp />
  )
}

function WebApp() {
  const t = useT()
  const route = useRoute()
  // Opened on Now Playing with nothing on: the library instead (`lib/emptyStage.ts`).
  useLeaveEmptyStage()
  const mini = useMiniMode()

  // ⚠️ A NEW SCREEN OPENS AT ITS TOP (James, 2026-09-10: "when it goes to the
  // now playing / animation page, it should load at the top of the page to see
  // the animation not in the position it was"). This is one document, and a
  // hash change does not move the window — so pressing play halfway down a
  // long track list landed on Now Playing scrolled halfway down it, with the
  // record and its countdown above the fold. The library tabs are left where
  // they are: they are the same list seen differently, and a tab switch that
  // threw you back to the top would lose your place for nothing.
  //
  // ⚠️ …BUT A PAGE YOU GO BACK TO IS AS YOU LEFT IT (James, 2026-09-11: "when
  // going back on swipe to a page, don't auto reset it on load, instead can it
  // preserve the state it was on"). A change that came from history (the
  // swipe, `arrivedByHistory`) puts back where that page was scrolled to,
  // before it is painted, and again once it has laid itself out.
  useLayoutEffect(() => {
    if (arrivedByHistory()) {
      const y = scrollMemory.get(hashKey())
      if (y !== undefined) {
        window.scrollTo(0, y)
        requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)))
      }
      return
    }
    // A genre opened from far down the genre list starts at its own top.
    if (PAGE_VIEWS.has(route.view) || route.genre) window.scrollTo(0, 0)
  }, [route.view, route.albumId, route.artist, route.songs, route.genre])

  // Where each page is scrolled to, kept as it scrolls.
  useEffect(() => {
    // Ours to put back, not the browser's — two restorers fight.
    try {
      history.scrollRestoration = 'manual'
    } catch { /* not allowed here */ }
    let frame = 0
    const remember = () => {
      frame = 0
      scrollMemory.set(hashKey(), window.scrollY)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(remember)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])
  const theme = useThemeStore((s) => s.effective)

  const status = useLibraryStore((s) => s.status)
  const albums = useLibraryStore((s) => s.albums)
  const tracks = useLibraryStore((s) => s.tracks)
  const hydrate = useLibraryStore((s) => s.hydrate)

  const ceremony = usePlayerStore((s) => s.ceremony)
  const skipCeremony = usePlayerStore((s) => s.skipCeremony)
  const toggle = usePlayerStore((s) => s.toggle)

  const homeTab = useSettingsStore((s) => s.homeTab)
  const setSetting = useSettingsStore((s) => s.set)

  const [query, setQuery] = useState('')
  /**
   * What the lists and tab counts filter by. Deferred, so typing stays at the
   * keyboard's pace on a big library: the box shows each letter at once and
   * the lists catch up in the background, rather than every keystroke waiting
   * for thousands of rows to be matched and re-rendered.
   */
  const listQuery = useDeferredValue(query)
  /**
   * A–Z or Random, for all three lists — see `lib/libraryView.ts`. Random is
   * REMEMBERED (James, 2026-09-11: "on app relaunch remember if they had random
   * button selected"), and each visit gets a fresh shuffle.
   */
  // Per list, each its own (James, 2026-09-11: "keep each setting separate in
  // the library i.e. jukebox shelf on artist doesn't auto apply to albums and
  // tracks") — and the same for the layout, `libraryColumns`.
  const [orders, setOrders] = useState<Record<ListTab, LibraryOrder>>(() => {
    const stored = useSettingsStore.getState().libraryOrder
    return { artists: orderFrom(stored.artists), albums: orderFrom(stored.albums), tracks: orderFrom(stored.tracks) }
  })
  const allColumns = useSettingsStore((s) => s.libraryColumns)
  /** The row of list options, behind the icon after the tabs. */
  // In a store, not here: the lists' tick boxes follow it (`lib/selectSeveral.ts`).
  const optionsOpen = useListOptionsOpen()
  const setOptionsOpen = setListOptionsOpen
  /** That row's edge fade, while it has more to scroll to. */
  const optionsHint = useScrollHint<HTMLDivElement>()
  /** The tabs row, which scrolls sideways on a phone. */
  const tabsNav = useRef<HTMLElement>(null)
  /** The last tap on a tab — a second on the same one soon after is a double tap. */
  const lastTabTap = useRef<{ view: HomeTab; at: number } | null>(null)
  /** A tab just double-tapped to be where the library opens: its pop, and the note. */
  const [homeFlash, setHomeFlash] = useState<{ view: HomeTab; n: number } | null>(null)
  useEffect(() => {
    if (!homeFlash) return
    const timer = window.setTimeout(() => setHomeFlash(null), 1800)
    return () => window.clearTimeout(timer)
  }, [homeFlash])
  const reducedMotion = usePrefersReducedMotion()
  const fullAlbumsOnly = useSettingsStore((s) => s.fullAlbumsOnly)
  const artistsMin3 = useSettingsStore((s) => s.artistsMin3)
  const genresMin3 = useSettingsStore((s) => s.genresMin3)
  /** The search box on a phone: folded away until pulled down — `PhoneSearch`. */
  const [searchOpen, setSearchOpen] = useState(false)
  const phoneSearch = useRef<PhoneSearchHandle>(null)
  /** The wider screens' search box, on the tabs row. */
  const wideSearch = useRef<HTMLInputElement>(null)

  /**
   * The view actually on screen.
   *
   * ⚠️ `route.home` — the hash naming no view at all — is where the starred tab
   * takes over. An explicit `#/albums` is still albums, so the Albums tab does
   * what its label says even for somebody who has starred Tracks.
   */
  // Podcasts is a phone-app tab: the website (and a phone's synced choice of
  // it) opens the albums instead.
  const wanted: View = route.home ? homeTab : route.view
  const view: View = wanted === 'podcasts' || wanted === 'audiobooks' ? 'albums' : wanted
  /** The list on screen — whose order and layout the options row shows and changes. */
  const listTab: ListTab = view === 'artists' ? 'artists' : view === 'tracks' ? 'tracks' : 'albums'
  /** A genre opened from the genre list — the tabs look inside it (`route.genre`). */
  const genre = route.home ? undefined : route.genre
  const order = orders[listTab]
  /**
   * What the list is ordered by. Inside a genre, "Genre" has done its job and
   * the list is A–Z; outside one, Genre mode shows the genre list instead of a
   * list at all (`GenreIndex`).
   */
  const listOrder = (o: LibraryOrder): LibraryOrder => (genre && o.kind === 'genre' ? ORDER_AZ : o)
  // The phone's own Songs views (Records, Record bin) are the list here.
  const asWeb = (c: LibraryColumns): LibraryColumns => (c === 'records' || c === 'bin' ? 2 : c)
  const columns = asWeb(allColumns[listTab])
  /** Anything in this list's options changed from its usual — the dot on the icon. */
  const optionsActive =
    order.kind !== DEFAULTS.libraryOrder[listTab] ||
    (listTab === 'albums' && fullAlbumsOnly !== DEFAULTS.fullAlbumsOnly) ||
    (listTab === 'artists' && artistsMin3 !== DEFAULTS.artistsMin3) ||
    (order.kind === 'genre' && genresMin3 !== DEFAULTS.genresMin3) || columns !== asWeb(DEFAULTS.libraryColumns[listTab])

  /**
   * How many results each tab holds, computed only while there is a query.
   *
   * ⚠️ From `lib/search`, which is also what the three views filter with — a
   * count that came from its own copy of the rule would drift silently, and
   * "Tracks (2)" over a list of three is worse than no count at all.
   */
  const counts = useMemo(() => {
    if (!listQuery.trim()) return null
    // Inside a genre, the counts are of what is in it.
    const seen = genre ? libraryInGenre(albums, tracks, genre) : { albums, tracks }
    const all = tabCounts(seen.albums, seen.tracks, listQuery)
    // With "Full albums" or "Min. 3" on, the count is of what the list shows.
    return {
      ...all,
      ...(fullAlbumsOnly ? { albums: matchAlbums(seen.albums.filter(isFullAlbum), listQuery).length } : {}),
      ...(artistsMin3 ? { artists: matchArtistNames(albumsOfBigArtists(seen.albums), listQuery).length } : {}),
    }
  }, [albums, tracks, listQuery, fullAlbumsOnly, artistsMin3, genre])

  const searching = counts !== null
  useEffect(() => {
    const nav = tabsNav.current
    const tab = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!nav || !tab) return
    // From the boxes, not `offsetLeft`: docked at the foot of a phone the tray
    // is `position: fixed`, and the tabs' offsets stop being from the page.
    const left = tab.getBoundingClientRect().left - nav.getBoundingClientRect().left - nav.clientLeft + nav.scrollLeft
    if (left < nav.scrollLeft || left + tab.offsetWidth > nav.scrollLeft + nav.clientWidth) {
      nav.scrollLeft = left - (nav.clientWidth - tab.offsetWidth) / 2
    }
    // Again when the search counts come or go: they change the tabs' widths.
  }, [view, searching])

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  /**
   * ⚠️ Any click or key cuts the ceremony short — nobody is trapped in an
   * animation. Registered on `document` while the ceremony is running and
   * nowhere else, so the rest of the time there is no global listener at all.
   *
   * The play button calls `stopPropagation`, because the very click that starts
   * the ceremony would otherwise bubble up here and cancel it instantly.
   */
  useEffect(() => {
    if (!ceremony) return
    const skip = () => skipCeremony()
    // ⚠️ ATTACHED ON THE NEXT TICK, and this is the whole fix for a bug §22.11
    // predicted and that duly happened.
    //
    // React flushes the state update inside the click handler synchronously, so
    // this effect runs — and the listener attaches — while the ORIGINATING
    // click is still bubbling up towards `document`. The very click that starts
    // the ceremony then reaches this handler and instantly cancels it: the
    // countdown never appears and the music simply begins.
    //
    // The spec's suggested fix was `stopPropagation` on the play button, and
    // `PlayerBar` does that. But it is the wrong place to rely on: every future
    // way of starting playback — an album row, a track row, a queue entry, a
    // media key — would have to remember, and forgetting is invisible. Deferring
    // the LISTENER by a tick fixes it once, for every caller.
    const timer = setTimeout(() => {
      document.addEventListener('click', skip)
      document.addEventListener('keydown', skip)
    }, 0)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('click', skip)
      document.removeEventListener('keydown', skip)
    }
  }, [ceremony, skipCeremony])

  // The keys every player has. Ignored while typing, or the search box would
  // pause the music on every space.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null
      if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === ' ') {
        // Space belongs to whatever has focus when that is a control: it
        // presses a focused button, ticks a switch. Taking it here stopped
        // keyboard users pressing any button with Space — and played/paused
        // the music instead.
        if (el?.closest?.('button, a[href], summary, [role="button"], [role="slider"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], [role="menuitem"], [role="option"], [contenteditable=""], [contenteditable="true"]')) return
        e.preventDefault()
        // Holding Space shouldn't flicker play/pause on every key repeat.
        if (e.repeat) return
        toggle()
      } else if (e.key === 'ArrowRight' && e.shiftKey) {
        skipNext()
      } else if (e.key === 'ArrowLeft' && e.shiftKey) {
        skipPrevious()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle])

  const hasLibrary = status === 'ready' || status === 'scanning'

  /**
   * ⚠️ NOTHING IS SHOWN UNTIL THE LIBRARY IS BACK — read `lib/boot.ts`, which
   * is where the whole reasoning lives.
   *
   * The short version: `status` is `'loading'` until IndexedDB has been read,
   * `hasLibrary` is false for all of that time, and the branch below therefore
   * used to render `<Landing />` — so everybody with a library was shown "Scan
   * my music folder" for a few hundred milliseconds on every open. The page
   * holds the ground colour instead, and the app arrives once, finished.
   *
   * ⚠️ It must go BELOW every hook in this component. React counts them.
   */
  const boot = useBoot(status === 'loading')
  if (boot === 'blank') return null
  // A slow read (a phone's cold start): a turning record, not the front door.
  if (boot === 'waiting') return <BootRecord />

  // ⚠️ No background class on the root div. The page colour is on `<html>` —
  // see the note in `index.css`: an opaque background here is what made Now
  // Playing's cover ground invisible for the whole time it existed.
  return (
    // ⚠️ `pt-[env(safe-area-inset-top)]` IS REQUIRED BY THE NAVBAR, and leaving
    // it off does not merely push the chrome up — it makes the bar PAINT OVER
    // THE PAGE. `UniversalAppsNavBar`'s sticky wrapper takes the inset onto
    // itself as `paddingTop` and cancels this padding with an equal negative
    // `marginTop`; the SDK documents the page wrapper's half as the app's job.
    //
    // Without it the bar's natural box top is ABOVE the viewport top (that is
    // what the negative margin means), so `position: sticky; top: 0` engages
    // immediately and pins the box at y=0 — while the flow below it has only
    // reserved the un-padded height. The bar is then `inset` pixels taller than
    // its own gap and covers the first `inset` pixels of `<main>`.
    //
    // ⚠️ Measured, on the day the phone build shipped without it: with a 59px
    // inset the navbar ran 0..123 while the landing artwork stayed at y=88 —
    // 35px of the record hidden under the bar. ⚠️ AND IT IS INVISIBLE ON A MAC:
    // `env(safe-area-inset-top)` is 0 in every browser and every emulator, both
    // terms vanish, and the layout is pixel-identical to the web. The SDK's own
    // note claims it "repairs an app that FORGOT the wrapper padding" — that is
    // true of the old static bar and NOT true of the sticky one.
    <div className="flex min-h-screen flex-col pt-[env(safe-area-inset-top)]">
      {/* ⚠️ `productHomeHref`, IN-APP (James, 2026-09-11: "clicking the logo
          (twice because of suite switcher) should go to the homepage app on
          that device, not the web app"). Without it the SDK falls back to the
          catalogue's address for Jukebox — the WEBSITE — and while the switcher
          is open, a second tap on the logo went there, out of the app. `#/` is
          the library's front door: the mark goes home in one tap, the name
          opens the switcher, and a second tap on it stays put (`#/` counts as
          the page you are on). The link itself is taken over by `lib/route.ts`,
          so it steps back up a level rather than pushing a history entry. */}
      <UniversalAppsNavBar
        productHomeHref="#/"
        contentClassName={CONTAINER}
        product="jukebox"
        productLogo={<ProductLogo />}
        actions={<AppMenu />}
        actionsLabel="Jukebox"
        theme={theme}
        // App preferences' Colour scheme row: this app's override of the
        // Global preference. The same store as Settings ▸ Appearance.
        themeStore={useThemeStore}
        // Jukebox's own "Tune this app…" row and its Advanced submenu stand in
        // for the SDK's (`AppMenu`, 2026-09-27).
        showAppPreferences={false}
        // Global Tuning: the SDK's default since 0.165.0 — a signed-in
        // account panel only, never a guest's list (James, 2026-09-28).
        suiteSwitcherIconSrc={`${import.meta.env.BASE_URL}unisim-icon.png`}
        // Signed in to the suite elsewhere = "James’ Jukebox" in place of the
        // product's name, and the account under Tune this app ▸ Your Universal
        // ID, not an avatar (the suite rule, James 2026-10-26). Jukebox needs
        // nobody to sign in and offers no Sign in; the website recognises the
        // shared session someone already has.
        // The phone screens have their own bar (`Brand`, native/NativeApp.tsx);
        // the Windows app has `noAccounts`.
        accountInTune
        personalTitle={(name) => (name ? t('app.personal_title', { owner: possessive(t.lang, name) }) : t('app.my_jukebox'))}
      />

      {/* `empty:hidden` is load-bearing: UpdateNotice renders null unless this
          tab is running superseded code (or, in the desktop app, a newer
          version is out), and without it the padding sits there
          as a dead band under the navbar. */}
      <div className={`${CONTAINER} pt-4 empty:hidden`}>
        <UpdateNotice />
      </div>

      {/* The website only: the Windows app (`desktop` mode) can follow a
          session since SDK 0.211, and would otherwise send the row too. */}
      {import.meta.env.MODE !== 'desktop' && <UsageTracker />}

      <main className={`${CONTAINER} flex-1 py-6 ${hasLibrary ? '' : 'flex flex-col justify-center'}`}>
        {/* The error slot — and, for a track whose file was not there, the
            way back to its folder. See `ErrorBanner`. */}
        <ErrorBanner />
        {/* A playlist dropped before there is any music; with some, the
            Jukebox tab says it beside the shelves. */}
        {!hasLibrary && <PlaylistNotice />}
        <SkippedBanner />

        {/* ⚠️ Only on the LIBRARY views. The skipped-files list is a report
            about a scan and belongs with the library it describes. Parked above
            the deck it turns the one screen meant to be left open into a page
            of warnings; parked above Settings or About it is just noise on a
            page about something else. Progress and the folder-permission prompt
            are a different matter — those are about whether the app works at
            all, so they follow you everywhere. */}
        <ScanBanner showRefusals={LIBRARY_VIEWS.has(view)} />

        {/* "This is the demo", wherever its records are on screen — and not on
            Settings or About, which are about the app rather than the music.
            ⚠️ Except while the example is being TRIED in place of a real
            library: then it carries the way back, and shows on every page. */}
        <ExampleNotice onLibraryPage={LIBRARY_VIEWS.has(view) || view === 'playing'} />

        {view === 'tidy' ? (
          <Tidy />
        ) : view === 'settings' ? (
          <Settings />
        ) : view === 'about' ? (
          <About />
        ) : !hasLibrary ? (
          <Landing />
        ) : view === 'album' && route.albumId ? (
          <AlbumView albumId={route.albumId} />
        ) : view === 'artist' && route.artist ? (
          <ArtistView name={route.artist} songs={route.songs === true} />
        ) : view === 'playing' ? (
          // At T6 the stage is gone and the bar is the app — so Now Playing
          // sends you back to the library rather than rendering an empty stage.
          mini ? <MiniStageNote /> : <NowPlaying />
        ) : (
          <>
            {/* On a phone, search waits folded above the tabs until pulled down. */}
            <PhoneSearch ref={phoneSearch} query={query} setQuery={setQuery} open={searchOpen} setOpen={setSearchOpen} />
            <div className="relative mb-5 flex flex-wrap items-center gap-1 sm:gap-2">
              {/* ⚠️ ALL FOUR TABS FIT A 360px PHONE. The Android store capture
                  cut the last tab to "Jukeb": the nav was `flex-1` (a basis
                  of 0), so it never wrapped — it shrank and scrolled, and the
                  options and shuffle icons kept their room. Now the nav's basis
                  is its own width (`flex-auto`), so when the tabs and the icons
                  cannot share a line (a 320px phone) the ICONS wrap, both
                  together, to the line below instead of the tabs being cut —
                  and a phone's tabs are a little tighter (8px sides, 2px
                  apart) so that at 360px they do share it. `max-w-full` keeps the sideways scroll for
                  a row wider than the screen (search counts): the tab you are
                  on is brought into view (`tabsNav`). */}
              <nav
                ref={tabsNav}
                // The suite's tray tabs (SDK 0.216, BRANDING.md → Tabs), a
                // little tighter on a phone so all four still fit at 360px.
                // Below 768px the tray docks at the foot of the screen, with
                // the player bar above it (SDK 0.222, `u-tabs--dock`; index.css).
                className={`u-tabs u-tabs--dock min-w-0 flex-auto gap-px p-0.5 sm:flex-none sm:gap-1 sm:p-1 ${counts ? 'jb-tabs-counting' : ''}`}
                aria-label={t('app.tabs_label')}
              >
                {TABS.map((tab) => {
                  // ⚠️ NO STARS — DOUBLE-TAP A TAB to have the library open on
                  // it (James, 2026-09-11: "remove the stars by section -
                  // instead of someone double taps one give it an effect (goes
                  // as an orange button or something?)"). The tab it opens on is
                  // orange: a pill while you are on it, outlined while not. A
                  // single tap only switches, as before; Settings still has the
                  // same choice for anybody who cannot double-tap. Since the
                  // suite's tray tabs (2026-11-04) the opening tab is the orange
                  // dot after its label, from data-default-view.
                  const active = view === tab.view
                  const isHome = homeTab === tab.view
                  return (
                    <button
                      key={tab.view}
                      type="button"
                      onClick={(e) => {
                        const now = performance.now()
                        const last = lastTabTap.current
                        lastTabTap.current = { view: tab.view, at: now }
                        const double = !!last && last.view === tab.view && now - last.at < DOUBLE_TAP_MS
                        if (double) {
                          lastTabTap.current = null
                          setSetting('homeTab', tab.view)
                          setHomeFlash({ view: tab.view, n: Date.now() })
                        }
                        // Inside a genre the other tabs look inside it too; the
                        // Jukebox tab is your own shelves and has no genre.
                        navigate({ view: tab.view, genre: tab.view === 'jukebox' ? undefined : genre })
                        // A tab tapped DURING A SEARCH selects what was typed,
                        // so the next search is typed straight over it (James,
                        // 2026-11-11). Done here, inside the tap, so a phone's
                        // keyboard comes up with it.
                        //   - Not the Jukebox tab: the search does not look in
                        //     your shelves, so there is nothing to retype for.
                        //   - Not the second tap of a double tap (that one sets
                        //     the opening tab; the first already selected).
                        //   - Pointer taps only (`detail` is 0 for Enter or
                        //     Space): moving the focus off a tab reached with
                        //     the keyboard would lose the person's place.
                        if (query.trim() && tab.view !== 'jukebox' && !double && e.detail > 0) {
                          if (window.matchMedia(PHONE_QUERY).matches) phoneSearch.current?.selectAll()
                          else selectAllIn(wideSearch.current)
                        }
                      }}
                      aria-current={active ? 'page' : undefined}
                      data-default-view={isHome ? 'true' : undefined}
                      title={isHome ? t(tab.home) : t(tab.doubleTap)}
                      className="u-tab touch-manipulation px-1.5 py-2 text-[13px] sm:px-3 sm:text-sm"
                      style={{ animation: homeFlash?.view === tab.view && !reducedMotion ? 'jb-home-pop 480ms ease-out' : undefined }}
                    >
                      {t(tab.label)}
                      {/* Only while searching. A permanent count is a number
                          nobody asked for; during a search it is the only way
                          to know the tab you are NOT looking at has answers. */}
                      {counts && tab.view !== 'jukebox' && tab.view !== 'mix' && tab.view !== 'podcasts' && tab.view !== 'audiobooks' && (
                        <span className="ml-1 tabular-nums opacity-70">
                          ({t.num(counts[tab.view])})
                        </span>
                      )}
                    </button>
                  )
                })}
              </nav>
              {/* ⚠️ THE LIST OPTIONS LIVE BEHIND ONE ICON (James, 2026-09-11:
                  "something looks not quite right UI wise at the top … maybe a
                  settings icon after tracks that opens up the next row of random
                  / full album to keep the UI clean"). A dot on it while any of
                  them is changed from its usual, so a filtered list never looks
                  like a missing one. */}
              {/* The two icons are one piece, so a row too narrow for them
                  beside the tabs moves both to the next line, never one. */}
              {view !== 'jukebox' && (
              <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={() => setOptionsOpen((o) => !o)}
                aria-expanded={optionsOpen}
                aria-controls="jb-list-options"
                aria-label={t('app.list_options')}
                title={t('app.list_options')}
                className={`relative inline-flex h-8 w-8 items-center justify-center rounded-full transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E05504] ${
                  optionsOpen
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-500 hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                <OptionsGlyph />
                {optionsActive && !optionsOpen && (
                  <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-orange-500 ring-2 ring-slate-100 dark:ring-slate-950" aria-hidden />
                )}
              </button>
              {/* Shuffle this list, beside its options — what is on screen:
                  inside a genre, the genre; during a search, the results. Not
                  on the Jukebox tab. */}
              <ShuffleLibrary view={listTab} query={listQuery} genre={genre} />
              </div>
              )}
              {/* Said to a screen reader only: the tab's orange pop is the
                  whole of it on screen (James, 2026-09-27: "remove the
                  confirmation text 'library opens on'"). */}
              {homeFlash && (
                <p key={homeFlash.n} aria-live="polite" className="sr-only">
                  {(() => {
                    const said = TABS.find((tab) => tab.view === homeFlash.view)?.nowHome
                    return said ? t(said) : null
                  })()}
                </p>
              )}
              {/* The wider screens' box, inline with the tabs. A phone uses
                  `PhoneSearch` above them instead. */}
              <input
                ref={wideSearch}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('app.search_library')}
                aria-label={t('app.search_library')}
                className="ml-auto hidden w-full max-w-xs rounded-full border border-slate-300 bg-white px-4 py-1.5 text-[13px] text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none sm:block dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              {/* No "Now playing" button here any more (James, 2026-09-11:
                  "Remove the now playing button (they click mini player)"). */}
            </div>
            {optionsOpen && view !== 'jukebox' && (
              // One line that scrolls sideways, its options 4px apart, with the
              // SDK's edge fade (BRANDING.md ▸ Chips: "A row of list options");
              // never a second line. Centred by the inner row's auto margins,
              // which give way once it overflows (a centred flex row would cut
              // its start off). The padding keeps a focus outline inside the
              // scroller.
              <div
                id="jb-list-options"
                ref={optionsHint.ref}
                style={optionsHint.style}
                data-swipe-x="row"
                className={`${optionsHint.className} -mt-3 mb-4 flex overflow-x-auto px-1 py-1`}
              >
              <div className="mx-auto flex shrink-0 items-center gap-1 whitespace-nowrap">
                {/* A–Z ↔ Random: the label says the order you are IN. */}
                <button
                  type="button"
                  onClick={() => {
                    const next = nextOrder(order)
                    setOrders((all) => ({ ...all, [listTab]: next }))
                    setSetting('libraryOrder', { ...useSettingsStore.getState().libraryOrder, [listTab]: next.kind })
                  }}
                  aria-label={`${t(ORDER_SAID[order.kind].now)} ${t(ORDER_SAID[nextOrder(order).kind].next)}`}
                  title={t(ORDER_SAID[nextOrder(order).kind].next)}
                  className={togglePill(order.kind !== DEFAULTS.libraryOrder[listTab])}
                >
                  <span className="inline-flex items-center gap-1">
                    {order.kind === 'random' ? <ShuffleGlyph /> : order.kind === 'genre' ? <GenreGlyph /> : null}
                    {order.kind === 'az' ? t('app.pill_az') : order.kind === 'random' ? t('app.pill_random') : t('app.pill_genre')}
                    <CycleDots at={ORDER_KINDS.indexOf(order.kind)} of={ORDER_KINDS.length} />
                  </span>
                </button>
                {/* Genre mode's own "Min. 3": the genres with fewer songs
                    than that are left off the genre list (James, 2026-09-30:
                    "default as min 3 in a genre to show it"). */}
                {order.kind === 'genre' && !genre && (
                  <button
                    type="button"
                    onClick={() => setSetting('genresMin3', !genresMin3)}
                    // Says what is shown, as "Full albums" does (see below).
                    aria-label={t.plural(genresMin3 ? 'app.genres_min_aria' : 'app.genres_all_aria', GENRE_MIN)}
                    title={t.plural(genresMin3 ? 'app.genres_min_title' : 'app.genres_all_title', GENRE_MIN)}
                    className={togglePill(genresMin3 !== DEFAULTS.genresMin3)}
                  >
                    <span className="inline-flex items-center gap-1">
                      {genresMin3 ? t('app.pill_min', { n: t.num(GENRE_MIN) }) : t('app.pill_all_genres')}
                      <CycleDots at={genresMin3 ? 0 : 1} of={2} />
                    </span>
                  </button>
                )}
                {/* ⚠️ THE LABEL SAYS WHAT YOU ARE SEEING, like A–Z and the
                    layout pill beside it (James, 2026-09-30: "selecting it
                    shows all albums, the text should change to All albums when
                    selected and Full albums (default) when not"). It used to
                    say "Full albums" either way, lit when OFF — so a single
                    showing under a lit "Full albums" read as the filter
                    failing. */}
                {view === 'albums' && (
                  <button
                    type="button"
                    onClick={() => setSetting('fullAlbumsOnly', !fullAlbumsOnly)}
                    aria-label={fullAlbumsOnly ? t.plural('app.full_albums_aria', FULL_ALBUM_MIN) : t('app.all_albums_aria')}
                    title={fullAlbumsOnly ? t.plural('app.full_albums_title', FULL_ALBUM_MIN) : t('app.all_albums_title')}
                    className={togglePill(fullAlbumsOnly !== DEFAULTS.fullAlbumsOnly)}
                  >
                    <span className="inline-flex items-center gap-1">
                      {fullAlbumsOnly ? t('app.pill_full_albums') : t('app.pill_all_albums')}
                      <CycleDots at={fullAlbumsOnly ? 0 : 1} of={2} />
                    </span>
                  </button>
                )}
                {view === 'artists' && (
                  <button
                    type="button"
                    onClick={() => setSetting('artistsMin3', !artistsMin3)}
                    // Says what is shown, as "Full albums" does (above).
                    aria-label={t.plural(artistsMin3 ? 'app.artists_min_aria' : 'app.artists_all_aria', ARTIST_MIN)}
                    title={t.plural(artistsMin3 ? 'app.artists_min_title' : 'app.artists_all_title', ARTIST_MIN)}
                    className={togglePill(artistsMin3 !== DEFAULTS.artistsMin3)}
                  >
                    <span className="inline-flex items-center gap-1">
                      {artistsMin3 ? t('app.pill_min', { n: t.num(ARTIST_MIN) }) : t('app.pill_all_artists')}
                      <CycleDots at={artistsMin3 ? 0 : 1} of={2} />
                    </span>
                  </button>
                )}
                {/* Albums per row: 2, 3, 4, the jukebox shelf, 1 (James,
                    2026-09-11) — one button that cycles, labelled with what
                    it is on now. */}
                {/* Tracks: the list, or the shelf of records — the same
                    setting, so the shelf is the shelf everywhere. */}
                {view === 'tracks' && (
                  <button
                    type="button"
                    onClick={() => setSetting('libraryColumns', { ...allColumns, tracks: columns === 'jukebox' ? 2 : 'jukebox' })}
                    aria-label={columns === 'jukebox' ? t('app.tracks_jukebox_aria') : t('app.tracks_list_aria')}
                    title={t('app.tracks_layout_title')}
                    className={togglePill(columns !== asWeb(DEFAULTS.libraryColumns[listTab]))}
                  >
                    <span className="inline-flex items-center gap-1">
                      <GridGlyph />
                      {columns === 'jukebox' ? t('app.pill_jukebox') : t('app.pill_list')}
                      <CycleDots at={columns === 'jukebox' ? 1 : 0} of={2} />
                    </span>
                  </button>
                )}
                {(view === 'albums' || view === 'artists') && (
                  <button
                    type="button"
                    onClick={() => setSetting('libraryColumns', { ...allColumns, [listTab]: nextColumns(columns, listTab) })}
                    aria-label={t('app.pill_tap_for', { now: columnsLabel(columns), next: columnsLabel(nextColumns(columns, listTab)) })}
                    title={t('app.columns_title')}
                    className={togglePill(columns !== DEFAULTS.libraryColumns[listTab])}
                  >
                    <span className="inline-flex items-center gap-1">
                      <GridGlyph />
                      {columnsLabel(columns)}
                      <CycleDots at={Math.max(0, (listTab === 'artists' ? ARTIST_COLUMN_CYCLE : COLUMN_CYCLE).indexOf(columns))} of={(listTab === 'artists' ? ARTIST_COLUMN_CYCLE : COLUMN_CYCLE).length} />
                    </span>
                  </button>
                )}
                {/* Search, last in the row (James, 2026-09-11: "Put the
                    magnifying glass after and inline with jukebox shelf
                    button"). A phone's box is folded away above the tabs; this,
                    or pulling down from the top of the page, brings it down.
                    Wider screens keep the box itself on the tabs row. */}
                {!searchOpen && !query && (
                  <button
                    type="button"
                    onClick={() => phoneSearch.current?.open()}
                    aria-label={t('app.search_library')}
                    title={t('app.search_title')}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-300 text-slate-600 transition hover:border-orange-500 hover:text-orange-700 sm:hidden dark:border-slate-700 dark:text-slate-300 dark:hover:text-orange-400"
                  >
                    <SearchGlyph />
                  </button>
                )}
              </div>
              </div>
            )}

            {genre && view !== 'jukebox' && (
              <div className="mb-4 flex items-center gap-3">
                {/* Up a level, to the genre list. ⚠️ Orders are per tab, so
                    the tab switched to inside a genre may not be in Genre
                    mode; without this, "Genres" would open its plain list. For
                    this visit only — the saved order is left as chosen. */}
                <button
                  type="button"
                  onClick={() => {
                    if (order.kind !== 'genre') setOrders((all) => ({ ...all, [listTab]: { kind: 'genre' } }))
                    navigate({ view: listTab })
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-300 px-3 py-1 text-[12.5px] font-medium text-slate-600 transition hover:border-orange-500 hover:text-orange-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E05504] dark:border-slate-700 dark:text-slate-300 dark:hover:text-orange-400"
                >
                  <span aria-hidden>‹</span> {t('app.genres_back')}
                </button>
                <h2 className="min-w-0 truncate text-[17px] font-semibold text-slate-900 dark:text-slate-100">{shownGenre(genre)}</h2>
              </div>
            )}
            {view === 'jukebox' ? (
              <JukeboxShelves />
            ) : order.kind === 'genre' && !genre ? (
              <GenreIndex tab={listTab} query={listQuery} />
            ) : view === 'artists' ? (
              <ArtistList query={listQuery} order={listOrder(orders.artists)} genre={genre} />
            ) : view === 'tracks' ? (
              <TrackList query={listQuery} order={listOrder(orders.tracks)} genre={genre} />
            ) : (
              <AlbumGrid query={listQuery} order={listOrder(orders.albums)} genre={genre} />
            )}
          </>
        )}
      </main>

      {/* On a phone's Now Playing the transport is under the record instead
          (`StageTransport`) — not both. */}
      <PlayerBar onStage={view === 'playing' && !mini} />
      {/* Above everything, and outside the Now Playing row its button is in,
          so turning the phone cannot close it — see `useBedside`. */}
      <BedsideHost />
      <DropMusic />
      <ScrollTopButton />

      {/* Not in the phone apps (James, 2026-09-28, from the UX review): there
          it sat directly under the player controls as a strip of website.
          Its two links are at the foot of About. */}
      {!isNativeShell() && (
      <footer className="border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className={`${CONTAINER} flex flex-row items-center gap-3 py-4 text-xs text-slate-500 sm:gap-4 dark:text-slate-400`}>
          <span>
            {t.rich('app.footer_with_love', {
              heart: (
                <>
                  <span aria-hidden="true" className="text-orange-600 dark:text-orange-400">&hearts;</span>
                  <span className="sr-only">{t('app.footer_love')}</span>
                </>
              ),
              site: (
                <a href="https://www.unisim.co.uk" target="_blank" rel="noreferrer" className="text-slate-700 underline-offset-2 hover:text-orange-700 hover:underline dark:text-slate-300 dark:hover:text-orange-400">
                  UNISIM.co.uk
                </a>
              ),
            })}
          </span>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            aria-label={t('app.github_label')}
            title={t('app.github_title')}
            className="ml-auto inline-flex shrink-0 items-center gap-1.5 text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden="true">
              <path d="M12 .5C5.65.5.5 5.65.5 12.02c0 5.09 3.29 9.4 7.86 10.92.57.1.78-.25.78-.55 0-.27-.01-1-.02-1.96-3.2.69-3.87-1.54-3.87-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.7 1.25 3.36.95.1-.74.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.18 1.18.92-.26 1.91-.39 2.89-.39.98 0 1.97.13 2.89.39 2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.18 1.82 1.18 3.08 0 4.42-2.69 5.39-5.26 5.68.41.35.77 1.05.77 2.12 0 1.53-.01 2.76-.01 3.14 0 .3.21.66.79.55 4.57-1.52 7.86-5.83 7.86-10.92C23.5 5.65 18.35.5 12 .5z" />
            </svg>
            <span className="hidden sm:inline">GitHub</span>
          </a>
        </div>
      </footer>
      )}
    </div>
  )
}

function MiniStageNote() {
  const t = useT()
  return (
    <div className="py-10 text-center">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t('app.mini_stage_note')}
      </p>
      <button
        type="button"
        onClick={goHome}
        className="mt-3 text-sm font-medium text-orange-700 underline-offset-2 hover:underline dark:text-orange-400"
      >
        {t('app.back_to_library')}
      </button>
    </div>
  )
}

/**
 * The star beside a library tab: "this is the one I want to land on".
 *
 * Outlined until it is chosen, then filled — the same shape either way, so the
 * row does not move when you press it.
 */

function SearchGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden>
      <circle cx="8.8" cy="8.8" r="5.3" />
      <path d="m12.8 12.8 4 4" />
    </svg>
  )
}

function OptionsGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <path d="M3.5 6h8M15.5 6h1M3.5 14h1M8.5 14h8" />
      <circle cx="13.5" cy="6" r="2" />
      <circle cx="6.5" cy="14" r="2" />
    </svg>
  )
}

/** The genre pill's mark: records filed in a rack, which is what genre mode is. */
function GenreGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <path d="M4 4.5v11M7.5 4.5v11M11 5l3.5 10" />
      <path d="M2.5 16.5h15" />
    </svg>
  )
}

function GridGlyph() {
  return (
    <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="currentColor" aria-hidden>
      <rect x="3" y="3" width="6" height="6" rx="1.2" />
      <rect x="11" y="3" width="6" height="6" rx="1.2" />
      <rect x="3" y="11" width="6" height="6" rx="1.2" />
      <rect x="11" y="11" width="6" height="6" rx="1.2" />
    </svg>
  )
}
