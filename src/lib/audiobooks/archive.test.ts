import { describe, expect, it } from 'vitest'
import monteCristo from './fixtures/monte-cristo.json'
import {
  bookFeedUrl,
  bookIdOf,
  bookLanguageFor,
  bookLength,
  chapterRef,
  chaptersAfter,
  continueAt,
  parseBook,
  parseLength,
  parseSearch,
  plainText,
  searchUrl,
  versionOf,
} from './archive'

describe('audiobooks: the Archive catalogue (2026-12-18)', () => {
  it('reads a book with its chapters in reading order, named, with lengths', () => {
    const book = parseBook(monteCristo)!
    expect(book.id).toBe('count_monte_cristo_0711_librivox')
    expect(book.title).toBe('The Count of Monte Cristo')
    expect(book.author).toBe('Alexandre Dumas')
    expect(book.chapters.map((c) => c.n)).toEqual([1, 2, 3])
    expect(book.chapters.map((c) => c.title)).toEqual(['Marseilles--The Arrival', 'Father and Son', 'The Catalans'])
    expect(book.chapters[0].durationSec).toBe(19 * 60 + 39)
    expect(book.chapters[0].url).toBe('https://archive.org/download/count_monte_cristo_0711_librivox/count_of_monte_cristo_001_dumas_64kb.mp3')
    expect(new Set(book.chapters.map((c) => c.id)).size).toBe(3)
    expect(book.about).toMatch(/^Librivox recording of The Count of Monte Cristo/)
    expect(book.about).not.toMatch(/</)
    expect(bookLength(book.chapters)).toBe(19 * 60 + 39 + 19 * 60 + 17 + 31 * 60 + 38)
  })

  it('orders by track number, then numbers in the name as numbers; names a bare file "Chapter n"', () => {
    const book = parseBook({
      metadata: { identifier: 'alice_librivox', title: "Alice's Adventures in Wonderland, by Lewis Carroll", creator: 'Lewis Carroll' },
      files: [
        { name: 'alice_ch_10_64kb.mp3', format: '64Kbps MP3', title: 'alice_ch_10', length: '640.5' },
        { name: 'alice_ch_2_64kb.mp3', format: '64Kbps MP3', title: 'alice_ch_2', length: '1:02:03' },
        { name: 'alice_ch_1.mp3', format: 'VBR MP3', title: 'alice_ch_1' },
        { name: 'alice_ch_1_64kb.mp3', format: '64Kbps MP3', title: 'alice_ch_1', track: '1/3' },
      ],
    })!
    expect(book.title).toBe("Alice's Adventures in Wonderland")
    expect(book.chapters.map((c) => c.title)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 3'])
    expect(book.chapters.map((c) => c.url.split('/').pop())).toEqual(['alice_ch_1_64kb.mp3', 'alice_ch_2_64kb.mp3', 'alice_ch_10_64kb.mp3'])
    expect(book.chapters[1].durationSec).toBe(3723)
    expect(bookLength(book.chapters)).toBeUndefined()
  })

  it('reads search results, leaving out bundles and tidying titles', () => {
    const hits = parseSearch({
      response: {
        docs: [
          { identifier: 'adventures_holmes', title: 'The Adventures of Sherlock Holmes', creator: 'Arthur Conan Doyle', language: 'eng', runtime: '10:17:59', publicdate: '2007-03-10T13:17:53Z' },
          { identifier: 'LibrivoxM4bCollectionAudiobooksMain', title: 'Librivox M4b Collection Audiobooks Main' },
          { identifier: 'alice_librivox', title: "Alice's Adventures in Wonderland, by Lewis Carroll", creator: ['Lewis Carroll'] },
          { identifier: 'pride_v2_librivox', title: 'Pride and Prejudice (version 2)', creator: 'Jane Austen' },
          { identifier: 'pride_v6_librivox', title: 'Pride and Prejudice (version 6 dramatic reading)', creator: 'Jane Austen' },
          { identifier: 'alice_dr_librivox', title: "Alice's Adventures in Wonderland (dramatic reading)" },
          { identifier: 'anne_v7_librivox', title: 'Anne of Green Gables (version 7) (dramatic reading)' },
          { title: 'no id' },
        ],
      },
    })
    expect(hits.map((h) => h.title)).toEqual(['The Adventures of Sherlock Holmes', "Alice's Adventures in Wonderland", 'Pride and Prejudice', 'Pride and Prejudice', "Alice's Adventures in Wonderland", 'Anne of Green Gables'])
    expect(hits.map((h) => [h.version ?? null, !!h.fullCast])).toEqual([[null, false], [null, false], [2, false], [6, true], [null, true], [7, true]])
    expect(hits[1].author).toBe('Lewis Carroll')
    expect(hits[0]).toMatchObject({ durationSec: 10 * 3600 + 17 * 60 + 59, year: 2007 })
    expect(hits[1].year).toBeUndefined()
    expect(versionOf('Pride and Prejudice (version 2)')).toBe(2)
    expect(parseSearch(null)).toEqual([])
  })

  it('asks for the most downloaded first, with only words from what was typed', () => {
    const url = new URL(searchUrl({ term: 'monte") OR (x:"', genre: 'scifi', language: 'de', page: 2 }))
    const q = url.searchParams.get('q')!
    expect(q).toBe('collection:librivoxaudio AND mediatype:audio AND (monte OR x) AND subject:("Science fiction") AND language:(deu OR ger)')
    expect(url.searchParams.getAll('sort[]')).toEqual(['downloads desc'])
    expect(url.searchParams.get('page')).toBe('2')
    expect(new URL(searchUrl({ language: 'all' })).searchParams.get('q')).toBe('collection:librivoxaudio AND mediatype:audio')
    // Any LibriVox language, under every code the Archive files it by (2026-12-18).
    expect(new URL(searchUrl({ language: 'nl' })).searchParams.get('q')).toBe('collection:librivoxaudio AND mediatype:audio AND language:(nld OR dut)')
    expect(new URL(searchUrl({ language: 'xx' })).searchParams.get('q')).toBe('collection:librivoxaudio AND mediatype:audio')
    expect(new URL(searchUrl({ fullCast: true })).searchParams.get('q')).toContain('AND (title:"dramatic reading" OR')
  })

  it('picks the catalogue language from the app language, English where there are too few books', () => {
    expect(bookLanguageFor('pt-BR')).toBe('pt')
    expect(bookLanguageFor('de')).toBe('de')
    expect(bookLanguageFor('tr')).toBe('en')
    expect(bookLanguageFor('en-GB')).toBe('en')
  })

  it('reads lengths', () => {
    expect(parseLength('19:39')).toBe(1179)
    expect(parseLength('1:00:00')).toBe(3600)
    expect(parseLength('59.6')).toBe(60)
    expect(parseLength('')).toBeUndefined()
    expect(parseLength('x:1')).toBeUndefined()
  })

  it('carries on where the listener is, and plays on through the unplayed chapters', () => {
    const { chapters } = parseBook(monteCristo)!
    const [c1, c2, c3] = chapters
    const played = new Set<string>()
    const isPlayed = (id: string) => played.has(id)
    expect(continueAt(chapters, isPlayed)).toBe(c1)
    played.add(c1.id)
    expect(continueAt(chapters, isPlayed)).toBe(c2)
    // Listening to chapter 3 out of order: that is where to carry on.
    expect(continueAt(chapters, isPlayed, c3.id)).toBe(c3)
    expect(chaptersAfter(chapters, c1.id, isPlayed)).toEqual([c2, c3])
    played.add(c3.id)
    expect(chaptersAfter(chapters, c1.id, isPlayed)).toEqual([c2])
    played.add(c2.id)
    expect(continueAt(chapters, isPlayed)).toBeNull()
    expect(chaptersAfter(chapters, 'elsewhere', isPlayed)).toEqual([])
  })

  it('gives a chapter to the player with the book as its show', () => {
    const book = parseBook(monteCristo)!
    const ref = chapterRef(book, book.chapters[0])
    expect(ref.feedUrl).toBe(bookFeedUrl(book.id))
    expect(bookIdOf(ref.feedUrl)).toBe(book.id)
    expect(bookIdOf('https://feeds.example.com/show.xml')).toBeNull()
    expect(ref.showTitle).toBe('The Count of Monte Cristo')
    expect(ref.artwork).toBe('https://archive.org/services/img/count_monte_cristo_0711_librivox')
  })

  it('turns a blurb into plain text', () => {
    expect(plainText('<p>One &amp; two</p><p>Three<br/>four</p>')).toBe('One & two\nThree\nfour')
  })
})
