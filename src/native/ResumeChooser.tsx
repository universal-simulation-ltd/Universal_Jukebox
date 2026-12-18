// ResumeChooser.tsx — a hold on the mini player (James, 2026-12-05: "If long
// tapping the play resume bar at the bottom, show the options of resume
// playing the music, resume playing the last podcast"). A sheet with the music
// (the song on the deck, else the last session's) and the last podcast
// episode; a tap plays that one, which stops the other and takes the mini
// player. A row is left out when there is nothing of that kind to resume.
// The audiobook too (James, 2026-12-18): books play in the podcast player, so
// the last podcast episode is remembered apart from them (`LAST_PODCAST`).

import { useMemo, useRef } from 'react'
import { BottomSheet } from '@unisim/sdk'
import Cover from '../components/Cover'
import { useT } from '../i18n'
import { haptic } from '../lib/haptics'
import { readSession } from '../lib/session'
import { shownName } from '../lib/format'
import { useLibraryStore } from '../stores/libraryStore'
import { currentTrack, usePlayerStore } from '../stores/playerStore'
import { usePodcastStore } from '../stores/podcastStore'
import { chapterProgress, lastBook, useAudiobookStore } from '../stores/audiobookStore'
import { bookIdOf } from '../lib/audiobooks/archive'
import { BookCover } from './AudiobookScreens'
import type { EpisodeRef } from '../lib/podcasts/library'
import { Art } from './PodcastScreens'
import { IconPause, IconPlay } from './icons'

const LAST_PODCAST = 'jukebox:last-podcast'

/** The last podcast episode put on, kept apart from the books that share its player. */
function rememberPodcast(ref: EpisodeRef | null): void {
  if (!ref || bookIdOf(ref.feedUrl)) return
  try { localStorage.setItem(LAST_PODCAST, JSON.stringify(ref)) } catch { /* private mode */ }
}
rememberPodcast(usePodcastStore.getState().lib.current)
usePodcastStore.subscribe((now, before) => {
  if (now.lib.current !== before.lib.current) rememberPodcast(now.lib.current)
})
function lastPodcast(current: EpisodeRef | null): EpisodeRef | null {
  if (current && !bookIdOf(current.feedUrl)) return current
  try {
    const ref = JSON.parse(localStorage.getItem(LAST_PODCAST) ?? 'null') as EpisodeRef | null
    return ref && typeof ref.id === 'string' && typeof ref.url === 'string' ? ref : null
  } catch {
    return null
  }
}

/** How long the mini player is held before the chooser opens. */
const HOLD_MS = 500
/** Movement that makes the press a swipe instead (the mini player swipes). */
const HOLD_SLOP = 10

/**
 * The hold, for the mini player's big button: touch handlers to spread on it,
 * and `consumed()` for its click to ask (the tap a hold ends with is not a tap).
 */
export function useMiniHold(onHold: () => void) {
  const press = useRef<{ x: number; y: number; timer: number } | null>(null)
  const held = useRef(false)
  const cancel = () => {
    if (press.current) window.clearTimeout(press.current.timer)
    press.current = null
  }
  return {
    handlers: {
      onTouchStart: (e: React.TouchEvent) => {
        const t = e.touches[0]
        cancel()
        held.current = false
        if (!t || e.touches.length !== 1) return
        const timer = window.setTimeout(() => {
          press.current = null
          held.current = true
          haptic('tap')
          onHold()
        }, HOLD_MS)
        press.current = { x: t.clientX, y: t.clientY, timer }
      },
      onTouchMove: (e: React.TouchEvent) => {
        const at = press.current
        const t = e.touches[0]
        if (at && t && Math.hypot(t.clientX - at.x, t.clientY - at.y) > HOLD_SLOP) cancel()
      },
      onTouchEnd: cancel,
      onTouchCancel: cancel,
      // A right-click / Android's long-press menu opens it too, never a callout.
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault()
        cancel()
        held.current = true
        onHold()
      },
    },
    /** True once, for the click that ends a hold. */
    consumed: () => {
      if (!held.current) return false
      held.current = false
      return true
    },
  }
}

export function ResumeChooser({ onClose }: { onClose(): void }) {
  const t = useT()
  // Music: the song on the deck, else where the last session stopped.
  const track = usePlayerStore(currentTrack)
  const musicPlaying = usePlayerStore((s) => s.playing)
  const toggleMusic = usePlayerStore((s) => s.toggle)
  const resumeMusic = usePlayerStore((s) => s.resume)
  const tracks = useLibraryStore((s) => s.tracks)
  const albums = useLibraryStore((s) => s.albums)
  const saved = useMemo(() => (track ? null : readSession()), [track])
  const music = track ?? (saved ? tracks.find((x) => x.id === saved.trackId) : undefined)
  const album = music ? albums.find((a) => a.id === music.albumId) : undefined
  // Podcast: the last episode that is not an audiobook's chapter.
  const current = usePodcastStore((s) => s.lib.current)
  const episode = useMemo(() => lastPodcast(current), [current])
  const podcastPlaying = usePodcastStore((s) => s.player.playing && !!episode && s.player.id === episode.id)
  const playPodcast = usePodcastStore((s) => s.play)
  // Audiobook: the one on, else the last listened to.
  usePodcastStore((s) => s.lib.progress)
  useAudiobookStore((s) => s.shelf)
  const book = lastBook()
  const bookPlaying = usePodcastStore((s) => s.player.playing && !!book && bookIdOf(s.lib.current?.feedUrl) === book.id)
  const resumeBook = useAudiobookStore((s) => s.resume)
  const nextChapter = book ? chapterProgress(book).next : null

  const resumeTheMusic = () => {
    onClose()
    if (track) {
      if (!musicPlaying) toggleMusic()
    } else resumeMusic()
  }
  const resumeThePodcast = () => {
    onClose()
    if (episode && !podcastPlaying) void playPodcast(episode)
  }
  const resumeTheBook = () => {
    onClose()
    if (book && !bookPlaying) void resumeBook(book)
  }

  return (
    <BottomSheet label={t('native.resume_title')} title={t('native.resume_title')} onClose={onClose}>
      {/* `jx`: the sheet is drawn outside the app (a portal), where its colours are not. */}
      <div className="jx jx-resume">
        {music && (
          <button type="button" className="jx-resume-row" onClick={resumeTheMusic} aria-label={t('native.resume_music_aria', { title: music.title })}>
            <Cover album={album} className="jx-resume-cover" />
            <span className="jx-resume-text">
              <small>{musicPlaying ? t('native.resume_playing') : t('native.resume_music')}</small>
              <b>{music.title}</b>
              <em>{shownName(music.artist ?? music.albumArtist ?? album?.artist)}</em>
            </span>
            <i aria-hidden>{musicPlaying ? <IconPause /> : <IconPlay />}</i>
          </button>
        )}
        {episode && (
          <button type="button" className="jx-resume-row" onClick={resumeThePodcast} aria-label={t('native.resume_podcast_aria', { title: episode.title })}>
            <Art src={episode.artwork} className="jx-resume-cover" />
            <span className="jx-resume-text">
              <small>{podcastPlaying ? t('native.resume_playing') : t('native.resume_podcast')}</small>
              <b>{episode.title}</b>
              <em>{episode.showTitle}</em>
            </span>
            <i aria-hidden>{podcastPlaying ? <IconPause /> : <IconPlay />}</i>
          </button>
        )}
        {book && (
          <button type="button" className="jx-resume-row" onClick={resumeTheBook} aria-label={t('native.resume_book_aria', { title: book.title })}>
            <BookCover book={book} className="jx-resume-cover" />
            <span className="jx-resume-text">
              <small>{bookPlaying ? t('native.resume_playing') : t('native.resume_book')}</small>
              <b>{book.title}</b>
              <em>{nextChapter?.title ?? book.author}</em>
            </span>
            <i aria-hidden>{bookPlaying ? <IconPause /> : <IconPlay />}</i>
          </button>
        )}
        {!music && !episode && !book && <p className="jx-empty">{t('native.resume_nothing')}</p>}
      </div>
    </BottomSheet>
  )
}
