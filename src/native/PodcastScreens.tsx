// PodcastScreens.tsx — the Podcasts tab (James, 2026-12-05: "Could we add an
// Overcast-like podcast tab to Jukebox?" … "we don't need smart speed or voice
// boost"). The shows followed, a show's episodes, Find (Apple's directory, a
// pasted feed, OPML), Up Next, Downloads, and the podcast's own player. The
// state is `stores/podcastStore.ts`; the lists keep the suite's rules (swipe
// left uncovers Remove with a few seconds' Undo, swipe right the list's second
// action, a hold selects several).

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BottomSheet, ChipToggle, CycleDots, SwipeGroup, SwipeRow, openThenFocus, phoneConfirm, useHoldSelect, useSearchRequests, useUndo } from '@unisim/sdk'
import { useT } from '../i18n'
import { navigate, type Route } from '../lib/route'
import { clock, totalTime } from '../lib/format'
import { haptic } from '../lib/haptics'
import { isNativeShell, nativePlatform } from '../lib/nativeFile'
import { hasNativeImporter, pickTextWithNativePicker } from '../lib/nativeImport'
import { saveTextFile } from '../lib/saveText'
import { canDownload } from '../lib/podcasts/downloads'
import { fractionPlayed, isFollowing, isMembersFeed, isPlayed, sameShow, newCount, shownOrder, unplayedCount, withoutShort, type EpisodeRef, type FollowedShow, type PodcastLibrary } from '../lib/podcasts/library'
import { appleLookupUrl, appleTopUrls, countryOf, looksLikeFeedUrl, normaliseFeedUrl, parseAppleSearch, parseAppleTop, pickSuggestions, type ChartShow, type FoundShow } from '../lib/podcasts/search'
import { formatSpeed } from '../lib/podcasts/speed'
import { SpeedWheel } from './SpeedWheel'
import { WheelSheet } from '@unisim/sdk'
import '../components/valueWheel.css'
import { ShowsOrderIcon } from '../components/WheelIcons'
import { podcastShown, refOf, usePodcastStore, type FeedProblem } from '../stores/podcastStore'
import { usePlayerStore, currentTrack } from '../stores/playerStore'
import { useSettingsStore, type PodcastOrder } from '../stores/settingsStore'
import { useKeepAwake } from '../lib/keepAwake'
import PlayModes from '../components/PlayModes'
import OneLineTitle from '../components/OneLineTitle'
import { PullDrawer } from './PullDrawer'
import { PullHint, SearchBox } from './LibraryScreens'
import { markTipSeen } from '../lib/tips'
import { useHold } from './listDefaults'
import { ResumeChooser, useMiniHold } from './ResumeChooser'
import { usePillSwipeAway } from './pillAway'
import FoldUp from '../components/FoldUp'
import { PlayedGlyph } from '../components/PodcastModeGlyphs'
import { PodcastDeck } from '../components/Deck'
import { rgba, useArtColour } from '../lib/sleeveColour'
import { chapterAt, chaptersFromNotes, linkTimes, parseJsonChapters, type Chapter } from '../lib/podcasts/chapters'
import { getJson } from '../lib/podcasts/net'
import { bookIdOf } from '../lib/audiobooks/archive'
import { appleEpisodeSearchUrl, parseAppleEpisodes, refOfFound, type FoundEpisode } from '../lib/podcasts/episodeSearch'
import { addAlert, alertsSupported, removeAlert, restoreAlerts, useFindRequest } from '../lib/podcasts/alerts'
import type { PodcastAlert } from '../stores/settingsStore'
import { artSrc, initArtCache, useArt } from '../lib/podcasts/artCache'
import { useRevealWhenOpened } from '../lib/revealAboveBars'
import { VinylRecordFace } from '../components/decks/VinylRecord'
import { ShelfRow } from '../components/Shelf'
import { fallbackHue } from '../lib/art'
import { IconBell, IconShuffle, IconBack15, IconDownload, IconDownloaded, IconForward30, IconGrip, IconMore, IconPause, IconPlay, IconPlus, IconPodcast, IconQueue, IconSearch } from './icons'
import { UndoToast } from './UndoToast'
import { seekPodcastBy, useHoldToSeek } from '../lib/holdToSeek'
import './podcasts.css'

type T = ReturnType<typeof useT>

// ── Small pieces ─────────────────────────────────────────────────────────────

/**
 * A show's or episode's picture, from its own host. http is asked for as https
 * (the phone refuses plain http). `fallback` (the show's picture) is tried when
 * `src` is missing or won't load, before the drawn podcast mark.
 */
// The kept pictures, read into memory as soon as the app starts (`artCache.ts`).
if (typeof window !== 'undefined') void initArtCache()

export function Art({ src, fallback, className = '' }: { src?: string; fallback?: string; className?: string }) {
  const [broken, setBroken] = useState(0)
  useEffect(() => setBroken(0), [src, fallback])
  const tries = [src, fallback].filter((u): u is string => !!u && !!u.trim()).map((u) => u.replace(/^http:\/\//i, 'https://'))
  const source = tries[broken]
  // The phone's own small copy once kept (`artCache.ts`), else the address.
  // Keyed by the SOURCE, so the copy arriving changes the picture in place.
  const url = useArt(source)
  return (
    <span className={`jx-pod-art ${className}`} aria-hidden>
      {url ? <img key={source} src={url} alt="" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken((n) => n + 1)} /> : <IconPodcast />}
    </span>
  )
}

/**
 * Play an episode, then open the player once its sound has started (at most
 * 0.7 s later), the show's sleeve travelling onto the deck (`lib/morph.ts`).
 *
 * ⚠️ IN THAT ORDER (2026-12-05, from frame-by-frame recordings in the iOS
 * Simulator): the iPhone's engine starting the sound in the middle of the
 * view transition ended it after ~65 ms, so the screen just cut to the
 * player. An album's Play holds its page the same way while the record cues.
 */
/** `list` in an order fixed by `seed`: the same shuffle until the seed changes. */
function shuffled<T>(list: readonly T[], seed: number): T[] {
  const out = [...list]
  let x = Math.floor(seed * 2 ** 31) || 1
  for (let i = out.length - 1; i > 0; i--) {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    const j = x % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** One empty list, so the search's memo isn't remade on every render. */
const NO_EPISODES: readonly never[] = []

function playThenOpen(ep: EpisodeRef): void {
  const open = () => navigate({ view: 'podcasts', pod: 'playing' })
  void usePodcastStore.getState().play(ep)
  const started = (s: ReturnType<typeof usePodcastStore.getState>) => s.player.id === ep.id && s.player.playing
  if (started(usePodcastStore.getState())) return open()
  let done = false
  const finish = () => {
    if (done) return
    done = true
    stop()
    window.clearTimeout(timer)
    open()
  }
  const stop = usePodcastStore.subscribe((s) => { if (started(s)) finish() })
  const timer = window.setTimeout(finish, 700)
}

function dateText(t: T, ms: number | undefined): string {
  if (!ms) return ''
  const d = new Date(ms)
  const sameYear = d.getFullYear() === new Date().getFullYear()
  try {
    return new Intl.DateTimeFormat(t.locale, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }).format(d)
  } catch {
    return d.toDateString()
  }
}

function lengthText(sec: number | undefined): string {
  return sec && sec > 0 ? totalTime([{ durationSec: sec }]) : ''
}

function problemText(t: T, p: FeedProblem): string {
  switch (p) {
    case 'blocked': return t('podcasts.problem_blocked')
    case 'http': return t('podcasts.problem_http')
    case 'empty': return t('podcasts.problem_empty')
    case 'not-a-feed': return t('podcasts.problem_not_a_feed')
    default: return t('podcasts.problem_offline')
  }
}

/** Every episode the app knows about, by id: the feeds, Up Next and the one on now. */
function useEpisodeIndex(): Map<string, EpisodeRef & { notes?: string }> {
  const feeds = usePodcastStore((s) => s.feeds)
  const lib = usePodcastStore((s) => s.lib)
  return useMemo(() => {
    const map = new Map<string, EpisodeRef & { notes?: string }>()
    for (const q of lib.queue) map.set(q.id, q)
    if (lib.current) map.set(lib.current.id, lib.current)
    for (const f of Object.values(feeds)) for (const ep of f.episodes) map.set(ep.id, { ...refOf(ep, f.show), notes: ep.notes })
    return map
  }, [feeds, lib])
}

/**
 * Search a show's episodes, folded away above the page and pulled down to
 * open, as an album's songs are (`useFindWithin` on the album page; James,
 * 2026-12-06: "Check podcasts have the same features as albums"). The title
 * and the show notes are searched, ignoring case and accents.
 */
function useFindEpisodes<E extends { title: string; notes?: string }>(episodes: readonly E[], label: string) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const q = fold(query.trim())
  const shown = open || q !== ''
  const found = useMemo(() => (q ? episodes.filter((e) => fold(e.title).includes(q) || fold(e.notes ?? '').includes(q)) : [...episodes]), [episodes, q])
  const box = (
    <PullDrawer
      shown={shown}
      onOpen={() => setOpen(true)}
      onScrolledAway={q ? undefined : () => setOpen(false)}
      onPullAgain={() => input.current?.focus({ preventScroll: true })}
    >
      <SearchBox
        input={input}
        query={query}
        setQuery={setQuery}
        label={label}
        onClose={() => {
          setQuery('')
          setOpen(false)
          input.current?.blur()
        }}
      />
    </PullDrawer>
  )
  return { box, found, searching: q !== '' }
}

/** Lower case, accents gone: "Café" finds "cafe". */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
}

function SelectBar({ count, children, onDone }: { count: number; children: ReactNode; onDone(): void }) {
  const t = useT()
  return (
    <div className="jx-select-bar">
      <div className="jx-pod-selbar">
        <b>{t.plural('podcasts.selected', count)}</b>
        <span className="jx-pod-selbar-actions">
          {children}
          <button type="button" className="jx-link" onClick={onDone}>{t('common.done')}</button>
        </span>
      </div>
    </div>
  )
}

// ── The tab ──────────────────────────────────────────────────────────────────

export function PodcastsTab({ route }: { route: Route }) {
  const hydrate = usePodcastStore((s) => s.hydrate)
  const refreshAll = usePodcastStore((s) => s.refreshAll)
  useEffect(() => {
    void hydrate().then(() => refreshAll())
  }, [hydrate, refreshAll])
  switch (route.pod) {
    case 'show':
      return <ShowScreen key={route.showId} id={route.showId ?? ''} />
    case 'find':
      return <FindScreen />
    case 'upnext':
      return <UpNextScreen />
    case 'downloads':
      return <DownloadsScreen />
    case 'playing':
      return <PodcastPlayer />
    default:
      return <PodcastHome />
  }
}

/** The shows' orders, in the order the button turns through them. */
const SHOWS_ORDERS = ['followed', 'latest', 'name'] as const

function PodcastHome() {
  const t = useT()
  const lib = usePodcastStore((s) => s.lib)
  const feeds = usePodcastStore((s) => s.feeds)
  const refreshing = usePodcastStore((s) => s.refreshing)
  const problems = usePodcastStore((s) => s.feedProblems)
  const downloads = usePodcastStore((s) => s.downloads)
  const refreshAll = usePodcastStore((s) => s.refreshAll)
  const unfollow = usePodcastStore((s) => s.unfollow)
  const restore = usePodcastStore((s) => s.restore)
  const markPlayed = usePodcastStore((s) => s.markPlayed)
  // Up Next and Downloads fold away above the list, pulled down into view
  // (James, 2026-12-05: "hide up next and downloads in the hidden drawer at
  // the top"). The pull that refreshed is gone: the ↻ by the heading does it.
  const [drawer, setDrawer] = useState(false)
  const openDrawer = () => { setDrawer(true); markTipSeen('podcastPull') }
  // Over them the search box, for everything: your shows, Apple's to follow,
  // and episodes of any show (`GlobalResults`). It took a second pull until
  // James, 2026-12-24: "in podcast pull down have search bar which also acts
  // as search for new podcasts to add too". A second pull now raises the
  // keyboard, as on the library tabs.
  const [query, setQuery] = useState('')
  const searchInput = useRef<HTMLInputElement>(null)
  const q = query.trim()
  const closeSearch = () => {
    setQuery('')
    setDrawer(false)
    searchInput.current?.blur()
  }
  // Tapping Podcasts again while on it opens the drawer with the search box
  // and the keyboard, as the library tabs do (James, 2026-12-06: "Same for
  // the podcasts"). The second tap of a double tap shuts it again.
  useSearchRequests({
    onOpen: () => {
      openThenFocus(() => setDrawer(true), searchInput)
      const field = searchInput.current
      if (field && field.value) field.setSelectionRange(0, field.value.length)
      markTipSeen('podcastPull')
    },
    onShut: () => {
      if (query.trim()) return
      searchInput.current?.blur()
      setDrawer(false)
    },
  })
  const pin = usePodcastStore((s) => s.pin)
  const [options, setOptions] = useState<FollowedShow | null>(null)
  const undo = useUndo<{ lib: PodcastLibrary; text: string }>((x) => restore(x.lib))
  const hideSuggestions = useSettingsStore((s) => s.podcastHideSuggestions)
  const showsOrder = useSettingsStore((s) => s.podcastShowsOrder)
  const [pickingOrder, setPickingOrder] = useState(false)
  const setSetting = useSettingsStore((s) => s.set)
  const hidden = useUndo<boolean>(() => setSetting('podcastHideSuggestions', false))
  const sel = useHoldSelect(lib.shows.map((s) => s.id), { back: false })
  const problemCount = lib.shows.filter((s) => problems[s.feedUrl]).length

  const episodesOf = (show: FollowedShow) => feeds[show.feedUrl]?.episodes ?? []
  const allPlayed = (shows: FollowedShow[], text: string) => {
    const before = usePodcastStore.getState().lib
    markPlayed(shows.flatMap((s) => episodesOf(s).map((e) => e.id)), true)
    undo.deleted({ lib: before, text })
  }
  const drop = (shows: FollowedShow[]) => {
    const before = unfollow(shows.map((s) => s.feedUrl))
    undo.deleted({ lib: before, text: t.plural('podcasts.unfollowed', shows.length) })
  }
  const picked = () => lib.shows.filter((s) => sel.picked.includes(s.id))

  return (
    <div className="jx-page">
      <div className="jx-heading">
        <div>
          <h1 className="jx-h1">{t('podcasts.heading')}</h1>
          <p className="jx-sub" aria-live="polite">
            {refreshing ? t('podcasts.refreshing') : problemCount > 0 ? t.plural('podcasts.problems', problemCount) : t.plural('podcasts.shows_count', lib.shows.length)}
          </p>
        </div>
        <span className="jx-heading-buttons">
          <button type="button" className="jx-round" onClick={() => void refreshAll(true)} aria-label={t('podcasts.refresh')} title={t('podcasts.refresh')} disabled={refreshing}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden className={refreshing ? 'jx-pod-spin' : ''}>
              <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
            </svg>
          </button>
          <button type="button" className="jx-round jx-shuffle" onClick={() => navigate({ view: 'podcasts', pod: 'find' })} aria-label={t('podcasts.find')} title={t('podcasts.find')}>
            <IconPlus />
          </button>
        </span>
      </div>

      <PullHint drawerShown={drawer} onOpen={openDrawer} tip="podcastPull" text={t('podcasts.pull_hint')} />
      <PullDrawer
        shown={drawer || q !== ''}
        onOpen={openDrawer}
        onScrolledAway={q ? undefined : () => setDrawer(false)}
        onPullAgain={() => searchInput.current?.focus({ preventScroll: true })}
      >
      {/* The keyboard's search key puts the keyboard away: the results are
          already there, Apple's a moment after typing stops. */}
      <div onKeyDown={(e) => { if (e.key === 'Enter') searchInput.current?.blur() }}>
        <SearchBox input={searchInput} query={query} setQuery={setQuery} label={t('podcasts.search_everything')} onClose={closeSearch} />
      </div>
      <ul className="jx-list">
        <li>
          <button type="button" className="jx-row" onClick={() => navigate({ view: 'podcasts', pod: 'upnext' })}>
            <span className="jx-pod-icon" aria-hidden><IconQueue /></span>
            <span>
              <b>{t('podcasts.up_next')}</b>
              <small>{lib.queue.length ? t.plural('podcasts.episodes', lib.queue.length) : t('podcasts.up_next_none')}</small>
            </span>
            <span className="jx-chev" aria-hidden>›</span>
          </button>
        </li>
        {canDownload() && (
          <li>
            <button type="button" className="jx-row" onClick={() => navigate({ view: 'podcasts', pod: 'downloads' })}>
              <span className="jx-pod-icon" aria-hidden><IconDownload /></span>
              <span>
                <b>{t('podcasts.downloads')}</b>
                <small>{Object.keys(downloads).length ? t.plural('podcasts.episodes', Object.keys(downloads).length) : t('podcasts.downloads_none')}</small>
              </span>
              <span className="jx-chev" aria-hidden>›</span>
            </button>
          </li>
        )}
      </ul>
      </PullDrawer>

      {q ? <GlobalResults query={q} /> : <>
      <LatestEpisodes />

      {/* The heading, and one button beside it for how the shows are listed
          (James, 2026-12-06: "just use one button on the same line as shows"),
          which opens them on a wheel ("on all the rotating icons on click open
          up a drawer with a spinner like we did for x speed"). Pinned stay on top. */}
      <div className="jx-pod-suggest-head jx-pod-shows-head">
        <p className="jx-label">{t('podcasts.shows')}</p>
        {lib.shows.length > 1 && (
          <button
            type="button"
            className="jx-link jx-pod-shows-order"
            aria-label={`${t('podcasts.shows_order')}: ${t(`podcasts.shows_order_${showsOrder}`)}`}
            onClick={() => setPickingOrder(true)}
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M6 3v14M3 14l3 3 3-3M14 17V3M11 6l3-3 3 3" />
            </svg>
            {t(`podcasts.shows_order_${showsOrder}`)}
          </button>
        )}
      </div>
      {pickingOrder && (
        <WheelSheet
          title={t('podcasts.shows_order')}
          label={t('podcasts.shows_order')}
          values={SHOWS_ORDERS}
          value={showsOrder}
          format={(o) => t(`podcasts.shows_order_${o}`)}
          icon={(o) => <ShowsOrderIcon order={o} />}
          onChange={(o) => setSetting('podcastShowsOrder', o)}
          onClose={() => setPickingOrder(false)}
        />
      )}
      {lib.shows.length === 0 ? (
        <div className="jx-card jx-pod-empty">
          <p>{t('podcasts.empty')}</p>
          <button type="button" className="jx-btn primary" onClick={() => navigate({ view: 'podcasts', pod: 'find' })}>
            <IconSearch /> {t('podcasts.find')}
          </button>
        </div>
      ) : (
        <>
          {sel.selecting && (
            <SelectBar count={sel.picked.length} onDone={sel.done}>
              <button type="button" className="jx-link" disabled={!sel.picked.length} onClick={() => { allPlayed(picked(), t('podcasts.marked_played')); sel.done() }}>{t('podcasts.mark_all_played')}</button>
              <button type="button" className="jx-link jx-pod-danger" disabled={!sel.picked.length} onClick={() => { drop(picked()); sel.done() }}>{t('podcasts.unfollow')}</button>
            </SelectBar>
          )}
          <SwipeGroup>
            <ul className="jx-list">
              {shownOrder(lib.shows, showsOrder, (show) => episodesOf(show)[0]?.published).map((show) => {
                const eps = episodesOf(show)
                const fresh = newCount(lib, show, eps)
                const latest = eps[0]?.published
                const problem = problems[show.feedUrl]
                return (
                  <li key={show.id} className={sel.selecting ? `jx-pick${sel.isSelected(show.id) ? ' on' : ''}` : undefined} onTouchStart={sel.selecting ? undefined : sel.holdStart(show.id)}>
                    <SwipeRow
                      id={show.id}
                      disabled={sel.selecting}
                      frontClassName="jx-pod-front"
                      right={{ text: t('podcasts.unfollow'), label: t('podcasts.unfollow_named', { title: show.title }), tone: 'danger', onAction: () => drop([show]) }}
                      // Swipe right: the show's options (the row has room for one
                      // button a side, so it opens them: Pin, Mark all played, Unfollow).
                      left={{ text: t('podcasts.options'), icon: <IconMore />, label: t('podcasts.options_named', { title: show.title }), tone: 'neutral', onAction: () => setOptions(show) }}
                      focusActions={[{ label: t('podcasts.select_named', { title: show.title }), onClick: () => sel.start(show.id) }]}
                    >
                      <button
                        type="button"
                        className="jx-row"
                        onClick={() => (sel.selecting ? sel.toggle(show.id) : navigate({ view: 'podcasts', pod: 'show', showId: show.id }))}
                        aria-pressed={sel.selecting ? sel.isSelected(show.id) : undefined}
                      >
                        <Art src={show.artwork} className="jx-thumb" />
                        <span>
                          <b>{show.pinned && <span className="jx-pod-pin" role="img" aria-label={t('podcasts.pinned')}><IconPin /></span>}<MembersMark feedUrl={show.feedUrl} />{show.title}</b>
                          <small>{problem ? problemText(t, problem) : [show.author, latest ? t('podcasts.latest', { date: dateText(t, latest) }) : ''].filter(Boolean).join(' · ')}</small>
                        </span>
                        {fresh > 0 && <i className="jx-pod-badge" aria-label={t.plural('podcasts.new_count', fresh)}>{t.num(fresh)}</i>}
                      </button>
                    </SwipeRow>
                  </li>
                )
              })}
            </ul>
          </SwipeGroup>
        </>
      )}
      {/* Below the shows followed (James, 2026-12-05: "place it below their
          podcasts not above"), and hidden for good from its own button. */}
      {!hideSuggestions && <Suggestions onHide={() => { setSetting('podcastHideSuggestions', true); hidden.deleted(true) }} />}
      </>}
      {undo.item && <UndoToast text={undo.item.text} of={undo.item} onUndo={() => void undo.undo()} onDismiss={undo.dismiss} />}
      {hidden.item && <UndoToast text={t('podcasts.suggested_hidden')} of={hidden.item} onUndo={() => void hidden.undo()} onDismiss={hidden.dismiss} />}
      {options && (
        <BottomSheet label={options.title} title={options.title} onClose={() => setOptions(null)}>
          <div className="jx-pod-sheet">
            <button type="button" className="jx-btn primary" onClick={() => { pin(options.feedUrl, !options.pinned); haptic('tap'); setOptions(null) }}>
              <IconPin /> {options.pinned ? t('podcasts.unpin') : t('podcasts.pin')}
            </button>
            <button type="button" className="jx-btn" onClick={() => { allPlayed([options], t('podcasts.marked_played')); setOptions(null) }}>
              {t('podcasts.mark_all_played')}
            </button>
            <button type="button" className="jx-btn jx-pod-danger" onClick={() => { drop([options]); setOptions(null) }}>
              {t('podcasts.unfollow')}
            </button>
          </div>
        </BottomSheet>
      )}
    </div>
  )
}

// ── One show ─────────────────────────────────────────────────────────────────

function ShowScreen({ id }: { id: string }) {
  const t = useT()
  const lib = usePodcastStore((s) => s.lib)
  const feeds = usePodcastStore((s) => s.feeds)
  const refreshingFeeds = usePodcastStore((s) => s.refreshingFeeds)
  const problems = usePodcastStore((s) => s.feedProblems)
  const markSeen = usePodcastStore((s) => s.markSeen)
  const followFeed = usePodcastStore((s) => s.followFeed)
  const refreshFeed = usePodcastStore((s) => s.refreshFeed)
  const followed = lib.shows.find((s) => s.id === id)
  const feed = Object.values(feeds).find((f) => f.show.id === id)
  // A show opened to explore, not followed (`explore` in the store).
  const exploring = usePodcastStore((s) => s.exploring[id])
  const feedUrl = followed?.feedUrl ?? feed?.feedUrl ?? exploring?.feedUrl
  const [notesOpen, setNotesOpen] = useState(false)
  const aboutRow = useRef<HTMLDivElement>(null)
  const aboutRef = useRevealWhenOpened<HTMLParagraphElement>(notesOpen, aboutRow)
  // Hold the sleeve: the record slides back in and out again, as on an album's page.
  const [slides, setSlides] = useState(0)
  // The album page's own hold (`useHold`): a press-and-hold on the iPhone,
  // where a context-menu event never comes.
  const sleeveHold = useHold()
  const [arrivedByMorph] = useState(() => document.documentElement.classList.contains('jb-morph'))
  const heroArt = useArt(feed?.show.artwork ?? followed?.artwork ?? exploring?.artwork)
  const findLabel = t('native.search_named', { name: feed?.show.title ?? followed?.title ?? exploring?.title ?? '' })
  const find = useFindEpisodes(feed?.episodes ?? NO_EPISODES, findLabel)
  // How the episodes are listed (each show its own) and whether short ones show.
  const orders = useSettingsStore((s) => s.podcastOrder)
  const hideShort = useSettingsStore((s) => s.podcastHideShort)
  const setSetting = useSettingsStore((s) => s.set)
  // Random: a new shuffle each time it is picked, kept while the page is open.
  const [seed, setSeed] = useState(() => Math.random())
  // Mark all played, with Undo (James, 2026-12-20: "Podcasts need a mark all
  // as listened to button").
  const markPlayed = usePodcastStore((s) => s.markPlayed)
  const restore = usePodcastStore((s) => s.restore)
  const allHeard = useUndo<PodcastLibrary>((before) => restore(before))

  // Opened: what is here now is no longer "new".
  useEffect(() => {
    if (followed && feed) markSeen(followed.feedUrl)
  }, [followed?.feedUrl, feed?.fetchedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (feedUrl && !feed) void refreshFeed(feedUrl)
  }, [feedUrl]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!feedUrl) return <p className="jx-empty">{t('podcasts.show_gone')}</p>
  const title = feed?.show.title ?? followed?.title ?? exploring?.title ?? feedUrl
  const allEpisodes = feed?.episodes ?? []
  const unplayed = unplayedCount(lib, followed, allEpisodes)
  const order: PodcastOrder = orders[feedUrl] ?? 'newest'
  // Newest first, short ones left out if so chosen: what Play latest and Play
  // random choose from, whatever the list's order.
  const episodes = hideShort ? withoutShort(allEpisodes) : allEpisodes
  const listed =
    order === 'oldest' ? [...episodes].reverse()
    : order === 'unplayed' ? episodes.filter((e) => !isPlayed(lib, e.id))
    : order === 'random' ? shuffled(episodes, seed)
    : episodes
  // Searching: the matches, in the list's own order.
  const matches = new Set(find.found)
  const shownEps = find.searching ? listed.filter((e) => matches.has(e)) : listed
  const pickOrder = (next: PodcastOrder) => {
    if (next === 'random') setSeed(Math.random())
    const rest = { ...orders }
    delete rest[feedUrl]
    setSetting('podcastOrder', next === 'newest' ? rest : { ...rest, [feedUrl]: next })
    haptic('tap')
  }
  const problem = problems[feedUrl]
  const artwork = feed?.show.artwork ?? followed?.artwork ?? exploring?.artwork
  // Like an album's Play and Shuffle (James, 2026-12-05): the newest episode,
  // and any episode not yet played, at random. Both open the player.
  const notPlayed = episodes.filter((e) => !isPlayed(lib, e.id))
  const start = (e: (typeof episodes)[number] | undefined) => {
    if (!e || !feed) return
    playThenOpen(refOf(e, feed.show))
  }
  const playLatest = () => start(episodes[0])
  const latestPlayed = !!episodes[0] && isPlayed(lib, episodes[0].id)
  const playRandom = () => start(notPlayed[Math.floor(Math.random() * notPlayed.length)])
  // This show's episode is the one on: the sleeve goes back to its player, as
  // the player's sleeve came here (James, 2026-12-06: "if I click that album
  // cover from there, it should take me back to Now Playing").
  const onNow = lib.current && lib.current.feedUrl === feedUrl ? lib.current : null

  return (
    <div className="jx-page">
      {find.box}
      {/* While searching, the sleeve and buttons step aside so the matches sit
          right under the box, as on an album. */}
      {!find.searching && (
      <>
      <div className="jx-hero jx-pod-hero">
        {/* The show's picture as an album's sleeve, its record half out of it
            behind (James, 2026-12-05: "show it in the same way of an album
            cover with the disc coming out of it"). A tap plays the latest, or
            opens the player when this show's episode is the one on. */}
        <button
          type="button"
          className="jx-hero-open jx-sleeve"
          {...sleeveHold.bind(() => setSlides((n) => n + 1))}
          onClick={() => {
            if (sleeveHold.consumed()) return
            if (onNow) navigate({ view: 'podcasts', pod: 'playing' })
            else playLatest()
          }}
          disabled={!onNow && !episodes.length}
          aria-label={onNow ? t('podcasts.open_player', { title: onNow.title }) : t('podcasts.play_latest_named', { title })}
        >
          {/* The cover and the record each travel to and from the podcast
              player's (`lib/morph.ts`). Arrived that way, the record is
              already out: no second slide. */}
          <span key={slides} className={`jx-sleeve-disc${slides > 0 ? ' again' : arrivedByMorph ? ' still' : ''}`} data-morph="record" aria-hidden>
            <span className="relative block h-full w-full rounded-full bg-slate-900 shadow-xl dark:bg-[#12192b]">
              <VinylRecordFace url={heroArt} hue={fallbackHue(feedUrl)} />
            </span>
          </span>
          <span className="jx-sleeve-front" data-morph="sleeve">
            <Art src={artwork} className="jx-hero-cover jx-pod-hero-cover" />
          </span>
        </button>
        <h1 className="jx-h1">{title}{feedUrl && <MembersMark feedUrl={feedUrl} />}</h1>
        {(feed?.show.author ?? followed?.author ?? exploring?.author) && <p className="jx-sub">{feed?.show.author ?? followed?.author ?? exploring?.author}</p>}
        <p className="jx-sub">{[t.plural('podcasts.episodes', allEpisodes.length), t.plural('podcasts.unplayed_count', unplayed)].join(' · ')}</p>
      </div>
      {/* The description behind a button (James, 2026-12-05: "Instead of
          description have a about this podcast button to reveal it"). Above the
          play buttons (James, 2026-12-10). */}
      {feed?.show.description && (
        <>
          <div className="jx-pod-chiprow" ref={aboutRow}>
            <button type="button" className="jx-pod-chip" aria-expanded={notesOpen} aria-pressed={notesOpen} onClick={() => setNotesOpen((v) => !v)}>
              <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden><path d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 3.5a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2Zm1.2 9.5H8.8v-1.2h.6V10h-.6V8.8h1.8v5h.6V15Z" /></svg>
              {notesOpen ? t('podcasts.hide_about') : t('podcasts.about_show')}
            </button>
          </div>
          {notesOpen && <p ref={aboutRef} className="jx-pod-notes jx-pod-about-text">{feed.show.description}</p>}
        </>
      )}
      {/* Play latest and Play random, as an album has Play and Shuffle.
          Unfollow and the unplayed filter live on the Podcasts page now (a
          swipe right on the show). A show not followed yet keeps Follow. */}
      <div className="jx-actions">
        {/* The newest already heard (James, 2026-12-05: "the play latest button
            should show that it's already been listened to"): a tick and
            "Latest played", no longer the main button. A tap still plays it. */}
        {latestPlayed ? (
          <button type="button" className="jx-btn" onClick={playLatest} aria-label={t('podcasts.latest_played_aria')}>
            <PlayedGlyph /> {t('podcasts.latest_played')}
          </button>
        ) : (
          <button type="button" className="jx-btn primary" onClick={playLatest} disabled={!episodes.length}>
            <IconPlay /> {t('podcasts.play_latest')}
          </button>
        )}
        {/* With the latest heard, Play random (any unplayed) is the main one. */}
        <button type="button" className={`jx-btn${latestPlayed && notPlayed.length ? ' primary' : ''}`} onClick={playRandom} disabled={!notPlayed.length} aria-label={t('podcasts.play_random_aria')}>
          <IconShuffle /> {t('podcasts.play_random')}
        </button>
      </div>
      {(!followed || unplayed > 0) && (
        <div className={`jx-actions${!followed && unplayed > 0 ? '' : ' one'}`}>
          {!followed && (
            <button type="button" className="jx-btn" onClick={() => void followFeed(feedUrl)}>
              <IconPlus /> {t('podcasts.follow')}
            </button>
          )}
          {unplayed > 0 && (
            <button
              type="button"
              className="jx-btn"
              onClick={() => {
                const before = usePodcastStore.getState().lib
                markPlayed(allEpisodes.map((e) => e.id), true)
                haptic('tap')
                allHeard.deleted(before)
              }}
            >
              <PlayedGlyph /> {t('podcasts.mark_all_played')}
            </button>
          )}
        </div>
      )}
      {allHeard.item && <UndoToast text={t('podcasts.marked_played')} of={allHeard.item} onUndo={() => void allHeard.undo()} onDismiss={allHeard.dismiss} />}
      {problem && <p className="jx-card">{problemText(t, problem)}</p>}
      {refreshingFeeds[feedUrl] && !feed && <p className="jx-empty">{t('common.loading')}</p>}
      {feed && allEpisodes.length === 0 && <p className="jx-empty">{t('podcasts.no_episodes')}</p>}
      {allEpisodes.length > 0 && (
        // The suite's own chips, the orange arc of the light bar (James,
        // 2026-12-06: "Check the podcast chips, they should follow the Unisim
        // light bar colours").
        <div className="jx-pod-orders" data-swipe-x="row" role="group" aria-label={t('podcasts.episode_order')}>
          {(['newest', 'oldest', 'unplayed', 'random'] as const).map((o) => (
            <ChipToggle key={o} selected={order === o} onClick={() => pickOrder(o)}>
              {t(`podcasts.order_${o}`)}
            </ChipToggle>
          ))}
          <ChipToggle selected={hideShort} onClick={() => { setSetting('podcastHideShort', !hideShort); haptic('tap') }}>
            {t('podcasts.hide_short')}
          </ChipToggle>
        </div>
      )}
      </>
      )}
      {find.searching && shownEps.length === 0 && <p className="jx-empty">{t('podcasts.no_episode_match')}</p>}
      {!find.searching && allEpisodes.length > 0 && listed.length === 0 && <p className="jx-empty">{t('podcasts.all_played')}</p>}
      <EpisodeList
        key={find.searching ? 'found' : order === 'random' ? `random-${seed}` : order}
        first={find.searching ? undefined : 5}
        selectable
        episodes={shownEps.map((e) => ({ ...refOf(e, feed!.show), notes: e.notes }))}
      />
    </div>
  )
}

/** Rows of episodes: tap plays, ⋯ (or a hold) opens its sheet, swipes add to Up Next and mark played. */
/**
 * `first`: only that many rows on the page, the rest folded under its end and
 * swiped up into view, as Now Playing's drawer is (James, 2026-12-05: "Only
 * show 5 recent episodes … and then a 'swipe for more' hint in a similar way
 * to the secret drawer"). On a wider screen `FoldUp` simply shows them all.
 */
function EpisodeList({ episodes, showShow = false, first, selectable = false }: { episodes: (EpisodeRef & { notes?: string })[]; showShow?: boolean; first?: number; selectable?: boolean }) {
  const t = useT()
  const lib = usePodcastStore((s) => s.lib)
  const queueLast = usePodcastStore((s) => s.queueLast)
  const markPlayed = usePodcastStore((s) => s.markPlayed)
  const downloads = usePodcastStore((s) => s.downloads)
  const downloading = usePodcastStore((s) => s.downloading)
  const playingId = usePodcastStore((s) => (s.player.playing ? s.player.id : null))
  // Hold selects, as an album's songs do (James, 2026-12-06: "Check podcasts
  // have the same features as albums"): a hold ticks the episode, taps then
  // tick or untick, and the bar over the list acts on the ticked ones. A list
  // that isn't selectable keeps the hold for the episode's sheet.
  const sel = useHoldSelect(selectable ? episodes.map((e) => e.id) : [], { back: false })
  const picking = selectable && sel.selecting
  const [sheet, setSheet] = useState<(EpisodeRef & { notes?: string }) | null>(null)
  const [limit, setLimit] = useState(60)
  const [more, setMore] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2500)
    return () => window.clearTimeout(timer)
  }, [toast])
  const hold = useRef<{ timer: number; fired: boolean } | null>(null)
  const startHold = (ep: EpisodeRef) => {
    if (hold.current) window.clearTimeout(hold.current.timer)
    const h = { timer: 0, fired: false }
    h.timer = window.setTimeout(() => {
      h.fired = true
      haptic('tap')
      setSheet(ep)
    }, 450)
    hold.current = h
  }
  const cancelHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer)
  }

  const row = (ep: EpisodeRef & { notes?: string }) => {
            const progress = lib.progress[ep.id]
            const played = progress?.played === true
            const fraction = fractionPlayed(progress, ep.durationSec)
            const left = !played && progress && progress.sec > 0 && ep.durationSec ? ep.durationSec - progress.sec : 0
            const dl = downloading[ep.id]
            const queued = lib.queue.some((q) => q.id === ep.id)
            return (
              <li
                key={ep.id}
                className={`${picking ? `jx-pick${sel.isSelected(ep.id) ? ' on' : ''}` : ''}${played ? ' jx-pod-played' : ''}` || undefined}
                onTouchStart={selectable && !picking ? sel.holdStart(ep.id) : undefined}
              >
                <SwipeRow
                  id={ep.id}
                  disabled={picking}
                  focusActions={selectable ? [{ label: t('podcasts.select_named', { title: ep.title }), onClick: () => sel.start(ep.id) }] : undefined}
                  frontClassName="jx-pod-front"
                  right={{ text: t('podcasts.swipe_queue'), label: t('podcasts.play_last_named', { title: ep.title }), tone: 'accent', onAction: () => { queueLast(ep); setToast(t('podcasts.added_last')) } }}
                  // Swipe right: the episode's options, as on the shows list
                  // (James, 2026-12-05): its … sheet (play next / last, played,
                  // download, notes). Swipe left stays Play last.
                  left={{ text: t('podcasts.options'), icon: <IconMore />, label: t('podcasts.options_named', { title: ep.title }), tone: 'neutral', onAction: () => setSheet(ep) }}
                >
                  <div className="jx-pod-ep">
                    <button
                      type="button"
                      className={`jx-row${playingId === ep.id ? ' on' : ''}`}
                      onClick={() => {
                        if (hold.current?.fired) return void (hold.current = null)
                        if (picking) return sel.toggle(ep.id)
                        // Into Now Playing, as a song from an album goes (the
                        // show's sleeve travels onto the deck, `lib/morph.ts`).
                        playThenOpen(ep)
                      }}
                      onPointerDown={(e) => { if (e.pointerType !== 'mouse' && !selectable) startHold(ep) }}
                      onPointerUp={cancelHold}
                      onPointerLeave={cancelHold}
                      onPointerCancel={cancelHold}
                      onContextMenu={(e) => { e.preventDefault(); setSheet(ep) }}
                    >
                      {showShow && <Art src={ep.artwork} className="jx-thumb" />}
                      <span>
                        <b>{ep.title}</b>
                        <small>
                          {[
                            showShow ? ep.showTitle : '',
                            dateText(t, ep.published),
                            played ? t('podcasts.played') : left > 0 ? t('podcasts.left', { time: lengthText(left) }) : lengthText(ep.durationSec),
                            queued ? t('podcasts.up_next') : '',
                          ].filter(Boolean).join(' · ')}
                        </small>
                        {fraction > 0 && fraction < 1 && <i className="jx-pod-progress" style={{ ['--p' as string]: fraction }} aria-hidden />}
                      </span>
                      {dl !== undefined ? (
                        <span className="jx-pod-dl busy" aria-label={dl >= 0 ? t('podcasts.downloading', { percent: t.num(Math.round(dl * 100)) }) : t('podcasts.downloading_unknown')}>
                          <svg viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity=".25" strokeWidth="2.4" /><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.4" strokeDasharray={`${Math.max(0.06, dl) * 56.5} 56.5`} transform="rotate(-90 12 12)" /></svg>
                        </span>
                      ) : downloads[ep.id] ? (
                        <span className="jx-pod-dl" aria-label={t('podcasts.downloaded')}><IconDownloaded /></span>
                      ) : null}
                    </button>
                    <button type="button" className="jx-more" onClick={() => setSheet(ep)} aria-label={t('podcasts.episode_options', { title: ep.title })}>
                      <IconMore />
                    </button>
                  </div>
                </SwipeRow>
              </li>
            )
  }

  const picked = () => episodes.filter((e) => sel.picked.includes(e.id))
  return (
    <>
      {picking && (
        <SelectBar count={sel.picked.length} onDone={sel.done}>
          <button type="button" className="jx-link" disabled={!sel.picked.length} onClick={() => { picked().forEach((e) => queueLast(e)); setToast(t('podcasts.added_last')); sel.done() }}>{t('podcasts.play_last')}</button>
          <button type="button" className="jx-link" disabled={!sel.picked.length} onClick={() => { markPlayed(sel.picked, true); sel.done() }}>{t('podcasts.mark_played')}</button>
        </SelectBar>
      )}
      <SwipeGroup>
        <ul className="jx-list">
{(first !== undefined ? episodes.slice(0, first) : episodes.slice(0, limit)).map(row)}
        </ul>
      </SwipeGroup>
      {first !== undefined && episodes.length > first && (
        <FoldUp open={more} onOpen={() => setMore(true)} onClose={() => setMore(false)} hint={{ tip: 'moreEpisodes', label: t('podcasts.more_episodes_hint') }}>
          <SwipeGroup>
            <ul className="jx-list">{episodes.slice(first, limit).map(row)}</ul>
          </SwipeGroup>
          {episodes.length > limit && (
            <button type="button" className="jx-btn" onClick={() => setLimit((n) => n + 60)}>
              {t.plural('native.show_more', Math.min(60, episodes.length - limit))}
            </button>
          )}
        </FoldUp>
      )}
      {first === undefined && episodes.length > limit && (
        <button type="button" className="jx-btn" onClick={() => setLimit((n) => n + 60)}>
          {t.plural('native.show_more', Math.min(60, episodes.length - limit))}
        </button>
      )}
      {sheet && <EpisodeSheet ep={sheet} onClose={() => setSheet(null)} />}
      {toast && <UndoToast text={toast} of={toast} onDismiss={() => setToast(null)} />}
    </>
  )
}

function EpisodeSheet({ ep, onClose }: { ep: EpisodeRef & { notes?: string }; onClose(): void }) {
  const t = useT()
  const lib = usePodcastStore((s) => s.lib)
  const play = usePodcastStore((s) => s.play)
  const queueNext = usePodcastStore((s) => s.queueNext)
  const queueLast = usePodcastStore((s) => s.queueLast)
  const unqueue = usePodcastStore((s) => s.unqueue)
  const markPlayed = usePodcastStore((s) => s.markPlayed)
  const download = usePodcastStore((s) => s.download)
  const deleteDownloads = usePodcastStore((s) => s.deleteDownloads)
  const downloaded = usePodcastStore((s) => !!s.downloads[ep.id])
  const busy = usePodcastStore((s) => s.downloading[ep.id] !== undefined)
  const failed = usePodcastStore((s) => s.downloadFailed[ep.id] === true)
  const played = isPlayed(lib, ep.id)
  const queued = lib.queue.some((q) => q.id === ep.id)
  const started = (lib.progress[ep.id]?.sec ?? 0) > 0 && !played
  const isCurrent = lib.current?.id === ep.id
  // The episode's picture, else the show's (2026-12-05: "show the episode image
  // or the podcast image if there isn't one").
  const showArt = lib.shows.find((sh) => sh.feedUrl === ep.feedUrl)?.artwork
  const act = (fn: () => void) => () => {
    fn()
    onClose()
  }
  return (
    <BottomSheet
      label={ep.title}
      title={
        <span className="jx-pod-sheet-head">
          <Art src={ep.artwork} fallback={showArt} className="jx-pod-sheet-art" />
          <span className="jx-pod-sheet-title">{ep.title}<small>{[ep.showTitle, dateText(t, ep.published), lengthText(ep.durationSec)].filter(Boolean).join(' · ')}</small></span>
        </span>
      }
      onClose={onClose}
    >
      <div className="jx-pod-sheet">
        <button type="button" className="jx-btn primary" onClick={act(() => { void play(ep); navigate({ view: 'podcasts', pod: 'playing' }) })}>
          <IconPlay /> {started ? t('podcasts.resume') : t('common.play')}
        </button>
        {!isCurrent && (
          <div className="jx-actions">
            <button type="button" className="jx-btn" onClick={act(() => queueNext(ep))}>{t('podcasts.play_next')}</button>
            {queued ? (
              <button type="button" className="jx-btn" onClick={act(() => unqueue([ep.id]))}>{t('podcasts.remove_from_queue')}</button>
            ) : (
              <button type="button" className="jx-btn" onClick={act(() => queueLast(ep))}>{t('podcasts.play_last')}</button>
            )}
          </div>
        )}
        <div className="jx-actions">
          <button type="button" className="jx-btn" onClick={act(() => markPlayed([ep.id], !played))}>{t(played ? 'podcasts.mark_unplayed' : 'podcasts.mark_played')}</button>
          {canDownload() && (
            downloaded ? (
              <button type="button" className="jx-btn" onClick={act(() => void deleteDownloads([ep.id]))}>{t('podcasts.delete_download')}</button>
            ) : (
              <button type="button" className="jx-btn" disabled={busy} onClick={act(() => void download(ep))}>
                <IconDownload /> {busy ? t('podcasts.downloading_unknown') : t('podcasts.download')}
              </button>
            )
          )}
        </div>
        {failed && <p className="jx-fine">{t('podcasts.download_failed')}</p>}
        <p className="jx-label">{t('podcasts.show_notes')}</p>
        <p className="jx-pod-notes">{ep.notes || t('podcasts.no_notes')}</p>
      </div>
    </BottomSheet>
  )
}

/**
 * Everything a search on the Podcasts page finds (James, 2026-12-06: "swipe
 * down again, show a search ... it searches yours, but it also searches
 * podcasts to find and people who might be featured in a podcast episode").
 * Your own shows and their episodes as you type; then, a moment after typing
 * stops, Apple's directory for shows to follow and for episodes of any show
 * that mention the words (a guest's name, say), with an alert for them.
 */
function GlobalResults({ query }: { query: string }) {
  const t = useT()
  const lib = usePodcastStore((s) => s.lib)
  const feeds = usePodcastStore((s) => s.feeds)
  const search = usePodcastStore((s) => s.search)
  const followFeed = usePodcastStore((s) => s.followFeed)
  const alerts = useSettingsStore((s) => s.podcastAlerts)
  const alertUndo = useUndo<PodcastAlert[]>((before) => restoreAlerts(before))
  const [adding, setAdding] = useState<Record<string, boolean>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [remote, setRemote] = useState<{ q: string; shows: FoundShow[] | null; episodes: FoundEpisode[] | null } | null>(null)
  const q = fold(query)

  const shows = useMemo(() => lib.shows.filter((s) => fold(`${s.title} ${s.author ?? ''}`).includes(q)), [lib.shows, q])
  const episodes = useMemo(() => {
    const found: (EpisodeRef & { notes?: string })[] = []
    for (const f of Object.values(feeds)) {
      if (!isFollowing(lib, f.feedUrl)) continue
      for (const ep of f.episodes) if (fold(ep.title).includes(q) || fold(ep.notes ?? '').includes(q)) found.push({ ...refOf(ep, f.show), notes: ep.notes })
    }
    return found.sort((a, b) => (b.published ?? 0) - (a.published ?? 0))
  }, [feeds, lib, q])

  // Apple, once typing has stopped for a moment; an answer to an older
  // search is dropped.
  useEffect(() => {
    if (query.length < 2) return
    let live = true
    const timer = window.setTimeout(() => {
      void Promise.allSettled([search(query), getJson(appleEpisodeSearchUrl(query, countryOf(navigator.language))).then(parseAppleEpisodes)]).then(([s, e]) => {
        if (!live) return
        setRemote({ q: query, shows: s.status === 'fulfilled' ? s.value : null, episodes: e.status === 'fulfilled' ? e.value : null })
      })
    }, 600)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [query, search])

  const fresh = remote?.q === query ? remote : null
  // Apple's copy of an episode already listed as yours is left out. Apple
  // may give the feed a different address, so the title and show count too.
  const mine = new Set(episodes.flatMap((e) => [e.id, fold(`${e.title}\n${e.showTitle}`)]))
  const moreShows = (fresh?.shows ?? []).filter((r) => !isFollowing(lib, r.feedUrl) && !lib.shows.some((s) => sameShow(s, r) || fold(s.title) === fold(r.title)))
  const anywhere = (fresh?.episodes ?? []).filter((e) => !isFollowing(lib, e.feedUrl) && !mine.has(refOfFound(e).id) && !mine.has(fold(`${e.title}\n${e.show}`)))
  const waiting = query.length >= 2 && !fresh
  const failed = fresh && !fresh.shows && !fresh.episodes

  const add = async (r: FoundShow) => {
    setAdding((a) => ({ ...a, [r.feedUrl]: true }))
    const problem = await followFeed(r.feedUrl, r)
    setAdding((a) => {
      const next = { ...a }
      delete next[r.feedUrl]
      return next
    })
    setMessage(problem ? problemText(t, problem) : t('podcasts.followed', { title: r.title }))
    if (!problem) haptic('tap')
  }

  const alertOn = alerts.find((a) => a.term.toLowerCase() === query.toLowerCase())
  const toggleAlert = async () => {
    if (alertOn) return alertUndo.deleted(removeAlert(alertOn.term))
    const ok = await addAlert(query, (fresh?.episodes ?? []).map((e) => e.trackId))
    haptic('tap')
    if (!ok) setMessage(t('podcasts.alert_no_permission'))
  }

  const nothing = !waiting && !shows.length && !episodes.length && !moreShows.length && !anywhere.length
  return (
    // Each part shows its first five, the rest folded under its end, so all
    // four are in reach; the Find page (+) has more shows.
    <div className="jx-pod-global">
      {message && <p className="jx-card" role="status">{message}</p>}
      {shows.length > 0 && (
        <>
          <p className="jx-label">{t('podcasts.search_your_shows')}</p>
          <ul className="jx-list">
            {shows.map((show) => (
              <li key={show.id}>
                <button type="button" className="jx-row" onClick={() => navigate({ view: 'podcasts', pod: 'show', showId: show.id })}>
                  <Art src={show.artwork} className="jx-thumb" />
                  <span>
                    <b><MembersMark feedUrl={show.feedUrl} />{show.title}</b>
                    <small>{show.author}</small>
                  </span>
                  <span className="jx-chev" aria-hidden>›</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {episodes.length > 0 && (
        <>
          <p className="jx-label">{t('podcasts.search_your_episodes')}</p>
          <EpisodeList showShow episodes={episodes} first={5} />
        </>
      )}
      {moreShows.length > 0 && (
        <>
          <p className="jx-label">{t('podcasts.search_more_shows')}</p>
          <FoundShowRows results={moreShows.slice(0, 5)} adding={adding} onAdd={(r) => void add(r)} />
        </>
      )}
      {(anywhere.length > 0 || (fresh?.episodes && alertsSupported())) && (
        <>
          <p className="jx-label">{t('podcasts.search_all_episodes')}</p>
          {alertsSupported() && fresh?.episodes && (
            <button type="button" className={`jx-btn${alertOn ? ' on' : ''}`} onClick={() => void toggleAlert()} aria-pressed={!!alertOn}>
              <IconBell /> {t(alertOn ? 'podcasts.alert_set' : 'podcasts.alert_me', { term: query })}
            </button>
          )}
          {anywhere.length > 0 && <EpisodeList showShow episodes={anywhere.map(refOfFound)} first={5} />}
        </>
      )}
      {waiting && <p className="jx-fine" aria-live="polite">{t('podcasts.searching')}</p>}
      {failed && <p className="jx-fine" role="status">{t('podcasts.search_failed')}</p>}
      {nothing && !failed && <p className="jx-empty">{t('podcasts.search_nothing', { query })}</p>}
      {alertUndo.item && <UndoToast text={t('podcasts.alert_removed')} of={alertUndo.item} onUndo={() => void alertUndo.undo()} onDismiss={alertUndo.dismiss} />}
    </div>
  )
}

/** Shows found in Apple's directory: tap one to look round it, followed or
 *  not, or follow it from the button beside it. */
function FoundShowRows({ results, adding, onAdd }: { results: FoundShow[]; adding: Record<string, boolean>; onAdd(show: FoundShow): void }) {
  const t = useT()
  const lib = usePodcastStore((s) => s.lib)
  const explore = usePodcastStore((s) => s.explore)
  return (
    <ul className="jx-list">
      {results.map((r) => {
        // Followed from another feed of the show (a members' one) counts too.
        const on = isFollowing(lib, r.feedUrl) || lib.shows.some((s) => sameShow(s, r))
        return (
          <li key={r.feedUrl}>
            <div className="jx-pod-ep">
              <button
                type="button"
                className="jx-row"
                // Opens the show's page to look round, followed or not;
                // the Follow button beside it (or on the page) follows it.
                onClick={() => navigate({ view: 'podcasts', pod: 'show', showId: explore(r.feedUrl, { title: r.title, author: r.author, artwork: r.artwork }) })}
              >
                <Art src={r.artwork} className="jx-thumb" />
                <span>
                  <b>{r.title}</b>
                  <small>{[r.author, r.genre].filter(Boolean).join(' · ')}</small>
                </span>
              </button>
              <button
                type="button"
                className={`jx-pod-follow${on ? ' on' : ''}`}
                disabled={on || !!adding[r.feedUrl]}
                onClick={() => onAdd(r)}
                aria-label={on ? t('podcasts.following') : t('podcasts.follow_named', { title: r.title })}
              >
                {on ? t('podcasts.following') : adding[r.feedUrl] ? '…' : t('podcasts.follow')}
              </button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

// ── Find ─────────────────────────────────────────────────────────────────────

function FindScreen() {
  const t = useT()
  const search = usePodcastStore((s) => s.search)
  const followFeed = usePodcastStore((s) => s.followFeed)
  const importOpml = usePodcastStore((s) => s.importOpml)
  const exportOpml = usePodcastStore((s) => s.exportOpml)
  const lib = usePodcastStore((s) => s.lib)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<FoundShow[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [adding, setAdding] = useState<Record<string, boolean>>({})
  const input = useRef<HTMLInputElement>(null)
  // Shows, or episodes of any show (James, 2026-12-06: "search podcasts that
  // I don't follow for episodes with, say, a particular actor").
  const [mode, setMode] = useState<'shows' | 'episodes'>('shows')
  const [episodes, setEpisodes] = useState<FoundEpisode[] | null>(null)
  const [searched, setSearched] = useState('')
  const alerts = useSettingsStore((s) => s.podcastAlerts)
  const canAlert = alertsSupported()
  const alertUndo = useUndo<PodcastAlert[]>((before) => restoreAlerts(before))
  const isUrl = mode === 'shows' && looksLikeFeedUrl(query)

  const add = async (feedUrl: string, hint?: Partial<Pick<FoundShow, 'title' | 'author' | 'artwork'>>) => {
    setAdding((a) => ({ ...a, [feedUrl]: true }))
    const problem = await followFeed(feedUrl, hint)
    setAdding((a) => {
      const next = { ...a }
      delete next[feedUrl]
      return next
    })
    setMessage(problem ? problemText(t, problem) : t('podcasts.followed', { title: usePodcastStore.getState().lib.shows.find((s) => s.feedUrl === feedUrl)?.title ?? hint?.title ?? feedUrl }))
    if (!problem) haptic('tap')
  }

  const submit = async (term = query, as = mode) => {
    const q = term.trim()
    if (!q) return
    input.current?.blur()
    setMessage(null)
    if (as === 'shows' && looksLikeFeedUrl(q)) return void add(normaliseFeedUrl(q))
    setBusy(true)
    try {
      if (as === 'episodes') {
        setEpisodes(parseAppleEpisodes(await getJson(appleEpisodeSearchUrl(q, countryOf(navigator.language)))))
        setSearched(q)
      } else setResults(await search(q))
    } catch {
      if (as === 'episodes') setEpisodes(null)
      else setResults(null)
      setMessage(t('podcasts.search_failed'))
    } finally {
      setBusy(false)
    }
  }

  // A tapped alert notification: its results, here.
  const request = useFindRequest((r) => r.n)
  useEffect(() => {
    const term = useFindRequest.getState().term
    if (!term) return
    setMode('episodes')
    setQuery(term)
    void submit(term, 'episodes')
  }, [request]) // eslint-disable-line react-hooks/exhaustive-deps

  const alertOn = alerts.find((a) => a.term.toLowerCase() === searched.toLowerCase())
  const toggleAlert = async () => {
    if (alertOn) {
      alertUndo.deleted(removeAlert(alertOn.term))
      return
    }
    const ok = await addAlert(searched, (episodes ?? []).map((e) => e.trackId))
    haptic('tap')
    if (!ok) setMessage(t('podcasts.alert_no_permission'))
  }

  const fromFile = async (text: string) => {
    setMessage(t('podcasts.importing'))
    const { added, failed } = await importOpml(text)
    if (added === 0 && failed === 0) return setMessage(t('podcasts.not_opml'))
    setMessage([t.plural('podcasts.imported', added), failed ? t.plural('podcasts.import_failed', failed) : ''].filter(Boolean).join(' '))
  }

  const pickOpml = async () => {
    if (hasNativeImporter()) {
      const file = await pickTextWithNativePicker('opml').catch(() => null)
      if (file) void fromFile(file.text)
    }
  }

  const save = async () => {
    const text = exportOpml()
    const name = 'Universal Jukebox podcasts.opml'
    await saveTextFile(name, text, 'text/x-opml')
    setMessage(t(isNativeShell() ? 'settings.saved_native' : 'settings.saved', { name }))
  }

  return (
    <div className="jx-page">
      <h1 className="jx-h1">{t(mode === 'episodes' ? 'podcasts.find_episodes_heading' : 'podcasts.find')}</h1>
      <div className="jx-found jx-found-two" role="tablist" aria-label={t('podcasts.find')}>
        {(['shows', 'episodes'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            className={`jx-found-tab${mode === m ? ' on' : ''}`}
            onClick={() => { setMode(m); setMessage(null) }}
          >
            {t(m === 'shows' ? 'podcasts.find_shows' : 'podcasts.find_episodes')}
          </button>
        ))}
      </div>
      <form
        className="jx-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <IconSearch />
        <input
          ref={input}
          type="search"
          enterKeyHint={isUrl ? 'go' : 'search'}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t(mode === 'episodes' ? 'podcasts.episode_search_placeholder' : 'podcasts.search_placeholder')}
          aria-label={t(mode === 'episodes' ? 'podcasts.episode_search_label' : 'podcasts.search_label')}
        />
      </form>
      {query.trim() && (
        <button type="button" className="jx-btn primary" onClick={() => void submit()} disabled={busy || !!adding[normaliseFeedUrl(query)]}>
          {isUrl ? <><IconPlus /> {t('podcasts.follow_feed')}</> : <><IconSearch /> {busy ? t('podcasts.searching') : t('common.search')}</>}
        </button>
      )}
      <p className="jx-fine">{t('podcasts.search_note')}</p>
      {message && <p className="jx-card" role="status">{message}</p>}
      {mode === 'episodes' && (
        <>
          {episodes && canAlert && searched && (
            <button type="button" className={`jx-btn${alertOn ? ' on' : ''}`} onClick={() => void toggleAlert()} aria-pressed={!!alertOn}>
              <IconBell /> {t(alertOn ? 'podcasts.alert_set' : 'podcasts.alert_me', { term: searched })}
            </button>
          )}
          {episodes && episodes.length === 0 && <p className="jx-empty">{t('podcasts.no_episode_results', { query: searched })}</p>}
          {episodes && episodes.length > 0 && <EpisodeList showShow episodes={episodes.map(refOfFound)} />}
          {canAlert && alerts.length > 0 && (
            <>
              <p className="jx-label">{t('podcasts.alerts')}</p>
              <p className="jx-fine">{t('podcasts.alerts_note')}</p>
              <SwipeGroup>
                <ul className="jx-list">
                  {alerts.map((a) => (
                    <li key={a.term}>
                      <SwipeRow
                        id={a.term}
                        frontClassName="jx-pod-front"
                        right={{ text: t('common.remove'), label: t('podcasts.remove_alert_named', { term: a.term }), tone: 'danger', onAction: () => alertUndo.deleted(removeAlert(a.term)) }}
                      >
                        <button type="button" className="jx-row" onClick={() => { setQuery(a.term); void submit(a.term, 'episodes') }}>
                          <span className="jx-pod-icon" aria-hidden><IconBell /></span>
                          <span>
                            <b>{a.term}</b>
                            <small>{t('podcasts.alert_since', { date: dateText(t, a.at) })}</small>
                          </span>
                        </button>
                      </SwipeRow>
                    </li>
                  ))}
                </ul>
              </SwipeGroup>
            </>
          )}
          {alertUndo.item && <UndoToast text={t('podcasts.alert_removed')} of={alertUndo.item} onUndo={() => void alertUndo.undo()} onDismiss={alertUndo.dismiss} />}
        </>
      )}
      {mode === 'shows' && results && results.length === 0 && <p className="jx-empty">{t('podcasts.no_results', { query: query.trim() })}</p>}
      {mode === 'shows' && results && results.length > 0 && <FoundShowRows results={results} adding={adding} onAdd={(r) => void add(r.feedUrl, r)} />}
      {mode === 'shows' && (<>
      <p className="jx-label">{t('podcasts.opml_title')}</p>
      <p className="jx-sub">{t('podcasts.opml_note')}</p>
      <div className="jx-actions">
        {hasNativeImporter() ? (
          <button type="button" className="jx-btn" onClick={() => void pickOpml()}>{t('podcasts.import_opml')}</button>
        ) : (
          <label className="jx-btn">
            {t('podcasts.import_opml')}
            <input
              type="file"
              // Not in the Android app: its file chooser maps these to MIME
              // types and knows none for .opml, so the file was greyed out.
              accept={nativePlatform() === 'android' ? undefined : '.opml,.xml,text/xml,text/x-opml,application/xml'}
              className="jx-sr"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void file.text().then(fromFile)
              }}
            />
          </label>
        )}
        <button type="button" className="jx-btn" disabled={lib.shows.length === 0} onClick={() => void save()}>{t('podcasts.export_opml')}</button>
      </div>
      </>)}
    </div>
  )
}

// ── Up Next ──────────────────────────────────────────────────────────────────

function UpNextScreen() {
  const t = useT()
  const lib = usePodcastStore((s) => s.lib)
  const restore = usePodcastStore((s) => s.restore)
  const unqueue = usePodcastStore((s) => s.unqueue)
  const queueNext = usePodcastStore((s) => s.queueNext)
  const moveQueued = usePodcastStore((s) => s.moveQueued)
  const play = usePodcastStore((s) => s.play)
  const undo = useUndo<{ lib: PodcastLibrary; text: string }>((x) => restore(x.lib))
  const sel = useHoldSelect(lib.queue.map((q) => q.id), { back: false })
  const [drag, setDrag] = useState<{ id: string; from: number; dy: number } | null>(null)
  const rowH = useRef(64)
  const list = useRef<HTMLUListElement>(null)

  const remove = (ids: string[]) => {
    const before = usePodcastStore.getState().lib
    unqueue(ids)
    undo.deleted({ lib: before, text: t.plural('podcasts.removed', ids.length) })
  }

  const target = drag ? Math.max(0, Math.min(lib.queue.length - 1, drag.from + Math.round(drag.dy / rowH.current))) : -1

  const gripProps = (id: string, index: number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (sel.selecting) return
      e.preventDefault()
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      const li = (e.currentTarget as HTMLElement).closest('li')
      if (li) rowH.current = li.getBoundingClientRect().height || 64
      const startY = e.clientY
      haptic('thunk')
      setDrag({ id, from: index, dy: 0 })
      const move = (ev: PointerEvent) => setDrag((d) => (d ? { ...d, dy: ev.clientY - startY } : d))
      const up = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', up)
        const to = Math.max(0, Math.min(lib.queue.length - 1, index + Math.round((ev.clientY - startY) / rowH.current)))
        if (to !== index) moveQueued(id, to)
        setDrag(null)
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', up)
    },
  })

  return (
    <div className="jx-page">
      <div className="jx-hero">
        <h1 className="jx-h1">{t('podcasts.up_next')}</h1>
        <p className="jx-sub">{lib.queue.length ? [t.plural('podcasts.episodes', lib.queue.length), totalTime(lib.queue)].filter(Boolean).join(' · ') : t('podcasts.up_next_none')}</p>
      </div>
      {lib.current && (
        <>
          <p className="jx-label">{t('podcasts.now_on')}</p>
          <button type="button" className="jx-row jx-pod-now" onClick={() => navigate({ view: 'podcasts', pod: 'playing' })}>
            <Art src={lib.current.artwork} className="jx-thumb" />
            <span>
              <b>{lib.current.title}</b>
              <small>{lib.current.showTitle}</small>
            </span>
          </button>
        </>
      )}
      {lib.queue.length === 0 ? (
        <p className="jx-empty">{t('podcasts.up_next_empty')}</p>
      ) : (
        <>
          <p className="jx-label">{t('podcasts.then')}</p>
          {sel.selecting && (
            <SelectBar count={sel.picked.length} onDone={sel.done}>
              <button type="button" className="jx-link" disabled={!sel.picked.length} onClick={() => { [...sel.picked].reverse().forEach((id) => { const q = lib.queue.find((x) => x.id === id); if (q) queueNext(q) }); sel.done() }}>{t('podcasts.move_top')}</button>
              <button type="button" className="jx-link jx-pod-danger" disabled={!sel.picked.length} onClick={() => { remove(sel.picked); sel.done() }}>{t('common.remove')}</button>
            </SelectBar>
          )}
          <SwipeGroup>
            <ul className="jx-list" ref={list}>
              {lib.queue.map((q, i) => {
                const lifted = drag?.id === q.id
                // The others make room for the one being dragged.
                const shift = drag && !lifted ? (i > drag.from && i <= target ? -1 : i < drag.from && i >= target ? 1 : 0) : 0
                return (
                  <li
                    key={q.id}
                    className={`${sel.selecting ? `jx-pick${sel.isSelected(q.id) ? ' on' : ''}` : ''}${lifted ? ' jx-pod-lifted' : ''}`}
                    style={lifted ? { transform: `translateY(${drag!.dy}px)` } : shift ? { transform: `translateY(${shift * rowH.current}px)` } : undefined}
                    onTouchStart={sel.selecting || drag ? undefined : sel.holdStart(q.id)}
                  >
                    <SwipeRow
                      id={q.id}
                      disabled={sel.selecting || !!drag}
                      frontClassName="jx-pod-front"
                      right={{ text: t('common.remove'), label: t('podcasts.remove_named', { title: q.title }), tone: 'danger', onAction: () => remove([q.id]) }}
                      left={{ text: t('podcasts.move_top'), label: t('podcasts.move_top_named', { title: q.title }), tone: 'accent', onAction: () => queueNext(q) }}
                      focusActions={[{ label: t('podcasts.select_named', { title: q.title }), onClick: () => sel.start(q.id) }]}
                    >
                      <div className="jx-pod-ep">
                        <button type="button" className="jx-row" onClick={() => (sel.selecting ? sel.toggle(q.id) : void play(q))}>
                          <Art src={q.artwork} className="jx-thumb" />
                          <span>
                            <b>{q.title}</b>
                            <small>{[q.showTitle, lengthText(q.durationSec)].filter(Boolean).join(' · ')}</small>
                          </span>
                        </button>
                        <span className="jx-pod-grip" {...gripProps(q.id, i)} aria-hidden>
                          <IconGrip />
                        </span>
                        <span className="jx-sr">
                          <button type="button" disabled={i === 0} onClick={() => moveQueued(q.id, i - 1)}>{t('podcasts.move_up_named', { title: q.title })}</button>
                          <button type="button" disabled={i === lib.queue.length - 1} onClick={() => moveQueued(q.id, i + 1)}>{t('podcasts.move_down_named', { title: q.title })}</button>
                        </span>
                      </div>
                    </SwipeRow>
                  </li>
                )
              })}
            </ul>
          </SwipeGroup>
          <p className="jx-fine">{t('podcasts.reorder_hint')}</p>
        </>
      )}
      {undo.item && <UndoToast text={undo.item.text} of={undo.item} onUndo={() => void undo.undo()} onDismiss={undo.dismiss} />}
    </div>
  )
}

// ── Downloads ────────────────────────────────────────────────────────────────

function DownloadsScreen() {
  const t = useT()
  const downloads = usePodcastStore((s) => s.downloads)
  const lib = usePodcastStore((s) => s.lib)
  const deleteDownloads = usePodcastStore((s) => s.deleteDownloads)
  const deletePlayed = usePodcastStore((s) => s.deletePlayedDownloads)
  const index = useEpisodeIndex()
  // A file deleted for real only once its Undo has gone.
  const [pending, setPending] = useState<string[]>([])
  const undo = useUndo<string[]>((ids) => setPending((p) => p.filter((id) => !ids.includes(id))))
  useEffect(() => {
    if (undo.item || pending.length === 0) return
    void deleteDownloads(pending)
    setPending([])
  }, [undo.item]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (pending.length) void usePodcastStore.getState().deleteDownloads(pending) }, [pending])
  const ids = Object.keys(downloads)
    .filter((id) => !pending.includes(id))
    .sort((a, b) => downloads[b].at - downloads[a].at)
  const sel = useHoldSelect(ids, { back: false })
  const [note, setNote] = useState<string | null>(null)
  const playedCount = ids.filter((id) => isPlayed(lib, id)).length
  const drop = (gone: string[]) => {
    setPending((p) => [...p, ...gone])
    undo.deleted(gone)
  }
  const episodes = ids.map((id) => index.get(id)).filter((e): e is EpisodeRef & { notes?: string } => !!e)

  return (
    <div className="jx-page">
      <div className="jx-hero">
        <h1 className="jx-h1">{t('podcasts.downloads')}</h1>
        <p className="jx-sub">{ids.length ? t.plural('podcasts.episodes', ids.length) : t('podcasts.downloads_none')}</p>
      </div>
      {playedCount > 0 && (
        <button
          type="button"
          className="jx-btn"
          onClick={async () => {
            const ok = await phoneConfirm({ message: t('podcasts.delete_played_confirm'), confirmLabel: t('common.delete'), danger: true })
            if (!ok) return
            const n = await deletePlayed()
            setNote(t.plural('podcasts.deleted_downloads', n))
          }}
        >
          {t('podcasts.delete_played_downloads')}
        </button>
      )}
      {note && <p className="jx-card" role="status">{note}</p>}
      {ids.length === 0 && <p className="jx-empty">{t('podcasts.downloads_empty')}</p>}
      {sel.selecting && (
        <SelectBar count={sel.picked.length} onDone={sel.done}>
          <button type="button" className="jx-link jx-pod-danger" disabled={!sel.picked.length} onClick={() => { drop(sel.picked); sel.done() }}>{t('common.delete')}</button>
        </SelectBar>
      )}
      <DownloadRows episodes={episodes} sel={sel} onDelete={drop} />
      {undo.item && <UndoToast text={t.plural('podcasts.deleted_downloads', undo.item.length)} of={undo.item} onUndo={() => void undo.undo()} onDismiss={undo.dismiss} />}
    </div>
  )
}

function DownloadRows({ episodes, sel, onDelete }: { episodes: (EpisodeRef & { notes?: string })[]; sel: ReturnType<typeof useHoldSelect>; onDelete(ids: string[]): void }) {
  const t = useT()
  const lib = usePodcastStore((s) => s.lib)
  const play = usePodcastStore((s) => s.play)
  const markPlayed = usePodcastStore((s) => s.markPlayed)
  return (
    <SwipeGroup>
      <ul className="jx-list">
        {episodes.map((ep) => {
          const played = isPlayed(lib, ep.id)
          return (
            <li key={ep.id} className={`${sel.selecting ? `jx-pick${sel.isSelected(ep.id) ? ' on' : ''}` : ''}${played ? ' jx-pod-played' : ''}`} onTouchStart={sel.selecting ? undefined : sel.holdStart(ep.id)}>
              <SwipeRow
                id={ep.id}
                disabled={sel.selecting}
                frontClassName="jx-pod-front"
                right={{ text: t('common.delete'), label: t('podcasts.delete_download_named', { title: ep.title }), tone: 'danger', onAction: () => onDelete([ep.id]) }}
                left={{ text: played ? t('podcasts.swipe_unplayed') : t('podcasts.swipe_played'), label: t(played ? 'podcasts.mark_unplayed' : 'podcasts.mark_played'), tone: 'neutral', onAction: () => markPlayed([ep.id], !played) }}
                focusActions={[{ label: t('podcasts.select_named', { title: ep.title }), onClick: () => sel.start(ep.id) }]}
              >
                <button type="button" className="jx-row" onClick={() => (sel.selecting ? sel.toggle(ep.id) : void play(ep))}>
                  <Art src={ep.artwork} className="jx-thumb" />
                  <span>
                    <b>{ep.title}</b>
                    <small>{[ep.showTitle, played ? t('podcasts.played') : lengthText(ep.durationSec)].filter(Boolean).join(' · ')}</small>
                  </span>
                </button>
              </SwipeRow>
            </li>
          )
        })}
      </ul>
    </SwipeGroup>
  )
}

// ── Suggestions ──────────────────────────────────────────────────────────────

/** Apple's chart, read once a session per store. */
const chartCache = new Map<string, Promise<ChartShow[]>>()
/** Chart entries' feed addresses, looked up with Apple once a session. */
const lookups = new Map<number, FoundShow>()
/** How many suggestions the row shows. */
const SUGGESTIONS = 12

/**
 * A row of popular shows to try, swiped sideways (James, 2026-12-05: "a
 * swipeable line … of random (but high rated) podcast suggestions"). From
 * Apple's free Top Podcasts chart for the phone's store: twelve of its top 50
 * at random, a new draw each visit to the tab, none already followed. Tapping
 * one follows it (its feed address looked up with Apple first); a followed one
 * opens its page. Nothing shows when the chart can't be read.
 */
function Suggestions({ onHide }: { onHide(): void }) {
  const t = useT()
  const shows = usePodcastStore((s) => s.lib.shows)
  const followFeed = usePodcastStore((s) => s.followFeed)
  const explore = usePodcastStore((s) => s.explore)
  const [chart, setChart] = useState<ChartShow[] | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [followedHere, setFollowedHere] = useState<Record<number, string>>({})
  const country = countryOf(typeof navigator !== 'undefined' ? navigator.language : undefined)
  useEffect(() => {
    let live = true
    const key = country ?? 'us'
    let load = chartCache.get(key)
    if (!load) {
      // A failure isn't kept: the next visit to the tab tries again.
      load = (async () => {
        for (const url of appleTopUrls(country)) {
          try {
            const list = parseAppleTop(await getJson(url))
            if (list.length) return list
          } catch {
            // the next one
          }
        }
        chartCache.delete(key)
        return []
      })()
      chartCache.set(key, load)
    }
    void load.then((list) => { if (live) setChart(list) })
    return () => { live = false }
  }, [country])
  // Drawn once per visit: following one doesn't reshuffle the row under the finger.
  const [seed] = useState(() => Math.random())
  const picked = useMemo(() => {
    if (!chart) return []
    let n = seed
    const random = () => ((n = (n * 9301 + 49297) % 233280), n / 233280)
    return pickSuggestions(chart, new Set(shows.map((s) => s.title.toLowerCase())), SUGGESTIONS, random)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, seed])
  if (picked.length === 0) return null

  /** The show behind a chart entry (its feed address), asked of Apple once. */
  const lookUp = async (show: ChartShow): Promise<FoundShow | undefined> => {
    let found = lookups.get(show.id)
    if (!found) {
      found = parseAppleSearch(await getJson(appleLookupUrl(show.id, country)))[0]
      if (found) lookups.set(show.id, found)
    }
    return found
  }
  // The card: the show's page, to look round without following it (James,
  // 2026-12-05: "Let me explore a podcast without having to follow it").
  const open = async (show: ChartShow) => {
    if (busy !== null) return
    setBusy(show.id)
    try {
      const found = await lookUp(show)
      if (found) navigate({ view: 'podcasts', pod: 'show', showId: explore(found.feedUrl, { title: found.title, author: found.author, artwork: found.artwork ?? show.artwork }) })
    } catch {
      // Unreadable just now: tap again.
    } finally {
      setBusy(null)
    }
  }
  // Its + Follow, a button of its own under the card.
  const follow = async (show: ChartShow) => {
    if (followedHere[show.id]) return
    if (busy !== null) return
    setBusy(show.id)
    try {
      const found = await lookUp(show)
      if (!found) return
      const problem = await followFeed(found.feedUrl, { title: found.title, author: found.author, artwork: found.artwork ?? show.artwork })
      if (!problem) {
        haptic('tap')
        setFollowedHere((m) => ({ ...m, [show.id]: found.feedUrl }))
      }
    } catch {
      // Unreadable just now: the card stays as it was, to try again.
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="jx-pod-suggest" aria-label={t('podcasts.suggested')}>
      <div className="jx-pod-suggest-head">
        <p className="jx-label">{t('podcasts.suggested')}</p>
        <button type="button" className="jx-link" onClick={onHide} aria-label={t('podcasts.hide_suggested')}>{t('podcasts.hide')}</button>
      </div>
      {/* `row`, not a bare data-swipe-x: only a sideways move is the row's,
          so a pull down that starts on it still opens the drawer above
          (2026-12-05: "unable to swipe down to show the hidden drawer"). */}
      <ul className="jx-pod-suggest-row" data-swipe-x="row">
        {picked.map((show) => {
          const following = !!followedHere[show.id]
          return (
            <li key={show.id}>
              <button
                type="button"
                className="jx-pod-suggest-card"
                onClick={() => void open(show)}
                aria-label={t('podcasts.open_show', { title: show.title })}
                aria-busy={busy === show.id || undefined}
              >
                <Art src={show.artwork} className="jx-pod-suggest-art" />
                <b>{show.title}</b>
                {show.author && <small>{show.author}</small>}
              </button>
              <button
                type="button"
                className={`jx-pod-suggest-follow${following ? ' on' : ''}`}
                onClick={() => void follow(show)}
                disabled={following}
                aria-label={following ? t('podcasts.following') : t('podcasts.follow_named', { title: show.title })}
              >
                {busy === show.id ? <IconMore /> : following ? t('podcasts.following') : <><IconPlus />{t('podcasts.follow')}</>}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** How many the Latest row holds. */
const LATEST = 12

/**
 * The newest episode not yet played of each show followed (one a show), on a
 * record SHELF at the top of the Podcasts page: the episodes stand on the
 * wooden rail and swipe along like the Shelves tab, the one in the middle with
 * its record out and its name under it (James, 2026-12-17: "On podcast treat
 * latest episodes as a shelf"; a carousel of cards since 2026-12-06). A tap on
 * the middle one plays it and opens the player (the one already on just opens
 * the player); a tap on a side one brings it to the middle. Nothing to show, no
 * shelf.
 */
function LatestEpisodes() {
  const t = useT()
  const lib = usePodcastStore((s) => s.lib)
  const feeds = usePodcastStore((s) => s.feeds)
  const hideShort = useSettingsStore((s) => s.podcastHideShort)
  const latest = useMemo(() => {
    const out: LatestItem[] = []
    for (const show of lib.shows) {
      const feed = feeds[show.feedUrl]
      if (!feed) continue
      // One episode a show, its newest not yet played (James, 2026-12-06: "In
      // the latest episodes, only show one episode from each podcast").
      const ep = (hideShort ? withoutShort(feed.episodes) : feed.episodes).find((e) => !isPlayed(lib, e.id))
      if (ep) out.push({ ref: refOf(ep, feed.show), showArt: feed.show.artwork ?? show.artwork, published: ep.published, durationSec: ep.durationSec })
    }
    return out.sort((a, b) => (b.published ?? 0) - (a.published ?? 0)).slice(0, LATEST)
  }, [lib, feeds, hideShort])
  if (latest.length === 0) return null

  return (
    <section className="jx-pod-latest" aria-label={t('podcasts.latest_episodes')}>
      <p className="jx-label">{t('podcasts.latest_episodes')}</p>
      <div className="jx-web">
        <ShelfRow<LatestItem>
          items={latest}
          label={t('podcasts.latest_episodes')}
          keyOf={(x) => x.ref.id}
          nameOf={(x) => x.ref.title}
          verb="play"
          render={(x) => <LatestSleeve item={x} />}
          open={(x) => {
            if (usePodcastStore.getState().lib.current?.id === x.ref.id) navigate({ view: 'podcasts', pod: 'playing' })
            else playThenOpen(x.ref)
          }}
          caption={(x) => ({ title: x.ref.title, detail: [x.ref.showTitle, dateText(t, x.published)].filter(Boolean).join(' · ') })}
        />
      </div>
    </section>
  )
}

type LatestItem = { ref: EpisodeRef; showArt?: string; published?: number; durationSec?: number }

/**
 * An episode as it stands on the shelf: the show's art as the sleeve with the
 * episode's record behind it, which the shelf slides up for the one in the
 * middle (`.jb-sleeve-disc`, as an album's `Sleeve`). A bar along the foot
 * shows how far in you are.
 */
function LatestSleeve({ item: { ref, showArt, durationSec } }: { item: LatestItem }) {
  const share = usePodcastStore((s) => fractionPlayed(s.lib.progress[ref.id], durationSec))
  return (
    <>
      <span className="jb-sleeve-disc absolute inset-x-[9%] -top-[16%] aspect-square overflow-hidden rounded-full bg-slate-900 shadow-md dark:bg-[#12192b]" aria-hidden>
        <VinylRecordFace url={artSrc(ref.artwork ?? showArt)} hue={fallbackHue(ref.feedUrl)} />
      </span>
      <span className="jx-pod-latest-art relative block aspect-square w-full overflow-hidden rounded-md shadow-lg ring-1 ring-black/10">
        <Art src={ref.artwork} fallback={showArt} className="jx-pod-shelf-art" />
        {share > 0 && <span className="jx-pod-latest-bar" aria-hidden><span style={{ width: `${Math.round(share * 100)}%` }} /></span>}
      </span>
    </>
  )
}

// ── The player ───────────────────────────────────────────────────────────────

export function PodcastPlayer() {
  const t = useT()
  const current = usePodcastStore((s) => s.lib.current)
  const player = usePodcastStore((s) => s.player)
  const playError = usePodcastStore((s) => s.playError)
  const toggle = usePodcastStore((s) => s.toggle)
  const skip = usePodcastStore((s) => s.skip)
  const seek = usePodcastStore((s) => s.seek)
  // A tap jumps 15 / 30; a hold runs on until let go (`lib/holdToSeek.ts`).
  const isLoaded = () => {
    const st = usePodcastStore.getState()
    return !!st.lib.current && st.player.id === st.lib.current.id
  }
  const backHold = useHoldToSeek(
    -1,
    () => {
      if (isLoaded()) return skip(-15)
      const st = usePodcastStore.getState()
      const was = st.lib.current ? st.lib.progress[st.lib.current.id]?.sec ?? 0 : 0
      seek(Math.max(0, was - 15))
    },
    (sec) => {
      if (isLoaded()) seekPodcastBy(skip)(sec)
    },
  )
  const forwardHold = useHoldToSeek(1, () => { if (isLoaded()) skip(30) }, seekPodcastBy(skip))
  const setSpeed = usePodcastStore((s) => s.setSpeed)
  const markPlayed = usePodcastStore((s) => s.markPlayed)
  const finish = usePodcastStore((s) => s.finish)
  const restore = usePodcastStore((s) => s.restore)
  const play = usePodcastStore((s) => s.play)
  const progress = usePodcastStore((s) => (current ? s.lib.progress[current.id] : undefined))
  const speed = useSettingsStore((s) => s.podcastSpeed)
  const chapterOnly = useSettingsStore((s) => s.bookChapterOnly)
  const setSetting = useSettingsStore((s) => s.set)
  const index = useEpisodeIndex()
  // Undo for "Played": the library as it was, and the episode that was on.
  const undo = useUndo<{ lib: PodcastLibrary; ref: EpisodeRef; wasPlaying: boolean }>((x) => {
    const state = usePodcastStore.getState()
    const movedOn = state.lib.current?.id !== x.ref.id
    restore(x.lib)
    if (movedOn) void play(x.ref)
    else if (x.wasPlaying && !state.player.playing) state.toggle()
  })
  const [picking, setPicking] = useState(false)
  const [scrub, setScrub] = useState<number | null>(null)
  const [notesOpen, setNotesOpen] = useState(false)
  const [chaptersOpen, setChaptersOpen] = useState(false)
  // Opened by a tap: scrolled into view, its chip row kept on screen (suite rule).
  const chipRow = useRef<HTMLDivElement>(null)
  const notesRef = useRevealWhenOpened<HTMLParagraphElement>(notesOpen, chipRow)
  const chaptersRef = useRevealWhenOpened<HTMLDivElement>(chaptersOpen, chipRow)
  const jumpTo = usePodcastStore((s) => s.jumpTo)
  const chapters = useChapters(current?.id, current?.feedUrl)
  const [drawer, setDrawer] = useState(false)
  const size = usePodcastDeckSize()
  // The drawer's Keep awake holds the screen on while this player is open, as on the music's.
  useKeepAwake(useSettingsStore((s) => s.keepAwake))
  // The episode's picture, else its show's, else none (the deck's own colours).
  const showArt = usePodcastStore((s) => (current ? s.lib.shows.find((sh) => sh.feedUrl === current.feedUrl)?.artwork : undefined))
  const episodeArt = useLoadableImage(useArt(current?.artwork))
  const fallbackArt = useLoadableImage(useArt(showArt))
  const art = episodeArt ?? fallbackArt
  // On the record player the sleeve is the SHOW and the label the EPISODE
  // (James, 2026-12-05), each standing in for the other when it is missing.
  const sleeveArt = fallbackArt ?? episodeArt
  const colour = useArtColour(art, current?.feedUrl ?? 'podcast')

  if (!current) return <p className="jx-empty">{t('podcasts.nothing_playing')}</p>
  const loaded = player.id === current.id
  const duration = loaded && player.durationSec > 0 ? player.durationSec : current.durationSec ?? 0
  const at = scrub ?? (loaded ? player.currentSec : progress?.sec ?? 0)
  const notes = index.get(current.id)?.notes
  const playing = loaded && player.playing
  const busy = loaded && player.loading
  const played = progress?.played === true
  const year = current.published ? new Date(current.published).getFullYear() : undefined
  const release = () => { if (scrub !== null) { seek(scrub); setScrub(null) } }
  const share = duration ? Math.min(1, at / duration) * 100 : 0
  const openShow = () => {
    // An audiobook's chapter: its book's page (2026-12-18).
    const book = bookIdOf(current.feedUrl)
    if (book) return navigate({ view: 'audiobooks', book })
    const id = usePodcastStore.getState().lib.shows.find((s) => s.feedUrl === current.feedUrl)?.id
    if (id) navigate({ view: 'podcasts', pod: 'show', showId: id })
  }

  return (
    <div className="jx-playing jx-pod-stage">
      {/* The music's ground (`NowPlaying`): the artwork's colour washed behind
          the deck, and the artwork itself, softened, at the top and bottom. Both turned
          down in dark mode so the room stays dark, as the music's are. */}
      {colour && (
        <div
          className="pointer-events-none fixed inset-0 -z-20 dark:opacity-40"
          style={{ background: `radial-gradient(130% 75% at 50% 42%, ${rgba(colour, 0.4)} 0%, ${rgba(colour, 0.18)} 45%, transparent 80%)` }}
          aria-hidden
        />
      )}
      {art && (
        <div className="jx-pod-ground" aria-hidden>
          <img src={art} alt="" referrerPolicy="no-referrer" />
        </div>
      )}

      <div className="jx-pod-words">
        {/* One line, "…" past it, the whole title on a tap (`OneLineTitle`). */}
        <OneLineTitle text={current.title} className="jx-pod-title" />
        <button type="button" className="jx-pod-show" onClick={openShow}>
          {current.showTitle}
          {current.published ? ` · ${dateText(t, current.published)}` : ''}
        </button>
      </div>

      <div className="jx-pod-deckrow">
        <PodcastDeck
          url={art}
          sleeveUrl={sleeveArt}
          hueKey={current.feedUrl}
          year={year}
          size={size}
          playing={playing}
          loading={busy}
          currentSec={at}
          durationSec={duration}
          toggle={toggle}
          seek={seek}
          skip={(by) => (loaded ? skip(by) : seek(Math.max(0, at + by)))}
          // Back to the show's page, its sleeve growing out of the deck, as a
          // record opens its album (Up Next is in the drawer below).
          onOpen={() => {
            const book = bookIdOf(current.feedUrl)
            if (book) return navigate({ view: 'audiobooks', book })
            const show = usePodcastStore.getState().lib.shows.find((sh) => sh.feedUrl === current.feedUrl)
            navigate(show ? { view: 'podcasts', pod: 'show', showId: show.id } : { view: 'podcasts', pod: 'upnext' })
          }}
          label={t('podcasts.open_show', { title: current.showTitle })}
        />
      </div>

      <div className="jx-pod-transport">
        {/* The speed chooser, just above the scrubber at its right end (James,
            2026-12-05). A tap opens the choices; the drawer's button only steps it. */}
        <div className="jx-pod-speedrow">
          <button type="button" className="jx-pod-speed" onClick={() => setPicking(true)} aria-label={t('podcasts.speed_title')}>
            {formatSpeed(speed, t.locale)}
          </button>
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(1, duration)}
          step={1}
          value={Math.min(at, Math.max(1, duration))}
          disabled={!duration}
          onChange={(e) => setScrub(Number(e.target.value))}
          onPointerUp={release}
          onKeyUp={release}
          onBlur={release}
          aria-label={t('podcasts.position')}
          aria-valuetext={t('podcasts.position_of', { at: clock(at), length: duration ? clock(duration) : '' })}
          className="jb-scrub block h-1.5 w-full cursor-pointer appearance-none disabled:cursor-default"
          style={{ background: `linear-gradient(to right, var(--jb-accent, #E05504) ${share}%, rgb(148 163 184 / 0.35) ${share}%)` }}
        />
        <div className="jx-pod-times">
          <span aria-hidden>{clock(at)}</span>
          <span aria-hidden>{duration ? `−${clock(Math.max(0, duration - at))}` : ''}</span>
        </div>
        <div className="jx-pod-controls">
          <button type="button" className="jx-pod-skip jx-holdable" {...backHold} aria-label={t('podcasts.back15')}>
            <IconBack15 />
          </button>
          <button type="button" className="jx-pod-big" onClick={toggle} aria-label={playing ? t('common.pause') : t('common.play')} aria-busy={busy || undefined}>
            {busy && !playing ? (
              <svg viewBox="0 0 20 20" className="jx-pod-spin" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M10 3a7 7 0 1 0 7 7" /></svg>
            ) : playing ? <IconPause /> : <IconPlay />}
          </button>
          <button type="button" className="jx-pod-skip jx-holdable" {...forwardHold} aria-label={t('podcasts.forward30')} disabled={!loaded}>
            <IconForward30 />
          </button>
        </div>
        {playError && <p className="jx-card" role="alert">{t('podcasts.play_failed')}</p>}
        <div className="jx-pod-chiprow" ref={chipRow}>
          <button type="button" className="jx-pod-chip" aria-pressed={notesOpen} onClick={() => setNotesOpen((o) => !o)}>
            <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden><path d="M4 3h9a1 1 0 0 1 1 1v11.5a.5.5 0 0 1-.79.4L9 13.6l-4.21 2.3A.5.5 0 0 1 4 15.5V4a1 1 0 0 1 1-1Zm2 3a.75.75 0 0 0 0 1.5h5a.75.75 0 0 0 0-1.5H6Zm0 3a.75.75 0 0 0 0 1.5h3a.75.75 0 0 0 0-1.5H6Z" /></svg>
            {notesOpen ? t('podcasts.hide_notes') : t('podcasts.show_notes')}
          </button>
          {chapters.length > 0 && (
            <button type="button" className="jx-pod-chip" aria-pressed={chaptersOpen} onClick={() => setChaptersOpen((o) => !o)}>
              <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden><path d="M3 4.75A.75.75 0 0 1 3.75 4h1.5a.75.75 0 0 1 0 1.5h-1.5A.75.75 0 0 1 3 4.75Zm4 0A.75.75 0 0 1 7.75 4h8.5a.75.75 0 0 1 0 1.5h-8.5A.75.75 0 0 1 7 4.75ZM3 10a.75.75 0 0 1 .75-.75h1.5a.75.75 0 0 1 0 1.5h-1.5A.75.75 0 0 1 3 10Zm4 0a.75.75 0 0 1 .75-.75h8.5a.75.75 0 0 1 0 1.5h-8.5A.75.75 0 0 1 7 10Zm-4 5.25a.75.75 0 0 1 .75-.75h1.5a.75.75 0 0 1 0 1.5h-1.5a.75.75 0 0 1-.75-.75Zm4 0a.75.75 0 0 1 .75-.75h8.5a.75.75 0 0 1 0 1.5h-8.5a.75.75 0 0 1-.75-.75Z" /></svg>
              {chaptersOpen ? t('podcasts.hide_chapters') : t('podcasts.chapters')}
            </button>
          )}
          {/* An audiobook: read on, or stop after each chapter (James, 2026-12-28); the book's page has it too. */}
          {bookIdOf(current.feedUrl) && (
            <button
              type="button"
              className="jx-pod-chip"
              aria-label={t('audiobooks.chapter_end_tap', {
                mode: t(chapterOnly ? 'audiobooks.chapter_only' : 'audiobooks.continuous'),
                next: t(chapterOnly ? 'audiobooks.continuous' : 'audiobooks.chapter_only'),
              })}
              onClick={() => { setSetting('bookChapterOnly', !chapterOnly); haptic('tap') }}
            >
              {t(chapterOnly ? 'audiobooks.chapter_only' : 'audiobooks.continuous')}
              <CycleDots at={chapterOnly ? 1 : 0} of={2} />
            </button>
          )}
        </div>
      </div>

      {chaptersOpen && chapters.length > 0 && (
        <div ref={chaptersRef} className="self-stretch">
          <ChapterList chapters={chapters} at={at} onJump={jumpTo} />
        </div>
      )}
      {notesOpen && (
        <p ref={notesRef} className="jx-pod-notes">
          {notes ? <LinkedNotes notes={notes} durationSec={duration} onJump={jumpTo} /> : t('podcasts.no_notes')}
        </p>
      )}

      {/* Speed, sleep, Up Next and played: folded away under the page's end
          and pulled up into view, as the music's shuffle and repeats are
          (`FoldUp`). */}
      <FoldUp open={drawer} onOpen={() => setDrawer(true)} onClose={() => setDrawer(false)}>
        {/* The SAME drawer as the music's (2026-12-05): one set of buttons
            and one hold to edit, leaving out what does nothing for a podcast. */}
        <PlayModes
          kind="podcast"
          podcast={{
            played,
            onPlayed: () => {
              if (played) return markPlayed([current.id], false)
              const ref = current
              const wasPlaying = playing
              const before = finish()
              if (before) undo.deleted({ lib: before, ref, wasPlaying })
            },
          }}
        />
      </FoldUp>

      {picking && (
        <BottomSheet label={t('podcasts.speed_title')} title={t('podcasts.speed_title')} onClose={() => setPicking(false)}>
          {/* A wheel to spin (2026-12-05), its speed taken as it comes to rest. */}
          {/* No `jx` wrapper: that class is a whole screen tall. The colours
              are on the page root (`html.jx-phone`). */}
          <SpeedWheel speed={speed} locale={t.locale} label={t('podcasts.speed_title')} onChange={setSpeed} onTapChosen={() => setPicking(false)} />
        </BottomSheet>
      )}
      {undo.item && <UndoToast text={t('podcasts.marked_played')} of={undo.item} onUndo={() => void undo.undo()} onDismiss={undo.dismiss} />}
    </div>
  )
}

/** A small play mark, beside a time you can jump to. */
function JumpMark() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden className="jx-pod-jump-mark">
      <path d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm-1.6 4.9 4.8 2.7a.5.5 0 0 1 0 .8l-4.8 2.7a.5.5 0 0 1-.75-.43V7.33a.5.5 0 0 1 .75-.43Z" />
    </svg>
  )
}

/** The episode's chapters: each a row that plays from its start; the one playing marked. */
function ChapterList({ chapters, at, onJump }: { chapters: Chapter[]; at: number; onJump(sec: number): void }) {
  const t = useT()
  const now = chapterAt(chapters, at)
  return (
    <ol className="jx-pod-chapters" aria-label={t('podcasts.chapters')}>
      {chapters.map((c, i) => (
        <li key={`${c.start}-${i}`}>
          <button
            type="button"
            className="jx-pod-chapter"
            aria-current={i === now ? 'true' : undefined}
            aria-label={t('podcasts.jump_to', { time: clock(c.start), title: c.title })}
            onClick={() => onJump(c.start)}
          >
            <JumpMark />
            <span className="jx-pod-chapter-time">{clock(c.start)}</span>
            <span className="jx-pod-chapter-title">{c.title}</span>
          </button>
        </li>
      ))}
    </ol>
  )
}

/** Show notes with every written time a link that plays from it. */
function LinkedNotes({ notes, durationSec, onJump }: { notes: string; durationSec: number; onJump(sec: number): void }) {
  const t = useT()
  const pieces = useMemo(() => linkTimes(notes, durationSec), [notes, durationSec])
  return (
    <>
      {pieces.map((p, i) =>
        typeof p === 'string' ? (
          <span key={i}>{p}</span>
        ) : (
          <button key={i} type="button" className="jx-pod-time" aria-label={t('podcasts.jump_to', { time: p.text, title: '' }).trim()} onClick={() => onJump(p.sec)}>
            <JumpMark />
            {p.text}
          </button>
        ),
      )}
    </>
  )
}

/** Chapters fetched from a Podcasting 2.0 file, kept for the session. */
const fetchedChapters = new Map<string, Chapter[]>()

/** The episode's chapters: written in the feed, else its chapters file (fetched once). */
function useChapters(id: string | undefined, feedUrl: string | undefined): Chapter[] {
  const ep = usePodcastStore((s) => (id && feedUrl ? s.feeds[feedUrl]?.episodes.find((e) => e.id === id) : undefined))
  const url = ep?.chapters?.length ? undefined : ep?.chaptersUrl
  const [list, setList] = useState<Chapter[]>(() => (url ? fetchedChapters.get(url) ?? [] : []))
  useEffect(() => {
    if (!url) return setList([])
    const known = fetchedChapters.get(url)
    if (known) return setList(known)
    setList([])
    let live = true
    getJson(url)
      .then((data) => {
        const found = parseJsonChapters(data)
        fetchedChapters.set(url, found)
        if (live) setList(found)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [url])
  const fromNotes = useMemo(() => chaptersFromNotes(ep?.notes, ep?.durationSec), [ep?.notes, ep?.durationSec])
  if (ep?.chapters?.length) return ep.chapters
  return list.length ? list : fromNotes
}

/**
 * The picture, or null if it won't load. The deck then draws its own coloured
 * record, never a broken-image icon (2026-12-05: an episode saved with its MP3
 * as its "artwork" did exactly that).
 *
 * ⚠️ OPTIMISTIC: the address is used from the first render and dropped only
 * once it has failed. Waiting for the check first swapped the record and its
 * sleeve for new elements a few frames after the player opened, and Safari
 * ends a view transition whose elements are replaced: the show page's sleeve
 * travelling onto the deck was cut off after ~70 ms (`lib/morph.ts`, seen
 * frame by frame in the iOS Simulator). Checked once per address a session.
 */
const imageChecks = new Map<string, Promise<boolean>>()
/**
 * Address → when it failed. ⚠️ NOT FOR GOOD: one failure (a bad signal, a slow
 * host) kept the picture off the player for the rest of the session, which is
 * how pictures "sometimes disappear" (2026-12-05). It is tried again a minute
 * on; a kept copy (`blob:`) never needs the check.
 */
const badImages = new Map<string, number>()
const BAD_FOR_MS = 60_000
const isBad = (url: string) => {
  const at = badImages.get(url)
  if (at === undefined) return false
  if (Date.now() - at < BAD_FOR_MS) return true
  badImages.delete(url)
  imageChecks.delete(url)
  return false
}
function useLoadableImage(url: string | null): string | null {
  const [, setFailed] = useState(0)
  useEffect(() => {
    if (!url || url.startsWith('blob:') || isBad(url)) return
    let check = imageChecks.get(url)
    if (!check) {
      check = new Promise<boolean>((resolve) => {
        const img = new Image()
        img.referrerPolicy = 'no-referrer'
        img.onload = () => resolve(img.naturalWidth > 0)
        img.onerror = () => resolve(false)
        img.src = url
      })
      imageChecks.set(url, check)
    }
    let live = true
    void check.then((good) => {
      if (good || !live) return
      badImages.set(url, Date.now())
      setFailed((n) => n + 1)
    })
    return () => { live = false }
  }, [url])
  return url && !isBad(url) ? url : null
}

/**
 * The deck's width: the music's portrait rule (`clampDeck` in NowPlaying), a
 * share of the width, kept short enough for the title above and the transport
 * below to fit on a short phone.
 */
function usePodcastDeckSize(): number {
  const measure = () => {
    if (typeof window === 'undefined') return 280
    const byWidth = window.innerWidth * 0.62
    // 480: the words above and the (2026-12-05: roomier) transport below.
    const byHeight = Math.min(window.innerHeight * 0.46, window.innerHeight - 480)
    return Math.round(Math.max(180, Math.min(420, byWidth, byHeight)))
  }
  const [size, setSize] = useState(measure)
  useEffect(() => {
    const on = () => setSize(measure())
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return size
}

/** What's playing, docked above the tab bar, when it is a podcast. */
export function PodcastMini() {
  const t = useT()
  const current = usePodcastStore((s) => s.lib.current)
  const player = usePodcastStore((s) => s.player)
  const toggle = usePodcastStore((s) => s.toggle)
  const skip = usePodcastStore((s) => s.skip)
  const progress = usePodcastStore((s) => (current ? s.lib.progress[current.id] : undefined))
  const showArt = usePodcastStore((s) => (current ? s.lib.shows.find((sh) => sh.feedUrl === current.feedUrl)?.artwork : undefined))
  // A hold: resume the music or this podcast (`ResumeChooser`), as on the music's.
  const [choosing, setChoosing] = useState(false)
  const hold = useMiniHold(() => setChoosing(true))
  const miniForwardHold = useHoldToSeek(1, () => skip(30), seekPodcastBy(skip))
  // Swiped down, deliberately, it goes away, as the music's does (`pillAway.ts`).
  const away = usePillSwipeAway()
  if (!current) return null
  const loaded = player.id === current.id
  const duration = loaded && player.durationSec > 0 ? player.durationSec : current.durationSec ?? 0
  const at = loaded ? player.currentSec : progress?.sec ?? 0
  const playing = loaded && player.playing
  return (
    <div className={`jx-mini${playing ? ' playing' : ''}${away.className}`} style={away.style} {...away.handlers} data-swipe-x>
      {choosing && <ResumeChooser onClose={() => setChoosing(false)} />}
      <button type="button" className="jx-mini-open" {...hold.handlers} onClick={() => { if (!hold.consumed()) navigate({ view: 'podcasts', pod: 'playing' }) }} aria-label={t('podcasts.open_player', { title: current.title })}>
        {/* Pill B, as the music's MiniPlayer: the record peeks out of its sleeve while it plays.
            As on the record player, the sleeve is the SHOW and the label the EPISODE (James,
            2026-12-10), each standing in for the other when it is missing. */}
        <span className="jx-mini-sleeve" aria-hidden>
          <span className="jx-mini-record">
            <span className="relative block h-full w-full rounded-full bg-slate-900 shadow-md dark:bg-[#12192b]">
              <VinylRecordFace url={artSrc(current.artwork ?? showArt)} hue={fallbackHue(current.feedUrl)} />
            </span>
          </span>
          <Art src={showArt ?? current.artwork} fallback={current.artwork} className="jx-mini-cover" />
        </span>
        <span className="jx-mini-words">
          <b>{current.title}</b>
          <small>{current.showTitle}</small>
          <i className="jx-mini-line" aria-hidden><i style={{ transform: `scaleX(${duration ? Math.min(1, at / duration) : 0})` }} /></i>
        </span>
      </button>
      <button type="button" className="jx-mini-btn" onClick={toggle} aria-label={playing ? t('common.pause') : t('common.play')} aria-busy={(loaded && player.loading) || undefined}>
        {playing ? <IconPause /> : <IconPlay />}
      </button>
      <button type="button" className="jx-mini-btn jx-holdable" {...miniForwardHold} disabled={!loaded} aria-label={t('podcasts.forward30')}>
        <IconForward30 />
      </button>
    </div>
  )
}

/** The mini player's choice: the podcast while it is the thing playing (or last started). */
export function usePodcastInMini(): boolean {
  const musicTrack = usePlayerStore((s) => !!currentTrack(s))
  return usePodcastStore((s) => podcastShown(s, musicTrack))
}

/** A pin: a show kept at the top of the list. */
/**
 * A star before the name of a show followed from a members' feed (James, 2026-12-06: "show an
 * icon next to any ones that look premium"): its own paid-for address, often
 * without the adverts (`isMembersFeed`). Nothing for a free feed.
 */
function MembersMark({ feedUrl }: { feedUrl: string }) {
  const t = useT()
  if (!isMembersFeed(feedUrl)) return null
  return (
    <span className="jx-pod-members" role="img" aria-label={t('podcasts.members_feed')} title={t('podcasts.members_feed')}>
      <svg viewBox="0 0 16 16" aria-hidden><path d="M8 1.6l1.9 4 4.4.5-3.3 3 .9 4.3L8 11.2l-3.9 2.2.9-4.3-3.3-3 4.4-.5z" fill="currentColor" /></svg>
    </span>
  )
}

function IconPin() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="jx-pin-glyph">
      <path d="M12.5 2.8 17.2 7.5l-2.6.9-3.2 3.2.3 3.4-1.4 1.4-2.6-2.6L4 17.5l-.5-.5 3.6-3.7-2.6-2.6 1.4-1.4 3.4.3 3.2-3.2Z" />
    </svg>
  )
}
