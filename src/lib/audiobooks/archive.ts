// The Audiobooks tab's catalogue (phone app; James, 2026-12-18: "Jukebox -
// could we add a audiobook tab. Is there a catalogue of license free
// audiobooks?"). The books are LibriVox's: volunteers reading books whose
// copyright has run out, the recordings public domain. They are read from the
// Internet Archive's copy of them (the `librivoxaudio` collection), not
// LibriVox's own API: the Archive searches anywhere in a title or an author,
// ranks by how often a book is downloaded, and lists each chapter with its
// name and length. LibriVox's API only matches the start of a title and its
// feeds give no lengths.
//
// Pure: addresses to ask and what comes back, read. The asking is
// `podcasts/net.ts` (native HTTP in the app); the shelf is `audiobookStore`.
//
// Nothing about the person is sent: a search is the words typed, a genre and a
// language, and a book is its id.

import type { EpisodeRef } from '../podcasts/library'

/** One book as a search lists it. */
export interface BookHit {
  /** The Archive's identifier, e.g. `count_monte_cristo_0711_librivox`. */
  id: string
  title: string
  author?: string
  /** The Archive's language code (`eng`, `deu`, …). */
  language?: string
  /** The whole reading's length and the year it was put up: what tells two readings of a book apart in a list. */
  durationSec?: number
  year?: number
  /** "(version 2)": a second reading of the same book, by other volunteers. */
  version?: number
  /** A full-cast recording, each part read by its own voice ("(dramatic reading)"). */
  fullCast?: boolean
}

export interface Chapter {
  /** The id the player and the place-kept go by: `ab:<book>/<file>`. */
  id: string
  /** 1-based, in reading order. */
  n: number
  title: string
  url: string
  durationSec?: number
}

export interface Book extends BookHit {
  /** The book's blurb, as plain text. */
  about?: string
  chapters: Chapter[]
}

const ARCHIVE = 'https://archive.org'
const COLLECTION = 'librivoxaudio'

/** A book's chapters, to the player, all have this as their "show". */
export const BOOK_FEED_PREFIX = 'audiobook:'

export function bookFeedUrl(bookId: string): string {
  return BOOK_FEED_PREFIX + bookId
}

/** The book an episode belongs to, if it is a chapter of one. */
export function bookIdOf(feedUrl: string | undefined): string | null {
  return feedUrl?.startsWith(BOOK_FEED_PREFIX) ? feedUrl.slice(BOOK_FEED_PREFIX.length) : null
}

export function coverUrl(bookId: string): string {
  return `${ARCHIVE}/services/img/${encodeURIComponent(bookId)}`
}

export function bookUrl(bookId: string): string {
  return `${ARCHIVE}/metadata/${encodeURIComponent(bookId)}`
}

/** The genres offered to browse, each an Archive subject. */
export const GENRES = ['mystery', 'adventure', 'romance', 'scifi', 'fantasy', 'horror', 'children', 'humour', 'poetry', 'history', 'philosophy'] as const
export type Genre = (typeof GENRES)[number]
const SUBJECT: Record<Genre, string> = {
  mystery: 'Mystery',
  adventure: 'Adventure',
  romance: 'Romance',
  scifi: '"Science fiction"',
  fantasy: 'Fantasy',
  horror: 'Horror',
  children: 'Children',
  humour: 'Humor',
  poetry: 'Poetry',
  history: 'History',
  philosophy: 'Philosophy',
}

/**
 * Every language LibriVox has books in, with how many, most first (counted
 * on the Archive, 2026-12-18), keyed by the BCP 47 code the app shows the
 * name for (`Intl.DisplayNames`) and listing the Archive's codes for it:
 * German, French, Dutch and Chinese are filed under two. Turkish has none,
 * so a Turkish phone is offered English first. A language with one book is
 * left out; "several languages" (`mul`) too, being mostly bundles.
 */
export const BOOK_LANGUAGES: readonly { key: string; codes: string[]; books: number }[] = [
  { key: 'en', codes: ['eng'], books: 19247 },
  { key: 'de', codes: ['deu', 'ger'], books: 854 },
  { key: 'es', codes: ['spa'], books: 570 },
  { key: 'fr', codes: ['fre', 'fra'], books: 315 },
  { key: 'nl', codes: ['nld', 'dut'], books: 211 },
  { key: 'pt', codes: ['por'], books: 107 },
  { key: 'it', codes: ['ita'], books: 89 },
  { key: 'ru', codes: ['rus'], books: 77 },
  { key: 'grc', codes: ['grc'], books: 46 },
  { key: 'ja', codes: ['jpn'], books: 37 },
  { key: 'el', codes: ['ell'], books: 34 },
  { key: 'pl', codes: ['pol'], books: 31 },
  { key: 'zh', codes: ['zho', 'chi'], books: 26 },
  { key: 'he', codes: ['heb'], books: 24 },
  { key: 'la', codes: ['lat'], books: 16 },
  { key: 'fi', codes: ['fin'], books: 16 },
  { key: 'sv', codes: ['swe'], books: 13 },
  { key: 'ca', codes: ['cat'], books: 11 },
  { key: 'da', codes: ['dan'], books: 10 },
  { key: 'eo', codes: ['epo'], books: 10 },
  { key: 'cu', codes: ['chu'], books: 8 },
  { key: 'tl', codes: ['tgl'], books: 4 },
  { key: 'ar', codes: ['ara'], books: 4 },
  { key: 'bg', codes: ['bul'], books: 4 },
  { key: 'uk', codes: ['ukr'], books: 4 },
  { key: 'ro', codes: ['ron'], books: 3 },
  { key: 'enm', codes: ['enm'], books: 3 },
  { key: 'ko', codes: ['kor'], books: 3 },
  { key: 'hi', codes: ['hin'], books: 2 },
  { key: 'hu', codes: ['hun'], books: 2 },
  { key: 'ta', codes: ['tam'], books: 2 },
]
const CODES = new Map(BOOK_LANGUAGES.map((l) => [l.key, l.codes]))

/** A language's key from `BOOK_LANGUAGES`, or every language. */
export type BookLanguage = string

/** The catalogue language for the app's (`pt-BR` → `pt`), or English when it has none. */
export function bookLanguageFor(appLanguage: string): BookLanguage {
  const base = appLanguage.toLowerCase().split('-')[0]
  return CODES.has(base) ? base : 'en'
}

/** Takes out what would end the Archive's query early, so typed words are only words. */
function words(term: string): string {
  return term.replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim()
}

export const PAGE_SIZE = 40

/** Most downloaded first, in a genre, a language and matching words, as asked. */
/**
 * Full-cast recordings (James, 2026-12-18: "a filter for full cast
 * recordings"): LibriVox calls them dramatic readings, in the title, the
 * subjects or the description, and some say "full cast". About 350 books.
 */
const FULL_CAST = '(title:"dramatic reading" OR subject:"dramatic reading" OR description:"dramatic reading" OR description:"full cast")'

export function searchUrl(o: { term?: string; genre?: Genre; language?: BookLanguage; fullCast?: boolean; page?: number }): string {
  const parts = [`collection:${COLLECTION}`, 'mediatype:audio']
  const term = words(o.term ?? '')
  if (term) parts.push(`(${term})`)
  if (o.genre) parts.push(`subject:(${SUBJECT[o.genre]})`)
  if (o.fullCast) parts.push(FULL_CAST)
  const codes = o.language && o.language !== 'all' ? CODES.get(o.language) : undefined
  if (codes) parts.push(`language:(${codes.join(' OR ')})`)
  const q = new URLSearchParams()
  q.set('q', parts.join(' AND '))
  for (const f of ['identifier', 'title', 'creator', 'language', 'runtime', 'publicdate']) q.append('fl[]', f)
  q.append('sort[]', 'downloads desc')
  q.set('rows', String(PAGE_SIZE))
  q.set('page', String(o.page ?? 1))
  q.set('output', 'json')
  return `${ARCHIVE}/advancedsearch.php?${q.toString()}`
}

function str(v: unknown): string | undefined {
  if (typeof v === 'string') return v.trim() || undefined
  if (Array.isArray(v)) return str(v[0])
  return undefined
}

/** "The Adventures of Sherlock Holmes, by Arthur Conan Doyle" reads as its title. */
/** "(version 2)", "(dramatic reading)", "(Version 2 Dramatic Reading)" at a title's end. */
const TITLE_TAIL = /\s*\(\s*(?:version\s*(\d+))?\s*(dramatic\s+reading)?\s*\)\s*$/i

/** The title without those, with the version and whether it is a dramatic reading. Two can follow each other: "(version 7) (dramatic reading)". */
function titleTail(title: string): { rest: string; version: number | null; dramatic: boolean } {
  let rest = title
  let version: number | null = null
  let dramatic = false
  for (let i = 0; i < 2; i++) {
    const m = TITLE_TAIL.exec(rest)
    if (!m || !(m[1] || m[2])) break
    if (m[1]) version = Number(m[1])
    if (m[2]) dramatic = true
    rest = rest.slice(0, m.index)
  }
  return { rest: rest.trim(), version, dramatic }
}

function cleanTitle(title: string, author?: string): string {
  let t = titleTail(title).rest
  if (author) {
    const by = `, by ${author}`
    if (t.toLowerCase().endsWith(by.toLowerCase())) t = t.slice(0, -by.length).trim()
  }
  return t
}

/** The "(version 2)" a second reading of a book carries, if any. */
export function versionOf(title: string): number | null {
  return titleTail(title).version
}

/** Whether the title says it is a dramatic reading, a full cast. */
export function isFullCastTitle(title: string): boolean {
  return titleTail(title).dramatic
}

export function parseSearch(json: unknown): BookHit[] {
  const docs = (json as { response?: { docs?: unknown[] } } | null)?.response?.docs
  if (!Array.isArray(docs)) return []
  const out: BookHit[] = []
  for (const raw of docs) {
    const d = raw as Record<string, unknown>
    const id = str(d.identifier)
    const title = str(d.title)
    if (!id || !title) continue
    // The collection also holds bundles of every book (an M4B collection):
    // not a book.
    if (/collection/i.test(title) && !/_librivox$/i.test(id)) continue
    const author = str(d.creator)
    const hit: BookHit = { id, title: cleanTitle(title, author), author, language: str(d.language) }
    const version = versionOf(title)
    if (version) hit.version = version
    if (isFullCastTitle(title)) hit.fullCast = true
    const durationSec = parseLength(d.runtime)
    if (durationSec) hit.durationSec = durationSec
    const year = Number.parseInt(str(d.publicdate) ?? '', 10)
    if (year > 1990) hit.year = year
    out.push(hit)
  }
  return out
}

/** "19:39", "1:02:03" or "640.12" as seconds. */
export function parseLength(v: unknown): number | undefined {
  const s = str(v)
  if (!s) return undefined
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s)) || undefined
  const parts = s.split(':').map(Number)
  if (!parts.length || parts.some((p) => !Number.isFinite(p))) return undefined
  return parts.reduce((sum, p) => sum * 60 + p, 0) || undefined
}

/** HTML out of a blurb: paragraphs kept as blank lines. */
export function plainText(html: string): string {
  return html
    .replace(/<\s*(br|\/p|\/div)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim()
}

/** A chapter's name: "003 - The Catalans" → "The Catalans"; a bare file name → none. */
function chapterTitle(raw: string | undefined, name: string): string | null {
  if (!raw) return null
  const base = name.replace(/_64kb\.mp3$/i, '').replace(/\.mp3$/i, '')
  if (raw === base || raw === name) return null
  const t = raw.replace(/^\s*\d+\s*[-–—.:]\s*/, '').trim()
  return t || null
}

/** Chapter order: the track number, else the numbers in the file name compared as numbers. */
function byReadingOrder(a: { name: string; track?: number }, b: { name: string; track?: number }): number {
  if (a.track !== undefined && b.track !== undefined && a.track !== b.track) return a.track - b.track
  return a.name.localeCompare(b.name, undefined, { numeric: true })
}

export function parseBook(json: unknown, chapterWord: (n: number) => string = (n) => `Chapter ${n}`): Book | null {
  const d = json as { metadata?: Record<string, unknown>; files?: unknown[] } | null
  const m = d?.metadata
  const id = str(m?.identifier)
  if (!m || !id) return null
  const author = str(m.creator)
  const files = (Array.isArray(d.files) ? d.files : [])
    .map((raw) => raw as Record<string, unknown>)
    .filter((f) => str(f.format) === '64Kbps MP3' && typeof f.name === 'string')
    .map((f) => {
      const track = Number.parseInt(String(str(f.track) ?? '').split('/')[0], 10)
      return { name: f.name as string, title: str(f.title), length: f.length, track: Number.isFinite(track) ? track : undefined }
    })
    .sort(byReadingOrder)
  const chapters: Chapter[] = files.map((f, i) => ({
    id: `ab:${id}/${f.name}`,
    n: i + 1,
    title: chapterTitle(f.title, f.name) ?? chapterWord(i + 1),
    url: `${ARCHIVE}/download/${encodeURIComponent(id)}/${encodeURIComponent(f.name)}`,
    durationSec: parseLength(f.length),
  }))
  const title = str(m.title) ?? id
  const about = str(m.description)
  const book: Book = { id, title: cleanTitle(title, author), author, language: str(m.language), about: about ? plainText(about) : undefined, chapters }
  if (isFullCastTitle(title)) book.fullCast = true
  return book
}

/** A chapter as Up Next and the player keep it: the book is its "show". */
export function chapterRef(book: Pick<Book, 'id' | 'title'>, ch: Chapter): EpisodeRef {
  const ref: EpisodeRef = { id: ch.id, feedUrl: bookFeedUrl(book.id), showTitle: book.title, title: ch.title, url: ch.url }
  // ⚠️ A book from the person's own files (`local:`, `audiobooks/local.ts`)
  // is never asked of the Archive, its cover included.
  if (!book.id.startsWith('local:')) ref.artwork = coverUrl(book.id)
  if (ch.durationSec) ref.durationSec = ch.durationSec
  return ref
}

/** The whole book's length, when every chapter's is known. */
export function bookLength(chapters: readonly Chapter[]): number | undefined {
  if (!chapters.length || chapters.some((c) => !c.durationSec)) return undefined
  return chapters.reduce((sum, c) => sum + (c.durationSec ?? 0), 0)
}

/**
 * Where to carry on: the chapter on now if it is this book's, else the first
 * not played (none when all are). `played` is the player's own record.
 */
export function continueAt(chapters: readonly Chapter[], played: (id: string) => boolean, currentId?: string | null): Chapter | null {
  const current = currentId ? chapters.find((c) => c.id === currentId) : undefined
  if (current && !played(current.id)) return current
  return chapters.find((c) => !played(c.id)) ?? null
}

/** The chapters that follow `id`, not yet played: what plays on after it. */
export function chaptersAfter(chapters: readonly Chapter[], id: string, played: (id: string) => boolean): Chapter[] {
  const at = chapters.findIndex((c) => c.id === id)
  if (at < 0) return []
  return chapters.slice(at + 1).filter((c) => !played(c.id))
}
