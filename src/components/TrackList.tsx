import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { SelectCheckbox, useSelection } from '@unisim/sdk'
import RemoveBar from './RemoveBar'
import PreviewButton from './PreviewButton'
import { withResumeRow } from './resumeRow'
import { TrackShelf } from './Shelf'
import AddToShelf from './AddToShelf'
import AddToQueue from './AddToQueue'
import { useSettingsStore } from '../stores/settingsStore'
import { leadWith, useResumable } from '../lib/resume'
import { clock } from '../lib/format'
import { matchTracks } from '../lib/search'
import { seededOrder, type LibraryOrder } from '../lib/libraryView'
import { GENRE_MIN, groupByGenre, hiddenByGenre, shownGenres, tallyGenres, trackGenres, trackInGenre } from '../lib/genres'
import GenreHeading, { GenreFootnote } from './GenreHeading'
import { useLibraryStore } from '../stores/libraryStore'
import { currentTrack, usePlayerStore } from '../stores/playerStore'
import type { Track } from '../lib/types'
import { compareName } from '../lib/collate'
import { useT } from '../i18n'
import LyricsMark from './LyricsMark'
import { useLyricsCheck } from '../lib/lyricMarks'
import { useSongFacts } from './WorldFacts'
import { removeSongsFromJukebox, selectSeveral, useTicking } from '../lib/selectSeveral'
import Cover from './Cover'
import type { Album } from '../lib/types'

// Every track, in one list.
//
// ⚠️ CAPPED, and the cap is visible. A library of five thousand tracks rendered
// as five thousand DOM rows is a page that takes seconds to lay out and janks
// on every scroll. The honest fixes are windowing (a dependency and a scroll
// container that fights the page) or a cap that says so — and for a view whose
// job is "find one track", a search box over the whole library plus the first
// few hundred rows does the job that windowing would, at no cost.
//
// The search filters the WHOLE library, not the visible page. That is the part
// that makes the cap acceptable rather than a lie.
//
// ⚠️ THE CAP IS THE LIST'S, NOT THE SHELF'S (James, 2026-09-18: "on the
// tracks filter there should be 20 shelves … that covers all tracks not just
// the first x amount with show all"). On the jukebox shelf every matched song
// is on one of `TRACK_SHELF_MAX_ROWS` shelves and there is nothing to press
// "show all" on — what the cap was buying there is bought instead by building
// a shelf's records only once that shelf comes near the screen (`LazyShelf`).
// The plain list has no such seam to build lazily at, so it keeps the cap.
const CAP = 400

type Row = { heading: string; count: number }

/**
 * The rows of the list: the songs, with a genre heading before each run when
 * the list is grouped.
 *
 * ⚠️ THE RESUME ROW IS NOT INSERTED WHILE GROUPED. Its slot is the second row,
 * which in a grouped list is the first song of the first genre — a card
 * dropped under a heading that then describes the wrong thing. Ungrouped, it
 * goes exactly where it always did.
 */
function withRows(
  groups: { genre: string; items: Track[] }[] | null,
  songs: Track[],
  render: (row: Track | Row) => ReactNode,
): ReactNode[] {
  const rows = rowsOf(groups, songs).map(render)
  return groups ? rows : withResumeRow(rows, 1, 'song', 'row')
}

function rowsOf(groups: { genre: string; items: Track[] }[] | null, songs: Track[]): (Track | Row)[] {
  if (!groups) return songs
  return groups.flatMap((group) => [{ heading: group.genre, count: group.items.length }, ...group.items])
}

/** Whether the list was opened past its first few hundred — see `showAll`. */
let shownAll = false

/** `genre`: one opened from the genre list — only its songs (`route.genre`). */
export default function TrackList({ query, order, genre: inGenre }: { query: string; order: LibraryOrder; genre?: string }) {
  const t = useT()
  const library = useLibraryStore((s) => s.tracks)
  const tracks = useMemo(() => (inGenre ? library.filter((t) => trackInGenre(t, inGenre)) : library), [library, inGenre])
  const playTracks = usePlayerStore((s) => s.playTracks)
  const [showAll, setShowAll] = useState(() => shownAll)
  // Kept outside the list, as the scroll is — back from Now Playing, a list you
  // had opened all the way is still open all the way.
  useEffect(() => {
    shownAll = showAll
  }, [showAll])
  const columns = useSettingsStore((s) => s.libraryColumns.tracks)
  const leadId = useResumable()?.track.id ?? null

  // ⚠️ `matchTracks` and not an inline filter: the count in the tab above comes
  // from the same function, and two copies of "what counts as a match" drift
  // without anything failing.
  //
  // Sorted once per library/order change and only FILTERED per keystroke — both
  // sorts are pairwise and stable, so sort-then-filter lists exactly what
  // filter-then-sort did, without re-sorting thousands of songs on each letter.
  const ordered = useMemo(
    () => (order.kind === 'random' ? seededOrder(tracks, (t) => t.id, order.seed) : [...tracks].sort(byTitle)),
    [tracks, order],
  )
  const listed = useMemo(() => matchTracks(ordered, query), [ordered, query])
  // The song "Resume listening" names, first — at the top of the list, or at
  // the front of the FIRST shelf, the shelves otherwise as they are.
  const resumeTrack = leadId ? listed.find((t) => t.id === leadId) : undefined
  const matched = useMemo(() => leadWith(listed, leadId ? (t) => t.id === leadId : null), [listed, leadId])

  // Grouped by genre — the songs' own tags, no album or artist in between
  // (`lib/genres.ts`).
  const genre = useMemo(() => {
    if (order.kind !== 'genre') return null
    const tally = tallyGenres(tracks)
    return { groups: groupByGenre(listed, trackGenres, shownGenres(tally)), hidden: hiddenByGenre(tally) }
  }, [order.kind, tracks, listed])

  /**
   * ⚠️ THE CAP STILL APPLIES WHEN GROUPED, and it is spent across the genres in
   * order rather than per genre. `CAP` exists because five thousand rows is a
   * page that janks (see the header); genre mode does not make the DOM cheaper,
   * and a cap of 400 EACH would be ten times the rows on a library with ten
   * genres. This is the LIST's grouping — the shelf takes `genre.groups` whole.
   */
  const genreShown = useMemo(() => {
    if (!genre) return null
    if (showAll) return genre.groups
    const out: typeof genre.groups = []
    let left = CAP
    for (const group of genre.groups) {
      if (left <= 0) break
      out.push({ genre: group.genre, items: group.items.slice(0, left) })
      left -= Math.min(left, group.items.length)
    }
    return out
  }, [genre, showAll])

  /** The jukebox shelf, which is not capped — see the header. */
  const onShelf = columns === 'jukebox'
  const shown = showAll ? matched : matched.slice(0, CAP)
  const inGenres = genre?.groups.reduce((n, g) => n + g.items.length, 0) ?? 0

  // Select several, then remove them from Jukebox (`lib/selectSeveral.ts`):
  // the plain list on the website, the songs it is showing. Not on the record
  // shelf, and not in the phone screens.
  const ticking = useTicking() && !onShelf
  // Where the box was, while the list options are closed: the song's album
  // cover (James, 2026-12-10: "in songs view, in place of the select box should
  // be the album cover where that song comes from"). The website and the
  // desktop app; the phone screens have their own song list.
  const albums = useLibraryStore((s) => s.albums)
  const albumOf = useMemo(() => new Map(albums.map((album) => [album.id, album])), [albums])
  const covers = selectSeveral() && !onShelf
  const rowSongs = ticking ? (genreShown ? genreShown.flatMap((g) => g.items) : shown) : []
  const sel = useSelection(rowSongs.map((track) => track.id))
  const hidden = genre
    ? inGenres - (genreShown ?? []).reduce((n, g) => n + g.items.length, 0)
    : matched.length - shown.length

  if (matched.length === 0 || (genre && genre.groups.length === 0)) {
    return (
      <p className="py-16 text-center text-sm text-slate-600 dark:text-slate-400">
        {query.trim()
          ? t('library.nothing_matching', { query })
          : genre && tracks.length > 0
            ? t.plural('library.no_genre_big_enough', GENRE_MIN)
            : t('library.no_tracks_yet')}
      </p>
    )
  }

  return (
    <>
      {/* The shelf view shows the songs as the records themselves (James,
          2026-09-11: "on tracks show the actual records on the shelf, not the
          album + record"); a tap plays the matched list from there, as a row
          in the list does. */}
      {onShelf ? (
        <TrackShelf
          tracks={listed}
          // No lead while grouped: the resume song belongs on its own genre's
          // shelf, not at the front of whichever genre comes first.
          lead={genre ? undefined : resumeTrack}
          // The genres' own shelves, uncut: the cap that trimmed them is the
          // list's, and a genre shelf missing its last songs would be a shelf
          // that says it holds a genre and does not.
          groups={genre?.groups ?? undefined}
          onPlay={(track) => playTracks(listed, listed.indexOf(track))}
        />
      ) : (
      <>
      {ticking && (
        <RemoveBar sel={sel} what="songs" onRemove={(ids) => removeSongsFromJukebox(tracks, ids)} className="mb-2" />
      )}
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {withRows(genreShown, shown, (track) => {
          if ('heading' in track) {
            return (
              <li key={`genre-${track.heading}`} className="pt-5 pb-1 first:pt-0">
                <GenreHeading genre={track.heading} count={track.count} />
              </li>
            )
          }
          // Clicking a track in this view queues everything MATCHED, from
          // that track on — so a search for "live" becomes a playlist by
          // pressing play on it. Queuing only the one track would make the
          // list a dead end.
          return (
            <SongRow
              key={track.id}
              track={track}
              onPlay={() => playTracks(matched, matched.indexOf(track))}
              ticked={ticking ? { on: sel.has(track.id), toggle: () => sel.toggle(track.id) } : undefined}
              cover={covers ? albumOf.get(track.albumId) ?? null : undefined}
            />
          )
        })}
      </ul>
      </>
      )}

      {!onShelf && hidden > 0 && (
        <div className="py-6 text-center">
          <p className="text-[13px] text-slate-600 dark:text-slate-400">
            {t('library.showing_first', { cap: t.num(CAP), total: t.num(matched.length) })}
          </p>
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="mt-2 text-[13px] font-medium text-orange-700 underline-offset-2 hover:underline dark:text-orange-400"
          >
            {t('library.show_all_anyway', { count: t.num(matched.length) })}
          </button>
        </div>
      )}
      {genre && <GenreFootnote hidden={genre.hidden} />}
    </>
  )
}

/**
 * One song in a list: tap to play, with queue, shelf and preview beside it.
 * Shared by the Tracks tab and an artist's "All songs" page (`ArtistView`), so
 * the two lists are the same list.
 */
export function SongRow({ track, onPlay, subtitle, ticked, cover }: {
  track: Track
  onPlay: () => void
  subtitle?: string
  /** Its tick box, where the list selects several (`lib/selectSeveral.ts`). */
  ticked?: { on: boolean; toggle(): void }
  /** The Songs list: its album's cover, in the tick box's place while there is no box. Null: no album found. */
  cover?: Album | null
}) {
  const t = useT()
  const hasLyrics = useLyricsCheck()(track)
  const world = useSongFacts(track)
  // One number per row, so pausing or changing track re-renders the row(s)
  // concerned rather than every row in the list: 0 not this song, 1 this song
  // paused, 2 this song playing.
  const here = usePlayerStore((s) => (currentTrack(s)?.id === track.id ? (s.playing ? 2 : 1) : 0))
  const playing = here === 2
  const isCurrent = here > 0
  return (
    <li className="flex items-center gap-2">
      {ticked ? (
        // In the cover's own square where there is one, so the titles stay
        // put as the list options open and close.
        cover !== undefined ? (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center">
            <SelectCheckbox checked={ticked.on} onChange={ticked.toggle} label={t('library.select_item', { name: track.title })} />
          </span>
        ) : (
          // 14px before the words: the row's 8px gap and this (the SDK's sheet
          // zeroes a margin on the box itself).
          <span className="mr-1.5 flex shrink-0">
            <SelectCheckbox checked={ticked.on} onChange={ticked.toggle} label={t('library.select_item', { name: track.title })} />
          </span>
        )
      ) : cover !== undefined ? (
        <Cover album={cover ?? undefined} rounded={false} className="h-10 w-10 shrink-0 rounded-md" />
      ) : null}
      <button
        type="button"
        onClick={onPlay}
        className="group flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left focus:outline-none focus-visible:bg-orange-50 dark:focus-visible:bg-orange-950/30"
      >
        <span className="min-w-0 flex-1">
          <span
            className={`flex min-w-0 items-center gap-1.5 text-[14px] ${
              isCurrent
                ? 'font-medium text-orange-700 dark:text-orange-400'
                : 'text-slate-900 group-hover:text-orange-700 dark:text-slate-100 dark:group-hover:text-orange-400'
            }`}
          >
            {/* The title takes the ellipsis; the lyric-sheet mark always shows. */}
            <span className="truncate">
              {isCurrent && playing ? '▶ ' : ''}
              {track.title}
            </span>
            {hasLyrics && <LyricsMark kind={hasLyrics} className="h-[13px] w-[13px] text-orange-700 dark:text-orange-400" />}
          </span>
          <span className="block truncate text-[12px] text-slate-600 dark:text-slate-400">
            {subtitle ?? ([track.artist, track.album].filter(Boolean).join(' · ') || t('library.unknown'))}
            {/* Its plays in the world, once Hits has looked it up. */}
            {world && <span className="text-orange-700 dark:text-orange-400"> · {world}</span>}
          </span>
        </span>
        {/* Hidden below 560px (tier T5): the format chip is the first
            thing that goes when the row has to earn its width. */}
        <span className="hidden shrink-0 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-slate-600 uppercase sm:inline dark:border-slate-700 dark:text-slate-400">
          {track.ext}
        </span>
        <span className="shrink-0 text-[12px] tabular-nums text-slate-600 dark:text-slate-400">
          {clock(track.durationSec)}
        </span>
      </button>
      {/* ⚠️ OUTSIDE the row button, not inside it: a button cannot be
          nested in a button, and "hear ten seconds of this" must not
          also queue the whole list. */}
      <AddToQueue tracks={[track]} variant="icon" />
      <AddToShelf tracks={[track]} variant="icon" />
      <PreviewButton track={track} />
    </li>
  )
}

function byTitle(a: Track, b: Track): number {
  const title = compareName(a.title, b.title)
  if (title !== 0) return title
  return compareName(a.artist ?? '', b.artist ?? '')
}
