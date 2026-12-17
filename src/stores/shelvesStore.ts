import { create } from 'zustand'
import { useLibraryStore, wholeLibrary } from './libraryStore'
import { haptic } from '../lib/haptics'
import { addToShelf, moveOnShelf, parseShelves, renameShelf, retireStarter, starterPicks, toggleOnShelf, type JukeboxShelf } from '../lib/shelves'
import { mostPlayed, usePlayCounts } from '../lib/playCounts'
import { exampleLovedIds, isExampleTrack } from '../lib/exampleLibrary'
import { useSettingsStore } from './settingsStore'
import { getT } from '../i18n/runtime.ts'
import type { Album, Track } from '../lib/types'

// The Jukebox tab's shelves, kept on the device — see `lib/shelves.ts`.

const KEY = 'jukebox:shelves'

function read(): JukeboxShelf[] {
  try {
    return parseShelves(JSON.parse(localStorage.getItem(KEY) ?? '[]'))
  } catch {
    return []
  }
}

function persist(shelves: JukeboxShelf[]): void {
  // ⚠️ Not while the example library is being TRIED: its shelves are the
  // demo's, kept for as long as the trial lasts, and the saved ones are the
  // real library's — see the note at the foot of this file.
  if (useLibraryStore.getState().trying) return
  try {
    localStorage.setItem(KEY, JSON.stringify(shelves))
  } catch { /* storage full or off — the shelves last until the app closes */ }
}

const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

interface ShelvesState {
  shelves: JukeboxShelf[]
  /** On if it is off, off if it is on. Returns the shelf it went to (a new one for the empty shelf). */
  toggle(shelfId: string, trackId: string): string
  /** Several on at once, skipping any already there. Returns the shelf they went to. */
  add(shelfId: string, trackIds: readonly string[]): string
  rename(shelfId: string, name: string): void
  move(shelfId: string, trackId: string, delta: -1 | 1): void
  /**
   * These shelves gone, as emptying them does (the website's Delete selected on
   * the Jukebox tab). The songs on them stay in the library; only the shelves go.
   */
  removeShelves(shelfIds: readonly string[]): void
  /** The whole set at once — a restore from a backup, already merged (`lib/backup.ts`). */
  replaceAll(shelves: JukeboxShelf[]): void
  /** ♥: on the Loved shelf if it isn't, off if it is. Returns whether it is loved now. */
  toggleLoved(trackId: string): boolean
}

/**
 * The Loved shelf (James, 2026-11-02: "In the reveal menu need an option to ♥
 * a song"): an ordinary shelf with a fixed id, so it survives a backup and a
 * restore as itself (`lib/backup.ts` keeps ids), and the ♥ finds it again after
 * you rename it or move songs about on it. Made by the first ♥, named in the
 * language of that moment like the starter shelf; emptied, it goes like any
 * shelf, and the next ♥ makes it again.
 */
export const LOVED_SHELF = 'loved'

/** Whether this song is on the Loved shelf. */
export function useLoved(trackId: string | undefined): boolean {
  return useShelvesStore((s) => !!trackId && !!s.shelves.find((shelf) => shelf.id === LOVED_SHELF)?.trackIds.includes(trackId))
}

export const useShelvesStore = create<ShelvesState>((set, get) => ({
  // A store first opened mid-trial starts on the demo's (empty) shelves too.
  shelves: useLibraryStore.getState().trying ? [] : read(),
  toggle(shelfId, trackId) {
    keepStarter(shelfId)
    const result = toggleOnShelf(get().shelves, shelfId, trackId, newId())
    if (result.shelves.find((s) => s.id === result.shelfId)?.trackIds.includes(trackId)) haptic('thunk')
    set({ shelves: result.shelves })
    persist(result.shelves)
    return result.shelfId
  },
  add(shelfId, trackIds) {
    keepStarter(shelfId)
    const result = addToShelf(get().shelves, shelfId, trackIds, newId())
    // A record set down on a shelf — see `lib/haptics.ts`.
    if (trackIds.length > 0) haptic('thunk')
    set({ shelves: result.shelves })
    persist(result.shelves)
    return result.shelfId
  },
  rename(shelfId, name) {
    keepStarter(shelfId)
    const shelves = renameShelf(get().shelves, shelfId, name)
    set({ shelves })
    persist(shelves)
  },
  move(shelfId, trackId, delta) {
    keepStarter(shelfId)
    const shelves = moveOnShelf(get().shelves, shelfId, trackId, delta)
    set({ shelves })
    persist(shelves)
  },
  removeShelves(shelfIds) {
    const gone = new Set(shelfIds)
    const shelves = get().shelves.filter((s) => !gone.has(s.id))
    if (shelves.length === get().shelves.length) return
    set({ shelves })
    persist(shelves)
  },
  replaceAll(shelves) {
    set({ shelves })
    persist(shelves)
  },
  toggleLoved(trackId) {
    const shelves = get().shelves
    const loved = shelves.find((s) => s.id === LOVED_SHELF)
    let next: JukeboxShelf[]
    let now: boolean
    if (!loved) {
      next = [...shelves, { id: LOVED_SHELF, trackIds: [trackId], name: getT()('shelves.loved_name') }]
      now = true
    } else {
      now = !loved.trackIds.includes(trackId)
      next = toggleOnShelf(shelves, LOVED_SHELF, trackId, LOVED_SHELF).shelves
    }
    if (now) haptic('thunk')
    set({ shelves: next })
    persist(next)
    return now
  },
}))

// A shelf none of whose songs is in the library any more goes (James,
// 2026-09-27: "If there's two empty shelves then delete and only show one
// shelf"). Its songs went with a library that was cleared or re-imported under
// new ids, so it can never fill again. Only once the library is READY and has
// songs: while it loads, or with nothing in it, every shelf looks like that.
//
// ⚠️ AND NEVER DURING A TRIAL OF THE EXAMPLE LIBRARY (`libraryStore.tryExample`).
// That swaps the library for the demo's, none of whose songs is on any of your
// shelves — so to this rule every shelf you had "can never fill again", and
// the first thing trying the example did was delete them all, for good. The
// trial gets shelves of its own instead: empty, kept in memory, gone when it
// ends; yours are set aside and put back untouched. Since 2026-12-17 they
// are not empty: the same two a first launch of the example has (a few to
// start with, and Loved), so the trial shows what shelves are for.
let realShelves: JukeboxShelf[] | null = null
useLibraryStore.subscribe((now, before) => {
  if (now.trying !== before.trying) {
    if (now.trying) {
      realShelves = useShelvesStore.getState().shelves
      useShelvesStore.setState({ shelves: trialShelves(now.tracks, now.albums) })
    } else {
      // Set aside by the transition above — or, for a store first opened
      // mid-trial, never taken out of storage in the first place.
      useShelvesStore.setState({ shelves: realShelves ?? read() })
      realShelves = null
    }
    return
  }
  if (now.trying) return
  if (now.status !== 'ready' || now.tracks.length === 0) return
  if (before.status === 'ready' && now.tracks === before.tracks) return
  // The WHOLE catalogue: a shelf of songs removed from Jukebox (`lib/hidden.ts`)
  // is only out of sight, and must still be there when they are put back.
  const have = new Set(wholeLibrary().tracks.map((t) => t.id))
  const { shelves } = useShelvesStore.getState()
  const kept = shelves.filter((s) => s.trackIds.some((id) => have.has(id)))
  if (kept.length !== shelves.length) {
    // The starter shelf going with its library (the example swapped for your
    // own music) is not you deleting it: the new library gets one of its own.
    const starter = starterShelfId()
    if (starter && !kept.some((s) => s.id === starter)) {
      try { localStorage.removeItem(STARTER_KEY) } catch { /* ignore */ }
    }
    useShelvesStore.setState({ shelves: kept })
    persist(kept)
  }
  // After the sweep, so shelves that just went don't count as yours.
  seedStarterShelf(now.tracks, now.albums)
  retireStarterShelf(now.tracks)
  // ⚠️ AFTER the starter shelf, never before: `seedStarterShelf` takes any
  // shelf already there as "you have shelves" and stops for good.
  seedExampleLoved(now.tracks)
})

/** The shelves a trial of the example library opens with, in memory only. */
function trialShelves(tracks: readonly Track[], albums: readonly Album[]): JukeboxShelf[] {
  const t = getT()
  const out: JukeboxShelf[] = []
  const picks = starterPicks(tracks, albums)
  if (picks.length > 0) out.push({ id: newId(), trackIds: picks, name: t('shelves.starter_name') })
  const loved = exampleLovedIds(tracks)
  if (loved.length > 0) out.push({ id: LOVED_SHELF, trackIds: loved, name: t('shelves.loved_name') })
  return out
}

// ⚠️ THE EXAMPLE LIBRARY ARRIVES WITH SONGS ALREADY LOVED (James, 2026-12-17:
// "some shelves already completed"), as it arrives with plays counted, so the
// Loved shelf and the lit ♥ are there to see. Once per load of the example:
// remembered, so un-loving them all doesn't bring them back at the next
// launch, and forgotten once the example has gone, so loading it again does.
// Your own music never gets any: the ids are the example's songs, and the
// shelf goes in the sweep above with the example.
const EXAMPLE_LOVED_KEY = 'jukebox:example-loved'
function seedExampleLoved(tracks: readonly Track[]): void {
  const hasExample = tracks.some(isExampleTrack)
  try {
    if (!hasExample) {
      localStorage.removeItem(EXAMPLE_LOVED_KEY)
      return
    }
    if (localStorage.getItem(EXAMPLE_LOVED_KEY)) return
  } catch {
    return
  }
  const { shelves } = useShelvesStore.getState()
  const ids = exampleLovedIds(tracks)
  if (ids.length > 0 && !shelves.some((s) => s.id === LOVED_SHELF)) {
    const next = [...shelves, { id: LOVED_SHELF, trackIds: ids, name: getT()('shelves.loved_name') }]
    useShelvesStore.setState({ shelves: next })
    persist(next)
  }
  try { localStorage.setItem(EXAMPLE_LOVED_KEY, '1') } catch { /* ignore */ }
}

// ⚠️ ONE SHELF ALREADY FILLED (James, 2026-10-11: "I would like one shelf to
// already have a few tracks on it to show the purpose of the shelves", then
// "an example shelf of some of my music. Maybe just 1-3 random songs chosen at
// import"). When a library is ready and there are no shelves, three random
// songs from different artists go on a shelf of their own, so the page shows
// what a shelf is before anyone has made one. Remembered, so it never comes
// back after you empty or delete it — but a new library gets a new one when
// the old starter shelf went with the old library (the sweep above).
// "-v2": the first version kept the flag when the example library's starter
// shelf was swept away, so your own music never got one.
const STARTER_KEY = 'jukebox:starter-shelf-v2'
function seedStarterShelf(tracks: readonly Track[], albums: readonly Album[]): void {
  try {
    if (localStorage.getItem(STARTER_KEY)) return
  } catch {
    return
  }
  const { shelves } = useShelvesStore.getState()
  if (shelves.length > 0) {
    try { localStorage.setItem(STARTER_KEY, 'had-shelves') } catch { /* ignore */ }
    return
  }
  const picks = starterPicks(tracks, albums)
  if (picks.length === 0) return
  const starter: JukeboxShelf = { id: newId(), trackIds: picks, name: getT()('shelves.starter_name') }
  useShelvesStore.setState({ shelves: [starter] })
  persist([starter])
  // The shelf's id, so Shelves can say what a shelf is under this one (`starterShelfId`).
  try { localStorage.setItem(STARTER_KEY, starter.id) } catch { /* ignore */ }
}

// ⚠️ AND IT STEPS ASIDE ONCE MOST PLAYED HAS A SONG ON IT (James, 2026-10-30:
// "When there's something displayed in most played shelf quietly retire the a
// few to start with shelf"). By then a shelf of your own listening shows what a
// shelf is. Quietly: as the library comes ready — at launch, before the page
// has drawn it — never with a word, and never in front of you as a song counts.
// Not while Most played is hidden (nothing is displayed there), and never once
// you have made it yours (`keepStarter`): then it is just one of your shelves.
const STARTER_KEPT_KEY = 'jukebox:starter-kept'

/** Something done to the starter shelf by hand: it is yours now, and stays. */
function keepStarter(shelfId: string): void {
  if (shelfId !== starterShelfId()) return
  try { localStorage.setItem(STARTER_KEPT_KEY, '1') } catch { /* ignore */ }
}

function retireStarterShelf(tracks: readonly Track[]): void {
  const id = starterShelfId()
  if (!id || !useSettingsStore.getState().mostPlayedShelf) return
  let kept = false
  try { kept = localStorage.getItem(STARTER_KEPT_KEY) !== null } catch { return }
  // ⚠️ NOT THE EXAMPLE LIBRARY'S. It arrives with plays already counted
  // (`examplePlays`), and retiring is for good ('had-shelves' below): counted,
  // the demo would retire the starter shelf before your own music ever got one.
  const byId = new Map(tracks.filter((t) => !isExampleTrack(t)).map((t) => [t.id, t]))
  const songs = mostPlayed(usePlayCounts.getState().counts, byId).length
  const rest = retireStarter(useShelvesStore.getState().shelves, id, songs, kept, getT()('shelves.starter_name'))
  if (!rest) return
  useShelvesStore.setState({ shelves: rest })
  persist(rest)
  // Gone for good: 'had-shelves' is what stops `seedStarterShelf` making another.
  try { localStorage.setItem(STARTER_KEY, 'had-shelves') } catch { /* ignore */ }
}

/** The starter shelf's id, while there is one — Shelves puts a line under it saying what a shelf is. */
export function starterShelfId(): string | null {
  try {
    const id = localStorage.getItem(STARTER_KEY)
    return id && id !== 'had-shelves' ? id : null
  } catch {
    return null
  }
}
