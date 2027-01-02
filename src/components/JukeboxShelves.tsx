import { useEffect, useMemo, useState } from 'react'
import { SelectCheckbox, SelectionBar, installChipStyles, useSelection, useBackCloses } from '@unisim/sdk'
import { SleeveRecord } from './Record45'
import PlaylistNotice from './PlaylistNotice'
import Requests from './Requests'
import { ShelfRow } from './Shelf'
import { ShuffleGlyph } from './AlbumView'
import { useT } from '../i18n'
import { grooveRings } from '../lib/grooves'
import { matchTracks } from '../lib/search'
import { NAME_MAX, NEW_SHELF, shelfName, shelvesToShow } from '../lib/shelves'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { useShelvesStore } from '../stores/shelvesStore'
import type { JukeboxShelf } from '../lib/shelves'
import { mostPlayed, usePlayCounts } from '../lib/playCounts'
import { RATING_MIN_VOTES, rankHits } from '../lib/hits'
import { activeProgress, deepProgress, hitsProgress, useHitsStore } from '../stores/hitsStore'
import { EXAMPLE_ROOT_ID } from '../lib/exampleLibrary'
import { barsHits, isNativeShell, nativePlatform } from '../lib/nativeFile'
import { hasNativeImporter, pickTextWithNativePicker } from '../lib/nativeImport'
import { importPlaylistFile, importPlaylistText, savePlaylist } from '../lib/playlistIo'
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
        <p role="status" className="text-center text-[13px] text-slate-600 dark:text-slate-400">{t('shelves.hits_removed')}</p>
      ) : null}
      {showMostPlayed ? (
        <MostPlayedShelf byId={byId} albumOf={albumOf} onRemove={() => { setSetting('mostPlayedShelf', false); setRemoved(true) }} />
      ) : removed ? (
        <p role="status" className="text-center text-[13px] text-slate-600 dark:text-slate-400">{t('shelves.most_played_removed')}</p>
      ) : null}
      {shelves.length === 0 && (
        <p className="text-center text-[13px] text-slate-600 dark:text-slate-400">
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
            />
          </div>
        )
      })}
      <ImportPlaylist />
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
 * A playlist from another player, as a shelf (`lib/playlists.ts`). Not while
 * the example library is being tried: its shelves are not kept.
 */
function ImportPlaylist() {
  const t = useT()
  const ready = useLibraryStore((s) => s.status === 'ready' && !s.trying)
  const label = t('shelves.import_playlist')
  if (!ready) return <PlaylistNotice />
  const pick = async () => {
    // `opml` is the plugin's name for "any file", which is what an .m3u needs too.
    const file = await pickTextWithNativePicker('opml').catch(() => null)
    if (file) importPlaylistText(file.text, file.name)
  }
  return (
    <div className="!mt-6 text-center">
      <PlaylistNotice />
      {hasNativeImporter() ? (
        <button type="button" onClick={() => void pick()} className={CHIP}>{label}</button>
      ) : (
        <label className={`${CHIP} cursor-pointer focus-within:outline-2 focus-within:outline-orange-600`}>
          {label}
          <input
            type="file"
            multiple
            // Not in the Android app, whose chooser greys out endings it has no type for.
            accept={nativePlatform() === 'android' ? undefined : '.m3u,.m3u8,audio/x-mpegurl,audio/mpegurl'}
            className="sr-only"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              void (async () => {
                for (const file of files) await importPlaylistFile(file)
              })()
            }}
          />
        </label>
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
          <span className="ml-1.5 font-normal text-slate-600 dark:text-slate-400">{t.plural('common.songs', songs.length)}</span>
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
      <p role="status" className="text-[12.5px] text-slate-600 dark:text-slate-400">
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
      <p className="text-[12px] text-slate-600 dark:text-slate-400">{t('shelves.hits_add_deep_hint')}</p>
    </div>
  )
  if (songs.length === 0) {
    return (
      <div>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">{name}</p>
          {remove}
        </div>
        {looking || <p className="text-[12.5px] text-slate-600 dark:text-slate-400">{t('shelves.hits_none_yet')}</p>}
        {offer}
      </div>
    )
  }
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">
          {name}
          <span className="ml-1.5 font-normal text-slate-600 dark:text-slate-400">{t.plural('common.songs', songs.length)}</span>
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
      <p className="mt-2 text-center text-[12px] text-slate-600 dark:text-slate-400">{t('shelves.hits_credit')}</p>
    </div>
  )
}

function JukeboxShelfRow({
  shelfId, name, named, songs, albumOf, onAdd, ticked,
}: {
  shelfId: string
  name: string
  named: boolean
  songs: Track[]
  albumOf(t: Track): Album | undefined
  onAdd(): void
  /** The shelf's own tick box, for deleting several shelves (`lib/selectSeveral.ts`). */
  ticked?: { on: boolean; toggle(): void }
}) {
  const t = useT()
  const playTracks = usePlayerStore((s) => s.playTracks)
  const shuffle = usePlayerStore((s) => s.shuffle)
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle)
  const [editing, setEditing] = useState(false)
  const shelfPlayLearnt = useSettingsStore((s) => s.tipsSeen.includes('shelfPlay'))
  const slots: Slot[] = [...songs, PLUS]
  const pill = CHIP

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        {/* 14px between the tick box and the name (BRANDING.md ▸ "the tick box has room of its own"). */}
        <p className="flex min-w-0 items-center gap-3.5 text-[14px] font-semibold text-slate-900 dark:text-slate-100">
          {ticked && <SelectCheckbox checked={ticked.on} onChange={ticked.toggle} label={t('library.select_item', { name })} />}
          <span className="min-w-0">
            {name}
            <span className="ml-1.5 font-normal text-slate-600 dark:text-slate-400">{songs.length > 0 ? t.plural('common.songs', songs.length) : t('shelves.shelf_empty')}</span>
          </span>
        </p>
      </div>
      <ShelfRow<Slot>
        items={slots}
        label={name}
        size="record"
        verb="play_from"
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
            <SleeveRecord album={albumOf(s)} grooves={grooveRings(s.durationSec)} />
          )
        }
        // The + tile acts on the first tap.
        direct={(s) => isPlus(s)}
        open={(s, i) => {
          if (isPlus(s)) onAdd()
          else {
            markTipSeen('shelfPlay')
            playTracks(songs, i)
          }
        }}
        caption={(s) => {
          if (isPlus(s)) {
            return { title: songs.length > 0 ? t('shelves.add_another_song') : t('shelves.an_empty_shelf'), detail: t('shelves.tap_plus_to_add') }
          }
          // The how-to goes once a shelf has been played from (`TipId`).
          const artist = s.artist ?? s.albumArtist ?? t('common.unknown_artist')
          return { title: s.title, detail: shelfPlayLearnt ? artist : t('shelves.record_caption_hint', { artist }) }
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
          {named && (
            <button type="button" onClick={() => setEditing((e) => !e)} aria-pressed={editing} aria-expanded={editing} className={pill}>
              {t('shelves.edit')}
            </button>
          )}
        </div>
      )}
      {editing && named && <ShelfEditor shelfId={shelfId} name={name} songs={songs} onAdd={onAdd} onGone={() => setEditing(false)} />}
    </div>
  )
}

/**
 * A shelf's Edit (James, 2026-12-18: "review the UI on that page. It's quite
 * complicated. When creating or editing shelves"): everything about one shelf
 * in one list under it, in place of Fine-tune's pick-a-record-then-a-chip, the
 * pencil on the name and the paragraph under the starter shelf. The name to
 * type over, each song with up, down and take off (Undo for a slip), Add
 * songs, and Remove shelf, which takes the starter shelf away too (James, the
 * same day). Saves as it goes; Edit again closes it.
 */
function ShelfEditor({ shelfId, name, songs, onAdd, onGone }: { shelfId: string; name: string; songs: Track[]; onAdd(): void; onGone(): void }) {
  const t = useT()
  const toggle = useShelvesStore((s) => s.toggle)
  const rename = useShelvesStore((s) => s.rename)
  const move = useShelvesStore((s) => s.move)
  const removeShelves = useShelvesStore((s) => s.removeShelves)
  const replaceAll = useShelvesStore((s) => s.replaceAll)
  const [draft, setDraft] = useState(name)
  useEffect(() => setDraft(name), [name])
  // The shelves as they were before the last song came off, for Undo.
  const [undo, setUndo] = useState<{ before: JukeboxShelf[]; title: string } | null>(null)
  useEffect(() => {
    if (!undo) return
    const timer = window.setTimeout(() => setUndo(null), 6000)
    return () => window.clearTimeout(timer)
  }, [undo])
  const takeOff = (song: Track) => {
    const before = useShelvesStore.getState().shelves
    toggle(shelfId, song.id)
    setUndo({ before, title: song.title })
  }
  const removeShelf = async () => {
    if (!(await askFirst(t('shelves.remove_shelf_ask', { name }), t('shelves.remove_shelf_songs_stay'), t('shelves.remove_shelf'), false))) return
    onGone()
    removeShelves([shelfId])
  }
  const [saved, setSaved] = useState<string | null>(null)
  const save = async () => {
    try {
      const file = await savePlaylist(name, songs)
      setSaved(isNativeShell() ? t('settings.saved_native', { name: file }) : t('shelves.playlist_saved', { file }))
    } catch {
      setSaved(t('settings.something_wrong'))
    }
  }
  const row = 'flex items-center gap-1 py-1.5'
  const iconBtn = 'grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
  return (
    <div className="mx-auto mt-4 max-w-xl rounded-2xl border border-slate-200 px-4 py-3 dark:border-slate-800">
      <label className="block">
        <span className="text-[12px] font-medium text-slate-600 dark:text-slate-400">{t('shelves.shelf_name')}</span>
        <span className="u-field u-field--sm mt-1">
          <input
            value={draft}
            maxLength={NAME_MAX}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => rename(shelfId, draft)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            enterKeyHint="done"
            className="min-w-0"
          />
        </span>
      </label>
      <ul aria-label={t('shelves.songs_on_named', { name })} className="mt-2 divide-y divide-slate-200 dark:divide-slate-800">
        {songs.map((song, i) => (
          <li key={song.id} className={row}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] text-slate-900 dark:text-slate-100">{song.title}</span>
              <span className="block truncate text-[12px] text-slate-600 dark:text-slate-400">{song.artist ?? song.albumArtist ?? t('common.unknown_artist')}</span>
            </span>
            <button type="button" className={iconBtn} disabled={i === 0} onClick={() => move(shelfId, song.id, -1)} aria-label={t('shelves.move_up_named', { title: song.title })}>
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M10 15V5M5.5 9.5 10 5l4.5 4.5" /></svg>
            </button>
            <button type="button" className={iconBtn} disabled={i === songs.length - 1} onClick={() => move(shelfId, song.id, 1)} aria-label={t('shelves.move_down_named', { title: song.title })}>
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M10 5v10M5.5 10.5 10 15l4.5-4.5" /></svg>
            </button>
            <button type="button" className={iconBtn} onClick={() => takeOff(song)} aria-label={t('shelves.take_off_named', { title: song.title })}>
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M5.5 5.5l9 9M14.5 5.5l-9 9" /></svg>
            </button>
          </li>
        ))}
      </ul>
      {undo && (
        <p role="status" className="mt-1 flex items-center justify-between gap-2 text-[12.5px] text-slate-600 dark:text-slate-400">
          <span className="min-w-0 truncate">{t('shelves.taken_off', { title: undo.title })}</span>
          <button
            type="button"
            onClick={() => {
              replaceAll(undo.before)
              setUndo(null)
            }}
            className="shrink-0 font-semibold text-orange-700 dark:text-orange-400"
          >
            {t('common.undo')}
          </button>
        </p>
      )}
      <div className="u-chips mt-3">
        <button type="button" onClick={onAdd} className={CHIP}>
          + {t('shelves.add_songs')}
        </button>
        <button type="button" onClick={() => void save()} className={CHIP}>
          {t('shelves.save_playlist')}
        </button>
        <button type="button" onClick={() => void removeShelf()} className={CHIP}>
          {t('shelves.remove_shelf')}
        </button>
      </div>
      {saved && <p role="status" className="mt-2 text-[12.5px] text-slate-600 dark:text-slate-300">{saved}</p>}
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

  useBackCloses(onClose)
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
                    <span className="block truncate text-[12px] text-slate-600 dark:text-slate-400">
                      {[track.artist ?? track.albumArtist, track.album].filter(Boolean).join(' · ')}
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
            <li className="px-2 py-3 text-center text-[12px] text-slate-600 dark:text-slate-400">
              {t.plural('shelves.picker_more', found.length - shown.length)}
            </li>
          )}
        </ul>
      </div>
    </div>
  )
}
