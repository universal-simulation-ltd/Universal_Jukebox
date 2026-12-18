// The Audiobooks tab (phone app; James, 2026-12-18: "Jukebox - could we add a
// audiobook tab. Is there a catalogue of license free audiobooks?"). LibriVox's
// public-domain books through the Internet Archive (`lib/audiobooks/archive.ts`):
// your shelf, a search, genres to browse, and a page per book with its chapters
// in reading order. The chapters play in the podcast player
// (`stores/audiobookStore.ts`), one after another.

import { useEffect, useRef, useState } from 'react'
import { ChipGroup, ChipToggle, SwipeGroup, SwipeRow, openThenFocus, useSearchRequests, useUndo } from '@unisim/sdk'
import { useT } from '../i18n'
import { navigate, type Route } from '../lib/route'
import { clock, totalTime } from '../lib/format'
import { haptic } from '../lib/haptics'
import { markTipSeen } from '../lib/tips'
import { fractionPlayed, isPlayed } from '../lib/podcasts/library'
import { GENRES, bookLanguageFor, coverUrl, versionOf, type Book, type BookHit, type BookLanguage, type Genre } from '../lib/audiobooks/archive'
import { chapterProgress, useAudiobookStore, useLibraryBooks, type ShelfBook } from '../stores/audiobookStore'
import { isLocalBookId, type LocalBook } from '../lib/audiobooks/local'
import { coverUrl as albumCoverUrl } from '../lib/art'
import { useLibraryWithBooks } from '../stores/libraryStore'
import { usePodcastStore } from '../stores/podcastStore'
import { PullDrawer } from './PullDrawer'
import { PullHint, SearchBox } from './LibraryScreens'
import { Art, UndoToast } from './PodcastScreens'
import { PlayedGlyph } from '../components/PodcastModeGlyphs'
import { IconBook, IconPause, IconPlay } from './icons'
import './podcasts.css'

export function AudiobooksTab({ route }: { route: Route }) {
  return route.book ? <BookScreen key={route.book} id={route.book} /> : <AudiobooksHome />
}

// ── The tab ──────────────────────────────────────────────────────────────────

/** How far through a book: "Chapter 3 of 12", "Not started", "Finished". */
function useBookStatus(book: Pick<Book, 'chapters'>): string {
  const t = useT()
  // Re-read when anything is played.
  usePodcastStore((s) => s.lib.progress)
  const { done, next } = chapterProgress(book)
  if (!next) return t('audiobooks.finished')
  if (done === 0 && !usePodcastStore.getState().lib.progress[next.id]) return t.plural('audiobooks.chapters', book.chapters.length)
  return t('audiobooks.chapter_of', { n: t.num(next.n), total: t.num(book.chapters.length) })
}

function ShelfRow({ book, onRemove }: { book: ShelfBook; onRemove(): void }) {
  const t = useT()
  const status = useBookStatus(book)
  return (
    <SwipeRow
      id={book.id}
      frontClassName="jx-pod-front"
      right={{ text: t('audiobooks.remove'), label: t('audiobooks.remove_named', { title: book.title }), tone: 'danger', onAction: onRemove }}
    >
      <button type="button" className="jx-row" onClick={() => navigate({ view: 'audiobooks', book: book.id })}>
        <Art src={coverUrl(book.id)} className="jx-thumb" />
        <span>
          <b>{book.title}</b>
          <small>{[book.author, status].filter(Boolean).join(' · ')}</small>
        </span>
        <span className="jx-chev" aria-hidden>›</span>
      </button>
    </SwipeRow>
  )
}

/**
 * A search result's cover, straight from the Archive (already small), NOT
 * through the podcast pictures kept on the phone (`artCache.ts`, 600 at
 * most): a few pages of browsing would push the podcasts' pictures out.
 * Shelf books and book pages do keep theirs.
 */
function HitCover({ id }: { id: string }) {
  const [broken, setBroken] = useState(false)
  return (
    <span className="jx-pod-art jx-thumb" aria-hidden>
      {!broken && <img src={coverUrl(id)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} />}
    </span>
  )
}

/** A book from the library: its album's own cover, never the Archive's. */
function LibraryCover({ albumId, className }: { albumId: string; className: string }) {
  const album = useLibraryWithBooks().albums.find((a) => a.id === albumId)
  const url = album ? albumCoverUrl(album.id, album.cover) : null
  return (
    <span className={`jx-pod-art ${className}`} aria-hidden>
      {url ? <img src={url} alt="" decoding="async" /> : <IconBook />}
    </span>
  )
}

/** The cover for any book: the library's for one of the person's own, else the Archive's. */
function BookCover({ book, className }: { book: Book; className: string }) {
  if (isLocalBookId(book.id)) return <LibraryCover albumId={(book as LocalBook).albumId} className={className} />
  return <Art src={coverUrl(book.id)} className={className} />
}

/** The library's own audiobooks (2026-12-18), found by their genre or as .m4b files. */
function LibraryRow({ book }: { book: LocalBook }) {
  const status = useBookStatus(book)
  return (
    <button type="button" className="jx-row" onClick={() => navigate({ view: 'audiobooks', book: book.id })}>
      <LibraryCover albumId={book.albumId} className="jx-thumb" />
      <span>
        <b>{book.title}</b>
        <small>{[book.author, status].filter(Boolean).join(' · ')}</small>
      </span>
      <span className="jx-chev" aria-hidden>›</span>
    </button>
  )
}

function HitRows({ hits }: { hits: BookHit[] }) {
  const t = useT()
  return (
    <ul className="jx-list">
      {hits.map((h) => {
        const v = versionOf(h.title)
        return (
          <li key={h.id}>
            <button type="button" className="jx-row" onClick={() => navigate({ view: 'audiobooks', book: h.id })}>
              <HitCover id={h.id} />
              <span>
                <b>{h.title}</b>
                <small>{[h.author, h.durationSec ? totalTime([h]) : '', h.year ? String(h.year) : '', v ? t('audiobooks.version', { n: t.num(v) }) : ''].filter(Boolean).join(' · ')}</small>
              </span>
              <span className="jx-chev" aria-hidden>›</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Books from the Archive: most downloaded first, by the words typed or a genre. */
function useBookSearch(term: string, genre: Genre | null, language: BookLanguage) {
  const search = useAudiobookStore((s) => s.search)
  const [hits, setHits] = useState<BookHit[]>([])
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const asked = useRef(0)

  const run = async (p: number) => {
    const n = ++asked.current
    setBusy(true)
    setFailed(false)
    try {
      const found = await search({ term, genre: genre ?? undefined, language, page: p })
      if (n !== asked.current) return
      setHits((was) => {
        const all = p === 1 ? found : [...was, ...found.filter((f) => !was.some((w) => w.id === f.id))]
        return all
      })
      setMore(found.length > 0)
      setPage(p)
    } catch {
      if (n === asked.current) setFailed(true)
    } finally {
      if (n === asked.current) setBusy(false)
    }
  }

  useEffect(() => {
    // Asked once typing pauses.
    const timer = setTimeout(() => void run(1), term ? 450 : 0)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run reads the current term, genre and language
  }, [term, genre, language])

  return { hits, busy, failed, more: more && !busy, loadMore: () => void run(page + 1) }
}

function AudiobooksHome() {
  const t = useT()
  const shelf = useAudiobookStore((s) => s.shelf)
  const remove = useAudiobookStore((s) => s.remove)
  const restore = useAudiobookStore((s) => s.restore)
  const undo = useUndo<{ shelf: ShelfBook[]; text: string }>((x) => restore(x.shelf))
  const [genre, setGenre] = useState<Genre | null>(null)
  const ownLanguage = bookLanguageFor(t.lang)
  const [language, setLanguage] = useState<BookLanguage>(ownLanguage)

  // The search folds away above the page, pulled down into view (the suite's
  // pull-down search); tapping the tab again opens it with the keyboard.
  const [drawer, setDrawer] = useState(false)
  const [query, setQuery] = useState('')
  const searchInput = useRef<HTMLInputElement>(null)
  const q = query.trim()
  const openDrawer = () => { setDrawer(true); markTipSeen('podcastPull') }
  const closeSearch = () => {
    setQuery('')
    setDrawer(false)
    searchInput.current?.blur()
  }
  useSearchRequests({
    onOpen: () => openThenFocus(() => setDrawer(true), searchInput),
    onShut: () => {
      if (query.trim()) return
      searchInput.current?.blur()
      setDrawer(false)
    },
  })

  const found = useBookSearch(q, q ? null : genre, language)
  const languages: BookLanguage[] = ownLanguage === 'en' ? ['en', 'all'] : [ownLanguage, 'en', 'all']
  const ownBooks = useLibraryBooks()
  const drop = (book: ShelfBook) => undo.deleted({ shelf: remove([book.id]), text: t('audiobooks.removed', { title: book.title }) })

  return (
    <div className="jx-page">
      <div className="jx-heading">
        <div>
          <h1 className="jx-h1">{t('audiobooks.heading')}</h1>
          <p className="jx-sub">{t('audiobooks.sub')}</p>
        </div>
      </div>

      <PullHint drawerShown={drawer} onOpen={openDrawer} tip="podcastPull" text={t('audiobooks.pull_hint')} />
      <PullDrawer shown={drawer || q !== ''} onOpen={openDrawer} onScrolledAway={q ? undefined : () => setDrawer(false)} onPullAgain={() => searchInput.current?.focus({ preventScroll: true })}>
        <div onKeyDown={(e) => { if (e.key === 'Enter') searchInput.current?.blur() }}>
          <SearchBox input={searchInput} query={query} setQuery={setQuery} label={t('audiobooks.search')} onClose={closeSearch} />
        </div>
      </PullDrawer>

      {!q && shelf.length > 0 && (
        <>
          <p className="jx-label">{t('audiobooks.shelf')}</p>
          <SwipeGroup>
            <ul className="jx-list">
              {shelf.map((book) => (
                <li key={book.id}><ShelfRow book={book} onRemove={() => drop(book)} /></li>
              ))}
            </ul>
          </SwipeGroup>
        </>
      )}

      {!q && ownBooks.length > 0 && (
        <>
          <p className="jx-label">{t('audiobooks.in_library')}</p>
          <ul className="jx-list">
            {ownBooks.map((book) => <li key={book.id}><LibraryRow book={book} /></li>)}
          </ul>
        </>
      )}

      {!q && shelf.length === 0 && <p className="jx-card">{t('audiobooks.empty')}</p>}

      <p className="jx-label">{q ? t('audiobooks.results') : genre ? t(`audiobooks.genre_${genre}`) : t('audiobooks.popular')}</p>
      {/* The language, then the genres: tap a lit genre to go back to the most popular. */}
      <ChipGroup className="jx-book-chips" role="group" aria-label={t('audiobooks.language')}>
        {languages.map((l) => (
          <ChipToggle key={l} selected={language === l} onClick={() => { setLanguage(l); haptic('tap') }}>
            {t(`audiobooks.lang_${l}`)}
          </ChipToggle>
        ))}
      </ChipGroup>
      {!q && (
        <ChipGroup className="jx-book-chips" role="group" aria-label={t('audiobooks.genres')}>
          {GENRES.map((g) => (
            <ChipToggle key={g} selected={genre === g} onClick={() => { setGenre(genre === g ? null : g); haptic('tap') }}>
              {t(`audiobooks.genre_${g}`)}
            </ChipToggle>
          ))}
        </ChipGroup>
      )}

      <HitRows hits={found.hits} />
      {found.busy && <p className="jx-fine" aria-live="polite">{t('common.loading')}</p>}
      {found.failed && <p className="jx-card" role="status">{t('audiobooks.offline')}</p>}
      {!found.busy && !found.failed && found.hits.length === 0 && <p className="jx-empty">{q ? t('audiobooks.nothing', { query: q }) : t('audiobooks.nothing_here')}</p>}
      {found.more && found.hits.length > 0 && (
        <div className="jx-actions">
          <button type="button" className="jx-btn" onClick={found.loadMore}>{t('audiobooks.more')}</button>
        </div>
      )}

      <p className="jx-fine jx-book-credit">{t('audiobooks.credit')}</p>
      {undo.item && <UndoToast text={undo.item.text} onUndo={() => void undo.undo()} />}
    </div>
  )
}

// ── A book ───────────────────────────────────────────────────────────────────

function BookScreen({ id }: { id: string }) {
  const t = useT()
  const load = useAudiobookStore((s) => s.load)
  const local = isLocalBookId(id)
  const ownBooks = useLibraryBooks()
  const fromArchive = useAudiobookStore((s) => s.shelf.find((b) => b.id === id) ?? s.looked[id])
  const book: Book | undefined = local ? ownBooks.find((b) => b.id === id) : fromArchive
  const onShelf = useAudiobookStore((s) => s.shelf.some((b) => b.id === id))
  const loading = useAudiobookStore((s) => !!s.loading[id])
  const problem = useAudiobookStore((s) => s.problems[id])
  const add = useAudiobookStore((s) => s.add)
  const play = useAudiobookStore((s) => s.play)
  const resume = useAudiobookStore((s) => s.resume)
  const lib = usePodcastStore((s) => s.lib)
  const player = usePodcastStore((s) => s.player)
  const toggle = usePodcastStore((s) => s.toggle)
  const [aboutOpen, setAboutOpen] = useState(false)
  const status = useBookStatus(book ?? { chapters: [] })

  useEffect(() => { if (!local) void load(id) }, [id, load, local])

  if (!book) {
    return (
      <div className="jx-page">
        {loading ? <p className="jx-empty">{t('common.loading')}</p> : <p className="jx-card">{t(local ? 'audiobooks.missing_local' : problem === 'missing' ? 'audiobooks.missing' : 'audiobooks.offline')}</p>}
      </div>
    )
  }

  const { done, next } = chapterProgress(book)
  const onNow = lib.current && book.chapters.find((c) => c.id === lib.current!.id)
  const playingHere = !!onNow && player.id === onNow.id && player.playing
  const length = totalTime(book.chapters)
  const started = done > 0 || (next ? !!lib.progress[next.id] : false)

  return (
    <div className="jx-page">
      <div className="jx-hero jx-pod-hero">
        <BookCover book={book} className="jx-hero-cover jx-pod-hero-cover" />
        <h1 className="jx-h1">{book.title}</h1>
        {book.author && <p className="jx-sub">{book.author}</p>}
        <p className="jx-sub">{[t.plural('audiobooks.chapters', book.chapters.length), length].filter(Boolean).join(' · ')}</p>
        {started && <p className="jx-sub" aria-live="polite">{status}</p>}
      </div>

      {book.about && (
        <>
          <div className="jx-pod-chiprow">
            <button type="button" className="jx-pod-chip" aria-expanded={aboutOpen} aria-pressed={aboutOpen} onClick={() => setAboutOpen((v) => !v)}>
              <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden><path d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 3.5a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2Zm1.2 9.5H8.8v-1.2h.6V10h-.6V8.8h1.8v5h.6V15Z" /></svg>
              {aboutOpen ? t('audiobooks.hide_about') : t('audiobooks.about')}
            </button>
          </div>
          {aboutOpen && <p className="jx-pod-notes jx-pod-about-text">{book.about}</p>}
        </>
      )}

      <div className="jx-actions">
        {playingHere ? (
          <button type="button" className="jx-btn primary" onClick={toggle}>
            <IconPause /> {t('audiobooks.pause')}
          </button>
        ) : (
          <button type="button" className="jx-btn primary" onClick={() => void resume(book)}>
            <IconPlay /> {!next ? t('audiobooks.listen_again') : started ? t('audiobooks.continue') : t('audiobooks.start')}
          </button>
        )}
        {!onShelf && !local && (
          <button type="button" className="jx-btn" onClick={() => { add(book); haptic('tap') }}>
            {t('audiobooks.add')}
          </button>
        )}
      </div>

      <p className="jx-label">{t('audiobooks.chapters_heading')}</p>
      <ul className="jx-list">
        {book.chapters.map((c) => {
          const here = lib.current?.id === c.id
          const played = isPlayed(lib, c.id)
          const share = played ? 0 : fractionPlayed(lib.progress[c.id], c.durationSec)
          return (
            <li key={c.id}>
              <button
                type="button"
                className={`jx-row jx-book-ch${here ? ' on' : ''}`}
                aria-current={here ? 'true' : undefined}
                onClick={() => (here && player.id === c.id ? toggle() : void play(book, c))}
              >
                <i className="jx-book-n" aria-hidden>{here && player.playing ? <IconPause /> : t.num(c.n)}</i>
                <span>
                  <b>{c.title}</b>
                  <small>
                    {played ? (
                      <span className="jx-book-played"><PlayedGlyph /> {t('audiobooks.played')}</span>
                    ) : share > 0 && c.durationSec ? (
                      t('audiobooks.left', { time: clock(c.durationSec * (1 - share)) })
                    ) : c.durationSec ? (
                      clock(c.durationSec)
                    ) : null}
                  </small>
                  {share > 0 && !played && <i className="jx-book-bar" aria-hidden><span style={{ width: `${Math.round(share * 100)}%` }} /></i>}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {problem === 'offline' && <p className="jx-fine" role="status">{t('audiobooks.offline_saved')}</p>}
      {local ? <p className="jx-fine jx-book-credit">{t('audiobooks.from_library')}</p> : <p className="jx-fine jx-book-credit">{t('audiobooks.credit')}</p>}
    </div>
  )
}
