// LibraryScreens.tsx — the phone app's three library tabs: Artists, Albums and
// Tracks. Above each, folded away until you pull down from the top or tap the
// tab you're already on (no button for it: the screen stays clean, James
// 2026-10-10 and 2026-10-17): the search box,
// Shuffle, and the list
// options — A–Z / Random / Genre, the jukebox shelf, and the tab's filter
// (Full albums, Min. 3). They are the website's own settings (`libraryOrder`,
// `libraryColumns`, `fullAlbumsOnly`, `artistsMin3`, `genresMin3`), so the two
// agree, and the website's own components draw the shelf and the genre list —
// on Albums the shelf is square covers in their sleeves, records only peeking
// out (James, 2026-10-10). The plain A–Z / Random list is the phone's own.

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import AlbumGrid from '../components/AlbumGrid'
import ArtistList from '../components/ArtistList'
import Cover from '../components/Cover'
import Record45 from '../components/Record45'
import GenreIndex from '../components/GenreIndex'
import TrackList from '../components/TrackList'
import { compareName } from '../lib/collate'
import { shownName } from '../lib/format'
import { useT } from '../i18n'
import { GENRE_MIN, libraryInGenre, shownGenre } from '../lib/genres'
import { ARTIST_MIN, albumsOfBigArtists, autoArtistColumns, columnsLabel, isFullAlbum, orderFrom, seededOrder, type LibraryOrder } from '../lib/libraryView'
import { navigate } from '../lib/route'
import { matchAlbums, matchArtistNames, matchTracks } from '../lib/search'
import type { Album, Track } from '../lib/types'
import { useLibraryStore } from '../stores/libraryStore'
import { currentTrack, usePlayerStore } from '../stores/playerStore'
import { ARTIST_COLUMN_CYCLE, DEFAULTS, PHONE_ALBUM_COLUMN_CYCLE, SONG_LAYOUT_CYCLE, useSettingsStore, type LibraryColumns, type ListTab } from '../stores/settingsStore'
import { RecordBins, RecordShelves } from './SongRecords'
import { readSession } from '../lib/session'
import { ORDER_KINDS, type OrderKind } from '../lib/order'
import { IconBack, IconClose, IconMore, IconPreview, IconSearch, IconShuffle, IconStop } from './icons'
import { PREVIEW_RUN_SEC, PREVIEW_START_SEC } from '../lib/audio'
import TrackOptions from '../components/TrackOptions'
import { useWorldFacts } from '../components/WorldFacts'
import ResumeCard from '../components/ResumeCard'
import { haptic } from '../lib/haptics'
import { listSelect, useCollectionHold } from './CollectionHold'
import { ChipToggle, DEFAULT_VIEW_DOUBLE_TAP_MS, openThenFocus, SelectCheckbox, swallowReleaseClick, revealInRowSoon, useScrollHint, useSearchRequests, useSelection, type ListSelection } from '@unisim/sdk'
import RemoveBar from '../components/RemoveBar'
import { removeManyFromJukebox, removeSongsFromJukebox } from '../lib/selectSeveral'
import { PullDrawer } from './PullDrawer'
import { focusLine, usePageSnap } from './pageSnap'
import { markTipSeen, useHintTurn } from '../lib/tips'
import { makeDefault, useListDefaults } from './listDefaults'
import LyricsMark from '../components/LyricsMark'
import { useAlbumsWithLyrics, useLyricsCheck } from '../lib/lyricMarks'

/** Rows drawn before "Show more": a phone lays out a few hundred rows instantly, not ten thousand. */
const PAGE = 300

export interface ListProps {
  query: string
  setQuery(query: string): void
  /** This tab's order — held by NativeApp so Random keeps its shuffle across tab switches. */
  order: LibraryOrder
  setOrder(order: LibraryOrder): void
  /** A genre opened from the genre list (`#/albums/genre/Blues`). */
  genre?: string
  /** While searching, how many each library tab has (the tab bar's counts, held by NativeApp). */
  counts?: Record<ListTab, number> | null
}

const FOUND_TABS: { tab: ListTab; label: 'native.tab_artists' | 'native.tab_albums' | 'native.tab_tracks' }[] = [
  { tab: 'artists', label: 'native.tab_artists' },
  { tab: 'albums', label: 'native.tab_albums' },
  { tab: 'tracks', label: 'native.tab_tracks' },
]

/**
 * While searching: Artists 3 · Albums 5 · Tracks 12, right under the box. The
 * same counts are on the tab bar, but the keyboard covers that (James,
 * 2026-10-11: "it's covered by the keyboard. What can we do?"). A tap goes to
 * that tab with the same search.
 */
function FoundIn({ tab, counts, genre }: { tab: ListTab; counts: Record<ListTab, number>; genre?: string }) {
  const t = useT()
  return (
    <div className="jx-found" role="group" aria-label={t('native.found_in')}>
      {FOUND_TABS.map(({ tab: target, label }) => (
        <button
          key={target}
          type="button"
          className={`jx-found-tab${target === tab ? ' on' : ''}${counts[target] === 0 ? ' none' : ''}`}
          aria-current={target === tab ? 'page' : undefined}
          aria-label={`${t(label)}, ${t.plural('native.tab_count_found', counts[target])}`}
          onClick={() => { if (target !== tab) navigate(genre ? { view: target, genre } : { view: target }) }}
        >
          <span>{t(label)}</span>
          <b>{t.num(counts[target])}</b>
        </button>
      ))}
    </div>
  )
}

export function SearchBox({
  query,
  setQuery,
  label,
  input,
  onClose,
}: {
  query: string
  setQuery(query: string): void
  label: string
  input?: React.Ref<HTMLInputElement>
  /** The ✕: clear the search and fold the drawer away. */
  onClose?: () => void
}) {
  const t = useT()
  return (
    <label className="jx-search">
      <IconSearch />
      <input
        ref={input}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose?.()
        }}
        placeholder={label}
        aria-label={label}
        enterKeyHint="search"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
      />
      {onClose && (
        <button
          type="button"
          className="jx-search-close"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClose}
          aria-label={t('native.clear_and_close')}
        >
          <IconClose />
        </button>
      )}
    </label>
  )
}

// ⚠️ ARTISTS PER ROW FOLLOW THE LIBRARY'S SIZE UNTIL YOU CHOOSE (James,
// 2026-12-17; `autoArtistColumns`). Only while the layout is the app's own
// default: a tap on the layout chip this run, or a different default made by
// holding it, and what you chose is what you get. The chip and the note under
// the title treat the automatic one as the default, so nothing reads as changed.
let artistLayoutTouched = false

/** The per-row layout a tab shows, and whether it is the automatic one. */
function useShownColumns(tab: ListTab): { columns: LibraryColumns; auto: boolean; byDefault: LibraryColumns } {
  const stored = useSettingsStore((s) => s.libraryColumns[tab])
  const defaults = useListDefaults()
  const albums = useLibraryStore((s) => s.albums)
  const artists = useMemo(() => new Set(albums.map((a) => a.artist)).size, [albums])
  const auto =
    tab === 'artists' && !artistLayoutTouched &&
    stored === defaults.libraryColumns.artists && stored === DEFAULTS.libraryColumns.artists
  // What the tab opens with: the saved default, or, for Artists left at the
  // app's own default, the layout picked for the library's size.
  const autoDefault = tab === 'artists' && defaults.libraryColumns.artists === DEFAULTS.libraryColumns.artists
  const byDefault = autoDefault ? autoArtistColumns(artists) : defaults.libraryColumns[tab]
  return { columns: auto ? autoArtistColumns(artists) : stored, auto, byDefault }
}

/**
 * What the screen is showing: the phone's own list, the website's shelf, or
 * the website's genre list. Inside a genre, "Genre" has done its job and the
 * genre's records are A–Z (the website's rule).
 */
function useLayout(tab: ListTab, order: LibraryOrder, genre?: string) {
  const { columns } = useShownColumns(tab)
  const effective: LibraryOrder = genre && order.kind === 'genre' ? { kind: 'az' } : order
  return {
    effective,
    columns,
    shelf: columns === 'jukebox',
    genreList: order.kind === 'genre' && !genre,
  }
}

/** The library (or the genre's part of it) the tab is looking at. */
function useSeen(genre?: string) {
  const albums = useLibraryStore((s) => s.albums)
  const tracks = useLibraryStore((s) => s.tracks)
  return useMemo(() => (genre ? libraryInGenre(albums, tracks, genre) : { albums, tracks }), [albums, tracks, genre])
}

function Screen({
  title,
  searchLabel,
  count,
  onShuffle,
  query,
  setQuery,
  genre,
  tab,
  order,
  setOrder,
  filter,
  filterNote,
  counts,
  children,
}: {
  title: string
  /** The search box's placeholder: "Search albums", "Search Blues albums". */
  searchLabel: string
  count: string
  onShuffle?: () => void
  tab: ListTab
  /** The tab's own filter option (Full albums, Min. 3), if it has one: handed `setAsDefault`, so a double tap can make it a default too. */
  filter?: (setAsDefault: (label: string, patch: Parameters<typeof makeDefault>[0]) => void) => ReactNode
  /** What that filter is set to, when it isn't the default — said under the title while the drawer is shut. */
  filterNote?: string | null
  children: ReactNode
} & ListProps) {
  const t = useT()
  // The drawer (PullDrawer): opened by pulling down from the top, and kept
  // open while there is a search.
  const [pulled, setPulled] = useState(false)
  const shown = pulled || query.trim() !== ''
  const input = useRef<HTMLInputElement>(null)
  // Tapping the tab you're already on opens it too, keyboard up (James,
  // 2026-10-17: "when tapping the nav bar when on it open the search box").
  // The tab's tap sends the SDK's `requestSearch` and the focus happens inside
  // that tap, because iOS only raises the keyboard for a focus made inside a
  // touch. `openThenFocus` renders the drawer open first: shut, it is inert,
  // and a focus() into it went nowhere (2026-10-19).
  useSearchRequests({
    onOpen: () => {
      openThenFocus(() => setPulled(true), input)
      // With a search in it, everything typed is selected, so the next search
      // types straight over it (James, 2026-11-11). `setSelectionRange`, not
      // `select()`, which iOS ignores on a field it has just focused.
      const field = input.current
      if (field && field.value) field.setSelectionRange(0, field.value.length)
      markTipSeen('pullDown')
    },
    // The second tap of a double tap, which makes the tab the default instead.
    onShut: () => {
      if (query.trim()) return
      input.current?.blur()
      setPulled(false)
    },
  })
  // Tap a choice for now; double-tap it to make it what the app opens with
  // (`listDefaults.ts`), which carries a dot.
  const defaults = useListDefaults()
  // The options row scrolls sideways when it runs past the edge, and fades
  // that edge while there is more (BRANDING.md, "A row that scrolls shows it scrolls").
  const chipsHint = useScrollHint<HTMLDivElement>()
  const chipsRow = useRef<HTMLDivElement | null>(null)
  // Which option has its choices out: one at a time (`OptionChip`), put away
  // when the drawer shuts. Opened near the row's end, the row slides so the
  // whole set is in sight, as BlackBook's Order by does.
  const [openOption, setOpenOption] = useState<string | null>(null)
  const optionsOpen = useMemo(() => ({
    open: openOption,
    setOpen: (id: string | null) => {
      setOpenOption(id)
      if (id) revealInRowSoon(() => chipsRow.current?.querySelector('.jx-optgroup'))
    },
  }), [openOption])
  const [madeDefault, setMadeDefault] = useState<{ label: string; n: number } | null>(null)
  useEffect(() => {
    if (!madeDefault) return
    const timer = window.setTimeout(() => setMadeDefault(null), 2400)
    return () => window.clearTimeout(timer)
  }, [madeDefault])
  const [defaultLearnt, setDefaultLearnt] = useState(readDefaultLearnt)
  const setAsDefault = (label: string, patch: Parameters<typeof makeDefault>[0]) => {
    makeDefault(patch)
    learnDefault()
    setDefaultLearnt(true)
    setMadeDefault({ label, n: Date.now() })
  }
  const setSetting = useSettingsStore((s) => s.set)
  const columns = useSettingsStore((s) => s.libraryColumns)
  const genresMin3 = useSettingsStore((s) => s.genresMin3)
  const orderLabel = (o: LibraryOrder) => t(o.kind === 'az' ? 'native.chip_az' : o.kind === 'random' ? 'native.chip_random' : 'native.chip_genre')
  // The layout pill. Artists and Albums step through the website's cycle —
  // 2, 3, 4 per row, the jukebox shelf, then 1, which on a phone is a list —
  // and Tracks is the list or the shelf (James, 2026-10-10: "Artist should
  // show the 3 per row view by default (I can't find the option?)").
  const layoutShown = useShownColumns(tab)
  const cols = layoutShown.columns
  /** Changed from what the app opens with: the automatic Artists layout counts as unchanged. */
  const layoutChanged = !layoutShown.auto && cols !== defaults.libraryColumns[tab]
  // Where the layout chip's dots stand: Songs is the list, Records, Record
  // bin or the shelf (any other stored number is the list).
  const layoutCycle: LibraryColumns[] = tab === 'tracks' ? SONG_LAYOUT_CYCLE : tab === 'artists' ? ARTIST_COLUMN_CYCLE : PHONE_ALBUM_COLUMN_CYCLE
  const songLayout = (c: LibraryColumns): LibraryColumns => (SONG_LAYOUT_CYCLE.includes(c) ? c : 2)
  const layoutAt = Math.max(0, layoutCycle.indexOf(tab === 'tracks' ? songLayout(cols) : cols))
  const layoutLabel = (c: LibraryColumns) =>
    c === 'jukebox' ? t('native.layout_jukebox')
      : c === 'records' ? t('native.layout_records')
      : c === 'bin' ? t('native.layout_bin')
      : tab === 'tracks' || c === 1 ? t('native.layout_list') : columnsLabel(c)
  // With the drawer shut, what's changed from the usual is said under the
  // title, so a filtered or shuffled list never looks like a broken one.
  const notes = [
    order.kind !== defaults.libraryOrder[tab] ? orderLabel(order) : null,
    layoutChanged ? layoutLabel(cols) : null,
    filterNote ?? null,
  ].filter(Boolean)
  const openDrawer = useCallback(() => {
    setPulled(true)
    markTipSeen('pullDown')
  }, [])
  const closeDrawer = useCallback(() => {
    setPulled(false)
    setOpenOption(null)
  }, [])
  // A second pull while it's open: straight into the search box, keyboard up.
  const typeIntoSearch = useCallback(() => input.current?.focus({ preventScroll: true }), [])

  return (
    <div className="jx-page">
      {genre && (
        <button type="button" className="jx-back wide jx-genre-back" onClick={() => navigate({ view: tab })}>
          <IconBack />
          <span>{t('native.genres_back')}</span>
        </button>
      )}
      <div className="jx-heading">
        <div>
          <h1 className="jx-h1">{genre ? shownGenre(genre) : title}</h1>
          <p className="jx-sub">{[count, ...(shown ? [] : notes)].join(' · ')}</p>
        </div>
        {/* Shuffle always to hand, as an icon by the title (James, 2026-11-02:
            "Have a shuffle button visible (just icon) without having to open
            the reveal box"). It was the first chip in the drawer; one place
            for it, not two. */}
        {onShuffle && (
          <button type="button" className="jx-round jx-shuffle jx-slant" onClick={onShuffle} aria-label={t('common.shuffle')} title={t('common.shuffle')}>
            <IconShuffle />
          </button>
        )}
      </div>
      <PullHint drawerShown={shown} onOpen={openDrawer} />
      <PullDrawer shown={shown} onOpen={openDrawer} onScrolledAway={query.trim() ? undefined : closeDrawer} onPullAgain={typeIntoSearch}>
        <SearchBox
          input={input}
          query={query}
          setQuery={setQuery}
          label={searchLabel}
          onClose={() => {
            setQuery('')
            setPulled(false)
            input.current?.blur()
          }}
        />
        {counts && query.trim() !== '' && <FoundIn tab={tab} counts={counts} genre={genre} />}
        <OptionsOpen.Provider value={optionsOpen}>
        <div ref={(el) => { chipsHint.ref(el); chipsRow.current = el }} className={`jx-chips jx-options ${chipsHint.className}`} style={chipsHint.style} data-swipe-x="row" role="group" aria-label={t('native.options_group')}>
          <OptionChip<OrderKind>
            name={t('native.opt_order')}
            value={order.kind}
            choices={ORDER_KINDS.map((k) => ({ key: k, label: orderLabel(orderFrom(k)) }))}
            byDefault={defaults.libraryOrder[tab]}
            onDefault={(k) => setAsDefault(orderLabel(orderFrom(k)), { libraryOrder: { ...defaults.libraryOrder, [tab]: k } })}
            onPick={(k) => {
              // A Random picked again is a fresh shuffle, as stepping to it always was.
              const picked = orderFrom(k)
              setOrder(picked)
              setSetting('libraryOrder', { ...useSettingsStore.getState().libraryOrder, [tab]: picked.kind })
            }}
          />
          {order.kind === 'genre' && !genre && (
            <OptionChip<'min' | 'all'>
              name={t('native.opt_genres')}
              value={genresMin3 ? 'min' : 'all'}
              choices={[
                { key: 'min', label: t('native.chip_min', { n: t.num(GENRE_MIN) }) },
                { key: 'all', label: t('native.chip_all_genres') },
              ]}
              byDefault={defaults.genresMin3 ? 'min' : 'all'}
              onDefault={(k) => setAsDefault(k === 'min' ? t('native.chip_min', { n: t.num(GENRE_MIN) }) : t('native.chip_all_genres'), { genresMin3: k === 'min' })}
              onPick={(k) => setSetting('genresMin3', k === 'min')}
            />
          )}
          {filter?.(setAsDefault)}
          <OptionChip<string>
            name={t('native.opt_view')}
            value={String(layoutCycle[layoutAt])}
            choices={layoutCycle.map((c) => ({ key: String(c), label: layoutLabel(c) }))}
            byDefault={String(tab === 'tracks' ? songLayout(layoutShown.byDefault) : layoutShown.byDefault)}
            onDefault={(k) => {
              const picked = layoutCycle.find((c) => String(c) === k) ?? cols
              setAsDefault(layoutLabel(picked), { libraryColumns: { ...defaults.libraryColumns, [tab]: picked } })
            }}
            onPick={(k) => {
              if (tab === 'artists') artistLayoutTouched = true
              const picked = layoutCycle.find((c) => String(c) === k) ?? cols
              setSetting('libraryColumns', { ...columns, [tab]: picked })
            }}
          />
        </div>
        </OptionsOpen.Provider>
        {madeDefault ? (
          <p key={madeDefault.n} className="jx-made-default" role="status">{t('native.default_set', { value: madeDefault.label })}</p>
        ) : !defaultLearnt ? (
          // The hint, with an X that puts it away for good (James, 2026-12-17:
          // "Have an X next to the hint ... so you cannot see it again").
          <p className="jx-hold-hint">
            <span>{t('native.hold_hint')}</span>
            <button
              type="button"
              className="jx-hint-x"
              aria-label={t('app.dismiss')}
              onClick={() => {
                learnDefault()
                setDefaultLearnt(true)
              }}
            >
              <IconClose />
            </button>
          </p>
        ) : null}
      </PullDrawer>
      {children}
    </div>
  )
}

function FilterChip({ name, on, isDefault, label, offLabel, onToggle, onDefault }: {
  name: string; on: boolean; isDefault: boolean; label: string; offLabel: string; onToggle(): void
  onDefault(on: boolean): void
}) {
  return (
    <OptionChip<'on' | 'off'>
      name={name}
      value={on ? 'on' : 'off'}
      choices={[{ key: 'on', label }, { key: 'off', label: offLabel }]}
      byDefault={isDefault === on ? 'on' : 'off'}
      onDefault={(k) => onDefault(k === 'on')}
      onPick={(k) => { if ((k === 'on') !== on) onToggle() }}
    />
  )
}

/** Which of the options row's chips has its choices out (`Screen`). */
const OptionsOpen = createContext<{ open: string | null; setOpen(id: string | null): void }>({ open: null, setOpen: () => {} })

/**
 * One of the list options, as BlackBook's Order by: a chip with the option's
 * name ("Order by", "Show", "View"). A tap opens its choices beside it, joined
 * to it as one set, the one in force lit (no tick: native.css). A tap on a
 * choice applies it and leaves the set open, so the others can be tried in
 * turn; a double tap on one makes it what the app opens with, and the set
 * stays open; only a tap on the name closes it (James, 2026-12-17: "remove
 * the tap and hold closing the group of chips. And to select the default,
 * double tap the sibling chip instead of tap and hold"). No position dots:
 * the choices say it.
 */
function OptionChip<K extends string>({ name, value, choices, byDefault, onDefault, onPick }: {
  name: string
  value: K
  choices: { key: K; label: string }[]
  /** The choice the app opens with: it carries a dot, as BlackBook's default
   *  order does (James, 2026-12-17: "use a dot to signify the defaults
   *  instead of filling in"). The name is no longer lit for a change. */
  byDefault: K
  /** Make this choice the default (it has already been applied). */
  onDefault(key: K): void
  onPick(key: K): void
}) {
  const id = useId()
  const { open, setOpen } = useContext(OptionsOpen)
  const isOpen = open === id
  const current = choices.find((c) => c.key === value)
  // The last tap on a choice: the same one again within the SDK's double-tap
  // window makes it the default, as the tab bar's and BlackBook's orders do.
  const lastTap = useRef<{ key: K; at: number } | null>(null)
  // The SDK's Orbit toggle, as BlackBook's Order by (James, 2026-12-17: "they
  // should have the Unisim light as well"): the name is lit while its choices
  // are out, and the chosen choice is lit the same way, never filled.
  const parent = (
    <ChipToggle
      selected={isOpen}
      className="jx-optname"
      aria-expanded={isOpen}
      // Closed, a screen reader hears the choice in force too ("Order by, A–Z").
      aria-label={isOpen || !current ? name : `${name}, ${current.label}`}
      onClick={() => setOpen(isOpen ? null : id)}
    >
      {name}
    </ChipToggle>
  )
  if (!isOpen) return parent
  // Parent and choices are one set: joined, with the lit outline running round
  // the whole of it (native.css ▸ .jx-optgroup, after BlackBook's chip strip).
  return (
    <span className="jx-optgroup" role="group" aria-label={name}>
      {parent}
      {choices.map((c) => (
        <ChipToggle
          key={c.key}
          selected={c.key === value}
          className="jx-optchoice"
          onClick={() => {
            const now = performance.now()
            const prev = lastTap.current
            if (prev && prev.key === c.key && now - prev.at < DEFAULT_VIEW_DOUBLE_TAP_MS) {
              lastTap.current = null
              onDefault(c.key)
              return
            }
            lastTap.current = { key: c.key, at: now }
            if (c.key !== value) onPick(c.key)
          }}
        >
          {c.label}
          {c.key === byDefault && <span className="jx-default-dot" aria-hidden="true" />}
        </ChipToggle>
      ))}
    </span>
  )
}

/** Whether a default has been set once — then the hint under the chips goes. A
 *  new key for the double tap, so those who learnt the old hold see it once. */
const DEFAULT_LEARNT_KEY = 'jukebox:double-tap-default-learnt'
/**
 * The first-run hint that the search box and the list options are
 * folded away above the list (James, 2026-10-13: "New users - have a hint to
 * swipe down to reveal the search etc"). Pulling is the only way in
 * (`PullDrawer`), so nothing else on screen says they exist. Goes for good the
 * first time the drawer opens, by the pull or by tapping this; waits its turn
 * behind any other hint (`useHintTurn`).
 */
/** The bobbing "Pull down for…" pill, once, until the drawer has been opened. Also the Podcasts page's (its own tip and words). */
export function PullHint({ drawerShown, onOpen, tip = 'pullDown', text }: { drawerShown: boolean; onOpen(): void; tip?: 'pullDown' | 'podcastPull'; text?: string }) {
  const t = useT()
  const turn = useHintTurn(tip, !drawerShown)
  if (!turn) return null
  return (
    <div className="flex justify-center pb-2">
      <button
        type="button"
        onClick={onOpen}
        className="flex items-center gap-1.5 rounded-full bg-orange-600 px-4 py-1.5 text-[13px] font-semibold whitespace-nowrap text-white shadow-md motion-safe:animate-[jb-tip-bob_1.6s_ease-in-out_infinite]"
      >
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M5 8l5 5 5-5" />
        </svg>
        {text ?? t('app.tip_pull_down')}
      </button>
    </div>
  )
}

function readDefaultLearnt(): boolean {
  try { return localStorage.getItem(DEFAULT_LEARNT_KEY) === '1' } catch { return false }
}
function learnDefault(): void {
  try { localStorage.setItem(DEFAULT_LEARNT_KEY, '1') } catch { /* the hint just stays */ }
}

/** A row or tile of a list that selects several: shaded once ticked. Nothing until something is. */
function picked(sel: ListSelection, id: string): { className?: string } {
  return sel.count > 0 ? { className: `jx-pick${sel.has(id) ? ' on' : ''}` } : {}
}

/** Its tick box on the cover's corner, shown once the list is selecting. */
function tick(sel: ListSelection, id: string, name: string, t: ReturnType<typeof useT>) {
  return sel.count > 0 ? <SelectCheckbox className="jx-tick" checked={sel.has(id)} onChange={() => sel.toggle(id)} label={t('library.select_item', { name })} /> : null
}

function Nothing({ query }: { query: string }) {
  const t = useT()
  return query.trim() ? <p className="jx-empty">{t('native.nothing_matches', { query: query.trim() })}</p> : null
}

export function AlbumsScreen(props: ListProps) {
  const withLyrics = useAlbumsWithLyrics()
  const t = useT()
  const { query, order, genre } = props
  const seen = useSeen(genre)
  const fullOnly = useSettingsStore((s) => s.fullAlbumsOnly)
  const defaults = useListDefaults()
  const setSetting = useSettingsStore((s) => s.set)
  const shuffleAlbums = usePlayerStore((s) => s.shuffleAlbums)
  const layout = useLayout('albums', order, genre)
  // The page springs to each shelf, as it does to each crate of the Record bin.
  usePageSnap(layout.shelf && !layout.genreList)
  const shown = useMemo(() => {
    const pool = fullOnly ? seen.albums.filter(isFullAlbum) : seen.albums
    const ordered = layout.effective.kind === 'random' ? seededOrder(pool, (a) => a.id, layout.effective.seed) : [...pool].sort((a, b) => compareName(a.title, b.title))
    return matchAlbums(ordered, query)
  }, [seen.albums, fullOnly, layout.effective, query])
  const [limit, setLimit] = useState(PAGE)
  // Select several, then remove them from Jukebox: the list and grid layouts,
  // the albums on screen (`listSelect`).
  const listed = !layout.genreList && !layout.shelf && !genre
  const sel = useSelection(listed ? shown.slice(0, limit).map((album) => album.id) : [])
  // Hold an album for what it offers (`CollectionHold`) — or, once selecting, to tick it.
  const held = useCollectionHold(listSelect(sel, (what) => (what.kind === 'album' ? what.album.id : null)))

  return (
    <Screen
      {...props}
      tab="albums"
      title={t('native.heading_albums')}
      searchLabel={genre ? t('native.search_genre_albums', { genre : shownGenre(genre) }) : t('native.search_albums')}
      count={t.plural('common.albums', shown.length)}
      onShuffle={shown.length ? () => shuffleAlbums(shown) : undefined}
      filterNote={fullOnly !== defaults.fullAlbumsOnly ? (fullOnly ? t('native.chip_full_albums') : t('native.chip_all_albums')) : null}
      filter={(setAsDefault) => (
        <FilterChip
          name={t('native.opt_show')}
          on={fullOnly}
          isDefault={fullOnly === defaults.fullAlbumsOnly}
          label={t('native.chip_full_albums')}
          offLabel={t('native.chip_all_albums')}
          onToggle={() => setSetting('fullAlbumsOnly', !fullOnly)}
          onDefault={(on) => setAsDefault(on ? t('native.chip_full_albums') : t('native.chip_all_albums'), { fullAlbumsOnly: on })}
        />
      )}
    >
      {layout.genreList ? (
        <GenreIndex tab="albums" query={query} />
      ) : layout.shelf || genre ? (
        <>
          {held.sheet}
          <div className="jx-web"><AlbumGrid query={query} order={layout.effective} genre={genre} restAt={focusLine} hold={(album) => held.open({ kind: 'album', album })} /></div>
        </>
      ) : (
        <>
          {/* "Pick up where you left off" — the website puts it in its lists
              too; it draws nothing when there is nothing to resume. */}
          {held.sheet}
          {!query.trim() && <ResumeCard kind="album" />}
          <Nothing query={shown.length === 0 ? query : ''} />
          {sel.count > 0 && (
            <div className="jx-select-bar">
              <RemoveBar sel={sel} what="albums" onRemove={(ids) => removeManyFromJukebox('albums', ids)} />
            </div>
          )}
          {layout.columns === 1 ? (
            <ul className="jx-list">
              {shown.slice(0, limit).map((album) => (
                <li key={album.id} {...picked(sel, album.id)}>
                  {tick(sel, album.id, shownName(album.title), t)}
                  <button type="button" className="jx-row" {...held.bind({ kind: 'album', album })} onClick={() => { if (!held.consumed() && !held.ticked({ kind: 'album', album })) navigate({ view: 'album', albumId: album.id }) }}>
                    <Cover album={album} className="jx-thumb" />
                    <span>
                      <b className="jx-named"><span>{shownName(album.title)}</span>{withLyrics.has(album.id) && <LyricsMark className="jx-lyrics-mark" kind={withLyrics.get(album.id)} />}</b>
                      <small>{[shownName(album.artist), album.year].filter(Boolean).join(' · ')}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            // ⚠️ KEYED BY THE LAYOUT: a new list on every layout change. The
            // tiles are `content-visibility: auto`, and on the iPhone a tile
            // re-laid from one layout to another stayed unpainted — a blank
            // screen with the grid far below it, right until the page was
            // left and opened again (James, 2026-10-11: "gets to 2 per row and
            // then breaks").
            <ul key={layout.columns} className={`jx-grid n${layout.columns}`}>
              {shown.slice(0, limit).map((album) => (
                <li key={album.id} {...picked(sel, album.id)}>
                  {tick(sel, album.id, shownName(album.title), t)}
                  <button
                    type="button"
                    className="jx-tile"
                    // At 5 per row the words under the cover are hidden: the button keeps them for VoiceOver.
                    aria-label={layout.columns === 5 ? `${shownName(album.title)}, ${shownName(album.artist)}` : undefined}
                    {...held.bind({ kind: 'album', album })}
                    onClick={() => { if (!held.consumed() && !held.ticked({ kind: 'album', album })) navigate({ view: 'album', albumId: album.id }) }}>
                    <Cover album={album} className="jx-cover" />
                    <b className="jx-named"><span>{shownName(album.title)}</span>{withLyrics.has(album.id) && <LyricsMark className="jx-lyrics-mark" kind={withLyrics.get(album.id)} />}</b>
                    <small>{shownName(album.artist)}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <More left={shown.length - limit} onMore={() => setLimit((n) => n + PAGE)} />
        </>
      )}
    </Screen>
  )
}

export function ArtistsScreen(props: ListProps) {
  const t = useT()
  const { query, order, genre } = props
  const seen = useSeen(genre)
  const min3 = useSettingsStore((s) => s.artistsMin3)
  const defaults = useListDefaults()
  const setSetting = useSettingsStore((s) => s.set)
  const shuffleArtists = usePlayerStore((s) => s.shuffleArtists)
  const layout = useLayout('artists', order, genre)
  const pool = useMemo(() => (min3 ? albumsOfBigArtists(seen.albums) : seen.albums), [seen.albums, min3])
  /** Each artist's albums, so a row can show a cover and a count. */
  const byArtist = useMemo(() => {
    const map = new Map<string, Album[]>()
    for (const album of pool) {
      const list = map.get(album.artist)
      if (list) list.push(album)
      else map.set(album.artist, [album])
    }
    return map
  }, [pool])
  const names = useMemo(() => {
    const matched = matchArtistNames(pool, query)
    return layout.effective.kind === 'random' ? seededOrder(matched, (n) => n, layout.effective.seed) : matched.sort(compareName)
  }, [pool, query, layout.effective])
  const [limit, setLimit] = useState(PAGE)
  // Select several, then remove them — and every song of theirs — from
  // Jukebox: the list and grid layouts, the artists on screen (`listSelect`).
  const listed = !layout.genreList && !layout.shelf && !genre
  const sel = useSelection(listed ? names.slice(0, limit) : [])
  // Hold an artist for their albums, all their songs, play or shuffle
  // (`CollectionHold`) — or, once selecting, to tick them.
  const held = useCollectionHold(listSelect(sel, (what) => (what.kind === 'artist' ? what.name : null)))

  return (
    <Screen
      {...props}
      tab="artists"
      title={t('native.heading_artists')}
      searchLabel={genre ? t('native.search_genre_artists', { genre : shownGenre(genre) }) : t('native.search_artists')}
      count={t.plural('common.artists', names.length)}
      onShuffle={names.length ? () => shuffleArtists(names.flatMap((n) => byArtist.get(n) ?? [])) : undefined}
      filterNote={min3 !== defaults.artistsMin3 ? (min3 ? t('native.chip_min', { n: t.num(ARTIST_MIN) }) : t('native.chip_all_artists')) : null}
      filter={(setAsDefault) => (
        <FilterChip
          name={t('native.opt_show')}
          on={min3}
          isDefault={min3 === defaults.artistsMin3}
          label={t('native.chip_min', { n: t.num(ARTIST_MIN) })}
          offLabel={t('native.chip_all_artists')}
          onToggle={() => setSetting('artistsMin3', !min3)}
          onDefault={(on) => setAsDefault(on ? t('native.chip_min', { n: t.num(ARTIST_MIN) }) : t('native.chip_all_artists'), { artistsMin3: on })}
        />
      )}
    >
      {layout.genreList ? (
        <GenreIndex tab="artists" query={query} />
      ) : layout.shelf || genre ? (
        <>
          {held.sheet}
          <div className="jx-web"><ArtistList query={query} order={layout.effective} genre={genre} hold={(name) => held.open({ kind: 'artist', name })} /></div>
        </>
      ) : (
        <>
          {held.sheet}
          {!query.trim() && <ResumeCard kind="artist" />}
          <Nothing query={names.length === 0 ? query : ''} />
          {sel.count > 0 && (
            <div className="jx-select-bar">
              <RemoveBar sel={sel} what="artists" onRemove={(ids) => removeManyFromJukebox('artists', ids)} />
            </div>
          )}
          {/* Keyed by the layout, as the albums grid is (see there). */}
          <ul key={layout.columns} className={layout.columns === 1 ? 'jx-list' : `jx-grid n${layout.columns} artists`}>
            {names.slice(0, limit).map((name) => {
              const theirs = byArtist.get(name) ?? []
              const face = theirs.find((a) => a.cover) ?? theirs[0]
              return (
                <li key={name} {...picked(sel, name)}>
                  {tick(sel, name, shownName(name), t)}
                  {layout.columns === 1 ? (
                    <button type="button" className="jx-row" {...held.bind({ kind: 'artist', name })} onClick={() => { if (!held.consumed() && !held.ticked({ kind: 'artist', name })) navigate({ view: 'artist', artist: name }) }}>
                      <Cover album={face} className="jx-thumb round" />
                      <span>
                        <b>{shownName(name)}</b>
                        <small>{t.plural('common.albums', theirs.length)}</small>
                      </span>
                    </button>
                  ) : (
                    <button type="button" className="jx-tile" aria-label={layout.columns === 5 ? shownName(name) : undefined} {...held.bind({ kind: 'artist', name })} onClick={() => { if (!held.consumed() && !held.ticked({ kind: 'artist', name })) navigate({ view: 'artist', artist: name }) }}>
                      <Cover album={face} className="jx-cover round" />
                      <b>{shownName(name)}</b>
                      <small>{t.plural('common.albums', theirs.length)}</small>
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
          <More left={names.length - limit} onMore={() => setLimit((n) => n + PAGE)} />
        </>
      )}
    </Screen>
  )
}

export function SongsScreen(props: ListProps) {
  const t = useT()
  const { query, order, genre } = props
  const seen = useSeen(genre)
  const albums = useLibraryStore((s) => s.albums)
  const playTracks = usePlayerStore((s) => s.playTracks)
  const shuffleSongs = usePlayerStore((s) => s.shuffleSongs)
  const layout = useLayout('tracks', order, genre)
  const shown = useMemo(() => {
    const ordered =
      layout.effective.kind === 'random'
        ? seededOrder(seen.tracks, (t) => t.id, layout.effective.seed)
        : [...seen.tracks].sort((a, b) => compareName(a.title, b.title))
    return matchTracks(ordered, query)
  }, [seen.tracks, layout.effective, query])
  const [more, setLimit] = useState(PAGE)
  // ⚠️ THE RECORD BIN OPENS ON THE SONG PLAYING (or last played), so that song
  // has to be among the ones drawn. Only the first PAGE are drawn until "Show
  // more", and in a real library the playing song is usually further down the
  // alphabet than that, so the bin had nothing to open on (James, 2026-12-20:
  // "Opening up songs it should show the now playing track first but
  // didn't"). Enough pages are drawn to reach it, and half a page past it, so
  // its crate can sit at the top of the screen with more below (James,
  // 2026-12-20: "it jumps to the bottom of the list instead of being at the
  // top").
  const live = usePlayerStore((s) => currentTrack(s)?.id ?? null)
  const binLead = layout.columns === 'bin' && !query.trim() ? (live ?? readSession()?.trackId ?? null) : null
  const leadAt = useMemo(() => (binLead ? shown.findIndex((x) => x.id === binLead) : -1), [binLead, shown])
  const limit = leadAt >= 0 ? Math.max(more, Math.ceil((leadAt + 1 + PAGE / 2) / PAGE) * PAGE) : more

  return (
    <Screen
      {...props}
      tab="tracks"
      title={t('native.heading_tracks')}
      searchLabel={genre ? t('native.search_genre_tracks', { genre : shownGenre(genre) }) : t('native.search_tracks')}
      count={t.plural('common.tracks', shown.length)}
      onShuffle={shown.length ? () => shuffleSongs(shown) : undefined}
    >
      {layout.genreList ? (
        <GenreIndex tab="tracks" query={query} />
      ) : layout.shelf || genre ? (
        <div className="jx-web"><TrackList query={query} order={layout.effective} genre={genre} /></div>
      ) : (
        <>
          {!query.trim() && <ResumeCard kind="song" />}
          <Nothing query={shown.length === 0 ? query : ''} />
          {layout.columns === 'records' ? (
            <RecordShelves tracks={shown.slice(0, limit)} albums={albums} onPlay={(i) => playTracks(shown, i)} byLetter={layout.effective.kind !== 'random'} />
          ) : layout.columns === 'bin' ? (
            <RecordBins
              tracks={shown.slice(0, limit)}
              albums={albums}
              onPlay={(i) => playTracks(shown, i)}
              byLetter={layout.effective.kind !== 'random'}
              themeFrom={query.trim() ? undefined : shown}
              onPlayList={playTracks}
            />
          ) : (
            <SongList tracks={shown.slice(0, limit)} albums={albums} onPlay={(i) => playTracks(shown, i)} showAlbum selectable discs />
          )}
          <More left={shown.length - limit} onMore={() => setLimit(limit + PAGE)} />
        </>
      )}
    </Screen>
  )
}

/**
 * Rows of songs. `onPlay` gets the row's index, and the caller decides what
 * the queue is — the whole search on Tracks, the album on an album.
 *
 * Headphones at the end of a row preview it (`Preview`). ⋯, or holding the
 * row, opens the website's own options
 * sheet (`TrackOptions`): play now, play next, add to the queue, add to a
 * shelf, go to the album.
 */
export function SongList({
  tracks,
  albums,
  onPlay,
  showAlbum = false,
  numbered = false,
  subtitle,
  selectable = false,
  discs = false,
}: {
  tracks: Track[]
  albums: Album[]
  onPlay(index: number): void
  showAlbum?: boolean
  numbered?: boolean
  /** The row's second line, when it isn't the artist (and album). */
  subtitle?: (track: Track) => string
  /** A hold selects the song, to remove several from Jukebox at once — see below. A page left empty says so (`native.album_gone`). */
  selectable?: boolean
  /**
   * Each song's record peeking out from behind its sleeve, as on the pill
   * (James, 2026-12-17: "On the songs tab in list view show the discs next to
   * the track"); the playing one's slides further out and turns.
   */
  discs?: boolean
}) {
  const t = useT()
  const playingId = usePlayerStore((s) => currentTrack(s)?.id)
  const isPlaying = usePlayerStore((s) => s.playing)
  const hasLyrics = useLyricsCheck()
  const world = useWorldFacts()
  const albumOf = useMemo(() => new Map(albums.map((a) => [a.id, a])), [albums])
  const [options, setOptions] = useState<number | null>(null)
  // Press and hold selects (BRANDING.md, "A deletable row swipes…"): a hold
  // ticks the song and the list starts selecting — a tap then ticks or unticks
  // instead of playing, and the bar over the list removes the ticked songs
  // from Jukebox (`components/RemoveBar`; the files stay put) or Clear leaves.
  // ⋯ still opens the song's sheet, which has Select too for anybody who
  // can't hold. Not in Up next, or under "Biggest songs", which aren't the
  // list itself.
  const sel = useSelection(selectable ? tracks.map((track) => track.id) : [])
  const selecting = sel.count > 0
  const hold = useRef<{ timer: number; fired: boolean } | null>(null)
  const startHold = (i: number) => {
    cancelHold()
    const h = { timer: 0, fired: false }
    const id = tracks[i]?.id
    h.timer = window.setTimeout(() => {
      h.fired = true
      haptic('tap')
      if (selectable && id) {
        sel.toggle(id)
        // The bar comes in over the list and the rows move under the finger.
        swallowReleaseClick(() => (hold.current = null))
      } else setOptions(i)
    }, HOLD_MS)
    hold.current = h
  }
  const cancelHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer)
  }
  return (
    <>
      {options !== null && tracks[options] && (
        <TrackOptions
          track={tracks[options]}
          onPlay={() => onPlay(options)}
          onClose={() => setOptions(null)}
          onSelect={selectable ? () => sel.setMany([tracks[options].id], true) : undefined}
        />
      )}
      {selecting && (
        <div className="jx-select-bar">
          <RemoveBar sel={sel} what="songs" onRemove={(ids) => removeSongsFromJukebox(tracks, ids)} />
        </div>
      )}
      <ul className="jx-list">
        {tracks.map((track, i) => (
          <li key={track.id} className={`jx-song${selecting ? ` jx-pick${sel.has(track.id) ? ' on' : ''}` : ''}`}>
            {selecting && (
              <SelectCheckbox className="jx-tick" checked={sel.has(track.id)} onChange={() => sel.toggle(track.id)} label={t('library.select_item', { name: track.title })} />
            )}
            <button
              type="button"
              className={`jx-row${track.id === playingId ? ` on${isPlaying ? ' playing' : ''}` : ''}`}
              onClick={() => {
                // A hold that opened the sheet, or ticked the row, is not also a tap.
                if (hold.current?.fired) return void (hold.current = null)
                if (selecting) return sel.toggle(track.id)
                onPlay(i)
              }}
              onPointerDown={(e) => { if (e.pointerType !== 'mouse') startHold(i) }}
              onPointerUp={cancelHold}
              onPointerLeave={cancelHold}
              onPointerCancel={cancelHold}
              onContextMenu={(e) => { e.preventDefault(); setOptions(i) }}
              aria-current={track.id === playingId ? 'true' : undefined}
            >
              {numbered ? (
                <span className="jx-no">{track.trackNo ?? i + 1}</span>
              ) : discs ? (
                <span className="jx-thumb-disc" aria-hidden>
                  <span className="jx-thumb-record"><Record45 album={albumOf.get(track.albumId)} grooves={4} /></span>
                  <Cover album={albumOf.get(track.albumId)} className="jx-thumb" />
                </span>
              ) : (
                <Cover album={albumOf.get(track.albumId)} className="jx-thumb" />
              )}
              <span>
                <b className="jx-named"><span>{track.title}</span>{hasLyrics(track) && <LyricsMark className="jx-lyrics-mark" kind={hasLyrics(track) ?? undefined} />}</b>
                <small>
                  {/* Its plays in the world after it, once Hits has looked it up. */}
                  {[
                    subtitle ? subtitle(track) : [shownName(track.artist ?? track.albumArtist), showAlbum ? shownName(track.album) : null].filter(Boolean).join(' · '),
                    world.ofSong(track),
                  ].filter(Boolean).join(' · ')}
                </small>
              </span>
            </button>
            <Preview track={track} />
            <button type="button" className="jx-more" onClick={() => setOptions(i)} aria-label={t('native.options_for', { title: track.title })}>
              <IconMore />
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

/**
 * Hear a few seconds of a song without touching what's playing — the
 * website's preview (`components/PreviewButton.tsx`, the player store's
 * `preview`): from PREVIEW_START_SEC in, for PREVIEW_RUN_SEC. Tap again to stop.
 */
function Preview({ track }: { track: Track }) {
  const running = usePlayerStore((s) => s.previewTrackId === track.id)
  const preview = usePlayerStore((s) => s.preview)
  const t = useT()
  return (
    <button
      type="button"
      className={`jx-more jx-preview${running ? ' on' : ''}`}
      onClick={() => preview(track)}
      aria-pressed={running}
      aria-label={running ? t('native.stop_preview', { title: track.title }) : t('native.preview', { title: track.title, run: t.num(PREVIEW_RUN_SEC), start: t.num(PREVIEW_START_SEC) })}
    >
      {running ? <IconStop /> : <IconPreview />}
    </button>
  )
}

/** How long a press is held before it opens a song's options, as on the Tracks shelf. */
const HOLD_MS = 450

export function More({ left, onMore, page = PAGE }: { left: number; onMore(): void; page?: number }) {
  const t = useT()
  if (left <= 0) return null
  return (
    <button type="button" className="jx-btn" onClick={onMore}>
      {t.plural('native.show_more', Math.min(left, page))}
    </button>
  )
}
