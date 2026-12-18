import { describe, expect, it } from 'vitest'
import type { Track } from '../types'
import { isAudiobookTrack, isLocalBookId, localBooks, trackIdOfChapter } from './local'
import { chapterRef } from './archive'

function track(over: Partial<Track>): Track {
  return { id: 't', path: 'x.mp3', name: 'x.mp3', size: 1, mtime: 1, ext: 'mp3', title: 'x', albumId: 'a', ...over }
}

describe('audiobooks in the library (2026-12-18)', () => {
  it('knows a book by its genre, in any spelling or language, or by .m4b', () => {
    expect(isAudiobookTrack(track({ genre: 'Audiobook' }))).toBe(true)
    expect(isAudiobookTrack(track({ genre: 'audiobooks' }))).toBe(true)
    expect(isAudiobookTrack(track({ genre: '(183)' }))).toBe(true)
    expect(isAudiobookTrack(track({ genre: 'Hörbuch' }))).toBe(true)
    expect(isAudiobookTrack(track({ genre: 'Rock;Audiobook' }))).toBe(true)
    expect(isAudiobookTrack(track({ ext: 'm4b' }))).toBe(true)
    expect(isAudiobookTrack(track({ genre: 'Rock' }))).toBe(false)
    expect(isAudiobookTrack(track({ genre: 'Speech' }))).toBe(false)
    expect(isAudiobookTrack(track({}))).toBe(false)
  })

  it('makes one book per album, chapters by disc, track number, then file name as numbers', () => {
    const books = localBooks([
      track({ id: '3', path: 'Book/Part 10.mp3', name: 'Part 10.mp3', title: 'Part 10', album: 'The Book', artist: 'A Writer', genre: 'Audiobook', albumId: 'b' }),
      track({ id: '2', path: 'Book/Part 2.mp3', name: 'Part 2.mp3', title: 'Part 2', album: 'The Book', artist: 'A Writer', genre: 'Audiobook', albumId: 'b', durationSec: 60 }),
      track({ id: '9', path: 'Book/Disc 2.mp3', name: 'Disc 2.mp3', title: 'Disc two', album: 'The Book', genre: 'Audiobook', albumId: 'b', discNo: 2, trackNo: 1 }),
      track({ id: 'song', path: 'Rock/song.mp3', genre: 'Rock', albumId: 'r' }),
      track({ id: 'm', path: 'Another.m4b', name: 'Another.m4b', ext: 'm4b', title: 'Another', albumId: 'm' }),
    ])
    expect(books.map((b) => b.title)).toEqual(['Another', 'The Book'])
    const book = books[1]
    expect(isLocalBookId(book.id)).toBe(true)
    expect(book.author).toBe('A Writer')
    expect(book.chapters.map((c) => c.title)).toEqual(['Part 2', 'Part 10', 'Disc two'])
    expect(book.chapters.map((c) => c.n)).toEqual([1, 2, 3])
    expect(book.chapters[0].durationSec).toBe(60)
    expect(trackIdOfChapter(book.chapters[0].id)).toBe('2')
    expect(trackIdOfChapter('ab:x/y.mp3')).toBeNull()
    // Nothing of it is asked of the Archive, not even its cover.
    expect(chapterRef(book, book.chapters[0]).artwork).toBeUndefined()
  })
})
