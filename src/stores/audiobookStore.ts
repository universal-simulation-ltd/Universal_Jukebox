// The Audiobooks tab's state (phone app; James, 2026-12-18: "Jukebox - could
// we add a audiobook tab"). LibriVox's public-domain books, found through the
// Internet Archive (`lib/audiobooks/archive.ts`).
//
// The SHELF is the books someone added or started, kept on this phone under
// `SHELF_KEY`, each with its chapters, so a book carries on after a relaunch
// and offline as far as the player can. It does not follow the account yet.
//
// ⚠️ THE PLAYER IS THE PODCASTS'. A chapter plays as an episode does
// (`podcastStore.play`), so speed, the sleep timer, the lock screen and where
// you got to are the podcast player's, and its place is kept with the
// episodes'. What a book adds is ORDER: when a chapter ends the next unplayed
// one plays (`setContinuation`), without ever being put in Up Next (a book
// of 128 chapters would fill it).

import { create } from 'zustand'
import { getT } from '../i18n'
import { getJson } from '../lib/podcasts/net'
import { isPlayed } from '../lib/podcasts/library'
import {
  bookIdOf,
  bookUrl,
  chapterRef,
  chaptersAfter,
  continueAt,
  parseBook,
  parseSearch,
  searchUrl,
  type Book,
  type BookHit,
  type BookLanguage,
  type Chapter,
  type Genre,
} from '../lib/audiobooks/archive'
import { isLocalBookId, localBooks, trackIdOfChapter, type LocalBook } from '../lib/audiobooks/local'
import { NativeFile } from '../lib/nativeFile'
import type { Track } from '../lib/types'
import { setContinuation, setUrlResolver, usePodcastStore } from './podcastStore'
import { libraryWithBooks, useLibraryStore, useLibraryWithBooks } from './libraryStore'

const SHELF_KEY = 'jukebox:audiobooks'

export interface ShelfBook extends Book {
  addedAt: number
}

type Problem = 'offline' | 'missing'

interface AudiobookState {
  shelf: ShelfBook[]
  /** Books looked at but not on the shelf, for this session. */
  looked: Record<string, Book>
  loading: Record<string, boolean>
  problems: Record<string, Problem>
  /** The book, from the shelf, as looked at, or in the library, if known. */
  book(id: string): Book | undefined
  /** Read a book's chapters (once a session unless `force`). */
  load(id: string, force?: boolean): Promise<Book | null>
  search(o: { term?: string; genre?: Genre; language?: BookLanguage; fullCast?: boolean; page?: number }): Promise<BookHit[]>
  add(book: Book): void
  /** Take books off the shelf; the shelf as it was, for Undo. */
  remove(ids: string[]): ShelfBook[]
  restore(shelf: ShelfBook[]): void
  /** Play a chapter: the book goes on the shelf if it isn't. */
  play(book: Book, chapter: Chapter): Promise<void>
  /** Carry on with a book: the chapter on now, else the first not played. */
  resume(book: Book): Promise<void>
}

function readShelf(): ShelfBook[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SHELF_KEY) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw.filter((b): b is ShelfBook => !!b && typeof b.id === 'string' && typeof b.title === 'string' && Array.isArray(b.chapters))
  } catch {
    return []
  }
}

function persist(shelf: ShelfBook[]): void {
  try {
    localStorage.setItem(SHELF_KEY, JSON.stringify(shelf))
  } catch { /* storage full or off: kept for this launch */ }
}

function without<T>(map: Record<string, T>, key: string): Record<string, T> {
  const out = { ...map }
  delete out[key]
  return out
}

const chapterWord = (n: number) => getT()('audiobooks.chapter_n', { n })

/** What carries on after a chapter: its book's next unplayed chapters. */
export function chapterProgress(book: Pick<Book, 'chapters'>): { done: number; next: Chapter | null } {
  const lib = usePodcastStore.getState().lib
  const played = (id: string) => isPlayed(lib, id)
  return { done: book.chapters.filter((c) => played(c.id)).length, next: continueAt(book.chapters, played, lib.current?.id) }
}

export const useAudiobookStore = create<AudiobookState>((set, get) => ({
  shelf: readShelf(),
  looked: {},
  loading: {},
  problems: {},

  book(id) {
    if (isLocalBookId(id)) return libraryBooks().find((b) => b.id === id)
    return get().shelf.find((b) => b.id === id) ?? get().looked[id]
  },

  async load(id, force = false) {
    // A book from the person's own files is never asked of the Archive.
    if (isLocalBookId(id)) return get().book(id) ?? null
    // Read from the Archive once a session (a shelf book too, quietly, in
    // case it changed); the shelf's copy shows meanwhile.
    const have = get().book(id)
    if (!force && get().looked[id]) return get().looked[id]
    if (get().loading[id]) return have ?? null
    set({ loading: { ...get().loading, [id]: true } })
    try {
      const book = parseBook(await getJson(bookUrl(id)), chapterWord)
      const problems = without(get().problems, id)
      if (!book || !book.chapters.length) {
        set({ problems: { ...problems, [id]: 'missing' } })
        return have ?? null
      }
      const onShelf = get().shelf.find((b) => b.id === id)
      if (onShelf) {
        const shelf = get().shelf.map((b) => (b.id === id ? { ...book, addedAt: b.addedAt } : b))
        persist(shelf)
        set({ shelf, problems })
      } else {
        set({ problems })
      }
      // Kept as looked at too: `load` asks the Archive once a session.
      set({ looked: { ...get().looked, [id]: book } })
      return book
    } catch {
      set({ problems: { ...get().problems, [id]: 'offline' } })
      return have ?? null
    } finally {
      const loading = without(get().loading, id)
      set({ loading })
    }
  },

  async search(o) {
    return parseSearch(await getJson(searchUrl(o)))
  },

  add(book) {
    if (get().shelf.some((b) => b.id === book.id)) return
    const shelf = [{ ...book, addedAt: Date.now() }, ...get().shelf]
    persist(shelf)
    set({ shelf })
  },

  remove(ids) {
    const before = get().shelf
    const shelf = before.filter((b) => !ids.includes(b.id))
    persist(shelf)
    set({ shelf })
    return before
  },

  restore(shelf) {
    persist(shelf)
    set({ shelf })
  },

  async play(book, chapter) {
    // The library's own books are always there: not put on the shelf.
    if (!isLocalBookId(book.id)) get().add(book)
    await usePodcastStore.getState().play(chapterRef(book, chapter))
  },

  async resume(book) {
    const { next } = chapterProgress(book)
    const chapter = next ?? book.chapters[0]
    if (chapter) await get().play(book, chapter)
  },
}))

// ── Books in the library (2026-12-18: "check the library on import for
// audiobooks too") ─────────────────────────────────────────────────────────
// Worked out from the library's tracks whenever they change, never stored.

let booksFor: readonly Track[] | null = null
let booksMade: LocalBook[] = []
export function libraryBooks(): LocalBook[] {
  const { tracks } = libraryWithBooks()
  if (tracks !== booksFor) {
    booksFor = tracks
    booksMade = localBooks(tracks)
  }
  return booksMade
}

/** The library's audiobooks, for a screen: re-read as the library changes. */
export function useLibraryBooks(): LocalBook[] {
  useLibraryWithBooks()
  return libraryBooks()
}

// A chapter of the person's own book plays from its file, found as it plays:
// the file's own address for the iPhone's engine, one the page can play
// otherwise. A Music-library song not yet copied out cannot.
setUrlResolver((ref, wantsFileUri) => {
  const trackId = trackIdOfChapter(ref.id)
  if (!trackId) return null
  const library = useLibraryStore.getState()
  const track = libraryWithBooks().tracks.find((t) => t.id === trackId)
  if (!track || library.needsPreparing(track)) return Promise.resolve(null)
  const file = library.fileFor(track)
  if (!file) return Promise.resolve(null)
  if (file instanceof NativeFile) return Promise.resolve(wantsFileUri ? file.uri : file.playbackUrl)
  if (typeof Blob !== 'undefined' && file instanceof Blob) return Promise.resolve(URL.createObjectURL(file))
  return Promise.resolve(null)
})

// The player asks what follows a chapter: the book's next unplayed ones. Set
// when this module loads, which NativeApp makes sure of at start, so a book
// plays on even if the tab was never opened this launch.
setContinuation((current, played) => {
  const id = bookIdOf(current.feedUrl)
  if (!id) return null
  const book = useAudiobookStore.getState().book(id)
  if (!book) return []
  return chaptersAfter(book.chapters, current.id, played).map((c) => chapterRef(book, c))
})

// ── The book to resume (James, 2026-12-18: the mini player's hold lists the
// audiobook too) ─────────────────────────────────────────────────────────────

/** The book the player has on, else the one listened to last: on the shelf or in the library. */
export function lastBook(): Book | undefined {
  const lib = usePodcastStore.getState().lib
  const onNow = bookIdOf(lib.current?.feedUrl)
  if (onNow) return useAudiobookStore.getState().book(onNow)
  let best: { book: Book; at: number } | undefined
  for (const book of [...useAudiobookStore.getState().shelf, ...libraryBooks()]) {
    for (const c of book.chapters) {
      const at = lib.progress[c.id]?.at
      if (at && (!best || at > best.at)) best = { book, at }
    }
  }
  return best?.book
}
