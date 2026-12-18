import { useEffect, useMemo, useState } from 'react'
import { SelectCheckbox, SelectionBar, installChipStyles, useSelection } from '@unisim/sdk'
import { SleeveRecord } from './Record45'
import Requests from './Requests'
import { ShelfRow } from './Shelf'
import { ShuffleGlyph } from './AlbumView'
import { useT } from '../i18n'
import { grooveRings } from '../lib/grooves'
import { matchTracks } from '../lib/search'
import { NAME_MAX, NEW_SHELF, shelfName, shelvesToShow } from '../lib/shelves'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { starterShelfId, useShelvesStore } from '../stores/shelvesStore'
import { mostPlayed, usePlayCounts } from '../lib/playCounts'
import { RATING_MIN_VOTES, rankHits } from '../lib/hits'
import { activeProgress, deepProgress, hitsProgress, useHitsStore } from '../stores/hitsStore'
import { EXAMPLE_ROOT_ID } from '../lib/exampleLibrary'
import { barsHits } from '../lib/nativeFile'
import { useSettingsStore } from '../stores/settingsStore'
import { markTipSeen } from '../lib/tips'
import type { Album, Track } from '../lib/types'
import { compareNameNumeric } from '../lib/collate'
import { useDialogFocus } from '../lib/useDialogFocus'
import { askFirst, selectSeveral } from '../lib/selectSeveral'

// The shelves' Play, Shuffle, Fine-tune and Remove are the suite's Orbit chips
// (SDK chipStyles: slanted ends since 0.266.0), the same as Podcasts' chips.
// Taking a record off is an ordinary action, so it is not red (BRANDING.md →
// Chips). The faint ones are the ends of the shelf, where a move does nothing.
const CHIP = 'u-chip disabled:opacity-40'
installChipStyles()

// The Jukebox tab: shelves you fill yourself, each one a playlist of songs
// standing as 45s (James, 2026-09-11: "a jukebox tab that has a jukebox view
// and an empty shelf with a (+) button for people to add a record — essentially
// a styled playlist — when they add to one shelf then add an additional empty
// shelf below it"). The rules for shelves are `lib/shelves.ts`.

/** The + tile at the end of every shelf. */
const PLUS = { plus: true } as const
type Slot = Track | typeof PLUS
const isPlus = (slot: Slot): slot is typeof PLUS => slot === PLUS

/** More than a phone's worth of songs in the picker before searching narrows it. */
const PICKER_CAP = 300

export default function JukeboxShelves() {
  const t = useT()
  const shelves = useShelvesStore((s) => s.shelves)
  const tracks = useLibraryStore((s) => s.tracks)
  const albums = useLibraryStore((s) => s.albums)
  const byId = useMemo(() => new Map(tracks.map((track) => [track.id, track])), [tracks])
  const albumOf = useMemo(() => {
    const map = new Map(albums.map((a) => [a.id, a]))
    return (track: Track) => map.get(track.albumId)
  }, [albums])
  // The shelf's place, not its name: an unnamed shelf's "Shelf N" is written
  // at display time, so the picker's heading follows a language switch.
  const [picking, setPicking] = useState<{ shelfId: string; index: number } | null>(null)
  const showMostPlayed = useSettingsStore((s) => s.mostPlayedShelf)
  const showRequests = useSettingsStore((s) => s.requestsShelf)
  const setSetting = useSettingsStore((s) => s.set)
  const [removed, setRemoved] = useState(false)
  useEffect(() => {
    if (!removed) return
    const timer = window.setTimeout(() => setRemoved(false), 5000)
    return () => window.clearTimeout(timer)
  }, [removed])
  const starterId = starterShelfId()
  // Hits, above everything (James, 2026-10-28) — not for the example's
  // made-up songs, whether tried or loaded.
  const showHits = useSettingsStore((s) => s.hitsShelf) && !barsHits()
  const exampleOnly = useLibraryStore((s) => s.trying || (s.roots.length > 0 && s.roots.every((r) => r.id === EXAMPLE_ROOT_ID)))
  const [hitsRemoved, setHitsRemoved] = useState(false)
  useEffect(() => {
    if (!hitsRemoved) return
    const timer = window.setTimeout(() => setHitsRemoved(false), 5000)
    return () => window.clearTimeout(timer)
  }, [hitsRemoved])

  // The shelves as drawn: a song no longer in the library is left off, not
  // shown as a blank, and a shelf left with NONE of its songs is not drawn, so
  // there is only ever the one empty shelf at the end (James, 2026-09-27: "If
  // there's two empty shelves then delete and only show one shelf"). Its songs
  // went with a library that was cleared or re-imported under new ids. It stays
  // stored, so it comes back if they do.
  const drawn = shelvesToShow(shelves)
    .map((shelf) => ({ shelf, songs: shelf.trackIds.map((id) => byId.get(id)).filter((track): track is Track => track !== undefined) }))
    .filter(({ shelf, songs }) => shelf.id === NEW_SHELF || songs.length > 0)
  // Select several shelves, then delete them (`lib/selectSeveral.ts`): your
  // own shelves on the website — not Hits or Most played, which go with their
  // own Remove, not the empty one at the end, and not in the phone screens.
  // A shelf goes as it does when its last record is taken off; the songs stay.
  const ticking = selectSeveral()
  const removeShelves = useShelvesStore((s) => s.removeShelves)
  const sel = useSelection(ticking ? drawn.filter(({ shelf }) => shelf.id !== NEW_SHELF).map(({ shelf }) => shelf.id) : [])

  return (
    <div className="space-y-12">
      {exampleOnly ? null : showHits ? (
        <HitsShelf tracks={tracks} albumOf={albumOf} onRemove={() => { setSetting('hitsShelf', false); setHitsRemoved(true) }} />
      ) : hitsRemoved ? (
        <p role="status" className="text-center text-[13px] text-slate-500 dark:text-slate-400">{t('shelves.hits_removed')}</p>
      ) : null}
      {showMostPlayed ? (
        <MostPlayedShelf byId={byId} albumOf={albumOf} onRemove={() => { setSetting('mostPlayedShelf', false); setRemoved(true) }} />
      ) : removed ? (
        <p role="status" className="text-center text-[13px] text-slate-500 dark:text-slate-400">{t('shelves.most_played_removed')}</p>
      ) : null}
      {shelves.length === 0 && (
        <p className="text-center text-[13px] text-slate-500 dark:text-slate-400">
          {t('shelves.jukebox_intro')}
        </p>
      )}
      {ticking && (
        <SelectionBar
          sel={sel}
          noun={{ one: t('shelves.noun_shelf'), other: t('shelves.noun_shelves') }}
          onDelete={removeShelves}
          confirm={(_, n) => askFirst(t.plural('shelves.delete_shelves', n), undefined, t('common.delete'))}
        />
      )}
      {drawn.map(({ shelf, songs }, i, all) => {
        const name = shelfName(shelf, i)
        // ⚠️ The empty shelf at the end is a single row once there is a full
        // shelf above it (James, 2026-09-28, from the UX review): a whole
        // record's height of dashed circle under every jukebox pushed
        // Requests off the screen. The first shelf keeps the big + — it is
        // the whole of the tab until something is on it.
        if (shelf.id === NEW_SHELF && all.length > 1) {
          return (
            <button
              key={shelf.id}
              type="button"
              onClick={() => setPicking({ shelfId: shelf.id, index: i })}
              // The empty shelf, nothing on it yet: on the website the suite's
              // Viewfinder box with nothing in frame (BRANDING.md → Boxes, D),
              // all four corners muted and no dashed outline. The phone
              // screens keep their dashed row.
              className={`flex w-full items-center justify-center gap-2 py-3.5 text-[14px] font-medium text-slate-600 transition hover:text-orange-700 dark:text-slate-300 dark:hover:text-orange-400 ${
                ticking
                  ? 'u-box u-box--frame u-box--empty u-box--row'
                  : 'rounded-2xl border-2 border-dashed border-slate-300 hover:border-orange-400 dark:border-slate-700 dark:hover:border-orange-600'
              }`}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                <path d="M12 5v14M5 12h14" />
              </svg>
              {t('shelves.start_another_shelf')}
            </button>
          )
        }
        return (
          <div key={shelf.id}>
            <JukeboxShelfRow
              shelfId={shelf.id}
              name={name}
              named={shelf.id !== NEW_SHELF}
              songs={songs}
              albumOf={albumOf}
              onAdd={() => setPicking({ shelfId: shelf.id, index: i })}
              ticked={ticking && shelf.id !== NEW_SHELF ? { on: sel.has(shelf.id), toggle: () => sel.toggle(shelf.id) } : undefined}
              tickSongs={ticking}
            />
            {/* The shelf the app filled to show what a shelf is says so. */}
            {shelf.id === starterId && (
              <p className="mt-2 text-center text-[13px] text-slate-500 dark:text-slate-400">{t('shelves.starter_hint')}</p>
            )}
          </div>
        )
      })}
      {/* Music to get, ticked off when the library has it (James, 2026-09-26).
          Hidden until turned on in Tune (James, 2026-12-18). */}
      {showRequests && <Requests />}
      {picking && (
        <SongPicker
          shelfId={picking.shelfId}
          name={shelfName(shelves.find((s) => s.id === picking.shelfId) ?? { id: picking.shelfId, trackIds: [] }, picking.index)}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  )
}

/**
 * The shelf that fills itself: the songs played most, from `lib/playCounts`
 * (James, 2026-10-11). Not edited by hand — no +, no Fine-tune, no new name —
 * and removed with its own button; Tune this app ▸ Your library brings it back.
 */
function MostPlayedShelf({ byId, albumOf, onRemove }: { byId: ReadonlyMap<string, Track>; albumOf(t: Track): Album | undefined; onRemove(): void }) {
  const t = useT()
  const counts = usePlayCounts((s) => s.counts)
  const songs = useMemo(() => mostPlayed(counts, byId), [counts, byId])
  const playTracks = usePlayerStore((s) => s.playTracks)
  const shuffle = usePlayerStore((s) => s.shuffle)
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle)
  const name = t('shelves.most_played')
  const pill = CHIP
  const askThenRemove = async () => {
    // Asked first (James, 2026-12-06). "No thanks" on the Hits offer is not.
    if (await askFirst(t('shelves.remove_shelf_ask', { name }), t('shelves.remove_shelf_back'), t('shelves.most_played_remove'), false)) onRemove()
  }
  const remove = (
    <button type="button" onClick={askThenRemove} aria-label={t('shelves.most_played_remove_label')} className={pill}>
      {t('shelves.most_played_remove')}
    </button>
  )
  // Nothing at all until a song has been played twice (James, 2026-10-11).
  if (songs.length === 0) return null
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">
          {name}
          <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">{t.plural('common.songs', songs.length)}</span>
        </p>
        {remove}
      </div>
      <ShelfRow<Track>
        items={songs}
        label={name}
        size="record"
        verb="play_from"
        keyOf={(s) => s.id}
        nameOf={(s) => s.title}
        artOf={(s) => albumOf(s)}
        render={(s) => <SleeveRecord album={albumOf(s)} grooves={grooveRings(s.durationSec)} />}
        open={(_, i) => playTracks(songs, i)}
        caption={(s) => ({
          title: s.title,
          detail: `${s.artist ?? s.albumArtist ?? t('common.unknown_artist')} · ${t.plural('shelves.played_times', counts[s.id]?.n ?? 0)}`,
        })}
      />
      {/* Under the records, centred (James, 2026-12-06), not by the name. In
          the SDK's chip group (`.u-chips`), whose slanted neighbours sit 4px
          apart along the slant (James, 2026-12-17: "Shelves decrease space
          between the chips"); a plain gap left 18px between their faces. */}
      <div className="u-chips mt-3 justify-center">
            <button type="button" onClick={() => playTracks(songs, 0)} className={pill}>
              ▶ {t('common.play')}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!shuffle) toggleShuffle()
                playTracks(songs, Math.floor(Math.random() * songs.length))
              }}
              className={pill}
            >
              <ShuffleGlyph />
              {t('common.shuffle')}
            </button>
      </div>
    </div>
  )
}

/**
 * The shelf of the library's biggest songs in the world — plays on
 * ListenBrainz, ratings on MusicBrainz, awards on Wikidata (`lib/hits.ts`,
 * James, 2026-10-28). Off until it is turned on, here or in Tune this app:
 * until then it is a card saying what turning it on sends.
 */
function HitsShelf({ tracks, albumOf, onRemove }: { tracks: readonly Track[]; albumOf(t: Track): Album | undefined; onRemove(): void }) {
  const t = useT()
  const online = useSettingsStore((s) => s.hitsOnline)
  const deepOn = useSettingsStore((s) => s.hitsDeep)
  const setSetting = useSettingsStore((s) => s.set)
  const records = useHitsStore((s) => s.records)
  const busy = useHitsStore((s) => s.busy)
  const paused = useHitsStore((s) => s.paused)
  const setPaused = useHitsStore((s) => s.setPaused)
  const songs = useMemo(() => rankHits(records, tracks), [records, tracks])
  const progress = useMemo(() => activeProgress(records, tracks, deepOn), [records, tracks, deepOn])
  // Plays done, ratings and awards not asked for yet, and songs that would get them.
  const offerDeep = useMemo(() => {
    if (deepOn) return false
    const plays = hitsProgress(records, tracks)
    return plays.done >= plays.total && deepProgress(records, tracks).total > 0
  }, [records, tracks, deepOn])
  const compact = useMemo(() => new Intl.NumberFormat(t.locale, { notation: 'compact', maximumFractionDigits: 1 }), [t.locale])
  const playTracks = usePlayerStore((s) => s.playTracks)
  const shuffle = usePlayerStore((s) => s.shuffle)
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle)
  const name = t('shelves.hits')
  const pill = CHIP
  const askThenRemove = async () => {
    // Asked first (James, 2026-12-06). "No thanks" on the Hits offer is not.
    if (await askFirst(t('shelves.remove_shelf_ask', { name }), t('shelves.remove_shelf_back'), t('shelves.most_played_remove'), false)) onRemove()
  }
  const remove = (
    <button type="button" onClick={askThenRemove} aria-label={t('shelves.hits_remove_label')} className={pill}>
      {t('shelves.most_played_remove')}
    </button>
  )

  if (!online) {
    return (
      <div className="rounded-2xl border border-slate-200 px-5 py-4 dark:border-slate-800">
        <p className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">{name}</p>
        <p className="mt-1 text-[13px] text-slate-600 dark:text-slate-300">{t('shelves.hits_offer')}</p>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSetting('hitsOnline', true)}
            className="inline-flex items-center rounded-full bg-orange-600 px-3.5 py-1 text-[12.5px] font-semibold text-white transition hover:bg-orange-700"
          >
            {t('shelves.hits_turn_on')}
          </button>
          <button type="button" onClick={onRemove} aria-label={t('shelves.hits_remove_label')} className={pill}>
            {t('shelves.hits_no_thanks')}
          </button>
        </div>
      </div>
    )
  }

  // With its Pause, or Resume once paused (James, 2026-10-30). Plays first,
  // then ratings and awards once asked for (James, 2026-11-01).
  const counts = { done: t.num(progress.done), total: t.num(progress.total) }
  const status = progress.deep
    ? t(paused ? 'shelves.hits_deep_paused' : 'shelves.hits_deep_looking', counts)
    : t(paused ? 'shelves.hits_paused' : 'shelves.hits_looking_up', counts)
  const looking = (busy || paused) && progress.done < progress.total ? (
    <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
      <p role="status" className="text-[12.5px] text-slate-500 dark:text-slate-400">
        {status}
      </p>
      <button
        type="button"
        onClick={() => setPaused(!paused)}
        aria-label={paused ? t('shelves.hits_resume_label') : t('shelves.hits_pause_label')}
        className="text-[12.5px] font-medium text-orange-700 underline-offset-2 hover:underline dark:text-orange-400"
      >
        {paused ? t('shelves.hits_resume') : t('common.pause')}
      </button>
    </div>
  ) : null
  const offer = !looking && offerDeep && (
    <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
      <button type="button" onClick={() => setSetting('hitsDeep', true)} className={pill}>
        {t('shelves.hits_add_deep')}
      </button>
      <p className="text-[12px] text-slate-500 dark:text-slate-400">{t('shelves.hits_add_deep_hint')}</p>
    </div>
  )
  if (songs.length === 0) {
    return (
      <div>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">{name}</p>
          {remove}
        </div>
        {looking || <p className="text-[12.5px] text-slate-500 dark:text-slate-400">{t('shelves.hits_none_yet')}</p>}
        {offer}
      </div>
    )
  }
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">
          {name}
          <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">{t.plural('common.songs', songs.length)}</span>
        </p>
        {remove}
      </div>
      {looking}
      {offer}
      <ShelfRow<Track>
        items={songs}
        label={name}
        size="record"
        verb="play_from"
        keyOf={(s) => s.id}
        nameOf={(s) => s.title}
        artOf={(s) => albumOf(s)}
        render={(s) => <SleeveRecord album={albumOf(s)} grooves={grooveRings(s.durationSec)} />}
        open={(_, i) => playTracks(songs, i)}
        caption={(s) => {
          const r = records.get(s.id)
          const facts = [
            s.artist ?? s.albumArtist ?? t('common.unknown_artist'),
            ...(r?.listens ? [t.plural('shelves.hits_plays', r.listens, { count: compact.format(r.listens) })] : []),
            ...(r?.rating != null && (r.votes ?? 0) >= RATING_MIN_VOTES ? [`★ ${t.num(Math.round(r.rating * 10) / 10)}`] : []),
            ...(r?.awards ? [t.plural('shelves.hits_awards', r.awards)] : []),
          ]
          return { title: s.title, detail: facts.join(' · ') }
        }}
      />
      {/* Under the records, centred (James, 2026-12-06), not by the name. */}
      <div className="u-chips mt-3 justify-center">
            <button type="button" onClick={() => playTracks(songs, 0)} className={pill}>
              ▶ {t('common.play')}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!shuffle) toggleShuffle()
                playTracks(songs, Math.floor(Math.random() * songs.length))
              }}
              className={pill}
            >
              <ShuffleGlyph />
              {t('common.shuffle')}
            </button>
      </div>
      <p className="mt-2 text-center text-[12px] text-slate-500 dark:text-slate-400">{t('shelves.hits_credit')}</p>
    </div>
  )
}

function JukeboxShelfRow({
  shelfId, name, named, songs, albumOf, onAdd, ticked, tickSongs = false,
}: {
  shelfId: string
  name: string
  named: boolean
  songs: Track[]
  albumOf(t: Track): Album | undefined
  onAdd(): void
  /** The shelf's own tick box, for deleting several shelves (`lib/selectSeveral.ts`). */
  ticked?: { on: boolean; toggle(): void }
  /** Fine-tune lists the songs with tick boxes, to take several off at once — the website only. */
  tickSongs?: boolean
}) {
  const t = useT()
  const toggle = useShelvesStore((s) => s.toggle)
  const rename = useShelvesStore((s) => s.rename)
  const move = useShelvesStore((s) => s.move)
  /** Editing: the record picked to move or take off. */
  const [picked, setPicked] = useState<string | null>(null)
  /** Renaming: the name being typed. */
  const [draft, setDraft] = useState<string | null>(null)
  const playTracks = usePlayerStore((s) => s.playTracks)
  const shuffle = usePlayerStore((s) => s.shuffle)
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle)
  const [editing, setEditing] = useState(false)
  const shelfPlayLearnt = useSettingsStore((s) => s.tipsSeen.includes('shelfPlay'))
  const slots: Slot[] = [...songs, PLUS]
  // Fine-tune on the website: tick several of the shelf's songs, then take them
  // off together, each the way Take off does (`toggle`). They stay in the
  // library. Only songs still on the shelf are toggled: toggling one that is
  // not on it would put it back, and on a shelf that has gone would start a
  // new one.
  const songSel = useSelection(editing && tickSongs ? songs.map((s) => s.id) : [])
  const takeOffTicked = (ids: string[]) => {
    for (const id of ids) {
      if (useShelvesStore.getState().shelves.find((s) => s.id === shelfId)?.trackIds.includes(id)) toggle(shelfId, id)
    }
    if (picked && ids.includes(picked)) setPicked(null)
  }
  const pill = CHIP

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        {/* The name: tap it to call the shelf something (James, 2026-09-11). */}
        {draft !== null ? (
          <input
            autoFocus
            value={draft}
            maxLength={NAME_MAX}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              rename(shelfId, draft)
              setDraft(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') setDraft(null)
            }}
            aria-label={t('shelves.name_for_shelf', { name })}
            className="min-w-0 flex-1 rounded-lg border border-orange-400 bg-white px-2.5 py-1 text-[14px] font-semibold text-slate-900 focus:outline-none dark:bg-slate-900 dark:text-slate-100"
          />
        ) : (
          <p className="flex min-w-0 items-center gap-2 text-[14px] font-semibold text-slate-900 dark:text-slate-100">
            {ticked && <SelectCheckbox checked={ticked.on} onChange={ticked.toggle} label={t('library.select_item', { name })} />}
            <span className="min-w-0">
            {named ? (
              <button type="button" onClick={() => setDraft(name)} title={t('shelves.tap_to_rename')} className="inline-flex items-center gap-1.5 hover:text-orange-700 dark:hover:text-orange-400">
                {name}
                <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 text-slate-400" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M12.5 4.5l3 3L7 16H4v-3z" />
                </svg>
              </button>
            ) : (
              name
            )}
            <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">{songs.length > 0 ? t.plural('common.songs', songs.length) : t('shelves.shelf_empty')}</span>
            </span>
          </p>
        )}
      </div>
      <ShelfRow<Slot>
        items={slots}
        label={name}
        size="record"
        verb={editing ? 'pick' : 'play_from'}
        keyOf={(s) => (isPlus(s) ? 'plus' : s.id)}
        nameOf={(s) => (isPlus(s) ? name : s.title)}
        labelOf={(s) => (isPlus(s) ? t('shelves.add_song_to_shelf', { name }) : undefined)}
        artOf={(s) => (isPlus(s) ? undefined : albumOf(s))}
        render={(s) =>
          isPlus(s) ? (
            <span className="flex aspect-square w-full items-center justify-center rounded-full border-2 border-dashed border-slate-300 bg-white/40 text-slate-400 dark:border-slate-600 dark:bg-slate-900/30 dark:text-slate-500">
              <svg viewBox="0 0 24 24" className="h-1/3 w-1/3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                <path d="M12 5v14M5 12h14" />
              </svg>
            </span>
          ) : (
            <span className={`relative block rounded-md ${editing && picked === s.id ? 'ring-4 ring-orange-500 ring-offset-2 ring-offset-slate-50 dark:ring-offset-slate-950' : ''}`}>
              <SleeveRecord album={albumOf(s)} grooves={grooveRings(s.durationSec)} />
            </span>
          )
        }
        // The + tile, and every record while taking them off, act on the first tap.
        direct={(s) => isPlus(s) || editing}
        open={(s, i) => {
          if (isPlus(s)) onAdd()
          else if (editing) setPicked((p) => (p === s.id ? null : s.id))
          else {
            markTipSeen('shelfPlay')
            playTracks(songs, i)
          }
        }}
        caption={(s) => {
          if (isPlus(s)) {
            return { title: songs.length > 0 ? t('shelves.add_another_song') : t('shelves.an_empty_shelf'), detail: t('shelves.tap_plus_to_add') }
          }
          // The how-to goes once a shelf has been played from (`TipId`);
          // Edit's stays, since it is a different mode's instructions.
          const artist = s.artist ?? s.albumArtist ?? t('common.unknown_artist')
          return {
            title: s.title,
            detail: editing
              ? t('shelves.record_caption_editing', { artist })
              : shelfPlayLearnt ? artist : t('shelves.record_caption_hint', { artist }),
          }
        }}
      />
      {songs.length > 0 && (
        // Under the records, centred (James, 2026-12-06), not by the name.
        <div className="u-chips mt-3 justify-center">
          <button type="button" onClick={() => playTracks(songs, 0)} className={pill}>
            ▶ {t('common.play')}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!shuffle) toggleShuffle()
              playTracks(songs, Math.floor(Math.random() * songs.length))
            }}
            className={pill}
          >
            <ShuffleGlyph />
            {t('common.shuffle')}
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing((e) => !e)
              setPicked(null)
            }}
            aria-pressed={editing}
            className={pill}
          >
            {editing ? t('common.done') : t('shelves.fine_tune')}
          </button>
        </div>
      )}
      {editing && picked && (
        // Move the picked record along the shelf, or take it off.
        <div className="u-chips mt-3 justify-center">
          <button type="button" onClick={() => move(shelfId, picked, -1)} className={pill} disabled={songs[0]?.id === picked}>
            {t('shelves.move_left')}
          </button>
          <button type="button" onClick={() => move(shelfId, picked, 1)} className={pill} disabled={songs[songs.length - 1]?.id === picked}>
            {t('shelves.move_right')}
          </button>
          <button
            type="button"
            onClick={() => {
              toggle(shelfId, picked)
              setPicked(null)
            }}
            className={CHIP}
          >
            {t('shelves.take_off')}
          </button>
        </div>
      )}
      {editing && tickSongs && songs.length > 0 && (
        // The shelf's songs as a list, each with its tick box, so several come
        // off at once — a row of records is no place for tick boxes.
        <div className="mx-auto mt-4 max-w-xl">
          <SelectionBar
            sel={songSel}
            // Remove selected: the songs leave the shelf, not the library (SDK 0.228.0).
            action="remove"
            noun={{ one: t('library.noun_song'), other: t('library.noun_songs') }}
            onDelete={takeOffTicked}
            confirm={(_, n) => askFirst(t.plural('shelves.take_off_songs', n, { name }), undefined, t('shelves.take_off'), false)}
            className="mb-1"
          />
          <ul aria-label={t('shelves.songs_on_named', { name })} className="divide-y divide-slate-200 dark:divide-slate-800">
            {songs.map((song) => (
              <li key={song.id}>
                <label className="flex cursor-pointer items-center gap-3 py-2">
                  <SelectCheckbox checked={songSel.has(song.id)} onChange={() => songSel.toggle(song.id)} label={t('library.select_item', { name: song.title })} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] text-slate-900 dark:text-slate-100">{song.title}</span>
                    <span className="block truncate text-[12px] text-slate-500 dark:text-slate-400">
                      {song.artist ?? song.albumArtist ?? t('common.unknown_artist')}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** Choose the songs for a shelf: tap to put one on, tap again to take it off. */
function SongPicker({ shelfId, name, onClose }: { shelfId: string; name: string; onClose(): void }) {
  const t = useT()
  const dialogRef = useDialogFocus()
  const tracks = useLibraryStore((s) => s.tracks)
  const shelves = useShelvesStore((s) => s.shelves)
  const toggle = useShelvesStore((s) => s.toggle)
  // The empty shelf becomes a real one on its first song; the rest go on that.
  const [target, setTarget] = useState(shelfId)
  const [query, setQuery] = useState('')
  const onShelf = new Set(shelves.find((s) => s.id === target)?.trackIds ?? [])
  const found = useMemo(
    () => [...matchTracks(tracks, query)].sort((a, b) => compareNameNumeric(a.title, b.title)),
    [tracks, query],
  )
  const shown = found.slice(0, PICKER_CAP)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      role="dialog"
      ref={dialogRef}
      tabIndex={-1}
      aria-modal="true"
      aria-label={t('shelves.add_songs_to', { name })}
      className="outline-none fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 sm:items-center"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <p className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">{t('shelves.add_songs_to', { name })}</p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-gradient-to-br from-[#FE8C01] to-[#E05504] px-4 py-1 text-[13px] font-semibold text-white shadow-sm"
          >
            {t('common.done')}
          </button>
        </div>
        <div className="px-4 py-2.5">
          <span className="u-field u-field--sm">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('shelves.search_your_songs')}
              aria-label={t('shelves.search_your_songs')}
              className="min-w-0"
            />
          </span>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {shown.map((track) => {
            const on = onShelf.has(track.id)
            return (
              <li key={track.id}>
                <button
                  type="button"
                  onClick={() => setTarget(toggle(target, track.id))}
                  aria-pressed={on}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] text-slate-900 dark:text-slate-100">{track.title}</span>
                    <span className="block truncate text-[12px] text-slate-500 dark:text-slate-400">
                      {[track.artist ?? track.albumArtist, track.album].filter(Boolean).join(' — ')}
                    </span>
                  </span>
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[14px] ${
                      on ? 'bg-orange-500 text-white' : 'border border-slate-300 text-slate-500 dark:border-slate-600 dark:text-slate-400'
                    }`}
                    aria-hidden
                  >
                    {on ? '✓' : '+'}
                  </span>
                </button>
              </li>
            )
          })}
          {found.length > shown.length && (
            <li className="px-2 py-3 text-center text-[12px] text-slate-500 dark:text-slate-400">
              {t.plural('shelves.picker_more', found.length - shown.length)}
            </li>
          )}
        </ul>
      </div>
    </div>
  )
}
