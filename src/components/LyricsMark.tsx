import { useId } from 'react'
import { useT } from '../i18n'
import type { LyricsKind } from '../lib/types'

/**
 * The lyric-sheet mark after a song's or an album's name: words are to hand
 * for it (`lib/lyricMarks.ts`). A speech bubble with two lines of writing —
 * not the singing mic, which is the button that SHOWS them.
 *
 * Two of them (James, 2026-12-12: "an icon difference for lyrics untimed and
 * lyrics timed in the song list"): an outline bubble for plain words, a solid
 * one, its lines cut out, for timed words that follow the song.
 */
export default function LyricsMark({ className = '', kind = 'plain' }: { className?: string; kind?: LyricsKind }) {
  const t = useT()
  const mask = useId()
  const timed = kind === 'timed'
  const label = timed ? t('library.lyrics_timed') : t('library.lyrics_available')
  const bubble = 'M3.2 2.5h9.6a1.7 1.7 0 0 1 1.7 1.7v5.6a1.7 1.7 0 0 1-1.7 1.7H7.4L4.3 14v-2.5H3.2a1.7 1.7 0 0 1-1.7-1.7V4.2a1.7 1.7 0 0 1 1.7-1.7Z'
  const lines = 'M4.6 5.7h6.8M4.6 8.3h4.4'
  return (
    <svg
      viewBox="0 0 16 16"
      role="img"
      aria-label={label}
      data-kind={kind}
      className={`lyrics-mark inline-block shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <title>{label}</title>
      {timed ? (
        <>
          <mask id={mask}>
            <rect width="16" height="16" fill="white" />
            <path d={lines} stroke="black" strokeWidth="1.6" />
          </mask>
          <path d={bubble} fill="currentColor" mask={`url(#${mask})`} />
        </>
      ) : (
        <>
          <path d={bubble} />
          <path d={lines} />
        </>
      )}
    </svg>
  )
}
