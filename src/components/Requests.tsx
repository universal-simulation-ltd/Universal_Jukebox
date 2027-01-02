import { useEffect, useMemo, useRef, useState } from 'react'
import { installChipStyles, useBackCloses } from '@unisim/sdk'
import Cover from './Cover'
import CoverFan from './CoverFan'
import Record45 from './Record45'
import { ShelfRow } from './Shelf'
import { useT, type MessageKey } from '../i18n'
import {
  IPhoneBrowserError, KIND_LABEL, TITLE_MAX, artBlob, findInLibrary, indexLibrary, keepArt, requestsInOrder, searchArt,
  type ArtResult, type MusicRequest, type RequestKind,
} from '../lib/requests'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { useRequestsStore } from '../stores/requestsStore'
import type { Album } from '../lib/types'
import { useDialogFocus } from '../lib/useDialogFocus'

// The Jukebox tab's requests shelf: music to add to the library, standing as records in the
// picture you picked, ticked off when the library has it — the rules are
// `lib/requests.ts` (James, 2026-09-26).
//
// ⚠️ IT LOOKS LIKE A WANT LIST, NOT A SHELF OF RECORDS (James, 2026-09-27:
// "Make the request shelf look a bit different visually"): a tinted panel
// with a steel rail instead of wood. And a request is something you DON'T
// have, so it is drawn in full colour until it is ticked, and a ticked one is
// shaded out ("allow them to select it and then tick it and it shades out the
// item").

/** Two taps on one kind within this long make it the default — the tabs' rule. */
const DOUBLE_TAP_MS = 350
const PLUS = { plus: true } as const
type Slot = MusicRequest | typeof PLUS
const isPlus = (slot: Slot): slot is typeof PLUS => slot === PLUS

// The suite's Orbit chips (SDK chipStyles, slanted ends), as on the shelves
// above. Got it and Remove are ordinary actions, so neither is green or red
// (BRANDING.md → Chips); the green tick on the cover says it was got.
const pill = 'u-chip disabled:opacity-40'
installChipStyles()

/** Each kind's tooltip in the switch — whole sentences, one per kind. */
const KIND_DEFAULT: Record<RequestKind, MessageKey> = {
  track: 'shelves.kind_default_track', album: 'shelves.kind_default_album', artist: 'shelves.kind_default_artist',
}
const KIND_DOUBLE_TAP: Record<RequestKind, MessageKey> = {
  track: 'shelves.kind_double_tap_track', album: 'shelves.kind_double_tap_album', artist: 'shelves.kind_double_tap_artist',
}

/** Why a picture could not be had — kept as a kind, so the words follow a language switch. */
type RequestError = 'iphone' | 'search' | 'download'
const ERROR_TEXT: Record<RequestError, MessageKey> = {
  iphone: 'shelves.error_iphone_browser', search: 'shelves.error_search', download: 'shelves.error_download',
}

/** Who by, for a caption: "Album · The Beatles". */
function describe(r: MusicRequest): string {
  return r.kind === 'artist' ? KIND_LABEL.artist : [KIND_LABEL[r.kind], r.artist].filter(Boolean).join(' · ')
}

export default function Requests() {
  const t = useT()
  const requests = useRequestsStore((s) => s.requests)
  const setGot = useRequestsStore((s) => s.setGot)
  const remove = useRequestsStore((s) => s.remove)
  const clearGot = useRequestsStore((s) => s.clearGot)
  const tracks = useLibraryStore((s) => s.tracks)
  const albums = useLibraryStore((s) => s.albums)
  const playTracks = usePlayerStore((s) => s.playTracks)
  const [adding, setAdding] = useState(false)
  const [about, setAbout] = useState(false)

  const ordered = useMemo(() => requestsInOrder(requests), [requests])
  const index = useMemo(() => indexLibrary(tracks, albums), [tracks, albums])
  // One stand-in album per request, so its picture is a record's label like any
  // other — and made once, because `Cover` mints one URL per album id.
  const sleeves = useMemo(() => {
    const map = new Map<string, Album>()
    for (const r of requests) {
      map.set(r.id, { id: `request:${r.id}`, title: r.title, artist: r.artist ?? r.title, trackCount: 0, cover: artBlob(r.art) })
    }
    return map
  }, [requests])
  const got = requests.filter((r) => r.gotAt).length
  const toGet = requests.length - got
  const slots: Slot[] = [...ordered, PLUS]

  return (
    <section
      aria-label={t('shelves.your_requests')}
      className="overflow-hidden rounded-3xl bg-sky-50/80 py-4 ring-1 ring-sky-200/80 dark:bg-sky-950/25 dark:ring-sky-900/60"
    >
      <div className="mb-1 flex items-center justify-between gap-2 px-4">
        <p className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 text-[14px] font-semibold text-slate-900 dark:text-slate-100">
          <svg viewBox="0 0 20 20" className="h-4 w-4 text-sky-600 dark:text-sky-400" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M6 3.5h8a1 1 0 0 1 1 1v12l-5-3-5 3v-12a1 1 0 0 1 1-1z" />
          </svg>
          {t('shelves.requests')}
          <span className="font-normal text-slate-500 dark:text-slate-400">
            {toGet > 0 ? t.plural('shelves.n_to_add_to_library', toGet) : requests.length === 0 ? t('shelves.to_add_to_library') : t('shelves.all_added')}
          </span>
        </p>
        {/* ⓘ: what the shelf is for (James, 2026-12-18). */}
        <button
          type="button"
          onClick={() => setAbout(!about)}
          aria-expanded={about}
          aria-label={t('shelves.requests_about_label')}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold text-sky-700 ring-1 ring-sky-300 dark:text-sky-300 dark:ring-sky-800"
        >
          i
        </button>
        <div className="flex shrink-0 items-center gap-1.5">
          {got > 0 && (
            <button
              type="button"
              onClick={clearGot}
              className={pill}
            >
              {t.plural('shelves.clear_added', got)}
            </button>
          )}
        </div>
      </div>
      {about && (
        <p className="mx-4 mb-2 flex items-start gap-2 rounded-2xl bg-white/70 px-3 py-2 text-[13px] text-slate-700 dark:bg-slate-900/50 dark:text-slate-300">
          <span className="min-w-0 flex-1">{t('shelves.requests_about')}</span>
          <button type="button" onClick={() => setAbout(false)} aria-label={t('common.close')} className="shrink-0 px-1 text-slate-500">✕</button>
        </p>
      )}
      <ShelfRow<Slot>
        items={slots}
        label={t('shelves.requests')}
        size="record"
        rail="steel"
        verb="choose"
        keyOf={(s) => (isPlus(s) ? 'plus' : s.id)}
        nameOf={(s) => (isPlus(s) ? t('shelves.requests') : s.title)}
        labelOf={(s) => (isPlus(s) ? t('shelves.request_plus_label') : undefined)}
        artOf={(s) => (isPlus(s) ? undefined : sleeves.get(s.id))}
        render={(s) =>
          isPlus(s) ? (
            <span className="flex aspect-square w-full items-center justify-center rounded-full border-2 border-dashed border-slate-300 bg-white/40 text-slate-400 dark:border-slate-600 dark:bg-slate-900/30 dark:text-slate-500">
              <svg viewBox="0 0 24 24" className="h-1/3 w-1/3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                <path d="M12 5v14M5 12h14" />
              </svg>
            </span>
          ) : (
            <span className="relative block">
              {/* Got: shaded out, its job done. */}
              <span className={`block transition duration-300 ${s.gotAt ? 'opacity-40 grayscale' : ''}`}>
                <RequestArt request={s} sleeve={sleeves.get(s.id)} />
              </span>
              {s.gotAt && (
                <span className="absolute top-[6%] right-[6%] flex h-[22%] w-[22%] items-center justify-center rounded-full bg-emerald-500 text-white shadow-md ring-2 ring-white dark:ring-slate-950" aria-hidden>
                  <svg viewBox="0 0 20 20" className="h-3/5 w-3/5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                  </svg>
                </span>
              )}
            </span>
          )
        }
        direct={(s) => isPlus(s)}
        // A request's buttons follow the one in the middle (`below`), so a tap
        // on it has nothing left to do (James, 2026-09-27).
        open={(s) => {
          if (isPlus(s)) setAdding(true)
        }}
        below={(s) => {
          if (isPlus(s)) return null
          const found = findInLibrary(s, index)
          return (
            <>
              <button
                type="button"
                onClick={() => setGot(s.id, !s.gotAt)}
                aria-pressed={!!s.gotAt}
                className={pill}
              >
                {s.gotAt ? t('shelves.not_got_yet') : t('shelves.got_it')}
              </button>
              {found.length > 0 && (
                <button type="button" onClick={() => playTracks(found, 0)} className={pill}>
                  ▶ {t('common.play')}
                </button>
              )}
              <button
                type="button"
                onClick={() => remove(s.id)}
                className={pill}
              >
                {t('common.remove')}
              </button>
            </>
          )
        }}
        caption={(s) =>
          isPlus(s)
            ? {
                title: requests.length > 0 ? t('shelves.request_another') : t('shelves.nothing_requested'),
                detail: t('shelves.requests_explainer'),
              }
            : {
                title: s.title,
                detail: t(s.gotAt ? 'shelves.request_caption_got' : 'shelves.request_caption_to_get', { what: describe(s) }),
              }
        }
      />
      {adding && <RequestDialog onClose={() => setAdding(false)} />}
    </section>
  )
}

/**
 * What kind of request it is, at a glance (James, 2026-09-27: "artist show
 * fanned out albums of that artist (use generic albums behind the artist
 * image), album show one square of chosen image, track show the vinyl disc
 * with their chosen image so you can visually see the type of request").
 */
function RequestArt({ request, sleeve }: { request: MusicRequest; sleeve: Album | undefined }) {
  if (request.kind === 'track') return <Record45 album={sleeve} />
  if (request.kind === 'album') {
    return (
      <span className="flex aspect-square w-full items-end justify-center">
        <Cover album={sleeve} className="aspect-square w-[88%] shadow-lg ring-1 ring-slate-900/10 dark:ring-white/10" />
      </span>
    )
  }
  // Two plain sleeves behind the picked one: an artist is several records.
  const generic = (n: number): Album => ({ id: `request-generic:${request.id}:${n}`, title: '', artist: '', trackCount: 0, cover: null })
  return (
    <span className="flex aspect-square w-full items-end justify-center">
      <CoverFan albums={sleeve ? [sleeve, generic(1), generic(2)] : [generic(0), generic(1), generic(2)]} className="aspect-square w-[80%]" />
    </span>
  )
}

/** Say what to get, and — if you like — find its picture. */
function RequestDialog({ onClose }: { onClose(): void }) {
  const t = useT()
  const dialogRef = useDialogFocus()
  const add = useRequestsStore((s) => s.add)
  const defaultKind = useRequestsStore((s) => s.defaultKind)
  const setDefaultKind = useRequestsStore((s) => s.setDefaultKind)
  const [kind, setKind] = useState<RequestKind>(defaultKind)
  const lastTap = useRef<{ kind: RequestKind; at: number } | null>(null)
  const [title, setTitle] = useState('')
  const [artist, setArtist] = useState('')
  const [results, setResults] = useState<ArtResult[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [chosen, setChosen] = useState<ArtResult | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<RequestError | null>(null)
  const words = kind === 'artist' ? title : [title, artist].filter((w) => w.trim()).join(' ')

  useBackCloses(onClose)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const search = async () => {
    if (!words.trim()) return
    setSearching(true)
    setError(null)
    try {
      setResults(await searchArt(kind, words))
    } catch (e) {
      setError(e instanceof IPhoneBrowserError ? 'iphone' : 'search')
    } finally {
      setSearching(false)
    }
  }

  const save = async () => {
    const name = title.trim()
    if (!name) return
    setSaving(true)
    setError(null)
    let art: string | undefined
    if (chosen) {
      try {
        art = await keepArt(chosen.image)
      } catch {
        setSaving(false)
        setError('download')
        return
      }
    }
    add({ kind, title: name.slice(0, TITLE_MAX), ...(kind !== 'artist' && artist.trim() ? { artist: artist.trim().slice(0, TITLE_MAX) } : {}), ...(art ? { art } : {}) })
    onClose()
  }


  return (
    <div
      role="dialog"
      ref={dialogRef}
      tabIndex={-1}
      aria-modal="true"
      aria-label={t('shelves.request_music')}
      className="outline-none fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 sm:items-center"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-lg flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <p className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">{t('shelves.request_music')}</p>
          <button type="button" onClick={onClose} className="text-[13px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100">
            {t('common.cancel')}
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <div role="radiogroup" aria-label={t('shelves.what_to_get')} className="flex gap-1 rounded-full bg-slate-100 p-1 dark:bg-slate-800">
            {(['track', 'album', 'artist'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => {
                  // A double tap makes this what a new request starts as.
                  const now = performance.now()
                  const last = lastTap.current
                  lastTap.current = { kind: k, at: now }
                  if (last && last.kind === k && now - last.at < DOUBLE_TAP_MS) {
                    lastTap.current = null
                    setDefaultKind(k)
                  }
                  if (k === kind) return
                  setKind(k)
                  setResults(null)
                  setChosen(null)
                }}
                title={t(defaultKind === k ? KIND_DEFAULT[k] : KIND_DOUBLE_TAP[k])}
                className={`flex-1 touch-manipulation rounded-full px-3 py-1 text-[13px] font-medium transition ${
                  kind === k ? 'bg-white shadow-sm dark:bg-slate-950' : ''
                } ${
                  defaultKind === k
                    ? 'text-orange-700 dark:text-orange-400'
                    : kind === k
                      ? 'text-slate-900 dark:text-slate-100'
                      : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <p className="-mt-1 text-center text-[11px] text-slate-500 dark:text-slate-400">
            {t('shelves.double_tap_hint')}
          </p>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              void search()
            }}
          >
            <span className="u-field u-field--sm">
              <input
                autoFocus
                value={title}
                maxLength={TITLE_MAX}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t(kind === 'artist' ? 'shelves.field_artist' : kind === 'album' ? 'shelves.field_album' : 'shelves.field_song')}
                aria-label={t(kind === 'artist' ? 'shelves.field_artist' : kind === 'album' ? 'shelves.field_album_title' : 'shelves.field_song_title')}
                className="min-w-0"
              />
            </span>
            {kind !== 'artist' && (
              <span className="u-field u-field--sm">
                <input
                  value={artist}
                  maxLength={TITLE_MAX}
                  onChange={(e) => setArtist(e.target.value)}
                  placeholder={t('shelves.field_artist_optional')}
                  aria-label={t('shelves.field_artist')}
                  className="min-w-0"
                />
              </span>
            )}
            <button type="submit" disabled={!words.trim() || searching} className={pill}>
              {searching ? t('shelves.searching') : t('shelves.find_a_picture')}
            </button>
            <p className="text-[11.5px] leading-snug text-slate-500 dark:text-slate-400">
              {t('shelves.picture_privacy')}
            </p>
          </form>
          {results && results.length === 0 && (
            <p className="text-[13px] text-slate-500 dark:text-slate-400">{t('shelves.no_pictures')}</p>
          )}
          {results && results.length > 0 && (
            <>
              {kind === 'artist' && (
                <p className="text-[12px] text-slate-500 dark:text-slate-400">{t('shelves.pick_cover_for_artist')}</p>
              )}
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {results.map((r) => {
                  const on = chosen?.image === r.image
                  return (
                    <li key={r.image}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => {
                          if (on) return setChosen(null)
                          setChosen(r)
                          // Apple's spelling is better for matching than what was
                          // typed — take it, and it can still be edited above.
                          if (r.title) setTitle(r.title.slice(0, TITLE_MAX))
                          if (kind !== 'artist' && r.artist) setArtist(r.artist.slice(0, TITLE_MAX))
                        }}
                        className="block w-full text-left"
                      >
                        <img
                          src={r.thumb}
                          alt=""
                          referrerPolicy="no-referrer"
                          className={`aspect-square w-full rounded-lg bg-slate-200 object-cover dark:bg-slate-800 ${on ? 'ring-4 ring-orange-500' : ''}`}
                        />
                        <span className="mt-1 block truncate text-[11.5px] font-medium text-slate-800 dark:text-slate-100">{r.title}</span>
                        <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {[kind === 'artist' ? r.album ?? '' : r.artist, r.year].filter(Boolean).join(' · ')}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
          {error && <p className="text-[13px] text-red-700 dark:text-red-400">{t(ERROR_TEXT[error])}</p>}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-800">
          <button
            type="button"
            onClick={() => void save()}
            disabled={!title.trim() || saving}
            className="rounded-full bg-gradient-to-br from-[#FE8C01] to-[#E05504] px-4 py-1.5 text-[13px] font-semibold text-white shadow-sm disabled:opacity-50"
          >
            {saving ? t('shelves.adding') : chosen ? t('shelves.add_with_picture') : t('shelves.add_request')}
          </button>
        </div>
      </div>
    </div>
  )
}
