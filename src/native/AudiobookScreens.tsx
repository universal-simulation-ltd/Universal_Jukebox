// The Audiobooks tab (phone app; James, 2026-12-18: "Jukebox - could we add a
// audiobook tab. Is there a catalogue of license free audiobooks?"). LibriVox's
// public-domain books through the Internet Archive (`lib/audiobooks/archive.ts`):
// your shelf, a search, genres to browse, and a page per book with its chapters
// in reading order. The chapters play in the podcast player
// (`stores/audiobookStore.ts`), one after another.

import { useEffect, useMemo, useRef, useState } from 'react'
import { BottomSheet, ChipGroup, ChipToggle, SwipeGroup, SwipeRow, openThenFocus, useSearchRequests, useUndo } from '@unisim/sdk'
import { useT } from '../i18n'
import { navigate, type Route } from '../lib/route'
import { clock, totalTime } from '../lib/format'
import { haptic } from '../lib/haptics'
import { markTipSeen } from '../lib/tips'
import { fractionPlayed, isPlayed } from '../lib/podcasts/library'
import { BOOK_LANGUAGES, GENRES, PAGE_SIZE, bookLanguageFor, coverUrl, type Book, type BookHit, type BookLanguage, type Genre } from '../lib/audiobooks/archive'
import { chapterProgress, useAudiobookStore, useLibraryBooks, type ShelfBook } from '../stores/audiobookStore'
import { isLocalBookId, type LocalBook } from '../lib/audiobooks/local'
import { coverUrl as albumCoverUrl } from '../lib/art'
import { useLibraryWithBooks } from '../stores/libraryStore'
import { usePodcastStore } from '../stores/podcastStore'
import { useSettingsStore } from '../stores/settingsStore'
import { PullDrawer } from './PullDrawer'
import { PullHint, SearchBox } from './LibraryScreens'
import { Art } from './PodcastScreens'
import { UndoToast } from './UndoToast'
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

// ── Languages (James, 2026-12-18: "When choosing all languages show a few
// and then a ... with a search function for your language") ─────────────────

const ADDED_KEY = 'jukebox:audiobook-languages'

/** The languages added as chips from the search, kept on this phone. */
function loadAddedLanguages(): BookLanguage[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(ADDED_KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string' && BOOK_LANGUAGES.some((l) => l.key === k)) : []
  } catch {
    return []
  }
}
function saveAddedLanguages(keys: BookLanguage[]): void {
  try { localStorage.setItem(ADDED_KEY, JSON.stringify(keys)) } catch { /* private mode: for this visit only */ }
}

function capitalised(name: string, locale: string): string {
  return name ? name.charAt(0).toLocaleUpperCase(locale) + name.slice(1) : name
}

/** A language's name in the app's language, and in its own (so "Deutsch" finds German). */
function useLanguageNames(): { shown(key: string): string; own(key: string): string } {
  const t = useT()
  return useMemo(() => {
    let inApp: Intl.DisplayNames | null = null
    try { inApp = new Intl.DisplayNames([t.lang, 'en'], { type: 'language' }) } catch { inApp = null }
    // Three LibriVox languages phones have no name for: named here instead.
    const named: Record<string, string> = { grc: t('audiobooks.lang_grc'), cu: t('audiobooks.lang_cu'), enm: t('audiobooks.lang_enm') }
    const known = (name: string | undefined, key: string) => (name && name !== key ? name : '')
    const shown = (key: string) => named[key] ?? capitalised(known(inApp?.of(key), key) || key, t.lang)
    const own = (key: string) => {
      if (named[key]) return ''
      try { return capitalised(known(new Intl.DisplayNames([key], { type: 'language' }).of(key), key), key) } catch { return '' }
    }
    return { shown, own }
  }, [t])
}

/** Every language, searched by its name in the app's language, its own, or English. */
function LanguageSheet({ selected, added, onPick, onRemove, onClose }: {
  selected: BookLanguage
  /** The chips added from here, each with a way to take it away. */
  added: BookLanguage[]
  onPick(key: BookLanguage): void
  onRemove(key: BookLanguage): void
  onClose(): void
}) {
  const t = useT()
  const names = useLanguageNames()
  const english = useMemo(() => {
    try { return new Intl.DisplayNames(['en'], { type: 'language' }) } catch { return null }
  }, [])
  const [query, setQuery] = useState('')
  const q = query.trim().toLocaleLowerCase(t.lang)
  const rows = BOOK_LANGUAGES.map((l) => ({ ...l, name: names.shown(l.key), own: names.own(l.key) }))
  const shown = q
    ? rows.filter((l) => [l.name, l.own, english?.of(l.key) ?? ''].some((n) => n.toLocaleLowerCase(t.lang).includes(q)))
    : rows
  return (
    <BottomSheet label={t('audiobooks.languages_title')} title={t('audiobooks.languages_title')} onClose={onClose}>
      <SearchBox query={query} setQuery={setQuery} label={t('audiobooks.language_search')} />
      <ul className="jx-list jx-book-langs">
        {!q && (
          <li>
            <button type="button" className={`jx-row${selected === 'all' ? ' on' : ''}`} aria-pressed={selected === 'all'} onClick={() => onPick('all')}>
              <span><b>{t('audiobooks.lang_all')}</b></span>
            </button>
          </li>
        )}
        {shown.map((l) => {
          const chip = added.includes(l.key)
          return (
            <li key={l.key} className="jx-book-lang">
              <button type="button" className={`jx-row${selected === l.key ? ' on' : ''}`} aria-pressed={selected === l.key} onClick={() => onPick(l.key)}>
                <span>
                  <b>{l.name}</b>
                  <small>{[l.own && l.own !== l.name ? l.own : '', t.plural('audiobooks.books', l.books), chip ? t('audiobooks.chip_added') : ''].filter(Boolean).join(' · ')}</small>
                </span>
              </button>
              {added.includes(l.key) && (
                <button type="button" className="jx-book-lang-x" aria-label={t('audiobooks.remove_chip', { language: l.name })} onClick={() => onRemove(l.key)}>
                  ✕
                </button>
              )}
            </li>
          )
        })}
        {shown.length === 0 && <li><p className="jx-empty">{t('audiobooks.no_language', { query: query.trim() })}</p></li>}
      </ul>
    </BottomSheet>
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
export function BookCover({ book, className }: { book: Book; className: string }) {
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
        const v = h.version
        return (
          <li key={h.id}>
            <button type="button" className="jx-row" onClick={() => navigate({ view: 'audiobooks', book: h.id })}>
              <HitCover id={h.id} />
              <span>
                <b>{h.title}</b>
                <small>{[h.author, h.durationSec ? totalTime([h]) : '', h.year ? String(h.year) : '', v ? t('audiobooks.version', { n: t.num(v) }) : '', h.fullCast ? t('audiobooks.full_cast') : ''].filter(Boolean).join(' · ')}</small>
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
function useBookSearch(term: string, genre: Genre | null, language: BookLanguage, fullCast: boolean) {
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
      const found = await search({ term, genre: genre ?? undefined, language, fullCast, page: p })
      if (n !== asked.current) return
      setHits((was) => {
        const all = p === 1 ? found : [...was, ...found.filter((f) => !was.some((w) => w.id === f.id))]
        return all
      })
      // A short page is the last (2026-12-18: More books showed under two French full-cast books).
      setMore(found.length >= PAGE_SIZE)
      setPage(p)
    } catch {
      if (n === asked.current) setFailed(true)
    } finally {
      if (n === asked.current) setBusy(false)
    }
  }

  // ⚠️ A new filter empties the list at once (James, 2026-12-18: "many full
  // cast in French"). The Archive can take seconds to answer on a phone, and
  // until it did, the last list stayed under the new heading: ordinary French
  // books shown as Full cast. Typing keeps the list while the words change.
  const filters = `${genre ?? ''}|${language}|${fullCast}`
  const shownFor = useRef(filters)
  if (shownFor.current !== filters) {
    shownFor.current = filters
    asked.current++
    setHits([])
    setMore(false)
    setFailed(false)
    setBusy(true)
  }

  useEffect(() => {
    // Asked once typing pauses.
    const timer = setTimeout(() => void run(1), term ? 450 : 0)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run reads the current term, genre and language
  }, [term, genre, language, fullCast])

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

  const [fullCast, setFullCast] = useState(false)
  // ⚠️ FOLDED AWAY ONCE THERE IS A SHELF (James, 2026-12-20: "once you have
  // something on your shelf have an explore button below to open up the
  // section"): the shelf is what somebody comes back for, so the browsing
  // waits behind Explore. With nothing on the shelf it is the page; a search
  // shows its results whatever this says.
  const [exploring, setExploring] = useState(false)
  const found = useBookSearch(q, q ? null : genre, language, !q && fullCast)
  // Your language and English, then the languages you added from the search,
  // then All languages, which opens that search (James, 2026-12-18). Picking
  // a language there adds its chip; the search takes one away again.
  const names = useLanguageNames()
  const [pickingLanguage, setPickingLanguage] = useState(false)
  const base: BookLanguage[] = ownLanguage === 'en' ? ['en'] : [ownLanguage, 'en']
  const [added, setAdded] = useState<BookLanguage[]>(() => loadAddedLanguages().filter((k) => !base.includes(k)))
  const keepAdded = (next: BookLanguage[]) => { setAdded(next); saveAddedLanguages(next) }
  const pickLanguage = (key: BookLanguage) => {
    if (key !== 'all' && !base.includes(key) && !added.includes(key)) keepAdded([...added, key])
    setLanguage(key)
    setPickingLanguage(false)
    haptic('tap')
  }
  const dropLanguage = (key: BookLanguage) => {
    keepAdded(added.filter((k) => k !== key))
    if (language === key) setLanguage(ownLanguage)
    haptic('tap')
  }
  const languages = [...base, ...added]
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

      {!q && shelf.length > 0 && (
        <div className="jx-actions one">
          <button type="button" className="jx-btn" aria-expanded={exploring} onClick={() => { setExploring(!exploring); haptic('tap') }}>
            {t('audiobooks.explore')}
          </button>
        </div>
      )}

      {(q || shelf.length === 0 || exploring) && <>
      <p className="jx-label">{q ? t('audiobooks.results') : [genre ? t(`audiobooks.genre_${genre}`) : fullCast ? '' : t('audiobooks.popular'), fullCast ? t('audiobooks.full_cast') : ''].filter(Boolean).join(' · ')}</p>
      {/* The language, then the genres: tap a lit genre to go back to the most popular. */}
      <ChipGroup className="jx-book-chips" role="group" aria-label={t('audiobooks.language')}>
        {languages.map((l) => (
          <ChipToggle key={l} selected={language === l} onClick={() => { setLanguage(l); haptic('tap') }}>
            {names.shown(l)}
          </ChipToggle>
        ))}
        <ChipToggle selected={language === 'all'} onClick={() => { setPickingLanguage(true); haptic('tap') }}>
          {t('audiobooks.lang_all')}
        </ChipToggle>
      </ChipGroup>
      {pickingLanguage && (
        <LanguageSheet
          selected={language}
          added={added}
          onPick={pickLanguage}
          onRemove={dropLanguage}
          onClose={() => setPickingLanguage(false)}
        />
      )}
      {!q && (
        <ChipGroup className="jx-book-chips" role="group" aria-label={t('audiobooks.genres')}>
          {/* Full cast goes with any genre (James, 2026-12-18). */}
          <ChipToggle selected={fullCast} onClick={() => { setFullCast(!fullCast); haptic('tap') }}>
            {t('audiobooks.full_cast')}
          </ChipToggle>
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
      </>}
      {undo.item && <UndoToast text={undo.item.text} of={undo.item} onUndo={() => void undo.undo()} onDismiss={undo.dismiss} />}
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
  const removeFromShelf = useAudiobookStore((s) => s.remove)
  const loading = useAudiobookStore((s) => !!s.loading[id])
  const problem = useAudiobookStore((s) => s.problems[id])
  const add = useAudiobookStore((s) => s.add)
  const play = useAudiobookStore((s) => s.play)
  const resume = useAudiobookStore((s) => s.resume)
  const lib = usePodcastStore((s) => s.lib)
  const player = usePodcastStore((s) => s.player)
  const toggle = usePodcastStore((s) => s.toggle)
  const chapterOnly = useSettingsStore((s) => s.bookChapterOnly)
  const setSetting = useSettingsStore((s) => s.set)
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

      <div className="jx-actions jx-book-actions">
        {playingHere ? (
          <button type="button" className="jx-btn primary" onClick={toggle}>
            <IconPause /> {t('audiobooks.pause')}
          </button>
        ) : (
          <button type="button" className="jx-btn primary" onClick={() => void resume(book)}>
            <IconPlay /> {!next ? t('audiobooks.listen_again') : started ? t('audiobooks.continue') : t('audiobooks.start')}
          </button>
        )}
        {/* Add to shelf, then Remove from shelf (James, 2026-12-18). */}
        {!local && (
          <button type="button" className="jx-btn" aria-pressed={onShelf} onClick={() => { if (onShelf) removeFromShelf([book.id]); else add(book); haptic('tap') }}>
            {t(onShelf ? 'audiobooks.unshelve' : 'audiobooks.add')}
          </button>
        )}
      </div>

      <p className="jx-label">{t('audiobooks.chapters_heading')}</p>
      {/* Read on, or stop after each chapter (James, 2026-12-28). One choice for every book. */}
      {book.chapters.length > 1 && (
        <ChipGroup className="jx-book-chips" role="group" aria-label={t('audiobooks.chapter_end')}>
          {[false, true].map((only) => (
            <ChipToggle key={String(only)} selected={chapterOnly === only} onClick={() => { setSetting('bookChapterOnly', only); haptic('tap') }}>
              {t(only ? 'audiobooks.chapter_only' : 'audiobooks.continuous')}
            </ChipToggle>
          ))}
        </ChipGroup>
      )}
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
