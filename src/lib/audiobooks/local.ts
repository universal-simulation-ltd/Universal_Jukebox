// Audiobooks already in the library (James, 2026-12-18: "We can also check the
// library on import for audiobooks too?"). Pure: which of the library's own
// tracks are an audiobook, and those tracks as books, one per album, its
// tracks the chapters in order.
//
// A track is a book's when its genre says so (`Audiobook`, ID3v1's 183, or the
// word in any of the app's languages) or it is an `.m4b`, the audiobook
// container. Read from what the library already holds, so a library scanned
// before this finds its books too, with no new scan.
//
// ⚠️ THESE NEVER GO NEAR THE ARCHIVE. Their ids start `local:` (the book) and
// `lb:` (a chapter): `audiobookStore` does not look them up, their covers are
// the library's own, and the podcast sync leaves their chapters out
// (`podcasts/sync.ts`), so the names of someone's own files stay on the phone.
// The chapter's address is found when it plays (`audiobookStore`), never kept.

import { trackGenres } from '../genres'
import type { Track } from '../types'
import type { Book, Chapter } from './archive'

export const LOCAL_BOOK_PREFIX = 'local:'
export const LOCAL_CHAPTER_PREFIX = 'lb:'

/** The genre words that mean "audiobook", lower case, in the app's languages and the tag lists'. */
const BOOK_GENRES = new Set([
  'audiobook', 'audiobooks', 'audio book', 'audio books', 'audio-book',
  'hörbuch', 'hörbücher', 'horbuch', 'livre audio', 'livres audio', 'audiolibro', 'audiolibros',
  'audiolibri', 'audiolivro', 'audiolivros', 'sesli kitap', 'sesli kitaplar',
])

export function isLocalBookId(id: string): boolean {
  return id.startsWith(LOCAL_BOOK_PREFIX)
}

export function isLocalChapterId(id: string): boolean {
  return id.startsWith(LOCAL_CHAPTER_PREFIX)
}

export function localBookId(albumId: string): string {
  return LOCAL_BOOK_PREFIX + albumId
}

/** The track a local chapter is. */
export function trackIdOfChapter(chapterId: string): string | null {
  return isLocalChapterId(chapterId) ? chapterId.slice(LOCAL_CHAPTER_PREFIX.length) : null
}

export function isAudiobookTrack(track: Pick<Track, 'genre' | 'ext'>): boolean {
  if (track.ext === 'm4b') return true
  return trackGenres(track as Track).some((g) => BOOK_GENRES.has(g.toLowerCase()))
}

export interface LocalBook extends Book {
  /** The album it is, for its cover. */
  albumId: string
}

function byChapterOrder(a: Track, b: Track): number {
  const disc = (a.discNo ?? 1) - (b.discNo ?? 1)
  if (disc) return disc
  if (a.trackNo !== undefined && b.trackNo !== undefined && a.trackNo !== b.trackNo) return a.trackNo - b.trackNo
  return a.path.localeCompare(b.path, undefined, { numeric: true })
}

/** The library's audiobooks, one per album, A to Z by title. */
export function localBooks(tracks: readonly Track[]): LocalBook[] {
  const byAlbum = new Map<string, Track[]>()
  for (const t of tracks) {
    if (!isAudiobookTrack(t)) continue
    const list = byAlbum.get(t.albumId)
    if (list) list.push(t)
    else byAlbum.set(t.albumId, [t])
  }
  const books: LocalBook[] = []
  for (const [albumId, list] of byAlbum) {
    list.sort(byChapterOrder)
    const first = list[0]
    const chapters: Chapter[] = list.map((t, i) => {
      const ch: Chapter = { id: LOCAL_CHAPTER_PREFIX + t.id, n: i + 1, title: t.title || t.name, url: '' }
      if (t.durationSec) ch.durationSec = t.durationSec
      return ch
    })
    // A one-file book is named by its album, else by the file itself.
    const title = first.album || (list.length === 1 ? first.title || first.name : first.name)
    books.push({ id: localBookId(albumId), albumId, title, author: first.albumArtist || first.artist, chapters })
  }
  return books.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))
}
