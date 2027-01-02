// NativeApp.tsx — the phone app's shell (see shell.ts for why it exists).
// Loaded lazily by App.tsx, so the website never downloads it.
//
// Tabs: Artists · Albums · Tracks · Shelves · Tune — widest to narrowest, the
// website's order (James, 2026-10-10). The top is the suite's
// pulsing light bar and the screen's way back, and nothing else: no navbar,
// suite switcher, actions menu or sign-in (James, 2026-10-10 — an everyday app
// asks for an account only where a feature needs one: on the phone, only the
// podcast library's sync does, and it asks in Tune ▸ Podcasts). What's playing docks above the tab bar (MiniPlayer); tapping it opens
// the record full screen, which is the website's Now Playing unchanged — the
// turntable is the app.
//
// ⚠️ THE PAGE ITSELF SCROLLS, not an inner box. Now Playing, the shelves, the
// banners and Tune all measure against the window (`window.scrollY`,
// `navBarBottom()` finds this `<header>`), so the bars are `position: fixed`
// and `.jx-main` pads under them. Routing is still `lib/route.ts`'s hash
// routes, so every link inside a reused component lands on the right screen.
//
// Double-tap a tab to make it the one the app opens on (the suite convention;
// `homeTab`, the same setting as the website's starred tab).

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { requestSearch, useTabReorder, useBackCloses } from '@unisim/sdk'
import { BedsideHost } from '../components/Bedside'
import ErrorBanner from '../components/ErrorBanner'
import JukeboxShelves from '../components/JukeboxShelves'
import NowPlaying from '../components/NowPlaying'
import PlayerBar from '../components/PlayerBar'
import ScanBanner from '../components/ScanBanner'
import Settings, { YourJukebox } from '../components/Settings'
import SkippedBanner from '../components/SkippedBanner'
import About from '../components/About'
import Tidy from '../components/Tidy'
import BootRecord from '../components/BootRecord'
import { useBoot } from '../lib/boot'
import { haptic } from '../lib/haptics'
import { usePrefersReducedMotion } from '../lib/usePrefersReducedMotion'
import { NAVIGATED, arrivedByHistory, currentRoute, entryBelow, goHome, navigate, type Route, type View } from '../lib/route'
import { showRoute } from '../lib/morph'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { adoptOnce, useSettingsStore, type HomeTab, type ListTab } from '../stores/settingsStore'
import { discoverFirst } from '../lib/resume'
import { useLeaveEmptyStage } from '../lib/emptyStage'
import { albumsOfBigArtists, isFullAlbum, orderFrom, type LibraryOrder } from '../lib/libraryView'
import { libraryInGenre } from '../lib/genres'
import { matchAlbums, matchArtistNames, tabCounts } from '../lib/search'
import { AlbumScreen, ArtistScreen, QueueScreen } from './DetailScreens'
import { IconAlbums, IconArtists, IconBack, IconBin, IconBook, IconMix, IconPodcast, IconShelves, IconSongs, IconTune } from './icons'
import { PodcastMini, PodcastsTab, usePodcastInMini } from './PodcastScreens'
import { AudiobooksTab } from './AudiobookScreens'
// Loaded at start, not with the tab: it tells the player what follows a
// book's chapter, which must hold even if Audiobooks is never opened.
import '../stores/audiobookStore'
import { usePodcastStore } from '../stores/podcastStore'
import { startAlerts, useFindRequest } from '../lib/podcasts/alerts'
import { usePodcastAccountSync } from '../lib/podcasts/accountSync'
import { MixScreen } from './MixScreen'
import { openingTab, setTabHidden, shownTabs, withShownOrder } from '../lib/tabs'
import { AlbumsScreen, ArtistsScreen, SongsScreen } from './LibraryScreens'
import { MiniPlayer } from './MiniPlayer'
import { goBack } from './shell'
import { shownName } from '../lib/format'
import { WelcomeScreen } from './WelcomeScreen'
import { NewFeatures } from './whatsNew'
import { Welcome } from './Welcome'
import { useKeepAwake } from '../lib/keepAwake'
import { useHitsStore } from '../stores/hitsStore'
import { AboutAndHelp, YourMusic } from './TuneExtras'
import { isExampleOnly } from '../lib/exampleLibrary'
import { ArticleScreen, HelpScreen } from './HelpScreens'
import { useT, type MessageKey } from '../i18n'
import { PRODUCT_TITLE, useJukeboxTitle } from '../lib/jukeboxTitle'
import './native.css'
import { applyListDefaults, useHold } from './listDefaults'
import { bringPillBack, dismissPillUndo, usePillAway } from './pillAway'
import { UndoToast } from './UndoToast'
import { watchMusicLibrary } from '../lib/musicLibraryWatch'

// The Albums shelf is the phone app's front door, with "Listen to this" under
// it the first time (James, 2026-10-20: "I would like this to be the first
// view after importing a library (including existing) with the now resume
// playing card being the discovery card"). New installs get it from
// `DEFAULTS.homeTab`; phones already using the app are moved there ONCE —
// a tab or layout chosen afterwards sticks, as with every move in
// `settingsStore`'s `read()`.
const ALBUMS_HOME_KEY = 'jukebox:phone-albums-home-2026-10-20'
/** Moved this launch: the first render goes to the shelf, whatever screen it reopened on. */
let movedToAlbums = false
function adoptAlbumsHome(): void {
  if (!adoptOnce(ALBUMS_HOME_KEY)) return
  const s = useSettingsStore.getState()
  s.set('homeTab', 'albums')
  s.set('libraryColumns', { ...s.libraryColumns, albums: 'jukebox' })
  // Or `applyListDefaults` below would put the old layout straight back.
  const d = s.listDefaults
  if (d) s.set('listDefaults', { ...d, libraryColumns: { ...d.libraryColumns, albums: 'jukebox' } })
  discoverFirst(true)
  movedToAlbums = true
}
adoptAlbumsHome()

// …and after an import: from no library to one, Albums — even for somebody
// who starred another tab, because this is the first look at the new
// library. ⚠️ Not on the way back from the example library (`before.trying`):
// there "Resume listening" is how you get back to your own music (`resume.ts`).
useLibraryStore.subscribe((now, before) => {
  if (before.status !== 'empty' || before.trying) return
  if (now.status !== 'scanning' && now.status !== 'ready') return
  discoverFirst(true)
  if (useSettingsStore.getState().homeTab === 'albums') goHome()
  else navigate({ view: 'albums' })
})

// The lists open with their defaults (a tap on a list option lasts until the
// app is next opened; holding one makes it the default — `listDefaults.ts`).
// Here, at load, so the first render already reads them.
applyListDefaults()

type TabView = HomeTab | 'settings'

// Keys, not words: the labels are looked up as each render draws them, so a
// change of language in Tune this app reaches the tabs at once. The hover and
// screen-reader sentences are whole sentences per tab (a tab name dropped into
// a sentence would not take its grammar in every language).
const TABS: { view: TabView; label: MessageKey; home?: MessageKey; doubleTap?: MessageKey; nowHome?: MessageKey; Icon: () => JSX.Element }[] = [
  { view: 'artists', label: 'native.tab_artists', home: 'native.tab_home_artists', doubleTap: 'native.tab_double_tap_artists', nowHome: 'native.tab_now_home_artists', Icon: IconArtists },
  { view: 'albums', label: 'native.tab_albums', home: 'native.tab_home_albums', doubleTap: 'native.tab_double_tap_albums', nowHome: 'native.tab_now_home_albums', Icon: IconAlbums },
  { view: 'tracks', label: 'native.tab_tracks', home: 'native.tab_home_tracks', doubleTap: 'native.tab_double_tap_tracks', nowHome: 'native.tab_now_home_tracks', Icon: IconSongs },
  { view: 'jukebox', label: 'native.tab_shelves', home: 'native.tab_home_shelves', doubleTap: 'native.tab_double_tap_shelves', nowHome: 'native.tab_now_home_shelves', Icon: IconShelves },
  // Two turntables and a crossfader (James, 2026-11-05) — `MixScreen`.
  { view: 'mix', label: 'native.tab_mix', home: 'native.tab_home_mix', doubleTap: 'native.tab_double_tap_mix', nowHome: 'native.tab_now_home_mix', Icon: IconMix },
  // Shows to follow, an episode's place kept, speed, Up Next, downloads
  // (James, 2026-12-05) — `PodcastScreens`. Last for anybody who already had
  // the app (`normaliseOrder`).
  { view: 'podcasts', label: 'native.tab_podcasts', home: 'native.tab_home_podcasts', doubleTap: 'native.tab_double_tap_podcasts', nowHome: 'native.tab_now_home_podcasts', Icon: IconPodcast },
  // LibriVox's public-domain books (James, 2026-12-18) — `AudiobookScreens`.
  // Last for anybody who already had the app, as Podcasts was.
  { view: 'audiobooks', label: 'native.tab_audiobooks', home: 'native.tab_home_audiobooks', doubleTap: 'native.tab_double_tap_audiobooks', nowHome: 'native.tab_now_home_audiobooks', Icon: IconBook },
  { view: 'settings', label: 'native.tab_tune', Icon: IconTune },
]

/** Two taps on one tab within this long are a double tap. */
const DOUBLE_TAP_MS = 350
/** A hold on a tab, before "Set as default" shows. */
const TAB_HOLD_MS = 500

/** Screens of their own, which open at their top. */
const PAGE_VIEWS = new Set<View>(['playing', 'album', 'artist', 'settings', 'about', 'tidy', 'help'])
/** Where each screen was scrolled to, put back when you come back to it. */
const scrollMemory = new Map<string, number>()
const hashKey = () => location.hash || '#/'

const LIBRARY_VIEWS = new Set<View>(['albums', 'artists', 'tracks', 'jukebox', 'mix', 'album', 'artist'])

function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => currentRoute())
  // The route on screen, for `showRoute` to tell a Now Playing ↔ album change
  // (a morph, `lib/morph.ts`) from any other.
  const shown = useRef(route)
  useEffect(() => {
    const sync = () => showRoute(shown, currentRoute(), setRoute)
    window.addEventListener('popstate', sync)
    window.addEventListener(NAVIGATED, sync)
    window.addEventListener('hashchange', sync)
    return () => {
      window.removeEventListener('popstate', sync)
      window.removeEventListener(NAVIGATED, sync)
      window.removeEventListener('hashchange', sync)
    }
  }, [])
  return route
}

/** Which tab a screen belongs under, so the tab stays lit on an album. */
function tabOf(view: View): TabView | null {
  if (view === 'album') return 'albums'
  if (view === 'artist') return 'artists'
  if (view === 'about' || view === 'tidy' || view === 'help') return 'settings'
  if (view === 'playing' || view === 'queue') return null
  return view as TabView
}

export default function NativeApp() {
  const t = useT()
  const route = useRoute()
  // Opened on Now Playing with nothing on: the library instead (`lib/emptyStage.ts`).
  useLeaveEmptyStage()
  // The screen stays on while Hits is looking songs up (James, 2026-11-13:
  // "set the app to stay open when it's looking up awards etc"). On the iPhone
  // the pass stops the moment the app leaves the screen, so a phone that
  // locks itself halfway leaves it stuck. Only while a pass runs and the app
  // is in front; the screen locks as usual once it is done (`lib/keepAwake.ts`).
  // ⚠️ `waiting` too: a service's "slow down" ends the pass and schedules the
  // next, and following `busy` alone let the phone lock in that gap (James,
  // 2026-11-14, mid-awards).
  useKeepAwake(useHitsStore((s) => s.busy || s.waiting))
  // The example library is loaded: a red dot on the Tune tab (`YourMusic`).
  const onExample = useLibraryStore((s) => s.trying || isExampleOnly(s.roots))
  const status = useLibraryStore((s) => s.status)
  const hydrate = useLibraryStore((s) => s.hydrate)
  const ceremony = usePlayerStore((s) => s.ceremony)
  const skipCeremony = usePlayerStore((s) => s.skipCeremony)
  const homeTab = useSettingsStore((s) => s.homeTab)
  const setSetting = useSettingsStore((s) => s.set)
  const [query, setQuery] = useState('')
  /** Each list's order. Random is remembered as a preference and gets a fresh shuffle each launch (the website's rule). */
  const [orders, setOrders] = useState<Record<ListTab, LibraryOrder>>(() => {
    const stored = useSettingsStore.getState().libraryOrder
    return { artists: orderFrom(stored.artists), albums: orderFrom(stored.albums), tracks: orderFrom(stored.tracks) }
  })
  const listProps = (tab: ListTab) => ({
    query,
    setQuery,
    order: orders[tab],
    setOrder: (order: LibraryOrder) => setOrders((all) => ({ ...all, [tab]: order })),
    genre: route.home ? undefined : route.genre,
    counts,
  })
  const lastTap = useRef<{ view: TabView; at: number } | null>(null)
  const openTabAtTop = useRef(false)
  // Hold a tab for "Set as default" (James, 2026-10-11: "Allow long tap on the
  // navigation icons to give the choice to 'Set default'") — the double tap's
  // job, said out loud. With a MOUSE it is that and nothing else; `tabHold`
  // swallows the click that ends the hold.
  const [tabMenu, setTabMenu] = useState<TabView | null>(null)
  const tabHold = useRef<{ timer: number; fired: boolean } | null>(null)
  const startTabHold = (target: TabView) => {
    if (tabHold.current) window.clearTimeout(tabHold.current.timer)
    if (target === 'settings') return
    const h = { timer: 0, fired: false }
    h.timer = window.setTimeout(() => {
      h.fired = true
      haptic('thunk')
      setTabMenu(target)
    }, TAB_HOLD_MS)
    tabHold.current = h
  }
  const cancelTabHold = () => {
    if (tabHold.current) window.clearTimeout(tabHold.current.timer)
  }

  // ⚠️ With a FINGER a hold picks the tab up (James, 2026-11-02: "do like
  // Blackbook - drag to change order, ability to hide a tab"; the suite rule
  // in BRANDING.md, built first in BlackBook's NativeApp). Drag it along the
  // bar and the others make room; drop it on the bin that rises above the bar
  // to hide it (Undo; the eye in Tune ▸ Your library ▸ Tabs brings it back);
  // let go where it was and the "Set as default" bubble shows, as ever.
  // Tune stays last and can't be picked up; the last tab shown can't be binned.
  // The hold and the drag are the SDK phone kit's `useTabReorder` (@unisim/sdk
  // 0.230.0, where this file's own copy went, with BlackBook's). What stays
  // here is Jukebox's: the bar, the bin's look and words, the Undo, the
  // "Set as default" bubble for a tab let go where it was (the kit's
  // `onDropInPlace`, 0.231.0), and the haptics (`lib/haptics` through the
  // kit's `onHaptic`, 0.231.0: the Taptic Engine on an iPhone, and on Android
  // one buzz, not the kit's `navigator.vibrate` on top of Capacitor's).
  const tabOrder = useSettingsStore((s) => s.tabOrder)
  const hiddenTabs = useSettingsStore((s) => s.hiddenTabs)
  const shown = useMemo(() => shownTabs(tabOrder, hiddenTabs), [tabOrder, hiddenTabs])
  // The tab in the bin, and the order and hidden tabs from before it went
  // there, which Undo puts back exactly.
  const [binned, setBinned] = useState<{ tab: HomeTab; tabOrder: HomeTab[]; hiddenTabs: HomeTab[] } | null>(null)
  const reorder = useTabReorder<HomeTab>({
    tabs: shown,
    onReorder: (order) => {
      const s = useSettingsStore.getState()
      s.set('tabOrder', withShownOrder(s.tabOrder, order))
    },
    // The same as the tab's eye in Tune ▸ Tabs (2026-11-20): one write of
    // the hidden tabs and the order, the tab at the bottom of Hidden.
    onBin: (tab) => {
      const s = useSettingsStore.getState()
      setBinned({ tab, tabOrder: s.tabOrder, hiddenTabs: s.hiddenTabs })
      s.patch(setTabHidden(s.tabOrder, s.hiddenTabs, tab, true))
    },
    // Picked up: any bubble goes. Let go where it was (nothing moved, nothing
    // binned): the "Set as default" bubble, as a hold always did.
    onLift: () => setTabMenu(null),
    onDropInPlace: (tab) => setTabMenu(tab),
    // A thunk as it is picked up; a tick as the others make room, and as the
    // finger reaches or leaves the bin. Nothing as it is let go.
    onHaptic: (moment) => {
      if (moment === 'lift') haptic('thunk')
      else if (moment !== 'drop') haptic('tick')
    },
  })
  // The pill swiped away (`pillAway.ts`): gone until something plays, with
  // an Undo for a few seconds, as a binned tab has.
  const pillHidden = usePillAway((s) => s.hidden)
  const pillUndo = usePillAway((s) => s.undo)
  useEffect(() => {
    if (!pillUndo) return
    const timer = window.setTimeout(dismissPillUndo, 6000)
    return () => window.clearTimeout(timer)
  }, [pillUndo])
  // The Undo after a tab goes in the bin, for a few seconds.
  useEffect(() => {
    if (!binned) return
    const timer = window.setTimeout(() => setBinned(null), 6000)
    return () => window.clearTimeout(timer)
  }, [binned])
  // Any tap elsewhere puts the bubble away.
  useBackCloses(() => setTabMenu(null), tabMenu !== null)
  useEffect(() => {
    if (!tabMenu) return
    const away = (e: PointerEvent) => {
      if (!(e.target instanceof Element && e.target.closest('.jx-tab-pop'))) setTabMenu(null)
    }
    const timer = window.setTimeout(() => document.addEventListener('pointerdown', away), 0)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerdown', away)
    }
  }, [tabMenu])
  const [homeFlash, setHomeFlash] = useState<TabView | null>(null)

  // A hidden tab can't be the one the app opens on: the first shown one is.
  const view: View = route.home ? openingTab(homeTab, tabOrder, hiddenTabs) : route.view

  // The first look's "Listen to this" lasts until that Albums view is left
  // (`discoverFirst` above); after it, "Resume listening" as ever.
  const lastView = useRef(view)
  // A launch that reopened on an album or Tune (a WebView reload keeps the
  // address) still starts on the shelf. ⚠️ From here, not at load: `goHome`
  // can step back through history, and the `popstate` that ends it would
  // land before `useRoute` above was listening.
  useEffect(() => {
    if (!movedToAlbums) return
    movedToAlbums = false
    goHome()
  }, [])
  useEffect(() => {
    if (lastView.current === 'albums' && view !== 'albums') discoverFirst(false)
    lastView.current = view
  }, [view])

  // While searching, each library tab says how many it has (the website's tab
  // counts) — the only way to know the tab you are NOT on has answers. From
  // `lib/search`, with the tabs' own filters, so a count never disagrees
  // with the list it stands for.
  const albums = useLibraryStore((s) => s.albums)
  const tracks = useLibraryStore((s) => s.tracks)
  const fullOnly = useSettingsStore((s) => s.fullAlbumsOnly)
  const artistsMin3 = useSettingsStore((s) => s.artistsMin3)
  const genre = route.home ? undefined : route.genre
  const counts = useMemo(() => {
    if (!query.trim()) return null
    const seen = genre ? libraryInGenre(albums, tracks, genre) : { albums, tracks }
    const all = tabCounts(seen.albums, seen.tracks, query)
    return {
      ...all,
      ...(fullOnly ? { albums: matchAlbums(seen.albums.filter(isFullAlbum), query).length } : {}),
      ...(artistsMin3 ? { artists: matchArtistNames(albumsOfBigArtists(seen.albums), query).length } : {}),
    } as Record<ListTab, number>
  }, [albums, tracks, query, genre, fullOnly, artistsMin3])
  const hasLibrary = status === 'ready' || status === 'scanning'
  const playing = view === 'playing'
  // The Mix tab is its own instrument: no mini player over the decks.
  const mixing = view === 'mix'
  // The podcast's own player is what the mini player would open.
  const podcastPlayer = view === 'podcasts' && route.pod === 'playing'

  // The phone's own warm grounds, under the page as well as in it.
  useEffect(() => {
    document.documentElement.classList.add('jx-phone')
    return () => document.documentElement.classList.remove('jx-phone')
  }, [])

  useEffect(() => {
    void hydrate()
    // The iPhone's Music library read again by itself whenever it has changed
    // since Jukebox last read it (`lib/musicLibraryWatch.ts`).
    watchMusicLibrary()
  }, [hydrate])

  // Signed in, the podcast library follows the account (James, 2026-12-10).
  usePodcastAccountSync()

  // The podcast library (and, on the iPhone, whatever the engine played while
  // the app was away) — read once, whichever tab opens.
  useEffect(() => {
    void usePodcastStore.getState().hydrate()
    // Podcast alerts: the phone's list kept current, a check if it's been a
    // while, and a tapped notification opening its results on the Find page.
    startAlerts((term) => {
      useFindRequest.getState().ask(term)
      navigate({ view: 'podcasts', pod: 'find' })
    })
  }, [])
  const podcastInMini = usePodcastInMini()

  // A new screen opens at its top; one you go back to is as you left it.
  // ⚠️ A TAB TAP IS ALWAYS NEW, though it may travel by history (tabs step
  // back to the library level first, `planNavigation`), which would put the
  // old scroll back (James, 2026-10-11: "If I scroll down on albums then
  // switch to tunes it is at the same scroll position but it should open at
  // the top"). `openTabAtTop` is set by the tap and spent here.
  useLayoutEffect(() => {
    if (openTabAtTop.current) {
      openTabAtTop.current = false
      window.scrollTo(0, 0)
      requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, 0)))
      return
    }
    // ⚠️ NOT when the sleeve is travelling back up to this page (`lib/morph.ts`,
    // `jb-morph-open`): it lands in the page's header, so the page opens at
    // its top. Put back where the list was scrolled to, the header was above
    // the screen and the sleeve flew up out of sight (James, 2026-12-05:
    // "Scroll down the list of episodes … tap the artwork and it doesn't seem
    // right when it jumps up").
    if (document.documentElement.classList.contains('jb-morph-open')) {
      window.scrollTo(0, 0)
      return
    }
    if (arrivedByHistory()) {
      const y = scrollMemory.get(hashKey())
      if (y !== undefined) {
        window.scrollTo(0, y)
        requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)))
      }
      return
    }
    if (PAGE_VIEWS.has(route.view) || (route.view === 'podcasts' && route.pod) || (route.view === 'audiobooks' && route.book)) window.scrollTo(0, 0)
  }, [route.view, route.albumId, route.artist, route.article, route.pod, route.showId, route.book])

  useEffect(() => {
    try {
      history.scrollRestoration = 'manual'
    } catch { /* not allowed here */ }
    let frame = 0
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0
        scrollMemory.set(hashKey(), window.scrollY)
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])

  // Any tap cuts the ceremony short, as on the website (App.tsx says why).
  useEffect(() => {
    if (!ceremony) return
    const skip = () => skipCeremony()
    const timer = setTimeout(() => document.addEventListener('click', skip), 0)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('click', skip)
    }
  }, [ceremony, skipCeremony])

  useEffect(() => {
    if (!homeFlash) return
    const timer = window.setTimeout(() => setHomeFlash(null), 900)
    return () => window.clearTimeout(timer)
  }, [homeFlash])

  const boot = useBoot(status === 'loading')
  if (boot === 'blank') return null
  // A slow read (a phone's cold start): a turning record, not the front door.
  if (boot === 'waiting') return <BootRecord />

  // The bar as it stands: the shown tabs in their order — or, while one is
  // held, the order it would drop into — then Tune.
  const bar = [...reorder.order, 'settings' as const].map((v) => TABS.find((x) => x.view === v)!)
  const welcome = !hasLibrary && LIBRARY_VIEWS.has(view)
  const tab = tabOf(view)
  const showTabs = !playing && !welcome

  const tapTab = (target: TabView) => {
    if (tabHold.current?.fired) {
      tabHold.current = null
      return
    }
    const now = performance.now()
    const last = lastTap.current
    lastTap.current = { view: target, at: now }
    const double = target !== 'settings' && last?.view === target && now - last.at < DOUBLE_TAP_MS
    if (double) {
      lastTap.current = null
      setSetting('homeTab', target)
      setHomeFlash(target)
    }
    // Its tab again, deeper in: up one level a tap (James, 2026-12-05: "now
    // playing on podcast, click podcast tab, takes you to that podcast then
    // again would be the main podcasts list").
    if (tab === target && target === 'podcasts' && route.view === 'podcasts' && route.pod) {
      const pods = usePodcastStore.getState()
      const feedUrl = pods.lib.current?.feedUrl
      const showId = route.pod === 'playing' && feedUrl
        ? pods.lib.shows.find((s) => s.feedUrl === feedUrl)?.id
          ?? Object.entries(pods.exploring).find(([, e]) => e.feedUrl === feedUrl)?.[0]
        : undefined
      navigate(showId ? { view: 'podcasts', pod: 'show', showId } : { view: 'podcasts' })
      return
    }
    // On a book's page: back to the Audiobooks page.
    if (tab === target && target === 'audiobooks' && route.view === 'audiobooks' && route.book) {
      navigate({ view: 'audiobooks' })
      return
    }
    if (tab === target && route.view === target) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      // Already on the tab: open its search (James, 2026-10-17). A double
      // tap is for making it the default, so its second tap shuts it again.
      // Dispatched here, inside the tap, so the focus brings the keyboard up.
      requestSearch(!double)
    } else {
      openTabAtTop.current = true
      // A flick still gliding on the iPhone carries on after a scrollTo, so
      // the new tab would open part-way down: stop it first, for a frame.
      const root = document.documentElement
      root.style.overflow = 'hidden'
      requestAnimationFrame(() => { root.style.overflow = '' })
      navigate({ view: target })
    }
  }

  return (
    <div className={`jx${playing ? ' jx-stage' : ''}${showTabs ? ' jx-tabbed' : ''}${mixing ? ' jx-mixing' : ''}${podcastPlayer ? ' jx-pod-playing' : ''}${playing || podcastPlayer ? ' jx-nobar' : ''}`}>
      <header className="jx-top">
        <div className="jx-strip" aria-hidden />
        <TopBar view={view} route={route} />
      </header>

      <main className="jx-main">
        <ErrorBanner />
        {!playing && <SkippedBanner />}
        <ScanBanner showRefusals={LIBRARY_VIEWS.has(view)} />
        {/* No "this is the demo" banner (James, 2026-10-12): a red dot on the
            Tune tab instead, and Tune's Your music card lit up as the way to
            swap in your own music when you're ready. */}

        {view === 'settings' ? (
          // Your music and About & help first (the website's menu), then Tune
          // this app's own sections; its heading is this page's (native.css).
          <div className="jx-page jx-tune jx-tune-settings">
            <h1 className="jx-h1">{t('native.tune_title')}</h1>
            {/* Who it belongs to, first (James, 2026-11-02: "Put it at the top"). */}
            <YourJukebox />
            <YourMusic />
            <AboutAndHelp />
            <Settings />
          </div>
        ) : view === 'about' ? (
          <div className="jx-page jx-tune"><About /></div>
        ) : view === 'help' ? (
          route.article ? <ArticleScreen key={route.article} id={route.article} /> : <HelpScreen />
        ) : view === 'tidy' ? (
          <div className="jx-page jx-tune"><Tidy /></div>
        ) : view === 'podcasts' ? (
          <PodcastsTab route={route} />
        ) : view === 'audiobooks' ? (
          <AudiobooksTab route={route} />
        ) : welcome ? (
          <WelcomeScreen />
        ) : view === 'queue' ? (
          <QueueScreen />
        ) : view === 'album' && route.albumId ? (
          <AlbumScreen albumId={route.albumId} />
        ) : view === 'artist' && route.artist ? (
          <ArtistScreen name={route.artist} />
        ) : playing ? (
          <div className="jx-playing"><NowPlaying /></div>
        ) : view === 'mix' ? (
          <MixScreen />
        ) : view === 'jukebox' ? (
          <div className="jx-page jx-tune">
            <h1 className="jx-h1">{t('native.shelves_heading')}</h1>
            <JukeboxShelves />
          </div>
        ) : view === 'artists' ? (
          <ArtistsScreen key={`artists${route.genre ?? ''}`} {...listProps('artists')} />
        ) : view === 'tracks' ? (
          <SongsScreen key={`tracks${route.genre ?? ''}`} {...listProps('tracks')} />
        ) : (
          <AlbumsScreen key={`albums${route.genre ?? ''}`} {...listProps('albums')} />
        )}
      </main>

      {/* On an iPad held sideways Now Playing still wants the website's bar
          (it steps aside below `lg`, where the stage has its own transport). */}
      {playing && <PlayerBar onStage />}

      {showTabs && (
        <div className="jx-dock">
          {!mixing && !podcastPlayer && !pillHidden && (podcastInMini ? <PodcastMini /> : <MiniPlayer />)}
          <nav ref={reorder.barRef} className="jx-tabs" aria-label="Jukebox" style={{ gridTemplateColumns: `repeat(${bar.length}, 1fr)` }}>
            {bar.map(({ view: target, label, home, doubleTap, Icon }) => (
              <button
                key={target}
                type="button"
                data-tab={target}
                className={`jx-tab${homeFlash === target ? ' flash' : ''}${reorder.dragging === target ? ' lifted' : ''}`}
                aria-current={tab === target ? 'page' : undefined}
                onClick={() => tapTab(target)}
                {...(target === 'settings' ? {} : reorder.tabProps(target as HomeTab))}
                onPointerDown={(e) => { if (e.pointerType === 'mouse' && e.button <= 0) startTabHold(target) }}
                onPointerUp={cancelTabHold}
                onPointerLeave={cancelTabHold}
                onPointerCancel={cancelTabHold}
                onContextMenu={(e) => e.preventDefault()}
                title={!home || !doubleTap ? undefined : homeTab === target ? t(home) : t(doubleTap)}
              >
                <Icon />
                <span>{t(label)}</span>
                {counts && target in counts && (
                  <i className="jx-count" aria-label={t.plural('native.tab_count_found', counts[target as ListTab])}>
                    {t.num(counts[target as ListTab])}
                  </i>
                )}
                {homeTab === target && <i className="jx-home-dot" aria-hidden />}
                {target === 'settings' && onExample && <i className="jx-alert-dot" aria-label={t('native.use_own_music')} />}
              </button>
            ))}
            {tabMenu && (() => {
              const at = bar.findIndex((tab) => tab.view === tabMenu)
              const isHome = homeTab === tabMenu
              return (
                // The first tab's bubble keeps to the screen: pinned left, its arrow still on the tab.
                <div
                  className={`jx-tab-pop${at === 0 ? ' edge' : ''}`}
                  style={at === 0
                    ? ({ left: '8px', '--jx-pop-arrow': `calc(${(0.5 / bar.length) * 100}vw - 8px)` } as React.CSSProperties)
                    : { left: `${((at + 0.5) / bar.length) * 100}%` }}
                >
                  {isHome ? (
                    <span>{t('native.tab_is_default')}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSetting('homeTab', tabMenu as HomeTab)
                        setHomeFlash(tabMenu)
                        setTabMenu(null)
                      }}
                    >
                      {t('native.tab_set_default')}
                    </button>
                  )}
                </div>
              )
            })()}
          </nav>
        </div>
      )}
      {showTabs && reorder.showBin && (
        <div ref={reorder.binRef} className={`jx-tabbin${reorder.overBin ? ' hot' : ''}`} aria-hidden>
          <IconBin />
          <span>{t(reorder.overBin ? 'native.tab_bin_drop' : 'native.tab_bin_hint')}</span>
        </div>
      )}
      {showTabs && binned && (
        <UndoToast
          text={t('native.tab_binned', { tab: t(TABS.find((x) => x.view === binned.tab)!.label), tune: t('native.tab_tune') })}
          of={binned}
          onUndo={() => {
            useSettingsStore.getState().patch({ tabOrder: binned.tabOrder, hiddenTabs: binned.hiddenTabs })
            setBinned(null)
          }}
          onDismiss={() => setBinned(null)}
        />
      )}
      {showTabs && pillUndo && !binned && (
        <UndoToast low text={t('native.mini_away')} of="pill" onUndo={bringPillBack} onDismiss={dismissPillUndo} />
      )}
      {homeFlash && (
        <p aria-live="polite" className="jx-sr">
          {(() => {
            const said = TABS.find((tab) => tab.view === homeFlash)?.nowHome
            return said ? t(said) : null
          })()}
        </p>
      )}
      <BedsideHost />
      {/* "New features", once after an update (whatsNew.tsx). */}
      <NewFeatures />
      {/* The welcome, then (on a fresh install) which tabs go on the bar (Welcome.tsx). */}
      <Welcome tabs={TABS} />
    </div>
  )
}

/** The row under the light bar: the way back, or the app's name at the top level. */
function TopBar({ view, route }: { view: View; route: Route }) {
  const t = useT()
  // No "Now playing" bar on either player (James, 2026-12-05: "No need for
  // the now playing bar at the top, it's obvious"). The way out is the swipe
  // back, the tabs, or (a podcast) the sleeve to its show.
  if (view === 'playing' || (view === 'podcasts' && route.pod === 'playing')) return null
  const up: { label: string; to: () => void } | null =
    view === 'podcasts' && route.pod
      ? { label: t('native.tab_podcasts'), to: () => navigate({ view: 'podcasts' }) }
      : view === 'queue'
      ? { label: t('native.now_playing'), to: () => navigate({ view: 'playing' }) }
      : view === 'album' && entryBelow()?.view === 'queue'
        ? { label: t('player.up_next'), to: () => navigate({ view: 'queue' }) }
      : view === 'album'
        ? { label: t('native.tab_albums'), to: () => navigate({ view: 'albums' }) }
        : view === 'artist'
          ? { label: t('native.tab_artists'), to: () => navigate({ view: 'artists' }) }
          : view === 'about' || view === 'tidy' || (view === 'help' && !route.article)
            ? { label: t('native.tab_tune'), to: () => navigate({ view: 'settings' }) }
            : view === 'help'
              ? { label: t('native.knowledge_base'), to: () => navigate({ view: 'help' }) }
              : null
  if (up) {
    return (
      <div className="jx-bar">
        <button type="button" className="jx-back wide" onClick={() => goBack(up.to)}>
          <IconBack />
          <span>{up.label}</span>
        </button>
        {route.artist && view === 'artist' ? <span className="jx-bar-title">{shownName(route.artist)}</span> : null}
      </div>
    )
  }
  return (
    <div className="jx-bar">
      <Brand />
    </div>
  )
}

/** How long the needle-drop egg takes, arm in to arm away (native.css). */
const NEEDLE_DROP_MS = 2200

/** `text` with `bold` (the accent part of the name) in <b>, once. */
function withBold(text: string, bold: string | null) {
  const at = bold ? text.indexOf(bold) : -1
  if (!bold || at < 0) return text
  return (
    <>
      {text.slice(0, at)}
      <b>{bold}</b>
      {text.slice(at + bold.length)}
    </>
  )
}

/**
 * The name, with an easter egg (James, 2026-10-12): hold it and a little tone
 * arm swings over and drops its needle on the "o" of Jukebox, the light bar
 * above flickers like a level meter while it plays, and the arm lifts away.
 * "Jukebox" is the brand and never translated, so the "o" is always there —
 * in "Bradley’s Jukebox" too, where the owner takes Universal's accent.
 */
function Brand() {
  const reduced = usePrefersReducedMotion()
  const hold = useHold()
  const [drops, setDrops] = useState(0)
  const dropping = useRef(0)
  useEffect(() => () => window.clearTimeout(dropping.current), [])
  const drop = (el: Element | null) => {
    if (reduced || dropping.current) return
    setDrops((n) => n + 1)
    const top = el?.closest('.jx-top')
    top?.classList.add('jx-dropping')
    // The needle lands about 45% of the way through.
    window.setTimeout(() => haptic('tick'), NEEDLE_DROP_MS * 0.45)
    dropping.current = window.setTimeout(() => {
      dropping.current = 0
      top?.classList.remove('jx-dropping')
    }, NEEDLE_DROP_MS)
  }
  const ref = useRef<HTMLSpanElement>(null)
  // "Bradley’s Jukebox", "Your Jukebox" or "Universal Jukebox" — the account's
  // choice, or "Whose jukebox is this?" with no account (`lib/jukeboxTitle.ts`).
  const title = useJukeboxTitle()
  const text = title?.text ?? PRODUCT_TITLE
  const at = text.indexOf('Jukebox')
  const bold = title ? title.accent : 'Universal'
  if (at < 0) return <span className="jx-brand">{withBold(text, bold)}</span>
  return (
    <span ref={ref} className="jx-brand" {...hold.bind(() => drop(ref.current))}>
      {withBold(text.slice(0, at), bold)}Jukeb
      <span className="jx-brand-o">
        o
        {drops > 0 && (
          <svg key={drops} className="jx-needle" viewBox="0 0 24 24" aria-hidden>
            <circle cx="20" cy="4" r="2.6" />
            <path d="M20 4 L7 16" />
            <path className="head" d="M7 16 L4.5 19.5" />
          </svg>
        )}
      </span>
      {withBold(`x${text.slice(at + 'Jukebox'.length)}`, bold)}
    </span>
  )
}
