// Which tracks and albums get the lyric-sheet mark (`components/LyricsMark.tsx`;
// James, 2026-10-20: "an icon on each album / track to show if there's lyrics
// available"), and which of the two: timed or plain (James, 2026-12-12). An
// album has it when any of its songs does, timed when every one with words is.

import { useCallback, useMemo } from 'react'
import { useLibraryStore } from '../stores/libraryStore'
import { trackLyrics, useLyricRecords } from './lyricRecords'
import type { LyricsKind, Track } from './types'

/** A test for one track — asked once per list, not per row. */
export function useLyricsCheck(): (track: Track) => LyricsKind | null {
  const kept = useLyricRecords((s) => s.ids)
  return useCallback((track: Track) => trackLyrics(track, kept), [kept])
}

/** The albums with words for at least one song, and whether any are timed. */
export function useAlbumsWithLyrics(): ReadonlyMap<string, LyricsKind> {
  const tracks = useLibraryStore((s) => s.tracks)
  const kept = useLyricRecords((s) => s.ids)
  return useMemo(() => {
    // ⚠️ Timed only when EVERY song with words is: "any" made Cheer Up! look
    // timed while Somebody Loved Me on it had plain words only (James,
    // 2026-12-12), so a solid mark on an album now promises it of each song.
    const albums = new Map<string, LyricsKind>()
    for (const track of tracks) {
      const kind = trackLyrics(track, kept)
      if (!kind) continue
      const was = albums.get(track.albumId)
      albums.set(track.albumId, was === 'plain' || kind === 'plain' ? 'plain' : 'timed')
    }
    return albums
  }, [tracks, kept])
}
