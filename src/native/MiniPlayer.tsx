// MiniPlayer.tsx — what's playing, docked above the tab bar. Tap it for the
// record full screen; play/pause and next without leaving the library (hold
// next to run on through the song — `lib/holdToSeek.ts`). The
// website's player bar gestures too: swipe left for the next song, right for
// the one before, up for the record.

import { useRef, useState } from 'react'
import { ResumeChooser, useMiniHold } from './ResumeChooser'
import Cover from '../components/Cover'
import Record45 from '../components/Record45'
import { useHoldToSeek } from '../lib/holdToSeek'
import { navigate } from '../lib/route'
import { useLibraryStore } from '../stores/libraryStore'
import { currentTrack, usePlayerStore } from '../stores/playerStore'
import { IconNext, IconPause, IconPlay } from './icons'
import { shownName } from '../lib/format'
import { useT } from '../i18n'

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

  if (!track) return null
  const progress = durationSec > 0 ? Math.min(1, currentSec / durationSec) : 0

  return (
    <div className={`jx-mini${playing ? ' playing' : ''}`}>
      <button
        type="button"
        className="jx-mini-open"
        onClick={() => {
          // The tap a swipe or a hold ends with is not also a tap.
          if (hold.consumed()) return
          if (touch.current?.swiped) return void (touch.current = null)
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
          const start = touch.current
          const t = e.changedTouches[0]
          if (!start || !t) return
          const dx = t.clientX - start.x
          const dy = t.clientY - start.y
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            start.swiped = true
            if (dx < 0) next()
            else previous()
          } else if (dy < -40 && Math.abs(dy) > Math.abs(dx)) {
            start.swiped = true
            navigate({ view: 'playing' })
          }
        }}
        aria-label={t('native.mini_open', { title: track.title })}
      >
        {/* Pill B (James, 2026-12-06): the record peeks out of its sleeve
            and spins while it plays, and slides back in on pause, as holding
            a Latest card does. */}
        <span className="jx-mini-sleeve" aria-hidden>
          <span className="jx-mini-record"><Record45 album={album} /></span>
          <Cover album={album} className="jx-mini-cover" />
        </span>
        <span className="jx-mini-words">
          <b>{track.title}</b>
          <small>{shownName(track.artist ?? track.albumArtist ?? album?.artist)}</small>
          <i className="jx-mini-line" aria-hidden><i style={{ transform: `scaleX(${progress})` }} /></i>
        </span>
      </button>
      <button type="button" className="jx-mini-btn" onClick={toggle} aria-label={playing ? t('common.pause') : t('common.play')} aria-busy={loading || undefined}>
        {playing ? <IconPause /> : <IconPlay />}
      </button>
      <button type="button" className="jx-mini-btn jx-hold-seek" {...nextButton} aria-label={t('native.next_song')}>
        <IconNext />
      </button>
      {choosing && <ResumeChooser onClose={() => setChoosing(false)} />}
    </div>
  )
}
