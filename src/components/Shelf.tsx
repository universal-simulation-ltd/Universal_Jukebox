import TrackOptions from './TrackOptions'
import type { LyricsKind } from '../lib/types'
import { useAlbumArt } from '../lib/madeSleeves'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import Cover from './Cover'
import { fallbackHue } from '../lib/art'
import Record45 from './Record45'
import { navigate } from '../lib/route'
import { useT, type MessageKey } from '../i18n'
import { shownGenre } from '../lib/genres'
import { grooveRings } from '../lib/grooves'
import { usePrefersReducedMotion } from '../lib/usePrefersReducedMotion'
import { newSeed, shelfRows, shelfStarts, SHELF_MAX_ROWS, TRACK_SHELF_MAX_ROWS } from '../lib/libraryView'
import { useLibraryStore } from '../stores/libraryStore'
import { useSettingsStore } from '../stores/settingsStore'
import { markTipSeen } from '../lib/tips'
import { withResumeRow } from './resumeRow'
import type { ResumeKind } from './ResumeCard'
import type { Album, Track } from '../lib/types'
import LyricsMark from './LyricsMark'
import { useAlbumsWithLyrics, useLyricsCheck } from '../lib/lyricMarks'

// The jukebox way to browse (James, 2026-09-11: "For jukebox show the records
// like on a book shelf where you can swipe left of right to cycle through
// them"): the records stand on a shelf, and the one in the middle is the one
// you are looking at. Swipe along; tap the middle one to open (or play) it, or
// a side one to bring it to the middle.
//
// ONE shelf, four kinds of thing on it (James, 2026-09-11: "implement the
// jukebox shelf view for artists and tracks (on tracks show the actual records
// on the shelf, not the album + record)"): albums and artists stand as a sleeve
// with its record behind it; tracks, and the Jukebox tab's shelves, as the 45s
// themselves (`Record45`).
//
// ⚠️ NATIVE SCROLLING WITH SNAP POINTS, not a gesture of our own: the swipe then
// has the phone's own momentum and feel, and keyboard, trackpad and screen
// reader all work for free. The middle is measured on scroll.

/**
 * An album, as it stands on the shelf: the sleeve, and — for the one in the
 * middle only — its record sliding up out of it (James, 2026-10-11: "have the
 * disc come out animation on the currently selected album, the others
 * shouldn't show a track coming out"). The rest keep theirs inside; index.css,
 * `.jb-sleeve-disc`, moves it by the shelf item's `aria-current`.
 */
export function Sleeve({ album }: { album: Album | undefined }) {
  return (
    <>
      <span
        className="jb-sleeve-disc absolute inset-x-[9%] -top-[16%] aspect-square rounded-full bg-slate-900 shadow-md dark:bg-[#12192b]"
        style={{ background: 'repeating-radial-gradient(circle at 50% 50%, #0f172a 0 3px, #1e293b 3px 4px)' }}
        aria-hidden
      />
      <Cover album={album} className="relative aspect-square w-full rounded-md shadow-lg ring-1 ring-black/10" />
    </>
  )
}

/**
 * ⚠️ SEVERAL SHELVES, STACKED (James, 2026-09-11: "limit each row to a max of
 * 10% of items and then have up to 10 rows so you can swipe down"). Each is its
 * own swipe; the page scrolls between them. How they split is `shelfRows`.
 */
/**
 * How the shelves are cut this time the app is open — different lengths each
 * launch, the same all the while you browse (`shelfRows`).
 */
const LAUNCH_SEED = newSeed()

/**
 * ⚠️ GENRE MODE HANDS THE SHELVES IN READY-CUT, and they are then NOT cut by
 * length: one shelf per genre is the whole point of it (James, 2026-09-12:
 * "shelves organised by blues, rock etc"), so `shelfRows`, the resume item's
 * place at the front of the first shelf, and the "shelf 3 of 10" labels all
 * stand aside for the genre's own name. `lib/genres.ts` decides which genres
 * get a shelf at all.
 */
function Shelves<T>({
  items, label, row, lead, groups, maxRows = SHELF_MAX_ROWS, kind, restAt,
}: {
  items: T[]
  /** Which "Listen to this …" the resume card says — `ResumeCard`. */
  kind: ResumeKind
  label: string
  row(items: T[], label: string, start: number, heading?: string): ReactNode
  lead?: T
  groups?: { genre: string; items: T[] }[]
  /** How many shelves at most — ten for the records, twenty for the songs. */
  maxRows?: number
  /** Where on the screen the first shelf's middle stands: its middle, without it. */
  restAt?(): number
}) {
  const t = useT()
  // ⚠️ THE RESUME ITEM JOINS THE FIRST SHELF; IT DOES NOT RESHUFFLE THE REST
  // (James, 2026-09-11: "When having the resume listening card show that songs
  // artist in the shelf above as first item - keep the other items the same in
  // the shelf"). The shelves are cut from the list as it would be without it,
  // then `lead` goes to the front of the first one (moved there if that shelf
  // already had it). Leading the whole list instead shifted every shelf by one.
  const cut = groups ? groups.map((g) => g.items) : shelfRows(items, LAUNCH_SEED, maxRows)
  const rows =
    groups || lead === undefined || cut.length === 0
      ? cut
      : [[lead, ...cut[0].filter((item) => item !== lead)], ...cut.slice(1)]
  // Where each shelf opens — see `shelfStarts`. A lead pins the first shelf to
  // its first record, because the lead IS that record.
  const starts = shelfStarts(rows.map((r) => r.length), LAUNCH_SEED, lead !== undefined && !groups && rows.length > 0)
  const box = useRef<HTMLDivElement>(null)
  const [lift, setLift] = useState(0)
  // How tall one shelf is, once one has been drawn — the height a shelf that
  // is still waiting stands in for (`LazyShelf`). They are all the same height:
  // the records are sized off the viewport, not off what is on the shelf.
  const [shelfHeight, setShelfHeight] = useState(0)
  const measured = useCallback((h: number) => setShelfHeight((was) => (Math.abs(h - was) > 4 ? h : was)), [])

  // ⚠️ THE FIRST SHELF STANDS IN THE MIDDLE OF THE SCREEN (James, 2026-09-11:
  // "centre the first row to the middle height of the screen on library view
  // so it doesn't look like you're already mid scroll"). Opened near the top,
  // with the next shelf showing under it, the page looked as if you had
  // already scrolled into it. The space above the first shelf is whatever
  // puts its middle at the screen's middle — none, if it is already there or
  // lower. Measured from where the shelves START (the space is padding inside
  // them), so it never feeds back into itself.
  useLayoutEffect(() => {
    const measure = () => {
      const el = box.current
      const first = el?.querySelector('section')
      if (!el || !first) return
      const top = el.getBoundingClientRect().top + window.scrollY
      setLift(Math.max(0, Math.round((restAt?.() ?? window.innerHeight / 2) - top - first.offsetHeight / 2)))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [items, restAt])

  return (
    <div ref={box} className="space-y-10" style={{ paddingTop: lift }}>
      {withResumeRow(
        rows.map((r, i) => (
          <Fragment key={i}>
            <LazyShelf eager={i < EAGER_SHELVES} height={shelfHeight} onMeasure={measured}>
              {row(
                r,
                groups
                  ? t.plural('shelves.genre_shelf', r.length, { genre: shownGenre(groups[i].genre) })
                  : rows.length > 1 ? t('shelves.shelf_n_of_m', { n: t.num(i + 1), total: t.num(rows.length) }) : label,
                // ⚠️ EACH SHELF OPENS SOMEWHERE OF ITS OWN — `shelfStarts`
                // holds the rule and the reasoning. It replaced a
                // 1st/2nd/1st/2nd brick stagger (James, 2026-09-11), which
                // stopped the records stacking into a column but was its own
                // pattern down ten shelves.
                starts[i] ?? 0,
                groups?.[i].genre,
              )}
            </LazyShelf>
          </Fragment>
        )),
        1,
        kind,
        'block',
      )}
    </div>
  )
}

/** Shelves drawn before anyone scrolls: the one in the middle of the screen, and the next. */
const EAGER_SHELVES = 2
/**
 * What a shelf is assumed to be worth in height until one has been measured —
 * a phone's, which is the smallest and the case that matters. It stands for
 * one frame: the first shelf drawn reports its real height and every waiting
 * shelf takes that instead.
 */
const SHELF_GUESS_PX = 240
/**
 * How far ahead of the screen a shelf is built — one screen, so a shelf is
 * ready before it is looked at. Further ahead is more of the library in the
 * DOM for nothing; nearer, and a fast flick can reach a shelf that is still a
 * gap. The gap is the right HEIGHT either way, so nothing below it jumps.
 */
const SHELF_LOOKAHEAD = '100% 0px'

/**
 * ⚠️ A SHELF'S RECORDS ONLY ENTER THE DOM ONCE THE SHELF COMES NEAR THE
 * SCREEN, and this is what lets the songs' shelf hold the WHOLE library rather
 * than a capped first few hundred (`TrackList`, `TRACK_SHELF_MAX_ROWS`).
 *
 * A record is about six elements and a cover. Twenty shelves of a
 * five-thousand-song library is thirty thousand elements laid out before the
 * first paint — exactly the page `TrackList`'s cap was written to avoid. Only
 * the shelves you have actually swiped down to are built, so the DOM grows with
 * how far you have gone rather than with how much music you own.
 *
 * ⚠️ A SHELF THAT HAS BEEN SHOWN STAYS SHOWN. Taking it down again would
 * free the elements, but it would also rebuild the row — and the page's own
 * scroll would jump as a measured shelf turned back into a guessed one under
 * it. Growing to what you have seen is the cost that buys a steady page.
 *
 * ⚠️ The waiting shelf is a box of the RIGHT HEIGHT, not an empty div. A
 * zero-height placeholder puts every shelf below it inside the observer's reach
 * at once, and all twenty build together — the very thing this avoids.
 */
function LazyShelf({
  eager, height, onMeasure, children,
}: { eager: boolean; height: number; onMeasure(height: number): void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(eager)

  useEffect(() => {
    const el = box.current
    if (shown || !el) return
    // No observer (an old WebView, a test) — draw everything rather than
    // nothing. A slow page beats a library that is not there.
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true)
      return
    }
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setShown(true)
    }, { rootMargin: SHELF_LOOKAHEAD })
    watch.observe(el)
    return () => watch.disconnect()
  }, [shown])

  useEffect(() => {
    if (!shown) return
    const h = box.current?.offsetHeight ?? 0
    if (h > 0) onMeasure(h)
  }, [shown, onMeasure])

  return (
    // `data-shelf`: where the phone's page comes to rest (`native/pageSnap.ts`);
    // on this box, so a shelf still waiting to be drawn is a stop too.
    <div ref={box} data-shelf style={shown ? undefined : { height: height || SHELF_GUESS_PX }}>
      {shown ? children : null}
    </div>
  )
}

export default function Shelf({ albums, lead, groups, hold, restAt }: { albums: Album[]; lead?: Album; groups?: { genre: string; items: Album[] }[]; hold?(album: Album): void; restAt?(): number }) {
  const t = useT()
  const withLyrics = useAlbumsWithLyrics()
  return (
    <Shelves
      items={albums}
      kind="album"
      restAt={restAt}
      lead={lead}
      groups={groups}
      label={t('shelves.albums_on_the_shelf')}
      row={(row, label, start, heading) => (
        <ShelfRow
          items={row}
          label={label}
          start={start}
          heading={heading}
          keyOf={(a) => a.id}
          nameOf={(a) => a.title}
          render={(a) => <Sleeve album={a} />}
          artOf={(a) => a}
          open={(a) => navigate({ view: 'album', albumId: a.id })}
          // The phone's long-press sheet (`native/CollectionHold`); the website passes none.
          hold={hold}
          caption={(a) => ({ title: a.title, detail: t('shelves.album_caption', { detail: [a.artist, a.year].filter(Boolean).join(' · ') }), lyrics: withLyrics.get(a.id) })}
        />
      )}
    />
  )
}

/**
 * One artist's albums on a single shelf, oldest first: the phone's artist page
 * (James, 2026-10-11: "only have one shelf of their albums that you can swipe
 * through"). The caption leaves the artist out, as the page is theirs.
 */
export function AlbumRow({ albums, hold }: { albums: Album[]; hold?(album: Album): void }) {
  const t = useT()
  const withLyrics = useAlbumsWithLyrics()
  return (
    <ShelfRow
      items={albums}
      label={t('shelves.albums_on_the_shelf')}
      keyOf={(a) => a.id}
      nameOf={(a) => a.title}
      render={(a) => <Sleeve album={a} />}
      artOf={(a) => a}
      open={(a) => navigate({ view: 'album', albumId: a.id })}
      caption={(a) => ({ title: a.title, detail: [a.year, t.plural('common.tracks', a.trackCount)].filter(Boolean).join(' · '), lyrics: withLyrics.get(a.id) })}
      hold={hold}
    />
  )
}

/** The artists on the shelf, each as their latest record. */
export function ArtistShelf({
  artists, lead, groups, hold,
}: {
  artists: { name: string; albums: Album[] }[]
  lead?: { name: string; albums: Album[] }
  groups?: { genre: string; items: { name: string; albums: Album[] }[] }[]
  /** The phone's long-press sheet (`native/CollectionHold`), by artist name. */
  hold?(name: string): void
}) {
  const t = useT()
  return (
    <Shelves
      items={artists}
      kind="artist"
      lead={lead}
      groups={groups}
      label={t('shelves.artists_on_the_shelf')}
      row={(row, label, start, heading) => (
        <ShelfRow
          items={row}
          label={label}
          start={start}
          heading={heading}
          keyOf={(a) => a.name}
          nameOf={(a) => a.name}
          render={(a) => <Sleeve album={a.albums[a.albums.length - 1]} />}
          artOf={(a) => a.albums[a.albums.length - 1]}
          // One album is not worth an artist page — straight to the record, as the grid does.
          open={(a) =>
            a.albums.length === 1 ? navigate({ view: 'album', albumId: a.albums[0].id }) : navigate({ view: 'artist', artist: a.name })
          }
          hold={hold ? (a) => hold(a.name) : undefined}
          caption={(a) => ({ title: a.name, detail: t.plural('shelves.artist_caption', a.albums.length) })}
        />
      )}
    />
  )
}

/** The songs on the shelf, as the records themselves. */
export function TrackShelf({
  tracks, onPlay, lead, groups,
}: { tracks: Track[]; onPlay(track: Track): void; lead?: Track; groups?: { genre: string; items: Track[] }[] }) {
  const t = useT()
  const hasLyrics = useLyricsCheck()
  const albums = useLibraryStore((s) => s.albums)
  const albumOf = useMemo(() => {
    const byId = new Map(albums.map((a) => [a.id, a]))
    return (track: Track) => byId.get(track.albumId)
  }, [albums])
  /** The song whose options are open, from a hold. */
  const [options, setOptions] = useState<Track | null>(null)
  const holdLearnt = useSettingsStore((s) => s.tipsSeen.includes('hold'))
  return (
    <>
    {options && <TrackOptions track={options} onPlay={() => onPlay(options)} onClose={() => setOptions(null)} />}
    <Shelves
      items={tracks}
      kind="song"
      lead={lead}
      groups={groups}
      maxRows={TRACK_SHELF_MAX_ROWS}
      label={t('shelves.songs_on_the_shelf')}
      row={(row, label, start, heading) => (
        <ShelfRow
          items={row}
          label={label}
          start={start}
          heading={heading}
          size="record"
          verb="play"
          keyOf={(s) => s.id}
          nameOf={(s) => s.title}
          render={(s) => <Record45 album={albumOf(s)} grooves={grooveRings(s.durationSec)} />}
          artOf={albumOf}
          open={(s) => onPlay(s)}
          // Play now or queue it from a tap and HOLD, not from buttons under
          // the record (James, 2026-09-27) — `TrackOptions`.
          hold={(s) => {
            markTipSeen('hold')
            setOptions(s)
          }}
          // The how-to goes once somebody has held a record (`TipId`).
          caption={(s) => {
            const artist = s.artist ?? s.albumArtist ?? t('common.unknown_artist')
            return { title: s.title, detail: holdLearnt ? artist : t('shelves.track_caption_hint', { artist }), lyrics: hasLyrics(s) }
          }}
        />
      )}
    />
    </>
  )
}

interface ShelfRowProps<T> {
  items: T[]
  label: string
  start?: number
  keyOf(item: T): string
  /** The thing's name, for its button: "Open Kid A", "Show Kid A". */
  nameOf(item: T): string
  /** What tapping the middle one does, for its button: "Open Kid A", "Play from Kid A". */
  verb?: ShelfVerb
  render(item: T): ReactNode
  open(item: T, index: number): void
  /** `lyrics`: the lyric-sheet mark after the title (`LyricsMark`). */
  caption(item: T): { title: string; detail: string; lyrics?: LyricsKind | null }
  /** Sleeves, or the smaller 45s. */
  size?: 'sleeve' | 'record'
  /** A tap on this acts at once, wherever it is on the shelf (the + tile, or taking records off). */
  direct?(item: T): boolean
  /** A button's whole label, where "verb + name" does not fit (the + tile). */
  labelOf?(item: T): string | undefined
  /** The art whose glow is behind this item while it is in the middle (`ItemGlow`). */
  artOf?(item: T): Album | undefined
  /**
   * A name written above the shelf — the genre, and only in genre mode.
   *
   * ⚠️ The shelves are otherwise deliberately unlabelled: the caption under the
   * middle record says what you are looking at, and a "Shelf 4 of 10" over each
   * one would be ten headings saying nothing. A genre is the exception because
   * the shelf now MEANS something, and a shelf of blues you cannot tell from
   * the shelf of jazz under it is not organised at all.
   */
  heading?: string
  /** Buttons under the caption, for the one in the middle. */
  below?(item: T): ReactNode
  /**
   * A tap and HOLD on any item — a song's options on the Tracks shelf (James,
   * 2026-09-27: "remove the play and queue icons instead show options on tap
   * and hold of the record"). The tap that ends a hold does nothing else.
   */
  hold?(item: T): void
  /** The rail's look: wood for a shelf of records, steel for the requests (2026-09-27). */
  rail?: 'wood' | 'steel'
  /** Told which item is in the middle whenever that changes — the phone's artist page lists that album's tracks. */
  onMiddle?(item: T): void
}

/**
 * What tapping the middle record does. A kind, not a word: each is a whole
 * sentence with the record's name in it (`shelves.item_*`), because "verb +
 * name" glued together is English word order.
 */
export type ShelfVerb = 'open' | 'play' | 'play_from' | 'pick' | 'choose'
const VERB_LABEL: Record<ShelfVerb, MessageKey> = {
  open: 'shelves.item_open',
  play: 'shelves.item_play',
  play_from: 'shelves.item_play_from',
  pick: 'shelves.item_pick',
  choose: 'shelves.item_choose',
}

/**
 * Where each shelf was left, by page, shelf and first record — so a shelf you
 * come back to is where you left it (James, 2026-09-11: "preserve the state it
 * was on"). A reordered or refilled shelf starts afresh.
 */
const shelfMemory = new Map<string, number>()

/** A press this long is a hold (`hold`) — under iOS's own long-press. */
const HOLD_MS = 450
/** A finger that moves further than this is swiping, not holding. */
const HOLD_SLOP_PX = 10

export function ShelfRow<T>({ items, label, start = 0, keyOf, nameOf, verb = 'open', render, open, caption, size = 'sleeve', direct, labelOf, artOf, heading, rail = 'wood', below, hold, onMiddle }: ShelfRowProps<T>) {
  const t = useT()
  const row = useRef<HTMLDivElement>(null)
  const ticker = useRef<HTMLSpanElement>(null)
  const [middle, setMiddle] = useState(0)
  const reduced = usePrefersReducedMotion()
  /** The ticker's width, as a share of the shelf: a record's share, within reason. */
  const tickerWidth = Math.max(6, Math.min(30, 100 / Math.max(1, items.length)))
  const memoryKey = `${typeof location === 'undefined' ? '' : location.hash || '#/'}|${label}|${items.length > 0 ? keyOf(items[0]) : ''}`

  // Open where this shelf was left, or else with the `start`th record in the
  // middle — before the first paint, so it never shows itself at the wrong
  // place and then jumps.
  useLayoutEffect(() => {
    const el = row.current
    if (!el) return
    const left = shelfMemory.get(memoryKey)
    if (left !== undefined) {
      el.scrollLeft = left
      return
    }
    const item = el.querySelectorAll<HTMLElement>('[data-shelf-item]')[start]
    if (item) el.scrollLeft = item.offsetLeft + item.offsetWidth / 2 - el.clientWidth / 2
  }, [items, start, memoryKey])

  useEffect(() => {
    const el = row.current
    if (!el) return
    let frame = 0
    const measure = () => {
      frame = 0
      const centre = el.scrollLeft + el.clientWidth / 2
      let best = 0
      let distance = Number.POSITIVE_INFINITY
      const items = el.querySelectorAll<HTMLElement>('[data-shelf-item]')
      // One record's travel: from one sleeve's middle to the next one's.
      const first = items[0]
      const second = items[1]
      const step = first && second ? second.offsetLeft - first.offsetLeft : (first?.offsetWidth ?? 1)
      const near: number[] = []
      items.forEach((item, i) => {
        const d = Math.abs(item.offsetLeft + item.offsetWidth / 2 - centre)
        near.push(d)
        if (d < distance) {
          distance = d
          best = i
        }
      })
      // ⚠️ STEP BY STEP WITH THE FINGER (James, 2026-12-07: "when you're
      // swiping them on the shelf … have the one vinyl going into the album
      // whilst the other one's going out. So it's a smooth transition"). Each
      // sleeve gets how near the middle it is, 0 → 1, and its record rises
      // out of it (and the sleeve grows and brightens) by that much, written
      // straight to the element (`--shelf-in`, index.css): no re-render per
      // frame. Motion reduced, it is all or nothing, on the middle one only.
      items.forEach((item, i) => {
        const nearness = reduced ? (i === best ? 1 : 0) : Math.max(0, Math.min(1, 1 - (near[i] ?? Infinity) / Math.max(1, step)))
        item.style.setProperty('--shelf-in', nearness.toFixed(3))
      })
      setMiddle(best)
      shelfMemory.set(memoryKey, el.scrollLeft)
      // The ticker follows the scroll itself, not the record in the middle, so
      // it glides with the finger — written straight to the element, since a
      // re-render of a hundred sleeves every frame is what would make it jerk.
      const max = el.scrollWidth - el.clientWidth
      if (ticker.current) ticker.current.style.left = `${(max > 0 ? Math.min(1, el.scrollLeft / max) : 0) * (100 - tickerWidth)}%`
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    measure()
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [items, tickerWidth, memoryKey, reduced])

  const bringToMiddle = (i: number) => {
    const all = row.current?.querySelectorAll<HTMLElement>('[data-shelf-item]')
    all?.[i]?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', inline: 'center', block: 'nearest' })
  }

  // ⚠️ A hold is a press that stays put: a finger that moves is swiping the
  // shelf, and must never open anything. The click that ends a hold is eaten.
  const holdTimer = useRef<number | null>(null)
  const holdFrom = useRef<{ x: number; y: number } | null>(null)
  const held = useRef(false)
  const endHold = () => {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current)
    holdTimer.current = null
    holdFrom.current = null
  }
  useEffect(() => endHold, [])
  const holdHandlers = (item: T) =>
    hold
      ? {
          onPointerDown: (e: React.PointerEvent) => {
            held.current = false
            endHold()
            holdFrom.current = { x: e.clientX, y: e.clientY }
            holdTimer.current = window.setTimeout(() => {
              held.current = true
              holdTimer.current = null
              hold(item)
            }, HOLD_MS)
          },
          onPointerMove: (e: React.PointerEvent) => {
            const from = holdFrom.current
            if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > HOLD_SLOP_PX) endHold()
          },
          onPointerUp: endHold,
          onPointerCancel: endHold,
          onPointerLeave: endHold,
          onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
        }
      : {}

  const current = items[Math.min(middle, items.length - 1)]
  const text = current === undefined ? null : caption(current)
  const onMiddleNow = useRef(onMiddle)
  onMiddleNow.current = onMiddle
  useEffect(() => {
    if (current !== undefined) onMiddleNow.current?.(current)
  }, [current])

  return (
    // ⚠️ FULL-BLEED AT EVERY WIDTH (James, 2026-09-15: "once it gets to this
    // size don't increase the record sizes but still extend the record shelf to
    // the edge of the screen so it doesn't abruptly end"). Up to `xl` the page
    // column IS the window, so cancelling its padding reaches the edges. Past
    // it the column stops at 80rem, and the shelf used to stop with it — the
    // records sliced off mid-sleeve and the rail ending in mid-air a long way
    // short of the window. `calc(50% - 50vw)` takes it out to the window from
    // the column's middle. The records stay at their 300px (the row's padding,
    // below) — a wider window shows more of the shelf, not bigger records.
    // `html { overflow-x: clip }` in `index.css` keeps 100vw from scrolling the
    // page sideways where a scrollbar takes room.
    <section aria-label={label} className="-mx-4 sm:-mx-6 lg:-mx-8 xl:mx-[calc(50%_-_50vw)]">
      {/* The genre, where there is one. Full-bleed section, so the page's own
          side padding has to be put back on just this line. */}
      {heading && (
        <h3 className="mb-1 flex items-baseline gap-2 px-4 text-[13px] font-semibold text-slate-900 sm:px-6 lg:px-8 xl:px-[calc((100vw_-_80rem)/2_+_2rem)] dark:text-slate-100">
          {heading}
          <span className="text-[12px] font-normal text-slate-500 tabular-nums dark:text-slate-400">{items.length}</span>
        </h3>
      )}
      <div
        ref={row}
        // A sideways swipe — never the page's pull-down to search (`PhoneSearch`).
        data-swipe-x
        // ⚠️ THE PADDING SETS THE SIZE, and every item fills what is left
        // (`w-full`). A percentage WIDTH on a flex item is a share of the box
        // INSIDE the padding, so the two were shares of different things: a
        // record was drawn 44% of 44% of the screen, and the first one could
        // never reach the middle — it sat 48px left of it, and on a shelf of
        // two the second one counted as the middle (found 2026-09-11). Padding
        // of (100% - item) / 2 each side puts the first and last items dead
        // centre at either end.
        //
        // From `sm` up it is one rule for every width (James, 2026-09-11, on
        // the iPad: "zoomed in a bit I.e. selected item and one full item
        // either side and then one peeking item from edge"). With items of w,
        // the `gap-3` of 12px and the side ones drawn at 0.82, a neighbour
        // ends at w + 12 + 0.41w from the middle and the next one starts at
        // 2(w + 12) - 0.41w. Showing 0.3w of that one puts the edge at 1.89w
        // + 24px, so w = (50% - 24px) / 1.89 — at most 300px (an iPad on its
        // side comes to 299), so a desktop window doesn't grow sleeves a foot
        // wide. The phone keeps its own
        // sizes; there, this rule would make the records smaller.
        //
        // ⚠️ `overflow-y-hidden`, not left to default. A sideways scroller
        // clips up and down as well, and whatever pokes out below (a glow)
        // made it scrollable UP AND DOWN too: an upward swipe on a record
        // slid the whole row up under its own clip, and there it stayed
        // (James, 2026-09-11, iPhone). Hidden, the row can't be scrolled
        // that way, and an upward swipe goes to the page.
        className={`flex snap-x snap-mandatory items-end gap-3 overflow-x-auto overflow-y-hidden pt-8 pb-1 sm:pt-16 sm:px-[calc((100%_-_min((50%_-_24px)/1.89,300px))/2)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          size === 'record' ? 'px-[35%]' : 'px-[31%]'
        }`}
      >
        {items.map((item, i) => {
          const isMiddle = i === middle
          const acts = isMiddle || direct?.(item) === true
          // Its neighbours carry a glow too, unlit, so the next one's is there
          // to fade up as it arrives. Only these three: a hundred blurred
          // covers would cost far more than they show.
          const glow = Math.abs(i - middle) <= 1 ? artOf?.(item) : undefined
          return (
            <button
              key={keyOf(item)}
              type="button"
              data-shelf-item
              onClick={() => {
                if (held.current) {
                  held.current = false
                  return
                }
                if (acts) open(item, i)
                else bringToMiddle(i)
              }}
              {...holdHandlers(item)}
              aria-label={labelOf?.(item) ?? t(acts ? VERB_LABEL[verb] : 'shelves.item_show', { name: nameOf(item) })}
              aria-current={isMiddle ? 'true' : undefined}
              className="relative w-full shrink-0 snap-center select-none [-webkit-touch-callout:none] focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E05504]"
              // Its size and brightness follow how near the middle it is
              // (`--shelf-in`, set as the shelf scrolls): index.css.
              style={{ transformOrigin: 'bottom center' }}
            >
              {glow && <ItemGlow album={glow} lit={isMiddle} reduced={reduced} />}
              {render(item)}
            </button>
          )
        })}
      </div>
      {/* The shelf the records stand on — with a yellow ticker along it for
          how far along the shelf you are (James, 2026-09-11: "a subtle
          indication of the progression on the shelf e.g. a yellow ticker that
          moves from left to right on the shelf as it progressing by swiping"). */}
      {/* Edge to edge from `sm` up, under a row that is: a rail stopping short
          of records that carry on to the window's edge reads as a shelf that
          has run out. A phone keeps its small margins. */}
      <div
        className={`relative mx-4 h-3 rounded-sm bg-gradient-to-b shadow-[0_10px_18px_-8px_rgba(0,0,0,0.5)] sm:mx-0 sm:rounded-none ${
          rail === 'steel'
            ? 'from-slate-300 to-slate-500 dark:from-slate-500 dark:to-slate-700'
            : 'from-amber-700 to-amber-900 dark:from-amber-800 dark:to-amber-950'
        }`}
        aria-hidden
      >
        {items.length > 1 && (
          <span
            ref={ticker}
            className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-yellow-300/90 shadow-[0_0_6px_rgba(253,224,71,0.55)]"
            style={{ width: `${tickerWidth}%`, left: 0 }}
          />
        )}
      </div>
      {text && (
        <div className="mt-4 px-4 text-center" aria-live="polite">
          <p className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
            {text.title}
            {text.lyrics && <LyricsMark kind={text.lyrics} className="ml-1.5 h-[14px] w-[14px] -translate-y-px align-middle text-orange-700 dark:text-orange-400" />}
          </p>
          <p className="text-[12.5px] text-slate-500 dark:text-slate-400">{text.detail}</p>
        </div>
      )}
      {below && current !== undefined && <div className="mt-3 flex items-center justify-center gap-2 px-4">{below(current)}</div>}
    </section>
  )
}

/**
 * A glow in a record's own colours behind it while it is in the middle — a
 * record lit on display (James, 2026-09-11). It is the cover itself, blurred
 * and faded to a circle, so it takes the art's colours without picking one.
 *
 * It lives INSIDE the item, so it travels with the record as the shelf is
 * swiped ("it needs to move with the items as swiping it") — a first go sat
 * fixed in the middle of the shelf while the records slid past it. Behind the
 * record because the item's transform makes it a stacking context, and
 * `-z-10` stays within that. Unlit, it fades out as the record leaves the
 * middle while the next one's fades up.
 *
 * ⚠️ 140% of the item, no more: the shelf scrolls sideways, so it clips
 * up and down too, and the glow has only the row's top padding to spread
 * into — at 160% its top was sliced flat. The padding is `pt-8` on a phone
 * and `sm:pt-16` above, where the items (so their glows) grow to 300px.
 */
function ItemGlow({ album, lit, reduced }: { album: Album; lit: boolean; reduced: boolean }) {
  const url = useAlbumArt(album)
  const hue = fallbackHue(album.id)
  const round = 'radial-gradient(closest-side, black 50%, transparent 100%)'
  return (
    <span
      aria-hidden
      data-item-glow={lit ? 'lit' : 'unlit'}
      className="pointer-events-none absolute top-1/2 left-1/2 -z-10 h-[140%] w-[140%] -translate-x-1/2 -translate-y-1/2"
      style={{ opacity: lit ? 1 : 0, transition: reduced ? undefined : 'opacity 350ms ease-out' }}
    >
      {url ? (
        <img
          src={url}
          alt=""
          className="h-full w-full object-cover opacity-90 blur-xl saturate-200 dark:opacity-80"
          style={{ maskImage: round, WebkitMaskImage: round }}
        />
      ) : (
        <span
          className="block h-full w-full opacity-70 blur-lg"
          style={{ background: `radial-gradient(closest-side, hsl(${hue} 70% 55%), transparent)` }}
        />
      )}
    </span>
  )
}
