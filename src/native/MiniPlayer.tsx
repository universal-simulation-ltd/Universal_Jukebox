// MiniPlayer.tsx — what's playing, docked above the tab bar. Tap it for the
// record full screen; play/pause and next without leaving the library (hold
// next to run on through the song — `lib/holdToSeek.ts`). The
// website's player bar gestures too: swipe left for the next song, right for
// the one before, up for the record.
//
// With nothing loaded it still shows (James, 2026-12-11: "the pill shows what
// was played last and if there's no resume track it could show a random one
// with 'suggested listen'"): the song you were on, where you left it, or a
// song at random marked Suggested listen, whose ⏭ picks another. Play (or a
// tap) puts it on. This replaced the phone's "Resume listening" / "Listen to
// this" cards above the lists (`PHONE` in lib/resume.ts).
//
// Swiped down, deliberately, it goes away (`pillAway.ts`): paused, with Undo.

import { useMemo, useRef, useState } from 'react'
import { ResumeChooser, useMiniHold } from './ResumeChooser'
import Cover from '../components/Cover'
import Record45 from '../components/Record45'
import { useHoldToSeek } from '../lib/holdToSeek'
import { navigate } from '../lib/route'
import { useLibraryStore } from '../stores/libraryStore'
import { currentTrack, usePlayerStore } from '../stores/playerStore'
import { IconNext, IconPause, IconPlay } from './icons'
import { shownName } from '../lib/format'
import { readSession } from '../lib/session'
import { sortAlbumTracks } from '../stores/libraryStore'
import type { Album, Track } from '../lib/types'
import { useT } from '../i18n'
import { usePillSwipeAway } from './pillAway'

type Idle = { kind: 'resume' | 'suggest'; track: Track; album: Album | undefined; sec: number }

/** One random pick for the life of the app, so the pill doesn't change as it re-renders; ⏭ picks again. */
let suggestedId: string | null = null

/**
 * What the pill offers while nothing is loaded (`active`): the saved session's
 * song, or else a random one, from an album with a cover where there is one.
 */
function useIdlePill(active: boolean): { idle: Idle | null; another: () => void } {
  const tracks = useLibraryStore((s) => s.tracks)
  const albums = useLibraryStore((s) => s.albums)
  const [shuffles, setShuffles] = useState(0)
  // Read again each time the pill goes idle: it shows where you WERE.
  const session = useMemo(() => (active ? readSession() : null), [active])
  const idle = useMemo<Idle | null>(() => {
    if (!active || tracks.length === 0) return null
    const saved = session ? tracks.find((t) => t.id === session.trackId) : undefined
    if (saved && session) return { kind: 'resume', track: saved, album: albums.find((a) => a.id === saved.albumId), sec: session.sec }
    let track = shuffles === 0 && suggestedId ? tracks.find((t) => t.id === suggestedId) : undefined
    if (!track) {
      const covered = new Set(albums.filter((a) => a.cover).map((a) => a.id))
      const others = tracks.filter((t) => t.id !== suggestedId)
      const pool = others.filter((t) => covered.has(t.albumId))
      const from = pool.length > 0 ? pool : others.length > 0 ? others : tracks
      track = from[Math.floor(Math.random() * from.length)]
      suggestedId = track.id
    }
    return { kind: 'suggest', track, album: albums.find((a) => a.id === track.albumId), sec: 0 }
  }, [active, session, tracks, albums, shuffles])
  return { idle, another: () => setShuffles((n) => n + 1) }
}

export function MiniPlayer() {
  const t = useT()
  const track = usePlayerStore(currentTrack)
  const playing = usePlayerStore((s) => s.playing)
  const loading = usePlayerStore((s) => s.loading)
  const currentSec = usePlayerStore((s) => s.currentSec)
  const durationSec = usePlayerStore((s) => s.durationSec)
  const toggle = usePlayerStore((s) => s.toggle)
  const next = usePlayerStore((s) => s.next)
  const previous = usePlayerStore((s) => s.previous)
  const touch = useRef<{ x: number; y: number; swiped: boolean } | null>(null)
  const album = useLibraryStore((s) => (track ? s.albums.find((a) => a.id === track.albumId) : undefined))
  const nextButton = useHoldToSeek(1, next)
  // A hold: resume the music or the last podcast (`ResumeChooser`).
  const [choosing, setChoosing] = useState(false)
  const hold = useMiniHold(() => setChoosing(true))
  const { idle, another } = useIdlePill(!track)
  const resume = usePlayerStore((s) => s.resume)
  const playTracks = usePlayerStore((s) => s.playTracks)
  const allTracks = useLibraryStore((s) => s.tracks)
  const idleAlbum = idle?.album
  const away = usePillSwipeAway()

  if (!track && !idle) return null
  /** Put the idle pill's song on: the session where it stopped, or the suggestion's album from that song. */
  const start = () => {
    if (!idle) return
    if (idle.kind === 'resume') return resume()
    const albumTracks = sortAlbumTracks(allTracks.filter((t) => t.albumId === idle.track.albumId))
    playTracks(albumTracks, Math.max(0, albumTracks.findIndex((t) => t.id === idle.track.id)))
  }
  const shown = track ?? idle!.track
  const shownAlbum = track ? album : idleAlbum
  const length = track ? durationSec : idle!.track.durationSec ?? 0
  const progress = length > 0 ? Math.min(1, (track ? currentSec : idle!.sec) / length) : 0

  return (
    <div className={`jx-mini${playing ? ' playing' : ''}${away.className}`} style={away.style} {...away.handlers} data-swipe-x>
      <button
        type="button"
        className="jx-mini-open"
        onClick={() => {
          // The tap a swipe or a hold ends with is not also a tap.
          if (hold.consumed()) return
          if (touch.current?.swiped) return void (touch.current = null)
          if (!track) return start()
          navigate({ view: 'playing' })
        }}
        onTouchMove={hold.handlers.onTouchMove}
        onTouchCancel={hold.handlers.onTouchCancel}
        onContextMenu={hold.handlers.onContextMenu}
        onTouchStart={(e) => {
          hold.handlers.onTouchStart(e)
          const t = e.touches[0]
          touch.current = { x: t.clientX, y: t.clientY, swiped: false }
        }}
        onTouchEnd={(e) => {
          hold.handlers.onTouchEnd()
          const begun = touch.current
          const t = e.changedTouches[0]
          if (!begun || !t || !track) return
          const dx = t.clientX - begun.x
          const dy = t.clientY - begun.y
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            begun.swiped = true
            if (dx < 0) next()
            else previous()
          } else if (dy < -40 && Math.abs(dy) > Math.abs(dx)) {
            begun.swiped = true
            navigate({ view: 'playing' })
          }
        }}
        aria-label={track ? t('native.mini_open', { title: track.title }) : t('native.mini_play', { title: shown.title })}
      >
        {/* Pill B (James, 2026-12-06): the record peeks out of its sleeve
            and spins while it plays, and slides back in on pause, as holding
            a Latest card does. */}
        <span className="jx-mini-sleeve" aria-hidden>
          <span className="jx-mini-record"><Record45 album={shownAlbum} /></span>
          <Cover album={shownAlbum} className="jx-mini-cover" />
        </span>
        <span className="jx-mini-words">
          <b>{shown.title}</b>
          <small>
            {idle?.kind === 'suggest' && !track ? `${t('native.suggested_listen')} · ` : ''}
            {shownName(shown.artist ?? shown.albumArtist ?? shownAlbum?.artist)}
          </small>
          <i className="jx-mini-line" aria-hidden><i style={{ transform: `scaleX(${progress})` }} /></i>
        </span>
      </button>
      <button type="button" className="jx-mini-btn" onClick={track ? toggle : start} aria-label={playing ? t('common.pause') : t('common.play')} aria-busy={loading || undefined}>
        {playing ? <IconPause /> : <IconPlay />}
      </button>
      {track ? (
        <button type="button" className="jx-mini-btn jx-hold-seek" {...nextButton} aria-label={t('native.next_song')}>
          <IconNext />
        </button>
      ) : idle?.kind === 'suggest' ? (
        <button type="button" className="jx-mini-btn" onClick={another} aria-label={t('library.another_song')}>
          <IconNext />
        </button>
      ) : null}
      {choosing && <ResumeChooser onClose={() => setChoosing(false)} />}
    </div>
  )
}
